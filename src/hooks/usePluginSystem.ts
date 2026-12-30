/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { renderDocumentToSurfaceSmart } from '../engine/gpuExporter';
import { surfaceStore } from '../engine/SurfaceStore';
import type { TiledSurface, TileSurfaceDelta } from '../engine/TiledSurface';
import { imageWorkerClient } from '../engine/workerClient';
import {
  fetchPluginPackageFromHttpsUrl,
  parsePluginPackageBuffer,
  resolveFilterParams,
} from '../plugins/manifest';
import {
  applyFilteredPixelsWithSelectionMask,
  applyPluginCommandMutationsToState,
  buildSafeDocumentSnapshot,
} from '../plugins/pluginHostBridge';
import { PluginRuntimeManager } from '../plugins/pluginManager';
import {
  clearPluginStore,
  listInstalledPlugins,
  removeInstalledPlugin,
  saveInstalledPlugin,
  setPluginEnabled,
} from '../plugins/pluginStore';
import { createCatalogPluginPackage } from '../plugins/communityCatalog';
import {
  createStarterPluginPackage,
  createStarterStudioPackPackage,
} from '../plugins/starterTemplates';
import type {
  InstalledPluginRecord,
  ParsedPluginPackage,
  PluginCommandMutation,
  PluginExportResult,
  PluginLogEntry,
  PluginPanelUiBlock,
  PluginParamValue,
  PluginPermission,
  PluginRuntimeEntry,
  RegisteredPluginCommandItem,
  RegisteredPluginExporterItem,
  RegisteredPluginFilterItem,
  RegisteredPluginPanelItem,
  SafePluginPixelBuffer,
} from '../plugins/types';
import type { ActiveModalState } from '../state/editorMachines';
import type {
  DocumentSettings,
  Layer,
  SelectionState,
  SerializedSelectionSnapshot,
} from '../types/editor';

export interface UsePluginSystemParams {
  updateSmartContent: (id: string, image: {
    newImageDataUrl: string; newImageWidth: number; newImageHeight: number;
  }) => Promise<void>;
  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  activeLayerId: string;
  selectionStateRef: React.MutableRefObject<SelectionState>;
  getSelectionSurface: () => TiledSurface;
  setLayers: React.Dispatch<React.SetStateAction<Layer[]>>;
  setActiveLayerId: React.Dispatch<React.SetStateAction<string>>;
  setSelectedLayerIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedVectorObjectId: React.Dispatch<React.SetStateAction<string | null>>;
  setProjectStatusError: React.Dispatch<React.SetStateAction<string | null>>;
  setRetouchNotice: React.Dispatch<
    React.SetStateAction<{ type: 'info' | 'error'; message: string } | null>
  >;
  recomputeTechnicalDependencies: (
    baseLayers: Layer[],
    changedLayerIds: string[],
    options?: { forceTargetId?: string }
  ) => Layer[];
  openModal: (modal: Exclude<ActiveModalState, { type: 'none' }>) => void;
  closeModal: () => void;
  pushHistory: (
    actionName: string,
    newLayers: Layer[],
    newDoc?: DocumentSettings,
    deltas?: TileSurfaceDelta[],
    selectionOverride?: SerializedSelectionSnapshot | null
  ) => void;
}

export function usePluginSystem({
  updateSmartContent,
  docRef,
  layersRef,
  activeLayerId,
  selectionStateRef,
  getSelectionSurface,
  setLayers,
  setActiveLayerId,
  setSelectedLayerIds,
  setSelectedVectorObjectId,
  setProjectStatusError,
  setRetouchNotice,
  recomputeTechnicalDependencies,
  openModal,
  closeModal,
  pushHistory,
}: UsePluginSystemParams) {
  const managerRef = useRef<PluginRuntimeManager | null>(null);
  if (!managerRef.current) {
    managerRef.current = new PluginRuntimeManager();
  }

  const [installedPlugins, setInstalledPlugins] = useState<InstalledPluginRecord[]>([]);
  const [runtimeMap, setRuntimeMap] = useState<Map<string, PluginRuntimeEntry>>(new Map());
  const [pluginLogsById, setPluginLogsById] = useState<Record<string, PluginLogEntry[]>>({});
  const [pendingPackage, setPendingPackage] = useState<ParsedPluginPackage | null>(null);
  const [isLoadingPlugins, setIsLoadingPlugins] = useState(true);
  const [isBusyPluginOp, setIsBusyPluginOp] = useState(false);

  const syncWithRecords = useCallback(async (records: InstalledPluginRecord[]) => {
    setInstalledPlugins(records);
    const statuses = await managerRef.current!.syncPlugins(records);
    setRuntimeMap(statuses);
    setPluginLogsById(managerRef.current!.getLogsSnapshot());
  }, []);

  useEffect(() => {
    const unsubscribe = managerRef.current!.subscribeLogs(() => {
      setPluginLogsById(managerRef.current!.getLogsSnapshot());
    });
    return unsubscribe;
  }, []);

  // Load persisted plugins from IndexedDB lazily after first paint so startup stays fast
  useEffect(() => {
    let cancelled = false;
    let idleId: number | null = null;
    let timerId: number | null = null;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    const loadAll = async () => {
      try {
        const records = await listInstalledPlugins();
        if (!cancelled) {
          await syncWithRecords(records);
        }
      } catch {
        // Ignore IDB failures silently at startup
      } finally {
        if (!cancelled) {
          setIsLoadingPlugins(false);
        }
      }
    };

    if (typeof win.requestIdleCallback === 'function') {
      idleId = win.requestIdleCallback(() => void loadAll(), { timeout: 1000 });
    } else {
      timerId = window.setTimeout(() => void loadAll(), 60);
    }

    return () => {
      cancelled = true;
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
      managerRef.current?.disposeAll();
    };
  }, [syncWithRecords]);

  const registeredFilters = useMemo<RegisteredPluginFilterItem[]>(() => {
    const items: RegisteredPluginFilterItem[] = [];
    for (const plugin of installedPlugins) {
      if (!plugin.enabled) continue;
      const rt = runtimeMap.get(plugin.id);
      if (rt && rt.status === 'error') continue;
      for (const filter of plugin.manifest.contributes.filters ?? []) {
        items.push({
          pluginId: plugin.id,
          pluginName: plugin.manifest.name,
          pluginVersion: plugin.manifest.version,
          filter,
        });
      }
    }
    return items;
  }, [installedPlugins, runtimeMap]);

  const registeredCommands = useMemo<RegisteredPluginCommandItem[]>(() => {
    const items: RegisteredPluginCommandItem[] = [];
    for (const plugin of installedPlugins) {
      if (!plugin.enabled) continue;
      const rt = runtimeMap.get(plugin.id);
      if (rt && rt.status === 'error') continue;
      for (const command of plugin.manifest.contributes.commands ?? []) {
        items.push({
          pluginId: plugin.id,
          pluginName: plugin.manifest.name,
          pluginVersion: plugin.manifest.version,
          command,
        });
      }
    }
    return items;
  }, [installedPlugins, runtimeMap]);

  const registeredPanels = useMemo<RegisteredPluginPanelItem[]>(() => {
    const items: RegisteredPluginPanelItem[] = [];
    for (const plugin of installedPlugins) {
      if (!plugin.enabled) continue;
      const rt = runtimeMap.get(plugin.id);
      if (rt && rt.status === 'error') continue;
      for (const panel of plugin.manifest.contributes.panels ?? []) {
        items.push({
          pluginId: plugin.id,
          pluginName: plugin.manifest.name,
          pluginVersion: plugin.manifest.version,
          panel,
        });
      }
    }
    return items;
  }, [installedPlugins, runtimeMap]);

  const registeredExporters = useMemo<RegisteredPluginExporterItem[]>(() => {
    const items: RegisteredPluginExporterItem[] = [];
    for (const plugin of installedPlugins) {
      if (!plugin.enabled) continue;
      const rt = runtimeMap.get(plugin.id);
      if (rt && rt.status === 'error') continue;
      for (const exporter of plugin.manifest.contributes.exporters ?? []) {
        items.push({
          pluginId: plugin.id,
          pluginName: plugin.manifest.name,
          pluginVersion: plugin.manifest.version,
          exporter,
        });
      }
    }
    return items;
  }, [installedPlugins, runtimeMap]);

  const stagePluginFileForReview = useCallback(
    async (file: File): Promise<{ ok: true } | { ok: false; error: string }> => {
      try {
        const buffer = await file.arrayBuffer();
        const parsed = await parsePluginPackageBuffer(file.name, buffer);
        if (!parsed.ok) {
          return { ok: false, error: parsed.error };
        }
        setPendingPackage(parsed.pkg);
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof Error ? err.message : 'No se pudo leer el archivo del plugin.',
        };
      }
    },
    []
  );

  const stagePluginFromUrl = useCallback(
    async (url: string): Promise<{ ok: true } | { ok: false; error: string }> => {
      setIsBusyPluginOp(true);
      try {
        const res = await fetchPluginPackageFromHttpsUrl(url);
        if (!res.ok) {
          return { ok: false, error: res.error };
        }
        setPendingPackage(res.pkg);
        return { ok: true };
      } finally {
        setIsBusyPluginOp(false);
      }
    },
    []
  );

  const stageStarterPluginForReview = useCallback(() => {
    setPendingPackage(createStarterPluginPackage());
  }, []);

  const stageStarterStudioPackForReview = useCallback(() => {
    setPendingPackage(createStarterStudioPackPackage());
  }, []);

  const stageCatalogPluginForReview = useCallback((catalogId: string) => {
    const pkg = createCatalogPluginPackage(catalogId);
    if (pkg) {
      setPendingPackage(pkg);
    }
  }, []);

  const cancelPendingPackage = useCallback(() => {
    setPendingPackage(null);
  }, []);

  const confirmPendingPackageInstall = useCallback(
    async (approvedPermissions: PluginPermission[]) => {
      if (!pendingPackage) return;
      setIsBusyPluginOp(true);
      try {
        const now = Date.now();
        const existing = installedPlugins.find(p => p.id === pendingPackage.manifest.id);
        const record: InstalledPluginRecord = {
          id: pendingPackage.manifest.id,
          manifest: pendingPackage.manifest,
          sourceCode: pendingPackage.sourceCode,
          approvedPermissions: [...approvedPermissions],
          enabled: true,
          installedAt: existing ? existing.installedAt : now,
          updatedAt: now,
          sourceKind: pendingPackage.sourceKind,
          sourceFileName: pendingPackage.sourceFileName,
          sourceUrl: pendingPackage.sourceUrl,
        };
        await saveInstalledPlugin(record);
        const all = await listInstalledPlugins();
        await syncWithRecords(all);
        setPendingPackage(null);
        setRetouchNotice({
          type: 'info',
          message: `Plugin "${record.manifest.name}" instalado y activado en sandbox.`,
        });
      } finally {
        setIsBusyPluginOp(false);
      }
    },
    [installedPlugins, pendingPackage, setRetouchNotice, syncWithRecords]
  );

  const handleTogglePluginEnabled = useCallback(
    async (pluginId: string, enabled: boolean) => {
      setIsBusyPluginOp(true);
      try {
        await setPluginEnabled(pluginId, enabled);
        const all = await listInstalledPlugins();
        await syncWithRecords(all);
      } finally {
        setIsBusyPluginOp(false);
      }
    },
    [syncWithRecords]
  );

  const handleUninstallPlugin = useCallback(
    async (pluginId: string) => {
      setIsBusyPluginOp(true);
      try {
        await removeInstalledPlugin(pluginId);
        const all = await listInstalledPlugins();
        await syncWithRecords(all);
        setRetouchNotice({
          type: 'info',
          message: 'Plugin desinstalado correctamente.',
        });
      } finally {
        setIsBusyPluginOp(false);
      }
    },
    [setRetouchNotice, syncWithRecords]
  );

  const clearPluginLogs = useCallback((pluginId: string) => {
    managerRef.current?.clearPluginLogs(pluginId);
  }, []);

  const handleClearAllPlugins = useCallback(async () => {
    setIsBusyPluginOp(true);
    try {
      await clearPluginStore();
      await syncWithRecords([]);
    } finally {
      setIsBusyPluginOp(false);
    }
  }, [syncWithRecords]);

  const captureActiveLayerPixelsSafe = useCallback(
    async (
      currentDoc: DocumentSettings,
      currentLayers: Layer[],
      targetLayerId: string
    ): Promise<SafePluginPixelBuffer | undefined> => {
      const target = currentLayers.find(l => l.id === targetLayerId);
      if (!target || target.type === 'group' || target.type === 'empty') {
        return undefined;
      }

      if (target.type === 'raster') {
        const surfId = target.surfaceId || `surf_${target.id}`;
        let surf = surfaceStore.get(surfId);
        if (!surf && target.imageDataUrl) {
          const lw = Math.max(1, Math.round(target.width || currentDoc.width));
          const lh = Math.max(1, Math.round(target.height || currentDoc.height));
          const decoded = await imageWorkerClient.decodeDataUrlToRgba(
            target.imageDataUrl,
            lw,
            lh,
            currentDoc.colorSpace
          );
          surf = surfaceStore.create(surfId, lw, lh, [0, 0, 0, 0]);
          surf.loadFromFullRgba(decoded);
        }
        if (!surf) return undefined;
        return {
          width: surf.width,
          height: surf.height,
          data: surf.readFullRgba(),
        };
      }

      const tempSurfId = `surf_${target.id}_plgread_${Date.now()}`;
      const surf = await renderDocumentToSurfaceSmart(
        tempSurfId,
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
      const data = surf.readFullRgba();
      const width = surf.width;
      const height = surf.height;
      surfaceStore.delete(tempSurfId);
      return { width, height, data };
    },
    []
  );

  const applyMutationsAndCommitHistory = useCallback(
    (
      historyTitle: string,
      mutations: PluginCommandMutation[],
      currentDoc: DocumentSettings,
      currentLayers: Layer[]
    ) => {
      const applied = applyPluginCommandMutationsToState({
        doc: currentDoc,
        layers: currentLayers,
        activeLayerId,
        mutations,
        createSurface: (surfaceId, width, height, rgba) => {
          const surf = surfaceStore.create(surfaceId, width, height, [0, 0, 0, 0]);
          surf.loadFromFullRgba(rgba);
          return {
            version: surf.version,
            thumbnailUrl: surfaceStore.renderThumbnailDataUrl(surfaceId),
            contentBounds: surf.computeContentBounds(),
          };
        },
        updateSurfacePixels: (targetLayer, width, height, rgba) => {
          const existingSurf = targetLayer.surfaceId ? surfaceStore.get(targetLayer.surfaceId) : undefined;
          if (existingSurf && existingSurf.width === width && existingSurf.height === height) {
            const delta = existingSurf.loadFromFullRgbaWithDelta(rgba);
            return {
              surfaceId: existingSurf.id,
              version: existingSurf.version,
              thumbnailUrl: surfaceStore.renderThumbnailDataUrl(existingSurf.id),
              contentBounds: existingSurf.computeContentBounds(),
              delta,
            };
          }
          const nextSurfId = targetLayer.surfaceId || `surf_${targetLayer.id}`;
          const newSurf = surfaceStore.create(nextSurfId, width, height, [0, 0, 0, 0]);
          const delta = newSurf.loadFromFullRgbaWithDelta(rgba);
          return {
            surfaceId: newSurf.id,
            version: newSurf.version,
            thumbnailUrl: surfaceStore.renderThumbnailDataUrl(newSurf.id),
            contentBounds: newSurf.computeContentBounds(),
            delta,
          };
        },
      });

      const changedIds = [...applied.createdLayerIds, ...applied.updatedLayerIds];
      const hasLayerMutation =
        changedIds.length > 0 || applied.deletedLayerIds.length > 0;

      if (hasLayerMutation) {
        const syncedLayers = recomputeTechnicalDependencies(
          applied.nextLayers,
          changedIds.length > 0 ? changedIds : [applied.nextActiveLayerId].filter(Boolean)
        );
        layersRef.current = syncedLayers;
        setLayers(syncedLayers);
        if (applied.nextActiveLayerId !== activeLayerId) {
          setActiveLayerId(applied.nextActiveLayerId);
          setSelectedLayerIds(applied.nextActiveLayerId ? [applied.nextActiveLayerId] : []);
          setSelectedVectorObjectId(null);
        }
        pushHistory(
          `Plugin: ${historyTitle}`,
          syncedLayers,
          undefined,
          applied.deltas.length > 0 ? applied.deltas : undefined
        );
      }

      return applied;
    },
    [
      activeLayerId,
      layersRef,
      pushHistory,
      recomputeTechnicalDependencies,
      setActiveLayerId,
      setLayers,
      setSelectedLayerIds,
      setSelectedVectorObjectId,
    ]
  );

  const previewPluginFilterBuffer = useCallback(
    async (
      pluginId: string,
      filterId: string,
      rgba: Uint8ClampedArray,
      width: number,
      height: number,
      rawParams: Record<string, PluginParamValue>
    ): Promise<Uint8ClampedArray> => {
      const plugin = installedPlugins.find(p => p.id === pluginId);
      const filterDef = plugin?.manifest.contributes.filters?.find(f => f.id === filterId);
      const safeParams = filterDef ? resolveFilterParams(filterDef.paramsSchema, rawParams) : {};
      return managerRef.current!.runFilter(pluginId, filterId, rgba, width, height, safeParams);
    },
    [installedPlugins]
  );

  const applyPluginFilterToActiveLayer = useCallback(
    async (
      pluginId: string,
      filterId: string,
      rawParams?: Record<string, PluginParamValue>
    ) => {
      const plugin = installedPlugins.find(p => p.id === pluginId && p.enabled);
      const filterDef = plugin?.manifest.contributes.filters?.find(f => f.id === filterId);
      if (!plugin || !filterDef) {
        setProjectStatusError('El filtro del plugin seleccionado no está disponible.');
        return;
      }

      const currentLayers = layersRef.current;
      const currentDoc = docRef.current;
      const target = currentLayers.find(l => l.id === activeLayerId);
      if (!target || target.type === 'group' || target.type === 'adjustment' || target.type === 'empty') {
        setProjectStatusError('Selecciona una capa raster, vectorial o de texto para aplicar el plugin.');
        return;
      }

      let surf: TiledSurface | undefined;
      let layerW = Math.max(1, Math.round(target.width || currentDoc.width));
      let layerH = Math.max(1, Math.round(target.height || currentDoc.height));
      let layerX = target.x || 0;
      let layerY = target.y || 0;
      let layerRot = target.rotation || 0;
      let convertedToRaster = false;

      const smartSource = target.type === 'smart_object' && target.surfaceId
        ? surfaceStore.get(target.transformSource?.surfaceId ?? target.surfaceId) : undefined;
      if (smartSource) {
        surf = smartSource;
      } else if (target.type === 'raster') {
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
      } else {
        const surfId = `surf_${target.id}_plg_${Date.now()}`;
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
        setProjectStatusError('La capa activa no contiene píxeles para procesar con el plugin.');
        return;
      }

      const safeParams = resolveFilterParams(filterDef.paramsSchema, rawParams);
      const prevFull = surf.readFullRgba();
      let filtered: Uint8ClampedArray;
      try {
        filtered = await managerRef.current!.runFilter(
          pluginId,
          filterId,
          prevFull,
          surf.width,
          surf.height,
          safeParams
        );
      } catch (err) {
        setProjectStatusError(
          err instanceof Error ? err.message : `Error ejecutando "${filterDef.name}".`
        );
        return;
      }

      if (docRef.current.id !== currentDoc.id || layersRef.current !== currentLayers) return;
      const selMask = selectionStateRef.current.hasSelection
        ? (() => {
            const selSurf = getSelectionSurface();
            return {
              rgba: selSurf.readFullRgba(),
              width: selSurf.width,
              height: selSurf.height,
            };
          })()
        : null;

      const finalRgba = applyFilteredPixelsWithSelectionMask(
        prevFull,
        filtered,
        surf.width,
        surf.height,
        { x: layerX, y: layerY, width: layerW, height: layerH },
        selMask
      );

      // External plugins return pixels, not a replayable smart-filter descriptor.
      if (smartSource) {
        const url = await imageWorkerClient.encodeRgbaToDataUrl(
          finalRgba, surf.width, surf.height, 'image/png', undefined, currentDoc.colorSpace
        );
        if (docRef.current.id !== currentDoc.id || !layersRef.current.includes(target)) return;
        await updateSmartContent(target.id, {
          newImageDataUrl: url, newImageWidth: surf.width, newImageHeight: surf.height,
        });
        return true;
      }
      const delta = surf.loadFromFullRgbaWithDelta(finalRgba);
      const thumb = surfaceStore.renderThumbnailDataUrl(surf.id);
      const nextBounds = surf.computeContentBounds();

      const updatedLayers = currentLayers.map(l =>
        l.id === target.id
          ? {
              ...l,
              type: 'raster' as const,
              x: layerX,
              y: layerY,
              width: layerW,
              height: layerH,
              rotation: layerRot,
              surfaceId: surf!.id,
              surfaceVersion: surf!.version,
              surfaceWidth: surf!.width,
              surfaceHeight: surf!.height,
              thumbnailUrl: thumb,
              imageDataUrl: '',
              contentBounds: nextBounds,
              objects: convertedToRaster ? [] : l.objects,
              smartObjectData: convertedToRaster ? undefined : l.smartObjectData,
              smartFilters: convertedToRaster ? undefined : l.smartFilters,
            }
          : l
      );

      const nextLayers = recomputeTechnicalDependencies(updatedLayers, [target.id]);
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      pushHistory(`Plugin: ${filterDef.name}`, nextLayers, undefined, [delta]);
      setRetouchNotice({
        type: 'info',
        message: `Filtro "${filterDef.name}" aplicado.`,
      });
      return true;
    },
    [
      activeLayerId,
      updateSmartContent,
      docRef,
      getSelectionSurface,
      installedPlugins,
      layersRef,
      pushHistory,
      recomputeTechnicalDependencies,
      selectionStateRef,
      setLayers,
      setProjectStatusError,
      setRetouchNotice,
    ]
  );

  const openPluginFilter = useCallback(
    (pluginId: string, filterId: string) => {
      const plugin = installedPlugins.find(p => p.id === pluginId && p.enabled);
      const filterDef = plugin?.manifest.contributes.filters?.find(f => f.id === filterId);
      if (!plugin || !filterDef) return;

      if (filterDef.paramsSchema.length === 0 && layersRef.current.find(l => l.id === activeLayerId)?.type !== 'smart_object') {
        void applyPluginFilterToActiveLayer(pluginId, filterId, {});
        return;
      }
      openModal({
        type: 'plugin-filter-run',
        pluginId,
        filterId,
      });
    },
    [activeLayerId, layersRef, applyPluginFilterToActiveLayer, installedPlugins, openModal]
  );

  const openPluginPanel = useCallback(
    (pluginId: string, panelId: string) => {
      const plugin = installedPlugins.find(p => p.id === pluginId && p.enabled);
      const panelDef = plugin?.manifest.contributes.panels?.find(p => p.id === panelId);
      if (!plugin || !panelDef) return;
      openModal({
        type: 'plugin-panel-run',
        pluginId,
        panelId,
      });
    },
    [installedPlugins, openModal]
  );

  const runPluginCommand = useCallback(
    async (pluginId: string, commandId: string) => {
      const plugin = installedPlugins.find(p => p.id === pluginId && p.enabled);
      const cmdDef = plugin?.manifest.contributes.commands?.find(c => c.id === commandId);
      if (!plugin || !cmdDef) return;

      const currentDoc = docRef.current;
      const currentLayers = layersRef.current;
      const shouldReadPixels =
        Boolean(cmdDef.readsActiveLayerPixels) &&
        plugin.approvedPermissions.includes('pixels:read');
      const activeLayerPixels = shouldReadPixels
        ? await captureActiveLayerPixelsSafe(currentDoc, currentLayers, activeLayerId)
        : undefined;

      const snapshot = buildSafeDocumentSnapshot(currentDoc, currentLayers, activeLayerId, {
        selectionBounds: selectionStateRef.current.hasSelection
          ? selectionStateRef.current.bounds ?? null
          : null,
        activeLayerPixels,
      });

      try {
        const mutations = await managerRef.current!.runCommand(pluginId, commandId, snapshot);
        if (docRef.current.id !== currentDoc.id || layersRef.current !== currentLayers) return;
        if (mutations.length === 0) {
          setRetouchNotice({
            type: 'info',
            message: `Comando "${cmdDef.name}" completado.`,
          });
          return true;
        }

        const applied = applyMutationsAndCommitHistory(
          cmdDef.name,
          mutations,
          currentDoc,
          currentLayers
        );

        setRetouchNotice({
          type: 'info',
          message: applied.notices[0] || `Comando "${cmdDef.name}" ejecutado.`,
        });
        return true;
      } catch (err) {
        setProjectStatusError(
          err instanceof Error ? err.message : `Error ejecutando "${cmdDef.name}".`
        );
      }
    },
    [
      activeLayerId,
      applyMutationsAndCommitHistory,
      captureActiveLayerPixelsSafe,
      docRef,
      installedPlugins,
      layersRef,
      selectionStateRef,
      setProjectStatusError,
      setRetouchNotice,
    ]
  );

  const runPluginPanelAction = useCallback(
    async (
      pluginId: string,
      panelId: string,
      actionId: string,
      rawParams: Record<string, PluginParamValue>
    ): Promise<PluginPanelUiBlock[]> => {
      const plugin = installedPlugins.find(p => p.id === pluginId && p.enabled);
      const panelDef = plugin?.manifest.contributes.panels?.find(p => p.id === panelId);
      if (!plugin || !panelDef) {
        throw new Error('El panel del plugin seleccionado no está disponible.');
      }

      const currentDoc = docRef.current;
      const currentLayers = layersRef.current;
      const safeParams = resolveFilterParams(panelDef.paramsSchema, rawParams);
      const shouldReadPixels =
        Boolean(panelDef.readsActiveLayerPixels) &&
        plugin.approvedPermissions.includes('pixels:read');
      const activeLayerPixels = shouldReadPixels
        ? await captureActiveLayerPixelsSafe(currentDoc, currentLayers, activeLayerId)
        : undefined;

      const snapshot = buildSafeDocumentSnapshot(currentDoc, currentLayers, activeLayerId, {
        selectionBounds: selectionStateRef.current.hasSelection
          ? selectionStateRef.current.bounds ?? null
          : null,
        activeLayerPixels,
      });

      const res = await managerRef.current!.runPanel(
        pluginId,
        panelId,
        snapshot,
        actionId,
        safeParams
      );

      if (res.mutations.length > 0) {
        const applied = applyMutationsAndCommitHistory(
          panelDef.name,
          res.mutations,
          currentDoc,
          currentLayers
        );
        if (applied.notices[0]) {
          setRetouchNotice({
            type: 'info',
            message: applied.notices[0],
          });
        }
      }

      return res.blocks;
    },
    [
      activeLayerId,
      applyMutationsAndCommitHistory,
      captureActiveLayerPixelsSafe,
      docRef,
      installedPlugins,
      layersRef,
      selectionStateRef,
      setRetouchNotice,
    ]
  );

  const runPluginExporter = useCallback(
    async (
      pluginId: string,
      exporterId: string,
      rgba: Uint8ClampedArray,
      width: number,
      height: number,
      name: string,
      rawParams: Record<string, PluginParamValue>
    ): Promise<PluginExportResult> => {
      const plugin = installedPlugins.find(p => p.id === pluginId && p.enabled);
      const exporterDef = plugin?.manifest.contributes.exporters?.find(e => e.id === exporterId);
      if (!plugin || !exporterDef) {
        throw new Error('El exportador del plugin seleccionado no está disponible.');
      }
      const safeParams = exporterDef.paramsSchema
        ? resolveFilterParams(exporterDef.paramsSchema, rawParams)
        : {};
      return managerRef.current!.runExporter(
        pluginId,
        exporterId,
        rgba,
        width,
        height,
        name,
        safeParams,
        exporterDef.mimeType,
        exporterDef.extension
      );
    },
    [installedPlugins]
  );

  const openPluginsManager = useCallback(() => {
    openModal({ type: 'plugins-manager' });
  }, [openModal]);

  return {
    installedPlugins,
    runtimeMap,
    pluginLogsById,
    pendingPackage,
    isLoadingPlugins,
    isBusyPluginOp,
    registeredFilters,
    registeredCommands,
    registeredPanels,
    registeredExporters,
    stagePluginFileForReview,
    stagePluginFromUrl,
    stageStarterPluginForReview,
    stageStarterStudioPackForReview,
    stageCatalogPluginForReview,
    cancelPendingPackage,
    confirmPendingPackageInstall,
    handleTogglePluginEnabled,
    handleUninstallPlugin,
    handleClearAllPlugins,
    clearPluginLogs,
    previewPluginFilterBuffer,
    applyPluginFilterToActiveLayer,
    openPluginFilter,
    openPluginPanel,
    runPluginCommand,
    runPluginPanelAction,
    runPluginExporter,
    openPluginsManager,
    closePluginsModal: closeModal,
  };
}
