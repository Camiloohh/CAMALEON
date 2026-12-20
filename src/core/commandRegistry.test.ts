/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { CommandRegistry, dispatchAutomationMessage } from './commandRegistry';

test('CommandRegistry registers, validates params, executes, and notifies listeners', async () => {
  const registry = new CommandRegistry();
  const events: Array<{ id: string; ok: boolean }> = [];
  registry.onExecute(ev => events.push({ id: ev.commandId, ok: ev.ok }));

  const unregister = registry.register({
    id: 'layer.setOpacity',
    title: 'Definir opacidad de capa',
    category: 'layer',
    shortcut: 'O',
    paramsSchema: {
      opacity: { type: 'number', required: true, minimum: 0, maximum: 1 },
      label: { type: 'string', default: 'Capa' },
    },
    execute: (params: { opacity: number; label: string }) => ({
      applied: params.opacity,
      label: params.label,
    }),
  });

  const result = await registry.execute<{ applied: number; label: string }>('layer.setOpacity', {
    opacity: 0.75,
  });
  assert.deepEqual(result, { applied: 0.75, label: 'Capa' });
  assert.deepEqual(events, [{ id: 'layer.setOpacity', ok: true }]);

  await assert.rejects(() => registry.execute('layer.setOpacity', { opacity: 2 }), /<= 1/);
  await assert.rejects(() => registry.execute('layer.setOpacity', {}), /requerido/);

  const manifest = registry.toToolManifest();
  assert.equal(manifest.length, 1);
  assert.equal(manifest[0].name, 'layer.setOpacity');
  assert.deepEqual(manifest[0].inputSchema.required, ['opacity']);

  unregister();
  assert.equal(registry.has('layer.setOpacity'), false);
});

test('dispatchAutomationMessage handles list, manifest, execute, and ignores unrelated messages', async () => {
  const registry = new CommandRegistry();
  registry.register({
    id: 'doc.ping',
    title: 'Ping',
    category: 'automation',
    execute: (p: { value?: string }) => ({ pong: p.value ?? 'ok' }),
  });

  assert.equal(await dispatchAutomationMessage(registry, { type: 'other' }), null);

  const listRes = await dispatchAutomationMessage(registry, {
    source: 'camaleon-automation',
    requestId: 'r1',
    action: 'list-commands',
  });
  assert.ok(listRes);
  assert.equal(listRes.ok, true);
  assert.equal((listRes.result as Array<{ id: string }>)[0].id, 'doc.ping');

  const execRes = await dispatchAutomationMessage(registry, {
    source: 'camaleon-automation',
    requestId: 'r2',
    action: 'execute-command',
    commandId: 'doc.ping',
    params: { value: 'hola' },
  });
  assert.deepEqual(execRes, {
    source: 'camaleon-automation-response',
    requestId: 'r2',
    ok: true,
    result: { pong: 'hola' },
  });

  const errRes = await dispatchAutomationMessage(registry, {
    source: 'camaleon-automation',
    requestId: 'r3',
    action: 'execute-command',
    commandId: 'doc.missing',
  });
  assert.equal(errRes?.ok, false);
});
