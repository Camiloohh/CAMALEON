import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveSaveAsTarget, sanitizeProjectFileName } from './projectSave';
import { DocumentSettings } from '../types/editor';

const sampleDoc: DocumentSettings = {
  id: 'doc_1',
  name: 'Boceto Inicial',
  mode: 'hybrid',
  width: 1440,
  height: 900,
  unit: 'px',
  dpi: 150,
  backgroundColor: 'transparent',
  colorSpace: 'srgb',
};

test('sanitizeProjectFileName trims whitespace, strips illegal path characters, and defaults cleanly', () => {
  assert.equal(sanitizeProjectFileName('  Mi Proyecto  '), 'Mi Proyecto');
  assert.equal(sanitizeProjectFileName('logo:v2/final*?"<>|'), 'logo_v2_final______');
  assert.equal(sanitizeProjectFileName('   '), 'proyecto');
});

test('resolveSaveAsTarget synchronously returns updated document name and .cami download filename without mutating original', () => {
  assert.equal(resolveSaveAsTarget(sampleDoc, '   '), null);
  assert.equal(resolveSaveAsTarget(sampleDoc, 'Foto.CAMI')?.downloadFileName, 'Foto.cami');

  const resolved = resolveSaveAsTarget(sampleDoc, '  Camaleon Final: V2  ');
  assert.ok(resolved);
  assert.equal(resolved.nextDoc.name, 'Camaleon Final: V2');
  assert.equal(resolved.downloadFileName, 'Camaleon Final_ V2.cami');
  assert.equal(sampleDoc.name, 'Boceto Inicial');
});
