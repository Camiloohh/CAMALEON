/**
 * Streaming ZIP writer & selective Central-Directory reader built on `fflate`.
 * Supports STORE (level 0) for already-compressed/binary entries (.png, .tiles, .u16, woff2),
 * DEFLATE (level 1/6) for text/JSON/SVG entries, ~1 MB coalesced streaming chunks,
 * selective entry extraction via File/Blob slicing, and chunk-by-chunk anti-zip-bomb aborts.
 */
import { Inflate, Zip, ZipDeflate, ZipPassThrough } from 'fflate';

export const DEFAULT_ZIP_STREAM_CHUNK_BYTES = 1024 * 1024; // 1 MB
const INPUT_SLICE_BYTES = 512 * 1024; // 512 KB
const INFLATE_SLICE_BYTES = 512 * 1024; // 512 KB

export interface ZipStreamArchiveLimits {
  maxArchiveBytes: number;
  maxEntryCount: number;
  maxUncompressedBytes: number;
  maxEntryBytes: number;
  maxCompressionRatio: number;
}

export interface ZipByteTracker {
  totalBytes: number;
}

export interface ZipWriteEntry {
  path: string;
  data: Uint8Array;
  compression: 'STORE' | 'DEFLATE';
  level?: 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
}

export interface StreamingZipWriterOptions {
  coalesceBytes?: number;
  onChunk: (chunk: Uint8Array) => Promise<void> | void;
  onProgress?: (progress01: number) => void;
}

export function assertSafeZipEntryPath(
  entryPath: string,
  label = 'archivo',
  isDirectory = false
): string {
  if (
    typeof entryPath !== 'string' ||
    !entryPath ||
    entryPath.includes('\0') ||
    entryPath.includes('\\') ||
    entryPath.startsWith('/') ||
    /^[a-zA-Z]:/.test(entryPath)
  ) {
    throw new Error(`Ruta de recurso inválida en el proyecto (${label}).`);
  }
  const normalized = isDirectory && entryPath.endsWith('/') ? entryPath.slice(0, -1) : entryPath;
  if (!normalized) {
    throw new Error(`Ruta de recurso inválida en el proyecto (${label}).`);
  }
  const segments = normalized.split('/');
  if (segments.some(seg => !seg || seg === '.' || seg === '..')) {
    throw new Error(`Ruta de recurso no permitida en el proyecto (${label}).`);
  }
  return entryPath;
}

/**
 * Streaming ZIP builder with coalesced output chunks (~1 MB) and async backpressure.
 * Accepts entries sequentially (`pushEntry`) so callers or workers do not have to duplicate
 * huge buffers simultaneously.
 */
export class StreamingZipWriter {
  private readonly zip: Zip;
  private readonly coalesceTarget: number;
  private readonly onChunk: (chunk: Uint8Array) => Promise<void> | void;
  private pendingChunks: Uint8Array[] = [];
  private pendingBytes = 0;
  private flushPromise: Promise<void> = Promise.resolve();
  private streamError: Error | null = null;
  private ended = false;

  constructor(options: StreamingZipWriterOptions) {
    this.coalesceTarget = Math.max(64 * 1024, options.coalesceBytes ?? DEFAULT_ZIP_STREAM_CHUNK_BYTES);
    this.onChunk = options.onChunk;
    this.zip = new Zip((err, data, final) => {
      if (err) {
        this.streamError = err instanceof Error ? err : new Error(String(err));
        return;
      }
      if (data && data.byteLength > 0) {
        this.pendingChunks.push(data);
        this.pendingBytes += data.byteLength;
      }
      if (final || this.pendingBytes >= this.coalesceTarget) {
        this.scheduleFlush();
      }
    });
  }

  private scheduleFlush(): void {
    if (this.pendingBytes === 0) return;
    const chunks = this.pendingChunks;
    const total = this.pendingBytes;
    this.pendingChunks = [];
    this.pendingBytes = 0;

    let merged: Uint8Array;
    if (chunks.length === 1) {
      merged = chunks[0];
    } else {
      merged = new Uint8Array(total);
      let offset = 0;
      for (let i = 0; i < chunks.length; i++) {
        merged.set(chunks[i], offset);
        offset += chunks[i].byteLength;
      }
    }

    this.flushPromise = this.flushPromise.then(() => this.onChunk(merged));
  }

  public async pushEntry(entry: ZipWriteEntry): Promise<void> {
    if (this.ended) {
      throw new Error('No se pueden agregar entradas después de finalizar el ZIP.');
    }
    if (this.streamError) {
      throw this.streamError;
    }

    const safePath = assertSafeZipEntryPath(entry.path, entry.path, false);
    const stream =
      entry.compression === 'STORE'
        ? new ZipPassThrough(safePath)
        : new ZipDeflate(safePath, { level: entry.level ?? 6 });
    this.zip.add(stream);

    const data = entry.data;
    if (data.byteLength === 0) {
      stream.push(new Uint8Array(0), true);
      if (this.streamError) throw this.streamError;
      await this.flushPromise;
      return;
    }

    for (let offset = 0; offset < data.byteLength; offset += INPUT_SLICE_BYTES) {
      const end = Math.min(data.byteLength, offset + INPUT_SLICE_BYTES);
      const isLast = end >= data.byteLength;
      stream.push(data.subarray(offset, end), isLast);
      if (this.streamError) {
        throw this.streamError;
      }
      if (this.pendingBytes >= this.coalesceTarget) {
        this.scheduleFlush();
      }
      await this.flushPromise;
    }
  }

  public async finish(): Promise<void> {
    if (this.ended) {
      await this.flushPromise;
      return;
    }
    this.ended = true;
    this.zip.end();
    this.scheduleFlush();
    await this.flushPromise;
    if (this.streamError) {
      throw this.streamError;
    }
  }
}

export async function writeStreamingZipEntries(
  entries: readonly ZipWriteEntry[],
  options: StreamingZipWriterOptions
): Promise<void> {
  const writer = new StreamingZipWriter(options);
  let totalInputBytes = 0;
  for (let i = 0; i < entries.length; i++) {
    totalInputBytes += entries[i].data.byteLength;
  }
  let processedBytes = 0;
  const denom = Math.max(1, totalInputBytes);

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    await writer.pushEntry(entry);
    processedBytes += entry.data.byteLength;
    options.onProgress?.(Math.min(0.96, processedBytes / denom));
  }
  await writer.finish();
  options.onProgress?.(1);
}

export interface ParsedZipEntryMeta {
  path: string;
  isDir: boolean;
  method: number;
  flags: number;
  compressedSize: number;
  uncompressedSize: number;
  localHeaderOffset: number;
}

const textDecoderUtf8 = new TextDecoder('utf-8');
const textDecoderLatin1 =
  typeof TextDecoder !== 'undefined' ? new TextDecoder('latin1') : textDecoderUtf8;

function decodeZipFileName(nameBytes: Uint8Array, flags: number): string {
  if ((flags & 0x0800) !== 0) {
    return textDecoderUtf8.decode(nameBytes);
  }
  // Treat valid UTF-8 sequences cleanly; fall back to latin1 if invalid UTF-8 bytes exist
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(nameBytes);
  } catch {
    return textDecoderLatin1.decode(nameBytes);
  }
}

async function readBlobRange(blob: Blob, start: number, end: number): Promise<Uint8Array> {
  const safeStart = Math.max(0, Math.min(blob.size, start));
  const safeEnd = Math.max(safeStart, Math.min(blob.size, end));
  const ab = await blob.slice(safeStart, safeEnd).arrayBuffer();
  return new Uint8Array(ab);
}

function readUint64AsNumber(view: DataView, offset: number): number {
  const low = view.getUint32(offset, true);
  const high = view.getUint32(offset + 4, true);
  return high * 4294967296 + low;
}

/**
 * Reads only the ZIP End-of-Central-Directory + Central Directory via `Blob.slice`
 * and validates entry count, path safety, declared entry sizes, total unpacked budget,
 * and compression ratios BEFORE any entry payload is inflated.
 */
export async function parseZipCentralDirectory(
  file: Blob,
  limits: ZipStreamArchiveLimits
): Promise<Map<string, ParsedZipEntryMeta>> {
  if (file.size > limits.maxArchiveBytes) {
    throw new Error(
      `El archivo .cami supera el tamaño máximo permitido (${Math.round(limits.maxArchiveBytes / (1024 * 1024))} MB).`
    );
  }
  if (file.size < 22) {
    throw new Error('El archivo no es un paquete ZIP/.cami válido.');
  }

  const tailLen = Math.min(file.size, 65536 + 22);
  const tailStart = file.size - tailLen;
  const tail = await readBlobRange(file, tailStart, file.size);
  const tailView = new DataView(tail.buffer, tail.byteOffset, tail.byteLength);

  let eocdPosInTail = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (
      tail[i] === 0x50 &&
      tail[i + 1] === 0x4b &&
      tail[i + 2] === 0x05 &&
      tail[i + 3] === 0x06
    ) {
      const commentLen = tailView.getUint16(i + 20, true);
      if (i + 22 + commentLen === tail.byteLength) {
        eocdPosInTail = i;
        break;
      }
    }
  }

  if (eocdPosInTail < 0) {
    throw new Error('El archivo no es un proyecto ZIP/.cami válido o está corrupto.');
  }

  let totalEntries = tailView.getUint16(eocdPosInTail + 10, true);
  let cdSize = tailView.getUint32(eocdPosInTail + 12, true);
  let cdOffset = tailView.getUint32(eocdPosInTail + 16, true);

  // ZIP64 End-of-Central-Directory check
  const eocdAbsOffset = tailStart + eocdPosInTail;
  if (
    (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) &&
    eocdAbsOffset >= 20
  ) {
    const locBytes =
      eocdPosInTail >= 20
        ? tail.subarray(eocdPosInTail - 20, eocdPosInTail)
        : await readBlobRange(file, eocdAbsOffset - 20, eocdAbsOffset);
    const locView = new DataView(locBytes.buffer, locBytes.byteOffset, locBytes.byteLength);
    if (locView.getUint32(0, true) === 0x07064b50) {
      const z64EocdOffset = readUint64AsNumber(locView, 8);
      if (z64EocdOffset + 56 <= file.size) {
        const z64 = await readBlobRange(file, z64EocdOffset, z64EocdOffset + 56);
        const z64View = new DataView(z64.buffer, z64.byteOffset, z64.byteLength);
        if (z64View.getUint32(0, true) === 0x06064b50) {
          totalEntries = readUint64AsNumber(z64View, 32);
          cdSize = readUint64AsNumber(z64View, 40);
          cdOffset = readUint64AsNumber(z64View, 48);
        }
      }
    }
  }

  if (totalEntries > limits.maxEntryCount) {
    throw new Error(
      `El archivo .cami contiene demasiadas entradas (${totalEntries}, máximo ${limits.maxEntryCount}).`
    );
  }

  if (cdOffset + cdSize > file.size || cdOffset < 0 || cdSize < 0) {
    throw new Error('El directorio central del archivo ZIP/.cami está corrupto.');
  }

  const cdBytes = await readBlobRange(file, cdOffset, cdOffset + cdSize);
  const cdView = new DataView(cdBytes.buffer, cdBytes.byteOffset, cdBytes.byteLength);

  const entries = new Map<string, ParsedZipEntryMeta>();
  let pos = 0;
  let declaredTotal = 0;

  while (pos + 46 <= cdBytes.byteLength) {
    const sig = cdView.getUint32(pos, true);
    if (sig !== 0x02014b50) break;

    if (entries.size >= limits.maxEntryCount) {
      throw new Error(
        `El archivo .cami contiene demasiadas entradas (${entries.size + 1}, máximo ${limits.maxEntryCount}).`
      );
    }

    const flags = cdView.getUint16(pos + 8, true);
    const method = cdView.getUint16(pos + 10, true);
    let compressedSize = cdView.getUint32(pos + 20, true);
    let uncompressedSize = cdView.getUint32(pos + 24, true);
    const nameLen = cdView.getUint16(pos + 28, true);
    const extraLen = cdView.getUint16(pos + 30, true);
    const commentLen = cdView.getUint16(pos + 32, true);
    const extAttrs = cdView.getUint32(pos + 38, true);
    let localHeaderOffset = cdView.getUint32(pos + 42, true);

    const nextPos = pos + 46 + nameLen + extraLen + commentLen;
    if (nextPos > cdBytes.byteLength) {
      throw new Error('Entrada de directorio ZIP truncada o corrupta.');
    }

    const nameBytes = cdBytes.subarray(pos + 46, pos + 46 + nameLen);
    const name = decodeZipFileName(nameBytes, flags);

    // Parse ZIP64 extra field if needed
    if (
      extraLen >= 4 &&
      (uncompressedSize === 0xffffffff ||
        compressedSize === 0xffffffff ||
        localHeaderOffset === 0xffffffff)
    ) {
      const extraStart = pos + 46 + nameLen;
      let ex = 0;
      while (ex + 4 <= extraLen) {
        const tag = cdView.getUint16(extraStart + ex, true);
        const sz = cdView.getUint16(extraStart + ex + 2, true);
        if (tag === 0x0001 && ex + 4 + sz <= extraLen) {
          let zPos = extraStart + ex + 4;
          const zEnd = zPos + sz;
          if (uncompressedSize === 0xffffffff && zPos + 8 <= zEnd) {
            uncompressedSize = readUint64AsNumber(cdView, zPos);
            zPos += 8;
          }
          if (compressedSize === 0xffffffff && zPos + 8 <= zEnd) {
            compressedSize = readUint64AsNumber(cdView, zPos);
            zPos += 8;
          }
          if (localHeaderOffset === 0xffffffff && zPos + 8 <= zEnd) {
            localHeaderOffset = readUint64AsNumber(cdView, zPos);
          }
          break;
        }
        ex += 4 + sz;
      }
    }

    const isDir = name.endsWith('/') || ((extAttrs & 0x10) !== 0 && uncompressedSize === 0 && name.endsWith('/'));
    assertSafeZipEntryPath(name, 'archivo', isDir);

    if ((flags & 1) !== 0) {
      throw new Error(`El recurso "${name}" está cifrado y no es soportado por seguridad.`);
    }
    if (!isDir && method !== 0 && method !== 8) {
      throw new Error(`Método de compresión ZIP no soportado (${method}) en "${name}".`);
    }

    if (uncompressedSize > limits.maxEntryBytes) {
      throw new Error(`El recurso "${name}" supera el tamaño máximo por entrada.`);
    }
    declaredTotal += uncompressedSize;
    if (declaredTotal > limits.maxUncompressedBytes) {
      throw new Error('El proyecto supera el límite máximo de tamaño descomprimido.');
    }
    if (
      compressedSize > 0 &&
      uncompressedSize > 1024 * 1024 &&
      uncompressedSize / compressedSize > limits.maxCompressionRatio
    ) {
      throw new Error(
        `El recurso "${name}" tiene una tasa de compresión sospechosa y fue rechazado.`
      );
    }

    entries.set(name, {
      path: name,
      isDir,
      method,
      flags,
      compressedSize,
      uncompressedSize,
      localHeaderOffset,
    });

    pos = nextPos;
  }

  return entries;
}

/**
 * Extracts and validates a single ZIP entry using streaming `fflate.Inflate` (or direct slice
 * pass-through for STORE entries), aborting IMMEDIATELY mid-stream if actual uncompressed bytes
 * or compression ratio violate safety budgets — even when ZIP headers forge small sizes.
 */
export async function extractZipEntrySafe(
  file: Blob,
  entries: ReadonlyMap<string, ParsedZipEntryMeta>,
  entryPath: string,
  maxBytes: number,
  limits: ZipStreamArchiveLimits,
  tracker: ZipByteTracker,
  missingMessage: string
): Promise<Uint8Array> {
  const safePath = assertSafeZipEntryPath(entryPath);
  const meta = entries.get(safePath);
  if (!meta || meta.isDir) {
    throw new Error(missingMessage);
  }

  if (meta.uncompressedSize > maxBytes) {
    throw new Error(
      `El recurso "${safePath}" excede el tamaño máximo permitido (${Math.round(maxBytes / (1024 * 1024))} MB).`
    );
  }
  if (tracker.totalBytes + meta.uncompressedSize > limits.maxUncompressedBytes) {
    throw new Error('El contenido descomprimido del proyecto excede el límite de memoria permitido.');
  }
  if (
    meta.compressedSize > 0 &&
    meta.uncompressedSize > 1024 * 1024 &&
    meta.uncompressedSize / meta.compressedSize > limits.maxCompressionRatio
  ) {
    throw new Error(
      `El recurso "${safePath}" presenta una compresión anómala y fue bloqueado por seguridad.`
    );
  }

  if (meta.localHeaderOffset + 30 > file.size) {
    throw new Error(`Cabecera local corrupta en "${safePath}".`);
  }
  const lfh = await readBlobRange(file, meta.localHeaderOffset, meta.localHeaderOffset + 30);
  const lfhView = new DataView(lfh.buffer, lfh.byteOffset, lfh.byteLength);
  if (lfhView.getUint32(0, true) !== 0x04034b50) {
    throw new Error(`Firma ZIP local inválida en "${safePath}".`);
  }

  const localFlags = lfhView.getUint16(6, true);
  const localMethod = lfhView.getUint16(8, true);
  const localCompSize = lfhView.getUint32(18, true);
  const localUncompSize = lfhView.getUint32(22, true);
  const localNameLen = lfhView.getUint16(26, true);
  const localExtraLen = lfhView.getUint16(28, true);

  if ((localFlags & 0x08) === 0 && localUncompSize !== 0xffffffff) {
    if (localUncompSize > maxBytes) {
      throw new Error(
        `El recurso "${safePath}" excede el tamaño máximo permitido (${Math.round(maxBytes / (1024 * 1024))} MB).`
      );
    }
    if (tracker.totalBytes + localUncompSize > limits.maxUncompressedBytes) {
      throw new Error('El contenido descomprimido del proyecto excede el límite de memoria permitido.');
    }
  }

  const effectiveCompSize =
    meta.compressedSize > 0 || (localFlags & 0x08) !== 0 ? meta.compressedSize : localCompSize;
  const effectiveMethod = meta.method;
  if (localMethod !== effectiveMethod && localMethod !== 0 && localMethod !== 8) {
    throw new Error(`Método de compresión inválido en "${safePath}".`);
  }

  const dataStart = meta.localHeaderOffset + 30 + localNameLen + localExtraLen;
  const dataEnd = dataStart + effectiveCompSize;
  if (dataStart < 0 || dataEnd > file.size) {
    throw new Error(`Datos comprimidos truncados en "${safePath}".`);
  }

  if (effectiveMethod === 0) {
    if (effectiveCompSize > maxBytes) {
      throw new Error(
        `El recurso "${safePath}" excede el tamaño máximo permitido al descomprimirse.`
      );
    }
    if (tracker.totalBytes + effectiveCompSize > limits.maxUncompressedBytes) {
      throw new Error('El proyecto excede el tamaño máximo total descomprimido permitido.');
    }
    const raw = await readBlobRange(file, dataStart, dataEnd);
    tracker.totalBytes += raw.byteLength;
    return raw;
  }

  const compressedSize = effectiveCompSize > 0 ? effectiveCompSize : 0;
  const chunks: Uint8Array[] = [];
  let entryLoadedBytes = 0;
  let abortError: Error | null = null;

  const inflater = new Inflate((chunk: Uint8Array) => {
    if (abortError) return;
    entryLoadedBytes += chunk.byteLength;
    if (entryLoadedBytes > maxBytes) {
      abortError = new Error(
        `El recurso "${safePath}" excede el tamaño máximo permitido al descomprimirse.`
      );
      throw abortError;
    }
    if (tracker.totalBytes + entryLoadedBytes > limits.maxUncompressedBytes) {
      abortError = new Error('El proyecto excede el tamaño máximo total descomprimido permitido.');
      throw abortError;
    }
    if (
      compressedSize > 0 &&
      entryLoadedBytes > 1024 * 1024 &&
      entryLoadedBytes / compressedSize > limits.maxCompressionRatio
    ) {
      abortError = new Error(
        `El recurso "${safePath}" presenta una compresión anómala en streaming y fue bloqueado por seguridad.`
      );
      throw abortError;
    }
    chunks.push(chunk.slice());
  });

  if (dataStart === dataEnd) {
    inflater.push(new Uint8Array(0), true);
  } else {
    for (let pos = dataStart; pos < dataEnd; pos += INFLATE_SLICE_BYTES) {
      const next = Math.min(dataEnd, pos + INFLATE_SLICE_BYTES);
      const isFinal = next >= dataEnd;
      const slice = await readBlobRange(file, pos, next);
      try {
        inflater.push(slice, isFinal);
      } catch (err) {
        chunks.length = 0;
        if (abortError) throw abortError;
        throw err instanceof Error ? err : new Error(String(err || 'Error descomprimiendo recurso.'));
      }
      if (abortError) {
        chunks.length = 0;
        throw abortError;
      }
    }
  }

  const out = new Uint8Array(entryLoadedBytes);
  let outOffset = 0;
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], outOffset);
    outOffset += chunks[i].byteLength;
  }
  chunks.length = 0;
  tracker.totalBytes += out.byteLength;
  return out;
}

export interface ZipArchiveReader {
  entryNames: Set<string>;
  hasEntry: (entryPath: string) => boolean;
  readEntry: (
    entryPath: string,
    maxBytes: number,
    limits: ZipStreamArchiveLimits,
    tracker: ZipByteTracker,
    missingMessage: string
  ) => Promise<Uint8Array>;
  dispose: () => Promise<void> | void;
}

export async function createDirectZipArchiveReader(
  file: Blob,
  limits: ZipStreamArchiveLimits
): Promise<ZipArchiveReader> {
  const entries = await parseZipCentralDirectory(file, limits);
  const entryNames = new Set(entries.keys());
  return {
    entryNames,
    hasEntry: (entryPath: string) => {
      const safe = assertSafeZipEntryPath(entryPath);
      const meta = entries.get(safe);
      return Boolean(meta && !meta.isDir);
    },
    readEntry: (entryPath, maxBytes, callLimits, tracker, missingMessage) =>
      extractZipEntrySafe(file, entries, entryPath, maxBytes, callLimits, tracker, missingMessage),
    dispose: () => {},
  };
}
