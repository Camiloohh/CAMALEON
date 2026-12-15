import {
  DocumentSettings,
  Layer,
  SavedSelectionEntry,
} from '../types/editor';
import { SurfaceStore } from '../engine/SurfaceStore';
import { TiledSurface } from '../engine/TiledSurface';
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
} from '../engine/recoveryWorker';
import type { SelectionSurfaceSnapshot } from '../state/workspaceDocuments';

export const RECOVERY_DEBOUNCE_MS = 4500;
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

export interface ProjectRecoverySnapshot {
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
}

export type RecoveryTracker = Map<string, RecoverySurfaceTrackEntry>;

export interface RecoveryTileRecord {
  pk: string;
  sessionId?: string;
  surfaceId: string;
  key: number;
  bytes: Uint8Array;
}

export interface IncrementalRecoveryPlan {
  meta: ProjectRecoveryMetaV2;
  upsertTiles: RecoveryTileTransfer[];
  deletePks: string[];
  deleteSurfaceIds: string[];
  nextTracker: RecoveryTracker;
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

export function makeRecoveryTilePk(
  surfaceId: string,
  key: number,
  sessionId?: string
): string {
  return sessionId ? `${sessionId}::${surfaceId}:${key}` : `${surfaceId}:${key}`;
}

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

  for (const prevId of prevTracker.keys()) {
    if (!ids.has(prevId)) {
      deleteSurfaceIds.push(prevId);
    } else {
      const surf = resolvePlanSurfaceSource(prevId, input);
      if (!surf) {
        deleteSurfaceIds.push(prevId);
      }
    }
  }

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

    for (const [key, buf] of surf.entries()) {
      tileKeys.push(key);
      const curVer = surf.getTileVersion(key);
      nextTileVersions.set(key, curVer);

      const prevVer = needsFullResync ? undefined : prev?.tileVersions.get(key);
      if (prevVer === undefined || prevVer !== curVer) {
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
    });
  }

  const recordId = sessionKey || RECOVERY_RECORD_ID;
  const meta: ProjectRecoveryMetaV2 = {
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
  };
}

export function hydrateSurfacesFromTileRecords(
  surfacesMeta: RecoverySurfaceMeta[],
  tileRecords: RecoveryTileRecord[],
  sessionIdFilter?: string
): SerializedRecoverySurface[] {
  const tilesBySurface = new Map<string, Array<[number, Uint8Array]>>();
  for (const rec of tileRecords) {
    if (sessionIdFilter) {
      const recSession = rec.sessionId || (rec.pk.includes('::') ? rec.pk.split('::')[0] : RECOVERY_RECORD_ID);
      if (recSession !== sessionIdFilter) continue;
    }
    let arr = tilesBySurface.get(rec.surfaceId);
    if (!arr) {
      arr = [];
      tilesBySurface.set(rec.surfaceId, arr);
    }
    const bytes = rec.bytes instanceof Uint8Array ? rec.bytes : new Uint8Array(rec.bytes);
    arr.push([rec.key, bytes]);
  }

  return surfacesMeta.map(meta => ({
    id: meta.id,
    width: meta.width,
    height: meta.height,
    channels: meta.channels,
    defaultFill: [...meta.defaultFill] as [number, number, number, number],
    version: meta.version,
    tiles: tilesBySurface.get(meta.id) || [],
  }));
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
    | Omit<Extract<RecoveryWorkerRequest, { type: 'clear-all' }>, 'id'>,
  transfer: Transferable[] = []
): Promise<void> {
  const worker = getRecoveryWorker();
  if (!worker) return Promise.reject(new Error('Recovery worker unavailable'));
  const id = recoveryWorkerNextId++;
  return new Promise((resolve, reject) => {
    recoveryWorkerPending.set(id, { resolve, reject });
    worker.postMessage({ ...req, id } as RecoveryWorkerRequest, transfer);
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

async function writeIncrementalFallbackIdb(
  plan: IncrementalRecoveryPlan,
  sessionId: string
): Promise<void> {
  const db = await openRecoveryDb();
  try {
    const tx = db.transaction(
      [RECOVERY_META_STORE_NAME, RECOVERY_TILES_STORE_NAME],
      'readwrite'
    );
    const metaStore = tx.objectStore(RECOVERY_META_STORE_NAME);
    const tilesStore = tx.objectStore(RECOVERY_TILES_STORE_NAME);
    const txDone = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error);
    });

    const keepPks = new Set<string>();
    for (const tile of plan.upsertTiles) {
      keepPks.add(tile.pk);
      tilesStore.put({ ...tile, sessionId });
    }
    for (const pk of plan.deletePks) {
      tilesStore.delete(pk);
    }
    for (const sid of plan.deleteSurfaceIds) {
      const index = tilesStore.index('by_surface');
      const range = IDBKeyRange.only(sid);
      const cursorReq = index.openCursor(range);
      cursorReq.onsuccess = () => {
        const cursor = cursorReq.result;
        if (!cursor) return;
        const pk = String(cursor.primaryKey);
        const val = cursor.value as RecoveryTileRecord | undefined;
        const matchesSession = val?.sessionId === sessionId || pk.startsWith(`${sessionId}::`);
        if (matchesSession && !keepPks.has(pk)) {
          tilesStore.delete(cursor.primaryKey);
        }
        cursor.continue();
      };
    }
    metaStore.put(plan.meta);
    await txDone;
  } finally {
    db.close();
  }
}

export async function saveRecoveryIncremental(input: {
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
}): Promise<void> {
  const sessionId = input.sessionId || getTabRecoverySessionId();
  const prevTracker = recoveryTrackersBySession.get(sessionId) ?? new Map();
  const plan = buildIncrementalRecoveryPlan({ ...input, sessionId }, prevTracker);
  recoveryTrackersBySession.set(sessionId, plan.nextTracker);

  const worker = getRecoveryWorker();
  if (worker) {
    try {
      const transfers: Transferable[] = plan.upsertTiles.map(t => t.bytes.buffer);
      await postRecoveryWorkerMessage(
        {
          type: 'write-incremental',
          sessionId,
          meta: plan.meta,
          upsertTiles: plan.upsertTiles,
          deletePks: plan.deletePks,
          deleteSurfaceIds: plan.deleteSurfaceIds,
        },
        transfers
      );
      notifyRecoveryBroadcast('recovery-updated', sessionId);
      return;
    } catch {
      // Fall through to IDB fallback
    }
  }

  try {
    await writeIncrementalFallbackIdb(plan, sessionId);
    notifyRecoveryBroadcast('recovery-updated', sessionId);
  } catch {
    resetRecoveryTracker(sessionId);
  }
}

export async function saveRecoverySnapshot(
  snapshot: ProjectRecoverySnapshot
): Promise<void> {
  try {
    const db = await openRecoveryDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(RECOVERY_LEGACY_STORE_NAME, 'readwrite');
      const store = tx.objectStore(RECOVERY_LEGACY_STORE_NAME);
      const req = store.put(snapshot);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
    db.close();
  } catch {
    // Graceful no-op in environments without IndexedDB or quota limits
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

export async function loadRecoverySnapshot(
  sessionId?: string
): Promise<ProjectRecoverySnapshot | null> {
  const targetSessionId = sessionId || getTabRecoverySessionId();
  try {
    const db = await openRecoveryDb();
    try {
      if (
        db.objectStoreNames.contains(RECOVERY_META_STORE_NAME) &&
        db.objectStoreNames.contains(RECOVERY_TILES_STORE_NAME)
      ) {
        const readMetaById = (id: string) =>
          new Promise<ProjectRecoveryMetaV2 | null>(resolve => {
            const tx = db.transaction(RECOVERY_META_STORE_NAME, 'readonly');
            const req = tx.objectStore(RECOVERY_META_STORE_NAME).get(id);
            req.onsuccess = () => resolve((req.result as ProjectRecoveryMetaV2) || null);
            req.onerror = () => resolve(null);
          });

        let meta = await readMetaById(targetSessionId);
        let matchedSession = targetSessionId;

        // Fall back cleanly to legacy single-tab record only when explicit session wasn't found
        if (!meta && !sessionId && targetSessionId !== RECOVERY_RECORD_ID) {
          meta = await readMetaById(RECOVERY_RECORD_ID);
          if (meta) matchedSession = RECOVERY_RECORD_ID;
        }

        if (meta && meta.version === 2) {
          const tileRecords = await new Promise<RecoveryTileRecord[]>(resolve => {
            const tx = db.transaction(RECOVERY_TILES_STORE_NAME, 'readonly');
            const store = tx.objectStore(RECOVERY_TILES_STORE_NAME);
            if (store.indexNames.contains('by_session')) {
              const req = store.index('by_session').getAll(IDBKeyRange.only(matchedSession));
              req.onsuccess = () => {
                const res = (req.result as RecoveryTileRecord[]) || [];
                if (res.length > 0 || matchedSession !== RECOVERY_RECORD_ID) {
                  resolve(res);
                } else {
                  const allReq = store.getAll();
                  allReq.onsuccess = () => resolve((allReq.result as RecoveryTileRecord[]) || []);
                  allReq.onerror = () => resolve([]);
                }
              };
              req.onerror = () => resolve([]);
            } else {
              const req = store.getAll();
              req.onsuccess = () => resolve((req.result as RecoveryTileRecord[]) || []);
              req.onerror = () => resolve([]);
            }
          });

          const surfaces = hydrateSurfacesFromTileRecords(
            meta.surfaces,
            tileRecords,
            matchedSession === RECOVERY_RECORD_ID ? undefined : matchedSession
          );
          return {
            id: matchedSession,
            sessionId: matchedSession,
            version: 1,
            updatedAt: meta.updatedAt,
            hasUnsavedChanges: meta.hasUnsavedChanges,
            document: meta.document as DocumentSettings,
            layers: meta.layers as Layer[],
            activeLayerId: meta.activeLayerId,
            savedSelections: meta.savedSelections as SavedSelectionEntry[],
            surfaces,
          };
        }
      }

      if (db.objectStoreNames.contains(RECOVERY_LEGACY_STORE_NAME)) {
        const legacy = await new Promise<ProjectRecoverySnapshot | null>(resolve => {
          const tx = db.transaction(RECOVERY_LEGACY_STORE_NAME, 'readonly');
          const req = tx.objectStore(RECOVERY_LEGACY_STORE_NAME).get(RECOVERY_RECORD_ID);
          req.onsuccess = () => resolve((req.result as ProjectRecoverySnapshot) || null);
          req.onerror = () => resolve(null);
        });
        return legacy;
      }

      return null;
    } finally {
      db.close();
    }
  } catch {
    return null;
  }
}

export async function clearRecoverySnapshot(sessionId?: string): Promise<void> {
  const targetSessionId = sessionId || getTabRecoverySessionId();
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
          tx.onerror = () => reject(tx.error);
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
  browserSessionId?: string
): Promise<ProjectRecoverySnapshot[]> {
  const targetBrowserSessionId = browserSessionId || getTabRecoverySessionId();
  try {
    const db = await openRecoveryDb();
    try {
      const results: ProjectRecoverySnapshot[] = [];
      if (
        db.objectStoreNames.contains(RECOVERY_META_STORE_NAME) &&
        db.objectStoreNames.contains(RECOVERY_TILES_STORE_NAME)
      ) {
        const metas = await new Promise<ProjectRecoveryMetaV2[]>(resolve => {
          const tx = db.transaction(RECOVERY_META_STORE_NAME, 'readonly');
          const req = tx.objectStore(RECOVERY_META_STORE_NAME).getAll();
          req.onsuccess = () => resolve((req.result as ProjectRecoveryMetaV2[]) || []);
          req.onerror = () => resolve([]);
        });

        let matching = metas.filter(m => {
          if (!m || m.version !== 2 || !m.hasUnsavedChanges) return false;
          const sid = m.sessionId || m.id;
          return isRecoverySessionForBrowser(sid, targetBrowserSessionId);
        });

        if (matching.length === 0 && targetBrowserSessionId !== RECOVERY_RECORD_ID) {
          matching = metas.filter(
            m =>
              m &&
              m.version === 2 &&
              m.hasUnsavedChanges &&
              (m.sessionId || m.id) === RECOVERY_RECORD_ID
          );
        }

        matching.sort((a, b) => b.updatedAt - a.updatedAt);

        for (const meta of matching) {
          const matchedSession = meta.sessionId || meta.id;
          const tileRecords = await new Promise<RecoveryTileRecord[]>(resolve => {
            const tx = db.transaction(RECOVERY_TILES_STORE_NAME, 'readonly');
            const store = tx.objectStore(RECOVERY_TILES_STORE_NAME);
            if (store.indexNames.contains('by_session')) {
              const req = store.index('by_session').getAll(IDBKeyRange.only(matchedSession));
              req.onsuccess = () => {
                const res = (req.result as RecoveryTileRecord[]) || [];
                if (res.length > 0 || matchedSession !== RECOVERY_RECORD_ID) {
                  resolve(res);
                } else {
                  const allReq = store.getAll();
                  allReq.onsuccess = () => resolve((allReq.result as RecoveryTileRecord[]) || []);
                  allReq.onerror = () => resolve([]);
                }
              };
              req.onerror = () => resolve([]);
            } else {
              const req = store.getAll();
              req.onsuccess = () => resolve((req.result as RecoveryTileRecord[]) || []);
              req.onerror = () => resolve([]);
            }
          });

          const surfaces = hydrateSurfacesFromTileRecords(
            meta.surfaces,
            tileRecords,
            matchedSession === RECOVERY_RECORD_ID ? undefined : matchedSession
          );
          const snap: ProjectRecoverySnapshot = {
            id: matchedSession,
            sessionId: matchedSession,
            version: 1,
            updatedAt: meta.updatedAt,
            hasUnsavedChanges: meta.hasUnsavedChanges,
            document: meta.document as DocumentSettings,
            layers: meta.layers as Layer[],
            activeLayerId: meta.activeLayerId,
            savedSelections: meta.savedSelections as SavedSelectionEntry[],
            surfaces,
          };
          if (shouldPromptRecovery(snap)) {
            results.push(snap);
          }
        }
      }

      if (results.length === 0 && db.objectStoreNames.contains(RECOVERY_LEGACY_STORE_NAME)) {
        const legacy = await new Promise<ProjectRecoverySnapshot | null>(resolve => {
          const tx = db.transaction(RECOVERY_LEGACY_STORE_NAME, 'readonly');
          const req = tx.objectStore(RECOVERY_LEGACY_STORE_NAME).get(RECOVERY_RECORD_ID);
          req.onsuccess = () => resolve((req.result as ProjectRecoverySnapshot) || null);
          req.onerror = () => resolve(null);
        });
        if (shouldPromptRecovery(legacy)) {
          results.push(legacy);
        }
      }

      return results;
    } finally {
      db.close();
    }
  } catch {
    return [];
  }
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
          tx.onerror = () => reject(tx.error);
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
