import { gradientEnd, gradientStarHandle, gradientTrackPosition, hasGradientAspect } from '../../utils/gradientEditing';
import React from 'react';
import type { GradientLayerData } from '../../types/gradient';
import {
  computeGradientGeometryBasis,
  getSortedColorStops,
} from '../../utils/gradientEngine';
import { computeHandleInverseScale } from '../../state/canvasInteractionMachine';

export type GradientHandleKind =
  | 'center'
  | 'end'
  | 'rotate'
  | 'aspect'
  | 'star-inner';

interface GradientCanvasOverlayProps {
  data: GradientLayerData;
  zoom: number;
  isLiveDragging?: boolean;
  onHandlePointerDown: (e: React.PointerEvent, handle: GradientHandleKind) => void;
}

export const GradientCanvasOverlay: React.FC<GradientCanvasOverlayProps> = ({
  data,
  zoom,
  isLiveDragging = false,
  onHandlePointerDown,
}) => {
  const invScale = computeHandleInverseScale(zoom);
  const basis = computeGradientGeometryBasis(data);
  const strokeW = Math.max(1, 1.5 * invScale);
  const handleR = 6 * invScale;
  const stopDotR = 3.5 * invScale;

  // Rotation grip sits slightly past end point along axis
  const end = gradientEnd(data);
  const rotDist = 28 * invScale;
  const rotX = end.x + basis.ux * rotDist;
  const rotY = end.y + basis.uy * rotDist;

  // Aspect ratio perpendicular handle for radial/geometric shapes
  const showAspectHandle = hasGradientAspect(data);

  const perpX = -basis.uy;
  const perpY = basis.ux;
  const aspectDist = basis.radius * basis.aspectRatio;
  const aspectX = basis.centerX + perpX * aspectDist;
  const aspectY = basis.centerY + perpY * aspectDist;

  const showStarInner = data.shape === 'star';
  const { x: starInnerX, y: starInnerY } = gradientStarHandle(data);

  const sortedStops = getSortedColorStops(data.colorStops);
  if (data.reverse) sortedStops.reverse();
  const vecDx = end.x - data.centerX;
  const vecDy = end.y - data.centerY;

  return (
    <g className="pointer-events-auto" data-testid="gradient-canvas-overlay">
      {/* Contrast outer shadow line */}
      <line
        x1={data.centerX}
        y1={data.centerY}
        x2={end.x}
        y2={end.y}
        stroke="#000000"
        strokeOpacity={0.7}
        strokeWidth={strokeW * 2}
        strokeLinecap="round"
        className="pointer-events-none"
      />
      <line
        x1={data.centerX}
        y1={data.centerY}
        x2={end.x}
        y2={end.y}
        stroke="var(--camaleon-accent)"
        strokeWidth={strokeW}
        strokeDasharray={isLiveDragging ? `${4 * invScale} ${3 * invScale}` : undefined}
        strokeLinecap="round"
        className="pointer-events-none"
      />

      {/* Connector to Rotation Handle */}
      {!isLiveDragging && (
        <line
          x1={end.x}
          y1={end.y}
          x2={rotX}
          y2={rotY}
          stroke="#ffffff"
          strokeOpacity={0.75}
          strokeWidth={strokeW * 0.8}
          strokeDasharray={`${3 * invScale} ${2 * invScale}`}
          className="pointer-events-none"
        />
      )}

      {/* Connector to Perpendicular Aspect Handle */}
      {!isLiveDragging && showAspectHandle && (
        <>
          <line
            x1={basis.centerX}
            y1={basis.centerY}
            x2={aspectX}
            y2={aspectY}
            stroke="#38bdf8"
            strokeOpacity={0.75}
            strokeWidth={strokeW * 0.85}
            strokeDasharray={`${3 * invScale} ${3 * invScale}`}
            className="pointer-events-none"
          />
          <rect
            x={aspectX - handleR * 0.75}
            y={aspectY - handleR * 0.75}
            width={handleR * 1.5}
            height={handleR * 1.5}
            rx={1.5 * invScale}
            fill="#0f172a"
            stroke="#38bdf8"
            strokeWidth={strokeW}
            data-gradient-handle="aspect"
            className="cursor-pointer"
            onPointerDown={e => onHandlePointerDown(e, 'aspect')}
          />
        </>
      )}

      {/* Star Inner Radius Handle */}
      {!isLiveDragging && showStarInner && (
        <>
          <line
            x1={basis.centerX}
            y1={basis.centerY}
            x2={starInnerX}
            y2={starInnerY}
            stroke="#f59e0b"
            strokeOpacity={0.75}
            strokeWidth={strokeW * 0.85}
            strokeDasharray={`${2 * invScale} ${2 * invScale}`}
            className="pointer-events-none"
          />
          <circle
            cx={starInnerX}
            cy={starInnerY}
            r={handleR * 0.8}
            fill="#f59e0b"
            stroke="#09090b"
            strokeWidth={strokeW}
            data-gradient-handle="star-inner"
            className="cursor-pointer"
            onPointerDown={e => onHandlePointerDown(e, 'star-inner')}
          />
        </>
      )}

      {/* Color Stop Indicator Dots along Axis */}
      {!isLiveDragging &&
        sortedStops.slice(1, -1).map(stop => {
          const frac = gradientTrackPosition(stop.position, data.reverse) / 100;
          const sx = data.centerX + vecDx * frac;
          const sy = data.centerY + vecDy * frac;
          return (
            <circle
              key={stop.id}
              cx={sx}
              cy={sy}
              r={stopDotR}
              fill={stop.color}
              stroke="#09090b"
              strokeWidth={strokeW}
              className="pointer-events-none"
            />
          );
        })}

      {/* Center / Start Handle */}
      <circle
        cx={data.centerX}
        cy={data.centerY}
        r={handleR}
        fill={sortedStops[0]?.color || '#ffffff'}
        stroke="#09090b"
        strokeWidth={strokeW * 1.5}
        data-gradient-handle="center"
        className="cursor-move"
        onPointerDown={e => onHandlePointerDown(e, 'center')}
      />
      <circle
        cx={data.centerX}
        cy={data.centerY}
        r={handleR}
        fill="none"
        stroke="var(--camaleon-accent)"
        strokeWidth={strokeW * 0.85}
        className="pointer-events-none"
      />

      {/* End / Radius Handle */}
      <circle
        cx={end.x}
        cy={end.y}
        r={handleR}
        fill={sortedStops[sortedStops.length - 1]?.color || '#000000'}
        stroke="#09090b"
        strokeWidth={strokeW * 1.5}
        data-gradient-handle="end"
        className="cursor-crosshair"
        onPointerDown={e => onHandlePointerDown(e, 'end')}
      />
      <circle
        cx={end.x}
        cy={end.y}
        r={handleR}
        fill="none"
        stroke="#ffffff"
        strokeWidth={strokeW * 0.85}
        className="pointer-events-none"
      />

      {/* Rotation Grip Handle */}
      {!isLiveDragging && (
        <circle
          cx={rotX}
          cy={rotY}
          r={handleR * 0.72}
          fill="var(--camaleon-accent)"
          stroke="#09090b"
          strokeWidth={strokeW}
          data-gradient-handle="rotate"
          className="cursor-grab"
          onPointerDown={e => onHandlePointerDown(e, 'rotate')}
        />
      )}
    </g>
  );
};
