import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAlphaMaskToRgba,
  blendAdjustedPixelsWithMask,
  blurGrayscaleBuffer,
  buildProcessedMaskAlphaData,
  compositeMaskDirtyRect,
  evaluateEffectiveMaskAlpha,
  fillMaskRgba,
  hexToGrayscaleHex,
  invertMaskRgba,
  processMaskMorphology,
  resolveEffectiveBrushPaintColor,
  rgbToGrayscaleValue,
  rotateMaskAroundPivot,
  scaleMaskWithLayerBox,
  translateMask,
} from './maskEngine';
import { LayerMask } from '../types/editor';

test('rgbToGrayscaleValue and hexToGrayscaleHex clamp all colors strictly to R=G=B grayscale', () => {
  assert.equal(rgbToGrayscaleValue(255, 255, 255), 255);
  assert.equal(rgbToGrayscaleValue(0, 0, 0), 0);
  // Bright green should yield mid-high luminance gray
  const lum = rgbToGrayscaleValue(0, 255, 0);
  assert.ok(lum > 140 && lum < 160);

  assert.equal(hexToGrayscaleHex('#ff0000'), '#4c4c4c');
  assert.equal(hexToGrayscaleHex('#ffffff'), '#ffffff');
  assert.equal(hexToGrayscaleHex('#000000'), '#000000');
  assert.equal(hexToGrayscaleHex('#808080'), '#808080');
});

test('evaluateEffectiveMaskAlpha scales black-to-white opacity proportionally with density (0-100%)', () => {
  // White always stays fully opaque regardless of density
  assert.equal(evaluateEffectiveMaskAlpha(255, 100), 255);
  assert.equal(evaluateEffectiveMaskAlpha(255, 50), 255);
  assert.equal(evaluateEffectiveMaskAlpha(255, 0), 255);

  // Black hides completely at 100%, 50% at 50%, 0% hiding at 0% density
  assert.equal(evaluateEffectiveMaskAlpha(0, 100), 0);
  assert.equal(evaluateEffectiveMaskAlpha(0, 50), 128);
  assert.equal(evaluateEffectiveMaskAlpha(0, 0), 255);

  // Mid gray (128) at 100% density stays ~128
  const mid = evaluateEffectiveMaskAlpha(128, 100);
  assert.ok(mid >= 127 && mid <= 129);
});

test('blurGrayscaleBuffer smoothly feathers hard black/white transitions', () => {
  const w = 11;
  const h = 11;
  const src = new Uint8ClampedArray(w * h);
  src.fill(255);
  // Hard black center pixel / 3x3 square
  for (let y = 4; y <= 6; y++) {
    for (let x = 4; x <= 6; x++) {
      src[y * w + x] = 0;
    }
  }

  const unfeathered = blurGrayscaleBuffer(src, w, h, 0, 255);
  assert.equal(unfeathered[3 * w + 5], 255);
  assert.equal(unfeathered[5 * w + 5], 0);

  const feathered = blurGrayscaleBuffer(src, w, h, 3, 255);
  // Boundary just outside black square gets intermediate gray < 255
  assert.ok(feathered[3 * w + 5] < 255 && feathered[3 * w + 5] > 0);
  // Center lifts above 0 when feathered heavily against surrounding white
  assert.ok(feathered[5 * w + 5] > 0 && feathered[5 * w + 5] < feathered[3 * w + 5]);

  // Segmentation alpha mask with edgeFill=0 must keep outer document borders at 0
  const objMask = new Uint8ClampedArray(w * h);
  for (let y = 4; y <= 6; y++) {
    for (let x = 4; x <= 6; x++) {
      objMask[y * w + x] = 255;
    }
  }
  const aaObjMask = blurGrayscaleBuffer(objMask, w, h, 1, 0);
  assert.equal(aaObjMask[0], 0);
  assert.equal(aaObjMask[w - 1], 0);
  assert.equal(aaObjMask[(h - 1) * w], 0);
  assert.equal(aaObjMask[h * w - 1], 0);
  assert.ok(aaObjMask[5 * w + 5] > 0);
});

test('buildProcessedMaskAlphaData + applyAlphaMaskToRgba + blendAdjustedPixelsWithMask composite accurately', () => {
  // 2x1 mask: pixel 0 is black (0), pixel 1 is white (255)
  const rawMask = new Uint8ClampedArray([
    0, 0, 0, 255,
    255, 255, 255, 255,
  ]);
  const { alphaBuffer, rgbaData } = buildProcessedMaskAlphaData(rawMask, 2, 1, 100, 0, 255);
  assert.deepEqual(Array.from(alphaBuffer), [0, 255]);
  assert.equal(rgbaData[3], 0);
  assert.equal(rgbaData[7], 255);

  const layerPixels = new Uint8ClampedArray([
    100, 150, 200, 255,
    100, 150, 200, 255,
  ]);
  applyAlphaMaskToRgba(layerPixels, alphaBuffer);
  assert.equal(layerPixels[3], 0); // Hidden where mask was black
  assert.equal(layerPixels[7], 255); // Revealed where mask was white

  // Adjustment blending keeps original pixel where mask is black and adjusted where mask is white
  const orig = new Uint8ClampedArray([10, 20, 30, 255, 10, 20, 30, 255]);
  const adj = new Uint8ClampedArray([245, 235, 225, 255, 245, 235, 225, 255]);
  const out = new Uint8ClampedArray(8);
  blendAdjustedPixelsWithMask(orig, adj, alphaBuffer, out);
  assert.deepEqual(Array.from(out), [10, 20, 30, 255, 245, 235, 225, 255]);
});

test('invertMaskRgba, fillMaskRgba, and compositeMaskDirtyRect preserve opaque grayscale values', () => {
  const base = new Uint8ClampedArray([255, 255, 255, 255, 255, 255, 255, 255]);
  const strokeAlpha = new Uint8ClampedArray([255, 128]);
  const out = new Uint8ClampedArray(8);

  // Painting black (lum=0) at 100% opacity onto 2x1 white mask
  compositeMaskDirtyRect(base, strokeAlpha, out, { x: 0, y: 0, width: 2, height: 1 }, 2, 0, 100);
  assert.deepEqual(Array.from(out.slice(0, 4)), [0, 0, 0, 255]);
  assert.ok(out[4] > 120 && out[4] < 135);
  assert.equal(out[4], out[5]);
  assert.equal(out[5], out[6]);
  assert.equal(out[7], 255);

  invertMaskRgba(out);
  assert.deepEqual(Array.from(out.slice(0, 4)), [255, 255, 255, 255]);

  fillMaskRgba(out, 0);
  assert.deepEqual(Array.from(out), [0, 0, 0, 255, 0, 0, 0, 255]);
});

test('mask geometry helpers translate, scale, and rotate linked masks accurately', () => {
  const mask: LayerMask = {
    id: 'm1',
    imageDataUrl: '',
    enabled: true,
    linked: true,
    density: 100,
    feather: 0,
    backgroundValue: 255,
    x: 100,
    y: 50,
    width: 200,
    height: 100,
    rotation: 0,
  };

  const moved = translateMask(mask, 30, -20);
  assert.equal(moved.x, 130);
  assert.equal(moved.y, 30);

  const scaled = scaleMaskWithLayerBox(
    mask,
    { x: 100, y: 50, width: 200, height: 100 },
    { x: 200, y: 100, width: 400, height: 200 }
  );
  assert.equal(scaled.x, 200);
  assert.equal(scaled.y, 100);
  assert.equal(scaled.width, 400);
  assert.equal(scaled.height, 200);

  const rotated = rotateMaskAroundPivot(mask, 200, 100, 90);
  assert.equal(rotated.rotation, 90);
  // Mask center started at (200, 100) == pivot so center stays stationary
  assert.equal(rotated.x, 100);
  assert.equal(rotated.y, 50);

  // Brush vs Eraser target color resolution in mask mode
  assert.equal(resolveEffectiveBrushPaintColor('mask', 'brush', '#ff0000', '#ffffff', '#90de4d'), '#4c4c4c');
  assert.equal(resolveEffectiveBrushPaintColor('mask', 'eraser', '#000000', '#ffffff', '#90de4d'), '#ffffff');
  assert.equal(resolveEffectiveBrushPaintColor('layer', 'brush', '#000000', '#ffffff', '#90de4d'), '#90de4d');
});

test('processMaskMorphology supports centered 0 identity, bidirectional expand/contract, and contour smoothing', () => {
  const w = 31;
  const h = 31;
  // Create a 11x11 sharp square in center (x=10..20, y=10..20) inside a black field
  const base = new Uint8ClampedArray(w * h);
  for (let y = 10; y <= 20; y++) {
    for (let x = 10; x <= 20; x++) {
      base[y * w + x] = 255;
    }
  }

  // Identity when expandContractPx = 0 and smoothPx = 0
  const identity = processMaskMorphology(base, w, h, {
    expandContractPx: 0,
    smoothPx: 0,
    edgeFill: 0,
  });
  assert.deepEqual(Array.from(identity), Array.from(base));

  const countWhite = (buf: Uint8ClampedArray) => {
    let n = 0;
    for (let i = 0; i < buf.length; i++) if (buf[i] >= 128) n++;
    return n;
  };
  const baseArea = countWhite(base);

  // Positive expandContractPx grows white region outward
  const expanded = processMaskMorphology(base, w, h, {
    expandContractPx: 4,
    smoothPx: 0,
    edgeFill: 0,
  });
  assert.ok(countWhite(expanded) > baseArea);
  assert.ok(expanded[7 * w + 15] >= 128);

  // Negative expandContractPx contracts white region inward
  const contracted = processMaskMorphology(base, w, h, {
    expandContractPx: -3,
    smoothPx: 0,
    edgeFill: 0,
  });
  assert.ok(countWhite(contracted) < baseArea);
  assert.equal(contracted[10 * w + 10], 0);
  assert.equal(contracted[15 * w + 15], 255);

  // Smooth rounds off sharp 90-degree outer square corners while preserving the core interior
  const smoothed = processMaskMorphology(base, w, h, {
    expandContractPx: 0,
    smoothPx: 6,
    edgeFill: 0,
  });
  assert.ok(smoothed[10 * w + 10] < 128, 'Sharp corner pixel is rounded inward');
  assert.equal(smoothed[15 * w + 15], 255, 'Interior core remains fully revealed');
});

