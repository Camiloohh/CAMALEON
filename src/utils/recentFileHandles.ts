import type { LocalFileHandle } from './localFileAccess';

// These references cannot be serialized to localStorage. Keep no copies of file contents.
const storeName = 'files';

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('camaleon_recent_files', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function syncRecentHandles(keys: string[], handle?: LocalFileHandle) {
  try {
    const db = await openDatabase();
    try {
      const store = db.transaction(storeName, 'readwrite').objectStore(storeName);
      if (!keys.length) {
        store.clear();
        return;
      }
      const request = store.getAllKeys();
      request.onsuccess = () => {
        for (const key of request.result) {
          if (!keys.includes(String(key))) store.delete(key);
        }
      };
      if (handle) store.put(handle, keys[0]);
    } finally {
      db.close();
    }
  } catch {
    // Private browsing and some file providers only support picking again.
  }
}

export async function loadRecentHandles(): Promise<Map<string, LocalFileHandle>> {
  const handles = new Map<string, LocalFileHandle>();
  try {
    const db = await openDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const request = db.transaction(storeName).objectStore(storeName).openCursor();
        request.onerror = () => reject(request.error);
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return resolve();
          handles.set(String(cursor.key), cursor.value);
          cursor.continue();
        };
      });
    } finally {
      db.close();
    }
  } catch {
    // The picker remains available if a handle cannot be restored.
  }
  return handles;
}

export async function readRecentFile(handle: LocalFileHandle) {
  const permission = await handle.queryPermission?.({ mode: 'read' });
  if (permission === 'prompt') {
    if (await handle.requestPermission?.({ mode: 'read' }) !== 'granted') return null;
  } else if (permission === 'denied') {
    throw new Error('Sin acceso al archivo');
  }
  return handle.getFile();
}
