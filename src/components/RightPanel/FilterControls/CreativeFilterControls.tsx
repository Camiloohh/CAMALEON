import { GlassFields } from './GlassFields';
import React, { useMemo } from 'react';
import { Crosshair, Dices, Info, Sparkles } from 'lucide-react';
import type { Layer } from '../../../types/editor';
import {
  AddNoiseData,
  BokehApertureShape,
  BokehBlurData,
  ChromaticAberrationData,
  DuotoneTritoneData,
  FilterQuality,
  GlassmorphismData,
  LensFlareData,
  NeonGlowData,
  PrismDispersionData,
  ProfessionalFilterData,
  RgbGlitchData,
  TiltShiftData,
  VignetteData,
} from '../../../filters/types';
import { normalizeFilterData } from '../../../filters/registry';
import { FilterSegmentedControl, FilterSliderField } from './FilterParameterPanel';
import { StyledSelect } from '../../Common/StyledSelect';
import { useI18n } from '../../../i18n/useI18n';

interface CreativeFilterControlsProps {
  data: ProfessionalFilterData;
  onChange: (next: ProfessionalFilterData) => void;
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

const ColorPickerField: React.FC<{
  label: string;
  value: string;
  testId?: string;
  onChange: (hex: string) => void;
}> = ({ label, value, testId, onChange }) => (
  <div className="flex items-center justify-between bg-neutral-950/60 border border-neutral-800 rounded px-2 py-1.5 gap-2">
    <span className="text-[11px] text-neutral-300 truncate">{label}</span>
    <div className="flex items-center gap-1.5 shrink-0">
      <input
        type="color"
        aria-label={label}
        data-testid={testId}
        value={value}
        onChange={e => onChange(e.target.value)}
        className="w-6 h-5 rounded border border-neutral-700 bg-transparent cursor-pointer"
      />
      <span className="font-mono text-[11px] text-neutral-400 uppercase">{value}</span>
    </div>
  </div>
);

export const CreativeFilterControls: React.FC<CreativeFilterControlsProps> = ({
  data,
  onChange,
  availableLayers,
  activeLayerId,
  onLocateBrightestFlare,
}) => {
  const patch = <T extends ProfessionalFilterData>(partial: Partial<T>) => {
    onChange(normalizeFilterData({ ...data, ...partial }, data.type) ?? data);
  };

  switch (data.type) {
    case 'chromatic-aberration':
      return <ChromaticAberrationFields data={data} onPatch={patch} />;
    case 'add-noise':
      return <AddNoiseFields data={data} onPatch={patch} />;
    case 'lens-flare':
      return (
        <LensFlareFields
          data={data}
          onPatch={patch}
          onLocateBrightestFlare={onLocateBrightestFlare}
        />
      );
    case 'neon-glow':
      return <NeonGlowFields data={data} onPatch={patch} />;
    case 'vignette':
      return <VignetteFields data={data} onPatch={patch} />;
    case 'duotone-tritone':
      return <DuotoneTritoneFields data={data} onPatch={patch} />;
    case 'glass':
      return <GlassFields data={data} onPatch={patch} />;
    case 'rgb-glitch':
      return <RgbGlitchFields data={data} onPatch={patch} />;
    case 'tilt-shift':
      return <TiltShiftFields data={data} onPatch={patch} />;
    case 'prism-dispersion':
      return <PrismDispersionFields data={data} onPatch={patch} />;
    case 'bokeh-blur':
      return (
        <BokehBlurFields
          data={data}
          onPatch={patch}
          availableLayers={availableLayers}
          activeLayerId={activeLayerId}
        />
      );
    case 'glassmorphism':
      return <GlassmorphismFields data={data} onPatch={patch} />;
    default:
      return null;
  }
};

// 1. Chromatic Aberration
const ChromaticAberrationFields: React.FC<{
  data: ChromaticAberrationData;
  onPatch: (p: Partial<ChromaticAberrationData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-3">
      <FilterSegmentedControl
        label={tr('Modo de aberración', 'Aberration mode')}
        value={data.mode}
        options={[
          { value: 'optical', label: tr('Óptico', 'Optical') },
          { value: 'linear', label: tr('Lineal', 'Linear') },
          { value: 'radial', label: tr('Radial', 'Radial') },
          { value: 'glitch', label: 'Glitch' },
        ]}
        testIdPrefix="filter-ca-mode"
        onChange={mode => onPatch({ mode })}
      />
      <FilterSliderField
        label={tr('Intensidad global', 'Global intensity')}
        value={data.intensity}
        min={0}
        max={200}
        unit="%"
        testId="filter-ca-intensity"
        onChange={intensity => onPatch({ intensity })}
      />
      <div className="grid grid-cols-3 gap-2">
        <FilterSliderField
          label={tr('Canal R', 'R Channel')}
          value={data.shiftR}
          min={-50}
          max={50}
          step={0.5}
          precision={1}
          unit="px"
          testId="filter-ca-shift-r"
          onChange={shiftR => onPatch({ shiftR })}
        />
        <FilterSliderField
          label={tr('Canal G', 'G Channel')}
          value={data.shiftG}
          min={-50}
          max={50}
          step={0.5}
          precision={1}
          unit="px"
          testId="filter-ca-shift-g"
          onChange={shiftG => onPatch({ shiftG })}
        />
        <FilterSliderField
          label={tr('Canal B', 'B Channel')}
          value={data.shiftB}
          min={-50}
          max={50}
          step={0.5}
          precision={1}
          unit="px"
          testId="filter-ca-shift-b"
          onChange={shiftB => onPatch({ shiftB })}
        />
      </div>
      {(data.mode === 'linear' || data.mode === 'glitch') && (
        <FilterSliderField
          label={tr('Ángulo direccional', 'Directional angle')}
          value={data.angle}
          min={-180}
          max={180}
          unit="°"
          testId="filter-ca-angle"
          onChange={angle => onPatch({ angle })}
        />
      )}
      {(data.mode === 'optical' || data.mode === 'radial') && (
        <div className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 text-rose-300 font-medium">
              <Crosshair className="w-3.5 h-3.5" />
              {tr('Centro óptico en lienzo', 'Optical center on canvas')}
            </span>
            <button
              type="button"
              onClick={() => onPatch({ centerX: 0.5, centerY: 0.5 })}
              className="text-[11px] text-neutral-400 hover:text-white underline cursor-pointer"
            >
              {tr('Centrar', 'Center')}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <FilterSliderField
              label={tr('Centro X', 'Center X')}
              value={Math.round(data.centerX * 100)}
              min={0}
              max={100}
              unit="%"
              testId="filter-ca-cx"
              onChange={pct => onPatch({ centerX: pct / 100 })}
            />
            <FilterSliderField
              label={tr('Centro Y', 'Center Y')}
              value={Math.round(data.centerY * 100)}
              min={0}
              max={100}
              unit="%"
              testId="filter-ca-cy"
              onChange={pct => onPatch({ centerY: pct / 100 })}
            />
          </div>
          <FilterSliderField
            label={tr('Zona limpia central (radio)', 'Clean center zone (radius)')}
            value={data.radius}
            min={0}
            max={100}
            unit="%"
            testId="filter-ca-radius"
            onChange={radius => onPatch({ radius })}
          />
        </div>
      )}
      <FilterSliderField
        label={tr('Suavidad de transición', 'Transition softness')}
        value={data.softness}
        min={0}
        max={100}
        unit="%"
        testId="filter-ca-softness"
        onChange={softness => onPatch({ softness })}
      />
      <FilterSliderField
        label={tr('Distorsión óptica de bordes', 'Optical edge distortion')}
        value={data.edgeDistortion}
        min={0}
        max={100}
        unit="%"
        testId="filter-ca-edge-distortion"
        onChange={edgeDistortion => onPatch({ edgeDistortion })}
      />
      <FilterSliderField
        label={tr('Mezcla con original', 'Mix with original')}
        value={data.mix}
        min={0}
        max={100}
        unit="%"
        testId="filter-ca-mix"
        onChange={mix => onPatch({ mix })}
      />
    </div>
  );
};

// 2. Add Noise / Photographic Grain
const AddNoiseFields: React.FC<{
  data: AddNoiseData;
  onPatch: (p: Partial<AddNoiseData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-3">
      {data.stylizedPresetLabel && (
        <div
          data-testid="filter-noise-stylized-badge"
          className="flex items-start gap-1.5 p-2 rounded bg-amber-950/35 border border-amber-700/40 text-[11px] text-amber-200 leading-snug"
        >
          <Info className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
          <span>{data.stylizedPresetLabel}</span>
        </div>
      )}
      <div className="space-y-1">
        <label className="block text-[11px] text-neutral-300 font-medium">{tr('Tipo de grano / ruido', 'Grain / noise type')}</label>
        <StyledSelect<AddNoiseData['mode']>
          ariaLabel={tr('Tipo de grano / ruido', 'Grain / noise type')}
          testId="filter-noise-mode-select"
          size="sm"
          value={data.mode}
          onChange={mode => onPatch({ mode, stylizedPresetLabel: undefined })}
          className="w-full"
          options={[
            { value: 'film-grain', label: tr('Grano fílmico orgánico', 'Organic film grain') },
            { value: 'gaussian', label: tr('Gaussiano', 'Gaussian') },
            { value: 'uniform', label: tr('Uniforme', 'Uniform') },
            { value: 'luminance', label: tr('Monocromático (Luminancia)', 'Monochromatic (Luminance)') },
            { value: 'chroma', label: tr('Cromático (Color)', 'Chromatic (Color)') },
            { value: 'digital-iso', label: tr('Ruido digital ISO', 'Digital ISO noise') },
            { value: 'sensor-noise', label: tr('Ruido de sensor', 'Sensor noise') },
            { value: 'scanned-film', label: tr('Película escaneada', 'Scanned film') },
          ]}
        />
      </div>

      <FilterSliderField
        label={tr('Cantidad', 'Amount')}
        value={data.amount}
        min={0}
        max={100}
        unit="%"
        testId="filter-addnoise-amount"
        onChange={amount => onPatch({ amount })}
      />
      <FilterSliderField
        label={tr('Tamaño del grano', 'Grain size')}
        value={data.grainSize}
        min={0.5}
        max={8.0}
        step={0.05}
        precision={2}
        unit="px"
        testId="filter-addnoise-size"
        onChange={grainSize => onPatch({ grainSize })}
      />
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Densidad', 'Density')}
          value={data.density}
          min={10}
          max={100}
          unit="%"
          testId="filter-addnoise-density"
          onChange={density => onPatch({ density })}
        />
        <FilterSliderField
          label={tr('Rugosidad', 'Roughness')}
          value={data.roughness}
          min={0}
          max={100}
          unit="%"
          testId="filter-addnoise-roughness"
          onChange={roughness => onPatch({ roughness })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Suavidad', 'Softness')}
          value={data.softness}
          min={0}
          max={100}
          unit="%"
          testId="filter-addnoise-softness"
          onChange={softness => onPatch({ softness })}
        />
        <FilterSliderField
          label={tr('Ruido de color (Croma)', 'Color noise (Chroma)')}
          value={data.chromaStrength}
          min={0}
          max={100}
          unit="%"
          testId="filter-addnoise-chroma"
          onChange={chromaStrength => onPatch({ chromaStrength })}
        />
      </div>

      <div className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          {tr('Respuesta por rango tonal', 'Tonal range response')}
        </div>
        <FilterSliderField
          label={tr('Sombras', 'Shadows')}
          value={data.shadowWeight}
          min={0}
          max={200}
          unit="%"
          testId="filter-addnoise-shadows"
          onChange={shadowWeight => onPatch({ shadowWeight })}
        />
        <FilterSliderField
          label={tr('Medios tonos', 'Midtones')}
          value={data.midtoneWeight}
          min={0}
          max={200}
          unit="%"
          testId="filter-addnoise-midtones"
          onChange={midtoneWeight => onPatch({ midtoneWeight })}
        />
        <FilterSliderField
          label={tr('Altas luces', 'Highlights')}
          value={data.highlightWeight}
          min={0}
          max={200}
          unit="%"
          testId="filter-addnoise-highlights"
          onChange={highlightWeight => onPatch({ highlightWeight })}
        />
      </div>

      <FilterSegmentedControl
        label={tr('Modo de mezcla del grano', 'Grain blend mode')}
        value={data.blendMode}
        options={[
          { value: 'overlay', label: 'Overlay' },
          { value: 'soft-light', label: tr('Luz suave', 'Soft Light') },
          { value: 'screen', label: tr('Trama', 'Screen') },
          { value: 'normal', label: 'Normal' },
        ]}
        testIdPrefix="filter-addnoise-blend"
        onChange={blendMode => onPatch({ blendMode })}
      />

      <div className="flex items-end gap-2">
        <div className="flex-1">
          <FilterSliderField
            label={tr('Opacidad', 'Opacity')}
            value={data.opacity}
            min={0}
            max={100}
            unit="%"
            testId="filter-addnoise-opacity"
            onChange={opacity => onPatch({ opacity })}
          />
        </div>
        <button
          type="button"
          data-testid="filter-addnoise-seed-btn"
          onClick={() => onPatch({ seed: Math.floor(1 + Math.random() * 999990) })}
          className="px-2.5 py-1.5 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-[11px] text-neutral-200 flex items-center gap-1 cursor-pointer shrink-0"
          title={tr(`Semilla actual: ${data.seed}`, `Current seed: ${data.seed}`)}
        >
          <Dices className="w-3.5 h-3.5 text-amber-300" />
          <span>{tr('Nueva semilla', 'New seed')}</span>
        </button>
      </div>
    </div>
  );
};

// 3. Lens Flare
const LensFlareFields: React.FC<{
  data: LensFlareData;
  onPatch: (p: Partial<LensFlareData>) => void;
  onLocateBrightestFlare?: () => { centerX: number; centerY: number } | null;
}> = ({ data, onPatch, onLocateBrightestFlare }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-3">
      <div className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="flex items-center gap-1.5 text-yellow-300 font-medium">
            <Crosshair className="w-3.5 h-3.5" />
            {tr('Foco y eje óptico en lienzo', 'Optical focus & axis on canvas')}
          </span>
          {onLocateBrightestFlare && (
            <button
              type="button"
              data-testid="filter-flare-locate-brightest-btn"
              onClick={() => {
                const pt = onLocateBrightestFlare();
                if (pt) {
                  onPatch({ centerX: pt.centerX, centerY: pt.centerY, trackBrightest: true });
                }
              }}
              className="px-2 py-0.5 rounded bg-yellow-500/15 hover:bg-yellow-500/25 border border-yellow-500/40 text-yellow-200 text-[11px] font-medium flex items-center gap-1 cursor-pointer"
            >
              <Sparkles className="w-3 h-3" />
              <span>{tr('Ubicar en brillo máximo', 'Locate brightest point')}</span>
            </button>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <FilterSliderField
            label={tr('Origen X', 'Origin X')}
            value={Math.round(data.centerX * 100)}
            min={-25}
            max={125}
            unit="%"
            testId="filter-flare-cx"
            onChange={pct => onPatch({ centerX: pct / 100 })}
          />
          <FilterSliderField
            label={tr('Origen Y', 'Origin Y')}
            value={Math.round(data.centerY * 100)}
            min={-25}
            max={125}
            unit="%"
            testId="filter-flare-cy"
            onChange={pct => onPatch({ centerY: pct / 100 })}
          />
          <FilterSliderField
            label={tr('Objetivo X', 'Target X')}
            value={Math.round(data.targetX * 100)}
            min={-25}
            max={125}
            unit="%"
            testId="filter-flare-tx"
            onChange={pct => onPatch({ targetX: pct / 100 })}
          />
          <FilterSliderField
            label={tr('Objetivo Y', 'Target Y')}
            value={Math.round(data.targetY * 100)}
            min={-25}
            max={125}
            unit="%"
            testId="filter-flare-ty"
            onChange={pct => onPatch({ targetY: pct / 100 })}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Intensidad', 'Intensity')}
          value={data.intensity}
          min={0}
          max={250}
          unit="%"
          testId="filter-flare-intensity"
          onChange={intensity => onPatch({ intensity })}
        />
        <FilterSliderField
          label={tr('Escala', 'Scale')}
          value={data.scale}
          min={0.2}
          max={3.0}
          step={0.05}
          precision={2}
          unit="×"
          testId="filter-flare-scale"
          onChange={scale => onPatch({ scale })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Exposición núcleo', 'Core exposure')}
          value={data.exposure}
          min={0.2}
          max={3.0}
          step={0.05}
          precision={2}
          testId="filter-flare-exposure"
          onChange={exposure => onPatch({ exposure })}
        />
        <FilterSliderField
          label={tr('Temperatura', 'Temperature')}
          value={data.temperature}
          min={-100}
          max={100}
          testId="filter-flare-temp"
          onChange={temperature => onPatch({ temperature })}
        />
      </div>
      <ColorPickerField
        label={tr('Color principal del destello', 'Main flare color')}
        value={data.mainColor}
        testId="filter-flare-color"
        onChange={mainColor => onPatch({ mainColor })}
      />

      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Trazo anamórfico', 'Anamorphic streak')}
          value={data.anamorphicStrength}
          min={0}
          max={200}
          unit="%"
          testId="filter-flare-anamorphic"
          onChange={anamorphicStrength => onPatch({ anamorphicStrength })}
        />
        <FilterSliderField
          label={tr('Ancho anamórfico', 'Anamorphic width')}
          value={data.anamorphicWidth}
          min={10}
          max={100}
          unit="%"
          testId="filter-flare-anamorphic-w"
          onChange={anamorphicWidth => onPatch({ anamorphicWidth })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Puntas Starburst', 'Starburst rays')}
          value={data.starburstRays}
          min={0}
          max={16}
          testId="filter-flare-rays"
          onChange={starburstRays => onPatch({ starburstRays })}
        />
        <FilterSliderField
          label={tr('Fuerza Starburst', 'Starburst strength')}
          value={data.starburstStrength}
          min={0}
          max={200}
          unit="%"
          testId="filter-flare-ray-strength"
          onChange={starburstStrength => onPatch({ starburstStrength })}
        />
      </div>
      <FilterSliderField
        label={tr('Ángulo de rotación', 'Rotation angle')}
        value={data.angle}
        min={-180}
        max={180}
        unit="°"
        testId="filter-flare-angle"
        onChange={angle => onPatch({ angle })}
      />

      <div className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          {tr('Fantasmas ópticos e iris', 'Optical ghosts & iris')}
        </div>
        <div className="grid grid-cols-3 gap-2">
          <FilterSliderField
            label={tr('Anillos', 'Rings')}
            value={data.irisCount}
            min={0}
            max={12}
            testId="filter-flare-iris-count"
            onChange={irisCount => onPatch({ irisCount })}
          />
          <FilterSliderField
            label={tr('Espaciado', 'Spacing')}
            value={data.irisSpacing}
            min={0.1}
            max={2.0}
            step={0.05}
            precision={2}
            testId="filter-flare-iris-spacing"
            onChange={irisSpacing => onPatch({ irisSpacing })}
          />
          <FilterSliderField
            label={tr('Tamaño', 'Size')}
            value={data.irisSize}
            min={0.2}
            max={2.5}
            step={0.05}
            precision={2}
            testId="filter-flare-iris-size"
            onChange={irisSize => onPatch({ irisSize })}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <FilterSliderField
            label={tr('Dispersión RGB', 'RGB dispersion')}
            value={data.dispersion}
            min={0}
            max={100}
            unit="%"
            testId="filter-flare-dispersion"
            onChange={dispersion => onPatch({ dispersion })}
          />
          <FilterSliderField
            label={tr('Suavidad', 'Softness')}
            value={data.softness}
            min={0}
            max={100}
            unit="%"
            testId="filter-flare-softness"
            onChange={softness => onPatch({ softness })}
          />
        </div>
      </div>

      <FilterSegmentedControl
        label={tr('Fusión óptica', 'Optical blend')}
        value={data.blendMode}
        options={[
          { value: 'screen', label: tr('Trama (Screen)', 'Screen') },
          { value: 'color-dodge', label: tr('Sobreexponer', 'Color Dodge') },
          { value: 'lighten', label: tr('Aclarar', 'Lighten') },
          { value: 'normal', label: 'Normal' },
        ]}
        testIdPrefix="filter-flare-blend"
        onChange={blendMode => onPatch({ blendMode })}
      />
      <FilterSliderField
        label={tr('Opacidad del destello', 'Flare opacity')}
        value={data.opacity}
        min={0}
        max={100}
        unit="%"
        testId="filter-flare-opacity"
        onChange={opacity => onPatch({ opacity })}
      />
    </div>
  );
};

// 4. Glow / Neon
const NeonGlowFields: React.FC<{
  data: NeonGlowData;
  onPatch: (p: Partial<NeonGlowData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-3">
      <FilterSegmentedControl
        label={tr('Origen del neón', 'Neon source')}
        value={data.sourceMode}
        options={[
          { value: 'silhouette', label: tr('Silueta', 'Silhouette') },
          { value: 'luminance', label: tr('Luminancia', 'Luminance') },
          { value: 'both', label: tr('Ambos', 'Both') },
        ]}
        testIdPrefix="filter-neon-source"
        onChange={sourceMode => onPatch({ sourceMode })}
      />
      {data.sourceMode !== 'silhouette' && (
        <FilterSliderField
          label={tr('Umbral de luminancia', 'Luminance threshold')}
          value={data.threshold}
          min={0}
          max={100}
          unit="%"
          testId="filter-neon-threshold"
          onChange={threshold => onPatch({ threshold })}
        />
      )}
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Radio exterior', 'Outer radius')}
          value={data.outerRadius}
          min={0}
          max={120}
          unit="px"
          testId="filter-neon-outer"
          onChange={outerRadius => onPatch({ outerRadius })}
        />
        <FilterSliderField
          label={tr('Radio interior', 'Inner radius')}
          value={data.innerRadius}
          min={0}
          max={60}
          unit="px"
          testId="filter-neon-inner"
          onChange={innerRadius => onPatch({ innerRadius })}
        />
      </div>
      <FilterSliderField
        label={tr('Intensidad luminosa', 'Glow intensity')}
        value={data.intensity}
        min={0}
        max={250}
        unit="%"
        testId="filter-neon-intensity"
        onChange={intensity => onPatch({ intensity })}
      />
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Expansión (Spread)', 'Spread')}
          value={data.spread}
          min={0}
          max={100}
          unit="%"
          testId="filter-neon-spread"
          onChange={spread => onPatch({ spread })}
        />
        <FilterSliderField
          label={tr('Suavidad', 'Softness')}
          value={data.softness}
          min={0}
          max={100}
          unit="%"
          testId="filter-neon-softness"
          onChange={softness => onPatch({ softness })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <ColorPickerField
          label={tr('Color neón', 'Neon color')}
          value={data.color}
          testId="filter-neon-color"
          onChange={color => onPatch({ color })}
        />
        <ColorPickerField
          label={tr('Núcleo plasma', 'Plasma core')}
          value={data.secondaryColor}
          testId="filter-neon-secondary"
          onChange={secondaryColor => onPatch({ secondaryColor })}
        />
      </div>
      <FilterSegmentedControl
        label={tr('Fusión', 'Blend')}
        value={data.blendMode}
        options={[
          { value: 'screen', label: tr('Trama', 'Screen') },
          { value: 'color-dodge', label: 'Dodge' },
          { value: 'lighten', label: tr('Aclarar', 'Lighten') },
          { value: 'normal', label: 'Normal' },
        ]}
        testIdPrefix="filter-neon-blend"
        onChange={blendMode => onPatch({ blendMode })}
      />
      <FilterSliderField
        label={tr('Opacidad', 'Opacity')}
        value={data.opacity}
        min={0}
        max={100}
        unit="%"
        testId="filter-neon-opacity"
        onChange={opacity => onPatch({ opacity })}
      />
      <label className="flex items-center gap-2 text-[11px] text-neutral-300 cursor-pointer pt-0.5">
        <input
          type="checkbox"
          data-testid="filter-neon-knockout"
          checked={data.knockoutCore}
          onChange={e => onPatch({ knockoutCore: e.target.checked })}
          className="accent-[var(--camaleon-accent)]"
        />
        <span>{tr('Solo contorno luminoso (ocultar relleno original)', 'Outline glow only (hide original fill)')}</span>
      </label>
    </div>
  );
};

// 5. Vignette
const VignetteFields: React.FC<{
  data: VignetteData;
  onPatch: (p: Partial<VignetteData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-3">
      <FilterSegmentedControl
        label={tr('Modo de viñeta', 'Vignette mode')}
        value={data.mode}
        options={[
          { value: 'darken', label: tr('Oscurecer', 'Darken') },
          { value: 'lighten', label: tr('Iluminar', 'Lighten') },
          { value: 'tint', label: tr('Teñir', 'Tint') },
        ]}
        testIdPrefix="filter-vignette-mode"
        onChange={mode => onPatch({ mode })}
      />
      <FilterSliderField
        label={tr('Intensidad', 'Intensity')}
        value={data.intensity}
        min={0}
        max={100}
        unit="%"
        testId="filter-vignette-intensity"
        onChange={intensity => onPatch({ intensity })}
      />
      <FilterSliderField
        label={tr('Radio libre', 'Clear radius')}
        value={data.radius}
        min={10}
        max={120}
        unit="%"
        testId="filter-vignette-radius"
        onChange={radius => onPatch({ radius })}
      />
      <FilterSliderField
        label={tr('Redondez (Rectángulo ↔ Círculo)', 'Roundness (Rect ↔ Circle)')}
        value={data.roundness}
        min={-100}
        max={100}
        testId="filter-vignette-roundness"
        onChange={roundness => onPatch({ roundness })}
      />
      <FilterSliderField
        label={tr('Suavidad (Feather)', 'Feather')}
        value={data.softness}
        min={5}
        max={100}
        unit="%"
        testId="filter-vignette-softness"
        onChange={softness => onPatch({ softness })}
      />
      <div className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1.5 text-neutral-300 font-medium">
            <Crosshair className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
            {tr('Centro editable en lienzo', 'Editable center on canvas')}
          </span>
          <button
            type="button"
            onClick={() => onPatch({ centerX: 0.5, centerY: 0.5 })}
            className="text-[11px] text-neutral-400 hover:text-white underline cursor-pointer"
          >
            {tr('Centrar', 'Center')}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <FilterSliderField
            label={tr('Centro X', 'Center X')}
            value={Math.round(data.centerX * 100)}
            min={0}
            max={100}
            unit="%"
            testId="filter-vignette-cx"
            onChange={pct => onPatch({ centerX: pct / 100 })}
          />
          <FilterSliderField
            label={tr('Centro Y', 'Center Y')}
            value={Math.round(data.centerY * 100)}
            min={0}
            max={100}
            unit="%"
            testId="filter-vignette-cy"
            onChange={pct => onPatch({ centerY: pct / 100 })}
          />
        </div>
      </div>
      <ColorPickerField
        label={tr('Color de viñeta', 'Vignette color')}
        value={data.color}
        testId="filter-vignette-color"
        onChange={color => onPatch({ color })}
      />
      <label className="flex items-center gap-2 text-[11px] text-neutral-300 cursor-pointer">
        <input
          type="checkbox"
          data-testid="filter-vignette-aspect"
          checked={data.respectAspectRatio}
          onChange={e => onPatch({ respectAspectRatio: e.target.checked })}
          className="accent-[var(--camaleon-accent)]"
        />
        <span>{tr('Respetar proporción del lienzo', 'Respect canvas aspect ratio')}</span>
      </label>
    </div>
  );
};

// 6. Duotone / Tritone
const DuotoneTritoneFields: React.FC<{
  data: DuotoneTritoneData;
  onPatch: (p: Partial<DuotoneTritoneData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-3">
      <FilterSegmentedControl
        label={tr('Modo tonal', 'Tonal mode')}
        value={data.mode}
        options={[
          { value: 'duotone', label: tr('Duotono (2)', 'Duotone (2)') },
          { value: 'tritone', label: tr('Tritono (3)', 'Tritone (3)') },
        ]}
        testIdPrefix="filter-duotone-mode"
        onChange={mode => onPatch({ mode })}
      />
      <div className="space-y-2">
        <ColorPickerField
          label={tr('Sombras', 'Shadows')}
          value={data.shadowColor}
          testId="filter-duotone-shadow"
          onChange={shadowColor => onPatch({ shadowColor })}
        />
        {data.mode === 'tritone' && (
          <ColorPickerField
            label={tr('Medios tonos', 'Midtones')}
            value={data.midtoneColor}
            testId="filter-duotone-midtone"
            onChange={midtoneColor => onPatch({ midtoneColor })}
          />
        )}
        <ColorPickerField
          label={tr('Altas luces', 'Highlights')}
          value={data.highlightColor}
          testId="filter-duotone-highlight"
          onChange={highlightColor => onPatch({ highlightColor })}
        />
      </div>
      {data.mode === 'tritone' && (
        <FilterSliderField
          label={tr('Posición de medios tonos', 'Midtone position')}
          value={Math.round(data.midtonePosition * 100)}
          min={10}
          max={90}
          unit="%"
          testId="filter-duotone-midpos"
          onChange={pct => onPatch({ midtonePosition: pct / 100 })}
        />
      )}
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Contraste tonal', 'Tonal contrast')}
          value={data.contrast}
          min={-50}
          max={100}
          testId="filter-duotone-contrast"
          onChange={contrast => onPatch({ contrast })}
        />
        <FilterSliderField
          label={tr('Sesgo de curva', 'Curve bias')}
          value={data.curveBias}
          min={-50}
          max={50}
          testId="filter-duotone-bias"
          onChange={curveBias => onPatch({ curveBias })}
        />
      </div>
      <FilterSegmentedControl
        label={tr('Espacio de interpolación', 'Interpolation space')}
        value={data.interpolation}
        options={[
          { value: 'oklab', label: tr('OKLab (Perceptual)', 'OKLab (Perceptual)') },
          { value: 'rgb', label: tr('RGB Directo', 'Direct RGB') },
        ]}
        testIdPrefix="filter-duotone-interp"
        onChange={interpolation => onPatch({ interpolation })}
      />
      <FilterSliderField
        label={tr('Mezcla', 'Mix')}
        value={data.mix}
        min={0}
        max={100}
        unit="%"
        testId="filter-duotone-mix"
        onChange={mix => onPatch({ mix })}
      />
    </div>
  );
};

// 7. RGB Glitch
const RgbGlitchFields: React.FC<{
  data: RgbGlitchData;
  onPatch: (p: Partial<RgbGlitchData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-3">
      <FilterSliderField
        label={tr('Cantidad global', 'Global amount')}
        value={data.amount}
        min={0}
        max={100}
        unit="%"
        testId="filter-glitch-amount"
        onChange={amount => onPatch({ amount })}
      />
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Tamaño de bloque', 'Block size')}
          value={data.blockSize}
          min={4}
          max={120}
          unit="px"
          testId="filter-glitch-blocksize"
          onChange={blockSize => onPatch({ blockSize })}
        />
        <FilterSliderField
          label={tr('Desplazamiento bandas', 'Slice shift')}
          value={data.sliceDisplacement}
          min={0}
          max={150}
          unit="px"
          testId="filter-glitch-slice"
          onChange={sliceDisplacement => onPatch({ sliceDisplacement })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Desgarro RGB', 'RGB tear')}
          value={data.rgbTear}
          min={0}
          max={100}
          unit="px"
          testId="filter-glitch-tear"
          onChange={rgbTear => onPatch({ rgbTear })}
        />
        <FilterSliderField
          label={tr('Scanlines CRT', 'CRT scanlines')}
          value={data.scanlineIntensity}
          min={0}
          max={100}
          unit="%"
          testId="filter-glitch-scanline"
          onChange={scanlineIntensity => onPatch({ scanlineIntensity })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Densidad interferencia', 'Interference density')}
          value={data.interferenceDensity}
          min={0}
          max={100}
          unit="%"
          testId="filter-glitch-density"
          onChange={interferenceDensity => onPatch({ interferenceDensity })}
        />
        <FilterSliderField
          label={tr('Ruido digital', 'Digital noise')}
          value={data.digitalNoise}
          min={0}
          max={100}
          unit="%"
          testId="filter-glitch-noise"
          onChange={digitalNoise => onPatch({ digitalNoise })}
        />
      </div>
      <FilterSliderField
        label={tr('Glitch vertical / saltos', 'Vertical glitch / jumps')}
        value={data.verticalGlitch}
        min={0}
        max={100}
        unit="%"
        testId="filter-glitch-vertical"
        onChange={verticalGlitch => onPatch({ verticalGlitch })}
      />
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <FilterSliderField
            label={tr('Mezcla', 'Mix')}
            value={data.mix}
            min={0}
            max={100}
            unit="%"
            testId="filter-glitch-mix"
            onChange={mix => onPatch({ mix })}
          />
        </div>
        <button
          type="button"
          data-testid="filter-glitch-seed-btn"
          onClick={() => onPatch({ seed: Math.floor(1 + Math.random() * 999990) })}
          className="px-2.5 py-1.5 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-[11px] text-neutral-200 flex items-center gap-1 cursor-pointer shrink-0"
          title={tr(`Semilla actual: ${data.seed}`, `Current seed: ${data.seed}`)}
        >
          <Dices className="w-3.5 h-3.5 text-fuchsia-400" />
          <span>{tr('Nuevo glitch', 'New glitch')}</span>
        </button>
      </div>
    </div>
  );
};

// 8. Tilt-Shift
const TiltShiftFields: React.FC<{
  data: TiltShiftData;
  onPatch: (p: Partial<TiltShiftData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  const qualityOptions = useQualityOptions();
  return (
    <div className="space-y-3">
      <FilterSegmentedControl
        label={tr('Tipo de plano focal', 'Focal plane type')}
        value={data.mode}
        options={[
          { value: 'linear', label: tr('Lineal (Banda)', 'Linear (Band)') },
          { value: 'radial', label: tr('Radial (Circular)', 'Radial (Circular)') },
        ]}
        testIdPrefix="filter-tiltshift-mode"
        onChange={mode => onPatch({ mode })}
      />
      <FilterSliderField
        label={tr('Desenfoque fuera de foco', 'Out-of-focus blur')}
        value={data.blurRadius}
        min={0}
        max={80}
        step={0.5}
        precision={1}
        unit="px"
        testId="filter-tiltshift-blur"
        onChange={blurRadius => onPatch({ blurRadius })}
      />
      {data.mode === 'linear' && (
        <FilterSliderField
          label={tr('Ángulo de banda', 'Band angle')}
          value={data.angle}
          min={-180}
          max={180}
          unit="°"
          testId="filter-tiltshift-angle"
          onChange={angle => onPatch({ angle })}
        />
      )}
      <div className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2">
        <div className="flex items-center justify-between text-[11px]">
          <span className="flex items-center gap-1.5 text-sky-300 font-medium">
            <Crosshair className="w-3.5 h-3.5" />
            {tr('Plano focal interactivo en lienzo', 'Interactive focal plane on canvas')}
          </span>
          <button
            type="button"
            onClick={() => onPatch({ centerX: 0.5, centerY: 0.5, angle: 0 })}
            className="text-[11px] text-neutral-400 hover:text-white underline cursor-pointer"
          >
            {tr('Centrar', 'Center')}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <FilterSliderField
            label={tr('Centro X', 'Center X')}
            value={Math.round(data.centerX * 100)}
            min={0}
            max={100}
            unit="%"
            testId="filter-tiltshift-cx"
            onChange={pct => onPatch({ centerX: pct / 100 })}
          />
          <FilterSliderField
            label={tr('Centro Y', 'Center Y')}
            value={Math.round(data.centerY * 100)}
            min={0}
            max={100}
            unit="%"
            testId="filter-tiltshift-cy"
            onChange={pct => onPatch({ centerY: pct / 100 })}
          />
        </div>
        <div className="grid grid-cols-2 gap-2">
          <FilterSliderField
            label={tr('Amplitud nítida', 'Sharp width')}
            value={data.focusWidth}
            min={2}
            max={80}
            unit="%"
            testId="filter-tiltshift-width"
            onChange={focusWidth => onPatch({ focusWidth })}
          />
          <FilterSliderField
            label={tr('Transición', 'Transition')}
            value={data.transitionSoftness}
            min={2}
            max={80}
            unit="%"
            testId="filter-tiltshift-transition"
            onChange={transitionSoftness => onPatch({ transitionSoftness })}
          />
        </div>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Saturación maqueta', 'Miniature saturation')}
          value={data.saturationBoost}
          min={-50}
          max={100}
          unit="%"
          testId="filter-tiltshift-sat"
          onChange={saturationBoost => onPatch({ saturationBoost })}
        />
        <FilterSliderField
          label={tr('Contraste', 'Contrast')}
          value={data.contrastBoost}
          min={-50}
          max={100}
          unit="%"
          testId="filter-tiltshift-contrast"
          onChange={contrastBoost => onPatch({ contrastBoost })}
        />
      </div>
      <FilterSegmentedControl
        label={tr('Calidad', 'Quality')}
        value={data.quality}
        options={qualityOptions}
        testIdPrefix="filter-tiltshift-quality"
        onChange={quality => onPatch({ quality })}
      />
    </div>
  );
};

// 9. Prism / Dispersion
const PrismDispersionFields: React.FC<{
  data: PrismDispersionData;
  onPatch: (p: Partial<PrismDispersionData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-3">
      <FilterSegmentedControl
        label={tr('Geometría de cristal', 'Crystal geometry')}
        value={data.mode}
        options={[
          { value: 'linear-facets', label: tr('Facetas', 'Facets') },
          { value: 'radial-crystal', label: tr('Radial', 'Radial') },
          { value: 'kaleido-edge', label: tr('Caleido', 'Kaleido') },
        ]}
        testIdPrefix="filter-prism-mode"
        onChange={mode => onPatch({ mode })}
      />
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Fuerza refracción', 'Refraction strength')}
          value={data.strength}
          min={0}
          max={150}
          testId="filter-prism-strength"
          onChange={strength => onPatch({ strength })}
        />
        <FilterSliderField
          label={tr('Dispersión espectral', 'Spectral dispersion')}
          value={data.dispersion}
          min={0}
          max={100}
          unit="%"
          testId="filter-prism-dispersion"
          onChange={dispersion => onPatch({ dispersion })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Facetas', 'Facets')}
          value={data.facetCount}
          min={2}
          max={24}
          testId="filter-prism-facets"
          onChange={facetCount => onPatch({ facetCount })}
        />
        <FilterSliderField
          label={tr('Ángulo', 'Angle')}
          value={data.angle}
          min={-180}
          max={180}
          unit="°"
          testId="filter-prism-angle"
          onChange={angle => onPatch({ angle })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Centro X', 'Center X')}
          value={Math.round(data.centerX * 100)}
          min={0}
          max={100}
          unit="%"
          testId="filter-prism-cx"
          onChange={pct => onPatch({ centerX: pct / 100 })}
        />
        <FilterSliderField
          label={tr('Centro Y', 'Center Y')}
          value={Math.round(data.centerY * 100)}
          min={0}
          max={100}
          unit="%"
          testId="filter-prism-cy"
          onChange={pct => onPatch({ centerY: pct / 100 })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Suavidad de aristas', 'Edge softness')}
          value={data.softness}
          min={0}
          max={100}
          unit="%"
          testId="filter-prism-softness"
          onChange={softness => onPatch({ softness })}
        />
        <FilterSliderField
          label={tr('Mezcla', 'Mix')}
          value={data.mix}
          min={0}
          max={100}
          unit="%"
          testId="filter-prism-mix"
          onChange={mix => onPatch({ mix })}
        />
      </div>
    </div>
  );
};

// 10. Bokeh / Lens Blur
const BokehBlurFields: React.FC<{
  data: BokehBlurData;
  onPatch: (p: Partial<BokehBlurData>) => void;
  availableLayers?: Layer[];
  activeLayerId?: string;
}> = ({ data, onPatch, availableLayers, activeLayerId }) => {
  const { tr } = useI18n();
  const qualityOptions = useQualityOptions();
  const depthCandidates = useMemo(
    () =>
      (availableLayers ?? []).filter(
        l => l.type !== 'group' && l.type !== 'empty' && l.id !== activeLayerId
      ),
    [availableLayers, activeLayerId]
  );

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <label className="block text-[11px] text-neutral-300 font-medium">
          {tr('Forma de diafragma (Bokeh)', 'Aperture shape (Bokeh)')}
        </label>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              ['circle', tr('Círculo', 'Circle')],
              ['hexagon', tr('Hexágono', 'Hexagon')],
              ['octagon', tr('Octágono', 'Octagon')],
              ['anamorphic', tr('Anamórfico', 'Anamorphic')],
              ['heart', tr('Corazón', 'Heart')],
              ['star', tr('Estrella', 'Star')],
            ] as Array<[BokehApertureShape, string]>
          ).map(([shape, label]) => {
            const active = data.apertureShape === shape;
            return (
              <button
                key={shape}
                type="button"
                data-testid={`filter-bokeh-shape-${shape}`}
                onClick={() => onPatch({ apertureShape: shape })}
                className={`px-2 py-1 rounded text-[11px] font-medium border transition cursor-pointer truncate ${
                  active
                    ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)]'
                    : 'bg-neutral-900 border-neutral-800 text-neutral-300 hover:bg-neutral-800 hover:text-white'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <FilterSliderField
        label={tr('Radio de apertura', 'Aperture radius')}
        value={data.radius}
        min={1}
        max={60}
        step={0.5}
        precision={1}
        unit="px"
        testId="filter-bokeh-radius"
        onChange={radius => onPatch({ radius })}
      />

      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Rotación cuchillas', 'Blade rotation')}
          value={data.bladeRotation}
          min={-180}
          max={180}
          unit="°"
          testId="filter-bokeh-rotation"
          onChange={bladeRotation => onPatch({ bladeRotation })}
        />
        <FilterSliderField
          label={tr('Curvatura / Anillo', 'Curvature / Ring')}
          value={data.bladeCurvature}
          min={0}
          max={100}
          unit="%"
          testId="filter-bokeh-curvature"
          onChange={bladeCurvature => onPatch({ bladeCurvature })}
        />
      </div>

      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Realce especular', 'Specular boost')}
          value={data.highlightBoost}
          min={0}
          max={300}
          unit="%"
          testId="filter-bokeh-boost"
          onChange={highlightBoost => onPatch({ highlightBoost })}
        />
        <FilterSliderField
          label={tr('Umbral especular', 'Specular threshold')}
          value={data.highlightThreshold}
          min={0}
          max={100}
          unit="%"
          testId="filter-bokeh-threshold"
          onChange={highlightThreshold => onPatch({ highlightThreshold })}
        />
      </div>

      <FilterSliderField
        label={tr('Oclusión de bordes', 'Edge occlusion')}
        value={data.edgeOcclusion}
        min={0}
        max={100}
        unit="%"
        testId="filter-bokeh-occlusion"
        onChange={edgeOcclusion => onPatch({ edgeOcclusion })}
      />

      <FilterSegmentedControl
        label={tr('Origen de profundidad (DoF)', 'Depth source (DoF)')}
        value={data.depthSource}
        options={[
          { value: 'uniform', label: tr('Uniforme', 'Uniform') },
          { value: 'focal-mask', label: tr('Enfoque radial', 'Radial focus') },
          { value: 'layer', label: tr('Mapa profundidad', 'Depth map') },
        ]}
        testIdPrefix="filter-bokeh-depth-source"
        onChange={depthSource => onPatch({ depthSource })}
      />

      {data.depthSource === 'layer' && (
        <div className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2">
          <div className="space-y-1">
            <label className="block text-[11px] text-neutral-300 font-medium">
              {tr('Capa de mapa de profundidad', 'Depth map layer')}
            </label>
            <StyledSelect
              ariaLabel={tr('Capa de mapa de profundidad', 'Depth map layer')}
              testId="filter-bokeh-depth-layer"
              size="sm"
              value={data.sourceLayerId ?? ''}
              onChange={val => onPatch({ sourceLayerId: val || null })}
              className="w-full"
              options={[
                { value: '', label: tr('Selecciona una capa fuente...', 'Select a source layer...') },
                ...depthCandidates.map(l => ({
                  value: l.id,
                  label: l.name,
                })),
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <FilterSliderField
              label={tr('Distancia focal', 'Focal distance')}
              value={data.focalDistance}
              min={0}
              max={100}
              unit="%"
              testId="filter-bokeh-focal-dist"
              onChange={focalDistance => onPatch({ focalDistance })}
            />
            <FilterSliderField
              label={tr('Rango nítido', 'Sharp range')}
              value={data.focalRange}
              min={5}
              max={100}
              unit="%"
              testId="filter-bokeh-focal-range"
              onChange={focalRange => onPatch({ focalRange })}
            />
          </div>
          <label className="flex items-center gap-2 text-[11px] text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              data-testid="filter-bokeh-invert-depth"
              checked={data.invertDepth}
              onChange={e => onPatch({ invertDepth: e.target.checked })}
              className="accent-[var(--camaleon-accent)]"
            />
            <span>{tr('Invertir mapa de profundidad', 'Invert depth map')}</span>
          </label>
        </div>
      )}

      {data.depthSource === 'focal-mask' && (
        <div className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <FilterSliderField
              label={tr('Foco X', 'Focus X')}
              value={Math.round(data.focusCenterX * 100)}
              min={0}
              max={100}
              unit="%"
              testId="filter-bokeh-fx"
              onChange={pct => onPatch({ focusCenterX: pct / 100 })}
            />
            <FilterSliderField
              label={tr('Foco Y', 'Focus Y')}
              value={Math.round(data.focusCenterY * 100)}
              min={0}
              max={100}
              unit="%"
              testId="filter-bokeh-fy"
              onChange={pct => onPatch({ focusCenterY: pct / 100 })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <FilterSliderField
              label={tr('Radio nítido', 'Sharp radius')}
              value={data.focusRadius}
              min={5}
              max={100}
              unit="%"
              testId="filter-bokeh-fradius"
              onChange={focusRadius => onPatch({ focusRadius })}
            />
            <FilterSliderField
              label={tr('Transición focal', 'Focal transition')}
              value={data.focalRange}
              min={5}
              max={100}
              unit="%"
              testId="filter-bokeh-frange"
              onChange={focalRange => onPatch({ focalRange })}
            />
          </div>
        </div>
      )}

      <FilterSegmentedControl
        label={tr('Calidad de muestreo', 'Sampling quality')}
        value={data.quality}
        options={qualityOptions}
        testIdPrefix="filter-bokeh-quality"
        onChange={quality => onPatch({ quality })}
      />
    </div>
  );
};

// 11. Glassmorphism
const GlassmorphismFields: React.FC<{
  data: GlassmorphismData;
  onPatch: (p: Partial<GlassmorphismData>) => void;
}> = ({ data, onPatch }) => {
  const { tr } = useI18n();
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Desenfoque de fondo', 'Background blur')}
          value={data.blurRadius}
          min={0}
          max={60}
          step={0.5}
          precision={1}
          unit="px"
          testId="filter-glass-blur"
          onChange={blurRadius => onPatch({ blurRadius })}
        />
        <FilterSliderField
          label={tr('Refracción óptica', 'Optical refraction')}
          value={data.refraction}
          min={0}
          max={100}
          unit="%"
          testId="filter-glass-refraction"
          onChange={refraction => onPatch({ refraction })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Bisel de borde', 'Edge bevel')}
          value={data.edgeBevel}
          min={0}
          max={40}
          unit="px"
          testId="filter-glass-bevel"
          onChange={edgeBevel => onPatch({ edgeBevel })}
        />
        <FilterSliderField
          label={tr('Grano esmerilado', 'Frosted grain')}
          value={data.frostedGrain}
          min={0}
          max={100}
          unit="%"
          testId="filter-glass-grain"
          onChange={frostedGrain => onPatch({ frostedGrain })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label={tr('Saturación fondo', 'Background saturation')}
          value={data.saturation}
          min={50}
          max={200}
          unit="%"
          testId="filter-glass-sat"
          onChange={saturation => onPatch({ saturation })}
        />
        <FilterSliderField
          label={tr('Brillo', 'Brightness')}
          value={data.brightness}
          min={-50}
          max={50}
          testId="filter-glass-brightness"
          onChange={brightness => onPatch({ brightness })}
        />
      </div>
      <div className="grid grid-cols-2 gap-2 items-center">
        <ColorPickerField
          label={tr('Tinte cristal', 'Glass tint')}
          value={data.tintColor}
          testId="filter-glass-tint-color"
          onChange={tintColor => onPatch({ tintColor })}
        />
        <FilterSliderField
          label={tr('Opacidad tinte', 'Tint opacity')}
          value={data.tintOpacity}
          min={0}
          max={95}
          unit="%"
          testId="filter-glass-tint-opacity"
          onChange={tintOpacity => onPatch({ tintOpacity })}
        />
      </div>

      <div className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2">
        <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
          {tr('Borde especular y brillo', 'Specular rim & gloss')}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <FilterSliderField
            label={tr('Grosor borde', 'Rim width')}
            value={data.rimWidth}
            min={0}
            max={12}
            step={0.5}
            precision={1}
            unit="px"
            testId="filter-glass-rim-width"
            onChange={rimWidth => onPatch({ rimWidth })}
          />
          <FilterSliderField
            label={tr('Intensidad borde', 'Rim intensity')}
            value={data.rimIntensity}
            min={0}
            max={100}
            unit="%"
            testId="filter-glass-rim-intensity"
            onChange={rimIntensity => onPatch({ rimIntensity })}
          />
        </div>
        <ColorPickerField
          label={tr('Color del borde', 'Rim color')}
          value={data.rimColor}
          testId="filter-glass-rim-color"
          onChange={rimColor => onPatch({ rimColor })}
        />
        <div className="grid grid-cols-2 gap-2">
          <FilterSliderField
            label={tr('Ángulo reflejo', 'Highlight angle')}
            value={data.specularAngle}
            min={-180}
            max={180}
            unit="°"
            testId="filter-glass-spec-angle"
            onChange={specularAngle => onPatch({ specularAngle })}
          />
          <FilterSliderField
            label={tr('Intensidad reflejo', 'Highlight intensity')}
            value={data.specularIntensity}
            min={0}
            max={100}
            unit="%"
            testId="filter-glass-spec-intensity"
            onChange={specularIntensity => onPatch({ specularIntensity })}
          />
        </div>
      </div>

      <div className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2">
        <label className="flex items-center gap-2 text-[11px] text-neutral-200 font-medium cursor-pointer">
          <input
            type="checkbox"
            data-testid="filter-glass-shadow-enabled"
            checked={data.shadowEnabled}
            onChange={e => onPatch({ shadowEnabled: e.target.checked })}
            className="accent-[var(--camaleon-accent)]"
          />
          <span>{tr('Sombra flotante del cristal', 'Floating glass shadow')}</span>
        </label>
        {data.shadowEnabled && (
          <div className="grid grid-cols-3 gap-2">
            <FilterSliderField
              label={tr('Opacidad', 'Opacity')}
              value={data.shadowOpacity}
              min={0}
              max={100}
              unit="%"
              testId="filter-glass-shadow-opacity"
              onChange={shadowOpacity => onPatch({ shadowOpacity })}
            />
            <FilterSliderField
              label={tr('Difuminado', 'Blur')}
              value={data.shadowBlur}
              min={0}
              max={60}
              unit="px"
              testId="filter-glass-shadow-blur"
              onChange={shadowBlur => onPatch({ shadowBlur })}
            />
            <FilterSliderField
              label={tr('Desfase Y', 'Offset Y')}
              value={data.shadowOffsetY}
              min={-30}
              max={40}
              unit="px"
              testId="filter-glass-shadow-offset"
              onChange={shadowOffsetY => onPatch({ shadowOffsetY })}
            />
          </div>
        )}
      </div>
    </div>
  );
};
