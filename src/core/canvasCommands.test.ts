import test from 'node:test';
import assert from 'node:assert/strict';
import { controls, validateCanvas } from './canvasCommands';
import { getEditorCatalog } from './editorCatalog';

test('every canvas tool publishes its own subset of the command schema', () => {
  const catalog = getEditorCatalog();
  const schema = catalog.commands.find(c => c.id === 'canvas.configure')!.paramsSchema;
  assert.deepEqual(new Set(schema.tool.enum), new Set(Object.keys(controls)));
  for (const [tool, options] of Object.entries(controls)) {
    const guide = catalog.ui.find(g => g.id === 'tool.' + tool);
    assert.ok(guide && 'options' in guide);
    assert.deepEqual(guide.options, options);
    for (const [key, field] of Object.entries(options)) assert.deepEqual(schema[key], field);
  }
});

test('bad options and malformed stops are rejected before changing the active tool', () => {
  const check = (args: object) => validateCanvas('canvas.configure', {tool:'gradient',...args}, 800, 600);
  assert.equal(check({brushSize:50}), 'WRONG_OPTION');
  assert.equal(check({tool:'brush', brushColor:'url(private)'}), 'INVALID_COLOR');
  assert.equal(check({colorStops:[{color:'#ff0000',position:85},{color:'#ffffff',position:50}]}),'INVALID_STOPS');
  assert.equal(check({opacityStops:[{opacity:0,position:0},{opacity:120,position:100}]}),'INVALID_STOPS');
  assert.equal(check({opacityStops:[{opacity:0,position:0},{opacity:100,position:100}]}),null);
});

test('gestures validate the entire path and accept pressure extremes', () => {
  const check = (points: unknown[], opts = {}) => validateCanvas('canvas.gesture', {tool:'brush',points,...opts}, 800,600);
  const point = {x:0,y:0,pressure:0};
  assert.equal(check([point,{x:800,y:600,pressure:1}]),null);
  for (const invalid of [null, { ...point, z:1 }, { ...point, y:NaN }, { ...point, x:-1 }, { ...point, pressure:Infinity }])
    assert.equal(check([point,invalid]),'INVALID_POINTS');
  assert.equal(check([]),'INVALID_POINTS');
  assert.equal(check(Array(2049).fill(point)),'INVALID_POINTS');
  assert.equal(check([point], {tool:'crop'}),'INVALID_HANDLE');
  assert.equal(check([point], {tool:'text'}),'INVALID_TEXT');
});
