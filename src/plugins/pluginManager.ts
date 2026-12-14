/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { DEFAULT_PLUGIN_TIMEOUT_MS, SandboxedPluginWorkerInstance } from './pluginWorkerHost';
import {
  InstalledPluginRecord,
  MAX_PLUGIN_LOGS_PER_PLUGIN,
  PluginCommandMutation,
  PluginExportResult,
  PluginLogEntry,
  PluginPanelRunResult,
  PluginParamValue,
  PluginRuntimeEntry,
  SafePluginDocumentSnapshot,
} from './types';

export class PluginRuntimeManager {
  private workers = new Map<string, SandboxedPluginWorkerInstance>();
  private runtimeStatus = new Map<string, PluginRuntimeEntry>();
  private logsByPlugin = new Map<string, PluginLogEntry[]>();
  private logListeners = new Set<() => void>();

  public subscribeLogs(listener: () => void): () => void {
    this.logListeners.add(listener);
    return () => {
      this.logListeners.delete(listener);
    };
  }

  private appendLog(pluginId: string, entry: PluginLogEntry): void {
    const prev = this.logsByPlugin.get(pluginId) ?? [];
    const next = [...prev, entry].slice(-MAX_PLUGIN_LOGS_PER_PLUGIN);
    this.logsByPlugin.set(pluginId, next);
    for (const listener of this.logListeners) {
      listener();
    }
  }

  public getPluginLogs(pluginId: string): PluginLogEntry[] {
    return this.logsByPlugin.get(pluginId) ?? [];
  }

  public getLogsSnapshot(): Record<string, PluginLogEntry[]> {
    const out: Record<string, PluginLogEntry[]> = {};
    for (const [id, list] of this.logsByPlugin.entries()) {
      out[id] = list;
    }
    return out;
  }

  public clearPluginLogs(pluginId: string): void {
    if (!this.logsByPlugin.has(pluginId)) return;
    this.logsByPlugin.set(pluginId, []);
    for (const listener of this.logListeners) {
      listener();
    }
  }

  public async syncPlugins(records: InstalledPluginRecord[]): Promise<Map<string, PluginRuntimeEntry>> {
    const activeById = new Map<string, InstalledPluginRecord>();
    for (const rec of records) {
      if (rec.enabled) {
        activeById.set(rec.id, rec);
      }
    }

    // Terminate removed, disabled, or updated plugins
    for (const [id, instance] of this.workers.entries()) {
      const next = activeById.get(id);
      if (
        !next ||
        next.updatedAt !== instance.record.updatedAt ||
        next.sourceCode !== instance.record.sourceCode ||
        next.approvedPermissions.join(',') !== instance.record.approvedPermissions.join(',')
      ) {
        instance.terminate();
        this.workers.delete(id);
        this.runtimeStatus.delete(id);
      }
    }

    // Drop logs for completely uninstalled plugins
    const installedIds = new Set(records.map(r => r.id));
    let removedLogs = false;
    for (const id of this.logsByPlugin.keys()) {
      if (!installedIds.has(id)) {
        this.logsByPlugin.delete(id);
        removedLogs = true;
      }
    }
    if (removedLogs) {
      for (const listener of this.logListeners) {
        listener();
      }
    }

    // Start workers for newly enabled/added plugins
    for (const [id, rec] of activeById.entries()) {
      if (this.workers.has(id)) continue;
      const instance = new SandboxedPluginWorkerInstance(rec, entry => this.appendLog(id, entry));
      this.workers.set(id, instance);
      try {
        const ready = await instance.ensureReady(DEFAULT_PLUGIN_TIMEOUT_MS);
        this.runtimeStatus.set(id, {
          pluginId: id,
          manifest: rec.manifest,
          filterIds: ready.filterIds,
          commandIds: ready.commandIds,
          panelIds: ready.panelIds,
          exporterIds: ready.exporterIds,
          status: 'ready',
        });
      } catch (err) {
        instance.terminate();
        this.workers.delete(id);
        this.runtimeStatus.set(id, {
          pluginId: id,
          manifest: rec.manifest,
          filterIds: [],
          commandIds: [],
          panelIds: [],
          exporterIds: [],
          status: 'error',
          errorMessage: err instanceof Error ? err.message : 'Error al iniciar el plugin.',
        });
      }
    }

    return new Map(this.runtimeStatus);
  }

  public async runFilter(
    pluginId: string,
    filterId: string,
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    params: Record<string, PluginParamValue>
  ): Promise<Uint8ClampedArray> {
    const instance = this.workers.get(pluginId);
    if (!instance) {
      throw new Error('El plugin no está activo o falló al iniciarse.');
    }
    return instance.runFilter(filterId, rgba, width, height, params);
  }

  public async runCommand(
    pluginId: string,
    commandId: string,
    docSnapshot: SafePluginDocumentSnapshot
  ): Promise<PluginCommandMutation[]> {
    const instance = this.workers.get(pluginId);
    if (!instance) {
      throw new Error('El plugin no está activo o falló al iniciarse.');
    }
    return instance.runCommand(commandId, docSnapshot);
  }

  public async runPanel(
    pluginId: string,
    panelId: string,
    docSnapshot: SafePluginDocumentSnapshot,
    actionId: string,
    params: Record<string, PluginParamValue>
  ): Promise<PluginPanelRunResult> {
    const instance = this.workers.get(pluginId);
    if (!instance) {
      throw new Error('El plugin no está activo o falló al iniciarse.');
    }
    return instance.runPanel(panelId, docSnapshot, actionId, params);
  }

  public async runExporter(
    pluginId: string,
    exporterId: string,
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    name: string,
    params: Record<string, PluginParamValue>,
    defaultMimeType: string,
    defaultExtension: string
  ): Promise<PluginExportResult> {
    const instance = this.workers.get(pluginId);
    if (!instance) {
      throw new Error('El plugin no está activo o falló al iniciarse.');
    }
    return instance.runExporter(
      exporterId,
      rgba,
      width,
      height,
      name,
      params,
      defaultMimeType,
      defaultExtension
    );
  }

  public disposeAll(): void {
    for (const instance of this.workers.values()) {
      instance.terminate();
    }
    this.workers.clear();
    this.runtimeStatus.clear();
  }
}
