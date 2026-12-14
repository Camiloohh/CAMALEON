export function isLayerEffectivelyVisible(
  layer: { id: string; visible?: boolean; parentId?: string | null },
  layerById: ReadonlyMap<string, { visible?: boolean; parentId?: string | null }>,
  soloLayerId?: string | null
): boolean {
  if (soloLayerId) {
    if (layer.id !== soloLayerId) {
      let curParent = layer.parentId;
      let isDescendantOfSolo = false;
      const visited = new Set<string>([layer.id]);
      while (curParent) {
        if (curParent === soloLayerId) {
          isDescendantOfSolo = true;
          break;
        }
        if (visited.has(curParent)) break;
        visited.add(curParent);
        curParent = layerById.get(curParent)?.parentId;
      }
      if (!isDescendantOfSolo) return false;
    }
    return true;
  }

  if (layer.visible === false) return false;
  let curParent = layer.parentId;
  const visited = new Set<string>([layer.id]);
  while (curParent) {
    if (visited.has(curParent)) break;
    visited.add(curParent);
    const parent = layerById.get(curParent);
    if (!parent) break;
    if (parent.visible === false) return false;
    curParent = parent.parentId;
  }
  return true;
}
