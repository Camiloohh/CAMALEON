import { zlibSync } from 'fflate';
import { unpackBlock, undoPredictor } from './tiffCompression';
import { float16ToFloat32, linearToSrgb } from '../../engine/webgl/precisionPipeline';
import { PROJECT_IMPORT_LIMITS as limits } from '../projectLimits';

export type TiffBitDepth = 8 | 16 | 32;

export interface TiffDecodeResult {
  width: number;
  height: number;
  bitDepth: TiffBitDepth;
  rgba8: Uint8ClampedArray;
  linearRgba?: Float32Array;
  rgba16?: Uint16Array;
  iccProfileBytes?: Uint8Array;
  dpiX?: number;
  dpiY?: number;
}

export interface TiffEncodeOptions {
  bitDepth?: TiffBitDepth;
  compression?: 'deflate' | 'none';
  linearRgba?: Float32Array;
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

export function decodeTiff(input: ArrayBuffer | Uint8Array, allowSensor = false): TiffDecodeResult {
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

  let predictor = 1,
    planar = 1,
    tileWidth = 0,
    tileHeight = 0,
    associated = false;
  let formats = [1];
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

    if (tag !== TAG_ICC_PROFILE && count > 1_000_000) throw new Error('Directorio TIFF excesivo.');
    const values = () => readTagValues(view, type, count, valPos, le);
    switch (tag) {
      case 284:
        planar = values()[0];
        break;
      case 317:
        predictor = values()[0];
        break;
      case 322:
        tileWidth = values()[0];
        break;
      case 323:
        tileHeight = values()[0];
        break;
      case 324:
        stripOffsets = values();
        break;
      case 325:
        stripByteCounts = values();
        break;
      case 338:
        associated = values()[0] === 1;
        break;
      case 339:
        formats = values();
        break;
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

  if (
    width <= 0 ||
    height <= 0 ||
    width > limits.maxImageDimension ||
    height > limits.maxImageDimension ||
    width * height > limits.maxPixelsPerSurface ||
    samplesPerPixel < 1 ||
    samplesPerPixel > 4
  ) {
    throw new Error('Dimensiones inválidas en archivo TIFF.');
  }
  const bps = bitsPerSample[0];
  const float = formats[0] === 3;
  const rgb = photometric === 2 || (allowSensor && photometric === 34892);
  if (
    (!rgb && photometric !== 0 && photometric !== 1 && !(allowSensor && photometric === 32803)) ||
    (rgb ? samplesPerPixel < 3 : samplesPerPixel > 2) ||
    ![1, 2].includes(planar) ||
    ![1, 2, 3].includes(predictor) ||
    (predictor === 3 && !float) ||
    (predictor === 2 && float) ||
    !(float ? bps === 32 || bps === 16 : formats[0] === 1 && (bps === 8 || bps === 16)) ||
    bitsPerSample.some((v) => v !== bps) ||
    formats.some((v) => v !== formats[0])
  ) {
    throw new Error('Se requiere TIFF RGB o gris de 8, 16 o 32 bits compatible.');
  }
  const tiled = tileWidth > 0 || tileHeight > 0;
  const bw = tiled ? tileWidth : width,
    bh = tiled ? tileHeight : Math.min(rowsPerStrip || height, height);
  const across = Math.ceil(width / bw),
    down = Math.ceil(height / bh);
  const stride = planar === 2 ? 1 : samplesPerPixel;
  const blocks = across * down * (planar === 2 ? samplesPerPixel : 1);
  const bytesPerSample = bps / 8;
  if (
    !bw ||
    !bh ||
    bw * bh > limits.maxPixelsPerSurface ||
    stripOffsets.length !== blocks ||
    (stripByteCounts.length !== blocks && !(compression === 1 && !stripByteCounts.length))
  )
    throw new Error('Bloques TIFF incompletos.');
  const pixelCount = width * height;
  const rgba8 = new Uint8ClampedArray(pixelCount * 4);
  const rgba16 = !float && bps === 16 ? new Uint16Array(pixelCount * 4) : undefined;
  const linearRgba = float ? new Float32Array(pixelCount * 4) : undefined;
  const samples = linearRgba ?? rgba16 ?? rgba8;
  const max = float ? 1 : bps === 16 ? 65535 : 255;
  const rowBytes = bw * stride * bytesPerSample;
  for (let index = 0; index < blocks; index++) {
    const plane = Math.floor(index / (across * down));
    const x0 = (index % across) * bw,
      y0 = (Math.floor(index / across) % down) * bh;
    const rows = Math.min(height - y0, bh);
    const expected = (tiled ? bh : rows) * rowBytes;
    const off = stripOffsets[index],
      count = stripByteCounts[index] ?? expected;
    if (off < 8 || !count || off + count > bytes.length) throw new Error('Bloque TIFF fuera de rango.');
    const raw = unpackBlock(bytes.subarray(off, off + count), compression, expected);
    for (let y = 0; y < rows; y++) {
      const line = raw.subarray(y * rowBytes, (y + 1) * rowBytes);
      const data = undoPredictor(predictor === 1 ? line : line.slice(), predictor, stride, bytesPerSample, le);
      for (let x = 0; x < Math.min(width - x0, bw); x++) {
        const dst = ((y0 + y) * width + x0 + x) * 4;
        for (let c = 0; c < stride; c++) {
          const pos = (x * stride + c) * bytesPerSample;
          const v =
            bps === 32
              ? data.getFloat32(pos, le)
              : bps === 8
                ? data.getUint8(pos)
                : float
                  ? float16ToFloat32(data.getUint16(pos, le))
                  : data.getUint16(pos, le);
          if (!Number.isFinite(v)) throw new Error('Muestra TIFF no finita.');
          samples[dst + plane + c] = v;
        }
      }
    }
  }
  for (let i = 0; i < samples.length; i += 4) {
    const alpha = rgb
      ? samplesPerPixel === 4
        ? samples[i + 3]
        : max
      : samplesPerPixel === 2
        ? samples[i + 1]
        : max;
    if (!rgb) samples[i] = samples[i + 1] = samples[i + 2] = photometric === 0 ? max - samples[i] : samples[i];
    samples[i + 3] = alpha;
    for (let c = 0; c < 3; c++) {
      if (associated && alpha > 0 && alpha !== max) {
        const straight = (samples[i + c] * max) / alpha;
        samples[i + c] = float ? straight : Math.min(max, Math.round(straight));
      }
      if (float) rgba8[i + c] = 255 * linearToSrgb(samples[i + c]);
      else if (rgba16) rgba8[i + c] = samples[i + c] / 257;
    }
    rgba8[i + 3] = (alpha * 255) / max;
  }
  return {
    width,
    height,
    bitDepth: bps as TiffBitDepth,
    rgba8,
    rgba16,
    linearRgba,
    iccProfileBytes,
    dpiX,
    dpiY,
  };
}

/**
 * Little-endian straight-alpha TIFF. Float samples are linear.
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
  const bitDepth: TiffBitDepth = options.bitDepth ?? 8;
  const dpi = Math.max(1, Math.round(options.dpi ?? 72));
  const icc =
    options.iccProfileBytes && options.iccProfileBytes.byteLength > 0 ? options.iccProfileBytes : null;
  return encodeTiffExact(rgba8, w, h, bitDepth, dpi, icc, options, rgba16Override);
}

function encodeTiffExact(
  rgba8: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number,
  bitDepth: TiffBitDepth,
  dpi: number,
  icc: Uint8Array | null,
  options: TiffEncodeOptions,
  rgba16Override?: Uint16Array
): Uint8Array {
  const samplesPerPixel = 4;
  const bytesPerSample = bitDepth / 8;
  const pixelBytes = w * h * samplesPerPixel * bytesPerSample;

  const entries: Array<{ tag: number; type: number; count: number; value: number }> = [];
  const headerSize = 8;
  const entriesCount = (icc ? 14 : 13) + (bitDepth === 32 ? 1 : 0);
  const raw = new Uint8Array(pixelBytes);
  const data = new DataView(raw.buffer);
  if (bitDepth === 32 && options.linearRgba?.length !== w * h * 4)
    throw new Error('TIFF requiere muestras flotantes.');
  for (let i = 0; i < w * h * 4; i++) {
    if (bitDepth === 32) {
      const value = options.linearRgba![i];
      if (!Number.isFinite(value)) throw new Error('Valor TIFF no finito.');
      data.setFloat32(i * 4, value, true);
    } else if (bitDepth === 16)
      data.setUint16(i * 2, rgba16Override ? rgba16Override[i] : rgba8[i] * 257, true);
    else raw[i] = rgba8[i];
  }
  const compressed = options.compression === 'deflate';
  const payload = compressed ? zlibSync(raw, { level: 4 }) : raw;
  const ifdSize = 2 + entriesCount * 12 + 4;
  const bpsOffset = headerSize + ifdSize;
  const xResOffset = bpsOffset + (bitDepth === 32 ? 16 : 8);
  const yResOffset = xResOffset + 8;
  const iccOffset = yResOffset + 8;
  const iccLen = icc ? icc.byteLength : 0;
  const paddedIccLen = iccLen + (iccLen % 2);
  const pixelOffset = icc ? iccOffset + paddedIccLen : yResOffset + 8;

  entries.push(
    { tag: TAG_IMAGE_WIDTH, type: TYPE_LONG, count: 1, value: w },
    { tag: TAG_IMAGE_LENGTH, type: TYPE_LONG, count: 1, value: h },
    { tag: TAG_BITS_PER_SAMPLE, type: TYPE_SHORT, count: 4, value: bpsOffset },
    { tag: TAG_COMPRESSION, type: TYPE_SHORT, count: 1, value: compressed ? 8 : 1 },
    { tag: TAG_PHOTOMETRIC, type: TYPE_SHORT, count: 1, value: 2 },
    { tag: TAG_STRIP_OFFSETS, type: TYPE_LONG, count: 1, value: pixelOffset },
    { tag: TAG_SAMPLES_PER_PIXEL, type: TYPE_SHORT, count: 1, value: samplesPerPixel },
    { tag: TAG_ROWS_PER_STRIP, type: TYPE_LONG, count: 1, value: h },
    { tag: TAG_STRIP_BYTE_COUNTS, type: TYPE_LONG, count: 1, value: payload.length },
    { tag: TAG_X_RESOLUTION, type: TYPE_RATIONAL, count: 1, value: xResOffset },
    { tag: TAG_Y_RESOLUTION, type: TYPE_RATIONAL, count: 1, value: yResOffset },
    { tag: TAG_RESOLUTION_UNIT, type: TYPE_SHORT, count: 1, value: 2 },
    { tag: TAG_EXTRA_SAMPLES, type: TYPE_SHORT, count: 1, value: 2 }
  );
  if (icc) {
    entries.push({ tag: TAG_ICC_PROFILE, type: TYPE_UNDEFINED, count: iccLen, value: iccOffset });
  }
  if (bitDepth === 32) entries.push({ tag: 339, type: TYPE_SHORT, count: 4, value: bpsOffset + 8 });
  entries.sort((a, b) => a.tag - b.tag);

  const out = new Uint8Array(pixelOffset + payload.length);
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
    if (bitDepth === 32) view.setUint16(bpsOffset + 8 + 2 * c, 3, true);
    view.setUint16(bpsOffset + c * 2, bitDepth, true);
  }
  view.setUint32(xResOffset, dpi, true);
  view.setUint32(xResOffset + 4, 1, true);
  view.setUint32(yResOffset, dpi, true);
  view.setUint32(yResOffset + 4, 1, true);

  if (icc) {
    out.set(icc, iccOffset);
  }

  out.set(payload, pixelOffset);
  return out;
}
