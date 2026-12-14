import type { SeamlessTextureData } from '../filters/types';
import type { PbrSourceImage } from './types';
import { clamp01, clampByte, resolveTechCoord } from './sampling';

export interface SeamlessTextureResult {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

function wrapMod(n: number, max: number): number {
  if (max <= 1) return 0;
  const m = n % max;
  return m < 0 ? m + max : m;
}

function smoothCosineWeight(t: number): number {
  const ct = clamp01(t);
  return 0.5 - 0.5 * Math.cos(Math.PI * ct);
}

/**
 * Separable Gaussian blur on RGBA float buffer with cyclic wrap boundary
 * so frequency decomposition across seams produces zero boundary edges.
 */
function separableWrapBlurRgba(
  src: Float32Array,
  w: number,
  h: number,
  radius: number,
  wrapH: boolean,
  wrapV: boolean
): Float32Array {
  if (radius <= 0.5) return new Float32Array(src);
  const sigma = Math.max(0.5, radius * 0.45);
  const half = Math.max(1, Math.min(48, Math.ceil(sigma * 2.1)));
  const kernel = new Float32Array(half * 2 + 1);
  const denom = 2 * sigma * sigma;
  let kSum = 0;
  for (let i = -half; i <= half; i++) {
    const wt = Math.exp(-(i * i) / denom);
    kernel[i + half] = wt;
    kSum += wt;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] /= kSum;

  const tmp = new Float32Array(w * h * 4);
  const out = new Float32Array(w * h * 4);

  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = -half; k <= half; k++) {
        const sx = wrapH ? wrapMod(x + k, w) : resolveTechCoord(x + k, w, 'clamp');
        const sp = (row + sx) * 4;
        const kw = kernel[k + half];
        r += src[sp] * kw;
        g += src[sp + 1] * kw;
        b += src[sp + 2] * kw;
        a += src[sp + 3] * kw;
      }
      const dp = (row + x) * 4;
      tmp[dp] = r;
      tmp[dp + 1] = g;
      tmp[dp + 2] = b;
      tmp[dp + 3] = a;
    }
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let k = -half; k <= half; k++) {
        const sy = wrapV ? wrapMod(y + k, h) : resolveTechCoord(y + k, h, 'clamp');
        const sp = (sy * w + x) * 4;
        const kw = kernel[k + half];
        r += tmp[sp] * kw;
        g += tmp[sp + 1] * kw;
        b += tmp[sp + 2] * kw;
        a += tmp[sp + 3] * kw;
      }
      const dp = (y * w + x) * 4;
      out[dp] = r;
      out[dp + 1] = g;
      out[dp + 2] = b;
      out[dp + 3] = a;
    }
  }

  return out;
}

/**
 * Generates a tileable Horizontal / Vertical texture WITHOUT AI and WITHOUT destroying surface detail.
 * Uses cyclic offset, luminance drift equalization, and multi-band frequency seam synthesis
 * (smooth cosine blending on low frequencies + detail-preserving transfer on high frequencies).
 */
export function generateSeamlessTexture(
  src: PbrSourceImage,
  params: SeamlessTextureData,
  options?: { includeVisualPreview?: boolean }
): SeamlessTextureResult {
  const { width, height } = src;
  const count = width * height;
  const tileH = params.tileHorizontal !== false;
  const tileV = params.tileVertical !== false;

  // 1. Sample source with optional pattern scale & cyclic offset
  const patScale = Math.max(0.25, Math.min(4, params.patternScale || 1));
  const shiftX = tileH ? Math.round(((params.offsetX ?? 50) / 100) * width) : 0;
  const shiftY = tileV ? Math.round(((params.offsetY ?? 50) / 100) * height) : 0;

  const baseF = new Float32Array(count * 4);
  const inv255 = 1 / 255;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const sx = tileH
        ? wrapMod(Math.round((x - shiftX) * patScale), width)
        : Math.max(0, Math.min(width - 1, Math.round(x * patScale)));
      const sy = tileV
        ? wrapMod(Math.round((y - shiftY) * patScale), height)
        : Math.max(0, Math.min(height - 1, Math.round(y * patScale)));
      const sp = (sy * width + sx) * 4;
      const dp = (y * width + x) * 4;
      baseF[dp] = src.rgba[sp] * inv255;
      baseF[dp + 1] = src.rgba[sp + 1] * inv255;
      baseF[dp + 2] = src.rgba[sp + 2] * inv255;
      baseF[dp + 3] = src.rgba[sp + 3] * inv255;
    }
  }

  // 2. Luminance border equalization (smoothly flattens global lighting gradients before tiling)
  const eq01 = clamp01((params.luminanceEqualization ?? 60) / 100);
  if (eq01 > 0.01) {
    const lowMacro = separableWrapBlurRgba(
      baseF,
      width,
      height,
      Math.max(8, Math.min(48, Math.round(Math.min(width, height) * 0.14))),
      false,
      false
    );
    let meanR = 0, meanG = 0, meanB = 0;
    for (let i = 0; i < count; i++) {
      const p = i * 4;
      meanR += baseF[p];
      meanG += baseF[p + 1];
      meanB += baseF[p + 2];
    }
    meanR /= count;
    meanG /= count;
    meanB /= count;

    for (let i = 0; i < count; i++) {
      const p = i * 4;
      baseF[p] = clamp01(baseF[p] + (meanR - lowMacro[p]) * eq01 * 0.72);
      baseF[p + 1] = clamp01(baseF[p + 1] + (meanG - lowMacro[p + 1]) * eq01 * 0.72);
      baseF[p + 2] = clamp01(baseF[p + 2] + (meanB - lowMacro[p + 2]) * eq01 * 0.72);
    }
  }

  const outF = new Float32Array(baseF);
  const seamX = tileH ? wrapMod(shiftX, width) : -1;
  const seamY = tileV ? wrapMod(shiftY, height) : -1;
  const blendFrac = clamp01((params.blendWidth ?? 18) / 100);
  const soft01 = clamp01((params.softness ?? 65) / 100);
  const detailPres = clamp01((params.detailPreservation ?? 80) / 100);
  const bandW = Math.max(2, Math.round(width * blendFrac * 0.5));
  const bandH = Math.max(2, Math.round(height * blendFrac * 0.5));

  if (params.mode === 'mirror-symmetry') {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let wx = 0;
        let wy = 0;
        if (tileH) {
          const distEdgeX = Math.min(x, width - 1 - x);
          if (distEdgeX < bandW) {
            wx = 1 - smoothCosineWeight(distEdgeX / bandW);
          }
        }
        if (tileV) {
          const distEdgeY = Math.min(y, height - 1 - y);
          if (distEdgeY < bandH) {
            wy = 1 - smoothCosineWeight(distEdgeY / bandH);
          }
        }
        if (wx <= 0 && wy <= 0) continue;

        const mx = tileH ? width - 1 - x : x;
        const my = tileV ? height - 1 - y : y;
        const pOrig = (y * width + x) * 4;
        const pMirrorX = (y * width + mx) * 4;
        const pMirrorY = (my * width + x) * 4;
        const pMirrorXY = (my * width + mx) * 4;

        for (let c = 0; c < 4; c++) {
          const hx = baseF[pOrig + c] * (1 - wx * 0.5) + baseF[pMirrorX + c] * (wx * 0.5);
          const hxy = baseF[pMirrorY + c] * (1 - wx * 0.5) + baseF[pMirrorXY + c] * (wx * 0.5);
          outF[pOrig + c] = hx * (1 - wy * 0.5) + hxy * (wy * 0.5);
        }
      }
    }
  } else if (params.mode === 'offset-repair') {
    // Spatial cross-fade directly across the shifted horizontal & vertical seam lines
    if (tileH) {
      const halfW = bandW;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const d = Math.min(Math.abs(x - seamX), width - Math.abs(x - seamX));
          if (d >= halfW) continue;
          const wBlend = 1 - smoothCosineWeight(d / halfW);
          const mirrorShiftX = wrapMod(x + Math.round(width * 0.5), width);
          const p0 = (y * width + x) * 4;
          const p1 = (y * width + mirrorShiftX) * 4;
          for (let c = 0; c < 4; c++) {
            outF[p0 + c] = baseF[p0 + c] * (1 - wBlend) + baseF[p1 + c] * wBlend;
          }
        }
      }
    }
    if (tileV) {
      const halfH = bandH;
      const snapH = new Float32Array(outF);
      for (let y = 0; y < height; y++) {
        const d = Math.min(Math.abs(y - seamY), height - Math.abs(y - seamY));
        if (d >= halfH) continue;
        const wBlend = 1 - smoothCosineWeight(d / halfH);
        const mirrorShiftY = wrapMod(y + Math.round(height * 0.5), height);
        for (let x = 0; x < width; x++) {
          const p0 = (y * width + x) * 4;
          const p1 = (mirrorShiftY * width + x) * 4;
          for (let c = 0; c < 4; c++) {
            outF[p0 + c] = snapH[p0 + c] * (1 - wBlend) + snapH[p1 + c] * wBlend;
          }
        }
      }
    }
  } else {
    // 'smart-edge-blend' or 'frequency-seam-fix':
    // Decompose into low-frequency band and high-frequency detail so seams fuse smoothly
    // WITHOUT smearing crisp pores/grain across the blended cross zone!
    const freqRad = Math.max(
      2,
      Math.min(28, Math.round(Math.min(bandW, bandH) * (0.28 + soft01 * 0.45)))
    );
    const lowBand = separableWrapBlurRgba(baseF, width, height, freqRad, tileH, tileV);

    const lowOut = new Float32Array(lowBand);
    const highOut = new Float32Array(count * 4);
    for (let i = 0; i < count * 4; i++) {
      highOut[i] = baseF[i] - lowBand[i];
    }
    const detailGain = 0.4 + 0.6 * detailPres;

    // Horizontal wrap repair across shifted vertical seam (and outer wrap when seamX===0)
    if (tileH) {
      const halfW = bandW;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const d = Math.min(Math.abs(x - seamX), width - Math.abs(x - seamX));
          if (d >= halfW) continue;

          const wBlend = 1 - smoothCosineWeight(d / halfW);
          const mirrorShiftX = wrapMod(x + Math.round(width * 0.5), width);
          const p0 = (y * width + x) * 4;
          const p1 = (y * width + mirrorShiftX) * 4;

          for (let c = 0; c < 4; c++) {
            lowOut[p0 + c] = lowBand[p0 + c] * (1 - wBlend) + lowBand[p1 + c] * wBlend;
            const h0 = highOut[p0 + c];
            const h1 = baseF[p1 + c] - lowBand[p1 + c];
            // Converge smoothly to interior high-frequency strip at d=0 so no step discontinuity survives
            const hEdge = h0 * (1 - wBlend) + h1 * wBlend;
            const crispPick = Math.abs(h0) >= Math.abs(h1) ? h0 : h1;
            const hMix =
              params.mode === 'frequency-seam-fix'
                ? crispPick * (1 - wBlend) + hEdge * wBlend
                : hEdge;
            highOut[p0 + c] = hMix * (1 - wBlend + wBlend * detailGain);
          }
        }
      }
    }

    // Vertical wrap repair across shifted horizontal seam (and outer wrap when seamY===0)
    if (tileV) {
      const halfH = bandH;
      const lowCopy = new Float32Array(lowOut);
      const highCopy = new Float32Array(highOut);
      for (let y = 0; y < height; y++) {
        const d = Math.min(Math.abs(y - seamY), height - Math.abs(y - seamY));
        if (d >= halfH) continue;

        const wBlend = 1 - smoothCosineWeight(d / halfH);
        const mirrorShiftY = wrapMod(y + Math.round(height * 0.5), height);

        for (let x = 0; x < width; x++) {
          const p0 = (y * width + x) * 4;
          const p1 = (mirrorShiftY * width + x) * 4;
          for (let c = 0; c < 4; c++) {
            lowOut[p0 + c] = lowCopy[p0 + c] * (1 - wBlend) + lowCopy[p1 + c] * wBlend;
            const h0 = highCopy[p0 + c];
            const h1 = highCopy[p1 + c];
            highOut[p0 + c] = (h0 * (1 - wBlend) + h1 * wBlend) * (1 - wBlend + wBlend * detailGain);
          }
        }
      }
    }

    for (let i = 0; i < count * 4; i++) {
      outF[i] = clamp01(lowOut[i] + highOut[i]);
    }
  }

  // Build final RGBA buffer at original resolution
  const rgba = new Uint8ClampedArray(count * 4);
  for (let i = 0; i < count * 4; i++) {
    rgba[i] = clampByte(outF[i] * 255);
  }

  if (options?.includeVisualPreview && (params.preview3x3 || params.showSeamGuides)) {
    const preview = new Uint8ClampedArray(count * 4);
    if (params.preview3x3) {
      // Visual 3x3 mosaic preview inside same buffer resolution to verify repeating seams instantaneously
      for (let y = 0; y < height; y++) {
        const sy = Math.floor(((y * 3) % height));
        for (let x = 0; x < width; x++) {
          const sx = Math.floor(((x * 3) % width));
          const sp = (sy * width + sx) * 4;
          const dp = (y * width + x) * 4;
          preview[dp] = rgba[sp];
          preview[dp + 1] = rgba[sp + 1];
          preview[dp + 2] = rgba[sp + 2];
          preview[dp + 3] = rgba[sp + 3];
        }
      }
    } else {
      preview.set(rgba);
    }

    if (params.showSeamGuides) {
      const drawVLine = (lx: number, r: number, g: number, b: number) => {
        if (lx < 0 || lx >= width) return;
        for (let y = 0; y < height; y++) {
          if ((y >> 2) % 2 === 1) continue;
          const p = (y * width + lx) * 4;
          preview[p] = r;
          preview[p + 1] = g;
          preview[p + 2] = b;
          preview[p + 3] = 255;
        }
      };
      const drawHLine = (ly: number, r: number, g: number, b: number) => {
        if (ly < 0 || ly >= height) return;
        for (let x = 0; x < width; x++) {
          if ((x >> 2) % 2 === 1) continue;
          const p = (ly * width + x) * 4;
          preview[p] = r;
          preview[p + 1] = g;
          preview[p + 2] = b;
          preview[p + 3] = 255;
        }
      };
      if (params.preview3x3) {
        drawVLine(Math.floor(width / 3), 144, 222, 77);
        drawVLine(Math.floor((width * 2) / 3), 144, 222, 77);
        drawHLine(Math.floor(height / 3), 144, 222, 77);
        drawHLine(Math.floor((height * 2) / 3), 144, 222, 77);
      } else {
        if (tileH) drawVLine(seamX, 144, 222, 77);
        if (tileV) drawHLine(seamY, 144, 222, 77);
      }
    }
    return { width, height, rgba: preview };
  }

  return { width, height, rgba };
}
