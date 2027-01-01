import {editingCommands,type EditingCommand} from './editingRoutes';
import { filterResult } from './smartFilterCommands';
import { effectCommands } from './effects';
import { canvasCommands, type CanvasCommand } from './canvasCommands';
import type { Layer } from '../types/editor';

export const edits = [...editingCommands,...effectCommands, ...canvasCommands, 'layer.select', 'layer.duplicate', 'layer.rename', 'layer.opacity',
  'layer.visibility', 'layer.group', 'history.undo', 'history.redo'] as const;
type Edit = typeof edits[number];
type Params = Record<string, unknown>;
type Status = 'requested' | 'pending' | 'confirmed' | 'cancelled' | 'failed';
type Receipt = {
  requestId: string; command: Edit; origin: 'automation'; status: Status;
  params: Params; durationMs: number; revision?: number; code?: string;
};
export interface EditFrame {
  tabId: string; documentId: string; revision: number; index: number;
  layers: Layer[]; active: string; selected: string[]; target: string;
  vector: string | null; filter: string | null; selectionVersion: number;
  locked: boolean; undo: boolean; redo: boolean;
  canvasInputs?: Record<string, unknown>;
  runEditing?:(command:EditingCommand,params:Params)=>Promise<string|null>;
  runEffect?: (command: string, params: Params) => string | null;
  runCanvas?: (command: CanvasCommand, params: Params) => string | null;
  ready: (command: Edit, params: Params) => boolean;
  apply: (command: Edit, params: Params) => void;
}

function validate(f: EditFrame, command: Edit, p: Params) {
  if (!f.ready(command, p)) return 'BUSY';
  if (command.startsWith('editing.') || command.startsWith('canvas.') || effectCommands.some(c => c === command)) return null;
  if (command === 'history.undo') return f.undo ? null : 'NO_UNDO';
  if (command === 'history.redo') return f.redo ? null : 'NO_REDO';
  if (command === 'layer.select') {
    return f.layers.some(l => l.id === p.layerId) ? null : 'MISSING_LAYER';
  }
  if (f.target !== 'layer') return 'WRONG_TARGET';
  if (!f.active || !f.layers.some(l => l.id === f.active) ||
      f.selected.some(id => !f.layers.some(l => l.id === id)) ||
      (f.selected.length && !f.selected.includes(f.active))) return 'MISSING_LAYER';
  if (command === 'layer.group' && f.locked) return 'LOCKED';
  if (command === 'layer.rename' && !String(p.name).trim()) return 'EMPTY_NAME';
  return null;
}

function confirmed(before: EditFrame, after: EditFrame, command: Edit, p: Params) {
  if (after.tabId !== before.tabId || after.documentId !== before.documentId) return false;
  const active = after.layers.find(l => l.id === after.active);
  if (command === 'layer.select') {
    const removed = p.mode === 'toggle' && before.selected.length > 1 && before.selected.includes(String(p.layerId));
    return after.target === 'layer' && (removed ? !after.selected.includes(String(p.layerId)) :
      after.active === p.layerId && after.selected.includes(after.active));
  }
  if (after.revision !== before.revision + 1) return false;
  switch (command) {
    case 'history.undo': return after.index === before.index - 1;
    case 'history.redo': return after.index === before.index + 1;
    case 'layer.group': return active?.type === 'group' && after.layers.length === before.layers.length + 1 &&
      (before.selected.length ? before.selected : [before.active]).every(id =>
        after.layers.some(l => l.id === id && l.parentId === after.active));
    case 'layer.duplicate': return after.layers.length > before.layers.length &&
      !!active && !before.layers.some(l => l.id === active.id);
    case 'layer.rename': return active?.name === String(p.name).trim();
    case 'layer.opacity': return active?.opacity === Number(p.percent) / 100;
    case 'layer.visibility': return active?.visible === p.visible;
  }
}

// One instance per mounted editor. Receipts are local, detached and never serialized into .cami.
export class EditSession {
  private frame?: EditFrame;
  private token = '';
  private log: Receipt[] = [];
  private requests = new Map<string, { signature: string; result: Promise<Receipt>; cancel: () => boolean }>();
  private running?: string;
  private readonly prefix = crypto.getRandomValues(new Uint32Array(4)).join('-');
  private serial = 0;

  update(next: EditFrame) {
    const prev = this.frame;
    if (!prev || prev.layers !== next.layers ||
      Object.entries(next.canvasInputs ?? {}).some(([key,v]) => v !== prev.canvasInputs?.[key]) || prev.selected !== next.selected ||
      (['tabId','documentId','revision','index','active','target','vector','filter','selectionVersion'] as const)
        .some(key => prev[key] !== next[key])) this.token = this.prefix + '-' + ++this.serial;
    this.frame = next;
    return this.token;
  }

  get busy() { return !!this.running; }
  list() { return structuredClone(this.log); }
  cancel(id: string) { return { cancelled: this.requests.get(id)?.cancel() ?? false }; }

  run(command: Edit, params: Params): Promise<Receipt> {
    if (command.startsWith('editing.') || command.startsWith('canvas.') || effectCommands.some(c => c === command)) params = structuredClone(params);
    const id = String(params.requestId);
    if (!/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw Error('Usa un UUID en requestId');
    const signature = JSON.stringify([command, Object.entries(params).sort(([a], [b]) => a.localeCompare(b))]);
    const existing = this.requests.get(id);
    if (existing) {
      if (signature !== existing.signature) throw Error('REQUEST_CONFLICT');
      return existing.result.then(r => structuredClone(r));
    }
    const start = performance.now();
    const safe = Object.fromEntries(Object.entries(params).filter(([key]) =>
      (command.startsWith('mask.') && (key==='target' || key==='color')) || ['percent','visible','mode','tool','shift','alt','ctrl','action','zoom','rotation','cropHandle'].includes(key)));
    const record = (status: Status, code?: string): Receipt => {
      const event: Receipt = { requestId: id, command, origin: 'automation', status, params: safe,
        durationMs: Math.round(performance.now() - start), revision: this.frame?.revision, code };
      this.log.push(event);
      if (this.log.length > 384) this.log.shift();
      return event;
    };
    record('requested');
    let cancelled = false;
    let pending = !this.running;
    const cancel = () => {
      if (!pending || cancelled) return false;
      cancelled = true;
      return true;
    };
    const execute = async () => {
      if (!pending) return record('failed', 'BUSY');
      this.running = id;
      record('pending');
      try {
        // Allow cancellation until the synchronous UI transaction starts.
        await new Promise(resolve => setTimeout(resolve, 0));
        pending = false;
        if (cancelled) return record('cancelled');
        const f = this.frame;
        if (!f || params.context !== this.token) return record('failed', 'STALE_CONTEXT');
        const reason = validate(f, command, params);
        if (reason) return record('failed', reason);
        if (command === 'layer.rename' && f.layers.find(l => l.id === f.active)?.name === String(params.name).trim())
          return record('confirmed', 'UNCHANGED');
        if (command === 'layer.visibility' && f.layers.find(l => l.id === f.active)?.visible === params.visible)
          return record('confirmed', 'UNCHANGED');
        if(command.startsWith('editing.')) {
          if(!f.runEditing) return record('failed','UNAVAILABLE');
          const error=await f.runEditing(command as EditingCommand,params);
          if(error) return record('failed',error);
          const after=this.frame!;
          if(after.tabId!==f.tabId || after.documentId!==f.documentId) return record('failed','STALE_CONTEXT');
          const a=String(params.action);
          const result=(ok:boolean,code:string)=>ok?record('confirmed',code):record('failed','VERIFY_STATE');
          if(command==='editing.document') {
            const state=after.canvasInputs;
            if(a==='rename') return result(state?.documentName===params.name,'NAME_CHANGED');
            if(a==='home') return result(!!state?.homeVisible,'VIEW_CHANGED');
            if(a==='research') return result(state?.modal==='research','DIALOG_OPEN');
            if(a==='liquify') return result(!!state?.liquify,'VIEW_CHANGED');
            if(a==='clearDetection') return result(state?.detections===0,'VIEW_CHANGED');
            const layer=after.layers.find(item=>item.id===f.active);
            if(a==='profile' && state?.workingProfile!==params.space) return record('failed','VERIFY_STATE');
            if(a==='working' && layer?.colorProfileInfo?.status!=='matched') return record('failed','VERIFY_STATE');
            if(a==='autoUpdate' && layer?.technicalMapMeta?.autoUpdate!==params.enabled) return record('failed','VERIFY_STATE');
            const flare=layer?.specialEffectMeta?.data;
            if(a==='intensity' && (flare?.type!=='lens-flare'||flare.intensity!==params.value)) return record('failed','VERIFY_STATE');
            if(a==='recompute' && layer?.surfaceId===f.layers.find(item=>item.id===f.active)?.surfaceId)
              return record('failed','VERIFY_STATE');
            return result(after.revision!==f.revision,'HISTORY_CHANGED');
          }
          if(command==='editing.open') {
            if(a==='filterProperties') return result(after.filter===params.id,'VIEW_CHANGED');
            if(a==='sidebar'||a==='brushes') return record('confirmed','INPUT_SENT');
            return result(after.canvasInputs?.modal!==f.canvasInputs?.modal,'DIALOG_OPEN');
          }
          if(command==='editing.options') {
            const inputs=after.canvasInputs;
            const settings=inputs?.settings as {activeBrushId?:string;brushColor?:string}|undefined;
            if(a==='brush') return result(settings?.activeBrushId===params.id,'VIEW_CHANGED');
            if(a==='eyedropper') return result(inputs?.sample===params.sample,'VIEW_CHANGED');
            if(a==='clearClone') return result(!inputs?.cloneSourceAnchor,'VIEW_CHANGED');
            if(a==='color') return result(settings?.brushColor===params.color,after.revision!==f.revision?'HISTORY_CHANGED':'VIEW_CHANGED');
            if(a==='crop') {
              const crop=inputs?.crop as Params|undefined;
              return result(['x','y','width','height'].every(k=>crop?.[k]===params[k]),'VIEW_CHANGED');
            }
            if(a==='compare') return result(after.canvasInputs?.comparing===params.enabled,'VIEW_CHANGED');
            if(a==='deleteBrush') return result(after.canvasInputs?.brushes!==f.canvasInputs?.brushes,'PRESETS_CHANGED');
            return record('failed','INVALID_PARAMETERS');
          }
          if(a==='range') return result(after.active===params.id,'SELECTION_CHANGED');
          if(a==='copy'||a==='cut') return result(after.canvasInputs?.pixelClipboard!==f.canvasInputs?.pixelClipboard &&
            (a==='copy'||after.revision!==f.revision),a==='copy'?'COPIED':'HISTORY_CHANGED');
          const active=after.layers.find(item=>item.id===after.active);
          const changed=after.revision!==f.revision;
          if(a==='merge'||a==='mergeClip') return result(changed && active?.type==='raster' && after.layers.length<f.layers.length,'HISTORY_CHANGED');
          if(a==='rasterize') return result(changed && active?.type==='raster' && after.active===f.active,'HISTORY_CHANGED');
          if(a==='paste'||a==='duplicate') return result(changed && after.layers.length>f.layers.length,'HISTORY_CHANGED');
          return result(changed,'HISTORY_CHANGED');
        }
        if (effectCommands.some(c => c === command)) {
          if (!f.runEffect) return record('failed', 'UNAVAILABLE');
          const error = f.runEffect(command, params);
          if (error==='UNCHANGED') return record('confirmed','UNCHANGED');
          if (error) return record('failed', error);
          const after = this.frame!;
          if (after.tabId !== f.tabId || after.documentId !== f.documentId) return record('failed', 'VERIFY_STATE');
          if (command.startsWith('panel.')) {
            const changed=(key:string)=>after.canvasInputs?.[key]!==f.canvasInputs?.[key];
            const action=String(params.action);
            if(command==='panel.history') {
              const ok=action==='jump'?after.index===params.index:
                changed(action==='snapshot'||action==='deleteSnapshot'?'snapshots':'comments');
              return ok?record('confirmed',action==='jump'?'HISTORY_CHANGED':'METADATA_CHANGED'):record('failed','VERIFY_STATE');
            }
            if(command==='panel.styles' && action==='copy')
              return changed('styleClipboard')?record('confirmed','COPIED'):record('failed','VERIFY_STATE');
            if(command==='panel.gradient') {
              if(['save','rename','duplicate','delete'].includes(action))
                return changed('presets')?record('confirmed','PRESETS_CHANGED'):record('failed','VERIFY_STATE');
              if(action==='open') return after.canvasInputs?.tool==='gradient'?record('confirmed','VIEW_CHANGED'):record('failed','VERIFY_STATE');
              if(action==='reset' && changed('gradient') && after.revision===f.revision) return record('confirmed','TOOL_CHANGED');
            }
            return after.revision!==f.revision?record('confirmed','HISTORY_CHANGED'):record('failed','VERIFY_STATE');
          }
          if (command.startsWith('smartFilter.')) return filterResult(command,f,after,params)
            ? record('confirmed',after.revision===f.revision?'VIEW_CHANGED':'HISTORY_CHANGED') : record('failed','VERIFY_STATE');
          if (command === 'mask.requestApply') return after.canvasInputs?.modal==='apply-mask-confirm' &&
            after.revision===f.revision ? record('confirmed','DIALOG_OPEN') : record('failed','VERIFY_STATE');
          if (command === 'mask.copy') return after.canvasInputs?.maskClipboard &&
            after.canvasInputs.maskClipboard!==f.canvasInputs?.maskClipboard && after.revision===f.revision
            ? record('confirmed','COPIED') : record('failed','VERIFY_STATE');
          if (command === 'mask.paste' || command === 'mask.copyTo') {
            const key = params.target==='mask' ? 'mask' : 'smartFiltersMask';
            const dest = command==='mask.paste' ? f.active : params.layerId;
            const prev = f.layers.find(l=>l.id===dest)?.[key];
            const next = after.layers.find(l=>l.id===dest)?.[key];
            return next && next.id!==prev?.id && after.active===dest && after.target===params.target &&
              after.revision!==f.revision ? record('confirmed','HISTORY_CHANGED') : record('failed','VERIFY_STATE');
          }
          if (command === 'mask.view') {
            const wanted = params.visible ? 'grayscale-preview' : 'normal';
            return after.canvasInputs?.maskViewMode === wanted && after.target === params.target && after.revision === f.revision
              ? record('confirmed',f.canvasInputs?.maskViewMode === wanted ? 'UNCHANGED' : 'VIEW_CHANGED')
              : record('failed','VERIFY_STATE');
          }
          if (command === 'mask.delete' || command === 'mask.reset' || command === 'mask.invert') {
            const key = params.target === 'mask' ? 'mask' : 'smartFiltersMask';
            const before = f.layers.find(l=>l.id===f.active)?.[key];
            const layer = after.layers.find(l=>l.id===f.active);
            const changed = layer?.[key];
            const value = command==='mask.reset' ? (params.color==='white' ? 255 : 0)
              : (before?.backgroundValue ?? 255)===255 ? 0 : 255;
            const correct = command==='mask.delete' ? !changed && after.target==='layer'
              : changed?.id===before?.id && changed?.backgroundValue===value && after.target===params.target;
            return before && layer && correct && after.active===f.active && after.revision!==f.revision
              ? record('confirmed','HISTORY_CHANGED') : record('failed','VERIFY_STATE');
          }
          if (command === 'advanced.open') return after.canvasInputs?.modal !== f.canvasInputs?.modal ?
            record('confirmed','DIALOG_OPEN') : record('failed','UNAVAILABLE');
          if (command === 'effects.preview' || params.action === 'cancel')
            return after.canvasInputs?.effectPreview !== f.canvasInputs?.effectPreview && after.revision === f.revision ?
              record('confirmed','PREVIEW_CHANGED') : record('failed','VERIFY_STATE');
          if (params.action === 'target') return after.target === params.target ? record('confirmed') : record('failed','INVALID_TARGET');
          return after.revision !== f.revision ? record('confirmed','HISTORY_CHANGED') : record('failed','VERIFY_STATE');
        }
        if (command.startsWith('canvas.')) {
          if (!f.runCanvas) return record('failed', 'NO_CANVAS');
          const error = f.runCanvas(command as CanvasCommand, params);
          if (error) return record('failed', error);
          const after = this.frame!;
          if (after.tabId !== f.tabId || after.documentId !== f.documentId) return record('failed', 'VERIFY_STATE');
          if (command === 'canvas.configure' && after.canvasInputs?.tool !== params.tool) return record('failed', 'WRONG_TOOL');
          if (command==='canvas.workspace' && ['selectAll','invertSelection','deselect'].includes(String(params.action)) &&
              after.revision===f.revision) return record('failed','VERIFY_STATE');
          if (params.action === 'newLayer' && after.layers.length !== f.layers.length + 1) return record('failed', 'VERIFY_STATE');
          if (params.action === 'startTransform' && !after.canvasInputs?.transform) return record('failed', 'NO_TRANSFORM');
          if ((params.action === 'applyTransform' || params.action === 'cancelTransform') && after.canvasInputs?.transform)
            return record('failed', 'VERIFY_STATE');
          return record('confirmed', after.revision === f.revision ? 'INPUT_SENT' : 'HISTORY_CHANGED');
        }
        f.apply(command, params);
        return confirmed(f, this.frame!, command, params) ? record('confirmed') : record('failed', 'VERIFY_STATE');
      } catch {
        return record('failed', 'VERIFY_STATE');
      } finally {
        this.running = undefined;
      }
    };
    const result = execute();
    this.requests.set(id, { signature, result, cancel });
    if (this.requests.size > 128) {
      // Never evict the in-flight request on a burst of rejected calls.
      for (const key of this.requests.keys()) {
        if (key !== this.running) {
          this.requests.delete(key);
          break;
        }
      }
    }
    return result.then(r => structuredClone(r));
  }
}
