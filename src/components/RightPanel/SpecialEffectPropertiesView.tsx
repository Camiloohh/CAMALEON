import React, { useCallback, useEffect, useRef } from 'react';
import { Sparkles, SquareDot, Sun } from 'lucide-react';
import type { Layer, SpecialEffectLayerMeta } from '../../types/editor';
import type { GlassmorphismData, LensFlareData, ProfessionalFilterData } from '../../filters/types';
import { createDefaultFilterData } from '../../filters/registry';
import { FilterToolbarHeader } from './FilterControls/FilterParameterPanel';
import { CreativeFilterControls } from './FilterControls/CreativeFilterControls';
import { useI18n } from '../../i18n/useI18n';

interface SpecialEffectPropertiesViewProps {
  layer: Layer;
  meta: SpecialEffectLayerMeta;
  availableLayers: Layer[];
  onUpdateSpecialEffectLayer: (
    layerId: string,
    nextData: LensFlareData | GlassmorphismData,
    actionName?: string | null
  ) => void;
  onLocateBrightestFlare?: () => { centerX: number; centerY: number } | null;
  onCommitHistory?: (actionName: string) => void;
}

export const SpecialEffectPropertiesView: React.FC<SpecialEffectPropertiesViewProps> = ({
  layer,
  meta,
  availableLayers,
  onUpdateSpecialEffectLayer,
  onLocateBrightestFlare,
  onCommitHistory,
}) => {
  const { tr } = useI18n();
  const pendingActionRef = useRef<string | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const isPointerDownRef = useRef(false);

  const flushPendingCommit = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (pendingActionRef.current) {
      const action = pendingActionRef.current;
      pendingActionRef.current = null;
      onCommitHistory?.(action);
    }
  }, [onCommitHistory]);

  useEffect(() => {
    const onRelease = () => {
      if (isPointerDownRef.current) {
        isPointerDownRef.current = false;
        flushPendingCommit();
      }
    };
    window.addEventListener('pointerup', onRelease);
    window.addEventListener('mouseup', onRelease);
    return () => {
      window.removeEventListener('pointerup', onRelease);
      window.removeEventListener('mouseup', onRelease);
      flushPendingCommit();
    };
  }, [layer.id, flushPendingCommit]);

  const title =
    meta.kind === 'lens-flare'
      ? tr('Capa Especial · Lens Flare', 'Special Layer · Lens Flare')
      : tr('Capa Especial · Glassmorphism', 'Special Layer · Glassmorphism');

  const handleDataChange = (nextData: ProfessionalFilterData) => {
    if (nextData.type !== meta.kind) return;
    onUpdateSpecialEffectLayer(layer.id, nextData as LensFlareData | GlassmorphismData, null);
    pendingActionRef.current = `Ajustar ${title}`;
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
    }
    if (!isPointerDownRef.current) {
      settleTimerRef.current = window.setTimeout(() => {
        flushPendingCommit();
      }, 280);
    }
  };

  const handleReset = () => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    pendingActionRef.current = null;
    const fresh = createDefaultFilterData(meta.kind) as LensFlareData | GlassmorphismData;
    onUpdateSpecialEffectLayer(layer.id, fresh, `Restablecer ${title}`);
  };

  return (
    <div
      data-testid="special-effect-properties-panel"
      className="space-y-3"
      onPointerDownCapture={() => {
        isPointerDownRef.current = true;
      }}
      onPointerUpCapture={() => {
        isPointerDownRef.current = false;
        flushPendingCommit();
      }}
      onBlurCapture={flushPendingCommit}
    >
      <div className="bg-neutral-950/75 p-3 rounded-lg border border-sky-700/40 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-6 h-6 rounded-md bg-neutral-900 border border-neutral-800 flex items-center justify-center shrink-0">
              {meta.kind === 'lens-flare' ? (
                <Sun className="w-3.5 h-3.5 text-yellow-300" />
              ) : (
                <SquareDot className="w-3.5 h-3.5 text-sky-300" />
              )}
            </div>
            <div className="min-w-0">
              <div className="font-semibold text-neutral-100 text-xs truncate">{title}</div>
              <div className="text-[11px] text-sky-300/90 font-mono truncate">{layer.name}</div>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-sky-950/60 border border-sky-600/40 text-[11px] font-mono text-sky-200 shrink-0">
            <Sparkles className="w-2.5 h-2.5" />
            Live
          </span>
        </div>

        <p className="text-[11px] text-neutral-400 leading-relaxed">
          {meta.kind === 'lens-flare'
            ? tr(
                'Destello 100% procedural editable directamente sobre el lienzo. Arrastra origen y objetivo para orientar los reflejos.',
                '100% procedural flare editable directly on the canvas. Drag the origin and target to aim reflections.'
              )
            : tr(
                'Tarjeta de cristal esmerilado reactiva al fondo. Mueve, escala o enmascara la capa para desenfocar e iluminar las capas inferiores en vivo.',
                'Backdrop-reactive frosted glass card. Move, scale, or mask the layer to blur and illuminate underlying layers live.'
              )}
        </p>
      </div>

      <div className="bg-neutral-950/60 p-3 rounded-lg border border-neutral-800 space-y-3">
        <FilterToolbarHeader
          filterType={meta.kind}
          data={meta.data}
          onApplyPreset={preset => {
            if (preset.type === meta.kind) {
              onUpdateSpecialEffectLayer(
                layer.id,
                preset as LensFlareData | GlassmorphismData,
                `Aplicar Preset (${title})`
              );
            }
          }}
          onReset={handleReset}
        />
        <CreativeFilterControls
          data={meta.data}
          onChange={handleDataChange}
          availableLayers={availableLayers}
          activeLayerId={layer.id}
          onLocateBrightestFlare={onLocateBrightestFlare}
        />
      </div>
    </div>
  );
};
