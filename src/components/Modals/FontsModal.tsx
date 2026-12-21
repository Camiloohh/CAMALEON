import React, { useState, useRef } from 'react';
import { CustomFont } from '../../types/editor';
import {
  installFontFile,
  uninstallCustomFont,
  formatFileSize,
} from '../../utils/fonts';
import { Type, Upload, Trash2, X, Check, AlertCircle, FileText, GripHorizontal } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { RangeSlider } from '../Common/RangeSlider';
import { useI18n } from '../../i18n/useI18n';

interface FontsModalProps {
  isOpen: boolean;
  onClose: () => void;
  customFonts: CustomFont[];
  onFontsUpdated: (fonts: CustomFont[]) => void;
  onSelectFont?: (fontFamily: string) => void;
}

export const FontsModal: React.FC<FontsModalProps> = ({
  isOpen,
  onClose,
  customFonts,
  onFontsUpdated,
  onSelectFont,
}) => {
  const { tr } = useI18n();
  const [isDragging, setIsDragging] = useState(false);
  const [previewText, setPreviewText] = useState(() => tr('Camaleon Studio — Tipografía Personalizada 1234567890', 'Camaleon Studio — Custom Typography 1234567890'));
  const [previewSize, setPreviewSize] = useState(24);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  if (!isOpen) return null;

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setIsProcessing(true);
    setStatusMessage(null);

    let installedCount = 0;
    const errors: string[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      try {
        await installFontFile(file);
        installedCount++;
      } catch (err: any) {
        errors.push(`${file.name}: ${err?.message || tr('Error desconocido', 'Unknown error')}`);
      }
    }

    setIsProcessing(false);

    if (installedCount > 0) {
      // Reload updated fonts list
      const { loadStoredCustomFontsAsync } = await import('../../utils/fonts');
      const updated = await loadStoredCustomFontsAsync();
      onFontsUpdated(updated);

      if (errors.length === 0) {
        setStatusMessage({
          text: tr(
            `Se ${installedCount === 1 ? 'ha instalado 1 fuente' : `han instalado ${installedCount} fuentes`} correctamente.`,
            `Successfully installed ${installedCount === 1 ? '1 font' : `${installedCount} fonts`}.`
          ),
          type: 'success',
        });
      } else {
        setStatusMessage({
          text: tr(
            `Instaladas ${installedCount} fuentes. Errores: ${errors.join(', ')}`,
            `Installed ${installedCount} fonts. Errors: ${errors.join(', ')}`
          ),
          type: 'error',
        });
      }
    } else if (errors.length > 0) {
      setStatusMessage({
        text: tr(`Error al instalar: ${errors.join(', ')}`, `Install failed: ${errors.join(', ')}`),
        type: 'error',
      });
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (confirm(tr(`¿Desinstalar la fuente "${name}"?`, `Uninstall font "${name}"?`))) {
      const remaining = await uninstallCustomFont(id);
      onFontsUpdated(remaining);
      setStatusMessage({
        text: tr(`Fuente "${name}" desinstalada.`, `Font "${name}" uninstalled.`),
        type: 'success',
      });
    }
  };

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[150]"
      maxWidthClass="max-w-2xl"
      extraCardClass="max-h-[85vh] flex flex-col"
      testId="fonts-modal"
    >
      {/* Header */}
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-6 py-4 border-b border-neutral-800 bg-neutral-950/70 shrink-0 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-3">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <div className="w-8 h-8 rounded-lg bg-[var(--camaleon-accent)]/20 text-[var(--camaleon-accent)] flex items-center justify-center">
            <Type className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">{tr('Instalar y Gestionar Fuentes', 'Install & Manage Fonts')}</h2>
            <p className="text-xs text-neutral-400">
              {tr('Soporta todos los formatos tipográficos: .TTF, .OTF, .WOFF, .WOFF2', 'Supports all font formats: .TTF, .OTF, .WOFF, .WOFF2')}
            </p>
          </div>
        </div>
        <button
          onClick={onClose}
          aria-label={tr('Cerrar', 'Close')}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Status Message */}
          {statusMessage && (
            <div
              className={`p-3 rounded-lg flex items-center gap-2 text-xs border ${
                statusMessage.type === 'success'
                  ? 'bg-[var(--camaleon-accent)]/10 border-[var(--camaleon-accent)]/50 text-[var(--camaleon-accent)]'
                  : 'bg-red-950/40 border-red-500/50 text-red-300'
              }`}
            >
              {statusMessage.type === 'success' ? (
                <Check className="w-4 h-4 shrink-0 text-[var(--camaleon-accent)]" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
              )}
              <span>{statusMessage.text}</span>
            </div>
          )}

          {/* Drag & Drop Upload Zone */}
          <div
            onDragOver={e => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={e => {
              e.preventDefault();
              setIsDragging(false);
              handleFiles(e.dataTransfer.files);
            }}
            onClick={() => fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-xl p-6 text-center cursor-pointer transition flex flex-col items-center justify-center gap-2.5 ${
              isDragging
                ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/20 ring-2 ring-[var(--camaleon-accent)]'
                : 'border-neutral-700 bg-neutral-950/40 hover:bg-neutral-950/70 hover:border-[var(--camaleon-accent)]/60'
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".ttf,.otf,.woff,.woff2,.eot,font/*"
              onChange={e => handleFiles(e.target.files)}
              className="hidden"
            />
            <div className="w-10 h-10 rounded-full bg-[var(--camaleon-accent)]/20 text-[var(--camaleon-accent)] flex items-center justify-center">
              <Upload className="w-5 h-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">
                {isProcessing ? tr('Instalando fuente...', 'Installing font...') : tr('Haz clic o arrastra archivos de fuente aquí', 'Click or drop font files here')}
              </p>
              <p className="text-xs text-neutral-400 mt-0.5">
                {tr('Archivos compatibles: TrueType (.ttf), OpenType (.otf), Web Fonts (.woff, .woff2)', 'Supported files: TrueType (.ttf), OpenType (.otf), Web Fonts (.woff, .woff2)')}
              </p>
            </div>
          </div>

          {/* Sample text preview options */}
          {customFonts.length > 0 && (
            <div className="flex items-center justify-between gap-3 p-3 bg-neutral-950/50 rounded-lg border border-neutral-800 text-xs">
              <div className="flex-1">
                <label className="block text-[11px] text-neutral-400 uppercase font-semibold mb-1">
                  {tr('Texto de Muestra', 'Sample Text')}
                </label>
                <input
                  type="text"
                  value={previewText}
                  onChange={e => setPreviewText(e.target.value)}
                  className="w-full bg-neutral-800 border border-neutral-700 rounded px-2.5 py-1 text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
                />
              </div>
              <div className="w-28 shrink-0">
                <label className="block text-[11px] text-neutral-400 uppercase font-semibold mb-1">
                  {tr('Tamaño:', 'Size:')} {previewSize}px
                </label>
                <RangeSlider
                  min={14}
                  max={48}
                  value={previewSize}
                  onChange={e => setPreviewSize(Number(e.target.value))}
                  unit="px"
                  size="sm"
                  aria-label={tr('Tamaño de muestra', 'Sample size')}
                />
              </div>
            </div>
          )}

          {/* Installed Fonts List */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-neutral-400">
                {tr('Fuentes Instaladas', 'Installed Fonts')} ({customFonts.length})
              </span>
            </div>

            {customFonts.length === 0 ? (
              <div className="p-8 border border-neutral-800 rounded-xl text-center text-neutral-500 space-y-2">
                <FileText className="w-8 h-8 mx-auto text-neutral-600 opacity-60" />
                <p className="text-sm font-medium">{tr('Aún no has instalado fuentes personalizadas', 'No custom fonts installed yet')}</p>
                <p className="text-xs text-neutral-500 max-w-sm mx-auto">
                  {tr('Sube cualquier archivo de fuente para utilizarlo en tus capas de texto y diseños en Camaleon.', 'Upload any font file to use it in your text layers and designs in Camaleon.')}
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {customFonts.map(font => (
                  <div
                    key={font.id}
                    className="p-3.5 bg-neutral-950/60 border border-neutral-800 rounded-xl hover:border-neutral-700 transition space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="font-semibold text-white text-sm truncate">{font.name}</span>
                        <span className="px-1.5 py-0.5 rounded text-[11px] uppercase font-bold tracking-wider bg-[var(--camaleon-accent)]/20 text-[var(--camaleon-accent)] border border-[var(--camaleon-accent)]/30">
                          {font.format}
                        </span>
                        <span className="text-[11px] text-neutral-500 truncate">({font.fileName})</span>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-[11px] text-neutral-500 font-mono">
                          {formatFileSize(font.fileSize)}
                        </span>
                        {onSelectFont && (
                          <button
                            onClick={() => {
                              onSelectFont(`'${font.name}', sans-serif`);
                              onClose();
                            }}
                            className="px-2.5 py-1 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] rounded text-xs font-bold transition"
                            title={tr('Usar esta fuente en la herramienta de texto', 'Use this font in the text tool')}
                          >
                            {tr('Usar Fuente', 'Use Font')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDelete(font.id, font.name)}
                          aria-label={tr(`Desinstalar fuente ${font.name}`, `Uninstall font ${font.name}`)}
                          className="p-1 text-neutral-500 hover:text-red-400 hover:bg-red-950/40 rounded transition"
                          title={tr('Desinstalar fuente', 'Uninstall font')}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Live Font Sample rendering */}
                    <div
                      className="p-3 bg-neutral-900 rounded-lg border border-neutral-800/80 overflow-x-auto text-neutral-100"
                      style={{
                        fontFamily: `'${font.name}', sans-serif`,
                        fontSize: `${previewSize}px`,
                      }}
                    >
                      {previewText}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-3 border-t border-neutral-800 bg-neutral-950/70 flex items-center justify-end shrink-0">
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded-lg text-xs font-medium transition"
          >
            {tr('Listo / Cerrar', 'Done / Close')}
          </button>
        </div>
    </DraggableFloatingWindow>
  );
};
