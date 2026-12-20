/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Headless Camaleon Core entrypoint.
 * Strictly free of React/ReactDOM imports so it can run inside Node tests,
 * Web Workers, embedded web contexts, and future published packages.
 */

export {
  CommandRegistry,
  editorCommandRegistry,
  dispatchAutomationMessage,
  attachWindowAutomationBridge,
} from './commandRegistry';
export type {
  CommandCategory,
  CommandDefinition,
  CommandListener,
  CommandParamSchema,
  CommandToolManifestEntry,
  AutomationBridgeOptions,
  AutomationRequestMessage,
  AutomationResponseMessage,
} from './commandRegistry';

export {
  ALL_BLEND_MODES,
  ALLOWED_BLEND_MODES,
  BLEND_MODE_INDEX,
  BLEND_MODE_OPTIONS_ES,
  blendChannelSeparable01,
  blendRgb01,
  mapBlendModeToCanvas2D,
} from '../utils/blendModes';

export {
  parseCamiSemver,
  migrateProjectManifest,
} from '../utils/project/migrations';
export type {
  ParsedCamiVersion,
  CamiMigrationResult,
} from '../utils/project/migrations';

export { validateProjectManifest } from '../utils/project/manifest';

export {
  DEFAULT_PERFORMANCE_CONFIG,
  PERFORMANCE_CONFIG_STORAGE_KEY,
  normalizePerformanceConfig,
  loadPerformanceConfig,
  savePerformanceConfig,
} from '../engine/opfsSwapConfig';
export type {
  ComputeBackendPreference,
  GpuPrecisionPreference,
  PerformanceConfig,
} from '../engine/opfsSwapConfig';

export {
  resolveComputeBackendOrder,
  selectAvailableComputeBackend,
  probeComputeBackendsSync,
} from '../engine/computeBackend';
export type {
  ComputeBackendKind,
  ComputeBackendProbe,
} from '../engine/computeBackend';

export {
  createVersionSnapshot,
  createDocumentComment,
  appendVersionSnapshot,
  removeVersionSnapshot,
  appendDocumentComment,
  removeDocumentComment,
  toggleDocumentCommentResolved,
  normalizeVersionSnapshots,
  normalizeDocumentComments,
} from '../utils/project/versionSnapshots';
export type {
  VersionSnapshot,
  DocumentComment,
} from '../utils/project/versionSnapshots';
