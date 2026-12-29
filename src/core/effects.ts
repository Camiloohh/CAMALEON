import { panelCommands } from './panelRoutes';
import { stackCommands, filterCommands } from './smartFilterCommands';
import type { Layer } from '../types/editor';
import type { RendererCapabilities } from '../engine/rendererCapabilities';
import { ALL_BLEND_MODES } from '../utils/blendModes';
import { normalizeLayerStyles, SURFACE_EFFECTS } from '../utils/layerStyles';
import type { CommandParamSchema } from './commandRegistry';

export const maskCommands = ['mask.invert', 'mask.reset', 'mask.delete', 'mask.view'] as const;
export const transferCommands = ['mask.copy', 'mask.paste', 'mask.copyTo', 'mask.requestApply'] as const;
export const effectCommands = [...panelCommands,...stackCommands,...filterCommands,...maskCommands,...transferCommands,'effects.preview','effects.resolve','effects.action','advanced.open'] as const;
export const styles = [...SURFACE_EFFECTS,'dropShadow','outerGlow','innerGlow','stroke'] as const;
export const previewFields: Record<string, CommandParamSchema> = {
  action: { type:'string', required:true, enum:['style','filter','blend','stop','reverse','mask','filterMask'], description:'Elegir una operación y solo sus campos.' },
  enabled: { type:'boolean', description:'Estado deseado de estilo, filtro, máscara o inversión del mapa.' },
  style: { type:'string', enum:styles, description:'Estilo individual para style.' },
  filterId: { type:'string', description:'ID del filtro inteligente de esta capa para filter.' },
  percent: { type:'number', minimum:0, maximum:100, description:'Opacidad de filter o style en lugar de enabled.' },
  mode: { type:'string', enum:ALL_BLEND_MODES, description:'Modo de fusión de capa para blend.' },
  stopId: { type:'string', description:'ID de la parada del mapa de degradado para stop.' },
  color: { type:'string', description:'Color #RRGGBB para stop.' },
};
type Params = Record<string, unknown>;
export function only(p: Params, ...fields: string[]) {
  return Object.keys(p).every(k => ['context','requestId','action',...fields].includes(k));
}

export function preparePreview(l: Layer, p: Params, caps: RendererCapabilities): Layer | string {
  const { action, enabled, percent } = p;
  const state = typeof enabled === 'boolean';
  const opacity = typeof percent === 'number' && percent >= 0 && percent <= 100 ? percent : undefined;
  const field = state ? 'enabled' : 'percent';
  const invalid = 'INVALID_PARAMETERS';
  switch (action) {
    case 'blend': {
      const blendMode = ALL_BLEND_MODES.find(m => m === p.mode);
      if (!blendMode || !only(p,'mode')) return invalid;
      if (blendMode !== 'normal' && !caps.supportsAdvancedBlendModes) return 'UNSUPPORTED_RENDERER';
      return { ...l, blendMode };
    }
    case 'mask': case 'filterMask': {
      if (!caps.supportsLayerMasks) return 'UNSUPPORTED_RENDERER';
      const key = action === 'mask' ? 'mask' : 'smartFiltersMask';
      const mask = l[key];
      if (!mask) return 'NO_MASK';
      if (!state || !only(p,'enabled')) return invalid;
      return { ...l, [key]: { ...mask, enabled } };
    }
    case 'style': {
      if (l.type === 'group') return 'INVALID_TARGET';
      const key = styles.find(k => k === p.style);
      if (!key || !only(p,'style',field) || (!state && opacity === undefined)) return invalid;
      const s = normalizeLayerStyles(l.layerStyles);
      if (!s[key].enabled && enabled !== true) return 'STYLE_DISABLED';
      if (state) {
        s[key].enabled = enabled;
        if (enabled) s.enabled = true;
      } else s[key].opacity = opacity!;
      return { ...l, layerStyles:s };
    }
    case 'filter': {
      if (!only(p,'filterId',field) || (!state && opacity === undefined)) return invalid;
      if (l.type !== 'smart_object' || !l.smartFilters?.some(f => f.id === p.filterId)) return 'NO_FILTER';
      return { ...l, smartFilters:l.smartFilters.map(f => f.id !== p.filterId ? f :
        { ...f, ...(state ? { enabled } : { opacity:opacity! / 100 }) }) };
    }
    case 'stop': case 'reverse': {
      if (!caps.supportsAdjustmentLayers) return 'UNSUPPORTED_RENDERER';
      const data = l.adjustmentData;
      if (data?.type !== 'gradient-map') return 'INVALID_TARGET';
      if (action === 'reverse') return state && only(p,'enabled') ?
        { ...l, adjustmentData:{ ...data, reverse:enabled } } : invalid;
      const color = p.color;
      if (!only(p,'color','stopId') || typeof color !== 'string' || !/^#[0-9a-f]{6}$/i.test(color)) return invalid;
      if (!data.stops.some(s => s.id === p.stopId)) return 'NO_STOP';
      return { ...l, adjustmentData:{ ...data, stops:data.stops.map(s => s.id === p.stopId ? { ...s,color } : s) } };
    }
    default: return invalid;
  }
}
