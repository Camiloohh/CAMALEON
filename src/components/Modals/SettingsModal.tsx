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

const shortcutLabels: Record<keyof KeyboardShortcutsConfig, { name: string; category: string; description: string }> = {
  select: { name: 'Selección y Mover', category: 'Herramientas', description: 'Seleccionar, mover y transformar capas u objetos' },
  directSelect: { name: 'Selección Directa (Nodos)', category: 'Herramientas', description: 'Editar puntos de ancla y manejadores' },
  marquee: { name: 'Marco Rectangular / Elíptico', category: 'Selección', description: 'Trazar selecciones geométricas limpias (Shift+tecla alterna Rectángulo/Elipse)' },
  magicWand: { name: 'Varita Mágica', category: 'Selección', description: 'Seleccionar áreas de color uniforme con un clic por tolerancia' },
  selectBrush: { name: 'Pincel de Selección', category: 'Selección', description: 'Pintar directamente para definir áreas seleccionadas' },
  lasso: { name: 'Herramienta Lazo', category: 'Selección', description: 'Dibujar selección a mano alzada' },
  polyLasso: { name: 'Lazo Poligonal', category: 'Selección', description: 'Selección mediante segmentos rectos' },
  magneticLasso: { name: 'Lazo Magnético', category: 'Selección', description: 'Ajuste inteligente automático a bordes de contraste' },
  aiSelect: { name: 'Selección Inteligente (IA)', category: 'Selección', description: 'Detectar y aislar objetos con un clic o caja (SlimSAM / YOLOS)' },
  brush: { name: 'Pincel de Pintura', category: 'Herramientas', description: 'Trazos libres rasterizados o en máscara' },
  eraser: { name: 'Borrador', category: 'Herramientas', description: 'Borrar en capa raster o revelar en máscara' },
  cloneStamp: { name: 'Tampón de Clonar', category: 'Herramientas', description: 'Alt+Clic fija origen y clona textura sobre capas raster' },
  healingBrush: { name: 'Pincel Corrector', category: 'Herramientas', description: 'Corrige imperfecciones igualando tono y textura' },
  fill: { name: 'Bote de Pintura', category: 'Herramientas', description: 'Relleno de área por tolerancia' },
  gradient: { name: 'Degradado', category: 'Herramientas', description: 'Crear o editar degradados suaves o por bandas' },
  eyedropper: { name: 'Cuentagotas', category: 'Herramientas', description: 'Muestrear color del lienzo' },
  pen: { name: 'Pluma Bézier', category: 'Herramientas', description: 'Trazar curvas y polígonos vectoriales' },
  shape: { name: 'Formas Vectoriales', category: 'Herramientas', description: 'Rectángulo, círculo, estrella, polígono' },
  text: { name: 'Texto Vectorial', category: 'Herramientas', description: 'Insertar tipografía en lienzo' },
  crop: { name: 'Recortar Lienzo', category: 'Herramientas', description: 'Ajustar límites del documento' },
  hand: { name: 'Mano (Desplazar)', category: 'Herramientas', description: 'Panorámica del espacio' },
  rotateView: { name: 'Rotar Lienzo', category: 'Herramientas', description: 'Rotar vista del lienzo temporalmente sin alterar píxeles' },
  zoom: { name: 'Lupa (Zoom)', category: 'Herramientas', description: 'Acercar o alejar lienzo' },
  brushSizeDecrease: { name: 'Reducir Tamaño (Pincel / Borrador / Sel.)', category: 'Pincel y Borrador', description: 'Disminuye el diámetro activo en Pincel, Borrador y Pincel de selección' },
  brushSizeIncrease: { name: 'Aumentar Tamaño (Pincel / Borrador / Sel.)', category: 'Pincel y Borrador', description: 'Incrementa el diámetro activo en Pincel, Borrador y Pincel de selección' },
  brushHardnessDecrease: { name: 'Reducir Dureza (Pincel / Borrador / Sel.)', category: 'Pincel y Borrador', description: 'Suaviza el borde activo en Pincel, Borrador y Pincel de selección' },
  brushHardnessIncrease: { name: 'Aumentar Dureza (Pincel / Borrador / Sel.)', category: 'Pincel y Borrador', description: 'Endurece el borde activo en Pincel, Borrador y Pincel de selección' },
  swapMaskColors: { name: 'Intercambiar Blanco / Negro (Máscara)', category: 'Máscaras de Capa', description: 'Alterna color frontal y de fondo al editar máscara' },
  resetMaskColors: { name: 'Restablecer Blanco / Negro (Máscara)', category: 'Máscaras de Capa', description: 'Restaura negro frontal y blanco de fondo en máscara' },
  mirror: { name: 'Modo Espejo', category: 'Simetría', description: 'Alternar línea de simetría' },
  selectAll: { name: 'Seleccionar Todo (Ctrl + tecla)', category: 'Selección', description: 'Selecciona todo el lienzo activo' },
  deselect: { name: 'Deseleccionar (Ctrl + tecla)', category: 'Selección', description: 'Limpia la selección activa' },
  invertSelection: { name: 'Invertir Selección (Ctrl + Shift + tecla)', category: 'Selección', description: 'Invierte las áreas seleccionadas' },
  undo: { name: 'Deshacer (Ctrl + tecla)', category: 'Comandos (Ctrl)', description: 'Revertir última acción' },
  redo: { name: 'Rehacer (Ctrl + tecla)', category: 'Comandos (Ctrl)', description: 'Reaplicar acción' },
  save: { name: 'Guardar .cami (Ctrl + tecla)', category: 'Comandos (Ctrl)', description: 'Descargar proyecto' },
  transform: { name: 'Transformación Libre (Ctrl + tecla)', category: 'Comandos (Ctrl)', description: 'Escalar y rotar (también Alt + T en navegador)' },
  duplicate: { name: 'Duplicar Capa / Selección (Ctrl + tecla)', category: 'Comandos (Ctrl)', description: 'Duplicar capa o contenido seleccionado' },
  mergeLayers: { name: 'Combinar Capas (Ctrl + tecla)', category: 'Comandos (Ctrl)', description: 'Combinar capas seleccionadas hacia abajo' },
  groupLayers: { name: 'Agrupar en Carpeta (Ctrl + tecla)', category: 'Comandos (Ctrl)', description: 'Crear grupo con las capas seleccionadas' },
  curves: { name: 'Curvas Tonales (Ctrl + tecla)', category: 'Comandos (Ctrl)', description: 'Editor de curvas Bézier' },
  invert: { name: 'Invertir Colores (Ctrl + tecla)', category: 'Comandos (Ctrl)', description: 'Invertir canales RGB' },
  snapToggle: { name: 'Alternar Snap (Ctrl + tecla)', category: 'Vista y Guías (Ctrl)', description: 'Activar o desactivar ajuste magnético' },
  smartGuides: { name: 'Guías Inteligentes (Ctrl + tecla)', category: 'Vista y Guías (Ctrl)', description: 'Mostrar u ocultar guías inteligentes' },
  gridToggle: { name: 'Mostrar Cuadrícula (Ctrl + tecla)', category: 'Vista y Guías (Ctrl)', description: 'Mostrar u ocultar cuadrícula de lienzo' },
  flipViewHorizontal: { name: 'Flipear Vista Horizontal', category: 'Vista y Guías', description: 'Espejar temporalmente la perspectiva horizontal del lienzo' },
  flipViewVertical: { name: 'Flipear Vista Vertical (Shift + tecla)', category: 'Vista y Guías', description: 'Espejar temporalmente la perspectiva vertical del lienzo' },
  resetView: { name: 'Restaurar Vista (0° / Normal)', category: 'Vista y Guías', description: 'Restablecer rotación y volteo temporal del lienzo' },
  compositionGuideCycle: { name: 'Cambiar Guía de Composición (Ctrl + Shift + tecla)', category: 'Vista y Guías', description: 'Alternar entre Tercios, Fibonacci, Centrales, Diagonales y Triángulos' },
};

const SHORTCUT_CATEGORIES: Array<{ id: string; hint?: string }> = [
  { id: 'Selección', hint: 'Herramientas de selección rasterizada y comandos' },
  { id: 'Pincel y Borrador', hint: 'Vinculados automáticamente a Pincel, Borrador y Pincel de selección' },
  { id: 'Herramientas' },
  { id: 'Máscaras de Capa' },
  { id: 'Simetría' },
  { id: 'Comandos (Ctrl)' },
  { id: 'Vista y Guías', hint: 'Perspectiva temporal y guías de composición' },
  { id: 'Vista y Guías (Ctrl)' },
];

const CTRL_COMMAND_KEYS = CTRL_SHORTCUT_KEYS;
const CTRL_SHIFT_COMMAND_KEYS = CTRL_SHIFT_SHORTCUT_KEYS;
const SHIFT_COMMAND_KEYS = SHIFT_SHORTCUT_KEYS;

const ACCENT_SWATCHES = [
  { name: 'Lima Camaleón (Marca)', hex: '#90de4d' },
  { name: 'Esmeralda', hex: '#10b981' },
  { name: 'Cian', hex: '#06b6d4' },
  { name: 'Azul', hex: '#3b82f6' },
  { name: 'Violeta', hex: '#8b5cf6' },
  { name: 'Rosa', hex: '#ec4899' },
  { name: 'Naranja Blender', hex: '#ea7600' },
  { name: 'Ámbar', hex: '#f59e0b' },
  { name: 'Rojo', hex: '#ef4444' },
];

const WORKSPACE_BG_SWATCHES = [
  { name: 'Negro Puro', hex: '#09090b' },
  { name: 'Carbón', hex: '#18181b' },
  { name: 'Blender 4', hex: '#303030' },
  { name: 'Grafito', hex: '#262626' },
  { name: 'Medianoche', hex: '#0f172a' },
  { name: 'Obsidiana', hex: '#14121d' },
  { name: 'Gris Neutro', hex: '#475569' },
  { name: 'Estudio Claro', hex: '#cbd5e1' },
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
  const { locale, setLocale, t } = useI18n();
  const [activeTab, setActiveTab] = useState<'shortcuts' | 'general' | 'theme'>('general');
  const [localShortcuts, setLocalShortcuts] = useState<KeyboardShortcutsConfig>({ ...shortcuts });
  const [localHistorySteps, setLocalHistorySteps] = useState<number>(maxHistorySteps);
  const [localPreferences, setLocalPreferences] = useState<GeneralPreferences>({ ...generalPreferences });
  const [localTheme, setLocalTheme] = useState<ThemeConfig>(() => normalizeThemeConfig(themeConfig));
  const [savedSuccess, setSavedSuccess] = useState(false);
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
  const saveTimerRef = useRef<number | null>(null);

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
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
        saveTimerRef.current = null;
      }
      setLocalShortcuts({ ...shortcuts });
      setLocalHistorySteps(maxHistorySteps);
      setLocalPreferences({ ...generalPreferences });
      setLocalTheme(normalizeThemeConfig(themeConfig));
      setSavedSuccess(false);
      setModelDownloadError(null);
      setConfirmClearAllCache(false);
      setCacheFeedback(null);
      setPerfConfig(loadPerformanceConfig());
      setSwapStats(opfsTileSwapManager.getStats());
      getAllModelsCacheStatus().then(setAiCacheStatus).catch(() => {});
      void refreshCacheInventory();
    } else if (!isOpen && wasOpen && saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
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
            .map(other => shortcutLabels[other]?.name || other);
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
  }, [localShortcuts]);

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
      statusText: `Iniciando descarga de ${AI_MODEL_REGISTRY[mid].featureLabel}...`,
    });
    try {
      await downloadAiModelToCache(mid, info => {
        setModelDownloadProgress(info);
      });
      const next = await getAllModelsCacheStatus();
      setAiCacheStatus(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'No se pudo descargar el modelo.';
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
      setCacheFeedback(`${label} limpiado correctamente.`);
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
      setCacheFeedback('Todo el caché del estudio ha sido limpiado.');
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

    setSavedSuccess(true);
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      setSavedSuccess(false);
      onClose();
    }, 280);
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
        title="Arrastrar para mover ventana"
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
            <h2 className="text-base font-semibold text-white">Configuración del Editor</h2>
            <p className="text-xs text-neutral-400">Preferencias generales, atajos e interfaz personalizable</p>
          </div>
        </div>
        <button
          onClick={handleCancelAndClose}
          aria-label="Cerrar"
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
            <span>Preferencias Generales</span>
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
            <span>Personalización</span>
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
            <span>Atajos de Teclado</span>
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
                <span className="text-neutral-400">Comportamiento del lienzo, historial y simetría</span>
                <button
                  type="button"
                  onClick={handleResetGeneral}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-neutral-400 hover:text-white bg-neutral-800 hover:bg-neutral-700 rounded transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restablecer</span>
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
                  <h3 className="font-semibold text-white text-xs uppercase tracking-wider">Lienzo y Espacio de Trabajo</h3>
                </div>

                <div className="space-y-2.5 pt-1">
                  <label className="flex items-center justify-between p-2 rounded-lg hover:bg-neutral-800/40 cursor-pointer transition">
                    <div>
                      <div className="text-xs font-medium text-white">Mostrar reglas métricas</div>
                      <div className="text-[11px] text-neutral-400">Regla superior y lateral con línea de cursor y marcas dinámicas en píxeles.</div>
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
                      <div className="text-xs font-medium text-white">Ajustar a píxeles enteros (Pixel Snapping)</div>
                      <div className="text-[11px] text-neutral-400">Redondea posiciones y dimensiones para bordes nítidos sin subpíxeles borrosos.</div>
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
                      <div className="text-xs font-medium text-white">Cuadrícula de transparencia (damero)</div>
                      <div className="text-[11px] text-neutral-400">Patrón de cuadros para visualizar áreas transparentes en capas y lienzo.</div>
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
                  <h3 className="font-semibold text-white text-xs uppercase tracking-wider">Modo Espejo (Simetría)</h3>
                  <span
                    className="text-[11px] px-2 py-0.5 rounded font-mono font-medium"
                    style={{
                      backgroundColor: localPreferences.mirrorEnabled ? `${localTheme.mirrorColor}25` : '#262626',
                      color: localPreferences.mirrorEnabled ? localTheme.mirrorColor : '#737373',
                    }}
                  >
                    {localPreferences.mirrorEnabled ? 'Activo' : 'Desactivado'}
                  </span>
                </div>

                <div className="space-y-2.5 pt-1">
                  <label className="flex items-center justify-between p-2 rounded-lg hover:bg-neutral-800/40 cursor-pointer transition">
                    <div>
                      <div className="text-xs font-medium text-white">Activar simetría en tiempo real</div>
                      <div className="text-[11px] text-neutral-400">Duplica trazos de pincel y borrado automáticamente al otro lado del eje.</div>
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
                      <div className="text-xs font-medium text-white">Mostrar línea guía del eje de simetría</div>
                      <div className="text-[11px] text-neutral-400">Dibuja la línea vertical y el tirador superior de posición en el lienzo.</div>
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
                        <div className="text-xs font-medium text-white">Bloquear posición del eje de simetría</div>
                        <div className="text-[11px] text-neutral-400">Fija el eje en su coordenada actual y evita arrastres accidentales.</div>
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
                    <h3 className="font-semibold text-white text-xs uppercase tracking-wider">Historial de Operaciones (Ctrl + Z)</h3>
                  </div>
                  <span
                    className="font-mono text-xs px-2.5 py-0.5 rounded-md bg-neutral-800 border border-neutral-700 font-bold"
                    style={{ color: localTheme.accentColor }}
                  >
                    {localHistorySteps} pasos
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
                      unit=" pasos"
                      accentColor={localTheme.accentColor}
                      size="sm"
                      aria-label="Límite de pasos del historial"
                    />
                  </div>
                  <NumberStepper
                    size="sm"
                    min={10}
                    max={300}
                    value={localHistorySteps}
                    unit="pasos"
                    ariaLabel="Límite de pasos del historial"
                    onValueChange={v => setLocalHistorySteps(Math.max(10, Math.min(300, Math.round(v) || 10)))}
                    className="w-[128px] shrink-0"
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] text-neutral-500">
                  <span>Mínimo: 10</span>
                  <span style={{ color: localTheme.accentColor }}>Recomendado: 40 - 60</span>
                  <span>Máximo: 200</span>
                </div>

                {localHistorySteps > 100 && (
                  <div className="p-3 bg-amber-950/50 border border-amber-500/80 rounded-lg flex items-start gap-2.5 text-amber-300 text-xs mt-2 animate-in fade-in duration-150">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <span className="font-bold text-amber-200 block text-xs">Advertencia de consumo de memoria</span>
                      <p className="text-[11px] text-amber-300/90 leading-relaxed">
                        Configurado en <strong className="text-amber-100">{localHistorySteps} pasos</strong>. Más de 100 estados con capas en alta definición puede consumir memoria del navegador.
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
                        Modelos de IA Local (ONNX / WebGPU)
                      </h3>
                      <p className="text-[11px] text-neutral-500">Descarga y guarda los modelos en caché para usarlos sin esperas.</p>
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
                    <span>Limpiar caché IA</span>
                  </button>
                </div>

                <div className="space-y-2 text-xs">
                  {(Object.keys(AI_MODEL_REGISTRY) as AIModelId[]).map(mid => {
                    const meta = AI_MODEL_REGISTRY[mid];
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
                            <div className="font-medium text-neutral-200 truncate">{meta.title}</div>
                            <div className="text-[11px] text-neutral-500 font-mono">
                              {meta.featureLabel} · ~{meta.estimatedMB.toFixed(1)} MB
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
                              {ready ? 'En caché' : 'Sin descargar'}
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
                                    <span>Descargando...</span>
                                  </>
                                ) : (
                                  <>
                                    <Download className="w-3 h-3" />
                                    <span>Descargar</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </div>

                        {isDownloading && (
                          <div data-testid={`ai-model-progress-${mid}`} className="space-y-1 pt-0.5">
                            <div className="flex items-center justify-between text-[11px] text-neutral-400">
                              <span className="truncate pr-2">{modelDownloadProgress?.statusText || 'Descargando modelo...'}</span>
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
                  <h3 className="font-semibold text-white text-xs uppercase tracking-wider">Fuentes Tipográficas</h3>
                  <p className="text-neutral-400 text-xs mt-0.5">Instala archivos .ttf, .otf, .woff para textos vectoriales.</p>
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
                    <span>Gestor de Fuentes</span>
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
                        Rendimiento, OPFS y GPU
                      </h3>
                      <p className="text-[11px] text-neutral-500">
                        Descarga de tiles fríos a disco del navegador, backend gráfico y precisión lineal.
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
                    {opfsAvailable ? 'OPFS listo' : 'Fallback RAM'}
                  </span>
                </div>

                <div className="space-y-2.5 text-xs">
                  <label className="flex items-center justify-between p-2 rounded-lg hover:bg-neutral-800/40 cursor-pointer transition">
                    <div>
                      <div className="font-medium text-white">Swap de tiles fríos en OPFS</div>
                      <div className="text-[11px] text-neutral-400">
                        Mueve capas ocultas o antiguas fuera de la RAM para editar lienzos 8K con fluidez.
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
                      <div className="font-medium text-white">Enviar historial profundo a OPFS</div>
                      <div className="text-[11px] text-neutral-400">
                        Descarga snapshots antiguos de Deshacer/Rehacer al almacenamiento privado del navegador.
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
                      <div className="font-medium text-white">Precisión lineal GPU (RGBA16F)</div>
                      <div className="text-[11px] text-neutral-400">
                        Usa búferes de 16 bits por canal cuando la GPU lo soporta para reducir banding en degradados.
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
                        <span className="text-neutral-300">Presupuesto RAM de tiles</span>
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
                        aria-label="Presupuesto RAM de tiles"
                      />
                    </div>

                    <div className="p-2.5 rounded-lg bg-neutral-900/70 border border-neutral-800/80 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-neutral-300">Límite swap en OPFS</span>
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
                        aria-label="Límite swap en OPFS"
                      />
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-neutral-400">
                    <span className="font-mono">
                      RAM caliente: {swapStats.hotTileCount} ({(swapStats.hotBytes / (1024 * 1024)).toFixed(1)} MB) · Swap: {swapStats.swappedCount} ({(swapStats.swappedBytes / (1024 * 1024)).toFixed(1)} MB)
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
                      {clearingOpfsSwap ? 'Vaciando...' : 'Vaciar swap OPFS'}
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
                        Almacenamiento y Caché del Estudio
                      </h3>
                      <p className="text-[11px] text-neutral-500">
                        Libera espacio borrando proyectos recientes, borradores, fuentes instaladas o presets.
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
                      <span>Limpiar todo el caché</span>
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
                        {clearingCacheTarget === 'all' ? 'Limpiando...' : 'Confirmar limpieza'}
                      </button>
                      <button
                        type="button"
                        data-testid="cancel-clear-all-studio-cache-btn"
                        disabled={Boolean(clearingCacheTarget)}
                        onClick={() => setConfirmClearAllCache(false)}
                        className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded-lg text-[11px] transition cursor-pointer"
                      >
                        Cancelar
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
                        label: 'Proyectos recientes',
                        description: 'Historial y miniaturas de la lista de archivos recientes',
                        count: cacheInventory.recentProjectsCount,
                        unitSingular: 'proyecto',
                        unitPlural: 'proyectos',
                        icon: FolderOpen,
                      },
                      {
                        category: 'recovery-drafts' as StudioCacheCategory,
                        label: 'Borradores y recuperación',
                        description: 'Copias de autoguardado y snapshots de recuperación local',
                        count: cacheInventory.recoveryDraftsCount,
                        unitSingular: 'borrador',
                        unitPlural: 'borradores',
                        icon: Archive,
                      },
                      {
                        category: 'fonts' as StudioCacheCategory,
                        label: 'Fuentes tipográficas instaladas',
                        description: 'Archivos .ttf, .otf y .woff guardados en el navegador',
                        count: cacheInventory.customFontsCount,
                        unitSingular: 'fuente',
                        unitPlural: 'fuentes',
                        icon: Type,
                      },
                      {
                        category: 'presets' as StudioCacheCategory,
                        label: 'Pinceles, paletas y presets',
                        description: 'Pinceles personalizados, degradados, filtros y colores recientes',
                        count: cacheInventory.presetsItemCount,
                        unitSingular: 'elemento',
                        unitPlural: 'elementos',
                        icon: Brush,
                      },
                      {
                        category: 'plugins' as StudioCacheCategory,
                        label: 'Plugins instalados',
                        description: 'Extensiones locales registradas en el estudio',
                        count: cacheInventory.pluginsCount,
                        unitSingular: 'plugin',
                        unitPlural: 'plugins',
                        icon: Puzzle,
                      },
                      {
                        category: 'pwa-assets' as StudioCacheCategory,
                        label: 'Caché offline y recursos PWA',
                        description: 'Recursos estáticos en caché (conserva modelos de IA)',
                        count: cacheInventory.pwaCacheBucketsCount,
                        unitSingular: 'caché',
                        unitPlural: 'cachés',
                        icon: WifiOff,
                      },
                    ] as const
                  ).map(item => {
                    const Icon = item.icon;
                    const isClearing = clearingCacheTarget === item.category || clearingCacheTarget === 'all';
                    const countLabel =
                      item.count === 0
                        ? 'Vacío'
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
                            {isClearing ? 'Borrando...' : 'Borrar'}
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
                  Vista previa en vivo activada · Personaliza cada capa visual del estudio
                </span>
                <button
                  type="button"
                  onClick={handleResetTheme}
                  className="flex items-center gap-1.5 px-2.5 py-1 text-xs text-neutral-400 hover:text-white bg-neutral-800 hover:bg-neutral-700 rounded transition cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restablecer</span>
                </button>
              </div>

              {/* 1. Temas Preestablecidos (Presets) */}
              <div className="p-4 bg-neutral-950/60 rounded-xl border border-neutral-800 space-y-3">
                <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-neutral-400" />
                    <h3 className="font-semibold text-white text-xs uppercase tracking-wider">Temas Preestablecidos</h3>
                  </div>
                  <span className="text-[11px] text-neutral-400 font-mono">8 estilos oscuros y claros</span>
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
                            {preset.category}
                          </span>
                        </div>

                        {/* Visual Palette Preview Bar */}
                        <div className="w-full h-4 rounded-md overflow-hidden flex border border-neutral-700/60 shadow-inner">
                          <div className="w-1/4 h-full" style={{ backgroundColor: preset.preview.surface }} title="Superficie" />
                          <div className="w-1/4 h-full" style={{ backgroundColor: preset.preview.panel }} title="Paneles" />
                          <div className="w-1/4 h-full" style={{ backgroundColor: preset.preview.workspace }} title="Lienzo" />
                          <div className="w-1/4 h-full" style={{ backgroundColor: preset.preview.accent }} title="Acento" />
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
                    <h3 className="font-semibold text-white text-xs uppercase tracking-wider">Acento de Marca y Selección</h3>
                    <p className="text-[11px] text-neutral-400 mt-0.5">Define botones activos, sliders, reglas, cajas de transformación y guías de selección.</p>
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
                        <span className="text-[11px]">{swatch.name}</span>
                      </button>
                    );
                  })}

                  {/* Custom accent picker */}
                  <div className="flex items-center gap-1.5 ml-auto bg-neutral-950/50 px-2 py-1 rounded-lg border border-neutral-800">
                    <span className="text-[11px] text-neutral-400">Acento:</span>
                    <input
                      type="color"
                      aria-label="Color de acento personalizado"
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
                      aria-label="Hexadecimal de color de acento"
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
                    <div className="font-medium text-white">Color de Selección y Transformación</div>
                    <div className="text-[11px] text-neutral-400">Marcos delimitadores, nodos vectoriales y contornos activos sobre el lienzo.</div>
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
                      Igual al acento
                    </button>
                    <input
                      type="color"
                      aria-label="Color de selección y transformación"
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
                      aria-label="Hexadecimal de color de selección"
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
                    <h3 className="font-semibold text-white text-xs uppercase tracking-wider">Estructura de Interfaz</h3>
                    <p className="text-[11px] text-neutral-400 mt-0.5">Personaliza el fondo de barras, paneles, tarjetas, bordes, textos y rieles de sliders.</p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {(
                    [
                      { key: 'surfaceColor', label: 'Barras y Cabecera', desc: 'Navbar, toolbar, pestañas y pie' },
                      { key: 'panelColor', label: 'Paneles y Ventanas', desc: 'Capas, propiedades y modales' },
                      { key: 'cardColor', label: 'Tarjetas e Inputs', desc: 'Campos, listas y botones sec.' },
                      { key: 'borderColor', label: 'Bordes y Divisores', desc: 'Líneas separadoras de 1px' },
                      { key: 'textPrimaryColor', label: 'Texto Principal', desc: 'Títulos y etiquetas activas' },
                      { key: 'textMutedColor', label: 'Texto Secundario', desc: 'Subtítulos y atajos' },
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
                    <div className="font-medium text-white">Riel de Controles Deslizantes (Sliders)</div>
                    <div className="text-[11px] text-neutral-400">Color de fondo de la barra inactiva de todos los sliders.</div>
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
                      {localTheme.sliderTrackColor === 'auto' ? 'Automático' : 'Personalizado'}
                    </button>
                    {localTheme.sliderTrackColor !== 'auto' && (
                      <>
                        <input
                          type="color"
                          aria-label="Color del riel de sliders"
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
                          aria-label="Hexadecimal del riel de sliders"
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
                      <div className="font-medium text-white">Escala de Interfaz y Legibilidad</div>
                      <div className="text-[11px] text-neutral-400">
                        Amplía o reduce el tamaño de textos y controles del estudio sin alterar la escala del lienzo.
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
                      { value: 0.95, label: '95% Compacto' },
                      { value: 1, label: '100% Estándar' },
                      { value: 1.1, label: '110% Cómodo' },
                      { value: 1.2, label: '120% Grande' },
                      { value: 1.3, label: '130% Accesible' },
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
                        aria-label="Escala de interfaz"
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
                    <h3 className="font-semibold text-white text-xs uppercase tracking-wider">Color de la Simetría (Modo Espejo)</h3>
                    <p className="text-[11px] text-neutral-400 mt-0.5">Color del eje guía de simetría y del tirador de desplazamiento en el lienzo.</p>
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
                        <span className="text-[11px]">{swatch.name}</span>
                      </button>
                    );
                  })}

                  <div className="flex items-center gap-1.5 ml-auto bg-neutral-950/50 px-2 py-1 rounded-lg border border-neutral-800">
                    <span className="text-[11px] text-neutral-400">Personalizado:</span>
                    <input
                      type="color"
                      aria-label="Color de simetría"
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
                      aria-label="Hexadecimal de simetría"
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
                  <span className="text-neutral-300 font-medium">Estilo visual del eje de simetría:</span>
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
                      Línea Sólida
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
                      Línea Discontinua
                    </button>
                  </div>
                </div>
              </div>

              {/* 5. Espacio de Trabajo y Lienzo */}
              <div className="p-4 bg-neutral-950/60 rounded-xl border border-neutral-800 space-y-3">
                <div className="flex items-center justify-between border-b border-neutral-800 pb-2">
                  <div>
                    <h3 className="font-semibold text-white text-xs uppercase tracking-wider">Espacio de Trabajo y Lienzo</h3>
                    <p className="text-[11px] text-neutral-400 mt-0.5">Fondo alrededor del documento, cuadrícula de puntos y borde del marco del lienzo.</p>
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
                        <span className="text-[11px]">{swatch.name}</span>
                      </button>
                    );
                  })}

                  <div className="flex items-center gap-1.5 ml-auto bg-neutral-950/50 px-2 py-1 rounded-lg border border-neutral-800">
                    <span className="text-[11px] text-neutral-400">Fondo:</span>
                    <input
                      type="color"
                      aria-label="Color del fondo del espacio de trabajo"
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
                      aria-label="Hexadecimal del fondo del espacio de trabajo"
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
                      <span className="text-neutral-200 font-medium">Puntos de fondo</span>
                    </label>
                    {localTheme.workspaceGrid && (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="color"
                          aria-label="Color de puntos del espacio de trabajo"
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
                    <span className="text-neutral-200 font-medium">Marco del lienzo</span>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="color"
                        aria-label="Color del marco del lienzo"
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
                        aria-label="Hexadecimal del marco del lienzo"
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
                    <span>Hay teclas en conflicto. Asigna una tecla diferente antes de guardar.</span>
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between bg-neutral-950/50 px-3 py-2 rounded-lg border border-neutral-800 text-xs">
                <span className="text-neutral-400 font-medium">Asignación de atajos de teclado rápidos</span>
                <button
                  type="button"
                  onClick={handleResetShortcuts}
                  className="flex items-center gap-1 px-2.5 py-1 text-xs text-neutral-400 hover:text-white bg-neutral-800 hover:bg-neutral-700 rounded transition shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restablecer</span>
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
                          {category.id}
                        </h4>
                        {category.hint && (
                          <span className="text-[11px] text-neutral-500">{category.hint}</span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {categoryKeys.map(key => {
                          const info = shortcutLabels[key];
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
                                    {info.name}
                                  </div>
                                  <div className="text-[11px] text-neutral-400 truncate">{info.description}</div>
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
                                    aria-label={`Atajo para ${info.name}`}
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
                                  <span className="font-semibold">⚠️ En conflicto con:</span>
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
                <span>⚠️</span> Hay conflictos de teclado pendientes por resolver.
              </span>
            ) : (
              <span>Configuración lista para guardar y aplicar</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCancelAndClose}
              className="px-4 py-2 text-xs font-medium text-neutral-400 hover:text-white rounded-lg transition cursor-pointer"
            >
              Cancelar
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
              <span>{savedSuccess ? '¡Guardado!' : 'Guardar Cambios'}</span>
            </button>
          </div>
        </div>
    </DraggableFloatingWindow>
  );
};
