/**
 * Smart Snapping & Alignment Engine (Camaleón Studio)
 * Inspired by Photoshop's Smart Guides & Snapping architecture.
 * Provides real-time snapping to canvas bounds/center, other objects,
 * smart distribution (equal spacing), and grid lines.
 */

import { CompositionGuideType } from './compositionGuides';
import { GuideLine } from './guides';
export type { CompositionGuideType };

export interface SnapConfig {
  enabled: boolean;          // Master toggle for all snapping
  smartGuides: boolean;      // Show visual alignment lines & spacing indicators
  snapToCanvas: boolean;     // Canvas edges (0, W, H) and centers (W/2, H/2)
  snapToObjects: boolean;    // Other layers and vector objects (edges, centers)
  snapToGrid: boolean;       // Snap to document grid lines
  equalSpacing: boolean;     // Smart distribution: detect equal gap distances between items
  tolerance: number;         // Snapping threshold distance in document pixels (default: 8)
  gridSize: number;          // Grid cell size in px (default: 20)
  showGrid: boolean;         // Show visible grid overlay on the canvas
  compositionGuide: CompositionGuideType; // Selected composition guide grid overlay
  guideColor: string;        // Visual guide line color (Photoshop magenta default: '#ec4899')
  showGuides?: boolean;      // Show user-created ruler guides
  lockGuides?: boolean;      // Lock user-created ruler guides against dragging
  snapToGuides?: boolean;    // Snap move/scale to user ruler guides
  rulerGuideColor?: string;  // Color of user ruler guides (default '#22d3ee')
}

export const DEFAULT_SNAP_CONFIG: SnapConfig = {
  enabled: true,
  smartGuides: true,
  snapToCanvas: true,
  snapToObjects: true,
  snapToGrid: false,
  equalSpacing: true,
  tolerance: 8,
  gridSize: 20,
  showGrid: false,
  compositionGuide: 'none',
  guideColor: '#ec4899',
  showGuides: true,
  lockGuides: false,
  snapToGuides: true,
  rulerGuideColor: '#22d3ee',
};

const STORAGE_KEY_SNAP = 'camaleon_snap_config_v1';

export function loadStoredSnapConfig(): SnapConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_SNAP);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_SNAP_CONFIG, ...parsed };
    }
  } catch (err) {
    console.warn('Error loading snap config from localStorage:', err);
  }
  return DEFAULT_SNAP_CONFIG;
}

export function saveStoredSnapConfig(config: SnapConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY_SNAP, JSON.stringify(config));
  } catch (err) {
    console.warn('Error saving snap config to localStorage:', err);
  }
}

export interface SnapTargetRect {
  id: string;
  name?: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SmartGuideLine {
  id: string;
  orientation: 'vertical' | 'horizontal';
  position: number;          // X coordinate if vertical, Y coordinate if horizontal
  start: number;             // Coordinate start on cross-axis
  end: number;               // Coordinate end on cross-axis
  type: 'canvas' | 'object' | 'grid' | 'spacing' | 'guide';
  label?: string;            // e.g. "Centro Lienzo", "Alineado", "Centro"
}

export interface EqualSpacingBadge {
  id: string;
  orientation: 'horizontal' | 'vertical';
  x: number;
  y: number;
  width?: number;
  height?: number;
  distance: number;          // Distance in document pixels
  label: string;             // e.g. "24 px"
  startPos: number;          // Start coordinate along the gap
  endPos: number;            // End coordinate along the gap
  crossPos: number;          // Coordinate on cross axis (for bracket placement)
}

export interface SnapResult {
  x: number;                 // Snapped X position
  y: number;                 // Snapped Y position
  dx: number;                // Delta added to X
  dy: number;                // Delta added to Y
  snappedX: boolean;
  snappedY: boolean;
  guides: SmartGuideLine[];
  spacingBadges: EqualSpacingBadge[];
}

export interface ScaleSnapResult {
  x: number;
  y: number;
  width: number;
  height: number;
  guides: SmartGuideLine[];
}

/**
 * Computes move snapping for an active bounding box against canvas boundaries,
 * other objects, and equal spacing patterns.
 */
export function computeMoveSnap(
  activeRect: { x: number; y: number; width: number; height: number },
  otherTargets: SnapTargetRect[],
  canvasWidth: number,
  canvasHeight: number,
  config: SnapConfig,
  userGuides: GuideLine[] = []
): SnapResult {
  if (!config.enabled) {
    return {
      x: activeRect.x,
      y: activeRect.y,
      dx: 0,
      dy: 0,
      snappedX: false,
      snappedY: false,
      guides: [],
      spacingBadges: [],
    };
  }

  const tolerance = Math.max(1, config.tolerance);
  const activeLeft = activeRect.x;
  const activeCenterX = activeRect.x + activeRect.width / 2;
  const activeRight = activeRect.x + activeRect.width;

  const activeTop = activeRect.y;
  const activeCenterY = activeRect.y + activeRect.height / 2;
  const activeBottom = activeRect.y + activeRect.height;

  // --- EQUAL SPACING DETECTION (DISTRIBUCIÓN INTELIGENTE) ---
  let spacingSnapX: { deltaX: number; badges: EqualSpacingBadge[] } | null = null;
  let spacingSnapY: { deltaY: number; badges: EqualSpacingBadge[] } | null = null;

  if (config.equalSpacing && otherTargets.length >= 2) {
    // 1. Horizontal distribution
    const sortedH = [...otherTargets].sort((a, b) => a.x - b.x);
    for (let i = 0; i < sortedH.length - 1; i++) {
      const a = sortedH[i];
      const b = sortedH[i + 1];
      const gap = b.x - (a.x + a.width);

      if (gap > 4) {
        // Pattern A: Active is placed immediately to the right of B
        const targetLeftRight = b.x + b.width + gap;
        const diffRight = targetLeftRight - activeLeft;
        if (Math.abs(diffRight) <= tolerance) {
          const cross = Math.min(a.y + a.height / 2, b.y + b.height / 2);
          spacingSnapX = {
            deltaX: diffRight,
            badges: [
              {
                id: `gap_ab_${a.id}_${b.id}`,
                orientation: 'horizontal',
                x: a.x + a.width + gap / 2,
                y: cross,
                distance: Math.round(gap),
                label: `${Math.round(gap)} px`,
                startPos: a.x + a.width,
                endPos: b.x,
                crossPos: cross,
              },
              {
                id: `gap_b_active_${b.id}`,
                orientation: 'horizontal',
                x: b.x + b.width + gap / 2,
                y: cross,
                distance: Math.round(gap),
                label: `${Math.round(gap)} px`,
                startPos: b.x + b.width,
                endPos: b.x + b.width + gap,
                crossPos: cross,
              },
            ],
          };
          break;
        }

        // Pattern B: Active is placed immediately to the left of A
        const targetRightLeft = a.x - gap;
        const targetLeftLeft = targetRightLeft - activeRect.width;
        const diffLeft = targetLeftLeft - activeLeft;
        if (Math.abs(diffLeft) <= tolerance) {
          const cross = Math.min(a.y + a.height / 2, b.y + b.height / 2);
          spacingSnapX = {
            deltaX: diffLeft,
            badges: [
              {
                id: `gap_active_a_${a.id}`,
                orientation: 'horizontal',
                x: targetLeftLeft + activeRect.width + gap / 2,
                y: cross,
                distance: Math.round(gap),
                label: `${Math.round(gap)} px`,
                startPos: targetLeftLeft + activeRect.width,
                endPos: a.x,
                crossPos: cross,
              },
              {
                id: `gap_ab_${a.id}_${b.id}`,
                orientation: 'horizontal',
                x: a.x + a.width + gap / 2,
                y: cross,
                distance: Math.round(gap),
                label: `${Math.round(gap)} px`,
                startPos: a.x + a.width,
                endPos: b.x,
                crossPos: cross,
              },
            ],
          };
          break;
        }

        // Pattern C: Active is centered between A and B
        const totalSpan = b.x - (a.x + a.width);
        if (totalSpan > activeRect.width + 8) {
          const equalGap = (totalSpan - activeRect.width) / 2;
          const targetCenterLeft = a.x + a.width + equalGap;
          const diffCenter = targetCenterLeft - activeLeft;
          if (Math.abs(diffCenter) <= tolerance) {
            const cross = Math.min(a.y + a.height / 2, b.y + b.height / 2);
            spacingSnapX = {
              deltaX: diffCenter,
              badges: [
                {
                  id: `gap_a_act_${a.id}`,
                  orientation: 'horizontal',
                  x: a.x + a.width + equalGap / 2,
                  y: cross,
                  distance: Math.round(equalGap),
                  label: `${Math.round(equalGap)} px`,
                  startPos: a.x + a.width,
                  endPos: targetCenterLeft,
                  crossPos: cross,
                },
                {
                  id: `gap_act_b_${b.id}`,
                  orientation: 'horizontal',
                  x: targetCenterLeft + activeRect.width + equalGap / 2,
                  y: cross,
                  distance: Math.round(equalGap),
                  label: `${Math.round(equalGap)} px`,
                  startPos: targetCenterLeft + activeRect.width,
                  endPos: b.x,
                  crossPos: cross,
                },
              ],
            };
            break;
          }
        }
      }
    }

    // 2. Vertical distribution
    const sortedV = [...otherTargets].sort((a, b) => a.y - b.y);
    for (let i = 0; i < sortedV.length - 1; i++) {
      const a = sortedV[i];
      const b = sortedV[i + 1];
      const gap = b.y - (a.y + a.height);

      if (gap > 4) {
        // Pattern A: Active is placed immediately below B
        const targetTopBottom = b.y + b.height + gap;
        const diffBottom = targetTopBottom - activeTop;
        if (Math.abs(diffBottom) <= tolerance) {
          const cross = Math.min(a.x + a.width / 2, b.x + b.width / 2);
          spacingSnapY = {
            deltaY: diffBottom,
            badges: [
              {
                id: `gap_v_ab_${a.id}_${b.id}`,
                orientation: 'vertical',
                x: cross,
                y: a.y + a.height + gap / 2,
                distance: Math.round(gap),
                label: `${Math.round(gap)} px`,
                startPos: a.y + a.height,
                endPos: b.y,
                crossPos: cross,
              },
              {
                id: `gap_v_b_active_${b.id}`,
                orientation: 'vertical',
                x: cross,
                y: b.y + b.height + gap / 2,
                distance: Math.round(gap),
                label: `${Math.round(gap)} px`,
                startPos: b.y + b.height,
                endPos: b.y + b.height + gap,
                crossPos: cross,
              },
            ],
          };
          break;
        }

        // Pattern B: Active is placed immediately above A
        const targetBottomTop = a.y - gap;
        const targetTopTop = targetBottomTop - activeRect.height;
        const diffTop = targetTopTop - activeTop;
        if (Math.abs(diffTop) <= tolerance) {
          const cross = Math.min(a.x + a.width / 2, b.x + b.width / 2);
          spacingSnapY = {
            deltaY: diffTop,
            badges: [
              {
                id: `gap_v_active_a_${a.id}`,
                orientation: 'vertical',
                x: cross,
                y: targetTopTop + activeRect.height + gap / 2,
                distance: Math.round(gap),
                label: `${Math.round(gap)} px`,
                startPos: targetTopTop + activeRect.height,
                endPos: a.y,
                crossPos: cross,
              },
              {
                id: `gap_v_ab_${a.id}_${b.id}`,
                orientation: 'vertical',
                x: cross,
                y: a.y + a.height + gap / 2,
                distance: Math.round(gap),
                label: `${Math.round(gap)} px`,
                startPos: a.y + a.height,
                endPos: b.y,
                crossPos: cross,
              },
            ],
          };
          break;
        }

        // Pattern C: Active centered vertically between A and B
        const totalSpan = b.y - (a.y + a.height);
        if (totalSpan > activeRect.height + 8) {
          const equalGap = (totalSpan - activeRect.height) / 2;
          const targetCenterTop = a.y + a.height + equalGap;
          const diffCenter = targetCenterTop - activeTop;
          if (Math.abs(diffCenter) <= tolerance) {
            const cross = Math.min(a.x + a.width / 2, b.x + b.width / 2);
            spacingSnapY = {
              deltaY: diffCenter,
              badges: [
                {
                  id: `gap_v_a_act_${a.id}`,
                  orientation: 'vertical',
                  x: cross,
                  y: a.y + a.height + equalGap / 2,
                  distance: Math.round(equalGap),
                  label: `${Math.round(equalGap)} px`,
                  startPos: a.y + a.height,
                  endPos: targetCenterTop,
                  crossPos: cross,
                },
                {
                  id: `gap_v_act_b_${b.id}`,
                  orientation: 'vertical',
                  x: cross,
                  y: targetCenterTop + activeRect.height + equalGap / 2,
                  distance: Math.round(equalGap),
                  label: `${Math.round(equalGap)} px`,
                  startPos: targetCenterTop + activeRect.height,
                  endPos: b.y,
                  crossPos: cross,
                },
              ],
            };
            break;
          }
        }
      }
    }
  }

  // --- STANDARD EDGE & CENTER SNAPPING ---
  interface SnapMatchX {
    diff: number;
    absDiff: number;
    guideX: number;
    guideStart: number;
    guideEnd: number;
    type: 'canvas' | 'object' | 'grid' | 'guide';
    label?: string;
  }

  interface SnapMatchY {
    diff: number;
    absDiff: number;
    guideY: number;
    guideStart: number;
    guideEnd: number;
    type: 'canvas' | 'object' | 'grid' | 'guide';
    label?: string;
  }

  const matchesX: SnapMatchX[] = [];
  const matchesY: SnapMatchY[] = [];

  // 0. User Ruler Guides
  if (config.showGuides !== false && config.snapToGuides !== false && userGuides.length > 0) {
    for (const g of userGuides) {
      if (g.orientation === 'vertical') {
        for (const activePos of [activeLeft, activeCenterX, activeRight]) {
          const diff = g.position - activePos;
          const absDiff = Math.abs(diff);
          if (absDiff <= tolerance) {
            matchesX.push({
              diff,
              absDiff,
              guideX: g.position,
              guideStart: Math.min(0, activeTop - 20),
              guideEnd: Math.max(canvasHeight, activeBottom + 20),
              type: 'guide',
              label: `Guía V: ${Math.round(g.position)}px`,
            });
          }
        }
      } else {
        for (const activePos of [activeTop, activeCenterY, activeBottom]) {
          const diff = g.position - activePos;
          const absDiff = Math.abs(diff);
          if (absDiff <= tolerance) {
            matchesY.push({
              diff,
              absDiff,
              guideY: g.position,
              guideStart: Math.min(0, activeLeft - 20),
              guideEnd: Math.max(canvasWidth, activeRight + 20),
              type: 'guide',
              label: `Guía H: ${Math.round(g.position)}px`,
            });
          }
        }
      }
    }
  }

  // 1. Canvas References (Edges and Center)
  if (config.snapToCanvas) {
    const canvasRefLinesX: Array<{ pos: number; label: string }> = [
      { pos: 0, label: 'Borde Izquierdo Lienzo' },
      { pos: Math.round(canvasWidth / 2), label: 'Centro Lienzo' },
      { pos: canvasWidth, label: 'Borde Derecho Lienzo' },
    ];

    for (const ref of canvasRefLinesX) {
      for (const [activePos, _ptLabel] of [
        [activeLeft, 'Izquierda'],
        [activeCenterX, 'Centro'],
        [activeRight, 'Derecha'],
      ] as const) {
        const diff = ref.pos - activePos;
        const absDiff = Math.abs(diff);
        if (absDiff <= tolerance) {
          matchesX.push({
            diff,
            absDiff,
            guideX: ref.pos,
            guideStart: Math.min(0, activeTop - 20),
            guideEnd: Math.max(canvasHeight, activeBottom + 20),
            type: 'canvas',
            label: ref.label,
          });
        }
      }
    }

    const canvasRefLinesY: Array<{ pos: number; label: string }> = [
      { pos: 0, label: 'Borde Superior Lienzo' },
      { pos: Math.round(canvasHeight / 2), label: 'Centro Lienzo' },
      { pos: canvasHeight, label: 'Borde Inferior Lienzo' },
    ];

    for (const ref of canvasRefLinesY) {
      for (const [activePos, _ptLabel] of [
        [activeTop, 'Superior'],
        [activeCenterY, 'Centro'],
        [activeBottom, 'Inferior'],
      ] as const) {
        const diff = ref.pos - activePos;
        const absDiff = Math.abs(diff);
        if (absDiff <= tolerance) {
          matchesY.push({
            diff,
            absDiff,
            guideY: ref.pos,
            guideStart: Math.min(0, activeLeft - 20),
            guideEnd: Math.max(canvasWidth, activeRight + 20),
            type: 'canvas',
            label: ref.label,
          });
        }
      }
    }
  }

  // 2. Objects References (Edges and Centers)
  if (config.snapToObjects && otherTargets.length > 0) {
    for (const tgt of otherTargets) {
      const tgtLeft = tgt.x;
      const tgtCenterX = tgt.x + tgt.width / 2;
      const tgtRight = tgt.x + tgt.width;

      const tgtTop = tgt.y;
      const tgtCenterY = tgt.y + tgt.height / 2;
      const tgtBottom = tgt.y + tgt.height;

      // X lines from target
      const targetLinesX: Array<{ pos: number; label: string }> = [
        { pos: tgtLeft, label: 'Alineado Izquierda' },
        { pos: tgtCenterX, label: 'Alineado Centro' },
        { pos: tgtRight, label: 'Alineado Derecha' },
      ];

      for (const ref of targetLinesX) {
        for (const [activePos, _ptLabel] of [
          [activeLeft, 'Izquierda'],
          [activeCenterX, 'Centro'],
          [activeRight, 'Derecha'],
        ] as const) {
          const diff = ref.pos - activePos;
          const absDiff = Math.abs(diff);
          if (absDiff <= tolerance) {
            const minY = Math.min(activeTop, tgtTop) - 10;
            const maxY = Math.max(activeBottom, tgtBottom) + 10;
            matchesX.push({
              diff,
              absDiff,
              guideX: ref.pos,
              guideStart: minY,
              guideEnd: maxY,
              type: 'object',
              label: `${ref.label} (${tgt.name || 'Objeto'})`,
            });
          }
        }
      }

      // Y lines from target
      const targetLinesY: Array<{ pos: number; label: string }> = [
        { pos: tgtTop, label: 'Alineado Superior' },
        { pos: tgtCenterY, label: 'Alineado Centro' },
        { pos: tgtBottom, label: 'Alineado Inferior' },
      ];

      for (const ref of targetLinesY) {
        for (const [activePos, _ptLabel] of [
          [activeTop, 'Superior'],
          [activeCenterY, 'Centro'],
          [activeBottom, 'Inferior'],
        ] as const) {
          const diff = ref.pos - activePos;
          const absDiff = Math.abs(diff);
          if (absDiff <= tolerance) {
            const minX = Math.min(activeLeft, tgtLeft) - 10;
            const maxX = Math.max(activeRight, tgtRight) + 10;
            matchesY.push({
              diff,
              absDiff,
              guideY: ref.pos,
              guideStart: minX,
              guideEnd: maxX,
              type: 'object',
              label: `${ref.label} (${tgt.name || 'Objeto'})`,
            });
          }
        }
      }
    }
  }

  // 3. Grid References
  if (config.snapToGrid && config.gridSize > 0) {
    const g = config.gridSize;
    // Check nearest grid line to activeLeft, activeCenterX, activeRight
    for (const activePos of [activeLeft, activeCenterX, activeRight]) {
      const nearest = Math.round(activePos / g) * g;
      const diff = nearest - activePos;
      const absDiff = Math.abs(diff);
      if (absDiff <= tolerance) {
        matchesX.push({
          diff,
          absDiff,
          guideX: nearest,
          guideStart: 0,
          guideEnd: canvasHeight,
          type: 'grid',
          label: `Cuadrícula X: ${nearest}px`,
        });
      }
    }

    for (const activePos of [activeTop, activeCenterY, activeBottom]) {
      const nearest = Math.round(activePos / g) * g;
      const diff = nearest - activePos;
      const absDiff = Math.abs(diff);
      if (absDiff <= tolerance) {
        matchesY.push({
          diff,
          absDiff,
          guideY: nearest,
          guideStart: 0,
          guideEnd: canvasWidth,
          type: 'grid',
          label: `Cuadrícula Y: ${nearest}px`,
        });
      }
    }
  }

  // Determine final best delta X
  let deltaX = 0;
  let snappedX = false;
  const guides: SmartGuideLine[] = [];
  const spacingBadges: EqualSpacingBadge[] = [];

  if (spacingSnapX) {
    deltaX = spacingSnapX.deltaX;
    snappedX = true;
    if (config.smartGuides) {
      spacingBadges.push(...spacingSnapX.badges);
    }
  } else if (matchesX.length > 0) {
    matchesX.sort((a, b) => a.absDiff - b.absDiff);
    const best = matchesX[0];
    deltaX = best.diff;
    snappedX = true;

    if (config.smartGuides) {
      // Collect all lines that share this best snap line
      const bestMatches = matchesX.filter(m => Math.abs(m.diff - best.diff) < 0.1);
      const minStart = Math.min(...bestMatches.map(m => m.guideStart));
      const maxEnd = Math.max(...bestMatches.map(m => m.guideEnd));

      guides.push({
        id: `guide_v_${best.guideX}`,
        orientation: 'vertical',
        position: best.guideX,
        start: minStart,
        end: maxEnd,
        type: best.type,
        label: best.label,
      });
    }
  }

  // Determine final best delta Y
  let deltaY = 0;
  let snappedY = false;

  if (spacingSnapY) {
    deltaY = spacingSnapY.deltaY;
    snappedY = true;
    if (config.smartGuides) {
      spacingBadges.push(...spacingSnapY.badges);
    }
  } else if (matchesY.length > 0) {
    matchesY.sort((a, b) => a.absDiff - b.absDiff);
    const best = matchesY[0];
    deltaY = best.diff;
    snappedY = true;

    if (config.smartGuides) {
      const bestMatches = matchesY.filter(m => Math.abs(m.diff - best.diff) < 0.1);
      const minStart = Math.min(...bestMatches.map(m => m.guideStart));
      const maxEnd = Math.max(...bestMatches.map(m => m.guideEnd));

      guides.push({
        id: `guide_h_${best.guideY}`,
        orientation: 'horizontal',
        position: best.guideY,
        start: minStart,
        end: maxEnd,
        type: best.type,
        label: best.label,
      });
    }
  }

  return {
    x: Math.round(activeRect.x + deltaX),
    y: Math.round(activeRect.y + deltaY),
    dx: deltaX,
    dy: deltaY,
    snappedX,
    snappedY,
    guides,
    spacingBadges,
  };
}

/**
 * Computes snap adjustments during scaling transformations
 */
export function computeScaleSnap(
  box: { x: number; y: number; width: number; height: number },
  handle: string,
  otherTargets: SnapTargetRect[],
  canvasWidth: number,
  canvasHeight: number,
  config: SnapConfig,
  isShift: boolean,
  isAlt: boolean,
  userGuides: GuideLine[] = [],
  explicitAspectRatio?: number
): ScaleSnapResult {
  if (!config.enabled) {
    return {
      x: box.x,
      y: box.y,
      width: box.width,
      height: box.height,
      guides: [],
    };
  }

  const tolerance = Math.max(1, config.tolerance);
  const isCorner = ['nw', 'ne', 'se', 'sw'].includes(handle);
  const isProportional = (isCorner && (isShift || isAlt)) || (!isCorner && isShift);
  const targetAspect =
    explicitAspectRatio && Number.isFinite(explicitAspectRatio) && explicitAspectRatio > 0
      ? explicitAspectRatio
      : box.width / Math.max(1, box.height);

  const origLeft = box.x;
  const origTop = box.y;
  const origRight = box.x + box.width;
  const origBottom = box.y + box.height;
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;

  // Build target X and Y reference lines
  const refX: Array<{ pos: number; label: string; type: 'canvas' | 'object' | 'grid' | 'guide' }> = [];
  const refY: Array<{ pos: number; label: string; type: 'canvas' | 'object' | 'grid' | 'guide' }> = [];

  if (config.showGuides !== false && config.snapToGuides !== false && userGuides.length > 0) {
    for (const g of userGuides) {
      if (g.orientation === 'vertical') {
        refX.push({ pos: g.position, label: `Guía V: ${Math.round(g.position)}px`, type: 'guide' });
      } else {
        refY.push({ pos: g.position, label: `Guía H: ${Math.round(g.position)}px`, type: 'guide' });
      }
    }
  }

  if (config.snapToCanvas) {
    refX.push(
      { pos: 0, label: 'Borde Izquierdo', type: 'canvas' },
      { pos: Math.round(canvasWidth / 2), label: 'Centro', type: 'canvas' },
      { pos: canvasWidth, label: 'Borde Derecho', type: 'canvas' }
    );
    refY.push(
      { pos: 0, label: 'Borde Superior', type: 'canvas' },
      { pos: Math.round(canvasHeight / 2), label: 'Centro', type: 'canvas' },
      { pos: canvasHeight, label: 'Borde Inferior', type: 'canvas' }
    );
  }

  if (config.snapToObjects) {
    for (const t of otherTargets) {
      refX.push(
        { pos: t.x, label: 'Alineado Izquierda', type: 'object' },
        { pos: t.x + t.width / 2, label: 'Alineado Centro', type: 'object' },
        { pos: t.x + t.width, label: 'Alineado Derecha', type: 'object' }
      );
      refY.push(
        { pos: t.y, label: 'Alineado Superior', type: 'object' },
        { pos: t.y + t.height / 2, label: 'Alineado Centro', type: 'object' },
        { pos: t.y + t.height, label: 'Alineado Inferior', type: 'object' }
      );
    }
  }

  if (config.snapToGrid && config.gridSize > 0) {
    const g = config.gridSize;
    if (['e', 'ne', 'se'].includes(handle)) {
      const rX = Math.round((box.x + box.width) / g) * g;
      refX.push({ pos: rX, label: 'Cuadrícula', type: 'grid' });
    } else if (['w', 'nw', 'sw'].includes(handle)) {
      const lX = Math.round(box.x / g) * g;
      refX.push({ pos: lX, label: 'Cuadrícula', type: 'grid' });
    }
    if (['s', 'se', 'sw'].includes(handle)) {
      const bY = Math.round((box.y + box.height) / g) * g;
      refY.push({ pos: bY, label: 'Cuadrícula', type: 'grid' });
    } else if (['n', 'ne', 'nw'].includes(handle)) {
      const tY = Math.round(box.y / g) * g;
      refY.push({ pos: tY, label: 'Cuadrícula', type: 'grid' });
    }
  }

  type AxisSnapCandidate = {
    diff: number;
    absDiff: number;
    x: number;
    y: number;
    width: number;
    height: number;
    guide: SmartGuideLine;
  };

  let xSnap: AxisSnapCandidate | null = null;
  let ySnap: AxisSnapCandidate | null = null;

  const findBestXSnap = (
    edgePos: number,
    buildBox: (diff: number, ref: (typeof refX)[0]) => { x: number; width: number } | null,
    idPrefix: string
  ): AxisSnapCandidate | null => {
    let bestDiff: number | null = null;
    let bestRef: (typeof refX)[0] | null = null;
    for (const r of refX) {
      const diff = r.pos - edgePos;
      if (Math.abs(diff) <= tolerance) {
        if (bestDiff === null || Math.abs(diff) < Math.abs(bestDiff)) {
          bestDiff = diff;
          bestRef = r;
        }
      }
    }
    if (bestDiff === null || !bestRef) return null;
    const built = buildBox(bestDiff, bestRef);
    if (!built) return null;
    return {
      diff: bestDiff,
      absDiff: Math.abs(bestDiff),
      x: built.x,
      y: box.y,
      width: built.width,
      height: box.height,
      guide: {
        id: `${idPrefix}_${bestRef.pos}`,
        orientation: 'vertical',
        position: bestRef.pos,
        start: Math.min(0, box.y - 20),
        end: Math.max(canvasHeight, box.y + box.height + 20),
        type: bestRef.type,
        label: bestRef.label,
      },
    };
  };

  const findBestYSnap = (
    edgePos: number,
    buildBox: (diff: number, ref: (typeof refY)[0]) => { y: number; height: number } | null,
    idPrefix: string
  ): AxisSnapCandidate | null => {
    let bestDiff: number | null = null;
    let bestRef: (typeof refY)[0] | null = null;
    for (const r of refY) {
      const diff = r.pos - edgePos;
      if (Math.abs(diff) <= tolerance) {
        if (bestDiff === null || Math.abs(diff) < Math.abs(bestDiff)) {
          bestDiff = diff;
          bestRef = r;
        }
      }
    }
    if (bestDiff === null || !bestRef) return null;
    const built = buildBox(bestDiff, bestRef);
    if (!built) return null;
    return {
      diff: bestDiff,
      absDiff: Math.abs(bestDiff),
      x: box.x,
      y: built.y,
      width: box.width,
      height: built.height,
      guide: {
        id: `${idPrefix}_${bestRef.pos}`,
        orientation: 'horizontal',
        position: bestRef.pos,
        start: Math.min(0, box.x - 20),
        end: Math.max(canvasWidth, box.x + box.width + 20),
        type: bestRef.type,
        label: bestRef.label,
      },
    };
  };

  if (isAlt) {
    // Symmetric center-anchored snapping on active handle edges
    if (['e', 'ne', 'se'].includes(handle)) {
      xSnap = findBestXSnap(
        origRight,
        (_diff, ref) => {
          const halfW = ref.pos - cx;
          if (halfW < 5) return null;
          return { x: cx - halfW, width: halfW * 2 };
        },
        'scale_guide_r'
      );
    } else if (['w', 'nw', 'sw'].includes(handle)) {
      xSnap = findBestXSnap(
        origLeft,
        (_diff, ref) => {
          const halfW = cx - ref.pos;
          if (halfW < 5) return null;
          return { x: cx - halfW, width: halfW * 2 };
        },
        'scale_guide_l'
      );
    }

    if (['s', 'se', 'sw'].includes(handle)) {
      ySnap = findBestYSnap(
        origBottom,
        (_diff, ref) => {
          const halfH = ref.pos - cy;
          if (halfH < 5) return null;
          return { y: cy - halfH, height: halfH * 2 };
        },
        'scale_guide_b'
      );
    } else if (['n', 'ne', 'nw'].includes(handle)) {
      ySnap = findBestYSnap(
        origTop,
        (_diff, ref) => {
          const halfH = cy - ref.pos;
          if (halfH < 5) return null;
          return { y: cy - halfH, height: halfH * 2 };
        },
        'scale_guide_t'
      );
    }
  } else {
    if (['e', 'ne', 'se'].includes(handle)) {
      xSnap = findBestXSnap(
        origRight,
        diff => ({ x: box.x, width: Math.max(10, box.width + diff) }),
        'scale_guide_r'
      );
    } else if (['w', 'nw', 'sw'].includes(handle)) {
      xSnap = findBestXSnap(
        origLeft,
        diff => {
          const newW = Math.max(10, box.width - diff);
          return { x: origRight - newW, width: newW };
        },
        'scale_guide_l'
      );
    }

    if (['s', 'se', 'sw'].includes(handle)) {
      ySnap = findBestYSnap(
        origBottom,
        diff => ({ y: box.y, height: Math.max(10, box.height + diff) }),
        'scale_guide_b'
      );
    } else if (['n', 'ne', 'nw'].includes(handle)) {
      ySnap = findBestYSnap(
        origTop,
        diff => {
          const newH = Math.max(10, box.height - diff);
          return { y: origBottom - newH, height: newH };
        },
        'scale_guide_t'
      );
    }
  }

  let nextX = box.x;
  let nextY = box.y;
  let nextW = box.width;
  let nextH = box.height;
  const guides: SmartGuideLine[] = [];

  if (!isProportional) {
    if (xSnap) {
      nextX = xSnap.x;
      nextW = xSnap.width;
      if (config.smartGuides) guides.push(xSnap.guide);
    }
    if (ySnap) {
      nextY = ySnap.y;
      nextH = ySnap.height;
      if (config.smartGuides) guides.push(ySnap.guide);
    }
  } else {
    // Proportional scaling: a snap on one axis MUST uniformly scale the paired axis
    // while keeping the opposite corner/edge (or center for Alt) strictly anchored.
    const driveFromWidth = (snappedW: number, snappedX: number) => {
      nextW = Math.max(10, snappedW);
      nextH = Math.max(10, nextW / targetAspect);
      if (isAlt) {
        nextX = cx - nextW / 2;
        nextY = cy - nextH / 2;
      } else {
        nextX = snappedX;
        if (handle === 'nw' || handle === 'ne') {
          nextY = origBottom - nextH;
        } else if (handle === 'e' || handle === 'w') {
          nextY = cy - nextH / 2;
        } else {
          nextY = origTop;
        }
      }
    };

    const driveFromHeight = (snappedH: number, snappedY: number) => {
      nextH = Math.max(10, snappedH);
      nextW = Math.max(10, nextH * targetAspect);
      if (isAlt) {
        nextX = cx - nextW / 2;
        nextY = cy - nextH / 2;
      } else {
        nextY = snappedY;
        if (handle === 'nw' || handle === 'sw') {
          nextX = origRight - nextW;
        } else if (handle === 'n' || handle === 's') {
          nextX = cx - nextW / 2;
        } else {
          nextX = origLeft;
        }
      }
    };

    if (handle === 'e' || handle === 'w') {
      if (xSnap) {
        driveFromWidth(xSnap.width, xSnap.x);
        if (config.smartGuides) guides.push(xSnap.guide);
      } else {
        driveFromWidth(box.width, box.x);
      }
    } else if (handle === 'n' || handle === 's') {
      if (ySnap) {
        driveFromHeight(ySnap.height, ySnap.y);
        if (config.smartGuides) guides.push(ySnap.guide);
      } else {
        driveFromHeight(box.height, box.y);
      }
    } else if (xSnap && ySnap) {
      if (xSnap.absDiff <= ySnap.absDiff) {
        driveFromWidth(xSnap.width, xSnap.x);
      } else {
        driveFromHeight(ySnap.height, ySnap.y);
      }
      if (config.smartGuides) {
        const finalLeft = Math.round(nextX);
        const finalRight = Math.round(nextX + nextW);
        const finalTop = Math.round(nextY);
        const finalBottom = Math.round(nextY + nextH);
        const xGuideMatch =
          Math.abs((['e', 'ne', 'se'].includes(handle) ? finalRight : finalLeft) - xSnap.guide.position) <= 1.5;
        const yGuideMatch =
          Math.abs((['s', 'se', 'sw'].includes(handle) ? finalBottom : finalTop) - ySnap.guide.position) <= 1.5;
        if (xGuideMatch) guides.push(xSnap.guide);
        if (yGuideMatch) guides.push(ySnap.guide);
      }
    } else if (xSnap) {
      driveFromWidth(xSnap.width, xSnap.x);
      if (config.smartGuides) guides.push(xSnap.guide);
    } else if (ySnap) {
      driveFromHeight(ySnap.height, ySnap.y);
      if (config.smartGuides) guides.push(ySnap.guide);
    } else {
      // No snap fired, still keep exact aspect ratio anchored cleanly
      const changeW = Math.abs(box.width / Math.max(1, targetAspect) - box.height);
      if (changeW > 0.5) {
        driveFromWidth(box.width, box.x);
      }
    }
  }

  return {
    x: Math.round(nextX),
    y: Math.round(nextY),
    width: Math.max(10, Math.round(nextW)),
    height: Math.max(10, Math.round(nextH)),
    guides,
  };
}
