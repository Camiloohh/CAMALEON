import React, { useEffect, useState } from 'react';
import {
  MaskSelectionConflictAction,
  ModifySelectionKind,
  SavedSelectionEntry,
  SelectionMode,
} from '../../types/editor';
import { X, Expand, Shrink, Sparkles, BookmarkPlus, FolderInput, Trash2, Layers, GripHorizontal } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { RangeSlider } from '../Common/RangeSlider';
import { NumberStepper } from '../Common/NumberStepper';
import { useI18n } from '../../i18n/useI18n';

interface ModifySelectionModalProps {
  isOpen: boolean;
  initialOperation?: ModifySelectionKind;
  onClose: () => void;
  onPreview?: (operation: ModifySelectionKind, radius: number) => void;
  onCancelPreview?: () => void;
  onApply: (operation: ModifySelectionKind, radius: number) => void;
}

const OP_META: Array<{ id: ModifySelectionKind; es: string; en: string; descEs: string; descEn: string }> = [
  { id: 'expand', es: 'Expandir', en: 'Expand', descEs: 'Amplía hacia afuera el contorno seleccionado.', descEn: 'Grows the selected contour outward.' },
  { id: 'contract', es: 'Contraer', en: 'Contract', descEs: 'Reduce hacia adentro el contorno seleccionado.', descEn: 'Shrinks the selected contour inward.' },
  { id: 'smooth', es: 'Suavizar / Redondear', en: 'Smooth / Round', descEs: 'Suaviza esquinas pronunciadas e irregularidades.', descEn: 'Smooths sharp corners and rough edges.' },
  { id: 'feather', es: 'Desvanecer (Feather)', en: 'Feather', descEs: 'Crea una transición progresiva en los bordes.', descEn: 'Creates a soft gradual edge transition.' },
];

export const ModifySelectionModal: React.FC<ModifySelectionModalProps> = ({
  isOpen,
  initialOperation = 'expand',
  onClose,
  onPreview,
  onCancelPreview,
  onApply,
}) => {
  const { tr } = useI18n();
  const [operation, setOperation] = useState<ModifySelectionKind>(initialOperation);
  const [radius, setRadius] = useState<number>(8);

  useEffect(() => {
    if (isOpen) {
      setOperation(initialOperation);
      setRadius(initialOperation === 'feather' ? 12 : 8);
    }
  }, [isOpen, initialOperation]);

  useEffect(() => {
    if (!isOpen || !onPreview) return;
    const clamped = Math.max(1, Math.min(150, Math.round(radius || 1)));
    const t = window.setTimeout(() => {
      onPreview(operation, clamped);
    }, 30);
    return () => window.clearTimeout(t);
  }, [isOpen, operation, radius, onPreview]);

  const handleCancel = () => {
    onCancelPreview?.();
    onClose();
  };

  if (!isOpen) return null;

  const curMeta = OP_META.find(m => m.id === operation) || OP_META[0];

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[130]"
      maxWidthClass="max-w-md"
      testId="modify-selection-modal"
    >
      <div
        data-floating-drag-handle="true"
        data-testid="modify-selection-header"
        className="flex items-center justify-between px-4 py-3 border-b border-neutral-800 bg-neutral-950/70 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-2 text-sm font-semibold">
          <GripHorizontal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
          {operation === 'contract' ? (
            <Shrink className="w-4 h-4 text-[var(--camaleon-accent)]" />
          ) : operation === 'feather' || operation === 'smooth' ? (
            <Sparkles className="w-4 h-4 text-[var(--camaleon-accent)]" />
          ) : (
            <Expand className="w-4 h-4 text-[var(--camaleon-accent)]" />
          )}
          <span>{tr('Modificar Selección', 'Modify Selection')}</span>
        </div>
        <button
          type="button"
          onClick={handleCancel}
          aria-label={tr('Cerrar modificación de selección', 'Close modify selection')}
          className="p-1 text-neutral-400 hover:text-white rounded hover:bg-neutral-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

        <form
          onSubmit={e => {
            e.preventDefault();
            onApply(operation, Math.max(1, Math.min(150, Math.round(radius))));
          }}
          className="p-4 space-y-4 text-xs"
        >
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium text-neutral-300">{tr('Operación', 'Operation')}</label>
            <div className="grid grid-cols-2 gap-1.5">
              {OP_META.map(m => (
                <button
                  key={m.id}
                  type="button"
                  data-testid={`modify-sel-op-${m.id}`}
                  onClick={() => setOperation(m.id)}
                  className={`px-2.5 py-2 rounded-lg border text-left transition cursor-pointer ${
                    operation === m.id
                      ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)] text-white font-semibold'
                      : 'bg-neutral-950/60 border-neutral-800 text-neutral-300 hover:border-neutral-700'
                  }`}
                >
                  {tr(m.es, m.en)}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-neutral-400 pt-0.5">{tr(curMeta.descEs, curMeta.descEn)}</p>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-medium text-neutral-300">{tr('Radio (píxeles)', 'Radius (pixels)')}</label>
              <NumberStepper
                size="sm"
                min={1}
                max={150}
                unit="px"
                ariaLabel={tr('Radio (píxeles)', 'Radius (pixels)')}
                dataTestId="modify-sel-radius-input"
                value={radius}
                onChange={e => setRadius(Math.max(1, Math.min(150, Number(e.target.value) || 1)))}
                className="w-[104px]"
              />
            </div>
            <RangeSlider
              min={1}
              max={150}
              value={radius}
              onChange={e => setRadius(Number(e.target.value))}
              unit="px"
              size="sm"
              aria-label={tr('Radio de selección', 'Selection radius')}
            />
            <div className="flex items-center gap-1.5">
              {[2, 5, 10, 20, 40].map(preset => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => setRadius(preset)}
                  className="px-2 py-0.5 bg-neutral-800 hover:bg-neutral-700 rounded text-[11px] font-mono text-neutral-300 cursor-pointer"
                >
                  {preset}px
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-800">
            <button
              type="button"
              data-testid="modify-sel-cancel-btn"
              onClick={handleCancel}
              className="px-3.5 py-1.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-lg cursor-pointer"
            >
              {tr('Cancelar', 'Cancel')}
            </button>
            <button
              type="submit"
              data-testid="modify-sel-confirm-btn"
              className="px-4 py-1.5 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-bold rounded-lg shadow cursor-pointer"
            >
              {tr('Aplicar', 'Apply')}
            </button>
          </div>
        </form>
    </DraggableFloatingWindow>
  );
};

interface SaveSelectionModalProps {
  isOpen: boolean;
  defaultName: string;
  previewThumbnailUrl?: string;
  onClose: () => void;
  onSave: (name: string) => void;
}

export const SaveSelectionModal: React.FC<SaveSelectionModalProps> = ({
  isOpen,
  defaultName,
  previewThumbnailUrl,
  onClose,
  onSave,
}) => {
  const { tr } = useI18n();
  const [name, setName] = useState(defaultName);

  useEffect(() => {
    if (isOpen) {
      setName(defaultName);
    }
  }, [isOpen, defaultName]);

  if (!isOpen) return null;

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[130]"
      maxWidthClass="max-w-sm"
      testId="save-selection-modal"
    >
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-4 py-3 border-b border-neutral-800 bg-neutral-950/70 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-2 text-sm font-semibold">
          <GripHorizontal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
          <BookmarkPlus className="w-4 h-4 text-[var(--camaleon-accent)]" />
          <span>{tr('Guardar Selección', 'Save Selection')}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr('Cerrar guardar selección', 'Close save selection')}
          className="p-1 text-neutral-400 hover:text-white rounded hover:bg-neutral-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <form
        onSubmit={e => {
          e.preventDefault();
          const trimmed = name.trim() || defaultName;
          onSave(trimmed);
        }}
        className="p-4 space-y-4 text-xs"
      >
        {previewThumbnailUrl && (
          <div className="flex items-center justify-center p-2 bg-neutral-950 border border-neutral-800 rounded-lg">
            <img
              src={previewThumbnailUrl}
              alt={tr('Vista previa de selección', 'Selection preview')}
              className="max-h-24 rounded border border-neutral-800 object-contain"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <label className="text-[11px] font-medium text-neutral-300">{tr('Nombre de la selección', 'Selection name')}</label>
          <input
            type="text"
            autoFocus
            data-testid="save-sel-name-input"
            value={name}
            onChange={e => setName(e.target.value)}
            placeholder={tr('Ej. Silueta Principal', 'e.g. Main Silhouette')}
            className="w-full px-3 py-2 bg-neutral-950 border border-neutral-700 rounded-lg text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-800">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-lg cursor-pointer"
          >
            {tr('Cancelar', 'Cancel')}
          </button>
          <button
            type="submit"
            data-testid="save-sel-confirm-btn"
            className="px-4 py-1.5 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-bold rounded-lg shadow cursor-pointer"
          >
            {tr('Guardar', 'Save')}
          </button>
        </div>
      </form>
    </DraggableFloatingWindow>
  );
};

interface LoadSelectionModalProps {
  isOpen: boolean;
  savedSelections: SavedSelectionEntry[];
  hasActiveSelection: boolean;
  onClose: () => void;
  onLoad: (selectionId: string, mode: SelectionMode) => void;
  onDelete: (selectionId: string) => void;
}

export const LoadSelectionModal: React.FC<LoadSelectionModalProps> = ({
  isOpen,
  savedSelections,
  hasActiveSelection,
  onClose,
  onLoad,
  onDelete,
}) => {
  const { tr } = useI18n();
  const [selectedId, setSelectedId] = useState<string>('');
  const [mode, setMode] = useState<SelectionMode>('new');

  useEffect(() => {
    if (isOpen) {
      setSelectedId(savedSelections[0]?.id || '');
      setMode('new');
    }
  }, [isOpen, savedSelections]);

  if (!isOpen) return null;

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[130]"
      maxWidthClass="max-w-md"
      testId="load-selection-modal"
    >
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-4 py-3 border-b border-neutral-800 bg-neutral-950/70 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-2 text-sm font-semibold">
          <GripHorizontal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
          <FolderInput className="w-4 h-4 text-[var(--camaleon-accent)]" />
          <span>{tr('Cargar Selección', 'Load Selection')}</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr('Cerrar cargar selección', 'Close load selection')}
          className="p-1 text-neutral-400 hover:text-white rounded hover:bg-neutral-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

        <div className="p-4 space-y-4 text-xs">
          {savedSelections.length === 0 ? (
            <div className="py-8 text-center text-neutral-400 space-y-1">
              <p className="font-medium text-neutral-300">{tr('No hay selecciones guardadas', 'No saved selections')}</p>
              <p className="text-[11px] text-neutral-500">
                {tr(
                  'Crea una selección y usa «Seleccionar → Guardar selección...» para reutilizarla luego.',
                  'Create a selection and use "Select → Save selection..." to reuse it later.'
                )}
              </p>
            </div>
          ) : (
            <>
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {savedSelections.map(entry => {
                  const isSel = selectedId === entry.id;
                  return (
                    <div
                      key={entry.id}
                      onClick={() => setSelectedId(entry.id)}
                      data-testid={`saved-sel-item-${entry.id}`}
                      className={`flex items-center justify-between gap-2.5 p-2 rounded-lg border cursor-pointer transition ${
                        isSel
                          ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]'
                          : 'bg-neutral-950/60 border-neutral-800 hover:border-neutral-700'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-10 h-10 rounded bg-neutral-950 border border-neutral-800 overflow-hidden shrink-0 flex items-center justify-center">
                          {entry.thumbnailUrl ? (
                            <img src={entry.thumbnailUrl} alt={entry.name} className="w-full h-full object-contain" />
                          ) : (
                            <span className="text-[11px] text-neutral-600">SEL</span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">{entry.name}</div>
                          <div className="text-[11px] text-neutral-400 font-mono">
                            {entry.width} × {entry.height} px
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={e => {
                          e.stopPropagation();
                          onDelete(entry.id);
                        }}
                        aria-label={tr(`Eliminar selección ${entry.name}`, `Delete selection ${entry.name}`)}
                        className="p-1.5 text-neutral-500 hover:text-red-400 hover:bg-red-950/30 rounded cursor-pointer"
                        title={tr('Eliminar selección guardada', 'Delete saved selection')}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium text-neutral-300">{tr('Operación sobre la selección actual', 'Operation on current selection')}</label>
                <div className="grid grid-cols-2 gap-1.5">
                  {(
                    [
                      { id: 'new', label: tr('Nueva selección', 'New selection') },
                      { id: 'add', label: tr('Añadir a selección', 'Add to selection'), disabled: !hasActiveSelection },
                      { id: 'subtract', label: tr('Restar de selección', 'Subtract from selection'), disabled: !hasActiveSelection },
                      { id: 'intersect', label: tr('Formar intersección', 'Intersect with selection'), disabled: !hasActiveSelection },
                    ] satisfies Array<{ id: SelectionMode; label: string; disabled?: boolean }>
                  ).map(opt => (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={Boolean(opt.disabled)}
                      onClick={() => setMode(opt.id)}
                      className={`px-2.5 py-1.5 rounded-lg border text-left transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        mode === opt.id
                          ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)] text-white font-medium'
                          : 'bg-neutral-950/60 border-neutral-800 text-neutral-300 hover:border-neutral-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-neutral-800">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-lg cursor-pointer"
            >
              {tr('Cancelar', 'Cancel')}
            </button>
            {savedSelections.length > 0 && (
              <button
                type="button"
                disabled={!selectedId}
                data-testid="load-sel-confirm-btn"
                onClick={() => selectedId && onLoad(selectedId, mode)}
                className="px-4 py-1.5 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-bold rounded-lg shadow cursor-pointer disabled:opacity-40"
              >
                {tr('Cargar', 'Load')}
              </button>
            )}
          </div>
        </div>
    </DraggableFloatingWindow>
  );
};

interface MaskSelectionConfirmModalProps {
  isOpen: boolean;
  layerName: string;
  onAction: (action: MaskSelectionConflictAction) => void;
  onCancel: () => void;
}

export const MaskSelectionConfirmModal: React.FC<MaskSelectionConfirmModalProps> = ({
  isOpen,
  layerName,
  onAction,
  onCancel,
}) => {
  const { tr } = useI18n();
  if (!isOpen) return null;

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[130]"
      maxWidthClass="max-w-md"
      testId="mask-selection-confirm-modal"
    >
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-4 py-3 border-b border-neutral-800 bg-neutral-950/70 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-2 text-sm font-semibold">
          <GripHorizontal className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
          <Layers className="w-4 h-4 text-[var(--camaleon-accent)]" />
          <span>{tr('La capa ya tiene una máscara', 'Layer already has a mask')}</span>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label={tr('Cerrar confirmación de máscara', 'Close mask confirmation')}
          className="p-1 text-neutral-400 hover:text-white rounded hover:bg-neutral-800 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 space-y-4 text-xs">
        <p className="text-neutral-300 leading-relaxed">
          {tr('La capa ', 'Layer ')}
          <span className="font-semibold text-white">«{layerName}»</span>{' '}
          {tr(
            'ya contiene una máscara de capa. ¿Cómo deseas combinar la selección activa con esa máscara?',
            'already has a layer mask. How do you want to combine the active selection with it?'
          )}
        </p>

        <div className="grid grid-cols-1 gap-2">
          <button
            type="button"
            data-testid="mask-conflict-replace"
            onClick={() => onAction('replace')}
            className="px-3 py-2 rounded-lg bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-bold text-left flex items-center justify-between cursor-pointer"
          >
            <span>{tr('Reemplazar máscara', 'Replace mask')}</span>
            <span className="text-[11px] font-medium opacity-80">{tr('Usa solo la selección actual', 'Use only current selection')}</span>
          </button>
          <button
            type="button"
            data-testid="mask-conflict-add"
            onClick={() => onAction('add')}
            className="px-3 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-white font-medium text-left flex items-center justify-between cursor-pointer"
          >
            <span>{tr('Añadir a la máscara', 'Add to mask')}</span>
            <span className="text-[11px] text-neutral-400">{tr('Revela también el área seleccionada', 'Also reveal selected area')}</span>
          </button>
          <button
            type="button"
            data-testid="mask-conflict-subtract"
            onClick={() => onAction('subtract')}
            className="px-3 py-2 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-white font-medium text-left flex items-center justify-between cursor-pointer"
          >
            <span>{tr('Restar de la máscara', 'Subtract from mask')}</span>
            <span className="text-[11px] text-neutral-400">{tr('Oculta el área seleccionada', 'Hide selected area')}</span>
          </button>
        </div>

        <div className="flex justify-end pt-2 border-t border-neutral-800">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-1.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-lg cursor-pointer"
          >
            {tr('Cancelar', 'Cancel')}
          </button>
        </div>
      </div>
    </DraggableFloatingWindow>
  );
};
