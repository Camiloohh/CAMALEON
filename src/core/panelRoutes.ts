export const panelCommands=['panel.layers','panel.styles','panel.history','panel.gradient'] as const;
export type PanelCommand=typeof panelCommands[number];
type Route={id:string;command:PanelCommand;action:string};
export const panelRoutes:Route[]=[];
const sidebar='panel.RightSidebar', menu='menu.Navbar', layers='panel.LayersPanel', props='panel.PropertiesPanel',
  options='panel.ToolOptionsBar', context='context.LayerContextMenu', history='panel.HistoryPanel';
const tree=[layers,sidebar], all=[...tree,context];
function add(command:PanelCommand,action:string,event:string,...groups:string[]) {
  for(const group of groups) panelRoutes.push({id:group+'.on'+event,command,action});
}
for(const event of ['AddLayer','AddFolder','DeleteLayer','DeleteSelectedLayers','DuplicateLayer','ToggleLock',
  'MoveLayer','SetLayerParent','ReorderLayers','DuplicateAndReorderLayers','ExtractLayersFromFolder',
  'ReleaseClippingGroup','DuplicateClippingSet','UnpackSmartObject']) {
  const groups=['AddLayer','MoveLayer','SetLayerParent','ReorderLayers','DuplicateAndReorderLayers'].includes(event)?tree:
    event==='AddFolder'?[...tree,menu]:event==='ReleaseClippingGroup'?[...all,menu]:all;
  add('panel.layers',event[0].toLowerCase()+event.slice(1),event,...groups);
}
add('panel.layers','deleteLayer','DeleteActiveLayer',menu);
add('panel.layers','folderColor','ChangeFolderColor',context);
add('panel.layers','folderColor','UpdateLayer',...tree);
add('panel.styles','copy','CopyLayerStyle',...all);
add('panel.styles','paste','PasteLayerStyle',...all);
add('panel.styles','clear','ClearLayerStyles',...all);
for(const [action,event,alias] of [
  ['jump','JumpToStep','JumpToHistoryStep'],['snapshot','SaveSnapshot','SaveVersionSnapshot'],
  ['deleteSnapshot','DeleteSnapshot','DeleteVersionSnapshot'],['comment','AddComment','AddDocumentComment'],
  ['resolve','ToggleCommentResolved','ToggleDocumentCommentResolved'],['deleteComment','DeleteComment','DeleteDocumentComment'],
]) {
  add('panel.history',action,event,history);
  add('panel.history',action,alias,sidebar);
}
for(const action of ['save','rename','duplicate','delete'])
  add('panel.gradient',action,action[0].toUpperCase()+action.slice(1)+'GradientPreset',options,props,sidebar);
add('panel.gradient','create','AddGradientLayer',menu);
add('panel.gradient','apply','ApplyGradientTool',options);
add('panel.gradient','reset','ResetGradientTool',options);
add('panel.gradient','open','OpenGradientEditor',...tree);
add('panel.gradient','reverse','UpdateActiveGradientLayer',options);
add('panel.gradient','reverse','UpdateGradientLayer',props,sidebar);
export function actionsFor(command:PanelCommand) {
  return [...new Set(panelRoutes.filter(r=>r.command===command).map(r=>r.action))];
}
export type PanelState={
  type?:string;single:boolean;locked:boolean;parentLocked:boolean;content:boolean;hasParent:boolean;
  clipped:boolean;styled:boolean;copied:boolean;gradient:boolean;hasPresets:boolean;layerMode:boolean;
  snapshots:number;comments:number;steps:number;
};
export function panelReason(command:PanelCommand,action:string,s:PanelState) {
  if(command==='panel.history') {
    if(action==='jump' && s.steps<2) return 'NO_STEP';
    if(action==='deleteSnapshot' && !s.snapshots) return 'NO_SNAPSHOT';
    if((action==='resolve'||action==='deleteComment') && !s.comments) return 'NO_COMMENT';
    return null;
  }
  if(command==='panel.gradient') {
    if(action==='rename'||action==='delete') return s.hasPresets?null:'NO_CUSTOM_PRESET';
    if(action==='duplicate') return null;
    if(action==='apply' && !s.layerMode) return 'LAYER_MODE_REQUIRED';
    if(action==='save') return s.gradient || s.type==='gradient'?null:'WRONG_TOOL';
    if((action==='apply'||action==='reset') && !s.gradient) return 'WRONG_TOOL';
    if((action==='open'||action==='reverse') && s.type!=='gradient') return 'GRADIENT_REQUIRED';
  }
  if(!s.content || !s.type || (!s.single && action!=='deleteSelectedLayers')) return 'INVALID_TARGET';
  if(s.parentLocked || (s.locked && action!=='toggleLock')) return 'LOCKED';
  if(command==='panel.styles') {
    if(s.type==='group') return 'INVALID_TARGET';
    if(action==='paste') return s.copied?null:'COPY_REQUIRED';
    return s.styled?null:'NO_STYLE';
  }
  if(action==='folderColor' && s.type!=='group') return 'FOLDER_REQUIRED';
  if(action==='extractLayersFromFolder' && !s.hasParent) return 'NO_PARENT';
  if(action==='unpackSmartObject' && s.type!=='smart_object') return 'SMART_OBJECT_REQUIRED';
  if((action==='releaseClippingGroup'||action==='duplicateClippingSet') && !s.clipped) return 'NO_CLIPPING_GROUP';
  return null;
}
