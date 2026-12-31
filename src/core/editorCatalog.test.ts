import assert from 'node:assert/strict';
import test from 'node:test';
import { CommandRegistry, dispatchAutomationMessage } from './commandRegistry';
import { getEditorCatalog, registerEditorCommands } from './editorCatalog';
import type { EditorHandlers } from './editorCatalog';
import { validateCatalog, validateChanges } from './catalogValidation';

test('catalog.get exposes exactly the built-in commands and never invokes editing handlers', async () => {
  const registry = new CommandRegistry();
  const called: string[] = [];
  const spy = (id: keyof EditorHandlers) => () => called.push(id);
  const handlers: EditorHandlers = {
    'files.create': spy('files.create'),
    'files.png': spy('files.png'),
    'files.asset': spy('files.asset'),
    'files.save': spy('files.save'),
    'panel.closeMenu': spy('panel.closeMenu'),
    'plugin.run': spy('plugin.run'),
    'files.importPng': spy('files.importPng'),
    'files.atlas': spy('files.atlas'),
    'selection.ai': spy('selection.ai'),
    'files.recovery': spy('files.recovery'),
    'files.open': spy('files.open'),
    'files.copy': spy('files.copy'),
    'recipe.start': spy('recipe.start'),
    'recipe.stop': spy('recipe.stop'),
    'recipe.play': spy('recipe.play'),
    'review.preview': spy('review.preview'),
    'review.capture': spy('review.capture'),
    'review.compare': spy('review.compare'),

    'app.openExport': spy('app.openExport'),
    'app.openCameraRaw': spy('app.openCameraRaw'),
    'app.openMacros': spy('app.openMacros'),
    'app.openPbr3dPreview': spy('app.openPbr3dPreview'),
    'app.openSettings': spy('app.openSettings'),
    'smartFilter.remove': spy('smartFilter.remove'),
    'smartFilter.clear': spy('smartFilter.clear'),
    'smartFilter.copyTo': spy('smartFilter.copyTo'),
    'smartFilter.select': spy('smartFilter.select'),
    'smartFilter.duplicate': spy('smartFilter.duplicate'),
    'smartFilter.move': spy('smartFilter.move'),
    'smartFilter.visibility': spy('smartFilter.visibility'),
    'smartFilter.stackVisibility': spy('smartFilter.stackVisibility'),
    'smartFilter.collapse': spy('smartFilter.collapse'),
    'mask.copy': spy('mask.copy'),
    'mask.paste': spy('mask.paste'),
    'mask.copyTo': spy('mask.copyTo'),
    'mask.requestApply': spy('mask.requestApply'),
    'mask.invert': spy('mask.invert'),
    'mask.reset': spy('mask.reset'),
    'mask.delete': spy('mask.delete'),
    'mask.view': spy('mask.view'),
    'effects.preview': spy('effects.preview'),
    'effects.resolve': spy('effects.resolve'),
    'effects.action': spy('effects.action'),
    'panel.layers': spy('panel.layers'),
    'panel.styles': spy('panel.styles'),
    'panel.gradient': spy('panel.gradient'),
    'panel.history': spy('panel.history'),
    'panel.inspect': spy('panel.inspect'),
    'editing.document': spy('editing.document'),
    'editing.pixels': spy('editing.pixels'),
    'editing.layers': spy('editing.layers'),
    'editing.options': spy('editing.options'),
    'editing.open': spy('editing.open'),
    'advanced.open': spy('advanced.open'),
    'advanced.status': spy('advanced.status'),
    'canvas.workspace': spy('canvas.workspace'),
    'canvas.configure': spy('canvas.configure'),
    'canvas.gesture': spy('canvas.gesture'),
    'canvas.action': spy('canvas.action'),
    'canvas.view': spy('canvas.view'),
    'canvas.transform': spy('canvas.transform'),
    'doc.inspect': spy('doc.inspect'),
    'doc.thumbnail': spy('doc.thumbnail'),
    'ui.inventory': spy('ui.inventory'),
    'doc.getInfo': spy('doc.getInfo'),
    'layer.select': spy('layer.select'),
    'layer.duplicate': spy('layer.duplicate'),
    'layer.rename': spy('layer.rename'),
    'layer.opacity': spy('layer.opacity'),
    'layer.visibility': spy('layer.visibility'),
    'layer.group': spy('layer.group'),
    'operations.list': spy('operations.list'),
    'operations.cancel': spy('operations.cancel'),
    'history.undo': spy('history.undo'),
    'history.redo': spy('history.redo'),
  };
  const dispose = registerEditorCommands(registry, handlers);
  await assert.rejects(registry.execute('doc.inspect', { tabId: 'other' }), /desconocido/);
  await assert.rejects(registry.execute('doc.thumbnail', { surfaceId: 'other' }), /desconocido/);
  await assert.rejects(registry.execute('doc.thumbnail', { layerId: 3 }));
  const response = await dispatchAutomationMessage(registry, {
    source: 'camaleon-automation', action: 'execute-command', commandId: 'catalog.get', requestId: 'list',
  });
  assert.equal(response?.ok, true);
  assert.deepEqual(response?.result, getEditorCatalog());
  assert.deepEqual(called, []);
  const catalog = getEditorCatalog();
  assert.deepEqual(registry.list().map(c => c.id).sort(), catalog.commands.map(c => c.id).sort());
  for (const entry of catalog.commands) {
    const manifest = registry.toToolManifest().find(c => c.name === entry.id)!;
    assert.deepEqual(manifest.inputSchema.properties, entry.paramsSchema);
    await registry.execute(entry.example.commandId, entry.example.params);
  }
  assert.deepEqual(called, catalog.commands.filter(c => c.id !== 'catalog.get').map(c => c.id));
  for (const ui of catalog.ui) assert.equal(registry.has(ui.id), false);
  await assert.rejects(registry.execute('tool.text'), /no registrado/);
  dispose();
  assert.equal(registry.list().length, 0);
});

test('catalog rejects duplicate identifiers, missing documentation and omitted filters', () => {
  const catalog = getEditorCatalog();
  validateCatalog(catalog);
  assert.throws(() => validateCatalog({ ...catalog, ui: [...catalog.ui, catalog.ui[0]] }), /duplicado/);
  assert.throws(() => validateCatalog({ ...catalog, ui: catalog.ui.filter(c => c.id !== 'filter.glass') }), /sin guía/);
  catalog.ui[0].verify = ' ';
  assert.throws(() => validateCatalog(catalog), /incompleta/);
  validateCatalog(getEditorCatalog());
});

test('every changed file requires a new note and a feature needs a known ID', () => {
  const ids = validateCatalog(getEditorCatalog());
  const files = ['src/App.tsx', 'src/core/editorCatalog.ts'];
  const note = { kind: 'feature' as const, files, capabilities: ['catalog.get'],
    change: 'Consultar el catálogo desde la sesión.', verification: 'Contrastar con el manifiesto activo.' };
  validateChanges(files, [note], ids);
  assert.throws(() => validateChanges(files, [], ids), /Falta una nota/);
  assert.throws(() => validateChanges([...files, 'extra.ts'], [note], ids), /extra.ts/);
  assert.throws(() => validateChanges(files, [{ ...note, capabilities: [] }], ids), /Nota inválida/);
  assert.throws(() => validateChanges(files, [{ ...note, capabilities: ['inventado'] }], ids), /ausente/);
});

test('el catálogo exige un ámbito MCP único y variantes válidas',()=>{
  const catalog=getEditorCatalog();
  const local=catalog.mcp.localReasons;
  delete local['recipe.start'];
  assert.throws(()=>validateCatalog(catalog),/Falta clasificar/);
  local['recipe.start']='La grabación se inicia en local.';
  local['doc.inspect']='Ámbito duplicado';
  assert.throws(()=>validateCatalog(catalog),/duplicado/);
  delete local['doc.inspect'];
  catalog.mcp.actions['canvas.action']=['unknown'];
  assert.throws(()=>validateCatalog(catalog),/Variante MCP/);
});
