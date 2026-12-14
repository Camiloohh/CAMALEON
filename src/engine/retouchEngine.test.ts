import test from 'node:test';
import assert from 'node:assert/strict';
import { TiledSurface } from './TiledSurface';
import { TiledRetouchSession, synthesizeSpotHealingPatch } from './retouchEngine';

function fillRectRgba(
  rgba: Uint8ClampedArray,
  w: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  color: [number, number, number, number]
) {
  for (let y = ry; y < ry + rh; y++) {
    for (let x = rx; x < rx + rw; x++) {
      const i = (y * w + x) * 4;
      rgba[i] = color[0];
      rgba[i + 1] = color[1];
      rgba[i + 2] = color[2];
      rgba[i + 3] = color[3];
    }
  }
}

test('TiledRetouchSession clone-stamp copies frozen source pixels and supports Undo/Redo delta', () => {
  const surface = new TiledSurface('retouch_surf', 64, 64, [0, 0, 0, 0], 4);
  const initial = new Uint8ClampedArray(64 * 64 * 4);
  fillRectRgba(initial, 64, 0, 0, 64, 64, [20, 40, 200, 255]);
  // Distinctive bright orange source square at [8..24, 8..24]
  fillRectRgba(initial, 64, 8, 8, 16, 16, [255, 140, 0, 255]);
  surface.writeRect(0, 0, 64, 64, initial);

  const snapshot = { originX: 0, originY: 0, width: 64, height: 64, rgba: initial.slice() };
  // Anchor at (16, 16), stroke target at (44, 44) -> sourceOffset = (-28, -28)
  const session = new TiledRetouchSession({
    surface,
    tool: 'clone-stamp',
    healingMode: 'sampled',
    sourceSnapshot: snapshot,
    baseLayerSnapshot: snapshot,
    sourceOffset: { x: -28, y: -28 },
    opacityPct: 100,
  });

  session.stampDab({
    cx: 44,
    cy: 44,
    size: 10,
    hardnessPct: 100,
    flowPct: 100,
    spacingRatio: 0.08,
  });

  const commit = session.commit();
  const pxAfter = surface.readRect(44, 44, 1, 1);
  assert.ok(pxAfter[0] > 230 && pxAfter[1] > 120 && pxAfter[2] < 30, 'center cloned orange');

  surface.applyDeltaBackward(commit.delta);
  const pxUndo = surface.readRect(44, 44, 1, 1);
  assert.deepEqual(Array.from(pxUndo), [20, 40, 200, 255]);

  surface.applyDeltaForward(commit.delta);
  const pxRedo = surface.readRect(44, 44, 1, 1);
  assert.ok(pxRedo[0] > 230);
});

test('synthesizeSpotHealingPatch fills blemish from surrounding color', () => {
  const w = 64;
  const h = 64;
  const rgba = new Uint8ClampedArray(w * h * 4);
  fillRectRgba(rgba, w, 0, 0, w, h, [180, 140, 120, 255]);
  // Dark spot inside [28..36, 28..36]
  fillRectRgba(rgba, w, 28, 28, 8, 8, [10, 10, 10, 255]);

  const snap = { originX: 0, originY: 0, width: w, height: h, rgba };
  const out: [number, number, number, number] = [0, 0, 0, 0];
  const ok = synthesizeSpotHealingPatch(snap, 32, 32, 8, 32, 32, out);
  assert.equal(ok, true);
  assert.ok(Math.abs(out[0] - 180) <= 10);
  assert.ok(Math.abs(out[1] - 140) <= 10);
  assert.ok(Math.abs(out[2] - 120) <= 10);
});

test('TiledRetouchSession sampled healing adapts source texture to destination tone', () => {
  const surface = new TiledSurface('heal_surf', 64, 64, [0, 0, 0, 0], 4);
  const rgba = new Uint8ClampedArray(64 * 64 * 4);
  // Left half source (light neutral with +20px bright highlight detail at x=16,y=32)
  fillRectRgba(rgba, 64, 0, 0, 32, 64, [200, 200, 200, 255]);
  rgba[(32 * 64 + 16) * 4] = 230;
  rgba[(32 * 64 + 16) * 4 + 1] = 230;
  rgba[(32 * 64 + 16) * 4 + 2] = 230;
  // Right half destination (darker warm area around 90, 60, 50)
  fillRectRgba(rgba, 64, 32, 0, 32, 64, [90, 60, 50, 255]);
  surface.writeRect(0, 0, 64, 64, rgba);

  const snap = { originX: 0, originY: 0, width: 64, height: 64, rgba: rgba.slice() };
  const session = new TiledRetouchSession({
    surface,
    tool: 'healing-brush',
    healingMode: 'sampled',
    sourceSnapshot: snap,
    baseLayerSnapshot: snap,
    sourceOffset: { x: -32, y: 0 },
    opacityPct: 100,
  });

  session.stampDab({
    cx: 48,
    cy: 32,
    size: 12,
    hardnessPct: 100,
    flowPct: 100,
    spacingRatio: 0.08,
  });
  session.commit();

  const healed = surface.readRect(48, 32, 1, 1);
  // Destination tone preserved (~110..125, warm R>G>B) rather than raw 230 gray!
  assert.ok(healed[0] > 100 && healed[0] < 150);
  assert.ok(healed[0] > healed[1] && healed[1] >= healed[2]);
});
