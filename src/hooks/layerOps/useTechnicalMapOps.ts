/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useRef } from 'react';
import {
  DocumentSettings,
  Layer,
  SerializedSelectionSnapshot,
  TechnicalMapLayerMeta,
} from '../../types/editor';
import { ProfessionalFilterData } from '../../filters/types';
import { applySmartFilterStackToRgba } from '../../utils/smartFilterEngine';
import {
  buildPbrSourceFromLayer,
  clampU16,
  createLayerPbrResolver,
  evaluatePbrFilter,
  getFilterUpstreamLayerIds,
  PbrSourceImage,
  resolveDownstreamTechnicalOrder,
  technicalMapStore,
  wouldCreateTechnicalDependencyCycle,
} from '../../pbr';
import { surfaceStore } from '../../engine/SurfaceStore';
import { TileSurfaceDelta } from '../../engine/TiledSurface';

export interface UseTechnicalMapOpsParams {
  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  setLayers: React.Dispatch<React.SetStateAction<Layer[]>>;
  setProjectStatusError: React.Dispatch<React.SetStateAction<string | null>>;
  pushHistory: (
    actionName: string,
    newLayers: Layer[],
    newDoc?: DocumentSettings,
    deltas?: TileSurfaceDelta[],
    selectionOverride?: SerializedSelectionSnapshot | null
  ) => void;
}

export function unlinkDeletedTechnicalSources(
  remaining: Layer[],
  deletedIds: Set<string>
): Layer[] {
  for (const delId of deletedIds) {
    technicalMapStore.delete(delId);
  }
  return remaining.map(l => {
    if (!l.technicalMapMeta) return l;
    const meta = l.technicalMapMeta;
    const hasBrokenSource = meta.sourceLayerId && deletedIds.has(meta.sourceLayerId);
    const hasBrokenFilterSource =
      'sourceLayerId' in meta.filterData &&
      typeof meta.filterData.sourceLayerId === 'string' &&
      deletedIds.has(meta.filterData.sourceLayerId);
    let nextFilterData = meta.filterData;
    if (hasBrokenFilterSource) {
      nextFilterData = { ...meta.filterData, sourceLayerId: null } as ProfessionalFilterData;
    }
    if (nextFilterData.type === 'channel-packing') {
      const channels = ['r', 'g', 'b', 'a'] as const;
      let changedPack = false;
      const packCopy = { ...nextFilterData };
      for (const ch of channels) {
        const route = packCopy[ch];
        if (route.layerId && deletedIds.has(route.layerId)) {
          packCopy[ch] = { ...route, kind: 'self', layerId: null };
          changedPack = true;
        }
      }
      if (changedPack) nextFilterData = packCopy;
    }
    if (!hasBrokenSource && nextFilterData === meta.filterData) return l;
    return {
      ...l,
      technicalMapMeta: {
        ...meta,
        sourceLayerId: hasBrokenSource ? null : meta.sourceLayerId,
        filterData: nextFilterData,
      },
    };
  });
}

export function useTechnicalMapOps({
  docRef,
  layersRef,
  setLayers,
  setProjectStatusError,
  pushHistory,
}: UseTechnicalMapOpsParams) {
  const pbrSurfaceSeqRef = useRef(0);

  const syncTechnicalBufferFromOutput = useCallback(
    (
      layerId: string,
      out: ReturnType<typeof evaluatePbrFilter>,
      bitDepth: 8 | 16
    ) => {
      const channels: 1 | 4 = out.u16Channels ?? 4;
      if (out.u16 && out.u16.length >= out.width * out.height * channels) {
        technicalMapStore.set(layerId, out.width, out.height, channels, bitDepth, out.u16);
        return;
      }
      const px = out.width * out.height;
      const u16 = new Uint16Array(px * channels);
      if (channels === 1) {
        for (let i = 0; i < px; i++) {
          const p = i * 4;
          u16[i] = clampU16(
            Math.round(
              (0.2126 * out.rgba[p] + 0.7152 * out.rgba[p + 1] + 0.0722 * out.rgba[p + 2]) * 257
            )
          );
        }
      } else {
        for (let i = 0; i < px * 4; i++) {
          u16[i] = out.rgba[i] * 257;
        }
      }
      technicalMapStore.set(layerId, out.width, out.height, channels, bitDepth, u16);
    },
    []
  );

  const createTechnicalLayerResolver = useCallback(
    (allLayers: Layer[]) => {
      const baseResolver = createLayerPbrResolver(allLayers, surfaceStore);
      const currentDoc = docRef.current;
      const cache = new Map<string, PbrSourceImage | null>();
      return (id: string): PbrSourceImage | null => {
        if (cache.has(id)) return cache.get(id) ?? null;
        const srcLayer = allLayers.find(l => l.id === id);
        if (!srcLayer) {
          cache.set(id, null);
          return null;
        }
        const base = baseResolver(id);
        if (!base) {
          cache.set(id, null);
          return null;
        }
        if (
          srcLayer.type === 'smart_object' &&
          srcLayer.smartFilters &&
          srcLayer.smartFilters.length > 0 &&
          srcLayer.smartFiltersEnabled !== false
        ) {
          const filtered = applySmartFilterStackToRgba(
            base.rgba,
            base.width,
            base.height,
            srcLayer,
            null,
            { docWidth: currentDoc.width, docHeight: currentDoc.height },
            {
              layerResolver: baseResolver,
              includeVisualPreview: false,
            }
          );
          const resolved: PbrSourceImage = {
            ...base,
            rgba: filtered,
            u16: undefined,
            u16Channels: undefined,
          };
          cache.set(id, resolved);
          return resolved;
        }
        cache.set(id, base);
        return base;
      };
    },
    [docRef]
  );

  const evaluateSingleTechnicalLayer = useCallback(
    (
      layer: Layer,
      _allLayers: Layer[],
      resolver: (id: string) => PbrSourceImage | null
    ): Layer => {
      const meta = layer.technicalMapMeta;
      if (!meta) return layer;

      const sourceId =
        meta.sourceLayerId ||
        ('sourceLayerId' in meta.filterData && typeof meta.filterData.sourceLayerId === 'string'
          ? meta.filterData.sourceLayerId
          : null);
      const selfSrc =
        (sourceId ? resolver(sourceId) : null) ?? buildPbrSourceFromLayer(layer, surfaceStore);
      if (!selfSrc) return layer;

      const out = evaluatePbrFilter(selfSrc, meta.filterData, {
        layerResolver: resolver,
        includeVisualPreview: false,
      });

      pbrSurfaceSeqRef.current += 1;
      const nextSurfId = `surf_${layer.id}_pbr_${pbrSurfaceSeqRef.current}`;
      const surf = surfaceStore.create(nextSurfId, out.width, out.height, [0, 0, 0, 0]);
      surf.loadFromFullRgba(out.rgba);
      syncTechnicalBufferFromOutput(layer.id, out, meta.bitDepth);

      return {
        ...layer,
        type: 'raster',
        width: out.width,
        height: out.height,
        surfaceId: nextSurfId,
        surfaceVersion: surf.version,
        surfaceWidth: out.width,
        surfaceHeight: out.height,
        thumbnailUrl: surfaceStore.renderThumbnailDataUrl(nextSurfId),
        imageDataUrl: '',
        contentBounds: surf.computeContentBounds(),
        technicalMapMeta: {
          ...meta,
          manuallyEdited: false,
        },
      };
    },
    [syncTechnicalBufferFromOutput]
  );

  const recomputeTechnicalDependencies = useCallback(
    (
      baseLayers: Layer[],
      changedLayerIds: string[],
      options?: { forceTargetId?: string }
    ): Layer[] => {
      const downstreamIds = resolveDownstreamTechnicalOrder(baseLayers, changedLayerIds);
      const orderedIds = options?.forceTargetId
        ? [
            options.forceTargetId,
            ...downstreamIds.filter(id => id !== options.forceTargetId),
          ]
        : downstreamIds;
      if (orderedIds.length === 0) return baseLayers;

      const workingLayers = [...baseLayers];
      for (const depId of orderedIds) {
        const idx = workingLayers.findIndex(l => l.id === depId);
        if (idx === -1) continue;
        const depLayer = workingLayers[idx];
        if (!depLayer.technicalMapMeta) continue;
        if (
          depId !== options?.forceTargetId &&
          (!depLayer.technicalMapMeta.autoUpdate || depLayer.technicalMapMeta.manuallyEdited)
        ) {
          continue;
        }
        const resolver = createTechnicalLayerResolver(workingLayers);
        const updated = evaluateSingleTechnicalLayer(depLayer, workingLayers, resolver);
        workingLayers[idx] = updated;
      }
      return workingLayers;
    },
    [createTechnicalLayerResolver, evaluateSingleTechnicalLayer]
  );

  const allocatePbrSurfaceId = useCallback((layerId: string) => {
    pbrSurfaceSeqRef.current += 1;
    return `surf_${layerId}_pbr_${pbrSurfaceSeqRef.current}`;
  }, []);

  const handleUpdateTechnicalLayer = useCallback(
    (
      layerId: string,
      updates: Partial<TechnicalMapLayerMeta>,
      actionName?: string | null,
      options?: { visualPreviewOnly?: boolean }
    ) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target?.technicalMapMeta) return;

      const mergedMeta: TechnicalMapLayerMeta = {
        ...target.technicalMapMeta,
        ...updates,
      };
      const candSources = [
        mergedMeta.sourceLayerId,
        ...getFilterUpstreamLayerIds(mergedMeta.filterData),
      ];
      if (wouldCreateTechnicalDependencyCycle(currentLayers, layerId, candSources)) {
        setProjectStatusError('No se puede crear una dependencia circular entre capas técnicas.');
        return;
      }

      const updatedLayers = currentLayers.map(l =>
        l.id === layerId ? { ...l, technicalMapMeta: mergedMeta } : l
      );

      const shouldRecompute =
        !options?.visualPreviewOnly &&
        updates.manuallyEdited !== true &&
        (updates.filterData !== undefined ||
          updates.sourceLayerId !== undefined ||
          updates.bitDepth !== undefined ||
          updates.autoUpdate === true);

      const nextLayers = shouldRecompute
        ? recomputeTechnicalDependencies(updatedLayers, [layerId], {
            forceTargetId: layerId,
          })
        : updatedLayers;

      layersRef.current = nextLayers;
      setLayers(nextLayers);

      if (actionName !== null) {
        pushHistory(actionName || `Editar Mapa Técnico (${target.name})`, nextLayers);
      }
    },
    [layersRef, pushHistory, recomputeTechnicalDependencies, setLayers, setProjectStatusError]
  );

  const handleForceRecomputeTechnicalLayer = useCallback(
    (layerId: string) => {
      const currentLayers = layersRef.current;
      const target = currentLayers.find(l => l.id === layerId);
      if (!target?.technicalMapMeta) return;
      const nextLayers = recomputeTechnicalDependencies(currentLayers, [layerId], {
        forceTargetId: layerId,
      });
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(`Recalcular Mapa Técnico (${target.name})`, nextLayers);
    },
    [layersRef, pushHistory, recomputeTechnicalDependencies, setLayers]
  );

  return {
    allocatePbrSurfaceId,
    syncTechnicalBufferFromOutput,
    createTechnicalLayerResolver,
    evaluateSingleTechnicalLayer,
    recomputeTechnicalDependencies,
    handleUpdateTechnicalLayer,
    handleForceRecomputeTechnicalLayer,
  };
}
