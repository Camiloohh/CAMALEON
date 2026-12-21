import { PrecisionPlane, profiles } from '../engine/highPrecision';
/**
 * Camaleon v2 Sparse Tile Surface Binary Codec ("CTIL") & Incremental Encoding Cache.
 *
 * Stores ONLY non-uniform 256x256 tiles (skipping empty/defaultFill tiles), keeps 1-channel
 * masks at 1 byte/pixel (4x smaller than RGBA PNG), avoids canvas premultiplication loss,
 * and validates all bounds/payload lengths before decoding pixels.
 */
import { deflateSync, inflateSync } from 'fflate';
import { RgbaTuple, TILE_SIZE, TiledSurface } from '../engine/TiledSurface';
import { compressTileRgba, decompressTileRgba } from '../engine/tileDeltaCompression';

export const CTIL_MAGIC = [0x43, 0x54, 0x49, 0x4c] as const; // "CTIL"
export const CTIL_FORMAT_VERSION = 1;
export const CTIL_HEADER_BYTES = 28;
export const CTIL_INDEX_ENTRY_BYTES = 12;

export const CTIL_CODEC_RAW = 0;
export const CTIL_CODEC_PACKBITS32 = 1;
export const CTIL_CODEC_DEFLATE_RAW = 2;
export const CTIL_CODEC_PACKBITS8 = 3;

export type CtilCodec =
  | typeof CTIL_CODEC_RAW
  | typeof CTIL_CODEC_PACKBITS32
  | typeof CTIL_CODEC_DEFLATE_RAW
  | typeof CTIL_CODEC_PACKBITS8;

export interface CtilDimensionLimits {
  maxImageDimension: number;
  maxPixelsPerSurface: number;
}

export interface InspectedCtilHeader {
  width: number;
  height: number;
  channels: 1 | 4;
  tileSize: number;
  defaultFill: RgbaTuple;
  tileCount: number;
  cols: number;
  rows: number;
}

export interface EncodedTileChunk {
  tx: number;
  ty: number;
  key: number;
  codec: CtilCodec;
  payload: Uint8Array;
}

export interface TileEncodeJobInput {
  key: number;
  tx: number;
  ty: number;
  channels: 1 | 4;
  buffer: Uint8ClampedArray;
}

export interface TileEncodeJobResult {
  key: number;
  tx: number;
  ty: number;
  codec: CtilCodec;
  payload: Uint8Array;
}

export function isCtilFilePath(path: string | undefined): boolean {
  return Boolean(path && path.toLowerCase().endsWith('.tiles'));
}

export function isCtilMagic(bytes: Uint8Array): boolean {
  return (
    bytes.byteLength >= CTIL_HEADER_BYTES &&
    bytes[0] === CTIL_MAGIC[0] &&
    bytes[1] === CTIL_MAGIC[1] &&
    bytes[2] === CTIL_MAGIC[2] &&
    bytes[3] === CTIL_MAGIC[3]
  );
}

/**
 * Lossless 8-bit PackBits codec for 1-channel grayscale tiles & masks.
 */
export function compressTileGray8(src: Uint8ClampedArray | Uint8Array): Uint8Array {
  const len = src.byteLength;
  if (len === 0) return new Uint8Array(0);
  const out = new Uint8Array(len + Math.ceil(len / 128) + 4);
  let outPos = 0;
  let i = 0;

  while (i < len) {
    const val = src[i];
    let runLen = 1;
    const maxRun = Math.min(128, len - i);
    while (runLen < maxRun && src[i + runLen] === val) {
      runLen++;
    }
    if (runLen >= 3) {
      out[outPos++] = 257 - runLen; // 129..255
      out[outPos++] = val;
      i += runLen;
    } else {
      const litStart = i;
      let litLen = 1;
      const maxLit = Math.min(128, len - i);
      while (litLen < maxLit) {
        const cur = i + litLen;
        if (
          cur + 2 < len &&
          src[cur] === src[cur + 1] &&
          src[cur] === src[cur + 2]
        ) {
          break;
        }
        litLen++;
      }
      out[outPos++] = litLen - 1; // 0..127
      out.set(src.subarray(litStart, litStart + litLen), outPos);
      outPos += litLen;
      i += litLen;
    }
  }

  return out.subarray(0, outPos).slice();
}

export function decompressTileGray8(
  packed: Uint8Array,
  expectedBytes: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(expectedBytes);
  let inPos = 0;
  let outPos = 0;

  while (inPos < packed.length && outPos < expectedBytes) {
    const ctrl = packed[inPos++];
    if (ctrl <= 127) {
      const litLen = ctrl + 1;
      const copyLen = Math.min(litLen, expectedBytes - outPos, packed.length - inPos);
      out.set(packed.subarray(inPos, inPos + copyLen), outPos);
      inPos += litLen;
      outPos += copyLen;
    } else {
      if (inPos >= packed.length) break;
      const runLen = 257 - ctrl;
      const val = packed[inPos++];
      const endPos = Math.min(expectedBytes, outPos + runLen);
      out.fill(val, outPos, endPos);
      outPos = endPos;
    }
  }

  return out;
}

export function encodeSingleTilePayload(
  buf: Uint8ClampedArray | Uint8Array,
  channels: 1 | 4
): { codec: CtilCodec; payload: Uint8Array } {
  const rawView =
    buf instanceof Uint8Array
      ? buf
      : new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);

  try {
    const deflated = deflateSync(rawView, { level: 1 });
    if (deflated.byteLength < rawView.byteLength) {
      return { codec: CTIL_CODEC_DEFLATE_RAW, payload: deflated };
    }
  } catch {
    // Fall back to fast PackBits if deflate is unavailable
    const packed = channels === 1 ? compressTileGray8(rawView) : compressTileRgba(new Uint8ClampedArray(rawView.buffer, rawView.byteOffset, rawView.byteLength));
    if (packed.byteLength < rawView.byteLength) {
      return {
        codec: channels === 1 ? CTIL_CODEC_PACKBITS8 : CTIL_CODEC_PACKBITS32,
        payload: packed,
      };
    }
  }

  return { codec: CTIL_CODEC_RAW, payload: rawView.slice() };
}

export function decodeSingleTilePayload(
  payload: Uint8Array,
  codec: number,
  expectedBytes: number
): Uint8ClampedArray {
  if (codec === CTIL_CODEC_RAW) {
    const out = new Uint8ClampedArray(expectedBytes);
    out.set(payload.subarray(0, Math.min(expectedBytes, payload.byteLength)));
    return out;
  }
  if (codec === CTIL_CODEC_PACKBITS32) {
    return decompressTileRgba(payload, expectedBytes);
  }
  if (codec === CTIL_CODEC_PACKBITS8) {
    return decompressTileGray8(payload, expectedBytes);
  }
  if (codec === CTIL_CODEC_DEFLATE_RAW) {
    const inflated = inflateSync(payload, { out: new Uint8Array(expectedBytes) });
    if (inflated.byteLength === expectedBytes) {
      return new Uint8ClampedArray(inflated.buffer, inflated.byteOffset, inflated.byteLength);
    }
    const out = new Uint8ClampedArray(expectedBytes);
    out.set(inflated.subarray(0, Math.min(expectedBytes, inflated.byteLength)));
    return out;
  }
  throw new Error(`Códec de tile desconocido (${codec}).`);
}

export function assembleCtilContainer(
  width: number,
  height: number,
  channels: 1 | 4,
  defaultFill: RgbaTuple,
  encodedTiles: readonly EncodedTileChunk[]
): Uint8Array {
  const tileCount = encodedTiles.length;
  let totalPayloadBytes = 0;
  for (let i = 0; i < tileCount; i++) {
    totalPayloadBytes += encodedTiles[i].payload.byteLength;
  }

  const indexBytes = tileCount * CTIL_INDEX_ENTRY_BYTES;
  const out = new Uint8Array(CTIL_HEADER_BYTES + indexBytes + totalPayloadBytes);
  out[0] = CTIL_MAGIC[0];
  out[1] = CTIL_MAGIC[1];
  out[2] = CTIL_MAGIC[2];
  out[3] = CTIL_MAGIC[3];
  out[4] = CTIL_FORMAT_VERSION;
  out[5] = channels;

  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint16(6, TILE_SIZE, true);
  view.setUint32(8, width, true);
  view.setUint32(12, height, true);
  out[16] = defaultFill[0] & 0xff;
  out[17] = defaultFill[1] & 0xff;
  out[18] = defaultFill[2] & 0xff;
  out[19] = defaultFill[3] & 0xff;
  view.setUint32(20, tileCount, true);
  view.setUint32(24, 0, true);

  let indexOff = CTIL_HEADER_BYTES;
  let payloadOff = CTIL_HEADER_BYTES + indexBytes;

  for (let i = 0; i < tileCount; i++) {
    const t = encodedTiles[i];
    view.setUint16(indexOff, t.tx, true);
    view.setUint16(indexOff + 2, t.ty, true);
    out[indexOff + 4] = t.codec;
    out[indexOff + 5] = 0;
    out[indexOff + 6] = 0;
    out[indexOff + 7] = 0;
    view.setUint32(indexOff + 8, t.payload.byteLength, true);
    indexOff += CTIL_INDEX_ENTRY_BYTES;

    out.set(t.payload, payloadOff);
    payloadOff += t.payload.byteLength;
  }

  return out;
}

export function inspectCtilHeader(
  bytes: Uint8Array,
  limits: CtilDimensionLimits,
  label: string
): InspectedCtilHeader {
  if (!isCtilMagic(bytes)) {
    throw new Error(`El recurso "${label}" no tiene una cabecera válida de tiles Camaleon.`);
  }
  const version = bytes[4];
  if (version !== CTIL_FORMAT_VERSION && version !== 2) {
    throw new Error(`Versión de archivo de tiles no soportada (${version}) en "${label}".`);
  }
  const channels = bytes[5];
  if(version===2 && (channels!==4 || ![16,32].includes(bytes[24]) || !profiles[bytes[25]]))
    throw new Error('Cabecera de precisión CTIL no válida.');
  if (channels !== 1 && channels !== 4) {
    throw new Error(`Cantidad de canales inválida (${channels}) en "${label}".`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tileSize = view.getUint16(6, true);
  if (tileSize !== TILE_SIZE) {
    throw new Error(`Tamaño de tile no soportado (${tileSize}) en "${label}".`);
  }
  const width = view.getUint32(8, true);
  const height = view.getUint32(12, true);
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width < 1 ||
    height < 1 ||
    width > limits.maxImageDimension ||
    height > limits.maxImageDimension
  ) {
    throw new Error(
      `Las dimensiones de "${label}" (${width}x${height}px) exceden el límite permitido (${limits.maxImageDimension}px).`
    );
  }
  if (width * height > limits.maxPixelsPerSurface) {
    throw new Error(`La superficie de "${label}" excede el presupuesto máximo de píxeles.`);
  }

  const defaultFill: RgbaTuple = [bytes[16], bytes[17], bytes[18], bytes[19]];
  const tileCount = view.getUint32(20, true);
  const cols = Math.ceil(width / TILE_SIZE);
  const rows = Math.ceil(height / TILE_SIZE);
  if (tileCount > cols * rows) {
    throw new Error(`Conteo de tiles corrupto (${tileCount}) en "${label}".`);
  }
  if (bytes.byteLength < CTIL_HEADER_BYTES + tileCount * CTIL_INDEX_ENTRY_BYTES) {
    throw new Error(`Índice de tiles truncado en "${label}".`);
  }

  let payloadOff = CTIL_HEADER_BYTES + tileCount * CTIL_INDEX_ENTRY_BYTES;
  const seenKeys = new Set<number>();
  for (let i = 0; i < tileCount; i++) {
    const idxOff = CTIL_HEADER_BYTES + i * CTIL_INDEX_ENTRY_BYTES;
    const tx = view.getUint16(idxOff, true);
    const ty = view.getUint16(idxOff + 2, true);
    const codec = bytes[idxOff + 4];
    const payloadLen = view.getUint32(idxOff + 8, true);

    if (tx >= cols || ty >= rows) {
      throw new Error(`Coordenadas de tile fuera de rango (${tx},${ty}) en "${label}".`);
    }
    const key = ty * cols + tx;
    if (seenKeys.has(key)) {
      throw new Error(`Tile duplicado (${tx},${ty}) en "${label}".`);
    }
    seenKeys.add(key);

    if (
      codec !== CTIL_CODEC_RAW &&
      codec !== CTIL_CODEC_PACKBITS32 &&
      codec !== CTIL_CODEC_DEFLATE_RAW &&
      codec !== CTIL_CODEC_PACKBITS8
    ) {
      throw new Error(`Códec de tile inválido (${codec}) en "${label}".`);
    }
    if (payloadOff + payloadLen > bytes.byteLength) {
      throw new Error(`Datos de tile truncados en "${label}".`);
    }
    payloadOff += payloadLen;
  }
  if (payloadOff !== bytes.byteLength) {
    throw new Error(`Longitud inconsistente en contenedor de tiles "${label}".`);
  }

  return {
    width,
    height,
    channels,
    tileSize,
    defaultFill,
    tileCount,
    cols,
    rows,
  };
}

export function encodeTiledSurfaceBinarySync(surface: TiledSurface): Uint8Array {
  const chunks: EncodedTileChunk[] = [];
  for (const [key, buf] of surface.tiles.entries()) {
    if (surface.precision) {
      const native = surface.precision.resolve(surface, key, buf);
      const raw = new Uint8Array(native.buffer, native.byteOffset, native.byteLength);
      const payload = deflateSync(raw, { level: 3 });
      chunks.push({ ...surface.decodeTileKey(key), key, codec: CTIL_CODEC_DEFLATE_RAW, payload });
      continue;
    }
    if (surface.isTileSolidFill(buf, surface.defaultFill)) continue;
    const { tx, ty } = surface.decodeTileKey(key);
    const encoded = encodeSingleTilePayload(buf, surface.channels);
    chunks.push({
      tx,
      ty,
      key,
      codec: encoded.codec,
      payload: encoded.payload,
    });
  }
  const container = assembleCtilContainer(
    surface.width,
    surface.height,
    surface.channels,
    surface.defaultFill,
    chunks
  );
  if (surface.precision) {
    container[4] = 2;
    container[24] = surface.precision.depth;
    container[25] = profiles.indexOf(surface.precision.profile);
  }
  return container;
}

export function decodeTiledSurfaceBinary(
  bytes: Uint8Array,
  surfaceId: string,
  limits: CtilDimensionLimits,
  label = surfaceId
): TiledSurface {
  const header = inspectCtilHeader(bytes, limits, label);
  const surf = new TiledSurface(
    surfaceId,
    header.width,
    header.height,
    header.defaultFill,
    header.channels
  );
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if(bytes[4]===2)surf.precision=new PrecisionPlane(bytes[24] as 16|32,profiles[bytes[25]]);
  let payloadOff = CTIL_HEADER_BYTES + header.tileCount * CTIL_INDEX_ENTRY_BYTES;

  for (let i = 0; i < header.tileCount; i++) {
    const idxOff = CTIL_HEADER_BYTES + i * CTIL_INDEX_ENTRY_BYTES;
    const tx = view.getUint16(idxOff, true);
    const ty = view.getUint16(idxOff + 2, true);
    const codec = bytes[idxOff + 4];
    const payloadLen = view.getUint32(idxOff + 8, true);

    const tc = surf.getTileCoords(tx, ty);
    const expectedBytes = tc.width * tc.height * header.channels;
    const payloadSlice = bytes.subarray(payloadOff, payloadOff + payloadLen);
    if (surf.precision) {
      const size = expectedBytes * (surf.precision.depth / 8);
      if (codec !== CTIL_CODEC_DEFLATE_RAW) throw new Error('Bloque CTIL de precisión no válido.');
      const data = inflateSync(payloadSlice, { out: new Uint8Array(size + 1) });
      if (data.byteLength !== size) throw new Error('Bloque CTIL de precisión incompleto.');
      const samples =
        surf.precision.depth === 32
          ? new Float32Array(data.buffer, 0, expectedBytes)
          : new Uint16Array(data.buffer, 0, expectedBytes);
      surf.precision.install(surf, tc.key, samples);
      payloadOff += payloadLen;
      continue;
    }
    const tileBuf = decodeSingleTilePayload(payloadSlice, codec, expectedBytes);
    surf.tiles.set(tc.key, tileBuf);
    surf.tileVersions.set(tc.key, 1);
    payloadOff += payloadLen;
  }

  surf.dirtyGpuTiles.clear();
  for (const key of surf.tiles.keys()) {
    surf.dirtyGpuTiles.add(key);
  }
  return surf;
}

interface CachedSurfaceBinary {
  surfaceId: string;
  width: number;
  height: number;
  channels: 1 | 4;
  defaultFillKey: string;
  resetEpoch: number;
  version: number;
  tileCount: number;
  tiles: WeakMap<Uint8ClampedArray, { key: number; version: number }>;
  bytes: Uint8Array;
}

interface CachedCompressedTile {
  codec: CtilCodec;
  payload: Uint8Array;
  tileVersion: number;
}

/**
 * Incremental persistence cache:
 * 1) Reuses a container only when metadata and all tile buffers, positions and versions match.
 * 2) Reuses per-tile compressed payloads via CoW `WeakMap<Uint8ClampedArray, ...>` paired with `tileVersion`,
 *    so editing 2 tiles on a 4K layer only re-encodes those 2 tiles on subsequent saves.
 */
export class CamiTileEncodeCache {
  private readonly surfaceCache = new Map<string, CachedSurfaceBinary>();
  private readonly tileBufferCache = new WeakMap<Uint8ClampedArray, CachedCompressedTile>();
  private totalCachedBytes = 0;
  private readonly maxCachedBytes: number;

  constructor(maxCachedBytes = 192 * 1024 * 1024) {
    this.maxCachedBytes = maxCachedBytes;
  }

  private evictIfNeeded(): void {
    while (this.totalCachedBytes > this.maxCachedBytes && this.surfaceCache.size > 0) {
      const oldestKey = this.surfaceCache.keys().next().value;
      if (oldestKey === undefined) break;
      const entry = this.surfaceCache.get(oldestKey);
      this.surfaceCache.delete(oldestKey);
      if (entry) {
        this.totalCachedBytes = Math.max(0, this.totalCachedBytes - entry.bytes.byteLength);
      }
    }
  }

  public getCachedSurface(surface: TiledSurface): Uint8Array | null {
    const cached = this.surfaceCache.get(surface.id);
    if (!cached) return null;
    const dfKey = surface.defaultFill.join(',');
    if (
      cached.width === surface.width &&
      cached.height === surface.height &&
      cached.channels === surface.channels &&
      cached.defaultFillKey === dfKey &&
      cached.resetEpoch === surface.resetEpoch &&
      cached.version === surface.version &&
      cached.tileCount === surface.tiles.size
    ) {
      // IDs and counters can coincide across independent loads and divergent clones.
      // Unchanged copy-on-write snapshots still share the original tile buffers.
      for (const [key, buf] of surface.tiles) {
        const tile = cached.tiles.get(buf);
        if (!tile || tile.key !== key || tile.version !== (surface.tileVersions.get(key) ?? 1)) {
          return null;
        }
      }
      // Touch LRU
      this.surfaceCache.delete(surface.id);
      this.surfaceCache.set(surface.id, cached);
      return cached.bytes;
    }
    return null;
  }

  public setCachedSurface(surface: TiledSurface, bytes: Uint8Array): void {
    const prev = this.surfaceCache.get(surface.id);
    if (prev) {
      this.totalCachedBytes = Math.max(0, this.totalCachedBytes - prev.bytes.byteLength);
      this.surfaceCache.delete(surface.id);
    }
    if (bytes.byteLength > this.maxCachedBytes * 0.5) {
      return;
    }
    // Weak keys keep the LRU from pinning raw pixel buffers after a document closes.
    const tiles: CachedSurfaceBinary['tiles'] = new WeakMap();
    for (const [key, buf] of surface.tiles) {
      tiles.set(buf, { key, version: surface.tileVersions.get(key) ?? 1 });
    }
    this.surfaceCache.set(surface.id, {
      tileCount: surface.tiles.size,
      tiles,
      surfaceId: surface.id,
      width: surface.width,
      height: surface.height,
      channels: surface.channels,
      defaultFillKey: surface.defaultFill.join(','),
      resetEpoch: surface.resetEpoch,
      version: surface.version,
      bytes,
    });
    this.totalCachedBytes += bytes.byteLength;
    this.evictIfNeeded();
  }

  public invalidateSurface(surfaceId: string): void {
    const prev = this.surfaceCache.get(surfaceId);
    if (prev) {
      this.totalCachedBytes = Math.max(0, this.totalCachedBytes - prev.bytes.byteLength);
      this.surfaceCache.delete(surfaceId);
    }
  }

  public clear(): void {
    this.surfaceCache.clear();
    this.totalCachedBytes = 0;
  }

  public getCachedTilePayload(
    buf: Uint8ClampedArray,
    tileVersion: number
  ): { codec: CtilCodec; payload: Uint8Array } | null {
    const cached = this.tileBufferCache.get(buf);
    if (!cached || cached.tileVersion !== tileVersion) return null;
    return { codec: cached.codec, payload: cached.payload };
  }

  public setCachedTilePayload(
    buf: Uint8ClampedArray,
    tileVersion: number,
    codec: CtilCodec,
    payload: Uint8Array
  ): void {
    this.tileBufferCache.set(buf, { codec, payload, tileVersion });
  }

  /**
   * Builds a surface's `.tiles` payload incrementally using cached per-tile payloads
   * and an async batch encoder (e.g. Web Worker pool) ONLY for dirty/uncached tiles.
   */
  public async encodeSurfaceIncremental(
    source: TiledSurface,
    encodeTilesBatch: (
      jobs: TileEncodeJobInput[]
    ) => Promise<TileEncodeJobResult[]> = async jobs =>
      jobs.map(j => {
        const res = encodeSingleTilePayload(j.buffer, j.channels);
        return { key: j.key, tx: j.tx, ty: j.ty, codec: res.codec, payload: res.payload };
      })
  ): Promise<{ bytes: Uint8Array; cacheHit: 'full' | 'partial' | 'miss'; encodedTileCount: number }> {
    if(source.precision) return {bytes:encodeTiledSurfaceBinarySync(source),cacheHit:'miss',encodedTileCount:source.tiles.size};
    const fullHit = this.getCachedSurface(source);
    if (fullHit) {
      return { bytes: fullHit, cacheHit: 'full', encodedTileCount: 0 };
    }

    // Keep metadata and buffers from the same revision across the worker await.
    const surface = source.clone(source.id);
    const readyChunks = new Map<number, EncodedTileChunk>();
    const missingJobs: Array<{ job: TileEncodeJobInput; bufRef: Uint8ClampedArray; ver: number }> = [];

    for (const [key, buf] of surface.tiles.entries()) {
      const tileVer = surface.tileVersions.get(key) ?? 1;
      const { tx, ty } = surface.decodeTileKey(key);
      const cachedTile = this.getCachedTilePayload(buf, tileVer);
      if (cachedTile) {
        readyChunks.set(key, {
          tx,
          ty,
          key,
          codec: cachedTile.codec,
          payload: cachedTile.payload,
        });
        continue;
      }
      if (surface.isTileSolidFill(buf, surface.defaultFill)) {
        continue;
      }
      missingJobs.push({
        job: {
          key,
          tx,
          ty,
          channels: surface.channels,
          buffer: buf,
        },
        bufRef: buf,
        ver: tileVer,
      });
    }

    if (missingJobs.length > 0) {
      const encoded = await encodeTilesBatch(missingJobs.map(m => m.job));
      for (let i = 0; i < encoded.length; i++) {
        const res = encoded[i];
        const orig = missingJobs[i];
        if (orig) {
          this.setCachedTilePayload(orig.bufRef, orig.ver, res.codec, res.payload);
        }
        readyChunks.set(res.key, {
          tx: res.tx,
          ty: res.ty,
          key: res.key,
          codec: res.codec,
          payload: res.payload,
        });
      }
    }

    const orderedChunks = Array.from(readyChunks.values()).sort((a, b) => a.key - b.key);
    const bytes = assembleCtilContainer(
      surface.width,
      surface.height,
      surface.channels,
      surface.defaultFill,
      orderedChunks
    );
    this.setCachedSurface(surface, bytes);

    return {
      bytes,
      cacheHit: missingJobs.length === 0 ? 'partial' : readyChunks.size > missingJobs.length ? 'partial' : 'miss',
      encodedTileCount: missingJobs.length,
    };
  }
}

export const camiSaveCache = new CamiTileEncodeCache();
