/**
 * Image Color Management & Profile Inspection Utilities:
 * - Parses embedded ICC profiles, PNG chunks (iCCP, sRGB, cICP, gAMA, cHRM),
 *   JPEG segments (SOF, APP2 ICC_PROFILE, APP14 Adobe), and WebP ICCP chunks.
 * - Provides perceptual OKLab/Oklch gamut mapping from Display P3 -> sRGB so
 *   wide-gamut images preserve hues and tonal gradients instead of hard-clipping.
 * - Provides safe Canvas 2D color-space context helpers.
 */

export type WorkingColorSpace = 'srgb' | 'display-p3';

export type DetectedImageColorSpace =
  | 'srgb'
  | 'display-p3'
  | 'adobe-rgb'
  | 'prophoto-rgb'
  | 'rec2020'
  | 'hdr-cicp'
  | 'cmyk'
  | 'grayscale'
  | 'untagged';

export interface IccProfileSummary {
  profileColorSpace: string; // 'RGB ' | 'CMYK' | 'GRAY' | 'Lab ' | ...
  pcs: string;
  renderingIntent: number;
  description: string | null;
  redPrimaryXyz?: [number, number, number];
  detectedSpace: DetectedImageColorSpace;
}

export interface EncodedImageColorMetadata {
  cameraExif?: import('./cameraExif').CameraExif;
  format: 'png' | 'jpeg' | 'webp' | 'unknown';
  bitDepth: number | null;
  numComponents: number | null;
  isCmyk: boolean;
  adobeColorTransform: number | null; // 0=CMYK/RGB, 1=YCbCr, 2=YCCK
  hasEmbeddedIcc: boolean;
  embeddedIccBytes?: Uint8Array | null;
  profileName: string | null;
  detectedSpace: DetectedImageColorSpace;
  isWideGamut: boolean;
  hasLegacyGamma: boolean;
  gammaValue: number | null;
  cicp: {
    colorPrimaries: number;
    transferCharacteristics: number;
    matrixCoefficients: number;
    videoFullRange: boolean;
  } | null;
}

function readU16BE(bytes: Uint8Array, off: number): number {
  return ((bytes[off] << 8) | bytes[off + 1]) >>> 0;
}

function readU32BE(bytes: Uint8Array, off: number): number {
  return (
    ((bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3]) >>> 0
  );
}

function readS15Fixed16BE(bytes: Uint8Array, off: number): number {
  const raw =
    (bytes[off] << 24) | (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3];
  return raw / 65536;
}

function readAscii(bytes: Uint8Array, off: number, len: number): string {
  let out = '';
  const end = Math.min(bytes.length, off + len);
  for (let i = off; i < end; i++) {
    const ch = bytes[i];
    if (ch === 0) continue;
    out += String.fromCharCode(ch);
  }
  return out;
}

function decodeUtf16BE(bytes: Uint8Array, off: number, len: number): string {
  let out = '';
  const end = Math.min(bytes.length, off + len);
  for (let i = off; i + 1 < end; i += 2) {
    const code = (bytes[i] << 8) | bytes[i + 1];
    if (code === 0) break;
    out += String.fromCharCode(code);
  }
  return out;
}

function classifyProfileByNameAndPrimary(
  profileName: string | null,
  profileColorSpace: string,
  redXyz?: [number, number, number]
): DetectedImageColorSpace {
  const cs = profileColorSpace.trim().toUpperCase();
  if (cs === 'CMYK') return 'cmyk';
  if (cs === 'GRAY') return 'grayscale';

  const name = (profileName || '').toLowerCase();
  if (name.includes('display p3') || name.includes('display-p3') || name.includes('dci-p3') || name.includes('apple wide')) {
    return 'display-p3';
  }
  if (name.includes('adobe rgb') || name.includes('adobergb') || name.includes('oprgb')) {
    return 'adobe-rgb';
  }
  if (name.includes('prophoto') || name.includes('romm')) {
    return 'prophoto-rgb';
  }
  if (name.includes('2020') || name.includes('2100') || name.includes('bt2020')) {
    return 'rec2020';
  }
  if (name.includes('srgb') || name.includes('iec61966')) {
    return 'srgb';
  }

  // Fallback to D50-adapted rXYZ primary coordinates when tag name is generic ("ICC Profile")
  if (redXyz) {
    const [rx, ry] = redXyz;
    // Display P3 D50 rXYZ ≈ (0.5151, 0.2412, -0.0011)
    if (Math.abs(rx - 0.5151) < 0.025 && Math.abs(ry - 0.2412) < 0.025) {
      return 'display-p3';
    }
    // Adobe RGB (1998) D50 rXYZ ≈ (0.6097, 0.3111, 0.0195)
    if (Math.abs(rx - 0.6097) < 0.025 && Math.abs(ry - 0.3111) < 0.025) {
      return 'adobe-rgb';
    }
    // ProPhoto / ROMM RGB D50 rXYZ ≈ (0.7977, 0.2880, 0.0000)
    if (Math.abs(rx - 0.7977) < 0.03 && Math.abs(ry - 0.288) < 0.03) {
      return 'prophoto-rgb';
    }
    // Rec.2020 D50 rXYZ ≈ (0.6735, 0.2790, -0.0019)
    if (Math.abs(rx - 0.6735) < 0.025 && Math.abs(ry - 0.279) < 0.025) {
      return 'rec2020';
    }
    // sRGB D50 rXYZ ≈ (0.4361, 0.2225, 0.0139)
    if (Math.abs(rx - 0.4361) < 0.025 && Math.abs(ry - 0.2225) < 0.025) {
      return 'srgb';
    }
  }

  return cs === 'RGB' ? 'srgb' : 'untagged';
}

export function inspectIccProfile(iccBytes: Uint8Array): IccProfileSummary | null {
  if (!iccBytes || iccBytes.length < 132) return null;
  const profileColorSpace = readAscii(iccBytes, 16, 4);
  const pcs = readAscii(iccBytes, 20, 4);
  const renderingIntent = readU32BE(iccBytes, 64);
  const tagCount = readU32BE(iccBytes, 128);
  const safeTagCount = Math.min(tagCount, 128);

  let description: string | null = null;
  let redPrimaryXyz: [number, number, number] | undefined;

  for (let i = 0; i < safeTagCount; i++) {
    const entryOff = 132 + i * 12;
    if (entryOff + 12 > iccBytes.length) break;
    const sig = readAscii(iccBytes, entryOff, 4);
    const dataOff = readU32BE(iccBytes, entryOff + 4);
    const dataSize = readU32BE(iccBytes, entryOff + 8);
    if (dataOff + dataSize > iccBytes.length || dataSize < 8) continue;

    if (sig === 'desc' && !description) {
      const tagType = readAscii(iccBytes, dataOff, 4);
      if (tagType === 'desc' && dataSize >= 16) {
        const strLen = readU32BE(iccBytes, dataOff + 8);
        const safeLen = Math.min(strLen, dataSize - 12);
        description = readAscii(iccBytes, dataOff + 12, safeLen).trim() || null;
      } else if (tagType === 'mluc' && dataSize >= 28) {
        const recCount = readU32BE(iccBytes, dataOff + 8);
        if (recCount > 0) {
          const recLen = readU32BE(iccBytes, dataOff + 20);
          const recOff = readU32BE(iccBytes, dataOff + 24);
          if (dataOff + recOff + recLen <= iccBytes.length) {
            description = decodeUtf16BE(iccBytes, dataOff + recOff, recLen).trim() || null;
          }
        }
      }
    } else if (sig === 'rXYZ' && dataSize >= 20) {
      const tagType = readAscii(iccBytes, dataOff, 4);
      if (tagType === 'XYZ ') {
        redPrimaryXyz = [
          readS15Fixed16BE(iccBytes, dataOff + 8),
          readS15Fixed16BE(iccBytes, dataOff + 12),
          readS15Fixed16BE(iccBytes, dataOff + 16),
        ];
      }
    }
  }

  return {
    profileColorSpace,
    pcs,
    renderingIntent,
    description,
    redPrimaryXyz,
    detectedSpace: classifyProfileByNameAndPrimary(description, profileColorSpace, redPrimaryXyz),
  };
}

function isWideGamutSpace(space: DetectedImageColorSpace): boolean {
  return (
    space === 'display-p3' ||
    space === 'adobe-rgb' ||
    space === 'prophoto-rgb' ||
    space === 'rec2020' ||
    space === 'hdr-cicp'
  );
}

function classifyCicpSpace(colorPrimaries: number, transferCharacteristics: number): DetectedImageColorSpace {
  // ITU-T H.273 / CICP
  if (colorPrimaries === 12 || colorPrimaries === 11) return 'display-p3';
  if (colorPrimaries === 9) {
    return transferCharacteristics === 16 || transferCharacteristics === 18 ? 'hdr-cicp' : 'rec2020';
  }
  if (transferCharacteristics === 16 || transferCharacteristics === 18) return 'hdr-cicp';
  if (colorPrimaries === 1) return 'srgb';
  return 'untagged';
}

export function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  if (!dataUrl || typeof dataUrl !== 'string') return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const header = dataUrl.slice(0, commaIdx);
  const payload = dataUrl.slice(commaIdx + 1);
  if (header.includes(';base64')) {
    try {
      const bin = atob(payload);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) {
        out[i] = bin.charCodeAt(i);
      }
      return out;
    } catch {
      return null;
    }
  }
  return null;
}

export function inspectEncodedImageColorMetadata(
  bytes: Uint8Array,
  inflateZlib?: (zlibBytes: Uint8Array) => Uint8Array | null
): EncodedImageColorMetadata {
  const base: EncodedImageColorMetadata = {
    format: 'unknown',
    bitDepth: null,
    numComponents: null,
    isCmyk: false,
    adobeColorTransform: null,
    hasEmbeddedIcc: false,
    embeddedIccBytes: null,
    profileName: null,
    detectedSpace: 'untagged',
    isWideGamut: false,
    hasLegacyGamma: false,
    gammaValue: null,
    cicp: null,
  };

  if (!bytes || bytes.length < 12) return base;

  // 1. PNG (89 50 4E 47 0D 0A 1A 0A)
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    base.format = 'png';
    let pos = 8;
    let hasSrgbChunk = false;
    let colorType = 6;
    while (pos + 12 <= bytes.length) {
      const len = readU32BE(bytes, pos);
      const type = readAscii(bytes, pos + 4, 4);
      const dataStart = pos + 8;
      const dataEnd = dataStart + len;
      if (dataEnd + 4 > bytes.length) break;

      if (type === 'IHDR' && len >= 13) {
        base.bitDepth = bytes[dataStart + 8];
        colorType = bytes[dataStart + 9];
        base.numComponents =
          colorType === 0 ? 1 : colorType === 2 ? 3 : colorType === 3 ? 1 : colorType === 4 ? 2 : 4;
      } else if (type === 'sRGB') {
        hasSrgbChunk = true;
        base.profileName = base.profileName || 'sRGB';
        base.detectedSpace = 'srgb';
      } else if (type === 'cICP' && len >= 4) {
        const cicp = {
          colorPrimaries: bytes[dataStart],
          transferCharacteristics: bytes[dataStart + 1],
          matrixCoefficients: bytes[dataStart + 2],
          videoFullRange: bytes[dataStart + 3] === 1,
        };
        base.cicp = cicp;
        const cicpSpace = classifyCicpSpace(cicp.colorPrimaries, cicp.transferCharacteristics);
        if (cicpSpace !== 'untagged') {
          base.detectedSpace = cicpSpace;
        }
      } else if (type === 'iCCP' && len >= 3) {
        base.hasEmbeddedIcc = true;
        let nulIdx = dataStart;
        while (nulIdx < dataEnd && bytes[nulIdx] !== 0) nulIdx++;
        const chunkProfileName = readAscii(bytes, dataStart, nulIdx - dataStart).trim();
        if (chunkProfileName) base.profileName = chunkProfileName;
        const compMethod = nulIdx + 1 < dataEnd ? bytes[nulIdx + 1] : 255;
        let iccSummary: IccProfileSummary | null = null;
        if (compMethod === 0 && inflateZlib && nulIdx + 2 < dataEnd) {
          const iccRaw = inflateZlib(bytes.subarray(nulIdx + 2, dataEnd));
          if (iccRaw) {
            base.embeddedIccBytes = iccRaw;
            iccSummary = inspectIccProfile(iccRaw);
          }
        }
        if (iccSummary) {
          if (iccSummary.description) base.profileName = iccSummary.description;
          base.detectedSpace = iccSummary.detectedSpace;
        } else {
          base.detectedSpace = classifyProfileByNameAndPrimary(chunkProfileName || null, 'RGB ');
        }
      } else if (type === 'gAMA' && len >= 4) {
        const gRaw = readU32BE(bytes, dataStart);
        if (gRaw > 0) {
          base.hasLegacyGamma = true;
          base.gammaValue = Math.round((100000 / gRaw) * 1000) / 1000;
        }
      } else if (type === 'IEND') {
        break;
      }
      pos = dataEnd + 4;
    }

    if (!base.hasEmbeddedIcc && !base.cicp && !hasSrgbChunk && (colorType === 0 || colorType === 4)) {
      base.detectedSpace = 'grayscale';
    }
    base.isWideGamut = isWideGamutSpace(base.detectedSpace);
    return base;
  }

  // 2. JPEG (FF D8)
  if (bytes[0] === 0xff && bytes[1] === 0xd8) {
    base.format = 'jpeg';
    let pos = 2;
    const iccChunks = new Map<number, Uint8Array>();
    let totalIccChunks = 0;

    while (pos + 4 <= bytes.length) {
      if (bytes[pos] !== 0xff) {
        pos++;
        continue;
      }
      while (pos < bytes.length && bytes[pos] === 0xff) pos++;
      if (pos >= bytes.length) break;
      const marker = bytes[pos++];
      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
      if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      if (pos + 2 > bytes.length) break;
      const segLen = readU16BE(bytes, pos);
      if (segLen < 2 || pos + segLen > bytes.length) break;
      const dataStart = pos + 2;
      const dataLen = segLen - 2;

      if ((marker === 0xc0 || marker === 0xc1 || marker === 0xc2) && dataLen >= 6) {
        base.bitDepth = bytes[dataStart];
        base.numComponents = bytes[dataStart + 5];
        if (base.numComponents === 4) {
          base.isCmyk = true;
          if (!base.hasEmbeddedIcc) base.detectedSpace = 'cmyk';
        } else if (base.numComponents === 1 && !base.hasEmbeddedIcc) {
          base.detectedSpace = 'grayscale';
        }
      } else if (marker === 0xe2 && dataLen >= 14) {
        const sig = readAscii(bytes, dataStart, 11);
        if (sig === 'ICC_PROFILE' && bytes[dataStart + 11] === 0) {
          const seq = bytes[dataStart + 12];
          const count = bytes[dataStart + 13];
          if (seq >= 1 && count >= seq) {
            totalIccChunks = Math.max(totalIccChunks, count);
            iccChunks.set(seq, bytes.subarray(dataStart + 14, dataStart + dataLen));
          }
        }
      } else if (marker === 0xee && dataLen >= 12) {
        const adobeSig = readAscii(bytes, dataStart, 5);
        if (adobeSig === 'Adobe') {
          base.adobeColorTransform = bytes[dataStart + 11];
        }
      }
      pos += segLen;
    }

    if (iccChunks.size > 0 && totalIccChunks > 0) {
      let totalLen = 0;
      const ordered: Uint8Array[] = [];
      let complete = true;
      for (let i = 1; i <= totalIccChunks; i++) {
        const chunk = iccChunks.get(i);
        if (!chunk) {
          complete = false;
          break;
        }
        ordered.push(chunk);
        totalLen += chunk.length;
      }
      if (complete && totalLen >= 132) {
        const combined = new Uint8Array(totalLen);
        let offset = 0;
        for (const ch of ordered) {
          combined.set(ch, offset);
          offset += ch.length;
        }
        base.hasEmbeddedIcc = true;
        base.embeddedIccBytes = combined;
        const summary = inspectIccProfile(combined);
        if (summary) {
          base.profileName = summary.description;
          base.detectedSpace = summary.detectedSpace;
          if (summary.detectedSpace === 'cmyk') base.isCmyk = true;
        }
      }
    }

    base.isWideGamut = isWideGamutSpace(base.detectedSpace);
    return base;
  }

  // 3. WebP (RIFF .... WEBP)
  if (
    readAscii(bytes, 0, 4) === 'RIFF' &&
    readAscii(bytes, 8, 4) === 'WEBP'
  ) {
    base.format = 'webp';
    let pos = 12;
    while (pos + 8 <= bytes.length) {
      const chunkId = readAscii(bytes, pos, 4);
      const chunkSize =
        (bytes[pos + 4] |
          (bytes[pos + 5] << 8) |
          (bytes[pos + 6] << 16) |
          (bytes[pos + 7] << 24)) >>>
        0;
      const dataStart = pos + 8;
      if (dataStart + chunkSize > bytes.length) break;
      if (chunkId === 'ICCP') {
        base.hasEmbeddedIcc = true;
        const iccSlice = bytes.subarray(dataStart, dataStart + chunkSize);
        base.embeddedIccBytes = new Uint8Array(iccSlice);
        const summary = inspectIccProfile(iccSlice);
        if (summary) {
          base.profileName = summary.description;
          base.detectedSpace = summary.detectedSpace;
        }
        break;
      }
      pos = dataStart + chunkSize + (chunkSize & 1);
    }
    base.isWideGamut = isWideGamutSpace(base.detectedSpace);
    return base;
  }

  return base;
}

async function inflateZlibBrowser(zlibBytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') return null;
  try {
    const copy = new Uint8Array(zlibBytes);
    const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('deflate'));
    const ab = await new Response(stream).arrayBuffer();
    return new Uint8Array(ab);
  } catch {
    return null;
  }
}

function extractPngIccpZlibBytes(bytes: Uint8Array): Uint8Array | null {
  if (bytes.length < 8) return null;
  let pos = 8;
  while (pos + 12 <= bytes.length) {
    const len = readU32BE(bytes, pos);
    const type = readAscii(bytes, pos + 4, 4);
    const dataStart = pos + 8;
    const dataEnd = dataStart + len;
    if (dataEnd + 4 > bytes.length) break;
    if (type === 'iCCP' && len >= 3) {
      let nulIdx = dataStart;
      while (nulIdx < dataEnd && bytes[nulIdx] !== 0) nulIdx++;
      const compMethod = nulIdx + 1 < dataEnd ? bytes[nulIdx + 1] : 255;
      if (compMethod === 0 && nulIdx + 2 < dataEnd) {
        return bytes.subarray(nulIdx + 2, dataEnd);
      }
      return null;
    }
    if (type === 'IEND') break;
    pos = dataEnd + 4;
  }
  return null;
}

export async function inspectEncodedImageColorMetadataAsync(
  bytes: Uint8Array
): Promise<EncodedImageColorMetadata> {
  const initial = inspectEncodedImageColorMetadata(bytes);
  if (initial.format === 'png' && initial.hasEmbeddedIcc) {
    const zlibBytes = extractPngIccpZlibBytes(bytes);
    if (zlibBytes) {
      // First try browser/Web Streams DecompressionStream, then stored-block zlib unpacker
      let inflated = await inflateZlibBrowser(zlibBytes);
      if (!inflated && zlibBytes.length > 7 && (zlibBytes[2] & 0x06) === 0) {
        // Fallback: parse stored deflate blocks synchronously
        try {
          const chunks: Uint8Array[] = [];
          let pos = 2;
          while (pos + 5 <= zlibBytes.length - 4) {
            const hdr = zlibBytes[pos++];
            const len = zlibBytes[pos] | (zlibBytes[pos + 1] << 8);
            pos += 4;
            if (pos + len > zlibBytes.length) break;
            chunks.push(zlibBytes.subarray(pos, pos + len));
            pos += len;
            if (hdr & 1) break;
          }
          if (chunks.length > 0) {
            const total = chunks.reduce((s, c) => s + c.length, 0);
            const joined = new Uint8Array(total);
            let off = 0;
            for (const c of chunks) {
              joined.set(c, off);
              off += c.length;
            }
            inflated = joined;
          }
        } catch {
          inflated = null;
        }
      }
      if (inflated) {
        return inspectEncodedImageColorMetadata(bytes, () => inflated);
      }
    }
  }
  return initial;
}

// ---------- Perceptual OKLab Gamut Mapping (Display P3 -> sRGB) ----------

export function srgbChannelToLinear(c01: number): number {
  const c = Math.max(0, Math.min(1, c01));
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function linearChannelToSrgbByte(lin: number): number {
  const c = Math.max(0, Math.min(1, lin));
  const srgb = c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
  return Math.max(0, Math.min(255, Math.round(srgb * 255)));
}

export function linearDisplayP3ToLinearSrgb(
  rP3: number,
  gP3: number,
  bP3: number
): [number, number, number] {
  return [
    1.22494017628056 * rP3 - 0.22494017628056 * gP3,
    -0.04205695470969 * rP3 + 1.04205695470969 * gP3,
    -0.01963755459033 * rP3 - 0.07863604555018 * gP3 + 1.09827360014051 * bP3,
  ];
}

function cbrtSigned(x: number): number {
  return x < 0 ? -Math.pow(-x, 1 / 3) : Math.pow(x, 1 / 3);
}

export function linearSrgbToOklabUnclamped(
  r: number,
  g: number,
  b: number
): [number, number, number] {
  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b;
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b;
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b;

  const l_ = cbrtSigned(l);
  const m_ = cbrtSigned(m);
  const s_ = cbrtSigned(s);

  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

export function oklabToLinearSrgbUnclamped(
  L: number,
  a: number,
  b: number
): [number, number, number] {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;

  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

/**
 * Maps a Display P3 byte triple into sRGB bytes using OKLab constant-hue,
 * constant-lightness chroma compression whenever the pixel exceeds the sRGB gamut.
 */
export function gamutMapDisplayP3ByteToSrgb(
  rByte: number,
  gByte: number,
  bByte: number
): [number, number, number] {
  const rP3 = srgbChannelToLinear(rByte / 255);
  const gP3 = srgbChannelToLinear(gByte / 255);
  const bP3 = srgbChannelToLinear(bByte / 255);

  const [rLin, gLin, bLin] = linearDisplayP3ToLinearSrgb(rP3, gP3, bP3);
  if (
    rLin >= -1e-4 &&
    rLin <= 1 + 1e-4 &&
    gLin >= -1e-4 &&
    gLin <= 1 + 1e-4 &&
    bLin >= -1e-4 &&
    bLin <= 1 + 1e-4
  ) {
    return [
      linearChannelToSrgbByte(rLin),
      linearChannelToSrgbByte(gLin),
      linearChannelToSrgbByte(bLin),
    ];
  }

  const [L, a, b] = linearSrgbToOklabUnclamped(rLin, gLin, bLin);
  if (L <= 0) return [0, 0, 0];
  if (L >= 1) return [255, 255, 255];

  let lo = 0;
  let hi = 1;
  let bestRgb: [number, number, number] = oklabToLinearSrgbUnclamped(L, 0, 0);
  for (let iter = 0; iter < 11; iter++) {
    const mid = (lo + hi) * 0.5;
    const cand = oklabToLinearSrgbUnclamped(L, a * mid, b * mid);
    if (
      cand[0] >= -1e-4 &&
      cand[0] <= 1 + 1e-4 &&
      cand[1] >= -1e-4 &&
      cand[1] <= 1 + 1e-4 &&
      cand[2] >= -1e-4 &&
      cand[2] <= 1 + 1e-4
    ) {
      bestRgb = cand;
      lo = mid;
    } else {
      hi = mid;
    }
  }

  return [
    linearChannelToSrgbByte(bestRgb[0]),
    linearChannelToSrgbByte(bestRgb[1]),
    linearChannelToSrgbByte(bestRgb[2]),
  ];
}

export function mapDisplayP3BufferToSrgbPerceptual(
  rgba: Uint8ClampedArray
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3];
    if (a === 0) {
      out[i] = rgba[i];
      out[i + 1] = rgba[i + 1];
      out[i + 2] = rgba[i + 2];
      out[i + 3] = 0;
      continue;
    }
    const [r, g, b] = gamutMapDisplayP3ByteToSrgb(rgba[i], rgba[i + 1], rgba[i + 2]);
    out[i] = r;
    out[i + 1] = g;
    out[i + 2] = b;
    out[i + 3] = a;
  }
  return out;
}

export function formatDetectedColorProfileLabel(meta: EncodedImageColorMetadata): string {
  if (meta.profileName) return meta.profileName;
  switch (meta.detectedSpace) {
    case 'display-p3':
      return 'Display P3';
    case 'adobe-rgb':
      return 'Adobe RGB (1998)';
    case 'prophoto-rgb':
      return 'ProPhoto RGB';
    case 'rec2020':
      return 'Rec.2020';
    case 'hdr-cicp':
      return 'HDR (CICP)';
    case 'cmyk':
      return 'CMYK';
    case 'grayscale':
      return 'Escala de grises';
    case 'srgb':
      return 'sRGB';
    default:
      return 'Sin perfil (sRGB)';
  }
}

// ImageData defaults to sRGB, even on a Display P3 backing canvas.
// Match the actual context, including browsers that fall back to sRGB.
export function canvasPixelOptions(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D) {
  return { colorSpace: (ctx as CanvasRenderingContext2D).getContextAttributes?.().colorSpace ?? 'srgb' };
}

export function get2DContextWithColorSpace(
  canvas: HTMLCanvasElement,
  colorSpace?: WorkingColorSpace,
  options?: Omit<CanvasRenderingContext2DSettings, 'colorSpace'>
): CanvasRenderingContext2D | null;
export function get2DContextWithColorSpace(
  canvas: OffscreenCanvas,
  colorSpace?: WorkingColorSpace,
  options?: Omit<CanvasRenderingContext2DSettings, 'colorSpace'>
): OffscreenCanvasRenderingContext2D | null;
export function get2DContextWithColorSpace(
  canvas: HTMLCanvasElement | OffscreenCanvas,
  colorSpace: WorkingColorSpace = 'srgb',
  options?: Omit<CanvasRenderingContext2DSettings, 'colorSpace'>
): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null {
  try {
    const ctx = canvas.getContext('2d', { ...options, colorSpace } as CanvasRenderingContext2DSettings);
    if (ctx) return ctx;
  } catch {
    // Fallback if colorSpace option (e.g. display-p3) is unsupported
  }
  return canvas.getContext('2d', options) as
    | CanvasRenderingContext2D
    | OffscreenCanvasRenderingContext2D
    | null;
}

export function supportsDisplayP3Offscreen(): boolean {
  if (typeof OffscreenCanvas === 'undefined') return false;
  try {
    const c = new OffscreenCanvas(1, 1);
    const ctx = c.getContext('2d', {
      colorSpace: 'display-p3',
    } as CanvasRenderingContext2DSettings) as unknown as {
      getContextAttributes?: () => { colorSpace?: string };
    } | null;
    return Boolean(ctx?.getContextAttributes?.().colorSpace === 'display-p3');
  } catch {
    return false;
  }
}
