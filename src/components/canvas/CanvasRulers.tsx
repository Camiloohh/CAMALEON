import React, { useMemo } from 'react';
import { DocumentSettings } from '../../types/editor';
import { ThemeConfig } from '../../constants/theme';
import { useEditorUiSelector } from '../../state/editorUiStore';
import { computeRulerTicks } from './canvasHelpers';
import { useI18n } from '../../i18n/useI18n';

export interface CanvasRulersProps {
  visible: boolean;
  document: DocumentSettings;
  workspaceSize: { width: number; height: number };
  accent: string;
  themeConfig?: ThemeConfig;
  topRulerHairlineRef: React.RefObject<HTMLDivElement | null>;
  leftRulerHairlineRef: React.RefObject<HTMLDivElement | null>;
  onStartRulerGuideDrag?: (
    orientation: 'horizontal' | 'vertical',
    e: React.PointerEvent<HTMLDivElement>
  ) => void;
}

const HIDDEN_RULER_VIEW = { panX: 0, panY: 0, zoom: 1 };

export const CanvasRulers: React.FC<CanvasRulersProps> = React.memo(({
  visible,
  document,
  workspaceSize,
  accent,
  themeConfig,
  topRulerHairlineRef,
  leftRulerHairlineRef,
  onStartRulerGuideDrag,
}) => {
  const { tr } = useI18n();
  const liveView = useEditorUiSelector(
    s =>
      visible
        ? { panX: s.viewport.pan.x, panY: s.viewport.pan.y, zoom: s.viewport.zoom }
        : HIDDEN_RULER_VIEW,
    (a, b) => a.panX === b.panX && a.panY === b.panY && a.zoom === b.zoom
  );

  const rulerTicks = useMemo(() => {
    if (!visible) return null;
    return computeRulerTicks(
      { x: liveView.panX, y: liveView.panY },
      liveView.zoom,
      workspaceSize.width,
      workspaceSize.height
    );
  }, [visible, liveView.panX, liveView.panY, liveView.zoom, workspaceSize.width, workspaceSize.height]);

  if (!visible || !rulerTicks) return null;
  const pan = { x: liveView.panX, y: liveView.panY };
  const zoom = liveView.zoom;

  return (
    <>
      <div
        className="absolute top-0 left-0 w-5 h-5 border-r border-b border-neutral-800 z-30 flex items-center justify-center text-[11px] font-mono text-neutral-400 select-none"
        style={{ backgroundColor: themeConfig?.surfaceColor || '#121215' }}
      >
        px
      </div>

      <div
        data-testid="top-ruler"
        onPointerDown={e => {
          if (e.button === 0 && onStartRulerGuideDrag) {
            e.stopPropagation();
            onStartRulerGuideDrag('horizontal', e);
          }
        }}
        title={tr('Arrastra hacia abajo para crear una guía horizontal', 'Drag down to create a horizontal guide')}
        className="absolute top-0 left-5 right-0 h-5 border-b border-neutral-800 z-30 overflow-hidden pointer-events-auto cursor-ns-resize select-none"
        style={{ backgroundColor: themeConfig?.surfaceColor || '#141418' }}
      >
        <svg className="w-full h-full block pointer-events-none">
          <rect
            x={pan.x - 20}
            y={0}
            width={document.width * zoom}
            height={20}
            fill={themeConfig?.surfaceColor ? `${themeConfig.surfaceColor}ee` : '#202027'}
          />
          <line x1={pan.x - 20} y1={0} x2={pan.x - 20} y2={20} stroke={accent} strokeWidth={1} />
          <line
            x1={pan.x - 20 + document.width * zoom}
            y1={0}
            x2={pan.x - 20 + document.width * zoom}
            y2={20}
            stroke={accent}
            strokeWidth={1}
            strokeDasharray="2,2"
          />
          {rulerTicks.topTicks.map((tick, i) =>
            tick.isMajor ? (
              <g key={`top_maj_${i}`}>
                <line
                  x1={tick.x}
                  y1={tick.docVal === 0 ? 0 : 8}
                  x2={tick.x}
                  y2={20}
                  stroke={tick.docVal === 0 ? accent : 'var(--camaleon-text-muted, #6b7280)'}
                  strokeWidth={tick.docVal === 0 ? 1.5 : 1}
                />
                <text
                  x={tick.x + 3}
                  y={11}
                  fontSize={9}
                  fontFamily="monospace"
                  fill={tick.docVal === 0 ? accent : 'var(--camaleon-text-muted, #9ca3af)'}
                  className="select-none font-medium"
                >
                  {tick.docVal}
                </text>
              </g>
            ) : (
              <line
                key={`top_min_${i}`}
                x1={tick.x}
                y1={14}
                x2={tick.x}
                y2={20}
                stroke="#4b5563"
                strokeWidth={1}
              />
            )
          )}
        </svg>
        <div
          ref={topRulerHairlineRef}
          className="pointer-events-none absolute top-0 left-0 h-5 w-[7px] -ml-[3px]"
          style={{ display: 'none', willChange: 'transform', contain: 'strict' }}
        >
          <svg width={7} height={20} viewBox="-3.5 0 7 20" className="block">
            <line x1={0} y1={0} x2={0} y2={20} stroke={accent} strokeWidth={1.5} />
            <polygon points="-3,20 3,20 0,14" fill={accent} />
          </svg>
        </div>
      </div>

      <div
        data-testid="left-ruler"
        onPointerDown={e => {
          if (e.button === 0 && onStartRulerGuideDrag) {
            e.stopPropagation();
            onStartRulerGuideDrag('vertical', e);
          }
        }}
        title={tr('Arrastra hacia la derecha para crear una guía vertical', 'Drag right to create a vertical guide')}
        className="absolute top-5 left-0 bottom-0 w-5 border-r border-neutral-800 z-30 overflow-hidden pointer-events-auto cursor-ew-resize select-none"
        style={{ backgroundColor: themeConfig?.surfaceColor || '#141418' }}
      >
        <svg className="w-full h-full block pointer-events-none">
          <rect
            x={0}
            y={pan.y - 20}
            width={20}
            height={document.height * zoom}
            fill={themeConfig?.surfaceColor ? `${themeConfig.surfaceColor}ee` : '#202027'}
          />
          <line x1={0} y1={pan.y - 20} x2={20} y2={pan.y - 20} stroke={accent} strokeWidth={1} />
          <line
            x1={0}
            y1={pan.y - 20 + document.height * zoom}
            x2={20}
            y2={pan.y - 20 + document.height * zoom}
            stroke={accent}
            strokeWidth={1}
            strokeDasharray="2,2"
          />
          {rulerTicks.leftTicks.map((tick, i) =>
            tick.isMajor ? (
              <g key={`left_maj_${i}`}>
                <line
                  x1={tick.docVal === 0 ? 0 : 8}
                  y1={tick.y}
                  x2={20}
                  y2={tick.y}
                  stroke={tick.docVal === 0 ? accent : 'var(--camaleon-text-muted, #6b7280)'}
                  strokeWidth={tick.docVal === 0 ? 1.5 : 1}
                />
                <text
                  x={18}
                  y={tick.y - 3}
                  textAnchor="end"
                  fontSize={8}
                  fontFamily="monospace"
                  fill={tick.docVal === 0 ? accent : 'var(--camaleon-text-muted, #9ca3af)'}
                  className="select-none font-medium"
                  transform={`rotate(-90 18 ${tick.y - 3})`}
                >
                  {tick.docVal}
                </text>
              </g>
            ) : (
              <line
                key={`left_min_${i}`}
                x1={14}
                y1={tick.y}
                x2={20}
                y2={tick.y}
                stroke="#4b5563"
                strokeWidth={1}
              />
            )
          )}
        </svg>
        <div
          ref={leftRulerHairlineRef}
          className="pointer-events-none absolute top-0 left-0 w-5 h-[7px] -mt-[3px]"
          style={{ display: 'none', willChange: 'transform', contain: 'strict' }}
        >
          <svg width={20} height={7} viewBox="0 -3.5 20 7" className="block">
            <line x1={0} y1={0} x2={20} y2={0} stroke={accent} strokeWidth={1.5} />
            <polygon points="20,-3 20,3 14,0" fill={accent} />
          </svg>
        </div>
      </div>
    </>
  );
});
