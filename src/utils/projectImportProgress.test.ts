import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyImportProgressEvent,
  completeImportProgressState,
  createInitialImportProgress,
  failImportProgressState,
  resolveImportedProjectDocumentName,
} from './projectImportProgress';

test('createInitialImportProgress and applyImportProgressEvent maintain monotonic progress and visual log statuses', () => {
  let state = createInitialImportProgress('ArteConceptual_v2.cami', 'cami');
  assert.equal(state.isOpen, true);
  assert.equal(state.fileName, 'ArteConceptual_v2.cami');
  assert.equal(state.format, 'cami');
  assert.equal(state.percent, 4);
  assert.equal(state.logs.length, 1);
  assert.equal(state.logs[0].status, 'active');

  state = applyImportProgressEvent(state, {
    stepId: 'zip-open',
    label: 'Abriendo contenedor del proyecto',
    detail: '14 archivos internos',
    percent: 12,
  });
  assert.equal(state.percent, 12);
  assert.equal(state.logs[0].status, 'done');
  assert.equal(state.logs[1].id, 'zip-open');
  assert.equal(state.logs[1].status, 'active');
  assert.equal(state.logs[1].detail, '14 archivos internos');

  // Updating the same stepId updates its detail in-place and clamps monotonic percent
  state = applyImportProgressEvent(state, {
    stepId: 'zip-open',
    label: 'Abriendo contenedor del proyecto',
    detail: 'Validado',
    percent: 8, // lower than current 12 -> clamped to 12
  });
  assert.equal(state.percent, 12);
  assert.equal(state.logs.length, 2);
  assert.equal(state.logs[1].detail, 'Validado');

  // Out-of-bounds percentage (>100) clamps to 99 before completion
  state = applyImportProgressEvent(state, {
    stepId: 'hydrate-layers',
    label: 'Hidratando capas',
    percent: 120,
  });
  assert.equal(state.percent, 99);
  assert.equal(state.logs[1].status, 'done');
  assert.equal(state.logs[2].status, 'active');

  const completed = completeImportProgressState(state, '6 capas cargadas');
  assert.equal(completed.percent, 100);
  assert.equal(completed.errorMessage, null);
  assert.equal(completed.logs.every(entry => entry.status === 'done'), true);
  assert.equal(completed.logs[completed.logs.length - 1].id, 'ready');
  assert.equal(completed.logs[completed.logs.length - 1].detail, '6 capas cargadas');
});

test('failImportProgressState marks active step as error and sets errorMessage', () => {
  let state = createInitialImportProgress('corrupt.psd', 'psd');
  state = applyImportProgressEvent(state, {
    stepId: 'psd-parse',
    label: 'Analizando capas del archivo PSD',
    percent: 25,
  });

  const failed = failImportProgressState(state, 'Cabecera PSD inválida');
  assert.equal(failed.errorMessage, 'Cabecera PSD inválida');
  assert.equal(failed.logs[0].status, 'done');
  assert.equal(failed.logs[1].status, 'error');
});

test('resolveImportedProjectDocumentName uses imported file name without extension over stale manifest name', () => {
  assert.equal(
    resolveImportedProjectDocumentName('Sin título', 'Poster_Festival_Final.cami'),
    'Poster_Festival_Final'
  );
  assert.equal(
    resolveImportedProjectDocumentName('Old Name', '  Mockup.Caja.PSD  '),
    'Mockup.Caja'
  );
  assert.equal(
    resolveImportedProjectDocumentName('Manifest Name', ''),
    'Manifest Name'
  );
  assert.equal(
    resolveImportedProjectDocumentName('', undefined),
    'Proyecto Camaleon'
  );
});
