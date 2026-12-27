import React, { useRef, useEffect, useCallback } from 'react';
import { Layer } from '../../../types/editor';
import {
  AdjustmentLayerData,
  createDefaultAdjustmentData,
  getAdjustmentTypeName,
} from '../../../types/adjustments';
import { BrightnessContrastControl } from './BrightnessContrastControl';
import { LevelsControl } from './LevelsControl';
import { CurvesControl } from './CurvesControl';
import { HueSaturationControl } from './HueSaturationControl';
import { ColorBalanceControl } from './ColorBalanceControl';
import { BlackWhiteControl } from './BlackWhiteControl';
import { PhotoFilterControl } from './PhotoFilterControl';
import { InvertControl } from './InvertControl';
import { PosterizeControl } from './PosterizeControl';
import { ThresholdControl } from './ThresholdControl';
import { ColorFillControl } from './ColorFillControl';
import { GradientFillControl, GradientMapControl } from './GradientFillControl';
import { AdjustmentIcon } from '../AdjustmentIcon';
import { CornerDownRight } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';
import { getLocalizedAdjustmentName } from '../../../i18n/domainLabels';

interface Props {
  layer: Layer;
  canClip?: boolean;
  onToggleClippingMask?: (layerId: string) => void;
  onUpdateLayer: (id: string, updates: Partial<Layer>, actionName?: string | null) => void;
  onCommitHistory?: (actionName: string) => void;
}

export const AdjustmentPropertiesView: React.FC<Props> = ({
  layer,
  canClip = false,
  onToggleClippingMask,
  onUpdateLayer,
  onCommitHistory,
}) => {
  const { locale, tr } = useI18n();
  const data = layer.adjustmentData;
  const pendingActionRef = useRef<string | null>(null);
  const commitTimerRef = useRef<number | null>(null);
  const isPointerDownInsideRef = useRef(false);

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

  // Flush any pending commit if user clicks/drags inside and releases outside, or switches layers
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
  }, [layer.id, flushPendingCommit]);

  if (!data) return null;

  const handleDataChange = (updates: any) => {
    const updatedData = { ...data, ...updates } as AdjustmentLayerData;
    onUpdateLayer(layer.id, { adjustmentData: updatedData }, null);

    pendingActionRef.current = `Ajustar ${getAdjustmentTypeName(data.type)}`;
    if (commitTimerRef.current !== null) {
      window.clearTimeout(commitTimerRef.current);
    }
    // Short settle fallback ensures clicks (swatches/checkboxes/selects/arrow keys) commit automatically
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
    const fresh = createDefaultAdjustmentData(data.type);
    onUpdateLayer(layer.id, { adjustmentData: fresh }, `Restablecer ${getAdjustmentTypeName(data.type)}`);
  };

  const isClipped = Boolean(layer.clippingMask);

  return (
    <div
      className="space-y-4"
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
      {/* Header */}
      <div className="bg-neutral-950/70 px-2.5 py-2 rounded-lg border border-neutral-800">
        <div className="flex items-center justify-between gap-1.5 flex-nowrap">
          <div className="flex items-center gap-1.5 min-w-0 flex-1">
            <div className="w-5 h-5 rounded bg-neutral-900 border border-neutral-800 flex items-center justify-center shrink-0">
              <AdjustmentIcon type={data.type} className="w-3 h-3" />
            </div>
            <div className="min-w-0 flex-1">
              <div
                className="font-semibold text-neutral-100 text-[11px] leading-tight truncate"
                title={getLocalizedAdjustmentName(data.type, locale)}
              >
                {getLocalizedAdjustmentName(data.type, locale)}
              </div>
              <div className="text-[11px] leading-tight text-neutral-400 font-mono truncate">
                {tr('Capa de ajuste', 'Adjustment layer')}
              </div>
            </div>
          </div>

          {onToggleClippingMask && (
            <button
              type="button"
              data-testid="adjustment-clipping-toggle"
              disabled={!canClip && !isClipped}
              aria-pressed={isClipped}
              onClick={() => onToggleClippingMask(layer.id)}
              title={
                !canClip && !isClipped
                  ? tr('Necesitas una capa debajo para crear una máscara de recorte (Ctrl+Alt+G)', 'Requires a layer below to create a clipping mask (Ctrl+Alt+G)')
                  : isClipped
                  ? tr('Soltar máscara de recorte (Ctrl+Alt+G)', 'Release clipping mask (Ctrl+Alt+G)')
                  : tr('Recortar este ajuste solo a la capa inferior (Ctrl+Alt+G)', 'Clip this adjustment to the layer below (Ctrl+Alt+G)')
              }
              className={`shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                isClipped
                  ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)]/70 text-[var(--camaleon-accent)] hover:bg-[var(--camaleon-accent)]/30'
                  : 'bg-neutral-900 border-neutral-700/80 text-neutral-200 hover:bg-neutral-800 hover:text-white'
              } disabled:opacity-40 disabled:cursor-not-allowed`}
            >
              <CornerDownRight className="w-3 h-3 shrink-0" />
              <span>
                {isClipped
                  ? tr('Soltar máscara de recorte', 'Release clipping mask')
                  : tr('Crear máscara de recorte', 'Create clipping mask')}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Specific Control */}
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
      {data.type === 'invert' && <InvertControl data={data} />}
      {data.type === 'gradient-map' && (
        <GradientMapControl data={data} onChange={handleDataChange} onReset={handleReset} />
      )}
      {data.type === 'posterize' && (
        <PosterizeControl data={data} onChange={handleDataChange} onReset={handleReset} />
      )}
      {data.type === 'threshold' && (
        <ThresholdControl data={data} onChange={handleDataChange} onReset={handleReset} />
      )}
      {data.type === 'color-fill' && (
        <ColorFillControl data={data} onChange={handleDataChange} />
      )}
      {data.type === 'gradient-fill' && (
        <GradientFillControl data={data} onChange={handleDataChange} onReset={handleReset} />
      )}
    </div>
  );
};
