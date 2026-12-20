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
      setError(err instanceof Error ? err.message : 'No se pudo convertir el perfil.');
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
            {mode === 'assign' ? 'Asignar perfil de color' : 'Convertir a perfil de color'}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar diálogo de perfil"
          className="p-1 text-neutral-400 hover:text-neutral-100 rounded transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-4 space-y-4 text-xs">
        <div className="bg-neutral-950/80 border border-neutral-800 rounded-lg p-3 space-y-1">
          <div className="flex items-center justify-between text-neutral-400">
            <span>Perfil actual ({target === 'layer' ? 'capa' : 'documento'})</span>
            <span className="font-mono text-neutral-200">{currentProfileLabel}</span>
          </div>
          <p className="text-[11px] text-neutral-500 pt-1">
            {mode === 'assign'
              ? 'Cambia cómo se interpretan los valores RGB sin alterar los bytes originales.'
              : 'Recalcula los valores RGB mediante LittleCMS 16-bit para preservar la apariencia colorimétrica en el nuevo perfil.'}
          </p>
        </div>

        <div className="space-y-1.5">
          <span className="block text-neutral-300 font-medium">Ámbito</span>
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
              Documento completo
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
              Capa activa ({activeLayer?.name?.slice(0, 14) || 'N/A'})
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          {error && <p role="alert" className="text-red-400">{error}</p>}
          <label htmlFor="pt-destination-profile" className="block text-neutral-300 font-medium">
            {mode === 'assign' ? 'Perfil a asignar' : 'Perfil de destino'}
          </label>
          <StyledSelect
            id="pt-destination-profile"
            ariaLabel={mode === 'assign' ? 'Perfil a asignar' : 'Perfil de destino'}
            testId="profile-transform-select"
            size="md"
            value={profileId}
            onChange={setProfileId}
            className="w-full"
            options={[
              ...BUILTIN_PROFILE_OPTIONS.map(opt => ({
                value: opt.id,
                label: opt.name,
                group: rgbCustomProfiles.length > 0 ? 'Perfiles integrados' : undefined,
              })),
              ...rgbCustomProfiles.map(p => ({
                value: p.id,
                label: p.name,
                group: 'Perfiles ICC personalizados',
              })),
            ]}
          />
        </div>

        {mode === 'convert' && (
          <div className="space-y-3 pt-1 border-t border-neutral-800/80">
            <div className="space-y-1.5">
              <label htmlFor="pt-intent" className="block text-neutral-300 font-medium">
                Propósito de conversión
              </label>
              <StyledSelect<RenderingIntent>
                id="pt-intent"
                ariaLabel="Propósito de conversión"
                size="md"
                value={intent}
                onChange={setIntent}
                className="w-full"
                options={[
                  { value: 'relative-colorimetric', label: 'Colorimétrico relativo' },
                  { value: 'perceptual', label: 'Perceptual' },
                  { value: 'saturation', label: 'Saturación' },
                  { value: 'absolute-colorimetric', label: 'Colorimétrico absoluto' },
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
              Usar compensación de punto negro (BPC)
            </label>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-800">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md border border-neutral-700 text-neutral-300 hover:bg-neutral-800 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            disabled={isApplying}
            data-testid="profile-transform-confirm"
            className="px-4 py-1.5 rounded-md bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold hover:brightness-110 disabled:opacity-50 transition-colors"
          >
            {isApplying
              ? 'Procesando...'
              : mode === 'assign'
              ? 'Asignar perfil'
              : 'Convertir ahora'}
          </button>
        </div>
      </form>
    </DraggableFloatingWindow>
  );
};
