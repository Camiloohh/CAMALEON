/**
 * AI Model Registry, Commit Pinning, SHA-256 Integrity Verification & Consent Manager.
 * Guarantees that every AI model is pinned to an immutable commit revision,
 * verified against its expected SHA-256 digest before caching or execution,
 * persists into Browser Cache Storage, and prompts only once before downloading.
 */

export type AIModelId = 'object-selection' | 'object-detection' | 'lama-inpaint' | 'swin2sr' | 'subpixel';

export interface AIModelDescriptor {
  id: AIModelId;
  title: string;
  featureLabel: string;
  description: string;
  estimatedMB: number;
  cacheBucket: string;
  repoId: string;
  revision: string;
  modelPath: string;
  modelUrl: string;
  sha256: string;
  fileChecksums: Readonly<Record<string, string>>;
  cacheSubstring: string;
}

export interface DownloadProgressInfo {
  loadedBytes: number;
  totalBytes: number;
  percent: number;
  statusText: string;
}

export const AI_DOWNLOADED_STORAGE_KEY = 'camaleon_ai_downloaded_models_v1';
export const CAMALEON_AI_CACHE_BUCKET = 'camaleon-ai-models-v2';
export const TRANSFORMERS_CACHE_BUCKET = 'transformers-cache';
export const DEFAULT_AI_MODEL_HOST = 'https://huggingface.co';

export function resolveAiModelHost(
  configuredBaseUrl?: string
): string {
  const raw =
    configuredBaseUrl ??
    ((import.meta as { env?: Record<string, string | undefined> }).env?.VITE_AI_MODEL_BASE_URL ?? '');
  const trimmed = typeof raw === 'string' ? raw.trim().replace(/\/+$/, '') : '';
  if (!trimmed) {
    return DEFAULT_AI_MODEL_HOST;
  }
  if (trimmed.startsWith('/')) {
    return trimmed;
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return `${parsed.origin}${parsed.pathname.replace(/\/+$/, '')}`;
    }
  } catch {
    // Fall back to pinned Hugging Face host on invalid override
  }
  return DEFAULT_AI_MODEL_HOST;
}

export function buildPinnedModelFileUrl(
  repoId: string,
  revision: string,
  filePath: string,
  baseHost = resolveAiModelHost()
): string {
  const cleanPath = filePath.replace(/^\/+/, '');
  return `${baseHost}/${repoId}/resolve/${encodeURIComponent(revision)}/${cleanPath}`;
}

export const AI_MODEL_REGISTRY: Record<AIModelId, AIModelDescriptor> = {
  'object-selection': {
    id: 'object-selection',
    title: 'Selección Inteligente de Objetos (SlimSAM)',
    featureLabel: 'Selección Inteligente IA',
    description:
      'Segmenta objetos con precisión de píxel al hacer clic o arrastrar una caja directamente sobre el lienzo.',
    estimatedMB: 13.2,
    cacheBucket: TRANSFORMERS_CACHE_BUCKET,
    repoId: 'Xenova/slimsam-77-uniform',
    revision: '5850ab45f587c112167512ffef949107115e26a0',
    modelPath: 'onnx/vision_encoder_quantized.onnx',
    modelUrl: buildPinnedModelFileUrl(
      'Xenova/slimsam-77-uniform',
      '5850ab45f587c112167512ffef949107115e26a0',
      'onnx/vision_encoder_quantized.onnx'
    ),
    sha256: 'cce23c7b2e5d4f330932738fb67ba518e04b0d99ccdd1cccd22a7da4e01f2971',
    fileChecksums: {
      'config.json': '6339884f168658d3ca6473b486973913fb33e84e625e06ae2dd7b4a808187419',
      'preprocessor_config.json': '225545a743c654e3c495ec6f545a0eaba57c8ba3fbbd8483b3cb1c0fc58db517',
      'onnx/vision_encoder_quantized.onnx':
        'cce23c7b2e5d4f330932738fb67ba518e04b0d99ccdd1cccd22a7da4e01f2971',
      'onnx/prompt_encoder_mask_decoder_quantized.onnx':
        'cb90b279f549d2cab7fd6e20c38522438c65d84bdcca3d2a764cff7d857fdce2',
    },
    cacheSubstring: 'Xenova/slimsam-77-uniform',
  },
  'object-detection': {
    id: 'object-detection',
    title: 'Detección Automática de Objetos (YOLOS)',
    featureLabel: 'Detectar Objetos',
    description:
      'Detecta y etiqueta automáticamente objetos en tu composición para seleccionarlos o eliminarlos con un clic.',
    estimatedMB: 9.5,
    cacheBucket: TRANSFORMERS_CACHE_BUCKET,
    repoId: 'Xenova/yolos-tiny',
    revision: '4c9a10a995f309a4183e74e0f5e9963418e7462d',
    modelPath: 'onnx/model_quantized.onnx',
    modelUrl: buildPinnedModelFileUrl(
      'Xenova/yolos-tiny',
      '4c9a10a995f309a4183e74e0f5e9963418e7462d',
      'onnx/model_quantized.onnx'
    ),
    sha256: '82b5c1de8aaaffd763c67d67b09b742a1c53628acfee3077af3fa59233e86b6b',
    fileChecksums: {
      'config.json': 'ce8640ba6bd97a7b36ccf2d0dba9a6ac233211e2dc0c5dc4c63d922e80338c08',
      'preprocessor_config.json': 'b010730968cdbccf8767b61b0a8e903396d831fd97f3c44cc9f0c0437deb7b7f',
      'onnx/model_quantized.onnx':
        '82b5c1de8aaaffd763c67d67b09b742a1c53628acfee3077af3fa59233e86b6b',
    },
    cacheSubstring: 'Xenova/yolos-tiny',
  },
  subpixel: {
    id: 'subpixel',
    title: 'Sub-Pixel CNN ×3',
    featureLabel: 'Superresolución rápida',
    description: 'Amplía la luminancia de la imagen y conserva el color.',
    estimatedMB: 0.24,
    cacheBucket: CAMALEON_AI_CACHE_BUCKET,
    repoId: 'onnxmodelzoo/super-resolution-10',
    revision: '395472c4b6b92f788357237983d83fd913cfe7e3',
    modelPath: 'super-resolution-10.onnx',
    modelUrl: buildPinnedModelFileUrl(
      'onnxmodelzoo/super-resolution-10', '395472c4b6b92f788357237983d83fd913cfe7e3', 'super-resolution-10.onnx'
    ),
    sha256: '85f36ff88cc504a24af5e0602148bc56a8aa09a58eca8c0da2756f3e8186035e',
    fileChecksums: {
      'super-resolution-10.onnx': '85f36ff88cc504a24af5e0602148bc56a8aa09a58eca8c0da2756f3e8186035e',
    },
    cacheSubstring: 'super-resolution-10.onnx',
  },
  swin2sr: {
    id: 'swin2sr',
    title: 'Swin2SR Lightweight ×2',
    featureLabel: 'Superresolución',
    description: 'Duplica el ancho y el alto de una capa de imagen.',
    estimatedMB: 8.08,
    cacheBucket: CAMALEON_AI_CACHE_BUCKET,
    repoId: 'Xenova/swin2SR-lightweight-x2-64',
    revision: '92a21aca5713f20faf9a87590cdfbdce2e34112c',
    modelPath: 'onnx/model.onnx',
    modelUrl: buildPinnedModelFileUrl(
      'Xenova/swin2SR-lightweight-x2-64', '92a21aca5713f20faf9a87590cdfbdce2e34112c', 'onnx/model.onnx'
    ),
    sha256: 'c2abbfe0cc8e685b5e11964970f8ebe3d24072e904fd5545a30ac31ec1e110db',
    fileChecksums: {
      'onnx/model.onnx': 'c2abbfe0cc8e685b5e11964970f8ebe3d24072e904fd5545a30ac31ec1e110db',
    },
    cacheSubstring: 'swin2SR-lightweight-x2-64',
  },
  'lama-inpaint': {
    id: 'lama-inpaint',
    title: 'Relleno Inteligente / Eliminar Objeto (LaMa ONNX)',
    featureLabel: 'Eliminar con IA (LaMa)',
    description:
      'Modelo LaMa cuantizado (INT4/INT8) que elimina objetos seleccionados y reconstruye el fondo localmente sin servidores.',
    estimatedMB: 35.2,
    cacheBucket: CAMALEON_AI_CACHE_BUCKET,
    repoId: 'othytenk/lama-int4-int8',
    revision: 'b52ebb642126086fe3da1524a3b1d7629ae4c6a9',
    modelPath: 'lama_int4_int8_r4.onnx',
    modelUrl: buildPinnedModelFileUrl(
      'othytenk/lama-int4-int8',
      'b52ebb642126086fe3da1524a3b1d7629ae4c6a9',
      'lama_int4_int8_r4.onnx'
    ),
    sha256: '4e3b78a253eb4abf21896811c928ffa91214b916e5d6ced24cecdd7999b4aaa1',
    fileChecksums: {
      'lama_int4_int8_r4.onnx':
        '4e3b78a253eb4abf21896811c928ffa91214b916e5d6ced24cecdd7999b4aaa1',
    },
    cacheSubstring: 'lama_int4_int8_r4.onnx',
  },
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

export interface CacheBucketLike {
  keys(): Promise<readonly { url: string }[]>;
  match(request: string): Promise<Response | undefined>;
  put(request: string, response: Response): Promise<void>;
  delete?(request: string): Promise<boolean>;
}

export interface CacheStorageLike {
  open(name: string): Promise<CacheBucketLike>;
  delete?(name: string): Promise<boolean>;
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

function getDefaultCacheStorage(): CacheStorageLike | null {
  try {
    return typeof globalThis !== 'undefined' && 'caches' in globalThis
      ? ((globalThis as unknown as { caches: CacheStorageLike }).caches ?? null)
      : null;
  } catch {
    return null;
  }
}

export async function computeSha256Hex(data: ArrayBuffer | Uint8Array): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) {
    throw new Error(
      'WebCrypto (crypto.subtle) no está disponible para verificar la integridad SHA-256 del modelo.'
    );
  }
  const view = data instanceof Uint8Array ? data : new Uint8Array(data);
  // WebCrypto accepts the view itself, including its byte offset and length.
  const source = view.buffer instanceof ArrayBuffer
    ? new Uint8Array(view.buffer, view.byteOffset, view.byteLength)
    : new Uint8Array(view);
  const digest = await subtle.digest('SHA-256', source);
  return Array.from(new Uint8Array(digest))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

// Use the actual flattened input in the worker. History indices and layer geometry
// can coincide across undo branches with different masks, filters or pixel edits.
export async function compositeEmbeddingKey(
  tabId: string, width: number, height: number, rgba: Uint8ClampedArray
): Promise<string> {
  const bytes = new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength);
  return `${tabId}:${width}x${height}:${await computeSha256Hex(bytes)}`;
}

export async function verifyModelBytesSha256(
  bytes: Uint8Array,
  expectedSha256: string,
  label: string
): Promise<void> {
  const normalizedExpected = expectedSha256.trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(normalizedExpected)) {
    throw new Error(`Checksum SHA-256 inválido en configuración para "${label}".`);
  }
  const actual = await computeSha256Hex(bytes);
  if (actual !== normalizedExpected) {
    throw new Error(
      `Verificación de integridad fallida para "${label}": el hash SHA-256 no coincide con la versión fijada.`
    );
  }
}

export function findExpectedModelFileChecksum(urlOrPath: string): {
  sha256: string;
  label: string;
} | null {
  const clean = urlOrPath.split('?')[0].split('#')[0];
  for (const descriptor of Object.values(AI_MODEL_REGISTRY)) {
    const marker = `/${descriptor.repoId}/resolve/${descriptor.revision}/`;
    const idx = clean.indexOf(marker);
    if (idx !== -1) {
      const relPath = clean.slice(idx + marker.length);
      const expected = descriptor.fileChecksums[relPath];
      if (expected) {
        return {
          sha256: expected,
          label: `${descriptor.repoId}@${descriptor.revision.slice(0, 7)}/${relPath}`,
        };
      }
    }
  }
  return null;
}

export function createVerifiedTransformersFetch(
  baseFetch: typeof fetch = globalThis.fetch.bind(globalThis)
): (input: string | URL, init?: RequestInit) => Promise<Response> {
  return async (input: string | URL, init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = (init?.method || 'GET').toUpperCase();
    const expected = findExpectedModelFileChecksum(url);
    const reqHeaders = new Headers(init?.headers);
    const isRangeProbe = reqHeaders.has('Range') || method === 'HEAD';

    const response = await baseFetch(input, init);
    if (!expected || isRangeProbe || !response.ok || response.status !== 200) {
      return response;
    }

    const buf = new Uint8Array(await response.arrayBuffer());
    await verifyModelBytesSha256(buf, expected.sha256, expected.label);

    const safeHeaders = new Headers(response.headers);
    safeHeaders.set('content-length', String(buf.byteLength));
    return new Response(buf, {
      status: response.status,
      statusText: response.statusText,
      headers: safeHeaders,
    });
  };
}

export function readDownloadedModelsMap(
  storage: StorageLike | null = getDefaultStorage()
): Partial<Record<AIModelId, number>> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(AI_DOWNLOADED_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function markModelDownloaded(
  modelId: AIModelId,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    const current = readDownloadedModelsMap(storage);
    current[modelId] = Date.now();
    storage.setItem(AI_DOWNLOADED_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore quota errors
  }
}

export function unmarkModelDownloaded(
  modelId: AIModelId,
  storage: StorageLike | null = getDefaultStorage()
): void {
  if (!storage) return;
  try {
    const current = readDownloadedModelsMap(storage);
    delete current[modelId];
    storage.setItem(AI_DOWNLOADED_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
}

/**
 * Checks whether a pinned model revision has already been downloaded AND still exists in Cache Storage.
 * Returns true -> tool runs immediately WITHOUT showing any download notice.
 * Returns false -> app must prompt the user with the download size notice before fetching.
 */
export async function isModelDownloaded(
  modelId: AIModelId,
  storage: StorageLike | null = getDefaultStorage(),
  cacheStorage: CacheStorageLike | null = getDefaultCacheStorage()
): Promise<boolean> {
  const manifest = readDownloadedModelsMap(storage);
  const meta = AI_MODEL_REGISTRY[modelId];

  if (!cacheStorage) {
    return Boolean(manifest[modelId]);
  }

  try {
    const cache = await cacheStorage.open(meta.cacheBucket);
    const keys = await cache.keys();
    const hasBinary = keys.some(
      req => req.url.includes(meta.cacheSubstring) && req.url.includes(meta.revision)
    );
    if (hasBinary) {
      if (!manifest[modelId]) markModelDownloaded(modelId, storage);
      return true;
    }
    if (manifest[modelId]) {
      unmarkModelDownloaded(modelId, storage);
    }
    return false;
  } catch {
    return Boolean(manifest[modelId]);
  }
}

export async function getAllModelsCacheStatus(
  storage: StorageLike | null = getDefaultStorage(),
  cacheStorage: CacheStorageLike | null = getDefaultCacheStorage()
): Promise<Record<AIModelId, boolean>> {
  const [sel, det, lama, swin2sr, subpixel] = await Promise.all([
    isModelDownloaded('object-selection', storage, cacheStorage),
    isModelDownloaded('object-detection', storage, cacheStorage),
    isModelDownloaded('lama-inpaint', storage, cacheStorage),
    isModelDownloaded('swin2sr', storage, cacheStorage),
    isModelDownloaded('subpixel', storage, cacheStorage),
  ]);
  return {
    'object-selection': sel,
    'object-detection': det,
    'lama-inpaint': lama,
    swin2sr,
    subpixel,
  };
}

export async function clearAllAICaches(
  storage: StorageLike | null = getDefaultStorage(),
  cacheStorage: CacheStorageLike | null = getDefaultCacheStorage()
): Promise<void> {
  if (storage) {
    storage.removeItem?.(AI_DOWNLOADED_STORAGE_KEY);
    storage.setItem(AI_DOWNLOADED_STORAGE_KEY, '{}');
  }
  if (cacheStorage?.delete) {
    try {
      await cacheStorage.delete(CAMALEON_AI_CACHE_BUCKET);
      await cacheStorage.delete(TRANSFORMERS_CACHE_BUCKET);
    } catch {
      // ignore
    }
  }
}

export interface FetchAndVerifyModelDeps {
  fetchFn?: typeof fetch;
  storage?: StorageLike | null;
  cacheStorage?: CacheStorageLike | null;
}

/**
 * Fetches a binary ONNX model with real streaming progress, verifies its SHA-256 digest,
 * and caches it permanently in Browser Cache Storage.
 */
export async function fetchAndCacheOnnxModel(
  modelId: AIModelId,
  onProgress?: (progress: DownloadProgressInfo) => void,
  signal?: AbortSignal,
  deps: FetchAndVerifyModelDeps = {}
): Promise<Uint8Array> {
  const meta = AI_MODEL_REGISTRY[modelId];
  const cacheStorage = deps.cacheStorage !== undefined ? deps.cacheStorage : getDefaultCacheStorage();
  const storage = deps.storage !== undefined ? deps.storage : getDefaultStorage();
  const fetchImpl = deps.fetchFn ?? globalThis.fetch.bind(globalThis);

  if (cacheStorage) {
    try {
      const cache = await cacheStorage.open(meta.cacheBucket);
      const cached = await cache.match(meta.modelUrl);
      if (cached) {
        const buf = new Uint8Array(await cached.arrayBuffer());
        try {
          await verifyModelBytesSha256(buf, meta.sha256, meta.title);
          markModelDownloaded(modelId, storage);
          onProgress?.({
            loadedBytes: buf.byteLength,
            totalBytes: buf.byteLength,
            percent: 100,
            statusText: 'Cargado y verificado desde caché local...',
          });
          return buf;
        } catch {
          // Evict corrupted/tampered cached entry and re-fetch from pinned origin
          await cache.delete?.(meta.modelUrl);
          unmarkModelDownloaded(modelId, storage);
        }
      }
    } catch {
      // fallback to network fetch
    }
  }

  const response = await fetchImpl(meta.modelUrl, { signal });
  if (!response.ok) {
    throw new Error(`Error descargando modelo (${response.status}): ${meta.title}`);
  }

  const headerTotal = Number(response.headers.get('content-length') || '0');
  const fallbackTotal = Math.round(meta.estimatedMB * 1024 * 1024);
  const totalBytes = headerTotal > 0 ? headerTotal : fallbackTotal;

  let bytes: Uint8Array;
  if (response.body) {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        loaded += value.byteLength;
        const denom = Math.max(loaded, totalBytes);
        onProgress?.({
          loadedBytes: loaded,
          totalBytes: denom,
          percent: Math.min(98, Math.round((loaded / denom) * 100)),
          statusText: `Descargando ${meta.featureLabel}...`,
        });
      }
    }

    bytes = new Uint8Array(loaded);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    const ab = await response.arrayBuffer();
    bytes = new Uint8Array(ab);
  }

  onProgress?.({
    loadedBytes: bytes.byteLength,
    totalBytes: bytes.byteLength,
    percent: 99,
    statusText: 'Verificando integridad SHA-256...',
  });

  await verifyModelBytesSha256(bytes, meta.sha256, meta.title);

  if (cacheStorage) {
    try {
      const cache = await cacheStorage.open(meta.cacheBucket);
      const copy = new Uint8Array(bytes.byteLength);
      copy.set(bytes);
      await cache.put(
        meta.modelUrl,
        new Response(copy.buffer, {
          status: 200,
          headers: {
            'Content-Type': 'application/octet-stream',
            'Content-Length': String(bytes.byteLength),
          },
        })
      );
    } catch {
      // ignore cache write failure (e.g. private browsing)
    }
  }

  markModelDownloaded(modelId, storage);
  onProgress?.({
    loadedBytes: bytes.byteLength,
    totalBytes: bytes.byteLength,
    percent: 100,
    statusText: 'Inicializando modelo local...',
  });
  return bytes;
}

