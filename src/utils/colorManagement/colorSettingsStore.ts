import type { ColorManagementSettings, CustomIccProfileRecord, LayerColorProfileInfo } from './types';

const COLOR_SETTINGS_STORAGE_KEY = 'camaleon_color_management_settings_v1';

export const DEFAULT_COLOR_MANAGEMENT_SETTINGS: ColorManagementSettings = {
  workingRgbProfile: 'srgb',
  blendColorPolicy: 'srgb-companded',
  rgbImportPolicy: 'convert-to-working',
  missingProfilePolicy: 'treat-as-srgb',
  cicpBt709Treatment: 'srgb-compatible',
  askOnProfileMismatch: false,
  warnOnMissingProfile: true,
  renderingIntent: 'relative-colorimetric',
  blackPointCompensation: true,
  softProof: {
    enabled: false,
    profileId: 'srgb',
    intent: 'relative-colorimetric',
    blackPointCompensation: true,
    simulatePaperColor: false,
    gamutWarningEnabled: false,
    gamutWarningColor: '#ff00ff',
  },
  compareOriginal: false,
  viewColorMode: 'managed',
  eyedropperTarget: 'composited',
  customProfiles: [],
};

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array | null {
  if (!base64) return null;
  try {
    const bin = atob(base64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  } catch {
    return null;
  }
}

export function resolveCustomProfileBytes(
  profileId: string,
  customProfiles: CustomIccProfileRecord[] | undefined,
  inlineBase64?: string
): Uint8Array | null {
  if (inlineBase64) {
    return base64ToUint8Array(inlineBase64);
  }
  const found = customProfiles?.find(p => p.id === profileId);
  return found ? base64ToUint8Array(found.base64) : null;
}

export function resolveLayerIccBytes(
  info: LayerColorProfileInfo | undefined, working: string,
  custom: CustomIccProfileRecord[], workingIcc?: string
) {
  const id = info?.assignedProfileId || working;
  const converted = info?.status === 'converted' || info?.status === 'cmyk-converted';
  const inline = info?.assignedIccBase64 || (!converted && info?.embeddedIccBase64)
    || (id === working ? workingIcc : undefined);
  return resolveCustomProfileBytes(id, custom, inline);
}

export function loadColorManagementSettings(): ColorManagementSettings {
  if (typeof window === 'undefined' || !window.localStorage) {
    return {
      ...DEFAULT_COLOR_MANAGEMENT_SETTINGS,
      softProof: { ...DEFAULT_COLOR_MANAGEMENT_SETTINGS.softProof },
      customProfiles: [],
    };
  }
  try {
    const raw = window.localStorage.getItem(COLOR_SETTINGS_STORAGE_KEY);
    if (!raw) {
      return {
        ...DEFAULT_COLOR_MANAGEMENT_SETTINGS,
        softProof: { ...DEFAULT_COLOR_MANAGEMENT_SETTINGS.softProof },
        customProfiles: [],
      };
    }
    const parsed = JSON.parse(raw) as Partial<ColorManagementSettings>;
    return {
      ...DEFAULT_COLOR_MANAGEMENT_SETTINGS,
      ...parsed,
      // Always start session without sticky raw diagnostic or compare override unless explicitly set during session
      compareOriginal: false,
      viewColorMode: parsed.viewColorMode === 'soft-proof' || parsed.viewColorMode === 'gamut-warning' ? parsed.viewColorMode : 'managed',
      softProof: {
        ...DEFAULT_COLOR_MANAGEMENT_SETTINGS.softProof,
        ...(parsed.softProof || {}),
      },
      customProfiles: Array.isArray(parsed.customProfiles) ? parsed.customProfiles : [],
    };
  } catch {
    return {
      ...DEFAULT_COLOR_MANAGEMENT_SETTINGS,
      softProof: { ...DEFAULT_COLOR_MANAGEMENT_SETTINGS.softProof },
      customProfiles: [],
    };
  }
}

export function saveColorManagementSettings(settings: ColorManagementSettings): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(COLOR_SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Graceful no-op under storage quota limits
  }
}
