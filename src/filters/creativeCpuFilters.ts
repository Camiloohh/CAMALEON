import { glassMap } from './glass';
import { hexToRgba } from '../utils/color';
import {
  linearSrgbToOklab,
  linearToSrgb,
  oklabToLinearSrgb,
  srgbToLinear,
} from '../utils/gradientEngine';
import {
  clamp01,
  clampByte,
  CpuFilterExtraOptions,
  resolveCoord,
  separableGaussianPremul,
  toPremulFloat,
} from './cpuFilters';
import {
  AddNoiseData,
  BokehApertureShape,
  BokehBlurData,
  ChromaticAberrationData,
  DuotoneTritoneData,
  FilterCoordContext,
  GlassmorphismData,
  LensFlareData,
  NeonGlowData,
  PrismDispersionData,
  ProfessionalFilterData,
  RgbGlitchData,
  TiltShiftData,
  VignetteData,
} from './types';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const denom = edge1 - edge0;
  if (Math.abs(denom) < 1e-6) return x >= edge1 ? 1 : 0;
  const t = clamp01((x - edge0) / denom);
  return t * t * (3 - 2 * t);
}

function fract(x: number): number {
  return x - Math.floor(x);
}

function hash11(p: number): number {
  let x = fract(p * 0.1031);
  x *= x + 33.33;
  x *= x + x;
  return fract(x);
}

function hash12(px: number, py: number): number {
  let p3x = fract(px * 0.1031);
  let p3y = fract(py * 0.1031);
  let p3z = fract(px * 0.1031);
  const d = p3x * (p3y + 33.33) + p3y * (p3z + 33.33) + p3z * (p3x + 33.33);
  p3x += d;
  p3y += d;
  p3z += d;
  return fract((p3x + p3y) * p3z);
}

function hash13(px: number, py: number, pz: number): number {
  let p3x = fract(px * 0.1031);
  let p3y = fract(py * 0.1031);
  let p3z = fract(pz * 0.1031);
  const d = p3x * (p3z + 31.32) + p3y * (p3y + 31.32) + p3z * (p3x + 31.32);
  p3x += d;
  p3y += d;
  p3z += d;
  return fract((p3x + p3y) * p3z);
}

function valueNoise2D(px: number, py: number, seed: number): number {
  const ix = Math.floor(px);
  const iy = Math.floor(py);
  const fx = px - ix;
  const fy = py - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash13(ix, iy, seed);
  const b = hash13(ix + 1, iy, seed);
  const c = hash13(ix, iy + 1, seed);
  const d = hash13(ix + 1, iy + 1, seed);
  return (a + (b - a) * ux) * (1 - uy) + (c + (d - c) * ux) * uy;
}

function approxGauss(px: number, py: number, seed: number): number {
  const u1 = hash13(px, py, seed);
  const u2 = hash13(px + 17.3, py + 41.9, seed + 7.1);
  const u3 = hash13(px + 91.7, py + 13.1, seed + 19.3);
  return (u1 + u2 + u3) / 1.5 - 1.0;
}

function blendOverlayCh(b: number, s: number): number {
  return b < 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s);
}

function blendSoftLightCh(b: number, s: number): number {
  if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b);
  const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b);
  return b + (2 * s - 1) * (d - b);
}

function blendScreenCh(b: number, s: number): number {
  return 1 - (1 - b) * (1 - s);
}

function blendColorDodgeCh(b: number, s: number): number {
  if (s >= 0.999) return 1;
  return Math.min(1, b / Math.max(0.001, 1 - s));
}

function samplePremulFast(
  buf: Float32Array,
  w: number,
  h: number,
  fx: number,
  fy: number,
  edge: 'clamp' | 'transparent' = 'clamp'
): [number, number, number, number] {
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const tx = fx - x0;
  const ty = fy - y0;
  const itx = 1 - tx;
  const ity = 1 - ty;

  const rx0 = resolveCoord(x0, w, edge);
  const rx1 = resolveCoord(x0 + 1, w, edge);
  const ry0 = resolveCoord(y0, h, edge);
  const ry1 = resolveCoord(y0 + 1, h, edge);

  const w00 = itx * ity;
  const w10 = tx * ity;
  const w01 = itx * ty;
  const w11 = tx * ty;

  let r = 0;
  let g = 0;
  let b = 0;
  let a = 0;

  if (rx0 >= 0 && ry0 >= 0) {
    const p = (ry0 * w + rx0) * 4;
    r += buf[p] * w00;
    g += buf[p + 1] * w00;
    b += buf[p + 2] * w00;
    a += buf[p + 3] * w00;
  }
  if (rx1 >= 0 && ry0 >= 0) {
    const p = (ry0 * w + rx1) * 4;
    r += buf[p] * w10;
    g += buf[p + 1] * w10;
    b += buf[p + 2] * w10;
    a += buf[p + 3] * w10;
  }
  if (rx0 >= 0 && ry1 >= 0) {
    const p = (ry1 * w + rx0) * 4;
    r += buf[p] * w01;
    g += buf[p + 1] * w01;
    b += buf[p + 2] * w01;
    a += buf[p + 3] * w01;
  }
  if (rx1 >= 0 && ry1 >= 0) {
    const p = (ry1 * w + rx1) * 4;
    r += buf[p] * w11;
    g += buf[p + 1] * w11;
    b += buf[p + 2] * w11;
    a += buf[p + 3] * w11;
  }
  return [r, g, b, a];
}

function getCoordScale(coord?: FilterCoordContext, width = 1, height = 1) {
  const docW = Math.max(1, coord?.docWidth ?? width);
  const docH = Math.max(1, coord?.docHeight ?? height);
  const offX = coord?.offsetX ?? 0;
  const offY = coord?.offsetY ?? 0;
  const sx = coord?.scaleX ?? 1;
  const sy = coord?.scaleY ?? 1;
  return { docW, docH, offX, offY, sx, sy, invSx: 1 / Math.max(0.01, sx), invSy: 1 / Math.max(0.01, sy) };
}

/**
 * Finds the brightest opaque pixel location in normalized document space [0..1, 0..1].
 * Used by Lens Flare highlight tracking / "Ubicar en brillo máximo".
 */
export function findBrightestDocPoint(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  coord?: FilterCoordContext
): { centerX: number; centerY: number } {
  const { docW, docH, offX, offY, sx, sy } = getCoordScale(coord, width, height);
  let bestScore = -1;
  let bestX = width * 0.5;
  let bestY = height * 0.5;

  // Stride on huge images so highlight lookup stays sub-5ms
  const step = width * height > 1_000_000 ? 2 : 1;
  for (let y = 0; y < height; y += step) {
    for (let x = 0; x < width; x += step) {
      const p = (y * width + x) * 4;
      const a = rgba[p + 3];
      if (a < 16) continue;
      const lum = 0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2];
      const score = lum * (a / 255);
      if (score > bestScore) {
        bestScore = score;
        bestX = x;
        bestY = y;
      }
    }
  }

  return {
    centerX: clamp01((offX + bestX * sx) / docW),
    centerY: clamp01((offY + bestY * sy) / docH),
  };
}

// 1. Chromatic Aberration
function runChromaticAberrationCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  f: ChromaticAberrationData,
  coord?: FilterCoordContext
): Uint8ClampedArray {
  const intensity = f.intensity / 100;
  const mix = clamp01(f.mix / 100);
  if (intensity <= 0.001 || mix <= 0.001) return new Uint8ClampedArray(src);

  const premul = toPremulFloat(src);
  const out = new Uint8ClampedArray(src.length);
  const { docW, docH, offX, offY, sx, sy, invSx, invSy } = getCoordScale(coord, w, h);
  const aspect = docW / docH;
  const maxR = Math.max(0.001, Math.hypot(0.5 * aspect, 0.5));
  const modeIdx = f.mode === 'optical' ? 0 : f.mode === 'linear' ? 1 : f.mode === 'radial' ? 2 : 3;
  const angRad = (f.angle * Math.PI) / 180;
  const cosA = Math.cos(angRad);
  const sinA = Math.sin(angRad);
  const radNorm = clamp01(f.radius / 100);
  const softness = clamp01(f.softness / 100);
  const edgeDist = clamp01(f.edgeDistortion / 100);
  const edgeStart = Math.min(0.95, Math.max(0, radNorm * 0.75));
  const edgeSoft = Math.max(0.05, softness * 0.85 + 0.05);

  const sampleChan = (
    bx: number,
    by: number,
    dxPx: number,
    dyPx: number,
    chanIdx: 0 | 1 | 2,
    fallbackVal: number
  ): { c: number; a: number } => {
    const [sr, sg, sb, sa] = samplePremulFast(premul, w, h, bx + dxPx, by + dyPx, 'clamp');
    if (sa <= 0.0005) return { c: fallbackVal, a: 0 };
    const straight = chanIdx === 0 ? sr / sa : chanIdx === 1 ? sg / sa : sb / sa;
    return { c: clamp01(straight), a: clamp01(sa) };
  };

  for (let y = 0; y < h; y++) {
    const docY = offY + (y + 0.5) * sy;
    const ny = docY / docH;
    const bandY = Math.floor(docY / 14);
    const fineRnd = modeIdx === 3 ? (hash12(Math.floor(docY / 4), 19.7) - 0.5) * 0.45 : 0;
    const bandRnd = modeIdx === 3 ? hash12(bandY, 73.1) : 0;
    const spike = bandRnd >= 0.58 ? bandRnd * 2 - 1 : 0;

    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const origA = premul[p + 3];
      if (origA <= 0.0005) {
        out[p] = 0;
        out[p + 1] = 0;
        out[p + 2] = 0;
        out[p + 3] = 0;
        continue;
      }

      const origR = clamp01(premul[p] / origA);
      const origG = clamp01(premul[p + 1] / origA);
      const origB = clamp01(premul[p + 2] / origA);

      const docX = offX + (x + 0.5) * sx;
      const nx = docX / docW;
      const dcx = nx - f.centerX;
      const dcy = ny - f.centerY;
      const dist = Math.hypot(dcx * aspect, dcy);

      let dirX = cosA;
      let dirY = sinA;
      let falloff = 1;

      if (modeIdx === 0 || modeIdx === 2) {
        const nd = dist / maxR;
        falloff = smoothstep(edgeStart, Math.min(1.35, edgeStart + edgeSoft), nd);
        if (modeIdx === 0) {
          falloff =
            (nd * 0.3 + Math.pow(nd, 1 + edgeDist * 1.6) * 0.7) * (0.65 + (1.35 - 0.65) * falloff);
        }
        if (dist > 0.0001) {
          const len = Math.hypot(dcx, dcy) || 1;
          dirX = dcx / len;
          dirY = dcy / len;
        }
      } else if (modeIdx === 3) {
        falloff = (0.4 + Math.abs(spike) * 1.8 + Math.abs(fineRnd)) * (1 + edgeDist * 0.6);
        dirX = cosA * (spike >= 0 ? 1 : -1);
        dirY = sinA * 0.25;
      }

      const edgeWarp = modeIdx === 0 || modeIdx === 2 ? 1 + edgeDist * 0.12 * dist * dist : 1;
      const scaleFactor = intensity * falloff * edgeWarp;

      const sR = sampleChan(x, y, dirX * f.shiftR * scaleFactor * invSx, dirY * f.shiftR * scaleFactor * invSy, 0, origR);
      const sG = sampleChan(x, y, dirX * f.shiftG * scaleFactor * invSx, dirY * f.shiftG * scaleFactor * invSy, 1, origG);
      const sB = sampleChan(x, y, dirX * f.shiftB * scaleFactor * invSx, dirY * f.shiftB * scaleFactor * invSy, 2, origB);

      const maxChanA = Math.max(sR.a, sG.a, sB.a) * 0.85;
      const alphaMix = clamp01(intensity * 0.5);
      const resA = origA + (Math.max(origA, maxChanA) - origA) * alphaMix;
      const finalR = origR + (sR.c - origR) * mix;
      const finalG = origG + (sG.c - origG) * mix;
      const finalB = origB + (sB.c - origB) * mix;
      const finalA = origA + (resA - origA) * mix;

      out[p] = clampByte(finalR * 255);
      out[p + 1] = clampByte(finalG * 255);
      out[p + 2] = clampByte(finalB * 255);
      out[p + 3] = clampByte(finalA * 255);
    }
  }
  return out;
}

// 2. Add Noise / Film Grain
function runAddNoiseCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  f: AddNoiseData,
  coord?: FilterCoordContext
): Uint8ClampedArray {
  const amount = clamp01(f.amount / 100);
  const opacity = clamp01(f.opacity / 100);
  if (amount <= 0.001 || opacity <= 0.001) return new Uint8ClampedArray(src);

  const out = new Uint8ClampedArray(src.length);
  const { offX, offY, sx, sy } = getCoordScale(coord, w, h);
  const modeIdx =
    f.mode === 'gaussian'
      ? 0
      : f.mode === 'uniform'
      ? 1
      : f.mode === 'luminance'
      ? 2
      : f.mode === 'chroma'
      ? 3
      : f.mode === 'film-grain'
      ? 4
      : f.mode === 'digital-iso'
      ? 5
      : f.mode === 'sensor-noise'
      ? 6
      : 7;
  const blendIdx =
    f.blendMode === 'overlay'
      ? 0
      : f.blendMode === 'soft-light'
      ? 1
      : f.blendMode === 'screen'
      ? 2
      : 3;

  const invGrain = 1 / Math.max(0.5, f.grainSize);
  const density = clamp01(f.density / 100);
  const roughness = clamp01(f.roughness / 100);
  const softness = clamp01(f.softness / 100);
  let chromaAmt =
    modeIdx === 2
      ? 0
      : modeIdx === 3
      ? Math.max(0.75, clamp01(f.chromaStrength / 100))
      : clamp01(f.chromaStrength / 100);
  if (modeIdx === 5 || modeIdx === 6) {
    chromaAmt = Math.max(chromaAmt, 0.35 * clamp01(f.chromaStrength / 100) + 0.12);
  }
  const wShadTone = f.shadowWeight / 100;
  const wMidTone = f.midtoneWeight / 100;
  const wHighTone = f.highlightWeight / 100;
  const seedBase = fract(f.seed * 0.00137) * 97 + 1;

  for (let y = 0; y < h; y++) {
    const docY = offY + (y + 0.5) * sy;
    const cellY = docY * invGrain;
    const qY = Math.floor(cellY);
    const rowStreak = modeIdx === 5 || modeIdx === 6 ? (hash13(0, qY, seedBase + 41) - 0.5) * 0.35 : 0;

    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const a = src[p + 3];
      if (a === 0) {
        out[p] = 0;
        out[p + 1] = 0;
        out[p + 2] = 0;
        out[p + 3] = 0;
        continue;
      }

      const r = src[p] / 255;
      const g = src[p + 1] / 255;
      const b = src[p + 2] / 255;

      const docX = offX + (x + 0.5) * sx;
      const cellX = docX * invGrain;
      const qX = Math.floor(cellX);
      const densMask = hash13(qX, qY, seedBase + 3.7) >= 1 - density ? 1 : 0;

      let nr = 0;
      let ng = 0;
      let nb = 0;
      if (densMask > 0) {
        const nSharp = approxGauss(qX, qY, seedBase);
        const nSoft =
          (valueNoise2D(cellX * 0.92, cellY * 0.92, seedBase + 11.3) * 2 - 1) * 0.72 +
          (valueNoise2D(cellX * 1.95, cellY * 1.95, seedBase + 23.9) * 2 - 1) * 0.28;
        const nUni = hash13(qX, qY, seedBase + 5.1) * 2 - 1;

        let nMono = nSharp;
        if (modeIdx === 1) nMono = nUni;
        else if (modeIdx === 4 || modeIdx === 7) {
          const tR = 0.35 + roughness * 0.45;
          nMono = nSoft + (nSharp - nSoft) * tR;
        } else if (modeIdx === 5 || modeIdx === 6) {
          nMono = nSharp + (nUni - nSharp) * 0.4 + rowStreak * roughness;
        }
        nMono = (nMono + (nSoft - nMono) * (softness * 0.75)) * densMask;

        let cr = approxGauss(qX + 11, qY + 3, seedBase + 31.1);
        let cg = approxGauss(qX + 5, qY + 29, seedBase + 47.7);
        let cb = approxGauss(qX + 37, qY + 17, seedBase + 61.3);
        if (modeIdx === 4 || modeIdx === 7) {
          const tC = 0.55 + softness * 0.35;
          cr += (valueNoise2D(cellX, cellY, seedBase + 71.1) * 2 - 1 - cr) * tC;
          cg += (valueNoise2D(cellX, cellY, seedBase + 83.3) * 2 - 1 - cg) * tC;
          cb += (valueNoise2D(cellX, cellY, seedBase + 97.7) * 2 - 1 - cb) * tC;
        }
        nr = nMono + (cr - nMono) * chromaAmt;
        ng = nMono + (cg - nMono) * chromaAmt;
        nb = nMono + (cb - nMono) * chromaAmt;
      }

      const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
      const wShadow = smoothstep(0.55, 0.0, lum);
      const wHigh = smoothstep(0.45, 1.0, lum);
      const wMid = Math.max(0, 1 - wShadow - wHigh);
      const toneScale = wShadow * wShadTone + wMid * wMidTone + wHigh * wHighTone;
      const amp = amount * 0.48 * toneScale;

      const gr = nr * amp;
      const gg = ng * amp;
      const gb = nb * amp;

      let resR = r;
      let resG = g;
      let resB = b;
      if (blendIdx === 3) {
        resR = clamp01(r + gr);
        resG = clamp01(g + gg);
        resB = clamp01(b + gb);
      } else if (blendIdx === 0) {
        resR = blendOverlayCh(r, clamp01(0.5 + gr));
        resG = blendOverlayCh(g, clamp01(0.5 + gg));
        resB = blendOverlayCh(b, clamp01(0.5 + gb));
      } else if (blendIdx === 1) {
        resR = blendSoftLightCh(r, clamp01(0.5 + gr));
        resG = blendSoftLightCh(g, clamp01(0.5 + gg));
        resB = blendSoftLightCh(b, clamp01(0.5 + gb));
      } else {
        resR = blendScreenCh(r, clamp01(gr));
        resG = blendScreenCh(g, clamp01(gg));
        resB = blendScreenCh(b, clamp01(gb));
      }

      out[p] = clampByte((r + (resR - r) * opacity) * 255);
      out[p + 1] = clampByte((g + (resG - g) * opacity) * 255);
      out[p + 2] = clampByte((b + (resB - b) * opacity) * 255);
      out[p + 3] = a;
    }
  }
  return out;
}

// 3. Lens Flare
function runLensFlareCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  f: LensFlareData,
  coord?: FilterCoordContext
): Uint8ClampedArray {
  const intensity = f.intensity / 100;
  const opacity = clamp01(f.opacity / 100);
  if (intensity <= 0.001 || opacity <= 0.001) return new Uint8ClampedArray(src);

  const out = new Uint8ClampedArray(src.length);
  const { docW, docH, offX, offY, sx, sy } = getCoordScale(coord, w, h);
  const aspect = docW / docH;

  let originX = f.centerX;
  let originY = f.centerY;
  if (f.trackBrightest) {
    const brightest = findBrightestDocPoint(src, w, h, coord);
    originX = brightest.centerX;
    originY = brightest.centerY;
  }

  const mc = hexToRgba(f.mainColor);
  const temp = clamp01((f.temperature + 100) / 200) * 2 - 1;
  const tR = temp >= 0 ? 1 + (1.18 - 1) * temp : 1 + (0.72 - 1) * -temp;
  const tG = temp >= 0 ? 1 + (0.98 - 1) * temp : 1 + (0.94 - 1) * -temp;
  const tB = temp >= 0 ? 1 + (0.72 - 1) * temp : 1 + (1.24 - 1) * -temp;
  const baseR = (mc.r / 255) * tR;
  const baseG = (mc.g / 255) * tG;
  const baseB = (mc.b / 255) * tB;

  const scale = Math.max(0.15, f.scale);
  const exposure = f.exposure;
  const softness = clamp01(f.softness / 100);
  const softPow = 1 + (0.55 - 1) * softness;
  const anamStrength = f.anamorphicStrength / 100;
  const anamWidth = Math.max(0.08, (f.anamorphicWidth / 100) * 0.85);
  const streakYDecay = 160 + (38 - 160) * softness;
  const angRad = (f.angle * Math.PI) / 180;
  const ca = Math.cos(angRad);
  const sa = Math.sin(angRad);
  const starRaysHalf = Math.floor(f.starburstRays * 0.5 + 0.5);
  const starStrength = f.starburstStrength / 100;
  const starPow = 24 + (7 - 24) * softness;
  const dispersion = clamp01(f.dispersion / 100);
  const ringDecay = 46 + (18 - 46) * softness;

  const irisCount = Math.min(12, Math.max(0, Math.round(f.irisCount)));
  let axisX = (f.targetX - originX) * aspect;
  let axisY = f.targetY - originY;
  if (Math.hypot(axisX, axisY) < 0.01) {
    axisX = (0.5 - originX) * aspect;
    axisY = 0.5 - originY;
  }

  // Precompute iris ghost descriptors outside pixel loop
  const ghosts: {
    cx: number;
    cy: number;
    invRad: number;
    w: number;
    r: number;
    g: number;
    b: number;
  }[] = [];
  for (let i = 0; i < irisCount; i++) {
    const fi = i + 1;
    const t = (-0.35 + (2.15 + 0.35) * (fi / Math.max(1, irisCount))) * f.irisSpacing;
    const rSeed = hash11(fi * 17.3 + 4.1);
    const gRad = Math.max(0.005, (0.028 + rSeed * 0.075) * f.irisSize * scale);
    const ir = 0.5 + 0.5 * Math.cos(fi * 1.4);
    const ig = 0.5 + 0.5 * Math.cos(fi * 1.4 + 2.1);
    const ib = 0.5 + 0.5 * Math.cos(fi * 1.4 + 4.2);
    const dMix = dispersion * 0.85;
    ghosts.push({
      cx: originX * aspect + axisX * t,
      cy: originY + axisY * t,
      invRad: 1 / gRad,
      w: 0.35 + rSeed * 0.45,
      r: baseR + (ir - baseR) * dMix,
      g: baseG + (ig - baseG) * dMix,
      b: baseB + (ib - baseB) * dMix,
    });
  }

  const blendIdx =
    f.blendMode === 'screen'
      ? 0
      : f.blendMode === 'normal'
      ? 1
      : f.blendMode === 'color-dodge'
      ? 2
      : 3;
  const anamColR = baseR + (0.45 - baseR) * 0.45;
  const anamColG = baseG + (0.78 - baseG) * 0.45;
  const anamColB = baseB + (1.0 - baseB) * 0.45;
  const multExp = intensity * exposure;

  for (let y = 0; y < h; y++) {
    const ny = (offY + (y + 0.5) * sy) / docH;
    const py = ny - originY;
    for (let x = 0; x < w; x++) {
      const nx = (offX + (x + 0.5) * sx) / docW;
      const px = (nx - originX) * aspect;
      const d = Math.hypot(px, py) / scale;

      const core = Math.exp(-d * 22) * 1.45 + Math.exp(-d * 6.5) * 0.52;
      const halo = Math.pow(Math.max(0, 1 - d * 1.55), 3) * 0.28 + Math.exp(-d * 2.6 * softPow) * 0.35;
      const ringGlow = Math.exp(-Math.abs(d - 0.19) * ringDecay) * 0.38;

      const rbx = (px * ca + py * sa) / scale;
      const rby = (-px * sa + py * ca) / scale;
      const anamorphic =
        anamStrength > 0.001
          ? Math.exp(-Math.abs(rby) * streakYDecay) * Math.exp(-Math.abs(rbx) / anamWidth) * anamStrength * 0.9
          : 0;

      let starVal = 0;
      if (f.starburstRays >= 2 && starStrength > 0.001) {
        const ang = Math.atan2(rby, rbx);
        const rays = Math.pow(Math.abs(Math.cos(ang * starRaysHalf)), starPow);
        starVal = rays * Math.exp(-d * 4.2) * starStrength * 0.85;
      }

      const scalarSum = core + halo + ringGlow + starVal;
      let flR =
        baseR * scalarSum +
        Math.exp(-Math.abs(d - 0.195) * 32) * dispersion * 0.35 +
        anamColR * anamorphic;
      let flG =
        baseG * scalarSum +
        Math.exp(-Math.abs(d - 0.188) * 32) * dispersion * 0.35 +
        anamColG * anamorphic;
      let flB =
        baseB * scalarSum +
        Math.exp(-Math.abs(d - 0.18) * 32) * dispersion * 0.35 +
        anamColB * anamorphic;

      const gx = nx * aspect;
      for (let gi = 0; gi < ghosts.length; gi++) {
        const gItem = ghosts[gi];
        const gd = Math.hypot(gx - gItem.cx, ny - gItem.cy) * gItem.invRad;
        if (gd > 1.06) continue;
        const disk = smoothstep(1.05, 0.85 - softness * 0.35, gd);
        const rim = smoothstep(0.65, 0.94, gd) * smoothstep(1.04, 0.92, gd);
        const shape = (disk * 0.24 + rim * 0.55) * gItem.w;
        flR += gItem.r * shape;
        flG += gItem.g * shape;
        flB += gItem.b * shape;
      }

      flR *= multExp;
      flG *= multExp;
      flB *= multExp;
      const fsR = clamp01(flR / (1 + flR * 0.32));
      const fsG = clamp01(flG / (1 + flG * 0.32));
      const fsB = clamp01(flB / (1 + flB * 0.32));
      const flareLum = clamp01(Math.max(fsR, fsG, fsB) * 1.25);

      const p = (y * w + x) * 4;
      const origA = src[p + 3] / 255;
      const outA = Math.max(origA, flareLum * opacity);

      if (outA <= 0.0005) {
        out[p] = 0;
        out[p + 1] = 0;
        out[p + 2] = 0;
        out[p + 3] = 0;
        continue;
      }

      if (origA > 0.0005) {
        const cr = src[p] / 255;
        const cg = src[p + 1] / 255;
        const cb = src[p + 2] / 255;
        let blR = fsR;
        let blG = fsG;
        let blB = fsB;
        if (blendIdx === 0) {
          blR = blendScreenCh(cr, fsR);
          blG = blendScreenCh(cg, fsG);
          blB = blendScreenCh(cb, fsB);
        } else if (blendIdx === 2) {
          blR = blendColorDodgeCh(cr, fsR * 0.92);
          blG = blendColorDodgeCh(cg, fsG * 0.92);
          blB = blendColorDodgeCh(cb, fsB * 0.92);
        } else if (blendIdx === 3) {
          blR = Math.max(cr, fsR);
          blG = Math.max(cg, fsG);
          blB = Math.max(cb, fsB);
        } else {
          blR = cr + (fsR - cr) * flareLum;
          blG = cg + (fsG - cg) * flareLum;
          blB = cb + (fsB - cb) * flareLum;
        }
        out[p] = clampByte((cr + (blR - cr) * opacity) * 255);
        out[p + 1] = clampByte((cg + (blG - cg) * opacity) * 255);
        out[p + 2] = clampByte((cb + (blB - cb) * opacity) * 255);
        out[p + 3] = clampByte(outA * 255);
      } else {
        out[p] = clampByte(fsR * 255);
        out[p + 1] = clampByte(fsG * 255);
        out[p + 2] = clampByte(fsB * 255);
        out[p + 3] = clampByte(outA * 255);
      }
    }
  }
  return out;
}

// 4. Glow / Neon
function runNeonGlowCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  f: NeonGlowData,
  coord?: FilterCoordContext
): Uint8ClampedArray {
  const intensity = f.intensity / 100;
  const opacity = clamp01(f.opacity / 100);
  if (intensity <= 0.001 || opacity <= 0.001) return new Uint8ClampedArray(src);

  const { invSx, invSy } = getCoordScale(coord, w, h);
  const pxScale = (invSx + invSy) * 0.5;
  const premul = toPremulFloat(src);

  const sourceMode = f.sourceMode === 'silhouette' ? 0 : f.sourceMode === 'luminance' ? 1 : 2;
  const thresh = clamp01(f.threshold / 100);

  // Build glow source mask (alpha silhouette or luminance-weighted alpha)
  const srcGlow = new Float32Array(premul.length);
  for (let i = 0; i < premul.length; i += 4) {
    const a = premul[i + 3];
    let wMask = a;
    if (sourceMode !== 0 && a > 0.001) {
      const lum = (0.2126 * premul[i] + 0.7152 * premul[i + 1] + 0.0722 * premul[i + 2]) / a;
      const lumW = smoothstep(Math.max(0, thresh - 0.15), Math.min(1, thresh + 0.15), lum);
      wMask = sourceMode === 1 ? a * lumW : a * (0.45 + 0.55 * lumW);
    }
    srcGlow[i + 3] = wMask;
  }

  const outerBlur = separableGaussianPremul(srcGlow, w, h, Math.max(0.5, f.outerRadius * pxScale), 'transparent', 'balanced');
  const innerBlur =
    f.innerRadius > 0.3
      ? separableGaussianPremul(srcGlow, w, h, Math.max(0.5, f.innerRadius * pxScale), 'clamp', 'balanced')
      : srcGlow;

  const spread = clamp01(f.spread / 100);
  const softness = clamp01(f.softness / 100);
  const choke = 1 + (2.8 - 1) * spread;
  const softPow = 1.35 + (0.65 - 1.35) * softness;
  const c1 = hexToRgba(f.color);
  const c2 = hexToRgba(f.secondaryColor);
  const c1r = c1.r / 255;
  const c1g = c1.g / 255;
  const c1b = c1.b / 255;
  const c2r = c2.r / 255;
  const c2g = c2.g / 255;
  const c2b = c2.b / 255;
  const blendIdx =
    f.blendMode === 'screen'
      ? 0
      : f.blendMode === 'normal'
      ? 1
      : f.blendMode === 'color-dodge'
      ? 2
      : 3;

  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const origA = premul[i + 3];
    const outerRaw = outerBlur[i + 3];
    const innerInvRaw = innerBlur[i + 3];

    const outerField = Math.pow(clamp01(outerRaw * choke), softPow);
    let innerField = origA * Math.pow(clamp01((1 - innerInvRaw) * (1.2 + spread * 1.4)), softPow);
    if (sourceMode === 1 && origA > 0.001) {
      const lum = (0.2126 * premul[i] + 0.7152 * premul[i + 1] + 0.0722 * premul[i + 2]) / origA;
      innerField *= smoothstep(Math.max(0, thresh - 0.15), Math.min(1, thresh + 0.15), lum);
    }

    const totalGlow = Math.min(1.8, Math.max(0, (outerField * (1 - origA * 0.45) + innerField * 0.9) * intensity));
    const coreMix = clamp01(Math.pow(totalGlow, 1.6) * 0.75 + innerField * 0.5);
    const glowColR = c1r + (c2r - c1r) * coreMix;
    const glowColG = c1g + (c2g - c1g) * coreMix;
    const glowColB = c1b + (c2b - c1b) * coreMix;

    if (f.knockoutCore) {
      const edgeMask = clamp01(outerField * (1 - origA * 0.82) + innerField * 1.1) * opacity;
      const koA = clamp01(edgeMask * intensity);
      out[i] = clampByte(glowColR * 255);
      out[i + 1] = clampByte(glowColG * 255);
      out[i + 2] = clampByte(glowColB * 255);
      out[i + 3] = clampByte(koA * 255);
      continue;
    }

    const gsR = clamp01(glowColR * totalGlow);
    const gsG = clamp01(glowColG * totalGlow);
    const gsB = clamp01(glowColB * totalGlow);
    const glowAlpha = clamp01(totalGlow * 0.85);
    const outA = Math.max(origA, glowAlpha * opacity);

    if (outA <= 0.0005) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
      continue;
    }

    if (origA > 0.0005) {
      const cr = src[i] / 255;
      const cg = src[i + 1] / 255;
      const cb = src[i + 2] / 255;
      let compR = gsR;
      let compG = gsG;
      let compB = gsB;
      if (blendIdx === 0) {
        compR = blendScreenCh(cr, gsR);
        compG = blendScreenCh(cg, gsG);
        compB = blendScreenCh(cb, gsB);
      } else if (blendIdx === 2) {
        compR = blendColorDodgeCh(cr, gsR * 0.9);
        compG = blendColorDodgeCh(cg, gsG * 0.9);
        compB = blendColorDodgeCh(cb, gsB * 0.9);
      } else if (blendIdx === 3) {
        compR = Math.max(cr, gsR);
        compG = Math.max(cg, gsG);
        compB = Math.max(cb, gsB);
      } else {
        compR = cr + (gsR - cr) * glowAlpha;
        compG = cg + (gsG - cg) * glowAlpha;
        compB = cb + (gsB - cb) * glowAlpha;
      }
      out[i] = clampByte((cr + (compR - cr) * opacity) * 255);
      out[i + 1] = clampByte((cg + (compG - cg) * opacity) * 255);
      out[i + 2] = clampByte((cb + (compB - cb) * opacity) * 255);
      out[i + 3] = clampByte(outA * 255);
    } else {
      out[i] = clampByte(gsR * 255);
      out[i + 1] = clampByte(gsG * 255);
      out[i + 2] = clampByte(gsB * 255);
      out[i + 3] = clampByte(outA * 255);
    }
  }
  return out;
}

// 5. Vignette
function runVignetteCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  f: VignetteData,
  coord?: FilterCoordContext
): Uint8ClampedArray {
  const intensity = clamp01(f.intensity / 100);
  if (intensity <= 0.001) return new Uint8ClampedArray(src);

  const out = new Uint8ClampedArray(src.length);
  const { docW, docH, offX, offY, sx, sy } = getCoordScale(coord, w, h);
  const aspect = docW / docH;
  const roundness = Math.max(-1, Math.min(1, f.roundness / 100));
  const pExp = Math.abs(roundness) < 0.01 ? 2 : 4.2 + (1.5 - 4.2) * clamp01((roundness + 1) * 0.5);
  const innerR = (f.radius / 100) * 0.65;
  const outerR = innerR + Math.max(0.05, (f.softness / 100) * 0.95);
  const vc = hexToRgba(f.color);
  const vcR = vc.r / 255;
  const vcG = vc.g / 255;
  const vcB = vc.b / 255;
  const modeIdx = f.mode === 'darken' ? 0 : f.mode === 'lighten' ? 1 : 2;

  for (let y = 0; y < h; y++) {
    const ny = (offY + (y + 0.5) * sy) / docH;
    let dy = (ny - f.centerY) * 2;
    if (f.respectAspectRatio && aspect < 1) dy /= Math.max(0.01, aspect);

    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const a = src[p + 3];
      if (a === 0) {
        out[p] = 0;
        out[p + 1] = 0;
        out[p + 2] = 0;
        out[p + 3] = 0;
        continue;
      }

      const nx = (offX + (x + 0.5) * sx) / docW;
      let dx = (nx - f.centerX) * 2;
      if (f.respectAspectRatio && aspect >= 1) dx *= aspect;

      const dist = pExp === 2 ? Math.hypot(dx, dy) : Math.pow(Math.pow(Math.abs(dx), pExp) + Math.pow(Math.abs(dy), pExp), 1 / pExp);
      const vig = smoothstep(innerR, outerR, dist) * intensity;

      const r = src[p] / 255;
      const g = src[p + 1] / 255;
      const b = src[p + 2] / 255;

      let resR = r;
      let resG = g;
      let resB = b;
      if (modeIdx === 0) {
        resR = r + (r * vcR - r) * vig;
        resG = g + (g * vcG - g) * vig;
        resB = b + (b * vcB - b) * vig;
      } else if (modeIdx === 1) {
        resR = r + (1 - (1 - r) * (1 - vcR) - r) * vig;
        resG = g + (1 - (1 - g) * (1 - vcG) - g) * vig;
        resB = b + (1 - (1 - b) * (1 - vcB) - b) * vig;
      } else {
        resR = r + (vcR - r) * vig;
        resG = g + (vcG - g) * vig;
        resB = b + (vcB - b) * vig;
      }

      out[p] = clampByte(resR * 255);
      out[p + 1] = clampByte(resG * 255);
      out[p + 2] = clampByte(resB * 255);
      out[p + 3] = a;
    }
  }
  return out;
}

// 6. Duotone / Tritone
function runDuotoneTritoneCpu(
  src: Uint8ClampedArray,
  f: DuotoneTritoneData
): Uint8ClampedArray {
  const mix = clamp01(f.mix / 100);
  if (mix <= 0.001) return new Uint8ClampedArray(src);

  const sRgba = hexToRgba(f.shadowColor);
  const mRgba = hexToRgba(f.midtoneColor);
  const hRgba = hexToRgba(f.highlightColor);

  const sSrgb: [number, number, number] = [sRgba.r / 255, sRgba.g / 255, sRgba.b / 255];
  const mSrgb: [number, number, number] = [mRgba.r / 255, mRgba.g / 255, mRgba.b / 255];
  const hSrgb: [number, number, number] = [hRgba.r / 255, hRgba.g / 255, hRgba.b / 255];

  const useOklab = f.interpolation === 'oklab';
  const sLab = useOklab ? linearSrgbToOklab(srgbToLinear(sSrgb[0]), srgbToLinear(sSrgb[1]), srgbToLinear(sSrgb[2])) : sSrgb;
  const mLab = useOklab ? linearSrgbToOklab(srgbToLinear(mSrgb[0]), srgbToLinear(mSrgb[1]), srgbToLinear(mSrgb[2])) : mSrgb;
  const hLab = useOklab ? linearSrgbToOklab(srgbToLinear(hSrgb[0]), srgbToLinear(hSrgb[1]), srgbToLinear(hSrgb[2])) : hSrgb;

  // Build 256-entry tonal ramp LUT for blistering speed on 4K images!
  const lutR = new Float32Array(256);
  const lutG = new Float32Array(256);
  const lutB = new Float32Array(256);
  const cSlope = 1 + (f.contrast / 100) * 1.4;
  const gamma = Math.pow(2, -(f.curveBias / 100) * 1.6);
  const midPos = Math.min(0.9, Math.max(0.1, f.midtonePosition));
  const isTritone = f.mode === 'tritone';

  const mixPair = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => {
    const c0 = a[0] + (b[0] - a[0]) * t;
    const c1 = a[1] + (b[1] - a[1]) * t;
    const c2 = a[2] + (b[2] - a[2]) * t;
    if (!useOklab) return [c0, c1, c2];
    const [lr, lg, lb] = oklabToLinearSrgb(c0, c1, c2);
    return [linearToSrgb(lr), linearToSrgb(lg), linearToSrgb(lb)];
  };

  for (let i = 0; i < 256; i++) {
    const lum = i / 255;
    const ct = clamp01((lum - 0.5) * cSlope + 0.5);
    const t = Math.pow(ct, gamma);
    const [mr, mg, mb] = !isTritone
      ? mixPair(sLab, hLab, t)
      : t <= midPos
      ? mixPair(sLab, mLab, t / Math.max(0.05, midPos))
      : mixPair(mLab, hLab, (t - midPos) / Math.max(0.05, 1 - midPos));
    lutR[i] = clamp01(mr);
    lutG[i] = clamp01(mg);
    lutB[i] = clamp01(mb);
  }

  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i < src.length; i += 4) {
    const a = src[i + 3];
    if (a === 0) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
      out[i + 3] = 0;
      continue;
    }
    const r = src[i] / 255;
    const g = src[i + 1] / 255;
    const b = src[i + 2] / 255;
    const lumIdx = Math.min(255, Math.max(0, Math.round((0.2126 * r + 0.7152 * g + 0.0722 * b) * 255)));
    out[i] = clampByte((r + (lutR[lumIdx] - r) * mix) * 255);
    out[i + 1] = clampByte((g + (lutG[lumIdx] - g) * mix) * 255);
    out[i + 2] = clampByte((b + (lutB[lumIdx] - b) * mix) * 255);
    out[i + 3] = a;
  }
  return out;
}

// 7. RGB Glitch
function runRgbGlitchCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  f: RgbGlitchData,
  coord?: FilterCoordContext
): Uint8ClampedArray {
  const amount = clamp01(f.amount / 100);
  const mix = clamp01(f.mix / 100);
  if (amount <= 0.001 || mix <= 0.001) return new Uint8ClampedArray(src);

  const premul = toPremulFloat(src);
  const out = new Uint8ClampedArray(src.length);
  const { offX, offY, sx, sy, invSx, invSy } = getCoordScale(coord, w, h);
  const seedS = fract(f.seed * 0.00191) * 89 + 3;
  const blockH = Math.max(2, f.blockSize * 0.45);
  const blockW = Math.max(4, f.blockSize * 1.6);
  const interf = clamp01(f.interferenceDensity / 100);
  const sliceDisp = f.sliceDisplacement;
  const rgbTear = f.rgbTear;
  const scanline = clamp01(f.scanlineIntensity / 100);
  const digNoise = clamp01(f.digitalNoise / 100);
  const vertGlitch = clamp01(f.verticalGlitch / 100);

  for (let y = 0; y < h; y++) {
    const docY = offY + (y + 0.5) * sy;
    const rowBand = Math.floor(docY / blockH);
    const sliceRnd = hash12(rowBand * 1.37, seedS + 13.7);
    const activeSlice = sliceRnd >= 1 - (0.18 + interf * 0.58) * amount ? 1 : 0;
    const sliceDx = (sliceRnd * 2 - 1) * sliceDisp * activeSlice * amount;
    const scan = 1 - scanline * 0.42 * (0.5 + 0.5 * Math.sin(docY * 1.5708));

    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const origA = premul[p + 3];
      const docX = offX + (x + 0.5) * sx;
      const colBand = Math.floor(docX / blockW);
      const blockRnd = hash12(colBand, rowBand + seedS);
      const activeBlock = blockRnd >= 1 - (0.12 + interf * 0.45) * amount ? 1 : 0;

      const dx = sliceDx + (blockRnd * 2 - 1) * sliceDisp * 0.55 * activeBlock * amount;
      const vertRnd = hash12(Math.floor(docX / Math.max(4, f.blockSize)), seedS + 29.1);
      const activeVert = vertRnd >= 1 - 0.35 * vertGlitch ? 1 : 0;
      const dy = activeVert * (vertRnd * 2 - 1) * sliceDisp * 0.45 * vertGlitch * amount;
      const tearPx = rgbTear * amount * (0.35 + activeSlice * 1.15 + activeBlock * 0.65);

      const sR = samplePremulFast(premul, w, h, x + (dx + tearPx) * invSx, y + dy * invSy, 'clamp');
      const sG = samplePremulFast(premul, w, h, x + dx * invSx, y + dy * invSy, 'clamp');
      const sB = samplePremulFast(premul, w, h, x + (dx - tearPx) * invSx, y + dy * invSy, 'clamp');

      const outA = Math.max(sG[3], Math.max(sR[3], sB[3]) * 0.85);
      if (outA <= 0.0005 && origA <= 0.0005) {
        out[p] = 0;
        out[p + 1] = 0;
        out[p + 2] = 0;
        out[p + 3] = 0;
        continue;
      }

      const oR = origA > 0.0005 ? clamp01(premul[p] / origA) : 0;
      const oG = origA > 0.0005 ? clamp01(premul[p + 1] / origA) : 0;
      const oB = origA > 0.0005 ? clamp01(premul[p + 2] / origA) : 0;

      let gR = (sR[3] > 0.0005 ? clamp01(sR[0] / sR[3]) : oR) * scan;
      let gG = (sG[3] > 0.0005 ? clamp01(sG[1] / sG[3]) : oG) * scan;
      let gB = (sB[3] > 0.0005 ? clamp01(sB[2] / sB[3]) : oB) * scan;

      if (activeBlock > 0.5 && hash12(colBand + 5, rowBand + seedS) > 0.72) {
        const tmp = gR;
        gR = gB;
        gB = gG;
        gG = tmp;
      }

      if (digNoise > 0.001) {
        const dn = hash12(Math.floor(docX * 0.5), Math.floor(docY * 0.5) + seedS * 3.1);
        if (dn >= 1 - 0.16 * digNoise * amount) {
          gR = gR + (hash12(docX + seedS, docY + seedS) - gR) * 0.75;
          gG = gG + (hash12(docX + seedS + 9.1, docY + seedS + 9.1) - gG) * 0.75;
          gB = gB + (hash12(docX + seedS + 21.7, docY + seedS + 21.7) - gB) * 0.75;
        }
      }

      const fR = oR + (clamp01(gR) - oR) * mix;
      const fG = oG + (clamp01(gG) - oG) * mix;
      const fB = oB + (clamp01(gB) - oB) * mix;
      const fA = origA + (outA - origA) * mix;

      out[p] = clampByte(fR * 255);
      out[p + 1] = clampByte(fG * 255);
      out[p + 2] = clampByte(fB * 255);
      out[p + 3] = clampByte(fA * 255);
    }
  }
  return out;
}

// 8. Tilt-Shift (reuses separableGaussianPremul)
function runTiltShiftCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  f: TiltShiftData,
  coord?: FilterCoordContext
): Uint8ClampedArray {
  const { docW, docH, offX, offY, sx, sy, invSx, invSy } = getCoordScale(coord, w, h);
  const pxScale = (invSx + invSy) * 0.5;
  const premul = toPremulFloat(src);
  const blurR = f.blurRadius * pxScale;
  const halfBlur = blurR > 0.2 ? separableGaussianPremul(premul, w, h, blurR * 0.45, 'clamp', f.quality) : premul;
  const fullBlur = blurR > 0.2 ? separableGaussianPremul(premul, w, h, blurR, 'clamp', f.quality) : premul;

  const aspect = docW / docH;
  const angRad = (f.angle * Math.PI) / 180;
  const ax = -Math.sin(angRad) * aspect;
  const ay = Math.cos(angRad);
  const aLen = Math.hypot(ax, ay) || 1;
  const nAx = ax / aLen;
  const nAy = ay / aLen;

  const halfFocus = (f.focusWidth / 100) * 0.5;
  const soft = Math.max(0.02, f.transitionSoftness / 100);
  const satBoost = f.saturationBoost / 100;
  const conBoost = f.contrastBoost / 100;
  const isLinear = f.mode === 'linear';

  const out = new Uint8ClampedArray(src.length);
  for (let y = 0; y < h; y++) {
    const ny = (offY + (y + 0.5) * sy) / docH;
    const dy = ny - f.centerY;
    for (let x = 0; x < w; x++) {
      const nx = (offX + (x + 0.5) * sx) / docW;
      const dx = nx - f.centerX;
      const dist = isLinear ? Math.abs(dx * aspect * nAx + dy * nAy) * 1.4 : Math.hypot(dx * aspect, dy) * 1.4;
      const blurT = smoothstep(halfFocus, halfFocus + soft, dist);

      const p = (y * w + x) * 4;
      let r: number;
      let g: number;
      let b: number;
      let a: number;
      if (blurT < 0.5) {
        const k = blurT * 2;
        r = premul[p] + (halfBlur[p] - premul[p]) * k;
        g = premul[p + 1] + (halfBlur[p + 1] - premul[p + 1]) * k;
        b = premul[p + 2] + (halfBlur[p + 2] - premul[p + 2]) * k;
        a = premul[p + 3] + (halfBlur[p + 3] - premul[p + 3]) * k;
      } else {
        const k = (blurT - 0.5) * 2;
        r = halfBlur[p] + (fullBlur[p] - halfBlur[p]) * k;
        g = halfBlur[p + 1] + (fullBlur[p + 1] - halfBlur[p + 1]) * k;
        b = halfBlur[p + 2] + (fullBlur[p + 2] - halfBlur[p + 2]) * k;
        a = halfBlur[p + 3] + (fullBlur[p + 3] - halfBlur[p + 3]) * k;
      }

      if (a <= 0.0005) {
        out[p] = 0;
        out[p + 1] = 0;
        out[p + 2] = 0;
        out[p + 3] = 0;
        continue;
      }

      let sr = clamp01(r / a);
      let sg = clamp01(g / a);
      let sb = clamp01(b / a);

      if (Math.abs(conBoost) > 0.001) {
        const k = 1 + conBoost;
        sr = clamp01((sr - 0.5) * k + 0.5);
        sg = clamp01((sg - 0.5) * k + 0.5);
        sb = clamp01((sb - 0.5) * k + 0.5);
      }
      if (Math.abs(satBoost) > 0.001) {
        const lum = 0.2126 * sr + 0.7152 * sg + 0.0722 * sb;
        const k = 1 + satBoost;
        sr = clamp01(lum + (sr - lum) * k);
        sg = clamp01(lum + (sg - lum) * k);
        sb = clamp01(lum + (sb - lum) * k);
      }

      out[p] = clampByte(sr * 255);
      out[p + 1] = clampByte(sg * 255);
      out[p + 2] = clampByte(sb * 255);
      out[p + 3] = clampByte(a * 255);
    }
  }
  return out;
}

// 9. Prism / Dispersion
const PRISM_WEIGHTS: readonly [number, number, number][] = [
  [1.0, 0.15, 0.05],
  [0.75, 0.85, 0.1],
  [0.15, 1.0, 0.35],
  [0.1, 0.75, 0.95],
  [0.35, 0.15, 1.0],
];

function runPrismDispersionCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  f: PrismDispersionData,
  coord?: FilterCoordContext
): Uint8ClampedArray {
  const mix = clamp01(f.mix / 100);
  if (f.strength <= 0.05 || mix <= 0.001) return new Uint8ClampedArray(src);

  const premul = toPremulFloat(src);
  const out = new Uint8ClampedArray(src.length);
  const { docW, docH, offX, offY, sx, sy, invSx, invSy } = getCoordScale(coord, w, h);
  const aspect = docW / docH;
  const angRad = (f.angle * Math.PI) / 180;
  const ca = Math.cos(angRad);
  const sa = Math.sin(angRad);
  const dispersion = clamp01(f.dispersion / 100);
  const softness = clamp01(f.softness / 100);
  const facets = Math.max(2, f.facetCount);
  const modeIdx = f.mode === 'linear-facets' ? 0 : f.mode === 'radial-crystal' ? 1 : 2;
  const tau = Math.PI * 2;

  for (let y = 0; y < h; y++) {
    const ny = (offY + (y + 0.5) * sy) / docH;
    const dy = ny - f.centerY;
    for (let x = 0; x < w; x++) {
      const nx = (offX + (x + 0.5) * sx) / docW;
      const dx = (nx - f.centerX) * aspect;
      const rdx = dx * ca + dy * sa;
      const rdy = -dx * sa + dy * ca;

      let refX = 0;
      let refY = 0;
      let wave = 0;

      if (modeIdx === 0) {
        const phase = rdx * facets * 2.2;
        const fIdx = Math.floor(phase);
        const fFrac = phase - fIdx;
        const softEdge =
          smoothstep(0, 0.15 + softness * 0.35, fFrac) * smoothstep(1, 0.85 - softness * 0.35, fFrac);
        const saw = (fFrac - 0.5) * 2 * (1 + (softEdge - 1) * 0.6);
        const alt = ((fIdx % 2) + 2) % 2 < 0.5 ? 1 : -1;
        refX = ca * alt - sa * 0.35;
        refY = sa * alt + ca * 0.35;
        wave = saw * alt + 0.35 * alt;
      } else if (modeIdx === 1) {
        const ang = Math.atan2(rdy, rdx);
        const sector = tau / facets;
        const fIdx = Math.floor(ang / sector);
        const localAng = ((ang % sector) + sector) % sector - sector * 0.5;
        const r = Math.hypot(dx, dy);
        const crystalMask = smoothstep(0.04, 0.25 + softness * 0.3, r);
        const rx = Math.cos(fIdx * sector + angRad) + 0.0001;
        const ry = Math.sin(fIdx * sector + angRad) + 0.0001;
        const rl = Math.hypot(rx, ry);
        refX = rx / rl;
        refY = ry / rl;
        wave = Math.sin(localAng * facets * 0.5) * crystalMask + crystalMask * 0.45;
      } else {
        const r = Math.hypot(dx, dy);
        const ang = Math.atan2(rdy, rdx);
        const period = tau / Math.max(3, facets);
        const kAng = Math.abs((((ang % period) + period) % period) - period * 0.5);
        const edgeMask = smoothstep(0.12, 0.72, r);
        const rx = Math.cos(kAng + angRad) + 0.0001;
        const ry = Math.sin(kAng + angRad) + 0.0001;
        const rl = Math.hypot(rx, ry);
        refX = rx / rl;
        refY = ry / rl;
        wave = edgeMask * (0.65 + 0.5 * Math.cos(r * facets * 6));
      }

      const baseShiftX = refX * f.strength * wave * invSx;
      const baseShiftY = refY * f.strength * wave * invSy;

      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;
      let wSumR = 0;
      let wSumG = 0;
      let wSumB = 0;

      for (let i = 0; i < 5; i++) {
        const fi = (i - 2) * 0.5;
        const specScale = 1 + fi * dispersion * 0.85;
        const [sr, sg, sb, saVal] = samplePremulFast(
          premul,
          w,
          h,
          x + baseShiftX * specScale,
          y + baseShiftY * specScale,
          'clamp'
        );
        const [wR, wG, wB] = PRISM_WEIGHTS[i];
        if (saVal > 0.0005) {
          accR += clamp01(sr / saVal) * wR * saVal;
          accG += clamp01(sg / saVal) * wG * saVal;
          accB += clamp01(sb / saVal) * wB * saVal;
        }
        accA += saVal;
        const saSafe = Math.max(0.001, saVal);
        wSumR += wR * saSafe;
        wSumG += wG * saSafe;
        wSumB += wB * saSafe;
      }

      const p = (y * w + x) * 4;
      const origA = premul[p + 3];
      const origR = origA > 0.0005 ? clamp01(premul[p] / origA) : 0;
      const origG = origA > 0.0005 ? clamp01(premul[p + 1] / origA) : 0;
      const origB = origA > 0.0005 ? clamp01(premul[p + 2] / origA) : 0;

      const resA = clamp01(accA / 5);
      const resR = wSumR > 0.001 ? clamp01(accR / wSumR) : 0;
      const resG = wSumG > 0.001 ? clamp01(accG / wSumG) : 0;
      const resB = wSumB > 0.001 ? clamp01(accB / wSumB) : 0;

      out[p] = clampByte((origR + (resR - origR) * mix) * 255);
      out[p + 1] = clampByte((origG + (resG - origG) * mix) * 255);
      out[p + 2] = clampByte((origB + (resB - origB) * mix) * 255);
      out[p + 3] = clampByte((origA + (resA - origA) * mix) * 255);
    }
  }
  return out;
}

// 10. Bokeh / Lens Blur (True Optical Aperture Diaphragm Kernel, Never Gaussian Fallback)
function insideApertureCpu(
  dx: number,
  dy: number,
  shape: BokehApertureShape,
  rotRad: number,
  curvature: number
): boolean {
  const ca = Math.cos(rotRad);
  const sa = Math.sin(rotRad);
  const px = dx * ca + dy * sa;
  const py = -dx * sa + dy * ca;
  const r = Math.hypot(px, py);
  if (r < 0.001) return true;
  const ang = Math.atan2(py, px);

  if (shape === 'circle') {
    return r <= 1.0;
  }
  if (shape === 'hexagon' || shape === 'octagon') {
    const sides = shape === 'hexagon' ? 6 : 8;
    const seg = (Math.PI * 2) / sides;
    const a = ((((ang + seg * 0.5) % seg) + seg) % seg) - seg * 0.5;
    const poly = Math.cos(seg * 0.5) / Math.max(0.25, Math.cos(a));
    return r <= poly + (1 - poly) * curvature * 0.85;
  }
  if (shape === 'anamorphic') {
    return Math.hypot(px * 1.75, py * 0.82) <= 1.0;
  }
  if (shape === 'heart') {
    const hx = px * 1.2;
    const hy = -py * 1.2 + 0.15;
    const a = hx * hx + hy * hy - 0.65;
    return a * a * a - hx * hx * hy * hy * hy * 1.8 <= 0;
  }
  // Star
  const seg = (Math.PI * 2) / 5;
  const a = Math.abs(((((ang + seg * 0.5) % seg) + seg) % seg) - seg * 0.5);
  const starLimit = 0.48 + (1.0 - 0.48) * Math.pow(Math.max(0, Math.cos(a * 2.5)), 1.6);
  return r <= starLimit + (1 - starLimit) * curvature * 0.45;
}

function buildApertureKernelOffsets(
  shape: BokehApertureShape,
  rotDeg: number,
  curvaturePct: number,
  tapCount: number
): Float32Array {
  const rotRad = (rotDeg * Math.PI) / 180;
  const curvature = clamp01(curvaturePct / 100);
  const GOLDEN_ANGLE = 2.39996323;
  const valid: number[] = [];
  for (let i = 0; i < tapCount; i++) {
    const rNorm = Math.sqrt((i + 0.5) / tapCount);
    const theta = i * GOLDEN_ANGLE;
    const dx = Math.cos(theta) * rNorm;
    const dy = Math.sin(theta) * rNorm;
    if (insideApertureCpu(dx, dy, shape, rotRad, curvature)) {
      valid.push(dx, dy);
    }
  }
  return new Float32Array(valid);
}

function runBokehBlurCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  f: BokehBlurData,
  coord?: FilterCoordContext,
  extra?: CpuFilterExtraOptions
): Uint8ClampedArray {
  const { docW, docH, offX, offY, sx, sy, invSx, invSy } = getCoordScale(coord, w, h);
  const pxScale = (invSx + invSy) * 0.5;
  const effMaxR = f.radius * pxScale;
  if (effMaxR <= 0.35) return new Uint8ClampedArray(src);

  const tapCount = f.quality === 'fast' ? 24 : f.quality === 'balanced' ? 44 : 64;
  const offsets = buildApertureKernelOffsets(f.apertureShape, f.bladeRotation, f.bladeCurvature, tapCount);
  if (offsets.length === 0) return new Uint8ClampedArray(src);

  const premul = toPremulFloat(src);

  // Depth map lookup if depthSource === 'layer'
  let depthBuf: Uint8ClampedArray | null = null;
  let depthW = 0;
  let depthH = 0;
  if (f.depthSource === 'layer' && f.sourceLayerId && extra?.layerResolver) {
    const depSrc = extra.layerResolver(f.sourceLayerId);
    if (depSrc && depSrc.rgba.length >= depSrc.width * depSrc.height * 4) {
      depthBuf = depSrc.rgba;
      depthW = depSrc.width;
      depthH = depSrc.height;
    }
  }

  // Fast 2x downsample path when radius is very large and quality != 'high'
  const useDownsample = f.quality !== 'high' && effMaxR >= 18 && w >= 64 && h >= 64;
  const workW = useDownsample ? Math.max(1, Math.floor(w * 0.5)) : w;
  const workH = useDownsample ? Math.max(1, Math.floor(h * 0.5)) : h;
  let sampleBuf = premul;
  let sampleRadiusScale = 1;
  if (useDownsample) {
    const ds = new Float32Array(workW * workH * 4);
    for (let dy = 0; dy < workH; dy++) {
      const sy0 = Math.min(h - 1, dy * 2);
      const sy1 = Math.min(h - 1, dy * 2 + 1);
      for (let dx = 0; dx < workW; dx++) {
        const sx0 = Math.min(w - 1, dx * 2);
        const sx1 = Math.min(w - 1, dx * 2 + 1);
        const p00 = (sy0 * w + sx0) * 4;
        const p10 = (sy0 * w + sx1) * 4;
        const p01 = (sy1 * w + sx0) * 4;
        const p11 = (sy1 * w + sx1) * 4;
        const dp = (dy * workW + dx) * 4;
        ds[dp] = (premul[p00] + premul[p10] + premul[p01] + premul[p11]) * 0.25;
        ds[dp + 1] = (premul[p00 + 1] + premul[p10 + 1] + premul[p01 + 1] + premul[p11 + 1]) * 0.25;
        ds[dp + 2] = (premul[p00 + 2] + premul[p10 + 2] + premul[p01 + 2] + premul[p11 + 2]) * 0.25;
        ds[dp + 3] = (premul[p00 + 3] + premul[p10 + 3] + premul[p01 + 3] + premul[p11 + 3]) * 0.25;
      }
    }
    sampleBuf = ds;
    sampleRadiusScale = 0.5;
  }

  // Precompute per-pixel luminance for sampleBuf so inner loop never divides by alpha twice
  const sampleLum = new Float32Array(workW * workH);
  for (let i = 0, n = workW * workH; i < n; i++) {
    const p = i * 4;
    const sa = sampleBuf[p + 3];
    if (sa > 0.001) {
      sampleLum[i] = (0.2126 * sampleBuf[p] + 0.7152 * sampleBuf[p + 1] + 0.0722 * sampleBuf[p + 2]) / sa;
    }
  }

  const hlBoost = f.highlightBoost / 100;
  const hlThresh = clamp01(f.highlightThreshold / 100);
  const hlDenom = Math.max(0.05, 1 - hlThresh);
  const occStrength = clamp01(f.edgeOcclusion / 100);
  const focalDist = clamp01(f.focalDistance / 100);
  const focalRange = Math.max(0.05, f.focalRange / 100);
  const focusRadius = Math.max(0.05, f.focusRadius / 100);
  const aspect = docW / docH;

  const out = new Uint8ClampedArray(src.length);
  for (let y = 0; y < h; y++) {
    const ny = (offY + (y + 0.5) * sy) / docH;
    const sampleBaseY = useDownsample ? (y + 0.5) * 0.5 - 0.5 : y;

    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const cA = premul[p + 3];

      let coc = 1;
      if (f.depthSource === 'layer' && depthBuf) {
        const dx = Math.min(depthW - 1, Math.max(0, Math.round((x / Math.max(1, w - 1)) * (depthW - 1))));
        const dy = Math.min(depthH - 1, Math.max(0, Math.round((y / Math.max(1, h - 1)) * (depthH - 1))));
        const dp = (dy * depthW + dx) * 4;
        const da = depthBuf[dp + 3] / 255;
        let depthVal = da > 0.001 ? (0.299 * depthBuf[dp] + 0.587 * depthBuf[dp + 1] + 0.114 * depthBuf[dp + 2]) / 255 : 0;
        if (f.invertDepth) depthVal = 1 - depthVal;
        coc = smoothstep(focalRange * 0.2, focalRange, Math.abs(depthVal - focalDist));
      } else if (f.depthSource === 'focal-mask') {
        const nx = (offX + (x + 0.5) * sx) / docW;
        const dist = Math.hypot((nx - f.focusCenterX) * aspect, ny - f.focusCenterY);
        let dVal = Math.min(2, dist / focusRadius);
        if (f.invertDepth) dVal = Math.max(0, 1.5 - dVal);
        coc = smoothstep(0.35, 0.35 + Math.max(0.08, focalRange), dVal);
      }

      const effR = effMaxR * coc;
      if (effR <= 0.35) {
        out[p] = src[p];
        out[p + 1] = src[p + 1];
        out[p + 2] = src[p + 2];
        out[p + 3] = src[p + 3];
        continue;
      }

      const centerLum = cA > 0.001 ? (0.2126 * premul[p] + 0.7152 * premul[p + 1] + 0.0722 * premul[p + 2]) / cA : 0;
      const sampleBaseX = useDownsample ? (x + 0.5) * 0.5 - 0.5 : x;
      const radStep = effR * sampleRadiusScale;
      const occGate = cA >= 0.01 ? 1 : 0;

      let accR = 0;
      let accG = 0;
      let accB = 0;
      let accA = 0;
      let totalW = 0;
      let totalAlphaW = 0;

      for (let ti = 0; ti < offsets.length; ti += 2) {
        const sxPx = Math.min(workW - 1, Math.max(0, Math.round(sampleBaseX + offsets[ti] * radStep)));
        const syPx = Math.min(workH - 1, Math.max(0, Math.round(sampleBaseY + offsets[ti + 1] * radStep)));
        const idx = syPx * workW + sxPx;
        const sp = idx * 4;
        const sa = sampleBuf[sp + 3];
        const lum = sampleLum[idx];

        const excess = Math.max(0, lum - hlThresh) / hlDenom;
        const specW = 1 + hlBoost * excess * excess * 4;
        const lumDiff = Math.max(0, centerLum - lum);
        const occW = 1 - occStrength * 0.65 * lumDiff * occGate;
        const tapW = Math.max(0.05, specW * occW);

        accR += sampleBuf[sp] * tapW;
        accG += sampleBuf[sp + 1] * tapW;
        accB += sampleBuf[sp + 2] * tapW;
        accA += sa * tapW;
        totalW += tapW * Math.max(0.0001, sa);
        totalAlphaW += tapW;
      }

      if (totalAlphaW <= 0.0001) {
        out[p] = src[p];
        out[p + 1] = src[p + 1];
        out[p + 2] = src[p + 2];
        out[p + 3] = src[p + 3];
        continue;
      }

      const outA = clamp01(accA / totalAlphaW);
      if (outA <= 0.0005 || totalW <= 0.0001) {
        out[p] = 0;
        out[p + 1] = 0;
        out[p + 2] = 0;
        out[p + 3] = clampByte(outA * 255);
      } else {
        out[p] = clampByte((accR / totalW) * 255);
        out[p + 1] = clampByte((accG / totalW) * 255);
        out[p + 2] = clampByte((accB / totalW) * 255);
        out[p + 3] = clampByte(outA * 255);
      }
    }
  }

  return out;
}

// 11. Glassmorphism (True Backdrop Sampling + Refraction + Frost + Rim + Specular + Shadow)
function runGlassmorphismCpu(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  f: GlassmorphismData,
  coord?: FilterCoordContext,
  extra?: CpuFilterExtraOptions
): Uint8ClampedArray {
  const { offX, offY, sx, sy, invSx, invSy } = getCoordScale(coord, w, h);
  const pxScale = (invSx + invSy) * 0.5;
  const shapePremul = toPremulFloat(src);

  let blurredBg: Float32Array;
  if (extra?.backdropRgba && extra.backdropRgba.length === src.length) {
    const bgPremul = toPremulFloat(extra.backdropRgba);
    blurredBg =
      f.blurRadius > 0.2
        ? separableGaussianPremul(bgPremul, w, h, f.blurRadius * pxScale, 'clamp', 'balanced')
        : bgPremul;
  } else {
    blurredBg = new Float32Array(src.length);
  }

  let shadowAlphaBuf: Float32Array | null = null;
  if (f.shadowEnabled && f.shadowOpacity > 0.5) {
    const offShadY = Math.round(f.shadowOffsetY * invSy);
    const shifted = new Float32Array(src.length);
    for (let y = 0; y < h; y++) {
      const sySrc = y - offShadY;
      if (sySrc < 0 || sySrc >= h) continue;
      for (let x = 0; x < w; x++) {
        shifted[(y * w + x) * 4 + 3] = shapePremul[(sySrc * w + x) * 4 + 3];
      }
    }
    const shBlur =
      f.shadowBlur > 0.2
        ? separableGaussianPremul(shifted, w, h, f.shadowBlur * pxScale, 'transparent', 'balanced')
        : shifted;
    shadowAlphaBuf = shBlur;
  }

  const bevelR = Math.max(1, f.edgeBevel * pxScale);
  const rimPx = Math.max(0.5, f.rimWidth * pxScale);
  const refraction = clamp01(f.refraction / 100);
  const saturation = f.saturation / 100;
  const brightness = f.brightness / 100;
  const tint = hexToRgba(f.tintColor);
  const tintR = tint.r / 255;
  const tintG = tint.g / 255;
  const tintB = tint.b / 255;
  const tintOpacity = clamp01(f.tintOpacity / 100);
  const frost = clamp01(f.frostedGrain / 100);
  const rimIntensity = clamp01(f.rimIntensity / 100);
  const rimCol = hexToRgba(f.rimColor);
  const rimR = rimCol.r / 255;
  const rimG = rimCol.g / 255;
  const rimB = rimCol.b / 255;
  const specRad = (f.specularAngle * Math.PI) / 180;
  const specDx = Math.cos(specRad);
  const specDy = Math.sin(specRad);
  const specIntensity = clamp01(f.specularIntensity / 100);
  const shOpacity = clamp01(f.shadowOpacity / 100);

  const sampleShapeAlpha = (fx: number, fy: number): number => {
    const ix = Math.min(w - 1, Math.max(0, Math.round(fx)));
    const iy = Math.min(h - 1, Math.max(0, Math.round(fy)));
    return shapePremul[(iy * w + ix) * 4 + 3];
  };

  const out = new Uint8ClampedArray(src.length);
  for (let y = 0; y < h; y++) {
    const vUvY = (y + 0.5) / h;
    const docY = offY + (y + 0.5) * sy;

    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4;
      const shapeA = shapePremul[p + 3];

      if (shapeA <= 0.001) {
        if (shadowAlphaBuf) {
          const shA = clamp01(shadowAlphaBuf[p + 3] * shOpacity);
          out[p] = 0;
          out[p + 1] = 0;
          out[p + 2] = 0;
          out[p + 3] = clampByte(shA * 255);
        } else {
          out[p] = 0;
          out[p + 1] = 0;
          out[p + 2] = 0;
          out[p + 3] = 0;
        }
        continue;
      }

      const vUvX = (x + 0.5) / w;
      const docX = offX + (x + 0.5) * sx;

      const aL = sampleShapeAlpha(x - bevelR * 0.5, y);
      const aR = sampleShapeAlpha(x + bevelR * 0.5, y);
      const aU = sampleShapeAlpha(x, y - bevelR * 0.5);
      const aD = sampleShapeAlpha(x, y + bevelR * 0.5);

      const gx = aL - aR;
      const gy = aU - aD;
      const gLen = Math.hypot(gx, gy);
      const edgeBand = clamp01(gLen * 1.8) * shapeA;

      const mjX = (hash12(docX, docY) - 0.5) * frost * 3.5;
      const mjY = (hash12(docX + 17.1, docY + 31.7) - 0.5) * frost * 3.5;
      const refOffX = gx * (refraction * bevelR * 1.45) + mjX;
      const refOffY = gy * (refraction * bevelR * 1.45) + mjY;

      const [bgR, bgG, bgB, bgA] = samplePremulFast(blurredBg, w, h, x + refOffX, y + refOffY, 'clamp');
      const hasBg = clamp01(bgA);
      const rawBgR = bgA > 0.001 ? clamp01(bgR / bgA) : tintR;
      const rawBgG = bgA > 0.001 ? clamp01(bgG / bgA) : tintG;
      const rawBgB = bgA > 0.001 ? clamp01(bgB / bgA) : tintB;
      const ambR = 0.94 + (tintR - 0.94) * 0.45;
      const ambG = 0.97 + (tintG - 0.97) * 0.45;
      const ambB = 1.0 + (tintB - 1.0) * 0.45;
      const sbR = ambR + (rawBgR - ambR) * hasBg;
      const sbG = ambG + (rawBgG - ambG) * hasBg;
      const sbB = ambB + (rawBgB - ambB) * hasBg;

      const luma = 0.2126 * sbR + 0.7152 * sbG + 0.0722 * sbB;
      let colR = clamp01(luma + (sbR - luma) * saturation + brightness);
      let colG = clamp01(luma + (sbG - luma) * saturation + brightness);
      let colB = clamp01(luma + (sbB - luma) * saturation + brightness);

      colR += (tintR - colR) * tintOpacity;
      colG += (tintG - colG) * tintOpacity;
      colB += (tintB - colB) * tintOpacity;

      if (frost > 0.001) {
        const fg = (hash12(Math.floor(docX), Math.floor(docY)) - 0.5) * 0.14 * frost;
        colR = clamp01(colR + fg);
        colG = clamp01(colG + fg);
        colB = clamp01(colB + fg);
      }

      if (specIntensity > 0.001) {
        const nLen = Math.hypot(gx + 0.0001, gy + 0.0001);
        const normalSpec = (((gx + 0.0001) / nLen) * specDx + ((gy + 0.0001) / nLen) * specDy) * 0.5 + 0.5;
        const diagSheen = smoothstep(0.15, 0.88, (vUvX - 0.5) * specDx + (vUvY - 0.5) * specDy + 0.5) * 0.35;
        const spAdd = specIntensity * (diagSheen + edgeBand * normalSpec * 0.55);
        colR = clamp01(colR + spAdd);
        colG = clamp01(colG + spAdd);
        colB = clamp01(colB + spAdd);
      }

      const rimL = sampleShapeAlpha(x - rimPx, y);
      const rimRVal = sampleShapeAlpha(x + rimPx, y);
      const rimU = sampleShapeAlpha(x, y - rimPx);
      const rimD = sampleShapeAlpha(x, y + rimPx);
      const minNeigh = Math.min(rimL, rimRVal, rimU, rimD);
      const rimMask = clamp01((shapeA - minNeigh) * 1.45) * shapeA;
      const dirRimBoost = 0.45 + (1.25 - 0.45) * clamp01(-gx * specDx - gy * specDy + 0.5);
      const rimMix = clamp01(rimMask * rimIntensity * dirRimBoost);

      const glassR = clamp01(colR + (rimR - colR) * rimMix);
      const glassG = clamp01(colG + (rimG - colG) * rimMix);
      const glassB = clamp01(colB + (rimB - colB) * rimMix);

      const baseGlassAlpha =
        (1 - hasBg) * Math.max(0.16, Math.min(0.88, Math.max(tintOpacity * 1.65, 0.28))) + hasBg;
      const glassCov = shapeA * clamp01(Math.max(baseGlassAlpha, rimMask * rimIntensity * 0.65));
      if (shadowAlphaBuf && shapeA < 0.999) {
        const shA = clamp01(shadowAlphaBuf[p + 3] * shOpacity * (1 - shapeA));
        const totalA = clamp01(glassCov + shA * (1 - glassCov));
        const premulWeight = totalA > 0.001 ? glassCov / totalA : 0;
        out[p] = clampByte(glassR * premulWeight * 255);
        out[p + 1] = clampByte(glassG * premulWeight * 255);
        out[p + 2] = clampByte(glassB * premulWeight * 255);
        out[p + 3] = clampByte(totalA * 255);
      } else {
        out[p] = clampByte(glassR * 255);
        out[p + 1] = clampByte(glassG * 255);
        out[p + 2] = clampByte(glassB * 255);
        out[p + 3] = clampByte(glassCov * 255);
      }
    }
  }

  return out;
}

export function applyCreativeFilterCpu(
  srcRgba: Uint8ClampedArray,
  width: number,
  height: number,
  filter: ProfessionalFilterData,
  coord?: FilterCoordContext,
  extra?: CpuFilterExtraOptions
): Uint8ClampedArray {
  switch (filter.type) {
    case 'chromatic-aberration':
      return runChromaticAberrationCpu(srcRgba, width, height, filter, coord);
    case 'add-noise':
      return runAddNoiseCpu(srcRgba, width, height, filter, coord);
    case 'lens-flare':
      return runLensFlareCpu(srcRgba, width, height, filter, coord);
    case 'neon-glow':
      return runNeonGlowCpu(srcRgba, width, height, filter, coord);
    case 'vignette':
      return runVignetteCpu(srcRgba, width, height, filter, coord);
    case 'duotone-tritone':
      return runDuotoneTritoneCpu(srcRgba, filter);
    case 'glass': {
      if (!filter.distortion) return srcRgba.slice();
      const { docW, docH, offX, offY, sx, sy } = getCoordScale(coord, width, height);
      const m = glassMap(filter, docW, docH);
      const src = toPremulFloat(srcRgba);
      const out = new Uint8ClampedArray(srcRgba.length);
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const dx = offX + (x + 0.5) * sx - m.cx;
          const dy = offY + (y + 0.5) * sy - m.cy;
          const theta = m.angle + m.twist * Math.max(0, 1 - Math.hypot(dx, dy) / m.radius) ** 2;
          const c = Math.cos(theta), s = Math.sin(theta);
          const u = fract((dx * c + dy * s) / m.tileX + 0.5) * m.width;
          const v = fract((dy * c - dx * s) / m.tileY + 0.5) * m.height;
          // Match WebGL LINEAR filtering at texel centers across the repeat seam.
          const ix = Math.floor(u - 0.5), iy = Math.floor(v - 0.5);
          const tx = u - 0.5 - ix, ty = v - 0.5 - iy;
          const x0 = (ix + m.width) % m.width, x1 = (ix + 1) % m.width;
          const y0 = ((iy + m.height) % m.height) * m.width, y1 = ((iy + 1) % m.height) * m.width;
          const top = m.pixels[y0 + x0] * (1 - tx) + m.pixels[y0 + x1] * tx;
          const bottom = m.pixels[y1 + x0] * (1 - tx) + m.pixels[y1 + x1] * tx;
          const value = top * (1 - ty) + bottom * ty;
          const shift = (value / 127.5 - 1) * m.strength;
          const [r, g, b, a] = samplePremulFast(src, width, height,
            x + shift * c / sx, y + shift * s / sy);
          const i = (y * width + x) * 4;
          if (a > 0) {
            out[i] = r * 255 / a;
            out[i + 1] = g * 255 / a;
            out[i + 2] = b * 255 / a;
            out[i + 3] = a * 255;
          }
        }
      }
      return out;
    }
    case 'rgb-glitch':
      return runRgbGlitchCpu(srcRgba, width, height, filter, coord);
    case 'tilt-shift':
      return runTiltShiftCpu(srcRgba, width, height, filter, coord);
    case 'prism-dispersion':
      return runPrismDispersionCpu(srcRgba, width, height, filter, coord);
    case 'bokeh-blur':
      return runBokehBlurCpu(srcRgba, width, height, filter, coord, extra);
    case 'glassmorphism':
      return runGlassmorphismCpu(srcRgba, width, height, filter, coord, extra);
    default:
      return new Uint8ClampedArray(srcRgba);
  }
}
