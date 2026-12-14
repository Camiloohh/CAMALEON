import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeTextBoundingBox,
  layoutTextLines,
  measureBoxTextHeight,
  measureTextWithSpacing,
} from './textLayout';

const fixedCharWidth = (charW: number) => (str: string) => Array.from(str).length * charW;

test('layoutTextLines wraps words inside box width and preserves explicit newlines', () => {
  const layout = layoutTextLines(
    'Hola mundo profesional\nSegunda linea',
    fixedCharWidth(10),
    {
      textMode: 'box',
      maxWidth: 115,
      fontSize: 20,
      lineHeight: 1.5,
    }
  );

  assert.deepEqual(layout.lines, ['Hola mundo', 'profesional', 'Segunda', 'linea']);
  assert.equal(layout.lineHeightPx, 30);
  assert.equal(layout.halfLeading, 5);
  assert.equal(layout.totalHeight, 120);
});

test('layoutTextLines breaks oversized tokens inside narrow paragraph boxes', () => {
  const layout = layoutTextLines(
    'Supercalifragilistico',
    fixedCharWidth(10),
    {
      textMode: 'box',
      maxWidth: 65,
      fontSize: 16,
      lineHeight: 1.25,
    }
  );

  assert.ok(layout.lines.length >= 3);
  for (const line of layout.lines) {
    assert.ok(fixedCharWidth(10)(line) <= 65);
  }
});

test('layoutTextLines in point mode does not wrap single long lines', () => {
  const layout = layoutTextLines(
    'Texto largo sin caja\nLinea dos',
    fixedCharWidth(10),
    {
      textMode: 'point',
      maxWidth: 50,
      fontSize: 20,
      lineHeight: 1.2,
    }
  );

  assert.deepEqual(layout.lines, ['Texto largo sin caja', 'Linea dos']);
});

test('measureTextWithSpacing accounts for letterSpacing and wordSpacing', () => {
  const width = measureTextWithSpacing('ab cd', fixedCharWidth(10), 4, 6, false);
  // 5 chars * 10 = 50 + 4 gaps * 4 = 16 + 1 space * 6 = 6 -> 72
  assert.equal(width, 72);
});

test('measureBoxTextHeight expands required height when box width narrows', () => {
  const sampleText = 'Texto de parrafo profesional en Camaleon con salto automatico';
  const wideH = measureBoxTextHeight({
    text: sampleText,
    textMode: 'box',
    width: 600,
    fontSize: 32,
    lineHeight: 1.25,
  });
  const narrowH = measureBoxTextHeight({
    text: sampleText,
    textMode: 'box',
    width: 200,
    fontSize: 32,
    lineHeight: 1.25,
  });
  assert.ok(narrowH > wideH, `expected narrow height (${narrowH}) > wide height (${wideH})`);
});

test('computeTextBoundingBox expands and shrinks both height (bottom) and width (sides) dynamically', () => {
  const singleLine = computeTextBoundingBox({
    text: 'Hola',
    x: 100,
    y: 200,
    width: 400,
    height: 60,
    fontSize: 40,
    lineHeight: 1.25,
    textAlign: 'left',
  });

  const multiLineWider = computeTextBoundingBox({
    text: 'Hola\nSegunda linea mucho mas larga\nTercera',
    x: singleLine.x,
    y: singleLine.y,
    width: singleLine.width,
    height: singleLine.height,
    fontSize: 40,
    lineHeight: 1.25,
    textAlign: 'left',
  });

  assert.ok(
    multiLineWider.height > singleLine.height * 2,
    `expected 3 lines height (${multiLineWider.height}) > 2x single line (${singleLine.height})`
  );
  assert.ok(
    multiLineWider.width > singleLine.width,
    `expected wider 2nd line width (${multiLineWider.width}) > single line width (${singleLine.width})`
  );

  // Removing extra lines and shortening text shrinks BOTH bottom and sides back down
  const shrunkBack = computeTextBoundingBox({
    text: 'Hola',
    x: multiLineWider.x,
    y: multiLineWider.y,
    width: multiLineWider.width,
    height: multiLineWider.height,
    fontSize: 40,
    lineHeight: 1.25,
    textAlign: 'left',
  });

  assert.equal(shrunkBack.width, singleLine.width);
  assert.equal(shrunkBack.height, singleLine.height);
});

test('computeTextBoundingBox preserves horizontal anchor for center and right aligned text', () => {
  const centered = computeTextBoundingBox({
    text: 'Titulo muy largo para centrar',
    x: 200,
    y: 100,
    width: 100,
    height: 40,
    fontSize: 30,
    textAlign: 'center',
  });
  assert.ok(Math.abs((centered.x + centered.width / 2) - 250) <= 1);

  const rightAligned = computeTextBoundingBox({
    text: 'Texto alineado derecha',
    x: 200,
    y: 100,
    width: 100,
    height: 40,
    fontSize: 30,
    textAlign: 'right',
  });
  assert.equal(rightAligned.x + rightAligned.width, 300);
});

test('computeTextBoundingBox protects bottom glyphs even with tight lineHeight', () => {
  const tight = computeTextBoundingBox({
    text: 'Linea 1\nLinea 2',
    x: 0,
    y: 0,
    width: 200,
    fontSize: 40,
    lineHeight: 0.75,
  });
  // 2 * 30 = 60, but last row glyph descent must push height past 60 so bottom glyphs aren't cut off
  assert.ok(tight.height > 60, `expected glyph-safe height (${tight.height}) > 60`);
});
