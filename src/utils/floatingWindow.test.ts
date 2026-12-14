import test from 'node:test';
import assert from 'node:assert/strict';
import { clampFloatingOffset } from './floatingWindow';

test('clampFloatingOffset allows dragging across screen while keeping header and padding reachable', () => {
  // 1440x900 viewport, 360x420 floating window
  const base = {
    dialogWidth: 360,
    dialogHeight: 420,
    viewportWidth: 1440,
    viewportHeight: 900,
  };

  // Normal move right & down stays intact
  assert.deepEqual(clampFloatingOffset({ ...base, x: 240, y: 120 }), { x: 240, y: 120 });

  // Moving too far up stops at top edge of viewport (-halfSlackY = -(900-420)/2 = -240)
  assert.deepEqual(clampFloatingOffset({ ...base, x: 0, y: -900 }), { x: 0, y: -240 });

  // Moving too far left/right keeps at least 48px inside viewport
  const farRight = clampFloatingOffset({ ...base, x: 5000, y: 0 });
  assert.equal(farRight.x, Math.round(1440 * 0.5 + 360 * 0.5 - 48));
});
