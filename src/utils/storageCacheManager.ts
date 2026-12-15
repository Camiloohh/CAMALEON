/**
 * Centralized Studio Cache & Storage Inventory / Cleanup Manager.
 * Separates project recents, recovery drafts, custom fonts, tool presets,
 * installed plugins, and PWA asset caches cleanly from AI model caches.
 */

import {
  CAMALEON_AI_CACHE_BUCKET,
  TRANSFORMERS_CACHE_BUCKET,
} from '../ai/aiModelManager';
import { PALETTES_STORAGE_KEY } from '../constants/palettes';
import { clearPluginStore, listInstalledPlugins } from '../plugins/pluginStore';
import { clearAllCustomFonts, loadStoredCustomFontsAsync } from './fonts';
import {
  clearAllRecoverySnapshotsGlobally,
  loadAllRecoverySnapshotsForBrowserSession,
} from './projectRecovery';
import { RECENT_COLORS_STORAGE_KEY } from './recentColors';
import {
  RECENT_PROJECTS_STORAGE_KEY,
  clearRecentProjectsList,
  loadRecentProjects,
} from './recentProjects';

export const CUSTOM_BRUSHES_STORAGE_KEY = 'camaleon_custom_brushes';
export const FILTER_PRESETS_STORAGE_KEY = 'camaleon_filter_presets_v1';
export const CUSTOM_GRADIENT_PRESETS_STORAGE_KEY = 'camaleon_custom_gradient_presets_v1';

export const PRESET_CACHE_STORAGE_KEYS: readonly string[] = [
  CUSTOM_BRUSHES_STORAGE_KEY,
  FILTER_PRESETS_STORAGE_KEY,
  CUSTOM_GRADIENT_PRESETS_STORAGE_KEY,
  RECENT_COLORS_STORAGE_KEY,
  PALETTES_STORAGE_KEY,
];

const AI_CACHE_BUCKET_SET = new Set<string>([
  CAMALEON_AI_CACHE_BUCKET,
  TRANSFORMERS_CACHE_BUCKET,
]);

export type StudioCacheCategory =
  | 'recent-projects'
  | 'recovery-drafts'
  | 'fonts'
  | 'presets'
  | 'plugins'
  | 'pwa-assets';

export interface StudioCacheInventory {
  recentProjectsCount: number;
  recoveryDraftsCount: number;
  customFontsCount: number;
  presetsItemCount: number;
  pluginsCount: number;
  pwaCacheBucketsCount: number;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface CacheStorageBucketInspector {
  keys(): Promise<string[]>;
  delete(name: string): Promise<boolean>;
}

export interface StudioCacheDeps {
  storage?: StorageLike | null;
  cacheStorage?: CacheStorageBucketInspector | null;
  getRecentProjectsCount?: () => number;
  clearRecentProjects?: () => void;
  getRecoveryDraftsCount?: () => Promise<number>;
  clearRecoveryDrafts?: () => Promise<void>;
  getCustomFontsCount?: () => Promise<number>;
  clearCustomFonts?: () => Promise<void>;
  getPluginsCount?: () => Promise<number>;
  clearPlugins?: () => Promise<void>;
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function getDefaultCacheStorage(): CacheStorageBucketInspector | null {
  try {
    if (typeof globalThis === 'undefined' || !('caches' in globalThis)) return null;
    const c = (globalThis as unknown as { caches?: CacheStorageBucketInspector }).caches;
    return c && typeof c.keys === 'function' && typeof c.delete === 'function' ? c : null;
  } catch {
    return null;
  }
}

export function filterNonAiCacheBucketNames(bucketNames: readonly string[]): string[] {
  return bucketNames.filter(name => typeof name === 'string' && !AI_CACHE_BUCKET_SET.has(name));
}

export function countStoredPresetEntries(storage: StorageLike | null = getDefaultStorage()): number {
  if (!storage) return 0;
  let total = 0;
  for (const key of PRESET_CACHE_STORAGE_KEYS) {
    try {
      const raw = storage.getItem(key);
      if (!raw) continue;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        if (key === PALETTES_STORAGE_KEY) {
          // Only count customized palette payload as 1 entry if persisted
          if (parsed.length > 0) total += 1;
        } else {
          total += parsed.length;
        }
      } else if (parsed && typeof parsed === 'object') {
        const objKeys = Object.keys(parsed);
        total += objKeys.length > 0 ? objKeys.length : 0;
      }
    } catch {
      // Ignore malformed JSON
    }
  }
  return total;
}

export function clearPresetAndPaletteStorage(
  storage: StorageLike | null = getDefaultStorage()
): number {
  if (!storage) return 0;
  let removed = 0;
  for (const key of PRESET_CACHE_STORAGE_KEYS) {
    try {
      if (storage.getItem(key) !== null) {
        removed += 1;
      }
      storage.removeItem(key);
    } catch {
      // Ignore storage errors
    }
  }
  return removed;
}

export async function clearPwaAssetCacheBuckets(
  cacheStorage: CacheStorageBucketInspector | null = getDefaultCacheStorage()
): Promise<number> {
  if (!cacheStorage) return 0;
  try {
    const allNames = await cacheStorage.keys();
    const targets = filterNonAiCacheBucketNames(allNames);
    let deleted = 0;
    for (const name of targets) {
      try {
        const ok = await cacheStorage.delete(name);
        if (ok) deleted += 1;
      } catch {
        // Ignore single bucket delete error
      }
    }
    return deleted;
  } catch {
    return 0;
  }
}

export async function getStudioCacheInventory(
  deps: StudioCacheDeps = {}
): Promise<StudioCacheInventory> {
  const storage = deps.storage !== undefined ? deps.storage : getDefaultStorage();
  const cacheStorage =
    deps.cacheStorage !== undefined ? deps.cacheStorage : getDefaultCacheStorage();

  const recentProjectsCount = deps.getRecentProjectsCount
    ? deps.getRecentProjectsCount()
    : (() => {
        if (storage) {
          try {
            const raw = storage.getItem(RECENT_PROJECTS_STORAGE_KEY);
            if (!raw) return 0;
            const parsed = JSON.parse(raw);
            return Array.isArray(parsed) ? parsed.length : 0;
          } catch {
            return 0;
          }
        }
        return loadRecentProjects().length;
      })();

  const [recoveryDraftsCount, customFontsCount, pluginsCount, pwaCacheBucketsCount] =
    await Promise.all([
      deps.getRecoveryDraftsCount
        ? deps.getRecoveryDraftsCount()
        : loadAllRecoverySnapshotsForBrowserSession()
            .then(snaps => snaps.length)
            .catch(() => 0),
      deps.getCustomFontsCount
        ? deps.getCustomFontsCount()
        : loadStoredCustomFontsAsync()
            .then(fonts => fonts.length)
            .catch(() => 0),
      deps.getPluginsCount
        ? deps.getPluginsCount()
        : listInstalledPlugins()
            .then(plugins => plugins.length)
            .catch(() => 0),
      cacheStorage
        ? cacheStorage
            .keys()
            .then(names => filterNonAiCacheBucketNames(names).length)
            .catch(() => 0)
        : Promise.resolve(0),
    ]);

  const presetsItemCount = countStoredPresetEntries(storage);

  return {
    recentProjectsCount,
    recoveryDraftsCount,
    customFontsCount,
    presetsItemCount,
    pluginsCount,
    pwaCacheBucketsCount,
  };
}

export async function clearStudioCacheCategory(
  category: StudioCacheCategory,
  deps: StudioCacheDeps = {}
): Promise<void> {
  const storage = deps.storage !== undefined ? deps.storage : getDefaultStorage();
  const cacheStorage =
    deps.cacheStorage !== undefined ? deps.cacheStorage : getDefaultCacheStorage();

  switch (category) {
    case 'recent-projects': {
      if (deps.clearRecentProjects) {
        deps.clearRecentProjects();
      } else if (storage) {
        storage.removeItem(RECENT_PROJECTS_STORAGE_KEY);
      } else {
        clearRecentProjectsList();
      }
      return;
    }
    case 'recovery-drafts': {
      if (deps.clearRecoveryDrafts) {
        await deps.clearRecoveryDrafts();
      } else {
        await clearAllRecoverySnapshotsGlobally();
      }
      return;
    }
    case 'fonts': {
      if (deps.clearCustomFonts) {
        await deps.clearCustomFonts();
      } else {
        await clearAllCustomFonts();
      }
      return;
    }
    case 'presets': {
      clearPresetAndPaletteStorage(storage);
      return;
    }
    case 'plugins': {
      if (deps.clearPlugins) {
        await deps.clearPlugins();
      } else {
        await clearPluginStore();
      }
      return;
    }
    case 'pwa-assets': {
      await clearPwaAssetCacheBuckets(cacheStorage);
      return;
    }
  }
}

export async function clearAllStudioCaches(deps: StudioCacheDeps = {}): Promise<void> {
  const categories: StudioCacheCategory[] = [
    'recent-projects',
    'recovery-drafts',
    'fonts',
    'presets',
    'plugins',
    'pwa-assets',
  ];
  for (const cat of categories) {
    await clearStudioCacheCategory(cat, deps);
  }
}
