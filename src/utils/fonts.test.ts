import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SYSTEM_FONTS,
  FONT_CATEGORY_LABELS,
  FONT_WEIGHT_OPTIONS,
  buildGoogleFontsStylesheetUrl,
  buildSafeFontFaceCss,
  diffRegisteredFontSignatures,
  extractPrimaryFontName,
  getFontWeightOption,
  isSafeFontDataUrl,
  isSafeFontFamilyName,
  normalizeFontWeight,
  partitionReplacedFontsByName,
  persistInstalledCustomFont,
  sanitizeFontFamilyName,
  FontCategory,
} from './fonts';
import type { CustomFont } from '../types/editor';

test('DEFAULT_SYSTEM_FONTS provides exactly 44 unique categorized built-in fonts', () => {
  assert.equal(DEFAULT_SYSTEM_FONTS.length, 44);

  const ids = new Set<string>();
  const names = new Set<string>();
  const allowedCategories = new Set<FontCategory>(Object.keys(FONT_CATEGORY_LABELS) as FontCategory[]);

  for (const font of DEFAULT_SYSTEM_FONTS) {
    assert.ok(font.id.trim().length > 0);
    assert.ok(font.name.trim().length > 0);
    assert.ok(font.family.trim().length > 0);
    assert.ok(allowedCategories.has(font.category), `Unexpected category: ${font.category}`);
    assert.ok(!ids.has(font.id), `Duplicate font id: ${font.id}`);
    assert.ok(!names.has(font.name), `Duplicate font name: ${font.name}`);
    ids.add(font.id);
    names.add(font.name);
  }
});

test('extractPrimaryFontName strips CSS quotes and fallback stacks accurately', () => {
  assert.equal(extractPrimaryFontName("'Playfair Display', serif"), 'Playfair Display');
  assert.equal(extractPrimaryFontName('"JetBrains Mono", monospace'), 'JetBrains Mono');
  assert.equal(extractPrimaryFontName('Inter, sans-serif'), 'Inter');
  assert.equal(extractPrimaryFontName('Oswald'), 'Oswald');
});

test('normalizeFontWeight and getFontWeightOption normalize CSS aliases and numeric weights', () => {
  assert.equal(FONT_WEIGHT_OPTIONS.length, 9);
  assert.equal(normalizeFontWeight(undefined), '400');
  assert.equal(normalizeFontWeight('normal'), '400');
  assert.equal(normalizeFontWeight('bold'), '700');
  assert.equal(normalizeFontWeight('lighter'), '300');
  assert.equal(normalizeFontWeight('bolder'), '700');
  assert.equal(normalizeFontWeight('900'), '900');
  assert.equal(normalizeFontWeight(250), '300');
  assert.equal(normalizeFontWeight(50), '100');
  assert.equal(normalizeFontWeight(1200), '900');
  assert.equal(getFontWeightOption('bold').label, 'Negrita');
  assert.equal(getFontWeightOption('100').label, 'Fino');
});

test('partitionReplacedFontsByName and persistInstalledCustomFont delete replaced duplicates from storage', async () => {
  const fakeDb = new Map<string, CustomFont>();
  const oldFont: CustomFont = {
    id: 'font_old_1',
    name: 'Brand Sans',
    format: 'truetype',
    fileName: 'BrandSans.ttf',
    fileSize: 1024,
    dataUrl: 'data:font/ttf;base64,AAA=',
    dateAdded: 100,
  };
  const otherFont: CustomFont = {
    id: 'font_other',
    name: 'Display Serif',
    format: 'opentype',
    fileName: 'DisplaySerif.otf',
    fileSize: 2048,
    dataUrl: 'data:font/otf;base64,BBB=',
    dateAdded: 200,
  };
  fakeDb.set(oldFont.id, oldFont);
  fakeDb.set(otherFont.id, otherFont);

  const part = partitionReplacedFontsByName([oldFont, otherFont], '  brand sans ', 'font_new_2');
  assert.deepEqual(part.kept.map(f => f.id), ['font_other']);
  assert.deepEqual(part.replaced.map(f => f.id), ['font_old_1']);

  const newFont: CustomFont = {
    id: 'font_new_2',
    name: 'brand sans',
    format: 'woff2',
    fileName: 'BrandSans-v2.woff2',
    fileSize: 1500,
    dataUrl: 'data:font/woff2;base64,CCC=',
    dateAdded: 300,
  };

  const removedIds: string[] = [];
  const updated = await persistInstalledCustomFont(newFont, {
    loadAll: async () => Array.from(fakeDb.values()),
    save: async font => {
      fakeDb.set(font.id, font);
    },
    remove: async id => {
      removedIds.push(id);
      fakeDb.delete(id);
    },
  });

  assert.deepEqual(removedIds, ['font_old_1']);
  assert.deepEqual(updated.map(f => f.id), ['font_other', 'font_new_2']);
  assert.deepEqual(
    Array.from(fakeDb.values()).map(f => f.id).sort(),
    ['font_new_2', 'font_other']
  );
});

test('sanitizeFontFamilyName, isSafeFontFamilyName, and buildSafeFontFaceCss block CSS injection payloads', () => {
  const maliciousName = "Evil'; } body { background: url(https://evil.example/leak); } @font-face { font-family: 'x";
  assert.equal(isSafeFontFamilyName(maliciousName), false);
  assert.equal(isSafeFontFamilyName('Montserrat Bold_2.0'), true);

  const cleaned = sanitizeFontFamilyName(maliciousName);
  assert.doesNotMatch(cleaned, /['";{}():/\\]/);

  assert.equal(isSafeFontDataUrl('data:font/woff2;base64,d09GMgABAAAAAA=='), true);
  assert.equal(isSafeFontDataUrl("data:font/woff2;base64,AAA'); } body { color: red; } /*"), false);
  assert.equal(isSafeFontDataUrl('https://evil.example/font.woff2'), false);

  const css = buildSafeFontFaceCss([
    {
      id: 'bad_url',
      name: 'Valid Name',
      format: 'woff2',
      fileName: 'valid.woff2',
      fileSize: 16,
      dataUrl: 'https://evil.example/steal.woff2',
      dateAdded: 1,
    },
    {
      id: 'bad_format',
      name: 'Valid Name 2',
      format: "woff2'); } body { background: red } /*",
      fileName: 'valid2.woff2',
      fileSize: 16,
      dataUrl: 'data:font/woff2;base64,AAA=',
      dateAdded: 1,
    },
    {
      id: 'injected_name',
      name: maliciousName,
      format: 'woff2',
      fileName: 'hack.woff2',
      fileSize: 16,
      dataUrl: 'data:font/woff2;base64,AAA=',
      dateAdded: 1,
    },
  ]);

  assert.doesNotMatch(css, /https:\/\/evil\.example/);
  assert.doesNotMatch(css, /background:\s*red/);
  assert.equal(css.includes('@font-face'), true);
  assert.equal((css.match(/@font-face/g) || []).length, 1);
});

test('buildGoogleFontsStylesheetUrl deduplicates deferred families and excludes boot/unknown fonts', () => {
  assert.equal(buildGoogleFontsStylesheetUrl(['Inter', 'Arial', 'Unknown Font']), null);

  const url = buildGoogleFontsStylesheetUrl([
    'Playfair Display',
    '  playfair display ',
    'Roboto',
    'Inter',
  ]);
  assert.equal(
    url,
    'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400..900&family=Roboto:wght@100;300;400;500;700;900&display=swap'
  );
});

test('diffRegisteredFontSignatures identifies removed, modified, and unchanged fonts incrementally', () => {
  const fontA: CustomFont = {
    id: 'font_a',
    name: 'Alpha',
    format: 'woff2',
    fileName: 'alpha.woff2',
    fileSize: 100,
    dataUrl: 'data:font/woff2;base64,AAA=',
    dateAdded: 1,
  };
  const fontB: CustomFont = {
    id: 'font_b',
    name: 'Beta',
    format: 'woff2',
    fileName: 'beta.woff2',
    fileSize: 200,
    dataUrl: 'data:font/woff2;base64,BBB=',
    dateAdded: 2,
  };
  const fontBModified: CustomFont = {
    ...fontB,
    dataUrl: 'data:font/woff2;base64,BBB2=',
  };
  const fontC: CustomFont = {
    id: 'font_c',
    name: 'Gamma',
    format: 'truetype',
    fileName: 'gamma.ttf',
    fileSize: 300,
    dataUrl: 'data:font/ttf;base64,CCC=',
    dateAdded: 3,
  };

  const currentSignatures = new Map<string, string>([
    [fontA.id, `${fontA.name}\u0000${fontA.format}\u0000${fontA.dataUrl}`],
    [fontB.id, `${fontB.name}\u0000${fontB.format}\u0000${fontB.dataUrl}`],
    ['font_removed', 'Old\u0000woff2\u0000data:font/woff2;base64,OLD='],
  ]);

  const diff = diffRegisteredFontSignatures(currentSignatures, [fontA, fontBModified, fontC]);
  assert.deepEqual(diff.removeIds.sort(), ['font_b', 'font_removed']);
  assert.deepEqual(
    diff.addFonts.map(f => f.id),
    ['font_b', 'font_c']
  );
});
