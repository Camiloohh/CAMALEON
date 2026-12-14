/**
 * Float32 Liquify Displacement Field + Freeze Mask Engine.
 * Supports:
 * - Compact resolution-independent displacement grid (up to 256x256)
 * - 16-bit signed RGBA8 encoding (`R,G` = dx, `B,A` = dy) + RLE base64 persistence for `.cami`
 * - Local brush tools: push, bloat, pucker, twirl, reconstruct, freeze, thaw
 * - Smooth bilinear sampling honoring freeze protection and optional active selection mask
 */
import { LiquifyToolType } from './types';
export type LiquifyToolMode = LiquifyToolType;

export interface LiquifyFieldState {
  gridWidth: number;
  gridHeight: number;
  maxDisplacementPx: number;
  /** Float32 interleaved or planar displacements in document pixels */
  dx: Float32Array;
  dy: Float32Array;
  /** 0..1 freeze protection mask (1 = frozen / protected) */
  freeze: Float32Array;
  version: number;
}

export function computeLiquifyGridDimensions(
  docWidth: number,
  docHeight: number,
  maxDim = 256
): { gridWidth: number; gridHeight: number } {
  const w = Math.max(1, docWidth);
  const h = Math.max(1, docHeight);
  const aspect = w / h;
  if (aspect >= 1) {
    const gw = Math.min(maxDim, Math.max(64, Math.round(w / 4)));
    const gh = Math.max(32, Math.min(maxDim, Math.round(gw / aspect)));
    return { gridWidth: gw, gridHeight: gh };
  }
  const gh = Math.min(maxDim, Math.max(64, Math.round(h / 4)));
  const gw = Math.max(32, Math.min(maxDim, Math.round(gh * aspect)));
  return { gridWidth: gw, gridHeight: gh };
}

export function createLiquifyField(
  gridWidth = 192,
  gridHeight = 108,
  maxDisplacementPx = 256
): LiquifyFieldState {
  const gw = Math.max(8, Math.min(512, Math.round(gridWidth)));
  const gh = Math.max(8, Math.min(512, Math.round(gridHeight)));
  const len = gw * gh;
  return {
    gridWidth: gw,
    gridHeight: gh,
    maxDisplacementPx: Math.max(16, Math.min(1024, maxDisplacementPx)),
    dx: new Float32Array(len),
    dy: new Float32Array(len),
    freeze: new Float32Array(len),
    version: 1,
  };
}

export function cloneLiquifyField(src: LiquifyFieldState): LiquifyFieldState {
  return {
    gridWidth: src.gridWidth,
    gridHeight: src.gridHeight,
    maxDisplacementPx: src.maxDisplacementPx,
    dx: new Float32Array(src.dx),
    dy: new Float32Array(src.dy),
    freeze: new Float32Array(src.freeze),
    version: src.version,
  };
}

export function resetLiquifyDisplacement(field: LiquifyFieldState): void {
  field.dx.fill(0);
  field.dy.fill(0);
  field.version += 1;
}

export function clearLiquifyFreeze(field: LiquifyFieldState): void {
  field.freeze.fill(0);
  field.version += 1;
}

export function hasNonZeroDisplacement(field: LiquifyFieldState): boolean {
  for (let i = 0; i < field.dx.length; i++) {
    if (Math.abs(field.dx[i]) > 0.01 || Math.abs(field.dy[i]) > 0.01) {
      return true;
    }
  }
  return false;
}

/**
 * Packs dx/dy into RGBA8 bytes (`R*256 + G` for X, `B*256 + A` for Y) centered at 32768.
 * Used both for WebGL2 `RGBA8` NEAREST upload (decoded cleanly with manual bilinear in GLSL)
 * and deterministic lossless `.cami` persistence.
 */
export function packLiquifyDisplacementToRgba(field: LiquifyFieldState): Uint8Array {
  const len = field.gridWidth * field.gridHeight;
  const out = new Uint8Array(len * 4);
  const maxD = Math.max(1, field.maxDisplacementPx);
  for (let i = 0; i < len; i++) {
    const nx = Math.max(-1, Math.min(1, field.dx[i] / maxD));
    const ny = Math.max(-1, Math.min(1, field.dy[i] / maxD));
    const ux = Math.max(0, Math.min(65535, Math.round((nx * 0.5 + 0.5) * 65535)));
    const uy = Math.max(0, Math.min(65535, Math.round((ny * 0.5 + 0.5) * 65535)));
    const p = i * 4;
    out[p] = (ux >> 8) & 0xff;
    out[p + 1] = ux & 0xff;
    out[p + 2] = (uy >> 8) & 0xff;
    out[p + 3] = uy & 0xff;
  }
  return out;
}

export function unpackLiquifyDisplacementFromRgba(
  rgba: Uint8Array,
  field: LiquifyFieldState
): void {
  const len = field.gridWidth * field.gridHeight;
  const maxD = Math.max(1, field.maxDisplacementPx);
  const count = Math.min(len, Math.floor(rgba.length / 4));
  for (let i = 0; i < count; i++) {
    const p = i * 4;
    const ux = (rgba[p] << 8) | rgba[p + 1];
    const uy = (rgba[p + 2] << 8) | rgba[p + 3];
    field.dx[i] = (ux / 65535 * 2 - 1) * maxD;
    field.dy[i] = (uy / 65535 * 2 - 1) * maxD;
    // Snap near-zero midpoint (32768) cleanly to exact 0
    if (Math.abs(ux - 32768) <= 0.5) field.dx[i] = 0;
    if (Math.abs(uy - 32768) <= 0.5) field.dy[i] = 0;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Simple deterministic PackBits-style RLE compression for 4-byte RGBA tuples
 * (or 1-byte freeze mask) so empty regions collapse to a few bytes without async CompressionStream.
 */
function rleCompressTuples(bytes: Uint8Array, stride: number): Uint8Array {
  const total = Math.floor(bytes.length / stride);
  const out: number[] = [];
  let i = 0;
  while (i < total) {
    // Check run of identical tuples
    let run = 1;
    while (run < 128 && i + run < total) {
      let same = true;
      for (let c = 0; c < stride; c++) {
        if (bytes[(i + run) * stride + c] !== bytes[i * stride + c]) {
          same = false;
          break;
        }
      }
      if (!same) break;
      run++;
    }
    if (run >= 2) {
      out.push(0x80 | (run - 1));
      for (let c = 0; c < stride; c++) out.push(bytes[i * stride + c]);
      i += run;
    } else {
      // Literal run
      let lit = 1;
      while (lit < 128 && i + lit < total) {
        if (i + lit + 1 < total) {
          let nextSame = true;
          for (let c = 0; c < stride; c++) {
            if (bytes[(i + lit) * stride + c] !== bytes[(i + lit + 1) * stride + c]) {
              nextSame = false;
              break;
            }
          }
          if (nextSame) break;
        }
        lit++;
      }
      out.push(lit - 1);
      for (let k = 0; k < lit; k++) {
        for (let c = 0; c < stride; c++) {
          out.push(bytes[(i + k) * stride + c]);
        }
      }
      i += lit;
    }
  }
  return new Uint8Array(out);
}

function rleDecompressTuples(compressed: Uint8Array, stride: number, expectedCount: number): Uint8Array {
  const out = new Uint8Array(expectedCount * stride);
  let pos = 0;
  let outIdx = 0;
  while (pos < compressed.length && outIdx < expectedCount) {
    const hdr = compressed[pos++];
    if ((hdr & 0x80) !== 0) {
      const count = Math.min((hdr & 0x7f) + 1, expectedCount - outIdx);
      if (pos + stride > compressed.length) break;
      for (let k = 0; k < count; k++) {
        for (let c = 0; c < stride; c++) {
          out[(outIdx + k) * stride + c] = compressed[pos + c];
        }
      }
      pos += stride;
      outIdx += count;
    } else {
      const count = Math.min((hdr & 0x7f) + 1, expectedCount - outIdx);
      for (let k = 0; k < count; k++) {
        if (pos + stride > compressed.length) break;
        for (let c = 0; c < stride; c++) {
          out[(outIdx + k) * stride + c] = compressed[pos++];
        }
      }
      outIdx += count;
    }
  }
  return out;
}

export function encodeLiquifyFieldToBase64(field: LiquifyFieldState): {
  encodedFieldBase64?: string;
  encodedFreezeBase64?: string;
} {
  let encodedFieldBase64: string | undefined;
  if (hasNonZeroDisplacement(field)) {
    const packed = packLiquifyDisplacementToRgba(field);
    encodedFieldBase64 = `rle4:${bytesToBase64(rleCompressTuples(packed, 4))}`;
  }

  let hasFreeze = false;
  for (let i = 0; i < field.freeze.length; i++) {
    if (field.freeze[i] > 0.005) {
      hasFreeze = true;
      break;
    }
  }
  let encodedFreezeBase64: string | undefined;
  if (hasFreeze) {
    const fBytes = new Uint8Array(field.freeze.length);
    for (let i = 0; i < field.freeze.length; i++) {
      fBytes[i] = Math.max(0, Math.min(255, Math.round(field.freeze[i] * 255)));
    }
    encodedFreezeBase64 = `rle1:${bytesToBase64(rleCompressTuples(fBytes, 1))}`;
  }

  return { encodedFieldBase64, encodedFreezeBase64 };
}

export function decodeLiquifyFieldFromBase64(
  gridWidth: number,
  gridHeight: number,
  maxDisplacementPx: number,
  encodedFieldBase64?: string,
  encodedFreezeBase64?: string
): LiquifyFieldState {
  const field = createLiquifyField(gridWidth, gridHeight, maxDisplacementPx);
  const count = field.gridWidth * field.gridHeight;

  if (encodedFieldBase64) {
    const payload = encodedFieldBase64.startsWith('rle4:')
      ? rleDecompressTuples(base64ToBytes(encodedFieldBase64.slice(5)), 4, count)
      : base64ToBytes(encodedFieldBase64);
    unpackLiquifyDisplacementFromRgba(payload, field);
  }

  if (encodedFreezeBase64) {
    const fPayload = encodedFreezeBase64.startsWith('rle1:')
      ? rleDecompressTuples(base64ToBytes(encodedFreezeBase64.slice(5)), 1, count)
      : base64ToBytes(encodedFreezeBase64);
    const len = Math.min(count, fPayload.length);
    for (let i = 0; i < len; i++) {
      field.freeze[i] = fPayload[i] / 255;
    }
  }

  return field;
}

export function sampleLiquifyDisplacement(
  field: LiquifyFieldState,
  u01: number,
  v01: number
): { dx: number; dy: number } {
  const gw = field.gridWidth;
  const gh = field.gridHeight;
  const gx = Math.max(0, Math.min(gw - 1, u01 * (gw - 1)));
  const gy = Math.max(0, Math.min(gh - 1, v01 * (gh - 1)));
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = Math.min(gw - 1, x0 + 1);
  const y1 = Math.min(gh - 1, y0 + 1);
  const tx = gx - x0;
  const ty = gy - y0;

  const i00 = y0 * gw + x0;
  const i10 = y0 * gw + x1;
  const i01 = y1 * gw + x0;
  const i11 = y1 * gw + x1;

  const dxTop = field.dx[i00] + (field.dx[i10] - field.dx[i00]) * tx;
  const dxBot = field.dx[i01] + (field.dx[i11] - field.dx[i01]) * tx;
  const dyTop = field.dy[i00] + (field.dy[i10] - field.dy[i00]) * tx;
  const dyBot = field.dy[i01] + (field.dy[i11] - field.dy[i01]) * tx;

  return {
    dx: dxTop + (dxBot - dxTop) * ty,
    dy: dyTop + (dyBot - dyTop) * ty,
  };
}

export interface LiquifyDabParams {
  tool: LiquifyToolType;
  /** Center of brush dab in document pixel coordinates */
  docX: number;
  docY: number;
  /** Movement vector since last dab in document pixels (for 'push') */
  deltaX: number;
  deltaY: number;
  docWidth: number;
  docHeight: number;
  brushSizePx: number; // diameter in document px
  strength01: number; // 0 .. 1
  hardness01: number; // 0 .. 1
  speed01: number; // 0 .. 1
  reverseDirection?: boolean; // e.g. Alt held reverses twirl
  /** Optional selection alpha sampler (docX, docY) => 0..1 */
  sampleSelection01?: (docX: number, docY: number) => number;
}

/**
 * Applies a single local brush dab to the Liquify displacement field / freeze mask.
 * All tools modify the **inverse warp offset** `(dx, dy)` such that sampling `src(pos - disp)`
 * moves visual pixels intuitively under the cursor!
 */
export function applyLiquifyBrushDab(
  field: LiquifyFieldState,
  params: LiquifyDabParams
): boolean {
  const radiusPx = Math.max(2, params.brushSizePx * 0.5);
  const docW = Math.max(1, params.docWidth);
  const docH = Math.max(1, params.docHeight);
  const gw = field.gridWidth;
  const gh = field.gridHeight;

  const minGx = Math.max(0, Math.floor(((params.docX - radiusPx) / docW) * (gw - 1)));
  const maxGx = Math.min(gw - 1, Math.ceil(((params.docX + radiusPx) / docW) * (gw - 1)));
  const minGy = Math.max(0, Math.floor(((params.docY - radiusPx) / docH) * (gh - 1)));
  const maxGy = Math.min(gh - 1, Math.ceil(((params.docY + radiusPx) / docH) * (gh - 1)));

  if (maxGx < minGx || maxGy < minGy) return false;

  const maxD = field.maxDisplacementPx;
  const hardness = Math.max(0, Math.min(1, params.hardness01));
  const innerStop = hardness * 0.78;
  const strength = Math.max(0.01, Math.min(1, params.strength01));
  const speed = Math.max(0.05, Math.min(1, params.speed01));

  let changed = false;

  for (let gy = minGy; gy <= maxGy; gy++) {
    const cellDocY = (gy / Math.max(1, gh - 1)) * docH;
    const ry = cellDocY - params.docY;
    for (let gx = minGx; gx <= maxGx; gx++) {
      const cellDocX = (gx / Math.max(1, gw - 1)) * docW;
      const rx = cellDocX - params.docX;
      const dist = Math.hypot(rx, ry);
      if (dist >= radiusPx) continue;

      const normDist = dist / radiusPx;
      let falloff = 1;
      if (normDist > innerStop) {
        const t = Math.max(0, Math.min(1, (normDist - innerStop) / Math.max(1e-4, 1 - innerStop)));
        // Smooth cubic Hermite bell
        const s = 1 - t * t * (3 - 2 * t);
        falloff = s * s;
      }

      const selWeight = params.sampleSelection01
        ? params.sampleSelection01(cellDocX, cellDocY)
        : 1;
      if (selWeight <= 0.001) continue;

      const idx = gy * gw + gx;

      if (params.tool === 'freeze') {
        const nextF = Math.min(1, field.freeze[idx] + falloff * strength * selWeight);
        if (Math.abs(nextF - field.freeze[idx]) > 1e-4) {
          field.freeze[idx] = nextF;
          changed = true;
        }
        continue;
      }
      if (params.tool === 'thaw') {
        const nextF = Math.max(0, field.freeze[idx] - falloff * strength * selWeight);
        if (Math.abs(nextF - field.freeze[idx]) > 1e-4) {
          field.freeze[idx] = nextF;
          changed = true;
        }
        continue;
      }

      const freezeFactor = 1 - field.freeze[idx];
      if (freezeFactor <= 0.001) continue;

      const w = falloff * freezeFactor * selWeight;
      let addDx = 0;
      let addDy = 0;

      if (params.tool === 'push') {
        const rate = (0.35 + 0.65 * strength) * (0.35 + 0.65 * speed);
        addDx = params.deltaX * w * rate;
        addDy = params.deltaY * w * rate;
      } else if (params.tool === 'bloat') {
        if (dist > 1e-4) {
          const pushMag = radiusPx * 0.085 * strength * speed * w;
          addDx = (rx / dist) * pushMag;
          addDy = (ry / dist) * pushMag;
        }
      } else if (params.tool === 'pucker') {
        if (dist > 1e-4) {
          const pullMag = radiusPx * 0.085 * strength * speed * w;
          addDx = -(rx / dist) * pullMag;
          addDy = -(ry / dist) * pullMag;
        }
      } else if (params.tool === 'twirl') {
        if (dist > 1e-4) {
          const dir = params.reverseDirection ? -1 : 1;
          const ang = 0.22 * strength * speed * w * dir;
          const cosA = Math.cos(ang);
          const sinA = Math.sin(ang);
          const rotX = rx * cosA - ry * sinA;
          const rotY = rx * sinA + ry * cosA;
          addDx = rotX - rx;
          addDy = rotY - ry;
        }
      } else if (params.tool === 'reconstruct') {
        const relax = Math.min(0.95, (0.18 + 0.72 * strength) * w);
        const nextDx = field.dx[idx] * (1 - relax);
        const nextDy = field.dy[idx] * (1 - relax);
        field.dx[idx] = Math.abs(nextDx) < 0.02 ? 0 : nextDx;
        field.dy[idx] = Math.abs(nextDy) < 0.02 ? 0 : nextDy;
        changed = true;
        continue;
      }

      if (Math.abs(addDx) > 1e-5 || Math.abs(addDy) > 1e-5) {
        field.dx[idx] = Math.max(-maxD, Math.min(maxD, field.dx[idx] + addDx));
        field.dy[idx] = Math.max(-maxD, Math.min(maxD, field.dy[idx] + addDy));
        changed = true;
      }
    }
  }

  if (changed) {
    field.version += 1;
  }
  return changed;
}
