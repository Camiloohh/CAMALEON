import { supportsBrushSizeShortcuts } from '../constants/shortcuts';
import type { ToolType } from '../types/editor';

export const workspaceActions = [
  'zoomIn','zoomOut','fit','resetView','mirror','snapToggle','smartGuides','gridToggle','compositionGuideCycle',
  'softProof','gamutWarning','compareOriginal','rawUnmanaged',
  'brushSizeDecrease','brushSizeIncrease','brushHardnessDecrease','brushHardnessIncrease',
  'maskForeground','maskBackground','swapMaskColors','resetMaskColors',
  'selectAll','deselect','invertSelection',
];
export const dialogs = ['fonts','palette','snap','canvasSize','curves','modifySelection','saveSelection','loadSelection'];

type Route = {command:string;params:Record<string,unknown>};
const routes = new Map<string,Route>();
function add(command:string,params:Route['params'],...ids:string[]) {
  for (const id of ids) routes.set(id,{command,params});
}
const menu = 'menu.Navbar.on', options = 'panel.ToolOptionsBar.on', sidebar = 'panel.RightSidebar.on',
  color = 'panel.ColorPanel.on', keys = 'shortcut.';
const tools:Record<string,ToolType> = {
  select:'select',directSelect:'direct-select',marquee:'marquee-rect',magicWand:'magic-wand',selectBrush:'select-brush',
  lasso:'lasso',polyLasso:'poly-lasso',magneticLasso:'magnetic-lasso',aiSelect:'ai-select',brush:'brush',eraser:'eraser',
  cloneStamp:'clone-stamp',healingBrush:'healing-brush',fill:'fill',gradient:'gradient',eyedropper:'eyedropper',
  pen:'pen',shape:'shape',text:'text',crop:'crop',hand:'hand',rotateView:'rotate-view',zoom:'zoom',
};
for (const [key,tool] of Object.entries(tools)) add('canvas.configure',{tool},keys+key);
add('canvas.configure',{tool:'ai-select'},menu+'ActivateAiSelect');
add('canvas.configure',{tool:'marquee-rect'},'panel.Toolbar.onSelectSelectionTool');
add('canvas.configure',{tool:'pen'},'panel.Toolbar.onSelectPenTool');
add('canvas.configure',{tool:'shape',shape:'ellipse'},'panel.Toolbar.onSelectShape',options+'SelectShape');
add('canvas.configure',{tool:'brush',brushSize:24},options+'UpdateSettings');
add('canvas.configure',{tool:'marquee-rect',feather:2},options+'UpdateSelectionSettings');
add('canvas.configure',{tool:'gradient',targetMode:'layer',colorStops:[
  {position:0,color:'#112233'},{position:40,color:'#ff6633'},{position:100,color:'#ffffff'},
]},'gesture.gradient.stops');
// The release of a slider and the adjustment menu use their complete editor action.
add('layer.opacity',{percent:65},'panel.LayersPanel.onCommitHistory',sidebar+'CommitHistory');
add('effects.action',{action:'adjustment',kind:'invert'},'context.AdjustmentLayerPortalMenu.onSelect');
add('canvas.view',{rotation:30},options+'ViewRotationChange');
add('canvas.view',{zoom:1.25},'gesture.viewport.zoom');
add('canvas.view',{flipH:true},menu+'ToggleFlipView',options+'ToggleFlipView',keys+'flipViewHorizontal');
add('canvas.view',{flipV:true},menu+'ToggleFlipViewVertical',options+'ToggleFlipViewVertical',keys+'flipViewVertical');
const workspace = (action:string,...ids:string[])=>add('canvas.workspace',{action},...ids);
workspace('zoomIn','shortcut.ctrl.key61','shortcut.ctrl.key43');
workspace('zoomOut','shortcut.ctrl.key45');
workspace('fit','shortcut.ctrl.0',menu+'FitToScreen');
workspace('resetView',keys+'resetView',menu+'ResetViewTransform',options+'ResetViewTransform');
workspace('mirror',keys+'mirror',menu+'ToggleMirror');
workspace('snapToggle',keys+'snapToggle',menu+'UpdateSnapConfig',options+'UpdateSnapConfig');
for (const action of ['smartGuides','gridToggle','compositionGuideCycle',...workspaceActions.filter(a=>a.startsWith('brush'))])
  workspace(action,keys+action);
for (const action of ['softProof','gamutWarning','compareOriginal','rawUnmanaged'])
  workspace(action,menu+'Toggle'+action[0].toUpperCase()+action.slice(1));
for (const key of ['SwapMaskColors','ResetMaskColors','Deselect','InvertSelection','SelectAll']) {
  const action = key[0].toLowerCase()+key.slice(1);
  workspace(action,keys+action,...(key.endsWith('Colors')?[color+key,sidebar+key]:key==='SelectAll'?[menu+key]:[menu+key,options+key]));
}
add('canvas.workspace',{action:'maskForeground',color:'#444444'},...[options,sidebar].map(p=>p+'MaskForegroundColorChange'));
add('canvas.workspace',{action:'maskBackground',color:'#cccccc'},...[sidebar,color].map(p=>p+'MaskBackgroundColorChange'));
const dialog = (action:string,modal:string,...ids:string[])=>add('advanced.open',{action},'modal.'+modal,...ids);
dialog('fonts','fonts',...[menu,options,sidebar,'panel.PropertiesPanel.on'].map(p=>p+'OpenFontsModal'));
dialog('palette','palette-customizer',color+'OpenPaletteCustomizer',sidebar+'OpenPaletteCustomizer');
dialog('snap','snap-settings',menu+'OpenSnapSettings');
dialog('canvasSize','canvas-size',menu+'OpenCanvasSize');
dialog('curves','curves',keys+'curves',menu+'OpenCurvesModal',sidebar+'OpenCurvesModal');
dialog('modifySelection','modify-selection',menu+'OpenModifySelection',options+'OpenModifySelection');
dialog('loadSelection','load-selection',menu+'OpenLoadSelection');
dialog('saveSelection','save-selection',menu+'OpenSaveSelection');
export const workspaceRoutes:ReadonlyMap<string,Route> = routes;

export type WorkspaceState = {
  tool:ToolType; mask:boolean; selection:boolean; saved:boolean; raster:boolean;
  pen:ToolType; flipH:boolean; flipV:boolean;
};
export function workspaceReason(action:unknown,state:WorkspaceState) {
  if (typeof action!=='string') return null;
  if (action.startsWith('brush') && !supportsBrushSizeShortcuts(state.tool)) return 'WRONG_TOOL';
  if (/^(maskForeground|maskBackground|swapMaskColors|resetMaskColors)$/.test(action) && !state.mask) return 'MASK_REQUIRED';
  if (['modifySelection','saveSelection','deselect','invertSelection'].includes(action) && !state.selection) return 'NO_SELECTION';
  if (action==='loadSelection' && !state.saved) return 'NO_SAVED_SELECTION';
  if (action==='curves' && !state.raster) return 'RASTER_REQUIRED';
  return null;
}
export function suggestion(id:string,route:Route,state?:WorkspaceState) {
  const params = structuredClone(route.params);
  if (state) {
    if (id==='shortcut.pen') params.tool=state.pen;
    if (id==='shortcut.marquee' && state.tool==='marquee-ellipse') params.tool=state.tool;
    if ('flipH' in params) params.flipH=!state.flipH;
    if ('flipV' in params) params.flipV=!state.flipV;
  }
  return params;
}
