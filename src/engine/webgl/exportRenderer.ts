import { passesBackdrop } from '../passThrough';
import { lensPadding } from '../../filters/rawLens';
import { filterView } from '../../filters/rawFrame';
import { BlendMode, DocumentSettings, Layer, LayerMask } from '../../types/editor';
import { AdjustmentLayerData, isProfessionalFilterType } from '../../types/adjustments';
import { ProfessionalFilterData } from '../../filters/types';
import { computeSmartFiltersMaxExtentPx } from '../../filters/registry';
import { computeLayerStyleMaxExtentPx, hasActiveLayerStyles, LayerStylesConfig } from '../../utils/layerStyles';
import { hasActiveSmartFilters } from '../../utils/smartFilterEngine';
import { BlendColorPolicy } from '../../utils/colorManagement/types';
import { canvasPixelOptions, get2DContextWithColorSpace, WorkingColorSpace } from '../../utils/imageColorManagement';
import { isRasterBackedLayer } from '../../utils/rasterBounds';
import { computeGpuBandRects, unpremultiplyFlipBandRgba } from '../gpuExporter';
import { SurfaceStore } from '../SurfaceStore';
import {
  QualityBudgets,
  VisDocRect,
  computeQualityBudgets,
  hasActiveGlassmorphismEffect,
  hasActiveLensFlareEffect,
} from '../compositorCache';
import { LayerStylePassPhase } from './layerStylePass';
import { getUniformLoc, parseHexToVec4 } from './shaders';
import { BLEND_MODE_INDEX, FboTarget, LiveLayerTransformOverride, PreparedMaskShaderInfo } from './types';

export interface ExportRendererHost {
  getGl: () => WebGL2RenderingContext | null;
  isContextLost: () => boolean;
  getMaxTextureSize: () => number;
  getCompositeProg: () => WebGLProgram | null;
  getSvgImageCache: () => Map<string, HTMLImageElement>;
  getActiveBlendLinear: () => boolean;
  setActiveBlendLinear: (v: boolean) => void;
  getActiveCompareOriginal: () => boolean;
  setActiveCompareOriginal: (v: boolean) => void;
  getDefaultBlendColorPolicy: () => BlendColorPolicy | undefined;
  setActiveSceneRefs: (layers: Layer[], store: SurfaceStore) => void;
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
  bindMaskUniforms: (prog: WebGLProgram, maskInfo: PreparedMaskShaderInfo | null) => void;
  prepareMaskForShader: (
    layer: Layer,
    mask: LayerMask,
    doc: DocumentSettings,
    surfaceStore: SurfaceStore,
    budgets: QualityBudgets | undefined,
    cacheSuffix: 'mask' | 'fmask'
  ) => PreparedMaskShaderInfo | null;
  renderLeafRawIntoFbo: (
    layer: Layer,
    doc: DocumentSettings,
    surfaceStore: SurfaceStore,
    ov: LiveLayerTransformOverride | undefined,
    targetFbo: FboTarget,
    visDoc: VisDocRect,
    maxVectorTexDim: number
  ) => boolean;
  renderAdjustmentPass: (
    dst: FboTarget,
    out: FboTarget,
    style: { blendMode: BlendMode; opacity: number },
    adj: AdjustmentLayerData,
    doc: DocumentSettings,
    visDoc: VisDocRect,
    maskInfo: PreparedMaskShaderInfo | null
  ) => void;
  renderProfessionalFilterPass: (
    dst: FboTarget,
    out: FboTarget,
    style: { blendMode: BlendMode; opacity: number },
    filter: ProfessionalFilterData,
    doc: DocumentSettings,
    visDoc: VisDocRect,
    cacheKey: string,
    backdropFbo: FboTarget | null
  ) => void;
  renderFilterMaskBlendPass: (
    baseFbo: FboTarget,
    filteredFbo: FboTarget,
    outFbo: FboTarget,
    visDoc: VisDocRect,
    maskInfo: PreparedMaskShaderInfo | null
  ) => void;
  blendFboDirect: (srcFbo: FboTarget, dstFbo: FboTarget, opacity: number) => void;
  runLayerStylesPass: (
    srcFbo: FboTarget,
    styles: LayerStylesConfig,
    pxScale: number,
    phase: LayerStylePassPhase,
    bodyOverrideFbo?: FboTarget,
    origin?: VisDocRect
  ) => FboTarget;
  prepareClipBaseFbo: (baseSilhouetteFbo: FboTarget, clipAccFbo: FboTarget) => void;
  applyClipAlphaToFbo: (
    contentFbo: FboTarget,
    baseMaskFbo: FboTarget,
    outFbo: FboTarget
  ) => void;
}

interface OffscreenPool {
  pingA: FboTarget | null;
  pingB: FboTarget | null;
  leaf: FboTarget | null;
  smartBase: FboTarget | null;
  smartA: FboTarget | null;
  smartB: FboTarget | null;
}

/**
 * Offscreen full-resolution banded RGBA and thumbnail GPU renderer decoupled from interactive viewport caches.
 */
export class WebGL2ExportRenderer {
  private async preloadLayerAssetsForExport(
    layers: Layer[],
    doc: DocumentSettings,
    surfaceStore: SurfaceStore,
    svgImageCache: Map<string, HTMLImageElement>
  ): Promise<void> {
    const docSpace: WorkingColorSpace = doc.colorSpace === 'display-p3' ? 'display-p3' : 'srgb';
    const tasks: Array<Promise<unknown>> = [];

    for (const layer of layers) {
      if (!layer.visible || layer.opacity <= 0) continue;

      const effRasterUrl =
        layer.imageDataUrl ||
        (layer.type === 'smart_object' ? layer.smartObjectData?.originalImageDataUrl : undefined);
      if (isRasterBackedLayer(layer) && effRasterUrl) {
        const surfId = layer.surfaceId || `layer_${layer.id}`;
        if (!surfaceStore.get(surfId)) {
          tasks.push(
            surfaceStore.ensureFromDataUrlAsync(
              surfId,
              Math.max(1, Math.round(layer.surfaceWidth || layer.width || doc.width)),
              Math.max(1, Math.round(layer.surfaceHeight || layer.height || doc.height)),
              effRasterUrl,
              [0, 0, 0, 0],
              docSpace
            )
          );
        }
      }

      if (layer.mask?.enabled && layer.mask.imageDataUrl) {
        const mSurfId = layer.mask.surfaceId || `mask_${layer.id}`;
        if (!surfaceStore.get(mSurfId)) {
          const bg = layer.mask.backgroundValue ?? 255;
          tasks.push(
            surfaceStore.ensureFromDataUrlAsync(
              mSurfId,
              Math.max(1, Math.round(layer.mask.width || doc.width)),
              Math.max(1, Math.round(layer.mask.height || doc.height)),
              layer.mask.imageDataUrl,
              [bg, bg, bg, 255],
              docSpace,
              1
            )
          );
        }
      }

      if (layer.smartFiltersMask?.enabled && layer.smartFiltersMask.imageDataUrl) {
        const fmSurfId = layer.smartFiltersMask.surfaceId || `fmask_${layer.id}`;
        if (!surfaceStore.get(fmSurfId)) {
          const bg = layer.smartFiltersMask.backgroundValue ?? 255;
          tasks.push(
            surfaceStore.ensureFromDataUrlAsync(
              fmSurfId,
              Math.max(1, Math.round(layer.smartFiltersMask.width || doc.width)),
              Math.max(1, Math.round(layer.smartFiltersMask.height || doc.height)),
              layer.smartFiltersMask.imageDataUrl,
              [bg, bg, bg, 255],
              docSpace,
              1
            )
          );
        }
      }

      const hasObjs = Boolean(
        (layer.objects && layer.objects.length > 0) ||
          (layer.type === 'smart_object' &&
            layer.smartObjectData?.originalObjects &&
            layer.smartObjectData.originalObjects.length > 0)
      );
      const effSvgUrl =
        layer.svgDataUrl ||
        (layer.type === 'smart_object' ? layer.smartObjectData?.originalSvgDataUrl : undefined);
      if (!hasObjs && effSvgUrl) {
        let img = svgImageCache.get(effSvgUrl);
        if (!img) {
          img = new Image();
          svgImageCache.set(effSvgUrl, img);
          img.src = effSvgUrl;
        }
        if (!img.complete || img.naturalWidth === 0) {
          const targetImg = img;
          tasks.push(
            new Promise<void>(resolve => {
              const onDone = () => resolve();
              targetImg.addEventListener('load', onDone, { once: true });
              targetImg.addEventListener('error', onDone, { once: true });
            })
          );
        }
      }
    }

    if (tasks.length > 0) {
      await Promise.all(tasks);
    }
  }

  private renderHierarchyOffscreenGpu(
    doc: DocumentSettings,
    layers: Layer[],
    surfaceStore: SurfaceStore,
    visDoc: VisDocRect,
    targetW: number,
    targetH: number,
    includeBackground: boolean,
    budgets: QualityBudgets,
    maxVectorTexDim: number,
    pool: OffscreenPool,
    host: ExportRendererHost
  ): FboTarget {
    const gl = host.getGl()!;
    host.setActiveSceneRefs(layers, surfaceStore);
    pool.pingA = host.ensureFbo(pool.pingA, targetW, targetH);
    pool.pingB = host.ensureFbo(pool.pingB, targetW, targetH);
    pool.leaf = host.ensureFbo(pool.leaf, targetW, targetH);

    const childrenByParent = new Map<string, Layer[]>();
    const rootLayers: Layer[] = [];
    for (const l of layers) {
      if (!l.parentId) {
        rootLayers.push(l);
      } else {
        let arr = childrenByParent.get(l.parentId);
        if (!arr) {
          arr = [];
          childrenByParent.set(l.parentId, arr);
        }
        arr.push(l);
      }
    }

    const compositeTwoOffscreen = (
      dstFbo: FboTarget,
      srcFbo: FboTarget,
      outFbo: FboTarget,
      blendMode: BlendMode | 'pass-through',
      opacity: number,
      maskInfo: PreparedMaskShaderInfo | null
    ) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, outFbo.fbo);
      gl.viewport(0, 0, outFbo.w, outFbo.h);
      gl.disable(gl.BLEND);
      gl.disable(gl.SCISSOR_TEST);
      const comp = host.getCompositeProg()!;
      gl.useProgram(comp);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, dstFbo.tex);
      gl.uniform1i(getUniformLoc(gl, comp, 'uDstTex'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, srcFbo.tex);
      gl.uniform1i(getUniformLoc(gl, comp, 'uSrcTex'), 1);
      host.bindMaskUniforms(comp, maskInfo);
      gl.uniform1i(getUniformLoc(gl, comp, 'uBlendMode'), blendMode === 'pass-through' ? -1 : BLEND_MODE_INDEX[blendMode] ?? 0);
      gl.uniform1f(getUniformLoc(gl, comp, 'uOpacity'), opacity);
      gl.uniform1f(getUniformLoc(gl, comp, 'uBlendLinear'), host.getActiveBlendLinear() ? 1 : 0);
      gl.uniform4f(
        getUniformLoc(gl, comp, 'uVisDocRect'),
        visDoc.x,
        visDoc.y,
        visDoc.w,
        visDoc.h
      );
      host.drawQuad(comp, [0, 0, outFbo.w, outFbo.h], [outFbo.w, outFbo.h]);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, null);
    };

    const renderLeafToTarget = (
      layer: Layer,
      outFbo: FboTarget,
      backdropFbo?: FboTarget | null
    ): boolean => {
      if (hasActiveSmartFilters(layer)) {
        pool.smartBase = host.ensureFbo(pool.smartBase, targetW, targetH);
        const hasBase = host.renderLeafRawIntoFbo(
          layer,
          doc,
          surfaceStore,
          undefined,
          pool.smartBase,
          visDoc,
          maxVectorTexDim
        );
        if (!hasBase && !hasActiveLensFlareEffect(layer)) return false;

        const activeFilters = (layer.smartFilters || []).filter(
          f => f.enabled && (f.opacity ?? 1) > 0
        );
        pool.smartA = host.ensureFbo(pool.smartA, targetW, targetH);
        pool.smartB = host.ensureFbo(pool.smartB, targetW, targetH);
        let sCur = pool.smartBase;
        let sDst = pool.smartA;
        let sNext = pool.smartB;
        for (let i = 0; i < activeFilters.length; i++) {
          const f = activeFilters[i];
          if (isProfessionalFilterType(f.data.type)) {
            host.renderProfessionalFilterPass(
              sCur,
              sDst,
              { blendMode: f.blendMode, opacity: f.opacity },
              f.data as ProfessionalFilterData,
              ...filterView(f.data.type, layer, doc, visDoc),
              `offscreen:${layer.id}:${f.id}`,
              f.data.type === 'glassmorphism' ? (backdropFbo ?? null) : null
            );
          } else {
            host.renderAdjustmentPass(
              sCur,
              sDst,
              { blendMode: f.blendMode, opacity: f.opacity },
              f.data as AdjustmentLayerData,
              doc,
              visDoc,
              null
            );
          }
          sCur = sDst;
          const tmp = sDst;
          sDst = sNext;
          sNext = tmp;
        }
        const effFm = layer.smartFiltersMask;
        if (effFm && effFm.enabled) {
          const fMaskInfo = host.prepareMaskForShader(
            layer,
            effFm,
            doc,
            surfaceStore,
            budgets,
            'fmask'
          );
          if (fMaskInfo) {
            host.renderFilterMaskBlendPass(pool.smartBase, sCur, outFbo, visDoc, fMaskInfo);
          } else {
            host.copyFboToFbo(sCur, outFbo);
          }
        } else {
          host.copyFboToFbo(sCur, outFbo);
        }
        return true;
      }

      return host.renderLeafRawIntoFbo(
        layer,
        doc,
        surfaceStore,
        undefined,
        outFbo,
        visDoc,
        maxVectorTexDim
      );
    };

    const pxScale = targetW / Math.max(1e-4, visDoc.w);

    const applyMaskOffscreen = (
      srcFbo: FboTarget,
      maskInfo: PreparedMaskShaderInfo
    ): FboTarget => {
      const blank = host.ensureFbo(null, srcFbo.w, srcFbo.h);
      const masked = host.ensureFbo(null, srcFbo.w, srcFbo.h);
      gl.bindFramebuffer(gl.FRAMEBUFFER, blank.fbo);
      gl.viewport(0, 0, blank.w, blank.h);
      gl.disable(gl.SCISSOR_TEST);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      compositeTwoOffscreen(blank, srcFbo, masked, 'normal', 1, maskInfo);
      host.deleteFbo(blank);
      return masked;
    };

    const compositeStyledOffscreen = (
      srcFbo: FboTarget,
      node: Layer,
      maskInfo: PreparedMaskShaderInfo | null,
      curA: FboTarget,
      curB: FboTarget
    ): [FboTarget, FboTarget] => {
      const useStyles = !host.getActiveCompareOriginal() && hasActiveLayerStyles(node.layerStyles);
      if (!useStyles) {
        if (!host.getActiveBlendLinear() && node.blendMode === 'normal' && !maskInfo) {
          host.blendFboDirect(srcFbo, curA, node.opacity);
          return [curA, curB];
        }
        compositeTwoOffscreen(curA, srcFbo, curB, node.blendMode, node.opacity, maskInfo);
        return [curB, curA];
      }

      let maskTemp: FboTarget | null = null;
      const styleInput = maskInfo ? (maskTemp = applyMaskOffscreen(srcFbo, maskInfo)) : srcFbo;
      const styledOut = host.runLayerStylesPass(styleInput, node.layerStyles!, pxScale, 'all', undefined, visDoc);
      if (!host.getActiveBlendLinear() && node.blendMode === 'normal') {
        host.blendFboDirect(styledOut, curA, node.opacity);
        if (maskTemp) host.deleteFbo(maskTemp);
        return [curA, curB];
      }
      compositeTwoOffscreen(curA, styledOut, curB, node.blendMode, node.opacity, null);
      if (maskTemp) host.deleteFbo(maskTemp);
      return [curB, curA];
    };

    const renderSingleOffscreen = (
      node: Layer,
      curA: FboTarget,
      curB: FboTarget
    ): [FboTarget, FboTarget] => {
      if (!node.visible || node.opacity <= 0) return [curA, curB];
      if (node.type === 'group') {
        const children = childrenByParent.get(node.id) || [];
        if (children.length === 0) return [curA, curB];
        if (passesBackdrop(node)) {
          if (node.opacity === 1 && !node.mask?.enabled) return renderNodeList(children, curA, curB);
          const saved = host.ensureFbo(null, targetW, targetH);
          try {
            host.copyFboToFbo(curA, saved);
            const [result, output] = renderNodeList(children, curA, curB);
            const mask = node.mask?.enabled
              ? host.prepareMaskForShader(node, node.mask, doc, surfaceStore, budgets, 'mask')
              : null;
            compositeTwoOffscreen(saved, result, output, 'pass-through', node.opacity, mask);
            return [output, result];
          } finally {
            host.deleteFbo(saved);
          }
        }
        let gA = host.ensureFbo(null, targetW, targetH);
        let gB = host.ensureFbo(null, targetW, targetH);
        try {
          gl.bindFramebuffer(gl.FRAMEBUFFER, gA.fbo);
          gl.viewport(0, 0, targetW, targetH);
          gl.disable(gl.SCISSOR_TEST);
          gl.clearColor(0, 0, 0, 0);
          gl.clear(gl.COLOR_BUFFER_BIT);
          [gA, gB] = renderNodeList(children, gA, gB);
          const gMaskInfo =
            node.mask && node.mask.enabled
              ? host.prepareMaskForShader(node, node.mask, doc, surfaceStore, budgets, 'mask')
              : null;
          return compositeStyledOffscreen(gA, node, gMaskInfo, curA, curB);
        } finally {
          host.deleteFbo(gA);
          host.deleteFbo(gB);
        }
      }

      const maskInfo =
        node.mask && node.mask.enabled
          ? host.prepareMaskForShader(node, node.mask, doc, surfaceStore, budgets, 'mask')
          : null;

      if (node.type === 'adjustment' && node.adjustmentData) {
        host.renderAdjustmentPass(
          curA,
          curB,
          node,
          node.adjustmentData,
          doc,
          visDoc,
          maskInfo
        );
        return [curB, curA];
      }

      const leafFbo = pool.leaf!;
      const hasPixels = renderLeafToTarget(
        node,
        leafFbo,
        !host.getActiveCompareOriginal() && hasActiveGlassmorphismEffect(node) ? curA : null
      );
      if (!hasPixels) return [curA, curB];
      return compositeStyledOffscreen(leafFbo, node, maskInfo, curA, curB);
    };

    const renderNodeList = (
      nodes: Layer[],
      curA: FboTarget,
      curB: FboTarget
    ): [FboTarget, FboTarget] => {
      let i = 0;
      while (i < nodes.length) {
        const base = nodes[i];
        let runEnd = i;
        while (runEnd + 1 < nodes.length && nodes[runEnd + 1].clippingMask) {
          runEnd++;
        }

        if (!base.visible || base.opacity <= 0) {
          i = runEnd + 1;
          continue;
        }

        const clippedDependents: Layer[] = [];
        for (let k = i + 1; k <= runEnd; k++) {
          const dep = nodes[k];
          if (dep.visible && dep.opacity > 0) {
            clippedDependents.push(dep);
          }
        }

        if (clippedDependents.length === 0) {
          [curA, curB] = renderSingleOffscreen(base, curA, curB);
          i = runEnd + 1;
          continue;
        }

        let baseTemp: FboTarget | null = null;
        if (base.type === 'group') {
          const children = childrenByParent.get(base.id) || [];
          if (children.length > 0) {
            let gA = host.ensureFbo(null, targetW, targetH);
            let gB = host.ensureFbo(null, targetW, targetH);
            gl.bindFramebuffer(gl.FRAMEBUFFER, gA.fbo);
            gl.viewport(0, 0, targetW, targetH);
            gl.disable(gl.SCISSOR_TEST);
            gl.clearColor(0, 0, 0, 0);
            gl.clear(gl.COLOR_BUFFER_BIT);
            [gA, gB] = renderNodeList(children, gA, gB);
            host.deleteFbo(gB);
            baseTemp = gA;
          }
        } else if (base.type !== 'adjustment') {
          const f = host.ensureFbo(null, targetW, targetH);
          const baseBackdrop =
            !host.getActiveCompareOriginal() && hasActiveGlassmorphismEffect(base) ? curA : null;
          if (renderLeafToTarget(base, f, baseBackdrop)) {
            baseTemp = f;
          } else {
            host.deleteFbo(f);
          }
        }

        if (!baseTemp) {
          i = runEnd + 1;
          continue;
        }

        const bMaskInfo =
          base.mask && base.mask.enabled
            ? host.prepareMaskForShader(base, base.mask, doc, surfaceStore, budgets, 'mask')
            : null;
        const baseSilhouette = bMaskInfo
          ? (() => {
              const m = applyMaskOffscreen(baseTemp!, bMaskInfo);
              host.deleteFbo(baseTemp!);
              return m;
            })()
          : baseTemp;

        const useBStyles = !host.getActiveCompareOriginal() && hasActiveLayerStyles(base.layerStyles);
        let clipAccA = host.ensureFbo(null, targetW, targetH);
        let clipAccB = host.ensureFbo(null, targetW, targetH);
        const clipOut = host.ensureFbo(null, targetW, targetH);

        try {
          if (useBStyles) {
            const outerStyled = host.runLayerStylesPass(
              baseSilhouette,
              base.layerStyles!,
              pxScale,
              'outer-only'
            );
            if (!host.getActiveBlendLinear() && base.blendMode === 'normal') {
              host.blendFboDirect(outerStyled, curA, base.opacity);
            } else {
              compositeTwoOffscreen(curA, outerStyled, curB, base.blendMode, base.opacity, null);
              [curA, curB] = [curB, curA];
            }
          }

          host.prepareClipBaseFbo(baseSilhouette, clipAccA);
          for (const dep of clippedDependents) {
            [clipAccA, clipAccB] = renderSingleOffscreen(dep, clipAccA, clipAccB);
          }
          host.applyClipAlphaToFbo(clipAccA, baseSilhouette, clipOut);

          const finalClipped = useBStyles
            ? host.runLayerStylesPass(baseSilhouette, base.layerStyles!, pxScale, 'inner-on-body', clipOut, visDoc)
            : clipOut;

          if (!host.getActiveBlendLinear() && base.blendMode === 'normal') {
            host.blendFboDirect(finalClipped, curA, base.opacity);
          } else {
            compositeTwoOffscreen(curA, finalClipped, curB, base.blendMode, base.opacity, null);
            [curA, curB] = [curB, curA];
          }
        } finally {
          host.deleteFbo(baseSilhouette);
          host.deleteFbo(clipAccA);
          host.deleteFbo(clipAccB);
          host.deleteFbo(clipOut);
        }

        i = runEnd + 1;
      }
      return [curA, curB];
    };

    const [bgR, bgG, bgB, bgA] = includeBackground
      ? parseHexToVec4(doc.backgroundColor)
      : [0, 0, 0, 0];
    gl.bindFramebuffer(gl.FRAMEBUFFER, pool.pingA.fbo);
    gl.viewport(0, 0, targetW, targetH);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(bgR * bgA, bgG * bgA, bgB * bgA, bgA);
    gl.clear(gl.COLOR_BUFFER_BIT);

    const [finalA, finalB] = renderNodeList(rootLayers, pool.pingA, pool.pingB);
    pool.pingA = finalA;
    pool.pingB = finalB;
    return finalA;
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
    },
    host: ExportRendererHost
  ): Promise<Uint8ClampedArray | null> {
    const gl = host.getGl();
    if (!gl || host.isContextLost()) return null;

    const docW = Math.max(1, Math.round(doc.width));
    const docH = Math.max(1, Math.round(doc.height));
    const normalizedDoc =
      docW === doc.width && docH === doc.height ? doc : { ...doc, width: docW, height: docH };

    await this.preloadLayerAssetsForExport(layers, normalizedDoc, surfaceStore, host.getSvgImageCache());
    if (host.isContextLost()) return null;

    const maxTex = host.getMaxTextureSize();
    const includeBg = Boolean(
      options.includeBackground &&
        normalizedDoc.backgroundColor &&
        normalizedDoc.backgroundColor !== 'transparent'
    );
    const opticalPadding = layers.reduce((n, l) => l.visible && hasActiveSmartFilters(l)
      ? Math.max(n, lensPadding(l.smartFilters, l.width || docW, l.height || docH)) : n, 0);
    const maxStyleHalo = opticalPadding + Math.min(
      docH,
      layers.reduce(
        (acc, l) =>
          l.visible && l.opacity > 0
            ? Math.max(
                acc,
                computeLayerStyleMaxExtentPx(l.layerStyles) +
                (hasActiveSmartFilters(l) ? computeSmartFiltersMaxExtentPx(l.smartFilters) : 0)
              )
            : acc,
        0
      )
    );
    if (maxStyleHalo * 2 + 128 > maxTex) return null;
    const baseBandHeight = Math.max(
      128,
      Math.min(options.bandHeight ?? 512, Math.max(128, maxTex - maxStyleHalo * 2))
    );
    const bands = computeGpuBandRects(docW, docH, baseBandHeight, maxTex);
    const outRgba = new Uint8ClampedArray(docW * docH * 4);
    const budgets = computeQualityBudgets({
      docWidth: docW,
      docHeight: docH,
      zoom: 1,
      dpr: 1,
      previewScale: 1,
      qualityMode: 'full',
      maxTextureSize: maxTex,
    });
    const maxVectorTexDim = Math.min(4096, maxTex);

    const pool: OffscreenPool = {
      pingA: null,
      pingB: null,
      leaf: null,
      smartBase: null,
      smartA: null,
      smartB: null,
    };

    const prevBlendLinear = host.getActiveBlendLinear();
    const prevCompareOriginal = host.getActiveCompareOriginal();
    host.setActiveBlendLinear(
      (options.blendColorPolicy ?? host.getDefaultBlendColorPolicy()) === 'linear-rgb'
    );
    host.setActiveCompareOriginal(false);

    try {
      let bandScratch = new Uint8Array(bands[0].w * bands[0].h * 4);
      for (let bi = 0; bi < bands.length; bi++) {
        const b = bands[bi];
        const padTop = maxStyleHalo > 0 && b.y > 0 ? maxStyleHalo : 0;
        const padBottom = maxStyleHalo > 0 && b.y + b.h < docH ? maxStyleHalo : 0;
        const renderH = b.h + padTop + padBottom;
        const needed = b.w * b.h * 4;
        if (bandScratch.length < needed) {
          bandScratch = new Uint8Array(needed);
        }

        const outFbo = this.renderHierarchyOffscreenGpu(
          normalizedDoc,
          layers,
          surfaceStore,
          { x: b.x, y: b.y - padTop, w: b.w, h: renderH },
          b.w,
          renderH,
          includeBg,
          budgets,
          maxVectorTexDim,
          pool,
          host
        );

        gl.bindFramebuffer(gl.FRAMEBUFFER, outFbo.fbo);
        const readView = bandScratch.subarray(0, needed);
        gl.readPixels(0, padBottom, b.w, b.h, gl.RGBA, gl.UNSIGNED_BYTE, readView);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);

        unpremultiplyFlipBandRgba(readView, b.w, b.h, outRgba, docW, b.x, b.y);
        options.onProgress?.((bi + 1) / bands.length);

        if (bands.length > 1 && bi < bands.length - 1) {
          await new Promise<void>(resolve => setTimeout(resolve, 0));
        }
      }
      return outRgba;
    } finally {
      host.setActiveBlendLinear(prevBlendLinear);
      host.setActiveCompareOriginal(prevCompareOriginal);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      host.deleteFbo(pool.pingA);
      host.deleteFbo(pool.pingB);
      host.deleteFbo(pool.leaf);
      host.deleteFbo(pool.smartBase);
      host.deleteFbo(pool.smartA);
      host.deleteFbo(pool.smartB);
    }
  }

  public async renderThumbnailCanvasGpu(
    doc: DocumentSettings,
    layers: Layer[],
    surfaceStore: SurfaceStore,
    options: {
      includeBackground?: boolean;
      maxSize?: number;
      blendColorPolicy?: BlendColorPolicy;
    },
    host: ExportRendererHost
  ): Promise<HTMLCanvasElement | null> {
    const gl = host.getGl();
    if (!gl || host.isContextLost()) return null;

    const docW = Math.max(1, Math.round(doc.width));
    const docH = Math.max(1, Math.round(doc.height));
    const normalizedDoc =
      docW === doc.width && docH === doc.height ? doc : { ...doc, width: docW, height: docH };

    await this.preloadLayerAssetsForExport(layers, normalizedDoc, surfaceStore, host.getSvgImageCache());
    if (host.isContextLost()) return null;

    const maxTex = host.getMaxTextureSize();
    const maxSize = Math.max(32, Math.min(maxTex, Math.round(options.maxSize ?? 256)));
    const scale = Math.min(1, maxSize / Math.max(docW, docH));
    const outW = Math.max(1, Math.round(docW * scale));
    const outH = Math.max(1, Math.round(docH * scale));
    const includeBg = Boolean(
      options.includeBackground &&
        normalizedDoc.backgroundColor &&
        normalizedDoc.backgroundColor !== 'transparent'
    );

    const budgets = computeQualityBudgets({
      docWidth: docW,
      docHeight: docH,
      zoom: scale,
      dpr: 1,
      previewScale: 1,
      qualityMode: scale >= 0.99 ? 'settled' : 'interactive',
      maxTextureSize: maxTex,
    });

    const pool: OffscreenPool = {
      pingA: null,
      pingB: null,
      leaf: null,
      smartBase: null,
      smartA: null,
      smartB: null,
    };

    const prevBlendLinear = host.getActiveBlendLinear();
    const prevCompareOriginal = host.getActiveCompareOriginal();
    host.setActiveBlendLinear(
      (options.blendColorPolicy ?? host.getDefaultBlendColorPolicy()) === 'linear-rgb'
    );
    host.setActiveCompareOriginal(false);

    try {
      const outFbo = this.renderHierarchyOffscreenGpu(
        normalizedDoc,
        layers,
        surfaceStore,
        { x: 0, y: 0, w: docW, h: docH },
        outW,
        outH,
        includeBg,
        budgets,
        Math.min(2048, maxTex),
        pool,
        host
      );

      const raw = new Uint8Array(outW * outH * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, outFbo.fbo);
      gl.readPixels(0, 0, outW, outH, gl.RGBA, gl.UNSIGNED_BYTE, raw);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      const straight = new Uint8ClampedArray(outW * outH * 4);
      unpremultiplyFlipBandRgba(raw, outW, outH, straight, outW, 0, 0);

      const outCanvas = window.document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = outH;
      const docSpace: WorkingColorSpace =
        normalizedDoc.colorSpace === 'display-p3' ? 'display-p3' : 'srgb';
      const ctx = get2DContextWithColorSpace(outCanvas, docSpace, { willReadFrequently: true });
      if (!ctx) return null;
      ctx.putImageData(new ImageData(straight, outW, outH, canvasPixelOptions(ctx)), 0, 0);
      return outCanvas;
    } finally {
      host.setActiveBlendLinear(prevBlendLinear);
      host.setActiveCompareOriginal(prevCompareOriginal);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      host.deleteFbo(pool.pingA);
      host.deleteFbo(pool.pingB);
      host.deleteFbo(pool.leaf);
      host.deleteFbo(pool.smartBase);
      host.deleteFbo(pool.smartA);
      host.deleteFbo(pool.smartB);
    }
  }
}
