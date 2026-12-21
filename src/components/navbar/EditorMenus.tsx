import React from 'react';
import {
  Undo2, Redo2, Maximize2, Sparkles, Split, Layers, Sliders, FlipHorizontal, FlipVertical,
  Trash2, Copy, Type, Magnet, Grid, FilePlus, FolderPlus, Paintbrush, Scissors, ClipboardPaste,
  BoxSelect, BookmarkPlus, FolderInput, Expand, Shrink, Contrast, RotateCcw, RotateCw, ScanSearch,
  Image as ImageIcon, Crop, Palette, Eye, AlertTriangle, CornerDownRight, Puzzle, LayoutPanelLeft,
  History, Ruler, Blend, Group, Merge, Wand2, Box,
} from 'lucide-react';
import { DEFAULT_KEYBOARD_SHORTCUTS } from '../../constants/shortcuts';
import { PIXEL_ADJUSTMENT_TYPES } from '../../types/adjustments';
import { COMPOSITION_GUIDE_OPTIONS } from '../../utils/compositionGuides';
import { AdjustmentIcon } from '../RightPanel/AdjustmentIcon';
import { pixelRestriction } from '../../filters/target';
import { FILTER_MENU_CATEGORIES, getFilterDescriptor, isSpecialEffectLayerFilterType } from '../../filters/registry';
import { getProfileShortLabel } from '../../utils/colorManagement/iccProfiles';
import { requestExternalZoom } from '../../state/editorUiStore';
import { Submenu } from './Submenu';
import { Divider, Item, Menu } from './Menu';
import type { NavbarProps } from './types';
import { useI18n } from '../../i18n/useI18n';
import {
  getLocalizedAdjustmentName,
  getLocalizedFilterCategoryLabel,
  getLocalizedFilterName,
  getLocalizedGuideOption,
} from '../../i18n/domainLabels';

const ctrl = (key: string) => 'Ctrl+' + key.toUpperCase();
const ctrlShift = (key: string) => 'Ctrl+Shift+' + key.toUpperCase();

export function EditorMenus({ options }: { options: NavbarProps }) {
  const { t } = useI18n();
  return <>
    <Menu id="edicion" label={t.nav.edit}><Edit options={options}/></Menu>
    <Menu id="imagen" label={t.nav.image}><ImageMenu options={options}/></Menu>
    <Menu id="capa" label={t.nav.layer}><LayerMenu options={options}/></Menu>
    <Menu id="seleccionar" label={t.nav.select}><Selection options={options}/></Menu>
    <Menu id="filtro" label={t.nav.filter}><Filters options={options}/></Menu>
    <Menu id="vista" label={t.nav.view}><View options={options}/></Menu>
    <Menu id="ventana" label={t.nav.window}><Panels options={options}/></Menu>
  </>;
}

function Edit({ options: p }: { options: NavbarProps }) {
  const { tr } = useI18n();
  const sc = p.shortcuts ?? DEFAULT_KEYBOARD_SHORTCUTS;
  const blocked = !p.activeLayerType || p.layerLocked;
  const transformDisabled = blocked || !p.canTransform;
  return <>
    <Item label={tr('Deshacer', 'Undo')} icon={<Undo2/>} shortcut={ctrl(sc.undo)} disabled={!p.canUndo} onSelect={p.onUndo}/>
    <Item label={tr('Rehacer', 'Redo')} icon={<Redo2/>} shortcut={ctrl(sc.redo)} disabled={!p.canRedo} onSelect={p.onRedo}/>
    <Divider/>
    <Item label={tr('Transformación libre', 'Free transform')} icon={<Maximize2/>} disabled={transformDisabled}
      shortcut={ctrl(sc.transform) + ' / Alt+' + sc.transform.toUpperCase()} onSelect={p.onFreeTransform}/>
    <Item label={tr('Voltear Horizontal', 'Flip horizontal')} icon={<FlipHorizontal/>} disabled={blocked} onSelect={p.onFlipHorizontal}/>
    <Item label={tr('Voltear Vertical', 'Flip vertical')} icon={<FlipVertical/>} disabled={blocked} onSelect={p.onFlipVertical}/>
    <Divider/>
    <Item label={tr('Copiar selección', 'Copy selection')} icon={<Copy/>} shortcut="Ctrl+C" disabled={!p.canCopySelection} onSelect={p.onCopySelection}/>
    <Item label={tr('Cortar selección', 'Cut selection')} icon={<Scissors/>} shortcut="Ctrl+X" disabled={!p.canCutSelection || p.layerLocked} onSelect={p.onCutSelection}/>
    <Item label={tr('Pegar como capa', 'Paste as layer')} icon={<ClipboardPaste/>} shortcut="Ctrl+V" onSelect={p.onPasteFromClipboardOrSelection ?? p.onPasteSelection}/>
    <Divider/>
    <Item testId="menu-edicion-color-settings" label={tr('Ajustes de color...', 'Color settings...')} icon={<Palette/>} onSelect={p.onOpenColorSettings}/>
  </>;
}

function Adjustments({ options: p, layer = false }: { options: NavbarProps; layer?: boolean }) {
  const { tr, locale } = useI18n();
  const reason = layer
    ? (p.rendererCapabilities?.supportsAdjustmentLayers === false ? tr('Motor incompatible.', 'Incompatible engine.') : undefined)
    : pixelRestriction(p.activeLayerType, p.layerLocked);
  return <Submenu id={layer ? 'capa-ajustes' : 'imagen-ajustes'} label={layer ? tr('Nueva capa de ajuste', 'New adjustment layer') : tr('Ajustes', 'Adjustments')}
    panelId={layer ? 'menu-capa-ajustes-submenu' : 'menu-imagen-ajustes-submenu'} icon={<Sliders size={14}/>}>
    {PIXEL_ADJUSTMENT_TYPES.map(type => <Item key={type} label={getLocalizedAdjustmentName(type, locale)}
      testId={(layer ? 'menu-capa-adj-' : 'menu-imagen-adj-') + type}
      icon={<AdjustmentIcon type={type}/>} disabled={!!reason} title={reason}
      onSelect={() => layer ? p.onAddAdjustmentLayer?.(type) : p.onApplyImageAdjustment?.(type)}/>)}
  </Submenu>;
}

function ImageMenu({ options: p }: { options: NavbarProps }) {
  const { tr } = useI18n();
  const doc = p.document;
  const profile = doc.workingProfile || doc.colorSpace;
  return <>
    <Adjustments options={p}/>
    <Item testId="menu-imagen-size-btn" label={tr('Tamaño de imagen...', 'Image size...')} icon={<ImageIcon/>} onSelect={p.onOpenImageSize}/>
    <Item testId="menu-imagen-canvas-size-btn" label={tr('Tamaño de lienzo...', 'Canvas size...')} icon={<Crop/>} onSelect={p.onOpenCanvasSize}/>
    <Divider/>
    <Submenu id="imagen-colorspace" panelId="menu-imagen-colorspace-submenu" label={tr('Perfil de color', 'Color profile')} icon={<Palette size={14}/>}
      detail={getProfileShortLabel(profile, doc.workingProfileName)}>
      <Item testId="menu-imagen-colorspace-srgb" label="sRGB" checked={profile === 'srgb'} onSelect={() => p.onChangeDocumentColorSpace?.('srgb')}/>
      <Item testId="menu-imagen-colorspace-p3" label="Display P3" checked={profile === 'display-p3'} onSelect={() => p.onChangeDocumentColorSpace?.('display-p3')}/>
      <Divider/>
      <Item testId="menu-imagen-assign-profile" label={tr('Asignar perfil...', 'Assign profile...')} onSelect={p.onOpenAssignProfile}/>
      <Item testId="menu-imagen-convert-profile" label={tr('Convertir a perfil...', 'Convert to profile...')} onSelect={p.onOpenConvertProfile}/>
    </Submenu>
    <Submenu id="imagen-rotacion" panelId="menu-imagen-rotacion-submenu" label={tr('Rotación de imagen', 'Image rotation')} icon={<RotateCw size={14}/>}>
      {([
        ['cw90', tr('90° a la derecha', '90° clockwise'), RotateCw],
        ['ccw90', tr('90° a la izquierda', '90° counter-clockwise'), RotateCcw],
        ['180', '180°', RotateCw],
        ['flip-h', tr('Voltear lienzo horizontalmente', 'Flip canvas horizontal'), FlipHorizontal],
        ['flip-v', tr('Voltear lienzo verticalmente', 'Flip canvas vertical'), FlipVertical],
      ] as const).map(([op, label, Icon]) =>
        <Item key={op} testId={'menu-imagen-rot-' + op.replace('-','')} label={label} icon={<Icon/>} onSelect={() => p.onRotateDocument?.(op)}/>)}
    </Submenu>
  </>;
}

function LayerMenu({ options: p }: { options: NavbarProps }) {
  const { tr } = useI18n();
  const sc = p.shortcuts ?? DEFAULT_KEYBOARD_SHORTCUTS;
  const clip = p.clippingMenuState;
  const multi = p.selectedCount > 1;
  const noAdjustments = p.rendererCapabilities?.supportsAdjustmentLayers === false;
  const localizedClipLabel = clip?.toggleLabel
    ? (clip.toggleLabel.includes('Soltar')
        ? tr(clip.toggleLabel, 'Release clipping mask')
        : tr(clip.toggleLabel, 'Create clipping mask'))
    : tr('Crear máscara de recorte', 'Create clipping mask');
  return <>
    <Item label={tr('Nueva capa', 'New layer')} icon={<FilePlus/>} onSelect={p.onAddEmptyLayer}/>
    <Item label={tr('Nueva carpeta', 'New folder')} icon={<FolderPlus/>} onSelect={p.onAddFolder}/>
    <Item label={multi ? tr('Duplicar capas', 'Duplicate layers') : tr('Duplicar capa', 'Duplicate layer')} icon={<Copy/>} disabled={!p.activeLayerType}
      shortcut={p.hasSelection ? undefined : ctrl(sc.duplicate)} onSelect={p.onDuplicateActiveLayer}/>
    {p.hasSelection && <Item label={tr('Duplicar selección', 'Duplicate selection')} icon={<BoxSelect/>} shortcut={ctrl(sc.duplicate)}
      disabled={!p.canCopySelection} onSelect={p.onDuplicateSelection}/>}
    <Item label={tr('Agrupar capas', 'Group layers')} icon={<Group/>} shortcut={ctrl(sc.groupLayers)} disabled={!p.activeLayerType || p.layerLocked} onSelect={p.onGroupLayers}/>
    <Item label={tr('Combinar capas', 'Merge layers')} icon={<Merge/>} shortcut={ctrl(sc.mergeLayers)} disabled={!p.canMerge} onSelect={p.onMergeLayers}/>
    <Divider/>
    <Item testId="menu-capa-clipping-mask" label={localizedClipLabel} icon={<CornerDownRight/>}
      shortcut="Ctrl+Alt+G" disabled={!clip?.canToggle} onSelect={p.onToggleClippingMask}/>
    {clip?.canReleaseGroup && <Item testId="menu-capa-release-clipping-group" label={tr('Soltar grupo de recorte', 'Release clipping group')} onSelect={p.onReleaseClippingGroup}/>}
    {clip?.canMergeClippingGroup && <Item testId="menu-capa-merge-clipping-group" label={tr('Combinar grupo de recorte', 'Merge clipping group')} onSelect={p.onMergeClippingGroup}/>}
    <Item testId="menu-capa-layer-styles" label={tr('Estilos de capa...', 'Layer styles...')} icon={<Sparkles/>} disabled={!p.activeLayerType || p.activeLayerType === 'group' || p.layerLocked} onSelect={p.onOpenLayerStyles}/>
    <Divider/>
    <Adjustments options={p} layer/>
    <Item label={tr('Color uniforme...', 'Solid color...')} icon={<Palette/>} disabled={noAdjustments} onSelect={() => p.onAddAdjustmentLayer?.('color-fill')}/>
    <Item label={tr('Capa de degradado editable', 'Editable gradient layer')} icon={<Blend/>} onSelect={p.onAddGradientLayer}/>
    <Item label={tr('Relleno degradado...', 'Gradient fill...')} icon={<Contrast/>} disabled={noAdjustments} onSelect={() => p.onAddAdjustmentLayer?.('gradient-fill')}/>
    <Divider/>
    <Item label={tr('Eliminar capa', 'Delete layer')} icon={<Trash2/>} disabled={!p.activeLayerType || p.layerLocked} onSelect={p.onDeleteActiveLayer}/>
  </>;
}

function Selection({ options: p }: { options: NavbarProps }) {
  const { tr } = useI18n();
  const sc = p.shortcuts ?? DEFAULT_KEYBOARD_SHORTCUTS;
  const none = !p.hasSelection;
  return <>
    <Item label={tr('Todo', 'Select all')} icon={<BoxSelect/>} shortcut={ctrl(sc.selectAll)} onSelect={p.onSelectAll}/>
    <Item label={tr('Deseleccionar', 'Deselect')} shortcut={ctrl(sc.deselect)} disabled={none} onSelect={p.onDeselect}/>
    <Item label={tr('Invertir selección', 'Invert selection')} shortcut={ctrlShift(sc.invertSelection)} disabled={none} onSelect={p.onInvertSelection}/>
    <Item label={tr('Desde transparencia de capa', 'From layer transparency')} disabled={!p.canCopySelection} icon={<Layers/>} onSelect={p.onSelectFromTransparency}/>
    <Divider/>
    {([
      ['expand', tr('Expandir...', 'Expand...'), Expand],
      ['contract', tr('Contraer...', 'Contract...'), Shrink],
      ['smooth', tr('Suavizar...', 'Smooth...'), Blend],
      ['feather', tr('Desvanecer...', 'Feather...'), Contrast],
    ] as const).map(([kind, label, Icon]) =>
      <Item key={kind} label={label} icon={<Icon/>} disabled={none} onSelect={() => p.onOpenModifySelection?.(kind)}/>)}
    <Divider/>
    <Item label={tr('Selección inteligente', 'Smart selection')} icon={<Sparkles/>} testId="menu-ai-select-btn" shortcut={sc.aiSelect.toUpperCase()} onSelect={p.onActivateAiSelect}/>
    <Item label={tr('Detectar objetos', 'Detect objects')} icon={<ScanSearch/>} testId="menu-ai-detect-btn" onSelect={p.onAiDetectObjects}/>
    <Item label={tr('Relleno con IA', 'AI fill (inpaint)')} icon={<Paintbrush/>} testId="menu-ai-inpaint-btn" disabled={none} onSelect={p.onAiInpaintSelection}/>
    <Divider/>
    <Item label={tr('Guardar selección...', 'Save selection...')} icon={<BookmarkPlus/>} disabled={none} onSelect={p.onOpenSaveSelection}/>
    <Item label={tr('Cargar selección...', 'Load selection...')} icon={<FolderInput/>} disabled={!p.savedSelectionsCount} onSelect={p.onOpenLoadSelection}/>
  </>;
}

function Filters({ options: p }: { options: NavbarProps }) {
  const { tr, locale } = useI18n();
  const sc = p.shortcuts ?? DEFAULT_KEYBOARD_SHORTCUTS;
  const reason = pixelRestriction(p.activeLayerType, p.layerLocked);
  const raster = p.activeLayerType === 'raster';
  return <>
    <Item testId="menu-filtro-item-camera-raw" label="Camera Raw…" shortcut={sc.invertSelection === 'a' ? undefined : 'Ctrl+Shift+A'} icon={<AdjustmentIcon type="camera-raw" />}
      disabled={!!reason} title={reason} onSelect={() => p.onOpenProfessionalFilter?.('camera-raw')} />
    <Divider />
    {FILTER_MENU_CATEGORIES.filter(cat => cat.category !== 'photo').map(cat =>
      <Submenu key={cat.category} id={'filter-' + cat.category} testId={'menu-filtro-cat-' + cat.category}
        panelId={'menu-filtro-submenu-' + cat.category} label={getLocalizedFilterCategoryLabel(cat.category, cat.label, locale)} icon={<Sparkles size={14}/>}>
        {cat.items.map(type => {
          const blocked = isSpecialEffectLayerFilterType(type) ? undefined : reason;
          const desc = getFilterDescriptor(type);
          return <Item key={type} testId={'menu-filtro-item-' + type} label={getLocalizedFilterName(type, desc.name, locale)}
            icon={<AdjustmentIcon type={type}/>} disabled={!!blocked} title={blocked}
            onSelect={() => p.onOpenProfessionalFilter?.(type)}/>;
        })}
      </Submenu>
    )}
    {(!!p.pluginFilters?.length || !!p.pluginCommands?.length) &&
      <Submenu id="plugins" testId="menu-filtro-plugins" panelId="menu-filtro-submenu-plugins" label="Plugins" icon={<Puzzle size={14}/>}>
        {p.pluginFilters?.map(({pluginId,filter,pluginName}) =>
          <Item key={'filter:' + pluginId + ':' + filter.id} testId={'menu-plugin-filter-' + pluginId + '-' + filter.id}
            label={filter.name} title={pluginName} onSelect={() => p.onRunPluginFilter?.(pluginId,filter.id)}/>)}
        {p.pluginCommands?.map(({pluginId,command,pluginName}) =>
          <Item key={'cmd:' + pluginId + ':' + command.id} testId={'menu-plugin-cmd-' + pluginId + '-' + command.id}
            label={command.name} title={pluginName} onSelect={() => p.onRunPluginCommand?.(pluginId,command.id)}/>)}
      </Submenu>}
    <Divider/>
    <Item label={tr('Curvas...', 'Curves...')} shortcut={ctrl(sc.curves)} disabled={!!reason} title={reason} onSelect={p.onOpenCurvesModal}/>
    <Item label={tr('Invertir colores', 'Invert colors')} shortcut={ctrl(sc.invert)} disabled={!!reason} title={reason} onSelect={() => p.onApplyFastFilter('invert')}/>
    {raster && <>
      {([
        ['grayscale', tr('Blanco y negro', 'Black & White')],
        ['sepia', 'Sepia'],
        ['blur', tr('Desenfoque rápido', 'Quick blur')],
        ['sharpen', tr('Enfoque rápido', 'Quick sharpen')],
      ] as const).map(([type, label]) =>
        <Item key={type} label={label} disabled={!!reason} title={reason} onSelect={() => p.onApplyFastFilter(type)}/>)}
    </>}
  </>;
}

function View({ options: p }: { options: NavbarProps }) {
  const { tr, locale } = useI18n();
  const sc = p.shortcuts ?? DEFAULT_KEYBOARD_SHORTCUTS;
  const snap = p.snapConfig;
  const mode = p.colorSettings?.viewColorMode;
  const count = p.guides?.length ?? 0;
  const guide = snap?.compositionGuide ?? 'none';
  const toggle = (key: 'enabled'|'snapToCanvas'|'snapToObjects'|'equalSpacing'|'snapToGrid'|'snapToGuides'|
    'showGrid'|'smartGuides'|'showGuides'|'lockGuides') => {
    const checked = snap?.[key] ?? (key === 'showGuides' || key === 'snapToGuides');
    return { checked, onSelect: () => p.onUpdateSnapConfig?.({ [key]: !checked }) };
  };
  const addGuide = (direction: 'horizontal' | 'vertical') => {
    if (snap?.showGuides === false) p.onUpdateSnapConfig?.({ showGuides: true });
    p.onAddGuide?.(direction, Math.round((direction === 'horizontal' ? p.document.height : p.document.width) / 2));
  };
  return <>
    <Item label={tr('Ajustar', 'Snap')} icon={<Magnet/>} shortcut={ctrl(sc.snapToggle)} {...toggle('enabled')}/>
    <Submenu id="snap" label={tr('Ajustar a', 'Snap to')} icon={<Magnet size={14}/>}>
      <Item label={tr('Lienzo', 'Canvas')} {...toggle('snapToCanvas')}/>
      <Item label={tr('Objetos y capas', 'Objects and layers')} {...toggle('snapToObjects')}/>
      <Item label={tr('Espaciado uniforme', 'Equal spacing')} {...toggle('equalSpacing')}/>
      <Item label={tr('Cuadrícula', 'Grid')} {...toggle('snapToGrid')}/>
      <Item testId="menu-snap-to-guides-btn" label={tr('Guías', 'Guides')} {...toggle('snapToGuides')}/>
    </Submenu>
    <Item label={tr('Guías inteligentes', 'Smart guides')} icon={<Sparkles/>} shortcut={ctrl(sc.smartGuides)} {...toggle('smartGuides')}/>
    <Item testId="menu-show-grid-btn" label={tr('Mostrar cuadrícula', 'Show grid')} icon={<Grid/>} shortcut={ctrl(sc.gridToggle)} {...toggle('showGrid')}/>
    <Submenu id="composition-guides" testId="menu-grid-guides-dropdown-btn" label={tr('Guías de composición', 'Composition guides')}
      detail={ctrlShift(sc.compositionGuideCycle)} icon={<Grid size={14}/>}>
      {COMPOSITION_GUIDE_OPTIONS.map(opt => {
        const loc = getLocalizedGuideOption(opt.id, opt, locale);
        return <Item key={opt.id} testId={'guide-opt-' + opt.id} label={loc.shortLabel} title={loc.label}
          checked={guide === opt.id} onSelect={() => p.onUpdateSnapConfig?.({ compositionGuide: opt.id })}/>;
      })}
    </Submenu>
    <Divider/>
    <Item testId="menu-show-guides-btn" label={tr('Mostrar guías', 'Show guides')} icon={<Ruler/>} {...toggle('showGuides')}/>
    <Item testId="menu-lock-guides-btn" label={tr('Bloquear guías', 'Lock guides')} {...toggle('lockGuides')}/>
    <Item testId="menu-add-h-guide-btn" label={tr('Guía horizontal al centro', 'Add horizontal center guide')} onSelect={() => addGuide('horizontal')}/>
    <Item testId="menu-add-v-guide-btn" label={tr('Guía vertical al centro', 'Add vertical center guide')} onSelect={() => addGuide('vertical')}/>
    <Item testId="menu-clear-ruler-guides-btn" label={`${tr('Borrar guías', 'Clear guides')} (${count})`} disabled={!count || snap?.lockGuides} onSelect={p.onClearGuides}/>
    <Item label={tr('Configurar ajuste y guías...', 'Snap and guide settings...')} icon={<Sliders/>} onSelect={p.onOpenSnapSettings}/>
    <Divider/>
    <Item testId="menu-flip-view-btn" label={tr('Voltear vista horizontal', 'Flip view horizontal')} icon={<FlipHorizontal/>} checked={p.viewFlipH}
      shortcut={sc.flipViewHorizontal.toUpperCase()} onSelect={p.onToggleFlipView}/>
    <Item testId="menu-flip-view-v-btn" label={tr('Voltear vista vertical', 'Flip view vertical')} icon={<FlipVertical/>} checked={p.viewFlipV}
      shortcut={'Shift+' + sc.flipViewVertical.toUpperCase()} onSelect={p.onToggleFlipViewVertical}/>
    <Item testId="menu-reset-view-btn" label={tr('Restaurar vista', 'Reset view')} icon={<RotateCcw/>}
      shortcut={sc.resetView.toUpperCase()} onSelect={p.onResetViewTransform}/>
    <Divider/>
    <Submenu id="proof" label={tr('Prueba de color', 'Proof colors')} icon={<Eye size={14}/>}>
      <Item testId="menu-vista-soft-proof-toggle" label={tr('Colores de prueba', 'Soft proofing')} checked={mode === 'soft-proof'} onSelect={p.onToggleSoftProof}/>
      <Item testId="menu-vista-soft-proof-setup" label={tr('Configurar prueba...', 'Proof setup...')} onSelect={p.onOpenSoftProofSetup}/>
      <Item testId="menu-vista-gamut-warning" label={tr('Advertencia de gama', 'Gamut warning')} icon={<AlertTriangle/>} checked={mode === 'gamut-warning'} onSelect={p.onToggleGamutWarning}/>
      <Item testId="menu-vista-compare-original" label={tr('Comparar con original', 'Compare with original')} icon={<Split/>} checked={p.colorSettings?.compareOriginal} onSelect={p.onToggleCompareOriginal}/>
      <Item testId="menu-vista-raw-unmanaged" label={tr('RGB sin gestión', 'Unmanaged RGB')} checked={mode === 'unmanaged-raw'} onSelect={p.onToggleRawUnmanaged}/>
    </Submenu>
  </>;
}

function Panels({ options: p }: { options: NavbarProps }) {
  const { t, tr } = useI18n();
  return <>
    <Item label={tr('Ajustar a pantalla', 'Fit to screen')} icon={<Maximize2/>} shortcut="Ctrl+0" onSelect={p.onFitToScreen}/>
    <Item label={tr('Tamaño real (100 %)', 'Actual size (100%)')} onSelect={() => requestExternalZoom(1)}/>
    <Item label={tr('Zoom al 200 %', 'Zoom to 200%')} onSelect={() => requestExternalZoom(2)}/>
    <Divider/>
    {([
      ['properties', t.sidebar.properties, Sliders],
      ['color', t.sidebar.color, Palette],
      ['brushes', t.sidebar.brushes, Paintbrush],
      ['history', t.sidebar.history, History],
    ] as const).map(([id, label, Icon]) =>
      <Item key={id} label={label} icon={<Icon/>} onSelect={() => p.onOpenPanel(id)}/>)}
    <Divider/>
    {p.onOpenPbr3dPreview && (
      <Item testId="menu-ventana-pbr3d-btn" label={t.nav.pbr3dPreview} icon={<Box/>} onSelect={p.onOpenPbr3dPreview}/>
    )}
    {p.onOpenMacrosBatch && (
      <Item testId="menu-ventana-macros-btn" label={t.nav.macrosAndBatch} icon={<Wand2/>} onSelect={p.onOpenMacrosBatch}/>
    )}
    <Item label={tr('Gestionar fuentes...', 'Manage fonts...')} icon={<Type/>} onSelect={p.onOpenFontsModal}/>
    {p.pluginPanels?.map(({pluginId,panel}) =>
      <Item key={pluginId + ':' + panel.id} testId={'menu-ventana-panel-' + pluginId + '-' + panel.id}
        label={panel.name} icon={<LayoutPanelLeft/>} onSelect={() => p.onOpenPluginPanel?.(pluginId,panel.id)}/>)}
    <Item label={tr('Gestionar plugins...', 'Manage plugins...')} icon={<Puzzle/>} testId="menu-ventana-plugins-btn" onSelect={p.onOpenPluginsManager}/>
  </>;
}
