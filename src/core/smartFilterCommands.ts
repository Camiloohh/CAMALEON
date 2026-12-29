import type { Layer } from '../types/editor';
import type { EditFrame } from './editSession';

export const filterCommands = [
  'smartFilter.select','smartFilter.duplicate','smartFilter.move',
  'smartFilter.visibility','smartFilter.stackVisibility','smartFilter.collapse',
] as const;

export const filterRoutes = ['panel.LayersPanel','panel.RightSidebar','panel.PropertiesPanel'].flatMap(prefix=>{
  const routes = [
    ['onSelectSmartFilter','smartFilter.select'],['onUpdateSmartFilter','smartFilter.visibility'],
  ];
  if (prefix!=='panel.PropertiesPanel') routes.push(
    ['onDuplicateSmartFilter','smartFilter.duplicate'],['onReorderSmartFilters','smartFilter.move'],
    ['onToggleAllSmartFilters','smartFilter.stackVisibility'],['onToggleSmartFiltersCollapsed','smartFilter.collapse']);
  return routes.map(([action,command])=>({id:prefix+'.'+action,command}));
});

type Args = Record<string,unknown>;
export function filterCheck(command:string, layer:Layer, p:Args, selected:string|null) {
  if (layer.type!=='smart_object') return 'SMART_OBJECT_REQUIRED';
  const items = layer.smartFilters ?? [];
  if (!items.length) return 'NO_FILTERS';
  const i = items.findIndex(item=>item.id===p.filterId);
  if (command==='smartFilter.stackVisibility')
    return (layer.smartFiltersEnabled!==false)===p.visible ? 'UNCHANGED' : null;
  if (command==='smartFilter.collapse')
    return !!layer.smartFiltersCollapsed===p.collapsed ? 'UNCHANGED' : null;
  if (command==='smartFilter.select' && p.filterId===undefined) return selected===null ? 'UNCHANGED' : null;
  if (i<0) return 'MISSING_FILTER';
  if (command==='smartFilter.select' && selected===p.filterId) return 'UNCHANGED';
  if (command==='smartFilter.visibility' && items[i].enabled===p.visible) return 'UNCHANGED';
  if (command==='smartFilter.move') {
    const j = items.findIndex(item=>item.id===p.anchorId);
    if (j<0) return 'MISSING_FILTER';
    if (i===j) return 'INVALID_TARGET';
    if (i===j+(p.position==='above'?1:-1)) return 'UNCHANGED';
  }
  return null;
}

export function filterResult(command:string, before:EditFrame, after:EditFrame, p:Args) {
  const prev = before.layers.find(l=>l.id===before.active);
  const layer = after.layers.find(l=>l.id===after.active);
  if (!prev || !layer || layer.id!==prev.id || after.target!=='layer' ||
      layer.smartFiltersMask!==prev.smartFiltersMask) return false;
  const items = layer.smartFilters ?? [];
  const index = items.findIndex(f=>f.id===p.filterId);
  const sameRevision = before.revision===after.revision;
  if (command==='smartFilter.select') return sameRevision && after.filter===(p.filterId??null);
  if (command==='smartFilter.collapse') return sameRevision && !!layer.smartFiltersCollapsed===p.collapsed;
  if (sameRevision) return false;
  if (command==='smartFilter.duplicate') {
    const copy = items[index+1];
    return index>=0 && items.length===(prev.smartFilters?.length??0)+1 && !!copy &&
      copy.id===after.filter && !prev.smartFilters?.some(f=>f.id===copy.id) && copy.type===items[index].type;
  }
  if (command==='smartFilter.move') {
    const anchor = items.findIndex(f=>f.id===p.anchorId);
    return index>=0 && anchor>=0 && index===anchor+(p.position==='above'?1:-1);
  }
  if (command==='smartFilter.visibility') return index>=0 && items[index].enabled===p.visible;
  return command==='smartFilter.stackVisibility' && (layer.smartFiltersEnabled!==false)===p.visible;
}
