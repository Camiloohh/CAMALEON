/**
 * Adobe Photoshop (.psd) Import & Export Bridge built on `ag-psd`.
 * Preserves layer hierarchy (groups/folders), raster bounds, opacity, blend modes,
 * visibility, 1-channel R8 layer masks, DPI, and embedded ICC profiles.
 */
import type {
  BlendMode as PsdBlendMode,
  ColorMode,
  Layer as PsdLayer,
  LayerTextData,
  PixelData,
  Psd,
} from 'ag-psd';

let cachedAgPsdPromise: Promise<typeof import('ag-psd')> | null = null;
let canvasInitializedForNode = false;

async function loadAgPsd(): Promise<typeof import('ag-psd')> {
  if (!cachedAgPsdPromise) {
    cachedAgPsdPromise = import('ag-psd');
  }
  const mod = await cachedAgPsdPromise;
  if (!canvasInitializedForNode && typeof document === 'undefined') {
    canvasInitializedForNode = true;
    mod.initializeCanvas(
      () => {
        throw new Error('Canvas not available in non-DOM environment');
      },
      (width: number, height: number) =>
        ({
          width,
          height,
          data: new Uint8ClampedArray(Math.max(0, width) * Math.max(0, height) * 4),
          colorSpace: 'srgb',
        }) as unknown as ImageData
    );
  }
  return mod;
}
import type {
  BlendMode,
  DocumentSettings,
  Layer,
  LayerMask,
  VectorObject,
} from '../types/editor';
import type { ColorProfileId } from './colorManagement/types';
import {
  buildStandardIccProfileBytes,
  isBuiltinProfileId,
} from './colorManagement/iccProfiles';
import { uint8ArrayToBase64 } from './colorManagement/colorSettingsStore';
import { CUBE_EDGE } from './colorManagement/lookupCube';
import { evaluateGradientAtNormalizedT } from './gradientEngine';
import { sampleRgbDeviceLink, inspectIccBytesWithLcms, transformRgbaBuffer } from './colorManagement/lcmsService';
import { loadSamples, previewValue } from '../engine/highPrecision';
import { DEFAULT_CURVES, DEFAULT_HUE_SATURATION, type AdjustmentLayerData, type ChromaticRange } from '../types/adjustments';
import { SurfaceStore } from '../engine/SurfaceStore';
import { TiledSurface } from '../engine/TiledSurface';
import { inspectEncodedRasterHeader, bytesToBase64, base64ToBytes, parseBase64DataUrl } from './project/binary';
import { PROJECT_IMPORT_LIMITS } from './projectLimits';
import { stripProjectFileExtension } from './localFileAccess';
import type { ProjectImportProgressEvent } from './projectImportProgress';
import { renderDocumentToRgbaSmart } from '../engine/gpuExporter';
import { sanitizeOrphanClippingMasks } from './clippingMasks';
import {
  createDefaultLayerStyles,
  hasAnyLayerStyleConfigured,
  LayerStylesConfig,
  normalizeLayerStyles,
} from './layerStyles';

export interface ParsedPsdProject {
  document: DocumentSettings;
  layers: Layer[];
  stagedStore: SurfaceStore;
  detectedProfileName: string;
}

const PSD_TO_CAMALEON_BLEND: Record<string, BlendMode> = {
  normal: 'normal',
  'pass through': 'normal',
  dissolve: 'dissolve',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  darken: 'darken',
  lighten: 'lighten',
  'color dodge': 'color-dodge',
  'linear dodge': 'linear-dodge',
  'color burn': 'color-burn',
  'linear burn': 'linear-burn',
  'hard light': 'hard-light',
  'soft light': 'soft-light',
  'vivid light': 'vivid-light',
  'linear light': 'linear-light',
  'pin light': 'pin-light',
  difference: 'difference',
  exclusion: 'exclusion',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
};

const CAMALEON_TO_PSD_BLEND: Record<BlendMode, PsdBlendMode> = {
  normal: 'normal',
  dissolve: 'dissolve',
  multiply: 'multiply',
  screen: 'screen',
  overlay: 'overlay',
  darken: 'darken',
  lighten: 'lighten',
  'color-dodge': 'color dodge',
  'linear-dodge': 'linear dodge',
  'color-burn': 'color burn',
  'linear-burn': 'linear burn',
  'hard-light': 'hard light',
  'soft-light': 'soft light',
  'vivid-light': 'vivid light',
  'linear-light': 'linear light',
  'pin-light': 'pin light',
  difference: 'difference',
  exclusion: 'exclusion',
  hue: 'hue',
  saturation: 'saturation',
  color: 'color',
  luminosity: 'luminosity',
};

export function psdBlendModeToCamaleon(blendMode?: PsdBlendMode | string): BlendMode {
  if (!blendMode) return 'normal';
  return PSD_TO_CAMALEON_BLEND[blendMode] ?? 'normal';
}

export function camaleonBlendModeToPsd(blendMode: BlendMode, isGroup = false): PsdBlendMode {
  if (isGroup && blendMode === 'normal') return 'pass through';
  return CAMALEON_TO_PSD_BLEND[blendMode] ?? 'normal';
}

function psdColorToHex(color: unknown, fallback: string): string {
  if (!color || typeof color !== 'object') return fallback;
  let r = 0;
  let g = 0;
  let b = 0;
  if (
    'r' in color &&
    'g' in color &&
    'b' in color &&
    typeof color.r === 'number' &&
    typeof color.g === 'number' &&
    typeof color.b === 'number'
  ) {
    r = color.r;
    g = color.g;
    b = color.b;
  } else if (
    'fr' in color &&
    'fg' in color &&
    'fb' in color &&
    typeof color.fr === 'number' &&
    typeof color.fg === 'number' &&
    typeof color.fb === 'number'
  ) {
    r = color.fr * 255;
    g = color.fg * 255;
    b = color.fb * 255;
  } else {
    return fallback;
  }
  const toHex = (n: number) =>
    Math.max(0, Math.min(255, Math.round(n)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function hexToPsdRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2) || '00', 16) || 0;
  const g = parseInt(clean.slice(2, 4) || '00', 16) || 0;
  const b = parseInt(clean.slice(4, 6) || '00', 16) || 0;
  return { r, g, b };
}

function adjustmentFromPsd(node: PsdLayer): AdjustmentLayerData | undefined {
  const a = node.adjustment;
  if (a?.type === 'brightness/contrast') {
    return {
      type: 'brightness-contrast',
      brightness: Math.max(-100, Math.min(100, a.brightness ?? 0)),
      contrast: Math.max(-100, Math.min(100, a.contrast ?? 0)),
    };
  }
  if (a?.type === 'curves' && a.channels?.length) {
    const curves = structuredClone(DEFAULT_CURVES);
    (['rgb', 'red', 'green', 'blue'] as const).forEach((key, i) => {
      const points = a.channels?.[i];
      if (points && points.length >= 2) {
        curves[key] = points.map(({ input, output }) => ({ x: input, y: output })).sort((x, y) => x.x - y.x);
      }
    });
    return curves;
  }
  if (a?.type === 'hue/saturation') {
    const data = structuredClone(DEFAULT_HUE_SATURATION);
    data.colorize = !!a.colorize;
    if (a.colorization) {
      data.colorizeHue = a.colorization.hue;
      data.colorizeSaturation = a.colorization.saturation;
      data.colorizeLightness = a.colorization.lightness;
    }
    for (const key of Object.keys(data.ranges) as ChromaticRange[]) {
      const channel = a[key];
      if (channel) {
        const { hue, saturation, lightness } = channel;
        data.ranges[key] = { hue, saturation, lightness };
      }
    }
    return data;
  }
  const fill = node.vectorFill;
  // Preserve the rendered shape when the fill belongs to a vector path.
  if (node.vectorMask) return;
  if (fill?.type === 'color') return { type: 'color-fill', color: psdColorToHex(fill.color, '#000000') };
  if (
    fill?.type === 'solid' &&
    fill.colorStops.length >= 2 &&
    (!fill.style || ['linear', 'radial'].includes(fill.style))
  ) {
    const colorStops = fill.colorStops.map((stop, i) => ({
      id: String(i),
      color: psdColorToHex(stop.color, '#000000'),
      position: stop.location * 100,
      midpoint: stop.midpoint * 100,
    }));
    const opacityStops = fill.opacityStops.map((stop, i) => ({
      id: String(i),
      opacity: stop.opacity * 100,
      position: stop.location * 100,
    }));
    const positions = [...new Set([...colorStops, ...opacityStops].map(stop => stop.position))].sort(
      (left, right) => left - right
    );
    return {
      type: 'gradient-fill',
      gradientType: fill.style === 'radial' ? 'radial' : 'linear',
      angle: fill.angle ?? 90,
      scale: (fill.scale ?? 1) * 100,
      reverse: !!fill.reverse,
      stops: positions.map((position, i) => {
        const [fr, fg, fb, opacity] = evaluateGradientAtNormalizedT(
          { colorStops, opacityStops, reverse: false, interpolation: 'rgb' },
          position / 100
        );
        return { id: String(i + 1), position, color: psdColorToHex({ fr, fg, fb }, '#000000'), opacity };
      }),
    };
  }
}

function resolveFontFamilyFromPsdName(psFontName?: string): {
  fontFamily: string;
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
} {
  const raw = (psFontName || '').trim();
  const lower = raw.toLowerCase();
  const isBold =
    lower.includes('bold') ||
    lower.includes('black') ||
    lower.includes('heavy') ||
    lower.includes('semibold') ||
    lower.includes('demibold');
  const isItalic = lower.includes('italic') || lower.includes('oblique');
  const baseName = raw
    .replace(/(PS|MT|Std|Pro)$/i, '')
    .replace(/-(Bold|Italic|Oblique|Regular|Medium|SemiBold|Light|Heavy|Black).*$/i, '')
    .trim();

  let fontFamily = 'Inter, sans-serif';
  if (baseName) {
    if (/times|georgia|garamond|serif/i.test(baseName) && !/sans/i.test(baseName)) {
      fontFamily = `'${baseName}', serif`;
    } else if (/courier|consolas|monaco|mono/i.test(baseName)) {
      fontFamily = `'${baseName}', monospace`;
    } else {
      fontFamily = `'${baseName}', sans-serif`;
    }
  }
  return {
    fontFamily,
    fontWeight: isBold ? 'bold' : 'normal',
    fontStyle: isItalic ? 'italic' : 'normal',
  };
}

function camaleonFontToPsdName(
  fontFamily?: string,
  fontWeight?: string,
  fontStyle?: string
): string {
  const primary = (fontFamily || 'Inter')
    .split(',')[0]
    .replace(/['"]/g, '')
    .trim()
    .replace(/\s+/g, '');
  const isBold = fontWeight === 'bold' || Number(fontWeight) >= 600;
  const isItalic = fontStyle === 'italic';
  const suffix =
    isBold && isItalic ? '-BoldItalic' : isBold ? '-Bold' : isItalic ? '-Italic' : '-Regular';
  return `${primary || 'Arial'}${suffix}`;
}

export function psdTextNodeToVectorObject(
  psdText: LayerTextData,
  nodeLeft: number | undefined,
  nodeTop: number | undefined,
  nodeRight: number | undefined,
  nodeBottom: number | undefined,
  id: string
): VectorObject {
  const rawText = (psdText.text || '').replace(/\r/g, '\n');
  const style = psdText.style || psdText.styleRuns?.[0]?.style;
  const para = psdText.paragraphStyle || psdText.paragraphStyleRuns?.[0]?.style;
  const t = psdText.transform;
  const scaleY = t && t.length >= 4 ? Math.max(0.1, Math.hypot(t[2], t[3]) || 1) : 1;
  const rawSize = style?.fontSize ?? 24;
  const fontSize = Math.max(6, Math.min(400, Math.round(rawSize * scaleY)));
  const resolvedFont = resolveFontFamilyFromPsdName(style?.font?.name);
  const fill = psdColorToHex(style?.fillColor, '#0f172a');

  const just = para?.justification;
  const textAlign: 'left' | 'center' | 'right' =
    just === 'center' || just === 'justify-all'
      ? 'center'
      : just === 'right' || just === 'justify-right'
        ? 'right'
        : 'left';

  const left = Math.round(
    nodeLeft ??
      (psdText.left !== undefined ? psdText.left : t && t.length >= 5 ? t[4] : 0)
  );
  const top = Math.round(
    nodeTop ??
      (psdText.top !== undefined ? psdText.top : t && t.length >= 6 ? t[5] - fontSize : 0)
  );
  const estWidth = Math.max(
    40,
    Math.round(
      (nodeRight !== undefined && nodeLeft !== undefined ? nodeRight - nodeLeft : undefined) ??
        (psdText.right !== undefined && psdText.left !== undefined
          ? psdText.right - psdText.left
          : undefined) ??
        Math.max(120, rawText.length * fontSize * 0.6)
    )
  );
  const lineCount = Math.max(1, rawText.split('\n').length);
  const estHeight = Math.max(
    fontSize * 1.25,
    Math.round(
      (nodeBottom !== undefined && nodeTop !== undefined ? nodeBottom - nodeTop : undefined) ??
        (psdText.bottom !== undefined && psdText.top !== undefined
          ? psdText.bottom - psdText.top
          : undefined) ??
        lineCount * fontSize * 1.35
    )
  );

  return {
    id,
    type: 'text',
    x: left,
    y: top,
    width: estWidth,
    height: estHeight,
    rotation: 0,
    stroke: 'none',
    strokeWidth: 0,
    opacity: 1,
    text: rawText,
    fontFamily: resolvedFont.fontFamily,
    fontSize,
    fontWeight: style?.fauxBold ? 'bold' : resolvedFont.fontWeight,
    fontStyle: style?.fauxItalic ? 'italic' : resolvedFont.fontStyle,
    fill,
    textAlign,
    lineHeight: style?.leading ? Math.max(0.8, Number((style.leading / rawSize).toFixed(2))) : 1.25,
    letterSpacing: style?.tracking ? Number((style.tracking / 1000) * fontSize) : 0,
  };
}

export function camaleonTextObjectToPsdTextData(
  obj: VectorObject,
  layerX: number = 0,
  layerY: number = 0
): LayerTextData {
  const x = (obj.x || 0) + layerX;
  const y = (obj.y || 0) + layerY;
  const w = Math.max(20, obj.width || 200);
  const fontSize = Math.max(4, obj.fontSize || 24);
  const lineHeight = Math.max(0.8, obj.lineHeight || 1.25);
  const lines = (obj.text || '').split(/\r?\n/);
  const h = Math.max(fontSize * lineHeight * lines.length, obj.height || fontSize * 1.3);
  const fillRgb = hexToPsdRgb(obj.fill || '#000000');
  const fontName = camaleonFontToPsdName(obj.fontFamily, obj.fontWeight, obj.fontStyle);
  const justification =
    obj.textAlign === 'center' ? 'center' : obj.textAlign === 'right' ? 'right' : 'left';

  return {
    text: (obj.text || '').replace(/\n/g, '\r'),
    transform: [1, 0, 0, 1, x, y + fontSize * 0.85],
    left: x,
    top: y,
    right: x + w,
    bottom: y + h,
    antiAlias: 'smooth',
    orientation: 'horizontal',
    shapeType: 'point',
    pointBase: [x, y + fontSize * 0.85],
    style: {
      font: { name: fontName },
      fontSize,
      fillColor: fillRgb,
      fauxBold: obj.fontWeight === 'bold',
      fauxItalic: obj.fontStyle === 'italic',
      leading: Math.round(fontSize * lineHeight),
    },
    paragraphStyle: {
      justification,
    },
  };
}

function readPsdUnitsValuePx(val: { value?: number } | number | undefined, fallback: number): number {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (val && typeof val === 'object' && typeof val.value === 'number' && Number.isFinite(val.value)) {
    return val.value;
  }
  return fallback;
}

export function psdEffectsToCamaleonStyles(effects: PsdLayer['effects']): LayerStylesConfig | undefined {
  if (!effects) return undefined;
  const out = createDefaultLayerStyles();
  out.enabled = !effects.disabled;

  let anyPresent = false;

  const ds = effects.dropShadow?.[0];
  if (ds && ds.enabled !== false) {
    anyPresent = true;
    out.dropShadow = {
      enabled: true,
      color: psdColorToHex(ds.color, out.dropShadow.color),
      opacity: typeof ds.opacity === 'number' ? Math.round(ds.opacity * 100) : out.dropShadow.opacity,
      blendMode: psdBlendModeToCamaleon(ds.blendMode),
      angle: typeof ds.angle === 'number' ? Math.round(ds.angle) : out.dropShadow.angle,
      distance: readPsdUnitsValuePx(ds.distance, out.dropShadow.distance),
      spread: readPsdUnitsValuePx(ds.choke, out.dropShadow.spread),
      size: readPsdUnitsValuePx(ds.size, out.dropShadow.size),
    };
  } else if (ds) {
    out.dropShadow.enabled = false;
  }

  const og = effects.outerGlow;
  if (og && og.enabled !== false) {
    anyPresent = true;
    out.outerGlow = {
      enabled: true,
      color: psdColorToHex(og.color, out.outerGlow.color),
      opacity: typeof og.opacity === 'number' ? Math.round(og.opacity * 100) : out.outerGlow.opacity,
      blendMode: psdBlendModeToCamaleon(og.blendMode),
      spread: readPsdUnitsValuePx(og.choke, out.outerGlow.spread),
      size: readPsdUnitsValuePx(og.size, out.outerGlow.size),
    };
  }

  const ig = effects.innerGlow;
  if (ig && ig.enabled !== false) {
    anyPresent = true;
    out.innerGlow = {
      enabled: true,
      color: psdColorToHex(ig.color, out.innerGlow.color),
      opacity: typeof ig.opacity === 'number' ? Math.round(ig.opacity * 100) : out.innerGlow.opacity,
      blendMode: psdBlendModeToCamaleon(ig.blendMode),
      spread: readPsdUnitsValuePx(ig.choke, out.innerGlow.spread),
      size: readPsdUnitsValuePx(ig.size, out.innerGlow.size),
    };
  }

  const st = effects.stroke?.[0];
  if (st && st.enabled !== false) {
    anyPresent = true;
    const pos =
      st.position === 'outside' || st.position === 'center' || st.position === 'inside'
        ? st.position
        : 'outside';
    out.stroke = {
      enabled: true,
      size: readPsdUnitsValuePx(st.size, out.stroke.size),
      position: pos,
      color: psdColorToHex(st.color, out.stroke.color),
      opacity: typeof st.opacity === 'number' ? Math.round(st.opacity * 100) : out.stroke.opacity,
      blendMode: psdBlendModeToCamaleon(st.blendMode),
    };
  }

  if (!anyPresent) return undefined;
  return normalizeLayerStyles(out);
}

export function camaleonStylesToPsdEffects(
  styles: LayerStylesConfig | undefined
): PsdLayer['effects'] | undefined {
  if (!styles || !hasAnyLayerStyleConfigured(styles)) return undefined;
  const s = normalizeLayerStyles(styles);
  const effects: NonNullable<PsdLayer['effects']> = {
    disabled: !s.enabled,
    scale: 1,
  };

  if (s.dropShadow.enabled) {
    effects.dropShadow = [
      {
        enabled: true,
        present: true,
        showInDialog: true,
        color: hexToPsdRgb(s.dropShadow.color),
        opacity: Math.max(0, Math.min(1, s.dropShadow.opacity / 100)),
        blendMode: camaleonBlendModeToPsd(s.dropShadow.blendMode),
        angle: s.dropShadow.angle,
        useGlobalLight: false,
        distance: { units: 'Pixels', value: s.dropShadow.distance },
        choke: { units: 'Pixels', value: s.dropShadow.spread },
        size: { units: 'Pixels', value: s.dropShadow.size },
      },
    ];
  }

  if (s.outerGlow.enabled) {
    effects.outerGlow = {
      enabled: true,
      present: true,
      showInDialog: true,
      color: hexToPsdRgb(s.outerGlow.color),
      opacity: Math.max(0, Math.min(1, s.outerGlow.opacity / 100)),
      blendMode: camaleonBlendModeToPsd(s.outerGlow.blendMode),
      choke: { units: 'Pixels', value: s.outerGlow.spread },
      size: { units: 'Pixels', value: s.outerGlow.size },
    };
  }

  if (s.innerGlow.enabled) {
    effects.innerGlow = {
      enabled: true,
      present: true,
      showInDialog: true,
      color: hexToPsdRgb(s.innerGlow.color),
      opacity: Math.max(0, Math.min(1, s.innerGlow.opacity / 100)),
      blendMode: camaleonBlendModeToPsd(s.innerGlow.blendMode),
      choke: { units: 'Pixels', value: s.innerGlow.spread },
      size: { units: 'Pixels', value: s.innerGlow.size },
    };
  }

  if (s.stroke.enabled) {
    effects.stroke = [
      {
        enabled: true,
        present: true,
        showInDialog: true,
        fillType: 'color',
        position: s.stroke.position,
        size: { units: 'Pixels', value: s.stroke.size },
        color: hexToPsdRgb(s.stroke.color),
        opacity: Math.max(0, Math.min(1, s.stroke.opacity / 100)),
        blendMode: camaleonBlendModeToPsd(s.stroke.blendMode),
      },
    ];
  }

  return effects;
}

/**
 * Extracts 1-channel grayscale mask bytes (0..255) from a PSD RGBA PixelData buffer.
 */
export function extractMaskGrayFromPsdRgba(
  rgba: PixelData['data'],
  width: number,
  height: number
): Uint8ClampedArray {
  const count = Math.max(0, width * height);
  const gray = new Uint8ClampedArray(count);
  for (let i = 0; i < count; i++) {
    const sample = rgba[i * 4];
    gray[i] = rgba instanceof Uint16Array ? sample / 257 : rgba instanceof Float32Array ? sample * 255 : sample;
  }
  return gray;
}

/**
 * Expands 1-channel R8 grayscale mask bytes into RGBA PixelData expected by `ag-psd`.
 */
export function buildPsdMaskRgbaFromGray(
  gray: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): PixelData {
  const count = Math.max(0, width * height);
  const rgba = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count; i++) {
    const v = gray[i];
    const p = i * 4;
    rgba[p] = v;
    rgba[p + 1] = v;
    rgba[p + 2] = v;
    rgba[p + 3] = 255;
  }
  return { width, height, data: rgba };
}

/**
 * Crops an RGBA buffer tightly around non-transparent pixels (alpha > 0) to keep PSD files compact.
 */
export function trimRgbaToTightBounds(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): {
  left: number;
  top: number;
  width: number;
  height: number;
  data: Uint8ClampedArray;
} | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;

  for (let y = 0; y < height; y++) {
    const rowOff = y * width * 4;
    for (let x = 0; x < width; x++) {
      if (rgba[rowOff + x * 4 + 3] > 0) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) return null;
  if (minX === 0 && minY === 0 && maxX === width - 1 && maxY === height - 1) {
    return { left: 0, top: 0, width, height, data: rgba };
  }

  const outW = maxX - minX + 1;
  const outH = maxY - minY + 1;
  const out = new Uint8ClampedArray(outW * outH * 4);
  const srcStride = width * 4;
  const dstStride = outW * 4;
  for (let row = 0; row < outH; row++) {
    const srcStart = (minY + row) * srcStride + minX * 4;
    out.set(rgba.subarray(srcStart, srcStart + dstStride), row * dstStride);
  }
  return { left: minX, top: minY, width: outW, height: outH, data: out };
}

function resolveDpiFromPsd(psd: Psd): number {
  const res = psd.imageResources?.resolutionInfo;
  if (!res || !Number.isFinite(res.horizontalResolution) || res.horizontalResolution <= 0) {
    return 150;
  }
  const ppi =
    res.horizontalResolutionUnit === 'PPCM'
      ? res.horizontalResolution * 2.54
      : res.horizontalResolution;
  return Math.max(36, Math.min(2400, Math.round(ppi)));
}

function classifyIccDescriptionToProfileId(desc: string): ColorProfileId {
  const lower = desc.toLowerCase();
  if (lower.includes('image p3') || lower.includes('display p3') || lower.includes('p3 d65') || lower.includes('apple p3')) {
    return 'display-p3';
  }
  if (lower.includes('adobe rgb')) {
    return 'adobe-rgb';
  }
  if (lower.includes('prophoto') || lower.includes('romm')) {
    return 'prophoto-rgb';
  }
  if (lower.includes('rec.709') || lower.includes('rec709') || lower.includes('bt.709')) {
    return 'rec709';
  }
  return 'srgb';
}

function toPixelDataImage(
  raw: { width: number; height: number; data: Uint8ClampedArray | Uint8Array | Float32Array } | PixelData
): PixelData {
  const clamped =
    raw.data instanceof Uint8ClampedArray
      ? new Uint8ClampedArray(raw.data)
      : new Uint8ClampedArray(raw.data);
  return {
    width: raw.width,
    height: raw.height,
    data: clamped,
  };
}

/**
 * Parses a `.psd` binary buffer into a full Camaleon document, layer hierarchy, and SurfaceStore.
 */
export async function parsePsdBufferToProject(
  buffer: ArrayBuffer,
  fileName: string,
  options: {
    renderThumbnails?: boolean;
    onProgress?: (event: ProjectImportProgressEvent) => void;
  } = {}
): Promise<ParsedPsdProject> {
  const emitProgress = options.onProgress;
  emitProgress?.({
    stepId: 'psd-parse',
    label: 'Analizando estructura del archivo PSD',
    detail: fileName,
    percent: 16,
  });
  const { readPsd, decodeLayerPixels, getCompositeImageData } = await loadAgPsd();
  // Decode one layer at a time. Embedded source files and the merged preview
  // can otherwise double the peak memory of large 16-bit documents.
  const psd = readPsd(buffer, {
    useRawData: true, skipThumbnail: true, skipCompositeImageData: true,
  });
  const docW = Math.max(1, Math.round(psd.width || 1));
  const docH = Math.max(1, Math.round(psd.height || 1));

  if (
    docW > PROJECT_IMPORT_LIMITS.maxImageDimension ||
    docH > PROJECT_IMPORT_LIMITS.maxImageDimension ||
    docW * docH > PROJECT_IMPORT_LIMITS.maxPixelsPerSurface
  ) {
    throw new Error(
      `El archivo PSD (${docW}×${docH}px) excede el límite máximo soportado (${PROJECT_IMPORT_LIMITS.maxImageDimension}px).`
    );
  }

  const dpi = resolveDpiFromPsd(psd);
  const isSourceCmyk = Number(psd.colorMode) === 4;
  const embeddedIcc = psd.imageResources?.iccProfile;
  let workingProfile: ColorProfileId = 'srgb';
  let workingProfileName = isSourceCmyk
    ? 'CMYK (Convertido a sRGB de Trabajo)'
    : 'sRGB IEC61966-2.1';
  let workingCustomIccBase64: string | undefined;
  let colorSpace: 'srgb' | 'display-p3' = 'srgb';
  let needsIccConvertToSrgb = false;

  if (embeddedIcc && embeddedIcc.byteLength >= 128) {
    const inspected = await inspectIccBytesWithLcms(embeddedIcc).catch(() => null);
    if (inspected) {
      if (isSourceCmyk || inspected.colorSpace === 'CMYK') {
        workingProfileName = inspected.description
          ? `${inspected.description} → sRGB`
          : 'CMYK → sRGB';
      } else {
        workingProfileName = inspected.description || 'Perfil ICC incrustado';
        const matched = classifyIccDescriptionToProfileId(workingProfileName);
        if (matched === 'display-p3') {
          workingProfile = 'display-p3';
          colorSpace = 'display-p3';
        } else if (matched === 'srgb' || matched === 'rec709') {
          workingProfile = matched;
          colorSpace = 'srgb';
        } else {
          // Custom/wide ICC (e.g. Adobe RGB / ProPhoto / custom) — convert cleanly to sRGB/P3 working space
          workingProfile = matched;
          workingCustomIccBase64 = uint8ArrayToBase64(embeddedIcc);
          needsIccConvertToSrgb = true;
        }
      }
    }
  }

  const countPsdNodes = (nodes?: PsdLayer[], depth = 0): number => {
    if (depth > PROJECT_IMPORT_LIMITS.maxGroupDepth) throw new Error('Demasiados grupos PSD anidados.');
    if (!Array.isArray(nodes)) return 0;
    let total = 0;
    for (const n of nodes) {
      total += 1 + (Array.isArray(n.children) ? countPsdNodes(n.children, depth + 1) : 0);
    }
    return total;
  };
  const totalPsdNodes = Math.max(1, countPsdNodes(psd.children));
  if (totalPsdNodes > PROJECT_IMPORT_LIMITS.maxLayerCount) throw new Error('Demasiadas capas PSD.');
  // ag-psd's default decoded data limit is not applied to deferred reads.
  let remainingBytes = 2 * 1024 ** 3;
  emitProgress?.({
    stepId: 'psd-profile',
    label: 'Verificando dimensiones y perfil de color',
    detail: `${docW}×${docH} px · ${workingProfileName}`,
    percent: 30,
  });

  const stagedStore = new SurfaceStore();
  const layers: Layer[] = [];
  const renderThumbnails = options.renderThumbnails ?? typeof document !== 'undefined';
  const baseStamp = Date.now();
  let seq = 0;

  const convertPixelsIfNeeded = async (
    rgba: Uint8ClampedArray,
    width: number,
    height: number
  ): Promise<Uint8ClampedArray> => {
    if (!needsIccConvertToSrgb || !embeddedIcc) return rgba;
    const dstProfile = colorSpace === 'display-p3' ? 'display-p3' : 'srgb';
    const dstIcc = buildStandardIccProfileBytes(dstProfile);
    const converted = await transformRgbaBuffer(
      rgba,
      width,
      height,
      { id: workingProfile, iccBytes: embeddedIcc },
      { id: dstProfile, iccBytes: dstIcc },
      {
        intent: 'perceptual',
        blackPointCompensation: true,
      }
    ).catch(() => null);
    return converted ?? rgba;
  };

  const loadPixels = async (surf: TiledSurface, img: PixelData) => {
    const { data, width, height } = img;
    if (data instanceof Uint16Array || data instanceof Float32Array) {
      if (!needsIccConvertToSrgb) {
        loadSamples(surf, data, workingProfile);
        return;
      }
    }
    const bytes = data instanceof Uint16Array || data instanceof Float32Array
      ? Uint8ClampedArray.from(data, (v, i) => previewValue(v, i % 4, colorSpace, data instanceof Float32Array))
      : new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength);
    surf.loadFromFullRgba(await convertPixelsIfNeeded(bytes, width, height));
  };

  const attachMask = (psdMask: PsdLayer['mask'], layerId: string): LayerMask | undefined => {
    if (!psdMask || !psdMask.imageData) return undefined;
    const mW = Math.max(1, Math.round(psdMask.imageData.width));
    const mH = Math.max(1, Math.round(psdMask.imageData.height));
    const mX = Math.round(psdMask.left ?? 0);
    const mY = Math.round(psdMask.top ?? 0);
    const bgVal: 0 | 255 = (psdMask.defaultColor ?? 255) >= 128 ? 255 : 0;
    const maskId = `mask_psd_${layerId}`;
    const maskSurfId = `surf_${maskId}`;
    const gray = extractMaskGrayFromPsdRgba(
      psdMask.imageData.data,
      mW,
      mH
    );

    const maskSurf = stagedStore.create(maskSurfId, mW, mH, [bgVal, 0, 0, 0], 1);
    maskSurf.writeRect(0, 0, mW, mH, gray);

    return {
      id: maskId,
      imageDataUrl: '',
      surfaceId: maskSurfId,
      surfaceVersion: maskSurf.version,
      thumbnailUrl: renderThumbnails ? stagedStore.renderThumbnailDataUrl(maskSurfId) : undefined,
      enabled: !psdMask.disabled,
      linked: psdMask.positionRelativeToLayer !== false,
      density: Math.max(0, Math.min(100, Math.round(((psdMask.userMaskDensity ?? 255) / 255) * 100))),
      feather: Math.max(0, Math.min(100, Math.round(psdMask.userMaskFeather ?? 0))),
      backgroundValue: bgVal,
      x: mX,
      y: mY,
      width: mW,
      height: mH,
    };
  };

  const sources = new Map<string, NonNullable<Layer['smartObjectData']>>();
  const embedded = new Map(psd.linkedFiles?.map(file => [file.id, file]));
  function smartSource(node: PsdLayer, width: number, height: number) {
    const placed = node.placedLayer;
    if (!placed) return;
    const cached = sources.get(placed.id);
    if (cached) return cached;
    const file = embedded.get(placed.id);
    // Use the file signature, not the linked filename. Never fetch external links.
    if (file?.data?.length && file.data.length <= PROJECT_IMPORT_LIMITS.maxEntryBytes) {
      try {
        const header = inspectEncodedRasterHeader(file.data, PROJECT_IMPORT_LIMITS, node.name || 'PSD');
        const source = {
          sourceId: placed.id, originalType: 'raster' as const,
          originalWidth: header.width, originalHeight: header.height,
          originalImageDataUrl: `data:${header.mime};base64,${bytesToBase64(file.data)}`,
        };
        sources.set(placed.id, source);
        return source;
      } catch {
        // Unsupported embedded formats retain their rendered pixels for replacement.
      }
    }
    return { originalType: 'raster' as const, originalWidth: width, originalHeight: height };
  }

  const visitNodes = async (nodes: PsdLayer[], parentId: string | null) => {
    for (const node of nodes) {
      seq += 1;
      const layerId = `layer_psd_${baseStamp}_${seq}`;
      const name = (node.name || `Capa ${seq}`).trim();
      emitProgress?.({
        stepId: 'psd-layers',
        label: 'Importando capas y máscaras PSD',
        detail: `${seq}/${totalPsdNodes}: ${name}`,
        percent: 34 + Math.round((seq / totalPsdNodes) * 54),
      });
      const visible = !node.hidden;
      const opacity = Math.max(0, Math.min(1, node.opacity ?? 1));
      const blendMode = psdBlendModeToCamaleon(node.blendMode);
      for (const bounds of [node, node.mask, node.realMask]) {
        if (!bounds) continue;
        const w = (bounds.right ?? 0) - (bounds.left ?? 0);
        const h = (bounds.bottom ?? 0) - (bounds.top ?? 0);
        if (bounds !== node || !node.children) {
          remainingBytes -= Math.max(0, w) * Math.max(0, h) * (isSourceCmyk ? 5 : 4) *
            Math.max(1, (psd.bitsPerChannel ?? 8) / 8);
        }
        if (remainingBytes < 0 || w > PROJECT_IMPORT_LIMITS.maxImageDimension || h > PROJECT_IMPORT_LIMITS.maxImageDimension ||
            w * h > PROJECT_IMPORT_LIMITS.maxPixelsPerSurface) {
          throw new Error(`La capa PSD «${name}» excede el tamaño máximo permitido.`);
        }
      }
      if (node.rawData) decodeLayerPixels(node, true);
      const mask = attachMask(node.mask, layerId);
      if (node.mask) delete node.mask.imageData;
      if (node.realMask) delete node.realMask.imageData;
      const clippingMask = node.clipping ? true : undefined;
      const layerStyles = psdEffectsToCamaleonStyles(node.effects);

      if (Array.isArray(node.children)) {
        const groupLayer: Layer = {
          id: layerId,
          name,
          type: 'group',
          passThrough: node.blendMode === 'pass through',
          visible,
          locked: Boolean(node.protected?.position || node.protected?.composite),
          opacity,
          blendMode,
          parentId,
          collapsed: node.opened === false,
          clippingMask,
          layerStyles,
          x: 0,
          y: 0,
          mask,
        };
        await visitNodes(node.children, layerId);
        layers.push(groupLayer);
        continue;
      }

      if (node.text && typeof node.text.text === 'string' && node.text.text.trim().length > 0) {
        const textObj = psdTextNodeToVectorObject(
          node.text,
          node.left,
          node.top,
          node.right,
          node.bottom,
          `txt_${layerId}`
        );
        layers.push({
          id: layerId,
          name,
          type: 'text',
          visible,
          locked: Boolean(node.protected?.position || node.protected?.composite),
          opacity,
          blendMode,
          parentId,
          clippingMask,
          layerStyles,
          x: 0,
          y: 0,
          width: docW,
          height: docH,
          rotation: 0,
          objects: [textObj],
          mask,
        });
        continue;
      }

      let adjustmentData = adjustmentFromPsd(node);
      if (node.adjustment?.type === 'color lookup' && node.adjustment.profile) {
        const cube = await sampleRgbDeviceLink(node.adjustment.profile, CUBE_EDGE).catch(() => undefined);
        if (cube) adjustmentData = { ...structuredClone(DEFAULT_CURVES), lookupRGB: uint8ArrayToBase64(cube) };
      }
      if (adjustmentData) {
        layers.push({
          id: layerId, name, type: 'adjustment', adjustmentData, visible, opacity, blendMode, parentId,
          locked: Boolean(node.protected?.position || node.protected?.composite),
          x: 0, y: 0, width: docW, height: docH, clippingMask, layerStyles, mask,
        });
        delete node.imageData;
        continue;
      }
      const img = node.imageData;
      delete node.imageData;
      const lX = Math.round(node.left ?? 0);
      const lY = Math.round(node.top ?? 0);
      const lW = Math.max(1, Math.round(img?.width ?? (((node.right ?? 0) - (node.left ?? 0)) || docW)));
      const lH = Math.max(1, Math.round(img?.height ?? (((node.bottom ?? 0) - (node.top ?? 0)) || docH)));
      const surfId = `surf_${layerId}`;
      const surf = stagedStore.create(surfId, lW, lH, [0, 0, 0, 0], 4);

      if (img && img.data && img.width > 0 && img.height > 0) {
        await loadPixels(surf, img);
      }

      const contentBounds = surf.computeContentBounds();
      const smartObjectData = smartSource(node, lW, lH);
      layers.push({
        id: layerId,
        name,
        type: smartObjectData ? 'smart_object' : 'raster',
        smartObjectData,
        visible,
        locked: Boolean(node.protected?.position || node.protected?.composite),
        opacity,
        blendMode,
        parentId,
        clippingMask,
        layerStyles,
        x: lX,
        y: lY,
        width: lW,
        height: lH,
        rotation: 0,
        surfaceId: surfId,
        surfaceVersion: surf.version,
        surfaceWidth: lW,
        surfaceHeight: lH,
        thumbnailUrl: renderThumbnails ? stagedStore.renderThumbnailDataUrl(surfId) : undefined,
        imageDataUrl: '',
        contentBounds,
        mask,
      });
    }
  };

  if (psd.children && psd.children.length > 0) {
    await visitNodes(psd.children, null);
  } else {
    const composite = getCompositeImageData(psd);
    if (!composite) throw new Error('El archivo PSD no contiene capas ni datos de imagen legibles.');
    // Flattened PSD without explicit layer records
    const layerId = `layer_psd_${baseStamp}_1`;
    const surfId = `surf_${layerId}`;
    const surf = stagedStore.create(surfId, docW, docH, [0, 0, 0, 0], 4);
    await loadPixels(surf, composite);
    layers.push({
      id: layerId,
      name: 'Fondo',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: null,
      x: 0,
      y: 0,
      width: docW,
      height: docH,
      rotation: 0,
      surfaceId: surfId,
      surfaceVersion: surf.version,
      surfaceWidth: docW,
      surfaceHeight: docH,
      thumbnailUrl: renderThumbnails ? stagedStore.renderThumbnailDataUrl(surfId) : undefined,
      imageDataUrl: '',
      contentBounds: surf.computeContentBounds(),
    });
  }

  // Note: if converted from wide ICC to sRGB/P3, reflect normalized working profile on document
  if (needsIccConvertToSrgb) {
    workingProfile = colorSpace;
    workingProfileName =
      colorSpace === 'display-p3' ? 'Display P3' : 'sRGB IEC61966-2.1';
    workingCustomIccBase64 = undefined;
  }

  const doc: DocumentSettings = {
    id: `doc_psd_${baseStamp}`,
    name: stripProjectFileExtension(fileName),
    bitDepth: !needsIccConvertToSrgb && (psd.bitsPerChannel === 16 || psd.bitsPerChannel === 32)
      ? psd.bitsPerChannel : 8,
    mode: 'hybrid',
    width: docW,
    height: docH,
    unit: 'px',
    dpi,
    backgroundColor: 'transparent',
    colorSpace,
    workingProfile,
    workingProfileName,
    workingCustomIccBase64,
    blendColorPolicy: 'srgb-companded',
    colorManagementVersion: 2,
  };

  const sanitizedLayers = sanitizeOrphanClippingMasks(layers);
  emitProgress?.({
    stepId: 'psd-finalize',
    label: 'Finalizando jerarquía de capas PSD',
    detail: `${sanitizedLayers.length} capas listas`,
    percent: 92,
  });

  return {
    document: doc,
    layers: sanitizedLayers,
    stagedStore,
    detectedProfileName: workingProfileName,
  };
}

export interface PsdExportLayerRasterizer {
  (layer: Layer): Promise<{
    left: number;
    top: number;
    width: number;
    height: number;
    data: Uint8ClampedArray;
  } | null>;
}

/**
 * Pure tree builder converting flat bottom-to-top Camaleon layers into `ag-psd` nested `PsdLayer[]`.
 * Exported separately for deterministic unit testing in Node.
 */
export async function buildPsdTreeFromCamaleonLayers(
  layers: Layer[],
  store: SurfaceStore,
  rasterizeNonRasterLayer: PsdExportLayerRasterizer,
  linkedFiles: NonNullable<Psd['linkedFiles']> = []
): Promise<PsdLayer[]> {
  const sourceIds = new Map<string, string>();
  const byParent = new Map<string | null, Layer[]>();
  for (const l of layers) {
    const pid = l.parentId ?? null;
    const list = byParent.get(pid) ?? [];
    list.push(l);
    byParent.set(pid, list);
  }

  const buildMaskData = (mask: LayerMask | undefined): PsdLayer['mask'] | undefined => {
    if (!mask) return undefined;
    const surf = mask.surfaceId ? store.get(mask.surfaceId) : undefined;
    if (!surf) return undefined;
    const mW = surf.width;
    const mH = surf.height;
    const gray =
      surf.channels === 1
        ? surf.readGrayRect(0, 0, mW, mH)
        : (() => {
            const rgba = surf.readRect(0, 0, mW, mH);
            const g = new Uint8ClampedArray(mW * mH);
            for (let i = 0; i < mW * mH; i++) g[i] = rgba[i * 4];
            return g;
          })();
    const pixelData = buildPsdMaskRgbaFromGray(gray, mW, mH);
    const mX = Math.round(mask.x || 0);
    const mY = Math.round(mask.y || 0);
    return {
      left: mX,
      top: mY,
      right: mX + mW,
      bottom: mY + mH,
      defaultColor: (mask.backgroundValue ?? 255) >= 128 ? 255 : 0,
      disabled: !mask.enabled,
      positionRelativeToLayer: mask.linked,
      userMaskDensity: Math.max(0, Math.min(255, Math.round((mask.density / 100) * 255))),
      userMaskFeather: Math.max(0, mask.feather || 0),
      imageData: toPixelDataImage(pixelData),
    };
  };

  const convertList = async (parentId: string | null): Promise<PsdLayer[]> => {
    const items = byParent.get(parentId) ?? [];
    const out: PsdLayer[] = [];

    for (const l of items) {
      const baseProps: Partial<PsdLayer> = {
        name: l.name,
        hidden: !l.visible,
        opacity: Math.max(0, Math.min(1, l.opacity)),
        blendMode: camaleonBlendModeToPsd(l.blendMode, l.type === 'group' && l.passThrough !== false),
        mask: buildMaskData(l.mask),
        ...(l.clippingMask ? { clipping: true } : {}),
        ...(hasAnyLayerStyleConfigured(l.layerStyles)
          ? { effects: camaleonStylesToPsdEffects(l.layerStyles) }
          : {}),
      };

      if (l.type === 'group') {
        const children = await convertList(l.id);
        out.push({
          ...baseProps,
          opened: !l.collapsed,
          children,
        });
        continue;
      }

      const smart = l.smartObjectData;
      if (l.type === 'smart_object' && smart?.originalImageDataUrl && smart.originalWidth && smart.originalHeight) {
        const key = smart.sourceId ?? l.id;
        let id = sourceIds.get(key);
        if (!id) {
          const source = parseBase64DataUrl(smart.originalImageDataUrl);
          if (source && ['jpg', 'png', 'webp'].includes(source.ext)) {
            id = crypto.randomUUID();
            sourceIds.set(key, id);
            linkedFiles.push({
              id, name: `source-${id}.${source.ext}`, data: base64ToBytes(source.base64),
              type: source.ext === 'jpg' ? 'JPEG' : source.ext === 'png' ? 'png ' : 'WEBP',
            });
          }
        }
        if (id) {
          const w = l.width ?? smart.originalWidth, h = l.height ?? smart.originalHeight;
          const angle = (l.rotation || 0) * Math.PI / 180;
          const cos = Math.cos(angle), sin = Math.sin(angle);
          const transform = [[-1,-1],[1,-1],[1,1],[-1,1]].flatMap(([x,y]) => [
            (l.x ?? 0) + (w + x*w*cos - y*h*sin)/2,
            (l.y ?? 0) + (h + x*w*sin + y*h*cos)/2,
          ]);
          baseProps.placedLayer = {
            id, placed: crypto.randomUUID(), type: 'raster', transform,
            width: smart.originalWidth, height: smart.originalHeight,
          };
        }
      }

      // Fast path for unrotated raster layers backed directly by a TiledSurface
      if (
        l.type === 'raster' &&
        l.surfaceId &&
        store.has(l.surfaceId) &&
        Math.abs(l.rotation || 0) < 0.01
      ) {
        const surf = store.get(l.surfaceId)!;
        if (
          Math.abs((l.width ?? surf.width) - surf.width) <= 1 &&
          Math.abs((l.height ?? surf.height) - surf.height) <= 1
        ) {
          const rgba = surf.readRect(0, 0, surf.width, surf.height);
          const trimmed = trimRgbaToTightBounds(rgba, surf.width, surf.height);
          if (trimmed) {
            const left = Math.round(l.x) + trimmed.left;
            const top = Math.round(l.y) + trimmed.top;
            out.push({
              ...baseProps,
              left,
              top,
              right: left + trimmed.width,
              bottom: top + trimmed.height,
              imageData: toPixelDataImage({
                width: trimmed.width,
                height: trimmed.height,
                data: trimmed.data,
              }),
            });
          } else {
            out.push({
              ...baseProps,
              left: 0,
              top: 0,
              right: 0,
              bottom: 0,
            });
          }
          continue;
        }
      }

      // Text layer -> export editable Type metadata alongside rasterized preview (or bounds fallback)
      const primaryTextObj =
        l.type === 'text' ? l.objects?.find(o => o.type === 'text') : undefined;
      if (primaryTextObj) {
        const psdText = camaleonTextObjectToPsdTextData(primaryTextObj, l.x || 0, l.y || 0);
        const rendered = await rasterizeNonRasterLayer(l);
        if (rendered) {
          const trimmed = trimRgbaToTightBounds(rendered.data, rendered.width, rendered.height);
          if (trimmed) {
            const left = rendered.left + trimmed.left;
            const top = rendered.top + trimmed.top;
            out.push({
              ...baseProps,
              left,
              top,
              right: left + trimmed.width,
              bottom: top + trimmed.height,
              text: psdText,
              imageData: toPixelDataImage({
                width: trimmed.width,
                height: trimmed.height,
                data: trimmed.data,
              }),
            });
            continue;
          }
        }
        out.push({
          ...baseProps,
          left: Math.round(psdText.left ?? 0),
          top: Math.round(psdText.top ?? 0),
          right: Math.round(psdText.right ?? 0),
          bottom: Math.round(psdText.bottom ?? 0),
          text: psdText,
        });
        continue;
      }

      // Render non-raster or transformed layers cleanly at full document resolution
      const rendered = await rasterizeNonRasterLayer(l);
      if (rendered) {
        const trimmed = trimRgbaToTightBounds(rendered.data, rendered.width, rendered.height);
        if (trimmed) {
          const left = rendered.left + trimmed.left;
          const top = rendered.top + trimmed.top;
          out.push({
            ...baseProps,
            left,
            top,
            right: left + trimmed.width,
            bottom: top + trimmed.height,
            imageData: toPixelDataImage({
              width: trimmed.width,
              height: trimmed.height,
              data: trimmed.data,
            }),
          });
          continue;
        }
      }

      out.push({
        ...baseProps,
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
      });
    }

    return out;
  };

  return convertList(null);
}

/**
 * Exports a Camaleon document + layered hierarchy into a standard `.psd` Blob.
 */
export async function exportCamaleonToPsdBlob(
  doc: DocumentSettings,
  layers: Layer[],
  store: SurfaceStore,
  options: {
    includeBackground?: boolean;
    embedIccProfile?: boolean;
    iccBytes?: Uint8Array;
    colorMode?: 'rgb' | 'cmyk';
  } = {}
): Promise<Blob> {
  const docW = Math.max(1, Math.round(doc.width));
  const docH = Math.max(1, Math.round(doc.height));
  const dpi = Math.max(36, Math.round(doc.dpi || 150));
  const useCmyk = options.colorMode === 'cmyk';

  const rasterizeStandaloneLayer: PsdExportLayerRasterizer = async layer => {
    const standalone: Layer = {
      ...layer,
      visible: true,
      opacity: 1,
      blendMode: 'normal',
      parentId: null,
      clippingMask: false,
      layerStyles: undefined,
      mask: undefined,
    };
    const rgba = await renderDocumentToRgbaSmart(doc, [standalone], store, {
      includeBackground: false,
      blendColorPolicy: doc.blendColorPolicy,
    });
    return { left: 0, top: 0, width: docW, height: docH, data: rgba };
  };

  const linkedFiles: NonNullable<Psd['linkedFiles']> = [];
  const psdChildren = await buildPsdTreeFromCamaleonLayers(
    layers,
    store,
    rasterizeStandaloneLayer,
    linkedFiles
  );

  // Add optional document backdrop layer at bottom if transparent isn't active and no background layer covers it
  if (
    options.includeBackground &&
    doc.backgroundColor &&
    doc.backgroundColor !== 'transparent'
  ) {
    const hasBgFill = layers.some(
      l =>
        l.visible &&
        l.type === 'adjustment' &&
        l.adjustmentData?.type === 'color-fill' &&
        !l.parentId
    );
    if (!hasBgFill) {
      const hex = doc.backgroundColor.replace('#', '');
      const r = parseInt(hex.slice(0, 2) || 'ff', 16) || 255;
      const g = parseInt(hex.slice(2, 4) || 'ff', 16) || 255;
      const b = parseInt(hex.slice(4, 6) || 'ff', 16) || 255;
      const bgData = new Uint8ClampedArray(docW * docH * 4);
      for (let i = 0; i < bgData.length; i += 4) {
        bgData[i] = r;
        bgData[i + 1] = g;
        bgData[i + 2] = b;
        bgData[i + 3] = 255;
      }
      psdChildren.unshift({
        name: 'Fondo del Documento',
        left: 0,
        top: 0,
        right: docW,
        bottom: docH,
        opacity: 1,
        blendMode: 'normal',
        imageData: toPixelDataImage({ width: docW, height: docH, data: bgData }),
      });
    }
  }

  // Render composite preview for OS/Photoshop thumbnail compatibility
  const compositeRgba = await renderDocumentToRgbaSmart(doc, layers, store, {
    includeBackground: options.includeBackground ?? doc.backgroundColor !== 'transparent',
    blendColorPolicy: doc.blendColorPolicy,
  });

  let iccProfile: Uint8Array | undefined;
  if (!useCmyk && options.embedIccProfile !== false) {
    if (options.iccBytes && options.iccBytes.byteLength >= 128) {
      iccProfile = options.iccBytes;
    } else {
      const profileId = doc.workingProfile || doc.colorSpace || 'srgb';
      if (isBuiltinProfileId(profileId)) {
        iccProfile = buildStandardIccProfileBytes(profileId);
      } else {
        iccProfile = buildStandardIccProfileBytes('srgb');
      }
    }
  }

  const psd: Psd = {
    width: docW,
    height: docH,
    channels: useCmyk ? 5 : 4,
    bitsPerChannel: 8,
    colorMode: (useCmyk ? 4 : 3) as ColorMode, // 4=CMYK, 3=RGB
    children: psdChildren,
    ...(linkedFiles.length ? { linkedFiles } : {}),
    imageData: toPixelDataImage({ width: docW, height: docH, data: compositeRgba }),
    imageResources: {
      resolutionInfo: {
        horizontalResolution: dpi,
        horizontalResolutionUnit: 'PPI',
        widthUnit: 'Inches',
        verticalResolution: dpi,
        verticalResolutionUnit: 'PPI',
        heightUnit: 'Inches',
      },
      iccProfile,
    },
  };

  const { writePsd } = await loadAgPsd();
  const outArrayBuffer = writePsd(psd, {
    trimImageData: true,
    noBackground: doc.backgroundColor === 'transparent',
  });

  return new Blob([outArrayBuffer], { type: 'image/vnd.adobe.photoshop' });
}

/**
 * Helper verifying whether a TiledSurface is empty/transparent (exported for test assertions).
 */
export function isSurfaceNonEmpty(surf: TiledSurface): boolean {
  return surf.tiles.size > 0;
}
