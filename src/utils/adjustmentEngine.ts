import { applyCubePixel, lookupCube } from './colorManagement/lookupCube';
import {
  AdjustmentLayerData,
  BrightnessContrastData,
  CurveControlPoint,
  GradientStop,
  LevelsData,
  PosterizeData,
} from '../types/adjustments';

const finiteOr = (v: unknown, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? v : fallback;

const clampByte = (v: number): number => Math.max(0, Math.min(255, Math.round(v)));

/**
 * Generates a 256-entry lookup table using Fritsch–Carlson monotonic cubic Hermite interpolation.
 * Guarantees exact identity (lut[i] === i) for linear diagonal points [(0,0), (255,255)]
 * and C1 smooth interpolation without overshoot for multi-point curves.
 */
export function buildCurveLut(points: CurveControlPoint[]): Uint8Array {
  const lut = new Uint8Array(256);
  if (!points || points.length === 0) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }

  const sanitized = points
    .filter(p => p && Number.isFinite(p.x) && Number.isFinite(p.y))
    .map(p => ({
      x: Math.max(0, Math.min(255, p.x)),
      y: Math.max(0, Math.min(255, p.y)),
    }))
    .sort((a, b) => a.x - b.x);

  if (sanitized.length === 0) {
    for (let i = 0; i < 256; i++) lut[i] = i;
    return lut;
  }

  // Deduplicate coinciding X coordinates (keeping last in sorted order) so h > 0
  const pts: CurveControlPoint[] = [];
  for (const pt of sanitized) {
    const prev = pts[pts.length - 1];
    if (prev && Math.abs(pt.x - prev.x) < 1e-4) {
      pts[pts.length - 1] = pt;
    } else {
      pts.push(pt);
    }
  }

  if (pts[0].x > 0) {
    pts.unshift({ x: 0, y: pts[0].y });
  }
  if (pts[pts.length - 1].x < 255) {
    pts.push({ x: 255, y: pts[pts.length - 1].y });
  }

  const n = pts.length;
  if (n === 1) {
    lut.fill(clampByte(pts[0].y));
    return lut;
  }

  if (n === 2) {
    const p0 = pts[0];
    const p1 = pts[1];
    const dx = p1.x - p0.x;
    for (let i = 0; i < 256; i++) {
      const t = dx > 0 ? (i - p0.x) / dx : 0;
      lut[i] = clampByte(p0.y + (p1.y - p0.y) * t);
    }
    return lut;
  }

  const evaluate = monotoneCurve(pts);
  for (let i = 0; i < lut.length; i++) lut[i] = clampByte(evaluate(i));
  return lut;
}

// Input points are sorted and strictly increasing. Keep float precision for HDR profiles.
export function monotoneCurve(pts: CurveControlPoint[]) {
  const n = pts.length;
  if (n < 2) throw new Error('La curva requiere al menos dos puntos.');
  if (n === 2) {
    const [a, b] = pts;
    return (x: number) => a.y + (x - a.x) * (b.y - a.y) / (b.x - a.x);
  }
  // Fritsch–Carlson monotonic cubic Hermite (PCHIP) tangents
  const h = new Float64Array(n - 1);
  const delta = new Float64Array(n - 1);
  for (let k = 0; k < n - 1; k++) {
    h[k] = pts[k + 1].x - pts[k].x;
    delta[k] = h[k] > 0 ? (pts[k + 1].y - pts[k].y) / h[k] : 0;
  }

  const m = new Float64Array(n);
  for (let k = 1; k < n - 1; k++) {
    if (delta[k - 1] * delta[k] <= 0) {
      m[k] = 0;
    } else {
      const w1 = 2 * h[k] + h[k - 1];
      const w2 = h[k] + 2 * h[k - 1];
      m[k] = (w1 + w2) / (w1 / delta[k - 1] + w2 / delta[k]);
    }
  }

  // Endpoint slopes clamped for monotonicity without overshoot
  m[0] = ((2 * h[0] + h[1]) * delta[0] - h[0] * delta[1]) / (h[0] + h[1]);
  if (m[0] * delta[0] <= 0) {
    m[0] = 0;
  } else if (Math.abs(m[0]) > 3 * Math.abs(delta[0])) {
    m[0] = 3 * delta[0];
  }

  const last = n - 1;
  m[last] =
    ((2 * h[last - 1] + h[last - 2]) * delta[last - 1] - h[last - 1] * delta[last - 2]) /
    (h[last - 1] + h[last - 2]);
  if (m[last] * delta[last - 1] <= 0) {
    m[last] = 0;
  } else if (Math.abs(m[last]) > 3 * Math.abs(delta[last - 1])) {
    m[last] = 3 * delta[last - 1];
  }

  // Extra Fritsch–Carlson magnitude check per segment
  for (let k = 0; k < n - 1; k++) {
    if (delta[k] === 0) {
      m[k] = 0;
      m[k + 1] = 0;
    } else {
      const alpha = m[k] / delta[k];
      const beta = m[k + 1] / delta[k];
      const norm2 = alpha * alpha + beta * beta;
      if (norm2 > 9) {
        const tau = 3 / Math.sqrt(norm2);
        m[k] = tau * alpha * delta[k];
        m[k + 1] = tau * beta * delta[k];
      }
    }
  }

  return (i: number) => {
    if (i >= pts[last].x) return pts[last].y + m[last] * (i - pts[last].x);
    let seg = 0, end = last;
    while (end - seg > 1) {
      const mid = (end + seg) >> 1;
      if (pts[mid].x < i) seg = mid;
      else end = mid;
    }
    const x0 = pts[seg].x;
    const width = h[seg];
    const t = Math.max(0, Math.min(1, (i - x0) / width));
    const t2 = t * t;
    const t3 = t2 * t;
    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;
    const val =
      h00 * pts[seg].y +
      h10 * width * m[seg] +
      h01 * pts[seg + 1].y +
      h11 * width * m[seg + 1];
    return val;
  };
}

// Normalized ImageMagick sigmoid, expressed with tanh. In the centered
// domain x spans [-1, 1] for contrast and [0, 1] for brightness.
// https://usage.imagemagick.org/color_mods/#sigmoidal
function toneCurve(amount: number, maxSlope: number) {
  if (amount === 0) return (x: number) => x;
  // The leading change around zero is quadratic in slope. The square root
  // keeps small slider movements useful. The limits are editor calibration.
  const slope = maxSlope * Math.sqrt(Math.abs(amount) / 100);
  const range = Math.tanh(slope);
  return amount > 0
    ? (x: number) => Math.tanh(slope * x) / range
    : (x: number) => Math.atanh(range * x) / slope;
}

export function buildBrightnessContrastCurve(data: BrightnessContrastData) {
  const b = Math.max(-100, Math.min(100, finiteOr(data.brightness, 0)));
  const c = Math.max(-100, Math.min(100, finiteOr(data.contrast, 0)));

  // Equivalent to sigmoidal-contrast 4x0% and 6x50% at full strength.
  // Compose before quantization. Negative sliders use the inverse curves.
  const brighten = toneCurve(b, 2);
  const contrast = toneCurve(c, 1.5);
  return (i: number) => 127.5 * (1 + contrast(2 * brighten(i / 255) - 1));
}

export function buildBrightnessContrastLut(data: BrightnessContrastData): Uint8Array {
  const lut = new Uint8Array(256);
  const curve = buildBrightnessContrastCurve(data);
  for (let i = 0; i < 256; i++) lut[i] = clampByte(curve(i));
  return lut;
}

// Integer weights avoid rounding an exact gray (e.g. 128) below its own threshold.
export function pixelLuma(r: number, g: number, b: number): number {
  return (299 * r + 587 * g + 114 * b) / 1000;
}

// SetLum / ClipColor with the editor's existing luma weights. Scale all
// channels together around the requested luma to keep the result in gamut.
// https://www.w3.org/TR/compositing-1/#blendingnonseparable
function writeWithLuminosity(
  data: Uint8ClampedArray, i: number, r: number, g: number, b: number, target: number
) {
  const lum = pixelLuma(r, g, b);
  const below = lum - Math.min(r, g, b);
  const above = Math.max(r, g, b) - lum;
  let scale = 1;
  if (below > target) scale = target / below;
  if (above > 255 - target) scale = Math.min(scale, (255 - target) / above);
  data[i] = Math.round(target + (r - lum) * scale);
  data[i + 1] = Math.round(target + (g - lum) * scale);
  data[i + 2] = Math.round(target + (b - lum) * scale);
}

/**
 * Builds a 256-entry lookup table for Levels.
 */
export function buildLevelsCurve(data: LevelsData) {
  const inBlack = Math.max(0, Math.min(254, finiteOr(data.inBlack, 0)));
  const inWhite = Math.max(inBlack + 1, Math.min(255, finiteOr(data.inWhite, 255)));
  const gamma = Math.max(0.1, Math.min(9.99, finiteOr(data.gamma, 1.0) || 1.0));
  const outBlack = Math.max(0, Math.min(255, finiteOr(data.outBlack, 0)));
  const outWhite = Math.max(0, Math.min(255, finiteOr(data.outWhite, 255)));

  const invGamma = 1 / gamma;
  const inRange = inWhite - inBlack;
  const outRange = outWhite - outBlack;

  return (i: number) => {
    const normalized = (Math.max(inBlack, Math.min(inWhite, i)) - inBlack) / inRange;
    return outBlack + Math.pow(normalized, invGamma) * outRange;
  };
}

export function buildLevelsLut(data: LevelsData): Uint8Array {
  const lut = new Uint8Array(256);
  const curve = buildLevelsCurve(data);
  for (let i = 0; i < 256; i++) lut[i] = clampByte(curve(i));
  return lut;
}

/**
 * Builds a 256-entry lookup table for Posterize.
 */
export function buildPosterizeLut(data: PosterizeData): Uint8Array {
  const lut = new Uint8Array(256);
  const levels = Math.max(2, Math.min(255, Math.round(finiteOr(data.levels, 4))));
  const step = 255 / (levels - 1);

  for (let i = 0; i < 256; i++) {
    const val = Math.round(Math.round(i / step) * step);
    lut[i] = clampByte(val);
  }

  return lut;
}

export interface NormalizedGradientStop {
  id: string;
  color: string;
  r: number;
  g: number;
  b: number;
  position: number; // 0..100
  opacity: number; // 0..1
}

/**
 * Normalizes, reverses (by flipping stop positions 100 - pos), and sorts gradient fill stops.
 */
export function gradientMapLut(data: Extract<AdjustmentLayerData, { type: 'gradient-map' }>) {
  const stops = normalizeGradientStops(data.stops, data.reverse);
  const channels = [new Uint8Array(256), new Uint8Array(256), new Uint8Array(256)] as const;
  let j = 0;
  for (let i = 0; i < 256; i++) {
    const t = i * 100 / 255;
    while (j < stops.length - 1 && t > stops[j].position) j++;
    const a = stops[Math.max(0, j - 1)], b = stops[j];
    const f = a === b ? 0 : Math.min(1, Math.max(0, (t - a.position) / (b.position - a.position || 1)));
    const opacity = a.opacity + f * (b.opacity - a.opacity);
    const sample = (x: number, y: number) => Math.round(i + opacity * (x + f * (y - x) - i));
    channels[0][i] = sample(a.r, b.r);
    channels[1][i] = sample(a.g, b.g);
    channels[2][i] = sample(a.b, b.b);
  }
  return channels;
}

export function normalizeGradientStops(
  stops: GradientStop[] | undefined,
  reverse = false
): NormalizedGradientStop[] {
  const source: GradientStop[] =
    stops && stops.length > 0
      ? stops
      : [
          { id: '0', color: '#000000', position: 0, opacity: 1 },
          { id: '1', color: '#ffffff', position: 100, opacity: 1 },
        ];

  return source
    .map((s, idx) => {
      const clampedPos = Math.max(0, Math.min(100, finiteOr(s.position, idx === 0 ? 0 : 100)));
      const position = reverse ? 100 - clampedPos : clampedPos;
      const opacity = Math.max(0, Math.min(1, finiteOr(s.opacity, 1)));
      const [r, g, b] = hexToRgb(s.color || '#000000');
      return {
        id: s.id || String(idx),
        color: s.color || '#000000',
        r,
        g,
        b,
        position,
        opacity,
      };
    })
    .sort((a, b) => a.position - b.position);
}

/**
 * Converts RGB [0..255] to HSL [h: 0..360, s: 0..1, l: 0..1]
 */
export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      case b:
        h = (r - g) / d + 4;
        break;
    }
    h *= 60;
  }

  return [h, s, l];
}

function hueToRgb(p: number, q: number, t: number): number {
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

/**
 * Converts HSL [h: 0..360, s: 0..1, l: 0..1] to RGB [0..255]
 */
export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  h = ((h % 360) + 360) % 360;
  s = Math.max(0, Math.min(1, s));
  l = Math.max(0, Math.min(1, l));

  if (s === 0) {
    const val = Math.round(l * 255);
    return [val, val, val];
  }

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const hNorm = h / 360;

  const r = Math.round(hueToRgb(p, q, hNorm + 1 / 3) * 255);
  const g = Math.round(hueToRgb(p, q, hNorm) * 255);
  const b = Math.round(hueToRgb(p, q, hNorm - 1 / 3) * 255);

  return [Math.max(0, Math.min(255, r)), Math.max(0, Math.min(255, g)), Math.max(0, Math.min(255, b))];
}

/**
 * Computes histogram data (bins 0..255 for composite, R, G, B) from an ImageData buffer.
 */
export function computeHistogram(imageData: ImageData): {
  composite: number[];
  red: number[];
  green: number[];
  blue: number[];
  maxCount: number;
} {
  const red = new Array<number>(256).fill(0);
  const green = new Array<number>(256).fill(0);
  const blue = new Array<number>(256).fill(0);
  const composite = new Array<number>(256).fill(0);

  const data = imageData.data;
  const len = data.length;

  for (let i = 0; i < len; i += 4) {
    if (data[i + 3] === 0) continue; // skip transparent
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    red[r]++;
    green[g]++;
    blue[b]++;
    const lum = Math.round(pixelLuma(r, g, b));
    composite[lum]++;
  }

  let maxCount = 1;
  for (let i = 0; i < 256; i++) {
    if (composite[i] > maxCount) maxCount = composite[i];
    if (red[i] > maxCount) maxCount = red[i];
    if (green[i] > maxCount) maxCount = green[i];
    if (blue[i] > maxCount) maxCount = blue[i];
  }

  return { composite, red, green, blue, maxCount };
}

/**
 * Hex color string to [r, g, b]
 */
export function hexToRgb(hex: string): [number, number, number] {
  let cleaned = hex.replace('#', '').trim();
  if (cleaned.length === 3) {
    cleaned = cleaned
      .split('')
      .map(c => c + c)
      .join('');
  }
  const num = parseInt(cleaned, 16);
  if (isNaN(num)) return [255, 255, 255];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

/**
 * Applies a specific AdjustmentLayerData to an ImageData buffer non-destructively in-place.
 */
export function applyAdjustmentLayer(
  imageData: ImageData,
  adjustment: AdjustmentLayerData
): void {
  const data = imageData.data;
  const len = data.length;

  switch (adjustment.type) {
    case 'brightness-contrast': {
      const lut = buildBrightnessContrastLut(adjustment);
      for (let i = 0; i < len; i += 4) {
        if (data[i + 3] === 0) continue;
        data[i] = lut[data[i]];
        data[i + 1] = lut[data[i + 1]];
        data[i + 2] = lut[data[i + 2]];
      }
      break;
    }

    case 'levels': {
      const lut = buildLevelsLut(adjustment);
      const ch = adjustment.channel || 'rgb';
      for (let i = 0; i < len; i += 4) {
        if (data[i + 3] === 0) continue;
        if (ch === 'rgb') {
          data[i] = lut[data[i]];
          data[i + 1] = lut[data[i + 1]];
          data[i + 2] = lut[data[i + 2]];
        } else if (ch === 'red') {
          data[i] = lut[data[i]];
        } else if (ch === 'green') {
          data[i + 1] = lut[data[i + 1]];
        } else if (ch === 'blue') {
          data[i + 2] = lut[data[i + 2]];
        }
      }
      break;
    }

    case 'gradient-map': {
      const [r, g, b] = gradientMapLut(adjustment);
      for (let i = 0; i < len; i += 4) {
        if (!data[i + 3]) continue;
        const y = Math.round(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
        data[i] = r[y]; data[i + 1] = g[y]; data[i + 2] = b[y];
      }
      break;
    }
    case 'curves': {
      const cube = lookupCube(adjustment);
      const compLut = buildCurveLut(adjustment.rgb);
      const rLut = buildCurveLut(adjustment.red);
      const gLut = buildCurveLut(adjustment.green);
      const bLut = buildCurveLut(adjustment.blue);

      for (let i = 0; i < len; i += 4) {
        if (data[i + 3] === 0) continue;
        if (cube) applyCubePixel(cube, data, i);
        data[i] = compLut[rLut[data[i]]];
        data[i + 1] = compLut[gLut[data[i + 1]]];
        data[i + 2] = compLut[bLut[data[i + 2]]];
      }
      break;
    }

    case 'hue-saturation': {
      const isColorize = adjustment.colorize;
      const colH = finiteOr(adjustment.colorizeHue, 30);
      const colS = Math.max(0, Math.min(1, finiteOr(adjustment.colorizeSaturation, 25) / 100));
      const colL = Math.max(-1, Math.min(1, finiteOr(adjustment.colorizeLightness, 0) / 100));

      const { master, reds, yellows, greens, cyans, blues, magentas } = adjustment.ranges;
      const ranges = [reds, yellows, greens, cyans, blues, magentas];
      const masterHue = finiteOr(master.hue, 0);
      const masterSat = finiteOr(master.saturation, 0);
      const masterLight = finiteOr(master.lightness, 0);
      const hasSpecificRanges = ranges.some(r => r.hue !== 0 || r.saturation !== 0 || r.lightness !== 0);
      if (!isColorize && masterHue === 0 && masterSat === 0 && masterLight === 0 && !hasSpecificRanges) {
        break;
      }

      for (let i = 0; i < len; i += 4) {
        if (data[i + 3] === 0) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];

        if (isColorize) {
          const lum = pixelLuma(r, g, b) / 255;
          let newL = lum;
          if (colL > 0) newL = lum + (1 - lum) * colL;
          else if (colL < 0) newL = lum * (1 + colL);

          const [newR, newG, newB] = hslToRgb(colH, colS, newL);
          data[i] = newR;
          data[i + 1] = newG;
          data[i + 2] = newB;
        } else {
          const [hue, sat, light] = rgbToHsl(r, g, b);
          // Select by the original hue. Gray has no hue, and increasing
          // saturation must not turn a neutral pixel red (GIMP Hue-Saturation).
          const range = hasSpecificRanges && sat > 0
            ? ranges[Math.floor((hue + 30) / 60) % 6]
            : undefined;
          const h = hue + masterHue + finiteOr(range?.hue, 0);
          const s = sat * (1 + (masterSat + finiteOr(range?.saturation, 0)) / 100);
          const delta = Math.max(-1, Math.min(1, (masterLight + finiteOr(range?.lightness, 0)) / 100));
          const l = delta > 0 ? light + (1 - light) * delta : light * (1 + delta);
          const [newR, newG, newB] = hslToRgb(h, s, l);
          data[i] = newR;
          data[i + 1] = newG;
          data[i + 2] = newB;
        }
      }
      break;
    }

    case 'color-balance': {
      const sh = adjustment.shadows;
      const md = adjustment.midtones;
      const hi = adjustment.highlights;
      const preserveLum = adjustment.preserveLuminosity;

      if (
        sh.cyanRed === 0 &&
        sh.magentaGreen === 0 &&
        sh.yellowBlue === 0 &&
        md.cyanRed === 0 &&
        md.magentaGreen === 0 &&
        md.yellowBlue === 0 &&
        hi.cyanRed === 0 &&
        hi.magentaGreen === 0 &&
        hi.yellowBlue === 0
      ) {
        break;
      }

      for (let i = 0; i < len; i += 4) {
        if (data[i + 3] === 0) continue;
        let r = data[i];
        let g = data[i + 1];
        let b = data[i + 2];

        const origLum = pixelLuma(r, g, b);
        const norm = origLum / 255;

        // Weights
        // Shadows: high at low norm, 0 at 1
        const wS = Math.max(0, (1.070 - 0.7 * norm) * (1 - norm));
        // Highlights: 0 at 0, high at 1
        const wH = Math.max(0, (1.070 - 0.7 * (1 - norm)) * norm);
        // Midtones: bell curve peaked at 0.5
        const wM = Math.max(0, 1 - Math.abs(norm - 0.5) * 2);

        const deltaR = (sh.cyanRed * wS + md.cyanRed * wM + hi.cyanRed * wH) * 1.2;
        const deltaG = (sh.magentaGreen * wS + md.magentaGreen * wM + hi.magentaGreen * wH) * 1.2;
        const deltaB = (sh.yellowBlue * wS + md.yellowBlue * wM + hi.yellowBlue * wH) * 1.2;

        r = Math.max(0, Math.min(255, r + deltaR));
        g = Math.max(0, Math.min(255, g + deltaG));
        b = Math.max(0, Math.min(255, b + deltaB));

        if (preserveLum) {
          writeWithLuminosity(data, i, r, g, b, origLum);
        } else {
          data[i] = Math.round(r);
          data[i + 1] = Math.round(g);
          data[i + 2] = Math.round(b);
        }
      }
      break;
    }

    case 'black-white': {
      const rW = adjustment.reds / 100;
      const yW = adjustment.yellows / 100;
      const gW = adjustment.greens / 100;
      const cW = adjustment.cyans / 100;
      const bW = adjustment.blues / 100;
      const mW = adjustment.magentas / 100;

      const tint = adjustment.tintEnabled;
      const [tR, tG, tB] = hexToRgb(adjustment.tintColor);
      const tSat = adjustment.tintSaturation / 100;

      for (let i = 0; i < len; i += 4) {
        if (data[i + 3] === 0) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];

        // Max, mid, min channel sorting (Photoshop Black & White channel mixer algorithm)
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const mid = r + g + b - max - min;

        let gray = 0;
        if (max === min) {
          gray = max;
        } else {
          // Identify primary and secondary color sector
          let primaryWeight = 0;
          let secondaryWeight = 0;

          if (max === r && min === b) {
            // Yellow / Red sector (R >= G >= B)
            primaryWeight = rW;
            secondaryWeight = yW;
          } else if (max === g && min === b) {
            // Yellow / Green sector (G >= R >= B)
            primaryWeight = gW;
            secondaryWeight = yW;
          } else if (max === g && min === r) {
            // Cyan / Green sector (G >= B >= R)
            primaryWeight = gW;
            secondaryWeight = cW;
          } else if (max === b && min === r) {
            // Cyan / Blue sector (B >= G >= R)
            primaryWeight = bW;
            secondaryWeight = cW;
          } else if (max === b && min === g) {
            // Magenta / Blue sector (B >= R >= G)
            primaryWeight = bW;
            secondaryWeight = mW;
          } else {
            // Magenta / Red sector (R >= B >= G)
            primaryWeight = rW;
            secondaryWeight = mW;
          }

          const d1 = max - mid;
          const d2 = mid - min;
          gray = min + d1 * primaryWeight + d2 * secondaryWeight;
        }

        gray = Math.max(0, Math.min(255, Math.round(gray)));

        if (tint) {
          const tintFactor = tSat;
          const normG = gray / 255;
          data[i] = Math.round(gray * (1 - tintFactor) + normG * tR * tintFactor);
          data[i + 1] = Math.round(gray * (1 - tintFactor) + normG * tG * tintFactor);
          data[i + 2] = Math.round(gray * (1 - tintFactor) + normG * tB * tintFactor);
        } else {
          data[i] = gray;
          data[i + 1] = gray;
          data[i + 2] = gray;
        }
      }
      break;
    }

    case 'photo-filter': {
      const [fR, fG, fB] = hexToRgb(adjustment.color || '#ec8a14');
      const density = Math.max(0, Math.min(1, finiteOr(adjustment.density, 25) / 100));
      const preserveLum = adjustment.preserveLuminosity;

      for (let i = 0; i < len; i += 4) {
        if (data[i + 3] === 0) continue;
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];

        const origLum = pixelLuma(r, g, b);

        const newR = r * (1 - density) + ((r * fR) / 255) * density;
        const newG = g * (1 - density) + ((g * fG) / 255) * density;
        const newB = b * (1 - density) + ((b * fB) / 255) * density;

        if (preserveLum) {
          writeWithLuminosity(data, i, newR, newG, newB, origLum);
        } else {
          data[i] = Math.round(newR);
          data[i + 1] = Math.round(newG);
          data[i + 2] = Math.round(newB);
        }
      }
      break;
    }

    case 'invert': {
      for (let i = 0; i < len; i += 4) {
        if (data[i + 3] === 0) continue;
        data[i] = 255 - data[i];
        data[i + 1] = 255 - data[i + 1];
        data[i + 2] = 255 - data[i + 2];
      }
      break;
    }

    case 'posterize': {
      const lut = buildPosterizeLut(adjustment);
      for (let i = 0; i < len; i += 4) {
        if (data[i + 3] === 0) continue;
        data[i] = lut[data[i]];
        data[i + 1] = lut[data[i + 1]];
        data[i + 2] = lut[data[i + 2]];
      }
      break;
    }

    case 'threshold': {
      const thresh = Math.max(1, Math.min(255, finiteOr(adjustment.threshold, 128)));
      for (let i = 0; i < len; i += 4) {
        if (data[i + 3] === 0) continue;
        const lum = pixelLuma(data[i], data[i + 1], data[i + 2]);
        const val = lum >= thresh ? 255 : 0;
        data[i] = val;
        data[i + 1] = val;
        data[i + 2] = val;
      }
      break;
    }

    case 'color-fill':
    case 'gradient-fill':
      // Rendered natively via Canvas/SVG/DOM fill
      break;
  }
}
