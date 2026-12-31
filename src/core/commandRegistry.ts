/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type CommandCategory =
  | 'file'
  | 'edit'
  | 'image'
  | 'layer'
  | 'selection'
  | 'filter'
  | 'view'
  | 'macro'
  | 'plugin'
  | 'automation';

export interface CommandParamSchema {
  type: 'string' | 'number' | 'boolean' | 'object' | 'array';
  description?: string;
  required?: boolean;
  enum?: ReadonlyArray<string | number | boolean>;
  minimum?: number;
  maximum?: number;
  default?: unknown;
}

export interface CommandDefinition<TParams = Record<string, unknown>, TResult = unknown> {
  localOnly?: boolean;
  id: string;
  title: string;
  category: CommandCategory;
  description?: string;
  shortcut?: string;
  paramsSchema?: Record<string, CommandParamSchema>;
  tags?: string[];
  execute: (params: TParams) => TResult | Promise<TResult>;
}

export interface CommandToolManifestEntry {
  name: string;
  title: string;
  category: CommandCategory;
  description: string;
  shortcut?: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, CommandParamSchema>;
    required: string[];
  };
}

export interface AutomationRequestMessage {
  source: 'camaleon-automation';
  requestId: string;
  action: 'list-commands' | 'execute-command' | 'get-manifest';
  commandId?: string;
  params?: Record<string, unknown>;
}

export interface AutomationResponseMessage {
  source: 'camaleon-automation-response';
  requestId: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

export type CommandListener = (event: {
  commandId: string;
  params: Record<string, unknown>;
  ok: boolean;
  durationMs: number;
  error?: string;
}) => void;

const COMMAND_ID_RE = /^[a-z0-9][a-z0-9._:-]{1,127}$/i;

export class CommandRegistry {
  private readonly commands = new Map<string, CommandDefinition<any, any>>();
  private readonly listeners = new Set<CommandListener>();

  register<TParams = Record<string, unknown>, TResult = unknown>(
    def: CommandDefinition<TParams, TResult>
  ): () => void {
    const id = def.id.trim();
    if (!COMMAND_ID_RE.test(id)) {
      throw new Error(`Invalid command id "${def.id}".`);
    }
    this.commands.set(id, { ...def, id });
    return () => {
      const current = this.commands.get(id);
      if (current?.execute === def.execute) {
        this.commands.delete(id);
      }
    };
  }

  unregister(id: string): boolean {
    return this.commands.delete(id);
  }

  has(id: string): boolean {
    return this.commands.has(id);
  }

  get(id: string): CommandDefinition | undefined {
    return this.commands.get(id);
  }

  list(): CommandDefinition[] {
    return Array.from(this.commands.values()).sort((a, b) => a.id.localeCompare(b.id));
  }

  listByCategory(category: CommandCategory): CommandDefinition[] {
    return this.list().filter(c => c.category === category);
  }

  onExecute(listener: CommandListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // Validate the entire remote recipe before dispatching the first transaction.
  checkParams(id:string,params:Record<string,unknown>) {
    const cmd=this.commands.get(id);
    if (!cmd) throw Error('UNKNOWN_COMMAND');
    this.validateParams(cmd,params);
  }

  async execute<TResult = unknown>(
    id: string,
    params: Record<string, unknown> = {}
  ): Promise<TResult> {
    const cmd = this.commands.get(id);
    if (!cmd) {
      throw new Error(`Comando no registrado: "${id}".`);
    }

    const validatedParams = this.validateParams(cmd, params);
    const start = Date.now();
    try {
      const result = (await cmd.execute(validatedParams)) as TResult;
      this.emit({
        commandId: id,
        params: cmd.localOnly ? {} : validatedParams,
        ok: true,
        durationMs: Math.max(0, Date.now() - start),
      });
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.emit({
        commandId: id,
        params: cmd.localOnly ? {} : validatedParams,
        ok: false,
        durationMs: Math.max(0, Date.now() - start),
        error: message,
      });
      throw err;
    }
  }

  toToolManifest(): CommandToolManifestEntry[] {
    return this.list().map(cmd => {
      const properties: Record<string, CommandParamSchema> = {};
      const required: string[] = [];
      if (cmd.paramsSchema) {
        for (const [key, schema] of Object.entries(cmd.paramsSchema)) {
          properties[key] = schema;
          if (schema.required) required.push(key);
        }
      }
      return {
        name: cmd.id,
        title: cmd.title,
        category: cmd.category,
        description: cmd.description || cmd.title,
        shortcut: cmd.shortcut,
        inputSchema: {
          type: 'object',
          properties,
          required,
        },
      };
    });
  }

  private validateParams(
    cmd: CommandDefinition,
    raw: Record<string, unknown>
  ): Record<string, unknown> {
    if (cmd.localOnly && Object.keys(raw).some(k => !Object.hasOwn(cmd.paramsSchema ?? {}, k))) {
      throw Error('Parámetro desconocido para ' + cmd.id);
    }
    if (!cmd.paramsSchema) return { ...raw };
    const next: Record<string, unknown> = { ...raw };
    for (const [key, schema] of Object.entries(cmd.paramsSchema)) {
      if (next[key] === undefined && schema.default !== undefined) {
        next[key] = schema.default;
      }
      const value = next[key];
      if (value === undefined) {
        if (schema.required) {
          throw new Error(`Falta el parámetro requerido "${key}" para "${cmd.id}".`);
        }
        continue;
      }
      if (schema.type === 'array') {
        if (!Array.isArray(value)) {
          throw new Error(`El parámetro "${key}" debe ser un arreglo.`);
        }
      } else if (schema.type === 'object') {
        if (typeof value !== 'object' || value === null || Array.isArray(value)) {
          throw new Error(`El parámetro "${key}" debe ser un objeto.`);
        }
      } else if (typeof value !== schema.type) {
        throw new Error(`El parámetro "${key}" debe ser de tipo ${schema.type}.`);
      }
      if (schema.type === 'number' && typeof value === 'number') {
        if (!Number.isFinite(value)) {
          throw new Error(`El parámetro "${key}" debe ser un número finito.`);
        }
        if (schema.minimum !== undefined && value < schema.minimum) {
          throw new Error(`El parámetro "${key}" debe ser >= ${schema.minimum}.`);
        }
        if (schema.maximum !== undefined && value > schema.maximum) {
          throw new Error(`El parámetro "${key}" debe ser <= ${schema.maximum}.`);
        }
      }
      if (schema.enum && !schema.enum.includes(value as string | number | boolean)) {
        throw new Error(`El parámetro "${key}" tiene un valor no permitido.`);
      }
    }
    return next;
  }

  private emit(event: {
    commandId: string;
    params: Record<string, unknown>;
    ok: boolean;
    durationMs: number;
    error?: string;
  }) {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}

export const editorCommandRegistry = new CommandRegistry();

export async function dispatchAutomationMessage(
  registry: CommandRegistry,
  payload: unknown
): Promise<AutomationResponseMessage | null> {
  if (typeof payload !== 'object' || payload === null) return null;
  const msg = payload as Partial<AutomationRequestMessage>;
  if (msg.source !== 'camaleon-automation' || typeof msg.requestId !== 'string') {
    return null;
  }
  try {
    if (msg.action === 'list-commands') {
      return {
        source: 'camaleon-automation-response',
        requestId: msg.requestId,
        ok: true,
        result: registry.list().map(c => ({
          id: c.id,
          title: c.title,
          category: c.category,
          shortcut: c.shortcut,
        })),
      };
    }
    if (msg.action === 'get-manifest') {
      return {
        source: 'camaleon-automation-response',
        requestId: msg.requestId,
        ok: true,
        result: registry.toToolManifest(),
      };
    }
    if (msg.action === 'execute-command') {
      if (typeof msg.commandId !== 'string' || !msg.commandId.trim()) {
        throw new Error('commandId inválido.');
      }
      const result = await registry.execute(msg.commandId, msg.params ?? {});
      return {
        source: 'camaleon-automation-response',
        requestId: msg.requestId,
        ok: true,
        result,
      };
    }
    throw new Error(`Acción de automatización desconocida: "${String(msg.action)}".`);
  } catch (err) {
    return {
      source: 'camaleon-automation-response',
      requestId: msg.requestId,
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export interface AutomationBridgeOptions {
  allowedOrigins?: string[];
}

export function attachWindowAutomationBridge(
  registry: CommandRegistry = editorCommandRegistry,
  options: AutomationBridgeOptions = {}
): () => void {
  if (typeof window === 'undefined') return () => {};
  const allowed = new Set<string>(
    options.allowedOrigins && options.allowedOrigins.length > 0
      ? options.allowedOrigins
      : [window.location.origin]
  );

  const api = {
    listCommands: () =>
      registry.list().map(c => ({
        id: c.id,
        title: c.title,
        category: c.category,
        shortcut: c.shortcut,
      })),
    getManifest: () => registry.toToolManifest(),
    execute: (id: string, params?: Record<string, unknown>) => registry.execute(id, params),
  };

  (window as unknown as Record<string, unknown>).__CAMALEON_COMMANDS__ = api;

  const onMessage = async (event: MessageEvent) => {
    if (event.origin !== window.location.origin && !allowed.has(event.origin)) {
      return;
    }
    if (event.source !== window && registry.get(event.data?.commandId)?.localOnly) return;
    const response = await dispatchAutomationMessage(registry, event.data);
    if (!response) return;
    const target = event.source as Window | null;
    if (target && typeof target.postMessage === 'function') {
      target.postMessage(response, event.origin || window.location.origin);
    }
  };

  window.addEventListener('message', onMessage);
  return () => {
    window.removeEventListener('message', onMessage);
    const win = window as unknown as Record<string, unknown>;
    if (win.__CAMALEON_COMMANDS__ === api) {
      delete win.__CAMALEON_COMMANDS__;
    }
  };
}
