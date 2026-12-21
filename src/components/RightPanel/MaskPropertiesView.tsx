import React, { useState, useRef, useEffect, useCallback } from 'react';
import { Layer, LayerMask } from '../../types/editor';
import { MaskViewMode } from '../../state/editorMachines';
import {
  Clipboard,
  Copy,
  Eye,
  EyeOff,
  FlipHorizontal,
  Link2,
  Link2Off,
  RotateCcw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { RangeSlider } from '../Common/RangeSlider';
import { NumberStepper } from '../Common/NumberStepper';
import { useI18n } from '../../i18n/useI18n';

interface MaskPropertiesViewProps {
  layer: Layer;
  mask: LayerMask;
  isFilterMask?: boolean;
  maskViewMode?: MaskViewMode;
  hasCopiedMask?: boolean;
  onUpdateMask: (layerId: string, updates: Partial<LayerMask>, actionName?: string | null) => void;
  onToggleMaskEnabled: (layerId: string) => void;
  onToggleMaskLink: (layerId: string) => void;
  onInvertMask: (layerId: string) => void;
  onResetMask: (layerId: string, value: 0 | 255) => void;
  onCopyMask?: (layerId: string) => void;
  onPasteMask?: (layerId: string) => void;
  onToggleMaskPreview?: () => void;
  onRequestApplyMask?: (layerId: string) => void;
  onDeleteMask: (layerId: string) => void;
  onCommitHistory?: (actionName: string) => void;
}

export const MaskPropertiesView: React.FC<MaskPropertiesViewProps> = ({
  layer,
  mask,
  isFilterMask = false,
  maskViewMode = 'normal',
  hasCopiedMask = false,
  onUpdateMask,
  onToggleMaskEnabled,
  onToggleMaskLink,
  onInvertMask,
  onResetMask,
  onCopyMask,
  onPasteMask,
  onToggleMaskPreview,
  onRequestApplyMask,
  onDeleteMask,
  onCommitHistory,
}) => {
  const { tr } = useI18n();
  const [densityDraft, setDensityDraft] = useState(String(Math.round(mask.density ?? 100)));
  const [featherDraft, setFeatherDraft] = useState(String(Math.round(mask.feather ?? 0)));
  const [expandDraft, setExpandDraft] = useState(String(Math.round(mask.expandContract ?? 0)));
  const [smoothDraft, setSmoothDraft] = useState(String(Math.round(mask.smooth ?? 0)));
  const [editingField, setEditingField] = useState<'density' | 'feather' | 'expand' | 'smooth' | null>(null);

  const pendingActionRef = useRef<string | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const isPointerDownRef = useRef(false);

  useEffect(() => {
    if (editingField !== 'density') {
      setDensityDraft(String(Math.round(mask.density ?? 100)));
    }
    if (editingField !== 'feather') {
      setFeatherDraft(String(Math.round(mask.feather ?? 0)));
    }
    if (editingField !== 'expand') {
      setExpandDraft(String(Math.round(mask.expandContract ?? 0)));
    }
    if (editingField !== 'smooth') {
      setSmoothDraft(String(Math.round(mask.smooth ?? 0)));
    }
  }, [mask.density, mask.feather, mask.expandContract, mask.smooth, editingField]);

  const flushPendingCommit = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (pendingActionRef.current) {
      const action = pendingActionRef.current;
      pendingActionRef.current = null;
      onCommitHistory?.(action);
    }
  }, [onCommitHistory]);

  const scheduleSettleCommit = useCallback(
    (actionName: string, delayMs: number = 350) => {
      pendingActionRef.current = actionName;
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
      if (!isPointerDownRef.current) {
        settleTimerRef.current = window.setTimeout(() => {
          flushPendingCommit();
        }, delayMs);
      }
    },
    [flushPendingCommit]
  );

  useEffect(() => {
    const handleRelease = () => {
      if (isPointerDownRef.current) {
        isPointerDownRef.current = false;
        flushPendingCommit();
      }
    };
    window.addEventListener('pointerup', handleRelease);
    window.addEventListener('mouseup', handleRelease);
    return () => {
      window.removeEventListener('pointerup', handleRelease);
      window.removeEventListener('mouseup', handleRelease);
      flushPendingCommit();
    };
  }, [layer.id, flushPendingCommit]);

  const densityVal = Math.max(0, Math.min(100, Math.round(mask.density ?? 100)));
  const featherVal = Math.max(0, Math.min(80, Math.round(mask.feather ?? 0)));
  const expandVal = Math.max(-50, Math.min(50, Math.round(mask.expandContract ?? 0)));
  const smoothVal = Math.max(0, Math.min(40, Math.round(mask.smooth ?? 0)));
  const canApplyMask = layer.type !== 'group' && layer.type !== 'adjustment';

  const expandFillPct = Math.abs(expandVal); // 0..50 maps cleanly to 0%..50% from center
  const expandLeftPct = expandVal >= 0 ? 50 : 50 - expandFillPct;

  return (
    <div
      data-testid="mask-properties-panel"
      className="space-y-3 bg-neutral-950/65 p-3 rounded-lg border border-neutral-800"
      onPointerDownCapture={() => {
        isPointerDownRef.current = true;
      }}
      onPointerUpCapture={() => {
        isPointerDownRef.current = false;
        flushPendingCommit();
      }}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-neutral-800">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-5 h-5 rounded border border-neutral-600 bg-white flex items-center justify-center shrink-0">
            <div className="w-2.5 h-2.5 rounded-full bg-neutral-950" />
          </div>
          <div className="min-w-0">
            <h4 className="text-[11px] font-semibold text-white truncate">
              {isFilterMask ? tr('Máscara de Filtros Inteligentes', 'Smart Filter Mask') : tr('Máscara de Capa', 'Layer Mask')}
            </h4>
            <p className="text-[11px] text-neutral-400 truncate">
              {isFilterMask ? tr(`Solo afecta filtros · ${layer.name}`, `Filters only · ${layer.name}`) : layer.name}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onToggleMaskLink(layer.id)}
            aria-label={mask.linked ? tr('Desenlazar máscara de la capa', 'Unlink mask from layer') : tr('Enlazar máscara a la capa', 'Link mask to layer')}
            title={
              mask.linked
                ? tr('Enlazada: capa y máscara se transforman juntas (clic para desenlazar)', 'Linked: layer and mask transform together (click to unlink)')
                : tr('Desenlazada: mover/transformar afecta solo al elemento activo (clic para enlazar)', 'Unlinked: move/transform affects only the active item (click to link)')
            }
            className={`px-1.5 py-1 rounded text-[11px] font-medium flex items-center gap-1 border transition ${
              mask.linked
                ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/40 text-[var(--camaleon-accent)]'
                : 'bg-neutral-800 border-neutral-700 text-neutral-300 hover:text-white'
            }`}
          >
            {mask.linked ? <Link2 className="w-3 h-3" /> : <Link2Off className="w-3 h-3 text-amber-400" />}
            <span>{mask.linked ? tr('Enlazada', 'Linked') : tr('Libre', 'Unlinked')}</span>
          </button>
        </div>
      </div>

      {/* Density, Feather, Expand/Contract, and Smooth/Round sliders */}
      <div className="space-y-3">
        {/* Densidad */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <label htmlFor="mask-density-slider" className="text-neutral-300 font-medium">
              {tr('Densidad', 'Density')}
            </label>
            <NumberStepper
              size="xs"
              ariaLabel={tr('Densidad de máscara (%)', 'Mask density (%)')}
              dataTestId="mask-density-input"
              min={0}
              max={100}
              unit="%"
              value={editingField === 'density' ? densityDraft : densityVal}
              onFocus={e => {
                setEditingField('density');
                setDensityDraft(String(densityVal));
                e.currentTarget.select();
              }}
              onChange={e => {
                setDensityDraft(e.target.value);
                const n = Number(e.target.value);
                if (e.target.value !== '' && !isNaN(n)) {
                  onUpdateMask(layer.id, { density: Math.max(0, Math.min(100, Math.round(n))) }, null);
                }
              }}
              onStep={nextVal => {
                setEditingField(null);
                onUpdateMask(layer.id, { density: Math.max(0, Math.min(100, Math.round(nextVal))) }, 'Ajustar Densidad de Máscara');
              }}
              onBlur={() => {
                setEditingField(null);
                const n = Number(densityDraft);
                const clamped =
                  densityDraft.trim() === '' || isNaN(n)
                    ? densityVal
                    : Math.max(0, Math.min(100, Math.round(n)));
                onUpdateMask(layer.id, { density: clamped }, 'Ajustar Densidad de Máscara');
              }}
              onKeyDown={e => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
              className="w-[92px]"
            />
          </div>
          <RangeSlider
            id="mask-density-slider"
            aria-label={tr('Deslizador de densidad de máscara', 'Mask density slider')}
            min={0}
            max={100}
            value={densityVal}
            unit="%"
            size="sm"
            onChange={e => {
              onUpdateMask(layer.id, { density: Number(e.target.value) }, null);
              pendingActionRef.current = 'Ajustar Densidad de Máscara';
            }}
            onKeyUp={() => scheduleSettleCommit('Ajustar Densidad de Máscara', 150)}
            onPointerUp={flushPendingCommit}
            className="w-full"
          />
        </div>

        {/* Desvanecimiento (Feather) */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <label htmlFor="mask-feather-slider" className="text-neutral-300 font-medium">
              {tr('Desvanecimiento (Feather)', 'Feather')}
            </label>
            <NumberStepper
              size="xs"
              ariaLabel={tr('Desvanecimiento de máscara (px)', 'Mask feather (px)')}
              dataTestId="mask-feather-input"
              min={0}
              max={80}
              unit="px"
              value={editingField === 'feather' ? featherDraft : featherVal}
              onFocus={e => {
                setEditingField('feather');
                setFeatherDraft(String(featherVal));
                e.currentTarget.select();
              }}
              onChange={e => {
                setFeatherDraft(e.target.value);
                const n = Number(e.target.value);
                if (e.target.value !== '' && !isNaN(n)) {
                  onUpdateMask(layer.id, { feather: Math.max(0, Math.min(80, Math.round(n))) }, null);
                }
              }}
              onStep={nextVal => {
                setEditingField(null);
                onUpdateMask(layer.id, { feather: Math.max(0, Math.min(80, Math.round(nextVal))) }, 'Ajustar Desvanecimiento de Máscara');
              }}
              onBlur={() => {
                setEditingField(null);
                const n = Number(featherDraft);
                const clamped =
                  featherDraft.trim() === '' || isNaN(n)
                    ? featherVal
                    : Math.max(0, Math.min(80, Math.round(n)));
                onUpdateMask(layer.id, { feather: clamped }, 'Ajustar Desvanecimiento de Máscara');
              }}
              onKeyDown={e => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
              className="w-[92px]"
            />
          </div>
          <RangeSlider
            id="mask-feather-slider"
            aria-label={tr('Deslizador de desvanecimiento de máscara', 'Mask feather slider')}
            min={0}
            max={80}
            value={featherVal}
            unit=" px"
            size="sm"
            onChange={e => {
              onUpdateMask(layer.id, { feather: Number(e.target.value) }, null);
              pendingActionRef.current = 'Ajustar Desvanecimiento de Máscara';
            }}
            onKeyUp={() => scheduleSettleCommit('Ajustar Desvanecimiento de Máscara', 150)}
            onPointerUp={flushPendingCommit}
            className="w-full"
          />
        </div>

        {/* Expandir y Contraer (Pivote centrado: izquierda contrae < 0, derecha expande > 0) */}
        <div className="space-y-1.5 pt-1 border-t border-neutral-800/70">
          <div className="flex items-center justify-between text-[11px]">
            <label htmlFor="mask-expand-slider" className="text-neutral-300 font-medium">
              {tr('Expandir / Contraer', 'Expand / Contract')}
            </label>
            <NumberStepper
              size="xs"
              ariaLabel={tr('Expandir o contraer máscara (px)', 'Expand or contract mask (px)')}
              dataTestId="mask-expand-input"
              min={-50}
              max={50}
              unit="px"
              value={editingField === 'expand' ? expandDraft : expandVal}
              onFocus={e => {
                setEditingField('expand');
                setExpandDraft(String(expandVal));
                e.currentTarget.select();
              }}
              onChange={e => {
                setExpandDraft(e.target.value);
                const n = Number(e.target.value);
                if (e.target.value !== '' && !isNaN(n)) {
                  onUpdateMask(layer.id, { expandContract: Math.max(-50, Math.min(50, Math.round(n))) }, null);
                }
              }}
              onStep={nextVal => {
                setEditingField(null);
                onUpdateMask(layer.id, { expandContract: Math.max(-50, Math.min(50, Math.round(nextVal))) }, 'Ajustar Expansión/Contracción de Máscara');
              }}
              onBlur={() => {
                setEditingField(null);
                const n = Number(expandDraft);
                const clamped =
                  expandDraft.trim() === '' || isNaN(n)
                    ? expandVal
                    : Math.max(-50, Math.min(50, Math.round(n)));
                onUpdateMask(layer.id, { expandContract: clamped }, 'Ajustar Expansión/Contracción de Máscara');
              }}
              onKeyDown={e => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
              className="w-[96px]"
            />
          </div>

          <div className="relative flex items-center h-5">
            {/* Track + bipolar fill anchored at center 0 */}
            <div
              className="absolute inset-x-0 h-[5px] rounded-full pointer-events-none overflow-hidden"
              style={{
                background: 'var(--camaleon-slider-track, rgba(255, 255, 255, 0.14))',
              }}
            >
              {expandVal !== 0 && (
                <div
                  className={`h-full transition-none ${
                    expandVal > 0 ? 'bg-[var(--camaleon-accent)]' : 'bg-amber-400'
                  }`}
                  style={{
                    position: 'absolute',
                    left: `${expandLeftPct}%`,
                    width: `${expandFillPct}%`,
                  }}
                />
              )}
              {/* Center pivot notch */}
              <div
                className="absolute top-0 bottom-0 left-1/2 -translate-x-px w-0.5 bg-neutral-300/80"
                aria-hidden="true"
              />
            </div>

            <RangeSlider
              id="mask-expand-slider"
              data-testid="mask-expand-slider"
              aria-label={tr('Deslizador centrado de expandir o contraer máscara', 'Mask expand/contract slider')}
              min={-50}
              max={50}
              step={1}
              value={expandVal}
              size="sm"
              hideFill
              trackBackground="transparent"
              accentColor={expandVal < 0 ? '#fbbf24' : undefined}
              formatValue={v => (v > 0 ? `+${v} px` : `${v} px`)}
              onChange={e => {
                onUpdateMask(layer.id, { expandContract: Number(e.target.value) }, null);
                pendingActionRef.current = 'Ajustar Expansión/Contracción de Máscara';
              }}
              onKeyUp={() => scheduleSettleCommit('Ajustar Expansión/Contracción de Máscara', 150)}
              onPointerUp={flushPendingCommit}
              className="relative z-10 w-full"
            />
          </div>

          <div className="flex items-center justify-between text-[11px] text-neutral-500 font-mono">
            <button
              type="button"
              onClick={() => onUpdateMask(layer.id, { expandContract: -50 }, 'Contraer Máscara')}
              className="hover:text-amber-400 transition cursor-pointer"
              title={tr('Contraer hacia adentro (-50px)', 'Contract inward (-50px)')}
            >
              {tr('Contraer (-50)', 'Contract (-50)')}
            </button>
            <button
              type="button"
              data-testid="mask-expand-reset-zero"
              onClick={() => onUpdateMask(layer.id, { expandContract: 0 }, 'Restablecer Expansión/Contracción')}
              className={`px-1.5 rounded transition cursor-pointer ${
                expandVal === 0 ? 'text-neutral-300 font-semibold' : 'text-neutral-400 hover:text-white'
              }`}
              title={tr('Restablecer pivote central (0)', 'Reset center pivot (0)')}
            >
              0
            </button>
            <button
              type="button"
              onClick={() => onUpdateMask(layer.id, { expandContract: 50 }, 'Expandir Máscara')}
              className="hover:text-[var(--camaleon-accent)] transition cursor-pointer"
              title={tr('Expandir hacia afuera (+50px)', 'Expand outward (+50px)')}
            >
              {tr('Expandir (+50)', 'Expand (+50)')}
            </button>
          </div>
        </div>

        {/* Redondear / Suavizar bordes irregulares */}
        <div className="space-y-1">
          <div className="flex items-center justify-between text-[11px]">
            <label htmlFor="mask-smooth-slider" className="text-neutral-300 font-medium">
              {tr('Redondear / Suavizar', 'Round / Smooth')}
            </label>
            <NumberStepper
              size="xs"
              ariaLabel={tr('Redondear o suavizar bordes de máscara (px)', 'Round or smooth mask edges (px)')}
              dataTestId="mask-smooth-input"
              min={0}
              max={40}
              unit="px"
              value={editingField === 'smooth' ? smoothDraft : smoothVal}
              onFocus={e => {
                setEditingField('smooth');
                setSmoothDraft(String(smoothVal));
                e.currentTarget.select();
              }}
              onChange={e => {
                setSmoothDraft(e.target.value);
                const n = Number(e.target.value);
                if (e.target.value !== '' && !isNaN(n)) {
                  onUpdateMask(layer.id, { smooth: Math.max(0, Math.min(40, Math.round(n))) }, null);
                }
              }}
              onStep={nextVal => {
                setEditingField(null);
                onUpdateMask(layer.id, { smooth: Math.max(0, Math.min(40, Math.round(nextVal))) }, 'Ajustar Suavizado/Redondeo de Máscara');
              }}
              onBlur={() => {
                setEditingField(null);
                const n = Number(smoothDraft);
                const clamped =
                  smoothDraft.trim() === '' || isNaN(n)
                    ? smoothVal
                    : Math.max(0, Math.min(40, Math.round(n)));
                onUpdateMask(layer.id, { smooth: clamped }, 'Ajustar Suavizado/Redondeo de Máscara');
              }}
              onKeyDown={e => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
              className="w-[92px]"
            />
          </div>
          <RangeSlider
            id="mask-smooth-slider"
            data-testid="mask-smooth-slider"
            aria-label={tr('Deslizador de redondear o suavizar máscara', 'Mask smooth slider')}
            min={0}
            max={40}
            value={smoothVal}
            unit=" px"
            size="sm"
            onChange={e => {
              onUpdateMask(layer.id, { smooth: Number(e.target.value) }, null);
              pendingActionRef.current = 'Ajustar Suavizado/Redondeo de Máscara';
            }}
            onKeyUp={() => scheduleSettleCommit('Ajustar Suavizado/Redondeo de Máscara', 150)}
            onPointerUp={flushPendingCommit}
            className="w-full"
          />
        </div>
      </div>

      {/* Canvas Preview & Quick Mask Operations */}
      <div className="pt-2 border-t border-neutral-800 space-y-2">
        {onToggleMaskPreview && (
          <button
            type="button"
            data-testid="toggle-mask-preview-btn"
            onClick={onToggleMaskPreview}
            className={`w-full py-1.5 px-2.5 rounded-md text-[11px] font-medium flex items-center justify-between border transition ${
              maskViewMode === 'grayscale-preview'
                ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] border-[var(--camaleon-accent)] font-semibold'
                : 'bg-neutral-900 hover:bg-neutral-800 text-neutral-200 border-neutral-700'
            }`}
          >
            <span className="flex items-center gap-1.5">
              {maskViewMode === 'grayscale-preview' ? (
                <EyeOff className="w-3.5 h-3.5" />
              ) : (
                <Eye className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
              )}
              <span>
                {maskViewMode === 'grayscale-preview'
                  ? tr('Salir de vista previa de máscara', 'Exit mask preview')
                  : tr('Ver máscara en lienzo', 'Preview mask on canvas')}
              </span>
            </span>
            <span className="text-[11px] font-mono opacity-75">{tr('Alt+Clic', 'Alt+Click')}</span>
          </button>
        )}

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            data-testid="invert-mask-btn"
            onClick={() => onInvertMask(layer.id)}
            className="py-1.5 px-2 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] font-medium flex items-center justify-center gap-1.5 border border-neutral-700/80 transition active:scale-95"
          >
            <FlipHorizontal className="w-3.5 h-3.5 text-cyan-400" />
            <span>{tr('Invertir', 'Invert')}</span>
          </button>

          <button
            type="button"
            data-testid="toggle-mask-enabled-btn"
            onClick={() => onToggleMaskEnabled(layer.id)}
            className={`py-1.5 px-2 rounded text-[11px] font-medium flex items-center justify-center gap-1.5 border transition active:scale-95 ${
              mask.enabled
                ? 'bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border-neutral-700/80'
                : 'bg-amber-500/15 hover:bg-amber-500/25 text-amber-300 border-amber-500/40'
            }`}
          >
            {mask.enabled ? <EyeOff className="w-3.5 h-3.5 text-amber-400" /> : <Eye className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
            <span>{mask.enabled ? tr('Desactivar', 'Disable') : tr('Activar', 'Enable')}</span>
          </button>

          <button
            type="button"
            data-testid="reset-mask-white-btn"
            onClick={() => onResetMask(layer.id, 255)}
            className="py-1.5 px-2 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] font-medium flex items-center justify-center gap-1.5 border border-neutral-700/80 transition active:scale-95"
            title={tr('Restablecer máscara en blanco (revela todo)', 'Reset mask to white (reveal all)')}
          >
            <RotateCcw className="w-3 h-3 text-neutral-300" />
            <span>{tr('Reiniciar (Blanco)', 'Reset (White)')}</span>
          </button>

          <button
            type="button"
            data-testid="reset-mask-black-btn"
            onClick={() => onResetMask(layer.id, 0)}
            className="py-1.5 px-2 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] font-medium flex items-center justify-center gap-1.5 border border-neutral-700/80 transition active:scale-95"
            title={tr('Llenar máscara de negro (oculta todo)', 'Fill mask with black (hide all)')}
          >
            <RotateCcw className="w-3 h-3 text-neutral-500" />
            <span>{tr('Ocultar (Negro)', 'Hide (Black)')}</span>
          </button>

          {onCopyMask && (
            <button
              type="button"
              data-testid="copy-mask-btn"
              onClick={() => onCopyMask(layer.id)}
              className="py-1.5 px-2 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-200 text-[11px] font-medium flex items-center justify-center gap-1.5 border border-neutral-700/80 transition active:scale-95"
            >
              <Copy className="w-3 h-3 text-neutral-300" />
              <span>{tr('Copiar', 'Copy')}</span>
            </button>
          )}

          {onPasteMask && (
            <button
              type="button"
              data-testid="paste-mask-btn"
              disabled={!hasCopiedMask}
              onClick={() => onPasteMask(layer.id)}
              className="py-1.5 px-2 rounded bg-neutral-800 hover:bg-neutral-700 disabled:opacity-35 disabled:hover:bg-neutral-800 text-neutral-200 text-[11px] font-medium flex items-center justify-center gap-1.5 border border-neutral-700/80 transition active:scale-95"
            >
              <Clipboard className="w-3 h-3 text-[var(--camaleon-accent)]" />
              <span>{tr('Pegar', 'Paste')}</span>
            </button>
          )}
        </div>
      </div>

      {/* Destructive Bake (Layer Mask only) & Non-Destructive Delete */}
      <div className="pt-2 border-t border-neutral-800 flex items-center gap-1.5">
        {!isFilterMask && onRequestApplyMask && (
          <button
            type="button"
            data-testid="apply-mask-btn"
            disabled={!canApplyMask}
            onClick={() => onRequestApplyMask(layer.id)}
            title={
              canApplyMask
                ? tr('Aplicar máscara de forma permanente sobre la capa', 'Permanently apply mask to the layer')
                : tr('No disponible para carpetas o capas de ajuste', 'Not available for groups or adjustment layers')
            }
            className="flex-1 py-1.5 px-2 rounded bg-neutral-800 hover:bg-[var(--camaleon-accent)]/20 hover:text-[var(--camaleon-accent)] hover:border-[var(--camaleon-accent)]/50 disabled:opacity-35 disabled:hover:bg-neutral-800 disabled:hover:text-neutral-400 text-neutral-200 text-[11px] font-medium flex items-center justify-center gap-1.5 border border-neutral-700 transition active:scale-95"
          >
            <Sparkles className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
            <span>{tr('Aplicar máscara', 'Apply mask')}</span>
          </button>
        )}

        <button
          type="button"
          data-testid="delete-mask-btn"
          onClick={() => onDeleteMask(layer.id)}
          className="flex-1 py-1.5 px-2 rounded bg-neutral-800 hover:bg-red-950/50 hover:text-red-300 hover:border-red-800/60 text-neutral-300 text-[11px] font-medium flex items-center justify-center gap-1.5 border border-neutral-700 transition active:scale-95"
        >
          <Trash2 className="w-3.5 h-3.5 text-red-400" />
          <span>{tr('Eliminar máscara', 'Delete mask')}</span>
        </button>
      </div>
    </div>
  );
};
