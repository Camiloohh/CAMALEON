import type instantiateLcms from 'lcms-wasm';
import * as LCMS from 'lcms-wasm/lib/constants.js';
import {
  buildStandardIccProfileBytes,
  isBuiltinProfileId,
  BUILTIN_COLOR_PROFILES,
  mulMat3,
  mulMat3Vec,
  decodeTrcChannel,
  transformBuiltinRgbBytes,
} from './iccProfiles';
import type {
  BuiltinColorProfileId,
  CustomIccProfileRecord,
  ProfileSpec,
  RenderingIntent,
  TransformColorOptions,
} from './types';

type LcmsModule = Awaited<ReturnType<typeof instantiateLcms>>;

let lcmsPromise: Promise<LcmsModule | null> | null = null;
let cachedLcms: LcmsModule | null = null;

function isBrowserLike(): boolean {
  const isNode =
    typeof process !== 'undefined' &&
    Boolean(process.versions && process.versions.node);
  return !isNode;
}

export async function getLcmsInstance(): Promise<LcmsModule | null> {
  if (cachedLcms) return cachedLcms;
  if (!lcmsPromise) {
    lcmsPromise = (async () => {
      try {
        const { default: loadLcms } = await import('lcms-wasm');
        if (isBrowserLike()) {
          const wasmAsset = await import('lcms-wasm/dist/lcms.wasm?url');
          const mod = await loadLcms({
            locateFile: (file: string) => (file.endsWith('.wasm') ? wasmAsset.default : file),
          });
          cachedLcms = mod;
          return mod;
        }
        const mod = await loadLcms();
        cachedLcms = mod;
        return mod;
      } catch {
        return null;
      }
    })();
  }
  return lcmsPromise;
}

export function mapRenderingIntentToLcms(intent: RenderingIntent | undefined): number {
  switch (intent) {
    case 'relative-colorimetric':
      return LCMS.INTENT_RELATIVE_COLORIMETRIC;
    case 'saturation':
      return LCMS.INTENT_SATURATION;
    case 'absolute-colorimetric':
      return LCMS.INTENT_ABSOLUTE_COLORIMETRIC;
    case 'perceptual':
    default:
      return LCMS.INTENT_PERCEPTUAL;
  }
}

export interface LcmsProfileInspection {
  colorSpace: CustomIccProfileRecord['colorSpace'];
  description: string;
  renderingIntent: number;
  isSupportedByCamaleon: boolean;
}

function lcmsColorSpaceToString(csSig: number): CustomIccProfileRecord['colorSpace'] {
  if (csSig === LCMS.cmsSigRgbData) return 'RGB';
  if (csSig === LCMS.cmsSigCmykData) return 'CMYK';
  if (csSig === LCMS.cmsSigGrayData) return 'GRAY';
  if (csSig === LCMS.cmsSigLabData) return 'LAB';
  return 'OTHER';
}

export async function inspectIccBytesWithLcms(
  iccBytes: Uint8Array
): Promise<LcmsProfileInspection | null> {
  if (!iccBytes || iccBytes.length < 128) return null;
  const lcms = await getLcmsInstance();
  if (!lcms) return null;
  let profile = 0;
  try {
    profile = lcms.cmsOpenProfileFromMem(iccBytes, iccBytes.length);
    if (!profile) return null;
    const csSig = lcms.cmsGetColorSpace(profile);
    const colorSpace = lcmsColorSpaceToString(csSig);
    const desc =
      lcms.cmsGetProfileInfoASCII(profile, LCMS.cmsInfoDescription, 'en', 'US') ||
      'Perfil ICC personalizado';
    const intent = lcms.cmsGetHeaderRenderingIntent(profile);
    return {
      colorSpace,
      description: desc.trim() || 'Perfil ICC',
      renderingIntent: intent,
      isSupportedByCamaleon: colorSpace === 'RGB' || colorSpace === 'CMYK' || colorSpace === 'GRAY',
    };
  } catch {
    return null;
  } finally {
    if (profile) {
      try {
        lcms.cmsCloseProfile(profile);
      } catch {
        // Ignore close errors
      }
    }
  }
}

function openProfileFromSpec(lcms: LcmsModule, spec: ProfileSpec): { handle: number; colorSpace: CustomIccProfileRecord['colorSpace'] } {
  if (spec.iccBytes) {
    if (spec.iccBytes.length < 128) throw new Error('ICC incompleto.');
    const h = lcms.cmsOpenProfileFromMem(spec.iccBytes, spec.iccBytes.length);
    if (h) {
      const cs = lcmsColorSpaceToString(lcms.cmsGetColorSpace(h));
      return { handle: h, colorSpace: cs };
    }
    throw new Error('No se pudo abrir el perfil ICC.');
  }
  const norm = requireBuiltin(spec);
  if (norm === 'srgb') {
    const h = lcms.cmsCreate_sRGBProfile();
    if (h) return { handle: h, colorSpace: 'RGB' };
  }
  const bytes = buildStandardIccProfileBytes(norm);
  const h = lcms.cmsOpenProfileFromMem(bytes, bytes.length);
  return { handle: h, colorSpace: 'RGB' };
}

// A profile name (including "sRGB") is not an ICC identity.
function sameBytes(a: Uint8Array, b: Uint8Array) {
  return a === b || (a.length === b.length && a.every((x, i) => x === b[i]));
}

export function sameColorProfile(a: ProfileSpec, b: ProfileSpec): boolean {
  if (!a.iccBytes && !b.iccBytes) return isBuiltinProfileId(a.id) && a.id === b.id;
  const left = a.iccBytes ?? (isBuiltinProfileId(a.id) && buildStandardIccProfileBytes(a.id));
  const right = b.iccBytes ?? (isBuiltinProfileId(b.id) && buildStandardIccProfileBytes(b.id));
  return !!left && !!right && left.length >= 128 && sameBytes(left, right);
}

function requireBuiltin(spec: ProfileSpec): BuiltinColorProfileId {
  if (!spec.iccBytes && isBuiltinProfileId(spec.id)) return spec.id;
  if (spec.iccBytes) {
    for (const id of Object.keys(BUILTIN_COLOR_PROFILES)) {
      if (isBuiltinProfileId(id) && sameBytes(spec.iccBytes, buildStandardIccProfileBytes(id))) return id;
    }
  }
  throw new Error('No se pudo convertir el perfil ICC: ' + (spec.name || spec.id));
}

/**
 * Separates RGB from straight Alpha, transforms strictly via 3-channel RGB (`TYPE_RGB_16`)
 * inside LittleCMS (avoiding lcms-wasm's upstream `T_EXTRA(inputFormat)` channel bug),
 * then re-attaches original alpha untouched.
 */
export async function transformRgbaBuffer<T extends Uint8ClampedArray | Uint16Array>(
  srcRgba: T,
  width: number,
  height: number,
  srcSpec: ProfileSpec,
  dstSpec: ProfileSpec,
  options: TransformColorOptions = {}
): Promise<T> {
  const native = srcRgba instanceof Uint16Array;
  const scale = native ? 1 : 257;
  const allocate = (size: number) => (native ? new Uint16Array(size) : new Uint8ClampedArray(size)) as T;
  const pixelCount = Math.max(0, width * height);
  if (pixelCount === 0 || srcRgba.length < pixelCount * 4) {
    return srcRgba.slice() as T;
  }

  // Exact fast-path identity: never distort pixel bytes when source == destination profile
  if (sameColorProfile(srcSpec, dstSpec)) return srcRgba.slice() as T;

  const intent: RenderingIntent = options.intent ?? 'relative-colorimetric';
  const useBpc = options.blackPointCompensation ?? true;
  const lcms = await getLcmsInstance();

  if (lcms) {
    let srcHandle = 0;
    let dstHandle = 0;
    let xform = 0;
    try {
      const openedSrc = openProfileFromSpec(lcms, srcSpec);
      srcHandle = openedSrc.handle;
      const openedDst = openProfileFromSpec(lcms, dstSpec);
      dstHandle = openedDst.handle;

      if (srcHandle && dstHandle && openedSrc.colorSpace === 'RGB' && openedDst.colorSpace === 'RGB') {
        let flags = LCMS.cmsFLAGS_HIGHRESPRECALC;
        if (useBpc) flags |= LCMS.cmsFLAGS_BLACKPOINTCOMPENSATION;

        xform = lcms.cmsCreateTransform(
          srcHandle,
          LCMS.TYPE_RGB_16,
          dstHandle,
          LCMS.TYPE_RGB_16,
          mapRenderingIntentToLcms(intent),
          flags
        );

        if (xform) {
          const out = allocate(pixelCount * 4);
          const CHUNK_PIXELS = 65536;
          const srcRgb16 = new Uint16Array(Math.min(pixelCount, CHUNK_PIXELS) * 3);

          for (let start = 0; start < pixelCount; start += CHUNK_PIXELS) {
            const count = Math.min(CHUNK_PIXELS, pixelCount - start);
            const slice = count === CHUNK_PIXELS ? srcRgb16 : srcRgb16.subarray(0, count * 3);
            for (let p = 0; p < count; p++) {
              const sIdx = (start + p) * 4;
              const dIdx = p * 3;
              slice[dIdx] = srcRgba[sIdx] * scale;
              slice[dIdx + 1] = srcRgba[sIdx + 1] * scale;
              slice[dIdx + 2] = srcRgba[sIdx + 2] * scale;
            }
            const dstRgb16 = lcms.cmsDoTransform(xform, slice, count) as Uint16Array;
            for (let p = 0; p < count; p++) {
              const sIdx = (start + p) * 4;
              const dIdx = p * 3;
              const a = srcRgba[sIdx + 3];
              out[sIdx] = Math.min(65535 / scale, Math.round(dstRgb16[dIdx] / scale));
              out[sIdx + 1] = Math.min(65535 / scale, Math.round(dstRgb16[dIdx + 1] / scale));
              out[sIdx + 2] = Math.min(65535 / scale, Math.round(dstRgb16[dIdx + 2] / scale));
              out[sIdx + 3] = a;
            }
          }
          return out;
        }
      } else if (srcHandle && dstHandle && openedSrc.colorSpace === 'GRAY' && openedDst.colorSpace === 'RGB') {
        let flags = LCMS.cmsFLAGS_HIGHRESPRECALC;
        if (useBpc) flags |= LCMS.cmsFLAGS_BLACKPOINTCOMPENSATION;
        xform = lcms.cmsCreateTransform(
          srcHandle,
          LCMS.TYPE_GRAY_16,
          dstHandle,
          LCMS.TYPE_RGB_16,
          mapRenderingIntentToLcms(intent),
          flags
        );
        if (xform) {
          const out = allocate(pixelCount * 4);
          const gray16 = new Uint16Array(pixelCount);
          for (let p = 0; p < pixelCount; p++) {
            const sIdx = p * 4;
            const lum = Math.round(0.2126 * srcRgba[sIdx] + 0.7152 * srcRgba[sIdx + 1] + 0.0722 * srcRgba[sIdx + 2]);
            gray16[p] = lum * scale;
          }
          const dstRgb16 = lcms.cmsDoTransform(xform, gray16, pixelCount) as Uint16Array;
          for (let p = 0; p < pixelCount; p++) {
            const sIdx = p * 4;
            const dIdx = p * 3;
            out[sIdx] = Math.min(65535 / scale, Math.round(dstRgb16[dIdx] / scale));
            out[sIdx + 1] = Math.min(65535 / scale, Math.round(dstRgb16[dIdx + 1] / scale));
            out[sIdx + 2] = Math.min(65535 / scale, Math.round(dstRgb16[dIdx + 2] / scale));
            out[sIdx + 3] = srcRgba[sIdx + 3];
          }
          return out;
        }
      }
    } catch {
      // Fall through cleanly to deterministic TypeScript matrix/TRC/OKLab transform
    } finally {
      if (xform) try { lcms.cmsDeleteTransform(xform); } catch {}
      if (srcHandle) try { lcms.cmsCloseProfile(srcHandle); } catch {}
      if (dstHandle) try { lcms.cmsCloseProfile(dstHandle); } catch {}
    }
  }

  // Deterministic TS colorimetric fallback (per-unique-pixel LUT cache for speed on large images)
  const srcBuiltin: BuiltinColorProfileId = requireBuiltin(srcSpec);
  const dstBuiltin: BuiltinColorProfileId = requireBuiltin(dstSpec);
  if (srcBuiltin === dstBuiltin) {
    return srcRgba.slice() as T;
  }
  if (srcRgba instanceof Uint16Array) {
    const { convertSamples } = await import('../../engine/highPrecision');
    return convertSamples(srcRgba, 16, srcBuiltin, dstBuiltin) as T;
  }
  const out = allocate(pixelCount * 4);
  const cache = new Map<number, number>();
  for (let i = 0; i < pixelCount * 4; i += 4) {
    const r = srcRgba[i];
    const g = srcRgba[i + 1];
    const b = srcRgba[i + 2];
    const a = srcRgba[i + 3];
    const key = (r << 16) | (g << 8) | b;
    let packed = cache.get(key);
    if (packed === undefined) {
      const [nr, ng, nb] = transformBuiltinRgbBytes(r, g, b, srcBuiltin, dstBuiltin, intent);
      packed = (nr << 16) | (ng << 8) | nb;
      if (cache.size < 65536) cache.set(key, packed);
    }
    out[i] = (packed >> 16) & 0xff;
    out[i + 1] = (packed >> 8) & 0xff;
    out[i + 2] = packed & 0xff;
    out[i + 3] = a;
  }
  return out;
}

export interface Lut3DResult {
  size: number;
  data: Uint8Array; // size * size * size * 4 RGBA8 (alpha = 255 if out-of-gamut, 0 if in-gamut)
  outOfGamutPct: number;
  usedLittleCms: boolean;
}

/**
 * Generates an N×N×N RGBA8 3D LUT mapping Working Profile RGB -> Display / Proof RGB,
 * storing exact LittleCMS gamut-check alarm flags in the Alpha channel (`255` = out of gamut).
 */
export async function buildDisplayProof3DLut(params: {
  size?: number;
  workingSpec: ProfileSpec;
  displaySpec: ProfileSpec;
  proofSpec?: ProfileSpec | null;
  intent?: RenderingIntent;
  blackPointCompensation?: boolean;
  computeGamutCheck?: boolean;
  simulatePaperColor?: boolean;
}): Promise<Lut3DResult> {
  const N = Math.max(5, Math.min(33, params.size ?? 17));
  const totalEntries = N * N * N;
  const lutData = new Uint8Array(totalEntries * 4);

  const srcRgb8 = new Uint8Array(totalEntries * 3);
  let idx3 = 0;
  for (let b = 0; b < N; b++) {
    const bv = Math.round((b / (N - 1)) * 255);
    for (let g = 0; g < N; g++) {
      const gv = Math.round((g / (N - 1)) * 255);
      for (let r = 0; r < N; r++) {
        srcRgb8[idx3++] = Math.round((r / (N - 1)) * 255);
        srcRgb8[idx3++] = gv;
        srcRgb8[idx3++] = bv;
      }
    }
  }

  const intent = params.intent ?? 'relative-colorimetric';
  const useBpc = params.blackPointCompensation ?? true;
  const lcms = await getLcmsInstance();

  if (lcms) {
    let workH = 0;
    let dispH = 0;
    let proofH = 0;
    let colorXform = 0;
    let alarmXformA = 0;
    let alarmXformB = 0;
    try {
      workH = openProfileFromSpec(lcms, params.workingSpec).handle;
      dispH = openProfileFromSpec(lcms, params.displaySpec).handle;
      proofH = params.proofSpec ? openProfileFromSpec(lcms, params.proofSpec).handle : 0;

      const baseFlags =
        LCMS.cmsFLAGS_HIGHRESPRECALC |
        (useBpc ? LCMS.cmsFLAGS_BLACKPOINTCOMPENSATION : 0);

      if (workH && dispH && (!params.proofSpec || proofH)) {
        if (proofH) {
          colorXform = lcms.cmsCreateProofingTransform(
            workH,
            LCMS.TYPE_RGB_8,
            dispH,
            LCMS.TYPE_RGB_8,
            proofH,
            mapRenderingIntentToLcms(intent),
            params.simulatePaperColor ? LCMS.INTENT_ABSOLUTE_COLORIMETRIC : LCMS.INTENT_RELATIVE_COLORIMETRIC,
            baseFlags | LCMS.cmsFLAGS_SOFTPROOFING
          );
        } else {
          colorXform = lcms.cmsCreateTransform(
            workH,
            LCMS.TYPE_RGB_8,
            dispH,
            LCMS.TYPE_RGB_8,
            mapRenderingIntentToLcms(intent),
            baseFlags
          );
        }

        if (colorXform) {
          const outRgb8 = lcms.cmsDoTransform(colorXform, srcRgb8, totalEntries) as Uint8Array;
          let oogFlags: Uint8Array | null = null;
          let oogCount = 0;

          if (params.computeGamutCheck && (proofH || dispH)) {
            const targetGamutH = proofH || dispH;
            alarmXformA = lcms.cmsCreateProofingTransform(
              workH,
              LCMS.TYPE_RGB_8,
              dispH,
              LCMS.TYPE_RGB_8,
              targetGamutH,
              mapRenderingIntentToLcms(intent),
              params.simulatePaperColor ? LCMS.INTENT_ABSOLUTE_COLORIMETRIC : LCMS.INTENT_RELATIVE_COLORIMETRIC,
              baseFlags | LCMS.cmsFLAGS_SOFTPROOFING
            );
            alarmXformB = lcms.cmsCreateProofingTransform(
              workH,
              LCMS.TYPE_RGB_8,
              dispH,
              LCMS.TYPE_RGB_8,
              targetGamutH,
              mapRenderingIntentToLcms(intent),
              params.simulatePaperColor ? LCMS.INTENT_ABSOLUTE_COLORIMETRIC : LCMS.INTENT_RELATIVE_COLORIMETRIC,
              baseFlags | LCMS.cmsFLAGS_GAMUTCHECK | LCMS.cmsFLAGS_SOFTPROOFING
            );
            const probeColor = alarmXformA
              ? (lcms.cmsDoTransform(alarmXformA, srcRgb8, totalEntries) as Uint8Array)
              : null;
            const probeAlarm = alarmXformB
              ? (lcms.cmsDoTransform(alarmXformB, srcRgb8, totalEntries) as Uint8Array)
              : null;

            if (probeColor && probeAlarm) {
              oogFlags = new Uint8Array(totalEntries);
              for (let p = 0; p < totalEntries; p++) {
                const i3 = p * 3;
                const changed =
                  probeAlarm[i3] !== probeColor[i3] ||
                  probeAlarm[i3 + 1] !== probeColor[i3 + 1] ||
                  probeAlarm[i3 + 2] !== probeColor[i3 + 2];
                if (changed) {
                  oogFlags[p] = 255;
                  oogCount++;
                }
              }
            }
          }

          for (let p = 0; p < totalEntries; p++) {
            const i3 = p * 3;
            const i4 = p * 4;
            lutData[i4] = outRgb8[i3];
            lutData[i4 + 1] = outRgb8[i3 + 1];
            lutData[i4 + 2] = outRgb8[i3 + 2];
            lutData[i4 + 3] = oogFlags ? oogFlags[p] : 0;
          }

          return {
            size: N,
            data: lutData,
            outOfGamutPct: (oogCount / totalEntries) * 100,
            usedLittleCms: true,
          };
        }
      }
    } catch {
      // Fallback below
    } finally {
      if (colorXform) try { lcms.cmsDeleteTransform(colorXform); } catch {}
      if (alarmXformA) try { lcms.cmsDeleteTransform(alarmXformA); } catch {}
      if (alarmXformB) try { lcms.cmsDeleteTransform(alarmXformB); } catch {}
      if (workH) try { lcms.cmsCloseProfile(workH); } catch {}
      if (dispH) try { lcms.cmsCloseProfile(dispH); } catch {}
      if (proofH) try { lcms.cmsCloseProfile(proofH); } catch {}
    }
  }

  // Fallback builtin LUT
  const srcId = requireBuiltin(params.workingSpec);
  const displayId = requireBuiltin(params.displaySpec);
  const dstId = params.proofSpec ? requireBuiltin(params.proofSpec) : displayId;
  const src = BUILTIN_COLOR_PROFILES[srcId];
  const matrix = mulMat3(BUILTIN_COLOR_PROFILES[dstId].xyzD50ToRgb, src.rgbToXyzD50);
  let oogCount = 0;
  for (let p = 0; p < totalEntries; p++) {
    const i3 = p * 3;
    const i4 = p * 4;
    const rgb: [number, number, number] = [srcRgb8[i3], srcRgb8[i3 + 1], srcRgb8[i3 + 2]];
    const target = transformBuiltinRgbBytes(...rgb, srcId, dstId, intent);
    lutData.set(transformBuiltinRgbBytes(...target, dstId, displayId,
      params.simulatePaperColor ? 'absolute-colorimetric' : 'relative-colorimetric'), i4);
    if (params.computeGamutCheck) {
      const linear = rgb.map(v => decodeTrcChannel(v / 255, src.trc)) as typeof rgb;
      if (mulMat3Vec(matrix, linear).some(v => v < -1e-4 || v > 1.0001)) {
        lutData[i4 + 3] = 255;
        oogCount++;
      }
    }
  }

  return {
    size: N,
    data: lutData,
    outOfGamutPct: (oogCount / totalEntries) * 100,
    usedLittleCms: false,
  };
}

/**
 * Estimates percentage of non-transparent pixels in `srcRgba` whose chromaticity falls outside
 * `dstSpec` gamut relative to `srcSpec`.
 */
export async function estimateBufferOutOfGamutPct(
  srcRgba: Uint8ClampedArray,
  width: number,
  height: number,
  srcSpec: ProfileSpec,
  dstSpec: ProfileSpec,
  options: TransformColorOptions = {}
): Promise<number> {
  const pixelCount = Math.max(0, width * height);
  if (pixelCount === 0 || sameColorProfile(srcSpec, dstSpec)) return 0;

  const lcms = await getLcmsInstance();
  if (!lcms) return 0;

  let srcH = 0;
  let dstH = 0;
  let xformA = 0;
  let xformB = 0;
  try {
    const openedSrc = openProfileFromSpec(lcms, srcSpec);
    srcH = openedSrc.handle;
    const openedDst = openProfileFromSpec(lcms, dstSpec);
    dstH = openedDst.handle;
    if (!srcH || !dstH) return 0;

    // Sample up to ~20,000 opaque pixels for sub-5ms speed
    const stride = Math.max(1, Math.floor(pixelCount / 20000));
    const sampledIndices: number[] = [];
    for (let p = 0; p < pixelCount; p += stride) {
      if (srcRgba[p * 4 + 3] > 0) sampledIndices.push(p);
    }
    if (sampledIndices.length === 0) return 0;

    const sampleRgb = new Uint8Array(sampledIndices.length * 3);
    for (let k = 0; k < sampledIndices.length; k++) {
      const i4 = sampledIndices[k] * 4;
      const i3 = k * 3;
      sampleRgb[i3] = srcRgba[i4];
      sampleRgb[i3 + 1] = srcRgba[i4 + 1];
      sampleRgb[i3 + 2] = srcRgba[i4 + 2];
    }

    const baseFlags =
      LCMS.cmsFLAGS_HIGHRESPRECALC |
      LCMS.cmsFLAGS_SOFTPROOFING |
      ((options.blackPointCompensation ?? true) ? LCMS.cmsFLAGS_BLACKPOINTCOMPENSATION : 0);
    const intentCode = mapRenderingIntentToLcms(options.intent ?? 'relative-colorimetric');

    xformA = lcms.cmsCreateProofingTransform(
      srcH,
      LCMS.TYPE_RGB_8,
      srcH,
      LCMS.TYPE_RGB_8,
      dstH,
      intentCode,
      LCMS.INTENT_RELATIVE_COLORIMETRIC,
      baseFlags
    );

    xformB = lcms.cmsCreateProofingTransform(
      srcH,
      LCMS.TYPE_RGB_8,
      srcH,
      LCMS.TYPE_RGB_8,
      dstH,
      intentCode,
      LCMS.INTENT_RELATIVE_COLORIMETRIC,
      baseFlags | LCMS.cmsFLAGS_GAMUTCHECK
    );
    if (!xformA || !xformB) return 0;

    const outColor = lcms.cmsDoTransform(xformA, sampleRgb, sampledIndices.length) as Uint8Array;
    const outAlarm = lcms.cmsDoTransform(xformB, sampleRgb, sampledIndices.length) as Uint8Array;
    let oog = 0;
    for (let k = 0; k < sampledIndices.length; k++) {
      const i3 = k * 3;
      if (
        outAlarm[i3] !== outColor[i3] ||
        outAlarm[i3 + 1] !== outColor[i3 + 1] ||
        outAlarm[i3 + 2] !== outColor[i3 + 2]
      ) {
        oog++;
      }
    }
    return Math.round(((oog / sampledIndices.length) * 100) * 10) / 10;
  } catch {
    return 0;
  } finally {
    if (xformA) try { lcms.cmsDeleteTransform(xformA); } catch {}
    if (xformB) try { lcms.cmsDeleteTransform(xformB); } catch {}
    if (srcH) try { lcms.cmsCloseProfile(srcH); } catch {}
    if (dstH) try { lcms.cmsCloseProfile(dstH); } catch {}
  }
}

// Photoshop's Color Lookup adjustments may embed an RGB-to-RGB ICC device link.
// Sample it once on import so rendering does not depend on the original preset path.
export async function sampleRgbDeviceLink(bytes: Uint8Array, edge: number) {
  if (bytes.length < 132 || String.fromCharCode(...bytes.subarray(12, 24)) !== 'linkRGB RGB ') return;
  const lcms = await getLcmsInstance();
  if (!lcms) return;
  let profile = 0,
    transform = 0;
  try {
    profile = lcms.cmsOpenProfileFromMem(bytes, bytes.length);
    if (!profile) return;
    transform = lcms.cmsCreateTransform(
      profile,
      LCMS.TYPE_RGB_8,
      0,
      LCMS.TYPE_RGB_8,
      LCMS.INTENT_PERCEPTUAL,
      LCMS.cmsFLAGS_NOOPTIMIZE
    );
    if (!transform) return;
    const rgb = new Uint8Array(edge ** 3 * 3);
    for (let i = 0; i < edge ** 3; i++) {
      for (let c = 0; c < 3; c++)
        rgb[i * 3 + c] = Math.round(((Math.floor(i / edge ** c) % edge) * 255) / (edge - 1));
    }
    return new Uint8Array(lcms.cmsDoTransform(transform, rgb, edge ** 3) as Uint8Array);
  } finally {
    if (transform) lcms.cmsDeleteTransform(transform);
    if (profile) lcms.cmsCloseProfile(profile);
  }
}
