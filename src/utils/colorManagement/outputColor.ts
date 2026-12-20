import type { ExportColorOptions } from '../../engine/DocumentExporter';
import type { DocumentSettings } from '../../types/editor';
import type { ProfileSpec, RenderingIntent, ColorProfileId } from './types';
import { buildStandardIccProfileBytes, getProfileDisplayName, isBuiltinProfileId } from './iccProfiles';
import { resolveCustomProfileBytes } from './colorSettingsStore';
import { sameColorProfile, transformRgbaBuffer, estimateBufferOutOfGamutPct } from './lcmsService';

export async function convertForOutput(
  rgba: Uint8ClampedArray,
  outW: number,
  outH: number,
  doc: Pick<
    DocumentSettings,
    'colorSpace' | 'workingProfile' | 'workingProfileName' | 'workingCustomIccBase64'
  >,
  options: Omit<ExportColorOptions, 'format'>
) {
  const effectiveWorkingProfile: ColorProfileId =
    options.workingProfile || doc.workingProfile || doc.colorSpace || 'srgb';
  const effectiveOutputProfile: ColorProfileId = options.convertToSrgb
    ? 'srgb'
    : options.outputProfile || effectiveWorkingProfile;

  const workingSpec: ProfileSpec = {
    id: effectiveWorkingProfile,
    name: getProfileDisplayName(effectiveWorkingProfile, options.workingProfileName || doc.workingProfileName),
    iccBytes:
      options.workingIccBytes ??
      resolveCustomProfileBytes(
        effectiveWorkingProfile,
        [],
        effectiveWorkingProfile === doc.workingProfile ? doc.workingCustomIccBase64 : undefined
      ),
  };
  const outputSpec: ProfileSpec = {
    id: effectiveOutputProfile,
    name: getProfileDisplayName(
      effectiveOutputProfile,
      options.convertToSrgb ? undefined : options.outputProfileName
    ),
    iccBytes: options.convertToSrgb
      ? null
      : (options.customOutputIccBytes ??
        (effectiveOutputProfile === effectiveWorkingProfile ? workingSpec.iccBytes : null)),
  };

  const intent: RenderingIntent = options.intent ?? 'relative-colorimetric';
  const blackPointCompensation = options.blackPointCompensation ?? true;

  const needsTransform = !sameColorProfile(workingSpec, outputSpec);
  let outOfGamutPct = 0;
  let finalRgba = rgba;

  if (needsTransform) {
    outOfGamutPct = await estimateBufferOutOfGamutPct(rgba, outW, outH, workingSpec, outputSpec, {
      intent,
      blackPointCompensation,
    });
    const converted = await transformRgbaBuffer(rgba, outW, outH, workingSpec, outputSpec, {
      intent,
      blackPointCompensation,
    });
    finalRgba = converted;
  }

  const embedIcc = options.embedIccProfile ?? true;
  const iccBytes = embedIcc
    ? outputSpec.iccBytes && outputSpec.iccBytes.length >= 128
      ? outputSpec.iccBytes
      : isBuiltinProfileId(outputSpec.id)
        ? buildStandardIccProfileBytes(outputSpec.id)
        : null
    : null;

  return { finalRgba, outOfGamutPct, effectiveOutputProfile, outputSpec, iccBytes };
}
