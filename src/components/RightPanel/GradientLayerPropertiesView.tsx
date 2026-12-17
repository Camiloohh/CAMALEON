import { gradientEnd, gradientVector, hasGradientAspect, rotateGradient } from '../../utils/gradientEditing';
import { GradientField } from './GradientField';
import React from 'react';
import { Layers, RotateCcw, Sparkles } from 'lucide-react';
import type { Layer } from '../../types/editor';
import type {
  GradientLayerData,
  GradientPreset,
  GradientShapeType,
} from '../../types/gradient';
import {
  GRADIENT_SHAPE_LABELS,
  clampNum,
  createDefaultGradientData,
} from '../../utils/gradientEngine';
import { GradientEditorControl } from './GradientEditorControl';
import { RangeSlider } from '../Common/RangeSlider';
import { StyledSelect, StyledSelectOption } from '../Common/StyledSelect';

interface GradientLayerPropertiesViewProps {
  layer: Layer;
  locked: boolean;
  docWidth: number;
  docHeight: number;
  presets: GradientPreset[];
  onUpdateGradient: (
    layerId: string,
    nextData: GradientLayerData,
    opts?: { actionName?: string | null; opacity?: number; blendMode?: Layer['blendMode'] }
  ) => void;
  onSavePreset?: (name: string, data: GradientLayerData) => GradientPreset | void;
  onRenamePreset?: (id: string, newName: string) => void;
  onDuplicatePreset?: (preset: GradientPreset) => GradientPreset | void;
  onDeletePreset?: (id: string) => void;
  onRasterizeLayer?: (layerId: string) => void;
}

const SHAPE_OPTIONS: GradientShapeType[] = [
  'linear',
  'radial',
  'angular',
  'reflected',
  'diamond',
  'star',
  'heart',
  'rectangular',
];

const GRADIENT_SHAPE_SELECT_OPTIONS: ReadonlyArray<StyledSelectOption<GradientShapeType>> =
  SHAPE_OPTIONS.map(s => ({
    value: s,
    label: GRADIENT_SHAPE_LABELS[s],
  }));

export const GradientLayerPropertiesView: React.FC<GradientLayerPropertiesViewProps> = ({
  layer,
  locked,
  docWidth,
  docHeight,
  presets,
  onUpdateGradient,
  onSavePreset,
  onRenamePreset,
  onDuplicatePreset,
  onDeletePreset,
  onRasterizeLayer,
}) => {
  if (!layer.gradientData) return null;
  const data = layer.gradientData;

  const updateData = (next: GradientLayerData, actionName?: string | null) => {
    onUpdateGradient(layer.id, next, { actionName });
  };

  const end = gradientEnd(data);
  const coordinates = [
    ['Inicio X', data.centerX], ['Inicio Y', data.centerY], ['Fin X', end.x], ['Fin Y', end.y],
  ] as const;
  const field = { data, onChange: updateData };

  return (
    <fieldset disabled={locked} className="space-y-3 min-w-0 disabled:opacity-60" data-testid="gradient-layer-properties">
      {/* Header */}
      <div className="flex items-center justify-between bg-neutral-950/70 border border-neutral-800 rounded-lg px-2.5 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-[var(--camaleon-accent)] shrink-0" />
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-neutral-100 truncate">
              Capa de Degradado
            </p>
            <p className="text-[11px] text-neutral-400 truncate">
              {GRADIENT_SHAPE_LABELS[data.shape]} · {data.mode === 'bands' ? `${data.bandCount} bandas` : 'Suave'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() =>
            onUpdateGradient(layer.id, createDefaultGradientData(docWidth, docHeight), {
              actionName: 'Restablecer degradado', opacity: 1, blendMode: 'normal',
            })
          }
          className="flex items-center gap-1 px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 text-[11px] text-neutral-300 hover:text-white border border-neutral-700 shrink-0"
          title="Restablecer degradado a valores por defecto"
        >
          <RotateCcw className="w-3 h-3" />
          <span>Restablecer</span>
        </button>
      </div>

      {/* Shape & Geometry */}
      <div className="bg-neutral-950/60 border border-neutral-800 rounded-lg p-2.5 space-y-2.5">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-[11px] text-neutral-400 mb-1">Forma</label>
            <StyledSelect
              ariaLabel="Forma del degradado"
              testId="gradient-layer-shape-select"
              value={data.shape}
              options={GRADIENT_SHAPE_SELECT_OPTIONS}
              onChange={nextShape =>
                updateData(
                  { ...data, shape: nextShape },
                  `Forma Degradado (${GRADIENT_SHAPE_LABELS[nextShape]})`
                )
              }
              className="w-full"
            />
          </div>

          <div className="flex flex-col justify-end">
            <label className="flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer py-1">
              <input
                type="checkbox"
                checked={data.clipToShape}
                onChange={e =>
                  updateData(
                    { ...data, clipToShape: e.target.checked },
                    'Recortar a forma de degradado'
                  )
                }
                className="accent-[var(--camaleon-accent)]"
              />
              <span>Recortar a forma</span>
            </label>
          </div>
        </div>

        {/* Angle, Scale, Aspect Ratio */}
        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className="block text-[11px] text-neutral-400 mb-0.5">Ángulo (°)</label>
            <GradientField {...field} label="Ángulo de degradado" action="Rotar degradado"
              min={-180} max={360} step={0.1} value={data.angle} update={rotateGradient} />
          </div>
          <div>
            <label className="block text-[11px] text-neutral-400 mb-0.5">Escala (%)</label>
            <GradientField {...field} label="Escala de degradado" action="Escalar degradado"
              min={10} max={500} value={data.scale} update={(base, scale) => ({ ...base, scale })} />
          </div>
          {hasGradientAspect(data) && (
            <div>
              <label className="block text-[11px] text-neutral-400 mb-0.5">Proporción</label>
              <GradientField {...field} label="Proporción de degradado" action="Proporción de degradado"
                min={0.2} max={5} step={0.05} value={data.aspectRatio}
                update={(base, aspectRatio) => ({ ...base, aspectRatio })} />
            </div>
          )}
        </div>

        {/* Shape-specific controls */}
        {data.shape === 'star' && (
          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-neutral-800/80">
            <div>
              <div className="flex justify-between text-[11px] text-neutral-400 mb-0.5">
                <span>Puntas</span>
                <span className="font-mono tabular-nums text-neutral-200">{data.starPoints}</span>
              </div>
              <RangeSlider
                aria-label="Puntas de estrella"
                min={3}
                max={24}
                value={data.starPoints}
                size="sm"
                onChange={e =>
                  updateData(
                    { ...data, starPoints: clampNum(Number(e.target.value), 3, 24) },
                    null
                  )
                }
                onValueCommit={() => updateData({ ...data }, 'Puntas de estrella')}
                className="w-full"
              />
            </div>
            <div>
              <div className="flex justify-between text-[11px] text-neutral-400 mb-0.5">
                <span>Radio int.</span>
                <span className="font-mono tabular-nums text-neutral-200">
                  {Math.round(data.starInnerRatio * 100)}%
                </span>
              </div>
              <RangeSlider
                aria-label="Radio interior de estrella"
                min={15}
                max={90}
                value={Math.round(data.starInnerRatio * 100)}
                unit="%"
                size="sm"
                onChange={e =>
                  updateData(
                    { ...data, starInnerRatio: clampNum(Number(e.target.value) / 100, 0.15, 0.9) },
                    null
                  )
                }
                onValueCommit={() => updateData({ ...data }, 'Radio interior de estrella')}
                className="w-full"
              />
            </div>
          </div>
        )}

        {data.shape === 'rectangular' && (
          <div className="pt-1 border-t border-neutral-800/80">
            <div className="flex justify-between text-[11px] text-neutral-400 mb-0.5">
              <span>Redondeo esquinas</span>
              <span className="font-mono tabular-nums text-neutral-200">
                {Math.round(data.rectCornerRadius)}%
              </span>
            </div>
            <RangeSlider
              aria-label="Redondeo de esquinas"
              min={0}
              max={100}
              value={Math.round(data.rectCornerRadius)}
              unit="%"
              size="sm"
              onChange={e =>
                updateData(
                  { ...data, rectCornerRadius: clampNum(Number(e.target.value), 0, 100) },
                  null
                )
              }
              onValueCommit={() => updateData({ ...data }, 'Redondeo de esquinas')}
              className="w-full"
            />
          </div>
        )}

        {/* Coordinates */}
        <div className="grid grid-cols-4 gap-1.5 pt-1 border-t border-neutral-800/80">
          {coordinates.map(([label, value], i) => (
            <div key={label}>
              <label className="block text-[11px] text-neutral-500">{label}</label>
              <GradientField {...field} label={label} action="Posición de degradado"
                value={Math.round(value * 10) / 10} step={0.1} min={-1_000_000} max={1_000_000}
                update={(base, n) => {
                  const point = gradientEnd(base);
                  return gradientVector(base, i === 0 ? n : base.centerX, i === 1 ? n : base.centerY,
                    i === 2 ? n : point.x, i === 3 ? n : point.y);
                }} />
            </div>
          ))}
        </div>
      </div>

      {/* Color, Opacity & Preset Editor */}
      <GradientEditorControl
        data={data}
        onChange={updateData}
        presets={presets}
        onSavePreset={onSavePreset}
        onRenamePreset={onRenamePreset}
        onDuplicatePreset={onDuplicatePreset}
        onDeletePreset={onDeletePreset}
      />

      {/* Footer Actions */}
      {onRasterizeLayer && (
        <button
          type="button"
          onClick={() => onRasterizeLayer(layer.id)}
          className="w-full py-1.5 rounded-md bg-neutral-800 hover:bg-neutral-700 text-neutral-200 hover:text-white text-[11px] font-medium border border-neutral-700 flex items-center justify-center gap-1.5 transition"
        >
          <Layers className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
          <span>Rasterizar capa de degradado</span>
        </button>
      )}
    </fieldset>
  );
};
