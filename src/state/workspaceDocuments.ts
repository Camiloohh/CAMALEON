import {
  DocumentSettings,
  Layer,
  MirrorConfig,
  SavedSelectionEntry,
  SelectionClipboard,
} from '../types/editor';
import { SurfaceStore } from '../engine/SurfaceStore';
import { TiledSurface } from '../engine/TiledSurface';
import {
  cloneLayersLightweight,
  collectReachableSurfaceIds,
  HistoryMachineState,
} from './historyMachine';
import { LayerEditTarget, MaskViewMode } from './editorMachines';
import { LocalFileHandle } from '../utils/localFileAccess';

export interface SelectionSurfaceSnapshot {
  defaultFill?: [number, number, number, number];
  width: number;
  height: number;
  version: number;
  tiles: Array<[number, Uint8Array]>;
}

export interface WorkspaceDocumentTab {
  tabId: string;
  doc: DocumentSettings;
  layers: Layer[];
  activeLayerId: string;
  selectedLayerIds: string[];
  selectedVectorObjectId: string | null;
  activeEditTarget: LayerEditTarget;
  maskViewMode: MaskViewMode;
  savedSelections: SavedSelectionEntry[];
  selectionClipboard: SelectionClipboard | null;
  selectionSnapshot: SelectionSurfaceSnapshot | null;
  historyState: HistoryMachineState;
  linkedFileHandle: LocalFileHandle | null;
  linkedFileName: string | null;
  zoom: number;
  viewRotation: number;
  viewFlipH: boolean;
  viewFlipV: boolean;
  mirror: MirrorConfig;
}

export function createWorkspaceTabId(): string {
  return `doctab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function captureSelectionSurfaceSnapshot(
  store: SurfaceStore,
  selectionSurfaceId: string
): SelectionSurfaceSnapshot | null {
  const surf = store.get(selectionSurfaceId);
  if (!surf) return null;
  const tiles: Array<[number, Uint8Array]> = [];
  for (const [key, buf] of surf.tiles.entries()) {
    tiles.push([key, new Uint8Array(buf)]);
  }
  return {
    defaultFill: [...surf.defaultFill],
    width: surf.width,
    height: surf.height,
    version: surf.version,
    tiles,
  };
}

export function restoreSelectionSurfaceSnapshot(
  store: SurfaceStore,
  selectionSurfaceId: string,
  docWidth: number,
  docHeight: number,
  snapshot: SelectionSurfaceSnapshot | null
): TiledSurface {
  const targetW = Math.max(1, Math.round(snapshot?.width || docWidth));
  const targetH = Math.max(1, Math.round(snapshot?.height || docHeight));
  const surf = store.create(selectionSurfaceId, targetW, targetH, snapshot?.defaultFill ?? [255, 255, 255, 0]);
  if (snapshot) {
    for (const [key, bytes] of snapshot.tiles) {
      surf.tiles.set(key, new Uint8ClampedArray(bytes));
      surf.tileVersions.set(key, 1);
    }
    surf.version = snapshot.version;
    surf.gpuNeedsFullReset = true;
  }
  return surf;
}

export function collectAllOpenTabsReachableSurfaceIds(
  tabs: WorkspaceDocumentTab[],
  activeTabId: string,
  activeHistoryState: HistoryMachineState,
  activeLayers: Layer[],
  extraActiveIds?: Iterable<string>
): Set<string> {
  const ids = collectReachableSurfaceIds(activeHistoryState, activeLayers, extraActiveIds);

  for (const tab of tabs) {
    if (tab.tabId === activeTabId) continue;
    const tabIds = collectReachableSurfaceIds(
      tab.historyState,
      tab.layers,
      [
        ...tab.savedSelections.map(s => s.surfaceId),
        ...(tab.selectionClipboard?.surfaceId ? [tab.selectionClipboard.surfaceId] : []),
      ]
    );
    for (const id of tabIds) {
      ids.add(id);
    }
  }
  return ids;
}

export function cloneTabSnapshot(tab: WorkspaceDocumentTab): WorkspaceDocumentTab {
  return {
    ...tab,
    doc: { ...tab.doc, guides: tab.doc.guides ? tab.doc.guides.map(g => ({ ...g })) : undefined },
    layers: cloneLayersLightweight(tab.layers),
    selectedLayerIds: [...tab.selectedLayerIds],
    savedSelections: tab.savedSelections.map(s => ({ ...s })),
    mirror: { ...tab.mirror },
  };
}

export function computeNextActiveTabAfterClose(
  tabs: WorkspaceDocumentTab[],
  closingTabId: string,
  currentActiveTabId: string
): { remainingTabs: WorkspaceDocumentTab[]; nextActiveTab: WorkspaceDocumentTab | null } {
  const idx = tabs.findIndex(t => t.tabId === closingTabId);
  if (idx === -1) {
    const active = tabs.find(t => t.tabId === currentActiveTabId) || tabs[0] || null;
    return { remainingTabs: tabs, nextActiveTab: active };
  }
  const remainingTabs = tabs.filter(t => t.tabId !== closingTabId);
  if (remainingTabs.length === 0) {
    return { remainingTabs: [], nextActiveTab: null };
  }
  if (closingTabId !== currentActiveTabId) {
    const active = remainingTabs.find(t => t.tabId === currentActiveTabId) || remainingTabs[0];
    return { remainingTabs, nextActiveTab: active };
  }
  const nextIdx = Math.min(idx, remainingTabs.length - 1);
  return { remainingTabs, nextActiveTab: remainingTabs[nextIdx] };
}

export function hasAnyUnsavedWorkspaceTab(
  tabs: WorkspaceDocumentTab[],
  activeTabId: string,
  activeHasUnsavedChanges: boolean
): boolean {
  if (activeHasUnsavedChanges) return true;
  return tabs.some(
    t => t.tabId !== activeTabId && Boolean(t.historyState?.hasUnsavedChanges)
  );
}

export interface DirtyWorkspaceTabRecoveryDescriptor {
  tabId: string;
  isActive: boolean;
  doc: DocumentSettings;
  layers: Layer[];
  activeLayerId: string;
  savedSelections: SavedSelectionEntry[];
  selectionSnapshot: SelectionSurfaceSnapshot | null;
}

export function collectDirtyWorkspaceTabsForRecovery(input: {
  tabs: WorkspaceDocumentTab[];
  activeTabId: string;
  activeHasUnsavedChanges: boolean;
  activeDoc: DocumentSettings;
  activeLayers: Layer[];
  activeLayerId: string;
  activeSavedSelections: SavedSelectionEntry[];
}): DirtyWorkspaceTabRecoveryDescriptor[] {
  const dirty: DirtyWorkspaceTabRecoveryDescriptor[] = [];

  if (input.activeHasUnsavedChanges) {
    dirty.push({
      tabId: input.activeTabId || 'default',
      isActive: true,
      doc: input.activeDoc,
      layers: input.activeLayers,
      activeLayerId: input.activeLayerId,
      savedSelections: input.activeSavedSelections,
      selectionSnapshot: null,
    });
  }

  for (const tab of input.tabs) {
    if (tab.tabId === input.activeTabId) continue;
    if (!tab.historyState?.hasUnsavedChanges) continue;
    dirty.push({
      tabId: tab.tabId,
      isActive: false,
      doc: tab.doc,
      layers: tab.layers,
      activeLayerId: tab.activeLayerId,
      savedSelections: tab.savedSelections,
      selectionSnapshot: tab.selectionSnapshot,
    });
  }

  return dirty;
}

