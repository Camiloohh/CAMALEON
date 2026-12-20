export type LensRow = [number, number, number, number];
export type LensEntry = [string, number, number, LensRow[]];
export interface LensProfile {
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
    typeof p.camera !== 'string' ||
    ![p.crop, p.cameraCrop].every((n) => Number.isFinite(n) && n >= 0.3 && n <= 30) ||
    ![p.a, p.b, p.c].every((n) => Number.isFinite(n) && Math.abs(n) <= 1) ||
    !(p.aspect >= 1 && p.aspect <= 3 && Number.isFinite(p.aspect)) ||
    !(p.focal > 0 && p.focal < 5000 && Number.isFinite(p.focal))
  )
    return;
  return {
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

// Lensfun PTLens inverse sampling. Radius is normalized to half the short side
// of the calibration frame. Limit extrapolation beyond the measured image circle.
export function lensMapping(p: LensProfile, width: number, height: number) {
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
    if (d?.type !== 'camera-raw' || !d.lensProfile?.amount) continue;
    const map = lensMapping(d.lensProfile, width, height);
    let max = 0;
    for (let i = 1; i <= 128; i++) {
      const r = i / 256;
      max = Math.max(max, r * (1 - map.sample(0.5 + r, 0.5 + r)));
    }
    edge += Math.ceil(Math.max(width, height) * max) + 2;
  }
  return edge;
}
