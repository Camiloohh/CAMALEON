import { DocumentSettings, Layer } from '../../types/editor';
import { get2DContextWithColorSpace, WorkingColorSpace } from '../../utils/imageColorManagement';
import { renderVectorObjectToContext } from '../../utils/vector';
import { type ContentRect, TILE_SIZE, TiledSurface } from '../TiledSurface';
import {
  DocRect,
  fastSerializeRef,
  ScissorBox,
} from '../compositorCache';
import { getUniformLoc } from './shaders';
import { buildPaddedTileUploadBuffer, TILE_SLICE_DIM } from './tileApron';
import {
  FboTarget,
  LiveLayerTransformOverride,
  SurfaceGpuArrayCache,
  TileGpuEntry,
  VectorTexCacheEntry,
} from './types';

export interface SurfaceTextureHost {
  getGl: () => WebGL2RenderingContext | null;
  getMaxTextureSize: () => number;
  getMaxArrayTextureLayers: () => number;
  getTileCopyProg: () => WebGLProgram | null;
  getTileArrayProg: () => WebGLProgram | null;
  getTileArrayVao: () => WebGLVertexArrayObject | null;
  getTileInstanceVbo: () => WebGLBuffer | null;
  getDummy1x1Tex: () => WebGLTexture | null;
  drawQuad: (
    prog: WebGLProgram,
    rect: [number, number, number, number],
    targetSize: [number, number],
    rotRad?: number,
    center?: [number, number]
  ) => void;
  touchVramCache: (key: string, bytes: number) => void;
  deleteVramKey: (key: string) => void;
  invalidateLayerCachesForAsyncAsset: (layerId: string) => void;
}

/**
 * Manages WebGL2 TEXTURE_2D_ARRAY tile caches, vector/SVG layer textures, and instanced tile drawing.
 */
export class WebGL2SurfaceTextureManager {
  private surfaceTileArrays = new Map<string, SurfaceGpuArrayCache>();
  private surfaceTileTextures = new Map<string, Map<number, TileGpuEntry>>();
  private vectorTexCache = new Map<string, VectorTexCacheEntry>();
  private svgImageCache = new Map<string, HTMLImageElement>();
  private tilePremulScratch = new Uint8Array(TILE_SLICE_DIM * TILE_SLICE_DIM * 4);
  private tileInstanceStaging = new Float32Array(256 * 7);

  public getSvgImageCache(): Map<string, HTMLImageElement> {
    return this.svgImageCache;
  }

  public getFixedVramBytes(): number {
    let bytes = 0;
    for (const cache of this.surfaceTileArrays.values()) {
      for (const chunk of cache.chunks) bytes += chunk.bytes;
    }
    for (const map of this.surfaceTileTextures.values()) {
      for (const entry of map.values()) bytes += entry.bytes;
    }
    return bytes;
  }

  public collectStats(): { tileTextures: number; cachedAuxTextures: number; vramBytes: number } {
    let tileTextures = 0;
    let vramBytes = 0;
    for (const cache of this.surfaceTileArrays.values()) {
      tileTextures += cache.tileSlots.size;
      for (const chunk of cache.chunks) {
        vramBytes += chunk.bytes;
      }
    }
    for (const map of this.surfaceTileTextures.values()) {
      for (const entry of map.values()) {
        tileTextures++;
        vramBytes += entry.bytes;
      }
    }
    let cachedAuxTextures = 0;
    for (const v of this.vectorTexCache.values()) {
      cachedAuxTextures++;
      vramBytes += v.bytes;
    }
    return { tileTextures, cachedAuxTextures, vramBytes };
  }

  public clearVectorTexturesForFontLoad(gl: WebGL2RenderingContext | null): boolean {
    if (this.vectorTexCache.size === 0) return false;
    if (gl) {
      for (const v of this.vectorTexCache.values()) gl.deleteTexture(v.tex);
    }
    this.vectorTexCache.clear();
    return true;
  }

  public evictVectorKey(layerId: string, gl: WebGL2RenderingContext | null): boolean {
    const v = this.vectorTexCache.get(layerId);
    if (!v) return false;
    if (gl) gl.deleteTexture(v.tex);
    this.vectorTexCache.delete(layerId);
    return true;
  }

  public pruneUnused(
    activeSurfaceIds: Set<string>,
    activeLayerIds: Set<string>,
    gl: WebGL2RenderingContext | null,
    deleteVramKey: (key: string) => void
  ): void {
    for (const [sid, cache] of this.surfaceTileArrays.entries()) {
      if (!activeSurfaceIds.has(sid)) {
        this.deleteSurfaceArrayCache(gl, cache);
        this.surfaceTileArrays.delete(sid);
      }
    }
    for (const [sid, map] of this.surfaceTileTextures.entries()) {
      if (!activeSurfaceIds.has(sid)) {
        if (gl) {
          for (const entry of map.values()) gl.deleteTexture(entry.tex);
        }
        this.surfaceTileTextures.delete(sid);
      }
    }
    for (const [lid, entry] of this.vectorTexCache.entries()) {
      if (!activeLayerIds.has(lid)) {
        if (gl) gl.deleteTexture(entry.tex);
        this.vectorTexCache.delete(lid);
        deleteVramKey(`vec:${lid}`);
      }
    }
  }

  public createTileArrayTex(
    gl: WebGL2RenderingContext,
    capacity: number,
    channels: 1 | 4 = 4
  ): WebGLTexture {
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    if (channels === 1) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage3D(
        gl.TEXTURE_2D_ARRAY,
        0,
        gl.R8,
        TILE_SLICE_DIM,
        TILE_SLICE_DIM,
        capacity,
        0,
        gl.RED,
        gl.UNSIGNED_BYTE,
        null
      );
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    } else {
      gl.texImage3D(
        gl.TEXTURE_2D_ARRAY,
        0,
        gl.RGBA8,
        TILE_SLICE_DIM,
        TILE_SLICE_DIM,
        capacity,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        null
      );
    }
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    return tex;
  }

  private deleteSurfaceArrayCache(
    gl: WebGL2RenderingContext | null,
    cache: SurfaceGpuArrayCache
  ): void {
    if (!gl) return;
    for (const chunk of cache.chunks) {
      gl.deleteTexture(chunk.tex);
    }
  }

  public syncSurfaceGpuArrayTiles(
    surface: TiledSurface,
    gl: WebGL2RenderingContext,
    maxArrayTextureLayers: number
  ): SurfaceGpuArrayCache {
    const ch: 1 | 4 = surface.channels;
    let cache = this.surfaceTileArrays.get(surface.id);
    if (cache && cache.channels !== ch) {
      this.deleteSurfaceArrayCache(gl, cache);
      cache = undefined;
      this.surfaceTileArrays.delete(surface.id);
    }
    if (!cache) {
      cache = { channels: ch, chunks: [], tileSlots: new Map(), freeSlots: [] };
      this.surfaceTileArrays.set(surface.id, cache);
    }

    const dirtyKeys = new Set<number>(surface.dirtyGpuTiles);
    for (const [key, slot] of cache.tileSlots.entries()) {
      if (!surface.tiles.has(key)) {
        cache.freeSlots.push({ chunkIdx: slot.chunkIdx, sliceIdx: slot.sliceIdx });
        cache.tileSlots.delete(key);
        dirtyKeys.add(key);
      }
    }

    let missingCount = 0;
    for (const key of surface.tiles.keys()) {
      if (!cache.tileSlots.has(key)) {
        missingCount++;
        dirtyKeys.add(key);
      }
    }

    if (
      missingCount > cache.freeSlots.length &&
      cache.chunks.length === 1 &&
      cache.chunks[0].capacity < maxArrayTextureLayers
    ) {
      const oldCap = cache.chunks[0].capacity;
      const neededTotal = surface.tiles.size;
      // Grow past the sparse tier in one step to avoid repeated uploads mid-stroke.
      let nextCap = Math.min(maxArrayTextureLayers, Math.max(8, oldCap));
      while (nextCap < neededTotal && nextCap < maxArrayTextureLayers) {
        nextCap = Math.min(maxArrayTextureLayers, nextCap * 2);
      }
      if (nextCap > oldCap) {
        gl.deleteTexture(cache.chunks[0].tex);
        const tex = this.createTileArrayTex(gl, nextCap, ch);
        cache.chunks[0] = {
          tex,
          capacity: nextCap,
          bytes: TILE_SLICE_DIM * TILE_SLICE_DIM * ch * nextCap,
        };
        cache.tileSlots.clear();
        cache.freeSlots = [];
        for (let s = nextCap - 1; s >= 0; s--) {
          cache.freeSlots.push({ chunkIdx: 0, sliceIdx: s });
        }
      }
    }

    while (cache.freeSlots.length < surface.tiles.size - cache.tileSlots.size) {
      const remainingNeed = surface.tiles.size - cache.tileSlots.size - cache.freeSlots.length;
      let cap = Math.min(maxArrayTextureLayers, remainingNeed <= 2 ? 2 : 8);
      while (cap < remainingNeed && cap < maxArrayTextureLayers) {
        cap = Math.min(maxArrayTextureLayers, cap * 2);
      }
      const chunkIdx = cache.chunks.length;
      const tex = this.createTileArrayTex(gl, cap, ch);
      cache.chunks.push({
        tex,
        capacity: cap,
        bytes: TILE_SLICE_DIM * TILE_SLICE_DIM * ch * cap,
      });
      for (let s = cap - 1; s >= 0; s--) {
        cache.freeSlots.push({ chunkIdx, sliceIdx: s });
      }
    }

    for (const key of surface.tiles.keys()) {
      const tc = surface.getTileCoordsByKey(key);
      if (tc.width > TILE_SIZE || tc.height > TILE_SIZE) continue;
      const cpuVer = surface.tileVersions.get(key) || 1;
      const existing = cache.tileSlots.get(key);
      if (
        surface.gpuNeedsFullReset ||
        !existing ||
        existing.version !== cpuVer ||
        existing.w !== tc.width ||
        existing.h !== tc.height
      ) {
        dirtyKeys.add(key);
      }
    }

    const uploads = planTileUploads(surface, cache, dirtyKeys);

    let pixelStoreConfigured = false;
    let boundChunkIdx = -1;

    for (const [key, region] of uploads) {
      if (!surface.tiles.has(key)) continue;
      const tc = surface.getTileCoordsByKey(key);
      if (tc.width > TILE_SIZE || tc.height > TILE_SIZE) continue;
      const cpuVer = surface.tileVersions.get(key) || 1;
      const existing = cache.tileSlots.get(key);

      if (!pixelStoreConfigured) {
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
        gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
        if (ch === 1) {
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        } else {
          gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
        }
        pixelStoreConfigured = true;
      }

      let slot = existing;
      if (!slot) {
        const allocated = cache.freeSlots.pop()!;
        slot = {
          chunkIdx: allocated.chunkIdx,
          sliceIdx: allocated.sliceIdx,
          w: tc.width,
          h: tc.height,
          version: cpuVer,
        };
        cache.tileSlots.set(key, slot);
      } else {
        slot.w = tc.width;
        slot.h = tc.height;
        slot.version = cpuVer;
      }

      if (boundChunkIdx !== slot.chunkIdx) {
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, cache.chunks[slot.chunkIdx].tex);
        boundChunkIdx = slot.chunkIdx;
      }

      const padded = buildPaddedTileUploadBuffer(surface, key, this.tilePremulScratch, ch === 4, region);
      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY,
        0,
        region?.x ?? 0,
        region?.y ?? 0,
        slot.sliceIdx,
        padded.uploadW,
        padded.uploadH,
        1,
        ch === 1 ? gl.RED : gl.RGBA,
        gl.UNSIGNED_BYTE,
        padded.view
      );
    }

    if (pixelStoreConfigured && ch === 1) {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    }

    if (boundChunkIdx !== -1) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    }

    surface.gpuNeedsFullReset = false;
    surface.clearGpuChanges();
    return cache;
  }

  public renderTiledSurfaceIntoFbo(
    surface: TiledSurface,
    target: FboTarget,
    visDoc: { x: number; y: number; w: number; h: number },
    layerRect: { x: number; y: number; w: number; h: number; rotDeg: number },
    clearTarget: boolean,
    scissorBox: ScissorBox | null | undefined,
    dirtyDocRect: DocRect | null | undefined,
    host: SurfaceTextureHost
  ): void {
    const gl = host.getGl()!;
    const arrayCache = this.syncSurfaceGpuArrayTiles(surface, gl, host.getMaxArrayTextureLayers());
    const scaleX = target.w / visDoc.w;
    const scaleY = target.h / visDoc.h;

    const lScaleX = layerRect.w / Math.max(1, surface.width);
    const lScaleY = layerRect.h / Math.max(1, surface.height);
    const lCenterX = (layerRect.x + layerRect.w * 0.5 - visDoc.x) * scaleX;
    const lCenterY = (layerRect.y + layerRect.h * 0.5 - visDoc.y) * scaleY;
    const rotRad = (layerRect.rotDeg * Math.PI) / 180;

    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.w, target.h);
    if (scissorBox) {
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(scissorBox.x, scissorBox.y, scissorBox.width, scissorBox.height);
    }
    if (clearTarget) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.disable(gl.BLEND);
    } else {
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }

    const [dfR, dfG, dfB, dfA] = surface.defaultFill;
    const tileCopyProg = host.getTileCopyProg();
    if (dfA > 0 && tileCopyProg) {
      gl.useProgram(tileCopyProg);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, host.getDummy1x1Tex());
      gl.uniform1i(getUniformLoc(gl, tileCopyProg, 'uTex'), 0);
      gl.uniform1f(getUniformLoc(gl, tileCopyProg, 'uSolidMode'), 1);
      gl.uniform1f(getUniformLoc(gl, tileCopyProg, 'uAlpha'), 1);
      gl.uniform1f(getUniformLoc(gl, tileCopyProg, 'uFlipY'), 0);
      gl.uniform4f(
        getUniformLoc(gl, tileCopyProg, 'uSolidColor'),
        dfR / 255,
        dfG / 255,
        dfB / 255,
        dfA / 255
      );
      const rx = (layerRect.x - visDoc.x) * scaleX;
      const ry = (layerRect.y - visDoc.y) * scaleY;
      host.drawQuad(
        tileCopyProg,
        [rx, ry, layerRect.w * scaleX, layerRect.h * scaleY],
        [target.w, target.h],
        rotRad,
        [lCenterX, lCenterY]
      );
    }

    const totalSlots = arrayCache.tileSlots.size;
    const tileArrayProg = host.getTileArrayProg();
    const tileArrayVao = host.getTileArrayVao();
    const tileInstanceVbo = host.getTileInstanceVbo();
    if (totalSlots > 0 && tileArrayProg && tileArrayVao && tileInstanceVbo) {
      const neededFloats = totalSlots * 7;
      if (this.tileInstanceStaging.length < neededFloats) {
        this.tileInstanceStaging = new Float32Array(
          Math.max(neededFloats, this.tileInstanceStaging.length * 2)
        );
      }

      const chunkCount = arrayCache.chunks.length;
      if (chunkCount === 1) {
        let count = 0;
        const buf = this.tileInstanceStaging;
        for (const [key, slot] of arrayCache.tileSlots.entries()) {
          const tc = surface.getTileCoordsByKey(key);
          const tileDocX = layerRect.x + tc.x * lScaleX;
          const tileDocY = layerRect.y + tc.y * lScaleY;
          const tileDocW = tc.width * lScaleX;
          const tileDocH = tc.height * lScaleY;

          if (Math.abs(rotRad) < 0.0001) {
            if (
              tileDocX + tileDocW < visDoc.x ||
              tileDocX > visDoc.x + visDoc.w ||
              tileDocY + tileDocH < visDoc.y ||
              tileDocY > visDoc.y + visDoc.h
            ) {
              continue;
            }
            if (dirtyDocRect) {
              if (
                tileDocX + tileDocW < dirtyDocRect.x - 4 ||
                tileDocX > dirtyDocRect.x + dirtyDocRect.width + 4 ||
                tileDocY + tileDocH < dirtyDocRect.y - 4 ||
                tileDocY > dirtyDocRect.y + dirtyDocRect.height + 4
              ) {
                continue;
              }
            }
          }

          const x0 = (tileDocX - visDoc.x) * scaleX;
          const y0 = (tileDocY - visDoc.y) * scaleY;
          const x1 = (tileDocX + tileDocW - visDoc.x) * scaleX;
          const y1 = (tileDocY + tileDocH - visDoc.y) * scaleY;
          const off = count * 7;
          buf[off] = x0;
          buf[off + 1] = y0;
          buf[off + 2] = x1 - x0;
          buf[off + 3] = y1 - y0;
          buf[off + 4] = slot.w;
          buf[off + 5] = slot.h;
          buf[off + 6] = slot.sliceIdx;
          count++;
        }

        if (count > 0) {
          gl.useProgram(tileArrayProg);
          gl.uniform2f(getUniformLoc(gl, tileArrayProg, 'uTargetSize'), target.w, target.h);
          gl.uniform2f(getUniformLoc(gl, tileArrayProg, 'uCenter'), lCenterX, lCenterY);
          gl.uniform1f(getUniformLoc(gl, tileArrayProg, 'uRotationRad'), rotRad);
          gl.uniform1f(
            getUniformLoc(gl, tileArrayProg, 'uSingleChannel'),
            arrayCache.channels === 1 ? 1 : 0
          );
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, arrayCache.chunks[0].tex);
          gl.uniform1i(getUniformLoc(gl, tileArrayProg, 'uTexArray'), 0);
          gl.bindVertexArray(tileArrayVao);
          gl.bindBuffer(gl.ARRAY_BUFFER, tileInstanceVbo);
          gl.bufferData(gl.ARRAY_BUFFER, buf.subarray(0, count * 7), gl.STREAM_DRAW);
          gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
          gl.bindVertexArray(null);
          gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
        }
      } else if (chunkCount > 1) {
        gl.useProgram(tileArrayProg);
        gl.uniform2f(getUniformLoc(gl, tileArrayProg, 'uTargetSize'), target.w, target.h);
        gl.uniform2f(getUniformLoc(gl, tileArrayProg, 'uCenter'), lCenterX, lCenterY);
        gl.uniform1f(getUniformLoc(gl, tileArrayProg, 'uRotationRad'), rotRad);
        gl.uniform1f(
          getUniformLoc(gl, tileArrayProg, 'uSingleChannel'),
          arrayCache.channels === 1 ? 1 : 0
        );
        gl.uniform1i(getUniformLoc(gl, tileArrayProg, 'uTexArray'), 0);
        gl.bindVertexArray(tileArrayVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, tileInstanceVbo);

        for (let ci = 0; ci < chunkCount; ci++) {
          let count = 0;
          const buf = this.tileInstanceStaging;
          for (const [key, slot] of arrayCache.tileSlots.entries()) {
            if (slot.chunkIdx !== ci) continue;
            const tc = surface.getTileCoordsByKey(key);
            const tileDocX = layerRect.x + tc.x * lScaleX;
            const tileDocY = layerRect.y + tc.y * lScaleY;
            const tileDocW = tc.width * lScaleX;
            const tileDocH = tc.height * lScaleY;

            if (Math.abs(rotRad) < 0.0001) {
              if (
                tileDocX + tileDocW < visDoc.x ||
                tileDocX > visDoc.x + visDoc.w ||
                tileDocY + tileDocH < visDoc.y ||
                tileDocY > visDoc.y + visDoc.h
              ) {
                continue;
              }
              if (dirtyDocRect) {
                if (
                  tileDocX + tileDocW < dirtyDocRect.x - 4 ||
                  tileDocX > dirtyDocRect.x + dirtyDocRect.width + 4 ||
                  tileDocY + tileDocH < dirtyDocRect.y - 4 ||
                  tileDocY > dirtyDocRect.y + dirtyDocRect.height + 4
                ) {
                  continue;
                }
              }
            }

            const x0 = (tileDocX - visDoc.x) * scaleX;
            const y0 = (tileDocY - visDoc.y) * scaleY;
            const x1 = (tileDocX + tileDocW - visDoc.x) * scaleX;
            const y1 = (tileDocY + tileDocH - visDoc.y) * scaleY;
            const off = count * 7;
            buf[off] = x0;
            buf[off + 1] = y0;
            buf[off + 2] = x1 - x0;
            buf[off + 3] = y1 - y0;
            buf[off + 4] = slot.w;
            buf[off + 5] = slot.h;
            buf[off + 6] = slot.sliceIdx;
            count++;
          }
          if (count > 0) {
            gl.activeTexture(gl.TEXTURE0);
            gl.bindTexture(gl.TEXTURE_2D_ARRAY, arrayCache.chunks[ci].tex);
            gl.bufferData(gl.ARRAY_BUFFER, buf.subarray(0, count * 7), gl.STREAM_DRAW);
            gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, count);
          }
        }
        gl.bindVertexArray(null);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
      }
    }

    if (scissorBox) {
      gl.disable(gl.SCISSOR_TEST);
    }
  }

  public getOrUpdateVectorTexture(
    layer: Layer,
    doc: DocumentSettings,
    ov: LiveLayerTransformOverride | undefined,
    maxTexDim: number,
    host: SurfaceTextureHost
  ): VectorTexCacheEntry | null {
    const gl = host.getGl()!;
    const objs =
      ov?.objects ??
      (layer.objects && layer.objects.length > 0
        ? layer.objects
        : layer.type === 'smart_object'
        ? layer.smartObjectData?.originalObjects
        : undefined);
    const effSvgUrl =
      layer.svgDataUrl ||
      (layer.type === 'smart_object' ? layer.smartObjectData?.originalSvgDataUrl : undefined);
    const hasObjs = Boolean(objs && objs.length > 0);
    const hasSvg = Boolean(effSvgUrl && !hasObjs);
    if (!hasObjs && !hasSvg) return null;

    const lW = Math.max(1, Math.round(ov?.width ?? layer.width ?? doc.width));
    const lH = Math.max(1, Math.round(ov?.height ?? layer.height ?? doc.height));
    const docSpace: WorkingColorSpace = doc.colorSpace === 'display-p3' ? 'display-p3' : 'srgb';
    const effMaxTexDim = Math.max(64, Math.min(host.getMaxTextureSize(), Math.round(maxTexDim)));
    const dimSuffix = effMaxTexDim !== 2048 ? `::dim${effMaxTexDim}` : '';
    const sig = hasObjs
      ? `${docSpace}::${lW}x${lH}${dimSuffix}::${fastSerializeRef(objs)}`
      : `${docSpace}::${lW}x${lH}${dimSuffix}::${effSvgUrl}`;

    const existing = this.vectorTexCache.get(layer.id);
    if (existing && existing.sig === sig) {
      host.touchVramCache(`vec:${layer.id}`, existing.bytes);
      return existing;
    }

    const scale = Math.min(1, effMaxTexDim / Math.max(lW, lH));
    const texW = Math.max(1, Math.round(lW * scale));
    const texH = Math.max(1, Math.round(lH * scale));

    const off = window.document.createElement('canvas');
    off.width = texW;
    off.height = texH;
    const ctx = get2DContextWithColorSpace(off, docSpace);
    if (!ctx) return null;

    if (scale !== 1) ctx.scale(scale, scale);

    if (hasObjs && objs) {
      for (const obj of objs) {
        renderVectorObjectToContext(ctx, obj, 0, 0);
      }
    } else if (hasSvg && effSvgUrl) {
      let img = this.svgImageCache.get(effSvgUrl);
      if (!img) {
        img = new Image();
        img.onload = () => {
          this.vectorTexCache.delete(layer.id);
          host.deleteVramKey(`vec:${layer.id}`);
          host.invalidateLayerCachesForAsyncAsset(layer.id);
        };
        this.svgImageCache.set(effSvgUrl, img);
        img.src = effSvgUrl;
      }
      if (!img.complete || img.naturalWidth === 0) return null;
      ctx.drawImage(img, 0, 0, lW, lH);
    }

    if (existing) {
      gl.deleteTexture(existing.tex);
    }
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, off);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);

    const entry: VectorTexCacheEntry = {
      sig,
      tex,
      w: texW,
      h: texH,
      bytes: texW * texH * 4,
    };
    this.vectorTexCache.set(layer.id, entry);
    host.touchVramCache(`vec:${layer.id}`, entry.bytes);
    return entry;
  }

  public releaseAll(gl: WebGL2RenderingContext | null): void {
    for (const cache of this.surfaceTileArrays.values()) {
      this.deleteSurfaceArrayCache(gl, cache);
    }
    this.surfaceTileArrays.clear();
    if (gl) {
      for (const map of this.surfaceTileTextures.values()) {
        for (const entry of map.values()) gl.deleteTexture(entry.tex);
      }
      for (const v of this.vectorTexCache.values()) gl.deleteTexture(v.tex);
    }
    this.surfaceTileTextures.clear();
    this.vectorTexCache.clear();
  }
}

// Undefined means the whole padded slot. Merge overlapping changes into one WebGL call per tile.
function planTileUploads(surface: TiledSurface, cache: SurfaceGpuArrayCache, dirty: Set<number>) {
  const uploads = new Map<number, ContentRect | undefined>();
  if (surface.gpuNeedsFullReset || !cache.tileSlots.size) {
    for (const key of surface.tiles.keys()) uploads.set(key, undefined);
    return uploads;
  }

  for (const key of dirty) {
    const tile = surface.getTileCoordsByKey(key);
    const slot = cache.tileSlots.get(key);
    const patch = slot && slot.w === tile.width && slot.h === tile.height
      ? surface.gpuPatchSince(key, slot.version) : undefined;
    // At document edges the outer apron repeats the first/last pixel.
    const left = patch ? tile.x + patch.x : tile.x;
    const top = patch ? tile.y + patch.y : tile.y;
    const right = left + (patch?.width ?? tile.width);
    const bottom = top + (patch?.height ?? tile.height);

    for (let ty = Math.max(0, tile.ty - 1); ty <= Math.min(surface.rows - 1, tile.ty + 1); ty++) {
      for (let tx = Math.max(0, tile.tx - 1); tx <= Math.min(surface.cols - 1, tile.tx + 1); tx++) {
        const target = surface.getTileKey(tx, ty);
        if (!surface.tiles.has(target)) continue;
        const prev = uploads.get(target);
        if (!prev && uploads.has(target)) continue;
        if (target === key && !patch) {
          uploads.set(target, undefined);
          continue;
        }
        // Only adjacent edge and corner texels depend on this tile.
        const t = surface.getTileCoords(tx, ty);
        const x0 = Math.max(0, (left === 0 ? -1 : left) - t.x + 1);
        const y0 = Math.max(0, (top === 0 ? -1 : top) - t.y + 1);
        const x1 = Math.min(t.width + 2, (right === surface.width ? right + 1 : right) - t.x + 1);
        const y1 = Math.min(t.height + 2, (bottom === surface.height ? bottom + 1 : bottom) - t.y + 1);
        if (x0 >= x1 || y0 >= y1) continue;
        const x = prev ? Math.min(prev.x, x0) : x0;
        const y = prev ? Math.min(prev.y, y0) : y0;
        const width = (prev ? Math.max(prev.x + prev.width, x1) : x1) - x;
        const height = (prev ? Math.max(prev.y + prev.height, y1) : y1) - y;
        uploads.set(target, { x, y, width, height });
      }
    }
  }
  return uploads;
}
