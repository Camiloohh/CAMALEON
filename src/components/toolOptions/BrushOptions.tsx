import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HardnessPreviewIcon } from './HardnessPreviewIcon';
import { ChevronDown, Paintbrush, SlidersHorizontal, X } from 'lucide-react';
import type { ToolOptionsBarProps } from './types';
import { CompactSliderControl } from './CompactSliderControl';
import { StyledSelect } from '../Common/StyledSelect';
import { DEFAULT_STYLUS_DYNAMICS, type StylusDynamicsConfig } from '../../utils/stylusDynamics';
import { useI18n } from '../../i18n/useI18n';

type Props = Pick<ToolOptionsBarProps,
  'activeTool' | 'settings' | 'onUpdateSettings' | 'activeBrushPreset'
  | 'onOpenBrushesPanel' | 'isEditingMask' | 'maskForegroundColor' | 'onMaskForegroundColorChange'
  | 'cloneSourceAnchor' | 'onClearCloneSource'
>;

export function BrushOptions({
  activeTool,
  settings,
  onUpdateSettings,
  activeBrushPreset,
  onOpenBrushesPanel,
  cloneSourceAnchor,
  onClearCloneSource,
}: Props) {
  const { tr } = useI18n();
  const [dynOpen, setDynOpen] = useState(false);
  const [popoverPos, setPopoverPos] = useState<{ left: number; top: number } | null>(null);
  const dynRef = useRef<HTMLDivElement>(null);
  const popoverElRef = useRef<HTMLDivElement>(null);
  const dynamics: StylusDynamicsConfig = {
    ...DEFAULT_STYLUS_DYNAMICS,
    ...(settings.stylusDynamics ?? {}),
  };

  useEffect(() => {
    if (!dynOpen) return;
    const syncPos = () => {
      const rect = dynRef.current?.getBoundingClientRect();
      if (!rect) return;
      const popW = 256;
      const left = Math.max(8, Math.min(window.innerWidth - popW - 8, rect.left));
      setPopoverPos({ left, top: rect.bottom + 6 });
    };
    syncPos();
    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (dynRef.current?.contains(target) || popoverElRef.current?.contains(target)) return;
      setDynOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('resize', syncPos);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('resize', syncPos);
    };
  }, [dynOpen]);

  const updateDynamics = (partial: Partial<StylusDynamicsConfig>) => {
    onUpdateSettings({ stylusDynamics: { ...dynamics, ...partial } });
  };

  return (
    <div className="flex items-center gap-2.5 shrink-0">
      {(activeTool === 'brush' || activeTool === 'eraser') && (
        <>
          {/* Active Brush Preset Selector Button */}
          <button
            type="button"
            onClick={onOpenBrushesPanel}
            data-testid="open-brushes-panel-btn"
            className="flex items-center gap-1.5 px-2 py-0.5 rounded bg-neutral-800/90 hover:bg-neutral-700 border border-neutral-700/80 text-[11px] text-neutral-200 transition shrink-0"
            title={tr('Abrir panel de Pinceles Personalizados', 'Open Custom Brushes panel')}
          >
            <Paintbrush className="w-3 h-3 text-[var(--camaleon-accent)]" />
            <span className="max-w-[115px] truncate">{activeBrushPreset?.name || tr('Redondo Suave', 'Soft Round')}</span>
            <ChevronDown className="w-3 h-3 text-neutral-400" />
          </button>

          <div className="h-4 w-px bg-neutral-800 shrink-0" />
        </>
      )}

      {activeTool === 'healing-brush' && (
        <>
          <div className="flex items-center bg-neutral-800/90 border border-neutral-700/80 rounded overflow-hidden">
            {(
              [
                { id: 'spot', label: tr('Puntual', 'Spot'), title: tr('Corrección puntual automática del entorno', 'Automatic spot healing from surroundings') },
                { id: 'sampled', label: tr('Con origen', 'Sampled'), title: tr('Transferir textura desde origen (Alt+Clic)', 'Transfer texture from source (Alt+Click)') },
              ] as const
            ).map(mode => {
              const active = (settings.healingMode ?? 'spot') === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  data-testid={`healing-mode-${mode.id}`}
                  onClick={() => onUpdateSettings({ healingMode: mode.id })}
                  title={mode.title}
                  className={`px-2 py-0.5 text-[11px] transition cursor-pointer ${
                    active
                      ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] font-semibold'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {mode.label}
                </button>
              );
            })}
          </div>
          <div className="h-4 w-px bg-neutral-800 shrink-0" />
        </>
      )}

      <CompactSliderControl
        label={tr('Tamaño', 'Size')}
        testId="brush-size-input"
        value={settings.brushSize}
        min={1}
        max={500}
        unit="px"
        onChange={val => onUpdateSettings({ brushSize: val })}
      />

      <CompactSliderControl
        label={tr('Dureza', 'Hardness')}
        testId="brush-hardness-input"
        value={settings.brushHardness}
        min={0}
        max={100}
        unit="%"
        leadingIcon={<HardnessPreviewIcon hardness={settings.brushHardness} />}
        onChange={val => onUpdateSettings({ brushHardness: val })}
      />

      <CompactSliderControl
        label={tr('Opacidad', 'Opacity')}
        testId="brush-opacity-input"
        value={settings.brushOpacity}
        min={1}
        max={100}
        unit="%"
        onChange={val => onUpdateSettings({ brushOpacity: val })}
      />

      <CompactSliderControl
        label={tr('Flujo', 'Flow')}
        testId="brush-flow-input"
        value={settings.brushFlow ?? 100}
        min={1}
        max={100}
        unit="%"
        onChange={val => onUpdateSettings({ brushFlow: val })}
      />

      {(activeTool === 'brush' || activeTool === 'eraser') && (
        <>
          <CompactSliderControl
            label={tr('Suavizar', 'Smoothing')}
            testId="brush-smoothing-input"
            value={settings.brushSmoothing ?? 35}
            min={0}
            max={100}
            unit="%"
            onChange={val => onUpdateSettings({ brushSmoothing: val })}
          />

          <div ref={dynRef} className="relative shrink-0">
            <button
              type="button"
              data-testid="brush-dynamics-btn"
              onClick={() => setDynOpen(v => !v)}
              className={`flex items-center gap-1 px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
                dynOpen || dynamics.scatterAmount > 0 || dynamics.grainAmount > 0 || dynamics.smudgeStrength > 0 || dynamics.usePredictedEvents
                  ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/60 text-[var(--camaleon-accent)]'
                  : 'bg-neutral-800/90 hover:bg-neutral-700 border-neutral-700/80 text-neutral-300'
              }`}
              title={tr('Dinámicas de tableta gráfica, dispersión, grano y mezcla húmeda', 'Tablet stylus dynamics, scatter, grain, and wet smudge')}
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>{tr('Dinámicas', 'Dynamics')}</span>
              <ChevronDown className="w-3 h-3 opacity-70" />
            </button>

            {dynOpen && popoverPos && createPortal(
              <div
                ref={popoverElRef}
                data-testid="brush-dynamics-popover"
                style={{ left: popoverPos.left, top: popoverPos.top }}
                className="fixed w-64 rounded-lg border border-neutral-700/90 bg-neutral-900/98 p-3 shadow-2xl z-[120] space-y-2.5 text-[11px] text-neutral-200 backdrop-blur-sm"
              >
                <div className="flex items-center justify-between border-b border-neutral-800 pb-1.5">
                  <span className="font-semibold text-neutral-100">{tr('Dinámicas de Lápiz', 'Stylus Dynamics')}</span>
                  <label className="flex items-center gap-1.5 text-neutral-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dynamics.enabled}
                      onChange={e => updateDynamics({ enabled: e.target.checked })}
                      className="accent-[var(--camaleon-accent)]"
                    />
                    <span>{tr('Activas', 'Enabled')}</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-1.5">
                  {(
                    [
                      ['sizeFromTilt', tr('Tamaño por inclinación (tilt)', 'Size from tilt')],
                      ['opacityFromTilt', tr('Opacidad por inclinación', 'Opacity from tilt')],
                      ['roundnessFromTilt', tr('Redondez por inclinación', 'Roundness from tilt')],
                      ['angleFromTwist', tr('Ángulo por giro (twist/azimut)', 'Angle from twist / azimuth')],
                      ['usePredictedEvents', tr('Predicción baja latencia', 'Low-latency prediction')],
                    ] as const
                  ).map(([key, label]) => (
                    <label key={key} className="flex items-center justify-between cursor-pointer text-neutral-300 hover:text-white">
                      <span>{label}</span>
                      <input
                        type="checkbox"
                        checked={dynamics[key]}
                        onChange={e => updateDynamics({ [key]: e.target.checked })}
                        className="accent-[var(--camaleon-accent)]"
                      />
                    </label>
                  ))}
                </div>

                <div className="space-y-2 border-t border-neutral-800 pt-2">
                  <div>
                    <div className="flex justify-between text-neutral-400 mb-0.5">
                      <span>{tr('Dispersión (scatter)', 'Scatter')}</span>
                      <span className="font-mono text-neutral-200">{Math.round(dynamics.scatterAmount * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(dynamics.scatterAmount * 100)}
                      onChange={e => updateDynamics({ scatterAmount: Number(e.target.value) / 100 })}
                      className="w-full accent-[var(--camaleon-accent)] h-1.5"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-neutral-400 mb-0.5">
                      <span>{tr('Grano / textura', 'Grain / texture')}</span>
                      <span className="font-mono text-neutral-200">{Math.round(dynamics.grainAmount * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(dynamics.grainAmount * 100)}
                      onChange={e => updateDynamics({ grainAmount: Number(e.target.value) / 100 })}
                      className="w-full accent-[var(--camaleon-accent)] h-1.5"
                    />
                  </div>
                  <div>
                    <div className="flex justify-between text-neutral-400 mb-0.5">
                      <span>{tr('Mezcla húmeda (smudge)', 'Wet smudge')}</span>
                      <span className="font-mono text-neutral-200">{Math.round(dynamics.smudgeStrength * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={Math.round(dynamics.smudgeStrength * 100)}
                      onChange={e => updateDynamics({ smudgeStrength: Number(e.target.value) / 100 })}
                      className="w-full accent-[var(--camaleon-accent)] h-1.5"
                    />
                  </div>
                </div>
              </div>,
              document.body
            )}
          </div>
        </>
      )}

      {(activeTool === 'clone-stamp' || activeTool === 'healing-brush') && (
        <>
          {(activeTool === 'clone-stamp' || (settings.healingMode ?? 'spot') === 'sampled') && (
            <button
              type="button"
              data-testid="retouch-aligned-toggle"
              onClick={() => onUpdateSettings({ cloneAligned: !(settings.cloneAligned ?? true) })}
              className={`px-2 py-0.5 rounded text-[11px] border transition cursor-pointer ${
                (settings.cloneAligned ?? true)
                  ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)]/60 text-[var(--camaleon-accent)] font-medium'
                  : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
              }`}
              title={tr('Mantener desplazamiento relativo del origen entre trazos', 'Keep relative source offset across strokes')}
            >
              {tr('Alineado', 'Aligned')}
            </button>
          )}

          <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
            <span className="text-[11px] text-neutral-400">{tr('Muestreo:', 'Sample:')}</span>
            <StyledSelect
              ariaLabel={tr('Muestreo de capas', 'Layer sampling')}
              testId="retouch-sample-layers-select"
              size="xs"
              value={settings.cloneSampleAllLayers ? 'all' : 'current'}
              onChange={val => onUpdateSettings({ cloneSampleAllLayers: val === 'all' })}
              minMenuWidth={145}
              className="w-[125px]"
              options={[
                { value: 'current', label: tr('Capa actual', 'Current layer') },
                { value: 'all', label: tr('Todas las capas', 'All layers') },
              ]}
            />
          </div>

          {(activeTool === 'clone-stamp' || (settings.healingMode ?? 'spot') === 'sampled') && (
            <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
              {cloneSourceAnchor ? (
                <span
                  data-testid="clone-source-badge"
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-cyan-950/50 border border-cyan-500/40 text-cyan-200 font-mono text-[11px]"
                >
                  <span>
                    {tr('Origen:', 'Source:')} {Math.round(cloneSourceAnchor.docX)}, {Math.round(cloneSourceAnchor.docY)}
                  </span>
                  {onClearCloneSource && (
                    <button
                      type="button"
                      onClick={onClearCloneSource}
                      aria-label={tr('Limpiar punto de origen de clonación', 'Clear clone source point')}
                      title={tr('Limpiar punto de origen', 'Clear source point')}
                      className="text-cyan-300 hover:text-white ml-0.5 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ) : (
                <span
                  data-testid="clone-source-hint"
                  className="text-[11px] text-amber-300/90 font-medium"
                >
                  {tr('Alt+Clic para fijar origen', 'Alt+Click to set source')}
                </span>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
