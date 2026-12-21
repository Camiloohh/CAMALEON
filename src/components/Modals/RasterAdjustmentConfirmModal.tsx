import React, { useState, useEffect, useRef } from 'react';
import { Columns2, Eye, Component, GripHorizontal, Sparkles, X } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { Layer } from '../../types/editor';
import {
  AdjustmentLayerData,
  PixelAdjustmentType,
  createDefaultAdjustmentData,
} from '../../types/adjustments';
import { BrightnessContrastControl } from '../RightPanel/AdjustmentControls/BrightnessContrastControl';
import { LevelsControl } from '../RightPanel/AdjustmentControls/LevelsControl';
import { CurvesControl } from '../RightPanel/AdjustmentControls/CurvesControl';
import { HueSaturationControl } from '../RightPanel/AdjustmentControls/HueSaturationControl';
import { ColorBalanceControl } from '../RightPanel/AdjustmentControls/ColorBalanceControl';
import { BlackWhiteControl } from '../RightPanel/AdjustmentControls/BlackWhiteControl';
import { PhotoFilterControl } from '../RightPanel/AdjustmentControls/PhotoFilterControl';
import { InvertControl } from '../RightPanel/AdjustmentControls/InvertControl';
import { PosterizeControl } from '../RightPanel/AdjustmentControls/PosterizeControl';
import { ThresholdControl } from '../RightPanel/AdjustmentControls/ThresholdControl';
import { AdjustmentIcon } from '../RightPanel/AdjustmentIcon';
import { useI18n } from '../../i18n/useI18n';
import { getLocalizedAdjustmentName } from '../../i18n/domainLabels';

interface RasterAdjustmentConfirmModalProps {
  isOpen: boolean;
  layerId: string;
  layerName: string;
  layerType: Layer['type'];
  adjustmentType: PixelAdjustmentType;
  onPreview: (layerId: string, data: AdjustmentLayerData | null) => void;
  onConfirm: (
    mode: 'smart-object' | 'destructive',
    adjustmentType: PixelAdjustmentType,
    layerId: string,
    customData?: AdjustmentLayerData
  ) => Promise<void> | void;
  onCancel: () => void;
}

export const RasterAdjustmentConfirmModal: React.FC<RasterAdjustmentConfirmModalProps> = ({
  isOpen,
  layerId,
  layerName,
  layerType,
  adjustmentType,
  onPreview,
  onConfirm,
  onCancel,
}) => {
  const { locale, tr } = useI18n();
  const [data, setData] = useState<AdjustmentLayerData>(() =>
    createDefaultAdjustmentData(adjustmentType)
  );
  const [isBusy, setIsBusy] = useState(false);

  const [preview, setPreview] = useState(true);
  const [splitCompare, setSplitCompare] = useState(false);
  const capturingRef = useRef(false);

  useEffect(() => {
    if (capturingRef.current) return;
    onPreview(layerId, isOpen && preview ? data : null);
  }, [data, isOpen, layerId, onPreview, preview]);

  useEffect(() => {
    if (!isOpen || !preview) {
      window.dispatchEvent(new CustomEvent('camaleon-split-compare', { detail: { active: false } }));
      if (!preview && splitCompare) setSplitCompare(false);
    }
  }, [isOpen, preview, splitCompare]);

  useEffect(() => {
    return () => {
      onPreview(layerId, null);
      window.dispatchEvent(new CustomEvent('camaleon-split-compare', { detail: { active: false } }));
    };
  }, [layerId, onPreview]);

  const handleToggleSplit = () => {
    if (splitCompare) {
      setSplitCompare(false);
      window.dispatchEvent(new CustomEvent('camaleon-split-compare', { detail: { active: false } }));
      return;
    }
    capturingRef.current = true;
    onPreview(layerId, null);
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        window.dispatchEvent(new CustomEvent('camaleon-split-compare', { detail: { active: true } }));
        capturingRef.current = false;
        setSplitCompare(true);
        setPreview(true);
        onPreview(layerId, data);
      });
    });
  };

  if (!isOpen) return null;

  const title = getLocalizedAdjustmentName(adjustmentType, locale);

  const handleDataChange = (updates: Partial<AdjustmentLayerData>) => {
    setData(prev => ({ ...prev, ...updates } as AdjustmentLayerData));
  };

  const handleReset = () => {
    setData(createDefaultAdjustmentData(adjustmentType));
  };

  const runConfirm = async (mode: 'smart-object' | 'destructive') => {
    setIsBusy(true);
    try {
      await onConfirm(mode, adjustmentType, layerId, data);
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[135]"
      maxWidthClass="max-w-lg"
      testId="raster-adjustment-confirm-modal"
      ariaModal
    >
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800 bg-neutral-950/60 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-2.5">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <div className="w-7 h-7 rounded-lg bg-neutral-900 border border-neutral-700 flex items-center justify-center">
            <AdjustmentIcon type={adjustmentType} className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">{title}</h2>
            <p className="text-[11px] text-neutral-400">
              <span className="text-neutral-200 font-medium">{layerName}</span>
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label={tr('Cerrar diálogo de ajuste', 'Close adjustment dialog')}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
        <div className="bg-neutral-950/60 p-3.5 rounded-lg border border-neutral-800">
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
          {data.type === 'posterize' && (
            <PosterizeControl data={data} onChange={handleDataChange} onReset={handleReset} />
          )}
          {data.type === 'threshold' && (
            <ThresholdControl data={data} onChange={handleDataChange} onReset={handleReset} />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-neutral-800">
          <div className="mr-auto flex items-center gap-1">
            <button
              type="button"
              aria-pressed={preview}
              data-testid="adjustment-preview"
              disabled={isBusy}
              onClick={() => setPreview(value => !value)}
              className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-neutral-400 hover:text-white aria-pressed:bg-neutral-800 aria-pressed:text-[var(--camaleon-accent)]"
            >
              <Eye className="h-4 w-4" />
              {tr('Vista previa', 'Preview')}
            </button>
            <button
              type="button"
              aria-pressed={splitCompare}
              data-testid="adjustment-split-compare"
              disabled={isBusy}
              onClick={handleToggleSplit}
              title={tr('Comparar Antes / Después con divisor deslizable', 'Compare Before / After with sliding divider')}
              className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-neutral-400 hover:text-white aria-pressed:bg-neutral-800 aria-pressed:text-[var(--camaleon-accent)]"
            >
              <Columns2 className="h-3.5 w-3.5" />
              {tr('Dividida', 'Split')}
            </button>
          </div>
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 transition"
          >
            {tr('Cancelar', 'Cancel')}
          </button>
          {layerType !== 'smart_object' && (
            <button
              type="button"
              disabled={isBusy}
              data-testid="confirm-destructive-adj-btn"
              onClick={() => void runConfirm('destructive')}
              className="px-3.5 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/50 text-amber-200 font-medium flex items-center gap-1.5 transition disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-400" />
              <span>{tr('Aplicar', 'Apply')}</span>
            </button>
          )}
          <button
            type="button"
            disabled={isBusy}
            data-testid="confirm-smart-object-adj-btn"
            onClick={() => void runConfirm('smart-object')}
            className="px-4 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-semibold flex items-center gap-1.5 transition shadow-sm disabled:opacity-50"
          >
            <Component className="w-3.5 h-3.5" />
            <span>{tr('Filtro inteligente', 'Smart Filter')}</span>
          </button>
        </div>
      </div>
    </DraggableFloatingWindow>
  );
};
