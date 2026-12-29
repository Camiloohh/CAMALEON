import type { useLayerOperations } from '../hooks/useLayerOperations';
import type { useEditorToolPreferences } from '../hooks/useEditorToolPreferences';
import type { useAppWorkspaceActions } from '../hooks/useAppWorkspaceActions';
import type { DocumentSettings, Layer } from '../types/editor';
import { getClippingGroupMembers } from '../utils/clippingMasks';
import { isLayerOrParentLocked } from '../utils/layerHitTest';
import { hasAnyLayerStyleConfigured } from '../utils/layerStyles';
import { normalizeFolderColor } from '../constants/folderColors';
import { panelReason, type PanelCommand, type PanelState } from './panelRoutes';
import { only } from './effects';

type Inputs = {
  layers:Layer[]; active?:Layer; selected:string[]; target:string; doc:DocumentSettings;
  index:number; steps:number; ops:ReturnType<typeof useLayerOperations>;
  prefs:ReturnType<typeof useEditorToolPreferences>; actions:ReturnType<typeof useAppWorkspaceActions>;
  notes:{snapshot:(name:string)=>void;deleteSnapshot:(id:string)=>void;comment:(text:string)=>void;
    resolve:(id:string)=>void;deleteComment:(id:string)=>void};
};

export function panelController({layers,active:l,selected,target,doc,index,steps,ops,prefs,actions,notes}:Inputs) {
  const find=(id:unknown)=>layers.find(item=>item.id===id);
  const locked=(item:Layer)=>isLayerOrParentLocked(layers,item);
  const clip=l && getClippingGroupMembers(layers,l.id);
  const state:PanelState={
    type:l?.type,single:selected.length===1 && selected[0]===l?.id,content:target==='layer',
    locked:!!l?.locked,parentLocked:!!l?.parentId && isLayerOrParentLocked(layers,find(l.parentId)),
    hasParent:!!l?.parentId,clipped:!!clip,styled:hasAnyLayerStyleConfigured(l?.layerStyles),
    copied:ops.hasCopiedLayerStyle,gradient:prefs.activeTool==='gradient',
    layerMode:prefs.gradientSettings.targetMode==='layer',hasPresets:prefs.gradientPresets.some(p=>!p.isBuiltin),
    snapshots:doc.snapshots?.length??0,comments:doc.comments?.length??0,steps,
  };
  function run(command:PanelCommand,p:Record<string,unknown>) {
    const action=String(p.action);
    const reason=panelReason(command,action,state);
    if(reason) return reason;
    const name=typeof p.name==='string'?p.name.trim():'';
    const itemId=typeof p.id==='string'?p.id:'';
    const invalid='INVALID_PARAMETERS';
    const fields:Record<string,string[]>={
      snapshot:['name'],comment:['text'],jump:['index'],resolve:['id'],deleteComment:['id'],deleteSnapshot:['id'],
      save:['name'],rename:['id','name'],duplicate:['id'],delete:['id'],moveLayer:['direction'],
      reorderLayers:['layerId','position'],duplicateAndReorderLayers:['layerId','position'],
      setLayerParent:['layerId'],folderColor:['color'],paste:['replace'],
    };
    if(!only(p,...(fields[action]??[]))) return invalid;
    if(command==='panel.history') {
      switch(action) {
        case 'jump':
          if(typeof p.index!=='number'||!Number.isInteger(p.index)||p.index<0||p.index>=steps) return 'NO_STEP';
          if(p.index===index) return 'UNCHANGED';
          actions.handleJumpToHistory(p.index); break;
        case 'snapshot':
          if(!name || name.length>120) return invalid;
          notes.snapshot(name); break;
        case 'comment':
          if(typeof p.text!=='string'||!p.text.trim()||p.text.trim().length>1000) return invalid;
          notes.comment(p.text); break;
        case 'deleteSnapshot':
          if(!doc.snapshots?.some(s=>s.id===itemId)) return 'NO_SNAPSHOT';
          notes.deleteSnapshot(itemId); break;
        case 'resolve': case 'deleteComment':
          if(!doc.comments?.some(c=>c.id===itemId)) return 'NO_COMMENT';
          notes[action](itemId); break;
        default:return invalid;
      }
      return null;
    }
    if(command==='panel.gradient') {
      const preset=prefs.gradientPresets.find(item=>item.id===itemId);
      switch(action) {
        case 'create': actions.handleAddGradientLayerAction(); break;
        case 'apply':
          actions.handleApplyGradientTool(); break;
        case 'reset':actions.handleResetGradientTool();break;
        case 'open':if(!l?.gradientData) return 'GRADIENT_REQUIRED';
          actions.handleOpenGradientEditor(l.id);break;
        case 'reverse':
          if(!l?.gradientData) return 'GRADIENT_REQUIRED';
          ops.handleUpdateGradientLayer(l.id,{...l.gradientData,reverse:!l.gradientData.reverse},{actionName:'Invertir degradado'});break;
        case 'save':
          if(!name||name.length>120) return invalid;
          prefs.handleSaveGradientPreset(name,l?.gradientData && (!state.gradient||prefs.gradientSettings.targetMode==='layer')
            ?l.gradientData:prefs.gradientSettings.data);break;
        case 'duplicate':
          if(!preset) return 'NO_PRESET';
          prefs.handleDuplicateGradientPreset(preset);break;
        case 'rename':case 'delete':
          if(!preset||preset.isBuiltin) return 'NO_CUSTOM_PRESET';
          if(action==='delete') prefs.handleDeleteGradientPreset(itemId);
          else {
            if(!name||name.length>120) return invalid;
            if(name===preset.name) return 'UNCHANGED';
            prefs.handleRenameGradientPreset(itemId,name);
          }
          break;
        default:return invalid;
      }
      return null;
    }
    if(!l) return 'INVALID_TARGET';
    const id=l.id;
    const destination=find(p.layerId);
    const position=p.position;
    switch(action) {
      case 'copy':ops.handleCopyLayerStyle(id);break;
      case 'paste':
        if(state.styled && p.replace!==true) return 'REPLACE_REQUIRED';
        ops.handlePasteLayerStyle(id);break;
      case 'clear':ops.handleClearLayerStyles(id);break;
      case 'addFolder':ops.handleAddFolder();break;
      case 'addLayer':ops.handleAddLayer('empty');break;
      case 'toggleLock':ops.handleToggleLock(id);break;
      case 'duplicateLayer':ops.handleDuplicateLayer(id);break;
      case 'deleteLayer':case 'deleteSelectedLayers': {
        const ids=action==='deleteLayer'?[id]:selected;
        if(!ids.length || ids.some(key=>!find(key)||locked(find(key)!))) return 'LOCKED';
        if(layers.some(item=>item.parentId && ids.includes(item.parentId))) return 'NONEMPTY_FOLDER';
        if(action==='deleteLayer') ops.handleDeleteLayer(id);
        else ops.handleDeleteSelectedLayers(ids);
        break;
      }
      case 'folderColor': {
        const color=normalizeFolderColor(typeof p.color==='string'?p.color:undefined);
        if(p.color!==undefined && !color) return 'INVALID_COLOR';
        if(l.folderColor===color) return 'UNCHANGED';
        ops.handleUpdateLayer(id,{folderColor:color},'Cambiar color de carpeta');break;
      }
      case 'moveLayer': {
        if(p.direction!=='up'&&p.direction!=='down') return invalid;
        const sibling=layers[layers.indexOf(l)+(p.direction==='up'?1:-1)];
        if(!sibling || (sibling.parentId??null)!==(l.parentId??null) || l.type==='group'||sibling.type==='group') return 'INVALID_TARGET';
        ops.handleMoveLayer(id,p.direction);break;
      }
      case 'extractLayersFromFolder':ops.handleExtractLayersFromFolder([id]);break;
      case 'setLayerParent':case 'reorderLayers':case 'duplicateAndReorderLayers':
        if(!destination || destination.id===id || l.type==='group') return 'INVALID_TARGET';
        if(locked(destination)) return 'LOCKED';
        if(action==='setLayerParent') {
          if(destination.type!=='group') return 'FOLDER_REQUIRED';
          if(l.parentId===destination.id) return 'UNCHANGED';
          ops.handleSetLayerParent(id,destination.id);
        } else {
          if(position!=='above' && position!=='below' && position!=='inside-folder') return invalid;
          if(position==='inside-folder' && destination.type!=='group') return 'FOLDER_REQUIRED';
          if(action==='reorderLayers') ops.handleReorderLayers(id,destination.id,position);
          else ops.handleDuplicateAndReorderLayers(id,destination.id,position);
        }
        break;
      case 'releaseClippingGroup':case 'duplicateClippingSet':
        if(!clip || clip.all.some(locked)) return 'LOCKED';
        if(action==='releaseClippingGroup') ops.handleReleaseClippingGroup(id);
        else ops.handleDuplicateClippingSet(id);
        break;
      case 'unpackSmartObject':
        if(!l.smartObjectData) return 'SMART_OBJECT_REQUIRED';
        ops.handleUnpackSmartObject(id);break;
      default:return invalid;
    }
    return null;
  }
  return {state,run};
}
