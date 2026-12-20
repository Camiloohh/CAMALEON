import type { profileIfd } from '../utils/codecs/profileIfd';
import { observer, isotemperature } from './illuminantData';

export type White = [number, number];
export type Weights = [number, number, number];
const d55: White = [0.33242, 0.34743],
  d75: White = [0.29902, 0.31485],
  tungsten: White = [0.44757, 0.40745];
export const d65: White = [0.31271, 0.32902],
  d50: White = [0.34567, 0.3585];
const standardLights: Record<number, White> = {
  1: d55,
  2: [0.37208, 0.37529],
  3: tungsten,
  4: d55,
  9: d55,
  10: d65,
  11: d75,
  12: [0.3131, 0.33727],
  13: [0.34588, 0.35875],
  14: [0.37417, 0.37281],
  15: [0.4091, 0.3943],
  16: [0.44018, 0.40329],
  17: tungsten,
  18: [0.348483, 0.351747],
  19: [0.310061, 0.31615],
  20: d55,
  21: d65,
  22: d75,
  23: d50,
  24: [0.4234, 0.399],
};
function check(ok: boolean): asserts ok {
  if (!ok) throw new Error('Iluminantes DCP incompletos o no válidos.');
}

export function readLight(ifd: ReturnType<typeof profileIfd>, i: number): White | undefined {
  const code = ifd.numbers([50778, 50779, 52529][i], 1, [3])[0];
  if (code !== 255) return standardLights[code];
  const block = ifd.block(52533 + i, 22 + 8 * 65536);
  const kind = block.short(0);
  if (kind === 0) {
    check(block.size === 18);
    const x = block.rational(2),
      y = block.rational(10);
    check(x > 0 && y > 0 && x + y <= 1);
    return [x, y];
  }
  const count = block.long(2),
    start = block.rational(6),
    step = block.rational(14);
  check(kind === 1 && count >= 2 && block.size === 22 + 8 * count && start > 0 && step > 0);
  const sample = (k: number) => block.rational(22 + 8 * k);
  const sum = [0, 0, 0],
    unit = [0, 0, 0];
  for (let j = 0; j < observer.length; j++) {
    const position = Math.min(count - 1, Math.max(0, (j + 360 - start) / step));
    const low = Math.min(count - 2, Math.floor(position)),
      t = position - low;
    const power = sample(low) * (1 - t) + sample(low + 1) * t;
    for (let c = 0; c < 3; c++) {
      unit[c] += observer[j][c];
      sum[c] += power * observer[j][c];
    }
  }
  const [x, y, z] = sum.map((v, c) => v / unit[c]);
  check(x > 0 && y > 0 && z > 0);
  return [x / (x + y + z), y / (x + y + z)];
}

// Robertson interpolation in 1960 UCS. The DNG SDK uses tint / 200 and
// reciprocal temperature * 1500 when measuring distance between illuminants.
function coordinates([x, y]: White): White {
  const denom = 1.5 - x + 6 * y,
    u = (2 * x) / denom,
    v = (3 * y) / denom;
  let previous = 0;
  for (let i = 1; i < isotemperature.length; i++) {
    const [m, pu, pv, slope] = isotemperature[i];
    const norm = Math.hypot(1, slope);
    const distance = (v - pv - slope * (u - pu)) / norm;
    if (distance <= 0 || i === isotemperature.length - 1) {
      const [m0, u0, v0, s0] = isotemperature[i - 1];
      const t = i === 1 ? 1 : previous / (previous - Math.min(0, distance) || 1);
      const du = (1 - t) / Math.hypot(1, s0) + t / norm,
        dv = ((1 - t) * s0) / Math.hypot(1, s0) + (t * slope) / norm;
      const offset = ((u - u0 - t * (pu - u0)) * du + (v - v0 - t * (pv - v0)) * dv) / Math.hypot(du, dv);
      return [(m0 + t * (m - m0)) * 0.0015, -15 * offset];
    }
    previous = distance;
  }
  throw new Error('Blanco DCP inválido.');
}

export function illuminantWeights(target: White, lights: White[]): Weights {
  if (lights.length < 2) return [1, 0, 0];
  const [m, tint] = coordinates(target);
  const coords = lights.map(coordinates);
  if (coords.length === 2) {
    const span = coords[1][0] - coords[0][0];
    const w = span ? Math.min(1, Math.max(0, (m - coords[0][0]) / span)) : 0;
    return [1 - w, w, 0];
  }
  check(lights.length === 3 && new Set(lights.map((p) => p.join(','))).size === 3);
  const raw = coords.map(([x, y]) => 1 / ((m - x) ** 2 + (tint - y) ** 2 + 1e-8));
  const sum = raw.reduce((a, b) => a + b, 0);
  const smooth = raw.map((v) => {
    const x = v / sum;
    return Math.max(0, (x * x * (3 - 2 * x) - 0.02) / 0.98);
  });
  const total = smooth.reduce((a, b) => a + b, 0);
  return smooth.map((v) => v / total) as Weights;
}
