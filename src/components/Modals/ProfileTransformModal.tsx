import React, { useEffect, useState } from 'react';
import { ArrowRightLeft, GripHorizontal, Tag, X } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { StyledSelect } from '../Common/StyledSelect';
import {
  BUILTIN_PROFILE_OPTIONS,
  getProfileDisplayName,
} from '../../utils/colorManagement/iccProfiles';
import type {
  ColorManagementSettings,
  ColorProfileId,
  CustomIccProfileRecord,
  RenderingIntent,
} from '../../utils/colorManagement/types';
import type { DocumentSettings, Layer } from '../../types/editor';
import { useI18n } from '../../i18n/useI18n';

interface ProfileTransformModalProps {
  isOpen: boolean;
  mode: 'assign' | 'convert';
  onClose: () => void;
  document: DocumentSettings;
  activeLayer?: Layer;
  colorSettings: ColorManagementSettings;
  onConfirmAssign: (
    target: 'document' | 'layer',
    profileId: ColorProfileId,
    customRecord?: CustomIccProfileRecord
  ) => void;
  onConfirmConvert: (
    target: 'document' | 'layer',
    profileId: ColorProfileId,
    intent: RenderingIntent,
    blackPointCompensation: boolean,
    customRecord?: CustomIccProfileRecord
  ) => Promise<void> | void;
}

export const ProfileTransformModal: React.FC<ProfileTransformModalProps> = ({
  isOpen,
  mode,
  onClose,
  document,
  activeLayer,
  colorSettings,
  onConfirmAssign,
  onConfirmConvert,
}) => {
  const { tr } = useI18n();
  const canTargetLayer = Boolean(
    activeLayer && (activeLayer.type === 'raster' || activeLayer.type === 'smart_object')
  );
  const [target, setTarget] = useState<'document' | 'layer'>('document');
  const [profileId, setProfileId] = useState<ColorProfileId>(
    document.workingProfile || document.colorSpace || 'srgb'
  );
  const [intent, setIntent] = useState<RenderingIntent>(colorSettings.renderingIntent);
  const [blackPointCompensation, setBlackPointCompensation] = useState<boolean>(
    colorSettings.blackPointCompensation
  );
  const [error, setError] = useState('');
  const [isApplying, setIsApplying] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setError('');
      setTarget('document');
      setProfileId(document.workingProfile || document.colorSpace || 'srgb');
      setIntent(colorSettings.renderingIntent);
      setBlackPointCompensation(colorSettings.blackPointCompensation);
      setIsApplying(false);
    }
  }, [isOpen, document.workingProfile, document.colorSpace, colorSettings]);

  if (!isOpen) return null;

  const rgbCustomProfiles = (colorSettings.customProfiles || []).filter(p => p.colorSpace === 'RGB');
  const currentProfileLabel =
    target === 'layer' && activeLayer?.colorProfileInfo
      ? activeLayer.colorProfileInfo.profileName
      : getProfileDisplayName(
          document.workingProfile || document.colorSpace || 'srgb',
          document.workingProfileName
        );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const customRecord = rgbCustomProfiles.find(p => p.id === profileId);
    setError('');
    setIsApplying(true);
    try {
      if (mode === 'assign') {
        onConfirmAssign(target, profileId, customRecord);
      } else {
        await onConfirmConvert(target, profileId, intent, blackPointCompensation, customRecord);
      }
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : tr('No se pudo convertir el perfil.', 'Could not convert profile.'));
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      maxWidthClass="max-w-md"
      testId={mode === 'assign' ? 'assign-profile-modal' : 'convert-profile-modal'}
      ariaModal
      ariaLabelledBy="profile-transform-title"
    >
      <div
        data-floating-drag-handle
        className="flex items-center justify-between px-4 py-3 border-b border-neutral-800 bg-neutral-950/70 cursor-move select-none"
      >
        <div className="flex items-center gap-2">
          <GripHorizontal className="w-4 h-4 text-neutral-500" />
          {mode === 'assign' ? (
            <Tag className="w-4 h-4 text-[var(--camaleon-accent)]" />
          ) : (
            <ArrowRightLeft className="w-4 h-4 text-[var(--camaleon-accent)]" />
          )}
          <h2 id="profile-transform-title" className="text-sm font-semibold text-neutral-100">
            {mode === 'assign'
              ? tr('Asignar perfil de color', 'Assign Color Profile')
              : tr('Convertir a perfil de color', 'Convert to Color Profile')}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr('Cerrar diálogo de perfil', 'Close profile dialog')}
          className="p-1 text-neutral-400 hover:text-neutral-100 rounded transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-4 space-y-4 text-xs">
        <div className="bg-neutral-950/80 border border-neutral-800 rounded-lg p-3 space-y-1">
          <div className="flex items-center justify-between text-neutral-400">
            <span>{tr('Perfil actual', 'Current profile')} ({target === 'layer' ? tr('capa', 'layer') : tr('documento', 'document')})</span>
            <span className="font-mono text-neutral-200">{currentProfileLabel}</span>
          </div>
          <p className="text-[11px] text-neutral-500 pt-1">
            {mode === 'assign'
              ? tr(
                  'Cambia cómo se interpretan los valores RGB sin alterar los bytes originales.',
                  'Changes how RGB values are interpreted without altering the original bytes.'
                )
              : tr(
                  'Recalcula los valores RGB mediante LittleCMS 16-bit para preservar la apariencia colorimétrica en el nuevo perfil.',
                  'Recalculates RGB values via LittleCMS 16-bit to preserve colorimetric appearance in the new profile.'
                )}
          </p>
        </div>

        <div className="space-y-1.5">
          <span className="block text-neutral-300 font-medium">{tr('Ámbito', 'Scope')}</span>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setTarget('document')}
              className={`px-3 py-1.5 rounded-md border text-left transition-colors ${
                target === 'document'
                  ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-neutral-100'
                  : 'border-neutral-700 bg-neutral-950 text-neutral-400 hover:text-neutral-200'
              }`}
            >
              {tr('Documento completo', 'Entire document')}
            </button>
            <button
              type="button"
              disabled={!canTargetLayer}
              onClick={() => setTarget('layer')}
              className={`px-3 py-1.5 rounded-md border text-left transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                target === 'layer'
                  ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-neutral-100'
                  : 'border-neutral-700 bg-neutral-950 text-neutral-400 hover:text-neutral-200'
              }`}
            >
              {tr('Capa activa', 'Active layer')} ({activeLayer?.name?.slice(0, 14) || 'N/A'})
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          {error && <p role="alert" className="text-red-400">{error}</p>}
          <label htmlFor="pt-destination-profile" className="block text-neutral-300 font-medium">
            {mode === 'assign' ? tr('Perfil a asignar', 'Profile to assign') : tr('Perfil de destino', 'Destination profile')}
          </label>
          <StyledSelect
            id="pt-destination-profile"
            ariaLabel={mode === 'assign' ? tr('Perfil a asignar', 'Profile to assign') : tr('Perfil de destino', 'Destination profile')}
            testId="profile-transform-select"
            size="md"
            value={profileId}
            onChange={setProfileId}
            className="w-full"
            options={[
              ...BUILTIN_PROFILE_OPTIONS.map(opt => ({
                value: opt.id,
                label: opt.name,
                group: rgbCustomProfiles.length > 0 ? tr('Perfiles integrados', 'Built-in profiles') : undefined,
              })),
              ...rgbCustomProfiles.map(p => ({
                value: p.id,
                label: p.name,
                group: tr('Perfiles ICC personalizados', 'Custom ICC profiles'),
              })),
            ]}
          />
        </div>

        {mode === 'convert' && (
          <div className="space-y-3 pt-1 border-t border-neutral-800/80">
            <div className="space-y-1.5">
              <label htmlFor="pt-intent" className="block text-neutral-300 font-medium">
                {tr('Propósito de conversión', 'Rendering intent')}
              </label>
              <StyledSelect<RenderingIntent>
                id="pt-intent"
                ariaLabel={tr('Propósito de conversión', 'Rendering intent')}
                size="md"
                value={intent}
                onChange={setIntent}
                className="w-full"
                options={[
                  { value: 'relative-colorimetric', label: tr('Colorimétrico relativo', 'Relative Colorimetric') },
                  { value: 'perceptual', label: tr('Perceptual', 'Perceptual') },
                  { value: 'saturation', label: tr('Saturación', 'Saturation') },
                  { value: 'absolute-colorimetric', label: tr('Colorimétrico absoluto', 'Absolute Colorimetric') },
                ]}
              />
            </div>

            <label className="flex items-center gap-2 text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={blackPointCompensation}
                onChange={e => setBlackPointCompensation(e.target.checked)}
                className="accent-[var(--camaleon-accent)]"
              />
              {tr('Usar compensación de punto negro (BPC)', 'Use Black Point Compensation (BPC)')}
            </label>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-800">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md border border-neutral-700 text-neutral-300 hover:bg-neutral-800 transition-colors"
          >
            {tr('Cancelar', 'Cancel')}
          </button>
          <button
            type="submit"
            disabled={isApplying}
            data-testid="profile-transform-confirm"
            className="px-4 py-1.5 rounded-md bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold hover:brightness-110 disabled:opacity-50 transition-colors"
          >
            {isApplying
              ? tr('Procesando...', 'Processing...')
              : mode === 'assign'
              ? tr('Asignar perfil', 'Assign profile')
              : tr('Convertir ahora', 'Convert now')}
          </button>
        </div>
      </form>
    </DraggableFloatingWindow>
  );
};
