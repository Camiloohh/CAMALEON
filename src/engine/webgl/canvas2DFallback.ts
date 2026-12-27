import { canvasPixelOptions } from '../../utils/imageColorManagement';
import { passesBackdrop, mixGroup } from '../passThrough';
import { Layer } from '../../types/editor';
import { renderVectorObjectToContext } from '../../utils/vector';
import { isRasterBackedLayer } from '../../utils/rasterBounds';
import { renderGradientBandToRgba } from '../../utils/gradientEngine';
import { applySmartFilterStackToRgba } from '../../utils/smartFilterEngine';
import { createLayerPbrResolver } from '../../pbr';
import { buildProcessedMaskAlphaData } from '../../utils/maskEngine';
import { blendAdjustedPixelsWithMask } from '../../utils/maskPixelOps';
import { applyAdjustmentLayer, normalizeGradientStops } from '../../utils/adjustmentEngine';
import { flattenAlphaToOpaqueInRgba } from '../../utils/clippingMasks';
import { get2DContextWithColorSpace } from '../../utils/imageColorManagement';
import { hasActiveLayerStyles, renderLayerWithStylesCanvas2D } from '../../utils/layerStyles';
import {
  applyHomography,
  getDefaultQuadCorners,
  isNonRectangularQuad,
  solveHomography,
} from '../../utils/perspectiveTransform';
import { CompositorRenderState } from './types';
import { buildPaddedTileUploadBuffer, TILE_SLICE_DIM } from './tileApron';

function makeOffscreen(w: number, h: number, colorSpace: 'srgb' | 'display-p3', willRead = false) {
  const c = window.document.createElement('canvas');
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  const ctx = get2DContextWithColorSpace(c, colorSpace, { willReadFrequently: willRead });
  return { c, ctx };
}

import { dissolveSilhouette } from '../dissolve';
import { mapBlendModeToCanvas2D } from '../../utils/blendModes';

function mapBlendMode(mode: string | undefined): GlobalCompositeOperation {
  if (!mode || mode === 'normal') return 'source-over';
  return mapBlendModeToCanvas2D(mode as Parameters<typeof mapBlendModeToCanvas2D>[0]);
}

export function renderCompositorCanvas2DFallback(
  canvas: HTMLCanvasElement,
  state: CompositorRenderState,
  svgImageCache: Map<string, HTMLImageElement>,
  onSvgImageReady: () => void
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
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
    dpr = 1,
    transformOverrides,
  } = state;

  const canvasW = Math.max(1, Math.round(viewportWidth * dpr));
  const canvasH = Math.max(1, Math.round(viewportHeight * dpr));
  if (canvas.width !== canvasW || canvas.height !== canvasH) {
    canvas.width = canvasW;
    canvas.height = canvasH;
  }

  const docSpace: 'srgb' | 'display-p3' = doc.colorSpace === 'display-p3' ? 'display-p3' : 'srgb';
  const pxScale = Math.max(0.05, zoom * dpr);

  const applyDocViewportTransform = (target: CanvasRenderingContext2D) => {
    target.setTransform(1, 0, 0, 1, 0, 0);
    target.scale(dpr, dpr);
    const docCx = doc.width * 0.5;
    const docCy = doc.height * 0.5;
    target.translate(pan.x + docCx * zoom, pan.y + docCy * zoom);
    if (viewFlipH || viewFlipV) target.scale(viewFlipH ? -1 : 1, viewFlipV ? -1 : 1);
    if (viewRotation) target.rotate((viewRotation * Math.PI) / 180);
    target.scale(zoom, zoom);
    target.translate(-docCx, -docCy);
    target.beginPath();
    target.rect(0, 0, doc.width, doc.height);
    target.clip();
  };

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvasW, canvasH);
  ctx.save();
  applyDocViewportTransform(ctx);

  if (doc.backgroundColor && doc.backgroundColor !== 'transparent') {
    ctx.fillStyle = doc.backgroundColor;
    ctx.fillRect(0, 0, doc.width, doc.height);
  }

  const tileCanvas = window.document.createElement('canvas');
  const tileCtx = get2DContextWithColorSpace(tileCanvas, docSpace);
  const tilePadScratch = new Uint8Array(TILE_SLICE_DIM * TILE_SLICE_DIM * 4);
  const compareOriginal = Boolean(state.colorView?.compareOriginal);
  const pbrResolver = createLayerPbrResolver(layers, surfaceStore);

  const childrenByParent = new Map<string | null, Layer[]>();
  for (const l of layers) {
    const pid = l.parentId ?? null;
    const arr = childrenByParent.get(pid);
    if (arr) arr.push(l);
    else childrenByParent.set(pid, [l]);
  }

  const computeViewportLayerMaskAlpha = (layer: Layer): Uint8ClampedArray | null => {
    const ov = transformOverrides?.get(layer.id);
    const effMask = ov?.mask ?? layer.mask;
    if (!effMask || !effMask.enabled) return null;
    const maskSurf = effMask.surfaceId ? surfaceStore.get(effMask.surfaceId) : undefined;
    if (!maskSurf) return null;

    const { ctx: mCtx } = makeOffscreen(canvasW, canvasH, docSpace, true);
    if (!mCtx) return null;

    const mw = effMask.width || doc.width;
    const mh = effMask.height || doc.height;
    const mx = effMask.x || 0;
    const my = effMask.y || 0;
    const mrot = effMask.rotation || 0;

    mCtx.save();
    applyDocViewportTransform(mCtx);
    mCtx.fillStyle = (effMask.backgroundValue ?? 255) === 0 ? '#000000' : '#ffffff';
    mCtx.fillRect(0, 0, doc.width, doc.height);
    mCtx.translate(mx + mw / 2, my + mh / 2);
    if (mrot) mCtx.rotate((mrot * Math.PI) / 180);
    mCtx.translate(-mw / 2, -mh / 2);

    const rawMaskCanvas = surfaceStore.toCanvas(effMask.surfaceId!, docSpace);
    if (rawMaskCanvas) {
      mCtx.drawImage(rawMaskCanvas, 0, 0, mw, mh);
    }
    mCtx.restore();

    const rawM = mCtx.getImageData(0, 0, canvasW, canvasH).data;
    return buildProcessedMaskAlphaData(
      rawM,
      canvasW,
      canvasH,
      effMask.density ?? 100,
      (effMask.feather ?? 0) * pxScale,
      effMask.backgroundValue ?? 255,
      Math.round((effMask.expandContract ?? 0) * pxScale),
      Math.round((effMask.smooth ?? 0) * pxScale)
    ).alphaBuffer;
  };

  const applyLayerMaskToViewportCanvas = (
    targetCanvas: HTMLCanvasElement,
    layer: Layer
  ): void => {
    const alphaBuffer = computeViewportLayerMaskAlpha(layer);
    if (!alphaBuffer) return;

    const tCtx = get2DContextWithColorSpace(targetCanvas, docSpace, { willReadFrequently: true });
    if (!tCtx) return;
    const img = tCtx.getImageData(0, 0, canvasW, canvasH);
    const d = img.data;
    for (let i = 0; i < alphaBuffer.length; i++) {
      d[i * 4 + 3] = Math.round((d[i * 4 + 3] * alphaBuffer[i]) / 255);
    }
    tCtx.putImageData(img, 0, 0);
  };

  const renderLeafToDocCtx = (layer: Layer, targetCtx: CanvasRenderingContext2D): void => {
    const ov = transformOverrides?.get(layer.id);
    const lx = ov?.x ?? layer.x ?? 0;
    const ly = ov?.y ?? layer.y ?? 0;
    const lw = ov?.width ?? layer.width ?? doc.width;
    const lh = ov?.height ?? layer.height ?? doc.height;
    const lrot = ov?.rotation ?? layer.rotation ?? 0;

    const effSurfaceId = ov?.surfaceId ?? layer.surfaceId;
    const effObjects =
      ov?.objects ??
      (layer.objects && layer.objects.length > 0
        ? layer.objects
        : layer.type === 'smart_object'
        ? layer.smartObjectData?.originalObjects
        : undefined);
    const effSvgUrl =
      layer.svgDataUrl ||
      (layer.type === 'smart_object' ? layer.smartObjectData?.originalSvgDataUrl : undefined);

    const drawLayerRawTo = (drawCtx: CanvasRenderingContext2D) => {
      const effGradData =
        layer.type === 'gradient'
          ? ov?.gradientData ?? layer.gradientData
          : layer.type === 'smart_object' && layer.smartObjectData?.originalType === 'gradient'
          ? ov?.gradientData ?? layer.gradientData ?? layer.smartObjectData.originalGradientData
          : undefined;
      if (effGradData) {
        const gw = Math.max(1, Math.min(1024, Math.round(doc.width)));
        const gh = Math.max(1, Math.min(1024, Math.round(doc.height)));
        const gCanvas = window.document.createElement('canvas');
        gCanvas.width = gw;
        gCanvas.height = gh;
        const gCtx = gCanvas.getContext('2d');
        if (gCtx) {
          const buf = new Uint8ClampedArray(gw * gh * 4);
          renderGradientBandToRgba(buf, gw, 0, gh, effGradData, {
            scaleX: doc.width / gw,
            scaleY: doc.height / gh,
          });
          gCtx.putImageData(new ImageData(buf, gw, gh), 0, 0);
          drawCtx.save();
          drawCtx.drawImage(gCanvas, 0, 0, doc.width, doc.height);
          drawCtx.restore();
        }
      } else if (layer.type === 'adjustment' && layer.adjustmentData?.type === 'color-fill') {
        drawCtx.fillStyle = layer.adjustmentData.color || '#ffffff';
        drawCtx.fillRect(0, 0, doc.width, doc.height);
      } else if (layer.type === 'adjustment' && layer.adjustmentData?.type === 'gradient-fill') {
        const adj = layer.adjustmentData;
        const stops = normalizeGradientStops(adj.stops, adj.reverse);
        const scaleFactor = Math.max(0.01, (Number.isFinite(adj.scale) ? adj.scale : 100) / 100);
        const cx = doc.width * 0.5;
        const cy = doc.height * 0.5;
        let grad: CanvasGradient;
        if (adj.gradientType === 'radial') {
          const rad = Math.max(1, Math.max(doc.width, doc.height) * 0.5 * scaleFactor);
          grad = drawCtx.createRadialGradient(cx, cy, 0, cx, cy, rad);
        } else {
          const angleRad = (((Number.isFinite(adj.angle) ? adj.angle : 90) + 90) * Math.PI) / 180;
          const diag = Math.max(1, Math.hypot(doc.width, doc.height) * 0.5 * scaleFactor);
          const dx = Math.cos(angleRad) * diag;
          const dy = Math.sin(angleRad) * diag;
          grad = drawCtx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
        }
        for (const s of stops) {
          grad.addColorStop(
            Math.max(0, Math.min(1, s.position / 100)),
            `rgba(${s.r},${s.g},${s.b},${s.opacity})`
          );
        }
        drawCtx.fillStyle = grad;
        drawCtx.fillRect(0, 0, doc.width, doc.height);
      } else if (isRasterBackedLayer(layer) && effSurfaceId) {
        const surf = surfaceStore.get(effSurfaceId);
        if (surf && tileCtx) {
          for (const key of surf.tiles.keys()) {
            const tc = surf.getTileCoordsByKey(key);
            const padded = buildPaddedTileUploadBuffer(surf, key, tilePadScratch, false);
            if (tileCanvas.width !== padded.uploadW || tileCanvas.height !== padded.uploadH) {
              tileCanvas.width = padded.uploadW;
              tileCanvas.height = padded.uploadH;
            }
            let rgba: Uint8ClampedArray<ArrayBuffer>;
            if (surf.channels === 1) {
              const pxCount = padded.uploadW * padded.uploadH;
              rgba = new Uint8ClampedArray(pxCount * 4);
              for (let i = 0; i < pxCount; i++) {
                const v = padded.view[i];
                const p = i * 4;
                rgba[p] = v;
                rgba[p + 1] = v;
                rgba[p + 2] = v;
                rgba[p + 3] = 255;
              }
            } else {
              rgba = new Uint8ClampedArray(padded.view);
            }
            tileCtx.putImageData(new ImageData(rgba, padded.uploadW, padded.uploadH), 0, 0);
            drawCtx.drawImage(
              tileCanvas,
              1,
              1,
              tc.width,
              tc.height,
              (tc.x * lw) / surf.width,
              (tc.y * lh) / surf.height,
              (tc.width * lw) / surf.width,
              (tc.height * lh) / surf.height
            );
          }
        }
      } else if (effObjects && effObjects.length > 0) {
        for (const obj of effObjects) {
          renderVectorObjectToContext(drawCtx, obj, 0, 0);
        }
      } else if (effSvgUrl) {
        let img = svgImageCache.get(effSvgUrl);
        if (!img) {
          img = new Image();
          img.onload = onSvgImageReady;
          img.src = effSvgUrl;
          svgImageCache.set(effSvgUrl, img);
        }
        if (img.complete && img.naturalWidth > 0) {
          drawCtx.drawImage(img, 0, 0, lw, lh);
        }
      }
    };

    const effFilters =
      ov?.smartFiltersOverride !== undefined
        ? ov.smartFiltersOverride
        : layer.type === 'smart_object' && layer.smartFiltersEnabled !== false
        ? layer.smartFilters
        : undefined;
    const hasEffFilters =
      !compareOriginal &&
      Boolean(effFilters && effFilters.some(f => f.enabled && (f.opacity ?? 1) > 0));

    if (hasEffFilters) {
      const off = window.document.createElement('canvas');
      off.width = Math.max(1, Math.round(doc.width));
      off.height = Math.max(1, Math.round(doc.height));
      const oCtx = get2DContextWithColorSpace(off, docSpace, { willReadFrequently: true });
      if (oCtx) {
        oCtx.save();
        oCtx.translate(lx + lw / 2, ly + lh / 2);
        if (lrot) oCtx.rotate((lrot * Math.PI) / 180);
        oCtx.translate(-lw / 2, -lh / 2);
        drawLayerRawTo(oCtx);
        oCtx.restore();

        const imgData = oCtx.getImageData(0, 0, off.width, off.height);
        let filterMaskAlpha: Uint8ClampedArray | null = null;
        const effFm = ov?.filterMask ?? layer.smartFiltersMask;
        if (effFm?.enabled) {
          const fmCanvas = effFm.surfaceId ? surfaceStore.toCanvas(effFm.surfaceId, docSpace) : null;
          if (fmCanvas) {
            const mDoc = window.document.createElement('canvas');
            mDoc.width = off.width;
            mDoc.height = off.height;
            const mCtx = get2DContextWithColorSpace(mDoc, docSpace);
            if (mCtx) {
              mCtx.fillStyle = (effFm.backgroundValue ?? 255) === 0 ? '#000000' : '#ffffff';
              mCtx.fillRect(0, 0, off.width, off.height);
              mCtx.save();
              mCtx.translate((effFm.x || 0) + (effFm.width || off.width) / 2, (effFm.y || 0) + (effFm.height || off.height) / 2);
              if (effFm.rotation) mCtx.rotate((effFm.rotation * Math.PI) / 180);
              mCtx.drawImage(fmCanvas, -(effFm.width || off.width) / 2, -(effFm.height || off.height) / 2, effFm.width || off.width, effFm.height || off.height);
              mCtx.restore();
              const rawM = mCtx.getImageData(0, 0, off.width, off.height).data;
              filterMaskAlpha = buildProcessedMaskAlphaData(
                rawM,
                off.width,
                off.height,
                effFm.density ?? 100,
                effFm.feather ?? 0,
                effFm.backgroundValue ?? 255,
                effFm.expandContract ?? 0,
                effFm.smooth ?? 0
              ).alphaBuffer;
            }
          }
        }
        let backdropRgba: Uint8ClampedArray | undefined;
        if (effFilters?.some(f => f.enabled && f.data.type === 'glassmorphism')) {
          const bgCanvas = window.document.createElement('canvas');
          bgCanvas.width = off.width;
          bgCanvas.height = off.height;
          const bgCtx = get2DContextWithColorSpace(bgCanvas, docSpace, { willReadFrequently: true });
          if (bgCtx) {
            try {
              const m = targetCtx.getTransform().invertSelf();
              bgCtx.setTransform(m.a, m.b, m.c, m.d, m.e, m.f);
              bgCtx.drawImage(targetCtx.canvas, 0, 0);
              bgCtx.setTransform(1, 0, 0, 1, 0, 0);
              backdropRgba = bgCtx.getImageData(0, 0, off.width, off.height).data;
            } catch {
              backdropRgba = undefined;
            }
          }
        }
        const filtered = applySmartFilterStackToRgba(
          imgData.data,
          off.width,
          off.height,
          { ...layer, smartFilters: effFilters, smartFiltersEnabled: true },
          filterMaskAlpha,
          {
            docWidth: doc.width,
            docHeight: doc.height,
            offsetX: 0,
            offsetY: 0,
            scaleX: 1,
            scaleY: 1,
          },
          { layerResolver: pbrResolver, includeVisualPreview: true, backdropRgba }
        );
        imgData.data.set(filtered);
        oCtx.putImageData(imgData, 0, 0);
        targetCtx.drawImage(off, 0, 0);
        return;
      }
    }

    if (ov?.quadCorners && isNonRectangularQuad(ov.quadCorners)) {
      const srcW = Math.max(1, Math.round(lw));
      const srcH = Math.max(1, Math.round(lh));
      const { c: qCanvas, ctx: qCtx } = makeOffscreen(srcW, srcH, docSpace);
      if (qCtx) {
        drawLayerRawTo(qCtx);
        const srcQuad = getDefaultQuadCorners(0, 0, srcW, srcH, 0);
        const H = solveHomography(srcQuad, ov.quadCorners);
        if (H) {
          const steps = 10;
          const drawTexturedTri = (
            sx0: number, sy0: number, sx1: number, sy1: number, sx2: number, sy2: number,
            dx0: number, dy0: number, dx1: number, dy1: number, dx2: number, dy2: number
          ) => {
            const denom = (sx1 - sx0) * (sy2 - sy0) - (sx2 - sx0) * (sy1 - sy0);
            if (Math.abs(denom) < 1e-5) return;
            targetCtx.save();
            targetCtx.beginPath();
            targetCtx.moveTo(dx0, dy0);
            targetCtx.lineTo(dx1, dy1);
            targetCtx.lineTo(dx2, dy2);
            targetCtx.closePath();
            targetCtx.clip();
            const a = ((dx1 - dx0) * (sy2 - sy0) - (dx2 - dx0) * (sy1 - sy0)) / denom;
            const b = ((dy1 - dy0) * (sy2 - sy0) - (dy2 - dy0) * (sy1 - sy0)) / denom;
            const c = ((dx2 - dx0) * (sx1 - sx0) - (dx1 - dx0) * (sx2 - sx0)) / denom;
            const d = ((dy2 - dy0) * (sx1 - sx0) - (dy1 - dy0) * (sx2 - sx0)) / denom;
            const e = dx0 - a * sx0 - c * sy0;
            const f = dy0 - b * sx0 - d * sy0;
            targetCtx.transform(a, b, c, d, e, f);
            targetCtx.drawImage(qCanvas, 0, 0);
            targetCtx.restore();
          };

          for (let row = 0; row < steps; row++) {
            const v0 = (row / steps) * srcH;
            const v1 = ((row + 1) / steps) * srcH;
            for (let col = 0; col < steps; col++) {
              const u0 = (col / steps) * srcW;
              const u1 = ((col + 1) / steps) * srcW;
              const p00 = applyHomography(H, u0, v0);
              const p10 = applyHomography(H, u1, v0);
              const p11 = applyHomography(H, u1, v1);
              const p01 = applyHomography(H, u0, v1);
              drawTexturedTri(u0, v0, u1, v0, u1, v1, p00.x, p00.y, p10.x, p10.y, p11.x, p11.y);
              drawTexturedTri(u0, v0, u1, v1, u0, v1, p00.x, p00.y, p11.x, p11.y, p01.x, p01.y);
            }
          }
          return;
        }
      }
    }

    targetCtx.save();
    targetCtx.translate(lx + lw / 2, ly + lh / 2);
    if (lrot) targetCtx.rotate((lrot * Math.PI) / 180);
    targetCtx.translate(-lw / 2, -lh / 2);
    drawLayerRawTo(targetCtx);
    targetCtx.restore();

    if (ov?.cutoutOverlay && tileCtx) {
      const cutSurf = surfaceStore.get(ov.cutoutOverlay.surfaceId);
      if (cutSurf) {
        const co = ov.cutoutOverlay;
        targetCtx.save();
        targetCtx.translate(co.x + co.width / 2, co.y + co.height / 2);
        if (co.rotation) targetCtx.rotate((co.rotation * Math.PI) / 180);
        targetCtx.translate(-co.width / 2, -co.height / 2);
        for (const key of cutSurf.tiles.keys()) {
          const tc = cutSurf.getTileCoordsByKey(key);
          const padded = buildPaddedTileUploadBuffer(cutSurf, key, tilePadScratch, false);
          if (tileCanvas.width !== padded.uploadW || tileCanvas.height !== padded.uploadH) {
            tileCanvas.width = padded.uploadW;
            tileCanvas.height = padded.uploadH;
          }
          tileCtx.putImageData(
            new ImageData(new Uint8ClampedArray(padded.view), padded.uploadW, padded.uploadH),
            0,
            0
          );
          targetCtx.drawImage(
            tileCanvas,
            1,
            1,
            tc.width,
            tc.height,
            (tc.x * co.width) / cutSurf.width,
            (tc.y * co.height) / cutSurf.height,
            (tc.width * co.width) / cutSurf.width,
            (tc.height * co.height) / cutSurf.height
          );
        }
        targetCtx.restore();
      }
    }
  };

  /**
   * Renders any node (leaf or group) into a viewport-pixel offscreen canvas (`canvasW x canvasH`)
   * with its mask applied at full 100% opacity.
   */
  const renderNodeSilhouetteViewportCanvas = (node: Layer): HTMLCanvasElement | null => {
    const { c, ctx: cCtx } = makeOffscreen(canvasW, canvasH, docSpace);
    if (!cCtx) return null;

    if (node.type === 'group') {
      const children = childrenByParent.get(node.id) ?? [];
      if (children.length === 0) return null;
      cCtx.save();
      applyDocViewportTransform(cCtx);
      renderSiblingScope(children, cCtx);
      cCtx.restore();
    } else {
      cCtx.save();
      applyDocViewportTransform(cCtx);
      renderLeafToDocCtx(node, cCtx);
      cCtx.restore();
    }

    applyLayerMaskToViewportCanvas(c, node);
    return c;
  };

  const compositeViewportCanvasToDocTarget = (
    srcCanvas: HTMLCanvasElement,
    targetDocCtx: CanvasRenderingContext2D,
    opacity: number,
    blendMode: string | undefined
  ) => {
    targetDocCtx.save();
    targetDocCtx.setTransform(1, 0, 0, 1, 0, 0);
    if (blendMode === 'dissolve') dissolveSilhouette(srcCanvas, opacity, 0);
    targetDocCtx.globalAlpha = blendMode === 'dissolve' ? 1 : opacity;
    targetDocCtx.globalCompositeOperation = mapBlendMode(blendMode);
    targetDocCtx.drawImage(srcCanvas, 0, 0);
    targetDocCtx.restore();
  };

  const renderSiblingScope = (nodes: Layer[], targetDocCtx: CanvasRenderingContext2D): void => {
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

      const clippedDeps: Layer[] = [];
      for (let k = i + 1; k <= runEnd; k++) {
        const dep = nodes[k];
        if (dep.visible && dep.opacity > 0 && !(compareOriginal && dep.type === 'adjustment')) {
          clippedDeps.push(dep);
        }
      }

      const ov = transformOverrides?.get(base.id);
      const effStyles = ov?.layerStyles ?? base.layerStyles;
      const useStyles = !compareOriginal && hasActiveLayerStyles(effStyles);
      const effMask = ov?.mask ?? base.mask;
      const hasMask = Boolean(effMask && effMask.enabled);

      // Clipping stack (with optional Layer Styles on base)
      if (clippedDeps.length > 0 && base.type !== 'adjustment') {
        const baseSil = renderNodeSilhouetteViewportCanvas(base);
        if (baseSil) {
          const { c: stackCanvas, ctx: stackCtx } = makeOffscreen(canvasW, canvasH, docSpace, true);
          if (stackCtx) {
            stackCtx.drawImage(baseSil, 0, 0);
            const flatImg = stackCtx.getImageData(0, 0, canvasW, canvasH);
            flattenAlphaToOpaqueInRgba(flatImg.data);
            stackCtx.putImageData(flatImg, 0, 0);

            for (const dep of clippedDeps) {
              if (
                dep.type === 'adjustment' &&
                dep.adjustmentData &&
                dep.adjustmentData.type !== 'color-fill' &&
                dep.adjustmentData.type !== 'gradient-fill'
              ) {
                const srcImg = stackCtx.getImageData(0, 0, canvasW, canvasH);
                const adjImg = new ImageData(new Uint8ClampedArray(srcImg.data), canvasW, canvasH);
                applyAdjustmentLayer(adjImg, dep.adjustmentData);
                const maskAlpha = computeViewportLayerMaskAlpha(dep);
                if (maskAlpha) {
                  blendAdjustedPixelsWithMask(srcImg.data, adjImg.data, maskAlpha, adjImg.data);
                }
                const { c: adjCanvas, ctx: adjCtx } = makeOffscreen(canvasW, canvasH, docSpace);
                if (adjCtx) {
                  adjCtx.putImageData(adjImg, 0, 0);
                  compositeViewportCanvasToDocTarget(adjCanvas, stackCtx, dep.opacity, dep.blendMode);
                }
                continue;
              }
              const depOv = transformOverrides?.get(dep.id);
              const depStyles = depOv?.layerStyles ?? dep.layerStyles;
              const depUseStyles = !compareOriginal && hasActiveLayerStyles(depStyles);
              const depSil = renderNodeSilhouetteViewportCanvas(dep);
              if (!depSil) continue;
              const styledDep = depUseStyles
                ? renderLayerWithStylesCanvas2D(depSil, depStyles, pxScale, undefined, -pan.y / zoom, -pan.x / zoom)
                : depSil;
              compositeViewportCanvasToDocTarget(styledDep, stackCtx, dep.opacity, dep.blendMode);
            }

            stackCtx.save();
            stackCtx.setTransform(1, 0, 0, 1, 0, 0);
            stackCtx.globalCompositeOperation = 'destination-in';
            stackCtx.drawImage(baseSil, 0, 0);
            stackCtx.restore();

            const finalRun = useStyles
              ? renderLayerWithStylesCanvas2D(baseSil, effStyles, pxScale, stackCanvas, -pan.y / zoom, -pan.x / zoom)
              : stackCanvas;
            compositeViewportCanvasToDocTarget(finalRun, targetDocCtx, base.opacity, base.blendMode);
          }
        }
        i = runEnd + 1;
        continue;
      }

      if (compareOriginal && base.type === 'adjustment') {
        i = runEnd + 1;
        continue;
      }

      if (
        base.type === 'adjustment' &&
        base.adjustmentData &&
        base.adjustmentData.type !== 'color-fill' &&
        base.adjustmentData.type !== 'gradient-fill'
      ) {
        const srcImg = targetDocCtx.getImageData(0, 0, canvasW, canvasH);
        const adjImg = new ImageData(new Uint8ClampedArray(srcImg.data), canvasW, canvasH);
        applyAdjustmentLayer(adjImg, base.adjustmentData);
        const maskAlpha = computeViewportLayerMaskAlpha(base);
        const effOpacity = Math.max(0, Math.min(1, base.opacity));
        if (base.blendMode === 'normal') {
          if (maskAlpha && effOpacity < 1) {
            const combinedMask = new Uint8ClampedArray(canvasW * canvasH);
            for (let p = 0; p < combinedMask.length; p++) {
              combinedMask[p] = Math.round(maskAlpha[p] * effOpacity);
            }
            blendAdjustedPixelsWithMask(srcImg.data, adjImg.data, combinedMask, adjImg.data);
          } else if (maskAlpha) {
            blendAdjustedPixelsWithMask(srcImg.data, adjImg.data, maskAlpha, adjImg.data);
          } else if (effOpacity < 1) {
            const opacityMask = new Uint8ClampedArray(canvasW * canvasH).fill(
              Math.round(255 * effOpacity)
            );
            blendAdjustedPixelsWithMask(srcImg.data, adjImg.data, opacityMask, adjImg.data);
          }
          targetDocCtx.putImageData(adjImg, 0, 0);
        } else {
          if (maskAlpha) {
            blendAdjustedPixelsWithMask(srcImg.data, adjImg.data, maskAlpha, adjImg.data);
          }
          const { c: adjCanvas, ctx: adjCtx } = makeOffscreen(canvasW, canvasH, docSpace);
          if (adjCtx) {
            adjCtx.putImageData(adjImg, 0, 0);
            compositeViewportCanvasToDocTarget(adjCanvas, targetDocCtx, effOpacity, base.blendMode);
          }
        }
        i = runEnd + 1;
        continue;
      }

      if (passesBackdrop(base)) {
        const pixels = () => targetDocCtx.getImageData(0, 0, canvasW, canvasH, canvasPixelOptions(targetDocCtx));
        const before = base.opacity < 1 || hasMask ? pixels() : null;
        renderSiblingScope(childrenByParent.get(base.id) ?? [], targetDocCtx);
        if (before) {
          mixGroup(before.data, pixels().data, base.opacity, computeViewportLayerMaskAlpha(base));
          targetDocCtx.putImageData(before, 0, 0);
        }
        i = runEnd + 1;
        continue;
      }

      // Single node (group, masked, or styled leaf)
      if (base.type === 'group' || hasMask || useStyles || base.blendMode === 'dissolve') {
        const sil = renderNodeSilhouetteViewportCanvas(base);
        if (sil) {
          const finalCanvas = useStyles ? renderLayerWithStylesCanvas2D(sil, effStyles, pxScale, undefined, -pan.y / zoom, -pan.x / zoom) : sil;
          compositeViewportCanvasToDocTarget(finalCanvas, targetDocCtx, base.opacity, base.blendMode);
        }
      } else {
        targetDocCtx.save();
        targetDocCtx.globalAlpha = base.opacity;
        targetDocCtx.globalCompositeOperation = mapBlendMode(base.blendMode);
        renderLeafToDocCtx(base, targetDocCtx);
        targetDocCtx.restore();
      }

      i = runEnd + 1;
    }
  };

  renderSiblingScope(childrenByParent.get(null) ?? [], ctx);
  ctx.restore();
}
