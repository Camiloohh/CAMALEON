import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import JSZip from 'jszip';
import { validatePluginTarget } from '../../scripts/validate-plugin.mjs';
import { parsePluginPackageBuffer, validatePluginManifest } from './manifest';
import { STARTER_DUOTONE_MANIFEST } from './starterTemplates';

test('CLI and editor normalize the same defaults in directories, JS files and bundles', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'camaleon-plugin-'));
  try {
    for (const value of ['azul', ' azul ', 'rojo', '']) {
      const raw = structuredClone(STARTER_DUOTONE_MANIFEST);
      raw.contributes.filters![0].paramsSchema = [{
        key: 'color', type: 'select', label: 'Color',
        options: [{ value: 'azul', label: 'Azul' }], default: value,
      }];
      const editor = validatePluginManifest(raw);
      assert.equal(editor.ok, value.trim() === 'azul');
      if (editor.ok) assert.equal(editor.manifest.contributes.filters![0].paramsSchema![0].default, 'azul');

      const json = JSON.stringify(raw);
      const js = '/* @camaleon-plugin ' + json + ' */\n';
      await writeFile(join(dir, 'manifest.json'), json);
      await writeFile(join(dir, 'index.js'), js);
      const zip = new JSZip().file('manifest.json', json).file('index.js', js);
      const bytes = await zip.generateAsync({ type: 'uint8array' });
      await writeFile(join(dir, 'plugin.cplug'), bytes);
      const parsed = await parsePluginPackageBuffer('plugin.cplug', Uint8Array.from(bytes).buffer);
      assert.equal(parsed.ok, editor.ok);
      if (parsed.ok && editor.ok) assert.deepEqual(parsed.pkg.manifest, editor.manifest);

      for (const path of [dir, join(dir, 'index.js'), join(dir, 'plugin.cplug')]) {
        const result = await validatePluginTarget(path);
        assert.equal(result.ok, editor.ok);
        if (editor.ok) {
          assert.ok('manifest' in result);
          assert.deepEqual(result.manifest, editor.manifest);
        } else {
          assert.ok('error' in result);
          assert.equal(result.error, editor.error);
        }
      }
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
