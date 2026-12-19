// Stable entry point for .cami consumers. Internal modules import one another directly.
export { PROJECT_IMPORT_LIMITS, type ProjectImportLimits } from './projectLimits';
export { isLayerEffectivelyVisible } from './layerVisibility';
export {
  CAMALEON_FORMAT_VERSION,
  CAMALEON_PROJECT_EXTENSION,
  CAMALEON_PREVIEW_ICON_PATH,
  type Pbr16BitBufferPayload,
  type ProjectBinaryAssets,
  type LoadedBinaryAssets,
  encodePbrU16Binary,
  decodePbrU16Binary,
  type RgbaBytesDecoder,
  type ImportProjectOptions,
  type SerializedSavedSelectionPayload,
  type LoadedProject,
  type RgbaDecoder,
  type HydratedDeferredLayerPatch,
  type DeferredCamiLayerHydrator,
  type PreparedOpenProject,
} from './project/format';
export {
  parseCamiSemver,
  migrateProjectManifest,
  type ParsedCamiVersion,
  type CamiMigrationResult,
} from './project/migrations';
export {
  validateProjectManifest,
} from './project/manifest';
export {
  buildCamaleonPreviewIconSvg,
  createBrandedThumbnailDataUrl,
  exportCamaleonProject,
} from './project/writer';
export {
  importCamaleonProject,
} from './project/reader';
export {
  prepareOpenCamaleonProject,
} from './project/open';
