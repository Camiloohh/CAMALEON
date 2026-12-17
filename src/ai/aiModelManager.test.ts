import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AI_DOWNLOADED_STORAGE_KEY,
  AI_MODEL_REGISTRY,
  buildPinnedModelFileUrl,
  CacheBucketLike,
  CacheStorageLike,
  clearAllAICaches,
  computeSha256Hex,
  compositeEmbeddingKey,
  createVerifiedTransformersFetch,
  fetchAndCacheOnnxModel,
  isModelDownloaded,
  markModelDownloaded,
  resolveAiModelHost,
  StorageLike,
  verifyModelBytesSha256,
} from './aiModelManager';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: k => (map.has(k) ? map.get(k)! : null),
    setItem: (k, v) => map.set(k, v),
    removeItem: k => map.delete(k),
  };
}

function createMemoryCacheStorage(initialUrlsByBucket: Record<string, string[]> = {}): CacheStorageLike {
  const buckets = new Map<string, Map<string, Response>>();
  for (const [b, urls] of Object.entries(initialUrlsByBucket)) {
    const m = new Map<string, Response>();
    urls.forEach(u => m.set(u, new Response(new Uint8Array([1, 2, 3]))));
    buckets.set(b, m);
  }

  return {
    async open(name: string): Promise<CacheBucketLike> {
      if (!buckets.has(name)) buckets.set(name, new Map());
      const m = buckets.get(name)!;
      return {
        async keys() {
          return Array.from(m.keys()).map(url => ({ url }));
        },
        async match(req: string) {
          return m.get(req);
        },
        async put(req: string, res: Response) {
          m.set(req, res);
        },
        async delete(req: string) {
          return m.delete(req);
        },
      };
    },
    async delete(name: string) {
      return buckets.delete(name);
    },
  };
}

test('AI_MODEL_REGISTRY declares positive realistic MB sizes and pins immutable 40-char commit revisions', () => {
  assert.ok(AI_MODEL_REGISTRY['object-selection'].estimatedMB > 5);
  assert.ok(AI_MODEL_REGISTRY['object-detection'].estimatedMB > 5);
  assert.ok(AI_MODEL_REGISTRY['lama-inpaint'].estimatedMB > 20);

  for (const meta of Object.values(AI_MODEL_REGISTRY)) {
    assert.match(meta.revision, /^[a-f0-9]{40}$/, `${meta.id} revision must be a 40-hex commit SHA`);
    assert.ok(!meta.modelUrl.includes('/resolve/main/'), `${meta.id} must not use mutable /resolve/main/`);
    assert.ok(meta.modelUrl.includes(`/resolve/${meta.revision}/`), `${meta.id} must pin commit SHA in URL`);
    assert.match(meta.sha256, /^[a-f0-9]{64}$/, `${meta.id} must declare a valid SHA-256 digest`);
  }
});

test('resolveAiModelHost sanitizes custom host overrides and falls back safely', () => {
  assert.equal(resolveAiModelHost(''), 'https://huggingface.co');
  assert.equal(resolveAiModelHost('https://models.camaleon.app/hf/'), 'https://models.camaleon.app/hf');
  assert.equal(resolveAiModelHost('/local-models/'), '/local-models');
  assert.equal(resolveAiModelHost('javascript:alert(1)'), 'https://huggingface.co');
  assert.equal(
    buildPinnedModelFileUrl('repo/m', 'abc123', 'model.onnx', 'https://cdn.example.com'),
    'https://cdn.example.com/repo/m/resolve/abc123/model.onnx'
  );
});

test('isModelDownloaded returns false initially, true once cached with pinned revision, and suppresses future prompts', async () => {
  const storage = createMemoryStorage();
  const cacheStorage = createMemoryCacheStorage();

  assert.equal(await isModelDownloaded('lama-inpaint', storage, cacheStorage), false);
  assert.equal(await isModelDownloaded('object-selection', storage, cacheStorage), false);

  const lamaBucket = await cacheStorage.open(AI_MODEL_REGISTRY['lama-inpaint'].cacheBucket);
  await lamaBucket.put(AI_MODEL_REGISTRY['lama-inpaint'].modelUrl, new Response(new Uint8Array([42])));
  markModelDownloaded('lama-inpaint', storage);

  assert.equal(await isModelDownloaded('lama-inpaint', storage, cacheStorage), true);
  assert.equal(await isModelDownloaded('object-detection', storage, cacheStorage), false);
});

test('isModelDownloaded rejects unpinned /resolve/main/ legacy cache entries and resets to false if wiped', async () => {
  const storage = createMemoryStorage();
  storage.setItem(AI_DOWNLOADED_STORAGE_KEY, JSON.stringify({ 'object-detection': Date.now(), 'lama-inpaint': Date.now() }));
  const cacheWithLegacyMain = createMemoryCacheStorage({
    [AI_MODEL_REGISTRY['lama-inpaint'].cacheBucket]: [
      'https://huggingface.co/othytenk/lama-int4-int8/resolve/main/lama_int4_int8_r4.onnx',
    ],
  });

  assert.equal(await isModelDownloaded('object-detection', storage, cacheWithLegacyMain), false);
  assert.equal(await isModelDownloaded('lama-inpaint', storage, cacheWithLegacyMain), false);
});

test('clearAllAICaches removes both localStorage manifest and Cache Storage buckets', async () => {
  const storage = createMemoryStorage();
  const cacheStorage = createMemoryCacheStorage({
    [AI_MODEL_REGISTRY['lama-inpaint'].cacheBucket]: [AI_MODEL_REGISTRY['lama-inpaint'].modelUrl],
    [AI_MODEL_REGISTRY['object-selection'].cacheBucket]: [AI_MODEL_REGISTRY['object-selection'].modelUrl],
  });
  markModelDownloaded('lama-inpaint', storage);
  markModelDownloaded('object-selection', storage);

  assert.equal(await isModelDownloaded('lama-inpaint', storage, cacheStorage), true);
  assert.equal(await isModelDownloaded('object-selection', storage, cacheStorage), true);

  await clearAllAICaches(storage, cacheStorage);

  assert.equal(await isModelDownloaded('lama-inpaint', storage, cacheStorage), false);
  assert.equal(await isModelDownloaded('object-selection', storage, cacheStorage), false);
});

test('verifyModelBytesSha256 and fetchAndCacheOnnxModel reject tampered bytes and evict corrupted caches', async () => {
  const sample = new Uint8Array([1, 2, 3, 4, 5]);
  const sampleDigest = await computeSha256Hex(sample);
  await verifyModelBytesSha256(sample, sampleDigest, 'sample');
  await assert.rejects(
    verifyModelBytesSha256(new Uint8Array([9, 9, 9]), sampleDigest, 'tampered'),
    /integridad fallida/i
  );

  // Seed corrupted cache entry for lama-inpaint AND return tampered bytes from network -> must reject & NOT cache
  const storage = createMemoryStorage();
  const cacheStorage = createMemoryCacheStorage({
    [AI_MODEL_REGISTRY['lama-inpaint'].cacheBucket]: [AI_MODEL_REGISTRY['lama-inpaint'].modelUrl],
  });
  markModelDownloaded('lama-inpaint', storage);

  await assert.rejects(
    fetchAndCacheOnnxModel('lama-inpaint', undefined, undefined, {
      storage,
      cacheStorage,
      fetchFn: async () => new Response(new Uint8Array([99, 100, 101]), { status: 200 }),
    }),
    /integridad fallida/i
  );

  // Corrupted cache entry must have been evicted and storage unmarked
  const bucket = await cacheStorage.open(AI_MODEL_REGISTRY['lama-inpaint'].cacheBucket);
  assert.equal(await bucket.match(AI_MODEL_REGISTRY['lama-inpaint'].modelUrl), undefined);
  assert.equal(await isModelDownloaded('lama-inpaint', storage, cacheStorage), false);
});

test('createVerifiedTransformersFetch rejects tampered pinned model files while allowing Range HEAD/probe requests', async () => {
  const meta = AI_MODEL_REGISTRY['object-selection'];
  const configUrl = buildPinnedModelFileUrl(meta.repoId, meta.revision, 'config.json', 'https://huggingface.co');

  const verifiedFetch = createVerifiedTransformersFetch(async (_url, init) => {
    const h = new Headers(init?.headers);
    if (h.has('Range')) {
      return new Response(new Uint8Array([123]), { status: 206 });
    }
    return new Response(new TextEncoder().encode('{"tampered":true}'), { status: 200 });
  });

  // Range probe passes
  const probe = await verifiedFetch(configUrl, { headers: { Range: 'bytes=0-0' } });
  assert.equal(probe.status, 206);

  // Full fetch with wrong SHA-256 rejects
  await assert.rejects(verifiedFetch(configUrl), /integridad fallida/i);
});


test('SlimSAM keys distinguish tabs, geometry and composited pixels, including subviews', async () => {
  const storage = new Uint8ClampedArray([42, 0, 0, 0, 255, 255, 255, 255, 255, 77]);
  const pixels = storage.subarray(1, 9);
  const key = await compositeEmbeddingKey('A', 2, 1, pixels);
  assert.equal(await compositeEmbeddingKey('A', 2, 1, pixels.slice()), key);
  assert.notEqual(await compositeEmbeddingKey('B', 2, 1, pixels), key);
  assert.notEqual(await compositeEmbeddingKey('A', 1, 2, pixels), key);
  pixels[0]++;
  assert.notEqual(await compositeEmbeddingKey('A', 2, 1, pixels), key);
});
