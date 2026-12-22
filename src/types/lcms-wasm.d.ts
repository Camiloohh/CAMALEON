declare module 'lcms-wasm' {
  export interface LcmsWasmModule {
    cmsOpenProfileFromMem(data: Uint8Array, length: number): number;
    cmsCloseProfile(profileHandle: number): boolean;
    cmsCreate_sRGBProfile(): number;
    cmsCreateXYZProfile(): number;
    cmsCreateLab4Profile(whitePoint?: unknown): number;
    cmsGetColorSpace(profileHandle: number): number;
    cmsGetColorSpaceASCII(profileHandle: number): string;
    cmsGetHeaderRenderingIntent(profileHandle: number): number;
    cmsGetProfileInfoASCII(
      profileHandle: number,
      infoType: number,
      languageCode: string,
      countryCode: string
    ): string;
    cmsCreateTransform(
      inputProfile: number,
      inputFormat: number,
      outputProfile: number,
      outputFormat: number,
      intent: number,
      flags: number
    ): number;
    cmsCreateProofingTransform(
      inputProfile: number,
      inputFormat: number,
      outputProfile: number,
      outputFormat: number,
      proofingProfile: number,
      intent: number,
      proofingIntent: number,
      flags: number
    ): number;
    cmsDeleteTransform(transformHandle: number): void;
    cmsDoTransform(
      transformHandle: number,
      inputBuffer: ArrayBufferView,
      pixelCount: number
    ): ArrayBufferView;
  }

  export default function instantiateLcms(moduleOverrides?: {
    locateFile?: (path: string, prefix?: string) => string;
  }): Promise<LcmsWasmModule>;
}

declare module 'lcms-wasm/lib/constants.js' {
  export const TYPE_RGB_8: number;
  export const TYPE_RGB_16: number;
  export const TYPE_GRAY_16: number;
  export const TYPE_RGBA_8: number;
  export const INTENT_PERCEPTUAL: number;
  export const INTENT_RELATIVE_COLORIMETRIC: number;
  export const INTENT_SATURATION: number;
  export const INTENT_ABSOLUTE_COLORIMETRIC: number;
  export const cmsFLAGS_NOOPTIMIZE: number;
  export const cmsFLAGS_HIGHRESPRECALC: number;
  export const cmsFLAGS_BLACKPOINTCOMPENSATION: number;
  export const cmsFLAGS_GAMUTCHECK: number;
  export const cmsFLAGS_SOFTPROOFING: number;
  export const cmsInfoDescription: number;
  export const cmsSigRgbData: number;
  export const cmsSigCmykData: number;
  export const cmsSigGrayData: number;
  export const cmsSigLabData: number;
}

declare module 'lcms-wasm/dist/lcms.wasm?url' {
  const src: string;
  export default src;
}
