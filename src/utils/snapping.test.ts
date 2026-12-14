import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMoveSnap,
  computeScaleSnap,
  DEFAULT_SNAP_CONFIG,
  SnapTargetRect,
} from './snapping';

test('1. Snap to Canvas Center and Edges', () => {
  const canvasW = 1000;
  const canvasH = 800;

  // Active rect near canvas center: center is at 500, active is at 498
  // rect width 100 -> center is x + 50 = 548 (not center)
  // Let activeRect be at x: 448 (center is 498). canvas center is 500. Diff = +2px!
  const activeRect = { x: 448, y: 347, width: 100, height: 100 }; // center at (498, 397)
  const result = computeMoveSnap(activeRect, [], canvasW, canvasH, DEFAULT_SNAP_CONFIG);

  assert.equal(result.snappedX, true);
  assert.equal(result.x, 450); // 450 + 50 = 500 (exact canvas center!)
  assert.equal(result.snappedY, true);
  assert.equal(result.y, 350); // 350 + 50 = 400 (exact canvas center!)
  assert.equal(result.guides.length, 2);
});

test('2. Snap to Canvas Left and Top boundaries', () => {
  const canvasW = 1000;
  const canvasH = 800;
  // Active rect placed near left edge (x = 3px, tolerance = 8px)
  const activeRect = { x: 3, y: 4, width: 120, height: 80 };
  const result = computeMoveSnap(activeRect, [], canvasW, canvasH, DEFAULT_SNAP_CONFIG);

  assert.equal(result.snappedX, true);
  assert.equal(result.x, 0); // snapped to canvas left edge
  assert.equal(result.snappedY, true);
  assert.equal(result.y, 0); // snapped to canvas top edge
});

test('3. Snap between Objects (Edges & Centers)', () => {
  const canvasW = 1200;
  const canvasH = 900;
  const target: SnapTargetRect = {
    id: 'obj_1',
    name: 'Tarjeta Ref',
    x: 200,
    y: 150,
    width: 200,
    height: 100,
  };

  // Active rect near target's right edge (target right is 400; active left is 404)
  const activeRect = { x: 404, y: 153, width: 100, height: 80 }; // Top is near target top (150 vs 153)
  const result = computeMoveSnap(activeRect, [target], canvasW, canvasH, DEFAULT_SNAP_CONFIG);

  assert.equal(result.snappedX, true);
  assert.equal(result.x, 400); // snapped to target right edge!
  assert.equal(result.snappedY, true);
  assert.equal(result.y, 150); // snapped to target top edge!
});

test('4. Equal Spacing / Smart Distribution (Distribución Inteligente)', () => {
  const canvasW = 1400;
  const canvasH = 900;
  // Object A from 100 to 200 (width 100).
  // Object B from 250 to 350 (width 100). Gap = 250 - 200 = 50px.
  const objA: SnapTargetRect = { id: 'a', x: 100, y: 200, width: 100, height: 80 };
  const objB: SnapTargetRect = { id: 'b', x: 250, y: 200, width: 100, height: 80 };

  // Place active rect C to the right of B. Desired position: 350 + 50 = 400.
  // Propose candidate at 403 (within tolerance 8).
  const activeRect = { x: 403, y: 200, width: 100, height: 80 };
  const result = computeMoveSnap(activeRect, [objA, objB], canvasW, canvasH, DEFAULT_SNAP_CONFIG);

  assert.equal(result.snappedX, true);
  assert.equal(result.x, 400); // Exact 50px gap!
  assert.equal(result.spacingBadges.length, 2);
  assert.equal(result.spacingBadges[0].distance, 50);
  assert.equal(result.spacingBadges[1].distance, 50);
});

test('5. Tolerance configuration: beyond threshold does not snap', () => {
  const canvasW = 1000;
  const canvasH = 800;
  // Canvas left is 0. Active left is 25. Tolerance is 8.
  const activeRect = { x: 25, y: 100, width: 80, height: 80 };
  const result = computeMoveSnap(activeRect, [], canvasW, canvasH, {
    ...DEFAULT_SNAP_CONFIG,
    tolerance: 8,
  });

  assert.equal(result.snappedX, false);
  assert.equal(result.x, 25);
});

test('6. Master Snap disabled does not alter coordinates or return guides', () => {
  const canvasW = 1000;
  const canvasH = 800;
  const activeRect = { x: 2, y: 2, width: 100, height: 100 };
  const result = computeMoveSnap(activeRect, [], canvasW, canvasH, {
    ...DEFAULT_SNAP_CONFIG,
    enabled: false,
  });

  assert.equal(result.snappedX, false);
  assert.equal(result.snappedY, false);
  assert.equal(result.x, 2);
  assert.equal(result.y, 2);
  assert.equal(result.guides.length, 0);
});

test('7. Scale Snapping adjusts width and height to align with targets', () => {
  const canvasW = 1000;
  const canvasH = 800;
  const target: SnapTargetRect = { id: 'ref', x: 500, y: 100, width: 100, height: 100 };

  // Box scaling from SE: box left is 100, current right is 496 (near target left 500).
  const box = { x: 100, y: 100, width: 396, height: 150 };
  const scaled = computeScaleSnap(
    box,
    'se',
    [target],
    canvasW,
    canvasH,
    DEFAULT_SNAP_CONFIG,
    false,
    false
  );

  // Right edge should snap to 500, so width should become 500 - 100 = 400!
  assert.equal(scaled.width, 400);
  assert.equal(scaled.guides.length > 0, true);
});

test('8. Proportional Scale Snap keeps aspect ratio locked when right edge snaps to canvas edge', () => {
  const canvasW = 1920;
  const canvasH = 1080;
  // Original 2:1 box anchored at top-left (200, 100). User keeps dragging vertically/diagonally
  // near canvas right edge (right = 1916 -> within tolerance 8 of 1920).
  const box = { x: 200, y: 100, width: 1716, height: 858 };
  const scaled = computeScaleSnap(
    box,
    'se',
    [],
    canvasW,
    canvasH,
    DEFAULT_SNAP_CONFIG,
    true,
    false,
    [],
    2
  );

  // Right snaps to 1920 -> width = 1720 -> height MUST scale proportionally to 860 (2:1)
  assert.equal(scaled.x, 200);
  assert.equal(scaled.y, 100);
  assert.equal(scaled.width, 1720);
  assert.equal(scaled.height, 860);
});

test('9. Proportional Scale Snap pins opposite corner for nw handle and centers Shift+edge and Alt scaling', () => {
  const canvasW = 1000;
  const canvasH = 800;

  // NW drag with Shift: bottom-right anchored at (800, 600), left edge near canvas left (4px)
  const nwBox = { x: 4, y: 202, width: 796, height: 398 }; // 2:1 ratio
  const nwSnap = computeScaleSnap(
    nwBox,
    'nw',
    [],
    canvasW,
    canvasH,
    DEFAULT_SNAP_CONFIG,
    true,
    false,
    [],
    2
  );
  assert.equal(nwSnap.x, 0);
  assert.equal(nwSnap.width, 800);
  assert.equal(nwSnap.height, 400);
  assert.equal(nwSnap.y, 200); // bottom stays pinned at 200 + 400 = 600

  // Edge handle 'e' with Shift: right edge snaps to canvas right (1000) -> scales height symmetrically around cy=400
  const eBox = { x: 100, y: 176, width: 896, height: 448 }; // cy = 400, 2:1
  const eSnap = computeScaleSnap(
    eBox,
    'e',
    [],
    canvasW,
    canvasH,
    DEFAULT_SNAP_CONFIG,
    true,
    false,
    [],
    2
  );
  assert.equal(eSnap.x, 100);
  assert.equal(eSnap.width, 900);
  assert.equal(eSnap.height, 450);
  assert.equal(eSnap.y, 175); // cy stays 400 (175 + 225)

  // Alt + SE centered at (500, 400): right edge at 997 snaps to 1000 -> width 1000, height 500, centered at (500, 400)
  const altBox = { x: 3, y: 152, width: 994, height: 496 };
  const altSnap = computeScaleSnap(
    altBox,
    'se',
    [],
    canvasW,
    canvasH,
    DEFAULT_SNAP_CONFIG,
    true,
    true,
    [],
    2
  );
  assert.equal(altSnap.x, 0);
  assert.equal(altSnap.width, 1000);
  assert.equal(altSnap.height, 500);
  assert.equal(altSnap.y, 150);
});

