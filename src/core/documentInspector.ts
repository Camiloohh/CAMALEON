import type { DocumentSettings, Layer, LayerMask, SelectionState } from '../types/editor';
import type { LayerEditTarget } from '../state/editorMachines';
import { getClippingBaseLayer } from '../utils/clippingMasks';
import { pixelRestriction } from '../filters/target';
import { canPerformOperationWithCapabilities, type RendererCapabilities } from '../engine/rendererCapabilities';

function mask(m?: LayerMask) {
  if (!m) return null;
  const { id, enabled, linked, density, feather, x, y, width, height, rotation } = m;
  return { id, enabled, linked, density, feather, x, y, width, height, rotation };
}

function settings(data?: object) {
  if (!data) return null;
  // Never forward plugin payloads, LUT files, embedded images or custom profiles.
  return Object.fromEntries(Object.entries(data).filter(([k, v]) =>
    typeof v === 'number' || typeof v === 'boolean' ||
    (k === 'color' && typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) ||
    (typeof v === 'string' && ['type', 'mode', 'shape', 'channel', 'interpolation'].includes(k))));
}

// Read only controls. Omit imported images, lookup tables and external layer references.
function effectDetails(data?:object) {
  if (!data) return {};
  const extra:Record<string,unknown>={};
  for (const [key,value] of Object.entries(data)) {
    if (typeof value==='string' && (/Color$/.test(key) ? /^#[0-9a-f]{6}$/i.test(value) :
        ['lastTool','edgeMode','quality','apertureShape','depthSource','blendMode','sampling','sourceMode','convention',
          'sourceChannel','outputMode','sourceKind','resampleMode','previewChannel','activeChannel','activeRange',
          'activeTone','gradientType'].includes(key) && /^[a-zA-Z0-9-]{1,48}$/.test(value))) extra[key]=value;
    if (['rgb','red','green','blue','pins'].includes(key) && Array.isArray(value))
      extra[key]=value.slice(0,32).map(p=>settings(p));
    if (['shadows','midtones','highlights'].includes(key) && value && typeof value==='object') extra[key]=settings(value);
    if (key==='ranges' && value && typeof value==='object')
      extra[key]=Object.fromEntries(Object.entries(value).filter(([k])=>['master','reds','yellows','greens','cyans','blues','magentas'].includes(k))
        .map(([k,v])=>[k,settings(v && typeof v==='object' ? v : undefined)]));
  }
  return extra;
}

export function inspectLayers(layers: Layer[], detailed=true) {
  const topDown = layers.slice().reverse();
  const byId = new Map(layers.map(l => [l.id, l]));
  const children = new Map<string | null, string[]>();
  const dependents = new Map<string, string[]>();
  for (const l of topDown) {
    const parent = l.parentId && byId.has(l.parentId) ? l.parentId : null;
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent)!.push(l.id);
    const source = l.smartObjectData?.textSourceId;
    if (source) {
      if (!dependents.has(source)) dependents.set(source, []);
      dependents.get(source)!.push(l.id);
    }
  }
  const rows = topDown.map(l => {
    let effectiveLocked = l.locked, effectiveVisible = l.visible;
    const seen = new Set([l.id]);
    let parent = l.parentId;
    while (parent && !seen.has(parent)) {
      seen.add(parent);
      const group = byId.get(parent);
      if (!group) break;
      effectiveLocked ||= group.locked;
      effectiveVisible &&= group.visible;
      parent = group.parentId;
    }
    const { id, name, type, visible, locked, opacity, blendMode, x, y, width, height, rotation } = l;
    const smart = l.smartObjectData;
    return {
      id, name, type, visible, locked, effectiveVisible, effectiveLocked, opacity, blendMode, x, y, width, height, rotation,
      profileStatus:l.colorProfileInfo?.status,missingProfile:!!l.colorProfileInfo?.isMissingProfile,
      folderColor:l.folderColor, parentId: l.parentId ?? null, childIds: children.get(id) ?? [], collapsed: !!l.collapsed,
      clippingBaseId: l.clippingMask ? getClippingBaseLayer(layers, id)?.id ?? null : null,
      mask: mask(l.mask), filterMask: mask(l.smartFiltersMask),
      sourceId: smart?.sourceId ?? null, textSourceId: smart?.textSourceId ?? null, printEffect:smart?.originalObjects?.[0]?.printEffect,
      originalType: smart?.originalType, mapSourceId: l.technicalMapMeta?.sourceLayerId ?? null,
      objects: (l.objects ?? []).map(o => ({
        id: o.id, type: o.type, shape: o.shapeType, x: o.x, y: o.y, width: o.width, height: o.height,
        rotation: o.rotation, fill:o.fill, stroke:o.stroke, strokeWidth:o.strokeWidth, opacity:o.opacity,
        weight:o.fontWeight, align:o.textAlign, nodeCount: o.points?.length, closed: o.closed, onPath: !!o.textPathData, pathOffset: o.textPathOffset,
        ...(o.type === 'text' && { text: o.text, font: o.fontFamily, size: o.fontSize,
          dependentLayerIds: dependents.get(o.id) ?? [] }),
      })),
      adjustment: l.adjustmentData && (l.adjustmentData.type === 'gradient-map' || (detailed && l.adjustmentData.type==='gradient-fill')) ?
        { ...settings(l.adjustmentData), ...effectDetails(l.adjustmentData),
        stops:l.adjustmentData.stops.map(({id,color,position,opacity}) => ({id,color,position,opacity})) } : detailed && l.adjustmentData ?
          {...settings(l.adjustmentData),...effectDetails(l.adjustmentData)} : settings(l.adjustmentData),
      styleOpacity: Object.fromEntries(Object.entries(l.layerStyles ?? {}).filter(([,v]) => typeof v?.opacity === 'number').map(([k,v]) => [k,v.opacity])),
      gradient: l.gradientData ? { ...settings(l.gradientData),
        opacityStops: l.gradientData.opacityStops.map(({position,opacity}) => ({position,opacity})),
        colorStops: l.gradientData.colorStops.map(({ position, color, midpoint }) => ({ position, color, midpoint })) } : null,
      stylesEnabled: l.layerStyles?.enabled ?? false,
      styles: Object.entries(l.layerStyles ?? {}).filter(([, v]) => v?.enabled).map(([key]) => key),
      filtersEnabled: l.smartFiltersEnabled !== false,
      filters: (l.smartFilters ?? []).map(f => ({
        id: f.id, type: f.type, name: f.name, enabled: f.enabled, opacity: f.opacity,
        blendMode: f.blendMode, settings: detailed ? {...settings(f.data),...effectDetails(f.data)} : settings(f.data),
      })),
    };
  });
  return structuredClone({ rootIds: children.get(null) ?? [], layers: rows });
}

export function inspectDocument(doc: DocumentSettings, selection: SelectionState) {
  const { id, name, width, height, dpi, unit, mode, bitDepth, colorSpace, workingProfile, workingProfileName } = doc;
  const b = selection.bounds;
  return {
    document: { id, name, width, height, dpi, unit, mode, bitDepth: bitDepth ?? 8, colorSpace, workingProfile, workingProfileName },
    pixelSelection: { active: selection.hasSelection, version: selection.surfaceVersion,
      bounds: selection.hasSelection && b ? { x: b.x, y: b.y, width: b.width, height: b.height } : null },
  };
}

export function restrictions(renderer: RendererCapabilities, active: Layer | undefined, locked: boolean,
  flags: { undo: boolean; redo: boolean; transform: boolean; merge: boolean; copy: boolean; cut: boolean; pixels: boolean },
  modal: string, pending: string[]) {
  const busy = modal !== 'none' ? 'Resolver diálogo ' + modal : pending.length ? 'Esperar o resolver ' + pending.join(', ') : null;
  const reasons = {
    'history.undo': !flags.undo && 'Sin paso anterior', 'history.redo': !flags.redo && 'Sin paso posterior',
    deselect: !flags.pixels && 'Sin selección de píxeles',
    invertSelection: !flags.pixels && 'Sin selección de píxeles',
    modifySelection: !flags.pixels && 'Sin selección de píxeles',
    transform: locked ? 'Desbloquea la capa o su grupo' : !flags.transform && 'Selecciona una capa visible y transformable',
    merge: !flags.merge && 'Revisa la selección y los bloqueos de las capas',
    copy: !flags.copy && 'Selecciona contenido copiable', cut: !flags.cut && 'Selecciona contenido que se pueda cortar',
    pixelFilter: pixelRestriction(active?.type, locked),
    addMask: canPerformOperationWithCapabilities('add-mask', renderer).reason,
    addAdjustment: canPerformOperationWithCapabilities('add-adjustment', renderer).reason,
  };
  return Object.fromEntries(Object.entries(reasons).map(([key, value]) => [key, busy || value || null]));
}

export function thumbnailSource(layers: Layer[], activeId: string, target: LayerEditTarget, layerId: unknown) {
  const id = layerId === undefined ? activeId : layerId;
  const layer = layers.find(l => l.id === id);
  if (!layer) throw Error('Capa fuera del documento activo');
  const kind = layerId === undefined ? target : 'layer';
  const source = kind === 'mask' ? layer.mask : kind === 'filter-mask' ? layer.smartFiltersMask : layer;
  return { layer, kind, surfaceId: source?.surfaceId };
}
