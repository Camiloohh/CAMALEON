import { DocumentSettings, Layer, SerializedSelectionSnapshot, VectorObject } from '../types/editor';
import { HistoryEntry } from '../components/RightPanel/HistoryPanel';
import { technicalMapStore } from '../pbr/technicalMapStore';
import { TileSurfaceDelta } from '../engine/TiledSurface';
import { SurfaceStore } from '../engine/SurfaceStore';
import { cloneLayerStyles } from '../utils/layerStyles';
import { cloneGuides } from '../utils/guides';

export const DEFAULT_HISTORY_MAX_MEMORY_BYTES = 512 * 1024 * 1024; // 512 MB

export interface HistorySnapshot {
  doc: DocumentSettings;
  layers: Layer[];
  deltas?: TileSurfaceDelta[];
  selection?: SerializedSelectionSnapshot | null;
}

export interface HistoryMachineState {
  entries: HistoryEntry[];
  stack: HistorySnapshot[];
  index: number;
  maxSteps: number;
  maxMemoryBytes: number;
  hasUnsavedChanges: boolean;
  savedEntryId?: string;
  mutationVersion: number;
}

export type HistoryMachineAction =
  | {
      type: 'PUSH';
      actionName: string;
      doc: DocumentSettings;
      layers: Layer[];
      deltas?: TileSurfaceDelta[];
      selection?: SerializedSelectionSnapshot | null;
      timestamp?: Date;
    }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'JUMP'; index: number }
  | {
      type: 'RESET';
      doc: DocumentSettings;
      layers: Layer[];
      entryName: string;
      hasUnsavedChanges?: boolean;
      selection?: SerializedSelectionSnapshot | null;
      timestamp?: Date;
    }
  | { type: 'SET_MAX_STEPS'; maxSteps: number }
  | { type: 'SET_MAX_MEMORY_BYTES'; maxMemoryBytes: number }
  | { type: 'ANNOTATIONS_CHANGED' }
  | { type: 'MARK_SAVED'; ifMutationVersion?: number }
  | { type: 'RESTORE_TAB_STATE'; state: HistoryMachineState }
  | {
      type: 'PATCH_HYDRATED_LAYERS';
      patches: ReadonlyMap<string, HydratedLayerHistoryPatch>;
    };

export interface HydratedLayerHistoryPatch {
  layerId: string;
  surfaceId?: string;
  surfaceVersion?: number;
  surfaceWidth?: number;
  surfaceHeight?: number;
  thumbnailUrl?: string;
  contentBounds?: { x: number; y: number; width: number; height: number } | null;
  smartObjectOriginalImageDataUrl?: string;
  maskPatch?: {
    surfaceId: string;
    surfaceVersion: number;
    thumbnailUrl?: string;
    imageDataUrl: string;
  };
  smartFiltersMaskPatch?: {
    surfaceId: string;
    surfaceVersion: number;
    thumbnailUrl?: string;
    imageDataUrl: string;
  };
}

export function applyHydratedPatchesToLayerList(
  layers: Layer[],
  patches: ReadonlyMap<string, HydratedLayerHistoryPatch>
): Layer[] {
  if (patches.size === 0) return layers;
  let changed = false;
  const next = layers.map(layer => {
    const patch = patches.get(layer.id);
    if (!patch) return layer;

    let layerChanged = false;
    let updated: Layer = layer;

    if (patch.surfaceId && !layer.surfaceId) {
      updated = {
        ...updated,
        surfaceId: patch.surfaceId,
        surfaceVersion: patch.surfaceVersion ?? 0,
        surfaceWidth: patch.surfaceWidth ?? updated.surfaceWidth,
        surfaceHeight: patch.surfaceHeight ?? updated.surfaceHeight,
        thumbnailUrl: patch.thumbnailUrl ?? updated.thumbnailUrl,
        imageDataUrl: '',
        contentBounds:
          patch.contentBounds !== undefined ? patch.contentBounds : updated.contentBounds,
      };
      layerChanged = true;
    }

    if (
      patch.smartObjectOriginalImageDataUrl &&
      updated.smartObjectData &&
      !updated.smartObjectData.originalImageDataUrl
    ) {
      updated = {
        ...updated,
        smartObjectData: {
          ...updated.smartObjectData,
          originalImageDataUrl: patch.smartObjectOriginalImageDataUrl,
        },
      };
      layerChanged = true;
    }

    if (patch.maskPatch && updated.mask && !updated.mask.surfaceId) {
      updated = {
        ...updated,
        mask: {
          ...updated.mask,
          surfaceId: patch.maskPatch.surfaceId,
          surfaceVersion: patch.maskPatch.surfaceVersion,
          thumbnailUrl: patch.maskPatch.thumbnailUrl ?? updated.mask.thumbnailUrl,
          imageDataUrl: '',
        },
      };
      layerChanged = true;
    }

    if (patch.smartFiltersMaskPatch && updated.smartFiltersMask && !updated.smartFiltersMask.surfaceId) {
      updated = {
        ...updated,
        smartFiltersMask: {
          ...updated.smartFiltersMask,
          surfaceId: patch.smartFiltersMaskPatch.surfaceId,
          surfaceVersion: patch.smartFiltersMaskPatch.surfaceVersion,
          thumbnailUrl:
            patch.smartFiltersMaskPatch.thumbnailUrl ?? updated.smartFiltersMask.thumbnailUrl,
          imageDataUrl: '',
        },
      };
      layerChanged = true;
    }

    if (layerChanged) {
      changed = true;
      return updated;
    }
    return layer;
  });
  return changed ? next : layers;
}

export function clampHistorySteps(steps: number): number {
  if (!Number.isFinite(steps)) return 50;
  return Math.max(10, Math.min(300, Math.round(steps)));
}

export function clampHistoryMemoryBytes(bytes: number): number {
  if (!Number.isFinite(bytes)) return DEFAULT_HISTORY_MAX_MEMORY_BYTES;
  return Math.max(1024 * 1024, Math.min(2048 * 1024 * 1024, Math.round(bytes)));
}

/**
 * Computes a safe Undo/Redo delta RAM budget scaled by document resolution and device memory
 * so 4K/8K documents or 4GB tablets remain responsive without out-of-memory crashes.
 */
export function computeAdaptiveHistoryMemoryBudgetBytes(
  docWidth: number,
  docHeight: number,
  deviceMemoryGb?: number
): number {
  const megaPixels = Math.max(1, (Math.max(1, docWidth) * Math.max(1, docHeight)) / 1_000_000);
  let budgetMb = 512;
  if (typeof deviceMemoryGb === 'number' && Number.isFinite(deviceMemoryGb)) {
    if (deviceMemoryGb <= 2) budgetMb = 160;
    else if (deviceMemoryGb <= 4) budgetMb = 256;
    else if (deviceMemoryGb <= 8) budgetMb = 384;
    else budgetMb = 512;
  }
  if (megaPixels >= 30) {
    // 8K+ documents: keep history compact and compress idle tiles aggressively
    budgetMb = Math.min(budgetMb, 320);
  } else if (megaPixels >= 16) {
    budgetMb = Math.min(budgetMb, 384);
  }
  return clampHistoryMemoryBytes(budgetMb * 1024 * 1024);
}

function cloneVectorObject(obj: VectorObject): VectorObject {
  return {
    ...obj,
    points: obj.points
      ? obj.points.map(p => ({
          x: p.x,
          y: p.y,
          handleIn: p.handleIn ? { ...p.handleIn } : undefined,
          handleOut: p.handleOut ? { ...p.handleOut } : undefined,
        }))
      : undefined,
    strokeDash: obj.strokeDash ? [...obj.strokeDash] : undefined,
  };
}

export function cloneLayersLightweight(layers: Layer[]): Layer[] {
  return layers.map(l => ({
    ...l,
    contentBounds: l.contentBounds ? { ...l.contentBounds } : l.contentBounds,
    objects: l.objects ? l.objects.map(cloneVectorObject) : undefined,
    gradientData: l.gradientData ? structuredClone(l.gradientData) : undefined,
    technicalMapMeta: l.technicalMapMeta ? structuredClone(l.technicalMapMeta) : undefined,
    specialEffectMeta: l.specialEffectMeta ? structuredClone(l.specialEffectMeta) : undefined,
    colorProfileInfo: l.colorProfileInfo ? structuredClone(l.colorProfileInfo) : undefined,
    adjustmentData: l.adjustmentData ? structuredClone(l.adjustmentData) : undefined,
    smartObjectData: l.smartObjectData
      ? {
          ...l.smartObjectData,
          originalObjects: l.smartObjectData.originalObjects
            ? l.smartObjectData.originalObjects.map(cloneVectorObject)
            : undefined,
          originalGradientData: l.smartObjectData.originalGradientData
            ? structuredClone(l.smartObjectData.originalGradientData)
            : undefined,
          originalAdjustmentData: l.smartObjectData.originalAdjustmentData
            ? structuredClone(l.smartObjectData.originalAdjustmentData)
            : undefined,
        }
      : undefined,
    smartFilters: l.smartFilters
      ? l.smartFilters.map(f => ({
          ...f,
          data: structuredClone(f.data),
        }))
      : undefined,
    smartFiltersMask: l.smartFiltersMask ? { ...l.smartFiltersMask } : undefined,
    mask: l.mask ? { ...l.mask } : undefined,
    layerStyles: l.layerStyles ? cloneLayerStyles(l.layerStyles) : undefined,
  }));
}

function areDeepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!areDeepEqual(a[i], b[i])) return false;
    }
    return true;
  }

  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA).filter(k => objA[k] !== undefined);
  const keysB = Object.keys(objB).filter(k => objB[k] !== undefined);
  if (keysA.length !== keysB.length) return false;

  for (const key of keysA) {
    if (!Object.prototype.hasOwnProperty.call(objB, key)) return false;
    if (!areDeepEqual(objA[key], objB[key])) return false;
  }
  return true;
}

function cloneSelectionSnapshot(
  sel?: SerializedSelectionSnapshot | null
): SerializedSelectionSnapshot | null | undefined {
  if (sel === undefined) return undefined;
  if (sel === null) return null;
  return {
    surfaceId: sel.surfaceId,
    hasSelection: sel.hasSelection,
    bounds: sel.bounds ? { ...sel.bounds } : null,
  };
}

function areSelectionsEqual(
  a?: SerializedSelectionSnapshot | null,
  b?: SerializedSelectionSnapshot | null
): boolean {
  if (a === b) return true;
  if (!a && !b) return true;
  if (!a || !b) return false;
  if (a.surfaceId !== b.surfaceId || a.hasSelection !== b.hasSelection) return false;
  if (!a.bounds && !b.bounds) return true;
  if (!a.bounds || !b.bounds) return false;
  return (
    a.bounds.x === b.bounds.x &&
    a.bounds.y === b.bounds.y &&
    a.bounds.width === b.bounds.width &&
    a.bounds.height === b.bounds.height
  );
}

function cloneSnapshot(
  doc: DocumentSettings,
  layers: Layer[],
  deltas?: TileSurfaceDelta[],
  selection?: SerializedSelectionSnapshot | null
): HistorySnapshot {
  return {
    doc: {
      ...doc,
      guides: cloneGuides(doc.guides),
    },
    layers: cloneLayersLightweight(layers),
    deltas,
    selection: cloneSelectionSnapshot(selection),
  };
}

function areLayersMetadataEqual(a: Layer[], b: Layer[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const la = a[i];
    const lb = b[i];
    if (la === lb) continue;
    if (
      la.id !== lb.id ||
      la.name !== lb.name ||
      la.type !== lb.type ||
      la.visible !== lb.visible ||
      la.locked !== lb.locked ||
      la.opacity !== lb.opacity ||
      la.blendMode !== lb.blendMode ||
      la.parentId !== lb.parentId ||
      la.collapsed !== lb.collapsed ||
      la.folderColor !== lb.folderColor ||
      Boolean(la.clippingMask) !== Boolean(lb.clippingMask) ||
      la.x !== lb.x ||
      la.y !== lb.y ||
      la.width !== lb.width ||
      la.height !== lb.height ||
      la.rotation !== lb.rotation ||
      la.scaleX !== lb.scaleX ||
      la.scaleY !== lb.scaleY ||
      la.surfaceId !== lb.surfaceId ||
      la.surfaceVersion !== lb.surfaceVersion ||
      la.surfaceWidth !== lb.surfaceWidth ||
      la.surfaceHeight !== lb.surfaceHeight ||
      la.imageDataUrl !== lb.imageDataUrl ||
      la.svgDataUrl !== lb.svgDataUrl ||
      la.smartFiltersEnabled !== lb.smartFiltersEnabled ||
      la.smartFiltersCollapsed !== lb.smartFiltersCollapsed
    ) {
      return false;
    }
    if (!areDeepEqual(la.objects, lb.objects)) return false;
    if (!areDeepEqual(la.gradientData, lb.gradientData)) return false;
    if (!areDeepEqual(la.technicalMapMeta, lb.technicalMapMeta)) return false;
    if (!areDeepEqual(la.specialEffectMeta, lb.specialEffectMeta)) return false;
    if (!areDeepEqual(la.colorProfileInfo, lb.colorProfileInfo)) return false;
    if (!areDeepEqual(la.adjustmentData, lb.adjustmentData)) return false;
    if (!areDeepEqual(la.smartObjectData, lb.smartObjectData)) return false;
    if (!areDeepEqual(la.smartTransform, lb.smartTransform)) return false;
    if (!areDeepEqual(la.smartFilters, lb.smartFilters)) return false;
    if (!areDeepEqual(la.smartFiltersMask, lb.smartFiltersMask)) return false;
    if (!areDeepEqual(la.mask, lb.mask)) return false;
    if (!areDeepEqual(la.layerStyles, lb.layerStyles)) return false;
    if (!areDeepEqual(la.contentBounds, lb.contentBounds)) return false;
  }
  return true;
}

function areDocsEqual(a: DocumentSettings, b: DocumentSettings): boolean {
  if (a === b) return true;
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.mode === b.mode &&
    a.width === b.width &&
    a.height === b.height &&
    a.unit === b.unit &&
    a.dpi === b.dpi &&
    a.backgroundColor === b.backgroundColor &&
    a.colorSpace === b.colorSpace &&
    a.workingProfile === b.workingProfile &&
    a.workingProfileName === b.workingProfileName &&
    a.workingCustomIccBase64 === b.workingCustomIccBase64 &&
    areDeepEqual(a.guides, b.guides)
  );
}

/**
 * Replays tile-level forward/backward deltas across any transition [fromIndex -> toIndex]
 * (works identically for single Undo/Redo and arbitrary multi-step History Panel jumps).
 */
export function applyHistoryTileTransition(
  fromIndex: number,
  toIndex: number,
  stack: HistorySnapshot[],
  store: SurfaceStore
): void {
  if (fromIndex === toIndex) return;
  if (toIndex < fromIndex) {
    for (let i = fromIndex; i > toIndex; i--) {
      const stepDeltas = stack[i]?.deltas;
      if (!stepDeltas) continue;
      for (let j = stepDeltas.length - 1; j >= 0; j--) {
        const d = stepDeltas[j];
        store.get(d.surfaceId)?.applyDeltaBackward(d);
        for (const change of d.technicalMaps?.slice().reverse() ?? []) {
          technicalMapStore.replay(change, 'before');
        }
      }
    }
  } else {
    for (let i = fromIndex + 1; i <= toIndex; i++) {
      const stepDeltas = stack[i]?.deltas;
      if (!stepDeltas) continue;
      for (let j = 0; j < stepDeltas.length; j++) {
        const d = stepDeltas[j];
        store.get(d.surfaceId)?.applyDeltaForward(d);
        for (const change of d.technicalMaps ?? []) technicalMapStore.replay(change, 'after');
      }
    }
  }
}

export function collectReachableSurfaceIds(
  state: HistoryMachineState,
  liveLayers: Layer[],
  extraIds?: Iterable<string>
): Set<string> {
  const ids = new Set<string>();
  const scanLayers = (layers: Layer[]) => {
    for (const l of layers) {
      const source = l.transformSource;
      if (source?.surfaceId) ids.add(source.surfaceId);
      if (source?.mask?.surfaceId) ids.add(source.mask.surfaceId);
      if (source?.smartFiltersMask?.surfaceId) ids.add(source.smartFiltersMask.surfaceId);
      if (l.surfaceId) ids.add(l.surfaceId);
      if (l.mask?.surfaceId) ids.add(l.mask.surfaceId);
      if (l.smartFiltersMask?.surfaceId) ids.add(l.smartFiltersMask.surfaceId);
    }
  };
  scanLayers(liveLayers);
  if (extraIds) {
    for (const id of extraIds) {
      if (id) ids.add(id);
    }
  }
  for (const snap of state.stack) {
    scanLayers(snap.layers);
    if (snap.selection?.surfaceId) ids.add(snap.selection.surfaceId);
    if (snap.deltas) {
      for (const d of snap.deltas) {
        ids.add(d.surfaceId);
      }
    }
  }
  return ids;
}

export function computeSnapshotDeltaMemoryBytes(
  stack: HistorySnapshot[]
): number {
  const seenUncompressed = new Set<Uint8ClampedArray>();
  const seenNative = new Set<Uint16Array | Float32Array>();
  let bytes = 0;
  for (const snap of stack) {
    if (!snap.deltas) continue;
    for (const d of snap.deltas) {
      for (const change of d.nativeChanges ?? []) {
        for (const data of [change.before, change.after]) {
          if (!data || seenNative.has(data)) continue;
          seenNative.add(data);
          bytes += data.byteLength;
        }
      }
      for (const change of d.technicalMaps ?? []) {
        if (change.kind === 'samples') {
          for (const tile of change.tiles) {
            bytes += tile.indices.byteLength + tile.before.byteLength + tile.after.byteLength;
          }
        } else {
          for (const data of [change.before?.u16, change.after?.u16]) {
            if (!data || seenNative.has(data)) continue;
            seenNative.add(data);
            bytes += data.byteLength;
          }
        }
      }
      for (const [, b] of d.beforeTiles) {
        if (b && !seenUncompressed.has(b)) {
          seenUncompressed.add(b);
          bytes += b.byteLength;
        }
      }
      for (const [, a] of d.afterTiles) {
        if (a && !seenUncompressed.has(a)) {
          seenUncompressed.add(a);
          bytes += a.byteLength;
        }
      }
      if (d.clearedTilesBefore) {
        for (const [, c] of d.clearedTilesBefore) {
          if (c && !seenUncompressed.has(c)) {
            seenUncompressed.add(c);
            bytes += c.byteLength;
          }
        }
      }
      if (d.compressedBeforeTiles) {
        for (const c of d.compressedBeforeTiles) bytes += c.packed.byteLength;
      }
      if (d.compressedAfterTiles) {
        for (const c of d.compressedAfterTiles) bytes += c.packed.byteLength;
      }
      if (d.compressedClearedTilesBefore) {
        for (const c of d.compressedClearedTilesBefore) bytes += c.packed.byteLength;
      }
    }
  }
  return bytes;
}

export function getHistoryDeltaMemoryBytes(state: HistoryMachineState): number {
  return computeSnapshotDeltaMemoryBytes(state.stack);
}

export function createInitialHistoryState(
  initialDoc: DocumentSettings,
  initialLayers: Layer[],
  maxSteps: number = 50,
  entryName: string = 'Documento Creado',
  maxMemoryBytes: number = DEFAULT_HISTORY_MAX_MEMORY_BYTES
): HistoryMachineState {
  return {
    entries: [{ id: 'h_0', name: entryName, timestamp: new Date() }],
    stack: [cloneSnapshot(initialDoc, initialLayers)],
    index: 0,
    maxSteps: clampHistorySteps(maxSteps),
    maxMemoryBytes: clampHistoryMemoryBytes(maxMemoryBytes),
    hasUnsavedChanges: false,
    mutationVersion: 0,
  };
}

function enforceHistoryLimits(
  stack: HistorySnapshot[],
  entries: HistoryEntry[],
  index: number,
  maxSteps: number,
  maxMemoryBytes: number
): number {
  let nextIndex = index;
  while (stack.length > maxSteps && stack.length > 1) {
    stack.shift();
    entries.shift();
    nextIndex = Math.max(0, nextIndex - 1);
  }
  // Keep at least 2 entries (base + latest) unless single delta exceeds budget by itself
  while (stack.length > 2 && computeSnapshotDeltaMemoryBytes(stack) > maxMemoryBytes) {
    stack.shift();
    entries.shift();
    nextIndex = Math.max(0, nextIndex - 1);
  }
  return Math.min(nextIndex, stack.length - 1);
}

export function historyReducer(
  state: HistoryMachineState,
  action: HistoryMachineAction
): HistoryMachineState {
  switch (action.type) {
    case 'PUSH': {
      const currentSnapshot = selectCurrentHistorySnapshot(state);
      const hasTileDeltas = Boolean(action.deltas && action.deltas.length > 0);
      if (
        !hasTileDeltas &&
        currentSnapshot &&
        areDocsEqual(currentSnapshot.doc, action.doc) &&
        areLayersMetadataEqual(currentSnapshot.layers, action.layers) &&
        areSelectionsEqual(currentSnapshot.selection, action.selection)
      ) {
        return state;
      }

      const nextSnapshot = cloneSnapshot(
        action.doc,
        action.layers,
        action.deltas,
        action.selection
      );
      const nextStack = state.stack.slice(0, state.index + 1);
      const nextEntries = state.entries.slice(0, state.index + 1);

      nextStack.push(nextSnapshot);
      nextEntries.push({
        id: `h_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: action.actionName,
        timestamp: action.timestamp ?? new Date(),
      });

      const nextIndex = enforceHistoryLimits(
        nextStack,
        nextEntries,
        nextStack.length - 1,
        state.maxSteps,
        state.maxMemoryBytes ?? DEFAULT_HISTORY_MAX_MEMORY_BYTES
      );

      return {
        ...state,
        stack: nextStack,
        entries: nextEntries,
        index: nextIndex,
        savedEntryId: state.hasUnsavedChanges ? state.savedEntryId : state.entries[state.index].id,
        hasUnsavedChanges: true,
        mutationVersion: (state.mutationVersion ?? 0) + 1,
      };
    }

    case 'UNDO':
    case 'REDO':
    case 'JUMP': {
      const index = action.type === 'JUMP' ? action.index : state.index + (action.type === 'UNDO' ? -1 : 1);
      if (index < 0 || index >= state.stack.length || index === state.index) return state;
      // An index can be reused after branching or trimming history.
      return {
        ...state,
        index,
        hasUnsavedChanges: state.entries[index].id !== state.savedEntryId,
        mutationVersion: (state.mutationVersion ?? 0) + 1,
      };
    }

    case 'RESET': {
      return {
        ...state,
        entries: [
          {
            id: `h_init_${Date.now()}`,
            name: action.entryName,
            timestamp: action.timestamp ?? new Date(),
          },
        ],
        stack: [cloneSnapshot(action.doc, action.layers, undefined, action.selection)],
        index: 0,
        savedEntryId: undefined,
        hasUnsavedChanges: action.hasUnsavedChanges ?? false,
        mutationVersion: (state.mutationVersion ?? 0) + 1,
      };
    }

    case 'SET_MAX_STEPS': {
      const clamped = clampHistorySteps(action.maxSteps);
      const nextStack = [...state.stack];
      const nextEntries = [...state.entries];
      const nextIndex = enforceHistoryLimits(
        nextStack,
        nextEntries,
        state.index,
        clamped,
        state.maxMemoryBytes ?? DEFAULT_HISTORY_MAX_MEMORY_BYTES
      );

      return {
        ...state,
        maxSteps: clamped,
        stack: nextStack,
        entries: nextEntries,
        index: nextIndex,
      };
    }

    case 'SET_MAX_MEMORY_BYTES': {
      const clampedBytes = clampHistoryMemoryBytes(action.maxMemoryBytes);
      const nextStack = [...state.stack];
      const nextEntries = [...state.entries];
      const nextIndex = enforceHistoryLimits(
        nextStack,
        nextEntries,
        state.index,
        state.maxSteps,
        clampedBytes
      );

      return {
        ...state,
        maxMemoryBytes: clampedBytes,
        stack: nextStack,
        entries: nextEntries,
        index: nextIndex,
      };
    }

    case 'ANNOTATIONS_CHANGED':
      // Annotations belong to the document across undo/redo. No old step can mark them saved.
      return {...state,savedEntryId:undefined,hasUnsavedChanges:true,mutationVersion:state.mutationVersion+1};
    case 'MARK_SAVED': {
      if (
        action.ifMutationVersion !== undefined &&
        action.ifMutationVersion !== (state.mutationVersion ?? 0)
      ) {
        // A different revision has reached disk. The old checkpoint is stale.
        return { ...state, savedEntryId: undefined, hasUnsavedChanges: true };
      }
      return {
        ...state,
        savedEntryId: state.entries[state.index].id,
        hasUnsavedChanges: false,
      };
    }

    case 'RESTORE_TAB_STATE': {
      return {
        ...action.state,
        mutationVersion: action.state.mutationVersion ?? 0,
      };
    }

    case 'PATCH_HYDRATED_LAYERS': {
      if (action.patches.size === 0) return state;
      let anyChanged = false;
      const nextStack = state.stack.map(snapshot => {
        const nextLayers = applyHydratedPatchesToLayerList(snapshot.layers, action.patches);
        if (nextLayers === snapshot.layers) return snapshot;
        anyChanged = true;
        return {
          ...snapshot,
          layers: nextLayers,
        };
      });
      if (!anyChanged) return state;
      return {
        ...state,
        stack: nextStack,
      };
    }

    default:
      return state;
  }
}

export function selectCurrentHistorySnapshot(state: HistoryMachineState): HistorySnapshot {
  const safeIdx = Math.max(0, Math.min(state.index, state.stack.length - 1));
  return state.stack[safeIdx];
}

export function selectCanUndo(state: HistoryMachineState): boolean {
  return state.index > 0;
}

export function selectCanRedo(state: HistoryMachineState): boolean {
  return state.index < state.stack.length - 1;
}
