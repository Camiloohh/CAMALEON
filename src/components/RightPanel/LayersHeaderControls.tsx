import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { BlendMode, Layer } from '../../types/editor';
import { Check, ChevronDown, Layers, Sliders } from 'lucide-react';
import { RangeSlider } from '../Common/RangeSlider';
import {
  BlendModePreviewSession,
  hoverBlendModeOption,
  leaveBlendModeMenu,
  resolveBlendModeCommit,
  startBlendModePreviewSession,
} from '../../state/layersPanelMachine';

export const LAYER_BLEND_MODES: Array<{
  id: BlendMode;
  label: string;
  group: 'normal' | 'darken' | 'lighten' | 'contrast' | 'compare';
}> = [
  { id: 'normal', label: 'Normal', group: 'normal' },
  { id: 'darken', label: 'Oscurecer', group: 'darken' },
  { id: 'multiply', label: 'Multiplicar', group: 'darken' },
  { id: 'color-burn', label: 'Subexponer Color', group: 'darken' },
  { id: 'lighten', label: 'Aclarar', group: 'lighten' },
  { id: 'screen', label: 'Trama (Screen)', group: 'lighten' },
  { id: 'color-dodge', label: 'Sobreexponer Color', group: 'lighten' },
  { id: 'overlay', label: 'Superponer (Overlay)', group: 'contrast' },
  { id: 'soft-light', label: 'Luz Suave', group: 'contrast' },
  { id: 'hard-light', label: 'Luz Fuerte', group: 'contrast' },
  { id: 'difference', label: 'Diferencia', group: 'compare' },
  { id: 'exclusion', label: 'Exclusión', group: 'compare' },
];

export const BLEND_MODE_GROUPS: Array<{
  key: 'normal' | 'darken' | 'lighten' | 'contrast' | 'compare';
  title?: string;
}> = [
  { key: 'normal' },
  { key: 'darken', title: 'Oscurecer' },
  { key: 'lighten', title: 'Aclarar' },
  { key: 'contrast', title: 'Contraste' },
  { key: 'compare', title: 'Comparación' },
];

interface LayersHeaderControlsProps {
  activeLayer: Layer;
  supportsAdvancedBlend: boolean;
  isEditingOpacity: boolean;
  opacityInputStr: string;
  showOpacitySlider: boolean;
  isDraggingOpacityRef: React.MutableRefObject<boolean>;
  onSetIsEditingOpacity: (val: boolean) => void;
  onSetOpacityInputStr: (val: string) => void;
  onToggleOpacitySlider: () => void;
  onUpdateLayer: (id: string, updates: Partial<Layer>, actionName?: string | null) => void;
  onCommitHistory?: (actionName: string) => void;
  onHeaderDragOver: (e: React.DragEvent) => void;
  onHeaderDrop: (e: React.DragEvent) => void;
}

export const LayersHeaderControls: React.FC<LayersHeaderControlsProps> = ({
  activeLayer,
  supportsAdvancedBlend,
  isEditingOpacity,
  opacityInputStr,
  showOpacitySlider,
  isDraggingOpacityRef,
  onSetIsEditingOpacity,
  onSetOpacityInputStr,
  onToggleOpacitySlider,
  onUpdateLayer,
  onCommitHistory,
  onHeaderDragOver,
  onHeaderDrop,
}) => {
  const [blendMenuOpen, setBlendMenuOpen] = useState(false);
  const [previewSession, setPreviewSession] = useState<BlendModePreviewSession | null>(null);
  const previewSessionRef = useRef<BlendModePreviewSession | null>(null);
  previewSessionRef.current = previewSession;
  const activeLayerRef = useRef(activeLayer);
  activeLayerRef.current = activeLayer;
  const onUpdateLayerRef = useRef(onUpdateLayer);
  onUpdateLayerRef.current = onUpdateLayer;

  const [menuPos, setMenuPos] = useState<{ top: number; left: number; width: number }>({
    top: 0,
    left: 0,
    width: 200,
  });
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const currentBlend =
    LAYER_BLEND_MODES.find(b => b.id === activeLayer.blendMode) ?? LAYER_BLEND_MODES[0];

  const updateMenuPosition = () => {
    const el = triggerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const menuWidth = Math.max(204, Math.round(rect.width));
    const estHeight = 428;
    const fitsBelow = rect.bottom + 6 + estHeight <= window.innerHeight - 10;
    const top = fitsBelow
      ? rect.bottom + 4
      : Math.max(10, rect.top - estHeight - 4);
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8));
    setMenuPos({ top, left, width: menuWidth });
  };

  const revertAndCloseBlendMenu = () => {
    const sess = previewSessionRef.current;
    if (sess) {
      const cur = activeLayerRef.current;
      if (cur.id === sess.layerId && cur.blendMode !== sess.baselineMode) {
        onUpdateLayerRef.current(sess.layerId, { blendMode: sess.baselineMode }, null);
      } else if (cur.id !== sess.layerId) {
        onUpdateLayerRef.current(sess.layerId, { blendMode: sess.baselineMode }, null);
      }
    }
    previewSessionRef.current = null;
    setPreviewSession(null);
    setBlendMenuOpen(false);
  };

  const commitBlendModeChoice = (mode: BlendMode) => {
    const cur = activeLayerRef.current;
    const sess = previewSessionRef.current;
    const { shouldPushHistory, applyMode } = resolveBlendModeCommit(sess, cur.id, mode);
    previewSessionRef.current = null;
    setPreviewSession(null);
    setBlendMenuOpen(false);
    if (shouldPushHistory) {
      onUpdateLayerRef.current(cur.id, { blendMode: applyMode }, 'Cambiar Modo de Fusión');
    } else if (cur.blendMode !== applyMode) {
      onUpdateLayerRef.current(cur.id, { blendMode: applyMode }, null);
    }
    triggerRef.current?.focus();
  };

  useLayoutEffect(() => {
    if (!blendMenuOpen) return;
    updateMenuPosition();
  }, [blendMenuOpen]);

  // If the active layer switches while the blend menu is open, revert the previous layer's hover preview and close cleanly
  useEffect(() => {
    const sess = previewSessionRef.current;
    if (blendMenuOpen && sess && sess.layerId !== activeLayer.id) {
      onUpdateLayerRef.current(sess.layerId, { blendMode: sess.baselineMode }, null);
      previewSessionRef.current = null;
      setPreviewSession(null);
      setBlendMenuOpen(false);
    }
  }, [activeLayer.id, blendMenuOpen]);

  // Revert on unmount if menu was still open mid-preview
  useEffect(() => {
    return () => {
      const sess = previewSessionRef.current;
      if (sess) {
        onUpdateLayerRef.current(sess.layerId, { blendMode: sess.baselineMode }, null);
        previewSessionRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!blendMenuOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || menuRef.current?.contains(target)) {
        return;
      }
      revertAndCloseBlendMenu();
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        revertAndCloseBlendMenu();
        triggerRef.current?.focus();
      } else if (e.key === 'Enter' || e.key === ' ') {
        const sess = previewSessionRef.current;
        if (sess?.hoveredMode) {
          e.preventDefault();
          commitBlendModeChoice(sess.hoveredMode);
        }
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const available = LAYER_BLEND_MODES.filter(
          bm => bm.id === 'normal' || supportsAdvancedBlend
        );
        const sess = previewSessionRef.current;
        const activeRefMode = sess?.hoveredMode ?? activeLayerRef.current.blendMode;
        const curIdx = available.findIndex(bm => bm.id === activeRefMode);
        const nextIdx =
          e.key === 'ArrowDown'
            ? (curIdx + 1) % available.length
            : (curIdx - 1 + available.length) % available.length;
        const nextMode = available[nextIdx];
        if (nextMode) {
          const baseSess =
            sess ?? startBlendModePreviewSession(activeLayerRef.current.id, activeLayerRef.current.blendMode);
          const { session: nextSess, applyMode } = hoverBlendModeOption(baseSess, nextMode.id, true);
          previewSessionRef.current = nextSess;
          setPreviewSession(nextSess);
          if (activeLayerRef.current.blendMode !== applyMode) {
            onUpdateLayerRef.current(activeLayerRef.current.id, { blendMode: applyMode }, null);
          }
          const optionEl = menuRef.current?.querySelector<HTMLElement>(
            `[data-blend-mode="${nextMode.id}"]`
          );
          optionEl?.scrollIntoView({ block: 'nearest' });
        }
      }
    };
    const handleReposition = () => updateMenuPosition();
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleReposition);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleReposition);
    };
  }, [blendMenuOpen, supportsAdvancedBlend]);

  const committedBlendMode =
    previewSession && previewSession.layerId === activeLayer.id
      ? previewSession.baselineMode
      : activeLayer.blendMode;
  const previewedBlendMode = previewSession?.hoveredMode ?? null;

  return (
    <div
      onDragOver={onHeaderDragOver}
      onDrop={onHeaderDrop}
      className="px-2.5 py-2 border-b border-neutral-800 bg-neutral-950/75 shrink-0"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex-1 min-w-0">
          <button
            ref={triggerRef}
            type="button"
            data-testid="blend-mode-trigger"
            aria-label="Modo de Fusión"
            aria-haspopup="listbox"
            aria-expanded={blendMenuOpen}
            onClick={() => {
              if (blendMenuOpen) {
                revertAndCloseBlendMenu();
              } else {
                const sess = startBlendModePreviewSession(activeLayer.id, activeLayer.blendMode);
                previewSessionRef.current = sess;
                setPreviewSession(sess);
                setBlendMenuOpen(true);
              }
            }}
            className={`w-full h-7 flex items-center justify-between gap-1.5 px-2 rounded-md border text-[11px] font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-1 focus-visible:ring-[var(--camaleon-accent)] ${
              blendMenuOpen
                ? 'bg-neutral-800 border-[var(--camaleon-accent)]/70 text-white shadow-sm'
                : 'bg-neutral-900 border-neutral-700/80 text-neutral-100 hover:bg-neutral-800/90 hover:border-neutral-600'
            }`}
            title="Modo de fusión de capa"
          >
            <span className="flex items-center gap-1.5 min-w-0">
              <Layers
                className={`w-3 h-3 shrink-0 ${
                  activeLayer.blendMode !== 'normal' ? 'text-[var(--camaleon-accent)]' : 'text-neutral-400'
                }`}
              />
              <span className="truncate whitespace-nowrap">{currentBlend.label}</span>
            </span>
            <ChevronDown
              className={`w-3.5 h-3.5 shrink-0 text-neutral-400 transition-transform duration-150 ${
                blendMenuOpen ? 'rotate-180 text-[var(--camaleon-accent)]' : ''
              }`}
            />
          </button>

          {blendMenuOpen &&
            typeof document !== 'undefined' &&
            createPortal(
              <div
                ref={menuRef}
                role="listbox"
                aria-label="Modos de Fusión"
                data-testid="blend-mode-menu"
                data-floating-window="true"
                onMouseLeave={() => {
                  const sess = previewSessionRef.current;
                  if (!sess) return;
                  const { session: nextSess, revertMode } = leaveBlendModeMenu(sess);
                  previewSessionRef.current = nextSess;
                  setPreviewSession(nextSess);
                  if (activeLayerRef.current.blendMode !== revertMode) {
                    onUpdateLayerRef.current(sess.layerId, { blendMode: revertMode }, null);
                  }
                }}
                style={{
                  position: 'fixed',
                  top: menuPos.top,
                  left: menuPos.left,
                  width: menuPos.width,
                }}
                className="z-[9999] bg-neutral-900 border border-neutral-700/90 rounded-lg shadow-2xl py-1 max-h-[440px] overflow-y-auto text-xs select-none"
              >
                {BLEND_MODE_GROUPS.map((grp, grpIdx) => {
                  const items = LAYER_BLEND_MODES.filter(m => m.group === grp.key);
                  return (
                    <div
                      key={grp.key}
                      className={grpIdx > 0 ? 'mt-1 pt-1 border-t border-neutral-800/90' : ''}
                    >
                      {grp.title && (
                        <div className="px-2.5 py-0.5 text-[11px] font-medium text-neutral-500">
                          {grp.title}
                        </div>
                      )}
                      {items.map(bm => {
                        const isCommitted = committedBlendMode === bm.id;
                        const isHovered = previewedBlendMode === bm.id;
                        const needsWebgl = bm.id !== 'normal' && !supportsAdvancedBlend;
                        return (
                          <button
                            key={bm.id}
                            type="button"
                            role="option"
                            data-blend-mode={bm.id}
                            aria-selected={isCommitted}
                            disabled={needsWebgl}
                            onMouseEnter={() => {
                              const sess =
                                previewSessionRef.current ??
                                startBlendModePreviewSession(activeLayer.id, activeLayer.blendMode);
                              const { session: nextSess, applyMode } = hoverBlendModeOption(
                                sess,
                                bm.id,
                                !needsWebgl
                              );
                              previewSessionRef.current = nextSess;
                              setPreviewSession(nextSess);
                              if (activeLayerRef.current.blendMode !== applyMode) {
                                onUpdateLayerRef.current(
                                  sess.layerId,
                                  { blendMode: applyMode },
                                  null
                                );
                              }
                            }}
                            onClick={() => {
                              if (needsWebgl) return;
                              commitBlendModeChoice(bm.id);
                            }}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] transition-colors whitespace-nowrap ${
                              needsWebgl
                                ? 'text-neutral-600 cursor-not-allowed'
                                : isHovered
                                ? 'bg-neutral-800 text-white cursor-pointer'
                                : isCommitted
                                ? 'bg-[var(--camaleon-accent)]/15 text-[var(--camaleon-accent)] font-semibold cursor-pointer'
                                : 'text-neutral-200 hover:bg-neutral-800 hover:text-white cursor-pointer'
                            }`}
                          >
                            <span className="truncate">{bm.label}</span>
                            {isCommitted ? (
                              <Check className="w-3.5 h-3.5 text-[var(--camaleon-accent)] shrink-0" />
                            ) : needsWebgl ? (
                              <span className="text-[11px] font-mono text-neutral-500 shrink-0">
                                WebGL 2
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>,
              document.body
            )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <span className="text-[11px] text-neutral-400 font-medium">Opac:</span>
          <div
            className="flex items-center h-7 bg-neutral-900 border border-neutral-700/80 rounded-md px-1.5 focus-within:border-[var(--camaleon-accent)] hover:border-neutral-600 transition-colors"
            title="Haz clic para escribir la opacidad (0-100)"
          >
            <input
              type="number"
              min="0"
              max="100"
              aria-label="Opacidad de capa (%)"
              value={isEditingOpacity ? opacityInputStr : Math.round(activeLayer.opacity * 100)}
              onFocus={e => {
                onSetIsEditingOpacity(true);
                onSetOpacityInputStr(String(Math.round(activeLayer.opacity * 100)));
                e.currentTarget.select();
              }}
              onClick={e => e.currentTarget.select()}
              onChange={e => {
                onSetOpacityInputStr(e.target.value);
                const val = Number(e.target.value);
                if (e.target.value !== '' && !isNaN(val)) {
                  const clamped = Math.max(0, Math.min(100, val));
                  onUpdateLayer(activeLayer.id, { opacity: clamped / 100 }, null);
                }
              }}
              onBlur={() => {
                onSetIsEditingOpacity(false);
                const val = Number(opacityInputStr);
                const clamped =
                  opacityInputStr.trim() === '' || isNaN(val)
                    ? Math.round(activeLayer.opacity * 100)
                    : Math.max(0, Math.min(100, val));
                onUpdateLayer(
                  activeLayer.id,
                  { opacity: clamped / 100 },
                  'Cambiar Opacidad de Capa'
                );
              }}
              onKeyDown={e => {
                if (e.key === 'Enter') {
                  (e.target as HTMLInputElement).blur();
                } else if (e.key === 'Escape') {
                  onSetIsEditingOpacity(false);
                  (e.target as HTMLInputElement).blur();
                }
              }}
              className="w-7 bg-transparent text-white font-mono tabular-nums text-[11px] text-right focus:outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none p-0 cursor-text"
            />
            <span className="font-mono text-[11px] text-neutral-400 ml-0.5 select-none">%</span>
          </div>

          <button
            type="button"
            onClick={onToggleOpacitySlider}
            aria-expanded={showOpacitySlider}
            className={`p-1.5 rounded-md text-neutral-400 hover:text-white hover:bg-neutral-800 transition-colors cursor-pointer ${
              showOpacitySlider ? 'text-[var(--camaleon-accent)] bg-neutral-800' : ''
            }`}
            title="Mostrar/ocultar deslizador de opacidad"
            aria-label="Mostrar u ocultar deslizador de opacidad"
          >
            <Sliders className="w-3 h-3" />
          </button>
        </div>
      </div>

      {showOpacitySlider && (
        <div className="mt-1.5 pt-1.5 border-t border-neutral-800/80 flex items-center gap-2 animate-in fade-in slide-in-from-top-1 duration-100">
          <RangeSlider
            aria-label="Deslizador de opacidad de capa"
            min={0}
            max={100}
            value={Math.round(activeLayer.opacity * 100)}
            unit="%"
            size="sm"
            onPointerDown={() => {
              isDraggingOpacityRef.current = true;
            }}
            onChange={e => onUpdateLayer(activeLayer.id, { opacity: Number(e.target.value) / 100 }, null)}
            onPointerUp={() => {
              isDraggingOpacityRef.current = false;
              onCommitHistory?.('Cambiar Opacidad de Capa');
            }}
            onKeyUp={e => {
              if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) {
                onCommitHistory?.('Cambiar Opacidad de Capa');
              }
            }}
            className="w-full"
          />
          <span className="font-mono tabular-nums text-[11px] w-7 text-right text-neutral-300 shrink-0">
            {Math.round(activeLayer.opacity * 100)}%
          </span>
        </div>
      )}
    </div>
  );
};
