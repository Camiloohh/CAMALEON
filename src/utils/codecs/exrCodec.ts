import { unzlibSync } from 'fflate';
import { PROJECT_IMPORT_LIMITS as limits } from '../projectLimits';
/**
 * TypeScript OpenEXR Scanline Codec (lazy-loaded on demand).
 * Supports OpenEXR 2.0 magic `0x01312f76`, uncompressed, ZIP and ZIPS scanline images,
 * HALF (16-bit float) and FLOAT (32-bit float) RGBA/RGB channels, and sRGB/Linear conversion.
 */

import {
  float16ToFloat32,
  float32ToFloat16,
  linearToSrgb,
  srgbToLinear,
} from '../../engine/webgl/precisionPipeline';

export type ExrPixelType = 'half' | 'float';

const EXR_MAGIC = 0x01312f76;
const EXR_VERSION = 2;
const PIXEL_TYPE_HALF = 1;
const PIXEL_TYPE_FLOAT = 2;

export interface ExrDecodeResult {
  width: number;
  height: number;
  pixelType: ExrPixelType;
  /** Linear float32 RGBA buffer (length width*height*4). */
  linearRgba: Float32Array;
  /** Tone-mapped sRGB 8-bit RGBA preview buffer for canvas layers. */
  rgba8: Uint8ClampedArray;
}

export interface ExrEncodeOptions {
  pixelType?: ExrPixelType;
  /** If true, treats input `rgba8` as sRGB and converts RGB channels to linear float on write. */
  convertSrgbToLinear?: boolean;
}

export function isExrBuffer(bytes: Uint8Array): boolean {
  if (bytes.byteLength < 8) return false;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return view.getUint32(0, true) === EXR_MAGIC;
}

function readCString(bytes: Uint8Array, pos: number): { value: string; nextPos: number } {
  let end = pos;
  while (end < bytes.byteLength && bytes[end] !== 0) end++;
  let str = '';
  for (let i = pos; i < end; i++) str += String.fromCharCode(bytes[i]);
  return { value: str, nextPos: Math.min(bytes.byteLength, end + 1) };
}

function writeCString(out: number[], str: string): void {
  for (let i = 0; i < str.length; i++) out.push(str.charCodeAt(i));
  out.push(0);
}

function writeU32LE(out: number[], val: number): void {
  out.push(val & 0xff, (val >>> 8) & 0xff, (val >>> 16) & 0xff, (val >>> 24) & 0xff);
}

function writeI32LE(out: number[], val: number): void {
  writeU32LE(out, val | 0);
}

interface ExrChannelDesc {
  name: string;
  pixelType: number;
}

export function encodeExr(
  rgba8: Uint8ClampedArray | Uint8Array | null,
  width: number,
  height: number,
  options: ExrEncodeOptions = {},
  linearFloatOverride?: Float32Array | ((y: number) => Float32Array)
): Uint8Array {
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (
    (linearFloatOverride instanceof Float32Array && linearFloatOverride.length < w * h * 4) ||
    (!linearFloatOverride && (!rgba8 || rgba8.length < w * h * 4))
  )
    throw new Error('Datos EXR incompletos.');
  const pixelType: ExrPixelType = options.pixelType === 'float' ? 'float' : 'half';
  const exrTypeCode = pixelType === 'float' ? PIXEL_TYPE_FLOAT : PIXEL_TYPE_HALF;
  const bytesPerSample = pixelType === 'float' ? 4 : 2;
  const convert = options.convertSrgbToLinear ?? true;

  // Channels MUST be alphabetically ordered in OpenEXR header: A, B, G, R
  const channelNames = ['A', 'B', 'G', 'R'];
  const header: number[] = [];
  writeU32LE(header, EXR_MAGIC);
  writeU32LE(header, EXR_VERSION);

  const writeAttr = (name: string, type: string, payload: number[]) => {
    writeCString(header, name);
    writeCString(header, type);
    writeU32LE(header, payload.length);
    for (let i = 0; i < payload.length; i++) header.push(payload[i]);
  };

  // channels
  const chPayload: number[] = [];
  for (const ch of channelNames) {
    writeCString(chPayload, ch);
    writeI32LE(chPayload, exrTypeCode);
    chPayload.push(0, 0, 0, 0); // pLinear=0, reserved 3 bytes
    writeI32LE(chPayload, 1); // xSampling
    writeI32LE(chPayload, 1); // ySampling
  }
  chPayload.push(0); // end of chlist
  writeAttr('channels', 'chlist', chPayload);

  // compression = NO_COMPRESSION (0)
  writeAttr('compression', 'compression', [0]);

  // dataWindow & displayWindow (box2i: xMin, yMin, xMax, yMax)
  const boxPayload: number[] = [];
  writeI32LE(boxPayload, 0);
  writeI32LE(boxPayload, 0);
  writeI32LE(boxPayload, w - 1);
  writeI32LE(boxPayload, h - 1);
  writeAttr('dataWindow', 'box2i', boxPayload);
  writeAttr('displayWindow', 'box2i', boxPayload);

  // lineOrder = INCREASING_Y (0)
  writeAttr('lineOrder', 'lineOrder', [0]);

  // pixelAspectRatio = 1.0
  const parBuf = new ArrayBuffer(4);
  new DataView(parBuf).setFloat32(0, 1.0, true);
  writeAttr('pixelAspectRatio', 'float', Array.from(new Uint8Array(parBuf)));

  // screenWindowCenter = (0, 0)
  writeAttr('screenWindowCenter', 'v2f', [0, 0, 0, 0]);

  // screenWindowWidth = 1.0
  writeAttr('screenWindowWidth', 'float', Array.from(new Uint8Array(parBuf)));

  // End of header
  header.push(0);

  const offsetTableSize = h * 8;
  const rowPayloadSize = w * channelNames.length * bytesPerSample;
  const scanlineBlockSize = 8 + rowPayloadSize; // y(4) + dataSize(4) + planar channels
  const dataStart = header.length + offsetTableSize;
  const totalBytes = dataStart + h * scanlineBlockSize;

  const out = new Uint8Array(totalBytes);
  out.set(header, 0);
  const view = new DataView(out.buffer);

  // Populate offset table and planar scanlines
  for (let y = 0; y < h; y++) {
    const blockOff = dataStart + y * scanlineBlockSize;
    view.setUint32(header.length + y * 8, blockOff, true);
    view.setUint32(header.length + y * 8 + 4, 0, true);

    view.setInt32(blockOff, y, true);
    view.setInt32(blockOff + 4, rowPayloadSize, true);

    const row = typeof linearFloatOverride === 'function' ? linearFloatOverride(y) : undefined;
    if (row && row.length !== w * 4) throw new Error('Fila EXR incompleta.');
    let chBase = blockOff + 8;
    // Order: A(3), B(2), G(1), R(0)
    const srcChannels = [3, 2, 1, 0];
    for (const sc of srcChannels) {
      const isAlpha = sc === 3;
      for (let x = 0; x < w; x++) {
        const idx = (y * w + x) * 4 + sc;
        let val = row
          ? row[x * 4 + sc]
          : linearFloatOverride instanceof Float32Array
            ? linearFloatOverride[idx]
            : rgba8![idx] / 255;
        if (!linearFloatOverride && convert && !isAlpha) {
          val = srgbToLinear(val);
        }
        if (!Number.isFinite(val)) throw new Error('Valor EXR no finito.');
        if (pixelType === 'half' && Math.abs(val) > 65504)
          throw new Error('El valor excede HALF. Usa EXR de 32 bits.');
        if (pixelType === 'float') {
          view.setFloat32(chBase + x * 4, val, true);
        } else {
          view.setUint16(chBase + x * 2, float32ToFloat16(val), true);
        }
      }
      chBase += w * bytesPerSample;
    }
  }

  return out;
}

export function decodeExr(input: ArrayBuffer | Uint8Array): ExrDecodeResult {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (!isExrBuffer(bytes)) {
    throw new Error('El archivo no es un OpenEXR válido.');
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;

  const channels: ExrChannelDesc[] = [];
  let compression = 0;
  let xMin = 0;
  let yMin = 0;
  let xMax = 0;
  let yMax = 0;

  while (pos < bytes.byteLength) {
    const nameRes = readCString(bytes, pos);
    pos = nameRes.nextPos;
    if (!nameRes.value) break; // end of header

    const typeRes = readCString(bytes, pos);
    pos = typeRes.nextPos;
    const size = view.getUint32(pos, true);
    pos += 4;
    const payloadStart = pos;
    const payloadEnd = payloadStart + size;
    if (payloadEnd > bytes.byteLength) {
      throw new Error('Cabecera OpenEXR truncada.');
    }

    if (nameRes.value === 'channels') {
      let cPos = payloadStart;
      while (cPos < payloadEnd) {
        const chName = readCString(bytes, cPos);
        cPos = chName.nextPos;
        if (!chName.value) break;
        if (
          cPos + 16 > payloadEnd ||
          view.getInt32(cPos + 8, true) !== 1 ||
          view.getInt32(cPos + 12, true) !== 1
        )
          throw new Error('Muestreo de canal EXR no compatible.');
        const pType = view.getInt32(cPos, true);
        cPos += 16; // pType(4) + pLinear(1) + reserved(3) + xSampling(4) + ySampling(4)
        channels.push({ name: chName.value, pixelType: pType });
      }
    } else if (nameRes.value === 'compression' && size >= 1) {
      compression = bytes[payloadStart];
    } else if (nameRes.value === 'dataWindow' && size >= 16) {
      xMin = view.getInt32(payloadStart, true);
      yMin = view.getInt32(payloadStart + 4, true);
      xMax = view.getInt32(payloadStart + 8, true);
      yMax = view.getInt32(payloadStart + 12, true);
    }

    pos = payloadEnd;
  }

  if (![0, 2, 3].includes(compression) || view.getUint32(4, true) & 0x1a00) {
    throw new Error('Se requiere OpenEXR por líneas sin compresión, ZIP o ZIPS.');
  }
  const rowsPerChunk = compression === 3 ? 16 : 1;
  const width = xMax - xMin + 1;
  const height = yMax - yMin + 1;
  const chunks = Math.ceil(height / rowsPerChunk);
  if (
    width <= 0 ||
    height <= 0 ||
    width > limits.maxImageDimension ||
    height > limits.maxImageDimension ||
    width * height > limits.maxPixelsPerSurface ||
    channels.length === 0 ||
    channels.some((c) => c.pixelType !== PIXEL_TYPE_HALF && c.pixelType !== PIXEL_TYPE_FLOAT) ||
    pos + chunks * 8 > bytes.length
  ) {
    throw new Error('Ventana o canales inválidos en OpenEXR.');
  }

  const offsetTablePos = pos;
  const linearRgba = new Float32Array(width * height * 4);
  // Default alpha = 1 if file only has RGB
  for (let i = 3; i < linearRgba.length; i += 4) linearRgba[i] = 1;

  const hasFloatChannel = channels.some((c) => c.pixelType === PIXEL_TYPE_FLOAT);
  const pixelType: ExrPixelType = hasFloatChannel ? 'float' : 'half';

  const rowBytes = width * channels.reduce((n, c) => n + (c.pixelType === PIXEL_TYPE_FLOAT ? 4 : 2), 0);
  const seen = new Set<number>();
  for (let k = 0; k < chunks; k++) {
    const index = offsetTablePos + k * 8;
    const offset = view.getUint32(index, true);
    if (
      view.getUint32(index + 4, true) !== 0 ||
      offset + 8 > bytes.length ||
      offset < offsetTablePos + chunks * 8
    )
      throw new Error('Tabla de líneas OpenEXR fuera de rango.');
    const start = view.getInt32(offset, true) - yMin;
    const size = view.getUint32(offset + 4, true);
    const rows = Math.min(rowsPerChunk, height - start);
    const expected = rowBytes * rows;
    if (
      start < 0 ||
      start >= height ||
      start % rowsPerChunk ||
      seen.has(start) ||
      offset + 8 + size > bytes.length ||
      expected > limits.maxPixelsPerSurface * 16 ||
      size > expected ||
      (!compression && size !== expected)
    )
      throw new Error('Bloque OpenEXR inválido.');
    seen.add(start);
    // OpenEXR stores a raw chunk if ZIP would increase its size.
    const packed = bytes.subarray(offset + 8, offset + 8 + size);
    let block: DataView;
    if (size === expected) block = new DataView(packed.buffer, packed.byteOffset, size);
    else {
      const delta = unzlibSync(packed, { out: new Uint8Array(expected + 1) });
      if (delta.length !== expected) throw new Error('Bloque ZIP de OpenEXR incompleto.');
      for (let i = 1; i < expected; i++) delta[i] += delta[i - 1] - 128;
      const raw = new Uint8Array(expected);
      for (let i = 0; i < expected; i++) raw[i] = delta[(i >> 1) + (i % 2 ? Math.ceil(expected / 2) : 0)];
      block = new DataView(raw.buffer);
    }
    let cursor = 0;
    for (let y = start; y < start + rows; y++)
      for (const ch of channels) {
        const channel = ['R', 'G', 'B', 'A'].indexOf(ch.name);
        const bpp = ch.pixelType === PIXEL_TYPE_FLOAT ? 4 : 2;
        if (channel !== -1)
          for (let x = 0; x < width; x++) {
            const at = cursor + x * bpp;
            const value = bpp === 4 ? block.getFloat32(at, true) : float16ToFloat32(block.getUint16(at, true));
            if (!Number.isFinite(value)) throw new Error('Muestra EXR no finita.');
            linearRgba[(y * width + x) * 4 + channel] = value;
          }
        cursor += width * bpp;
      }
  }

  // Compatibility preview only. The document applies its own HDR display transform.
  const rgba8 = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height * 4; i += 4) {
    for (let c = 0; c < 3; c++) {
      const lin = Math.max(0, linearRgba[i + c]);

      rgba8[i + c] = Math.round(linearToSrgb(Math.min(1, lin)) * 255);
    }
    rgba8[i + 3] = Math.round(Math.max(0, Math.min(1, linearRgba[i + 3])) * 255);
  }

  return { width, height, pixelType, linearRgba, rgba8 };
}
