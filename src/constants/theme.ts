export interface GeneralPreferences {
  showRulers: boolean;
  pixelSnapping: boolean;
  showTransparencyGrid: boolean;
  mirrorEnabled: boolean;
  showMirrorAxis: boolean;
  lockMirrorAxis: boolean;
}

export type ThemePresetId =
  | 'camaleon-lime'
  | 'blender-dark'
  | 'midnight-cyan'
  | 'obsidian-purple'
  | 'graphite-amber'
  | 'carbon-rose'
  | 'studio-light'
  | 'minimal-ivory'
  | 'custom';

export interface ThemeConfig {
  preset: ThemePresetId;
  accentColor: string; // Primary accent color (active tools, buttons, sliders, indicators)
  selectionColor: string; // Canvas selection, transform boxes, and active vector outlines
  mirrorColor: string; // Symmetry line color
  mirrorLineStyle: 'solid' | 'dashed';
  workspaceBackground: string; // Background color of the canvas workspace
  workspaceGrid: boolean;
  workspaceGridColor: string;
  canvasBorderColor: string; // Border frame around the document canvas
  surfaceColor: string; // Topbar, toolbar, tabs bar, and status bar background
  panelColor: string; // Sidebars, options bar, dropdowns, and floating modals background
  cardColor: string; // Cards, inputs, secondary buttons, and hover surfaces
  borderColor: string; // Panel dividers and subtle 1px strokes
  textPrimaryColor: string; // Main headings, labels, and active text
  textMutedColor: string; // Secondary labels, hints, and shortcuts
  sliderTrackColor: string; // 'auto' or explicit hex for unfilled slider rail
  uiScale?: number; // UI text scale multiplier (0.90 - 1.30, default 1)
}

export interface PresetDefinition {
  id: ThemePresetId;
  name: string;
  category: 'Oscuro' | 'Claro' | 'Personalizado';
  accentColor: string;
  selectionColor: string;
  mirrorColor: string;
  workspaceBackground: string;
  workspaceGridColor: string;
  canvasBorderColor: string;
  surfaceColor: string;
  panelColor: string;
  cardColor: string;
  borderColor: string;
  textPrimaryColor: string;
  textMutedColor: string;
  sliderTrackColor: string;
  preview: {
    accent: string;
    workspace: string;
    surface: string;
    panel: string;
  };
}

export const THEME_PRESETS: PresetDefinition[] = [
  {
    id: 'camaleon-lime',
    name: 'Camaleón Lima',
    category: 'Oscuro',
    accentColor: '#90de4d',
    selectionColor: '#90de4d',
    mirrorColor: '#90de4d',
    workspaceBackground: '#18181b',
    workspaceGridColor: '#27272a',
    canvasBorderColor: '#3f3f46',
    surfaceColor: '#09090b',
    panelColor: '#121215',
    cardColor: '#202024',
    borderColor: '#27272a',
    textPrimaryColor: '#f4f4f5',
    textMutedColor: '#a1a1aa',
    sliderTrackColor: 'auto',
    preview: {
      accent: '#90de4d',
      workspace: '#18181b',
      surface: '#09090b',
      panel: '#121215',
    },
  },
  {
    id: 'blender-dark',
    name: 'Blender 4 Dark',
    category: 'Oscuro',
    accentColor: '#ea7600',
    selectionColor: '#ff9a2e',
    mirrorColor: '#ea7600',
    workspaceBackground: '#303030',
    workspaceGridColor: '#3f3f3f',
    canvasBorderColor: '#525252',
    surfaceColor: '#1b1b1b',
    panelColor: '#242424',
    cardColor: '#333333',
    borderColor: '#3d3d3d',
    textPrimaryColor: '#efefef',
    textMutedColor: '#a3a3a3',
    sliderTrackColor: 'auto',
    preview: {
      accent: '#ea7600',
      workspace: '#303030',
      surface: '#1b1b1b',
      panel: '#242424',
    },
  },
  {
    id: 'midnight-cyan',
    name: 'Midnight Cian',
    category: 'Oscuro',
    accentColor: '#06b6d4',
    selectionColor: '#22d3ee',
    mirrorColor: '#06b6d4',
    workspaceBackground: '#0f172a',
    workspaceGridColor: '#1e293b',
    canvasBorderColor: '#334155',
    surfaceColor: '#070b14',
    panelColor: '#0d1322',
    cardColor: '#182238',
    borderColor: '#1e293b',
    textPrimaryColor: '#f1f5f9',
    textMutedColor: '#94a3b8',
    sliderTrackColor: 'auto',
    preview: {
      accent: '#06b6d4',
      workspace: '#0f172a',
      surface: '#070b14',
      panel: '#0d1322',
    },
  },
  {
    id: 'obsidian-purple',
    name: 'Obsidian Púrpura',
    category: 'Oscuro',
    accentColor: '#a855f7',
    selectionColor: '#c084fc',
    mirrorColor: '#a855f7',
    workspaceBackground: '#14121d',
    workspaceGridColor: '#241e33',
    canvasBorderColor: '#3b3054',
    surfaceColor: '#0b0910',
    panelColor: '#120f1a',
    cardColor: '#1e192b',
    borderColor: '#2a223b',
    textPrimaryColor: '#f3e8ff',
    textMutedColor: '#a79cb8',
    sliderTrackColor: 'auto',
    preview: {
      accent: '#a855f7',
      workspace: '#14121d',
      surface: '#0b0910',
      panel: '#120f1a',
    },
  },
  {
    id: 'graphite-amber',
    name: 'Grafito & Ámbar',
    category: 'Oscuro',
    accentColor: '#f59e0b',
    selectionColor: '#fbbf24',
    mirrorColor: '#f59e0b',
    workspaceBackground: '#262626',
    workspaceGridColor: '#3a3a3a',
    canvasBorderColor: '#525252',
    surfaceColor: '#141414',
    panelColor: '#1c1c1c',
    cardColor: '#2a2a2a',
    borderColor: '#363636',
    textPrimaryColor: '#fafafa',
    textMutedColor: '#a3a3a3',
    sliderTrackColor: 'auto',
    preview: {
      accent: '#f59e0b',
      workspace: '#262626',
      surface: '#141414',
      panel: '#1c1c1c',
    },
  },
  {
    id: 'carbon-rose',
    name: 'Carbón & Carmesí',
    category: 'Oscuro',
    accentColor: '#f43f5e',
    selectionColor: '#fb7185',
    mirrorColor: '#f43f5e',
    workspaceBackground: '#171418',
    workspaceGridColor: '#2a2229',
    canvasBorderColor: '#453543',
    surfaceColor: '#0d0a0d',
    panelColor: '#151116',
    cardColor: '#241d25',
    borderColor: '#322833',
    textPrimaryColor: '#fff1f2',
    textMutedColor: '#b5a2aa',
    sliderTrackColor: 'auto',
    preview: {
      accent: '#f43f5e',
      workspace: '#171418',
      surface: '#0d0a0d',
      panel: '#151116',
    },
  },
  {
    id: 'studio-light',
    name: 'Estudio Gris Claro',
    category: 'Claro',
    accentColor: '#2563eb',
    selectionColor: '#2563eb',
    mirrorColor: '#2563eb',
    workspaceBackground: '#cbd5e1',
    workspaceGridColor: '#94a3b8',
    canvasBorderColor: '#64748b',
    surfaceColor: '#1e2430',
    panelColor: '#262e3d',
    cardColor: '#333d50',
    borderColor: '#3f4b61',
    textPrimaryColor: '#f8fafc',
    textMutedColor: '#94a3b8',
    sliderTrackColor: 'auto',
    preview: {
      accent: '#2563eb',
      workspace: '#cbd5e1',
      surface: '#1e2430',
      panel: '#262e3d',
    },
  },
  {
    id: 'minimal-ivory',
    name: 'Estudio Blanco Puro',
    category: 'Claro',
    accentColor: '#0369a1',
    selectionColor: '#0369a1',
    mirrorColor: '#0369a1',
    workspaceBackground: '#e2e8f0',
    workspaceGridColor: '#cbd5e1',
    canvasBorderColor: '#94a3b8',
    surfaceColor: '#f8fafc',
    panelColor: '#ffffff',
    cardColor: '#f1f5f9',
    borderColor: '#cbd5e1',
    textPrimaryColor: '#0f172a',
    textMutedColor: '#475569',
    sliderTrackColor: '#cbd5e1',
    preview: {
      accent: '#0369a1',
      workspace: '#e2e8f0',
      surface: '#f8fafc',
      panel: '#ffffff',
    },
  },
];

export const DEFAULT_GENERAL_PREFERENCES: GeneralPreferences = {
  showRulers: true,
  pixelSnapping: true,
  showTransparencyGrid: true,
  mirrorEnabled: false,
  showMirrorAxis: true,
  lockMirrorAxis: false,
};

export const DEFAULT_THEME_CONFIG: ThemeConfig = {
  preset: 'camaleon-lime',
  accentColor: '#90de4d',
  selectionColor: '#90de4d',
  mirrorColor: '#90de4d',
  mirrorLineStyle: 'solid',
  workspaceBackground: '#18181b',
  workspaceGrid: true,
  workspaceGridColor: '#27272a',
  canvasBorderColor: '#3f3f46',
  surfaceColor: '#09090b',
  panelColor: '#121215',
  cardColor: '#202024',
  borderColor: '#27272a',
  textPrimaryColor: '#f4f4f5',
  textMutedColor: '#a1a1aa',
  sliderTrackColor: 'auto',
  uiScale: 1,
};

export function normalizeUiScale(raw?: unknown): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return 1;
  const clamped = Math.max(0.9, Math.min(1.3, num));
  return Math.round(clamped * 20) / 20;
}

export function isValidHexColor(val: unknown): val is string {
  return typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim());
}

export function parseHexRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim();
  const m = /^#([0-9a-fA-F]{6})$/.exec(clean);
  if (m) {
    return {
      r: parseInt(m[1].slice(0, 2), 16),
      g: parseInt(m[1].slice(2, 4), 16),
      b: parseInt(m[1].slice(4, 6), 16),
    };
  }
  const short = /^#([0-9a-fA-F]{3})$/.exec(clean);
  if (short) {
    return {
      r: parseInt(short[1][0] + short[1][0], 16),
      g: parseInt(short[1][1] + short[1][1], 16),
      b: parseInt(short[1][2] + short[1][2], 16),
    };
  }
  return null;
}

export function getRelativeLuminance(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 0;
  const toLinear = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b);
}

/**
 * Returns '#0a0a0a' or '#ffffff' maximizing WCAG contrast against `bgHex`.
 */
export function getContrastTextForHex(bgHex: string): '#0a0a0a' | '#ffffff' {
  const lum = getRelativeLuminance(bgHex);
  return lum > 0.179 ? '#0a0a0a' : '#ffffff';
}

export function isLightUiSurface(hex: string): boolean {
  return getRelativeLuminance(hex) > 0.38;
}

export function buildPresetThemeConfig(
  presetId: ThemePresetId,
  overrides?: Partial<ThemeConfig>
): ThemeConfig {
  const preset = THEME_PRESETS.find(p => p.id === presetId) ?? THEME_PRESETS[0];
  return {
    preset: preset.id,
    accentColor: preset.accentColor,
    selectionColor: preset.selectionColor,
    mirrorColor: preset.mirrorColor,
    mirrorLineStyle: overrides?.mirrorLineStyle ?? 'solid',
    workspaceBackground: preset.workspaceBackground,
    workspaceGrid: overrides?.workspaceGrid ?? true,
    workspaceGridColor: preset.workspaceGridColor,
    canvasBorderColor: preset.canvasBorderColor,
    surfaceColor: preset.surfaceColor,
    panelColor: preset.panelColor,
    cardColor: preset.cardColor,
    borderColor: preset.borderColor,
    textPrimaryColor: preset.textPrimaryColor,
    textMutedColor: preset.textMutedColor,
    sliderTrackColor: preset.sliderTrackColor,
    uiScale: normalizeUiScale(overrides?.uiScale),
    ...overrides,
  };
}

export function normalizeThemeConfig(raw?: Partial<ThemeConfig> | null): ThemeConfig {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_THEME_CONFIG };

  let presetId: ThemePresetId =
    raw.preset && (raw.preset === 'custom' || THEME_PRESETS.some(p => p.id === raw.preset))
      ? raw.preset
      : 'camaleon-lime';

  let accentColor = isValidHexColor(raw.accentColor) ? raw.accentColor : DEFAULT_THEME_CONFIG.accentColor;
  let mirrorColor = isValidHexColor(raw.mirrorColor) ? raw.mirrorColor : accentColor;

  if (accentColor === '#10b981' || (raw.preset as string) === 'camaleon-emerald') {
    accentColor = '#90de4d';
    presetId = 'camaleon-lime';
  }
  if (mirrorColor === '#10b981') {
    mirrorColor = '#90de4d';
  }

  const basePreset =
    presetId !== 'custom'
      ? THEME_PRESETS.find(p => p.id === presetId) ?? THEME_PRESETS[0]
      : THEME_PRESETS[0];

  const surfaceColor = isValidHexColor(raw.surfaceColor)
    ? raw.surfaceColor
    : basePreset.surfaceColor;

  // Migrate old configs cleanly where surfaceColor was '#0c0c0e' or custom dark/light
  const panelColor = isValidHexColor(raw.panelColor)
    ? raw.panelColor
    : presetId === 'custom' && isValidHexColor(raw.surfaceColor)
    ? raw.surfaceColor
    : basePreset.panelColor;

  const cardColor = isValidHexColor(raw.cardColor) ? raw.cardColor : basePreset.cardColor;
  const borderColor = isValidHexColor(raw.borderColor) ? raw.borderColor : basePreset.borderColor;
  const textPrimaryColor = isValidHexColor(raw.textPrimaryColor)
    ? raw.textPrimaryColor
    : isLightUiSurface(panelColor)
    ? '#0f172a'
    : basePreset.textPrimaryColor;
  const textMutedColor = isValidHexColor(raw.textMutedColor)
    ? raw.textMutedColor
    : isLightUiSurface(panelColor)
    ? '#475569'
    : basePreset.textMutedColor;

  const selectionColor = isValidHexColor(raw.selectionColor) ? raw.selectionColor : accentColor;
  const workspaceBackground = isValidHexColor(raw.workspaceBackground)
    ? raw.workspaceBackground
    : basePreset.workspaceBackground;
  const workspaceGridColor = isValidHexColor(raw.workspaceGridColor)
    ? raw.workspaceGridColor
    : basePreset.workspaceGridColor;
  const canvasBorderColor = isValidHexColor(raw.canvasBorderColor)
    ? raw.canvasBorderColor
    : basePreset.canvasBorderColor;

  const sliderTrackColor =
    raw.sliderTrackColor === 'auto' || isValidHexColor(raw.sliderTrackColor)
      ? raw.sliderTrackColor
      : basePreset.sliderTrackColor;

  return {
    preset: presetId,
    accentColor,
    selectionColor,
    mirrorColor,
    mirrorLineStyle: raw.mirrorLineStyle === 'dashed' ? 'dashed' : 'solid',
    workspaceBackground,
    workspaceGrid: typeof raw.workspaceGrid === 'boolean' ? raw.workspaceGrid : true,
    workspaceGridColor,
    canvasBorderColor,
    surfaceColor,
    panelColor,
    cardColor,
    borderColor,
    textPrimaryColor,
    textMutedColor,
    sliderTrackColor,
    uiScale: normalizeUiScale(raw.uiScale),
  };
}

export function buildThemeCssVariables(rawTheme: ThemeConfig): Record<string, string> {
  const theme = normalizeThemeConfig(rawTheme);
  const accentContrast = getContrastTextForHex(theme.accentColor);
  const selectionContrast = getContrastTextForHex(theme.selectionColor);
  const lightUi = isLightUiSurface(theme.panelColor);

  const sliderTrack =
    theme.sliderTrackColor === 'auto'
      ? `color-mix(in srgb, ${theme.accentColor} 24%, ${theme.cardColor})`
      : theme.sliderTrackColor;

  return {
    '--camaleon-accent': theme.accentColor,
    '--camaleon-accent-contrast': accentContrast,
    '--camaleon-selection': theme.selectionColor,
    '--camaleon-selection-contrast': selectionContrast,
    '--camaleon-mirror': theme.mirrorColor,
    '--camaleon-workspace': theme.workspaceBackground,
    '--camaleon-home-background': isLightUiSurface(theme.workspaceBackground) === lightUi
      ? theme.workspaceBackground
      : `color-mix(in srgb, ${theme.panelColor} 88%, ${theme.workspaceBackground})`,
    '--camaleon-workspace-grid': theme.workspaceGridColor,
    '--camaleon-canvas-border': theme.canvasBorderColor,
    '--camaleon-surface': theme.surfaceColor,
    '--camaleon-panel': theme.panelColor,
    '--camaleon-card': theme.cardColor,
    '--camaleon-border': theme.borderColor,
    '--camaleon-text': theme.textPrimaryColor,
    '--camaleon-text-muted': theme.textMutedColor,
    '--camaleon-slider-track': sliderTrack,
    // Map Tailwind v4 neutral palette variables so all panels, modals, inputs, and text honor theme customization
    '--color-neutral-950': theme.surfaceColor,
    '--color-neutral-900': theme.panelColor,
    '--color-neutral-800': theme.cardColor,
    '--color-neutral-700': theme.borderColor,
    '--color-neutral-600': `color-mix(in srgb, ${theme.borderColor} 65%, ${theme.textMutedColor})`,
    '--color-neutral-500': theme.textMutedColor,
    '--color-neutral-400': `color-mix(in srgb, ${theme.textMutedColor} 78%, ${theme.textPrimaryColor})`,
    '--color-neutral-300': `color-mix(in srgb, ${theme.textPrimaryColor} 76%, ${theme.textMutedColor})`,
    '--color-neutral-200': `color-mix(in srgb, ${theme.textPrimaryColor} 90%, ${theme.textMutedColor})`,
    '--color-neutral-100': theme.textPrimaryColor,
    '--camaleon-ui-polarity': lightUi ? 'light' : 'dark',
    '--camaleon-ui-scale': String(normalizeUiScale(theme.uiScale)),
  };
}

export function applyThemeToDocument(theme: ThemeConfig): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const vars = buildThemeCssVariables(theme);
  for (const [key, value] of Object.entries(vars)) {
    root.style.setProperty(key, value);
  }
  root.setAttribute('data-ui-polarity', vars['--camaleon-ui-polarity'] || 'dark');
}

const STORAGE_KEY_PREFS = 'camaleon_general_preferences_v4';
const STORAGE_KEY_THEME = 'camaleon_theme_config_v4';

export const loadStoredPreferences = (): GeneralPreferences => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_PREFS);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_GENERAL_PREFERENCES, ...parsed };
    }
  } catch (err) {
    console.warn('Error loading preferences from localStorage:', err);
  }
  return DEFAULT_GENERAL_PREFERENCES;
};

export const saveStoredPreferences = (prefs: GeneralPreferences): void => {
  try {
    localStorage.setItem(STORAGE_KEY_PREFS, JSON.stringify(prefs));
  } catch (err) {
    console.warn('Error saving preferences to localStorage:', err);
  }
};

export const loadStoredTheme = (): ThemeConfig => {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_THEME);
    if (raw) {
      const parsed = JSON.parse(raw);
      return normalizeThemeConfig(parsed);
    }
  } catch (err) {
    console.warn('Error loading theme from localStorage:', err);
  }
  return { ...DEFAULT_THEME_CONFIG };
};

export const saveStoredTheme = (theme: ThemeConfig): void => {
  try {
    localStorage.setItem(STORAGE_KEY_THEME, JSON.stringify(normalizeThemeConfig(theme)));
  } catch (err) {
    console.warn('Error saving theme to localStorage:', err);
  }
};
