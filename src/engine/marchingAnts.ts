/**
 * Fast Sparse Marching-Squares Contour Extractor for Marching Ants Visualization.
 * Extracts connected boundary polylines at alpha >= 128 (scanning only allocated tiles
 * plus document borders when needed) so the Marching Ants Canvas overlay can animate
 * purely via CSS/Canvas lineDashOffset at 60fps without touching WebGL or React state.
 */
import { Point } from '../types/editor';
import { TILE_SIZE, TiledSurface } from './TiledSurface';

interface EdgeSeg {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function quantKey(x: number, y: number): number {
  // Coordinates are always half-integer or integer in 0..8192 -> encode cleanly in 32 bits
  const qx = Math.round(x * 2);
  const qy = Math.round(y * 2);
  return qy * 65536 + qx;
}

/**
 * Extracts chained contour polylines around pixels with alpha >= threshold.
 */
export function extractMarchingAntsPolylines(
  selSurface: TiledSurface,
  threshold = 128
): Point[][] {
  const w = selSurface.width;
  const h = selSurface.height;
  const defSelected = selSurface.defaultFill[3] >= threshold;

  // Fast path: full document selected -> simple document perimeter box
  if (defSelected && selSurface.tiles.size === 0) {
    return [[
      { x: 0, y: 0 },
      { x: w, y: 0 },
      { x: w, y: h },
      { x: 0, y: h },
      { x: 0, y: 0 },
    ]];
  }

  if (!defSelected && selSurface.tiles.size === 0) {
    return [];
  }

  const getMaskBit = (x: number, y: number): 0 | 1 => {
    if (x < 0 || y < 0 || x >= w || y >= h) return 0;
    const tx = Math.floor(x / TILE_SIZE);
    const ty = Math.floor(y / TILE_SIZE);
    const key = selSurface.getTileKey(tx, ty);
    const tile = selSurface.tiles.get(key);
    if (!tile) return defSelected ? 1 : 0;
    const tw = Math.min(TILE_SIZE, w - tx * TILE_SIZE);
    const lx = x - tx * TILE_SIZE;
    const ly = y - ty * TILE_SIZE;
    return tile[(ly * tw + lx) * 4 + 3] >= threshold ? 1 : 0;
  };

  // Determine sparse tile ranges to scan:
  // Scan all allocated tiles PLUS 1px neighbor margin (in case a tile borders an unselected/selected neighbor).
  // If defaultFill is selected (e.g. inverted small hole), we also scan the document boundary tiles so outer perimeter is closed!
  const tileKeysToScan = new Set<number>();
  const addTileNeighborhood = (tx: number, ty: number) => {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const ntx = tx + dx;
        const nty = ty + dy;
        if (ntx >= 0 && nty >= 0 && ntx < selSurface.cols && nty < selSurface.rows) {
          tileKeysToScan.add(selSurface.getTileKey(ntx, nty));
        }
      }
    }
  };

  for (const key of selSurface.tiles.keys()) {
    const { tx, ty } = selSurface.decodeTileKey(key);
    addTileNeighborhood(tx, ty);
  }

  const segments: EdgeSeg[] = [];

  if (defSelected) {
    // Emit document outer border edges cleanly except where boundary pixels are unselected
    for (let x = 0; x < w; x++) {
      if (getMaskBit(x, 0) === 1) segments.push({ x1: x, y1: 0, x2: x + 1, y2: 0 });
      if (getMaskBit(x, h - 1) === 1) segments.push({ x1: x + 1, y1: h, x2: x, y2: h });
    }
    for (let y = 0; y < h; y++) {
      if (getMaskBit(0, y) === 1) segments.push({ x1: 0, y1: y + 1, x2: 0, y2: y });
      if (getMaskBit(w - 1, y) === 1) segments.push({ x1: w, y1: y, x2: w, y2: y + 1 });
    }
  }

  // Pixel boundary extraction (exact Photoshop crisp cell boundary between selected/unselected pixels!)
  // Using directed pixel-grid edges guarantees exact integer/crisp 1px boundaries AND chains cleanly into closed loops!
  const visitedRects = new Set<number>();
  for (const key of tileKeysToScan) {
    const tc = selSurface.getTileCoordsByKey(key);
    const tile = selSurface.tiles.get(key);
    // Skip empty tiles whose neighbors also match defaultFill when !tile
    const xStart = tc.x;
    const yStart = tc.y;
    const xEnd = tc.x + tc.width;
    const yEnd = tc.y + tc.height;

    if (visitedRects.has(key)) continue;
    visitedRects.add(key);

    if (!tile && !defSelected) {
      // Only check top/left/bottom/right 1px border adjacent to other tiles if needed,
      // actually scanning each allocated tile's pixels + its outer border handles BOTH sides!
      continue;
    }

    for (let py = yStart; py < yEnd; py++) {
      for (let px = xStart; px < xEnd; px++) {
        const cur = getMaskBit(px, py);
        if (cur === 0) continue;

        // Top edge (px, py) -> (px+1, py)
        if (getMaskBit(px, py - 1) === 0) {
          segments.push({ x1: px, y1: py, x2: px + 1, y2: py });
        }
        // Right edge (px+1, py) -> (px+1, py+1)
        if (getMaskBit(px + 1, py) === 0) {
          segments.push({ x1: px + 1, y1: py, x2: px + 1, y2: py + 1 });
        }
        // Bottom edge (px+1, py+1) -> (px, py+1)
        if (getMaskBit(px, py + 1) === 0) {
          segments.push({ x1: px + 1, y1: py + 1, x2: px, y2: py + 1 });
        }
        // Left edge (px, py+1) -> (px, py)
        if (getMaskBit(px - 1, py) === 0) {
          segments.push({ x1: px, y1: py + 1, x2: px, y2: py });
        }
      }
    }

    // If defSelected and this tile has holes at its edges bordering unallocated (selected) neighbor tiles,
    // wait: if cur === 0 we skipped it; any neighbor pixel outside this tile that IS selected will check its own tile!
    // What if a hole pixel is at this tile's edge bordering an UNALLOCATED tile (whose defSelected=1)?
    // Because the neighbor tile is unallocated, we MUST also emit the edges from the unallocated neighbor's side!
    for (let px = xStart; px < xEnd; px++) {
      if (yStart > 0 && getMaskBit(px, yStart) === 0 && !selSurface.tiles.has(selSurface.getTileKey(tc.tx, tc.ty - 1)) && defSelected) {
        segments.push({ x1: px + 1, y1: yStart, x2: px, y2: yStart });
      }
      if (yEnd < h && getMaskBit(px, yEnd - 1) === 0 && !selSurface.tiles.has(selSurface.getTileKey(tc.tx, tc.ty + 1)) && defSelected) {
        segments.push({ x1: px, y1: yEnd, x2: px + 1, y2: yEnd });
      }
    }
    for (let py = yStart; py < yEnd; py++) {
      if (xStart > 0 && getMaskBit(xStart, py) === 0 && !selSurface.tiles.has(selSurface.getTileKey(tc.tx - 1, tc.ty)) && defSelected) {
        segments.push({ x1: xStart, y1: py, x2: xStart, y2: py + 1 });
      }
      if (xEnd < w && getMaskBit(xEnd - 1, py) === 0 && !selSurface.tiles.has(selSurface.getTileKey(tc.tx + 1, tc.ty)) && defSelected) {
        segments.push({ x1: xEnd, y1: py + 1, x2: xEnd, y2: py });
      }
    }
  }

  if (segments.length === 0) return [];

  // Chain directed segments into simplified colinear polylines so dash animation runs smoothly
  const adj = new Map<number, number[]>();
  const used = new Uint8Array(segments.length);
  for (let i = 0; i < segments.length; i++) {
    const s = segments[i];
    const k = quantKey(s.x1, s.y1);
    let list = adj.get(k);
    if (!list) {
      list = [];
      adj.set(k, list);
    }
    list.push(i);
  }

  const polylines: Point[][] = [];
  for (let i = 0; i < segments.length; i++) {
    if (used[i]) continue;
    const poly: Point[] = [];
    let curIdx = i;
    let prevDx = 0;
    let prevDy = 0;

    const first = segments[curIdx];
    poly.push({ x: first.x1, y: first.y1 });

    while (curIdx !== -1) {
      used[curIdx] = 1;
      const s = segments[curIdx];
      const dx = s.x2 - s.x1;
      const dy = s.y2 - s.y1;

      if (poly.length >= 2 && dx === prevDx && dy === prevDy) {
        // Merge colinear consecutive 1px grid steps! Huge reduction in vertex count!
        poly[poly.length - 1].x = s.x2;
        poly[poly.length - 1].y = s.y2;
      } else {
        poly.push({ x: s.x2, y: s.y2 });
        prevDx = dx;
        prevDy = dy;
      }

      const endKey = quantKey(s.x2, s.y2);
      const nextList = adj.get(endKey);
      let nextIdx = -1;
      if (nextList) {
        // Prefer continuing straight or rightmost turn if saddle point
        for (let ni = 0; ni < nextList.length; ni++) {
          const candidate = nextList[ni];
          if (used[candidate]) continue;
          const cs = segments[candidate];
          if (cs.x2 - cs.x1 === dx && cs.y2 - cs.y1 === dy) {
            nextIdx = candidate;
            break;
          }
          if (nextIdx === -1) nextIdx = candidate;
        }
      }
      curIdx = nextIdx;
    }

    if (poly.length >= 2) {
      polylines.push(smoothClosedStaircaseLoop(poly));
    }
  }

  return polylines;
}

/**
 * Applies non-shrinking Taubin smoothing (lambda = 0.5, mu = -0.49) solely to
 * curved/diagonal staircase runs (short 1-3px steps) while keeping true straight corners
 * (adjacent merged runs >= 4px) and 4-vertex rectangles 100% crisp.
 */
function smoothClosedStaircaseLoop(poly: Point[]): Point[] {
  if (poly.length < 6) return poly;
  const first = poly[0];
  const last = poly[poly.length - 1];
  if (Math.hypot(last.x - first.x, last.y - first.y) > 1e-3) {
    return poly;
  }

  const m = poly.length - 1;
  const pinned = new Uint8Array(m);
  let hasStaircase = false;

  for (let i = 0; i < m; i++) {
    const prev = poly[(i - 1 + m) % m];
    const cur = poly[i];
    const nxt = poly[(i + 1) % m];
    const lenPrev = Math.hypot(cur.x - prev.x, cur.y - prev.y);
    const lenNext = Math.hypot(nxt.x - cur.x, nxt.y - cur.y);
    if (lenPrev >= 4 && lenNext >= 4) {
      pinned[i] = 1;
    } else if (lenPrev <= 3.5 && lenNext <= 3.5) {
      hasStaircase = true;
    }
  }

  if (!hasStaircase) return poly;

  let pts = poly.slice(0, m).map(p => ({ x: p.x, y: p.y }));
  const weights = [0.5, -0.49];

  for (let iter = 0; iter < 3; iter++) {
    for (const w of weights) {
      const next: Point[] = new Array(m);
      for (let i = 0; i < m; i++) {
        if (pinned[i]) {
          next[i] = pts[i];
          continue;
        }
        const prev = pts[(i - 1 + m) % m];
        const cur = pts[i];
        const nxt = pts[(i + 1) % m];
        const mx = 0.5 * (prev.x + nxt.x);
        const my = 0.5 * (prev.y + nxt.y);
        next[i] = {
          x: cur.x + w * (mx - cur.x),
          y: cur.y + w * (my - cur.y),
        };
      }
      pts = next;
    }
  }

  pts.push({ x: pts[0].x, y: pts[0].y });
  return pts;
}

/**
 * Extracts marching ants contour polylines at `preferredThreshold` (default 128),
 * falling back to 50% of the surface's peak alpha if the entire selection consists
 * of very soft/diffused pixels whose alpha never reaches `preferredThreshold`.
 */
export function extractAdaptiveMarchingAntsPolylines(
  selSurface: TiledSurface,
  preferredThreshold = 128
): { polylines: Point[][]; thresholdUsed: number } {
  const primary = extractMarchingAntsPolylines(selSurface, preferredThreshold);
  if (primary.length > 0) {
    return { polylines: primary, thresholdUsed: preferredThreshold };
  }

  let maxAlpha = selSurface.defaultFill[3];
  for (const tile of selSurface.tiles.values()) {
    for (let i = 3; i < tile.length; i += 4) {
      const a = tile[i];
      if (a > maxAlpha) maxAlpha = a;
      if (maxAlpha >= preferredThreshold) break;
    }
    if (maxAlpha >= preferredThreshold) break;
  }

  if (maxAlpha > 0 && maxAlpha < preferredThreshold) {
    const fallbackThreshold = Math.max(1, Math.round(maxAlpha * 0.5));
    return {
      polylines: extractMarchingAntsPolylines(selSurface, fallbackThreshold),
      thresholdUsed: fallbackThreshold,
    };
  }

  return { polylines: [], thresholdUsed: preferredThreshold };
}

/** ~18 fps interval (55ms) for smooth marching ants animation without 60fps overhead */
export const MARCHING_ANTS_FRAME_INTERVAL_MS = 55;

export function shouldRedrawMarchingAntsFrame(
  nowMs: number,
  lastDrawMs: number,
  minIntervalMs = MARCHING_ANTS_FRAME_INTERVAL_MS
): boolean {
  if (lastDrawMs < 0) return true;
  return nowMs - lastDrawMs >= minIntervalMs;
}

export function buildMarchingAntsTransformKey(params: {
  docW: number;
  docH: number;
  panX: number;
  panY: number;
  zoom: number;
  rot: number;
  flip: boolean;
  flipV?: boolean;
  dragOffX: number;
  dragOffY: number;
}): string {
  return `${params.docW}|${params.docH}|${params.panX.toFixed(3)}|${params.panY.toFixed(3)}|${params.zoom.toFixed(5)}|${params.rot.toFixed(3)}|${params.flip ? 1 : 0}|${params.flipV ? 1 : 0}|${params.dragOffX.toFixed(3)}|${params.dragOffY.toFixed(3)}`;
}

export interface MarchingAntsPathSink {
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
}

export function traceMarchingAntsToPath(
  target: MarchingAntsPathSink,
  polylines: Point[][],
  docW: number,
  docH: number,
  pan: { x: number; y: number },
  zoom: number,
  rot: number,
  flip: boolean,
  dragOffX: number,
  dragOffY: number,
  docToScreenFn: (
    pt: Point,
    docW: number,
    docH: number,
    pan: { x: number; y: number },
    zoom: number,
    rot: number,
    flip: boolean,
    flipV?: boolean
  ) => Point,
  flipV = false
): void {
  for (const poly of polylines) {
    if (poly.length < 2) continue;
    const p0 = docToScreenFn(
      { x: poly[0].x + dragOffX, y: poly[0].y + dragOffY },
      docW,
      docH,
      pan,
      zoom,
      rot,
      flip,
      flipV
    );
    target.moveTo(p0.x, p0.y);
    for (let i = 1; i < poly.length; i++) {
      const pi = docToScreenFn(
        { x: poly[i].x + dragOffX, y: poly[i].y + dragOffY },
        docW,
        docH,
        pan,
        zoom,
        rot,
        flip,
        flipV
      );
      target.lineTo(pi.x, pi.y);
    }
  }
}

export function buildMarchingAntsPath2D(
  polylines: Point[][],
  docW: number,
  docH: number,
  pan: { x: number; y: number },
  zoom: number,
  rot: number,
  flip: boolean,
  dragOffX: number,
  dragOffY: number,
  docToScreenFn: (
    pt: Point,
    docW: number,
    docH: number,
    pan: { x: number; y: number },
    zoom: number,
    rot: number,
    flip: boolean,
    flipV?: boolean
  ) => Point,
  flipV = false
): Path2D | null {
  if (typeof Path2D === 'undefined') return null;
  const path = new Path2D();
  traceMarchingAntsToPath(
    path,
    polylines,
    docW,
    docH,
    pan,
    zoom,
    rot,
    flip,
    dragOffX,
    dragOffY,
    docToScreenFn,
    flipV
  );
  return path;
}
