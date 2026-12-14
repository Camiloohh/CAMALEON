/**
 * Genuine Live-Wire / Intelligent Scissors Engine for Magnetic Lasso.
 * Evaluates real RGB + Luminance Sobel edge gradients inside a bounded corridor
 * around the pointer and solves lowest-cost contour paths with Dijkstra/A*.
 */
import type { DocumentSettings, Layer, Point } from '../types/editor';

export interface MagneticEdgeMap {
  width: number;
  height: number;
  /** Normalized edge strength [0..1] per pixel (1 = strongest contrast border) */
  edgeStrength: Float32Array;
}

/**
 * Computes a lightweight structural signature of visible document content so the
 * Magnetic Lasso Sobel edge map only rebuilds lazily when visible pixels/layers change.
 */
export function computeMagneticEdgeMapSignature(
  doc: Pick<DocumentSettings, 'width' | 'height' | 'backgroundColor' | 'colorSpace'>,
  layers: Layer[]
): string {
  const parts: string[] = [
    `${doc.width}x${doc.height}|${doc.backgroundColor}|${doc.colorSpace || 'srgb'}`,
  ];
  for (const l of layers) {
    if (!l.visible) continue;
    const objCount = l.objects?.length ?? 0;
    const maskSig = l.mask
      ? `${l.mask.surfaceId || ''}:${l.mask.surfaceVersion ?? 0}:${l.mask.enabled ? 1 : 0}:${l.mask.density}:${l.mask.feather}:${l.mask.x},${l.mask.y},${l.mask.width},${l.mask.height}`
      : '';
    parts.push(
      `${l.id}|${l.type}|${l.x},${l.y},${l.width ?? ''},${l.height ?? ''},${l.rotation ?? 0}|${l.opacity}|${l.blendMode}|${l.surfaceId || ''}:${l.surfaceVersion ?? 0}|o${objCount}|${maskSig}`
    );
  }
  return parts.join(';');
}

/**
 * Computes normalized Sobel edge strength map from an RGBA pixel buffer.
 * Evaluates max gradient across perceptual luminance AND R/G/B channels so
 * chromatic isoluminant edges (e.g. red vs green of same brightness) are detected too.
 */
export function buildMagneticEdgeMap(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): MagneticEdgeMap {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const len = w * h;
  const edgeStrength = new Float32Array(len);
  if (w < 3 || h < 3) {
    return { width: w, height: h, edgeStrength };
  }

  let maxGrad = 1e-3;
  const rawGrad = new Float32Array(len);

  const sample = (x: number, y: number, c: number): number => {
    const p = (y * w + x) * 4;
    if (c === 3) {
      // Luminance + Alpha composite weight
      const a = rgba[p + 3] / 255;
      return (0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]) * a + rgba[p + 3] * 0.35;
    }
    return rgba[p + c];
  };

  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      let bestG = 0;
      for (let c = 0; c <= 3; c++) {
        const tl = sample(x - 1, y - 1, c);
        const tc = sample(x, y - 1, c);
        const tr = sample(x + 1, y - 1, c);
        const ml = sample(x - 1, y, c);
        const mr = sample(x + 1, y, c);
        const bl = sample(x - 1, y + 1, c);
        const bc = sample(x, y + 1, c);
        const br = sample(x + 1, y + 1, c);

        const gx = -tl + tr - 2 * ml + 2 * mr - bl + br;
        const gy = -tl - 2 * tc - tr + bl + 2 * bc + br;
        const g = Math.sqrt(gx * gx + gy * gy) / 4;
        if (g > bestG) bestG = g;
      }
      // Subtle 3x3 boost for sharp alpha transparency boundaries
      const alphaCenter = rgba[(y * w + x) * 4 + 3];
      const alphaRight = rgba[(y * w + x + 1) * 4 + 3];
      const alphaDown = rgba[((y + 1) * w + x) * 4 + 3];
      const alphaEdge = Math.max(Math.abs(alphaCenter - alphaRight), Math.abs(alphaCenter - alphaDown));
      bestG = Math.max(bestG, alphaEdge);

      rawGrad[y * w + x] = bestG;
      if (bestG > maxGrad) maxGrad = bestG;
    }
  }

  // Normalize keeping gentle minimum scale so flat noise doesn't amplify into false edges
  const normDenom = Math.max(64, maxGrad);
  for (let i = 0; i < len; i++) {
    edgeStrength[i] = Math.min(1, rawGrad[i] / normDenom);
  }

  return { width: w, height: h, edgeStrength };
}

/**
 * Snaps a cursor coordinate toward the strongest contrast edge within searchRadius
 * (weighted inversely by distance so nearby edges win over far faint edges).
 */
export function snapPointToStrongestEdge(
  edgeMap: MagneticEdgeMap,
  pt: Point,
  searchRadius: number,
  contrastPct = 20
): Point {
  const { width: w, height: h, edgeStrength } = edgeMap;
  const cx = Math.max(0, Math.min(w - 1, Math.round(pt.x)));
  const cy = Math.max(0, Math.min(h - 1, Math.round(pt.y)));
  const rad = Math.max(1, Math.min(64, Math.round(searchRadius)));
  const contrastThresh = Math.max(0.02, (contrastPct / 100) * 0.35);

  let bestScore = -1;
  let bestX = cx;
  let bestY = cy;

  const x0 = Math.max(0, cx - rad);
  const x1 = Math.min(w - 1, cx + rad);
  const y0 = Math.max(0, cy - rad);
  const y1 = Math.min(h - 1, cy + rad);

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 > rad * rad) continue;
      const e = edgeStrength[y * w + x];
      if (e < contrastThresh) continue;
      const distPenalty = 1 + Math.sqrt(d2) * 0.08;
      const score = e / distPenalty;
      if (score > bestScore) {
        bestScore = score;
        bestX = x;
        bestY = y;
      }
    }
  }

  return { x: bestX, y: bestY };
}

/**
 * Computes a minimum-cost edge-hugging polyline between `start` and `end` inside a local
 * bounding ROI padded by `detectionWidth`. Works seamlessly even on 4K images because
 * the ROI is capped strictly around the active segment rather than searching all 8.3M pixels.
 */
export function computeMagneticLiveWirePath(
  edgeMap: MagneticEdgeMap,
  start: Point,
  end: Point,
  options: {
    detectionWidth?: number; // px (corridor radius, e.g. 12..80)
    contrastPct?: number; // 1..100 (sensitivity weight)
  } = {}
): Point[] {
  const w = edgeMap.width;
  const h = edgeMap.height;
  const sx = Math.max(0, Math.min(w - 1, Math.round(start.x)));
  const sy = Math.max(0, Math.min(h - 1, Math.round(start.y)));
  const tx = Math.max(0, Math.min(w - 1, Math.round(end.x)));
  const ty = Math.max(0, Math.min(h - 1, Math.round(end.y)));

  if (sx === tx && sy === ty) return [{ x: sx, y: sy }];

  const widthPx = Math.max(6, Math.min(140, Math.round(options.detectionWidth ?? 24)));
  const contrastWeight = Math.max(0.1, (options.contrastPct ?? 35) / 25);

  const rx0 = Math.max(0, Math.min(sx, tx) - widthPx);
  const ry0 = Math.max(0, Math.min(sy, ty) - widthPx);
  const rx1 = Math.min(w - 1, Math.max(sx, tx) + widthPx);
  const ry1 = Math.min(h - 1, Math.max(sy, ty) + widthPx);
  const rw = rx1 - rx0 + 1;
  const rh = ry1 - ry0 + 1;

  // Guard ROI size for super-fast interactive dragging (<2ms)
  if (rw * rh > 220_000) {
    // Subsample step along long span to keep interactivity silky smooth
    const mid: Point = {
      x: (sx + tx) * 0.5,
      y: (sy + ty) * 0.5,
    };
    const snappedMid = snapPointToStrongestEdge(edgeMap, mid, Math.min(32, widthPx), options.contrastPct);
    const p1 = computeMagneticLiveWirePath(edgeMap, { x: sx, y: sy }, snappedMid, options);
    const p2 = computeMagneticLiveWirePath(edgeMap, snappedMid, { x: tx, y: ty }, options);
    return [...p1, ...p2.slice(1)];
  }

  const total = rw * rh;
  const dist = new Float32Array(total);
  dist.fill(1e12);
  const parent = new Int32Array(total);
  parent.fill(-1);
  const closed = new Uint8Array(total);

  // Min-heap of [priority, localIdx]
  const heapScore: number[] = [];
  const heapIdx: number[] = [];
  const pushHeap = (score: number, idx: number) => {
    let i = heapScore.length;
    heapScore.push(score);
    heapIdx.push(idx);
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heapScore[p] <= score) break;
      heapScore[i] = heapScore[p];
      heapIdx[i] = heapIdx[p];
      i = p;
    }
    heapScore[i] = score;
    heapIdx[i] = idx;
  };
  const popHeap = (): number => {
    const top = heapIdx[0];
    const lastS = heapScore.pop()!;
    const lastI = heapIdx.pop()!;
    if (heapScore.length > 0) {
      let i = 0;
      const len = heapScore.length;
      while (true) {
        let best = i;
        const l = i * 2 + 1;
        const r = i * 2 + 2;
        if (l < len && heapScore[l] < lastS) best = l;
        if (r < len && heapScore[r] < (best === i ? lastS : heapScore[best])) best = r;
        if (best === i) break;
        heapScore[i] = heapScore[best];
        heapIdx[i] = heapIdx[best];
        i = best;
      }
      heapScore[i] = lastS;
      heapIdx[i] = lastI;
    }
    return top;
  };

  const startLocal = (sy - ry0) * rw + (sx - rx0);
  const targetLocal = (ty - ry0) * rw + (tx - rx0);
  dist[startLocal] = 0;
  pushHeap(0, startLocal);

  const dirs = [
    [-1, 0, 1],
    [1, 0, 1],
    [0, -1, 1],
    [0, 1, 1],
    [-1, -1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [1, 1, Math.SQRT2],
  ];

  const minStepCost = 0.04; // Minimum cost floor for A* admissibility

  while (heapScore.length > 0) {
    const cur = popHeap();
    if (cur === targetLocal) break;
    if (closed[cur]) continue;
    closed[cur] = 1;

    const ly = Math.floor(cur / rw);
    const lx = cur - ly * rw;
    const baseDist = dist[cur];

    for (let d = 0; d < 8; d++) {
      const nx = lx + dirs[d][0];
      const ny = ly + dirs[d][1];
      if (nx < 0 || ny < 0 || nx >= rw || ny >= rh) continue;
      const nIdx = ny * rw + nx;
      if (closed[nIdx]) continue;

      const docX = rx0 + nx;
      const docY = ry0 + ny;
      const e = edgeMap.edgeStrength[docY * w + docX];
      // Strong contrast edge -> low traversal cost (~0.04); flat region -> high cost (~1.0 + contrastWeight)
      const edgePenalty = Math.max(0, 1 - Math.min(1, e * contrastWeight));
      const stepCost = dirs[d][2] * (minStepCost + edgePenalty * 1.45);
      const nextG = baseDist + stepCost;

      if (nextG < dist[nIdx]) {
        dist[nIdx] = nextG;
        parent[nIdx] = cur;
        const hx = tx - docX;
        const hy = ty - docY;
        const hCost = Math.sqrt(hx * hx + hy * hy) * minStepCost;
        pushHeap(nextG + hCost, nIdx);
      }
    }
  }

  // Reconstruct snapped path from target -> start
  const rev: Point[] = [];
  let trace = targetLocal;
  let guard = 0;
  while (trace !== -1 && guard < total + 4) {
    const ly = Math.floor(trace / rw);
    const lx = trace - ly * rw;
    rev.push({ x: rx0 + lx, y: ry0 + ly });
    if (trace === startLocal) break;
    trace = parent[trace];
    guard++;
  }

  if (rev.length === 0 || rev[rev.length - 1].x !== sx || rev[rev.length - 1].y !== sy) {
    return [{ x: sx, y: sy }, { x: tx, y: ty }];
  }

  rev.reverse();
  // Thin out tightly adjacent points along straight runs while preserving curve fidelity
  const out: Point[] = [rev[0]];
  for (let i = 1; i < rev.length - 1; i++) {
    const prev = out[out.length - 1];
    const cur = rev[i];
    const next = rev[i + 1];
    const cross = (cur.x - prev.x) * (next.y - cur.y) - (cur.y - prev.y) * (next.x - cur.x);
    if (Math.abs(cross) > 0.01 || Math.hypot(cur.x - prev.x, cur.y - prev.y) >= 3) {
      out.push(cur);
    }
  }
  if (rev.length > 1) out.push(rev[rev.length - 1]);
  return out;
}

/**
 * Picks auto-anchor spacing based on Magnetic Lasso "Frecuencia" (0..100).
 * Higher frequency -> denser auto-anchors along snapped path.
 */
export function computeAutoAnchorIntervalPx(frequencyPct: number): number {
  const f = Math.max(0, Math.min(100, frequencyPct));
  if (f <= 0) return Infinity; // manual anchors only
  // 100% -> 10px, 50% -> 28px, 10% -> 72px
  return Math.max(8, Math.round(80 - (f / 100) * 70));
}
