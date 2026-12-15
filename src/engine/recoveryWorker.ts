/**
 * Dedicated Web Worker for incremental IndexedDB project auto-recovery persistence.
 * Receives only dirty/new tile buffers so the main thread avoids
 * full-document cloning and synchronous IDB transaction stalls on large 4K projects.
 * Records are scoped per browser tab sessionId so multiple tabs never overwrite each other.
 */

export const RECOVERY_DB_NAME = 'camaleon_recovery_db';
export const RECOVERY_DB_VERSION = 3;
export const RECOVERY_META_STORE_NAME = 'recovery_meta';
export const RECOVERY_TILES_STORE_NAME = 'recovery_tiles';
export const RECOVERY_LEGACY_STORE_NAME = 'recovery_snapshots';
export const RECOVERY_RECORD_ID = 'active_session';

export interface RecoveryTileTransfer {
  pk: string;
  sessionId?: string;
  surfaceId: string;
  key: number;
  bytes: Uint8Array;
}

export interface RecoverySurfaceMeta {
  id: string;
  width: number;
  height: number;
  channels?: 1 | 4;
  defaultFill: [number, number, number, number];
  version: number;
  tileKeys: number[];
}

export interface ProjectRecoveryMetaV2 {
  id: string;
  sessionId?: string;
  version: 2;
  updatedAt: number;
  hasUnsavedChanges: boolean;
  document: unknown;
  layers: unknown[];
  activeLayerId: string;
  savedSelections: unknown[];
  surfaces: RecoverySurfaceMeta[];
  pbr16Bit?: Array<{ layerId: string; width: number; height: number; channels: 1 | 4 }>;
}

export interface RecoveryWrite {
  meta: ProjectRecoveryMetaV2;
  upsertTiles: RecoveryTileTransfer[];
  deletePks: string[];
  deleteSurfaceIds: string[];
  reconcile: boolean;
  replacesSessionId?: string;
}

export type RecoveryWorkerRequest =
  | (RecoveryWrite & { id: number; type: 'write-incremental' })
  | {
      id: number;
      type: 'clear-all';
      sessionId?: string;
    };

export interface RecoveryWorkerResponse {
  id: number;
  ok: boolean;
  error?: string;
}

let cachedDb: IDBDatabase | null = null;

export function upgradeRecoveryDbSchema(
  db: IDBDatabase,
  tx: IDBTransaction | null
): void {
  if (!db.objectStoreNames.contains(RECOVERY_LEGACY_STORE_NAME)) {
    db.createObjectStore(RECOVERY_LEGACY_STORE_NAME, { keyPath: 'id' });
  }
  if (!db.objectStoreNames.contains(RECOVERY_META_STORE_NAME)) {
    db.createObjectStore(RECOVERY_META_STORE_NAME, { keyPath: 'id' });
  }
  if (!db.objectStoreNames.contains(RECOVERY_TILES_STORE_NAME)) {
    const tilesStore = db.createObjectStore(RECOVERY_TILES_STORE_NAME, { keyPath: 'pk' });
    tilesStore.createIndex('by_surface', 'surfaceId', { unique: false });
    tilesStore.createIndex('by_session', 'sessionId', { unique: false });
  } else if (tx) {
    const tilesStore = tx.objectStore(RECOVERY_TILES_STORE_NAME);
    if (!tilesStore.indexNames.contains('by_surface')) {
      tilesStore.createIndex('by_surface', 'surfaceId', { unique: false });
    }
    if (!tilesStore.indexNames.contains('by_session')) {
      tilesStore.createIndex('by_session', 'sessionId', { unique: false });
    }
  }
}

function openWorkerRecoveryDb(): Promise<IDBDatabase> {
  if (cachedDb) return Promise.resolve(cachedDb);
  return new Promise((resolve, reject) => {
    const req = self.indexedDB.open(RECOVERY_DB_NAME, RECOVERY_DB_VERSION);
    req.onupgradeneeded = () => {
      upgradeRecoveryDbSchema(req.result, req.transaction);
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
        if (cachedDb === db) cachedDb = null;
      };
      cachedDb = db;
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  });
}

function queueDeleteTilesBySession(
  store: IDBObjectStore,
  sessionId: string,
  keep?: ReadonlySet<string>
): void {
  // The legacy single-document store may contain unindexed rows.
  const legacy = sessionId === RECOVERY_RECORD_ID;
  const req = legacy
    ? store.openCursor()
    : store.index('by_session').openKeyCursor(IDBKeyRange.only(sessionId));
  req.onsuccess = () => {
    const cursor = req.result;
    if (!cursor) return;
    const pk = String(cursor.primaryKey);
    const belongs = !legacy || (((cursor as IDBCursorWithValue).value as RecoveryTileTransfer).sessionId
      ?? (pk.includes('::') ? null : RECOVERY_RECORD_ID)) === sessionId;
    if (belongs && !keep?.has(pk)) store.delete(cursor.primaryKey);
    cursor.continue();
  };
}

// Both the worker and the main-thread retry use exactly the same atomic write.
// A synchronous put() failure (e.g. DataCloneError) must abort earlier requests too.
export function writeRecoveryTransaction(db: IDBDatabase, req: RecoveryWrite): Promise<void> {
  const sessionId = req.meta.id;
  const previous = req.replacesSessionId;
  const stores = [RECOVERY_META_STORE_NAME, RECOVERY_TILES_STORE_NAME];
  if (previous === RECOVERY_RECORD_ID) stores.push(RECOVERY_LEGACY_STORE_NAME);
  const tx = db.transaction(stores, 'readwrite');
  return new Promise<void>((resolve, reject) => {
    let failure: unknown;
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(failure ?? tx.error ?? new Error('IndexedDB transaction aborted'));
    try {
      const meta = tx.objectStore(RECOVERY_META_STORE_NAME);
      const tiles = tx.objectStore(RECOVERY_TILES_STORE_NAME);
      for (const tile of req.upsertTiles) tiles.put({ ...tile, sessionId });
      if (req.reconcile || req.deleteSurfaceIds.length > 0) {
        // Include unchanged keys. Scan only this session, never sibling drafts.
        const keep = new Set<string>();
        for (const surface of req.meta.surfaces) {
          for (const key of surface.tileKeys) keep.add(recoveryTileKey(surface.id, key, sessionId));
        }
        for (const map of req.meta.pbr16Bit ?? []) {
          keep.add(recoveryTileKey(pbrRecoveryId(map.layerId), 0, sessionId));
        }
        queueDeleteTilesBySession(tiles, sessionId, keep);
      } else {
        for (const pk of req.deletePks) tiles.delete(pk);
      }
      meta.put(req.meta);
      if (previous && previous !== sessionId) {
        meta.delete(previous);
        queueDeleteTilesBySession(tiles, previous);
        if (previous === RECOVERY_RECORD_ID) {
          tx.objectStore(RECOVERY_LEGACY_STORE_NAME).delete(previous);
        }
      }
    } catch (error) {
      failure = error;
      tx.abort();
    }
  });
}

export function pbrRecoveryId(layerId: string): string {
  return 'pbr16:' + layerId;
}

export function recoveryTileKey(surfaceId: string, key: number, sessionId?: string): string {
  return sessionId ? `${sessionId}::${surfaceId}:${key}` : `${surfaceId}:${key}`;
}

async function handleClearSessionOrAll(sessionId?: string): Promise<void> {
  const db = await openWorkerRecoveryDb();
  const storeNames: string[] = [];
  if (db.objectStoreNames.contains(RECOVERY_META_STORE_NAME)) {
    storeNames.push(RECOVERY_META_STORE_NAME);
  }
  if (db.objectStoreNames.contains(RECOVERY_TILES_STORE_NAME)) {
    storeNames.push(RECOVERY_TILES_STORE_NAME);
  }
  if (db.objectStoreNames.contains(RECOVERY_LEGACY_STORE_NAME)) {
    storeNames.push(RECOVERY_LEGACY_STORE_NAME);
  }
  if (storeNames.length === 0) return;

  const tx = db.transaction(storeNames, 'readwrite');
  const txDone = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });

  if (sessionId) {
    if (db.objectStoreNames.contains(RECOVERY_META_STORE_NAME)) {
      tx.objectStore(RECOVERY_META_STORE_NAME).delete(sessionId);
    }
    if (db.objectStoreNames.contains(RECOVERY_TILES_STORE_NAME)) {
      queueDeleteTilesBySession(tx.objectStore(RECOVERY_TILES_STORE_NAME), sessionId);
    }
    if (
      sessionId === RECOVERY_RECORD_ID &&
      db.objectStoreNames.contains(RECOVERY_LEGACY_STORE_NAME)
    ) {
      tx.objectStore(RECOVERY_LEGACY_STORE_NAME).delete(RECOVERY_RECORD_ID);
    }
  } else {
    if (db.objectStoreNames.contains(RECOVERY_META_STORE_NAME)) {
      tx.objectStore(RECOVERY_META_STORE_NAME).delete(RECOVERY_RECORD_ID);
    }
    if (db.objectStoreNames.contains(RECOVERY_TILES_STORE_NAME)) {
      tx.objectStore(RECOVERY_TILES_STORE_NAME).clear();
    }
    if (db.objectStoreNames.contains(RECOVERY_LEGACY_STORE_NAME)) {
      tx.objectStore(RECOVERY_LEGACY_STORE_NAME).delete(RECOVERY_RECORD_ID);
    }
  }

  await txDone;
}

if (typeof document === 'undefined' && typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
  self.onmessage = async (event: MessageEvent<RecoveryWorkerRequest>) => {
    const req = event.data;
    try {
      if (req.type === 'write-incremental') {
        await writeRecoveryTransaction(await openWorkerRecoveryDb(), req);
      } else if (req.type === 'clear-all') {
        await handleClearSessionOrAll(req.sessionId);
      }
      const res: RecoveryWorkerResponse = { id: req.id, ok: true };
      self.postMessage(res);
    } catch (err: any) {
      const res: RecoveryWorkerResponse = {
        id: req.id,
        ok: false,
        error: err?.message || String(err),
      };
      self.postMessage(res);
    }
  };
}
