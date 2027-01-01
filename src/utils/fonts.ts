import { CustomFont } from '../types/editor';

const STORAGE_KEY = 'camaleon_installed_fonts';
const STYLE_TAG_ID = 'camaleon-custom-fonts-style';
const DB_NAME = 'camaleon_studio_db';
const DB_VERSION = 1;
const STORE_NAME = 'custom_fonts';

export type FontCategory =
  | 'sans-serif'
  | 'serif'
  | 'display'
  | 'monospace'
  | 'script';

export interface SystemFontDefinition {
  id: string;
  name: string;
  family: string;
  category: FontCategory;
}

export const FONT_CATEGORY_LABELS: Record<FontCategory, string> = {
  'sans-serif': 'Sans-Serif',
  serif: 'Serif',
  display: 'Display',
  monospace: 'Monoespacio',
  script: 'Caligrafía',
};

export const DEFAULT_SYSTEM_FONTS: SystemFontDefinition[] = [
  // Sans-Serif (14)
  { id: 'inter', name: 'Inter', family: 'Inter, sans-serif', category: 'sans-serif' },
  { id: 'roboto', name: 'Roboto', family: 'Roboto, sans-serif', category: 'sans-serif' },
  { id: 'open-sans', name: 'Open Sans', family: "'Open Sans', sans-serif", category: 'sans-serif' },
  { id: 'montserrat', name: 'Montserrat', family: 'Montserrat, sans-serif', category: 'sans-serif' },
  { id: 'poppins', name: 'Poppins', family: 'Poppins, sans-serif', category: 'sans-serif' },
  { id: 'lato', name: 'Lato', family: 'Lato, sans-serif', category: 'sans-serif' },
  { id: 'nunito', name: 'Nunito', family: 'Nunito, sans-serif', category: 'sans-serif' },
  { id: 'raleway', name: 'Raleway', family: 'Raleway, sans-serif', category: 'sans-serif' },
  { id: 'work-sans', name: 'Work Sans', family: "'Work Sans', sans-serif", category: 'sans-serif' },
  { id: 'dm-sans', name: 'DM Sans', family: "'DM Sans', sans-serif", category: 'sans-serif' },
  { id: 'plus-jakarta-sans', name: 'Plus Jakarta Sans', family: "'Plus Jakarta Sans', sans-serif", category: 'sans-serif' },
  { id: 'space-grotesk', name: 'Space Grotesk', family: "'Space Grotesk', sans-serif", category: 'sans-serif' },
  { id: 'arial', name: 'Arial', family: 'Arial, sans-serif', category: 'sans-serif' },
  { id: 'trebuchet', name: 'Trebuchet MS', family: "'Trebuchet MS', sans-serif", category: 'sans-serif' },

  // Serif (10)
  { id: 'playfair', name: 'Playfair Display', family: "'Playfair Display', serif", category: 'serif' },
  { id: 'merriweather', name: 'Merriweather', family: 'Merriweather, serif', category: 'serif' },
  { id: 'lora', name: 'Lora', family: 'Lora, serif', category: 'serif' },
  { id: 'pt-serif', name: 'PT Serif', family: "'PT Serif', serif", category: 'serif' },
  { id: 'cormorant-garamond', name: 'Cormorant Garamond', family: "'Cormorant Garamond', serif", category: 'serif' },
  { id: 'libre-baskerville', name: 'Libre Baskerville', family: "'Libre Baskerville', serif", category: 'serif' },
  { id: 'crimson-pro', name: 'Crimson Pro', family: "'Crimson Pro', serif", category: 'serif' },
  { id: 'eb-garamond', name: 'EB Garamond', family: "'EB Garamond', serif", category: 'serif' },
  { id: 'georgia', name: 'Georgia', family: 'Georgia, serif', category: 'serif' },
  { id: 'times', name: 'Times New Roman', family: "'Times New Roman', serif", category: 'serif' },

  // Display (11)
  { id: 'cromo-nova', name: 'Cromo Nova CM', family: "'Cromo Nova CM', sans-serif", category: 'display' },
  { id: 'tinta-fractura', name: 'Tinta Fractura CM', family: "'Tinta Fractura CM', serif", category: 'display' },
  { id: 'oswald', name: 'Oswald', family: 'Oswald, sans-serif', category: 'display' },
  { id: 'bebas-neue', name: 'Bebas Neue', family: "'Bebas Neue', sans-serif", category: 'display' },
  { id: 'anton', name: 'Anton', family: 'Anton, sans-serif', category: 'display' },
  { id: 'abril-fatface', name: 'Abril Fatface', family: "'Abril Fatface', serif", category: 'display' },
  { id: 'syne', name: 'Syne', family: 'Syne, sans-serif', category: 'display' },
  { id: 'archivo-black', name: 'Archivo Black', family: "'Archivo Black', sans-serif", category: 'display' },
  { id: 'righteous', name: 'Righteous', family: 'Righteous, cursive', category: 'display' },
  { id: 'orbitron', name: 'Orbitron', family: 'Orbitron, sans-serif', category: 'display' },
  { id: 'impact', name: 'Impact', family: 'Impact, sans-serif', category: 'display' },

  // Monospace (6)
  { id: 'jetbrains-mono', name: 'JetBrains Mono', family: "'JetBrains Mono', monospace", category: 'monospace' },
  { id: 'fira-code', name: 'Fira Code', family: "'Fira Code', monospace", category: 'monospace' },
  { id: 'source-code-pro', name: 'Source Code Pro', family: "'Source Code Pro', monospace", category: 'monospace' },
  { id: 'ibm-plex-mono', name: 'IBM Plex Mono', family: "'IBM Plex Mono', monospace", category: 'monospace' },
  { id: 'space-mono', name: 'Space Mono', family: "'Space Mono', monospace", category: 'monospace' },
  { id: 'courier', name: 'Courier New', family: "'Courier New', monospace", category: 'monospace' },

  // Script / Caligrafía (7)
  { id: 'dancing-script', name: 'Dancing Script', family: "'Dancing Script', cursive", category: 'script' },
  { id: 'pacifico', name: 'Pacifico', family: 'Pacifico, cursive', category: 'script' },
  { id: 'lobster', name: 'Lobster', family: 'Lobster, cursive', category: 'script' },
  { id: 'caveat', name: 'Caveat', family: 'Caveat, cursive', category: 'script' },
  { id:'pinyon-script', name:'Pinyon Script', family:"'Pinyon Script', cursive", category:'script' },
  { id:'allura', name:'Allura', family:"'Allura', cursive", category:'script' },
  { id: 'great-vibes', name: 'Great Vibes', family: "'Great Vibes', cursive", category: 'script' },
];

export interface FontWeightOption {
  value: string;
  label: string;
  englishName: string;
}

export const FONT_WEIGHT_OPTIONS: FontWeightOption[] = [
  { value: '100', label: 'Fino', englishName: 'Thin' },
  { value: '200', label: 'Extra Ligero', englishName: 'ExtraLight' },
  { value: '300', label: 'Ligero', englishName: 'Light' },
  { value: '400', label: 'Regular', englishName: 'Regular' },
  { value: '500', label: 'Medio', englishName: 'Medium' },
  { value: '600', label: 'Semi Negrita', englishName: 'SemiBold' },
  { value: '700', label: 'Negrita', englishName: 'Bold' },
  { value: '800', label: 'Extra Negrita', englishName: 'ExtraBold' },
  { value: '900', label: 'Negro', englishName: 'Black' },
];

export function normalizeFontWeight(weight?: string | number | null): string {
  if (weight === undefined || weight === null) return '400';
  const raw = String(weight).trim().toLowerCase();
  if (!raw || raw === 'normal' || raw === 'regular') return '400';
  if (raw === 'bold') return '700';
  if (raw === 'lighter') return '300';
  if (raw === 'bolder') return '700';
  const parsed = Number.parseInt(raw, 10);
  if (Number.isFinite(parsed)) {
    const snapped = Math.max(100, Math.min(900, Math.round(parsed / 100) * 100));
    return String(snapped);
  }
  return '400';
}

export function getFontWeightOption(weight?: string | number | null): FontWeightOption {
  const normalized = normalizeFontWeight(weight);
  return FONT_WEIGHT_OPTIONS.find(opt => opt.value === normalized) || FONT_WEIGHT_OPTIONS[3];
}

const SAFE_FONT_NAME_ALLOWED_RE = /^[\p{L}\p{N} _.-]+$/u;
const SAFE_FONT_NAME_STRIP_RE = /[^\p{L}\p{N} _.-]/gu;
const ALLOWED_CSS_FONT_FORMATS = new Set([
  'truetype',
  'opentype',
  'woff',
  'woff2',
  'embedded-opentype',
  'svg',
]);
const SAFE_FONT_DATA_URL_RE =
  /^data:(?:font\/(?:ttf|otf|woff|woff2|sfnt|truetype|opentype)|application\/(?:font-ttf|font-otf|font-woff|font-woff2|font-sfnt|x-font-ttf|x-font-truetype|x-font-opentype|x-font-otf|x-font-woff|x-font-woff2|vnd\.ms-fontobject)|image\/svg\+xml);base64,[A-Za-z0-9+/=]+$/i;

export function isSafeFontFamilyName(name: string): boolean {
  if (typeof name !== 'string') return false;
  const trimmed = name.trim();
  return trimmed.length > 0 && trimmed.length <= 80 && SAFE_FONT_NAME_ALLOWED_RE.test(trimmed);
}

export function sanitizeFontFamilyName(rawName: string, fallback = ''): string {
  if (typeof rawName !== 'string') return fallback;
  const cleaned = rawName
    .replace(SAFE_FONT_NAME_STRIP_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || fallback;
}

export function isSafeFontDataUrl(dataUrl: string): boolean {
  if (typeof dataUrl !== 'string') return false;
  const trimmed = dataUrl.trim();
  return SAFE_FONT_DATA_URL_RE.test(trimmed);
}

export function isAllowedCssFontFormat(format: string): boolean {
  return typeof format === 'string' && ALLOWED_CSS_FONT_FORMATS.has(format.trim().toLowerCase());
}

export function extractPrimaryFontName(family: string): string {
  const first = family.split(',')[0] || family;
  return first.trim().replace(/^['"]|['"]$/g, '');
}

const BOOT_GOOGLE_FONT_NAMES = new Set(['inter', 'jetbrains mono', 'plus jakarta sans']);

export const DEFERRED_GOOGLE_FONT_QUERY_MAP: Record<string, string> = {
  'abril fatface': 'Abril+Fatface',
  anton: 'Anton',
  'archivo black': 'Archivo+Black',
  'bebas neue': 'Bebas+Neue',
  caveat: 'Caveat:wght@400..700',
  'cormorant garamond': 'Cormorant+Garamond:wght@300;400;500;600;700',
  'crimson pro': 'Crimson+Pro:wght@200..900',
  'dm sans': 'DM+Sans:wght@100..900',
  'dancing script': 'Dancing+Script:wght@400..700',
  'eb garamond': 'EB+Garamond:wght@400..800',
  'fira code': 'Fira+Code:wght@300..700',
  'ibm plex mono': 'IBM+Plex+Mono:wght@100;200;300;400;500;600;700',
  lato: 'Lato:wght@100;300;400;700;900',
  'libre baskerville': 'Libre+Baskerville:wght@400;700',
  lobster: 'Lobster',
  lora: 'Lora:wght@400..700',
  merriweather: 'Merriweather:wght@300;400;700;900',
  montserrat: 'Montserrat:wght@100..900',
  nunito: 'Nunito:wght@200..900',
  'open sans': 'Open+Sans:wght@300..800',
  orbitron: 'Orbitron:wght@400..900',
  oswald: 'Oswald:wght@200..700',
  'pt serif': 'PT+Serif:wght@400;700',
  pacifico: 'Pacifico',
  'playfair display': 'Playfair+Display:wght@400..900',
  poppins: 'Poppins:wght@100;200;300;400;500;600;700;800;900',
  raleway: 'Raleway:wght@100..900',
  righteous: 'Righteous',
  roboto: 'Roboto:wght@100;300;400;500;700;900',
  'source code pro': 'Source+Code+Pro:wght@200..900',
  'space grotesk': 'Space+Grotesk:wght@300..700',
  'space mono': 'Space+Mono:wght@400;700',
  syne: 'Syne:wght@400..800',
  'work sans': 'Work+Sans:wght@100..900',
};

const requestedGoogleFonts = new Set<string>(BOOT_GOOGLE_FONT_NAMES);
let allSystemGoogleFontsRequested = false;

export function buildGoogleFontsStylesheetUrl(familyNames: string[]): string | null {
  const params: string[] = [];
  const seen = new Set<string>();
  for (const rawName of familyNames) {
    const key = rawName.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    const spec = DEFERRED_GOOGLE_FONT_QUERY_MAP[key];
    if (!spec) continue;
    seen.add(key);
    params.push(`family=${spec}`);
  }
  if (params.length === 0) return null;
  return `https://fonts.googleapis.com/css2?${params.join('&')}&display=swap`;
}

export function loadGoogleFontStylesheet(familyName: string): boolean {
  const key = sanitizeFontFamilyName(extractPrimaryFontName(familyName)).toLowerCase();
  if (!key || requestedGoogleFonts.has(key) || !(key in DEFERRED_GOOGLE_FONT_QUERY_MAP)) {
    return false;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  requestedGoogleFonts.add(key);
  if (typeof document === 'undefined' || !document.head) return true;
  const href = buildGoogleFontsStylesheetUrl([key]);
  if (!href) return false;
  const linkId = `camaleon-gfont-${key.replace(/[^a-z0-9]+/g, '-')}`;
  if (document.getElementById(linkId)) return false;
  const link = document.createElement('link');
  link.id = linkId;
  link.rel = 'stylesheet';
  link.crossOrigin = 'anonymous';
  link.href = href;
  document.head.appendChild(link);
  return true;
}

export function loadAllSystemGoogleFontsOnDemand(): boolean {
  if (allSystemGoogleFontsRequested) return false;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return false;
  }
  allSystemGoogleFontsRequested = true;
  const missing = Object.keys(DEFERRED_GOOGLE_FONT_QUERY_MAP).filter(
    key => !requestedGoogleFonts.has(key)
  );
  if (missing.length === 0) return false;
  for (const key of missing) {
    requestedGoogleFonts.add(key);
  }
  if (typeof document === 'undefined' || !document.head) return true;
  const href = buildGoogleFontsStylesheetUrl(missing);
  if (!href) return false;
  const linkId = 'camaleon-gfont-catalog-batch';
  if (document.getElementById(linkId)) return false;
  const link = document.createElement('link');
  link.id = linkId;
  link.rel = 'stylesheet';
  link.crossOrigin = 'anonymous';
  link.href = href;
  document.head.appendChild(link);
  return true;
}

export function ensureFontFamilyLoaded(family: string, weight?: string | number | null): void {
  const primary = sanitizeFontFamilyName(extractPrimaryFontName(family));
  if (!primary) return;
  loadGoogleFontStylesheet(primary);
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    const normalized = weight !== undefined && weight !== null ? normalizeFontWeight(weight) : null;
    if (normalized) {
      void document.fonts.load(`${normalized} 24px "${primary}"`);
    }
    void document.fonts.load(`400 24px "${primary}"`);
    void document.fonts.load(`700 24px "${primary}"`);
  } catch {
    // Ignore malformed CSS family string
  }
}

// In-memory cache for fast synchronous access
let inMemoryCustomFonts: CustomFont[] = [];

let cachedFontDbPromise: Promise<IDBDatabase> | null = null;

/**
 * Open or reuse a single IndexedDB connection for custom font storage
 */
function openFontDatabase(): Promise<IDBDatabase> {
  if (cachedFontDbPromise) {
    return cachedFontDbPromise;
  }
  const promise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        if (cachedFontDbPromise === promise) {
          cachedFontDbPromise = null;
        }
        db.close();
      };
      db.onclose = () => {
        if (cachedFontDbPromise === promise) {
          cachedFontDbPromise = null;
        }
      };
      resolve(db);
    };
    request.onerror = () => {
      if (cachedFontDbPromise === promise) {
        cachedFontDbPromise = null;
      }
      reject(request.error);
    };
  });
  cachedFontDbPromise = promise;
  return promise;
}

/**
 * Fetch all fonts from IndexedDB
 */
export async function getAllFontsFromIndexedDB(): Promise<CustomFont[]> {
  try {
    const db = await openFontDatabase();
    return await new Promise(resolve => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = () => resolve((req.result as CustomFont[]) || []);
        req.onerror = () => resolve([]);
      } catch {
        cachedFontDbPromise = null;
        resolve([]);
      }
    });
  } catch {
    return [];
  }
}

/**
 * Store a custom font in IndexedDB
 */
export async function saveFontToIndexedDB(font: CustomFont): Promise<void> {
  try {
    const db = await openFontDatabase();
    return await new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(font);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error || req.error);
        tx.onerror = () => reject(tx.error || req.error);
      } catch (err) {
        cachedFontDbPromise = null;
        reject(err);
      }
    });
  } catch (err) {
    console.warn('Could not write font to IndexedDB:', err);
  }
}

/**
 * Delete a font from IndexedDB
 */
export async function deleteFontFromIndexedDB(id: string): Promise<void> {
  try {
    const db = await openFontDatabase();
    return await new Promise((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.delete(id);
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error || req.error);
        tx.onerror = () => reject(tx.error || req.error);
      } catch (err) {
        cachedFontDbPromise = null;
        reject(err);
      }
    });
  } catch (err) {
    console.warn('Could not delete font from IndexedDB:', err);
  }
}

/**
 * Detect font format string for CSS @font-face from filename or mime
 */
export function detectFontFormat(fileName: string, mimeType?: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase();
  switch (ext) {
    case 'ttf':
      return 'truetype';
    case 'otf':
      return 'opentype';
    case 'woff':
      return 'woff';
    case 'woff2':
      return 'woff2';
    case 'eot':
      return 'embedded-opentype';
    case 'svg':
      return 'svg';
    default:
      if (mimeType?.includes('woff2')) return 'woff2';
      if (mimeType?.includes('woff')) return 'woff';
      if (mimeType?.includes('opentype') || mimeType?.includes('otf')) return 'opentype';
      return 'truetype';
  }
}

/**
 * Clean a font name from its filename, e.g. "Montserrat-Black.otf" -> "Montserrat Black"
 */
export function cleanFontFamilyName(fileName: string): string {
  const withoutExt = fileName.replace(/\.[^/.]+$/, '');
  const clean = withoutExt
    .replace(/[-_]+/g, ' ')
    .trim();
  return sanitizeFontFamilyName(clean || withoutExt, 'Fuente Personalizada');
}

function sanitizeCustomFontEntry(font: CustomFont): CustomFont | null {
  if (!font || typeof font !== 'object') return null;
  const safeName = sanitizeFontFamilyName(font.name);
  const safeFormat = typeof font.format === 'string' ? font.format.trim().toLowerCase() : '';
  const normalizedDataUrl =
    typeof font.dataUrl === 'string'
      ? normalizeFontDataUrlMime(font.dataUrl.trim(), safeFormat, font.fileName)
      : '';
  if (!safeName || !isAllowedCssFontFormat(safeFormat) || !isSafeFontDataUrl(normalizedDataUrl)) {
    return null;
  }
  return {
    ...font,
    name: safeName,
    format: safeFormat,
    dataUrl: normalizedDataUrl,
  };
}

export function buildSafeFontFaceCss(fonts: CustomFont[]): string {
  const rules: string[] = [];
  for (const font of fonts) {
    const safeFont = sanitizeCustomFontEntry(font);
    if (!safeFont) continue;
    rules.push(`
@font-face {
  font-family: '${safeFont.name}';
  src: url('${safeFont.dataUrl}') format('${safeFont.format}');
  font-weight: normal;
  font-style: normal;
  font-display: swap;
}`);
  }
  return rules.join('\n');
}

const registeredFontFaces = new Map<string, { signature: string; face: FontFace }>();
const inFlightFontLoads = new Map<string, { signature: string; promise: Promise<void> }>();

function buildCustomFontSignature(font: CustomFont): string {
  return `${font.name}\u0000${font.format}\u0000${font.dataUrl}`;
}

export function diffRegisteredFontSignatures(
  currentSignatures: Map<string, string>,
  nextFonts: CustomFont[]
): {
  removeIds: string[];
  addFonts: CustomFont[];
} {
  const nextById = new Map<string, { font: CustomFont; signature: string }>();
  for (const font of nextFonts) {
    nextById.set(font.id, { font, signature: buildCustomFontSignature(font) });
  }
  const removeIds: string[] = [];
  for (const [id, sig] of currentSignatures.entries()) {
    const nextEntry = nextById.get(id);
    if (!nextEntry || nextEntry.signature !== sig) {
      removeIds.push(id);
    }
  }
  const addFonts: CustomFont[] = [];
  for (const [id, entry] of nextById.entries()) {
    if (currentSignatures.get(id) !== entry.signature) {
      addFonts.push(entry.font);
    }
  }
  return { removeIds, addFonts };
}

/**
 * Incrementally synchronizes custom fonts via the browser FontFace API without duplicate <style> re-parsing.
 */
export async function registerCustomFontsInDocument(fonts: CustomFont[]): Promise<void> {
  if (typeof window === 'undefined' || !('FontFace' in window) || !('fonts' in document)) {
    return;
  }

  const safeFonts = fonts
    .map(sanitizeCustomFontEntry)
    .filter((f): f is CustomFont => Boolean(f));

  const currentSignatures = new Map<string, string>();
  for (const [id, entry] of registeredFontFaces.entries()) {
    currentSignatures.set(id, entry.signature);
  }

  const { removeIds, addFonts } = diffRegisteredFontSignatures(currentSignatures, safeFonts);
  for (const id of removeIds) {
    inFlightFontLoads.delete(id);
    const prev = registeredFontFaces.get(id);
    if (prev) {
      try {
        document.fonts.delete(prev.face);
      } catch {
        // Ignore FontFaceSet removal failures
      }
      registeredFontFaces.delete(id);
    }
  }

  await Promise.all(
    addFonts.map(async safeFont => {
      const signature = buildCustomFontSignature(safeFont);
      const existingFlight = inFlightFontLoads.get(safeFont.id);
      if (existingFlight && existingFlight.signature === signature) {
        return existingFlight.promise;
      }

      const flightEntry: { signature: string; promise: Promise<void> } = {
        signature,
        promise: Promise.resolve(),
      };
      flightEntry.promise = (async () => {
        try {
          const fontFace = new FontFace(safeFont.name, `url('${safeFont.dataUrl}')`);
          const loaded = await fontFace.load();
          const currentFlight = inFlightFontLoads.get(safeFont.id);
          if (currentFlight && currentFlight !== flightEntry) {
            return;
          }
          if (registeredFontFaces.get(safeFont.id)?.signature === signature) {
            return;
          }
          const stale = registeredFontFaces.get(safeFont.id);
          if (stale) {
            document.fonts.delete(stale.face);
          }
          document.fonts.add(loaded);
          registeredFontFaces.set(safeFont.id, { signature, face: loaded });
        } catch (err) {
          console.warn(`Could not register FontFace for ${safeFont.name}:`, err);
        } finally {
          if (inFlightFontLoads.get(safeFont.id) === flightEntry) {
            inFlightFontLoads.delete(safeFont.id);
          }
        }
      })();

      inFlightFontLoads.set(safeFont.id, flightEntry);
      return flightEntry.promise;
    })
  );
}

/**
 * Synchronizes custom fonts directly into document.fonts and removes any legacy <style> duplicate.
 */
export function updateCustomFontsStyleSheet(fonts: CustomFont[]) {
  if (typeof document === 'undefined') return;

  const legacyStyleTag = document.getElementById(STYLE_TAG_ID);
  if (legacyStyleTag) {
    legacyStyleTag.remove();
  }
  void registerCustomFontsInDocument(fonts);
}

/**
 * Synchronous read of currently loaded in-memory fonts (avoids blocking boot with localStorage JSON parsing)
 */
export function loadStoredCustomFonts(): CustomFont[] {
  return inMemoryCustomFonts;
}

/**
 * Asynchronously load all stored custom fonts from IndexedDB (with one-time legacy localStorage migration)
 */
export async function loadStoredCustomFontsAsync(): Promise<CustomFont[]> {
  if (typeof window === 'undefined') return [];

  try {
    const dbFonts = await getAllFontsFromIndexedDB();
    if (dbFonts && dbFonts.length > 0) {
      const safeFonts = dbFonts
        .map(sanitizeCustomFontEntry)
        .filter((f): f is CustomFont => Boolean(f));
      inMemoryCustomFonts = safeFonts;
      updateCustomFontsStyleSheet(safeFonts);
      try {
        localStorage.removeItem(STORAGE_KEY);
      } catch {
        // Ignore storage errors
      }
      return safeFonts;
    }
  } catch (err) {
    console.warn('Error reading from IndexedDB:', err);
  }

  // One-time migration from legacy localStorage blob if IndexedDB was empty
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed: CustomFont[] = JSON.parse(raw);
      const safeFonts = Array.isArray(parsed)
        ? parsed.map(sanitizeCustomFontEntry).filter((f): f is CustomFont => Boolean(f))
        : [];
      inMemoryCustomFonts = safeFonts;
      updateCustomFontsStyleSheet(safeFonts);
      for (const font of safeFonts) {
        await saveFontToIndexedDB(font);
      }
      localStorage.removeItem(STORAGE_KEY);
      return safeFonts;
    }
  } catch (err) {
    console.warn('Failed to migrate fonts from localStorage:', err);
  }
  return [];
}

/**
 * Save custom fonts list to in-memory cache, document.fonts, and IndexedDB
 */
export async function saveCustomFontsToStorage(fonts: CustomFont[]) {
  inMemoryCustomFonts = fonts;
  updateCustomFontsStyleSheet(fonts);

  try {
    for (const font of fonts) {
      await saveFontToIndexedDB(font);
    }
  } catch (err) {
    console.warn('Error saving to IndexedDB:', err);
  }
}

export function partitionReplacedFontsByName(
  existing: CustomFont[],
  fontName: string,
  keepId?: string
): { kept: CustomFont[]; replaced: CustomFont[] } {
  const target = fontName.trim().toLowerCase();
  const kept: CustomFont[] = [];
  const replaced: CustomFont[] = [];
  for (const font of existing) {
    if (font.id !== keepId && font.name.trim().toLowerCase() === target) {
      replaced.push(font);
    } else {
      kept.push(font);
    }
  }
  return { kept, replaced };
}

export async function persistInstalledCustomFont(
  newFont: CustomFont,
  storage: {
    loadAll: () => Promise<CustomFont[]>;
    save: (font: CustomFont) => Promise<void>;
    remove: (id: string) => Promise<void>;
  } = {
    loadAll: loadStoredCustomFontsAsync,
    save: saveFontToIndexedDB,
    remove: deleteFontFromIndexedDB,
  }
): Promise<CustomFont[]> {
  // 1. Load existing fonts and delete any previous entries with the same name from IndexedDB
  const existing = await storage.loadAll();
  const { kept, replaced } = partitionReplacedFontsByName(existing, newFont.name, newFont.id);
  for (const old of replaced) {
    await storage.remove(old.id);
  }

  // 2. Store new font in IndexedDB and update memory/FontFaceSet
  await storage.save(newFont);
  const updated = [...kept.filter(f => f.id !== newFont.id), newFont];
  inMemoryCustomFonts = updated;
  updateCustomFontsStyleSheet(updated);

  return updated;
}

/**
 * Install a custom font file (.ttf, .otf, .woff, .woff2, etc.)
 */
export async function installFontFile(file: File, customName?: string): Promise<CustomFont> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Error al leer el archivo de fuente.'));
    reader.onload = async () => {
      try {
        const rawDataUrl = reader.result as string;
        const fontName = sanitizeFontFamilyName(
          (customName && customName.trim()) || cleanFontFamilyName(file.name),
          'Fuente Personalizada'
        );
        const format = detectFontFormat(file.name, file.type);
        const dataUrl = normalizeFontDataUrlMime(rawDataUrl, format, file.name);
        if (!isSafeFontDataUrl(dataUrl)) {
          throw new Error('Archivo de fuente inválido o formato no permitido.');
        }

        const newFont: CustomFont = {
          id: `font_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: fontName,
          format,
          fileName: file.name,
          fileSize: file.size,
          dataUrl,
          dateAdded: Date.now(),
        };

        await persistInstalledCustomFont(newFont);
        resolve(newFont);
      } catch (err) {
        reject(err);
      }
    };
    reader.readAsDataURL(file);
  });
}

/**
 * Uninstall a custom font by ID
 */
export async function uninstallCustomFont(id: string): Promise<CustomFont[]> {
  await deleteFontFromIndexedDB(id);
  const existing = inMemoryCustomFonts;
  const next = existing.filter(f => f.id !== id);
  inMemoryCustomFonts = next;
  updateCustomFontsStyleSheet(next);

  return next;
}

/**
 * Clears all installed custom fonts from IndexedDB, legacy localStorage, memory, and document.fonts.
 */
export async function clearAllCustomFonts(): Promise<void> {
  try {
    const db = await openFontDatabase();
    await new Promise<void>((resolve, reject) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).clear();
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error);
        tx.onerror = () => reject(tx.error);
      } catch (err) {
        cachedFontDbPromise = null;
        reject(err);
      }
    });
  } catch (err) {
    console.warn('Could not clear fonts IndexedDB store:', err);
  }
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors
  }
  inMemoryCustomFonts = [];
  updateCustomFontsStyleSheet([]);
}

/**
 * Merges custom fonts unpacked from a .cami project into local storage, IndexedDB,
 * CSS @font-face rules, and document.fonts, returning the merged font list.
 */
export async function mergeImportedCustomFonts(
  importedFonts: CustomFont[]
): Promise<CustomFont[]> {
  const existing =
    typeof window !== 'undefined' ? await loadStoredCustomFontsAsync() : [...inMemoryCustomFonts];
  if (!importedFonts || importedFonts.length === 0) {
    return existing;
  }

  const byLowerName = new Map<string, CustomFont>();
  const replacedIds: string[] = [];
  for (const font of existing) {
    const key = font.name.trim().toLowerCase();
    const prev = byLowerName.get(key);
    if (prev && prev.id !== font.id) {
      replacedIds.push(prev.id);
    }
    byLowerName.set(key, font);
  }
  for (const font of importedFonts) {
    const safeFont = sanitizeCustomFontEntry(font);
    if (!safeFont) continue;
    const key = safeFont.name.trim().toLowerCase();
    // Add imported font if missing locally (or refresh if existing had empty data)
    const prev = byLowerName.get(key);
    if (!prev || !prev.dataUrl) {
      if (prev && prev.id !== safeFont.id) {
        replacedIds.push(prev.id);
      }
      byLowerName.set(key, safeFont);
    }
  }

  for (const oldId of replacedIds) {
    await deleteFontFromIndexedDB(oldId);
  }
  const merged = Array.from(byLowerName.values());
  await saveCustomFontsToStorage(merged);
  await registerCustomFontsInDocument(merged);
  return merged;
}

const GENERIC_FONT_MIMES = new Set([
  '',
  'application/octet-stream',
  'binary/octet-stream',
  'application/x-unknown',
  'application/unknown',
]);

/**
 * Infers a standard MIME type from a custom font format or filename.
 */
export function inferFontMimeType(format: string, fileName?: string): string {
  const fmt = format.toLowerCase();
  const ext = fileName?.split('.').pop()?.toLowerCase();
  if (fmt === 'woff2' || ext === 'woff2') return 'font/woff2';
  if (fmt === 'woff' || ext === 'woff') return 'font/woff';
  if (fmt === 'opentype' || ext === 'otf') return 'font/otf';
  if (fmt === 'embedded-opentype' || ext === 'eot') return 'application/vnd.ms-fontobject';
  if (fmt === 'svg' || ext === 'svg') return 'image/svg+xml';
  return 'font/ttf';
}

/**
 * Normalizes a font MIME type so generic binary MIMEs (e.g. application/octet-stream)
 * resolve to their canonical font MIME type.
 */
export function normalizeFontMimeType(
  rawMime: string | undefined,
  format: string,
  fileName?: string
): string {
  const clean = typeof rawMime === 'string' ? rawMime.split(';')[0].trim().toLowerCase() : '';
  if (GENERIC_FONT_MIMES.has(clean)) {
    return inferFontMimeType(format, fileName);
  }
  return clean;
}

/**
 * Ensures a custom font data URL carries a specific font MIME instead of a generic
 * binary MIME such as application/octet-stream.
 */
export function normalizeFontDataUrlMime(
  dataUrl: string,
  format: string,
  fileName?: string
): string {
  if (typeof dataUrl !== 'string') return dataUrl;
  const trimmed = dataUrl.trim();
  const match = /^data:([^;,]*)(;[^,]*)?,(.*)$/i.exec(trimmed);
  if (!match) return dataUrl;
  const currentMime = match[1].trim().toLowerCase();
  if (!GENERIC_FONT_MIMES.has(currentMime)) {
    return dataUrl;
  }
  const canonicalMime = inferFontMimeType(format, fileName);
  const params = match[2] || '';
  return `data:${canonicalMime}${params},${match[3]}`;
}

/**
 * Helper to display human-readable file size (KB / MB)
 */
export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
