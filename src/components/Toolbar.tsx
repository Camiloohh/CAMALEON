import React, { useState, useRef, useEffect } from 'react';
import { KeyboardShortcutsConfig, PenToolType, SelectionToolType, ShapeType, ToolType } from '../types/editor';
import { DEFAULT_KEYBOARD_SHORTCUTS, isPenTool, isSelectionTool } from '../constants/shortcuts';
import { useI18n } from '../i18n/useI18n';
import {
  MousePointer,
  Crosshair,
  Paintbrush,
  Eraser,
  PaintBucket,
  Pipette,
  PenTool,
  Square,
  Circle,
  Star,
  Hexagon,
  Minus,
  Type,
  Crop,
  Hand,
  Search,
  Lasso,
  Magnet,
  RotateCw,
  Sparkles,
  Wand2,
  Triangle,
} from 'lucide-react';

const MarqueeRectIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <rect x="4" y="4" width="16" height="16" rx="1" strokeDasharray="3 2.5" />
  </svg>
);

const MarqueeEllipseIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <circle cx="12" cy="12" r="8" strokeDasharray="3 2.5" />
  </svg>
);

const SelectBrushIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <circle cx="9.5" cy="14.5" r="5.5" strokeDasharray="2.5 2.5" />
    <path d="M13.5 10.5 L19.5 4.5" />
    <path d="M17.5 3.5 L20.5 6.5 L14.5 12.5 L11.5 9.5 Z" fill="currentColor" fillOpacity="0.25" />
  </svg>
);

const PolyLassoIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <polygon points="4,7 14,4 20,12 13,19 5,15" />
    <circle cx="4" cy="7" r="1.3" fill="currentColor" />
    <circle cx="14" cy="4" r="1.3" fill="currentColor" />
    <circle cx="20" cy="12" r="1.3" fill="currentColor" />
    <circle cx="13" cy="19" r="1.3" fill="currentColor" />
  </svg>
);

const GradientToolIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <defs>
      <linearGradient id="camaleonGradIcon" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="currentColor" stopOpacity="0.95" />
        <stop offset="55%" stopColor="currentColor" stopOpacity="0.35" />
        <stop offset="100%" stopColor="currentColor" stopOpacity="0.05" />
      </linearGradient>
    </defs>
    <rect x="3.5" y="3.5" width="17" height="17" rx="2.5" fill="url(#camaleonGradIcon)" />
    <line x1="7" y1="17" x2="17" y2="7" strokeWidth="1.7" />
    <circle cx="7" cy="17" r="1.6" fill="currentColor" />
    <circle cx="17" cy="7" r="1.6" fill="none" />
  </svg>
);

const CloneStampIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M9 11V7a3 3 0 0 1 6 0v4" />
    <path d="M5 14h14a1 1 0 0 1 1 1v2.5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V15a1 1 0 0 1 1-1z" />
    <line x1="4" y1="21" x2="20" y2="21" />
  </svg>
);

const HealingBrushIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <rect x="4" y="8" width="16" height="8" rx="4" transform="rotate(-35 12 12)" />
    <circle cx="10.5" cy="10.5" r="0.9" fill="currentColor" />
    <circle cx="13.5" cy="13.5" r="0.9" fill="currentColor" />
    <circle cx="13.5" cy="10.5" r="0.9" fill="currentColor" />
    <circle cx="10.5" cy="13.5" r="0.9" fill="currentColor" />
  </svg>
);

const FreeformPenIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M12 19l7-7 3 3-7 7-3-3z" />
    <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z" />
    <path d="M2 2l5.5 5.5" />
    <path d="M3 20c2-2.5 4.5-2.5 6.5 0s4.5 2.5 6.5 0" strokeWidth="1.6" />
  </svg>
);

const CurvaturePenIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M4 18C4 10 10 5 18 5" />
    <circle cx="18" cy="5" r="1.8" fill="currentColor" />
    <path d="M10 19l5.5-5.5 2.5 2.5-5.5 5.5-2.5-2.5z" />
    <path d="M16 14l-1-5.5-5.5 1L12 15l4-1z" />
  </svg>
);

const PenAddPointIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M10.5 18.5l6.5-6.5 2.5 2.5-6.5 6.5-2.5-2.5z" />
    <path d="M17 12l-1.5-7L2 2l3 13.5L12 17l5-5z" />
    <path d="M2 2l5.5 5.5" />
    <path d="M19 4v5M16.5 6.5h5" strokeWidth="2.1" />
  </svg>
);

const PenDeletePointIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M10.5 18.5l6.5-6.5 2.5 2.5-6.5 6.5-2.5-2.5z" />
    <path d="M17 12l-1.5-7L2 2l3 13.5L12 17l5-5z" />
    <path d="M2 2l5.5 5.5" />
    <path d="M16.5 6.5h5" strokeWidth="2.2" />
  </svg>
);

const PenConvertPointIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className={className}>
    <path d="M5 19L12 5l7 14" />
    <circle cx="12" cy="5" r="1.6" fill="currentColor" />
    <path d="M4 11c2.5-2.5 5-3.5 8-3.5s5.5 1 8 3.5" strokeDasharray="2 2" strokeWidth="1.5" />
  </svg>
);

interface ToolbarProps {
  activeTool: ToolType;
  onSelectTool: (tool: ToolType) => void;
  activeSelectionTool?: SelectionToolType;
  onSelectSelectionTool?: (tool: SelectionToolType) => void;
  activePenTool?: PenToolType;
  onSelectPenTool?: (tool: PenToolType) => void;
  activeShape: ShapeType;
  onSelectShape: (shape: ShapeType) => void;
  accentColor?: string;
  surfaceColor?: string;
  shortcuts?: KeyboardShortcutsConfig;
}

export const Toolbar: React.FC<ToolbarProps> = React.memo(({
  activeTool,
  onSelectTool,
  activeSelectionTool = 'select-brush',
  onSelectSelectionTool,
  activePenTool = 'pen',
  onSelectPenTool,
  activeShape,
  onSelectShape,
  accentColor,
  surfaceColor,
  shortcuts,
}) => {
  const { tr } = useI18n();
  const sc = shortcuts ?? DEFAULT_KEYBOARD_SHORTCUTS;
  const [isShapeMenuOpen, setIsShapeMenuOpen] = useState(false);
  const [isSelectionMenuOpen, setIsSelectionMenuOpen] = useState(false);
  const [isPenMenuOpen, setIsPenMenuOpen] = useState(false);
  const shapeMenuRef = useRef<HTMLDivElement>(null);
  const selectionMenuRef = useRef<HTMLDivElement>(null);
  const penMenuRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isLongPressActiveRef = useRef(false);
  const selLongPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isSelLongPressActiveRef = useRef(false);
  const penLongPressTimerRef = useRef<NodeJS.Timeout | null>(null);
  const isPenLongPressActiveRef = useRef(false);

  // Close flyout menus on outside click or Escape, and clean timers on unmount
  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
      if (selLongPressTimerRef.current) clearTimeout(selLongPressTimerRef.current);
      if (penLongPressTimerRef.current) clearTimeout(penLongPressTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isShapeMenuOpen && !isSelectionMenuOpen && !isPenMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (isShapeMenuOpen && shapeMenuRef.current && !shapeMenuRef.current.contains(target)) {
        setIsShapeMenuOpen(false);
      }
      if (isSelectionMenuOpen && selectionMenuRef.current && !selectionMenuRef.current.contains(target)) {
        setIsSelectionMenuOpen(false);
      }
      if (isPenMenuOpen && penMenuRef.current && !penMenuRef.current.contains(target)) {
        setIsPenMenuOpen(false);
      }
    };
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsShapeMenuOpen(false);
        setIsSelectionMenuOpen(false);
        setIsPenMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleEscape);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleEscape);
    };
  }, [isShapeMenuOpen, isSelectionMenuOpen, isPenMenuOpen]);

  const selectionTools: Array<{
    type: SelectionToolType;
    icon: React.ReactNode;
    label: string;
    shortcut: string;
  }> = [
    { type: 'marquee-rect', icon: <MarqueeRectIcon className="w-4 h-4" />, label: tr('Marco rectangular', 'Rectangular marquee'), shortcut: sc.marquee.toUpperCase() },
    { type: 'marquee-ellipse', icon: <MarqueeEllipseIcon className="w-4 h-4" />, label: tr('Marco elíptico', 'Elliptical marquee'), shortcut: `⇧${sc.marquee.toUpperCase()}` },
    { type: 'magic-wand', icon: <Wand2 className="w-4 h-4" />, label: tr('Varita mágica', 'Magic wand'), shortcut: sc.magicWand.toUpperCase() },
    { type: 'select-brush', icon: <SelectBrushIcon className="w-4 h-4" />, label: tr('Pincel de selección', 'Selection brush'), shortcut: sc.selectBrush.toUpperCase() },
    { type: 'lasso', icon: <Lasso className="w-4 h-4" />, label: tr('Herramienta Lazo', 'Lasso tool'), shortcut: sc.lasso.toUpperCase() },
    { type: 'poly-lasso', icon: <PolyLassoIcon className="w-4 h-4" />, label: tr('Herramienta Lazo poligonal', 'Polygonal lasso'), shortcut: sc.polyLasso.toUpperCase() },
    { type: 'magnetic-lasso', icon: <Magnet className="w-4 h-4" />, label: tr('Herramienta Lazo magnético', 'Magnetic lasso'), shortcut: sc.magneticLasso.toUpperCase() },
    { type: 'ai-select', icon: <Sparkles className="w-4 h-4" />, label: tr('Selección Inteligente (IA)', 'Smart selection (AI)'), shortcut: sc.aiSelect.toUpperCase() },
  ];

  const displayedSelectionTool: SelectionToolType = isSelectionTool(activeTool)
    ? activeTool
    : activeSelectionTool;
  const currentSelectionConfig =
    selectionTools.find(s => s.type === displayedSelectionTool) || selectionTools[0];

  const penTools: Array<{
    type: PenToolType;
    icon: React.ReactNode;
    label: string;
    shortcut: string;
  }> = [
    { type: 'pen', icon: <PenTool className="w-4 h-4" />, label: tr('Herramienta Pluma', 'Pen tool'), shortcut: sc.pen.toUpperCase() },
    { type: 'pen-freeform', icon: <FreeformPenIcon className="w-4 h-4" />, label: tr('Pluma de forma libre', 'Freeform pen'), shortcut: `⇧${sc.pen.toUpperCase()}` },
    { type: 'pen-curvature', icon: <CurvaturePenIcon className="w-4 h-4" />, label: tr('Pluma de curvatura', 'Curvature pen'), shortcut: `⇧${sc.pen.toUpperCase()}` },
    { type: 'pen-add-point', icon: <PenAddPointIcon className="w-4 h-4" />, label: tr('Añadir punto de ancla', 'Add anchor point'), shortcut: '+' },
    { type: 'pen-delete-point', icon: <PenDeletePointIcon className="w-4 h-4" />, label: tr('Eliminar punto de ancla', 'Delete anchor point'), shortcut: '-' },
    { type: 'pen-convert-point', icon: <PenConvertPointIcon className="w-4 h-4" />, label: tr('Convertir punto de ancla', 'Convert anchor point'), shortcut: '⌥' },
  ];

  const displayedPenTool: PenToolType = isPenTool(activeTool)
    ? activeTool
    : activePenTool;
  const currentPenConfig =
    penTools.find(p => p.type === displayedPenTool) || penTools[0];

  const shapes: Array<{ type: ShapeType; icon: React.ReactNode; label: string; shortcut: string }> = [
    { type: 'rect', icon: <Square className="w-4 h-4" />, label: tr('Rectángulo', 'Rectangle'), shortcut: 'U' },
    { type: 'ellipse', icon: <Circle className="w-4 h-4" />, label: tr('Elipse / Círculo', 'Ellipse / Circle'), shortcut: 'O' },
    { type: 'triangle', icon: <Triangle className="w-4 h-4" />, label: tr('Triángulo', 'Triangle'), shortcut: 'Δ' },
    { type: 'star', icon: <Star className="w-4 h-4" />, label: tr('Estrella', 'Star'), shortcut: 'S' },
    { type: 'polygon', icon: <Hexagon className="w-4 h-4" />, label: tr('Polígono', 'Polygon'), shortcut: 'H' },
    { type: 'line', icon: <Minus className="w-4 h-4" />, label: tr('Línea', 'Line'), shortcut: 'L' },
  ];

  const currentShapeConfig = shapes.find(s => s.type === activeShape) || shapes[0];

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const clearSelLongPressTimer = () => {
    if (selLongPressTimerRef.current) {
      clearTimeout(selLongPressTimerRef.current);
      selLongPressTimerRef.current = null;
    }
  };

  const clearPenLongPressTimer = () => {
    if (penLongPressTimerRef.current) {
      clearTimeout(penLongPressTimerRef.current);
      penLongPressTimerRef.current = null;
    }
  };

  const handleShapeMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    clearLongPressTimer();
    isLongPressActiveRef.current = false;
    longPressTimerRef.current = setTimeout(() => {
      isLongPressActiveRef.current = true;
      setIsShapeMenuOpen(true);
    }, 240);
  };

  const handleShapeMouseLeave = () => {
    clearLongPressTimer();
    isLongPressActiveRef.current = false;
  };

  const handleShapeClick = () => {
    clearLongPressTimer();
    if (isLongPressActiveRef.current) {
      isLongPressActiveRef.current = false;
      return;
    }
    if (activeTool === 'shape') {
      setIsShapeMenuOpen(prev => !prev);
    } else {
      onSelectTool('shape');
    }
  };

  const handleSelectionMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    clearSelLongPressTimer();
    isSelLongPressActiveRef.current = false;
    selLongPressTimerRef.current = setTimeout(() => {
      isSelLongPressActiveRef.current = true;
      setIsSelectionMenuOpen(true);
    }, 240);
  };

  const handleSelectionMouseLeave = () => {
    clearSelLongPressTimer();
    isSelLongPressActiveRef.current = false;
  };

  const handleSelectionClick = () => {
    clearSelLongPressTimer();
    if (isSelLongPressActiveRef.current) {
      isSelLongPressActiveRef.current = false;
      return;
    }
    if (isSelectionTool(activeTool)) {
      setIsSelectionMenuOpen(prev => !prev);
    } else {
      onSelectSelectionTool?.(displayedSelectionTool);
      onSelectTool(displayedSelectionTool);
    }
  };

  const handlePenMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    clearPenLongPressTimer();
    isPenLongPressActiveRef.current = false;
    penLongPressTimerRef.current = setTimeout(() => {
      isPenLongPressActiveRef.current = true;
      setIsPenMenuOpen(true);
    }, 240);
  };

  const handlePenMouseLeave = () => {
    clearPenLongPressTimer();
    isPenLongPressActiveRef.current = false;
  };

  const handlePenClick = () => {
    clearPenLongPressTimer();
    if (isPenLongPressActiveRef.current) {
      isPenLongPressActiveRef.current = false;
      return;
    }
    if (isPenTool(activeTool)) {
      setIsPenMenuOpen(prev => !prev);
    } else {
      onSelectPenTool?.(displayedPenTool);
      onSelectTool(displayedPenTool);
    }
  };

  const tools: Array<{
    id: ToolType;
    icon: React.ReactNode;
    name: string;
    shortcut: string;
    isSelectionGroup?: boolean;
    isPenGroup?: boolean;
  }> = [
    { id: 'select', icon: <MousePointer className="w-4 h-4" />, name: tr('Mover y Seleccionar', 'Move & Select'), shortcut: sc.select.toUpperCase() },
    { id: 'direct-select', icon: <Crosshair className="w-4 h-4" />, name: tr('Selección Directa', 'Direct Selection'), shortcut: sc.directSelect.toUpperCase() },
    {
      id: displayedSelectionTool,
      icon: currentSelectionConfig.icon,
      name: currentSelectionConfig.label,
      shortcut: currentSelectionConfig.shortcut,
      isSelectionGroup: true,
    },
    { id: 'brush', icon: <Paintbrush className="w-4 h-4" />, name: tr('Pincel', 'Brush'), shortcut: sc.brush.toUpperCase() },
    { id: 'eraser', icon: <Eraser className="w-4 h-4" />, name: tr('Borrador', 'Eraser'), shortcut: sc.eraser.toUpperCase() },
    { id: 'clone-stamp', icon: <CloneStampIcon className="w-4 h-4" />, name: tr('Tampón de Clonar', 'Clone Stamp'), shortcut: sc.cloneStamp.toUpperCase() },
    { id: 'healing-brush', icon: <HealingBrushIcon className="w-4 h-4" />, name: tr('Pincel Corrector', 'Healing Brush'), shortcut: sc.healingBrush.toUpperCase() },
    { id: 'fill', icon: <PaintBucket className="w-4 h-4" />, name: tr('Bote de Pintura', 'Paint Bucket'), shortcut: sc.fill.toUpperCase() },
    { id: 'gradient', icon: <GradientToolIcon className="w-4 h-4" />, name: tr('Degradado', 'Gradient'), shortcut: sc.gradient.toUpperCase() },
    { id: 'eyedropper', icon: <Pipette className="w-4 h-4" />, name: tr('Cuentagotas', 'Eyedropper'), shortcut: sc.eyedropper.toUpperCase() },
    {
      id: displayedPenTool,
      icon: currentPenConfig.icon,
      name: currentPenConfig.label,
      shortcut: currentPenConfig.shortcut,
      isPenGroup: true,
    },
    {
      id: 'shape',
      icon: currentShapeConfig.icon,
      name: tr('Formas', 'Shapes'),
      shortcut: sc.shape.toUpperCase(),
    },
    { id: 'text', icon: <Type className="w-4 h-4" />, name: tr('Texto', 'Text'), shortcut: sc.text.toUpperCase() },
    { id: 'crop', icon: <Crop className="w-4 h-4" />, name: tr('Recortar', 'Crop'), shortcut: sc.crop.toUpperCase() },
    { id: 'hand', icon: <Hand className="w-4 h-4" />, name: tr('Mano', 'Hand'), shortcut: sc.hand.toUpperCase() },
    { id: 'rotate-view', icon: <RotateCw className="w-4 h-4" />, name: tr('Rotar Lienzo', 'Rotate View'), shortcut: sc.rotateView.toUpperCase() },
    { id: 'zoom', icon: <Search className="w-4 h-4" />, name: 'Zoom', shortcut: sc.zoom.toUpperCase() },
  ];

  const activeBg = accentColor || 'var(--camaleon-accent)';

  return (
    <aside
      className="w-12 border-r border-neutral-800 flex flex-col items-center py-2 space-y-1 select-none z-40 shrink-0 relative"
      style={{ backgroundColor: surfaceColor || 'var(--camaleon-surface)' }}
    >
      {tools.map(tool => {
        const isActive = tool.isSelectionGroup
          ? isSelectionTool(activeTool)
          : tool.isPenGroup
          ? isPenTool(activeTool)
          : activeTool === tool.id;
        const isShapeTool = tool.id === 'shape';

        if (tool.isSelectionGroup) {
          return (
            <div key="selection-group" className="relative group" ref={selectionMenuRef}>
              <button
                onClick={handleSelectionClick}
                onMouseDown={handleSelectionMouseDown}
                onMouseUp={clearSelLongPressTimer}
                onMouseLeave={handleSelectionMouseLeave}
                onContextMenu={e => {
                  e.preventDefault();
                  clearSelLongPressTimer();
                  setIsSelectionMenuOpen(true);
                }}
                data-tool-id="selection-group"
                data-selection-subtool={displayedSelectionTool}
                aria-label={tool.name}
                aria-pressed={isActive}
                aria-expanded={isSelectionMenuOpen}
                aria-haspopup="menu"
                style={
                  isActive
                    ? {
                        backgroundColor: activeBg,
                        boxShadow: `0 4px 12px color-mix(in srgb, ${activeBg} 30%, transparent)`,
                      }
                    : undefined
                }
                className={`relative w-8 h-8 rounded-lg flex items-center justify-center transition cursor-pointer ${
                  isActive
                    ? 'text-[var(--camaleon-accent-contrast)] font-bold shadow-md'
                    : 'text-neutral-400 hover:text-white hover:bg-neutral-800/80'
                }`}
              >
                {tool.icon}
                <span className="absolute bottom-1 right-1 w-0 h-0 border-l-[3.5px] border-l-transparent border-b-[3.5px] border-b-neutral-400/90 pointer-events-none" />
              </button>

              {!isSelectionMenuOpen && (
                <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2.5 px-2.5 py-1 bg-neutral-900 border border-neutral-700 rounded text-[11px] text-white whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition duration-150 z-50 shadow-xl flex items-center gap-1.5">
                  <span className="font-semibold">{tool.name}</span>
                  <span className="px-1 bg-neutral-800 text-neutral-400 rounded font-mono text-[11px]">
                    {tool.shortcut}
                  </span>
                </div>
              )}

              {isSelectionMenuOpen && (
                <div
                  data-testid="selection-flyout-menu"
                  className="absolute left-full top-0 ml-2 bg-neutral-900 border border-neutral-700/80 rounded-xl shadow-2xl p-1.5 flex flex-col gap-1 min-w-[215px] z-50 backdrop-blur-md animate-in fade-in zoom-in-95 duration-100"
                >
                  <div className="px-2 py-1 text-[11px] uppercase font-bold tracking-wider text-neutral-400 border-b border-neutral-800 flex items-center justify-between">
                    <span>{tr('Herramientas de Selección', 'Selection Tools')}</span>
                  </div>
                  {selectionTools.map(s => {
                    const isCurrent = displayedSelectionTool === s.type && isSelectionTool(activeTool);
                    const isLastSelected = displayedSelectionTool === s.type;
                    return (
                      <button
                        key={s.type}
                        data-testid={`selection-tool-option-${s.type}`}
                        onClick={() => {
                          onSelectSelectionTool?.(s.type);
                          onSelectTool(s.type);
                          setIsSelectionMenuOpen(false);
                        }}
                        style={isCurrent ? { backgroundColor: activeBg } : undefined}
                        className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition text-left cursor-pointer ${
                          isCurrent
                            ? 'text-[var(--camaleon-accent-contrast)] font-semibold shadow-sm'
                            : isLastSelected
                            ? 'bg-neutral-800/80 text-white'
                            : 'text-neutral-300 hover:text-white hover:bg-neutral-800/80'
                        }`}
                      >
                        <span className={isCurrent ? 'text-[var(--camaleon-accent-contrast)]' : 'text-neutral-400'}>{s.icon}</span>
                        <span className="flex-1">{s.label}</span>
                        <span className={`text-[11px] font-mono ${isCurrent ? 'text-[var(--camaleon-accent-contrast)] opacity-80' : 'text-neutral-500'}`}>
                          {s.shortcut}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        }

        if (tool.isPenGroup) {
          return (
            <div key="pen-group" className="relative group" ref={penMenuRef}>
              <button
                onClick={handlePenClick}
                onMouseDown={handlePenMouseDown}
                onMouseUp={clearPenLongPressTimer}
                onMouseLeave={handlePenMouseLeave}
                onContextMenu={e => {
                  e.preventDefault();
                  clearPenLongPressTimer();
                  setIsPenMenuOpen(true);
                }}
                data-tool-id="pen-group"
                data-pen-subtool={displayedPenTool}
                aria-label={tool.name}
                aria-pressed={isActive}
                aria-expanded={isPenMenuOpen}
                aria-haspopup="menu"
                style={
                  isActive
                    ? {
                        backgroundColor: activeBg,
                        boxShadow: `0 4px 12px color-mix(in srgb, ${activeBg} 30%, transparent)`,
                      }
                    : undefined
                }
                className={`relative w-8 h-8 rounded-lg flex items-center justify-center transition cursor-pointer ${
                  isActive
                    ? 'text-[var(--camaleon-accent-contrast)] font-bold shadow-md'
                    : 'text-neutral-400 hover:text-white hover:bg-neutral-800/80'
                }`}
              >
                {tool.icon}
                <span className="absolute bottom-1 right-1 w-0 h-0 border-l-[3.5px] border-l-transparent border-b-[3.5px] border-b-neutral-400/90 pointer-events-none" />
              </button>

              {!isPenMenuOpen && (
                <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2.5 px-2.5 py-1 bg-neutral-900 border border-neutral-700 rounded text-[11px] text-white whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition duration-150 z-50 shadow-xl flex items-center gap-1.5">
                  <span className="font-semibold">{tool.name}</span>
                  <span className="px-1 bg-neutral-800 text-neutral-400 rounded font-mono text-[11px]">
                    {tool.shortcut}
                  </span>
                </div>
              )}

              {isPenMenuOpen && (
                <div
                  data-testid="pen-flyout-menu"
                  className="absolute left-full top-0 ml-2 bg-neutral-900 border border-neutral-700/80 rounded-xl shadow-2xl p-1.5 flex flex-col gap-1 min-w-[235px] z-50 backdrop-blur-md animate-in fade-in zoom-in-95 duration-100"
                >
                  <div className="px-2 py-1 text-[11px] uppercase font-bold tracking-wider text-neutral-400 border-b border-neutral-800 flex items-center justify-between">
                    <span>{tr('Herramientas de Pluma', 'Pen Tools')}</span>
                  </div>
                  {penTools.map(p => {
                    const isCurrent = displayedPenTool === p.type && isPenTool(activeTool);
                    const isLastSelected = displayedPenTool === p.type;
                    return (
                      <button
                        key={p.type}
                        data-testid={`pen-tool-option-${p.type}`}
                        onClick={() => {
                          onSelectPenTool?.(p.type);
                          onSelectTool(p.type);
                          setIsPenMenuOpen(false);
                        }}
                        style={isCurrent ? { backgroundColor: activeBg } : undefined}
                        className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition text-left cursor-pointer ${
                          isCurrent
                            ? 'text-[var(--camaleon-accent-contrast)] font-semibold shadow-sm'
                            : isLastSelected
                            ? 'bg-neutral-800/80 text-white'
                            : 'text-neutral-300 hover:text-white hover:bg-neutral-800/80'
                        }`}
                      >
                        <span className={isCurrent ? 'text-[var(--camaleon-accent-contrast)]' : 'text-neutral-400'}>{p.icon}</span>
                        <span className="flex-1">{p.label}</span>
                        <span className={`text-[11px] font-mono ${isCurrent ? 'text-[var(--camaleon-accent-contrast)] opacity-80' : 'text-neutral-500'}`}>
                          {p.shortcut}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        }

        if (isShapeTool) {
          return (
            <div key={tool.id} className="relative group" ref={shapeMenuRef}>
              <button
                onClick={handleShapeClick}
                onMouseDown={handleShapeMouseDown}
                onMouseUp={clearLongPressTimer}
                onMouseLeave={handleShapeMouseLeave}
                onContextMenu={e => {
                  e.preventDefault();
                  clearLongPressTimer();
                  setIsShapeMenuOpen(true);
                }}
                data-tool-id={tool.id}
                aria-label={tool.name}
                aria-pressed={isActive}
                aria-expanded={isShapeMenuOpen}
                aria-haspopup="menu"
                style={
                  isActive
                    ? {
                        backgroundColor: activeBg,
                        boxShadow: `0 4px 12px color-mix(in srgb, ${activeBg} 30%, transparent)`,
                      }
                    : undefined
                }
                className={`relative w-8 h-8 rounded-lg flex items-center justify-center transition cursor-pointer ${
                  isActive
                    ? 'text-[var(--camaleon-accent-contrast)] font-bold shadow-md'
                    : 'text-neutral-400 hover:text-white hover:bg-neutral-800/80'
                }`}
              >
                {tool.icon}
                <span className="absolute bottom-1 right-1 w-0 h-0 border-l-[3.5px] border-l-transparent border-b-[3.5px] border-b-neutral-400/90 pointer-events-none" />
              </button>

              {!isShapeMenuOpen && (
                <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2.5 px-2.5 py-1 bg-neutral-900 border border-neutral-700 rounded text-[11px] text-white whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition duration-150 z-50 shadow-xl flex items-center gap-1.5">
                  <span className="font-semibold">{tool.name}</span>
                  <span className="px-1 bg-neutral-800 text-neutral-400 rounded font-mono text-[11px]">
                    {tool.shortcut}
                  </span>
                </div>
              )}

              {isShapeMenuOpen && (
                <div className="absolute left-full top-0 ml-2 bg-neutral-900 border border-neutral-700/80 rounded-xl shadow-2xl p-1.5 flex flex-col gap-1 min-w-[170px] z-50 backdrop-blur-md animate-in fade-in zoom-in-95 duration-100">
                  <div className="px-2 py-1 text-[11px] uppercase font-bold tracking-wider text-neutral-400 border-b border-neutral-800 flex items-center justify-between">
                    <span>{tr('Pestañas de Formas', 'Shape Tools')}</span>
                  </div>
                  {shapes.map(s => {
                    const isCurrent = activeShape === s.type;
                    return (
                      <button
                        key={s.type}
                        onClick={() => {
                          onSelectShape(s.type);
                          onSelectTool('shape');
                          setIsShapeMenuOpen(false);
                        }}
                        style={isCurrent ? { backgroundColor: activeBg } : undefined}
                        className={`flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg text-xs font-medium transition text-left cursor-pointer ${
                          isCurrent
                            ? 'text-[var(--camaleon-accent-contrast)] font-semibold shadow-sm'
                            : 'text-neutral-300 hover:text-white hover:bg-neutral-800/80'
                        }`}
                      >
                        <span className={isCurrent ? 'text-[var(--camaleon-accent-contrast)]' : 'text-neutral-400'}>{s.icon}</span>
                        <span className="flex-1">{s.label}</span>
                        {isCurrent ? (
                          <span className="w-1.5 h-1.5 rounded-full bg-[var(--camaleon-accent-contrast)]" />
                        ) : (
                          <span className="text-[11px] text-neutral-500 font-mono">{s.shortcut}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        }

        return (
          <div key={tool.id} className="relative group">
            <button
              onClick={() => onSelectTool(tool.id)}
              data-tool-id={tool.id}
              aria-label={tool.name}
              style={
                isActive
                  ? {
                      backgroundColor: activeBg,
                      boxShadow: `0 4px 12px color-mix(in srgb, ${activeBg} 30%, transparent)`,
                    }
                  : undefined
              }
              className={`w-8 h-8 rounded-lg flex items-center justify-center transition cursor-pointer ${
                isActive
                  ? 'text-[var(--camaleon-accent-contrast)] font-bold shadow-md'
                  : 'text-neutral-400 hover:text-white hover:bg-neutral-800/80'
              }`}
            >
              {tool.icon}
            </button>

            <div className="absolute left-full top-1/2 -translate-y-1/2 ml-2.5 px-2.5 py-1 bg-neutral-900 border border-neutral-700 rounded text-[11px] text-white whitespace-nowrap opacity-0 pointer-events-none group-hover:opacity-100 transition duration-150 z-50 shadow-xl flex items-center gap-1.5">
              <span className="font-semibold">{tool.name}</span>
              <span className="px-1 bg-neutral-800 text-neutral-400 rounded font-mono text-[11px]">
                {tool.shortcut}
              </span>
            </div>
          </div>
        );
      })}
    </aside>
  );
});

