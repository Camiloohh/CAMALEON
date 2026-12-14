export interface ProjectImportLimits {
  maxArchiveBytes: number;
  maxEntryCount: number;
  maxUncompressedBytes: number;
  maxEntryBytes: number;
  maxManifestBytes: number;
  maxCompressionRatio: number;
  maxImageDimension: number;
  maxPixelsPerSurface: number;
  maxLayerCount: number;
  maxGroupDepth: number;
  maxVectorObjectsPerLayer: number;
  maxSavedSelections: number;
  maxCustomFonts: number;
}

export const PROJECT_IMPORT_LIMITS: ProjectImportLimits = {
  maxArchiveBytes: 150 * 1024 * 1024, // 150 MB
  maxEntryCount: 500,
  maxUncompressedBytes: 300 * 1024 * 1024, // 300 MB total
  maxEntryBytes: 100 * 1024 * 1024, // 100 MB per entry
  maxManifestBytes: 16 * 1024 * 1024, // 16 MB JSON
  maxCompressionRatio: 200,
  maxImageDimension: 16384,
  maxPixelsPerSurface: 80_000_000,
  maxLayerCount: 500,
  maxGroupDepth: 32,
  maxVectorObjectsPerLayer: 10000,
  maxSavedSelections: 100,
  maxCustomFonts: 64,
};
