import assert from 'node:assert/strict';
import test from 'node:test';
import { applyProfessionalFilterCpu } from '../filters/cpuFilters';
import { DEFAULT_HALFTONE, DEFAULT_MOTION_BLUR, computeSmartFiltersMaxExtentPx, normalizeFilterData } from '../filters/registry';
import type { Layer, VectorObject } from '../types/editor';
import { separateTrail, syncTrailCopies } from './layeredTrail';

const text: VectorObject = {
  id: 'title', type: 'text', x: 10, y: 30, width: 80, height: 50, opacity: 1, rotation: 0,
  fill: '#ffffff', stroke: '#555555', strokeWidth: 2, text: 'TEST',
  textPathData: 'M 0 0 L 80 0', textPathTrail: 1100, textPathLines: 9,
};
const layer: Layer = { id: 'master', type: 'text', name: 'Title', x: 0, y: 0, visible: true,
  locked: false, blendMode: 'normal', opacity: 1, objects: [text] };

test('separating the trail keeps one clean text layer and independently adjustable copies', () => {
  const stack = separateTrail([layer], text.id, 1080, 1920);
  assert.equal(stack.length, 7);
  assert.equal(text.textPathTrail, 1100);
  const master = stack.at(-1)!;
  assert.equal(master.objects![0].textPathTrail, undefined);
  assert.equal(master.objects![0].stroke, 'none');
  assert.equal(new Set(stack.map(l => l.id)).size, stack.length);
  assert.equal(computeSmartFiltersMaxExtentPx(stack[0].smartFilters), 1100);
  assert.equal(stack[3].smartFilters![0].data.type, 'halftone');
  stack[0].visible = false;
  master.objects![0].text = 'CAMI 123';
  const updated = syncTrailCopies(stack, text.id);
  assert.equal(updated[0].visible, false);
  assert.equal(updated[0].smartFilters, stack[0].smartFilters);
  assert.equal(updated[0].smartObjectData!.originalObjects![0].text, 'CAMI 123');
  assert.equal(updated[5].smartObjectData!.originalObjects![0].stroke, '#555555');
  assert.equal(updated[5].smartObjectData!.originalObjects![0].fill, 'none');
  assert.equal(updated[3], stack[3]);
  assert.equal(separateTrail([{...layer, locked: true}], text.id, 1080, 1920).length, 1);
});

test('long linear motion preserves distance and alpha in a one-sided exposure', () => {
  const f = normalizeFilterData({ ...DEFAULT_MOTION_BLUR, distance: 1054, angle: 90, directionBalance: -100 });
  assert.ok(f?.type === 'motion-blur');
  assert.equal(f.distance, 1054);
  const src = new Uint8ClampedArray(1400 * 4);
  for (let y = 100; y < 170; y++) src.set([210, 80, 15, 255], y * 4);
  const result = applyProfessionalFilterCpu(src, 1, 1400, f);
  assert.equal(result[20 * 4 + 3], 0);
  assert.ok(result[1080 * 4 + 3] > 0);
  assert.equal(result[1080 * 4], 210);
  assert.equal(result[1300 * 4 + 3], 0);
});

test('graphic pen is stable across export band boundaries', () => {
  const f = normalizeFilterData({ ...DEFAULT_HALFTONE, mode: 'pen', angle: -45 });
  assert.ok(f?.type === 'halftone' && f.mode === 'pen');
  const src = new Uint8ClampedArray(32 * 32 * 4).fill(128);
  const full = applyProfessionalFilterCpu(src, 32, 32, f);
  const band = applyProfessionalFilterCpu(src.slice(2048), 32, 16, f,
    { docWidth: 32, docHeight: 32, offsetX: 0, offsetY: 16, scaleX: 1, scaleY: 1 });
  assert.deepEqual(band, full.slice(2048));
});
