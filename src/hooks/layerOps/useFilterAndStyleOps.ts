/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useState } from 'react';
import {
  BlendMode,
  DocumentSettings,
  ImageAdjustments,
  Layer,
  LayerMask,
  SelectionState,
  SerializedSelectionSnapshot,
  SpecialEffectLayerMeta,
  VectorObject,
} from '../../types/editor';
import {
  AdjustmentLayerData,
  PixelAdjustmentType,
  SmartFilterData,
  SmartFilterEffectType,
  SmartFilterItem,
  createDefaultAdjustmentData,
  getAdjustmentTypeName,
  isSmartFilterEffectType,
} from '../../types/adjustments';
import {
  GlassmorphismData,
  LensFlareData,
  ProfessionalFilterData,
  ProfessionalFilterType,
} from '../../filters/types';
import {
  createDefaultFilterData,
  getFilterDescriptor,
  isSpecialEffectLayerFilterType,
  isStage2PbrFilterType,
  normalizeFilterData,
} from '../../filters/registry';
import { applyProfessionalFilterCpu } from '../../filters/cpuFilters';
import {
  applyAdjustmentLayerTiled,
  applyImageAdjustmentsTiled,
  applyProfessionalFilterTiled,
} from '../../engine/tiledAdjustments';
import {
  addSmartFilterToLayer,
  copySmartFiltersBetweenLayers,
  createSmartFilterItem,
  duplicateSmartFilterInLayer,
  getSmartFilterEffectName,
  removeSmartFilterFromLayer,
  reorderSmartFiltersInLayer,
  toggleAllSmartFiltersInLayer,
  updateSmartFilterInLayer,
} from '../../utils/smartFilterEngine';
import {
  buildPbrSourceFromLayer,
  evaluatePbrFilter,
  filterTypeToTechnicalRole,
  getFilterUpstreamLayerIds,
  isNonColorTechnicalFilter,
  PbrSourceImage,
  wouldCreateTechnicalDependencyCycle,
} from '../../pbr';
import { ActiveModalState, LayerEditTarget, MaskViewMode } from '../../state/editorMachines';
import { surfaceStore } from '../../engine/SurfaceStore';
import { TiledSurface, TileSurfaceDelta } from '../../engine/TiledSurface';
import { renderDocumentToSurfaceSmart } from '../../engine/gpuExporter';
import { imageWorkerClient } from '../../engine/workerClient';
import { createWhiteLayerMask } from '../../utils/maskEngine';
import {
  releaseClippingGroupForLayer,
  toggleClippingMasksForSelection,
} from '../../utils/clippingMasks';
import {
  LayerStylesConfig,
  cloneLayerStyles,
  hasAnyLayerStyleConfigured,
  normalizeLayerStyles,
} from '../../utils/layerStyles';
import { toSmartObjectOriginalType } from './types';

export interface UseFilterAndStyleOpsParams {
  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  activeLayerId: string;
  selectedLayerIds: string[];
  activeEditTarget: LayerEditTarget;
  selectedSmartFilterId: string | null;
  setSelectedSmartFilterId: React.Dispatch<React.SetStateAction<string | null>>;
  selectionStateRef: React.MutableRefObject<SelectionState>;
  getSelectionSurface: () => TiledSurface;
  setLayers: React.Dispatch<React.SetStateAction<Layer[]>>;
  setActiveLayerId: React.Dispatch<React.SetStateAction<string>>;
  setSelectedLayerIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedVectorObjectId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveEditTarget: React.Dispatch<React.SetStateAction<LayerEditTarget>>;
  setMaskViewMode: React.Dispatch<React.SetStateAction<MaskViewMode>>;
  setProjectStatusError: React.Dispatch<React.SetStateAction<string | null>>;
  openModal: (modal: Exclude<ActiveModalState, { type: 'none' }>) => void;
  closeModal: () => void;
  onStartLiquifySession?: (layer: Layer, existingFilter?: SmartFilterItem) => void;
  onOpenPropertiesPanel?: () => void;
  allocatePbrSurfaceId: (layerId: string) => string;
  syncTechnicalBufferFromOutput: (
    layerId: string,
    out: ReturnType<typeof evaluatePbrFilter>,
    bitDepth: 8 | 16
  ) => void;
  createTechnicalLayerResolver: (allLayers: Layer[]) => (id: string) => PbrSourceImage | null;
  recomputeTechnicalDependencies: (
    baseLayers: Layer[],
    changedLayerIds: string[],
    options?: { forceTargetId?: string }
  ) => Layer[];
  pushHistory: (
    actionName: string,
    newLayers: Layer[],
    newDoc?: DocumentSettings,
    deltas?: TileSurfaceDelta[],
    selectionOverride?: SerializedSelectionSnapshot | null
  ) => void;
}

export function useFilterAndStyleOps({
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
  allocatePbrSurfaceId,
  syncTechnicalBufferFromOutput,
  createTechnicalLayerResolver,
  recomputeTechnicalDependencies,
  pushHistory,
}: UseFilterAndStyleOpsParams) {
  const [copiedLayerStyle, setCopiedLayerStyle] = useState<LayerStylesConfig | null>(null);

  const handleApplyAdjustments = useCallback(
    async (adjustments: ImageAdjustments) => {
      const activeL = layersRef.current.find(l => l.id === activeLayerId);
      if (!activeL || activeL.type !== 'raster') return;

      const w = Math.max(1, Math.round(activeL.width || docRef.current.width));
      const h = Math.max(1, Math.round(activeL.height || docRef.current.height));
      const surfId = activeL.surfaceId || `surf_${activeL.id}`;
      let surf = surfaceStore.get(surfId);
      if (!surf && activeL.imageDataUrl) {
        const decoded = await imageWorkerClient.decodeDataUrlToRgba(
          activeL.imageDataUrl,
          w,
          h,
          docRef.current.colorSpace
        );
        surf = surfaceStore.create(surfId, w, h, [0, 0, 0, 0]);
        surf.loadFromFullRgba(decoded);
      }
      if (!surf) return;

      const selClip = selectionStateRef.current.hasSelection
        ? {
            selSurface: getSelectionSurface(),
            layerRect: {
              x: activeL.x,
              y: activeL.y,
              width: w,
              height: h,
              rotation: activeL.rotation || 0,
            },
            surfWidth: surf.width,
            surfHeight: surf.height,
          }
        : undefined;

      const delta = await applyImageAdjustmentsTiled(surf, adjustments, {
        selectionClip: selClip,
      });
      if (!delta) return;

      const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
      const nextBounds = surf.computeContentBounds();

      const updatedLayers = layersRef.current.map(l =>
        l.id === activeL.id
          ? {
              ...l,
              surfaceId: surf!.id,
              surfaceVersion: surf!.version,
              thumbnailUrl: thumb,
              imageDataUrl: '',
              contentBounds: nextBounds,
            }
          : l
      );
      const nextLayers = recomputeTechnicalDependencies(updatedLayers, [activeL.id]);
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory('Ajuste de Imagen', nextLayers, undefined, [delta]);
    },
    [
      activeLayerId,
      docRef,
      getSelectionSurface,
      layersRef,
      pushHistory,
      recomputeTechnicalDependencies,
      selectionStateRef,
      setLayers,
    ]
  );

  const handleApplyFastFilter = useCallback(
    (filterName: 'invert' | 'grayscale' | 'sepia' | 'blur' | 'sharpen') => {
      const adj: ImageAdjustments = {
        brightness: 0,
        contrast: 0,
        saturation: 0,
        hue: 0,
        exposure: 0,
        invert: filterName === 'invert',
        grayscale: filterName === 'grayscale',
        sepia: filterName === 'sepia',
        threshold: 0,
        posterize: 0,
        blur: filterName === 'blur' ? 4 : 0,
        sharpen: filterName === 'sharpen' ? 2 : 0,
      };
      void handleApplyAdjustments(adj);
    },
    [handleApplyAdjustments]
  );

  const handleApplyCurves = useCallback(
    async (lut: Uint8Array) => {
      const activeL = layersRef.current.find(l => l.id === activeLayerId);
      if (!activeL || activeL.type !== 'raster') return;

      const w = Math.max(1, Math.round(activeL.width || docRef.current.width));
      const h = Math.max(1, Math.round(activeL.height || docRef.current.height));
      const surfId = activeL.surfaceId || `surf_${activeL.id}`;
      let surf = surfaceStore.get(surfId);
      if (!surf && activeL.imageDataUrl) {
        const decoded = await imageWorkerClient.decodeDataUrlToRgba(
          activeL.imageDataUrl,
          w,
          h,
          docRef.current.colorSpace
        );
        surf = surfaceStore.create(surfId, w, h, [0, 0, 0, 0]);
        surf.loadFromFullRgba(decoded);
      }
      if (!surf) return;

      const selClip = selectionStateRef.current.hasSelection
        ? {
            selSurface: getSelectionSurface(),
            layerRect: {
              x: activeL.x,
              y: activeL.y,
              width: w,
              height: h,
              rotation: activeL.rotation || 0,
            },
            surfWidth: surf.width,
            surfHeight: surf.height,
          }
        : undefined;

      const delta = await applyImageAdjustmentsTiled(
        surf,
        {
          brightness: 0,
          contrast: 0,
          saturation: 0,
          hue: 0,
          exposure: 0,
          invert: false,
          grayscale: false,
          sepia: false,
          threshold: 0,
          posterize: 0,
          blur: 0,
          sharpen: 0,
        },
        { curveLut: lut, selectionClip: selClip }
      );
      if (!delta) return;

      const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
      const nextBounds = surf.computeContentBounds();

      const updatedLayers = layersRef.current.map(l =>
        l.id === activeL.id
          ? {
              ...l,
              surfaceId: surf!.id,
              surfaceVersion: surf!.version,
              thumbnailUrl: thumb,
              imageDataUrl: '',
              contentBounds: nextBounds,
            }
          : l
      );
      const nextLayers = recomputeTechnicalDependencies(updatedLayers, [activeL.id]);
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory('Curvas Tonales', nextLayers, undefined, [delta]);
    },
    [
      activeLayerId,
      docRef,
      getSelectionSurface,
      layersRef,
      pushHistory,
      recomputeTechnicalDependencies,
      selectionStateRef,
      setLayers,
    ]
  );

  const handleSelectSmartFilter = useCallback(
    (layerId: string, filterId: string | null) => {
      const target = layersRef.current.find(l => l.id === layerId);
      if (!target) return;
      setActiveLayerId(layerId);
      setSelectedLayerIds([layerId]);
      setActiveEditTarget('layer');
      setMaskViewMode('normal');
      setSelectedSmartFilterId(filterId);
    },
    [
      layersRef,
      setActiveEditTarget,
      setActiveLayerId,
      setMaskViewMode,
      setSelectedLayerIds,
      setSelectedSmartFilterId,
    ]
  );

  const handleAddSmartFilter = useCallback(
    (layerId: string, type: SmartFilterEffectType, initialData?: SmartFilterData) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target || target.type !== 'smart_object') return;
      if (!isSmartFilterEffectType(type)) return;

      if (type === 'liquify' && !initialData && onStartLiquifySession) {
        onStartLiquifySession(target);
        return;
      }

      const filter = createSmartFilterItem(type, undefined, initialData, {
        width: docRef.current.width,
        height: docRef.current.height,
      });
      const updatedLayers = currentLayers.map(l =>
        l.id === layerId
          ? addSmartFilterToLayer(l, filter, () =>
              createWhiteLayerMask(docRef.current.width, docRef.current.height)
            )
          : l
      );
      const nextLayers = recomputeTechnicalDependencies(updatedLayers, [layerId]);
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setActiveLayerId(layerId);
      setSelectedLayerIds([layerId]);
      setActiveEditTarget('layer');
      setMaskViewMode('normal');
      setSelectedSmartFilterId(filter.id);
      onOpenPropertiesPanel?.();
      pushHistory(`Añadir Filtro Inteligente (${filter.name})`, nextLayers);
    },
    [
      docRef,
      layersRef,
      onOpenPropertiesPanel,
      onStartLiquifySession,
      pushHistory,
      recomputeTechnicalDependencies,
      setActiveEditTarget,
      setActiveLayerId,
      setLayers,
      setMaskViewMode,
      setSelectedLayerIds,
      setSelectedSmartFilterId,
    ]
  );

  const handleOpenProfessionalFilter = useCallback(
    (type: ProfessionalFilterType) => {
      const currentLayers = layersRef.current;
      const activeL = currentLayers.find(l => l.id === activeLayerId);
      const isSpecialFilter = isSpecialEffectLayerFilterType(type);
      if (
        !isSpecialFilter &&
        (!activeL || activeL.type === 'group' || activeL.type === 'adjustment')
      ) {
        setProjectStatusError(
          'Selecciona una capa rasterizada, de forma, texto o un Objeto Inteligente para aplicar un filtro.'
        );
        return;
      }

      if (type === 'liquify') {
        if (activeL) onStartLiquifySession?.(activeL);
        return;
      }

      if (
        activeL?.type === 'smart_object' &&
        !isStage2PbrFilterType(type) &&
        !isSpecialFilter
      ) {
        handleAddSmartFilter(activeL.id, type);
        return;
      }

      const fallbackTarget = activeL ?? currentLayers[currentLayers.length - 1];
      openModal({
        type: 'filter-confirm',
        layerId: fallbackTarget?.id ?? '',
        layerName: fallbackTarget?.name ?? 'Documento',
        layerType: fallbackTarget?.type ?? 'empty',
        filterType: type,
      });
    },
    [
      activeLayerId,
      handleAddSmartFilter,
      layersRef,
      onStartLiquifySession,
      openModal,
      setProjectStatusError,
    ]
  );

  const handleConfirmProfessionalFilter = useCallback(
    async (
      mode: 'linked-layer' | 'smart-object' | 'destructive' | 'special-layer',
      filterType: ProfessionalFilterType,
      layerId: string,
      customData: ProfessionalFilterData
    ) => {
      closeModal();
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      const filterName = getFilterDescriptor(filterType).name || getSmartFilterEffectName(filterType);
      const currentDoc = docRef.current;

      if (mode === 'special-layer' && isSpecialEffectLayerFilterType(filterType)) {
        const normalizedData =
          normalizeFilterData(customData, filterType) ?? createDefaultFilterData(filterType);
        const newLayerId = `layer_fx_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const filter = createSmartFilterItem(filterType, undefined, normalizedData, {
          width: currentDoc.width,
          height: currentDoc.height,
        });
        const parentId: string | null = null;

        let newLayer: Layer;
        if (filterType === 'lens-flare') {
          const flareData = normalizedData as LensFlareData;
          const surfId = `surf_${newLayerId}_fx`;
          surfaceStore.create(surfId, currentDoc.width, currentDoc.height, [0, 0, 0, 0]);
          const layerBlend: BlendMode =
            flareData.blendMode === 'color-dodge' ||
            flareData.blendMode === 'lighten' ||
            flareData.blendMode === 'screen'
              ? flareData.blendMode
              : 'screen';
          newLayer = {
            id: newLayerId,
            name: 'Lens Flare (Óptico)',
            type: 'smart_object',
            visible: true,
            locked: false,
            opacity: 1,
            blendMode: layerBlend,
            x: 0,
            y: 0,
            width: currentDoc.width,
            height: currentDoc.height,
            rotation: 0,
            parentId,
            surfaceId: surfId,
            surfaceVersion: 1,
            surfaceWidth: currentDoc.width,
            surfaceHeight: currentDoc.height,
            imageDataUrl: '',
            objects: [],
            smartObjectData: {
              originalType: 'raster',
              originalWidth: currentDoc.width,
              originalHeight: currentDoc.height,
            },
            smartFilters: [filter],
            smartFiltersEnabled: true,
            smartFiltersMask: createWhiteLayerMask(currentDoc.width, currentDoc.height),
            specialEffectMeta: {
              kind: 'lens-flare',
              data: flareData,
            },
          };
        } else {
          const glassData = normalizedData as GlassmorphismData;
          const cardW = Math.max(120, Math.round(currentDoc.width * 0.42));
          const cardH = Math.max(90, Math.round(currentDoc.height * 0.34));
          const cardX = Math.round((currentDoc.width - cardW) * 0.5);
          const cardY = Math.round((currentDoc.height - cardH) * 0.5);
          const cardObj: VectorObject = {
            id: `obj_glass_${Date.now()}`,
            type: 'shape',
            shapeType: 'rect',
            x: cardX,
            y: cardY,
            width: cardW,
            height: cardH,
            rotation: 0,
            fill: '#ffffff',
            stroke: 'none',
            strokeWidth: 0,
            opacity: 1,
          };
          newLayer = {
            id: newLayerId,
            name: 'Cristal Glassmorphism',
            type: 'smart_object',
            visible: true,
            locked: false,
            opacity: 1,
            blendMode: 'normal',
            x: 0,
            y: 0,
            width: currentDoc.width,
            height: currentDoc.height,
            rotation: 0,
            parentId,
            imageDataUrl: '',
            objects: [cardObj],
            smartObjectData: {
              originalType: 'shape',
              originalObjects: [cardObj],
              originalWidth: currentDoc.width,
              originalHeight: currentDoc.height,
            },
            smartFilters: [filter],
            smartFiltersEnabled: true,
            smartFiltersMask: createWhiteLayerMask(currentDoc.width, currentDoc.height),
            specialEffectMeta: {
              kind: 'glassmorphism',
              data: glassData,
            },
          };
        }

        const insertedLayers = [...currentLayers, newLayer];
        layersRef.current = insertedLayers;
        setLayers(insertedLayers);
        setActiveLayerId(newLayerId);
        setSelectedLayerIds([newLayerId]);
        setSelectedSmartFilterId(null);
        setSelectedVectorObjectId(null);
        setActiveEditTarget('layer');
        setMaskViewMode('normal');
        onOpenPropertiesPanel?.();
        pushHistory(`Capa Especial (${filterName})`, insertedLayers);
        return;
      }

      if (!target || target.type === 'group' || target.type === 'adjustment') return;

      if (mode === 'linked-layer' && isStage2PbrFilterType(filterType)) {
        const role = filterTypeToTechnicalRole(filterType);
        if (!role) return;

        let normalizedData =
          normalizeFilterData(customData, filterType) ?? createDefaultFilterData(filterType);
        const targetIsBacked = Boolean(target.surfaceId && surfaceStore.has(target.surfaceId));
        let effLayers = currentLayers;
        let sourceSurfId = target.surfaceId;

        if (!targetIsBacked && target.type !== 'empty') {
          const tempSid = `surf_${target.id}_pbrsrc_${Date.now()}`;
          const rastSurf = await renderDocumentToSurfaceSmart(
            tempSid,
            currentDoc,
            [
              {
                ...target,
                visible: true,
                opacity: 1,
                parentId: null,
                blendMode: 'normal',
                mask: undefined,
              },
            ],
            surfaceStore,
            { includeBackground: false }
          );
          sourceSurfId = rastSurf.id;
          effLayers = currentLayers.map(l =>
            l.id === target.id
              ? {
                  ...l,
                  surfaceId: sourceSurfId,
                  surfaceWidth: rastSurf.width,
                  surfaceHeight: rastSurf.height,
                }
              : l
          );
        }

        const resolver = createTechnicalLayerResolver(effLayers);
        const explicitlyPickedSource =
          'sourceLayerId' in normalizedData && normalizedData.sourceLayerId
            ? normalizedData.sourceLayerId
            : null;
        const linkedSourceId = explicitlyPickedSource || target.id;
        if ('sourceLayerId' in normalizedData && !normalizedData.sourceLayerId) {
          normalizedData = {
            ...normalizedData,
            sourceLayerId: linkedSourceId,
          } as ProfessionalFilterData;
        }

        const selfSrc = resolver(linkedSourceId) ?? resolver(target.id);
        if (!selfSrc) {
          setProjectStatusError('La capa origen no contiene píxeles para generar este mapa técnico.');
          return;
        }

        const bitDepth: 8 | 16 =
          'bitDepth' in normalizedData && (normalizedData.bitDepth === 8 || normalizedData.bitDepth === 16)
            ? normalizedData.bitDepth
            : 16;

        const out = evaluatePbrFilter(selfSrc, normalizedData, {
          layerResolver: resolver,
          includeVisualPreview: false,
        });

        const newLayerId = `layer_pbr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
        const newSurfId = allocatePbrSurfaceId(newLayerId);
        const outSurf = surfaceStore.create(newSurfId, out.width, out.height, [0, 0, 0, 0]);
        outSurf.loadFromFullRgba(out.rgba);
        syncTechnicalBufferFromOutput(newLayerId, out, bitDepth);

        const isRasterAligned = target.type === 'raster' || target.type === 'smart_object';
        const newLayer: Layer = {
          id: newLayerId,
          name: `${target.name} · ${filterName}`,
          type: 'raster',
          visible: true,
          locked: false,
          opacity: 1,
          blendMode: 'normal',
          x: isRasterAligned ? target.x || 0 : 0,
          y: isRasterAligned ? target.y || 0 : 0,
          width: out.width,
          height: out.height,
          rotation: isRasterAligned ? target.rotation || 0 : 0,
          parentId: target.parentId ?? null,
          surfaceId: newSurfId,
          surfaceVersion: outSurf.version,
          surfaceWidth: out.width,
          surfaceHeight: out.height,
          thumbnailUrl: surfaceStore.renderThumbnailDataUrl(newSurfId),
          imageDataUrl: '',
          contentBounds: outSurf.computeContentBounds(),
          objects: [],
          technicalMapMeta: {
            role,
            filterData: normalizedData,
            sourceLayerId: linkedSourceId,
            bitDepth,
            isNonColorData: isNonColorTechnicalFilter(filterType),
            autoUpdate: true,
            manuallyEdited: false,
          },
        };

        const insertIdx = currentLayers.findIndex(l => l.id === layerId);
        const insertedLayers =
          insertIdx !== -1
            ? [
                ...currentLayers.slice(0, insertIdx + 1),
                newLayer,
                ...currentLayers.slice(insertIdx + 1),
              ]
            : [...currentLayers, newLayer];

        layersRef.current = insertedLayers;
        setLayers(insertedLayers);
        setActiveLayerId(newLayerId);
        setSelectedLayerIds([newLayerId]);
        setSelectedSmartFilterId(null);
        setSelectedVectorObjectId(null);
        setActiveEditTarget('layer');
        setMaskViewMode('normal');
        onOpenPropertiesPanel?.();
        pushHistory(`Capa Técnica Vinculada (${filterName})`, insertedLayers);
        return;
      }

      if (mode === 'smart-object') {
        const smartData =
          target.type === 'smart_object' && target.smartObjectData
            ? target.smartObjectData
            : {
                originalType: toSmartObjectOriginalType(target.type),
                originalObjects: target.objects ? JSON.parse(JSON.stringify(target.objects)) : [],
                originalImageDataUrl: target.imageDataUrl,
                originalSvgDataUrl: target.svgDataUrl,
                originalWidth: target.width,
                originalHeight: target.height,
                originalAdjustmentData: target.adjustmentData
                  ? JSON.parse(JSON.stringify(target.adjustmentData))
                  : undefined,
              };

        const filter = createSmartFilterItem(filterType, undefined, customData, {
          width: currentDoc.width,
          height: currentDoc.height,
        });
        const convertedBase: Layer =
          target.type === 'smart_object'
            ? target
            : {
                ...target,
                type: 'smart_object',
                name: target.name.includes('(Objeto Inteligente)')
                  ? target.name
                  : `${target.name} (Objeto Inteligente)`,
                smartObjectData: smartData,
              };
        const updatedLayers = currentLayers.map(l =>
          l.id === layerId
            ? addSmartFilterToLayer(convertedBase, filter, () =>
                createWhiteLayerMask(currentDoc.width, currentDoc.height)
              )
            : l
        );
        const nextLayers = recomputeTechnicalDependencies(updatedLayers, [layerId]);
        layersRef.current = nextLayers;
        setLayers(nextLayers);
        setActiveLayerId(layerId);
        setSelectedLayerIds([layerId]);
        setActiveEditTarget('layer');
        setMaskViewMode('normal');
        setSelectedSmartFilterId(filter.id);
        onOpenPropertiesPanel?.();
        pushHistory(
          target.type === 'smart_object'
            ? `Añadir Filtro Inteligente (${filterName})`
            : `Convertir y Añadir Filtro (${filterName})`,
          nextLayers
        );
        return;
      }

      // Destructive filter directly on raster surface (rasterizing vector/shape/text layers first)
      let surf: TiledSurface | undefined;
      let layerW = Math.max(1, Math.round(target.width || currentDoc.width));
      let layerH = Math.max(1, Math.round(target.height || currentDoc.height));
      let layerX = target.x || 0;
      let layerY = target.y || 0;
      let layerRot = target.rotation || 0;
      let convertedToRaster = false;

      if (target.type === 'raster') {
        const surfId = target.surfaceId || `surf_${target.id}`;
        surf = surfaceStore.get(surfId);
        if (!surf && target.imageDataUrl) {
          const decoded = await imageWorkerClient.decodeDataUrlToRgba(
            target.imageDataUrl,
            layerW,
            layerH,
            currentDoc.colorSpace
          );
          surf = surfaceStore.create(surfId, layerW, layerH, [0, 0, 0, 0]);
          surf.loadFromFullRgba(decoded);
        }
      } else if (target.type !== 'empty') {
        const surfId = `surf_${target.id}_${Date.now()}`;
        surf = await renderDocumentToSurfaceSmart(
          surfId,
          currentDoc,
          [
            {
              ...target,
              visible: true,
              opacity: 1,
              parentId: null,
              blendMode: 'normal',
              mask: undefined,
            },
          ],
          surfaceStore,
          { includeBackground: false }
        );
        layerW = currentDoc.width;
        layerH = currentDoc.height;
        layerX = 0;
        layerY = 0;
        layerRot = 0;
        convertedToRaster = true;
      }

      if (!surf) {
        setProjectStatusError('La capa activa no contiene píxeles para filtrar.');
        return;
      }

      const selClip = selectionStateRef.current.hasSelection
        ? {
            selSurface: getSelectionSurface(),
            layerRect: {
              x: layerX,
              y: layerY,
              width: layerW,
              height: layerH,
              rotation: layerRot,
            },
            surfWidth: surf.width,
            surfHeight: surf.height,
          }
        : undefined;

      let delta: TileSurfaceDelta | null = null;
      if (isStage2PbrFilterType(filterType)) {
        const prevFull = surf.readFullRgba();
        const resolver = createTechnicalLayerResolver(currentLayers);
        const selfSrc = buildPbrSourceFromLayer(target, surfaceStore, prevFull) ?? {
          width: surf.width,
          height: surf.height,
          rgba: prevFull,
        };
        const out = evaluatePbrFilter(selfSrc, customData, {
          layerResolver: resolver,
          includeVisualPreview: false,
        });
        const nextFull = new Uint8ClampedArray(out.rgba);
        if (selClip) {
          const selFull = selClip.selSurface.readFullRgba();
          const sw = selClip.selSurface.width;
          const sh = selClip.selSurface.height;
          for (let y = 0; y < surf.height; y++) {
            const docY = Math.round(layerY + (y / Math.max(1, surf.height)) * layerH);
            for (let x = 0; x < surf.width; x++) {
              const docX = Math.round(layerX + (x / Math.max(1, surf.width)) * layerW);
              const idx = (y * surf.width + x) * 4;
              const alphaMask =
                docX >= 0 && docX < sw && docY >= 0 && docY < sh
                  ? selFull[(docY * sw + docX) * 4 + 3] / 255
                  : 0;
              if (alphaMask < 0.999) {
                nextFull[idx] = Math.round(prevFull[idx] * (1 - alphaMask) + nextFull[idx] * alphaMask);
                nextFull[idx + 1] = Math.round(prevFull[idx + 1] * (1 - alphaMask) + nextFull[idx + 1] * alphaMask);
                nextFull[idx + 2] = Math.round(prevFull[idx + 2] * (1 - alphaMask) + nextFull[idx + 2] * alphaMask);
                nextFull[idx + 3] = Math.round(prevFull[idx + 3] * (1 - alphaMask) + nextFull[idx + 3] * alphaMask);
              }
            }
          }
        }
        delta = surf.loadFromFullRgbaWithDelta(nextFull);
        if (target.technicalMapMeta) {
          syncTechnicalBufferFromOutput(target.id, out, target.technicalMapMeta.bitDepth);
        }
      } else if (
        filterType === 'glassmorphism' ||
        (filterType === 'bokeh-blur' &&
          customData.type === 'bokeh-blur' &&
          customData.depthSource === 'layer')
      ) {
        const prevFull = surf.readFullRgba();
        let backdropRgba: Uint8ClampedArray | undefined;
        if (filterType === 'glassmorphism') {
          const tIdx = currentLayers.findIndex(l => l.id === layerId);
          const belowLayers = tIdx > 0 ? currentLayers.slice(0, tIdx) : [];
          const bgSid = `surf_glass_bg_${Date.now()}`;
          const bgSurf = await renderDocumentToSurfaceSmart(
            bgSid,
            currentDoc,
            belowLayers,
            surfaceStore,
            { includeBackground: true }
          );
          const bgDoc = bgSurf.readFullRgba();
          surfaceStore.delete(bgSid);
          if (
            surf.width === currentDoc.width &&
            surf.height === currentDoc.height &&
            layerX === 0 &&
            layerY === 0
          ) {
            backdropRgba = bgDoc;
          } else {
            const aligned = new Uint8ClampedArray(surf.width * surf.height * 4);
            const sx = layerW / Math.max(1, surf.width);
            const sy = layerH / Math.max(1, surf.height);
            for (let yy = 0; yy < surf.height; yy++) {
              const dy = Math.min(currentDoc.height - 1, Math.max(0, Math.round(layerY + yy * sy)));
              for (let xx = 0; xx < surf.width; xx++) {
                const dx = Math.min(currentDoc.width - 1, Math.max(0, Math.round(layerX + xx * sx)));
                const sp = (dy * currentDoc.width + dx) * 4;
                const dp = (yy * surf.width + xx) * 4;
                aligned[dp] = bgDoc[sp];
                aligned[dp + 1] = bgDoc[sp + 1];
                aligned[dp + 2] = bgDoc[sp + 2];
                aligned[dp + 3] = bgDoc[sp + 3];
              }
            }
            backdropRgba = aligned;
          }
        }
        const resolver = createTechnicalLayerResolver(currentLayers);
        const processed = applyProfessionalFilterCpu(
          prevFull,
          surf.width,
          surf.height,
          customData,
          {
            docWidth: currentDoc.width,
            docHeight: currentDoc.height,
            offsetX: layerX,
            offsetY: layerY,
            scaleX: layerW / Math.max(1, surf.width),
            scaleY: layerH / Math.max(1, surf.height),
          },
          null,
          { backdropRgba, layerResolver: resolver }
        );
        const nextFull = new Uint8ClampedArray(processed);
        if (selClip) {
          const selFull = selClip.selSurface.readFullRgba();
          const sw = selClip.selSurface.width;
          const sh = selClip.selSurface.height;
          for (let y = 0; y < surf.height; y++) {
            const docY = Math.round(layerY + (y / Math.max(1, surf.height)) * layerH);
            for (let x = 0; x < surf.width; x++) {
              const docX = Math.round(layerX + (x / Math.max(1, surf.width)) * layerW);
              const idx = (y * surf.width + x) * 4;
              const alphaMask =
                docX >= 0 && docX < sw && docY >= 0 && docY < sh
                  ? selFull[(docY * sw + docX) * 4 + 3] / 255
                  : 0;
              if (alphaMask < 0.999) {
                nextFull[idx] = Math.round(prevFull[idx] * (1 - alphaMask) + nextFull[idx] * alphaMask);
                nextFull[idx + 1] = Math.round(prevFull[idx + 1] * (1 - alphaMask) + nextFull[idx + 1] * alphaMask);
                nextFull[idx + 2] = Math.round(prevFull[idx + 2] * (1 - alphaMask) + nextFull[idx + 2] * alphaMask);
                nextFull[idx + 3] = Math.round(prevFull[idx + 3] * (1 - alphaMask) + nextFull[idx + 3] * alphaMask);
              }
            }
          }
        }
        delta = surf.loadFromFullRgbaWithDelta(nextFull);
      } else {
        delta = await applyProfessionalFilterTiled(surf, customData, {
          selectionClip: selClip,
          docWidth: currentDoc.width,
          docHeight: currentDoc.height,
          layerX,
          layerY,
          layerWidth: layerW,
          layerHeight: layerH,
        });
      }
      if (!delta && !convertedToRaster) return;

      const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
      const nextBounds = surf.computeContentBounds();

      const updatedLayers = layersRef.current.map(l => {
        if (l.id !== layerId) return l;
        if (convertedToRaster) {
          return {
            ...l,
            type: 'raster' as const,
            x: 0,
            y: 0,
            width: currentDoc.width,
            height: currentDoc.height,
            rotation: 0,
            surfaceId: surf!.id,
            surfaceVersion: surf!.version,
            surfaceWidth: currentDoc.width,
            surfaceHeight: currentDoc.height,
            thumbnailUrl: thumb,
            imageDataUrl: '',
            svgDataUrl: undefined,
            contentBounds: nextBounds,
            objects: [],
          };
        }
        return {
          ...l,
          surfaceId: surf!.id,
          surfaceVersion: surf!.version,
          thumbnailUrl: thumb,
          imageDataUrl: '',
          contentBounds: nextBounds,
        };
      });
      const nextLayers = recomputeTechnicalDependencies(updatedLayers, [layerId]);
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setSelectedVectorObjectId(null);
      pushHistory(
        `Filtro Directo (${filterName})`,
        nextLayers,
        undefined,
        convertedToRaster || !delta ? undefined : [delta]
      );
    },
    [
      allocatePbrSurfaceId,
      closeModal,
      createTechnicalLayerResolver,
      docRef,
      getSelectionSurface,
      layersRef,
      onOpenPropertiesPanel,
      pushHistory,
      recomputeTechnicalDependencies,
      selectionStateRef,
      setActiveEditTarget,
      setActiveLayerId,
      setLayers,
      setMaskViewMode,
      setProjectStatusError,
      setSelectedLayerIds,
      setSelectedSmartFilterId,
      setSelectedVectorObjectId,
      syncTechnicalBufferFromOutput,
    ]
  );

  const handleApplyImageAdjustment = useCallback(
    (type: PixelAdjustmentType) => {
      const currentLayers = layersRef.current;
      const activeL = currentLayers.find(l => l.id === activeLayerId);
      if (!activeL) return;

      if (activeL.type === 'smart_object') {
        handleAddSmartFilter(activeL.id, type);
        return;
      }

      if (activeL.type === 'group' || activeL.type === 'adjustment') {
        setProjectStatusError(
          'Selecciona una capa rasterizada, de forma, texto o un Objeto Inteligente para aplicar un ajuste.'
        );
        return;
      }

      openModal({
        type: 'raster-adj-confirm',
        layerId: activeL.id,
        layerName: activeL.name,
        layerType: activeL.type,
        adjustmentType: type,
      });
    },
    [activeLayerId, handleAddSmartFilter, layersRef, openModal, setProjectStatusError]
  );

  const handleConfirmRasterAdjustment = useCallback(
    async (
      mode: 'smart-object' | 'destructive',
      adjustmentType: PixelAdjustmentType,
      layerId: string,
      customData?: AdjustmentLayerData
    ) => {
      closeModal();
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target || target.type === 'group' || target.type === 'adjustment') return;

      const adjData = customData ?? createDefaultAdjustmentData(adjustmentType);
      const filterName = getAdjustmentTypeName(adjustmentType);

      if (mode === 'smart-object') {
        const smartData =
          target.type === 'smart_object' && target.smartObjectData
            ? target.smartObjectData
            : {
                originalType: toSmartObjectOriginalType(target.type),
                originalObjects: target.objects ? JSON.parse(JSON.stringify(target.objects)) : [],
                originalImageDataUrl: target.imageDataUrl,
                originalSvgDataUrl: target.svgDataUrl,
                originalWidth: target.width,
                originalHeight: target.height,
                originalAdjustmentData: target.adjustmentData
                  ? JSON.parse(JSON.stringify(target.adjustmentData))
                  : undefined,
              };

        const filter = createSmartFilterItem(adjustmentType, undefined, adjData);
        const convertedBase: Layer = {
          ...target,
          type: 'smart_object',
          name: target.name.includes('(Objeto Inteligente)')
            ? target.name
            : `${target.name} (Objeto Inteligente)`,
          smartObjectData: smartData,
        };
        const withFilter = addSmartFilterToLayer(convertedBase, filter, () =>
          createWhiteLayerMask(docRef.current.width, docRef.current.height)
        );
        const nextLayers = currentLayers.map(l => (l.id === layerId ? withFilter : l));
        layersRef.current = nextLayers;
        setLayers(nextLayers);
        setActiveLayerId(layerId);
        setSelectedLayerIds([layerId]);
        setActiveEditTarget('layer');
        setMaskViewMode('normal');
        setSelectedSmartFilterId(filter.id);
        pushHistory(`Convertir y Añadir Filtro (${filterName})`, nextLayers);
        return;
      }

      const currentDoc = docRef.current;
      let surf: TiledSurface | undefined;
      let layerW = Math.max(1, Math.round(target.width || currentDoc.width));
      let layerH = Math.max(1, Math.round(target.height || currentDoc.height));
      let layerX = target.x || 0;
      let layerY = target.y || 0;
      let layerRot = target.rotation || 0;
      let convertedToRaster = false;

      if (target.type === 'raster') {
        const surfId = target.surfaceId || `surf_${target.id}`;
        surf = surfaceStore.get(surfId);
        if (!surf && target.imageDataUrl) {
          const decoded = await imageWorkerClient.decodeDataUrlToRgba(
            target.imageDataUrl,
            layerW,
            layerH,
            currentDoc.colorSpace
          );
          surf = surfaceStore.create(surfId, layerW, layerH, [0, 0, 0, 0]);
          surf.loadFromFullRgba(decoded);
        }
      } else if (target.type !== 'empty') {
        const surfId = `surf_${target.id}_${Date.now()}`;
        surf = await renderDocumentToSurfaceSmart(
          surfId,
          currentDoc,
          [
            {
              ...target,
              visible: true,
              opacity: 1,
              parentId: null,
              blendMode: 'normal',
              mask: undefined,
            },
          ],
          surfaceStore,
          { includeBackground: false }
        );
        layerW = currentDoc.width;
        layerH = currentDoc.height;
        layerX = 0;
        layerY = 0;
        layerRot = 0;
        convertedToRaster = true;
      }

      if (!surf) {
        setProjectStatusError('La capa activa no contiene píxeles para ajustar.');
        return;
      }

      const selClip = selectionStateRef.current.hasSelection
        ? {
            selSurface: getSelectionSurface(),
            layerRect: {
              x: layerX,
              y: layerY,
              width: layerW,
              height: layerH,
              rotation: layerRot,
            },
            surfWidth: surf.width,
            surfHeight: surf.height,
          }
        : undefined;

      const delta = await applyAdjustmentLayerTiled(surf, adjData, {
        selectionClip: selClip,
      });
      if (!delta && !convertedToRaster) return;
      const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
      const nextBounds = surf.computeContentBounds();

      const nextLayers = layersRef.current.map(l => {
        if (l.id !== layerId) return l;
        if (convertedToRaster) {
          return {
            ...l,
            type: 'raster' as const,
            x: 0,
            y: 0,
            width: currentDoc.width,
            height: currentDoc.height,
            rotation: 0,
            surfaceId: surf!.id,
            surfaceVersion: surf!.version,
            surfaceWidth: currentDoc.width,
            surfaceHeight: currentDoc.height,
            thumbnailUrl: thumb,
            imageDataUrl: '',
            svgDataUrl: undefined,
            contentBounds: nextBounds,
            objects: [],
          };
        }
        return {
          ...l,
          surfaceId: surf!.id,
          surfaceVersion: surf!.version,
          thumbnailUrl: thumb,
          imageDataUrl: '',
          contentBounds: nextBounds,
        };
      });
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setSelectedVectorObjectId(null);
      pushHistory(
        `Ajuste Directo (${filterName})`,
        nextLayers,
        undefined,
        convertedToRaster || !delta ? undefined : [delta]
      );
    },
    [
      closeModal,
      docRef,
      getSelectionSurface,
      layersRef,
      pushHistory,
      selectionStateRef,
      setActiveEditTarget,
      setActiveLayerId,
      setLayers,
      setMaskViewMode,
      setProjectStatusError,
      setSelectedLayerIds,
      setSelectedSmartFilterId,
      setSelectedVectorObjectId,
    ]
  );

  const handleUpdateSmartFilter = useCallback(
    (
      layerId: string,
      filterId: string,
      updates: Partial<SmartFilterItem>,
      actionName?: string | null
    ) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      const filter = target?.smartFilters?.find(f => f.id === filterId);
      if (!target || !filter) return;

      if (updates.data && isStage2PbrFilterType(updates.data.type)) {
        const upIds = getFilterUpstreamLayerIds(updates.data as ProfessionalFilterData);
        if (upIds.length > 0 && wouldCreateTechnicalDependencyCycle(currentLayers, layerId, upIds)) {
          setProjectStatusError('No se puede crear una dependencia circular entre mapas técnicos.');
          return;
        }
      }

      const updatedLayers = currentLayers.map(l => {
        if (l.id !== layerId) return l;
        const nextLayer = updateSmartFilterInLayer(l, filterId, updates);
        if (nextLayer.specialEffectMeta && updates.data) {
          let nextMeta: SpecialEffectLayerMeta | null = null;
          if (
            nextLayer.specialEffectMeta.kind === 'lens-flare' &&
            updates.data.type === 'lens-flare'
          ) {
            nextMeta = { kind: 'lens-flare', data: updates.data };
          } else if (
            nextLayer.specialEffectMeta.kind === 'glassmorphism' &&
            updates.data.type === 'glassmorphism'
          ) {
            nextMeta = { kind: 'glassmorphism', data: updates.data };
          }
          if (nextMeta) {
            return {
              ...nextLayer,
              specialEffectMeta: nextMeta,
            };
          }
        }
        return nextLayer;
      });
      const nextLayers = recomputeTechnicalDependencies(updatedLayers, [layerId]);
      layersRef.current = nextLayers;
      setLayers(nextLayers);

      if (actionName !== null) {
        const resolved =
          actionName ||
          (updates.enabled !== undefined
            ? `${updates.enabled ? 'Activar' : 'Ocultar'} Filtro ${filter.name}`
            : updates.opacity !== undefined
            ? `Opacidad de Filtro ${filter.name}`
            : updates.blendMode !== undefined
            ? `Modo de Fusión de Filtro ${filter.name}`
            : `Editar Filtro ${filter.name}`);
        pushHistory(resolved, nextLayers);
      }
    },
    [layersRef, pushHistory, recomputeTechnicalDependencies, setLayers, setProjectStatusError]
  );

  const handleUpdateSpecialEffectLayer = useCallback(
    (
      layerId: string,
      nextData: LensFlareData | GlassmorphismData,
      actionName?: string | null
    ) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target?.specialEffectMeta) return;
      const normalized = (normalizeFilterData(nextData, target.specialEffectMeta.kind) ??
        nextData) as LensFlareData | GlassmorphismData;

      const updatedLayers = currentLayers.map(l => {
        if (l.id !== layerId || !l.specialEffectMeta) return l;
        const matchingFilter = l.smartFilters?.find(f => f.type === l.specialEffectMeta?.kind);
        const withFilter = matchingFilter
          ? updateSmartFilterInLayer(l, matchingFilter.id, { data: normalized })
          : l;
        const nextBlendMode: BlendMode | undefined =
          normalized.type === 'lens-flare'
            ? normalized.blendMode === 'color-dodge' ||
              normalized.blendMode === 'lighten' ||
              normalized.blendMode === 'screen'
              ? normalized.blendMode
              : 'screen'
            : undefined;
        const nextMeta: SpecialEffectLayerMeta =
          normalized.type === 'lens-flare'
            ? { kind: 'lens-flare', data: normalized }
            : { kind: 'glassmorphism', data: normalized };
        return {
          ...withFilter,
          ...(nextBlendMode ? { blendMode: nextBlendMode } : {}),
          specialEffectMeta: nextMeta,
        };
      });
      const nextLayers = recomputeTechnicalDependencies(updatedLayers, [layerId]);
      layersRef.current = nextLayers;
      setLayers(nextLayers);

      if (actionName !== null) {
        pushHistory(actionName || `Editar ${target.name}`, nextLayers);
      }
    },
    [layersRef, pushHistory, recomputeTechnicalDependencies, setLayers]
  );

  const handleRemoveSmartFilter = useCallback(
    (layerId: string, filterId: string) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      const filter = target?.smartFilters?.find(f => f.id === filterId);
      if (!target || !filter) return;

      const updatedTarget = removeSmartFilterFromLayer(target, filterId);
      const updatedLayers = currentLayers.map(l => (l.id === layerId ? updatedTarget : l));
      const nextLayers = recomputeTechnicalDependencies(updatedLayers, [layerId]);
      layersRef.current = nextLayers;
      setLayers(nextLayers);

      if (selectedSmartFilterId === filterId) {
        const rem = updatedTarget.smartFilters || [];
        setSelectedSmartFilterId(rem.length > 0 ? rem[rem.length - 1].id : null);
      }
      if (!updatedTarget.smartFilters || updatedTarget.smartFilters.length === 0) {
        if (activeLayerId === layerId && activeEditTarget === 'filter-mask') {
          setActiveEditTarget('layer');
          setMaskViewMode('normal');
        }
      }
      pushHistory(`Eliminar Filtro Inteligente (${filter.name})`, nextLayers);
    },
    [
      activeEditTarget,
      activeLayerId,
      layersRef,
      pushHistory,
      recomputeTechnicalDependencies,
      selectedSmartFilterId,
      setActiveEditTarget,
      setLayers,
      setMaskViewMode,
      setSelectedSmartFilterId,
    ]
  );

  const handleClearAllSmartFilters = useCallback(
    (layerId: string) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target || target.type !== 'smart_object' || !target.smartFilters?.length) return;

      const updatedLayers = currentLayers.map(l => {
        if (l.id !== layerId) return l;
        const {
          smartFilters: _sf,
          smartFiltersEnabled: _sfe,
          smartFiltersCollapsed: _sfc,
          smartFiltersMask: _sfm,
          ...rest
        } = l;
        return rest as Layer;
      });
      const nextLayers = recomputeTechnicalDependencies(updatedLayers, [layerId]);
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      if (activeLayerId === layerId) {
        setSelectedSmartFilterId(null);
        if (activeEditTarget === 'filter-mask') {
          setActiveEditTarget('layer');
          setMaskViewMode('normal');
        }
      }
      pushHistory(`Eliminar Filtros Inteligentes (${target.name})`, nextLayers);
    },
    [
      activeEditTarget,
      activeLayerId,
      layersRef,
      pushHistory,
      recomputeTechnicalDependencies,
      setActiveEditTarget,
      setLayers,
      setMaskViewMode,
      setSelectedSmartFilterId,
    ]
  );

  const handleReorderSmartFilters = useCallback(
    (
      layerId: string,
      sourceFilterId: string,
      targetFilterId: string,
      position: 'above' | 'below'
    ) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target?.smartFilters) return;
      const updated = reorderSmartFiltersInLayer(target, sourceFilterId, targetFilterId, position);
      if (updated === target) return;
      const updatedLayers = currentLayers.map(l => (l.id === layerId ? updated : l));
      const nextLayers = recomputeTechnicalDependencies(updatedLayers, [layerId]);
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(`Reordenar Filtros Inteligentes (${target.name})`, nextLayers);
    },
    [layersRef, pushHistory, recomputeTechnicalDependencies, setLayers]
  );

  const handleDuplicateSmartFilter = useCallback(
    (layerId: string, filterId: string) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target) return;
      const { layer: updated, duplicated } = duplicateSmartFilterInLayer(target, filterId);
      if (!duplicated) return;
      const updatedLayers = currentLayers.map(l => (l.id === layerId ? updated : l));
      const nextLayers = recomputeTechnicalDependencies(updatedLayers, [layerId]);
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setActiveLayerId(layerId);
      setSelectedLayerIds([layerId]);
      setActiveEditTarget('layer');
      setSelectedSmartFilterId(duplicated.id);
      pushHistory(`Duplicar Filtro Inteligente (${duplicated.name})`, nextLayers);
    },
    [
      layersRef,
      pushHistory,
      recomputeTechnicalDependencies,
      setActiveEditTarget,
      setActiveLayerId,
      setLayers,
      setSelectedLayerIds,
      setSelectedSmartFilterId,
    ]
  );

  const handleCopySmartFilterToLayer = useCallback(
    (sourceLayerId: string, filterId: string | null, targetLayerId: string) => {
      const currentLayers = layersRef.current;
      const targetLayer = currentLayers.find(l => l.id === targetLayerId);
      const currentDoc = docRef.current;
      const result = copySmartFiltersBetweenLayers(
        currentLayers,
        sourceLayerId,
        filterId,
        targetLayerId,
        {
          createDefaultMask: () => createWhiteLayerMask(currentDoc.width, currentDoc.height),
          cloneFilterMask: (srcMask: LayerMask): LayerMask => {
            const clonedMaskId = `mask_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            let clonedSurfId = srcMask.surfaceId;
            if (srcMask.surfaceId && surfaceStore.has(srcMask.surfaceId)) {
              clonedSurfId = `surf_${clonedMaskId}`;
              surfaceStore.clone(srcMask.surfaceId, clonedSurfId);
            }
            return {
              ...srcMask,
              id: clonedMaskId,
              surfaceId: clonedSurfId,
            };
          },
        }
      );
      if (!result) return;

      const nextLayers = recomputeTechnicalDependencies(result.layers, [targetLayerId]);
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setActiveLayerId(targetLayerId);
      setSelectedLayerIds([targetLayerId]);
      setActiveEditTarget('layer');
      setMaskViewMode('normal');
      const lastCopied = result.copiedFilters[result.copiedFilters.length - 1];
      if (lastCopied) {
        setSelectedSmartFilterId(lastCopied.id);
      }
      const targetName = targetLayer?.name || 'Capa';
      const label = result.copiedStack
        ? `Duplicar Filtros Inteligentes a ${targetName}`
        : `Duplicar Filtro Inteligente (${lastCopied?.name || 'Filtro'}) a ${targetName}`;
      pushHistory(label, nextLayers);
    },
    [
      docRef,
      layersRef,
      pushHistory,
      recomputeTechnicalDependencies,
      setActiveEditTarget,
      setActiveLayerId,
      setLayers,
      setMaskViewMode,
      setSelectedLayerIds,
      setSelectedSmartFilterId,
    ]
  );

  const handleToggleAllSmartFilters = useCallback(
    (layerId: string, forceEnabled?: boolean) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target || target.type !== 'smart_object') return;
      const updated = toggleAllSmartFiltersInLayer(target, forceEnabled);
      const updatedLayers = currentLayers.map(l => (l.id === layerId ? updated : l));
      const nextLayers = recomputeTechnicalDependencies(updatedLayers, [layerId]);
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(
        updated.smartFiltersEnabled === false
          ? `Ocultar Filtros Inteligentes (${target.name})`
          : `Mostrar Filtros Inteligentes (${target.name})`,
        nextLayers
      );
    },
    [layersRef, pushHistory, recomputeTechnicalDependencies, setLayers]
  );

  const handleToggleSmartFiltersCollapsed = useCallback(
    (layerId: string) => {
      const currentLayers = layersRef.current;
      const nextLayers = currentLayers.map(l =>
        l.id === layerId ? { ...l, smartFiltersCollapsed: !l.smartFiltersCollapsed } : l
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
    },
    [layersRef, setLayers]
  );

  const handleToggleClippingMask = useCallback(
    (layerId?: string) => {
      const currentLayers = layersRef.current;
      const targetIds = layerId
        ? [layerId]
        : selectedLayerIds.length > 0
        ? selectedLayerIds
        : activeLayerId
        ? [activeLayerId]
        : [];
      if (targetIds.length === 0) return;

      const { layers: nextLayers, clipped, changed } = toggleClippingMasksForSelection(
        currentLayers,
        targetIds
      );
      if (!changed) return;
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      const singleTarget =
        targetIds.length === 1 ? currentLayers.find(l => l.id === targetIds[0]) : undefined;
      const label = singleTarget
        ? clipped
          ? `Crear máscara de recorte (${singleTarget.name})`
          : `Soltar máscara de recorte (${singleTarget.name})`
        : clipped
        ? 'Crear máscaras de recorte'
        : 'Soltar máscaras de recorte';
      pushHistory(label, nextLayers);
    },
    [activeLayerId, layersRef, pushHistory, selectedLayerIds, setLayers]
  );

  const handleReleaseClippingGroup = useCallback(
    (layerId?: string) => {
      const targetId = layerId || activeLayerId;
      if (!targetId) return;
      const currentLayers = layersRef.current;
      const { layers: nextLayers, changed } = releaseClippingGroupForLayer(currentLayers, targetId);
      if (!changed) return;
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory('Soltar todas las máscaras de recorte', nextLayers);
    },
    [activeLayerId, layersRef, pushHistory, setLayers]
  );

  const handleUpdateLayerStyles = useCallback(
    (
      layerId: string,
      styles: LayerStylesConfig | undefined,
      actionName: string | null = 'Estilos de capa'
    ) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target || target.type === 'group') return;

      const normalized =
        styles && hasAnyLayerStyleConfigured(styles)
          ? cloneLayerStyles(normalizeLayerStyles(styles))
          : undefined;

      const nextLayers = currentLayers.map(l => {
        if (l.id !== layerId) return l;
        if (!normalized) {
          const { layerStyles: _removed, ...rest } = l;
          return rest as Layer;
        }
        return { ...l, layerStyles: normalized };
      });
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      if (actionName !== null) {
        pushHistory(`${actionName} (${target.name})`, nextLayers);
      }
    },
    [layersRef, pushHistory, setLayers]
  );

  const handleCopyLayerStyle = useCallback(
    (layerId?: string) => {
      const targetId = layerId || activeLayerId;
      const target = layersRef.current.find(l => l.id === targetId);
      if (!target?.layerStyles || !hasAnyLayerStyleConfigured(target.layerStyles)) return;
      const cloned = cloneLayerStyles(target.layerStyles);
      if (cloned) setCopiedLayerStyle(cloned);
    },
    [activeLayerId, layersRef]
  );

  const handlePasteLayerStyle = useCallback(
    (layerId?: string) => {
      if (!copiedLayerStyle) return;
      const targetId = layerId || activeLayerId;
      handleUpdateLayerStyles(targetId, cloneLayerStyles(copiedLayerStyle), 'Pegar estilo de capa');
    },
    [activeLayerId, copiedLayerStyle, handleUpdateLayerStyles]
  );

  const handleClearLayerStyles = useCallback(
    (layerId?: string) => {
      const targetId = layerId || activeLayerId;
      const target = layersRef.current.find(l => l.id === targetId);
      if (!target?.layerStyles) return;
      handleUpdateLayerStyles(targetId, undefined, 'Borrar estilos de capa');
    },
    [activeLayerId, handleUpdateLayerStyles, layersRef]
  );

  return {
    hasCopiedLayerStyle: Boolean(copiedLayerStyle),
    handleApplyAdjustments,
    handleApplyFastFilter,
    handleApplyCurves,
    handleSelectSmartFilter,
    handleAddSmartFilter,
    handleOpenProfessionalFilter,
    handleConfirmProfessionalFilter,
    handleApplyImageAdjustment,
    handleConfirmRasterAdjustment,
    handleUpdateSmartFilter,
    handleUpdateSpecialEffectLayer,
    handleRemoveSmartFilter,
    handleClearAllSmartFilters,
    handleReorderSmartFilters,
    handleDuplicateSmartFilter,
    handleCopySmartFilterToLayer,
    handleToggleAllSmartFilters,
    handleToggleSmartFiltersCollapsed,
    handleToggleClippingMask,
    handleReleaseClippingGroup,
    handleUpdateLayerStyles,
    handleCopyLayerStyle,
    handlePasteLayerStyle,
    handleClearLayerStyles,
  };
}
