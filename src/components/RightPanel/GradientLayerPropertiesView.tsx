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
  docWidth: number;
  docHeight: number;
  presets: GradientPreset[];
  onUpdateGradient: (
    layerId: string,
    nextData: GradientLayerData,
    opts?: { actionName?: string | null }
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

  const handleAngleChange = (deg: number) => {
    const rad = (deg * Math.PI) / 180;
    const len = Math.max(10, Math.hypot(data.endX - data.centerX, data.endY - data.centerY));
    updateData(
      {
        ...data,
        angle: deg,
        endX: Math.round((data.centerX + Math.cos(rad) * len) * 10) / 10,
        endY: Math.round((data.centerY + Math.sin(rad) * len) * 10) / 10,
      },
      null
    );
  };

  return (
    <div className="space-y-3" data-testid="gradient-layer-properties">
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
            updateData(createDefaultGradientData(docWidth, docHeight), 'Restablecer Degradado')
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
            <input
              type="number"
              aria-label="Ángulo de degradado"
              min={-180}
              max={360}
              value={Math.round(data.angle)}
              onChange={e => handleAngleChange(Number(e.target.value))}
              onBlur={() => updateData({ ...data }, 'Rotar Degradado')}
              className="w-full px-1.5 py-1 bg-neutral-900 border border-neutral-700 rounded text-[11px] font-mono tabular-nums text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-neutral-400 mb-0.5">Escala (%)</label>
            <input
              type="number"
              aria-label="Escala de degradado"
              min={10}
              max={500}
              value={Math.round(data.scale)}
              onChange={e =>
                updateData(
                  { ...data, scale: clampNum(Number(e.target.value), 10, 500) },
                  null
                )
              }
              onBlur={() => updateData({ ...data }, 'Escalar Degradado')}
              className="w-full px-1.5 py-1 bg-neutral-900 border border-neutral-700 rounded text-[11px] font-mono tabular-nums text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
          </div>
          <div>
            <label className="block text-[11px] text-neutral-400 mb-0.5">Proporción</label>
            <input
              type="number"
              aria-label="Proporción de degradado"
              min={0.2}
              max={5}
              step={0.05}
              value={Number(data.aspectRatio.toFixed(2))}
              onChange={e =>
                updateData(
                  { ...data, aspectRatio: clampNum(Number(e.target.value), 0.2, 5) },
                  null
                )
              }
              onBlur={() => updateData({ ...data }, 'Proporción Degradado')}
              className="w-full px-1.5 py-1 bg-neutral-900 border border-neutral-700 rounded text-[11px] font-mono tabular-nums text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
          </div>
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
                onPointerUp={() => updateData({ ...data }, 'Puntas de estrella')}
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
                onPointerUp={() => updateData({ ...data }, 'Radio interior de estrella')}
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
              onPointerUp={() => updateData({ ...data }, 'Redondeo de esquinas')}
              className="w-full"
            />
          </div>
        )}

        {/* Coordinates */}
        <div className="grid grid-cols-4 gap-1.5 pt-1 border-t border-neutral-800/80">
          <div>
            <label className="block text-[11px] text-neutral-500">Inicio X</label>
            <input
              type="number"
              value={Math.round(data.centerX)}
              onChange={e =>
                updateData({ ...data, centerX: Number(e.target.value) }, null)
              }
              onBlur={() => updateData({ ...data }, 'Posición de Degradado')}
              className="w-full px-1 py-0.5 bg-neutral-900 border border-neutral-800 rounded text-[11px] font-mono tabular-nums text-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] text-neutral-500">Inicio Y</label>
            <input
              type="number"
              value={Math.round(data.centerY)}
              onChange={e =>
                updateData({ ...data, centerY: Number(e.target.value) }, null)
              }
              onBlur={() => updateData({ ...data }, 'Posición de Degradado')}
              className="w-full px-1 py-0.5 bg-neutral-900 border border-neutral-800 rounded text-[11px] font-mono tabular-nums text-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] text-neutral-500">Fin X</label>
            <input
              type="number"
              value={Math.round(data.endX)}
              onChange={e => updateData({ ...data, endX: Number(e.target.value) }, null)}
              onBlur={() => updateData({ ...data }, 'Posición de Degradado')}
              className="w-full px-1 py-0.5 bg-neutral-900 border border-neutral-800 rounded text-[11px] font-mono tabular-nums text-neutral-200"
            />
          </div>
          <div>
            <label className="block text-[11px] text-neutral-500">Fin Y</label>
            <input
              type="number"
              value={Math.round(data.endY)}
              onChange={e => updateData({ ...data, endY: Number(e.target.value) }, null)}
              onBlur={() => updateData({ ...data }, 'Posición de Degradado')}
              className="w-full px-1 py-0.5 bg-neutral-900 border border-neutral-800 rounded text-[11px] font-mono tabular-nums text-neutral-200"
            />
          </div>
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
    </div>
  );
};
