import React, { useEffect, useState } from 'react';
import { computeHandleInverseScale } from '../../state/canvasInteractionMachine';
import { MotionBlurData } from '../../filters/types';

export interface MotionBlurCanvasState {
  data: MotionBlurData;
  onChangeCenter: (centerX: number, centerY: number) => void;
  onCommitCenter?: () => void;
}

interface MotionBlurCenterOverlayProps {
  docWidth: number;
  docHeight: number;
  zoom: number;
  state: MotionBlurCanvasState;
  clientToDoc: (clientX: number, clientY: number) => { x: number; y: number };
}

export const MotionBlurCenterOverlay: React.FC<MotionBlurCenterOverlayProps> = ({
  docWidth,
  docHeight,
  zoom,
  state,
  clientToDoc,
}) => {
  const [isDragging, setIsDragging] = useState(false);

  const cx = state.data.centerX * docWidth;
  const cy = state.data.centerY * docHeight;
  const invScale = computeHandleInverseScale(zoom);
  const r = 10 * invScale;
  const arm = 22 * invScale;
  const strokeW = Math.max(1, 1.5 * invScale);

  useEffect(() => {
    if (!isDragging) return;
    const onMove = (e: PointerEvent) => {
      const pt = clientToDoc(e.clientX, e.clientY);
      const nx = Math.max(0, Math.min(1, pt.x / Math.max(1, docWidth)));
      const ny = Math.max(0, Math.min(1, pt.y / Math.max(1, docHeight)));
      state.onChangeCenter(nx, ny);
    };
    const onUp = () => {
      setIsDragging(false);
      state.onCommitCenter?.();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
  }, [isDragging, clientToDoc, docWidth, docHeight, state]);

  // Show center handle cleanly for radial/zoom (and direction guide for linear)
  if (state.data.mode === 'linear') {
    const rad = (state.data.angle * Math.PI) / 180;
    const len = Math.max(24, state.data.distance * 0.5) * invScale;
    const dx = Math.cos(rad) * len;
    const dy = Math.sin(rad) * len;
    const midX = docWidth * 0.5;
    const midY = docHeight * 0.5;
    return (
      <g className="pointer-events-none" data-testid="motion-blur-linear-guide">
        <line
          x1={midX - dx}
          y1={midY - dy}
          x2={midX + dx}
          y2={midY + dy}
          stroke="#09090b"
          strokeOpacity={0.7}
          strokeWidth={strokeW * 2}
          strokeLinecap="round"
        />
        <line
          x1={midX - dx}
          y1={midY - dy}
          x2={midX + dx}
          y2={midY + dy}
          stroke="#38bdf8"
          strokeWidth={strokeW}
          strokeDasharray={`${4 * invScale} ${3 * invScale}`}
          strokeLinecap="round"
        />
      </g>
    );
  }

  return (
    <g
      data-testid="motion-blur-center-overlay"
      className="pointer-events-auto cursor-move"
      onPointerDown={e => {
        e.preventDefault();
        e.stopPropagation();
        try {
          e.currentTarget.setPointerCapture?.(e.pointerId);
        } catch {
          // ignore synthetic pointer capture failure
        }
        setIsDragging(true);
      }}
      onPointerMove={e => {
        if (!isDragging) return;
        e.stopPropagation();
        const pt = clientToDoc(e.clientX, e.clientY);
        const nx = Math.max(0, Math.min(1, pt.x / Math.max(1, docWidth)));
        const ny = Math.max(0, Math.min(1, pt.y / Math.max(1, docHeight)));
        state.onChangeCenter(nx, ny);
      }}
      onPointerUp={e => {
        if (!isDragging) return;
        e.stopPropagation();
        setIsDragging(false);
        state.onCommitCenter?.();
      }}
    >
      {/* Subtle concentric reference rings */}
      <circle
        cx={cx}
        cy={cy}
        r={r * 2.4}
        fill="none"
        stroke="#09090b"
        strokeOpacity={0.6}
        strokeWidth={strokeW * 1.8}
        className="pointer-events-none"
      />
      <circle
        cx={cx}
        cy={cy}
        r={r * 2.4}
        fill="none"
        stroke="#38bdf8"
        strokeOpacity={0.75}
        strokeWidth={strokeW * 0.9}
        strokeDasharray={`${4 * invScale} ${3 * invScale}`}
        className="pointer-events-none"
      />

      {/* Crosshair arms */}
      <line x1={cx - arm} y1={cy} x2={cx + arm} y2={cy} stroke="#09090b" strokeWidth={strokeW * 2.2} />
      <line x1={cx} y1={cy - arm} x2={cx} y2={cy + arm} stroke="#09090b" strokeWidth={strokeW * 2.2} />
      <line x1={cx - arm} y1={cy} x2={cx + arm} y2={cy} stroke="#38bdf8" strokeWidth={strokeW} />
      <line x1={cx} y1={cy - arm} x2={cx} y2={cy + arm} stroke="#38bdf8" strokeWidth={strokeW} />

      {/* Grab target */}
      <circle
        cx={cx}
        cy={cy}
        r={r}
        fill="#38bdf8"
        fillOpacity={isDragging ? 0.45 : 0.25}
        stroke="#ffffff"
        strokeWidth={strokeW * 1.2}
        data-testid="motion-blur-center-handle"
      />
    </g>
  );
};
