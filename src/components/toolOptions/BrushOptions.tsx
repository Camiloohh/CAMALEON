import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HardnessPreviewIcon } from './HardnessPreviewIcon';
import { ChevronDown, Paintbrush, SlidersHorizontal, X } from 'lucide-react';
import type { ToolOptionsBarProps } from './types';
import { CompactSliderControl } from './CompactSliderControl';
import { StyledSelect } from '../Common/StyledSelect';
import { DEFAULT_STYLUS_DYNAMICS, type StylusDynamicsConfig } from '../../utils/stylusDynamics';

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
  isEditingMask = false,
  maskForegroundColor = '#000000',
  onMaskForegroundColorChange,
  cloneSourceAnchor,
  onClearCloneSource,
}: Props) {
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
            title="Abrir panel de Pinceles Personalizados"
          >
            <Paintbrush className="w-3 h-3 text-[var(--camaleon-accent)]" />
            <span className="max-w-[115px] truncate">{activeBrushPreset?.name || 'Redondo Suave'}</span>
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
                { id: 'spot', label: 'Puntual', title: 'Corrección puntual automática del entorno' },
                { id: 'sampled', label: 'Con origen', title: 'Transferir textura desde origen (Alt+Clic)' },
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
        label="Tamaño"
        testId="brush-size-input"
        value={settings.brushSize}
        min={1}
        max={500}
        unit="px"
        onChange={val => onUpdateSettings({ brushSize: val })}
      />

      <CompactSliderControl
        label="Dureza"
        testId="brush-hardness-input"
        value={settings.brushHardness}
        min={0}
        max={100}
        unit="%"
        leadingIcon={<HardnessPreviewIcon hardness={settings.brushHardness} />}
        onChange={val => onUpdateSettings({ brushHardness: val })}
      />

      <CompactSliderControl
        label="Opacidad"
        testId="brush-opacity-input"
        value={settings.brushOpacity}
        min={1}
        max={100}
        unit="%"
        onChange={val => onUpdateSettings({ brushOpacity: val })}
      />

      <CompactSliderControl
        label="Flujo"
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
            label="Suavizar"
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
              title="Dinámicas de tableta gráfica, dispersión, grano y mezcla húmeda"
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>Dinámicas</span>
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
                  <span className="font-semibold text-neutral-100">Dinámicas de Lápiz</span>
                  <label className="flex items-center gap-1.5 text-neutral-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dynamics.enabled}
                      onChange={e => updateDynamics({ enabled: e.target.checked })}
                      className="accent-[var(--camaleon-accent)]"
                    />
                    <span>Activas</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 gap-1.5">
                  {(
                    [
                      ['sizeFromTilt', 'Tamaño por inclinación (tilt)'],
                      ['opacityFromTilt', 'Opacidad por inclinación'],
                      ['roundnessFromTilt', 'Redondez por inclinación'],
                      ['angleFromTwist', 'Ángulo por giro (twist/azimut)'],
                      ['usePredictedEvents', 'Predicción baja latencia'],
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
                      <span>Dispersión (scatter)</span>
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
                      <span>Grano / textura</span>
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
                      <span>Mezcla húmeda (smudge)</span>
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
              title="Mantener desplazamiento relativo del origen entre trazos"
            >
              Alineado
            </button>
          )}

          <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
            <span className="text-[11px] text-neutral-400">Muestreo:</span>
            <StyledSelect
              ariaLabel="Muestreo de capas"
              testId="retouch-sample-layers-select"
              size="xs"
              value={settings.cloneSampleAllLayers ? 'all' : 'current'}
              onChange={val => onUpdateSettings({ cloneSampleAllLayers: val === 'all' })}
              minMenuWidth={145}
              className="w-[125px]"
              options={[
                { value: 'current', label: 'Capa actual' },
                { value: 'all', label: 'Todas las capas' },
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
                    Origen: {Math.round(cloneSourceAnchor.docX)}, {Math.round(cloneSourceAnchor.docY)}
                  </span>
                  {onClearCloneSource && (
                    <button
                      type="button"
                      onClick={onClearCloneSource}
                      aria-label="Limpiar punto de origen de clonación"
                      title="Limpiar punto de origen"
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
                  Alt+Clic para fijar origen
                </span>
              )}
            </div>
          )}
        </>
      )}

      {activeTool === 'brush' && !isEditingMask && (
        <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800 shrink-0">
          <span className="text-[11px] text-neutral-400">Color:</span>
          <input
            type="color"
            value={settings.brushColor}
            onChange={e => onUpdateSettings({ brushColor: e.target.value })}
            className="w-5 h-5 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
          />
          <span className="font-mono text-[11px] text-neutral-300 uppercase">{settings.brushColor}</span>
        </div>
      )}

      {isEditingMask && (
        <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800 shrink-0">
          <span className="text-[11px] text-neutral-400 font-medium">Máscara:</span>
          <button
            type="button"
            onClick={() =>
              onMaskForegroundColorChange?.(
                maskForegroundColor.toLowerCase() === '#000000' ? '#ffffff' : '#000000'
              )
            }
            style={{ backgroundColor: activeTool === 'eraser' ? '#ffffff' : maskForegroundColor }}
            className="w-4 h-4 rounded border border-neutral-500 shrink-0"
            title="Alternar negro (ocultar) / blanco (revelar)"
            aria-label="Color activo de máscara"
          />
          <span className="font-mono text-[11px] text-neutral-300 uppercase">
            {activeTool === 'eraser' ? 'REVELAR' : maskForegroundColor.toLowerCase() === '#000000' ? 'OCULTAR' : maskForegroundColor}
          </span>
        </div>
      )}
    </div>
  );
}
