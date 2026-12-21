import { HardnessPreviewIcon } from './HardnessPreviewIcon';
import { MarqueeProportionMode, SelectionMode } from '../../types/editor';
import { X, SlidersHorizontal, Sparkles, ScanSearch } from 'lucide-react';
import type { ToolOptionsBarProps } from './types';
import { CompactSliderControl } from './CompactSliderControl';
import { NumberStepper } from '../Common/NumberStepper';
import { useI18n } from '../../i18n/useI18n';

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
  const { tr } = useI18n();
  if (!selectionSettings || !onUpdateSelectionSettings) return null;
  return (
    <div className="flex items-center gap-2.5 shrink-0" data-testid="selection-options-bar">
      {/* Selection Combine Modes */}
      <div className="flex items-center bg-neutral-800/90 border border-neutral-700/80 rounded overflow-hidden">
        {(
          [
            { id: 'new', label: tr('Nueva', 'New'), title: tr('Nueva selección', 'New selection') },
            { id: 'add', label: tr('Añadir', 'Add'), title: tr('Añadir a selección (Shift)', 'Add to selection (Shift)') },
            { id: 'subtract', label: tr('Restar', 'Subtract'), title: tr('Restar de selección (Alt)', 'Subtract from selection (Alt)') },
            { id: 'intersect', label: tr('Intersecar', 'Intersect'), title: tr('Intersecar con selección (Shift+Alt)', 'Intersect with selection (Shift+Alt)') },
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
            label={tr('Tamaño', 'Size')}
            testId="sel-brush-size-input"
            value={selectionSettings.brushSize}
            min={1}
            max={500}
            unit="px"
            onChange={val => onUpdateSelectionSettings({ brushSize: val })}
          />
          <CompactSliderControl
            label={tr('Dureza', 'Hardness')}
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
            label={tr('Desvanecer', 'Feather')}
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
            <span>{tr('Suavizado', 'Anti-alias')}</span>
          </label>
        </>
      )}

      {(activeTool === 'marquee-rect' || activeTool === 'marquee-ellipse') && (
        <>
          <div className="h-4 w-px bg-neutral-800 shrink-0" />
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="text-[11px] text-neutral-400">{tr('Proporción:', 'Aspect:')}</span>
            <div className="flex items-center bg-neutral-800/90 border border-neutral-700/80 rounded overflow-hidden">
              {(
                [
                  { id: 'free', label: tr('Libre', 'Free'), title: tr('Proporción libre (Shift bloquea 1:1)', 'Free aspect ratio (Shift locks 1:1)') },
                  { id: '1:1', label: '1:1', title: tr('Cuadrado o círculo perfecto', 'Perfect square or circle') },
                  { id: 'fixed-size', label: tr('Tamaño fijo', 'Fixed size'), title: tr('Aplicar rectángulo o elipse de tamaño fijo al hacer clic', 'Place a fixed-size rectangle or ellipse on click') },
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
              <div className="flex items-center gap-1 text-[11px] text-neutral-400">
                <span>{tr('An:', 'W:')}</span>
                <NumberStepper
                  size="xs"
                  min={1}
                  max={16000}
                  unit="px"
                  dataTestId="marquee-width-input"
                  ariaLabel={tr('Ancho fijo de marco en píxeles', 'Fixed marquee width in pixels')}
                  value={selectionSettings.marqueeWidth ?? 200}
                  onChange={e =>
                    onUpdateSelectionSettings({
                      marqueeWidth: Math.max(1, Math.min(16000, Math.round(Number(e.target.value) || 1))),
                    })
                  }
                  className="w-[100px]"
                />
              </div>
              <div className="flex items-center gap-1 text-[11px] text-neutral-400">
                <span>{tr('Al:', 'H:')}</span>
                <NumberStepper
                  size="xs"
                  min={1}
                  max={16000}
                  unit="px"
                  dataTestId="marquee-height-input"
                  ariaLabel={tr('Alto fijo de marco en píxeles', 'Fixed marquee height in pixels')}
                  value={selectionSettings.marqueeHeight ?? 200}
                  onChange={e =>
                    onUpdateSelectionSettings({
                      marqueeHeight: Math.max(1, Math.min(16000, Math.round(Number(e.target.value) || 1))),
                    })
                  }
                  className="w-[100px]"
                />
              </div>
            </div>
          )}
        </>
      )}

      {activeTool === 'magic-wand' && (
        <>
          <div className="h-4 w-px bg-neutral-800 shrink-0" />
          <CompactSliderControl
            label={tr('Tolerancia', 'Tolerance')}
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
            <span>{tr('Contiguo', 'Contiguous')}</span>
          </label>
          <label className="flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer shrink-0">
            <input
              type="checkbox"
              data-testid="wand-sample-all-checkbox"
              checked={selectionSettings.wandSampleAllLayers ?? false}
              onChange={e => onUpdateSelectionSettings({ wandSampleAllLayers: e.target.checked })}
              className="w-3.5 h-3.5 accent-[var(--camaleon-accent)] rounded cursor-pointer"
            />
            <span>{tr('Todas las capas', 'All layers')}</span>
          </label>
        </>
      )}

      {activeTool === 'magnetic-lasso' && (
        <>
          <div className="h-4 w-px bg-neutral-800 shrink-0" />
          <CompactSliderControl
            label={tr('Anchura', 'Width')}
            testId="magnetic-width-input"
            value={selectionSettings.magneticWidth}
            min={1}
            max={64}
            unit="px"
            onChange={val => onUpdateSelectionSettings({ magneticWidth: val })}
          />
          <CompactSliderControl
            label={tr('Contraste', 'Contrast')}
            testId="magnetic-contrast-input"
            value={selectionSettings.magneticContrast}
            min={1}
            max={100}
            unit="%"
            onChange={val => onUpdateSelectionSettings({ magneticContrast: val })}
          />
          <CompactSliderControl
            label={tr('Frecuencia', 'Frequency')}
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
            title={tr('Detectar automáticamente objetos visibles en el lienzo (YOLOS ~9.5 MB)', 'Automatically detect visible objects on canvas (YOLOS ~9.5 MB)')}
          >
            <ScanSearch className="w-3.5 h-3.5" />
            <span>{tr('Detectar Objetos', 'Detect Objects')}</span>
          </button>
          {detectedObjectsCount > 0 && (
            <button
              type="button"
              data-testid="ai-clear-detected-btn"
              onClick={onClearDetectedObjects}
              className="flex items-center gap-1 px-2 py-1 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 rounded text-[11px] text-neutral-300 cursor-pointer"
              title={tr('Ocultar regiones detectadas', 'Hide detected regions')}
            >
              <X className="w-3 h-3" />
              <span>{tr('Limpiar', 'Clear')} ({detectedObjectsCount})</span>
            </button>
          )}
          <span className="text-[11px] text-neutral-400 hidden lg:inline">
            {tr('Arrastra una zona o haz clic sobre un objeto para enmarcar su figura (IA)', 'Drag a region or click an object to trace its shape (AI)')}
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
            title={tr('Eliminar objeto seleccionado y reconstruir fondo localmente con LaMa ONNX', 'Remove selected object and fill background locally with LaMa ONNX')}
          >
            <Sparkles className="w-3 h-3" />
            <span>{tr('Eliminar con IA (LaMa)', 'AI Remove (LaMa)')}</span>
          </button>
          <button
            type="button"
            data-testid="sel-bar-invert-btn"
            onClick={onInvertSelection}
            className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 rounded text-[11px] text-neutral-200 cursor-pointer"
            title={tr('Invertir selección (Ctrl+Shift+I)', 'Invert selection (Ctrl+Shift+I)')}
          >
            {tr('Invertir', 'Invert')}
          </button>
          <button
            type="button"
            data-testid="sel-bar-modify-btn"
            onClick={onOpenModifySelection}
            className="flex items-center gap-1 px-2 py-1 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 rounded text-[11px] text-neutral-200 cursor-pointer"
            title={tr('Expandir, contraer, suavizar o desvanecer', 'Expand, contract, smooth, or feather')}
          >
            <SlidersHorizontal className="w-3 h-3 text-[var(--camaleon-accent)]" />
            <span>{tr('Modificar...', 'Modify...')}</span>
          </button>
          <button
            type="button"
            data-testid="sel-bar-deselect-btn"
            onClick={onDeselect}
            className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 rounded text-[11px] text-neutral-300 hover:text-white cursor-pointer"
            title={tr('Deseleccionar (Ctrl+D)', 'Deselect (Ctrl+D)')}
          >
            {tr('Deseleccionar', 'Deselect')}
          </button>
        </>
      )}
    </div>
  );
}
