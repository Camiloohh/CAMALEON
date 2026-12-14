import type instantiateLcms from 'lcms-wasm';
import * as LCMS from 'lcms-wasm/lib/constants.js';
import {
  buildStandardIccProfileBytes,
  normalizeBuiltinProfileId,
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
  if (spec.iccBytes && spec.iccBytes.length >= 128) {
    const h = lcms.cmsOpenProfileFromMem(spec.iccBytes, spec.iccBytes.length);
    if (h) {
      const cs = lcmsColorSpaceToString(lcms.cmsGetColorSpace(h));
      return { handle: h, colorSpace: cs };
    }
  }
  const norm = normalizeBuiltinProfileId(spec.id);
  if (norm === 'srgb') {
    const h = lcms.cmsCreate_sRGBProfile();
    if (h) return { handle: h, colorSpace: 'RGB' };
  }
  const bytes = buildStandardIccProfileBytes(norm);
  const h = lcms.cmsOpenProfileFromMem(bytes, bytes.length);
  return { handle: h, colorSpace: 'RGB' };
}

function isSameBuiltinSpec(a: ProfileSpec, b: ProfileSpec): boolean {
  if (a.iccBytes && a.iccBytes.length > 0) return false;
  if (b.iccBytes && b.iccBytes.length > 0) return false;
  return normalizeBuiltinProfileId(a.id) === normalizeBuiltinProfileId(b.id);
}

/**
 * Separates RGB from straight Alpha, transforms strictly via 3-channel RGB (`TYPE_RGB_16`)
 * inside LittleCMS (avoiding lcms-wasm's upstream `T_EXTRA(inputFormat)` channel bug),
 * then re-attaches original alpha untouched.
 */
export async function transformRgbaBuffer(
  srcRgba: Uint8ClampedArray,
  width: number,
  height: number,
  srcSpec: ProfileSpec,
  dstSpec: ProfileSpec,
  options: TransformColorOptions = {}
): Promise<Uint8ClampedArray> {
  const pixelCount = Math.max(0, width * height);
  if (pixelCount === 0 || srcRgba.length < pixelCount * 4) {
    return new Uint8ClampedArray(srcRgba);
  }

  // Exact fast-path identity: never distort pixel bytes when source == destination profile
  if (isSameBuiltinSpec(srcSpec, dstSpec)) {
    const srcNorm = normalizeBuiltinProfileId(srcSpec.id);
    if (
      srcNorm !== 'rec709' ||
      options.cicpBt709Treatment !== 'strict-bt709'
    ) {
      return new Uint8ClampedArray(srcRgba);
    }
  }

  const intent: RenderingIntent = options.intent ?? 'relative-colorimetric';
  const useBpc = options.blackPointCompensation ?? true;
  const lcms = await getLcmsInstance();

  if (lcms) {
    let srcHandle = 0;
    let dstHandle = 0;
    let xform = 0;
    try {
      const openedSrc = openProfileFromSpec(lcms, srcSpec);
      const openedDst = openProfileFromSpec(lcms, dstSpec);
      srcHandle = openedSrc.handle;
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
          const out = new Uint8ClampedArray(pixelCount * 4);
          const CHUNK_PIXELS = 65536;
          const srcRgb16 = new Uint16Array(Math.min(pixelCount, CHUNK_PIXELS) * 3);

          for (let start = 0; start < pixelCount; start += CHUNK_PIXELS) {
            const count = Math.min(CHUNK_PIXELS, pixelCount - start);
            const slice = count === CHUNK_PIXELS ? srcRgb16 : srcRgb16.subarray(0, count * 3);
            for (let p = 0; p < count; p++) {
              const sIdx = (start + p) * 4;
              const dIdx = p * 3;
              slice[dIdx] = srcRgba[sIdx] * 257;
              slice[dIdx + 1] = srcRgba[sIdx + 1] * 257;
              slice[dIdx + 2] = srcRgba[sIdx + 2] * 257;
            }
            const dstRgb16 = lcms.cmsDoTransform(xform, slice, count) as Uint16Array;
            for (let p = 0; p < count; p++) {
              const sIdx = (start + p) * 4;
              const dIdx = p * 3;
              const a = srcRgba[sIdx + 3];
              out[sIdx] = Math.min(255, Math.round(dstRgb16[dIdx] / 257));
              out[sIdx + 1] = Math.min(255, Math.round(dstRgb16[dIdx + 1] / 257));
              out[sIdx + 2] = Math.min(255, Math.round(dstRgb16[dIdx + 2] / 257));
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
          const out = new Uint8ClampedArray(pixelCount * 4);
          const gray16 = new Uint16Array(pixelCount);
          for (let p = 0; p < pixelCount; p++) {
            const sIdx = p * 4;
            const lum = Math.round(0.2126 * srcRgba[sIdx] + 0.7152 * srcRgba[sIdx + 1] + 0.0722 * srcRgba[sIdx + 2]);
            gray16[p] = lum * 257;
          }
          const dstRgb16 = lcms.cmsDoTransform(xform, gray16, pixelCount) as Uint16Array;
          for (let p = 0; p < pixelCount; p++) {
            const sIdx = p * 4;
            const dIdx = p * 3;
            out[sIdx] = Math.min(255, Math.round(dstRgb16[dIdx] / 257));
            out[sIdx + 1] = Math.min(255, Math.round(dstRgb16[dIdx + 1] / 257));
            out[sIdx + 2] = Math.min(255, Math.round(dstRgb16[dIdx + 2] / 257));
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
  const srcBuiltin: BuiltinColorProfileId = normalizeBuiltinProfileId(srcSpec.id);
  const dstBuiltin: BuiltinColorProfileId = normalizeBuiltinProfileId(dstSpec.id);
  if (srcBuiltin === dstBuiltin) {
    return new Uint8ClampedArray(srcRgba);
  }
  const out = new Uint8ClampedArray(pixelCount * 4);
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

      if (workH && dispH) {
        if (proofH) {
          colorXform = lcms.cmsCreateProofingTransform(
            workH,
            LCMS.TYPE_RGB_8,
            dispH,
            LCMS.TYPE_RGB_8,
            proofH,
            mapRenderingIntentToLcms(intent),
            LCMS.INTENT_RELATIVE_COLORIMETRIC,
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
              LCMS.INTENT_RELATIVE_COLORIMETRIC,
              baseFlags | LCMS.cmsFLAGS_SOFTPROOFING
            );
            alarmXformB = lcms.cmsCreateProofingTransform(
              workH,
              LCMS.TYPE_RGB_8,
              dispH,
              LCMS.TYPE_RGB_8,
              targetGamutH,
              mapRenderingIntentToLcms(intent),
              LCMS.INTENT_RELATIVE_COLORIMETRIC,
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
  const srcId = normalizeBuiltinProfileId(params.workingSpec.id);
  const dstId = normalizeBuiltinProfileId(params.proofSpec?.id || params.displaySpec.id);
  let oogCount = 0;
  for (let p = 0; p < totalEntries; p++) {
    const i3 = p * 3;
    const i4 = p * 4;
    const [r, g, b] = transformBuiltinRgbBytes(
      srcRgb8[i3],
      srcRgb8[i3 + 1],
      srcRgb8[i3 + 2],
      srcId,
      dstId,
      intent
    );
    lutData[i4] = r;
    lutData[i4 + 1] = g;
    lutData[i4 + 2] = b;
    lutData[i4 + 3] = 0;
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
  if (pixelCount === 0 || isSameBuiltinSpec(srcSpec, dstSpec)) return 0;

  const lcms = await getLcmsInstance();
  if (!lcms) return 0;

  let srcH = 0;
  let dstH = 0;
  let xformA = 0;
  let xformB = 0;
  try {
    const openedSrc = openProfileFromSpec(lcms, srcSpec);
    const openedDst = openProfileFromSpec(lcms, dstSpec);
    srcH = openedSrc.handle;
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
