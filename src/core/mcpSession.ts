import { filterCommands } from './smartFilterCommands';
import type { CommandRegistry } from './commandRegistry';

export const access = {
  read: ['doc.inspect','doc.thumbnail'],
  edit: ['files.importPng',...filterCommands,'mask.copy','mask.paste','mask.copyTo','mask.requestApply','mask.invert','mask.reset','mask.delete','mask.view','layer.select','layer.rename','layer.duplicate','layer.opacity','layer.visibility','layer.group',
    'canvas.configure','canvas.gesture','canvas.action','effects.action','effects.preview','effects.resolve'],
  files: ['files.png','files.copy','app.openExport'],
} as const;
export const mcpTools = ['shape','text','brush','fill','gradient'] as const;
export type Permission = keyof typeof access;
export const planned = [...access.edit,...access.files];
export const permission = (command:string) => (Object.keys(access) as Permission[])
  .find(k => access[k].some(id => id === command));
export const mcpControl = {
  'session.request':'Solicitar autorización una sola vez. Enviar goal (1 a 240 caracteres) y plan (hasta 128 comandos de edición y archivos en orden). Las lecturas no consumen pasos.',
  'session.status':'Consultar estado, permisos, índice y paso en curso. Con edición se incluye el contexto vigente. Esperar active antes de actuar.',
  'session.results':'Consultar los últimos 128 resultados de esta conexión mientras siga autorizada.',
  'session.cancel':'Cancelar el trabajo pendiente y cerrar el acceso de esta conexión sin deshacer los pasos confirmados.',
};
type Args = Record<string,unknown>;
type Scope = {tab:string; doc:string; context:string; ready:boolean};
type View = {
  status:'waiting'|'pending'|'active'|'cancelled'|'revoked'|'disconnected';
  client:string; goal:string; plan:string[]; grants:Permission[]; index:number;
  current?:string; history:{command:string;status:string}[];
};
type Task = {id:string; uuid:string; command:string; cancelled:boolean};
export const publicError = (code:string) => ({error:code});

export class McpSession {
  scope?:Scope;
  private bound?: Scope;
  private task?:Task;
  private preview = false;
  private listeners = new Set<()=>void>();
  private view:View = {status:'waiting',client:'',goal:'',plan:[],grants:[],index:0,history:[]};
  constructor(private registry:CommandRegistry,private clearPreview:()=>void) {}
  snapshot = () => this.view;
  subscribe = (fn:()=>void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  private patch(values:Partial<View>) {
    this.view = {...this.view,...values};
    for (const fn of this.listeners) fn();
  }
  update(scope?:Scope) {
    this.scope = scope;
    if (this.bound && (!scope || scope.tab !== this.bound.tab || scope.doc !== this.bound.doc))
      this.stop('revoked');
  }
  approve(grants:Permission[]) {
    if (!this.scope?.ready || this.view.status !== 'pending' || !grants.length) return;
    this.bound = {...this.scope};
    this.patch({status:'active',grants:[...grants]});
  }
  stop(status:'cancelled'|'revoked'|'disconnected',id?:string) {
    if (id !== undefined && this.task?.id !== id) return;
    this.bound = undefined;
    const t = this.task;
    if (t) {
      t.cancelled = true;
      if (permission(t.command) === 'edit') void this.registry.execute('operations.cancel',{requestId:t.uuid}).catch(()=>{});
    }
    if (this.preview || t?.command === 'effects.preview') this.clearPreview();
    this.preview = false;
    this.patch({status,current:undefined,grants:[]});
  }
  downloadGuard() {
    const t = this.task;
    return t && (t.command === 'files.copy' || t.command === 'files.png' || t.command === 'files.importPng') ? () => !t.cancelled && this.task === t && !!this.bound : undefined;
  }
  private request(args:Args,client:string) {
    if (this.view.status !== 'waiting') return publicError('SESSION_USED');
    if (typeof args.goal !== 'string' || !args.goal.trim() || args.goal.length > 240 ||
      !Array.isArray(args.plan) || args.plan.length > 128 ||
      args.plan.some(v => !planned.some(c => c === v))) return publicError('INVALID_PLAN');
    this.patch({status:'pending',client:client.slice(0,80),goal:args.goal,plan:[...args.plan]});
    return {status:'pending'};
  }
  async call(id:string,command:string,args:Args,client:string) {
    if (command === 'session.request') return this.request(args,client);
    const v = this.view;
    if (command === 'session.status') return {status:v.status,grants:v.grants,index:v.index,current:v.current,
      ...(v.grants.includes('edit') && {context:this.scope?.context})};
    if (command === 'session.cancel' && (v.status === 'pending' || v.status === 'active')) {
      this.stop('cancelled');
      return {status:'cancelled'};
    }
    if (!this.bound || v.status !== 'active') return publicError('NOT_AUTHORIZED');
    if (command === 'session.results') return {history:structuredClone(v.history)};
    const role = permission(command);
    if (!role || !v.grants.includes(role)) return publicError('PERMISSION_DENIED');
    if (this.task) return publicError('BUSY');
    if (command === 'effects.resolve' && !this.preview) return publicError('NO_AGENT_PREVIEW');
    if (role !== 'read' && v.plan[v.index] !== command) return publicError('OUT_OF_PLAN');
    if (!this.scope || (!this.scope.ready && command !== 'doc.inspect')) return publicError('BUSY');
    if (Object.hasOwn(args,'requestId') || (command === 'canvas.action' && args.action !== 'newLayer') ||
      (command.startsWith('canvas.') && command !== 'canvas.action' && !mcpTools.some(tool => tool === args.tool)))
      return publicError('NOT_ALLOWED');
    const t:Task = {id,uuid:crypto.randomUUID(),command,cancelled:false};
    this.task = t;
    this.patch({current:command});
    let status = 'failed';
    try {
      // Never forward a caller's cached UUID or a file path.
      const params = role === 'edit' ? (command === 'files.importPng' ? args : {...args,requestId:t.uuid}) :
        (command === 'files.copy' || command === 'files.png') ? {...args,context:this.scope.context} : args;
      const result = await this.registry.execute<Record<string,unknown>>(command,params);
      if (t.cancelled || !this.bound) return publicError('CANCELLED');
      if (role === 'edit' && result.status !== 'confirmed') return publicError(String(result.code || 'FAILED'));
      if (role === 'files' && !(result.downloadRequested || result.opened)) return publicError('NOT_STARTED');
      if (command === 'effects.preview') this.preview = true;
      if (command === 'effects.resolve') this.preview = false;
      status = 'confirmed';
      if (role !== 'read') this.patch({index:v.index+1});
      return role === 'read' ? {untrustedData:result} : result;
    } catch {
      return publicError(t.cancelled ? 'CANCELLED' : 'INVALID_OR_UNAVAILABLE');
    } finally {
      this.task = undefined;
      this.patch({current:undefined,history:[...v.history.slice(-127),{command,status:t.cancelled?'cancelled':status}]});
    }
  }
}
