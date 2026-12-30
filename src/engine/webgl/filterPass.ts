import { glassMap } from '../../filters/glass';
import { BlendMode, DocumentSettings } from '../../types/editor';
import { hexToRgb } from '../../utils/adjustmentEngine';
import {
  decodeLiquifyFieldFromBase64,
  LiquifyFieldState,
  packLiquifyDisplacementToRgba,
} from '../../filters/liquifyField';
import {
  ChannelRouteConfig,
  ProfessionalFilterData,
} from '../../filters/types';
import { evaluateCurvePiecewise } from '../../pbr/sampling';
import { getUniformLoc } from './shaders';
import { BLEND_MODE_INDEX, FboTarget } from './types';

import { renderRawPass } from './cameraRawPass';
import { rawSteps } from '../../filters/cameraRaw';

export interface FilterPrograms {
  cameraRawProg: WebGLProgram;
  filterBlendOutputProg: WebGLProgram;
  filterGaussianProg: WebGLProgram;
  filterMotionProg: WebGLProgram;
  filterSmartSharpenProg: WebGLProgram;
  filterReduceNoiseProg: WebGLProgram;
  filterBloomExtractProg: WebGLProgram;
  filterBloomCompositeProg: WebGLProgram;
  filterMedianProg: WebGLProgram;
  filterMosaicProg: WebGLProgram;
  filterHalftoneProg: WebGLProgram;
  filterLiquifyProg: WebGLProgram;
  filterPbrHeightProg: WebGLProgram;
  filterPbrNormalProg: WebGLProgram;
  filterPbrRoughnessProg: WebGLProgram;
  filterPbrAoProg: WebGLProgram;
  filterPbrCurvatureProg: WebGLProgram;
  filterPbrSeamlessProg: WebGLProgram;
  filterPbrPackProg: WebGLProgram;
  filterChromaticAberrationProg: WebGLProgram;
  filterAddNoiseProg: WebGLProgram;
  filterLensFlareProg: WebGLProgram;
  filterNeonGlowProg: WebGLProgram;
  filterVignetteProg: WebGLProgram;
  filterDuotoneTritoneProg: WebGLProgram;
  filterGlassProg: WebGLProgram;
  filterRgbGlitchProg: WebGLProgram;
  filterTiltShiftProg: WebGLProgram;
  filterPrismDispersionProg: WebGLProgram;
  filterBokehBlurProg: WebGLProgram;
  filterGlassmorphismProg: WebGLProgram;
}

export interface AuxLayerSourcePayload {
  sig: string;
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
}

export interface FilterScratchPool {
  rawTemp: FboTarget | null;
  workA: FboTarget | null;
  workB: FboTarget | null;
  workC: FboTarget | null;
  workD: FboTarget | null;
  halfA: FboTarget | null;
  halfB: FboTarget | null;
  quarterA: FboTarget | null;
  quarterB: FboTarget | null;
  dispTexCache: Map<
    string,
    { sig: string; tex: WebGLTexture; w: number; h: number }
  >;
  auxTexCache: Map<
    string,
    { sig: string; tex: WebGLTexture; w: number; h: number }
  >;
  pbrCurveLutTex: WebGLTexture | null;
  pbrCurveLutSig: string;
}

export function createFilterScratchPool(): FilterScratchPool {
  return {
    rawTemp: null,
    workA: null,
    workB: null,
    workC: null,
    workD: null,
    halfA: null,
    halfB: null,
    quarterA: null,
    quarterB: null,
    dispTexCache: new Map(),
    auxTexCache: new Map(),
    pbrCurveLutTex: null,
    pbrCurveLutSig: '',
  };
}

export function releaseFilterScratchPool(
  gl: WebGL2RenderingContext | null,
  pool: FilterScratchPool
): void {
  const fboKeys: Array<
    keyof Omit<
      FilterScratchPool,
      'dispTexCache' | 'auxTexCache' | 'pbrCurveLutTex' | 'pbrCurveLutSig'
    >
  > = [
      'rawTemp',
    'workA',
    'workB',
    'workC',
    'workD',
    'halfA',
    'halfB',
    'quarterA',
    'quarterB',
  ];
  for (const k of fboKeys) {
    const f = pool[k];
    if (f && gl) {
      gl.deleteFramebuffer(f.fbo);
      gl.deleteTexture(f.tex);
    }
    pool[k] = null;
  }
  for (const entry of pool.dispTexCache.values()) {
    if (gl) gl.deleteTexture(entry.tex);
  }
  pool.dispTexCache.clear();
  for (const entry of pool.auxTexCache.values()) {
    if (gl) gl.deleteTexture(entry.tex);
  }
  pool.auxTexCache.clear();
  if (pool.pbrCurveLutTex && gl) {
    gl.deleteTexture(pool.pbrCurveLutTex);
  }
  pool.pbrCurveLutTex = null;
  pool.pbrCurveLutSig = '';
}

export interface FilterPassContext {
  gl: WebGL2RenderingContext;
  programs: FilterPrograms;
  pool: FilterScratchPool;
  activeBlendLinear: boolean;
  ensureFbo: (existing: FboTarget | null, w: number, h: number) => FboTarget;
  copyFboToFbo: (src: FboTarget, dst: FboTarget) => void;
  drawQuad: (
    prog: WebGLProgram,
    rect: [number, number, number, number],
    targetSize: [number, number],
    rotRad?: number,
    center?: [number, number],
    docRect?: [number, number, number, number],
    flipX?: number
  ) => void;
  resolveAuxLayerSource?: (
    layerId: string,
    kind: 'layer' | 'mask'
  ) => AuxLayerSourcePayload | null;
}

function getOrUploadAuxLayerTexture(
  gl: WebGL2RenderingContext,
  pool: FilterScratchPool,
  cacheKey: string,
  payload: AuxLayerSourcePayload,
  linearFilter = true
): { tex: WebGLTexture; w: number; h: number } {
  const existing = pool.auxTexCache.get(cacheKey);
  if (existing && existing.sig === payload.sig) {
    return existing;
  }
  const tex = existing?.tex ?? gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  const fMode = linearFilter ? gl.LINEAR : gl.NEAREST;
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, fMode);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, fMode);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  // Premultiply so extractScalarAt's c.rgb / c.a matches FBO semantics
  const premul = new Uint8Array(payload.rgba.length);
  for (let i = 0; i < payload.rgba.length; i += 4) {
    const a = payload.rgba[i + 3];
    const af = a / 255;
    premul[i] = Math.round(payload.rgba[i] * af);
    premul[i + 1] = Math.round(payload.rgba[i + 1] * af);
    premul[i + 2] = Math.round(payload.rgba[i + 2] * af);
    premul[i + 3] = a;
  }
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    payload.width,
    payload.height,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    premul
  );
  gl.bindTexture(gl.TEXTURE_2D, null);
  const entry = { sig: payload.sig, tex, w: payload.width, h: payload.height };
  pool.auxTexCache.set(cacheKey, entry);
  return entry;
}

function getOrUploadHeightCurveLut(
  gl: WebGL2RenderingContext,
  pool: FilterScratchPool,
  points: Array<{ x: number; y: number }>
): WebGLTexture {
  const sig = points.map(p => `${p.x.toFixed(4)},${p.y.toFixed(4)}`).join('|');
  if (pool.pbrCurveLutTex && pool.pbrCurveLutSig === sig) {
    return pool.pbrCurveLutTex;
  }
  const tex = pool.pbrCurveLutTex ?? gl.createTexture()!;
  const lutData = new Uint8Array(256 * 4);
  for (let i = 0; i < 256; i++) {
    const val = Math.round(evaluateCurvePiecewise(points, i / 255) * 255);
    const clamped = val < 0 ? 0 : val > 255 ? 255 : val;
    lutData[i * 4] = clamped;
    lutData[i * 4 + 1] = clamped;
    lutData[i * 4 + 2] = clamped;
    lutData[i * 4 + 3] = 255;
  }
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, lutData);
  gl.bindTexture(gl.TEXTURE_2D, null);
  pool.pbrCurveLutTex = tex;
  pool.pbrCurveLutSig = sig;
  return tex;
}

function pbrEdgeModeIndex(edge: 'clamp' | 'mirror' | 'repeat' | undefined): number {
  return edge === 'repeat' ? 2 : edge === 'mirror' ? 1 : 0;
}

function scalarChannelIndex(ch: string | undefined): number {
  if (ch === 'r') return 1;
  if (ch === 'g') return 2;
  if (ch === 'b') return 3;
  if (ch === 'a' || ch === 'alpha') return 4;
  return 0;
}

function getOrUploadLiquifyTexture(
  gl: WebGL2RenderingContext,
  pool: FilterScratchPool,
  cacheKey: string,
  gw: number,
  gh: number,
  maxDisp: number,
  encodedFieldBase64?: string,
  liveOverride?: {
    width: number;
    height: number;
    rgba: Uint8Array;
    version: number;
  } | null
): { tex: WebGLTexture; w: number; h: number } {
  const sig = liveOverride
    ? `live:${liveOverride.width}x${liveOverride.height}:${liveOverride.version}`
    : `b64:${gw}x${gh}:${maxDisp}:${encodedFieldBase64 || ''}`;

  const existing = pool.dispTexCache.get(cacheKey);
  if (existing && existing.sig === sig) {
    return existing;
  }

  let w = gw;
  let h = gh;
  let rgba: Uint8Array;
  if (liveOverride) {
    w = liveOverride.width;
    h = liveOverride.height;
    rgba = liveOverride.rgba;
  } else {
    const field: LiquifyFieldState = decodeLiquifyFieldFromBase64(
      gw,
      gh,
      maxDisp,
      encodedFieldBase64
    );
    w = field.gridWidth;
    h = field.gridHeight;
    rgba = packLiquifyDisplacementToRgba(field);
  }

  const tex = existing?.tex ?? gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  gl.bindTexture(gl.TEXTURE_2D, null);

  const entry = { sig, tex, w, h };
  pool.dispTexCache.set(cacheKey, entry);
  return entry;
}

/**
 * Executes a single Stage 1 Professional Filter on WebGL2, writing the blended result into `out`.
 */
export function renderWebGL2FilterPass(
  ctx: FilterPassContext,
  dst: FboTarget,
  out: FboTarget,
  style: { blendMode: BlendMode; opacity: number },
  filter: ProfessionalFilterData,
  doc: DocumentSettings,
  visDoc: { x: number; y: number; w: number; h: number },
  cacheKey = 'default',
  liveLiquifyOverride?: {
    width: number;
    height: number;
    rgba: Uint8Array;
    version: number;
  } | null,
  backdropFbo?: FboTarget | null
): void {
  const { gl, programs, pool, ensureFbo, copyFboToFbo, drawQuad } = ctx;
  const w = dst.w;
  const h = dst.h;
  const pxScale = w / Math.max(1e-4, visDoc.w);
  const visArr: [number, number, number, number] = [visDoc.x, visDoc.y, visDoc.w, visDoc.h];

  gl.disable(gl.BLEND);
  gl.disable(gl.SCISSOR_TEST);

  const runGaussian = (
    srcFbo: FboTarget,
    targetFbo: FboTarget,
    radiusPx: number,
    edgeMode: 'clamp' | 'transparent' | 'mirror',
    quality: 'fast' | 'balanced' | 'high'
  ) => {
    if (radiusPx <= 0.15) {
      copyFboToFbo(srcFbo, targetFbo);
      return;
    }

    const edgeIdx = edgeMode === 'transparent' ? 1 : edgeMode === 'mirror' ? 2 : 0;
    const tapHalf = quality === 'high' ? 22 : quality === 'balanced' ? 14 : 9;

    // Multi-resolution downsample path for large radii or fast mode to guarantee high FPS on 4K
    const useHalf = (quality === 'fast' && radiusPx > 4) || radiusPx > 26;
    const useQuarter = radiusPx > 65;

    if (useQuarter) {
      const qw = Math.max(1, Math.round(w * 0.25));
      const qh = Math.max(1, Math.round(h * 0.25));
      pool.quarterA = ensureFbo(pool.quarterA, qw, qh);
      pool.quarterB = ensureFbo(pool.quarterB, qw, qh);
      copyFboToFbo(srcFbo, pool.quarterA);

      const p = programs.filterGaussianProg;
      gl.useProgram(p);
      gl.uniform1i(getUniformLoc(gl, p, 'uEdgeMode'), edgeIdx);
      gl.uniform1i(getUniformLoc(gl, p, 'uTapHalf'), tapHalf);
      gl.uniform1f(getUniformLoc(gl, p, 'uRadiusPx'), radiusPx * 0.25);

      gl.bindFramebuffer(gl.FRAMEBUFFER, pool.quarterB.fbo);
      gl.viewport(0, 0, qw, qh);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, pool.quarterA.tex);
      gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
      gl.uniform2f(getUniformLoc(gl, p, 'uTexelStep'), 1 / qw, 0);
      drawQuad(p, [0, 0, qw, qh], [qw, qh]);

      gl.bindFramebuffer(gl.FRAMEBUFFER, pool.quarterA.fbo);
      gl.viewport(0, 0, qw, qh);
      gl.bindTexture(gl.TEXTURE_2D, pool.quarterB.tex);
      gl.uniform2f(getUniformLoc(gl, p, 'uTexelStep'), 0, 1 / qh);
      drawQuad(p, [0, 0, qw, qh], [qw, qh]);
      gl.bindTexture(gl.TEXTURE_2D, null);

      copyFboToFbo(pool.quarterA, targetFbo);
      return;
    }

    if (useHalf) {
      const hw = Math.max(1, Math.round(w * 0.5));
      const hh = Math.max(1, Math.round(h * 0.5));
      pool.halfA = ensureFbo(pool.halfA, hw, hh);
      pool.halfB = ensureFbo(pool.halfB, hw, hh);
      copyFboToFbo(srcFbo, pool.halfA);

      const p = programs.filterGaussianProg;
      gl.useProgram(p);
      gl.uniform1i(getUniformLoc(gl, p, 'uEdgeMode'), edgeIdx);
      gl.uniform1i(getUniformLoc(gl, p, 'uTapHalf'), tapHalf);
      gl.uniform1f(getUniformLoc(gl, p, 'uRadiusPx'), radiusPx * 0.5);

      gl.bindFramebuffer(gl.FRAMEBUFFER, pool.halfB.fbo);
      gl.viewport(0, 0, hw, hh);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, pool.halfA.tex);
      gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
      gl.uniform2f(getUniformLoc(gl, p, 'uTexelStep'), 1 / hw, 0);
      drawQuad(p, [0, 0, hw, hh], [hw, hh]);

      gl.bindFramebuffer(gl.FRAMEBUFFER, pool.halfA.fbo);
      gl.viewport(0, 0, hw, hh);
      gl.bindTexture(gl.TEXTURE_2D, pool.halfB.tex);
      gl.uniform2f(getUniformLoc(gl, p, 'uTexelStep'), 0, 1 / hh);
      drawQuad(p, [0, 0, hw, hh], [hw, hh]);
      gl.bindTexture(gl.TEXTURE_2D, null);

      copyFboToFbo(pool.halfA, targetFbo);
      return;
    }

    pool.workB = ensureFbo(pool.workB, w, h);
    const p = programs.filterGaussianProg;
    gl.useProgram(p);
    gl.uniform1i(getUniformLoc(gl, p, 'uEdgeMode'), edgeIdx);
    gl.uniform1i(getUniformLoc(gl, p, 'uTapHalf'), tapHalf);
    gl.uniform1f(getUniformLoc(gl, p, 'uRadiusPx'), radiusPx);

    gl.bindFramebuffer(gl.FRAMEBUFFER, pool.workB.fbo);
    gl.viewport(0, 0, w, h);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcFbo.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform2f(getUniformLoc(gl, p, 'uTexelStep'), 1 / w, 0);
    drawQuad(p, [0, 0, w, h], [w, h]);

    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.bindTexture(gl.TEXTURE_2D, pool.workB.tex);
    gl.uniform2f(getUniformLoc(gl, p, 'uTexelStep'), 0, 1 / h);
    drawQuad(p, [0, 0, w, h], [w, h]);
    gl.bindTexture(gl.TEXTURE_2D, null);
  };

  pool.workA = ensureFbo(pool.workA, w, h);
  const filteredFbo = pool.workA;
  let effectiveOpacity = Math.max(0, Math.min(1, style.opacity));

  if (filter.type === 'camera-raw') {
    const { before, after } = rawSteps(filter);
    let src = dst;
    // Subfilters use workA-D internally. Keep their inputs/outputs separate and
    // apply the outer opacity, mask and blend mode only once after all stages.
    const step = (data: ProfessionalFilterData) => {
      const target = src === out ? (pool.rawTemp = ensureFbo(pool.rawTemp, w, h)) : out;
      renderWebGL2FilterPass(ctx, src, target, { blendMode: 'normal', opacity: 1 }, data, doc, visDoc, cacheKey);
      src = target;
    };
    before.forEach(step);
    if (filter.texture) {
      pool.workC = ensureFbo(pool.workC, w, h);
      runGaussian(src, pool.workC, 2 * pxScale, 'clamp', 'balanced');
    }
    if (filter.clarity) {
      pool.workD = ensureFbo(pool.workD, w, h);
      runGaussian(src, pool.workD, 12 * pxScale, 'clamp', 'balanced');
    }
    renderRawPass(ctx, src, filteredFbo, filter.texture ? pool.workC! : src,
      filter.clarity ? pool.workD! : src, filter, visArr, doc.width, doc.height);
    if (after.length) {
      src = src === out ? (pool.rawTemp = ensureFbo(pool.rawTemp, w, h)) : out;
      copyFboToFbo(filteredFbo, src);
      after.forEach(step);
      copyFboToFbo(src, filteredFbo);
    }
  } else if (filter.type === 'gaussian-blur') {
    const rPx = Math.max(0, filter.radius * pxScale);
    const inten = Math.max(0, Math.min(1, (filter.intensity ?? 100) / 100));
    runGaussian(dst, filteredFbo, rPx, filter.edgeMode, filter.quality);
    effectiveOpacity *= inten;
  } else if (filter.type === 'motion-blur') {
    const p = programs.filterMotionProg;
    const qMult = filter.quality === 'high' ? 1.35 : filter.quality === 'fast' ? 0.65 : 1.0;
    const samples = Math.max(5, Math.min(64, Math.round((filter.samples || 24) * qMult)));
    const modeIdx = filter.mode === 'radial' ? 1 : filter.mode === 'zoom' ? 2 : 0;

    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform4f(getUniformLoc(gl, p, 'uVisDocRect'), visDoc.x, visDoc.y, visDoc.w, visDoc.h);
    gl.uniform2f(getUniformLoc(gl, p, 'uDocSize'), doc.width, doc.height);
    gl.uniform1i(getUniformLoc(gl, p, 'uMode'), modeIdx);
    gl.uniform1f(getUniformLoc(gl, p, 'uDistance'), Math.max(0, filter.distance));
    gl.uniform1f(getUniformLoc(gl, p, 'uAngleRad'), (filter.angle * Math.PI) / 180);
    gl.uniform2f(getUniformLoc(gl, p, 'uCenterNorm'), filter.centerX, filter.centerY);
    gl.uniform1i(getUniformLoc(gl, p, 'uSamples'), samples);
    gl.uniform1f(getUniformLoc(gl, p, 'uBalance'), Math.max(-1, Math.min(1, (filter.directionBalance || 0) / 100)));
    drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'smart-sharpen') {
    pool.halfA = ensureFbo(pool.halfA, w, h);
    runGaussian(dst, pool.halfA, Math.max(0.2, filter.radius * pxScale), 'clamp', 'balanced');

    const p = programs.filterSmartSharpenProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, pool.halfA.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uBlurTex'), 1);
    gl.uniform2f(getUniformLoc(gl, p, 'uTexelSize'), 1 / w, 1 / h);
    gl.uniform1f(getUniformLoc(gl, p, 'uAmount'), Math.max(0, filter.amount / 100));
    gl.uniform1f(getUniformLoc(gl, p, 'uThreshold'), Math.max(0, filter.threshold / 255));
    gl.uniform1f(getUniformLoc(gl, p, 'uEdgeProt'), Math.max(0, Math.min(1, filter.edgeProtection / 100)));
    gl.uniform1f(getUniformLoc(gl, p, 'uHaloRed'), Math.max(0, Math.min(1, filter.haloReduction / 100)));
    gl.uniform1f(getUniformLoc(gl, p, 'uNoiseGuard'), Math.max(0, Math.min(1, filter.noiseGuard / 100)));
    drawQuad(p, [0, 0, w, h], [w, h]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'reduce-noise') {
    const p = programs.filterReduceNoiseProg;
    const rad = filter.quality === 'high' ? 3 : filter.quality === 'balanced' ? 2 : 1;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform2f(getUniformLoc(gl, p, 'uTexelSize'), 1 / w, 1 / h);
    gl.uniform1f(getUniformLoc(gl, p, 'uLumStr'), Math.max(0, Math.min(1, filter.luminanceStrength / 100)));
    gl.uniform1f(getUniformLoc(gl, p, 'uChromaStr'), Math.max(0, Math.min(1, filter.chromaStrength / 100)));
    gl.uniform1f(getUniformLoc(gl, p, 'uDetailPres'), Math.max(0, Math.min(1, filter.detailPreservation / 100)));
    gl.uniform1f(getUniformLoc(gl, p, 'uEdgePres'), Math.max(0, Math.min(1, filter.edgePreservation / 100)));
    gl.uniform1i(getUniformLoc(gl, p, 'uRadius'), rad);
    drawQuad(p, [0, 0, w, h], [w, h]);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'bloom') {
    const hw = Math.max(1, Math.round(w * 0.5));
    const hh = Math.max(1, Math.round(h * 0.5));
    const qw = Math.max(1, Math.round(w * 0.25));
    const qh = Math.max(1, Math.round(h * 0.25));

    pool.halfA = ensureFbo(pool.halfA, hw, hh);
    pool.halfB = ensureFbo(pool.halfB, hw, hh);
    pool.quarterA = ensureFbo(pool.quarterA, qw, qh);
    pool.quarterB = ensureFbo(pool.quarterB, qw, qh);

    // 1. Bright extract into halfA
    const ext = programs.filterBloomExtractProg;
    const [tr, tg, tb] = hexToRgb(filter.tintColor || '#ffe3a8');
    gl.bindFramebuffer(gl.FRAMEBUFFER, pool.halfA.fbo);
    gl.viewport(0, 0, hw, hh);
    gl.useProgram(ext);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, ext, 'uTex'), 0);
    gl.uniform1f(getUniformLoc(gl, ext, 'uThreshold'), Math.max(0, Math.min(1, filter.threshold / 100)));
    gl.uniform1f(getUniformLoc(gl, ext, 'uSoftness'), Math.max(0, Math.min(1, filter.softness / 100)));
    gl.uniform1f(getUniformLoc(gl, ext, 'uSaturation'), Math.max(0, filter.saturation / 100));
    gl.uniform1f(getUniformLoc(gl, ext, 'uTintEnabled'), filter.tintEnabled ? 1 : 0);
    gl.uniform3f(getUniformLoc(gl, ext, 'uTintColor'), tr / 255, tg / 255, tb / 255);
    drawQuad(ext, [0, 0, hw, hh], [hw, hh]);
    gl.bindTexture(gl.TEXTURE_2D, null);

    // 2. Blur tight (halfA -> halfB -> halfA) & wide (quarterA -> quarterB -> quarterA)
    const blurP = programs.filterGaussianProg;
    const rPx = Math.max(1, filter.radius * pxScale);
    const runSeparableOn = (
      srcTarget: FboTarget,
      scratchTarget: FboTarget,
      dstTarget: FboTarget,
      rad: number
    ) => {
      gl.useProgram(blurP);
      gl.uniform1i(getUniformLoc(gl, blurP, 'uEdgeMode'), 1);
      gl.uniform1i(getUniformLoc(gl, blurP, 'uTapHalf'), 12);
      gl.uniform1f(getUniformLoc(gl, blurP, 'uRadiusPx'), rad);

      gl.bindFramebuffer(gl.FRAMEBUFFER, scratchTarget.fbo);
      gl.viewport(0, 0, scratchTarget.w, scratchTarget.h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, srcTarget.tex);
      gl.uniform1i(getUniformLoc(gl, blurP, 'uTex'), 0);
      gl.uniform2f(getUniformLoc(gl, blurP, 'uTexelStep'), 1 / scratchTarget.w, 0);
      drawQuad(blurP, [0, 0, scratchTarget.w, scratchTarget.h], [scratchTarget.w, scratchTarget.h]);

      gl.bindFramebuffer(gl.FRAMEBUFFER, dstTarget.fbo);
      gl.viewport(0, 0, dstTarget.w, dstTarget.h);
      gl.bindTexture(gl.TEXTURE_2D, scratchTarget.tex);
      gl.uniform2f(getUniformLoc(gl, blurP, 'uTexelStep'), 0, 1 / dstTarget.h);
      drawQuad(blurP, [0, 0, dstTarget.w, dstTarget.h], [dstTarget.w, dstTarget.h]);
      gl.bindTexture(gl.TEXTURE_2D, null);
    };

    copyFboToFbo(pool.halfA, pool.quarterA);
    runSeparableOn(pool.halfA, pool.halfB, pool.halfA, Math.max(1, rPx * 0.35 * 0.5));
    runSeparableOn(pool.quarterA, pool.quarterB, pool.quarterA, Math.max(1, rPx * 0.25));

    // 3. Recombine into filteredFbo
    const comp = programs.filterBloomCompositeProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(comp);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, comp, 'uOrigTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, pool.halfA.tex);
    gl.uniform1i(getUniformLoc(gl, comp, 'uBloomTightTex'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, pool.quarterA.tex);
    gl.uniform1i(getUniformLoc(gl, comp, 'uBloomWideTex'), 2);
    gl.uniform1f(getUniformLoc(gl, comp, 'uIntensity'), Math.max(0, filter.intensity / 100));
    gl.uniform1f(getUniformLoc(gl, comp, 'uMix'), Math.max(0, Math.min(1, filter.mix / 100)));
    drawQuad(comp, [0, 0, w, h], [w, h]);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'median') {
    const p = programs.filterMedianProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform1i(getUniformLoc(gl, p, 'uRadius'), Math.min(8, Math.round(filter.radius * pxScale)));
    drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
  } else if (filter.type === 'mosaic') {
    const p = programs.filterMosaicProg;
    const modeIdx = filter.mode === 'rectangle' ? 1 : filter.mode === 'hexagon' ? 2 : 0;
    const cellW =
      Math.max(2, filter.cellSize) *
      (filter.mode === 'rectangle' ? Math.max(0.25, filter.aspectRatio || 1) : 1);
    const cellH = Math.max(2, filter.cellSize);

    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform4f(getUniformLoc(gl, p, 'uVisDocRect'), visDoc.x, visDoc.y, visDoc.w, visDoc.h);
    gl.uniform2f(getUniformLoc(gl, p, 'uDocSize'), doc.width, doc.height);
    gl.uniform1i(getUniformLoc(gl, p, 'uMode'), modeIdx);
    gl.uniform2f(getUniformLoc(gl, p, 'uCellSize'), cellW, cellH);
    gl.uniform2f(getUniformLoc(gl, p, 'uOffset'), filter.offsetX || 0, filter.offsetY || 0);
    gl.uniform1f(getUniformLoc(gl, p, 'uRotRad'), ((filter.rotation || 0) * Math.PI) / 180);
    gl.uniform1i(getUniformLoc(gl, p, 'uCenterOnly'), filter.sampling === 'center' ? 1 : 0);
    drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'halftone') {
    const p = programs.filterHalftoneProg;
    const modeIdx =
      filter.mode === 'line'
        ? 1
        : filter.mode === 'cmyk'
        ? 2
        : filter.mode === 'pen' ? 4 : filter.mode === 'square'
        ? 3
        : 0;
    const pitch = Math.max(2, (filter.dotSize || 10) / Math.max(0.2, filter.frequency || 1));
    const contrastFactor = Math.pow(1 + (filter.contrast || 0) / 100, 1.5);
    const [ir, ig, ib] = hexToRgb(filter.inkColor || '#111111');
    const [pr, pg, pb] = hexToRgb(filter.paperColor || '#f8f6f0');

    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform4f(getUniformLoc(gl, p, 'uVisDocRect'), visDoc.x, visDoc.y, visDoc.w, visDoc.h);
    gl.uniform1i(getUniformLoc(gl, p, 'uMode'), modeIdx);
    gl.uniform1f(getUniformLoc(gl, p, 'uPitch'), pitch);
    gl.uniform1f(getUniformLoc(gl, p, 'uAngleRad'), (filter.angle * Math.PI) / 180);
    gl.uniform1f(getUniformLoc(gl, p, 'uContrastFactor'), contrastFactor);
    gl.uniform1f(getUniformLoc(gl, p, 'uSoftness'), Math.max(0, Math.min(1, filter.shapeSoftness / 100)));
    gl.uniform3f(getUniformLoc(gl, p, 'uInkColor'), ir / 255, ig / 255, ib / 255);
    gl.uniform3f(getUniformLoc(gl, p, 'uPaperColor'), pr / 255, pg / 255, pb / 255);
    gl.uniform1f(getUniformLoc(gl, p, 'uPreserveColor'), filter.preserveSourceColor ? 1 : 0);
    gl.uniform4f(
      getUniformLoc(gl, p, 'uCmykAnglesRad'),
      (filter.cmykAngles.c * Math.PI) / 180,
      (filter.cmykAngles.m * Math.PI) / 180,
      (filter.cmykAngles.y * Math.PI) / 180,
      (filter.cmykAngles.k * Math.PI) / 180
    );
    gl.uniform1f(getUniformLoc(gl, p, 'uChannelSep'), Math.max(0, Math.min(1, filter.channelSeparation / 100)));
    drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'liquify') {
    const meshInt = Math.max(0, Math.min(1, (filter.meshIntensity ?? 100) / 100));
    if (meshInt <= 0.001 || (!liveLiquifyOverride && !filter.encodedFieldBase64)) {
      copyFboToFbo(dst, filteredFbo);
    } else {
      const dispEntry = getOrUploadLiquifyTexture(
        gl,
        pool,
        cacheKey,
        filter.gridWidth,
        filter.gridHeight,
        filter.maxDisplacementPx,
        filter.encodedFieldBase64,
        liveLiquifyOverride
      );
      const p = programs.filterLiquifyProg;
      gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
      gl.viewport(0, 0, w, h);
      gl.useProgram(p);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, dst.tex);
      gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, dispEntry.tex);
      gl.uniform1i(getUniformLoc(gl, p, 'uDispTex'), 1);
      gl.uniform2f(getUniformLoc(gl, p, 'uDispSize'), dispEntry.w, dispEntry.h);
      gl.uniform4f(getUniformLoc(gl, p, 'uVisDocRect'), visDoc.x, visDoc.y, visDoc.w, visDoc.h);
      gl.uniform2f(getUniformLoc(gl, p, 'uDocSize'), doc.width, doc.height);
      gl.uniform1f(getUniformLoc(gl, p, 'uMaxDispPx'), filter.maxDisplacementPx);
      gl.uniform1f(getUniformLoc(gl, p, 'uMeshIntensity'), meshInt);
      gl.uniform1i(getUniformLoc(gl, p, 'uEdgeMode'), filter.edgeMode === 'transparent' ? 1 : 0);
      drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  } else if (filter.type === 'height-map') {
    let sourceTex = dst.tex;
    const noiseRed = Math.max(0, Math.min(1, (filter.noiseReduction || 0) / 100));
    if (noiseRed > 0.01) {
      pool.halfB = ensureFbo(pool.halfB, w, h);
      const np = programs.filterReduceNoiseProg;
      gl.bindFramebuffer(gl.FRAMEBUFFER, pool.halfB.fbo);
      gl.viewport(0, 0, w, h);
      gl.useProgram(np);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, dst.tex);
      gl.uniform1i(getUniformLoc(gl, np, 'uTex'), 0);
      gl.uniform2f(getUniformLoc(gl, np, 'uTexelSize'), 1 / w, 1 / h);
      gl.uniform1f(getUniformLoc(gl, np, 'uLumStr'), noiseRed * 0.85);
      gl.uniform1f(getUniformLoc(gl, np, 'uChromaStr'), 0.0);
      gl.uniform1f(getUniformLoc(gl, np, 'uDetailPres'), 0.65);
      gl.uniform1f(getUniformLoc(gl, np, 'uEdgePres'), 0.65);
      gl.uniform1i(getUniformLoc(gl, np, 'uRadius'), 2);
      drawQuad(np, [0, 0, w, h], [w, h]);
      sourceTex = pool.halfB.tex;
    }

    const hasSmooth = (filter.smoothing || 0) > 0.15;
    pool.halfA = ensureFbo(pool.halfA, w, h);
    if (hasSmooth) {
      const blurSrcFbo: FboTarget = sourceTex === dst.tex ? dst : pool.halfB!;
      runGaussian(blurSrcFbo, pool.halfA, filter.smoothing * pxScale, 'clamp', 'balanced');
    }

    const curveTex = getOrUploadHeightCurveLut(gl, pool, filter.curvePoints);
    const p = programs.filterPbrHeightProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sourceTex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, hasSmooth ? pool.halfA.tex : sourceTex);
    gl.uniform1i(getUniformLoc(gl, p, 'uBlurTex'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, curveTex);
    gl.uniform1i(getUniformLoc(gl, p, 'uCurveLutTex'), 2);
    gl.uniform2f(getUniformLoc(gl, p, 'uTexelSize'), 1 / w, 1 / h);
    gl.uniform1i(getUniformLoc(gl, p, 'uSourceChannel'), scalarChannelIndex(filter.sourceChannel));
    gl.uniform1f(getUniformLoc(gl, p, 'uMinLevel'), filter.minLevel ?? 0);
    gl.uniform1f(getUniformLoc(gl, p, 'uMaxLevel'), filter.maxLevel ?? 1);
    gl.uniform1f(getUniformLoc(gl, p, 'uContrast'), (filter.contrast ?? 0) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uDetailPres'), (filter.detailPreservation ?? 75) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uMicroDetail'), (filter.microDetail ?? 0) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uHasSmooth'), hasSmooth ? 1 : 0);
    gl.uniform1f(getUniformLoc(gl, p, 'uInvert'), filter.invert ? 1 : 0);
    gl.uniform1f(getUniformLoc(gl, p, 'uReliefPreview'), filter.reliefPreviewEnabled ? 1 : 0);
    gl.uniform2f(
      getUniformLoc(gl, p, 'uLightAngles'),
      ((filter.lightAzimuthDeg ?? -45) * Math.PI) / 180,
      ((filter.lightElevationDeg ?? 45) * Math.PI) / 180
    );
    drawQuad(p, [0, 0, w, h], [w, h]);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'normal-map') {
    const extSrc =
      filter.sourceLayerId && ctx.resolveAuxLayerSource
        ? ctx.resolveAuxLayerSource(filter.sourceLayerId, 'layer')
        : null;
    let srcTex = dst.tex;
    let srcFbo: FboTarget = dst;
    if (extSrc) {
      const uploaded = getOrUploadAuxLayerTexture(gl, pool, `aux:${filter.sourceLayerId}`, extSrc, true);
      pool.workB = ensureFbo(pool.workB, w, h);
      // Copy into workB if smoothing/coarse blur needs FBO input
      srcTex = uploaded.tex;
      pool.halfB = ensureFbo(pool.halfB, w, h);
      const cp = programs.filterPbrPackProg;
      gl.bindFramebuffer(gl.FRAMEBUFFER, pool.halfB.fbo);
      gl.viewport(0, 0, w, h);
      gl.useProgram(cp);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, srcTex);
      gl.uniform1i(getUniformLoc(gl, cp, 'uTexR'), 0);
      gl.uniform1i(getUniformLoc(gl, cp, 'uTexG'), 0);
      gl.uniform1i(getUniformLoc(gl, cp, 'uTexB'), 0);
      gl.uniform1i(getUniformLoc(gl, cp, 'uTexA'), 0);
      gl.uniform4f(getUniformLoc(gl, cp, 'uMetaR'), 1, 1, 0, 0);
      gl.uniform4f(getUniformLoc(gl, cp, 'uMetaG'), 1, 2, 0, 0);
      gl.uniform4f(getUniformLoc(gl, cp, 'uMetaB'), 1, 3, 0, 0);
      gl.uniform4f(getUniformLoc(gl, cp, 'uMetaA'), 0, 0, 0, 1);
      gl.uniform2f(getUniformLoc(gl, cp, 'uRangeR'), 0, 1);
      gl.uniform2f(getUniformLoc(gl, cp, 'uRangeG'), 0, 1);
      gl.uniform2f(getUniformLoc(gl, cp, 'uRangeB'), 0, 1);
      gl.uniform2f(getUniformLoc(gl, cp, 'uRangeA'), 0, 1);
      gl.uniform1i(getUniformLoc(gl, cp, 'uPreviewChannel'), 0);
      drawQuad(cp, [0, 0, w, h], [w, h]);
      srcFbo = pool.halfB;
      srcTex = pool.halfB.tex;
    }

    const edgeG = filter.edgeMode === 'repeat' ? 'clamp' : filter.edgeMode;
    let baseFbo = srcFbo;
    if ((filter.smoothing || 0) > 0.15) {
      pool.quarterA = ensureFbo(pool.quarterA, w, h);
      runGaussian(srcFbo, pool.quarterA, filter.smoothing * pxScale, edgeG, 'balanced');
      baseFbo = pool.quarterA;
    }

    const detail01 = Math.max(0, Math.min(1, (filter.detailLevel ?? 65) / 100));
    pool.halfA = ensureFbo(pool.halfA, w, h);
    if (detail01 < 0.99) {
      runGaussian(baseFbo, pool.halfA, (1.5 + (1 - detail01) * 3.0) * pxScale, edgeG, 'balanced');
    }

    const signX = filter.invertX ? -1 : 1;
    const baseConvY = filter.convention === 'directx' ? -1 : 1;
    const signY = (filter.invertY ? -1 : 1) * baseConvY;

    const p = programs.filterPbrNormalProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, baseFbo.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, detail01 < 0.99 ? pool.halfA.tex : baseFbo.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uCoarseTex'), 1);
    gl.uniform2f(getUniformLoc(gl, p, 'uTexelSize'), 1 / w, 1 / h);
    gl.uniform1f(getUniformLoc(gl, p, 'uSampleRadius'), Math.max(1, filter.sampleRadius || 2));
    gl.uniform1f(getUniformLoc(gl, p, 'uStrength'), Math.max(0.05, filter.strength ?? 3.5));
    gl.uniform2f(getUniformLoc(gl, p, 'uScaleXY'), filter.scaleX ?? 1, filter.scaleY ?? 1);
    gl.uniform1f(getUniformLoc(gl, p, 'uDetailLevel'), detail01);
    gl.uniform1f(getUniformLoc(gl, p, 'uSignX'), signX);
    gl.uniform1f(getUniformLoc(gl, p, 'uSignY'), signY);
    gl.uniform1f(getUniformLoc(gl, p, 'uConvYFlip'), baseConvY);
    gl.uniform1f(getUniformLoc(gl, p, 'uNormalize'), filter.normalizeVectors !== false ? 1 : 0);
    gl.uniform1i(getUniformLoc(gl, p, 'uEdgeMode'), pbrEdgeModeIndex(filter.edgeMode));
    gl.uniform1f(getUniformLoc(gl, p, 'uLightPreview'), filter.lightPreviewEnabled ? 1 : 0);
    gl.uniform3f(
      getUniformLoc(gl, p, 'uLightParams'),
      ((filter.lightAzimuthDeg ?? -45) * Math.PI) / 180,
      ((filter.lightElevationDeg ?? 45) * Math.PI) / 180,
      (filter.lightIntensity ?? 120) / 100
    );
    drawQuad(p, [0, 0, w, h], [w, h]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'roughness-map') {
    pool.halfA = ensureFbo(pool.halfA, w, h);
    runGaussian(dst, pool.halfA, 2.2 * pxScale, 'clamp', 'balanced');

    const p = programs.filterPbrRoughnessProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, pool.halfA.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uVarBlurTex'), 1);
    gl.uniform2f(getUniformLoc(gl, p, 'uTexelSize'), 1 / w, 1 / h);
    gl.uniform1f(getUniformLoc(gl, p, 'uBaseRoughness'), (filter.baseRoughness ?? 55) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uDetailStrength'), (filter.detailStrength ?? 50) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uVarianceWeight'), (filter.varianceWeight ?? 55) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uContrast'), (filter.contrast ?? 0) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uMinLevel'), filter.minLevel ?? 0);
    gl.uniform1f(getUniformLoc(gl, p, 'uMaxLevel'), filter.maxLevel ?? 1);
    gl.uniform1f(getUniformLoc(gl, p, 'uInvert'), filter.invert ? 1 : 0);
    gl.uniform1f(getUniformLoc(gl, p, 'uGlossiness'), filter.outputMode === 'glossiness' ? 1 : 0);
    gl.uniform1f(getUniformLoc(gl, p, 'uSpecPreview'), filter.specularPreviewEnabled ? 1 : 0);
    gl.uniform2f(
      getUniformLoc(gl, p, 'uLightAngles'),
      ((filter.lightAzimuthDeg ?? -40) * Math.PI) / 180,
      ((filter.lightElevationDeg ?? 50) * Math.PI) / 180
    );
    drawQuad(p, [0, 0, w, h], [w, h]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'ambient-occlusion') {
    const extSrc =
      filter.sourceLayerId && ctx.resolveAuxLayerSource
        ? ctx.resolveAuxLayerSource(filter.sourceLayerId, 'layer')
        : null;
    const srcTex = extSrc
      ? getOrUploadAuxLayerTexture(gl, pool, `aux:${filter.sourceLayerId}`, extSrc, true).tex
      : dst.tex;
    const dirs = filter.quality === 'high' ? 12 : filter.quality === 'balanced' ? 8 : 6;
    const steps = filter.quality === 'high' ? 8 : filter.quality === 'balanced' ? 6 : 4;

    const atten01 = Math.max(0, Math.min(1, (filter.distanceAttenuation ?? 65) / 100));
    const aoContrast = Math.pow(1 + (filter.contrast ?? 0) / 100, 1.45);
    const p = programs.filterPbrAoProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform2f(getUniformLoc(gl, p, 'uTexelSize'), 1 / w, 1 / h);
    gl.uniform1f(getUniformLoc(gl, p, 'uRadiusPx'), Math.max(2, (filter.radius || 14) * pxScale));
    gl.uniform1f(getUniformLoc(gl, p, 'uIntensity'), Math.max(0.05, (filter.intensity ?? 120) / 100));
    gl.uniform1f(getUniformLoc(gl, p, 'uBias'), 0.06);
    gl.uniform1f(getUniformLoc(gl, p, 'uContrast'), aoContrast);
    gl.uniform1f(getUniformLoc(gl, p, 'uFalloff'), 0.5 + atten01 * 1.5);
    gl.uniform1i(getUniformLoc(gl, p, 'uDirs'), dirs);
    gl.uniform1i(getUniformLoc(gl, p, 'uSteps'), steps);
    gl.uniform1i(getUniformLoc(gl, p, 'uEdgeMode'), pbrEdgeModeIndex(filter.edgeMode));
    gl.uniform1f(getUniformLoc(gl, p, 'uInvert'), filter.invert ? 1 : 0);
    drawQuad(p, [0, 0, w, h], [w, h]);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'curvature-map') {
    const extSrc =
      filter.sourceLayerId && ctx.resolveAuxLayerSource
        ? ctx.resolveAuxLayerSource(filter.sourceLayerId, 'layer')
        : null;
    const srcTex = extSrc
      ? getOrUploadAuxLayerTexture(gl, pool, `aux:${filter.sourceLayerId}`, extSrc, true).tex
      : dst.tex;
    const outMode =
      filter.mode === 'convex'
        ? 1
        : filter.mode === 'concave'
        ? 2
        : 0;
    const detailWeight = Math.max(
      0,
      Math.min(1, ((filter.convexWeight ?? 100) + (filter.concaveWeight ?? 100)) / 200)
    );
    const curvContrast = Math.pow(1 + (filter.contrast ?? 0) / 100, 1.4);
    const p = programs.filterPbrCurvatureProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform2f(getUniformLoc(gl, p, 'uTexelSize'), 1 / w, 1 / h);
    gl.uniform1f(getUniformLoc(gl, p, 'uRadiusPx'), Math.max(1, (filter.radius || 2.5) * pxScale));
    gl.uniform1f(getUniformLoc(gl, p, 'uIntensity'), Math.max(0.05, filter.intensity ?? 2.5));
    gl.uniform1f(getUniformLoc(gl, p, 'uDetailWeight'), detailWeight);
    gl.uniform1f(getUniformLoc(gl, p, 'uContrast'), curvContrast);
    gl.uniform1i(getUniformLoc(gl, p, 'uEdgeMode'), pbrEdgeModeIndex(filter.edgeMode));
    gl.uniform1i(getUniformLoc(gl, p, 'uOutputMode'), outMode);
    gl.uniform1i(getUniformLoc(gl, p, 'uSourceMode'), filter.sourceKind === 'normal' ? 1 : 0);
    gl.uniform1f(getUniformLoc(gl, p, 'uInvert'), filter.invert ? 1 : 0);
    drawQuad(p, [0, 0, w, h], [w, h]);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'seamless-texture') {
    const blendFrac = Math.max(0.02, Math.min(0.48, (filter.blendWidth ?? 18) / 100));
    const soft01 = Math.max(0, Math.min(1, (filter.softness ?? 65) / 100));
    const freqRad = Math.max(2, Math.min(28, Math.round(Math.min(w, h) * blendFrac * 0.5 * (0.28 + soft01 * 0.45))));
    pool.halfA = ensureFbo(pool.halfA, w, h);
    runGaussian(dst, pool.halfA, freqRad, 'clamp', 'fast');

    pool.quarterA = ensureFbo(pool.quarterA, w, h);
    const eq01 = Math.max(0, Math.min(1, (filter.luminanceEqualization ?? 60) / 100));
    if (eq01 > 0.01) {
      runGaussian(dst, pool.quarterA, Math.max(8, Math.min(48, Math.round(Math.min(w, h) * 0.14))), 'clamp', 'fast');
    }

    const modeIdx =
      filter.mode === 'smart-edge-blend'
        ? 1
        : filter.mode === 'offset-repair'
        ? 2
        : filter.mode === 'mirror-symmetry'
        ? 3
        : 0;
    const p = programs.filterPbrSeamlessProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, pool.halfA.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uLowTex'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, eq01 > 0.01 ? pool.quarterA.tex : dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uMacroTex'), 2);
    gl.uniform3f(getUniformLoc(gl, p, 'uMeanColor'), 0.5, 0.5, 0.5);
    gl.uniform2f(getUniformLoc(gl, p, 'uSizePx'), w, h);
    gl.uniform2f(getUniformLoc(gl, p, 'uOffsetNorm'), (filter.offsetX ?? 50) / 100, (filter.offsetY ?? 50) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uPatternScale'), Math.max(0.25, Math.min(4, filter.patternScale || 1)));
    gl.uniform1f(getUniformLoc(gl, p, 'uTileH'), filter.tileHorizontal !== false ? 1 : 0);
    gl.uniform1f(getUniformLoc(gl, p, 'uTileV'), filter.tileVertical !== false ? 1 : 0);
    gl.uniform1i(getUniformLoc(gl, p, 'uMode'), modeIdx);
    gl.uniform1f(getUniformLoc(gl, p, 'uBlendFrac'), blendFrac);
    gl.uniform1f(getUniformLoc(gl, p, 'uDetailPres'), (filter.detailPreservation ?? 80) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uLumEq'), eq01);
    gl.uniform1f(getUniformLoc(gl, p, 'uPreview3x3'), filter.preview3x3 ? 1 : 0);
    gl.uniform1f(getUniformLoc(gl, p, 'uShowGuides'), filter.showSeamGuides ? 1 : 0);
    drawQuad(p, [0, 0, w, h], [w, h]);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'channel-packing') {
    const linearFilter = filter.resampleMode !== 'nearest';
    const bindRouteTex = (unit: number, route: ChannelRouteConfig): void => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      if (route.kind === 'constant') {
        gl.bindTexture(gl.TEXTURE_2D, dst.tex);
        return;
      }
      if ((route.kind === 'layer' || route.kind === 'mask') && route.layerId && ctx.resolveAuxLayerSource) {
        const srcPayload = ctx.resolveAuxLayerSource(route.layerId, route.kind === 'mask' ? 'mask' : 'layer');
        if (srcPayload) {
          const entry = getOrUploadAuxLayerTexture(
            gl,
            pool,
            `pack:${route.kind}:${route.layerId}`,
            srcPayload,
            linearFilter
          );
          gl.bindTexture(gl.TEXTURE_2D, entry.tex);
          return;
        }
      }
      gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    };

    const routeMeta = (route: ChannelRouteConfig): [number, number, number, number] => [
      route.kind === 'constant' ? 0 : 1,
      route.kind === 'mask' ? 1 : scalarChannelIndex(route.sourceChannel),
      route.invert ? 1 : 0,
      route.constantValue ?? 0,
    ];

    const previewCh =
      filter.previewChannel === 'rgb'
        ? 1
        : filter.previewChannel === 'r'
        ? 2
        : filter.previewChannel === 'g'
        ? 3
        : filter.previewChannel === 'b'
        ? 4
        : filter.previewChannel === 'a'
        ? 5
        : 0;

    const p = programs.filterPbrPackProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    bindRouteTex(0, filter.r);
    gl.uniform1i(getUniformLoc(gl, p, 'uTexR'), 0);
    bindRouteTex(1, filter.g);
    gl.uniform1i(getUniformLoc(gl, p, 'uTexG'), 1);
    bindRouteTex(2, filter.b);
    gl.uniform1i(getUniformLoc(gl, p, 'uTexB'), 2);
    bindRouteTex(3, filter.a);
    gl.uniform1i(getUniformLoc(gl, p, 'uTexA'), 3);

    gl.uniform4f(getUniformLoc(gl, p, 'uMetaR'), ...routeMeta(filter.r));
    gl.uniform4f(getUniformLoc(gl, p, 'uMetaG'), ...routeMeta(filter.g));
    gl.uniform4f(getUniformLoc(gl, p, 'uMetaB'), ...routeMeta(filter.b));
    gl.uniform4f(getUniformLoc(gl, p, 'uMetaA'), ...routeMeta(filter.a));

    gl.uniform2f(getUniformLoc(gl, p, 'uRangeR'), filter.r.minOut ?? 0, filter.r.maxOut ?? 1);
    gl.uniform2f(getUniformLoc(gl, p, 'uRangeG'), filter.g.minOut ?? 0, filter.g.maxOut ?? 1);
    gl.uniform2f(getUniformLoc(gl, p, 'uRangeB'), filter.b.minOut ?? 0, filter.b.maxOut ?? 1);
    gl.uniform2f(getUniformLoc(gl, p, 'uRangeA'), filter.a.minOut ?? 0, filter.a.maxOut ?? 1);
    gl.uniform1i(getUniformLoc(gl, p, 'uPreviewChannel'), previewCh);

    drawQuad(p, [0, 0, w, h], [w, h]);
    for (let u = 3; u >= 0; u--) {
      gl.activeTexture(gl.TEXTURE0 + u);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  } else if (filter.type === 'chromatic-aberration') {
    const p = programs.filterChromaticAberrationProg;
    const modeIdx =
      filter.mode === 'linear' ? 1 : filter.mode === 'radial' ? 2 : filter.mode === 'glitch' ? 3 : 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform4f(getUniformLoc(gl, p, 'uVisDocRect'), ...visArr);
    gl.uniform2f(getUniformLoc(gl, p, 'uDocSize'), doc.width, doc.height);
    gl.uniform1i(getUniformLoc(gl, p, 'uMode'), modeIdx);
    gl.uniform1f(getUniformLoc(gl, p, 'uIntensity'), (filter.intensity ?? 0) / 100);
    gl.uniform3f(getUniformLoc(gl, p, 'uShiftsPx'), filter.shiftR, filter.shiftG, filter.shiftB);
    gl.uniform1f(getUniformLoc(gl, p, 'uAngleRad'), ((filter.angle || 0) * Math.PI) / 180);
    gl.uniform2f(getUniformLoc(gl, p, 'uCenterNorm'), filter.centerX ?? 0.5, filter.centerY ?? 0.5);
    gl.uniform1f(getUniformLoc(gl, p, 'uRadiusNorm'), (filter.radius ?? 25) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uSoftness'), (filter.softness ?? 55) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uEdgeDistortion'), (filter.edgeDistortion ?? 45) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uMix'), Math.max(0, Math.min(1, (filter.mix ?? 100) / 100)));
    drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'add-noise') {
    const p = programs.filterAddNoiseProg;
    const modeIdx =
      filter.mode === 'uniform'
        ? 1
        : filter.mode === 'luminance'
        ? 2
        : filter.mode === 'chroma'
        ? 3
        : filter.mode === 'film-grain'
        ? 4
        : filter.mode === 'digital-iso'
        ? 5
        : filter.mode === 'sensor-noise'
        ? 6
        : filter.mode === 'scanned-film'
        ? 7
        : 0;
    const blendModeIdx =
      filter.blendMode === 'soft-light'
        ? 1
        : filter.blendMode === 'screen'
        ? 2
        : filter.blendMode === 'normal'
        ? 3
        : 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform4f(getUniformLoc(gl, p, 'uVisDocRect'), ...visArr);
    gl.uniform1i(getUniformLoc(gl, p, 'uMode'), modeIdx);
    gl.uniform1f(getUniformLoc(gl, p, 'uAmount'), (filter.amount ?? 0) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uGrainSize'), Math.max(0.5, filter.grainSize || 1));
    gl.uniform1f(getUniformLoc(gl, p, 'uDensity'), (filter.density ?? 85) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uRoughness'), (filter.roughness ?? 50) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uSoftness'), (filter.softness ?? 28) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uChromaStrength'), (filter.chromaStrength ?? 22) / 100);
    gl.uniform3f(
      getUniformLoc(gl, p, 'uToneWeights'),
      (filter.shadowWeight ?? 100) / 100,
      (filter.midtoneWeight ?? 100) / 100,
      (filter.highlightWeight ?? 100) / 100
    );
    gl.uniform1i(getUniformLoc(gl, p, 'uBlendMode'), blendModeIdx);
    gl.uniform1f(getUniformLoc(gl, p, 'uOpacity'), Math.max(0, Math.min(1, (filter.opacity ?? 100) / 100)));
    gl.uniform1f(getUniformLoc(gl, p, 'uSeed'), filter.seed ?? 4219);
    drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'lens-flare') {
    const p = programs.filterLensFlareProg;
    const [mr, mg, mb] = hexToRgb(filter.mainColor || '#ffd99e');
    const blendModeIdx =
      filter.blendMode === 'normal'
        ? 1
        : filter.blendMode === 'color-dodge'
        ? 2
        : filter.blendMode === 'lighten'
        ? 3
        : 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform4f(getUniformLoc(gl, p, 'uVisDocRect'), ...visArr);
    gl.uniform2f(getUniformLoc(gl, p, 'uDocSize'), doc.width, doc.height);
    gl.uniform2f(getUniformLoc(gl, p, 'uOrigin'), filter.centerX, filter.centerY);
    gl.uniform2f(getUniformLoc(gl, p, 'uTarget'), filter.targetX ?? 0.5, filter.targetY ?? 0.5);
    gl.uniform1f(getUniformLoc(gl, p, 'uIntensity'), (filter.intensity ?? 100) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uScale'), Math.max(0.2, filter.scale || 1));
    gl.uniform1f(getUniformLoc(gl, p, 'uExposure'), Math.max(0.2, filter.exposure || 1));
    gl.uniform1f(getUniformLoc(gl, p, 'uTemperature'), (filter.temperature ?? 0) / 100);
    gl.uniform3f(getUniformLoc(gl, p, 'uMainColor'), mr / 255, mg / 255, mb / 255);
    gl.uniform1f(getUniformLoc(gl, p, 'uAnamorphicStrength'), (filter.anamorphicStrength ?? 0) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uAnamorphicWidth'), (filter.anamorphicWidth ?? 65) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uStarRays'), filter.starburstRays ?? 8);
    gl.uniform1f(getUniformLoc(gl, p, 'uStarStrength'), (filter.starburstStrength ?? 60) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uAngleRad'), ((filter.angle || 0) * Math.PI) / 180);
    gl.uniform1i(getUniformLoc(gl, p, 'uIrisCount'), Math.min(12, Math.max(0, Math.round(filter.irisCount ?? 6))));
    gl.uniform1f(getUniformLoc(gl, p, 'uIrisSpacing'), filter.irisSpacing ?? 0.85);
    gl.uniform1f(getUniformLoc(gl, p, 'uIrisSize'), filter.irisSize ?? 1.0);
    gl.uniform1f(getUniformLoc(gl, p, 'uDispersion'), (filter.dispersion ?? 50) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uSoftness'), (filter.softness ?? 45) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uOpacity'), Math.max(0, Math.min(1, (filter.opacity ?? 100) / 100)));
    gl.uniform1i(getUniformLoc(gl, p, 'uBlendMode'), blendModeIdx);
    drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'neon-glow') {
    pool.workC = ensureFbo(pool.workC, w, h);
    pool.workD = ensureFbo(pool.workD, w, h);
    const outerR = Math.max(0.5, (filter.outerRadius ?? 24) * pxScale);
    const innerR = Math.max(0, (filter.innerRadius ?? 8) * pxScale);
    const sourceModeIdx =
      filter.sourceMode === 'luminance' ? 1 : filter.sourceMode === 'both' ? 2 : 0;

    if (sourceModeIdx === 0) {
      runGaussian(dst, pool.workC, outerR, 'transparent', 'balanced');
    } else {
      const ext = programs.filterBloomExtractProg;
      gl.bindFramebuffer(gl.FRAMEBUFFER, pool.workD.fbo);
      gl.viewport(0, 0, w, h);
      gl.useProgram(ext);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, dst.tex);
      gl.uniform1i(getUniformLoc(gl, ext, 'uTex'), 0);
      gl.uniform1f(getUniformLoc(gl, ext, 'uThreshold'), (filter.threshold ?? 45) / 100);
      gl.uniform1f(getUniformLoc(gl, ext, 'uSoftness'), 0.3);
      gl.uniform1f(getUniformLoc(gl, ext, 'uSaturation'), 1.0);
      gl.uniform1f(getUniformLoc(gl, ext, 'uTintEnabled'), 0);
      gl.uniform3f(getUniformLoc(gl, ext, 'uTintColor'), 1, 1, 1);
      drawQuad(ext, [0, 0, w, h], [w, h]);
      gl.bindTexture(gl.TEXTURE_2D, null);
      runGaussian(pool.workD, pool.workC, outerR, 'transparent', 'balanced');
    }

    if (innerR > 0.3) {
      runGaussian(dst, pool.workD, innerR, 'clamp', 'balanced');
    } else {
      copyFboToFbo(dst, pool.workD);
    }

    const [c1r, c1g, c1b] = hexToRgb(filter.color || '#00e5ff');
    const [c2r, c2g, c2b] = hexToRgb(filter.secondaryColor || '#ffffff');
    const blendModeIdx =
      filter.blendMode === 'normal'
        ? 1
        : filter.blendMode === 'color-dodge'
        ? 2
        : filter.blendMode === 'lighten'
        ? 3
        : 0;
    const p = programs.filterNeonGlowProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uOrigTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, pool.workC.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uOuterBlurTex'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, pool.workD.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uInnerBlurTex'), 2);
    gl.uniform1i(getUniformLoc(gl, p, 'uSourceMode'), sourceModeIdx);
    gl.uniform1f(getUniformLoc(gl, p, 'uThreshold'), (filter.threshold ?? 45) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uIntensity'), (filter.intensity ?? 135) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uSpread'), (filter.spread ?? 32) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uSoftness'), (filter.softness ?? 55) / 100);
    gl.uniform3f(getUniformLoc(gl, p, 'uColor'), c1r / 255, c1g / 255, c1b / 255);
    gl.uniform3f(getUniformLoc(gl, p, 'uSecondaryColor'), c2r / 255, c2g / 255, c2b / 255);
    gl.uniform1i(getUniformLoc(gl, p, 'uBlendMode'), blendModeIdx);
    gl.uniform1f(getUniformLoc(gl, p, 'uOpacity'), Math.max(0, Math.min(1, (filter.opacity ?? 100) / 100)));
    gl.uniform1f(getUniformLoc(gl, p, 'uKnockoutCore'), filter.knockoutCore ? 1 : 0);
    drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'vignette') {
    const p = programs.filterVignetteProg;
    const [vr, vg, vb] = hexToRgb(filter.color || '#080a0f');
    const modeIdx = filter.mode === 'lighten' ? 1 : filter.mode === 'tint' ? 2 : 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform4f(getUniformLoc(gl, p, 'uVisDocRect'), ...visArr);
    gl.uniform2f(getUniformLoc(gl, p, 'uDocSize'), doc.width, doc.height);
    gl.uniform1i(getUniformLoc(gl, p, 'uMode'), modeIdx);
    gl.uniform1f(getUniformLoc(gl, p, 'uIntensity'), Math.max(0, Math.min(1, (filter.intensity ?? 58) / 100)));
    gl.uniform1f(getUniformLoc(gl, p, 'uRadius'), (filter.radius ?? 68) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uRoundness'), (filter.roundness ?? 0) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uSoftness'), (filter.softness ?? 55) / 100);
    gl.uniform2f(getUniformLoc(gl, p, 'uCenterNorm'), filter.centerX ?? 0.5, filter.centerY ?? 0.5);
    gl.uniform3f(getUniformLoc(gl, p, 'uColor'), vr / 255, vg / 255, vb / 255);
    gl.uniform1f(getUniformLoc(gl, p, 'uRespectAspect'), filter.respectAspectRatio !== false ? 1 : 0);
    drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'duotone-tritone') {
    const p = programs.filterDuotoneTritoneProg;
    const [sr, sg, sb] = hexToRgb(filter.shadowColor || '#0e172a');
    const [mr, mg, mb] = hexToRgb(filter.midtoneColor || '#2563eb');
    const [hr, hg, hb] = hexToRgb(filter.highlightColor || '#fef08a');
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform1i(getUniformLoc(gl, p, 'uMode'), filter.mode === 'duotone' ? 0 : 1);
    gl.uniform3f(getUniformLoc(gl, p, 'uShadowColor'), sr / 255, sg / 255, sb / 255);
    gl.uniform3f(getUniformLoc(gl, p, 'uMidtoneColor'), mr / 255, mg / 255, mb / 255);
    gl.uniform3f(getUniformLoc(gl, p, 'uHighlightColor'), hr / 255, hg / 255, hb / 255);
    gl.uniform1f(getUniformLoc(gl, p, 'uMidPos'), filter.midtonePosition ?? 0.5);
    gl.uniform1f(getUniformLoc(gl, p, 'uContrast'), (filter.contrast ?? 0) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uCurveBias'), (filter.curveBias ?? 0) / 100);
    gl.uniform1i(getUniformLoc(gl, p, 'uInterpolation'), filter.interpolation === 'rgb' ? 1 : 0);
    gl.uniform1f(getUniformLoc(gl, p, 'uMix'), Math.max(0, Math.min(1, (filter.mix ?? 100) / 100)));
    drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'glass') {
    const p = programs.filterGlassProg;
    const m = glassMap(filter, doc.width, doc.height);
    const map = gl.createTexture();
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, map);
    const alignment = gl.getParameter(gl.UNPACK_ALIGNMENT);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, m.width, m.height, 0, gl.RED, gl.UNSIGNED_BYTE, m.pixels);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, alignment);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.uniform1i(getUniformLoc(gl, p, 'uMap'), 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform4f(getUniformLoc(gl, p, 'uVisDocRect'), ...visArr);
    gl.uniform4f(getUniformLoc(gl, p, 'uTile'), m.cx, m.cy, m.tileX, m.tileY);
    gl.uniform4f(getUniformLoc(gl, p, 'uWarp'), m.angle, m.twist, m.radius, m.strength);
    drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
    gl.deleteTexture(map);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'rgb-glitch') {
    const p = programs.filterRgbGlitchProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform4f(getUniformLoc(gl, p, 'uVisDocRect'), ...visArr);
    gl.uniform1f(getUniformLoc(gl, p, 'uAmount'), (filter.amount ?? 55) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uBlockSize'), Math.max(4, filter.blockSize || 28));
    gl.uniform1f(getUniformLoc(gl, p, 'uSliceDisp'), filter.sliceDisplacement ?? 34);
    gl.uniform1f(getUniformLoc(gl, p, 'uRgbTear'), filter.rgbTear ?? 22);
    gl.uniform1f(getUniformLoc(gl, p, 'uScanline'), (filter.scanlineIntensity ?? 30) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uInterference'), (filter.interferenceDensity ?? 45) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uDigitalNoise'), (filter.digitalNoise ?? 20) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uVerticalGlitch'), (filter.verticalGlitch ?? 15) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uSeed'), filter.seed ?? 1337);
    gl.uniform1f(getUniformLoc(gl, p, 'uMix'), Math.max(0, Math.min(1, (filter.mix ?? 100) / 100)));
    drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'tilt-shift' || filter.type === 'field-blur') {
    pool.workC = ensureFbo(pool.workC, w, h);
    pool.workD = ensureFbo(pool.workD, w, h);
    const field = filter.type === 'field-blur';
    const radius = field ? Math.max(...filter.pins.map(pin => pin.radius)) : filter.blurRadius;
    const blurR = Math.max(0, radius * pxScale);
    const quality = field ? 'high' : filter.quality;
    runGaussian(dst, pool.workC, blurR * (field ? 0.3 : 0.45), 'clamp', quality);
    runGaussian(dst, pool.workD, blurR, 'clamp', quality);

    const p = programs.filterTiltShiftProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uOrigTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, pool.workC.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uHalfBlurTex'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, pool.workD.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uFullBlurTex'), 2);
    gl.uniform4f(getUniformLoc(gl, p, 'uVisDocRect'), ...visArr);
    gl.uniform2f(getUniformLoc(gl, p, 'uDocSize'), doc.width, doc.height);
    if (field) {
      gl.uniform1i(getUniformLoc(gl, p, 'uMode'), 2);
      gl.uniform1i(getUniformLoc(gl, p, 'uPinCount'), filter.pins.length);
      gl.uniform3fv(getUniformLoc(gl, p, 'uPins[0]'), filter.pins.flatMap(pin =>
        [pin.x * doc.width, pin.y * doc.height, pin.radius / (radius || 1)]));
    } else {
      gl.uniform1i(getUniformLoc(gl, p, 'uMode'), filter.mode === 'radial' ? 1 : 0);
      gl.uniform1f(getUniformLoc(gl, p, 'uAngleRad'), ((filter.angle || 0) * Math.PI) / 180);
      gl.uniform2f(getUniformLoc(gl, p, 'uCenterNorm'), filter.centerX ?? 0.5, filter.centerY ?? 0.5);
      gl.uniform1f(getUniformLoc(gl, p, 'uFocusWidth'), (filter.focusWidth ?? 24) / 100);
      gl.uniform1f(getUniformLoc(gl, p, 'uTransSoftness'), (filter.transitionSoftness ?? 28) / 100);
      gl.uniform1f(getUniformLoc(gl, p, 'uSatBoost'), (filter.saturationBoost ?? 0) / 100);
      gl.uniform1f(getUniformLoc(gl, p, 'uContrastBoost'), (filter.contrastBoost ?? 0) / 100);
    }
    drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'prism-dispersion') {
    const p = programs.filterPrismDispersionProg;
    const modeIdx =
      filter.mode === 'radial-crystal' ? 1 : filter.mode === 'kaleido-edge' ? 2 : 0;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.uniform4f(getUniformLoc(gl, p, 'uVisDocRect'), ...visArr);
    gl.uniform2f(getUniformLoc(gl, p, 'uDocSize'), doc.width, doc.height);
    gl.uniform1i(getUniformLoc(gl, p, 'uMode'), modeIdx);
    gl.uniform1f(getUniformLoc(gl, p, 'uStrength'), (filter.strength ?? 0) * pxScale);
    gl.uniform1f(getUniformLoc(gl, p, 'uDispersion'), (filter.dispersion ?? 68) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uAngleRad'), ((filter.angle || 0) * Math.PI) / 180);
    gl.uniform2f(getUniformLoc(gl, p, 'uCenterNorm'), filter.centerX ?? 0.5, filter.centerY ?? 0.5);
    gl.uniform1f(getUniformLoc(gl, p, 'uFacetCount'), Math.max(2, filter.facetCount || 7));
    gl.uniform1f(getUniformLoc(gl, p, 'uSoftness'), (filter.softness ?? 42) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uMix'), Math.max(0, Math.min(1, (filter.mix ?? 100) / 100)));
    drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
    gl.bindTexture(gl.TEXTURE_2D, null);
  } else if (filter.type === 'bokeh-blur') {
    const p = programs.filterBokehBlurProg;
    let depthTex = dst.tex;
    if (filter.depthSource === 'layer' && filter.sourceLayerId && ctx.resolveAuxLayerSource) {
      const extSrc = ctx.resolveAuxLayerSource(filter.sourceLayerId, 'layer');
      if (extSrc) {
        depthTex = getOrUploadAuxLayerTexture(gl, pool, `aux:${filter.sourceLayerId}`, extSrc, true).tex;
      }
    }
    const shapeIdx =
      filter.apertureShape === 'hexagon'
        ? 1
        : filter.apertureShape === 'octagon'
        ? 2
        : filter.apertureShape === 'anamorphic'
        ? 3
        : filter.apertureShape === 'heart'
        ? 4
        : filter.apertureShape === 'star'
        ? 5
        : 0;
    const depthSrcIdx =
      filter.depthSource === 'layer' ? 1 : filter.depthSource === 'focal-mask' ? 2 : 0;
    const tapCount = filter.quality === 'fast' ? 24 : filter.quality === 'balanced' ? 44 : 64;
    const rPx = Math.max(1, (filter.radius || 16) * pxScale);

    // Half-res throughput path for large uniform bokeh on non-high quality
    const useHalfBokeh = depthSrcIdx === 0 && filter.quality !== 'high' && rPx > 18 && w >= 64 && h >= 64;
    const targetFbo = useHalfBokeh ? (pool.workC = ensureFbo(pool.workC, Math.max(1, Math.round(w * 0.5)), Math.max(1, Math.round(h * 0.5)))) : filteredFbo;

    gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo.fbo);
    gl.viewport(0, 0, targetFbo.w, targetFbo.h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, depthTex);
    gl.uniform1i(getUniformLoc(gl, p, 'uDepthTex'), 1);
    gl.uniform4f(getUniformLoc(gl, p, 'uVisDocRect'), ...visArr);
    gl.uniform2f(getUniformLoc(gl, p, 'uDocSize'), doc.width, doc.height);
    gl.uniform1f(getUniformLoc(gl, p, 'uRadiusPx'), useHalfBokeh ? rPx * 0.5 : rPx);
    gl.uniform1i(getUniformLoc(gl, p, 'uApertureShape'), shapeIdx);
    gl.uniform1f(getUniformLoc(gl, p, 'uBladeRotRad'), ((filter.bladeRotation || 0) * Math.PI) / 180);
    gl.uniform1f(getUniformLoc(gl, p, 'uBladeCurvature'), (filter.bladeCurvature ?? 22) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uHighlightBoost'), (filter.highlightBoost ?? 115) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uHighlightThresh'), (filter.highlightThreshold ?? 62) / 100);
    gl.uniform1i(getUniformLoc(gl, p, 'uTapCount'), tapCount);
    gl.uniform1f(getUniformLoc(gl, p, 'uEdgeOcclusion'), (filter.edgeOcclusion ?? 55) / 100);
    gl.uniform1i(getUniformLoc(gl, p, 'uDepthSource'), depthSrcIdx);
    gl.uniform1f(getUniformLoc(gl, p, 'uInvertDepth'), filter.invertDepth ? 1 : 0);
    gl.uniform1f(getUniformLoc(gl, p, 'uFocalDist'), (filter.focalDistance ?? 50) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uFocalRange'), Math.max(0.05, (filter.focalRange ?? 30) / 100));
    gl.uniform2f(getUniformLoc(gl, p, 'uFocusCenter'), filter.focusCenterX ?? 0.5, filter.focusCenterY ?? 0.5);
    gl.uniform1f(getUniformLoc(gl, p, 'uFocusRadius'), Math.max(0.05, (filter.focusRadius ?? 35) / 100));
    drawQuad(p, [0, 0, targetFbo.w, targetFbo.h], [targetFbo.w, targetFbo.h], 0, undefined, visArr);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);

    if (useHalfBokeh) {
      copyFboToFbo(targetFbo, filteredFbo);
    }
  } else if (filter.type === 'glassmorphism') {
    pool.workC = ensureFbo(pool.workC, w, h);
    pool.workD = ensureFbo(pool.workD, w, h);

    const shadowOn = Boolean(filter.shadowEnabled && (filter.shadowOpacity ?? 0) > 0.5);
    if (shadowOn) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, pool.workC.fbo);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const bp = programs.filterBlendOutputProg;
      gl.useProgram(bp);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, dst.tex);
      gl.uniform1i(getUniformLoc(gl, bp, 'uDstTex'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, dst.tex);
      gl.uniform1i(getUniformLoc(gl, bp, 'uFilteredTex'), 1);
      gl.uniform1i(getUniformLoc(gl, bp, 'uBlendMode'), 0);
      gl.uniform1f(getUniformLoc(gl, bp, 'uOpacity'), 0);
      gl.uniform1f(getUniformLoc(gl, bp, 'uBlendLinear'), 0);
      drawQuad(bp, [0, (filter.shadowOffsetY ?? 10) * pxScale, w, h], [w, h]);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, null);
      runGaussian(pool.workC, pool.workD, Math.max(0.5, (filter.shadowBlur ?? 24) * pxScale), 'transparent', 'balanced');
    }

    if (backdropFbo) {
      const blurR = Math.max(0, (filter.blurRadius ?? 22) * pxScale);
      if (backdropFbo.w === w && backdropFbo.h === h) {
        runGaussian(backdropFbo, pool.workC, blurR, 'clamp', 'balanced');
      } else {
        copyFboToFbo(backdropFbo, filteredFbo);
        runGaussian(filteredFbo, pool.workC, blurR, 'clamp', 'balanced');
      }
    } else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, pool.workC.fbo);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    const [tr, tg, tb] = hexToRgb(filter.tintColor || '#e6f4ff');
    const [rr, rg, rb] = hexToRgb(filter.rimColor || '#ffffff');
    const p = programs.filterGlassmorphismProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, filteredFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uShapeTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, pool.workC.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uBlurredBackdropTex'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, shadowOn ? pool.workD.tex : dst.tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uShadowTex'), 2);
    gl.uniform4f(getUniformLoc(gl, p, 'uVisDocRect'), ...visArr);
    gl.uniform1f(getUniformLoc(gl, p, 'uEdgeBevelPx'), (filter.edgeBevel ?? 14) * pxScale);
    gl.uniform1f(getUniformLoc(gl, p, 'uRefraction'), (filter.refraction ?? 38) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uSaturation'), (filter.saturation ?? 122) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uBrightness'), (filter.brightness ?? 6) / 100);
    gl.uniform3f(getUniformLoc(gl, p, 'uTintColor'), tr / 255, tg / 255, tb / 255);
    gl.uniform1f(getUniformLoc(gl, p, 'uTintOpacity'), (filter.tintOpacity ?? 18) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uFrostedGrain'), (filter.frostedGrain ?? 14) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uRimWidthPx'), (filter.rimWidth ?? 2.5) * pxScale);
    gl.uniform1f(getUniformLoc(gl, p, 'uRimIntensity'), (filter.rimIntensity ?? 78) / 100);
    gl.uniform3f(getUniformLoc(gl, p, 'uRimColor'), rr / 255, rg / 255, rb / 255);
    gl.uniform1f(getUniformLoc(gl, p, 'uSpecularAngleRad'), ((filter.specularAngle ?? -38) * Math.PI) / 180);
    gl.uniform1f(getUniformLoc(gl, p, 'uSpecularIntensity'), (filter.specularIntensity ?? 48) / 100);
    gl.uniform1f(getUniformLoc(gl, p, 'uShadowEnabled'), shadowOn ? 1 : 0);
    gl.uniform1f(getUniformLoc(gl, p, 'uShadowOpacity'), (filter.shadowOpacity ?? 28) / 100);
    drawQuad(p, [0, 0, w, h], [w, h], 0, undefined, visArr);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  // Composite filtered result over dst with Smart Filter Blend Mode & Opacity
  const blendIdx = BLEND_MODE_INDEX[style.blendMode] ?? 0;
  if (blendIdx === 0 && effectiveOpacity >= 0.999) {
    copyFboToFbo(filteredFbo, out);
    return;
  }

  const blendProg = programs.filterBlendOutputProg;
  gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
  gl.viewport(0, 0, out.w, out.h);
  gl.useProgram(blendProg);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, dst.tex);
  gl.uniform1i(getUniformLoc(gl, blendProg, 'uDstTex'), 0);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, filteredFbo.tex);
  gl.uniform1i(getUniformLoc(gl, blendProg, 'uFilteredTex'), 1);
  gl.uniform1i(getUniformLoc(gl, blendProg, 'uBlendMode'), blendIdx);
  gl.uniform1f(getUniformLoc(gl, blendProg, 'uOpacity'), effectiveOpacity);
  gl.uniform1f(getUniformLoc(gl, blendProg, 'uBlendLinear'), ctx.activeBlendLinear ? 1 : 0);
  drawQuad(blendProg, [0, 0, out.w, out.h], [out.w, out.h], 0, undefined, visArr);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, null);
}
