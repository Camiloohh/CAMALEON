import React, { useEffect, useRef, useState } from 'react';
import { GripHorizontal, Palette, RotateCcw, Upload, X } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { StyledSelect } from '../Common/StyledSelect';
import { BUILTIN_PROFILE_OPTIONS } from '../../utils/colorManagement/iccProfiles';
import {
  DEFAULT_COLOR_MANAGEMENT_SETTINGS,
  uint8ArrayToBase64,
} from '../../utils/colorManagement/colorSettingsStore';
import { inspectIccBytesWithLcms } from '../../utils/colorManagement/lcmsService';
import type {
  BlendColorPolicy,
  CicpBt709Treatment,
  ColorManagementSettings,
  CustomIccProfileRecord,
  MissingProfilePolicy,
  RenderingIntent,
  RgbImportPolicy,
} from '../../utils/colorManagement/types';
import { useI18n } from '../../i18n/useI18n';

interface ColorSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  settings: ColorManagementSettings;
  onSave: (nextSettings: ColorManagementSettings) => void;
}

export const ColorSettingsModal: React.FC<ColorSettingsModalProps> = ({
  isOpen,
  onClose,
  settings,
  onSave,
}) => {
  const { tr } = useI18n();
  const [draft, setDraft] = useState<ColorManagementSettings>(settings);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isInspectingIcc, setIsInspectingIcc] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft({
        ...settings,
        softProof: { ...settings.softProof },
        customProfiles: [...(settings.customProfiles || [])],
      });
      setUploadError(null);
    }
  }, [isOpen, settings]);

  if (!isOpen) return null;

  const rgbCustomProfiles = (draft.customProfiles || []).filter(p => p.colorSpace === 'RGB');

  const handleUploadIcc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setIsInspectingIcc(true);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const info = await inspectIccBytesWithLcms(buf);
      if (!info) {
        setUploadError('No se pudo leer el archivo ICC/ICM o no es un perfil válido.');
        return;
      }
      const record: CustomIccProfileRecord = {
        id: `icc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name.replace(/\.(icc|icm)$/i, ''),
        description: info.description,
        colorSpace: info.colorSpace,
        renderingIntent: info.renderingIntent,
        base64: uint8ArrayToBase64(buf),
        bytesLength: buf.length,
        uploadedAt: Date.now(),
      };
      setDraft(prev => ({
        ...prev,
        customProfiles: [...(prev.customProfiles || []), record],
        ...(info.colorSpace === 'RGB'
          ? {
              workingRgbProfile: record.id,
              workingProfileName: record.name,
              workingCustomIccBase64: record.base64,
            }
          : {}),
      }));
    } catch {
      setUploadError('Error al inspeccionar el perfil ICC.');
    } finally {
      setIsInspectingIcc(false);
    }
  };

  const handleWorkingChange = (id: string) => {
    const custom = draft.customProfiles.find(p => p.id === id);
    setDraft(prev => ({
      ...prev,
      workingRgbProfile: id,
      workingProfileName: custom?.name,
      workingCustomIccBase64: custom?.base64,
    }));
  };

  const handleReset = () => {
    setDraft(prev => ({
      ...DEFAULT_COLOR_MANAGEMENT_SETTINGS,
      softProof: { ...DEFAULT_COLOR_MANAGEMENT_SETTINGS.softProof },
      customProfiles: prev.customProfiles,
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSave(draft);
    onClose();
  };

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      maxWidthClass="max-w-lg"
      testId="color-settings-modal"
      ariaModal
      ariaLabelledBy="color-settings-modal-title"
    >
      <div
        data-floating-drag-handle
        className="flex items-center justify-between px-4 py-3 border-b border-neutral-800 bg-neutral-950/70 cursor-move select-none"
      >
        <div className="flex items-center gap-2">
          <GripHorizontal className="w-4 h-4 text-neutral-500" />
          <Palette className="w-4 h-4 text-[var(--camaleon-accent)]" />
          <h2 id="color-settings-modal-title" className="text-sm font-semibold text-neutral-100">
            {tr('Ajustes de color', 'Color Settings')}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr('Cerrar ajustes de color', 'Close color settings')}
          className="p-1 text-neutral-400 hover:text-neutral-100 rounded transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-4 space-y-4 text-xs max-h-[78vh] overflow-y-auto">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="cm-working-rgb" className="text-neutral-300 font-medium">
              {tr('Espacio de trabajo RGB', 'RGB Working Space')}
            </label>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isInspectingIcc}
              className="flex items-center gap-1 text-[11px] text-[var(--camaleon-accent)] hover:brightness-110 transition-colors"
            >
              <Upload className="w-3 h-3" />
              {isInspectingIcc ? tr('Leyendo ICC...', 'Reading ICC...') : tr('Cargar ICC/ICM', 'Load ICC/ICM')}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".icc,.icm"
              onChange={handleUploadIcc}
              className="hidden"
            />
          </div>
          <StyledSelect
            id="cm-working-rgb"
            ariaLabel={tr('Espacio de trabajo RGB', 'RGB Working Space')}
            testId="cm-working-profile-select"
            size="md"
            value={draft.workingRgbProfile}
            onChange={handleWorkingChange}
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
                group: tr('Perfiles ICC personalizados (RGB)', 'Custom ICC profiles (RGB)'),
              })),
            ]}
          />
          {uploadError && <p className="text-[11px] text-red-400">{uploadError}</p>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor="cm-rgb-policy" className="block text-neutral-300 font-medium">
              {tr('Normas de gestión RGB al importar', 'RGB import policy')}
            </label>
            <StyledSelect<RgbImportPolicy>
              id="cm-rgb-policy"
              ariaLabel={tr('Normas de gestión RGB al importar', 'RGB import policy')}
              testId="cm-rgb-policy-select"
              size="md"
              value={draft.rgbImportPolicy}
              onChange={rgbImportPolicy =>
                setDraft(prev => ({
                  ...prev,
                  rgbImportPolicy,
                }))
              }
              className="w-full"
              options={[
                { value: 'preserve-embedded', label: tr('Conservar perfiles incrustados', 'Preserve embedded profiles') },
                { value: 'convert-to-working', label: tr('Convertir al espacio de trabajo', 'Convert to working space') },
              ]}
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cm-missing-policy" className="block text-neutral-300 font-medium">
              {tr('Imágenes sin perfil ICC', 'Images without ICC profile')}
            </label>
            <StyledSelect<MissingProfilePolicy>
              id="cm-missing-policy"
              ariaLabel={tr('Imágenes sin perfil ICC', 'Images without ICC profile')}
              testId="cm-missing-policy-select"
              size="md"
              value={draft.missingProfilePolicy}
              onChange={missingProfilePolicy =>
                setDraft(prev => ({
                  ...prev,
                  missingProfilePolicy,
                }))
              }
              className="w-full"
              options={[
                { value: 'treat-as-srgb', label: tr('Asignar sRGB IEC61966-2.1', 'Assign sRGB IEC61966-2.1') },
                { value: 'treat-as-working', label: tr('Asignar espacio de trabajo actual', 'Assign current working space') },
                { value: 'ask', label: tr('Preguntar al importar', 'Ask on import') },
              ]}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor="cm-blend-policy" className="block text-neutral-300 font-medium">
              {tr('Espacio de mezcla y fusión de capas', 'Layer blending color space')}
            </label>
            <StyledSelect<BlendColorPolicy>
              id="cm-blend-policy"
              ariaLabel={tr('Espacio de mezcla y fusión de capas', 'Layer blending color space')}
              testId="cm-blend-policy-select"
              size="md"
              value={draft.blendColorPolicy}
              onChange={blendColorPolicy =>
                setDraft(prev => ({
                  ...prev,
                  blendColorPolicy,
                }))
              }
              className="w-full"
              options={[
                { value: 'srgb-companded', label: tr('Estándar sRGB (Gamma 2.2 · Photoshop)', 'Standard sRGB (Gamma 2.2 · Photoshop)') },
                { value: 'linear-rgb', label: tr('RGB lineal físico (Gamma 1.0)', 'Physical Linear RGB (Gamma 1.0)') },
              ]}
            />
            <p className="text-[11px] text-neutral-500">
              {draft.blendColorPolicy === 'linear-rgb'
                ? tr(
                    'Las mezclas y transparencia se calculan en luz lineal sin haloes oscuros.',
                    'Blending and transparency are computed in linear light without dark halos.'
                  )
                : tr(
                    'Coincide con la composición estándar por defecto de Photoshop.',
                    'Matches Photoshop’s default standard compositing.'
                  )}
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cm-cicp-treatment" className="block text-neutral-300 font-medium">
              {tr('Etiqueta PNG cICP (BT.709 / sRGB)', 'PNG cICP tag (BT.709 / sRGB)')}
            </label>
            <StyledSelect<CicpBt709Treatment>
              id="cm-cicp-treatment"
              ariaLabel={tr('Etiqueta PNG cICP (BT.709 / sRGB)', 'PNG cICP tag (BT.709 / sRGB)')}
              testId="cm-cicp-treatment-select"
              size="md"
              value={draft.cicpBt709Treatment}
              onChange={cicpBt709Treatment =>
                setDraft(prev => ({
                  ...prev,
                  cicpBt709Treatment,
                }))
              }
              className="w-full"
              options={[
                { value: 'srgb-compatible', label: tr('Tratar cICP 1/1/0 como sRGB (Recomendado)', 'Treat cICP 1/1/0 as sRGB (Recommended)') },
                { value: 'strict-bt709', label: tr('Conversión estricta BT.709 TRC → sRGB', 'Strict BT.709 TRC → sRGB conversion') },
              ]}
            />
            <p className="text-[11px] text-neutral-500">
              {tr(
                'Evita el oscurecimiento de sombras en PNG exportados por FFmpeg/NLE con tag cICP BT.709.',
                'Prevents crushed shadows in PNGs exported by FFmpeg/NLEs with a BT.709 cICP tag.'
              )}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-neutral-800/80">
          <div className="space-y-1.5">
            <label htmlFor="cm-intent" className="block text-neutral-300 font-medium">
              {tr('Propósito de conversión (Intent)', 'Rendering Intent')}
            </label>
            <StyledSelect<RenderingIntent>
              id="cm-intent"
              ariaLabel={tr('Propósito de conversión (Intent)', 'Rendering Intent')}
              testId="cm-intent-select"
              size="md"
              value={draft.renderingIntent}
              onChange={renderingIntent =>
                setDraft(prev => ({
                  ...prev,
                  renderingIntent,
                }))
              }
              className="w-full"
              options={[
                { value: 'relative-colorimetric', label: tr('Colorimétrico relativo', 'Relative Colorimetric') },
                { value: 'perceptual', label: tr('Perceptual (compresión cromática)', 'Perceptual (gamut compression)') },
                { value: 'saturation', label: tr('Saturación', 'Saturation') },
                { value: 'absolute-colorimetric', label: tr('Colorimétrico absoluto', 'Absolute Colorimetric') },
              ]}
            />
          </div>

          <div className="flex flex-col justify-end gap-2 pb-1">
            <label className="flex items-center gap-2 text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.blackPointCompensation}
                onChange={e =>
                  setDraft(prev => ({ ...prev, blackPointCompensation: e.target.checked }))
                }
                className="accent-[var(--camaleon-accent)]"
              />
              {tr('Compensación de punto negro (BPC)', 'Black point compensation (BPC)')}
            </label>
            <label className="flex items-center gap-2 text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.askOnProfileMismatch}
                onChange={e =>
                  setDraft(prev => ({ ...prev, askOnProfileMismatch: e.target.checked }))
                }
                className="accent-[var(--camaleon-accent)]"
              />
              {tr('Preguntar cuando el perfil no coincida', 'Ask on profile mismatch')}
            </label>
            <label className="flex items-center gap-2 text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.warnOnMissingProfile}
                onChange={e =>
                  setDraft(prev => ({ ...prev, warnOnMissingProfile: e.target.checked }))
                }
                className="accent-[var(--camaleon-accent)]"
              />
              {tr('Advertir al faltar perfil ICC', 'Warn on missing ICC profile')}
            </label>
          </div>
        </div>

        <div className="flex items-center justify-between pt-3 border-t border-neutral-800">
          <button
            type="button"
            onClick={handleReset}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-neutral-700 text-neutral-300 hover:bg-neutral-800 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {tr('Restaurar valores', 'Restore defaults')}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-md border border-neutral-700 text-neutral-300 hover:bg-neutral-800 transition-colors"
            >
              {tr('Cancelar', 'Cancel')}
            </button>
            <button
              type="submit"
              data-testid="cm-settings-save"
              className="px-4 py-1.5 rounded-md bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold hover:brightness-110 transition-colors"
            >
              {tr('Guardar ajustes', 'Save settings')}
            </button>
          </div>
        </div>
      </form>
    </DraggableFloatingWindow>
  );
};
