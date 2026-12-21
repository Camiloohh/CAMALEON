import React, { useEffect, useRef, useState } from 'react';
import { Columns2, Eye, Maximize2, Minus, Plus, Triangle } from 'lucide-react';
import { lensMapping, type LensProfile } from '../../../filters/rawLens';
import { maskSampler } from '../../../filters/rawColor';
import type { RawMask } from '../../../filters/cameraRaw';
import type { Preview } from './useRawPreview';
import { pixelLuma } from '../../../utils/adjustmentEngine';
import { srgbChannelToLinear } from '../../../utils/imageColorManagement';
import { useI18n } from '../../../i18n/useI18n';

export function Histogram({ frame, clip, toggle }: { frame?: Preview; clip: number; toggle: (v: number) => void }) {
  const { tr } = useI18n();
  const hist = frame?.hist;
  const top = hist ? Math.max(1, ...hist.red, ...hist.green, ...hist.blue) : 1;
  return <div className="raw-hist" data-testid="raw-histogram">
    <svg viewBox="0 0 256 76" preserveAspectRatio="none" className="w-full h-full" role="img" aria-label={tr('Histograma RGB', 'RGB Histogram')}>
      {[64, 128, 192].map(x => <path key={x} d={'M' + x + ' 0V76'} stroke="#ffffff25" strokeWidth=".75" />)}
      {hist && [hist.red, hist.green, hist.blue].map((values, i) =>
        <path key={i} d={'M0 76 ' + values.map((n, x) => 'L' + x + ' ' + (75 - 73 * Math.log1p(n) / Math.log1p(top)).toFixed(1)).join(' ') + ' V76 Z'}
          style={{ mixBlendMode: 'screen' }} opacity={.75} fill={['#fb4646', '#39cd78', '#427aff'][i]} />)}
    </svg>
    {[tr('Sombras recortadas', 'Clipped shadows'), tr('Luces recortadas', 'Clipped highlights')].map((title, i) => <button key={i} title={title} aria-label={title}
      onClick={() => toggle(clip ^ (1 << i))} aria-pressed={!!(clip & (1 << i))}
      className={'absolute top-1 p-1 text-neutral-400 hover:text-white aria-pressed:text-white ' + (i ? 'right-1' : 'left-1')}>
      <Triangle size={11} fill={clip & (1 << i) ? (i ? '#ff5858' : '#558bff') : 'none'} />
    </button>)}
  </div>;
}

type Props = {  
  lens?: LensProfile; base?: Preview; result?: Preview; clip: number; mask?: RawMask; overlay: boolean; pick: boolean;
  setWhite: (temperature: number, tint: number) => void; moveMask: (x: number, y: number) => void; error: boolean; busy: boolean;
};
function pixelIndex(x: number, y: number, width: number, height: number) {
  const col = Math.max(0, Math.min(width - 1, Math.floor(x * width)));
  const row = Math.max(0, Math.min(height - 1, Math.floor(y * height)));
  return (row * width + col) * 4;
}

export function RawViewer({ lens, base, result, clip, mask, overlay, pick, setWhite, moveMask, error, busy }: Props) {
  const { tr } = useI18n();
  const canvas = useRef<HTMLCanvasElement>(null), stage = useRef<HTMLDivElement>(null);
  const [size, resize] = useState([1, 1]);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragging = useRef<{ x: number; y: number; mode: 'pan' | 'split' | 'mask' } | null>(null);
  const [mode, show] = useState<'before' | 'after' | 'split'>('after');
  const [split, setSplit] = useState(.5);
  const view = result ?? base;
  const width = view?.canvas.width ?? 1, height = view?.canvas.height ?? 1;
  const bounds = view?.bounds ?? { x: 0, y: 0, width: 1, height: 1 };
  const map = React.useMemo(() => lens?.amount ? lensMapping(lens, bounds.width * width, bounds.height * height) : null,
    [lens, bounds.width, bounds.height, width, height]);
  const pin = mask && !mask.subject && mask.kind !== 'luminance'
    ? map?.project(mask.x / 100, mask.y / 100) ?? { x: mask.x / 100, y: mask.y / 100 } : null;
  const fit = Math.min((size[0] - 36) / width, (size[1] - 36) / height, 1);
  const scale = Math.max(.001, fit * zoom);
  function zoomTo(n: number) {
    setZoom(Math.max(1, Math.min(8, n)));
    if (n <= 1) setPan({ x: 0, y: 0 });
  }
  useEffect(() => {
    const observer = new ResizeObserver(([e]) => resize([e.contentRect.width, e.contentRect.height]));
    observer.observe(stage.current!);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const ctx = canvas.current?.getContext('2d');
    if (!ctx || !view || !base) return;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(mode === 'before' ? base.canvas : view.canvas, 0, 0);
    if (mode === 'before') return;
    if (clip || (overlay && mask)) {
      const sample = mask && maskSampler(mask);
      const rect = view.bounds;
      const pixels = ctx.getImageData(0, 0, width, height);
      const data = pixels.data;
      for (let i = 0; i < data.length; i += 4) {
        if (!data[i + 3]) continue;
        const r = data[i], g = data[i + 1], b = data[i + 2];
        if ((clip & 1) && Math.max(r, g, b) === 0) data.set([30, 70, 255], i);
        else if ((clip & 2) && Math.max(r, g, b) === 255) data.set([255, 30, 30], i);
        else if (overlay && mask) {
          const original = base.pixels.data;
          const x = ((i / 4 % width + .5) / width - rect.x) / rect.width;
          const y = ((Math.floor(i / 4 / width) + .5) / height - rect.y) / rect.height;
          if (x < 0 || x > 1 || y < 0 || y > 1) continue;
          const { x: u, y: v } = map?.source(x, y) ?? { x, y };
          const j = map ? pixelIndex(rect.x + u * rect.width, rect.y + v * rect.height, width, height) : i;
          const l = pixelLuma(original[j], original[j + 1], original[j + 2]) / 255;
          const weight = .55 * sample!(u, v, l);
          data[i] = r + (255 - r) * weight; data[i + 1] = g * (1 - weight); data[i + 2] = b * (1 - weight);
        }
      }
      ctx.putImageData(pixels, 0, 0);
    }
    if (mode === 'split') {
      const cut = Math.round(width * split);
      ctx.clearRect(0, 0, cut, height);
      if (cut) ctx.drawImage(base.canvas, 0, 0, cut, height, 0, 0, cut, height);
    }
  }, [view, base, mode, split, width, height, clip, mask, overlay, map]);
  const sourcePosition = (x: number, y: number) => {
    const u = (x - bounds.x) / bounds.width, v = (y - bounds.y) / bounds.height;
    if (!map || mode === 'before' || (mode === 'split' && x <= split)) return { u, v };
    const pt = map.source(u, v);
    return { u: pt.x, v: pt.y };
  };
  const place = (x: number, y: number) => {
    const { u, v } = sourcePosition(x, y);
    moveMask(Math.min(1, Math.max(0, u)), Math.min(1, Math.max(0, v)));
  };
  const pos = (e: React.PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    const unit = (n: number) => Math.min(.999999, Math.max(0, n));
    return { x: unit((e.clientX - r.left) / r.width), y: unit((e.clientY - r.top) / r.height) };
  };
  return <div className="flex min-w-0 min-h-0 flex-col flex-1">
    <div className="raw-stage" ref={stage} onWheel={e => zoomTo(zoom * (e.deltaY > 0 ? .85 : 1.18))}>
      {view && <div className="raw-photo" style={{        
width: width * scale, height: height * scale, transform: 'translate(' + pan.x + 'px,' + pan.y + 'px)',
        cursor: pick ? 'crosshair' : mode === 'split' ? 'ew-resize' : mask ? 'crosshair' : zoom > 1 ? 'grab' : 'default'      
}}
        onPointerDown={e => {
          const { x, y } = pos(e);
          if (pick && base) {
            const { u, v } = sourcePosition(x, y);
            const i = pixelIndex(bounds.x + u * bounds.width, bounds.y + v * bounds.height, width, height);
            if (!base.pixels.data[i + 3]) return;
            const stops = (p: number) => Math.log2(Math.max(.001, srgbChannelToLinear(base.pixels.data[i + p] / 255)));
            const r = stops(0), g = stops(1), b = stops(2);
            setWhite(Math.round(50 * (b - r)), Math.round(100 * (g - (r + b) / 2)));
            return;
          }
          e.currentTarget.setPointerCapture(e.pointerId);
          const action = mode === 'split' && !e.altKey ? 'split' : mask && !mask.subject && mask.kind !== 'luminance' && !e.altKey ? 'mask' : 'pan';
          dragging.current = { x: e.clientX - pan.x, y: e.clientY - pan.y, mode: action };
          if (action === 'split') setSplit(x);
          if (action === 'mask') place(x, y);
        }}
        onLostPointerCapture={() => { dragging.current = null; }}
        onPointerMove={e => {
          const drag = dragging.current;
          if (!drag) return;
          const { x, y } = pos(e);
          if (drag.mode === 'split') setSplit(x);
          else if (drag.mode === 'mask') place(x, y);
          else if (zoom > 1) {
            const clamp = (v: number, n: number) => Math.min(n, Math.max(-n, v));
            setPan({ x: clamp(e.clientX - drag.x, width * scale / 2), y: clamp(e.clientY - drag.y, height * scale / 2) });
          }
        }}>
        <canvas data-testid="raw-preview" ref={canvas} width={width} height={height} className="block w-full h-full" />
        {mode === 'split' && <div className="raw-divider" style={{ left: split * 100 + '%' }} />}
        {pin && mode === 'after' && <span className="raw-pin" style={{ left: (bounds.x + pin.x * bounds.width) * 100 + '%', top: (bounds.y + pin.y * bounds.height) * 100 + '%' }} />}
      </div>}
      {error ? <div role="alert" className="raw-status">{tr('No se pudo generar la vista previa.', 'Could not generate preview.')}</div> :
        !view ? <span className="raw-muted">{tr('Preparando imagen…', 'Preparing image…')}</span> :
          busy ? <span className="raw-status">{tr('Actualizando…', 'Updating…')}</span> : null}
    </div>
    <div className="raw-viewbar">
      <div className="flex gap-1 items-center">
        <button className="raw-btn" title={tr('Alejar', 'Zoom out')} aria-label={tr('Alejar', 'Zoom out')} disabled={zoom <= 1} onClick={() => zoomTo(zoom / 1.4)}><Minus size={15} /></button>
        <span className="font-mono tabular-nums text-center w-11">{Math.round(scale * (view?.pixelScale ?? 1) * 100)}%</span>
        <button className="raw-btn" title={tr('Acercar', 'Zoom in')} aria-label={tr('Acercar', 'Zoom in')} disabled={zoom >= 8} onClick={() => zoomTo(zoom * 1.4)}><Plus size={15} /></button>
        <button className="raw-btn" title={tr('Ajustar a ventana', 'Fit to window')} aria-label={tr('Ajustar a ventana', 'Fit to window')} onClick={() => zoomTo(1)}><Maximize2 size={14} /></button>
      </div>
      <div className="flex items-center gap-1">
        <button className="raw-btn" data-testid="raw-before" aria-pressed={mode === 'before'} onClick={() => show(mode === 'before' ? 'after' : 'before')}><Eye size={14} />{tr('Antes', 'Before')}</button>
        <button className="raw-btn" data-testid="raw-split" aria-pressed={mode === 'split'} onClick={() => show(mode === 'split' ? 'after' : 'split')}><Columns2 size={14} />{tr('Comparar', 'Compare')}</button>
      </div>
    </div>
  </div>;
}
