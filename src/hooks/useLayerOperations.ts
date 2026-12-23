/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState } from 'react';
import { UseLayerOperationsParams } from './layerOps/types';
import { useDocumentResizeOps } from './layerOps/useDocumentResizeOps';
import { useTechnicalMapOps } from './layerOps/useTechnicalMapOps';
import { useFreeTransformOps } from './layerOps/useFreeTransformOps';
import { useGuideOps } from './layerOps/useGuideOps';
import { useMaskOps } from './layerOps/useMaskOps';
import { useFilterAndStyleOps } from './layerOps/useFilterAndStyleOps';
import { useLayerCrudAndVectorOps } from './layerOps/useLayerCrudAndVectorOps';

export type { UseLayerOperationsParams } from './layerOps/types';

export function useLayerOperations(params: UseLayerOperationsParams) {
  const {
    doc,
    layers,
    docRef,
    layersRef,
    activeLayerId,
    selectedLayerIds,
    selectedVectorObjectId,
    activeEditTarget,
    freeTransform,
    cropBox,
    mirror,
    activeModal,
    rendererCapabilities,
    colorSettingsRef,
    selectionStateRef,
    getSelectionSurface,
    syncSelectionFromSurface,
    createSelectionSnapshot,
    setDoc,
    setLayers,
    setActiveLayerId,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
    setActiveEditTarget,
    setMaskViewMode,
    setActiveTool,
    setFreeTransform,
    setCropBox,
    setMirror,
    setToolSettings,
    setSampledColor,
    setProjectStatusError,
    openModal,
    closeModal,
    onStartLiquifySession,
    onOpenPropertiesPanel,
    pushHistory,
  } = params;

  const [selectedSmartFilterId, setSelectedSmartFilterId] = useState<string | null>(null);

  const technicalOps = useTechnicalMapOps({
    docRef,
    layersRef,
    setLayers,
    setProjectStatusError,
    pushHistory,
  });

  const freeTransformOps = useFreeTransformOps({
    setActiveEditTarget,
    setProjectStatusError,
    doc,
    layers,
    docRef,
    layersRef,
    activeLayerId,
    selectedLayerIds,
    selectedVectorObjectId,
    activeEditTarget,
    freeTransform,
    selectionStateRef,
    getSelectionSurface,
    syncSelectionFromSurface,
    createSelectionSnapshot,
    setLayers,
    setActiveLayerId,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
    setActiveTool,
    setFreeTransform,
    pushHistory,
  });

  const guideOps = useGuideOps({
    docRef,
    layersRef,
    setDoc,
    pushHistory,
  });

  const maskOps = useMaskOps({
    docRef,
    layersRef,
    activeLayerId,
    activeEditTarget,
    activeModal,
    rendererCapabilities,
    selectionStateRef,
    getSelectionSurface,
    setLayers,
    setActiveLayerId,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
    setSelectedSmartFilterId,
    setActiveEditTarget,
    setMaskViewMode,
    setFreeTransform,
    setProjectStatusError,
    openModal,
    closeModal,
    pushHistory,
  });

  const filterAndStyleOps = useFilterAndStyleOps({
    docRef,
    layersRef,
    activeLayerId,
    selectedLayerIds,
    activeEditTarget,
    selectedSmartFilterId,
    setSelectedSmartFilterId,
    selectionStateRef,
    getSelectionSurface,
    setLayers,
    setActiveLayerId,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
    setActiveEditTarget,
    setMaskViewMode,
    setProjectStatusError,
    openModal,
    closeModal,
    onStartLiquifySession,
    onOpenPropertiesPanel,
    allocatePbrSurfaceId: technicalOps.allocatePbrSurfaceId,
    syncTechnicalBufferFromOutput: technicalOps.syncTechnicalBufferFromOutput,
    createTechnicalLayerResolver: technicalOps.createTechnicalLayerResolver,
    recomputeTechnicalDependencies: technicalOps.recomputeTechnicalDependencies,
    pushHistory,
  });

  const documentResizeOps = useDocumentResizeOps({
    docRef,
    layersRef,
    activeLayerId,
    cropBox,
    colorSettingsRef,
    syncSelectionFromSurface,
    createSelectionSnapshot,
    setDoc,
    setLayers,
    setCropBox,
    setMirror,
    setFreeTransform,
    pushHistory,
  });

  const layerCrudAndVectorOps = useLayerCrudAndVectorOps({
    doc,
    layers,
    docRef,
    layersRef,
    activeLayerId,
    selectedLayerIds,
    selectedVectorObjectId,
    activeEditTarget,
    cropBox,
    mirror,
    rendererCapabilities,
    selectionStateRef,
    getSelectionSurface,
    syncSelectionFromSurface,
    createSelectionSnapshot,
    setDoc,
    setLayers,
    setActiveLayerId,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
    setSelectedSmartFilterId,
    setActiveEditTarget,
    setMaskViewMode,
    setActiveTool,
    setFreeTransform,
    setCropBox,
    setMirror,
    setToolSettings,
    setSampledColor,
    setProjectStatusError,
    openModal,
    recomputeTechnicalDependencies: technicalOps.recomputeTechnicalDependencies,
    pushHistory,
  });

  return {
    selectedSmartFilterId,
    setSelectedSmartFilterId,
    ...maskOps,
    ...freeTransformOps,
    ...layerCrudAndVectorOps,
    ...filterAndStyleOps,
    ...documentResizeOps,
    ...guideOps,
    handleUpdateTechnicalLayer: technicalOps.handleUpdateTechnicalLayer,
    handleForceRecomputeTechnicalLayer: technicalOps.handleForceRecomputeTechnicalLayer,
    recomputeTechnicalDependencies: technicalOps.recomputeTechnicalDependencies,
  };
}
