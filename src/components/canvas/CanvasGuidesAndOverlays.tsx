import React from 'react';
import { Sparkles, X } from 'lucide-react';
import { useI18n } from '../../i18n/useI18n';
import {
  BezierPoint,
  DocumentSettings,
  Layer,
  MirrorConfig,
  Point,
  ShapeType,
  ToolType,
  VectorObject,
} from '../../types/editor';
import { DetectedObjectBox } from '../../ai/aiGeometry';
import { GeneralPreferences, ThemeConfig } from '../../constants/theme';
import { EqualSpacingBadge, SmartGuideLine, SnapConfig } from '../../utils/snapping';
import { bezierPointsToPathString } from '../../utils/vector';
import { computeCurvatureBezierPoints, CurvatureDraftPoint } from '../../utils/penGeometry';
import { isPenTool } from '../../constants/shortcuts';
import { CompositionGuideGeometry } from '../../utils/compositionGuides';
import { formatGuideCoordinate, GuideLine } from '../../utils/guides';
import { normalizeFontWeight } from '../../utils/fonts';
import { ToolSettings } from '../ToolOptionsBar';
import {
  buildShapeSvgPath,
  getShapeCornerHandles,
  ShapeCornerHandle,
  supportsCornerRounding,
} from '../../utils/shapeGeometry';
import {
  getVisualLayersTopToBottom,
  isLayerOrParentHiddenDeep,
  isLayerOrParentLocked,
} from '../../utils/layerHitTest';
import {
  AiBoxPreviewState,
  GuideDragState,
  MagneticLassoState,
  MarqueePreviewState,
  PolyLassoState,
} from './types';

export interface CanvasGuidesAndOverlaysProps {
  document: DocumentSettings;
  layers: Layer[];
  activeLayer?: Layer;
  activeTool: ToolType;
  onSelectTool?: (tool: ToolType) => void;
  activeShape: ShapeType;
  toolSettings?: ToolSettings;
  zoom?: number;
  uiInvScale: number;
  accent: string;
  snapConfig?: SnapConfig;
  compositionGuideGeo: CompositionGuideGeometry;
  generalPreferences?: GeneralPreferences;
  themeConfig?: ThemeConfig;
  mirror: MirrorConfig;
  isLayerOrParentHidden: (l?: Layer | null) => boolean;
  editingTextId: string | null;
  setEditingTextId: (id: string | null) => void;
  editingContent: string;
  setEditingContent: (val: string) => void;
  inlineTextareaRef: React.RefObject<HTMLTextAreaElement | null>;
  onSelectLayer?: (
    id: string | null,
    options?: { ctrlKey?: boolean; shiftKey?: boolean; fromCanvas?: boolean }
  ) => void;
  onSelectVectorObject: (id: string | null) => void;
  onUpdateVectorObject: (
    layerId: string,
    objId: string,
    updates: Partial<VectorObject>,
    actionName?: string | null
  ) => void;
  onCommitInlineTextEdit?: () => void;
  onCommitHistory?: (actionName: string) => void;
  shapeStart: { x: number; y: number } | null;
  shapeCurrent: { x: number; y: number } | null;
  penPoints: BezierPoint[];
  penHoverDocPt?: Point | null;
  curvatureDraftPoints?: CurvatureDraftPoint[];
  freeformRawPoints?: Point[];
  penSegmentHover?: {
    layerId: string;
    objId: string;
    segmentIndex: number;
    t: number;
    point: Point;
  } | null;
  penAnchorHover?: {
    layerId: string;
    objId: string;
    pointIndex: number;
    point: Point;
  } | null;
  cornerHandlesWrapperRef?: React.RefObject<HTMLDivElement | null>;
  lassoPreviewPoints: Point[] | null;
  polyLassoState: PolyLassoState | null;
  polyHoverPt: Point | null;
  aiBoxPreview: AiBoxPreviewState | null;
  marqueePreview: MarqueePreviewState | null;
  detectedObjects: DetectedObjectBox[];
  onAiSelectDetectedBox?: (obj: DetectedObjectBox) => void;
  magneticState: MagneticLassoState | null;
  magneticPreviewSeg: Point[] | null;
  selectedObject: VectorObject | null;
  selectedPointIndex: number | null;
  setSelectedPointIndex: (idx: number | null) => void;
  setDraggingPointTarget: (
    target: { pointIdx: number; part: 'anchor' | 'handleIn' | 'handleOut' } | null
  ) => void;
  panRef: React.MutableRefObject<{ x: number; y: number }>;
  startPanRef: React.MutableRefObject<{ x: number; y: number }>;
  setIsPanning: (val: boolean) => void;
  activeSnapGuides: SmartGuideLine[];
  activeSpacingBadges: EqualSpacingBadge[];
  setIsDraggingMirrorAxis: (val: boolean) => void;
  guideDrag?: GuideDragState | null;
  textBoxDrag?: { x: number; y: number; width: number; height: number } | null;
  cloneSourceAnchor?: { docX: number; docY: number } | null;
  onStartGuideDrag?: (guide: GuideLine, e: React.PointerEvent) => void;
  onRemoveGuide?: (guideId: string) => void;
  cornerRadiusDrag?: {
    layerId: string;
    objId: string;
    handle: ShapeCornerHandle;
    currentRadius: number;
    isSingleCorner?: boolean;
  } | null;
  onStartCornerRadiusDrag?: (
    layerId: string,
    obj: VectorObject,
    handle: ShapeCornerHandle,
    e: React.PointerEvent
  ) => void;
}

export const CanvasGuidesAndOverlays: React.FC<CanvasGuidesAndOverlaysProps> = React.memo(({
  document,
  layers,
  activeLayer,
  activeTool,
  onSelectTool,
  activeShape,
  toolSettings,
  zoom = 1,
  uiInvScale,
  accent,
  snapConfig,
  compositionGuideGeo,
  generalPreferences,
  themeConfig,
  mirror,
  isLayerOrParentHidden,
  editingTextId,
  setEditingTextId,
  editingContent,
  setEditingContent,
  inlineTextareaRef,
  onSelectLayer,
  onSelectVectorObject,
  onUpdateVectorObject,
  onCommitInlineTextEdit,
  onCommitHistory,
  shapeStart,
  shapeCurrent,
  penPoints,
  penHoverDocPt = null,
  curvatureDraftPoints = [],
  freeformRawPoints = [],
  penSegmentHover = null,
  penAnchorHover = null,
  cornerHandlesWrapperRef,
  lassoPreviewPoints,
  polyLassoState,
  polyHoverPt,
  aiBoxPreview,
  marqueePreview,
  detectedObjects,
  onAiSelectDetectedBox,
  magneticState,
  magneticPreviewSeg,
  selectedObject,
  selectedPointIndex,
  setSelectedPointIndex,
  setDraggingPointTarget,
  panRef,
  startPanRef,
  setIsPanning,
  activeSnapGuides,
  activeSpacingBadges,
  setIsDraggingMirrorAxis,
  guideDrag,
  textBoxDrag,
  cloneSourceAnchor,
  onStartGuideDrag,
  onRemoveGuide,
  cornerRadiusDrag,
  onStartCornerRadiusDrag,
}) => {
  const { tr } = useI18n();
  return (
    <>
      {/* Pixel Grid Overlay (dual-contrast hairlines for light & dark canvases) */}
      {snapConfig?.showGrid && (
        <div
          data-testid="canvas-pixel-grid"
          className="absolute inset-0 pointer-events-none z-10"
          style={{
            backgroundImage: `
              linear-gradient(to right, rgba(15, 23, 42, 0.22) 1px, transparent 1px),
              linear-gradient(to bottom, rgba(15, 23, 42, 0.22) 1px, transparent 1px),
              linear-gradient(to right, rgba(255, 255, 255, 0.32) 1px, transparent 1px),
              linear-gradient(to bottom, rgba(255, 255, 255, 0.32) 1px, transparent 1px)
            `,
            backgroundSize: `${snapConfig.gridSize}px ${snapConfig.gridSize}px`,
            backgroundPosition: '0 0, 0 0, 1px 1px, 1px 1px',
          }}
        />
      )}

      {/* Responsive Composition Guides Overlay */}
      {compositionGuideGeo.type !== 'none' && (
        <svg
          data-testid="composition-guide-overlay"
          data-guide-type={compositionGuideGeo.type}
          viewBox={`0 0 ${document.width} ${document.height}`}
          className="absolute inset-0 w-full h-full pointer-events-none z-[12] overflow-visible"
        >
          {compositionGuideGeo.rects.map((r, i) => (
            <rect
              key={`gr_bg_${i}`}
              x={r.x}
              y={r.y}
              width={r.width}
              height={r.height}
              fill="none"
              stroke="rgba(0, 0, 0, 0.42)"
              strokeWidth={2.4}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {compositionGuideGeo.segments.map((s, i) => (
            <line
              key={`gs_bg_${i}`}
              x1={s.x1}
              y1={s.y1}
              x2={s.x2}
              y2={s.y2}
              stroke="rgba(0, 0, 0, 0.42)"
              strokeWidth={2.5}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {compositionGuideGeo.pathD && (
            <path
              d={compositionGuideGeo.pathD}
              fill="none"
              stroke="rgba(0, 0, 0, 0.45)"
              strokeWidth={2.8}
              vectorEffect="non-scaling-stroke"
            />
          )}

          {compositionGuideGeo.rects.map((r, i) => (
            <rect
              key={`gr_fg_${i}`}
              x={r.x}
              y={r.y}
              width={r.width}
              height={r.height}
              fill="none"
              stroke="rgba(56, 189, 248, 0.72)"
              strokeWidth={1.1}
              strokeDasharray="4,3"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {compositionGuideGeo.segments.map((s, i) => (
            <line
              key={`gs_fg_${i}`}
              x1={s.x1}
              y1={s.y1}
              x2={s.x2}
              y2={s.y2}
              stroke={s.variant === 'secondary' ? 'rgba(250, 204, 21, 0.82)' : accent}
              strokeWidth={s.variant === 'secondary' ? 1.1 : 1.35}
              strokeDasharray={s.variant === 'secondary' ? '5,3' : undefined}
              vectorEffect="non-scaling-stroke"
            />
          ))}
          {compositionGuideGeo.pathD && (
            <path
              d={compositionGuideGeo.pathD}
              fill="none"
              stroke={accent}
              strokeWidth={1.65}
              vectorEffect="non-scaling-stroke"
            />
          )}
          {compositionGuideGeo.points.map((pt, i) => (
            <g key={`gp_${i}`} transform={`translate(${pt.x}, ${pt.y}) scale(${uiInvScale})`}>
              <circle r={4.5} fill="rgba(0,0,0,0.65)" />
              <circle r={2.8} fill={accent} stroke="#ffffff" strokeWidth={1} />
            </g>
          ))}
        </svg>
      )}

      {/* Transparent Interactive Text Hit Targets */}
      {(activeTool === 'select' || activeTool === 'text') &&
        layers.some(
          l =>
            l.visible &&
            !l.locked &&
            (l.opacity ?? 1) > 0 &&
            l.objects?.some(o => o.type === 'text')
        ) && (
          <div className="absolute inset-0 pointer-events-none z-10">
            {[...getVisualLayersTopToBottom(layers)].reverse().map(layer => {
              if (
                layer.type === 'group' ||
                (layer.opacity ?? 1) <= 0 ||
                isLayerOrParentLocked(layers, layer) ||
                isLayerOrParentHiddenDeep(layers, layer) ||
                isLayerOrParentHidden(layer) ||
                !layer.objects
              ) {
                return null;
              }
              return layer.objects
                .filter(o => o.type === 'text' && editingTextId !== o.id)
                .map(obj => (
                  <div
                    key={obj.id}
                    onPointerDown={e => {
                      if (activeTool === 'text' && e.button === 0 && !e.shiftKey) {
                        e.stopPropagation();
                        onSelectLayer?.(layer.id, { fromCanvas: true });
                        onSelectVectorObject(obj.id);
                        setEditingTextId(obj.id);
                        setEditingContent(obj.text || '');
                      }
                    }}
                    onDoubleClick={e => {
                      e.stopPropagation();
                      onSelectLayer?.(layer.id, { fromCanvas: true });
                      onSelectVectorObject(obj.id);
                      setEditingTextId(obj.id);
                      setEditingContent(obj.text || '');
                      if (activeTool !== 'text') {
                        onSelectTool?.('text');
                      }
                    }}
                    className={`absolute ${
                      activeTool === 'text' ? 'pointer-events-auto cursor-text' : 'pointer-events-none'
                    }`}
                    style={{
                      left: (layer.x || 0) + obj.x,
                      top: (layer.y || 0) + obj.y,
                      width: Math.max(10, obj.width),
                      height: Math.max(10, obj.height),
                      transform: obj.rotation ? `rotate(${obj.rotation}deg)` : undefined,
                    }}
                  />
                ));
            })}
          </div>
        )}

      {/* Inline Canvas Text Editor */}
      {editingTextId &&
        (() => {
          const editingLayer = layers.find(l => l.objects?.some(o => o.id === editingTextId));
          const editingObj = editingLayer?.objects?.find(o => o.id === editingTextId);
          if (!editingObj || !editingLayer) return null;

          const isWrappedBox = editingObj.textMode === 'box';
          const boxWidth = Math.max(24, editingObj.width);
          const boxHeight = Math.max(
            editingObj.height,
            Math.ceil((editingObj.fontSize || 24) * (editingObj.lineHeight || 1.25))
          );

          return (
            <div
              className="absolute z-50 pointer-events-auto"
              style={{
                left: editingLayer.x + editingObj.x,
                top: editingLayer.y + editingObj.y,
                width: boxWidth,
                height: boxHeight,
                transform: editingObj.rotation ? `rotate(${editingObj.rotation}deg)` : undefined,
                transformOrigin: 'top left',
              }}
            >
              <textarea
                ref={inlineTextareaRef}
                data-testid="inline-text-editor"
                value={editingContent}
                onPointerDown={e => e.stopPropagation()}
                onChange={e => {
                  const val = e.target.value;
                  setEditingContent(val);
                  onUpdateVectorObject(editingLayer.id, editingObj.id, { text: val }, null);
                }}
                onBlur={() => {
                  if (onCommitInlineTextEdit) {
                    onCommitInlineTextEdit();
                  } else {
                    setEditingTextId(null);
                    onCommitHistory?.('Editar Texto');
                  }
                }}
                onKeyDown={e => {
                  if (e.key === 'Escape') {
                    if (onCommitInlineTextEdit) {
                      onCommitInlineTextEdit();
                    } else {
                      setEditingTextId(null);
                      onCommitHistory?.('Editar Texto');
                    }
                  }
                }}
                style={{
                  width: `${boxWidth}px`,
                  height: `${boxHeight}px`,
                  fontFamily: editingObj.fontFamily || 'Inter, sans-serif',
                  fontSize: `${editingObj.fontSize || 24}px`,
                  fontWeight: normalizeFontWeight(editingObj.fontWeight),
                  color: editingObj.fill === 'none' ? '#0f172a' : editingObj.fill,
                  textAlign: editingObj.textAlign || 'left',
                  lineHeight: editingObj.lineHeight ? `${editingObj.lineHeight}` : '1.25',
                  letterSpacing:
                    editingObj.letterSpacing !== undefined ? `${editingObj.letterSpacing}px` : '0px',
                  wordSpacing:
                    editingObj.wordSpacing !== undefined ? `${editingObj.wordSpacing}px` : '0px',
                  background: 'rgba(59, 130, 246, 0.08)',
                  outline: '2px dashed #3b82f6',
                  borderRadius: '3px',
                  padding: '0px',
                  margin: '0px',
                  border: 'none',
                  resize: 'none',
                  overflow: 'hidden',
                  wordBreak: isWrappedBox ? 'break-word' : 'normal',
                  overflowWrap: isWrappedBox ? 'break-word' : 'normal',
                  whiteSpace: isWrappedBox ? 'pre-wrap' : 'pre',
                  ...(editingObj.textPathData ? {
                    height: '1.6em', fontSize: Math.max(14, Math.min(32, boxWidth / 12)),
                    width: Math.max(150, boxWidth), background: '#171717', color: '#fff',
                    letterSpacing: 0, wordSpacing: 0, lineHeight: 1.5, fontFamily: 'sans-serif',
                    top: boxHeight / 2, position: 'absolute' as const,
                  } : {}),
                }}
              />
            </div>
          );
        })()}

      {/* Live Box-Text Creation Preview */}
      {textBoxDrag && (
        <div
          data-testid="text-box-drag-preview"
          className="absolute border-2 border-sky-400 border-dashed bg-sky-400/10 pointer-events-none z-30"
          style={{
            left: textBoxDrag.x,
            top: textBoxDrag.y,
            width: Math.max(1, textBoxDrag.width),
            height: Math.max(1, textBoxDrag.height),
          }}
        />
      )}

      {/* Live Vector Shape Creation Preview (SVG geometry + W × H indicator) */}
      {shapeStart && shapeCurrent && (() => {
        const minX = Math.min(shapeStart.x, shapeCurrent.x);
        const minY = Math.min(shapeStart.y, shapeCurrent.y);
        const w = Math.abs(shapeCurrent.x - shapeStart.x);
        const h = Math.abs(shapeCurrent.y - shapeStart.y);
        const rawDx = shapeCurrent.x - shapeStart.x;
        const rawDy = shapeCurrent.y - shapeStart.y;
        const isLine = activeShape === 'line';
        const lineFlipped = isLine && rawDx * rawDy < 0;
        const previewPath = !isLine && activeShape !== 'ellipse'
          ? buildShapeSvgPath({
              shapeType: activeShape,
              x: minX,
              y: minY,
              width: Math.max(1, w),
              height: Math.max(1, h),
              sides: toolSettings?.shapeSides,
            })
          : '';
        const badgeLeft = isLine ? Math.max(shapeStart.x, shapeCurrent.x) + 10 * uiInvScale : minX + w + 10 * uiInvScale;
        const badgeTop = isLine ? Math.max(shapeStart.y, shapeCurrent.y) + 10 * uiInvScale : minY + h + 10 * uiInvScale;

        return (
          <>
            <svg
              viewBox={`0 0 ${document.width} ${document.height}`}
              data-testid="shape-creation-preview"
              data-shape-type={activeShape}
              className="absolute inset-0 w-full h-full pointer-events-none overflow-visible z-30"
            >
              {!isLine && (
                <rect
                  x={minX}
                  y={minY}
                  width={Math.max(1, w)}
                  height={Math.max(1, h)}
                  fill="none"
                  stroke={accent}
                  strokeOpacity={0.35}
                  strokeWidth={1 * uiInvScale}
                  strokeDasharray={`${3 * uiInvScale} ${3 * uiInvScale}`}
                />
              )}

              {activeShape === 'ellipse' ? (
                <ellipse
                  cx={minX + w / 2}
                  cy={minY + h / 2}
                  rx={Math.max(0.5, w / 2)}
                  ry={Math.max(0.5, h / 2)}
                  fill={accent}
                  fillOpacity={0.18}
                  stroke={accent}
                  strokeWidth={2 * uiInvScale}
                  strokeDasharray={`${5 * uiInvScale} ${3 * uiInvScale}`}
                />
              ) : isLine ? (
                <>
                  <line
                    x1={shapeStart.x}
                    y1={shapeStart.y}
                    x2={shapeCurrent.x}
                    y2={shapeCurrent.y}
                    stroke="#000000"
                    strokeOpacity={0.45}
                    strokeWidth={Math.max(2.5, (toolSettings?.shapeStrokeWidth || 2) + 1) * uiInvScale}
                    strokeLinecap={toolSettings?.shapeLineCap || 'round'}
                  />
                  <line
                    x1={shapeStart.x}
                    y1={shapeStart.y}
                    x2={shapeCurrent.x}
                    y2={shapeCurrent.y}
                    stroke={accent}
                    strokeWidth={Math.max(2, toolSettings?.shapeStrokeWidth || 2) * uiInvScale}
                    strokeDasharray={`${6 * uiInvScale} ${3 * uiInvScale}`}
                    strokeLinecap={toolSettings?.shapeLineCap || 'round'}
                    data-line-flipped={lineFlipped ? 'true' : 'false'}
                  />
                  <circle cx={shapeStart.x} cy={shapeStart.y} r={3.2 * uiInvScale} fill={accent} stroke="#0f172a" strokeWidth={1 * uiInvScale} />
                  <circle cx={shapeCurrent.x} cy={shapeCurrent.y} r={3.2 * uiInvScale} fill={accent} stroke="#0f172a" strokeWidth={1 * uiInvScale} />
                </>
              ) : (
                <path
                  d={previewPath}
                  fill={accent}
                  fillOpacity={0.18}
                  stroke={accent}
                  strokeWidth={2 * uiInvScale}
                  strokeDasharray={`${5 * uiInvScale} ${3 * uiInvScale}`}
                  strokeLinejoin="round"
                />
              )}
            </svg>

            <div
              data-testid="shape-drag-dimensions"
              className="absolute px-2 py-0.5 rounded bg-neutral-950/90 border border-[var(--camaleon-accent)]/40 text-[11px] font-mono text-white shadow-lg pointer-events-none whitespace-nowrap z-40"
              style={{
                left: badgeLeft,
                top: badgeTop,
                transform: `scale(${uiInvScale})`,
                transformOrigin: 'top left',
              }}
            >
              Ancho: {Math.round(w)} × Alto: {Math.round(h)} px
            </div>
          </>
        );
      })()}

      {/* Live Bézier / Curvature / Freeform Pen Tool Previews */}
      {penPoints.length > 0 && (() => {
        const lastPt = penPoints[penPoints.length - 1];
        const firstPt = penPoints[0];
        const closeReady =
          penPoints.length > 2 &&
          Boolean(penHoverDocPt) &&
          Math.hypot(penHoverDocPt!.x - firstPt.x, penHoverDocPt!.y - firstPt.y) < 14 * uiInvScale;
        let previewSegPath = '';
        if (penHoverDocPt) {
          const targetPt = closeReady ? firstPt : penHoverDocPt;
          if (lastPt.handleOut) {
            previewSegPath = `M ${lastPt.x} ${lastPt.y} C ${lastPt.handleOut.x} ${lastPt.handleOut.y}, ${targetPt.x} ${targetPt.y}, ${targetPt.x} ${targetPt.y}`;
          } else {
            previewSegPath = `M ${lastPt.x} ${lastPt.y} L ${targetPt.x} ${targetPt.y}`;
          }
        }
        const pathD = bezierPointsToPathString(penPoints, false);
        const sqSize = 7 * uiInvScale;
        return (
          <svg
            viewBox={`0 0 ${document.width} ${document.height}`}
            data-testid="pen-draft-preview"
            className="absolute inset-0 w-full h-full pointer-events-none overflow-visible z-30"
          >
            {pathD && (
              <>
                <path d={pathD} fill="none" stroke="rgba(0,0,0,0.55)" strokeWidth={3.2 * uiInvScale} strokeLinecap="round" />
                <path d={pathD} fill="none" stroke={accent} strokeWidth={2 * uiInvScale} strokeLinecap="round" />
              </>
            )}
            {previewSegPath && (
              <>
                <path
                  d={previewSegPath}
                  fill="none"
                  stroke="rgba(0,0,0,0.45)"
                  strokeWidth={2.4 * uiInvScale}
                  strokeDasharray={`${5 * uiInvScale} ${4 * uiInvScale}`}
                />
                <path
                  d={previewSegPath}
                  fill="none"
                  stroke={closeReady ? '#38bdf8' : accent}
                  strokeOpacity={closeReady ? 1 : 0.85}
                  strokeWidth={1.4 * uiInvScale}
                  strokeDasharray={`${5 * uiInvScale} ${4 * uiInvScale}`}
                />
              </>
            )}
            {closeReady && (
              <circle
                cx={firstPt.x}
                cy={firstPt.y}
                r={9 * uiInvScale}
                fill={accent}
                fillOpacity={0.22}
                stroke={accent}
                strokeWidth={1.8 * uiInvScale}
              />
            )}
            {penPoints.map((pt, i) => (
              <g key={i}>
                {pt.handleIn && (
                  <>
                    <line
                      x1={pt.x}
                      y1={pt.y}
                      x2={pt.handleIn.x}
                      y2={pt.handleIn.y}
                      stroke={accent}
                      strokeOpacity={0.85}
                      strokeWidth={1.4 * uiInvScale}
                      strokeDasharray={`${3 * uiInvScale} ${2 * uiInvScale}`}
                    />
                    <circle
                      cx={pt.handleIn.x}
                      cy={pt.handleIn.y}
                      r={3.5 * uiInvScale}
                      fill={accent}
                      stroke="#0f172a"
                      strokeWidth={1 * uiInvScale}
                    />
                  </>
                )}
                {pt.handleOut && (
                  <>
                    <line
                      x1={pt.x}
                      y1={pt.y}
                      x2={pt.handleOut.x}
                      y2={pt.handleOut.y}
                      stroke={accent}
                      strokeOpacity={0.85}
                      strokeWidth={1.4 * uiInvScale}
                      strokeDasharray={`${3 * uiInvScale} ${2 * uiInvScale}`}
                    />
                    <circle
                      cx={pt.handleOut.x}
                      cy={pt.handleOut.y}
                      r={3.5 * uiInvScale}
                      fill={accent}
                      stroke="#0f172a"
                      strokeWidth={1 * uiInvScale}
                    />
                  </>
                )}
                <rect
                  x={pt.x - sqSize / 2}
                  y={pt.y - sqSize / 2}
                  width={sqSize}
                  height={sqSize}
                  fill={i === 0 ? accent : '#ffffff'}
                  stroke="#0f172a"
                  strokeWidth={1.6 * uiInvScale}
                />
              </g>
            ))}
          </svg>
        );
      })()}

      {curvatureDraftPoints.length > 0 && (() => {
        const firstPt = curvatureDraftPoints[0];
        const closeReady =
          curvatureDraftPoints.length > 2 &&
          Boolean(penHoverDocPt) &&
          Math.hypot(penHoverDocPt!.x - firstPt.x, penHoverDocPt!.y - firstPt.y) < 14 * uiInvScale;
        const committedBeziers = computeCurvatureBezierPoints(curvatureDraftPoints, closeReady);
        const committedPath = committedBeziers.length >= 2 ? bezierPointsToPathString(committedBeziers, closeReady) : '';
        const hoverBeziers =
          penHoverDocPt && !closeReady
            ? computeCurvatureBezierPoints(
                [...curvatureDraftPoints, { x: penHoverDocPt.x, y: penHoverDocPt.y }],
                false
              )
            : [];
        const hoverPath = hoverBeziers.length >= 2 ? bezierPointsToPathString(hoverBeziers, false) : '';

        return (
          <svg
            viewBox={`0 0 ${document.width} ${document.height}`}
            data-testid="pen-curvature-draft-preview"
            className="absolute inset-0 w-full h-full pointer-events-none overflow-visible z-30"
          >
            {hoverPath && (
              <path
                d={hoverPath}
                fill="none"
                stroke="#38bdf8"
                strokeOpacity={0.65}
                strokeWidth={1.5 * uiInvScale}
                strokeDasharray={`${5 * uiInvScale} ${4 * uiInvScale}`}
              />
            )}
            {committedPath && (
              <>
                <path d={committedPath} fill="none" stroke="rgba(0,0,0,0.55)" strokeWidth={3.2 * uiInvScale} strokeLinecap="round" />
                <path d={committedPath} fill="none" stroke={accent} strokeWidth={2 * uiInvScale} strokeLinecap="round" />
              </>
            )}
            {closeReady && (
              <circle
                cx={firstPt.x}
                cy={firstPt.y}
                r={9.5 * uiInvScale}
                fill={accent}
                fillOpacity={0.22}
                stroke={accent}
                strokeWidth={1.8 * uiInvScale}
              />
            )}
            {curvatureDraftPoints.map((pt, idx) =>
              pt.isCorner ? (
                <rect
                  key={`curv_pt_${idx}`}
                  x={pt.x - 4 * uiInvScale}
                  y={pt.y - 4 * uiInvScale}
                  width={8 * uiInvScale}
                  height={8 * uiInvScale}
                  transform={`rotate(45 ${pt.x} ${pt.y})`}
                  fill={idx === 0 ? accent : '#ffffff'}
                  stroke="#0f172a"
                  strokeWidth={1.6 * uiInvScale}
                />
              ) : (
                <circle
                  key={`curv_pt_${idx}`}
                  cx={pt.x}
                  cy={pt.y}
                  r={4.5 * uiInvScale}
                  fill={idx === 0 ? accent : '#ffffff'}
                  stroke="#0f172a"
                  strokeWidth={1.6 * uiInvScale}
                />
              )
            )}
          </svg>
        );
      })()}

      {freeformRawPoints.length >= 2 && (
        <svg
          viewBox={`0 0 ${document.width} ${document.height}`}
          data-testid="pen-freeform-draft-preview"
          className="absolute inset-0 w-full h-full pointer-events-none overflow-visible z-30"
        >
          <polyline
            points={freeformRawPoints.map(p => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke="rgba(0,0,0,0.55)"
            strokeWidth={3.2 * uiInvScale}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <polyline
            points={freeformRawPoints.map(p => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke={accent}
            strokeWidth={1.8 * uiInvScale}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}

      {/* Live Selection Lassos Preview */}
      {lassoPreviewPoints && lassoPreviewPoints.length >= 2 && (
        <svg
          viewBox={`0 0 ${document.width} ${document.height}`}
          className="absolute inset-0 w-full h-full pointer-events-none overflow-visible z-30"
        >
          <polygon
            points={lassoPreviewPoints.map(p => `${p.x},${p.y}`).join(' ')}
            fill={accent}
            fillOpacity={0.12}
            stroke="#000000"
            strokeWidth={2 * uiInvScale}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <polygon
            points={lassoPreviewPoints.map(p => `${p.x},${p.y}`).join(' ')}
            fill="none"
            stroke={accent}
            strokeWidth={1.25 * uiInvScale}
            strokeDasharray={`${4 * uiInvScale} ${3 * uiInvScale}`}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      )}

      {polyLassoState && polyLassoState.points.length > 0 && (
        <svg
          viewBox={`0 0 ${document.width} ${document.height}`}
          className="absolute inset-0 w-full h-full pointer-events-none overflow-visible z-30"
        >
          <polyline
            points={[...polyLassoState.points, ...(polyHoverPt ? [polyHoverPt] : [])]
              .map(p => `${p.x},${p.y}`)
              .join(' ')}
            fill="none"
            stroke="#000000"
            strokeWidth={2 * uiInvScale}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <polyline
            points={[...polyLassoState.points, ...(polyHoverPt ? [polyHoverPt] : [])]
              .map(p => `${p.x},${p.y}`)
              .join(' ')}
            fill="none"
            stroke={accent}
            strokeWidth={1.25 * uiInvScale}
            strokeDasharray={`${5 * uiInvScale} ${3 * uiInvScale}`}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {polyLassoState.points.map((pt, idx) => (
            <circle
              key={`poly_pt_${idx}`}
              cx={pt.x}
              cy={pt.y}
              r={(idx === 0 ? 4.5 : 3) * uiInvScale}
              fill={idx === 0 ? accent : '#ffffff'}
              stroke="#000000"
              strokeWidth={1.25 * uiInvScale}
            />
          ))}
        </svg>
      )}

      {aiBoxPreview && (
        <svg
          viewBox={`0 0 ${document.width} ${document.height}`}
          className="absolute inset-0 w-full h-full pointer-events-none overflow-visible z-30"
        >
          <rect
            x={aiBoxPreview.x}
            y={aiBoxPreview.y}
            width={aiBoxPreview.width}
            height={aiBoxPreview.height}
            fill={accent}
            fillOpacity={0.12}
            stroke="#000000"
            strokeWidth={2.5 * uiInvScale}
          />
          <rect
            x={aiBoxPreview.x}
            y={aiBoxPreview.y}
            width={aiBoxPreview.width}
            height={aiBoxPreview.height}
            fill="none"
            stroke={accent}
            strokeWidth={1.5 * uiInvScale}
            strokeDasharray={`${6 * uiInvScale} ${4 * uiInvScale}`}
          />
        </svg>
      )}

      {marqueePreview && marqueePreview.width > 0 && marqueePreview.height > 0 && (
        <svg
          data-testid="marquee-preview-overlay"
          viewBox={`0 0 ${document.width} ${document.height}`}
          className="absolute inset-0 w-full h-full pointer-events-none overflow-visible z-30"
        >
          {marqueePreview.shape === 'ellipse' ? (
            <>
              <ellipse
                cx={marqueePreview.x + marqueePreview.width / 2}
                cy={marqueePreview.y + marqueePreview.height / 2}
                rx={marqueePreview.width / 2}
                ry={marqueePreview.height / 2}
                fill={accent}
                fillOpacity={0.1}
                stroke="#000000"
                strokeWidth={2 * uiInvScale}
              />
              <ellipse
                cx={marqueePreview.x + marqueePreview.width / 2}
                cy={marqueePreview.y + marqueePreview.height / 2}
                rx={marqueePreview.width / 2}
                ry={marqueePreview.height / 2}
                fill="none"
                stroke="#ffffff"
                strokeWidth={1.25 * uiInvScale}
                strokeDasharray={`${5 * uiInvScale} ${4 * uiInvScale}`}
              />
            </>
          ) : (
            <>
              <rect
                x={marqueePreview.x}
                y={marqueePreview.y}
                width={marqueePreview.width}
                height={marqueePreview.height}
                fill={accent}
                fillOpacity={0.1}
                stroke="#000000"
                strokeWidth={2 * uiInvScale}
              />
              <rect
                x={marqueePreview.x}
                y={marqueePreview.y}
                width={marqueePreview.width}
                height={marqueePreview.height}
                fill="none"
                stroke="#ffffff"
                strokeWidth={1.25 * uiInvScale}
                strokeDasharray={`${5 * uiInvScale} ${4 * uiInvScale}`}
              />
            </>
          )}
        </svg>
      )}

      {detectedObjects.length > 0 && (
        <div className="absolute inset-0 pointer-events-none z-35">
          {detectedObjects.map(obj => (
            <div
              key={obj.id}
              data-testid="ai-detected-object-box"
              onClick={e => {
                e.stopPropagation();
                onAiSelectDetectedBox?.(obj);
              }}
              style={{
                left: obj.box.x,
                top: obj.box.y,
                width: obj.box.width,
                height: obj.box.height,
                borderWidth: Math.max(1, 1.5 * uiInvScale),
              }}
              className="group absolute border-dashed border-sky-400/80 hover:border-[var(--camaleon-accent)] bg-sky-400/5 hover:bg-[var(--camaleon-accent)]/12 rounded-sm pointer-events-auto cursor-pointer transition-colors"
              onPointerDown={e => e.stopPropagation()}
              title={`Clic para enmarcar la figura de "${obj.label}" con la línea de selección`}
            >
              <div
                style={{
                  transform: `scale(${uiInvScale})`,
                  transformOrigin: 'bottom left',
                }}
                className="absolute -top-6 left-0 flex items-center gap-1 px-2 py-0.5 rounded bg-neutral-950/95 border border-sky-400/60 group-hover:border-[var(--camaleon-accent)]/80 text-[11px] text-white whitespace-nowrap shadow-lg"
              >
                <button
                  type="button"
                  data-testid={`ai-det-select-${obj.id}`}
                  onClick={e => {
                    e.stopPropagation();
                    onAiSelectDetectedBox?.(obj);
                  }}
                  className="flex items-center gap-1 group-hover:text-[var(--camaleon-accent)] font-semibold cursor-pointer"
                  title="Enmarcar esta figura con la línea de selección"
                >
                  <Sparkles className="w-2.5 h-2.5 text-[var(--camaleon-accent)]" />
                  <span>Enmarcar: {obj.label}</span>
                  <span className="text-neutral-400 font-mono">{Math.round(obj.score * 100)}%</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {magneticState && magneticState.anchors.length > 0 && (
        <svg
          viewBox={`0 0 ${document.width} ${document.height}`}
          className="absolute inset-0 w-full h-full pointer-events-none overflow-visible z-30"
        >
          {(() => {
            const allLivePts = [
              ...magneticState.anchors.flatMap(a => a.segmentToHere),
              ...(magneticPreviewSeg || []),
            ];
            const ptStr = allLivePts.map(p => `${p.x},${p.y}`).join(' ');
            return (
              <>
                <polyline points={ptStr} fill="none" stroke="#000000" strokeWidth={2.2 * uiInvScale} />
                <polyline points={ptStr} fill="none" stroke="#38bdf8" strokeWidth={1.3 * uiInvScale} />
                {magneticState.anchors.map((a, idx) => (
                  <rect
                    key={`mag_anchor_${idx}`}
                    x={a.anchor.x - 3.5 * uiInvScale}
                    y={a.anchor.y - 3.5 * uiInvScale}
                    width={7 * uiInvScale}
                    height={7 * uiInvScale}
                    fill={idx === 0 ? accent : '#ffffff'}
                    stroke="#000000"
                    strokeWidth={1.2 * uiInvScale}
                  />
                ))}
              </>
            );
          })()}
        </svg>
      )}

      {/* DIRECT SELECT & PEN NODE-EDITING TOOLS: Node & Point Editor */}
      {(activeTool === 'direct-select' ||
        activeTool === 'pen-add-point' ||
        activeTool === 'pen-delete-point' ||
        activeTool === 'pen-convert-point') &&
        activeLayer &&
        !isLayerOrParentLocked(layers, activeLayer) &&
        !isLayerOrParentHiddenDeep(layers, activeLayer) &&
        selectedObject &&
        selectedObject.type !== 'text' &&
        selectedObject.points && (() => {
          const isDirectSelect = activeTool === 'direct-select';
          const lx = activeLayer?.x || 0;
          const ly = activeLayer?.y || 0;
          return (
            <svg
              viewBox={`0 0 ${document.width} ${document.height}`}
              data-testid="vector-nodes-overlay"
              className={`absolute inset-0 w-full h-full overflow-visible z-40 ${
                isDirectSelect ? 'pointer-events-auto' : 'pointer-events-none'
              }`}
            >
              <g transform={`translate(${lx}, ${ly})`}>
                {/* Outline highlight of editable vector path */}
                <path
                  d={bezierPointsToPathString(selectedObject.points, selectedObject.closed)}
                  fill="none"
                  stroke={accent}
                  strokeOpacity={0.55}
                  strokeWidth={1.35 * uiInvScale}
                  className="pointer-events-none"
                />

                {selectedObject.points.map((pt, idx) => (
                  <g key={`tangents_${idx}`} className="pointer-events-none">
                    {pt.handleIn && (
                      <line
                        x1={pt.x}
                        y1={pt.y}
                        x2={pt.handleIn.x}
                        y2={pt.handleIn.y}
                        stroke={accent}
                        strokeWidth={1.4 * uiInvScale}
                        strokeDasharray={`${3 * uiInvScale} ${2 * uiInvScale}`}
                      />
                    )}
                    {pt.handleOut && (
                      <line
                        x1={pt.x}
                        y1={pt.y}
                        x2={pt.handleOut.x}
                        y2={pt.handleOut.y}
                        stroke={accent}
                        strokeWidth={1.4 * uiInvScale}
                        strokeDasharray={`${3 * uiInvScale} ${2 * uiInvScale}`}
                      />
                    )}
                  </g>
                ))}

                {selectedObject.points.map((pt, idx) => (
                  <g key={`handles_${idx}`}>
                    {pt.handleIn && (
                      <g
                        className={isDirectSelect ? 'group cursor-crosshair' : 'pointer-events-none'}
                        onPointerDown={
                          isDirectSelect
                            ? e => {
                                if (e.button === 1) {
                                  startPanRef.current = { x: e.clientX - panRef.current.x, y: e.clientY - panRef.current.y };
                                  setIsPanning(true);
                                  return;
                                }
                                if (e.button !== 0) return;
                                e.stopPropagation();
                                setDraggingPointTarget({ pointIdx: idx, part: 'handleIn' });
                              }
                            : undefined
                        }
                      >
                        <circle cx={pt.handleIn.x} cy={pt.handleIn.y} r={12 * uiInvScale} fill="transparent" stroke="none" />
                        <circle
                          cx={pt.handleIn.x}
                          cy={pt.handleIn.y}
                          r={4.2 * uiInvScale}
                          fill={accent}
                          stroke="#0f172a"
                          strokeWidth={1.4 * uiInvScale}
                          className="pointer-events-none group-hover:stroke-[#ffffff]"
                        />
                      </g>
                    )}
                    {pt.handleOut && (
                      <g
                        className={isDirectSelect ? 'group cursor-crosshair' : 'pointer-events-none'}
                        onPointerDown={
                          isDirectSelect
                            ? e => {
                                if (e.button === 1) {
                                  startPanRef.current = { x: e.clientX - panRef.current.x, y: e.clientY - panRef.current.y };
                                  setIsPanning(true);
                                  return;
                                }
                                if (e.button !== 0) return;
                                e.stopPropagation();
                                setDraggingPointTarget({ pointIdx: idx, part: 'handleOut' });
                              }
                            : undefined
                        }
                      >
                        <circle cx={pt.handleOut.x} cy={pt.handleOut.y} r={12 * uiInvScale} fill="transparent" stroke="none" />
                        <circle
                          cx={pt.handleOut.x}
                          cy={pt.handleOut.y}
                          r={4.2 * uiInvScale}
                          fill={accent}
                          stroke="#0f172a"
                          strokeWidth={1.4 * uiInvScale}
                          className="pointer-events-none group-hover:stroke-[#ffffff]"
                        />
                      </g>
                    )}
                  </g>
                ))}

                {selectedObject.points.map((pt, idx) => {
                  const isSelectedPt = selectedPointIndex === idx;
                  const isDeleteHover =
                    activeTool === 'pen-delete-point' &&
                    penAnchorHover?.objId === selectedObject.id &&
                    penAnchorHover.pointIndex === idx;
                  return (
                    <g
                      key={`anchor_${idx}`}
                      data-testid={`vector-anchor-${idx}`}
                      className={isDirectSelect ? 'group cursor-move' : 'pointer-events-none'}
                      onPointerDown={
                        isDirectSelect
                          ? e => {
                              if (e.button === 1) {
                                startPanRef.current = { x: e.clientX - panRef.current.x, y: e.clientY - panRef.current.y };
                                setIsPanning(true);
                                return;
                              }
                              if (e.button !== 0) return;
                              e.stopPropagation();
                              setSelectedPointIndex(idx);
                              setDraggingPointTarget({ pointIdx: idx, part: 'anchor' });
                            }
                          : undefined
                      }
                    >
                      <circle cx={pt.x} cy={pt.y} r={13 * uiInvScale} fill="transparent" stroke="none" />
                      {isDeleteHover && (
                        <circle
                          cx={pt.x}
                          cy={pt.y}
                          r={9 * uiInvScale}
                          fill="rgba(239, 68, 68, 0.22)"
                          stroke="#ef4444"
                          strokeWidth={1.6 * uiInvScale}
                        />
                      )}
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={5.2 * uiInvScale}
                        fill={isDeleteHover ? '#ef4444' : isSelectedPt ? accent : '#ffffff'}
                        stroke={isDeleteHover ? '#ffffff' : isSelectedPt ? '#ffffff' : accent}
                        strokeWidth={(isSelectedPt ? 2.2 : 1.8) * uiInvScale}
                        className="pointer-events-none group-hover:stroke-[var(--camaleon-accent)]"
                      />
                    </g>
                  );
                })}

                {/* Add Anchor Point segment hover indicator */}
                {activeTool === 'pen-add-point' && penSegmentHover && penSegmentHover.objId === selectedObject.id && (
                  <g data-testid="pen-add-segment-preview" className="pointer-events-none">
                    <circle
                      cx={penSegmentHover.point.x}
                      cy={penSegmentHover.point.y}
                      r={7 * uiInvScale}
                      fill={accent}
                      fillOpacity={0.28}
                      stroke={accent}
                      strokeWidth={1.8 * uiInvScale}
                    />
                    <line
                      x1={penSegmentHover.point.x - 3.5 * uiInvScale}
                      y1={penSegmentHover.point.y}
                      x2={penSegmentHover.point.x + 3.5 * uiInvScale}
                      y2={penSegmentHover.point.y}
                      stroke="#ffffff"
                      strokeWidth={1.6 * uiInvScale}
                    />
                    <line
                      x1={penSegmentHover.point.x}
                      y1={penSegmentHover.point.y - 3.5 * uiInvScale}
                      x2={penSegmentHover.point.x}
                      y2={penSegmentHover.point.y + 3.5 * uiInvScale}
                      stroke="#ffffff"
                      strokeWidth={1.6 * uiInvScale}
                    />
                  </g>
                )}
              </g>
            </svg>
          );
        })()}

      {/* SMART GUIDES & EQUAL SPACING BADGES */}
      {(activeSnapGuides.length > 0 || activeSpacingBadges.length > 0) && (() => {
        const gScale = Math.max(0.65, Math.min(12, uiInvScale));
        const bgStroke = 2.5 * gScale;
        const fgStroke = 1.5 * gScale;
        const dotRadius = 2.5 * gScale;
        const dashPattern = `${(4 * gScale).toFixed(2)} ${(3 * gScale).toFixed(2)}`;
        const tickHalf = 4 * gScale;
        return (
          <svg
            data-testid="smart-guides-overlay"
            data-guide-scale={gScale.toFixed(3)}
            className="absolute inset-0 pointer-events-none z-40 overflow-visible"
            width={document.width}
            height={document.height}
            style={{ position: 'absolute', top: 0, left: 0 }}
          >
            {activeSnapGuides.map(guide => {
              const gColor = snapConfig?.guideColor || '#ec4899';
              return (
                <g key={guide.id}>
                  {guide.orientation === 'vertical' ? (
                    <>
                      <line x1={guide.position} y1={guide.start} x2={guide.position} y2={guide.end} stroke="#000000" strokeWidth={bgStroke} strokeOpacity="0.45" />
                      <line x1={guide.position} y1={guide.start} x2={guide.position} y2={guide.end} stroke={gColor} strokeWidth={fgStroke} strokeDasharray={guide.type === 'canvas' ? 'none' : dashPattern} />
                      <circle cx={guide.position} cy={guide.start} r={dotRadius} fill={gColor} />
                      <circle cx={guide.position} cy={guide.end} r={dotRadius} fill={gColor} />
                    </>
                  ) : (
                    <>
                      <line x1={guide.start} y1={guide.position} x2={guide.end} y2={guide.position} stroke="#000000" strokeWidth={bgStroke} strokeOpacity="0.45" />
                      <line x1={guide.start} y1={guide.position} x2={guide.end} y2={guide.position} stroke={gColor} strokeWidth={fgStroke} strokeDasharray={guide.type === 'canvas' ? 'none' : dashPattern} />
                      <circle cx={guide.start} cy={guide.position} r={dotRadius} fill={gColor} />
                      <circle cx={guide.end} cy={guide.position} r={dotRadius} fill={gColor} />
                    </>
                  )}
                </g>
              );
            })}

            {activeSpacingBadges.map(badge => {
              const gColor = snapConfig?.guideColor || '#ec4899';
              return (
                <g key={badge.id}>
                  {badge.orientation === 'horizontal' ? (
                    <>
                      <line x1={badge.startPos} y1={badge.crossPos} x2={badge.endPos} y2={badge.crossPos} stroke={gColor} strokeWidth={fgStroke} />
                      <line x1={badge.startPos} y1={badge.crossPos - tickHalf} x2={badge.startPos} y2={badge.crossPos + tickHalf} stroke={gColor} strokeWidth={fgStroke} />
                      <line x1={badge.endPos} y1={badge.crossPos - tickHalf} x2={badge.endPos} y2={badge.crossPos + tickHalf} stroke={gColor} strokeWidth={fgStroke} />
                    </>
                  ) : (
                    <>
                      <line x1={badge.crossPos} y1={badge.startPos} x2={badge.crossPos} y2={badge.endPos} stroke={gColor} strokeWidth={fgStroke} />
                      <line x1={badge.crossPos - tickHalf} y1={badge.startPos} x2={badge.crossPos + tickHalf} y2={badge.startPos} stroke={gColor} strokeWidth={fgStroke} />
                      <line x1={badge.crossPos - tickHalf} y1={badge.endPos} x2={badge.crossPos + tickHalf} y2={badge.endPos} stroke={gColor} strokeWidth={fgStroke} />
                    </>
                  )}
                  <g transform={`translate(${badge.x}, ${badge.y}) scale(${gScale})`}>
                    <rect x={-26} y={-9} width="52" height="18" rx="4" fill={gColor} className="shadow" />
                    <text x="0" y="3.5" fill="#ffffff" fontSize="10" fontWeight="bold" fontFamily="monospace" textAnchor="middle">
                      {badge.label}
                    </text>
                  </g>
                </g>
              );
            })}
          </svg>
        );
      })()}

      {/* DRAGGABLE RULER GUIDES */}
      {(snapConfig?.showGuides ?? true) && (
        <div className="absolute inset-0 pointer-events-none z-[18]">
          {(document.guides || []).map(g => {
            const isBeingDragged = guideDrag?.mode === 'move' && guideDrag.guideId === g.id;
            if (isBeingDragged) return null;
            const guideColor = g.color || snapConfig?.rulerGuideColor || '#22d3ee';
            const isLocked = snapConfig?.lockGuides ?? false;
            const isH = g.orientation === 'horizontal';
            const isGuideInteractive =
              !isLocked &&
              (activeTool === 'select' ||
                activeTool === 'direct-select' ||
                activeTool === 'shape' ||
                isPenTool(activeTool));
            return (
              <div
                key={g.id}
                data-testid="user-guide-line"
                data-guide-id={g.id}
                data-guide-orientation={g.orientation}
                data-guide-position={g.position}
                className={`group absolute ${
                  isH ? 'left-0 right-0' : 'top-0 bottom-0'
                } ${isGuideInteractive ? 'pointer-events-auto' : 'pointer-events-none'} ${
                  isGuideInteractive ? (isH ? 'cursor-ns-resize' : 'cursor-ew-resize') : ''
                }`}
                style={
                  isH
                    ? {
                        top: g.position,
                        height: Math.max(4, 6 * uiInvScale),
                        transform: 'translateY(-50%)',
                      }
                    : {
                        left: g.position,
                        width: Math.max(4, 6 * uiInvScale),
                        transform: 'translateX(-50%)',
                      }
                }
                onPointerDown={e => {
                  if (isLocked) return;
                  if (e.button === 1) {
                    startPanRef.current = {
                      x: e.clientX - panRef.current.x,
                      y: e.clientY - panRef.current.y,
                    };
                    setIsPanning(true);
                    return;
                  }
                  if (e.button !== 0) return;
                  e.stopPropagation();
                  onStartGuideDrag?.(g, e);
                }}
                title={
                  isLocked
                    ? `Guía bloqueada (${formatGuideCoordinate(g.position, document.unit, document.dpi)})`
                    : `Arrastra para mover guía (${formatGuideCoordinate(g.position, document.unit, document.dpi)})`
                }
              >
                <div
                  className={`absolute pointer-events-none ${isH ? 'left-0 right-0' : 'top-0 bottom-0'}`}
                  style={
                    isH
                      ? {
                          top: '50%',
                          borderTop: `${Math.max(1, 1.3 * uiInvScale)}px solid ${guideColor}`,
                          boxShadow: `0 0 4px ${guideColor}66`,
                        }
                      : {
                          left: '50%',
                          borderLeft: `${Math.max(1, 1.3 * uiInvScale)}px solid ${guideColor}`,
                          boxShadow: `0 0 4px ${guideColor}66`,
                        }
                  }
                />
                {!isLocked && (
                  <div
                    className={`opacity-0 group-hover:opacity-100 transition-opacity absolute flex items-center gap-1 px-1.5 py-0.5 rounded bg-neutral-950/90 border text-[11px] font-mono whitespace-nowrap shadow-md pointer-events-auto`}
                    style={{
                      color: guideColor,
                      borderColor: `${guideColor}80`,
                      top: isH ? -18 * uiInvScale : 6 * uiInvScale,
                      left: isH ? 8 * uiInvScale : 8 * uiInvScale,
                      transform: `scale(${uiInvScale})`,
                      transformOrigin: 'top left',
                    }}
                  >
                    <span>
                      {isH ? 'Y:' : 'X:'} {formatGuideCoordinate(g.position, document.unit, document.dpi)}
                    </span>
                    <button
                      type="button"
                      aria-label="Eliminar guía"
                      onPointerDown={e => e.stopPropagation()}
                      onClick={e => {
                        e.stopPropagation();
                        onRemoveGuide?.(g.id);
                      }}
                      className="p-0.5 rounded hover:bg-white/15 text-neutral-300 hover:text-red-400 cursor-pointer"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                )}
              </div>
            );
          })}

          {guideDrag && (() => {
            const isH = guideDrag.orientation === 'horizontal';
            const previewColor = guideDrag.isOutsideDelete
              ? '#ef4444'
              : snapConfig?.rulerGuideColor || '#22d3ee';
            return (
              <div
                data-testid="user-guide-drag-preview"
                className={`absolute ${isH ? 'left-0 right-0' : 'top-0 bottom-0'} pointer-events-none`}
                style={isH ? { top: guideDrag.position, height: 0 } : { left: guideDrag.position, width: 0 }}
              >
                <div
                  className={`absolute pointer-events-none ${isH ? 'left-0 right-0 top-0' : 'top-0 bottom-0 left-0'}`}
                  style={
                    isH
                      ? { borderTop: `${Math.max(1.2, 1.6 * uiInvScale)}px dashed ${previewColor}` }
                      : { borderLeft: `${Math.max(1.2, 1.6 * uiInvScale)}px dashed ${previewColor}` }
                  }
                />
                <div
                  className="absolute px-2 py-0.5 rounded bg-neutral-950/95 border text-[11px] font-mono whitespace-nowrap shadow-lg"
                  style={{
                    color: previewColor,
                    borderColor: previewColor,
                    top: isH ? 6 * uiInvScale : 12 * uiInvScale,
                    left: isH ? 12 * uiInvScale : 6 * uiInvScale,
                    transform: `scale(${uiInvScale})`,
                    transformOrigin: 'top left',
                  }}
                >
                  {guideDrag.isOutsideDelete
                    ? 'Soltar para eliminar guía'
                    : `${isH ? 'Y' : 'X'}: ${formatGuideCoordinate(guideDrag.position, document.unit, document.dpi)}`}
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* CLONE / HEALING SOURCE RETICLE */}
      {(activeTool === 'clone-stamp' || activeTool === 'healing-brush') && cloneSourceAnchor && (
        <div
          data-testid="clone-source-marker"
          className="absolute pointer-events-none z-40"
          style={{
            left: cloneSourceAnchor.docX,
            top: cloneSourceAnchor.docY,
            transform: `translate(-50%, -50%) scale(${uiInvScale})`,
            transformOrigin: 'center',
          }}
        >
          <svg width={24} height={24} viewBox="-12 -12 24 24" className="block overflow-visible">
            <circle cx={0} cy={0} r={8} fill="none" stroke="rgba(0,0,0,0.75)" strokeWidth={2.5} />
            <circle cx={0} cy={0} r={8} fill="none" stroke="#22d3ee" strokeWidth={1.3} />
            <line x1={-11} y1={0} x2={-4} y2={0} stroke="rgba(0,0,0,0.8)" strokeWidth={2.5} />
            <line x1={4} y1={0} x2={11} y2={0} stroke="rgba(0,0,0,0.8)" strokeWidth={2.5} />
            <line x1={0} y1={-11} x2={0} y2={-4} stroke="rgba(0,0,0,0.8)" strokeWidth={2.5} />
            <line x1={0} y1={4} x2={0} y2={11} stroke="rgba(0,0,0,0.8)" strokeWidth={2.5} />
            <line x1={-11} y1={0} x2={-4} y2={0} stroke="#22d3ee" strokeWidth={1.3} />
            <line x1={4} y1={0} x2={11} y2={0} stroke="#22d3ee" strokeWidth={1.3} />
            <line x1={0} y1={-11} x2={0} y2={-4} stroke="#22d3ee" strokeWidth={1.3} />
            <line x1={0} y1={4} x2={0} y2={11} stroke="#22d3ee" strokeWidth={1.3} />
          </svg>
        </div>
      )}

      {/* MIRROR SYMMETRY GUIDE LINE */}
      {mirror.enabled &&
        (generalPreferences?.showMirrorAxis ?? true) &&
        (() => {
          const mColor = themeConfig?.mirrorColor || mirror.color || accent;
          const isDashed = (themeConfig?.mirrorLineStyle || mirror.lineStyle) === 'dashed';
          const isLocked = generalPreferences?.lockMirrorAxis ?? false;

          return (
            <div
              className={`absolute top-0 bottom-0 z-40 select-none ${
                isLocked ? 'pointer-events-none' : 'pointer-events-auto'
              }`}
              style={{ left: mirror.axisX, width: 0 }}
            >
              <div
                className={`absolute top-0 bottom-0 -left-[1px] w-[2px] ${
                  isDashed ? 'border-l-2 border-dashed' : 'border-l-2 border-solid'
                }`}
                style={{ borderColor: mColor, boxShadow: `0 0 10px ${mColor}80` }}
              />

              {!isLocked && (
                <div
                  onPointerDown={e => {
                    if (e.button === 1) {
                      startPanRef.current = { x: e.clientX - panRef.current.x, y: e.clientY - panRef.current.y };
                      setIsPanning(true);
                      return;
                    }
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    setIsDraggingMirrorAxis(true);
                  }}
                  className="absolute -top-3.5 -left-3.5 w-7 h-7 rounded-full border-2 border-white shadow-xl cursor-ew-resize flex items-center justify-center hover:scale-110 active:scale-95 transition-transform"
                  style={{ backgroundColor: mColor }}
                  title="Arrastra para mover la línea de simetría"
                >
                  <span className="text-[11px] font-bold text-white select-none drop-shadow">M</span>
                </div>
              )}

              <div
                className="absolute top-5 left-2 px-1.5 py-0.5 rounded text-[11px] font-mono whitespace-nowrap shadow pointer-events-none border bg-neutral-950/90"
                style={{ color: mColor, borderColor: `${mColor}80` }}
              >
                Eje de Simetría: X={mirror.axisX} px {isLocked ? '(Bloqueado)' : ''}
              </div>
            </div>
          );
        })()}
      {/* INTERACTIVE INSIDE-CORNER ROUNDING CIRCLES FOR SHAPES */}
      {(activeTool === 'select' || activeTool === 'shape') &&
        activeLayer &&
        !isLayerOrParentLocked(layers, activeLayer) &&
        !isLayerOrParentHiddenDeep(layers, activeLayer) &&
        selectedObject &&
        selectedObject.type === 'shape' &&
        supportsCornerRounding(selectedObject.shapeType) &&
        Math.min(selectedObject.width, selectedObject.height) * zoom >= 14 &&
        (() => {
          const handles = getShapeCornerHandles(
            selectedObject,
            activeLayer.x || 0,
            activeLayer.y || 0,
            uiInvScale
          );
          if (handles.length === 0) return null;
          const outerStroke = themeConfig?.selectionColor || accent;
          return (
            <div
              ref={cornerHandlesWrapperRef}
              data-testid="shape-corner-handles-wrapper"
              className="absolute inset-0 pointer-events-none z-[35]"
              style={{ transformOrigin: 'top left' }}
            >
              <svg
                viewBox={`0 0 ${document.width} ${document.height}`}
                data-testid="shape-corner-handles-overlay"
                className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
              >
                {handles.map(h => {
                  const isDraggingThis =
                    cornerRadiusDrag?.objId === selectedObject.id &&
                    cornerRadiusDrag.handle.id === h.id;
                  const baseStroke = h.isInner ? '#a855f7' : outerStroke;
                  const radiusCircle = (h.isInner ? 4.4 : 5) * uiInvScale;
                  return (
                    <g
                      key={h.id}
                      data-testid={`shape-corner-handle-${h.id}`}
                      data-corner-inner={h.isInner ? 'true' : 'false'}
                      className="pointer-events-auto cursor-pointer group"
                      onPointerDown={e => {
                        e.stopPropagation();
                        onStartCornerRadiusDrag?.(activeLayer.id, selectedObject, h, e);
                      }}
                    >
                      <title>
                        {h.isInner
                          ? tr('Arrastrar para redondear ángulos interiores (Alt: solo esta esquina)', 'Drag to round inner angles (Alt: this corner only)')
                          : tr('Arrastrar para redondear esquinas (Alt: solo esta esquina)', 'Drag to round corners (Alt: this corner only)')}
                      </title>
                      <circle
                        cx={h.x}
                        cy={h.y}
                        r={11 * uiInvScale}
                        fill="transparent"
                      />
                      <circle
                        cx={h.x}
                        cy={h.y}
                        r={radiusCircle}
                        fill="#ffffff"
                        stroke={isDraggingThis ? accent : baseStroke}
                        strokeWidth={1.75 * uiInvScale}
                        className="transition-colors"
                      />
                      <circle
                        cx={h.x}
                        cy={h.y}
                        r={1.5 * uiInvScale}
                        fill={isDraggingThis ? accent : baseStroke}
                        className="pointer-events-none"
                      />
                    </g>
                  );
                })}
                {cornerRadiusDrag && cornerRadiusDrag.objId === selectedObject.id && (
                  <g
                    transform={`translate(${cornerRadiusDrag.handle.x}, ${cornerRadiusDrag.handle.y - 18 * uiInvScale}) scale(${uiInvScale})`}
                    className="pointer-events-none"
                  >
                    <rect
                      x={cornerRadiusDrag.isSingleCorner ? -44 : -26}
                      y={-18}
                      width={cornerRadiusDrag.isSingleCorner ? 88 : 52}
                      height={18}
                      rx={4}
                      fill="rgba(15, 23, 42, 0.92)"
                      stroke={accent}
                      strokeWidth={1}
                    />
                    <text
                      x={0}
                      y={-5}
                      textAnchor="middle"
                      fill="#ffffff"
                      fontSize={10}
                      fontFamily="monospace"
                    >
                      {Math.round(cornerRadiusDrag.currentRadius * 10) / 10} px
                      {cornerRadiusDrag.isSingleCorner ? ' · 1 esq.' : ''}
                    </text>
                  </g>
                )}
              </svg>
            </div>
          );
        })()}
    </>
  );
});
