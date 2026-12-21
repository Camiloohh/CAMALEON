import {
  BUILTIN_COLOR_PROFILES,
  decodeTrcChannel,
  encodeTrcChannel,
  isBuiltinProfileId,
} from '../utils/colorManagement/iccProfiles';
import type { BuiltinColorProfileId } from '../utils/colorManagement/types';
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
  hdr?: { working: BuiltinColorProfileId; hint: number; compress: boolean };
  weights?: [number, number, number];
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

const floatCache = new WeakMap<Uint8Array, Float32Array>();
function floatCube(data: string) {
  const bytes = unpackRawAsset(data, PROFILE_SIZE ** 3 * 12);
  if (!bytes) return;
  const cached = floatCache.get(bytes);
  if (cached) return cached;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const values = new Float32Array(bytes.byteLength / 4);
  for (let i = 0; i < values.length; i++) {
    const v = view.getFloat32(i * 4, true);
    if (!Number.isFinite(v) || Math.abs(v) > 1e12) return;
    values[i] = v;
  }
  floatCache.set(bytes, values);
  return values;
}
export function readCameraProfile(value: unknown): CameraProfile | undefined {
  const p = value as CameraProfile;
  if (typeof p?.name !== 'string') return;
  const { hdr, weights } = p;
  if (hdr) {
    if (!isBuiltinProfileId(hdr.working) || !Number.isFinite(hdr.hint) || hdr.hint < 0 || !floatCube(p.data))
      return;
  } else if (!unpackRawAsset(p.data, PROFILE_SIZE ** 3 * 4)) return;
  if (
    weights &&
    (!Array.isArray(weights) ||
      weights.length !== 3 ||
      !weights.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) ||
      Math.abs(weights[0] + weights[1] + weights[2] - 1) > 1e-5)
  )
    return;
  return {
    name: p.name.slice(0, 100),
    ...(hdr ? { hdr: { working: hdr.working, hint: hdr.hint, compress: hdr.compress !== false } } : {}),
    ...(weights ? { weights } : {}),
    ...(p.dcp === 'sensor' || p.dcp === 'rgb' ? { dcp: p.dcp } : {}),
    data: p.data,
    amount: Number.isFinite(p.amount) ? Math.max(0, Math.min(100, p.amount)) : 100,
  };
}

// LittleCMS tables are red-fastest, like the existing WebGL color cube.
type Color = [number, number, number];
function trilinear(lut: Uint8Array | Float32Array, stride: 3 | 4) {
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
    const row = (i: number) => lut[i] * (1 - ax) + lut[i + stride] * ax;
    const plane = (i: number) => row(i) * (1 - ay) + row(i + n * stride) * ay;
    const base = (x + n * (y + n * z)) * stride;
    const channel = (i: number) => plane(i) * (1 - az) + plane(i + n * n * stride) * az;
    return [channel(base), channel(base + 1), channel(base + 2)];
  };
}

export function linearProfileTransform(p: CameraProfile, gains: Color = [1, 1, 1]) {
  const lut = floatCube(p.data);
  if (!lut || !p.hdr) throw new Error('Tabla HDR no válida.');
  const sample = trilinear(lut, 3);
  const trc = BUILTIN_COLOR_PROFILES[p.hdr.working].trc;
  const mix = p.amount / 100;
  const channel = (v: number, mapped: number, k: number) =>
    ((1 - mix) * decodeTrcChannel(v / 255, trc) + mix * mapped) * gains[k];
  return (r: number, g: number, b: number): Color => {
    const rgb = sample(r, g, b);
    return [channel(r, rgb[0], 0), channel(g, rgb[1], 1), channel(b, rgb[2], 2)];
  };
}

// The DCP cube covers code values through reference white. Sample relative
// chromaticity for brighter inputs and restore their scene intensity.
export function sceneProfileTransform(p: CameraProfile, gains?: Color) {
  const apply = linearProfileTransform(p, gains);
  const trc = BUILTIN_COLOR_PROFILES[p.hdr!.working].trc;
  return (r: number, g: number, b: number): Color => {
    const peak = Math.max(1, r, g, b);
    const code = (v: number) => 255 * encodeTrcChannel(v / peak, trc);
    const rgb = apply(code(r), code(g), code(b));
    return [rgb[0] * peak, rgb[1] * peak, rgb[2] * peak];
  };
}

export const highlightScale = (peak: number) =>
  peak > 0.75 ? (0.75 + (0.25 * (peak - 0.75)) / (peak - 0.5)) / peak : 1;

export function cameraTransform(p: CameraProfile, gains?: Color) {
  if (p.hdr) {
    const linear = linearProfileTransform(p, gains);
    const { working, compress } = p.hdr;
    const trc = BUILTIN_COLOR_PROFILES[working].trc;
    return (r: number, g: number, b: number): Color => {
      const rgb = linear(r, g, b);
      // SDR view only. A smooth shoulder above 75% retains highlight hue.
      const peak = Math.max(...rgb);
      const scale =
        p.amount > 0 && compress ? highlightScale(peak) : 1;
      return rgb.map((c) => Math.round(255 * encodeTrcChannel(c * scale, trc))) as Color;
    };
  }
  const sample = trilinear(unpackRawAsset(p.data, PROFILE_SIZE ** 3 * 4)!, 4);
  const mix = (x: number, y: number) => Math.round(x + ((y - x) * p.amount) / 100);
  return (r: number, g: number, b: number): Color => {
    const rgb = sample(r, g, b);
    return [mix(r, rgb[0]), mix(g, rgb[1]), mix(b, rgb[2])];
  };
}
