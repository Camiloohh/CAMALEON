/**
 * Persistent configuration for OPFS tile/history swap and GPU linear precision.
 * Stored in localStorage without importing React or DOM-only APIs.
 */

export const PERFORMANCE_CONFIG_STORAGE_KEY = 'camaleon_performance_config_v1';

export type GpuPrecisionPreference = 'auto-16f' | 'force-8u';
export type ComputeBackendPreference = 'auto' | 'webgpu' | 'webgl2' | 'canvas2d';

export interface PerformanceConfig {
  /** Enable offloading cold tiles and deep history snapshots to OPFS. */
  opfsSwapEnabled: boolean;
  /** Maximum hot-tile RAM budget (in MB) before evicting cold entries to OPFS. */
  maxRamTilesMB: number;
  /** Maximum disk budget (in MB) reserved in OPFS for swapped tiles and snapshots. */
  maxOpfsSwapMB: number;
  /** Offload deep undo/redo history snapshots to OPFS automatically. */
  swapHistorySnapshots: boolean;
  /** GPU framebuffer precision preference ('auto-16f' uses RGBA16F when hardware supports it). */
  gpuPrecision: GpuPrecisionPreference;
  /** Preferred compute backend ordering. */
  computeBackend: ComputeBackendPreference;
}

export const DEFAULT_PERFORMANCE_CONFIG: PerformanceConfig = {
  opfsSwapEnabled: true,
  maxRamTilesMB: 512,
  maxOpfsSwapMB: 2048,
  swapHistorySnapshots: true,
  gpuPrecision: 'auto-16f',
  computeBackend: 'auto',
};

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function normalizePerformanceConfig(
  raw: Partial<PerformanceConfig> | null | undefined
): PerformanceConfig {
  const safe = raw && typeof raw === 'object' ? raw : {};
  const maxRam = Number(safe.maxRamTilesMB);
  const maxOpfs = Number(safe.maxOpfsSwapMB);
  const gpuPrecision: GpuPrecisionPreference =
    safe.gpuPrecision === 'force-8u' || safe.gpuPrecision === 'auto-16f'
      ? safe.gpuPrecision
      : DEFAULT_PERFORMANCE_CONFIG.gpuPrecision;
  const computeBackend: ComputeBackendPreference =
    safe.computeBackend === 'webgpu' ||
    safe.computeBackend === 'webgl2' ||
    safe.computeBackend === 'canvas2d' ||
    safe.computeBackend === 'auto'
      ? safe.computeBackend
      : DEFAULT_PERFORMANCE_CONFIG.computeBackend;

  return {
    opfsSwapEnabled:
      typeof safe.opfsSwapEnabled === 'boolean'
        ? safe.opfsSwapEnabled
        : DEFAULT_PERFORMANCE_CONFIG.opfsSwapEnabled,
    maxRamTilesMB: Number.isFinite(maxRam)
      ? Math.max(64, Math.min(4096, Math.round(maxRam)))
      : DEFAULT_PERFORMANCE_CONFIG.maxRamTilesMB,
    maxOpfsSwapMB: Number.isFinite(maxOpfs)
      ? Math.max(128, Math.min(8192, Math.round(maxOpfs)))
      : DEFAULT_PERFORMANCE_CONFIG.maxOpfsSwapMB,
    swapHistorySnapshots:
      typeof safe.swapHistorySnapshots === 'boolean'
        ? safe.swapHistorySnapshots
        : DEFAULT_PERFORMANCE_CONFIG.swapHistorySnapshots,
    gpuPrecision,
    computeBackend,
  };
}

function getDefaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function loadPerformanceConfig(storage: StorageLike | null = getDefaultStorage()): PerformanceConfig {
  if (!storage) return { ...DEFAULT_PERFORMANCE_CONFIG };
  try {
    const raw = storage.getItem(PERFORMANCE_CONFIG_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_PERFORMANCE_CONFIG };
    const parsed = JSON.parse(raw) as Partial<PerformanceConfig>;
    return normalizePerformanceConfig(parsed);
  } catch {
    return { ...DEFAULT_PERFORMANCE_CONFIG };
  }
}

export function savePerformanceConfig(
  config: Partial<PerformanceConfig>,
  storage: StorageLike | null = getDefaultStorage()
): PerformanceConfig {
  const normalized = normalizePerformanceConfig(config);
  if (storage) {
    try {
      storage.setItem(PERFORMANCE_CONFIG_STORAGE_KEY, JSON.stringify(normalized));
    } catch {
      // Ignore quota errors on localStorage
    }
  }
  return normalized;
}
