import React, { useRef, useEffect, useCallback, useMemo, useState } from 'react';
import { Layer } from '../../../types/editor';
import {
  ProfessionalFilterData,
  SmartFilterData,
  SmartFilterItem,
  isProfessionalFilterType,
} from '../../../types/adjustments';
import {
  createDefaultSmartFilterData,
  getSmartFilterEffectName,
} from '../../../utils/smartFilterEngine';
import { ProfessionalFilterControls } from '../FilterControls/ProfessionalFilterControls';
import { BrightnessContrastControl } from './BrightnessContrastControl';
import { LevelsControl } from './LevelsControl';
import { CurvesControl } from './CurvesControl';
import { HueSaturationControl } from './HueSaturationControl';
import { ColorBalanceControl } from './ColorBalanceControl';
import { BlackWhiteControl } from './BlackWhiteControl';
import { PhotoFilterControl } from './PhotoFilterControl';
import { InvertControl } from './InvertControl';
import { PosterizeControl } from './PosterizeControl';
import { GradientMapControl } from './GradientFillControl';
import { ThresholdControl } from './ThresholdControl';
import { AdjustmentIcon } from '../AdjustmentIcon';
import { LAYER_BLEND_MODES, BLEND_MODE_GROUPS } from '../LayersHeaderControls';
import { ArrowLeft, Eye, EyeOff, RotateCcw, Trash2 } from 'lucide-react';
import { RangeSlider } from '../../Common/RangeSlider';
import { StyledSelect, StyledSelectOption } from '../../Common/StyledSelect';
import { NumberStepper } from '../../Common/NumberStepper';
import { useI18n } from '../../../i18n/useI18n';
import {
  getLocalizedAdjustmentName,
  getLocalizedBlendGroupTitle,
  getLocalizedBlendModeLabel,
  getLocalizedFilterName,
} from '../../../i18n/domainLabels';

interface SmartFilterPropertiesViewProps {
  layer: Layer;
  filter: SmartFilterItem;
  onUpdateFilter: (
    layerId: string,
    filterId: string,
    updates: Partial<SmartFilterItem>,
    actionName?: string | null
  ) => void;
  onRemoveFilter: (layerId: string, filterId: string) => void;
  onBackToLayer: () => void;
  onCommitHistory?: (actionName: string) => void;
  compareOriginal?: boolean;
  onCompareOriginalChange?: (compare: boolean) => void;
  onOpenCameraRaw?: (layerId:string, filterId:string) => void;
  onOpenLiquifyWorkspace?: (layerId: string, filterId: string) => void;
  availableLayers?: Layer[];
  onLocateBrightestFlare?: () => { centerX: number; centerY: number } | null;
}

export const SmartFilterPropertiesView: React.FC<SmartFilterPropertiesViewProps> = ({
  layer,
  filter,
  onUpdateFilter,
  onRemoveFilter,
  onBackToLayer,
  onCommitHistory,
  compareOriginal = false,
  onCompareOriginalChange,
  onOpenCameraRaw,
  onOpenLiquifyWorkspace,
  availableLayers,
  onLocateBrightestFlare,
}) => {
  const { locale, tr } = useI18n();
  const pendingActionRef = useRef<string | null>(null);
  const commitTimerRef = useRef<number | null>(null);
  const isPointerDownInsideRef = useRef(false);
  const [opacityDraft, setOpacityDraft] = useState(String(Math.round((filter.opacity ?? 1) * 100)));
  const [isEditingOpacity, setIsEditingOpacity] = useState(false);

  const smartFilterBlendOptions = useMemo<ReadonlyArray<StyledSelectOption<string>>>(
    () =>
      LAYER_BLEND_MODES.map(m => {
        const grp = BLEND_MODE_GROUPS.find(g => g.key === m.group);
        return {
          value: m.id,
          label: getLocalizedBlendModeLabel(m.id, m.label, locale),
          group: grp ? getLocalizedBlendGroupTitle(grp.key, grp.title || undefined, locale) : undefined,
        };
      }),
    [locale]
  );

  const opacityPct = Math.max(0, Math.min(100, Math.round((filter.opacity ?? 1) * 100)));

  useEffect(() => {
    if (!isEditingOpacity) {
      setOpacityDraft(String(opacityPct));
    }
  }, [opacityPct, isEditingOpacity]);

  const flushPendingCommit = useCallback(() => {
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    if (pendingActionRef.current) {
      const action = pendingActionRef.current;
      pendingActionRef.current = null;
      onCommitHistory?.(action);
    }
  }, [onCommitHistory]);

  useEffect(() => {
    const handleWindowRelease = () => {
      if (isPointerDownInsideRef.current) {
        isPointerDownInsideRef.current = false;
        flushPendingCommit();
      }
    };
    window.addEventListener('pointerup', handleWindowRelease);
    window.addEventListener('mouseup', handleWindowRelease);
    return () => {
      window.removeEventListener('pointerup', handleWindowRelease);
      window.removeEventListener('mouseup', handleWindowRelease);
      flushPendingCommit();
    };
  }, [layer.id, filter.id, flushPendingCommit]);

  const displayName = filter.name || getSmartFilterEffectName(filter.type);
  const localizedDisplayName = filter.name
    ? filter.name
    : isProfessionalFilterType(filter.type)
    ? getLocalizedFilterName(filter.type, displayName, locale)
    : getLocalizedAdjustmentName(filter.type, locale);
  const data = filter.data;

  const handleDataChange = (updates: any) => {
    const updatedData = (
      isProfessionalFilterType(data.type) ? updates : { ...data, ...updates }
    ) as SmartFilterData;
    onUpdateFilter(layer.id, filter.id, { data: updatedData }, null);

    pendingActionRef.current = `Ajustar Filtro Inteligente (${displayName})`;
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
    }
    if (!isPointerDownInsideRef.current) {
      commitTimerRef.current = window.setTimeout(() => {
        flushPendingCommit();
      }, 250);
    }
  };

  const handleReset = () => {
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    pendingActionRef.current = null;
    const fresh = createDefaultSmartFilterData(filter.type);
    onUpdateFilter(
      layer.id,
      filter.id,
      { data: fresh, opacity: 1, blendMode: 'normal' },
      `Restablecer Filtro Inteligente (${displayName})`
    );
  };

  return (
    <div
      data-testid="smart-filter-properties-panel"
      className="space-y-3"
      onPointerDownCapture={() => {
        isPointerDownInsideRef.current = true;
      }}
      onPointerUpCapture={() => {
        isPointerDownInsideRef.current = false;
        flushPendingCommit();
      }}
      onBlurCapture={() => {
        flushPendingCommit();
      }}
    >
      {/* Filter Header */}
      <div className="bg-neutral-950/75 p-3 rounded-lg border border-purple-700/40 space-y-2.5">
        <div className="flex items-center justify-between gap-2 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={onBackToLayer}
              title={tr('Volver a propiedades de la capa', 'Back to layer properties')}
              aria-label={tr('Volver a propiedades de la capa', 'Back to layer properties')}
              className="p-1 rounded bg-neutral-900 hover:bg-neutral-800 text-neutral-400 hover:text-white border border-neutral-800 transition shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
            <div className="w-6 h-6 rounded-md bg-neutral-900 border border-neutral-800 flex items-center justify-center shrink-0">
              <AdjustmentIcon type={filter.type} className="w-3.5 h-3.5" />
            </div>
            <div className="min-w-0 flex-1 overflow-hidden">
              <div className="font-semibold text-neutral-100 text-xs truncate">{localizedDisplayName}</div>
              <div
                className="text-[11px] text-purple-300/90 font-mono truncate"
                title={`${tr('Filtro inteligente', 'Smart Filter')} · ${layer.name}`}
              >
                {tr('Filtro', 'Filter')} · {layer.name}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              data-testid="smart-filter-props-toggle-enabled"
              onClick={() =>
                onUpdateFilter(layer.id, filter.id, { enabled: !filter.enabled })
              }
              title={filter.enabled ? tr('Desactivar filtro', 'Disable filter') : tr('Activar filtro', 'Enable filter')}
              aria-label={
                filter.enabled
                  ? tr('Desactivar filtro inteligente', 'Disable smart filter')
                  : tr('Activar filtro inteligente', 'Enable smart filter')
              }
              className={`p-1.5 rounded border transition ${
                filter.enabled
                  ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/40 text-[var(--camaleon-accent)]'
                  : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-white'
              }`}
            >
              {filter.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            </button>

            <button
              type="button"
              data-testid="smart-filter-props-reset"
              onClick={handleReset}
              title={tr('Restablecer filtro inteligente', 'Reset smart filter')}
              aria-label={tr('Restablecer filtro inteligente', 'Reset smart filter')}
              className="p-1.5 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white border border-neutral-700 transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              data-testid="smart-filter-props-delete"
              onClick={() => onRemoveFilter(layer.id, filter.id)}
              title={tr('Eliminar filtro inteligente', 'Delete smart filter')}
              aria-label={tr('Eliminar filtro inteligente', 'Delete smart filter')}
              className="p-1.5 rounded bg-neutral-800 hover:bg-red-950/60 text-neutral-400 hover:text-red-300 border border-neutral-700 hover:border-red-800/60 transition"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Photoshop Smart Filter Blending Options (Modo + Opacidad) */}
        <div className="pt-2 border-t border-neutral-800/80 grid grid-cols-1 gap-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="smart-filter-blend-mode" className="text-[11px] text-neutral-300 font-medium shrink-0">
              {tr('Modo de fusión', 'Blend mode')}
            </label>
            <StyledSelect
              id="smart-filter-blend-mode"
              testId="smart-filter-blend-select"
              ariaLabel={tr('Modo de fusión del filtro inteligente', 'Smart filter blend mode')}
              value={filter.blendMode || 'normal'}
              options={smartFilterBlendOptions}
              onChange={val =>
                onUpdateFilter(
                  layer.id,
                  filter.id,
                  { blendMode: val as SmartFilterItem['blendMode'] },
                  `Modo de Fusión (${displayName})`
                )
              }
              className="min-w-[136px]"
            />
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="smart-filter-opacity-slider" className="text-neutral-300 font-medium">
                {tr('Opacidad del filtro', 'Filter opacity')}
              </label>
              <NumberStepper
                size="xs"
                ariaLabel={tr('Opacidad del filtro (%)', 'Filter opacity (%)')}
                dataTestId="smart-filter-opacity-input"
                min={0}
                max={100}
                unit="%"
                value={isEditingOpacity ? opacityDraft : opacityPct}
                onFocus={e => {
                  setIsEditingOpacity(true);
                  setOpacityDraft(String(opacityPct));
                  e.currentTarget.select();
                }}
                onChange={e => {
                  setOpacityDraft(e.target.value);
                  const n = Number(e.target.value);
                  if (e.target.value !== '' && Number.isFinite(n)) {
                    const clamped = Math.max(0, Math.min(100, Math.round(n))) / 100;
                    onUpdateFilter(layer.id, filter.id, { opacity: clamped }, null);
                  }
                }}
                onStep={nextPct => {
                  setIsEditingOpacity(false);
                  const clamped = Math.max(0, Math.min(100, Math.round(nextPct)));
                  onUpdateFilter(
                    layer.id,
                    filter.id,
                    { opacity: clamped / 100 },
                    `Opacidad de Filtro (${displayName})`
                  );
                }}
                onBlur={() => {
                  setIsEditingOpacity(false);
                  const n = Number(opacityDraft);
                  const clampedPct =
                    opacityDraft.trim() === '' || !Number.isFinite(n)
                      ? opacityPct
                      : Math.max(0, Math.min(100, Math.round(n)));
                  onUpdateFilter(
                    layer.id,
                    filter.id,
                    { opacity: clampedPct / 100 },
                    `Opacidad de Filtro (${displayName})`
                  );
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                className="w-[92px]"
              />
            </div>
            <RangeSlider
              id="smart-filter-opacity-slider"
              data-testid="smart-filter-opacity-slider"
              aria-label={tr('Deslizador de opacidad del filtro inteligente', 'Smart filter opacity slider')}
              min={0}
              max={100}
              value={opacityPct}
              unit="%"
              size="sm"
              onValueChange={val => {
                onUpdateFilter(
                  layer.id,
                  filter.id,
                  { opacity: val / 100 },
                  null
                );
                pendingActionRef.current = `Opacidad de Filtro (${displayName})`;
              }}
              onBlur={flushPendingCommit}
            />
          </div>
        </div>
      </div>

      {/* Filter Controls (Professional Stage 1 or Pixel Adjustments) */}
      <div className="bg-neutral-950/60 p-3 rounded-lg border border-neutral-800">
        {data.type === 'camera-raw' ? (
          <button type="button" data-testid="raw-reopen" onClick={()=>onOpenCameraRaw?.(layer.id,filter.id)}
            className="w-full rounded bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] text-xs font-semibold py-2">
            {tr('Editar en Camera Raw', 'Edit in Camera Raw')}
          </button>
        ) : isProfessionalFilterType(data.type) ? (
          <ProfessionalFilterControls
            data={data as ProfessionalFilterData}
            onChange={handleDataChange}
            onReset={handleReset}
            compareOriginal={compareOriginal}
            onCompareOriginalChange={onCompareOriginalChange}
            availableLayers={availableLayers}
            activeLayerId={layer.id}
            onLocateBrightestFlare={onLocateBrightestFlare}
            onOpenLiquifyWorkspace={
              data.type === 'liquify' && onOpenLiquifyWorkspace
                ? () => onOpenLiquifyWorkspace(layer.id, filter.id)
                : undefined
            }
          />
        ) : (
          <>
            {data.type === 'brightness-contrast' && (
              <BrightnessContrastControl data={data} onChange={handleDataChange} onReset={handleReset} />
            )}
            {data.type === 'levels' && (
              <LevelsControl data={data} onChange={handleDataChange} onReset={handleReset} />
            )}
            {data.type === 'curves' && (
              <CurvesControl data={data} onChange={handleDataChange} onReset={handleReset} />
            )}
            {data.type === 'hue-saturation' && (
              <HueSaturationControl data={data} onChange={handleDataChange} onReset={handleReset} />
            )}
            {data.type === 'color-balance' && (
              <ColorBalanceControl data={data} onChange={handleDataChange} onReset={handleReset} />
            )}
            {data.type === 'black-white' && (
              <BlackWhiteControl data={data} onChange={handleDataChange} onReset={handleReset} />
            )}
            {data.type === 'photo-filter' && (
              <PhotoFilterControl data={data} onChange={handleDataChange} onReset={handleReset} />
            )}
            {data.type === 'invert' && (
              <div className="space-y-2">
                <InvertControl data={data} />
                <p className="text-[11px] text-neutral-400">
                  {tr(
                    'Ajusta el modo de fusión y la opacidad arriba o pinta en la Máscara de filtros para controlar dónde se aplica la inversión.',
                    'Adjust the blend mode and opacity above or paint on the Filter Mask to control where the inversion is applied.'
                  )}
                </p>
              </div>
            )}
            {data.type === 'gradient-map' && (
              <GradientMapControl data={data} onChange={handleDataChange} onReset={handleReset} />
            )}
            {data.type === 'posterize' && (
              <PosterizeControl data={data} onChange={handleDataChange} onReset={handleReset} />
            )}
            {data.type === 'threshold' && (
              <ThresholdControl data={data} onChange={handleDataChange} onReset={handleReset} />
            )}
          </>
        )}
      </div>
    </div>
  );
};
