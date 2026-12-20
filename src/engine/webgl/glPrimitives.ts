import { Layer } from '../../types/editor';
import { docToScreen } from '../../utils/viewportTransform';
import { SurfaceStore } from '../SurfaceStore';
import { ScissorBox, VisDocRect } from '../compositorCache';
import { getUniformLoc } from './shaders';
import { CompositorRenderState, FboTarget, PreparedMaskShaderInfo } from './types';

import type { FboPrecision } from './precisionPipeline';

export function createTex2D(
  gl: WebGL2RenderingContext,
  w: number,
  h: number,
  data: ArrayBufferView | null,
  filter: number,
  premultiply = false,
  channels: 1 | 4 = 4,
  precision: FboPrecision = '8u'
): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply ? 1 : 0);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  if (channels === 1) {
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, w, h, 0, gl.RED, gl.UNSIGNED_BYTE, data);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  } else if (precision === '16f' && data === null) {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  } else {
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  }
  if (premultiply) {
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
  }
  return tex;
}

export function createTex3D(
  gl: WebGL2RenderingContext,
  size: number,
  data: Uint8Array
): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_3D, tex);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, size, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.bindTexture(gl.TEXTURE_3D, null);
  return tex;
}

export function ensureFboTarget(
  gl: WebGL2RenderingContext,
  existing: FboTarget | null,
  w: number,
  h: number,
  channels: 1 | 4 = 4,
  filter?: number,
  precision: FboPrecision = '8u'
): FboTarget {
  const effFilter = filter ?? gl.LINEAR;
  const effPrecision: FboPrecision = channels === 4 ? precision : '8u';
  if (
    existing &&
    existing.w === w &&
    existing.h === h &&
    (existing.channels ?? 4) === channels &&
    (existing.precision ?? '8u') === effPrecision
  ) {
    return existing;
  }
  if (existing) {
    gl.deleteFramebuffer(existing.fbo);
    gl.deleteTexture(existing.tex);
  }
  let tex = createTex2D(gl, w, h, null, effFilter, false, channels, effPrecision);
  const fbo = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  let actualPrecision: FboPrecision = effPrecision;
  if (
    effPrecision === '16f' &&
    gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE
  ) {
    // Graceful fallback to RGBA8 if driver reports incomplete RGBA16F framebuffer
    gl.deleteTexture(tex);
    tex = createTex2D(gl, w, h, null, effFilter, false, channels, '8u');
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    actualPrecision = '8u';
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fbo, tex, w, h, channels, precision: actualPrecision };
}

export function deleteFboTarget(
  gl: WebGL2RenderingContext | null,
  target: FboTarget | null
): void {
  if (!gl || !target) return;
  gl.deleteFramebuffer(target.fbo);
  gl.deleteTexture(target.tex);
}

export function drawQuadHelper(
  gl: WebGL2RenderingContext,
  quadVao: WebGLVertexArrayObject | null,
  prog: WebGLProgram,
  rect: [number, number, number, number],
  targetSize: [number, number],
  rotRad = 0,
  center?: [number, number],
  docRect: [number, number, number, number] = [0, 0, 1, 1],
  flipX = 1,
  flipY = 1
): void {
  gl.useProgram(prog);
  gl.uniform4f(getUniformLoc(gl, prog, 'uRect'), rect[0], rect[1], rect[2], rect[3]);
  gl.uniform2f(getUniformLoc(gl, prog, 'uTargetSize'), targetSize[0], targetSize[1]);
  gl.uniform1f(getUniformLoc(gl, prog, 'uRotationRad'), rotRad);
  const flipLoc = getUniformLoc(gl, prog, 'uFlipX');
  if (flipLoc !== null) gl.uniform1f(flipLoc, flipX);
  const flipYLoc = getUniformLoc(gl, prog, 'uFlipPosY');
  if (flipYLoc !== null) gl.uniform1f(flipYLoc, flipY);
  const cx = center ? center[0] : rect[0] + rect[2] * 0.5;
  const cy = center ? center[1] : rect[1] + rect[3] * 0.5;
  gl.uniform2f(getUniformLoc(gl, prog, 'uCenter'), cx, cy);
  gl.uniform4f(
    getUniformLoc(gl, prog, 'uDocRect'),
    docRect[0],
    docRect[1],
    docRect[2],
    docRect[3]
  );
  gl.bindVertexArray(quadVao);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
}

export function sampleDocPixelFromCompositor(
  gl: WebGL2RenderingContext | null,
  contextLost: boolean,
  canvas: HTMLCanvasElement,
  lastState: CompositorRenderState | null,
  readTarget: FboTarget | null,
  lastVisDoc: { x: number; y: number; w: number; h: number } | null,
  docX: number,
  docY: number
): [number, number, number, number] | null {
  if (!lastState) return null;
  const { document: doc, pan, zoom, viewRotation = 0, viewFlipH = false, viewFlipV = false } = lastState;
  if (docX < 0 || docX >= doc.width || docY < 0 || docY >= doc.height) return null;

  if (gl && !contextLost && readTarget && lastVisDoc) {
    if (lastVisDoc.w > 0 && lastVisDoc.h > 0) {
      const fx = Math.max(
        0,
        Math.min(readTarget.w - 1, Math.floor(((docX - lastVisDoc.x) / lastVisDoc.w) * readTarget.w))
      );
      const fy = Math.max(
        0,
        Math.min(
          readTarget.h - 1,
          Math.floor((1 - (docY - lastVisDoc.y) / lastVisDoc.h) * readTarget.h)
        )
      );
      if (fx >= 0 && fx < readTarget.w && fy >= 0 && fy < readTarget.h) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, readTarget.fbo);
        let r = 0;
        let g = 0;
        let b = 0;
        let a = 0;
        if (readTarget.precision === '16f') {
          const fpx = new Float32Array(4);
          gl.readPixels(fx, fy, 1, 1, gl.RGBA, gl.FLOAT, fpx);
          r = Math.max(0, Math.min(255, Math.round(fpx[0] * 255)));
          g = Math.max(0, Math.min(255, Math.round(fpx[1] * 255)));
          b = Math.max(0, Math.min(255, Math.round(fpx[2] * 255)));
          a = Math.max(0, Math.min(255, Math.round(fpx[3] * 255)));
        } else {
          const px = new Uint8Array(4);
          gl.readPixels(fx, fy, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          r = px[0];
          g = px[1];
          b = px[2];
          a = px[3];
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        if (a === 0) return [0, 0, 0, 0];
        if (a < 255) {
          return [
            Math.min(255, Math.round((r * 255) / a)),
            Math.min(255, Math.round((g * 255) / a)),
            Math.min(255, Math.round((b * 255) / a)),
            a,
          ];
        }
        return [r, g, b, a];
      }
    }
  }

  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const dpr = lastState.dpr || 1;
  const sc = docToScreen({ x: docX, y: docY }, doc.width, doc.height, pan, zoom, viewRotation, viewFlipH, viewFlipV);
  const sx = Math.round(sc.x * dpr);
  const sy = Math.round(sc.y * dpr);
  if (sx < 0 || sy < 0 || sx >= canvas.width || sy >= canvas.height) return null;
  const p = ctx.getImageData(sx, sy, 1, 1).data;
  return [p[0], p[1], p[2], p[3]];
}

export function sampleLayerOriginalPixelFromSurface(
  lastState: CompositorRenderState | null,
  layerId: string,
  docX: number,
  docY: number,
  fallbackSampleDocPixel: (x: number, y: number) => [number, number, number, number] | null
): [number, number, number, number] | null {
  if (!lastState) return null;
  const { layers, document: doc, surfaceStore, transformOverrides } = lastState;
  const layer = layers.find(l => l.id === layerId);
  if (!layer) return null;
  const ov = transformOverrides?.get(layerId);
  const lx = ov?.x ?? layer.x ?? 0;
  const ly = ov?.y ?? layer.y ?? 0;
  const lw = ov?.width ?? layer.width ?? doc.width;
  const lh = ov?.height ?? layer.height ?? doc.height;
  const lRot = ov?.rotation ?? layer.rotation ?? 0;
  if (lw <= 0 || lh <= 0) return null;

  let localX = docX - lx;
  let localY = docY - ly;
  if (Math.abs(lRot) > 0.0001) {
    const cx = lw * 0.5;
    const cy = lh * 0.5;
    const dx = localX - cx;
    const dy = localY - cy;
    const rad = (-lRot * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    localX = cx + dx * c - dy * s;
    localY = cy + dx * s + dy * c;
  }

  if (localX < 0 || localY < 0 || localX >= lw || localY >= lh) {
    return null;
  }

  const effSurfaceId = ov?.surfaceId ?? layer.surfaceId;
  if (effSurfaceId) {
    const surf = surfaceStore.get(effSurfaceId);
    if (surf) {
      const sx = Math.max(0, Math.min(surf.width - 1, Math.floor((localX / lw) * surf.width)));
      const sy = Math.max(0, Math.min(surf.height - 1, Math.floor((localY / lh) * surf.height)));
      const px = surf.readRect(sx, sy, 1, 1);
      return [px[0], px[1], px[2], px[3]];
    }
  }
  return fallbackSampleDocPixel(docX, docY);
}

export function renderFilterMaskBlendPassHelper(
  gl: WebGL2RenderingContext,
  prog: WebGLProgram,
  baseFbo: FboTarget,
  filteredFbo: FboTarget,
  outFbo: FboTarget,
  visDoc: VisDocRect,
  maskInfo: PreparedMaskShaderInfo | null,
  bindMaskUniforms: (prog: WebGLProgram, maskInfo: PreparedMaskShaderInfo | null) => void,
  drawQuad: (
    prog: WebGLProgram,
    rect: [number, number, number, number],
    targetSize: [number, number]
  ) => void
): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, outFbo.fbo);
  gl.viewport(0, 0, outFbo.w, outFbo.h);
  gl.disable(gl.BLEND);
  gl.disable(gl.SCISSOR_TEST);
  gl.useProgram(prog);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, baseFbo.tex);
  gl.uniform1i(getUniformLoc(gl, prog, 'uDstTex'), 0);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, filteredFbo.tex);
  gl.uniform1i(getUniformLoc(gl, prog, 'uSrcTex'), 1);
  bindMaskUniforms(prog, maskInfo);
  gl.uniform4f(
    getUniformLoc(gl, prog, 'uVisDocRect'),
    visDoc.x,
    visDoc.y,
    visDoc.w,
    visDoc.h
  );
  drawQuad(prog, [0, 0, outFbo.w, outFbo.h], [outFbo.w, outFbo.h]);
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, null);
}

export function blendFboDirectHelper(
  gl: WebGL2RenderingContext,
  prog: WebGLProgram,
  srcFbo: FboTarget,
  dstFbo: FboTarget,
  opacity: number,
  drawQuad: (
    prog: WebGLProgram,
    rect: [number, number, number, number],
    targetSize: [number, number]
  ) => void,
  scissorBox?: ScissorBox | null
): void {
  gl.bindFramebuffer(gl.FRAMEBUFFER, dstFbo.fbo);
  gl.viewport(0, 0, dstFbo.w, dstFbo.h);
  if (scissorBox) {
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(scissorBox.x, scissorBox.y, scissorBox.width, scissorBox.height);
  }
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.useProgram(prog);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, srcFbo.tex);
  gl.uniform1i(getUniformLoc(gl, prog, 'uTex'), 0);
  gl.uniform1f(getUniformLoc(gl, prog, 'uSolidMode'), 0);
  gl.uniform1f(getUniformLoc(gl, prog, 'uAlpha'), opacity);
  gl.uniform1f(getUniformLoc(gl, prog, 'uFlipY'), 1);
  drawQuad(prog, [0, 0, dstFbo.w, dstFbo.h], [dstFbo.w, dstFbo.h]);
  gl.disable(gl.BLEND);
  if (scissorBox) {
    gl.disable(gl.SCISSOR_TEST);
  }
  gl.bindTexture(gl.TEXTURE_2D, null);
}

export function resolveAuxLayerSourceForFilterHelper(
  layers: Layer[],
  store: SurfaceStore | null,
  layerId: string,
  kind: 'layer' | 'mask'
) {
  if (!store) return null;
  const target = layers.find(l => l.id === layerId);
  if (!target) return null;
  if (kind === 'mask') {
    const mSurf = target.mask?.surfaceId ? store.get(target.mask.surfaceId) : undefined;
    if (!mSurf) return null;
    return {
      sig: `mask:${mSurf.id}:${mSurf.version}:${mSurf.tiles.size}`,
      width: mSurf.width,
      height: mSurf.height,
      rgba: mSurf.readFullRgba(),
    };
  }
  const surf = target.surfaceId ? store.get(target.surfaceId) : undefined;
  if (!surf) return null;
  return {
    sig: `layer:${surf.id}:${surf.version}:${surf.tiles.size}`,
    width: surf.width,
    height: surf.height,
    rgba: surf.readFullRgba(),
  };
}
