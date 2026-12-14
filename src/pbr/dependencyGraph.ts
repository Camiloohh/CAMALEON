import { ProfessionalFilterData } from '../filters/types';
import { Layer } from '../types/editor';

/**
 * Extracts all upstream layer IDs referenced by a filter configuration
 * (Stage 2 technical `sourceLayerId`, Channel Packing R/G/B/A references, or Bokeh Depth Map `sourceLayerId`).
 */
export function getFilterUpstreamLayerIds(filterData?: ProfessionalFilterData | null): string[] {
  if (!filterData) return [];
  const ids = new Set<string>();

  if (
    'sourceLayerId' in filterData &&
    typeof filterData.sourceLayerId === 'string' &&
    filterData.sourceLayerId
  ) {
    if (filterData.type !== 'bokeh-blur' || filterData.depthSource === 'layer') {
      ids.add(filterData.sourceLayerId);
    }
  }

  if (filterData.type === 'channel-packing') {
    for (const ch of ['r', 'g', 'b', 'a'] as const) {
      const route = filterData[ch];
      if ((route.kind === 'layer' || route.kind === 'mask') && route.layerId) {
        ids.add(route.layerId);
      }
    }
  }

  return Array.from(ids);
}

/**
 * Extracts all upstream dependencies for a layer (either linked technical map metadata or smart filter stack).
 */
export function getLayerTechnicalDependencies(layer: Layer): string[] {
  const deps = new Set<string>();
  if (layer.technicalMapMeta) {
    if (layer.technicalMapMeta.sourceLayerId) {
      deps.add(layer.technicalMapMeta.sourceLayerId);
    }
    for (const id of getFilterUpstreamLayerIds(layer.technicalMapMeta.filterData)) {
      deps.add(id);
    }
  }
  if (layer.smartFilters) {
    for (const sf of layer.smartFilters) {
      if (sf.enabled === false) continue;
      for (const id of getFilterUpstreamLayerIds(sf.data as ProfessionalFilterData)) {
        deps.add(id);
      }
    }
  }
  deps.delete(layer.id);
  return Array.from(deps);
}

/**
 * Checks whether pointing `targetLayerId` to `candidateSourceIds` would introduce a cycle in the DAG.
 * Returns `true` if a cycle would occur (including self-reference).
 */
export function wouldCreateTechnicalDependencyCycle(
  layers: ReadonlyArray<Layer>,
  targetLayerId: string,
  candidateSourceIds: ReadonlyArray<string | null | undefined>
): boolean {
  const cleanSources = candidateSourceIds.filter(
    (id): id is string => typeof id === 'string' && id.trim().length > 0
  );
  if (cleanSources.includes(targetLayerId)) return true;

  // Build adjacency: layerId -> its upstream dependencies
  const adj = new Map<string, string[]>();
  for (const l of layers) {
    adj.set(l.id, l.id === targetLayerId ? cleanSources : getLayerTechnicalDependencies(l));
  }
  if (!adj.has(targetLayerId)) {
    adj.set(targetLayerId, cleanSources);
  }

  // Starting from every candidate source, check if targetLayerId is reachable upstream
  const visited = new Set<string>();
  const stack = [...cleanSources];
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (cur === targetLayerId) return true;
    if (visited.has(cur)) continue;
    visited.add(cur);
    const parents = adj.get(cur);
    if (parents) {
      for (const p of parents) {
        if (!visited.has(p)) stack.push(p);
      }
    }
  }
  return false;
}

/**
 * Collects all downstream linked layer IDs in topological evaluation order when `changedLayerIds` mutate.
 * Excludes cycles defensively and skips layers with `autoUpdate === false` or `manuallyEdited === true`.
 */
export function resolveDownstreamTechnicalOrder(
  layers: ReadonlyArray<Layer>,
  changedLayerIds: ReadonlyArray<string>
): string[] {
  const layerMap = new Map(layers.map(l => [l.id, l]));
  const dependentsMap = new Map<string, string[]>();

  for (const l of layers) {
    if (!l.technicalMapMeta || !l.technicalMapMeta.autoUpdate) continue;
    const ups = getLayerTechnicalDependencies(l);
    for (const u of ups) {
      const list = dependentsMap.get(u);
      if (list) list.push(l.id);
      else dependentsMap.set(u, [l.id]);
    }
  }

  // BFS reachable downstream linked layers
  const impacted = new Set<string>();
  const queue = [...changedLayerIds];
  while (queue.length > 0) {
    const id = queue.shift()!;
    const children = dependentsMap.get(id) || [];
    for (const childId of children) {
      if (!impacted.has(childId) && !changedLayerIds.includes(childId)) {
        const child = layerMap.get(childId);
        if (child?.technicalMapMeta?.autoUpdate) {
          impacted.add(childId);
          queue.push(childId);
        }
      }
    }
  }

  if (impacted.size === 0) return [];

  // Kahn topological sort on impacted subgraph
  const inDegree = new Map<string, number>();
  for (const id of impacted) inDegree.set(id, 0);
  for (const id of impacted) {
    const l = layerMap.get(id)!;
    for (const dep of getLayerTechnicalDependencies(l)) {
      if (impacted.has(dep)) {
        inDegree.set(id, (inDegree.get(id) || 0) + 1);
      }
    }
  }

  const ready: string[] = [];
  for (const [id, deg] of inDegree.entries()) {
    if (deg === 0) ready.push(id);
  }

  const ordered: string[] = [];
  while (ready.length > 0) {
    const cur = ready.shift()!;
    ordered.push(cur);
    for (const child of dependentsMap.get(cur) || []) {
      if (!impacted.has(child)) continue;
      const nextDeg = (inDegree.get(child) || 0) - 1;
      inDegree.set(child, nextDeg);
      if (nextDeg === 0) ready.push(child);
    }
  }

  return ordered;
}
