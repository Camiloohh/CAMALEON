/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useRef, useState } from 'react';
import {
  FreeTransformState,
  KeyboardShortcutsConfig,
  Layer,
  PenToolType,
  SelectionClipboard,
  SelectionState,
  SelectionToolSettings,
  ToolType,
} from '../types/editor';
import {
  classifyDroppedFile,
  isMatchingInternalClipboardMarker,
  isSvgMarkupString,
} from '../utils/dropAndPasteHelpers';
import { ToolSettings } from '../components/ToolOptionsBar';
import { requestExternalZoom } from '../state/editorUiStore';
import { SnapConfig } from '../utils/snapping';
import {
  ActiveModalState,
  LayerEditTarget,
  MaskViewMode,
  isModalOpen,
  isEditorMenuKey,
  resolveDeleteShortcutAction,
  shouldHandleCanvasShortcut,
  shouldHandleUndoRedoShortcut,
} from '../state/editorMachines';
import {
  adjustBrushHardness,
  adjustBrushSize,
  loadKeyboardShortcuts,
  saveKeyboardShortcuts,
  supportsBrushSizeShortcuts,
} from '../constants/shortcuts';
import {
  isFreeTransformTriggerKey,
  shouldBlockBrowserCtrlShortcut,
} from '../utils/shortcutGuard';
import { AiDownloadPromptState } from './useSelectionAndAiController';

export interface UseGlobalWorkspaceShortcutsParams {
  homeVisible: boolean;
  selectionStateRef: React.MutableRefObject<SelectionState>;
  aiDownloadPrompt: AiDownloadPromptState | null;
  activeModal: ActiveModalState;
  activeTool: ToolType;
  activePenTool?: PenToolType;
  activeLayerId: string;
  layers: Layer[];
  activeEditTarget: LayerEditTarget;
  maskViewMode: MaskViewMode;
  selectedLayerIds: string[];
  selectedVectorObjectId: string | null;
  freeTransform: FreeTransformState | null;
  snapConfig: SnapConfig;
  closeModal: () => void;
  setMaskViewMode: React.Dispatch<React.SetStateAction<MaskViewMode>>;
  setToolSettings: React.Dispatch<React.SetStateAction<ToolSettings>>;
  setSelectionToolSettings: React.Dispatch<React.SetStateAction<SelectionToolSettings>>;
  handleCancelAiDownload: () => void;
  handleUndo: () => void;
  handleRedo: () => void;
  handleStartFreeTransform: () => void;
  handleCommitFreeTransform: () => void;
  handleCancelFreeTransform: () => void;
  handleSelectAll: () => void;
  handleDeselect: () => void;
  handleInvertSelection: () => void;
  handleCopySelection: () => Promise<void> | void;
  handleCutSelection: () => Promise<void> | void;
  handlePasteSelection: () => void;
  handleDeleteSelectionPixels: () => Promise<boolean> | void;
  handleNewDocument: () => void;
  handleOpenProjectDialog?: () => void;
  handleImportMultipleFiles?: (files: File[]) => Promise<void> | void;
  handleImportSvg?: (svgString: string) => void;
  selectionClipboardRef?: React.MutableRefObject<SelectionClipboard | null>;
  selectionClipboardIdRef?: React.MutableRefObject<string | null>;
  handleSaveProject: () => Promise<boolean>;
  handleSaveProjectAs: () => void;
  handleMergeLayers: () => Promise<void> | void;
  handleCycleCompositionGuide: () => void;
  handleGroupSelectedLayers: () => void;
  handleDuplicateSelectionOrLayer: () => Promise<void> | void;
  handleOpenCameraRaw: () => void;
  handleOpenCurvesModal: () => void;
  handleApplyFastFilter: (filterName: 'invert' | 'grayscale' | 'sepia' | 'blur' | 'sharpen') => void;
  handleUpdateSnapConfig: (partial: Partial<SnapConfig>) => void;
  fitDocumentToScreen: () => void;
  handleApplyCrop: () => void;
  handleCancelCrop: () => void;
  handleSwapMaskColors: () => void;
  handleResetMaskColors: () => void;
  handleDeleteVectorObject: (layerId: string, objId: string) => void;
  handleDeleteSelectedLayers: () => void;
  handleDeleteLayerMask?: (layerId: string) => void;
  handleDeleteFilterMask?: (layerId: string) => void;
  handleSelectTool: (nextTool: ToolType) => void;
  handleToggleFlipView: () => void;
  handleToggleFlipViewVertical: () => void;
  handleResetViewTransform: () => void;
  handleToggleMirror: () => void;
  onToggleClippingMask?: () => void;
}

export function useGlobalWorkspaceShortcuts(params: UseGlobalWorkspaceShortcutsParams) {
  const [shortcuts, setShortcuts] = useState<KeyboardShortcutsConfig>(loadKeyboardShortcuts);
  const latestRef = useRef<UseGlobalWorkspaceShortcutsParams>(params);
  latestRef.current = params;
  const shortcutsRef = useRef<KeyboardShortcutsConfig>(shortcuts);
  shortcutsRef.current = shortcuts;

  const handleSaveShortcuts = (newShortcuts: KeyboardShortcutsConfig) => {
    setShortcuts(newShortcuts);
    saveKeyboardShortcuts(newShortcuts);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const p = latestRef.current;
      const sc = shortcutsRef.current;
      const key = e.key.toLowerCase();

      if (p.aiDownloadPrompt) {
        if (key === 'escape' && !p.aiDownloadPrompt.isDownloading) {
          e.preventDefault();
          p.handleCancelAiDownload();
        }
        return;
      }
      if (isModalOpen(p.activeModal)) {
        if (
          key === 'escape' &&
          p.activeModal.type !== 'layer-styles' &&
          !e.defaultPrevented &&
          !document.querySelector('[role="listbox"]')
        ) {
          e.preventDefault();
          p.closeModal();
        }
        return;
      }

      if (
        e.defaultPrevented ||
        (window.__CAMALEON_OPEN_LASSO_ACTIVE__ &&
          (key === 'backspace' || key === 'escape' || key === 'enter'))
      ) {
        return;
      }

      if (p.homeVisible) return;
      const ctrlOrMeta = e.ctrlKey || e.metaKey;
      if (isEditorMenuKey(e)) return;
      if (ctrlOrMeta && shouldHandleUndoRedoShortcut(p.activeModal, e.target)) {
        if (p.freeTransform?.active && (key === sc.undo || key === sc.redo)) {
          e.preventDefault();
          p.handleCancelFreeTransform();
          return;
        }
        if (key === sc.undo) {
          e.preventDefault();
          if (e.shiftKey) p.handleRedo();
          else p.handleUndo();
          return;
        }
        if (key === sc.redo) {
          e.preventDefault();
          p.handleRedo();
          return;
        }
      }

      if (!shouldHandleCanvasShortcut(p.activeModal, e.target)) {
        return;
      }

      if (p.freeTransform?.active && e.target instanceof Element &&
          e.target.closest('[data-testid="free-transform-hud"]') && (key === 'enter' || key === ' ')) return;

      if (isFreeTransformTriggerKey(e, sc.transform)) {
        e.preventDefault();
        e.stopPropagation();
        if (e.repeat) return;
        if (p.freeTransform?.active) {
          p.handleCommitFreeTransform();
        } else {
          p.handleStartFreeTransform();
        }
        return;
      }

      if (ctrlOrMeta) {
        if (shouldBlockBrowserCtrlShortcut(key, e.shiftKey, e.code)) {
          e.preventDefault();
        }

        if (e.shiftKey && !e.altKey && key === 'a' && key !== sc.invertSelection) {
          e.preventDefault();
          if (!p.freeTransform?.active && !e.repeat) p.handleOpenCameraRaw();
          return;
        }
        if (e.shiftKey && key === sc.invertSelection) {
          e.preventDefault();
          p.handleInvertSelection();
          return;
        }
        if (!e.shiftKey && key === sc.selectAll) {
          e.preventDefault();
          p.handleSelectAll();
          return;
        }
        if (!e.shiftKey && key === sc.deselect) {
          e.preventDefault();
          p.handleDeselect();
          return;
        }
        if (!e.shiftKey && key === 'c') {
          e.preventDefault();
          void p.handleCopySelection();
          return;
        }
        if (!e.shiftKey && key === 'x') {
          e.preventDefault();
          void p.handleCutSelection();
          return;
        }
        if (!e.shiftKey && !e.altKey && key === 'n') {
          e.preventDefault();
          p.handleNewDocument();
          return;
        }
        if (!e.shiftKey && key === 'o') {
          e.preventDefault();
          p.handleOpenProjectDialog?.();
          return;
        }
        if (key === sc.save) {
          e.preventDefault();
          if (e.shiftKey) {
            p.handleSaveProjectAs();
          } else {
            void p.handleSaveProject();
          }
          return;
        }
        if (key === sc.mergeLayers) {
          e.preventDefault();
          void p.handleMergeLayers();
          return;
        }
        if (e.shiftKey && key === sc.compositionGuideCycle) {
          e.preventDefault();
          p.handleCycleCompositionGuide();
          return;
        }
        if (e.altKey && !e.shiftKey && key === 'g') {
          e.preventDefault();
          p.onToggleClippingMask?.();
          return;
        }
        if (!e.shiftKey && !e.altKey && key === sc.groupLayers) {
          e.preventDefault();
          p.handleGroupSelectedLayers();
          return;
        }
        if (key === sc.duplicate) {
          e.preventDefault();
          void p.handleDuplicateSelectionOrLayer();
          return;
        }
        if (key === sc.curves) {
          e.preventDefault();
          p.handleOpenCurvesModal();
          return;
        }
        if (key === sc.invert) {
          e.preventDefault();
          p.handleApplyFastFilter('invert');
          return;
        }
        if (key === sc.snapToggle || (sc.snapToggle === ';' && key === ',')) {
          e.preventDefault();
          p.handleUpdateSnapConfig({ enabled: !p.snapConfig.enabled });
          return;
        }
        if (key === sc.smartGuides) {
          e.preventDefault();
          p.handleUpdateSnapConfig({ smartGuides: !p.snapConfig.smartGuides });
          return;
        }
        if (key === sc.gridToggle) {
          e.preventDefault();
          p.handleUpdateSnapConfig({ showGrid: !p.snapConfig.showGrid });
          return;
        }
        if (key === '=' || key === '+' || e.code === 'Equal' || e.code === 'NumpadAdd') {
          e.preventDefault();
          requestExternalZoom(prev => Math.min(8, Number((prev * 1.15).toFixed(2))));
          return;
        }
        if (key === '-' || key === '_' || e.code === 'Minus' || e.code === 'NumpadSubtract') {
          e.preventDefault();
          requestExternalZoom(prev => Math.max(0.05, Number((prev / 1.15).toFixed(2))));
          return;
        }
        if (key === '0' || e.code === 'Digit0' || e.code === 'Numpad0') {
          e.preventDefault();
          p.fitDocumentToScreen();
          return;
        }
        return;
      }

      if (p.freeTransform?.active) {
        if (key === 'enter') {
          e.preventDefault();
          p.handleCommitFreeTransform();
          return;
        }
        if (key === 'escape') {
          e.preventDefault();
          p.handleCancelFreeTransform();
          return;
        }
      }

      if (p.activeTool === 'crop') {
        if (key === 'enter') {
          e.preventDefault();
          p.handleApplyCrop();
          return;
        }
        if (key === 'escape') {
          e.preventDefault();
          p.handleCancelCrop();
          return;
        }
      }

      if (key === 'escape' && p.maskViewMode === 'grayscale-preview') {
        e.preventDefault();
        p.setMaskViewMode('normal');
        return;
      }

      const currentActiveL = p.layers.find(l => l.id === p.activeLayerId);
      const isEditingAnyMask =
        (p.activeEditTarget === 'mask' && Boolean(currentActiveL?.mask)) ||
        (p.activeEditTarget === 'filter-mask' && Boolean(currentActiveL?.smartFiltersMask));
      if (isEditingAnyMask) {
        if (key === sc.swapMaskColors) {
          e.preventDefault();
          p.handleSwapMaskColors();
          return;
        }
        if (key === sc.resetMaskColors) {
          e.preventDefault();
          p.handleResetMaskColors();
          return;
        }
      }

      if (supportsBrushSizeShortcuts(p.activeTool)) {
        if (key === sc.brushSizeDecrease) {
          e.preventDefault();
          if (p.activeTool === 'select-brush') {
            p.setSelectionToolSettings(prev => ({
              ...prev,
              brushSize: adjustBrushSize(prev.brushSize, 'decrease'),
            }));
          } else {
            p.setToolSettings(prev => ({
              ...prev,
              brushSize: adjustBrushSize(prev.brushSize, 'decrease'),
            }));
          }
          return;
        }
        if (key === sc.brushSizeIncrease) {
          e.preventDefault();
          if (p.activeTool === 'select-brush') {
            p.setSelectionToolSettings(prev => ({
              ...prev,
              brushSize: adjustBrushSize(prev.brushSize, 'increase'),
            }));
          } else {
            p.setToolSettings(prev => ({
              ...prev,
              brushSize: adjustBrushSize(prev.brushSize, 'increase'),
            }));
          }
          return;
        }
        if (key === sc.brushHardnessDecrease) {
          e.preventDefault();
          if (p.activeTool === 'select-brush') {
            p.setSelectionToolSettings(prev => ({
              ...prev,
              brushHardness: adjustBrushHardness(prev.brushHardness, 'decrease'),
            }));
          } else {
            p.setToolSettings(prev => ({
              ...prev,
              brushHardness: adjustBrushHardness(prev.brushHardness, 'decrease'),
            }));
          }
          return;
        }
        if (key === sc.brushHardnessIncrease) {
          e.preventDefault();
          if (p.activeTool === 'select-brush') {
            p.setSelectionToolSettings(prev => ({
              ...prev,
              brushHardness: adjustBrushHardness(prev.brushHardness, 'increase'),
            }));
          } else {
            p.setToolSettings(prev => ({
              ...prev,
              brushHardness: adjustBrushHardness(prev.brushHardness, 'increase'),
            }));
          }
          return;
        }
      }

      if (key === 'delete' || key === 'backspace') {
        if (window.__CAMALEON_PEN_DRAFT_ACTIVE__) {
          return;
        }
        const deleteAction = resolveDeleteShortcutAction({
          hasSelection: p.selectionStateRef.current.hasSelection,
          activeLayer: currentActiveL,
          activeEditTarget: p.activeEditTarget,
          selectedVectorObjectId: p.selectedVectorObjectId,
          selectedLayerIds: p.selectedLayerIds,
        });
        if (deleteAction === 'delete-layer-mask' && currentActiveL) {
          e.preventDefault();
          p.handleDeleteLayerMask?.(currentActiveL.id);
          return;
        }
        if (deleteAction === 'delete-filter-mask' && currentActiveL) {
          e.preventDefault();
          p.handleDeleteFilterMask?.(currentActiveL.id);
          return;
        }
        if (deleteAction === 'delete-selection-pixels') {
          e.preventDefault();
          void p.handleDeleteSelectionPixels();
          return;
        }
        if (deleteAction === 'delete-vector-object' && p.selectedVectorObjectId) {
          e.preventDefault();
          p.handleDeleteVectorObject(p.activeLayerId, p.selectedVectorObjectId);
          return;
        }
        if (deleteAction === 'delete-layers') {
          e.preventDefault();
          p.handleDeleteSelectedLayers();
          return;
        }
      }

      if (e.shiftKey && !e.altKey && key === sc.flipViewVertical) {
        e.preventDefault();
        p.handleToggleFlipViewVertical();
        return;
      }

      if (key === sc.select) p.handleSelectTool('select');
      else if (key === sc.directSelect) p.handleSelectTool('direct-select');
      else if (key === sc.marquee) {
        if (e.shiftKey) {
          p.handleSelectTool(p.activeTool === 'marquee-rect' ? 'marquee-ellipse' : 'marquee-rect');
        } else {
          p.handleSelectTool(p.activeTool === 'marquee-ellipse' ? 'marquee-ellipse' : 'marquee-rect');
        }
      } else if (key === sc.selectBrush) {
        p.handleSelectTool('select-brush');
      } else if (key === sc.magicWand) {
        p.handleSelectTool('magic-wand');
      } else if (key === sc.lasso) p.handleSelectTool('lasso');
      else if (key === sc.polyLasso) p.handleSelectTool('poly-lasso');
      else if (key === sc.magneticLasso) p.handleSelectTool('magnetic-lasso');
      else if (key === sc.aiSelect) p.handleSelectTool('ai-select');
      else if (key === sc.brush) p.handleSelectTool('brush');
      else if (key === sc.eraser) p.handleSelectTool('eraser');
      else if (key === sc.cloneStamp) p.handleSelectTool('clone-stamp');
      else if (key === sc.healingBrush) p.handleSelectTool('healing-brush');
      else if (key === sc.fill) p.handleSelectTool('fill');
      else if (key === sc.gradient) p.handleSelectTool('gradient');
      else if (key === sc.eyedropper) p.handleSelectTool('eyedropper');
      else if (key === sc.pen) {
        const penCycle: ToolType[] = [
          'pen',
          'pen-freeform',
          'pen-curvature',
          'pen-add-point',
          'pen-delete-point',
          'pen-convert-point',
        ];
        if (e.shiftKey) {
          const curIdx = penCycle.indexOf(p.activeTool);
          const nextIdx = curIdx >= 0 ? (curIdx + 1) % penCycle.length : 0;
          p.handleSelectTool(penCycle[nextIdx]);
        } else {
          const activeIsPen = penCycle.includes(p.activeTool);
          p.handleSelectTool(activeIsPen ? p.activeTool : (p.activePenTool || 'pen'));
        }
      }
      else if (key === sc.shape) p.handleSelectTool('shape');
      else if (key === sc.text) p.handleSelectTool('text');
      else if (key === sc.crop) p.handleSelectTool('crop');
      else if (key === sc.hand) p.handleSelectTool('hand');
      else if (key === sc.rotateView) p.handleSelectTool('rotate-view');
      else if (key === sc.zoom) p.handleSelectTool('zoom');
      else if (!e.shiftKey && key === sc.flipViewHorizontal) p.handleToggleFlipView();
      else if (key === sc.resetView) p.handleResetViewTransform();
      else if (key === sc.mirror) p.handleToggleMirror();
    };

    const handlePaste = (e: ClipboardEvent) => {
      const p = latestRef.current;
      if (p.homeVisible || !shouldHandleCanvasShortcut(p.activeModal, e.target)) {
        return;
      }

      const cd = e.clipboardData;
      if (!cd) {
        if (p.selectionClipboardRef?.current) {
          e.preventDefault();
          p.handlePasteSelection();
        }
        return;
      }

      let plainText = '';
      try {
        plainText = cd.getData('text/plain') || '';
      } catch {
        plainText = '';
      }

      if (isMatchingInternalClipboardMarker(plainText, p.selectionClipboardIdRef?.current)) {
        e.preventDefault();
        p.handlePasteSelection();
        return;
      }

      const pastedFiles: File[] = [];
      if (cd.items && cd.items.length > 0) {
        for (let i = 0; i < cd.items.length; i++) {
          const item = cd.items[i];
          if (item.kind === 'file') {
            const f = item.getAsFile();
            if (f && classifyDroppedFile(f) !== 'unsupported') {
              pastedFiles.push(f);
            }
          }
        }
      }
      if (pastedFiles.length === 0 && cd.files && cd.files.length > 0) {
        for (let i = 0; i < cd.files.length; i++) {
          const f = cd.files[i];
          if (classifyDroppedFile(f) !== 'unsupported') {
            pastedFiles.push(f);
          }
        }
      }

      if (pastedFiles.length > 0) {
        e.preventDefault();
        void p.handleImportMultipleFiles?.(pastedFiles);
        return;
      }

      let svgText = '';
      try {
        svgText = cd.getData('image/svg+xml') || '';
      } catch {
        svgText = '';
      }
      const candidateSvg = isSvgMarkupString(svgText)
        ? svgText
        : isSvgMarkupString(plainText)
        ? plainText
        : '';
      if (candidateSvg) {
        e.preventDefault();
        p.handleImportSvg?.(candidateSvg);
        return;
      }

      if (p.selectionClipboardRef?.current) {
        e.preventDefault();
        p.handlePasteSelection();
      }
    };

    window.addEventListener('keydown', handleKeyDown, { capture: true });
    window.addEventListener('paste', handlePaste);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true });
      window.removeEventListener('paste', handlePaste);
    };
  }, []);

  // Fullscreen keyboard lock so Ctrl+T triggers Free Transform cleanly in PWA / fullscreen mode
  useEffect(() => {
    const syncKeyboardLock = () => {
      const kb = (navigator as Navigator & {
        keyboard?: { lock?: (keys?: string[]) => Promise<void>; unlock?: () => void };
      }).keyboard;
      if (!kb) return;
      if (document.fullscreenElement) {
        kb.lock?.(['KeyT', 'KeyW', 'KeyN'])?.catch(() => {});
      } else {
        kb.unlock?.();
      }
    };
    document.addEventListener('fullscreenchange', syncKeyboardLock);
    return () => {
      document.removeEventListener('fullscreenchange', syncKeyboardLock);
      const kb = (navigator as Navigator & {
        keyboard?: { unlock?: () => void };
      }).keyboard;
      kb?.unlock?.();
    };
  }, []);

  return {
    shortcuts,
    handleSaveShortcuts,
  };
}
