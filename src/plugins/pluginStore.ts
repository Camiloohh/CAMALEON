/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { InstalledPluginRecord } from './types';

const DB_NAME = 'camaleon_plugins_db';
const DB_VERSION = 1;
const STORE_NAME = 'plugins';

const memoryFallback = new Map<string, InstalledPluginRecord>();

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

function openPluginsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('No se pudo abrir camaleon_plugins_db'));
  });
}

export async function listInstalledPlugins(): Promise<InstalledPluginRecord[]> {
  if (!hasIndexedDb()) {
    return Array.from(memoryFallback.values()).sort((a, b) => a.installedAt - b.installedAt);
  }
  const db = await openPluginsDb();
  try {
    return await new Promise<InstalledPluginRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const list = (req.result as InstalledPluginRecord[]) || [];
        list.sort((a, b) => (a.installedAt || 0) - (b.installedAt || 0));
        resolve(list);
      };
      req.onerror = () => reject(req.error ?? new Error('Error leyendo plugins instalados'));
    });
  } finally {
    db.close();
  }
}

export async function saveInstalledPlugin(record: InstalledPluginRecord): Promise<void> {
  if (!hasIndexedDb()) {
    memoryFallback.set(record.id, structuredClone(record));
    return;
  }
  const db = await openPluginsDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Error guardando plugin'));
      tx.onabort = () => reject(tx.error ?? new Error('Transacción abortada guardando plugin'));
    });
  } finally {
    db.close();
  }
}

export async function setPluginEnabled(
  pluginId: string,
  enabled: boolean
): Promise<InstalledPluginRecord | null> {
  const all = await listInstalledPlugins();
  const target = all.find(p => p.id === pluginId);
  if (!target) return null;
  const updated: InstalledPluginRecord = {
    ...target,
    enabled,
    updatedAt: Date.now(),
  };
  await saveInstalledPlugin(updated);
  return updated;
}

export async function removeInstalledPlugin(pluginId: string): Promise<void> {
  if (!hasIndexedDb()) {
    memoryFallback.delete(pluginId);
    return;
  }
  const db = await openPluginsDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(pluginId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Error desinstalando plugin'));
    });
  } finally {
    db.close();
  }
}

export async function clearPluginStore(): Promise<void> {
  memoryFallback.clear();
  if (!hasIndexedDb()) return;
  const db = await openPluginsDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Error limpiando almacén de plugins'));
    });
  } finally {
    db.close();
  }
}
