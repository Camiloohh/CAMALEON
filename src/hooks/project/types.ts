/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type React from 'react';
import type {
  CustomFont,
  DocumentSettings,
  FreeTransformState,
  Layer,
  MirrorConfig,
  SavedSelectionEntry,
  SelectionClipboard,
  SelectionState,
  ToolType,
} from '../../types/editor';
import type { ActiveModalState, LayerEditTarget, MaskViewMode } from '../../state/editorMachines';
import type { HistoryMachineAction, HistoryMachineState, HydratedLayerHistoryPatch } from '../../state/historyMachine';
import type { TiledSurface, TileSurfaceDelta } from '../../engine/TiledSurface';
import type { WorkspaceDocumentTab } from '../../state/workspaceDocuments';
import type { ColorManagementSettings } from '../../utils/colorManagement/types';
import type { LocalFileHandle } from '../../utils/localFileAccess';

export interface UseProjectLifecycleParams {
  doc: DocumentSettings;
  layers: Layer[];
  docRef: React.MutableRefObject<DocumentSettings>;
  layersRef: React.MutableRefObject<Layer[]>;
  activeLayerId: string;
  activeLayerIdRef: React.MutableRefObject<string>;
  selectedLayerIds?: string[];
  customFontsRef: React.MutableRefObject<CustomFont[]>;
  savedSelections: SavedSelectionEntry[];
  savedSelectionsRef: React.MutableRefObject<SavedSelectionEntry[]>;
  historyStateRef: React.MutableRefObject<HistoryMachineState>;
  colorSettingsRef?: React.MutableRefObject<ColorManagementSettings>;
  hasUnsavedChanges: boolean;
  activeModal: ActiveModalState;
  activeModalRef: React.MutableRefObject<ActiveModalState>;
  setDoc: React.Dispatch<React.SetStateAction<DocumentSettings>>;
  setLayers: React.Dispatch<React.SetStateAction<Layer[]>>;
  setActiveLayerId: React.Dispatch<React.SetStateAction<string>>;
  setSelectedLayerIds: React.Dispatch<React.SetStateAction<string[]>>;
  setSelectedVectorObjectId: React.Dispatch<React.SetStateAction<string | null>>;
  setActiveEditTarget: React.Dispatch<React.SetStateAction<LayerEditTarget>>;
  setMaskViewMode: React.Dispatch<React.SetStateAction<MaskViewMode>>;
  setFreeTransform: React.Dispatch<React.SetStateAction<FreeTransformState | null>>;
  setMirror: React.Dispatch<React.SetStateAction<MirrorConfig>>;
  setActiveTool: React.Dispatch<React.SetStateAction<ToolType>>;
  setCustomFonts: React.Dispatch<React.SetStateAction<CustomFont[]>>;
  setSavedSelections: React.Dispatch<React.SetStateAction<SavedSelectionEntry[]>>;
  setSelectionClipboard: React.Dispatch<React.SetStateAction<SelectionClipboard | null>>;
  setProjectStatusError: React.Dispatch<React.SetStateAction<string | null>>;
  resetSoloVisibility: () => void;
  syncSelectionFromSurface: (selSurfOverride?: TiledSurface) => SelectionState;
  dispatchHistory: (action: HistoryMachineAction) => HistoryMachineState;
  pushHistory: (
    actionName: string,
    newLayers: Layer[],
    newDoc?: DocumentSettings,
    deltas?: TileSurfaceDelta[]
  ) => void;
  openModal: (modal: Exclude<ActiveModalState, { type: 'none' }>) => void;
  closeModal: () => void;
  fitDocumentToScreen: (targetDoc: DocumentSettings) => void;
  onOpenNewDocumentTab?: (tab: Omit<WorkspaceDocumentTab, 'tabId'>) => void;
  onAppendBackgroundDocumentTab?: (tab: Omit<WorkspaceDocumentTab, 'tabId'>) => string | undefined;
  getWorkspaceTabsState?: () => { tabs: WorkspaceDocumentTab[]; activeTabId: string } | null;
  hasSiblingTabs?: () => boolean;
  onExecuteCloseTab?: (tabId: string) => void;
  onMarkTabSavedIfRevision?: (tabId: string, mutationVersion: number, name: string) => void;
  onUpdateTabLinkedFile?: (
    tabId: string,
    handle: LocalFileHandle | null,
    fileName: string | null
  ) => void;
  onPatchWorkspaceTabsHydratedLayers?: (
    patches: ReadonlyMap<string, HydratedLayerHistoryPatch>
  ) => void;
}
