import React from 'react';
import { AIModelId, AI_MODEL_REGISTRY, DownloadProgressInfo } from '../../ai/aiModelManager';
import { getLocalizedAiModel } from '../../i18n/domainLabels';
import { Download, HardDrive, ShieldCheck, Sparkles, X, AlertTriangle, Loader2, GripHorizontal } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { useI18n } from '../../i18n/useI18n';

interface AIModelDownloadModalProps {
  isOpen: boolean;
  modelId: AIModelId | null;
  isDownloading: boolean;
  progress: DownloadProgressInfo | null;
  error: string | null;
  onConfirmDownload: () => void;
  onCancel: () => void;
}

function formatMB(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1);
}

export const AIModelDownloadModal: React.FC<AIModelDownloadModalProps> = ({
  isOpen,
  modelId,
  isDownloading,
  progress,
  error,
  onConfirmDownload,
  onCancel,
}) => {
  const { tr, locale } = useI18n();
  if (!isOpen || !modelId) return null;
  const meta = AI_MODEL_REGISTRY[modelId];
  const localizedMeta = getLocalizedAiModel(meta, locale);
  const sizeLabel = `${meta.estimatedMB.toFixed(1)} MB`;

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[150]"
      maxWidthClass="max-w-md"
      extraCardClass="rounded-2xl"
      testId="ai-download-consent-modal"
    >
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800 bg-neutral-950/80 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-2.5">
          <GripHorizontal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
          <div className="w-8 h-8 rounded-lg bg-[var(--camaleon-accent)]/15 border border-[var(--camaleon-accent)]/40 flex items-center justify-center text-[var(--camaleon-accent)]">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white leading-tight">
              {tr('Descarga de Modelo de IA Local', 'Local AI Model Download')}
            </h3>
            <p className="text-[11px] text-neutral-400">{localizedMeta.title}</p>
          </div>
        </div>
        {!isDownloading && (
          <button
            type="button"
            onClick={onCancel}
            aria-label={tr('Cerrar aviso de descarga', 'Close download notice')}
            className="p-1 text-neutral-400 hover:text-white rounded-lg hover:bg-neutral-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

        <div className="p-5 space-y-4 text-xs">
          <div className="flex items-start gap-3 p-3.5 rounded-xl bg-neutral-950/70 border border-neutral-800">
            <Download className="w-4 h-4 text-[var(--camaleon-accent)] shrink-0 mt-0.5" />
            <div className="space-y-1.5 leading-relaxed text-neutral-300">
              <p>
                {tr('La función', 'The feature')} <strong className="text-white">{localizedMeta.featureLabel}</strong> {tr('necesita descargar', 'needs to download')}{' '}
                <span
                  data-testid="ai-download-size-badge"
                  className="inline-flex items-center px-1.5 py-0.5 rounded bg-[var(--camaleon-accent)]/20 text-[var(--camaleon-accent)] font-mono font-semibold"
                >
                  ~{sizeLabel}
                </span>{' '}
                {tr('de dependencias de IA para funcionar.', 'of AI dependencies to run.')}
              </p>
              <p className="text-[11px] text-neutral-400">{meta.description}</p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-[11px]">
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-neutral-800/50 border border-neutral-800 text-neutral-300">
              <HardDrive className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <span>{tr('Descarga única (caché local)', 'One-time download (local cache)')}</span>
            </div>
            <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-neutral-800/50 border border-neutral-800 text-neutral-300">
              <ShieldCheck className="w-3.5 h-3.5 text-[var(--camaleon-accent)] shrink-0" />
              <span>{tr('100% gratis y privado', '100% free and private')}</span>
            </div>
          </div>

          <p className="text-[11px] text-neutral-400 leading-relaxed">
            {tr('Una vez descargado, el modelo quedará guardado en tu navegador y', 'Once downloaded, the model is cached in your browser and')}{' '}
            <span className="text-neutral-200 font-medium">{tr('este aviso no volverá a aparecer', 'this prompt will not appear again')}</span>.
          </p>

          {isDownloading && (
            <div
              data-testid="ai-download-progress"
              className="p-3 rounded-xl bg-neutral-950 border border-neutral-800 space-y-2"
            >
              <div className="flex items-center justify-between text-[11px]">
                <span className="flex items-center gap-1.5 text-neutral-200 font-medium">
                  <Loader2 className="w-3.5 h-3.5 text-[var(--camaleon-accent)] animate-spin" />
                  <span>{progress?.statusText || tr('Preparando descarga...', 'Preparing download...')}</span>
                </span>
                <span className="font-mono text-[var(--camaleon-accent)] font-semibold">
                  {progress ? `${progress.percent}%` : '0%'}
                </span>
              </div>
              <div className="w-full h-2 bg-neutral-800 rounded-full overflow-hidden">
                <div
                  className="h-full bg-[var(--camaleon-accent)] transition-all duration-150"
                  style={{ width: `${Math.max(4, progress?.percent || 0)}%` }}
                />
              </div>
              {progress && progress.totalBytes > 1 && (
                <div className="flex justify-between text-[11px] font-mono text-neutral-500">
                  <span>{formatMB(progress.loadedBytes)} MB</span>
                  <span>{formatMB(progress.totalBytes)} MB</span>
                </div>
              )}
            </div>
          )}

          {error && (
            <div
              data-testid="ai-download-error"
              className="flex items-start gap-2 p-3 rounded-xl bg-red-950/40 border border-red-700/60 text-red-200 text-[11px]"
            >
              <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-neutral-800">
            <button
              type="button"
              data-testid="ai-download-cancel-btn"
              onClick={onCancel}
              className="px-4 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 font-medium transition cursor-pointer"
            >
              {tr('Cancelar', 'Cancel')}
            </button>
            <button
              type="button"
              data-testid="ai-download-confirm-btn"
              disabled={isDownloading}
              onClick={onConfirmDownload}
              className="px-4 py-2 rounded-lg bg-[var(--camaleon-accent)] hover:brightness-110 disabled:opacity-50 text-[var(--camaleon-accent-contrast)] font-bold shadow flex items-center gap-1.5 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>
                {isDownloading
                  ? tr('Descargando...', 'Downloading...')
                  : error
                  ? tr(`Reintentar (${sizeLabel})`, `Retry (${sizeLabel})`)
                  : tr(`Descargar y usar (${sizeLabel})`, `Download and use (${sizeLabel})`)}
              </span>
            </button>
          </div>
        </div>
    </DraggableFloatingWindow>
  );
};
