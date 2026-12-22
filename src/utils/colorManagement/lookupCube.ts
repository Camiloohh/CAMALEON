import { base64ToUint8Array } from './colorSettingsStore';

// RGB, red changes fastest. Row zero in the GPU texture is reserved for curves.
export const CUBE_EDGE = 17;
export const CUBE_TEX_ROWS = Math.ceil(CUBE_EDGE ** 3 / 256);
const cache = new WeakMap<object, { key: string; bytes: Uint8Array }>();

export function lookupCube(data: { lookupRGB?: string }) {
  const key = data.lookupRGB;
  const size = CUBE_EDGE ** 3 * 3;
  if (!key || key.length !== Math.ceil(size / 3) * 4) return;
  const old = cache.get(data);
  if (old?.key === key) return old.bytes;
  const bytes = base64ToUint8Array(key);
  if (bytes?.length !== size) return;
  cache.set(data, { key, bytes });
  return bytes;
}

export function applyCubePixel(cube: Uint8Array, pixels: Uint8ClampedArray, i: number) {
  const n = CUBE_EDGE;
  const scale = (n - 1) / 255;
  const r = pixels[i] * scale,
    g = pixels[i + 1] * scale,
    b = pixels[i + 2] * scale;
  const x = Math.min(n - 2, Math.floor(r)),
    y = Math.min(n - 2, Math.floor(g)),
    z = Math.min(n - 2, Math.floor(b));
  const u = r - x,
    v = g - y,
    w = b - z;
  const offset = 3 * (x + n * (y + n * z));
  for (let c = 0; c < 3; c++) {
    const a = offset + c,
      d = a + n * 3,
      e = a + n * n * 3,
      f = e + n * 3;
    const low = (cube[a] * (1 - u) + cube[a + 3] * u) * (1 - v) + (cube[d] * (1 - u) + cube[d + 3] * u) * v;
    const high = (cube[e] * (1 - u) + cube[e + 3] * u) * (1 - v) + (cube[f] * (1 - u) + cube[f + 3] * u) * v;
    pixels[i + c] = low * (1 - w) + high * w;
  }
}
