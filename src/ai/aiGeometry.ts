/**
 * Pure geometry, tensor conversion, mask dilation, and high-resolution crop/blend helpers
 * for local browser AI (YOLOS detection, SlimSAM segmentation, and LaMa 512x512 inpainting).
 */

export interface BoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DetectedObjectBox {
  id: string;
  label: string;
  rawLabel: string;
  score: number;
  box: BoxRect;
}

const COCO_ES_LABELS: Record<string, string> = {
  person: 'Persona',
  bicycle: 'Bicicleta',
  car: 'Auto',
  motorcycle: 'Moto',
  airplane: 'Avión',
  bus: 'Autobús',
  train: 'Tren',
  truck: 'Camión',
  boat: 'Barco',
  'traffic light': 'Semáforo',
  'fire hydrant': 'Hidrante',
  'stop sign': 'Señal de alto',
  bench: 'Banca',
  bird: 'Ave',
  cat: 'Gato',
  dog: 'Perro',
  horse: 'Caballo',
  sheep: 'Oveja',
  cow: 'Vaca',
  elephant: 'Elefante',
  bear: 'Oso',
  zebra: 'Cebra',
  giraffe: 'Jirafa',
  backpack: 'Mochila',
  umbrella: 'Paraguas',
  handbag: 'Bolso',
  tie: 'Corbata',
  suitcase: 'Maleta',
  frisbee: 'Frisbee',
  skis: 'Esquís',
  snowboard: 'Snowboard',
  'sports ball': 'Pelota',
  kite: 'Cometa',
  'baseball bat': 'Bate de béisbol',
  'baseball glove': 'Guante de béisbol',
  skateboard: 'Patineta',
  surfboard: 'Tabla de surf',
  'tennis racket': 'Raqueta',
  bottle: 'Botella',
  'wine glass': 'Copa',
  cup: 'Taza',
  fork: 'Tenedor',
  knife: 'Cuchillo',
  spoon: 'Cuchara',
  bowl: 'Tazón',
  banana: 'Plátano',
  apple: 'Manzana',
  sandwich: 'Sándwich',
  orange: 'Naranja',
  broccoli: 'Brócoli',
  carrot: 'Zanahoria',
  'hot dog': 'Hot dog',
  pizza: 'Pizza',
  donut: 'Dona',
  cake: 'Pastel',
  chair: 'Silla',
  couch: 'Sofá',
  'potted plant': 'Planta',
  bed: 'Cama',
  'dining table': 'Mesa',
  toilet: 'Inodoro',
  tv: 'Televisor',
  laptop: 'Portátil',
  mouse: 'Ratón',
  remote: 'Control',
  keyboard: 'Teclado',
  'cell phone': 'Celular',
  microwave: 'Microondas',
  oven: 'Horno',
  toaster: 'Tostadora',
  sink: 'Lavabo',
  refrigerator: 'Refrigerador',
  book: 'Libro',
  clock: 'Reloj',
  vase: 'Jarrón',
  scissors: 'Tijeras',
  'teddy bear': 'Peluche',
  'hair drier': 'Secador',
  toothbrush: 'Cepillo dental',
};

export function translateCocoLabel(label: string): string {
  const clean = label.trim().toLowerCase();
  if (COCO_ES_LABELS[clean]) return COCO_ES_LABELS[clean];
  return clean ? clean.charAt(0).toUpperCase() + clean.slice(1) : 'Objeto';
}

/**
 * Computes a padded square context crop around the selection bounds for LaMa 512x512 inference.
 * Ensures generous surrounding pixels so Fourier convolutions reconstruct coherent textures,
 * while keeping high resolution around small/medium objects in large documents.
 */
export function computeLaMaContextCrop(
  maskBounds: BoxRect,
  docWidth: number,
  docHeight: number,
  paddingFactor = 1.9,
  minCropSize = 256
): BoxRect {
  const safeDocW = Math.max(1, Math.round(docWidth));
  const safeDocH = Math.max(1, Math.round(docHeight));

  const maxSide = Math.max(1, Math.round(Math.max(maskBounds.width, maskBounds.height) * paddingFactor));
  const targetSide = Math.max(Math.min(minCropSize, Math.max(safeDocW, safeDocH)), maxSide);

  const cropW = Math.min(safeDocW, targetSide);
  const cropH = Math.min(safeDocH, targetSide);

  const cx = maskBounds.x + maskBounds.width * 0.5;
  const cy = maskBounds.y + maskBounds.height * 0.5;

  let x = Math.round(cx - cropW * 0.5);
  let y = Math.round(cy - cropH * 0.5);

  x = Math.max(0, Math.min(safeDocW - cropW, x));
  y = Math.max(0, Math.min(safeDocH - cropH, y));

  return { x, y, width: cropW, height: cropH };
}

/**
 * Dilates a single-channel 0..255 mask buffer by `radiusPx` (circular kernel) to eliminate edge halos
 * around removed objects before running LaMa inpainting.
 */
export function dilateMaskAlpha(
  maskAlpha: Uint8ClampedArray,
  width: number,
  height: number,
  radiusPx: number
): Uint8ClampedArray {
  const r = Math.max(0, Math.round(radiusPx));
  if (r === 0) return new Uint8ClampedArray(maskAlpha);

  const out = new Uint8ClampedArray(width * height);
  const rSq = r * r;
  const offsets: Array<[number, number]> = [];
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy <= rSq) {
        offsets.push([dx, dy]);
      }
    }
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let maxVal = 0;
      for (let k = 0; k < offsets.length; k++) {
        const nx = x + offsets[k][0];
        const ny = y + offsets[k][1];
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const v = maskAlpha[ny * width + nx];
        if (v > maxVal) {
          maxVal = v;
          if (maxVal === 255) break;
        }
      }
      out[y * width + x] = maxVal;
    }
  }
  return out;
}

/**
 * Converts RGBA buffer (width x height x 4) into NCHW Float32Array [1, 3, height, width] normalized to [0, 1].
 */
export function rgbaToLaMaImageTensor(
  rgba: Uint8ClampedArray,
  width: number,
  height: number
): Float32Array {
  const planeSize = width * height;
  const out = new Float32Array(3 * planeSize);
  const inv255 = 1 / 255;

  for (let i = 0; i < planeSize; i++) {
    const p = i * 4;
    out[i] = rgba[p] * inv255;
    out[planeSize + i] = rgba[p + 1] * inv255;
    out[planeSize * 2 + i] = rgba[p + 2] * inv255;
  }
  return out;
}

/**
 * Converts single-channel alpha mask (0..255) into binary NCHW Float32Array [1, 1, height, width] (0.0 or 1.0).
 */
export function maskToLaMaMaskTensor(
  maskAlpha: Uint8ClampedArray,
  width: number,
  height: number,
  threshold = 64
): Float32Array {
  const planeSize = width * height;
  const out = new Float32Array(planeSize);
  for (let i = 0; i < planeSize; i++) {
    out[i] = maskAlpha[i] >= threshold ? 1.0 : 0.0;
  }
  return out;
}

/**
 * Converts LaMa NCHW output tensor [1, 3, height, width] back into opaque RGBA Uint8ClampedArray.
 * Supports Carve/LaMa-ONNX & othytenk/lama-int4-int8 [0..255] output as well as [0..1] variants.
 */
export function lamaOutputToRgba(
  outputData: Float32Array,
  width: number,
  height: number
): Uint8ClampedArray {
  const planeSize = width * height;
  const out = new Uint8ClampedArray(planeSize * 4);

  // Inspect a quick stride sample to detect normalized [0..1] vs [0..255] outputs safely
  let sampleMax = 0;
  const step = Math.max(1, Math.floor(outputData.length / 2048));
  for (let i = 0; i < outputData.length; i += step) {
    if (outputData[i] > sampleMax) sampleMax = outputData[i];
  }
  const scale = sampleMax <= 2.0 ? 255 : 1;

  for (let i = 0; i < planeSize; i++) {
    const r = Math.max(0, Math.min(255, Math.round(outputData[i] * scale)));
    const g = Math.max(0, Math.min(255, Math.round(outputData[planeSize + i] * scale)));
    const b = Math.max(0, Math.min(255, Math.round(outputData[planeSize * 2 + i] * scale)));
    const p = i * 4;
    out[p] = r;
    out[p + 1] = g;
    out[p + 2] = b;
    out[p + 3] = 255;
  }
  return out;
}

/**
 * Feather-blends the inpainted crop RGBA into the original crop RGBA strictly using `blendAlpha` (0..255),
 * leaving unmasked pixels (blendAlpha === 0) bit-for-bit unchanged.
 */
export function blendInpaintedCropIntoRgba(
  origCropRgba: Uint8ClampedArray,
  inpaintedCropRgba: Uint8ClampedArray,
  blendAlpha: Uint8ClampedArray,
  width: number,
  height: number
): Uint8ClampedArray {
  const count = width * height;
  const out = new Uint8ClampedArray(origCropRgba);

  for (let i = 0; i < count; i++) {
    const a = blendAlpha[i];
    if (a <= 0) continue;
    const p = i * 4;
    if (a >= 255) {
      out[p] = inpaintedCropRgba[p];
      out[p + 1] = inpaintedCropRgba[p + 1];
      out[p + 2] = inpaintedCropRgba[p + 2];
      out[p + 3] = 255;
    } else {
      const t = a / 255;
      const inv = 1 - t;
      out[p] = Math.round(origCropRgba[p] * inv + inpaintedCropRgba[p] * t);
      out[p + 1] = Math.round(origCropRgba[p + 1] * inv + inpaintedCropRgba[p + 1] * t);
      out[p + 2] = Math.round(origCropRgba[p + 2] * inv + inpaintedCropRgba[p + 2] * t);
      out[p + 3] = Math.max(origCropRgba[p + 3], Math.round(255 * t));
    }
  }
  return out;
}

export interface RawDetectionOutput {
  label: string;
  score: number;
  box: { xmin: number; ymin: number; xmax: number; ymax: number };
}

/**
 * Normalizes raw Transformers.js object-detection predictions into clamped document-space boxes.
 */
export function normalizeDetectedObjects(
  detections: RawDetectionOutput[],
  docWidth: number,
  docHeight: number,
  minScore = 0.45
): DetectedObjectBox[] {
  const results: DetectedObjectBox[] = [];
  for (let i = 0; i < detections.length; i++) {
    const d = detections[i];
    if (!d || typeof d.score !== 'number' || d.score < minScore || !d.box) continue;

    // Handle either pixel coordinates or [0..1] normalized coordinates safely
    const isNormalized =
      d.box.xmax <= 1.05 && d.box.ymax <= 1.05 && d.box.xmin >= 0 && d.box.ymin >= 0 && docWidth > 2 && docHeight > 2;
    const sx = isNormalized ? docWidth : 1;
    const sy = isNormalized ? docHeight : 1;

    const x0 = Math.max(0, Math.min(docWidth - 1, Math.round(d.box.xmin * sx)));
    const y0 = Math.max(0, Math.min(docHeight - 1, Math.round(d.box.ymin * sy)));
    const x1 = Math.max(x0 + 1, Math.min(docWidth, Math.round(d.box.xmax * sx)));
    const y1 = Math.max(y0 + 1, Math.min(docHeight, Math.round(d.box.ymax * sy)));
    const w = x1 - x0;
    const h = y1 - y0;
    if (w < 4 || h < 4) continue;

    results.push({
      id: `det_${i}_${x0}_${y0}`,
      label: translateCocoLabel(d.label),
      rawLabel: d.label,
      score: Math.round(d.score * 100) / 100,
      box: { x: x0, y: y0, width: w, height: h },
    });
  }

  return results.sort((a, b) => b.score - a.score);
}

export interface SamPromptPoint {
  x: number;
  y: number;
  label: 1 | 0;
}

export interface SamBoxPromptAnalysis {
  points: SamPromptPoint[];
  clampedBox: BoxRect;
  bgColor: [number, number, number, number];
  hasContrast: boolean;
  maxContrast: number;
}

function medianNumber(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) * 0.5)
    : sorted[mid];
}

function rgbaColorDist(
  rgba: Uint8ClampedArray,
  idx: number,
  ref: [number, number, number, number]
): number {
  const dr = Math.abs(rgba[idx] - ref[0]);
  const dg = Math.abs(rgba[idx + 1] - ref[1]);
  const db = Math.abs(rgba[idx + 2] - ref[2]);
  const da = Math.abs(rgba[idx + 3] - ref[3]);
  return dr + dg + db + da;
}

/**
 * Converts a user-dragged zone box into optimal foreground (`label: 1`) and background (`label: 0`)
 * point prompts for SlimSAM-77-uniform ONNX (whose decoder expects `input_points` + `input_labels`).
 */
export function buildSamPromptsFromBox(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  box: BoxRect
): SamBoxPromptAnalysis {
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(box.x)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(box.y)));
  const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil(box.x + box.width)));
  const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil(box.y + box.height)));
  const bw = x1 - x0;
  const bh = y1 - y0;
  const clampedBox: BoxRect = { x: x0, y: y0, width: bw, height: bh };

  // 1. Sample perimeter pixels along all 4 edges of the box to estimate surrounding background color
  const rs: number[] = [];
  const gs: number[] = [];
  const bs: number[] = [];
  const as: number[] = [];
  const stepX = Math.max(1, Math.floor(bw / 16));
  const stepY = Math.max(1, Math.floor(bh / 16));
  const pushSample = (sx: number, sy: number) => {
    const p = (sy * width + sx) * 4;
    rs.push(rgba[p]);
    gs.push(rgba[p + 1]);
    bs.push(rgba[p + 2]);
    as.push(rgba[p + 3]);
  };
  for (let x = x0; x < x1; x += stepX) {
    pushSample(x, y0);
    if (y1 - 1 > y0) pushSample(x, y1 - 1);
  }
  for (let y = y0; y < y1; y += stepY) {
    pushSample(x0, y);
    if (x1 - 1 > x0) pushSample(x1 - 1, y);
  }
  const bgColor: [number, number, number, number] = [
    medianNumber(rs),
    medianNumber(gs),
    medianNumber(bs),
    medianNumber(as),
  ];

  // 2. Scan interior grid to locate the highest-contrast foreground core(s) inside the dragged zone
  const nx = Math.min(48, Math.max(6, bw));
  const ny = Math.min(48, Math.max(6, bh));
  let bestScore = -1;
  let maxContrast = 0;
  let bestX = Math.round(x0 + bw * 0.5);
  let bestY = Math.round(y0 + bh * 0.5);

  interface GridCell {
    x: number;
    y: number;
    dist: number;
    score: number;
    edgeMargin: number;
  }
  const cells: GridCell[] = [];

  for (let gy = 0; gy < ny; gy++) {
    const uy = (gy + 0.5) / ny;
    const py = Math.min(y1 - 1, Math.max(y0, Math.round(y0 + uy * bh)));
    for (let gx = 0; gx < nx; gx++) {
      const ux = (gx + 0.5) / nx;
      const px = Math.min(x1 - 1, Math.max(x0, Math.round(x0 + ux * bw)));
      const dist = rgbaColorDist(rgba, (py * width + px) * 4, bgColor);
      const edgeMargin = Math.min(ux, 1 - ux, uy, 1 - uy);
      const interiorWeight = 0.25 + 1.5 * Math.min(0.5, edgeMargin);
      const score = dist * interiorWeight;
      if (dist > maxContrast) maxContrast = dist;
      if (score > bestScore) {
        bestScore = score;
        bestX = px;
        bestY = py;
      }
      cells.push({ x: px, y: py, dist, score, edgeMargin });
    }
  }

  const hasContrast = maxContrast >= 24;
  const points: SamPromptPoint[] = [{ x: bestX, y: bestY, label: 1 }];

  if (!hasContrast) {
    return { points, clampedBox, bgColor, hasContrast: false, maxContrast };
  }

  // Optional 2nd foreground anchor for elongated / multi-part figures inside the box
  const minSep = Math.max(10, Math.round(Math.min(bw, bh) * 0.28));
  let secondCell: GridCell | null = null;
  for (const c of cells) {
    if (c.edgeMargin < 0.1 || c.dist < maxContrast * 0.55) continue;
    if (Math.hypot(c.x - bestX, c.y - bestY) < minSep) continue;
    if (!secondCell || c.score > secondCell.score) {
      secondCell = c;
    }
  }
  if (secondCell) {
    points.push({ x: secondCell.x, y: secondCell.y, label: 1 });
  }

  // 3. Add negative background constraints along perimeter anchors that actually match bgColor
  const fgIdx = (bestY * width + bestX) * 4;
  const fgColor: [number, number, number, number] = [
    rgba[fgIdx],
    rgba[fgIdx + 1],
    rgba[fgIdx + 2],
    rgba[fgIdx + 3],
  ];
  const perimeterAnchors: Array<[number, number]> = [
    [x0, y0],
    [x1 - 1, y0],
    [x0, y1 - 1],
    [x1 - 1, y1 - 1],
    [Math.round((x0 + x1 - 1) * 0.5), y0],
    [Math.round((x0 + x1 - 1) * 0.5), y1 - 1],
    [x0, Math.round((y0 + y1 - 1) * 0.5)],
    [x1 - 1, Math.round((y0 + y1 - 1) * 0.5)],
  ];

  const bgCandidates: Array<{ x: number; y: number; distToBg: number }> = [];
  const seen = new Set<string>();
  for (const [ax, ay] of perimeterAnchors) {
    const k = `${ax},${ay}`;
    if (seen.has(k)) continue;
    seen.add(k);
    if (Math.hypot(ax - bestX, ay - bestY) < 4) continue;
    const p = (ay * width + ax) * 4;
    const distToBg = rgbaColorDist(rgba, p, bgColor);
    const distToFg = rgbaColorDist(rgba, p, fgColor);
    if (distToBg < distToFg && distToBg <= Math.max(40, maxContrast * 0.38)) {
      bgCandidates.push({ x: ax, y: ay, distToBg });
    }
  }
  bgCandidates.sort((a, b) => a.distToBg - b.distToBg);
  for (let i = 0; i < Math.min(4, bgCandidates.length); i++) {
    points.push({ x: bgCandidates[i].x, y: bgCandidates[i].y, label: 0 });
  }

  return { points, clampedBox, bgColor, hasContrast, maxContrast };
}

/**
 * Selects the best mask out of SlimSAM's multi-mask predictions (`[1, numMasks, H, W]`),
 * avoiding whole-canvas background floods and prioritizing masks aligned with the prompted zone/point.
 */
export function selectBestSamCandidateMask(
  iouScores: ArrayLike<number> | undefined,
  maskData: ArrayLike<number | boolean>,
  numMasks: number,
  width: number,
  height: number,
  prompt: { points?: SamPromptPoint[]; box?: BoxRect }
): { bestIdx: number; bestScore: number } {
  const safeNum = Math.max(1, numMasks);
  const planeLen = width * height;
  const canvasArea = Math.max(1, planeLen);

  let bx0 = 0;
  let by0 = 0;
  let bx1 = width;
  let by1 = height;
  if (prompt.box) {
    const pad = Math.max(4, Math.round(Math.min(prompt.box.width, prompt.box.height) * 0.08));
    bx0 = Math.max(0, Math.floor(prompt.box.x) - pad);
    by0 = Math.max(0, Math.floor(prompt.box.y) - pad);
    bx1 = Math.min(width, Math.ceil(prompt.box.x + prompt.box.width) + pad);
    by1 = Math.min(height, Math.ceil(prompt.box.y + prompt.box.height) + pad);
  }
  const boxArea = Math.max(1, (bx1 - bx0) * (by1 - by0));

  const fgPts = (prompt.points || []).filter(p => p.label === 1);
  const bgPts = (prompt.points || []).filter(p => p.label === 0);

  let bestIdx = 0;
  let bestScore = -Infinity;
  let bestRawIou = 0;

  for (let k = 0; k < safeNum; k++) {
    const rawIou = iouScores && k < iouScores.length ? Number(iouScores[k]) : 0.5;
    const offset = k * planeLen;
    let totalOn = 0;
    let insideBoxOn = 0;

    for (let y = 0; y < height; y++) {
      const rowOff = offset + y * width;
      const inY = y >= by0 && y < by1;
      for (let x = 0; x < width; x++) {
        if (maskData[rowOff + x]) {
          totalOn++;
          if (inY && x >= bx0 && x < bx1) insideBoxOn++;
        }
      }
    }

    if (totalOn < 4) {
      if (bestScore === -Infinity) {
        bestIdx = k;
        bestRawIou = rawIou;
      }
      continue;
    }

    let rank = rawIou;
    let fgHits = 0;
    for (const p of fgPts) {
      const px = Math.max(0, Math.min(width - 1, Math.round(p.x)));
      const py = Math.max(0, Math.min(height - 1, Math.round(p.y)));
      if (maskData[offset + py * width + px]) fgHits++;
    }
    let bgHits = 0;
    for (const p of bgPts) {
      const px = Math.max(0, Math.min(width - 1, Math.round(p.x)));
      const py = Math.max(0, Math.min(height - 1, Math.round(p.y)));
      if (maskData[offset + py * width + px]) bgHits++;
    }

    if (fgPts.length > 0) {
      rank += (fgHits / fgPts.length) * 0.4;
    }
    if (bgPts.length > 0) {
      rank -= (bgHits / bgPts.length) * 0.75;
    }

    if (prompt.box) {
      const insideRatio = insideBoxOn / totalOn;
      rank += insideRatio * 0.55;
      if (totalOn > canvasArea * 0.72 && boxArea < canvasArea * 0.55) {
        rank -= 1.25;
      }
    } else if (totalOn > canvasArea * 0.78) {
      rank -= 1.0;
    }

    if (rank > bestScore) {
      bestScore = rank;
      bestIdx = k;
      bestRawIou = rawIou;
    }
  }

  return { bestIdx, bestScore: bestRawIou };
}

/**
 * Flood-fills background inward from perimeter pixels of `region` matching `bgColor`,
 * returning a crisp silhouette alpha mask of all enclosed/contrasting foreground pixels.
 */
export function extractContrastSilhouetteInBox(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  region: BoxRect,
  bgColor: [number, number, number, number],
  tolerance = 36
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height);
  const x0 = Math.max(0, Math.min(width - 1, Math.floor(region.x)));
  const y0 = Math.max(0, Math.min(height - 1, Math.floor(region.y)));
  const x1 = Math.max(x0 + 1, Math.min(width, Math.ceil(region.x + region.width)));
  const y1 = Math.max(y0 + 1, Math.min(height, Math.ceil(region.y + region.height)));
  const rw = x1 - x0;
  const rh = y1 - y0;
  const visitedBg = new Uint8Array(rw * rh);
  const queue = new Int32Array(rw * rh);
  let head = 0;
  let tail = 0;

  const isBg = (gx: number, gy: number) => {
    const p = (gy * width + gx) * 4;
    return rgbaColorDist(rgba, p, bgColor) <= tolerance;
  };

  const tryPush = (lx: number, ly: number) => {
    const li = ly * rw + lx;
    if (visitedBg[li]) return;
    if (!isBg(x0 + lx, y0 + ly)) return;
    visitedBg[li] = 1;
    queue[tail++] = li;
  };

  for (let lx = 0; lx < rw; lx++) {
    tryPush(lx, 0);
    if (rh > 1) tryPush(lx, rh - 1);
  }
  for (let ly = 0; ly < rh; ly++) {
    tryPush(0, ly);
    if (rw > 1) tryPush(rw - 1, ly);
  }

  while (head < tail) {
    const cur = queue[head++];
    const lx = cur % rw;
    const ly = (cur - lx) / rw;
    if (lx > 0) tryPush(lx - 1, ly);
    if (lx + 1 < rw) tryPush(lx + 1, ly);
    if (ly > 0) tryPush(lx, ly - 1);
    if (ly + 1 < rh) tryPush(lx, ly + 1);
  }

  for (let ly = 0; ly < rh; ly++) {
    for (let lx = 0; lx < rw; lx++) {
      if (!visitedBg[ly * rw + lx]) {
        out[(y0 + ly) * width + (x0 + lx)] = 255;
      }
    }
  }
  return out;
}

/**
 * Refines a raw SlimSAM mask:
 * - When `box` is provided, clamps stray noise outside a tight margin around `box`, verifies the mask
 *   didn't invert onto background or come back empty, and falls back to exact contrast silhouette if needed.
 */
export function refineSamMaskForPrompt(
  rawAlphaMask: Uint8ClampedArray,
  width: number,
  height: number,
  rgba: Uint8ClampedArray,
  prompt: { points?: SamPromptPoint[]; box?: BoxRect }
): Uint8ClampedArray {
  if (!prompt.box) {
    // Point-click fallback if SAM returned empty or flooded >82% of entire canvas
    let onCount = 0;
    for (let i = 0; i < rawAlphaMask.length; i++) {
      if (rawAlphaMask[i] >= 128) onCount++;
    }
    if (onCount >= 4 && onCount <= width * height * 0.82) {
      return rawAlphaMask;
    }
    const fgPt = prompt.points?.find(p => p.label === 1);
    if (!fgPt) return rawAlphaMask;

    // Local connected-component region grow around clicked point
    const sx = Math.max(0, Math.min(width - 1, Math.round(fgPt.x)));
    const sy = Math.max(0, Math.min(height - 1, Math.round(fgPt.y)));
    const sp = (sy * width + sx) * 4;
    const seed: [number, number, number, number] = [
      rgba[sp],
      rgba[sp + 1],
      rgba[sp + 2],
      rgba[sp + 3],
    ];
    const out = new Uint8ClampedArray(width * height);
    const visited = new Uint8Array(width * height);
    const queue = new Int32Array(width * height);
    let head = 0;
    let tail = 0;
    const startIdx = sy * width + sx;
    visited[startIdx] = 1;
    out[startIdx] = 255;
    queue[tail++] = startIdx;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % width;
      const cy = (cur - cx) / width;
      const neighbors = [
        cx > 0 ? cur - 1 : -1,
        cx + 1 < width ? cur + 1 : -1,
        cy > 0 ? cur - width : -1,
        cy + 1 < height ? cur + width : -1,
      ];
      for (const ni of neighbors) {
        if (ni < 0 || visited[ni]) continue;
        visited[ni] = 1;
        if (rgbaColorDist(rgba, ni * 4, seed) <= 44) {
          out[ni] = 255;
          queue[tail++] = ni;
        }
      }
    }
    return tail <= width * height * 0.82 ? out : rawAlphaMask;
  }

  const analysis = buildSamPromptsFromBox(rgba, width, height, prompt.box);
  const { clampedBox, bgColor, hasContrast, maxContrast, points } = analysis;
  const pad = Math.max(6, Math.round(Math.min(clampedBox.width, clampedBox.height) * 0.08));
  const rx0 = Math.max(0, clampedBox.x - pad);
  const ry0 = Math.max(0, clampedBox.y - pad);
  const rx1 = Math.min(width, clampedBox.x + clampedBox.width + pad);
  const ry1 = Math.min(height, clampedBox.y + clampedBox.height + pad);
  const regArea = Math.max(1, (rx1 - rx0) * (ry1 - ry0));

  const clipped = new Uint8ClampedArray(width * height);
  let onInRegion = 0;
  for (let y = ry0; y < ry1; y++) {
    for (let x = rx0; x < rx1; x++) {
      const idx = y * width + x;
      if (rawAlphaMask[idx] >= 128) {
        clipped[idx] = 255;
        onInRegion++;
      }
    }
  }

  const fgPts = (prompt.points?.filter(p => p.label === 1) ?? points.filter(p => p.label === 1));
  const bgPts = (prompt.points?.filter(p => p.label === 0) ?? points.filter(p => p.label === 0));

  const fgCovered = fgPts.some(p => {
    const px = Math.max(0, Math.min(width - 1, Math.round(p.x)));
    const py = Math.max(0, Math.min(height - 1, Math.round(p.y)));
    return clipped[py * width + px] >= 128;
  });
  let bgCovered = 0;
  for (const p of bgPts) {
    const px = Math.max(0, Math.min(width - 1, Math.round(p.x)));
    const py = Math.max(0, Math.min(height - 1, Math.round(p.y)));
    if (clipped[py * width + px] >= 128) bgCovered++;
  }

  const maskInvertedOrFlooded =
    hasContrast &&
    ((bgPts.length >= 2 && bgCovered >= Math.ceil(bgPts.length * 0.75) && !fgCovered) ||
      (bgPts.length >= 2 && onInRegion > regArea * 0.88));

  const maskEmpty = onInRegion < 6 || (hasContrast && !fgCovered && onInRegion < 24);

  if (maskEmpty || maskInvertedOrFlooded) {
    if (hasContrast) {
      const tol = Math.max(24, Math.min(64, Math.round(maxContrast * 0.22)));
      const sil = extractContrastSilhouetteInBox(rgba, width, height, clampedBox, bgColor, tol);
      let silCount = 0;
      for (let i = 0; i < sil.length; i++) if (sil[i] >= 128) silCount++;
      if (silCount >= 6) return sil;
    }
  }

  return clipped;
}

export function formatFriendlyAiError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err || '');
  const lower = msg.toLowerCase();
  if (lower.includes('network') || lower.includes('failed to fetch') || lower.includes('404')) {
    return 'No se pudo descargar el modelo de IA local. Verifica tu conexión a internet e inténtalo de nuevo.';
  }
  if (lower.includes('wasm') || lower.includes('webgpu') || lower.includes('memory')) {
    return 'Error al inicializar el motor ONNX/WASM local en tu navegador.';
  }
  if (lower.includes('abort')) {
    return 'Operación de IA cancelada.';
  }
  return msg
    ? `Error al procesar con IA local: ${msg}`
    : 'Error inesperado al ejecutar la herramienta de IA.';
}

