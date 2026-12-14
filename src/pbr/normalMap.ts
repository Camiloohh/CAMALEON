import type { NormalMapData, TechnicalEdgeMode } from '../filters/types';
import type { PbrSourceImage } from './types';
import {
  clamp01,
  clampByte,
  clampU16,
  extractScalarField,
  sampleScalar,
  separableGaussianScalar,
} from './sampling';

export interface NormalMapResult {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  u16: Uint16Array;
}

/**
 * Evaluates Tangent-Space Normal vectors from height field gradients.
 * RGB encodes tangent vectors: R = 0.5 + 0.5*Nx, G = 0.5 + 0.5*Ny, B = 0.5 + 0.5*Nz.
 * Flat surface -> N=(0,0,1) -> RGB(128, 128, 255) in 8-bit or (32768, 32768, 65535) in 16-bit.
 */
export function generateNormalMap(
  src: PbrSourceImage,
  params: NormalMapData,
  options?: { includeVisualPreview?: boolean }
): NormalMapResult {
  const { width, height } = src;
  const count = width * height;
  const edge: TechnicalEdgeMode = params.edgeMode || 'clamp';

  // Extract height preserving 16-bit precision if source is a linked 16-bit Height Map
  let hBase = extractScalarField(src, 'luminance');
  const smooth = Math.max(0, params.smoothing || 0);
  if (smooth > 0.15) {
    hBase = separableGaussianScalar(hBase, width, height, smooth, edge);
  }

  // Detail level blends crisp 1-px micro gradients with broader smoothed volume
  const detail01 = clamp01((params.detailLevel ?? 65) / 100);
  let hCoarse = hBase;
  if (detail01 < 0.99) {
    hCoarse = separableGaussianScalar(hBase, width, height, 1.5 + (1 - detail01) * 3.0, edge);
  }

  const rad = Math.max(1, Math.min(8, Math.round(params.sampleRadius || 2)));
  const strength = Math.max(0.05, params.strength ?? 3.5);
  const scaleX = Math.max(0.05, params.scaleX ?? 1.0);
  const scaleY = Math.max(0.05, params.scaleY ?? 1.0);

  // Tangent space sign convention:
  // Height rises toward +X -> slope dh/dx > 0 -> surface faces -X, so Nx = -dh/dx.
  // In image coords (+Y down), OpenGL (Y+ up) flips screen Y slope; DirectX (Y- down) keeps screen Y slope.
  const signX = params.invertX ? -1 : 1;
  const baseConvY = params.convention === 'directx' ? -1 : 1;
  const signY = (params.invertY ? -1 : 1) * baseConvY;

  const rgba = new Uint8ClampedArray(count * 4);
  const u16 = new Uint16Array(count * 4);

  // Store unit normals in float if movable light preview is requested
  const nxArr = options?.includeVisualPreview && params.lightPreviewEnabled ? new Float32Array(count) : null;
  const nyArr = nxArr ? new Float32Array(count) : null;
  const nzArr = nxArr ? new Float32Array(count) : null;

  const invSpan = 1 / (2 * rad);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      // Blend crisp & coarse height sample seamlessly (Scharr-inspired 3-row kernel across sampling radius)
      const s = (sx: number, sy: number) => {
        const fine = sampleScalar(hBase, width, height, sx, sy, edge);
        if (detail01 >= 0.99) return fine;
        const coarse = sampleScalar(hCoarse, width, height, sx, sy, edge);
        return coarse * (1 - detail01) + fine * detail01;
      };

      const tl = s(x - rad, y - rad);
      const t0 = s(x, y - rad);
      const tr = s(x + rad, y - rad);
      const ml = s(x - rad, y);
      const mr = s(x + rad, y);
      const bl = s(x - rad, y + rad);
      const b0 = s(x, y + rad);
      const br = s(x + rad, y + rad);

      // Scharr-weighted directional central difference normalized by span
      const dhdx = ((3 * tr + 10 * mr + 3 * br) - (3 * tl + 10 * ml + 3 * bl)) * (1 / 16) * invSpan * 2;
      const dhdy = ((3 * bl + 10 * b0 + 3 * br) - (3 * tl + 10 * t0 + 3 * tr)) * (1 / 16) * invSpan * 2;

      let nx = -dhdx * strength * scaleX * signX;
      // For OpenGL Y+ (up), rising height toward +Y (down) means normal tilts down (-Y in OpenGL texture = -ny) -> positive dhdy flips to +Y in OpenGL?
      // Let's verify: step from dark(0) top to bright(1) bottom:
      // At step edge: top=0, bottom=1 -> dh/dy > 0 -> surface faces UP (toward top of screen = +Y in OpenGL)!
      // In OpenGL tangent space: +X is right, +Y is UP, +Z is out. So facing top = ny > 0!
      // Therefore OpenGL ny = +dhdy, DirectX (Y- down) ny = -dhdy!
      let ny = dhdy * strength * scaleY * signY;
      let nz = 1.0;

      if (params.normalizeVectors !== false) {
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len;
        ny /= len;
        nz /= len;
      } else {
        nx = Math.max(-1, Math.min(1, nx));
        ny = Math.max(-1, Math.min(1, ny));
      }

      const idx = y * width + x;
      if (nxArr && nyArr && nzArr) {
        nxArr[idx] = nx;
        nyArr[idx] = ny;
        nzArr[idx] = nz;
      }

      const rx = nx * 0.5 + 0.5;
      const gy = ny * 0.5 + 0.5;
      const bz = nz * 0.5 + 0.5;

      const p = idx * 4;
      // Flat normal (0,0,1) -> 0.5 * 255 = 127.5 -> Math.round = 128, bz = 255!
      const r8 = clampByte(rx * 255);
      const g8 = clampByte(gy * 255);
      const b8 = clampByte(bz * 255);
      rgba[p] = r8;
      rgba[p + 1] = g8;
      rgba[p + 2] = b8;
      rgba[p + 3] = 255;

      if (params.bitDepth === 16) {
        u16[p] = clampU16(rx * 65535);
        u16[p + 1] = clampU16(gy * 65535);
        u16[p + 2] = clampU16(bz * 65535);
        u16[p + 3] = 65535;
      } else {
        u16[p] = r8 * 257;
        u16[p + 1] = g8 * 257;
        u16[p + 2] = b8 * 257;
        u16[p + 3] = 65535;
      }
    }
  }

  if (options?.includeVisualPreview && params.lightPreviewEnabled && nxArr && nyArr && nzArr) {
    const preview = renderNormalLightPreview(
      nxArr,
      nyArr,
      nzArr,
      width,
      height,
      params.convention,
      params.lightAzimuthDeg ?? -45,
      params.lightElevationDeg ?? 45,
      (params.lightIntensity ?? 120) / 100
    );
    return { width, height, rgba: preview, u16 };
  }

  return { width, height, rgba, u16 };
}

export function renderNormalLightPreview(
  nxArr: Float32Array,
  nyArr: Float32Array,
  nzArr: Float32Array,
  width: number,
  height: number,
  convention: 'opengl' | 'directx',
  azimuthDeg: number,
  elevationDeg: number,
  intensity = 1.2
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  const az = (azimuthDeg * Math.PI) / 180;
  const el = (Math.max(5, Math.min(89, elevationDeg)) * Math.PI) / 180;
  const lx = Math.cos(el) * Math.cos(az);
  const ly = Math.cos(el) * Math.sin(az);
  const lz = Math.sin(el);
  // Half-vector with camera at (0,0,1)
  const hLen = Math.hypot(lx, ly, lz + 1) || 1;
  const hx = lx / hLen;
  const hy = ly / hLen;
  const hz = (lz + 1) / hLen;
  const yFlip = convention === 'directx' ? -1 : 1;

  for (let i = 0; i < width * height; i++) {
    const nx = nxArr[i];
    const ny = nyArr[i] * yFlip;
    const nz = nzArr[i];
    const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz);
    const ndoth = Math.max(0, nx * hx + ny * hy + nz * hz);
    const spec = Math.pow(ndoth, 28) * 0.45 * intensity;
    const diff = (0.15 + 0.85 * ndotl * intensity) * 0.72;
    const lum = clampByte((diff + spec) * 255);
    const p = i * 4;
    out[p] = lum;
    out[p + 1] = lum;
    out[p + 2] = clampByte((diff + spec * 1.04) * 255);
    out[p + 3] = 255;
  }
  return out;
}
