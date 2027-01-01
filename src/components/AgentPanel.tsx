import { useState, useSyncExternalStore } from 'react';
import { Cable, ChevronDown, ChevronUp } from 'lucide-react';
import { useI18n } from '../i18n/useI18n';
import type { McpSession, Permission } from '../core/mcpSession';
import { editorCommandRegistry } from '../core/commandRegistry';

export function AgentPanel({session,name,ready}:{session:McpSession;name:string;ready:boolean}) {
  const state = useSyncExternalStore(session.subscribe,session.snapshot);
  const [grants,setGrants] = useState<Permission[]>([]);
  const [fold,setFold] = useState(false);
  const {tr} = useI18n();
  const {plan,status,index,current,history} = state;
  const visual=state.visual;
  const stages={plan:tr('Tras el plan de edición','After planned edits'),preview:tr('Esperando imagen','Awaiting image'),
    decide:tr('Evaluando imagen','Assessing image'),correct:tr('Ajuste pendiente','Correction pending'),
    accepted:tr('Imagen aceptada por el agente','Image accepted by agent')};
  const pending = status === 'pending', active = status === 'active';
  const creating=plan[0]==='files.create' && index===0;
  const labels = {read:tr('Leer documento, paneles, comentarios, recursos y estado del editor','Read document, panels, comments, resources and editor status'),
    edit:tr('Editar, eliminar capas, usar historial y abrir diálogos','Edit, delete layers, use history and open dialogs'), files:tr('Descargar copias y abrir exportación','Download copies and open export')};
  const states = {waiting:tr('En espera','Waiting'),pending:tr('Solicitud de acceso','Access request'),active:tr('Conectado','Connected'),
    cancelled:tr('Cancelado','Cancelled'),revoked:tr('Acceso revocado','Access revoked'),disconnected:tr('Desconectado','Disconnected')};
  const title = (cmd:string) => editorCommandRegistry.get(cmd)?.title || cmd;
  const results:Record<string,string> = {confirmed:tr('Confirmado','Confirmed'),failed:tr('Falló','Failed'),cancelled:tr('Cancelado','Cancelled')};
  const button = 'rounded-md px-3 py-1.5 bg-[var(--camaleon-card)] hover:brightness-125 disabled:opacity-40';
  const muted = 'text-[var(--camaleon-text-muted)]';
  const accent = 'text-[var(--camaleon-accent)]';
  return <aside aria-label="MCP" data-testid="mcp-panel" data-status={status}
    className="fixed bottom-8 right-4 z-[9999] max-w-[94vw] rounded-xl border border-[var(--camaleon-border)] bg-[var(--camaleon-panel)] text-[var(--camaleon-text)] shadow-2xl text-xs">
    <div className="flex items-center gap-2 p-2">
      <button className="flex items-center gap-2 p-1" aria-expanded={!fold} onClick={()=>setFold(!fold)}>
        <Cable className={accent} size={16}/><strong>MCP</strong>{states[status]}
        {active && <span className={muted}>{index}/{plan.length}</span>}
        {fold ? <ChevronUp size={15}/> : <ChevronDown size={15}/>}
      </button>
      {active && <button className={button} onClick={()=>session.stop('revoked')}>{tr('Revocar','Revoke')}</button>}
    </div>
    {!fold && status !== 'waiting' && <div className="w-80 max-w-[92vw] max-h-[68vh] overflow-auto px-4 pb-4 space-y-3">
      <div className="border-t border-[var(--camaleon-border)] pt-3">
        <div className={muted}>{tr('Solicitante declarado','Reported client')}</div>
        <bdi className="break-all font-semibold">{state.client}</bdi>
        <p dir="auto" className="mt-1 break-words">{state.goal}</p>
      </div>
      {(pending || active) && <div className={accent}>{creating ? tr('Crear y autorizar solo el documento nuevo','Create and authorize only the new document') : name ? <bdi className="break-all">{name}</bdi> : tr('Abre o crea un documento','Open or create a document')}</div>}
      {state.reconstruction && (pending || active) && <div data-testid="reconstruction">
        <strong>{tr('Reconstruir en capas','Rebuild in layers')} · {state.reconstruction.names.length}</strong>
        <div className="break-words max-h-24 overflow-auto">{state.reconstruction.names.join(' · ')}</div>
        {!!state.reconstruction.unresolvedPixels && <div>{tr('Píxeles sin clasificar','Unclassified pixels')} ≈ {state.reconstruction.unresolvedPixels}</div>}
      </div>}
      {visual && <div className="space-y-1 border-l-2 pl-2" data-testid="visual-loop">
        <strong>{tr('Revisión antes de exportar','Review before export')} · {visual.used}/{visual.maxEdits}</strong>
        <div>{visual.actions.map(a=>a==='editing.layers.position'?tr('Posición','Position'):
          a==='editing.layers.fillObject'?tr('Relleno vectorial','Vector fill'):a==='effects.action.tune'?tr('Ajustar efecto','Tune effect'):title(a)).join(' · ')}</div>
        <div className={accent}>{stages[visual.phase]} {visual.next}</div>
        {visual.reference && session.referenceThumbnail() && <div className="flex gap-2 items-center">
          <img className="w-20 h-16 object-contain" src={'data:image/png;base64,'+session.referenceThumbnail()} alt={tr('Referencia','Reference')}/>
          <div>{tr('Referencia','Reference')} · {visual.reference.width} × {visual.reference.height}
            {visual.reference.maxError!==undefined && <div>RMSE ≤ {visual.reference.maxError}</div>}
            {visual.error!==undefined && <div>{tr('Último error','Last error')} · {visual.error.toFixed(5)}</div>}
          </div>
        </div>}
        {visual.reason && <bdi className="block break-words">{visual.reason}</bdi>}
        {pending && <div>{tr('Requiere lectura y edición. El agente elige los ajustes y puede terminar antes.','Requires read and edit. The agent selects adjustments and may finish early.')}</div>}
      </div>}
      {!!plan.length && <details>
        <summary className="cursor-pointer">{tr('Plan de trabajo','Plan')} · {plan.length}</summary>
        <ol className="mt-2 max-h-32 overflow-auto space-y-1">
          {plan.map((cmd,i)=><li key={i} className={i===index?accent:muted}>{i+1}. {title(cmd)}</li>)}
        </ol>
      </details>}
      {pending && <fieldset className="space-y-2">
        <legend className={muted}>{creating ? tr('Solo para el documento nuevo','Only for the new document') : tr('Solo para esta pestaña','Only for this tab')}</legend>
        {(Object.keys(labels) as Permission[]).map(k=><label key={k} className="flex gap-2 items-center">
          <input type="checkbox" checked={grants.includes(k)} onChange={e=>setGrants(e.target.checked ? [...grants,k] : grants.filter(g=>g!==k))}/>
          {labels[k]}
        </label>)}
        {!!plan.length && !state.reconstruction && <p className={muted}>{tr('El plan fija el orden. El agente elige acciones y parámetros de cada comando.','The plan fixes the order. The agent chooses actions and parameters for each command.')}</p>}
        <div className="flex gap-2 pt-2">
          <button className={button} onClick={()=>session.stop('revoked')}>{tr('Rechazar','Deny')}</button>
          <button disabled={!!visual && (!grants.includes('read') || !grants.includes('edit')) || !ready || !grants.length || (creating ? !grants.includes('edit') : !name)} className={button+' flex-1 font-semibold'}
            style={{background:'var(--camaleon-accent)',color:'var(--camaleon-accent-contrast)'}}
            onClick={()=>session.approve(grants)}>{tr('Autorizar','Allow')}</button>
        </div>
      </fieldset>}
      {active && <>
        <div className={muted}>{state.grants.map(k=>labels[k]).join(' · ')}</div>
        <div aria-live="polite">{current ? title(current) : visual && !['plan','accepted'].includes(visual.phase) ? tr('Revisión en curso','Review in progress') : plan[index] ? tr('Siguiente · ','Next · ')+title(plan[index]) : tr('Plan completado','Plan completed')}</div>
        <button className={button} onClick={()=>session.stop('cancelled')}>{tr('Cancelar sesión','Cancel session')}</button>
      </>}
      {!!history.length && <details>
        <summary className="cursor-pointer">{tr('Historial','History')} · {history.length}</summary>
        <ol className="mt-2 max-h-36 overflow-auto">{history.slice().reverse().map((row,i)=>
          <li className="py-1 flex justify-between gap-2" key={i}>{title(row.command)}<span className={muted}>{results[row.status]}</span></li>)}</ol>
      </details>}
    </div>}
  </aside>;
}
