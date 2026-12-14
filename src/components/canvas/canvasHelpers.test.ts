import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeCropBoxUpdate,
  computePressureDabSize,
  computePressureFlow,
  computeRulerTicks,
  convertShapeToPoints,
  extractCoalescedClientSamples,
  getCssGradientString,
  mergeClearAndStrokeSelectionDeltas,
  resolveCanvasCursorClass,
  resolveEffectivePointerPressure,
} from './canvasHelpers';
import { TileSurfaceDelta } from '../../engine/TiledSurface';

test('getCssGradientString formats linear and radial gradients cleanly', () => {
  const linear = getCssGradientString({
    type: 'gradient-fill',
    gradientType: 'linear',
    angle: 0,
    scale: 100,
    reverse: false,
    stops: [
      { id: 's1', color: '#000000', position: 0 },
      { id: 's2', color: '#ffffff', position: 100 },
    ],
  });
  assert.equal(linear, 'linear-gradient(90deg, #000000 0%, #ffffff 100%)');

  const radial = getCssGradientString({
    type: 'gradient-fill',
    gradientType: 'radial',
    angle: 45,
    scale: 100,
    reverse: true,
    stops: [
      { id: 's1', color: '#ff0000', position: 0 },
      { id: 's2', color: '#0000ff', position: 100 },
    ],
  });
  assert.equal(radial, 'radial-gradient(circle at center, #0000ff 100%, #ff0000 0%)');
});

test('convertShapeToPoints creates closed bezier ellipses and polygons', () => {
  const ellipsePts = convertShapeToPoints({
    id: 'e1',
    type: 'shape',
    shapeType: 'ellipse',
    x: 10,
    y: 20,
    width: 100,
    height: 80,
    rotation: 0,
    fill: '#ffffff',
    stroke: 'none',
    strokeWidth: 0,
    opacity: 1,
  });
  assert.equal(ellipsePts.length, 4);
  assert.ok(ellipsePts[0].handleIn && ellipsePts[0].handleOut);

  const rectPts = convertShapeToPoints({
    id: 'r1',
    type: 'shape',
    shapeType: 'rect',
    x: 0,
    y: 0,
    width: 100,
    height: 50,
    rotation: 90,
    fill: '#ffffff',
    stroke: 'none',
    strokeWidth: 0,
    opacity: 1,
  });
  assert.equal(rectPts.length, 4);
  assert.notEqual(rectPts[0].x, 0);
});

test('computeRulerTicks generates major and minor ticks inside workspace bounds', () => {
  const ticks = computeRulerTicks({ x: 60, y: 60 }, 1, 1200, 800);
  assert.ok(ticks.topTicks.some(t => t.isMajor && t.docVal === 0));
  assert.ok(ticks.leftTicks.some(t => t.isMajor && t.docVal === 0));
  assert.ok(ticks.topTicks.length > 5);
});

test('computeCropBoxUpdate enforces minimum dimensions and aspect ratios', () => {
  const moved = computeCropBoxUpdate(
    { handle: 'move', startX: 10, startY: 10, origX: 50, origY: 60, origW: 200, origH: 100 },
    { x: 35, y: 25 },
    'free'
  );
  assert.deepEqual(moved, { x: 75, y: 75 });

  const resized169 = computeCropBoxUpdate(
    { handle: 'se', startX: 100, startY: 100, origX: 0, origY: 0, origW: 160, origH: 90 },
    { x: 260, y: 200 },
    '16:9'
  );
  assert.equal(resized169.width, 320);
  assert.equal(resized169.height, 180);

  const clampedW = computeCropBoxUpdate(
    { handle: 'w', startX: 0, startY: 0, origX: 10, origY: 10, origW: 40, origH: 40 },
    { x: 100, y: 0 },
    'free'
  );
  assert.equal(clampedW.width, 20);
});

test('mergeClearAndStrokeSelectionDeltas preserves cleared tiles alongside painted stroke tiles', () => {
  const tileA = new Uint8ClampedArray([1, 2, 3, 4]);
  const tileB = new Uint8ClampedArray([5, 6, 7, 8]);
  const clearDelta: TileSurfaceDelta = {
    surfaceId: 'sel',
    prevDefaultFill: [0, 0, 0, 0],
    nextDefaultFill: [0, 0, 0, 0],
    beforeTiles: [[1, tileA]],
    afterTiles: [[1, null]],
  };
  const strokeDelta: TileSurfaceDelta = {
    surfaceId: 'sel',
    prevDefaultFill: [0, 0, 0, 0],
    nextDefaultFill: [0, 0, 0, 0],
    beforeTiles: [[2, null]],
    afterTiles: [[2, tileB]],
  };
  const merged = mergeClearAndStrokeSelectionDeltas(clearDelta, strokeDelta);
  assert.equal(merged.beforeTiles.length, 2);
  assert.equal(merged.afterTiles.length, 2);
  const afterMap = new Map(merged.afterTiles);
  assert.equal(afterMap.get(1), null);
  assert.deepEqual(afterMap.get(2), tileB);
});

test('resolveCanvasCursorClass selects expected CSS cursor states', () => {
  assert.equal(
    resolveCanvasCursorClass({
      isContourDragging: true,
      isPanning: false,
      isRotatingView: false,
      activeTool: 'lasso',
      eyedropperCursorMode: 'none',
      isBrushCircleActive: false,
    }),
    'cursor-move'
  );
  assert.equal(
    resolveCanvasCursorClass({
      isContourDragging: false,
      isPanning: false,
      isRotatingView: false,
      activeTool: 'brush',
      eyedropperCursorMode: 'none',
      isBrushCircleActive: true,
    }),
    'cursor-none'
  );
  for (const paintTool of ['brush', 'eraser', 'clone-stamp', 'healing-brush', 'fill'] as const) {
    assert.equal(
      resolveCanvasCursorClass({
        isContourDragging: false,
        isPanning: false,
        isRotatingView: false,
        activeTool: paintTool,
        eyedropperCursorMode: 'none',
        isBrushCircleActive: false,
        isActiveLayerLocked: true,
      }),
      'cursor-not-allowed'
    );
  }
  assert.equal(
    resolveCanvasCursorClass({
      isContourDragging: false,
      isPanning: true,
      isRotatingView: false,
      activeTool: 'brush',
      eyedropperCursorMode: 'none',
      isBrushCircleActive: false,
      isActiveLayerLocked: true,
    }),
    'cursor-grabbing'
  );
  assert.equal(
    resolveCanvasCursorClass({
      isContourDragging: false,
      isPanning: false,
      isRotatingView: false,
      activeTool: 'fill',
      eyedropperCursorMode: 'none',
      isBrushCircleActive: false,
      isActiveLayerLocked: false,
    }),
    'cursor-crosshair'
  );
});

test('extractCoalescedClientSamples extracts sub-frame coalesced events and falls back safely', () => {
  const syntheticNative = {
    getCoalescedEvents: () => [
      { clientX: 10, clientY: 20, pressure: 0.25, pointerType: 'pen' },
      { clientX: 14, clientY: 24, pressure: 0.6, pointerType: 'pen' },
      { clientX: 18, clientY: 28, pressure: Number.NaN, pointerType: '' },
    ],
  } as unknown as PointerEvent;

  const samples = extractCoalescedClientSamples(syntheticNative, 99, 99, 0.5, 'pen');
  assert.deepEqual(samples, [
    { clientX: 10, clientY: 20, pressure: 0.25, pointerType: 'pen' },
    { clientX: 14, clientY: 24, pressure: 0.6, pointerType: 'pen' },
    { clientX: 18, clientY: 28, pressure: 0.5, pointerType: 'pen' },
  ]);

  const fallback = extractCoalescedClientSamples(
    { getCoalescedEvents: () => [] } as unknown as PointerEvent,
    120,
    240,
    0.8,
    'mouse'
  );
  assert.deepEqual(fallback, [
    { clientX: 120, clientY: 240, pressure: 0.8, pointerType: 'mouse' },
  ]);

  const throwingFallback = extractCoalescedClientSamples(
    {
      getCoalescedEvents: () => {
        throw new Error('unsupported');
      },
    } as unknown as PointerEvent,
    5,
    6,
    1,
    'mouse'
  );
  assert.deepEqual(throwingFallback, [
    { clientX: 5, clientY: 6, pressure: 1, pointerType: 'mouse' },
  ]);
});

test('resolveEffectivePointerPressure & pressure dab modulation preserve mouse behavior and scale pen strokes', () => {
  assert.equal(resolveEffectivePointerPressure('mouse', 0.1), 1);
  assert.equal(resolveEffectivePointerPressure('touch', 0.2), 1);
  assert.equal(resolveEffectivePointerPressure(undefined, 0.3), 1);
  assert.equal(resolveEffectivePointerPressure('pen', undefined), 0.5);
  assert.equal(resolveEffectivePointerPressure('pen', Number.NaN), 0.5);
  assert.equal(resolveEffectivePointerPressure('pen', 0), 0.05);
  assert.equal(resolveEffectivePointerPressure('pen', 1.4), 1);
  assert.equal(resolveEffectivePointerPressure('pen', 0.5), 0.5);

  // Full/mouse pressure keeps base size and flow exact
  assert.equal(computePressureDabSize(40, 1), 40);
  assert.equal(computePressureFlow(80, 1), 80);

  // Low pen pressure scales smoothly with minimum floor
  assert.ok(computePressureDabSize(40, 0.2) < 40);
  assert.ok(computePressureDabSize(40, 0.2) >= 1);
  assert.ok(computePressureFlow(80, 0.2) < 80);
  assert.ok(computePressureFlow(80, 0.2) >= 5);
});

test('computeSnappedCropBoxUpdate snaps move and resize handles to canvas borders and centers', async () => {
  const { computeSnappedCropBoxUpdate } = await import('./canvasHelpers');

  // 1. Move near left/top canvas edge (0,0) within tolerance
  const moveSnap = computeSnappedCropBoxUpdate(
    { handle: 'move', startX: 50, startY: 50, origX: 20, origY: 20, origW: 400, origH: 300 },
    { x: 34, y: 33 },
    'free',
    { canvasWidth: 1000, canvasHeight: 800 }
  );
  assert.equal(moveSnap.updates.x, 0);
  assert.equal(moveSnap.updates.y, 0);
  assert.ok(moveSnap.guides.length > 0);

  // 2. Resize east edge near canvas right border (1000)
  const eastSnap = computeSnappedCropBoxUpdate(
    { handle: 'e', startX: 900, startY: 200, origX: 100, origY: 100, origW: 800, origH: 500 },
    { x: 996, y: 200 },
    'free',
    { canvasWidth: 1000, canvasHeight: 800 }
  );
  assert.equal((eastSnap.updates.x ?? 100) + (eastSnap.updates.width ?? 0), 1000);
  assert.ok(eastSnap.guides.some(g => g.orientation === 'vertical' && g.position === 1000));

  // 3. Resize west edge near canvas horizontal center (500) with 16:9 ratio locked
  const westLockedSnap = computeSnappedCropBoxUpdate(
    { handle: 'w', startX: 600, startY: 200, origX: 600, origY: 100, origW: 320, origH: 180 },
    { x: 504, y: 200 },
    '16:9',
    { canvasWidth: 1000, canvasHeight: 800 }
  );
  assert.equal(westLockedSnap.updates.x, 500);
  assert.equal(westLockedSnap.updates.width, 420);

  // 4. Bypass snap disables magnetic snapping
  const bypassed = computeSnappedCropBoxUpdate(
    { handle: 'move', startX: 50, startY: 50, origX: 20, origY: 20, origW: 400, origH: 300 },
    { x: 34, y: 33 },
    'free',
    { canvasWidth: 1000, canvasHeight: 800, bypassSnap: true }
  );
  assert.equal(bypassed.updates.x, 4);
  assert.equal(bypassed.updates.y, 3);
  assert.equal(bypassed.guides.length, 0);
});

