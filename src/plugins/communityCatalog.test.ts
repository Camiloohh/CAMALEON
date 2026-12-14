/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  COMMUNITY_PLUGIN_CATALOG,
  createCatalogPluginPackage,
} from './communityCatalog';
import { parsePluginPackageBuffer, validatePluginManifest } from './manifest';
import { createPluginCplugBlob } from './starterTemplates';

test('all open-source catalog plugins have valid unique manifests and parseable .cplug archives', async () => {
  const seenIds = new Set<string>();
  assert.ok(COMMUNITY_PLUGIN_CATALOG.length >= 4);

  for (const entry of COMMUNITY_PLUGIN_CATALOG) {
    assert.equal(seenIds.has(entry.id), false, `Duplicate catalog plugin id: ${entry.id}`);
    seenIds.add(entry.id);

    const validated = validatePluginManifest(entry.manifest);
    assert.equal(validated.ok, true, `Invalid manifest for ${entry.id}`);

    const pkg = createCatalogPluginPackage(entry.id);
    assert.ok(pkg, `Missing package builder for ${entry.id}`);

    const blob = await createPluginCplugBlob(entry.manifest, entry.sourceCode);
    const buffer = await blob.arrayBuffer();
    const parsed = await parsePluginPackageBuffer(pkg.sourceFileName, buffer);
    assert.equal(parsed.ok, true, `Failed to parse generated .cplug for ${entry.id}`);
    if (parsed.ok) {
      assert.equal(parsed.pkg.manifest.id, entry.manifest.id);
      assert.equal(parsed.pkg.manifest.version, entry.manifest.version);
    }
  }
});

test('examples/plugins directories stay aligned with built-in community catalog entries', () => {
  for (const entry of COMMUNITY_PLUGIN_CATALOG) {
    if (!entry.examplePath) continue;
    const baseDir = resolve(process.cwd(), entry.examplePath);
    const diskManifest = JSON.parse(readFileSync(resolve(baseDir, 'manifest.json'), 'utf8'));
    const diskSource = readFileSync(resolve(baseDir, diskManifest.entry), 'utf8');

    assert.deepEqual(diskManifest, entry.manifest, `${entry.id} manifest mismatch`);
    assert.equal(diskSource.trim(), entry.sourceCode.trim(), `${entry.id} sourceCode mismatch`);
  }
});
