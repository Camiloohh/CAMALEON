/**
 * Central Registry of Sparse TiledSurface Pixel Buffers (outside React state).
 * Handles creation, CoW cloning, lazy imageDataUrl hydration via Web Worker,
 * tiny 48x36 thumbnails, on-demand full canvas materialization, and GC pruning.
 */
import { RgbaTuple, TiledSurface } from './TiledSurface';
import { imageWorkerClient } from './workerClient';
import { canvasPixelOptions, get2DContextWithColorSpace, WorkingColorSpace } from '../utils/imageColorManagement';

export interface SurfaceStoreStats {
  surfaceCount: number;
  totalTileCount: number;
  ramBytes: number;
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32Bytes(buf: Uint8Array, start: number, len: number): number {
  let c = 0xffffffff;
  const end = start + len;
  for (let i = start; i < end; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32Bytes(buf: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  const MOD = 65521;
  for (let i = 0; i < buf.length; i++) {
    s1 = (s1 + buf[i]) % MOD;
    s2 = (s2 + s1) % MOD;
  }
  return ((s2 << 16) | s1) >>> 0;
}

function writeU32BE(out: Uint8Array, offset: number, val: number): void {
  out[offset] = (val >>> 24) & 0xff;
  out[offset + 1] = (val >>> 16) & 0xff;
  out[offset + 2] = (val >>> 8) & 0xff;
  out[offset + 3] = val & 0xff;
}

const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

function uint8ToBase64(bytes: Uint8Array): string {
  let out = '';
  const len = bytes.length;
  for (let i = 0; i < len; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < len ? bytes[i + 1] : 0;
    const b2 = i + 2 < len ? bytes[i + 2] : 0;
    const triplet = (b0 << 16) | (b1 << 8) | b2;
    out += BASE64_CHARS[(triplet >> 18) & 63];
    out += BASE64_CHARS[(triplet >> 12) & 63];
    out += i + 1 < len ? BASE64_CHARS[(triplet >> 6) & 63] : '=';
    out += i + 2 < len ? BASE64_CHARS[triplet & 63] : '=';
  }
  return out;
}

/**
 * Encodes a small RGBA buffer directly into a valid PNG data URL without touching
 * HTMLCanvasElement.toDataURL() (avoids Chromium GPU command-buffer stalls).
 */
export function encodeRgbaToUncompressedPngDataUrl(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number
): string {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const rowBytes = w * 4;
  const rawLen = h * (1 + rowBytes);
  const raw = new Uint8Array(rawLen);

  for (let y = 0; y < h; y++) {
    const rawOff = y * (1 + rowBytes);
    raw[rawOff] = 0; // filter: None
    const srcOff = y * rowBytes;
    raw.set(rgba.subarray(srcOff, srcOff + rowBytes), rawOff + 1);
  }

  const maxBlock = 65535;
  const blockCount = Math.max(1, Math.ceil(rawLen / maxBlock));
  const idatPayloadLen = 2 + rawLen + blockCount * 5 + 4;
  const totalLen = 8 + (12 + 13) + (12 + idatPayloadLen) + 12;
  const png = new Uint8Array(totalLen);

  // PNG Signature
  png.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
  let pos = 8;

  // IHDR Chunk
  writeU32BE(png, pos, 13);
  png.set([73, 72, 68, 82], pos + 4); // "IHDR"
  writeU32BE(png, pos + 8, w);
  writeU32BE(png, pos + 12, h);
  png[pos + 16] = 8; // bit depth
  png[pos + 17] = 6; // RGBA
  png[pos + 18] = 0;
  png[pos + 19] = 0;
  png[pos + 20] = 0;
  writeU32BE(png, pos + 21, crc32Bytes(png, pos + 4, 17));
  pos += 25;

  // IDAT Chunk
  writeU32BE(png, pos, idatPayloadLen);
  const idatTypeStart = pos + 4;
  png.set([73, 68, 65, 84], idatTypeStart); // "IDAT"
  let zPos = pos + 8;
  png[zPos++] = 0x78; // zlib CMF
  png[zPos++] = 0x01; // zlib FLG

  let rawOffset = 0;
  do {
    const chunkLen = Math.min(maxBlock, rawLen - rawOffset);
    const isFinal = rawOffset + chunkLen >= rawLen;
    png[zPos++] = isFinal ? 0x01 : 0x00;
    png[zPos++] = chunkLen & 0xff;
    png[zPos++] = (chunkLen >>> 8) & 0xff;
    const nlen = (~chunkLen) & 0xffff;
    png[zPos++] = nlen & 0xff;
    png[zPos++] = (nlen >>> 8) & 0xff;
    if (chunkLen > 0) {
      png.set(raw.subarray(rawOffset, rawOffset + chunkLen), zPos);
      zPos += chunkLen;
    }
    rawOffset += chunkLen;
  } while (rawOffset < rawLen);

  writeU32BE(png, zPos, adler32Bytes(raw));
  zPos += 4;
  writeU32BE(png, zPos, crc32Bytes(png, idatTypeStart, 4 + idatPayloadLen));
  pos = zPos + 4;

  // IEND Chunk
  writeU32BE(png, pos, 0);
  png.set([73, 69, 78, 68], pos + 4);
  writeU32BE(png, pos + 8, 0xae426082);

  return `data:image/png;base64,${uint8ToBase64(png)}`;
}

export class SurfaceStore {
  private readonly surfaces = new Map<string, TiledSurface>();
  private readonly pendingLoads = new Map<string, Promise<TiledSurface>>();
  private readonly sourceUrlBySurfaceId = new Map<string, string>();
  private readonly sourceColorSpaceBySurfaceId = new Map<string, WorkingColorSpace>();
  private solidThumbCache = new Map<string, string>();

  public get(id: string): TiledSurface | undefined {
    return this.surfaces.get(id);
  }

  public set(surface: TiledSurface): void {
    this.surfaces.set(surface.id, surface);
  }

  public has(id: string): boolean {
    return this.surfaces.has(id);
  }

  public create(
    id: string,
    width: number,
    height: number,
    defaultFill: RgbaTuple = [0, 0, 0, 0],
    channels: 1 | 4 = 4
  ): TiledSurface {
    const surf = new TiledSurface(id, width, height, defaultFill, channels);
    this.surfaces.set(id, surf);
    return surf;
  }

  public getOrCreate(
    id: string,
    width: number,
    height: number,
    defaultFill: RgbaTuple = [0, 0, 0, 0],
    channels: 1 | 4 = 4
  ): TiledSurface {
    const existing = this.surfaces.get(id);
    if (
      existing &&
      existing.width === Math.round(width) &&
      existing.height === Math.round(height) &&
      existing.channels === channels
    ) {
      return existing;
    }
    return this.create(id, width, height, defaultFill, channels);
  }

  public clone(srcId: string, dstId: string): TiledSurface | null {
    const src = this.surfaces.get(srcId);
    if (!src) return null;
    const copy = src.clone(dstId);
    this.surfaces.set(dstId, copy);
    return copy;
  }

  public delete(id: string): void {
    this.surfaces.delete(id);
    this.sourceUrlBySurfaceId.delete(id);
    this.sourceColorSpaceBySurfaceId.delete(id);
  }

  public entries(): IterableIterator<[string, TiledSurface]> {
    return this.surfaces.entries();
  }

  /**
   * Atomically replaces all surfaces in this store with staged surfaces from another store.
   */
  public replaceAllFrom(other: SurfaceStore): void {
    this.surfaces.clear();
    this.sourceUrlBySurfaceId.clear();
    this.sourceColorSpaceBySurfaceId.clear();
    this.pendingLoads.clear();
    for (const [id, surf] of other.surfaces.entries()) {
      this.surfaces.set(id, surf);
    }
    for (const [id, cs] of other.sourceColorSpaceBySurfaceId.entries()) {
      this.sourceColorSpaceBySurfaceId.set(id, cs);
    }
  }

  /**
   * Merges staged surfaces from another store into this store without wiping sibling tabs' surfaces.
   */
  public mergeFrom(other: SurfaceStore): void {
    for (const [id, surf] of other.surfaces.entries()) {
      this.surfaces.set(id, surf);
    }
    for (const [id, cs] of other.sourceColorSpaceBySurfaceId.entries()) {
      this.sourceColorSpaceBySurfaceId.set(id, cs);
    }
  }

  /**
   * Prunes any surfaces not in the provided keepIds set (prevents RAM leaks when documents reset or undo history drops).
   */
  public pruneExcept(keepIds: Set<string>): number {
    let removed = 0;
    for (const id of this.surfaces.keys()) {
      if (!keepIds.has(id)) {
        this.surfaces.delete(id);
        this.sourceUrlBySurfaceId.delete(id);
        this.sourceColorSpaceBySurfaceId.delete(id);
        removed++;
      }
    }
    return removed;
  }

  public registerDecodedSource(
    id: string,
    dataUrl: string,
    colorSpace: WorkingColorSpace = 'srgb'
  ): void {
    this.sourceUrlBySurfaceId.set(id, dataUrl);
    this.sourceColorSpaceBySurfaceId.set(id, colorSpace);
  }

  /**
   * Lazily decodes a legacy/imported imageDataUrl into a sparse TiledSurface off the main thread.
   */
  public ensureFromDataUrl(
    id: string,
    width: number,
    height: number,
    dataUrl: string,
    defaultFill: RgbaTuple = [0, 0, 0, 0],
    onLoaded?: (surf: TiledSurface) => void,
    colorSpaceOrOptions: WorkingColorSpace | import('../utils/decodeColorManagedRgba').DecodeColorOptions = 'srgb',
    channels: 1 | 4 = 4
  ): TiledSurface | null {
    const colorSpace: WorkingColorSpace =
      typeof colorSpaceOrOptions === 'string'
        ? colorSpaceOrOptions
        : (colorSpaceOrOptions.workingProfile === 'display-p3' ? 'display-p3' : 'srgb');
    const existing = this.surfaces.get(id);
    const loadedSrc = this.sourceUrlBySurfaceId.get(id);
    const loadedSpace = this.sourceColorSpaceBySurfaceId.get(id) ?? 'srgb';
    if (existing && loadedSrc === dataUrl && loadedSpace === colorSpace) {
      return existing;
    }
    if (existing && !dataUrl) {
      return existing;
    }
    if (!dataUrl) {
      return this.getOrCreate(id, width, height, defaultFill, channels);
    }

    const pendingKey = `${id}::${channels}::${colorSpace}::${dataUrl.slice(0, 64)}::${dataUrl.length}`;
    if (!this.pendingLoads.has(pendingKey)) {
      const promise = imageWorkerClient
        .decodeDataUrlToRgba(dataUrl, width, height, colorSpaceOrOptions)
        .then(rgba => {
          const surf = new TiledSurface(id, width, height, defaultFill, channels);
          surf.loadFromFullRgba(rgba);
          this.surfaces.set(id, surf);
          this.sourceUrlBySurfaceId.set(id, dataUrl);
          this.sourceColorSpaceBySurfaceId.set(id, colorSpace);
          this.pendingLoads.delete(pendingKey);
          onLoaded?.(surf);
          return surf;
        })
        .catch(() => {
          this.pendingLoads.delete(pendingKey);
          return this.getOrCreate(id, width, height, defaultFill, channels);
        });
      this.pendingLoads.set(pendingKey, promise);
    }
    return existing || null;
  }

  /**
   * Async version of ensureFromDataUrl that awaits any in-flight decode so export/rasterize
   * never captures a blank unhydrated layer.
   */
  public async ensureFromDataUrlAsync(
    id: string,
    width: number,
    height: number,
    dataUrl: string,
    defaultFill: RgbaTuple = [0, 0, 0, 0],
    colorSpaceOrOptions: WorkingColorSpace | import('../utils/decodeColorManagedRgba').DecodeColorOptions = 'srgb',
    channels: 1 | 4 = 4
  ): Promise<TiledSurface | null> {
    const colorSpace: WorkingColorSpace =
      typeof colorSpaceOrOptions === 'string'
        ? colorSpaceOrOptions
        : (colorSpaceOrOptions.workingProfile === 'display-p3' ? 'display-p3' : 'srgb');
    const existing = this.surfaces.get(id);
    const loadedSrc = this.sourceUrlBySurfaceId.get(id);
    const loadedSpace = this.sourceColorSpaceBySurfaceId.get(id) ?? 'srgb';
    if (existing && (!dataUrl || (loadedSrc === dataUrl && loadedSpace === colorSpace))) {
      return existing;
    }
    if (!dataUrl) {
      return this.getOrCreate(id, width, height, defaultFill, channels);
    }
    const pendingKey = `${id}::${channels}::${colorSpace}::${dataUrl.slice(0, 64)}::${dataUrl.length}`;
    this.ensureFromDataUrl(id, width, height, dataUrl, defaultFill, undefined, colorSpaceOrOptions, channels);
    const pending = this.pendingLoads.get(pendingKey);
    if (pending) {
      return pending;
    }
    return this.surfaces.get(id) ?? null;
  }

  /**
   * Materializes a TiledSurface into a full-resolution Uint8ClampedArray RGBA buffer (used only on export/save/filter).
   */
  public toFullRgba(id: string): Uint8ClampedArray | null {
    const surf = this.surfaces.get(id);
    if (!surf) return null;
    return surf.readRect(0, 0, surf.width, surf.height);
  }

  /**
   * Materializes a TiledSurface into an HTMLCanvasElement (on demand for Export or .camaleon save).
   */
  public toCanvas(id: string, colorSpace: WorkingColorSpace = 'srgb'): HTMLCanvasElement | null {
    const surf = this.surfaces.get(id);
    if (!surf || typeof window === 'undefined') return null;
    const canvas = window.document.createElement('canvas');
    canvas.width = surf.width;
    canvas.height = surf.height;
    const ctx = get2DContextWithColorSpace(canvas, colorSpace);
    if (!ctx) return canvas;

    const [r, g, b, a] = surf.defaultFill;
    if (a > 0) {
      ctx.fillStyle = `rgba(${r},${g},${b},${a / 255})`;
      ctx.fillRect(0, 0, surf.width, surf.height);
    }

    for (const [key, buf] of surf.tiles.entries()) {
      const tc = surf.getTileCoordsByKey(key);
      let rgba: Uint8ClampedArray<ArrayBuffer>;
      if (surf.channels === 1) {
        const pxCount = tc.width * tc.height;
        rgba = new Uint8ClampedArray(pxCount * 4);
        for (let i = 0; i < pxCount; i++) {
          const v = buf[i];
          const p = i * 4;
          rgba[p] = v;
          rgba[p + 1] = v;
          rgba[p + 2] = v;
          rgba[p + 3] = 255;
        }
      } else {
        rgba = new Uint8ClampedArray(buf);
      }
      const imgData = new ImageData(rgba, tc.width, tc.height, canvasPixelOptions(ctx));
      ctx.putImageData(imgData, tc.x, tc.y);
    }
    return canvas;
  }

  /**
   * Encodes full-resolution PNG dataUrl asynchronously off the main thread (used only for legacy callers).
   */
  public async toPngDataUrlAsync(id: string, colorSpace: WorkingColorSpace = 'srgb'): Promise<string> {
    const surf = this.surfaces.get(id);
    if (!surf) return '';
    const rgba = surf.readRect(0, 0, surf.width, surf.height);
    return imageWorkerClient.encodeRgbaToDataUrl(
      rgba,
      surf.width,
      surf.height,
      'image/png',
      undefined,
      colorSpace
    );
  }

  /**
   * Encodes full-resolution PNG Blob off the main thread using transferable buffers (zero base64).
   */
  public async toPngBlobAsync(id: string, colorSpace: WorkingColorSpace = 'srgb'): Promise<Blob | null> {
    const surf = this.surfaces.get(id);
    if (!surf) return null;
    const rgba = surf.readRect(0, 0, surf.width, surf.height);
    return imageWorkerClient.encodeRgbaToBlob(
      rgba,
      surf.width,
      surf.height,
      'image/png',
      undefined,
      colorSpace,
      true
    );
  }

  /**
   * Generates a tiny 48x36 thumbnail dataUrl in <0.1ms without ever invoking canvas.toDataURL()
   * or forcing Chromium GPU command-buffer flushes.
   */
  public renderThumbnailDataUrl(id: string, maxW = 48, maxH = 36): string {
    const surf = this.surfaces.get(id);
    if (!surf) return '';

    if (surf.tiles.size === 0) {
      const cacheKey = `${surf.defaultFill.join(',')}`;
      const cached = this.solidThumbCache.get(cacheKey);
      if (cached) return cached;
      const w = 16;
      const h = 12;
      const buf = new Uint8ClampedArray(w * h * 4);
      const [r, g, b, a] = surf.defaultFill;
      if (a > 0 || r !== 0 || g !== 0 || b !== 0) {
        for (let i = 0; i < buf.length; i += 4) {
          buf[i] = r;
          buf[i + 1] = g;
          buf[i + 2] = b;
          buf[i + 3] = a;
        }
      }
      const url = encodeRgbaToUncompressedPngDataUrl(buf, w, h);
      this.solidThumbCache.set(cacheKey, url);
      return url;
    }

    const scale = Math.min(maxW / surf.width, maxH / surf.height, 1);
    const tw = Math.max(8, Math.round(surf.width * scale));
    const th = Math.max(6, Math.round(surf.height * scale));
    const out = new Uint8ClampedArray(tw * th * 4);
    const [dfR, dfG, dfB, dfA] = surf.defaultFill;

    for (let y = 0; y < th; y++) {
      const sy = Math.min(surf.height - 1, Math.floor((y + 0.5) / scale));
      const ty = Math.floor(sy / 256);
      const ly = sy - ty * 256;
      for (let x = 0; x < tw; x++) {
        const sx = Math.min(surf.width - 1, Math.floor((x + 0.5) / scale));
        const tx = Math.floor(sx / 256);
        const lx = sx - tx * 256;
        const key = surf.getTileKey(tx, ty);
        const tile = surf.tiles.get(key);
        const dst = (y * tw + x) * 4;
        if (!tile) {
          out[dst] = dfR;
          out[dst + 1] = dfG;
          out[dst + 2] = dfB;
          out[dst + 3] = dfA;
        } else if (surf.channels === 1) {
          const tileW = Math.min(256, surf.width - tx * 256);
          const v = tile[ly * tileW + lx];
          out[dst] = v;
          out[dst + 1] = v;
          out[dst + 2] = v;
          out[dst + 3] = 255;
        } else {
          const tileW = Math.min(256, surf.width - tx * 256);
          const src = (ly * tileW + lx) * 4;
          out[dst] = tile[src];
          out[dst + 1] = tile[src + 1];
          out[dst + 2] = tile[src + 2];
          out[dst + 3] = tile[src + 3];
        }
      }
    }

    return encodeRgbaToUncompressedPngDataUrl(out, tw, th);
  }

  public getStats(): SurfaceStoreStats {
    let totalTileCount = 0;
    let ramBytes = 0;
    for (const surf of this.surfaces.values()) {
      totalTileCount += surf.tiles.size;
      ramBytes += surf.getMemoryBytes();
    }
    return {
      surfaceCount: this.surfaces.size,
      totalTileCount,
      ramBytes,
    };
  }
}

export const surfaceStore = new SurfaceStore();
