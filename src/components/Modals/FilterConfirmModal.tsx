import React, { useEffect, useState } from 'react';
import { AlertTriangle, Component, GripHorizontal, Link2, Sparkles, X } from 'lucide-react';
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
            <h2 className="text-sm font-semibold text-white">{descriptor.name}</h2>
            <p className="text-[11px] text-neutral-400">
              Capa destino: <span className="text-neutral-200 font-medium">{layerName}</span> ({layerType})
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cerrar diálogo de filtro"
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-4 space-y-3.5 text-xs max-h-[64vh] overflow-y-auto">
        {layerType !== 'smart_object' && !isStage2Pbr && !isSpecialLayerFilter && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-950/40 border border-amber-600/40 text-amber-100">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
            <div className="space-y-1 leading-relaxed">
              <p className="font-semibold text-amber-200">
                Esta capa no es un Objeto Inteligente
              </p>
              <p className="text-[11px] text-amber-100/85">
                Puedes convertir la capa a Objeto Inteligente para conservar los parámetros de forma editable (no destructivo) o aplicar el filtro destructivamente sobre los píxeles.
              </p>
            </div>
          </div>
        )}

        {isSpecialLayerFilter && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-sky-950/35 border border-sky-700/40 text-sky-100">
            <Sparkles className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5 leading-relaxed">
              <p className="font-semibold text-sky-200">
                {filterType === 'lens-flare'
                  ? 'Capa especial de destello óptico'
                  : 'Capa especial de cristal Glassmorphism'}
              </p>
              <p className="text-[11px] text-sky-100/85">
                {filterType === 'lens-flare'
                  ? 'Crea una capa especial independiente y 100% editable (puedes arrastrar el origen y objetivo en el lienzo), o aplícalo directamente sobre la capa actual.'
                  : 'Crea una tarjeta de cristal flotante independiente sobre tu escena o aplica Glassmorphism directamente a la capa seleccionada.'}
              </p>
            </div>
          </div>
        )}

        {isStage2Pbr && (
          <div className="flex items-start gap-2.5 p-3 rounded-lg bg-cyan-950/35 border border-cyan-700/40 text-cyan-100">
            <Link2 className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <div className="space-y-0.5 leading-relaxed">
              <p className="font-semibold text-cyan-200">
                Flujo de mapa técnico PBR
              </p>
              <p className="text-[11px] text-cyan-100/85">
                Puedes generar una <strong>capa técnica vinculada</strong> (se recalcula si cambias la fuente y admite pintura directa), añadirlo como Filtro Inteligente o aplicarlo destructivamente.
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
          Cancelar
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
            <span>Aplicar destructivamente</span>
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
                ? 'Añadir Filtro Inteligente'
                : 'Convertir a Objeto Inteligente'}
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
            <span>Crear capa especial editable</span>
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
            <span>Crear capa técnica vinculada (No destructivo)</span>
          </button>
        )}
      </div>
    </DraggableFloatingWindow>
  );
};
