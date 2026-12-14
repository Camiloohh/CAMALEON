import { ToolType } from '../types/editor';
import { isPenDraftingTool, isPenTool } from '../constants/shortcuts';

export type CanvasInteractionKind =
  | 'idle'
  | 'panning'
  | 'brushing'
  | 'eyedropper'
  | 'shaping'
  | 'pen-building'
  | 'dragging-node'
  | 'transforming'
  | 'rotating'
  | 'cropping'
  | 'dragging-mirror-axis'
  | 'dragging-guide'
  | 'dragging-gradient'
  | 'editing-text';

export interface CanvasInteractionFlags {
  isPanning: boolean;
  isDrawing: boolean;
  isEyedropperSampling?: boolean;
  hasShapeDrag: boolean;
  penPointsCount: number;
  isPenDraggingHandle: boolean;
  hasDraggingNode: boolean;
  hasTransformDrag: boolean;
  hasRotateDrag: boolean;
  hasCropDrag: boolean;
  isDraggingMirrorAxis: boolean;
  isDraggingGuide?: boolean;
  hasGradientDrag?: boolean;
  isEditingText: boolean;
}

/**
 * Canonical single-source-of-truth derivation of the active Canvas interaction state.
 * Exposes predictable `data-interaction` semantics for UX, DX, and automated AX inspection.
 */
export function resolveCanvasInteraction(flags: CanvasInteractionFlags): CanvasInteractionKind {
  if (flags.isPanning) return 'panning';
  if (flags.isDrawing) return 'brushing';
  if (flags.isEyedropperSampling) return 'eyedropper';
  if (flags.hasRotateDrag) return 'rotating';
  if (flags.hasTransformDrag) return 'transforming';
  if (flags.hasCropDrag) return 'cropping';
  if (flags.isDraggingMirrorAxis) return 'dragging-mirror-axis';
  if (flags.isDraggingGuide) return 'dragging-guide';
  if (flags.hasGradientDrag) return 'dragging-gradient';
  if (flags.hasDraggingNode) return 'dragging-node';
  if (flags.hasShapeDrag) return 'shaping';
  if (flags.penPointsCount > 0 || flags.isPenDraggingHandle) return 'pen-building';
  if (flags.isEditingText) return 'editing-text';
  return 'idle';
}

/**
 * Returns true for any pointer-drag interaction that must attach a global window mouseup listener
 * so releasing the mouse outside the canvas/viewport never leaves a stuck drag state.
 */
export function needsWindowMouseUpCapture(flags: CanvasInteractionFlags): boolean {
  return (
    flags.isPanning ||
    flags.isDrawing ||
    Boolean(flags.isEyedropperSampling) ||
    flags.hasShapeDrag ||
    flags.isPenDraggingHandle ||
    flags.hasDraggingNode ||
    flags.hasTransformDrag ||
    flags.hasRotateDrag ||
    flags.hasCropDrag ||
    flags.isDraggingMirrorAxis ||
    Boolean(flags.isDraggingGuide) ||
    Boolean(flags.hasGradientDrag)
  );
}

export type EscapeCancellationTarget =
  | 'none'
  | 'editing-text'
  | 'transforming'
  | 'rotating'
  | 'cropping'
  | 'dragging-mirror-axis'
  | 'dragging-guide'
  | 'dragging-gradient'
  | 'dragging-node'
  | 'shaping'
  | 'pen-building';

/**
 * Deterministic priority order for cancelling an in-progress canvas interaction on Escape.
 */
export function getEscapeCancellationTarget(
  flags: CanvasInteractionFlags
): EscapeCancellationTarget {
  if (flags.isEditingText) return 'editing-text';
  if (flags.hasTransformDrag) return 'transforming';
  if (flags.hasRotateDrag) return 'rotating';
  if (flags.hasCropDrag) return 'cropping';
  if (flags.isDraggingMirrorAxis) return 'dragging-mirror-axis';
  if (flags.isDraggingGuide) return 'dragging-guide';
  if (flags.hasGradientDrag) return 'dragging-gradient';
  if (flags.hasDraggingNode) return 'dragging-node';
  if (flags.hasShapeDrag) return 'shaping';
  if (flags.penPointsCount > 0 || flags.isPenDraggingHandle) return 'pen-building';
  return 'none';
}

export interface ToolSwitchCleanup {
  clearShapeDrag: boolean;
  clearPenPath: boolean;
  clearNodeDrag: boolean;
  clearNodeSelection: boolean;
  clearCropDrag: boolean;
  clearTextEdit: boolean;
  clearTransformDrag: boolean;
  clearRotateDrag: boolean;
  clearGradientDrag: boolean;
}

/**
 * Computes which transient tool gestures must terminate cleanly when switching tools.
 */
export function resolveToolSwitchCleanup(
  prevTool: ToolType,
  nextTool: ToolType
): ToolSwitchCleanup {
  const changed = prevTool !== nextTool;
  const keepsNodeSelection =
    nextTool === 'direct-select' ||
    nextTool === 'pen-add-point' ||
    nextTool === 'pen-delete-point' ||
    nextTool === 'pen-convert-point';
  const keepsPenDraft =
    nextTool === 'pen' || nextTool === 'pen-curvature' || nextTool === 'pen-freeform';
  return {
    clearShapeDrag: changed && nextTool !== 'shape',
    clearPenPath: changed && !keepsPenDraft,
    clearNodeDrag: changed && !keepsNodeSelection,
    clearNodeSelection: changed && !keepsNodeSelection,
    clearCropDrag: changed && nextTool !== 'crop',
    clearTextEdit: changed && nextTool !== 'text',
    clearTransformDrag: changed && nextTool !== 'select',
    clearRotateDrag: changed && nextTool !== 'select',
    clearGradientDrag: changed && nextTool !== 'gradient',
  };
}
void isPenDraftingTool;
void isPenTool;

export type BrushCursorMode = 'circle' | 'crosshair' | 'default';

export function isPaintTool(tool: ToolType): boolean {
  return (
    tool === 'brush' ||
    tool === 'eraser' ||
    tool === 'clone-stamp' ||
    tool === 'healing-brush' ||
    tool === 'fill'
  );
}

export function resolveBrushCursorMode(params: {
  activeTool: ToolType;
  capsLockActive: boolean;
  isPanning: boolean;
  isSpacePressed: boolean;
  isAltPressed?: boolean;
  isDrawing?: boolean;
  isLayerLocked?: boolean;
}): BrushCursorMode {
  if (
    params.activeTool !== 'brush' &&
    params.activeTool !== 'eraser' &&
    params.activeTool !== 'select-brush' &&
    params.activeTool !== 'clone-stamp' &&
    params.activeTool !== 'healing-brush'
  ) {
    return 'default';
  }
  if (params.isPanning || params.isSpacePressed) {
    return 'default';
  }
  if (params.isLayerLocked && isPaintTool(params.activeTool)) {
    return 'default';
  }
  if (params.activeTool === 'brush' && params.isAltPressed && !params.isDrawing) {
    return 'default';
  }
  if (
    (params.activeTool === 'clone-stamp' || params.activeTool === 'healing-brush') &&
    params.isAltPressed &&
    !params.isDrawing
  ) {
    return 'crosshair';
  }
  return params.capsLockActive ? 'crosshair' : 'circle';
}

export type EyedropperCursorMode = 'pipette' | 'target' | 'none';

/**
 * Resolves the custom Eyedropper cursor mode:
 * - Active when tool is 'eyedropper', or temporarily while holding Alt with 'brush' (when not mid-stroke)
 * - CapsLock toggles between the default pipette icon and the precision target reticle ("puntero de mira")
 */
export function resolveEyedropperCursorMode(params: {
  activeTool: ToolType;
  isAltPressed: boolean;
  isDrawing: boolean;
  capsLockActive: boolean;
  isPanning: boolean;
  isSpacePressed: boolean;
}): EyedropperCursorMode {
  if (params.isPanning || params.isSpacePressed) {
    return 'none';
  }
  const isEyedropper =
    params.activeTool === 'eyedropper' ||
    (params.activeTool === 'brush' && params.isAltPressed && !params.isDrawing);
  if (!isEyedropper) {
    return 'none';
  }
  return params.capsLockActive ? 'target' : 'pipette';
}

/**
 * Computes the CSS inverse scale factor for canvas overlay handles (scale, rotation, pivot, crop)
 * so UI controls keep a comfortable, readable screen-space size even when zoomed out on 4K/8K documents.
 */
export function computeHandleInverseScale(zoom: number): number {
  const safeZoom = Math.max(0.05, zoom);
  return Math.max(0.65, Math.min(12, 1 / safeZoom));
}

