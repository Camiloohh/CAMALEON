import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateProjectManifest, parseCamiSemver } from './migrations';
import { validateProjectManifest } from './manifest';

test('parseCamiSemver parses valid 2-part and 3-part versions and rejects invalid input', () => {
  assert.deepEqual(parseCamiSemver('1.0'), { major: 1, minor: 0, patch: 0, raw: '1.0' });
  assert.deepEqual(parseCamiSemver('2.0.0'), { major: 2, minor: 0, patch: 0, raw: '2.0.0' });
  assert.deepEqual(parseCamiSemver('1.4.2-beta.1'), { major: 1, minor: 4, patch: 2, raw: '1.4.2-beta.1' });
  assert.throws(() => parseCamiSemver(''), /versión válida/);
  assert.throws(() => parseCamiSemver('abc'), /no válida/);
  assert.throws(() => parseCamiSemver(null), /versión válida/);
});

test('migrateProjectManifest upgrades legacy 1.x manifests without mutating original input', () => {
  const legacyV1 = {
    version: '1.0.0',
    document: {
      id: 'legacy_doc',
      name: 'Legacy Project',
      mode: 'hybrid',
      width: 128,
      height: 64,
      unit: 'px',
      backgroundColor: '#ffffff',
      colorSpace: 'display-p3',
    },
    layers: [
      {
        id: 'l1',
        name: 'Base',
        type: 'raster',
        rasterFile: 'layers/layer_l1.png',
        mask: { id: 'm1', width: 128, height: 64 },
      },
    ],
  };

  const snapshot = JSON.stringify(legacyV1);
  const result = migrateProjectManifest(legacyV1);

  assert.equal(JSON.stringify(legacyV1), snapshot, 'Input object must remain unmutated');
  assert.equal(result.sourceVersion, '1.0.0');
  assert.equal(result.targetVersion, '2.0.0');
  assert.deepEqual(result.appliedMigrations, ['1.x->2.0.0']);
  assert.equal(result.manifest.version, '2.0.0');

  const doc = result.manifest.document as Record<string, unknown>;
  assert.equal(doc.dpi, 72);
  assert.equal(doc.workingProfile, 'display-p3');
  assert.equal(doc.blendColorPolicy, 'srgb-companded');
  assert.equal(doc.colorManagementVersion, 1);

  const layers = result.manifest.layers as Array<Record<string, unknown>>;
  assert.equal(layers[0].visible, true);
  assert.equal(layers[0].locked, false);
  assert.equal(layers[0].opacity, 1);
  assert.equal(layers[0].blendMode, 'normal');
  assert.equal(layers[0].parentId, null);
  assert.equal(layers[0].rotation, 0);
  assert.equal(layers[0].scaleX, 1);
  assert.equal(layers[0].scaleY, 1);

  const mask = layers[0].mask as Record<string, unknown>;
  assert.equal(mask.enabled, true);
  assert.equal(mask.linked, true);
  assert.equal(mask.density, 100);
  assert.equal(mask.feather, 0);
  assert.equal(mask.backgroundValue, 255);

  const validated = validateProjectManifest(legacyV1);
  assert.equal(validated.version, '2.0.0');
  assert.equal(validated.document.workingProfile, 'display-p3');
});

test('migrateProjectManifest passes v2.0.0 manifests through cleanly and rejects unsupported majors', () => {
  const v2 = {
    version: '2.0.0',
    document: {
      id: 'd2',
      name: 'V2',
      mode: 'hybrid',
      width: 32,
      height: 32,
      unit: 'px',
      dpi: 150,
      backgroundColor: 'transparent',
      colorSpace: 'srgb',
    },
    layers: [],
  };
  const result = migrateProjectManifest(v2);
  assert.deepEqual(result.appliedMigrations, []);
  assert.equal(result.manifest.version, '2.0.0');
  assert.equal(result.sourceVersion, '2.0.0');

  assert.throws(() => migrateProjectManifest({ ...v2, version: '0.9.0' }), /no compatible/);
  assert.throws(() => migrateProjectManifest({ ...v2, version: '3.0.0' }), /no compatible/);
});
