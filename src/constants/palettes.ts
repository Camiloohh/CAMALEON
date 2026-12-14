export interface ColorPaletteConfig {
  id: 'camaleon' | 'grayscale' | 'creative';
  name: string;
  colors: string[];
}

export interface PalettePresetOption {
  id: string;
  label: string;
  description: string;
  colors: string[];
}

export const DEFAULT_PALETTES: ColorPaletteConfig[] = [
  {
    id: 'camaleon',
    name: 'Paleta Camaleon',
    colors: [
      '#90de4d',
      '#10b981',
      '#06b6d4',
      '#0284c7',
      '#3b82f6',
      '#6366f1',
      '#8b5cf6',
      '#d946ef',
      '#f43f5e',
      '#ef4444',
      '#f97316',
      '#eab308',
    ],
  },
  {
    id: 'grayscale',
    name: 'Escala de Grises',
    colors: [
      '#ffffff',
      '#f4f4f5',
      '#e4e4e7',
      '#d4d4d8',
      '#a1a1aa',
      '#71717a',
      '#52525b',
      '#3f3f46',
      '#27272a',
      '#18181b',
      '#09090b',
      '#000000',
    ],
  },
  {
    id: 'creative',
    name: 'Muestras Creativas',
    colors: [
      '#fee2e2', '#ffedd5', '#fef9c3', '#dcfce7', '#ccfbf1', '#e0e7ff', '#ede9fe', '#fce7f3',
      '#f87171', '#fb923c', '#facc15', '#4ade80', '#2dd4bf', '#818cf8', '#c084fc', '#f472b6',
      '#991b1b', '#9a3412', '#854d0e', '#166534', '#115e59', '#3730a3', '#581c87', '#831843',
    ],
  },
];

export const PALETTE_PRESET_OPTIONS: PalettePresetOption[] = [
  {
    id: 'preset_camaleon',
    label: 'Camaleón Original',
    description: 'Espectro vibrante optimizado para interfaz e ilustración',
    colors: [...DEFAULT_PALETTES[0].colors],
  },
  {
    id: 'preset_grayscale',
    label: 'Escala de Grises Pro',
    description: '12 pasos neutros calibrados del blanco puro al negro',
    colors: [...DEFAULT_PALETTES[1].colors],
  },
  {
    id: 'preset_creative',
    label: 'Muestras Creativas',
    description: '24 tonos en 3 intensidades: pastel, medio y profundo',
    colors: [...DEFAULT_PALETTES[2].colors],
  },
  {
    id: 'preset_neon_cyber',
    label: 'Neón Cyber',
    description: 'Acentos eléctricos y cian/magenta de alto contraste',
    colors: [
      '#00f5d4', '#00bbf9', '#3a86ff', '#8338ec', '#ff006e', '#fb5607',
      '#ffbe0b', '#90de4d', '#7209b7', '#f72585', '#4cc9f0', '#0a0a0f',
    ],
  },
  {
    id: 'preset_earth_organic',
    label: 'Tierra & Orgánico',
    description: 'Tonos cálidos naturales, terracota, oliva y arena',
    colors: [
      '#f5ebe0', '#e3d5ca', '#d5bdaf', '#ddb892', '#b08968', '#7f5539',
      '#606c38', '#283618', '#bc6c25', '#dda15e', '#9c6644', '#3d405b',
    ],
  },
  {
    id: 'preset_pastel_soft',
    label: 'Pasteles Suaves',
    description: 'Colores ligeros para fondos, UI amable y editorial',
    colors: [
      '#ffd6e0', '#ffef9f', '#c1fba4', '#7bf1a8', '#90f1ef', '#cdb4db',
      '#ffc8dd', '#bde0fe', '#a2d2ff', '#fde4cf', '#fbf8cc', '#f1c0e8',
    ],
  },
  {
    id: 'preset_retro_vintage',
    label: 'Retro Vintage',
    description: 'Paleta cinematográfica de los años 70 y 80',
    colors: [
      '#264653', '#2a9d8f', '#e9c46a', '#f4a261', '#e76f51', '#6d597a',
      '#b56576', '#e56b6f', '#eaac8b', '#355070', '#f1faee', '#1d3557',
    ],
  },
];

export const PALETTES_STORAGE_KEY = 'camaleon_custom_palettes_v1';

export function normalizeHexColor(value: string): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  const match3 = /^#?([0-9a-fA-F]{3})$/.exec(trimmed);
  if (match3) {
    const [r, g, b] = match3[1].split('');
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  const match6 = /^#?([0-9a-fA-F]{6})$/.exec(trimmed);
  if (match6) {
    return `#${match6[1]}`.toLowerCase();
  }
  return null;
}

export function sanitizePalettes(raw: unknown): ColorPaletteConfig[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_PALETTES.map(p => ({ ...p, colors: [...p.colors] }));
  }

  return DEFAULT_PALETTES.map((def, idx) => {
    const candidate = raw.find((item: any) => item && item.id === def.id) || raw[idx];
    if (!candidate || typeof candidate !== 'object') {
      return { ...def, colors: [...def.colors] };
    }
    const name =
      typeof candidate.name === 'string' && candidate.name.trim().length > 0
        ? candidate.name.trim().slice(0, 40)
        : def.name;

    const cleanColors = Array.isArray(candidate.colors)
      ? candidate.colors
          .map((c: unknown) => normalizeHexColor(String(c)))
          .filter((c: string | null): c is string => Boolean(c))
      : [];

    return {
      id: def.id,
      name,
      colors: cleanColors.length > 0 ? cleanColors.slice(0, 48) : [...def.colors],
    };
  });
}

export function loadStoredPalettes(): ColorPaletteConfig[] {
  try {
    const raw = localStorage.getItem(PALETTES_STORAGE_KEY);
    if (!raw) return DEFAULT_PALETTES.map(p => ({ ...p, colors: [...p.colors] }));
    return sanitizePalettes(JSON.parse(raw));
  } catch {
    return DEFAULT_PALETTES.map(p => ({ ...p, colors: [...p.colors] }));
  }
}

export function saveStoredPalettes(palettes: ColorPaletteConfig[]): ColorPaletteConfig[] {
  const sanitized = sanitizePalettes(palettes);
  try {
    localStorage.setItem(PALETTES_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage quota errors
  }
  return sanitized;
}
