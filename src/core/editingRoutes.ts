export const editingCommands=['editing.document','editing.pixels','editing.layers','editing.options','editing.open'] as const;
export type EditingCommand=typeof editingCommands[number];
export const editingRoutes:{id:string;command:EditingCommand;action:string}[]=[];
const menu='menu.Navbar.on',options='panel.ToolOptionsBar.on',sidebar='panel.RightSidebar.on',
  props='panel.PropertiesPanel.on',tree='panel.LayersPanel.on',context='context.LayerContextMenu.on';
const pair=[props,sidebar], row=[tree,sidebar,context];
function bind(command:EditingCommand) {
  return (action:string,...ids:string[])=>{
    for(const id of ids) editingRoutes.push({id,command,action});
  };
}
const project=bind('editing.document');
project('rename',menu+'UpdateDocumentName');
project('home',menu+'Home');
project('rotate',menu+'RotateDocument');
project('profile',menu+'ChangeDocumentColorSpace');
project('clearDetection',options+'ClearDetectedObjects');
project('research','modal.research');
for(const prefix of pair) {
  project('working',prefix+'ConvertActiveLayerToWorking');
  project('autoUpdate',prefix+'UpdateTechnicalLayer');
  project('recompute',prefix+'ForceRecomputeTechnicalLayer');
  project('intensity',prefix+'UpdateSpecialEffectLayer');
  project('locate',prefix+'LocateBrightestFlare');
  project('liquify',prefix+'OpenLiquifyWorkspace');
}
const pixels=bind('editing.pixels');
pixels('copy',menu+'CopySelection','shortcut.ctrl.c');
pixels('cut',menu+'CutSelection','shortcut.ctrl.x');
pixels('paste',menu+'PasteSelection',menu+'PasteFromClipboardOrSelection','shortcut.ctrl.v');
pixels('duplicate',menu+'DuplicateSelection','shortcut.duplicate');
pixels('transparency',menu+'SelectFromTransparency',tree+'SelectPixelsFromThumbnail',sidebar+'SelectPixelsFromThumbnail');
pixels('path',...[...pair,options].map(p=>p+'ConvertPathToSelection'));
pixels('invert',menu+'ApplyFastFilter','shortcut.invert');
const layer=bind('editing.layers');
layer('rasterize',...[...row,props].map(p=>p+'RasterizeLayer'));
layer('merge','shortcut.mergeLayers',...[...row,menu].map(p=>p+'MergeLayers'));
layer('mergeClip',...[...row,menu].map(p=>p+'MergeClippingGroup'));
for(const axis of ['Horizontal','Vertical']) layer('flip'+axis,menu+'Flip'+axis,options+'Flip'+axis);
layer('range','gesture.layers.range');
layer('deleteObject',options+'DeleteSelectedObject');
layer('fillObject',options+'UpdateSelectedVectorObject',props+'UpdateObject',sidebar+'UpdateVectorObject');
layer('position',props+'UpdateLayer');
layer('maskDensity',props+'CommitHistory',props+'UpdateMask',sidebar+'UpdateLayerMask');
layer('filterDensity',props+'UpdateFilterMask',sidebar+'UpdateFilterMask');
layer('smartTransform',tree+'SmartTransform',sidebar+'SmartTransform');
layer('guide',menu+'AddGuide');
layer('clearGuides',menu+'ClearGuides');
const tool=bind('editing.options');
tool('brush',sidebar+'SelectBrush','panel.CustomBrushesPanel.onSelectBrush');
tool('deleteBrush',sidebar+'DeleteCustomBrush','panel.CustomBrushesPanel.onDeleteCustomBrush');
tool('color',sidebar+'ColorChange','panel.ColorPanel.onColorChange');
tool('eyedropper',...pair.map(p=>p+'ChangeEyedropperTarget'));
tool('clearClone',options+'ClearCloneSource');
tool('crop',options+'UpdateCropBox');
tool('compare',...pair.map(p=>p+'CompareSmartFilterOriginal'));
const dialog=bind('editing.open');
dialog('newDocument','modal.new-doc');
dialog('saveAs','modal.save-as',menu+'SaveProjectAs','shortcut.ctrlShift.s');
dialog('rasterize','modal.rasterize-confirm');
dialog('smartObject','modal.smart-object-edit',...[...row,props].map(p=>p+'OpenEditSmartObject'));
dialog('adjustment',menu+'ApplyImageAdjustment','modal.raster-adj-confirm');
dialog('filter',menu+'OpenProfessionalFilter','modal.filter-confirm');
dialog('maskConflict','modal.mask-selection-confirm');
dialog('sidebar',sidebar+'ClearRequestedTopTab',menu+'OpenPanel');
dialog('brushes',options+'OpenBrushesPanel');
dialog('filterProperties',tree+'OpenFilterProperties');
export const editingActions=(command:EditingCommand)=>[...new Set(editingRoutes.filter(r=>r.command===command).map(r=>r.action))];
export type EditingState={
  type?:string;single:boolean;locked:boolean;target:string;canMerge:boolean;clipped:boolean;
  copy:boolean;cut:boolean;paste:boolean;selected:boolean;hasMask:boolean;object:boolean;path:boolean;
  smartTransform:boolean;filter:boolean;clone:boolean;crop:boolean;guides:boolean;guidesLocked:boolean;
  custom:boolean;comparing:boolean;
  technical?:boolean;manual?:boolean;flare?:boolean;convertible?:boolean;detections?:number;liquify?:boolean;
};
export function editingReason(command:EditingCommand,a:string,s:EditingState) {
  if(command==='editing.document') {
    if(['rename','home','rotate','profile','research'].includes(a)) return null;
    if(a==='clearDetection') return s.detections?null:'NO_DETECTIONS';
    if(!s.single || s.target!=='layer') return 'INVALID_TARGET';
    if(s.locked) return 'LOCKED';
    if(a==='working' && !s.convertible) return 'PROFILE_REQUIRED';
    if(a==='liquify' && !s.liquify) return 'LIQUIFY_REQUIRED';
    if(['autoUpdate','recompute'].includes(a)) return !s.technical?'MAP_REQUIRED':s.manual?'MANUAL_MAP':null;
    if(['intensity','locate'].includes(a) && !s.flare) return 'FLARE_REQUIRED';
    return null;
  }
  if(command==='editing.open' && ['newDocument','saveAs','sidebar','brushes'].includes(a)) return null;
  if(a==='compare') return s.filter||s.comparing?null:'MISSING_FILTER';
  if(a==='brush'||a==='eyedropper') return null;
  if(a==='deleteBrush') return s.custom?null:'NO_CUSTOM_BRUSH';
  if(a==='clearClone') return s.clone?null:'NO_SAMPLE';
  if(a==='crop') return s.crop?null:'WRONG_TOOL';
  if(a==='guide'||a==='clearGuides') return s.guidesLocked?'LOCKED':a==='clearGuides'&&!s.guides?'NO_GUIDES':null;
  if(a==='range') return s.type?null:'INVALID_TARGET';
  if(a==='paste') return s.paste?null:'COPY_REQUIRED';
  if(!s.type || (!s.single && a!=='merge')) return 'INVALID_TARGET';
  if(a==='maskDensity'||a==='filterDensity') {
    if(s.target!==(a==='maskDensity'?'mask':'filter-mask')) return 'MASK_REQUIRED';
  } else if(s.target!=='layer' && !a.startsWith('flip')) return 'INVALID_TARGET';
  if(a==='copy') return s.copy?null:'INVALID_TARGET';
  if(a==='path') return s.path?null:'PATH_REQUIRED';
  if(a==='transparency') return s.type==='empty'?'INVALID_TARGET':null;
  if(s.locked) return 'LOCKED';
  if(a==='cut' && !s.cut) return 'INVALID_TARGET';
  if(a==='merge' && !s.canMerge) return 'MULTIPLE_LAYERS_REQUIRED';
  if(a==='mergeClip' && !s.clipped) return 'NO_CLIPPING_GROUP';
  if(a==='smartTransform' && !s.smartTransform) return 'NO_TRANSFORM';
  if(a==='smartObject' && s.type!=='smart_object') return 'SMART_OBJECT_REQUIRED';
  if(a==='maskConflict' && (!s.selected||!s.hasMask)) return 'MASK_AND_SELECTION_REQUIRED';
  if(a==='filterProperties' && s.type!=='smart_object') return 'SMART_OBJECT_REQUIRED';
  if(a==='invert' && s.type!=='raster') return 'RASTER_REQUIRED';
  if(a==='position' && !['raster','group'].includes(s.type)) return 'INVALID_TARGET';
  if(['fillObject','deleteObject'].includes(a) && !s.object) return 'NO_OBJECT';
  if(['rasterize','filter','adjustment'].includes(a) && ['empty','group','adjustment'].includes(s.type)) return 'INVALID_TARGET';
  if(a==='rasterize' && s.type==='raster') return 'ALREADY_RASTER';
  return null;
}
