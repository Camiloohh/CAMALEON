import { sanitizeSvgDataUrl, sanitizeSvgMarkup } from '../svgSecurity';
import { inspectCtilHeader, isCtilMagic } from '../camiTilesFormat';
import { ProjectImportLimits } from '../projectLimits';

export function looksLikeDisguisedMarkup(bytes: Uint8Array): boolean {
  const sampleLen = Math.min(bytes.length, 256);
  let head = '';
  for (let i = 0; i < sampleLen; i++) {
    head += String.fromCharCode(bytes[i]);
  }
  const trimmed = head.trimStart().toLowerCase();
  return (
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<script') ||
    trimmed.startsWith('<svg') ||
    trimmed.startsWith('<?xml')
  );
}

export function parseBase64DataUrl(
  dataUrl: string
): { mime: string; ext: string; base64: string } | null {
  const match = /^data:([^;,]+)(?:;[^;,]+)*;base64,(.+)$/i.exec(dataUrl.trim());
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const base64 = match[2];
  let ext = 'bin';
  if (mime === 'image/png') ext = 'png';
  else if (mime === 'image/jpeg' || mime === 'image/jpg') ext = 'jpg';
  else if (mime === 'image/webp') ext = 'webp';
  else if (mime === 'image/svg+xml') ext = 'svg';
  else if (mime === 'font/ttf' || mime === 'application/x-font-ttf' || mime === 'application/x-font-truetype') ext = 'ttf';
  else if (mime === 'font/otf' || mime === 'application/x-font-opentype' || mime === 'application/x-font-otf') ext = 'otf';
  else if (mime === 'font/woff' || mime === 'application/font-woff' || mime === 'application/x-font-woff') ext = 'woff';
  else if (mime === 'font/woff2' || mime === 'application/font-woff2' || mime === 'application/x-font-woff2') ext = 'woff2';
  else if (mime === 'application/vnd.ms-fontobject') ext = 'eot';
  return { mime, ext, base64 };
}

export function serializeSvgDataUrlForZip(
  svgDataUrl: string
): { svgText?: string; inline?: string } {
  const safeUrl = sanitizeSvgDataUrl(svgDataUrl);
  const utf8Prefix = 'data:image/svg+xml;utf8,';
  if (safeUrl.startsWith(utf8Prefix)) {
    return { svgText: decodeURIComponent(safeUrl.slice(utf8Prefix.length)) };
  }
  return { inline: safeUrl };
}

export function rebuildSvgDataUrlFromText(svgText: string): string {
  return sanitizeSvgMarkup(svgText).sanitizedDataUrl;
}

export function isSafeThumbnailDataUrl(url: unknown): url is string {
  if (typeof url !== 'string' || url.length === 0 || url.length > 32768) return false;
  return /^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/=]+$/i.test(url.trim());
}

export const textEncoder = new TextEncoder();

export function base64ToBytes(base64: string): Uint8Array {
  const clean = base64.replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const bin = atob(clean);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  const g = globalThis as unknown as {
    Buffer?: { from: (s: string, enc: string) => Uint8Array };
  };
  if (g.Buffer) {
    return new Uint8Array(g.Buffer.from(clean, 'base64'));
  }
  throw new Error('Decodificador Base64 no disponible.');
}

export async function blobOrBytesToUint8Array(data: Blob | Uint8Array): Promise<Uint8Array> {
  if (data instanceof Uint8Array) return data;
  const ab = await data.arrayBuffer();
  return new Uint8Array(ab);
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    const chunkSize = 0x8000;
    const chunks: string[] = [];
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const sub = bytes.subarray(i, i + chunkSize);
      chunks.push(String.fromCharCode(...sub));
    }
    return btoa(chunks.join(''));
  }
  const g = globalThis as unknown as { Buffer?: { from: (b: Uint8Array) => { toString: (enc: string) => string } } };
  if (g.Buffer) {
    return g.Buffer.from(bytes).toString('base64');
  }
  throw new Error('Codificador Base64 no disponible.');
}

function readUInt32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function readUInt16BE(bytes: Uint8Array, offset: number): number {
  return (bytes[offset] << 8) | bytes[offset + 1];
}

function readUInt16LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUInt24LE(bytes: Uint8Array, offset: number): number {
  return bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16);
}

/**
 * Inspects PNG/JPEG/WebP binary signatures and header dimensions without
 * allocating full decoded pixel buffers, preventing decompression image bombs.
 */
export function inspectEncodedRasterHeader(
  bytes: Uint8Array,
  limits: ProjectImportLimits,
  label: string
): { mime: string; width: number; height: number } {
  // 1. PNG
  if (
    bytes.length >= 24 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    const width = readUInt32BE(bytes, 16);
    const height = readUInt32BE(bytes, 20);
    assertValidImageDimensions(width, height, limits, label);
    return { mime: 'image/png', width, height };
  }

  // 2. JPEG
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    let offset = 2;
    while (offset + 4 <= bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset++;
        continue;
      }
      while (offset < bytes.length && bytes[offset] === 0xff) offset++;
      if (offset >= bytes.length) break;
      const marker = bytes[offset++];
      if (marker === 0xd8 || marker === 0xd9 || marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) {
        continue;
      }
      if (offset + 2 > bytes.length) break;
      const segLen = readUInt16BE(bytes, offset);
      if (segLen < 2 || offset + segLen > bytes.length) break;
      // SOF markers containing frame height/width
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        if (segLen >= 7) {
          const height = readUInt16BE(bytes, offset + 3);
          const width = readUInt16BE(bytes, offset + 5);
          assertValidImageDimensions(width, height, limits, label);
          return { mime: 'image/jpeg', width, height };
        }
      }
      offset += segLen;
    }
    throw new Error(`Encabezado JPEG inválido o incompleto en "${label}".`);
  }

  // 3. WebP (RIFF....WEBP)
  if (
    bytes.length >= 30 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    const chunkTag = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    let width = 0;
    let height = 0;
    if (chunkTag === 'VP8X' && bytes.length >= 30) {
      width = readUInt24LE(bytes, 24) + 1;
      height = readUInt24LE(bytes, 27) + 1;
    } else if (chunkTag === 'VP8L' && bytes.length >= 25 && bytes[20] === 0x2f) {
      const b0 = bytes[21];
      const b1 = bytes[22];
      const b2 = bytes[23];
      const b3 = bytes[24];
      width = 1 + (((b1 & 0x3f) << 8) | b0);
      height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
    } else if (chunkTag === 'VP8 ' && bytes.length >= 30) {
      width = readUInt16LE(bytes, 26) & 0x3fff;
      height = readUInt16LE(bytes, 28) & 0x3fff;
    }
    if (width > 0 && height > 0) {
      assertValidImageDimensions(width, height, limits, label);
      return { mime: 'image/webp', width, height };
    }
  }

  throw new Error(`El recurso "${label}" no corresponde a una imagen PNG, JPEG o WebP válida.`);
}

export function assertValidImageDimensions(
  width: number,
  height: number,
  limits: ProjectImportLimits,
  label: string
) {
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
    throw new Error(
      `La superficie de "${label}" excede el presupuesto máximo de píxeles permitido.`
    );
  }
}

export function inspectSurfaceOrRasterHeader(
  bytes: Uint8Array,
  limits: ProjectImportLimits,
  label: string
): { mime: string; width: number; height: number; isCtil: boolean } {
  if (isCtilMagic(bytes)) {
    const ctil = inspectCtilHeader(bytes, limits, label);
    return {
      mime: 'application/x-camaleon-tiles',
      width: ctil.width,
      height: ctil.height,
      isCtil: true,
    };
  }
  const raster = inspectEncodedRasterHeader(bytes, limits, label);
  return { ...raster, isCtil: false };
}

export function classifyBinaryAssetFormat(bytes: Uint8Array): { ext: string; mime: string } {
  if (isCtilMagic(bytes)) {
    return { ext: 'tiles', mime: 'application/x-camaleon-tiles' };
  }
  if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }
  return { ext: 'png', mime: 'image/png' };
}
