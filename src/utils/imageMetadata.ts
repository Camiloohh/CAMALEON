/**
 * Binary PNG (pHYs) and JPEG (JFIF APP0) DPI / PPP metadata reader & writer.
 */

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

let crcTable: Uint32Array | null = null;
function getCrcTable(): Uint32Array {
  if (crcTable) return crcTable;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  crcTable = table;
  return table;
}

function crc32(bytes: Uint8Array): number {
  const table = getCrcTable();
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = table[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function isPng(bytes: Uint8Array): boolean {
  if (bytes.length < 24) return false;
  for (let i = 0; i < 8; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return false;
  }
  return true;
}

function writeUint32BE(out: Uint8Array, offset: number, val: number): void {
  out[offset] = (val >>> 24) & 0xff;
  out[offset + 1] = (val >>> 16) & 0xff;
  out[offset + 2] = (val >>> 8) & 0xff;
  out[offset + 3] = val & 0xff;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

/**
 * Embeds a PNG pHYs chunk (pixels per meter derived from DPI) right after IHDR,
 * replacing any existing pHYs chunk cleanly.
 */
export function embedPngDpi(pngBytes: Uint8Array, dpi: number): Uint8Array {
  if (!isPng(pngBytes)) return pngBytes;
  const safeDpi = Math.max(1, Math.min(65535, Math.round(Number.isFinite(dpi) ? dpi : 72)));
  const ppm = Math.max(1, Math.round(safeDpi / 0.0254));

  // Build 21-byte pHYs chunk: length(4)=9 + type(4)="pHYs" + data(9) + crc(4)
  const physChunk = new Uint8Array(21);
  writeUint32BE(physChunk, 0, 9);
  physChunk[4] = 0x70; // p
  physChunk[5] = 0x48; // H
  physChunk[6] = 0x59; // Y
  physChunk[7] = 0x73; // s
  writeUint32BE(physChunk, 8, ppm);
  writeUint32BE(physChunk, 12, ppm);
  physChunk[16] = 1; // unit = meter
  const chunkCrc = crc32(physChunk.subarray(4, 17));
  writeUint32BE(physChunk, 17, chunkCrc);

  const pieces: Uint8Array[] = [pngBytes.subarray(0, 8)];
  let pos = 8;
  let inserted = false;

  while (pos + 12 <= pngBytes.length) {
    const len = readUint32BE(pngBytes, pos);
    const total = 12 + len;
    if (pos + total > pngBytes.length) {
      pieces.push(pngBytes.subarray(pos));
      pos = pngBytes.length;
      break;
    }
    const type = String.fromCharCode(
      pngBytes[pos + 4],
      pngBytes[pos + 5],
      pngBytes[pos + 6],
      pngBytes[pos + 7]
    );
    if (type !== 'pHYs') {
      pieces.push(pngBytes.subarray(pos, pos + total));
    }
    if (type === 'IHDR' && !inserted) {
      pieces.push(physChunk);
      inserted = true;
    }
    pos += total;
  }

  if (!inserted) {
    pieces.splice(1, 0, physChunk);
  }

  let totalLen = 0;
  for (const p of pieces) totalLen += p.length;
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const p of pieces) {
    out.set(p, cursor);
    cursor += p.length;
  }
  return out;
}

/**
 * Reads DPI from a PNG's pHYs chunk if unit === meter (1), otherwise returns null.
 */
export function readPngDpi(pngBytes: Uint8Array): number | null {
  if (!isPng(pngBytes)) return null;
  let pos = 8;
  while (pos + 12 <= pngBytes.length) {
    const len = readUint32BE(pngBytes, pos);
    const total = 12 + len;
    if (pos + total > pngBytes.length) break;
    const type = String.fromCharCode(
      pngBytes[pos + 4],
      pngBytes[pos + 5],
      pngBytes[pos + 6],
      pngBytes[pos + 7]
    );
    if (type === 'pHYs' && len === 9) {
      const ppmX = readUint32BE(pngBytes, pos + 8);
      const unit = pngBytes[pos + 16];
      if (unit === 1 && ppmX > 0) {
        return Math.round(ppmX * 0.0254);
      }
      return null;
    }
    pos += total;
  }
  return null;
}

/**
 * Writes physical DPI into JPEG JFIF APP0 header (FF E0), inserting one right after SOI (FF D8) if absent.
 */
export function embedJpegDpi(jpegBytes: Uint8Array, dpi: number): Uint8Array {
  if (jpegBytes.length < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    return jpegBytes;
  }
  const safeDpi = Math.max(1, Math.min(65535, Math.round(Number.isFinite(dpi) ? dpi : 72)));
  const hi = (safeDpi >> 8) & 0xff;
  const lo = safeDpi & 0xff;

  let pos = 2;
  while (pos + 4 <= jpegBytes.length && jpegBytes[pos] === 0xff) {
    const marker = jpegBytes[pos + 1];
    // Stop before SOS / EOI or standalone markers
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      pos += 2;
      continue;
    }
    const segLen = (jpegBytes[pos + 2] << 8) | jpegBytes[pos + 3];
    if (segLen < 2 || pos + 2 + segLen > jpegBytes.length) break;

    if (
      marker === 0xe0 &&
      segLen >= 16 &&
      jpegBytes[pos + 4] === 0x4a && // J
      jpegBytes[pos + 5] === 0x46 && // F
      jpegBytes[pos + 6] === 0x49 && // I
      jpegBytes[pos + 7] === 0x46 && // F
      jpegBytes[pos + 8] === 0x00
    ) {
      const out = new Uint8Array(jpegBytes);
      out[pos + 11] = 1; // units = dots per inch
      out[pos + 12] = hi;
      out[pos + 13] = lo;
      out[pos + 14] = hi;
      out[pos + 15] = lo;
      return out;
    }
    pos += 2 + segLen;
  }

  // Insert a canonical 18-byte JFIF APP0 header right after FF D8
  const jfifHeader = new Uint8Array([
    0xff, 0xe0,
    0x00, 0x10, // length = 16
    0x4a, 0x46, 0x49, 0x46, 0x00, // "JFIF\0"
    0x01, 0x01, // version 1.1
    0x01, // units = DPI
    hi, lo, // Xdensity
    hi, lo, // Ydensity
    0x00, 0x00, // no thumbnail
  ]);

  const out = new Uint8Array(jpegBytes.length + jfifHeader.length);
  out.set(jpegBytes.subarray(0, 2), 0);
  out.set(jfifHeader, 2);
  out.set(jpegBytes.subarray(2), 2 + jfifHeader.length);
  return out;
}

/**
 * Reads DPI from a JPEG JFIF APP0 header if present and units === 1 (DPI) or 2 (DPCM).
 */
export function readJpegDpi(jpegBytes: Uint8Array): number | null {
  if (jpegBytes.length < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8) {
    return null;
  }
  let pos = 2;
  while (pos + 4 <= jpegBytes.length && jpegBytes[pos] === 0xff) {
    const marker = jpegBytes[pos + 1];
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      pos += 2;
      continue;
    }
    const segLen = (jpegBytes[pos + 2] << 8) | jpegBytes[pos + 3];
    if (segLen < 2 || pos + 2 + segLen > jpegBytes.length) break;

    if (
      marker === 0xe0 &&
      segLen >= 16 &&
      jpegBytes[pos + 4] === 0x4a &&
      jpegBytes[pos + 5] === 0x46 &&
      jpegBytes[pos + 6] === 0x49 &&
      jpegBytes[pos + 7] === 0x46 &&
      jpegBytes[pos + 8] === 0x00
    ) {
      const units = jpegBytes[pos + 11];
      const xDensity = (jpegBytes[pos + 12] << 8) | jpegBytes[pos + 13];
      if (units === 1 && xDensity > 0) return xDensity;
      if (units === 2 && xDensity > 0) return Math.round(xDensity * 2.54);
      return null;
    }
    pos += 2 + segLen;
  }
  return null;
}

/**
 * Injects DPI metadata into an exported PNG or JPEG Blob cleanly.
 */
export async function injectDpiMetadataIntoBlob(
  blob: Blob,
  format: 'png' | 'jpeg' | 'webp' | 'svg',
  dpi: number
): Promise<Blob> {
  if (format !== 'png' && format !== 'jpeg') return blob;
  const buf = new Uint8Array(await blob.arrayBuffer());
  const next = format === 'png' ? embedPngDpi(buf, dpi) : embedJpegDpi(buf, dpi);
  const copy = new Uint8Array(next.length);
  copy.set(next);
  return new Blob([copy.buffer], {
    type: format === 'png' ? 'image/png' : 'image/jpeg',
  });
}

function adler32(bytes: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  const MOD = 65521;
  for (let i = 0; i < bytes.length; i++) {
    s1 = (s1 + bytes[i]) % MOD;
    s2 = (s2 + s1) % MOD;
  }
  return ((s2 << 16) | s1) >>> 0;
}

/**
 * Packs bytes into an RFC 1950 zlib stream using valid stored DEFLATE blocks.
 * Works synchronously in both Node and browser environments without external deps.
 */
export function packZlibStored(raw: Uint8Array): Uint8Array {
  const maxBlock = 65535;
  const blockCount = Math.max(1, Math.ceil(raw.length / maxBlock));
  const out = new Uint8Array(2 + raw.length + blockCount * 5 + 4);
  let pos = 0;
  out[pos++] = 0x78;
  out[pos++] = 0x01;
  let offset = 0;
  do {
    const chunkLen = Math.min(maxBlock, raw.length - offset);
    const isFinal = offset + chunkLen >= raw.length;
    out[pos++] = isFinal ? 0x01 : 0x00;
    out[pos++] = chunkLen & 0xff;
    out[pos++] = (chunkLen >>> 8) & 0xff;
    const nlen = (~chunkLen) & 0xffff;
    out[pos++] = nlen & 0xff;
    out[pos++] = (nlen >>> 8) & 0xff;
    if (chunkLen > 0) {
      out.set(raw.subarray(offset, offset + chunkLen), pos);
      pos += chunkLen;
    }
    offset += chunkLen;
  } while (offset < raw.length);
  writeUint32BE(out, pos, adler32(raw));
  return out;
}

async function compressZlibBest(raw: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream !== 'undefined') {
    try {
      const copy = new Uint8Array(raw);
      const stream = new Blob([copy]).stream().pipeThrough(new CompressionStream('deflate'));
      const ab = await new Response(stream).arrayBuffer();
      return new Uint8Array(ab);
    } catch {
      // Fallback to stored zlib block
    }
  }
  return packZlibStored(raw);
}

function buildPngIccpChunk(iccBytes: Uint8Array, profileName: string, compressedIcc: Uint8Array): Uint8Array {
  const cleanName = (profileName || 'ICC Profile')
    .replace(/[^\x20-\x7e]/g, '')
    .trim()
    .slice(0, 79) || 'ICC Profile';
  const nameBytes = new TextEncoder().encode(cleanName);
  const dataLen = nameBytes.length + 2 + compressedIcc.length;
  const chunk = new Uint8Array(12 + dataLen);
  writeUint32BE(chunk, 0, dataLen);
  chunk[4] = 0x69; // i
  chunk[5] = 0x43; // C
  chunk[6] = 0x43; // C
  chunk[7] = 0x50; // P
  chunk.set(nameBytes, 8);
  chunk[8 + nameBytes.length] = 0; // null terminator
  chunk[8 + nameBytes.length + 1] = 0; // compression method 0 (zlib deflate)
  chunk.set(compressedIcc, 8 + nameBytes.length + 2);
  writeUint32BE(chunk, 8 + dataLen, crc32(chunk.subarray(4, 8 + dataLen)));
  return chunk;
}

/**
 * Inserts a valid PNG `iCCP` chunk right after IHDR (stripping conflicting `iCCP`, `sRGB`, `cICP`, `gAMA`, `cHRM`).
 */
export function embedPngIccProfileSync(
  pngBytes: Uint8Array,
  iccBytes: Uint8Array,
  profileName = 'ICC Profile',
  compressedZlib?: Uint8Array
): Uint8Array {
  if (!isPng(pngBytes) || !iccBytes || iccBytes.length < 128) return pngBytes;
  const zipped = compressedZlib ?? packZlibStored(iccBytes);
  const iccpChunk = buildPngIccpChunk(iccBytes, profileName, zipped);

  const pieces: Uint8Array[] = [pngBytes.subarray(0, 8)];
  let pos = 8;
  let inserted = false;

  while (pos + 12 <= pngBytes.length) {
    const len = readUint32BE(pngBytes, pos);
    const total = 12 + len;
    if (pos + total > pngBytes.length) {
      pieces.push(pngBytes.subarray(pos));
      break;
    }
    const type = String.fromCharCode(
      pngBytes[pos + 4],
      pngBytes[pos + 5],
      pngBytes[pos + 6],
      pngBytes[pos + 7]
    );
    // Replace existing color chunks so the embedded ICC profile is unambiguous
    if (type !== 'iCCP' && type !== 'sRGB' && type !== 'cICP' && type !== 'gAMA' && type !== 'cHRM') {
      pieces.push(pngBytes.subarray(pos, pos + total));
    }
    if (type === 'IHDR' && !inserted) {
      pieces.push(iccpChunk);
      inserted = true;
    }
    pos += total;
  }
  if (!inserted) {
    pieces.splice(1, 0, iccpChunk);
  }

  let totalLen = 0;
  for (const p of pieces) totalLen += p.length;
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const p of pieces) {
    out.set(p, cursor);
    cursor += p.length;
  }
  return out;
}

/**
 * Embeds a multi-chunk-safe JPEG `APP2 ICC_PROFILE` sequence right after SOI / APP0,
 * replacing any prior APP2 ICC_PROFILE segments.
 */
export function embedJpegIccProfile(jpegBytes: Uint8Array, iccBytes: Uint8Array): Uint8Array {
  if (jpegBytes.length < 4 || jpegBytes[0] !== 0xff || jpegBytes[1] !== 0xd8 || !iccBytes || iccBytes.length < 128) {
    return jpegBytes;
  }

  const MAX_CHUNK_PAYLOAD = 65519; // 65535 - 2 (len) - 14 ("ICC_PROFILE\0\x01\x01")
  const totalChunks = Math.ceil(iccBytes.length / MAX_CHUNK_PAYLOAD);
  if (totalChunks > 255) return jpegBytes;

  const iccSegments: Uint8Array[] = [];
  for (let i = 0; i < totalChunks; i++) {
    const start = i * MAX_CHUNK_PAYLOAD;
    const end = Math.min(iccBytes.length, start + MAX_CHUNK_PAYLOAD);
    const slice = iccBytes.subarray(start, end);
    const segLen = 2 + 14 + slice.length;
    const seg = new Uint8Array(2 + segLen);
    seg[0] = 0xff;
    seg[1] = 0xe2;
    seg[2] = (segLen >> 8) & 0xff;
    seg[3] = segLen & 0xff;
    const sig = 'ICC_PROFILE';
    for (let k = 0; k < sig.length; k++) seg[4 + k] = sig.charCodeAt(k);
    seg[15] = 0;
    seg[16] = i + 1;
    seg[17] = totalChunks;
    seg.set(slice, 18);
    iccSegments.push(seg);
  }

  const beforeSegments: Uint8Array[] = [jpegBytes.subarray(0, 2)];
  const afterSegments: Uint8Array[] = [];
  let pos = 2;
  let passedApp0 = false;

  while (pos + 4 <= jpegBytes.length && jpegBytes[pos] === 0xff) {
    const marker = jpegBytes[pos + 1];
    if (marker === 0xda || marker === 0xd9) {
      afterSegments.push(jpegBytes.subarray(pos));
      pos = jpegBytes.length;
      break;
    }
    if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      (passedApp0 ? afterSegments : beforeSegments).push(jpegBytes.subarray(pos, pos + 2));
      pos += 2;
      continue;
    }
    const segLen = (jpegBytes[pos + 2] << 8) | jpegBytes[pos + 3];
    if (segLen < 2 || pos + 2 + segLen > jpegBytes.length) {
      afterSegments.push(jpegBytes.subarray(pos));
      pos = jpegBytes.length;
      break;
    }

    const isOldIcc =
      marker === 0xe2 &&
      segLen >= 16 &&
      String.fromCharCode(...jpegBytes.subarray(pos + 4, pos + 15)) === 'ICC_PROFILE' &&
      jpegBytes[pos + 15] === 0;

    if (!isOldIcc) {
      const segSlice = jpegBytes.subarray(pos, pos + 2 + segLen);
      if (marker === 0xe0 && !passedApp0) {
        beforeSegments.push(segSlice);
        passedApp0 = true;
      } else {
        passedApp0 = true;
        afterSegments.push(segSlice);
      }
    }
    pos += 2 + segLen;
  }
  if (pos < jpegBytes.length) {
    afterSegments.push(jpegBytes.subarray(pos));
  }

  const allPieces = [...beforeSegments, ...iccSegments, ...afterSegments];
  let totalLen = 0;
  for (const p of allPieces) totalLen += p.length;
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const p of allPieces) {
    out.set(p, cursor);
    cursor += p.length;
  }
  return out;
}

function writeUint32LE(out: Uint8Array, offset: number, val: number): void {
  out[offset] = val & 0xff;
  out[offset + 1] = (val >>> 8) & 0xff;
  out[offset + 2] = (val >>> 16) & 0xff;
  out[offset + 3] = (val >>> 24) & 0xff;
}

function readUint32LE(bytes: Uint8Array, offset: number): number {
  return (
    (bytes[offset] |
      (bytes[offset + 1] << 8) |
      (bytes[offset + 2] << 16) |
      (bytes[offset + 3] << 24)) >>>
    0
  );
}

/**
 * Embeds a WebP `ICCP` chunk cleanly (adding or updating `VP8X` extended container header).
 */
export function embedWebpIccProfile(webpBytes: Uint8Array, iccBytes: Uint8Array): Uint8Array {
  if (
    webpBytes.length < 20 ||
    String.fromCharCode(...webpBytes.subarray(0, 4)) !== 'RIFF' ||
    String.fromCharCode(...webpBytes.subarray(8, 12)) !== 'WEBP' ||
    !iccBytes ||
    iccBytes.length < 128
  ) {
    return webpBytes;
  }

  let hasVp8x = false;
  let vp8xFlags = 0x20; // Bit 5 (0x20) = ICC profile present
  let canvasWMinus1 = 0;
  let canvasHMinus1 = 0;
  const keptChunks: Uint8Array[] = [];

  let pos = 12;
  while (pos + 8 <= webpBytes.length) {
    const id = String.fromCharCode(...webpBytes.subarray(pos, pos + 4));
    const size = readUint32LE(webpBytes, pos + 4);
    const paddedSize = size + (size & 1);
    const chunkEnd = Math.min(webpBytes.length, pos + 8 + paddedSize);

    if (id === 'VP8X' && size >= 10) {
      hasVp8x = true;
      vp8xFlags = webpBytes[pos + 8] | 0x20;
      canvasWMinus1 = webpBytes[pos + 12] | (webpBytes[pos + 13] << 8) | (webpBytes[pos + 14] << 16);
      canvasHMinus1 = webpBytes[pos + 15] | (webpBytes[pos + 16] << 8) | (webpBytes[pos + 17] << 16);
    } else if (id === 'ICCP') {
      // Drop existing ICCP
    } else {
      if (id === 'VP8L' && !hasVp8x && size >= 5) {
        const b0 = webpBytes[pos + 9];
        const b1 = webpBytes[pos + 10];
        const b2 = webpBytes[pos + 11];
        const b3 = webpBytes[pos + 12];
        const bits = b0 | (b1 << 8) | (b2 << 16) | (b3 << 24);
        canvasWMinus1 = bits & 0x3fff;
        canvasHMinus1 = (bits >> 14) & 0x3fff;
        if (webpBytes[pos + 12] & 0x10) vp8xFlags |= 0x10; // alpha bit
      } else if (id === 'VP8 ' && !hasVp8x && size >= 10) {
        const w = (webpBytes[pos + 14] | (webpBytes[pos + 15] << 8)) & 0x3fff;
        const h = (webpBytes[pos + 16] | (webpBytes[pos + 17] << 8)) & 0x3fff;
        if (w > 0) canvasWMinus1 = w - 1;
        if (h > 0) canvasHMinus1 = h - 1;
      } else if (id === 'ALPH') {
        vp8xFlags |= 0x10;
      }
      keptChunks.push(webpBytes.subarray(pos, chunkEnd));
    }
    pos = pos + 8 + paddedSize;
  }

  const vp8xChunk = new Uint8Array(18);
  vp8xChunk.set([0x56, 0x50, 0x38, 0x58], 0); // "VP8X"
  writeUint32LE(vp8xChunk, 4, 10);
  vp8xChunk[8] = vp8xFlags;
  vp8xChunk[12] = canvasWMinus1 & 0xff;
  vp8xChunk[13] = (canvasWMinus1 >> 8) & 0xff;
  vp8xChunk[14] = (canvasWMinus1 >> 16) & 0xff;
  vp8xChunk[15] = canvasHMinus1 & 0xff;
  vp8xChunk[16] = (canvasHMinus1 >> 8) & 0xff;
  vp8xChunk[17] = (canvasHMinus1 >> 16) & 0xff;

  const iccPad = iccBytes.length & 1;
  const iccpChunk = new Uint8Array(8 + iccBytes.length + iccPad);
  iccpChunk.set([0x49, 0x43, 0x43, 0x50], 0); // "ICCP"
  writeUint32LE(iccpChunk, 4, iccBytes.length);
  iccpChunk.set(iccBytes, 8);

  const bodyPieces = [vp8xChunk, iccpChunk, ...keptChunks];
  let bodyLen = 4; // "WEBP"
  for (const p of bodyPieces) bodyLen += p.length;

  const out = new Uint8Array(8 + bodyLen);
  out.set([0x52, 0x49, 0x46, 0x46], 0); // "RIFF"
  writeUint32LE(out, 4, bodyLen);
  out.set([0x57, 0x45, 0x42, 0x50], 8); // "WEBP"
  let cursor = 12;
  for (const p of bodyPieces) {
    out.set(p, cursor);
    cursor += p.length;
  }
  return out;
}

/**
 * Injects both DPI metadata and embedded ICC color profile into exported PNG, JPEG, or WebP Blobs.
 */
export async function injectColorAndDpiMetadataIntoBlob(
  blob: Blob,
  format: 'png' | 'jpeg' | 'webp' | 'svg',
  options: {
    dpi: number;
    iccBytes?: Uint8Array | null;
    profileName?: string;
  }
): Promise<Blob> {
  if (format === 'svg') return blob;
  let bytes: Uint8Array = new Uint8Array(await blob.arrayBuffer());

  if (format === 'png') {
    bytes = embedPngDpi(bytes, options.dpi);
    if (options.iccBytes && options.iccBytes.length >= 128) {
      const zipped = await compressZlibBest(options.iccBytes);
      bytes = embedPngIccProfileSync(
        bytes,
        options.iccBytes,
        options.profileName || 'ICC Profile',
        zipped
      );
    }
  } else if (format === 'jpeg') {
    bytes = embedJpegDpi(bytes, options.dpi);
    if (options.iccBytes && options.iccBytes.length >= 128) {
      bytes = embedJpegIccProfile(bytes, options.iccBytes);
    }
  } else if (format === 'webp') {
    if (options.iccBytes && options.iccBytes.length >= 128) {
      bytes = embedWebpIccProfile(bytes, options.iccBytes);
    }
  }

  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  const mime =
    format === 'png'
      ? 'image/png'
      : format === 'jpeg'
      ? 'image/jpeg'
      : 'image/webp';
  return new Blob([copy.buffer], { type: mime });
}

