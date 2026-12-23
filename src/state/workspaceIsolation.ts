import { SurfaceStore } from '../engine/SurfaceStore';
import type { Layer, SavedSelectionEntry } from '../types/editor';
import type { ProfessionalFilterData, SmartFilterData } from '../types/adjustments';
import type { PreparedRecoveryProject } from '../utils/projectRecovery';
import type {
  DeferredCamiLayerHydrator,
  HydratedDeferredLayerPatch,
  PreparedOpenProject,
} from '../utils/projectFile';
import { SELECTION_SURFACE_ID } from '../constants/initialProject';

// The original ID must survive history snapshots and IndexedDB recovery. A duplicated
// layer inherits metadata via spread, but has its own ID and must keep it on disk.
export function fileLayerId(layer: Layer): string {
  const origin = layer.workspaceOrigin;
  return origin && origin.runtimeId === layer.id ? origin.fileId : layer.id;
}

function translateLayer(layer: Layer, ids: ReadonlyMap<string, string>): Layer {
  const lookup = (id: string) => ids.get(id) ?? id;
  function filter(data: ProfessionalFilterData): ProfessionalFilterData;
  function filter(data: SmartFilterData): SmartFilterData;
  function filter(data: SmartFilterData): SmartFilterData {
    if ('sourceLayerId' in data && data.sourceLayerId) {
      return { ...data, sourceLayerId: lookup(data.sourceLayerId) };
    }
    if (data.type === 'channel-packing') {
      const next = { ...data };
      for (const key of ['r', 'g', 'b', 'a'] as const) {
        const route = data[key];
        if (route.layerId) next[key] = { ...route, layerId: lookup(route.layerId) };
      }
      return next;
    }
    return data;
  }
  const next = { ...layer, id: lookup(layer.id) };
  if (layer.parentId) next.parentId = lookup(layer.parentId);
  const meta = layer.technicalMapMeta;
  if (meta) {
    next.technicalMapMeta = {
      ...meta,
      sourceLayerId: meta.sourceLayerId ? lookup(meta.sourceLayerId) : meta.sourceLayerId,
      filterData: filter(meta.filterData),
    };
  }
  if (layer.smartFilters) {
    next.smartFilters = layer.smartFilters.map(item => ({ ...item, data: filter(item.data) }));
  }
  return next;
}

// Materialize binary assets with runtime IDs first. Convert only at the file boundary.
export function layersForCami(layers: Layer[]): Layer[] {
  const ids = new Map(layers.map(layer => [layer.id, fileLayerId(layer)]));
  return layers.map(layer => {
    const next = translateLayer(layer, ids);
    delete next.workspaceOrigin;
    delete next.surfaceId;
    for (const key of ['mask', 'smartFiltersMask'] as const) {
      const mask = next[key];
      if (mask) {
        const copy = { ...mask };
        delete copy.surfaceId;
        next[key] = copy;
      }
    }
    return next;
  });
}

let opening = 0;

// Each import has a fresh namespace, even when opening the very same file twice.
// Selection uses the editor's fixed slot and is installed only after saving the outgoing tab.
class Opening {
  private readonly prefix = 'ws_' + (++opening).toString(36) + '_';
  private readonly layers = new Map<string, string>();
  private readonly surfaces = new Map<string, string>();

  constructor(layers: Layer[]) {
    layers.forEach((layer, index) => {
      const id = fileLayerId(layer);
      const bg = id === 'layer_bg' || id.startsWith('layer_bg_');
      this.layers.set(layer.id, (bg ? 'layer_bg_' : 'layer_') + this.prefix + index);
    });
  }

  layerId = (id: string) => this.layers.get(id) ?? id;

  private surfaceId(id: string): string {
    if (id === SELECTION_SURFACE_ID) return id;
    let scoped = this.surfaces.get(id);
    if (!scoped) {
      scoped = 'surf_' + this.prefix + this.surfaces.size;
      this.surfaces.set(id, scoped);
    }
    return scoped;
  }

  store(source: SurfaceStore): SurfaceStore {
    const scoped = new SurfaceStore();
    for (const [id, surface] of source.entries()) {
      scoped.set(id === SELECTION_SURFACE_ID ? surface : surface.clone(this.surfaceId(id)));
    }
    return scoped;
  }

  selections(entries: SavedSelectionEntry[]): SavedSelectionEntry[] {
    return entries.map(entry => ({ ...entry, surfaceId: this.surfaceId(entry.surfaceId) }));
  }

  mapLayers(layers: Layer[]): Layer[] {
    return layers.map(layer => {
      const next = translateLayer(layer, this.layers);
      next.workspaceOrigin = { runtimeId: next.id, fileId: fileLayerId(layer) };
      if (layer.transformSource) {
        const source = { ...layer.transformSource };
        if (source.surfaceId) source.surfaceId = this.surfaceId(source.surfaceId);
        for (const key of ['mask', 'smartFiltersMask'] as const) {
          const mask = source[key];
          if (mask?.surfaceId) source[key] = { ...mask, surfaceId: this.surfaceId(mask.surfaceId) };
        }
        next.transformSource = source;
      }
      if (layer.surfaceId) next.surfaceId = this.surfaceId(layer.surfaceId);
      for (const key of ['mask', 'smartFiltersMask'] as const) {
        const mask = layer[key];
        if (mask?.surfaceId) next[key] = { ...mask, surfaceId: this.surfaceId(mask.surfaceId) };
      }
      return next;
    });
  }

  private patch = (patch: HydratedDeferredLayerPatch): HydratedDeferredLayerPatch => {
    const next = {
      ...patch,
      layerId: this.layerId(patch.layerId),
      hydratedStore: this.store(patch.hydratedStore),
    };
    if (patch.surfaceId) next.surfaceId = this.surfaceId(patch.surfaceId);
    for (const key of ['maskPatch', 'smartFiltersMaskPatch'] as const) {
      const mask = patch[key];
      if (mask) next[key] = { ...mask, surfaceId: this.surfaceId(mask.surfaceId) };
    }
    return next;
  };

  hydrator(reader: DeferredCamiLayerHydrator): DeferredCamiLayerHydrator {
    const original = new Map([...this.layers].map(([file, runtime]) => [runtime, file]));
    return {
      hasPending: () => reader.hasPending(),
      getPendingLayerIds: () => reader.getPendingLayerIds().map(this.layerId),
      isLayerPending: id => original.has(id) && reader.isLayerPending(original.get(id)!),
      hydrateLayer: async id => {
        const fileId = original.get(id);
        const patch = fileId && await reader.hydrateLayer(fileId);
        return patch ? this.patch(patch) : null;
      },
      hydrateLayers: async ids => {
        const known = ids.flatMap(id => original.has(id) ? [original.get(id)!] : []);
        return (await reader.hydrateLayers(known)).map(this.patch);
      },
      hydrateAll: async () => (await reader.hydrateAll()).map(this.patch),
      dispose: () => reader.dispose(),
    };
  }
}

export function isolateCamiOpening(project: PreparedOpenProject): PreparedOpenProject {
  const scope = new Opening(project.layers);
  return {
    ...project,
    layers: scope.mapLayers(project.layers),
    stagedStore: scope.store(project.stagedStore),
    savedSelections: scope.selections(project.savedSelections),
    pbr16BitBuffers: new Map([...project.pbr16BitBuffers].map(([id, buf]) => [scope.layerId(id), buf])),
    deferredHydrator: project.deferredHydrator && scope.hydrator(project.deferredHydrator),
  };
}

export function isolateRecoveryOpening(project: PreparedRecoveryProject): PreparedRecoveryProject {
  const scope = new Opening(project.layers);
  return {
    ...project,
    activeLayerId: scope.layerId(project.activeLayerId),
    pbr16BitBuffers: new Map([...project.pbr16BitBuffers].map(([id, buf]) => [scope.layerId(id), buf])),
    layers: scope.mapLayers(project.layers),
    stagedStore: scope.store(project.stagedStore),
    savedSelections: scope.selections(project.savedSelections),
  };
}

export function assetsForCami(layers: Layer[], assets: import('../utils/projectFile').ProjectBinaryAssets) {
  const ids = new Map(layers.map(layer => [layer.id, fileLayerId(layer)]));
  function remap<T>(entries?: Map<string, T>) {
    return entries && new Map([...entries].map(([key, value]) => [ids.get(key) ?? key, value] as const));
  }
  return {
    ...assets,
    layerRaster: remap(assets.layerRaster),
    layerMask: remap(assets.layerMask),
    layerSmartFiltersMask: remap(assets.layerSmartFiltersMask),
    smartObjectOrigRaster: remap(assets.smartObjectOrigRaster),
    pbr16Bit: remap(assets.pbr16Bit),
  };
}
