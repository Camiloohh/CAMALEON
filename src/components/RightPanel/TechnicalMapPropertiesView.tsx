import React, { useCallback, useEffect, useRef } from 'react';
import { Brush, Link2, RefreshCw } from 'lucide-react';
import type { Layer, TechnicalMapLayerMeta } from '../../types/editor';
import type { ProfessionalFilterData } from '../../filters/types';
import { createDefaultFilterData, getFilterDescriptor } from '../../filters/registry';
import { AdjustmentIcon } from './AdjustmentIcon';
import { FilterToolbarHeader } from './FilterControls/FilterParameterPanel';
import { PbrFilterControls } from './FilterControls/PbrFilterControls';
import { useI18n } from '../../i18n/useI18n';

interface TechnicalMapPropertiesViewProps {
  layer: Layer;
  meta: TechnicalMapLayerMeta;
  availableLayers: Layer[];
  onUpdateTechnicalLayer: (
    layerId: string,
    updates: Partial<TechnicalMapLayerMeta>,
    actionName?: string | null,
    options?: { visualPreviewOnly?: boolean }
  ) => void;
  onForceRecompute: (layerId: string) => void;
  onCommitHistory?: (actionName: string) => void;
}

const ROLE_LABELS: Record<TechnicalMapLayerMeta['role'], string> = {
  normal: 'Normal Map',
  height: 'Height Map',
  roughness: 'Roughness Map',
  ao: 'Ambient Occlusion',
  curvature: 'Curvature Map',
  seamless: 'Seamless Texture',
  packed: 'Channel Packing',
};

function isVisualPreviewOnlyChange(
  prev: ProfessionalFilterData,
  next: ProfessionalFilterData
): boolean {
  if (prev.type !== next.type) return false;
  const stripVisual = (d: ProfessionalFilterData): Record<string, unknown> => {
    const copy: Record<string, unknown> = { ...(d as unknown as Record<string, unknown>) };
    delete copy.lightPreviewEnabled;
    delete copy.lightAzimuthDeg;
    delete copy.lightElevationDeg;
    delete copy.lightIntensity;
    delete copy.reliefPreviewEnabled;
    delete copy.specularPreviewEnabled;
    delete copy.litPreviewEnabled;
    delete copy.preview3x3;
    delete copy.showSeamGuides;
    delete copy.previewChannel;
    return copy;
  };
  return JSON.stringify(stripVisual(prev)) === JSON.stringify(stripVisual(next));
}

export const TechnicalMapPropertiesView: React.FC<TechnicalMapPropertiesViewProps> = ({
  layer,
  meta,
  availableLayers,
  onUpdateTechnicalLayer,
  onForceRecompute,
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

  const roleLabel = ROLE_LABELS[meta.role] || getFilterDescriptor(meta.filterData.type).name;

  const handleFilterChange = (nextData: ProfessionalFilterData) => {
    const visualOnly = isVisualPreviewOnlyChange(meta.filterData, nextData);
    const nextSourceId =
      'sourceLayerId' in nextData ? (nextData.sourceLayerId ?? null) : meta.sourceLayerId ?? null;
    const nextBitDepth =
      'bitDepth' in nextData && nextData.bitDepth === 16 ? 16 : meta.bitDepth;

    if (visualOnly) {
      onUpdateTechnicalLayer(
        layer.id,
        { filterData: nextData },
        null,
        { visualPreviewOnly: true }
      );
      return;
    }

    onUpdateTechnicalLayer(
      layer.id,
      {
        filterData: nextData,
        sourceLayerId: nextSourceId,
        bitDepth: nextBitDepth,
        manuallyEdited: false,
      },
      null
    );

    pendingActionRef.current = `Ajustar ${roleLabel} (${layer.name})`;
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
    const fresh = createDefaultFilterData(meta.filterData.type);
    const preservedSource =
      'sourceLayerId' in fresh && meta.sourceLayerId
        ? { ...fresh, sourceLayerId: meta.sourceLayerId }
        : fresh;
    onUpdateTechnicalLayer(
      layer.id,
      {
        filterData: preservedSource as ProfessionalFilterData,
        manuallyEdited: false,
      },
      `Restablecer ${roleLabel} (${layer.name})`
    );
  };

  const linkedSource = meta.sourceLayerId
    ? availableLayers.find(l => l.id === meta.sourceLayerId)
    : undefined;

  return (
    <div
      data-testid="technical-map-properties-panel"
      className="space-y-3"
      onPointerDownCapture={() => {
        isPointerDownRef.current = true;
      }}
      onPointerUpCapture={() => {
        isPointerDownRef.current = false;
        flushPendingCommit();
      }}
      onBlurCapture={() => {
        flushPendingCommit();
      }}
    >
      {/* Header & DAG link status */}
      <div className="bg-neutral-950/75 p-3 rounded-lg border border-cyan-700/40 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-7 h-7 rounded-md bg-neutral-900 border border-neutral-800 flex items-center justify-center shrink-0">
              <AdjustmentIcon type={meta.filterData.type} className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="font-semibold text-neutral-100 text-xs truncate">{roleLabel}</div>
              <div className="text-[11px] text-cyan-300/90 font-mono truncate">
                {tr('Capa técnica vinculada', 'Linked technical layer')}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span className="px-1.5 py-0.5 rounded bg-neutral-900 border border-neutral-700 text-[11px] font-mono text-[var(--camaleon-accent)]">
              {meta.bitDepth}-bit
            </span>
            <span className="px-1.5 py-0.5 rounded bg-neutral-900 border border-neutral-700 text-[11px] font-mono text-neutral-300">
              {meta.isNonColorData ? tr('No-Color', 'Non-Color') : 'sRGB'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-900 border border-neutral-800 text-neutral-300">
            <Link2 className="w-3 h-3 text-[var(--camaleon-accent)]" />
            <span>
              {linkedSource
                ? tr(`Fuente: ${linkedSource.name}`, `Source: ${linkedSource.name}`)
                : tr('Sin capa fuente externa', 'No external source layer')}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-900 border border-neutral-800 text-neutral-400">
            <Brush className="w-3 h-3 text-cyan-400" />
            <span>{tr('Pintable en lienzo', 'Paintable on canvas')}</span>
          </span>
          {meta.manuallyEdited && (
            <span className="px-1.5 py-0.5 rounded bg-amber-950/60 border border-amber-700/50 text-amber-200">
              {tr('Editada manualmente', 'Manually edited')}
            </span>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-neutral-800/80">
          <label className="flex items-center gap-1.5 text-[11px] text-neutral-300 cursor-pointer">
            <input
              type="checkbox"
              data-testid="tech-auto-update-toggle"
              checked={meta.autoUpdate}
              onChange={e =>
                onUpdateTechnicalLayer(
                  layer.id,
                  { autoUpdate: e.target.checked },
                  `Auto-actualización (${layer.name})`
                )
              }
              className="accent-[var(--camaleon-accent)]"
            />
            <span>{tr('Auto-actualizar desde fuente', 'Auto-update from source')}</span>
          </label>

          <button
            type="button"
            data-testid="tech-force-recompute-btn"
            onClick={() => onForceRecompute(layer.id)}
            className="px-2 py-1 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-[11px] text-neutral-200 hover:text-white flex items-center gap-1 transition cursor-pointer shrink-0"
            title={tr(
              'Recalcular el mapa técnico desde su capa fuente',
              'Recompute the technical map from its source layer'
            )}
          >
            <RefreshCw className="w-3 h-3 text-[var(--camaleon-accent)]" />
            <span>{tr('Recalcular', 'Recompute')}</span>
          </button>
        </div>
      </div>

      {/* Parameter Editor */}
      <div className="bg-neutral-950/60 p-3 rounded-lg border border-neutral-800 space-y-3">
        <FilterToolbarHeader
          filterType={meta.filterData.type}
          data={meta.filterData}
          onApplyPreset={preset => handleFilterChange(preset)}
          onReset={handleReset}
        />

        <PbrFilterControls
          data={meta.filterData}
          onChange={handleFilterChange}
          availableLayers={availableLayers}
          activeLayerId={layer.id}
        />
      </div>
    </div>
  );
};
