import type { Layer } from '../types/editor';

export type ExportFormatId = 'png' | 'jpeg' | 'webp' | 'avif' | 'svg' | 'pdf' | 'psd' | 'tiff' | 'exr';
export type BatchSelectionSource = 'selected-layers' | 'folder';
export type BatchNamingMode = 'layer-name' | 'custom-versioned';
export type BatchVersionStyle = 'numeric-2' | 'numeric-3' | 'v-1' | 'v-01';
export type BatchDeliveryMode = 'individual-files' | 'zip';

export interface FlattenedLayerNode {
  layer: Layer;
  depth: number;
  parentFolderId: string | null;
  folderPath: string[];
  exportable: boolean;
}

export interface FolderHierarchyOption {
  id: string;
  name: string;
  depth: number;
  folderColor?: string;
  directExportableCount: number;
  recursiveExportableCount: number;
}

export interface BatchExportEntry {
  layer: Layer;
  baseName: string;
  filename: string;
}

export interface ResolveBatchLayersOptions {
  source: BatchSelectionSource;
  selectedLayerIds: ReadonlyArray<string> | ReadonlySet<string>;
  folderId: string | null;
  includeSubfolders: boolean;
  onlyVisibleInFolder: boolean;
}

export interface BuildBatchEntriesOptions {
  format: ExportFormatId;
  exportScale: number;
  namingMode: BatchNamingMode;
  customBaseName: string;
  versionStyle: BatchVersionStyle;
  versionStartNumber: number;
  fallbackBaseName?: string;
}

export function isExportableLeafLayer(layer: Layer): boolean {
  if (layer.type === 'group' || layer.type === 'empty') {
    return false;
  }
  if (layer.type === 'adjustment') {
    const adjType = layer.adjustmentData?.type;
    return adjType === 'color-fill' || adjType === 'gradient-fill';
  }
  return true;
}

export function collectSingleLayerForIsolatedExport(layer: Layer): Layer[] {
  return [{ ...layer, parentId: null, clippingMask: false, visible: true }];
}

export function flattenLayersTopToBottom(layers: ReadonlyArray<Layer>): FlattenedLayerNode[] {
  const byParent = new Map<string | null, Layer[]>();
  const validGroupIds = new Set(layers.filter(l => l.type === 'group').map(l => l.id));

  for (const layer of layers) {
    const pid = layer.parentId && validGroupIds.has(layer.parentId) ? layer.parentId : null;
    let list = byParent.get(pid);
    if (!list) {
      list = [];
      byParent.set(pid, list);
    }
    list.push(layer);
  }

  const out: FlattenedLayerNode[] = [];
  const visited = new Set<string>();

  const walk = (parentId: string | null, depth: number, folderPath: string[]) => {
    const siblings = byParent.get(parentId);
    if (!siblings || siblings.length === 0) return;

    // Layer stack is stored bottom-to-top; traverse top-to-bottom to match the Layers panel.
    for (let i = siblings.length - 1; i >= 0; i--) {
      const layer = siblings[i];
      if (visited.has(layer.id)) continue;
      visited.add(layer.id);

      out.push({
        layer,
        depth,
        parentFolderId: parentId,
        folderPath,
        exportable: isExportableLeafLayer(layer),
      });

      if (layer.type === 'group') {
        walk(layer.id, depth + 1, [...folderPath, layer.name]);
      }
    }
  };

  walk(null, 0, []);
  return out;
}

export function getFolderHierarchyOptions(
  layers: ReadonlyArray<Layer>
): FolderHierarchyOption[] {
  const flattened = flattenLayersTopToBottom(layers);
  const byParent = new Map<string | null, Layer[]>();
  for (const l of layers) {
    const pid = l.parentId ?? null;
    let list = byParent.get(pid);
    if (!list) {
      list = [];
      byParent.set(pid, list);
    }
    list.push(l);
  }

  const countDirect = (folderId: string): number => {
    const kids = byParent.get(folderId) || [];
    return kids.filter(isExportableLeafLayer).length;
  };

  const countRecursive = (folderId: string, seen = new Set<string>()): number => {
    if (seen.has(folderId)) return 0;
    seen.add(folderId);
    let total = 0;
    const kids = byParent.get(folderId) || [];
    for (const k of kids) {
      if (isExportableLeafLayer(k)) total += 1;
      else if (k.type === 'group') total += countRecursive(k.id, seen);
    }
    return total;
  };

  return flattened
    .filter(node => node.layer.type === 'group')
    .map(node => ({
      id: node.layer.id,
      name: node.layer.name,
      depth: node.depth,
      folderColor: node.layer.folderColor,
      directExportableCount: countDirect(node.layer.id),
      recursiveExportableCount: countRecursive(node.layer.id),
    }));
}

export function resolveLayersForBatchExport(
  layers: ReadonlyArray<Layer>,
  options: ResolveBatchLayersOptions
): Layer[] {
  const flattened = flattenLayersTopToBottom(layers);

  if (options.source === 'selected-layers') {
    const selectedSet =
      options.selectedLayerIds instanceof Set
        ? options.selectedLayerIds
        : new Set(options.selectedLayerIds);
    return flattened
      .filter(node => node.exportable && selectedSet.has(node.layer.id))
      .map(node => node.layer);
  }

  if (!options.folderId) return [];

  const folderById = new Map<string, Layer>();
  for (const l of layers) {
    if (l.type === 'group') folderById.set(l.id, l);
  }
  const targetFolder = folderById.get(options.folderId);
  if (!targetFolder) return [];

  const hasVisibleBranchToFolder = (layer: Layer): boolean => {
    if (!layer.visible) return false;
    let curParentId = layer.parentId ?? null;
    const guard = new Set<string>();
    while (curParentId && curParentId !== targetFolder.id) {
      if (guard.has(curParentId)) break;
      guard.add(curParentId);
      const parentFolder = folderById.get(curParentId);
      if (!parentFolder) break;
      if (!parentFolder.visible) return false;
      curParentId = parentFolder.parentId ?? null;
    }
    return true;
  };

  const isDescendantOfTargetFolder = (layer: Layer): boolean => {
    if (!options.includeSubfolders) {
      return layer.parentId === targetFolder.id;
    }
    let curParentId = layer.parentId ?? null;
    const guard = new Set<string>();
    while (curParentId) {
      if (curParentId === targetFolder.id) return true;
      if (guard.has(curParentId)) return false;
      guard.add(curParentId);
      const parentFolder = folderById.get(curParentId);
      curParentId = parentFolder ? parentFolder.parentId ?? null : null;
    }
    return false;
  };

  return flattened
    .filter(node => {
      if (!node.exportable) return false;
      if (!isDescendantOfTargetFolder(node.layer)) return false;
      if (options.onlyVisibleInFolder && !hasVisibleBranchToFolder(node.layer)) return false;
      return true;
    })
    .map(node => node.layer);
}

export function sanitizeExportFilenamePart(raw: string, fallback = 'capa'): string {
  const withoutControls = Array.from(String(raw || ''))
    .map(ch => (ch.charCodeAt(0) < 32 ? '_' : ch))
    .join('');
  const cleaned = withoutControls
    .trim()
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/[. ]+$/g, '');
  return cleaned || fallback;
}

export function formatVersionSuffix(
  indexZeroBased: number,
  startNumber: number,
  style: BatchVersionStyle,
  totalCount: number
): string {
  const safeStart = Number.isFinite(startNumber) ? Math.max(0, Math.floor(startNumber)) : 1;
  const num = safeStart + Math.max(0, Math.floor(indexZeroBased));
  const maxNum = safeStart + Math.max(1, Math.floor(totalCount)) - 1;
  const minDigitsForRange = String(maxNum).length;

  switch (style) {
    case 'numeric-3': {
      const pad = Math.max(3, minDigitsForRange);
      return `_${String(num).padStart(pad, '0')}`;
    }
    case 'v-1':
      return `_v${num}`;
    case 'v-01': {
      const pad = Math.max(2, minDigitsForRange);
      return `_v${String(num).padStart(pad, '0')}`;
    }
    case 'numeric-2':
    default: {
      const pad = Math.max(2, minDigitsForRange);
      return `_${String(num).padStart(pad, '0')}`;
    }
  }
}

export function buildBatchExportEntries(
  targetLayers: ReadonlyArray<Layer>,
  options: BuildBatchEntriesOptions
): BatchExportEntry[] {
  const ext = options.format === 'jpeg' ? 'jpg' : options.format;
  const hasRasterScale =
    options.format === 'png' || options.format === 'jpeg' || options.format === 'webp';
  const scaleSuffix = hasRasterScale && options.exportScale !== 1 ? `@${options.exportScale}x` : '';

  const fallbackCustom = sanitizeExportFilenamePart(options.fallbackBaseName || 'imagen', 'imagen');
  const customBase = sanitizeExportFilenamePart(options.customBaseName, fallbackCustom);
  const usedLowerNames = new Set<string>();

  const claimUniqueBase = (candidate: string): string => {
    let unique = candidate;
    let suffixIdx = 2;
    while (usedLowerNames.has(unique.toLowerCase())) {
      unique = `${candidate}_${suffixIdx}`;
      suffixIdx += 1;
    }
    usedLowerNames.add(unique.toLowerCase());
    return unique;
  };

  return targetLayers.map((layer, index) => {
    const rawBase =
      options.namingMode === 'custom-versioned'
        ? `${customBase}${formatVersionSuffix(
            index,
            options.versionStartNumber,
            options.versionStyle,
            targetLayers.length
          )}`
        : sanitizeExportFilenamePart(layer.name, `capa_${index + 1}`);

    const baseName = claimUniqueBase(rawBase);
    return {
      layer,
      baseName,
      filename: `${baseName}${scaleSuffix}.${ext}`,
    };
  });
}
