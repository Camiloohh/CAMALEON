// Adobe DNG 1.7.1, Camera Profiles and Chapter 6. Bake once into the same RGB cube used by ICC.
import { buildCurveLut } from '../utils/adjustmentEngine';
import { profileIfd } from '../utils/codecs/profileIfd';
import { hsvToRgbUnit, rgbToHsvUnit } from '../utils/colorManagement/hsv';
import {
  BUILTIN_COLOR_PROFILES,
  D50_XYZ,
  decodeTrcChannel,
  encodeTrcChannel,
  invertMat3,
  mulMat3,
  mulMat3Vec,
  normalizeBuiltinProfileId,
} from '../utils/colorManagement/iccProfiles';
import { packRawAsset, PROFILE_SIZE, type CameraProfile } from './rawAssets';
import type { CameraInput } from '../utils/codecs/rawDecoder';

type Pixel = [number, number, number];
type Directory = ReturnType<typeof profileIfd>;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function valid(ok: boolean): asserts ok {
  if (!ok) throw new Error('Datos DCP no válidos o incompatibles.');
}
const kelvin: Record<number, number> = {
  1: 5500,
  3: 2850,
  4: 5500,
  9: 5500,
  10: 6500,
  11: 7500,
  17: 2856,
  18: 4874,
  19: 6774,
  20: 5503,
  21: 6504,
  22: 7504,
  23: 5003,
  24: 3200,
};
function inverse(m: number[]) {
  const inv = invertMat3(m);
  valid(mulMat3(m, inv).every((x, i) => Math.abs(x - (i % 4 === 0 ? 1 : 0)) < 1e-5));
  return inv;
}
function calibration(ifd: Directory, input?: CameraInput) {
  function matrix(tag: number) {
    const m = ifd.numbers(tag, 9, [10]);
    if (m.length) {
      valid(m.length === 9);
      inverse(m);
    }
    return m;
  }
  const m1 = matrix(50721),
    m2 = matrix(50722),
    f1 = matrix(50964),
    f2 = matrix(50965);
  const a = kelvin[ifd.numbers(50778, 1)[0]],
    b = kelvin[ifd.numbers(50779, 1)[0]];
  const blend = (x: number[], y: number[], t: number) => (y.length ? x.map((v, i) => lerp(v, y[i], t)) : x);
  const weight = (temp: number) => (a && b && a !== b ? clamp((1 / temp - 1 / a) / (1 / b - 1 / a)) : 0);
  let t = weight(6504);
  // Never apply camera-native matrices to a rendered JPEG, TIFF or embedded preview.
  if (!input) return { t };
  const neutral = input.neutral;
  valid(
    Array.isArray(neutral) &&
      neutral.length === 3 &&
      neutral.every((v) => Number.isFinite(v) && v > 0 && v <= 16)
  );
  if (m1.length && m2.length && a && b) {
    // Estimate the capture white point iteratively (McCamy approximation for CCT).
    for (let j = 0; j < 6; j++) {
      const [x, y, z] = mulMat3Vec(inverse(blend(m1, m2, t)), neutral);
      const n = (x - 0.332 * (x + y + z)) / (0.1858 * (x + y + z) - y);
      const temp = ((449 * n + 3525) * n + 6823.3) * n + 5520.33;
      if (!Number.isFinite(temp) || temp <= 0) break;
      t = weight(temp);
    }
  }
  // Baseline decoder has already divided sensor channels by AsShotNeutral.
  if (f1.length) return { t, transform: blend(f1, f2, t) };
  valid(!!m1.length);
  const inv = inverse(blend(m1, m2, t));
  const wb = inv.map((x, i) => x * neutral[i % 3]);
  const bradford = [0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296];
  const src = mulMat3Vec(bradford, mulMat3Vec(wb, [1, 1, 1])),
    dst = mulMat3Vec(bradford, D50_XYZ);
  valid(src.every((v) => v > 1e-7));
  const adapt = mulMat3(
    invertMat3(bradford),
    bradford.map((x, i) => (x * dst[Math.floor(i / 3)]) / src[Math.floor(i / 3)])
  );
  return { t, transform: mulMat3(adapt, wb) };
}

function hsvTable(ifd: Directory, look: boolean, t: number) {
  const dim = look ? 50981 : 50937;
  if (!ifd.has(dim) && !ifd.has(dim + 1)) return;
  const [h, s, v] = ifd.numbers(dim, 3, [4]);
  const count = h * s * v * 3;
  valid(h >= 1 && s >= 2 && v >= 1 && count <= 1500000);
  const data = ifd.numbers(dim + 1, count, [11]);
  valid(data.length === count);
  if (!look && ifd.has(50939)) {
    const high = ifd.numbers(50939, count, [11]);
    valid(high.length === count);
    for (let i = 0; i < count; i++) data[i] = lerp(data[i], high[i], t);
  }
  const encoding = ifd.numbers(look ? 51108 : 51107, 1)[0] ?? 0;
  valid(encoding === 0 || encoding === 1);
  const gamma = encoding === 1 && v > 1;
  return (rgb: Pixel): Pixel => {
    let [hue, sat, val] = rgbToHsvUnit(...rgb);
    if (gamma) val = encodeTrcChannel(val, 'srgb');
    const x = (hue * h) / 360,
      y = sat * (s - 1),
      z = val * (v - 1);
    const i = Math.floor(x),
      j = Math.min(s - 2, Math.floor(y)),
      k = Math.floor(z);
    function channel(c: number) {
      const row = (a: number, b: number) => {
        const p = ((b * h + (a % h)) * s + j) * 3 + c;
        return lerp(data[p], data[p + 3], y - j);
      };
      const plane = (b: number) => lerp(row(i, b), row(i + 1, b), x - i);
      return lerp(plane(k), plane(Math.min(k + 1, v - 1)), z - k);
    }
    val = clamp(val * channel(2));
    return hsvToRgbUnit(
      (((hue + channel(0)) % 360) + 360) % 360,
      clamp(sat * channel(1)),
      gamma ? decodeTrcChannel(val, 'srgb') : val
    );
  };
}

function toneCurve(ifd: Directory) {
  const pairs = ifd.numbers(50940, 16384, [11]);
  if (!pairs.length) return;
  valid(
    pairs.length >= 4 &&
      pairs.length % 2 === 0 &&
      pairs[0] === 0 &&
      pairs[1] === 0 &&
      pairs.at(-2) === 1 &&
      pairs.at(-1) === 1
  );
  const points = [];
  for (let i = 0; i < pairs.length; i += 2) {
    valid((i === 0 || pairs[i] > pairs[i - 2]) && pairs[i + 1] >= 0 && pairs[i + 1] <= 1);
    points.push({ x: pairs[i] * 255, y: pairs[i + 1] * 255 });
  }
  if (points.every((p) => p.x === p.y)) return;
  const curve = buildCurveLut(points);
  const at = (x: number) => {
    const i = Math.floor(x * 255);
    return lerp(curve[i], curve[Math.min(i + 1, 255)], x * 255 - i) / 255;
  };
  return (rgb: Pixel): Pixel => {
    const min = Math.min(...rgb),
      max = Math.max(...rgb),
      lo = at(min),
      hi = at(max);
    return rgb.map((v) => (max === min ? lo : lerp(lo, hi, (v - min) / (max - min)))) as Pixel;
  };
}

export function buildDcpProfile(
  bytes: Uint8Array,
  name: string,
  working: string,
  input?: CameraInput
): CameraProfile {
  const ifd = profileIfd(bytes, 0x4352);
  if (ifd.has(52551) || ifd.has(52529)) throw new Error('DCP HDR o de tres iluminantes no compatible.');
  const camera = ifd.text(50708);
  if (input?.model && camera && input.model.toLowerCase() !== camera.toLowerCase())
    throw new Error('El DCP corresponde a otra cámara (' + camera.slice(0, 64) + ').');
  const { t, transform } = calibration(ifd, input);
  const hue = hsvTable(ifd, false, t),
    look = hsvTable(ifd, true, t),
    curve = toneCurve(ifd);
  const ev = ifd.numbers(51109, 1, [5, 10])[0] ?? 0;
  valid(Math.abs(ev) <= 16);
  if (!transform && !hue && !look && !curve && !ev) throw new Error('Este DCP requiere datos de sensor DNG.');
  const space = BUILTIN_COLOR_PROFILES[normalizeBuiltinProfileId(working)],
    pro = BUILTIN_COLOR_PROFILES['prophoto-rgb'];
  const toPro = mulMat3(pro.xyzD50ToRgb, transform ?? space.rgbToXyzD50);
  const fromPro = mulMat3(space.xyzD50ToRgb, pro.rgbToXyzD50);
  const n = PROFILE_SIZE,
    data = new Uint8Array(n ** 3 * 4);
  const axis = Array.from({ length: n }, (_, i) => decodeTrcChannel(i / (n - 1), input ? 'srgb' : space.trc));
  let p = 0;
  for (const b of axis)
    for (const g of axis)
      for (const r of axis) {
        let rgb = mulMat3Vec(toPro, [r, g, b]).map(clamp) as Pixel;
        if (hue) rgb = hue(rgb);
        if (ev) rgb = rgb.map((c) => clamp(c * 2 ** ev)) as Pixel;
        if (look) rgb = look(rgb);
        if (curve) rgb = curve(rgb);
        for (const c of mulMat3Vec(fromPro, rgb)) data[p++] = Math.round(255 * encodeTrcChannel(c, space.trc));
        data[p++] = 255;
      }
  return {
    name: (ifd.text(50936) || name).slice(0, 100),
    amount: 100,
    data: packRawAsset(data),
    dcp: transform ? 'sensor' : 'rgb',
  };
}
