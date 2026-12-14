import { DocumentSettings, Layer, LayerMask } from '../../types/editor';
import { SurfaceStore } from '../SurfaceStore';
import { TiledSurface } from '../TiledSurface';
import { QualityBudgets, computeMaskBaseSignature } from '../compositorCache';
import {
  computeJfaStepsForRadius,
  getUniformLoc,
} from './shaders';
import {
  FboTarget,
  FeatheredMaskCacheEntry,
  PreparedMaskShaderInfo,
} from './types';

export interface MaskPassHost {
  getGl: () => WebGL2RenderingContext | null;
  getBlurProg: () => WebGLProgram | null;
  getSmoothRampProg: () => WebGLProgram | null;
  getJfaSeedProg: () => WebGLProgram | null;
  getJfaStepProg: () => WebGLProgram | null;
  getJfaResolveProg: () => WebGLProgram | null;
  getDummy1x1Tex: () => WebGLTexture | null;
  ensureFbo: (
    existing: FboTarget | null,
    w: number,
    h: number,
    channels?: 1 | 4,
    filter?: number
  ) => FboTarget;
  deleteFbo: (target: FboTarget | null) => void;
  copyFboToFbo: (src: FboTarget, dst: FboTarget) => void;
  drawQuad: (
    prog: WebGLProgram,
    rect: [number, number, number, number],
    targetSize: [number, number]
  ) => void;
  renderTiledSurfaceIntoFbo: (
    surface: TiledSurface,
    target: FboTarget,
    visDoc: { x: number; y: number; w: number; h: number },
    layerRect: { x: number; y: number; w: number; h: number; rotDeg: number },
    clearTarget?: boolean
  ) => void;
  touchVramCache: (key: string, bytes: number) => void;
  deleteVramKey: (key: string) => void;
  requestRerender: () => void;
}

/**
 * Manages R8 layer/filter mask textures, separable Gaussian feathering,
 * smooth ramp, and zero-readPixels Jump Flooding morphology on the GPU.
 */
export class WebGL2MaskPass {
  private featheredMaskCache = new Map<string, FeatheredMaskCacheEntry>();
  private maskAuxFbo: FboTarget | null = null;
  private jfaFboA: FboTarget | null = null;
  private jfaFboB: FboTarget | null = null;
  private lastMaskMaxCap = 0;

  public getLastMaskMaxCap(): number {
    return this.lastMaskMaxCap;
  }

  public getScratchVramBytes(): number {
    let bytes = 0;
    if (this.maskAuxFbo) bytes += this.maskAuxFbo.w * this.maskAuxFbo.h * (this.maskAuxFbo.channels ?? 4);
    if (this.jfaFboA) bytes += this.jfaFboA.w * this.jfaFboA.h * (this.jfaFboA.channels ?? 4);
    if (this.jfaFboB) bytes += this.jfaFboB.w * this.jfaFboB.h * (this.jfaFboB.channels ?? 4);
    return bytes;
  }

  public collectStats(addFbo: (f: FboTarget | null) => void): void {
    addFbo(this.maskAuxFbo);
    addFbo(this.jfaFboA);
    addFbo(this.jfaFboB);
    for (const m of this.featheredMaskCache.values()) {
      addFbo(m.fbo);
    }
  }

  public evictCacheKey(cacheKey: string, host: MaskPassHost): boolean {
    const entry = this.featheredMaskCache.get(cacheKey);
    if (!entry) return false;
    host.deleteFbo(entry.fbo);
    this.featheredMaskCache.delete(cacheKey);
    return true;
  }

  public pruneUnusedLayers(activeLayerIds: Set<string>, host: MaskPassHost): void {
    for (const [key, entry] of this.featheredMaskCache.entries()) {
      const lid = key.includes(':') ? key.slice(0, key.indexOf(':')) : key;
      if (!activeLayerIds.has(lid)) {
        host.deleteFbo(entry.fbo);
        this.featheredMaskCache.delete(key);
        host.deleteVramKey(`fmask:${key}`);
      }
    }
  }

  private rasterizeMaskSurfaceIntoFbo(
    surf: TiledSurface,
    fboOut: FboTarget,
    doc: DocumentSettings,
    mx: number,
    my: number,
    mw: number,
    mh: number,
    rotDeg: number,
    edgeFill: number,
    host: MaskPassHost
  ): void {
    const gl = host.getGl()!;
    const fw = fboOut.w;
    const fh = fboOut.h;

    gl.bindFramebuffer(gl.FRAMEBUFFER, fboOut.fbo);
    gl.viewport(0, 0, fw, fh);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(edgeFill, edgeFill, edgeFill, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);

    host.renderTiledSurfaceIntoFbo(
      surf,
      fboOut,
      { x: 0, y: 0, w: doc.width, h: doc.height },
      { x: mx, y: my, w: mw, h: mh, rotDeg },
      false
    );
  }

  private applyMaskFeatherBlur(
    fboOut: FboTarget,
    scaledRadius: number,
    edgeFill: number,
    host: MaskPassHost
  ): void {
    const gl = host.getGl()!;
    const fw = fboOut.w;
    const fh = fboOut.h;
    this.maskAuxFbo = host.ensureFbo(this.maskAuxFbo, fw, fh, fboOut.channels ?? 1);
    const blurP = host.getBlurProg()!;
    gl.useProgram(blurP);
    gl.uniform1f(getUniformLoc(gl, blurP, 'uRadius'), scaledRadius);
    gl.uniform4f(getUniformLoc(gl, blurP, 'uBorderColor'), edgeFill, edgeFill, edgeFill, 1.0);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(getUniformLoc(gl, blurP, 'uTex'), 0);
    gl.disable(gl.BLEND);

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.maskAuxFbo.fbo);
    gl.viewport(0, 0, fw, fh);
    gl.bindTexture(gl.TEXTURE_2D, fboOut.tex);
    gl.uniform2f(getUniformLoc(gl, blurP, 'uTexelStep'), 1 / fw, 0);
    host.drawQuad(blurP, [0, 0, fw, fh], [fw, fh]);
    gl.bindTexture(gl.TEXTURE_2D, null);

    gl.bindFramebuffer(gl.FRAMEBUFFER, fboOut.fbo);
    gl.bindTexture(gl.TEXTURE_2D, this.maskAuxFbo.tex);
    gl.uniform2f(getUniformLoc(gl, blurP, 'uTexelStep'), 0, 1 / fh);
    host.drawQuad(blurP, [0, 0, fw, fh], [fw, fh]);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private applyMaskSmoothGpu(
    fboOut: FboTarget,
    scaledRadius: number,
    edgeFill: number,
    host: MaskPassHost
  ): void {
    const gl = host.getGl()!;
    const fw = fboOut.w;
    const fh = fboOut.h;
    this.applyMaskFeatherBlur(fboOut, scaledRadius, edgeFill, host);
    this.maskAuxFbo = host.ensureFbo(this.maskAuxFbo, fw, fh, fboOut.channels ?? 1);
    const prog = host.getSmoothRampProg()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.maskAuxFbo.fbo);
    gl.viewport(0, 0, fw, fh);
    gl.disable(gl.BLEND);
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fboOut.tex);
    gl.uniform1i(getUniformLoc(gl, prog, 'uTex'), 0);
    host.drawQuad(prog, [0, 0, fw, fh], [fw, fh]);
    gl.bindTexture(gl.TEXTURE_2D, null);
    host.copyFboToFbo(this.maskAuxFbo, fboOut);
  }

  private applyMaskExpandContractGpu(
    fboOut: FboTarget,
    expandContractPx: number,
    edgeFill: number,
    host: MaskPassHost
  ): void {
    const gl = host.getGl()!;
    const fw = fboOut.w;
    const fh = fboOut.h;
    const radius = Math.abs(expandContractPx);
    const modeExpand = expandContractPx > 0 ? 1 : 0;

    this.jfaFboA = host.ensureFbo(this.jfaFboA, fw, fh, 4, gl.NEAREST);
    this.jfaFboB = host.ensureFbo(this.jfaFboB, fw, fh, 4, gl.NEAREST);
    this.maskAuxFbo = host.ensureFbo(this.maskAuxFbo, fw, fh, fboOut.channels ?? 1);

    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);

    const seedP = host.getJfaSeedProg()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.jfaFboA.fbo);
    gl.viewport(0, 0, fw, fh);
    gl.useProgram(seedP);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fboOut.tex);
    gl.uniform1i(getUniformLoc(gl, seedP, 'uMaskTex'), 0);
    gl.uniform1f(getUniformLoc(gl, seedP, 'uModeExpand'), modeExpand);
    gl.uniform1f(getUniformLoc(gl, seedP, 'uEdgeFill'), edgeFill);
    gl.uniform2i(getUniformLoc(gl, seedP, 'uSize'), fw, fh);
    host.drawQuad(seedP, [0, 0, fw, fh], [fw, fh]);

    const stepP = host.getJfaStepProg()!;
    gl.useProgram(stepP);
    gl.uniform1i(getUniformLoc(gl, stepP, 'uSeedTex'), 0);
    gl.uniform2i(getUniformLoc(gl, stepP, 'uSize'), fw, fh);
    let readJfa = this.jfaFboA;
    let writeJfa = this.jfaFboB;
    for (const step of computeJfaStepsForRadius(radius)) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, writeJfa.fbo);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, readJfa.tex);
      gl.uniform1i(getUniformLoc(gl, stepP, 'uStep'), step);
      host.drawQuad(stepP, [0, 0, fw, fh], [fw, fh]);
      const tmp = readJfa;
      readJfa = writeJfa;
      writeJfa = tmp;
    }

    const resP = host.getJfaResolveProg()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.maskAuxFbo.fbo);
    gl.useProgram(resP);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fboOut.tex);
    gl.uniform1i(getUniformLoc(gl, resP, 'uOrigMaskTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, readJfa.tex);
    gl.uniform1i(getUniformLoc(gl, resP, 'uSeedTex'), 1);
    gl.uniform1f(getUniformLoc(gl, resP, 'uModeExpand'), modeExpand);
    gl.uniform1f(getUniformLoc(gl, resP, 'uRadius'), radius);
    host.drawQuad(resP, [0, 0, fw, fh], [fw, fh]);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);

    host.copyFboToFbo(this.maskAuxFbo, fboOut);
  }

  public prepareMaskForShader(
    layer: Layer,
    mask: LayerMask,
    doc: DocumentSettings,
    surfaceStore: SurfaceStore,
    budgets: QualityBudgets | undefined,
    cacheSuffix: 'mask' | 'fmask',
    host: MaskPassHost
  ): PreparedMaskShaderInfo | null {
    const gl = host.getGl()!;
    const cacheKey = `${layer.id}:${cacheSuffix}`;
    const surf = mask.surfaceId
      ? surfaceStore.get(mask.surfaceId)
      : surfaceStore.ensureFromDataUrl(
          `${cacheSuffix}_${layer.id}`,
          Math.max(1, Math.round(mask.width || doc.width)),
          Math.max(1, Math.round(mask.height || doc.height)),
          mask.imageDataUrl,
          [(mask.backgroundValue ?? 255), (mask.backgroundValue ?? 255), (mask.backgroundValue ?? 255), 255],
          () => host.requestRerender(),
          doc.colorSpace === 'display-p3' ? 'display-p3' : 'srgb',
          1
        );

    if (!surf) return null;

    const edgeFill = (mask.backgroundValue ?? 255) === 0 ? 0.0 : 1.0;
    const density01 = Math.max(0, Math.min(1, (mask.density ?? 100) / 100));
    const featherPx = Math.max(0, mask.feather ?? 0);
    const expandContractPx = mask.expandContract ?? 0;
    const smoothPx = Math.max(0, mask.smooth ?? 0);
    const hasMorphology = Math.abs(expandContractPx) > 0.25 || smoothPx > 0.25;
    const mw = mask.width || doc.width;
    const mh = mask.height || doc.height;
    const mx = mask.x || 0;
    const my = mask.y || 0;
    const rotDeg = mask.rotation || 0;

    const maxDim = Math.max(doc.width, doc.height);
    const fallbackCap = hasMorphology ? 768 : 1024;
    const rawCap = budgets
      ? hasMorphology
        ? budgets.maskMorphologyCap
        : budgets.maskFeatherCap
      : Math.min(maxDim, fallbackCap);
    const targetCap = hasMorphology ? Math.min(4096, rawCap) : rawCap;

    const baseSig = computeMaskBaseSignature(mask, cacheKey, doc, surfaceStore);
    const sig = `${baseSig}|cap=${targetCap}`;
    const cached = this.featheredMaskCache.get(cacheKey);

    if (cached && (cached.sig === sig || (cached.baseSig === baseSig && cached.maxCap >= targetCap))) {
      host.touchVramCache(`fmask:${cacheKey}`, cached.fbo.w * cached.fbo.h);
      this.lastMaskMaxCap = cached.maxCap;
      return {
        tex: cached.fbo.tex,
        preprocessedDocSpace: true,
        singleChannel: (cached.fbo.channels ?? 1) === 1,
        rect: [0, 0, doc.width, doc.height],
        rotRad: 0,
        density01,
        edgeFill,
      };
    }

    const workScale = Math.min(1, targetCap / Math.max(1, maxDim));
    const fw = Math.max(1, Math.round(doc.width * workScale));
    const fh = Math.max(1, Math.round(doc.height * workScale));

    for (let unit = 0; unit <= 2; unit++) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    gl.activeTexture(gl.TEXTURE0);

    const fboOut = host.ensureFbo(cached?.fbo || null, fw, fh, 1);
    this.rasterizeMaskSurfaceIntoFbo(surf, fboOut, doc, mx, my, mw, mh, rotDeg, edgeFill, host);

    if (smoothPx > 0.25) {
      this.applyMaskSmoothGpu(fboOut, smoothPx * workScale, edgeFill, host);
    }
    if (Math.abs(expandContractPx) > 0.25) {
      this.applyMaskExpandContractGpu(fboOut, expandContractPx * workScale, edgeFill, host);
    }
    if (featherPx > 0.25) {
      this.applyMaskFeatherBlur(fboOut, featherPx * workScale, edgeFill, host);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const entry: FeatheredMaskCacheEntry = { sig, baseSig, maxCap: targetCap, fbo: fboOut };
    this.featheredMaskCache.set(cacheKey, entry);
    host.touchVramCache(`fmask:${cacheKey}`, fw * fh);
    this.lastMaskMaxCap = targetCap;
    return {
      tex: fboOut.tex,
      preprocessedDocSpace: true,
      singleChannel: true,
      rect: [0, 0, doc.width, doc.height],
      rotRad: 0,
      density01,
      edgeFill,
    };
  }

  public bindMaskUniforms(
    gl: WebGL2RenderingContext,
    prog: WebGLProgram,
    maskInfo: PreparedMaskShaderInfo | null,
    dummy1x1Tex: WebGLTexture | null
  ): void {
    gl.activeTexture(gl.TEXTURE2);
    if (maskInfo) {
      gl.bindTexture(gl.TEXTURE_2D, maskInfo.tex);
      gl.uniform1i(getUniformLoc(gl, prog, 'uMaskTex'), 2);
      gl.uniform1f(getUniformLoc(gl, prog, 'uHasMask'), 1);
      gl.uniform4f(
        getUniformLoc(gl, prog, 'uMaskTransform'),
        maskInfo.rect[0],
        maskInfo.rect[1],
        maskInfo.rect[2],
        maskInfo.rect[3]
      );
      gl.uniform1f(getUniformLoc(gl, prog, 'uMaskRotRad'), maskInfo.rotRad);
      gl.uniform1f(getUniformLoc(gl, prog, 'uMaskDensity'), maskInfo.density01);
      gl.uniform1f(getUniformLoc(gl, prog, 'uMaskEdgeFill'), maskInfo.edgeFill);
      gl.uniform1f(
        getUniformLoc(gl, prog, 'uMaskPreprocessed'),
        maskInfo.preprocessedDocSpace ? 1 : 0
      );
      gl.uniform1f(
        getUniformLoc(gl, prog, 'uMaskSingleChannel'),
        maskInfo.singleChannel ? 1 : 0
      );
    } else {
      gl.bindTexture(gl.TEXTURE_2D, dummy1x1Tex);
      gl.uniform1i(getUniformLoc(gl, prog, 'uMaskTex'), 2);
      gl.uniform1f(getUniformLoc(gl, prog, 'uHasMask'), 0);
    }
  }

  public release(deleteFbo: (target: FboTarget | null) => void): void {
    for (const m of this.featheredMaskCache.values()) {
      deleteFbo(m.fbo);
    }
    this.featheredMaskCache.clear();
    deleteFbo(this.maskAuxFbo);
    deleteFbo(this.jfaFboA);
    deleteFbo(this.jfaFboB);
    this.maskAuxFbo = null;
    this.jfaFboA = null;
    this.jfaFboB = null;
    this.lastMaskMaxCap = 0;
  }
}
