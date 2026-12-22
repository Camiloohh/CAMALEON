import { passesBackdrop, mixGroup } from './passThrough';
import type { BlendMode, DocumentSettings, Layer, LayerMask } from '../types/editor';
import type { SmartFilterItem } from '../types/adjustments';
import { TILE_SIZE, type TiledSurface } from './TiledSurface';
import type { SurfaceStore } from './SurfaceStore';
import { nativeTone } from './nativeTone';
import { clip, linearAt, type RGB, type Samples, rgbMatrix } from './highPrecision';
import {
  BUILTIN_COLOR_PROFILES as spaces,
  decodeTrcChannel,
  encodeTrcChannel,
  normalizeBuiltinProfileId,
  mulMat3Vec,
} from '../utils/colorManagement/iccProfiles';
import { canvasPixelOptions, get2DContextWithColorSpace } from '../utils/imageColorManagement';
import { blendRgb01 } from '../utils/blendModes';
import { applyAdjustmentLayer, hexToRgb } from '../utils/adjustmentEngine';
import { applySmartFilterStackToRgba, hasActiveSmartFilters } from '../utils/smartFilterEngine';
import { buildProcessedMaskAlphaData } from '../utils/maskEngine';
import { rawSettings, rawSteps } from '../filters/cameraRaw';
import { exposureGains, maskSampler, rawCubeKey } from '../filters/rawColor';
import { sceneProfileTransform, highlightScale } from '../filters/rawAssets';
import { rawFrame } from '../filters/rawFrame';
import { hasActiveLayerStyles } from '../utils/layerStyles';

type Space = keyof typeof spaces;
type Frame = { x: number; y: number; width?: number; height?: number; rotation?: number };
type Band = { w: number; h: number; y: number; sx: number; sy: number; id: Space; doc: DocumentSettings };
const color = (a: Float32Array, i: number): RGB => [a[i], a[i + 1], a[i + 2]];
const blend = (a: RGB, b: RGB, m: BlendMode): RGB =>
  m === 'normal' ? b : m === 'linear-dodge' ? [a[0] + b[0], a[1] + b[1], a[2] + b[2]] : blendRgb01(a, b, m);

export function toPreview(data: Float32Array, id: Space, shoulder = false) {
  const out = new Uint8ClampedArray(data.length);
  const trc = spaces[id].trc;
  for (let i = 0; i < data.length; i += 4) {
    const scale = shoulder ? highlightScale(Math.max(data[i], data[i + 1], data[i + 2])) : 1;
    for (let c = 0; c < 3; c++) out[i + c] = 255 * encodeTrcChannel(data[i + c] * scale, trc);
    out[i + 3] = 255 * data[i + 3];
  }
  return out;
}

// The fallback color for sparse surfaces is stored as byte codes. Only
// allocated tiles with native samples are read at higher precision.
function sampler(s: TiledSurface, id: Space) {
  const fallback = new Uint8ClampedArray(s.defaultFill);
  const rows = new Map<number, Samples | Uint8ClampedArray>();
  let key = -1,
    tile: Samples | Uint8ClampedArray = fallback,
    tw = 0;
  return (x: number, y: number, out: Float32Array, i: number, weight: number) => {
    const tx = Math.floor(x / TILE_SIZE),
      ty = Math.floor(y / TILE_SIZE);
    const k = ty * s.cols + tx;
    if (k !== key) {
      key = k;
      const data = s.tiles.get(key);
      tile = rows.get(k) ?? (data ? (s.precision?.resolve(s, k, data) ?? data) : fallback);
      rows.set(k, tile);
      tw = Math.min(TILE_SIZE, s.width - tx * TILE_SIZE);
    }
    const p = tile === fallback ? 0 : ((y - ty * TILE_SIZE) * tw + x - tx * TILE_SIZE) * 4;
    const a = clip(linearAt(tile, p, 3, id)) * weight;
    for (let c = 0; c < 3; c++) out[i + c] += linearAt(tile, p, c, id) * a;
    out[i + 3] += a;
  };
}

export function sampleBand(s: TiledSurface, frame: Frame, b: Band) {
  const out = new Float32Array(b.w * b.h * 4);
  const width = frame.width || b.doc.width,
    height = frame.height || b.doc.height;
  const cx = frame.x + width / 2,
    cy = frame.y + height / 2;
  const angle = ((frame.rotation || 0) * Math.PI) / 180,
    cos = Math.cos(angle),
    sin = Math.sin(angle);
  const read = sampler(s, b.id);
  for (let y = 0; y < b.h; y++) {
    const dy = (y + b.y + 0.5) * b.sy - cy;
    for (let x = 0; x < b.w; x++) {
      const dx = (x + 0.5) * b.sx - cx;
      const u = ((cos * dx + sin * dy + width / 2) * s.width) / width;
      const v = ((cos * dy - sin * dx + height / 2) * s.height) / height;
      if (u < 0 || u >= s.width || v < 0 || v >= s.height) continue;
      const px = Math.max(0, Math.min(s.width - 1, u - 0.5)),
        py = Math.max(0, Math.min(s.height - 1, v - 0.5));
      const x0 = Math.floor(px),
        y0 = Math.floor(py),
        fx = px - x0,
        fy = py - y0;
      const i = (y * b.w + x) * 4;
      read(x0, y0, out, i, (1 - fx) * (1 - fy));
      if (fx) read(x0 + 1, y0, out, i, fx * (1 - fy));
      if (fy) read(x0, y0 + 1, out, i, (1 - fx) * fy);
      if (fx && fy) read(x0 + 1, y0 + 1, out, i, fx * fy);
      if (out[i + 3] > 0 && out[i + 3] !== 1) for (let c = 0; c < 3; c++) out[i + c] /= out[i + 3];
    }
  }
  return out;
}

function mix(
  dest: Float32Array,
  src: Float32Array,
  mode: BlendMode,
  opacity: number,
  mask?: Uint8ClampedArray,
  clipTo?: Float32Array,
  adjust = false
) {
  for (let i = 0; i < src.length; i += 4) {
    const ab = dest[i + 3];
    const t = opacity * (mask ? mask[i / 4] / 255 : 1) * (clipTo ? clipTo[i / 4] : 1);
    const a = adjust ? t : src[i + 3] * t;
    if (!a) continue;
    const ao = adjust ? ab : a + ab * (1 - a);
    const result = mode === 'normal' ? null : blend(color(dest, i), color(src, i), mode);
    for (let c = 0; c < 3; c++) {
      const cs = src[i + c],
        cb = dest[i + c],
        blended = result ? result[c] : cs;
      dest[i + c] = adjust
        ? cb + a * (blended - cb)
        : ((1 - a) * ab * cb + a * ((1 - ab) * cs + ab * blended)) / ao;
    }
    dest[i + 3] = ao;
  }
}

// Legacy filters receive a bounded preview. Add their change back to the
// master in linear light, leaving unmodified samples and overrange residuals intact.
function legacy(input: Float32Array, b: Band, layer: Layer, filter?: SmartFilterItem) {
  const bytes = toPreview(input, b.id),
    trc = spaces[b.id].trc;
  let result: Uint8ClampedArray;
  if (filter) {
    result = applySmartFilterStackToRgba(
      bytes,
      b.w,
      b.h,
      { ...layer, smartFilters: [{ ...filter, opacity: 1, blendMode: 'normal' }] },
      undefined,
      {
        docWidth: b.doc.width,
        docHeight: b.doc.height,
        offsetX: 0,
        offsetY: b.y * b.sy,
        scaleX: b.sx,
        scaleY: b.sy,
      }
    );
  } else {
    const image = { width: b.w, height: b.h, data: bytes.slice() } as ImageData;
    applyAdjustmentLayer(image, layer.adjustmentData!);
    result = image.data;
  }
  for (let i = 0; i < result.length; i++)
    if (result[i] !== bytes[i]) {
      input[i] +=
        i % 4 === 3
          ? (result[i] - bytes[i]) / 255
          : decodeTrcChannel(result[i] / 255, trc) - decodeTrcChannel(bytes[i] / 255, trc);
    }
}

function effect(data: Float32Array, b: Band, layer: Layer, filter?: SmartFilterItem) {
  const d = filter?.data ?? layer.adjustmentData;
  if (!d) return;
  if (d.type === 'camera-raw' && filter) {
    const raw = rawSettings(d),
      gain = exposureGains(raw),
      profile = raw.cameraProfile;
    const lut = profile?.hdr && profile.amount ? sceneProfileTransform(profile) : null;
    const trc = spaces[b.id].trc;
    const masks = raw.masks.filter((m) => m.enabled && m.exposure).map((m) => ({ m, weight: maskSampler(m) }));
    const frame = rawFrame(layer, b.doc);
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue;
      if (lut) {
        data.set(lut(data[i], data[i + 1], data[i + 2]), i);
      }
      let factor = 1;
      if (masks.length) {
        const x = ((((i / 4) % b.w) + 0.5) * b.sx - frame.x) / frame.width;
        const y = ((Math.floor(i / 4 / b.w) + b.y + 0.5) * b.sy - frame.y) / frame.height;
        const l = encodeTrcChannel(data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722, trc);
        for (const { m, weight } of masks) factor *= 1 + weight(x, y, l) * (2 ** m.exposure - 1);
      }
      for (let c = 0; c < 3; c++) data[i + c] *= gain[c] * factor;
    }
    const extra = {
      ...raw,
      exposure: 0,
      temperature: 0,
      tint: 0,
      cameraProfile: lut ? undefined : profile,
      masks: raw.masks.map((m) => ({ ...m, exposure: 0 })),
    };
    const { before, after } = rawSteps(extra);
    if (
      rawCubeKey(extra) ||
      before.length ||
      after.length ||
      extra.lensProfile ||
      extra.texture ||
      extra.clarity ||
      extra.masks.some((m) => m.enabled && (m.temperature || m.saturation || m.contrast))
    )
      legacy(data, b, layer, { ...filter, data: extra });
    return;
  }
  const tone = nativeTone(d, b.id);
  if (tone) {
    for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) data[i + c] = tone(data[i + c], c);
    return;
  }
  legacy(data, b, layer, filter);
}

function applyFilters(data: Float32Array, layer: Layer, b: Band, mask?: Uint8ClampedArray) {
  if (!hasActiveSmartFilters(layer)) return;
  const base = mask ? data.slice() : null;
  for (const f of layer.smartFilters ?? []) {
    if (!f.enabled || !f.opacity) continue;
    if (f.opacity === 1 && f.blendMode === 'normal') effect(data, b, layer, f);
    else {
      const copy = data.slice();
      effect(copy, b, layer, f);
      mix(data, copy, f.blendMode, f.opacity, undefined, undefined, true);
    }
  }
  if (base && mask)
    for (let i = 0; i < data.length; i++) data[i] = base[i] + ((data[i] - base[i]) * mask[i >> 2]) / 255;
}

function maskMap(m: LayerMask | undefined, store: SurfaceStore, b: Band) {
  if (!m?.enabled) return;
  const s = m.surfaceId ? store.get(m.surfaceId) : null;
  if (!s) return;
  const w = m.width || b.doc.width,
    h = m.height || b.doc.height;
  const r = ((m.rotation ?? 0) * Math.PI) / 180,
    cs = Math.cos(r),
    sn = Math.sin(r),
    edge = m.backgroundValue ?? 255;
  const gray = s.readGrayRect(0, 0, s.width, s.height);
  const raw = new Uint8ClampedArray(b.w * b.h * 4);
  for (let j = 0; j < b.h; j++)
    for (let i = 0; i < b.w; i++) {
      const x = (i + 0.5) * b.sx - m.x - w / 2,
        y = (j + b.y + 0.5) * b.sy - m.y - h / 2;
      const u = Math.floor(((x * cs + y * sn + w / 2) * s.width) / w),
        v = Math.floor(((y * cs - x * sn + h / 2) * s.height) / h);
      const val = u < 0 || u >= s.width || v < 0 || v >= s.height ? edge : gray[v * s.width + u];
      const p = (j * b.w + i) * 4;
      raw[p] = raw[p + 1] = raw[p + 2] = val;
      raw[p + 3] = 255;
    }
  return buildProcessedMaskAlphaData(
    raw,
    b.w,
    b.h,
    m.density ?? 100,
    (m.feather || 0) / b.sx,
    edge,
    m.expandContract ?? 0,
    m.smooth ?? 0
  ).alphaBuffer;
}

function fill(data: Float32Array, hex: string, id: Space) {
  const rgb = hexToRgb(hex).map((v) => decodeTrcChannel(v / 255, spaces[id].trc));
  for (let i = 0; i < data.length; i += 4) {
    data[i] = rgb[0];
    data[i + 1] = rgb[1];
    data[i + 2] = rgb[2];
    data[i + 3] = 1;
  }
}

export interface RenderOptions {
  width?: number;
  height?: number;
  includeBackground?: boolean;
  destination?: Space;
  signal?: AbortSignal;
}
export async function renderLinear(
  doc: DocumentSettings,
  layers: Layer[],
  store: SurfaceStore,
  options: RenderOptions = {}
) {
  const w = options.width ?? doc.width,
    h = options.height ?? doc.height;
  if (!Number.isSafeInteger(w * h) || w * h > 80000000 || w <= 0 || h <= 0)
    throw new Error('Dimensiones HDR no válidas.');
  const id = normalizeBuiltinProfileId(doc.workingProfile ?? doc.colorSpace);
  const matrix = options.destination && options.destination !== id ? rgbMatrix(id, options.destination) : null;
  const b: Band = { w, h, y: 0, sx: doc.width / w, sy: doc.height / h, doc, id };
  // Bound scratch buffers when no spatial operation needs neighboring rows.
  const stream =
    h > 256 &&
    w * h > 1024 * 1024 &&
    layers.every(
      (l) =>
        (l.type === 'group' || (l.surfaceId && store.get(l.surfaceId)?.channels === 4)) &&
        !l.mask &&
        !l.smartFiltersMask &&
        !hasActiveSmartFilters(l) &&
        !hasActiveLayerStyles(l.layerStyles)
    );
  const step = stream ? 256 : h;
  let count = w * h * 4;
  async function scope(parent: string | null, backdrop?: Float32Array) {
    const out = backdrop?.slice() ?? new Float32Array(count);
    if (!parent && options.includeBackground && doc.backgroundColor && doc.backgroundColor !== 'transparent')
      fill(out, doc.backgroundColor, id);
    let matte: Float32Array | undefined;
    const list = layers.filter((l) => (l.parentId || null) === parent);
    for (let k = 0; k < list.length; k++) {
      options.signal?.throwIfAborted();
      const l = list[k];
      if (!l.clippingMask) matte = undefined;
      if (!l.visible || !l.opacity || (l.clippingMask && !matte)) continue;
      const s = l.surfaceId ? store.get(l.surfaceId) : null;
      const mask = maskMap(l.mask, store, b);
      if (passesBackdrop(l) && !list[k+1]?.clippingMask) {
        const composite = await scope(l.id, out);
        mixGroup(out, composite, l.opacity, mask);
        continue;
      }
      let src: Float32Array;
      const adj = l.type === 'adjustment' ? l.adjustmentData : undefined;
      let adjusted = false;
      if (l.type === 'group') src = await scope(l.id);
      else if (adj?.type === 'color-fill') {
        src = new Float32Array(count);
        fill(src, adj.color, id);
      } else if (adj && adj.type !== 'gradient-fill') {
        adjusted = true;
        src = out.slice();
        effect(src, b, l);
      } else if (s && s.channels === 4 && !hasActiveLayerStyles(l.layerStyles)) {
        src = sampleBand(s, l, b);
        applyFilters(src, l, b, maskMap(l.smartFiltersMask, store, b));
      } else {
        // Reuse the editor's vector, text, gradient and styled-layer rasterizer.
        const { renderFullDocumentToCanvas } = await import('./DocumentExporter');
        const canvas = await renderFullDocumentToCanvas(
          { ...doc, bitDepth: 8, exposureEV: 0 },
          [{ ...l, mask: undefined, parentId: null, opacity: 1, blendMode: 'normal', clippingMask: false }],
          store
        );
        const target = document.createElement('canvas');
        target.width = w;
        target.height = h;
        const ctx = get2DContextWithColorSpace(target, doc.colorSpace)!;
        ctx.drawImage(canvas, 0, 0, w, h);
        const bytes = ctx.getImageData(0, 0, w, h, canvasPixelOptions(ctx)).data;
        src = new Float32Array(count);
        for (let i = 0; i < count; i += 4) for (let c = 0; c < 4; c++) src[i + c] = linearAt(bytes, i, c, id);
      }
      if (!l.clippingMask && list[k + 1]?.clippingMask) {
        matte = new Float32Array(count / 4);
        for (let j = 0; j < matte.length; j++)
          matte[j] = src[j * 4 + 3] * l.opacity * (mask ? mask[j] / 255 : 1);
      }
      mix(out, src, l.blendMode, l.opacity, mask, l.clippingMask ? matte : undefined, adjusted);
    }
    return out;
  }
  const output = stream ? new Float32Array(w * h * 4) : await scope(null);
  if (stream) {
    for (b.y = 0; b.y < h; b.y += step) {
      b.h = Math.min(h - b.y, step);
      count = w * b.h * 4;
      output.set(await scope(null), b.y * w * 4);
      if (options.signal) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    options.signal?.throwIfAborted();
  }
  count = output.length;
  const gain = 2 ** Math.max(-20, Math.min(20, doc.exposureEV || 0));
  if (!matrix && gain === 1) return output;
  for (let i = 0; i < count; i += 4) {
    if (matrix) output.set(mulMat3Vec(matrix, color(output, i)), i);
    for (let c = 0; c < 3; c++) output[i + c] *= gain;
  }
  return output;
}

export async function renderPreview(
  doc: DocumentSettings,
  layers: Layer[],
  store: SurfaceStore,
  options: RenderOptions = {}
) {
  return toPreview(
    await renderLinear(doc, layers, store, options),
    normalizeBuiltinProfileId(doc.workingProfile || doc.colorSpace),
    doc.bitDepth === 32 && doc.compressHighlights !== false
  );
}
export async function previewCanvas(
  doc: DocumentSettings,
  layers: Layer[],
  store: SurfaceStore,
  options: RenderOptions = {}
) {
  const bytes = await renderPreview(doc, layers, store, options);
  const canvas = document.createElement('canvas');
  canvas.width = options.width ?? doc.width;
  canvas.height = options.height ?? doc.height;
  const ctx = get2DContextWithColorSpace(canvas, doc.colorSpace)!;
  ctx.putImageData(
    new ImageData(new Uint8ClampedArray(bytes), canvas.width, canvas.height, canvasPixelOptions(ctx)),
    0,
    0
  );
  return canvas;
}
