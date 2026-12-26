import React, { useEffect, useState } from 'react';
import { computeHandleInverseScale } from '../../state/canvasInteractionMachine';
import type {
  FieldBlurData,
  ChromaticAberrationData,
  LensFlareData,
  PrismDispersionData,
  TiltShiftData,
  VignetteData,
} from '../../filters/types';

export type CreativeCanvasFilterData =
  | FieldBlurData
  | LensFlareData
  | VignetteData
  | TiltShiftData
  | ChromaticAberrationData
  | PrismDispersionData;

export interface CreativeFilterCanvasOverlayState {
  data: CreativeCanvasFilterData;
  onPatchData: (partial: Partial<CreativeCanvasFilterData>) => void;
  onCommit?: () => void;
}

interface CreativeFilterOverlayProps {
  docWidth: number;
  docHeight: number;
  zoom: number;
  state: CreativeFilterCanvasOverlayState;
  clientToDoc: (clientX: number, clientY: number) => { x: number; y: number };
}

type DragKind =
  | number
  | null
  | 'center'
  | 'flare-target'
  | 'vignette-radius'
  | 'tilt-angle';

export const CreativeFilterOverlay: React.FC<CreativeFilterOverlayProps> = ({
  docWidth,
  docHeight,
  zoom,
  state,
  clientToDoc,
}) => {
  const [dragKind, setDragKind] = useState<DragKind>(null);
  const d = state.data;

  const invScale = computeHandleInverseScale(zoom);
  const r = 9 * invScale;
  const arm = 20 * invScale;
  const strokeW = Math.max(1, 1.5 * invScale);

  const cx = d.type === 'field-blur' ? 0 : d.centerX * docWidth;
  const cy = d.type === 'field-blur' ? 0 : d.centerY * docHeight;

  useEffect(() => {
    if (dragKind === null) return;
    const onMove = (e: PointerEvent) => {
      const pt = clientToDoc(e.clientX, e.clientY);
      const nx = pt.x / Math.max(1, docWidth);
      const ny = pt.y / Math.max(1, docHeight);

      if (typeof dragKind === 'number' && d.type === 'field-blur') {
        state.onPatchData({ pins: d.pins.map((pin, i) => i !== dragKind ? pin : {
          ...pin, x: Math.min(1, Math.max(0, nx)), y: Math.min(1, Math.max(0, ny)),
        }) });
      } else if (dragKind === 'center') {
        const minC = d.type === 'lens-flare' ? -0.25 : 0;
        const maxC = d.type === 'lens-flare' ? 1.25 : 1;
        state.onPatchData({
          centerX: Math.max(minC, Math.min(maxC, nx)),
          centerY: Math.max(minC, Math.min(maxC, ny)),
        });
      } else if (dragKind === 'flare-target' && d.type === 'lens-flare') {
        state.onPatchData({
          targetX: Math.max(-0.25, Math.min(1.25, nx)),
          targetY: Math.max(-0.25, Math.min(1.25, ny)),
        });
      } else if (dragKind === 'vignette-radius' && d.type === 'vignette') {
        const dx = (pt.x - cx) / Math.max(1, docWidth * 0.5);
        const dy = (pt.y - cy) / Math.max(1, docHeight * 0.5);
        const radPct = Math.round(Math.max(10, Math.min(120, Math.hypot(dx, dy) * 100)));
        state.onPatchData({ radius: radPct });
      } else if (dragKind === 'tilt-angle' && d.type === 'tilt-shift') {
        const deg = Math.round((Math.atan2(pt.y - cy, pt.x - cx) * 180) / Math.PI);
        state.onPatchData({ angle: Math.max(-180, Math.min(180, deg)) });
      }
    };
    const onUp = () => {
      setDragKind(null);
      state.onCommit?.();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [dragKind, clientToDoc, docWidth, docHeight, cx, cy, d, state]);

  const startDrag = (kind: Exclude<DragKind, null>, e: React.PointerEvent<SVGElement>) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture?.(e.pointerId);
    } catch {
      // ignore synthetic pointer capture failure
    }
    setDragKind(kind);
  };

  if (d.type === 'field-blur') {
    return <g data-testid="field-blur-overlay" pointerEvents="all" style={{ touchAction: 'none' }}>
      <rect width={docWidth} height={docHeight} fill="transparent" cursor="crosshair"
        onPointerDown={e => {
          if (e.button !== 0 || d.pins.length >= 16) return;
          const pos = clientToDoc(e.clientX, e.clientY);
          const pin = { x: pos.x / docWidth, y: pos.y / docHeight, radius: 15 };
          state.onPatchData({ pins: [...d.pins, pin], selected: d.pins.length });
          startDrag(d.pins.length, e);
        }} />
      {d.pins.map((pin, i) => (
        <g key={i} transform={`translate(${pin.x * docWidth} ${pin.y * docHeight})`}
          cursor="move" onPointerDown={e => {
            state.onPatchData({ selected: i });
            startDrag(i, e);
          }}>
          <circle r={r} fill={i === d.selected ? 'var(--camaleon-accent)' : '#222'} stroke="white" strokeWidth={strokeW} />
          <text textAnchor="middle" dominantBaseline="central" fontSize={r * 1.15} fill="white">{i + 1}</text>
        </g>
      ))}
    </g>;
  }

  if (d.type === 'lens-flare') {
    const tx = d.targetX * docWidth;
    const ty = d.targetY * docHeight;
    return (
      <g data-testid="creative-overlay-lens-flare">
        {/* Optical axis line */}
        <line
          x1={cx}
          y1={cy}
          x2={tx}
          y2={ty}
          stroke="#09090b"
          strokeOpacity={0.6}
          strokeWidth={strokeW * 2}
          className="pointer-events-none"
        />
        <line
          x1={cx}
          y1={cy}
          x2={tx}
          y2={ty}
          stroke="#fde047"
          strokeOpacity={0.85}
          strokeWidth={strokeW}
          strokeDasharray={`${5 * invScale} ${4 * invScale}`}
          className="pointer-events-none"
        />

        {/* Target iris axis handle */}
        <g
          className="pointer-events-auto cursor-move"
          onPointerDown={e => startDrag('flare-target', e)}
          data-testid="lens-flare-target-handle"
        >
          <circle
            cx={tx}
            cy={ty}
            r={r * 0.85}
            fill="#f59e0b"
            fillOpacity={dragKind === 'flare-target' ? 0.55 : 0.3}
            stroke="#ffffff"
            strokeWidth={strokeW * 1.1}
          />
          <circle cx={tx} cy={ty} r={2.2 * invScale} fill="#ffffff" className="pointer-events-none" />
        </g>

        {/* Origin flare handle */}
        <g
          className="pointer-events-auto cursor-move"
          onPointerDown={e => startDrag('center', e)}
          data-testid="lens-flare-origin-handle"
        >
          <line x1={cx - arm} y1={cy} x2={cx + arm} y2={cy} stroke="#09090b" strokeWidth={strokeW * 2.2} />
          <line x1={cx} y1={cy - arm} x2={cx} y2={cy + arm} stroke="#09090b" strokeWidth={strokeW * 2.2} />
          <line x1={cx - arm} y1={cy} x2={cx + arm} y2={cy} stroke="#fde047" strokeWidth={strokeW} />
          <line x1={cx} y1={cy - arm} x2={cx} y2={cy + arm} stroke="#fde047" strokeWidth={strokeW} />
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="#fde047"
            fillOpacity={dragKind === 'center' ? 0.5 : 0.25}
            stroke="#ffffff"
            strokeWidth={strokeW * 1.25}
          />
        </g>
      </g>
    );
  }

  if (d.type === 'vignette') {
    const rx = (d.radius / 100) * docWidth * 0.5;
    const ry = d.respectAspectRatio ? (d.radius / 100) * docHeight * 0.5 : rx;
    const rimX = cx + rx;
    const rimY = cy;
    return (
      <g data-testid="creative-overlay-vignette">
        <ellipse
          cx={cx}
          cy={cy}
          rx={Math.max(4, rx)}
          ry={Math.max(4, ry)}
          fill="none"
          stroke="#09090b"
          strokeOpacity={0.65}
          strokeWidth={strokeW * 2}
          className="pointer-events-none"
        />
        <ellipse
          cx={cx}
          cy={cy}
          rx={Math.max(4, rx)}
          ry={Math.max(4, ry)}
          fill="none"
          stroke="var(--camaleon-accent)"
          strokeOpacity={0.85}
          strokeWidth={strokeW}
          strokeDasharray={`${5 * invScale} ${4 * invScale}`}
          className="pointer-events-none"
        />
        <circle
          cx={rimX}
          cy={rimY}
          r={r * 0.78}
          fill="var(--camaleon-accent)"
          fillOpacity={0.35}
          stroke="#ffffff"
          strokeWidth={strokeW}
          className="pointer-events-auto cursor-ew-resize"
          onPointerDown={e => startDrag('vignette-radius', e)}
          data-testid="vignette-radius-handle"
        />
        <g
          className="pointer-events-auto cursor-move"
          onPointerDown={e => startDrag('center', e)}
          data-testid="vignette-center-handle"
        >
          <line x1={cx - arm * 0.75} y1={cy} x2={cx + arm * 0.75} y2={cy} stroke="var(--camaleon-accent)" strokeWidth={strokeW} />
          <line x1={cx} y1={cy - arm * 0.75} x2={cx} y2={cy + arm * 0.75} stroke="var(--camaleon-accent)" strokeWidth={strokeW} />
          <circle cx={cx} cy={cy} r={r * 0.85} fill="var(--camaleon-accent)" fillOpacity={0.25} stroke="#ffffff" strokeWidth={strokeW} />
        </g>
      </g>
    );
  }

  if (d.type === 'tilt-shift') {
    if (d.mode === 'radial') {
      const fr = (d.focusWidth / 100) * Math.min(docWidth, docHeight) * 0.5;
      return (
        <g data-testid="creative-overlay-tilt-shift-radial">
          <circle
            cx={cx}
            cy={cy}
            r={Math.max(8, fr)}
            fill="none"
            stroke="#38bdf8"
            strokeOpacity={0.85}
            strokeWidth={strokeW}
            strokeDasharray={`${5 * invScale} ${4 * invScale}`}
            className="pointer-events-none"
          />
          <g
            className="pointer-events-auto cursor-move"
            onPointerDown={e => startDrag('center', e)}
            data-testid="tilt-shift-center-handle"
          >
            <circle cx={cx} cy={cy} r={r} fill="#38bdf8" fillOpacity={0.3} stroke="#ffffff" strokeWidth={strokeW} />
          </g>
        </g>
      );
    }

    const angRad = (d.angle * Math.PI) / 180;
    const dx = Math.cos(angRad);
    const dy = Math.sin(angRad);
    const nx = -dy;
    const ny = dx;
    const span = Math.hypot(docWidth, docHeight) * 0.45;
    const halfBand = (d.focusWidth / 100) * Math.min(docWidth, docHeight) * 0.5;
    const rotArm = Math.min(docWidth, docHeight) * 0.22;
    const rotHx = cx + dx * rotArm;
    const rotHy = cy + dy * rotArm;

    return (
      <g data-testid="creative-overlay-tilt-shift-linear">
        {[-1, 1].map(sign => {
          const ox = nx * halfBand * sign;
          const oy = ny * halfBand * sign;
          return (
            <line
              key={sign}
              x1={cx + ox - dx * span}
              y1={cy + oy - dy * span}
              x2={cx + ox + dx * span}
              y2={cy + oy + dy * span}
              stroke="#38bdf8"
              strokeOpacity={0.85}
              strokeWidth={strokeW}
              strokeDasharray={`${6 * invScale} ${4 * invScale}`}
              className="pointer-events-none"
            />
          );
        })}
        <line
          x1={cx}
          y1={cy}
          x2={rotHx}
          y2={rotHy}
          stroke="#38bdf8"
          strokeOpacity={0.65}
          strokeWidth={strokeW}
          className="pointer-events-none"
        />
        <circle
          cx={rotHx}
          cy={rotHy}
          r={r * 0.8}
          fill="#38bdf8"
          fillOpacity={0.35}
          stroke="#ffffff"
          strokeWidth={strokeW}
          className="pointer-events-auto cursor-grab"
          onPointerDown={e => startDrag('tilt-angle', e)}
          data-testid="tilt-shift-angle-handle"
        />
        <g
          className="pointer-events-auto cursor-move"
          onPointerDown={e => startDrag('center', e)}
          data-testid="tilt-shift-center-handle"
        >
          <circle cx={cx} cy={cy} r={r} fill="#38bdf8" fillOpacity={0.3} stroke="#ffffff" strokeWidth={strokeW} />
        </g>
      </g>
    );
  }

  // Chromatic Aberration (optical/radial) & Prism Dispersion center handle
  if (d.type === 'chromatic-aberration' && d.mode !== 'optical' && d.mode !== 'radial') {
    return null;
  }

  const accent = d.type === 'prism-dispersion' ? '#a5b4fc' : '#fb7185';
  return (
    <g
      data-testid={`creative-overlay-${d.type}`}
      className="pointer-events-auto cursor-move"
      onPointerDown={e => startDrag('center', e)}
    >
      <line x1={cx - arm} y1={cy} x2={cx + arm} y2={cy} stroke="#09090b" strokeWidth={strokeW * 2} />
      <line x1={cx} y1={cy - arm} x2={cx} y2={cy + arm} stroke="#09090b" strokeWidth={strokeW * 2} />
      <line x1={cx - arm} y1={cy} x2={cx + arm} y2={cy} stroke={accent} strokeWidth={strokeW} />
      <line x1={cx} y1={cy - arm} x2={cx} y2={cy + arm} stroke={accent} strokeWidth={strokeW} />
      <circle cx={cx} cy={cy} r={r} fill={accent} fillOpacity={0.28} stroke="#ffffff" strokeWidth={strokeW} />
    </g>
  );
};
