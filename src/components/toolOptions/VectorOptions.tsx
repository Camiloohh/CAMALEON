import { PenToolType } from '../../types/editor';
import { isPenDraftingTool, isPenTool } from '../../constants/shortcuts';
import { useEditorUiSelector } from '../../state/editorUiStore';
import { Check, Sparkles } from 'lucide-react';
import type { ToolOptionsBarProps } from './types';
import { CompactSliderControl } from './CompactSliderControl';
import { NumberStepper } from '../Common/NumberStepper';
import { useI18n } from '../../i18n/useI18n';

type Props = Pick<ToolOptionsBarProps,
  'activeTool' | 'settings' | 'onUpdateSettings' | 'activeShape' | 'onSelectShape'
  | 'selectedVectorObject' | 'onUpdateSelectedVectorObject' | 'onSelectTool'
  | 'onConvertPathToSelection'
>;

export function VectorOptions({
  activeTool,
  settings,
  onUpdateSettings,
  activeShape,
  onSelectShape,
  selectedVectorObject,
  onUpdateSelectedVectorObject,
  onSelectTool,
  onConvertPathToSelection,
}: Props) {
  const { tr } = useI18n();
  const penDraft = useEditorUiSelector(s => s.penDraft);
  const dispatchPenAction = (action: 'undo' | 'close' | 'finish' | 'cancel') => {
    window.dispatchEvent(new CustomEvent('camaleon:pen-action', { detail: { action } }));
  };

  return (
    <div className="flex items-center gap-2.5 shrink-0">
      {isPenTool(activeTool) && (
        <div className="flex items-center gap-1 pr-2 border-r border-neutral-800">
          {(
            [
              { id: 'pen', label: tr('Pluma', 'Pen') },
              { id: 'pen-freeform', label: tr('Forma libre', 'Freeform') },
              { id: 'pen-curvature', label: tr('Curvatura', 'Curvature') },
              { id: 'pen-add-point', label: tr('+ Ancla', '+ Anchor') },
              { id: 'pen-delete-point', label: tr('- Ancla', '- Anchor') },
              { id: 'pen-convert-point', label: tr('Convertir', 'Convert') },
            ] as Array<{ id: PenToolType; label: string }>
          ).map(pt => (
            <button
              key={pt.id}
              type="button"
              data-testid={`options-pen-${pt.id}`}
              onClick={() => onSelectTool?.(pt.id)}
              className={`px-2 py-0.5 rounded text-[11px] transition cursor-pointer ${
                activeTool === pt.id
                  ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold'
                  : 'bg-neutral-800 text-neutral-400 hover:text-white'
              }`}
            >
              {pt.label}
            </button>
          ))}
        </div>
      )}

      {activeTool === 'shape' && (
        <div className="flex items-center gap-1">
          {(
            [
              { id: 'rect', label: tr('Rectángulo', 'Rectangle') },
              { id: 'ellipse', label: tr('Elipse', 'Ellipse') },
              { id: 'triangle', label: tr('Triángulo', 'Triangle') },
              { id: 'star', label: tr('Estrella', 'Star') },
              { id: 'polygon', label: tr('Polígono', 'Polygon') },
              { id: 'line', label: tr('Línea', 'Line') },
            ] as const
          ).map(st => (
            <button
              key={st.id}
              data-shape-type={st.id}
              onClick={() => onSelectShape(st.id)}
              className={`px-2 py-0.5 rounded text-[11px] transition cursor-pointer ${
                activeShape === st.id
                  ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold'
                  : 'bg-neutral-800 text-neutral-400 hover:text-white'
              }`}
            >
              {st.label}
            </button>
          ))}
        </div>
      )}

      {(isPenTool(activeTool) || activeShape !== 'line') && (
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-neutral-400">{tr('Relleno:', 'Fill:')}</span>
          <input
            type="color"
            value={settings.shapeFill === 'none' ? '#ffffff' : settings.shapeFill}
            onChange={e => {
              const nextFill = e.target.value;
              onUpdateSettings({ shapeFill: nextFill });
              if (isPenTool(activeTool) && selectedVectorObject?.type === 'path' && onUpdateSelectedVectorObject) {
                onUpdateSelectedVectorObject(selectedVectorObject.id, { fill: nextFill }, 'Cambiar relleno de trazado');
              }
            }}
            className="w-5 h-5 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
          />
          <button
            type="button"
            onClick={() => {
              const nextFill = settings.shapeFill === 'none' ? '#90de4d' : 'none';
              onUpdateSettings({ shapeFill: nextFill });
              if (isPenTool(activeTool) && selectedVectorObject?.type === 'path' && onUpdateSelectedVectorObject) {
                onUpdateSelectedVectorObject(selectedVectorObject.id, { fill: nextFill }, 'Alternar relleno de trazado');
              }
            }}
            className={`px-1.5 py-0.5 rounded text-[11px] border cursor-pointer ${
              settings.shapeFill === 'none'
                ? 'border-red-500/50 text-red-400 bg-red-950/30'
                : 'border-neutral-700 text-neutral-400 hover:text-white'
            }`}
          >
            {settings.shapeFill === 'none' ? tr('Sin Relleno', 'No Fill') : tr('Sólido', 'Solid')}
          </button>
        </div>
      )}

      {activeTool === 'shape' && activeShape === 'line' ? (
        <>
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-neutral-400">Color:</span>
            <input
              type="color"
              aria-label={tr('Color de línea', 'Line color')}
              value={settings.shapeStroke === 'none' ? '#000000' : settings.shapeStroke}
              onChange={e => onUpdateSettings({ shapeStroke: e.target.value })}
              className="w-5 h-5 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
            />
          </div>

          <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
            <span className="text-[11px] text-neutral-400">{tr('Grosor:', 'Width:')}</span>
            <NumberStepper
              size="xs"
              ariaLabel={tr('Grosor de línea', 'Line width')}
              dataTestId="shape-line-thickness-input"
              min={1}
              max={100}
              unit="px"
              value={Math.max(1, settings.shapeStrokeWidth || 2)}
              onChange={e => {
                const nextW = Math.max(1, Math.min(100, Number(e.target.value) || 1));
                onUpdateSettings({ shapeStrokeWidth: nextW });
              }}
              className="w-[92px]"
            />
          </div>

          <div className="flex items-center gap-1 pl-2 border-l border-neutral-800">
            <span className="text-[11px] text-neutral-400 mr-0.5">{tr('Puntas:', 'Caps:')}</span>
            <button
              type="button"
              data-testid="shape-line-cap-round"
              onClick={() => onUpdateSettings({ shapeLineCap: 'round' })}
              className={`px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
                (settings.shapeLineCap || 'round') === 'round'
                  ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                  : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
              }`}
            >
              {tr('Redondas', 'Round')}
            </button>
            <button
              type="button"
              data-testid="shape-line-cap-square"
              onClick={() => onUpdateSettings({ shapeLineCap: 'square' })}
              className={`px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
                settings.shapeLineCap === 'square'
                  ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                  : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
              }`}
            >
              {tr('Cuadradas', 'Square')}
            </button>
          </div>
        </>
      ) : (
        <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
          <span className="text-[11px] text-neutral-400">{tr('Contorno:', 'Stroke:')}</span>
          <input
            type="color"
            value={settings.shapeStroke}
            onChange={e => {
              const nextStroke = e.target.value;
              onUpdateSettings({ shapeStroke: nextStroke });
              if (isPenTool(activeTool) && selectedVectorObject?.type === 'path' && onUpdateSelectedVectorObject) {
                onUpdateSelectedVectorObject(selectedVectorObject.id, { stroke: nextStroke }, 'Color de contorno');
              }
            }}
            className="w-5 h-5 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
          />
          <NumberStepper
            size="xs"
            ariaLabel={tr('Grosor de contorno', 'Stroke width')}
            min={0}
            max={50}
            unit="px"
            value={settings.shapeStrokeWidth}
            onChange={e => {
              const nextW = Number(e.target.value);
              onUpdateSettings({ shapeStrokeWidth: nextW });
              if (isPenTool(activeTool) && selectedVectorObject?.type === 'path' && onUpdateSelectedVectorObject) {
                onUpdateSelectedVectorObject(selectedVectorObject.id, { strokeWidth: nextW }, 'Grosor de contorno');
              }
            }}
            className="w-[92px]"
          />
        </div>
      )}

      {isPenTool(activeTool) && (
        <div className="flex items-center gap-1 pl-2 border-l border-neutral-800">
          <span className="text-[11px] text-neutral-400 mr-0.5">{tr('Puntas:', 'Caps:')}</span>
          <button
            type="button"
            data-testid="pen-line-cap-round"
            onClick={() => {
              onUpdateSettings({ shapeLineCap: 'round' });
              if (selectedVectorObject?.type === 'path' && onUpdateSelectedVectorObject) {
                onUpdateSelectedVectorObject(selectedVectorObject.id, { strokeLinecap: 'round' }, 'Puntas redondas');
              }
            }}
            className={`px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
              (settings.shapeLineCap || 'round') === 'round'
                ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
            }`}
          >
            {tr('Redondas', 'Round')}
          </button>
          <button
            type="button"
            data-testid="pen-line-cap-square"
            onClick={() => {
              onUpdateSettings({ shapeLineCap: 'square' });
              if (selectedVectorObject?.type === 'path' && onUpdateSelectedVectorObject) {
                onUpdateSelectedVectorObject(selectedVectorObject.id, { strokeLinecap: 'square' }, 'Puntas cuadradas');
              }
            }}
            className={`px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
              settings.shapeLineCap === 'square'
                ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
            }`}
          >
            {tr('Cuadradas', 'Square')}
          </button>
        </div>
      )}

      {activeTool === 'pen-freeform' && (
        <div className="flex items-center gap-2 pl-2 border-l border-neutral-800">
          <CompactSliderControl
            label={tr('Suavizado', 'Smoothing')}
            testId="pen-freeform-smoothing"
            value={settings.penFreeformSmoothing ?? 4}
            min={1}
            max={10}
            unit=""
            onChange={val => onUpdateSettings({ penFreeformSmoothing: val })}
          />
          <label className="flex items-center gap-1 text-[11px] text-neutral-300 cursor-pointer select-none">
            <input
              type="checkbox"
              data-testid="pen-freeform-autoclose"
              checked={Boolean(settings.penAutoCloseFreeform)}
              onChange={e => onUpdateSettings({ penAutoCloseFreeform: e.target.checked })}
              className="accent-[var(--camaleon-accent)] cursor-pointer"
            />
            <span>{tr('Auto-cerrar', 'Auto-close')}</span>
          </label>
        </div>
      )}

      {(activeShape === 'star' || activeShape === 'polygon') && activeTool === 'shape' && (
        <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
          <span className="text-[11px] text-neutral-400">{tr('Lados / Puntas:', 'Sides / Points:')}</span>
          <NumberStepper
            size="xs"
            ariaLabel={tr('Lados o puntas', 'Sides or points')}
            min={3}
            max={24}
            value={settings.shapeSides}
            onChange={e => onUpdateSettings({ shapeSides: Number(e.target.value) })}
            className="w-[82px]"
          />
        </div>
      )}

      {isPenDraftingTool(activeTool) && penDraft.pointCount > 0 && (
        <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
          <span className="text-[11px] font-mono text-neutral-400">
            {penDraft.pointCount} pt{penDraft.pointCount === 1 ? '' : 's'}
          </span>
          <button
            type="button"
            data-testid="pen-draft-undo-btn"
            onClick={() => dispatchPenAction('undo')}
            className="px-2 py-0.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-200 rounded text-[11px] cursor-pointer transition"
            title={tr('Quitar último punto de ancla (Retroceso)', 'Remove last anchor point (Backspace)')}
          >
            {tr('Deshacer punto', 'Undo point')}
          </button>
          {penDraft.pointCount >= 3 && (
            <button
              type="button"
              data-testid="pen-draft-close-btn"
              onClick={() => dispatchPenAction('close')}
              className="px-2 py-0.5 bg-neutral-800 hover:bg-neutral-700 text-[var(--camaleon-accent)] border border-[var(--camaleon-accent)]/40 rounded text-[11px] font-medium cursor-pointer transition"
              title={tr('Cerrar el trazado uniendo el último nodo con el primero', 'Close path by joining last node to first')}
            >
              {tr('Cerrar', 'Close')}
            </button>
          )}
          <button
            type="button"
            data-testid="pen-draft-finish-btn"
            onClick={() => dispatchPenAction('finish')}
            className="flex items-center gap-1 px-2.5 py-0.5 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-bold rounded text-[11px] cursor-pointer transition"
            title={tr('Finalizar trazado abierto (Enter)', 'Finish open path (Enter)')}
          >
            <Check className="w-3 h-3 stroke-[2.5]" />
            <span>{tr('Finalizar', 'Finish')}</span>
          </button>
          <button
            type="button"
            data-testid="pen-draft-cancel-btn"
            onClick={() => dispatchPenAction('cancel')}
            className="px-2 py-0.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white rounded text-[11px] cursor-pointer transition"
            title={tr('Cancelar borrador de trazado (Esc)', 'Cancel path draft (Esc)')}
          >
            {tr('Cancelar', 'Cancel')}
          </button>
        </div>
      )}

      {isPenTool(activeTool) &&
        selectedVectorObject &&
        (selectedVectorObject.type === 'path' ||
          (selectedVectorObject.type === 'shape' && selectedVectorObject.shapeType !== 'line')) &&
        onConvertPathToSelection && (
          <div className="pl-2 border-l border-neutral-800">
            <button
              type="button"
              data-testid="pen-make-selection-btn"
              onClick={onConvertPathToSelection}
              className="flex items-center gap-1 px-2.5 py-0.5 bg-neutral-800 hover:bg-neutral-700 border border-[var(--camaleon-accent)]/50 text-[var(--camaleon-accent)] rounded text-[11px] font-medium cursor-pointer transition"
              title={tr('Convertir el trazado seleccionado en una selección activa', 'Convert selected path into an active selection')}
            >
              <Sparkles className="w-3 h-3" />
              <span>{tr('Hacer selección', 'Make selection')}</span>
            </button>
          </div>
        )}
    </div>
  );
}
