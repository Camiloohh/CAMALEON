import React from 'react';
import { Crosshair, Info, Waves } from 'lucide-react';
import type { Layer } from '../../../types/editor';
import {
  BloomData,
  FilterEdgeMode,
  FilterQuality,
  GaussianBlurData,
  HalftoneData,
  LiquifyData,
  MosaicData,
  MotionBlurData,
  ProfessionalFilterData,
  ReduceNoiseData,
  SmartSharpenData,
} from '../../../filters/types';
import {
  isStage15CreativeFilterType,
  isStage2PbrFilterType,
  normalizeFilterData,
} from '../../../filters/registry';
import {
  FilterSegmentedControl,
  FilterSliderField,
  FilterToolbarHeader,
} from './FilterParameterPanel';
import { PbrFilterControls } from './PbrFilterControls';
import { CreativeFilterControls } from './CreativeFilterControls';
import { NumberStepper } from '../../Common/NumberStepper';
import { useI18n } from '../../../i18n/useI18n';

interface ProfessionalFilterControlsProps {
  data: ProfessionalFilterData;
  onChange: (next: ProfessionalFilterData) => void;
  onReset: () => void;
  previewEnabled?: boolean;
  onTogglePreview?: () => void;
  compareOriginal?: boolean;
  onCompareOriginalChange?: (compare: boolean) => void;
  onOpenLiquifyWorkspace?: () => void;
  showHeaderToolbar?: boolean;
  availableLayers?: Layer[];
  activeLayerId?: string;
  onLocateBrightestFlare?: () => { centerX: number; centerY: number } | null;
}

function useQualityOptions(): Array<{ value: FilterQuality; label: string }> {
  const { tr } = useI18n();
  return [
    { value: 'fast', label: tr('Rápida', 'Fast') },
    { value: 'balanced', label: tr('Equilibrada', 'Balanced') },
    { value: 'high', label: tr('Alta', 'High') },
  ];
}

function useEdgeOptions(): Array<{ value: FilterEdgeMode; label: string }> {
  const { tr } = useI18n();
  return [
    { value: 'clamp', label: tr('Repetir borde', 'Clamp edge') },
    { value: 'transparent', label: tr('Transparente', 'Transparent') },
    { value: 'mirror', label: tr('Espejo', 'Mirror') },
  ];
}

export const ProfessionalFilterControls: React.FC<ProfessionalFilterControlsProps> = ({
  data,
  onChange,
  onReset,
  previewEnabled,
  onTogglePreview,
  compareOriginal,
  onCompareOriginalChange,
  onOpenLiquifyWorkspace,
  showHeaderToolbar = true,
  availableLayers,
  activeLayerId,
  onLocateBrightestFlare,
}) => {
  const patch = <T extends ProfessionalFilterData>(partial: Partial<T>) => {
    onChange(normalizeFilterData({ ...data, ...partial }, data.type) ?? data);
  };

  const { tr } = useI18n();
  return (
    <div className="space-y-3" data-testid={`filter-controls-${data.type}`}>
      {showHeaderToolbar && (
        <FilterToolbarHeader
          filterType={data.type}
          data={data}
          onApplyPreset={preset => onChange(normalizeFilterData(preset, data.type) ?? data)}
          onReset={onReset}
          previewEnabled={previewEnabled}
          onTogglePreview={onTogglePreview}
          compareOriginal={compareOriginal}
          onCompareOriginalChange={onCompareOriginalChange}
        />
      )}

      {data.type === 'field-blur' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {data.pins.map((_, i) => (
              <button key={i} type="button" aria-pressed={i === data.selected}
                aria-label={tr('Punto', 'Pin') + ' ' + (i + 1)}
                className="rounded-full bg-neutral-700 size-6 aria-pressed:bg-[var(--camaleon-accent)]"
                onClick={() => patch({ selected: i })}>{i + 1}</button>
            ))}
            <button type="button" disabled={data.pins.length >= 16} className="disabled:opacity-40"
              onClick={() => {
                const positions = Array.from({ length: 16 }, (_, i) => ({
                  x: (i % 4 + 1) / 5, y: (Math.floor(i / 4) + 1) / 5,
                }));
                const pos = positions.find(pt => data.pins.every(p => Math.hypot(pt.x - p.x, pt.y - p.y) > 0.08))!;
                patch({ selected: data.pins.length, pins: [...data.pins, { ...pos, radius: 15 }] });
              }}>
              {tr('+ Punto', '+ Pin')}
            </button>
            <button type="button" disabled={data.pins.length === 1} className="disabled:opacity-40"
              onClick={() => patch({ selected: Math.max(0, data.selected - 1),
                pins: data.pins.filter((_, i) => i !== data.selected) })}>
              {tr('Quitar', 'Remove')}
            </button>
          </div>
          {(['radius', 'x', 'y'] as const).map(key => {
            const radius = key === 'radius';
            const scale = radius ? 1 : 100;
            return <FilterSliderField key={key} label={radius ? tr('Radio', 'Radius') : key.toUpperCase()}
              testId={'field-blur-' + key} value={data.pins[data.selected][key] * scale}
              min={0} max={radius ? 150 : 100} step={0.5} precision={1} unit={radius ? 'px' : '%'}
              onChange={value => patch({ pins: data.pins.map((pin, i) =>
                i === data.selected ? { ...pin, [key]: value / scale } : pin) })} />;
          })}
        </div>
      )}
      {data.type === 'gaussian-blur' && (
        <GaussianBlurFields data={data} onPatch={patch} />
      )}
      {data.type === 'motion-blur' && (
        <MotionBlurFields data={data} onPatch={patch} />
      )}
      {data.type === 'smart-sharpen' && (
        <SmartSharpenFields data={data} onPatch={patch} />
      )}
      {data.type === 'median' && (
        <FilterSliderField label={tr('Radio', 'Radius')} value={data.radius} min={0} max={8}
          unit="px" testId="filter-median-radius" onChange={radius => patch({ radius })} />
      )}
      {data.type === 'reduce-noise' && (
        <ReduceNoiseFields data={data} onPatch={patch} />
      )}
      {data.type === 'bloom' && (
        <BloomFields data={data} onPatch={patch} />
      )}
      {data.type === 'halftone' && (
        <HalftoneFields data={data} onPatch={patch} />
      )}
      {data.type === 'mosaic' && (
        <MosaicFields data={data} onPatch={patch} />
      )}
      {data.type === 'liquify' && (
        <LiquifySummaryFields
          data={data}
          onPatch={patch}
          onOpenLiquifyWorkspace={onOpenLiquifyWorkspace}
        />
      )}
      {isStage2PbrFilterType(data.type) && (
        <PbrFilterControls
          data={data}
          onChange={onChange}
          availableLayers={availableLayers}
          activeLayerId={activeLayerId}
        />
      )}
      {isStage15CreativeFilterType(data.type) && (
        <CreativeFilterControls
          data={data}
          onChange={onChange}
          availableLayers={availableLayers}
          activeLayerId={activeLayerId}
          onLocateBrightestFlare={onLocateBrightestFlare}
        />
      )}
    </div>
  );
};

const GaussianBlurFields: React.FC<{
  data: GaussianBlurData;
  onPatch: (p: Partial<GaussianBlurData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  const qualityOptions = useQualityOptions();
  const edgeOptions = useEdgeOptions();
  return (
    <div className="space-y-3">
      <FilterSliderField
        label={tr('Radio', 'Radius')}
        value={data.radius}
        min={0}
        max={150}
        step={0.5}
        precision={1}
        unit="px"
        testId="filter-gaussian-radius"
        onChange={radius => onPatch({ radius })}
      />
      <FilterSliderField
        label={tr('Intensidad', 'Intensity')}
        value={data.intensity}
        min={0}
        max={100}
        unit="%"
        testId="filter-gaussian-intensity"
        onChange={intensity => onPatch({ intensity })}
      />
      <FilterSegmentedControl
        label={tr('Tratamiento de bordes', 'Edge handling')}
        value={data.edgeMode}
        options={edgeOptions}
        testIdPrefix="filter-gaussian-edge"
        onChange={edgeMode => onPatch({ edgeMode })}
      />
      <FilterSegmentedControl
        label={tr('Calidad de procesamiento', 'Processing quality')}
        value={data.quality}
        options={qualityOptions}
        testIdPrefix="filter-gaussian-quality"
        onChange={quality => onPatch({ quality })}
      />
    </div>
  );
};

const MotionBlurFields: React.FC<{
  data: MotionBlurData;
  onPatch: (p: Partial<MotionBlurData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  const qualityOptions = useQualityOptions();
  return (
    <div className="space-y-3">
      <FilterSegmentedControl
        label={tr('Modo de movimiento', 'Motion mode')}
        value={data.mode}
        options={[
          { value: 'linear', label: tr('Lineal', 'Linear') },
          { value: 'radial', label: tr('Radial', 'Radial') },
          { value: 'zoom', label: tr('Zoom', 'Zoom') },
        ]}
        testIdPrefix="filter-motion-mode"
        onChange={mode => onPatch({ mode })}
      />

      <FilterSliderField
        label={data.mode === 'linear' ? tr('Distancia', 'Distance') : tr('Intensidad', 'Intensity')}
        value={data.distance}
        min={0}
        max={data.mode === 'linear' ? 2000 : 250}
        unit={data.mode === 'linear' ? 'px' : ''}
        testId="filter-motion-distance"
        onChange={distance => onPatch({ distance })}
      />

      {data.mode === 'linear' && (
        <>
          <FilterSliderField
            label={tr('Ángulo', 'Angle')}
            value={data.angle}
            min={-180}
            max={180}
            unit="°"
            testId="filter-motion-angle"
            onChange={angle => onPatch({ angle })}
          />
          <FilterSliderField
            label={tr('Balance direccional', 'Direction balance')}
            value={data.directionBalance}
            min={-100}
            max={100}
            unit="%"
            testId="filter-motion-balance"
            onChange={directionBalance => onPatch({ directionBalance })}
          />
        </>
      )}

      {(data.mode === 'radial' || data.mode === 'zoom') && (
        <div className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2.5">
          <div className="flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 text-cyan-300 font-medium">
              <Crosshair className="w-3.5 h-3.5" />
              {tr('Centro interactivo en lienzo', 'Interactive canvas center')}
            </span>
            <button
              type="button"
              onClick={() => onPatch({ centerX: 0.5, centerY: 0.5 })}
              className="text-[11px] text-neutral-400 hover:text-white underline cursor-pointer"
            >
              {tr('Centrar', 'Center')}
            </button>
          </div>
          <FilterSliderField
            label={tr('Centro X', 'Center X')}
            value={Math.round(data.centerX * 100)}
            min={0}
            max={100}
            unit="%"
            testId="filter-motion-cx"
            onChange={pct => onPatch({ centerX: pct / 100 })}
          />
          <FilterSliderField
            label={tr('Centro Y', 'Center Y')}
            value={Math.round(data.centerY * 100)}
            min={0}
            max={100}
            unit="%"
            testId="filter-motion-cy"
            onChange={pct => onPatch({ centerY: pct / 100 })}
          />
        </div>
      )}

      <FilterSliderField
        label={tr('Muestras', 'Samples')}
        value={data.samples}
        min={8}
        max={64}
        testId="filter-motion-samples"
        onChange={samples => onPatch({ samples })}
      />

      <FilterSegmentedControl
        label={tr('Calidad', 'Quality')}
        value={data.quality}
        options={qualityOptions}
        testIdPrefix="filter-motion-quality"
        onChange={quality => onPatch({ quality })}
      />
    </div>
  );
};

const SmartSharpenFields: React.FC<{
  data: SmartSharpenData;
  onPatch: (p: Partial<SmartSharpenData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-3">
      <FilterSliderField
        label={tr('Cantidad', 'Amount')}
        value={data.amount}
        min={0}
        max={300}
        unit="%"
        testId="filter-sharpen-amount"
        onChange={amount => onPatch({ amount })}
      />
      <FilterSliderField
        label={tr('Radio', 'Radius')}
        value={data.radius}
        min={0.2}
        max={12}
        step={0.1}
        precision={1}
        unit="px"
        testId="filter-sharpen-radius"
        onChange={radius => onPatch({ radius })}
      />
      <FilterSliderField
        label={tr('Umbral de detalle', 'Detail threshold')}
        value={data.threshold}
        min={0}
        max={64}
        testId="filter-sharpen-threshold"
        onChange={threshold => onPatch({ threshold })}
      />
      <FilterSliderField
        label={tr('Protección de bordes', 'Edge protection')}
        value={data.edgeProtection}
        min={0}
        max={100}
        unit="%"
        testId="filter-sharpen-edge"
        onChange={edgeProtection => onPatch({ edgeProtection })}
      />
      <FilterSliderField
        label={tr('Reducción de halos', 'Halo reduction')}
        value={data.haloReduction}
        min={0}
        max={100}
        unit="%"
        testId="filter-sharpen-halo"
        onChange={haloReduction => onPatch({ haloReduction })}
      />
      <FilterSliderField
        label={tr('Protección contra ruido', 'Noise guard')}
        value={data.noiseGuard}
        min={0}
        max={100}
        unit="%"
        testId="filter-sharpen-noise"
        onChange={noiseGuard => onPatch({ noiseGuard })}
      />
    </div>
  );
};

const ReduceNoiseFields: React.FC<{
  data: ReduceNoiseData;
  onPatch: (p: Partial<ReduceNoiseData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  const qualityOptions = useQualityOptions();
  return (
    <div className="space-y-3">
      <FilterSliderField
        label={tr('Ruido de luminancia', 'Luminance noise')}
        value={data.luminanceStrength}
        min={0}
        max={100}
        unit="%"
        testId="filter-noise-luma"
        onChange={luminanceStrength => onPatch({ luminanceStrength })}
      />
      <FilterSliderField
        label={tr('Ruido cromático (color)', 'Color (chroma) noise')}
        value={data.chromaStrength}
        min={0}
        max={100}
        unit="%"
        testId="filter-noise-chroma"
        onChange={chromaStrength => onPatch({ chromaStrength })}
      />
      <FilterSliderField
        label={tr('Preservación de detalles', 'Detail preservation')}
        value={data.detailPreservation}
        min={0}
        max={100}
        unit="%"
        testId="filter-noise-detail"
        onChange={detailPreservation => onPatch({ detailPreservation })}
      />
      <FilterSliderField
        label={tr('Preservación de bordes', 'Edge preservation')}
        value={data.edgePreservation}
        min={0}
        max={100}
        unit="%"
        testId="filter-noise-edge"
        onChange={edgePreservation => onPatch({ edgePreservation })}
      />
      <FilterSegmentedControl
        label={tr('Calidad', 'Quality')}
        value={data.quality}
        options={qualityOptions}
        testIdPrefix="filter-noise-quality"
        onChange={quality => onPatch({ quality })}
      />
    </div>
  );
};

const BloomFields: React.FC<{
  data: BloomData;
  onPatch: (p: Partial<BloomData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-3">
      <FilterSliderField
        label={tr('Umbral de luminosidad', 'Luminance threshold')}
        value={data.threshold}
        min={0}
        max={100}
        unit="%"
        testId="filter-bloom-threshold"
        onChange={threshold => onPatch({ threshold })}
      />
      <FilterSliderField
        label={tr('Intensidad', 'Intensity')}
        value={data.intensity}
        min={0}
        max={250}
        unit="%"
        testId="filter-bloom-intensity"
        onChange={intensity => onPatch({ intensity })}
      />
      <FilterSliderField
        label={tr('Radio', 'Radius')}
        value={data.radius}
        min={1}
        max={160}
        unit="px"
        testId="filter-bloom-radius"
        onChange={radius => onPatch({ radius })}
      />
      <FilterSliderField
        label={tr('Suavidad de umbral', 'Threshold softness')}
        value={data.softness}
        min={0}
        max={100}
        unit="%"
        testId="filter-bloom-softness"
        onChange={softness => onPatch({ softness })}
      />
      <FilterSliderField
        label={tr('Saturación del resplandor', 'Glow saturation')}
        value={data.saturation}
        min={0}
        max={200}
        unit="%"
        testId="filter-bloom-saturation"
        onChange={saturation => onPatch({ saturation })}
      />
      <FilterSliderField
        label={tr('Mezcla', 'Mix')}
        value={data.mix}
        min={0}
        max={100}
        unit="%"
        testId="filter-bloom-mix"
        onChange={mix => onPatch({ mix })}
      />

      <div className="flex items-center justify-between gap-2 pt-1">
        <label className="flex items-center gap-2 text-[11px] text-neutral-300 cursor-pointer">
          <input
            type="checkbox"
            data-testid="filter-bloom-tint-enabled"
            checked={data.tintEnabled}
            onChange={e => onPatch({ tintEnabled: e.target.checked })}
            className="accent-[var(--camaleon-accent)]"
          />
          <span>{tr('Teñir resplandor', 'Tint glow')}</span>
        </label>
        <div className="flex items-center gap-1.5">
          <input
            type="color"
            aria-label={tr('Color del resplandor', 'Glow color')}
            disabled={!data.tintEnabled}
            value={data.tintColor}
            onChange={e => onPatch({ tintColor: e.target.value })}
            className="w-7 h-6 rounded border border-neutral-700 bg-neutral-900 cursor-pointer disabled:opacity-40"
          />
          <span className="font-mono text-[11px] text-neutral-400 uppercase">
            {data.tintColor}
          </span>
        </div>
      </div>
    </div>
  );
};

const HalftoneFields: React.FC<{
  data: HalftoneData;
  onPatch: (p: Partial<HalftoneData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-3">
      <FilterSegmentedControl
        label={tr('Modo de trama', 'Pattern mode')}
        value={data.mode}
        options={[
          { value: 'circle', label: tr('Puntos', 'Dots') },
          { value: 'line', label: tr('Líneas', 'Lines') },
          { value: 'pen', label: tr('Pluma gráfica', 'Graphic pen') },
          { value: 'cmyk', label: 'CMYK' },
          { value: 'square', label: tr('Cuadrados', 'Squares') },
        ]}
        testIdPrefix="filter-halftone-mode"
        onChange={mode => onPatch({ mode })}
      />

      {data.mode === 'cmyk' && (
        <div className="flex items-start gap-1.5 p-2 rounded bg-sky-950/35 border border-sky-700/40 text-[11px] text-sky-200 leading-snug">
          <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
          <span>
            {tr(
              'Simulación gráfica de trama CMYK en RGB (GCR estilizado), no una separación de preimpresión ICC.',
              'Graphic simulation of CMYK halftone in RGB (stylized GCR), not an ICC prepress separation.'
            )}
          </span>
        </div>
      )}

      <FilterSliderField
        label={tr('Tamaño de celda', 'Cell size')}
        value={data.dotSize}
        min={3}
        max={80}
        unit="px"
        testId="filter-halftone-dotsize"
        onChange={dotSize => onPatch({ dotSize })}
      />
      <FilterSliderField
        label={tr('Frecuencia', 'Frequency')}
        value={data.frequency}
        min={0.25}
        max={4}
        step={0.05}
        precision={2}
        unit="×"
        testId="filter-halftone-frequency"
        onChange={frequency => onPatch({ frequency })}
      />
      <FilterSliderField
        label={tr('Ángulo de trama', 'Screen angle')}
        value={data.angle}
        min={-180}
        max={180}
        unit="°"
        testId="filter-halftone-angle"
        onChange={angle => onPatch({ angle })}
      />
      <FilterSliderField
        label={tr('Contraste', 'Contrast')}
        value={data.contrast}
        min={-50}
        max={100}
        unit="%"
        testId="filter-halftone-contrast"
        onChange={contrast => onPatch({ contrast })}
      />
      <FilterSliderField
        label={tr('Suavidad de borde', 'Edge softness')}
        value={data.shapeSoftness}
        min={0}
        max={100}
        unit="%"
        testId="filter-halftone-softness"
        onChange={shapeSoftness => onPatch({ shapeSoftness })}
      />

      {data.mode === 'cmyk' ? (
        <div className="space-y-2 pt-1 border-t border-neutral-800/80">
          <FilterSliderField
            label={tr('Separación de canales', 'Channel separation')}
            value={data.channelSeparation}
            min={0}
            max={100}
            unit="%"
            testId="filter-halftone-sep"
            onChange={channelSeparation => onPatch({ channelSeparation })}
          />
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            {(
              [
                ['c', tr('Cian (°)', 'Cyan (°)')],
                ['m', tr('Magenta (°)', 'Magenta (°)')],
                ['y', tr('Amarillo (°)', 'Yellow (°)')],
                ['k', tr('Negro (°)', 'Black (°)')],
              ] as const
            ).map(([ch, lbl]) => (
              <div key={ch} className="bg-neutral-950/60 border border-neutral-800 rounded p-1.5 space-y-1">
                <span className="block text-[10px] text-neutral-400">{lbl}</span>
                <NumberStepper
                  size="xs"
                  ariaLabel={`${tr('Ángulo', 'Angle')} ${lbl}`}
                  unit="°"
                  value={data.cmykAngles[ch]}
                  onValueChange={val =>
                    onPatch({
                      cmykAngles: {
                        ...data.cmykAngles,
                        [ch]: val,
                      },
                    })
                  }
                  className="w-full"
                />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-2 pt-1 border-t border-neutral-800/80">
          <label className="flex items-center gap-2 text-[11px] text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              checked={data.preserveSourceColor}
              onChange={e => onPatch({ preserveSourceColor: e.target.checked })}
              className="accent-[var(--camaleon-accent)]"
            />
            <span>{tr('Conservar color original en tinta', 'Preserve source color in ink')}</span>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <div className="flex items-center justify-between bg-neutral-950/60 border border-neutral-800 rounded px-2 py-1">
              <span className="text-[11px] text-neutral-400">{tr('Tinta', 'Ink')}</span>
              <input
                type="color"
                disabled={data.preserveSourceColor}
                value={data.inkColor}
                onChange={e => onPatch({ inkColor: e.target.value })}
                className="w-6 h-5 rounded border border-neutral-700 bg-transparent cursor-pointer disabled:opacity-40"
              />
            </div>
            <div className="flex items-center justify-between bg-neutral-950/60 border border-neutral-800 rounded px-2 py-1">
              <span className="text-[11px] text-neutral-400">{tr('Fondo', 'Background')}</span>
              <input
                type="color"
                value={data.paperColor}
                onChange={e => onPatch({ paperColor: e.target.value })}
                className="w-6 h-5 rounded border border-neutral-700 bg-transparent cursor-pointer"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const MosaicFields: React.FC<{
  data: MosaicData;
  onPatch: (p: Partial<MosaicData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-3">
      <FilterSegmentedControl
        label={tr('Geometría de celda', 'Cell geometry')}
        value={data.mode}
        options={[
          { value: 'square', label: tr('Cuadrados', 'Squares') },
          { value: 'rectangle', label: tr('Rectángulos', 'Rectangles') },
          { value: 'hexagon', label: tr('Hexágonos', 'Hexagons') },
        ]}
        testIdPrefix="filter-mosaic-mode"
        onChange={mode => onPatch({ mode })}
      />

      <FilterSliderField
        label={tr('Tamaño de celda', 'Cell size')}
        value={data.cellSize}
        min={2}
        max={180}
        unit="px"
        testId="filter-mosaic-cellsize"
        onChange={cellSize => onPatch({ cellSize })}
      />

      {data.mode !== 'square' && (
        <FilterSliderField
          label={tr('Proporción H/V', 'Aspect ratio H/V')}
          value={data.aspectRatio}
          min={0.25}
          max={4}
          step={0.05}
          precision={2}
          unit="×"
          testId="filter-mosaic-aspect"
          onChange={aspectRatio => onPatch({ aspectRatio })}
        />
      )}

      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Desfase X', 'Offset X')}
          value={data.offsetX}
          min={-200}
          max={200}
          unit="px"
          testId="filter-mosaic-ox"
          onChange={offsetX => onPatch({ offsetX })}
        />
        <FilterSliderField
          label={tr('Desfase Y', 'Offset Y')}
          value={data.offsetY}
          min={-200}
          max={200}
          unit="px"
          testId="filter-mosaic-oy"
          onChange={offsetY => onPatch({ offsetY })}
        />
      </div>

      <FilterSliderField
        label={tr('Rotación de rejilla', 'Grid rotation')}
        value={data.rotation}
        min={-180}
        max={180}
        unit="°"
        testId="filter-mosaic-rotation"
        onChange={rotation => onPatch({ rotation })}
      />

      <FilterSegmentedControl
        label={tr('Muestreo de color', 'Color sampling')}
        value={data.sampling}
        options={[
          { value: 'average', label: tr('Promedio', 'Average') },
          { value: 'center', label: tr('Centro de celda', 'Cell center') },
        ]}
        testIdPrefix="filter-mosaic-sampling"
        onChange={sampling => onPatch({ sampling })}
      />
    </div>
  );
};

const LiquifySummaryFields: React.FC<{
  data: LiquifyData;
  onPatch: (p: Partial<LiquifyData>) => void;
  onOpenLiquifyWorkspace?: () => void;
}> = ({ data, onPatch, onOpenLiquifyWorkspace }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-3">
      <p className="text-[11px] text-neutral-400 leading-relaxed">
        {tr(
          `Malla de deformación vectorial no destructiva (${data.gridWidth} × ${data.gridHeight} nodos).`,
          `Non-destructive vector warp mesh (${data.gridWidth} × ${data.gridHeight} nodes).`
        )}
      </p>
      {onOpenLiquifyWorkspace && (
        <button
          type="button"
          data-testid="filter-liquify-open-workspace-btn"
          onClick={onOpenLiquifyWorkspace}
          className="w-full py-2 px-3 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-semibold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow"
        >
          <Waves className="w-3.5 h-3.5" />
          <span>{tr('Editar malla en el lienzo', 'Edit mesh on canvas')}</span>
        </button>
      )}
      <FilterSliderField
        label={tr('Intensidad de deformación', 'Warp intensity')}
        value={data.meshIntensity}
        min={0}
        max={100}
        unit="%"
        testId="filter-liquify-intensity"
        onChange={meshIntensity => onPatch({ meshIntensity })}
      />
      <FilterSegmentedControl
        label={tr('Bordes de imagen', 'Image edges')}
        value={data.edgeMode}
        options={[
          { value: 'clamp', label: tr('Repetir borde', 'Clamp edge') },
          { value: 'transparent', label: tr('Transparente', 'Transparent') },
        ]}
        testIdPrefix="filter-liquify-edge"
        onChange={edgeMode => onPatch({ edgeMode })}
      />
    </div>
  );
};
