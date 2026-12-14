/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  extractManifestFromJsComment,
  isValidSafeZipEntryPath,
  parsePluginPackageBuffer,
  resolveFilterParams,
  validatePluginManifest,
  validatePluginSourceUrl,
} from './manifest';
import {
  CAMALEON_PLUGIN_SDK_DTS,
  createStarterPluginPackage,
  createStarterStudioPackPackage,
  STARTER_DUOTONE_MANIFEST,
  STARTER_DUOTONE_SOURCE,
  STARTER_STUDIO_PACK_MANIFEST,
  STARTER_STUDIO_PACK_SOURCE,
} from './starterTemplates';

test('validatePluginManifest accepts starter v1 and studio pack v2 manifests', () => {
  const res1 = validatePluginManifest(STARTER_DUOTONE_MANIFEST);
  assert.equal(res1.ok, true);
  if (res1.ok) {
    assert.equal(res1.manifest.id, 'camaleon-starter-duotone');
    assert.equal(res1.manifest.contributes.filters?.length, 2);
    assert.equal(res1.manifest.contributes.commands?.length, 1);
  }

  const res2 = validatePluginManifest(STARTER_STUDIO_PACK_MANIFEST);
  assert.equal(res2.ok, true);
  if (res2.ok) {
    assert.equal(res2.manifest.apiVersion, 2);
    assert.equal(res2.manifest.contributes.panels?.length, 1);
    assert.equal(res2.manifest.contributes.exporters?.length, 2);
  }
});

test('validatePluginManifest rejects unsafe IDs, invalid apiVersion, invalid exporter extension, and traversal entries', () => {
  const badId = validatePluginManifest({ ...STARTER_DUOTONE_MANIFEST, id: 'Bad Plugin!' });
  assert.equal(badId.ok, false);

  const badApi = validatePluginManifest({ ...STARTER_DUOTONE_MANIFEST, apiVersion: 99 });
  assert.equal(badApi.ok, false);

  const badPerm = validatePluginManifest({
    ...STARTER_DUOTONE_MANIFEST,
    permissions: ['pixels:read', 'dom:root' as never],
  });
  assert.equal(badPerm.ok, false);

  const badEntry = validatePluginManifest({
    ...STARTER_DUOTONE_MANIFEST,
    entry: '../escape.js',
  });
  assert.equal(badEntry.ok, false);

  const badExporterExt = validatePluginManifest({
    ...STARTER_STUDIO_PACK_MANIFEST,
    contributes: {
      exporters: [
        {
          id: 'bad-ext',
          name: 'Bad',
          shortLabel: 'BAD',
          extension: '../exe',
          mimeType: 'application/octet-stream',
        },
      ],
    },
  });
  assert.equal(badExporterExt.ok, false);

  const emptyContrib = validatePluginManifest({
    ...STARTER_DUOTONE_MANIFEST,
    contributes: {},
  });
  assert.equal(emptyContrib.ok, false);
});

test('validatePluginSourceUrl enforces HTTPS and rejects localhost, private IPs, credentials, and bad extensions', () => {
  const okUrl = validatePluginSourceUrl('https://cdn.example.org/plugins/palette-pack.cplug');
  assert.equal(okUrl.ok, true);
  if (okUrl.ok) {
    assert.equal(okUrl.suggestedFileName, 'palette-pack.cplug');
  }

  assert.equal(validatePluginSourceUrl('http://cdn.example.org/plugin.zip').ok, false);
  assert.equal(validatePluginSourceUrl('javascript:alert(1)').ok, false);
  assert.equal(validatePluginSourceUrl('https://localhost:3000/plugin.js').ok, false);
  assert.equal(validatePluginSourceUrl('https://127.0.0.1/plugin.zip').ok, false);
  assert.equal(validatePluginSourceUrl('https://192.168.1.25/plugin.zip').ok, false);
  assert.equal(validatePluginSourceUrl('https://user:pass@cdn.example.org/plugin.js').ok, false);
  assert.equal(validatePluginSourceUrl('https://cdn.example.org/plugin.exe').ok, false);
});

test('isValidSafeZipEntryPath rejects path traversal, drive/protocol prefixes, and null bytes', () => {
  assert.equal(isValidSafeZipEntryPath('index.js'), true);
  assert.equal(isValidSafeZipEntryPath('src/filter.js'), true);
  assert.equal(isValidSafeZipEntryPath('../evil.js'), false);
  assert.equal(isValidSafeZipEntryPath('/etc/passwd'), false);
  assert.equal(isValidSafeZipEntryPath('a\\b.js'), false);
  assert.equal(isValidSafeZipEntryPath('http://evil.com/a.js'), false);
  assert.equal(isValidSafeZipEntryPath('index.js\0.txt'), false);
});

test('resolveFilterParams clamps numeric values, validates colors/selects, and applies defaults', () => {
  const schema = STARTER_DUOTONE_MANIFEST.contributes.filters![0].paramsSchema;
  const resolved = resolveFilterParams(schema, {
    shadowColor: 'not-a-color',
    highlightColor: '#AABBCC',
    intensity: 999,
    mode: 'invalid-option',
    preserveAlpha: false,
  });

  assert.equal(resolved.shadowColor, '#141e38');
  assert.equal(resolved.highlightColor, '#aabbcc');
  assert.equal(resolved.intensity, 100);
  assert.equal(resolved.mode, 'luma');
  assert.equal(resolved.preserveAlpha, false);
});

test('extractManifestFromJsComment & parsePluginPackageBuffer support standalone .js and .cplug/.zip bundles', async () => {
  const extracted = extractManifestFromJsComment(STARTER_STUDIO_PACK_SOURCE);
  assert.ok(extracted);

  const jsBytes = new TextEncoder().encode(STARTER_DUOTONE_SOURCE).buffer;
  const jsParsed = await parsePluginPackageBuffer('starter.js', jsBytes);
  assert.equal(jsParsed.ok, true);
  if (jsParsed.ok) {
    assert.equal(jsParsed.pkg.sourceKind, 'file-js');
    assert.equal(jsParsed.pkg.manifest.id, 'camaleon-starter-duotone');
  }

  const zip = new JSZip();
  zip.file('manifest.json', JSON.stringify(STARTER_STUDIO_PACK_MANIFEST));
  zip.file('index.js', STARTER_STUDIO_PACK_SOURCE);
  const zipArrayBuffer = await zip.generateAsync({ type: 'arraybuffer' });

  const zipParsed = await parsePluginPackageBuffer('studio-pack.cplug', zipArrayBuffer);
  assert.equal(zipParsed.ok, true);
  if (zipParsed.ok) {
    assert.equal(zipParsed.pkg.sourceKind, 'bundle-zip');
    assert.equal(zipParsed.pkg.manifest.name, STARTER_STUDIO_PACK_MANIFEST.name);
  }

  const evilZip = new JSZip();
  evilZip.file('manifest.json', JSON.stringify(STARTER_DUOTONE_MANIFEST));
  evilZip.file('../escape.js', 'console.log(1)');
  const evilBuf = await evilZip.generateAsync({ type: 'arraybuffer' });
  const evilParsed = await parsePluginPackageBuffer('evil.zip', evilBuf);
  assert.equal(evilParsed.ok, false);
});

test('starter packages and SDK d.ts declarations are valid', () => {
  const starter1 = createStarterPluginPackage();
  const starter2 = createStarterStudioPackPackage();
  assert.equal(starter1.sourceKind, 'starter-sdk');
  assert.equal(starter2.sourceKind, 'starter-sdk');
  assert.equal(validatePluginManifest(starter1.manifest).ok, true);
  assert.equal(validatePluginManifest(starter2.manifest).ok, true);
  assert.match(CAMALEON_PLUGIN_SDK_DTS, /registerPanel/);
  assert.match(CAMALEON_PLUGIN_SDK_DTS, /registerExporter/);
});
