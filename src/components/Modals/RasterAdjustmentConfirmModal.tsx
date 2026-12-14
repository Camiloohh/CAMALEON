import React, { useState, useEffect } from 'react';
import { AlertTriangle, Component, GripHorizontal, Sparkles, X } from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { Layer } from '../../types/editor';
import {
  AdjustmentLayerData,
  PixelAdjustmentType,
  createDefaultAdjustmentData,
  getAdjustmentTypeName,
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

interface RasterAdjustmentConfirmModalProps {
  isOpen: boolean;
  layerId: string;
  layerName: string;
  layerType: Layer['type'];
  adjustmentType: PixelAdjustmentType;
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
  onConfirm,
  onCancel,
}) => {
  const [data, setData] = useState<AdjustmentLayerData>(() =>
    createDefaultAdjustmentData(adjustmentType)
  );
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    if (isOpen) {
      setData(createDefaultAdjustmentData(adjustmentType));
      setIsBusy(false);
    }
  }, [isOpen, adjustmentType, layerId]);

  if (!isOpen) return null;

  const title = getAdjustmentTypeName(adjustmentType);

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
              Capa destino: <span className="text-neutral-200 font-medium">{layerName}</span> ({layerType})
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onCancel}
          aria-label="Cerrar diálogo de ajuste"
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
        <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-950/40 border border-amber-600/40 text-amber-100">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div className="space-y-1 leading-relaxed">
            <p className="font-semibold text-amber-200">
              Esta capa no es un Objeto Inteligente
            </p>
            <p className="text-[11px] text-amber-100/85">
              Aplicar un ajuste directamente modificará los píxeles de forma permanente (operación destructiva).
              Si prefieres editar este ajuste libremente después, convierte primero la capa en Objeto Inteligente para crear un Filtro Inteligente no destructivo.
            </p>
          </div>
        </div>

        {/* Reused Adjustment Control for configuring initial parameters */}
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
          <button
            type="button"
            disabled={isBusy}
            onClick={onCancel}
            className="px-3 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-300 transition"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={isBusy}
            data-testid="confirm-destructive-adj-btn"
            onClick={() => void runConfirm('destructive')}
            className="px-3.5 py-1.5 rounded-lg bg-amber-600/20 hover:bg-amber-600/35 border border-amber-500/50 text-amber-200 font-medium flex items-center gap-1.5 transition disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Aplicar directamente</span>
          </button>
          <button
            type="button"
            disabled={isBusy}
            data-testid="confirm-smart-object-adj-btn"
            onClick={() => void runConfirm('smart-object')}
            className="px-4 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white font-semibold flex items-center gap-1.5 transition shadow-sm disabled:opacity-50"
          >
            <Component className="w-3.5 h-3.5" />
            <span>Convertir a Objeto Inteligente (No destructivo)</span>
          </button>
        </div>
      </div>
    </DraggableFloatingWindow>
  );
};
