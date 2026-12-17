/**
 * Dedicated Web Worker for Local Browser AI Inference:
 * - YOLOS-tiny (Object Detection)
 * - SlimSAM-77-uniform (Interactive Click/Box Segmentation with cached embeddings)
 * - LaMa Quantized INT4/INT8 ONNX (512x512 Fourier Inpainting)
 *
 * Runs 100% off the main UI thread so canvas interaction, animations, and modals stay smooth.
 */
import * as ort from 'onnxruntime-web/webgpu';
import ortAsyncifyMjsUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import ortAsyncifyWasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import {
  AutoImageProcessor,
  AutoModelForObjectDetection,
  AutoProcessor,
  env as transformersEnv,
  RawImage,
  SamModel,
} from '@huggingface/transformers';
import {
  DetectedObjectBox,
  RawDetectionOutput,
  SamPromptPoint,
  buildSamPromptsFromBox,
  lamaOutputToRgba,
  normalizeDetectedObjects,
  refineSamMaskForPrompt,
  selectBestSamCandidateMask,
} from './aiGeometry';
import {
  AI_MODEL_REGISTRY,
  compositeEmbeddingKey,
  AIModelId,
  DownloadProgressInfo,
  createVerifiedTransformersFetch,
  fetchAndCacheOnnxModel,
  resolveAiModelHost,
} from './aiModelManager';

function resolveLocalAssetUrl(assetUrl: string): string {
  try {
    if (typeof self !== 'undefined' && self.location?.href) {
      return new URL(assetUrl, self.location.href).href;
    }
  } catch {
    // fallback to asset path as provided by Vite
  }
  return assetUrl;
}

function getLocalOrtWasmPaths(): { mjs: string; wasm: string } {
  return {
    mjs: resolveLocalAssetUrl(ortAsyncifyMjsUrl),
    wasm: resolveLocalAssetUrl(ortAsyncifyWasmUrl),
  };
}

let runtimeConfigured = false;
let webGpuSupportPromise: Promise<boolean> | null = null;

interface TransformersBackendsWithOnnx {
  onnx?: {
    wasm?: {
      wasmPaths?: Record<string, string>;
      numThreads?: number;
    };
  };
}

interface ResizableImageProcessor {
  size?: {
    shortest_edge?: number;
    longest_edge?: number;
  };
}

type SamCallableModel = SamModel &
  ((input: {
    input_points: unknown;
    input_labels: unknown;
    image_embeddings: unknown;
    image_positional_embeddings: unknown;
  }) => Promise<{ pred_masks: unknown }>);

function configureRuntimeEnv(): void {
  if (runtimeConfigured) return;
  runtimeConfigured = true;

  const isIsolated = typeof self !== 'undefined' && Boolean(self.crossOriginIsolated);
  const safeThreads = isIsolated
    ? Math.min(4, Math.max(1, typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2))
    : 1;
  const localWasmPaths = getLocalOrtWasmPaths();

  try {
    ort.env.wasm.wasmPaths = { ...localWasmPaths };
    ort.env.wasm.numThreads = safeThreads;
  } catch {
    // ignore
  }

  try {
    transformersEnv.allowLocalModels = false;
    transformersEnv.useBrowserCache = true;
    transformersEnv.useWasmCache = true;
    transformersEnv.remoteHost = `${resolveAiModelHost()}/`;
    transformersEnv.fetch = createVerifiedTransformersFetch();
    const onnxBackend = (
      transformersEnv.backends as TransformersBackendsWithOnnx | undefined
    )?.onnx;
    if (onnxBackend?.wasm) {
      onnxBackend.wasm.wasmPaths = { ...localWasmPaths };
      onnxBackend.wasm.numThreads = safeThreads;
    }
  } catch {
    // ignore
  }
}

async function isWebGpuAvailable(): Promise<boolean> {
  if (webGpuSupportPromise) return webGpuSupportPromise;
  webGpuSupportPromise = (async () => {
    try {
      const nav = typeof navigator !== 'undefined' ? navigator : null;
      if (!nav?.gpu?.requestAdapter) return false;
      const adapter = await nav.gpu.requestAdapter();
      return Boolean(adapter);
    } catch {
      return false;
    }
  })();
  return webGpuSupportPromise;
}

function makeProgressAdapter(
  fallbackTotalMB: number,
  label: string,
  emit: (info: DownloadProgressInfo) => void
) {
  const fileTotals = new Map<string, { loaded: number; total: number }>();
  const fallbackBytes = Math.round(fallbackTotalMB * 1024 * 1024);

  return (evt: any) => {
    if (!evt) return;
    if (evt.status === 'progress' || evt.status === 'download') {
      const key = String(evt.file || 'model');
      const loaded = typeof evt.loaded === 'number' ? evt.loaded : 0;
      const total = typeof evt.total === 'number' && evt.total > 0 ? evt.total : fallbackBytes;
      fileTotals.set(key, { loaded, total });

      let sumLoaded = 0;
      let sumTotal = 0;
      for (const item of fileTotals.values()) {
        sumLoaded += item.loaded;
        sumTotal += item.total;
      }
      const denom = Math.max(sumLoaded, sumTotal, fallbackBytes);
      emit({
        loadedBytes: sumLoaded,
        totalBytes: denom,
        percent: Math.min(99, Math.round((sumLoaded / denom) * 100)),
        statusText: `Descargando ${label}...`,
      });
    } else if (evt.status === 'ready') {
      emit({
        loadedBytes: fallbackBytes,
        totalBytes: fallbackBytes,
        percent: 100,
        statusText: 'Modelo listo',
      });
    }
  };
}

// ---------------------------------------------------------------------------
// 1. YOLOS Object Detection Session
// ---------------------------------------------------------------------------
interface DetectorBundle {
  model: any;
  imageProcessor: any;
}
let detectorBundlePromise: Promise<DetectorBundle> | null = null;

async function ensureDetector(emit: (info: DownloadProgressInfo) => void): Promise<DetectorBundle> {
  configureRuntimeEnv();
  if (detectorBundlePromise) return detectorBundlePromise;

  const meta = AI_MODEL_REGISTRY['object-detection'];
  detectorBundlePromise = (async () => {
    const useGpu = await isWebGpuAvailable();
    const progress_callback = makeProgressAdapter(meta.estimatedMB, meta.featureLabel, emit);

    const loadWithDevice = async (device: 'webgpu' | 'wasm'): Promise<DetectorBundle> => {
      const [model, imageProcessor] = await Promise.all([
        AutoModelForObjectDetection.from_pretrained(meta.repoId, {
          revision: meta.revision,
          dtype: 'q8',
          device,
          progress_callback,
        }),
        AutoImageProcessor.from_pretrained(meta.repoId, {
          revision: meta.revision,
          progress_callback,
        }),
      ]);
      // Use balanced resolution (384x512) for fast CPU/WASM and WebGPU inference
      const ip = imageProcessor as unknown as ResizableImageProcessor;
      if (ip?.size && typeof ip.size === 'object') {
        ip.size = { shortest_edge: 384, longest_edge: 512 };
      }
      return { model, imageProcessor };
    };

    try {
      return await loadWithDevice(useGpu ? 'webgpu' : 'wasm');
    } catch (err) {
      if (useGpu) {
        return await loadWithDevice('wasm');
      }
      detectorBundlePromise = null;
      throw err;
    }
  })();

  return detectorBundlePromise;
}

async function runDetect(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  emit: (info: DownloadProgressInfo) => void
): Promise<DetectedObjectBox[]> {
  const { model, imageProcessor } = await ensureDetector(emit);

  emit({
    loadedBytes: 1,
    totalBytes: 1,
    percent: 100,
    statusText: 'Detectando objetos en el lienzo...',
  });

  const rawImage = new RawImage(rgba, width, height, 4);
  const { pixel_values, pixel_mask } = await imageProcessor(rawImage);
  const output = await model(pixel_mask ? { pixel_values, pixel_mask } : { pixel_values });
  const postFn =
    imageProcessor.post_process_object_detection?.bind(imageProcessor) ||
    imageProcessor.image_processor?.post_process_object_detection?.bind(imageProcessor.image_processor);
  const processed = postFn ? postFn(output, 0.42, [[rawImage.height, rawImage.width]]) : [];
  const id2label = model.config?.id2label || {};
  const batch = processed[0];
  const rawOutputs: RawDetectionOutput[] = batch
    ? batch.boxes.map((b: number[], i: number) => ({
        score: batch.scores[i],
        label: String(id2label[batch.classes[i]] ?? batch.classes[i] ?? 'object'),
        box: { xmin: b[0], ymin: b[1], xmax: b[2], ymax: b[3] },
      }))
    : [];

  return normalizeDetectedObjects(rawOutputs, width, height, 0.42);
}

// ---------------------------------------------------------------------------
// 2. SlimSAM Interactive Object Selection Session
// ---------------------------------------------------------------------------
interface SamBundle {
  model: SamModel;
  processor: any;
}
let samBundlePromise: Promise<SamBundle> | null = null;
let cachedEmbedding: {
  fingerprint: string;
  image_embeddings: any;
  image_positional_embeddings: any;
} | null = null;

async function ensureSam(emit: (info: DownloadProgressInfo) => void): Promise<SamBundle> {
  configureRuntimeEnv();
  if (samBundlePromise) return samBundlePromise;

  const meta = AI_MODEL_REGISTRY['object-selection'];
  samBundlePromise = (async () => {
    const useGpu = await isWebGpuAvailable();
    const progress_callback = makeProgressAdapter(meta.estimatedMB, meta.featureLabel, emit);

    const loadWithDevice = async (device: 'webgpu' | 'wasm'): Promise<SamBundle> => {
      const [model, processor] = await Promise.all([
        SamModel.from_pretrained(meta.repoId, {
          revision: meta.revision,
          dtype: 'q8',
          device,
          progress_callback,
        }),
        AutoProcessor.from_pretrained(meta.repoId, {
          revision: meta.revision,
          progress_callback,
        }),
      ]);
      return { model: model as unknown as SamModel, processor };
    };

    try {
      return await loadWithDevice(useGpu ? 'webgpu' : 'wasm');
    } catch (err) {
      if (useGpu) {
        return await loadWithDevice('wasm');
      }
      samBundlePromise = null;
      throw err;
    }
  })();

  return samBundlePromise;
}

async function runSam(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  tabId: string,
  prompt: {
    points?: Array<{ x: number; y: number; label: 1 | 0 }>;
    box?: { x: number; y: number; width: number; height: number };
  },
  emit: (info: DownloadProgressInfo) => void
): Promise<{ alphaMask: Uint8ClampedArray; width: number; height: number; score: number }> {
  const { model, processor } = await ensureSam(emit);
  const fingerprint = await compositeEmbeddingKey(tabId, width, height, rgba);
  const rawImage = new RawImage(rgba, width, height, 4);

  // Derive valid `input_points` + `input_labels` cleanly:
  // Xenova/slimsam-77-uniform ONNX decoder expects `input_points` + `input_labels` (no `input_boxes`),
  // and @huggingface/transformers v4 SamModel.forward crashes if `input_points` is omitted.
  const effectivePoints: SamPromptPoint[] = [];
  if (prompt.box) {
    const analysis = buildSamPromptsFromBox(rgba, width, height, prompt.box);
    effectivePoints.push(...analysis.points);
  }
  if (prompt.points && prompt.points.length > 0) {
    for (const p of prompt.points) {
      effectivePoints.push({
        x: Math.max(0, Math.min(width - 1, Math.round(p.x))),
        y: Math.max(0, Math.min(height - 1, Math.round(p.y))),
        label: p.label,
      });
    }
  }
  if (effectivePoints.length === 0) {
    effectivePoints.push({
      x: Math.round(width * 0.5),
      y: Math.round(height * 0.5),
      label: 1,
    });
  }

  const procOpts: Record<string, any> = {
    input_points: [effectivePoints.map(p => [p.x, p.y])],
    input_labels: [effectivePoints.map(p => p.label)],
  };

  emit({
    loadedBytes: 1,
    totalBytes: 1,
    percent: 100,
    statusText: prompt.box
      ? 'Identificando y enmarcando objeto en la zona (IA)...'
      : 'Segmentando figura seleccionada (IA)...',
  });

  const inputs = await processor(rawImage, procOpts);

  let image_embeddings: any;
  let image_positional_embeddings: any;

  if (cachedEmbedding && cachedEmbedding.fingerprint === fingerprint) {
    image_embeddings = cachedEmbedding.image_embeddings;
    image_positional_embeddings = cachedEmbedding.image_positional_embeddings;
  } else {
    const emb = await model.get_image_embeddings({ pixel_values: inputs.pixel_values });
    cachedEmbedding = {
      fingerprint,
      image_embeddings: emb.image_embeddings,
      image_positional_embeddings: emb.image_positional_embeddings,
    };
    image_embeddings = emb.image_embeddings;
    image_positional_embeddings = emb.image_positional_embeddings;
  }

  const outputs = await (model as unknown as SamCallableModel)({
    input_points: inputs.input_points,
    input_labels: inputs.input_labels,
    image_embeddings,
    image_positional_embeddings,
  });

  const postMasks = await processor.post_process_masks(
    outputs.pred_masks,
    inputs.original_sizes,
    inputs.reshaped_input_sizes,
    { binarize: true, mask_threshold: 0 }
  );

  const maskTensor = postMasks[0];
  const dims = maskTensor.dims;
  const numMasks = dims[1] || 1;
  const h = dims[dims.length - 2] || height;
  const w = dims[dims.length - 1] || width;
  const planeLen = w * h;
  const rawMaskData = maskTensor.data;

  const iouData = outputs.iou_scores?.data as Float32Array | undefined;
  const { bestIdx, bestScore } = selectBestSamCandidateMask(
    iouData,
    rawMaskData,
    numMasks,
    w,
    h,
    { points: effectivePoints, box: prompt.box }
  );

  const safeIdx = Math.min(bestIdx, numMasks - 1);
  const offset = safeIdx * planeLen;
  const rawAlpha = new Uint8ClampedArray(planeLen);
  for (let i = 0; i < planeLen; i++) {
    rawAlpha[i] = rawMaskData[offset + i] ? 255 : 0;
  }

  const refinedMask = refineSamMaskForPrompt(rawAlpha, w, h, rgba, {
    points: effectivePoints,
    box: prompt.box,
  });

  return { alphaMask: refinedMask, width: w, height: h, score: bestScore };
}

// ---------------------------------------------------------------------------
// 3. LaMa Quantized ONNX Inpainting Session
// ---------------------------------------------------------------------------
let lamaSessionPromise: Promise<ort.InferenceSession> | null = null;

async function ensureLaMa(emit: (info: DownloadProgressInfo) => void): Promise<ort.InferenceSession> {
  configureRuntimeEnv();
  if (lamaSessionPromise) return lamaSessionPromise;

  lamaSessionPromise = (async () => {
    const modelBytes = await fetchAndCacheOnnxModel('lama-inpaint', emit);
    const useGpu = await isWebGpuAvailable();

    emit({
      loadedBytes: modelBytes.byteLength,
      totalBytes: modelBytes.byteLength,
      percent: 100,
      statusText: useGpu
        ? 'Compilando shaders WebGPU para LaMa...'
        : 'Inicializando motor LaMa (WASM)...',
    });

    const baseOpts: any = {
      graphOptimizationLevel: 'all',
      extra: {
        session: {
          disable_quant_qdq: '1',
        },
      },
    };

    try {
      return await ort.InferenceSession.create(modelBytes, {
        ...baseOpts,
        executionProviders: useGpu ? ['webgpu', 'wasm'] : ['wasm'],
      });
    } catch (err) {
      if (useGpu) {
        return await ort.InferenceSession.create(modelBytes, {
          ...baseOpts,
          executionProviders: ['wasm'],
        });
      }
      lamaSessionPromise = null;
      throw err;
    }
  })();

  return lamaSessionPromise;
}

async function runLaMa512(
  imgTensorData: Float32Array,
  maskTensorData: Float32Array,
  emit: (info: DownloadProgressInfo) => void
): Promise<Uint8ClampedArray> {
  const session = await ensureLaMa(emit);

  emit({
    loadedBytes: 1,
    totalBytes: 1,
    percent: 100,
    statusText: 'Eliminando objeto y reconstruyendo fondo (LaMa)...',
  });

  const MODEL_RES = 512;
  const imgTensor = new ort.Tensor('float32', imgTensorData, [1, 3, MODEL_RES, MODEL_RES]);
  const maskTensor = new ort.Tensor('float32', maskTensorData, [1, 1, MODEL_RES, MODEL_RES]);

  const inputNames = session.inputNames;
  const imageKey = inputNames.find(n => n.toLowerCase().includes('image')) || inputNames[0] || 'image';
  const maskKey = inputNames.find(n => n.toLowerCase().includes('mask')) || inputNames[1] || 'mask';

  const outputs = await session.run({
    [imageKey]: imgTensor,
    [maskKey]: maskTensor,
  });

  const outKey = session.outputNames[0];
  const outTensor = outputs[outKey];
  return lamaOutputToRgba(outTensor.data as Float32Array, MODEL_RES, MODEL_RES);
}

// ---------------------------------------------------------------------------
// Worker Message Router
// ---------------------------------------------------------------------------
self.onmessage = async (evt: MessageEvent) => {
  const { id, type, payload } = evt.data as { id: number; type: string; payload: any };
  const emit = (info: DownloadProgressInfo) => {
    (self as unknown as Worker).postMessage({ id, type: 'progress', info });
  };
  const notifyDownloaded = (modelId: AIModelId) => {
    (self as unknown as Worker).postMessage({ id, type: 'downloaded', modelId });
  };

  try {
    if (type === 'preloadDetection') {
      await ensureDetector(emit);
      notifyDownloaded('object-detection');
      (self as unknown as Worker).postMessage({ id, type: 'result', result: true });
    } else if (type === 'detect') {
      const boxes = await runDetect(payload.rgba, payload.width, payload.height, emit);
      notifyDownloaded('object-detection');
      (self as unknown as Worker).postMessage({ id, type: 'result', result: boxes });
    } else if (type === 'preloadSelection') {
      await ensureSam(emit);
      notifyDownloaded('object-selection');
      (self as unknown as Worker).postMessage({ id, type: 'result', result: true });
    } else if (type === 'segment') {
      const res = await runSam(
        payload.rgba,
        payload.width,
        payload.height,
        payload.tabId,
        payload.prompt,
        emit
      );
      notifyDownloaded('object-selection');
      (self as unknown as Worker).postMessage(
        { id, type: 'result', result: res },
        [res.alphaMask.buffer]
      );
    } else if (type === 'preloadLaMa') {
      await ensureLaMa(emit);
      notifyDownloaded('lama-inpaint');
      (self as unknown as Worker).postMessage({ id, type: 'result', result: true });
    } else if (type === 'lamaRun') {
      const out512Rgba = await runLaMa512(
        payload.imgTensorData,
        payload.maskTensorData,
        emit
      );
      notifyDownloaded('lama-inpaint');
      (self as unknown as Worker).postMessage(
        { id, type: 'result', result: out512Rgba },
        [out512Rgba.buffer]
      );
    }
  } catch (err: any) {
    (self as unknown as Worker).postMessage({
      id,
      type: 'error',
      error: err?.message || String(err),
    });
  }
};
