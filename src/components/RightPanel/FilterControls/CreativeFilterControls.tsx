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

interface CreativeFilterControlsProps {
  data: ProfessionalFilterData;
  onChange: (next: ProfessionalFilterData) => void;
  availableLayers?: Layer[];
  activeLayerId?: string;
  onLocateBrightestFlare?: () => { centerX: number; centerY: number } | null;
}

const QUALITY_OPTIONS: Array<{ value: FilterQuality; label: string }> = [
  { value: 'fast', label: 'Rápida' },
  { value: 'balanced', label: 'Equilibrada' },
  { value: 'high', label: 'Alta' },
];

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
}> = ({ data, onPatch }) => (
  <div className="space-y-3">
    <FilterSegmentedControl
      label="Modo de aberración"
      value={data.mode}
      options={[
        { value: 'optical', label: 'Óptico' },
        { value: 'linear', label: 'Lineal' },
        { value: 'radial', label: 'Radial' },
        { value: 'glitch', label: 'Glitch' },
      ]}
      testIdPrefix="filter-ca-mode"
      onChange={mode => onPatch({ mode })}
    />
    <FilterSliderField
      label="Intensidad global"
      value={data.intensity}
      min={0}
      max={200}
      unit="%"
      testId="filter-ca-intensity"
      onChange={intensity => onPatch({ intensity })}
    />
    <div className="grid grid-cols-3 gap-2">
      <FilterSliderField
        label="Canal R"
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
        label="Canal G"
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
        label="Canal B"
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
        label="Ángulo direccional"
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
            Centro óptico en lienzo
          </span>
          <button
            type="button"
            onClick={() => onPatch({ centerX: 0.5, centerY: 0.5 })}
            className="text-[11px] text-neutral-400 hover:text-white underline cursor-pointer"
          >
            Centrar
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <FilterSliderField
            label="Centro X"
            value={Math.round(data.centerX * 100)}
            min={0}
            max={100}
            unit="%"
            testId="filter-ca-cx"
            onChange={pct => onPatch({ centerX: pct / 100 })}
          />
          <FilterSliderField
            label="Centro Y"
            value={Math.round(data.centerY * 100)}
            min={0}
            max={100}
            unit="%"
            testId="filter-ca-cy"
            onChange={pct => onPatch({ centerY: pct / 100 })}
          />
        </div>
        <FilterSliderField
          label="Zona limpia central (radio)"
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
      label="Suavidad de transición"
      value={data.softness}
      min={0}
      max={100}
      unit="%"
      testId="filter-ca-softness"
      onChange={softness => onPatch({ softness })}
    />
    <FilterSliderField
      label="Distorsión óptica de bordes"
      value={data.edgeDistortion}
      min={0}
      max={100}
      unit="%"
      testId="filter-ca-edge-distortion"
      onChange={edgeDistortion => onPatch({ edgeDistortion })}
    />
    <FilterSliderField
      label="Mezcla con original"
      value={data.mix}
      min={0}
      max={100}
      unit="%"
      testId="filter-ca-mix"
      onChange={mix => onPatch({ mix })}
    />
  </div>
);

// 2. Add Noise / Photographic Grain
const AddNoiseFields: React.FC<{
  data: AddNoiseData;
  onPatch: (p: Partial<AddNoiseData>) => void;
}> = ({ data, onPatch }) => (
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
      <label className="block text-[11px] text-neutral-300 font-medium">Tipo de grano / ruido</label>
      <select
        data-testid="filter-noise-mode-select"
        value={data.mode}
        onChange={e => onPatch({ mode: e.target.value as AddNoiseData['mode'], stylizedPresetLabel: undefined })}
        className="w-full px-2 py-1.5 bg-neutral-900 border border-neutral-700 rounded text-[11px] text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
      >
        <option value="film-grain">Grano fílmico orgánico</option>
        <option value="gaussian">Gaussiano</option>
        <option value="uniform">Uniforme</option>
        <option value="luminance">Monocromático (Luminancia)</option>
        <option value="chroma">Cromático (Color)</option>
        <option value="digital-iso">Ruido digital ISO</option>
        <option value="sensor-noise">Ruido de sensor</option>
        <option value="scanned-film">Película escaneada</option>
      </select>
    </div>

    <FilterSliderField
      label="Cantidad"
      value={data.amount}
      min={0}
      max={100}
      unit="%"
      testId="filter-addnoise-amount"
      onChange={amount => onPatch({ amount })}
    />
    <FilterSliderField
      label="Tamaño del grano"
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
        label="Densidad"
        value={data.density}
        min={10}
        max={100}
        unit="%"
        testId="filter-addnoise-density"
        onChange={density => onPatch({ density })}
      />
      <FilterSliderField
        label="Rugosidad"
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
        label="Suavidad"
        value={data.softness}
        min={0}
        max={100}
        unit="%"
        testId="filter-addnoise-softness"
        onChange={softness => onPatch({ softness })}
      />
      <FilterSliderField
        label="Ruido de color (Croma)"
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
        Respuesta por rango tonal
      </div>
      <FilterSliderField
        label="Sombras"
        value={data.shadowWeight}
        min={0}
        max={200}
        unit="%"
        testId="filter-addnoise-shadows"
        onChange={shadowWeight => onPatch({ shadowWeight })}
      />
      <FilterSliderField
        label="Medios tonos"
        value={data.midtoneWeight}
        min={0}
        max={200}
        unit="%"
        testId="filter-addnoise-midtones"
        onChange={midtoneWeight => onPatch({ midtoneWeight })}
      />
      <FilterSliderField
        label="Altas luces"
        value={data.highlightWeight}
        min={0}
        max={200}
        unit="%"
        testId="filter-addnoise-highlights"
        onChange={highlightWeight => onPatch({ highlightWeight })}
      />
    </div>

    <FilterSegmentedControl
      label="Modo de mezcla del grano"
      value={data.blendMode}
      options={[
        { value: 'overlay', label: 'Overlay' },
        { value: 'soft-light', label: 'Luz suave' },
        { value: 'screen', label: 'Trama' },
        { value: 'normal', label: 'Normal' },
      ]}
      testIdPrefix="filter-addnoise-blend"
      onChange={blendMode => onPatch({ blendMode })}
    />

    <div className="flex items-end gap-2">
      <div className="flex-1">
        <FilterSliderField
          label="Opacidad"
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
        title={`Semilla actual: ${data.seed}`}
      >
        <Dices className="w-3.5 h-3.5 text-amber-300" />
        <span>Nueva semilla</span>
      </button>
    </div>
  </div>
);

// 3. Lens Flare
const LensFlareFields: React.FC<{
  data: LensFlareData;
  onPatch: (p: Partial<LensFlareData>) => void;
  onLocateBrightestFlare?: () => { centerX: number; centerY: number } | null;
}> = ({ data, onPatch, onLocateBrightestFlare }) => (
  <div className="space-y-3">
    <div className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2">
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <span className="flex items-center gap-1.5 text-yellow-300 font-medium">
          <Crosshair className="w-3.5 h-3.5" />
          Foco y eje óptico en lienzo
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
            <span>Ubicar en brillo máximo</span>
          </button>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label="Origen X"
          value={Math.round(data.centerX * 100)}
          min={-25}
          max={125}
          unit="%"
          testId="filter-flare-cx"
          onChange={pct => onPatch({ centerX: pct / 100 })}
        />
        <FilterSliderField
          label="Origen Y"
          value={Math.round(data.centerY * 100)}
          min={-25}
          max={125}
          unit="%"
          testId="filter-flare-cy"
          onChange={pct => onPatch({ centerY: pct / 100 })}
        />
        <FilterSliderField
          label="Objetivo X"
          value={Math.round(data.targetX * 100)}
          min={-25}
          max={125}
          unit="%"
          testId="filter-flare-tx"
          onChange={pct => onPatch({ targetX: pct / 100 })}
        />
        <FilterSliderField
          label="Objetivo Y"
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
        label="Intensidad"
        value={data.intensity}
        min={0}
        max={250}
        unit="%"
        testId="filter-flare-intensity"
        onChange={intensity => onPatch({ intensity })}
      />
      <FilterSliderField
        label="Escala"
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
        label="Exposición núcleo"
        value={data.exposure}
        min={0.2}
        max={3.0}
        step={0.05}
        precision={2}
        testId="filter-flare-exposure"
        onChange={exposure => onPatch({ exposure })}
      />
      <FilterSliderField
        label="Temperatura"
        value={data.temperature}
        min={-100}
        max={100}
        testId="filter-flare-temp"
        onChange={temperature => onPatch({ temperature })}
      />
    </div>
    <ColorPickerField
      label="Color principal del destello"
      value={data.mainColor}
      testId="filter-flare-color"
      onChange={mainColor => onPatch({ mainColor })}
    />

    <div className="grid grid-cols-2 gap-2">
      <FilterSliderField
        label="Trazo anamórfico"
        value={data.anamorphicStrength}
        min={0}
        max={200}
        unit="%"
        testId="filter-flare-anamorphic"
        onChange={anamorphicStrength => onPatch({ anamorphicStrength })}
      />
      <FilterSliderField
        label="Ancho anamórfico"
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
        label="Puntas Starburst"
        value={data.starburstRays}
        min={0}
        max={16}
        testId="filter-flare-rays"
        onChange={starburstRays => onPatch({ starburstRays })}
      />
      <FilterSliderField
        label="Fuerza Starburst"
        value={data.starburstStrength}
        min={0}
        max={200}
        unit="%"
        testId="filter-flare-ray-strength"
        onChange={starburstStrength => onPatch({ starburstStrength })}
      />
    </div>
    <FilterSliderField
      label="Ángulo de rotación"
      value={data.angle}
      min={-180}
      max={180}
      unit="°"
      testId="filter-flare-angle"
      onChange={angle => onPatch({ angle })}
    />

    <div className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
        Fantasmas ópticos e iris
      </div>
      <div className="grid grid-cols-3 gap-2">
        <FilterSliderField
          label="Anillos"
          value={data.irisCount}
          min={0}
          max={12}
          testId="filter-flare-iris-count"
          onChange={irisCount => onPatch({ irisCount })}
        />
        <FilterSliderField
          label="Espaciado"
          value={data.irisSpacing}
          min={0.1}
          max={2.0}
          step={0.05}
          precision={2}
          testId="filter-flare-iris-spacing"
          onChange={irisSpacing => onPatch({ irisSpacing })}
        />
        <FilterSliderField
          label="Tamaño"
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
          label="Dispersión RGB"
          value={data.dispersion}
          min={0}
          max={100}
          unit="%"
          testId="filter-flare-dispersion"
          onChange={dispersion => onPatch({ dispersion })}
        />
        <FilterSliderField
          label="Suavidad"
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
      label="Fusión óptica"
      value={data.blendMode}
      options={[
        { value: 'screen', label: 'Trama (Screen)' },
        { value: 'color-dodge', label: 'Sobreexponer' },
        { value: 'lighten', label: 'Aclarar' },
        { value: 'normal', label: 'Normal' },
      ]}
      testIdPrefix="filter-flare-blend"
      onChange={blendMode => onPatch({ blendMode })}
    />
    <FilterSliderField
      label="Opacidad del destello"
      value={data.opacity}
      min={0}
      max={100}
      unit="%"
      testId="filter-flare-opacity"
      onChange={opacity => onPatch({ opacity })}
    />
  </div>
);

// 4. Glow / Neon
const NeonGlowFields: React.FC<{
  data: NeonGlowData;
  onPatch: (p: Partial<NeonGlowData>) => void;
}> = ({ data, onPatch }) => (
  <div className="space-y-3">
    <FilterSegmentedControl
      label="Origen del neón"
      value={data.sourceMode}
      options={[
        { value: 'silhouette', label: 'Silueta' },
        { value: 'luminance', label: 'Luminancia' },
        { value: 'both', label: 'Ambos' },
      ]}
      testIdPrefix="filter-neon-source"
      onChange={sourceMode => onPatch({ sourceMode })}
    />
    {data.sourceMode !== 'silhouette' && (
      <FilterSliderField
        label="Umbral de luminancia"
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
        label="Radio exterior"
        value={data.outerRadius}
        min={0}
        max={120}
        unit="px"
        testId="filter-neon-outer"
        onChange={outerRadius => onPatch({ outerRadius })}
      />
      <FilterSliderField
        label="Radio interior"
        value={data.innerRadius}
        min={0}
        max={60}
        unit="px"
        testId="filter-neon-inner"
        onChange={innerRadius => onPatch({ innerRadius })}
      />
    </div>
    <FilterSliderField
      label="Intensidad luminosa"
      value={data.intensity}
      min={0}
      max={250}
      unit="%"
      testId="filter-neon-intensity"
      onChange={intensity => onPatch({ intensity })}
    />
    <div className="grid grid-cols-2 gap-2">
      <FilterSliderField
        label="Expansión (Spread)"
        value={data.spread}
        min={0}
        max={100}
        unit="%"
        testId="filter-neon-spread"
        onChange={spread => onPatch({ spread })}
      />
      <FilterSliderField
        label="Suavidad"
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
        label="Color neón"
        value={data.color}
        testId="filter-neon-color"
        onChange={color => onPatch({ color })}
      />
      <ColorPickerField
        label="Núcleo plasma"
        value={data.secondaryColor}
        testId="filter-neon-secondary"
        onChange={secondaryColor => onPatch({ secondaryColor })}
      />
    </div>
    <FilterSegmentedControl
      label="Fusión"
      value={data.blendMode}
      options={[
        { value: 'screen', label: 'Trama' },
        { value: 'color-dodge', label: 'Dodge' },
        { value: 'lighten', label: 'Aclarar' },
        { value: 'normal', label: 'Normal' },
      ]}
      testIdPrefix="filter-neon-blend"
      onChange={blendMode => onPatch({ blendMode })}
    />
    <FilterSliderField
      label="Opacidad"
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
      <span>Solo contorno luminoso (ocultar relleno original)</span>
    </label>
  </div>
);

// 5. Vignette
const VignetteFields: React.FC<{
  data: VignetteData;
  onPatch: (p: Partial<VignetteData>) => void;
}> = ({ data, onPatch }) => (
  <div className="space-y-3">
    <FilterSegmentedControl
      label="Modo de viñeta"
      value={data.mode}
      options={[
        { value: 'darken', label: 'Oscurecer' },
        { value: 'lighten', label: 'Iluminar' },
        { value: 'tint', label: 'Teñir' },
      ]}
      testIdPrefix="filter-vignette-mode"
      onChange={mode => onPatch({ mode })}
    />
    <FilterSliderField
      label="Intensidad"
      value={data.intensity}
      min={0}
      max={100}
      unit="%"
      testId="filter-vignette-intensity"
      onChange={intensity => onPatch({ intensity })}
    />
    <FilterSliderField
      label="Radio libre"
      value={data.radius}
      min={10}
      max={120}
      unit="%"
      testId="filter-vignette-radius"
      onChange={radius => onPatch({ radius })}
    />
    <FilterSliderField
      label="Redondez (Rectángulo ↔ Círculo)"
      value={data.roundness}
      min={-100}
      max={100}
      testId="filter-vignette-roundness"
      onChange={roundness => onPatch({ roundness })}
    />
    <FilterSliderField
      label="Suavidad (Feather)"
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
          Centro editable en lienzo
        </span>
        <button
          type="button"
          onClick={() => onPatch({ centerX: 0.5, centerY: 0.5 })}
          className="text-[11px] text-neutral-400 hover:text-white underline cursor-pointer"
        >
          Centrar
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label="Centro X"
          value={Math.round(data.centerX * 100)}
          min={0}
          max={100}
          unit="%"
          testId="filter-vignette-cx"
          onChange={pct => onPatch({ centerX: pct / 100 })}
        />
        <FilterSliderField
          label="Centro Y"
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
      label="Color de viñeta"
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
      <span>Respetar proporción del lienzo</span>
    </label>
  </div>
);

// 6. Duotone / Tritone
const DuotoneTritoneFields: React.FC<{
  data: DuotoneTritoneData;
  onPatch: (p: Partial<DuotoneTritoneData>) => void;
}> = ({ data, onPatch }) => (
  <div className="space-y-3">
    <FilterSegmentedControl
      label="Modo tonal"
      value={data.mode}
      options={[
        { value: 'duotone', label: 'Duotono (2)' },
        { value: 'tritone', label: 'Tritono (3)' },
      ]}
      testIdPrefix="filter-duotone-mode"
      onChange={mode => onPatch({ mode })}
    />
    <div className="space-y-2">
      <ColorPickerField
        label="Sombras"
        value={data.shadowColor}
        testId="filter-duotone-shadow"
        onChange={shadowColor => onPatch({ shadowColor })}
      />
      {data.mode === 'tritone' && (
        <ColorPickerField
          label="Medios tonos"
          value={data.midtoneColor}
          testId="filter-duotone-midtone"
          onChange={midtoneColor => onPatch({ midtoneColor })}
        />
      )}
      <ColorPickerField
        label="Altas luces"
        value={data.highlightColor}
        testId="filter-duotone-highlight"
        onChange={highlightColor => onPatch({ highlightColor })}
      />
    </div>
    {data.mode === 'tritone' && (
      <FilterSliderField
        label="Posición de medios tonos"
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
        label="Contraste tonal"
        value={data.contrast}
        min={-50}
        max={100}
        testId="filter-duotone-contrast"
        onChange={contrast => onPatch({ contrast })}
      />
      <FilterSliderField
        label="Sesgo de curva"
        value={data.curveBias}
        min={-50}
        max={50}
        testId="filter-duotone-bias"
        onChange={curveBias => onPatch({ curveBias })}
      />
    </div>
    <FilterSegmentedControl
      label="Espacio de interpolación"
      value={data.interpolation}
      options={[
        { value: 'oklab', label: 'OKLab (Perceptual)' },
        { value: 'rgb', label: 'RGB Directo' },
      ]}
      testIdPrefix="filter-duotone-interp"
      onChange={interpolation => onPatch({ interpolation })}
    />
    <FilterSliderField
      label="Mezcla"
      value={data.mix}
      min={0}
      max={100}
      unit="%"
      testId="filter-duotone-mix"
      onChange={mix => onPatch({ mix })}
    />
  </div>
);

// 7. RGB Glitch
const RgbGlitchFields: React.FC<{
  data: RgbGlitchData;
  onPatch: (p: Partial<RgbGlitchData>) => void;
}> = ({ data, onPatch }) => (
  <div className="space-y-3">
    <FilterSliderField
      label="Cantidad global"
      value={data.amount}
      min={0}
      max={100}
      unit="%"
      testId="filter-glitch-amount"
      onChange={amount => onPatch({ amount })}
    />
    <div className="grid grid-cols-2 gap-2">
      <FilterSliderField
        label="Tamaño de bloque"
        value={data.blockSize}
        min={4}
        max={120}
        unit="px"
        testId="filter-glitch-blocksize"
        onChange={blockSize => onPatch({ blockSize })}
      />
      <FilterSliderField
        label="Desplazamiento bandas"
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
        label="Desgarro RGB"
        value={data.rgbTear}
        min={0}
        max={100}
        unit="px"
        testId="filter-glitch-tear"
        onChange={rgbTear => onPatch({ rgbTear })}
      />
      <FilterSliderField
        label="Scanlines CRT"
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
        label="Densidad interferencia"
        value={data.interferenceDensity}
        min={0}
        max={100}
        unit="%"
        testId="filter-glitch-density"
        onChange={interferenceDensity => onPatch({ interferenceDensity })}
      />
      <FilterSliderField
        label="Ruido digital"
        value={data.digitalNoise}
        min={0}
        max={100}
        unit="%"
        testId="filter-glitch-noise"
        onChange={digitalNoise => onPatch({ digitalNoise })}
      />
    </div>
    <FilterSliderField
      label="Glitch vertical / saltos"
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
          label="Mezcla"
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
        title={`Semilla actual: ${data.seed}`}
      >
        <Dices className="w-3.5 h-3.5 text-fuchsia-400" />
        <span>Nuevo glitch</span>
      </button>
    </div>
  </div>
);

// 8. Tilt-Shift
const TiltShiftFields: React.FC<{
  data: TiltShiftData;
  onPatch: (p: Partial<TiltShiftData>) => void;
}> = ({ data, onPatch }) => (
  <div className="space-y-3">
    <FilterSegmentedControl
      label="Tipo de plano focal"
      value={data.mode}
      options={[
        { value: 'linear', label: 'Lineal (Banda)' },
        { value: 'radial', label: 'Radial (Circular)' },
      ]}
      testIdPrefix="filter-tiltshift-mode"
      onChange={mode => onPatch({ mode })}
    />
    <FilterSliderField
      label="Desenfoque fuera de foco"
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
        label="Ángulo de banda"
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
          Plano focal interactivo en lienzo
        </span>
        <button
          type="button"
          onClick={() => onPatch({ centerX: 0.5, centerY: 0.5, angle: 0 })}
          className="text-[11px] text-neutral-400 hover:text-white underline cursor-pointer"
        >
          Centrar
        </button>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label="Centro X"
          value={Math.round(data.centerX * 100)}
          min={0}
          max={100}
          unit="%"
          testId="filter-tiltshift-cx"
          onChange={pct => onPatch({ centerX: pct / 100 })}
        />
        <FilterSliderField
          label="Centro Y"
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
          label="Amplitud nítida"
          value={data.focusWidth}
          min={2}
          max={80}
          unit="%"
          testId="filter-tiltshift-width"
          onChange={focusWidth => onPatch({ focusWidth })}
        />
        <FilterSliderField
          label="Transición"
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
        label="Saturación maqueta"
        value={data.saturationBoost}
        min={-50}
        max={100}
        unit="%"
        testId="filter-tiltshift-sat"
        onChange={saturationBoost => onPatch({ saturationBoost })}
      />
      <FilterSliderField
        label="Contraste"
        value={data.contrastBoost}
        min={-50}
        max={100}
        unit="%"
        testId="filter-tiltshift-contrast"
        onChange={contrastBoost => onPatch({ contrastBoost })}
      />
    </div>
    <FilterSegmentedControl
      label="Calidad"
      value={data.quality}
      options={QUALITY_OPTIONS}
      testIdPrefix="filter-tiltshift-quality"
      onChange={quality => onPatch({ quality })}
    />
  </div>
);

// 9. Prism / Dispersion
const PrismDispersionFields: React.FC<{
  data: PrismDispersionData;
  onPatch: (p: Partial<PrismDispersionData>) => void;
}> = ({ data, onPatch }) => (
  <div className="space-y-3">
    <FilterSegmentedControl
      label="Geometría de cristal"
      value={data.mode}
      options={[
        { value: 'linear-facets', label: 'Facetas' },
        { value: 'radial-crystal', label: 'Radial' },
        { value: 'kaleido-edge', label: 'Caleido' },
      ]}
      testIdPrefix="filter-prism-mode"
      onChange={mode => onPatch({ mode })}
    />
    <div className="grid grid-cols-2 gap-2">
      <FilterSliderField
        label="Fuerza refracción"
        value={data.strength}
        min={0}
        max={150}
        testId="filter-prism-strength"
        onChange={strength => onPatch({ strength })}
      />
      <FilterSliderField
        label="Dispersión espectral"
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
        label="Facetas"
        value={data.facetCount}
        min={2}
        max={24}
        testId="filter-prism-facets"
        onChange={facetCount => onPatch({ facetCount })}
      />
      <FilterSliderField
        label="Ángulo"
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
        label="Centro X"
        value={Math.round(data.centerX * 100)}
        min={0}
        max={100}
        unit="%"
        testId="filter-prism-cx"
        onChange={pct => onPatch({ centerX: pct / 100 })}
      />
      <FilterSliderField
        label="Centro Y"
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
        label="Suavidad de aristas"
        value={data.softness}
        min={0}
        max={100}
        unit="%"
        testId="filter-prism-softness"
        onChange={softness => onPatch({ softness })}
      />
      <FilterSliderField
        label="Mezcla"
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

// 10. Bokeh / Lens Blur
const BokehBlurFields: React.FC<{
  data: BokehBlurData;
  onPatch: (p: Partial<BokehBlurData>) => void;
  availableLayers?: Layer[];
  activeLayerId?: string;
}> = ({ data, onPatch, availableLayers, activeLayerId }) => {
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
          Forma de diafragma (Bokeh)
        </label>
        <div className="grid grid-cols-3 gap-1">
          {(
            [
              ['circle', 'Círculo'],
              ['hexagon', 'Hexágono'],
              ['octagon', 'Octágono'],
              ['anamorphic', 'Anamórfico'],
              ['heart', 'Corazón'],
              ['star', 'Estrella'],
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
        label="Radio de apertura"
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
          label="Rotación cuchillas"
          value={data.bladeRotation}
          min={-180}
          max={180}
          unit="°"
          testId="filter-bokeh-rotation"
          onChange={bladeRotation => onPatch({ bladeRotation })}
        />
        <FilterSliderField
          label="Curvatura / Anillo"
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
          label="Realce especular"
          value={data.highlightBoost}
          min={0}
          max={300}
          unit="%"
          testId="filter-bokeh-boost"
          onChange={highlightBoost => onPatch({ highlightBoost })}
        />
        <FilterSliderField
          label="Umbral especular"
          value={data.highlightThreshold}
          min={0}
          max={100}
          unit="%"
          testId="filter-bokeh-threshold"
          onChange={highlightThreshold => onPatch({ highlightThreshold })}
        />
      </div>

      <FilterSliderField
        label="Oclusión de bordes"
        value={data.edgeOcclusion}
        min={0}
        max={100}
        unit="%"
        testId="filter-bokeh-occlusion"
        onChange={edgeOcclusion => onPatch({ edgeOcclusion })}
      />

      <FilterSegmentedControl
        label="Origen de profundidad (DoF)"
        value={data.depthSource}
        options={[
          { value: 'uniform', label: 'Uniforme' },
          { value: 'focal-mask', label: 'Enfoque radial' },
          { value: 'layer', label: 'Mapa profundidad' },
        ]}
        testIdPrefix="filter-bokeh-depth-source"
        onChange={depthSource => onPatch({ depthSource })}
      />

      {data.depthSource === 'layer' && (
        <div className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2">
          <div className="space-y-1">
            <label className="block text-[11px] text-neutral-300 font-medium">
              Capa de mapa de profundidad
            </label>
            <select
              data-testid="filter-bokeh-depth-layer"
              value={data.sourceLayerId ?? ''}
              onChange={e => onPatch({ sourceLayerId: e.target.value || null })}
              className="w-full px-2 py-1.5 bg-neutral-900 border border-neutral-700 rounded text-[11px] text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            >
              <option value="">Selecciona una capa fuente...</option>
              {depthCandidates.map(l => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <FilterSliderField
              label="Distancia focal"
              value={data.focalDistance}
              min={0}
              max={100}
              unit="%"
              testId="filter-bokeh-focal-dist"
              onChange={focalDistance => onPatch({ focalDistance })}
            />
            <FilterSliderField
              label="Rango nítido"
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
            <span>Invertir mapa de profundidad</span>
          </label>
        </div>
      )}

      {data.depthSource === 'focal-mask' && (
        <div className="p-2.5 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2">
          <div className="grid grid-cols-2 gap-2">
            <FilterSliderField
              label="Foco X"
              value={Math.round(data.focusCenterX * 100)}
              min={0}
              max={100}
              unit="%"
              testId="filter-bokeh-fx"
              onChange={pct => onPatch({ focusCenterX: pct / 100 })}
            />
            <FilterSliderField
              label="Foco Y"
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
              label="Radio nítido"
              value={data.focusRadius}
              min={5}
              max={100}
              unit="%"
              testId="filter-bokeh-fradius"
              onChange={focusRadius => onPatch({ focusRadius })}
            />
            <FilterSliderField
              label="Transición focal"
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
        label="Calidad de muestreo"
        value={data.quality}
        options={QUALITY_OPTIONS}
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
}> = ({ data, onPatch }) => (
  <div className="space-y-3">
    <div className="grid grid-cols-2 gap-2">
      <FilterSliderField
        label="Desenfoque de fondo"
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
        label="Refracción óptica"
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
        label="Bisel de borde"
        value={data.edgeBevel}
        min={0}
        max={40}
        unit="px"
        testId="filter-glass-bevel"
        onChange={edgeBevel => onPatch({ edgeBevel })}
      />
      <FilterSliderField
        label="Grano esmerilado"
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
        label="Saturación fondo"
        value={data.saturation}
        min={50}
        max={200}
        unit="%"
        testId="filter-glass-sat"
        onChange={saturation => onPatch({ saturation })}
      />
      <FilterSliderField
        label="Brillo"
        value={data.brightness}
        min={-50}
        max={50}
        testId="filter-glass-brightness"
        onChange={brightness => onPatch({ brightness })}
      />
    </div>
    <div className="grid grid-cols-2 gap-2 items-center">
      <ColorPickerField
        label="Tinte cristal"
        value={data.tintColor}
        testId="filter-glass-tint-color"
        onChange={tintColor => onPatch({ tintColor })}
      />
      <FilterSliderField
        label="Opacidad tinte"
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
        Borde especular y brillo
      </div>
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label="Grosor borde"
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
          label="Intensidad borde"
          value={data.rimIntensity}
          min={0}
          max={100}
          unit="%"
          testId="filter-glass-rim-intensity"
          onChange={rimIntensity => onPatch({ rimIntensity })}
        />
      </div>
      <ColorPickerField
        label="Color del borde"
        value={data.rimColor}
        testId="filter-glass-rim-color"
        onChange={rimColor => onPatch({ rimColor })}
      />
      <div className="grid grid-cols-2 gap-2">
        <FilterSliderField
          label="Ángulo reflejo"
          value={data.specularAngle}
          min={-180}
          max={180}
          unit="°"
          testId="filter-glass-spec-angle"
          onChange={specularAngle => onPatch({ specularAngle })}
        />
        <FilterSliderField
          label="Intensidad reflejo"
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
        <span>Sombra flotante del cristal</span>
      </label>
      {data.shadowEnabled && (
        <div className="grid grid-cols-3 gap-2">
          <FilterSliderField
            label="Opacidad"
            value={data.shadowOpacity}
            min={0}
            max={100}
            unit="%"
            testId="filter-glass-shadow-opacity"
            onChange={shadowOpacity => onPatch({ shadowOpacity })}
          />
          <FilterSliderField
            label="Difuminado"
            value={data.shadowBlur}
            min={0}
            max={60}
            unit="px"
            testId="filter-glass-shadow-blur"
            onChange={shadowBlur => onPatch({ shadowBlur })}
          />
          <FilterSliderField
            label="Desfase Y"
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
