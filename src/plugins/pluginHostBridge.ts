/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { ContentRect, TileSurfaceDelta } from '../engine/TiledSurface';
import type { DocumentSettings, Layer, VectorObject } from '../types/editor';
import type {
  PluginCommandMutation,
  SafePluginDocumentSnapshot,
  SafePluginPixelBuffer,
  SafePluginSelectionBounds,
} from './types';

export function buildSafeDocumentSnapshot(
  doc: DocumentSettings,
  layers: Layer[],
  activeLayerId: string,
  options?: {
    selectionBounds?: SafePluginSelectionBounds | null;
    activeLayerPixels?: SafePluginPixelBuffer;
  }
): SafePluginDocumentSnapshot {
  return {
    name: doc.name,
    width: doc.width,
    height: doc.height,
    dpi: doc.dpi,
    activeLayerId,
    selectionBounds: options?.selectionBounds ?? null,
    activeLayerPixels: options?.activeLayerPixels,
    layers: layers.map(l => ({
      id: l.id,
      name: l.name,
      type: l.type,
      visible: l.visible,
      locked: l.locked,
      opacity: l.opacity,
      blendMode: l.blendMode,
      x: l.x,
      y: l.y,
      width: l.width ?? doc.width,
      height: l.height ?? doc.height,
      parentId: l.parentId ?? null,
    })),
  };
}

export function applyFilteredPixelsWithSelectionMask(
  prevFull: Uint8ClampedArray,
  filteredFull: Uint8ClampedArray,
  surfWidth: number,
  surfHeight: number,
  layerRect: { x: number; y: number; width: number; height: number },
  selectionMask?: { rgba: Uint8ClampedArray; width: number; height: number } | null
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(filteredFull);
  if (!selectionMask) return out;

  const { rgba: selFull, width: sw, height: sh } = selectionMask;
  const layerW = Math.max(1, layerRect.width);
  const layerH = Math.max(1, layerRect.height);

  for (let y = 0; y < surfHeight; y++) {
    const docY = Math.round(layerRect.y + (y / Math.max(1, surfHeight)) * layerH);
    for (let x = 0; x < surfWidth; x++) {
      const docX = Math.round(layerRect.x + (x / Math.max(1, surfWidth)) * layerW);
      const idx = (y * surfWidth + x) * 4;
      const alphaMask =
        docX >= 0 && docX < sw && docY >= 0 && docY < sh
          ? selFull[(docY * sw + docX) * 4 + 3] / 255
          : 0;
      if (alphaMask < 0.999) {
        const inv = 1 - alphaMask;
        out[idx] = Math.round(prevFull[idx] * inv + out[idx] * alphaMask);
        out[idx + 1] = Math.round(prevFull[idx + 1] * inv + out[idx + 1] * alphaMask);
        out[idx + 2] = Math.round(prevFull[idx + 2] * inv + out[idx + 2] * alphaMask);
        out[idx + 3] = Math.round(prevFull[idx + 3] * inv + out[idx + 3] * alphaMask);
      }
    }
  }

  return out;
}

export interface CreatedSurfaceResult {
  version: number;
  thumbnailUrl: string;
  contentBounds: ContentRect | null;
}

export interface UpdatedSurfaceResult {
  surfaceId: string;
  version: number;
  thumbnailUrl: string;
  contentBounds: ContentRect | null;
  delta: TileSurfaceDelta;
}

export function applyPluginCommandMutationsToState(params: {
  doc: DocumentSettings;
  layers: Layer[];
  activeLayerId: string;
  mutations: PluginCommandMutation[];
  createSurface: (
    surfaceId: string,
    width: number,
    height: number,
    rgba: Uint8ClampedArray
  ) => CreatedSurfaceResult;
  updateSurfacePixels?: (
    layer: Layer,
    width: number,
    height: number,
    rgba: Uint8ClampedArray
  ) => UpdatedSurfaceResult | null;
}): {
  nextLayers: Layer[];
  nextActiveLayerId: string;
  notices: string[];
  createdLayerIds: string[];
  updatedLayerIds: string[];
  deletedLayerIds: string[];
  deltas: TileSurfaceDelta[];
} {
  let nextLayers = [...params.layers];
  let nextActiveLayerId = params.activeLayerId;
  const notices: string[] = [];
  const createdLayerIds: string[] = [];
  const updatedLayerIds: string[] = [];
  const deletedLayerIds: string[] = [];
  const deltas: TileSurfaceDelta[] = [];

  for (const m of params.mutations) {
    if (m.type === 'notify') {
      notices.push(m.message);
      continue;
    }

    if (m.type === 'create-raster-layer') {
      const layerId = `layer_plg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const surfId = `surf_${layerId}`;
      const created = params.createSurface(surfId, m.width, m.height, m.rgba);
      const newLayer: Layer = {
        id: layerId,
        name: m.name,
        type: 'raster',
        visible: true,
        locked: false,
        opacity: m.opacity ?? 1,
        blendMode: m.blendMode ?? 'normal',
        x: m.x ?? 0,
        y: m.y ?? 0,
        width: m.width,
        height: m.height,
        rotation: 0,
        parentId: null,
        surfaceId: surfId,
        surfaceVersion: created.version,
        surfaceWidth: m.width,
        surfaceHeight: m.height,
        thumbnailUrl: created.thumbnailUrl,
        imageDataUrl: '',
        contentBounds: created.contentBounds,
        objects: [],
      };
      nextLayers = [...nextLayers, newLayer];
      nextActiveLayerId = layerId;
      createdLayerIds.push(layerId);
      continue;
    }

    if (m.type === 'create-text-layer') {
      const layerId = `layer_plgtxt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const fontSize = m.fontSize ?? 32;
      const textObj: VectorObject = {
        id: `obj_plgtxt_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        type: 'text',
        x: m.x,
        y: m.y,
        width: Math.max(120, Math.min(params.doc.width, m.text.length * fontSize * 0.65)),
        height: Math.max(40, fontSize * 1.4),
        rotation: 0,
        text: m.text,
        fontSize,
        fontFamily: 'Inter, sans-serif',
        fill: m.color ?? '#ffffff',
        stroke: 'none',
        strokeWidth: 0,
        opacity: 1,
      };
      const newLayer: Layer = {
        id: layerId,
        name: m.name,
        type: 'text',
        visible: true,
        locked: false,
        opacity: 1,
        blendMode: 'normal',
        x: 0,
        y: 0,
        width: params.doc.width,
        height: params.doc.height,
        rotation: 0,
        parentId: null,
        objects: [textObj],
      };
      nextLayers = [...nextLayers, newLayer];
      nextActiveLayerId = layerId;
      createdLayerIds.push(layerId);
      continue;
    }

    if (m.type === 'create-shape-layer') {
      const layerId = `layer_plgshp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const mappedShapeType = m.shapeType === 'circle' ? 'ellipse' : m.shapeType;
      const shapeObj: VectorObject = {
        id: `obj_plgshp_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
        type: 'shape',
        shapeType: mappedShapeType,
        x: m.x,
        y: m.y,
        width: m.width,
        height: m.height,
        rotation: 0,
        fill: m.fill,
        stroke: m.stroke ?? 'none',
        strokeWidth: m.strokeWidth ?? 0,
        opacity: m.opacity ?? 1,
        ...(mappedShapeType === 'star'
          ? { sides: 5 }
          : mappedShapeType === 'polygon'
          ? { sides: 6 }
          : {}),
      };
      const newLayer: Layer = {
        id: layerId,
        name: m.name,
        type: 'shape',
        visible: true,
        locked: false,
        opacity: m.opacity ?? 1,
        blendMode: 'normal',
        x: 0,
        y: 0,
        width: params.doc.width,
        height: params.doc.height,
        rotation: 0,
        parentId: null,
        objects: [shapeObj],
      };
      nextLayers = [...nextLayers, newLayer];
      nextActiveLayerId = layerId;
      createdLayerIds.push(layerId);
      continue;
    }

    if (m.type === 'update-layer-pixels' && params.updateSurfacePixels) {
      const targetLayer = nextLayers.find(l => l.id === m.layerId);
      if (!targetLayer || targetLayer.type !== 'raster') continue;
      const updated = params.updateSurfacePixels(targetLayer, m.width, m.height, m.rgba);
      if (!updated) continue;
      deltas.push(updated.delta);
      updatedLayerIds.push(targetLayer.id);
      nextLayers = nextLayers.map(l =>
        l.id === targetLayer.id
          ? {
              ...l,
              width: m.width,
              height: m.height,
              surfaceId: updated.surfaceId,
              surfaceVersion: updated.version,
              surfaceWidth: m.width,
              surfaceHeight: m.height,
              thumbnailUrl: updated.thumbnailUrl,
              imageDataUrl: '',
              contentBounds: updated.contentBounds,
            }
          : l
      );
      continue;
    }

    if (m.type === 'update-layer-meta') {
      let didUpdate = false;
      nextLayers = nextLayers.map(l => {
        if (l.id !== m.layerId) return l;
        didUpdate = true;
        return {
          ...l,
          name: m.name ?? l.name,
          visible: m.visible ?? l.visible,
          opacity: m.opacity ?? l.opacity,
          blendMode: m.blendMode ?? l.blendMode,
        };
      });
      if (didUpdate) {
        updatedLayerIds.push(m.layerId);
      }
      continue;
    }

    if (m.type === 'delete-layer') {
      if (nextLayers.length <= 1) continue;
      const exists = nextLayers.some(l => l.id === m.layerId);
      if (!exists) continue;
      nextLayers = nextLayers.filter(l => l.id !== m.layerId && l.parentId !== m.layerId);
      deletedLayerIds.push(m.layerId);
      if (!nextLayers.some(l => l.id === nextActiveLayerId)) {
        nextActiveLayerId = nextLayers[nextLayers.length - 1]?.id ?? '';
      }
    }
  }

  return {
    nextLayers,
    nextActiveLayerId,
    notices,
    createdLayerIds,
    updatedLayerIds,
    deletedLayerIds,
    deltas,
  };
}
