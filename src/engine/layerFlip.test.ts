import test from 'node:test';
import assert from 'node:assert/strict';
import type { Layer } from '../types/editor';
import { TiledSurface } from './TiledSurface';
import { flipEditableLayer, flipNativeSamples, flipSurface } from './layerFlip';
import { invertSelectionWithDelta } from './selectionEngine';
import { canCopyPixels, canCutPixels } from './selectionClipboard';

for (const axis of ['flip-h', 'flip-v'] as const) {
  test(`${axis} refleja bloques parciales y admite deshacer y rehacer`, () => {
    const w = axis === 'flip-h' ? 521 : 3;
    const h = axis === 'flip-v' ? 521 : 3;
    const surface = new TiledSurface('flip', w, h);
    const red = new Uint8ClampedArray([255, 0, 0, 255]);
    const blue = new Uint8ClampedArray([0, 0, 255, 255]);
    surface.writeRect(0, 0, 1, 1, red);
    surface.writeRect(w - 1, h - 1, 1, 1, blue);
    const before = surface.readRect(0, 0, w, h);
    const delta = flipSurface(surface, axis);
    const after = surface.readRect(0, 0, w, h);
    assert.deepEqual(surface.readRect(w - 1, 0, 1, 1), axis === 'flip-h' ? red : blue);
    assert.deepEqual(surface.readRect(0, h - 1, 1, 1), axis === 'flip-v' ? red : blue);
    surface.applyDeltaBackward(delta);
    assert.deepEqual(surface.readRect(0, 0, w, h), before);
    surface.applyDeltaForward(delta);
    assert.deepEqual(surface.readRect(0, 0, w, h), after);
    flipSurface(surface, axis);
    assert.deepEqual(surface.readRect(0, 0, w, h), before);
  });
}

test('el volteo conserva las muestras nativas de 16 bits', () => {
  const samples = new Uint16Array([65534, 1, 257, 700]);
  assert.deepEqual([...flipNativeSamples(samples, 2, 2, 1, 'flip-h')], [1, 65534, 700, 257]);
  assert.deepEqual([...flipNativeSamples(samples, 2, 2, 1, 'flip-v')], [257, 700, 65534, 1]);
});

test('el volteo de un trazado refleja también sus tiradores sin mover otros objetos', () => {
  const layer = { objects: [
    { id: 'path', type: 'path', x: 10, y: 3, width: 40, height: 20, rotation: 25,
      points: [{ x: 10, y: 8, handleOut: { x: 13, y: 6 } }, { x: 50, y: 23 }] },
    { id: 'other', type: 'rect', x: 70, y: 7, width: 5, height: 5 },
  ] } as Layer;
  const flipped = flipEditableLayer(layer, 'path', 'flip-h', 100, 60);
  const [path, other] = flipped!.objects!;
  assert.equal(path.rotation, 335);
  assert.equal(path.points![0].x, 50);
  assert.deepEqual(path.points![0].handleOut, { x: 47, y: 6 });
  assert.equal(other, layer.objects![1]);
});

test('los objetos inteligentes bloqueados permiten copiar pero impiden cortar', () => {
  const layer = { type: 'smart_object', locked: false } as Layer;
  assert.equal(canCopyPixels(layer), true);
  assert.equal(canCutPixels(layer), true);
  layer.locked = true;
  assert.equal(canCopyPixels(layer), true);
  assert.equal(canCutPixels(layer), false);
});

test('la máscara de corte conserva los bloques completos y no altera la selección original', () => {
  const selection = new TiledSurface('selection', 300, 1, [255, 255, 255, 0]);
  selection.writeRect(0, 0, 256, 1, new Uint8ClampedArray(256 * 4).fill(255));
  const mask = selection.clone('mask');
  const delta = invertSelectionWithDelta(mask);
  assert.equal(mask.readRect(0, 0, 1, 1)[3], 0);
  assert.equal(mask.readRect(299, 0, 1, 1)[3], 255);
  assert.equal(selection.readRect(0, 0, 1, 1)[3], 255);
  mask.applyDeltaBackward(delta);
  assert.deepEqual(mask.readRect(0, 0, 300, 1), selection.readRect(0, 0, 300, 1));
});

test('un SVG compuesto se refleja alrededor de su viewBox y dos volteos lo restauran', () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="10 20 30 40"><path d="M10 20L40 60"/></svg>';
  const layer = { type: 'vector', svgDataUrl: 'data:image/svg+xml;utf8,' + encodeURIComponent(svg) } as Layer;
  const reflect = (target: Layer) => flipEditableLayer(target, null, 'flip-h', 500, 200)!;
  const flipped = reflect(layer);
  assert.ok(decodeURIComponent(flipped.svgDataUrl!).includes('matrix(-1 0 0 1 50 0)'));
  assert.equal(reflect(flipped).svgDataUrl, layer.svgDataUrl);
});
