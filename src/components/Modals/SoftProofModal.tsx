import React, { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Eye, GripHorizontal, Upload, X } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { StyledSelect } from '../Common/StyledSelect';
import { BUILTIN_PROFILE_OPTIONS } from '../../utils/colorManagement/iccProfiles';
import { uint8ArrayToBase64 } from '../../utils/colorManagement/colorSettingsStore';
import { inspectIccBytesWithLcms } from '../../utils/colorManagement/lcmsService';
import {
  COLOR_SIMULATION_OPTIONS_ES,
  type ColorVisionSimulation,
} from '../../utils/colorManagement/colorProofing';
import type {
  CustomIccProfileRecord,
  RenderingIntent,
  SoftProofConfig,
} from '../../utils/colorManagement/types';
import { useI18n } from '../../i18n/useI18n';

interface SoftProofModalProps {
  isOpen: boolean;
  onClose: () => void;
  softProof: SoftProofConfig;
  customProfiles: CustomIccProfileRecord[];
  onAddCustomProfile: (record: CustomIccProfileRecord) => void;
  onApply: (nextSoftProof: SoftProofConfig) => void;
}

export const SoftProofModal: React.FC<SoftProofModalProps> = ({
  isOpen,
  onClose,
  softProof,
  customProfiles,
  onAddCustomProfile,
  onApply,
}) => {
  const { tr } = useI18n();
  const [draft, setDraft] = useState<SoftProofConfig>(softProof);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setDraft({ ...softProof });
      setUploadError(null);
    }
  }, [isOpen, softProof]);

  if (!isOpen) return null;

  const proofCustomProfiles = customProfiles.filter(
    p => p.colorSpace === 'RGB' || p.colorSpace === 'CMYK'
  );
  const cmykCustomProfiles = customProfiles.filter(p => p.colorSpace === 'CMYK');

  const handleUploadProofIcc = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);
    setIsInspecting(true);
    try {
      const buf = new Uint8Array(await file.arrayBuffer());
      const info = await inspectIccBytesWithLcms(buf);
      if (!info || (info.colorSpace !== 'RGB' && info.colorSpace !== 'CMYK')) {
        setUploadError('Seleccione un perfil ICC válido en espacio RGB o CMYK.');
        return;
      }
      const record: CustomIccProfileRecord = {
        id: `proof_icc_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name.replace(/\.(icc|icm)$/i, ''),
        description: info.description,
        colorSpace: info.colorSpace,
        renderingIntent: info.renderingIntent,
        base64: uint8ArrayToBase64(buf),
        bytesLength: buf.length,
        uploadedAt: Date.now(),
      };
      onAddCustomProfile(record);
      setDraft(prev => ({
        ...prev,
        enabled: true,
        profileId: record.id,
        customProfileName: record.name,
        customIccBase64: record.base64,
        customProfileColorSpace: record.colorSpace,
      }));
    } catch {
      setUploadError('No se pudo cargar el archivo ICC/ICM.');
    } finally {
      setIsInspecting(false);
    }
  };

  const handleProfileChange = (id: string) => {
    const custom = proofCustomProfiles.find(p => p.id === id);
    setDraft(prev => ({
      ...prev,
      profileId: id,
      customProfileName: custom?.name,
      customIccBase64: custom?.base64,
      customProfileColorSpace: custom?.colorSpace,
    }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onApply({ ...draft, enabled: true });
    onClose();
  };

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      maxWidthClass="max-w-md"
      testId="soft-proof-modal"
      ariaModal
      ariaLabelledBy="soft-proof-modal-title"
    >
      <div
        data-floating-drag-handle
        className="flex items-center justify-between px-4 py-3 border-b border-neutral-800 bg-neutral-950/70 cursor-move select-none"
      >
        <div className="flex items-center gap-2">
          <GripHorizontal className="w-4 h-4 text-neutral-500" />
          <Eye className="w-4 h-4 text-[var(--camaleon-accent)]" />
          <h2 id="soft-proof-modal-title" className="text-sm font-semibold text-neutral-100">
            {tr('Configurar prueba de color (Soft Proof)', 'Configure Soft Proof')}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr('Cerrar prueba de color', 'Close soft proof')}
          className="p-1 text-neutral-400 hover:text-neutral-100 rounded transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-4 space-y-4 text-xs">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="sp-profile" className="text-neutral-300 font-medium">
              {tr('Dispositivo / perfil a simular', 'Device / profile to simulate')}
            </label>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isInspecting}
              className="flex items-center gap-1 text-[11px] text-[var(--camaleon-accent)] hover:brightness-110 transition-colors"
            >
              <Upload className="w-3 h-3" />
              {isInspecting ? tr('Inspeccionando...', 'Inspecting...') : tr('Cargar ICC RGB/CMYK', 'Load RGB/CMYK ICC')}
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".icc,.icm"
              onChange={handleUploadProofIcc}
              className="hidden"
            />
          </div>
          <StyledSelect
            id="sp-profile"
            ariaLabel={tr('Dispositivo / perfil a simular', 'Device / profile to simulate')}
            testId="soft-proof-profile-select"
            size="md"
            value={draft.profileId}
            onChange={handleProfileChange}
            className="w-full"
            options={[
              ...BUILTIN_PROFILE_OPTIONS.map(opt => ({
                value: opt.id,
                label: opt.name,
                group: tr('Perfiles RGB estándar', 'Standard RGB profiles'),
              })),
              ...proofCustomProfiles.map(p => ({
                value: p.id,
                label: `${p.name} (${p.colorSpace})`,
                group: tr('Perfiles ICC cargados', 'Loaded ICC profiles'),
              })),
            ]}
          />
          {uploadError && <p className="text-[11px] text-red-400">{uploadError}</p>}
        </div>

        {cmykCustomProfiles.length === 0 && (
          <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5 text-[11px] text-amber-200/90">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400 mt-0.5" />
            <span>
              {tr(
                'Para simular impresión CMYK real (ISO Coated, SWOP, FOGRA), carga un archivo ',
                'To simulate real CMYK printing (ISO Coated, SWOP, FOGRA), load an authentic CMYK '
              )}
              <span className="font-mono">.icc / .icm</span>
              {tr(
                ' CMYK auténtico. Camaleon nunca usa fórmulas sintéticas falsas para CMYK.',
                ' file. Camaleon never uses fake synthetic CMYK formulas.'
              )}
            </span>
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="sp-intent" className="block text-neutral-300 font-medium">
            {tr('Propósito de interpretación', 'Rendering intent')}
          </label>
          <StyledSelect<RenderingIntent>
            id="sp-intent"
            ariaLabel={tr('Propósito de interpretación', 'Rendering intent')}
            size="md"
            value={draft.intent}
            onChange={intent => setDraft(prev => ({ ...prev, intent }))}
            className="w-full"
            options={[
              { value: 'relative-colorimetric', label: tr('Colorimétrico relativo', 'Relative Colorimetric') },
              { value: 'perceptual', label: tr('Perceptual', 'Perceptual') },
              { value: 'saturation', label: tr('Saturación', 'Saturation') },
              { value: 'absolute-colorimetric', label: tr('Colorimétrico absoluto (simular papel)', 'Absolute Colorimetric (simulate paper)') },
            ]}
          />
        </div>

        <div className="space-y-2 pt-1 border-t border-neutral-800/80">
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
          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-neutral-300 cursor-pointer">
              <input
                type="checkbox"
                checked={draft.gamutWarningEnabled}
                onChange={e =>
                  setDraft(prev => ({ ...prev, gamutWarningEnabled: e.target.checked }))
                }
                className="accent-[var(--camaleon-accent)]"
              />
              {tr('Mostrar advertencia de gama (Out-of-Gamut)', 'Show Out-of-Gamut warning')}
            </label>
            <input
              type="color"
              aria-label={tr('Color de advertencia de gama', 'Gamut warning color')}
              value={draft.gamutWarningColor}
              onChange={e =>
                setDraft(prev => ({ ...prev, gamutWarningColor: e.target.value }))
              }
              className="w-7 h-6 bg-transparent border border-neutral-700 rounded cursor-pointer"
            />
          </div>
          <div className="space-y-1 pt-2 border-t border-neutral-800/80">
            <label htmlFor="sp-cvd-mode" className="block text-neutral-300 font-medium">
              {tr('Simulación de daltonismo (accesibilidad)', 'Color-vision simulation (accessibility)')}
            </label>
            <StyledSelect<ColorVisionSimulation>
              id="sp-cvd-mode"
              ariaLabel={tr('Simulación de daltonismo', 'Color-vision simulation')}
              testId="soft-proof-cvd-select"
              size="md"
              value={draft.colorVisionSimulation ?? 'none'}
              onChange={mode =>
                setDraft(prev => ({ ...prev, colorVisionSimulation: mode }))
              }
              className="w-full"
              options={COLOR_SIMULATION_OPTIONS_ES.map(o => {
                const enMap: Record<ColorVisionSimulation, string> = {
                  none: 'None (Normal vision)',
                  protanopia: 'Protanopia (Red-blind)',
                  deuteranopia: 'Deuteranopia (Green-blind)',
                  tritanopia: 'Tritanopia (Blue-blind)',
                };
                return {
                  value: o.value,
                  label: tr(o.label, enMap[o.value] || o.label),
                };
              })}
            />
          </div>
        </div>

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
            data-testid="soft-proof-apply"
            className="px-4 py-1.5 rounded-md bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold hover:brightness-110 transition-colors"
          >
            {tr('Aplicar y activar prueba', 'Apply & enable proof')}
          </button>
        </div>
      </form>
    </DraggableFloatingWindow>
  );
};
