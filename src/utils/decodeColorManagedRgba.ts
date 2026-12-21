/**
 * Color-managed straight-alpha raster decoding for imported and embedded images.
 *
 * Root cause fix:
 * Previously, Chromium decoded PNGs with `colorSpaceConversion: 'default'` +
 * `UNPACK_COLORSPACE_CONVERSION_WEBGL = BROWSER_DEFAULT_WEBGL`, causing Skia to interpret
 * BT.709 `cICP=[1,1,0,1]` with BT.1886/BT.709 transfer + sRGB re-encoding and crush shadows
 * (`[76,52,25] -> [66,41,12]`), and causing implicit unmanaged browser conversions.
 *
 * Now we ALWAYS decode raw pixel bytes using `colorSpaceConversion: 'none'` and
 * `UNPACK_COLORSPACE_CONVERSION_WEBGL = gl.NONE`, inspect exact ICC/CICP/gAMA metadata,
 * and apply Camaleon's deterministic LittleCMS / colorimetric transform into the target
 * working profile.
 */
import { readCameraExif } from './cameraExif';
import {
  EncodedImageColorMetadata,
  WorkingColorSpace,
  formatDetectedColorProfileLabel,
  get2DContextWithColorSpace,
  inspectEncodedImageColorMetadataAsync,
  inspectIccProfile,
} from './imageColorManagement';
import {
  getProfileDisplayName,
} from './colorManagement/iccProfiles';
import { transformRgbaBuffer, sameColorProfile } from './colorManagement/lcmsService';
import { uint8ArrayToBase64 } from './colorManagement/colorSettingsStore';
import type {
  CicpBt709Treatment,
  ColorProfileId,
  LayerColorProfileInfo,
  MissingProfilePolicy,
  ProfileSpec,
  RenderingIntent,
  RgbImportPolicy,
} from './colorManagement/types';

export interface DecodeColorOptions {
  workingProfile?: ColorProfileId;
  workingProfileName?: string;
  targetIccBytes?: Uint8Array | null;
  rgbImportPolicy?: RgbImportPolicy;
  missingProfilePolicy?: MissingProfilePolicy;
  cicpBt709Treatment?: CicpBt709Treatment;
  intent?: RenderingIntent;
  blackPointCompensation?: boolean;
  skipColorConversion?: boolean;
  deferMismatch?: boolean;
  deferMissing?: boolean;
  /** Optional override used after user resolves a profile mismatch dialog */
  overrideSourceProfileId?: ColorProfileId;
}

export interface DecodedColorManagedResult {
  sampleProfile?: ColorProfileId;
  samples?: import('../engine/highPrecision').Samples;
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
  metadata: EncodedImageColorMetadata;
  layerColorInfo: LayerColorProfileInfo;
  isProfileMismatch: boolean;
  isMissingProfile: boolean;
  detectedSourceProfileId: ColorProfileId;
}

function createScratchCanvas(w: number, h: number): HTMLCanvasElement | OffscreenCanvas {
  if (typeof OffscreenCanvas !== 'undefined') {
    return new OffscreenCanvas(w, h);
  }
  if (typeof window !== 'undefined' && window.document) {
    const c = window.document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }
  throw new Error('No 2D/Offscreen canvas available for image decoding');
}

/**
 * Extracts raw straight-alpha pixel bytes from an ImageBitmap (decoded with colorSpaceConversion:'none')
 * without allowing WebGL or Skia to perform implicit ICC/CICP color conversion.
 */
function tryWebglRawReadback(
  bitmap: ImageBitmap,
  w: number,
  h: number
): Uint8ClampedArray | null {
  try {
    const canvas = createScratchCanvas(w, h);
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: false,
      antialias: false,
      depth: false,
      stencil: false,
    }) as WebGL2RenderingContext | null;
    if (!gl) return null;

    const tex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!tex || !fbo) {
      if (tex) gl.deleteTexture(tex);
      if (fbo) gl.deleteFramebuffer(fbo);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return null;
    }

    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    // CRITICAL: Keep gl.NONE so WebGL does not re-convert colors implicitly
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return null;
    }

    const raw = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, raw);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
    gl.getExtension('WEBGL_lose_context')?.loseContext();

    return new Uint8ClampedArray(raw.buffer);
  } catch {
    return null;
  }
}

export function resolveEffectiveSourceProfileId(
  meta: EncodedImageColorMetadata,
  options: Pick<DecodeColorOptions, 'workingProfile' | 'missingProfilePolicy' | 'cicpBt709Treatment' | 'overrideSourceProfileId'>
): {
  sourceProfileId: ColorProfileId;
  isMissingProfile: boolean;
  isIncompatible: boolean;
  cicpSummary?: string;
} {
  if (options.overrideSourceProfileId) {
    return {
      sourceProfileId: options.overrideSourceProfileId,
      isMissingProfile: false,
      isIncompatible: false,
    };
  }

  let cicpSummary: string | undefined;
  if (meta.cicp) {
    cicpSummary = `cICP [${meta.cicp.colorPrimaries}, ${meta.cicp.transferCharacteristics}, ${meta.cicp.matrixCoefficients}, ${meta.cicp.videoFullRange ? 'Full' : 'Limited'}]`;
  }

  // CMYK JPEGs are already browser-decoded into sRGB by ImageBitmap unless raw CMYK bytes exist
  if (meta.isCmyk) {
    return {
      sourceProfileId: 'srgb',
      isMissingProfile: false,
      isIncompatible: true,
      cicpSummary,
    };
  }

  if (meta.hasEmbeddedIcc) {
    if (meta.detectedSpace === 'display-p3') return { sourceProfileId: 'display-p3', isMissingProfile: false, isIncompatible: false, cicpSummary };
    if (meta.detectedSpace === 'adobe-rgb') return { sourceProfileId: 'adobe-rgb', isMissingProfile: false, isIncompatible: false, cicpSummary };
    if (meta.detectedSpace === 'prophoto-rgb') return { sourceProfileId: 'prophoto-rgb', isMissingProfile: false, isIncompatible: false, cicpSummary };
    if (meta.detectedSpace === 'srgb') return { sourceProfileId: 'srgb', isMissingProfile: false, isIncompatible: false, cicpSummary };
    if (meta.detectedSpace === 'grayscale') return { sourceProfileId: 'srgb', isMissingProfile: false, isIncompatible: false, cicpSummary };
    return {
      sourceProfileId: meta.profileName || 'embedded-icc',
      isMissingProfile: false,
      isIncompatible: meta.detectedSpace === 'rec2020',
      cicpSummary,
    };
  }

  if (meta.cicp) {
    const { colorPrimaries, transferCharacteristics } = meta.cicp;
    // BT.709 primaries (1) & transfer (1) -> treat as sRGB-compatible unless strict-bt709 requested
    if (colorPrimaries === 1 && (transferCharacteristics === 1 || transferCharacteristics === 13)) {
      const treatAs =
        options.cicpBt709Treatment === 'strict-bt709' && transferCharacteristics === 1
          ? 'rec709'
          : 'srgb';
      return {
        sourceProfileId: treatAs,
        isMissingProfile: false,
        isIncompatible: false,
        cicpSummary,
      };
    }
    if (colorPrimaries === 12 || colorPrimaries === 11) {
      return {
        sourceProfileId: 'display-p3',
        isMissingProfile: false,
        isIncompatible: false,
        cicpSummary,
      };
    }
    if (meta.detectedSpace === 'hdr-cicp' || meta.detectedSpace === 'rec2020') {
      return {
        sourceProfileId: 'display-p3',
        isMissingProfile: false,
        isIncompatible: true,
        cicpSummary,
      };
    }
  }

  if (meta.detectedSpace === 'srgb') {
    return { sourceProfileId: 'srgb', isMissingProfile: false, isIncompatible: false, cicpSummary };
  }

  // Untagged image (no iCCP, no sRGB, no cICP)
  const fallbackProfile: ColorProfileId =
    options.missingProfilePolicy === 'treat-as-working'
      ? (options.workingProfile ?? 'srgb')
      : 'srgb';

  return {
    sourceProfileId: fallbackProfile,
    isMissingProfile: true,
    isIncompatible: false,
    cicpSummary,
  };
}

/**
 * Pure color-conversion step on an already-decoded raw RGBA pixel buffer, usable in both
 * Browser/WebGL and Node unit tests cleanly.
 */
export async function applyColorManagementPolicyToRawRgba(
  rawRgba: Uint8ClampedArray,
  width: number,
  height: number,
  meta: EncodedImageColorMetadata,
  options: DecodeColorOptions = {},
  samples?: DecodedColorManagedResult['samples']
): Promise<DecodedColorManagedResult> {
  const targetProfile: ColorProfileId = options.workingProfile ?? 'srgb';
  const targetName = getProfileDisplayName(targetProfile, options.workingProfileName);
  const {
    sourceProfileId,
    isMissingProfile,
    isIncompatible,
    cicpSummary,
  } = resolveEffectiveSourceProfileId(meta, options);

  const sourceIcc = options.overrideSourceProfileId || meta.isCmyk ? null
    : isMissingProfile && options.missingProfilePolicy === 'treat-as-working'
    ? options.targetIccBytes : meta.embeddedIccBytes;
  const different = !sameColorProfile(
    { id: sourceProfileId, iccBytes: sourceIcc },
    { id: targetProfile, iccBytes: options.targetIccBytes }
  );
  const isProfileMismatch = !isMissingProfile && different;
  const importPolicy: RgbImportPolicy = options.rgbImportPolicy ?? 'convert-to-working';
  const deferred = (isProfileMismatch && options.deferMismatch) || (isMissingProfile && options.deferMissing);
  const shouldConvert = !deferred && !options.skipColorConversion && importPolicy === 'convert-to-working' && different;

  let sampleProfile = sourceProfileId;
  let outRgba = rawRgba;
  let status: LayerColorProfileInfo['status'] = 'matched';
  let assignedProfileId: ColorProfileId = targetProfile;
  let assignedProfileName = targetName;
  let appliedTransformLabel = `Sin conversión (${targetName})`;

  if (meta.isCmyk) {
    status = 'cmyk-converted';
    assignedProfileId = 'srgb';
    assignedProfileName = 'sRGB (convertido desde CMYK)';
    appliedTransformLabel = 'CMYK decodificado a sRGB por navegador';
    if (shouldConvert) {
      outRgba = await transformRgbaBuffer(
        rawRgba,
        width,
        height,
        { id: 'srgb' },
        { id: targetProfile, iccBytes: options.targetIccBytes },
        {
          intent: options.intent ?? 'relative-colorimetric',
          blackPointCompensation: options.blackPointCompensation ?? true,
          cicpBt709Treatment: options.cicpBt709Treatment,
        }
      );
      assignedProfileId = targetProfile;
      assignedProfileName = targetName;
      appliedTransformLabel = `CMYK -> sRGB -> ${targetName}`;
    }
  } else if (shouldConvert) {
    const srcSpec: ProfileSpec = {
      id: sourceProfileId,
      name: meta.profileName || formatDetectedColorProfileLabel(meta),
      iccBytes: sourceIcc,
    };
    const dstSpec: ProfileSpec = {
      id: targetProfile,
      name: targetName,
      iccBytes: options.targetIccBytes ?? null,
    };
    const settings = {
      intent: options.intent ?? 'relative-colorimetric',
      blackPointCompensation: options.blackPointCompensation ?? true,
      cicpBt709Treatment: options.cicpBt709Treatment,
    };
    if (samples instanceof Uint16Array) {
      samples = await transformRgbaBuffer(samples, width, height, srcSpec, dstSpec, settings);
      sampleProfile = targetProfile;
      outRgba = new Uint8ClampedArray(samples.length);
      for (let i = 0; i < samples.length; i++) outRgba[i] = samples[i] / 257;
    } else {
      outRgba = await transformRgbaBuffer(rawRgba, width, height, srcSpec, dstSpec, settings);
    }
    status = 'converted';
    assignedProfileId = targetProfile;
    assignedProfileName = targetName;
    appliedTransformLabel = `${srcSpec.name} → ${targetName}`;
  } else if (isProfileMismatch) {
    status = 'preserved-embedded';
    assignedProfileId = sourceProfileId;
    assignedProfileName = (!options.overrideSourceProfileId && meta.profileName) || getProfileDisplayName(sourceProfileId);
    appliedTransformLabel = `Conservado perfil incrustado (${assignedProfileName})`;
  } else if (isMissingProfile) {
    status = 'missing-assigned-srgb';
    assignedProfileId = sourceProfileId;
    assignedProfileName = getProfileDisplayName(sourceProfileId);
    appliedTransformLabel = `Sin perfil → asignado ${assignedProfileName}`;
  } else if (isIncompatible) {
    status = 'incompatible';
    assignedProfileId = sourceProfileId;
    assignedProfileName = meta.profileName || formatDetectedColorProfileLabel(meta);
    appliedTransformLabel = `Perfil especial/HDR (${assignedProfileName})`;
  }

  const layerColorInfo: LayerColorProfileInfo = {
    cameraExif: meta.cameraExif,
    assignedProfileId,
    profileName: assignedProfileName,
    embeddedProfileName: meta.profileName || (meta.hasEmbeddedIcc ? formatDetectedColorProfileLabel(meta) : undefined),
    assignedIccBase64: shouldConvert && options.targetIccBytes ? uint8ArrayToBase64(options.targetIccBytes) : undefined,
    embeddedIccBase64:
      !options.overrideSourceProfileId && meta.embeddedIccBytes && meta.embeddedIccBytes.length >= 128 && meta.embeddedIccBytes.length <= 8 * 1024 * 1024
        ? uint8ArrayToBase64(meta.embeddedIccBytes)
        : undefined,
    detectedSpace: meta.detectedSpace,
    status,
    sourceColorModel: meta.isCmyk
      ? 'CMYK'
      : meta.detectedSpace === 'grayscale'
      ? 'GRAY'
      : meta.cicp
      ? 'CICP'
      : 'RGB',
    isMissingProfile,
    isIncompatible,
    appliedTransformLabel,
    cicpSummary,
    warningMessage: isIncompatible
      ? `Espacio origen ${formatDetectedColorProfileLabel(meta)} requiere conversión o revisión de gama.`
      : isMissingProfile
      ? 'Sin perfil ICC. Interpretado como ' + getProfileDisplayName(sourceProfileId) + '.'
      : undefined,
  };

  return {
    ...(samples ? { samples, sampleProfile } : {}),
    rgba: outRgba,
    width,
    height,
    metadata: meta,
    layerColorInfo,
    isProfileMismatch,
    isMissingProfile,
    detectedSourceProfileId: sourceProfileId,
  };
}

export async function decodeImageBlobWithColorAudit(
  blob: Blob,
  targetWidth: number,
  targetHeight: number,
  options: DecodeColorOptions = {}
): Promise<DecodedColorManagedResult> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const sig = bytes.length >= 4 ? new DataView(bytes.buffer).getUint32(0) : 0;
  if (sig === 0x762f3101 && !targetWidth && !targetHeight) {
    const { decodeExr } = await import('./codecs/exrCodec');
    const exr = decodeExr(bytes);
    const result = await applyColorManagementPolicyToRawRgba(
      exr.rgba8,
      exr.width,
      exr.height,
      {
        ...(await inspectEncodedImageColorMetadataAsync(bytes)),
        bitDepth: exr.pixelType === 'float' ? 32 : 16,
        detectedSpace: 'srgb',
        profileName: 'OpenEXR · Lineal',
      },
      options
    );
    return { ...result, samples: exr.linearRgba };
  }
  // Baseline TIFF is not decoded by createImageBitmap in most browsers.
  if (!targetWidth && !targetHeight && (sig === 0x49492a00 || sig === 0x4d4d002a)) {
    const { decodeTiff } = await import('./codecs/tiffCodec');
    const tiff = decodeTiff(bytes);
    const embeddedIccBytes = tiff.iccProfileBytes;
    const icc = embeddedIccBytes && inspectIccProfile(embeddedIccBytes);
    const decoded = await applyColorManagementPolicyToRawRgba(
      tiff.rgba8,
      tiff.width,
      tiff.height,
      {
        cameraExif: readCameraExif(bytes),
        format: 'unknown',
        bitDepth: tiff.bitDepth,
        numComponents: 4,
        isCmyk: false,
        adobeColorTransform: null,
        hasEmbeddedIcc: Boolean(embeddedIccBytes),
        embeddedIccBytes,
        profileName: icc?.description || null,
        detectedSpace: icc?.detectedSpace || 'untagged',
        isWideGamut: !!icc && icc.detectedSpace !== 'srgb',
        hasLegacyGamma: false,
        gammaValue: null,
        cicp: null,
      },
      options,
      tiff.linearRgba ?? tiff.rgba16
    );
    return decoded;
  }
  const meta = await inspectEncodedImageColorMetadataAsync(bytes);
  meta.cameraExif = readCameraExif(bytes);

  let bitmap: ImageBitmap;
  try {
    // CRITICAL: colorSpaceConversion:'none' prevents Chromium/Skia from pre-converting
    // BT.709 cICP=[1,1,0,1] or ICC profiles before our explicit color engine sees the pixels!
    bitmap = await createImageBitmap(blob, {
      premultiplyAlpha: 'none',
      colorSpaceConversion: 'none',
    });
  } catch {
    bitmap = await createImageBitmap(blob);
  }

  const w = Math.max(1, Math.round(targetWidth || bitmap.width));
  const h = Math.max(1, Math.round(targetHeight || bitmap.height));

  let rawRgba: Uint8ClampedArray | null = null;
  try {
    if (w === bitmap.width && h === bitmap.height) {
      rawRgba = tryWebglRawReadback(bitmap, w, h);
    }

    if (!rawRgba) {
      const canvas = createScratchCanvas(w, h);
      // Use srgb backing store when extracting non-color-converted bitmap bytes
      const ctx = get2DContextWithColorSpace(canvas as HTMLCanvasElement, 'srgb', {
        willReadFrequently: true,
      });
      if (!ctx) throw new Error('2D context unavailable for image decode');
      ctx.drawImage(bitmap, 0, 0, w, h);
      const imgData = ctx.getImageData(0, 0, w, h);
      rawRgba = new Uint8ClampedArray(imgData.data);
    }
  } finally {
    bitmap.close();
  }

  return applyColorManagementPolicyToRawRgba(rawRgba, w, h, meta, options);
}

/**
 * Backward-compatible entrypoint used by SurfaceStore / imageWorker / projectFile.
 */
export async function decodeImageBlobToColorManagedRgba(
  blob: Blob,
  targetWidth: number,
  targetHeight: number,
  workingSpaceOrOptions: WorkingColorSpace | DecodeColorOptions = 'srgb'
): Promise<Uint8ClampedArray> {
  const opts: DecodeColorOptions =
    typeof workingSpaceOrOptions === 'string'
      ? {
          workingProfile: workingSpaceOrOptions,
          rgbImportPolicy: 'convert-to-working',
        }
      : {
          rgbImportPolicy: 'convert-to-working',
          ...workingSpaceOrOptions,
        };
  const res = await decodeImageBlobWithColorAudit(blob, targetWidth, targetHeight, opts);
  return res.rgba;
}
