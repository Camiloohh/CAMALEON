import type { getEditorCatalog } from './editorCatalog';

// Same bounded discovery response for local automation and stdio. Never include document data.
export function queryCatalog(catalog:ReturnType<typeof getEditorCatalog>,effect:unknown) {
  if (effect===undefined) return catalog;
  const routes=catalog.ui.filter(g=>'command' in g && g.command==='effects.action');
  if (effect==='list') return {catalogVersion:catalog.catalogVersion,
    effects:routes.map(({id,title})=>({id,title}))};
  const guide=routes.find(g=>g.id===effect);
  return guide ? {catalogVersion:catalog.catalogVersion,guide} : {error:'UNKNOWN_EFFECT'};
}
