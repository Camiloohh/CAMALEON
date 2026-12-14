import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInternalClipboardMarker,
  classifyDroppedFile,
  computePlacedAssetRect,
  isMatchingInternalClipboardMarker,
  isSvgMarkupString,
} from './dropAndPasteHelpers';

test('classifyDroppedFile recognizes .cami, .camaleon, .psd, .svg, raster images, and unsupported files', () => {
  assert.equal(classifyDroppedFile({ name: 'obra.cami', type: 'application/zip' }), 'project');
  assert.equal(classifyDroppedFile({ name: 'backup.CAMALEON', type: '' }), 'project');
  assert.equal(classifyDroppedFile({ name: 'mockup.psd', type: '' }), 'psd');
  assert.equal(
    classifyDroppedFile({ name: 'file.bin', type: 'image/vnd.adobe.photoshop' }),
    'psd'
  );
  assert.equal(classifyDroppedFile({ name: 'icono.svg', type: 'image/svg+xml' }), 'svg');
  assert.equal(classifyDroppedFile({ name: 'captura.png', type: 'image/png' }), 'image');
  assert.equal(classifyDroppedFile({ name: 'foto.JPG', type: '' }), 'image');
  assert.equal(classifyDroppedFile({ name: 'notas.txt', type: 'text/plain' }), 'unsupported');
});

test('isSvgMarkupString detects valid SVG root tags vs regular HTML/text', () => {
  assert.equal(isSvgMarkupString('<svg width="10" height="10"></svg>'), true);
  assert.equal(
    isSvgMarkupString('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>'),
    true
  );
  assert.equal(isSvgMarkupString('hola mundo'), false);
  assert.equal(isSvgMarkupString('<div>no es svg</div>'), false);
});

test('computePlacedAssetRect centers at document center or drop coordinates and staggers batches', () => {
  const centered = computePlacedAssetRect(200, 100, 1000, 800, null, 0);
  assert.deepEqual(centered, { x: 400, y: 350, width: 200, height: 100 });

  const dropped = computePlacedAssetRect(200, 100, 1000, 800, { x: 300, y: 250 }, 0);
  assert.deepEqual(dropped, { x: 200, y: 200, width: 200, height: 100 });

  const staggered = computePlacedAssetRect(200, 100, 1000, 800, { x: 300, y: 250 }, 2);
  assert.deepEqual(staggered, { x: 248, y: 248, width: 200, height: 100 });
});

test('computePlacedAssetRect places exact canvas-size and matching-aspect-ratio assets at (0,0) filling canvas regardless of drop point or stagger', () => {
  const exact = computePlacedAssetRect(1920, 1080, 1920, 1080, { x: 420, y: 310 }, 3);
  assert.deepEqual(exact, { x: 0, y: 0, width: 1920, height: 1080 });

  const scaledUpSameRatio = computePlacedAssetRect(960, 600, 1440, 900, { x: 150, y: 200 }, 2);
  assert.deepEqual(scaledUpSameRatio, { x: 0, y: 0, width: 1440, height: 900 });

  const scaledDownSameRatio = computePlacedAssetRect(3840, 2160, 1920, 1080, { x: 500, y: 400 }, 1);
  assert.deepEqual(scaledDownSameRatio, { x: 0, y: 0, width: 1920, height: 1080 });
});

test('internal clipboard marker strictly matches only active clip ID', () => {
  const marker = buildInternalClipboardMarker('clip_123');
  assert.equal(isMatchingInternalClipboardMarker(marker, 'clip_123'), true);
  assert.equal(isMatchingInternalClipboardMarker(`  ${marker} \n`, 'clip_123'), true);
  assert.equal(isMatchingInternalClipboardMarker(marker, 'clip_999'), false);
  assert.equal(isMatchingInternalClipboardMarker('unrelated text', 'clip_123'), false);
});

