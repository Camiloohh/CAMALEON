import React, { useEffect, useRef, useState } from 'react';
import { GripHorizontal, Palette, RotateCcw, Upload, X } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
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
            Ajustes de color
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cerrar ajustes de color"
          className="p-1 text-neutral-400 hover:text-neutral-100 rounded transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-4 space-y-4 text-xs max-h-[78vh] overflow-y-auto">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="cm-working-rgb" className="text-neutral-300 font-medium">
              Espacio de trabajo RGB
            </label>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isInspectingIcc}
              className="flex items-center gap-1 text-[11px] text-[var(--camaleon-accent)] hover:brightness-110 transition-colors"
            >
              <Upload className="w-3 h-3" />
              {isInspectingIcc ? 'Leyendo ICC...' : 'Cargar ICC/ICM'}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".icc,.icm"
              onChange={handleUploadIcc}
              className="hidden"
            />
          </div>
          <select
            id="cm-working-rgb"
            data-testid="cm-working-profile-select"
            value={draft.workingRgbProfile}
            onChange={e => handleWorkingChange(e.target.value)}
            className="w-full bg-neutral-950 border border-neutral-700 rounded-md px-2.5 py-2 text-neutral-100 focus:outline-none focus:border-[var(--camaleon-accent)]"
          >
            {BUILTIN_PROFILE_OPTIONS.map(opt => (
              <option key={opt.id} value={opt.id}>
                {opt.name}
              </option>
            ))}
            {rgbCustomProfiles.length > 0 && (
              <optgroup label="Perfiles ICC personalizados (RGB)">
                {rgbCustomProfiles.map(p => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
          {uploadError && <p className="text-[11px] text-red-400">{uploadError}</p>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor="cm-rgb-policy" className="block text-neutral-300 font-medium">
              Normas de gestión RGB al importar
            </label>
            <select
              id="cm-rgb-policy"
              data-testid="cm-rgb-policy-select"
              value={draft.rgbImportPolicy}
              onChange={e =>
                setDraft(prev => ({
                  ...prev,
                  rgbImportPolicy: e.target.value as RgbImportPolicy,
                }))
              }
              className="w-full bg-neutral-950 border border-neutral-700 rounded-md px-2.5 py-2 text-neutral-100 focus:outline-none focus:border-[var(--camaleon-accent)]"
            >
              <option value="preserve-embedded">Conservar perfiles incrustados</option>
              <option value="convert-to-working">Convertir al espacio de trabajo</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cm-missing-policy" className="block text-neutral-300 font-medium">
              Imágenes sin perfil ICC
            </label>
            <select
              id="cm-missing-policy"
              data-testid="cm-missing-policy-select"
              value={draft.missingProfilePolicy}
              onChange={e =>
                setDraft(prev => ({
                  ...prev,
                  missingProfilePolicy: e.target.value as MissingProfilePolicy,
                }))
              }
              className="w-full bg-neutral-950 border border-neutral-700 rounded-md px-2.5 py-2 text-neutral-100 focus:outline-none focus:border-[var(--camaleon-accent)]"
            >
              <option value="treat-as-srgb">Asignar sRGB IEC61966-2.1</option>
              <option value="treat-as-working">Asignar espacio de trabajo actual</option>
              <option value="ask">Preguntar al importar</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label htmlFor="cm-blend-policy" className="block text-neutral-300 font-medium">
              Espacio de mezcla y fusión de capas
            </label>
            <select
              id="cm-blend-policy"
              data-testid="cm-blend-policy-select"
              value={draft.blendColorPolicy}
              onChange={e =>
                setDraft(prev => ({
                  ...prev,
                  blendColorPolicy: e.target.value as BlendColorPolicy,
                }))
              }
              className="w-full bg-neutral-950 border border-neutral-700 rounded-md px-2.5 py-2 text-neutral-100 focus:outline-none focus:border-[var(--camaleon-accent)]"
            >
              <option value="srgb-companded">Estándar sRGB (Gamma 2.2 · Photoshop)</option>
              <option value="linear-rgb">RGB lineal físico (Gamma 1.0)</option>
            </select>
            <p className="text-[11px] text-neutral-500">
              {draft.blendColorPolicy === 'linear-rgb'
                ? 'Las mezclas y transparencia se calculan en luz lineal sin haloes oscuros.'
                : 'Coincide con la composición estándar por defecto de Photoshop.'}
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="cm-cicp-treatment" className="block text-neutral-300 font-medium">
              Etiqueta PNG cICP (BT.709 / sRGB)
            </label>
            <select
              id="cm-cicp-treatment"
              data-testid="cm-cicp-treatment-select"
              value={draft.cicpBt709Treatment}
              onChange={e =>
                setDraft(prev => ({
                  ...prev,
                  cicpBt709Treatment: e.target.value as CicpBt709Treatment,
                }))
              }
              className="w-full bg-neutral-950 border border-neutral-700 rounded-md px-2.5 py-2 text-neutral-100 focus:outline-none focus:border-[var(--camaleon-accent)]"
            >
              <option value="srgb-compatible">Tratar cICP 1/1/0 como sRGB (Recomendado)</option>
              <option value="strict-bt709">Conversión estricta BT.709 TRC → sRGB</option>
            </select>
            <p className="text-[11px] text-neutral-500">
              Evita el oscurecimiento de sombras en PNG exportados por FFmpeg/NLE con tag cICP BT.709.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-neutral-800/80">
          <div className="space-y-1.5">
            <label htmlFor="cm-intent" className="block text-neutral-300 font-medium">
              Propósito de conversión (Intent)
            </label>
            <select
              id="cm-intent"
              data-testid="cm-intent-select"
              value={draft.renderingIntent}
              onChange={e =>
                setDraft(prev => ({
                  ...prev,
                  renderingIntent: e.target.value as RenderingIntent,
                }))
              }
              className="w-full bg-neutral-950 border border-neutral-700 rounded-md px-2.5 py-2 text-neutral-100 focus:outline-none focus:border-[var(--camaleon-accent)]"
            >
              <option value="relative-colorimetric">Colorimétrico relativo</option>
              <option value="perceptual">Perceptual (compresión cromática)</option>
              <option value="saturation">Saturación</option>
              <option value="absolute-colorimetric">Colorimétrico absoluto</option>
            </select>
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
              Compensación de punto negro (BPC)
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
              Preguntar cuando el perfil no coincida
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
              Advertir al faltar perfil ICC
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
            Restaurar valores
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-md border border-neutral-700 text-neutral-300 hover:bg-neutral-800 transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              data-testid="cm-settings-save"
              className="px-4 py-1.5 rounded-md bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold hover:brightness-110 transition-colors"
            >
              Guardar ajustes
            </button>
          </div>
        </div>
      </form>
    </DraggableFloatingWindow>
  );
};
