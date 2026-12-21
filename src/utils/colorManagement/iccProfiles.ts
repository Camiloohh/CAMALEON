import type { WorkingColorSpace } from '../imageColorManagement';
import type {
  BuiltinColorProfileId,
  ColorProfileId,
  RenderingIntent,
} from './types';

export interface BuiltinProfileSpec {
  id: BuiltinColorProfileId;
  name: string;
  iccDescription: string;
  shortLabel: string;
  trc: 'srgb' | 'gamma22' | 'prophoto' | 'bt709';
  whitePoint: 'D65' | 'D50';
  isWideGamut: boolean;
  // Row-major 3x3 D50-adapted RGB -> XYZ matrix (column vectors are R, G, B primaries in XYZ D50)
  rgbToXyzD50: readonly number[];
  // Row-major 3x3 XYZ D50 -> RGB matrix
  xyzD50ToRgb: readonly number[];
  // Standard RGB chromaticity primaries (x, y)
  primariesXy: {
    r: readonly [number, number];
    g: readonly [number, number];
    b: readonly [number, number];
  };
}

// D65 & D50 CIE XYZ white points
const D65_XYZ: readonly [number, number, number] = [0.95047, 1.0, 1.08883];
export const D50_XYZ: readonly [number, number, number] = [0.9642, 1.0, 0.8249];

// Bradford chromatic adaptation matrices D65 -> D50 and D50 -> D65
const M_BRADFORD_D65_TO_D50 = [
  1.0478112, 0.0228866, -0.050127,
  0.0295424, 0.9904844, -0.0170491,
  -0.0092345, 0.0150436, 0.7521316,
] as const;

const M_BRADFORD_D50_TO_D65 = [
  0.9555766, -0.0230393, 0.0631636,
  -0.0282895, 1.0099416, 0.0210077,
  0.0122982, -0.020483, 1.3299098,
] as const;

export function mulMat3(a: readonly number[], b: readonly number[]): number[] {
  const out = new Array<number>(9).fill(0);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      out[r * 3 + c] =
        a[r * 3 + 0] * b[0 * 3 + c] +
        a[r * 3 + 1] * b[1 * 3 + c] +
        a[r * 3 + 2] * b[2 * 3 + c];
    }
  }
  return out;
}

export function mulMat3Vec(m: readonly number[], v: readonly [number, number, number]): [number, number, number] {
  return [
    m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
    m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
    m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
  ];
}

export function invertMat3(m: readonly number[]): number[] {
  const a = m[0], b = m[1], c = m[2];
  const d = m[3], e = m[4], f = m[5];
  const g = m[6], h = m[7], i = m[8];
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const D = -(b * i - c * h);
  const E = a * i - c * g;
  const F = -(a * h - b * g);
  const G = b * f - c * e;
  const H = -(a * f - c * d);
  const I = a * e - b * d;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const invDet = 1 / det;
  return [
    A * invDet, D * invDet, G * invDet,
    B * invDet, E * invDet, H * invDet,
    C * invDet, F * invDet, I * invDet,
  ];
}

function computeRgbToXyzMatrix(
  primaries: {
    r: readonly [number, number];
    g: readonly [number, number];
    b: readonly [number, number];
  },
  whitePoint: readonly [number, number, number]
): number[] {
  const xr = primaries.r[0], yr = primaries.r[1];
  const xg = primaries.g[0], yg = primaries.g[1];
  const xb = primaries.b[0], yb = primaries.b[1];

  const Xr = xr / yr, Yr = 1, Zr = (1 - xr - yr) / yr;
  const Xg = xg / yg, Yg = 1, Zg = (1 - xg - yg) / yg;
  const Xb = xb / yb, Yb = 1, Zb = (1 - xb - yb) / yb;

  const P = [Xr, Xg, Xb, Yr, Yg, Yb, Zr, Zg, Zb];
  const invP = invertMat3(P);
  const [Sr, Sg, Sb] = mulMat3Vec(invP, whitePoint);
  return [
    Sr * Xr, Sg * Xg, Sb * Xb,
    Sr * Yr, Sg * Yg, Sb * Yb,
    Sr * Zr, Sg * Zg, Sb * Zb,
  ];
}

function buildD50AdaptedPair(
  primaries: BuiltinProfileSpec['primariesXy'],
  whitePoint: 'D65' | 'D50'
): { rgbToXyzD50: number[]; xyzD50ToRgb: number[] } {
  const nativeW = whitePoint === 'D50' ? D50_XYZ : D65_XYZ;
  const nativeMat = computeRgbToXyzMatrix(primaries, nativeW);
  const rgbToXyzD50 =
    whitePoint === 'D50' ? nativeMat : mulMat3(M_BRADFORD_D65_TO_D50, nativeMat);
  return {
    rgbToXyzD50,
    xyzD50ToRgb: invertMat3(rgbToXyzD50),
  };
}

const SRGB_MATS = buildD50AdaptedPair(
  { r: [0.64, 0.33], g: [0.3, 0.6], b: [0.15, 0.06] },
  'D65'
);
const P3_MATS = buildD50AdaptedPair(
  { r: [0.68, 0.32], g: [0.265, 0.69], b: [0.15, 0.06] },
  'D65'
);
const ADOBE_MATS = buildD50AdaptedPair(
  { r: [0.64, 0.33], g: [0.21, 0.71], b: [0.15, 0.06] },
  'D65'
);
const PROPHOTO_MATS = buildD50AdaptedPair(
  { r: [0.7347, 0.2653], g: [0.1596, 0.8404], b: [0.0366, 0.0001] },
  'D50'
);

export const BUILTIN_COLOR_PROFILES: Record<BuiltinColorProfileId, BuiltinProfileSpec> = {
  srgb: {
    id: 'srgb',
    name: 'sRGB IEC61966-2.1',
    iccDescription: 'sRGB IEC61966-2.1 (Camaleon)',
    shortLabel: 'sRGB',
    trc: 'srgb',
    whitePoint: 'D65',
    isWideGamut: false,
    ...SRGB_MATS,
    primariesXy: { r: [0.64, 0.33], g: [0.3, 0.6], b: [0.15, 0.06] },
  },
  'display-p3': {
    id: 'display-p3',
    name: 'Display P3',
    iccDescription: 'Display P3 (Camaleon)',
    shortLabel: 'P3',
    trc: 'srgb',
    whitePoint: 'D65',
    isWideGamut: true,
    ...P3_MATS,
    primariesXy: { r: [0.68, 0.32], g: [0.265, 0.69], b: [0.15, 0.06] },
  },
  'adobe-rgb': {
    id: 'adobe-rgb',
    name: 'Adobe RGB (1998)',
    iccDescription: 'Adobe RGB (1998) (Camaleon)',
    shortLabel: 'AdobeRGB',
    trc: 'gamma22',
    whitePoint: 'D65',
    isWideGamut: true,
    ...ADOBE_MATS,
    primariesXy: { r: [0.64, 0.33], g: [0.21, 0.71], b: [0.15, 0.06] },
  },
  'prophoto-rgb': {
    id: 'prophoto-rgb',
    name: 'ProPhoto RGB',
    iccDescription: 'ProPhoto RGB / ROMM (Camaleon)',
    shortLabel: 'ProPhoto',
    trc: 'prophoto',
    whitePoint: 'D50',
    isWideGamut: true,
    ...PROPHOTO_MATS,
    primariesXy: { r: [0.7347, 0.2653], g: [0.1596, 0.8404], b: [0.0366, 0.0001] },
  },
  rec709: {
    id: 'rec709',
    name: 'Rec.709 / ITU-R BT.709',
    iccDescription: 'ITU-R BT.709 (Camaleon)',
    shortLabel: 'Rec.709',
    trc: 'bt709',
    whitePoint: 'D65',
    isWideGamut: false,
    ...SRGB_MATS,
    primariesXy: { r: [0.64, 0.33], g: [0.3, 0.6], b: [0.15, 0.06] },
  },
};

export const BUILTIN_PROFILE_OPTIONS: BuiltinProfileSpec[] = [
  BUILTIN_COLOR_PROFILES.srgb,
  BUILTIN_COLOR_PROFILES['display-p3'],
  BUILTIN_COLOR_PROFILES['adobe-rgb'],
  BUILTIN_COLOR_PROFILES['prophoto-rgb'],
  BUILTIN_COLOR_PROFILES.rec709,
];

export function isBuiltinProfileId(id: string | undefined | null): id is BuiltinColorProfileId {
  return Boolean(
    id &&
      (id === 'srgb' ||
        id === 'display-p3' ||
        id === 'adobe-rgb' ||
        id === 'prophoto-rgb' ||
        id === 'rec709')
  );
}

export function normalizeBuiltinProfileId(id: ColorProfileId | undefined | null): BuiltinColorProfileId {
  if (!id || id === 'untagged') return 'srgb';
  if (isBuiltinProfileId(id)) return id;
  const low = id.toLowerCase();
  if (low.includes('p3')) return 'display-p3';
  if (low.includes('adobe')) return 'adobe-rgb';
  if (low.includes('prophoto') || low.includes('romm')) return 'prophoto-rgb';
  if (low.includes('709')) return 'rec709';
  return 'srgb';
}

export function getProfileDisplayName(id: ColorProfileId | undefined | null, customName?: string): string {
  if (customName) return customName;
  if (!id || id === 'untagged') return 'Sin perfil (sRGB)';
  if (isBuiltinProfileId(id)) return BUILTIN_COLOR_PROFILES[id].name;
  return id;
}

export function getProfileShortLabel(id: ColorProfileId | undefined | null, customName?: string): string {
  if (!id || id === 'untagged') return 'sRGB';
  if (isBuiltinProfileId(id)) return BUILTIN_COLOR_PROFILES[id].shortLabel;
  return customName ? customName.slice(0, 14) : 'ICC';
}

export function toCanvasWorkingColorSpace(profileId: ColorProfileId | undefined | null): WorkingColorSpace {
  const norm = normalizeBuiltinProfileId(profileId);
  return norm === 'srgb' || norm === 'rec709' ? 'srgb' : 'display-p3';
}

export function decodeTrcChannel(v01: number, trc: BuiltinProfileSpec['trc']): number {
  const c = Math.max(0, Math.min(1, v01));
  switch (trc) {
    case 'srgb':
      return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
    case 'gamma22':
      // Exact Adobe RGB (1998) gamma: 563/256 = 2.19921875
      return Math.pow(c, 563 / 256);
    case 'prophoto': {
      // ROMM RGB EOTF inverse (Et = 1/512 -> 16/512 = 0.03125)
      return c < 16 / 512 ? c / 16 : Math.pow(c, 1.8);
    }
    case 'bt709':
      return c < 0.081 ? c / 4.5 : Math.pow((c + 0.099) / 1.099, 1 / 0.45);
  }
}

export function encodeTrcChannel(lin: number, trc: BuiltinProfileSpec['trc']): number {
  const c = Math.max(0, Math.min(1, lin));
  switch (trc) {
    case 'srgb':
      return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055;
    case 'gamma22':
      return Math.pow(c, 256 / 563);
    case 'prophoto':
      return c < 1 / 512 ? c * 16 : Math.pow(c, 1 / 1.8);
    case 'bt709':
      return c < 0.018 ? c * 4.5 : 1.099 * Math.pow(c, 0.45) - 0.099;
  }
}

function cbrtSigned(x: number): number {
  return x < 0 ? -Math.pow(-x, 1 / 3) : Math.pow(x, 1 / 3);
}

// OKLab conversion via linear sRGB D65 for perceptual constant-hue chroma compression
function xyzD50ToLinearSrgb(x: number, y: number, z: number): [number, number, number] {
  return mulMat3Vec(BUILTIN_COLOR_PROFILES.srgb.xyzD50ToRgb, [x, y, z]);
}

function linearSrgbToOklab(r: number, g: number, b: number): [number, number, number] {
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

function oklabToLinearSrgb(L: number, a: number, b: number): [number, number, number] {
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

export function transformBuiltinRgbBytes(
  rByte: number,
  gByte: number,
  bByte: number,
  srcId: BuiltinColorProfileId,
  dstId: BuiltinColorProfileId,
  intent: RenderingIntent = 'relative-colorimetric'
): [number, number, number] {
  if (srcId === dstId) return [rByte, gByte, bByte];

  const src = BUILTIN_COLOR_PROFILES[srcId];
  const dst = BUILTIN_COLOR_PROFILES[dstId];

  const lr = decodeTrcChannel(rByte / 255, src.trc);
  const lg = decodeTrcChannel(gByte / 255, src.trc);
  const lb = decodeTrcChannel(bByte / 255, src.trc);

  let xyzD50 = mulMat3Vec(src.rgbToXyzD50, [lr, lg, lb]);

  if (intent === 'absolute-colorimetric' && src.whitePoint !== dst.whitePoint) {
    // Undo source CAT to preserve absolute white-point chromaticity mismatch
    if (src.whitePoint === 'D65' && dst.whitePoint === 'D50') {
      xyzD50 = mulMat3Vec(M_BRADFORD_D50_TO_D65, xyzD50);
    } else if (src.whitePoint === 'D50' && dst.whitePoint === 'D65') {
      xyzD50 = mulMat3Vec(M_BRADFORD_D65_TO_D50, xyzD50);
    }
  }

  let dstLin = mulMat3Vec(dst.xyzD50ToRgb, xyzD50);

  const inGamut =
    dstLin[0] >= -1e-4 &&
    dstLin[0] <= 1 + 1e-4 &&
    dstLin[1] >= -1e-4 &&
    dstLin[1] <= 1 + 1e-4 &&
    dstLin[2] >= -1e-4 &&
    dstLin[2] <= 1 + 1e-4;

  if (!inGamut && (intent === 'perceptual' || intent === 'saturation')) {
    const srgbLin = xyzD50ToLinearSrgb(xyzD50[0], xyzD50[1], xyzD50[2]);
    const [L, a, b] = linearSrgbToOklab(srgbLin[0], srgbLin[1], srgbLin[2]);
    if (L <= 0) {
      dstLin = [0, 0, 0];
    } else if (L >= 1) {
      dstLin = [1, 1, 1];
    } else {
      let lo = 0;
      let hi = 1;
      let bestDst: [number, number, number] = [L, L, L];
      for (let i = 0; i < 12; i++) {
        const mid = (lo + hi) * 0.5;
        const candSrgb = oklabToLinearSrgb(L, a * mid, b * mid);
        const candXyzD50 = mulMat3Vec(BUILTIN_COLOR_PROFILES.srgb.rgbToXyzD50, candSrgb);
        const candDst = mulMat3Vec(dst.xyzD50ToRgb, candXyzD50);
        if (
          candDst[0] >= -1e-4 &&
          candDst[0] <= 1 + 1e-4 &&
          candDst[1] >= -1e-4 &&
          candDst[1] <= 1 + 1e-4 &&
          candDst[2] >= -1e-4 &&
          candDst[2] <= 1 + 1e-4
        ) {
          bestDst = candDst;
          lo = mid;
        } else {
          hi = mid;
        }
      }
      dstLin = bestDst;
    }
  }

  return [
    Math.max(0, Math.min(255, Math.round(encodeTrcChannel(dstLin[0], dst.trc) * 255))),
    Math.max(0, Math.min(255, Math.round(encodeTrcChannel(dstLin[1], dst.trc) * 255))),
    Math.max(0, Math.min(255, Math.round(encodeTrcChannel(dstLin[2], dst.trc) * 255))),
  ];
}

// ---------- Spec-Compliant ICC v2.1 Profile Binary Generator ----------

const iccBytesCache = new Map<BuiltinColorProfileId, Uint8Array>();

function writeU16BE(buf: Uint8Array, off: number, val: number): void {
  buf[off] = (val >>> 8) & 0xff;
  buf[off + 1] = val & 0xff;
}

function writeU32BE(buf: Uint8Array, off: number, val: number): void {
  buf[off] = (val >>> 24) & 0xff;
  buf[off + 1] = (val >>> 16) & 0xff;
  buf[off + 2] = (val >>> 8) & 0xff;
  buf[off + 3] = val & 0xff;
}

function writeS15Fixed16BE(buf: Uint8Array, off: number, val: number): void {
  const fixed = Math.round(val * 65536);
  writeU32BE(buf, off, fixed >>> 0);
}

function writeAscii(buf: Uint8Array, off: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    buf[off + i] = text.charCodeAt(i) & 0x7f;
  }
}

function pad4(n: number): number {
  return (n + 3) & ~3;
}

function makeXyzTag(x: number, y: number, z: number): Uint8Array {
  const tag = new Uint8Array(20);
  writeAscii(tag, 0, 'XYZ ');
  writeS15Fixed16BE(tag, 8, x);
  writeS15Fixed16BE(tag, 12, y);
  writeS15Fixed16BE(tag, 16, z);
  return tag;
}

function makeDescTag(text: string): Uint8Array {
  const asciiBytes = new TextEncoder().encode(text);
  const count = asciiBytes.length + 1;
  // Total ICC v2 'desc' tag: sig(4)+res(4)+len(4)+ascii(count)+unicodeLang(4)+unicodeCount(4)+scriptCode(2)+macCount(1)+mac(67)
  const rawLen = 12 + count + 4 + 4 + 2 + 1 + 67;
  const tag = new Uint8Array(pad4(rawLen));
  writeAscii(tag, 0, 'desc');
  writeU32BE(tag, 8, count);
  tag.set(asciiBytes, 12);
  return tag;
}

function makeTextTag(text: string): Uint8Array {
  const asciiBytes = new TextEncoder().encode(text);
  const tag = new Uint8Array(pad4(8 + asciiBytes.length + 1));
  writeAscii(tag, 0, 'text');
  tag.set(asciiBytes, 8);
  return tag;
}

function makeCurvGammaTag(gamma: number): Uint8Array {
  const tag = new Uint8Array(16); // 14 bytes padded to 16
  writeAscii(tag, 0, 'curv');
  writeU32BE(tag, 8, 1);
  // u8Fixed8Number
  writeU16BE(tag, 12, Math.max(1, Math.min(65535, Math.round(gamma * 256))));
  return tag;
}

function makeCurvLutTag(trc: BuiltinProfileSpec['trc'], count = 1024): Uint8Array {
  const tag = new Uint8Array(pad4(12 + count * 2));
  writeAscii(tag, 0, 'curv');
  writeU32BE(tag, 8, count);
  for (let i = 0; i < count; i++) {
    const x = i / (count - 1);
    const lin = decodeTrcChannel(x, trc);
    writeU16BE(tag, 12 + i * 2, Math.max(0, Math.min(65535, Math.round(lin * 65535))));
  }
  return tag;
}

function makeSf32MatTag(mat: readonly number[]): Uint8Array {
  const tag = new Uint8Array(8 + 9 * 4);
  writeAscii(tag, 0, 'sf32');
  for (let i = 0; i < 9; i++) {
    writeS15Fixed16BE(tag, 8 + i * 4, mat[i]);
  }
  return tag;
}

/**
 * Generates a valid ICC v2.1.0 matrix/TRC RGB profile compatible with LittleCMS, macOS ColorSync,
 * Windows WCS, Photoshop, and Chromium.
 */
export function buildStandardIccProfileBytes(id: BuiltinColorProfileId, linear = false): Uint8Array {
  const cached = !linear && iccBytesCache.get(id);
  if (cached) return new Uint8Array(cached);

  const spec = BUILTIN_COLOR_PROFILES[id];
  const m = spec.rgbToXyzD50;

  const trcTag = linear ? makeCurvGammaTag(1) :
    spec.trc === 'gamma22'
      ? makeCurvGammaTag(563 / 256)
      : makeCurvLutTag(spec.trc, 1024);

  const tags: Array<{ sig: string; data: Uint8Array }> = [
    { sig: 'desc', data: makeDescTag(linear ? spec.iccDescription + " Linear" : spec.iccDescription) },
    { sig: 'cprt', data: makeTextTag('Camaleon Color Engine (Public Domain Spec)') },
    { sig: 'wtpt', data: makeXyzTag(D50_XYZ[0], D50_XYZ[1], D50_XYZ[2]) },
    { sig: 'bkpt', data: makeXyzTag(0, 0, 0) },
    { sig: 'rXYZ', data: makeXyzTag(m[0], m[3], m[6]) },
    { sig: 'gXYZ', data: makeXyzTag(m[1], m[4], m[7]) },
    { sig: 'bXYZ', data: makeXyzTag(m[2], m[5], m[8]) },
    { sig: 'rTRC', data: trcTag },
    { sig: 'gTRC', data: trcTag },
    { sig: 'bTRC', data: trcTag },
  ];

  if (spec.whitePoint === 'D65') {
    tags.push({ sig: 'chad', data: makeSf32MatTag(M_BRADFORD_D65_TO_D50) });
  }

  const headerSize = 128;
  const tagTableSize = 4 + tags.length * 12;
  let totalSize = pad4(headerSize + tagTableSize);
  const offsets: number[] = [];

  // Deduplicate shared TRC buffers cleanly inside ICC directory
  let sharedTrcOffset = -1;
  for (let i = 0; i < tags.length; i++) {
    const t = tags[i];
    if ((t.sig === 'gTRC' || t.sig === 'bTRC') && sharedTrcOffset >= 0) {
      offsets.push(sharedTrcOffset);
      continue;
    }
    offsets.push(totalSize);
    if (t.sig === 'rTRC') sharedTrcOffset = totalSize;
    totalSize += pad4(t.data.length);
  }

  const out = new Uint8Array(totalSize);
  // Header
  writeU32BE(out, 0, totalSize);
  writeAscii(out, 4, 'lcms'); // Preferred CMM
  writeU32BE(out, 8, 0x02100000); // Version 2.1.0
  writeAscii(out, 12, 'mntr'); // Display class
  writeAscii(out, 16, 'RGB '); // Data color space
  writeAscii(out, 20, 'XYZ '); // PCS
  writeU16BE(out, 24, 2026);
  writeU16BE(out, 26, 1);
  writeU16BE(out, 28, 1);
  writeAscii(out, 36, 'acsp'); // Magic
  writeAscii(out, 40, 'APPL');
  writeU32BE(out, 64, 0); // Perceptual default intent
  // Illuminant D50
  writeS15Fixed16BE(out, 68, D50_XYZ[0]);
  writeS15Fixed16BE(out, 72, D50_XYZ[1]);
  writeS15Fixed16BE(out, 76, D50_XYZ[2]);
  writeAscii(out, 80, 'CMLN');

  // Tag table
  writeU32BE(out, 128, tags.length);
  for (let i = 0; i < tags.length; i++) {
    const entryOff = 132 + i * 12;
    writeAscii(out, entryOff, tags[i].sig);
    writeU32BE(out, entryOff + 4, offsets[i]);
    writeU32BE(out, entryOff + 8, tags[i].data.length);
    if (!((tags[i].sig === 'gTRC' || tags[i].sig === 'bTRC') && i > 0)) {
      out.set(tags[i].data, offsets[i]);
    }
  }

  if (!linear) iccBytesCache.set(id, out);
  return new Uint8Array(out);
}
