import { HardnessPreviewIcon } from './HardnessPreviewIcon';
import { ChevronDown, Paintbrush, X } from 'lucide-react';
import type { ToolOptionsBarProps } from './types';
import { CompactSliderControl } from './CompactSliderControl';
import { StyledSelect } from '../Common/StyledSelect';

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
        <CompactSliderControl
          label="Suavizar"
          testId="brush-smoothing-input"
          value={settings.brushSmoothing ?? 35}
          min={0}
          max={100}
          unit="%"
          onChange={val => onUpdateSettings({ brushSmoothing: val })}
        />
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
