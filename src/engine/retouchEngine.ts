import { Point } from '../types/editor';
import {
  DirtyRect,
  TipMask,
  stampAnalyticRoundDabIntoFloatBuffer,
  stampTipMaskIntoFloatBuffer,
} from '../utils/brushEngine';
import { TILE_SIZE, TileSurfaceDelta, TiledSurface, markTileBufferShared } from './TiledSurface';
import {
  SelectionClipContext,
  SelectionDocStepper,
  createSelectionDocStepper,
} from './selectionOps';
import { getSelectionAlphaAt } from './selectionEngine';

export type RetouchToolMode = 'clone-stamp' | 'healing-brush';
export type HealingBrushMode = 'spot' | 'sampled';

export interface RetouchSourceSnapshot {
  originX: number;
  originY: number;
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

export interface RetouchCommitResult {
  delta: TileSurfaceDelta;
  touchedTileKeys: number[];
  dirtyDocRect: DirtyRect | null;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * Maps local surface pixel coordinate back to document space given layer origin & rotation.
 */
function localPixelToDoc(
  lx: number,
  ly: number,
  layerX: number,
  layerY: number,
  layerW: number,
  layerH: number,
  rotationDeg: number
): Point {
  if (!rotationDeg) {
    return { x: layerX + lx, y: layerY + ly };
  }
  const cx = layerW / 2;
  const cy = layerH / 2;
  const dx = lx - cx;
  const dy = ly - cy;
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return {
    x: layerX + cx + dx * cos - dy * sin,
    y: layerY + cy + dx * sin + dy * cos,
  };
}

/**
 * Premultiplied-alpha-aware bilinear sample in document space from a frozen source snapshot.
 */
export function sampleSnapshotBilinear(
  snap: RetouchSourceSnapshot,
  docX: number,
  docY: number,
  out: [number, number, number, number]
): boolean {
  const sx = docX - snap.originX - 0.5;
  const sy = docY - snap.originY - 0.5;
  if (sx <= -1 || sx >= snap.width || sy <= -1 || sy >= snap.height) {
    out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 0;
    return false;
  }

  const w = snap.width;
  const h = snap.height;
  const rgba = snap.rgba;

  const x0 = Math.floor(sx);
  const y0 = Math.floor(sy);
  const x1 = x0 + 1;
  const y1 = y0 + 1;
  const fx = sx - x0;
  const fy = sy - y0;
  const wx0 = 1 - fx;
  const wy0 = 1 - fy;

  const readAt = (px: number, py: number, targetOffset: number): number => {
    if (px < 0 || px >= w || py < 0 || py >= h) return 0;
    const idx = (py * w + px) * 4;
    const a = rgba[idx + 3];
    if (a === 0) return 0;
    tmp[targetOffset] = rgba[idx];
    tmp[targetOffset + 1] = rgba[idx + 1];
    tmp[targetOffset + 2] = rgba[idx + 2];
    tmp[targetOffset + 3] = a;
    return a / 255;
  };

  // Inline unrolled 4-corner sample without heap allocation
  const w00 = wx0 * wy0;
  const w10 = fx * wy0;
  const w01 = wx0 * fy;
  const w11 = fx * fy;

  let a00 = 0, r00 = 0, g00 = 0, b00 = 0;
  if (x0 >= 0 && x0 < w && y0 >= 0 && y0 < h) {
    const i = (y0 * w + x0) * 4;
    a00 = rgba[i + 3] / 255;
    r00 = rgba[i]; g00 = rgba[i + 1]; b00 = rgba[i + 2];
  }
  let a10 = 0, r10 = 0, g10 = 0, b10 = 0;
  if (x1 >= 0 && x1 < w && y0 >= 0 && y0 < h) {
    const i = (y0 * w + x1) * 4;
    a10 = rgba[i + 3] / 255;
    r10 = rgba[i]; g10 = rgba[i + 1]; b10 = rgba[i + 2];
  }
  let a01 = 0, r01 = 0, g01 = 0, b01 = 0;
  if (x0 >= 0 && x0 < w && y1 >= 0 && y1 < h) {
    const i = (y1 * w + x0) * 4;
    a01 = rgba[i + 3] / 255;
    r01 = rgba[i]; g01 = rgba[i + 1]; b01 = rgba[i + 2];
  }
  let a11 = 0, r11 = 0, g11 = 0, b11 = 0;
  if (x1 >= 0 && x1 < w && y1 >= 0 && y1 < h) {
    const i = (y1 * w + x1) * 4;
    a11 = rgba[i + 3] / 255;
    r11 = rgba[i]; g11 = rgba[i + 1]; b11 = rgba[i + 2];
  }

  void readAt;
  const outA01 = a00 * w00 + a10 * w10 + a01 * w01 + a11 * w11;
  if (outA01 <= 1e-4) {
    out[0] = 0; out[1] = 0; out[2] = 0; out[3] = 0;
    return false;
  }

  const invA = 1 / outA01;
  out[0] = clampByte((r00 * a00 * w00 + r10 * a10 * w10 + r01 * a01 * w01 + r11 * a11 * w11) * invA);
  out[1] = clampByte((g00 * a00 * w00 + g10 * a10 * w10 + g01 * a01 * w01 + g11 * a11 * w11) * invA);
  out[2] = clampByte((b00 * a00 * w00 + b10 * a10 * w10 + b01 * a01 * w01 + b11 * a11 * w11) * invA);
  out[3] = clampByte(outA01 * 255);
  return true;
}

const tmp = [0, 0, 0, 0];

/**
 * Samples local average color in a square neighborhood on a source snapshot.
 */
function sampleLocalMeanSnapshot(
  snap: RetouchSourceSnapshot,
  docX: number,
  docY: number,
  meanRadius: number,
  out: [number, number, number, number]
): boolean {
  const step = Math.max(1, Math.floor(meanRadius / 2));
  const cx = Math.round(docX - snap.originX);
  const cy = Math.round(docY - snap.originY);
  let sumR = 0, sumG = 0, sumB = 0, sumW = 0;
  const { width: w, height: h, rgba } = snap;

  for (let dy = -meanRadius; dy <= meanRadius; dy += step) {
    const py = cy + dy;
    if (py < 0 || py >= h) continue;
    const rowOff = py * w * 4;
    for (let dx = -meanRadius; dx <= meanRadius; dx += step) {
      const px = cx + dx;
      if (px < 0 || px >= w) continue;
      const i = rowOff + px * 4;
      const a = rgba[i + 3];
      if (a === 0) continue;
      const wt = a / 255;
      sumR += rgba[i] * wt;
      sumG += rgba[i + 1] * wt;
      sumB += rgba[i + 2] * wt;
      sumW += wt;
    }
  }

  if (sumW <= 1e-4) return false;
  out[0] = sumR / sumW;
  out[1] = sumG / sumW;
  out[2] = sumB / sumW;
  out[3] = 255;
  return true;
}

/**
 * Samples a local color estimate at `(docX, docY)` from a TiledSurface in local layer coordinates.
 */
function sampleLocalMeanSurface(
  surface: TiledSurface,
  lx: number,
  ly: number,
  meanRadius: number,
  out: [number, number, number, number]
): boolean {
  const step = Math.max(1, Math.floor(meanRadius / 2));
  const cx = Math.round(lx);
  const cy = Math.round(ly);
  let sumR = 0, sumG = 0, sumB = 0, sumW = 0;

  for (let dy = -meanRadius; dy <= meanRadius; dy += step) {
    const py = cy + dy;
    if (py < 0 || py >= surface.height) continue;
    const ty = Math.floor(py / TILE_SIZE);
    for (let dx = -meanRadius; dx <= meanRadius; dx += step) {
      const px = cx + dx;
      if (px < 0 || px >= surface.width) continue;
      const key = surface.getTileKey(Math.floor(px / TILE_SIZE), ty);
      const tile = surface.getTile(key);
      if (!tile) continue;
      const tc = surface.getTileCoordsByKey(key);
      const idx = ((py - tc.y) * tc.width + (px - tc.x)) * 4;
      const a = tile[idx + 3];
      if (a === 0) continue;
      const wt = a / 255;
      sumR += tile[idx] * wt;
      sumG += tile[idx + 1] * wt;
      sumB += tile[idx + 2] * wt;
      sumW += wt;
    }
  }

  if (sumW <= 1e-4) return false;
  out[0] = sumR / sumW;
  out[1] = sumG / sumW;
  out[2] = sumB / sumW;
  out[3] = 255;
  return true;
}

/**
 * Builds a clean spot-healing target buffer inside a local dab bounding rect
 * by interpolating surrounding ring pixels (annulus just outside the brush radius)
 * using inverse-distance^2 weighting plus deterministic micro-grain from the ring variance.
 */
export function synthesizeSpotHealingPatch(
  baseSnap: RetouchSourceSnapshot,
  dabDocX: number,
  dabDocY: number,
  brushRadius: number,
  pixelDocX: number,
  pixelDocY: number,
  out: [number, number, number, number]
): boolean {
  const ringR = Math.max(3, brushRadius + Math.max(2.5, brushRadius * 0.25));
  const numSamples = 12;
  let sumR = 0, sumG = 0, sumB = 0, sumA = 0, sumW = 0;

  const sampleTmp: [number, number, number, number] = [0, 0, 0, 0];
  const samplesR: number[] = [];
  const samplesG: number[] = [];
  const samplesB: number[] = [];

  for (let i = 0; i < numSamples; i++) {
    const angle = (i / numSamples) * Math.PI * 2;
    const rx = dabDocX + Math.cos(angle) * ringR;
    const ry = dabDocY + Math.sin(angle) * ringR;
    if (!sampleSnapshotBilinear(baseSnap, rx, ry, sampleTmp)) continue;
    const distSq = Math.max(1, (pixelDocX - rx) * (pixelDocX - rx) + (pixelDocY - ry) * (pixelDocY - ry));
    const w = 1 / (distSq * distSq * 0.001 + distSq);
    const aW = (sampleTmp[3] / 255) * w;
    if (aW <= 1e-6) continue;
    sumR += sampleTmp[0] * aW;
    sumG += sampleTmp[1] * aW;
    sumB += sampleTmp[2] * aW;
    sumA += sampleTmp[3] * w;
    sumW += w;
    samplesR.push(sampleTmp[0]);
    samplesG.push(sampleTmp[1]);
    samplesB.push(sampleTmp[2]);
  }

  if (sumW <= 1e-6 || samplesR.length === 0) return false;

  // Estimate subtle local grain amplitude from ring variance so healed spots match natural texture
  const meanR = sumR / sumW;
  const meanG = sumG / sumW;
  const meanB = sumB / sumW;
  let varSum = 0;
  for (let i = 0; i < samplesR.length; i++) {
    const d = (samplesR[i] - meanR) * 0.3 + (samplesG[i] - meanG) * 0.59 + (samplesB[i] - meanB) * 0.11;
    varSum += d * d;
  }
  const stdDev = Math.min(8, Math.sqrt(varSum / samplesR.length) * 0.35);
  // Deterministic micro-texture noise at pixel coordinate
  const ix = Math.round(pixelDocX);
  const iy = Math.round(pixelDocY);
  let hash = (Math.imul(ix, 374761393) + Math.imul(iy, 668265263)) ^ 0x5bd1e995;
  hash = (hash ^ (hash >>> 13)) * 1274126177;
  const grain = (((hash ^ (hash >>> 16)) >>> 0) / 4294967295 - 0.5) * 2 * stdDev;

  out[0] = clampByte(meanR + grain);
  out[1] = clampByte(meanG + grain);
  out[2] = clampByte(meanB + grain);
  out[3] = clampByte(sumA / sumW);
  return out[3] > 0;
}

/**
 * Tile-native Retouch Session supporting Clone Stamp & Healing Brush (Spot + Sampled)
 * with full Undo/Redo TileSurfaceDelta, Selection clipping, and zero self-feedback corruption.
 */
export class TiledRetouchSession {
  public readonly strokeId: string;
  public readonly surface: TiledSurface;
  public readonly tool: RetouchToolMode;
  public readonly healingMode: HealingBrushMode;
  public readonly sourceSnapshot: RetouchSourceSnapshot;
  public readonly baseLayerSnapshot: RetouchSourceSnapshot;
  public readonly sourceOffset: Point; // srcDoc - dstDoc
  public readonly opacityPct: number;
  public readonly layerX: number;
  public readonly layerY: number;
  public readonly layerW: number;
  public readonly layerH: number;
  public readonly layerRotationDeg: number;
  public readonly selectionStepper: SelectionDocStepper | null;

  private readonly baseTiles = new Map<number, Uint8ClampedArray>();
  private readonly targetRgbTiles = new Map<number, Uint8ClampedArray>();
  private readonly hadTileBefore = new Map<number, boolean>();
  private readonly strokeAlphaTiles = new Map<number, Float32Array>();
  private readonly touchedKeys = new Set<number>();
  private dirtyDocRect: DirtyRect | null = null;
  private frameDirtyRect: DirtyRect | null = null;

  constructor(params: {
    surface: TiledSurface;
    tool: RetouchToolMode;
    healingMode: HealingBrushMode;
    sourceSnapshot: RetouchSourceSnapshot;
    baseLayerSnapshot: RetouchSourceSnapshot;
    sourceOffset: Point;
    opacityPct: number;
    layerX?: number;
    layerY?: number;
    layerW?: number;
    layerH?: number;
    layerRotationDeg?: number;
    selectionClip?: SelectionClipContext;
  }) {
    this.strokeId = `retouch_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    this.surface = params.surface;
    this.tool = params.tool;
    this.healingMode = params.healingMode;
    this.sourceSnapshot = params.sourceSnapshot;
    this.baseLayerSnapshot = params.baseLayerSnapshot;
    this.sourceOffset = { ...params.sourceOffset };
    this.opacityPct = params.opacityPct;
    this.layerX = params.layerX ?? 0;
    this.layerY = params.layerY ?? 0;
    this.layerW = params.layerW ?? params.surface.width;
    this.layerH = params.layerH ?? params.surface.height;
    this.layerRotationDeg = params.layerRotationDeg ?? 0;
    this.selectionStepper = params.selectionClip
      ? createSelectionDocStepper(params.selectionClip)
      : null;
  }

  private ensureTileBuffers(key: number): {
    base: Uint8ClampedArray;
    targetRgb: Uint8ClampedArray;
    alpha: Float32Array;
    out: Uint8ClampedArray;
    tw: number;
    th: number;
  } {
    const coords = this.surface.getTileCoordsByKey(key);
    let base = this.baseTiles.get(key);
    if (!base) {
      const existing = this.surface.getTile(key);
      this.hadTileBefore.set(key, Boolean(existing));
      if (existing) {
        markTileBufferShared(existing);
        base = existing;
      } else {
        base = this.surface.createFilledTileBuffer(
          coords.width,
          coords.height,
          this.surface.defaultFill
        );
      }
      this.baseTiles.set(key, base);
    }

    let targetRgb = this.targetRgbTiles.get(key);
    if (!targetRgb) {
      targetRgb = new Uint8ClampedArray(coords.width * coords.height * 4);
      this.targetRgbTiles.set(key, targetRgb);
    }

    let alpha = this.strokeAlphaTiles.get(key);
    if (!alpha) {
      alpha = new Float32Array(coords.width * coords.height);
      this.strokeAlphaTiles.set(key, alpha);
    }

    const out = this.surface.getOrCreateTile(key);
    return { base, targetRgb, alpha, out, tw: coords.width, th: coords.height };
  }

  private expandDirty(r: DirtyRect): void {
    if (!this.dirtyDocRect) {
      this.dirtyDocRect = { ...r };
    } else {
      const x0 = Math.min(this.dirtyDocRect.x, r.x);
      const y0 = Math.min(this.dirtyDocRect.y, r.y);
      const x1 = Math.max(this.dirtyDocRect.x + this.dirtyDocRect.width, r.x + r.width);
      const y1 = Math.max(this.dirtyDocRect.y + this.dirtyDocRect.height, r.y + r.height);
      this.dirtyDocRect = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    }
    if (!this.frameDirtyRect) {
      this.frameDirtyRect = { ...r };
    } else {
      const x0 = Math.min(this.frameDirtyRect.x, r.x);
      const y0 = Math.min(this.frameDirtyRect.y, r.y);
      const x1 = Math.max(this.frameDirtyRect.x + this.frameDirtyRect.width, r.x + r.width);
      const y1 = Math.max(this.frameDirtyRect.y + this.frameDirtyRect.height, r.y + r.height);
      this.frameDirtyRect = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    }
  }

  public consumeFrameDirtyRect(): DirtyRect | null {
    const r = this.frameDirtyRect;
    this.frameDirtyRect = null;
    return r;
  }

  public stampDab(params: {
    cx: number;
    cy: number;
    size: number;
    hardnessPct: number;
    flowPct: number;
    spacingRatio: number;
    angleDeg?: number;
    roundness?: number;
    tipMask?: TipMask | null;
  }): number[] {
    const {
      cx,
      cy,
      size,
      hardnessPct,
      flowPct,
      spacingRatio,
      angleDeg = 0,
      roundness = 1,
      tipMask = null,
    } = params;

    const r = Math.max(0.5, size / 2) + 3;
    const hits = this.surface.getTilesInRect(cx - r, cy - r, r * 2, r * 2);
    if (hits.length === 0) return [];

    const dabDocPt = localPixelToDoc(
      cx,
      cy,
      this.layerX,
      this.layerY,
      this.layerW,
      this.layerH,
      this.layerRotationDeg
    );

    const isSpotHeal = this.tool === 'healing-brush' && this.healingMode === 'spot';
    const isSampledHeal = this.tool === 'healing-brush' && this.healingMode === 'sampled';
    const meanRadius = Math.max(4, Math.min(16, Math.round(r * 0.42)));

    // Cache dab-level local means for sampled healing so each pixel doesn't run a nested box filter
    const srcMean: [number, number, number, number] = [0, 0, 0, 0];
    const dstMean: [number, number, number, number] = [0, 0, 0, 0];
    let hasSampledMeans = false;
    if (isSampledHeal) {
      const okSrc = sampleLocalMeanSnapshot(
        this.sourceSnapshot,
        dabDocPt.x + this.sourceOffset.x,
        dabDocPt.y + this.sourceOffset.y,
        meanRadius,
        srcMean
      );
      const okDst = sampleLocalMeanSurface(this.surface, cx, cy, meanRadius, dstMean);
      hasSampledMeans = okSrc && okDst;
    }

    const op01 = Math.max(0, Math.min(1, this.opacityPct / 100));
    const sampledPx: [number, number, number, number] = [0, 0, 0, 0];
    const modified: number[] = [];

    for (const hit of hits) {
      const { base, targetRgb, alpha, out, tw, th } = this.ensureTileBuffers(hit.key);
      const tc = this.surface.getTileCoordsByKey(hit.key);

      const localDirty = tipMask
        ? stampTipMaskIntoFloatBuffer(
            alpha,
            tw,
            th,
            cx - hit.x,
            cy - hit.y,
            tipMask,
            flowPct,
            spacingRatio,
            false
          )
        : stampAnalyticRoundDabIntoFloatBuffer(
            alpha,
            tw,
            th,
            cx - hit.x,
            cy - hit.y,
            size,
            hardnessPct,
            angleDeg,
            roundness,
            flowPct,
            spacingRatio,
            'source-over'
          );

      if (!localDirty) continue;

      const maxY = localDirty.y + localDirty.height;
      const maxX = localDirty.x + localDirty.width;
      const stepper = this.selectionStepper;

      for (let py = localDirty.y; py < maxY; py++) {
        const localY = tc.y + py;
        const rowOff = py * tw;

        for (let px = localDirty.x; px < maxX; px++) {
          const idx = rowOff + px;
          const a = alpha[idx];
          if (a <= 0) continue;

          const p = idx * 4;
          const localX = tc.x + px;
          const docPt = localPixelToDoc(
            localX + 0.5,
            localY + 0.5,
            this.layerX,
            this.layerY,
            this.layerW,
            this.layerH,
            this.layerRotationDeg
          );

          let selWeight = 1;
          if (stepper) {
            if (stepper.uniformAlpha !== null) {
              selWeight = stepper.uniformAlpha / 255;
            } else {
              const selDocX = stepper.originDocX + localX * stepper.dDocX_dx + localY * stepper.dDocX_dy;
              const selDocY = stepper.originDocY + localX * stepper.dDocY_dx + localY * stepper.dDocY_dy;
              selWeight = getSelectionAlphaAt(stepper.selSurface, selDocX, selDocY) / 255;
            }
            if (selWeight <= 0) continue;
          }

          let hasTarget = false;
          if (isSpotHeal) {
            hasTarget = synthesizeSpotHealingPatch(
              this.baseLayerSnapshot,
              dabDocPt.x,
              dabDocPt.y,
              Math.max(2, size / 2),
              docPt.x,
              docPt.y,
              sampledPx
            );
          } else {
            hasTarget = sampleSnapshotBilinear(
              this.sourceSnapshot,
              docPt.x + this.sourceOffset.x,
              docPt.y + this.sourceOffset.y,
              sampledPx
            );
            if (hasTarget && isSampledHeal && hasSampledMeans) {
              // High-pass source texture transferred onto destination local tone
              sampledPx[0] = clampByte(dstMean[0] + (sampledPx[0] - srcMean[0]));
              sampledPx[1] = clampByte(dstMean[1] + (sampledPx[1] - srcMean[1]));
              sampledPx[2] = clampByte(dstMean[2] + (sampledPx[2] - srcMean[2]));
              // Preserve existing destination alpha on healing when painting inside opaque region
              if (base[p + 3] > sampledPx[3]) {
                sampledPx[3] = base[p + 3];
              }
            }
          }

          if (!hasTarget) continue;

          // Store stabilized synthesized target RGB (first write or smooth progressive blend)
          if (targetRgb[p + 3] === 0) {
            targetRgb[p] = sampledPx[0];
            targetRgb[p + 1] = sampledPx[1];
            targetRgb[p + 2] = sampledPx[2];
            targetRgb[p + 3] = sampledPx[3];
          } else if (isSpotHeal) {
            // Smoothly update spot synthesis where subsequent dabs overlap
            targetRgb[p] = clampByte(targetRgb[p] * 0.5 + sampledPx[0] * 0.5);
            targetRgb[p + 1] = clampByte(targetRgb[p + 1] * 0.5 + sampledPx[1] * 0.5);
            targetRgb[p + 2] = clampByte(targetRgb[p + 2] * 0.5 + sampledPx[2] * 0.5);
            targetRgb[p + 3] = clampByte(Math.max(targetRgb[p + 3], sampledPx[3]));
          }

          const srcA01 = targetRgb[p + 3] / 255;
          const strokeA = Math.min(1, a) * op01 * selWeight * srcA01;
          if (strokeA <= 1e-4) continue;

          const dstR = base[p];
          const dstG = base[p + 1];
          const dstB = base[p + 2];
          const dstA01 = base[p + 3] / 255;

          const outA01 = strokeA + dstA01 * (1 - strokeA);
          if (outA01 <= 1e-4) continue;

          const invOutA = 1 / outA01;
          const dstFactor = dstA01 * (1 - strokeA);
          out[p] = clampByte((targetRgb[p] * strokeA + dstR * dstFactor) * invOutA);
          out[p + 1] = clampByte((targetRgb[p + 1] * strokeA + dstG * dstFactor) * invOutA);
          out[p + 2] = clampByte((targetRgb[p + 2] * strokeA + dstB * dstFactor) * invOutA);
          out[p + 3] = clampByte(outA01 * 255);
        }
      }

      this.surface.markTileDirty(hit.key, localDirty);
      this.touchedKeys.add(hit.key);
      this.expandDirty({
        x: tc.x + localDirty.x,
        y: tc.y + localDirty.y,
        width: localDirty.width,
        height: localDirty.height,
      });
      modified.push(hit.key);
    }

    return modified;
  }

  public commit(): RetouchCommitResult {
    const beforeTiles: Array<[number, Uint8ClampedArray | null]> = [];
    const afterTiles: Array<[number, Uint8ClampedArray | null]> = [];
    const touchedTileKeys = Array.from(this.touchedKeys);

    for (const key of touchedTileKeys) {
      const hadBefore = this.hadTileBefore.get(key) ?? false;
      const beforeBuf = this.baseTiles.get(key) || null;
      beforeTiles.push([key, hadBefore ? beforeBuf : null]);

      this.surface.pruneIfUniform(key);
      const afterTile = this.surface.getTile(key) ?? null;
      if (afterTile) {
        markTileBufferShared(afterTile);
      }
      afterTiles.push([key, afterTile]);
    }

    const delta: TileSurfaceDelta = {
      surfaceId: this.surface.id,
      prevDefaultFill: [...this.surface.defaultFill],
      nextDefaultFill: [...this.surface.defaultFill],
      beforeTiles,
      afterTiles,
    };

    this.baseTiles.clear();
    this.targetRgbTiles.clear();
    this.strokeAlphaTiles.clear();
    this.hadTileBefore.clear();

    return {
      delta,
      touchedTileKeys,
      dirtyDocRect: this.dirtyDocRect,
    };
  }
}
