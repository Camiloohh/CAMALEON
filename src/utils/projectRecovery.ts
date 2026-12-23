import {
  DocumentSettings,
  Layer,
  SavedSelectionEntry,
} from '../types/editor';
import { SurfaceStore } from '../engine/SurfaceStore';
import { technicalMapStore } from '../pbr/technicalMapStore';
import type { TechnicalMapBuffer } from '../pbr/types';
import type { RecoveryWrite } from '../engine/recoveryWorker';
import { TILE_SIZE, TiledSurface } from '../engine/TiledSurface';
import { cloneLayersLightweight } from '../state/historyMachine';
import { isRasterBackedLayer } from './rasterBounds';
import {
  ProjectRecoveryMetaV2,
  RECOVERY_DB_NAME,
  RECOVERY_DB_VERSION,
  RECOVERY_LEGACY_STORE_NAME,
  RECOVERY_META_STORE_NAME,
  RECOVERY_RECORD_ID,
  RECOVERY_TILES_STORE_NAME,
  RecoverySurfaceMeta,
  RecoveryTileTransfer,
  RecoveryWorkerRequest,
  RecoveryWorkerResponse,
  upgradeRecoveryDbSchema,
  pbrRecoveryId,
  recoveryTileKey,
  writeRecoveryTransaction,
} from '../engine/recoveryWorker';
import type { SelectionSurfaceSnapshot } from '../state/workspaceDocuments';

const TAB_SESSION_STORAGE_KEY = 'camaleon_tab_session_id';
const RECOVERY_BROADCAST_CHANNEL = 'camaleon_recovery_sync';
export const WORKSPACE_TAB_SESSION_DELIMITER = '::tab::';

export function makeWorkspaceTabRecoverySessionId(
  browserSessionId: string,
  workspaceTabId: string
): string {
  return `${browserSessionId}${WORKSPACE_TAB_SESSION_DELIMITER}${workspaceTabId}`;
}

export function isRecoverySessionForBrowser(
  recordSessionId: string,
  browserSessionId: string
): boolean {
  return (
    recordSessionId === browserSessionId ||
    recordSessionId.startsWith(`${browserSessionId}${WORKSPACE_TAB_SESSION_DELIMITER}`)
  );
}

export interface SerializedRecoverySurface {
  id: string;
  width: number;
  height: number;
  channels?: 1 | 4;
  defaultFill: [number, number, number, number];
  version: number;
  tiles: Array<[number, Uint8Array]>;
}

type NativeMap = Omit<TechnicalMapBuffer, 'version'>;

export interface ProjectRecoverySnapshot {
  pbr16BitBuffers?: Map<string, NativeMap>;
  id: string;
  sessionId?: string;
  version: 1;
  updatedAt: number;
  hasUnsavedChanges: boolean;
  document: DocumentSettings;
  layers: Layer[];
  activeLayerId: string;
  savedSelections: SavedSelectionEntry[];
  surfaces: SerializedRecoverySurface[];
}

export interface RecoverySessionSummary {
  sessionId: string;
  documentName: string;
  width: number;
  height: number;
  updatedAt: number;
  hasUnsavedChanges: boolean;
}

export interface PreparedRecoveryProject {
  pbr16BitBuffers: Map<string, NativeMap>;
  document: DocumentSettings;
  layers: Layer[];
  activeLayerId: string;
  savedSelections: SavedSelectionEntry[];
  stagedStore: SurfaceStore;
  selectionSurface: TiledSurface;
}

export interface RecoverySurfaceTrackEntry {
  width: number;
  height: number;
  defaultFillKey: string;
  resetEpoch: number;
  tileVersions: Map<number, number>;
  tileIdentities: Map<number, number>;
}

export type RecoveryTracker = Map<string, RecoverySurfaceTrackEntry>;

export interface RecoveryTileRecord {
  pk: string;
  sessionId?: string;
  surfaceId: string;
  key: number;
  bytes: Uint8Array;
}

export interface IncrementalRecoveryPlan extends RecoveryWrite {
  nextTracker: RecoveryTracker;
}

// A replacement tile may restart its version counter. Track its identity without
// keeping pixel buffers from a closed or edited document alive.
const bufferIds = new WeakMap<object, number>();
let nextBufferId = 0;
function bufferId(buffer: object): number {
  let id = bufferIds.get(buffer);
  if (!id) bufferIds.set(buffer, (id = ++nextBufferId));
  return id;
}

function nativeMaps(layers: Layer[]): Map<string, TechnicalMapBuffer> {
  const maps = new Map<string, TechnicalMapBuffer>();
  for (const layer of layers) {
    if (!layer.technicalMapMeta) continue;
    const buffer = technicalMapStore.get(layer.id);
    if (buffer?.bitDepth === 16) maps.set(layer.id, buffer);
  }
  return maps;
}

let cachedTabSessionId: string | null = null;
let sessionBroadcastInitialized = false;
let broadcastChannelRef: BroadcastChannel | null = null;

function generateTabSessionId(): string {
  return `tab_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function getTabRecoverySessionId(): string {
  if (cachedTabSessionId) return cachedTabSessionId;
  let id: string | null = null;
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      id = window.sessionStorage.getItem(TAB_SESSION_STORAGE_KEY);
      if (!id) {
        id = generateTabSessionId();
        window.sessionStorage.setItem(TAB_SESSION_STORAGE_KEY, id);
      }
    }
  } catch {
    // Ignore storage access restriction
  }
  if (!id) {
    id = generateTabSessionId();
  }
  cachedTabSessionId = id;

  // Guard against browser "Duplicate Tab" cloning sessionStorage by checking live peers
  if (
    !sessionBroadcastInitialized &&
    typeof window !== 'undefined' &&
    typeof BroadcastChannel !== 'undefined'
  ) {
    sessionBroadcastInitialized = true;
    try {
      const ch = new BroadcastChannel(RECOVERY_BROADCAST_CHANNEL);
      broadcastChannelRef = ch;
      ch.onmessage = (event: MessageEvent<{ type?: string; sessionId?: string; nonce?: string }>) => {
        const msg = event.data;
        if (!msg || !cachedTabSessionId) return;
        if (msg.type === 'ping-session' && msg.sessionId === cachedTabSessionId) {
          ch.postMessage({
            type: 'claim-session',
            sessionId: cachedTabSessionId,
            nonce: msg.nonce,
          });
        } else if (msg.type === 'claim-session' && msg.sessionId === cachedTabSessionId) {
          // Another live tab already owns this sessionId (duplicated tab) -> mint a fresh session
          const fresh = generateTabSessionId();
          cachedTabSessionId = fresh;
          recoveryTrackersBySession.clear();
          try {
            window.sessionStorage?.setItem(TAB_SESSION_STORAGE_KEY, fresh);
          } catch {}
        }
      };
      ch.postMessage({
        type: 'ping-session',
        sessionId: id,
        nonce: Math.random().toString(36).slice(2, 8),
      });
    } catch {
      // BroadcastChannel unavailable
    }
  }

  return cachedTabSessionId;
}

export function notifyRecoveryBroadcast(type: 'recovery-updated' | 'recovery-cleared', sessionId: string): void {
  try {
    broadcastChannelRef?.postMessage({ type, sessionId });
  } catch {}
}

export const makeRecoveryTilePk = recoveryTileKey;

export function serializeSurfaceForRecovery(
  surface: TiledSurface
): SerializedRecoverySurface {
  const tiles: Array<[number, Uint8Array]> = [];
  for (const [key, buf] of surface.tiles.entries()) {
    tiles.push([key, new Uint8Array(buf)]);
  }
  return {
    id: surface.id,
    width: surface.width,
    height: surface.height,
    channels: surface.channels,
    defaultFill: [...surface.defaultFill] as [number, number, number, number],
    version: surface.version,
    tiles,
  };
}

export function hydrateSurfaceFromRecovery(
  serialized: SerializedRecoverySurface
): TiledSurface {
  const inferredChannels: 1 | 4 =
    serialized.channels ??
    (() => {
      if (serialized.tiles.length > 0) {
        const w = Math.max(1, Math.round(serialized.width));
        const h = Math.max(1, Math.round(serialized.height));
        const cols = Math.ceil(w / 256);
        const [key, bytes] = serialized.tiles[0];
        const ty = Math.floor(key / cols);
        const tx = key - ty * cols;
        const tw = Math.min(256, w - tx * 256);
        const th = Math.min(256, h - ty * 256);
        if (bytes.byteLength === tw * th) return 1;
      }
      return 4;
    })();
  const surf = new TiledSurface(
    serialized.id,
    Math.max(1, Math.round(serialized.width)),
    Math.max(1, Math.round(serialized.height)),
    serialized.defaultFill,
    inferredChannels
  );
  for (const [key, bytes] of serialized.tiles) {
    surf.tiles.set(key, new Uint8ClampedArray(bytes));
    surf.tileVersions.set(key, 1);
  }
  surf.version = serialized.version;
  surf.dirtyGpuTiles.clear();
  surf.gpuNeedsFullReset = true;
  return surf;
}

export function collectRecoverySurfaceIds(
  layers: Layer[],
  savedSelections: SavedSelectionEntry[],
  selectionSurfaceId?: string
): Set<string> {
  const ids = new Set<string>();
  for (const layer of layers) {
    const source = layer.transformSource;
    if (source?.surfaceId) ids.add(source.surfaceId);
    if (source?.mask?.surfaceId) ids.add(source.mask.surfaceId);
    if (source?.smartFiltersMask?.surfaceId) ids.add(source.smartFiltersMask.surfaceId);
    if (layer.surfaceId) ids.add(layer.surfaceId);
    if (layer.mask?.surfaceId) ids.add(layer.mask.surfaceId);
    if (layer.smartFiltersMask?.surfaceId) ids.add(layer.smartFiltersMask.surfaceId);
  }
  for (const sel of savedSelections) {
    if (sel.surfaceId) ids.add(sel.surfaceId);
  }
  if (selectionSurfaceId) {
    ids.add(selectionSurfaceId);
  }
  return ids;
}

export function buildRecoverySnapshot(input: {
  sessionId?: string;
  document: DocumentSettings;
  layers: Layer[];
  activeLayerId: string;
  savedSelections: SavedSelectionEntry[];
  surfaceStore: SurfaceStore;
  hasUnsavedChanges: boolean;
  selectionSurfaceId?: string;
  updatedAt?: number;
}): ProjectRecoverySnapshot {
  const ids = collectRecoverySurfaceIds(
    input.layers,
    input.savedSelections,
    input.selectionSurfaceId
  );
  const surfaces: SerializedRecoverySurface[] = [];
  for (const id of ids) {
    const surf = input.surfaceStore.get(id);
    if (surf) {
      surfaces.push(serializeSurfaceForRecovery(surf));
    }
  }

  const recordId = input.sessionId || RECOVERY_RECORD_ID;
  return {
    pbr16BitBuffers: structuredClone(nativeMaps(input.layers)),
    id: recordId,
    sessionId: recordId,
    version: 1,
    updatedAt: input.updatedAt ?? Date.now(),
    hasUnsavedChanges: input.hasUnsavedChanges,
    document: { ...input.document },
    layers: cloneLayersLightweight(input.layers),
    activeLayerId: input.activeLayerId,
    savedSelections: input.savedSelections.map(s => ({ ...s })),
    surfaces,
  };
}

interface PlanSurfaceSource {
  id: string;
  width: number;
  height: number;
  channels: 1 | 4;
  defaultFill: [number, number, number, number];
  version: number;
  resetEpoch: number;
  entries: () => Iterable<[number, Uint8Array | Uint8ClampedArray]>;
  hasTile: (key: number) => boolean;
  getTileVersion: (key: number) => number;
}

function resolvePlanSurfaceSource(
  id: string,
  input: {
    surfaceStore: SurfaceStore;
    selectionSurfaceId?: string;
    selectionSnapshotOverride?: SelectionSurfaceSnapshot | null;
  }
): PlanSurfaceSource | null {
  if (input.selectionSnapshotOverride !== undefined && id === input.selectionSurfaceId) {
    const snap = input.selectionSnapshotOverride;
    if (!snap) return null;
    const tileKeySet = new Set(snap.tiles.map(([k]) => k));
    return {
      id,
      width: Math.max(1, Math.round(snap.width)),
      height: Math.max(1, Math.round(snap.height)),
      channels: 4,
      defaultFill: snap.defaultFill ?? [255, 255, 255, 0],
      version: snap.version,
      resetEpoch: 0,
      entries: () => snap.tiles,
      hasTile: (key: number) => tileKeySet.has(key),
      getTileVersion: () => snap.version,
    };
  }
  const surf = input.surfaceStore.get(id);
  if (!surf) return null;
  return {
    id: surf.id,
    width: surf.width,
    height: surf.height,
    channels: surf.channels,
    defaultFill: [...surf.defaultFill] as [number, number, number, number],
    version: surf.version,
    resetEpoch: surf.resetEpoch,
    entries: () => surf.tiles.entries(),
    hasTile: (key: number) => surf.tiles.has(key),
    getTileVersion: (key: number) => surf.tileVersions.get(key) ?? surf.version,
  };
}

/**
 * Computes the minimal incremental delta of dirty/deleted tile buffers relative to
 * prevTracker. Unchanged tiles across all surfaces are never cloned or transferred.
 */
export function buildIncrementalRecoveryPlan(
  input: {
    sessionId?: string;
    document: DocumentSettings;
    layers: Layer[];
    activeLayerId: string;
    savedSelections: SavedSelectionEntry[];
    surfaceStore: SurfaceStore;
    hasUnsavedChanges: boolean;
    selectionSurfaceId?: string;
    selectionSnapshotOverride?: SelectionSurfaceSnapshot | null;
    updatedAt?: number;
  },
  prevTracker: RecoveryTracker
): IncrementalRecoveryPlan {
  const sessionKey = input.sessionId;
  const effectiveSelectionId =
    input.selectionSnapshotOverride === null ? undefined : input.selectionSurfaceId;
  const ids = collectRecoverySurfaceIds(
    input.layers,
    input.savedSelections,
    effectiveSelectionId
  );

  const upsertTiles: RecoveryTileTransfer[] = [];
  const deletePks: string[] = [];
  const deleteSurfaceIds: string[] = [];
  const nextTracker: RecoveryTracker = new Map();
  const surfacesMeta: RecoverySurfaceMeta[] = [];

  for (const id of ids) {
    const surf = resolvePlanSurfaceSource(id, input);
    if (!surf) continue;

    const defaultFillKey = `${surf.defaultFill[0]},${surf.defaultFill[1]},${surf.defaultFill[2]},${surf.defaultFill[3]}`;
    const prev = prevTracker.get(id);
    const needsFullResync =
      !prev ||
      prev.width !== surf.width ||
      prev.height !== surf.height ||
      prev.defaultFillKey !== defaultFillKey ||
      prev.resetEpoch !== surf.resetEpoch;

    if (prev && needsFullResync) {
      deleteSurfaceIds.push(id);
    }

    const tileKeys: number[] = [];
    const nextTileVersions = new Map<number, number>();
    const tileIdentities = new Map<number, number>();

    for (const [key, buf] of surf.entries()) {
      tileKeys.push(key);
      const curVer = surf.getTileVersion(key);
      nextTileVersions.set(key, curVer);
      tileIdentities.set(key, bufferId(buf));

      const prevVer = needsFullResync ? undefined : prev?.tileVersions.get(key);
      if (prevVer !== curVer || prev?.tileIdentities.get(key) !== tileIdentities.get(key)) {
        upsertTiles.push({
          pk: makeRecoveryTilePk(id, key, sessionKey),
          sessionId: sessionKey || RECOVERY_RECORD_ID,
          surfaceId: id,
          key,
          bytes: new Uint8Array(buf),
        });
      }
    }

    if (prev && !needsFullResync) {
      for (const prevKey of prev.tileVersions.keys()) {
        if (!surf.hasTile(prevKey)) {
          deletePks.push(makeRecoveryTilePk(id, prevKey, sessionKey));
        }
      }
    }

    surfacesMeta.push({
      id: surf.id,
      width: surf.width,
      height: surf.height,
      channels: surf.channels,
      defaultFill: surf.defaultFill,
      version: surf.version,
      tileKeys,
    });

    nextTracker.set(id, {
      width: surf.width,
      height: surf.height,
      defaultFillKey,
      resetEpoch: surf.resetEpoch,
      tileVersions: nextTileVersions,
      tileIdentities,
    });
  }

  const recordId = sessionKey || RECOVERY_RECORD_ID;
  // Native maps live in separate records, so listing drafts and unchanged
  // autosaves never read or duplicate entire 16-bit images.
  const pbr16Bit: NonNullable<ProjectRecoveryMetaV2['pbr16Bit']> = [];
  for (const [layerId, map] of nativeMaps(input.layers)) {
    const { width, height, channels, u16, version } = map;
    if (u16.length !== width * height * channels) throw new Error('Mapa de 16 bits incompleto.');
    const id = pbrRecoveryId(layerId);
    const prev = prevTracker.get(id);
    const identity = bufferId(u16);
    if (prev?.tileVersions.get(0) !== version || prev.tileIdentities.get(0) !== identity) {
      upsertTiles.push({
        surfaceId: id, key: 0, sessionId: recordId, pk: makeRecoveryTilePk(id, 0, sessionKey),
        bytes: new Uint8Array(u16.slice().buffer),
      });
    }
    nextTracker.set(id, {
      width, height, defaultFillKey: 'u16', resetEpoch: 0,
      tileVersions: new Map([[0, version]]), tileIdentities: new Map([[0, identity]]),
    });
    pbr16Bit.push({ layerId, width, height, channels });
  }
  for (const prevId of prevTracker.keys()) {
    if (!nextTracker.has(prevId)) deleteSurfaceIds.push(prevId);
  }
  const meta: ProjectRecoveryMetaV2 = {
    pbr16Bit,
    id: recordId,
    sessionId: recordId,
    version: 2,
    updatedAt: input.updatedAt ?? Date.now(),
    hasUnsavedChanges: input.hasUnsavedChanges,
    document: { ...input.document },
    layers: cloneLayersLightweight(input.layers),
    activeLayerId: input.activeLayerId,
    savedSelections: input.savedSelections.map(s => ({ ...s })),
    surfaces: surfacesMeta,
  };

  return {
    meta,
    upsertTiles,
    deletePks,
    deleteSurfaceIds,
    nextTracker,
    reconcile: prevTracker.size === 0,
  };
}

function indexTiles(records: RecoveryTileRecord[], session?: string) {
  const index = new Map<string, Uint8Array>();
  for (const rec of records) {
    const key = recoveryTileKey(rec.surfaceId, rec.key);
    if (session) {
      const matches = rec.sessionId ? rec.sessionId === session :
        rec.pk === recoveryTileKey(rec.surfaceId, rec.key, session) ||
        (session === RECOVERY_RECORD_ID && rec.pk === key);
      if (!matches) continue;
    }
    index.set(key, rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes));
  }
  return index;
}

function restoreTiles(surfaces: RecoverySurfaceMeta[], index: Map<string, Uint8Array>) {
  return surfaces.map((meta): SerializedRecoverySurface => {
    const cols = Math.ceil(meta.width / TILE_SIZE);
    const tiles: SerializedRecoverySurface['tiles'] = [];
    for (const key of meta.tileKeys) {
      const bytes = index.get(recoveryTileKey(meta.id, key));
      const w = Math.min(TILE_SIZE, meta.width - (key % cols) * TILE_SIZE);
      const h = Math.min(TILE_SIZE, meta.height - Math.floor(key / cols) * TILE_SIZE);
      const size = w * h;
      if (!Number.isSafeInteger(key) || key < 0 || h <= 0 || w <= 0 || !bytes ||
          (meta.channels ? bytes.length !== size * meta.channels :
            bytes.length !== size && bytes.length !== size * 4)) {
        throw new Error(`Bloque de recuperación ausente o incompleto: ${meta.id} (${key}).`);
      }
      tiles.push([key, bytes]);
    }
    const { id, width, height, channels, version } = meta;
    return { id, width, height, channels, version, defaultFill: [...meta.defaultFill], tiles };
  });
}

export function hydrateSurfacesFromTileRecords(
  surfaces: RecoverySurfaceMeta[],
  records: RecoveryTileRecord[],
  session?: string
): SerializedRecoverySurface[] {
  return restoreTiles(surfaces, indexTiles(records, session));
}

export function decodeRecoverySnapshot(
  meta: ProjectRecoveryMetaV2,
  records: RecoveryTileRecord[]
): ProjectRecoverySnapshot {
  const sessionId = meta.sessionId || meta.id;
  const index = indexTiles(records, sessionId);
  const pbr16BitBuffers = new Map<string, NativeMap>();
  for (const { layerId, width, height, channels } of meta.pbr16Bit ?? []) {
    const bytes = index.get(recoveryTileKey(pbrRecoveryId(layerId), 0));
    if (!bytes || bytes.byteLength !== width * height * channels * 2) {
      throw new Error('Mapa de 16 bits ausente o incompleto.');
    }
    pbr16BitBuffers.set(layerId, {
      width, height, channels, bitDepth: 16, u16: new Uint16Array(bytes.slice().buffer),
    });
  }
  return {
    id: sessionId, sessionId, version: 1, updatedAt: meta.updatedAt,
    hasUnsavedChanges: meta.hasUnsavedChanges,
    document: meta.document as DocumentSettings,
    layers: meta.layers as Layer[], activeLayerId: meta.activeLayerId,
    savedSelections: meta.savedSelections as SavedSelectionEntry[],
    surfaces: restoreTiles(meta.surfaces, index), pbr16BitBuffers,
  };
}

export function shouldPromptRecovery(
  snapshot: ProjectRecoverySnapshot | null | undefined
): snapshot is ProjectRecoverySnapshot {
  if (!snapshot || snapshot.version !== 1) return false;
  if (!snapshot.hasUnsavedChanges) return false;
  if (!snapshot.document || !Array.isArray(snapshot.layers) || snapshot.layers.length === 0) {
    return false;
  }
  return snapshot.document.width > 0 && snapshot.document.height > 0;
}

export function prepareRestoredRecoveryProject(
  snapshot: ProjectRecoverySnapshot,
  selectionSurfaceId: string
): PreparedRecoveryProject {
  const stagedStore = new SurfaceStore();
  for (const s of snapshot.surfaces) {
    const hydrated = hydrateSurfaceFromRecovery(s);
    stagedStore.set(hydrated);
  }

  const restoredDoc: DocumentSettings = { ...snapshot.document };
  const restoredLayers = cloneLayersLightweight(snapshot.layers).map(layer => {
    let next = layer;
    if (isRasterBackedLayer(next) && next.surfaceId) {
      const surf = stagedStore.get(next.surfaceId);
      if (surf) {
        next = {
          ...next,
          surfaceVersion: surf.version,
          surfaceWidth: surf.width,
          surfaceHeight: surf.height,
          thumbnailUrl: stagedStore.renderThumbnailDataUrl(surf.id),
          contentBounds: surf.computeContentBounds(),
        };
      }
    }
    if (next.mask?.surfaceId) {
      const msurf = stagedStore.get(next.mask.surfaceId);
      if (msurf) {
        next = {
          ...next,
          mask: {
            ...next.mask,
            surfaceVersion: msurf.version,
            thumbnailUrl: stagedStore.renderThumbnailDataUrl(msurf.id),
          },
        };
      }
    }
    if (next.smartFiltersMask?.surfaceId) {
      const fmsurf = stagedStore.get(next.smartFiltersMask.surfaceId);
      if (fmsurf) {
        next = {
          ...next,
          smartFiltersMask: {
            ...next.smartFiltersMask,
            surfaceVersion: fmsurf.version,
            thumbnailUrl: stagedStore.renderThumbnailDataUrl(fmsurf.id),
          },
        };
      }
    }
    return next;
  });

  const restoredSelections = snapshot.savedSelections.map(s => {
    const surf = stagedStore.get(s.surfaceId);
    return {
      ...s,
      thumbnailUrl: surf ? stagedStore.renderThumbnailDataUrl(surf.id) : s.thumbnailUrl,
    };
  });

  let selectionSurface = stagedStore.get(selectionSurfaceId);
  if (
    !selectionSurface ||
    selectionSurface.width !== restoredDoc.width ||
    selectionSurface.height !== restoredDoc.height
  ) {
    selectionSurface = stagedStore.create(
      selectionSurfaceId,
      restoredDoc.width,
      restoredDoc.height,
      [255, 255, 255, 0]
    );
  }

  const resolvedActiveId = restoredLayers.some(l => l.id === snapshot.activeLayerId)
    ? snapshot.activeLayerId
    : restoredLayers[restoredLayers.length - 1]?.id || '';

  return {
    pbr16BitBuffers: snapshot.pbr16BitBuffers ?? new Map(),
    document: restoredDoc,
    layers: restoredLayers,
    activeLayerId: resolvedActiveId,
    savedSelections: restoredSelections,
    stagedStore,
    selectionSurface,
  };
}

const recoveryTrackersBySession = new Map<string, RecoveryTracker>();
let recoveryWorkerInstance: Worker | null = null;
let recoveryWorkerBroken = false;
let recoveryWorkerNextId = 1;
const recoveryWorkerPending = new Map<
  number,
  { resolve: () => void; reject: (err: Error) => void }
>();

export function resetRecoveryTracker(sessionId?: string): void {
  if (sessionId) {
    recoveryTrackersBySession.delete(sessionId);
  } else {
    recoveryTrackersBySession.clear();
  }
}

function getRecoveryWorker(): Worker | null {
  if (recoveryWorkerBroken) return null;
  if (typeof window === 'undefined' || typeof Worker === 'undefined') return null;
  if (!recoveryWorkerInstance) {
    try {
      recoveryWorkerInstance = new Worker(
        new URL('../engine/recoveryWorker.ts', import.meta.url),
        { type: 'module' }
      );
      recoveryWorkerInstance.onmessage = (e: MessageEvent<RecoveryWorkerResponse>) => {
        const entry = recoveryWorkerPending.get(e.data.id);
        if (!entry) return;
        recoveryWorkerPending.delete(e.data.id);
        if (e.data.ok) {
          entry.resolve();
        } else {
          entry.reject(new Error(e.data.error || 'Recovery worker error'));
        }
      };
      recoveryWorkerInstance.onerror = () => {
        recoveryWorkerBroken = true;
        for (const [, entry] of recoveryWorkerPending) {
          entry.reject(new Error('Recovery worker crashed'));
        }
        recoveryWorkerPending.clear();
        recoveryWorkerInstance?.terminate();
        recoveryWorkerInstance = null;
      };
    } catch {
      recoveryWorkerBroken = true;
      return null;
    }
  }
  return recoveryWorkerInstance;
}

function postRecoveryWorkerMessage(
  req:
    | Omit<Extract<RecoveryWorkerRequest, { type: 'write-incremental' }>, 'id'>
    | Omit<Extract<RecoveryWorkerRequest, { type: 'clear-all' }>, 'id'>
): Promise<void> {
  const worker = getRecoveryWorker();
  if (!worker) return Promise.reject(new Error('Recovery worker unavailable'));
  const id = recoveryWorkerNextId++;
  return new Promise((resolve, reject) => {
    recoveryWorkerPending.set(id, { resolve, reject });
    try {
      // Keep the immutable delta usable for retry even after a worker crash.
      worker.postMessage({ ...req, id } as RecoveryWorkerRequest);
    } catch (error) {
      recoveryWorkerPending.delete(id);
      reject(error);
    }
  });
}

function openRecoveryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB no disponible'));
      return;
    }
    const req = window.indexedDB.open(RECOVERY_DB_NAME, RECOVERY_DB_VERSION);
    req.onupgradeneeded = () => {
      upgradeRecoveryDbSchema(req.result, req.transaction);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

const pendingWrites = new Map<string, Promise<void>>();

function serializeRecovery<T>(id: string, operation: () => Promise<T>): Promise<T> {
  const previous = pendingWrites.get(id) ?? Promise.resolve();
  const result = previous.then(operation);
  const tail = result.then(() => undefined, () => undefined);
  pendingWrites.set(id, tail);
  void tail.then(() => {
    if (pendingWrites.get(id) === tail) pendingWrites.delete(id);
  });
  return result;
}

export type RecoverySaveResult =
  | { ok: true; via: 'worker' | 'indexedDB' }
  | { ok: false; error: unknown };

async function commitRecovery(write: RecoveryWrite): Promise<'worker' | 'indexedDB'> {
  if (getRecoveryWorker()) {
    try {
      await postRecoveryWorkerMessage({ type: 'write-incremental', ...write });
      return 'worker';
    } catch {
      // The worker can fail after receiving the bytes. Retry this exact revision.
    }
  }
  const db = await openRecoveryDb();
  try {
    await writeRecoveryTransaction(db, write);
    return 'indexedDB';
  } finally {
    db.close();
  }
}

export async function saveRecoveryIncremental(
  input: Parameters<typeof buildIncrementalRecoveryPlan>[0] & { replacesSessionId?: string }
): Promise<RecoverySaveResult> {
  const sessionId = input.sessionId || getTabRecoverySessionId();
  // Freeze the requested pixels before yielding. A queued revision cannot depend
  // on its predecessor succeeding, so it captures all populated tiles.
  const tracker = pendingWrites.has(sessionId) ? undefined : recoveryTrackersBySession.get(sessionId);
  let plan: IncrementalRecoveryPlan;
  try {
    plan = buildIncrementalRecoveryPlan({ ...input, sessionId }, tracker ?? new Map());
  } catch (error) {
    return { ok: false, error };
  }
  return serializeRecovery<RecoverySaveResult>(sessionId, async () => {
    const { nextTracker, ...write } = plan;
    try {
      const previous = input.replacesSessionId;
      const via = await commitRecovery({ ...write, replacesSessionId: previous });
      recoveryTrackersBySession.set(sessionId, nextTracker);
      if (previous && previous !== sessionId) {
        resetRecoveryTracker(previous);
        notifyRecoveryBroadcast('recovery-cleared', previous);
      }
      notifyRecoveryBroadcast('recovery-updated', sessionId);
      return { ok: true, via };
    } catch (error) {
      resetRecoveryTracker(sessionId);
      return { ok: false, error };
    }
  });
}

export async function saveRecoverySnapshot(snapshot: ProjectRecoverySnapshot): Promise<void> {
  const db = await openRecoveryDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(RECOVERY_LEGACY_STORE_NAME, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onabort = () => reject(tx.error);
      tx.objectStore(RECOVERY_LEGACY_STORE_NAME).put(snapshot);
    });
  } finally {
    db.close();
  }
}

export async function listRecoverySessions(): Promise<RecoverySessionSummary[]> {
  try {
    const db = await openRecoveryDb();
    try {
      const summaries: RecoverySessionSummary[] = [];
      if (db.objectStoreNames.contains(RECOVERY_META_STORE_NAME)) {
        const metas = await new Promise<ProjectRecoveryMetaV2[]>(resolve => {
          const tx = db.transaction(RECOVERY_META_STORE_NAME, 'readonly');
          const req = tx.objectStore(RECOVERY_META_STORE_NAME).getAll();
          req.onsuccess = () => resolve((req.result as ProjectRecoveryMetaV2[]) || []);
          req.onerror = () => resolve([]);
        });
        for (const meta of metas) {
          if (meta && meta.version === 2 && meta.hasUnsavedChanges) {
            const docObj = meta.document as DocumentSettings | undefined;
            summaries.push({
              sessionId: meta.sessionId || meta.id,
              documentName: docObj?.name || 'Borrador sin título',
              width: docObj?.width || 0,
              height: docObj?.height || 0,
              updatedAt: meta.updatedAt,
              hasUnsavedChanges: meta.hasUnsavedChanges,
            });
          }
        }
      }
      summaries.sort((a, b) => b.updatedAt - a.updatedAt);
      return summaries;
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
}

// Read metadata and its tiles in the same snapshot, even if an autosave starts
// between the two requests. A corrupt revision must never become a blank layer.
async function readSession(db: IDBDatabase, id: string): Promise<ProjectRecoverySnapshot | null> {
  const tx = db.transaction([RECOVERY_META_STORE_NAME, RECOVERY_TILES_STORE_NAME,
    RECOVERY_LEGACY_STORE_NAME], 'readonly');
  return new Promise((resolve, reject) => {
    let result: ProjectRecoverySnapshot | null = null;
    tx.onabort = () => reject(tx.error);
    tx.oncomplete = () => resolve(result);
    const metadata = tx.objectStore(RECOVERY_META_STORE_NAME).get(id);
    metadata.onsuccess = () => {
      const meta = metadata.result as ProjectRecoveryMetaV2 | undefined;
      if (!meta) {
        if (id === RECOVERY_RECORD_ID) {
          const legacy = tx.objectStore(RECOVERY_LEGACY_STORE_NAME).get(id);
          legacy.onsuccess = () => { result = legacy.result ?? null; };
        }
        return;
      }
      if (meta.version !== 2) return;
      const tiles = tx.objectStore(RECOVERY_TILES_STORE_NAME);
      const rows = id === RECOVERY_RECORD_ID
        ? tiles.getAll()
        : tiles.index('by_session').getAll(IDBKeyRange.only(id));
      rows.onsuccess = () => {
        try {
          result = decodeRecoverySnapshot(meta, rows.result);
        } catch (error) {
          reject(error);
        }
      };
    };
  });
}

export async function loadRecoverySnapshot(
  sessionId?: string,
  onError?: (error: unknown) => void
): Promise<ProjectRecoverySnapshot | null> {
  const target = sessionId || getTabRecoverySessionId();
  try {
    const db = await openRecoveryDb();
    try {
      const snapshot = await readSession(db, target);
      if (snapshot || sessionId || target === RECOVERY_RECORD_ID) return snapshot;
      return await readSession(db, RECOVERY_RECORD_ID);
    } finally {
      db.close();
    }
  } catch (error) {
    onError?.(error);
    return null;
  }
}

export function clearRecoverySnapshot(sessionId?: string): Promise<void> {
  const target = sessionId || getTabRecoverySessionId();
  return serializeRecovery(target, () => clearSession(target));
}

async function clearSession(targetSessionId: string): Promise<void> {
  resetRecoveryTracker(targetSessionId);
  const worker = getRecoveryWorker();
  if (worker) {
    try {
      await postRecoveryWorkerMessage({ type: 'clear-all', sessionId: targetSessionId });
      notifyRecoveryBroadcast('recovery-cleared', targetSessionId);
      return;
    } catch {
      // Fall through to IDB cleanup
    }
  }

  try {
    const db = await openRecoveryDb();
    try {
      const stores: string[] = [];
      if (db.objectStoreNames.contains(RECOVERY_META_STORE_NAME)) {
        stores.push(RECOVERY_META_STORE_NAME);
      }
      if (db.objectStoreNames.contains(RECOVERY_TILES_STORE_NAME)) {
        stores.push(RECOVERY_TILES_STORE_NAME);
      }
      if (db.objectStoreNames.contains(RECOVERY_LEGACY_STORE_NAME)) {
        stores.push(RECOVERY_LEGACY_STORE_NAME);
      }
      if (stores.length > 0) {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(stores, 'readwrite');
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          if (db.objectStoreNames.contains(RECOVERY_META_STORE_NAME)) {
            tx.objectStore(RECOVERY_META_STORE_NAME).delete(targetSessionId);
          }
          if (db.objectStoreNames.contains(RECOVERY_TILES_STORE_NAME)) {
            const tilesStore = tx.objectStore(RECOVERY_TILES_STORE_NAME);
            if (tilesStore.indexNames.contains('by_session')) {
              const req = tilesStore.index('by_session').openKeyCursor(IDBKeyRange.only(targetSessionId));
              req.onsuccess = () => {
                const cursor = req.result;
                if (!cursor) return;
                tilesStore.delete(cursor.primaryKey);
                cursor.continue();
              };
            }
          }
          if (
            targetSessionId === RECOVERY_RECORD_ID &&
            db.objectStoreNames.contains(RECOVERY_LEGACY_STORE_NAME)
          ) {
            tx.objectStore(RECOVERY_LEGACY_STORE_NAME).delete(RECOVERY_RECORD_ID);
          }
        });
      }
      notifyRecoveryBroadcast('recovery-cleared', targetSessionId);
    } finally {
      db.close();
    }
  } catch {
    // Graceful no-op
  }
}

export async function loadAllRecoverySnapshotsForBrowserSession(
  browserSessionId = getTabRecoverySessionId(),
  onError?: (error: unknown) => void
): Promise<ProjectRecoverySnapshot[]> {
  const sessions = (await listRecoverySessions()).filter(
    draft => isRecoverySessionForBrowser(draft.sessionId, browserSessionId)
  );
  const ids = sessions.length ? sessions.map(draft => draft.sessionId) : [RECOVERY_RECORD_ID];
  const snapshots: ProjectRecoverySnapshot[] = [];
  for (const id of ids) {
    const snapshot = await loadRecoverySnapshot(id, onError);
    if (shouldPromptRecovery(snapshot)) snapshots.push(snapshot);
  }
  return snapshots;
}

export async function clearAllRecoveryForBrowserSession(
  browserSessionId?: string
): Promise<void> {
  const targetBrowserSessionId = browserSessionId || getTabRecoverySessionId();
  const sessionIds = new Set<string>([targetBrowserSessionId, RECOVERY_RECORD_ID]);
  try {
    const db = await openRecoveryDb();
    try {
      if (db.objectStoreNames.contains(RECOVERY_META_STORE_NAME)) {
        const metas = await new Promise<ProjectRecoveryMetaV2[]>(resolve => {
          const tx = db.transaction(RECOVERY_META_STORE_NAME, 'readonly');
          const req = tx.objectStore(RECOVERY_META_STORE_NAME).getAll();
          req.onsuccess = () => resolve((req.result as ProjectRecoveryMetaV2[]) || []);
          req.onerror = () => resolve([]);
        });
        for (const meta of metas) {
          const sid = meta?.sessionId || meta?.id;
          if (sid && isRecoverySessionForBrowser(sid, targetBrowserSessionId)) {
            sessionIds.add(sid);
          }
        }
      }
    } finally {
      db.close();
    }
  } catch {
    // Proceed with known IDs
  }
  await Promise.all(Array.from(sessionIds).map(id => clearRecoverySnapshot(id)));
}

/**
 * Clears all recovery snapshots across every session in IndexedDB and notifies open tabs.
 */
export async function clearAllRecoverySnapshotsGlobally(): Promise<void> {
  await Promise.all(pendingWrites.values());
  resetRecoveryTracker();
  await clearAllRecoveryForBrowserSession();
  try {
    const db = await openRecoveryDb();
    try {
      const stores: string[] = [];
      if (db.objectStoreNames.contains(RECOVERY_META_STORE_NAME)) {
        stores.push(RECOVERY_META_STORE_NAME);
      }
      if (db.objectStoreNames.contains(RECOVERY_TILES_STORE_NAME)) {
        stores.push(RECOVERY_TILES_STORE_NAME);
      }
      if (db.objectStoreNames.contains(RECOVERY_LEGACY_STORE_NAME)) {
        stores.push(RECOVERY_LEGACY_STORE_NAME);
      }
      if (stores.length > 0) {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(stores, 'readwrite');
          tx.oncomplete = () => resolve();
          tx.onabort = () => reject(tx.error);
          for (const storeName of stores) {
            tx.objectStore(storeName).clear();
          }
        });
      }
      notifyRecoveryBroadcast('recovery-cleared', getTabRecoverySessionId());
    } finally {
      db.close();
    }
  } catch {
    // Graceful no-op when IndexedDB is unavailable
  }
}
