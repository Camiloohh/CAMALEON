// Adobe DNG 1.7.1, Camera Profiles and Chapter 6. Bake once into the same RGB cube used by ICC.
import { d50, d65, readLight, illuminantWeights, type White, type Weights } from './dcpIlluminants';
import { monotoneCurve } from '../utils/adjustmentEngine';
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
  isBuiltinProfileId,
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
// ProfileDynamicRange v1, DNG 1.7.1 pp. 94–95. Rationalize the inverse near black.
export const encodeRange = (x: number) => (x * (256 + x)) / (256 * (1 + x));
export const decodeRange = (x: number) => {
  const delta = 8 * (x - 1);
  const root = Math.sqrt(delta * delta + x);
  return x < 1 ? (16 * x) / (root - delta) : 16 * (root + delta);
};
function rangeInfo(ifd: Directory) {
  if (!ifd.has(52551)) return;
  const block = ifd.block(52551, 8);
  valid(block.size === 8 && block.short(0) === 1);
  const mode = block.short(2),
    hint = block.float(4);
  valid(Number.isFinite(hint) && (mode === 1 || (mode === 0 && hint <= 1)));
  if (mode) return { hint: Math.max(0, hint), compress: true };
}

function inverse(m: number[]) {
  const inv = invertMat3(m);
  valid(mulMat3(m, inv).every((x, i) => Math.abs(x - (i % 4 === 0 ? 1 : 0)) < 1e-5));
  return inv;
}
function calibration(ifd: Directory, reference: White, input?: CameraInput) {
  function matrix(tag: number) {
    const m = ifd.numbers(tag, 9, [10]);
    if (m.length) {
      valid(m.length === 9);
      inverse(m);
    }
    return m;
  }
  const triple = ifd.has(52529);
  const matrices = [50721, 50722, 52531].map(matrix);
  const forward = [50964, 50965, 52532].map(matrix);
  const lights = [0, 1, 2].map((i) => readLight(ifd, i));
  if (triple) {
    valid(!ifd.has(50937) || ifd.has(50938));
    valid(lights.every(Boolean) && matrices.every((m) => m.length === 9));
    for (const tags of [
      [50964, 50965, 52532],
      [50725, 50726, 52538],
      [50938, 50939, 52537],
    ]) {
      valid(tags.every(ifd.has) || !tags.some(ifd.has));
    }
  } else valid(![52531, 52532, 52535, 52537, 52538].some(ifd.has));
  const whites = lights.filter((xy): xy is White => !!xy);
  let weights = illuminantWeights(reference, whites);
  const blend = (rows: number[][]) =>
    !rows[1].length
      ? rows[0]
      : rows[0].map((_, i) => rows.reduce((v, row, k) => v + (row[i] ?? 0) * weights[k], 0));
  // RGB and embedded previews use the working white, never a native camera matrix.
  if (!input) return { weights, triple };
  const neutral = input.neutral;
  valid(
    Array.isArray(neutral) &&
      neutral.length === 3 &&
      neutral.every((v) => Number.isFinite(v) && v > 0 && v <= 16)
  );
  if (matrices[0].length && matrices[1].length && whites.length >= 2) {
    // Chapter 6: iterate from the reference white until the inferred capture white is stable.
    let prev = reference;
    for (let i = 0; i < 30; i++) {
      const [x, y, z] = mulMat3Vec(inverse(blend(matrices)), neutral);
      valid(x + y + z > 0);
      const next: White = [x / (x + y + z), y / (x + y + z)];
      valid(next.every(Number.isFinite));
      if (i === 29) {
        next[0] = (next[0] + prev[0]) / 2;
        next[1] = (next[1] + prev[1]) / 2;
      }
      weights = illuminantWeights(next, whites);
      if (Math.hypot(next[0] - prev[0], next[1] - prev[1]) < 1e-7) break;
      prev = next;
    }
  }
  if (forward[0].length) return { weights, triple, transform: blend(forward) };
  valid(!!matrices[0].length);
  const inv = inverse(blend(matrices));
  const wb = inv.map((x, i) => x * neutral[i % 3]);
  const bradford = [0.8951, 0.2664, -0.1614, -0.7502, 1.7135, 0.0367, 0.0389, -0.0685, 1.0296];
  const src = mulMat3Vec(bradford, mulMat3Vec(wb, [1, 1, 1])),
    dst = mulMat3Vec(bradford, D50_XYZ);
  valid(src.every((v) => v > 1e-7));
  const adapt = mulMat3(
    invertMat3(bradford),
    bradford.map((x, i) => (x * dst[Math.floor(i / 3)]) / src[Math.floor(i / 3)])
  );
  return { weights, triple, transform: mulMat3(adapt, wb) };
}

function hsvTable(ifd: Directory, look: boolean, weights: Weights, hdr: boolean) {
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
    const third = ifd.numbers(52537, count, [11]);
    valid(!ifd.has(52537) || third.length === count);
    for (let i = 0; i < count; i++)
      data[i] = data[i] * weights[0] + high[i] * weights[1] + (third[i] ?? 0) * weights[2];
  }
  const encoding = ifd.numbers(look ? 51108 : 51107, 1)[0] ?? 0;
  valid(encoding === 0 || encoding === 1);
  const gamma = encoding === 1 && v > 1;
  return (rgb: Pixel): Pixel => {
    const encoded = hdr && v > 1;
    if (encoded) rgb = rgb.map(encodeRange) as Pixel;
    let [hue, sat, val] = rgbToHsvUnit(...rgb);
    if (gamma) val = val > 1 ? 1.055 * val ** (1 / 2.4) - 0.055 : encodeTrcChannel(val, 'srgb');
    const x = (hue * h) / 360,
      y = sat * (s - 1),
      z = clamp(val) * (v - 1);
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
    val = Math.max(0, val * channel(2));
    if (!hdr) val = clamp(val);
    if (gamma) val = val > 1 ? ((val + 0.055) / 1.055) ** 2.4 : decodeTrcChannel(val, 'srgb');
    const out = hsvToRgbUnit((((hue + channel(0)) % 360) + 360) % 360, clamp(sat * channel(1)), val);
    return encoded ? (out.map(decodeRange) as Pixel) : out;
  };
}

function toneCurve(ifd: Directory, hdr: boolean) {
  const pairs = ifd.numbers(50940, 16384, [11]);
  if (!pairs.length) return;
  valid(
    pairs.length >= 4 &&
      pairs.length % 2 === 0 &&
      pairs[0] === 0 &&
      pairs[1] === 0 &&
      (hdr || (pairs.at(-2) === 1 && pairs.at(-1) === 1))
  );
  const points = [];
  for (let i = 0; i < pairs.length; i += 2) {
    const x = pairs[i],
      y = pairs[i + 1];
    valid((i === 0 || x > pairs[i - 2]) && x <= 1 && y >= 0 && (hdr || y <= 1));
    points.push({ x, y });
  }
  if (points.every((p) => p.x === p.y)) return;
  const at = monotoneCurve(points);
  return (rgb: Pixel): Pixel => {
    const input = hdr ? rgb.map(encodeRange) : rgb;
    const min = Math.min(...input),
      max = Math.max(...input),
      lo = at(min),
      hi = at(max);
    return input.map((v) => {
      const result = max === min ? lo : lerp(lo, hi, (v - min) / (max - min));
      return hdr ? decodeRange(Math.max(0, result)) : clamp(result);
    }) as Pixel;
  };
}

export function buildDcpProfile(
  bytes: Uint8Array,
  name: string,
  working: string,
  input?: CameraInput
): CameraProfile {
  const ifd = profileIfd(bytes, 0x4352);
  const range = rangeInfo(ifd);
  const camera = ifd.text(50708);
  if (input?.model && camera && input.model.toLowerCase() !== camera.toLowerCase())
    throw new Error('El DCP corresponde a otra cámara (' + camera.slice(0, 64) + ').');
  if (!isBuiltinProfileId(working)) throw new Error('El DCP requiere un espacio RGB integrado.');
  const workingId = working;
  const space = BUILTIN_COLOR_PROFILES[workingId],
    pro = BUILTIN_COLOR_PROFILES['prophoto-rgb'];
  const { weights, triple, transform } = calibration(ifd, space.whitePoint === 'D50' ? d50 : d65, input);
  const hue = hsvTable(ifd, false, weights, !!range),
    look = hsvTable(ifd, true, weights, !!range),
    curve = toneCurve(ifd, !!range);
  const ev = ifd.numbers(51109, 1, [5, 10])[0] ?? 0;
  valid(Math.abs(ev) <= 16);
  if (!transform && !hue && !look && !curve && !ev && !(range && ifd.has(50940)))
    throw new Error('Este DCP requiere datos de sensor DNG.');
  const toPro = mulMat3(pro.xyzD50ToRgb, transform ?? space.rgbToXyzD50);
  const fromPro = mulMat3(space.xyzD50ToRgb, pro.rgbToXyzD50);
  const n = PROFILE_SIZE;
  const data = new Uint8Array(n ** 3 * (range ? 12 : 4));
  const view = new DataView(data.buffer);
  const bound = range ? (value: number) => Math.max(0, value) : clamp;
  const axis = Array.from({ length: n }, (_, i) => decodeTrcChannel(i / (n - 1), input ? 'srgb' : space.trc));
  let p = 0;
  for (const b of axis)
    for (const g of axis)
      for (const r of axis) {
        let rgb = mulMat3Vec(toPro, [r, g, b]).map(bound) as Pixel;
        if (hue) rgb = hue(rgb);
        if (ev) rgb = rgb.map((c) => bound(c * 2 ** ev)) as Pixel;
        if (look) rgb = look(rgb);
        if (curve) rgb = curve(rgb);
        for (const c of mulMat3Vec(fromPro, rgb)) {
          if (range) {
            valid(Number.isFinite(c) && Math.abs(c) <= 1e12);
            view.setFloat32(p, c, true);
            p += 4;
          } else data[p++] = Math.round(255 * encodeTrcChannel(c, space.trc));
        }
        if (!range) data[p++] = 255;
      }
  return {
    name: (ifd.text(50936) || name).slice(0, 100),
    amount: 100,
    data: packRawAsset(data),
    dcp: transform ? 'sensor' : 'rgb',
    ...(triple ? { weights } : {}),
    ...(range ? { hdr: { ...range, working: workingId } } : {}),
  };
}
