/**
 * Baseline Camera RAW / DNG Decoder (lazy-loaded on demand).
 * - Detects TIFF-based DNG/RAW containers (CR2/NEF/ARW/DNG share II/MM TIFF headers).
 * - Extracts embedded JPEG previews when available, or decodes uncompressed RGGB Bayer buffers
 *   with simple bilinear demosaicing, white-balance gains, and sRGB gamma.
 */

import { linearToSrgb } from '../../engine/webgl/precisionPipeline';
import { decodeTiff, isTiffBuffer } from './tiffCodec';

export interface RawDecodeResult {
  width: number;
  height: number;
  source: 'embedded-jpeg' | 'bayer-demosaic' | 'tiff-raster';
  rgba8?: Uint8ClampedArray;
  embeddedJpegBytes?: Uint8Array;
}

const RAW_EXT_RE = /\.(dng|raw|cr2|nef|arw|orf|rw2)$/i;

export function isRawFilename(name: string): boolean {
  return RAW_EXT_RE.test((name || '').trim());
}

/**
 * Scans a TIFF/DNG buffer for an embedded full-size JPEG preview (FF D8 FF ... FF D9).
 */
export function extractEmbeddedJpegPreview(bytes: Uint8Array): Uint8Array | null {
  let bestStart = -1;
  let bestEnd = -1;
  let bestLen = 0;

  for (let i = 0; i < bytes.byteLength - 4; i++) {
    if (bytes[i] === 0xff && bytes[i + 1] === 0xd8 && bytes[i + 2] === 0xff) {
      let end = -1;
      for (let j = i + 4; j < bytes.byteLength - 1; j++) {
        if (bytes[j] === 0xff && bytes[j + 1] === 0xd9) {
          end = j + 2;
          break;
        }
      }
      if (end > i) {
        const len = end - i;
        if (len > bestLen && len >= 1024) {
          bestLen = len;
          bestStart = i;
          bestEnd = end;
        }
      }
    }
  }
  return bestLen > 0 ? bytes.slice(bestStart, bestEnd) : null;
}

/**
 * Bilinear demosaic for an RGGB Bayer mosaic (8-bit or 16-bit normalized to 0..maxValue).
 */
export function demosaicRggbBayer(
  bayer: Uint16Array | Uint8Array,
  width: number,
  height: number,
  maxValue = 65535,
  wbGains: [number, number, number] = [1, 1, 1]
): Uint8ClampedArray {
  const w = Math.max(2, Math.floor(width));
  const h = Math.max(2, Math.floor(height));
  const invMax = maxValue > 0 ? 1 / maxValue : 1 / 65535;
  const at = (x: number, y: number): number => {
    const cx = Math.max(0, Math.min(w - 1, x));
    const cy = Math.max(0, Math.min(h - 1, y));
    return bayer[cy * w + cx];
  };

  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const evenY = (y & 1) === 0;
    for (let x = 0; x < w; x++) {
      const evenX = (x & 1) === 0;
      let r = 0;
      let g = 0;
      let b = 0;

      if (evenY && evenX) {
        // R site
        r = at(x, y);
        g = (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) * 0.25;
        b = (at(x - 1, y - 1) + at(x + 1, y - 1) + at(x - 1, y + 1) + at(x + 1, y + 1)) * 0.25;
      } else if (evenY && !evenX) {
        // G on R row
        r = (at(x - 1, y) + at(x + 1, y)) * 0.5;
        g = at(x, y);
        b = (at(x, y - 1) + at(x, y + 1)) * 0.5;
      } else if (!evenY && evenX) {
        // G on B row
        r = (at(x, y - 1) + at(x, y + 1)) * 0.5;
        g = at(x, y);
        b = (at(x - 1, y) + at(x + 1, y)) * 0.5;
      } else {
        // B site
        r = (at(x - 1, y - 1) + at(x + 1, y - 1) + at(x - 1, y + 1) + at(x + 1, y + 1)) * 0.25;
        g = (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) * 0.25;
        b = at(x, y);
      }

      const dst = (y * w + x) * 4;
      out[dst] = Math.round(linearToSrgb(Math.min(1, r * invMax * wbGains[0])) * 255);
      out[dst + 1] = Math.round(linearToSrgb(Math.min(1, g * invMax * wbGains[1])) * 255);
      out[dst + 2] = Math.round(linearToSrgb(Math.min(1, b * invMax * wbGains[2])) * 255);
      out[dst + 3] = 255;
    }
  }
  return out;
}

/**
 * Decodes baseline TIFF-based DNG/RAW files by attempting direct TIFF raster decode first,
 * then falling back to embedded JPEG preview extraction.
 */
export function decodeRawBaseline(input: ArrayBuffer | Uint8Array): RawDecodeResult {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (isTiffBuffer(bytes)) {
    try {
      const tiff = decodeTiff(bytes);
      return {
        width: tiff.width,
        height: tiff.height,
        source: 'tiff-raster',
        rgba8: tiff.rgba8,
      };
    } catch {
      // Fall through to embedded JPEG preview extraction
    }
  }

  const preview = extractEmbeddedJpegPreview(bytes);
  if (preview) {
    return {
      width: 0,
      height: 0,
      source: 'embedded-jpeg',
      embeddedJpegBytes: preview,
    };
  }

  throw new Error(
    'Formato RAW no decodificable sin vista previa JPEG embebida o raster sin comprimir.'
  );
}
