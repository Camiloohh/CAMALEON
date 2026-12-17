import * as ort from 'onnxruntime-web/webgpu';
import mjs from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url';
import { upscaleTiles, type UpscaleInput } from './superResolution';

self.onmessage = async ({ data }: MessageEvent<UpscaleInput & { model: Uint8Array }>) => {
  try {
    ort.env.wasm.wasmPaths = {
      mjs: new URL(mjs, self.location.href).href, wasm: new URL(wasm, self.location.href).href,
    };
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
    const cpu = () => ort.InferenceSession.create(data.model, { executionProviders: ['wasm'], graphOptimizationLevel: 'disabled' });
    let gpu = data.scale === 2 && 'gpu' in navigator;
    let session = gpu
      ? await ort.InferenceSession.create(data.model.slice(), { executionProviders: ['webgpu', 'wasm'], graphOptimizationLevel: 'disabled' })
          .catch(() => { gpu = false; return cpu(); })
      : await cpu();
    self.postMessage({ percent: 0 });
    const pixels = await upscaleTiles(data, async (rgb, size) => {
      const channels = data.scale === 2 ? 3 : 1;
      const run = () => session.run({
        [session.inputNames[0]]: new ort.Tensor('float32', rgb, [1, channels, size, size]),
      });
      const outputs = await run().catch(async error => {
        if (!gpu) throw error;
        gpu = false;
        await session.release();
        session = await cpu();
        return run();
      });
      return outputs[session.outputNames[0]].data as Float32Array;
    }, percent => self.postMessage({ percent }));
    self.postMessage({ pixels }, { transfer: [pixels.buffer] });
  } catch (error) {
    console.error(error);
    self.postMessage({ error: 'No se pudo procesar la capa con IA. Prueba con una imagen más pequeña.' });
  }
};
