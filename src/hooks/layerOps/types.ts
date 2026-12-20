/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React from 'react';
import {
  CropBox,
  DocumentSettings,
  FreeTransformState,
  Layer,
  MirrorConfig,
  SelectionState,
  SerializedSelectionSnapshot,
  SmartObjectData,
  ToolType,
} from '../../types/editor';
import { SmartFilterItem } from '../../types/adjustments';
import { ToolSettings } from '../../components/ToolOptionsBar';
import { ActiveModalState, LayerEditTarget, MaskViewMode } from '../../state/editorMachines';
import { TiledSurface, TileSurfaceDelta } from '../../engine/TiledSurface';
import { RendererCapabilities } from '../../engine/rendererCapabilities';
import { ColorManagementSettings } from '../../utils/colorManagement/types';

export interface UseLayerOperationsParams {
  doc: DocumentSettings;
  layers: Layer[];
  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  activeLayerId: string;
  selectedLayerIds: string[];
  selectedVectorObjectId: string | null;
  activeEditTarget: LayerEditTarget;
  activeEditTargetRef: React.MutableRefObject<LayerEditTarget>;
  freeTransform: FreeTransformState | null;
  cropBox: CropBox;
  mirror: MirrorConfig;
  toolSettings: ToolSettings;
  activeModal: ActiveModalState;
  rendererCapabilities: RendererCapabilities;
  colorSettingsRef?: React.MutableRefObject<ColorManagementSettings>;
  selectionStateRef: React.MutableRefObject<SelectionState>;
  getSelectionSurface: () => TiledSurface;
  syncSelectionFromSurface: (selSurfOverride?: TiledSurface) => SelectionState;
  createSelectionSnapshot: (stateOverride?: SelectionState) => SerializedSelectionSnapshot;
  setDoc: React.Dispatch<React.SetStateAction<DocumentSettings>>;
  setLayers: React.Dispatch<React.SetStateAction<Layer[]>>;
  setActiveLayerId: React.Dispatch<React.SetStateAction<string>>;
  setSelectedLayerIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedVectorObjectId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveEditTarget: React.Dispatch<React.SetStateAction<LayerEditTarget>>;
  setMaskViewMode: React.Dispatch<React.SetStateAction<MaskViewMode>>;
  setActiveTool: React.Dispatch<React.SetStateAction<ToolType>>;
  setFreeTransform: React.Dispatch<React.SetStateAction<FreeTransformState | null>>;
  setCropBox: React.Dispatch<React.SetStateAction<CropBox>>;
  setMirror: React.Dispatch<React.SetStateAction<MirrorConfig>>;
  setToolSettings: React.Dispatch<React.SetStateAction<ToolSettings>>;
  setSampledColor: React.Dispatch<React.SetStateAction<string | undefined>>;
  setProjectStatusError: React.Dispatch<React.SetStateAction<string | null>>;
  openModal: (modal: Exclude<ActiveModalState, { type: 'none' }>) => void;
  closeModal: () => void;
  onStartLiquifySession?: (layer: Layer, existingFilter?: SmartFilterItem) => void;
  onOpenPropertiesPanel?: () => void;
  pushHistory: (
    actionName: string,
    newLayers: Layer[],
    newDoc?: DocumentSettings,
    deltas?: TileSurfaceDelta[],
    selectionOverride?: SerializedSelectionSnapshot | null
  ) => void;
}

export function toSmartObjectOriginalType(type: Layer['type']): SmartObjectData['originalType'] {
  if (type === 'group' || type === 'smart_object') {
    return 'raster';
  }
  return type;
}

// Preserve the editable source for smart filters, including gradients. A preview
// can use the same conversion without committing anything to the document.
export function asSmartFilterLayer(layer: Layer): Layer {
  if (layer.type === 'smart_object') return layer;
  return {
    ...layer, type: 'smart_object',
    name: layer.name.includes('(Objeto Inteligente)') ? layer.name : layer.name + ' (Objeto Inteligente)',
    smartObjectData: {
      originalType: toSmartObjectOriginalType(layer.type),
      originalObjects: structuredClone(layer.objects ?? []),
      originalImageDataUrl: layer.imageDataUrl,
      originalSvgDataUrl: layer.svgDataUrl,
      originalWidth: layer.width,
      originalHeight: layer.height,
      originalAdjustmentData: structuredClone(layer.adjustmentData),
      originalGradientData: structuredClone(layer.gradientData),
    },
  };
}
