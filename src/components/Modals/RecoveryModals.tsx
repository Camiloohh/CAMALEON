import React from 'react';
import {
  RotateCcw,
  AlertTriangle,
  Save,
  Trash2,
  X,
  GripHorizontal,
  Clock,
  Layers,
} from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { ProjectRecoverySnapshot } from '../../utils/projectRecovery';
import { useI18n } from '../../i18n/useI18n';

interface ProjectRecoveryModalProps {
  isOpen: boolean;
  snapshot: ProjectRecoverySnapshot | null;
  additionalSnapshots?: ProjectRecoverySnapshot[];
  onRecover: () => void;
  onDiscard: () => void;
}

export const ProjectRecoveryModal: React.FC<ProjectRecoveryModalProps> = ({
  isOpen,
  snapshot,
  additionalSnapshots = [],
  onRecover,
  onDiscard,
}) => {
  const { locale, tr } = useI18n();
  if (!isOpen || !snapshot) return null;

  const extraCount = additionalSnapshots.length;
  const formattedTime = new Date(snapshot.updatedAt).toLocaleString(
    locale === 'en' ? 'en-US' : 'es-ES',
    {
      dateStyle: 'short',
      timeStyle: 'short',
    }
  );

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[120]"
      maxWidthClass="max-w-md"
      testId="project-recovery-modal"
    >
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800 bg-neutral-950/70 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-2.5">
          <GripHorizontal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
          <div className="p-1.5 rounded-lg bg-[var(--camaleon-accent)]/10 border border-[var(--camaleon-accent)]/30 text-[var(--camaleon-accent)]">
            <RotateCcw className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-semibold text-sm text-white">{tr('Recuperación de Proyecto', 'Project Recovery')}</h3>
            <p className="text-[11px] text-neutral-400">
              {extraCount > 0
                ? tr(`Se encontraron ${1 + extraCount} pestañas sin guardar`, `${1 + extraCount} unsaved tabs found`)
                : tr('Se encontró una sesión sin guardar', 'An unsaved session was found')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDiscard}
          aria-label={tr('Descartar recuperación', 'Discard recovery')}
          className="p-1 text-neutral-400 hover:text-white hover:bg-neutral-800 rounded transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-4 text-xs">
        <p className="text-neutral-300 leading-relaxed">
          {tr(
            'Camaleon guardó automáticamente los cambios recientes de tu proyecto antes del último cierre. ¿Deseas restaurarlo ahora?',
            'Camaleon automatically saved recent changes to your project before the last close. Would you like to restore it now?'
          )}
        </p>

        <div className="bg-neutral-950/70 border border-neutral-800 rounded-lg p-3.5 space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-white truncate max-w-[230px]">
              {snapshot.document.name}
            </span>
            <span className="text-[11px] font-mono text-[var(--camaleon-accent)]">
              {snapshot.document.width} × {snapshot.document.height} px
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px] text-neutral-400">
            <span className="flex items-center gap-1.5">
              <Layers className="w-3.5 h-3.5 text-neutral-500" />
              {snapshot.layers.length}{' '}
              {snapshot.layers.length === 1 ? tr('capa', 'layer') : tr('capas', 'layers')}
            </span>
            <span className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-neutral-500" />
              {formattedTime}
            </span>
          </div>
          {extraCount > 0 && (
            <div className="pt-2 border-t border-neutral-800/80 text-[11px] text-amber-300/90 truncate">
              + {extraCount}{' '}
              {extraCount === 1
                ? tr('pestaña adicional', 'additional tab')
                : tr('pestañas adicionales', 'additional tabs')}{' '}
              {tr('en segundo plano:', 'in background:')}{' '}
              {additionalSnapshots.map(s => s.document.name).join(', ')}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-neutral-800 bg-neutral-950/50">
        <button
          type="button"
          onClick={onDiscard}
          className="px-3.5 py-2 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded-lg text-xs font-medium flex items-center gap-1.5 transition active:scale-95"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>{tr('Descartar', 'Discard')}</span>
        </button>
        <button
          type="button"
          onClick={onRecover}
          className="px-4 py-2 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] rounded-lg text-xs font-bold shadow-md flex items-center gap-1.5 transition active:scale-95"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>
            {extraCount > 0
              ? tr(`Recuperar (${1 + extraCount} pestañas)`, `Recover (${1 + extraCount} tabs)`)
              : tr('Recuperar proyecto', 'Recover project')}
          </span>
        </button>
      </div>
    </DraggableFloatingWindow>
  );
};

interface UnsavedChangesModalProps {
  isOpen: boolean;
  documentName: string;
  pendingActionLabel: string;
  onSaveAndContinue: () => void;
  onDiscardAndContinue: () => void;
  onCancel: () => void;
}

export const UnsavedChangesModal: React.FC<UnsavedChangesModalProps> = ({
  isOpen,
  documentName,
  pendingActionLabel,
  onSaveAndContinue,
  onDiscardAndContinue,
  onCancel,
}) => {
  const { tr } = useI18n();
  if (!isOpen) return null;

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[120]"
      maxWidthClass="max-w-md"
      testId="unsaved-changes-modal"
    >
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800 bg-neutral-950/70 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-2.5">
          <GripHorizontal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
          <div className="p-1.5 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400">
            <AlertTriangle className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-semibold text-sm text-white">{tr('Cambios sin guardar', 'Unsaved changes')}</h3>
            <p className="text-[11px] text-neutral-400">{pendingActionLabel}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label={tr('Cancelar', 'Cancel')}
          className="p-1 text-neutral-400 hover:text-white hover:bg-neutral-800 rounded transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-3 text-xs">
        <div className="p-3 rounded-lg bg-amber-950/20 border border-amber-800/40 text-amber-200 leading-relaxed">
          {tr('El proyecto', 'Project')} <span className="font-semibold text-white">"{documentName}"</span>{' '}
          {tr('tiene cambios sin descargar. Si continúas sin guardar un archivo', 'has undownloaded changes. If you continue without saving a')}{' '}
          <span className="font-mono text-[var(--camaleon-accent)]">.cami</span>
          {tr(', estos cambios se reemplazarán.', ' file, these changes will be replaced.')}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 px-5 py-3.5 border-t border-neutral-800 bg-neutral-950/50">
        <button
          type="button"
          onClick={onCancel}
          className="px-3.5 py-2 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded-lg text-xs font-medium transition active:scale-95"
        >
          {tr('Cancelar', 'Cancel')}
        </button>
        <button
          type="button"
          onClick={onDiscardAndContinue}
          className="px-3.5 py-2 bg-red-950/70 hover:bg-red-900/80 border border-red-700/50 text-red-200 rounded-lg text-xs font-medium transition active:scale-95"
        >
          {tr('Descartar cambios', 'Discard changes')}
        </button>
        <button
          type="button"
          onClick={onSaveAndContinue}
          className="px-4 py-2 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] rounded-lg text-xs font-bold shadow-md flex items-center gap-1.5 transition active:scale-95"
        >
          <Save className="w-3.5 h-3.5" />
          <span>{tr('Guardar .cami y continuar', 'Save .cami and continue')}</span>
        </button>
      </div>
    </DraggableFloatingWindow>
  );
};
