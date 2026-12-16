import { HardnessPreviewIcon } from './HardnessPreviewIcon';
import { MarqueeProportionMode, SelectionMode } from '../../types/editor';
import { X, SlidersHorizontal, Sparkles, ScanSearch } from 'lucide-react';
import type { ToolOptionsBarProps } from './types';
import { CompactSliderControl } from './CompactSliderControl';

type Props = Pick<ToolOptionsBarProps,
  'activeTool' | 'selectionSettings' | 'onUpdateSelectionSettings'
  | 'hasSelection' | 'onInvertSelection' | 'onDeselect' | 'onOpenModifySelection'
  | 'onAiDetectObjects' | 'onAiRemoveSelectedObject' | 'detectedObjectsCount'
  | 'onClearDetectedObjects' | 'isAiBusy'
>;

export function SelectionOptions({
  activeTool,
  selectionSettings,
  onUpdateSelectionSettings,
  hasSelection = false,
  onInvertSelection,
  onDeselect,
  onOpenModifySelection,
  onAiDetectObjects,
  onAiRemoveSelectedObject,
  detectedObjectsCount = 0,
  onClearDetectedObjects,
  isAiBusy = false,
}: Props) {
  if (!selectionSettings || !onUpdateSelectionSettings) return null;
  return (
    <div className="flex items-center gap-2.5 shrink-0" data-testid="selection-options-bar">
      {/* Selection Combine Modes */}
      <div className="flex items-center bg-neutral-800/90 border border-neutral-700/80 rounded overflow-hidden">
        {(
          [
            { id: 'new', label: 'Nueva', title: 'Nueva selección' },
            { id: 'add', label: 'Añadir', title: 'Añadir a selección (Shift)' },
            { id: 'subtract', label: 'Restar', title: 'Restar de selección (Alt)' },
            { id: 'intersect', label: 'Intersecar', title: 'Intersecar con selección (Shift+Alt)' },
          ] as Array<{ id: SelectionMode; label: string; title: string }>
        ).map(m => {
          const active = selectionSettings.mode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              data-testid={`sel-mode-${m.id}`}
              onClick={() => onUpdateSelectionSettings({ mode: m.id })}
              title={m.title}
              className={`px-2 py-1 text-[11px] font-medium transition cursor-pointer ${
                active
                  ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold'
                  : 'text-neutral-300 hover:text-white hover:bg-neutral-700/60'
              }`}
            >
              {m.label}
            </button>
          );
        })}
      </div>

      <div className="h-4 w-px bg-neutral-800 shrink-0" />

      {activeTool === 'select-brush' && (
        <>
          <CompactSliderControl
            label="Tamaño"
            testId="sel-brush-size-input"
            value={selectionSettings.brushSize}
            min={1}
            max={500}
            unit="px"
            onChange={val => onUpdateSelectionSettings({ brushSize: val })}
          />
          <CompactSliderControl
            label="Dureza"
            testId="sel-brush-hardness-input"
            value={selectionSettings.brushHardness}
            min={0}
            max={100}
            unit="%"
            leadingIcon={<HardnessPreviewIcon hardness={selectionSettings.brushHardness} />}
            onChange={val => onUpdateSelectionSettings({ brushHardness: val })}
          />
        </>
      )}

      {activeTool !== 'select-brush' && (
        <>
          <CompactSliderControl
            label="Desvanecer"
            testId="sel-feather-input"
            value={selectionSettings.feather}
            min={0}
            max={100}
            unit="px"
            onChange={val => onUpdateSelectionSettings({ feather: val })}
          />
          <label className="flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              checked={selectionSettings.antialias}
              onChange={e => onUpdateSelectionSettings({ antialias: e.target.checked })}
              className="w-3.5 h-3.5 accent-[var(--camaleon-accent)] rounded cursor-pointer"
            />
            <span>Suavizado</span>
          </label>
        </>
      )}

      {(activeTool === 'marquee-rect' || activeTool === 'marquee-ellipse') && (
        <>
          <div className="h-4 w-px bg-neutral-800 shrink-0" />
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] text-neutral-400">Proporción:</span>
            <div className="flex items-center bg-neutral-800/90 border border-neutral-700/80 rounded overflow-hidden">
              {(
                [
                  { id: 'free', label: 'Libre', title: 'Proporción libre (Shift bloquea 1:1)' },
                  { id: '1:1', label: '1:1', title: 'Cuadrado o círculo perfecto' },
                  { id: 'fixed-size', label: 'Tamaño fijo', title: 'Aplicar rectángulo o elipse de tamaño fijo al hacer clic' },
                ] as Array<{ id: MarqueeProportionMode; label: string; title: string }>
              ).map(opt => {
                const currentMode = selectionSettings.marqueeMode ?? 'free';
                const isActive = currentMode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    data-testid={`marquee-mode-${opt.id}`}
                    onClick={() => onUpdateSelectionSettings({ marqueeMode: opt.id })}
                    title={opt.title}
                    className={`px-2 py-1 text-[11px] font-medium transition cursor-pointer ${
                      isActive
                        ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold'
                        : 'text-neutral-300 hover:text-white hover:bg-neutral-700/60'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {(selectionSettings.marqueeMode ?? 'free') === 'fixed-size' && (
            <div className="flex items-center gap-1.5 shrink-0">
              <label className="flex items-center gap-1 text-[11px] text-neutral-400">
                <span>An:</span>
                <input
                  type="number"
                  min={1}
                  max={16000}
                  data-testid="marquee-width-input"
                  aria-label="Ancho fijo de marco en píxeles"
                  value={selectionSettings.marqueeWidth ?? 200}
                  onChange={e =>
                    onUpdateSelectionSettings({
                      marqueeWidth: Math.max(1, Math.min(16000, Math.round(Number(e.target.value) || 1))),
                    })
                  }
                  className="w-16 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-neutral-100 font-mono focus:outline-none focus:border-[var(--camaleon-accent)]"
                />
              </label>
              <label className="flex items-center gap-1 text-[11px] text-neutral-400">
                <span>Al:</span>
                <input
                  type="number"
                  min={1}
                  max={16000}
                  data-testid="marquee-height-input"
                  aria-label="Alto fijo de marco en píxeles"
                  value={selectionSettings.marqueeHeight ?? 200}
                  onChange={e =>
                    onUpdateSelectionSettings({
                      marqueeHeight: Math.max(1, Math.min(16000, Math.round(Number(e.target.value) || 1))),
                    })
                  }
                  className="w-16 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-neutral-100 font-mono focus:outline-none focus:border-[var(--camaleon-accent)]"
                />
              </label>
            </div>
          )}
        </>
      )}

      {activeTool === 'magic-wand' && (
        <>
          <div className="h-4 w-px bg-neutral-800 shrink-0" />
          <CompactSliderControl
            label="Tolerancia"
            testId="wand-tolerance-input"
            value={selectionSettings.wandTolerance ?? 32}
            min={0}
            max={255}
            unit=""
            onChange={val => onUpdateSelectionSettings({ wandTolerance: val })}
          />
          <label className="flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer shrink-0">
            <input
              type="checkbox"
              data-testid="wand-contiguous-checkbox"
              checked={selectionSettings.wandContiguous ?? true}
              onChange={e => onUpdateSelectionSettings({ wandContiguous: e.target.checked })}
              className="w-3.5 h-3.5 accent-[var(--camaleon-accent)] rounded cursor-pointer"
            />
            <span>Contiguo</span>
          </label>
          <label className="flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer shrink-0">
            <input
              type="checkbox"
              data-testid="wand-sample-all-checkbox"
              checked={selectionSettings.wandSampleAllLayers ?? false}
              onChange={e => onUpdateSelectionSettings({ wandSampleAllLayers: e.target.checked })}
              className="w-3.5 h-3.5 accent-[var(--camaleon-accent)] rounded cursor-pointer"
            />
            <span>Todas las capas</span>
          </label>
        </>
      )}

      {activeTool === 'magnetic-lasso' && (
        <>
          <div className="h-4 w-px bg-neutral-800 shrink-0" />
          <CompactSliderControl
            label="Anchura"
            testId="magnetic-width-input"
            value={selectionSettings.magneticWidth}
            min={1}
            max={64}
            unit="px"
            onChange={val => onUpdateSelectionSettings({ magneticWidth: val })}
          />
          <CompactSliderControl
            label="Contraste"
            testId="magnetic-contrast-input"
            value={selectionSettings.magneticContrast}
            min={1}
            max={100}
            unit="%"
            onChange={val => onUpdateSelectionSettings({ magneticContrast: val })}
          />
          <CompactSliderControl
            label="Frecuencia"
            testId="magnetic-frequency-input"
            value={selectionSettings.magneticFrequency}
            min={10}
            max={100}
            unit="%"
            onChange={val => onUpdateSelectionSettings({ magneticFrequency: val })}
          />
        </>
      )}

      {activeTool === 'ai-select' && (
        <>
          <div className="h-4 w-px bg-neutral-800 shrink-0" />
          <button
            type="button"
            data-testid="ai-detect-objects-btn"
            disabled={isAiBusy}
            onClick={onAiDetectObjects}
            className="flex items-center gap-1.5 px-2.5 py-1 bg-[var(--camaleon-accent)]/15 hover:bg-[var(--camaleon-accent)]/25 border border-[var(--camaleon-accent)]/45 rounded text-[11px] text-[var(--camaleon-accent)] font-semibold disabled:opacity-50 transition cursor-pointer"
            title="Detectar automáticamente objetos visibles en el lienzo (YOLOS ~9.5 MB)"
          >
            <ScanSearch className="w-3.5 h-3.5" />
            <span>Detectar Objetos</span>
          </button>
          {detectedObjectsCount > 0 && (
            <button
              type="button"
              data-testid="ai-clear-detected-btn"
              onClick={onClearDetectedObjects}
              className="flex items-center gap-1 px-2 py-1 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 rounded text-[11px] text-neutral-300 cursor-pointer"
              title="Ocultar regiones detectadas"
            >
              <X className="w-3 h-3" />
              <span>Limpiar ({detectedObjectsCount})</span>
            </button>
          )}
          <span className="text-[11px] text-neutral-400 hidden lg:inline">
            Arrastra una zona o haz clic sobre un objeto para enmarcar su figura (IA)
          </span>
        </>
      )}

      {hasSelection && (
        <>
          <div className="h-4 w-px bg-neutral-800 shrink-0" />
          <button
            type="button"
            data-testid="sel-bar-ai-inpaint-btn"
            disabled={isAiBusy}
            onClick={onAiRemoveSelectedObject}
            className="flex items-center gap-1 px-2.5 py-1 bg-[var(--camaleon-accent)] hover:brightness-110 disabled:opacity-50 rounded text-[11px] text-[var(--camaleon-accent-contrast)] font-bold shadow cursor-pointer"
            title="Eliminar objeto seleccionado y reconstruir fondo localmente con LaMa ONNX"
          >
            <Sparkles className="w-3 h-3" />
            <span>Eliminar con IA (LaMa)</span>
          </button>
          <button
            type="button"
            data-testid="sel-bar-invert-btn"
            onClick={onInvertSelection}
            className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 rounded text-[11px] text-neutral-200 cursor-pointer"
            title="Invertir selección (Ctrl+Shift+I)"
          >
            Invertir
          </button>
          <button
            type="button"
            data-testid="sel-bar-modify-btn"
            onClick={onOpenModifySelection}
            className="flex items-center gap-1 px-2 py-1 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 rounded text-[11px] text-neutral-200 cursor-pointer"
            title="Expandir, contraer, suavizar o desvanecer"
          >
            <SlidersHorizontal className="w-3 h-3 text-[var(--camaleon-accent)]" />
            <span>Modificar...</span>
          </button>
          <button
            type="button"
            data-testid="sel-bar-deselect-btn"
            onClick={onDeselect}
            className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 rounded text-[11px] text-neutral-300 hover:text-white cursor-pointer"
            title="Deseleccionar (Ctrl+D)"
          >
            Deseleccionar
          </button>
        </>
      )}
    </div>
  );
}
