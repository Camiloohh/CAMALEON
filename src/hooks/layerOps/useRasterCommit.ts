/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback } from 'react';
import { Layer } from '../../types/editor';
import { surfaceStore } from '../../engine/SurfaceStore';
import { TiledSurface, TileSurfaceDelta } from '../../engine/TiledSurface';
import { technicalMapStore } from '../../pbr';
import type { UseLayerCrudAndVectorOpsParams } from './useLayerCrudAndVectorOps';

export function syncTechnicalStroke(layer: Layer, surface: TiledSurface, delta: TileSurfaceDelta) {
  if (!layer.technicalMapMeta) return;
  const { role, bitDepth } = layer.technicalMapMeta;
  technicalMapStore.commitStroke(layer.id, surface, delta, {
    channels: role === 'normal' || role === 'packed' || role === 'seamless' ? 4 : 1,
    bitDepth,
  });
}


type RasterCommitParams = Pick<UseLayerCrudAndVectorOpsParams,
  'docRef' | 'layersRef' | 'pushHistory' | 'recomputeTechnicalDependencies' | 'setLayers'
>;

// Keep native PBR samples and dependent maps attached to the same undo entry.
export function useRasterCommit({
  docRef, layersRef, pushHistory, recomputeTechnicalDependencies, setLayers,
}: RasterCommitParams) {
  return useCallback(
    (
      layerId: string,
      payload: {
        surfaceId: string;
        surfaceVersion: number;
        thumbnailUrl: string;
        delta: TileSurfaceDelta;
        bounds?: { x: number; y: number; width: number; height: number } | null;
        layerRectUpdates?: { x: number; y: number; width: number; height: number };
        actionName: string;
      }
    ) => {
      const targetLayer = layersRef.current.find(l => l.id === layerId);
      const editedSurf = surfaceStore.get(payload.surfaceId);
      if (targetLayer && editedSurf) syncTechnicalStroke(targetLayer, editedSurf, payload.delta);
      const updatedLayers = layersRef.current.map(l =>
        l.id === layerId
          ? {
              ...l,
              type: l.type === 'empty' ? ('raster' as const) : l.type,
              ...(payload.layerRectUpdates
                ? {
                    x: payload.layerRectUpdates.x,
                    y: payload.layerRectUpdates.y,
                    width: payload.layerRectUpdates.width,
                    height: payload.layerRectUpdates.height,
                  }
                : {
                    width: l.width || docRef.current.width,
                    height: l.height || docRef.current.height,
                  }),
              surfaceId: payload.surfaceId,
              surfaceVersion: payload.surfaceVersion,
              surfaceWidth: editedSurf?.width ?? l.surfaceWidth,
              surfaceHeight: editedSurf?.height ?? l.surfaceHeight,
              thumbnailUrl: payload.thumbnailUrl,
              imageDataUrl: '',
              contentBounds: payload.bounds !== undefined ? payload.bounds : l.contentBounds,
              ...(l.technicalMapMeta
                ? {
                    technicalMapMeta: {
                      ...l.technicalMapMeta,
                      manuallyEdited: true,
                    },
                  }
                : {}),
            }
          : l
      );
      const nextLayers = technicalMapStore.trackRecomputed(payload.delta, () =>
        recomputeTechnicalDependencies(updatedLayers, [layerId])
      );
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(payload.actionName, nextLayers, undefined, [payload.delta]);
    },
    [docRef, layersRef, pushHistory, recomputeTechnicalDependencies, setLayers]
  );
}
