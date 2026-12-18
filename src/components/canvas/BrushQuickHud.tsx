import { isEditorMenuKey } from '../../state/editorMachines';
import React, { useEffect } from 'react';
import { Eraser, Paintbrush, X } from 'lucide-react';
import { ToolSettings } from '../ToolOptionsBar';
import { RangeSlider } from '../Common/RangeSlider';

export interface BrushQuickHudProps {
  tool: 'brush' | 'eraser';
  position: { x: number; y: number };
  toolSettings: ToolSettings;
  onUpdateToolSettings: (partial: Partial<ToolSettings>) => void;
  onClose: () => void;
  onHoverChange?: (hovered: boolean) => void;
}

export const BrushQuickHud: React.FC<BrushQuickHudProps> = ({
  tool,
  position,
  toolSettings,
  onUpdateToolSettings,
  onClose,
  onHoverChange,
}) => {
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isEditorMenuKey(e)) return;
      if (e.key === 'Escape' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  useEffect(() => {
    return () => {
      onHoverChange?.(false);
    };
  }, [onHoverChange]);

  const isBrush = tool === 'brush';

  return (
    <div
      data-testid="brush-quick-hud"
      role="dialog"
      aria-label={isBrush ? 'Ajustes rápidos de pincel' : 'Ajustes rápidos de borrador'}
      onPointerDown={e => e.stopPropagation()}
      onContextMenu={e => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onMouseEnter={() => onHoverChange?.(true)}
      onMouseLeave={() => onHoverChange?.(false)}
      style={{
        left: position.x,
        top: position.y,
        width: 256,
        cursor: 'default',
      }}
      className="absolute z-[95] rounded-xl bg-neutral-900/95 border border-neutral-700/90 shadow-2xl backdrop-blur-md p-3 text-xs text-neutral-100 select-none space-y-2.5"
    >
      <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
        <div className="flex items-center gap-1.5 font-semibold text-neutral-200">
          {isBrush ? (
            <Paintbrush className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
          ) : (
            <Eraser className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
          )}
          <span>{isBrush ? 'Pincel' : 'Borrador'}</span>
        </div>
        <button
          type="button"
          data-testid="brush-hud-close-btn"
          aria-label="Cerrar ajustes rápidos"
          onClick={onClose}
          className="p-0.5 rounded text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Tamaño */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-neutral-300 font-medium">Tamaño</span>
          <span
            data-testid="brush-hud-size-value"
            className="font-mono tabular-nums text-[var(--camaleon-accent)] font-semibold"
          >
            {Math.round(toolSettings.brushSize)} px
          </span>
        </div>
        <RangeSlider
          data-testid="brush-hud-size-slider"
          aria-label="Tamaño"
          min={1}
          max={300}
          step={1}
          unit=" px"
          value={toolSettings.brushSize}
          onValueChange={val => onUpdateToolSettings({ brushSize: val })}
        />
      </div>

      {/* Dureza */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-neutral-300 font-medium">Dureza</span>
          <span
            data-testid="brush-hud-hardness-value"
            className="font-mono tabular-nums text-[var(--camaleon-accent)] font-semibold"
          >
            {Math.round(toolSettings.brushHardness)}%
          </span>
        </div>
        <RangeSlider
          data-testid="brush-hud-hardness-slider"
          aria-label="Dureza"
          min={0}
          max={100}
          step={1}
          unit="%"
          value={toolSettings.brushHardness}
          onValueChange={val => onUpdateToolSettings({ brushHardness: val })}
        />
      </div>

      {/* Opacidad */}
      <div className="space-y-1">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-neutral-300 font-medium">Opacidad</span>
          <span
            data-testid="brush-hud-opacity-value"
            className="font-mono tabular-nums text-[var(--camaleon-accent)] font-semibold"
          >
            {Math.round(toolSettings.brushOpacity)}%
          </span>
        </div>
        <RangeSlider
          data-testid="brush-hud-opacity-slider"
          aria-label="Opacidad"
          min={1}
          max={100}
          step={1}
          unit="%"
          value={toolSettings.brushOpacity}
          onValueChange={val => onUpdateToolSettings({ brushOpacity: val })}
        />
      </div>
    </div>
  );
};
