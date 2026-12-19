import assert from 'node:assert/strict';
import test from 'node:test';
import type { VectorObject } from '../types/editor';
import {
  buildFontVariationSettings,
  buildOpenTypeFeatureSettings,
  buildSvgOpenTypeAttrs,
} from './typographyOpenType';
import { vectorObjectToSvgString } from './vector';

test('buildOpenTypeFeatureSettings and buildFontVariationSettings serialize valid CSS tags', () => {
  assert.equal(
    buildOpenTypeFeatureSettings({ openTypeLigatures: true, openTypeStylisticAlternates: true }),
    '"liga" 1, "clig" 1, "salt" 1, "ss01" 1'
  );
  assert.equal(
    buildOpenTypeFeatureSettings({ openTypeLigatures: false }),
    '"liga" 0, "clig" 0'
  );
  assert.equal(
    buildFontVariationSettings({ wght: 620, wdth: 88.5, badTag: 10 }),
    '"wght" 620, "wdth" 88.5'
  );
});

test('vectorObjectToSvgString emits <textPath> and OpenType styles when configured', () => {
  const obj: VectorObject = {
    id: 'txt_path_1',
    type: 'text',
    text: 'Camaleon Studio',
    x: 20,
    y: 40,
    width: 300,
    height: 80,
    rotation: 0,
    fill: '#ffffff',
    stroke: 'none',
    strokeWidth: 0,
    opacity: 1,
    fontSize: 28,
    fontFamily: 'Inter, sans-serif',
    fontWeight: '600',
    textAlign: 'center',
    textPathData: 'M 0 60 Q 150 -40 300 60',
    textPathOffset: 15,
    openTypeLigatures: true,
    openTypeStylisticAlternates: true,
    kerningMode: 'none',
    variableAxes: { wght: 550 },
  };
  assert.ok(buildSvgOpenTypeAttrs(obj).includes('font-kerning:none'));
  const svg = vectorObjectToSvgString(obj);
  assert.ok(svg.includes('<textPath'));
  assert.ok(svg.includes('startOffset="15%"'));
  assert.ok(svg.includes('M 0 60 Q 150 -40 300 60'));
  assert.ok(svg.includes('font-feature-settings:'));
  assert.ok(svg.includes('font-variation-settings:'));
  assert.ok(svg.includes('font-kerning:none'));
});
