/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import {
  PROJECT_STARTER_TEMPLATES,
  buildProceduralPbrTemplateBuffers,
  buildStarterTemplateDocument,
} from './starterTemplates';

test('all curated project starter templates build valid multi-layer documents', () => {
  const seen = new Set<string>();
  assert.ok(PROJECT_STARTER_TEMPLATES.length >= 5);

  for (const tpl of PROJECT_STARTER_TEMPLATES) {
    assert.equal(seen.has(tpl.id), false, `Duplicate template id: ${tpl.id}`);
    seen.add(tpl.id);

    const built = buildStarterTemplateDocument(tpl.id);
    assert.ok(built, `Failed to build template: ${tpl.id}`);
    assert.ok(built.doc.width > 0 && built.doc.height > 0);
    assert.ok(built.layers.length >= 3, `Expected at least 3 layers in ${tpl.id}`);
    assert.ok(built.layers.some(l => l.id === built.activeLayerId));
  }

  assert.equal(buildStarterTemplateDocument('does-not-exist'), null);
});

test('buildProceduralPbrTemplateBuffers generates aligned RGBA buffers for 3D preview', () => {
  const pbr = buildProceduralPbrTemplateBuffers(64);
  const expectedLen = 64 * 64 * 4;
  assert.equal(pbr.albedo.length, expectedLen);
  assert.equal(pbr.normal.length, expectedLen);
  assert.equal(pbr.roughness.length, expectedLen);
  assert.equal(pbr.height.length, expectedLen);
  // Alpha channel stays opaque
  assert.equal(pbr.albedo[3], 255);
  assert.equal(pbr.normal[3], 255);
});
