/**
 * Browser-Local AI Inference Runtime Bridge for Camaleon:
 * Dispatches heavy ONNX / Transformers.js inference to a dedicated Web Worker (`aiWorker.ts`)
 * so UI interaction, progress spinners, and animations remain 100% responsive.
 */
import {
  DetectedObjectBox,
  blendInpaintedCropIntoRgba,
  computeLaMaContextCrop,
  dilateMaskAlpha,
  maskToLaMaMaskTensor,
  rgbaToLaMaImageTensor,
} from './aiGeometry';
import {
  AIModelId,
  DownloadProgressInfo,
  fetchAndCacheOnnxModel,
  markModelDownloaded,
} from './aiModelManager';
import { TiledSurface } from '../engine/TiledSurface';
import { evaluateSelectionBounds, getSelectionAlphaAt } from '../engine/selectionEngine';
import { blurGrayscaleBuffer } from '../utils/maskEngine';

export interface SamPromptSpec {
  points?: Array<{ x: number; y: number; label: 1 | 0 }>;
  box?: { x: number; y: number; width: number; height: number };
}

export interface LaMaInpaintResult {
  cropRect: { x: number; y: number; width: number; height: number };
  patchedRgba: Uint8ClampedArray;
  featherAlpha: Uint8ClampedArray;
}

interface PendingJob {
  resolve: (value: any) => void;
  reject: (reason?: any) => void;
  onProgress?: (info: DownloadProgressInfo) => void;
}

let workerInstance: Worker | null = null;
let nextJobId = 1;
const pendingJobs = new Map<number, PendingJob>();

function getAiWorker(): Worker {
  if (workerInstance) return workerInstance;
  workerInstance = new Worker(new URL('./aiWorker.ts', import.meta.url), {
    type: 'module',
  });
  workerInstance.onmessage = (evt: MessageEvent) => {
    const msg = evt.data as {
      id: number;
      type: 'progress' | 'downloaded' | 'result' | 'error';
      info?: DownloadProgressInfo;
      modelId?: any;
      result?: any;
      error?: string;
    };
    const job = pendingJobs.get(msg.id);
    if (msg.type === 'progress' && msg.info) {
      job?.onProgress?.(msg.info);
      return;
    }
    if (msg.type === 'downloaded' && msg.modelId) {
      markModelDownloaded(msg.modelId);
      return;
    }
    if (!job) return;
    pendingJobs.delete(msg.id);
    if (msg.type === 'error') {
      job.reject(new Error(msg.error || 'Error en inferencia de IA local'));
    } else {
      job.resolve(msg.result);
    }
  };
  workerInstance.onerror = (err: ErrorEvent) => {
    const error = new Error(err.message || 'Error en Web Worker de IA');
    for (const [id, job] of pendingJobs.entries()) {
      pendingJobs.delete(id);
      job.reject(error);
    }
    workerInstance?.terminate();
    workerInstance = null;
  };
  return workerInstance;
}

function callWorker<T>(
  type: string,
  payload: any,
  onProgress?: (info: DownloadProgressInfo) => void,
  transfer?: Transferable[]
): Promise<T> {
  const worker = getAiWorker();
  const id = nextJobId++;
  return new Promise<T>((resolve, reject) => {
    pendingJobs.set(id, { resolve, reject, onProgress });
    if (transfer && transfer.length > 0) {
      worker.postMessage({ id, type, payload }, transfer);
    } else {
      worker.postMessage({ id, type, payload });
    }
  });
}

function extractCanvasRgba(sourceCanvas: HTMLCanvasElement): {
  rgba: Uint8ClampedArray;
  width: number;
  height: number;
} {
  const ctx = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    return {
      rgba: new Uint8ClampedArray(sourceCanvas.width * sourceCanvas.height * 4),
      width: sourceCanvas.width,
      height: sourceCanvas.height,
    };
  }
  const imgData = ctx.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height);
  return {
    rgba: new Uint8ClampedArray(imgData.data),
    width: sourceCanvas.width,
    height: sourceCanvas.height,
  };
}

// ---------------------------------------------------------------------------
// 1. YOLOS Object Detection
// ---------------------------------------------------------------------------
export async function preloadObjectDetectionModel(
  onProgress?: (info: DownloadProgressInfo) => void
): Promise<boolean> {
  return callWorker<boolean>('preloadDetection', {}, onProgress);
}

export async function detectObjectsOnCanvas(
  sourceCanvas: HTMLCanvasElement,
  onProgress?: (info: DownloadProgressInfo) => void
): Promise<DetectedObjectBox[]> {
  const { rgba, width, height } = extractCanvasRgba(sourceCanvas);
  return callWorker<DetectedObjectBox[]>(
    'detect',
    { rgba, width, height },
    onProgress,
    [rgba.buffer]
  );
}

// ---------------------------------------------------------------------------
// 2. SlimSAM Interactive Object Selection
// ---------------------------------------------------------------------------
export async function preloadObjectSelectionModel(
  onProgress?: (info: DownloadProgressInfo) => void
): Promise<boolean> {
  return callWorker<boolean>('preloadSelection', {}, onProgress);
}

export async function segmentObjectOnCanvas(
  sourceCanvas: HTMLCanvasElement,
  fingerprint: string,
  prompt: SamPromptSpec,
  onProgress?: (info: DownloadProgressInfo) => void,
  options?: { feather?: number; antialias?: boolean }
): Promise<{ alphaMask: Uint8ClampedArray; width: number; height: number; score: number }> {
  const { rgba, width, height } = extractCanvasRgba(sourceCanvas);
  const rawRes = await callWorker<{
    alphaMask: Uint8ClampedArray;
    width: number;
    height: number;
    score: number;
  }>(
    'segment',
    { rgba, width, height, fingerprint, prompt },
    onProgress,
    [rgba.buffer]
  );

  const feather = Math.max(0, options?.feather ?? 0);
  const antialias = options?.antialias ?? true;
  const blurRadius = feather > 0 ? feather : antialias ? 0.75 : 0;
  const finalMask =
    blurRadius > 0
      ? blurGrayscaleBuffer(rawRes.alphaMask, rawRes.width, rawRes.height, blurRadius, 0)
      : rawRes.alphaMask;

  return {
    alphaMask: finalMask,
    width: rawRes.width,
    height: rawRes.height,
    score: rawRes.score,
  };
}

// ---------------------------------------------------------------------------
// 3. LaMa Quantized ONNX Inpainting
// ---------------------------------------------------------------------------
export async function preloadLaMaModel(
  onProgress?: (info: DownloadProgressInfo) => void
): Promise<boolean> {
  return callWorker<boolean>('preloadLaMa', {}, onProgress);
}

/**
 * Runs quantized LaMa ONNX inpainting over the selected region of `compositeCanvas`.
 * Prepares 512x512 tensors on main canvas, runs ONNX inference in the Web Worker,
 * and feather-blends back strictly into the selected pixels.
 */
export async function runLaMaInpaintOnCanvas(
  compositeCanvas: HTMLCanvasElement,
  selSurface: TiledSurface,
  docW: number,
  docH: number,
  onProgress?: (info: DownloadProgressInfo) => void
): Promise<LaMaInpaintResult | null> {
  const { hasSelection, bounds } = evaluateSelectionBounds(selSurface);
  if (!hasSelection || !bounds) return null;

  const cropRect = computeLaMaContextCrop(bounds, docW, docH, 1.9, 256);
  const cw = cropRect.width;
  const ch = cropRect.height;

  // 1. Extract crop RGB from compositeCanvas
  const cropCanvas = document.createElement('canvas');
  cropCanvas.width = cw;
  cropCanvas.height = ch;
  const cropCtx = cropCanvas.getContext('2d', { willReadFrequently: true });
  if (!cropCtx) return null;

  cropCtx.fillStyle = '#ffffff';
  cropCtx.fillRect(0, 0, cw, ch);
  cropCtx.drawImage(compositeCanvas, cropRect.x, cropRect.y, cw, ch, 0, 0, cw, ch);
  const origCropRgba = new Uint8ClampedArray(cropCtx.getImageData(0, 0, cw, ch).data);

  // 2. Extract selection alpha inside cropRect & dilate slightly to avoid halo fringes
  const cropAlpha = new Uint8ClampedArray(cw * ch);
  for (let py = 0; py < ch; py++) {
    const dy = cropRect.y + py;
    for (let px = 0; px < cw; px++) {
      cropAlpha[py * cw + px] = getSelectionAlphaAt(selSurface, cropRect.x + px, dy);
    }
  }
  const dilatedMask = dilateMaskAlpha(cropAlpha, cw, ch, 4);
  const featherAlpha = blurGrayscaleBuffer(dilatedMask, cw, ch, 2.0, 0);

  // 3. Resize crop RGB and dilated mask to LaMa's fixed 512x512 input
  const MODEL_RES = 512;
  const img512Canvas = document.createElement('canvas');
  img512Canvas.width = MODEL_RES;
  img512Canvas.height = MODEL_RES;
  const img512Ctx = img512Canvas.getContext('2d', { willReadFrequently: true })!;
  img512Ctx.drawImage(cropCanvas, 0, 0, cw, ch, 0, 0, MODEL_RES, MODEL_RES);
  const rgba512 = img512Ctx.getImageData(0, 0, MODEL_RES, MODEL_RES).data;

  const maskSrcCanvas = document.createElement('canvas');
  maskSrcCanvas.width = cw;
  maskSrcCanvas.height = ch;
  const maskSrcCtx = maskSrcCanvas.getContext('2d', { willReadFrequently: true })!;
  const maskImgData = maskSrcCtx.createImageData(cw, ch);
  for (let i = 0; i < cw * ch; i++) {
    const v = dilatedMask[i];
    const p = i * 4;
    maskImgData.data[p] = v;
    maskImgData.data[p + 1] = v;
    maskImgData.data[p + 2] = v;
    maskImgData.data[p + 3] = 255;
  }
  maskSrcCtx.putImageData(maskImgData, 0, 0);

  const mask512Canvas = document.createElement('canvas');
  mask512Canvas.width = MODEL_RES;
  mask512Canvas.height = MODEL_RES;
  const mask512Ctx = mask512Canvas.getContext('2d', { willReadFrequently: true })!;
  mask512Ctx.imageSmoothingEnabled = false;
  mask512Ctx.drawImage(maskSrcCanvas, 0, 0, cw, ch, 0, 0, MODEL_RES, MODEL_RES);
  const mask512Rgba = mask512Ctx.getImageData(0, 0, MODEL_RES, MODEL_RES).data;
  const mask512Alpha = new Uint8ClampedArray(MODEL_RES * MODEL_RES);
  for (let i = 0; i < mask512Alpha.length; i++) {
    mask512Alpha[i] = mask512Rgba[i * 4];
  }

  // 4. Build NCHW tensors and run LaMa off main thread in aiWorker
  const imgTensorData = rgbaToLaMaImageTensor(rgba512, MODEL_RES, MODEL_RES);
  const maskTensorData = maskToLaMaMaskTensor(mask512Alpha, MODEL_RES, MODEL_RES, 64);

  const out512Rgba = await callWorker<Uint8ClampedArray>(
    'lamaRun',
    { imgTensorData, maskTensorData },
    onProgress,
    [imgTensorData.buffer, maskTensorData.buffer]
  );

  // 5. Resample 512x512 output back to crop dimensions and feather-blend strictly inside mask
  const out512Canvas = document.createElement('canvas');
  out512Canvas.width = MODEL_RES;
  out512Canvas.height = MODEL_RES;
  const out512Ctx = out512Canvas.getContext('2d')!;
  out512Ctx.putImageData(
    new ImageData(new Uint8ClampedArray(out512Rgba), MODEL_RES, MODEL_RES),
    0,
    0
  );

  const resampledOutCanvas = document.createElement('canvas');
  resampledOutCanvas.width = cw;
  resampledOutCanvas.height = ch;
  const resampledOutCtx = resampledOutCanvas.getContext('2d', { willReadFrequently: true })!;
  resampledOutCtx.imageSmoothingEnabled = true;
  resampledOutCtx.imageSmoothingQuality = 'high';
  resampledOutCtx.drawImage(out512Canvas, 0, 0, MODEL_RES, MODEL_RES, 0, 0, cw, ch);
  const inpaintedCropRgba = new Uint8ClampedArray(
    resampledOutCtx.getImageData(0, 0, cw, ch).data
  );

  const patchedRgba = blendInpaintedCropIntoRgba(
    origCropRgba,
    inpaintedCropRgba,
    featherAlpha,
    cw,
    ch
  );

  return {
    cropRect,
    patchedRgba,
    featherAlpha,
  };
}

/**
 * Downloads, verifies SHA-256, and persists a local AI model to Browser Cache Storage
 * directly from the Settings panel without requiring an active canvas operation.
 */
export async function downloadAiModelToCache(
  modelId: AIModelId,
  onProgress?: (info: DownloadProgressInfo) => void
): Promise<void> {
  if (modelId === 'object-selection') {
    await preloadObjectSelectionModel(onProgress);
    return;
  }
  if (modelId === 'object-detection') {
    await preloadObjectDetectionModel(onProgress);
    return;
  }
  await fetchAndCacheOnnxModel('lama-inpaint', onProgress);
}
