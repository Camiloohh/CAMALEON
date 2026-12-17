// Apache-2.0 models. RGB NCHW for Swin2SR, normalized Y for Sub-Pixel CNN.
// https://huggingface.co/caidas/swin2SR-lightweight-x2-64
// https://huggingface.co/onnxmodelzoo/super-resolution-10
export type UpscaleInput = { rgba: Uint8ClampedArray; width: number; height: number; scale: 2 | 3 };

function reflect(i: number, size: number) {
  const j = ((i % (size * 2)) + size * 2) % (size * 2);
  return j < size ? j : 2 * size - 1 - j;
}

function luma(r: number, g: number, b: number) {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

export async function upscaleTiles(
  { rgba, width, height, scale }: UpscaleInput,
  infer: (input: Float32Array, size: number) => Promise<Float32Array>,
  progress: (percent: number) => void
) {
  if (width < 1 || height < 1 || Math.max(width, height) * scale > 10000 || rgba.length !== width * height * 4) {
    throw new Error('Dimensiones de entrada no válidas para ampliar la imagen.');
  }
  // Overlap the tiles and discard their margins to avoid hard seams.
  const pad = 8;
  const rgb = scale === 2;
  const size = rgb ? Math.min(96, Math.max(32, Math.ceil(Math.max(width, height) / 8) * 8 + pad * 2)) : 224;
  const step = size - pad * 2;
  const plane = size * size;
  const outSize = size * scale;
  const input = new Float32Array((rgb ? 3 : 1) * plane);
  const result = new Uint8ClampedArray(width * height * 4 * scale * scale);
  const total = Math.ceil(width / step) * Math.ceil(height / step);
  let done = 0;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      for (let j = 0; j < size; j++) {
        const row = reflect(y + j - pad, height) * width;
        for (let i = 0; i < size; i++) {
          const src = (row + reflect(x + i - pad, width)) * 4;
          const pos = j * size + i;
          if (rgb) {
            for (let k = 0; k < 3; k++) input[k * plane + pos] = rgba[src + k] / 255;
          } else {
            input[pos] = luma(rgba[src], rgba[src + 1], rgba[src + 2]) / 255;
          }
        }
      }
      const output = await infer(input, size);
      if (output.length !== outSize * outSize * (rgb ? 3 : 1)) throw new Error('Respuesta de IA no válida.');
      for (let j = 0; j < Math.min(height - y, step) * scale; j++) {
        const fy = y + (j + 0.5) / scale - 0.5;
        const sy = Math.floor(fy);
        const v = fy - sy;
        const top = reflect(sy, height) * width;
        const bottom = reflect(sy + 1, height) * width;
        for (let i = 0; i < Math.min(width - x, step) * scale; i++) {
          const src = (j + pad * scale) * outSize + i + pad * scale;
          const dst = ((y * scale + j) * width * scale + x * scale + i) * 4;
          const fx = x + (i + 0.5) / scale - 0.5;
          const sx = Math.floor(fx);
          const u = fx - sx;
          const left = reflect(sx, width), right = reflect(sx + 1, width);
          const sample = (k: number) =>
            (1 - v) * ((1 - u) * rgba[(top + left) * 4 + k] + u * rgba[(top + right) * 4 + k]) +
            v * ((1 - u) * rgba[(bottom + left) * 4 + k] + u * rgba[(bottom + right) * 4 + k]);
          result[dst + 3] = sample(3);
          if (rgb) {
            for (let k = 0; k < 3; k++) result[dst + k] = output[src + k * outSize * outSize] * 255;
          } else {
            // Keep interpolated Cb/Cr by replacing only Y, without intermediate quantization.
            const r = sample(0), g = sample(1), b = sample(2);
            const delta = output[src] * 255 - luma(r, g, b);
            result[dst] = r + delta;
            result[dst + 1] = g + delta;
            result[dst + 2] = b + delta;
          }
        }
      }
      progress(Math.floor(100 * ++done / total));
    }
  }
  return result;
}
