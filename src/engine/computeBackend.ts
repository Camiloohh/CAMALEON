/**
 * Progressive Graphics & Compute Backend Abstraction (WebGPU -> WebGL2 -> Canvas 2D).
 */

import { ComputeBackendPreference } from './opfsSwapConfig';

export type ComputeBackendKind = 'webgpu' | 'webgl2' | 'canvas2d';

export interface ComputeBackendProbe {
  hasWebGpu: boolean;
  hasWebGl2: boolean;
  hasCanvas2D: boolean;
  preferredOrder: ComputeBackendKind[];
  selectedBackend: ComputeBackendKind;
  webGpuAdapterName?: string;
}

/**
 * Resolves the fallback chain order from a user preference.
 */
export function resolveComputeBackendOrder(
  preference: ComputeBackendPreference = 'auto'
): ComputeBackendKind[] {
  switch (preference) {
    case 'webgpu':
      return ['webgpu', 'webgl2', 'canvas2d'];
    case 'webgl2':
      return ['webgl2', 'canvas2d'];
    case 'canvas2d':
      return ['canvas2d'];
    case 'auto':
    default:
      return ['webgpu', 'webgl2', 'canvas2d'];
  }
}

export function selectAvailableComputeBackend(
  availability: { hasWebGpu: boolean; hasWebGl2: boolean; hasCanvas2D: boolean },
  preference: ComputeBackendPreference = 'auto'
): ComputeBackendKind {
  const order = resolveComputeBackendOrder(preference);
  for (const candidate of order) {
    if (candidate === 'webgpu' && availability.hasWebGpu) return 'webgpu';
    if (candidate === 'webgl2' && availability.hasWebGl2) return 'webgl2';
    if (candidate === 'canvas2d' && availability.hasCanvas2D) return 'canvas2d';
  }
  return 'canvas2d';
}

export function probeComputeBackendsSync(
  preference: ComputeBackendPreference = 'auto'
): ComputeBackendProbe {
  const hasWebGpu =
    typeof navigator !== 'undefined' &&
    'gpu' in navigator &&
    typeof (navigator as unknown as { gpu?: { requestAdapter?: unknown } }).gpu?.requestAdapter ===
      'function';

  let hasWebGl2 = false;
  let hasCanvas2D = false;
  if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    try {
      const c = document.createElement('canvas');
      hasCanvas2D = Boolean(c.getContext('2d'));
      hasWebGl2 = Boolean(c.getContext('webgl2'));
    } catch {
      hasWebGl2 = false;
    }
  }

  const preferredOrder = resolveComputeBackendOrder(preference);
  const selectedBackend = selectAvailableComputeBackend(
    { hasWebGpu, hasWebGl2, hasCanvas2D },
    preference
  );

  return {
    hasWebGpu,
    hasWebGl2,
    hasCanvas2D,
    preferredOrder,
    selectedBackend,
  };
}
