import React, { useState, useEffect, useRef } from 'react';
import { Save, X, GripHorizontal } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { downloadProjectName, sanitizeProjectFileName } from '../../utils/projectSave';
import { useI18n } from '../../i18n/useI18n';

interface SaveAsModalProps {
  isOpen: boolean;
  currentName: string;
  onConfirm: (newName: string) => void;
  onClose: () => void;
}

export const SaveAsModal: React.FC<SaveAsModalProps> = ({
  isOpen,
  currentName,
  onConfirm,
  onClose,
}) => {
  const { tr } = useI18n();
  const [name, setName] = useState(currentName);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setName(currentName);
      setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 20);
    }
  }, [isOpen, currentName]);

  if (!isOpen) return null;

  const trimmed = downloadProjectName(name);
  const previewFile = `${sanitizeProjectFileName(trimmed || 'proyecto')}.cami`;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!trimmed) return;
    onConfirm(name);
  };

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[115]"
      maxWidthClass="max-w-md"
      testId="save-as-modal"
    >
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800 bg-neutral-950/70 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-2.5">
          <GripHorizontal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
          <div className="p-1.5 rounded-lg bg-[var(--camaleon-accent)]/10 border border-[var(--camaleon-accent)]/30 text-[var(--camaleon-accent)]">
            <Save className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-semibold text-sm text-white">{tr('Guardar proyecto como', 'Save project as')}</h3>
            <p className="text-[11px] text-neutral-400">{tr('Asigna el nuevo nombre del archivo .cami', 'Assign a new name for the .cami file')}</p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr('Cerrar ventana', 'Close window')}
          className="p-1 text-neutral-400 hover:text-white hover:bg-neutral-800 rounded transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form onSubmit={handleSubmit}>
        <div className="p-5 space-y-3">
          <div>
            <label
              htmlFor="save-as-name-input"
              className="block text-xs font-medium text-neutral-300 mb-1.5"
            >
              {tr('Nombre del proyecto', 'Project name')}
            </label>
            <input
              ref={inputRef}
              id="save-as-name-input"
              type="text"
              value={name}
              onChange={e => setName(e.target.value)}
              onKeyDown={e => {
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  onClose();
                }
              }}
              placeholder={tr('Mi Diseño', 'My Design')}
              className="w-full px-3 py-2 bg-neutral-950 border border-neutral-700 rounded-lg text-sm text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
          </div>

          <div className="text-[11px] text-neutral-400 flex items-center justify-between bg-neutral-950/60 px-3 py-2 rounded-lg border border-neutral-800/80">
            <span>{tr('Archivo de salida:', 'Output file:')}</span>
            <span className="font-mono text-[var(--camaleon-accent)] truncate max-w-[240px]">
              {previewFile}
            </span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2.5 px-5 py-3.5 border-t border-neutral-800 bg-neutral-950/50">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded-lg text-xs font-medium transition active:scale-95"
          >
            {tr('Cancelar', 'Cancel')}
          </button>
          <button
            type="submit"
            disabled={!trimmed}
            className="px-4 py-2 bg-[var(--camaleon-accent)] hover:brightness-110 disabled:opacity-40 text-[var(--camaleon-accent-contrast)] rounded-lg text-xs font-bold shadow-md flex items-center gap-1.5 transition active:scale-95"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{tr('Guardar .cami', 'Save .cami')}</span>
          </button>
        </div>
      </form>
    </DraggableFloatingWindow>
  );
};
