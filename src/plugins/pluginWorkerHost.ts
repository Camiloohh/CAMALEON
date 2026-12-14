/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import type { BlendMode } from '../types/editor';
import {
  CAMALEON_PLUGIN_API_VERSION,
  InstalledPluginRecord,
  PluginCommandMutation,
  PluginExportResult,
  PluginLogEntry,
  PluginPanelRunResult,
  PluginPanelUiBlock,
  PluginParamValue,
  PluginPermission,
  PluginShapeKind,
  SafePluginDocumentSnapshot,
} from './types';

export const DEFAULT_PLUGIN_TIMEOUT_MS = 10_000;
const MAX_PLUGIN_MUTATIONS = 24;
const MAX_PLUGIN_RASTER_DIM = 8192;
const MAX_PANEL_UI_BLOCKS = 24;
const MAX_EXPORT_BYTES = 64 * 1024 * 1024;
const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const ALLOWED_BLEND_MODES: ReadonlySet<BlendMode> = new Set<BlendMode>([
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
]);

const ALLOWED_SHAPE_KINDS: ReadonlySet<PluginShapeKind> = new Set<PluginShapeKind>([
  'rect',
  'circle',
  'star',
  'polygon',
]);

export function sanitizePluginLogMessage(raw: unknown): string {
  const str = typeof raw === 'string' ? raw : String(raw ?? '');
  return str.replace(/[\r\n\t]+/g, ' ').trim().slice(0, 300);
}

export function buildPluginWorkerSource(
  pluginCode: string,
  approvedPermissions: ReadonlyArray<PluginPermission>
): string {
  const allowNetwork = approvedPermissions.includes('network');
  const canReadPixels = approvedPermissions.includes('pixels:read');
  const canWritePixels = approvedPermissions.includes('pixels:write');
  const canReadLayers = approvedPermissions.includes('layers:read');
  const canWriteLayers = approvedPermissions.includes('layers:write');

  const safeCode = pluginCode;

  return `
"use strict";
(function () {
  const ALLOW_NETWORK = ${JSON.stringify(allowNetwork)};
  const CAN_READ_PIXELS = ${JSON.stringify(canReadPixels)};
  const CAN_WRITE_PIXELS = ${JSON.stringify(canWritePixels)};
  const CAN_READ_LAYERS = ${JSON.stringify(canReadLayers)};
  const CAN_WRITE_LAYERS = ${JSON.stringify(canWriteLayers)};

  const blockedFn = function (name) {
    return function () {
      throw new Error("Permiso denegado en sandbox: '" + name + "' no está autorizado para este plugin.");
    };
  };

  if (!ALLOW_NETWORK) {
    try { self.fetch = blockedFn('network/fetch'); } catch (_) {}
    try { self.XMLHttpRequest = blockedFn('network/XMLHttpRequest'); } catch (_) {}
    try { self.WebSocket = blockedFn('network/WebSocket'); } catch (_) {}
    try { self.EventSource = blockedFn('network/EventSource'); } catch (_) {}
    try { self.importScripts = blockedFn('importScripts'); } catch (_) {}
  }

  // Always isolate storage/channel primitives away from host app data
  try { Object.defineProperty(self, 'indexedDB', { value: undefined, configurable: false }); } catch (_) {}
  try { Object.defineProperty(self, 'caches', { value: undefined, configurable: false }); } catch (_) {}
  try { Object.defineProperty(self, 'BroadcastChannel', { value: undefined, configurable: false }); } catch (_) {}

  const filterHandlers = new Map();
  const commandHandlers = new Map();
  const panelHandlers = new Map();
  const exporterHandlers = new Map();

  function formatLogArg(v) {
    if (typeof v === 'string') return v;
    if (typeof v === 'number' || typeof v === 'boolean' || v === null || v === undefined) {
      return String(v);
    }
    try {
      return JSON.stringify(v);
    } catch (_) {
      return '[Objeto]';
    }
  }

  function emitLog(level, args) {
    const parts = [];
    for (let i = 0; i < args.length && i < 8; i++) {
      parts.push(formatLogArg(args[i]));
    }
    const msg = parts.join(' ').slice(0, 300);
    if (!msg) return;
    self.postMessage({
      type: 'plugin-log',
      level: level,
      message: msg,
      timestamp: Date.now(),
    });
  }

  function serializeMutations(rawList) {
    const list = Array.isArray(rawList) ? rawList : [];
    const transferables = [];
    const serialized = [];

    for (let i = 0; i < list.length && i < ${MAX_PLUGIN_MUTATIONS}; i++) {
      const m = list[i];
      if (!m || typeof m !== 'object') continue;
      if (m.type === 'create-raster-layer') {
        if (!CAN_WRITE_LAYERS) {
          throw new Error('El plugin intentó crear una capa sin permiso layers:write.');
        }
        const rw = Math.max(1, Math.min(${MAX_PLUGIN_RASTER_DIM}, Number(m.width) | 0));
        const rh = Math.max(1, Math.min(${MAX_PLUGIN_RASTER_DIM}, Number(m.height) | 0));
        const rgba =
          m.rgba instanceof Uint8ClampedArray
            ? m.rgba
            : m.rgba instanceof Uint8Array
            ? new Uint8ClampedArray(m.rgba)
            : new Uint8ClampedArray(rw * rh * 4);
        if (rgba.length !== rw * rh * 4) {
          throw new Error('Tamaño RGBA inválido en create-raster-layer.');
        }
        const copy = new Uint8ClampedArray(rgba);
        transferables.push(copy.buffer);
        serialized.push({
          type: 'create-raster-layer',
          name: typeof m.name === 'string' ? m.name : 'Capa Plugin',
          width: rw,
          height: rh,
          buffer: copy.buffer,
          x: Number(m.x) || 0,
          y: Number(m.y) || 0,
          opacity: m.opacity,
          blendMode: m.blendMode,
        });
      } else if (m.type === 'update-layer-pixels') {
        if (!CAN_WRITE_LAYERS || !CAN_WRITE_PIXELS) {
          throw new Error('update-layer-pixels requiere permisos layers:write y pixels:write.');
        }
        const pw = Math.max(1, Math.min(${MAX_PLUGIN_RASTER_DIM}, Number(m.width) | 0));
        const ph = Math.max(1, Math.min(${MAX_PLUGIN_RASTER_DIM}, Number(m.height) | 0));
        const rgba =
          m.rgba instanceof Uint8ClampedArray
            ? m.rgba
            : m.rgba instanceof Uint8Array
            ? new Uint8ClampedArray(m.rgba)
            : null;
        if (!rgba || rgba.length !== pw * ph * 4) {
          throw new Error('Tamaño RGBA inválido en update-layer-pixels.');
        }
        const copy = new Uint8ClampedArray(rgba);
        transferables.push(copy.buffer);
        serialized.push({
          type: 'update-layer-pixels',
          layerId: typeof m.layerId === 'string' ? m.layerId : '',
          width: pw,
          height: ph,
          buffer: copy.buffer,
        });
      } else {
        serialized.push(m);
      }
    }

    return { serialized: serialized, transferables: transferables };
  }

  const camaleonSdk = Object.freeze({
    apiVersion: ${CAMALEON_PLUGIN_API_VERSION},
    registerFilter: function (id, handler) {
      if (typeof id !== 'string' || !id || typeof handler !== 'function') {
        throw new Error('registerFilter requiere (id: string, handler: function).');
      }
      filterHandlers.set(id, handler);
    },
    registerCommand: function (id, handler) {
      if (typeof id !== 'string' || !id || typeof handler !== 'function') {
        throw new Error('registerCommand requiere (id: string, handler: function).');
      }
      commandHandlers.set(id, handler);
    },
    registerPanel: function (id, handler) {
      if (typeof id !== 'string' || !id || typeof handler !== 'function') {
        throw new Error('registerPanel requiere (id: string, handler: function).');
      }
      panelHandlers.set(id, handler);
    },
    registerExporter: function (id, handler) {
      if (typeof id !== 'string' || !id || typeof handler !== 'function') {
        throw new Error('registerExporter requiere (id: string, handler: function).');
      }
      exporterHandlers.set(id, handler);
    },
    log: function () {
      emitLog('info', arguments);
    },
  });

  try {
    const pluginFactory = new Function(
      'camaleon',
      'fetch',
      'XMLHttpRequest',
      'WebSocket',
      'EventSource',
      'importScripts',
      'indexedDB',
      'caches',
      'BroadcastChannel',
      'localStorage',
      'sessionStorage',
      ${JSON.stringify(safeCode)}
    );
    pluginFactory(
      camaleonSdk,
      ALLOW_NETWORK ? self.fetch : blockedFn('network/fetch'),
      ALLOW_NETWORK ? self.XMLHttpRequest : blockedFn('network/XMLHttpRequest'),
      ALLOW_NETWORK ? self.WebSocket : blockedFn('network/WebSocket'),
      ALLOW_NETWORK ? self.EventSource : blockedFn('network/EventSource'),
      blockedFn('importScripts'),
      undefined,
      undefined,
      undefined,
      undefined,
      undefined
    );
    self.postMessage({
      type: 'ready',
      filterIds: Array.from(filterHandlers.keys()),
      commandIds: Array.from(commandHandlers.keys()),
      panelIds: Array.from(panelHandlers.keys()),
      exporterIds: Array.from(exporterHandlers.keys()),
    });
  } catch (err) {
    self.postMessage({
      type: 'init-error',
      error: err && err.message ? String(err.message) : 'Error inicializando plugin en Worker.',
    });
    return;
  }

  self.onmessage = async function (event) {
    const msg = event.data;
    if (!msg || typeof msg !== 'object') return;
    const requestId = msg.requestId;

    try {
      if (msg.type === 'run-filter') {
        if (!CAN_READ_PIXELS || !CAN_WRITE_PIXELS) {
          throw new Error('El plugin no tiene permisos pixels:read y pixels:write aprobados.');
        }
        const handler = filterHandlers.get(msg.filterId);
        if (!handler) {
          throw new Error('El filtro "' + msg.filterId + '" no fue registrado por el plugin.');
        }
        const width = Math.max(1, Number(msg.width) | 0);
        const height = Math.max(1, Number(msg.height) | 0);
        const data = new Uint8ClampedArray(msg.buffer);
        if (data.length !== width * height * 4) {
          throw new Error('Tamaño de búfer RGBA inválido en Worker.');
        }
        const ctx = Object.freeze({
          width: width,
          height: height,
          data: data,
          params: Object.freeze(Object.assign({}, msg.params || {})),
        });
        const maybeOut = await handler(ctx);
        const resultBuf =
          maybeOut instanceof Uint8ClampedArray && maybeOut.length === data.length
            ? maybeOut
            : data;
        self.postMessage(
          { type: 'filter-result', requestId: requestId, buffer: resultBuf.buffer },
          [resultBuf.buffer]
        );
        return;
      }

      if (msg.type === 'run-command') {
        if (!CAN_READ_LAYERS) {
          throw new Error('El plugin no tiene permiso layers:read aprobado.');
        }
        const handler = commandHandlers.get(msg.commandId);
        if (!handler) {
          throw new Error('El comando "' + msg.commandId + '" no fue registrado por el plugin.');
        }
        const activeLayerPixels =
          CAN_READ_PIXELS && msg.activePixels && msg.activePixels.buffer
            ? Object.freeze({
                width: Math.max(1, Number(msg.activePixels.width) | 0),
                height: Math.max(1, Number(msg.activePixels.height) | 0),
                data: new Uint8ClampedArray(msg.activePixels.buffer),
              })
            : undefined;
        const docSnap = Object.freeze(
          Object.assign({}, msg.doc || {}, { activeLayerPixels: activeLayerPixels })
        );
        const rawMutations = await handler(docSnap);
        const pack = serializeMutations(rawMutations);
        self.postMessage(
          { type: 'command-result', requestId: requestId, mutations: pack.serialized },
          pack.transferables
        );
        return;
      }

      if (msg.type === 'run-panel') {
        if (!CAN_READ_LAYERS) {
          throw new Error('El plugin no tiene permiso layers:read aprobado.');
        }
        const handler = panelHandlers.get(msg.panelId);
        if (!handler) {
          throw new Error('El panel "' + msg.panelId + '" no fue registrado por el plugin.');
        }
        const activeLayerPixels =
          CAN_READ_PIXELS && msg.activePixels && msg.activePixels.buffer
            ? Object.freeze({
                width: Math.max(1, Number(msg.activePixels.width) | 0),
                height: Math.max(1, Number(msg.activePixels.height) | 0),
                data: new Uint8ClampedArray(msg.activePixels.buffer),
              })
            : undefined;
        const docSnap = Object.freeze(
          Object.assign({}, msg.doc || {}, { activeLayerPixels: activeLayerPixels })
        );
        const ctx = Object.freeze({
          actionId: typeof msg.actionId === 'string' ? msg.actionId : '',
          doc: docSnap,
          params: Object.freeze(Object.assign({}, msg.params || {})),
          activeLayerPixels: activeLayerPixels,
        });
        const result = await handler(ctx);
        const blocks = result && Array.isArray(result.blocks) ? result.blocks : [];
        const pack = serializeMutations(result && result.mutations ? result.mutations : []);
        self.postMessage(
          {
            type: 'panel-result',
            requestId: requestId,
            blocks: blocks,
            mutations: pack.serialized,
          },
          pack.transferables
        );
        return;
      }

      if (msg.type === 'run-exporter') {
        const handler = exporterHandlers.get(msg.exporterId);
        if (!handler) {
          throw new Error('El exportador "' + msg.exporterId + '" no fue registrado por el plugin.');
        }
        const width = Math.max(1, Number(msg.width) | 0);
        const height = Math.max(1, Number(msg.height) | 0);
        const data = new Uint8ClampedArray(msg.buffer);
        if (data.length !== width * height * 4) {
          throw new Error('Tamaño de búfer RGBA inválido para exportación.');
        }
        const ctx = Object.freeze({
          width: width,
          height: height,
          data: data,
          name: typeof msg.name === 'string' ? msg.name : 'export',
          params: Object.freeze(Object.assign({}, msg.params || {})),
        });
        const out = await handler(ctx);
        if (!out || out.bytes === undefined) {
          throw new Error('El exportador debe devolver { bytes: Uint8Array | string }.');
        }
        let bytes;
        if (typeof out.bytes === 'string') {
          bytes = new TextEncoder().encode(out.bytes);
        } else if (out.bytes instanceof Uint8Array || out.bytes instanceof Uint8ClampedArray) {
          bytes = new Uint8Array(out.bytes);
        } else if (out.bytes instanceof ArrayBuffer) {
          bytes = new Uint8Array(out.bytes);
        } else {
          throw new Error('Tipo de salida inválido en exportador del plugin.');
        }
        if (bytes.byteLength > ${MAX_EXPORT_BYTES}) {
          throw new Error('La salida del exportador excede el límite de 64 MB.');
        }
        self.postMessage(
          {
            type: 'exporter-result',
            requestId: requestId,
            buffer: bytes.buffer,
            mimeType: typeof out.mimeType === 'string' ? out.mimeType : undefined,
            extension: typeof out.extension === 'string' ? out.extension : undefined,
          },
          [bytes.buffer]
        );
      }
    } catch (err) {
      const errMsg =
        err && err.message ? String(err.message) : 'Error ejecutando operación del plugin.';
      emitLog('error', [errMsg]);
      self.postMessage({
        type: 'request-error',
        requestId: requestId,
        error: errMsg,
      });
    }
  };
})();
`.trim();
}

export function sanitizePluginPanelUiBlocks(rawList: unknown): PluginPanelUiBlock[] {
  if (!Array.isArray(rawList)) return [];
  const out: PluginPanelUiBlock[] = [];

  for (const raw of rawList) {
    if (out.length >= MAX_PANEL_UI_BLOCKS) break;
    if (!raw || typeof raw !== 'object') continue;
    const b = raw as Record<string, unknown>;

    if (b.type === 'metric') {
      const label = typeof b.label === 'string' ? b.label.trim().slice(0, 60) : '';
      const value = typeof b.value === 'string' ? b.value.trim().slice(0, 80) : String(b.value ?? '').slice(0, 80);
      if (label && value) {
        out.push({ type: 'metric', label, value });
      }
    } else if (b.type === 'text') {
      const body = typeof b.body === 'string' ? b.body.trim().slice(0, 1500) : '';
      const title = typeof b.title === 'string' ? b.title.trim().slice(0, 80) : undefined;
      if (body) {
        out.push({ type: 'text', title: title || undefined, body });
      }
    } else if (b.type === 'swatches' && Array.isArray(b.colors)) {
      const title = typeof b.title === 'string' ? b.title.trim().slice(0, 80) : undefined;
      const colors: Array<{ hex: string; label?: string }> = [];
      for (const cRaw of b.colors) {
        if (colors.length >= 32) break;
        if (!cRaw || typeof cRaw !== 'object') continue;
        const c = cRaw as Record<string, unknown>;
        const hex = typeof c.hex === 'string' ? c.hex.trim().toLowerCase() : '';
        if (!HEX_COLOR_RE.test(hex)) continue;
        const label = typeof c.label === 'string' ? c.label.trim().slice(0, 32) : undefined;
        colors.push({ hex, label: label || undefined });
      }
      if (colors.length > 0) {
        out.push({ type: 'swatches', title: title || undefined, colors });
      }
    } else if (b.type === 'code') {
      const content = typeof b.content === 'string' ? b.content.slice(0, 12000) : '';
      if (content) {
        const title = typeof b.title === 'string' ? b.title.trim().slice(0, 80) : undefined;
        const language = typeof b.language === 'string' ? b.language.trim().slice(0, 24) : undefined;
        out.push({
          type: 'code',
          title: title || undefined,
          language: language || undefined,
          content,
        });
      }
    }
  }

  return out;
}

export function sanitizePluginCommandMutations(
  rawList: unknown,
  docWidth: number,
  docHeight: number,
  approvedPermissions: ReadonlyArray<PluginPermission>
): PluginCommandMutation[] {
  if (!Array.isArray(rawList)) return [];
  const canWriteLayers = approvedPermissions.includes('layers:write');
  const canWritePixels = approvedPermissions.includes('pixels:write');
  const out: PluginCommandMutation[] = [];

  for (const raw of rawList) {
    if (out.length >= MAX_PLUGIN_MUTATIONS) break;
    if (!raw || typeof raw !== 'object') continue;
    const m = raw as Record<string, unknown>;

    if (m.type === 'notify') {
      const message =
        typeof m.message === 'string' ? m.message.trim().slice(0, 200) : '';
      if (message) {
        out.push({ type: 'notify', message });
      }
      continue;
    }

    if (!canWriteLayers) {
      throw new Error('El plugin intentó modificar capas sin permiso layers:write.');
    }

    if (m.type === 'create-raster-layer') {
      const width = Math.max(
        1,
        Math.min(MAX_PLUGIN_RASTER_DIM, Math.round(Number(m.width) || docWidth))
      );
      const height = Math.max(
        1,
        Math.min(MAX_PLUGIN_RASTER_DIM, Math.round(Number(m.height) || docHeight))
      );
      let rgba: Uint8ClampedArray;
      if (m.buffer instanceof ArrayBuffer) {
        rgba = new Uint8ClampedArray(m.buffer);
      } else if (m.rgba instanceof Uint8ClampedArray) {
        rgba = m.rgba;
      } else {
        continue;
      }
      if (rgba.length !== width * height * 4) continue;
      const blendMode =
        typeof m.blendMode === 'string' && ALLOWED_BLEND_MODES.has(m.blendMode as BlendMode)
          ? (m.blendMode as BlendMode)
          : 'normal';
      const opacity =
        typeof m.opacity === 'number' && Number.isFinite(m.opacity)
          ? Math.min(1, Math.max(0, m.opacity))
          : 1;
      out.push({
        type: 'create-raster-layer',
        name:
          (typeof m.name === 'string' ? m.name.trim().slice(0, 80) : '') || 'Capa Plugin',
        width,
        height,
        rgba,
        x: Number.isFinite(Number(m.x)) ? Math.round(Number(m.x)) : 0,
        y: Number.isFinite(Number(m.y)) ? Math.round(Number(m.y)) : 0,
        opacity,
        blendMode,
      });
    } else if (m.type === 'create-text-layer') {
      const text = typeof m.text === 'string' ? m.text.slice(0, 2000) : '';
      if (!text.trim()) continue;
      const color =
        typeof m.color === 'string' && HEX_COLOR_RE.test(m.color)
          ? m.color.toLowerCase()
          : '#ffffff';
      const fontSize =
        typeof m.fontSize === 'number' && Number.isFinite(m.fontSize)
          ? Math.min(400, Math.max(8, Math.round(m.fontSize)))
          : 32;
      out.push({
        type: 'create-text-layer',
        name:
          (typeof m.name === 'string' ? m.name.trim().slice(0, 80) : '') || 'Texto Plugin',
        text,
        x: Number.isFinite(Number(m.x)) ? Math.round(Number(m.x)) : Math.round(docWidth * 0.1),
        y: Number.isFinite(Number(m.y)) ? Math.round(Number(m.y)) : Math.round(docHeight * 0.2),
        fontSize,
        color,
      });
    } else if (m.type === 'create-shape-layer') {
      const shapeType =
        typeof m.shapeType === 'string' && ALLOWED_SHAPE_KINDS.has(m.shapeType as PluginShapeKind)
          ? (m.shapeType as PluginShapeKind)
          : 'rect';
      const width = Math.max(
        4,
        Math.min(MAX_PLUGIN_RASTER_DIM, Math.round(Number(m.width) || 120))
      );
      const height = Math.max(
        4,
        Math.min(MAX_PLUGIN_RASTER_DIM, Math.round(Number(m.height) || 120))
      );
      const fill =
        typeof m.fill === 'string' && HEX_COLOR_RE.test(m.fill)
          ? m.fill.toLowerCase()
          : '#90de4d';
      const stroke =
        typeof m.stroke === 'string' && HEX_COLOR_RE.test(m.stroke)
          ? m.stroke.toLowerCase()
          : 'none';
      const strokeWidth =
        typeof m.strokeWidth === 'number' && Number.isFinite(m.strokeWidth)
          ? Math.min(64, Math.max(0, Math.round(m.strokeWidth)))
          : 0;
      const opacity =
        typeof m.opacity === 'number' && Number.isFinite(m.opacity)
          ? Math.min(1, Math.max(0, m.opacity))
          : 1;
      out.push({
        type: 'create-shape-layer',
        name:
          (typeof m.name === 'string' ? m.name.trim().slice(0, 80) : '') || 'Forma Plugin',
        shapeType,
        x: Number.isFinite(Number(m.x)) ? Math.round(Number(m.x)) : 0,
        y: Number.isFinite(Number(m.y)) ? Math.round(Number(m.y)) : 0,
        width,
        height,
        fill,
        stroke,
        strokeWidth,
        opacity,
      });
    } else if (m.type === 'update-layer-pixels') {
      if (!canWritePixels) {
        throw new Error('El plugin intentó sobrescribir píxeles sin permiso pixels:write.');
      }
      if (typeof m.layerId !== 'string' || !m.layerId) continue;
      const width = Math.max(
        1,
        Math.min(MAX_PLUGIN_RASTER_DIM, Math.round(Number(m.width) || docWidth))
      );
      const height = Math.max(
        1,
        Math.min(MAX_PLUGIN_RASTER_DIM, Math.round(Number(m.height) || docHeight))
      );
      let rgba: Uint8ClampedArray;
      if (m.buffer instanceof ArrayBuffer) {
        rgba = new Uint8ClampedArray(m.buffer);
      } else if (m.rgba instanceof Uint8ClampedArray) {
        rgba = m.rgba;
      } else {
        continue;
      }
      if (rgba.length !== width * height * 4) continue;
      out.push({
        type: 'update-layer-pixels',
        layerId: m.layerId,
        width,
        height,
        rgba,
      });
    } else if (m.type === 'update-layer-meta') {
      if (typeof m.layerId !== 'string' || !m.layerId) continue;
      const blendMode =
        typeof m.blendMode === 'string' && ALLOWED_BLEND_MODES.has(m.blendMode as BlendMode)
          ? (m.blendMode as BlendMode)
          : undefined;
      const opacity =
        typeof m.opacity === 'number' && Number.isFinite(m.opacity)
          ? Math.min(1, Math.max(0, m.opacity))
          : undefined;
      out.push({
        type: 'update-layer-meta',
        layerId: m.layerId,
        name: typeof m.name === 'string' ? m.name.trim().slice(0, 80) : undefined,
        visible: typeof m.visible === 'boolean' ? m.visible : undefined,
        opacity,
        blendMode,
      });
    } else if (m.type === 'delete-layer') {
      if (typeof m.layerId !== 'string' || !m.layerId) continue;
      out.push({
        type: 'delete-layer',
        layerId: m.layerId,
      });
    }
  }

  return out;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

export interface PluginWorkerReadyInfo {
  filterIds: string[];
  commandIds: string[];
  panelIds: string[];
  exporterIds: string[];
}

export class SandboxedPluginWorkerInstance {
  public readonly record: InstalledPluginRecord;
  private readonly onLog?: (entry: PluginLogEntry) => void;
  private worker: Worker | null = null;
  private blobUrl: string | null = null;
  private pending = new Map<number, PendingRequest>();
  private nextRequestId = 1;
  private readyPromise: Promise<PluginWorkerReadyInfo> | null = null;

  constructor(
    record: InstalledPluginRecord,
    onLog?: (entry: PluginLogEntry) => void
  ) {
    this.record = record;
    this.onLog = onLog;
  }

  public async ensureReady(
    timeoutMs = DEFAULT_PLUGIN_TIMEOUT_MS
  ): Promise<PluginWorkerReadyInfo> {
    if (this.readyPromise) return this.readyPromise;
    if (typeof Worker === 'undefined') {
      throw new Error('Web Workers no disponibles en este entorno.');
    }

    this.readyPromise = new Promise((resolve, reject) => {
      const workerCode = buildPluginWorkerSource(
        this.record.sourceCode,
        this.record.approvedPermissions
      );
      const blob = new Blob([workerCode], { type: 'application/javascript' });
      const blobUrl = URL.createObjectURL(blob);
      this.blobUrl = blobUrl;

      let settled = false;
      const initTimer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.terminate();
        reject(new Error(`Tiempo de espera agotado al iniciar "${this.record.manifest.name}".`));
      }, timeoutMs);

      const worker = new Worker(blobUrl, { name: `camaleon-plugin:${this.record.id}` });
      this.worker = worker;

      worker.onerror = ev => {
        const errMsg = ev.message || 'Error inesperado en Worker de plugin.';
        this.onLog?.({
          id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          level: 'error',
          message: sanitizePluginLogMessage(errMsg),
          timestamp: Date.now(),
        });
        if (!settled) {
          settled = true;
          clearTimeout(initTimer);
          this.terminate();
          reject(new Error(errMsg));
          return;
        }
        this.failAllPending(new Error(errMsg));
      };

      worker.onmessage = ev => {
        const msg = ev.data as Record<string, unknown> | null;
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'plugin-log') {
          const cleanMsg = sanitizePluginLogMessage(msg.message);
          if (cleanMsg) {
            const level =
              msg.level === 'warn' || msg.level === 'error' ? msg.level : 'info';
            this.onLog?.({
              id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              level,
              message: cleanMsg,
              timestamp: typeof msg.timestamp === 'number' ? msg.timestamp : Date.now(),
            });
          }
          return;
        }

        if (!settled && msg.type === 'ready') {
          settled = true;
          clearTimeout(initTimer);
          if (this.blobUrl) {
            URL.revokeObjectURL(this.blobUrl);
            this.blobUrl = null;
          }
          resolve({
            filterIds: Array.isArray(msg.filterIds) ? (msg.filterIds as string[]) : [],
            commandIds: Array.isArray(msg.commandIds) ? (msg.commandIds as string[]) : [],
            panelIds: Array.isArray(msg.panelIds) ? (msg.panelIds as string[]) : [],
            exporterIds: Array.isArray(msg.exporterIds) ? (msg.exporterIds as string[]) : [],
          });
          return;
        }

        if (!settled && msg.type === 'init-error') {
          settled = true;
          clearTimeout(initTimer);
          this.terminate();
          reject(new Error(String(msg.error || 'Error iniciando plugin.')));
          return;
        }

        const reqId = Number(msg.requestId);
        const pending = this.pending.get(reqId);
        if (!pending) return;
        this.pending.delete(reqId);
        clearTimeout(pending.timer);

        if (msg.type === 'request-error') {
          pending.reject(new Error(String(msg.error || 'Error ejecutando plugin.')));
        } else {
          pending.resolve(msg);
        }
      };
    });

    return this.readyPromise;
  }

  private prepareSnapshotPayload(docSnapshot: SafePluginDocumentSnapshot): {
    cleanDoc: Omit<SafePluginDocumentSnapshot, 'activeLayerPixels'>;
    activePixelsMsg?: { width: number; height: number; buffer: ArrayBuffer };
    transferables: Transferable[];
  } {
    const { activeLayerPixels, ...rest } = docSnapshot;
    if (
      activeLayerPixels &&
      this.record.approvedPermissions.includes('pixels:read') &&
      activeLayerPixels.data.length === activeLayerPixels.width * activeLayerPixels.height * 4
    ) {
      const copy = new Uint8ClampedArray(activeLayerPixels.data);
      return {
        cleanDoc: rest,
        activePixelsMsg: {
          width: activeLayerPixels.width,
          height: activeLayerPixels.height,
          buffer: copy.buffer,
        },
        transferables: [copy.buffer],
      };
    }
    return {
      cleanDoc: rest,
      transferables: [],
    };
  }

  public async runFilter(
    filterId: string,
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    params: Record<string, PluginParamValue>,
    timeoutMs = DEFAULT_PLUGIN_TIMEOUT_MS
  ): Promise<Uint8ClampedArray> {
    if (
      !this.record.approvedPermissions.includes('pixels:read') ||
      !this.record.approvedPermissions.includes('pixels:write')
    ) {
      throw new Error('Permisos de píxeles no aprobados para este plugin.');
    }

    await this.ensureReady(timeoutMs);
    if (!this.worker) {
      throw new Error('El Worker del plugin no está activo.');
    }

    const transferCopy = new Uint8ClampedArray(rgba);
    const requestId = this.nextRequestId++;

    const response = (await new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        this.terminate();
        reject(
          new Error(
            `El filtro "${filterId}" excedió el límite de tiempo (${Math.round(timeoutMs / 1000)}s) y fue detenido.`
          )
        );
      }, timeoutMs);

      this.pending.set(requestId, { resolve, reject, timer });
      this.worker!.postMessage(
        {
          type: 'run-filter',
          requestId,
          filterId,
          width,
          height,
          buffer: transferCopy.buffer,
          params,
        },
        [transferCopy.buffer]
      );
    })) as { type: string; buffer: ArrayBuffer };

    const out = new Uint8ClampedArray(response.buffer);
    if (out.length !== width * height * 4) {
      throw new Error('El plugin devolvió un tamaño de imagen inválido.');
    }
    return out;
  }

  public async runCommand(
    commandId: string,
    docSnapshot: SafePluginDocumentSnapshot,
    timeoutMs = DEFAULT_PLUGIN_TIMEOUT_MS
  ): Promise<PluginCommandMutation[]> {
    if (!this.record.approvedPermissions.includes('layers:read')) {
      throw new Error('El plugin no tiene permiso layers:read aprobado.');
    }

    await this.ensureReady(timeoutMs);
    if (!this.worker) {
      throw new Error('El Worker del plugin no está activo.');
    }

    const payload = this.prepareSnapshotPayload(docSnapshot);
    const requestId = this.nextRequestId++;
    const response = (await new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        this.terminate();
        reject(
          new Error(
            `El comando "${commandId}" excedió el límite de tiempo (${Math.round(timeoutMs / 1000)}s) y fue detenido.`
          )
        );
      }, timeoutMs);

      this.pending.set(requestId, { resolve, reject, timer });
      this.worker!.postMessage(
        {
          type: 'run-command',
          requestId,
          commandId,
          doc: payload.cleanDoc,
          activePixels: payload.activePixelsMsg,
        },
        payload.transferables
      );
    })) as { type: string; mutations: unknown };

    return sanitizePluginCommandMutations(
      response.mutations,
      docSnapshot.width,
      docSnapshot.height,
      this.record.approvedPermissions
    );
  }

  public async runPanel(
    panelId: string,
    docSnapshot: SafePluginDocumentSnapshot,
    actionId: string,
    params: Record<string, PluginParamValue>,
    timeoutMs = DEFAULT_PLUGIN_TIMEOUT_MS
  ): Promise<PluginPanelRunResult> {
    if (!this.record.approvedPermissions.includes('layers:read')) {
      throw new Error('El plugin no tiene permiso layers:read aprobado.');
    }

    await this.ensureReady(timeoutMs);
    if (!this.worker) {
      throw new Error('El Worker del plugin no está activo.');
    }

    const payload = this.prepareSnapshotPayload(docSnapshot);
    const requestId = this.nextRequestId++;
    const response = (await new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        this.terminate();
        reject(
          new Error(
            `El panel "${panelId}" excedió el límite de tiempo (${Math.round(timeoutMs / 1000)}s) y fue detenido.`
          )
        );
      }, timeoutMs);

      this.pending.set(requestId, { resolve, reject, timer });
      this.worker!.postMessage(
        {
          type: 'run-panel',
          requestId,
          panelId,
          actionId,
          params,
          doc: payload.cleanDoc,
          activePixels: payload.activePixelsMsg,
        },
        payload.transferables
      );
    })) as { type: string; blocks: unknown; mutations: unknown };

    return {
      blocks: sanitizePluginPanelUiBlocks(response.blocks),
      mutations: sanitizePluginCommandMutations(
        response.mutations,
        docSnapshot.width,
        docSnapshot.height,
        this.record.approvedPermissions
      ),
    };
  }

  public async runExporter(
    exporterId: string,
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    name: string,
    params: Record<string, PluginParamValue>,
    defaultMimeType: string,
    defaultExtension: string,
    timeoutMs = DEFAULT_PLUGIN_TIMEOUT_MS
  ): Promise<PluginExportResult> {
    await this.ensureReady(timeoutMs);
    if (!this.worker) {
      throw new Error('El Worker del plugin no está activo.');
    }

    const transferCopy = new Uint8ClampedArray(rgba);
    const requestId = this.nextRequestId++;
    const response = (await new Promise<unknown>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(requestId);
        this.terminate();
        reject(
          new Error(
            `El exportador "${exporterId}" excedió el límite de tiempo (${Math.round(timeoutMs / 1000)}s) y fue detenido.`
          )
        );
      }, timeoutMs);

      this.pending.set(requestId, { resolve, reject, timer });
      this.worker!.postMessage(
        {
          type: 'run-exporter',
          requestId,
          exporterId,
          width,
          height,
          buffer: transferCopy.buffer,
          name,
          params,
        },
        [transferCopy.buffer]
      );
    })) as { type: string; buffer: ArrayBuffer; mimeType?: string; extension?: string };

    const bytes = new Uint8Array(response.buffer);
    const cleanExt =
      typeof response.extension === 'string' && /^[a-z0-9]{1,10}$/i.test(response.extension)
        ? response.extension.toLowerCase()
        : defaultExtension;
    const cleanMime =
      typeof response.mimeType === 'string' && response.mimeType.trim().length >= 3
        ? response.mimeType.trim().slice(0, 80)
        : defaultMimeType;

    return {
      bytes,
      mimeType: cleanMime,
      extension: cleanExt,
    };
  }

  private failAllPending(err: Error): void {
    for (const [id, pending] of this.pending.entries()) {
      clearTimeout(pending.timer);
      pending.reject(err);
      this.pending.delete(id);
    }
  }

  public terminate(): void {
    this.failAllPending(new Error('El Worker del plugin fue cerrado.'));
    if (this.worker) {
      this.worker.terminate();
      this.worker = null;
    }
    if (this.blobUrl) {
      URL.revokeObjectURL(this.blobUrl);
      this.blobUrl = null;
    }
    this.readyPromise = null;
  }
}
