import type { DetectedImageColorSpace } from '../imageColorManagement';

export type BuiltinColorProfileId =
  | 'srgb'
  | 'display-p3'
  | 'adobe-rgb'
  | 'prophoto-rgb'
  | 'rec709';

export type ColorProfileId = BuiltinColorProfileId | 'untagged' | string;

export type RenderingIntent =
  | 'perceptual'
  | 'relative-colorimetric'
  | 'saturation'
  | 'absolute-colorimetric';

export type BlendColorPolicy = 'srgb-companded' | 'linear-rgb';

export type RgbImportPolicy = 'preserve-embedded' | 'convert-to-working';

export type MissingProfilePolicy = 'treat-as-srgb' | 'treat-as-working' | 'ask';

export type CicpBt709Treatment = 'srgb-compatible' | 'strict-bt709';

export type ViewColorMode =
  | 'managed'
  | 'soft-proof'
  | 'gamut-warning'
  | 'unmanaged-raw';

export type EyedropperSampleTarget = 'composited' | 'layer-original';

export type ProfileImportDecision =
  | 'convert-to-working'
  | 'keep-embedded'
  | 'assign-srgb'
  | 'cancel';

export interface CustomIccProfileRecord {
  id: string;
  name: string;
  description: string;
  colorSpace: 'RGB' | 'CMYK' | 'GRAY' | 'LAB' | 'OTHER';
  renderingIntent: number;
  base64: string;
  bytesLength: number;
  uploadedAt: number;
}

export interface SoftProofConfig {
  enabled: boolean;
  profileId: ColorProfileId;
  customProfileName?: string;
  customIccBase64?: string;
  customProfileColorSpace?: CustomIccProfileRecord['colorSpace'];
  intent: RenderingIntent;
  blackPointCompensation: boolean;
  simulatePaperColor: boolean;
  gamutWarningEnabled: boolean;
  gamutWarningColor: string;
  colorVisionSimulation?: import('./colorProofing').ColorVisionSimulation;
}

export interface ColorManagementSettings {
  workingRgbProfile: ColorProfileId;
  workingProfileName?: string;
  workingCustomIccBase64?: string;
  blendColorPolicy: BlendColorPolicy;
  rgbImportPolicy: RgbImportPolicy;
  missingProfilePolicy: MissingProfilePolicy;
  cicpBt709Treatment: CicpBt709Treatment;
  askOnProfileMismatch: boolean;
  warnOnMissingProfile: boolean;
  renderingIntent: RenderingIntent;
  blackPointCompensation: boolean;
  softProof: SoftProofConfig;
  compareOriginal: boolean;
  viewColorMode: ViewColorMode;
  eyedropperTarget: EyedropperSampleTarget;
  customProfiles: CustomIccProfileRecord[];
}

export type LayerColorProfileStatus =
  | 'matched'
  | 'converted'
  | 'preserved-embedded'
  | 'missing-assigned-srgb'
  | 'cmyk-converted'
  | 'incompatible';

export interface LayerColorProfileInfo {
  cameraInput?: import('../codecs/rawDecoder').CameraInput;
  cameraExif?: import('../cameraExif').CameraExif;
  assignedProfileId: ColorProfileId;
  profileName: string;
  embeddedProfileName?: string;
  embeddedIccBase64?: string;
  /** Active profile after assigning or converting. Embedded bytes describe the original. */
  assignedIccBase64?: string;
  detectedSpace: DetectedImageColorSpace;
  status: LayerColorProfileStatus;
  sourceColorModel?: 'RGB' | 'CMYK' | 'GRAY' | 'CICP';
  isMissingProfile?: boolean;
  isIncompatible?: boolean;
  appliedTransformLabel?: string;
  cicpSummary?: string;
  warningMessage?: string;
}

export interface ColorDriftReport {
  sampleCount: number;
  meanDeltaE2000: number;
  maxDeltaE2000: number;
  p95DeltaE2000: number;
  meanDeltaL: number;
  meanChannelDiff: [number, number, number];
  maxChannelDiff: [number, number, number];
  midtoneGammaRatio: number;
  contrastRatio: number;
  identicalPixelPct: number;
  outOfGamutPct: number;
  diagnosedCause: string;
}

export interface ProfileSpec {
  id: ColorProfileId;
  name?: string;
  iccBytes?: Uint8Array | null;
}

export interface TransformColorOptions {
  intent?: RenderingIntent;
  blackPointCompensation?: boolean;
  cicpBt709Treatment?: CicpBt709Treatment;
}
