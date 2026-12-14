import test from 'node:test';
import assert from 'node:assert/strict';
import {
  deriveNewDocumentConfigFromImage,
  fitImageDimensionsToDocumentLimits,
  resolveCleanProjectNameFromFileName,
  resolveWorkingColorSpaceFromImageMeta,
} from './newDocumentFromImage';

test('resolveCleanProjectNameFromFileName strips extension and trims fallback', () => {
  assert.equal(resolveCleanProjectNameFromFileName('Foto_Verano.2026.png'), 'Foto_Verano.2026');
  assert.equal(resolveCleanProjectNameFromFileName('  Retrato.jpg '), 'Retrato');
  assert.equal(resolveCleanProjectNameFromFileName('.png'), 'Sin Título-1');
  assert.equal(resolveCleanProjectNameFromFileName(''), 'Sin Título-1');
});

test('fitImageDimensionsToDocumentLimits keeps standard pixels exact and scales oversized dimensions proportionally', () => {
  assert.deepEqual(fitImageDimensionsToDocumentLimits(1920, 1080), { width: 1920, height: 1080 });
  assert.deepEqual(fitImageDimensionsToDocumentLimits(1080, 1920), { width: 1080, height: 1920 });
  assert.deepEqual(fitImageDimensionsToDocumentLimits(12000, 8000), { width: 10000, height: 6667 });
});

test('resolveWorkingColorSpaceFromImageMeta selects display-p3 for wide gamut profiles and srgb otherwise', () => {
  assert.equal(
    resolveWorkingColorSpaceFromImageMeta({ detectedSpace: 'display-p3', isWideGamut: true }, 'display-p3'),
    'display-p3'
  );
  assert.equal(
    resolveWorkingColorSpaceFromImageMeta({ detectedSpace: 'adobe-rgb', isWideGamut: true }, 'adobe-rgb'),
    'display-p3'
  );
  assert.equal(
    resolveWorkingColorSpaceFromImageMeta({ detectedSpace: 'srgb', isWideGamut: false }, 'srgb'),
    'srgb'
  );
  assert.equal(
    resolveWorkingColorSpaceFromImageMeta({ detectedSpace: 'untagged', isWideGamut: false }, 'srgb'),
    'srgb'
  );
});

test('deriveNewDocumentConfigFromImage computes pixel dims, portrait/landscape orientation, name, px unit, color profile, and transparent base', () => {
  const portrait = deriveNewDocumentConfigFromImage({
    fileName: 'modelo-p3.webp',
    width: 1200,
    height: 1800,
    metadata: { detectedSpace: 'display-p3', isWideGamut: true },
    detectedSourceProfileId: 'display-p3',
  });
  assert.deepEqual(portrait, {
    name: 'modelo-p3',
    width: 1200,
    height: 1800,
    orientation: 'portrait',
    unit: 'px',
    colorSpace: 'display-p3',
    backgroundColor: 'transparent',
  });

  const landscape = deriveNewDocumentConfigFromImage({
    fileName: 'banner-web.jpg',
    width: 2560,
    height: 1440,
    metadata: { detectedSpace: 'srgb', isWideGamut: false },
    detectedSourceProfileId: 'srgb',
  });
  assert.deepEqual(landscape, {
    name: 'banner-web',
    width: 2560,
    height: 1440,
    orientation: 'landscape',
    unit: 'px',
    colorSpace: 'srgb',
    backgroundColor: 'transparent',
  });
});
