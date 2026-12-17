import React, { useRef, useState, useEffect } from 'react';
import { DEFAULT_KEYBOARD_SHORTCUTS } from '../constants/shortcuts';
import {
  Download,
  Undo2,
  Redo2,
  Maximize2,
  Sparkles,
  Settings,
  Split,
  Layers,
  Sliders,
  ChevronDown,
  ChevronRight,
  FlipHorizontal,
  FlipVertical,
  Trash2,
  Copy,
  SlidersHorizontal,
  Type,
  Magnet,
  Grid,
  Check,
  FilePlus,
  FolderPlus,
  Paintbrush,
  Scissors,
  ClipboardPaste,
  BoxSelect,
  BookmarkPlus,
  FolderInput,
  Expand,
  Shrink,
  Contrast,
  RotateCcw,
  RotateCw,
  ScanSearch,
  Image as ImageIcon,
  Crop,
  Palette,
  Eye,
  Tag,
  ArrowRightLeft,
  AlertTriangle,
  CornerDownRight,
  Puzzle,
  LayoutPanelLeft,
} from 'lucide-react';
import { PIXEL_ADJUSTMENT_TYPES, getAdjustmentTypeName } from '../types/adjustments';
import { COMPOSITION_GUIDE_OPTIONS } from '../utils/compositionGuides';
import { AdjustmentIcon } from './RightPanel/AdjustmentIcon';
import { FILTER_MENU_CATEGORIES, getFilterDescriptor } from '../filters/registry';
import { getProfileShortLabel } from '../utils/colorManagement/iccProfiles';
import { getRendererCapabilities } from '../engine/rendererCapabilities';
import { requestExternalZoom } from '../state/editorUiStore';
import { PWAInstallButton } from './PWAStatusControls';
import { Submenu } from './navbar/Submenu';
import { FileMenu } from './navbar/FileMenu';
import type { NavbarProps } from './navbar/types';

export const Navbar: React.FC<NavbarProps> = React.memo(({
  document,
  onUpdateDocumentName,
  hasUnsavedChanges,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onFitToScreen,
  onHome,
  onNewDocument,
  onOpenProjectFile,
  onOpenProjectPicker,
  linkedFileName,
  onSaveProject,
  onSaveProjectAs,
  onSaveProjectCopy,
  onImportImage,
  onImportFiles,
  onImportSvg,
  onOpenExportModal,
  onOpenPbrBatchExport,
  onOpenResearchModal: _onOpenResearchModal,
  onOpenSettingsModal,
  onOpenFontsModal,
  snapConfig,
  onUpdateSnapConfig,
  onOpenSnapSettings,
  onClearActiveGuides,
  guides = [],
  onAddGuide,
  onClearGuides,
  mirror,
  onToggleMirror,
  onDuplicateActiveLayer,
  onDeleteActiveLayer,
  onFlipHorizontal,
  onFlipVertical,
  onOpenCurvesModal,
  onApplyFastFilter,
  onOpenProfessionalFilter,
  onFreeTransform,
  accentColor = 'var(--camaleon-accent)',
  surfaceColor,
  onAddAdjustmentLayer,
  onAddGradientLayer,
  onAddEmptyLayer,
  onAddFolder,
  onOpenBrushesPanel,
  shortcuts: customShortcuts,
  hasSelection = false,
  canPaste = false,
  savedSelectionsCount = 0,
  onSelectAll,
  onDeselect,
  onInvertSelection,
  onOpenModifySelection,
  onSelectFromTransparency,
  onOpenSaveSelection,
  onOpenLoadSelection,
  onCopySelection,
  onCutSelection,
  onPasteSelection,
  onPasteFromClipboardOrSelection,
  canCopySelection,
  canCutSelection,
  viewFlipH = false,
  viewFlipV = false,
  viewRotation = 0,
  onToggleFlipView,
  onToggleFlipViewVertical,
  onResetViewTransform,
  onActivateAiSelect,
  onAiDetectObjects,
  onAiInpaintSelection,
  rendererCapabilities,
  onApplyImageAdjustment,
  onOpenImageSize,
  onOpenCanvasSize,
  onRotateDocument,
  onChangeDocumentColorSpace,
  colorSettings,
  onOpenColorSettings,
  onOpenAssignProfile,
  onOpenConvertProfile,
  onToggleSoftProof,
  onOpenSoftProofSetup,
  onToggleGamutWarning,
  onToggleCompareOriginal,
  onToggleRawUnmanaged,
  onToggleClippingMask,
  clippingMenuState,
  onReleaseClippingGroup,
  onMergeClippingGroup,
  onOpenLayerStyles,
  recentProjects = [],
  recoveryDrafts = [],
  onOpenRecoveryDraft,
  onDiscardDraft,
  onClearRecentProjects,
  pluginFilters = [],
  pluginCommands = [],
  pluginPanels = [],
  onOpenPluginsManager,
  onRunPluginFilter,
  onRunPluginCommand,
  onOpenPluginPanel,
}) => {
  const capabilities = rendererCapabilities ?? getRendererCapabilities('webgl2');
  const sc = customShortcuts ?? DEFAULT_KEYBOARD_SHORTCUTS;
  const formatCtrl = (k: string) => `Ctrl+${k.toUpperCase()}`;
  const formatShift = (k: string) => `Shift+${k.toUpperCase()}`;
  const formatCtrlShift = (k: string) => `Ctrl+Shift+${k.toUpperCase()}`;
  const [activeMenu, setActiveMenu] = useState<string | null>(null);
  const [isGridSubmenuOpen, setIsGridSubmenuOpen] = useState(false);
  const [imageSubmenu, setImageSubmenu] = useState<string | null>(null);
  const [hoveredFilterCategory, setHoveredFilterCategory] = useState<string | null>(null);

  useEffect(() => {
    if (activeMenu !== 'vista') {
      setIsGridSubmenuOpen(false);
    }
    if (activeMenu !== 'imagen') {
      setImageSubmenu(null);
    }
    if (activeMenu !== 'filtro') {
      setHoveredFilterCategory(null);
    }
  }, [activeMenu]);

  const navRef = useRef<HTMLElement>(null);

  const fileMenuRef = useRef<HTMLDivElement>(null);

  // Close dropdown on click outside or Escape key
  useEffect(() => {
    if (!activeMenu) return;
    const handleClickOutside = (e: PointerEvent) => {
      const menu = activeMenu === 'archivo' ? fileMenuRef.current : navRef.current;
      if (menu && e.target instanceof Node && !menu.contains(e.target)) {
        setActiveMenu(null);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveMenu(null);
      }
    };
    window.addEventListener('pointerdown', handleClickOutside, true);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('pointerdown', handleClickOutside, true);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [activeMenu]);

  const toggleMenu = (name: string) => {
    setActiveMenu(prev => (prev === name ? null : name));
  };

  const closeMenu = () => setActiveMenu(null);

  return (
    <header
      ref={navRef}
      data-active-menu={activeMenu || 'none'}
      style={{ backgroundColor: surfaceColor || 'var(--camaleon-surface)' }}
      className="h-12 border-b border-neutral-800 bg-neutral-950 text-neutral-200 px-3 flex items-center justify-between select-none z-[100] shrink-0 relative transition-colors duration-200"
    >
      {/* Left: Branding & App Menus */}
      <div className="flex items-center gap-3">
        <div className="flex items-center pr-1">
          <button type="button" onClick={onHome} aria-label="Inicio" title="Inicio"
            className="rounded cursor-pointer hover:opacity-80 focus-visible:outline-2">
            <span aria-hidden="true" className="block w-[52px] h-10 shrink-0 transition-colors"
            style={{
              backgroundColor: accentColor,
              WebkitMaskImage: 'url(/assets/aistudio/CAMALEON_LOGO_4f905c44.svg)',
              maskImage: 'url(/assets/aistudio/CAMALEON_LOGO_4f905c44.svg)',
              WebkitMaskRepeat: 'no-repeat',
              maskRepeat: 'no-repeat',
              WebkitMaskSize: '66px 66px',
              maskSize: '66px 66px',
              WebkitMaskPosition: '-5.8px -16.7px',
              maskPosition: '-5.8px -16.7px',
            }}
            />
          </button>
        </div>

        <div className="h-4 w-px bg-neutral-800" />

        {/* Menu Tabs: Archivo, Edición, Filtros, Ventana, Configuración */}
        <nav className="flex items-center gap-0.5 text-xs">
          <FileMenu
            activeMenu={activeMenu}
            fileMenuRef={fileMenuRef}
            toggleMenu={toggleMenu}
            closeMenu={closeMenu}
            saveShortcut={formatCtrl(sc.save)}
            onNewDocument={onNewDocument}
            onOpenProjectFile={onOpenProjectFile}
            onOpenProjectPicker={onOpenProjectPicker}
            linkedFileName={linkedFileName}
            onSaveProject={onSaveProject}
            onSaveProjectAs={onSaveProjectAs}
            onSaveProjectCopy={onSaveProjectCopy}
            onImportImage={onImportImage}
            onImportFiles={onImportFiles}
            onImportSvg={onImportSvg}
            onOpenExportModal={onOpenExportModal}
            onOpenPbrBatchExport={onOpenPbrBatchExport}
            onOpenFontsModal={onOpenFontsModal}
            recentProjects={recentProjects}
            recoveryDrafts={recoveryDrafts}
            onOpenRecoveryDraft={onOpenRecoveryDraft}
            onDiscardDraft={onDiscardDraft}
            onClearRecentProjects={onClearRecentProjects}
          />
          {/* 2. Edición */}
          <div className="relative">
            <button
              onClick={() => toggleMenu('edicion')}
              aria-expanded={activeMenu === 'edicion'}
              aria-haspopup="menu"
              className={`px-2.5 py-1 rounded hover:bg-neutral-800 transition flex items-center gap-1 ${
                activeMenu === 'edicion' ? 'bg-neutral-800 text-white font-medium' : 'text-neutral-300'
              }`}
            >
              <span>Edición</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>

            {activeMenu === 'edicion' && (
              <div className="absolute left-0 top-full mt-1 w-52 bg-neutral-900 border border-neutral-700/80 rounded-lg shadow-2xl py-1 z-[110] text-neutral-200">
                <button
                  disabled={!canUndo}
                  onClick={() => {
                    closeMenu();
                    onUndo();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Undo2 className="w-3.5 h-3.5" />
                    <span>Deshacer</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">{formatCtrl(sc.undo)}</span>
                </button>

                <button
                  disabled={!canRedo}
                  onClick={() => {
                    closeMenu();
                    onRedo();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Redo2 className="w-3.5 h-3.5" />
                    <span>Rehacer</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">{formatCtrl(sc.redo)}</span>
                </button>

                <div className="my-1 border-t border-neutral-800" />

                <button
                  onClick={() => {
                    closeMenu();
                    onFreeTransform?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left text-[var(--camaleon-accent)] hover:brightness-110 font-medium"
                >
                  <span className="flex items-center gap-2">
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>Transformación Libre</span>
                  </span>
                  <span className="text-[11px] text-[var(--camaleon-accent)] font-mono">
                    {formatCtrl(sc.transform)} / Alt+{sc.transform.toUpperCase()}
                  </span>
                </button>

                <button
                  onClick={() => {
                    closeMenu();
                    onDuplicateActiveLayer();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Copy className="w-3.5 h-3.5 text-blue-400" />
                    <span>Duplicar capa</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">{formatCtrl(sc.duplicate)}</span>
                </button>

                <button
                  onClick={() => {
                    closeMenu();
                    onFlipHorizontal();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <FlipHorizontal className="w-3.5 h-3.5 text-neutral-400" />
                  <span>Voltear Horizontal</span>
                </button>

                <button
                  onClick={() => {
                    closeMenu();
                    onFlipVertical();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <FlipVertical className="w-3.5 h-3.5 text-neutral-400" />
                  <span>Voltear Vertical</span>
                </button>

                <div className="my-1 border-t border-neutral-800" />

                <button
                  disabled={!canCopySelection}
                  onClick={() => {
                    closeMenu();
                    onCopySelection?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Copy className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Copiar selección</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">Ctrl+C</span>
                </button>

                <button
                  disabled={!canCutSelection}
                  onClick={() => {
                    closeMenu();
                    onCutSelection?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Scissors className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Cortar selección</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">Ctrl+X</span>
                </button>

                <button
                  disabled={!canPaste && !onPasteFromClipboardOrSelection}
                  onClick={() => {
                    closeMenu();
                    if (onPasteFromClipboardOrSelection) {
                      onPasteFromClipboardOrSelection();
                    } else {
                      onPasteSelection?.();
                    }
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 text-left"
                >
                  <span className="flex items-center gap-2">
                    <ClipboardPaste className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>Pegar como capa</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">Ctrl+V</span>
                </button>

                <div className="my-1 border-t border-neutral-800" />

                <button
                  type="button"
                  data-testid="menu-edicion-color-settings"
                  onClick={() => {
                    closeMenu();
                    onOpenColorSettings?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Palette className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>Ajustes de color...</span>
                  </span>
                </button>

                <button
                  onClick={() => {
                    closeMenu();
                    onDeleteActiveLayer();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-950/40 text-red-400 text-left"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Eliminar capa activa</span>
                </button>
              </div>
            )}
          </div>

          {/* 2.5. Imagen (exactamente entre Edición y Capa) */}
          <div className="relative">
            <button
              data-testid="menu-imagen-btn"
              onClick={() => toggleMenu('imagen')}
              aria-expanded={activeMenu === 'imagen'}
              aria-haspopup="menu"
              className={`px-2.5 py-1 rounded hover:bg-neutral-800 transition flex items-center gap-1 ${
                activeMenu === 'imagen' ? 'bg-neutral-800 text-white font-medium' : 'text-neutral-300'
              }`}
            >
              <span>Imagen</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>

            {activeMenu === 'imagen' && (
              <div className="absolute left-0 top-full mt-1 w-60 bg-neutral-900 border border-neutral-700/80 rounded-lg shadow-2xl py-1 z-[110] text-neutral-200 text-xs">
                <Submenu
                  id="imagen-ajustes"
                  panelId="menu-imagen-ajustes-submenu"
                  panelSize="w-60"
                  active={imageSubmenu}
                  setActive={setImageSubmenu}
                  label="Ajustes"
                  icon={<Sliders className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                >
                  {PIXEL_ADJUSTMENT_TYPES.map((adjType, idx) => (
                    <React.Fragment key={adjType}>
                      {(idx === 3 || idx === 7) && (
                        <div className="my-1 border-t border-neutral-800" />
                      )}
                      <button
                        type="button"
                        data-testid={`menu-imagen-adj-${adjType}`}
                        onClick={() => {
                          closeMenu();
                          onApplyImageAdjustment?.(adjType);
                        }}
                        className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-[var(--camaleon-accent)]/15 hover:text-white text-left transition"
                      >
                        <AdjustmentIcon type={adjType} className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {adjType === 'invert'
                            ? getAdjustmentTypeName(adjType)
                            : `${getAdjustmentTypeName(adjType)}...`}
                        </span>
                      </button>
                    </React.Fragment>
                  ))}
                </Submenu>

                <div className="my-1 border-t border-neutral-800" />

                <button
                  type="button"
                  data-testid="menu-imagen-size-btn"
                  onClick={() => {
                    closeMenu();
                    onOpenImageSize?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <ImageIcon className="w-3.5 h-3.5 text-blue-400" />
                    <span>Tamaño de imagen...</span>
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="menu-imagen-canvas-size-btn"
                  onClick={() => {
                    closeMenu();
                    onOpenCanvasSize?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Crop className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Tamaño de lienzo...</span>
                  </span>
                </button>

                <div className="my-1 border-t border-neutral-800" />

                <Submenu
                  id="imagen-colorspace"
                  panelId="menu-imagen-colorspace-submenu"
                  panelSize="w-64"
                  active={imageSubmenu}
                  setActive={setImageSubmenu}
                  label="Perfil de color"
                  icon={<Palette className="w-3.5 h-3.5 text-pink-400" />}
                  detail={
                      <span className="font-mono">
                        {getProfileShortLabel(
                          document.workingProfile || document.colorSpace,
                          document.workingProfileName
                        )}
                      </span>
                  }
                >
                  <button
                    type="button"
                    data-testid="menu-imagen-colorspace-srgb"
                    onClick={() => {
                      closeMenu();
                      onChangeDocumentColorSpace?.('srgb');
                    }}
                    className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                  >
                    <div>
                      <div className="font-medium">sRGB IEC61966-2.1</div>
                      <div className="text-[11px] text-neutral-400">
                        Estándar web y dispositivos comunes
                      </div>
                    </div>
                    {(document.workingProfile || document.colorSpace) === 'srgb' && (
                      <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)] shrink-0" />
                    )}
                  </button>

                  <button
                    type="button"
                    data-testid="menu-imagen-colorspace-p3"
                    onClick={() => {
                      closeMenu();
                      onChangeDocumentColorSpace?.('display-p3');
                    }}
                    className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                  >
                    <div>
                      <div className="font-medium">Display P3</div>
                      <div className="text-[11px] text-neutral-400">
                        Amplia gama cromática (Apple / HDR)
                      </div>
                    </div>
                    {(document.workingProfile || document.colorSpace) === 'display-p3' && (
                      <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)] shrink-0" />
                    )}
                  </button>

                  <div className="my-1 border-t border-neutral-800" />

                  <button
                    type="button"
                    data-testid="menu-imagen-assign-profile"
                    onClick={() => {
                      closeMenu();
                      onOpenAssignProfile?.();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                  >
                    <Tag className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Asignar perfil...</span>
                  </button>

                  <button
                    type="button"
                    data-testid="menu-imagen-convert-profile"
                    onClick={() => {
                      closeMenu();
                      onOpenConvertProfile?.();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                  >
                    <ArrowRightLeft className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>Convertir a perfil...</span>
                  </button>
                </Submenu>

                <Submenu
                  id="imagen-rotacion"
                  panelId="menu-imagen-rotacion-submenu"
                  panelSize="w-60"
                  active={imageSubmenu}
                  setActive={setImageSubmenu}
                  label="Rotación de imagen"
                  icon={<RotateCw className="w-3.5 h-3.5 text-amber-400" />}
                >
                  <button
                    type="button"
                    data-testid="menu-imagen-rot-cw90"
                    onClick={() => {
                      closeMenu();
                      void onRotateDocument?.('cw90');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                  >
                    <RotateCw className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>90° horario</span>
                  </button>

                  <button
                    type="button"
                    data-testid="menu-imagen-rot-ccw90"
                    onClick={() => {
                      closeMenu();
                      void onRotateDocument?.('ccw90');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                  >
                    <RotateCcw className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>90° antihorario</span>
                  </button>

                  <button
                    type="button"
                    data-testid="menu-imagen-rot-180"
                    onClick={() => {
                      closeMenu();
                      void onRotateDocument?.('180');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                  >
                    <RotateCw className="w-3.5 h-3.5 text-neutral-400" />
                    <span>180°</span>
                  </button>

                  <div className="my-1 border-t border-neutral-800" />

                  <button
                    type="button"
                    data-testid="menu-imagen-rot-fliph"
                    onClick={() => {
                      closeMenu();
                      void onRotateDocument?.('flip-h');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                  >
                    <FlipHorizontal className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Voltear lienzo horizontalmente</span>
                  </button>

                  <button
                    type="button"
                    data-testid="menu-imagen-rot-flipv"
                    onClick={() => {
                      closeMenu();
                      void onRotateDocument?.('flip-v');
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                  >
                    <FlipVertical className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Voltear lienzo verticalmente</span>
                  </button>
                </Submenu>
              </div>
            )}
          </div>

          {/* 3. Capa */}
          <div className="relative">
            <button
              onClick={() => toggleMenu('capa')}
              aria-expanded={activeMenu === 'capa'}
              aria-haspopup="menu"
              className={`px-2.5 py-1 rounded hover:bg-neutral-800 transition flex items-center gap-1 ${
                activeMenu === 'capa' ? 'bg-neutral-800 text-white font-medium' : 'text-neutral-300'
              }`}
            >
              <span>Capa</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>

            {activeMenu === 'capa' && (
              <div className="absolute left-0 top-full mt-1 w-60 bg-neutral-900 border border-neutral-700/80 rounded-lg shadow-2xl py-1 z-[110] text-neutral-200 text-xs">
                <button
                  onClick={() => {
                    closeMenu();
                    onAddEmptyLayer?.();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <FilePlus className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                  <span>Nueva capa</span>
                </button>

                <button
                  onClick={() => {
                    closeMenu();
                    onAddFolder?.();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-amber-400" />
                  <span>Nueva carpeta</span>
                </button>

                <button
                  onClick={() => {
                    closeMenu();
                    onDuplicateActiveLayer();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Copy className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Duplicar capa</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">{formatCtrl(sc.duplicate)}</span>
                </button>

                <button
                  type="button"
                  data-testid="menu-capa-clipping-mask"
                  disabled={clippingMenuState ? !clippingMenuState.canToggle : false}
                  onClick={() => {
                    closeMenu();
                    onToggleClippingMask?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 disabled:hover:bg-transparent text-left"
                >
                  <span className="flex items-center gap-2">
                    <CornerDownRight className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>
                      {clippingMenuState?.toggleLabel || 'Crear / Soltar máscara de recorte'}
                    </span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">Ctrl+Alt+G</span>
                </button>

                {clippingMenuState?.canReleaseGroup && (
                  <button
                    type="button"
                    data-testid="menu-capa-release-clipping-group"
                    onClick={() => {
                      closeMenu();
                      onReleaseClippingGroup?.();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                  >
                    <CornerDownRight className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Soltar todas las máscaras de recorte</span>
                  </button>
                )}

                {clippingMenuState?.canMergeClippingGroup && (
                  <button
                    type="button"
                    data-testid="menu-capa-merge-clipping-group"
                    onClick={() => {
                      closeMenu();
                      onMergeClippingGroup?.();
                    }}
                    className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                  >
                    <Layers className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>Fusionar capas recortadas</span>
                  </button>
                )}

                <button
                  type="button"
                  data-testid="menu-capa-layer-styles"
                  onClick={() => {
                    closeMenu();
                    onOpenLayerStyles?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <span className="w-3.5 text-center font-bold italic text-[var(--camaleon-accent)] text-[11px]">
                      fx
                    </span>
                    <span>Estilos de capa (fx)...</span>
                  </span>
                </button>

                <div className="my-1 border-t border-neutral-800" />

                <div className="px-3 py-1 flex items-center justify-between text-[11px] text-neutral-400 font-semibold uppercase tracking-wider">
                  <span>Nueva capa de ajuste</span>
                  {!capabilities.supportsAdjustmentLayers && (
                    <span className="text-[11px] text-amber-400 normal-case font-normal">Requiere WebGL 2</span>
                  )}
                </div>

                {(
                  [
                    { id: 'brightness-contrast', label: 'Brillo / Contraste...' },
                    { id: 'levels', label: 'Niveles...' },
                    { id: 'curves', label: 'Curvas...' },
                    { id: 'hue-saturation', label: 'Tono / Saturación...' },
                    { id: 'color-balance', label: 'Equilibrio de color...' },
                    { id: 'black-white', label: 'Blanco y negro...' },
                    { id: 'photo-filter', label: 'Filtro de fotografía...' },
                    { id: 'invert', label: 'Invertir' },
                    { id: 'posterize', label: 'Posterizar...' },
                    { id: 'threshold', label: 'Umbral...' },
                  ] as const
                ).map(adj => (
                  <button
                    key={adj.id}
                    disabled={!capabilities.supportsAdjustmentLayers}
                    title={
                      capabilities.supportsAdjustmentLayers
                        ? undefined
                        : 'Requiere WebGL 2 para previsualización en vivo'
                    }
                    onClick={() => {
                      closeMenu();
                      onAddAdjustmentLayer?.(adj.id);
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 disabled:hover:bg-transparent text-left text-neutral-300 hover:text-white"
                  >
                    <AdjustmentIcon type={adj.id} className="w-3.5 h-3.5 shrink-0" />
                    <span>{adj.label}</span>
                  </button>
                ))}

                <div className="my-1 border-t border-neutral-800" />

                <div className="px-3 py-1 text-[11px] text-neutral-400 font-semibold uppercase tracking-wider">
                  Nueva capa de relleno
                </div>

                <button
                  disabled={!capabilities.supportsAdjustmentLayers}
                  title={
                    capabilities.supportsAdjustmentLayers
                      ? undefined
                      : 'Requiere WebGL 2 para previsualización en vivo'
                  }
                  onClick={() => {
                    closeMenu();
                    onAddAdjustmentLayer?.('color-fill');
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 disabled:hover:bg-transparent text-left text-neutral-300 hover:text-white"
                >
                  <AdjustmentIcon type="color-fill" className="w-3.5 h-3.5 shrink-0" />
                  <span>Color uniforme...</span>
                </button>

                {onAddGradientLayer && (
                  <button
                    type="button"
                    onClick={() => {
                      closeMenu();
                      onAddGradientLayer();
                    }}
                    className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-neutral-800 text-left text-neutral-300 hover:text-white"
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-sm border border-neutral-600 shrink-0"
                      style={{ background: 'linear-gradient(135deg, var(--camaleon-accent) 0%, #0f172a 100%)' }}
                    />
                    <span>Capa de degradado...</span>
                  </button>
                )}

                <button
                  disabled={!capabilities.supportsAdjustmentLayers}
                  title={
                    capabilities.supportsAdjustmentLayers
                      ? undefined
                      : 'Requiere WebGL 2 para previsualización en vivo'
                  }
                  onClick={() => {
                    closeMenu();
                    onAddAdjustmentLayer?.('gradient-fill');
                  }}
                  className="w-full flex items-center gap-2.5 px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 disabled:hover:bg-transparent text-left text-neutral-300 hover:text-white"
                >
                  <AdjustmentIcon type="gradient-fill" className="w-3.5 h-3.5 shrink-0" />
                  <span>Degradado (Ajuste)...</span>
                </button>

                <div className="my-1 border-t border-neutral-800" />

                <button
                  onClick={() => {
                    closeMenu();
                    onDeleteActiveLayer();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-red-950/40 text-red-400 text-left"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Eliminar capa</span>
                </button>
              </div>
            )}
          </div>

          {/* 3.5. Seleccionar */}
          <div className="relative">
            <button
              data-testid="menu-seleccionar-btn"
              onClick={() => toggleMenu('seleccionar')}
              aria-expanded={activeMenu === 'seleccionar'}
              aria-haspopup="menu"
              className={`px-2.5 py-1 rounded hover:bg-neutral-800 transition flex items-center gap-1 ${
                activeMenu === 'seleccionar' ? 'bg-neutral-800 text-white font-medium' : 'text-neutral-300'
              }`}
            >
              <span>Seleccionar</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>

            {activeMenu === 'seleccionar' && (
              <div
                data-testid="menu-seleccionar-dropdown"
                className="absolute left-0 top-full mt-1 w-64 bg-neutral-900 border border-neutral-700/80 rounded-lg shadow-2xl py-1 z-[110] text-neutral-200 text-xs"
              >
                <button
                  onClick={() => {
                    closeMenu();
                    onSelectAll?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <BoxSelect className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>Todo</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">{formatCtrl(sc.selectAll)}</span>
                </button>

                <button
                  disabled={!hasSelection}
                  onClick={() => {
                    closeMenu();
                    onDeselect?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 text-left"
                >
                  <span className="flex items-center gap-2 pl-5">
                    <span>Deseleccionar</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">{formatCtrl(sc.deselect)}</span>
                </button>

                <button
                  disabled={!hasSelection}
                  onClick={() => {
                    closeMenu();
                    onInvertSelection?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Contrast className="w-3.5 h-3.5 text-blue-400" />
                    <span>Invertir selección</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">{formatCtrlShift(sc.invertSelection)}</span>
                </button>

                <div className="my-1 border-t border-neutral-800" />

                <div className="px-3 py-1 text-[11px] uppercase font-semibold text-neutral-500">
                  Modificar contorno
                </div>

                <button
                  disabled={!hasSelection}
                  onClick={() => {
                    closeMenu();
                    onOpenModifySelection?.('expand');
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 text-left"
                >
                  <Expand className="w-3.5 h-3.5 text-neutral-400" />
                  <span>Expandir...</span>
                </button>

                <button
                  disabled={!hasSelection}
                  onClick={() => {
                    closeMenu();
                    onOpenModifySelection?.('contract');
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 text-left"
                >
                  <Shrink className="w-3.5 h-3.5 text-neutral-400" />
                  <span>Contraer...</span>
                </button>

                <button
                  disabled={!hasSelection}
                  onClick={() => {
                    closeMenu();
                    onOpenModifySelection?.('smooth');
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 text-left"
                >
                  <Sparkles className="w-3.5 h-3.5 text-neutral-400" />
                  <span>Suavizar / Redondear...</span>
                </button>

                <button
                  disabled={!hasSelection}
                  onClick={() => {
                    closeMenu();
                    onOpenModifySelection?.('feather');
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 text-left"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                  <span>Desvanecer (Feather)...</span>
                </button>

                <div className="my-1 border-t border-neutral-800" />

                <button
                  onClick={() => {
                    closeMenu();
                    onSelectFromTransparency?.();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <Layers className="w-3.5 h-3.5 text-amber-400" />
                  <span>Desde transparencia de capa</span>
                </button>

                <div className="my-1 border-t border-neutral-800" />
                <div className="px-3 py-1 text-[11px] uppercase font-semibold text-neutral-500">
                  Inteligencia Artificial Local
                </div>

                <button
                  data-testid="menu-ai-select-btn"
                  onClick={() => {
                    closeMenu();
                    onActivateAiSelect?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>Selección Inteligente (IA)</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">{sc.aiSelect.toUpperCase()}</span>
                </button>

                <button
                  data-testid="menu-ai-detect-btn"
                  onClick={() => {
                    closeMenu();
                    onAiDetectObjects?.();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <ScanSearch className="w-3.5 h-3.5 text-sky-400" />
                  <span>Detectar Objetos en Lienzo (IA)</span>
                </button>

                <button
                  data-testid="menu-ai-inpaint-btn"
                  disabled={!hasSelection}
                  onClick={() => {
                    closeMenu();
                    onAiInpaintSelection?.();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 text-left"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                  <span>Eliminar Objeto / Relleno IA (LaMa)</span>
                </button>

                <div className="my-1 border-t border-neutral-800" />

                <button
                  disabled={!hasSelection}
                  onClick={() => {
                    closeMenu();
                    onOpenSaveSelection?.();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-1.5 hover:bg-neutral-800 disabled:opacity-40 text-left"
                >
                  <BookmarkPlus className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                  <span>Guardar selección...</span>
                </button>

                <button
                  onClick={() => {
                    closeMenu();
                    onOpenLoadSelection?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <FolderInput className="w-3.5 h-3.5 text-blue-400" />
                    <span>Cargar selección...</span>
                  </span>
                  {savedSelectionsCount > 0 && (
                    <span className="text-[11px] px-1.5 py-0.2 bg-neutral-800 text-[var(--camaleon-accent)] rounded font-mono">
                      {savedSelectionsCount}
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>

          {/* 4. Filtro */}
          <div className="relative">
            <button
              type="button"
              data-testid="menu-filtro"
              onClick={() => toggleMenu('filtro')}
              aria-expanded={activeMenu === 'filtro'}
              aria-haspopup="menu"
              className={`px-2.5 py-1 rounded hover:bg-neutral-800 transition flex items-center gap-1 ${
                activeMenu === 'filtro' ? 'bg-neutral-800 text-white font-medium' : 'text-neutral-300'
              }`}
            >
              <span>Filtro</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>

            {activeMenu === 'filtro' && (
              <div
                data-testid="menu-filtro-dropdown"
                className="absolute left-0 top-full mt-1 w-64 bg-neutral-900 border border-neutral-700/80 rounded-lg shadow-2xl py-1 z-[110] text-neutral-200"
              >
                {FILTER_MENU_CATEGORIES.map(cat => {
                  const isCatOpen = hoveredFilterCategory === cat.category;
                  return (
                    <div
                      key={cat.category}
                      className="relative"
                      onMouseEnter={() => setHoveredFilterCategory(cat.category)}
                      onMouseLeave={() =>
                        setHoveredFilterCategory(prev => (prev === cat.category ? null : prev))
                      }
                    >
                      <button
                        type="button"
                        data-testid={`menu-filtro-cat-${cat.category}`}
                        onClick={() =>
                          setHoveredFilterCategory(prev =>
                            prev === cat.category ? null : cat.category
                          )
                        }
                        className={`w-full flex items-center justify-between px-3 py-1.5 text-left transition ${
                          isCatOpen ? 'bg-neutral-800 text-white' : 'hover:bg-neutral-800'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                          <span>{cat.label}</span>
                        </span>
                        <ChevronRight className="w-3.5 h-3.5 text-neutral-400" />
                      </button>

                      {isCatOpen && (
                        <div
                          data-testid={`menu-filtro-submenu-${cat.category}`}
                          className="absolute left-full top-0 ml-0.5 w-64 max-h-[75vh] overflow-y-auto bg-neutral-900 border border-neutral-700/90 rounded-lg shadow-2xl py-1 z-[120] text-neutral-200"
                        >
                          {cat.items.map(fType => {
                            const desc = getFilterDescriptor(fType);
                            return (
                              <button
                                key={fType}
                                type="button"
                                data-testid={`menu-filtro-item-${fType}`}
                                onClick={() => {
                                  closeMenu();
                                  onOpenProfessionalFilter?.(fType);
                                }}
                                className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left transition"
                              >
                                <span className="flex items-center gap-2">
                                  <AdjustmentIcon type={fType} className="w-3.5 h-3.5 shrink-0" />
                                  <span>{desc.name}</span>
                                </span>
                                {desc.isInteractiveWorkspace && (
                                  <span className="text-[11px] text-purple-300 font-mono">
                                    Malla
                                  </span>
                                )}
                              </button>
                            );
                          })}
                          {cat.category === 'technical-pbr' && onOpenPbrBatchExport && (
                            <>
                              <div className="my-1 border-t border-neutral-800" />
                              <button
                                type="button"
                                data-testid="menu-filtro-pbr-pack"
                                onClick={() => {
                                  closeMenu();
                                  onOpenPbrBatchExport();
                                }}
                                className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-sky-300 text-left transition"
                              >
                                <span className="flex items-center gap-2">
                                  <Eye className="w-3.5 h-3.5 shrink-0" />
                                  <span>Vista 3D PBR y Pack .zip...</span>
                                </span>
                                <span className="text-[11px] font-mono text-sky-400">3D</span>
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                {onOpenPluginsManager && (
                  <div
                    className="relative"
                    onMouseEnter={() => setHoveredFilterCategory('__plugins__')}
                    onMouseLeave={() =>
                      setHoveredFilterCategory(prev => (prev === '__plugins__' ? null : prev))
                    }
                  >
                    <button
                      type="button"
                      data-testid="menu-filtro-plugins"
                      onClick={() => setHoveredFilterCategory('__plugins__')}
                      className={`w-full flex items-center justify-between px-3 py-1.5 text-left transition ${
                        hoveredFilterCategory === '__plugins__'
                          ? 'bg-neutral-800 text-white'
                          : 'hover:bg-neutral-800'
                      }`}
                    >
                      <span className="flex items-center gap-2">
                        <Puzzle className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                        <span>Plugins</span>
                      </span>
                      <span className="flex items-center gap-1.5">
                        {(pluginFilters.length > 0 || pluginCommands.length > 0 || pluginPanels.length > 0) && (
                          <span className="text-[11px] font-mono tabular-nums text-neutral-400">
                            {pluginFilters.length + pluginCommands.length + pluginPanels.length}
                          </span>
                        )}
                        <ChevronRight className="w-3.5 h-3.5 text-neutral-400" />
                      </span>
                    </button>

                    {hoveredFilterCategory === '__plugins__' && (
                      <div
                        data-testid="menu-filtro-submenu-plugins"
                        className="absolute left-full top-0 ml-0.5 w-72 max-h-[75vh] overflow-y-auto bg-neutral-900 border border-neutral-700/90 rounded-lg shadow-2xl py-1 z-[120] text-neutral-200"
                      >
                        {pluginFilters.length === 0 && pluginCommands.length === 0 && pluginPanels.length === 0 ? (
                          <div className="px-3 py-2 text-[11px] text-neutral-400">
                            No hay plugins activos todavía.
                          </div>
                        ) : (
                          <>
                            {pluginFilters.length > 0 && (
                              <>
                                <div className="px-3 py-1 text-[11px] uppercase font-semibold text-neutral-500">
                                  Filtros de Plugins
                                </div>
                                {pluginFilters.map(item => (
                                  <button
                                    key={`${item.pluginId}:${item.filter.id}`}
                                    type="button"
                                    data-testid={`menu-plugin-filter-${item.pluginId}-${item.filter.id}`}
                                    onClick={() => {
                                      closeMenu();
                                      onRunPluginFilter?.(item.pluginId, item.filter.id);
                                    }}
                                    className="w-full flex items-center justify-between gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left transition"
                                  >
                                    <span className="truncate">{item.filter.name}</span>
                                    <span className="text-[11px] text-neutral-500 truncate max-w-[96px]">
                                      {item.pluginName}
                                    </span>
                                  </button>
                                ))}
                              </>
                            )}

                            {pluginCommands.length > 0 && (
                              <>
                                {pluginFilters.length > 0 && (
                                  <div className="my-1 border-t border-neutral-800" />
                                )}
                                <div className="px-3 py-1 text-[11px] uppercase font-semibold text-neutral-500">
                                  Comandos de Plugins
                                </div>
                                {pluginCommands.map(item => (
                                  <button
                                    key={`${item.pluginId}:${item.command.id}`}
                                    type="button"
                                    data-testid={`menu-plugin-cmd-${item.pluginId}-${item.command.id}`}
                                    onClick={() => {
                                      closeMenu();
                                      onRunPluginCommand?.(item.pluginId, item.command.id);
                                    }}
                                    className="w-full flex items-center justify-between gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left transition"
                                  >
                                    <span className="truncate">{item.command.name}</span>
                                    <span className="text-[11px] text-sky-400/90 font-mono">
                                      Cmd
                                    </span>
                                  </button>
                                ))}
                              </>
                            )}

                            {pluginPanels.length > 0 && (
                              <>
                                {(pluginFilters.length > 0 || pluginCommands.length > 0) && (
                                  <div className="my-1 border-t border-neutral-800" />
                                )}
                                <div className="px-3 py-1 text-[11px] uppercase font-semibold text-neutral-500">
                                  Paneles de Plugins
                                </div>
                                {pluginPanels.map(item => (
                                  <button
                                    key={`${item.pluginId}:${item.panel.id}`}
                                    type="button"
                                    data-testid={`menu-plugin-panel-${item.pluginId}-${item.panel.id}`}
                                    onClick={() => {
                                      closeMenu();
                                      onOpenPluginPanel?.(item.pluginId, item.panel.id);
                                    }}
                                    className="w-full flex items-center justify-between gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left transition"
                                  >
                                    <span className="truncate">{item.panel.name}</span>
                                    <span className="text-[11px] text-[var(--camaleon-accent)] font-mono">
                                      Panel
                                    </span>
                                  </button>
                                ))}
                              </>
                            )}
                          </>
                        )}

                        <div className="my-1 border-t border-neutral-800" />
                        <button
                          type="button"
                          data-testid="menu-filtro-manage-plugins-btn"
                          onClick={() => {
                            closeMenu();
                            onOpenPluginsManager();
                          }}
                          className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-[var(--camaleon-accent)] font-medium text-left transition"
                        >
                          <span className="flex items-center gap-2">
                            <Puzzle className="w-3.5 h-3.5" />
                            <span>Gestionar Plugins...</span>
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <div className="my-1 border-t border-neutral-800" />

                <button
                  type="button"
                  onClick={() => {
                    closeMenu();
                    onOpenCurvesModal();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-[var(--camaleon-accent)] font-medium text-left"
                >
                  <span className="flex items-center gap-2">
                    <Sliders className="w-3.5 h-3.5" />
                    <span>Curvas de Tono Bézier...</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">{formatCtrl(sc.curves)}</span>
                </button>

                <div className="my-1 border-t border-neutral-800" />

                <button
                  type="button"
                  onClick={() => {
                    closeMenu();
                    onApplyFastFilter('invert');
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span>Invertir Colores</span>
                  <span className="text-[11px] text-neutral-500 font-mono">{formatCtrl(sc.invert)}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    closeMenu();
                    onApplyFastFilter('grayscale');
                  }}
                  className="w-full flex items-center px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span>Blanco y Negro</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    closeMenu();
                    onApplyFastFilter('sepia');
                  }}
                  className="w-full flex items-center px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span>Tono Sepia Cálido</span>
                </button>

                <div className="my-1 border-t border-neutral-800" />

                <button
                  type="button"
                  onClick={() => {
                    closeMenu();
                    onApplyFastFilter('blur');
                  }}
                  className="w-full flex items-center px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span>Desenfoque Gaussiano Rápido</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    closeMenu();
                    onApplyFastFilter('sharpen');
                  }}
                  className="w-full flex items-center px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span>Enfoque (Sharpen)</span>
                </button>
              </div>
            )}
          </div>

          {/* 4. Vista */}
          <div className="relative">
            <button
              onClick={() => toggleMenu('vista')}
              aria-expanded={activeMenu === 'vista'}
              aria-haspopup="menu"
              className={`px-2.5 py-1 rounded hover:bg-neutral-800 transition flex items-center gap-1 ${
                activeMenu === 'vista' ? 'bg-neutral-800 text-white font-medium' : 'text-neutral-300'
              }`}
            >
              <span>Vista</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>

            {activeMenu === 'vista' && (
              <div className="absolute left-0 top-full mt-1 w-64 bg-neutral-900 border border-neutral-700/80 rounded-lg shadow-2xl py-1 z-[110] text-neutral-200">
                <div className="px-3 py-1 text-[11px] uppercase font-semibold text-neutral-500">
                  Ajuste Inteligente (Snap)
                </div>
                <button
                  onClick={() => {
                    onUpdateSnapConfig?.({ enabled: !snapConfig?.enabled });
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Magnet className={`w-3.5 h-3.5 ${snapConfig?.enabled ? 'text-[var(--camaleon-accent)]' : 'text-neutral-500'}`} />
                    <span>Ajustar (Snap)</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {snapConfig?.enabled && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                    <span className="text-[11px] text-neutral-500 font-mono">{formatCtrl(sc.snapToggle)}</span>
                  </span>
                </button>

                <div className="my-1 border-t border-neutral-800" />
                <div className="px-3 py-1 text-[11px] uppercase font-semibold text-neutral-500">
                  Ajustar a (Referencias)
                </div>

                <button
                  onClick={() => {
                    onUpdateSnapConfig?.({ snapToCanvas: !snapConfig?.snapToCanvas });
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Maximize2 className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Lienzo</span>
                  </span>
                  {snapConfig?.snapToCanvas && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                </button>

                <button
                  onClick={() => {
                    onUpdateSnapConfig?.({ snapToObjects: !snapConfig?.snapToObjects });
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Layers className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Objetos y Capas</span>
                  </span>
                  {snapConfig?.snapToObjects && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                </button>

                <button
                  onClick={() => {
                    onUpdateSnapConfig?.({ equalSpacing: !snapConfig?.equalSpacing });
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Distribución (Espaciado)</span>
                  </span>
                  {snapConfig?.equalSpacing && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                </button>

                <button
                  onClick={() => {
                    onUpdateSnapConfig?.({ snapToGrid: !snapConfig?.snapToGrid });
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Grid className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Cuadrícula</span>
                  </span>
                  {snapConfig?.snapToGrid && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                </button>

                <div className="my-1 border-t border-neutral-800" />
                <div className="px-3 py-1 text-[11px] uppercase font-semibold text-neutral-500">
                  Guías y Visualización
                </div>

                <button
                  onClick={() => {
                    onUpdateSnapConfig?.({ smartGuides: !snapConfig?.smartGuides });
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>Guías inteligentes</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {snapConfig?.smartGuides && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                    <span className="text-[11px] text-neutral-500 font-mono">{formatCtrl(sc.smartGuides)}</span>
                  </span>
                </button>

                <div
                  className="relative"
                  onMouseEnter={() => setIsGridSubmenuOpen(true)}
                  onMouseLeave={() => setIsGridSubmenuOpen(false)}
                >
                  <div className="flex items-center hover:bg-neutral-800">
                    <button
                      type="button"
                      data-testid="menu-show-grid-btn"
                      onClick={() => {
                        onUpdateSnapConfig?.({ showGrid: !snapConfig?.showGrid });
                      }}
                      className="flex-1 flex items-center justify-between pl-3 pr-1.5 py-1.5 text-left cursor-pointer"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Grid
                          className={`w-3.5 h-3.5 shrink-0 ${
                            snapConfig?.showGrid || (snapConfig?.compositionGuide && snapConfig.compositionGuide !== 'none')
                              ? 'text-[var(--camaleon-accent)]'
                              : 'text-neutral-400'
                          }`}
                        />
                        <span className="truncate">Mostrar Cuadrícula</span>
                      </span>
                      <span className="flex items-center gap-1.5 shrink-0">
                        {snapConfig?.showGrid && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                        <span className="text-[11px] text-neutral-500 font-mono">{formatCtrl(sc.gridToggle)}</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid="menu-grid-guides-dropdown-btn"
                      aria-expanded={isGridSubmenuOpen}
                      aria-label="Seleccionar guía de composición"
                      onClick={e => {
                        e.stopPropagation();
                        setIsGridSubmenuOpen(true);
                      }}
                      className="px-2 py-1.5 text-neutral-400 hover:text-white border-l border-neutral-800/80 cursor-pointer"
                      title="Guías de composición"
                    >
                      <ChevronRight className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {isGridSubmenuOpen && (
                    <div className="absolute left-full top-0 pl-1 z-[120]">
                      <div
                        data-testid="composition-guides-submenu"
                        className="w-72 bg-neutral-900 border border-neutral-700/80 rounded-lg shadow-2xl py-1.5 text-neutral-200"
                      >
                      <button
                        type="button"
                        data-testid="guide-opt-standard-grid"
                        onClick={() => {
                          onUpdateSnapConfig?.({ showGrid: !snapConfig?.showGrid });
                        }}
                        className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left cursor-pointer"
                      >
                        <span className="flex items-center gap-2">
                          <Grid className={`w-3.5 h-3.5 ${snapConfig?.showGrid ? 'text-[var(--camaleon-accent)]' : 'text-neutral-400'}`} />
                          <span>Cuadrícula estándar ({snapConfig?.gridSize || 32}px)</span>
                        </span>
                        {snapConfig?.showGrid && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                      </button>

                      <div className="my-1 border-t border-neutral-800" />

                      <div className="px-3 py-1 flex items-center justify-between text-[11px] uppercase font-semibold text-neutral-500">
                        <span>Guías de Composición</span>
                        <span className="font-mono text-neutral-500 normal-case">
                          {formatCtrlShift(sc.compositionGuideCycle)}
                        </span>
                      </div>

                      {COMPOSITION_GUIDE_OPTIONS.map(opt => {
                        const activeGuide = snapConfig?.compositionGuide || 'none';
                        const isSelected = activeGuide === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            data-testid={`guide-opt-${opt.id}`}
                            onClick={() => {
                              onUpdateSnapConfig?.({ compositionGuide: opt.id });
                            }}
                            className={`w-full flex items-center justify-between px-3 py-1.5 text-left transition cursor-pointer ${
                              isSelected ? 'bg-neutral-800/90 text-white' : 'hover:bg-neutral-800 text-neutral-300'
                            }`}
                          >
                            <div className="min-w-0 pr-2">
                              <div className={`text-xs ${isSelected ? 'font-semibold text-[var(--camaleon-accent)]' : 'font-medium'}`}>
                                {opt.label}
                              </div>
                              <div className="text-[11px] text-neutral-500 truncate">{opt.description}</div>
                            </div>
                            {isSelected && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)] shrink-0" />}
                          </button>
                        );
                      })}
                      </div>
                    </div>
                  )}
                </div>

                <div className="my-1 border-t border-neutral-800" />
                <div className="px-3 py-1 text-[11px] uppercase font-semibold text-neutral-500">
                  Perspectiva Temporal
                </div>

                <button
                  type="button"
                  data-testid="menu-flip-view-btn"
                  onClick={() => {
                    onToggleFlipView?.();
                    closeMenu();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <FlipHorizontal className={`w-3.5 h-3.5 ${viewFlipH ? 'text-[var(--camaleon-accent)]' : 'text-neutral-400'}`} />
                    <span>Flipear vista (Voltear H)</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {viewFlipH && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                    <span className="text-[11px] text-neutral-500 font-mono">{sc.flipViewHorizontal.toUpperCase()}</span>
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="menu-flip-view-v-btn"
                  onClick={() => {
                    onToggleFlipViewVertical?.();
                    closeMenu();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <FlipVertical className={`w-3.5 h-3.5 ${viewFlipV ? 'text-[var(--camaleon-accent)]' : 'text-neutral-400'}`} />
                    <span>Flipear vista (Voltear V)</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {viewFlipV && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                    <span className="text-[11px] text-neutral-500 font-mono">{formatShift(sc.flipViewVertical)}</span>
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="menu-reset-view-btn"
                  onClick={() => {
                    onResetViewTransform?.();
                    closeMenu();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <RotateCcw className="w-3.5 h-3.5 text-neutral-400" />
                    <span>
                      Restaurar vista
                      {Math.abs(viewRotation) >= 0.5 ? ` (${Math.round(viewRotation)}°)` : ''}
                    </span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">{sc.resetView.toUpperCase()}</span>
                </button>

                <div className="my-1 border-t border-neutral-800" />
                <div className="px-3 py-1 text-[11px] uppercase font-semibold text-neutral-500">
                  Gestión de Color
                </div>

                <button
                  type="button"
                  data-testid="menu-vista-soft-proof-toggle"
                  onClick={() => {
                    onToggleSoftProof?.();
                    closeMenu();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Eye
                      className={`w-3.5 h-3.5 ${
                        colorSettings?.viewColorMode === 'soft-proof'
                          ? 'text-[var(--camaleon-accent)]'
                          : 'text-neutral-400'
                      }`}
                    />
                    <span>Colores de prueba (Soft Proof)</span>
                  </span>
                  {colorSettings?.viewColorMode === 'soft-proof' && (
                    <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                  )}
                </button>

                <button
                  type="button"
                  data-testid="menu-vista-soft-proof-setup"
                  onClick={() => {
                    onOpenSoftProofSetup?.();
                    closeMenu();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Palette className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Configurar prueba de color...</span>
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="menu-vista-gamut-warning"
                  onClick={() => {
                    onToggleGamutWarning?.();
                    closeMenu();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <AlertTriangle
                      className={`w-3.5 h-3.5 ${
                        colorSettings?.viewColorMode === 'gamut-warning'
                          ? 'text-amber-400'
                          : 'text-neutral-400'
                      }`}
                    />
                    <span>Advertencia de gama</span>
                  </span>
                  {colorSettings?.viewColorMode === 'gamut-warning' && (
                    <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                  )}
                </button>

                <button
                  type="button"
                  data-testid="menu-vista-compare-original"
                  onClick={() => {
                    onToggleCompareOriginal?.();
                    closeMenu();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Split
                      className={`w-3.5 h-3.5 ${
                        colorSettings?.compareOriginal ? 'text-[var(--camaleon-accent)]' : 'text-neutral-400'
                      }`}
                    />
                    <span>Comparar original (sin ajustes)</span>
                  </span>
                  {colorSettings?.compareOriginal && (
                    <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                  )}
                </button>

                <button
                  type="button"
                  data-testid="menu-vista-raw-unmanaged"
                  onClick={() => {
                    onToggleRawUnmanaged?.();
                    closeMenu();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Sliders
                      className={`w-3.5 h-3.5 ${
                        colorSettings?.viewColorMode === 'unmanaged-raw'
                          ? 'text-amber-400'
                          : 'text-neutral-400'
                      }`}
                    />
                    <span>RGB sin gestión (diagnóstico)</span>
                  </span>
                  {colorSettings?.viewColorMode === 'unmanaged-raw' && (
                    <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                  )}
                </button>

                <div className="my-1 border-t border-neutral-800" />
                <div className="px-3 py-1 text-[11px] uppercase font-semibold text-neutral-500">
                  Guías de Regla ({guides.length})
                </div>

                <button
                  type="button"
                  data-testid="menu-show-guides-btn"
                  onClick={() => {
                    onUpdateSnapConfig?.({ showGuides: !(snapConfig?.showGuides ?? true) });
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Eye className="w-3.5 h-3.5 text-cyan-400" />
                    <span>Mostrar guías</span>
                  </span>
                  {(snapConfig?.showGuides ?? true) && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                </button>

                <button
                  type="button"
                  data-testid="menu-lock-guides-btn"
                  onClick={() => {
                    onUpdateSnapConfig?.({ lockGuides: !(snapConfig?.lockGuides ?? false) });
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Sliders className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Bloquear guías</span>
                  </span>
                  {snapConfig?.lockGuides && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                </button>

                <button
                  type="button"
                  data-testid="menu-snap-to-guides-btn"
                  onClick={() => {
                    onUpdateSnapConfig?.({ snapToGuides: !(snapConfig?.snapToGuides ?? true) });
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <Magnet className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Ajustar a guías</span>
                  </span>
                  {(snapConfig?.snapToGuides ?? true) && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                </button>

                {onAddGuide && (
                  <>
                    <button
                      type="button"
                      data-testid="menu-add-h-guide-btn"
                      onClick={() => {
                        onAddGuide('horizontal', Math.round(document.height / 2));
                        closeMenu();
                      }}
                      className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <FilePlus className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Nueva guía horizontal (centro)</span>
                      </span>
                    </button>
                    <button
                      type="button"
                      data-testid="menu-add-v-guide-btn"
                      onClick={() => {
                        onAddGuide('vertical', Math.round(document.width / 2));
                        closeMenu();
                      }}
                      className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left cursor-pointer"
                    >
                      <span className="flex items-center gap-2">
                        <FilePlus className="w-3.5 h-3.5 text-cyan-400" />
                        <span>Nueva guía vertical (centro)</span>
                      </span>
                    </button>
                  </>
                )}

                {onClearGuides && (
                  <button
                    type="button"
                    data-testid="menu-clear-ruler-guides-btn"
                    disabled={guides.length === 0}
                    onClick={() => {
                      closeMenu();
                      onClearGuides();
                    }}
                    className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left text-neutral-300 hover:text-white disabled:opacity-40 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Borrar guías ({guides.length})</span>
                    </span>
                  </button>
                )}

                {onClearActiveGuides && (
                  <button
                    onClick={() => {
                      closeMenu();
                      onClearActiveGuides();
                    }}
                    className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left text-neutral-400 hover:text-white"
                  >
                    <span className="flex items-center gap-2">
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Limpiar guías temporales</span>
                    </span>
                  </button>
                )}

                <button
                  onClick={() => {
                    closeMenu();
                    onOpenSnapSettings?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left text-white font-medium"
                >
                  <span className="flex items-center gap-2">
                    <Sliders className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>Configuración de Snap y Guías...</span>
                  </span>
                </button>
              </div>
            )}
          </div>

          {/* 5. Ventana */}
          <div className="relative">
            <button
              onClick={() => toggleMenu('ventana')}
              aria-expanded={activeMenu === 'ventana'}
              aria-haspopup="menu"
              className={`px-2.5 py-1 rounded hover:bg-neutral-800 transition flex items-center gap-1 ${
                activeMenu === 'ventana' ? 'bg-neutral-800 text-white font-medium' : 'text-neutral-300'
              }`}
            >
              <span>Ventana</span>
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>

            {activeMenu === 'ventana' && (
              <div className="absolute left-0 top-full mt-1 w-64 bg-neutral-900 border border-neutral-700/80 rounded-lg shadow-2xl py-1 z-[110] text-neutral-200">
                <div className="px-3 py-1 text-[11px] uppercase font-semibold text-neutral-500">
                  Vistas y Escala
                </div>
                <button
                  onClick={() => {
                    closeMenu();
                    onFitToScreen();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Maximize2 className="w-3.5 h-3.5 text-neutral-400" />
                    <span>Ajustar a pantalla</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">100% Fit</span>
                </button>
                <button
                  onClick={() => {
                    closeMenu();
                    requestExternalZoom(1);
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span>Tamaño real (100%)</span>
                  <span className="text-[11px] text-neutral-500 font-mono">1:1</span>
                </button>
                <button
                  onClick={() => {
                    closeMenu();
                    requestExternalZoom(2);
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span>Zoom 200%</span>
                  <span className="text-[11px] text-neutral-500 font-mono">2×</span>
                </button>

                <div className="my-1 border-t border-neutral-800" />
                <div className="px-3 py-1 text-[11px] uppercase font-semibold text-neutral-500">
                  Snap y Guías Inteligentes
                </div>
                <button
                  onClick={() => {
                    onUpdateSnapConfig?.({ enabled: !snapConfig?.enabled });
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Magnet className={`w-3.5 h-3.5 ${snapConfig?.enabled ? 'text-[var(--camaleon-accent)]' : 'text-neutral-500'}`} />
                    <span>Ajuste Inteligente (Snap)</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {snapConfig?.enabled && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                    <span className="text-[11px] text-neutral-500 font-mono">{formatCtrl(sc.snapToggle)}</span>
                  </span>
                </button>
                <button
                  onClick={() => {
                    onUpdateSnapConfig?.({ smartGuides: !snapConfig?.smartGuides });
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Sparkles className={`w-3.5 h-3.5 ${snapConfig?.smartGuides ? 'text-[var(--camaleon-accent)]' : 'text-neutral-500'}`} />
                    <span>Guías Inteligentes</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {snapConfig?.smartGuides && <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />}
                    <span className="text-[11px] text-neutral-500 font-mono">{formatCtrl(sc.smartGuides)}</span>
                  </span>
                </button>
                <button
                  onClick={() => {
                    closeMenu();
                    onOpenSnapSettings?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left font-medium text-[var(--camaleon-accent)]"
                >
                  <span className="flex items-center gap-2">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>Panel de Snap y Guías...</span>
                  </span>
                  <span className="text-[11px] text-neutral-400 font-mono">Configurar</span>
                </button>

                <div className="my-1 border-t border-neutral-800" />
                <div className="px-3 py-1 text-[11px] uppercase font-semibold text-neutral-500">
                  Paneles y Recursos
                </div>
                <button
                  onClick={() => {
                    closeMenu();
                    onOpenBrushesPanel?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Paintbrush className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>Pinceles Personalizados</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">ABR/PNG</span>
                </button>
                <button
                  onClick={() => {
                    closeMenu();
                    onOpenFontsModal?.();
                  }}
                  className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                >
                  <span className="flex items-center gap-2">
                    <Type className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                    <span>Gestor de Fuentes...</span>
                  </span>
                  <span className="text-[11px] text-neutral-500 font-mono">TTF/OTF</span>
                </button>
                {pluginPanels.length > 0 && (
                  <>
                    <div className="my-1 border-t border-neutral-800" />
                    <div className="px-3 py-1 text-[11px] uppercase font-semibold text-neutral-500">
                      Paneles de Plugins
                    </div>
                    {pluginPanels.map(item => (
                      <button
                        key={`win-${item.pluginId}:${item.panel.id}`}
                        type="button"
                        data-testid={`menu-ventana-panel-${item.pluginId}-${item.panel.id}`}
                        onClick={() => {
                          closeMenu();
                          onOpenPluginPanel?.(item.pluginId, item.panel.id);
                        }}
                        className="w-full flex items-center justify-between gap-2 px-3 py-1.5 hover:bg-neutral-800 text-left"
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <LayoutPanelLeft className="w-3.5 h-3.5 text-[var(--camaleon-accent)] shrink-0" />
                          <span className="truncate">{item.panel.name}</span>
                        </span>
                        <span className="text-[11px] text-neutral-500 font-mono shrink-0">Panel</span>
                      </button>
                    ))}
                  </>
                )}
                {onOpenPluginsManager && (
                  <button
                    type="button"
                    data-testid="menu-ventana-plugins-btn"
                    onClick={() => {
                      closeMenu();
                      onOpenPluginsManager();
                    }}
                    className="w-full flex items-center justify-between px-3 py-1.5 hover:bg-neutral-800 text-left"
                  >
                    <span className="flex items-center gap-2">
                      <Puzzle className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                      <span>Gestor de Plugins...</span>
                    </span>
                    <span className="text-[11px] text-neutral-500 font-mono">SDK v2</span>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 5. Configuración */}
          <button
            onClick={onOpenSettingsModal}
            className="px-2.5 py-1 rounded hover:bg-neutral-800 text-neutral-300 hover:text-white transition flex items-center gap-1.5"
            title="Configuración de atajos y preferencias"
          >
            <Settings className="w-3.5 h-3.5 text-neutral-400" />
            <span>Configuración</span>
          </button>
        </nav>
      </div>

      {/* Center: Document Name + Disk Link + Unsaved Marker */}
      <div className="hidden md:flex items-center gap-1.5 min-w-0">
        <input
          type="text"
          data-testid="header-document-name"
          aria-label="Nombre del proyecto"
          value={document.name}
          onChange={e => onUpdateDocumentName(e.target.value)}
          className="text-xs font-medium text-neutral-200 bg-transparent hover:bg-neutral-900 focus:bg-neutral-900 border border-transparent focus:border-neutral-700 rounded px-2 py-0.5 focus:outline-none transition min-w-[90px] max-w-[240px] truncate"
          title={
            linkedFileName
              ? `Archivo local vinculado: ${linkedFileName}`
              : document.name || 'Haz clic para renombrar el proyecto'
          }
        />
        {linkedFileName && (
          <span
            data-testid="linked-file-indicator"
            title={`Guardado directo en disco: ${linkedFileName}`}
            className="text-[11px] font-mono text-teal-400/90 bg-teal-950/50 border border-teal-800/60 px-1.5 py-0.5 rounded truncate max-w-[140px]"
          >
            {linkedFileName}
          </span>
        )}
        {hasUnsavedChanges && (
          <span
            data-testid="unsaved-indicator"
            title="Cambios sin guardar"
            className="w-2 h-2 rounded-full bg-amber-400 shrink-0"
          />
        )}
      </div>

      {/* Right: Mirror Toggle, Research & Export */}
      <div className="flex items-center gap-2">
        {/* Mirror Mode Toggle */}
        <button
          onClick={onToggleMirror}
          style={
            mirror.enabled
              ? {
                  backgroundColor: `color-mix(in srgb, ${accentColor} 18%, transparent)`,
                  borderColor: accentColor,
                  color: 'var(--camaleon-text)',
                  boxShadow: `0 2px 10px color-mix(in srgb, ${accentColor} 22%, transparent)`,
                }
              : undefined
          }
          className={`flex items-center gap-1.5 px-2.5 py-1 text-xs rounded transition border ${
            mirror.enabled
              ? 'font-semibold'
              : 'bg-neutral-900 border-neutral-800 text-neutral-400 hover:text-white hover:border-neutral-700'
          }`}
          title={`Modo Simetría / Espejo en tiempo real (tecla ${sc.mirror.toUpperCase()})`}
        >
          <Split
            className="w-3.5 h-3.5"
            style={{ color: mirror.enabled ? accentColor : undefined }}
          />
          <span className="hidden sm:inline">Espejo</span>
        </button>

        {/* Ko-fi Donate Button */}
        <a
          href="https://ko-fi.com/T3S02CFG1E"
          target="_blank"
          rel="noopener noreferrer"
          data-testid="header-donate-btn"
          title="Apoyar a Camaleon Studio en Ko-fi"
          aria-label="Donar en Ko-fi"
          className="flex items-center gap-1.5 px-2.5 py-1 rounded bg-[#f20000] hover:bg-[#d60000] active:brightness-90 text-white font-bold text-xs transition shadow-sm shrink-0"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="w-3.5 h-3.5 shrink-0"
            fill="none"
          >
            <path
              d="M4 7.5A1.5 1.5 0 0 1 5.5 6h10.75a1.5 1.5 0 0 1 1.5 1.5v1.25h.75a3.25 3.25 0 0 1 0 6.5h-.92A5.5 5.5 0 0 1 12.25 19H9.5A5.5 5.5 0 0 1 4 13.5v-6Z"
              fill="currentColor"
            />
            <path
              d="M17.75 10.5v3h.75a1.5 1.5 0 0 0 0-3h-.75Z"
              fill="#f20000"
            />
            <path
              d="M10.88 15.1c-1.52-1.15-2.63-2.16-2.63-3.35 0-.86.67-1.5 1.48-1.5.5 0 .92.25 1.15.63.23-.38.65-.63 1.15-.63.81 0 1.47.64 1.47 1.5 0 1.19-1.1 2.2-2.62 3.35Z"
              fill="#f20000"
            />
          </svg>
          <span>Donar</span>
        </a>

        {/* PWA Install button (visible when browser reports installable or iOS) */}
        <PWAInstallButton accentColor={accentColor} />

        {/* Export Button */}
        <button
          onClick={onOpenExportModal}
          style={{
            backgroundColor: accentColor,
            boxShadow: `0 2px 10px color-mix(in srgb, ${accentColor} 28%, transparent)`,
          }}
          className="flex items-center gap-1.5 px-3 py-1 text-[var(--camaleon-accent-contrast)] font-bold text-xs rounded transition hover:brightness-110 active:brightness-90 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>Exportar</span>
        </button>
      </div>
    </header>
  );
});
