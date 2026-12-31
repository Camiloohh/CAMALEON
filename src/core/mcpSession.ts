import { filterCommands } from './smartFilterCommands';
import type { CommandRegistry } from './commandRegistry';

export const access = {
  read: ['doc.inspect','doc.thumbnail','doc.getInfo','panel.inspect','ui.inventory','advanced.status',
    'operations.list','review.capture','review.compare'],
  edit: ['files.importPng',...filterCommands,'mask.copy','mask.paste','mask.copyTo','mask.requestApply','mask.invert','mask.reset','mask.delete','mask.view','layer.select','layer.rename','layer.duplicate','layer.opacity','layer.visibility','layer.group',
    'canvas.configure','canvas.gesture','canvas.action','effects.action','effects.preview','effects.resolve',
    'canvas.view','canvas.workspace','canvas.transform','history.undo','history.redo',
    'smartFilter.remove','smartFilter.clear','smartFilter.copyTo',
    'editing.document','editing.layers','editing.pixels','editing.options','editing.open',
    'panel.layers','panel.styles','panel.history','panel.gradient','panel.closeMenu','advanced.open',
    'app.openCameraRaw','app.openPbr3dPreview','app.openSettings','app.openMacros'],
  files: ['files.png','files.copy','app.openExport'],
} as const;
// Every catalog command must have exactly one scope, including commands kept local.
export const localReasons:Record<string,string> = {
  'files.create':'Abre otra pestaña y cambia el documento autorizado.',
  'files.open':'Requiere un File o selector y abre otra pestaña.',
  'files.recovery':'Accede a borradores de otras sesiones y cambia de pestaña.',
  'files.save':'Puede sobrescribir un archivo vinculado. Para descargar otra copia usar files.copy.',
  'files.asset':'Usa archivos locales y puede instalar recursos. Para imágenes PNG usar files.importPng.',
  'files.atlas':'Ejecuta un exportador instalado con acceso a píxeles.',
  'plugin.run':'Ejecuta código de complementos bajo los permisos del editor.',
  'selection.ai':'La inferencia y la posible descarga de pesos se gestionan en el editor.',
  'recipe.start':'La grabación puede incluir intervenciones manuales fuera del plan.',
  'recipe.stop':'La grabación incluye texto y parámetros de acciones locales.',
  'recipe.play':'Los pasos requieren autorización individual en el plan MCP.',
  'operations.cancel':'Opera por UUID del editor. Para el trabajo remoto usar session.cancel.',
};
// Explicit lists shared with tools/list. New local variants require a deliberate review.
export const mcpTools = ['shape','text','brush','fill','gradient','select','direct-select','hand','zoom','rotate-view',
  'crop','eraser','clone-stamp','healing-brush','eyedropper','marquee-rect','marquee-ellipse','select-brush',
  'magic-wand','lasso','poly-lasso','magnetic-lasso','pen','pen-curvature','pen-freeform','pen-add-point',
  'pen-delete-point','pen-convert-point'] as const;
export const mcpActions:Record<string,readonly string[]> = {
  'canvas.action':['newLayer','startTransform','applyTransform','cancelTransform','applyCrop','cancelCrop',
    'penClose','penFinish','penUndo','penCancel'],
  'editing.document':['rename','rotate','profile','clearDetection','research','working','autoUpdate','recompute','intensity','locate','liquify'],
  'editing.options':['brush','color','eyedropper','clearClone','crop','compare'],
  'editing.open':['rasterize','adjustment','filter','maskConflict','sidebar','brushes','filterProperties'],
  'panel.gradient':['create','apply','reset','open','reverse'],
  'advanced.open':['size','color','assign','convert','proof','styles','pbrExport','fonts','palette','snap',
    'canvasSize','curves','modifySelection','saveSelection','loadSelection'],
};
export function allowedVariant(command:string,args:Record<string,unknown>) {
  if (command==='canvas.configure' || command==='canvas.gesture') return mcpTools.some(t=>t===args.tool);
  return !Object.hasOwn(mcpActions,command) || mcpActions[command].some(a=>a===args.action);
}

const actionByRoute:Record<string,string>={
  onFreeTransform:'startTransform',transform:'startTransform',onAddEmptyLayer:'newLayer',
  onApplyCrop:'applyCrop',onCancelCrop:'cancelCrop',
  onOpenImageSize:'size','image-size':'size',onOpenLayerStyles:'styles','layer-styles':'styles',
  onOpenColorSettings:'color','color-settings':'color',onOpenAssignProfile:'assign','assign-profile':'assign',
  onOpenConvertProfile:'convert','convert-profile':'convert',onOpenSoftProofSetup:'proof','soft-proof':'proof',
  onOpenPbrBatchExport:'pbrExport','pbr-batch-export':'pbrExport',
};

type InventoryRow={id:string;family:string;command:string|null;status:string;reason?:string|null;params?:unknown;maskTarget?:string};
export function remoteRoute(row:InventoryRow) {
  const {id,command,status,reason}=row;
  const action=actionByRoute[id.split('.').at(-1)!];
  const params:Args = id.startsWith('tool.') ? {tool:id.slice(5)} :
    id.startsWith('shape.') ? {tool:'shape',shape:id.slice(6)} :
    (row.params as Args | undefined) ?? (action ? {action} : {});
  const genericTool=(command==='canvas.configure' || command==='canvas.gesture') && !params.tool;
  const supported=command && permission(command) && (genericTool || allowedVariant(command,params));
  return {id,status,mcp:supported ? command : null,
    ...(supported && Object.keys(params).length && {params}),...(row.maskTarget && {maskTarget:row.maskTarget}),
    ...(reason && {reason})};
}

function inventoryForAgent(rows:unknown,args:Record<string,unknown>) {
  if (!Array.isArray(rows)) throw Error('NO_INVENTORY');
  return rows.filter(r=>(!args.id || args.id===r.id) && (!args.family || args.family===r.family)).map(remoteRoute);
}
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
type Scope = {tab:string; doc:string; context:string; ready:boolean; transforming?:boolean; pixels?:unknown; style?:unknown};
type View = {
  status:'waiting'|'pending'|'active'|'cancelled'|'revoked'|'disconnected';
  client:string; goal:string; plan:string[]; grants:Permission[]; index:number;
  current?:string; history:{command:string;status:string}[];
};
type Task = {id:string; uuid:string; command:string; cancelled:boolean};
export const publicError = (code:string) => ({error:code});

export class McpSession {
  scope?:Scope;
  private bound?: Pick<Scope,'tab'|'doc'>;
  private task?:Task;
  private preview = false;
  private transform = false;
  private operations = new Set<string>();
  private copied = new Set<string>();
  reviewing() {
    return this.task?.command==='review.capture' || this.task?.command==='review.compare';
  }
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
    if (!scope?.transforming) this.transform = false;
    // A manual copy supersedes the previous agent-owned clipboard.
    if (this.scope?.pixels!==scope?.pixels) this.copied.delete('editing.pixels');
    if (this.scope?.style!==scope?.style) this.copied.delete('panel.styles');
    this.scope = scope;
    if (this.bound && (!scope || scope.tab !== this.bound.tab || scope.doc !== this.bound.doc))
      this.stop('revoked');
  }
  approve(grants:Permission[]) {
    if (!this.scope?.ready || this.view.status !== 'pending' || !grants.length) return;
    this.bound = {tab:this.scope.tab,doc:this.scope.doc};
    this.patch({status:'active',grants:[...grants]});
  }
  stop(status:'cancelled'|'revoked'|'disconnected',id?:string) {
    if (id !== undefined && this.task?.id !== id) return;
    this.bound = undefined;
    this.copied.clear();
    this.transform=false;
    const t = this.task;
    if (t) {
      t.cancelled = true;
      if (this.operations.has(t.uuid)) void this.registry.execute('operations.cancel',{requestId:t.uuid}).catch(()=>{});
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
    const transformStep=command==='canvas.transform' || (command==='canvas.action' &&
      (args.action==='applyTransform' || args.action==='cancelTransform'));
    if (transformStep && !this.transform) return publicError('NO_AGENT_TRANSFORM');
    if (!this.scope || (!this.scope.ready && !(this.scope.transforming && transformStep) &&
        !['doc.inspect','ui.inventory','operations.list'].includes(command))) return publicError('BUSY');
    const clipboard=command==='panel.styles' || command==='editing.pixels';
    if (clipboard && args.action==='paste' && !this.copied.has(command)) return publicError('COPY_REQUIRED');
    if (Object.hasOwn(args,'requestId') || !allowedVariant(command,args) ||
        (command==='review.compare' && Object.hasOwn(args,'png')) ||
        (command==='ui.inventory' && Object.entries(args).some(([k,v])=>!['id','family'].includes(k) || typeof v!=='string')))
      return publicError('NOT_ALLOWED');
    const t:Task = {id,uuid:crypto.randomUUID(),command,cancelled:false};
    this.task = t;
    this.patch({current:command});
    let status = 'failed';
    try {
      const dialog=command.startsWith('app.open');
      const transaction=role==='edit' && !dialog && command!=='files.importPng' && command!=='panel.closeMenu';
      if (transaction) {
        this.operations.add(t.uuid);
        if (this.operations.size>384) this.operations.delete(this.operations.values().next().value!);
      }
      const params = transaction ? {...args,requestId:t.uuid} :
        command==='ui.inventory' ? {} : (command==='files.copy' || command==='files.png') ? {...args,context:this.scope.context} : args;
      const result = await this.registry.execute<Record<string,unknown>>(command,params);
      if (t.cancelled || !this.bound) return publicError('CANCELLED');
      if (role==='read') {
        const data=command==='ui.inventory' ? inventoryForAgent(result,args) :
          command==='operations.list' && Array.isArray(result) ? result.filter(r=>this.operations.has(r.requestId)) : result;
        status='confirmed';
        return {untrustedData:data};
      }
      if ((transaction || command==='files.importPng') && result.status!=='confirmed')
        return publicError(String(result.code || 'FAILED'));
      if ((dialog && !result.opened) || (command==='panel.closeMenu' && !result.closed) ||
          (role==='files' && !dialog && !result.downloadRequested)) return publicError('NOT_STARTED');
      if (command==='canvas.action' && args.action==='startTransform') this.transform=!!this.scope?.transforming;
      if (clipboard && (args.action==='copy' || args.action==='cut')) this.copied.add(command);
      if (command === 'effects.preview') this.preview = true;
      if (command === 'effects.resolve') this.preview = false;
      status = 'confirmed';
      this.patch({index:v.index+1});
      return result;
    } catch {
      return publicError(t.cancelled ? 'CANCELLED' : 'INVALID_OR_UNAVAILABLE');
    } finally {
      this.task = undefined;
      this.patch({current:undefined,history:[...v.history.slice(-127),{command,status:t.cancelled?'cancelled':status}]});
    }
  }
}
