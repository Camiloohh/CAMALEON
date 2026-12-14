/**
 * Genuine 16-bit PNG Encoder & Decoder for linear PBR Technical Maps
 * (Height, Normal, AO, Curvature, Roughness, Channel Packed).
 *
 * Emits strict PNG bitDepth = 16 (IHDR) with big-endian uint16 scanlines and
 * ZERO sRGB/gAMA/ICC chunks so numerical technical vectors & heights remain exact.
 */

const PNG_SIG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);

// Standard CRC32 table (IEEE 802.3)
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array, initial = 0xffffffff): number {
  let c = initial >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function adler32(data: Uint8Array): number {
  let s1 = 1;
  let s2 = 0;
  const MOD = 65521;
  for (let i = 0; i < data.length; i++) {
    s1 = (s1 + data[i]) % MOD;
    s2 = (s2 + s1) % MOD;
  }
  return ((s2 << 16) | s1) >>> 0;
}

/**
 * Wraps raw bytes in a valid zlib stream using uncompressed DEFLATE stored blocks (BTYPE=00),
 * or real DEFLATE compression asynchronously when CompressionStream is available.
 */
function zlibStoreSync(raw: Uint8Array): Uint8Array {
  const MAX_BLOCK = 65535;
  const numBlocks = Math.max(1, Math.ceil(raw.length / MAX_BLOCK));
  const outLen = 2 + raw.length + numBlocks * 5 + 4;
  const out = new Uint8Array(outLen);
  let pos = 0;

  // Zlib header (CM=8 deflate, CINFO=7 32K window, FCHECK so (0x78*256 + 0x01) % 31 === 0)
  out[pos++] = 0x78;
  out[pos++] = 0x01;

  let offset = 0;
  for (let b = 0; b < numBlocks; b++) {
    const remaining = raw.length - offset;
    const len = Math.min(MAX_BLOCK, remaining);
    const isFinal = b === numBlocks - 1 ? 1 : 0;
    out[pos++] = isFinal;
    out[pos++] = len & 0xff;
    out[pos++] = (len >>> 8) & 0xff;
    const nlen = (~len) & 0xffff;
    out[pos++] = nlen & 0xff;
    out[pos++] = (nlen >>> 8) & 0xff;
    if (len > 0) {
      out.set(raw.subarray(offset, offset + len), pos);
      pos += len;
      offset += len;
    }
  }

  const adler = adler32(raw);
  out[pos++] = (adler >>> 24) & 0xff;
  out[pos++] = (adler >>> 16) & 0xff;
  out[pos++] = (adler >>> 8) & 0xff;
  out[pos++] = adler & 0xff;
  return out;
}

async function zlibDeflateAsync(raw: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream !== 'undefined') {
    try {
      const cs = new CompressionStream('deflate');
      const writer = cs.writable.getWriter();
      void writer.write(new Uint8Array(raw));
      void writer.close();
      const reader = cs.readable.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          total += value.byteLength;
        }
      }
      const res = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) {
        res.set(c, off);
        off += c.byteLength;
      }
      if (res.byteLength >= 6) return res;
    } catch {
      // Fallback to stored zlib
    }
  }
  return zlibStoreSync(raw);
}

async function zlibInflateAsync(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'undefined') {
    try {
      const ds = new DecompressionStream('deflate');
      const writer = ds.writable.getWriter();
      void writer.write(new Uint8Array(compressed));
      void writer.close();
      const reader = ds.readable.getReader();
      const chunks: Uint8Array[] = [];
      let total = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          total += value.byteLength;
        }
      }
      const res = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) {
        res.set(c, off);
        off += c.byteLength;
      }
      return res;
    } catch {
      // Fall through to stored block reader or error
    }
  }

  // Pure JS fallback for uncompressed zlib stored blocks (written by zlibStoreSync)
  if (compressed.length >= 6 && (compressed[0] & 0x0f) === 8) {
    let pos = 2;
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (pos < compressed.length - 4) {
      const header = compressed[pos++];
      const btype = (header >>> 1) & 0x03;
      if (btype !== 0) {
        throw new Error('Compressed DEFLATE stream requires DecompressionStream');
      }
      const len = compressed[pos] | (compressed[pos + 1] << 8);
      pos += 4;
      const slice = compressed.subarray(pos, pos + len);
      chunks.push(slice);
      total += slice.length;
      pos += len;
      if (header & 1) break;
    }
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of chunks) {
      out.set(c, off);
      off += c.length;
    }
    return out;
  }

  throw new Error('Cannot inflate PNG IDAT stream in current environment');
}

function makeChunk(type: string, data: Uint8Array): Uint8Array {
  const chunk = new Uint8Array(12 + data.length);
  const len = data.length;
  chunk[0] = (len >>> 24) & 0xff;
  chunk[1] = (len >>> 16) & 0xff;
  chunk[2] = (len >>> 8) & 0xff;
  chunk[3] = len & 0xff;
  chunk[4] = type.charCodeAt(0);
  chunk[5] = type.charCodeAt(1);
  chunk[6] = type.charCodeAt(2);
  chunk[7] = type.charCodeAt(3);
  chunk.set(data, 8);
  const crc = crc32(chunk.subarray(4, 8 + len));
  const cOff = 8 + len;
  chunk[cOff] = (crc >>> 24) & 0xff;
  chunk[cOff + 1] = (crc >>> 16) & 0xff;
  chunk[cOff + 2] = (crc >>> 8) & 0xff;
  chunk[cOff + 3] = crc & 0xff;
  return chunk;
}

export type Png16Channels = 1 | 3 | 4;

function buildRawScanlines16(
  samples: Uint16Array,
  width: number,
  height: number,
  channels: Png16Channels
): Uint8Array {
  const rowBytes = 1 + width * channels * 2;
  const raw = new Uint8Array(height * rowBytes);
  for (let y = 0; y < height; y++) {
    const rOff = y * rowBytes;
    raw[rOff] = 0; // Filter type 0 (None) for exact linear bit preservation
    const srcRow = y * width * channels;
    let p = rOff + 1;
    for (let x = 0; x < width * channels; x++) {
      const v = samples[srcRow + x];
      raw[p++] = (v >>> 8) & 0xff; // Big-endian high byte
      raw[p++] = v & 0xff; // Big-endian low byte
    }
  }
  return raw;
}

function buildRawScanlines8(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  channels: Png16Channels
): Uint8Array {
  const rowBytes = 1 + width * channels;
  const raw = new Uint8Array(height * rowBytes);
  const pxCount = width * height;
  for (let y = 0; y < height; y++) {
    const rOff = y * rowBytes;
    raw[rOff] = 0;
    const rowPxStart = y * width;
    let p = rOff + 1;
    if (channels === 1) {
      for (let x = 0; x < width; x++) {
        const srcIdx = Math.min(pxCount - 1, rowPxStart + x) * 4;
        raw[p++] = rgba[srcIdx];
      }
    } else if (channels === 3) {
      for (let x = 0; x < width; x++) {
        const srcIdx = Math.min(pxCount - 1, rowPxStart + x) * 4;
        raw[p++] = rgba[srcIdx];
        raw[p++] = rgba[srcIdx + 1];
        raw[p++] = rgba[srcIdx + 2];
      }
    } else {
      const srcOff = rowPxStart * 4;
      raw.set(rgba.subarray(srcOff, srcOff + width * 4), p);
    }
  }
  return raw;
}

function assemblePngWithBitDepth(
  width: number,
  height: number,
  bitDepth: 8 | 16,
  channels: Png16Channels,
  zlibPayload: Uint8Array
): Uint8Array {
  const colorType = channels === 1 ? 0 : channels === 3 ? 2 : 6;
  const ihdr = new Uint8Array(13);
  ihdr[0] = (width >>> 24) & 0xff;
  ihdr[1] = (width >>> 16) & 0xff;
  ihdr[2] = (width >>> 8) & 0xff;
  ihdr[3] = width & 0xff;
  ihdr[4] = (height >>> 24) & 0xff;
  ihdr[5] = (height >>> 16) & 0xff;
  ihdr[6] = (height >>> 8) & 0xff;
  ihdr[7] = height & 0xff;
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;
  ihdr[10] = 0; // Deflate compression
  ihdr[11] = 0; // Adaptive filtering
  ihdr[12] = 0; // No interlace

  const ihdrChunk = makeChunk('IHDR', ihdr);
  const idatChunk = makeChunk('IDAT', zlibPayload);
  const iendChunk = makeChunk('IEND', new Uint8Array(0));

  const out = new Uint8Array(
    PNG_SIG.length + ihdrChunk.length + idatChunk.length + iendChunk.length
  );
  let off = 0;
  out.set(PNG_SIG, off);
  off += PNG_SIG.length;
  out.set(ihdrChunk, off);
  off += ihdrChunk.length;
  out.set(idatChunk, off);
  off += idatChunk.length;
  out.set(iendChunk, off);
  return out;
}

/**
 * Synchronously encodes an 8-bit PNG with ZERO ICC/sRGB/gAMA chunks for non-color technical maps.
 */
export function encodePng8Sync(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  channels: Png16Channels = 4
): Uint8Array {
  const raw = buildRawScanlines8(rgba, width, height, channels);
  const zlibPayload = zlibStoreSync(raw);
  return assemblePngWithBitDepth(width, height, 8, channels, zlibPayload);
}

/**
 * Asynchronously encodes a lossless compressed 8-bit PNG with ZERO ICC/sRGB/gAMA chunks.
 */
export async function encodePng8Async(
  rgba: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  channels: Png16Channels = 4
): Promise<Uint8Array> {
  const raw = buildRawScanlines8(rgba, width, height, channels);
  const zlibPayload = await zlibDeflateAsync(raw);
  return assemblePngWithBitDepth(width, height, 8, channels, zlibPayload);
}

/**
 * Synchronously encodes a 16-bit PNG using zlib stored blocks (fast, exact, zero dependencies).
 */
export function encodePng16Sync(
  samples: Uint16Array,
  width: number,
  height: number,
  channels: Png16Channels
): Uint8Array {
  const raw = buildRawScanlines16(samples, width, height, channels);
  const zlibPayload = zlibStoreSync(raw);
  return assemblePngWithBitDepth(width, height, 16, channels, zlibPayload);
}

/**
 * Asynchronously encodes a 16-bit PNG using native browser/Node CompressionStream('deflate')
 * when available for compact lossless files, falling back to stored zlib.
 */
export async function encodePng16Async(
  samples: Uint16Array,
  width: number,
  height: number,
  channels: Png16Channels
): Promise<Uint8Array> {
  const raw = buildRawScanlines16(samples, width, height, channels);
  const zlibPayload = await zlibDeflateAsync(raw);
  return assemblePngWithBitDepth(width, height, 16, channels, zlibPayload);
}

function paethPredictor(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

export interface DecodedPng16 {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  channels: Png16Channels;
  data: Uint16Array;
}

/**
 * Decodes a 16-bit PNG (grayscale=0, RGB=2, RGBA=6) back into exact uint16 samples.
 */
export async function decodePng16Async(pngBytes: Uint8Array): Promise<DecodedPng16> {
  if (pngBytes.length < 33) throw new Error('Invalid PNG header');
  for (let i = 0; i < 8; i++) {
    if (pngBytes[i] !== PNG_SIG[i]) throw new Error('Not a PNG signature');
  }

  let pos = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  const idatParts: Uint8Array[] = [];
  let totalIdat = 0;

  while (pos + 12 <= pngBytes.length) {
    const len =
      ((pngBytes[pos] << 24) |
        (pngBytes[pos + 1] << 16) |
        (pngBytes[pos + 2] << 8) |
        pngBytes[pos + 3]) >>>
      0;
    const type = String.fromCharCode(
      pngBytes[pos + 4],
      pngBytes[pos + 5],
      pngBytes[pos + 6],
      pngBytes[pos + 7]
    );
    const dataStart = pos + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > pngBytes.length) break;
    const chunkData = pngBytes.subarray(dataStart, dataEnd);

    if (type === 'IHDR' && chunkData.length >= 13) {
      width =
        ((chunkData[0] << 24) |
          (chunkData[1] << 16) |
          (chunkData[2] << 8) |
          chunkData[3]) >>>
        0;
      height =
        ((chunkData[4] << 24) |
          (chunkData[5] << 16) |
          (chunkData[6] << 8) |
          chunkData[7]) >>>
        0;
      bitDepth = chunkData[8];
      colorType = chunkData[9];
    } else if (type === 'IDAT') {
      idatParts.push(chunkData);
      totalIdat += chunkData.length;
    } else if (type === 'IEND') {
      break;
    }
    pos = dataEnd + 4;
  }

  if (bitDepth !== 16) {
    throw new Error(`Expected 16-bit PNG, received ${bitDepth}-bit`);
  }
  const channels: Png16Channels =
    colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 6 ? 4 : (() => {
      throw new Error(`Unsupported 16-bit PNG colorType ${colorType}`);
    })();

  const idatJoined = new Uint8Array(totalIdat);
  let off = 0;
  for (const part of idatParts) {
    idatJoined.set(part, off);
    off += part.length;
  }

  const raw = await zlibInflateAsync(idatJoined);
  const bpp = channels * 2;
  const stride = width * bpp;
  const unfilt = new Uint8Array(height * stride);

  for (let y = 0; y < height; y++) {
    const srcRow = y * (stride + 1);
    const fType = raw[srcRow];
    const dstRow = y * stride;
    const prevRow = (y - 1) * stride;
    for (let i = 0; i < stride; i++) {
      const xByte = raw[srcRow + 1 + i];
      const a = i >= bpp ? unfilt[dstRow + i - bpp] : 0;
      const b = y > 0 ? unfilt[prevRow + i] : 0;
      const c = y > 0 && i >= bpp ? unfilt[prevRow + i - bpp] : 0;
      let v = xByte;
      if (fType === 1) v = (xByte + a) & 0xff;
      else if (fType === 2) v = (xByte + b) & 0xff;
      else if (fType === 3) v = (xByte + ((a + b) >> 1)) & 0xff;
      else if (fType === 4) v = (xByte + paethPredictor(a, b, c)) & 0xff;
      unfilt[dstRow + i] = v;
    }
  }

  const data = new Uint16Array(width * height * channels);
  for (let i = 0; i < data.length; i++) {
    const bIdx = i * 2;
    data[i] = (unfilt[bIdx] << 8) | unfilt[bIdx + 1];
  }

  return { width, height, bitDepth, colorType, channels, data };
}
