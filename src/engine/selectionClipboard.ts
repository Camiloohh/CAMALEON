import type { DocumentSettings, Layer } from '../types/editor';
import { loadMaskRawCanvas, renderProcessedMaskToDocumentCanvas } from '../utils/maskEngine';
import { renderDocumentToRgbaSmart } from './gpuExporter';
import { buildOrUpdateLayerMaskFromSelection, invertSelectionWithDelta, selectFromAlphaBufferWithDelta } from './selectionEngine';
import { copySelectedPixelsFromRgba, copySelectedPixelsToSurface } from './selectionOps';
import { surfaceStore } from './SurfaceStore';
import { TiledSurface } from './TiledSurface';
import { imageWorkerClient } from './workerClient';

export function canCopyPixels(layer?: Layer): layer is Layer {
  if (!layer || layer.type === 'empty') return false;
  if (layer.type !== 'adjustment') return true;
  return layer.adjustmentData?.type === 'color-fill' || layer.adjustmentData?.type === 'gradient-fill';
}

export function canCutPixels(layer?: Layer) {
  return canCopyPixels(layer) && !layer.locked && (layer.type === 'raster' || layer.mask?.enabled !== false);
}

export function layerRect(layer: Layer, doc: DocumentSettings) {
  return {
    x: layer.x, y: layer.y, rotation: layer.rotation || 0,
    width: Math.max(1, Math.round(layer.width || doc.width)),
    height: Math.max(1, Math.round(layer.height || doc.height)),
  };
}

// Also used by Duplicate Selection. Render only the target and its descendants.
export async function extractLayerPixels(
  layer: Layer, layers: Layer[], doc: DocumentSettings, selection: TiledSurface, clipId: string
) {
  const { width, height } = doc;
  if (layer.type === 'raster' && !layer.mask && !layer.smartFilters?.length) {
    const id = layer.surfaceId || `surf_${layer.id}`;
    const rect = layerRect(layer, doc);
    let surface = surfaceStore.get(id);
    if (!surface && layer.imageDataUrl) {
      const w = layer.surfaceWidth || rect.width;
      const h = layer.surfaceHeight || rect.height;
      const pixels = await imageWorkerClient.decodeDataUrlToRgba(layer.imageDataUrl, w, h, doc.colorSpace);
      surface = surfaceStore.create(id, w, h);
      surface.loadFromFullRgba(pixels);
    }
    return surface && copySelectedPixelsToSurface(surface, selection, rect, width, height, clipId, surfaceStore);
  }

  const isolated: Layer[] = [{ ...layer, visible: true, opacity: 1, parentId: null, blendMode: 'normal', clippingMask: false }];
  if (layer.type === 'group') {
    const visit = (parentId: string) => {
      for (const child of layers) {
        if (child.parentId !== parentId) continue;
        isolated.push(child);
        if (child.type === 'group') visit(child.id);
      }
    };
    visit(layer.id);
  }
  const rgba = await renderDocumentToRgbaSmart(
    { ...doc, backgroundColor: 'transparent' }, isolated, surfaceStore,
    { includeBackground: false, blendColorPolicy: doc.blendColorPolicy }
  );
  return copySelectedPixelsFromRgba(rgba, width, height, selection, clipId, surfaceStore);
}

// Preserve editable text, paths and smart objects. The old mask stays in the undo snapshot.
export async function createCutMask(layer: Layer, selection: TiledSurface) {
  const { width, height } = selection;
  const remaining = selection.clone('cut-coverage');
  invertSelectionWithDelta(remaining);
  const mask = layer.mask;
  if (mask?.enabled) {
    const raw = (mask.surfaceId && surfaceStore.toCanvas(mask.surfaceId)) ||
      await loadMaskRawCanvas(mask, width, height);
    const { alphaBuffer } = renderProcessedMaskToDocumentCanvas(raw, mask, width, height);
    selectFromAlphaBufferWithDelta(remaining, alphaBuffer, width, height, 'intersect');
  }
  const result = buildOrUpdateLayerMaskFromSelection(remaining, width, height, 'replace', surfaceStore);
  return { ...result.mask, linked: mask?.linked ?? true };
}
