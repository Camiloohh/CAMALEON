import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_THEME_CONFIG,
  THEME_PRESETS,
  buildPresetThemeConfig,
  buildThemeCssVariables,
  getContrastTextForHex,
  isLightUiSurface,
  normalizeThemeConfig,
  normalizeUiScale,
} from './theme';

test('getContrastTextForHex picks WCAG-readable foregrounds for light and dark accents', () => {
  assert.equal(getContrastTextForHex('#90de4d'), '#0a0a0a');
  assert.equal(getContrastTextForHex('#f59e0b'), '#0a0a0a');
  assert.equal(getContrastTextForHex('#06b6d4'), '#0a0a0a');
  assert.equal(getContrastTextForHex('#2563eb'), '#ffffff');
  assert.equal(getContrastTextForHex('#7c3aed'), '#ffffff');
});

test('isLightUiSurface detects light vs dark panel surfaces', () => {
  assert.equal(isLightUiSurface('#ffffff'), true);
  assert.equal(isLightUiSurface('#f8fafc'), true);
  assert.equal(isLightUiSurface('#121215'), false);
  assert.equal(isLightUiSurface('#1e2430'), false);
});

test('normalizeThemeConfig migrates legacy stored theme configs cleanly', () => {
  const legacy = {
    preset: 'camaleon-emerald',
    accentColor: '#10b981',
    mirrorColor: '#10b981',
    surfaceColor: '#0c0c0e',
    workspaceBackground: '#18181b',
  } as unknown as Partial<typeof DEFAULT_THEME_CONFIG>;

  const normalized = normalizeThemeConfig(legacy);
  assert.equal(normalized.preset, 'camaleon-lime');
  assert.equal(normalized.accentColor, '#90de4d');
  assert.equal(normalized.mirrorColor, '#90de4d');
  assert.equal(normalized.selectionColor, '#90de4d');
  assert.equal(normalized.panelColor, DEFAULT_THEME_CONFIG.panelColor);
  assert.equal(normalized.borderColor, DEFAULT_THEME_CONFIG.borderColor);
});

test('buildThemeCssVariables exposes all custom variables and Tailwind neutral mappings', () => {
  const cyan = buildPresetThemeConfig('midnight-cyan');
  const vars = buildThemeCssVariables(cyan);
  assert.equal(vars['--camaleon-accent'], '#06b6d4');
  assert.equal(vars['--camaleon-accent-contrast'], '#0a0a0a');
  assert.equal(vars['--camaleon-surface'], '#070b14');
  assert.equal(vars['--camaleon-panel'], '#0d1322');
  assert.equal(vars['--color-neutral-950'], '#070b14');
  assert.equal(vars['--color-neutral-900'], '#0d1322');
  assert.equal(vars['--camaleon-ui-polarity'], 'dark');

  const ivory = buildPresetThemeConfig('minimal-ivory');
  const ivoryVars = buildThemeCssVariables(ivory);
  assert.equal(ivoryVars['--camaleon-ui-polarity'], 'light');
  assert.equal(ivoryVars['--camaleon-accent-contrast'], '#ffffff');
  assert.equal(THEME_PRESETS.length >= 8, true);
});

test('normalizeUiScale clamps and snaps to 0.05 increments and emits --camaleon-ui-scale', () => {
  assert.equal(normalizeUiScale(undefined), 1);
  assert.equal(normalizeUiScale(0.5), 0.9);
  assert.equal(normalizeUiScale(1.8), 1.3);
  assert.equal(normalizeUiScale(1.14), 1.15);
  assert.equal(normalizeUiScale(1.2), 1.2);

  const scaled = normalizeThemeConfig({ ...DEFAULT_THEME_CONFIG, uiScale: 1.2 });
  const vars = buildThemeCssVariables(scaled);
  assert.equal(vars['--camaleon-ui-scale'], '1.2');
});
