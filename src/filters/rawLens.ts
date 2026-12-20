export type LensRow = [number, number, number, number];
export type LensEntry = [string, number, number, LensRow[]];
export interface LensProfile {
  lcp?: LcpData;
  name: string;
  camera: string;
  cameraCrop: number;
  crop: number;
  aspect: number;
  focal: number;
  a: number;
  b: number;
  c: number;
  amount: number;
}

export function readLensProfile(value: unknown): LensProfile | undefined {
  const p = value as LensProfile;
  if (
    typeof p?.name !== 'string' ||
    (p.lcp !== undefined && !validLcp(p.lcp)) ||
    typeof p.camera !== 'string' ||
    ![p.crop, p.cameraCrop].every((n) => Number.isFinite(n) && n >= 0.3 && n <= 30) ||
    ![p.a, p.b, p.c].every((n) => Number.isFinite(n) && Math.abs(n) <= 1) ||
    !(p.aspect >= 1 && p.aspect <= 3 && Number.isFinite(p.aspect)) ||
    !(p.focal > 0 && p.focal < 5000 && Number.isFinite(p.focal))
  )
    return;
  return {
    ...(p.lcp
      ? {
          lcp: {
            rows: p.lcp.rows,
            vignette: p.lcp.vignette,
            fisheye: p.lcp.fisheye,
            chromatic: p.lcp.chromatic,
          },
        }
      : {}),
    name: p.name.slice(0, 180),
    camera: p.camera.slice(0, 100),
    crop: p.crop,
    cameraCrop: p.cameraCrop,
    aspect: p.aspect,
    focal: p.focal,
    a: p.a,
    b: p.b,
    c: p.c,
    amount: Number.isFinite(p.amount) ? Math.max(0, Math.min(100, p.amount)) : 100,
  };
}

export function calibrateLens(
  [name, crop, aspect, rows]: LensEntry,
  mm: number,
  camera = '',
  cameraCrop = crop
): LensProfile {
  const focal = Math.min(rows.at(-1)![0], Math.max(rows[0][0], mm));
  const upper = rows.findIndex((row) => row[0] >= focal);
  const lo = rows[Math.max(0, upper - 1)],
    hi = rows[upper];
  const fraction = (focal - lo[0]) / (hi[0] - lo[0] || 1);
  const mix = (i: number) => lo[i] + fraction * (hi[i] - lo[i]);
  return { name, crop, aspect, camera, cameraCrop, focal, a: mix(1), b: mix(2), c: mix(3), amount: 100 };
}

// mm, normalized fx/fy, center, radial k1..3, tangential x/y,
// followed by the vignette frame and its three radial coefficients.
// The final fields describe the green reference frame, red/blue offsets and availability.
type Frame = [number, number, number, number];
export type LcpRow = [
  number,
  ...Frame,
  number,
  number,
  number,
  number,
  number,
  ...Frame,
  number,
  number,
  number,
  ...number[],
];
type LcpData = { rows: LcpRow[]; vignette: number; fisheye: boolean; chromatic: number };
function validLcp(data: LcpData) {
  const rows = data?.rows;
  return (
    Array.isArray(rows) &&
    rows.length > 0 &&
    rows.length <= 256 &&
    typeof data.fisheye === 'boolean' &&
    Number.isFinite(data.chromatic) &&
    data.chromatic >= 0 &&
    data.chromatic <= 100 &&
    Number.isFinite(data.vignette) &&
    data.vignette >= 0 &&
    data.vignette <= 100 &&
    rows.every(
      (r, i) =>
        Array.isArray(r) &&
        r.length === 42 &&
        r[0] > (rows[i - 1]?.[0] ?? 0) &&
        r[0] < 5000 &&
        r.every(
          (v, j) =>
            Number.isFinite(v) &&
            (j === 0 ||
              ([1, 2, 10, 11, 17, 18, 21, 22, 31, 32].includes(j)
                ? v >= 0.01 && v < 200
                : [3, 4, 12, 13, 19, 20, 23, 24, 33, 34].includes(j)
                  ? v >= 0 && v <= 1
                  : Math.abs(v) <= 10000))
        )
    )
  );
}

function lcpMapping(data: LcpData, mm: number, amount: number, w: number, h: number) {
  const rows = data.rows;
  const upper = rows.findIndex((r) => r[0] >= mm);
  const hi = upper < 0 ? rows.at(-1)! : rows[upper],
    lo = upper <= 0 ? hi : rows[upper - 1];
  const t = hi === lo ? 0 : Math.log(mm / lo[0]) / Math.log(hi[0] / lo[0]);
  const r = lo.map((x, i) => x + (hi[i] - x) * t);
  const d = Math.max(w, h);
  function frame(i: number): [number, number, number, number] {
    return w >= h
      ? [r[i + 2], r[i + 3], (r[i] * d) / w, (r[i + 1] * d) / h]
      : [r[i + 3], 1 - r[i + 2], (r[i + 1] * d) / w, (r[i] * d) / h];
  }
  const base = frame(1),
    vig = frame(10);
  const [cx, cy, fx, fy] = base;
  const tx = w >= h ? r[8] : r[9],
    ty = w >= h ? r[9] : -r[8];
  const a = r[5] * amount,
    b = r[6] * amount,
    c = r[7] * amount;
  const tangent: [number, number] = [tx * amount, ty * amount];
  const falloff: [number, number, number, number] = [r[14], r[15], r[16], data.vignette / 100];
  const fish = data.fisheye ? amount : 0;
  const ref = frame(17),
    strength = data.chromatic / 100;
  function channel(i: number) {
    const target = frame(i);
    const coefficients: Frame = [r[i + 4], r[i + 5], r[i + 6], r[i + 9]];
    const offset: [number, number] = w >= h ? [r[i + 7], r[i + 8]] : [r[i + 8], -r[i + 7]];
    return { target, coefficients, offset };
  }
  const red = channel(21),
    blue = channel(31);
  function shift(u: number, v: number, band: 0 | 2) {
    const { target, coefficients: k, offset: o } = band === 0 ? red : blue;
    const x = (u - ref[0]) / ref[2],
      y = (v - ref[1]) / ref[3],
      s = x * x + y * y;
    const f = 1 + s * (k[0] + s * (k[1] + s * k[2])) + 2 * (x * o[0] + y * o[1]);
    return {
      x: u + strength * (target[0] + target[2] * k[3] * (x * f + s * o[0]) - u),
      y: v + strength * (target[1] + target[3] * k[3] * (y * f + s * o[1]) - v),
    };
  }
  let zoom = 1;
  function source(u: number, v: number) {
    if (u < 0 || u > 1 || v < 0 || v > 1) return { x: u, y: v };
    const x = (u - cx) / (zoom * fx),
      y = (v - cy) / (zoom * fy),
      s = x * x + y * y;
    if (fish) {
      const dx = ((u - cx) * w) / zoom,
        dy = ((v - cy) * h) / zoom;
      const radius = Math.hypot(dx, dy);
      if (!radius) return { x: cx, y: cy };
      const theta = Math.atan2(radius, Math.sqrt(fx * w * fy * h)),
        q = theta * theta;
      const factor = (theta * (1 + q * (r[5] + q * r[6]))) / radius;
      return {
        x: cx + dx * ((1 - fish) / w + fish * fx * factor),
        y: cy + dy * ((1 - fish) / h + fish * fy * factor),
      };
    }
    const f = 1 + s * (a + s * (b + s * c)) + 2 * (x * tangent[0] + y * tangent[1]);
    return { x: cx + fx * (x * f + tangent[0] * s), y: cy + fy * (y * f + tangent[1] * s) };
  }
  // Fit the corrected boundary, including off-center and tangential distortion.
  function fits() {
    for (let i = 0; i <= 48; i++)
      for (let j = 0; j < 4; j++) {
        const { x, y } = source(j < 2 ? j : i / 48, j < 2 ? i / 48 : j - 2);
        if (x < -1e-7 || x > 1.0000001 || y < -1e-7 || y > 1.0000001) return false;
      }
    return true;
  }
  if (!fits()) {
    let min = 1,
      max = 4;
    for (let i = 0; i < 14; i++) {
      zoom = (min + max) / 2;
      if (fits()) max = zoom;
      else min = zoom;
    }
    zoom = max;
  }
  function gain(u: number, v: number) {
    const s = ((u - vig[0]) / vig[2]) ** 2 + ((v - vig[1]) / vig[3]) ** 2;
    const light = 1 + s * (r[14] + s * (r[15] + s * r[16]));
    return 1 + falloff[3] * (1 / Math.max(0.125, light) - 1);
  }
  return {
    a,
    b,
    c,
    k: 1,
    zoom,
    source,
    gain,
    lcp: { base, vig, falloff, tangent, fish, ref, red, blue, strength, shift },
    project(x: number, y: number) {
      let u = x,
        v = y;
      for (let i = 0; i < 12; i++) {
        const pt = source(u, v);
        u = Math.max(0, Math.min(1, u + (x - pt.x) * zoom));
        v = Math.max(0, Math.min(1, v + (y - pt.y) * zoom));
      }
      return { x: u, y: v };
    },
  };
}

// Lensfun PTLens inverse sampling. Radius is normalized to half the short side
// of the calibration frame. Limit extrapolation beyond the measured image circle.
export function lensMapping(p: LensProfile, width: number, height: number) {
  if (p.lcp) return lcpMapping(p.lcp, p.focal, p.amount / 100, width, height);
  const diagonal = Math.hypot(p.aspect, 1);
  const maxRadius = Math.min(1, p.crop / p.cameraCrop) * diagonal;
  const scale = (2 * maxRadius) / Math.hypot(width, height);
  const a = (p.a * p.amount) / 100,
    b = (p.b * p.amount) / 100,
    c = (p.c * p.amount) / 100;
  const factor = (r: number) => ((a * r + b) * r + c) * r + 1 - a - b - c;
  // Fit the corrected image inside the layer without introducing empty corners.
  let zoom = 1;
  for (let i = 0; i <= 128; i++) zoom = Math.max(zoom, factor((maxRadius * i) / 128));
  const k = scale / zoom;
  return {
    a,
    b,
    c,
    k,
    zoom,
    lcp: undefined,
    source(u: number, v: number) {
      const f = this.sample(u, v);
      return { x: 0.5 + (u - 0.5) * f, y: 0.5 + (v - 0.5) * f };
    },
    gain: () => 1,
    // Project a source-space mask pin back to its corrected position along the same ray.
    project(x: number, y: number) {
      const dx = x - 0.5,
        dy = y - 0.5;
      let lo = 1,
        hi = Math.min(2, 0.5 / Math.max(Math.abs(dx), Math.abs(dy)));
      for (let j = 0; j < 20; j++) {
        const t = (lo + hi) / 2;
        if (t * this.sample(0.5 + dx * t, 0.5 + dy * t) < 1) lo = t;
        else hi = t;
      }
      return { x: 0.5 + dx * lo, y: 0.5 + dy * lo };
    },
    sample(x: number, y: number) {
      if (x < 0 || y < 0 || x > 1 || y > 1) return 1;
      const r = Math.hypot((x - 0.5) * width, (y - 0.5) * height) * k;
      return Math.max(0.5, Math.min(1, factor(r) / zoom));
    },
  };
}

// Required source overlap when zooming or exporting in bands.
export function lensPadding(
  filters: ReadonlyArray<{ enabled?: boolean; opacity?: number; data?: unknown }> | undefined,
  width: number,
  height: number
) {
  let edge = 0;
  for (const f of filters ?? []) {
    if (f.enabled === false || f.opacity === 0) continue;
    const d = f.data as { type?: string; lensProfile?: LensProfile };
    if (d?.type !== 'camera-raw' || !d.lensProfile || !(d.lensProfile.amount || d.lensProfile.lcp?.chromatic))
      continue;
    const profile = readLensProfile(d.lensProfile);
    if (!profile) continue;
    const map = lensMapping(profile, width, height);
    let max = 0;
    if (map.lcp) {
      for (let j = 0; j <= 32; j++)
        for (let i = 0; i <= 32; i++) {
          const x = i / 32,
            y = j / 32,
            pt = map.source(x, y);
          max = Math.max(max, Math.abs(x - pt.x), Math.abs(y - pt.y));
          if (map.lcp.strength)
            for (const band of [0, 2] as const) {
              const point = map.lcp.shift(pt.x, pt.y, band);
              max = Math.max(max, Math.abs(x - point.x), Math.abs(y - point.y));
            }
        }
    } else
      for (let i = 1; i <= 128; i++) {
        const r = i / 256;
        max = Math.max(max, r * (1 - map.sample(0.5 + r, 0.5 + r)));
      }
    edge += Math.ceil(Math.max(width, height) * Math.min(max, 1)) + 2;
  }
  return edge;
}
