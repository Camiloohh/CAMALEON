import { FlipHorizontal, FlipVertical, Trash2, RotateCw, RotateCcw } from 'lucide-react';
import type { ToolOptionsBarProps } from './types';
import { CompactSliderControl } from './CompactSliderControl';

type Props = Pick<ToolOptionsBarProps,
  'activeTool' | 'selectedVectorObject' | 'onDeleteSelectedObject'
  | 'onFlipHorizontal' | 'onFlipVertical' | 'viewRotation' | 'onViewRotationChange'
  | 'viewFlipH' | 'viewFlipV' | 'onToggleFlipView' | 'onToggleFlipViewVertical' | 'onResetViewTransform'
>;

export function TransformOptions({
  activeTool,
  selectedVectorObject,
  onDeleteSelectedObject,
  onFlipHorizontal,
  onFlipVertical,
  viewRotation = 0,
  onViewRotationChange,
  viewFlipH = false,
  viewFlipV = false,
  onToggleFlipView,
  onToggleFlipViewVertical,
  onResetViewTransform,
}: Props) {
  return (
    <>
      {/* Select / Move options */}
      {activeTool === 'select' && (
        <div className="flex items-center gap-2 shrink-0">
          <button
            onClick={onFlipHorizontal}
            className="flex items-center gap-1 px-2 py-0.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded text-[11px]"
            title="Voltear horizontalmente"
          >
            <FlipHorizontal className="w-3.5 h-3.5" />
            <span>Voltear H</span>
          </button>

          <button
            onClick={onFlipVertical}
            className="flex items-center gap-1 px-2 py-0.5 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded text-[11px]"
            title="Voltear verticalmente"
          >
            <FlipVertical className="w-3.5 h-3.5" />
            <span>Voltear V</span>
          </button>

          {selectedVectorObject && (
            <button
              onClick={onDeleteSelectedObject}
              className="flex items-center gap-1 px-2 py-0.5 bg-red-950/40 hover:bg-red-900 border border-red-800 text-red-300 rounded text-[11px]"
              title="Eliminar objeto vectorial seleccionado"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Eliminar Objeto</span>
            </button>
          )}
        </div>
      )}

      {/* Direct Select (Node editing) options */}
      {activeTool === 'direct-select' && (
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-[11px] text-[var(--camaleon-accent)] font-semibold">Selección Directa (A)</span>
          <span className="text-[11px] text-neutral-400">
            Arrastra puntos de ancla o tiradores · Tecla <kbd className="px-1 py-0.5 bg-neutral-800 rounded border border-neutral-700 text-neutral-300 font-mono text-[11px]">Supr</kbd> para quitar nodo
          </span>
          {selectedVectorObject && (
            <button
              onClick={onDeleteSelectedObject}
              className="flex items-center gap-1 px-2 py-0.5 bg-red-950/40 hover:bg-red-900 border border-red-800 text-red-300 rounded text-[11px]"
              title="Eliminar trazado vectorial"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Eliminar Trazado</span>
            </button>
          )}
        </div>
      )}
      {/* Canvas View Rotation tool options */}
      {activeTool === 'rotate-view' && (
        <div className="flex items-center gap-2.5 shrink-0" data-testid="rotate-view-options">
          <div className="flex items-center gap-1.5 text-[var(--camaleon-accent)] font-semibold text-[11px]">
            <RotateCw className="w-3.5 h-3.5" />
            <span>Rotar Lienzo</span>
          </div>

          <div className="h-4 w-px bg-neutral-800 shrink-0" />

          <CompactSliderControl
            label="Ángulo"
            testId="view-rotation-input"
            value={viewRotation}
            min={-180}
            max={180}
            unit="°"
            onChange={val => onViewRotationChange?.(val)}
          />

          <div className="flex items-center gap-1">
            {[-90, -45, 0, 45, 90].map(preset => {
              const isCur = Math.round(viewRotation) === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  data-testid={`view-rot-preset-${preset}`}
                  onClick={() => onViewRotationChange?.(preset)}
                  className={`px-1.5 py-0.5 rounded text-[11px] font-mono transition cursor-pointer ${
                    isCur
                      ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-bold'
                      : 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700 hover:text-white'
                  }`}
                  title={`Rotar vista a ${preset > 0 ? `+${preset}` : preset}°`}
                >
                  {preset > 0 ? `+${preset}°` : `${preset}°`}
                </button>
              );
            })}
          </div>

          <div className="h-4 w-px bg-neutral-800 shrink-0" />

          <button
            type="button"
            data-testid="tool-flip-view-btn"
            onClick={() => onToggleFlipView?.()}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
              viewFlipH
                ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                : 'bg-neutral-800 hover:bg-neutral-700 border-neutral-700 text-neutral-300 hover:text-white'
            }`}
            title="Flipear vista horizontalmente (temporal)"
          >
            <FlipHorizontal className="w-3.5 h-3.5" />
            <span>Flipear H</span>
          </button>

          <button
            type="button"
            data-testid="tool-flip-view-v-btn"
            onClick={() => onToggleFlipViewVertical?.()}
            className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
              viewFlipV
                ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                : 'bg-neutral-800 hover:bg-neutral-700 border-neutral-700 text-neutral-300 hover:text-white'
            }`}
            title="Flipear vista verticalmente (temporal)"
          >
            <FlipVertical className="w-3.5 h-3.5" />
            <span>Flipear V</span>
          </button>

          <button
            type="button"
            data-testid="tool-reset-view-btn"
            onClick={() => onResetViewTransform?.()}
            disabled={Math.abs(viewRotation) < 0.01 && !viewFlipH && !viewFlipV}
            className="flex items-center gap-1 px-2 py-0.5 bg-neutral-800 hover:bg-neutral-700 disabled:opacity-40 disabled:cursor-not-allowed border border-neutral-700 text-neutral-200 rounded text-[11px] transition cursor-pointer"
            title="Restaurar rotación y volteo de vista (0°)"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restaurar vista</span>
          </button>

          <span className="hidden xl:inline text-[11px] text-neutral-500 pl-1">
            Arrastra para rotar · Shift ajusta a 15° · Doble clic restaura 0°
          </span>
        </div>
      )}
    </>
  );
}
