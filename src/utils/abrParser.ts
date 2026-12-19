/**
 * Pure TypeScript parser for Adobe Photoshop .abr brush files (v1/v2 and v6+ 8BIM samp)
 * and raster/SVG custom brush tip normalization.
 */

export interface AbrParsedBrush {
  name: string;
  width: number;
  height: number;
  spacing: number; // fraction 0.05..0.5
  hardness?: number; // 0..100
  roundness?: number; // 0.1..1.0
  angle?: number; // -180..180 deg
  scatter?: number; // 0..1.5
  alphaMask: Uint8ClampedArray; // length = width * height (0..255)
}

interface AbrDescMeta {
  spacing?: number;
  hardness?: number;
  roundness?: number;
  angle?: number;
  scatter?: number;
}

/**
 * Best-effort scan of an Adobe Descriptor (`8BIM desc`) section for brush spacing/hardness/dynamics.
 */
function scanAbrDescMetadata(view: DataView, start: number, end: number): AbrDescMeta[] {
  const metas: AbrDescMeta[] = [];
  const tags = ['Spcn', 'Hrdn', 'Rndn', 'Angl', 'Scat'] as const;
  let current: AbrDescMeta = {};

  for (let i = start; i + 16 < end; i++) {
    const key = readAscii(view, i, 4);
    if (!tags.includes(key as (typeof tags)[number])) continue;
    const type = readAscii(view, i + 4, 4);
    // Adobe double value ('UntF' + 4-byte unit + 8-byte BE float64, or 'doub' + 8-byte BE float64)
    let val: number | null = null;
    if (type === 'UntF' && i + 20 <= end) {
      val = view.getFloat64(i + 12, false);
    } else if (type === 'doub' && i + 16 <= end) {
      val = view.getFloat64(i + 8, false);
    }
    if (val === null || !Number.isFinite(val)) continue;
    if (key === 'Spcn') {
      if (Object.keys(current).length > 0) {
        metas.push(current);
        current = {};
      }
      current.spacing = Math.max(0.05, Math.min(0.5, val / 100));
    } else if (key === 'Hrdn') {
      current.hardness = Math.max(0, Math.min(100, val));
    } else if (key === 'Rndn') {
      current.roundness = Math.max(0.1, Math.min(1, val / 100));
    } else if (key === 'Angl') {
      current.angle = Math.max(-180, Math.min(180, val));
    } else if (key === 'Scat') {
      current.scatter = Math.max(0, Math.min(1.5, val / 100));
    }
  }
  if (Object.keys(current).length > 0) {
    metas.push(current);
  }
  return metas;
}

/**
 * Decompresses Apple/Adobe PackBits RLE stream into exact `expectedLength` bytes.
 */
export function decodePackBits(
  view: DataView,
  offset: number,
  byteCount: number,
  expectedLength: number
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(expectedLength);
  let src = offset;
  const end = Math.min(view.byteLength, offset + byteCount);
  let dst = 0;

  while (src < end && dst < expectedLength) {
    const header = view.getInt8(src++);
    if (header >= 0) {
      const count = header + 1;
      for (let i = 0; i < count && src < end && dst < expectedLength; i++) {
        out[dst++] = view.getUint8(src++);
      }
    } else if (header !== -128) {
      const count = 1 - header;
      if (src >= end) break;
      const val = view.getUint8(src++);
      for (let i = 0; i < count && dst < expectedLength; i++) {
        out[dst++] = val;
      }
    }
  }

  return out;
}

function readAscii(view: DataView, offset: number, length: number): string {
  let s = '';
  const end = Math.min(view.byteLength, offset + length);
  for (let i = offset; i < end; i++) {
    s += String.fromCharCode(view.getUint8(i));
  }
  return s;
}

function decodeAbrPixelBlock(
  view: DataView,
  dataOffset: number,
  availableBytes: number,
  width: number,
  height: number,
  depth: number,
  compression: number
): Uint8ClampedArray {
  const totalPixels = width * height;
  const bytesPerChannelRow = width * (depth === 16 ? 2 : 1);

  if (compression === 0) {
    const out = new Uint8ClampedArray(totalPixels);
    if (depth === 16) {
      for (let i = 0; i < totalPixels && dataOffset + i * 2 < view.byteLength; i++) {
        out[i] = view.getUint8(dataOffset + i * 2);
      }
    } else {
      for (let i = 0; i < totalPixels && dataOffset + i < view.byteLength; i++) {
        out[i] = view.getUint8(dataOffset + i);
      }
    }
    return out;
  }

  if (compression === 1) {
    // PackBits RLE: first `height` uint16 values are compressed byte lengths per scanline
    const rowCountsSize = height * 2;
    if (dataOffset + rowCountsSize > view.byteLength) {
      return new Uint8ClampedArray(totalPixels);
    }
    const rowCounts: number[] = [];
    for (let y = 0; y < height; y++) {
      rowCounts.push(view.getUint16(dataOffset + y * 2, false));
    }

    const out = new Uint8ClampedArray(totalPixels);
    let cursor = dataOffset + rowCountsSize;
    for (let y = 0; y < height; y++) {
      const rowBytes = rowCounts[y];
      if (cursor + rowBytes > view.byteLength || cursor - dataOffset > availableBytes + rowCountsSize) {
        break;
      }
      const decodedRow = decodePackBits(view, cursor, rowBytes, bytesPerChannelRow);
      cursor += rowBytes;
      if (depth === 16) {
        for (let x = 0; x < width; x++) {
          out[y * width + x] = decodedRow[x * 2];
        }
      } else {
        out.set(decodedRow.subarray(0, width), y * width);
      }
    }
    return out;
  }

  return new Uint8ClampedArray(totalPixels);
}

/**
 * Parses Photoshop .abr binary buffer (v1/v2 or v6+ 8BIM samp section).
 */
export function parseAbrBuffer(buffer: ArrayBuffer, baseName = 'Pincel ABR'): AbrParsedBrush[] {
  if (!buffer || buffer.byteLength < 8) return [];
  const view = new DataView(buffer);
  const version = view.getUint16(0, false);
  const brushes: AbrParsedBrush[] = [];

  if (version === 1 || version === 2) {
    const count = view.getUint16(2, false);
    let offset = 4;

    for (let i = 0; i < count && offset + 6 <= view.byteLength; i++) {
      const brushType = view.getUint16(offset, false);
      const brushSize = view.getUint32(offset + 2, false);
      offset += 6;
      const nextBrush = Math.min(view.byteLength, offset + brushSize);

      if (brushType === 2 && offset + 28 <= nextBrush) {
        // Sampled brush
        let pos = offset;
        pos += 4; // misc
        const spacingRaw = view.getUint16(pos, false);
        pos += 2;

        let name = `${baseName} ${i + 1}`;
        if (version === 2 && pos < nextBrush) {
          const nameLen = view.getUint32(pos, false);
          pos += 4;
          if (nameLen > 0 && pos + nameLen * 2 <= nextBrush) {
            let decoded = '';
            for (let c = 0; c < nameLen; c++) {
              const code = view.getUint16(pos + c * 2, false);
              if (code > 0) decoded += String.fromCharCode(code);
            }
            if (decoded.trim()) name = decoded.trim();
            pos += nameLen * 2;
          }
        }

        if (pos + 19 <= nextBrush) {
          pos += 1; // antialiasing
          const top = view.getInt16(pos, false);
          const left = view.getInt16(pos + 2, false);
          const bottom = view.getInt16(pos + 4, false);
          const right = view.getInt16(pos + 6, false);
          pos += 8;

          // bounds32 (4 * int32)
          const top32 = view.getInt32(pos, false);
          const left32 = view.getInt32(pos + 4, false);
          const bottom32 = view.getInt32(pos + 8, false);
          const right32 = view.getInt32(pos + 12, false);
          pos += 16;

          const width = Math.max(0, right32 - left32 || right - left);
          const height = Math.max(0, bottom32 - top32 || bottom - top);
          const depth = view.getUint16(pos, false);
          const compression = view.getUint8(pos + 2);
          pos += 3;

          if (width > 0 && height > 0 && width <= 4096 && height <= 4096) {
            const alphaMask = decodeAbrPixelBlock(
              view,
              pos,
              nextBrush - pos,
              width,
              height,
              depth,
              compression
            );
            brushes.push({
              name,
              width,
              height,
              spacing: Math.max(0.05, Math.min(0.5, (spacingRaw || 25) / 100)),
              alphaMask,
            });
          }
        }
      }

      offset = nextBrush;
    }
    return brushes;
  }

  // Version 6+ (6..10): 8BIM sections
  if (version >= 6) {
    let offset = 4; // major + minor version
    let idx = 1;
    let descMetas: AbrDescMeta[] = [];

    // First pass: collect optional descriptor metadata (`desc`) so sample brushes can attach it
    let scanOff = 4;
    while (scanOff + 12 <= view.byteLength) {
      const sig = readAscii(view, scanOff, 4);
      if (sig !== '8BIM') break;
      const tag = readAscii(view, scanOff + 4, 4);
      const sectionSize = view.getUint32(scanOff + 8, false);
      const secStart = scanOff + 12;
      const secEnd = Math.min(view.byteLength, secStart + sectionSize);
      if (tag === 'desc') {
        descMetas = scanAbrDescMetadata(view, secStart, secEnd);
      }
      scanOff = secEnd;
      if (scanOff < view.byteLength && readAscii(view, scanOff, 4) !== '8BIM') {
        const mod = scanOff % 4;
        if (mod !== 0) scanOff += 4 - mod;
      }
    }

    while (offset + 12 <= view.byteLength) {
      const sig = readAscii(view, offset, 4);
      if (sig !== '8BIM') break;
      const tag = readAscii(view, offset + 4, 4);
      const sectionSize = view.getUint32(offset + 8, false);
      offset += 12;
      const sectionEnd = Math.min(view.byteLength, offset + sectionSize);

      if (tag === 'samp') {
        let pos = offset;
        while (pos + 4 <= sectionEnd) {
          const sampleSize = view.getUint32(pos, false);
          pos += 4;
          if (sampleSize === 0) break;
          const sampleEnd = Math.min(sectionEnd, pos + sampleSize);
          // Padded to 4-byte boundary in ABR v6+
          const paddedEnd = Math.min(sectionEnd, pos + Math.ceil(sampleSize / 4) * 4);

          try {
            let p = pos;
            // Brush key string (pascal/32-bit length or fixed tag) - in v6.1+ key is 37 bytes pascal string or variable
            // Locate bounds + depth + compression by checking sub-version (pos + 0 vs minor version)
            const minor = view.getUint16(2, false);
            if (minor === 1) {
              // v6.1: 47 bytes header before bounds (top, left, bottom, right)
              p += 47;
            } else {
              // v6.2+: 37-byte key + variable tag block or 264-byte header
              // Check Pascal string length at p:
              const keyLen = view.getUint8(p);
              if (keyLen > 0 && keyLen <= 64 && p + 1 + keyLen + 30 < sampleEnd) {
                // Standard v6.2 header skips 301 bytes or key + unknown
                p += 301;
              } else {
                p += 264;
              }
            }

            if (p + 19 <= sampleEnd) {
              const top = view.getInt32(p, false);
              const left = view.getInt32(p + 4, false);
              const bottom = view.getInt32(p + 8, false);
              const right = view.getInt32(p + 12, false);
              const depth = view.getUint16(p + 16, false);
              const compression = view.getUint8(p + 18);
              p += 19;

              const width = right - left;
              const height = bottom - top;
              if (
                width > 0 &&
                height > 0 &&
                width <= 4096 &&
                height <= 4096 &&
                (depth === 8 || depth === 16) &&
                (compression === 0 || compression === 1)
              ) {
                const alphaMask = decodeAbrPixelBlock(
                  view,
                  p,
                  sampleEnd - p,
                  width,
                  height,
                  depth,
                  compression
                );
                const meta = descMetas[idx - 1];
                brushes.push({
                  name: `${baseName} #${idx++}`,
                  width,
                  height,
                  spacing: meta?.spacing ?? 0.1,
                  ...(meta?.hardness !== undefined ? { hardness: meta.hardness } : {}),
                  ...(meta?.roundness !== undefined ? { roundness: meta.roundness } : {}),
                  ...(meta?.angle !== undefined ? { angle: meta.angle } : {}),
                  ...(meta?.scatter !== undefined ? { scatter: meta.scatter } : {}),
                  alphaMask,
                });
              }
            }
          } catch {
            // Skip malformed sample safely
          }

          pos = paddedEnd;
        }
      }

      offset = sectionEnd;
      // Align 8BIM sections to 4 bytes if needed
      if (offset < view.byteLength && readAscii(view, offset, 4) !== '8BIM') {
        const mod = offset % 4;
        if (mod !== 0) offset += 4 - mod;
      }
    }
  }

  return brushes;
}

/**
 * Converts a parsed ABR brush sample into a square normalized PNG tip dataUrl (white + alpha).
 */
export function abrSampleToTipDataUrl(sample: AbrParsedBrush, maxDim = 192): string {
  const { width, height, alphaMask } = sample;
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = width;
  srcCanvas.height = height;
  const sCtx = srcCanvas.getContext('2d');
  if (!sCtx) return '';

  const imgData = sCtx.createImageData(width, height);
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    imgData.data[o] = 255;
    imgData.data[o + 1] = 255;
    imgData.data[o + 2] = 255;
    imgData.data[o + 3] = alphaMask[i];
  }
  sCtx.putImageData(imgData, 0, 0);

  const side = Math.min(maxDim, Math.max(width, height));
  const outCanvas = document.createElement('canvas');
  outCanvas.width = side;
  outCanvas.height = side;
  const oCtx = outCanvas.getContext('2d');
  if (!oCtx) return '';

  const scale = Math.min(side / width, side / height);
  const dw = width * scale;
  const dh = height * scale;
  oCtx.drawImage(srcCanvas, (side - dw) / 2, (side - dh) / 2, dw, dh);
  return outCanvas.toDataURL('image/png');
}

/**
 * Normalizes any uploaded image/SVG file into a square grayscale-alpha brush tip PNG data URL.
 * - If the image has transparent pixels, uses its alpha channel.
 * - If the image is fully opaque (e.g. black ink on white paper), uses inverted luminance as alpha!
 */
export async function imageFileToBrushTipDataUrl(file: File, maxDim = 192): Promise<string> {
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de pincel'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Formato de imagen no compatible para pincel'));
    el.src = dataUrl;
  });

  const iw = Math.max(1, img.naturalWidth || img.width || 128);
  const ih = Math.max(1, img.naturalHeight || img.height || 128);
  const side = Math.min(maxDim, Math.max(iw, ih, 64));

  const canvas = document.createElement('canvas');
  canvas.width = side;
  canvas.height = side;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  const scale = Math.min(side / iw, side / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.clearRect(0, 0, side, side);
  ctx.drawImage(img, (side - dw) / 2, (side - dh) / 2, dw, dh);

  const imgData = ctx.getImageData(0, 0, side, side);
  const d = imgData.data;

  // Detect whether image has meaningful transparency
  let hasTransparency = false;
  for (let i = 3; i < d.length; i += 4) {
    if (d[i] < 245) {
      hasTransparency = true;
      break;
    }
  }

  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3];
    let maskAlpha = a;
    if (!hasTransparency) {
      // Opaque artwork: darker pixels = higher brush opacity (Photoshop Define Brush Preset behavior)
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      maskAlpha = Math.max(0, Math.min(255, Math.round((255 - lum) * (a / 255))));
    }
    d[i] = 255;
    d[i + 1] = 255;
    d[i + 2] = 255;
    d[i + 3] = maskAlpha;
  }

  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL('image/png');
}
