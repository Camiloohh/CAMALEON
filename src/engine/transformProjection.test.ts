import test from 'node:test';
import assert from 'node:assert/strict';
import type { FreeTransformState, LayerMask } from '../types/editor';
import { containsPoint, geometryFromQuad, resizeTransform, rotateTransform, validQuad } from '../utils/freeTransformGeometry';
import { getDefaultQuadCorners, isNonRectangularQuad, warpRgbaByHomography, type QuadCorners } from '../utils/perspectiveTransform';
import { TiledSurface } from './TiledSurface';
import { projectSurface } from './transformProjection';
import { expandSelectionTarget } from './selectionOps';

const ft: FreeTransformState = {
  active: true, targetId: 'photo', targetType: 'layer',
  origX: 0, origY: 0, origW: 10, origH: 6, origRotation: 0,
  x: 0, y: 0, width: 10, height: 6, rotation: 0,
};

test('el marco girado conserva el ángulo, las dimensiones y su zona de arrastre', () => {
  const q = getDefaultQuadCorners(0, 0, 10, 6, 45);
  const box = geometryFromQuad(q);
  assert.ok(Math.abs(box.rotation - 45) < 1e-8);
  assert.ok(Math.abs(box.width - 10) < 1e-8);
  assert.equal(containsPoint(box, {x: 0, y: 5}), false);
  assert.equal(containsPoint(box, {x: 5, y: 3}), true);
  assert.equal(validQuad([q[0],q[2],q[1],q[3]]), false);
  assert.equal(validQuad([q[0],q[0],q[2],q[3]]), false);
});

test('un sesgo de un píxel no se pierde en una foto grande', () => {
  const q = getDefaultQuadCorners(0,0,4096,2048);
  q[0].x++;
  q[1].x++;
  assert.ok(isNonRectangularQuad(q));
  const resized = resizeTransform({...ft, ...geometryFromQuad(q), lockAspectRatio: true}, 'width', 2048);
  assert.equal(resized.height,1024);
  assert.ok(resized.quadCorners);
  assert.ok(validQuad(rotateTransform(resized, 90).quadCorners!));
});

test('la máscara vinculada conserva el desplazamiento en la proyección y respeta el límite de vista previa', () => {
  const mask: LayerMask = { id: 'm', imageDataUrl: '', linked: true, enabled: true, density: 100, feather: 0,
    x: 2, y: 0, width: 4, height: 6, backgroundValue: 255 };
  const src = new TiledSurface('src', 4, 6, [0,0,0,255], 1);
  const moved = {...ft, x: 3, y: 5, quadCorners: getDefaultQuadCorners(3,5,10,6)};
  const out = projectSurface(moved, src, 'result', mask)!;
  assert.equal(out.channels, 1);
  assert.deepEqual(Array.from(out.readRect(0,2,10,1)).filter((_,i) => i%4===0), [255,255,0,0,0,0,255,255,255,255]);
  const preview = projectSurface(moved, src, 'preview', mask, 5)!;
  assert.deepEqual([preview.width,preview.height], [5,3]);
  assert.deepEqual([out.width,out.height], [10,6]);
});

test('un trapecio con horizonte en el origen conserva sus píxeles al aplicar', () => {
  const q: QuadCorners = [{x: 1,y: 10},{x: 11,y: 10},{x: 22,y: 20},{x: 2,y: 20}];
  const src = new Uint8ClampedArray(10*10*4).fill(255);
  const out = warpRgbaByHomography(src,10,10,q);
  assert.equal(out.rgba[(5*out.width + 8)*4+3],255);
  assert.equal(out.rgba[(1*out.width + 18)*4+3],0);
});

test('la expansión de una capa girada conserva el centro del contenido original y limita asignaciones', () => {
  const src = new TiledSurface('base',10,6);
  const rect = {...ft,rotation:90};
  const expanded = expandSelectionTarget(src, rect, getDefaultQuadCorners(0,2,10,6,90));
  assert.ok(expanded);
  assert.equal(expanded.surface.width,12);
  assert.equal(expanded.rect.y,1);
  assert.equal(expandSelectionTarget(src,rect,getDefaultQuadCorners(0,50000,10,6,90)),false);
});
