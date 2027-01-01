import {assistedIds,localRoutes} from './assistedRoutes';
import {editingRoutes,editingReason,type EditingState} from './editingRoutes';
import { panelRoutes, panelReason, type PanelState } from './panelRoutes';
import { workspaceRoutes, suggestion, workspaceReason, type WorkspaceState } from './workspaceRoutes';
import { stackRoutes, filterRoutes } from './smartFilterCommands';
import { bindings } from './uiBindings';
import { RESERVED_CTRL_SHORTCUTS, RESERVED_CTRL_SHIFT_SHORTCUTS, CTRL_SHIFT_SHORTCUT_KEYS, CTRL_SHORTCUT_KEYS, SHIFT_SHORTCUT_KEYS, DEFAULT_KEYBOARD_SHORTCUTS } from '../constants/shortcuts';
import { getEditorCatalog } from './editorCatalog';

const edits=new Map(editingRoutes.map(r=>[r.id,r]));
const panels = new Map(panelRoutes.map(route=>[route.id,route]));
const commands: Record<string, string> = {
  ...Object.fromEntries([...filterRoutes,...stackRoutes].map(r=>[r.id,r.command])),
  'menu.Navbar.onNewDocument':'files.create', 'menu.Navbar.onOpenProjectFile':'files.open',
  'menu.Navbar.onOpenProjectPicker':'files.open', 'menu.Navbar.onSaveProjectCopy':'files.copy',
  'menu.Navbar.onAddEmptyLayer': 'canvas.action', 'menu.Navbar.onFreeTransform': 'canvas.action',
  'panel.LayersPanel.onAddEmptyLayer': 'canvas.action', 'panel.RightSidebar.onAddEmptyLayer': 'canvas.action',
  'panel.ToolOptionsBar.onApplyCrop': 'canvas.action', 'panel.ToolOptionsBar.onCancelCrop': 'canvas.action',
  'panel.ToolOptionsBar.onUpdateGradientSettings': 'canvas.configure',
  'panel.Toolbar.onSelectTool': 'canvas.configure', 'panel.ToolOptionsBar.onSelectTool': 'canvas.configure',
  'panel.PropertiesPanel.onSelectTool': 'canvas.configure', 'panel.RightSidebar.onSelectTool': 'canvas.configure',
  'shortcut.ctrl.o':'files.open','shortcut.ctrlShift.z':'history.redo',
  'shortcut.transform': 'canvas.action',
  'panel.LayersPanel.rename': 'layer.rename', 'panel.LayersHeaderControls.opacity': 'layer.opacity',
  'menu.Navbar.onDuplicateActiveLayer': 'layer.duplicate', 'menu.Navbar.onGroupLayers': 'layer.group',
  'shortcut.groupLayers': 'layer.group', 'gesture.layers.toggle': 'layer.select',
  'panel.LayersPanel.onSelectLayer': 'layer.select', 'panel.RightSidebar.onSelectLayer': 'layer.select',
  'panel.LayersPanel.onToggleVisibility': 'layer.visibility', 'panel.RightSidebar.onToggleVisibility': 'layer.visibility',
  'context.LayerContextMenu.onStartRename': 'layer.rename', 'context.LayerContextMenu.onSelectLayer': 'layer.select',
  ...Object.fromEntries(['panel.LayersPanel', 'panel.RightSidebar', 'context.LayerContextMenu'].flatMap(prefix => [
    [prefix + '.onDuplicateSelectedLayers', 'layer.duplicate'], [prefix + '.onGroupSelectedLayers', 'layer.group'],
  ])),
  'menu.Navbar.onUndo': 'history.undo', 'menu.Navbar.onRedo': 'history.redo',
  'shortcut.undo': 'history.undo', 'shortcut.redo': 'history.redo',
  'menu.Navbar.onOpenExportModal': 'app.openExport', 'modal.export': 'app.openExport',
  'menu.Navbar.onOpenSettingsModal': 'app.openSettings', 'modal.settings': 'app.openSettings',
  'menu.Navbar.onOpenMacrosBatch': 'app.openMacros', 'modal.macros-batch': 'app.openMacros',
  'menu.Navbar.onOpenPbr3dPreview': 'app.openPbr3dPreview', 'modal.pbr-3d-preview': 'app.openPbr3dPreview',
  'panel.PropertiesPanel.onOpenCameraRaw': 'app.openCameraRaw', 'panel.RightSidebar.onOpenCameraRaw': 'app.openCameraRaw',
  'modal.camera-raw': 'app.openCameraRaw', 'filter.camera-raw': 'app.openCameraRaw',
};
const gestures = {
  'viewport.zoom': 'Girar la rueda sobre el lienzo para cambiar el zoom',
  'viewport.pan': 'Espacio y arrastrar o arrastrar con el botón central para desplazar la vista',
  'brush.sample': 'Alt + clic con el pincel para tomar una muestra temporal',
  'select.duplicate': 'Alt y arrastrar para duplicar al mover',
  'marquee.square': 'Shift y arrastrar para mantener proporción 1 a 1',
  'marquee.center': 'Alt y arrastrar para extender el marco desde el centro',
  'pen.angle': 'Shift al colocar otro nodo para ajustar el segmento a múltiplos de 45 grados',
  'pen.close': 'Clic sobre el primer nodo tras colocar al menos tres para cerrar el trazado',
  'gradient.bypassSnap': 'Ctrl o Cmd al arrastrar el degradado para omitir el ajuste a guías',
  'gradient.angle': 'Shift al ajustar la dirección del degradado para fijar el ángulo',
  'select.axis': 'Shift y arrastrar para mover en un eje',
  'brush.segment': 'Clic inicial y Shift + clic para encadenar segmentos',
  'eraser.segment': 'Clic inicial y Shift + clic para borrar en línea',
  'clone.sample': 'Alt + clic para fijar el origen',
  'layers.range': 'Shift + clic para seleccionar un intervalo',
  'layers.toggle': 'Ctrl + clic para alternar una capa',
  'gradient.stops': 'Arrastrar una parada para cambiar su ubicación',
};

export type Contribution = {
  pluginId:string; pluginVersion:string; kind:'panel'|'command'|'filter'|'exporter'; id:string;
};
export const maskRoutes = ['panel.LayersPanel','context.LayerContextMenu','panel.RightSidebar','panel.PropertiesPanel'].flatMap(prefix=>
    ['Layer','Filter'].flatMap(kind=>{
      const name = kind==='Layer' && prefix==='panel.PropertiesPanel' ? 'Mask' : kind+'Mask';
      const maskTarget = kind==='Layer' ? 'mask' : 'filter-mask';
      const actions = [['Invert'+name,'mask.invert'],['Delete'+name,'mask.delete']];
      if (prefix==='panel.PropertiesPanel' || prefix==='panel.RightSidebar') actions.push(['Reset'+name,'mask.reset']);
      if (prefix!=='context.LayerContextMenu' || kind==='Layer')
        actions.push([kind==='Layer' ? 'ToggleMaskPreview' : 'ToggleFilterMaskPreview','mask.view']);
      return actions.map(([suffix,command])=>({id:prefix+'.on'+suffix,command,maskTarget}));
    }));
for (const prefix of ['panel.LayersPanel','context.LayerContextMenu','panel.RightSidebar','panel.PropertiesPanel']) {
  for (const action of ['Copy','Paste']) {
    for (const filter of [true,false]) {
      maskRoutes.push({id:prefix+'.on'+action+(filter?'FilterMask':'Mask'),command:'mask.'+action.toLowerCase(),
        maskTarget:filter?'filter-mask':'mask'});
    }
  }
  maskRoutes.push({id:prefix+'.onRequestApplyMask',command:'mask.requestApply',maskTarget:'mask'});
  if (prefix==='panel.LayersPanel' || prefix==='panel.RightSidebar')
    maskRoutes.push({id:prefix+'.onCopyMaskToLayer',command:'mask.copyTo',maskTarget:'mask'});
}
maskRoutes.push({id:'modal.apply-mask-confirm',command:'mask.requestApply',maskTarget:'mask'});
const masks = new Map(maskRoutes.map(route=>[route.id,route]));
type Context = {
  editing?:EditingState;
  panels?:PanelState;
  workspace?:WorkspaceState;
  effectState?:{smart:boolean;typography?:boolean;trailIds:string[]};
  filterState?:{count:number;single:boolean;locked:boolean;target:string};
  maskState?: {clipboard?:string|null;canPaste?:boolean;canApply?:boolean;target:string;single:boolean;locked:boolean;mask:boolean;filterMask:boolean};
  unavailable?:string; busy?:string; blocked?:Record<string, string | null>;
  plugins?:Contribution[];
};
const checks:Record<string,string> = {
  onDeselect:'deselect',onInvertSelection:'invertSelection',onFreeTransform:'transform',
  onMergeLayers:'merge',onCopySelection:'copy',onCutSelection:'cut',
  onAddLayerMask:'addMask',onAddAdjustmentLayer:'addAdjustment',
  mergeLayers:'merge',deselect:'deselect',invertSelection:'invertSelection',transform:'transform',
};
const globalCommands = new Set(['files.recovery','files.create','files.open','app.openSettings']);
export function inventory(shortcuts: typeof DEFAULT_KEYBOARD_SHORTCUTS, context:Context = {}) {
  const catalog = getEditorCatalog();
  const guides = new Map(catalog.ui.map(g=>[g.id,g]));
  const specs = new Map(catalog.commands.map(c=>[c.id,c]));
  function entry(id: string, action: string) {
    const effect = ['onSeparateTrail','onAddAdjustmentLayer','onAddFilterMask','onAddLayerMask','onAddSmartFilter',
      'onConvertToSmartObject','onToggleClippingMask','onToggleFilterMaskLink','onToggleMaskLink'].includes(action)
      ? 'effects.action' : ['onToggleMaskEnabled','onToggleFilterMaskEnabled'].includes(action) ? 'effects.preview' :
        ['onOpenAssignProfile','onOpenColorSettings','onOpenConvertProfile','onOpenImageSize','onOpenLayerStyles',
          'onOpenPbrBatchExport','onOpenPluginPanel','onOpenPluginsManager','onOpenSoftProofSetup','image-size',
          'color-settings','assign-profile','convert-profile','soft-proof','plugins-manager','layer-styles',
          'pbr-batch-export','plugin-panel-run'].includes(action) ? 'advanced.open' : null;
    const route = masks.get(id);
    const maskTarget = route?.maskTarget;
    const state = context.maskState;
    const creating = route?.command==='mask.paste' && maskTarget==='mask' && !state?.mask &&
      !id.startsWith('panel.PropertiesPanel.');
    const maskReason = maskTarget && state && (context.blocked?.addMask ||
      (!state.single && 'Seleccionar una sola capa.') || (state.locked && 'Desbloquear la capa o el grupo.') ||
      (route?.command==='mask.requestApply' && state.canApply===false && 'No se aplica a grupos ni ajustes.') ||
      (route?.command==='mask.paste' && state.clipboard && 'Repetir mask.copy en la pestaña actual. '+state.clipboard) ||
      (creating && state.canPaste===false && 'Seleccionar una capa compatible.') ||
      (!creating && !(maskTarget==='mask' ? state.mask : state.filterMask) && 'Elegir una capa con la máscara indicada.') ||
      (creating ? state.target!=='layer' && 'Seleccionar el contenido de la capa.' :
        state.target!==maskTarget && 'Seleccionar la miniatura '+maskTarget+' con effects.action.'));
    const work = workspaceRoutes.get(id);
    const panel = panels.get(id);
    const edit=edits.get(id);
    const guide = guides.get(id);
    const effectParams = guide && 'params' in guide && guide.params && 'command' in guide &&
      guide.command==='effects.action' ? guide.params : undefined;
    const trail = context.effectState?.trailIds;
    const local = localRoutes[id];
    const params = local ? {...local.params} : effectParams ? {...effectParams,...(id==='text.separateTrail' && trail?.length===1 && {objectId:trail[0]})} : edit ? {action:edit.action} : panel ? {action:panel.action} : work && suggestion(id,work,context.workspace);
    const command = local ? local.command : effectParams ? 'effects.action' : edit?.command ?? panel?.command ?? work?.command ?? route?.command ?? commands[id] ?? effect ?? (id.startsWith('tool.') || id.startsWith('shape.') ? 'canvas.configure' :
      id.startsWith('gesture.') && !id.startsWith('gesture.layers.') && id !== 'gesture.gradient.stops' && id !== 'gesture.viewport.zoom' ? 'canvas.gesture' : null);
    const spec = command ? specs.get(command) : undefined;
    const check = command?.startsWith('history.') ? command : checks[action] ??
      (id.startsWith('adjustment.') ? 'addAdjustment' : undefined);
    const needsDocument = command ? !globalCommands.has(command) : !!check || /^(tool|shape|filter|gesture)\./.test(id);
    const stack = context.filterState;
    const filterReason = command?.startsWith('smartFilter.') && stack && (
      (!stack.single && 'Seleccionar un solo objeto inteligente.') ||
      (stack.locked && 'Desbloquear la capa o su grupo.') ||
      (!stack.count && 'Seleccionar un objeto inteligente con filtros.') ||
      (stack.target!=='layer' && 'Seleccionar el contenido del objeto inteligente.') ||
      (command==='smartFilter.move' && stack.count<2 && 'Se necesitan dos filtros distintos.'));
    const effectReason = effectParams && stack && (
      (!stack.single && 'Seleccionar una sola capa.') || (stack.locked && 'Desbloquear la capa o su grupo.') ||
      (id.startsWith('filter.') && context.effectState?.smart===false && 'Convertir una copia a objeto inteligente.') ||
      (id==='text.separateTypography' && context.effectState?.typography===false && 'Elegir un texto sin copias vinculadas.') ||
      (id==='text.separateTrail' && trail?.length===0 && 'Elegir texto sobre trazado sin estela previa.'));
    const reason = (needsDocument && context.unavailable) || ((command || check) && !(id==='modal.recovery' && context.busy==='Resolver diálogo recovery') && context.busy) ||
      (edit && context.editing && editingReason(edit.command,edit.action,context.editing)) || (panel && context.panels && panelReason(panel.command,panel.action,context.panels)) || (work && params && context.workspace && workspaceReason(params.action,context.workspace)) || effectReason || filterReason || maskReason || (check && context.blocked?.[check]) || null;
    const status = reason ? 'blocked' : command ? 'executable' : guide ? 'assisted' : 'pending';
    return { id, action, command, ...(params ? {params} : {}), coverage: command ? 'command' : 'ui-only',
      ...(maskTarget ? {maskTarget} : {}), family:id.split('.')[0], status, reason, guide:guide?.id ?? null,
      next:reason || (local && guide?.steps) || (effectParams && (id==='filter.liquify' ? 'Añadir points y, si se desea, settings del pincel.' : id==='text.separateTypography' ? 'Elegir efectos en settings y verificar dependentLayerIds.' : id==='text.separateTrail' ? 'Completar objectId del texto sobre trazado.' : 'Aplicar params. Releer doc.inspect y usar tune para ajustar propiedades, salvo Invertir.')) || (command==='smartFilter.visibility' && 'Solo visibilidad individual. Para opacidad usar effects.preview y effects.resolve.') || (command ? spec?.requires : guide?.steps) || 'Sin procedimiento validado. Solicitar intervención en la interfaz.',
      test: 'src/core/documentInspector.test.ts#inventory/' + id };
  }
  return [
    entry('panel.LayersPanel.rename', 'Doble clic para renombrar'),
    entry('panel.LayersHeaderControls.opacity', 'Confirmar opacidad de capa en porcentaje'),
    ...Object.entries(bindings).flatMap(([group, actions]) => actions.map(a => entry(group + '.' + a, a))),
    ...(context.plugins ?? []).map(({pluginId,pluginVersion,kind,id})=>{
      const key = [pluginId,id].map(value=>encodeURIComponent(value).replaceAll('.', '%2E')).join('.');
      return {...entry('plugin.'+kind+'.'+key,kind),pluginId,pluginVersion,contributionId:id,
        test:'src/core/uiInventory.test.ts#plugin inventory',
        next:guides.get('plugin.'+kind+'.'+key)?.steps ?? 'Revisar permisos y destino en la interfaz del complemento. No ejecutar automáticamente.'};
    }),
    ...Object.entries(gestures).map(([key, action]) => entry('gesture.' + key, action)),
    ...catalog.ui.filter(g=>!assistedIds.has(g.id)).map(g => entry(g.id, g.title)),
    ...[RESERVED_CTRL_SHORTCUTS,RESERVED_CTRL_SHIFT_SHORTCUTS].flatMap((group,i)=>
      Object.entries(group).map(([key,label])=>{
        const suffix = key.replace(/[^a-z0-9]/g,c=>'key'+c.charCodeAt(0));
        return {...entry((i ? 'shortcut.ctrlShift.' : 'shortcut.ctrl.')+suffix,label),
          shortcut:(i ? 'Ctrl+Shift+' : 'Ctrl+')+key};
      })),
    ...(Object.keys(DEFAULT_KEYBOARD_SHORTCUTS) as (keyof typeof shortcuts)[]).map(k => {
      const prefix = CTRL_SHIFT_SHORTCUT_KEYS.includes(k) ? 'Ctrl+Shift+' : CTRL_SHORTCUT_KEYS.includes(k) ?
        'Ctrl+' : SHIFT_SHORTCUT_KEYS.includes(k) ? 'Shift+' : '';
      return { ...entry('shortcut.' + k, k), shortcut: shortcuts[k] ? prefix + shortcuts[k] : null };
    }),
  ];
}
