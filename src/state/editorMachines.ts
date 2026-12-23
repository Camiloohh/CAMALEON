import { DocumentPreset, FreeTransformState, Layer, ModifySelectionKind, ToolType } from '../types/editor';
import type { ProjectRecoverySnapshot } from '../utils/projectRecovery';
import type { LocalFileHandle } from '../utils/localFileAccess';

export type ActiveModalState =
  | { type: 'none' }
  | { type: 'new-doc'; preset?: DocumentPreset; image?: File }
  | { type: 'save-as'; afterSave?: () => void }
  | {
      type: 'recovery';
      snapshot: ProjectRecoverySnapshot;
      additionalSnapshots?: ProjectRecoverySnapshot[];
    }
  | {
      type: 'unsaved-changes-confirm';
      pendingAction: 'new-doc' | 'open-project' | 'close-tab';
      pendingFile?: File;
      pendingHandle?: LocalFileHandle | null;
      pendingTabId?: string;
    }
  | { type: 'export' }
  | { type: 'pbr-batch-export' }
  | { type: 'curves' }
  | { type: 'research' }
  | { type: 'settings' }
  | { type: 'fonts' }
  | { type: 'snap-settings' }
  | { type: 'palette-customizer' }
  | { type: 'modify-selection'; initialOp: ModifySelectionKind }
  | { type: 'save-selection' }
  | { type: 'load-selection' }
  | { type: 'mask-selection-confirm'; layerId: string; layerName: string }
  | { type: 'rasterize-confirm'; layerId: string; layerName: string; layerType: string }
  | { type: 'apply-mask-confirm'; layerId: string; layerName: string }
  | { type: 'image-size' }
  | { type: 'canvas-size' }
  | {
      type: 'raster-adj-confirm';
      layerId: string;
      layerName: string;
      layerType: Layer['type'];
      adjustmentType: import('../types/adjustments').PixelAdjustmentType;
    }
  | {
      type: 'filter-confirm';
      layerId: string;
      layerName: string;
      layerType: Layer['type'];
      filterType: import('../filters/types').ProfessionalFilterType;
    }
  | { type: 'camera-raw'; layerId: string; filterId?: string }
  | { type: 'smart-object-edit'; layerId: string }
  | { type: 'layer-styles'; layerId: string }
  | { type: 'color-settings' }
  | { type: 'assign-profile' }
  | { type: 'convert-profile' }
  | { type: 'soft-proof' }
  | {
      type: 'profile-mismatch';
      samples?: import('../engine/highPrecision').Samples;
      file: File;
      dataUrl: string;
      rgba: Uint8ClampedArray;
      nativeW: number;
      nativeH: number;
      metadata: import('../utils/imageColorManagement').EncodedImageColorMetadata;
      detectedProfileId: string;
      detectedProfileName: string;
      targetProfileName: string;
      isMissingProfile: boolean;
      cicpSummary?: string;
      dropDocPos?: { x: number; y: number } | null;
      staggerIndex?: number;
    }
  | { type: 'plugins-manager' }
  | { type: 'macros-batch' }
  | { type: 'pbr-3d-preview' }
  | { type: 'plugin-filter-run'; pluginId: string; filterId: string }
  | { type: 'plugin-panel-run'; pluginId: string; panelId: string };

export type LayerEditTarget = 'layer' | 'mask' | 'filter-mask';
export type MaskViewMode = 'normal' | 'grayscale-preview';

export function resolveEffectiveEditTarget(
  target: LayerEditTarget,
  activeLayer: Layer | undefined | null
): LayerEditTarget {
  if (!activeLayer) return 'layer';
  if (target === 'filter-mask') {
    return activeLayer.type === 'smart_object' && Boolean(activeLayer.smartFiltersMask)
      ? 'filter-mask'
      : 'layer';
  }
  if (target === 'mask') {
    return activeLayer.mask ? 'mask' : 'layer';
  }
  return 'layer';
}

export type DeleteShortcutAction =
  | 'none'
  | 'delete-selection-pixels'
  | 'delete-layer-mask'
  | 'delete-filter-mask'
  | 'delete-vector-object'
  | 'delete-layers';

export function resolveDeleteShortcutAction(params: {
  hasSelection: boolean;
  activeLayer: Layer | undefined | null;
  activeEditTarget: LayerEditTarget;
  selectedVectorObjectId: string | null;
  selectedLayerIds: string[];
}): DeleteShortcutAction {
  const effectiveTarget = resolveEffectiveEditTarget(params.activeEditTarget, params.activeLayer);
  if (effectiveTarget === 'mask' && params.activeLayer?.mask) {
    return 'delete-layer-mask';
  }
  if (effectiveTarget === 'filter-mask' && params.activeLayer?.smartFiltersMask) {
    return 'delete-filter-mask';
  }
  if (params.hasSelection && params.activeLayer?.type === 'raster') {
    return 'delete-selection-pixels';
  }
  if (params.selectedVectorObjectId) {
    return 'delete-vector-object';
  }
  if (params.selectedLayerIds.length > 0) {
    return 'delete-layers';
  }
  return 'none';
}

export function canLayerHaveMask(layer: Layer | undefined | null): boolean {
  if (!layer) return false;
  return [
    'raster',
    'shape',
    'vector',
    'text',
    'smart_object',
    'adjustment',
    'gradient',
    'group',
    'empty',
  ].includes(layer.type);
}

export type ModalAction =
  | { type: 'OPEN_MODAL'; modal: Exclude<ActiveModalState, { type: 'none' }> }
  | { type: 'CLOSE_MODAL' };

export const INITIAL_MODAL_STATE: ActiveModalState = { type: 'none' };

export function modalReducer(state: ActiveModalState, action: ModalAction): ActiveModalState {
  switch (action.type) {
    case 'OPEN_MODAL':
      return action.modal;
    case 'CLOSE_MODAL':
      return state.type === 'none' ? state : INITIAL_MODAL_STATE;
    default:
      return state;
  }
}

export function isModalOpen(modal: ActiveModalState): boolean {
  return modal.type !== 'none';
}

export function isEditableElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  const tag = (el.tagName || '').toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || Boolean(el.isContentEditable);
}

/**
 * Returns true if the target is a text-entry control where native Ctrl+Z should apply
 * rather than document-level Undo/Redo. Non-text controls (range sliders, color pickers,
 * checkboxes, selects) pass through to document Undo/Redo.
 */
export function isTextTypingElement(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; type?: string; isContentEditable?: boolean };
  if (el.isContentEditable) return true;
  const tag = (el.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    const inputType = (el.type || 'text').toLowerCase();
    return ['text', 'search', 'email', 'url', 'password', 'tel'].includes(inputType);
  }
  return false;
}

// Window capture listeners run before the menu can consume Escape, Enter or Delete.
export function isEditorMenuKey(event: KeyboardEvent): boolean {
  if (event.ctrlKey || event.metaKey || event.altKey || !(event.target instanceof Element)) return false;
  const menu = event.target.closest('[data-editor-menu]');
  return !!menu && (menu.getAttribute('data-editor-menu') === 'open' || event.key === 'Enter' || event.key === ' ');
}

/**
 * Prevents global tool & canvas hotkeys from executing while a modal dialog is open
 * or while the user is typing inside an editable form control.
 */
export function shouldHandleCanvasShortcut(
  modal: ActiveModalState,
  target: EventTarget | null
): boolean {
  if (isModalOpen(modal)) return false;
  if (isEditableElement(target)) return false;
  return true;
}

/**
 * Allows document Undo/Redo (Ctrl+Z / Ctrl+Y) even when focus is on a range slider,
 * color picker, checkbox, select, or number spinner — blocking only when a modal is open
 * or when typing inside a free-form text field.
 */
export function shouldHandleUndoRedoShortcut(
  modal: ActiveModalState,
  target: EventTarget | null
): boolean {
  if (isModalOpen(modal)) return false;
  if (isTextTypingElement(target)) return false;
  return true;
}

/**
 * Determines if an active Free Transform session should be cancelled when changing tools.
 * Switching away from 'select' cancels Free Transform cleanly rather than leaving stale handles.
 */
export function shouldFreeTransformCancelOnToolChange(
  freeTransform: FreeTransformState | null,
  nextTool: ToolType
): boolean {
  if (!freeTransform?.active) return false;
  return nextTool !== 'select';
}

/**
 * Ensures Free Transform never stays open pointing at a deleted, hidden, locked, or missing layer/object.
 */
export function sanitizeFreeTransformForLayers(
  freeTransform: FreeTransformState | null,
  layers: Layer[],
  activeLayerId: string
): FreeTransformState | null {
  if (!freeTransform || !freeTransform.active) return null;

  const targetLayer =
    freeTransform.targetType === 'layer' ||
    freeTransform.targetType === 'mask' ||
    freeTransform.targetType === 'filter-mask' ||
    freeTransform.targetType === 'selection-content'
      ? layers.find(l => l.id === freeTransform.targetId)
      : layers.find(l => l.id === activeLayerId);

  if (!targetLayer || targetLayer.id !== activeLayerId || !targetLayer.visible || targetLayer.locked) return null;
  if (targetLayer.parentId) {
    const parent = layers.find(l => l.id === targetLayer.parentId);
    if (parent && !parent.visible) return null;
  }

  if (freeTransform.targetType === 'mask' && !targetLayer.mask) {
    return null;
  }
  if (freeTransform.targetType === 'filter-mask' && !targetLayer.smartFiltersMask) {
    return null;
  }

  if (freeTransform.targetType === 'vector') {
    const hasObj = Boolean(targetLayer.objects?.some(o => o.id === freeTransform.targetId));
    if (!hasObj) return null;
  }

  return freeTransform;
}
