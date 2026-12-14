/**
 * Dedicated Web Worker for incremental IndexedDB project auto-recovery persistence.
 * Receives only dirty/new tile buffers via Transferables so the main thread avoids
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
}

export type RecoveryWorkerRequest =
  | {
      id: number;
      type: 'write-incremental';
      sessionId?: string;
      meta: ProjectRecoveryMetaV2;
      upsertTiles: RecoveryTileTransfer[];
      deletePks: string[];
      deleteSurfaceIds: string[];
    }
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

function queueDeleteTilesBySurface(
  tilesStore: IDBObjectStore,
  surfaceId: string,
  keepPkSet: Set<string>,
  sessionId?: string
): void {
  const index = tilesStore.index('by_surface');
  const range = IDBKeyRange.only(surfaceId);
  const req = index.openCursor(range);
  req.onsuccess = () => {
    const cursor = req.result;
    if (!cursor) return;
    const pk = String(cursor.primaryKey);
    const val = cursor.value as RecoveryTileTransfer | undefined;
    const matchesSession =
      !sessionId ||
      val?.sessionId === sessionId ||
      pk.startsWith(`${sessionId}::`);
    if (matchesSession && !keepPkSet.has(pk)) {
      tilesStore.delete(cursor.primaryKey);
    }
    cursor.continue();
  };
}

function queueDeleteTilesBySession(
  tilesStore: IDBObjectStore,
  sessionId: string
): void {
  if (tilesStore.indexNames.contains('by_session')) {
    const index = tilesStore.index('by_session');
    const req = index.openKeyCursor(IDBKeyRange.only(sessionId));
    req.onsuccess = () => {
      const cursor = req.result;
      if (!cursor) return;
      tilesStore.delete(cursor.primaryKey);
      cursor.continue();
    };
    return;
  }
  const req = tilesStore.openKeyCursor();
  req.onsuccess = () => {
    const cursor = req.result;
    if (!cursor) return;
    if (String(cursor.primaryKey).startsWith(`${sessionId}::`)) {
      tilesStore.delete(cursor.primaryKey);
    }
    cursor.continue();
  };
}

async function handleWriteIncremental(
  req: Extract<RecoveryWorkerRequest, { type: 'write-incremental' }>
): Promise<void> {
  const db = await openWorkerRecoveryDb();
  const tx = db.transaction(
    [RECOVERY_META_STORE_NAME, RECOVERY_TILES_STORE_NAME],
    'readwrite'
  );
  const metaStore = tx.objectStore(RECOVERY_META_STORE_NAME);
  const tilesStore = tx.objectStore(RECOVERY_TILES_STORE_NAME);

  const txDone = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });

  const keepPkSet = new Set<string>();
  const effectiveSessionId = req.sessionId || req.meta.sessionId || req.meta.id;
  for (const tile of req.upsertTiles) {
    keepPkSet.add(tile.pk);
    tilesStore.put({
      ...tile,
      sessionId: tile.sessionId || effectiveSessionId,
    });
  }

  for (const pk of req.deletePks) {
    tilesStore.delete(pk);
  }

  for (const sid of req.deleteSurfaceIds) {
    queueDeleteTilesBySurface(tilesStore, sid, keepPkSet, effectiveSessionId);
  }

  metaStore.put(req.meta);
  await txDone;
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

if (typeof self !== 'undefined' && typeof self.addEventListener === 'function') {
  self.onmessage = async (event: MessageEvent<RecoveryWorkerRequest>) => {
    const req = event.data;
    try {
      if (req.type === 'write-incremental') {
        await handleWriteIncremental(req);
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
