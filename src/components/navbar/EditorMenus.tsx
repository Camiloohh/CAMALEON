import React from 'react';
import {
  Undo2, Redo2, Maximize2, Sparkles, Split, Layers, Sliders, FlipHorizontal, FlipVertical,
  Trash2, Copy, Type, Magnet, Grid, FilePlus, FolderPlus, Paintbrush, Scissors, ClipboardPaste,
  BoxSelect, BookmarkPlus, FolderInput, Expand, Shrink, Contrast, RotateCcw, RotateCw, ScanSearch,
  Image as ImageIcon, Crop, Palette, Eye, AlertTriangle, CornerDownRight, Puzzle, LayoutPanelLeft,
  History, Ruler, Blend, Group, Merge,
} from 'lucide-react';
import { DEFAULT_KEYBOARD_SHORTCUTS } from '../../constants/shortcuts';
import { PIXEL_ADJUSTMENT_TYPES, getAdjustmentTypeName } from '../../types/adjustments';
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
import { Wand2, Box } from 'lucide-react';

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
  const sc = p.shortcuts ?? DEFAULT_KEYBOARD_SHORTCUTS;
  const blocked = !p.activeLayerType || p.layerLocked;
  const transformDisabled = blocked || !p.canTransform;
  return <>
    <Item label="Deshacer" icon={<Undo2/>} shortcut={ctrl(sc.undo)} disabled={!p.canUndo} onSelect={p.onUndo}/>
    <Item label="Rehacer" icon={<Redo2/>} shortcut={ctrl(sc.redo)} disabled={!p.canRedo} onSelect={p.onRedo}/>
    <Divider/>
    <Item label="Transformación libre" icon={<Maximize2/>} disabled={transformDisabled}
      shortcut={ctrl(sc.transform) + ' / Alt+' + sc.transform.toUpperCase()} onSelect={p.onFreeTransform}/>
    <Item label="Voltear Horizontal" icon={<FlipHorizontal/>} disabled={blocked} onSelect={p.onFlipHorizontal}/>
    <Item label="Voltear Vertical" icon={<FlipVertical/>} disabled={blocked} onSelect={p.onFlipVertical}/>
    <Divider/>
    <Item label="Copiar selección" icon={<Copy/>} shortcut="Ctrl+C" disabled={!p.canCopySelection} onSelect={p.onCopySelection}/>
    <Item label="Cortar selección" icon={<Scissors/>} shortcut="Ctrl+X" disabled={!p.canCutSelection || p.layerLocked} onSelect={p.onCutSelection}/>
    <Item label="Pegar como capa" icon={<ClipboardPaste/>} shortcut="Ctrl+V" onSelect={p.onPasteFromClipboardOrSelection ?? p.onPasteSelection}/>
    <Divider/>
    <Item testId="menu-edicion-color-settings" label="Ajustes de color..." icon={<Palette/>} onSelect={p.onOpenColorSettings}/>
  </>;
}

function Adjustments({ options: p, layer = false }: { options: NavbarProps; layer?: boolean }) {
  const reason = layer ? (p.rendererCapabilities?.supportsAdjustmentLayers === false ? 'Motor incompatible.' : undefined) : pixelRestriction(p.activeLayerType, p.layerLocked);
  return <Submenu id={layer ? 'capa-ajustes' : 'imagen-ajustes'} label={layer ? 'Nueva capa de ajuste' : 'Ajustes'}
    panelId={layer ? 'menu-capa-ajustes-submenu' : 'menu-imagen-ajustes-submenu'} icon={<Sliders size={14}/>}>
    {PIXEL_ADJUSTMENT_TYPES.map(type => <Item key={type} label={getAdjustmentTypeName(type)}
      testId={(layer ? 'menu-capa-adj-' : 'menu-imagen-adj-') + type}
      icon={<AdjustmentIcon type={type}/>} disabled={!!reason} title={reason}
      onSelect={() => layer ? p.onAddAdjustmentLayer?.(type) : p.onApplyImageAdjustment?.(type)}/>)}
  </Submenu>;
}

function ImageMenu({ options: p }: { options: NavbarProps }) {
  const doc = p.document;
  const profile = doc.workingProfile || doc.colorSpace;
  return <>
    <Adjustments options={p}/>
    <Item testId="menu-imagen-size-btn" label="Tamaño de imagen..." icon={<ImageIcon/>} onSelect={p.onOpenImageSize}/>
    <Item testId="menu-imagen-canvas-size-btn" label="Tamaño de lienzo..." icon={<Crop/>} onSelect={p.onOpenCanvasSize}/>
    <Divider/>
    <Submenu id="imagen-colorspace" panelId="menu-imagen-colorspace-submenu" label="Perfil de color" icon={<Palette size={14}/>}
      detail={getProfileShortLabel(profile, doc.workingProfileName)}>
      <Item testId="menu-imagen-colorspace-srgb" label="sRGB" checked={profile === 'srgb'} onSelect={() => p.onChangeDocumentColorSpace?.('srgb')}/>
      <Item testId="menu-imagen-colorspace-p3" label="Display P3" checked={profile === 'display-p3'} onSelect={() => p.onChangeDocumentColorSpace?.('display-p3')}/>
      <Divider/>
      <Item testId="menu-imagen-assign-profile" label="Asignar perfil..." onSelect={p.onOpenAssignProfile}/>
      <Item testId="menu-imagen-convert-profile" label="Convertir a perfil..." onSelect={p.onOpenConvertProfile}/>
    </Submenu>
    <Submenu id="imagen-rotacion" panelId="menu-imagen-rotacion-submenu" label="Rotación de imagen" icon={<RotateCw size={14}/>}>
      {([['cw90','90° a la derecha',RotateCw], ['ccw90','90° a la izquierda',RotateCcw],
        ['180','180°',RotateCw], ['flip-h','Voltear lienzo horizontalmente',FlipHorizontal],
        ['flip-v','Voltear lienzo verticalmente',FlipVertical]] as const).map(([op,label,Icon]) =>
        <Item key={op} testId={'menu-imagen-rot-' + op.replace('-','')} label={label} icon={<Icon/>} onSelect={() => p.onRotateDocument?.(op)}/>)}
    </Submenu>
  </>;
}

function LayerMenu({ options: p }: { options: NavbarProps }) {
  const sc = p.shortcuts ?? DEFAULT_KEYBOARD_SHORTCUTS;
  const clip = p.clippingMenuState;
  const multi = p.selectedCount > 1;
  const noAdjustments = p.rendererCapabilities?.supportsAdjustmentLayers === false;
  return <>
    <Item label="Nueva capa" icon={<FilePlus/>} onSelect={p.onAddEmptyLayer}/>
    <Item label="Nueva carpeta" icon={<FolderPlus/>} onSelect={p.onAddFolder}/>
    <Item label={multi ? 'Duplicar capas' : 'Duplicar capa'} icon={<Copy/>} disabled={!p.activeLayerType}
      shortcut={p.hasSelection ? undefined : ctrl(sc.duplicate)} onSelect={p.onDuplicateActiveLayer}/>
    {p.hasSelection && <Item label="Duplicar selección" icon={<BoxSelect/>} shortcut={ctrl(sc.duplicate)}
      disabled={!p.canCopySelection} onSelect={p.onDuplicateSelection}/>}
    <Item label="Agrupar capas" icon={<Group/>} shortcut={ctrl(sc.groupLayers)} disabled={!p.activeLayerType || p.layerLocked} onSelect={p.onGroupLayers}/>
    <Item label="Combinar capas" icon={<Merge/>} shortcut={ctrl(sc.mergeLayers)} disabled={!p.canMerge} onSelect={p.onMergeLayers}/>
    <Divider/>
    <Item testId="menu-capa-clipping-mask" label={clip?.toggleLabel ?? 'Crear máscara de recorte'} icon={<CornerDownRight/>}
      shortcut="Ctrl+Alt+G" disabled={!clip?.canToggle} onSelect={p.onToggleClippingMask}/>
    {clip?.canReleaseGroup && <Item testId="menu-capa-release-clipping-group" label="Soltar grupo de recorte" onSelect={p.onReleaseClippingGroup}/>}
    {clip?.canMergeClippingGroup && <Item testId="menu-capa-merge-clipping-group" label="Combinar grupo de recorte" onSelect={p.onMergeClippingGroup}/>}
    <Item testId="menu-capa-layer-styles" label="Estilos de capa..." icon={<Sparkles/>} disabled={!p.activeLayerType || p.activeLayerType === 'group' || p.layerLocked} onSelect={p.onOpenLayerStyles}/>
    <Divider/>
    <Adjustments options={p} layer/>
    <Item label="Color uniforme..." icon={<Palette/>} disabled={noAdjustments} onSelect={() => p.onAddAdjustmentLayer?.('color-fill')}/>
    <Item label="Capa de degradado editable" icon={<Blend/>} onSelect={p.onAddGradientLayer}/>
    <Item label="Relleno degradado..." icon={<Contrast/>} disabled={noAdjustments} onSelect={() => p.onAddAdjustmentLayer?.('gradient-fill')}/>
    <Divider/>
    <Item label="Eliminar capa" icon={<Trash2/>} disabled={!p.activeLayerType || p.layerLocked} onSelect={p.onDeleteActiveLayer}/>
  </>;
}

function Selection({ options: p }: { options: NavbarProps }) {
  const sc = p.shortcuts ?? DEFAULT_KEYBOARD_SHORTCUTS;
  const none = !p.hasSelection;
  return <>
    <Item label="Todo" icon={<BoxSelect/>} shortcut={ctrl(sc.selectAll)} onSelect={p.onSelectAll}/>
    <Item label="Deseleccionar" shortcut={ctrl(sc.deselect)} disabled={none} onSelect={p.onDeselect}/>
    <Item label="Invertir selección" shortcut={ctrlShift(sc.invertSelection)} disabled={none} onSelect={p.onInvertSelection}/>
    <Item label="Desde transparencia de capa" disabled={!p.canCopySelection} icon={<Layers/>} onSelect={p.onSelectFromTransparency}/>
    <Divider/>
    {([['expand','Expandir...',Expand],['contract','Contraer...',Shrink],['smooth','Suavizar...',Blend],
      ['feather','Desvanecer...',Contrast]] as const).map(([kind,label,Icon]) =>
      <Item key={kind} label={label} icon={<Icon/>} disabled={none} onSelect={() => p.onOpenModifySelection?.(kind)}/>)}
    <Divider/>
    <Item label="Selección inteligente" icon={<Sparkles/>} testId="menu-ai-select-btn" shortcut={sc.aiSelect.toUpperCase()} onSelect={p.onActivateAiSelect}/>
    <Item label="Detectar objetos" icon={<ScanSearch/>} testId="menu-ai-detect-btn" onSelect={p.onAiDetectObjects}/>
    <Item label="Relleno con IA" icon={<Paintbrush/>} testId="menu-ai-inpaint-btn" disabled={none} onSelect={p.onAiInpaintSelection}/>
    <Divider/>
    <Item label="Guardar selección..." icon={<BookmarkPlus/>} disabled={none} onSelect={p.onOpenSaveSelection}/>
    <Item label="Cargar selección..." icon={<FolderInput/>} disabled={!p.savedSelectionsCount} onSelect={p.onOpenLoadSelection}/>
  </>;
}

function Filters({ options: p }: { options: NavbarProps }) {
  const sc = p.shortcuts ?? DEFAULT_KEYBOARD_SHORTCUTS;
  const reason = pixelRestriction(p.activeLayerType, p.layerLocked);
  const raster = p.activeLayerType === 'raster';
  return <>
    <Item testId="menu-filtro-item-camera-raw" label="Camera Raw…" shortcut={sc.invertSelection === 'a' ? undefined : 'Ctrl+Shift+A'} icon={<AdjustmentIcon type="camera-raw" />}
      disabled={!!reason} title={reason} onSelect={() => p.onOpenProfessionalFilter?.('camera-raw')} />
    <Divider />
    {FILTER_MENU_CATEGORIES.filter(cat => cat.category !== 'photo').map(cat =>
      <Submenu key={cat.category} id={'filter-' + cat.category} testId={'menu-filtro-cat-' + cat.category}
        panelId={'menu-filtro-submenu-' + cat.category} label={cat.label} icon={<Sparkles size={14}/>}>
        {cat.items.map(type => {
          const blocked = isSpecialEffectLayerFilterType(type) ? undefined : reason;
          return <Item key={type} testId={'menu-filtro-item-' + type} label={getFilterDescriptor(type).name}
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
    <Item label="Curvas..." shortcut={ctrl(sc.curves)} disabled={!!reason} title={reason} onSelect={p.onOpenCurvesModal}/>
    <Item label="Invertir colores" shortcut={ctrl(sc.invert)} disabled={!!reason} title={reason} onSelect={() => p.onApplyFastFilter('invert')}/>
    {raster && <>
      {([['grayscale','Blanco y negro'],['sepia','Sepia'],['blur','Desenfoque rápido'],['sharpen','Enfoque rápido']] as const)
        .map(([type,label]) => <Item key={type} label={label} disabled={!!reason} title={reason} onSelect={() => p.onApplyFastFilter(type)}/>)}
    </>}
  </>;
}

function View({ options: p }: { options: NavbarProps }) {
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
    <Item label="Ajustar" icon={<Magnet/>} shortcut={ctrl(sc.snapToggle)} {...toggle('enabled')}/>
    <Submenu id="snap" label="Ajustar a" icon={<Magnet size={14}/>}>
      <Item label="Lienzo" {...toggle('snapToCanvas')}/>
      <Item label="Objetos y capas" {...toggle('snapToObjects')}/>
      <Item label="Espaciado uniforme" {...toggle('equalSpacing')}/>
      <Item label="Cuadrícula" {...toggle('snapToGrid')}/>
      <Item testId="menu-snap-to-guides-btn" label="Guías" {...toggle('snapToGuides')}/>
    </Submenu>
    <Item label="Guías inteligentes" icon={<Sparkles/>} shortcut={ctrl(sc.smartGuides)} {...toggle('smartGuides')}/>
    <Item testId="menu-show-grid-btn" label="Mostrar cuadrícula" icon={<Grid/>} shortcut={ctrl(sc.gridToggle)} {...toggle('showGrid')}/>
    <Submenu id="composition-guides" testId="menu-grid-guides-dropdown-btn" label="Guías de composición"
      detail={ctrlShift(sc.compositionGuideCycle)} icon={<Grid size={14}/>}>
      {COMPOSITION_GUIDE_OPTIONS.map(opt => <Item key={opt.id} testId={'guide-opt-' + opt.id} label={opt.shortLabel} title={opt.label}
        checked={guide === opt.id} onSelect={() => p.onUpdateSnapConfig?.({ compositionGuide: opt.id })}/>)}
    </Submenu>
    <Divider/>
    <Item testId="menu-show-guides-btn" label="Mostrar guías" icon={<Ruler/>} {...toggle('showGuides')}/>
    <Item testId="menu-lock-guides-btn" label="Bloquear guías" {...toggle('lockGuides')}/>
    <Item testId="menu-add-h-guide-btn" label="Guía horizontal al centro" onSelect={() => addGuide('horizontal')}/>
    <Item testId="menu-add-v-guide-btn" label="Guía vertical al centro" onSelect={() => addGuide('vertical')}/>
    <Item testId="menu-clear-ruler-guides-btn" label={'Borrar guías (' + count + ')'} disabled={!count || snap?.lockGuides} onSelect={p.onClearGuides}/>
    <Item label="Configurar ajuste y guías..." icon={<Sliders/>} onSelect={p.onOpenSnapSettings}/>
    <Divider/>
    <Item testId="menu-flip-view-btn" label="Voltear vista horizontal" icon={<FlipHorizontal/>} checked={p.viewFlipH}
      shortcut={sc.flipViewHorizontal.toUpperCase()} onSelect={p.onToggleFlipView}/>
    <Item testId="menu-flip-view-v-btn" label="Voltear vista vertical" icon={<FlipVertical/>} checked={p.viewFlipV}
      shortcut={'Shift+' + sc.flipViewVertical.toUpperCase()} onSelect={p.onToggleFlipViewVertical}/>
    <Item testId="menu-reset-view-btn" label="Restaurar vista" icon={<RotateCcw/>}
      shortcut={sc.resetView.toUpperCase()} onSelect={p.onResetViewTransform}/>
    <Divider/>
    <Submenu id="proof" label="Prueba de color" icon={<Eye size={14}/>}>
      <Item testId="menu-vista-soft-proof-toggle" label="Colores de prueba" checked={mode === 'soft-proof'} onSelect={p.onToggleSoftProof}/>
      <Item testId="menu-vista-soft-proof-setup" label="Configurar prueba..." onSelect={p.onOpenSoftProofSetup}/>
      <Item testId="menu-vista-gamut-warning" label="Advertencia de gama" icon={<AlertTriangle/>} checked={mode === 'gamut-warning'} onSelect={p.onToggleGamutWarning}/>
      <Item testId="menu-vista-compare-original" label="Comparar con original" icon={<Split/>} checked={p.colorSettings?.compareOriginal} onSelect={p.onToggleCompareOriginal}/>
      <Item testId="menu-vista-raw-unmanaged" label="RGB sin gestión" checked={mode === 'unmanaged-raw'} onSelect={p.onToggleRawUnmanaged}/>
    </Submenu>
  </>;
}

function Panels({ options: p }: { options: NavbarProps }) {
  const { t } = useI18n();
  return <>
    <Item label="Ajustar a pantalla" icon={<Maximize2/>} shortcut="Ctrl+0" onSelect={p.onFitToScreen}/>
    <Item label="Tamaño real (100 %)" onSelect={() => requestExternalZoom(1)}/>
    <Item label="Zoom al 200 %" onSelect={() => requestExternalZoom(2)}/>
    <Divider/>
    {([['properties','Propiedades',Sliders],['color','Color',Palette],['brushes','Pinceles',Paintbrush],
      ['history','Historial',History]] as const).map(([id,label,Icon]) =>
      <Item key={id} label={label} icon={<Icon/>} onSelect={() => p.onOpenPanel(id)}/>)}
    <Divider/>
    {p.onOpenPbr3dPreview && (
      <Item testId="menu-ventana-pbr3d-btn" label={t.nav.pbr3dPreview} icon={<Box/>} onSelect={p.onOpenPbr3dPreview}/>
    )}
    {p.onOpenMacrosBatch && (
      <Item testId="menu-ventana-macros-btn" label={t.nav.macrosAndBatch} icon={<Wand2/>} onSelect={p.onOpenMacrosBatch}/>
    )}
    <Item label="Gestionar fuentes..." icon={<Type/>} onSelect={p.onOpenFontsModal}/>
    {p.pluginPanels?.map(({pluginId,panel}) =>
      <Item key={pluginId + ':' + panel.id} testId={'menu-ventana-panel-' + pluginId + '-' + panel.id}
        label={panel.name} icon={<LayoutPanelLeft/>} onSelect={() => p.onOpenPluginPanel?.(pluginId,panel.id)}/>)}
    <Item label="Gestionar plugins..." icon={<Puzzle/>} testId="menu-ventana-plugins-btn" onSelect={p.onOpenPluginsManager}/>
  </>;
}
