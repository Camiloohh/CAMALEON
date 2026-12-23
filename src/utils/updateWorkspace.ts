import { SurfaceStore, surfaceStore } from '../engine/SurfaceStore';
import { markTileBufferShared } from '../engine/TiledSurface';
import { PrecisionPlane } from '../engine/highPrecision';
import { technicalMapStore } from '../pbr/technicalMapStore';
import type { WorkspaceDocumentTab } from '../state/workspaceDocuments';

const marker = 'camaleon:update:v1';
let reloading = false;
export const isUpdateReload = () => reloading;

export function pendingUpdate() {
  try {
    return sessionStorage.getItem(marker);
  } catch {
    return null;
  }
}

// Store the editable workspace in one transaction. IndexedDB preserves typed
// arrays, shared references, Maps, Dates and native file handles across reload.
function capture(tabs: WorkspaceDocumentTab[], activeTabId: string) {
  return {
    tabs, activeTabId,
    maps: Array.from(technicalMapStore.entries()),
    surfaces: Array.from(surfaceStore.entries(), ([id, s]) => ({
      id, width: s.width, height: s.height, channels: s.channels, defaultFill: s.defaultFill,
      tiles: s.tiles, expansionOffset: s.expansionOffset, version: s.version,
      precision: s.precision && {
        depth: s.precision.depth, profile: s.precision.profile, tiles: s.precision.tiles,
      },
    })),
  };
}

type Snapshot = ReturnType<typeof capture>;

function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    const request = indexedDB.open('camaleon-update', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('workspace');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      try {
        const tx = db.transaction('workspace', mode);
        tx.onabort = () => reject(tx.error);
        const operation = run(tx.objectStore('workspace'));
        tx.oncomplete = () => resolve(operation.result);
      } catch (error) {
        reject(error);
      } finally {
        db.close();
      }
    };
  });
}

async function read(key: string): Promise<Snapshot> {
  const data: Snapshot = await transact('readonly', store => store.get(key));
  if (!data?.tabs.some(tab => tab.tabId === data.activeTabId)) throw Error('Invalid workspace');
  return data;
}

const discard = (key: string) => transact('readwrite', store => store.delete(key)).catch(() => {});

export async function reloadWithWorkspace(
  tabs: WorkspaceDocumentTab[], activeTabId: string, stillCurrent: () => boolean
) {
  const key = crypto.randomUUID();
  try {
    if (tabs.length) {
      const snapshot = capture(tabs, activeTabId);
      await transact('readwrite', store => store.put(snapshot, key));
      const check = await read(key);
      if (check.tabs.length !== tabs.length || check.surfaces.length !== snapshot.surfaces.length) {
        throw Error('Incomplete workspace');
      }
      if (!stillCurrent()) throw Error('Workspace changed');
      sessionStorage.setItem(marker, key);
    }
    reloading = true;
    window.location.reload();
  } catch (error) {
    reloading = false;
    if (pendingUpdate() === key) sessionStorage.removeItem(marker);
    void discard(key);
    throw error;
  }
}

export async function restoreUpdate(key: string, mount: (tabs: WorkspaceDocumentTab[], active: WorkspaceDocumentTab) => void) {
  const { tabs, activeTabId, surfaces, maps } = await read(key);
  const staged = new SurfaceStore();
  for (const s of surfaces) {
    const target = staged.create(s.id, s.width, s.height, s.defaultFill, s.channels);
    target.version = s.version;
    target.expansionOffset = s.expansionOffset;
    for (const [k, bytes] of s.tiles) {
      markTileBufferShared(bytes);
      target.tiles.set(k, bytes);
      target.tileVersions.set(k, 1);
    }
    if (s.precision) {
      target.precision = new PrecisionPlane(s.precision.depth, s.precision.profile);
      for (const [k, samples] of s.precision.tiles) target.precision.set(k, samples);
    }
  }
  surfaceStore.replaceAllFrom(staged);
  for (const [id, map] of maps) {
    technicalMapStore.set(id, map.width, map.height, map.channels, map.bitDepth, map.u16.slice());
  }
  mount(tabs, tabs.find(tab => tab.tabId === activeTabId)!);
}

// Only release the temporary copy once React has committed the restored editor.
export function finishUpdate(key: string) {
  if (pendingUpdate() !== key) return;
  sessionStorage.removeItem(marker);
  void discard(key);
}
