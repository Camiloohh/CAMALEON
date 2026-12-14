export {};

interface EyeDropperOpenResult {
  sRGBHex: string;
}

interface EyeDropperConstructor {
  new (): {
    open(options?: { signal?: AbortSignal }): Promise<EyeDropperOpenResult>;
  };
}

interface EngineMetricsSnapshot {
  compositor: unknown;
  surfaceStore: unknown;
}

declare global {
  interface Window {
    EyeDropper?: EyeDropperConstructor;
    __CAMALEON_ENGINE_METRICS__?: () => EngineMetricsSnapshot;
    __CAMALEON_OPEN_LASSO_ACTIVE__?: boolean;
    __CAMALEON_PEN_DRAFT_ACTIVE__?: boolean;
  }

  interface Navigator {
    gpu?: {
      requestAdapter(): Promise<unknown | null>;
    };
  }
}
