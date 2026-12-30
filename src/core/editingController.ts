import type {useLayerOperations} from '../hooks/useLayerOperations';
import type {useAppWorkspaceActions} from '../hooks/useAppWorkspaceActions';
import type {useEditorToolPreferences} from '../hooks/useEditorToolPreferences';
import type {useSelectionAndAiController} from '../hooks/useSelectionAndAiController';
import type {DocumentSettings,Layer,VectorObject} from '../types/editor';
import {canCopyPixels,canCutPixels} from '../engine/selectionClipboard';
import {getClippingGroupMembers} from '../utils/clippingMasks';
import {isLayerOrParentLocked} from '../utils/layerHitTest';
import {canLayerHaveMask} from '../state/editorMachines';
import {editingActions,editingReason,type EditingCommand,type EditingState} from './editingRoutes';
import {only} from './effects';

type Inputs={
  layers:Layer[];layer?:Layer;selected:string[];target:string;doc:DocumentSettings;object:VectorObject|null;
  canMerge:boolean;clone:boolean;comparing:boolean;paste:boolean;
  ops:ReturnType<typeof useLayerOperations>;prefs:ReturnType<typeof useEditorToolPreferences>;
  selection:ReturnType<typeof useSelectionAndAiController>;actions:ReturnType<typeof useAppWorkspaceActions>;
  home:()=>Promise<void>;research:()=>void;
  locate:(id:string)=>{centerX:number;centerY:number}|null;
  liquify:(layerId:string,filterId:string)=>void;
  sidebar:(tab:'properties'|'color'|'brushes'|'history')=>void;
  compare:(value:boolean)=>void;newDocument:()=>void;saveAs:()=>void;
};
const fields:Record<string,string[]>={
  rename:['name'],rotate:['operation'],profile:['space'],autoUpdate:['enabled'],intensity:['value'],liquify:['id'],
  guide:['orientation','position'],range:['id'],position:['x','y'],crop:['x','y','width','height'],
  maskDensity:['density'],filterDensity:['density'],color:['color'],fillObject:['color'],
  brush:['id'],deleteBrush:['id'],eyedropper:['sample'],compare:['enabled'],sidebar:['tab'],
  filterProperties:['id'],adjustment:['kind'],filter:['kind'],
};
const integer=(n:unknown,min:number,max:number):n is number=>typeof n==='number' && Number.isInteger(n) && n>=min && n<=max;
export function editingController({layers,layer:l,selected,target,doc,object,canMerge,clone,comparing,paste,
  ops,prefs,selection,actions,home,research,locate,liquify,sidebar,compare,newDocument,saveAs}:Inputs) {
  const clip=l && getClippingGroupMembers(layers,l.id);
  const state:EditingState={
    technical:!!l?.technicalMapMeta,manual:l?.technicalMapMeta?.manuallyEdited,
    flare:l?.specialEffectMeta?.kind==='lens-flare',detections:selection.detectedObjects.length,
    convertible:!!l?.colorProfileInfo && (l.colorProfileInfo.status==='preserved-embedded'||l.colorProfileInfo.isMissingProfile),
    liquify:!!l?.smartFilters?.some(f=>f.type==='liquify'),
    type:l?.type,single:selected.length===1 && selected[0]===l?.id,target,canMerge,clone,comparing,paste,
    locked:isLayerOrParentLocked(layers,l),clipped:!!clip,copy:canCopyPixels(l),cut:canCutPixels(l),
    selected:selection.selectionState.hasSelection,hasMask:!!l?.mask,object:!!object,
    path:!!object && ((object.type==='path' && (object.points?.length??0)>=3)||(object.type==='shape' && object.shapeType!=='line')),
    smartTransform:!!l?.smartTransform,filter:!!l?.smartFilters?.some(f=>f.id===ops.selectedSmartFilterId),
    crop:prefs.activeTool==='crop',guides:!!doc.guides?.length,guidesLocked:!!prefs.snapConfig.lockGuides,
    custom:prefs.allBrushPresets.some(b=>b.isCustom),
  };
  function run(command:EditingCommand,p:Record<string,unknown>) {
    const a=String(p.action);
    if(!editingActions(command).includes(a)) return 'INVALID_PARAMETERS';
    const reason=editingReason(command,a,state);
    if(reason) return reason;
    const invalid='INVALID_PARAMETERS';
    if(!only(p,...(fields[a]??[]))) return invalid;
    const {color,id,x,y,width,height,orientation,density,position,tab,kind}=p;
    switch(a) {
      case 'home':return home();
      case 'research':return research();
      case 'clearDetection':return actions.handleClearDetectedObjects();
      case 'rename':
        if(typeof p.name!=='string'||!p.name.trim()||p.name.length>128||/[\\/]/.test(p.name)||[...p.name].some(c=>c.charCodeAt(0)<32)) return invalid;
        return actions.handleUpdateDocumentName(p.name);
      case 'rotate':
        if(p.operation!=='cw90' && p.operation!=='ccw90' && p.operation!=='180' &&
          p.operation!=='flip-h' && p.operation!=='flip-v') return invalid;
        return ops.handleRotateDocument(p.operation);
      case 'profile':
        if(p.space!=='srgb' && p.space!=='display-p3') return invalid;
        if(doc.colorSpace===p.space && (doc.workingProfile??doc.colorSpace)===p.space) return 'UNCHANGED';
        return ops.handleChangeDocumentColorSpace(p.space);
      case 'newDocument':return newDocument();
      case 'saveAs':return saveAs();
      case 'brushes':return actions.handleOpenBrushesTab();
      case 'sidebar':
        if(tab!=='properties' && tab!=='color' && tab!=='brushes' && tab!=='history') return invalid;
        return sidebar(tab);
      case 'paste':return selection.handlePasteSelection();
      case 'brush':case 'deleteBrush': {
        const preset=prefs.allBrushPresets.find(b=>b.id===id);
        if(!preset || (a==='deleteBrush' && !preset.isCustom)) return 'INVALID_BRUSH';
        return a==='brush'?prefs.handleSelectBrushPreset(preset):prefs.handleDeleteCustomBrush(preset.id);
      }
      case 'eyedropper':
        if(p.sample!=='layer-original' && p.sample!=='composited') return invalid;
        return prefs.handleChangeEyedropperTarget(p.sample);
      case 'clearClone':return actions.handleClearCloneSource();
      case 'compare':
        if(typeof p.enabled!=='boolean') return invalid;
        return compare(p.enabled);
      case 'crop':
        if(!integer(x,0,doc.width-1)||!integer(y,0,doc.height-1)||!integer(width,1,doc.width-x)||!integer(height,1,doc.height-y))
          return 'INVALID_BOUNDS';
        return prefs.handleUpdateCropBoxPartial({x,y,width,height,aspectRatio:'free'});
      case 'guide':
        if(orientation!=='horizontal' && orientation!=='vertical') return invalid;
        if(!integer(position,0,orientation==='vertical'?doc.width:doc.height)) return 'INVALID_BOUNDS';
        if(!prefs.snapConfig.showGuides) prefs.handleUpdateSnapConfig({showGuides:true});
        return ops.handleAddGuide(orientation,position);
      case 'clearGuides':return ops.handleClearGuides();
    }
    if(!l) return 'INVALID_TARGET';
    switch(a) {
      case 'working':return actions.handleConvertActiveLayerToWorking();
      case 'liquify':
        if(typeof id!=='string' || !l.smartFilters?.some(f=>f.type==='liquify' && f.id===id)) return 'INVALID_TARGET';
        return liquify(l.id,id);
      case 'autoUpdate':
        if(typeof p.enabled!=='boolean') return invalid;
        if(l.technicalMapMeta?.autoUpdate===p.enabled) return 'UNCHANGED';
        return ops.handleUpdateTechnicalLayer(l.id,{autoUpdate:p.enabled});
      case 'recompute':return ops.handleForceRecomputeTechnicalLayer(l.id);
      case 'intensity':case 'locate': {
        const data=l.specialEffectMeta?.data;
        if(data?.type!=='lens-flare') return 'FLARE_REQUIRED';
        if(a==='locate') {
          const point=locate(l.id);
          if(!point) return 'NO_SOURCE';
          return ops.handleUpdateSpecialEffectLayer(l.id,{...data,...point},'Localizar destello');
        }
        if(!integer(p.value,0,250)) return invalid;
        return ops.handleUpdateSpecialEffectLayer(l.id,{...data,intensity:p.value},'Intensidad del destello');
      }
      case 'copy':case 'cut':return selection.transferInternal(a==='cut');
      case 'duplicate':return ops.handleDuplicateSelectionOrLayer();
      case 'transparency':return selection.handleSelectFromTransparency();
      case 'path':return actions.handleConvertActiveVectorToSelection();
      case 'invert':return ops.handleApplyFastFilter('invert');
      case 'range':
        if(typeof id!=='string'||!layers.some(item=>item.id===id)) return 'INVALID_TARGET';
        return ops.handleSelectLayer(id,{shiftKey:true});
      case 'merge':
        if(layers.some(item=>selected.includes(item.id) && isLayerOrParentLocked(layers,item))) return 'LOCKED';
        return ops.handleMergeLayers(selected);
      case 'mergeClip':
        if(!clip||clip.all.some(item=>item.type==='group'||isLayerOrParentLocked(layers,item))) return 'INVALID_TARGET';
        return ops.handleMergeClippingGroup(l.id);
      case 'rasterize':
        if(command==='editing.open') return actions.handleRequestRasterizeConfirmModal(l.id,l.name,l.type);
        return ops.handleRasterizeLayer(l.id);
      case 'flipHorizontal':return ops.handleFlipHorizontal();
      case 'flipVertical':return ops.handleFlipVertical();
      case 'smartTransform':return ops.handleSmartTransform(l.id,'toggle');
      case 'position':
        if(!integer(x,-32768,32768)||!integer(y,-32768,32768)) return invalid;
        return ops.handleUpdateLayer(l.id,{x,y},'Mover capa');
      case 'color':case 'fillObject':
        if(typeof color!=='string'||!/^#[0-9a-f]{6}$/i.test(color)) return 'INVALID_COLOR';
        if(a==='color') return ops.handleGlobalColorChange(color);
        if(!object) return 'NO_OBJECT';
        return actions.handleUpdateActiveVectorObject(object.id,{fill:color},'Color de relleno');
      case 'deleteObject':
        if(!object) return 'NO_OBJECT';
        return ops.handleDeleteVectorObject(l.id,object.id);
      case 'maskDensity':case 'filterDensity':
        if(!integer(density,0,100)) return invalid;
        return a==='maskDensity'?ops.handleUpdateLayerMask(l.id,{density},'Densidad de máscara'):
          ops.handleUpdateFilterMask(l.id,{density},'Densidad de máscara de filtros');
      case 'smartObject':return ops.handleOpenEditSmartObject(l.id);
      case 'maskConflict':
        if(!canLayerHaveMask(l)) return 'INVALID_TARGET';
        return ops.handleAddLayerMask(l.id);
      case 'filterProperties': {
        const filter=l.smartFilters?.find(item=>item.id===id);
        if(!filter||filter.type==='camera-raw') return 'INVALID_TARGET';
        ops.handleSelectSmartFilter(l.id,filter.id);
        return sidebar('properties');
      }
      case 'adjustment':
        if(kind!=='brightness-contrast' && kind!=='levels' && kind!=='invert' && kind!=='hue-saturation') return invalid;
        return ops.handleApplyImageAdjustment(kind);
      case 'filter':
        if(l.smartFiltersEnabled===false) return 'FILTERS_DISABLED';
        if(kind!=='gaussian-blur' && kind!=='motion-blur' && kind!=='smart-sharpen' && kind!=='lens-flare' && kind!=='normal-map') return invalid;
        return ops.handleOpenProfessionalFilter(kind);
      default:return invalid;
    }
  }
  return {state,run};
}
