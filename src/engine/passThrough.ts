import type { Layer } from '../types/editor';
import { hasActiveLayerStyles } from '../utils/layerStyles';

// Keep the document tree intact, but let Photoshop pass-through adjustments
// see the backdrop. Masked, styled and clipped groups still need isolation.
export function passThroughStack(layers: Layer[]): Layer[] {
  if (!layers.some(l => l.passThrough)) return layers;
  const children = new Map<string | null, Layer[]>();
  for (const l of layers) {
    const key = l.parentId ?? null;
    if (!children.has(key)) children.set(key, []);
    children.get(key)!.push(l);
  }
  const result: Layer[] = [];
  function visit(key: string | null, parentId: string | null, opacity: number) {
    const siblings = children.get(key) ?? [];
    children.delete(key);
    for (const [i, layer] of siblings.entries()) {
      if (
        layer.type === 'group' &&
        layer.passThrough &&
        layer.blendMode === 'normal' &&
        !layer.mask?.enabled &&
        !layer.clippingMask &&
        !siblings[i + 1]?.clippingMask &&
        !hasActiveLayerStyles(layer.layerStyles)
      ) {
        if (layer.visible && layer.opacity > 0) visit(layer.id, parentId, opacity * layer.opacity);
      } else {
        if (layer.type === 'group') visit(layer.id, layer.id, 1);
        result.push(
          opacity === 1 && key === parentId ? layer : { ...layer, parentId, opacity: layer.opacity * opacity }
        );
      }
    }
  }
  visit(null, null, 1);
  return result;
}
