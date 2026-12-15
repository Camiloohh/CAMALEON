import { BlendMode, Layer } from '../types/editor';
import { releaseAbandonedClippingDependents } from '../utils/clippingMasks';

export interface BlendModePreviewSession {
  layerId: string;
  baselineMode: BlendMode;
  hoveredMode: BlendMode | null;
}

export function startBlendModePreviewSession(
  layerId: string,
  currentMode: BlendMode
): BlendModePreviewSession {
  return {
    layerId,
    baselineMode: currentMode,
    hoveredMode: null,
  };
}

export function hoverBlendModeOption(
  session: BlendModePreviewSession,
  mode: BlendMode,
  allowed: boolean
): { session: BlendModePreviewSession; applyMode: BlendMode } {
  if (!allowed) {
    return {
      session: { ...session, hoveredMode: null },
      applyMode: session.baselineMode,
    };
  }
  return {
    session: { ...session, hoveredMode: mode },
    applyMode: mode,
  };
}

export function leaveBlendModeMenu(
  session: BlendModePreviewSession
): { session: BlendModePreviewSession; revertMode: BlendMode } {
  return {
    session: { ...session, hoveredMode: null },
    revertMode: session.baselineMode,
  };
}

export function resolveBlendModeCommit(
  session: BlendModePreviewSession | null,
  layerId: string,
  selectedMode: BlendMode
): { shouldPushHistory: boolean; applyMode: BlendMode } {
  if (!session || session.layerId !== layerId) {
    return { shouldPushHistory: true, applyMode: selectedMode };
  }
  return {
    shouldPushHistory: selectedMode !== session.baselineMode,
    applyMode: selectedMode,
  };
}

export type LayersPanelOverlay =
  | { kind: 'none' }
  | { kind: 'context-menu'; x: number; y: number; layer: Layer }
  | { kind: 'adjustment-menu'; bottom: number; right: number }
  | { kind: 'opacity-slider' };

export type LayersPanelOverlayAction =
  | { type: 'CLOSE' }
  | { type: 'OPEN_CONTEXT_MENU'; x: number; y: number; layer: Layer }
  | { type: 'TOGGLE_ADJUSTMENT_MENU'; bottom: number; right: number }
  | { type: 'TOGGLE_OPACITY_SLIDER' };

export const INITIAL_LAYERS_OVERLAY: LayersPanelOverlay = { kind: 'none' };

export function layersOverlayReducer(
  state: LayersPanelOverlay,
  action: LayersPanelOverlayAction
): LayersPanelOverlay {
  switch (action.type) {
    case 'CLOSE':
      return state.kind === 'none' ? state : INITIAL_LAYERS_OVERLAY;
    case 'OPEN_CONTEXT_MENU':
      return { kind: 'context-menu', x: action.x, y: action.y, layer: action.layer };
    case 'TOGGLE_ADJUSTMENT_MENU':
      return state.kind === 'adjustment-menu'
        ? INITIAL_LAYERS_OVERLAY
        : { kind: 'adjustment-menu', bottom: action.bottom, right: action.right };
    case 'TOGGLE_OPACITY_SLIDER':
      return state.kind === 'opacity-slider'
        ? INITIAL_LAYERS_OVERLAY
        : { kind: 'opacity-slider' };
    default:
      return state;
  }
}

export type LayerDropPosition = 'above' | 'below' | 'inside-folder';

export interface LayerDragReorderState {
  sourceId: string;
  sourceIds?: string[];
  targetId: string | null;
  position: LayerDropPosition | null;
  isCopy?: boolean;
}

export interface RootCardRect {
  id: string;
  isGroup: boolean;
  top: number;
  height: number;
}

export interface SoloVisibilityState {
  targetId: string;
  prevVisibility: Record<string, boolean>;
}

function areLayersStrictlySoloedOnTarget(layers: Layer[], targetId: string): boolean {
  const target = layers.find(l => l.id === targetId);
  if (!target || !target.visible) return false;
  const allowedVisible = new Set<string>([targetId]);
  if (target.parentId) allowedVisible.add(target.parentId);
  if (target.type === 'group') {
    for (const l of layers) {
      if (l.parentId === target.id && l.visible) {
        allowedVisible.add(l.id);
      }
    }
  }
  for (const l of layers) {
    if (l.visible && !allowedVisible.has(l.id)) {
      return false;
    }
  }
  return true;
}

/**
 * Pure Alt+Click Layer Eye solo visibility state machine:
 * - Entering solo hides all other layers while keeping ancestor folders (or visible children of a soloed folder) visible,
 *   and snapshots every layer's prior `visible` boolean.
 * - Alt+Clicking the same active solo layer restores the exact remembered visibility snapshot
 *   (so previously hidden layers stay hidden!).
 * - Alt+Clicking a different layer while soloed switches solo target without overwriting the original snapshot.
 */
export function computeSoloVisibilityTransition(
  layers: Layer[],
  targetId: string,
  currentSolo: SoloVisibilityState | null
): {
  nextLayers: Layer[];
  nextSoloState: SoloVisibilityState | null;
  actionLabel: string;
} {
  const target = layers.find(l => l.id === targetId);
  if (!target) {
    return { nextLayers: layers, nextSoloState: currentSolo, actionLabel: 'Visibilidad de Capa' };
  }

  // If already strictly soloed on this exact target, restore remembered visibility snapshot
  if (
    currentSolo &&
    currentSolo.targetId === targetId &&
    areLayersStrictlySoloedOnTarget(layers, targetId)
  ) {
    const nextLayers = layers.map(l =>
      Object.prototype.hasOwnProperty.call(currentSolo.prevVisibility, l.id)
        ? { ...l, visible: currentSolo.prevVisibility[l.id] }
        : l
    );
    return {
      nextLayers,
      nextSoloState: null,
      actionLabel: `Restaurar visibilidad previa (${target.name})`,
    };
  }

  // Determine whether we are switching solo target inside an active solo session or starting fresh
  const keepSnapshot =
    currentSolo !== null && areLayersStrictlySoloedOnTarget(layers, currentSolo.targetId);

  const prevVisibility: Record<string, boolean> = keepSnapshot
    ? currentSolo.prevVisibility
    : Object.fromEntries(layers.map(l => [l.id, l.visible]));

  // When soloing a folder, keep children visible according to the pre-solo snapshot (or show all if all were hidden)
  let folderVisibleChildIds: Set<string> | null = null;
  if (target.type === 'group') {
    const children = layers.filter(l => l.parentId === target.id);
    const snapVisibleChildren = children.filter(c => prevVisibility[c.id] ?? c.visible);
    folderVisibleChildIds = new Set(
      (snapVisibleChildren.length > 0 ? snapVisibleChildren : children).map(c => c.id)
    );
  }

  const nextLayers = layers.map(l => {
    if (l.id === targetId) return { ...l, visible: true };
    if (target.parentId && l.id === target.parentId) return { ...l, visible: true };
    if (folderVisibleChildIds && folderVisibleChildIds.has(l.id)) return { ...l, visible: true };
    return { ...l, visible: false };
  });

  return {
    nextLayers,
    nextSoloState: { targetId, prevVisibility },
    actionLabel: `Aislar capa (${target.name})`,
  };
}

/**
 * Resolves the best drop target across the entire root layer stack so dragging
 * to the very top, very bottom, or into gaps feels fluid and never requires
 * hitting a tiny pixel zone.
 */
export function resolveRootDropTarget(params: {
  clientY: number;
  draggedLayerId: string;
  draggedLayerIds?: string[];
  rootCards: RootCardRect[];
  layers: Layer[];
  allowSelfTarget?: boolean;
}): { targetId: string; position: LayerDropPosition } | null {
  const {
    clientY,
    draggedLayerId,
    draggedLayerIds,
    rootCards,
    layers,
    allowSelfTarget = false,
  } = params;
  const activeDraggedIds =
    draggedLayerIds && draggedLayerIds.length > 0 ? draggedLayerIds : [draggedLayerId];
  const draggedSet = new Set(activeDraggedIds);
  if (draggedSet.size === 0 || rootCards.length === 0) return null;

  const draggedLayers = layers.filter(l => draggedSet.has(l.id));
  if (draggedLayers.length === 0) return null;

  // Keep reference cards in top-to-bottom visual order; when Alt+Copy duplicating, allow self targets too
  const visibleTargets = allowSelfTarget
    ? rootCards
    : rootCards.filter(c => !draggedSet.has(c.id));
  if (visibleTargets.length === 0) return null;

  const first = visibleTargets[0];
  const last = visibleTargets[visibleTargets.length - 1];

  // Top edge / above first item (wide top zone so dragging all the way up always lands on top!)
  if (clientY <= first.top + first.height * 0.34) {
    return { targetId: first.id, position: 'above' };
  }

  // Bottom edge / empty space below last item
  if (clientY >= last.top + last.height * 0.66) {
    return { targetId: last.id, position: 'below' };
  }

  const includesGroup = draggedLayers.some(l => l.type === 'group');

  // Check if pointer is directly inside a target card
  for (const card of visibleTargets) {
    if (clientY >= card.top && clientY <= card.top + card.height) {
      const ratio = (clientY - card.top) / Math.max(1, card.height);
      if (card.isGroup) {
        const isChildOfThisGroup = draggedLayers.some(l => l.parentId === card.id);
        // Groups cannot be nested inside other groups
        if (includesGroup) {
          return { targetId: card.id, position: ratio < 0.5 ? 'above' : 'below' };
        }
        if (isChildOfThisGroup) {
          return { targetId: card.id, position: ratio < 0.5 ? 'above' : 'below' };
        }
        if (ratio <= 0.3) return { targetId: card.id, position: 'above' };
        if (ratio >= 0.7) return { targetId: card.id, position: 'below' };
        return { targetId: card.id, position: 'inside-folder' };
      }
      return { targetId: card.id, position: ratio < 0.5 ? 'above' : 'below' };
    }
  }

  // Pointer is in a gap (e.g. between folder children and next root card, or margin between cards):
  // snap smoothly to the nearest boundary!
  let bestTarget: { targetId: string; position: LayerDropPosition } = {
    targetId: first.id,
    position: 'above',
  };
  let bestDist = Infinity;

  for (const card of visibleTargets) {
    const distTop = Math.abs(clientY - card.top);
    if (distTop < bestDist) {
      bestDist = distTop;
      bestTarget = { targetId: card.id, position: 'above' };
    }
    const distBottom = Math.abs(clientY - (card.top + card.height));
    if (distBottom < bestDist) {
      bestDist = distBottom;
      bestTarget = { targetId: card.id, position: 'below' };
    }
  }

  return bestTarget;
}

/**
 * Pure, deterministic batch layer reordering preserving stacking order & group parent/child invariants.
 * Moving multiple selected layers out of a folder moves ALL of them atomically in a single operation.
 */
export function reorderLayersBatch(
  layers: Layer[],
  sourceIds: string[],
  targetId: string,
  position: LayerDropPosition
): Layer[] {
  const uniqueIds = Array.from(new Set(sourceIds)).filter(Boolean);
  if (uniqueIds.length === 0 || !targetId) return layers;

  const sourceSet = new Set(uniqueIds);
  if (sourceSet.has(targetId)) return layers;

  const origTarget = layers.find(l => l.id === targetId);
  if (!origTarget) return layers;

  // Prevent dropping any selected folder onto one of its own descendants
  for (const id of sourceSet) {
    const src = layers.find(l => l.id === id);
    if (src?.type === 'group' && origTarget.parentId === src.id) {
      return layers;
    }
  }

  // Include unselected children of any moved group so folders stay intact with their contents
  const movingGroupIds = new Set(
    layers.filter(l => sourceSet.has(l.id) && l.type === 'group').map(l => l.id)
  );
  const effectiveMoveSet = new Set<string>(sourceSet);
  for (const l of layers) {
    if (l.parentId && movingGroupIds.has(l.parentId)) {
      effectiveMoveSet.add(l.id);
    }
  }
  if (effectiveMoveSet.has(targetId)) return layers;

  // Preserve original array ordering for moved items
  const movedRaw = layers.filter(l => effectiveMoveSet.has(l.id));
  if (movedRaw.length === 0) return layers;

  const nextLayers = layers.filter(l => !effectiveMoveSet.has(l.id));
  const targetIdx = nextLayers.findIndex(l => l.id === targetId);
  if (targetIdx === -1) return layers;
  const targetLayer = nextLayers[targetIdx];

  // Determine destination parentId for top-level moved items (items not owned by a moved group)
  let destParentId: string | null = null;
  if (position === 'inside-folder') {
    destParentId =
      targetLayer.type === 'group' ? targetLayer.id : (targetLayer.parentId || null);
  } else if (targetLayer.type === 'group') {
    destParentId = targetLayer.parentId || null;
  } else {
    destParentId = targetLayer.parentId || null;
  }

  const movedItems: Layer[] = movedRaw.map(l => {
    const ownedByMovedGroup = Boolean(l.parentId && movingGroupIds.has(l.parentId));
    if (ownedByMovedGroup) {
      return { ...l };
    }
    return {
      ...l,
      parentId: l.type === 'group' ? null : destParentId,
    };
  });

  if (position === 'inside-folder') {
    const folderId = destParentId;
    let insertIdx = targetIdx + 1;
    for (let i = 0; i < nextLayers.length; i++) {
      if (nextLayers[i].parentId === folderId || nextLayers[i].id === folderId) {
        insertIdx = Math.max(insertIdx, i + 1);
      }
    }
    nextLayers.splice(insertIdx, 0, ...movedItems);
    return nextLayers;
  }

  if (targetLayer.type === 'group') {
    if (position === 'above') {
      let insertIdx = targetIdx + 1;
      for (let i = 0; i < nextLayers.length; i++) {
        if (nextLayers[i].parentId === targetLayer.id || nextLayers[i].id === targetLayer.id) {
          insertIdx = Math.max(insertIdx, i + 1);
        }
      }
      nextLayers.splice(insertIdx, 0, ...movedItems);
    } else {
      let insertIdx = targetIdx;
      for (let i = 0; i < nextLayers.length; i++) {
        if (nextLayers[i].parentId === targetLayer.id || nextLayers[i].id === targetLayer.id) {
          insertIdx = Math.min(insertIdx, i);
        }
      }
      nextLayers.splice(insertIdx, 0, ...movedItems);
    }
    return nextLayers;
  }

  if (position === 'above') {
    nextLayers.splice(targetIdx + 1, 0, ...movedItems);
  } else {
    nextLayers.splice(targetIdx, 0, ...movedItems);
  }
  return nextLayers;
}

/**
 * Pure, deterministic single-layer reordering preserving group parent/child invariants.
 */
export function reorderLayersList(
  layers: Layer[],
  sourceId: string,
  targetId: string,
  position: LayerDropPosition
): Layer[] {
  return reorderLayersBatch(layers, [sourceId], targetId, position);
}

export interface EyeButtonRect {
  layerId: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/**
 * Returns layer IDs of eye toggle buttons crossed during a vertical/diagonal pointer sweep
 * from `(prevX, prevY)` to `(currX, currY)`, ordered along the sweep direction so fast
 * mouse drags never skip intermediate layers.
 */
export function collectEyeButtonIdsInSweepSegment(
  eyeRects: EyeButtonRect[],
  prevX: number,
  prevY: number,
  currX: number,
  currY: number,
  padX = 6
): string[] {
  if (eyeRects.length === 0) return [];
  const segMinX = Math.min(prevX, currX);
  const segMaxX = Math.max(prevX, currX);
  const segMinY = Math.min(prevY, currY);
  const segMaxY = Math.max(prevY, currY);
  const movingDown = currY >= prevY;

  const hits = eyeRects.filter(r => {
    const overlapsY = r.bottom >= segMinY && r.top <= segMaxY;
    const overlapsX = r.right + padX >= segMinX && r.left - padX <= segMaxX;
    return overlapsY && overlapsX;
  });

  hits.sort((a, b) => (movingDown ? a.top - b.top : b.top - a.top));
  return hits.map(h => h.layerId);
}

export interface LayerDeletionResult {
  nextLayers: Layer[];
  deletedIds: Set<string>;
  nextActiveLayerId: string;
  nextSelectedLayerIds: string[];
  replacedWithFallback: boolean;
}

/**
 * Pure multi-layer and single-layer deletion resolver:
 * - Expands deleted folders transitively to include all nested children.
 * - Releases abandoned clipping dependents so surviving layers don't silently clip onto unrelated bases.
 * - If deleting the selected layers removes every layer in a multi-layer document, creates a single
 *   fresh empty fallback layer instead of silently doing nothing.
 */
export function computeLayerDeletion(params: {
  layers: Layer[];
  targetIds: readonly string[];
  activeLayerId: string;
  createFallbackLayer?: () => Layer;
}): LayerDeletionResult | null {
  const { layers, targetIds, activeLayerId, createFallbackLayer } = params;
  if (layers.length <= 1) return null;

  const existingIds = new Set(layers.map(l => l.id));
  const validTargets = targetIds.filter(id => existingIds.has(id));
  const seedIds =
    validTargets.length > 0
      ? validTargets
      : activeLayerId && existingIds.has(activeLayerId)
      ? [activeLayerId]
      : [];
  if (seedIds.length === 0) return null;

  const deletedIds = new Set<string>(seedIds);
  let added = true;
  while (added) {
    added = false;
    for (const layer of layers) {
      if (layer.parentId && deletedIds.has(layer.parentId) && !deletedIds.has(layer.id)) {
        deletedIds.add(layer.id);
        added = true;
      }
    }
  }

  const remaining = layers.filter(l => !deletedIds.has(l.id));
  if (remaining.length === 0) {
    const fallback: Layer = createFallbackLayer
      ? createFallbackLayer()
      : {
          id: `layer_${Date.now()}`,
          name: 'Capa 1',
          type: 'empty',
          visible: true,
          locked: false,
          opacity: 1,
          blendMode: 'normal',
          parentId: null,
          x: 0,
          y: 0,
          objects: [],
        };
    return {
      nextLayers: [fallback],
      deletedIds,
      nextActiveLayerId: fallback.id,
      nextSelectedLayerIds: [fallback.id],
      replacedWithFallback: true,
    };
  }

  const nextLayers = releaseAbandonedClippingDependents(layers, remaining, deletedIds);
  const survivedActive = nextLayers.some(l => l.id === activeLayerId);
  let nextActiveLayerId = activeLayerId;
  if (!survivedActive) {
    const prevIdx = layers.findIndex(l => l.id === activeLayerId);
    let candidate: Layer | undefined;
    if (prevIdx !== -1) {
      for (let i = prevIdx + 1; i < layers.length; i++) {
        if (!deletedIds.has(layers[i].id)) {
          candidate = nextLayers.find(l => l.id === layers[i].id);
          if (candidate) break;
        }
      }
      if (!candidate) {
        for (let i = prevIdx - 1; i >= 0; i--) {
          if (!deletedIds.has(layers[i].id)) {
            candidate = nextLayers.find(l => l.id === layers[i].id);
            if (candidate) break;
          }
        }
      }
    }
    nextActiveLayerId = (candidate || nextLayers[nextLayers.length - 1]).id;
  }

  return {
    nextLayers,
    deletedIds,
    nextActiveLayerId,
    nextSelectedLayerIds: [nextActiveLayerId],
    replacedWithFallback: false,
  };
}

