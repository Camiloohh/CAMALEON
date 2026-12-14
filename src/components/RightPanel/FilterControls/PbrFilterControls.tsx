import React, { useMemo, useRef } from 'react';
import { Eye, Grid3x3, Info, Link2, Sun, TriangleAlert } from 'lucide-react';
import type { Layer } from '../../../types/editor';
import {
  AmbientOcclusionData,
  ChannelPackingData,
  ChannelPackPreset,
  ChannelPreviewMode,
  ChannelRouteConfig,
  ChannelSourceKind,
  CurvatureMapData,
  CurvatureMode,
  CurvatureSourceType,
  FilterQuality,
  HeightCurvePoint,
  HeightMapData,
  HeightSourceMode,
  NormalConvention,
  NormalMapData,
  ProfessionalFilterData,
  RoughnessMapData,
  RoughnessOutputMode,
  SeamlessMode,
  SeamlessTextureData,
  SourceChannelPick,
  TechnicalBitDepth,
  TechnicalEdgeMode,
} from '../../../filters/types';
import { normalizeFilterData } from '../../../filters/registry';
import { wouldCreateTechnicalDependencyCycle } from '../../../pbr/dependencyGraph';
import { FilterSegmentedControl, FilterSliderField } from './FilterParameterPanel';
import { RangeSlider } from '../../Common/RangeSlider';

interface PbrFilterControlsProps {
  data: ProfessionalFilterData;
  onChange: (next: ProfessionalFilterData) => void;
  availableLayers?: Layer[];
  activeLayerId?: string;
}

const TECHNICAL_EDGE_OPTIONS: Array<{ value: TechnicalEdgeMode; label: string }> = [
  { value: 'clamp', label: 'Clamp' },
  { value: 'mirror', label: 'Espejo' },
  { value: 'repeat', label: 'Repeat (Tile)' },
];

const BIT_DEPTH_OPTIONS: Array<{ value: '8' | '16'; label: string }> = [
  { value: '8', label: '8-bit' },
  { value: '16', label: '16-bit Real' },
];

const QUALITY_OPTIONS: Array<{ value: FilterQuality; label: string }> = [
  { value: 'fast', label: 'Rápida' },
  { value: 'balanced', label: 'Equilibrada' },
  { value: 'high', label: 'Alta' },
];

const SOURCE_CHANNEL_OPTIONS: Array<{ value: SourceChannelPick; label: string }> = [
  { value: 'luminance', label: 'Luminancia' },
  { value: 'r', label: 'Rojo (R)' },
  { value: 'g', label: 'Verde (G)' },
  { value: 'b', label: 'Azul (B)' },
  { value: 'a', label: 'Alfa (A)' },
];

function getCompatibleSourceLayers(
  availableLayers: Layer[] | undefined,
  activeLayerId: string | undefined
): Layer[] {
  if (!availableLayers) return [];
  return availableLayers.filter(l => {
    if (l.type === 'group' || l.type === 'empty') return false;
    if (activeLayerId && l.id === activeLayerId) return false;
    if (
      activeLayerId &&
      wouldCreateTechnicalDependencyCycle(availableLayers, activeLayerId, [l.id])
    ) {
      return false;
    }
    return true;
  });
}

function getRoleTag(layer: Layer): string {
  const role = layer.technicalMapMeta?.role;
  if (!role) return '';
  const labels: Record<string, string> = {
    height: 'Height',
    normal: 'Normal',
    roughness: 'Roughness',
    ao: 'AO',
    curvature: 'Curvature',
    seamless: 'Seamless',
    packed: 'Packed',
  };
  return labels[role] ? ` [${labels[role]}]` : '';
}

const SourceLayerSelector: React.FC<{
  label: string;
  value?: string | null;
  availableLayers?: Layer[];
  activeLayerId?: string;
  selfLabel?: string;
  testId?: string;
  onChange: (nextLayerId: string | null) => void;
}> = ({
  label,
  value,
  availableLayers,
  activeLayerId,
  selfLabel = 'Capa actual (Automático)',
  testId,
  onChange,
}) => {
  const candidates = useMemo(
    () => getCompatibleSourceLayers(availableLayers, activeLayerId),
    [availableLayers, activeLayerId]
  );

  if (!availableLayers || availableLayers.length === 0) return null;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="flex items-center gap-1 text-neutral-300 font-medium">
          <Link2 className="w-3 h-3 text-[var(--camaleon-accent)]" />
          <span>{label}</span>
        </span>
      </div>
      <select
        aria-label={label}
        data-testid={testId}
        value={value || ''}
        onChange={e => onChange(e.target.value ? e.target.value : null)}
        className="w-full px-2 py-1.5 rounded bg-neutral-900 border border-neutral-700 text-[11px] text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
      >
        <option value="">{selfLabel}</option>
        {candidates.map(l => (
          <option key={l.id} value={l.id}>
            {l.name}
            {getRoleTag(l)}
          </option>
        ))}
      </select>
    </div>
  );
};

const LightDirectionPad: React.FC<{
  azimuthDeg: number;
  elevationDeg: number;
  onChange: (azimuthDeg: number, elevationDeg: number) => void;
}> = ({ azimuthDeg, elevationDeg, onChange }) => {
  const padRef = useRef<HTMLDivElement>(null);

  const handlePointer = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const r = Math.max(8, Math.min(rect.width, rect.height) / 2 - 4);
    let dx = (clientX - cx) / r;
    let dy = (clientY - cy) / r;
    const dist = Math.hypot(dx, dy);
    if (dist > 1) {
      dx /= dist;
      dy /= dist;
    }
    const clampedDist = Math.min(1, dist);
    const nextAz = Math.round((Math.atan2(dy, dx) * 180) / Math.PI);
    const nextEl = Math.round(Math.max(6, Math.min(88, (1 - clampedDist) * 82 + 6)));
    onChange(nextAz, nextEl);
  };

  const rad = (azimuthDeg * Math.PI) / 180;
  const distNorm = Math.max(0, Math.min(1, 1 - (elevationDeg - 6) / 82));
  const dotX = 50 + Math.cos(rad) * distNorm * 40;
  const dotY = 50 + Math.sin(rad) * distNorm * 40;

  return (
    <div className="flex items-center gap-3">
      <div
        ref={padRef}
        data-testid="pbr-light-pad"
        role="slider"
        aria-label="Dirección interactiva de luz 3D"
        aria-valuetext={`Azimut ${azimuthDeg}°, Elevación ${elevationDeg}°`}
        tabIndex={0}
        onPointerDown={e => {
          e.currentTarget.setPointerCapture(e.pointerId);
          handlePointer(e.clientX, e.clientY);
        }}
        onPointerMove={e => {
          if (e.buttons === 1) {
            handlePointer(e.clientX, e.clientY);
          }
        }}
        className="relative w-16 h-16 rounded-full bg-neutral-900 border border-neutral-700 shrink-0 cursor-crosshair select-none overflow-hidden shadow-inner"
        style={{
          background: `radial-gradient(circle at ${dotX}% ${dotY}%, color-mix(in srgb, var(--camaleon-accent) 35%, transparent), rgba(24,24,27,0.95) 70%)`,
        }}
      >
        <div className="absolute inset-2 rounded-full border border-neutral-800/70 pointer-events-none" />
        <div
          className="absolute w-3 h-3 -ml-1.5 -mt-1.5 rounded-full bg-[var(--camaleon-accent)] border border-neutral-950 shadow pointer-events-none"
          style={{ left: `${dotX}%`, top: `${dotY}%` }}
        />
      </div>
      <div className="flex-1 space-y-1.5 min-w-0">
        <FilterSliderField
          label="Azimut luz"
          value={azimuthDeg}
          min={-180}
          max={180}
          unit="°"
          onChange={az => onChange(az, elevationDeg)}
        />
        <FilterSliderField
          label="Elevación"
          value={elevationDeg}
          min={6}
          max={88}
          unit="°"
          onChange={el => onChange(azimuthDeg, el)}
        />
      </div>
    </div>
  );
};

const HeightCurveEditor: React.FC<{
  points: HeightCurvePoint[];
  onChange: (next: HeightCurvePoint[]) => void;
}> = ({ points, onChange }) => {
  const svgRef = useRef<SVGSVGElement>(null);
  const draggingIdxRef = useRef<number | null>(null);

  const safePts = useMemo(() => {
    if (points.length >= 2) return points;
    return [
      { x: 0, y: 0 },
      { x: 0.5, y: 0.5 },
      { x: 1, y: 1 },
    ];
  }, [points]);

  const polylineStr = safePts
    .map(p => `${(p.x * 100).toFixed(1)},${((1 - p.y) * 100).toFixed(1)}`)
    .join(' ');

  const handleDrag = (clientX: number, clientY: number) => {
    const idx = draggingIdxRef.current;
    const svg = svgRef.current;
    if (idx === null || !svg) return;
    const rect = svg.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    const ny = Math.max(0, Math.min(1, 1 - (clientY - rect.top) / Math.max(1, rect.height)));

    const next = safePts.map(p => ({ ...p }));
    if (idx === 0) {
      next[0].x = 0;
      next[0].y = Number(ny.toFixed(2));
    } else if (idx === next.length - 1) {
      next[idx].x = 1;
      next[idx].y = Number(ny.toFixed(2));
    } else {
      const prevX = next[idx - 1].x + 0.03;
      const nextX = next[idx + 1].x - 0.03;
      next[idx].x = Number(Math.max(prevX, Math.min(nextX, nx)).toFixed(2));
      next[idx].y = Number(ny.toFixed(2));
    }
    onChange(next);
  };

  return (
    <div className="space-y-1.5 p-2 rounded-lg bg-neutral-950/60 border border-neutral-800">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-neutral-300 font-medium">Curva de alturas</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() =>
              onChange([
                { x: 0, y: 0 },
                { x: 0.5, y: 0.5 },
                { x: 1, y: 1 },
              ])
            }
            className="px-1.5 py-0.5 rounded bg-neutral-900 hover:bg-neutral-800 text-[11px] text-neutral-300 border border-neutral-800 cursor-pointer"
          >
            Lineal
          </button>
          <button
            type="button"
            onClick={() =>
              onChange([
                { x: 0, y: 0 },
                { x: 0.28, y: 0.14 },
                { x: 0.72, y: 0.86 },
                { x: 1, y: 1 },
              ])
            }
            className="px-1.5 py-0.5 rounded bg-neutral-900 hover:bg-neutral-800 text-[11px] text-neutral-300 border border-neutral-800 cursor-pointer"
          >
            Curva S
          </button>
          <button
            type="button"
            onClick={() =>
              onChange([
                { x: 0, y: 0 },
                { x: 0.35, y: 0.62 },
                { x: 1, y: 1 },
              ])
            }
            className="px-1.5 py-0.5 rounded bg-neutral-900 hover:bg-neutral-800 text-[11px] text-neutral-300 border border-neutral-800 cursor-pointer"
          >
            Realzar
          </button>
        </div>
      </div>

      <svg
        ref={svgRef}
        viewBox="0 0 100 100"
        className="w-full h-24 rounded bg-neutral-900 border border-neutral-800 cursor-crosshair touch-none"
        onPointerMove={e => {
          if (draggingIdxRef.current !== null && e.buttons === 1) {
            handleDrag(e.clientX, e.clientY);
          }
        }}
        onPointerUp={() => {
          draggingIdxRef.current = null;
        }}
      >
        <line x1="25" y1="0" x2="25" y2="100" stroke="#262626" strokeWidth="0.6" />
        <line x1="50" y1="0" x2="50" y2="100" stroke="#262626" strokeWidth="0.6" />
        <line x1="75" y1="0" x2="75" y2="100" stroke="#262626" strokeWidth="0.6" />
        <line x1="0" y1="25" x2="100" y2="25" stroke="#262626" strokeWidth="0.6" />
        <line x1="0" y1="50" x2="100" y2="50" stroke="#262626" strokeWidth="0.6" />
        <line x1="0" y1="75" x2="100" y2="75" stroke="#262626" strokeWidth="0.6" />
        <line x1="0" y1="100" x2="100" y2="0" stroke="#3f3f46" strokeDasharray="2 2" strokeWidth="0.7" />
        <polyline
          fill="none"
          stroke="var(--camaleon-accent)"
          strokeWidth="1.8"
          points={polylineStr}
        />
        {safePts.map((pt, idx) => (
          <circle
            key={idx}
            cx={pt.x * 100}
            cy={(1 - pt.y) * 100}
            r="3.8"
            fill="var(--camaleon-accent)"
            stroke="#09090b"
            strokeWidth="1.2"
            className="cursor-grab active:cursor-grabbing"
            onPointerDown={e => {
              e.stopPropagation();
              draggingIdxRef.current = idx;
              (e.target as Element).setPointerCapture?.(e.pointerId);
            }}
          />
        ))}
      </svg>
    </div>
  );
};

export const PbrFilterControls: React.FC<PbrFilterControlsProps> = ({
  data,
  onChange,
  availableLayers,
  activeLayerId,
}) => {
  const patch = <T extends ProfessionalFilterData>(partial: Partial<T>) => {
    onChange(normalizeFilterData({ ...data, ...partial }, data.type) ?? data);
  };

  if (data.type === 'normal-map') {
    return (
      <NormalMapFields
        data={data}
        onPatch={patch}
        availableLayers={availableLayers}
        activeLayerId={activeLayerId}
      />
    );
  }
  if (data.type === 'height-map') {
    return (
      <HeightMapFields
        data={data}
        onPatch={patch}
        availableLayers={availableLayers}
        activeLayerId={activeLayerId}
      />
    );
  }
  if (data.type === 'roughness-map') {
    return (
      <RoughnessMapFields
        data={data}
        onPatch={patch}
        availableLayers={availableLayers}
        activeLayerId={activeLayerId}
      />
    );
  }
  if (data.type === 'ambient-occlusion') {
    return (
      <AmbientOcclusionFields
        data={data}
        onPatch={patch}
        availableLayers={availableLayers}
        activeLayerId={activeLayerId}
      />
    );
  }
  if (data.type === 'curvature-map') {
    return (
      <CurvatureMapFields
        data={data}
        onPatch={patch}
        availableLayers={availableLayers}
        activeLayerId={activeLayerId}
      />
    );
  }
  if (data.type === 'seamless-texture') {
    return (
      <SeamlessTextureFields
        data={data}
        onPatch={patch}
        availableLayers={availableLayers}
        activeLayerId={activeLayerId}
      />
    );
  }
  if (data.type === 'channel-packing') {
    return (
      <ChannelPackingFields
        data={data}
        onPatch={patch}
        availableLayers={availableLayers}
        activeLayerId={activeLayerId}
      />
    );
  }
  return null;
};

const NormalMapFields: React.FC<{
  data: NormalMapData;
  onPatch: (p: Partial<NormalMapData>) => void;
  availableLayers?: Layer[];
  activeLayerId?: string;
}> = ({ data, onPatch, availableLayers, activeLayerId }) => (
  <div className="space-y-3">
    <div className="flex items-start gap-1.5 p-2 rounded bg-indigo-950/35 border border-indigo-700/40 text-[11px] text-indigo-200 leading-snug">
      <Info className="w-3.5 h-3.5 text-indigo-400 shrink-0 mt-0.5" />
      <span>
        Datos vectoriales en Tangent Space (No-Color). Los canales RGB codifican X/Y/Z normalizados, no color fotográfico.
      </span>
    </div>

    <SourceLayerSelector
      label="Fuente (Height Map / Luminancia)"
      value={data.sourceLayerId}
      availableLayers={availableLayers}
      activeLayerId={activeLayerId}
      testId="pbr-normal-source-layer"
      onChange={sourceLayerId => onPatch({ sourceLayerId })}
    />

    <FilterSegmentedControl<NormalConvention>
      label="Convención de normales"
      value={data.convention}
      options={[
        { value: 'opengl', label: 'OpenGL (Y+)' },
        { value: 'directx', label: 'DirectX (Y-)' },
      ]}
      testIdPrefix="pbr-normal-convention"
      onChange={convention => onPatch({ convention })}
    />

    <FilterSliderField
      label="Intensidad del relieve"
      value={data.strength}
      min={0.1}
      max={20}
      step={0.1}
      precision={1}
      testId="pbr-normal-strength"
      onChange={strength => onPatch({ strength })}
    />

    <div className="grid grid-cols-2 gap-2">
      <FilterSliderField
        label="Escala X"
        value={data.scaleX}
        min={0.1}
        max={5}
        step={0.05}
        precision={2}
        testId="pbr-normal-scalex"
        onChange={scaleX => onPatch({ scaleX })}
      />
      <FilterSliderField
        label="Escala Y"
        value={data.scaleY}
        min={0.1}
        max={5}
        step={0.05}
        precision={2}
        testId="pbr-normal-scaley"
        onChange={scaleY => onPatch({ scaleY })}
      />
    </div>

    <FilterSliderField
      label="Radio de muestreo"
      value={data.sampleRadius}
      min={1}
      max={8}
      unit="px"
      testId="pbr-normal-radius"
      onChange={sampleRadius => onPatch({ sampleRadius })}
    />

    <FilterSliderField
      label="Suavizado previo"
      value={data.smoothing}
      min={0}
      max={20}
      step={0.5}
      precision={1}
      unit="px"
      testId="pbr-normal-smoothing"
      onChange={smoothing => onPatch({ smoothing })}
    />

    <FilterSliderField
      label="Nivel de microdetalle"
      value={data.detailLevel}
      min={0}
      max={100}
      unit="%"
      testId="pbr-normal-detail"
      onChange={detailLevel => onPatch({ detailLevel })}
    />

    <div className="grid grid-cols-3 gap-1.5 pt-0.5 text-[11px]">
      <label className="flex items-center gap-1.5 text-neutral-300 cursor-pointer">
        <input
          type="checkbox"
          data-testid="pbr-normal-invert-x"
          checked={data.invertX}
          onChange={e => onPatch({ invertX: e.target.checked })}
          className="accent-[var(--camaleon-accent)]"
        />
        <span>Invertir X</span>
      </label>
      <label className="flex items-center gap-1.5 text-neutral-300 cursor-pointer">
        <input
          type="checkbox"
          data-testid="pbr-normal-invert-y"
          checked={data.invertY}
          onChange={e => onPatch({ invertY: e.target.checked })}
          className="accent-[var(--camaleon-accent)]"
        />
        <span>Invertir Y</span>
      </label>
      <label className="flex items-center gap-1.5 text-neutral-300 cursor-pointer">
        <input
          type="checkbox"
          data-testid="pbr-normal-normalize"
          checked={data.normalizeVectors}
          onChange={e => onPatch({ normalizeVectors: e.target.checked })}
          className="accent-[var(--camaleon-accent)]"
        />
        <span>Normalizar</span>
      </label>
    </div>

    <FilterSegmentedControl<TechnicalEdgeMode>
      label="Tratamiento de bordes"
      value={data.edgeMode}
      options={TECHNICAL_EDGE_OPTIONS}
      testIdPrefix="pbr-normal-edge"
      onChange={edgeMode => onPatch({ edgeMode })}
    />

    <FilterSegmentedControl<'8' | '16'>
      label="Precisión de almacenamiento"
      value={String(data.bitDepth) as '8' | '16'}
      options={BIT_DEPTH_OPTIONS}
      testIdPrefix="pbr-normal-bits"
      onChange={b => onPatch({ bitDepth: (Number(b) === 16 ? 16 : 8) as TechnicalBitDepth })}
    />

    {/* Movable Light Preview (viewport only) */}
    <div className="p-2.5 rounded-lg bg-neutral-950/70 border border-neutral-800 space-y-2">
      <label className="flex items-center justify-between text-[11px] text-neutral-200 font-medium cursor-pointer">
        <span className="flex items-center gap-1.5">
          <Sun className="w-3.5 h-3.5 text-amber-400" />
          <span>Previsualizar relieve con luz móvil</span>
        </span>
        <input
          type="checkbox"
          data-testid="pbr-normal-light-preview"
          checked={Boolean(data.lightPreviewEnabled)}
          onChange={e => onPatch({ lightPreviewEnabled: e.target.checked })}
          className="accent-[var(--camaleon-accent)]"
        />
      </label>
      {data.lightPreviewEnabled && (
        <div className="space-y-2 pt-1">
          <LightDirectionPad
            azimuthDeg={data.lightAzimuthDeg ?? -45}
            elevationDeg={data.lightElevationDeg ?? 45}
            onChange={(lightAzimuthDeg, lightElevationDeg) =>
              onPatch({ lightAzimuthDeg, lightElevationDeg })
            }
          />
          <FilterSliderField
            label="Intensidad de luz"
            value={data.lightIntensity ?? 120}
            min={20}
            max={200}
            unit="%"
            onChange={lightIntensity => onPatch({ lightIntensity })}
          />
          <p className="text-[11px] text-neutral-400">
            Solo vista previa en lienzo; al guardar o exportar se preservan los vectores RGB puros.
          </p>
        </div>
      )}
    </div>
  </div>
);

const HeightMapFields: React.FC<{
  data: HeightMapData;
  onPatch: (p: Partial<HeightMapData>) => void;
  availableLayers?: Layer[];
  activeLayerId?: string;
}> = ({ data, onPatch, availableLayers, activeLayerId }) => (
  <div className="space-y-3">
    <div className="flex items-start gap-1.5 p-2 rounded bg-neutral-950/70 border border-neutral-800 text-[11px] text-neutral-300 leading-snug">
      <Info className="w-3.5 h-3.5 text-[var(--camaleon-accent)] shrink-0 mt-0.5" />
      <span>
        Estimación 2D de altura desde luminancia/canal (blanco = alto, negro = bajo). No sustituye una inferencia de profundidad 3D por IA.
      </span>
    </div>

    <SourceLayerSelector
      label="Capa fuente"
      value={data.sourceLayerId}
      availableLayers={availableLayers}
      activeLayerId={activeLayerId}
      testId="pbr-height-source-layer"
      onChange={sourceLayerId => onPatch({ sourceLayerId })}
    />

    <div className="space-y-1">
      <div className="text-[11px] text-neutral-300 font-medium">Canal fuente</div>
      <select
        aria-label="Canal fuente de altura"
        data-testid="pbr-height-channel"
        value={data.sourceChannel}
        onChange={e => onPatch({ sourceChannel: e.target.value as HeightSourceMode })}
        className="w-full px-2 py-1.5 rounded bg-neutral-900 border border-neutral-700 text-[11px] text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
      >
        <option value="luminance">Luminancia perceptual</option>
        <option value="r">Canal Rojo (R)</option>
        <option value="g">Canal Verde (G)</option>
        <option value="b">Canal Azul (B)</option>
        <option value="alpha">Canal Alfa (Silueta)</option>
      </select>
    </div>

    <FilterSliderField
      label="Contraste de altura"
      value={data.contrast}
      min={-100}
      max={100}
      unit="%"
      testId="pbr-height-contrast"
      onChange={contrast => onPatch({ contrast })}
    />

    <div className="grid grid-cols-2 gap-2">
      <FilterSliderField
        label="Nivel mínimo"
        value={data.minLevel}
        min={0}
        max={0.95}
        step={0.01}
        precision={2}
        testId="pbr-height-min"
        onChange={minLevel => onPatch({ minLevel: Math.min(minLevel, data.maxLevel - 0.02) })}
      />
      <FilterSliderField
        label="Nivel máximo"
        value={data.maxLevel}
        min={0.05}
        max={1}
        step={0.01}
        precision={2}
        testId="pbr-height-max"
        onChange={maxLevel => onPatch({ maxLevel: Math.max(maxLevel, data.minLevel + 0.02) })}
      />
    </div>

    <FilterSliderField
      label="Suavizado"
      value={data.smoothing}
      min={0}
      max={25}
      step={0.5}
      precision={1}
      unit="px"
      testId="pbr-height-smoothing"
      onChange={smoothing => onPatch({ smoothing })}
    />

    <FilterSliderField
      label="Preservación de detalles"
      value={data.detailPreservation}
      min={0}
      max={100}
      unit="%"
      testId="pbr-height-detail-pres"
      onChange={detailPreservation => onPatch({ detailPreservation })}
    />

    <FilterSliderField
      label="Microdetalle"
      value={data.microDetail}
      min={0}
      max={100}
      unit="%"
      testId="pbr-height-microdetail"
      onChange={microDetail => onPatch({ microDetail })}
    />

    <FilterSliderField
      label="Reducción de ruido"
      value={data.noiseReduction}
      min={0}
      max={100}
      unit="%"
      testId="pbr-height-noise"
      onChange={noiseReduction => onPatch({ noiseReduction })}
    />

    <HeightCurveEditor
      points={data.curvePoints}
      onChange={curvePoints => onPatch({ curvePoints })}
    />

    <label className="flex items-center gap-2 text-[11px] text-neutral-300 cursor-pointer">
      <input
        type="checkbox"
        data-testid="pbr-height-invert"
        checked={data.invert}
        onChange={e => onPatch({ invert: e.target.checked })}
        className="accent-[var(--camaleon-accent)]"
      />
      <span>Invertir alturas (negro = alto)</span>
    </label>

    <FilterSegmentedControl<'8' | '16'>
      label="Precisión de almacenamiento"
      value={String(data.bitDepth) as '8' | '16'}
      options={BIT_DEPTH_OPTIONS}
      testIdPrefix="pbr-height-bits"
      onChange={b => onPatch({ bitDepth: (Number(b) === 16 ? 16 : 8) as TechnicalBitDepth })}
    />

    <div className="p-2.5 rounded-lg bg-neutral-950/70 border border-neutral-800 space-y-2">
      <label className="flex items-center justify-between text-[11px] text-neutral-200 font-medium cursor-pointer">
        <span className="flex items-center gap-1.5">
          <Sun className="w-3.5 h-3.5 text-amber-400" />
          <span>Relieve simulado (solo vista previa)</span>
        </span>
        <input
          type="checkbox"
          data-testid="pbr-height-relief-preview"
          checked={Boolean(data.reliefPreviewEnabled)}
          onChange={e => onPatch({ reliefPreviewEnabled: e.target.checked })}
          className="accent-[var(--camaleon-accent)]"
        />
      </label>
      {data.reliefPreviewEnabled && (
        <LightDirectionPad
          azimuthDeg={data.lightAzimuthDeg ?? -45}
          elevationDeg={data.lightElevationDeg ?? 45}
          onChange={(lightAzimuthDeg, lightElevationDeg) =>
            onPatch({ lightAzimuthDeg, lightElevationDeg })
          }
        />
      )}
    </div>
  </div>
);

const RoughnessMapFields: React.FC<{
  data: RoughnessMapData;
  onPatch: (p: Partial<RoughnessMapData>) => void;
  availableLayers?: Layer[];
  activeLayerId?: string;
}> = ({ data, onPatch, availableLayers, activeLayerId }) => (
  <div className="space-y-3">
    <SourceLayerSelector
      label="Capa fuente"
      value={data.sourceLayerId}
      availableLayers={availableLayers}
      activeLayerId={activeLayerId}
      testId="pbr-roughness-source-layer"
      onChange={sourceLayerId => onPatch({ sourceLayerId })}
    />

    <FilterSegmentedControl<RoughnessOutputMode>
      label="Convención de salida"
      value={data.outputMode}
      options={[
        { value: 'roughness', label: 'Roughness (PBR)' },
        { value: 'glossiness', label: 'Glossiness (Inv.)' },
      ]}
      testIdPrefix="pbr-roughness-mode"
      onChange={outputMode => onPatch({ outputMode })}
    />

    <FilterSliderField
      label="Rugosidad base"
      value={data.baseRoughness}
      min={0}
      max={100}
      unit="%"
      testId="pbr-roughness-base"
      onChange={baseRoughness => onPatch({ baseRoughness })}
    />

    <FilterSliderField
      label="Peso de variación textural"
      value={data.varianceWeight}
      min={0}
      max={100}
      unit="%"
      testId="pbr-roughness-variance"
      onChange={varianceWeight => onPatch({ varianceWeight })}
    />

    <FilterSliderField
      label="Contraste"
      value={data.contrast}
      min={-100}
      max={100}
      unit="%"
      testId="pbr-roughness-contrast"
      onChange={contrast => onPatch({ contrast })}
    />

    <div className="grid grid-cols-2 gap-2">
      <FilterSliderField
        label="Mínimo"
        value={data.minLevel}
        min={0}
        max={0.95}
        step={0.01}
        precision={2}
        onChange={minLevel => onPatch({ minLevel: Math.min(minLevel, data.maxLevel - 0.02) })}
      />
      <FilterSliderField
        label="Máximo"
        value={data.maxLevel}
        min={0.05}
        max={1}
        step={0.01}
        precision={2}
        onChange={maxLevel => onPatch({ maxLevel: Math.max(maxLevel, data.minLevel + 0.02) })}
      />
    </div>

    <FilterSliderField
      label="Detalle superficial"
      value={data.detailStrength}
      min={0}
      max={100}
      unit="%"
      onChange={detailStrength => onPatch({ detailStrength })}
    />

    <FilterSliderField
      label="Suavizado"
      value={data.smoothing}
      min={0}
      max={20}
      step={0.5}
      precision={1}
      unit="px"
      onChange={smoothing => onPatch({ smoothing })}
    />

    <FilterSliderField
      label="Reducción de ruido"
      value={data.noiseReduction}
      min={0}
      max={100}
      unit="%"
      onChange={noiseReduction => onPatch({ noiseReduction })}
    />

    <label className="flex items-center gap-2 text-[11px] text-neutral-300 cursor-pointer">
      <input
        type="checkbox"
        data-testid="pbr-roughness-invert"
        checked={data.invert}
        onChange={e => onPatch({ invert: e.target.checked })}
        className="accent-[var(--camaleon-accent)]"
      />
      <span>Invertir valores</span>
    </label>

    <FilterSegmentedControl<'8' | '16'>
      label="Precisión de almacenamiento"
      value={String(data.bitDepth) as '8' | '16'}
      options={BIT_DEPTH_OPTIONS}
      testIdPrefix="pbr-roughness-bits"
      onChange={b => onPatch({ bitDepth: (Number(b) === 16 ? 16 : 8) as TechnicalBitDepth })}
    />

    <div className="p-2.5 rounded-lg bg-neutral-950/70 border border-neutral-800 space-y-2">
      <label className="flex items-center justify-between text-[11px] text-neutral-200 font-medium cursor-pointer">
        <span className="flex items-center gap-1.5">
          <Sun className="w-3.5 h-3.5 text-amber-400" />
          <span>Inspección especular (vista previa)</span>
        </span>
        <input
          type="checkbox"
          data-testid="pbr-roughness-spec-preview"
          checked={Boolean(data.specularPreviewEnabled)}
          onChange={e => onPatch({ specularPreviewEnabled: e.target.checked })}
          className="accent-[var(--camaleon-accent)]"
        />
      </label>
      {data.specularPreviewEnabled && (
        <LightDirectionPad
          azimuthDeg={data.lightAzimuthDeg ?? -40}
          elevationDeg={data.lightElevationDeg ?? 50}
          onChange={(lightAzimuthDeg, lightElevationDeg) =>
            onPatch({ lightAzimuthDeg, lightElevationDeg })
          }
        />
      )}
    </div>
  </div>
);

const AmbientOcclusionFields: React.FC<{
  data: AmbientOcclusionData;
  onPatch: (p: Partial<AmbientOcclusionData>) => void;
  availableLayers?: Layer[];
  activeLayerId?: string;
}> = ({ data, onPatch, availableLayers, activeLayerId }) => (
  <div className="space-y-3">
    <div className="flex items-start gap-1.5 p-2 rounded bg-neutral-950/70 border border-neutral-800 text-[11px] text-neutral-300 leading-snug">
      <Info className="w-3.5 h-3.5 text-[var(--camaleon-accent)] shrink-0 mt-0.5" />
      <span>
        Oclusión ambiental aproximada en 2D (Screen-Space HBAO) calculada sobre mapa de altura o luminancia.
      </span>
    </div>

    <SourceLayerSelector
      label="Fuente (Height Map / Escala de grises)"
      value={data.sourceLayerId}
      availableLayers={availableLayers}
      activeLayerId={activeLayerId}
      testId="pbr-ao-source-layer"
      onChange={sourceLayerId => onPatch({ sourceLayerId })}
    />

    <FilterSliderField
      label="Radio de oclusión"
      value={data.radius}
      min={2}
      max={64}
      unit="px"
      testId="pbr-ao-radius"
      onChange={radius => onPatch({ radius })}
    />

    <FilterSliderField
      label="Intensidad"
      value={data.intensity}
      min={0}
      max={250}
      unit="%"
      testId="pbr-ao-intensity"
      onChange={intensity => onPatch({ intensity })}
    />

    <FilterSliderField
      label="Rayos direccionales (Muestras)"
      value={data.samples}
      min={4}
      max={24}
      testId="pbr-ao-samples"
      onChange={samples => onPatch({ samples })}
    />

    <FilterSliderField
      label="Atenuación por distancia"
      value={data.distanceAttenuation}
      min={0}
      max={100}
      unit="%"
      onChange={distanceAttenuation => onPatch({ distanceAttenuation })}
    />

    <FilterSliderField
      label="Suavizado"
      value={data.smoothing}
      min={0}
      max={16}
      step={0.5}
      precision={1}
      unit="px"
      onChange={smoothing => onPatch({ smoothing })}
    />

    <FilterSliderField
      label="Contraste"
      value={data.contrast}
      min={-50}
      max={100}
      unit="%"
      onChange={contrast => onPatch({ contrast })}
    />

    <label className="flex items-center gap-2 text-[11px] text-neutral-300 cursor-pointer">
      <input
        type="checkbox"
        data-testid="pbr-ao-invert"
        checked={data.invert}
        onChange={e => onPatch({ invert: e.target.checked })}
        className="accent-[var(--camaleon-accent)]"
      />
      <span>Invertir oclusión</span>
    </label>

    <FilterSegmentedControl<FilterQuality>
      label="Calidad"
      value={data.quality}
      options={QUALITY_OPTIONS}
      testIdPrefix="pbr-ao-quality"
      onChange={quality => onPatch({ quality })}
    />

    <FilterSegmentedControl<TechnicalEdgeMode>
      label="Tratamiento de bordes"
      value={data.edgeMode}
      options={TECHNICAL_EDGE_OPTIONS}
      testIdPrefix="pbr-ao-edge"
      onChange={edgeMode => onPatch({ edgeMode })}
    />

    <FilterSegmentedControl<'8' | '16'>
      label="Precisión de almacenamiento"
      value={String(data.bitDepth) as '8' | '16'}
      options={BIT_DEPTH_OPTIONS}
      testIdPrefix="pbr-ao-bits"
      onChange={b => onPatch({ bitDepth: (Number(b) === 16 ? 16 : 8) as TechnicalBitDepth })}
    />
  </div>
);

const CurvatureMapFields: React.FC<{
  data: CurvatureMapData;
  onPatch: (p: Partial<CurvatureMapData>) => void;
  availableLayers?: Layer[];
  activeLayerId?: string;
}> = ({ data, onPatch, availableLayers, activeLayerId }) => (
  <div className="space-y-3">
    <SourceLayerSelector
      label="Capa fuente (Normal / Height)"
      value={data.sourceLayerId}
      availableLayers={availableLayers}
      activeLayerId={activeLayerId}
      testId="pbr-curvature-source-layer"
      onChange={sourceLayerId => onPatch({ sourceLayerId })}
    />

    <FilterSegmentedControl<CurvatureSourceType>
      label="Tipo de fuente"
      value={data.sourceKind}
      options={[
        { value: 'auto', label: 'Auto' },
        { value: 'height', label: 'Altura' },
        { value: 'normal', label: 'Normal Map' },
      ]}
      testIdPrefix="pbr-curvature-source-kind"
      onChange={sourceKind => onPatch({ sourceKind })}
    />

    <FilterSegmentedControl<CurvatureMode>
      label="Modo de curvatura"
      value={data.mode}
      options={[
        { value: 'combined', label: 'Combinada' },
        { value: 'convex', label: 'Convexa' },
        { value: 'concave', label: 'Cóncava' },
        { value: 'signed', label: 'Con signo' },
      ]}
      testIdPrefix="pbr-curvature-mode"
      onChange={mode => onPatch({ mode })}
    />

    <FilterSliderField
      label="Radio de análisis"
      value={data.radius}
      min={1}
      max={16}
      unit="px"
      testId="pbr-curvature-radius"
      onChange={radius => onPatch({ radius })}
    />

    <FilterSliderField
      label="Intensidad"
      value={data.intensity}
      min={0.2}
      max={10}
      step={0.1}
      precision={1}
      testId="pbr-curvature-intensity"
      onChange={intensity => onPatch({ intensity })}
    />

    <div className="grid grid-cols-2 gap-2">
      <FilterSliderField
        label="Peso convexo (cresta)"
        value={data.convexWeight}
        min={0}
        max={200}
        unit="%"
        onChange={convexWeight => onPatch({ convexWeight })}
      />
      <FilterSliderField
        label="Peso cóncavo (grieta)"
        value={data.concaveWeight}
        min={0}
        max={200}
        unit="%"
        onChange={concaveWeight => onPatch({ concaveWeight })}
      />
    </div>

    <FilterSliderField
      label="Contraste"
      value={data.contrast}
      min={-50}
      max={100}
      unit="%"
      onChange={contrast => onPatch({ contrast })}
    />

    <FilterSliderField
      label="Suavizado"
      value={data.smoothing}
      min={0}
      max={16}
      step={0.5}
      precision={1}
      unit="px"
      onChange={smoothing => onPatch({ smoothing })}
    />

    <FilterSliderField
      label="Umbral de ruido"
      value={data.threshold}
      min={0}
      max={50}
      unit="%"
      onChange={threshold => onPatch({ threshold })}
    />

    <label className="flex items-center gap-2 text-[11px] text-neutral-300 cursor-pointer">
      <input
        type="checkbox"
        data-testid="pbr-curvature-invert"
        checked={data.invert}
        onChange={e => onPatch({ invert: e.target.checked })}
        className="accent-[var(--camaleon-accent)]"
      />
      <span>Invertir curvatura</span>
    </label>

    <FilterSegmentedControl<TechnicalEdgeMode>
      label="Tratamiento de bordes"
      value={data.edgeMode}
      options={TECHNICAL_EDGE_OPTIONS}
      testIdPrefix="pbr-curvature-edge"
      onChange={edgeMode => onPatch({ edgeMode })}
    />

    <FilterSegmentedControl<'8' | '16'>
      label="Precisión de almacenamiento"
      value={String(data.bitDepth) as '8' | '16'}
      options={BIT_DEPTH_OPTIONS}
      testIdPrefix="pbr-curvature-bits"
      onChange={b => onPatch({ bitDepth: (Number(b) === 16 ? 16 : 8) as TechnicalBitDepth })}
    />
  </div>
);

const SeamlessTextureFields: React.FC<{
  data: SeamlessTextureData;
  onPatch: (p: Partial<SeamlessTextureData>) => void;
  availableLayers?: Layer[];
  activeLayerId?: string;
}> = ({ data, onPatch, availableLayers, activeLayerId }) => (
  <div className="space-y-3">
    <SourceLayerSelector
      label="Capa fuente"
      value={data.sourceLayerId}
      availableLayers={availableLayers}
      activeLayerId={activeLayerId}
      testId="pbr-seamless-source-layer"
      onChange={sourceLayerId => onPatch({ sourceLayerId })}
    />

    <div className="space-y-1">
      <div className="text-[11px] text-neutral-300 font-medium">Método de tileado</div>
      <select
        aria-label="Método de tileado"
        data-testid="pbr-seamless-mode"
        value={data.mode}
        onChange={e => onPatch({ mode: e.target.value as SeamlessMode })}
        className="w-full px-2 py-1.5 rounded bg-neutral-900 border border-neutral-700 text-[11px] text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
      >
        <option value="smart-edge-blend">Fusión inteligente de bordes</option>
        <option value="offset-repair">Desplazamiento Offset + Reparación</option>
        <option value="mirror-symmetry">Simetría en espejo (Tile perfecto)</option>
        <option value="frequency-seam-fix">Separación de frecuencias sin costuras</option>
      </select>
    </div>

    <div className="grid grid-cols-2 gap-2">
      <FilterSliderField
        label="Desfase X"
        value={data.offsetX}
        min={-100}
        max={100}
        unit="%"
        testId="pbr-seamless-ox"
        onChange={offsetX => onPatch({ offsetX })}
      />
      <FilterSliderField
        label="Desfase Y"
        value={data.offsetY}
        min={-100}
        max={100}
        unit="%"
        testId="pbr-seamless-oy"
        onChange={offsetY => onPatch({ offsetY })}
      />
    </div>

    <FilterSliderField
      label="Ancho de fusión"
      value={data.blendWidth}
      min={2}
      max={50}
      unit="%"
      testId="pbr-seamless-blend"
      onChange={blendWidth => onPatch({ blendWidth })}
    />

    <FilterSliderField
      label="Suavidad de transición"
      value={data.softness}
      min={0}
      max={100}
      unit="%"
      onChange={softness => onPatch({ softness })}
    />

    <FilterSliderField
      label="Preservación de detalles"
      value={data.detailPreservation}
      min={0}
      max={100}
      unit="%"
      onChange={detailPreservation => onPatch({ detailPreservation })}
    />

    <FilterSliderField
      label="Ecualización de luminancia"
      value={data.luminanceEqualization}
      min={0}
      max={100}
      unit="%"
      onChange={luminanceEqualization => onPatch({ luminanceEqualization })}
    />

    <FilterSliderField
      label="Escala de patrón"
      value={data.patternScale}
      min={0.25}
      max={4}
      step={0.05}
      precision={2}
      unit="×"
      onChange={patternScale => onPatch({ patternScale })}
    />

    <div className="grid grid-cols-2 gap-2 text-[11px]">
      <label className="flex items-center gap-1.5 text-neutral-300 cursor-pointer">
        <input
          type="checkbox"
          data-testid="pbr-seamless-tile-h"
          checked={data.tileHorizontal}
          onChange={e => onPatch({ tileHorizontal: e.target.checked })}
          className="accent-[var(--camaleon-accent)]"
        />
        <span>Tile Horizontal</span>
      </label>
      <label className="flex items-center gap-1.5 text-neutral-300 cursor-pointer">
        <input
          type="checkbox"
          data-testid="pbr-seamless-tile-v"
          checked={data.tileVertical}
          onChange={e => onPatch({ tileVertical: e.target.checked })}
          className="accent-[var(--camaleon-accent)]"
        />
        <span>Tile Vertical</span>
      </label>
    </div>

    {/* Visual-only 3x3 mosaic + seam guides */}
    <div className="p-2.5 rounded-lg bg-neutral-950/70 border border-neutral-800 space-y-2">
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-cyan-300">
        <Grid3x3 className="w-3.5 h-3.5" />
        <span>Inspección de repetición (solo lienzo)</span>
      </div>
      <div className="grid grid-cols-2 gap-2 text-[11px]">
        <label className="flex items-center gap-1.5 text-neutral-300 cursor-pointer">
          <input
            type="checkbox"
            data-testid="pbr-seamless-preview-3x3"
            checked={Boolean(data.preview3x3)}
            onChange={e => onPatch({ preview3x3: e.target.checked })}
            className="accent-[var(--camaleon-accent)]"
          />
          <span>Vista mosaico 3×3</span>
        </label>
        <label className="flex items-center gap-1.5 text-neutral-300 cursor-pointer">
          <input
            type="checkbox"
            data-testid="pbr-seamless-seam-guides"
            checked={Boolean(data.showSeamGuides)}
            onChange={e => onPatch({ showSeamGuides: e.target.checked })}
            className="accent-[var(--camaleon-accent)]"
          />
          <span>Guías de unión</span>
        </label>
      </div>
      <p className="text-[11px] text-neutral-400">
        La cuadrícula 3×3 y las guías no se hornean al aplicar o exportar el tile 1×1.
      </p>
    </div>
  </div>
);

function findLayerIdByRoleOrName(
  layers: Layer[] | undefined,
  activeLayerId: string | undefined,
  roles: string[],
  keywords: string[]
): string | null {
  if (!layers) return null;
  const candidates = getCompatibleSourceLayers(layers, activeLayerId);
  for (const r of roles) {
    const found = candidates.find(l => l.technicalMapMeta?.role === r);
    if (found) return found.id;
  }
  for (const kw of keywords) {
    const found = candidates.find(l => l.name.toLowerCase().includes(kw));
    if (found) return found.id;
  }
  return null;
}

const ChannelPackingFields: React.FC<{
  data: ChannelPackingData;
  onPatch: (p: Partial<ChannelPackingData>) => void;
  availableLayers?: Layer[];
  activeLayerId?: string;
}> = ({ data, onPatch, availableLayers, activeLayerId }) => {
  const candidates = useMemo(
    () => getCompatibleSourceLayers(availableLayers, activeLayerId),
    [availableLayers, activeLayerId]
  );

  const applyPreset = (preset: ChannelPackPreset) => {
    if (preset === 'custom') {
      onPatch({ preset });
      return;
    }
    const aoId = findLayerIdByRoleOrName(availableLayers, activeLayerId, ['ao'], ['ao', 'oclusion', 'occlusion']);
    const roughId = findLayerIdByRoleOrName(availableLayers, activeLayerId, ['roughness'], ['rough', 'rugos', 'gloss']);
    const heightId = findLayerIdByRoleOrName(availableLayers, activeLayerId, ['height'], ['height', 'altura', 'disp']);
    const metalId = findLayerIdByRoleOrName(availableLayers, activeLayerId, [], ['metal', 'metallic']);

    const routeFor = (
      layerId: string | null,
      fallbackCh: SourceChannelPick,
      constantVal: number,
      invert = false
    ): ChannelRouteConfig => ({
      kind: layerId ? 'layer' : 'constant',
      layerId,
      sourceChannel: layerId ? 'luminance' : fallbackCh,
      constantValue: constantVal,
      invert,
      minOut: 0,
      maxOut: 1,
    });

    if (preset === 'orm' || preset === 'unreal-orm') {
      onPatch({
        preset,
        r: routeFor(aoId, 'r', 1),
        g: routeFor(roughId, 'g', 0.5),
        b: routeFor(metalId, 'b', 0),
        a: { kind: 'constant', layerId: null, sourceChannel: 'a', constantValue: 1, invert: false, minOut: 0, maxOut: 1 },
      });
    } else if (preset === 'rma') {
      onPatch({
        preset,
        r: routeFor(roughId, 'r', 0.5),
        g: routeFor(metalId, 'g', 0),
        b: routeFor(aoId, 'b', 1),
        a: { kind: 'constant', layerId: null, sourceChannel: 'a', constantValue: 1, invert: false, minOut: 0, maxOut: 1 },
      });
    } else if (preset === 'unity-hdrp') {
      onPatch({
        preset,
        r: routeFor(metalId, 'r', 0),
        g: routeFor(aoId, 'g', 1),
        b: routeFor(heightId, 'b', 0.5),
        a: routeFor(roughId, 'a', 0.5, true), // Smoothness = 1 - Roughness
      });
    }
  };

  const updateChannel = (ch: 'r' | 'g' | 'b' | 'a', updates: Partial<ChannelRouteConfig>) => {
    onPatch({
      preset: 'custom',
      [ch]: { ...data[ch], ...updates },
    } as Partial<ChannelPackingData>);
  };

  const channelMeta: Array<{
    key: 'r' | 'g' | 'b' | 'a';
    title: string;
    badgeClass: string;
    hint: string;
  }> = [
    { key: 'r', title: 'Canal Rojo (R)', badgeClass: 'bg-red-500/20 text-red-300 border-red-500/40', hint: data.preset === 'rma' ? 'Roughness' : data.preset === 'unity-hdrp' ? 'Metallic' : 'AO' },
    { key: 'g', title: 'Canal Verde (G)', badgeClass: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40', hint: data.preset === 'rma' ? 'Metallic' : data.preset === 'unity-hdrp' ? 'AO' : 'Roughness' },
    { key: 'b', title: 'Canal Azul (B)', badgeClass: 'bg-sky-500/20 text-sky-300 border-sky-500/40', hint: data.preset === 'rma' ? 'AO' : data.preset === 'unity-hdrp' ? 'Detail' : 'Metallic' },
    { key: 'a', title: 'Canal Alfa (A)', badgeClass: 'bg-neutral-500/20 text-neutral-200 border-neutral-500/40', hint: data.preset === 'unity-hdrp' ? 'Smoothness' : 'Opacidad / Extra' },
  ];

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <div className="text-[11px] text-neutral-300 font-medium">Plantilla de empaquetado</div>
        <select
          aria-label="Plantilla de empaquetado"
          data-testid="pbr-pack-preset"
          value={data.preset}
          onChange={e => applyPreset(e.target.value as ChannelPackPreset)}
          className="w-full px-2 py-1.5 rounded bg-neutral-900 border border-neutral-700 text-[11px] text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
        >
          <option value="orm">ORM (R: AO · G: Roughness · B: Metallic)</option>
          <option value="rma">RMA (R: Roughness · G: Metallic · B: AO)</option>
          <option value="unreal-orm">Unreal Engine (ORM estándar)</option>
          <option value="unity-hdrp">Unity HDRP (Metal / AO / Detail / Smoothness)</option>
          <option value="custom">Personalizado</option>
        </select>
      </div>

      {/* Visual-only Channel Solo Inspector */}
      <div className="p-2 rounded-lg bg-neutral-950/70 border border-neutral-800 space-y-1.5">
        <div className="flex items-center gap-1.5 text-[11px] text-neutral-300 font-medium">
          <Eye className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
          <span>Inspector individual de canal (solo vista previa)</span>
        </div>
        <div className="grid grid-cols-6 gap-1">
          {(['rgba', 'rgb', 'r', 'g', 'b', 'a'] as ChannelPreviewMode[]).map(mode => (
            <button
              key={mode}
              type="button"
              data-testid={`pbr-pack-preview-${mode}`}
              onClick={() => onPatch({ previewChannel: mode })}
              className={`py-1 rounded text-[11px] font-mono uppercase border transition cursor-pointer ${
                data.previewChannel === mode
                  ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-bold'
                  : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      {/* Per-Channel Routing */}
      <div className="space-y-2">
        {channelMeta.map(({ key, title, badgeClass, hint }) => {
          const route = data[key];
          const hasMissingTarget =
            (route.kind === 'layer' || route.kind === 'mask') &&
            (!route.layerId || !candidates.some(c => c.id === route.layerId));

          return (
            <div
              key={key}
              data-testid={`pbr-pack-route-${key}`}
              className="p-2 rounded-lg bg-neutral-950/60 border border-neutral-800 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <span className={`px-1.5 py-0.5 rounded border text-[11px] font-semibold ${badgeClass}`}>
                  {title}
                </span>
                <span className="text-[11px] text-neutral-400">{hint}</span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <select
                  aria-label={`Origen ${title}`}
                  data-testid={`pbr-pack-${key}-kind`}
                  value={route.kind}
                  onChange={e =>
                    updateChannel(key, {
                      kind: e.target.value as ChannelSourceKind,
                      layerId:
                        e.target.value === 'layer' || e.target.value === 'mask'
                          ? route.layerId || candidates[0]?.id || null
                          : null,
                    })
                  }
                  className="px-2 py-1 rounded bg-neutral-900 border border-neutral-700 text-[11px] text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
                >
                  <option value="self">Capa actual</option>
                  <option value="layer">Otra capa</option>
                  <option value="mask">Máscara de capa</option>
                  <option value="constant">Valor constante</option>
                </select>

                {route.kind !== 'constant' && route.kind !== 'mask' && (
                  <select
                    aria-label={`Canal origen ${title}`}
                    data-testid={`pbr-pack-${key}-src-ch`}
                    value={route.sourceChannel}
                    onChange={e =>
                      updateChannel(key, { sourceChannel: e.target.value as SourceChannelPick })
                    }
                    className="px-2 py-1 rounded bg-neutral-900 border border-neutral-700 text-[11px] text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
                  >
                    {SOURCE_CHANNEL_OPTIONS.map(o => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                )}

                {route.kind === 'constant' && (
                  <div className="flex items-center gap-2 bg-neutral-900 border border-neutral-700 rounded px-2 py-1">
                    <RangeSlider
                      min={0}
                      max={1}
                      step={0.01}
                      value={route.constantValue}
                      onValueChange={val => updateChannel(key, { constantValue: val })}
                      formatValue={v => v.toFixed(2)}
                      size="sm"
                      aria-label={`Valor constante ${title}`}
                      className="flex-1"
                    />
                    <span className="font-mono text-[11px] text-neutral-300 w-7 text-right shrink-0">
                      {route.constantValue.toFixed(2)}
                    </span>
                  </div>
                )}
              </div>

              {(route.kind === 'layer' || route.kind === 'mask') && (
                <div className="space-y-1">
                  <select
                    aria-label={`Capa fuente ${title}`}
                    data-testid={`pbr-pack-${key}-layer`}
                    value={route.layerId || ''}
                    onChange={e => updateChannel(key, { layerId: e.target.value || null })}
                    className="w-full px-2 py-1 rounded bg-neutral-900 border border-neutral-700 text-[11px] text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
                  >
                    <option value="">(Seleccionar capa compatible)</option>
                    {candidates.map(l => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                        {getRoleTag(l)}
                        {route.kind === 'mask' && !l.mask ? ' (sin máscara)' : ''}
                      </option>
                    ))}
                  </select>
                  {hasMissingTarget && (
                    <div className="flex items-center gap-1 text-[11px] text-amber-300">
                      <TriangleAlert className="w-3 h-3 shrink-0" />
                      <span>Sin capa enlazada válida: se usará valor de respaldo.</span>
                    </div>
                  )}
                </div>
              )}

              <div className="flex items-center justify-between gap-2 text-[11px] pt-0.5">
                <label className="flex items-center gap-1.5 text-neutral-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={route.invert}
                    onChange={e => updateChannel(key, { invert: e.target.checked })}
                    className="accent-[var(--camaleon-accent)]"
                  />
                  <span>Invertir</span>
                </label>

                <div className="flex items-center gap-1.5 text-neutral-400">
                  <span>Rango:</span>
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step={0.05}
                    aria-label={`Mínimo ${title}`}
                    value={route.minOut}
                    onChange={e =>
                      updateChannel(key, {
                        minOut: Math.max(0, Math.min(1, Number(e.target.value) || 0)),
                      })
                    }
                    className="w-11 px-1 py-0.5 bg-neutral-900 border border-neutral-700 rounded text-white font-mono text-right"
                  />
                  <span>–</span>
                  <input
                    type="number"
                    min={0}
                    max={1}
                    step={0.05}
                    aria-label={`Máximo ${title}`}
                    value={route.maxOut}
                    onChange={e =>
                      updateChannel(key, {
                        maxOut: Math.max(0, Math.min(1, Number(e.target.value) || 1)),
                      })
                    }
                    className="w-11 px-1 py-0.5 bg-neutral-900 border border-neutral-700 rounded text-white font-mono text-right"
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <FilterSegmentedControl<'nearest' | 'bilinear' | 'bicubic'>
        label="Remuestreo si difiere resolución"
        value={data.resampleMode}
        options={[
          { value: 'nearest', label: 'Vecino' },
          { value: 'bilinear', label: 'Bilineal' },
          { value: 'bicubic', label: 'Bicúbico' },
        ]}
        testIdPrefix="pbr-pack-resample"
        onChange={resampleMode => onPatch({ resampleMode })}
      />

      <FilterSegmentedControl<'8' | '16'>
        label="Precisión de almacenamiento"
        value={String(data.bitDepth) as '8' | '16'}
        options={BIT_DEPTH_OPTIONS}
        testIdPrefix="pbr-pack-bits"
        onChange={b => onPatch({ bitDepth: (Number(b) === 16 ? 16 : 8) as TechnicalBitDepth })}
      />
    </div>
  );
};
