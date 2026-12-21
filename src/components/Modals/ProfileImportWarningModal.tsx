import React, { useEffect, useState } from 'react';
import { AlertCircle, GripHorizontal, X } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import type { ProfileImportDecision } from '../../utils/colorManagement/types';
import { useI18n } from '../../i18n/useI18n';

interface ProfileImportWarningModalProps {
  isOpen: boolean;
  fileName: string;
  nativeW: number;
  nativeH: number;
  detectedProfileName: string;
  targetProfileName: string;
  isMissingProfile: boolean;
  cicpSummary?: string;
  onResolve: (decision: ProfileImportDecision) => void;
}

export const ProfileImportWarningModal: React.FC<ProfileImportWarningModalProps> = ({
  isOpen,
  fileName,
  nativeW,
  nativeH,
  detectedProfileName,
  targetProfileName,
  isMissingProfile,
  cicpSummary,
  onResolve,
}) => {
  const { tr } = useI18n();
  const [decision, setDecision] = useState<Exclude<ProfileImportDecision, 'cancel'>>('keep-embedded');

  useEffect(() => {
    if (isOpen) {
      setDecision(isMissingProfile ? 'assign-srgb' : 'keep-embedded');
    }
  }, [isOpen, isMissingProfile]);

  if (!isOpen) return null;

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      maxWidthClass="max-w-md"
      testId="profile-import-warning-modal"
      ariaModal
      ariaLabelledBy="profile-mismatch-title"
    >
      <div
        data-floating-drag-handle
        className="flex items-center justify-between px-4 py-3 border-b border-neutral-800 bg-neutral-950/70 cursor-move select-none"
      >
        <div className="flex items-center gap-2">
          <GripHorizontal className="w-4 h-4 text-neutral-500" />
          <AlertCircle className="w-4 h-4 text-amber-400" />
          <h2 id="profile-mismatch-title" className="text-sm font-semibold text-neutral-100">
            {isMissingProfile
              ? tr('Falta el perfil de color', 'Missing Color Profile')
              : tr('Discordancia de perfil incrustado', 'Embedded Profile Mismatch')}
          </h2>
        </div>
        <button
          type="button"
          onClick={() => onResolve('cancel')}
          aria-label={tr('Cancelar importación', 'Cancel import')}
          className="p-1 text-neutral-400 hover:text-neutral-100 rounded transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 space-y-4 text-xs">
        <div className="bg-neutral-950/80 border border-neutral-800 rounded-lg p-3 space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-neutral-400">{tr('Archivo', 'File')}</span>
            <span className="font-mono text-neutral-100 truncate max-w-[230px]">
              {fileName} · {nativeW}×{nativeH}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-neutral-400">{tr('Perfil detectado', 'Detected profile')}</span>
            <span className="font-mono text-amber-300">{detectedProfileName}</span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-neutral-400">{tr('Espacio del documento', 'Document space')}</span>
            <span className="font-mono text-[var(--camaleon-accent)]">{targetProfileName}</span>
          </div>
          {cicpSummary && (
            <div className="flex items-center justify-between">
              <span className="text-neutral-400">{tr('Metadato cICP', 'cICP metadata')}</span>
              <span className="font-mono text-neutral-300">{cicpSummary}</span>
            </div>
          )}
        </div>

        <fieldset className="space-y-2">
          <legend className="text-neutral-300 font-medium mb-1">{tr('¿Cómo deseas continuar?', 'How would you like to proceed?')}</legend>
          <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-neutral-800 bg-neutral-950/60 hover:border-neutral-700 cursor-pointer">
            <input
              type="radio"
              name="profile-import-decision"
              checked={decision === 'keep-embedded'}
              onChange={() => setDecision('keep-embedded')}
              className="mt-0.5 accent-[var(--camaleon-accent)]"
            />
            <div>
              <div className="text-neutral-100 font-medium">
                {isMissingProfile
                  ? tr(`Asignar espacio de trabajo (${targetProfileName})`, `Assign working space (${targetProfileName})`)
                  : tr('Conservar el perfil incrustado (recomendado)', 'Keep embedded profile (recommended)')}
              </div>
              <div className="text-[11px] text-neutral-400">
                {tr(
                  'Mantiene intactos los valores originales de píxel sin recalcular ni oscurecer tonos.',
                  'Keeps original pixel values intact without recalculating or shifting tones.'
                )}
              </div>
            </div>
          </label>

          <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-neutral-800 bg-neutral-950/60 hover:border-neutral-700 cursor-pointer">
            <input
              type="radio"
              name="profile-import-decision"
              checked={decision === 'convert-to-working'}
              onChange={() => setDecision('convert-to-working')}
              className="mt-0.5 accent-[var(--camaleon-accent)]"
            />
            <div>
              <div className="text-neutral-100 font-medium">
                {tr(
                  `Convertir los colores al espacio de trabajo (${targetProfileName})`,
                  `Convert colors to working space (${targetProfileName})`
                )}
              </div>
              <div className="text-[11px] text-neutral-400">
                {tr(
                  'Aplica conversión colorimétrica LittleCMS para unificar el espacio del documento.',
                  'Applies LittleCMS colorimetric conversion to match the document color space.'
                )}
              </div>
            </div>
          </label>

          {isMissingProfile && (
            <label className="flex items-start gap-2.5 p-2.5 rounded-lg border border-neutral-800 bg-neutral-950/60 hover:border-neutral-700 cursor-pointer">
              <input
                type="radio"
                name="profile-import-decision"
                checked={decision === 'assign-srgb'}
                onChange={() => setDecision('assign-srgb')}
                className="mt-0.5 accent-[var(--camaleon-accent)]"
              />
              <div>
                <div className="text-neutral-100 font-medium">{tr('Asignar sRGB estándar', 'Assign standard sRGB')}</div>
                <div className="text-[11px] text-neutral-400">
                  {tr(
                    'Interpreta los bytes sin etiquetas como sRGB IEC61966-2.1 sin modificar píxeles.',
                    'Interprets untagged bytes as sRGB IEC61966-2.1 without modifying pixels.'
                  )}
                </div>
              </div>
            </label>
          )}
        </fieldset>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-800">
          <button
            type="button"
            onClick={() => onResolve('cancel')}
            className="px-3 py-1.5 rounded-md border border-neutral-700 text-neutral-300 hover:bg-neutral-800 transition-colors"
          >
            {tr('Cancelar', 'Cancel')}
          </button>
          <button
            type="button"
            onClick={() => onResolve(decision)}
            data-testid="profile-mismatch-confirm"
            className="px-4 py-1.5 rounded-md bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold hover:brightness-110 transition-colors"
          >
            {tr('Importar', 'Import')}
          </button>
        </div>
      </div>
    </DraggableFloatingWindow>
  );
};
