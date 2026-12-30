/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense } from 'react';
import { ColorPaletteConfig } from '../../constants/palettes';
import { SELECTION_SURFACE_ID } from '../../constants/initialProject';
import { GeneralPreferences, ThemeConfig } from '../../constants/theme';
import { renderDocumentToCanvasSmart } from '../../engine/gpuExporter';
import { surfaceStore } from '../../engine/SurfaceStore';
import { ProfessionalFilterData, ProfessionalFilterType } from '../../filters/types';
import { useLayerOperations } from '../../hooks/useLayerOperations';
import { usePluginSystem } from '../../hooks/usePluginSystem';
import { useProjectLifecycle } from '../../hooks/useProjectLifecycle';
import { useSelectionAndAiController } from '../../hooks/useSelectionAndAiController';
import { ActiveModalState } from '../../state/editorMachines';
import { CustomFont, DocumentSettings, KeyboardShortcutsConfig, Layer } from '../../types/editor';
import { ToolSettings } from '../ToolOptionsBar';
import type {
  ColorManagementSettings,
  CustomIccProfileRecord,
  SoftProofConfig,
} from '../../utils/colorManagement/types';
import type { LayerStylesConfig } from '../../utils/layerStyles';
import { SnapConfig } from '../../utils/snapping';
import { isDocumentBackgroundFillLayer } from '../../utils/svgExporter';
import { useI18n } from '../../i18n/useI18n';

const NewDocumentModal = React.lazy(() =>
  import('./NewDocumentModal').then(m => ({ default: m.NewDocumentModal }))
);
const ExportModal = React.lazy(() =>
  import('./ExportModal').then(m => ({ default: m.ExportModal }))
);
const CurvesModal = React.lazy(() =>
  import('./CurvesModal').then(m => ({ default: m.CurvesModal }))
);
const ResearchInfoModal = React.lazy(() =>
  import('./ResearchInfoModal').then(m => ({ default: m.ResearchInfoModal }))
);
const SettingsModal = React.lazy(() =>
  import('./SettingsModal').then(m => ({ default: m.SettingsModal }))
);
const FontsModal = React.lazy(() =>
  import('./FontsModal').then(m => ({ default: m.FontsModal }))
);
const RasterizeConfirmModal = React.lazy(() =>
  import('./RasterizeConfirmModal').then(m => ({ default: m.RasterizeConfirmModal }))
);
const ApplyMaskConfirmModal = React.lazy(() =>
  import('./ApplyMaskConfirmModal').then(m => ({ default: m.ApplyMaskConfirmModal }))
);
const PaletteCustomizerModal = React.lazy(() =>
  import('./PaletteCustomizerModal').then(m => ({ default: m.PaletteCustomizerModal }))
);
const SaveAsModal = React.lazy(() =>
  import('./SaveAsModal').then(m => ({ default: m.SaveAsModal }))
);
const ImageSizeModal = React.lazy(() =>
  import('./ImageSizeModal').then(m => ({ default: m.ImageSizeModal }))
);
const CanvasSizeModal = React.lazy(() =>
  import('./CanvasSizeModal').then(m => ({ default: m.CanvasSizeModal }))
);
const RasterAdjustmentConfirmModal = React.lazy(() =>
  import('./RasterAdjustmentConfirmModal').then(m => ({
    default: m.RasterAdjustmentConfirmModal,
  }))
);
const CameraRawModal = React.lazy(() => import('./CameraRaw/CameraRawModal'));
const FilterConfirmModal = React.lazy(() =>
  import('./FilterConfirmModal').then(m => ({ default: m.FilterConfirmModal }))
);
const PbrBatchExportModal = React.lazy(() =>
  import('./PbrBatchExportModal').then(m => ({ default: m.PbrBatchExportModal }))
);
const ProjectImportModal = React.lazy(() =>
  import('./ProjectImportModal').then(m => ({ default: m.ProjectImportModal }))
);
const SmartObjectContentModal = React.lazy(() =>
  import('./SmartObjectContentModal').then(m => ({ default: m.SmartObjectContentModal }))
);
const LayerStylesModal = React.lazy(() =>
  import('./LayerStylesModal').then(m => ({ default: m.LayerStylesModal }))
);
const ColorSettingsModal = React.lazy(() =>
  import('./ColorSettingsModal').then(m => ({ default: m.ColorSettingsModal }))
);
const ProfileTransformModal = React.lazy(() =>
  import('./ProfileTransformModal').then(m => ({ default: m.ProfileTransformModal }))
);
const SoftProofModal = React.lazy(() =>
  import('./SoftProofModal').then(m => ({ default: m.SoftProofModal }))
);
const ProfileImportWarningModal = React.lazy(() =>
  import('./ProfileImportWarningModal').then(m => ({
    default: m.ProfileImportWarningModal,
  }))
);
const ProjectRecoveryModal = React.lazy(() =>
  import('./RecoveryModals').then(m => ({ default: m.ProjectRecoveryModal }))
);
const UnsavedChangesModal = React.lazy(() =>
  import('./RecoveryModals').then(m => ({ default: m.UnsavedChangesModal }))
);
const LoadSelectionModal = React.lazy(() =>
  import('./SelectionModals').then(m => ({ default: m.LoadSelectionModal }))
);
const MaskSelectionConfirmModal = React.lazy(() =>
  import('./SelectionModals').then(m => ({ default: m.MaskSelectionConfirmModal }))
);
const ModifySelectionModal = React.lazy(() =>
  import('./SelectionModals').then(m => ({ default: m.ModifySelectionModal }))
);
const SaveSelectionModal = React.lazy(() =>
  import('./SelectionModals').then(m => ({ default: m.SaveSelectionModal }))
);
const SnapSettingsModal = React.lazy(() =>
  import('./SnapSettingsModal').then(m => ({ default: m.SnapSettingsModal }))
);
const AIModelDownloadModal = React.lazy(() =>
  import('./AIModelDownloadModal').then(m => ({ default: m.AIModelDownloadModal }))
);
const PluginsModal = React.lazy(() =>
  import('./PluginsModal').then(m => ({ default: m.PluginsModal }))
);
const PluginFilterModal = React.lazy(() =>
  import('./PluginFilterModal').then(m => ({ default: m.PluginFilterModal }))
);
const PluginPanelModal = React.lazy(() =>
  import('./PluginPanelModal').then(m => ({ default: m.PluginPanelModal }))
);
const MacrosBatchModal = React.lazy(() =>
  import('./MacrosBatchModal').then(m => ({ default: m.MacrosBatchModal }))
);
const Pbr3dPreviewModal = React.lazy(() =>
  import('./Pbr3dPreviewModal').then(m => ({ default: m.Pbr3dPreviewModal }))
);

interface AppWorkspaceModalsProps {
  activeModal: ActiveModalState;
  doc: DocumentSettings;
  docRef: React.MutableRefObject<DocumentSettings>;
  setDoc: React.Dispatch<React.SetStateAction<DocumentSettings>>;
  layers: Layer[];
  activeLayerId: string;
  activeLayerObj?: Layer;
  selectedVectorObjectId: string | null;
  customFonts: CustomFont[];
  setCustomFonts: React.Dispatch<React.SetStateAction<CustomFont[]>>;
  setToolSettings: React.Dispatch<React.SetStateAction<ToolSettings>>;
  colorSettings: ColorManagementSettings;
  updateColorSettings: (
    updater: (prev: ColorManagementSettings) => ColorManagementSettings
  ) => void;
  shortcuts: KeyboardShortcutsConfig;
  onSaveShortcuts: (next: KeyboardShortcutsConfig) => void;
  maxHistorySteps: number;
  onUpdateMaxHistorySteps: (steps: number) => void;
  generalPreferences: GeneralPreferences;
  onSavePreferences: (prefs: GeneralPreferences) => void;
  themeConfig: ThemeConfig;
  setThemePreview: React.Dispatch<React.SetStateAction<ThemeConfig | null>>;
  onSaveTheme: (theme: ThemeConfig) => void;
  snapConfig: SnapConfig;
  onSaveSnapConfig: (cfg: SnapConfig) => void;
  customPalettes: ColorPaletteConfig[];
  activePanelColor: string;
  onSavePalettes: (updated: ColorPaletteConfig[]) => void;
  openModal: (modal: Exclude<ActiveModalState, { type: 'none' }>) => void;
  closeModal: () => void;
  openPbrBatchExportModal: () => void;
  layerOps: ReturnType<typeof useLayerOperations>;
  selectionAi: ReturnType<typeof useSelectionAndAiController>;
  projectLifecycle: ReturnType<typeof useProjectLifecycle>;
  filterModalPreview: {
    layerId: string;
    data: ProfessionalFilterData;
    previewEnabled: boolean;
    compareOriginal: boolean;
    seq: number;
    fromOverlay?: boolean;
  } | null;
  setFilterModalPreview: React.Dispatch<
    React.SetStateAction<{
      layerId: string;
      data: ProfessionalFilterData;
      previewEnabled: boolean;
      compareOriginal: boolean;
      seq: number;
      fromOverlay?: boolean;
    } | null>
  >;
  onAdjustmentPreview: (layerId: string, data: import('../../types/adjustments').AdjustmentLayerData | null) => void;
  onFilterModalPreviewChange: (
    layerId: string,
    data: ProfessionalFilterData | null,
    previewEnabled: boolean,
    compareOriginal: boolean
  ) => void;
  onLocateBrightestFlare: (targetLayerId?: string) => { centerX: number; centerY: number } | null;
  onPreviewLayerStyles: (layerId: string, styles: LayerStylesConfig | undefined) => void;
  onCommitLayerStyles: (layerId: string, styles: LayerStylesConfig | undefined) => void;
  pluginSystem: ReturnType<typeof usePluginSystem>;
}

export const AppWorkspaceModals: React.FC<AppWorkspaceModalsProps> = ({
  activeModal,
  doc,
  docRef,
  setDoc,
  layers,
  activeLayerId,
  activeLayerObj,
  selectedVectorObjectId,
  customFonts,
  setCustomFonts,
  setToolSettings,
  colorSettings,
  updateColorSettings,
  shortcuts,
  onSaveShortcuts,
  maxHistorySteps,
  onUpdateMaxHistorySteps,
  generalPreferences,
  onSavePreferences,
  themeConfig,
  setThemePreview,
  onSaveTheme,
  snapConfig,
  onSaveSnapConfig,
  customPalettes,
  activePanelColor,
  onSavePalettes,
  openModal,
  closeModal,
  openPbrBatchExportModal,
  layerOps,
  selectionAi,
  projectLifecycle,
  filterModalPreview,
  setFilterModalPreview,
  onAdjustmentPreview,
  onFilterModalPreviewChange,
  onLocateBrightestFlare,
  onPreviewLayerStyles,
  onCommitLayerStyles,
  pluginSystem,
}) => {
  const { tr } = useI18n();
  return (
    <Suspense fallback={null}>
      {activeModal.type === 'new-doc' && (
        <NewDocumentModal
          preset={activeModal.preset}
          initialImage={activeModal.image}
          isOpen
          onClose={closeModal}
          onCreate={projectLifecycle.handleCreateDocument}
        />
      )}

      {activeModal.type === 'export' && (
        <ExportModal
          isOpen
          onClose={closeModal}
          document={doc}
          layers={layers}
          activeLayerId={activeLayerId}
          customFonts={customFonts}
          colorSettings={colorSettings}
          onOpenPbrBatchExport={openPbrBatchExportModal}
          pluginExporters={pluginSystem.registeredExporters}
          onRunPluginExporter={pluginSystem.runPluginExporter}
          compositeCanvasGetter={opts => {
            const wantBg = opts?.includeBackground ?? true;
            const exportLayers = wantBg
              ? layers
              : layers.filter(l => !isDocumentBackgroundFillLayer(l));
            return renderDocumentToCanvasSmart(doc, exportLayers, surfaceStore, {
              includeBackground: wantBg && doc.backgroundColor !== 'transparent',
              blendColorPolicy: colorSettings.blendColorPolicy,
            });
          }}
        />
      )}

      {activeModal.type === 'pbr-batch-export' && (
        <PbrBatchExportModal
          isOpen
          onClose={closeModal}
          document={doc}
          layers={layers}
        />
      )}

      {activeModal.type === 'curves' && (
        <CurvesModal
          isOpen
          onClose={closeModal}
          onApply={layerOps.handleApplyCurves}
        />
      )}

      {activeModal.type === 'research' && (
        <ResearchInfoModal isOpen onClose={closeModal} />
      )}

      {activeModal.type === 'settings' && (
        <SettingsModal
          isOpen
          onClose={() => {
            setThemePreview(null);
            closeModal();
          }}
          shortcuts={shortcuts}
          onSaveShortcuts={onSaveShortcuts}
          onOpenFontsModal={() => openModal({ type: 'fonts' })}
          maxHistorySteps={maxHistorySteps}
          onUpdateMaxHistorySteps={onUpdateMaxHistorySteps}
          generalPreferences={generalPreferences}
          onSavePreferences={onSavePreferences}
          themeConfig={themeConfig}
          onPreviewTheme={setThemePreview}
          onSaveTheme={onSaveTheme}
          onClearRecentProjects={projectLifecycle.handleClearRecentProjects}
          onRefreshRecoveryDrafts={() => {
            void projectLifecycle.refreshRecentAndDrafts();
          }}
          onClearCustomFontsState={() => setCustomFonts([])}
          onClearPluginsState={pluginSystem.handleClearAllPlugins}
        />
      )}

      {activeModal.type === 'fonts' && (
        <FontsModal
          isOpen
          onClose={closeModal}
          customFonts={customFonts}
          onFontsUpdated={setCustomFonts}
          onSelectFont={fontFamily => {
            const finalFont = fontFamily.includes(',') ? fontFamily : `'${fontFamily}', sans-serif`;
            setToolSettings(prev => ({ ...prev, fontFamily: finalFont }));
            if (selectedVectorObjectId) {
              layerOps.handleUpdateVectorObject(activeLayerId, selectedVectorObjectId, {
                fontFamily: finalFont,
              });
            }
          }}
        />
      )}

      {activeModal.type === 'rasterize-confirm' && (
        <RasterizeConfirmModal
          isOpen
          layerName={activeModal.layerName}
          layerType={activeModal.layerType}
          onConfirm={() => {
            void layerOps.handleRasterizeLayer(activeModal.layerId);
            closeModal();
          }}
          onCancel={closeModal}
        />
      )}

      {activeModal.type === 'apply-mask-confirm' && (
        <ApplyMaskConfirmModal
          isOpen
          layerName={activeModal.layerName}
          layerType={layers.find(l => l.id === activeModal.layerId)?.type}
          onConfirm={layerOps.handleConfirmApplyMask}
          onCancel={closeModal}
        />
      )}

      {activeModal.type === 'snap-settings' && (
        <SnapSettingsModal
          isOpen
          onClose={closeModal}
          snapConfig={snapConfig}
          onSaveSnapConfig={onSaveSnapConfig}
        />
      )}

      {activeModal.type === 'palette-customizer' && (
        <PaletteCustomizerModal
          isOpen
          onClose={closeModal}
          palettes={customPalettes}
          currentColor={activePanelColor}
          onSavePalettes={onSavePalettes}
        />
      )}

      {activeModal.type === 'modify-selection' && (
        <ModifySelectionModal
          isOpen
          initialOperation={activeModal.initialOp}
          onClose={closeModal}
          onPreview={selectionAi.handlePreviewModifySelection}
          onCancelPreview={selectionAi.handleCancelModifySelectionPreview}
          onApply={selectionAi.handleApplyModifySelection}
        />
      )}

      {activeModal.type === 'save-selection' && (
        <SaveSelectionModal
          isOpen
          defaultName={tr(
            `Selección ${selectionAi.savedSelections.length + 1}`,
            `Selection ${selectionAi.savedSelections.length + 1}`
          )}
          previewThumbnailUrl={
            selectionAi.selectionState.hasSelection
              ? surfaceStore.renderThumbnailDataUrl(SELECTION_SURFACE_ID)
              : undefined
          }
          onClose={closeModal}
          onSave={selectionAi.handleSaveSelection}
        />
      )}

      {activeModal.type === 'load-selection' && (
        <LoadSelectionModal
          isOpen
          savedSelections={selectionAi.savedSelections}
          hasActiveSelection={selectionAi.selectionState.hasSelection}
          onClose={closeModal}
          onLoad={selectionAi.handleLoadSelection}
          onDelete={selectionAi.handleDeleteSavedSelection}
        />
      )}

      {activeModal.type === 'mask-selection-confirm' && (
        <MaskSelectionConfirmModal
          isOpen
          layerName={activeModal.layerName}
          onAction={layerOps.handleConfirmMaskSelectionConflict}
          onCancel={closeModal}
        />
      )}

      {Boolean(selectionAi.aiDownloadPrompt) && (
        <AIModelDownloadModal
          isOpen
          modelId={selectionAi.aiDownloadPrompt?.modelId || null}
          isDownloading={Boolean(selectionAi.aiDownloadPrompt?.isDownloading)}
          progress={selectionAi.aiDownloadPrompt?.progress || null}
          error={selectionAi.aiDownloadPrompt?.error || null}
          onConfirmDownload={selectionAi.handleConfirmAiDownload}
          onCancel={selectionAi.handleCancelAiDownload}
        />
      )}

      {activeModal.type === 'save-as' && (
        <SaveAsModal
          isOpen
          currentName={doc.name}
          onConfirm={name => void projectLifecycle.handleConfirmSaveAs(name, activeModal.afterSave)}
          onClose={closeModal}
        />
      )}

      {activeModal.type === 'recovery' && (
        <ProjectRecoveryModal
          isOpen
          snapshot={activeModal.snapshot}
          additionalSnapshots={activeModal.additionalSnapshots}
          onRecover={projectLifecycle.handleRecoverProject}
          onDiscard={projectLifecycle.handleDiscardRecovery}
        />
      )}

      {activeModal.type === 'unsaved-changes-confirm' && (
        <UnsavedChangesModal
          isOpen
          documentName={doc.name}
          pendingActionLabel={
            activeModal.pendingAction === 'new-doc'
              ? tr('Crear un nuevo documento', 'Create a new document')
              : activeModal.pendingAction === 'close-tab'
                ? tr(`Cerrar la pestaña "${doc.name}"`, `Close tab "${doc.name}"`)
                : tr(
                    `Abrir "${activeModal.pendingFile?.name || 'proyecto .cami'}"`,
                    `Open "${activeModal.pendingFile?.name || '.cami project'}"`
                  )
          }
          onSaveAndContinue={() => void projectLifecycle.handleConfirmUnsavedChangesSave()}
          onDiscardAndContinue={projectLifecycle.handleConfirmUnsavedChangesDiscard}
          onCancel={closeModal}
        />
      )}

      {activeModal.type === 'image-size' && (
        <ImageSizeModal
          key={doc.id}
          doc={doc}
          layers={layers}
          activeLayerId={activeLayerId}
          onCreate={projectLifecycle.handleCreateDocument}
          isOpen
          currentWidth={doc.width}
          currentHeight={doc.height}
          currentDpi={doc.dpi}
          onClose={closeModal}
          onPrecision={layerOps.handlePrecision}
          onApply={layerOps.handleImageSize}
        />
      )}

      {activeModal.type === 'canvas-size' && (
        <CanvasSizeModal
          isOpen
          currentWidth={doc.width}
          currentHeight={doc.height}
          onClose={closeModal}
          onApply={layerOps.handleCanvasSize}
        />
      )}

      {activeModal.type === 'raster-adj-confirm' && (
        <RasterAdjustmentConfirmModal
          key={`${activeModal.layerId}:${activeModal.adjustmentType}`}
          onPreview={onAdjustmentPreview}
          isOpen
          layerId={activeModal.layerId}
          layerName={activeModal.layerName}
          layerType={activeModal.layerType}
          adjustmentType={activeModal.adjustmentType}
          onConfirm={layerOps.handleConfirmRasterAdjustment}
          onCancel={closeModal}
        />
      )}

      {activeModal.type === 'camera-raw' && (
        <CameraRawModal consent={selectionAi.ensureModelReadyWithConsent} colorSettings={colorSettings}
          doc={doc} layers={layers} layerId={activeModal.layerId} filterId={activeModal.filterId}
          onCancel={closeModal} onApply={data => {
            if (activeModal.filterId) {
              layerOps.handleUpdateSmartFilter(activeModal.layerId, activeModal.filterId, { data }, tr('Editar Camera Raw', 'Edit Camera Raw'));
              closeModal();
            } else {
              void layerOps.handleConfirmProfessionalFilter(
                layers.find(l => l.id === activeModal.layerId)?.type === 'raster' ? 'destructive' : 'smart-object',
                'camera-raw', activeModal.layerId, data
              );
            }
          }} />
      )}

      {activeModal.type === 'filter-confirm' && (
        <FilterConfirmModal
          key={`${activeModal.layerId}:${activeModal.filterType}`}
          isOpen
          layerId={activeModal.layerId}
          layerName={activeModal.layerName}
          layerType={activeModal.layerType}
          filterType={activeModal.filterType}
          availableLayers={layers}
          syncedMotionCenter={
            filterModalPreview?.data.type === 'motion-blur' &&
            activeModal.filterType === 'motion-blur'
              ? {
                  centerX: filterModalPreview.data.centerX,
                  centerY: filterModalPreview.data.centerY,
                }
              : null
          }
          syncedCreativeHandleData={
            filterModalPreview &&
            filterModalPreview.data.type === activeModal.filterType &&
            (filterModalPreview.data.type === 'lens-flare' ||
              filterModalPreview.data.type === 'vignette' ||
              (filterModalPreview.data.type === 'field-blur' && filterModalPreview.fromOverlay) ||
              filterModalPreview.data.type === 'tilt-shift' ||
              filterModalPreview.data.type === 'chromatic-aberration' ||
              filterModalPreview.data.type === 'prism-dispersion')
              ? filterModalPreview.data
              : null
          }
          onLocateBrightestFlare={() => onLocateBrightestFlare(activeModal.layerId)}
          onPreviewChange={onFilterModalPreviewChange}
          onConfirm={async (
            mode: 'linked-layer' | 'smart-object' | 'destructive' | 'special-layer',
            fType: ProfessionalFilterType,
            lId: string,
            customData: ProfessionalFilterData
          ) => {
            setFilterModalPreview(null);
            await layerOps.handleConfirmProfessionalFilter(mode, fType, lId, customData);
          }}
          onCancel={() => {
            setFilterModalPreview(null);
            closeModal();
          }}
        />
      )}

      {activeModal.type === 'smart-object-edit' && (
        <SmartObjectContentModal
          isOpen
          layer={layers.find(l => l.id === activeModal.layerId)}
          onClose={closeModal}
          onSave={layerOps.handleUpdateSmartObjectContent}
        />
      )}

      {activeModal.type === 'color-settings' && (
        <ColorSettingsModal
          isOpen
          onClose={closeModal}
          settings={colorSettings}
          onSave={nextSettings => {
            updateColorSettings(() => nextSettings);
            if (docRef.current.blendColorPolicy !== nextSettings.blendColorPolicy) {
              const nextDoc = {
                ...docRef.current,
                blendColorPolicy: nextSettings.blendColorPolicy,
              };
              docRef.current = nextDoc;
              setDoc(nextDoc);
            }
          }}
        />
      )}

      {(activeModal.type === 'assign-profile' || activeModal.type === 'convert-profile') && (
        <ProfileTransformModal
          isOpen
          mode={activeModal.type === 'assign-profile' ? 'assign' : 'convert'}
          onClose={closeModal}
          document={doc}
          activeLayer={activeLayerObj}
          colorSettings={colorSettings}
          onConfirmAssign={layerOps.handleAssignProfile}
          onConfirmConvert={layerOps.handleConvertToProfile}
        />
      )}

      {activeModal.type === 'soft-proof' && (
        <SoftProofModal
          isOpen
          onClose={closeModal}
          softProof={colorSettings.softProof}
          customProfiles={colorSettings.customProfiles}
          onAddCustomProfile={(rec: CustomIccProfileRecord) =>
            updateColorSettings(prev => ({
              ...prev,
              customProfiles: [...(prev.customProfiles || []), rec],
            }))
          }
          onApply={(nextProof: SoftProofConfig) =>
            updateColorSettings(prev => ({
              ...prev,
              softProof: nextProof,
              viewColorMode: nextProof.gamutWarningEnabled ? 'gamut-warning' : 'soft-proof',
            }))
          }
        />
      )}

      {activeModal.type === 'profile-mismatch' && (
        <ProfileImportWarningModal
          isOpen
          fileName={activeModal.file.name}
          nativeW={activeModal.nativeW}
          nativeH={activeModal.nativeH}
          detectedProfileName={activeModal.detectedProfileName}
          targetProfileName={activeModal.targetProfileName}
          isMissingProfile={activeModal.isMissingProfile}
          cicpSummary={activeModal.cicpSummary}
          onResolve={decision => void projectLifecycle.handleResolveProfileMismatch(decision)}
        />
      )}

      {activeModal.type === 'layer-styles' && (
        <LayerStylesModal
          isOpen
          layer={layers.find(l => l.id === activeModal.layerId)}
          onClose={closeModal}
          onPreviewLayerStyles={onPreviewLayerStyles}
          onCommitLayerStyles={onCommitLayerStyles}
        />
      )}

      {activeModal.type === 'plugins-manager' && (
        <PluginsModal
          isOpen
          onClose={closeModal}
          installedPlugins={pluginSystem.installedPlugins}
          runtimeMap={pluginSystem.runtimeMap}
          pluginLogsById={pluginSystem.pluginLogsById}
          pendingPackage={pluginSystem.pendingPackage}
          isBusy={pluginSystem.isBusyPluginOp}
          onStagePluginFile={pluginSystem.stagePluginFileForReview}
          onStagePluginUrl={pluginSystem.stagePluginFromUrl}
          onStageStarterPlugin={pluginSystem.stageStarterPluginForReview}
          onStageStarterStudioPack={pluginSystem.stageStarterStudioPackForReview}
          onStageCatalogPlugin={pluginSystem.stageCatalogPluginForReview}
          onCancelPendingPackage={pluginSystem.cancelPendingPackage}
          onConfirmInstall={pluginSystem.confirmPendingPackageInstall}
          onTogglePluginEnabled={pluginSystem.handleTogglePluginEnabled}
          onUninstallPlugin={pluginSystem.handleUninstallPlugin}
          onClearPluginLogs={pluginSystem.clearPluginLogs}
          onRunFilter={pluginSystem.openPluginFilter}
          onRunCommand={async (...args) => { await pluginSystem.runPluginCommand(...args); }}
          onOpenPanel={pluginSystem.openPluginPanel}
        />
      )}

      {activeModal.type === 'plugin-filter-run' && (() => {
        const plugin = pluginSystem.installedPlugins.find(
          p => p.id === activeModal.pluginId
        );
        const filter = plugin?.manifest.contributes.filters?.find(
          f => f.id === activeModal.filterId
        );
        return (
          <PluginFilterModal
            isOpen
            plugin={plugin}
            filter={filter}
            doc={doc}
            activeLayer={activeLayerObj}
            onPreviewFilterBuffer={pluginSystem.previewPluginFilterBuffer}
            onApply={async (...args) => { await pluginSystem.applyPluginFilterToActiveLayer(...args); }}
            onClose={closeModal}
          />
        );
      })()}

      {activeModal.type === 'plugin-panel-run' && (() => {
        const plugin = pluginSystem.installedPlugins.find(
          p => p.id === activeModal.pluginId
        );
        const panel = plugin?.manifest.contributes.panels?.find(
          pn => pn.id === activeModal.panelId
        );
        return (
          <PluginPanelModal
            isOpen
            plugin={plugin}
            panel={panel}
            activeLayerName={activeLayerObj?.name}
            onExecuteAction={pluginSystem.runPluginPanelAction}
            onClose={closeModal}
          />
        );
      })()}

      {activeModal.type === 'macros-batch' && (
        <MacrosBatchModal
          isOpen
          onClose={closeModal}
        />
      )}

      {activeModal.type === 'pbr-3d-preview' && (
        <Pbr3dPreviewModal
          isOpen
          onClose={closeModal}
          document={doc}
          layers={layers}
          activeLayerId={activeLayerId}
        />
      )}

      {Boolean(projectLifecycle.importProgress?.isOpen) && (
        <ProjectImportModal
          progress={projectLifecycle.importProgress}
          onDismiss={projectLifecycle.dismissImportProgress}
        />
      )}
    </Suspense>
  );
};
