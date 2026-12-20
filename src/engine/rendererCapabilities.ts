export type RendererBackend = 'webgpu' | 'webgl2' | 'canvas2d-fallback';

export type EditorOperationKind =
  | 'paint'
  | 'vector'
  | 'transform'
  | 'layer-basic'
  | 'save'
  | 'export'
  | 'add-mask'
  | 'add-adjustment'
  | 'advanced-blend';

export interface RendererCapabilities {
  backend: RendererBackend;
  isFallback: boolean;
  supportsLayerMasks: boolean;
  supportsAdjustmentLayers: boolean;
  supportsAdvancedBlendModes: boolean;
  supportsGpuMaskFeather: boolean;
  supportsComputeShaders?: boolean;
  limitationSummary: string;
  supportedSummary: string;
}

export function getRendererCapabilities(backend: RendererBackend): RendererCapabilities {
  if (backend === 'webgpu') {
    return {
      backend: 'webgpu',
      isFallback: false,
      supportsLayerMasks: true,
      supportsAdjustmentLayers: true,
      supportsAdvancedBlendModes: true,
      supportsGpuMaskFeather: true,
      supportsComputeShaders: true,
      limitationSummary: '',
      supportedSummary: 'Cómputo WebGPU y composición GPU completa activos.',
    };
  }
  if (backend === 'webgl2') {
    return {
      backend: 'webgl2',
      isFallback: false,
      supportsLayerMasks: true,
      supportsAdjustmentLayers: true,
      supportsAdvancedBlendModes: true,
      supportsGpuMaskFeather: true,
      supportsComputeShaders: false,
      limitationSummary: '',
      supportedSummary: 'Composición GPU WebGL 2 completa activa.',
    };
  }

  return {
    backend: 'canvas2d-fallback',
    isFallback: true,
    supportsLayerMasks: false,
    supportsAdjustmentLayers: false,
    supportsAdvancedBlendModes: false,
    supportsGpuMaskFeather: false,
    limitationSummary:
      'WebGL 2 no está disponible: las máscaras de capa, capas de ajuste y modos de fusión avanzados no se previsualizan en el lienzo.',
    supportedSummary:
      'Siguen disponibles pintura raster, borrador, vectores, texto, transformación, guardado .cami y exportación completa.',
  };
}

export function canPerformOperationWithCapabilities(
  operation: EditorOperationKind,
  capabilities: RendererCapabilities
): { allowed: boolean; reason?: string } {
  switch (operation) {
    case 'add-mask':
      return capabilities.supportsLayerMasks
        ? { allowed: true }
        : {
            allowed: false,
            reason: 'Crear máscaras de capa requiere aceleración WebGL 2.',
          };
    case 'add-adjustment':
      return capabilities.supportsAdjustmentLayers
        ? { allowed: true }
        : {
            allowed: false,
            reason: 'Crear capas de ajuste requiere aceleración WebGL 2.',
          };
    case 'advanced-blend':
      return capabilities.supportsAdvancedBlendModes
        ? { allowed: true }
        : {
            allowed: false,
            reason: 'Los modos de fusión avanzados requieren WebGL 2 para vista previa en vivo.',
          };
    case 'paint':
    case 'vector':
    case 'transform':
    case 'layer-basic':
    case 'save':
    case 'export':
    default:
      return { allowed: true };
  }
}
