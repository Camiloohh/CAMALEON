import type { ProfessionalFilterData } from '../filters/types';
import type { Layer } from '../types/editor';
import type { SurfaceStore } from '../engine/SurfaceStore';
import type { PbrMaterialInputs, PbrSourceImage } from './types';
import { technicalMapStore } from './technicalMapStore';
import { clamp01, clampByte, clampU16, extractScalarField } from './sampling';
import { generateHeightMap } from './heightMap';
import { generateNormalMap } from './normalMap';
import { generateRoughnessMap } from './roughnessMap';
import { generateAmbientOcclusionMap } from './ambientOcclusion';
import { generateCurvatureMap } from './curvatureMap';
import { generateSeamlessTexture } from './seamlessTexture';
import { generateChannelPackedMap } from './channelPacking';

export * from './types';
export * from './technicalMapStore';
export * from './dependencyGraph';
export * from './heightMap';
export * from './normalMap';
export * from './roughnessMap';
export * from './ambientOcclusion';
export * from './curvatureMap';
export * from './seamlessTexture';
export * from './channelPacking';

export interface EvaluatedPbrOutput {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  u16?: Uint16Array;
  u16Channels?: 1 | 4;
  scalar?: Float32Array;
}

export interface EvaluatePbrOptions {
  layerResolver?: (layerId: string) => PbrSourceImage | null | undefined;
  /** When false (export / bake / store update), visual-only overlays (light preview, 3x3 mosaic, seam lines, channel solo) are excluded so exported technical data remains pure. */
  includeVisualPreview?: boolean;
}

/**
 * Evaluates any Stage 2 PBR / Technical Map filter on a source image,
 * preserving 16-bit internal precision whenever supported by the map generator.
 */
export function evaluatePbrFilter(
  selfSrc: PbrSourceImage,
  filterData: ProfessionalFilterData,
  options?: EvaluatePbrOptions
): EvaluatedPbrOutput {
  const layerResolver = options?.layerResolver;
  const includeVisualPreview = options?.includeVisualPreview ?? false;

  switch (filterData.type) {
    case 'height-map': {
      const res = generateHeightMap(selfSrc, filterData, { includeVisualPreview });
      return {
        width: res.width,
        height: res.height,
        rgba: res.rgba,
        u16: res.u16,
        u16Channels: 1,
        scalar: res.scalar,
      };
    }

    case 'normal-map': {
      const sourceImg =
        filterData.sourceLayerId && layerResolver
          ? layerResolver(filterData.sourceLayerId) ?? selfSrc
          : selfSrc;
      const res = generateNormalMap(sourceImg, filterData, { includeVisualPreview });
      return {
        width: res.width,
        height: res.height,
        rgba: res.rgba,
        u16: res.u16,
        u16Channels: 4,
      };
    }

    case 'roughness-map': {
      const res = generateRoughnessMap(selfSrc, filterData, { includeVisualPreview });
      return {
        width: res.width,
        height: res.height,
        rgba: res.rgba,
        u16: res.u16,
        u16Channels: 1,
        scalar: res.scalar,
      };
    }

    case 'ambient-occlusion': {
      const sourceImg =
        filterData.sourceLayerId && layerResolver
          ? layerResolver(filterData.sourceLayerId) ?? selfSrc
          : selfSrc;
      const res = generateAmbientOcclusionMap(sourceImg, filterData);
      return {
        width: res.width,
        height: res.height,
        rgba: res.rgba,
        u16: res.u16,
        u16Channels: 1,
        scalar: res.scalar,
      };
    }

    case 'curvature-map': {
      const sourceImg =
        filterData.sourceLayerId && layerResolver
          ? layerResolver(filterData.sourceLayerId) ?? selfSrc
          : selfSrc;
      const res = generateCurvatureMap(sourceImg, filterData);
      return {
        width: res.width,
        height: res.height,
        rgba: res.rgba,
        u16: res.u16,
        u16Channels: 1,
        scalar: res.scalar,
      };
    }

    case 'seamless-texture': {
      const res = generateSeamlessTexture(selfSrc, filterData, { includeVisualPreview });
      return {
        width: res.width,
        height: res.height,
        rgba: res.rgba,
      };
    }

    case 'channel-packing': {
      const res = generateChannelPackedMap(selfSrc, filterData, {
        layerResolver,
        includeVisualPreview,
      });
      return {
        width: res.width,
        height: res.height,
        rgba: res.rgba,
        u16: res.u16,
        u16Channels: 4,
      };
    }

    default: {
      return {
        width: selfSrc.width,
        height: selfSrc.height,
        rgba: new Uint8ClampedArray(selfSrc.rgba),
      };
    }
  }
}

/**
 * Extracts a PbrSourceImage from a Camaleon layer backed by TiledSurface + optional 16-bit TechnicalMapStore.
 */
export function buildPbrSourceFromLayer(
  layer: Layer,
  store: SurfaceStore,
  overrideRgba?: Uint8ClampedArray | null
): PbrSourceImage | null {
  const surf = layer.surfaceId ? store.get(layer.surfaceId) : undefined;
  if (!surf && !overrideRgba) return null;

  const width = surf?.width ?? Math.max(1, Math.round(layer.surfaceWidth || layer.width || 1));
  const height = surf?.height ?? Math.max(1, Math.round(layer.surfaceHeight || layer.height || 1));
  const rgba = overrideRgba
    ? new Uint8ClampedArray(overrideRgba)
    : surf!.readFullRgba();

  const techBuf = technicalMapStore.get(layer.id);
  const hasMatchingU16 =
    techBuf && techBuf.width === width && techBuf.height === height;

  let maskAlpha: Uint8ClampedArray | undefined;
  if (layer.mask && layer.mask.surfaceId) {
    const maskSurf = store.get(layer.mask.surfaceId);
    if (maskSurf && maskSurf.width === width && maskSurf.height === height) {
      const maskRgba = maskSurf.readFullRgba();
      maskAlpha = new Uint8ClampedArray(width * height);
      for (let i = 0; i < width * height; i++) {
        maskAlpha[i] = maskRgba[i * 4];
      }
    }
  }

  return {
    width,
    height,
    rgba,
    u16: hasMatchingU16 ? techBuf.u16 : undefined,
    u16Channels: hasMatchingU16 ? techBuf.channels : undefined,
    maskAlpha,
    role: layer.technicalMapMeta?.role,
    isNonColorData: layer.technicalMapMeta?.isNonColorData,
  };
}

/**
 * Creates a cached layer resolver for cross-layer dependencies (e.g. Height -> Normal/AO/Curvature,
 * and multi-layer Channel Packing R/G/B/A routing).
 */
export function createLayerPbrResolver(
  layers: Layer[],
  store: SurfaceStore
): (layerId: string) => PbrSourceImage | null {
  const cache = new Map<string, PbrSourceImage | null>();
  return (layerId: string) => {
    if (cache.has(layerId)) return cache.get(layerId) ?? null;
    const layer = layers.find(l => l.id === layerId);
    if (!layer) {
      cache.set(layerId, null);
      return null;
    }
    const built = buildPbrSourceFromLayer(layer, store);
    cache.set(layerId, built);
    return built;
  };
}

export interface JointPbrLightingConfig {
  azimuthDeg: number;
  elevationDeg: number;
  intensity: number;
  ambient: number;
  metallic: number;
  normalConvention: 'opengl' | 'directx';
  roughnessIsGlossiness?: boolean;
  /** Optional spherical/planar projection mode for the interactive preview */
  shapeMode?: 'plane' | 'sphere';
}

function samplePbrChannelBilinear(
  src: PbrSourceImage,
  u01: number,
  v01: number
): [number, number, number, number] {
  const w = src.width;
  const h = src.height;
  const fx = clamp01(u01) * (w - 1);
  const fy = clamp01(v01) * (h - 1);
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(w - 1, x0 + 1);
  const y1 = Math.min(h - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;

  const px = (ix: number, iy: number): [number, number, number, number] => {
    const p = (iy * w + ix) * 4;
    return [src.rgba[p] / 255, src.rgba[p + 1] / 255, src.rgba[p + 2] / 255, src.rgba[p + 3] / 255];
  };

  const c00 = px(x0, y0);
  const c10 = px(x1, y0);
  const c01 = px(x0, y1);
  const c11 = px(x1, y1);
  const itx = 1 - tx;
  const ity = 1 - ty;
  return [
    (c00[0] * itx + c10[0] * tx) * ity + (c01[0] * itx + c11[0] * tx) * ty,
    (c00[1] * itx + c10[1] * tx) * ity + (c01[1] * itx + c11[1] * tx) * ty,
    (c00[2] * itx + c10[2] * tx) * ity + (c01[2] * itx + c11[2] * tx) * ty,
    (c00[3] * itx + c10[3] * tx) * ity + (c01[3] * itx + c11[3] * tx) * ty,
  ];
}

/**
 * Renders a real-time Cook-Torrance GGX PBR preview combining Base Color + Normal + Roughness + AO + Height
 * under a movable 3D light source (planar or lit material sphere).
 */
export function renderJointPbrMaterialPreview(
  inputs: PbrMaterialInputs,
  outW: number,
  outH: number,
  lighting: JointPbrLightingConfig
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(outW * outH * 4);
  const az = (lighting.azimuthDeg * Math.PI) / 180;
  const el = (Math.max(5, Math.min(89, lighting.elevationDeg)) * Math.PI) / 180;
  const lx = Math.cos(el) * Math.cos(az);
  const ly = Math.cos(el) * Math.sin(az);
  const lz = Math.sin(el);

  const hLen = Math.hypot(lx, ly, lz + 1) || 1;
  const hx = lx / hLen;
  const hy = ly / hLen;
  const hz = (lz + 1) / hLen;

  const yFlip = lighting.normalConvention === 'directx' ? -1 : 1;
  const metallic = clamp01(lighting.metallic);
  const lightInt = Math.max(0.1, lighting.intensity);
  const ambInt = clamp01(lighting.ambient);
  const isSphere = lighting.shapeMode === 'sphere';

  const heightScalar = inputs.height ? extractScalarField(inputs.height, 'luminance') : null;
  const hW = inputs.height?.width ?? 1;
  const hH = inputs.height?.height ?? 1;

  for (let y = 0; y < outH; y++) {
    const v01 = outH > 1 ? y / (outH - 1) : 0;
    for (let x = 0; x < outW; x++) {
      const u01 = outW > 1 ? x / (outW - 1) : 0;
      const dp = (y * outW + x) * 4;

      let surfU = u01;
      let surfV = v01;
      let geomNx = 0;
      let geomNy = 0;
      let geomNz = 1;

      if (isSphere) {
        const sx = u01 * 2 - 1;
        const sy = -(v01 * 2 - 1);
        const r2 = sx * sx + sy * sy;
        if (r2 > 0.88) {
          out[dp] = 18;
          out[dp + 1] = 20;
          out[dp + 2] = 24;
          out[dp + 3] = 255;
          continue;
        }
        const sz = Math.sqrt(Math.max(0.001, 0.88 - r2)) / Math.sqrt(0.88);
        geomNx = sx / Math.sqrt(0.88);
        geomNy = sy / Math.sqrt(0.88);
        geomNz = sz;
        surfU = Math.atan2(geomNx, geomNz) / Math.PI * 0.5 + 0.5;
        surfV = 0.5 - Math.asin(Math.max(-1, Math.min(1, geomNy))) / Math.PI;
      }

      // Albedo (sRGB -> linear approximation gamma 2.2)
      let baseR = 0.52;
      let baseG = 0.54;
      let baseB = 0.56;
      if (inputs.baseColor) {
        const bc = samplePbrChannelBilinear(inputs.baseColor, surfU, surfV);
        baseR = Math.pow(bc[0], 2.2);
        baseG = Math.pow(bc[1], 2.2);
        baseB = Math.pow(bc[2], 2.2);
      }

      // Tangent normal
      let tnx = 0;
      let tny = 0;
      let tnz = 1;
      if (inputs.normal) {
        const nm = samplePbrChannelBilinear(inputs.normal, surfU, surfV);
        tnx = nm[0] * 2 - 1;
        tny = (nm[1] * 2 - 1) * yFlip;
        tnz = Math.max(0.05, nm[2] * 2 - 1);
        const nL = Math.hypot(tnx, tny, tnz) || 1;
        tnx /= nL;
        tny /= nL;
        tnz /= nL;
      } else if (heightScalar) {
        const hxIdx = Math.min(hW - 2, Math.max(1, Math.round(surfU * (hW - 1))));
        const hyIdx = Math.min(hH - 2, Math.max(1, Math.round(surfV * (hH - 1))));
        const gx = (heightScalar[hyIdx * hW + hxIdx + 1] - heightScalar[hyIdx * hW + hxIdx - 1]) * 3.0;
        const gy = (heightScalar[(hyIdx + 1) * hW + hxIdx] - heightScalar[(hyIdx - 1) * hW + hxIdx]) * 3.0;
        const nL = Math.hypot(-gx, gy, 1) || 1;
        tnx = -gx / nL;
        tny = gy / nL;
        tnz = 1 / nL;
      }

      // Transform tangent normal onto sphere TBN if spherical preview
      let nx = tnx;
      let ny = tny;
      let nz = tnz;
      if (isSphere) {
        const upX = 0, upY = 1, upZ = 0;
        let tx = upY * geomNz - upZ * geomNy;
        let ty = upZ * geomNx - upX * geomNz;
        let tz = upX * geomNy - upY * geomNx;
        const tLen = Math.hypot(tx, ty, tz) || 1;
        tx /= tLen; ty /= tLen; tz /= tLen;
        const bx = geomNy * tz - geomNz * ty;
        const by = geomNz * tx - geomNx * tz;
        const bz = geomNx * ty - geomNy * tx;
        nx = tx * tnx + bx * tny + geomNx * tnz;
        ny = ty * tnx + by * tny + geomNy * tnz;
        nz = tz * tnx + bz * tny + geomNz * tnz;
        const fL = Math.hypot(nx, ny, nz) || 1;
        nx /= fL; ny /= fL; nz /= fL;
      }

      // Roughness
      let rough = 0.45;
      if (inputs.roughness) {
        const rc = samplePbrChannelBilinear(inputs.roughness, surfU, surfV);
        rough = lighting.roughnessIsGlossiness ? 1 - rc[0] : rc[0];
      }
      rough = Math.max(0.06, Math.min(1, rough));
      const alpha = rough * rough;
      const alpha2 = alpha * alpha;

      // Ambient Occlusion
      let ao = 1.0;
      if (inputs.ao) {
        ao = samplePbrChannelBilinear(inputs.ao, surfU, surfV)[0];
      }

      // Subtle height parallax tinting in deep cavities
      if (heightScalar) {
        const hxIdx = Math.min(hW - 1, Math.max(0, Math.round(surfU * (hW - 1))));
        const hyIdx = Math.min(hH - 1, Math.max(0, Math.round(surfV * (hH - 1))));
        const hVal = heightScalar[hyIdx * hW + hxIdx];
        ao *= 0.85 + 0.15 * hVal;
      }

      const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz);
      const ndoth = Math.max(0, nx * hx + ny * hy + nz * hz);
      const ndotv = Math.max(0.05, nz);
      const hdotv = Math.max(0, hx * 0 + hy * 0 + hz * 1);

      // GGX Normal Distribution D
      const denomD = ndoth * ndoth * (alpha2 - 1) + 1;
      const D = alpha2 / (Math.PI * Math.max(1e-4, denomD * denomD));

      // Schlick-GGX Geometry G
      const k = ((rough + 1) * (rough + 1)) / 8;
      const gV = ndotv / (ndotv * (1 - k) + k);
      const gL = ndotl / Math.max(1e-4, ndotl * (1 - k) + k);
      const G = gV * gL;

      // Schlick Fresnel F0
      const f0R = 0.04 * (1 - metallic) + baseR * metallic;
      const f0G = 0.04 * (1 - metallic) + baseG * metallic;
      const f0B = 0.04 * (1 - metallic) + baseB * metallic;
      const fres = Math.pow(1 - hdotv, 5);
      const fR = f0R + (1 - f0R) * fres;
      const fG = f0G + (1 - f0G) * fres;
      const fB = f0B + (1 - f0B) * fres;

      const specDenom = Math.max(0.001, 4 * ndotv * ndotl);
      const specTerm = (D * G) / specDenom;

      const kd = 1 - metallic;
      const diffR = (kd * baseR) / Math.PI;
      const diffG = (kd * baseG) / Math.PI;
      const diffB = (kd * baseB) / Math.PI;

      const radiance = lightInt * ndotl;
      let linR = (diffR + fR * specTerm) * radiance + baseR * ambInt * ao;
      let linG = (diffG + fG * specTerm) * radiance + baseG * ambInt * ao;
      let linB = (diffB + fB * specTerm) * radiance + baseB * ambInt * ao;

      // Subtle rim / studio sky reflection proportional to roughness & AO
      const skyEnv = (1 - rough * 0.75) * 0.09 * ao;
      linR += f0R * skyEnv;
      linG += f0G * skyEnv;
      linB += f0B * skyEnv;

      // ACES-like soft tone mapping + gamma encode
      const toneMap = (c: number) => Math.pow(c / (1 + c * 0.65), 1 / 2.2);
      out[dp] = clampByte(toneMap(linR) * 255);
      out[dp + 1] = clampByte(toneMap(linG) * 255);
      out[dp + 2] = clampByte(toneMap(linB) * 255);
      out[dp + 3] = 255;
    }
  }

  return out;
}

export function hasActiveTechnicalVisualPreview(filterData?: ProfessionalFilterData | null): boolean {
  if (!filterData) return false;
  switch (filterData.type) {
    case 'normal-map':
      return Boolean(filterData.lightPreviewEnabled);
    case 'height-map':
      return Boolean(filterData.reliefPreviewEnabled);
    case 'roughness-map':
      return Boolean(filterData.specularPreviewEnabled);
    case 'seamless-texture':
      return Boolean(filterData.preview3x3 || filterData.showSeamGuides);
    case 'channel-packing':
      return Boolean(filterData.previewChannel && filterData.previewChannel !== 'rgba');
    default:
      return false;
  }
}

/**
 * Applies viewport-only inspection previews (3D movable light, relief lighting,
 * specular highlight, 3x3 tiling + seam guides, or single-channel solo) onto an
 * already-evaluated linked technical layer RGBA buffer without altering stored data.
 */
export function applyTechnicalVisualPreviewToRgba(
  bakedRgba: Uint8ClampedArray,
  width: number,
  height: number,
  filterData: ProfessionalFilterData
): Uint8ClampedArray | null {
  if (!hasActiveTechnicalVisualPreview(filterData) || width < 1 || height < 1) {
    return null;
  }
  const out = new Uint8ClampedArray(width * height * 4);

  if (filterData.type === 'normal-map' && filterData.lightPreviewEnabled) {
    const az = ((filterData.lightAzimuthDeg ?? -45) * Math.PI) / 180;
    const el = (Math.max(5, Math.min(88, filterData.lightElevationDeg ?? 45)) * Math.PI) / 180;
    const lx = Math.cos(el) * Math.cos(az);
    const ly = Math.cos(el) * Math.sin(az);
    const lz = Math.sin(el);
    const hLen = Math.hypot(lx, ly, lz + 1) || 1;
    const hx = lx / hLen;
    const hy = ly / hLen;
    const hz = (lz + 1) / hLen;
    const intensity = Math.max(0.1, (filterData.lightIntensity ?? 120) / 100);
    const yFlip = filterData.convention === 'directx' ? -1 : 1;

    for (let i = 0; i < width * height; i++) {
      const p = i * 4;
      let nx = (bakedRgba[p] / 255) * 2 - 1;
      let ny = ((bakedRgba[p + 1] / 255) * 2 - 1) * yFlip;
      let nz = Math.max(0.05, (bakedRgba[p + 2] / 255) * 2 - 1);
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;
      const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz);
      const ndoth = Math.max(0, nx * hx + ny * hy + nz * hz);
      const spec = Math.pow(ndoth, 28) * 0.45 * intensity;
      const diff = (0.15 + 0.85 * ndotl * intensity) * 0.72;
      out[p] = clampByte((diff + spec) * 255);
      out[p + 1] = clampByte((diff + spec) * 255);
      out[p + 2] = clampByte((diff + spec * 1.04) * 255);
      out[p + 3] = bakedRgba[p + 3];
    }
    return out;
  }

  if (filterData.type === 'height-map' && filterData.reliefPreviewEnabled) {
    const az = ((filterData.lightAzimuthDeg ?? -45) * Math.PI) / 180;
    const el = (Math.max(5, Math.min(88, filterData.lightElevationDeg ?? 45)) * Math.PI) / 180;
    const lx = Math.cos(el) * Math.cos(az);
    const ly = Math.cos(el) * Math.sin(az);
    const lz = Math.sin(el);

    for (let y = 0; y < height; y++) {
      const ym = Math.max(0, y - 1);
      const yp = Math.min(height - 1, y + 1);
      for (let x = 0; x < width; x++) {
        const xm = Math.max(0, x - 1);
        const xp = Math.min(width - 1, x + 1);
        const hC = bakedRgba[(y * width + x) * 4] / 255;
        const hX = bakedRgba[(y * width + xp) * 4] / 255 - bakedRgba[(y * width + xm) * 4] / 255;
        const hY = bakedRgba[(yp * width + x) * 4] / 255 - bakedRgba[(ym * width + x) * 4] / 255;
        let nx = -hX * 4.5;
        let ny = hY * 4.5;
        let nz = 1;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len;
        ny /= len;
        nz /= len;
        const diff = Math.max(0, nx * lx + ny * ly + nz * lz);
        const lit = clampByte((0.18 + diff * 0.82 * (0.55 + 0.45 * hC)) * 255);
        const p = (y * width + x) * 4;
        out[p] = lit;
        out[p + 1] = lit;
        out[p + 2] = lit;
        out[p + 3] = bakedRgba[p + 3];
      }
    }
    return out;
  }

  if (filterData.type === 'roughness-map' && filterData.specularPreviewEnabled) {
    const az = ((filterData.lightAzimuthDeg ?? -40) * Math.PI) / 180;
    const el = (Math.max(5, Math.min(88, filterData.lightElevationDeg ?? 50)) * Math.PI) / 180;
    const lx = Math.cos(el) * Math.cos(az);
    const ly = Math.cos(el) * Math.sin(az);
    const lz = Math.sin(el);
    const hLen = Math.hypot(lx, ly, lz + 1) || 1;
    const hx = lx / hLen;
    const hy = ly / hLen;
    const hz = (lz + 1) / hLen;
    const isGloss = filterData.outputMode === 'glossiness';

    for (let y = 0; y < height; y++) {
      const ym = Math.max(0, y - 1);
      const yp = Math.min(height - 1, y + 1);
      for (let x = 0; x < width; x++) {
        const xm = Math.max(0, x - 1);
        const xp = Math.min(width - 1, x + 1);
        const p = (y * width + x) * 4;
        const val = bakedRgba[p] / 255;
        const rough = Math.max(0.05, Math.min(1, isGloss ? 1 - val : val));
        const gx = (bakedRgba[(y * width + xp) * 4] - bakedRgba[(y * width + xm) * 4]) / 255 * 2.0;
        const gy = (bakedRgba[(yp * width + x) * 4] - bakedRgba[(ym * width + x) * 4]) / 255 * 2.0;
        const nLen = Math.hypot(-gx, gy, 1) || 1;
        const nx = -gx / nLen;
        const ny = gy / nLen;
        const nz = 1 / nLen;
        const ndotl = Math.max(0, nx * lx + ny * ly + nz * lz);
        const ndoth = Math.max(0, nx * hx + ny * hy + nz * hz);
        const shininess = Math.pow(2, (1 - rough) * 8 + 1);
        const spec = Math.pow(ndoth, shininess) * (1.2 - rough * 0.95);
        const diff = (0.14 + 0.42 * ndotl) * (0.55 + 0.45 * rough);
        const vByte = clampByte((diff + spec * 0.85) * 255);
        out[p] = vByte;
        out[p + 1] = vByte;
        out[p + 2] = vByte;
        out[p + 3] = bakedRgba[p + 3];
      }
    }
    return out;
  }

  if (filterData.type === 'seamless-texture' && (filterData.preview3x3 || filterData.showSeamGuides)) {
    const is3x3 = Boolean(filterData.preview3x3);
    for (let y = 0; y < height; y++) {
      const sy = is3x3 ? (y * 3) % height : y;
      for (let x = 0; x < width; x++) {
        const sx = is3x3 ? (x * 3) % width : x;
        const sp = (sy * width + sx) * 4;
        const dp = (y * width + x) * 4;
        let r = bakedRgba[sp];
        let g = bakedRgba[sp + 1];
        let b = bakedRgba[sp + 2];
        if (filterData.showSeamGuides) {
          const isGrid =
            is3x3
              ? (Math.abs((x * 3) % width) < 2 || Math.abs((y * 3) % height) < 2)
              : (x === 0 || y === 0 || x === width - 1 || y === height - 1 || Math.abs(x - Math.floor(width / 2)) < 1 || Math.abs(y - Math.floor(height / 2)) < 1);
          if (isGrid) {
            r = Math.round(r * 0.35 + 144 * 0.65);
            g = Math.round(g * 0.35 + 222 * 0.65);
            b = Math.round(b * 0.35 + 77 * 0.65);
          }
        }
        out[dp] = r;
        out[dp + 1] = g;
        out[dp + 2] = b;
        out[dp + 3] = bakedRgba[sp + 3];
      }
    }
    return out;
  }

  if (filterData.type === 'channel-packing' && filterData.previewChannel !== 'rgba') {
    const ch = filterData.previewChannel;
    for (let i = 0; i < width * height; i++) {
      const p = i * 4;
      if (ch === 'rgb') {
        out[p] = bakedRgba[p];
        out[p + 1] = bakedRgba[p + 1];
        out[p + 2] = bakedRgba[p + 2];
      } else {
        const v =
          ch === 'r' ? bakedRgba[p] : ch === 'g' ? bakedRgba[p + 1] : ch === 'b' ? bakedRgba[p + 2] : bakedRgba[p + 3];
        out[p] = v;
        out[p + 1] = v;
        out[p + 2] = v;
      }
      out[p + 3] = 255;
    }
    return out;
  }

  return null;
}

export { clampU16 };
