/**
 * Pure-TypeScript, dependency-free TIFF 8-bit & 16-bit Codec (lazy-loaded on demand).
 * Supports little-endian and big-endian TIFF headers, uncompressed & PackBits strips,
 * RGB/RGBA/Grayscale photometric modes, DPI resolution tags, and ICC profile passthrough.
 */

import { PROJECT_IMPORT_LIMITS as limits } from '../projectLimits';

export type TiffBitDepth = 8 | 16;

export interface TiffDecodeResult {
  width: number;
  height: number;
  bitDepth: TiffBitDepth;
  rgba8: Uint8ClampedArray;
  rgba16?: Uint16Array;
  iccProfileBytes?: Uint8Array;
  dpiX?: number;
  dpiY?: number;
}

export interface TiffEncodeOptions {
  bitDepth?: TiffBitDepth;
  dpi?: number;
  iccProfileBytes?: Uint8Array;
}

// TIFF Tag IDs
const TAG_IMAGE_WIDTH = 256;
const TAG_IMAGE_LENGTH = 257;
const TAG_BITS_PER_SAMPLE = 258;
const TAG_COMPRESSION = 259;
const TAG_PHOTOMETRIC = 262;
const TAG_STRIP_OFFSETS = 273;
const TAG_SAMPLES_PER_PIXEL = 277;
const TAG_ROWS_PER_STRIP = 278;
const TAG_STRIP_BYTE_COUNTS = 279;
const TAG_X_RESOLUTION = 282;
const TAG_Y_RESOLUTION = 283;
const TAG_RESOLUTION_UNIT = 296;
const TAG_EXTRA_SAMPLES = 338;
const TAG_ICC_PROFILE = 34675;

const TYPE_SHORT = 3;
const TYPE_LONG = 4;
const TYPE_RATIONAL = 5;
const TYPE_UNDEFINED = 7;

function decodePackBits(src: Uint8Array, expectedBytes: number): Uint8Array {
  const out = new Uint8Array(expectedBytes);
  let sp = 0;
  let dp = 0;
  while (sp < src.length && dp < expectedBytes) {
    let n = src[sp++];
    if (n >= 128) n -= 256;
    if (n >= 0) {
      const count = n + 1;
      for (let i = 0; i < count && sp < src.length && dp < expectedBytes; i++) {
        out[dp++] = src[sp++];
      }
    } else if (n !== -128) {
      const count = 1 - n;
      const val = sp < src.length ? src[sp++] : 0;
      for (let i = 0; i < count && dp < expectedBytes; i++) {
        out[dp++] = val;
      }
    }
  }
  return out;
}

function readTagValues(
  view: DataView,
  type: number,
  count: number,
  valueOffsetPos: number,
  le: boolean
): number[] {
  const typeSize = type === TYPE_SHORT ? 2 : type === TYPE_LONG ? 4 : type === TYPE_RATIONAL ? 8 : 1;
  const totalBytes = typeSize * count;
  const dataOffset = totalBytes <= 4 ? valueOffsetPos : view.getUint32(valueOffsetPos, le);
  if (dataOffset < 0 || dataOffset + totalBytes > view.byteLength) return [];

  const values: number[] = [];
  for (let i = 0; i < count; i++) {
    if (type === TYPE_SHORT) {
      values.push(view.getUint16(dataOffset + i * 2, le));
    } else if (type === TYPE_LONG) {
      values.push(view.getUint32(dataOffset + i * 4, le));
    } else if (type === TYPE_RATIONAL) {
      const num = view.getUint32(dataOffset + i * 8, le);
      const den = view.getUint32(dataOffset + i * 8 + 4, le);
      values.push(den !== 0 ? num / den : 0);
    } else {
      values.push(view.getUint8(dataOffset + i));
    }
  }
  return values;
}

export function isTiffBuffer(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 8) return false;
  const isLE = bytes[0] === 0x49 && bytes[1] === 0x49;
  const isBE = bytes[0] === 0x4d && bytes[1] === 0x4d;
  if (!isLE && !isBE) return false;
  const magic = isLE ? bytes[2] | (bytes[3] << 8) : (bytes[2] << 8) | bytes[3];
  return magic === 42;
}

export function decodeTiff(input: ArrayBuffer | Uint8Array): TiffDecodeResult {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!isTiffBuffer(bytes)) {
    throw new Error('El archivo no es un TIFF válido (cabecera II/MM 42 no encontrada).');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const le = bytes[0] === 0x49;
  const ifdOffset = view.getUint32(4, le);
  if (ifdOffset + 2 > view.byteLength) {
    throw new Error('Archivo TIFF truncado (IFD inválido).');
  }
  const entryCount = view.getUint16(ifdOffset, le);

  let width = 0;
  let height = 0;
  let bitsPerSample: number[] = [8];
  let samplesPerPixel = 1;
  let compression = 1;
  let photometric = 2;
  let stripOffsets: number[] = [];
  let stripByteCounts: number[] = [];
  let rowsPerStrip = 0;
  let dpiX: number | undefined;
  let dpiY: number | undefined;
  let iccProfileBytes: Uint8Array | undefined;

  for (let i = 0; i < entryCount; i++) {
    const pos = ifdOffset + 2 + i * 12;
    if (pos + 12 > view.byteLength) break;
    const tag = view.getUint16(pos, le);
    const type = view.getUint16(pos + 2, le);
    const count = view.getUint32(pos + 4, le);
    const valPos = pos + 8;

    switch (tag) {
      case TAG_IMAGE_WIDTH:
        width = readTagValues(view, type, 1, valPos, le)[0] ?? 0;
        break;
      case TAG_IMAGE_LENGTH:
        height = readTagValues(view, type, 1, valPos, le)[0] ?? 0;
        break;
      case TAG_BITS_PER_SAMPLE:
        bitsPerSample = readTagValues(view, type, count, valPos, le);
        break;
      case TAG_COMPRESSION:
        compression = readTagValues(view, type, 1, valPos, le)[0] ?? 1;
        break;
      case TAG_PHOTOMETRIC:
        photometric = readTagValues(view, type, 1, valPos, le)[0] ?? 2;
        break;
      case TAG_SAMPLES_PER_PIXEL:
        samplesPerPixel = readTagValues(view, type, 1, valPos, le)[0] ?? 1;
        break;
      case TAG_STRIP_OFFSETS:
        stripOffsets = readTagValues(view, type, count, valPos, le);
        break;
      case TAG_STRIP_BYTE_COUNTS:
        stripByteCounts = readTagValues(view, type, count, valPos, le);
        break;
      case TAG_ROWS_PER_STRIP:
        rowsPerStrip = readTagValues(view, type, 1, valPos, le)[0] ?? 0;
        break;
      case TAG_X_RESOLUTION:
        dpiX = readTagValues(view, type, 1, valPos, le)[0];
        break;
      case TAG_Y_RESOLUTION:
        dpiY = readTagValues(view, type, 1, valPos, le)[0];
        break;
      case TAG_ICC_PROFILE: {
        const off = count <= 4 ? valPos : view.getUint32(valPos, le);
        if (off >= 0 && off + count <= bytes.byteLength && count > 0) {
          iccProfileBytes = bytes.slice(off, off + count);
        }
        break;
      }
      default:
        break;
    }
  }

  if (width <= 0 || height <= 0 || width > limits.maxImageDimension || height > limits.maxImageDimension ||
    width * height > limits.maxPixelsPerSurface || samplesPerPixel < 1 || samplesPerPixel > 4) {
    throw new Error('Dimensiones inválidas en archivo TIFF.');
  }
  if (compression !== 1 && compression !== 32773) {
    throw new Error(
      `Compresión TIFF (${compression}) no soportada aún. Usa TIFF sin comprimir o PackBits.`
    );
  }
  if (rowsPerStrip <= 0 || rowsPerStrip > height) {
    rowsPerStrip = height;
  }

  const bps = bitsPerSample[0] === 16 ? 16 : 8;
  const bytesPerSample = bps / 8;
  const rowBytes = width * samplesPerPixel * bytesPerSample;
  const fullRaw = new Uint8Array(height * rowBytes);

  let rowCursor = 0;
  for (let s = 0; s < stripOffsets.length && rowCursor < height; s++) {
    const off = stripOffsets[s];
    const rowsInStrip = Math.min(rowsPerStrip, height - rowCursor);
    const expected = rowsInStrip * rowBytes;
    const count = stripByteCounts[s] ?? expected;
    if (off < 0 || off + count > bytes.byteLength) {
      throw new Error('Datos de strip TIFF fuera de rango.');
    }
    const stripSlice = bytes.subarray(off, off + count);
    const decoded = compression === 32773 ? decodePackBits(stripSlice, expected) : stripSlice;
    const copyLen = Math.min(expected, decoded.byteLength);
    fullRaw.set(decoded.subarray(0, copyLen), rowCursor * rowBytes);
    rowCursor += rowsInStrip;
  }

  const pixelCount = width * height;
  const rgba8 = new Uint8ClampedArray(pixelCount * 4);
  const rgba16 = bps === 16 ? new Uint16Array(pixelCount * 4) : undefined;
  const rawView = new DataView(fullRaw.buffer, fullRaw.byteOffset, fullRaw.byteLength);

  const readSample16 = (byteIdx: number) => rawView.getUint16(byteIdx, le);

  for (let i = 0; i < pixelCount; i++) {
    const base = i * samplesPerPixel * bytesPerSample;
    const dst = i * 4;
    if (bps === 16 && rgba16) {
      if (samplesPerPixel >= 4) {
        rgba16[dst] = readSample16(base);
        rgba16[dst + 1] = readSample16(base + 2);
        rgba16[dst + 2] = readSample16(base + 4);
        rgba16[dst + 3] = readSample16(base + 6);
      } else if (samplesPerPixel === 3) {
        rgba16[dst] = readSample16(base);
        rgba16[dst + 1] = readSample16(base + 2);
        rgba16[dst + 2] = readSample16(base + 4);
        rgba16[dst + 3] = 65535;
      } else if (samplesPerPixel === 2) {
        let g = readSample16(base);
        if (photometric === 0) g = 65535 - g;
        rgba16[dst] = g;
        rgba16[dst + 1] = g;
        rgba16[dst + 2] = g;
        rgba16[dst + 3] = readSample16(base + 2);
      } else {
        let g = readSample16(base);
        if (photometric === 0) g = 65535 - g;
        rgba16[dst] = g;
        rgba16[dst + 1] = g;
        rgba16[dst + 2] = g;
        rgba16[dst + 3] = 65535;
      }
      rgba8[dst] = Math.round(rgba16[dst] / 257);
      rgba8[dst + 1] = Math.round(rgba16[dst + 1] / 257);
      rgba8[dst + 2] = Math.round(rgba16[dst + 2] / 257);
      rgba8[dst + 3] = Math.round(rgba16[dst + 3] / 257);
    } else {
      if (samplesPerPixel >= 4) {
        rgba8[dst] = fullRaw[base];
        rgba8[dst + 1] = fullRaw[base + 1];
        rgba8[dst + 2] = fullRaw[base + 2];
        rgba8[dst + 3] = fullRaw[base + 3];
      } else if (samplesPerPixel === 3) {
        rgba8[dst] = fullRaw[base];
        rgba8[dst + 1] = fullRaw[base + 1];
        rgba8[dst + 2] = fullRaw[base + 2];
        rgba8[dst + 3] = 255;
      } else if (samplesPerPixel === 2) {
        let g = fullRaw[base];
        if (photometric === 0) g = 255 - g;
        rgba8[dst] = g;
        rgba8[dst + 1] = g;
        rgba8[dst + 2] = g;
        rgba8[dst + 3] = fullRaw[base + 1];
      } else {
        let g = fullRaw[base];
        if (photometric === 0) g = 255 - g;
        rgba8[dst] = g;
        rgba8[dst + 1] = g;
        rgba8[dst + 2] = g;
        rgba8[dst + 3] = 255;
      }
    }
  }

  return {
    width,
    height,
    bitDepth: bps,
    rgba8,
    rgba16,
    iccProfileBytes,
    dpiX,
    dpiY,
  };
}

/**
 * Encodes RGBA8 (or optional RGBA16) pixels into an uncompressed little-endian TIFF file.
 */
export function encodeTiff(
  rgba8: Uint8ClampedArray | Uint8Array,
  width: number,
  height: number,
  options: TiffEncodeOptions = {},
  rgba16Override?: Uint16Array
): Uint8Array {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const bitDepth: TiffBitDepth = options.bitDepth === 16 ? 16 : 8;
  const dpi = Math.max(1, Math.round(options.dpi ?? 72));
  const icc =
    options.iccProfileBytes && options.iccProfileBytes.byteLength > 0
      ? options.iccProfileBytes
      : null;
  return encodeTiffExact(rgba8, w, h, bitDepth, dpi, icc, rgba16Override);
}

function encodeTiffExact(
  rgba8: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
  bitDepth: TiffBitDepth,
  dpi: number,
  icc: Uint8Array | null,
  rgba16Override?: Uint16Array
): Uint8Array {
  const samplesPerPixel = 4;
  const bytesPerSample = bitDepth / 8;
  const pixelBytes = w * h * samplesPerPixel * bytesPerSample;

  const entries: Array<{ tag: number; type: number; count: number; value: number }> = [];
  const headerSize = 8;
  const entriesCount = icc ? 14 : 13;
  const ifdSize = 2 + entriesCount * 12 + 4;
  const bpsOffset = headerSize + ifdSize;
  const xResOffset = bpsOffset + 8;
  const yResOffset = xResOffset + 8;
  const iccOffset = yResOffset + 8;
  const iccLen = icc ? icc.byteLength : 0;
  const paddedIccLen = iccLen + (iccLen % 2);
  const pixelOffset = icc ? iccOffset + paddedIccLen : yResOffset + 8;

  entries.push(
    { tag: TAG_IMAGE_WIDTH, type: TYPE_LONG, count: 1, value: w },
    { tag: TAG_IMAGE_LENGTH, type: TYPE_LONG, count: 1, value: h },
    { tag: TAG_BITS_PER_SAMPLE, type: TYPE_SHORT, count: 4, value: bpsOffset },
    { tag: TAG_COMPRESSION, type: TYPE_SHORT, count: 1, value: 1 },
    { tag: TAG_PHOTOMETRIC, type: TYPE_SHORT, count: 1, value: 2 },
    { tag: TAG_STRIP_OFFSETS, type: TYPE_LONG, count: 1, value: pixelOffset },
    { tag: TAG_SAMPLES_PER_PIXEL, type: TYPE_SHORT, count: 1, value: samplesPerPixel },
    { tag: TAG_ROWS_PER_STRIP, type: TYPE_LONG, count: 1, value: h },
    { tag: TAG_STRIP_BYTE_COUNTS, type: TYPE_LONG, count: 1, value: pixelBytes },
    { tag: TAG_X_RESOLUTION, type: TYPE_RATIONAL, count: 1, value: xResOffset },
    { tag: TAG_Y_RESOLUTION, type: TYPE_RATIONAL, count: 1, value: yResOffset },
    { tag: TAG_RESOLUTION_UNIT, type: TYPE_SHORT, count: 1, value: 2 },
    { tag: TAG_EXTRA_SAMPLES, type: TYPE_SHORT, count: 1, value: 2 }
  );
  if (icc) {
    entries.push({ tag: TAG_ICC_PROFILE, type: TYPE_UNDEFINED, count: iccLen, value: iccOffset });
  }
  entries.sort((a, b) => a.tag - b.tag);

  const out = new Uint8Array(pixelOffset + pixelBytes);
  const view = new DataView(out.buffer);

  out[0] = 0x49;
  out[1] = 0x49;
  view.setUint16(2, 42, true);
  view.setUint32(4, headerSize, true);

  let pos = headerSize;
  view.setUint16(pos, entries.length, true);
  pos += 2;
  for (const e of entries) {
    view.setUint16(pos, e.tag, true);
    view.setUint16(pos + 2, e.type, true);
    view.setUint32(pos + 4, e.count, true);
    if (e.type === TYPE_SHORT && e.count === 1) {
      view.setUint16(pos + 8, e.value, true);
    } else {
      view.setUint32(pos + 8, e.value, true);
    }
    pos += 12;
  }
  view.setUint32(pos, 0, true); // next IFD = 0

  for (let c = 0; c < 4; c++) {
    view.setUint16(bpsOffset + c * 2, bitDepth, true);
  }
  view.setUint32(xResOffset, dpi, true);
  view.setUint32(xResOffset + 4, 1, true);
  view.setUint32(yResOffset, dpi, true);
  view.setUint32(yResOffset + 4, 1, true);

  if (icc) {
    out.set(icc, iccOffset);
  }

  if (bitDepth === 16) {
    const sampleCount = w * h * 4;
    for (let i = 0; i < sampleCount; i++) {
      const v = rgba16Override ? rgba16Override[i] : rgba8[i] * 257;
      view.setUint16(pixelOffset + i * 2, v, true);
    }
  } else {
    out.set(rgba8.subarray(0, pixelBytes), pixelOffset);
  }

  return out;
}
