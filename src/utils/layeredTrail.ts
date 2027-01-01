import type { Layer, VectorObject } from '../types/editor';
import { DEFAULT_HALFTONE, DEFAULT_MOTION_BLUR } from '../filters/registry';
import { createSmartFilterItem } from './smartFilterEngine';

function exposure(distance: number) {
  return createSmartFilterItem('motion-blur', undefined, {
    ...DEFAULT_MOTION_BLUR, angle: 90, directionBalance: -100,
    distance: Math.min(2000, Math.max(1, Math.round(distance))), samples: 64,
  });
}

// Copies retain their own stroke, fill, masks, blend and filter stacks.
function copyGeometry(source: VectorObject, copy: VectorObject): VectorObject {
  return { ...source, id: copy.id, printEffect:copy.printEffect, fill: copy.fill, stroke: copy.stroke,
    strokeWidth: copy.strokeWidth, textPathTrail: undefined, textPathLines: undefined };
}

export function syncTrailCopies(layers: Layer[], id: string): Layer[] {
  const source = layers.find(l => l.type === 'text' && l.objects?.some(o => o.id === id))
    ?.objects?.find(o => o.id === id);
  if (!source) return layers;
  return layers.map(layer => {
    const data = layer.smartObjectData;
    if (data?.textSourceId !== id || !data.originalObjects?.length) return layer;
    return { ...layer, smartObjectData: { ...data, originalObjects: [copyGeometry(source, data.originalObjects[0])] } };
  });
}

export function separateTrail(layers: Layer[], id: string, width: number, height: number): Layer[] {
  const index = layers.findIndex(l => l.type === 'text' && l.objects?.some(o => o.id === id));
  const layer = layers[index];
  const source = layer?.objects?.find(o => o.id === id);
  if (!source?.textPathData || layer.locked) return layers;
  const distance = Math.min(2500, source.textPathTrail || Math.round(height * 0.55));
  const pitch = source.textPathLines || 8;
  const key = 'trail_' + crypto.randomUUID();
  const base: Layer = {
    id: key, name: '', type: 'smart_object', width, height, parentId: layer.parentId,
    visible: layer.visible, locked: false, opacity: layer.opacity, blendMode: 'normal',
    x: layer.x, y: layer.y, smartFiltersEnabled: true, smartFiltersCollapsed: false,
  };
  const clean = { ...source, textPathTrail: undefined, textPathLines: undefined, stroke: 'none', strokeWidth: 0 };
  const copy = (name: string, suffix: string, opacity: number, ...distances: number[]): Layer => {
    const uid = key + suffix;
    const outline = suffix === 'outline';
    const obj = copyGeometry(source, { ...clean, id: uid + '_object', fill: outline ? 'none' : source.fill,
      stroke: outline ? source.stroke : 'none', strokeWidth: outline ? source.strokeWidth : 0 });
    return { ...base, id: uid, name, opacity: opacity * layer.opacity,
      smartObjectData: { originalType: 'text', textSourceId: id, originalObjects: [obj],
        originalWidth: width, originalHeight: height },
      smartFilters: distances.map(exposure) };
  };
  const screen = (mode: 'line' | 'pen', name: string, angle: number, opacity: number): Layer => {
    const uid = key + mode;
    const field: VectorObject = { id: uid + '_field', type: 'shape', shapeType: 'rect',
      x: 0, y: 0, width, height, fill: mode === 'line' ? '#bdbdbd' : '#808080',
      stroke: 'none', strokeWidth: 0, rotation: 0, opacity: 1 };
    return { ...base, x: 0, y: 0, id: uid, name, opacity, blendMode: 'overlay',
      smartObjectData: { originalType: 'shape', originalObjects: [field], originalWidth: width, originalHeight: height },
      smartFilters: [createSmartFilterItem('halftone', undefined, {
        ...DEFAULT_HALFTONE, mode, angle, contrast: 0, dotSize: Math.min(80, Math.max(2, mode === 'line' ? pitch : 5)),
      })] };
  };
  // A small first pass smooths the gaps between samples in long exposures.
  const effect = [
    copy('Estela · fondo', 'long', 1, distance * 0.22, distance * 0.78),
    copy('Estela · media', 'medium', 0.82, distance * 0.12, distance * 0.45),
    copy('Estela · inicio', 'near', 0.66, distance * 0.18),
    screen('pen', 'Pluma gráfica', -45, 0.16),
    screen('line', 'Semitono · líneas verticales', 90, 0.29),
  ];
  if (source.stroke !== 'none' && source.strokeWidth > 0) {
    effect.push(copy('Contorno', 'outline', 1));
  }
  const master = { ...layer, objects: layer.objects!.map(o => o.id === id ? clean : o) };
  return [...layers.slice(0, index), ...effect, master, ...layers.slice(index + 1)];
}
