import { Layer, LayerMask } from '../types/editor';
import { computeLayerStyleMaxExtentPx } from '../utils/layerStyles';
import { computeSmartFiltersMaxExtentPx } from '../filters/registry';

export const DEFAULT_EXPORT_BAND_HEIGHT = 256;

export interface ExportBand {
  bandY: number;
  bandH: number;
}

export interface MaskBandSourceWindow {
  srcY: number;
  srcH: number;
  sliceOffsetRow: number;
  sliceHeight: number;
}

/**
 * Splits a document vertically into contiguous horizontal bands of at most `bandHeight` pixels.
 */
export function computeExportBands(
  docHeight: number,
  bandHeight: number = DEFAULT_EXPORT_BAND_HEIGHT
): ExportBand[] {
  const safeH = Math.max(1, Math.round(docHeight));
  const step = Math.max(32, Math.round(bandHeight));
  const bands: ExportBand[] = [];
  for (let y = 0; y < safeH; y += step) {
    bands.push({
      bandY: y,
      bandH: Math.min(step, safeH - y),
    });
  }
  return bands;
}

/**
 * Computes the vertical spatial halo (in document pixels) required above and below
 * a band so mask morphology (EDT/smoothing) and 3-pass feather blur are seam-free across bands.
 */
export function computeMaskBandHaloPx(mask?: LayerMask | null): number {
  if (!mask || !mask.enabled) return 0;
  const feather = Math.max(0, Math.min(120, mask.feather ?? 0));
  const smooth = Math.max(0, Math.min(80, mask.smooth ?? 0));
  const expandContract = Math.min(100, Math.abs(mask.expandContract ?? 0));
  if (feather <= 0.25 && smooth <= 0.25 && expandContract <= 0.25) return 0;
  return Math.min(280, Math.ceil(feather * 1.8 + smooth * 1.8 + expandContract + 8));
}

/**
 * Computes the padded source Y window and slice offset for band-based mask processing.
 */
export function computeMaskSrcWindowForBand(
  bandY: number,
  bandH: number,
  docHeight: number,
  haloPx: number
): MaskBandSourceWindow {
  const safeDocH = Math.max(1, Math.round(docHeight));
  const y0 = Math.max(0, bandY - Math.max(0, Math.round(haloPx)));
  const y1 = Math.min(safeDocH, bandY + bandH + Math.max(0, Math.round(haloPx)));
  return {
    srcY: y0,
    srcH: Math.max(1, y1 - y0),
    sliceOffsetRow: bandY - y0,
    sliceHeight: bandH,
  };
}

/**
 * Checks whether a layer's axis-aligned bounding box (accounting for rotation, layer styles halo, and smart filter halo)
 * intersects the vertical band [bandY, bandY + bandH).
 */
export function doesLayerRectIntersectBand(
  layer: Pick<Layer, 'x' | 'y' | 'width' | 'height' | 'rotation' | 'type' | 'layerStyles' | 'smartFilters' | 'smartFiltersEnabled'>,
  docWidth: number,
  docHeight: number,
  bandY: number,
  bandH: number
): boolean {
  if (layer.type === 'adjustment' || layer.type === 'group' || layer.type === 'gradient') return true;
  const ly = layer.y || 0;
  const lw = layer.width || docWidth;
  const lh = layer.height || docHeight;
  const rotDeg = layer.rotation || 0;
  const styleExtent = computeLayerStyleMaxExtentPx(layer.layerStyles);
  const filterExtent =
    layer.type === 'smart_object' && layer.smartFiltersEnabled !== false
      ? computeSmartFiltersMaxExtentPx(layer.smartFilters)
      : 0;
  const totalExtent = styleExtent + filterExtent;

  let minY = ly;
  let maxY = ly + lh;
  if (Math.abs(rotDeg) > 0.001) {
    const rad = (rotDeg * Math.PI) / 180;
    const cos = Math.abs(Math.cos(rad));
    const sin = Math.abs(Math.sin(rad));
    const rotH = lw * sin + lh * cos;
    const cy = ly + lh * 0.5;
    minY = cy - rotH * 0.5;
    maxY = cy + rotH * 0.5;
  }

  return maxY + totalExtent + 2 > bandY && minY - totalExtent - 2 < bandY + bandH;
}

import { TILE_SIZE, type TiledSurface } from './TiledSurface';

export interface SurfaceRegionRect {
  srcX: number;
  srcY: number;
  srcW: number;
  srcH: number;
}

/**
 * Computes the contiguous integer surface-space pixel rectangle required to render
 * a tiled surface into a horizontal export band without per-tile Canvas2D draw seams.
 */
export function computeSurfaceSourceRegionForBand(
  surface: Pick<TiledSurface, 'width' | 'height' | 'defaultFill' | 'tiles' | 'getTileCoordsByKey'>,
  lx: number,
  ly: number,
  lw: number,
  lh: number,
  rotDeg: number,
  bandY: number,
  bandH: number,
  targetWidth: number
): SurfaceRegionRect | null {
  const safeSurfW = Math.max(1, surface.width);
  const safeSurfH = Math.max(1, surface.height);
  const sx = Math.max(1e-6, lw / safeSurfW);
  const sy = Math.max(1e-6, lh / safeSurfH);
  const padBandY0 = bandY - 2;
  const padBandY1 = bandY + bandH + 2;
  const padTargetX0 = -2;
  const padTargetX1 = Math.max(1, targetWidth) + 2;

  let minSurfX: number;
  let maxSurfX: number;
  let minSurfY: number;
  let maxSurfY: number;

  if (Math.abs(rotDeg) < 0.001) {
    minSurfX = Math.floor((padTargetX0 - lx) / sx);
    maxSurfX = Math.ceil((padTargetX1 - lx) / sx);
    minSurfY = Math.floor((padBandY0 - ly) / sy);
    maxSurfY = Math.ceil((padBandY1 - ly) / sy);
  } else {
    const cx = lx + lw * 0.5;
    const cy = ly + lh * 0.5;
    const rad = (-rotDeg * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const corners: Array<[number, number]> = [
      [padTargetX0, padBandY0],
      [padTargetX1, padBandY0],
      [padTargetX1, padBandY1],
      [padTargetX0, padBandY1],
    ];
    let rMinX = Infinity;
    let rMaxX = -Infinity;
    let rMinY = Infinity;
    let rMaxY = -Infinity;
    for (const [px, py] of corners) {
      const dx = px - cx;
      const dy = py - cy;
      const ux = cx + dx * cos - dy * sin;
      const uy = cy + dx * sin + dy * cos;
      const surfCoordX = (ux - lx) / sx;
      const surfCoordY = (uy - ly) / sy;
      if (surfCoordX < rMinX) rMinX = surfCoordX;
      if (surfCoordX > rMaxX) rMaxX = surfCoordX;
      if (surfCoordY < rMinY) rMinY = surfCoordY;
      if (surfCoordY > rMaxY) rMaxY = surfCoordY;
    }
    minSurfX = Math.floor(rMinX) - 2;
    maxSurfX = Math.ceil(rMaxX) + 2;
    minSurfY = Math.floor(rMinY) - 2;
    maxSurfY = Math.ceil(rMaxY) + 2;
  }

  let x0 = Math.max(0, minSurfX);
  let y0 = Math.max(0, minSurfY);
  let x1 = Math.min(safeSurfW, maxSurfX);
  let y1 = Math.min(safeSurfH, maxSurfY);
  if (x1 <= x0 || y1 <= y0) return null;

  if (surface.defaultFill[3] === 0) {
    if (surface.tiles.size === 0) return null;
    let tileMinX = Infinity;
    let tileMinY = Infinity;
    let tileMaxX = -Infinity;
    let tileMaxY = -Infinity;
    for (const key of surface.tiles.keys()) {
      const tc = surface.getTileCoordsByKey(key);
      const ix0 = Math.max(x0, tc.x);
      const iy0 = Math.max(y0, tc.y);
      const ix1 = Math.min(x1, tc.x + tc.width);
      const iy1 = Math.min(y1, tc.y + tc.height);
      if (ix1 > ix0 && iy1 > iy0) {
        if (ix0 < tileMinX) tileMinX = ix0;
        if (iy0 < tileMinY) tileMinY = iy0;
        if (ix1 > tileMaxX) tileMaxX = ix1;
        if (iy1 > tileMaxY) tileMaxY = iy1;
      }
    }
    if (!Number.isFinite(tileMinX)) return null;
    x0 = Math.max(x0, tileMinX - 1);
    y0 = Math.max(y0, tileMinY - 1);
    x1 = Math.min(x1, tileMaxX + 1);
    y1 = Math.min(y1, tileMaxY + 1);
    if (x1 <= x0 || y1 <= y0) return null;
  }

  return {
    srcX: x0,
    srcY: y0,
    srcW: x1 - x0,
    srcH: y1 - y0,
  };
}

/**
 * Stitches all intersecting tiles + defaultFill into one contiguous straight-alpha RGBA buffer
 * so scaling, rotation, and subpixel positioning never expose tile seams.
 */
export function assembleTiledSurfaceRegionRgba(
  surface: Pick<
    TiledSurface,
    'width' | 'height' | 'channels' | 'defaultFill' | 'tiles' | 'getTileKey' | 'getTileCoords'
  >,
  region: SurfaceRegionRect
): Uint8ClampedArray<ArrayBuffer> {
  const { srcX, srcY, srcW, srcH } = region;
  const out = new Uint8ClampedArray(srcW * srcH * 4);
  const [dfR, dfG, dfB, dfA] = surface.defaultFill;

  if (surface.channels === 1) {
    const v = dfR;
    for (let i = 0; i < out.length; i += 4) {
      out[i] = v;
      out[i + 1] = v;
      out[i + 2] = v;
      out[i + 3] = 255;
    }
  } else if (dfR !== 0 || dfG !== 0 || dfB !== 0 || dfA !== 0) {
    if (dfR === dfG && dfG === dfB && dfB === dfA) {
      out.fill(dfR);
    } else {
      for (let i = 0; i < out.length; i += 4) {
        out[i] = dfR;
        out[i + 1] = dfG;
        out[i + 2] = dfB;
        out[i + 3] = dfA;
      }
    }
  }

  const tx0 = Math.max(0, Math.floor(srcX / TILE_SIZE));
  const ty0 = Math.max(0, Math.floor(srcY / TILE_SIZE));
  const tx1 = Math.floor((srcX + srcW - 1) / TILE_SIZE);
  const ty1 = Math.floor((srcY + srcH - 1) / TILE_SIZE);

  for (let ty = ty0; ty <= ty1; ty++) {
    for (let tx = tx0; tx <= tx1; tx++) {
      const key = surface.getTileKey(tx, ty);
      const buf = surface.tiles.get(key);
      if (!buf) continue;
      const tc = surface.getTileCoords(tx, ty);
      const ix0 = Math.max(srcX, tc.x);
      const iy0 = Math.max(srcY, tc.y);
      const ix1 = Math.min(srcX + srcW, tc.x + tc.width);
      const iy1 = Math.min(srcY + srcH, tc.y + tc.height);
      if (ix1 <= ix0 || iy1 <= iy0) continue;

      const copyW = ix1 - ix0;
      const localX0 = ix0 - tc.x;
      const dstX0 = ix0 - srcX;

      if (surface.channels === 1) {
        for (let y = iy0; y < iy1; y++) {
          const sRow = (y - tc.y) * tc.width + localX0;
          let dOff = ((y - srcY) * srcW + dstX0) * 4;
          for (let dx = 0; dx < copyW; dx++, dOff += 4) {
            const v = buf[sRow + dx];
            out[dOff] = v;
            out[dOff + 1] = v;
            out[dOff + 2] = v;
            out[dOff + 3] = 255;
          }
        }
      } else {
        const rowBytes = copyW * 4;
        for (let y = iy0; y < iy1; y++) {
          const sStart = ((y - tc.y) * tc.width + localX0) * 4;
          const dStart = ((y - srcY) * srcW + dstX0) * 4;
          out.set(buf.subarray(sStart, sStart + rowBytes), dStart);
        }
      }
    }
  }

  return out;
}
