# Cobertura de CAMALEON

Catálogo 6.4 · [Matriz por ID](cobertura.json) · [Criterios y actualización](../Plan-IA-CAMALEON.md#fase-8--cobertura-continua)

Instantánea sin documento de prueba ni bloqueos simulados. Incluye el paquete inicial de plugins. En la sesión real consulta `ui.inventory` para ver las contribuciones activas y los bloqueos transitorios.

| Familia | Total | Ejecutables | Asistidas | Bloqueadas | Pendientes | Con pruebas vinculadas |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| adjustment | 13 | 0 | 13 | 0 | 0 | 0 |
| context | 41 | 22 | 0 | 0 | 19 | 11 |
| filter | 29 | 1 | 28 | 0 | 0 | 0 |
| gesture | 17 | 15 | 0 | 0 | 2 | 1 |
| mcp | 1 | 0 | 1 | 0 | 0 | 0 |
| menu | 81 | 46 | 0 | 0 | 35 | 21 |
| modal | 35 | 23 | 0 | 0 | 12 | 9 |
| panel | 277 | 143 | 0 | 0 | 134 | 88 |
| plugin | 5 | 0 | 0 | 0 | 5 | 0 |
| shape | 6 | 6 | 0 | 0 | 0 | 0 |
| shortcut | 59 | 51 | 0 | 0 | 8 | 45 |
| text | 1 | 0 | 1 | 0 | 0 | 0 |
| tool | 29 | 29 | 0 | 0 | 0 | 0 |
| Total | 594 | 336 | 43 | 0 | 215 | 175 |

La última columna es transversal. Cuenta conjuntos de pruebas de comportamiento vinculados y validados por nombre, no resultados de ejecución. Las demás filas solo tienen comprobación de contrato en esta matriz.

Las tres rutas onUpdateSmartFilter cubren el control de visibilidad individual. No se ha verificado aquí cada parámetro específico de los filtros.

Los ejemplos params de la matriz usan los valores iniciales. Consultar ui.inventory para las variantes activas de pluma, marco y reflejos. El zoom por gesto cubre la escala centrada. onUpdateSnapConfig cubre ajuste, guías inteligentes, cuadrícula y guía de composición. Las aperturas solo muestran el diálogo. Curvas requiere una capa raster desbloqueada.

## Comandos del editor

Accesibles por MCP con sus restricciones — `app.openExport`, `canvas.action`, `canvas.configure`, `canvas.gesture`, `catalog.get`, `doc.inspect`, `doc.thumbnail`, `effects.action`, `effects.preview`, `effects.resolve`, `files.copy`, `layer.duplicate`, `layer.group`, `layer.opacity`, `layer.rename`, `layer.select`, `layer.visibility`, `mask.copy`, `mask.copyTo`, `mask.delete`, `mask.invert`, `mask.paste`, `mask.requestApply`, `mask.reset`, `mask.view`, `smartFilter.collapse`, `smartFilter.duplicate`, `smartFilter.move`, `smartFilter.select`, `smartFilter.stackVisibility`, `smartFilter.visibility`

Solo locales — `advanced.open`, `advanced.status`, `app.openCameraRaw`, `app.openMacros`, `app.openPbr3dPreview`, `app.openSettings`, `canvas.transform`, `canvas.view`, `canvas.workspace`, `doc.getInfo`, `files.create`, `files.open`, `history.redo`, `history.undo`, `operations.cancel`, `operations.list`, `recipe.play`, `recipe.start`, `recipe.stop`, `review.capture`, `review.compare`, `smartFilter.clear`, `smartFilter.copyTo`, `smartFilter.remove`, `ui.inventory`

Sin conjunto de pruebas vinculado — `advanced.open`, `advanced.status`, `app.openCameraRaw`, `app.openExport`, `app.openMacros`, `app.openPbr3dPreview`, `app.openSettings`, `canvas.action`, `canvas.configure`, `canvas.gesture`, `canvas.transform`, `canvas.view`, `catalog.get`, `doc.getInfo`, `doc.inspect`, `doc.thumbnail`, `effects.action`, `effects.preview`, `effects.resolve`, `files.copy`, `files.create`, `files.open`, `history.redo`, `history.undo`, `layer.duplicate`, `layer.group`, `layer.opacity`, `layer.visibility`, `operations.cancel`, `operations.list`, `recipe.play`, `recipe.start`, `recipe.stop`, `review.capture`, `review.compare`

## Brechas por familia

### adjustment

Con guía manual — `adjustment.brightness-contrast`, `adjustment.levels`, `adjustment.curves`, `adjustment.hue-saturation`, `adjustment.color-balance`, `adjustment.black-white`, `adjustment.photo-filter`, `adjustment.invert`, `adjustment.gradient-map`, `adjustment.posterize`, `adjustment.threshold`, `adjustment.color-fill`, `adjustment.gradient-fill`


### context

Sin guía ni comando — `context.LayerContextMenu.onClose`, `context.LayerContextMenu.onMergeLayers`, `context.LayerContextMenu.onExtractLayersFromFolder`, `context.LayerContextMenu.onDuplicateLayer`, `context.LayerContextMenu.onDeleteSelectedLayers`, `context.LayerContextMenu.onDeleteLayer`, `context.LayerContextMenu.onRasterizeLayer`, `context.LayerContextMenu.onUnpackSmartObject`, `context.LayerContextMenu.onToggleLock`, `context.LayerContextMenu.onOpenEditSmartObject`, `context.LayerContextMenu.onChangeFolderColor`, `context.LayerContextMenu.onReleaseClippingGroup`, `context.LayerContextMenu.onDuplicateClippingSet`, `context.LayerContextMenu.onMergeClippingGroup`, `context.LayerContextMenu.onCopyLayerStyle`, `context.LayerContextMenu.onPasteLayerStyle`, `context.LayerContextMenu.onClearLayerStyles`, `context.AdjustmentLayerPortalMenu.onSelect`, `context.AdjustmentLayerPortalMenu.onClose`

Con comando sin pruebas vinculadas — `context.LayerContextMenu.onSelectLayer`, `context.LayerContextMenu.onGroupSelectedLayers`, `context.LayerContextMenu.onDuplicateSelectedLayers`, `context.LayerContextMenu.onConvertToSmartObject`, `context.LayerContextMenu.onAddLayerMask`, `context.LayerContextMenu.onToggleMaskEnabled`, `context.LayerContextMenu.onStartRename`, `context.LayerContextMenu.onAddFilterMask`, `context.LayerContextMenu.onToggleFilterMaskEnabled`, `context.LayerContextMenu.onToggleClippingMask`, `context.LayerContextMenu.onOpenLayerStyles`


### filter

Con guía manual — `filter.gaussian-blur`, `filter.field-blur`, `filter.motion-blur`, `filter.bokeh-blur`, `filter.tilt-shift`, `filter.smart-sharpen`, `filter.reduce-noise`, `filter.add-noise`, `filter.bloom`, `filter.halftone`, `filter.mosaic`, `filter.chromatic-aberration`, `filter.lens-flare`, `filter.glassmorphism`, `filter.neon-glow`, `filter.vignette`, `filter.duotone-tritone`, `filter.liquify`, `filter.glass`, `filter.rgb-glitch`, `filter.prism-dispersion`, `filter.normal-map`, `filter.height-map`, `filter.roughness-map`, `filter.ambient-occlusion`, `filter.curvature-map`, `filter.seamless-texture`, `filter.channel-packing`

Con comando sin pruebas vinculadas — `filter.camera-raw`


### gesture

Sin guía ni comando — `gesture.layers.range`, `gesture.gradient.stops`

Con comando sin pruebas vinculadas — `gesture.viewport.pan`, `gesture.brush.sample`, `gesture.select.duplicate`, `gesture.marquee.square`, `gesture.marquee.center`, `gesture.pen.angle`, `gesture.pen.close`, `gesture.gradient.bypassSnap`, `gesture.gradient.angle`, `gesture.select.axis`, `gesture.brush.segment`, `gesture.eraser.segment`, `gesture.clone.sample`, `gesture.layers.toggle`


### mcp

Con guía manual — `mcp.session`


### menu

Sin guía ni comando — `menu.Navbar.onUpdateDocumentName`, `menu.Navbar.onHome`, `menu.Navbar.onSaveProject`, `menu.Navbar.onSaveProjectAs`, `menu.Navbar.onImportFiles`, `menu.Navbar.onDuplicateSelection`, `menu.Navbar.onMergeLayers`, `menu.Navbar.onOpenPanel`, `menu.Navbar.onFileError`, `menu.Navbar.onDeleteActiveLayer`, `menu.Navbar.onFlipHorizontal`, `menu.Navbar.onFlipVertical`, `menu.Navbar.onApplyFastFilter`, `menu.Navbar.onOpenProfessionalFilter`, `menu.Navbar.onAddGuide`, `menu.Navbar.onClearGuides`, `menu.Navbar.onAddGradientLayer`, `menu.Navbar.onAddFolder`, `menu.Navbar.onSelectFromTransparency`, `menu.Navbar.onCopySelection`, `menu.Navbar.onCutSelection`, `menu.Navbar.onPasteSelection`, `menu.Navbar.onPasteFromClipboardOrSelection`, `menu.Navbar.onAiDetectObjects`, `menu.Navbar.onAiInpaintSelection`, `menu.Navbar.onApplyImageAdjustment`, `menu.Navbar.onRotateDocument`, `menu.Navbar.onChangeDocumentColorSpace`, `menu.Navbar.onReleaseClippingGroup`, `menu.Navbar.onMergeClippingGroup`, `menu.Navbar.onOpenRecoveryDraft`, `menu.Navbar.onDiscardDraft`, `menu.Navbar.onClearRecentProjects`, `menu.Navbar.onRunPluginFilter`, `menu.Navbar.onRunPluginCommand`

Con comando sin pruebas vinculadas — `menu.Navbar.onUndo`, `menu.Navbar.onRedo`, `menu.Navbar.onNewDocument`, `menu.Navbar.onOpenProjectFile`, `menu.Navbar.onOpenProjectPicker`, `menu.Navbar.onSaveProjectCopy`, `menu.Navbar.onOpenExportModal`, `menu.Navbar.onOpenPbrBatchExport`, `menu.Navbar.onGroupLayers`, `menu.Navbar.onOpenSettingsModal`, `menu.Navbar.onDuplicateActiveLayer`, `menu.Navbar.onFreeTransform`, `menu.Navbar.onAddAdjustmentLayer`, `menu.Navbar.onAddEmptyLayer`, `menu.Navbar.onOpenImageSize`, `menu.Navbar.onOpenColorSettings`, `menu.Navbar.onOpenAssignProfile`, `menu.Navbar.onOpenConvertProfile`, `menu.Navbar.onOpenSoftProofSetup`, `menu.Navbar.onToggleClippingMask`, `menu.Navbar.onOpenLayerStyles`, `menu.Navbar.onOpenPluginsManager`, `menu.Navbar.onOpenPluginPanel`, `menu.Navbar.onOpenMacrosBatch`, `menu.Navbar.onOpenPbr3dPreview`


### modal

Sin guía ni comando — `modal.new-doc`, `modal.save-as`, `modal.recovery`, `modal.unsaved-changes-confirm`, `modal.research`, `modal.mask-selection-confirm`, `modal.rasterize-confirm`, `modal.raster-adj-confirm`, `modal.filter-confirm`, `modal.smart-object-edit`, `modal.profile-mismatch`, `modal.plugin-filter-run`

Con comando sin pruebas vinculadas — `modal.export`, `modal.pbr-batch-export`, `modal.settings`, `modal.image-size`, `modal.camera-raw`, `modal.layer-styles`, `modal.color-settings`, `modal.assign-profile`, `modal.convert-profile`, `modal.soft-proof`, `modal.plugins-manager`, `modal.macros-batch`, `modal.pbr-3d-preview`, `modal.plugin-panel-run`


### panel

Sin guía ni comando — `panel.ToolOptionsBar.onUpdateSettings`, `panel.ToolOptionsBar.onDeleteSelectedObject`, `panel.ToolOptionsBar.onUpdateCropBox`, `panel.ToolOptionsBar.onFlipHorizontal`, `panel.ToolOptionsBar.onFlipVertical`, `panel.ToolOptionsBar.onInstallFontFile`, `panel.ToolOptionsBar.onOpenBrushesPanel`, `panel.ToolOptionsBar.onUpdateSelectionSettings`, `panel.ToolOptionsBar.onAiDetectObjects`, `panel.ToolOptionsBar.onAiRemoveSelectedObject`, `panel.ToolOptionsBar.onClearDetectedObjects`, `panel.ToolOptionsBar.onUpdateActiveGradientLayer`, `panel.ToolOptionsBar.onApplyGradientTool`, `panel.ToolOptionsBar.onResetGradientTool`, `panel.ToolOptionsBar.onSaveGradientPreset`, `panel.ToolOptionsBar.onRenameGradientPreset`, `panel.ToolOptionsBar.onDuplicateGradientPreset`, `panel.ToolOptionsBar.onDeleteGradientPreset`, `panel.ToolOptionsBar.onClearCloneSource`, `panel.ToolOptionsBar.onUpdateSelectedVectorObject`, `panel.ToolOptionsBar.onConvertPathToSelection`, `panel.LayersPanel.onAddLayer`, `panel.LayersPanel.onAddFolder`, `panel.LayersPanel.onDeleteLayer`, `panel.LayersPanel.onDuplicateLayer`, `panel.LayersPanel.onToggleLock`, `panel.LayersPanel.onUpdateLayer`, `panel.LayersPanel.onMoveLayer`, `panel.LayersPanel.onSetLayerParent`, `panel.LayersPanel.onReorderLayers`, `panel.LayersPanel.onDuplicateAndReorderLayers`, `panel.LayersPanel.onExtractLayersFromFolder`, `panel.LayersPanel.onRasterizeLayer`, `panel.LayersPanel.onUnpackSmartObject`, `panel.LayersPanel.onMergeLayers`, `panel.LayersPanel.onDeleteSelectedLayers`, `panel.LayersPanel.onCommitHistory`, `panel.LayersPanel.onOpenFilterProperties`, `panel.LayersPanel.onSmartTransform`, `panel.LayersPanel.onOpenEditSmartObject`, `panel.LayersPanel.onSelectPixelsFromThumbnail`, `panel.LayersPanel.onOpenGradientEditor`, `panel.LayersPanel.onReleaseClippingGroup`, `panel.LayersPanel.onDuplicateClippingSet`, `panel.LayersPanel.onMergeClippingGroup`, `panel.LayersPanel.onCopyLayerStyle`, `panel.LayersPanel.onPasteLayerStyle`, `panel.LayersPanel.onClearLayerStyles`, `panel.HistoryPanel.onJumpToStep`, `panel.HistoryPanel.onSaveSnapshot`, `panel.HistoryPanel.onDeleteSnapshot`, `panel.HistoryPanel.onAddComment`, `panel.HistoryPanel.onToggleCommentResolved`, `panel.HistoryPanel.onDeleteComment`, `panel.ColorPanel.onColorChange`, `panel.CustomBrushesPanel.onSelectBrush`, `panel.CustomBrushesPanel.onAddCustomBrushes`, `panel.CustomBrushesPanel.onDeleteCustomBrush`, `panel.PropertiesPanel.onUpdateObject`, `panel.PropertiesPanel.onUpdateLayer`, `panel.PropertiesPanel.onUpdateMask`, `panel.PropertiesPanel.onCommitHistory`, `panel.PropertiesPanel.onCompareSmartFilterOriginal`, `panel.PropertiesPanel.onOpenLiquifyWorkspace`, `panel.PropertiesPanel.onUpdateFilterMask`, `panel.PropertiesPanel.onOpenEditSmartObject`, `panel.PropertiesPanel.onUpdateGradientLayer`, `panel.PropertiesPanel.onSaveGradientPreset`, `panel.PropertiesPanel.onRenameGradientPreset`, `panel.PropertiesPanel.onDuplicateGradientPreset`, `panel.PropertiesPanel.onDeleteGradientPreset`, `panel.PropertiesPanel.onRasterizeLayer`, `panel.PropertiesPanel.onChangeEyedropperTarget`, `panel.PropertiesPanel.onConvertActiveLayerToWorking`, `panel.PropertiesPanel.onUpdateTechnicalLayer`, `panel.PropertiesPanel.onForceRecomputeTechnicalLayer`, `panel.PropertiesPanel.onUpdateSpecialEffectLayer`, `panel.PropertiesPanel.onLocateBrightestFlare`, `panel.PropertiesPanel.onConvertPathToSelection`, `panel.RightSidebar.onColorChange`, `panel.RightSidebar.onAddLayer`, `panel.RightSidebar.onAddFolder`, `panel.RightSidebar.onDeleteLayer`, `panel.RightSidebar.onDuplicateLayer`, `panel.RightSidebar.onToggleLock`, `panel.RightSidebar.onUpdateLayer`, `panel.RightSidebar.onMoveLayer`, `panel.RightSidebar.onSetLayerParent`, `panel.RightSidebar.onReorderLayers`, `panel.RightSidebar.onDuplicateAndReorderLayers`, `panel.RightSidebar.onExtractLayersFromFolder`, `panel.RightSidebar.onRasterizeLayer`, `panel.RightSidebar.onUnpackSmartObject`, `panel.RightSidebar.onMergeLayers`, `panel.RightSidebar.onDeleteSelectedLayers`, `panel.RightSidebar.onUpdateVectorObject`, `panel.RightSidebar.onApplyAdjustments`, `panel.RightSidebar.onJumpToHistoryStep`, `panel.RightSidebar.onCommitHistory`, `panel.RightSidebar.onUpdateLayerMask`, `panel.RightSidebar.onSelectBrush`, `panel.RightSidebar.onAddCustomBrushes`, `panel.RightSidebar.onDeleteCustomBrush`, `panel.RightSidebar.onClearRequestedTopTab`, `panel.RightSidebar.onCompareSmartFilterOriginal`, `panel.RightSidebar.onOpenLiquifyWorkspace`, `panel.RightSidebar.onUpdateFilterMask`, `panel.RightSidebar.onSmartTransform`, `panel.RightSidebar.onOpenEditSmartObject`, `panel.RightSidebar.onSelectPixelsFromThumbnail`, `panel.RightSidebar.onUpdateGradientLayer`, `panel.RightSidebar.onSaveGradientPreset`, `panel.RightSidebar.onRenameGradientPreset`, `panel.RightSidebar.onDuplicateGradientPreset`, `panel.RightSidebar.onDeleteGradientPreset`, `panel.RightSidebar.onOpenGradientEditor`, `panel.RightSidebar.onChangeEyedropperTarget`, `panel.RightSidebar.onConvertActiveLayerToWorking`, `panel.RightSidebar.onReleaseClippingGroup`, `panel.RightSidebar.onDuplicateClippingSet`, `panel.RightSidebar.onMergeClippingGroup`, `panel.RightSidebar.onCopyLayerStyle`, `panel.RightSidebar.onPasteLayerStyle`, `panel.RightSidebar.onClearLayerStyles`, `panel.RightSidebar.onUpdateTechnicalLayer`, `panel.RightSidebar.onForceRecomputeTechnicalLayer`, `panel.RightSidebar.onUpdateSpecialEffectLayer`, `panel.RightSidebar.onLocateBrightestFlare`, `panel.RightSidebar.onConvertPathToSelection`, `panel.RightSidebar.onSaveVersionSnapshot`, `panel.RightSidebar.onDeleteVersionSnapshot`, `panel.RightSidebar.onAddDocumentComment`, `panel.RightSidebar.onToggleDocumentCommentResolved`, `panel.RightSidebar.onDeleteDocumentComment`

Con comando sin pruebas vinculadas — `panel.LayersHeaderControls.opacity`, `panel.Toolbar.onSelectTool`, `panel.ToolOptionsBar.onApplyCrop`, `panel.ToolOptionsBar.onCancelCrop`, `panel.ToolOptionsBar.onUpdateGradientSettings`, `panel.ToolOptionsBar.onSelectTool`, `panel.LayersPanel.onAddEmptyLayer`, `panel.LayersPanel.onToggleVisibility`, `panel.LayersPanel.onConvertToSmartObject`, `panel.LayersPanel.onGroupSelectedLayers`, `panel.LayersPanel.onDuplicateSelectedLayers`, `panel.LayersPanel.onAddAdjustmentLayer`, `panel.LayersPanel.onAddLayerMask`, `panel.LayersPanel.onToggleMaskLink`, `panel.LayersPanel.onToggleMaskEnabled`, `panel.LayersPanel.onAddSmartFilter`, `panel.LayersPanel.onAddFilterMask`, `panel.LayersPanel.onToggleFilterMaskLink`, `panel.LayersPanel.onToggleFilterMaskEnabled`, `panel.LayersPanel.onToggleClippingMask`, `panel.LayersPanel.onOpenLayerStyles`, `panel.PropertiesPanel.onSeparateTrail`, `panel.PropertiesPanel.onToggleMaskEnabled`, `panel.PropertiesPanel.onToggleMaskLink`, `panel.PropertiesPanel.onAddSmartFilter`, `panel.PropertiesPanel.onOpenCameraRaw`, `panel.PropertiesPanel.onToggleFilterMaskEnabled`, `panel.PropertiesPanel.onToggleFilterMaskLink`, `panel.PropertiesPanel.onOpenColorSettings`, `panel.PropertiesPanel.onOpenAssignProfile`, `panel.PropertiesPanel.onOpenConvertProfile`, `panel.PropertiesPanel.onSelectTool`, `panel.PropertiesPanel.onToggleClippingMask`, `panel.RightSidebar.onSelectLayer`, `panel.RightSidebar.onAddEmptyLayer`, `panel.RightSidebar.onToggleVisibility`, `panel.RightSidebar.onConvertToSmartObject`, `panel.RightSidebar.onGroupSelectedLayers`, `panel.RightSidebar.onDuplicateSelectedLayers`, `panel.RightSidebar.onSeparateTrail`, `panel.RightSidebar.onAddAdjustmentLayer`, `panel.RightSidebar.onAddLayerMask`, `panel.RightSidebar.onToggleMaskLink`, `panel.RightSidebar.onToggleMaskEnabled`, `panel.RightSidebar.onAddSmartFilter`, `panel.RightSidebar.onOpenCameraRaw`, `panel.RightSidebar.onAddFilterMask`, `panel.RightSidebar.onToggleFilterMaskLink`, `panel.RightSidebar.onToggleFilterMaskEnabled`, `panel.RightSidebar.onOpenColorSettings`, `panel.RightSidebar.onOpenAssignProfile`, `panel.RightSidebar.onOpenConvertProfile`, `panel.RightSidebar.onToggleClippingMask`, `panel.RightSidebar.onOpenLayerStyles`, `panel.RightSidebar.onSelectTool`


### plugin

Sin guía ni comando — `plugin.panel.camaleon-starter-color-harmonies.color-harmonies-panel`, `plugin.filter.camaleon-starter-procedural-noise.procedural-fbm-grain`, `plugin.command.camaleon-starter-social-guides.add-social-safe-zone`, `plugin.command.camaleon-starter-social-guides.add-youtube-title-safe`, `plugin.exporter.camaleon-starter-sprite-atlas.sprite-atlas-json`


### shape

Con comando sin pruebas vinculadas — `shape.rect`, `shape.ellipse`, `shape.triangle`, `shape.star`, `shape.polygon`, `shape.line`


### shortcut

Sin guía ni comando — `shortcut.ctrl.c`, `shortcut.ctrl.x`, `shortcut.ctrl.v`, `shortcut.ctrlShift.s`, `shortcut.save`, `shortcut.duplicate`, `shortcut.mergeLayers`, `shortcut.invert`

Con comando sin pruebas vinculadas — `shortcut.ctrl.o`, `shortcut.ctrlShift.z`, `shortcut.undo`, `shortcut.redo`, `shortcut.groupLayers`, `shortcut.transform`


### text

Con guía manual — `text.separateTrail`


### tool

Con comando sin pruebas vinculadas — `tool.select`, `tool.direct-select`, `tool.marquee-rect`, `tool.marquee-ellipse`, `tool.magic-wand`, `tool.select-brush`, `tool.lasso`, `tool.poly-lasso`, `tool.magnetic-lasso`, `tool.ai-select`, `tool.brush`, `tool.eraser`, `tool.clone-stamp`, `tool.healing-brush`, `tool.fill`, `tool.gradient`, `tool.eyedropper`, `tool.pen`, `tool.pen-freeform`, `tool.pen-curvature`, `tool.pen-add-point`, `tool.pen-delete-point`, `tool.pen-convert-point`, `tool.shape`, `tool.text`, `tool.crop`, `tool.hand`, `tool.rotate-view`, `tool.zoom`
