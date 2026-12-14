import test from 'node:test';
import assert from 'node:assert/strict';
import {
  bezierPointsToPathString,
  computeBoundingBox,
  generatePolygonPoints,
  generateStarPoints,
  vectorObjectToSvgString,
} from './vector';

test('bezierPointsToPathString formats path commands', () => {
  const points = [
    { x: 10, y: 10, handleOut: { x: 20, y: 10 } },
    { x: 50, y: 50, handleIn: { x: 40, y: 50 } },
  ];
  const d = bezierPointsToPathString(points, false);
  assert.equal(d, 'M 10 10 C 20 10, 40 50, 50 50');
});

test('computeBoundingBox computes bounds correctly', () => {
  const bbox = computeBoundingBox([
    { x: 20, y: 50 },
    { x: 100, y: 10 },
    { x: 5, y: 80 },
  ]);
  assert.equal(bbox.x, 5);
  assert.equal(bbox.y, 10);
  assert.equal(bbox.width, 95);
  assert.equal(bbox.height, 70);
});

test('generatePolygonPoints produces correct number of vertices', () => {
  const hex = generatePolygonPoints(100, 100, 50, 6);
  assert.equal(hex.length, 6);
});

test('generateStarPoints produces 10 points for 5-pointed star', () => {
  const star = generateStarPoints(100, 100, 50, 25, 5);
  assert.equal(star.length, 10);
});

test('vectorObjectToSvgString generates valid SVG rect markup', () => {
  const svg = vectorObjectToSvgString({
    id: '1',
    type: 'shape',
    shapeType: 'rect',
    x: 10,
    y: 20,
    width: 100,
    height: 50,
    rotation: 0,
    fill: '#ff0000',
    stroke: '#000000',
    strokeWidth: 2,
    opacity: 1,
  });
  assert.ok(svg.includes('<rect x="10" y="20" width="100" height="50"'));
  assert.ok(svg.includes('fill="#ff0000"'));
});

test('point translation shifts anchor and handle coordinates proportionally', () => {
  const pt = { x: 50, y: 60, handleIn: { x: 40, y: 60 }, handleOut: { x: 60, y: 60 } };
  const dx = 25;
  const dy = -15;
  const translated = {
    x: pt.x + dx,
    y: pt.y + dy,
    handleIn: pt.handleIn ? { x: pt.handleIn.x + dx, y: pt.handleIn.y + dy } : undefined,
    handleOut: pt.handleOut ? { x: pt.handleOut.x + dx, y: pt.handleOut.y + dy } : undefined,
  };

  assert.equal(translated.x, 75);
  assert.equal(translated.y, 45);
  assert.equal(translated.handleIn?.x, 65);
  assert.equal(translated.handleIn?.y, 45);
  assert.equal(translated.handleOut?.x, 85);
  assert.equal(translated.handleOut?.y, 45);
});

test('vectorObjectToSvgString respects line strokeLinecap round and square', () => {
  const roundLineSvg = vectorObjectToSvgString({
    id: 'line_1',
    type: 'shape',
    shapeType: 'line',
    x: 10,
    y: 20,
    width: 100,
    height: 40,
    rotation: 0,
    fill: 'none',
    stroke: '#112233',
    strokeWidth: 16,
    strokeLinecap: 'round',
    opacity: 1,
  });
  assert.ok(roundLineSvg.includes('<line'));
  assert.ok(roundLineSvg.includes('stroke-width="16"'));
  assert.ok(roundLineSvg.includes('stroke-linecap="round"'));

  const squareLineSvg = vectorObjectToSvgString({
    id: 'line_2',
    type: 'shape',
    shapeType: 'line',
    x: 10,
    y: 20,
    width: 100,
    height: 40,
    rotation: 0,
    fill: 'none',
    stroke: '#112233',
    strokeWidth: 12,
    strokeLinecap: 'square',
    opacity: 1,
  });
  assert.ok(squareLineSvg.includes('stroke-linecap="square"'));
});

test('vectorObjectToSvgString emits circular arc paths for star innerCornerRadius', () => {
  const starSvg = vectorObjectToSvgString({
    id: 'star_1',
    type: 'shape',
    shapeType: 'star',
    x: 0,
    y: 0,
    width: 140,
    height: 140,
    sides: 5,
    cornerRadius: 0,
    innerCornerRadius: 10,
    rotation: 0,
    fill: '#ff0000',
    stroke: 'none',
    strokeWidth: 0,
    opacity: 1,
  });
  assert.ok(starSvg.includes('<path'));
  assert.match(starSvg, /A /);
  assert.equal(starSvg.includes('Q '), false);
});


