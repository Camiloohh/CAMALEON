import React, { useEffect, useRef } from 'react';
import { AlertCircle, CheckCircle2, FileArchive, Loader2, X } from 'lucide-react';
import type { ProjectImportProgressState } from '../../utils/projectImportProgress';
import { Modal } from '../Common/Modal';
import { useI18n } from '../../i18n/useI18n';

interface ProjectImportModalProps {
  progress: ProjectImportProgressState | null;
  onDismiss: () => void;
}

export const ProjectImportModal: React.FC<ProjectImportModalProps> = ({
  progress,
  onDismiss,
}) => {
  const { tr } = useI18n();
  const logEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    logEndRef.current?.scrollIntoView({ block: 'nearest' });
  }, [progress?.logs.length, progress?.currentStageTitle]);

  if (!progress || !progress.isOpen) return null;

  const isError = Boolean(progress.errorMessage);
  const isComplete = progress.percent >= 100 && !isError;

  return (
    <Modal
      isOpen={progress.isOpen}
      onClose={isError ? onDismiss : undefined}
      closeOnEscape={isError}
      backdropMode="dimmed"
      zIndexClass="z-[130]"
      ariaLabelledBy="project-import-modal-title"
      testId="project-import-modal"
      backdropClassName="select-none"
      dialogClassName="w-full max-w-md bg-neutral-900 border border-neutral-800 rounded-xl shadow-2xl overflow-hidden text-neutral-100"
      dialogDataAttributes={{ 'data-floating-window': 'true' }}
    >
      <div>
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-neutral-800 bg-neutral-950/75">
          <div className="flex items-center gap-2.5 min-w-0">
            {isError ? (
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
            ) : isComplete ? (
              <CheckCircle2 className="w-4 h-4 text-[var(--camaleon-accent)] shrink-0" />
            ) : (
              <Loader2 className="w-4 h-4 text-[var(--camaleon-accent)] animate-spin shrink-0" />
            )}
            <div className="min-w-0">
              <h2
                id="project-import-modal-title"
                className="text-sm font-semibold text-neutral-100 truncate"
              >
                {tr('Importando proyecto', 'Importing project')}
              </h2>
              <p className="text-[11px] text-neutral-400 truncate" title={progress.fileName}>
                {progress.fileName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-800 border border-neutral-700 text-[11px] font-mono uppercase text-neutral-300">
              <FileArchive className="w-3 h-3 text-[var(--camaleon-accent)]" />
              {progress.format}
            </span>
            {isError && (
              <button
                type="button"
                onClick={onDismiss}
                aria-label={tr('Cerrar ventana de importación', 'Close import window')}
                className="p-1 text-neutral-400 hover:text-white rounded transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* Progress percentage + bar */}
        <div className="px-4 pt-4 pb-3 space-y-2.5">
          <div className="flex items-baseline justify-between gap-3">
            <span
              data-testid="project-import-stage"
              className={`text-xs font-medium truncate ${
                isError ? 'text-red-300' : 'text-neutral-200'
              }`}
            >
              {progress.currentStageTitle}
            </span>
            <span
              data-testid="project-import-percent"
              className={`text-sm font-mono font-bold tabular-nums shrink-0 ${
                isError ? 'text-red-400' : 'text-[var(--camaleon-accent)]'
              }`}
            >
              {progress.percent}%
            </span>
          </div>

          <div
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress.percent}
            className="w-full h-2 rounded-full bg-neutral-950 border border-neutral-800 overflow-hidden"
          >
            <div
              className={`h-full transition-[width] duration-150 ease-out rounded-full ${
                isError ? 'bg-red-500' : 'bg-[var(--camaleon-accent)]'
              }`}
              style={{ width: `${Math.max(2, Math.min(100, progress.percent))}%` }}
            />
          </div>
        </div>

        {/* Visual chronological log */}
        <div className="px-4 pb-4">
          <div className="text-[11px] uppercase tracking-wider font-semibold text-neutral-500 mb-1.5">
            {tr('Registro de importación', 'Import log')}
          </div>
          <div
            data-testid="project-import-log"
            className="max-h-48 overflow-y-auto rounded-lg bg-neutral-950/90 border border-neutral-800/90 divide-y divide-neutral-800/60"
          >
            {progress.logs.map(entry => (
              <div
                key={entry.id}
                data-log-status={entry.status}
                className="flex items-start gap-2.5 px-3 py-2 text-xs"
              >
                <div className="pt-0.5 shrink-0">
                  {entry.status === 'done' && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                  )}
                  {entry.status === 'active' && (
                    <Loader2 className="w-3.5 h-3.5 text-[var(--camaleon-accent)] animate-spin" />
                  )}
                  {entry.status === 'pending' && (
                    <span className="block w-3.5 h-3.5 rounded-full border border-neutral-600" />
                  )}
                  {entry.status === 'error' && (
                    <AlertCircle className="w-3.5 h-3.5 text-red-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div
                    className={`font-medium leading-snug ${
                      entry.status === 'active'
                        ? 'text-white'
                        : entry.status === 'error'
                        ? 'text-red-300'
                        : 'text-neutral-300'
                    }`}
                  >
                    {entry.label}
                  </div>
                  {entry.detail && (
                    <div className="text-[11px] font-mono text-neutral-500 truncate mt-0.5">
                      {entry.detail}
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div ref={logEndRef} />
          </div>

          {isError && (
            <div className="mt-3 flex items-center justify-between gap-3 rounded-lg border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-200">
              <span className="flex-1">{progress.errorMessage}</span>
              <button
                type="button"
                onClick={onDismiss}
                className="px-2.5 py-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-100 font-medium shrink-0 cursor-pointer"
              >
                {tr('Cerrar', 'Close')}
              </button>
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
};
