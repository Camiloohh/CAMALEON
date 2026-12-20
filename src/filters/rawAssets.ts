import { deflateSync, inflateSync } from 'fflate';
import { base64ToUint8Array, uint8ArrayToBase64 } from '../utils/colorManagement/colorSettingsStore';

export interface SubjectMap {
  label: string;
  width: number;
  height: number;
  // Visible portion of the layer expressed in its own normalized coordinates.
  rect: [number, number, number, number];
  data: string;
}

export const PROFILE_SIZE = 17;
export interface CameraProfile {
  dcp?: 'sensor' | 'rgb';
  name: string;
  data: string;
  amount: number;
}

export function packRawAsset(bytes: Uint8Array) {
  return uint8ArrayToBase64(deflateSync(bytes, { level: 3 }));
}

// Fixed output budget for untrusted projects. Reuse decoded maps between slider edits.
const recent = new Map<string, Uint8Array>();
export function unpackRawAsset(data: string, length: number) {
  if (!data || typeof data !== 'string' || data.length > length * 2 + 100 || length > 1024 ** 2) return;
  const prev = recent.get(data);
  if (prev) return prev.length === length ? prev : undefined;
  const bytes = base64ToUint8Array(data);
  if (!bytes) return;
  try {
    const output = inflateSync(bytes, { out: new Uint8Array(length + 1) });
    if (output.length !== length) return;
    if (recent.size >= 8) recent.delete(recent.keys().next().value!);
    recent.set(data, output);
    return output;
  } catch {
    return;
  }
}

export function readSubject(value: unknown): SubjectMap | undefined {
  const m = value as SubjectMap;
  if (
    !m ||
    typeof m.label !== 'string' ||
    ![m.width, m.height].every((n) => Number.isInteger(n) && n > 0 && n <= 1024) ||
    !Array.isArray(m.rect) ||
    m.rect.length !== 4 ||
    !m.rect.every((n) => Number.isFinite(n) && Math.abs(n) <= 4) ||
    m.rect[2] <= 0 ||
    m.rect[3] <= 0 ||
    !unpackRawAsset(m.data, m.width * m.height)
  )
    return;
  return { label: m.label.slice(0, 80), width: m.width, height: m.height, rect: m.rect, data: m.data };
}

export function subjectSampler(m: SubjectMap) {
  const pixels = unpackRawAsset(m.data, m.width * m.height)!;
  const [left, top, width, height] = m.rect;
  const pixel = (x: number, y: number) =>
    pixels[Math.max(0, Math.min(m.height - 1, y)) * m.width + Math.max(0, Math.min(m.width - 1, x))];
  return (u: number, v: number) => {
    const x = (u - left) / width,
      y = (v - top) / height;
    if (x < 0 || x > 1 || y < 0 || y > 1) return 0;
    const px = x * m.width - 0.5,
      py = y * m.height - 0.5;
    const ix = Math.floor(px),
      iy = Math.floor(py),
      a = px - ix,
      b = py - iy;
    return (
      ((pixel(ix, iy) * (1 - a) + pixel(ix + 1, iy) * a) * (1 - b) +
        (pixel(ix, iy + 1) * (1 - a) + pixel(ix + 1, iy + 1) * a) * b) /
      255
    );
  };
}

export function readCameraProfile(value: unknown): CameraProfile | undefined {
  const p = value as CameraProfile;
  if (typeof p?.name !== 'string' || !unpackRawAsset(p.data, PROFILE_SIZE ** 3 * 4)) return;
  return {
    name: p.name.slice(0, 100),
    ...(p.dcp === 'sensor' || p.dcp === 'rgb' ? { dcp: p.dcp } : {}),
    data: p.data,
    amount: Number.isFinite(p.amount) ? Math.max(0, Math.min(100, p.amount)) : 100,
  };
}

// LittleCMS tables are red-fastest, like the existing WebGL color cube.
export function cameraTransform(p: CameraProfile) {
  const lut = unpackRawAsset(p.data, PROFILE_SIZE ** 3 * 4)!;
  const n = PROFILE_SIZE;
  const scale = (n - 1) / 255;
  const index = (v: number) => Math.min(n - 2, Math.floor(v * scale));
  return (r: number, g: number, b: number): [number, number, number] => {
    const x = index(r),
      y = index(g),
      z = index(b);
    const ax = r * scale - x,
      ay = g * scale - y,
      az = b * scale - z;
    const row = (i: number) => lut[i] * (1 - ax) + lut[i + 4] * ax;
    const plane = (i: number) => row(i) * (1 - ay) + row(i + n * 4) * ay;
    const base = (x + n * (y + n * z)) * 4;
    const channel = (v: number, i: number) =>
      Math.round(v + ((plane(i) * (1 - az) + plane(i + n * n * 4) * az - v) * p.amount) / 100);
    return [channel(r, base), channel(g, base + 1), channel(b, base + 2)];
  };
}
