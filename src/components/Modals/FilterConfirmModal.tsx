import React, { useEffect, useState } from 'react';
import { Component, GripHorizontal, Link2, Sparkles, X } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { Layer } from '../../types/editor';
import { ProfessionalFilterData, ProfessionalFilterType } from '../../filters/types';
import {
  createDefaultFilterData,
  getFilterDescriptor,
  isSpecialEffectLayerFilterType,
  isStage2PbrFilterType,
} from '../../filters/registry';
import { AdjustmentIcon } from '../RightPanel/AdjustmentIcon';
import { ProfessionalFilterControls } from '../RightPanel/FilterControls/ProfessionalFilterControls';
import { useI18n } from '../../i18n/useI18n';
import { getLocalizedFilterName } from '../../i18n/domainLabels';

interface FilterConfirmModalProps {
  isOpen: boolean;
  layerId: string;
  layerName: string;
  layerType: Layer['type'];
  filterType: ProfessionalFilterType;
  availableLayers?: Layer[];
  initialData?: ProfessionalFilterData;
  syncedMotionCenter?: { centerX: number; centerY: number } | null;
  syncedCreativeHandleData?: Partial<ProfessionalFilterData> | null;
  onLocateBrightestFlare?: () => { centerX: number; centerY: number } | null;
  onPreviewChange?: (
    layerId: string,
    data: ProfessionalFilterData | null,
    previewEnabled: boolean,
    compareOriginal: boolean
  ) => void;
  onConfirm: (
    mode: 'smart-object' | 'destructive' | 'linked-layer' | 'special-layer',
    filterType: ProfessionalFilterType,
    layerId: string,
    customData: ProfessionalFilterData
  ) => Promise<void> | void;
  onCancel: () => void;
}

export const FilterConfirmModal: React.FC<FilterConfirmModalProps> = ({
  isOpen,
  layerId,
  layerName,
  layerType,
  filterType,
  availableLayers = [],
  initialData,
  syncedMotionCenter,
  syncedCreativeHandleData,
  onLocateBrightestFlare,
  onPreviewChange,
  onConfirm,
  onCancel,
}) => {
  const { locale, tr } = useI18n();
  const [data, setData] = useState<ProfessionalFilterData>(() =>
    initialData ?? createDefaultFilterData(filterType)
  );
  const [previewEnabled, setPreviewEnabled] = useState(true);
  const [compareOriginal, setCompareOriginal] = useState(false);
  const [isBusy, setIsBusy] = useState(false);

  const isStage2Pbr = isStage2PbrFilterType(filterType);
  const isSpecialLayerFilter = isSpecialEffectLayerFilterType(filterType);

  useEffect(() => {
    if (isOpen) {
      setData(initialData ?? createDefaultFilterData(filterType));
      setPreviewEnabled(true);
      setCompareOriginal(false);
      setIsBusy(false);
    }
  }, [isOpen, filterType, layerId, initialData]);

  useEffect(() => {
    if (!isOpen || !syncedMotionCenter) return;
    setData(prev => {
      if (prev.type !== 'motion-blur') return prev;
      if (
        Math.abs(prev.centerX - syncedMotionCenter.centerX) < 1e-4 &&
        Math.abs(prev.centerY - syncedMotionCenter.centerY) < 1e-4
      ) {
        return prev;
      }
      return {
        ...prev,
        centerX: syncedMotionCenter.centerX,
        centerY: syncedMotionCenter.centerY,
      };
    });
  }, [isOpen, syncedMotionCenter]);

  useEffect(() => {
    if (!isOpen || !syncedCreativeHandleData) return;
    if (syncedCreativeHandleData.type && syncedCreativeHandleData.type !== filterType) return;
    setData(prev => {
      if (prev.type !== filterType) return prev;
      const entries = Object.entries(syncedCreativeHandleData);
      let changed = false;
      for (const [k, v] of entries) {
        if ((prev as unknown as Record<string, unknown>)[k] !== v) {
          changed = true;
          break;
        }
      }
      if (!changed) return prev;
      return { ...prev, ...syncedCreativeHandleData } as ProfessionalFilterData;
    });
  }, [isOpen, filterType, syncedCreativeHandleData]);

  useEffect(() => {
    if (!isOpen || data.type !== filterType) return;
    onPreviewChange?.(layerId, data, previewEnabled, compareOriginal);
  }, [isOpen, filterType, layerId, data, previewEnabled, compareOriginal, onPreviewChange]);

  if (!isOpen) return null;

  const descriptor = getFilterDescriptor(filterType);

  const runConfirm = async (
    mode: 'smart-object' | 'destructive' | 'linked-layer' | 'special-layer'
  ) => {
    setIsBusy(true);
    try {
      await onConfirm(mode, filterType, layerId, data);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[135]"
      maxWidthClass={isStage2Pbr ? 'max-w-xl' : 'max-w-lg'}
      testId="filter-confirm-modal"
      ariaModal
    >
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800 bg-neutral-950/60 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-2.5">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <div className="w-7 h-7 rounded-lg bg-neutral-900 border border-neutral-700 flex items-center justify-center">
            <AdjustmentIcon type={filterType} className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">
              {getLocalizedFilterName(filterType, descriptor.name, locale)}
            </h2>
            <p className="text-[11px] text-neutral-400">
              {tr('Capa destino:', 'Target layer:')} <span className="text-neutral-200 font-medium">{layerName}</span> ({layerType})
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label={tr('Cerrar diálogo de filtro', 'Close filter dialog')}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 space-y-3.5 text-xs max-h-[64vh] overflow-y-auto">
        {isSpecialLayerFilter && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-sky-950/35 border border-sky-700/40 text-sky-100">
            <Sparkles className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5 leading-relaxed">
              <p className="font-semibold text-sky-200">
                {filterType === 'lens-flare'
                  ? tr('Capa especial de destello óptico', 'Special optical lens flare layer')
                  : tr('Capa especial de cristal Glassmorphism', 'Special Glassmorphism glass layer')}
              </p>
              <p className="text-[11px] text-sky-100/85">
                {filterType === 'lens-flare'
                  ? tr(
                      'Crea una capa especial independiente y 100% editable (puedes arrastrar el origen y objetivo en el lienzo), o aplícalo directamente sobre la capa actual.',
                      'Creates an independent, 100% editable special layer (drag source and target handles on the canvas), or apply it directly to the current layer.'
                    )
                  : tr(
                      'Crea una tarjeta de cristal flotante independiente sobre tu escena o aplica Glassmorphism directamente a la capa seleccionada.',
                      'Creates an independent floating glass card over your scene or applies Glassmorphism directly to the selected layer.'
                    )}
              </p>
            </div>
          </div>
        )}

        {isStage2Pbr && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-cyan-950/35 border border-cyan-700/40 text-cyan-100">
            <Link2 className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5 leading-relaxed">
              <p className="font-semibold text-cyan-200">
                {tr('Flujo de mapa técnico PBR', 'PBR technical map workflow')}
              </p>
              <p className="text-[11px] text-cyan-100/85">
                {tr(
                  'Puedes generar una ',
                  'You can create a '
                )}
                <strong>{tr('capa técnica vinculada', 'linked technical layer')}</strong>
                {tr(
                  ' (se recalcula si cambias la fuente y admite pintura directa), añadirlo como Filtro Inteligente o aplicarlo destructivamente.',
                  ' (recomputes when the source changes and supports direct painting), add it as a Smart Filter, or apply it destructively.'
                )}
              </p>
            </div>
          </div>
        )}

        <div className="bg-neutral-950/60 p-3.5 rounded-lg border border-neutral-800">
          <ProfessionalFilterControls
            data={data}
            onChange={setData}
            onReset={() => setData(createDefaultFilterData(filterType))}
            previewEnabled={previewEnabled}
            onTogglePreview={() => setPreviewEnabled(v => !v)}
            compareOriginal={compareOriginal}
            onCompareOriginalChange={setCompareOriginal}
            availableLayers={availableLayers}
            activeLayerId={layerId}
            onLocateBrightestFlare={onLocateBrightestFlare}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 px-4 py-3 border-t border-neutral-800 bg-neutral-950/80">
        <button
          type="button"
          disabled={isBusy}
          onClick={onCancel}
          className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 transition cursor-pointer text-xs"
        >
          {tr('Cancelar', 'Cancel')}
        </button>

        {layerType !== 'smart_object' && layerType !== 'empty' && (
          <button
            type="button"
            disabled={isBusy}
            data-testid="confirm-destructive-filter-btn"
            onClick={() => void runConfirm('destructive')}
            className="px-3.5 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/50 text-amber-200 font-medium flex items-center gap-1.5 transition disabled:opacity-50 cursor-pointer text-xs"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>{tr('Aplicar destructivamente', 'Apply destructively')}</span>
          </button>
        )}

        {layerType !== 'empty' && (
          <button
            type="button"
            disabled={isBusy}
            data-testid="confirm-smart-object-filter-btn"
            onClick={() => void runConfirm('smart-object')}
            className="px-3.5 py-1.5 rounded-lg bg-purple-600/90 hover:bg-purple-500 text-white font-semibold flex items-center gap-1.5 transition shadow-sm disabled:opacity-50 cursor-pointer text-xs"
          >
            <Component className="w-3.5 h-3.5" />
            <span>
              {layerType === 'smart_object'
                ? tr('Añadir Filtro Inteligente', 'Add Smart Filter')
                : tr('Convertir a Objeto Inteligente', 'Convert to Smart Object')}
            </span>
          </button>
        )}

        {isSpecialLayerFilter && (
          <button
            type="button"
            disabled={isBusy}
            data-testid="confirm-special-layer-filter-btn"
            onClick={() => void runConfirm('special-layer')}
            className="px-4 py-1.5 rounded-lg bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-semibold flex items-center gap-1.5 transition shadow-sm disabled:opacity-50 cursor-pointer text-xs"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>{tr('Crear capa especial editable', 'Create editable special layer')}</span>
          </button>
        )}

        {isStage2Pbr && (
          <button
            type="button"
            disabled={isBusy}
            data-testid="confirm-linked-tech-filter-btn"
            onClick={() => void runConfirm('linked-layer')}
            className="px-4 py-1.5 rounded-lg bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-semibold flex items-center gap-1.5 transition shadow-sm disabled:opacity-50 cursor-pointer text-xs"
          >
            <Link2 className="w-3.5 h-3.5" />
            <span>{tr('Crear capa técnica vinculada (No destructivo)', 'Create linked technical layer (Non-destructive)')}</span>
          </button>
        )}
      </div>
    </DraggableFloatingWindow>
  );
};
