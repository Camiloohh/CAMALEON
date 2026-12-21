import React, { useState, useEffect, useMemo, useRef } from 'react';
import { KeyboardShortcutsConfig } from '../../types/editor';
import {
  CTRL_SHIFT_SHORTCUT_KEYS,
  CTRL_SHORTCUT_KEYS,
  DEFAULT_KEYBOARD_SHORTCUTS,
  RESERVED_CTRL_SHIFT_SHORTCUTS,
  RESERVED_CTRL_SHORTCUTS,
  SHIFT_SHORTCUT_KEYS,
  normalizeShortcutKey,
} from '../../constants/shortcuts';
import {
  GeneralPreferences,
  ThemeConfig,
  THEME_PRESETS,
  DEFAULT_GENERAL_PREFERENCES,
  DEFAULT_THEME_CONFIG,
  ThemePresetId,
  buildPresetThemeConfig,
  getContrastTextForHex,
  normalizeThemeConfig,
  normalizeUiScale,
} from '../../constants/theme';
import { RangeSlider } from '../Common/RangeSlider';
import { NumberStepper } from '../Common/NumberStepper';
import {
  Settings,
  Keyboard,
  RotateCcw,
  GripHorizontal,
  Check,
  X,
  Sliders,
  Palette,
  Type,
  History,
  AlertTriangle,
  Grid,
  Lock,
  Unlock,
  Sparkles,
  HardDrive,
  Trash2,
  Download,
  Loader2,
  Database,
  FolderOpen,
  Archive,
  Brush,
  Puzzle,
  WifiOff,
  CheckCircle2,
  Cpu,
  Globe,
} from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import { getLocalizedAiModel } from '../../i18n/domainLabels';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import {
  AIModelId,
  AI_MODEL_REGISTRY,
  DownloadProgressInfo,
  clearAllAICaches,
  getAllModelsCacheStatus,
} from '../../ai/aiModelManager';
import { downloadAiModelToCache } from '../../ai/aiRuntime';
import {
  StudioCacheCategory,
  StudioCacheInventory,
  clearAllStudioCaches,
  clearStudioCacheCategory,
  getStudioCacheInventory,
} from '../../utils/storageCacheManager';
import {
  PerformanceConfig,
  loadPerformanceConfig,
  savePerformanceConfig,
} from '../../engine/opfsSwapConfig';
import {
  OpfsSwapStats,
  isOpfsSupported,
  opfsTileSwapManager,
} from '../../engine/opfsTileSwap';
import { probeComputeBackendsSync } from '../../engine/computeBackend';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  shortcuts: KeyboardShortcutsConfig;
  onSaveShortcuts: (shortcuts: KeyboardShortcutsConfig) => void;
  onOpenFontsModal?: () => void;
  maxHistorySteps: number;
  onUpdateMaxHistorySteps: (steps: number) => void;
  generalPreferences: GeneralPreferences;
  onSavePreferences: (prefs: GeneralPreferences) => void;
  themeConfig: ThemeConfig;
  onPreviewTheme?: (theme: ThemeConfig | null) => void;
  onSaveTheme: (theme: ThemeConfig) => void;
  onClearRecentProjects?: () => void;
  onRefreshRecoveryDrafts?: () => void;
  onClearCustomFontsState?: () => void;
  onClearPluginsState?: () => Promise<void> | void;
}

const shortcutLabels: Record<keyof KeyboardShortcutsConfig, { name: string; nameEn: string; category: string; description: string; descriptionEn: string }> = {
  select: { name: 'Selección y Mover', nameEn: 'Select & Move', category: 'Herramientas', description: 'Seleccionar, mover y transformar capas u objetos', descriptionEn: 'Select, move, and transform layers or objects' },
  directSelect: { name: 'Selección Directa (Nodos)', nameEn: 'Direct Selection (Nodes)', category: 'Herramientas', description: 'Editar puntos de ancla y manejadores', descriptionEn: 'Edit anchor points and Bézier handles' },
  marquee: { name: 'Marco Rectangular / Elíptico', nameEn: 'Rectangular / Elliptical Marquee', category: 'Selección', description: 'Trazar selecciones geométricas limpias (Shift+tecla alterna Rectángulo/Elipse)', descriptionEn: 'Draw clean geometric selections (Shift+key toggles Rectangle/Ellipse)' },
  magicWand: { name: 'Varita Mágica', nameEn: 'Magic Wand', category: 'Selección', description: 'Seleccionar áreas de color uniforme con un clic por tolerancia', descriptionEn: 'Select uniform color areas in one click by tolerance' },
  selectBrush: { name: 'Pincel de Selección', nameEn: 'Selection Brush', category: 'Selección', description: 'Pintar directamente para definir áreas seleccionadas', descriptionEn: 'Paint directly to define selected areas' },
  lasso: { name: 'Herramienta Lazo', nameEn: 'Lasso Tool', category: 'Selección', description: 'Dibujar selección a mano alzada', descriptionEn: 'Draw a freehand selection' },
  polyLasso: { name: 'Lazo Poligonal', nameEn: 'Polygonal Lasso', category: 'Selección', description: 'Selección mediante segmentos rectos', descriptionEn: 'Select using straight segments' },
  magneticLasso: { name: 'Lazo Magnético', nameEn: 'Magnetic Lasso', category: 'Selección', description: 'Ajuste inteligente automático a bordes de contraste', descriptionEn: 'Automatically snap to contrast edges' },
  aiSelect: { name: 'Selección Inteligente (IA)', nameEn: 'Smart Selection (AI)', category: 'Selección', description: 'Detectar y aislar objetos con un clic o caja (SlimSAM / YOLOS)', descriptionEn: 'Detect and isolate objects with a click or box (SlimSAM / YOLOS)' },
  brush: { name: 'Pincel de Pintura', nameEn: 'Paint Brush', category: 'Herramientas', description: 'Trazos libres rasterizados o en máscara', descriptionEn: 'Freehand raster or mask strokes' },
  eraser: { name: 'Borrador', nameEn: 'Eraser', category: 'Herramientas', description: 'Borrar en capa raster o revelar en máscara', descriptionEn: 'Erase on raster layer or reveal on mask' },
  cloneStamp: { name: 'Tampón de Clonar', nameEn: 'Clone Stamp', category: 'Herramientas', description: 'Alt+Clic fija origen y clona textura sobre capas raster', descriptionEn: 'Alt+Click sets source and clones texture onto raster layers' },
  healingBrush: { name: 'Pincel Corrector', nameEn: 'Healing Brush', category: 'Herramientas', description: 'Corrige imperfecciones igualando tono y textura', descriptionEn: 'Fix blemishes by matching tone and texture' },
  fill: { name: 'Bote de Pintura', nameEn: 'Paint Bucket', category: 'Herramientas', description: 'Relleno de área por tolerancia', descriptionEn: 'Flood-fill area by color tolerance' },
  gradient: { name: 'Degradado', nameEn: 'Gradient', category: 'Herramientas', description: 'Crear o editar degradados suaves o por bandas', descriptionEn: 'Create or edit smooth or stepped gradients' },
  eyedropper: { name: 'Cuentagotas', nameEn: 'Eyedropper', category: 'Herramientas', description: 'Muestrear color del lienzo', descriptionEn: 'Sample color from the canvas' },
  pen: { name: 'Pluma Bézier', nameEn: 'Bézier Pen', category: 'Herramientas', description: 'Trazar curvas y polígonos vectoriales', descriptionEn: 'Draw vector curves and polygons' },
  shape: { name: 'Formas Vectoriales', nameEn: 'Vector Shapes', category: 'Herramientas', description: 'Rectángulo, círculo, estrella, polígono', descriptionEn: 'Rectangle, circle, star, polygon' },
  text: { name: 'Texto Vectorial', nameEn: 'Vector Text', category: 'Herramientas', description: 'Insertar tipografía en lienzo', descriptionEn: 'Insert editable typography onto the canvas' },
  crop: { name: 'Recortar Lienzo', nameEn: 'Crop Canvas', category: 'Herramientas', description: 'Ajustar límites del documento', descriptionEn: 'Adjust document bounds' },
  hand: { name: 'Mano (Desplazar)', nameEn: 'Hand (Pan)', category: 'Herramientas', description: 'Panorámica del espacio', descriptionEn: 'Pan across the workspace' },
  rotateView: { name: 'Rotar Lienzo', nameEn: 'Rotate View', category: 'Herramientas', description: 'Rotar vista del lienzo temporalmente sin alterar píxeles', descriptionEn: 'Temporarily rotate canvas view without altering pixels' },
  zoom: { name: 'Lupa (Zoom)', nameEn: 'Zoom Tool', category: 'Herramientas', description: 'Acercar o alejar lienzo', descriptionEn: 'Zoom in or out of the canvas' },
  brushSizeDecrease: { name: 'Reducir Tamaño (Pincel / Borrador / Sel.)', nameEn: 'Decrease Size (Brush / Eraser / Sel.)', category: 'Pincel y Borrador', description: 'Disminuye el diámetro activo en Pincel, Borrador y Pincel de selección', descriptionEn: 'Decreases active diameter for Brush, Eraser, and Selection Brush' },
  brushSizeIncrease: { name: 'Aumentar Tamaño (Pincel / Borrador / Sel.)', nameEn: 'Increase Size (Brush / Eraser / Sel.)', category: 'Pincel y Borrador', description: 'Incrementa el diámetro activo en Pincel, Borrador y Pincel de selección', descriptionEn: 'Increases active diameter for Brush, Eraser, and Selection Brush' },
  brushHardnessDecrease: { name: 'Reducir Dureza (Pincel / Borrador / Sel.)', nameEn: 'Decrease Hardness (Brush / Eraser / Sel.)', category: 'Pincel y Borrador', description: 'Suaviza el borde activo en Pincel, Borrador y Pincel de selección', descriptionEn: 'Softens active edge for Brush, Eraser, and Selection Brush' },
  brushHardnessIncrease: { name: 'Aumentar Dureza (Pincel / Borrador / Sel.)', nameEn: 'Increase Hardness (Brush / Eraser / Sel.)', category: 'Pincel y Borrador', description: 'Endurece el borde activo en Pincel, Borrador y Pincel de selección', descriptionEn: 'Hardens active edge for Brush, Eraser, and Selection Brush' },
  swapMaskColors: { name: 'Intercambiar Blanco / Negro (Máscara)', nameEn: 'Swap Black / White (Mask)', category: 'Máscaras de Capa', description: 'Alterna color frontal y de fondo al editar máscara', descriptionEn: 'Swaps foreground and background colors while editing a mask' },
  resetMaskColors: { name: 'Restablecer Blanco / Negro (Máscara)', nameEn: 'Reset Black / White (Mask)', category: 'Máscaras de Capa', description: 'Restaura negro frontal y blanco de fondo en máscara', descriptionEn: 'Resets foreground black and background white on a mask' },
  mirror: { name: 'Modo Espejo', nameEn: 'Mirror Mode', category: 'Simetría', description: 'Alternar línea de simetría', descriptionEn: 'Toggle symmetry axis' },
  selectAll: { name: 'Seleccionar Todo (Ctrl + tecla)', nameEn: 'Select All (Ctrl + key)', category: 'Selección', description: 'Selecciona todo el lienzo activo', descriptionEn: 'Selects the entire active canvas' },
  deselect: { name: 'Deseleccionar (Ctrl + tecla)', nameEn: 'Deselect (Ctrl + key)', category: 'Selección', description: 'Limpia la selección activa', descriptionEn: 'Clears the active selection' },
  invertSelection: { name: 'Invertir Selección (Ctrl + Shift + tecla)', nameEn: 'Invert Selection (Ctrl + Shift + key)', category: 'Selección', description: 'Invierte las áreas seleccionadas', descriptionEn: 'Inverts selected areas' },
  undo: { name: 'Deshacer (Ctrl + tecla)', nameEn: 'Undo (Ctrl + key)', category: 'Comandos (Ctrl)', description: 'Revertir última acción', descriptionEn: 'Revert last action' },
  redo: { name: 'Rehacer (Ctrl + tecla)', nameEn: 'Redo (Ctrl + key)', category: 'Comandos (Ctrl)', description: 'Reaplicar acción', descriptionEn: 'Reapply undone action' },
  save: { name: 'Guardar .cami (Ctrl + tecla)', nameEn: 'Save .cami (Ctrl + key)', category: 'Comandos (Ctrl)', description: 'Descargar proyecto', descriptionEn: 'Download project file' },
  transform: { name: 'Transformación Libre (Ctrl + tecla)', nameEn: 'Free Transform (Ctrl + key)', category: 'Comandos (Ctrl)', description: 'Escalar y rotar (también Alt + T en navegador)', descriptionEn: 'Scale and rotate (also Alt + T in browser)' },
  duplicate: { name: 'Duplicar Capa / Selección (Ctrl + tecla)', nameEn: 'Duplicate Layer / Selection (Ctrl + key)', category: 'Comandos (Ctrl)', description: 'Duplicar capa o contenido seleccionado', descriptionEn: 'Duplicate active layer or selected content' },
  mergeLayers: { name: 'Combinar Capas (Ctrl + tecla)', nameEn: 'Merge Layers (Ctrl + key)', category: 'Comandos (Ctrl)', description: 'Combinar capas seleccionadas hacia abajo', descriptionEn: 'Merge selected layers downward' },
  groupLayers: { name: 'Agrupar en Carpeta (Ctrl + tecla)', nameEn: 'Group Layers (Ctrl + key)', category: 'Comandos (Ctrl)', description: 'Crear grupo con las capas seleccionadas', descriptionEn: 'Create a folder group from selected layers' },
  curves: { name: 'Curvas Tonales (Ctrl + tecla)', nameEn: 'Tone Curves (Ctrl + key)', category: 'Comandos (Ctrl)', description: 'Editor de curvas Bézier', descriptionEn: 'Bézier tone curves editor' },
  invert: { name: 'Invertir Colores (Ctrl + tecla)', nameEn: 'Invert Colors (Ctrl + key)', category: 'Comandos (Ctrl)', description: 'Invertir canales RGB', descriptionEn: 'Invert RGB channels' },
  snapToggle: { name: 'Alternar Snap (Ctrl + tecla)', nameEn: 'Toggle Snap (Ctrl + key)', category: 'Vista y Guías (Ctrl)', description: 'Activar o desactivar ajuste magnético', descriptionEn: 'Enable or disable magnetic snapping' },
  smartGuides: { name: 'Guías Inteligentes (Ctrl + tecla)', nameEn: 'Smart Guides (Ctrl + key)', category: 'Vista y Guías (Ctrl)', description: 'Mostrar u ocultar guías inteligentes', descriptionEn: 'Show or hide smart alignment guides' },
  gridToggle: { name: 'Mostrar Cuadrícula (Ctrl + tecla)', nameEn: 'Show Grid (Ctrl + key)', category: 'Vista y Guías (Ctrl)', description: 'Mostrar u ocultar cuadrícula de lienzo', descriptionEn: 'Show or hide canvas grid' },
  flipViewHorizontal: { name: 'Flipear Vista Horizontal', nameEn: 'Flip View Horizontally', category: 'Vista y Guías', description: 'Espejar temporalmente la perspectiva horizontal del lienzo', descriptionEn: 'Temporarily mirror canvas horizontally' },
  flipViewVertical: { name: 'Flipear Vista Vertical (Shift + tecla)', nameEn: 'Flip View Vertically (Shift + key)', category: 'Vista y Guías', description: 'Espejar temporalmente la perspectiva vertical del lienzo', descriptionEn: 'Temporarily mirror canvas vertically' },
  resetView: { name: 'Restaurar Vista (0° / Normal)', nameEn: 'Reset View (0° / Normal)', category: 'Vista y Guías', description: 'Restablecer rotación y volteo temporal del lienzo', descriptionEn: 'Reset temporary canvas rotation and flip' },
  compositionGuideCycle: { name: 'Cambiar Guía de Composición (Ctrl + Shift + tecla)', nameEn: 'Cycle Composition Guide (Ctrl + Shift + key)', category: 'Vista y Guías', description: 'Alternar entre Tercios, Fibonacci, Centrales, Diagonales y Triángulos', descriptionEn: 'Cycle between Thirds, Fibonacci, Center, Diagonals, and Triangles' },
};

const SHORTCUT_CATEGORIES: Array<{ id: string; labelEn: string; hint?: string; hintEn?: string }> = [
  { id: 'Selección', labelEn: 'Selection', hint: 'Herramientas de selección rasterizada y comandos', hintEn: 'Raster selection tools and commands' },
  { id: 'Pincel y Borrador', labelEn: 'Brush & Eraser', hint: 'Vinculados automáticamente a Pincel, Borrador y Pincel de selección', hintEn: 'Automatically linked to Brush, Eraser, and Selection Brush' },
  { id: 'Herramientas', labelEn: 'Tools' },
  { id: 'Máscaras de Capa', labelEn: 'Layer Masks' },
  { id: 'Simetría', labelEn: 'Symmetry' },
  { id: 'Comandos (Ctrl)', labelEn: 'Commands (Ctrl)' },
  { id: 'Vista y Guías', labelEn: 'View & Guides', hint: 'Perspectiva temporal y guías de composición', hintEn: 'Temporary perspective and composition guides' },
  { id: 'Vista y Guías (Ctrl)', labelEn: 'View & Guides (Ctrl)' },
];

const CTRL_COMMAND_KEYS = CTRL_SHORTCUT_KEYS;
const CTRL_SHIFT_COMMAND_KEYS = CTRL_SHIFT_SHORTCUT_KEYS;
const SHIFT_COMMAND_KEYS = SHIFT_SHORTCUT_KEYS;

const ACCENT_SWATCHES = [
  { name: 'Lima Camaleón (Marca)', nameEn: 'Camaleon Lime (Brand)', hex: '#90de4d' },
  { name: 'Esmeralda', nameEn: 'Emerald', hex: '#10b981' },
  { name: 'Cian', nameEn: 'Cyan', hex: '#06b6d4' },
  { name: 'Azul', nameEn: 'Blue', hex: '#3b82f6' },
  { name: 'Violeta', nameEn: 'Violet', hex: '#8b5cf6' },
  { name: 'Rosa', nameEn: 'Pink', hex: '#ec4899' },
  { name: 'Naranja Blender', nameEn: 'Blender Orange', hex: '#ea7600' },
  { name: 'Ámbar', nameEn: 'Amber', hex: '#f59e0b' },
  { name: 'Rojo', nameEn: 'Red', hex: '#ef4444' },
];

const WORKSPACE_BG_SWATCHES = [
  { name: 'Negro Puro', nameEn: 'Pure Black', hex: '#09090b' },
  { name: 'Carbón', nameEn: 'Charcoal', hex: '#18181b' },
  { name: 'Blender 4', nameEn: 'Blender 4', hex: '#303030' },
  { name: 'Grafito', nameEn: 'Graphite', hex: '#262626' },
  { name: 'Medianoche', nameEn: 'Midnight', hex: '#0f172a' },
  { name: 'Obsidiana', nameEn: 'Obsidian', hex: '#14121d' },
  { name: 'Gris Neutro', nameEn: 'Neutral Gray', hex: '#475569' },
  { name: 'Estudio Claro', nameEn: 'Light Studio', hex: '#cbd5e1' },
];

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  shortcuts,
  onSaveShortcuts,
  onOpenFontsModal,
  maxHistorySteps,
  onUpdateMaxHistorySteps,
  generalPreferences,
  onSavePreferences,
  themeConfig,
  onPreviewTheme,
  onSaveTheme,
  onClearRecentProjects,
  onRefreshRecoveryDrafts,
  onClearCustomFontsState,
  onClearPluginsState,
}) => {
  const { locale, setLocale, t, tr } = useI18n();
  const [activeTab, setActiveTab] = useState<'shortcuts' | 'general' | 'theme'>('general');
  const [localShortcuts, setLocalShortcuts] = useState<KeyboardShortcutsConfig>({ ...shortcuts });
  const [localHistorySteps, setLocalHistorySteps] = useState<number>(maxHistorySteps);
  const [localPreferences, setLocalPreferences] = useState<GeneralPreferences>({ ...generalPreferences });
  const [localTheme, setLocalTheme] = useState<ThemeConfig>(() => normalizeThemeConfig(themeConfig));
  const [aiCacheStatus, setAiCacheStatus] = useState<Record<AIModelId, boolean>>({
    'object-selection': false,
    'object-detection': false,
    'lama-inpaint': false,
    swin2sr: false,
    subpixel: false,
  });
  const [downloadingModelId, setDownloadingModelId] = useState<AIModelId | null>(null);
  const [modelDownloadProgress, setModelDownloadProgress] = useState<DownloadProgressInfo | null>(null);
  const [modelDownloadError, setModelDownloadError] = useState<{ modelId: AIModelId; message: string } | null>(null);
  const [cacheInventory, setCacheInventory] = useState<StudioCacheInventory>({
    recentProjectsCount: 0,
    recoveryDraftsCount: 0,
    customFontsCount: 0,
    presetsItemCount: 0,
    pluginsCount: 0,
    pwaCacheBucketsCount: 0,
  });
  const [clearingCacheTarget, setClearingCacheTarget] = useState<StudioCacheCategory | 'all' | null>(null);
  const [confirmClearAllCache, setConfirmClearAllCache] = useState(false);
  const [cacheFeedback, setCacheFeedback] = useState<string | null>(null);
  const [perfConfig, setPerfConfig] = useState<PerformanceConfig>(() => loadPerformanceConfig());
  const [swapStats, setSwapStats] = useState<OpfsSwapStats>(() => opfsTileSwapManager.getStats());
  const [clearingOpfsSwap, setClearingOpfsSwap] = useState(false);
  const backendProbe = useMemo(
    () => probeComputeBackendsSync(perfConfig.computeBackend),
    [perfConfig.computeBackend]
  );
  const opfsAvailable = useMemo(() => isOpfsSupported(), []);
  const prevIsOpenRef = useRef(false);

  const updatePerfConfig = (patch: Partial<PerformanceConfig>) => {
    setPerfConfig(prev => {
      const next = savePerformanceConfig({ ...prev, ...patch });
      opfsTileSwapManager.updateConfig(next);
      setSwapStats(opfsTileSwapManager.getStats());
      return next;
    });
  };

  const refreshCacheInventory = async () => {
    try {
      const inv = await getStudioCacheInventory();
      setCacheInventory(inv);
    } catch {
      // Ignore storage inspection failures
    }
  };

  // Synchronize local states only when modal transitions to open
  useEffect(() => {
    const wasOpen = prevIsOpenRef.current;
    prevIsOpenRef.current = isOpen;
    if (isOpen && !wasOpen) {
      setLocalShortcuts({ ...shortcuts });
      setLocalHistorySteps(maxHistorySteps);
      setLocalPreferences({ ...generalPreferences });
      setLocalTheme(normalizeThemeConfig(themeConfig));
      setModelDownloadError(null);
      setConfirmClearAllCache(false);
      setCacheFeedback(null);
      setPerfConfig(loadPerformanceConfig());
      setSwapStats(opfsTileSwapManager.getStats());
      getAllModelsCacheStatus().then(setAiCacheStatus).catch(() => {});
      void refreshCacheInventory();
    }
  }, [isOpen, shortcuts, maxHistorySteps, generalPreferences, themeConfig]);

  // Keyboard shortcut conflict detector
  const conflictsMap = useMemo(() => {
    const usage: Record<string, Array<keyof KeyboardShortcutsConfig>> = {};
    (Object.keys(localShortcuts) as Array<keyof KeyboardShortcutsConfig>).forEach(key => {
      const val = (localShortcuts[key] || '').toLowerCase().trim();
      if (!val) return;
      const isCtrl = CTRL_COMMAND_KEYS.includes(key);
      const isCtrlShift = CTRL_SHIFT_COMMAND_KEYS.includes(key);
      const isShift = SHIFT_COMMAND_KEYS.includes(key);
      const comboKey = isCtrlShift
        ? `ctrl_shift_${val}`
        : isCtrl
        ? `ctrl_${val}`
        : isShift
        ? `shift_${val}`
        : `single_${val}`;
      if (!usage[comboKey]) usage[comboKey] = [];
      usage[comboKey].push(key);
    });

    const conflicts: Partial<Record<keyof KeyboardShortcutsConfig, string[]>> = {};
    Object.values(usage).forEach(keys => {
      if (keys.length > 1) {
        keys.forEach(k => {
          conflicts[k] = keys
            .filter(other => other !== k)
            .map(other => {
              const info = shortcutLabels[other];
              return info ? tr(info.name, info.nameEn) : other;
            });
        });
      }
    });

    (Object.keys(localShortcuts) as Array<keyof KeyboardShortcutsConfig>).forEach(key => {
      const val = (localShortcuts[key] || '').toLowerCase().trim();
      if (!val) return;
      if (CTRL_COMMAND_KEYS.includes(key) && RESERVED_CTRL_SHORTCUTS[val]) {
        conflicts[key] = [...(conflicts[key] ?? []), RESERVED_CTRL_SHORTCUTS[val]];
      }
      if (CTRL_SHIFT_COMMAND_KEYS.includes(key) && RESERVED_CTRL_SHIFT_SHORTCUTS[val]) {
        conflicts[key] = [...(conflicts[key] ?? []), RESERVED_CTRL_SHIFT_SHORTCUTS[val]];
      }
    });

    return conflicts;
  }, [localShortcuts, tr]);

  const hasConflicts = Object.keys(conflictsMap).length > 0;

  const handleShortcutChange = (key: keyof KeyboardShortcutsConfig, val: string) => {
    const clean = normalizeShortcutKey(val);
    if (clean) {
      setLocalShortcuts(prev => ({ ...prev, [key]: clean }));
    }
  };

  const handleResetShortcuts = () => {
    setLocalShortcuts({ ...DEFAULT_KEYBOARD_SHORTCUTS });
  };

  const handleResetGeneral = () => {
    setLocalPreferences({ ...DEFAULT_GENERAL_PREFERENCES });
    setLocalHistorySteps(50);
  };

  const handleDownloadAiModel = async (mid: AIModelId) => {
    if (downloadingModelId) return;
    setDownloadingModelId(mid);
    setModelDownloadError(null);
    setModelDownloadProgress({
      loadedBytes: 0,
      totalBytes: Math.round(AI_MODEL_REGISTRY[mid].estimatedMB * 1024 * 1024),
      percent: 0,
      statusText: tr(
        `Iniciando descarga de ${AI_MODEL_REGISTRY[mid].featureLabel}...`,
        `Starting download for ${AI_MODEL_REGISTRY[mid].featureLabel}...`
      ),
    });
    try {
      await downloadAiModelToCache(mid, info => {
        setModelDownloadProgress(info);
      });
      const next = await getAllModelsCacheStatus();
      setAiCacheStatus(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : tr('No se pudo descargar el modelo.', 'Could not download the model.');
      setModelDownloadError({ modelId: mid, message: msg });
    } finally {
      setDownloadingModelId(null);
      setModelDownloadProgress(null);
    }
  };

  const handleClearCacheCategory = async (category: StudioCacheCategory, label: string) => {
    if (clearingCacheTarget) return;
    setClearingCacheTarget(category);
    setConfirmClearAllCache(false);
    setCacheFeedback(null);
    try {
      await clearStudioCacheCategory(category, {
        clearRecentProjects: onClearRecentProjects,
        clearPlugins: onClearPluginsState
          ? async () => {
              await onClearPluginsState();
            }
          : undefined,
      });
      if (category === 'recovery-drafts' || category === 'recent-projects') {
        onRefreshRecoveryDrafts?.();
      }
      if (category === 'fonts') {
        onClearCustomFontsState?.();
      }
      await refreshCacheInventory();
      setCacheFeedback(tr(`${label} limpiado correctamente.`, `${label} cleared successfully.`));
    } finally {
      setClearingCacheTarget(null);
    }
  };

  const handleClearAllStudioCache = async () => {
    if (clearingCacheTarget) return;
    setClearingCacheTarget('all');
    setConfirmClearAllCache(false);
    setCacheFeedback(null);
    try {
      await clearAllStudioCaches({
        clearRecentProjects: onClearRecentProjects,
        clearPlugins: onClearPluginsState
          ? async () => {
              await onClearPluginsState();
            }
          : undefined,
      });
      onRefreshRecoveryDrafts?.();
      onClearCustomFontsState?.();
      await refreshCacheInventory();
      setCacheFeedback(tr('Todo el caché del estudio ha sido limpiado.', 'All studio cache has been cleared.'));
    } finally {
      setClearingCacheTarget(null);
    }
  };

  const updateThemeField = (updater: (prev: ThemeConfig) => ThemeConfig) => {
    const next = updater(localTheme);
    setLocalTheme(next);
    onPreviewTheme?.(next);
  };

  const handleResetTheme = () => {
    const next = { ...DEFAULT_THEME_CONFIG };
    setLocalTheme(next);
    onPreviewTheme?.(next);
  };

  const handleApplyPreset = (presetId: ThemePresetId) => {
    const next = buildPresetThemeConfig(presetId, {
      mirrorLineStyle: localTheme.mirrorLineStyle,
      workspaceGrid: localTheme.workspaceGrid,
      uiScale: localTheme.uiScale,
    });
    setLocalTheme(next);
    onPreviewTheme?.(next);
  };

  const handleCancelAndClose = () => {
    onPreviewTheme?.(null);
    onClose();
  };

  const handleSaveAll = () => {
    if (hasConflicts) {
      setActiveTab('shortcuts');
      return;
    }

    const normalized = normalizeThemeConfig(localTheme);
    onSaveShortcuts(localShortcuts);
    onUpdateMaxHistorySteps(localHistorySteps);
    onSavePreferences(localPreferences);
    onSaveTheme(normalized);
    onPreviewTheme?.(null);

    // Saving is synchronous. A delayed close could dismiss the next workspace.
    onClose();
  };

  if (!isOpen) return null;

  const accentContrastText = getContrastTextForHex(localTheme.accentColor);

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[150]"
      maxWidthClass="max-w-3xl"
      extraCardClass="max-h-[88vh] flex flex-col"
      testId="settings-modal"
    >
      {/* Header */}
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-6 py-4 border-b border-neutral-800 bg-neutral-950/80 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-3">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <div
            className="w-8 h-8 rounded-lg flex items-center justify-center shadow-sm"
            style={{
              backgroundColor: `${localTheme.accentColor}25`,
              color: localTheme.accentColor,
            }}
          >
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">{tr('Configuración del Editor', 'Editor Settings')}</h2>
            <p className="text-xs text-neutral-400">{tr('Preferencias generales, atajos e interfaz personalizable', 'General preferences, shortcuts, and customizable UI')}</p>
          </div>
        </div>
        <button
          onClick={handleCancelAndClose}
          aria-label={t.common.close}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

        {/* Tab Selector */}
        <div className="flex border-b border-neutral-800 bg-neutral-950/40 px-6 pt-2 gap-2">
          <button
            type="button"
            onClick={() => setActiveTab('general')}
            className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium border-b-2 transition cursor-pointer ${
              activeTab === 'general'
                ? 'border-white text-white font-semibold'
                : 'border-transparent text-neutral-400 hover:text-neutral-200'
            }`}
            style={activeTab === 'general' ? { borderColor: localTheme.accentColor, color: localTheme.accentColor } : {}}
          >
            <Sliders className="w-4 h-4" />
            <span>{tr('Preferencias Generales', 'General Preferences')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('theme')}
            className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium border-b-2 transition cursor-pointer ${
              activeTab === 'theme'
                ? 'border-white text-white font-semibold'
                : 'border-transparent text-neutral-400 hover:text-neutral-200'
            }`}
            style={activeTab === 'theme' ? { borderColor: localTheme.accentColor, color: localTheme.accentColor } : {}}
          >
            <Palette className="w-4 h-4" />
            <span>{tr('Personalización', 'Appearance')}</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('shortcuts')}
            className={`flex items-center gap-2 px-3.5 py-2 text-xs font-medium border-b-2 transition cursor-pointer ${
              activeTab === 'shortcuts'
                ? 'border-white text-white font-semibold'
                : 'border-transparent text-neutral-400 hover:text-neutral-200'
            }`}
            style={activeTab === 'shortcuts' ? { borderColor: localTheme.accentColor, color: localTheme.accentColor } : {}}
          >
            <Keyboard className="w-4 h-4" />
            <span>{tr('Atajos de Teclado', 'Keyboard Shortcuts')}</span>
            {hasConflicts && (
              <span className="ml-1 px-1.5 py-0.2 bg-amber-500/20 border border-amber-500/50 text-amber-300 text-[11px] rounded-full font-bold">
                !
              </span>
            )}
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {/* TAB 1: PREFERENCIAS GENERALES */}
          {activeTab === 'general' && (
            <div className="space-y-5">
              {/* Reset bar */}
              <div className="flex items-center justify-between bg-neutral-950/40 px-3 py-2 rounded-lg border border-neutral-800 text-xs">
                <span className="text-neutral-400">{tr('Comportamiento del lienzo, historial y simetría', 'Canvas, history, and symmetry behavior')}</span>
                <button
                  type="button"
                  onClick={handleResetGeneral}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-neutral-400 hover:text-white bg-neutral-800 hover:bg-neutral-700 rounded transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{tr('Restablecer', 'Reset')}</span>
                </button>
              </div>

              {/* Idioma de la interfaz */}
              <div
                data-testid="settings-language-section"
                className="p-4 bg-neutral-950/60 rounded-xl border border-neutral-800 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <Globe className="w-4 h-4 text-[var(--camaleon-accent)] shrink-0 mt-0.5" />
                    <div>
                      <div className="text-xs font-semibold text-white">{t.settings.languageTitle}</div>
                      <div className="text-[11px] text-neutral-400">{t.settings.languageDesc}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0" role="group" aria-label={t.settings.languageTitle}>
                    <button
                      type="button"
                      data-testid="settings-lang-es"
                      onClick={() => setLocale('es')}
                      className={`px-2.5 py-1 rounded-lg border text-xs font-medium transition cursor-pointer focus-visible:outline-2 ${
                        locale === 'es'
                          ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/15 text-white'
                          : 'border-neutral-700 bg-neutral-900 text-neutral-400 hover:text-white'
                      }`}
                    >
                      {t.settings.spanish}
                    </button>
                    <button
                      type="button"
                      data-testid="settings-lang-en"
                      onClick={() => setLocale('en')}
                      className={`px-2.5 py-1 rounded-lg border text-xs font-medium transition cursor-pointer focus-visible:outline-2 ${
                        locale === 'en'
                          ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/15 text-white'
                          : 'border-neutral-700 bg-neutral-900 text-neutral-400 hover:text-white'
                      }`}
                    >
                      {t.settings.english}
                    </button>
                  </div>
                </div>
              </div>

              {/* Lienzo y Espacio de Trabajo */}
              <div className="p-4 bg-neutral-950/60 rounded-xl border border-neutral-800 space-y-3">
                <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
                  <h3 className="font-semibold text-white text-xs uppercase tracking-wider">{tr('Lienzo y Espacio de Trabajo', 'Canvas & Workspace')}</h3>
                </div>

                <div className="space-y-2.5 pt-1">
                  <label className="flex items-center justify-between p-2 rounded-lg hover:bg-neutral-800/40 cursor-pointer transition">
                    <div>
                      <div className="text-xs font-medium text-white">{tr('Mostrar reglas métricas', 'Show metric rulers')}</div>
                      <div className="text-[11px] text-neutral-400">{tr('Regla superior y lateral con línea de cursor y marcas dinámicas en píxeles.', 'Top and side rulers with cursor tracker and dynamic pixel ticks.')}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={localPreferences.showRulers}
                      onChange={e => setLocalPreferences(prev => ({ ...prev, showRulers: e.target.checked }))}
                      className="w-4 h-4 rounded cursor-pointer"
                      style={{ accentColor: localTheme.accentColor }}
                    />
                  </label>

                  <label className="flex items-center justify-between p-2 rounded-lg hover:bg-neutral-800/40 cursor-pointer transition">
                    <div>
                      <div className="text-xs font-medium text-white">{tr('Ajustar a píxeles enteros (Pixel Snapping)', 'Snap to whole pixels (Pixel Snapping)')}</div>
                      <div className="text-[11px] text-neutral-400">{tr('Redondea posiciones y dimensiones para bordes nítidos sin subpíxeles borrosos.', 'Rounds positions and sizes for crisp edges without blurry subpixels.')}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={localPreferences.pixelSnapping}
                      onChange={e => setLocalPreferences(prev => ({ ...prev, pixelSnapping: e.target.checked }))}
                      className="w-4 h-4 rounded cursor-pointer"
                      style={{ accentColor: localTheme.accentColor }}
                    />
                  </label>

                  <label className="flex items-center justify-between p-2 rounded-lg hover:bg-neutral-800/40 cursor-pointer transition">
                    <div>
                      <div className="text-xs font-medium text-white">{tr('Cuadrícula de transparencia (damero)', 'Transparency grid (checkerboard)')}</div>
                      <div className="text-[11px] text-neutral-400">{tr('Patrón de cuadros para visualizar áreas transparentes en capas y lienzo.', 'Checkerboard pattern to visualize transparent areas on layers and canvas.')}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={localPreferences.showTransparencyGrid}
                      onChange={e => setLocalPreferences(prev => ({ ...prev, showTransparencyGrid: e.target.checked }))}
                      className="w-4 h-4 rounded cursor-pointer"
                      style={{ accentColor: localTheme.accentColor }}
                    />
                  </label>
                </div>
              </div>

              {/* Modo Espejo (Simetría) */}
              <div className="p-4 bg-neutral-950/60 rounded-xl border border-neutral-800 space-y-3">
                <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
                  <h3 className="font-semibold text-white text-xs uppercase tracking-wider">{tr('Modo Espejo (Simetría)', 'Mirror Mode (Symmetry)')}</h3>
                  <span
                    className="text-[11px] px-2 py-0.5 rounded font-mono font-medium"
                    style={{
                      backgroundColor: localPreferences.mirrorEnabled ? `${localTheme.mirrorColor}25` : '#262626',
                      color: localPreferences.mirrorEnabled ? localTheme.mirrorColor : '#737373',
                    }}
                  >
                    {localPreferences.mirrorEnabled ? tr('Activo', 'On') : tr('Desactivado', 'Off')}
                  </span>
                </div>

                <div className="space-y-2.5 pt-1">
                  <label className="flex items-center justify-between p-2 rounded-lg hover:bg-neutral-800/40 cursor-pointer transition">
                    <div>
                      <div className="text-xs font-medium text-white">{tr('Activar simetría en tiempo real', 'Enable real-time symmetry')}</div>
                      <div className="text-[11px] text-neutral-400">{tr('Duplica trazos de pincel y borrado automáticamente al otro lado del eje.', 'Automatically mirrors brush and eraser strokes across the axis.')}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={localPreferences.mirrorEnabled}
                      onChange={e => setLocalPreferences(prev => ({ ...prev, mirrorEnabled: e.target.checked }))}
                      className="w-4 h-4 rounded cursor-pointer"
                      style={{ accentColor: localTheme.accentColor }}
                    />
                  </label>

                  <label className="flex items-center justify-between p-2 rounded-lg hover:bg-neutral-800/40 cursor-pointer transition">
                    <div>
                      <div className="text-xs font-medium text-white">{tr('Mostrar línea guía del eje de simetría', 'Show symmetry axis guide line')}</div>
                      <div className="text-[11px] text-neutral-400">{tr('Dibuja la línea vertical y el tirador superior de posición en el lienzo.', 'Draws the vertical line and top drag handle on the canvas.')}</div>
                    </div>
                    <input
                      type="checkbox"
                      checked={localPreferences.showMirrorAxis}
                      onChange={e => setLocalPreferences(prev => ({ ...prev, showMirrorAxis: e.target.checked }))}
                      className="w-4 h-4 rounded cursor-pointer"
                      style={{ accentColor: localTheme.accentColor }}
                    />
                  </label>

                  <label className="flex items-center justify-between p-2 rounded-lg hover:bg-neutral-800/40 cursor-pointer transition">
                    <div className="flex items-center gap-2">
                      {localPreferences.lockMirrorAxis ? (
                        <Lock className="w-3.5 h-3.5 text-amber-400" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5 text-neutral-400" />
                      )}
                      <div>
                        <div className="text-xs font-medium text-white">{tr('Bloquear posición del eje de simetría', 'Lock symmetry axis position')}</div>
                        <div className="text-[11px] text-neutral-400">{tr('Fija el eje en su coordenada actual y evita arrastres accidentales.', 'Pins the axis at its current position to prevent accidental drags.')}</div>
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      checked={localPreferences.lockMirrorAxis}
                      onChange={e => setLocalPreferences(prev => ({ ...prev, lockMirrorAxis: e.target.checked }))}
                      className="w-4 h-4 rounded cursor-pointer"
                      style={{ accentColor: localTheme.accentColor }}
                    />
                  </label>
                </div>
              </div>

              {/* Límite de Historial de Operaciones */}
              <div className="p-4 bg-neutral-950/60 rounded-xl border border-neutral-800 space-y-3">
                <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
                  <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-neutral-400" />
                    <h3 className="font-semibold text-white text-xs uppercase tracking-wider">{tr('Historial de Operaciones (Ctrl + Z)', 'History Steps (Ctrl + Z)')}</h3>
                  </div>
                  <span
                    className="font-mono text-xs px-2.5 py-0.5 rounded-md bg-neutral-800 border border-neutral-700 font-bold"
                    style={{ color: localTheme.accentColor }}
                  >
                    {localHistorySteps} {tr('pasos', 'steps')}
                  </span>
                </div>

                <div className="flex items-center gap-3 pt-1">
                  <div className="flex-1">
                    <RangeSlider
                      min={10}
                      max={200}
                      step={5}
                      value={localHistorySteps}
                      onChange={e => setLocalHistorySteps(Number(e.target.value))}
                      unit={tr(' pasos', ' steps')}
                      accentColor={localTheme.accentColor}
                      size="sm"
                      aria-label={tr('Límite de pasos del historial', 'History step limit')}
                    />
                  </div>
                  <NumberStepper
                    size="sm"
                    min={10}
                    max={300}
                    value={localHistorySteps}
                    unit={tr('pasos', 'steps')}
                    ariaLabel={tr('Límite de pasos del historial', 'History step limit')}
                    onValueChange={v => setLocalHistorySteps(Math.max(10, Math.min(300, Math.round(v) || 10)))}
                    className="w-[128px] shrink-0"
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-neutral-500">
                  <span>{tr('Mínimo: 10', 'Min: 10')}</span>
                  <span style={{ color: localTheme.accentColor }}>{tr('Recomendado: 40 - 60', 'Recommended: 40 - 60')}</span>
                  <span>{tr('Máximo: 200', 'Max: 200')}</span>
                </div>

                {localHistorySteps > 100 && (
                  <div className="p-3 bg-amber-950/50 border border-amber-500/80 rounded-lg flex items-start gap-2.5 text-amber-300 text-xs mt-2 animate-in fade-in duration-150">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <span className="font-bold text-amber-200 block text-xs">{tr('Advertencia de consumo de memoria', 'Memory usage warning')}</span>
                      <p className="text-[11px] text-amber-300/90 leading-relaxed">
                        {locale === 'en' ? (
                          <>Set to <strong className="text-amber-100">{localHistorySteps} steps</strong>. Keeping over 100 states with high-res layers may use significant browser memory.</>
                        ) : (
                          <>Configurado en <strong className="text-amber-100">{localHistorySteps} pasos</strong>. Más de 100 estados con capas en alta definición puede consumir memoria del navegador.</>
                        )}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Modelos de IA Local (Caché del navegador) */}
              <div className="p-4 bg-neutral-950/60 rounded-xl border border-neutral-800 space-y-3">
                <div className="flex items-center justify-between gap-2 border-b border-neutral-800 pb-2">
                  <div className="flex items-center gap-2">
                    <HardDrive className="w-4 h-4 text-[var(--camaleon-accent)]" />
                    <div>
                      <h3 className="font-semibold text-white text-xs uppercase tracking-wider">
                        {tr('Modelos de IA Local (ONNX / WebGPU)', 'Local AI Models (ONNX / WebGPU)')}
                      </h3>
                      <p className="text-[11px] text-neutral-500">{tr('Descarga y guarda los modelos en caché para usarlos sin esperas.', 'Download and cache models for instant offline use.')}</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    data-testid="clear-ai-cache-btn"
                    disabled={Boolean(downloadingModelId)}
                    onClick={async () => {
                      setModelDownloadError(null);
                      await clearAllAICaches();
                      const next = await getAllModelsCacheStatus();
                      setAiCacheStatus(next);
                    }}
                    className="px-2.5 py-1 bg-neutral-800 hover:bg-red-950/60 hover:text-red-300 border border-neutral-700 rounded-lg text-[11px] text-neutral-300 flex items-center gap-1 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{tr('Limpiar caché IA', 'Clear AI cache')}</span>
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  {(Object.keys(AI_MODEL_REGISTRY) as AIModelId[]).map(mid => {
                    const meta = AI_MODEL_REGISTRY[mid];
                    const localizedMeta = getLocalizedAiModel(meta, locale);
                    const ready = aiCacheStatus[mid];
                    const isDownloading = downloadingModelId === mid;
                    const rowError = modelDownloadError?.modelId === mid ? modelDownloadError.message : null;
                    const pct = isDownloading ? Math.max(0, Math.min(100, modelDownloadProgress?.percent ?? 0)) : 0;
                    const loadedMB = isDownloading ? (modelDownloadProgress?.loadedBytes ?? 0) / (1024 * 1024) : 0;
                    const totalMB = isDownloading
                      ? Math.max(meta.estimatedMB, (modelDownloadProgress?.totalBytes ?? 0) / (1024 * 1024))
                      : meta.estimatedMB;

                    return (
                      <div
                        key={mid}
                        className="px-3 py-2.5 rounded-lg bg-neutral-900/80 border border-neutral-800/80 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 pr-2">
                            <div className="font-medium text-neutral-200 truncate">{localizedMeta.title}</div>
                            <div className="text-[11px] text-neutral-500 font-mono">
                              {localizedMeta.featureLabel} · ~{meta.estimatedMB.toFixed(1)} MB
                            </div>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              data-testid={`ai-cache-status-${mid}`}
                              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                                ready
                                  ? 'bg-[var(--camaleon-accent)]/15 text-[var(--camaleon-accent)] border border-[var(--camaleon-accent)]/30'
                                  : 'bg-neutral-800 text-neutral-400 border border-neutral-700'
                              }`}
                            >
                              {ready ? tr('En caché', 'Cached') : tr('Sin descargar', 'Not downloaded')}
                            </span>
                            {!ready && (
                              <button
                                type="button"
                                data-testid={`ai-download-model-btn-${mid}`}
                                disabled={Boolean(downloadingModelId)}
                                onClick={() => void handleDownloadAiModel(mid)}
                                className="px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed shadow-sm"
                                style={{ backgroundColor: localTheme.accentColor, color: accentContrastText }}
                              >
                                {isDownloading ? (
                                  <>
                                    <Loader2 className="w-3 h-3 animate-spin" />
                                    <span>{tr('Descargando...', 'Downloading...')}</span>
                                  </>
                                ) : (
                                  <>
                                    <Download className="w-3 h-3" />
                                    <span>{tr('Descargar', 'Download')}</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        {isDownloading && (
                          <div data-testid={`ai-model-progress-${mid}`} className="space-y-1 pt-0.5">
                            <div className="flex items-center justify-between text-[11px] text-neutral-400">
                              <span className="truncate pr-2">{modelDownloadProgress?.statusText || tr('Descargando modelo...', 'Downloading model...')}</span>
                              <span className="font-mono shrink-0">
                                {loadedMB.toFixed(1)} / {totalMB.toFixed(1)} MB ({pct}%)
                              </span>
                            </div>
                            <div className="w-full h-1.5 bg-neutral-800 rounded-full overflow-hidden">
                              <div
                                className="h-full transition-all duration-150"
                                style={{ width: `${Math.max(4, pct)}%`, backgroundColor: localTheme.accentColor }}
                              />
                            </div>
                          </div>
                        )}

                        {rowError && (
                          <div
                            data-testid={`ai-model-error-${mid}`}
                            className="p-2 rounded bg-red-950/50 border border-red-700/50 text-[11px] text-red-300 flex items-center gap-1.5"
                          >
                            <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0" />
                            <span className="truncate">{rowError}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Fuentes tipográficas */}
              <div className="p-4 bg-neutral-950/60 rounded-xl border border-neutral-800 flex items-center justify-between">
                <div>
                  <h3 className="font-semibold text-white text-xs uppercase tracking-wider">{tr('Fuentes Tipográficas', 'Custom Fonts')}</h3>
                  <p className="text-neutral-400 text-xs mt-0.5">{tr('Instala archivos .ttf, .otf, .woff para textos vectoriales.', 'Install .ttf, .otf, .woff files for vector typography.')}</p>
                </div>
                {onOpenFontsModal && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenFontsModal();
                    }}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 shrink-0 transition cursor-pointer shadow"
                    style={{ backgroundColor: localTheme.accentColor, color: accentContrastText }}
                  >
                    <Type className="w-3.5 h-3.5" />
                    <span>{tr('Gestor de Fuentes', 'Font Manager')}</span>
                  </button>
                )}
              </div>

              {/* Rendimiento, OPFS y GPU */}
              <div
                data-testid="performance-opfs-section"
                className="p-4 bg-neutral-950/60 rounded-xl border border-neutral-800 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 pb-2">
                  <div className="flex items-center gap-2">
                    <Cpu className="w-4 h-4" style={{ color: localTheme.accentColor }} />
                    <div>
                      <h3 className="font-semibold text-white text-xs uppercase tracking-wider">
                        {tr('Rendimiento, OPFS y GPU', 'Performance, OPFS & GPU')}
                      </h3>
                      <p className="text-[11px] text-neutral-500">
                        {tr('Descarga de tiles fríos a disco del navegador, backend gráfico y precisión lineal.', 'Cold tile disk offloading, graphics backend, and linear precision.')}
                      </p>
                    </div>
                  </div>
                  <span
                    data-testid="active-backend-badge"
                    className="px-2 py-0.5 rounded bg-neutral-800 border border-neutral-700 text-[11px] font-mono text-neutral-200"
                  >
                    {backendProbe.selectedBackend === 'webgpu'
                      ? 'WebGPU'
                      : backendProbe.selectedBackend === 'webgl2'
                      ? 'WebGL 2'
                      : 'Canvas 2D'}
                    {' · '}
                    {opfsAvailable ? tr('OPFS listo', 'OPFS ready') : tr('Fallback RAM', 'RAM fallback')}
                  </span>
                </div>

                <div className="space-y-2.5 text-xs">
                  <label className="flex items-center justify-between p-2 rounded-lg hover:bg-neutral-800/40 cursor-pointer transition">
                    <div>
                      <div className="font-medium text-white">{tr('Swap de tiles fríos en OPFS', 'Cold tile swap on OPFS')}</div>
                      <div className="text-[11px] text-neutral-400">
                        {tr('Mueve capas ocultas o antiguas fuera de la RAM para editar lienzos 8K con fluidez.', 'Moves hidden or old tiles out of RAM to smoothly edit 8K canvases.')}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      data-testid="opfs-swap-toggle"
                      checked={perfConfig.opfsSwapEnabled}
                      onChange={e => updatePerfConfig({ opfsSwapEnabled: e.target.checked })}
                      className="w-4 h-4 rounded cursor-pointer"
                      style={{ accentColor: localTheme.accentColor }}
                    />
                  </label>

                  <label className="flex items-center justify-between p-2 rounded-lg hover:bg-neutral-800/40 cursor-pointer transition">
                    <div>
                      <div className="font-medium text-white">{tr('Enviar historial profundo a OPFS', 'Spill deep history to OPFS')}</div>
                      <div className="text-[11px] text-neutral-400">
                        {tr('Descarga snapshots antiguos de Deshacer/Rehacer al almacenamiento privado del navegador.', 'Offloads older Undo/Redo snapshots to browser private storage.')}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      data-testid="opfs-history-swap-toggle"
                      checked={perfConfig.swapHistorySnapshots}
                      onChange={e => updatePerfConfig({ swapHistorySnapshots: e.target.checked })}
                      className="w-4 h-4 rounded cursor-pointer"
                      style={{ accentColor: localTheme.accentColor }}
                    />
                  </label>

                  <label className="flex items-center justify-between p-2 rounded-lg hover:bg-neutral-800/40 cursor-pointer transition">
                    <div>
                      <div className="font-medium text-white">{tr('Precisión lineal GPU (RGBA16F)', 'Linear GPU precision (RGBA16F)')}</div>
                      <div className="text-[11px] text-neutral-400">
                        {tr('Usa búferes de 16 bits por canal cuando la GPU lo soporta para reducir banding en degradados.', 'Uses 16-bit per channel buffers when supported to reduce gradient banding.')}
                      </div>
                    </div>
                    <input
                      type="checkbox"
                      data-testid="gpu-precision-16f-toggle"
                      checked={perfConfig.gpuPrecision === 'auto-16f'}
                      onChange={e =>
                        updatePerfConfig({
                          gpuPrecision: e.target.checked ? 'auto-16f' : 'force-8u',
                        })
                      }
                      className="w-4 h-4 rounded cursor-pointer"
                      style={{ accentColor: localTheme.accentColor }}
                    />
                  </label>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div className="p-2.5 rounded-lg bg-neutral-900/70 border border-neutral-800/80 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-neutral-300">{tr('Presupuesto RAM de tiles', 'Tile RAM budget')}</span>
                        <span className="font-mono font-semibold" style={{ color: localTheme.accentColor }}>
                          {perfConfig.maxRamTilesMB} MB
                        </span>
                      </div>
                      <RangeSlider
                        min={64}
                        max={2048}
                        step={64}
                        value={perfConfig.maxRamTilesMB}
                        onChange={e => updatePerfConfig({ maxRamTilesMB: Number(e.target.value) })}
                        unit=" MB"
                        accentColor={localTheme.accentColor}
                        size="sm"
                        aria-label={tr('Presupuesto RAM de tiles', 'Tile RAM budget')}
                      />
                    </div>

                    <div className="p-2.5 rounded-lg bg-neutral-900/70 border border-neutral-800/80 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-neutral-300">{tr('Límite swap en OPFS', 'OPFS swap limit')}</span>
                        <span className="font-mono font-semibold" style={{ color: localTheme.accentColor }}>
                          {perfConfig.maxOpfsSwapMB} MB
                        </span>
                      </div>
                      <RangeSlider
                        min={128}
                        max={4096}
                        step={128}
                        value={perfConfig.maxOpfsSwapMB}
                        onChange={e => updatePerfConfig({ maxOpfsSwapMB: Number(e.target.value) })}
                        unit=" MB"
                        accentColor={localTheme.accentColor}
                        size="sm"
                        aria-label={tr('Límite swap en OPFS', 'OPFS swap limit')}
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-neutral-400">
                    <span className="font-mono">
                      {tr('RAM caliente', 'Hot RAM')}: {swapStats.hotTileCount} ({(swapStats.hotBytes / (1024 * 1024)).toFixed(1)} MB) · Swap: {swapStats.swappedCount} ({(swapStats.swappedBytes / (1024 * 1024)).toFixed(1)} MB)
                    </span>
                    <button
                      type="button"
                      data-testid="clear-opfs-swap-btn"
                      disabled={clearingOpfsSwap}
                      onClick={async () => {
                        setClearingOpfsSwap(true);
                        try {
                          await opfsTileSwapManager.clearAll();
                          setSwapStats(opfsTileSwapManager.getStats());
                        } finally {
                          setClearingOpfsSwap(false);
                        }
                      }}
                      className="px-2.5 py-1 bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 rounded-lg text-[11px] text-neutral-200 transition cursor-pointer disabled:opacity-40"
                    >
                      {clearingOpfsSwap ? tr('Vaciando...', 'Clearing...') : tr('Vaciar swap OPFS', 'Clear OPFS swap')}
                    </button>
                  </div>
                </div>
              </div>

              {/* Almacenamiento y Caché del Estudio */}
              <div
                data-testid="studio-cache-section"
                className="p-4 bg-neutral-950/60 rounded-xl border border-neutral-800 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 pb-2">
                  <div className="flex items-center gap-2">
                    <Database className="w-4 h-4" style={{ color: localTheme.accentColor }} />
                    <div>
                      <h3 className="font-semibold text-white text-xs uppercase tracking-wider">
                        {tr('Almacenamiento y Caché del Estudio', 'Studio Storage & Cache')}
                      </h3>
                      <p className="text-[11px] text-neutral-500">
                        {tr('Libera espacio borrando proyectos recientes, borradores, fuentes instaladas o presets.', 'Free space by clearing recent projects, drafts, installed fonts, or presets.')}
                      </p>
                    </div>
                  </div>

                  {!confirmClearAllCache ? (
                    <button
                      type="button"
                      data-testid="clear-all-studio-cache-btn"
                      disabled={Boolean(clearingCacheTarget)}
                      onClick={() => setConfirmClearAllCache(true)}
                      className="px-2.5 py-1 bg-neutral-800 hover:bg-red-950/60 hover:text-red-300 border border-neutral-700 rounded-lg text-[11px] text-neutral-300 flex items-center gap-1 transition cursor-pointer disabled:opacity-40"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>{tr('Limpiar todo el caché', 'Clear all cache')}</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="confirm-clear-all-studio-cache-btn"
                        disabled={Boolean(clearingCacheTarget)}
                        onClick={() => void handleClearAllStudioCache()}
                        className="px-2.5 py-1 bg-red-600 hover:bg-red-500 text-white rounded-lg text-[11px] font-semibold transition cursor-pointer disabled:opacity-50"
                      >
                        {clearingCacheTarget === 'all' ? tr('Limpiando...', 'Clearing...') : tr('Confirmar limpieza', 'Confirm clear')}
                      </button>
                      <button
                        type="button"
                        data-testid="cancel-clear-all-studio-cache-btn"
                        disabled={Boolean(clearingCacheTarget)}
                        onClick={() => setConfirmClearAllCache(false)}
                        className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-lg text-[11px] transition cursor-pointer"
                      >
                        {tr('Cancelar', 'Cancel')}
                      </button>
                    </div>
                  )}
                </div>

                {cacheFeedback && (
                  <div
                    data-testid="studio-cache-feedback"
                    className="px-3 py-2 rounded-lg bg-emerald-950/40 border border-emerald-700/50 text-emerald-300 text-xs flex items-center gap-2"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>{cacheFeedback}</span>
                  </div>
                )}

                <div className="space-y-1.5 text-xs">
                  {(
                    [
                      {
                        category: 'recent-projects' as StudioCacheCategory,
                        label: tr('Proyectos recientes', 'Recent projects'),
                        description: tr('Historial y miniaturas de la lista de archivos recientes', 'History and thumbnails in the recent files list'),
                        count: cacheInventory.recentProjectsCount,
                        unitSingular: tr('proyecto', 'project'),
                        unitPlural: tr('proyectos', 'projects'),
                        icon: FolderOpen,
                      },
                      {
                        category: 'recovery-drafts' as StudioCacheCategory,
                        label: tr('Borradores y recuperación', 'Drafts & recovery'),
                        description: tr('Copias de autoguardado y snapshots de recuperación local', 'Autosave copies and local recovery snapshots'),
                        count: cacheInventory.recoveryDraftsCount,
                        unitSingular: tr('borrador', 'draft'),
                        unitPlural: tr('borradores', 'drafts'),
                        icon: Archive,
                      },
                      {
                        category: 'fonts' as StudioCacheCategory,
                        label: tr('Fuentes tipográficas instaladas', 'Installed fonts'),
                        description: tr('Archivos .ttf, .otf y .woff guardados en el navegador', '.ttf, .otf, and .woff files stored in browser'),
                        count: cacheInventory.customFontsCount,
                        unitSingular: tr('fuente', 'font'),
                        unitPlural: tr('fuentes', 'fonts'),
                        icon: Type,
                      },
                      {
                        category: 'presets' as StudioCacheCategory,
                        label: tr('Pinceles, paletas y presets', 'Brushes, palettes & presets'),
                        description: tr('Pinceles personalizados, degradados, filtros y colores recientes', 'Custom brushes, gradients, filters, and recent colors'),
                        count: cacheInventory.presetsItemCount,
                        unitSingular: tr('elemento', 'item'),
                        unitPlural: tr('elementos', 'items'),
                        icon: Brush,
                      },
                      {
                        category: 'plugins' as StudioCacheCategory,
                        label: tr('Plugins instalados', 'Installed plugins'),
                        description: tr('Extensiones locales registradas en el estudio', 'Local extensions registered in the studio'),
                        count: cacheInventory.pluginsCount,
                        unitSingular: 'plugin',
                        unitPlural: 'plugins',
                        icon: Puzzle,
                      },
                      {
                        category: 'pwa-assets' as StudioCacheCategory,
                        label: tr('Caché offline y recursos PWA', 'Offline cache & PWA assets'),
                        description: tr('Recursos estáticos en caché (conserva modelos de IA)', 'Cached static assets (keeps AI models)'),
                        count: cacheInventory.pwaCacheBucketsCount,
                        unitSingular: tr('caché', 'cache'),
                        unitPlural: tr('cachés', 'caches'),
                        icon: WifiOff,
                      },
                    ] as const
                  ).map(item => {
                    const Icon = item.icon;
                    const isClearing = clearingCacheTarget === item.category || clearingCacheTarget === 'all';
                    const countLabel =
                      item.count === 0
                        ? tr('Vacío', 'Empty')
                        : `${item.count} ${item.count === 1 ? item.unitSingular : item.unitPlural}`;
                    return (
                      <div
                        key={item.category}
                        className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-neutral-900/80 border border-neutral-800/80"
                      >
                        <div className="flex items-center gap-2.5 min-w-0 pr-2">
                          <Icon className="w-4 h-4 text-neutral-400 shrink-0" />
                          <div className="min-w-0">
                            <div className="font-medium text-neutral-200 truncate">{item.label}</div>
                            <div className="text-[11px] text-neutral-500 truncate">{item.description}</div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            data-testid={`cache-count-${item.category}`}
                            className={`px-2 py-0.5 rounded text-[11px] font-mono ${
                              item.count > 0
                                ? 'bg-neutral-800 text-neutral-200 border border-neutral-700'
                                : 'bg-neutral-900 text-neutral-500 border border-neutral-800'
                            }`}
                          >
                            {countLabel}
                          </span>
                          <button
                            type="button"
                            data-testid={`cache-clear-btn-${item.category}`}
                            disabled={Boolean(clearingCacheTarget) || item.count === 0}
                            onClick={() => void handleClearCacheCategory(item.category, item.label)}
                            className="px-2.5 py-1 bg-neutral-800 hover:bg-red-950/60 hover:text-red-300 border border-neutral-700 rounded-lg text-[11px] text-neutral-300 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            {isClearing ? tr('Borrando...', 'Clearing...') : tr('Borrar', 'Clear')}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: PERSONALIZACIÓN (INTERFAZ COMPLETA) */}
          {activeTab === 'theme' && (
            <div className="space-y-5">
              {/* Reset bar + Live preview indicator */}
              <div className="flex items-center justify-between bg-neutral-950/40 px-3 py-2 rounded-lg border border-neutral-800 text-xs">
                <span className="text-neutral-400">
                  {tr('Vista previa en vivo activada · Personaliza cada capa visual del estudio', 'Live preview enabled · Customize every visual layer of the studio')}
                </span>
                <button
                  type="button"
                  onClick={handleResetTheme}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-neutral-400 hover:text-white bg-neutral-800 hover:bg-neutral-700 rounded transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{tr('Restablecer', 'Reset')}</span>
                </button>
              </div>

              {/* 1. Temas Preestablecidos (Presets) */}
              <div className="p-4 bg-neutral-950/60 rounded-xl border border-neutral-800 space-y-3">
                <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-neutral-400" />
                    <h3 className="font-semibold text-white text-xs uppercase tracking-wider">{tr('Temas Preestablecidos', 'Theme Presets')}</h3>
                  </div>
                  <span className="text-[11px] text-neutral-400 font-mono">{tr('8 estilos oscuros y claros', '8 dark & light styles')}</span>
                </div>

                <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5 pt-1">
                  {THEME_PRESETS.map(preset => {
                    const isSelected = localTheme.preset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        data-testid={`theme-preset-${preset.id}`}
                        onClick={() => handleApplyPreset(preset.id)}
                        className={`p-2.5 rounded-lg border text-left transition flex flex-col gap-2 cursor-pointer ${
                          isSelected
                            ? 'border-white bg-neutral-800/80 shadow-md ring-1 ring-white/20'
                            : 'border-neutral-800 bg-neutral-950/40 hover:border-neutral-700 hover:bg-neutral-900/60'
                        }`}
                        style={isSelected ? { borderColor: preset.accentColor } : {}}
                      >
                        <div className="flex items-center justify-between w-full gap-1">
                          <span className={`text-[11px] font-semibold truncate ${isSelected ? 'text-white' : 'text-neutral-300'}`}>
                            {preset.name}
                          </span>
                          <span className="text-[11px] px-1 py-0.5 rounded bg-neutral-800/80 text-neutral-400 shrink-0">
                            {preset.category === 'Claro' ? tr('Claro', 'Light') : tr('Oscuro', 'Dark')}
                          </span>
                        </div>

                        {/* Visual Palette Preview Bar */}
                        <div className="w-full h-4 rounded-md overflow-hidden flex border border-neutral-700/60 shadow-inner">
                          <div className="w-1/4 h-full" style={{ backgroundColor: preset.preview.surface }} title={tr('Superficie', 'Surface')} />
                          <div className="w-1/4 h-full" style={{ backgroundColor: preset.preview.panel }} title={tr('Paneles', 'Panels')} />
                          <div className="w-1/4 h-full" style={{ backgroundColor: preset.preview.workspace }} title={tr('Lienzo', 'Canvas')} />
                          <div className="w-1/4 h-full" style={{ backgroundColor: preset.preview.accent }} title={tr('Acento', 'Accent')} />
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Acento, Selección y Controles */}
              <div className="p-4 bg-neutral-950/60 rounded-xl border border-neutral-800 space-y-3.5">
                <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
                  <div>
                    <h3 className="font-semibold text-white text-xs uppercase tracking-wider">{tr('Acento de Marca y Selección', 'Brand Accent & Selection')}</h3>
                    <p className="text-[11px] text-neutral-400 mt-0.5">{tr('Define botones activos, sliders, reglas, cajas de transformación y guías de selección.', 'Defines active buttons, sliders, rulers, transform boxes, and selection guides.')}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div
                      className="w-6 h-6 rounded-md border border-white/20 shadow-sm"
                      style={{ backgroundColor: localTheme.accentColor }}
                    />
                    <span className="font-mono text-xs font-bold text-white uppercase">{localTheme.accentColor}</span>
                  </div>
                </div>

                {/* Accent swatches */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {ACCENT_SWATCHES.map(swatch => {
                    const isSelected = localTheme.accentColor.toLowerCase() === swatch.hex.toLowerCase();
                    return (
                      <button
                        key={swatch.hex}
                        type="button"
                        onClick={() =>
                          updateThemeField(prev => ({
                            ...prev,
                            accentColor: swatch.hex,
                            preset: 'custom',
                          }))
                        }
                        className={`group relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition cursor-pointer ${
                          isSelected
                            ? 'border-white bg-neutral-800 text-white shadow-sm ring-1 ring-white/30'
                            : 'border-neutral-800 bg-neutral-950/40 text-neutral-400 hover:text-white hover:border-neutral-700'
                        }`}
                      >
                        <span className="w-3.5 h-3.5 rounded-full border border-black/20" style={{ backgroundColor: swatch.hex }} />
                        <span className="text-[11px]">{tr(swatch.name, swatch.nameEn)}</span>
                      </button>
                    );
                  })}

                  {/* Custom accent picker */}
                  <div className="flex items-center gap-1.5 ml-auto bg-neutral-950/50 px-2 py-1 rounded-lg border border-neutral-800">
                    <span className="text-[11px] text-neutral-400">{tr('Acento:', 'Accent:')}</span>
                    <input
                      type="color"
                      aria-label={tr('Color de acento personalizado', 'Custom accent color')}
                      value={/^#[0-9a-fA-F]{6}$/.test(localTheme.accentColor) ? localTheme.accentColor : '#90de4d'}
                      onChange={e =>
                        updateThemeField(prev => ({
                          ...prev,
                          accentColor: e.target.value,
                          preset: 'custom',
                        }))
                      }
                      className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                    />
                    <input
                      type="text"
                      maxLength={7}
                      aria-label={tr('Hexadecimal de color de acento', 'Accent color hex')}
                      value={localTheme.accentColor}
                      onChange={e => {
                        const val = e.target.value;
                        if (val.startsWith('#') || val === '') {
                          updateThemeField(prev => ({ ...prev, accentColor: val, preset: 'custom' }));
                        }
                      }}
                      className="w-20 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] font-mono text-white text-center uppercase"
                    />
                  </div>
                </div>

                {/* Selection Color row */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-neutral-800/80 text-xs">
                  <div>
                    <div className="font-medium text-white">{tr('Color de Selección y Transformación', 'Selection & Transform Color')}</div>
                    <div className="text-[11px] text-neutral-400">{tr('Marcos delimitadores, nodos vectoriales y contornos activos sobre el lienzo.', 'Bounding boxes, vector nodes, and active outlines on the canvas.')}</div>
                  </div>
                  <div className="flex items-center gap-1.5 bg-neutral-950/50 px-2 py-1 rounded-lg border border-neutral-800">
                    <button
                      type="button"
                      onClick={() =>
                        updateThemeField(prev => ({
                          ...prev,
                          selectionColor: prev.accentColor,
                          preset: 'custom',
                        }))
                      }
                      className="px-2 py-0.5 rounded bg-neutral-800 hover:bg-neutral-700 text-[11px] text-neutral-300 cursor-pointer"
                    >
                      {tr('Igual al acento', 'Match accent')}
                    </button>
                    <input
                      type="color"
                      aria-label={tr('Color de selección y transformación', 'Selection and transform color')}
                      value={/^#[0-9a-fA-F]{6}$/.test(localTheme.selectionColor) ? localTheme.selectionColor : localTheme.accentColor}
                      onChange={e =>
                        updateThemeField(prev => ({
                          ...prev,
                          selectionColor: e.target.value,
                          preset: 'custom',
                        }))
                      }
                      className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                    />
                    <input
                      type="text"
                      maxLength={7}
                      aria-label={tr('Hexadecimal de color de selección', 'Selection color hex')}
                      value={localTheme.selectionColor}
                      onChange={e => {
                        const val = e.target.value;
                        if (val.startsWith('#') || val === '') {
                          updateThemeField(prev => ({ ...prev, selectionColor: val, preset: 'custom' }));
                        }
                      }}
                      className="w-20 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] font-mono text-white text-center uppercase"
                    />
                  </div>
                </div>
              </div>

              {/* 3. Estructura de Interfaz (Superficies, Paneles, Bordes y Texto) */}
              <div className="p-4 bg-neutral-950/60 rounded-xl border border-neutral-800 space-y-3">
                <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
                  <div>
                    <h3 className="font-semibold text-white text-xs uppercase tracking-wider">{tr('Estructura de Interfaz', 'UI Surface Structure')}</h3>
                    <p className="text-[11px] text-neutral-400 mt-0.5">{tr('Personaliza el fondo de barras, paneles, tarjetas, bordes, textos y rieles de sliders.', 'Customize bars, panels, cards, borders, text, and slider tracks.')}</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {(
                    [
                      { key: 'surfaceColor', label: tr('Barras y Cabecera', 'Bars & Header'), desc: tr('Navbar, toolbar, pestañas y pie', 'Navbar, toolbar, tabs, and footer') },
                      { key: 'panelColor', label: tr('Paneles y Ventanas', 'Panels & Windows'), desc: tr('Capas, propiedades y modales', 'Layers, properties, and modals') },
                      { key: 'cardColor', label: tr('Tarjetas e Inputs', 'Cards & Inputs'), desc: tr('Campos, listas y botones sec.', 'Fields, lists, and secondary buttons') },
                      { key: 'borderColor', label: tr('Bordes y Divisores', 'Borders & Dividers'), desc: tr('Líneas separadoras de 1px', '1px separator lines') },
                      { key: 'textPrimaryColor', label: tr('Texto Principal', 'Primary Text'), desc: tr('Títulos y etiquetas activas', 'Headings and active labels') },
                      { key: 'textMutedColor', label: tr('Texto Secundario', 'Muted Text'), desc: tr('Subtítulos y atajos', 'Subtitles and shortcuts') },
                    ] as const
                  ).map(item => {
                    const currentHex = localTheme[item.key];
                    const safeHex = /^#[0-9a-fA-F]{6}$/.test(currentHex) ? currentHex : '#18181b';
                    return (
                      <div
                        key={item.key}
                        className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-neutral-900/60 border border-neutral-800"
                      >
                        <div className="min-w-0">
                          <div className="text-[11px] font-semibold text-white truncate">{item.label}</div>
                          <div className="text-[11px] text-neutral-400 truncate">{item.desc}</div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="color"
                            aria-label={item.label}
                            value={safeHex}
                            onChange={e =>
                              updateThemeField(prev => ({
                                ...prev,
                                [item.key]: e.target.value,
                                preset: 'custom',
                              }))
                            }
                            className="w-6 h-6 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
                          />
                          <input
                            type="text"
                            maxLength={7}
                            aria-label={`Hex ${item.label}`}
                            value={currentHex}
                            onChange={e => {
                              const val = e.target.value;
                              if (val.startsWith('#') || val === '') {
                                updateThemeField(prev => ({
                                  ...prev,
                                  [item.key]: val,
                                  preset: 'custom',
                                }));
                              }
                            }}
                            className="w-[66px] px-1 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] font-mono text-white text-center uppercase"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Slider Track Color */}
                <div className="flex flex-wrap items-center justify-between gap-3 pt-2.5 border-t border-neutral-800/80 text-xs">
                  <div>
                    <div className="font-medium text-white">{tr('Riel de Controles Deslizantes (Sliders)', 'Slider Track Color')}</div>
                    <div className="text-[11px] text-neutral-400">{tr('Color de fondo de la barra inactiva de todos los sliders.', 'Background color of inactive track on all sliders.')}</div>
                  </div>
                  <div className="flex items-center gap-2 bg-neutral-950/50 px-2.5 py-1 rounded-lg border border-neutral-800">
                    <button
                      type="button"
                      onClick={() =>
                        updateThemeField(prev => ({
                          ...prev,
                          sliderTrackColor: prev.sliderTrackColor === 'auto' ? '#3f3f46' : 'auto',
                          preset: 'custom',
                        }))
                      }
                      className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer transition ${
                        localTheme.sliderTrackColor === 'auto'
                          ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)]'
                          : 'bg-neutral-800 text-neutral-300 hover:bg-neutral-700'
                      }`}
                    >
                      {localTheme.sliderTrackColor === 'auto' ? tr('Automático', 'Auto') : tr('Personalizado', 'Custom')}
                    </button>
                    {localTheme.sliderTrackColor !== 'auto' && (
                      <>
                        <input
                          type="color"
                          aria-label={tr('Color del riel de sliders', 'Slider track color')}
                          value={
                            /^#[0-9a-fA-F]{6}$/.test(localTheme.sliderTrackColor)
                              ? localTheme.sliderTrackColor
                              : '#3f3f46'
                          }
                          onChange={e =>
                            updateThemeField(prev => ({
                              ...prev,
                              sliderTrackColor: e.target.value,
                              preset: 'custom',
                            }))
                          }
                          className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                        />
                        <input
                          type="text"
                          maxLength={7}
                          aria-label={tr('Hexadecimal del riel de sliders', 'Slider track hex')}
                          value={localTheme.sliderTrackColor}
                          onChange={e => {
                            const val = e.target.value;
                            if (val.startsWith('#') || val === '') {
                              updateThemeField(prev => ({
                                ...prev,
                                sliderTrackColor: val,
                                preset: 'custom',
                              }));
                            }
                          }}
                          className="w-20 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] font-mono text-white text-center uppercase"
                        />
                      </>
                    )}
                  </div>
                </div>

                {/* Escala de Interfaz (Legibilidad de Texto) */}
                <div className="pt-3 border-t border-neutral-800/80 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="font-medium text-white">{tr('Escala de Interfaz y Legibilidad', 'UI Scale & Readability')}</div>
                      <div className="text-[11px] text-neutral-400">
                        {tr('Amplía o reduce el tamaño de textos y controles del estudio sin alterar la escala del lienzo.', 'Scales studio text and controls without changing canvas zoom.')}
                      </div>
                    </div>
                    <span
                      data-testid="ui-scale-value"
                      className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-neutral-800 border border-neutral-700"
                      style={{ color: localTheme.accentColor }}
                    >
                      {Math.round(normalizeUiScale(localTheme.uiScale) * 100)}%
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {[
                      { value: 0.95, label: tr('95% Compacto', '95% Compact') },
                      { value: 1, label: tr('100% Estándar', '100% Default') },
                      { value: 1.1, label: tr('110% Cómodo', '110% Comfortable') },
                      { value: 1.2, label: tr('120% Grande', '120% Large') },
                      { value: 1.3, label: tr('130% Accesible', '130% Accessible') },
                    ].map(opt => {
                      const active = Math.abs(normalizeUiScale(localTheme.uiScale) - opt.value) < 0.01;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          data-testid={`ui-scale-preset-${Math.round(opt.value * 100)}`}
                          onClick={() =>
                            updateThemeField(prev => ({
                              ...prev,
                              uiScale: opt.value,
                            }))
                          }
                          className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition cursor-pointer ${
                            active
                              ? 'bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] border-transparent font-semibold'
                              : 'bg-neutral-900/70 border-neutral-800 text-neutral-300 hover:text-white hover:border-neutral-700'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="flex items-center gap-3 pt-0.5">
                    <div className="flex-1">
                      <RangeSlider
                        min={90}
                        max={130}
                        step={5}
                        unit="%"
                        aria-label={tr('Escala de interfaz', 'UI scale')}
                        accentColor={localTheme.accentColor}
                        size="sm"
                        value={Math.round(normalizeUiScale(localTheme.uiScale) * 100)}
                        onValueChange={val =>
                          updateThemeField(prev => ({
                            ...prev,
                            uiScale: normalizeUiScale(val / 100),
                          }))
                        }
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* 4. Color de la Simetría (Mirror Line) */}
              <div className="p-4 bg-neutral-950/60 rounded-xl border border-neutral-800 space-y-3">
                <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
                  <div>
                    <h3 className="font-semibold text-white text-xs uppercase tracking-wider">{tr('Color de la Simetría (Modo Espejo)', 'Symmetry Color (Mirror Mode)')}</h3>
                    <p className="text-[11px] text-neutral-400 mt-0.5">{tr('Color del eje guía de simetría y del tirador de desplazamiento en el lienzo.', 'Color of the symmetry axis guide and drag handle on the canvas.')}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div
                      className="w-6 h-6 rounded-md border border-white/20 shadow-sm"
                      style={{ backgroundColor: localTheme.mirrorColor }}
                    />
                    <span className="font-mono text-xs font-bold text-white uppercase">{localTheme.mirrorColor}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {ACCENT_SWATCHES.map(swatch => {
                    const isSelected = localTheme.mirrorColor.toLowerCase() === swatch.hex.toLowerCase();
                    return (
                      <button
                        key={`mirror_${swatch.hex}`}
                        type="button"
                        onClick={() =>
                          updateThemeField(prev => ({
                            ...prev,
                            mirrorColor: swatch.hex,
                            preset: 'custom',
                          }))
                        }
                        className={`group relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition cursor-pointer ${
                          isSelected
                            ? 'border-white bg-neutral-800 text-white shadow-sm ring-1 ring-white/30'
                            : 'border-neutral-800 bg-neutral-950/40 text-neutral-400 hover:text-white hover:border-neutral-700'
                        }`}
                      >
                        <span className="w-3.5 h-3.5 rounded-full border border-black/20" style={{ backgroundColor: swatch.hex }} />
                        <span className="text-[11px]">{tr(swatch.name, swatch.nameEn)}</span>
                      </button>
                    );
                  })}

                  <div className="flex items-center gap-1.5 ml-auto bg-neutral-950/50 px-2 py-1 rounded-lg border border-neutral-800">
                    <span className="text-[11px] text-neutral-400">{tr('Personalizado:', 'Custom:')}</span>
                    <input
                      type="color"
                      aria-label={tr('Color de simetría', 'Symmetry color')}
                      value={/^#[0-9a-fA-F]{6}$/.test(localTheme.mirrorColor) ? localTheme.mirrorColor : '#90de4d'}
                      onChange={e =>
                        updateThemeField(prev => ({
                          ...prev,
                          mirrorColor: e.target.value,
                          preset: 'custom',
                        }))
                      }
                      className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                    />
                    <input
                      type="text"
                      maxLength={7}
                      aria-label={tr('Hexadecimal de simetría', 'Symmetry color hex')}
                      value={localTheme.mirrorColor}
                      onChange={e => {
                        const val = e.target.value;
                        if (val.startsWith('#') || val === '') {
                          updateThemeField(prev => ({ ...prev, mirrorColor: val, preset: 'custom' }));
                        }
                      }}
                      className="w-20 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] font-mono text-white text-center uppercase"
                    />
                  </div>
                </div>

                {/* Estilo de línea de simetría */}
                <div className="flex items-center justify-between pt-2 border-t border-neutral-800/80 text-xs">
                  <span className="text-neutral-300 font-medium">{tr('Estilo visual del eje de simetría:', 'Symmetry axis line style:')}</span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateThemeField(prev => ({ ...prev, mirrorLineStyle: 'solid' }))}
                      className={`px-3 py-1 rounded-lg border text-xs font-medium transition cursor-pointer ${
                        localTheme.mirrorLineStyle === 'solid'
                          ? 'bg-neutral-800 border-white text-white font-bold'
                          : 'bg-neutral-950/50 border-neutral-800 text-neutral-400 hover:text-white'
                      }`}
                    >
                      {tr('Línea Sólida', 'Solid Line')}
                    </button>
                    <button
                      type="button"
                      onClick={() => updateThemeField(prev => ({ ...prev, mirrorLineStyle: 'dashed' }))}
                      className={`px-3 py-1 rounded-lg border text-xs font-medium transition cursor-pointer ${
                        localTheme.mirrorLineStyle === 'dashed'
                          ? 'bg-neutral-800 border-white text-white font-bold'
                          : 'bg-neutral-950/50 border-neutral-800 text-neutral-400 hover:text-white'
                      }`}
                    >
                      {tr('Línea Discontinua', 'Dashed Line')}
                    </button>
                  </div>
                </div>
              </div>

              {/* 5. Espacio de Trabajo y Lienzo */}
              <div className="p-4 bg-neutral-950/60 rounded-xl border border-neutral-800 space-y-3">
                <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
                  <div>
                    <h3 className="font-semibold text-white text-xs uppercase tracking-wider">{tr('Espacio de Trabajo y Lienzo', 'Workspace & Canvas')}</h3>
                    <p className="text-[11px] text-neutral-400 mt-0.5">{tr('Fondo alrededor del documento, cuadrícula de puntos y borde del marco del lienzo.', 'Background around the document, dot grid, and canvas frame border.')}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <div
                      className="w-6 h-6 rounded-md border border-white/20 shadow-sm"
                      style={{ backgroundColor: localTheme.workspaceBackground }}
                    />
                    <span className="font-mono text-xs font-bold text-white uppercase">{localTheme.workspaceBackground}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {WORKSPACE_BG_SWATCHES.map(swatch => {
                    const isSelected = localTheme.workspaceBackground.toLowerCase() === swatch.hex.toLowerCase();
                    return (
                      <button
                        key={swatch.hex}
                        type="button"
                        onClick={() =>
                          updateThemeField(prev => ({
                            ...prev,
                            workspaceBackground: swatch.hex,
                            preset: 'custom',
                          }))
                        }
                        className={`group relative flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition cursor-pointer ${
                          isSelected
                            ? 'border-white bg-neutral-800 text-white shadow-sm ring-1 ring-white/30'
                            : 'border-neutral-800 bg-neutral-950/40 text-neutral-400 hover:text-white hover:border-neutral-700'
                        }`}
                      >
                        <span className="w-3.5 h-3.5 rounded-full border border-white/20 shadow-inner" style={{ backgroundColor: swatch.hex }} />
                        <span className="text-[11px]">{tr(swatch.name, swatch.nameEn)}</span>
                      </button>
                    );
                  })}

                  <div className="flex items-center gap-1.5 ml-auto bg-neutral-950/50 px-2 py-1 rounded-lg border border-neutral-800">
                    <span className="text-[11px] text-neutral-400">{tr('Fondo:', 'Background:')}</span>
                    <input
                      type="color"
                      aria-label={tr('Color del fondo del espacio de trabajo', 'Workspace background color')}
                      value={/^#[0-9a-fA-F]{6}$/.test(localTheme.workspaceBackground) ? localTheme.workspaceBackground : '#18181b'}
                      onChange={e =>
                        updateThemeField(prev => ({
                          ...prev,
                          workspaceBackground: e.target.value,
                          preset: 'custom',
                        }))
                      }
                      className="w-6 h-6 rounded cursor-pointer border-0 bg-transparent p-0"
                    />
                    <input
                      type="text"
                      maxLength={7}
                      aria-label={tr('Hexadecimal del fondo del espacio de trabajo', 'Workspace background hex')}
                      value={localTheme.workspaceBackground}
                      onChange={e => {
                        const val = e.target.value;
                        if (val.startsWith('#') || val === '') {
                          updateThemeField(prev => ({ ...prev, workspaceBackground: val, preset: 'custom' }));
                        }
                      }}
                      className="w-20 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] font-mono text-white text-center uppercase"
                    />
                  </div>
                </div>

                {/* Cuadrícula de puntos y color de borde del lienzo */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2.5 border-t border-neutral-800/80 text-xs">
                  <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-neutral-900/60 border border-neutral-800">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={localTheme.workspaceGrid}
                        onChange={e =>
                          updateThemeField(prev => ({ ...prev, workspaceGrid: e.target.checked }))
                        }
                        className="w-4 h-4 rounded cursor-pointer"
                        style={{ accentColor: localTheme.accentColor }}
                      />
                      <Grid className="w-3.5 h-3.5 text-neutral-400" />
                      <span className="text-neutral-200 font-medium">{tr('Puntos de fondo', 'Background dots')}</span>
                    </label>
                    {localTheme.workspaceGrid && (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          aria-label={tr('Color de puntos del espacio de trabajo', 'Workspace dot color')}
                          value={/^#[0-9a-fA-F]{6}$/.test(localTheme.workspaceGridColor) ? localTheme.workspaceGridColor : '#27272a'}
                          onChange={e =>
                            updateThemeField(prev => ({
                              ...prev,
                              workspaceGridColor: e.target.value,
                              preset: 'custom',
                            }))
                          }
                          className="w-5 h-5 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
                        />
                        <span className="font-mono text-[11px] text-neutral-400 uppercase">{localTheme.workspaceGridColor}</span>
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-neutral-900/60 border border-neutral-800">
                    <span className="text-neutral-200 font-medium">{tr('Marco del lienzo', 'Canvas frame')}</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        aria-label={tr('Color del marco del lienzo', 'Canvas frame color')}
                        value={/^#[0-9a-fA-F]{6}$/.test(localTheme.canvasBorderColor) ? localTheme.canvasBorderColor : '#3f3f46'}
                        onChange={e =>
                          updateThemeField(prev => ({
                            ...prev,
                            canvasBorderColor: e.target.value,
                            preset: 'custom',
                          }))
                        }
                        className="w-5 h-5 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
                      />
                      <input
                        type="text"
                        maxLength={7}
                        aria-label={tr('Hexadecimal del marco del lienzo', 'Canvas frame color hex')}
                        value={localTheme.canvasBorderColor}
                        onChange={e => {
                          const val = e.target.value;
                          if (val.startsWith('#') || val === '') {
                            updateThemeField(prev => ({
                              ...prev,
                              canvasBorderColor: val,
                              preset: 'custom',
                            }));
                          }
                        }}
                        className="w-[66px] px-1 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] font-mono text-white text-center uppercase"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: ATAJOS DE TECLADO */}
          {activeTab === 'shortcuts' && (
            <div className="space-y-4">
              {hasConflicts && (
                <div className="p-2.5 bg-amber-950/40 border border-amber-500/60 rounded-lg flex items-center justify-between text-amber-300 text-xs">
                  <div className="flex items-center gap-2">
                    <span>⚠️</span>
                    <span>{tr('Hay teclas en conflicto. Asigna una tecla diferente antes de guardar.', 'There are shortcut conflicts. Assign a different key before saving.')}</span>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between bg-neutral-950/50 px-3 py-2 rounded-lg border border-neutral-800 text-xs">
                <span className="text-neutral-400 font-medium">{tr('Asignación de atajos de teclado rápidos', 'Custom keyboard shortcut assignments')}</span>
                <button
                  type="button"
                  onClick={handleResetShortcuts}
                  className="flex items-center gap-1 px-2.5 py-1 text-xs text-neutral-400 hover:text-white bg-neutral-800 hover:bg-neutral-700 rounded transition shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{tr('Restablecer', 'Reset')}</span>
                </button>
              </div>

              <div className="space-y-4">
                {SHORTCUT_CATEGORIES.map(category => {
                  const categoryKeys = (Object.keys(shortcutLabels) as Array<keyof KeyboardShortcutsConfig>).filter(
                    k => shortcutLabels[k]?.category === category.id
                  );
                  if (categoryKeys.length === 0) return null;

                  return (
                    <div key={category.id} className="space-y-2">
                      <div className="flex items-center justify-between border-b border-neutral-800/80 pb-1">
                        <h4 className="text-[11px] font-semibold uppercase tracking-wider text-neutral-300">
                          {tr(category.id, category.labelEn)}
                        </h4>
                        {category.hint && (
                          <span className="text-[11px] text-neutral-500">{tr(category.hint, category.hintEn || category.hint)}</span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {categoryKeys.map(key => {
                          const info = shortcutLabels[key];
                          const infoName = tr(info.name, info.nameEn);
                          const infoDesc = tr(info.description, info.descriptionEn);
                          const currentKey = localShortcuts[key] ?? DEFAULT_KEYBOARD_SHORTCUTS[key];
                          const conflicts = conflictsMap[key];
                          const hasConflict = Boolean(conflicts && conflicts.length > 0);

                          return (
                            <div
                              key={key}
                              className={`flex flex-col p-2.5 rounded-lg border transition ${
                                hasConflict
                                  ? 'bg-amber-950/30 border-amber-600/70 shadow-sm shadow-amber-950/40'
                                  : 'bg-neutral-950/40 border-neutral-800 hover:border-neutral-700'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <div className="min-w-0 pr-2">
                                  <div className={`text-xs font-medium truncate ${hasConflict ? 'text-amber-200' : 'text-white'}`}>
                                    {infoName}
                                  </div>
                                  <div className="text-[11px] text-neutral-400 truncate">{infoDesc}</div>
                                </div>

                                <div className="flex items-center gap-1.5 shrink-0">
                                  {CTRL_SHIFT_COMMAND_KEYS.includes(key) && (
                                    <span className="px-1.5 py-0.5 bg-neutral-800 text-[11px] text-neutral-400 rounded font-mono">
                                      Ctrl+Shift+
                                    </span>
                                  )}
                                  {CTRL_COMMAND_KEYS.includes(key) && (
                                    <span className="px-1.5 py-0.5 bg-neutral-800 text-[11px] text-neutral-400 rounded font-mono">
                                      Ctrl +
                                    </span>
                                  )}
                                  {SHIFT_COMMAND_KEYS.includes(key) && (
                                    <span className="px-1.5 py-0.5 bg-neutral-800 text-[11px] text-neutral-400 rounded font-mono">
                                      Shift +
                                    </span>
                                  )}
                                  <input
                                    type="text"
                                    data-testid={`shortcut-input-${key}`}
                                    aria-label={tr(`Atajo para ${infoName}`, `Shortcut for ${infoName}`)}
                                    value={currentKey.toUpperCase()}
                                    onFocus={e => e.target.select()}
                                    onKeyDown={e => {
                                      if (e.key === 'Tab' || e.key === 'Escape' || e.key === 'Enter') return;
                                      if (e.ctrlKey || e.metaKey || e.altKey) return;
                                      if (e.key.length === 1 && e.key.trim().length === 1) {
                                        e.preventDefault();
                                        handleShortcutChange(key, e.key);
                                      }
                                    }}
                                    onChange={e => handleShortcutChange(key, e.target.value)}
                                    className={`w-8 h-8 text-center text-xs font-bold font-mono rounded focus:outline-none uppercase ${
                                      hasConflict
                                        ? 'bg-amber-900/60 border-2 border-amber-500 text-amber-200 focus:border-amber-400'
                                        : 'bg-neutral-800 border border-neutral-700 text-white focus:border-neutral-500'
                                    }`}
                                    style={!hasConflict ? { color: localTheme.accentColor } : {}}
                                  />
                                </div>
                              </div>

                              {hasConflict && conflicts && (
                                <div className="mt-1.5 pt-1.5 border-t border-amber-800/40 flex items-center gap-1 text-[11px] text-amber-300">
                                  <span className="font-semibold">⚠️ {tr('En conflicto con:', 'Conflicts with:')}</span>
                                  <span className="truncate">{conflicts.join(', ')}</span>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-3.5 border-t border-neutral-800 bg-neutral-950/70">
          <div className="text-[11px] text-neutral-400">
            {hasConflicts ? (
              <span className="text-amber-400 font-medium flex items-center gap-1">
                <span>⚠️</span> {tr('Hay conflictos de teclado pendientes por resolver.', 'Resolve keyboard shortcut conflicts before saving.')}
              </span>
            ) : (
              <span>{tr('Configuración lista para guardar y aplicar', 'Settings ready to save and apply')}</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCancelAndClose}
              className="px-4 py-2 text-xs font-medium text-neutral-400 hover:text-white rounded-lg transition cursor-pointer"
            >
              {t.common.cancel}
            </button>
            <button
              type="button"
              disabled={hasConflicts}
              onClick={handleSaveAll}
              data-testid="settings-save-btn"
              className={`px-5 py-2 text-xs font-semibold rounded-lg transition flex items-center gap-1.5 shadow-md cursor-pointer ${
                hasConflicts
                  ? 'bg-neutral-700 opacity-50 cursor-not-allowed text-white'
                  : 'hover:brightness-110 active:scale-95'
              }`}
              style={{
                backgroundColor: hasConflicts ? undefined : localTheme.accentColor,
                color: hasConflicts ? undefined : accentContrastText,
              }}
            >
              <Check className="w-4 h-4" />
              <span>{tr('Guardar Cambios', 'Save Changes')}</span>
            </button>
          </div>
        </div>
    </DraggableFloatingWindow>
  );
};
