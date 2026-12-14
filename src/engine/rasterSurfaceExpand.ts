import { Point } from '../types/editor';
import { mapDocToLayerCoords } from '../utils/brushEngine';
import { TILE_SIZE, TiledSurface } from './TiledSurface';

const MAX_SURFACE_DIM = 32768;

export interface LayerSpatialRect {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

export interface ExpandedSurfaceResult {
  surface: TiledSurface;
  nextRect: {
    x: number;
    y: number;
    width: number;
    height: number;
  };
  padLeftPx: number;
  padTopPx: number;
}

/**
 * Maps a document-space point into exact pixel coordinates on a TiledSurface,
 * accounting for layer position, non-uniform scaling (layerW vs surfW), and rotation.
 */
export function mapDocToSurfaceCoords(
  docPt: Point,
  layerX: number,
  layerY: number,
  layerW: number,
  layerH: number,
  surfW: number,
  surfH: number,
  rotationDeg = 0
): Point {
  const safeLW = Math.max(1e-4, layerW);
  const safeLH = Math.max(1e-4, layerH);
  const localLayerPt = mapDocToLayerCoords(
    docPt,
    layerX,
    layerY,
    safeLW,
    safeLH,
    rotationDeg
  );
  return {
    x: localLayerPt.x * (surfW / safeLW),
    y: localLayerPt.y * (surfH / safeLH),
  };
}

/**
 * Expands a raster or mask TiledSurface when moving/transforming a layer left part of
 * the document canvas (or the current stroke pointer) outside [0..surface.width, 0..surface.height).
 * Preserves exact document positions of all existing pixels (including rotated/scaled layers)
 * using zero-resampling TILE_SIZE-aligned left/top shifts.
 */
export function expandSurfaceToCoverDocAndPoint(params: {
  surface: TiledSurface;
  newSurfaceId: string;
  docWidth: number;
  docHeight: number;
  pointerDocPt: Point;
  pointerMarginPx?: number;
  layerRect: LayerSpatialRect;
}): ExpandedSurfaceResult | null {
  const {
    surface,
    newSurfaceId,
    docWidth,
    docHeight,
    pointerDocPt,
    pointerMarginPx = 64,
    layerRect,
  } = params;

  const lx = layerRect.x || 0;
  const ly = layerRect.y || 0;
  const lw = Math.max(1, layerRect.width || surface.width);
  const lh = Math.max(1, layerRect.height || surface.height);
  const rot = layerRect.rotation || 0;

  const sx = lw / Math.max(1, surface.width);
  const sy = lh / Math.max(1, surface.height);
  const marginSurfX = pointerMarginPx / Math.max(1e-4, sx);
  const marginSurfY = pointerMarginPx / Math.max(1e-4, sy);

  const checkDocPoints: Point[] = [
    { x: 0, y: 0 },
    { x: docWidth, y: 0 },
    { x: docWidth, y: docHeight },
    { x: 0, y: docHeight },
    { x: pointerDocPt.x - pointerMarginPx, y: pointerDocPt.y - pointerMarginPx },
    { x: pointerDocPt.x + pointerMarginPx, y: pointerDocPt.y + pointerMarginPx },
  ];

  let minSX = Infinity;
  let minSY = Infinity;
  let maxSX = -Infinity;
  let maxSY = -Infinity;

  for (const pt of checkDocPoints) {
    const mapped = mapDocToSurfaceCoords(pt, lx, ly, lw, lh, surface.width, surface.height, rot);
    if (mapped.x < minSX) minSX = mapped.x;
    if (mapped.y < minSY) minSY = mapped.y;
    if (mapped.x > maxSX) maxSX = mapped.x;
    if (mapped.y > maxSY) maxSY = mapped.y;
  }

  minSX = Math.floor(Math.min(minSX, mapDocToSurfaceCoords(pointerDocPt, lx, ly, lw, lh, surface.width, surface.height, rot).x - marginSurfX));
  minSY = Math.floor(Math.min(minSY, mapDocToSurfaceCoords(pointerDocPt, lx, ly, lw, lh, surface.width, surface.height, rot).y - marginSurfY));
  maxSX = Math.ceil(Math.max(maxSX, mapDocToSurfaceCoords(pointerDocPt, lx, ly, lw, lh, surface.width, surface.height, rot).x + marginSurfX));
  maxSY = Math.ceil(Math.max(maxSY, mapDocToSurfaceCoords(pointerDocPt, lx, ly, lw, lh, surface.width, surface.height, rot).y + marginSurfY));

  if (minSX >= 0 && minSY >= 0 && maxSX <= surface.width && maxSY <= surface.height) {
    return null;
  }

  const padLeftTiles = minSX < 0 ? Math.ceil(-minSX / TILE_SIZE) : 0;
  const padTopTiles = minSY < 0 ? Math.ceil(-minSY / TILE_SIZE) : 0;
  const maxTiles = Math.floor(MAX_SURFACE_DIM / TILE_SIZE);
  const clampedPadLeftTiles = Math.min(padLeftTiles, Math.max(0, maxTiles - surface.cols));
  const clampedPadTopTiles = Math.min(padTopTiles, Math.max(0, maxTiles - surface.rows));
  const padLeftPx = clampedPadLeftTiles * TILE_SIZE;
  const padTopPx = clampedPadTopTiles * TILE_SIZE;

  const newSurfW = Math.min(
    MAX_SURFACE_DIM,
    Math.max(surface.width + padLeftPx, padLeftPx + maxSX)
  );
  const newSurfH = Math.min(
    MAX_SURFACE_DIM,
    Math.max(surface.height + padTopPx, padTopPx + maxSY)
  );

  // If clamping hit MAX_SURFACE_DIM and nothing actually grew, bail cleanly
  if (newSurfW === surface.width && newSurfH === surface.height && padLeftPx === 0 && padTopPx === 0) {
    return null;
  }

  const expandedSurf = surface.cloneExpanded(
    newSurfaceId,
    clampedPadLeftTiles,
    clampedPadTopTiles,
    newSurfW,
    newSurfH
  );

  const padRightPx = newSurfW - (padLeftPx + surface.width);
  const padBottomPx = newSurfH - (padTopPx + surface.height);
  const nextW = newSurfW * sx;
  const nextH = newSurfH * sy;

  let nextX: number;
  let nextY: number;
  if (!rot) {
    nextX = lx - padLeftPx * sx;
    nextY = ly - padTopPx * sy;
  } else {
    const deltaLocalX = ((padRightPx - padLeftPx) * sx) / 2;
    const deltaLocalY = ((padBottomPx - padTopPx) * sy) / 2;
    const rad = (rot * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const oldCx = lx + lw / 2;
    const oldCy = ly + lh / 2;
    const newCx = oldCx + deltaLocalX * cos - deltaLocalY * sin;
    const newCy = oldCy + deltaLocalX * sin + deltaLocalY * cos;
    nextX = newCx - nextW / 2;
    nextY = newCy - nextH / 2;
  }

  return {
    surface: expandedSurf,
    nextRect: {
      x: nextX,
      y: nextY,
      width: nextW,
      height: nextH,
    },
    padLeftPx,
    padTopPx,
  };
}

/**
 * Samples a contiguous RGBA buffer using premultiplied bilinear interpolation + box supersampling
 * when downscaling significantly, producing crisp anti-aliased RGBA values.
 */
function sampleBufferPremultBox(
  buf: Uint8ClampedArray,
  bufX0: number,
  bufY0: number,
  bufW: number,
  bufH: number,
  surfW: number,
  surfH: number,
  cx: number,
  cy: number,
  invScaleX: number,
  invScaleY: number
): [number, number, number, number] {
  const sampleBilinear = (x: number, y: number): [number, number, number, number] => {
    if (x < -0.5 || x > surfW - 0.5 || y < -0.5 || y > surfH - 0.5) {
      return [0, 0, 0, 0];
    }
    const clampedX = Math.max(0, Math.min(surfW - 1, x));
    const clampedY = Math.max(0, Math.min(surfH - 1, y));
    const x0 = Math.floor(clampedX);
    const y0 = Math.floor(clampedY);
    const x1 = Math.min(surfW - 1, x0 + 1);
    const y1 = Math.min(surfH - 1, y0 + 1);
    const fx = clampedX - x0;
    const fy = clampedY - y0;

    const getPx = (px: number, py: number): [number, number, number, number] => {
      const lx = px - bufX0;
      const ly = py - bufY0;
      if (lx < 0 || lx >= bufW || ly < 0 || ly >= bufH) return [0, 0, 0, 0];
      const off = (ly * bufW + lx) * 4;
      return [buf[off], buf[off + 1], buf[off + 2], buf[off + 3]];
    };

    const p00 = getPx(x0, y0);
    const p10 = getPx(x1, y0);
    const p01 = getPx(x0, y1);
    const p11 = getPx(x1, y1);

    const w00 = (1 - fx) * (1 - fy);
    const w10 = fx * (1 - fy);
    const w01 = (1 - fx) * fy;
    const w11 = fx * fy;

    const a00 = p00[3] / 255;
    const a10 = p10[3] / 255;
    const a01 = p01[3] / 255;
    const a11 = p11[3] / 255;

    const pr = p00[0] * a00 * w00 + p10[0] * a10 * w10 + p01[0] * a01 * w01 + p11[0] * a11 * w11;
    const pg = p00[1] * a00 * w00 + p10[1] * a10 * w10 + p01[1] * a01 * w01 + p11[1] * a11 * w11;
    const pb = p00[2] * a00 * w00 + p10[2] * a10 * w10 + p01[2] * a01 * w01 + p11[2] * a11 * w11;
    const pa = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
    return [pr, pg, pb, pa];
  };

  const tapsX = Math.max(1, Math.min(4, Math.ceil(invScaleX)));
  const tapsY = Math.max(1, Math.min(4, Math.ceil(invScaleY)));
  if (tapsX === 1 && tapsY === 1) {
    const [pr, pg, pb, pa] = sampleBilinear(cx, cy);
    if (pa <= 1e-4) return [0, 0, 0, 0];
    return [
      Math.max(0, Math.min(255, Math.round(pr / pa))),
      Math.max(0, Math.min(255, Math.round(pg / pa))),
      Math.max(0, Math.min(255, Math.round(pb / pa))),
      Math.max(0, Math.min(255, Math.round(pa * 255))),
    ];
  }

  let accR = 0;
  let accG = 0;
  let accB = 0;
  let accA = 0;
  const count = tapsX * tapsY;
  for (let iy = 0; iy < tapsY; iy++) {
    const sy = cy + ((iy + 0.5) / tapsY - 0.5) * invScaleY;
    for (let ix = 0; ix < tapsX; ix++) {
      const sx = cx + ((ix + 0.5) / tapsX - 0.5) * invScaleX;
      const [pr, pg, pb, pa] = sampleBilinear(sx, sy);
      accR += pr;
      accG += pg;
      accB += pb;
      accA += pa;
    }
  }

  const avgA = accA / count;
  if (avgA <= 1e-4) return [0, 0, 0, 0];
  return [
    Math.max(0, Math.min(255, Math.round(accR / accA))),
    Math.max(0, Math.min(255, Math.round(accG / accA))),
    Math.max(0, Math.min(255, Math.round(accB / accA))),
    Math.max(0, Math.min(255, Math.round(avgA * 255))),
  ];
}

/**
 * When a raster or mask layer has been scaled (layerW !== surface.width or layerH !== surface.height),
 * normalizes its pixel buffer to 1:1 document pixel density while covering the existing scaled artwork,
 * document bounds, and current paint pointer — preventing tile dimension explosions and squashed brushes.
 */
export function prepareScaledSurfaceForPaint(params: {
  surface: TiledSurface;
  newSurfaceId: string;
  docWidth: number;
  docHeight: number;
  pointerDocPt: Point;
  pointerMarginPx?: number;
  layerRect: LayerSpatialRect;
}): ExpandedSurfaceResult | null {
  const {
    surface,
    newSurfaceId,
    docWidth,
    docHeight,
    pointerDocPt,
    pointerMarginPx = 64,
    layerRect,
  } = params;

  const lx = layerRect.x || 0;
  const ly = layerRect.y || 0;
  const lw = Math.max(1, layerRect.width || surface.width);
  const lh = Math.max(1, layerRect.height || surface.height);
  const rot = layerRect.rotation || 0;

  const sx = lw / Math.max(1, surface.width);
  const sy = lh / Math.max(1, surface.height);
  if (Math.abs(sx - 1) <= 0.015 && Math.abs(sy - 1) <= 0.015) {
    return null;
  }

  const oldCx = lx + lw / 2;
  const oldCy = ly + lh / 2;
  const rad = (rot * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  // Inverse rotate doc point relative to old center into the layer's local 1:1 space
  const toLocalCentered = (px: number, py: number): Point => {
    const dx = px - oldCx;
    const dy = py - oldCy;
    if (!rot) return { x: dx, y: dy };
    return {
      x: dx * cos + dy * sin,
      y: -dx * sin + dy * cos,
    };
  };

  const docCorners: Point[] = [
    { x: 0, y: 0 },
    { x: docWidth, y: 0 },
    { x: docWidth, y: docHeight },
    { x: 0, y: docHeight },
    { x: pointerDocPt.x - pointerMarginPx, y: pointerDocPt.y - pointerMarginPx },
    { x: pointerDocPt.x + pointerMarginPx, y: pointerDocPt.y + pointerMarginPx },
  ];

  let minLocalX = -lw / 2;
  let minLocalY = -lh / 2;
  let maxLocalX = lw / 2;
  let maxLocalY = lh / 2;

  for (const pt of docCorners) {
    const loc = toLocalCentered(pt.x, pt.y);
    if (loc.x < minLocalX) minLocalX = loc.x;
    if (loc.y < minLocalY) minLocalY = loc.y;
    if (loc.x > maxLocalX) maxLocalX = loc.x;
    if (loc.y > maxLocalY) maxLocalY = loc.y;
  }

  const x0 = Math.floor(minLocalX);
  const y0 = Math.floor(minLocalY);
  const x1 = Math.ceil(maxLocalX);
  const y1 = Math.ceil(maxLocalY);

  const newSurfW = Math.max(1, Math.min(MAX_SURFACE_DIM, x1 - x0));
  const newSurfH = Math.max(1, Math.min(MAX_SURFACE_DIM, y1 - y0));

  const normSurf = new TiledSurface(newSurfaceId, newSurfW, newSurfH, [...surface.defaultFill], surface.channels);

  // Only resample destination region overlapping actual non-default content (if any)
  const contentBounds = surface.defaultFill[3] > 2
    ? { x: 0, y: 0, width: surface.width, height: surface.height }
    : surface.computeContentBounds();

  if (contentBounds) {
    const srcBuf = surface.readRect(
      contentBounds.x,
      contentBounds.y,
      contentBounds.width,
      contentBounds.height
    );
    const srcMinDstX = Math.max(0, Math.floor(-lw / 2 + contentBounds.x * sx - x0) - 2);
    const srcMinDstY = Math.max(0, Math.floor(-lh / 2 + contentBounds.y * sy - y0) - 2);
    const srcMaxDstX = Math.min(newSurfW - 1, Math.ceil(-lw / 2 + (contentBounds.x + contentBounds.width) * sx - x0) + 2);
    const srcMaxDstY = Math.min(newSurfH - 1, Math.ceil(-lh / 2 + (contentBounds.y + contentBounds.height) * sy - y0) + 2);

    const invSx = 1 / Math.max(1e-4, sx);
    const invSy = 1 / Math.max(1e-4, sy);
    const [dfR, dfG, dfB, dfA] = surface.defaultFill;

    if (srcMaxDstX >= srcMinDstX && srcMaxDstY >= srcMinDstY) {
      const regW = srcMaxDstX - srcMinDstX + 1;
      const regH = srcMaxDstY - srcMinDstY + 1;
      const outBuf = new Uint8ClampedArray(regW * regH * 4);
      let hasAnyNonDefault = false;

      for (let dy = 0; dy < regH; dy++) {
        const dstY = srcMinDstY + dy;
        const localY = y0 + dstY + 0.5;
        const srcY = (localY + lh / 2) * invSy - 0.5;
        const rowOff = dy * regW * 4;
        for (let dx = 0; dx < regW; dx++) {
          const dstX = srcMinDstX + dx;
          const localX = x0 + dstX + 0.5;
          const srcX = (localX + lw / 2) * invSx - 0.5;
          const [r, g, b, a] = sampleBufferPremultBox(
            srcBuf,
            contentBounds.x,
            contentBounds.y,
            contentBounds.width,
            contentBounds.height,
            surface.width,
            surface.height,
            srcX,
            srcY,
            invSx,
            invSy
          );
          const off = rowOff + dx * 4;
          outBuf[off] = r;
          outBuf[off + 1] = g;
          outBuf[off + 2] = b;
          outBuf[off + 3] = a;
          if (!hasAnyNonDefault && (r !== dfR || g !== dfG || b !== dfB || a !== dfA)) {
            hasAnyNonDefault = true;
          }
        }
      }

      if (hasAnyNonDefault) {
        normSurf.writeRect(srcMinDstX, srcMinDstY, regW, regH, outBuf);
      }
    }
  }

  const dxLocal = (x0 + x0 + newSurfW) / 2;
  const dyLocal = (y0 + y0 + newSurfH) / 2;
  const newCx = !rot ? oldCx + dxLocal : oldCx + dxLocal * cos - dyLocal * sin;
  const newCy = !rot ? oldCy + dyLocal : oldCy + dxLocal * sin + dyLocal * cos;

  return {
    surface: normSurf,
    nextRect: {
      x: newCx - newSurfW / 2,
      y: newCy - newSurfH / 2,
      width: newSurfW,
      height: newSurfH,
    },
    padLeftPx: 0,
    padTopPx: 0,
  };
}
