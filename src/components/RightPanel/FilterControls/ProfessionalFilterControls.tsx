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

const QUALITY_OPTIONS: Array<{ value: FilterQuality; label: string }> = [
  { value: 'fast', label: 'Rápida' },
  { value: 'balanced', label: 'Equilibrada' },
  { value: 'high', label: 'Alta' },
];

const EDGE_OPTIONS: Array<{ value: FilterEdgeMode; label: string }> = [
  { value: 'clamp', label: 'Repetir borde' },
  { value: 'transparent', label: 'Transparente' },
  { value: 'mirror', label: 'Espejo' },
];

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

      {data.type === 'gaussian-blur' && (
        <GaussianBlurFields data={data} onPatch={patch} />
      )}
      {data.type === 'motion-blur' && (
        <MotionBlurFields data={data} onPatch={patch} />
      )}
      {data.type === 'smart-sharpen' && (
        <SmartSharpenFields data={data} onPatch={patch} />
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
}> = ({ data, onPatch }) => (
  <div className="space-y-3">
    <FilterSliderField
      label="Radio"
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
      label="Intensidad"
      value={data.intensity}
      min={0}
      max={100}
      unit="%"
      testId="filter-gaussian-intensity"
      onChange={intensity => onPatch({ intensity })}
    />
    <FilterSegmentedControl
      label="Tratamiento de bordes"
      value={data.edgeMode}
      options={EDGE_OPTIONS}
      testIdPrefix="filter-gaussian-edge"
      onChange={edgeMode => onPatch({ edgeMode })}
    />
    <FilterSegmentedControl
      label="Calidad de procesamiento"
      value={data.quality}
      options={QUALITY_OPTIONS}
      testIdPrefix="filter-gaussian-quality"
      onChange={quality => onPatch({ quality })}
    />
  </div>
);

const MotionBlurFields: React.FC<{
  data: MotionBlurData;
  onPatch: (p: Partial<MotionBlurData>) => void;
}> = ({ data, onPatch }) => (
  <div className="space-y-3">
    <FilterSegmentedControl
      label="Modo de movimiento"
      value={data.mode}
      options={[
        { value: 'linear', label: 'Lineal' },
        { value: 'radial', label: 'Radial' },
        { value: 'zoom', label: 'Zoom' },
      ]}
      testIdPrefix="filter-motion-mode"
      onChange={mode => onPatch({ mode })}
    />

    <FilterSliderField
      label={data.mode === 'linear' ? 'Distancia' : 'Intensidad'}
      value={data.distance}
      min={0}
      max={300}
      unit={data.mode === 'linear' ? 'px' : ''}
      testId="filter-motion-distance"
      onChange={distance => onPatch({ distance })}
    />

    {data.mode === 'linear' && (
      <>
        <FilterSliderField
          label="Ángulo"
          value={data.angle}
          min={-180}
          max={180}
          unit="°"
          testId="filter-motion-angle"
          onChange={angle => onPatch({ angle })}
        />
        <FilterSliderField
          label="Balance direccional"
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
            Centro interactivo en lienzo
          </span>
          <button
            type="button"
            onClick={() => onPatch({ centerX: 0.5, centerY: 0.5 })}
            className="text-[11px] text-neutral-400 hover:text-white underline cursor-pointer"
          >
            Centrar
          </button>
        </div>
        <FilterSliderField
          label="Centro X"
          value={Math.round(data.centerX * 100)}
          min={0}
          max={100}
          unit="%"
          testId="filter-motion-cx"
          onChange={pct => onPatch({ centerX: pct / 100 })}
        />
        <FilterSliderField
          label="Centro Y"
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
      label="Muestras"
      value={data.samples}
      min={8}
      max={64}
      testId="filter-motion-samples"
      onChange={samples => onPatch({ samples })}
    />

    <FilterSegmentedControl
      label="Calidad"
      value={data.quality}
      options={QUALITY_OPTIONS}
      testIdPrefix="filter-motion-quality"
      onChange={quality => onPatch({ quality })}
    />
  </div>
);

const SmartSharpenFields: React.FC<{
  data: SmartSharpenData;
  onPatch: (p: Partial<SmartSharpenData>) => void;
}> = ({ data, onPatch }) => (
  <div className="space-y-3">
    <FilterSliderField
      label="Cantidad"
      value={data.amount}
      min={0}
      max={300}
      unit="%"
      testId="filter-sharpen-amount"
      onChange={amount => onPatch({ amount })}
    />
    <FilterSliderField
      label="Radio"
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
      label="Umbral de detalle"
      value={data.threshold}
      min={0}
      max={64}
      testId="filter-sharpen-threshold"
      onChange={threshold => onPatch({ threshold })}
    />
    <FilterSliderField
      label="Protección de bordes"
      value={data.edgeProtection}
      min={0}
      max={100}
      unit="%"
      testId="filter-sharpen-edge"
      onChange={edgeProtection => onPatch({ edgeProtection })}
    />
    <FilterSliderField
      label="Reducción de halos"
      value={data.haloReduction}
      min={0}
      max={100}
      unit="%"
      testId="filter-sharpen-halo"
      onChange={haloReduction => onPatch({ haloReduction })}
    />
    <FilterSliderField
      label="Protección contra ruido"
      value={data.noiseGuard}
      min={0}
      max={100}
      unit="%"
      testId="filter-sharpen-noise"
      onChange={noiseGuard => onPatch({ noiseGuard })}
    />
  </div>
);

const ReduceNoiseFields: React.FC<{
  data: ReduceNoiseData;
  onPatch: (p: Partial<ReduceNoiseData>) => void;
}> = ({ data, onPatch }) => (
  <div className="space-y-3">
    <FilterSliderField
      label="Ruido de luminancia"
      value={data.luminanceStrength}
      min={0}
      max={100}
      unit="%"
      testId="filter-noise-luma"
      onChange={luminanceStrength => onPatch({ luminanceStrength })}
    />
    <FilterSliderField
      label="Ruido cromático (color)"
      value={data.chromaStrength}
      min={0}
      max={100}
      unit="%"
      testId="filter-noise-chroma"
      onChange={chromaStrength => onPatch({ chromaStrength })}
    />
    <FilterSliderField
      label="Preservación de detalles"
      value={data.detailPreservation}
      min={0}
      max={100}
      unit="%"
      testId="filter-noise-detail"
      onChange={detailPreservation => onPatch({ detailPreservation })}
    />
    <FilterSliderField
      label="Preservación de bordes"
      value={data.edgePreservation}
      min={0}
      max={100}
      unit="%"
      testId="filter-noise-edge"
      onChange={edgePreservation => onPatch({ edgePreservation })}
    />
    <FilterSegmentedControl
      label="Calidad"
      value={data.quality}
      options={QUALITY_OPTIONS}
      testIdPrefix="filter-noise-quality"
      onChange={quality => onPatch({ quality })}
    />
  </div>
);

const BloomFields: React.FC<{
  data: BloomData;
  onPatch: (p: Partial<BloomData>) => void;
}> = ({ data, onPatch }) => (
  <div className="space-y-3">
    <FilterSliderField
      label="Umbral de luminosidad"
      value={data.threshold}
      min={0}
      max={100}
      unit="%"
      testId="filter-bloom-threshold"
      onChange={threshold => onPatch({ threshold })}
    />
    <FilterSliderField
      label="Intensidad"
      value={data.intensity}
      min={0}
      max={250}
      unit="%"
      testId="filter-bloom-intensity"
      onChange={intensity => onPatch({ intensity })}
    />
    <FilterSliderField
      label="Radio"
      value={data.radius}
      min={1}
      max={160}
      unit="px"
      testId="filter-bloom-radius"
      onChange={radius => onPatch({ radius })}
    />
    <FilterSliderField
      label="Suavidad de umbral"
      value={data.softness}
      min={0}
      max={100}
      unit="%"
      testId="filter-bloom-softness"
      onChange={softness => onPatch({ softness })}
    />
    <FilterSliderField
      label="Saturación del resplandor"
      value={data.saturation}
      min={0}
      max={200}
      unit="%"
      testId="filter-bloom-saturation"
      onChange={saturation => onPatch({ saturation })}
    />
    <FilterSliderField
      label="Mezcla"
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
        <span>Teñir resplandor</span>
      </label>
      <div className="flex items-center gap-1.5">
        <input
          type="color"
          aria-label="Color del resplandor"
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

const HalftoneFields: React.FC<{
  data: HalftoneData;
  onPatch: (p: Partial<HalftoneData>) => void;
}> = ({ data, onPatch }) => (
  <div className="space-y-3">
    <FilterSegmentedControl
      label="Modo de trama"
      value={data.mode}
      options={[
        { value: 'circle', label: 'Puntos' },
        { value: 'line', label: 'Líneas' },
        { value: 'cmyk', label: 'CMYK' },
        { value: 'square', label: 'Cuadrados' },
      ]}
      testIdPrefix="filter-halftone-mode"
      onChange={mode => onPatch({ mode })}
    />

    {data.mode === 'cmyk' && (
      <div className="flex items-start gap-1.5 p-2 rounded bg-sky-950/35 border border-sky-700/40 text-[11px] text-sky-200 leading-snug">
        <Info className="w-3.5 h-3.5 text-sky-400 shrink-0 mt-0.5" />
        <span>
          Simulación gráfica de trama CMYK en RGB (GCR estilizado), no una separación de preimpresión ICC.
        </span>
      </div>
    )}

    <FilterSliderField
      label="Tamaño de celda"
      value={data.dotSize}
      min={3}
      max={80}
      unit="px"
      testId="filter-halftone-dotsize"
      onChange={dotSize => onPatch({ dotSize })}
    />
    <FilterSliderField
      label="Frecuencia"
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
      label="Ángulo de trama"
      value={data.angle}
      min={-180}
      max={180}
      unit="°"
      testId="filter-halftone-angle"
      onChange={angle => onPatch({ angle })}
    />
    <FilterSliderField
      label="Contraste"
      value={data.contrast}
      min={-50}
      max={100}
      unit="%"
      testId="filter-halftone-contrast"
      onChange={contrast => onPatch({ contrast })}
    />
    <FilterSliderField
      label="Suavidad de borde"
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
          label="Separación de canales"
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
              ['c', 'Cian (°)'],
              ['m', 'Magenta (°)'],
              ['y', 'Amarillo (°)'],
              ['k', 'Negro (°)'],
            ] as const
          ).map(([ch, lbl]) => (
            <div key={ch} className="bg-neutral-950/60 border border-neutral-800 rounded p-1.5 space-y-1">
              <span className="block text-[10px] text-neutral-400">{lbl}</span>
              <NumberStepper
                size="xs"
                ariaLabel={`Ángulo ${lbl}`}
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
          <span>Conservar color original en tinta</span>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <div className="flex items-center justify-between bg-neutral-950/60 border border-neutral-800 rounded px-2 py-1">
            <span className="text-[11px] text-neutral-400">Tinta</span>
            <input
              type="color"
              disabled={data.preserveSourceColor}
              value={data.inkColor}
              onChange={e => onPatch({ inkColor: e.target.value })}
              className="w-6 h-5 rounded border border-neutral-700 bg-transparent cursor-pointer disabled:opacity-40"
            />
          </div>
          <div className="flex items-center justify-between bg-neutral-950/60 border border-neutral-800 rounded px-2 py-1">
            <span className="text-[11px] text-neutral-400">Fondo</span>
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

const MosaicFields: React.FC<{
  data: MosaicData;
  onPatch: (p: Partial<MosaicData>) => void;
}> = ({ data, onPatch }) => (
  <div className="space-y-3">
    <FilterSegmentedControl
      label="Geometría de celda"
      value={data.mode}
      options={[
        { value: 'square', label: 'Cuadrados' },
        { value: 'rectangle', label: 'Rectángulos' },
        { value: 'hexagon', label: 'Hexágonos' },
      ]}
      testIdPrefix="filter-mosaic-mode"
      onChange={mode => onPatch({ mode })}
    />

    <FilterSliderField
      label="Tamaño de celda"
      value={data.cellSize}
      min={2}
      max={180}
      unit="px"
      testId="filter-mosaic-cellsize"
      onChange={cellSize => onPatch({ cellSize })}
    />

    {data.mode !== 'square' && (
      <FilterSliderField
        label="Proporción H/V"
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
        label="Desfase X"
        value={data.offsetX}
        min={-200}
        max={200}
        unit="px"
        testId="filter-mosaic-ox"
        onChange={offsetX => onPatch({ offsetX })}
      />
      <FilterSliderField
        label="Desfase Y"
        value={data.offsetY}
        min={-200}
        max={200}
        unit="px"
        testId="filter-mosaic-oy"
        onChange={offsetY => onPatch({ offsetY })}
      />
    </div>

    <FilterSliderField
      label="Rotación de rejilla"
      value={data.rotation}
      min={-180}
      max={180}
      unit="°"
      testId="filter-mosaic-rotation"
      onChange={rotation => onPatch({ rotation })}
    />

    <FilterSegmentedControl
      label="Muestreo de color"
      value={data.sampling}
      options={[
        { value: 'average', label: 'Promedio' },
        { value: 'center', label: 'Centro de celda' },
      ]}
      testIdPrefix="filter-mosaic-sampling"
      onChange={sampling => onPatch({ sampling })}
    />
  </div>
);

const LiquifySummaryFields: React.FC<{
  data: LiquifyData;
  onPatch: (p: Partial<LiquifyData>) => void;
  onOpenLiquifyWorkspace?: () => void;
}> = ({ data, onPatch, onOpenLiquifyWorkspace }) => (
  <div className="space-y-3">
    <p className="text-[11px] text-neutral-400 leading-relaxed">
      Malla de deformación vectorial no destructiva ({data.gridWidth} × {data.gridHeight} nodos).
    </p>
    {onOpenLiquifyWorkspace && (
      <button
        type="button"
        data-testid="filter-liquify-open-workspace-btn"
        onClick={onOpenLiquifyWorkspace}
        className="w-full py-2 px-3 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-semibold text-xs flex items-center justify-center gap-2 transition cursor-pointer shadow"
      >
        <Waves className="w-3.5 h-3.5" />
        <span>Editar malla en el lienzo</span>
      </button>
    )}
    <FilterSliderField
      label="Intensidad de deformación"
      value={data.meshIntensity}
      min={0}
      max={100}
      unit="%"
      testId="filter-liquify-intensity"
      onChange={meshIntensity => onPatch({ meshIntensity })}
    />
    <FilterSegmentedControl
      label="Bordes de imagen"
      value={data.edgeMode}
      options={[
        { value: 'clamp', label: 'Repetir borde' },
        { value: 'transparent', label: 'Transparente' },
      ]}
      testIdPrefix="filter-liquify-edge"
      onChange={edgeMode => onPatch({ edgeMode })}
    />
  </div>
);
