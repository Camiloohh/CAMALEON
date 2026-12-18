/**
 * Layer-Pixel Integration Operations for Active Raster Selections:
 * - Brush/Eraser/Mask/FloodFill & Filter selection clipping (0..255 smooth alpha mask)
 * - Delete selected pixels cleanly without fringes
 * - Copy / Duplicate selected pixels into tight TiledSurface cutouts
 * - Free Transform Selected Content Only (extract cutout, punch clean base hole,
 *   and premultiplied-bilinear resample back onto layer + transform selection mask with ZERO dark halos!)
 */
import { applyHomography, inverseQuad, getDefaultQuadCorners, type QuadCorners } from '../utils/perspectiveTransform';
import { PROJECT_IMPORT_LIMITS } from '../utils/projectLimits';
import { SurfaceStore } from './SurfaceStore';
import { ContentRect, TILE_SIZE, TileSurfaceDelta, TiledSurface } from './TiledSurface';
import {
  LayerSpatialRect,
  evaluateSelectionBounds,
  clearSelectionWithDelta,
  getSelectionAlphaAt,
  applyAlphaPatchToSelectionWithDelta,
} from './selectionEngine';

export interface SelectionClipContext {
  selSurface: TiledSurface;
  layerRect: LayerSpatialRect;
  surfWidth: number;
  surfHeight: number;
}

export interface SelectionDocStepper {
  selSurface: TiledSurface;
  originDocX: number;
  originDocY: number;
  dDocX_dx: number;
  dDocY_dx: number;
  dDocX_dy: number;
  dDocY_dy: number;
  uniformAlpha: number | null;
}

/**
 * Precomputes the exact 2D affine mapping from layer-surface pixel coordinates (sx, sy)
 * to document coordinates (docX, docY) so per-pixel selection clipping requires only additions.
 */
export function createSelectionDocStepper(clip: SelectionClipContext): SelectionDocStepper {
  const { selSurface, layerRect, surfWidth, surfHeight } = clip;
  const lw = layerRect.width || surfWidth;
  const lh = layerRect.height || surfHeight;
  const lx = layerRect.x || 0;
  const ly = layerRect.y || 0;
  const rotDeg = layerRect.rotation || 0;

  const invW = lw / Math.max(1, surfWidth);
  const invH = lh / Math.max(1, surfHeight);
  const uniformAlpha = selSurface.tiles.size === 0 ? selSurface.defaultFill[3] : null;

  if (Math.abs(rotDeg) <= 0.001) {
    return {
      selSurface,
      originDocX: lx + 0.5 * invW,
      originDocY: ly + 0.5 * invH,
      dDocX_dx: invW,
      dDocY_dx: 0,
      dDocX_dy: 0,
      dDocY_dy: invH,
      uniformAlpha,
    };
  }

  const cx = lx + lw * 0.5;
  const cy = ly + lh * 0.5;
  const rad = (rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const baseDx = lx + 0.5 * invW - cx;
  const baseDy = ly + 0.5 * invH - cy;

  return {
    selSurface,
    originDocX: cx + baseDx * cos - baseDy * sin,
    originDocY: cy + baseDx * sin + baseDy * cos,
    dDocX_dx: invW * cos,
    dDocY_dx: invW * sin,
    dDocX_dy: -invH * sin,
    dDocY_dy: invH * cos,
    uniformAlpha,
  };
}

/**
 * Samples selection alpha (0..255) corresponding to a pixel coordinate (sx, sy) inside a layer's TiledSurface.
 */
export function sampleSelectionAlphaAtLayerSurfacePixel(
  clip: SelectionClipContext,
  sx: number,
  sy: number
): number {
  const { selSurface, layerRect, surfWidth, surfHeight } = clip;
  const lw = layerRect.width || surfWidth;
  const lh = layerRect.height || surfHeight;
  const lx = layerRect.x || 0;
  const ly = layerRect.y || 0;
  const rotDeg = layerRect.rotation || 0;

  let docX = lx + ((sx + 0.5) * lw) / Math.max(1, surfWidth);
  let docY = ly + ((sy + 0.5) * lh) / Math.max(1, surfHeight);

  if (Math.abs(rotDeg) > 0.001) {
    const cx = lx + lw * 0.5;
    const cy = ly + lh * 0.5;
    const rad = (rotDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const dx = docX - cx;
    const dy = docY - cy;
    docX = cx + dx * cos - dy * sin;
    docY = cy + dx * sin + dy * cos;
  }

  return getSelectionAlphaAt(selSurface, docX, docY);
}

/**
 * Blends two straight-alpha RGBA pixels (`base` -> `after`) by normalized selection
 * coverage `t` in (0, 1) strictly in premultiplied alpha space and unpremultiplies back,
 * preventing dark/gray borders along anti-aliased or feathered selection boundaries.
 */
export function writePremultSelectionBlend(
  outBuf: Uint8ClampedArray,
  p: number,
  baseR: number,
  baseG: number,
  baseB: number,
  baseA: number,
  afterR: number,
  afterG: number,
  afterB: number,
  afterA: number,
  t: number
): void {
  const clampedT = t <= 0 ? 0 : t >= 1 ? 1 : t;
  const inv = 1 - clampedT;
  const wBase = baseA * inv;
  const wAfter = afterA * clampedT;
  const outAf = wBase + wAfter;
  const outA = outAf >= 255 ? 255 : Math.round(outAf);
  if (outA <= 0) {
    outBuf[p] = 0;
    outBuf[p + 1] = 0;
    outBuf[p + 2] = 0;
    outBuf[p + 3] = 0;
    return;
  }
  const invOutA = 1 / outAf;
  outBuf[p] = Math.min(255, Math.round((baseR * wBase + afterR * wAfter) * invOutA));
  outBuf[p + 1] = Math.min(255, Math.round((baseG * wBase + afterG * wAfter) * invOutA));
  outBuf[p + 2] = Math.min(255, Math.round((baseB * wBase + afterB * wAfter) * invOutA));
  outBuf[p + 3] = outA;
}

/**
 * Clips an entire RGBA pixel buffer transition (`beforeRgba` -> `afterRgba`) strictly to active selection.
 */
export function applySelectionMaskToAdjustedBuffer(
  beforeRgba: Uint8ClampedArray,
  afterRgba: Uint8ClampedArray,
  clip: SelectionClipContext
): Uint8ClampedArray {
  const w = clip.surfWidth;
  const h = clip.surfHeight;
  const out = new Uint8ClampedArray(beforeRgba.length);

  for (let sy = 0; sy < h; sy++) {
    for (let sx = 0; sx < w; sx++) {
      const idx = sy * w + sx;
      const p = idx * 4;
      const selA = sampleSelectionAlphaAtLayerSurfacePixel(clip, sx, sy);
      if (selA <= 0) {
        out[p] = beforeRgba[p];
        out[p + 1] = beforeRgba[p + 1];
        out[p + 2] = beforeRgba[p + 2];
        out[p + 3] = beforeRgba[p + 3];
      } else if (selA >= 255) {
        out[p] = afterRgba[p];
        out[p + 1] = afterRgba[p + 1];
        out[p + 2] = afterRgba[p + 2];
        out[p + 3] = afterRgba[p + 3];
      } else {
        writePremultSelectionBlend(
          out,
          p,
          beforeRgba[p],
          beforeRgba[p + 1],
          beforeRgba[p + 2],
          beforeRgba[p + 3],
          afterRgba[p],
          afterRgba[p + 1],
          afterRgba[p + 2],
          afterRgba[p + 3],
          selA / 255
        );
      }
    }
  }
  return out;
}

/**
 * Deletes ONLY selected pixels from a raster layer surface cleanly, preserving straight RGB on semi-transparent edges.
 */
export function deleteSelectedPixelsWithDelta(
  layerSurface: TiledSurface,
  selSurface: TiledSurface,
  layerRect: LayerSpatialRect
): TileSurfaceDelta | null {
  const { hasSelection, bounds } = evaluateSelectionBounds(selSurface);
  if (!hasSelection || !bounds) return null;

  const clip: SelectionClipContext = {
    selSurface,
    layerRect,
    surfWidth: layerSurface.width,
    surfHeight: layerSurface.height,
  };

  const delta = layerSurface.beginDelta();
  const touchedKeys = new Set<number>();

  // Scan all allocated tiles (or if layer defaultFill has alpha > 0, scan tiles intersecting selection)
  const keysToCheck = Array.from(layerSurface.tiles.keys());
  if (layerSurface.defaultFill[3] > 0) {
    for (let ty = 0; ty < layerSurface.rows; ty++) {
      for (let tx = 0; tx < layerSurface.cols; tx++) {
        keysToCheck.push(layerSurface.getTileKey(tx, ty));
      }
    }
  }

  const seen = new Set<number>();
  for (const key of keysToCheck) {
    if (seen.has(key)) continue;
    seen.add(key);

    const existing = layerSurface.getTile(key);
    const tc = layerSurface.getTileCoordsByKey(key);
    let tileChanged = false;
    let working: Uint8ClampedArray | null = null;

    for (let ly = 0; ly < tc.height; ly++) {
      const sy = tc.y + ly;
      for (let lx = 0; lx < tc.width; lx++) {
        const sx = tc.x + lx;
        const p = (ly * tc.width + lx) * 4;
        const origA = existing ? existing[p + 3] : layerSurface.defaultFill[3];
        if (origA === 0) continue;

        const selA = sampleSelectionAlphaAtLayerSurfacePixel(clip, sx, sy);
        if (selA <= 0) continue;

        if (!working) {
          delta.beforeTiles.push([key, existing ? new Uint8ClampedArray(existing) : null]);
          working = layerSurface.getOrCreateTile(key);
          tileChanged = true;
        }
        const nextA = selA >= 255 ? 0 : Math.max(0, Math.round(origA * (1 - selA / 255)));
        if (nextA === 0) {
          working[p] = 0;
          working[p + 1] = 0;
          working[p + 2] = 0;
          working[p + 3] = 0;
        } else {
          working[p + 3] = nextA;
        }
      }
    }

    if (tileChanged) {
      layerSurface.pruneIfUniform(key);
      layerSurface.markTileDirty(key);
      touchedKeys.add(key);
    }
  }

  if (touchedKeys.size === 0) return null;
  return layerSurface.commitDelta(delta);
}

/**
 * Extracts selected pixels into a tight-bounded TiledSurface cutout in document coordinates.
 */
export function copySelectedPixelsToSurface(
  layerSurface: TiledSurface,
  selSurface: TiledSurface,
  layerRect: LayerSpatialRect,
  docW: number,
  docH: number,
  cutoutSurfaceId: string,
  store: SurfaceStore
): {
  surface: TiledSurface;
  bounds: ContentRect;
} | null {
  const { hasSelection, bounds: selBounds } = evaluateSelectionBounds(selSurface);
  if (!hasSelection || !selBounds) return null;

  const lx = layerRect.x || 0;
  const ly = layerRect.y || 0;
  const lw = layerRect.width || layerSurface.width;
  const lh = layerRect.height || layerSurface.height;
  const rotDeg = layerRect.rotation || 0;
  const scaleX = layerSurface.width / Math.max(1, lw);
  const scaleY = layerSurface.height / Math.max(1, lh);

  const rx0 = Math.max(0, selBounds.x);
  const ry0 = Math.max(0, selBounds.y);
  const rx1 = Math.min(docW, selBounds.x + selBounds.width);
  const ry1 = Math.min(docH, selBounds.y + selBounds.height);
  const pw = rx1 - rx0;
  const ph = ry1 - ry0;
  if (pw <= 0 || ph <= 0) return null;

  const cx = lx + lw * 0.5;
  const cy = ly + lh * 0.5;
  const rad = (-rotDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  // Extract straight RGBA in [rx0..rx1, ry0..ry1] and find tight opaque bounds
  const buf = new Uint8ClampedArray(pw * ph * 4);
  let minX = pw;
  let minY = ph;
  let maxX = -1;
  let maxY = -1;

  for (let py = 0; py < ph; py++) {
    const docY = ry0 + py + 0.5;
    for (let px = 0; px < pw; px++) {
      const selA = getSelectionAlphaAt(selSurface, rx0 + px, ry0 + py);
      if (selA <= 0) continue;

      const docX = rx0 + px + 0.5;
      let sx: number;
      let sy: number;
      if (Math.abs(rotDeg) > 0.001) {
        const ddx = docX - cx;
        const ddy = docY - cy;
        const unrotX = cx + ddx * cos - ddy * sin;
        const unrotY = cy + ddx * sin + ddy * cos;
        sx = Math.floor((unrotX - lx) * scaleX);
        sy = Math.floor((unrotY - ly) * scaleY);
      } else {
        sx = Math.floor((docX - lx) * scaleX);
        sy = Math.floor((docY - ly) * scaleY);
      }
      if (sx < 0 || sy < 0 || sx >= layerSurface.width || sy >= layerSurface.height) continue;

      const tx = Math.floor(sx / TILE_SIZE);
      const ty = Math.floor(sy / TILE_SIZE);
      const tile = layerSurface.getTile(layerSurface.getTileKey(tx, ty));
      let r: number;
      let g: number;
      let b: number;
      let a: number;
      if (!tile) {
        [r, g, b, a] = layerSurface.defaultFill;
      } else {
        const tw = Math.min(TILE_SIZE, layerSurface.width - tx * TILE_SIZE);
        const tp = ((sy - ty * TILE_SIZE) * tw + (sx - tx * TILE_SIZE)) * 4;
        r = tile[tp];
        g = tile[tp + 1];
        b = tile[tp + 2];
        a = tile[tp + 3];
      }
      if (a <= 0) continue;

      const outA = Math.round((a * selA) / 255);
      if (outA <= 0) continue;

      const p = (py * pw + px) * 4;
      buf[p] = r;
      buf[p + 1] = g;
      buf[p + 2] = b;
      buf[p + 3] = outA;

      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
  }

  if (maxX < minX || maxY < minY) return null;

  const tightX = rx0 + minX;
  const tightY = ry0 + minY;
  const tightW = maxX - minX + 1;
  const tightH = maxY - minY + 1;
  const tightRgba = new Uint8ClampedArray(tightW * tightH * 4);
  for (let row = 0; row < tightH; row++) {
    const srcOff = ((minY + row) * pw + minX) * 4;
    const dstOff = row * tightW * 4;
    tightRgba.set(buf.subarray(srcOff, srcOff + tightW * 4), dstOff);
  }

  const surf = store.create(cutoutSurfaceId, tightW, tightH, [0, 0, 0, 0]);
  surf.loadFromFullRgba(tightRgba);
  return {
    surface: surf,
    bounds: { x: tightX, y: tightY, width: tightW, height: tightH },
  };
}

/**
 * Extracts selected pixels from an already-rendered document-sized straight RGBA buffer
 * (used for Smart Objects, Vector/Shape/Text/Gradient/Adjustment layers, Groups, or masked/filtered layers).
 */
export function copySelectedPixelsFromRgba(
  rgba: Uint8Array | Uint8ClampedArray,
  docW: number,
  docH: number,
  selSurface: TiledSurface,
  cutoutSurfaceId: string,
  store: SurfaceStore
): {
  surface: TiledSurface;
  bounds: ContentRect;
} | null {
  const { hasSelection, bounds: selBounds } = evaluateSelectionBounds(selSurface);
  if (!hasSelection || !selBounds) return null;

  const rx0 = Math.max(0, selBounds.x);
  const ry0 = Math.max(0, selBounds.y);
  const rx1 = Math.min(docW, selBounds.x + selBounds.width);
  const ry1 = Math.min(docH, selBounds.y + selBounds.height);
  const pw = rx1 - rx0;
  const ph = ry1 - ry0;
  if (pw <= 0 || ph <= 0) return null;

  const buf = new Uint8ClampedArray(pw * ph * 4);
  let minX = pw;
  let minY = ph;
  let maxX = -1;
  let maxY = -1;

  for (let py = 0; py < ph; py++) {
    const docY = ry0 + py;
    for (let px = 0; px < pw; px++) {
      const docX = rx0 + px;
      const selA = getSelectionAlphaAt(selSurface, docX, docY);
      if (selA <= 0) continue;

      const srcOff = (docY * docW + docX) * 4;
      const a = rgba[srcOff + 3];
      if (a <= 0) continue;

      const outA = Math.round((a * selA) / 255);
      if (outA <= 0) continue;

      const p = (py * pw + px) * 4;
      buf[p] = rgba[srcOff];
      buf[p + 1] = rgba[srcOff + 1];
      buf[p + 2] = rgba[srcOff + 2];
      buf[p + 3] = outA;

      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
  }

  if (maxX < minX || maxY < minY) return null;

  const tightX = rx0 + minX;
  const tightY = ry0 + minY;
  const tightW = maxX - minX + 1;
  const tightH = maxY - minY + 1;
  const tightRgba = new Uint8ClampedArray(tightW * tightH * 4);
  for (let row = 0; row < tightH; row++) {
    const srcOff = ((minY + row) * pw + minX) * 4;
    const dstOff = row * tightW * 4;
    tightRgba.set(buf.subarray(srcOff, srcOff + tightW * 4), dstOff);
  }

  const surf = store.create(cutoutSurfaceId, tightW, tightH, [0, 0, 0, 0]);
  surf.loadFromFullRgba(tightRgba);
  return {
    surface: surf,
    bounds: { x: tightX, y: tightY, width: tightW, height: tightH },
  };
}

/**
 * Prepares isolated cutout & punched base surface for Free Transform Selected Content Only.
 * Guarantees zero RGB darkening along semi-transparent or feathered selection borders.
 */
export function prepareSelectionFreeTransform(
  layerSurface: TiledSurface,
  selSurface: TiledSurface,
  layerRect: LayerSpatialRect,
  docW: number,
  docH: number,
  store: SurfaceStore
): {
  cutoutSurface: TiledSurface;
  baseHoleSurface: TiledSurface;
  bounds: ContentRect;
} | null {
  const uid = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const extracted = copySelectedPixelsToSurface(
    layerSurface,
    selSurface,
    layerRect,
    docW,
    docH,
    `surf_sel_cutout_${uid}`,
    store
  );
  if (!extracted) return null;

  const baseHoleId = `surf_sel_base_${uid}`;
  const baseHoleSurface = layerSurface.clone(baseHoleId);
  store.set(baseHoleSurface);
  deleteSelectedPixelsWithDelta(baseHoleSurface, selSurface, layerRect);

  return {
    cutoutSurface: extracted.surface,
    baseHoleSurface,
    bounds: extracted.bounds,
  };
}

/**
 * Samples a TiledSurface using Premultiplied Alpha Bilinear Interpolation,
 * preventing dark fringes/halos at transparent & semi-transparent boundaries!
 */
export function samplePremultBilinear(
  surf: TiledSurface,
  fx: number,
  fy: number
): [number, number, number, number] {
  if (fx < -0.5 || fy < -0.5 || fx > surf.width - 0.5 || fy > surf.height - 0.5) {
    return [0, 0, 0, 0];
  }
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;

  const readPx = (ix: number, iy: number): [number, number, number, number] => {
    if (ix < 0 || iy < 0 || ix >= surf.width || iy >= surf.height) return [0, 0, 0, 0];
    const ttx = Math.floor(ix / TILE_SIZE);
    const tty = Math.floor(iy / TILE_SIZE);
    const tile = surf.getTile(surf.getTileKey(ttx, tty));
    if (!tile) return surf.defaultFill;
    const tw = Math.min(TILE_SIZE, surf.width - ttx * TILE_SIZE);
    const p = ((iy - tty * TILE_SIZE) * tw + (ix - ttx * TILE_SIZE)) * 4;
    return [tile[p], tile[p + 1], tile[p + 2], tile[p + 3]];
  };

  const c00 = readPx(x0, y0);
  const c10 = readPx(x0 + 1, y0);
  const c01 = readPx(x0, y0 + 1);
  const c11 = readPx(x0 + 1, y0 + 1);

  const w00 = (1 - tx) * (1 - ty);
  const w10 = tx * (1 - ty);
  const w01 = (1 - tx) * ty;
  const w11 = tx * ty;

  const a00 = c00[3] / 255;
  const a10 = c10[3] / 255;
  const a01 = c01[3] / 255;
  const a11 = c11[3] / 255;

  const outA = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
  if (outA <= 0.0005) return [0, 0, 0, 0];

  const pr =
    c00[0] * a00 * w00 + c10[0] * a10 * w10 + c01[0] * a01 * w01 + c11[0] * a11 * w11;
  const pg =
    c00[1] * a00 * w00 + c10[1] * a10 * w10 + c01[1] * a01 * w01 + c11[1] * a11 * w11;
  const pb =
    c00[2] * a00 * w00 + c10[2] * a10 * w10 + c01[2] * a01 * w01 + c11[2] * a11 * w11;

  return [
    Math.min(255, Math.max(0, Math.round(pr / outA))),
    Math.min(255, Math.max(0, Math.round(pg / outA))),
    Math.min(255, Math.max(0, Math.round(pb / outA))),
    Math.min(255, Math.max(0, Math.round(outA * 255))),
  ];
}

/**
 * Commits a transformed selection cutout onto target layerSurface (which should already
 * have baseHole pixels written or equal `baseHoleSurface`), AND transforms the selection
 * mask identically so marching ants follow the transformed region cleanly.
 */
export function commitSelectionFreeTransform(params: {
  layerSurface: TiledSurface;
  baseHoleSurface: TiledSurface;
  cutoutSurface: TiledSurface;
  selSurface: TiledSurface;
  layerRect: { x: number; y: number; width: number; height: number; rotation?: number };
  quadCorners?: QuadCorners;
  flipHorizontal?: boolean;
  flipVertical?: boolean;
  origCutoutBox: ContentRect;
  nextCutoutBox: { x: number; y: number; width: number; height: number; rotation: number };
  docW: number;
  docH: number;
}): {
  deltaLayer: TileSurfaceDelta;
  deltaSelection: TileSurfaceDelta | null;
} {
  const {
    layerSurface,
    baseHoleSurface,
    cutoutSurface,
    selSurface,
    layerRect,
    origCutoutBox,
    nextCutoutBox,
    docW,
    docH,
  } = params;

  const corners = params.quadCorners ?? getDefaultQuadCorners(nextCutoutBox.x, nextCutoutBox.y,
    nextCutoutBox.width, nextCutoutBox.height, nextCutoutBox.rotation);
  const inverse = inverseQuad(corners);
  if (!inverse) throw new Error('Transformación no válida.');
  const deltaLayer = layerSurface.beginDelta();
  const aabbX0 = Math.floor(Math.min(...corners.map(p => p.x))) - 1;
  const aabbY0 = Math.floor(Math.min(...corners.map(p => p.y))) - 1;
  const aabbX1 = Math.ceil(Math.max(...corners.map(p => p.x))) + 1;
  const aabbY1 = Math.ceil(Math.max(...corners.map(p => p.y))) + 1;

  // Also synchronize any hole tiles that differed between layerSurface and baseHoleSurface
  const candidateKeys = new Set<number>();
  for (const k of layerSurface.tiles.keys()) candidateKeys.add(k);
  for (const k of baseHoleSurface.tiles.keys()) candidateKeys.add(k);

  const bounds = localSurfaceBounds(layerSurface, layerRect, corners);
  const sAabbX0 = Math.max(0, Math.floor(bounds.left) - 1);
  const sAabbY0 = Math.max(0, Math.floor(bounds.top) - 1);
  const sAabbX1 = Math.min(layerSurface.width, Math.ceil(bounds.right) + 1);
  const sAabbY1 = Math.min(layerSurface.height, Math.ceil(bounds.bottom) + 1);

  if (sAabbX1 > sAabbX0 && sAabbY1 > sAabbY0) {
    for (const h of layerSurface.getTilesInRect(sAabbX0, sAabbY0, sAabbX1 - sAabbX0, sAabbY1 - sAabbY0)) {
      candidateKeys.add(h.key);
    }
  }

  for (const key of candidateKeys) {
    const prevLayerTile = layerSurface.getTile(key);
    const holeTile = baseHoleSurface.getTile(key);
    const tc = layerSurface.getTileCoordsByKey(key);

    // Check if this tile intersects the destination AABB
    const tileInAabb =
      tc.x + tc.width > sAabbX0 &&
      tc.x < sAabbX1 &&
      tc.y + tc.height > sAabbY0 &&
      tc.y < sAabbY1;

    // Check if hole differs from prevLayerTile
    let holeDiffers = Boolean(prevLayerTile) !== Boolean(holeTile);
    if (!holeDiffers && prevLayerTile && holeTile) {
      for (let i = 0; i < prevLayerTile.length; i++) {
        if (prevLayerTile[i] !== holeTile[i]) {
          holeDiffers = true;
          break;
        }
      }
    }

    if (!holeDiffers && !tileInAabb) continue;

    deltaLayer.beforeTiles.push([key, prevLayerTile ? new Uint8ClampedArray(prevLayerTile) : null]);
    const dstTile = layerSurface.getOrCreateTile(key);
    if (holeTile) {
      dstTile.set(holeTile);
    } else {
      const df = baseHoleSurface.defaultFill;
      for (let i = 0; i < dstTile.length; i += 4) {
        dstTile[i] = df[0];
        dstTile[i + 1] = df[1];
        dstTile[i + 2] = df[2];
        dstTile[i + 3] = df[3];
      }
    }

    if (tileInAabb) {
      const lRot = layerRect.rotation || 0;
      const lCx = layerRect.x + layerRect.width * 0.5;
      const lCy = layerRect.y + layerRect.height * 0.5;
      const lRad = (lRot * Math.PI) / 180;
      const lCos = Math.cos(lRad);
      const lSin = Math.sin(lRad);

      for (let ly = 0; ly < tc.height; ly++) {
        const sy = tc.y + ly;
        for (let lx = 0; lx < tc.width; lx++) {
          const sx = tc.x + lx;
          let docX = layerRect.x + ((sx + 0.5) * layerRect.width) / Math.max(1, layerSurface.width);
          let docY = layerRect.y + ((sy + 0.5) * layerRect.height) / Math.max(1, layerSurface.height);
          if (Math.abs(lRot) > 0.001) {
            const dx = docX - lCx;
            const dy = docY - lCy;
            docX = lCx + dx * lCos - dy * lSin;
            docY = lCy + dx * lSin + dy * lCos;
          }

          const uv = applyHomography(inverse, docX, docY);
          if (uv.x < 0 || uv.y < 0 || uv.x >= 1 || uv.y >= 1) continue;
          const srcFx = uv.x * cutoutSurface.width - 0.5;
          const srcFy = uv.y * cutoutSurface.height - 0.5;
          const [sr, sg, sb, sa] = samplePremultBilinear(cutoutSurface, srcFx, srcFy);
          if (sa <= 0) continue;

          const p = (ly * tc.width + lx) * 4;
          const dstA01 = dstTile[p + 3] / 255;
          const srcA01 = sa / 255;
          const outA01 = srcA01 + dstA01 * (1 - srcA01);
          if (outA01 > 0.0005) {
            const dstFactor = dstA01 * (1 - srcA01);
            dstTile[p] = Math.min(255, Math.round((sr * srcA01 + dstTile[p] * dstFactor) / outA01));
            dstTile[p + 1] = Math.min(255, Math.round((sg * srcA01 + dstTile[p + 1] * dstFactor) / outA01));
            dstTile[p + 2] = Math.min(255, Math.round((sb * srcA01 + dstTile[p + 2] * dstFactor) / outA01));
            dstTile[p + 3] = Math.min(255, Math.round(outA01 * 255));
          }
        }
      }
    }

    layerSurface.pruneIfUniform(key);
    layerSurface.markTileDirty(key);
  }

  const committedLayerDelta = layerSurface.commitDelta(deltaLayer);

  // 2. Also transform the selection mask cleanly from origCutoutBox -> nextCutoutBox so Marching Ants track moved content!
  const prevSelSnap = selSurface.readRect(origCutoutBox.x, origCutoutBox.y, origCutoutBox.width, origCutoutBox.height);
  const selX0 = Math.max(0, aabbX0);
  const selY0 = Math.max(0, aabbY0);
  const selX1 = Math.min(docW, aabbX1);
  const selY1 = Math.min(docH, aabbY1);
  let deltaSelection: TileSurfaceDelta | null = null;
  if (selX1 > selX0 && selY1 > selY0) {
    const sw = selX1 - selX0;
    const sh = selY1 - selY0;
    const nextSelPatch = new Uint8ClampedArray(sw * sh);
    for (let py = 0; py < sh; py++) {
      const docY = selY0 + py + 0.5;
      for (let px = 0; px < sw; px++) {
        const docX = selX0 + px + 0.5;
        const uv = applyHomography(inverse, docX, docY);
        if (uv.x < 0 || uv.y < 0 || uv.x >= 1 || uv.y >= 1) continue;
        const ox = (params.flipHorizontal ? 1 - uv.x : uv.x) * origCutoutBox.width - 0.5;
        const oy = (params.flipVertical ? 1 - uv.y : uv.y) * origCutoutBox.height - 0.5;
        const ix = Math.floor(ox);
        const iy = Math.floor(oy);
        const fx = ox - ix;
        const fy = oy - iy;
        const readA = (rx: number, ry: number) => {
          if (rx < 0 || ry < 0 || rx >= origCutoutBox.width || ry >= origCutoutBox.height) return 0;
          return prevSelSnap[(ry * origCutoutBox.width + rx) * 4 + 3];
        };
        const a00 = readA(ix, iy);
        const a10 = readA(ix + 1, iy);
        const a01 = readA(ix, iy + 1);
        const a11 = readA(ix + 1, iy + 1);
        const interp =
          a00 * (1 - fx) * (1 - fy) +
          a10 * fx * (1 - fy) +
          a01 * (1 - fx) * fy +
          a11 * fx * fy;
        nextSelPatch[py * sw + px] = Math.min(255, Math.max(0, Math.round(interp)));
      }
    }
    deltaSelection = applyAlphaPatchToSelectionWithDelta(
      selSurface,
      { x: selX0, y: selY0, width: sw, height: sh },
      nextSelPatch,
      'new'
    );
  } else {
    deltaSelection = clearSelectionWithDelta(selSurface);
  }

  return {
    deltaLayer: committedLayerDelta,
    deltaSelection,
  };
}

function localSurfaceBounds(surface: TiledSurface, rect: LayerSpatialRect, corners: QuadCorners) {
  const angle = -(rect.rotation || 0) * Math.PI / 180;
  const c = Math.cos(angle), s = Math.sin(angle);
  const pts = corners.map(p => {
    const dx = p.x - rect.x - rect.width / 2, dy = p.y - rect.y - rect.height / 2;
    return {
      x: ((dx * c - dy * s) / rect.width + 0.5) * surface.width,
      y: ((dx * s + dy * c) / rect.height + 0.5) * surface.height,
    };
  });
  return {
    left: Math.min(...pts.map(p => p.x)), right: Math.max(...pts.map(p => p.x)),
    top: Math.min(...pts.map(p => p.y)), bottom: Math.max(...pts.map(p => p.y)),
  };
}

// A transformed cutout may leave the original layer bounds, even inside the document.
// Extend the punched copy, retaining the original surface for Undo.
export function expandSelectionTarget(base: TiledSurface, rect: LayerSpatialRect, corners: QuadCorners) {
  const bounds = localSurfaceBounds(base, rect, corners);
  const left = Math.max(0, Math.ceil(-bounds.left - 1e-6));
  const top = Math.max(0, Math.ceil(-bounds.top - 1e-6));
  const right = Math.max(0, Math.ceil(bounds.right - base.width - 1e-6));
  const bottom = Math.max(0, Math.ceil(bounds.bottom - base.height - 1e-6));
  if (!left && !top && !right && !bottom) return null;
  const w = left + base.width + right, h = top + base.height + bottom;
  if (Math.max(w, h) > PROJECT_IMPORT_LIMITS.maxImageDimension || w * h > PROJECT_IMPORT_LIMITS.maxPixelsPerSurface) return false;
  const copy = new TiledSurface(base.id + '_expanded', w, h);
  const transparent = base.defaultFill[3] === 0;
  for (const tc of base.getTilesInRect(0, 0, base.width, base.height)) {
    if (transparent && !base.getTile(tc.key)) continue;
    const tile = base.getTileCoordsByKey(tc.key);
    copy.writeRect(tile.x + left, tile.y + top, tile.width, tile.height,
      base.readRect(tile.x, tile.y, tile.width, tile.height));
  }
  const sx = rect.width / base.width, sy = rect.height / base.height;
  const dx = (right - left) * sx / 2, dy = (bottom - top) * sy / 2;
  const angle = (rect.rotation || 0) * Math.PI / 180;
  const width = w * sx, height = h * sy;
  return { surface: copy, rect: {
    x: rect.x + (rect.width - width) / 2 + dx * Math.cos(angle) - dy * Math.sin(angle),
    y: rect.y + (rect.height - height) / 2 + dx * Math.sin(angle) + dy * Math.cos(angle),
    width, height, rotation: rect.rotation,
  } };
}
