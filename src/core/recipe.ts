import type { DocumentSettings, Layer } from '../types/editor';
import { inspectLayers } from './documentInspector';
import type { CommandRegistry } from './commandRegistry';
import { controls } from './canvasCommands';
import { edits } from './editSession';
import { transferCommands } from './effects';

export const catalogVersion = '6.16';
type Params = Record<string, unknown>;
const refs = ['layerId','objectId','filterId','stopId'] as const;
type Ref = typeof refs[number];

// References are scoped by kind and by position in a verified top-down tree.
export function logicalTree(layers: Layer[], detailed=true) {
  const {layers: rows} = inspectLayers(layers,detailed);
  const ids = new Map<Ref,Map<string,string>>(refs.map(k => [k,new Map()]));
  function add(key:Ref, id:string, path:string) {
    const map = ids.get(key)!;
    map.set(id, map.has(id) ? '' : path);
    return path;
  }
  const ordered = [...layers].reverse();
  const tree = rows.map((row,i) => {
    const path = add('layerId',row.id,'L'+i);
    row.id = path;
    row.rotation ??= 0;
    row.objects.forEach((o,j) => { o.id = add('objectId',o.id,path+'/O'+j); });
    row.filters.forEach((f,j) => { f.id = add('filterId',f.id,path+'/F'+j); });
    if (row.mask) row.mask.id = path+'/M';
    if (row.filterMask) row.filterMask.id = path+'/FM';
    const data = ordered[i].adjustmentData;
    if (data?.type === 'gradient-map') data.stops.forEach((s,j) => {
      // Stop IDs are only unique in their own adjustment.
      ids.get('stopId')!.set(path+':'+s.id,path+'/S'+j);
    });
    return {...row, adjustment:detailed && data?.type==='gradient-fill' ? {
      ...row.adjustment,stops:data.stops.map(({color,position,opacity})=>({color,position,opacity:opacity??1}))
    } : data?.type === 'gradient-map' ? {
      type:data.type,reverse:data.reverse,stops:data.stops.map(({color,position,opacity}) => ({color,position,opacity:opacity ?? 1}))
    } : row.adjustment};
  });
  const logical = (id:string|null, kind:Ref='layerId') => id ? ids.get(kind)!.get(id) || '?' : null;
  for (const row of tree) {
    row.parentId = logical(row.parentId);
    row.childIds = row.childIds.map(id => logical(id)!);
    row.clippingBaseId = logical(row.clippingBaseId);
    row.textSourceId = logical(row.textSourceId,'objectId');
    row.sourceId = logical(row.sourceId);
    row.mapSourceId = logical(row.mapSourceId);
    for (const o of row.objects) if (o.dependentLayerIds) o.dependentLayerIds = o.dependentLayerIds.map(id => logical(id)!);
  }
  function translate(params:Params, active:string, replay=false) {
    const copy = structuredClone(params);
    delete copy.context;
    delete copy.requestId;
    for (const key of [...refs,'anchorId' as const]) {
      if (!(key in copy)) continue;
      const map = ids.get(key==='anchorId'?'filterId':key)!;
      const prefix = key === 'stopId' ? logical(active)+':' : '';
      const value = replay ? [...map].find(([id,path]) => path && path === copy[key] && id.startsWith(prefix))?.[0].slice(prefix.length)
        : map.get(prefix + copy[key]);
      if (!value) throw Error('MISSING_REFERENCE');
      copy[key] = value;
    }
    return copy;
  }
  return {tree,logical,translate};
}

export function documentSpec(doc:DocumentSettings) {
  const {width,height,dpi,mode,unit,backgroundColor,colorSpace} = doc;
  return {width,height,dpi,mode,unit,backgroundColor,colorSpace,bitDepth:doc.bitDepth ?? 8,
    profile:doc.workingProfile || colorSpace,blend:doc.blendColorPolicy ?? 'srgb-companded'};
}

export interface RecipeFrame {
  tab:string; context:string; doc:DocumentSettings; layers:Layer[]; active:string; selected:string[];
  options?:Record<string,unknown>;
  target:string; vector:string|null; engine:string; tool:string; selection:boolean; preview:boolean;
}
function state(f:RecipeFrame,detailed=true) {
  const {tree,logical,translate} = logicalTree(f.layers,detailed);
  return {translate, requires: {document:documentSpec(f.doc), engine:f.engine, tree,
    active:logical(f.active), selected:f.selected.map(id => logical(id)), target:f.target,
    vector:logical(f.vector,'objectId'), selection:f.selection, preview:f.preview}};
}
type Requirements = ReturnType<typeof state>['requires'];
type Step = {command:string; params:Params; options?:Params; after:Requirements};
function gestureOptions(frame:RecipeFrame,command:string) {
  if (command !== 'canvas.gesture') return undefined;
  const keys = Object.keys(controls[frame.tool as keyof typeof controls] ?? {});
  return Object.fromEntries(keys.map(k => [k,frame.options?.[k]]));
}
type Recipe = {catalogVersion:string; initial:Requirements; steps:Step[]};
const supported = (command:string,p:Params) => edits.some(id => id === command) &&
  !command.startsWith('editing.') && !command.startsWith('panel.') && !transferCommands.some(id=>id===command) && !['smartFilter.collapse','smartFilter.remove','smartFilter.clear','smartFilter.copyTo'].includes(command) && !command.startsWith('history.') && command !== 'advanced.open' && command !== 'mask.view' &&
  (!command.startsWith('canvas.') || (command === 'canvas.action' && p.action === 'newLayer') ||
    (['canvas.configure','canvas.gesture'].includes(command) && ['shape','text','brush','gradient','fill'].includes(String(p.tool))));
function canonical(input:unknown) {
  return JSON.stringify(input,(_,v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k,v[k]])) : v);
}
const equal = (a:unknown,b:unknown) => canonical(a) === canonical(b);
type Result = {status:string; code?:string; requestId:string};

export class RecipeSession {
  frame!: RecipeFrame;
  private recording?: {recipe:Recipe; context:string; tab:string; seen:Set<string>};
  private replayId?:string;
  private pending = false;
  get busy() { return !!this.replayId || this.pending; }
  get active() { return !!this.recording; }

  start() {
    if (this.busy || this.active || this.frame.preview || this.frame.selection) throw Error('BUSY');
    const {tab,context} = this.frame;
    this.recording = {tab,context,seen:new Set(),recipe:{catalogVersion,initial:state(this.frame).requires,steps:[]}};
    return {recording:true,catalogVersion};
  }
  stop(discard:boolean) {
    if (this.busy || !this.recording) throw Error('NO_RECORDING');
    const r = this.recording;
    this.recording = undefined;
    if (discard) return {discarded:true};
    if (r.context !== this.frame.context || this.frame.preview || !r.recipe.steps.length) throw Error('INCOMPLETE');
    return structuredClone(r.recipe);
  }
  async track<T extends Result>(command:string,p:Params,run:()=>Promise<T>) {
    if (this.replayId && p.requestId !== this.replayId) throw Error('BUSY');
    const r = this.recording;
    if (!r || r.seen.has(String(p.requestId))) return run();
    if (this.pending || r.tab !== this.frame.tab || r.context !== this.frame.context) throw Error('RECORDING_CHANGED');
    if (!supported(command,p) || r.recipe.steps.length >= 128) throw Error('NOT_RECORDABLE');
    const params = state(this.frame).translate(p,this.frame.active);
    const options = gestureOptions(this.frame,command);
    this.pending = true;
    try {
      const result = await run();
      if (result.status === 'confirmed' && r.tab === this.frame.tab) {
        r.recipe.steps.push({command,params,options,after:state(this.frame).requires});
        r.context = this.frame.context;
        r.seen.add(result.requestId);
      }
      return result;
    } finally { this.pending = false; }
  }
  async play(input:unknown,registry:CommandRegistry,authorize?:(id:string,command:string,index:number)=>boolean) {
    if (this.busy || this.active || this.frame.preview) throw Error('BUSY');
    const recipe = structuredClone(input) as Recipe;
    const log:{step:number;command:string;status:string;code?:string}[] = [];
    const versions = ['6.0','6.1','6.2','6.3','6.4','6.5','6.6','6.7','6.8','6.9','6.10','6.11','6.12','6.13','6.14','6.15',catalogVersion];
    const version = versions.indexOf(recipe?.catalogVersion);
    if (version < 0) return {ok:false,code:'VERSION',log};
    if (!Array.isArray(recipe.steps) || !recipe.steps.length || recipe.steps.length > 128 ||
      recipe.steps.some(s => !s || !s.params || !s.after || typeof s.command !== 'string' ||
        (version < 16 && s.command==='effects.action' && (s.params.action==='retouch' ||
          (s.params.action==='separateTypography' && Object.keys(s.params.settings??{}).some(k=>k==='liquid' || k==='patina')))) ||
        (version < 15 && s.command==='effects.action' && s.params.action==='separateTypography') ||
        (version < 9 && s.command==='effects.action' && (s.params.action==='tune' || s.params.action==='liquify' || s.params.kind==='gradient-fill')) ||
        (version < 8 && s.command === 'effects.action' && s.params.kind === 'median') ||
        (version < 3 && s.command.startsWith('smartFilter.')) ||
        (recipe.catalogVersion==='6.0' && s.command.startsWith('mask.')) || !supported(s.command,s.params)))
      return {ok:false,code:'INVALID_RECIPE',log};
    const {tab} = this.frame;
    let expected = recipe.initial;
    try {
      for (const [i,s] of recipe.steps.entries()) {
        const f = this.frame;
        const current = state(f,version>=9);
        if (tab !== f.tab || !equal(current.requires,expected) || !equal(gestureOptions(f,s.command),s.options) ||
          (s.command === 'canvas.gesture' && f.tool !== s.params.tool))
          return {ok:false,code:'DEPENDENCY_CHANGED',step:i+1,log};
        const params = current.translate(s.params,f.active,true);
        this.replayId = crypto.randomUUID();
        if (authorize && !authorize(this.replayId,s.command,i)) return {ok:false,code:'CANCELLED',step:i+1,log};
        const result = await registry.execute<Result>(s.command,{...params,context:f.context,requestId:this.replayId});
        log.push({step:i+1,command:s.command,status:result.status,code:result.code});
        if (result.status !== 'confirmed') return {ok:false,code:result.code,step:i+1,log};
        if (this.frame.tab !== tab || !equal(state(this.frame,version>=9).requires,s.after))
          return {ok:false,code:'RESULT_CHANGED',step:i+1,log};
        expected = s.after;
      }
      return {ok:!this.frame.preview,log};
    } catch (error) {
      return {ok:false,code:error instanceof Error ? error.message : 'FAILED',step:log.length+1,log};
    } finally { this.replayId = undefined; }
  }
}
