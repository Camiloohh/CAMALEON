import React from 'react';
import { Check, Magnet, X } from 'lucide-react';
import { CropBox, DocumentSettings, ToolType } from '../../types/editor';
import { ScaleHandleType } from '../../utils/jointBoundingBox';
import { SnapConfig } from '../../utils/snapping';

export interface CanvasCropOverlayProps {
  activeTool: ToolType;
  cropBox?: CropBox;
  document: DocumentSettings;
  uiInvScale: number;
  snapConfig?: SnapConfig;
  onUpdateSnapConfig?: (partial: Partial<SnapConfig>) => void;
  startCropDrag: (handle: ScaleHandleType | 'move', e: React.PointerEvent | React.MouseEvent) => void;
  onApplyCrop?: () => void;
  onCancelCrop?: () => void;
}

export const CanvasCropOverlay: React.FC<CanvasCropOverlayProps> = React.memo(({
  activeTool,
  cropBox,
  document,
  uiInvScale,
  snapConfig,
  onUpdateSnapConfig,
  startCropDrag,
  onApplyCrop,
  onCancelCrop,
}) => {
  if (activeTool !== 'crop' || !cropBox) return null;
  const isSnapActive = Boolean(snapConfig?.enabled ?? true);

  return (
    <div className="absolute inset-0 z-40 pointer-events-none overflow-visible">
      <div
        className="absolute bg-black/65 pointer-events-auto"
        style={{ left: 0, top: 0, width: document.width, height: Math.max(0, cropBox.y) }}
      />
      <div
        className="absolute bg-black/65 pointer-events-auto"
        style={{
          left: 0,
          top: Math.max(0, cropBox.y + cropBox.height),
          width: document.width,
          height: Math.max(0, document.height - (cropBox.y + cropBox.height)),
        }}
      />
      <div
        className="absolute bg-black/65 pointer-events-auto"
        style={{
          left: 0,
          top: Math.max(0, cropBox.y),
          width: Math.max(0, cropBox.x),
          height: Math.max(0, cropBox.height),
        }}
      />
      <div
        className="absolute bg-black/65 pointer-events-auto"
        style={{
          left: Math.max(0, cropBox.x + cropBox.width),
          top: Math.max(0, cropBox.y),
          width: Math.max(0, document.width - (cropBox.x + cropBox.width)),
          height: Math.max(0, cropBox.height),
        }}
      />

      <div
        className="absolute border-[var(--camaleon-accent)] border-solid shadow-[0_0_20px_color-mix(in_srgb,var(--camaleon-accent)_45%,transparent)] pointer-events-auto cursor-move select-none"
        style={{
          left: cropBox.x,
          top: cropBox.y,
          width: cropBox.width,
          height: cropBox.height,
          borderWidth: 2 * uiInvScale,
        }}
        data-crop-handle="move"
        onPointerDown={e => startCropDrag('move', e)}
      >
        <div className="absolute inset-0 grid grid-cols-3 grid-rows-3 pointer-events-none">
          <div className="border-r border-b border-white/40 border-dashed" />
          <div className="border-r border-b border-white/40 border-dashed" />
          <div className="border-b border-white/40 border-dashed" />
          <div className="border-r border-b border-white/40 border-dashed" />
          <div className="border-r border-b border-white/40 border-dashed" />
          <div className="border-b border-white/40 border-dashed" />
          <div className="border-r border-white/40 border-dashed" />
          <div className="border-r border-white/40 border-dashed" />
          <div />
        </div>

        <div
          className="absolute px-2 py-0.5 bg-[var(--camaleon-accent)] text-[11px] font-mono text-[var(--camaleon-accent-contrast)] font-bold rounded shadow-md pointer-events-none flex items-center gap-1.5 whitespace-nowrap"
          style={{
            left: 0,
            top: -8 * uiInvScale,
            transform: `translateY(-100%) scale(${uiInvScale})`,
            transformOrigin: 'bottom left',
          }}
        >
          <span>
            {Math.round(cropBox.width)} × {Math.round(cropBox.height)} px
          </span>
          <span className="text-[11px] opacity-80 font-normal">({cropBox.aspectRatio || 'libre'})</span>
        </div>

        <div
          data-crop-handle="nw"
          onPointerDown={e => { e.stopPropagation(); startCropDrag('nw', e); }}
          className="absolute w-5 h-5 bg-white border-2 border-[var(--camaleon-accent)] rounded-sm cursor-nwse-resize shadow-md hover:bg-[var(--camaleon-accent)]/25"
          style={{ left: 0, top: 0, transform: `translate(-50%, -50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
          title="Redimensionar esquina NW"
        />
        <div
          data-crop-handle="ne"
          onPointerDown={e => { e.stopPropagation(); startCropDrag('ne', e); }}
          className="absolute w-5 h-5 bg-white border-2 border-[var(--camaleon-accent)] rounded-sm cursor-nesw-resize shadow-md hover:bg-[var(--camaleon-accent)]/25"
          style={{ right: 0, top: 0, transform: `translate(50%, -50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
          title="Redimensionar esquina NE"
        />
        <div
          data-crop-handle="se"
          onPointerDown={e => { e.stopPropagation(); startCropDrag('se', e); }}
          className="absolute w-5 h-5 bg-white border-2 border-[var(--camaleon-accent)] rounded-sm cursor-nwse-resize shadow-md hover:bg-[var(--camaleon-accent)]/25"
          style={{ right: 0, bottom: 0, transform: `translate(50%, 50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
          title="Redimensionar esquina SE"
        />
        <div
          data-crop-handle="sw"
          onPointerDown={e => { e.stopPropagation(); startCropDrag('sw', e); }}
          className="absolute w-5 h-5 bg-white border-2 border-[var(--camaleon-accent)] rounded-sm cursor-nesw-resize shadow-md hover:bg-[var(--camaleon-accent)]/25"
          style={{ left: 0, bottom: 0, transform: `translate(-50%, 50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
          title="Redimensionar esquina SW"
        />
        <div
          data-crop-handle="n"
          onPointerDown={e => { e.stopPropagation(); startCropDrag('n', e); }}
          className="absolute w-6 h-4 bg-white border-2 border-[var(--camaleon-accent)] rounded-sm cursor-ns-resize shadow-md hover:bg-[var(--camaleon-accent)]/25"
          style={{ left: '50%', top: 0, transform: `translate(-50%, -50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
          title="Redimensionar borde superior"
        />
        <div
          data-crop-handle="s"
          onPointerDown={e => { e.stopPropagation(); startCropDrag('s', e); }}
          className="absolute w-6 h-4 bg-white border-2 border-[var(--camaleon-accent)] rounded-sm cursor-ns-resize shadow-md hover:bg-[var(--camaleon-accent)]/25"
          style={{ left: '50%', bottom: 0, transform: `translate(-50%, 50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
          title="Redimensionar borde inferior"
        />
        <div
          data-crop-handle="e"
          onPointerDown={e => { e.stopPropagation(); startCropDrag('e', e); }}
          className="absolute w-4 h-6 bg-white border-2 border-[var(--camaleon-accent)] rounded-sm cursor-ew-resize shadow-md hover:bg-[var(--camaleon-accent)]/25"
          style={{ right: 0, top: '50%', transform: `translate(50%, -50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
          title="Redimensionar lateral derecho"
        />
        <div
          data-crop-handle="w"
          onPointerDown={e => { e.stopPropagation(); startCropDrag('w', e); }}
          className="absolute w-4 h-6 bg-white border-2 border-[var(--camaleon-accent)] rounded-sm cursor-ew-resize shadow-md hover:bg-[var(--camaleon-accent)]/25"
          style={{ left: 0, top: '50%', transform: `translate(-50%, -50%) scale(${uiInvScale})`, transformOrigin: 'center' }}
          title="Redimensionar lateral izquierdo"
        />

        {(() => {
          const placeInsideBottom = cropBox.y + cropBox.height + 56 * uiInvScale > document.height;
          return (
            <div
              data-testid="crop-floating-actions"
              className="absolute flex items-center gap-1.5 bg-neutral-900/95 border border-neutral-700 p-1 rounded-lg shadow-2xl backdrop-blur-sm pointer-events-auto whitespace-nowrap"
              style={{
                left: '50%',
                bottom: placeInsideBottom ? 12 * uiInvScale : -10 * uiInvScale,
                transform: placeInsideBottom
                  ? `translate(-50%, 0) scale(${uiInvScale})`
                  : `translate(-50%, 100%) scale(${uiInvScale})`,
                transformOrigin: placeInsideBottom ? 'bottom center' : 'top center',
              }}
            >
          {onUpdateSnapConfig && (
            <button
              type="button"
              data-testid="crop-overlay-snap-toggle"
              onClick={e => {
                e.stopPropagation();
                onUpdateSnapConfig(
                  isSnapActive
                    ? { enabled: false }
                    : { enabled: true, snapToCanvas: true }
                );
              }}
              className={`px-2 py-1 rounded text-[11px] font-medium flex items-center gap-1 border transition cursor-pointer ${
                isSnapActive
                  ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/60 text-[var(--camaleon-accent)]'
                  : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-neutral-200'
              }`}
              title="Ajustar recorte automáticamente a los bordes del lienzo y guías (Ctrl para omitir temporalmente)"
            >
              <Magnet className="w-3.5 h-3.5" />
              <span>Ajustar</span>
            </button>
          )}
          <button
            type="button"
            onClick={e => { e.stopPropagation(); onApplyCrop?.(); }}
            className="px-2.5 py-1 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] rounded text-[11px] font-bold flex items-center gap-1 shadow transition active:scale-95"
            title="Confirmar recorte"
          >
            <Check className="w-3.5 h-3.5 stroke-[2.5]" />
            <span>Aplicar</span>
          </button>
          <button
            type="button"
            onClick={e => { e.stopPropagation(); onCancelCrop?.(); }}
            className="px-2 py-1 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 rounded text-[11px] flex items-center gap-1 transition cursor-pointer whitespace-nowrap"
            title="Cancelar recorte"
          >
            <X className="w-3.5 h-3.5" />
            <span>Cancelar</span>
          </button>
        </div>
          );
        })()}
      </div>
    </div>
  );
});

