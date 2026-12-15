import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CUSTOM_BRUSHES_STORAGE_KEY,
  CUSTOM_GRADIENT_PRESETS_STORAGE_KEY,
  FILTER_PRESETS_STORAGE_KEY,
  StorageLike,
  clearAllStudioCaches,
  clearPresetAndPaletteStorage,
  clearPwaAssetCacheBuckets,
  clearStudioCacheCategory,
  countStoredPresetEntries,
  filterNonAiCacheBucketNames,
  getStudioCacheInventory,
} from './storageCacheManager';
import {
  CAMALEON_AI_CACHE_BUCKET,
  TRANSFORMERS_CACHE_BUCKET,
} from '../ai/aiModelManager';
import { PALETTES_STORAGE_KEY } from '../constants/palettes';
import { RECENT_COLORS_STORAGE_KEY } from './recentColors';
import { RECENT_PROJECTS_STORAGE_KEY } from './recentProjects';

function createMemoryStorage(initial: Record<string, string> = {}): StorageLike {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem: k => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => map.set(k, v),
    removeItem: k => {
      map.delete(k);
    },
  };
}

function createMockCacheStorage(initialBuckets: string[]) {
  const buckets = new Set(initialBuckets);
  return {
    buckets,
    async keys() {
      return Array.from(buckets);
    },
    async delete(name: string) {
      return buckets.delete(name);
    },
  };
}

test('filterNonAiCacheBucketNames preserves AI model buckets while selecting PWA/asset caches', () => {
  const names = [
    CAMALEON_AI_CACHE_BUCKET,
    TRANSFORMERS_CACHE_BUCKET,
    'camaleon-ort-wasm-cache-v1',
    'google-fonts-cache',
    'workbox-precache-v2',
  ];
  assert.deepEqual(filterNonAiCacheBucketNames(names), [
    'camaleon-ort-wasm-cache-v1',
    'google-fonts-cache',
    'workbox-precache-v2',
  ]);
});

test('countStoredPresetEntries and clearPresetAndPaletteStorage handle brushes, filters, gradients, colors, and palettes', () => {
  const storage = createMemoryStorage({
    [CUSTOM_BRUSHES_STORAGE_KEY]: JSON.stringify([{ id: 'b1' }, { id: 'b2' }]),
    [FILTER_PRESETS_STORAGE_KEY]: JSON.stringify({ blur: [{ name: 'Soft' }], sharpen: [{ name: 'Crisp' }] }),
    [CUSTOM_GRADIENT_PRESETS_STORAGE_KEY]: JSON.stringify([{ id: 'g1' }]),
    [RECENT_COLORS_STORAGE_KEY]: JSON.stringify(['#ffffff', '#000000', '#90de4d']),
    [PALETTES_STORAGE_KEY]: JSON.stringify([{ id: 'camaleon', name: 'Paleta', colors: ['#90de4d'] }]),
    unrelated_pref_key: 'keep-me',
  });

  // 2 brushes + 2 filter groups + 1 gradient + 3 colors + 1 palette payload = 9
  assert.equal(countStoredPresetEntries(storage), 9);

  const removed = clearPresetAndPaletteStorage(storage);
  assert.equal(removed, 5);
  assert.equal(countStoredPresetEntries(storage), 0);
  assert.equal(storage.getItem('unrelated_pref_key'), 'keep-me');
});

test('clearPwaAssetCacheBuckets deletes PWA buckets while leaving AI model cache buckets untouched', async () => {
  const mockCaches = createMockCacheStorage([
    CAMALEON_AI_CACHE_BUCKET,
    TRANSFORMERS_CACHE_BUCKET,
    'camaleon-ort-wasm-cache-v1',
    'gstatic-fonts-cache',
  ]);

  const deleted = await clearPwaAssetCacheBuckets(mockCaches);
  assert.equal(deleted, 2);
  assert.equal(mockCaches.buckets.has(CAMALEON_AI_CACHE_BUCKET), true);
  assert.equal(mockCaches.buckets.has(TRANSFORMERS_CACHE_BUCKET), true);
  assert.equal(mockCaches.buckets.has('camaleon-ort-wasm-cache-v1'), false);
  assert.equal(mockCaches.buckets.has('gstatic-fonts-cache'), false);
});

test('getStudioCacheInventory, clearStudioCacheCategory, and clearAllStudioCaches coordinate every category cleanly', async () => {
  const storage = createMemoryStorage({
    [RECENT_PROJECTS_STORAGE_KEY]: JSON.stringify([{ id: 'r1' }, { id: 'r2' }]),
    [CUSTOM_BRUSHES_STORAGE_KEY]: JSON.stringify([{ id: 'b1' }]),
  });
  const mockCaches = createMockCacheStorage([
    TRANSFORMERS_CACHE_BUCKET,
    'camaleon-ort-wasm-cache-v1',
  ]);

  let drafts = 3;
  let fonts = 2;
  let plugins = 1;
  let recentsCleared = false;

  const deps = {
    storage,
    cacheStorage: mockCaches,
    clearRecentProjects: () => {
      storage.removeItem(RECENT_PROJECTS_STORAGE_KEY);
      recentsCleared = true;
    },
    getRecoveryDraftsCount: async () => drafts,
    clearRecoveryDrafts: async () => {
      drafts = 0;
    },
    getCustomFontsCount: async () => fonts,
    clearCustomFonts: async () => {
      fonts = 0;
    },
    getPluginsCount: async () => plugins,
    clearPlugins: async () => {
      plugins = 0;
    },
  };

  const initial = await getStudioCacheInventory(deps);
  assert.deepEqual(initial, {
    recentProjectsCount: 2,
    recoveryDraftsCount: 3,
    customFontsCount: 2,
    presetsItemCount: 1,
    pluginsCount: 1,
    pwaCacheBucketsCount: 1,
  });

  await clearStudioCacheCategory('recent-projects', deps);
  assert.equal(recentsCleared, true);
  assert.equal((await getStudioCacheInventory(deps)).recentProjectsCount, 0);

  await clearAllStudioCaches(deps);
  const afterAll = await getStudioCacheInventory(deps);
  assert.deepEqual(afterAll, {
    recentProjectsCount: 0,
    recoveryDraftsCount: 0,
    customFontsCount: 0,
    presetsItemCount: 0,
    pluginsCount: 0,
    pwaCacheBucketsCount: 0,
  });
  assert.equal(mockCaches.buckets.has(TRANSFORMERS_CACHE_BUCKET), true);
});
