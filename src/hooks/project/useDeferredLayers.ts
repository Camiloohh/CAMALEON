/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useRef } from 'react';
import { applyHydratedPatchesToLayerList } from '../../state/historyMachine';
import { surfaceStore } from '../../engine/SurfaceStore';
import { isLayerEffectivelyVisible } from '../../utils/layerVisibility';
import type { DeferredCamiLayerHydrator, HydratedDeferredLayerPatch } from '../../utils/projectFile';
import { technicalMapStore } from '../../pbr/technicalMapStore';
import type { UseProjectLifecycleParams } from './types';

type Params = Pick<UseProjectLifecycleParams,
    'layers' | 'layersRef' | 'activeLayerId' | 'selectedLayerIds' | 'setLayers'
    | 'dispatchHistory' | 'getWorkspaceTabsState' | 'onPatchWorkspaceTabsHydratedLayers'
>;

export function useDeferredLayers(
  {
    layers,
    layersRef,
    activeLayerId,
    selectedLayerIds,
    setLayers,
    dispatchHistory,
    getWorkspaceTabsState,
    onPatchWorkspaceTabsHydratedLayers,
  }: Params
) {
  const pendingHydratorsRef = useRef(new Map<string, DeferredCamiLayerHydrator>());

  useEffect(() => {
    const state = getWorkspaceTabsState?.();
    if (!state) return;
    for (const [id, reader] of pendingHydratorsRef.current) {
      if (state.tabs.some(tab => tab.tabId === id)) continue;
      pendingHydratorsRef.current.delete(id);
      void reader.dispose();
    }
  });

  useEffect(() => {
    const hydrators = pendingHydratorsRef.current;
    return () => {
      for (const hydrator of hydrators.values()) {
        void hydrator.dispose();
      }
      hydrators.clear();
    };
  }, []);

  const applyHydratedPatches = useCallback(
    (patches: HydratedDeferredLayerPatch[]) => {
      if (patches.length === 0) return;
      const patchByLayerId = new Map<string, HydratedDeferredLayerPatch>();
      for (const patch of patches) {
        surfaceStore.mergeFrom(patch.hydratedStore);
        if (patch.pbr16Bit) {
          technicalMapStore.set(
            patch.layerId,
            patch.pbr16Bit.width,
            patch.pbr16Bit.height,
            patch.pbr16Bit.channels,
            patch.pbr16Bit.bitDepth,
            patch.pbr16Bit.u16
          );
        }
        patchByLayerId.set(patch.layerId, patch);
      }

      layersRef.current = applyHydratedPatchesToLayerList(layersRef.current, patchByLayerId);
      setLayers(prev => applyHydratedPatchesToLayerList(prev, patchByLayerId));
      dispatchHistory({ type: 'PATCH_HYDRATED_LAYERS', patches: patchByLayerId });
      onPatchWorkspaceTabsHydratedLayers?.(patchByLayerId);
    },
    [dispatchHistory, layersRef, onPatchWorkspaceTabsHydratedLayers, setLayers]
  );

  // A save must wait for any in-flight visibility change, including its history patch.
  const hydrationQueues = useRef(new WeakMap<DeferredCamiLayerHydrator, Promise<void>>());
  const ensureDeferredLayersHydrated = useCallback(
    async (layerIds?: readonly string[], owner = getWorkspaceTabsState?.()?.activeTabId || 'default') => {
      const reader = pendingHydratorsRef.current.get(owner);
      if (!reader) return [];
      const previous = hydrationQueues.current.get(reader) ?? Promise.resolve();
      const task = previous.then(async () => {
        if (pendingHydratorsRef.current.get(owner) !== reader) return [];
        const patches = layerIds ? await reader.hydrateLayers(layerIds) : await reader.hydrateAll();
        if (pendingHydratorsRef.current.get(owner) !== reader) return [];
        if (patches.length) applyHydratedPatches(patches);
        if (!reader.hasPending()) pendingHydratorsRef.current.delete(owner);
        return patches;
      });
      // Propagate the error to this caller but allow the next request to retry.
      hydrationQueues.current.set(reader, task.then(() => undefined, () => undefined));
      return task;
    },
    [applyHydratedPatches, getWorkspaceTabsState]
  );

  // Hydrate deferred hidden layers seamlessly when they become visible, soloed, or selected
  useEffect(() => {
    const reader = pendingHydratorsRef.current.get(getWorkspaceTabsState?.()?.activeTabId || 'default');
    if (!reader) return;
    const layerById = new Map(layers.map(l => [l.id, l]));
    const neededIds = new Set<string>();
    if (activeLayerId) neededIds.add(activeLayerId);
    if (selectedLayerIds) {
      for (const id of selectedLayerIds) neededIds.add(id);
    }
    for (const layer of layers) {
      if (isLayerEffectivelyVisible(layer, layerById)) {
        neededIds.add(layer.id);
      }
    }
    const pendingToHydrate = [...neededIds].filter(id => reader.isLayerPending(id));
    if (pendingToHydrate.length > 0) {
      void ensureDeferredLayersHydrated(pendingToHydrate);
    }
  }, [activeLayerId, ensureDeferredLayersHydrated, getWorkspaceTabsState, layers, selectedLayerIds]);

  return { pendingHydratorsRef, ensureDeferredLayersHydrated };
}
