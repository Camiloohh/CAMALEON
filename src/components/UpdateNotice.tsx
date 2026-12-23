import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useI18n } from '../i18n/useI18n';
import { finishUpdate, pendingUpdate, restoreUpdate } from '../utils/updateWorkspace';
import type { useWorkspaceDocuments } from '../hooks/useWorkspaceDocuments';

async function deployedVersion() {
  const response = await fetch('/version.json', { cache: 'no-store', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw Error('Version unavailable');
  const { version } = await response.json();
  if (typeof version !== 'string' || !version) throw Error('Invalid version');
  return version;
}

export function UpdateNotice({ blocked, workspace, hydrate }: {
  blocked: boolean;
  workspace: ReturnType<typeof useWorkspaceDocuments>;
  hydrate: (ids: undefined, owner: string) => Promise<unknown>;
}) {
  const { tr } = useI18n();
  const [pending] = useState(pendingUpdate);
  const [status, setStatus] = useState<'idle' | 'saving' | 'restoring' | 'failed' | 'retry'>(pending ? 'restoring' : 'idle');
  const [available, setAvailable] = useState('');
  const [later, setLater] = useState('');
  const latest = useRef({ workspace, blocked });
  latest.current = { workspace, blocked };
  const dialog = useRef<HTMLDialogElement>(null);
  const busy = status === 'saving' || status === 'restoring' || status === 'retry';

  useEffect(() => {
    if (!busy) return;
    const node = dialog.current!;
    node.showModal();
    const stop = (event: KeyboardEvent) => event.stopImmediatePropagation();
    window.addEventListener('keydown', stop, true);
    return () => {
      window.removeEventListener('keydown', stop, true);
      node.close();
    };
  }, [busy]);

  useEffect(() => {
    if (!pending || status !== 'restoring') return;
    void restoreUpdate(pending, latest.current.workspace.restoreTabs)
      .then(() => setStatus('idle'), () => setStatus('retry'));
  }, [pending, status]);

  useEffect(() => {
    if (pending && status === 'idle' && workspace.tabs.length) finishUpdate(pending);
  }, [pending, status, workspace.tabs.length]);

  useEffect(() => {
    if (!later) return;
    const timer = window.setTimeout(() => setLater(''), 30 * 60 * 1000);
    return () => clearTimeout(timer);
  }, [later]);

  useEffect(() => {
    if (!import.meta.env.PROD || busy) return;
    let disposed = false;
    let checking = false;
    const check = async () => {
      if (document.hidden || !navigator.onLine || checking) return;
      checking = true;
      try {
        const version = await deployedVersion();
        if (!disposed) setAvailable(version === import.meta.env.VITE_CAMALEON_BUILD ? '' : version);
      } catch { /* Keep working offline. */ }
      finally { checking = false; }
    };
    void check();
    const timer = window.setInterval(check, 120000);
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    navigator.serviceWorker?.addEventListener('controllerchange', check);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
      navigator.serviceWorker?.removeEventListener('controllerchange', check);
    };
  }, [busy]);

  async function update() {
    setStatus('saving');
    try {
      for (const tab of workspace.tabs) await hydrate(undefined, tab.tabId);
      const version = await deployedVersion();
      if (version === import.meta.env.VITE_CAMALEON_BUILD) {
        setAvailable('');
        setStatus('idle');
        return;
      }
      if (latest.current.blocked) throw Error('Editor busy');
      await latest.current.workspace.reloadForUpdate();
    } catch {
      setStatus('failed');
    }
  }

  if (busy) return createPortal(
    <dialog ref={dialog} onCancel={e => e.preventDefault()}
      className="m-auto rounded-lg bg-neutral-800 p-5 text-sm text-white backdrop:bg-black/60">
      {status === 'retry' ? <>
        {tr('No se pudo abrir la copia local.', 'Could not open the local backup.')}
        <button className="ml-3 underline" onClick={() => setStatus('restoring')}>{tr('Reintentar', 'Retry')}</button>
      </> : status === 'saving' ? tr('Preparando actualización…', 'Preparing update…')
        : tr('Restaurando proyectos…', 'Restoring projects…')}
    </dialog>, document.body
  );
  if (blocked || !available || available === later) return null;
  return (
    <aside role="status" data-testid="update-notice"
      className="fixed bottom-5 right-5 z-[500] max-w-[90vw] rounded-xl border border-neutral-600 bg-neutral-800 p-4 text-xs text-neutral-100 shadow-xl">
      <strong>{tr('Actualización disponible', 'Update available')}</strong>
      <p className="mt-1">{status === 'failed'
        ? tr('No se pudo actualizar. Tus proyectos siguen abiertos.', 'Update failed. Your projects are still open.')
        : tr('Se conservarán tus pestañas y cambios.', 'Your tabs and edits will be preserved.')}</p>
      <div className="mt-3 flex justify-end gap-3">
        <button onClick={() => { setLater(available); setStatus('idle'); }}>{tr('Más tarde', 'Later')}</button>
        <button className="rounded bg-[var(--camaleon-accent)] px-3 py-1.5 font-medium text-white" onClick={update}>
          {tr('Actualizar ahora', 'Update now')}
        </button>
      </div>
    </aside>
  );
}
