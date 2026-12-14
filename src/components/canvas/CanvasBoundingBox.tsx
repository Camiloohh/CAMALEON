import React from 'react';
import { RotateCw } from 'lucide-react';
import { FreeTransformState, ToolType } from '../../types/editor';
import { ScaleHandleType } from '../../utils/jointBoundingBox';
import {
  FreeTransformSubMode,
  isNonRectangularQuad,
  QuadCorners,
} from '../../utils/perspectiveTransform';
import { RotateDragState, SelectionBoxState } from './types';

export interface CanvasBoundingBoxProps {
  selectionBox: SelectionBoxState | null;
  activeTool: ToolType;
  uiInvScale: number;
  rotateDrag: RotateDragState | null;
  freeTransform?: FreeTransformState | null;
  bboxDivRef: React.RefObject<HTMLDivElement | null>;
  bboxDimTextRef: React.RefObject<HTMLSpanElement | null>;
  bboxRotTextRef: React.RefObject<HTMLSpanElement | null>;
  startMove: (e: React.PointerEvent | React.MouseEvent) => void;
  startScale: (handle: ScaleHandleType, e: React.PointerEvent | React.MouseEvent) => void;
  startRotate: (e: React.PointerEvent | React.MouseEvent) => void;
  onUpdateFreeTransform?: (updates: Partial<FreeTransformState>) => void;
  onCommitFreeTransform?: () => void;
  onCancelFreeTransform?: () => void;
}

export const FT_MODES: Array<{ id: FreeTransformSubMode; label: string; title: string }> = [
  { id: 'free', label: 'Normal', title: 'Escalar y rotar libremente' },
  { id: 'skew', label: 'Sesgar', title: 'Sesgar lados paralelamente (o Ctrl+arrastrar lado)' },
  { id: 'distort', label: 'Distorsionar', title: 'Mover esquinas independientes (o Ctrl+arrastrar esquina)' },
  { id: 'perspective', label: 'Perspectiva', title: 'Perspectiva simétrica (o Ctrl+Shift+arrastrar esquina)' },
];

export const CanvasBoundingBox: React.FC<CanvasBoundingBoxProps> = React.memo(({
  selectionBox,
  activeTool,
  uiInvScale,
  rotateDrag,
  freeTransform,
  bboxDivRef,
  bboxDimTextRef,
  bboxRotTextRef,
  startMove,
  startScale,
  startRotate,
}) => {
  if (!selectionBox) return null;

  const activeFtMode: FreeTransformSubMode = freeTransform?.transformMode ?? 'free';
  const quadCorners =
    selectionBox.targetType === 'freeTransform' && freeTransform?.quadCorners
      ? (freeTransform.quadCorners as QuadCorners)
      : null;
  const isProjectiveQuad = Boolean(quadCorners && isNonRectangularQuad(quadCorners));

  const localQuad = quadCorners
    ? quadCorners.map(pt => ({
        x: pt.x - selectionBox.x,
        y: pt.y - selectionBox.y,
      }))
    : null;

  const midPt = (a: { x: number; y: number }, b: { x: number; y: number }) => ({
    x: (a.x + b.x) * 0.5,
    y: (a.y + b.y) * 0.5,
  });

  const handlePositions: Record<ScaleHandleType, { x: number; y: number }> | null = localQuad
    ? {
        nw: localQuad[0],
        ne: localQuad[1],
        se: localQuad[2],
        sw: localQuad[3],
        n: midPt(localQuad[0], localQuad[1]),
        e: midPt(localQuad[1], localQuad[2]),
        s: midPt(localQuad[2], localQuad[3]),
        w: midPt(localQuad[3], localQuad[0]),
      }
    : null;

  return (
    <div
      ref={bboxDivRef}
      data-testid="bounding-box"
      data-target-type={selectionBox.targetType}
      data-is-multi={selectionBox.isMulti ? 'true' : 'false'}
      data-elements-count={selectionBox.elements?.length || 0}
      data-ui-scale={uiInvScale.toFixed(2)}
      data-ft-mode={selectionBox.targetType === 'freeTransform' ? activeFtMode : undefined}
      className={`absolute ${
        isProjectiveQuad ? 'border-transparent shadow-none' : ''
      } border-solid pointer-events-none z-30`}
      style={{
        left: selectionBox.x,
        top: selectionBox.y,
        width: selectionBox.width,
        height: selectionBox.height,
        borderColor: isProjectiveQuad
          ? undefined
          : selectionBox.targetType === 'freeTransform'
          ? 'var(--camaleon-accent)'
          : 'var(--camaleon-selection)',
        boxShadow: isProjectiveQuad
          ? undefined
          : selectionBox.targetType === 'freeTransform'
          ? '0 0 15px color-mix(in srgb, var(--camaleon-accent) 42%, transparent)'
          : '0 0 8px color-mix(in srgb, var(--camaleon-selection) 36%, transparent)',
        borderWidth: isProjectiveQuad ? 0 : (selectionBox.targetType === 'freeTransform' ? 2 : 1.5) * uiInvScale,
        transform: !isProjectiveQuad && selectionBox.rotation ? `rotate(${selectionBox.rotation}deg)` : undefined,
        transformOrigin: 'center',
      }}
    >
      {/* Projective Quad SVG Outline + Draggable Perimeter */}
      {isProjectiveQuad && localQuad && (
        <svg
          data-testid="perspective-quad-svg"
          width={Math.max(1, selectionBox.width)}
          height={Math.max(1, selectionBox.height)}
          className="absolute inset-0 overflow-visible pointer-events-none"
        >
          <polygon
            points={localQuad.map(p => `${p.x},${p.y}`).join(' ')}
            fill="color-mix(in srgb, var(--camaleon-accent) 7%, transparent)"
            stroke="var(--camaleon-accent)"
            strokeWidth={2 * uiInvScale}
          />
          <polygon
            points={localQuad.map(p => `${p.x},${p.y}`).join(' ')}
            fill="transparent"
            stroke="transparent"
            strokeWidth={12 * uiInvScale}
            className="pointer-events-auto cursor-move"
            onPointerDown={startMove}
          />
        </svg>
      )}

      {!isProjectiveQuad && (activeTool === 'select' || selectionBox.targetType === 'freeTransform') && (
        <>
          <div
            onPointerDown={startMove}
            className="absolute left-0 right-0 cursor-move pointer-events-auto"
            style={{ top: -4 * uiInvScale, height: 8 * uiInvScale }}
            title="Arrastrar para mover"
          />
          <div
            onPointerDown={startMove}
            className="absolute left-0 right-0 cursor-move pointer-events-auto"
            style={{ bottom: -4 * uiInvScale, height: 8 * uiInvScale }}
            title="Arrastrar para mover"
          />
          <div
            onPointerDown={startMove}
            className="absolute top-0 bottom-0 cursor-move pointer-events-auto"
            style={{ left: -4 * uiInvScale, width: 8 * uiInvScale }}
            title="Arrastrar para mover"
          />
          <div
            onPointerDown={startMove}
            className="absolute top-0 bottom-0 cursor-move pointer-events-auto"
            style={{ right: -4 * uiInvScale, width: 8 * uiInvScale }}
            title="Arrastrar para mover"
          />
        </>
      )}

      <div
        className="absolute flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono tracking-tight font-medium text-neutral-100 bg-neutral-900/90 border border-[var(--camaleon-selection)]/35 shadow-md backdrop-blur-md pointer-events-none select-none whitespace-nowrap z-40"
        style={{
          left: '50%',
          top: -42 * uiInvScale,
          transform: `translate(-50%, -100%) scale(${uiInvScale})`,
          transformOrigin: 'bottom center',
        }}
      >
        <span ref={bboxDimTextRef}>
          {Math.round(selectionBox.width)} × {Math.round(selectionBox.height)} px
        </span>
        {selectionBox.isMulti && (
          <span className="text-[var(--camaleon-selection)] font-semibold">
            · {selectionBox.elements?.length || 0} capas
          </span>
        )}
        {(selectionBox.rotation || rotateDrag) && !isProjectiveQuad && (
          <span ref={bboxRotTextRef} className="text-[var(--camaleon-selection)] font-semibold">
            · {Math.round(selectionBox.rotation || 0)}°
          </span>
        )}
      </div>

      <div
        className="absolute w-4 h-4 pointer-events-none flex items-center justify-center"
        style={{
          left: '50%',
          top: '50%',
          transform: `translate(-50%, -50%) scale(${uiInvScale})`,
          transformOrigin: 'center',
        }}
      >
        <div className="w-3 h-0.5 bg-[var(--camaleon-selection)]/80 absolute" />
        <div className="h-3 w-0.5 bg-[var(--camaleon-selection)]/80 absolute" />
        <div className="w-2 h-2 rounded-full border border-[var(--camaleon-selection)] absolute" />
      </div>

      {!isProjectiveQuad && (
        <>
          <div
            className="absolute flex flex-col items-center pointer-events-auto"
            style={{
              left: '50%',
              top: 0,
              transform: `translate(-50%, -100%) scale(${uiInvScale})`,
              transformOrigin: 'bottom center',
            }}
          >
            <div
              data-testid="bbox-handle-rotate"
              onPointerDown={startRotate}
              className="w-4 h-4 bg-white border-2 border-[var(--camaleon-selection)] rounded-full cursor-grab active:cursor-grabbing hover:scale-125 shadow-md flex items-center justify-center transition-transform"
              title="Girar / Rotar (Shift para pasos de 15°)"
            >
              <RotateCw className="w-2.5 h-2.5 text-[var(--camaleon-selection)] stroke-[2.5]" />
            </div>
            <div className="w-0.5 h-3.5 bg-[var(--camaleon-selection)]/75" />
          </div>

          {/* Corner Rotation Trigger Zones */}
          <div
            onPointerDown={startRotate}
            className="absolute w-5 h-5 cursor-crosshair pointer-events-auto hover:bg-[var(--camaleon-selection)]/20 rounded-full"
            style={{ left: 0, top: 0, transform: `translate(-115%, -115%) scale(${uiInvScale})`, transformOrigin: 'center' }}
            title="Girar / Rotar"
          />
          <div
            onPointerDown={startRotate}
            className="absolute w-5 h-5 cursor-crosshair pointer-events-auto hover:bg-[var(--camaleon-selection)]/20 rounded-full"
            style={{ right: 0, top: 0, transform: `translate(115%, -115%) scale(${uiInvScale})`, transformOrigin: 'center' }}
            title="Girar / Rotar"
          />
          <div
            onPointerDown={startRotate}
            className="absolute w-5 h-5 cursor-crosshair pointer-events-auto hover:bg-[var(--camaleon-selection)]/20 rounded-full"
            style={{ right: 0, bottom: 0, transform: `translate(115%, 115%) scale(${uiInvScale})`, transformOrigin: 'center' }}
            title="Girar / Rotar"
          />
          <div
            onPointerDown={startRotate}
            className="absolute w-5 h-5 cursor-crosshair pointer-events-auto hover:bg-[var(--camaleon-selection)]/20 rounded-full"
            style={{ left: 0, bottom: 0, transform: `translate(-115%, 115%) scale(${uiInvScale})`, transformOrigin: 'center' }}
            title="Girar / Rotar"
          />
        </>
      )}

      {/* 8 Resize / Projective Handles */}
      {isProjectiveQuad && handlePositions ? (
        <>
          {(['nw', 'ne', 'se', 'sw'] as ScaleHandleType[]).map(h => (
            <div
              key={h}
              data-testid={`bbox-handle-${h}`}
              onPointerDown={e => startScale(h, e)}
              className="absolute w-3.5 h-3.5 bg-white border-2 border-[var(--camaleon-selection)] rounded-[1px] cursor-crosshair pointer-events-auto hover:bg-[var(--camaleon-selection)]/25 shadow-sm"
              style={{
                left: handlePositions[h].x,
                top: handlePositions[h].y,
                transform: `translate(-50%, -50%) scale(${uiInvScale})`,
                transformOrigin: 'center',
              }}
              title={`Ajustar esquina ${h.toUpperCase()}`}
            />
          ))}
          {(['n', 's', 'e', 'w'] as ScaleHandleType[]).map(h => (
            <div
              key={h}
              data-testid={`bbox-handle-${h}`}
              onPointerDown={e => startScale(h, e)}
              className="absolute w-3 h-3 bg-white border-[1.5px] border-[var(--camaleon-selection)] rounded-[1px] cursor-crosshair pointer-events-auto hover:bg-[var(--camaleon-selection)]/25 shadow-sm"
              style={{
                left: handlePositions[h].x,
                top: handlePositions[h].y,
                transform: `translate(-50%, -50%) scale(${uiInvScale})`,
                transformOrigin: 'center',
              }}
              title={`Ajustar lado ${h.toUpperCase()}`}
            />
          ))}
        </>
      ) : (
        <>
          <div
            data-testid="bbox-handle-nw"
            onPointerDown={e => startScale('nw', e)}
            className="absolute w-3.5 h-3.5 bg-white border-2 border-[var(--camaleon-selection)] rounded-[1px] cursor-nwse-resize pointer-events-auto hover:bg-[var(--camaleon-selection)]/25 shadow-sm"
            style={{ left: 0, top: 0, transform: `translate(-50%, -50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
            title="Escalar noroeste (NW)"
          />
          <div
            data-testid="bbox-handle-ne"
            onPointerDown={e => startScale('ne', e)}
            className="absolute w-3.5 h-3.5 bg-white border-2 border-[var(--camaleon-selection)] rounded-[1px] cursor-nesw-resize pointer-events-auto hover:bg-[var(--camaleon-selection)]/25 shadow-sm"
            style={{ right: 0, top: 0, transform: `translate(50%, -50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
            title="Escalar noreste (NE)"
          />
          <div
            data-testid="bbox-handle-se"
            onPointerDown={e => startScale('se', e)}
            className="absolute w-3.5 h-3.5 bg-white border-2 border-[var(--camaleon-selection)] rounded-[1px] cursor-nwse-resize pointer-events-auto hover:bg-[var(--camaleon-selection)]/25 shadow-sm"
            style={{ right: 0, bottom: 0, transform: `translate(50%, 50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
            title="Escalar sureste (SE)"
          />
          <div
            data-testid="bbox-handle-sw"
            onPointerDown={e => startScale('sw', e)}
            className="absolute w-3.5 h-3.5 bg-white border-2 border-[var(--camaleon-selection)] rounded-[1px] cursor-nesw-resize pointer-events-auto hover:bg-[var(--camaleon-selection)]/25 shadow-sm"
            style={{ left: 0, bottom: 0, transform: `translate(-50%, 50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
            title="Escalar suroeste (SW)"
          />
          <div
            data-testid="bbox-handle-n"
            onPointerDown={e => startScale('n', e)}
            className="absolute w-3.5 h-3 bg-white border-[1.5px] border-[var(--camaleon-selection)] rounded-[1px] cursor-ns-resize pointer-events-auto hover:bg-[var(--camaleon-selection)]/25 shadow-sm"
            style={{ left: '50%', top: 0, transform: `translate(-50%, -50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
            title="Escalar superior (N)"
          />
          <div
            data-testid="bbox-handle-s"
            onPointerDown={e => startScale('s', e)}
            className="absolute w-3.5 h-3 bg-white border-[1.5px] border-[var(--camaleon-selection)] rounded-[1px] cursor-ns-resize pointer-events-auto hover:bg-[var(--camaleon-selection)]/25 shadow-sm"
            style={{ left: '50%', bottom: 0, transform: `translate(-50%, 50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
            title="Escalar inferior (S)"
          />
          <div
            data-testid="bbox-handle-e"
            onPointerDown={e => startScale('e', e)}
            className="absolute w-3 h-3.5 bg-white border-[1.5px] border-[var(--camaleon-selection)] rounded-[1px] cursor-ew-resize pointer-events-auto hover:bg-[var(--camaleon-selection)]/25 shadow-sm"
            style={{ right: 0, top: '50%', transform: `translate(50%, -50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
            title="Escalar lateral derecho (E)"
          />
          <div
            data-testid="bbox-handle-w"
            onPointerDown={e => startScale('w', e)}
            className="absolute w-3 h-3.5 bg-white border-[1.5px] border-[var(--camaleon-selection)] rounded-[1px] cursor-ew-resize pointer-events-auto hover:bg-[var(--camaleon-selection)]/25 shadow-sm"
            style={{ left: 0, top: '50%', transform: `translate(-50%, -50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
            title="Escalar lateral izquierdo (W)"
          />
        </>
      )}
    </div>
  );
});

