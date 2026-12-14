/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { BlendMode, Layer } from '../types/editor';

export const CAMALEON_PLUGIN_API_VERSION = 2 as const;
export const SUPPORTED_PLUGIN_API_VERSIONS = [1, 2] as const;

export const MAX_PLUGIN_BUNDLE_BYTES = 5 * 1024 * 1024;
export const MAX_PLUGIN_SCRIPT_BYTES = 1 * 1024 * 1024;
export const MAX_PLUGIN_LOGS_PER_PLUGIN = 50;

export type PluginPermission =
  | 'pixels:read'
  | 'pixels:write'
  | 'layers:read'
  | 'layers:write'
  | 'network';

export const ALLOWED_PLUGIN_PERMISSIONS: ReadonlyArray<PluginPermission> = [
  'pixels:read',
  'pixels:write',
  'layers:read',
  'layers:write',
  'network',
];

export type PluginParamValue = number | string | boolean;

export interface PluginRangeParamSchema {
  key: string;
  label: string;
  type: 'range';
  min: number;
  max: number;
  step?: number;
  default: number;
  unit?: string;
}

export interface PluginSelectOption {
  value: string;
  label: string;
}

export interface PluginSelectParamSchema {
  key: string;
  label: string;
  type: 'select';
  options: PluginSelectOption[];
  default: string;
}

export interface PluginColorParamSchema {
  key: string;
  label: string;
  type: 'color';
  default: string;
}

export interface PluginToggleParamSchema {
  key: string;
  label: string;
  type: 'toggle';
  default: boolean;
}

export type PluginParamSchema =
  | PluginRangeParamSchema
  | PluginSelectParamSchema
  | PluginColorParamSchema
  | PluginToggleParamSchema;

export interface PluginFilterContribution {
  id: string;
  name: string;
  description?: string;
  category?: string;
  paramsSchema: PluginParamSchema[];
}

export interface PluginCommandContribution {
  id: string;
  name: string;
  description?: string;
  readsActiveLayerPixels?: boolean;
}

export interface PluginPanelAction {
  id: string;
  label: string;
  variant?: 'primary' | 'secondary';
}

export interface PluginPanelContribution {
  id: string;
  name: string;
  description?: string;
  readsActiveLayerPixels?: boolean;
  paramsSchema: PluginParamSchema[];
  actions: PluginPanelAction[];
}

export interface PluginExporterContribution {
  id: string;
  name: string;
  shortLabel: string;
  extension: string;
  mimeType: string;
  description?: string;
  paramsSchema?: PluginParamSchema[];
}

export interface CamaleonPluginManifest {
  id: string;
  name: string;
  version: string;
  apiVersion: number;
  author: string;
  description: string;
  entry: string;
  permissions: PluginPermission[];
  contributes: {
    filters?: PluginFilterContribution[];
    commands?: PluginCommandContribution[];
    panels?: PluginPanelContribution[];
    exporters?: PluginExporterContribution[];
  };
}

export type PluginSourceKind = 'file-js' | 'bundle-zip' | 'url-https' | 'starter-sdk';

export interface InstalledPluginRecord {
  id: string;
  manifest: CamaleonPluginManifest;
  sourceCode: string;
  approvedPermissions: PluginPermission[];
  enabled: boolean;
  installedAt: number;
  updatedAt: number;
  sourceKind: PluginSourceKind;
  sourceFileName?: string;
  sourceUrl?: string;
}

export interface ParsedPluginPackage {
  manifest: CamaleonPluginManifest;
  sourceCode: string;
  sourceKind: PluginSourceKind;
  sourceFileName: string;
  sourceUrl?: string;
}

export interface SafePluginLayerSummary {
  id: string;
  name: string;
  type: Layer['type'];
  visible: boolean;
  locked: boolean;
  opacity: number;
  blendMode: BlendMode;
  x: number;
  y: number;
  width: number;
  height: number;
  parentId: string | null;
}

export interface SafePluginSelectionBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SafePluginPixelBuffer {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

export interface SafePluginDocumentSnapshot {
  name: string;
  width: number;
  height: number;
  dpi: number;
  activeLayerId: string;
  selectionBounds: SafePluginSelectionBounds | null;
  layers: SafePluginLayerSummary[];
  activeLayerPixels?: SafePluginPixelBuffer;
}

export type PluginShapeKind = 'rect' | 'circle' | 'star' | 'polygon';

export type PluginCommandMutation =
  | {
      type: 'create-raster-layer';
      name: string;
      width: number;
      height: number;
      rgba: Uint8ClampedArray;
      x?: number;
      y?: number;
      opacity?: number;
      blendMode?: BlendMode;
    }
  | {
      type: 'create-text-layer';
      name: string;
      text: string;
      x: number;
      y: number;
      fontSize?: number;
      color?: string;
    }
  | {
      type: 'create-shape-layer';
      name: string;
      shapeType: PluginShapeKind;
      x: number;
      y: number;
      width: number;
      height: number;
      fill: string;
      stroke?: string;
      strokeWidth?: number;
      opacity?: number;
    }
  | {
      type: 'update-layer-pixels';
      layerId: string;
      width: number;
      height: number;
      rgba: Uint8ClampedArray;
    }
  | {
      type: 'update-layer-meta';
      layerId: string;
      name?: string;
      visible?: boolean;
      opacity?: number;
      blendMode?: BlendMode;
    }
  | {
      type: 'delete-layer';
      layerId: string;
    }
  | {
      type: 'notify';
      message: string;
    };

export type PluginPanelUiBlock =
  | {
      type: 'metric';
      label: string;
      value: string;
    }
  | {
      type: 'text';
      title?: string;
      body: string;
    }
  | {
      type: 'swatches';
      title?: string;
      colors: Array<{ hex: string; label?: string }>;
    }
  | {
      type: 'code';
      title?: string;
      language?: string;
      content: string;
    };

export interface PluginPanelRunResult {
  blocks: PluginPanelUiBlock[];
  mutations: PluginCommandMutation[];
}

export interface PluginExportResult {
  bytes: Uint8Array;
  mimeType: string;
  extension: string;
}

export interface PluginLogEntry {
  id: string;
  level: 'info' | 'warn' | 'error';
  message: string;
  timestamp: number;
}

export interface PluginRuntimeEntry {
  pluginId: string;
  manifest: CamaleonPluginManifest;
  filterIds: string[];
  commandIds: string[];
  panelIds: string[];
  exporterIds: string[];
  status: 'ready' | 'error';
  errorMessage?: string;
}

export interface RegisteredPluginFilterItem {
  pluginId: string;
  pluginName: string;
  pluginVersion: string;
  filter: PluginFilterContribution;
}

export interface RegisteredPluginCommandItem {
  pluginId: string;
  pluginName: string;
  pluginVersion: string;
  command: PluginCommandContribution;
}

export interface RegisteredPluginPanelItem {
  pluginId: string;
  pluginName: string;
  pluginVersion: string;
  panel: PluginPanelContribution;
}

export interface RegisteredPluginExporterItem {
  pluginId: string;
  pluginName: string;
  pluginVersion: string;
  exporter: PluginExporterContribution;
}
