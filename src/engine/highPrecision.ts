import {
  BUILTIN_COLOR_PROFILES as spaces,
  decodeTrcChannel,
  encodeTrcChannel,
  normalizeBuiltinProfileId,
  mulMat3,
  mulMat3Vec,
} from '../utils/colorManagement/iccProfiles';
import type { BuiltinColorProfileId } from '../utils/colorManagement/types';
import type { TiledSurface } from './TiledSurface';

export type Depth = 8 | 16 | 32;
export type Samples = Uint16Array | Float32Array;
export type RGB = [number, number, number];
export interface NativeChange {
  key: number;
  before?: Samples;
  after?: Samples;
}
export const clip = (v: number) => Math.max(0, Math.min(1, v));
export const profiles: BuiltinColorProfileId[] = ['srgb', 'display-p3', 'adobe-rgb', 'prophoto-rgb', 'rec709'];
export function rgbMatrix(src: string, dst: string) {
  return mulMat3(
    spaces[normalizeBuiltinProfileId(dst)].xyzD50ToRgb,
    spaces[normalizeBuiltinProfileId(src)].rgbToXyzD50
  );
}
export function previewValue(value: number, c: number, id: BuiltinColorProfileId, float: boolean) {
  return Math.round(
    255 * (float ? (c === 3 ? clip(value) : encodeTrcChannel(value, spaces[id].trc)) : value / 65535)
  );
}
export function linearAt(buf: Samples | Uint8ClampedArray, i: number, c: number, id: BuiltinColorProfileId) {
  if (buf instanceof Float32Array) return buf[i + c];
  const x = buf[i + c] / (buf instanceof Uint16Array ? 65535 : 255);
  return c === 3 ? x : decodeTrcChannel(x, spaces[id].trc);
}
export function putLinear(buf: Samples, i: number, c: number, x: number, id: BuiltinColorProfileId) {
  buf[i + c] =
    buf instanceof Float32Array
      ? x
      : Math.round(65535 * (c === 3 ? clip(x) : encodeTrcChannel(x, spaces[id].trc)));
}
export function convertSamples(
  src: Samples,
  depth: 16 | 32,
  from: BuiltinColorProfileId,
  to: BuiltinColorProfileId
) {
  if (from === to && src instanceof Float32Array === (depth === 32)) return src;
  const out = depth === 32 ? new Float32Array(src.length) : new Uint16Array(src.length);
  const matrix = from === to ? null : rgbMatrix(from, to);
  for (let i = 0; i < src.length; i += 4) {
    const rgb: RGB = [linearAt(src, i, 0, from), linearAt(src, i, 1, from), linearAt(src, i, 2, from)];
    const result = matrix ? mulMat3Vec(matrix, rgb) : rgb;
    for (let c = 0; c < 3; c++) putLinear(out, i, c, result[c], to);
    putLinear(out, i, 3, linearAt(src, i, 3, from), to);
  }
  return out;
}

// Native tiles are immutable between commits and shared by clones. The byte
// surface is a compatibility view for existing tools, never the HDR master.
export class PrecisionPlane {
  readonly tiles = new Map<number, Samples>();
  private cache = new Map<
    number,
    { version: number; bytes: Uint8ClampedArray; native?: Samples; result: Samples }
  >();
  constructor(
    readonly depth: 16 | 32,
    readonly profile: BuiltinColorProfileId
  ) {}
  allocate(n: number): Samples {
    return this.depth === 32 ? new Float32Array(n) : new Uint16Array(n);
  }
  clone() {
    const copy = new PrecisionPlane(this.depth, this.profile);
    for (const [key, pixels] of this.tiles) copy.tiles.set(key, pixels);
    return copy;
  }
  set(key: number, values?: Samples) {
    this.cache.delete(key);
    if (values) this.tiles.set(key, values);
    else this.tiles.delete(key);
  }
  // Only replace channels actually changed by a byte-only tool. Undo can
  // restore the previous samples even when its preview delta was compressed.
  resolve(surface: TiledSurface, key: number, bytes: Uint8ClampedArray) {
    const native = this.tiles.get(key);
    const version = surface.tileVersions.get(key) ?? 0;
    const cached = this.cache.get(key);
    if (cached && cached.version === version && cached.bytes === bytes && cached.native === native)
      return cached.result;
    let out = native ?? this.allocate(bytes.length);
    for (let i = 0; i < bytes.length; i++) {
      const c = i % 4;
      if (native && previewValue(native[i], c, this.profile, this.depth === 32) === bytes[i]) continue;
      if (out === native) out = native.slice();
      out[i] =
        this.depth === 16
          ? bytes[i] * 257
          : c === 3
            ? bytes[i] / 255
            : decodeTrcChannel(bytes[i] / 255, spaces[this.profile].trc);
    }
    this.cache.set(key, { version, bytes, native, result: out });
    return out;
  }
  install(surface: TiledSurface, key: number, values: Samples) {
    const bytes = new Uint8ClampedArray(values.length);
    for (let i = 0; i < values.length; i++) {
      if (!Number.isFinite(values[i])) throw new Error('Muestra HDR no válida.');
      bytes[i] = previewValue(values[i], i % 4, this.profile, this.depth === 32);
    }
    this.set(key, values);
    surface.tiles.set(key, bytes);
    surface.markTileDirty(key);
    this.cache.set(key, { version: surface.tileVersions.get(key)!, bytes, native: values, result: values });
  }
}

export function loadSamples(s: TiledSurface, src: Samples, space: string) {
  if (s.channels !== 4 || src.length !== s.width * s.height * 4)
    throw new Error('Dimensiones RGB incompatibles.');
  const plane = new PrecisionPlane(src instanceof Float32Array ? 32 : 16, normalizeBuiltinProfileId(space));
  s.precision = plane;
  for (const hit of s.getTilesInRect(0, 0, s.width, s.height)) {
    const block = plane.allocate(hit.width * hit.height * 4);
    for (let y = 0; y < hit.height; y++) {
      const start = ((y + hit.y) * s.width + hit.x) * 4;
      block.set(src.subarray(start, start + hit.width * 4), y * hit.width * 4);
    }
    plane.install(s, hit.key, block);
  }
}
export function changePrecision(s: TiledSurface, depth: Depth, space: string, convert = false) {
  const id = normalizeBuiltinProfileId(space);
  const prev = s.precision;
  if (depth === 8) {
    s.precision = undefined;
    return;
  }
  if (prev?.depth === depth && prev.profile === id) return;
  const target = new PrecisionPlane(depth, id);
  for (const [key, bytes] of s.tiles) {
    if (prev) {
      const values = convertSamples(prev.resolve(s, key, bytes), depth, convert ? prev.profile : id, id);
      target.install(s, key, values);
    } else target.set(key, target.resolve(s, key, bytes));
  }
  s.precision = target;
}

export function installSource(
  s: TiledSurface,
  rgba: Uint8ClampedArray,
  doc: import('../types/editor').DocumentSettings,
  decoded?: import('../utils/decodeColorManagedRgba').DecodedColorManagedResult
) {
  const depth = doc.bitDepth ?? 8;
  const id = normalizeBuiltinProfileId(doc.workingProfile ?? doc.colorSpace);
  if (depth !== 8 && decoded?.samples) {
    const from = normalizeBuiltinProfileId(decoded.sampleProfile ?? decoded.detectedSourceProfileId);
    loadSamples(s, convertSamples(decoded.samples, depth, from, id), id);
  } else {
    s.loadFromFullRgba(rgba);
    if (depth !== 8) changePrecision(s, depth, id);
  }
}
