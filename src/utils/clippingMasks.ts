import { Layer } from '../types/editor';

/**
 * Normalizes a layer's parentId into a deterministic string|null key.
 */
function scopeOf(layer: Layer): string | null {
  return layer.parentId ?? null;
}

/**
 * Returns sibling layers sharing `parentId`, ordered bottom-to-top (index 0 is bottom-most).
 */
export function getSiblingsInScope(layers: Layer[], parentId: string | null | undefined): Layer[] {
  const scope = parentId ?? null;
  return layers.filter(l => scopeOf(l) === scope);
}

/**
 * A layer can only be a clipping mask if there is a sibling directly beneath it in the same parent scope.
 */
export function canLayerBeClipped(layers: Layer[], layerId: string): boolean {
  const target = layers.find(l => l.id === layerId);
  if (!target) return false;
  const siblings = getSiblingsInScope(layers, target.parentId);
  const idx = siblings.findIndex(l => l.id === layerId);
  return idx > 0;
}

/**
 * Walks downward (toward index 0) among siblings in the same parent scope to find the nearest
 * non-clipped base layer onto which `layerId` clips. Returns `null` if `layerId` is not clipped
 * or has no valid base sibling beneath it.
 */
export function getClippingBaseLayer(layers: Layer[], layerId: string): Layer | null {
  const target = layers.find(l => l.id === layerId);
  if (!target || !target.clippingMask) return null;
  const siblings = getSiblingsInScope(layers, target.parentId);
  const idx = siblings.findIndex(l => l.id === layerId);
  if (idx <= 0) return null;

  for (let i = idx - 1; i >= 0; i--) {
    if (!siblings[i].clippingMask) {
      return siblings[i];
    }
  }
  return null;
}

/**
 * Returns true if `baseLayerId` is non-clipped and has at least one contiguous `clippingMask: true`
 * sibling immediately above it in the same parent scope.
 */
export function isClippingBaseLayer(layers: Layer[], baseLayerId: string): boolean {
  return getClippingDependents(layers, baseLayerId).length > 0;
}

/**
 * Given a non-clipped base layer id, collects all consecutive `clippingMask: true` siblings above it
 * (in bottom-to-top render order).
 */
export function getClippingDependents(layers: Layer[], baseLayerId: string): Layer[] {
  const base = layers.find(l => l.id === baseLayerId);
  if (!base || base.clippingMask) return [];
  const siblings = getSiblingsInScope(layers, base.parentId);
  const idx = siblings.findIndex(l => l.id === baseLayerId);
  if (idx < 0) return [];

  const deps: Layer[] = [];
  for (let i = idx + 1; i < siblings.length; i++) {
    if (!siblings[i].clippingMask) break;
    deps.push(siblings[i]);
  }
  return deps;
}

/**
 * Given a bottom-to-top list of sibling nodes (or root layers) and an index `idx`,
 * returns the `[startIdx, endIdx]` inclusive clipping run containing `idx`.
 * If `nodes[idx]` is neither clipped nor a clipping base, returns `[idx, idx]`.
 */
export function getClippingRunRange<T extends { clippingMask?: boolean }>(
  nodes: readonly T[],
  idx: number
): [number, number] {
  if (idx < 0 || idx >= nodes.length) return [0, Math.max(0, nodes.length - 1)];

  let start = idx;
  while (start > 0 && nodes[start].clippingMask) {
    start--;
  }

  let end = idx;
  while (end + 1 < nodes.length && nodes[end + 1].clippingMask) {
    end++;
  }

  return [start, end];
}

/**
 * Clears invalid `clippingMask: true` flags on layers that no longer have a non-clipped sibling beneath them
 * in the same `parentId` scope (e.g. after layer delete, reorder, ungroup, or move out of folder).
 */
export function sanitizeOrphanClippingMasks(layers: Layer[]): Layer[] {
  const firstNonClippedSeenByScope = new Map<string, boolean>();
  let changed = false;

  const result = layers.map(layer => {
    const scopeKey = layer.parentId ?? '__root__';
    if (!layer.clippingMask) {
      firstNonClippedSeenByScope.set(scopeKey, true);
      return layer;
    }
    const hasBaseBelow = firstNonClippedSeenByScope.get(scopeKey) === true;
    if (!hasBaseBelow) {
      changed = true;
      firstNonClippedSeenByScope.set(scopeKey, true);
      return { ...layer, clippingMask: false };
    }
    return layer;
  });

  return changed ? result : layers;
}

/**
 * Toggles `clippingMask` on `layerId` (if eligible). Always sanitizes orphan flags afterward.
 * Returns `{ layers, clipped: boolean, changed: boolean }`.
 */
export function toggleLayerClippingMask(
  layers: Layer[],
  layerId: string
): { layers: Layer[]; clipped: boolean; changed: boolean } {
  const target = layers.find(l => l.id === layerId);
  if (!target) return { layers, clipped: false, changed: false };

  const currentlyClipped = Boolean(target.clippingMask);
  if (!currentlyClipped && !canLayerBeClipped(layers, layerId)) {
    return { layers, clipped: false, changed: false };
  }

  const nextClipped = !currentlyClipped;
  const updated = sanitizeOrphanClippingMasks(
    layers.map(l => (l.id === layerId ? { ...l, clippingMask: nextClipped || undefined } : l))
  );
  const finalTarget = updated.find(l => l.id === layerId);
  return {
    layers: updated,
    clipped: Boolean(finalTarget?.clippingMask),
    changed: Boolean(finalTarget?.clippingMask) !== currentlyClipped,
  };
}

export interface ClippingGroupMembers {
  base: Layer;
  dependents: Layer[];
  all: Layer[];
}

/**
 * If `layerId` is either a clipping base or a clipped dependent, returns `{ base, dependents, all }`.
 * Otherwise returns `null`.
 */
export function getClippingGroupMembers(
  layers: Layer[],
  layerId: string
): ClippingGroupMembers | null {
  const target = layers.find(l => l.id === layerId);
  if (!target) return null;
  const base = target.clippingMask ? getClippingBaseLayer(layers, layerId) : target;
  if (!base) return null;
  const dependents = getClippingDependents(layers, base.id);
  if (dependents.length === 0) return null;
  return { base, dependents, all: [base, ...dependents] };
}

/**
 * Toggles clipping masks across single or multiple selected layers (Ctrl+Alt+G).
 * When multiple eligible layers are selected: if all eligible selected layers are already clipped,
 * releases them; otherwise clips all eligible selected layers to the sibling beneath the lowest one.
 */
export function toggleClippingMasksForSelection(
  layers: Layer[],
  targetIds: readonly string[]
): { layers: Layer[]; clipped: boolean; changed: boolean } {
  const targetSet = new Set(targetIds.filter(Boolean));
  const orderedIds = layers.filter(l => targetSet.has(l.id)).map(l => l.id);
  if (orderedIds.length === 0) {
    return { layers, clipped: false, changed: false };
  }
  if (orderedIds.length === 1) {
    return toggleLayerClippingMask(layers, orderedIds[0]);
  }

  const byId = new Map<string, Layer>(layers.map(l => [l.id, l]));
  const eligibleIds = orderedIds.filter(id => canLayerBeClipped(layers, id));
  if (eligibleIds.length === 0) {
    return { layers, clipped: false, changed: false };
  }

  const allEligibleClipped = eligibleIds.every(id => Boolean(byId.get(id)?.clippingMask));
  const nextClipped = !allEligibleClipped;
  const eligibleSet = new Set(eligibleIds);

  const updated = sanitizeOrphanClippingMasks(
    layers.map(l =>
      eligibleSet.has(l.id) ? { ...l, clippingMask: nextClipped ? true : undefined } : l
    )
  );

  let changed = false;
  for (let i = 0; i < layers.length; i++) {
    if (Boolean(layers[i].clippingMask) !== Boolean(updated[i].clippingMask)) {
      changed = true;
      break;
    }
  }
  const clippedCount = updated.filter(l => eligibleSet.has(l.id) && Boolean(l.clippingMask)).length;
  return {
    layers: updated,
    clipped: nextClipped && clippedCount > 0,
    changed,
  };
}

/**
 * Releases every clipped dependent in the clipping group containing `layerId`
 * (works whether `layerId` is the base layer or one of the clipped layers).
 */
export function releaseClippingGroupForLayer(
  layers: Layer[],
  layerId: string
): { layers: Layer[]; releasedCount: number; changed: boolean } {
  const group = getClippingGroupMembers(layers, layerId);
  if (!group || group.dependents.length === 0) {
    return { layers, releasedCount: 0, changed: false };
  }
  const depIds = new Set(group.dependents.map(d => d.id));
  const updated = sanitizeOrphanClippingMasks(
    layers.map(l => (depIds.has(l.id) ? { ...l, clippingMask: false } : l))
  );
  return {
    layers: updated,
    releasedCount: group.dependents.length,
    changed: true,
  };
}

export interface ClippingMenuActionState {
  canToggle: boolean;
  isClipped: boolean;
  toggleLabel: string;
  canReleaseGroup: boolean;
  canMergeClippingGroup: boolean;
  canDuplicateClippingSet: boolean;
  group: ClippingGroupMembers | null;
}

/**
 * Computes Photoshop-consistent menu labels and availability for the active/selected layers.
 */
export function getClippingMenuActionState(
  layers: Layer[],
  activeLayerId: string,
  selectedLayerIds: readonly string[] = []
): ClippingMenuActionState {
  const rawTargets = selectedLayerIds.length > 0 ? selectedLayerIds : activeLayerId ? [activeLayerId] : [];
  const targetSet = new Set(rawTargets.filter(Boolean));
  const orderedIds = layers.filter(l => targetSet.has(l.id)).map(l => l.id);
  const eligibleIds = orderedIds.filter(id => canLayerBeClipped(layers, id));
  const canToggle = eligibleIds.length > 0;
  const byId = new Map<string, Layer>(layers.map(l => [l.id, l]));
  const isClipped = canToggle && eligibleIds.every(id => Boolean(byId.get(id)?.clippingMask));
  const toggleLabel = isClipped ? 'Soltar máscara de recorte' : 'Crear máscara de recorte';

  const groupAnchorId = activeLayerId || orderedIds[0] || '';
  const group = groupAnchorId ? getClippingGroupMembers(layers, groupAnchorId) : null;
  const hasGroup = group !== null;

  return {
    canToggle,
    isClipped,
    toggleLabel,
    canReleaseGroup: hasGroup,
    canMergeClippingGroup: hasGroup,
    canDuplicateClippingSet: hasGroup,
    group,
  };
}

/**
 * Releases any clipped dependents that were left behind when their original base layer was
 * deleted, grouped, or moved away without them—preventing them from silently clipping onto an
 * unrelated lower layer (like a background).
 */
export function releaseAbandonedClippingDependents(
  prevLayers: Layer[],
  nextLayers: Layer[],
  removedOrMovedIds: ReadonlySet<string>
): Layer[] {
  if (removedOrMovedIds.size === 0) {
    return sanitizeOrphanClippingMasks(nextLayers);
  }

  const abandonedIds = new Set<string>();
  for (const prevLayer of prevLayers) {
    if (!removedOrMovedIds.has(prevLayer.id) || prevLayer.clippingMask) continue;
    const prevDeps = getClippingDependents(prevLayers, prevLayer.id);
    if (prevDeps.length === 0) continue;

    for (const dep of prevDeps) {
      if (removedOrMovedIds.has(dep.id)) continue;
      const currentBase = getClippingBaseLayer(nextLayers, dep.id);
      if (!currentBase || currentBase.id !== prevLayer.id) {
        abandonedIds.add(dep.id);
      }
    }
  }

  if (abandonedIds.size === 0) {
    return sanitizeOrphanClippingMasks(nextLayers);
  }

  const released = nextLayers.map(l =>
    abandonedIds.has(l.id) ? { ...l, clippingMask: false } : l
  );
  return sanitizeOrphanClippingMasks(released);
}

/**
 * Reconciles `clippingMask` flags after moving/reordering `movedIds` from `prevLayers` into `nextLayers`:
 * - Moving a whole `[base, ...dependents]` set preserves clipping across the set.
 * - Reordering a clipped layer within its OWN base's run keeps `clippingMask: true`.
 * - Moving a clipped layer outside its base (and not inside another clipping run) unclips it safely.
 * - Dropping any layer strictly inside an existing clipping run (between a base and a clipped sibling above)
 *   clips it cleanly instead of splitting the run in half.
 * - Moving a base alone releases its abandoned dependents so they don't silently clip to another layer.
 */
export function finalizeClippingAfterReorder(
  prevLayers: Layer[],
  nextLayers: Layer[],
  movedIds: ReadonlySet<string>
): Layer[] {
  if (movedIds.size === 0) return sanitizeOrphanClippingMasks(nextLayers);

  const prevById = new Map<string, Layer>(prevLayers.map(l => [l.id, l]));
  const prevBaseIdByLayer = new Map<string, string | null>();
  for (const l of prevLayers) {
    if (l.clippingMask) {
      prevBaseIdByLayer.set(l.id, getClippingBaseLayer(prevLayers, l.id)?.id ?? null);
    }
  }

  // Group nextLayers by parentId scope to inspect immediate upper non-moved sibling at destination
  const nextScopeSiblings = new Map<string, Layer[]>();
  for (const l of nextLayers) {
    const key = l.parentId ?? '__root__';
    let list = nextScopeSiblings.get(key);
    if (!list) {
      list = [];
      nextScopeSiblings.set(key, list);
    }
    list.push(l);
  }

  const updated = nextLayers.map(l => {
    if (!movedIds.has(l.id)) return l;

    const prevLayer = prevById.get(l.id);
    const wasClipped = Boolean(prevLayer?.clippingMask);
    const origBaseId = prevBaseIdByLayer.get(l.id) ?? null;

    const scopeList = nextScopeSiblings.get(l.parentId ?? '__root__') || [];
    const idxInScope = scopeList.findIndex(s => s.id === l.id);

    // Find nearest non-moved sibling directly above this moved block in the destination scope
    let upperNonMovedClipped = false;
    for (let i = idxInScope + 1; i < scopeList.length; i++) {
      const sib = scopeList[i];
      if (movedIds.has(sib.id)) continue;
      upperNonMovedClipped = Boolean(sib.clippingMask);
      break;
    }

    if (wasClipped) {
      if (origBaseId && movedIds.has(origBaseId)) {
        // Base moved with us: verify it's still beneath us in same scope
        const baseNow = getClippingBaseLayer(nextLayers, l.id);
        return baseNow?.id === origBaseId
          ? l
          : { ...l, clippingMask: upperNonMovedClipped || false };
      }
      const newBase = getClippingBaseLayer(nextLayers, l.id);
      if (origBaseId && newBase?.id === origBaseId) {
        // Reordered inside the same clipping base's run
        return l;
      }
      // Outside original base: only stay clipped if dropped strictly inside another clipping run
      return { ...l, clippingMask: upperNonMovedClipped };
    }

    // Was NOT clipped originally: clip only if dropped strictly inside an existing clipping run
    if (upperNonMovedClipped && canLayerBeClipped(nextLayers, l.id)) {
      return { ...l, clippingMask: true };
    }
    return l.clippingMask ? { ...l, clippingMask: false } : l;
  });

  return releaseAbandonedClippingDependents(prevLayers, updated, movedIds);
}

/**
 * Duplicates `targetIds` cleanly while preserving clipping runs:
 * - If a clipping base is duplicated alongside its dependents (or alone), clones are placed AFTER
 *   the entire original clipping run so the clones never split the original base from its clipped layers.
 * - If only a clipped dependent is duplicated, the clone stays clipped to the same base directly above it.
 */
export function duplicateLayersPreservingClipping(
  layers: Layer[],
  targetIds: readonly string[],
  cloneLayerFn: (layer: Layer, index: number) => Layer
): { nextLayers: Layer[]; clonedIds: string[]; lastClonedId: string | null } {
  const targetSet = new Set(targetIds.filter(Boolean));
  const selectedOrdered = layers.filter(l => targetSet.has(l.id));
  if (selectedOrdered.length === 0) {
    return { nextLayers: layers, clonedIds: [], lastClonedId: null };
  }

  // Group selected layers into insertion batches anchored after either the layer itself
  // or after the clipping run end when an unclipped clipping base is duplicated.
  const nextLayers = [...layers];
  const clonedIds: string[] = [];
  const selectedIdSet = new Set(selectedOrdered.map(l => l.id));

  // Build ordered groups: whenever a selected clipping base appears, bundle it with any
  // contiguous selected clipped dependents above it and insert the bundle right after the base's run end.
  const processed = new Set<string>();
  let cloneSeq = 0;

  for (const layer of selectedOrdered) {
    if (processed.has(layer.id)) continue;

    if (!layer.clippingMask && isClippingBaseLayer(layers, layer.id)) {
      const deps = getClippingDependents(layers, layer.id);
      const selectedBundle = [layer, ...deps.filter(d => selectedIdSet.has(d.id))];
      const runEndId = deps[deps.length - 1].id;
      const clonedBundle: Layer[] = [];

      for (const item of selectedBundle) {
        processed.add(item.id);
        const dup = cloneLayerFn(item, cloneSeq++);
        // If duplicating just the base (none of its dependents selected), keep dup unclipped
        if (item.id === layer.id && dup.clippingMask) {
          dup.clippingMask = false;
        }
        clonedBundle.push(dup);
        clonedIds.push(dup.id);
      }

      const insertAnchorIdx = nextLayers.findIndex(l => l.id === runEndId);
      const insertAt = insertAnchorIdx !== -1 ? insertAnchorIdx + 1 : nextLayers.length;
      nextLayers.splice(insertAt, 0, ...clonedBundle);
    } else {
      processed.add(layer.id);
      const dup = cloneLayerFn(layer, cloneSeq++);
      const idx = nextLayers.findIndex(l => l.id === layer.id);
      const insertAt = idx !== -1 ? idx + 1 : nextLayers.length;
      nextLayers.splice(insertAt, 0, dup);
      clonedIds.push(dup.id);
    }
  }

  return {
    nextLayers: sanitizeOrphanClippingMasks(nextLayers),
    clonedIds,
    lastClonedId: clonedIds.length > 0 ? clonedIds[clonedIds.length - 1] : null,
  };
}

/**
 * Duplicates an entire clipping set (`[base, ...dependents]`) anchored by `layerId`
 * (either the base layer or any of its clipped dependents), inserting the duplicated set
 * immediately above the original set.
 */
export function duplicateClippingSetLayers(
  layers: Layer[],
  layerId: string,
  cloneLayerFn: (layer: Layer, index: number) => Layer
): { nextLayers: Layer[]; clonedIds: string[]; group: ClippingGroupMembers } | null {
  const group = getClippingGroupMembers(layers, layerId);
  if (!group) return null;
  const setIds = group.all.map(l => l.id);
  const res = duplicateLayersPreservingClipping(layers, setIds, cloneLayerFn);
  return {
    nextLayers: res.nextLayers,
    clonedIds: res.clonedIds,
    group,
  };
}

/**
 * Sets alpha = 255 on every pixel with non-zero alpha inside an unpremultiplied Canvas2D RGBA buffer
 * so clipped layers and adjustments blend against full-coverage straight colors before restoring
 * the clipping base alpha once via `destination-in`.
 */
export function flattenAlphaToOpaqueInRgba(rgba: Uint8ClampedArray): void {
  for (let i = 3; i < rgba.length; i += 4) {
    if (rgba[i] > 0) {
      rgba[i] = 255;
    }
  }
}



// Keep each eye's own state so manually hidden dependents stay hidden on restore.
export function hiddenByClippingBase(layers: Layer[]) {
  const hidden = new Set<string>();
  const bases = new Map<string | null, boolean>();
  for (const layer of layers) {
    const scope = scopeOf(layer);
    if (!layer.clippingMask) bases.set(scope, layer.visible);
    else if (bases.get(scope) === false) hidden.add(layer.id);
  }
  return hidden;
}
