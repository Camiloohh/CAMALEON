import { cameraTransform, subjectSampler } from './rawAssets';
import { buildBrightnessContrastLut, buildCurveLut, hslToRgb, rgbToHsl, pixelLuma } from '../utils/adjustmentEngine';
import { linearChannelToSrgbByte, srgbChannelToLinear } from '../utils/imageColorManagement';
import { bands, type CameraRawData, type RawMask } from './cameraRaw';
import type { FilterCoordContext } from './types';

const sat = (n: number) => Math.min(1, Math.max(0, n));
const byte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
const smooth = (n: number) => { const t = sat(n); return t * t * (3 - 2 * t); };

// The same color transform drives CPU rendering and the GPU's trilinear RGB cube.
// Exposure is in stops on linear light. Temperature/tint are relative on rendered RGB.
export function exposureGains(d: CameraRawData): [number, number, number] {
  return [d.temperature / 100 + d.tint / 300, -d.tint / 150, -d.temperature / 100 + d.tint / 300]
    .map(offset => 2 ** (d.exposure + offset)) as [number, number, number];
}

export function rawColor(d: CameraRawData) {
  const gains = exposureGains(d);
  const profile = d.cameraProfile?.amount ? cameraTransform(d.cameraProfile, gains) : null;
  const contrast = buildBrightnessContrastLut({ type: 'brightness-contrast', brightness: 0, contrast: d.contrast });
  const rgb = buildCurveLut(d.curves.rgb);
  const channels = [d.curves.red, d.curves.green, d.curves.blue].map((points, i) => {
    const channel = buildCurveLut(points);
    const gain = profile && d.cameraProfile?.hdr ? 1 : gains[i];
    return Uint8Array.from(contrast, (_, v) => channel[rgb[contrast[linearChannelToSrgbByte(srgbChannelToLinear(v / 255) * gain)]]]);
  });
  const offsets = Float32Array.from(contrast, (_, v) => {
    const t = v / 255;
    return .68 * (d.blacks * (1 - t) ** 5 + d.whites * t ** 5) +
      .52 * (d.shadows * 16 * t * (1 - t) ** 3 + d.highlights * 16 * (1 - t) * t ** 3);
  });
  const tint = (h: number, s: number, l: number) => {
    const color = hslToRgb(h, 1, .5);
    const mean = pixelLuma(color[0], color[1], color[2]);
    return color.map(c => (c - mean) * s / 250 + l * .62);
  };
  const dark = tint(d.shadowHue, d.shadowSat, d.shadowLight);
  const mid = tint(d.midHue, d.midSat, d.midLight);
  const light = tint(d.highHue, d.highSat, d.highLight);
  const spread = .24 + d.blending / 250;
  const grading = dark.map((_channel, c) => Float32Array.from(contrast, (_, i) => {
    const t = i / 255 + d.balance / 400;
    const lo = 1 - smooth((t - .25) / spread + .5), hi = smooth((t - .75) / spread + .5);
    return lo * dark[c] + hi * light[c] + (1 - lo - hi) * mid[c];
  }));
  const mix = d.mixer.some(m => m.hue || m.lightness || m.saturation);
  const calibrate = d.redHue || d.greenHue || d.blueHue || d.redSat || d.greenSat || d.blueSat;
  return (r: number, g: number, b: number): [number, number, number] => {
    if (profile) [r, g, b] = profile(r, g, b);
    r = channels[0][r]; g = channels[1][g]; b = channels[2][b];
    const l = pixelLuma(r, g, b);
    const off = offsets[byte(l)];
    const haze = d.dehaze / 180;
    const tone = (c: number) => byte(c + off + (c - 195) * haze * (haze > 0 ? (1 - l / 300) : 1));
    if (calibrate) {
      const x = r - l, y = g - l, z = b - l;
      r += (x * d.redSat - y * d.greenHue + z * d.blueHue) / 220;
      g += (y * d.greenSat - z * d.blueHue + x * d.redHue) / 220;
      b += (z * d.blueSat - x * d.redHue + y * d.greenHue) / 220;
    }
    r = tone(r); g = tone(g); b = tone(b);
    if (mix || d.saturation || d.vibrance) {
      let [h, s, v] = rgbToHsl(r, g, b);
      if (mix && s > 0) {
        let k = 0;
        while (k + 1 < bands.length && h >= bands[k + 1][1]) k++;
        const a = d.mixer[k], next = d.mixer[(k + 1) % bands.length];
        const f = smooth((h - bands[k][1]) / ((bands[k + 1]?.[1] ?? 360) - bands[k][1]));
        const shift = (key: keyof typeof a) => (1 - f) * a[key] + f * next[key];
        h += shift('hue') * .4;
        v += shift('lightness') * .004 * s * (1 - Math.abs(2 * v - 1));
        s = sat(s * (1 + shift('saturation') / 100));
      }
      s *= (1 + d.saturation / 100) * (1 + (1 - s) * d.vibrance / 100);
      [r, g, b] = hslToRgb(h, s, v);
    }
    const y = byte(pixelLuma(r, g, b));
    if (d.mono) r = g = b = y;
    return [byte(r + grading[0][y]), byte(g + grading[1][y]), byte(b + grading[2][y])];
  };
}

// A mask or texture-only edit must leave unaffected pixels bit-for-bit intact.
// Exclude spatial controls and active UI selections from the color cache key.
export function rawCubeKey(d: CameraRawData) {
  const values = [
    d.exposure, d.contrast, d.highlights, d.shadows, d.whites, d.blacks,
    d.temperature, d.tint, d.vibrance, d.saturation, d.mono, d.dehaze,
    d.shadowSat, d.shadowLight, d.midSat, d.midLight, d.highSat, d.highLight,
    d.redHue, d.greenHue, d.blueHue, d.redSat, d.greenSat, d.blueSat,
    ...d.mixer.flatMap(m => [m.hue, m.saturation, m.lightness]),
  ];
  const { rgb, red, green, blue } = d.curves;
  const curves = [rgb, red, green, blue];
  if (!d.cameraProfile?.amount && !values.some(Boolean) && curves.every(points =>
    points[0].x === 0 && points.at(-1)?.x === 255 && points.every(p => p.x === p.y))) return '';
  return JSON.stringify([values, curves, d.shadowHue, d.midHue, d.highHue, d.balance, d.blending, d.cameraProfile]);
}

// Exposure, white balance, contrast and curves are separable. A 256-entry
// strip is both cheaper and more precise than interpolating a cube for those.
export function needsRawCube(d: CameraRawData) {
  return !!(d.cameraProfile?.amount || d.highlights || d.shadows || d.whites || d.blacks || d.dehaze ||
    d.vibrance || d.saturation || d.mono || d.shadowSat || d.shadowLight ||
    d.midSat || d.midLight || d.highSat || d.highLight ||
    d.redHue || d.greenHue || d.blueHue || d.redSat || d.greenSat || d.blueSat ||
    d.mixer.some(m => m.hue || m.saturation || m.lightness));
}

export const CUBE_SIZE = 33;
export function buildRawCube(d: CameraRawData) {
  const map = rawColor(d);
  if (!needsRawCube(d)) {
    const strip = new Uint8Array(256 * 4);
    for (let v = 0; v < 256; v++) strip.set([...map(v, v, v), 255], v * 4);
    return strip;
  }
  const n = CUBE_SIZE;
  const values = Array.from({ length: n }, (_, i) => Math.round(i * 255 / (n - 1)));
  const data = new Uint8Array(n * n * n * 4);
  let i = 0;
  for (const b of values) for (const g of values) for (const r of values) {
    const color = map(r, g, b);
    data[i++] = color[0]; data[i++] = color[1]; data[i++] = color[2]; data[i++] = 255;
  }
  return data;
}

export function maskSampler(m: RawMask) {
  if (!m.subject) return (x: number, y: number, l: number) => maskWeight(m, x, y, l);
  const sample = subjectSampler(m.subject);
  return (x: number, y: number) => m.invert ? 1 - sample(x, y) : sample(x, y);
}
export function maskWeight(m: RawMask, x: number, y: number, luma: number): number {
  if (m.subject) return maskSampler(m)(x, y, luma);
  const dx = x - m.x / 100, dy = y - m.y / 100, angle = m.angle * Math.PI / 180, size = m.size / 100;
  const dist = m.kind === 'linear' ? dx * Math.cos(angle) + dy * Math.sin(angle) :
    m.kind === 'luminance' ? Math.abs(luma - m.x / 100) : Math.hypot(dx, dy);
  const f = m.feather / 100 * size;
  const w = m.kind === 'linear' ? smooth(.5 + dist / (2 * f)) : 1 - smooth((dist - size + f) / f);
  return m.invert ? 1 - w : w;
}
export function renderRawColor(src: Uint8ClampedArray, w: number, h: number, d: CameraRawData,
  fine: Uint8ClampedArray, wide: Uint8ClampedArray, coord?: FilterCoordContext) {
  const map = rawCubeKey(d) ? rawColor(d) : null, out = new Uint8ClampedArray(src);
  const masks = d.masks.filter(m => m.enabled).map(m => ({ m, weight: maskSampler(m) }));
  if (!map && !d.texture && !d.clarity && !masks.length) return out;
  for (let i = 0; i < src.length; i += 4) {
    if (!src[i + 3]) continue;
    const lum = (p: Uint8ClampedArray) => pixelLuma(p[i], p[i + 1], p[i + 2]);
    const l = lum(src);
    const delta = (l - lum(fine)) * d.texture / 100 + (l - lum(wide)) * d.clarity / 100 * (1 - Math.abs(l / 127.5 - 1));
    let r = byte(src[i] + delta), g = byte(src[i + 1] + delta), b = byte(src[i + 2] + delta);
    if (map) [r, g, b] = map(r, g, b);
    for (const { m, weight } of masks) {
      const x = ((coord?.offsetX ?? 0) + (i / 4 % w + .5) * (coord?.scaleX ?? 1)) / (coord?.docWidth ?? w);
      const y = ((coord?.offsetY ?? 0) + (Math.floor(i / 4 / w) + .5) * (coord?.scaleY ?? 1)) / (coord?.docHeight ?? h);
      const t = weight(x, y, l / 255), gray = pixelLuma(r, g, b);
      if (!t) continue;
      const adjust = (c: number, k: number) => {
        const tonality = (c + (c - gray) * m.saturation / 100 - 127.5) * (1 + m.contrast / 100) + 127.5;
        const lit = m.exposure ? linearChannelToSrgbByte(srgbChannelToLinear(tonality / 255) * 2 ** m.exposure) : tonality;
        return c + t * (lit + k * m.temperature * .55 - c);
      };
      r = adjust(r, 1); g = adjust(g, 0); b = adjust(b, -1);
    }
    out[i] = r; out[i + 1] = g; out[i + 2] = b;
  }
  return out;
}
