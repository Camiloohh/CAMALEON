/**
 * WebGL 2 GPU Compositor Engine orchestrator for Camaleon (with Canvas 2D Tiled Fallback).
 *
 * Delegates shader linking, surface/vector texture management, R8 mask/JFA passes,
 * GPU histogram downsampling, layer styles, smart filters, and banded GPU export to focused modules
 * under `src/engine/webgl/`.
 */

import { passesBackdrop } from './passThrough';
import { lensPadding } from '../filters/rawLens';
import { filterView } from '../filters/rawFrame';
import { BlendMode, DocumentSettings, Layer, LayerMask } from '../types/editor';
import { AdjustmentLayerData, isProfessionalFilterType } from '../types/adjustments';
import { ProfessionalFilterData } from '../filters/types';
import { computeHistogram } from '../utils/adjustmentEngine';
import { isRasterBackedLayer } from '../utils/rasterBounds';
import { LayerStylesConfig, hasActiveLayerStyles } from '../utils/layerStyles';
import { isNonRectangularQuad, inverseQuad } from '../utils/perspectiveTransform';
import { computeVisibleDocAabb, docToScreen } from '../utils/viewportTransform';
import { BlendColorPolicy } from '../utils/colorManagement/types';
import { WorkingColorSpace } from '../utils/imageColorManagement';
import { getFilterUpstreamLayerIds } from '../pbr/dependencyGraph';
import { SurfaceStore } from './SurfaceStore';
import {
  CompositorQualityMode,
  DEFAULT_VRAM_BUDGET_BYTES,
  DocRect,
  LiveOverrideSigInput,
  QualityBudgets,
  ScissorBox,
  VisDocRect,
  VramLruTracker,
  analyzeCompositorStackPlan,
  computeDocRectScissorBox,
  computeGroupChildrenSignature,
  computeLeafContentSignature,
  computeLeafRawContentSignature,
  computePaddedCacheVisDoc,
  computeQualityBudgets,
  doesCacheVisDocCover,
  fastSerializeRef,
  hasActiveGlassmorphismEffect,
  hasActiveLensFlareEffect,
} from './compositorCache';
import { getUniformLoc, parseHexToVec4 } from './webgl/shaders';
import { renderCompositorCanvas2DFallback } from './webgl/canvas2DFallback';
import { renderWebGL2AdjustmentPass } from './webgl/adjustmentPass';
import { renderWebGL2GradientIntoFbo } from './webgl/gradientPass';
import {
  FilterPrograms,
  createFilterScratchPool,
  releaseFilterScratchPool,
  renderWebGL2FilterPass,
} from './webgl/filterPass';
import {
  LayerStylePassPhase,
  createLayerStyleScratchPool,
  releaseLayerStyleScratchPool,
  renderWebGL2LayerStylesPass,
} from './webgl/layerStylePass';
import {
  CoreCompositorPrograms,
  configureFinalBlitPassthroughHelper,
  releaseAllCompositorPrograms,
} from './webgl/shaderRegistry';
import { WebGL2HistogramPass } from './webgl/histogramPass';
import { MaskPassHost, WebGL2MaskPass } from './webgl/maskPass';
import { SurfaceTextureHost, WebGL2SurfaceTextureManager } from './webgl/surfaceTextureManager';
import { ExportRendererHost, WebGL2ExportRenderer } from './webgl/exportRenderer';
import {
  blendFboDirectHelper,
  createTex3D,
  deleteFboTarget,
  drawQuadHelper,
  ensureFboTarget,
  renderFilterMaskBlendPassHelper,
  resolveAuxLayerSourceForFilterHelper,
  sampleDocPixelFromCompositor,
  sampleLayerOriginalPixelFromSurface,
} from './webgl/glPrimitives';
import {
  ActiveStrokeRenderInfo,
  BLEND_MODE_INDEX,
  CachedLayerEntry,
  CachedTargetEntry,
  CompositorRenderState,
  CompositorStats,
  FboTarget,
  LiveLayerTransformOverride,
  PreparedMaskShaderInfo,
} from './webgl/types';

import { ContextLifecycle } from './webgl/contextLifecycle';
import { createCompositorContext } from './webgl/createContext';
import {
  FboPrecision,
  GpuPrecisionSupport,
  computeFboByteSize,
  resolveActiveFboPrecision,
} from './webgl/precisionPipeline';
import { loadPerformanceConfig } from './opfsSwapConfig';
export type {
  ActiveStrokeRenderInfo,
  CompositorRenderState,
  CompositorStats,
  LiveLayerTransformOverride,
};

export class WebGL2Compositor {
  private canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private maxTextureSize = 4096;
  private maxArrayTextureLayers = 256;
  private precisionSupport: GpuPrecisionSupport = {
    supportsRGBA16F: false,
    supportsRGBA32F: false,
    supportsHalfFloatLinear: false,
    preferredPrecision: '8u',
  };
  private preferLinear16f = loadPerformanceConfig().gpuPrecision === 'auto-16f';
  private activeFboPrecision: FboPrecision = '8u';
  private quadVao: WebGLVertexArrayObject | null = null;
  private quadVbo: WebGLBuffer | null = null;
  private tileArrayVao: WebGLVertexArrayObject | null = null;
  private tileInstanceVbo: WebGLBuffer | null = null;

  private programs: CoreCompositorPrograms = {
    tileCopyProg: null,
    tileArrayProg: null,
    compositeProg: null,
    blurProg: null,
    adjProg: null,
    filterMaskBlendProg: null,
    finalBlitProg: null,
    maskPreviewProg: null,
    gradientProg: null,
    maskSmoothRampProg: null,
    jfaSeedProg: null,
    jfaStepProg: null,
    jfaResolveProg: null,
    styleAlphaShiftProg: null,
    styleSdfCoverageProg: null,
    styleTintMaskProg: null,
    clipUnpremultBaseProg: null,
    clipApplyAlphaProg: null,
    perspectiveBlitProg: null,
  };
  private filterPrograms: FilterPrograms | null = null;

  private pingA: FboTarget | null = null;
  private pingB: FboTarget | null = null;
  private perspectiveSrcFbo: FboTarget | null = null;
  private groupA: FboTarget | null = null;
  private groupB: FboTarget | null = null;
  private styleScratchPool = createLayerStyleScratchPool();
  private filterScratchPool = createFilterScratchPool();
  private lastOutputFbo: FboTarget | null = null;
  private lutTex: WebGLTexture | null = null;
  private gradLutTex: WebGLTexture | null = null;
  private gradLutSig = '';
  private dummy1x1Tex: WebGLTexture | null = null;
  private colorLut3DTex: WebGLTexture | null = null;
  private colorLut3DSig = '';
  private dummyLut3DTex: WebGLTexture | null = null;
  private activeBlendLinear = false;
  private lastBlendLinear = false;
  private activeCompareOriginal = false;

  private sceneCache: CachedTargetEntry | null = null;
  private prefixCache: CachedTargetEntry | null = null;
  private suffixCache: CachedTargetEntry | null = null;
  private layerCacheMap = new Map<string, CachedLayerEntry>();
  private smartBaseCacheMap = new Map<string, CachedLayerEntry>();
  private smartStepCacheMap = new Map<string, CachedTargetEntry>();
  private groupCacheMap = new Map<string, CachedTargetEntry>();
  private strokeOverlayFbo: FboTarget | null = null;
  private activeOverlayStrokeId: string | null = null;
  private activeOverlayVisKey = '';
  private activeOverlayPrefixSig = '';
  private activeOverlaySuffixSig = '';
  private settledRenderTimer: number | null = null;

  private vramLru = new VramLruTracker<string>();
  private framePinnedVramKeys = new Set<string>();

  private readonly surfaceTextures = new WebGL2SurfaceTextureManager();
  private readonly maskPass = new WebGL2MaskPass();
  private readonly histogramPass = new WebGL2HistogramPass();
  private readonly exportRenderer = new WebGL2ExportRenderer();

  private lastState: CompositorRenderState | null = null;
  private activeRenderLayers: Layer[] = [];
  private activeRenderSurfaceStore: SurfaceStore | null = null;
  private lastVisDoc: { x: number; y: number; w: number; h: number } | null = null;
  private readonly context: ContextLifecycle;
  private get contextLost() { return this.context.isLost; }
  private lastRenderMs = 0;
  private lastFboW = 0;
  private lastFboH = 0;
  private lastQualityMode: CompositorQualityMode = 'settled';
  private lastDrawingColorSpace: WorkingColorSpace = 'srgb';
  private statsCounters = {
    sceneCacheHits: 0,
    prefixCacheHits: 0,
    suffixCacheHits: 0,
    groupCacheHits: 0,
    layerCacheHits: 0,
    incrementalScissorPasses: 0,
    strokeOverlayPasses: 0,
    fullRebuilds: 0,
    maskHighResUpgrades: 0,
  };

  private onContextLostChangeCb: ((lost: boolean) => void) | null = null;

  private readonly surfaceTextureHost: SurfaceTextureHost = {
    getGl: () => this.gl,
    getMaxTextureSize: () => this.maxTextureSize,
    getMaxArrayTextureLayers: () => this.maxArrayTextureLayers,
    getTileCopyProg: () => this.programs.tileCopyProg,
    getTileArrayProg: () => this.programs.tileArrayProg,
    getTileArrayVao: () => this.tileArrayVao,
    getTileInstanceVbo: () => this.tileInstanceVbo,
    getDummy1x1Tex: () => this.dummy1x1Tex,
    drawQuad: (prog, rect, size, rotRad, center) =>
      this.drawQuad(prog, rect, size, rotRad, center),
    touchVramCache: (key, bytes) => this.touchVramCache(key, bytes),
    deleteVramKey: key => this.vramLru.delete(key),
    invalidateLayerCachesForAsyncAsset: layerId => {
      const cachedLayer = this.layerCacheMap.get(layerId);
      if (cachedLayer) cachedLayer.sig = '';
      for (const gEntry of this.groupCacheMap.values()) gEntry.sig = '';
      if (this.prefixCache) this.prefixCache.sig = '';
      if (this.suffixCache) this.suffixCache.sig = '';
      if (this.sceneCache) this.sceneCache.sig = '';
      if (this.lastState) this.render(this.lastState);
    },
  };

  private readonly maskPassHost: MaskPassHost = {
    getGl: () => this.gl,
    getBlurProg: () => this.programs.blurProg,
    getSmoothRampProg: () => this.programs.maskSmoothRampProg,
    getJfaSeedProg: () => this.programs.jfaSeedProg,
    getJfaStepProg: () => this.programs.jfaStepProg,
    getJfaResolveProg: () => this.programs.jfaResolveProg,
    getDummy1x1Tex: () => this.dummy1x1Tex,
    ensureFbo: (ex, w, h, ch, filter) => this.ensureFbo(ex, w, h, ch, filter),
    deleteFbo: t => this.deleteFbo(t),
    copyFboToFbo: (s, d) => this.copyFboToFbo(s, d, null),
    drawQuad: (p, r, s) => this.drawQuad(p, r, s),
    renderTiledSurfaceIntoFbo: (surf, target, visDoc, rect, clear = true) =>
      this.surfaceTextures.renderTiledSurfaceIntoFbo(
        surf,
        target,
        visDoc,
        rect,
        clear,
        null,
        null,
        this.surfaceTextureHost
      ),
    touchVramCache: (k, b) => this.touchVramCache(k, b),
    deleteVramKey: k => this.vramLru.delete(k),
    requestRerender: () => {
      if (this.lastState) this.render(this.lastState);
    },
  };

  private readonly exportRendererHost: ExportRendererHost = {
    getGl: () => this.gl,
    isContextLost: () => this.contextLost,
    getMaxTextureSize: () => this.maxTextureSize,
    getCompositeProg: () => this.programs.compositeProg,
    getSvgImageCache: () => this.surfaceTextures.getSvgImageCache(),
    getActiveBlendLinear: () => this.activeBlendLinear,
    setActiveBlendLinear: v => {
      this.activeBlendLinear = v;
    },
    getActiveCompareOriginal: () => this.activeCompareOriginal,
    setActiveCompareOriginal: v => {
      this.activeCompareOriginal = v;
    },
    getDefaultBlendColorPolicy: () => this.lastState?.colorView?.blendColorPolicy,
    setActiveSceneRefs: (layers, store) => {
      this.activeRenderLayers = layers;
      this.activeRenderSurfaceStore = store;
    },
    ensureFbo: (ex, w, h, ch, filter) => this.ensureFbo(ex, w, h, ch, filter),
    deleteFbo: t => this.deleteFbo(t),
    copyFboToFbo: (s, d) => this.copyFboToFbo(s, d, null),
    drawQuad: (p, r, s) => this.drawQuad(p, r, s),
    bindMaskUniforms: (p, m) => this.bindMaskUniforms(p, m),
    prepareMaskForShader: (l, m, d, ss, b, suf) =>
      this.prepareMaskForShader(l, m, d, ss, b, suf),
    renderLeafRawIntoFbo: (l, d, ss, ov, tgt, vis, maxDim) =>
      this.renderLeafRawIntoFbo(l, d, ss, ov, tgt, vis, null, null, maxDim),
    renderAdjustmentPass: (dst, out, style, adj, doc, vis, maskInfo) =>
      this.renderAdjustmentPass(dst, out, style, adj, doc, vis, maskInfo, null),
    renderProfessionalFilterPass: (dst, out, style, filter, doc, vis, ck, backdrop) =>
      this.renderProfessionalFilterPass(
        dst,
        out,
        style,
        filter,
        doc,
        vis,
        ck,
        undefined,
        backdrop
      ),
    renderFilterMaskBlendPass: (base, filt, out, vis, maskInfo) =>
      this.renderFilterMaskBlendPass(base, filt, out, vis, maskInfo),
    blendFboDirect: (s, d, op) => this.blendFboDirect(s, d, op, null),
    runLayerStylesPass: (src, styles, pxScale, phase, bodyOverride, origin) =>
      this.runLayerStylesPass(src, styles, pxScale, phase, bodyOverride, origin),
    prepareClipBaseFbo: (b, c) => this.prepareClipBaseFbo(b, c),
    applyClipAlphaToFbo: (c, b, o) => this.applyClipAlphaToFbo(c, b, o),
  };

  constructor(
    canvas: HTMLCanvasElement,
    options?: { onContextLostChange?: (lost: boolean) => void }
  ) {
    this.canvas = canvas;
    this.onContextLostChangeCb = options?.onContextLostChange ?? null;
    this.context = new ContextLifecycle(canvas, {
      onLoss: () => this.onContextLostChangeCb?.(true),
      onRestore: () => this.restoreContext(),
      onDispose: () => this.releaseRenderResources(),
      onFontsReady: () => {
        if (!this.surfaceTextures.clearVectorTexturesForFontLoad(this.gl)) return;
        for (const lEntry of this.layerCacheMap.values()) lEntry.sig = '';
        for (const gEntry of this.groupCacheMap.values()) gEntry.sig = '';
        if (this.prefixCache) this.prefixCache.sig = '';
        if (this.suffixCache) this.suffixCache.sig = '';
        if (this.sceneCache) this.sceneCache.sig = '';
        if (this.lastState) this.render(this.lastState);
      },
    });
    this.initWebGL2();
  }

  public isContextLost(): boolean {
    return this.contextLost;
  }

  public setContextLostCallback(cb: ((lost: boolean) => void) | null): void {
    this.onContextLostChangeCb = cb;
  }

  private restoreContext(): void {
    this.releaseRenderResources();
    if (this.lastState?.surfaceStore) {
      for (const [, surf] of this.lastState.surfaceStore.entries()) {
        surf.gpuNeedsFullReset = true;
      }
    }
    this.initWebGL2();
    this.onContextLostChangeCb?.(false);
    if (this.lastState) this.render(this.lastState);
  }

  private initWebGL2(): void {
    try {
      const resources = createCompositorContext(this.canvas);
      if (!resources) {
        this.gl = null;
        return;
      }
      this.gl = resources.gl;
      this.maxTextureSize = resources.maxTextureSize;
      this.maxArrayTextureLayers = resources.maxArrayTextureLayers;
      this.programs = resources.programs;
      this.filterPrograms = resources.filterPrograms;
      this.quadVao = resources.quadVao;
      this.quadVbo = resources.quadVbo;
      this.tileArrayVao = resources.tileArrayVao;
      this.tileInstanceVbo = resources.tileInstanceVbo;
      this.lutTex = resources.lutTex;
      this.gradLutTex = resources.gradLutTex;
      this.gradLutSig = resources.gradLutSig;
      this.dummy1x1Tex = resources.dummy1x1Tex;
      this.dummyLut3DTex = resources.dummyLut3DTex;
      this.colorLut3DTex = resources.colorLut3DTex;
      this.colorLut3DSig = resources.colorLut3DSig;
      this.precisionSupport = resources.precisionSupport;
      this.activeFboPrecision = resolveActiveFboPrecision(
        this.precisionSupport,
        this.preferLinear16f
      );
    } catch {
      this.gl = null;
    }
  }

  public setPreferLinear16f(prefer: boolean): FboPrecision {
    this.preferLinear16f = Boolean(prefer);
    this.activeFboPrecision = resolveActiveFboPrecision(
      this.precisionSupport,
      this.preferLinear16f
    );
    return this.activeFboPrecision;
  }

  private ensureColorLut3DTexture(
    lut3D: { data: Uint8Array; size: number; signature: string } | null | undefined
  ): { tex: WebGLTexture; size: number } | null {
    const gl = this.gl;
    if (!gl || !lut3D || lut3D.data.length < lut3D.size * lut3D.size * lut3D.size * 4) {
      return null;
    }
    if (this.colorLut3DTex && this.colorLut3DSig === lut3D.signature) {
      return { tex: this.colorLut3DTex, size: lut3D.size };
    }
    if (this.colorLut3DTex) {
      gl.deleteTexture(this.colorLut3DTex);
    }
    this.colorLut3DTex = createTex3D(gl, lut3D.size, lut3D.data);
    this.colorLut3DSig = lut3D.signature;
    return { tex: this.colorLut3DTex, size: lut3D.size };
  }

  private touchVramCache(key: string, bytes: number): void {
    this.vramLru.touch(key, bytes);
    this.framePinnedVramKeys.add(key);
  }

  private evictVramEntry(key: string): void {
    const gl = this.gl;
    if (key.startsWith('vec:')) {
      this.surfaceTextures.evictVectorKey(key.slice(4), gl);
    } else if (key.startsWith('fmask:')) {
      this.maskPass.evictCacheKey(key.slice(6), this.maskPassHost);
    } else if (key.startsWith('layer:')) {
      const lid = key.slice(6);
      const l = this.layerCacheMap.get(lid);
      if (l) {
        this.deleteFbo(l.fbo);
        this.layerCacheMap.delete(lid);
      }
    } else if (key.startsWith('sbase:')) {
      const lid = key.slice(6);
      const sb = this.smartBaseCacheMap.get(lid);
      if (sb) {
        this.deleteFbo(sb.fbo);
        this.smartBaseCacheMap.delete(lid);
      }
    } else if (key.startsWith('sstep:')) {
      const sk = key.slice(6);
      const ss = this.smartStepCacheMap.get(sk);
      if (ss) {
        this.deleteFbo(ss.fbo);
        this.smartStepCacheMap.delete(sk);
      }
    } else if (key.startsWith('grp:')) {
      const gid = key.slice(4);
      const g = this.groupCacheMap.get(gid);
      if (g) {
        this.deleteFbo(g.fbo);
        this.groupCacheMap.delete(gid);
      }
    }
  }

  private computeFixedVramBytes(): number {
    let bytes =
      this.surfaceTextures.getFixedVramBytes() +
      this.maskPass.getScratchVramBytes() +
      this.histogramPass.getVramBytes();
    const addFbo = (f: FboTarget | null) => {
      if (f) bytes += computeFboByteSize(f.w, f.h, f.channels ?? 4, f.precision ?? '8u');
    };
    addFbo(this.pingA);
    addFbo(this.pingB);
    addFbo(this.perspectiveSrcFbo);
    addFbo(this.groupA);
    addFbo(this.groupB);
    addFbo(this.strokeOverlayFbo);
    addFbo(this.sceneCache?.fbo || null);
    addFbo(this.prefixCache?.fbo || null);
    addFbo(this.suffixCache?.fbo || null);
    return bytes;
  }

  private ensureFbo(
    existing: FboTarget | null,
    w: number,
    h: number,
    channels: 1 | 4 = 4,
    filter?: number,
    precision: FboPrecision = '8u'
  ): FboTarget {
    return ensureFboTarget(this.gl!, existing, w, h, channels, filter, precision);
  }

  private deleteFbo(target: FboTarget | null): void {
    deleteFboTarget(this.gl, target);
  }

  private drawQuad(
    prog: WebGLProgram,
    rect: [number, number, number, number],
    targetSize: [number, number],
    rotRad = 0,
    center?: [number, number],
    docRect: [number, number, number, number] = [0, 0, 1, 1],
    flipX = 1,
    flipY = 1
  ): void {
    drawQuadHelper(this.gl!, this.quadVao, prog, rect, targetSize, rotRad, center, docRect, flipX, flipY);
  }

  private copyFboToFbo(
    src: FboTarget,
    dst: FboTarget,
    scissorBox?: ScissorBox | null
  ): void {
    const gl = this.gl!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    gl.viewport(0, 0, dst.w, dst.h);
    gl.disable(gl.BLEND);
    if (scissorBox) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(scissorBox.x, scissorBox.y, scissorBox.width, scissorBox.height);
    }
    configureFinalBlitPassthroughHelper(
      gl,
      this.programs.finalBlitProg!,
      src.tex,
      this.dummyLut3DTex
    );
    this.drawQuad(this.programs.finalBlitProg!, [0, 0, dst.w, dst.h], [dst.w, dst.h]);
    if (scissorBox) {
      gl.disable(gl.SCISSOR_TEST);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private prepareClipBaseFbo(baseMaskFbo: FboTarget, clipAccFbo: FboTarget): void {
    const gl = this.gl!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, clipAccFbo.fbo);
    gl.viewport(0, 0, clipAccFbo.w, clipAccFbo.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    const prog = this.programs.clipUnpremultBaseProg!;
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, baseMaskFbo.tex);
    gl.uniform1i(getUniformLoc(gl, prog, 'uBaseMaskTex'), 0);
    this.drawQuad(prog, [0, 0, clipAccFbo.w, clipAccFbo.h], [clipAccFbo.w, clipAccFbo.h]);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private applyClipAlphaToFbo(
    contentFbo: FboTarget,
    baseMaskFbo: FboTarget,
    outFbo: FboTarget
  ): void {
    const gl = this.gl!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, outFbo.fbo);
    gl.viewport(0, 0, outFbo.w, outFbo.h);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    const prog = this.programs.clipApplyAlphaProg!;
    gl.useProgram(prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, contentFbo.tex);
    gl.uniform1i(getUniformLoc(gl, prog, 'uContentTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, baseMaskFbo.tex);
    gl.uniform1i(getUniformLoc(gl, prog, 'uBaseMaskTex'), 1);
    this.drawQuad(prog, [0, 0, outFbo.w, outFbo.h], [outFbo.w, outFbo.h]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  private runLayerStylesPass(
    srcFbo: FboTarget,
    styles: LayerStylesConfig,
    pxScale: number,
    phase: LayerStylePassPhase = 'all',
    bodyOverrideFbo?: FboTarget,
    origin?: VisDocRect
  ): FboTarget {
    return renderWebGL2LayerStylesPass(
      {
        gl: this.gl!,
        programs: {
          styleAlphaShiftProg: this.programs.styleAlphaShiftProg!,
          styleSdfCoverageProg: this.programs.styleSdfCoverageProg!,
          styleTintMaskProg: this.programs.styleTintMaskProg!,
          blurProg: this.programs.blurProg!,
          compositeProg: this.programs.compositeProg!,
          jfaSeedProg: this.programs.jfaSeedProg!,
          jfaStepProg: this.programs.jfaStepProg!,
          finalBlitProg: this.programs.finalBlitProg!,
        },
        activeBlendLinear: this.activeBlendLinear,
        ensureFbo: (ex, w, h) => this.ensureFbo(ex, w, h),
        copyFboToFbo: (s, d) => this.copyFboToFbo(s, d, null),
        drawQuad: (prog, rect, size) => this.drawQuad(prog, rect, size),
      },
      this.styleScratchPool,
      srcFbo,
      styles,
      pxScale,
      phase,
      bodyOverrideFbo, origin
    );
  }

  private blendFboDirect(
    srcFbo: FboTarget,
    dstFbo: FboTarget,
    opacity: number,
    scissorBox?: ScissorBox | null
  ): void {
    blendFboDirectHelper(
      this.gl!,
      this.programs.tileCopyProg!,
      srcFbo,
      dstFbo,
      opacity,
      (p, r, s) => this.drawQuad(p, r, s),
      scissorBox
    );
  }

  private prepareMaskForShader(
    layer: Layer,
    mask: LayerMask,
    doc: DocumentSettings,
    surfaceStore: SurfaceStore,
    budgets?: QualityBudgets,
    cacheSuffix: 'mask' | 'fmask' = 'mask'
  ): PreparedMaskShaderInfo | null {
    return this.maskPass.prepareMaskForShader(
      layer,
      mask,
      doc,
      surfaceStore,
      budgets,
      cacheSuffix,
      this.maskPassHost
    );
  }

  private bindMaskUniforms(
    prog: WebGLProgram,
    maskInfo: PreparedMaskShaderInfo | null
  ): void {
    this.maskPass.bindMaskUniforms(this.gl!, prog, maskInfo, this.dummy1x1Tex);
  }

  private uploadLut(rLut: Uint8Array, gLut: Uint8Array, bLut: Uint8Array): void {
    const gl = this.gl!;
    const rgba = new Uint8Array(256 * 4);
    for (let i = 0; i < 256; i++) {
      rgba[i * 4] = rLut[i];
      rgba[i * 4 + 1] = gLut[i];
      rgba[i * 4 + 2] = bLut[i];
      rgba[i * 4 + 3] = 255;
    }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lutTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
  }

  private renderAdjustmentPass(
    dst: FboTarget,
    out: FboTarget,
    style: { blendMode: BlendMode; opacity: number },
    adj: AdjustmentLayerData,
    doc: DocumentSettings,
    visDoc: { x: number; y: number; w: number; h: number },
    maskInfo: PreparedMaskShaderInfo | null,
    scissorBox?: ScissorBox | null
  ): void {
    renderWebGL2AdjustmentPass(
      {
        gl: this.gl!,
        prog: this.programs.adjProg!,
        lutTex: this.lutTex!,
        uploadLut: (r, g, b) => this.uploadLut(r, g, b),
        bindMaskUniforms: (p, m) => this.bindMaskUniforms(p, m),
        drawQuad: (p, rect, size, rot, center, docRect, flipX) =>
          this.drawQuad(p, rect, size, rot, center, docRect, flipX),
      },
      dst,
      out,
      style,
      adj,
      doc,
      visDoc,
      maskInfo,
      scissorBox,
      this.activeBlendLinear
    );
  }

  private renderProfessionalFilterPass(
    dst: FboTarget,
    out: FboTarget,
    style: { blendMode: BlendMode; opacity: number },
    filter: ProfessionalFilterData,
    doc: DocumentSettings,
    visDoc: { x: number; y: number; w: number; h: number },
    cacheKey: string,
    liveLiquifyOverride?: LiveLayerTransformOverride['liveLiquifyField'],
    backdropFbo?: FboTarget | null
  ): void {
    if (!this.gl || !this.filterPrograms) {
      this.copyFboToFbo(dst, out, null);
      return;
    }
    renderWebGL2FilterPass(
      {
        gl: this.gl,
        programs: this.filterPrograms,
        pool: this.filterScratchPool,
        activeBlendLinear: this.activeBlendLinear,
        ensureFbo: (ex, w, h) => this.ensureFbo(ex, w, h),
        copyFboToFbo: (s, d) => this.copyFboToFbo(s, d, null),
        drawQuad: (p, rect, size, rot, center, docRect, flipX) =>
          this.drawQuad(p, rect, size, rot, center, docRect, flipX),
        resolveAuxLayerSource: (id, kind) =>
          resolveAuxLayerSourceForFilterHelper(
            this.activeRenderLayers,
            this.activeRenderSurfaceStore,
            id,
            kind
          ),
      },
      dst,
      out,
      style,
      filter,
      doc,
      visDoc,
      cacheKey,
      liveLiquifyOverride ?? null,
      backdropFbo ?? null
    );
  }

  private renderFilterMaskBlendPass(
    baseFbo: FboTarget,
    filteredFbo: FboTarget,
    outFbo: FboTarget,
    visDoc: { x: number; y: number; w: number; h: number },
    maskInfo: PreparedMaskShaderInfo | null
  ): void {
    renderFilterMaskBlendPassHelper(
      this.gl!,
      this.programs.filterMaskBlendProg!,
      baseFbo,
      filteredFbo,
      outFbo,
      visDoc,
      maskInfo,
      (p, m) => this.bindMaskUniforms(p, m),
      (p, r, s) => this.drawQuad(p, r, s)
    );
  }

  public isWebGL2Available(): boolean {
    return Boolean(this.gl && !this.contextLost);
  }

  private scheduleSettledUpgradeIfNeeded(budgets: QualityBudgets, isStrokeActive: boolean): void {
    if (typeof window === 'undefined') return;
    if (this.settledRenderTimer !== null) {
      window.clearTimeout(this.settledRenderTimer);
      this.settledRenderTimer = null;
    }
    if (budgets.mode === 'interactive' && !isStrokeActive) {
      this.settledRenderTimer = window.setTimeout(() => {
        this.settledRenderTimer = null;
        if (this.lastState && !this.lastState.activeStroke?.isActive) {
          this.render({
            ...this.lastState,
            previewScale: 1,
            qualityMode: 'settled',
          });
        }
      }, 180);
    }
  }

  private renderLeafRawIntoFbo(
    layer: Layer,
    doc: DocumentSettings,
    surfaceStore: SurfaceStore,
    ov: LiveLayerTransformOverride | undefined,
    targetFbo: FboTarget,
    visDoc: { x: number; y: number; w: number; h: number },
    scissorBox?: ScissorBox | null,
    dirtyDocRect?: DocRect | null,
    maxVectorTexDim = 2048
  ): boolean {
    const gl = this.gl!;
    const lX = ov?.x ?? layer.x ?? 0;
    const lY = ov?.y ?? layer.y ?? 0;
    const lW = ov?.width ?? layer.width ?? doc.width;
    const lH = ov?.height ?? layer.height ?? doc.height;
    const lRot = ov?.rotation ?? layer.rotation ?? 0;

    if (
      ov?.quadCorners &&
      this.programs.perspectiveBlitProg &&
      isNonRectangularQuad(ov.quadCorners)
    ) {
      const invH = inverseQuad(ov.quadCorners);
      if (invH) {
        const srcW = Math.max(1, Math.round(lW));
        const srcH = Math.max(1, Math.round(lH));
        const maxSrcDim = Math.min(this.maxTextureSize, 2048);
        const scale = Math.min(1, maxSrcDim / Math.max(srcW, srcH));
        const fboW = Math.max(1, Math.round(srcW * scale));
        const fboH = Math.max(1, Math.round(srcH * scale));
        this.perspectiveSrcFbo = this.ensureFbo(this.perspectiveSrcFbo, fboW, fboH);
        const flatOv: LiveLayerTransformOverride = {
          ...ov,
          x: 0,
          y: 0,
          width: srcW,
          height: srcH,
          rotation: 0,
          quadCorners: undefined,
        };
        const hasSrc = this.renderLeafRawIntoFbo(
          layer,
          doc,
          surfaceStore,
          flatOv,
          this.perspectiveSrcFbo,
          { x: 0, y: 0, w: srcW, h: srcH },
          null,
          null,
          maxVectorTexDim
        );
        gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo.fbo);
        gl.viewport(0, 0, targetFbo.w, targetFbo.h);
        if (scissorBox) {
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(scissorBox.x, scissorBox.y, scissorBox.width, scissorBox.height);
        }
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.disable(gl.BLEND);
        if (hasSrc) {
          const prog = this.programs.perspectiveBlitProg;
          gl.useProgram(prog);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, this.perspectiveSrcFbo.tex);
          gl.uniform1i(getUniformLoc(gl, prog, 'uTex'), 0);
          const colMajor = new Float32Array([
            invH[0], invH[3], invH[6],
            invH[1], invH[4], invH[7],
            invH[2], invH[5], invH[8],
          ]);
          gl.uniformMatrix3fv(getUniformLoc(gl, prog, 'uInvHomography'), false, colMajor);
          this.drawQuad(
            prog,
            [0, 0, targetFbo.w, targetFbo.h],
            [targetFbo.w, targetFbo.h],
            0,
            undefined,
            [visDoc.x, visDoc.y, visDoc.w, visDoc.h]
          );
        }
        if (scissorBox) {
          gl.disable(gl.SCISSOR_TEST);
        }
        return hasSrc;
      }
    }

    let hasPixels = false;
    const effGradData =
      layer.type === 'gradient'
        ? ov?.gradientData ?? layer.gradientData
        : layer.type === 'smart_object' && layer.smartObjectData?.originalType === 'gradient'
        ? ov?.gradientData ?? layer.gradientData ?? layer.smartObjectData.originalGradientData
        : undefined;

    if (effGradData && this.programs.gradientProg && this.gradLutTex) {
      renderWebGL2GradientIntoFbo(
        {
          gl,
          prog: this.programs.gradientProg,
          gradLutTex: this.gradLutTex,
          getCachedLutSig: () => this.gradLutSig,
          setCachedLutSig: sig => {
            this.gradLutSig = sig;
          },
          drawQuad: (p, rect, size, rot, center, docRect, flipX) =>
            this.drawQuad(p, rect, size, rot, center, docRect, flipX),
        },
        effGradData,
        targetFbo,
        visDoc,
        scissorBox
      );
      return true;
    }

    const effSurfaceId = ov?.surfaceId ?? layer.surfaceId;
    const effRasterUrl =
      layer.imageDataUrl ||
      (layer.type === 'smart_object' ? layer.smartObjectData?.originalImageDataUrl : undefined);
    const hasVectorOrSvg = Boolean(
      (layer.objects && layer.objects.length > 0) ||
        layer.svgDataUrl ||
        (layer.type === 'smart_object' &&
          ((layer.smartObjectData?.originalObjects &&
            layer.smartObjectData.originalObjects.length > 0) ||
            Boolean(layer.smartObjectData?.originalSvgDataUrl)))
    );

    if (isRasterBackedLayer(layer)) {
      let surf = effSurfaceId ? surfaceStore.get(effSurfaceId) : undefined;
      if (!surf && effRasterUrl) {
        surf =
          surfaceStore.ensureFromDataUrl(
            effSurfaceId || `layer_${layer.id}`,
            Math.max(1, Math.round(layer.surfaceWidth || layer.width || doc.width)),
            Math.max(1, Math.round(layer.surfaceHeight || layer.height || doc.height)),
            effRasterUrl,
            [0, 0, 0, 0],
            () => {
              if (this.lastState) this.render(this.lastState);
            },
            doc.colorSpace === 'display-p3' ? 'display-p3' : 'srgb'
          ) || undefined;
      }
      if (surf && (surf.tiles.size > 0 || surf.defaultFill[3] > 0)) {
        this.surfaceTextures.renderTiledSurfaceIntoFbo(
          surf,
          targetFbo,
          visDoc,
          { x: lX, y: lY, w: lW, h: lH, rotDeg: lRot },
          true,
          scissorBox,
          dirtyDocRect,
          this.surfaceTextureHost
        );
        hasPixels = true;
      }
      if (ov?.cutoutOverlay) {
        const cutSurf = surfaceStore.get(ov.cutoutOverlay.surfaceId);
        if (cutSurf && (cutSurf.tiles.size > 0 || cutSurf.defaultFill[3] > 0)) {
          this.surfaceTextures.renderTiledSurfaceIntoFbo(
            cutSurf,
            targetFbo,
            visDoc,
            {
              x: ov.cutoutOverlay.x,
              y: ov.cutoutOverlay.y,
              w: ov.cutoutOverlay.width,
              h: ov.cutoutOverlay.height,
              rotDeg: ov.cutoutOverlay.rotation,
            },
            !hasPixels,
            scissorBox,
            dirtyDocRect,
            this.surfaceTextureHost
          );
          hasPixels = true;
        }
      }
      gl.disable(gl.BLEND);
    }

    if (!hasPixels && hasVectorOrSvg) {
      const vecTex = this.surfaceTextures.getOrUpdateVectorTexture(
        layer,
        doc,
        ov,
        maxVectorTexDim,
        this.surfaceTextureHost
      );
      if (vecTex) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo.fbo);
        gl.viewport(0, 0, targetFbo.w, targetFbo.h);
        if (scissorBox) {
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(scissorBox.x, scissorBox.y, scissorBox.width, scissorBox.height);
        }
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.disable(gl.BLEND);
        const scaleX = targetFbo.w / visDoc.w;
        const scaleY = targetFbo.h / visDoc.h;
        const prog = this.programs.tileCopyProg!;
        gl.useProgram(prog);
        gl.uniform1f(getUniformLoc(gl, prog, 'uSolidMode'), 0);
        gl.uniform1f(getUniformLoc(gl, prog, 'uAlpha'), 1);
        gl.uniform1f(getUniformLoc(gl, prog, 'uFlipY'), 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, vecTex.tex);
        gl.uniform1i(getUniformLoc(gl, prog, 'uTex'), 0);
        this.drawQuad(
          prog,
          [(lX - visDoc.x) * scaleX, (lY - visDoc.y) * scaleY, lW * scaleX, lH * scaleY],
          [targetFbo.w, targetFbo.h],
          (lRot * Math.PI) / 180
        );
        if (scissorBox) {
          gl.disable(gl.SCISSOR_TEST);
        }
        hasPixels = true;
      }
    }

    return hasPixels;
  }

  private getOrUpdateLeafLayerCache(
    layer: Layer,
    doc: DocumentSettings,
    surfaceStore: SurfaceStore,
    ov: LiveLayerTransformOverride | undefined,
    visDoc: { x: number; y: number; w: number; h: number },
    visKey: string,
    fboW: number,
    fboH: number,
    budgets: QualityBudgets,
    activeStroke: ActiveStrokeRenderInfo | null | undefined,
    scissorBox: ScissorBox | null | undefined,
    dirtyDocRect: DocRect | null | undefined,
    backdropFbo?: FboTarget | null
  ): CachedLayerEntry {
    const effFm = ov?.filterMask ?? layer.smartFiltersMask;
    const fmHasMorph = effFm
      ? Math.abs(effFm.expandContract ?? 0) > 0.25 || (effFm.smooth ?? 0) > 0.25
      : false;
    const fmCap = fmHasMorph ? budgets.maskMorphologyCap : budgets.maskFeatherCap;
    const contentSig = computeLeafContentSignature(
      layer,
      doc,
      surfaceStore,
      ov as LiveOverrideSigInput | undefined,
      fmCap,
      this.activeCompareOriginal
    );
    const existing = this.layerCacheMap.get(layer.id);
    const usesGlassBackdrop =
      !this.activeCompareOriginal &&
      hasActiveGlassmorphismEffect(layer, ov as LiveOverrideSigInput | undefined);

    if (
      !usesGlassBackdrop &&
      existing &&
      existing.sig === contentSig &&
      existing.visKey === visKey &&
      existing.fbo.w === fboW &&
      existing.fbo.h === fboH
    ) {
      this.touchVramCache(`layer:${layer.id}`, fboW * fboH * 4);
      this.statsCounters.layerCacheHits++;
      return existing;
    }

    const effSmartFilters =
      ov?.smartFiltersOverride !== undefined
        ? ov.smartFiltersOverride
        : layer.type === 'smart_object' && layer.smartFiltersEnabled !== false
        ? layer.smartFilters
        : undefined;
    const activeFilters = (effSmartFilters || []).filter(
      f => f.enabled && (f.opacity ?? 1) > 0
    );

    if (!this.activeCompareOriginal && activeFilters.length > 0) {
      const rawSig = computeLeafRawContentSignature(
        layer,
        doc,
        surfaceStore,
        ov as LiveOverrideSigInput | undefined
      );
      let baseEntry = this.smartBaseCacheMap.get(layer.id);
      if (
        !baseEntry ||
        baseEntry.sig !== rawSig ||
        baseEntry.visKey !== visKey ||
        baseEntry.fbo.w !== fboW ||
        baseEntry.fbo.h !== fboH
      ) {
        const baseFbo = this.ensureFbo(baseEntry?.fbo || null, fboW, fboH);
        const hasPixels = this.renderLeafRawIntoFbo(
          layer,
          doc,
          surfaceStore,
          ov,
          baseFbo,
          visDoc,
          null,
          null
        );
        baseEntry = { sig: rawSig, visKey, fbo: baseFbo, hasPixels };
        this.smartBaseCacheMap.set(layer.id, baseEntry);
      }
      this.touchVramCache(`sbase:${layer.id}`, fboW * fboH * 4);

      const hasStandaloneProcedural = hasActiveLensFlareEffect(
        layer,
        ov as LiveOverrideSigInput | undefined
      );
      if (!baseEntry.hasPixels && !hasStandaloneProcedural) {
        const emptyFbo = this.ensureFbo(existing?.fbo || null, fboW, fboH);
        const entry: CachedLayerEntry = { sig: contentSig, visKey, fbo: emptyFbo, hasPixels: false };
        this.layerCacheMap.set(layer.id, entry);
        this.touchVramCache(`layer:${layer.id}`, fboW * fboH * 4);
        return entry;
      }

      let prevFbo = baseEntry.fbo;
      let accSig = rawSig;
      let sawGlassStep = false;

      for (let i = 0; i < activeFilters.length; i++) {
        const f = activeFilters[i];
        if (f.data.type === 'glassmorphism') {
          sawGlassStep = true;
        }
        const liveLiq = f.data.type === 'liquify' ? ov?.liveLiquifyField : undefined;
        let extDepsSig = '';
        if (isProfessionalFilterType(f.data.type)) {
          const extIds = getFilterUpstreamLayerIds(f.data as ProfessionalFilterData);
          if (extIds.length > 0) {
            extDepsSig = extIds
              .map(eid => {
                const el = this.activeRenderLayers.find(x => x.id === eid);
                const es = el?.surfaceId ? this.activeRenderSurfaceStore?.get(el.surfaceId) : undefined;
                return `${eid}:${el?.surfaceVersion ?? 0}:${es?.version ?? 0}`;
              })
              .join(',');
          }
        }
        accSig += `|sf${i}:${f.id}:${f.blendMode}:${f.opacity}:${fastSerializeRef(f.data)}${
          liveLiq ? `:liq=${liveLiq.version}:${liveLiq.meshIntensity}:${liveLiq.edgeMode}` : ''
        }${extDepsSig ? `:deps=${extDepsSig}` : ''}`;
        const stepKey = `${layer.id}:${i}`;
        const existingStep = this.smartStepCacheMap.get(stepKey);
        if (
          !sawGlassStep &&
          existingStep &&
          existingStep.sig === accSig &&
          existingStep.visKey === visKey &&
          existingStep.fbo.w === fboW &&
          existingStep.fbo.h === fboH
        ) {
          this.touchVramCache(`sstep:${stepKey}`, fboW * fboH * 4);
          prevFbo = existingStep.fbo;
          continue;
        }
        const stepFbo = this.ensureFbo(existingStep?.fbo || null, fboW, fboH);
        if (isProfessionalFilterType(f.data.type)) {
          this.renderProfessionalFilterPass(
            prevFbo,
            stepFbo,
            { blendMode: f.blendMode, opacity: f.opacity },
            f.data as ProfessionalFilterData,
            ...filterView(f.data.type, layer, doc, visDoc, ov),
            `${layer.id}:${f.id}`,
            liveLiq,
            f.data.type === 'glassmorphism' ? backdropFbo : null
          );
        } else {
          this.renderAdjustmentPass(
            prevFbo,
            stepFbo,
            { blendMode: f.blendMode, opacity: f.opacity },
            f.data as AdjustmentLayerData,
            doc,
            visDoc,
            null,
            null
          );
        }
        this.smartStepCacheMap.set(stepKey, { sig: accSig, visKey, fbo: stepFbo });
        this.touchVramCache(`sstep:${stepKey}`, fboW * fboH * 4);
        prevFbo = stepFbo;
      }

      for (const key of this.smartStepCacheMap.keys()) {
        if (key.startsWith(`${layer.id}:`)) {
          const stepIdx = Number(key.slice(layer.id.length + 1));
          if (!Number.isFinite(stepIdx) || stepIdx >= activeFilters.length) {
            this.deleteFbo(this.smartStepCacheMap.get(key)?.fbo || null);
            this.smartStepCacheMap.delete(key);
            this.vramLru.delete(`sstep:${key}`);
          }
        }
      }

      const outFbo = this.ensureFbo(existing?.fbo || null, fboW, fboH);
      if (effFm && effFm.enabled) {
        const fMaskInfo = this.prepareMaskForShader(
          layer,
          effFm,
          doc,
          surfaceStore,
          budgets,
          'fmask'
        );
        if (fMaskInfo) {
          this.renderFilterMaskBlendPass(baseEntry.fbo, prevFbo, outFbo, visDoc, fMaskInfo);
        } else {
          this.copyFboToFbo(prevFbo, outFbo, null);
        }
      } else {
        this.copyFboToFbo(prevFbo, outFbo, null);
      }

      const entry: CachedLayerEntry = { sig: contentSig, visKey, fbo: outFbo, hasPixels: true };
      this.layerCacheMap.set(layer.id, entry);
      this.touchVramCache(`layer:${layer.id}`, fboW * fboH * 4);
      return entry;
    }

    if (
      existing &&
      existing.visKey === visKey &&
      existing.fbo.w === fboW &&
      existing.fbo.h === fboH &&
      activeStroke?.isActive &&
      activeStroke.layerId === layer.id &&
      activeStroke.mode !== 'mask' &&
      activeStroke.strokeId === this.activeOverlayStrokeId &&
      scissorBox &&
      dirtyDocRect
    ) {
      const hasPixels = this.renderLeafRawIntoFbo(
        layer,
        doc,
        surfaceStore,
        ov,
        existing.fbo,
        visDoc,
        scissorBox,
        dirtyDocRect
      );
      existing.sig = contentSig;
      existing.hasPixels = existing.hasPixels || hasPixels;
      this.touchVramCache(`layer:${layer.id}`, fboW * fboH * 4);
      this.statsCounters.incrementalScissorPasses++;
      return existing;
    }

    const fbo = this.ensureFbo(existing?.fbo || null, fboW, fboH);
    const hasPixels = this.renderLeafRawIntoFbo(
      layer,
      doc,
      surfaceStore,
      ov,
      fbo,
      visDoc,
      null,
      null
    );
    const entry: CachedLayerEntry = { sig: contentSig, visKey, fbo, hasPixels };
    this.layerCacheMap.set(layer.id, entry);
    this.touchVramCache(`layer:${layer.id}`, fboW * fboH * 4);
    return entry;
  }

  public render(state: CompositorRenderState): void {
    const t0 = performance.now();
    this.lastState = state;

    if (!this.gl || this.contextLost) {
      this.renderCanvas2DFallback(state);
      this.lastRenderMs = performance.now() - t0;
      return;
    }

    const gl = this.gl;
    const {
      document: doc,
      layers,
      surfaceStore,
      pan,
      zoom,
      viewRotation = 0,
      viewFlipH = false,
      viewFlipV = false,
      viewportWidth,
      viewportHeight,
      dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1,
      previewScale = 1,
      qualityMode,
      activeLayerId = null,
      activeStroke = null,
      maskPreviewLayerId,
      transformOverrides,
    } = state;

    this.activeRenderLayers = layers;
    this.activeRenderSurfaceStore = surfaceStore;
    this.framePinnedVramKeys.clear();
    this.activeBlendLinear = state.colorView?.blendColorPolicy === 'linear-rgb';
    if (this.lastBlendLinear !== this.activeBlendLinear) {
      for (const [gid, entry] of this.groupCacheMap.entries()) {
        this.deleteFbo(entry.fbo);
        this.vramLru.delete(`grp:${gid}`);
      }
      this.groupCacheMap.clear();
      this.lastBlendLinear = this.activeBlendLinear;
    }
    this.activeCompareOriginal = Boolean(state.colorView?.compareOriginal);
    const viewColorMode = state.colorView?.viewColorMode ?? 'managed';
    const activeLutEntry =
      viewColorMode !== 'unmanaged-raw'
        ? this.ensureColorLut3DTexture(state.colorView?.lut3D)
        : null;
    const activeLutMode =
      viewColorMode === 'unmanaged-raw' || !activeLutEntry
        ? 0
        : viewColorMode === 'gamut-warning'
        ? 2
        : 1;
    const [gwR, gwG, gwB] = parseHexToVec4(state.colorView?.gamutWarningColor || '#ff00ff');

    // The display/proof LUT already outputs sRGB. Tagging it P3 would change the primaries twice.
    const targetColorSpace: WorkingColorSpace =
      !activeLutEntry && doc.colorSpace === 'display-p3' ? 'display-p3' : 'srgb';
    if (this.lastDrawingColorSpace !== targetColorSpace) {
      this.lastDrawingColorSpace = targetColorSpace;
      if ('drawingBufferColorSpace' in gl) {
        try {
          (gl as WebGL2RenderingContext & { drawingBufferColorSpace?: string }).drawingBufferColorSpace =
            targetColorSpace;
        } catch {
          // Ignore on browsers without Display P3 WebGL2 output support
        }
      }
    }

    const canvasW = Math.max(1, Math.round(viewportWidth * dpr));
    const canvasH = Math.max(1, Math.round(viewportHeight * dpr));
    if (this.canvas.width !== canvasW || this.canvas.height !== canvasH) {
      this.canvas.width = canvasW;
      this.canvas.height = canvasH;
    }

    const budgets = computeQualityBudgets({
      docWidth: doc.width,
      docHeight: doc.height,
      zoom,
      dpr,
      previewScale,
      qualityMode,
      maxTextureSize: this.maxTextureSize,
    });
    this.lastQualityMode = budgets.mode;

    const visDoc = computeVisibleDocAabb(
      doc.width,
      doc.height,
      viewportWidth,
      viewportHeight,
      pan,
      zoom,
      viewRotation,
      viewFlipH,
      viewFlipV
    );

    if (!visDoc) {
      this.lastVisDoc = null;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvasW, canvasH);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.lastRenderMs = performance.now() - t0;
      return;
    }

    const pad = layers.reduce((n,l) => l.visible && l.smartFiltersEnabled !== false
      ? Math.max(n,lensPadding(l.smartFilters,l.width || doc.width,l.height || doc.height)) : n,0);
    if (pad) {
      const left = Math.max(0,visDoc.x-pad), top = Math.max(0,visDoc.y-pad);
      visDoc.w = Math.min(doc.width,visDoc.x+visDoc.w+pad)-left;
      visDoc.h = Math.min(doc.height,visDoc.y+visDoc.h+pad)-top;
      visDoc.x=left;
      visDoc.y=top;
    }
    this.lastVisDoc = visDoc;

    const fboW = Math.max(
      1,
      Math.min(budgets.maxFboDim, Math.round(visDoc.w * zoom * dpr * budgets.effectivePreviewScale))
    );
    const fboH = Math.max(
      1,
      Math.min(budgets.maxFboDim, Math.round(visDoc.h * zoom * dpr * budgets.effectivePreviewScale))
    );
    this.lastFboW = fboW;
    this.lastFboH = fboH;
    const visKey = `${visDoc.x.toFixed(2)},${visDoc.y.toFixed(2)},${visDoc.w.toFixed(2)},${visDoc.h.toFixed(2)}:${fboW}x${fboH}`;

    const viewRotRad = (viewRotation * Math.PI) / 180;
    const effectiveBlitRotRad = viewRotRad;
    const effectiveBlitFlipX = viewFlipH ? -1 : 1;
    const effectiveBlitFlipY = viewFlipV ? -1 : 1;

    const blitRectToViewport = (
      tex: WebGLTexture,
      rectDoc: { x: number; y: number; w: number; h: number }
    ) => {
      const rectCenterScreen = docToScreen(
        { x: rectDoc.x + rectDoc.w * 0.5, y: rectDoc.y + rectDoc.h * 0.5 },
        doc.width,
        doc.height,
        pan,
        zoom,
        viewRotation,
        viewFlipH,
        viewFlipV
      );
      const rW = rectDoc.w * zoom * dpr;
      const rH = rectDoc.h * zoom * dpr;
      const rCx = rectCenterScreen.x * dpr;
      const rCy = rectCenterScreen.y * dpr;

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, canvasW, canvasH);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const useEdgeAa = Math.abs(effectiveBlitRotRad) > 0.0001;
      const padPx = useEdgeAa ? 1.75 : 0;
      const safeRW = Math.max(1, rW);
      const safeRH = Math.max(1, rH);
      const drawW = rW + padPx * 2;
      const drawH = rH + padPx * 2;
      if (useEdgeAa) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      } else {
        gl.disable(gl.BLEND);
      }
      const blit = this.programs.finalBlitProg!;
      gl.useProgram(blit);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(getUniformLoc(gl, blit, 'uTex'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, activeLutEntry ? activeLutEntry.tex : this.dummyLut3DTex);
      gl.uniform1i(getUniformLoc(gl, blit, 'uColorLutTex'), 1);
      gl.uniform1i(getUniformLoc(gl, blit, 'uLutMode'), activeLutMode);
      gl.uniform1f(getUniformLoc(gl, blit, 'uLutSize'), activeLutEntry ? activeLutEntry.size : 2);
      gl.uniform3f(getUniformLoc(gl, blit, 'uGamutWarnColor'), gwR, gwG, gwB);
      gl.uniform4f(
        getUniformLoc(gl, blit, 'uUvWindow'),
        -padPx / safeRW,
        -padPx / safeRH,
        drawW / safeRW,
        drawH / safeRH
      );
      gl.uniform1f(getUniformLoc(gl, blit, 'uAaEnabled'), useEdgeAa ? 1 : 0);
      gl.activeTexture(gl.TEXTURE0);
      this.drawQuad(
        blit,
        [rCx - drawW * 0.5, rCy - drawH * 0.5, drawW, drawH],
        [canvasW, canvasH],
        effectiveBlitRotRad,
        [rCx, rCy],
        [0, 0, 1, 1],
        effectiveBlitFlipX,
        effectiveBlitFlipY
      );
      if (useEdgeAa) {
        gl.disable(gl.BLEND);
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, null);
    };

    const visCenterScreen = docToScreen(
      { x: visDoc.x + visDoc.w * 0.5, y: visDoc.y + visDoc.h * 0.5 },
      doc.width,
      doc.height,
      pan,
      zoom,
      viewRotation,
      viewFlipH,
      viewFlipV
    );
    const blitW = visDoc.w * zoom * dpr;
    const blitH = visDoc.h * zoom * dpr;
    const blitCx = visCenterScreen.x * dpr;
    const blitCy = visCenterScreen.y * dpr;
    const blitToViewport = (tex: WebGLTexture) => blitRectToViewport(tex, visDoc);

    if (maskPreviewLayerId) {
      const previewTarget = state.maskPreviewTarget ?? 'mask';
      const targetLayer = layers.find(l => l.id === maskPreviewLayerId);
      const ov = transformOverrides?.get(maskPreviewLayerId);
      const mask =
        previewTarget === 'filter-mask'
          ? (ov?.filterMask ?? targetLayer?.smartFiltersMask)
          : (ov?.mask ?? targetLayer?.mask);
      if (targetLayer && mask) {
        const maskInfo = this.prepareMaskForShader(
          targetLayer,
          mask,
          doc,
          surfaceStore,
          budgets,
          previewTarget === 'filter-mask' ? 'fmask' : 'mask'
        );
        if (maskInfo) {
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.viewport(0, 0, canvasW, canvasH);
          gl.disable(gl.SCISSOR_TEST);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.disable(gl.BLEND);
          const prog = this.programs.maskPreviewProg!;
          gl.useProgram(prog);
          this.bindMaskUniforms(prog, maskInfo);
          gl.uniform4f(
            getUniformLoc(gl, prog, 'uVisDocRect'),
            visDoc.x,
            visDoc.y,
            visDoc.w,
            visDoc.h
          );
          this.drawQuad(
            prog,
            [blitCx - blitW * 0.5, blitCy - blitH * 0.5, blitW, blitH],
            [canvasW, canvasH],
            effectiveBlitRotRad,
            [blitCx, blitCy],
            [0, 0, 1, 1],
            effectiveBlitFlipX,
            effectiveBlitFlipY
          );
          this.scheduleSettledUpgradeIfNeeded(budgets, Boolean(activeStroke?.isActive));
          this.lastRenderMs = performance.now() - t0;
          return;
        }
      }
    }

    const focusId = activeStroke?.layerId ?? activeLayerId ?? null;
    const plan = analyzeCompositorStackPlan(
      doc,
      layers,
      surfaceStore,
      transformOverrides as Map<string, LiveOverrideSigInput> | undefined,
      focusId,
      budgets.maskFeatherCap,
      budgets.maskMorphologyCap,
      {
        blendColorPolicy: state.colorView?.blendColorPolicy,
        compareOriginal: this.activeCompareOriginal,
      }
    );

    const isStrokeActive = Boolean(activeStroke?.isActive);
    const baseSig = plan.fullSig.replace(/\|cap=\d+/g, '');
    const maxMaskCap = Math.max(budgets.maskFeatherCap, budgets.maskMorphologyCap);

    if (!isStrokeActive && this.sceneCache && this.sceneCache.sig === plan.fullSig && this.sceneCache.visKey === visKey) {
      this.statsCounters.sceneCacheHits++;
      this.lastOutputFbo = this.sceneCache.fbo;
      this.activeOverlayStrokeId = null;
      blitToViewport(this.sceneCache.fbo.tex);
      this.scheduleSettledUpgradeIfNeeded(budgets, false);
      this.lastRenderMs = performance.now() - t0;
      return;
    }

    if (!isStrokeActive && this.sceneCache && this.sceneCache.visDoc) {
      const cVis = this.sceneCache.visDoc;
      const sigCompatible =
        this.sceneCache.sig === plan.fullSig ||
        (this.sceneCache.baseSig === baseSig && (this.sceneCache.maxMaskCap ?? 0) >= maxMaskCap);
      if (sigCompatible && doesCacheVisDocCover(cVis, visDoc)) {
        const cachedScale = this.sceneCache.fbo.w / Math.max(1, cVis.w);
        const targetScale = fboW / Math.max(1, visDoc.w);
        const ratio = targetScale / Math.max(1e-6, cachedScale);
        const allowReproj =
          budgets.mode === 'interactive'
            ? ratio >= 0.28 && ratio <= 1.85
            : budgets.mode === 'settled'
            ? ratio >= 0.92 && ratio <= 1.08 && (this.sceneCache.maxMaskCap ?? 0) >= maxMaskCap
            : ratio >= 0.99 && ratio <= 1.01 && (this.sceneCache.maxMaskCap ?? 0) >= maxMaskCap;
        if (allowReproj) {
          this.statsCounters.sceneCacheHits++;
          this.lastOutputFbo = this.sceneCache.fbo;
          this.lastVisDoc = cVis;
          this.activeOverlayStrokeId = null;
          blitRectToViewport(this.sceneCache.fbo.tex, cVis);
          this.scheduleSettledUpgradeIfNeeded(budgets, false);
          this.lastRenderMs = performance.now() - t0;
          return;
        }
      }
    }

    let renderVisDoc: VisDocRect = visDoc;
    let renderFboW = fboW;
    let renderFboH = fboH;
    let renderVisKey = visKey;
    if (!isStrokeActive && budgets.mode !== 'full') {
      const padded = computePaddedCacheVisDoc(visDoc, doc.width, doc.height, 0.25);
      const pw = Math.max(1, Math.round(padded.w * zoom * dpr * budgets.effectivePreviewScale));
      const ph = Math.max(1, Math.round(padded.h * zoom * dpr * budgets.effectivePreviewScale));
      if (pw <= budgets.maxFboDim && ph <= budgets.maxFboDim) {
        renderVisDoc = padded;
        renderFboW = pw;
        renderFboH = ph;
        renderVisKey = `${padded.x.toFixed(2)},${padded.y.toFixed(2)},${padded.w.toFixed(2)},${padded.h.toFixed(2)}:${pw}x${ph}`;
      }
    }
    this.lastVisDoc = renderVisDoc;
    this.lastFboW = renderFboW;
    this.lastFboH = renderFboH;

    this.pingA = this.ensureFbo(this.pingA, renderFboW, renderFboH);
    this.pingB = this.ensureFbo(this.pingB, renderFboW, renderFboH);

    const pxScale = renderFboW / Math.max(1e-4, renderVisDoc.w);

    const compositeTwoFbos = (
      dstFbo: FboTarget,
      srcFbo: FboTarget,
      outFbo: FboTarget,
      blendMode: BlendMode | 'pass-through',
      opacity: number,
      maskInfo: PreparedMaskShaderInfo | null,
      scissorBox?: ScissorBox | null
    ) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, outFbo.fbo);
      gl.viewport(0, 0, outFbo.w, outFbo.h);
      gl.disable(gl.BLEND);
      if (scissorBox) {
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(scissorBox.x, scissorBox.y, scissorBox.width, scissorBox.height);
      }
      const comp = this.programs.compositeProg!;
      gl.useProgram(comp);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, dstFbo.tex);
      gl.uniform1i(getUniformLoc(gl, comp, 'uDstTex'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, srcFbo.tex);
      gl.uniform1i(getUniformLoc(gl, comp, 'uSrcTex'), 1);
      this.bindMaskUniforms(comp, maskInfo);
      gl.uniform1i(getUniformLoc(gl, comp, 'uBlendMode'), blendMode === 'pass-through' ? -1 : BLEND_MODE_INDEX[blendMode] ?? 0);
      gl.uniform1f(getUniformLoc(gl, comp, 'uOpacity'), opacity);
      gl.uniform1f(getUniformLoc(gl, comp, 'uBlendLinear'), this.activeBlendLinear ? 1 : 0);
      gl.uniform4f(
        getUniformLoc(gl, comp, 'uVisDocRect'),
        renderVisDoc.x,
        renderVisDoc.y,
        renderVisDoc.w,
        renderVisDoc.h
      );
      this.drawQuad(comp, [0, 0, outFbo.w, outFbo.h], [outFbo.w, outFbo.h]);
      if (scissorBox) {
        gl.disable(gl.SCISSOR_TEST);
      }
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, null);
    };

    const applyMaskOntoScratch = (
      srcFbo: FboTarget,
      maskInfo: PreparedMaskShaderInfo
    ): FboTarget => {
      const blank = this.ensureFbo(null, srcFbo.w, srcFbo.h);
      const masked = this.ensureFbo(null, srcFbo.w, srcFbo.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, blank.fbo);
      gl.viewport(0, 0, blank.w, blank.h);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      compositeTwoFbos(blank, srcFbo, masked, 'normal', 1, maskInfo, null);
      this.deleteFbo(blank);
      return masked;
    };

    const compositeStyledOrMaskedFbo = (
      srcFbo: FboTarget,
      layer: Layer,
      maskInfo: PreparedMaskShaderInfo | null,
      curA: FboTarget,
      curB: FboTarget,
      scissorBox?: ScissorBox | null
    ): [FboTarget, FboTarget] => {
      const ov = transformOverrides?.get(layer.id);
      const effStyles = ov?.layerStyles ?? layer.layerStyles;
      const useStyles = !this.activeCompareOriginal && hasActiveLayerStyles(effStyles);

      if (!useStyles) {
        if (!this.activeBlendLinear && layer.blendMode === 'normal' && !maskInfo) {
          this.blendFboDirect(srcFbo, curA, layer.opacity, scissorBox);
          return [curA, curB];
        }
        compositeTwoFbos(curA, srcFbo, curB, layer.blendMode, layer.opacity, maskInfo, scissorBox);
        return [curB, curA];
      }

      let maskTemp: FboTarget | null = null;
      const styleInput = maskInfo ? (maskTemp = applyMaskOntoScratch(srcFbo, maskInfo)) : srcFbo;
      const styledOut = this.runLayerStylesPass(styleInput, effStyles!, pxScale, 'all', undefined, renderVisDoc);
      if (!this.activeBlendLinear && layer.blendMode === 'normal') {
        this.blendFboDirect(styledOut, curA, layer.opacity, null);
        if (maskTemp) this.deleteFbo(maskTemp);
        return [curA, curB];
      }
      compositeTwoFbos(curA, styledOut, curB, layer.blendMode, layer.opacity, null, null);
      if (maskTemp) this.deleteFbo(maskTemp);
      return [curB, curA];
    };

    const resolveGroupTexFbo = (
      group: Layer,
      scissorBox?: ScissorBox | null,
      dirtyDocRect?: DocRect | null
    ): FboTarget | null => {
      const children = plan.childrenByParent.get(group.id) || [];
      if (children.length === 0) return null;

      const groupSig = computeGroupChildrenSignature(
        group,
        children,
        doc,
        surfaceStore,
        transformOverrides as Map<string, LiveOverrideSigInput> | undefined,
        budgets.maskFeatherCap,
        budgets.maskMorphologyCap,
        this.activeCompareOriginal,
        layers,
        plan.childrenByParent
      );
      const existingGroup = this.groupCacheMap.get(group.id);

      if (existingGroup && existingGroup.sig === groupSig && existingGroup.visKey === renderVisKey) {
        this.touchVramCache(`grp:${group.id}`, existingGroup.fbo.w * existingGroup.fbo.h * 4);
        this.statsCounters.groupCacheHits++;
        return existingGroup.fbo;
      }

      if (
        existingGroup &&
        existingGroup.visKey === renderVisKey &&
        existingGroup.fbo.w === renderFboW &&
        existingGroup.fbo.h === renderFboH &&
        scissorBox &&
        dirtyDocRect &&
        isStrokeActive &&
        activeStroke?.strokeId === this.activeOverlayStrokeId &&
        !children.some(
          c => c.clippingMask || hasActiveLayerStyles(c.layerStyles) || hasActiveGlassmorphismEffect(c)
        )
      ) {
        this.groupA = this.ensureFbo(this.groupA, renderFboW, renderFboH);
        this.groupB = this.ensureFbo(this.groupB, renderFboW, renderFboH);
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.groupA.fbo);
        gl.viewport(0, 0, renderFboW, renderFboH);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(scissorBox.x, scissorBox.y, scissorBox.width, scissorBox.height);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.disable(gl.SCISSOR_TEST);

        let gA = this.groupA;
        let gB = this.groupB;
        [gA, gB] = renderSiblingRange(children, 0, children.length - 1, gA, gB, scissorBox, dirtyDocRect);
        this.copyFboToFbo(gA, existingGroup.fbo, scissorBox);
        existingGroup.sig = groupSig;
        this.touchVramCache(`grp:${group.id}`, renderFboW * renderFboH * 4);
        return existingGroup.fbo;
      }

      this.groupA = this.ensureFbo(this.groupA, renderFboW, renderFboH);
      this.groupB = this.ensureFbo(this.groupB, renderFboW, renderFboH);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.groupA.fbo);
      gl.viewport(0, 0, renderFboW, renderFboH);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);

      let gA = this.groupA;
      let gB = this.groupB;
      [gA, gB] = renderSiblingRange(children, 0, children.length - 1, gA, gB, null, null);
      const gCacheFbo = this.ensureFbo(existingGroup?.fbo || null, renderFboW, renderFboH);
      this.copyFboToFbo(gA, gCacheFbo, null);
      this.groupCacheMap.set(group.id, { sig: groupSig, visKey: renderVisKey, fbo: gCacheFbo });
      this.touchVramCache(`grp:${group.id}`, renderFboW * renderFboH * 4);
      return gCacheFbo;
    };

    const renderLeafIntoPingPong = (
      layer: Layer,
      curA: FboTarget,
      curB: FboTarget,
      scissorBox?: ScissorBox | null,
      dirtyDocRect?: DocRect | null
    ): [FboTarget, FboTarget] => {
      if (!layer.visible || layer.opacity <= 0) return [curA, curB];
      if (this.activeCompareOriginal && layer.type === 'adjustment') return [curA, curB];

      const ov = transformOverrides?.get(layer.id);
      const effMask = ov?.mask ?? layer.mask;
      const maskInfo =
        effMask && effMask.enabled
          ? this.prepareMaskForShader(layer, effMask, doc, surfaceStore, budgets)
          : null;

      if (layer.type === 'adjustment' && layer.adjustmentData) {
        this.renderAdjustmentPass(
          curA,
          curB,
          layer,
          layer.adjustmentData,
          doc,
          renderVisDoc,
          maskInfo,
          scissorBox
        );
        return [curB, curA];
      }

      const usesGlass =
        !this.activeCompareOriginal &&
        hasActiveGlassmorphismEffect(layer, ov as LiveOverrideSigInput | undefined);
      const layerCache = this.getOrUpdateLeafLayerCache(
        layer,
        doc,
        surfaceStore,
        ov,
        renderVisDoc,
        renderVisKey,
        renderFboW,
        renderFboH,
        budgets,
        activeStroke,
        scissorBox,
        dirtyDocRect,
        usesGlass ? curA : null
      );
      if (!layerCache.hasPixels) return [curA, curB];

      return compositeStyledOrMaskedFbo(layerCache.fbo, layer, maskInfo, curA, curB, scissorBox);
    };

    const renderSingleNode = (
      node: Layer,
      curA: FboTarget,
      curB: FboTarget,
      scissorBox?: ScissorBox | null,
      dirtyDocRect?: DocRect | null
    ): [FboTarget, FboTarget] => {
      if (!node.visible || node.opacity <= 0) return [curA, curB];
      if (node.type !== 'group') {
        return renderLeafIntoPingPong(node, curA, curB, scissorBox, dirtyDocRect);
      }


      const ov = transformOverrides?.get(node.id);
      const effMask = ov?.mask ?? node.mask;
      const gMaskInfo =
        effMask && effMask.enabled
          ? this.prepareMaskForShader(node, effMask, doc, surfaceStore, budgets)
          : null;

      if (passesBackdrop(node)) {
        const children = plan.childrenByParent.get(node.id) ?? [];
        if (!children.length) return [curA, curB];
        if (node.opacity === 1 && !gMaskInfo) {
          return renderSiblingRange(children, 0, children.length - 1, curA, curB, scissorBox, dirtyDocRect);
        }
        const saved = this.ensureFbo(null, curA.w, curA.h);
        try {
          this.copyFboToFbo(curA, saved, scissorBox);
          const [result, output] = renderSiblingRange(children, 0, children.length - 1, curA, curB, scissorBox, dirtyDocRect);
          compositeTwoFbos(saved, result, output, 'pass-through', node.opacity, gMaskInfo, scissorBox);
          return [output, result];
        } finally {
          this.deleteFbo(saved);
        }
      }
      const groupTexFbo = resolveGroupTexFbo(node, scissorBox, dirtyDocRect);
      if (!groupTexFbo) return [curA, curB];
      return compositeStyledOrMaskedFbo(groupTexFbo, node, gMaskInfo, curA, curB, scissorBox);
    };

    const renderSiblingRange = (
      nodes: Layer[],
      fromIdx: number,
      toIdx: number,
      curA: FboTarget,
      curB: FboTarget,
      scissorBox?: ScissorBox | null,
      dirtyDocRect?: DocRect | null
    ): [FboTarget, FboTarget] => {
      let i = fromIdx;
      while (i <= toIdx && i < nodes.length) {
        const base = nodes[i];
        let runEnd = i;
        while (runEnd + 1 <= toIdx && runEnd + 1 < nodes.length && nodes[runEnd + 1].clippingMask) {
          runEnd++;
        }

        if (!base.visible || base.opacity <= 0) {
          i = runEnd + 1;
          continue;
        }

        const clippedDependents: Layer[] = [];
        for (let k = i + 1; k <= runEnd; k++) {
          const dep = nodes[k];
          if (dep.visible && dep.opacity > 0 && !(this.activeCompareOriginal && dep.type === 'adjustment')) {
            clippedDependents.push(dep);
          }
        }

        if (clippedDependents.length === 0) {
          [curA, curB] = renderSingleNode(base, curA, curB, scissorBox, dirtyDocRect);
          i = runEnd + 1;
          continue;
        }

        let baseRawFbo: FboTarget | null = null;
        if (base.type === 'group') {
          baseRawFbo = resolveGroupTexFbo(base, null, null);
        } else if (base.type !== 'adjustment') {
          const bOv = transformOverrides?.get(base.id);
          const bUsesGlass =
            !this.activeCompareOriginal &&
            hasActiveGlassmorphismEffect(base, bOv as LiveOverrideSigInput | undefined);
          const lCache = this.getOrUpdateLeafLayerCache(
            base,
            doc,
            surfaceStore,
            bOv,
            renderVisDoc,
            renderVisKey,
            renderFboW,
            renderFboH,
            budgets,
            activeStroke,
            null,
            null,
            bUsesGlass ? curA : null
          );
          if (lCache.hasPixels) baseRawFbo = lCache.fbo;
        }

        if (!baseRawFbo) {
          i = runEnd + 1;
          continue;
        }

        const bOv = transformOverrides?.get(base.id);
        const bMask = bOv?.mask ?? base.mask;
        const bMaskInfo =
          bMask && bMask.enabled
            ? this.prepareMaskForShader(base, bMask, doc, surfaceStore, budgets)
            : null;
        const bStyles = bOv?.layerStyles ?? base.layerStyles;
        const useBStyles = !this.activeCompareOriginal && hasActiveLayerStyles(bStyles);

        const baseSilhouetteFbo = bMaskInfo
          ? applyMaskOntoScratch(baseRawFbo, bMaskInfo)
          : (() => {
              const cp = this.ensureFbo(null, renderFboW, renderFboH);
              this.copyFboToFbo(baseRawFbo, cp, null);
              return cp;
            })();
        let clipAccA = this.ensureFbo(null, renderFboW, renderFboH);
        let clipAccB = this.ensureFbo(null, renderFboW, renderFboH);
        const clipOut = this.ensureFbo(null, renderFboW, renderFboH);

        try {
          if (useBStyles) {
            const outerStyled = this.runLayerStylesPass(baseSilhouetteFbo, bStyles!, pxScale, 'outer-only');
            if (!this.activeBlendLinear && base.blendMode === 'normal') {
              this.blendFboDirect(outerStyled, curA, base.opacity, null);
            } else {
              compositeTwoFbos(curA, outerStyled, curB, base.blendMode, base.opacity, null, null);
              [curA, curB] = [curB, curA];
            }
          }

          this.prepareClipBaseFbo(baseSilhouetteFbo, clipAccA);
          for (const dep of clippedDependents) {
            [clipAccA, clipAccB] = renderSingleNode(dep, clipAccA, clipAccB, null, null);
          }
          this.applyClipAlphaToFbo(clipAccA, baseSilhouetteFbo, clipOut);

          const finalClipped = useBStyles
            ? this.runLayerStylesPass(baseSilhouetteFbo, bStyles!, pxScale, 'inner-on-body', clipOut, renderVisDoc)
            : clipOut;

          if (!this.activeBlendLinear && base.blendMode === 'normal') {
            this.blendFboDirect(finalClipped, curA, base.opacity, null);
          } else {
            compositeTwoFbos(curA, finalClipped, curB, base.blendMode, base.opacity, null, null);
            [curA, curB] = [curB, curA];
          }
        } finally {
          this.deleteFbo(baseSilhouetteFbo);
          this.deleteFbo(clipAccA);
          this.deleteFbo(clipAccB);
          this.deleteFbo(clipOut);
        }

        i = runEnd + 1;
      }
      return [curA, curB];
    };

    const splitIdx = plan.focusRootIndex >= 0 ? plan.focusRunStart : plan.rootLayers.length;

    const ensurePrefixCache = (): FboTarget => {
      if (this.prefixCache && this.prefixCache.sig === plan.prefixSig && this.prefixCache.visKey === renderVisKey) {
        this.statsCounters.prefixCacheHits++;
        return this.prefixCache.fbo;
      }
      const [bgR, bgG, bgB, bgA] = parseHexToVec4(doc.backgroundColor);
      let pA = this.pingA!;
      let pB = this.pingB!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, pA.fbo);
      gl.viewport(0, 0, renderFboW, renderFboH);
      gl.clearColor(bgR * bgA, bgG * bgA, bgB * bgA, bgA);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (splitIdx > 0) {
        [pA, pB] = renderSiblingRange(plan.rootLayers, 0, splitIdx - 1, pA, pB, null, null);
      }
      this.pingA = pA;
      this.pingB = pB;
      const pfFbo = this.ensureFbo(this.prefixCache?.fbo || null, renderFboW, renderFboH);
      this.copyFboToFbo(pA, pfFbo, null);
      this.prefixCache = { sig: plan.prefixSig, visKey: renderVisKey, fbo: pfFbo };
      return pfFbo;
    };

    const ensureSuffixCache = (): FboTarget | null => {
      if (!plan.canCacheSuffix || !plan.hasVisibleSuffix || plan.focusRootIndex < 0) return null;
      if (this.suffixCache && this.suffixCache.sig === plan.suffixSig && this.suffixCache.visKey === renderVisKey) {
        this.statsCounters.suffixCacheHits++;
        return this.suffixCache.fbo;
      }
      let sA = this.pingA!;
      let sB = this.pingB!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, sA.fbo);
      gl.viewport(0, 0, renderFboW, renderFboH);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (plan.focusRunEnd + 1 < plan.rootLayers.length) {
        [sA, sB] = renderSiblingRange(
          plan.rootLayers,
          plan.focusRunEnd + 1,
          plan.rootLayers.length - 1,
          sA,
          sB,
          null,
          null
        );
      }
      this.pingA = sA;
      this.pingB = sB;
      const sfFbo = this.ensureFbo(this.suffixCache?.fbo || null, renderFboW, renderFboH);
      this.copyFboToFbo(sA, sfFbo, null);
      this.suffixCache = { sig: plan.suffixSig, visKey: renderVisKey, fbo: sfFbo };
      return sfFbo;
    };

    const focusRunHasClipOrStyles =
      plan.focusRootIndex >= 0 &&
      (plan.focusRunEnd > plan.focusRunStart ||
        hasActiveLayerStyles(plan.rootLayers[plan.focusRootIndex]?.layerStyles));

    if (isStrokeActive && activeStroke && plan.focusRootIndex >= 0 && !focusRunHasClipOrStyles) {
      const sameOverlayStroke =
        this.activeOverlayStrokeId === activeStroke.strokeId &&
        this.activeOverlayVisKey === renderVisKey &&
        this.activeOverlayPrefixSig === plan.prefixSig &&
        this.activeOverlaySuffixSig === plan.suffixSig &&
        this.strokeOverlayFbo &&
        this.strokeOverlayFbo.w === renderFboW &&
        this.strokeOverlayFbo.h === renderFboH;

      if (sameOverlayStroke && this.strokeOverlayFbo) {
        const dirtyDoc = activeStroke.frameDirtyDocRect;
        if (!dirtyDoc) {
          this.statsCounters.strokeOverlayPasses++;
          this.lastOutputFbo = this.strokeOverlayFbo;
          blitRectToViewport(this.strokeOverlayFbo.tex, renderVisDoc);
          this.lastRenderMs = performance.now() - t0;
          return;
        }
        const scissorBox = computeDocRectScissorBox(dirtyDoc, renderVisDoc, renderFboW, renderFboH, 4);
        if (!scissorBox) {
          this.statsCounters.strokeOverlayPasses++;
          this.lastOutputFbo = this.strokeOverlayFbo;
          blitRectToViewport(this.strokeOverlayFbo.tex, renderVisDoc);
          this.lastRenderMs = performance.now() - t0;
          return;
        }

        const pfFbo = ensurePrefixCache();
        const sfFbo = ensureSuffixCache();
        this.copyFboToFbo(pfFbo, this.pingA, scissorBox);
        let curA = this.pingA;
        let curB = this.pingB;

        [curA, curB] = renderSiblingRange(
          plan.rootLayers,
          plan.focusRunStart,
          plan.focusRunEnd,
          curA,
          curB,
          scissorBox,
          dirtyDoc
        );

        if (plan.hasVisibleSuffix) {
          if (sfFbo) {
            if (!this.activeBlendLinear) {
              this.blendFboDirect(sfFbo, curA, 1, scissorBox);
            } else {
              compositeTwoFbos(curA, sfFbo, curB, 'normal', 1, null, scissorBox);
              [curA, curB] = [curB, curA];
            }
          } else if (plan.focusRunEnd + 1 < plan.rootLayers.length) {
            [curA, curB] = renderSiblingRange(
              plan.rootLayers,
              plan.focusRunEnd + 1,
              plan.rootLayers.length - 1,
              curA,
              curB,
              scissorBox,
              dirtyDoc
            );
          }
        }

        this.pingA = curA;
        this.pingB = curB;
        this.copyFboToFbo(curA, this.strokeOverlayFbo, scissorBox);
        this.statsCounters.strokeOverlayPasses++;
        this.lastOutputFbo = this.strokeOverlayFbo;
        blitRectToViewport(this.strokeOverlayFbo.tex, renderVisDoc);
        this.lastRenderMs = performance.now() - t0;
        return;
      }

      const pfFbo = ensurePrefixCache();
      const sfFbo = ensureSuffixCache();
      this.copyFboToFbo(pfFbo, this.pingA, null);
      let curA = this.pingA;
      let curB = this.pingB;

      [curA, curB] = renderSiblingRange(
        plan.rootLayers,
        plan.focusRunStart,
        plan.focusRunEnd,
        curA,
        curB,
        null,
        null
      );
      if (plan.hasVisibleSuffix) {
        if (sfFbo) {
          if (!this.activeBlendLinear) {
            this.blendFboDirect(sfFbo, curA, 1, null);
          } else {
            compositeTwoFbos(curA, sfFbo, curB, 'normal', 1, null, null);
            [curA, curB] = [curB, curA];
          }
        } else if (plan.focusRunEnd + 1 < plan.rootLayers.length) {
          [curA, curB] = renderSiblingRange(
            plan.rootLayers,
            plan.focusRunEnd + 1,
            plan.rootLayers.length - 1,
            curA,
            curB,
            null,
            null
          );
        }
      }

      this.pingA = curA;
      this.pingB = curB;
      this.strokeOverlayFbo = this.ensureFbo(this.strokeOverlayFbo, renderFboW, renderFboH);
      this.copyFboToFbo(curA, this.strokeOverlayFbo, null);
      this.activeOverlayStrokeId = activeStroke.strokeId;
      this.activeOverlayVisKey = renderVisKey;
      this.activeOverlayPrefixSig = plan.prefixSig;
      this.activeOverlaySuffixSig = plan.suffixSig;
      this.statsCounters.strokeOverlayPasses++;
      this.lastOutputFbo = this.strokeOverlayFbo;
      blitRectToViewport(this.strokeOverlayFbo.tex, renderVisDoc);
      this.lastRenderMs = performance.now() - t0;
      return;
    }

    this.activeOverlayStrokeId = null;
    this.statsCounters.fullRebuilds++;

    const pfFbo = ensurePrefixCache();
    const sfFbo = ensureSuffixCache();
    this.copyFboToFbo(pfFbo, this.pingA, null);
    let curA = this.pingA;
    let curB = this.pingB;

    if (plan.focusRootIndex >= 0) {
      [curA, curB] = renderSiblingRange(
        plan.rootLayers,
        plan.focusRunStart,
        plan.focusRunEnd,
        curA,
        curB,
        null,
        null
      );
      if (plan.hasVisibleSuffix) {
        if (sfFbo) {
          if (!this.activeBlendLinear) {
            this.blendFboDirect(sfFbo, curA, 1, null);
          } else {
            compositeTwoFbos(curA, sfFbo, curB, 'normal', 1, null, null);
            [curA, curB] = [curB, curA];
          }
        } else if (plan.focusRunEnd + 1 < plan.rootLayers.length) {
          [curA, curB] = renderSiblingRange(
            plan.rootLayers,
            plan.focusRunEnd + 1,
            plan.rootLayers.length - 1,
            curA,
            curB,
            null,
            null
          );
        }
      }
    }

    this.pingA = curA;
    this.pingB = curB;

    const scFbo = this.ensureFbo(this.sceneCache?.fbo || null, renderFboW, renderFboH);
    this.copyFboToFbo(curA, scFbo, null);
    this.sceneCache = {
      sig: plan.fullSig,
      baseSig,
      maxMaskCap,
      visKey: renderVisKey,
      visDoc: renderVisDoc,
      fbo: scFbo,
    };
    this.lastOutputFbo = scFbo;

    blitRectToViewport(scFbo.tex, renderVisDoc);
    const auxBudget = Math.max(0, DEFAULT_VRAM_BUDGET_BYTES - this.computeFixedVramBytes());
    this.vramLru.evictToBudget(auxBudget, this.framePinnedVramKeys, key => this.evictVramEntry(key));
    this.framePinnedVramKeys.clear();

    this.scheduleSettledUpgradeIfNeeded(budgets, false);
    this.lastRenderMs = performance.now() - t0;
  }

  public sampleDocPixel(docX: number, docY: number): [number, number, number, number] | null {
    return sampleDocPixelFromCompositor(
      this.gl,
      this.contextLost,
      this.canvas,
      this.lastState,
      this.lastOutputFbo || this.pingA,
      this.lastVisDoc,
      docX,
      docY
    );
  }

  public sampleLayerOriginalPixel(
    layerId: string,
    docX: number,
    docY: number
  ): [number, number, number, number] | null {
    return sampleLayerOriginalPixelFromSurface(
      this.lastState,
      layerId,
      docX,
      docY,
      (x, y) => this.sampleDocPixel(x, y)
    );
  }

  public computePreviewHistogram(): ReturnType<typeof computeHistogram> | null {
    return this.histogramPass.compute(this.lastOutputFbo || this.pingA, {
      getGl: () => this.gl,
      isContextLost: () => this.contextLost,
      getFinalBlitProg: () => this.programs.finalBlitProg,
      ensureFbo: (ex, w, h, ch, filter) => this.ensureFbo(ex, w, h, ch, filter),
      deleteFbo: t => this.deleteFbo(t),
      configureFinalBlitPassthrough: tex =>
        configureFinalBlitPassthroughHelper(
          this.gl!,
          this.programs.finalBlitProg!,
          tex,
          this.dummyLut3DTex
        ),
      drawQuad: (p, r, s) => this.drawQuad(p, r, s),
    });
  }

  public async renderDocumentToRgbaBandedGpu(
    doc: DocumentSettings,
    layers: Layer[],
    surfaceStore: SurfaceStore,
    options: {
      includeBackground?: boolean;
      bandHeight?: number;
      blendColorPolicy?: BlendColorPolicy;
      onProgress?: (progress01: number) => void;
    } = {}
  ): Promise<Uint8ClampedArray | null> {
    return this.exportRenderer.renderDocumentToRgbaBandedGpu(
      doc,
      layers,
      surfaceStore,
      options,
      this.exportRendererHost
    );
  }

  public async renderThumbnailCanvasGpu(
    doc: DocumentSettings,
    layers: Layer[],
    surfaceStore: SurfaceStore,
    options: {
      includeBackground?: boolean;
      maxSize?: number;
      blendColorPolicy?: BlendColorPolicy;
    } = {}
  ): Promise<HTMLCanvasElement | null> {
    return this.exportRenderer.renderThumbnailCanvasGpu(
      doc,
      layers,
      surfaceStore,
      options,
      this.exportRendererHost
    );
  }

  public pruneUnusedTextures(activeSurfaceIds: Set<string>, activeLayerIds: Set<string>): void {
    this.surfaceTextures.pruneUnused(
      activeSurfaceIds,
      activeLayerIds,
      this.gl,
      key => this.vramLru.delete(key)
    );
    this.maskPass.pruneUnusedLayers(activeLayerIds, this.maskPassHost);
    for (const [lid, entry] of this.layerCacheMap.entries()) {
      if (!activeLayerIds.has(lid)) {
        this.deleteFbo(entry.fbo);
        this.layerCacheMap.delete(lid);
        this.vramLru.delete(`layer:${lid}`);
      }
    }
    for (const [lid, entry] of this.smartBaseCacheMap.entries()) {
      if (!activeLayerIds.has(lid)) {
        this.deleteFbo(entry.fbo);
        this.smartBaseCacheMap.delete(lid);
        this.vramLru.delete(`sbase:${lid}`);
      }
    }
    for (const [key, entry] of this.smartStepCacheMap.entries()) {
      const lid = key.split(':')[0];
      if (!activeLayerIds.has(lid)) {
        this.deleteFbo(entry.fbo);
        this.smartStepCacheMap.delete(key);
        this.vramLru.delete(`sstep:${key}`);
      }
    }
    for (const [gid, entry] of this.groupCacheMap.entries()) {
      if (!activeLayerIds.has(gid)) {
        this.deleteFbo(entry.fbo);
        this.groupCacheMap.delete(gid);
        this.vramLru.delete(`grp:${gid}`);
      }
    }
  }

  public getStats(): CompositorStats {
    const texStats = this.surfaceTextures.collectStats();
    let vramBytes = texStats.vramBytes + this.histogramPass.getVramBytes();
    let fboCount = 0;
    const addFbo = (f: FboTarget | null) => {
      if (f) {
        fboCount++;
        vramBytes += computeFboByteSize(f.w, f.h, f.channels ?? 4, f.precision ?? '8u');
      }
    };
    addFbo(this.pingA);
    addFbo(this.pingB);
    addFbo(this.groupA);
    addFbo(this.groupB);
    addFbo(this.strokeOverlayFbo);
    addFbo(this.sceneCache?.fbo || null);
    addFbo(this.prefixCache?.fbo || null);
    addFbo(this.suffixCache?.fbo || null);
    this.maskPass.collectStats(addFbo);
    for (const l of this.layerCacheMap.values()) addFbo(l.fbo);
    for (const sb of this.smartBaseCacheMap.values()) addFbo(sb.fbo);
    for (const ss of this.smartStepCacheMap.values()) addFbo(ss.fbo);
    for (const g of this.groupCacheMap.values()) addFbo(g.fbo);

    return {
      backend: this.isWebGL2Available() ? 'webgl2' : 'canvas2d-fallback',
      vramBytes,
      tileTextures: texStats.tileTextures,
      cachedAuxTextures: texStats.cachedAuxTextures,
      fboCount,
      lastRenderMs: Number(this.lastRenderMs.toFixed(2)),
      fboWidth: this.lastFboW,
      fboHeight: this.lastFboH,
      qualityMode: this.lastQualityMode,
      lastMaskMaxCap: this.maskPass.getLastMaskMaxCap(),
      fboPrecision: this.activeFboPrecision,
      supportsRGBA16F: this.precisionSupport.supportsRGBA16F,
      ...this.statsCounters,
    };
  }

  public releaseAllGpuResources(): void {
    this.context.dispose();
  }

  private releaseRenderResources(): void {
    if (typeof window !== 'undefined' && this.settledRenderTimer !== null) {
      window.clearTimeout(this.settledRenderTimer);
      this.settledRenderTimer = null;
    }
    this.vramLru.clear();
    this.framePinnedVramKeys.clear();
    const gl = this.gl;
    if (!gl) return;
    this.surfaceTextures.releaseAll(gl);
    this.maskPass.release(t => this.deleteFbo(t));
    this.histogramPass.release(t => this.deleteFbo(t));
    for (const l of this.layerCacheMap.values()) this.deleteFbo(l.fbo);
    this.layerCacheMap.clear();
    for (const sb of this.smartBaseCacheMap.values()) this.deleteFbo(sb.fbo);
    this.smartBaseCacheMap.clear();
    for (const ss of this.smartStepCacheMap.values()) this.deleteFbo(ss.fbo);
    this.smartStepCacheMap.clear();
    for (const g of this.groupCacheMap.values()) this.deleteFbo(g.fbo);
    this.groupCacheMap.clear();
    this.deleteFbo(this.sceneCache?.fbo || null);
    this.deleteFbo(this.prefixCache?.fbo || null);
    this.deleteFbo(this.suffixCache?.fbo || null);
    this.deleteFbo(this.strokeOverlayFbo);
    this.deleteFbo(this.pingA);
    this.deleteFbo(this.pingB);
    this.deleteFbo(this.perspectiveSrcFbo);
    this.deleteFbo(this.groupA);
    this.deleteFbo(this.groupB);
    releaseLayerStyleScratchPool(gl, this.styleScratchPool);
    releaseFilterScratchPool(gl, this.filterScratchPool);
    this.sceneCache = null;
    this.prefixCache = null;
    this.suffixCache = null;
    this.strokeOverlayFbo = null;
    this.activeOverlayStrokeId = null;
    this.pingA = null;
    this.pingB = null;
    this.perspectiveSrcFbo = null;
    this.groupA = null;
    this.groupB = null;
    this.lastOutputFbo = null;
    if (this.lutTex) gl.deleteTexture(this.lutTex);
    if (this.gradLutTex) gl.deleteTexture(this.gradLutTex);
    this.gradLutSig = '';
    if (this.dummy1x1Tex) gl.deleteTexture(this.dummy1x1Tex);
    if (this.colorLut3DTex) gl.deleteTexture(this.colorLut3DTex);
    if (this.dummyLut3DTex) gl.deleteTexture(this.dummyLut3DTex);
    this.colorLut3DTex = null;
    this.dummyLut3DTex = null;
    this.colorLut3DSig = '';
    if (this.tileInstanceVbo) gl.deleteBuffer(this.tileInstanceVbo);
    if (this.tileArrayVao) gl.deleteVertexArray(this.tileArrayVao);
    this.tileInstanceVbo = null;
    this.tileArrayVao = null;
    if (this.quadVbo) gl.deleteBuffer(this.quadVbo);
    if (this.quadVao) gl.deleteVertexArray(this.quadVao);
    releaseAllCompositorPrograms(gl, this.programs, this.filterPrograms);
    this.filterPrograms = null;
    this.gl = null;
  }

  private renderCanvas2DFallback(state: CompositorRenderState): void {
    renderCompositorCanvas2DFallback(
      this.canvas,
      state,
      this.surfaceTextures.getSvgImageCache(),
      () => {
        if (this.lastState) this.render(this.lastState);
      }
    );
  }
}
