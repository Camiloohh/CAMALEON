import { transformRgbaBuffer } from '../../../utils/colorManagement/lcmsService';
import { resolveCustomProfileBytes } from '../../../utils/colorManagement/colorSettingsStore';
import { rawFrame } from '../../../filters/rawFrame';
import { useEffect, useMemo, useState, useRef } from 'react';
import { renderDocumentThumbnailCanvasSmart } from '../../../engine/gpuExporter';
import { surfaceStore } from '../../../engine/SurfaceStore';
import type { CameraRawData } from '../../../filters/cameraRaw';
import { asSmartFilterLayer } from '../../../hooks/layerOps/types';
import type { Layer, DocumentSettings } from '../../../types/editor';
import { addSmartFilterToLayer, createSmartFilterItem, updateSmartFilterInLayer } from '../../../utils/smartFilterEngine';
import { computeHistogram } from '../../../utils/adjustmentEngine';

export type Preview = { pixelScale: number; bounds: { x: number; y: number; width: number; height: number }; canvas: HTMLCanvasElement; pixels: ImageData; hist: ReturnType<typeof computeHistogram> };
export type Source = { doc: DocumentSettings; layers: Layer[]; layerId: string; filterId?: string };

// Use the export renderer so that existing filter order, opacity, masks and blend
// modes also participate in the preview. Only the temporary layer list changes.
export function useRawPreview({ doc, layers, layerId, filterId }: Source, d: CameraRawData, all: boolean) {
  const [base, setBase] = useState<Preview>();
  const [result, setResult] = useState<Preview>();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const render = useMemo(() => {
    const target = layers.find(l => l.id === layerId);
    const smart = target && asSmartFilterLayer({ ...target, mask: undefined });
    return async (settings?: CameraRawData, composite = all): Promise<Preview> => {
      if (!smart) throw new Error('Capa no disponible');
      const next = filterId ? updateSmartFilterInLayer(smart, filterId, settings ? { data: settings, enabled: true } : { enabled: false }) :
        settings ? addSmartFilterToLayer(smart, createSmartFilterItem('camera-raw', 'raw_preview', settings)) : smart;
      // Frame the whole photo, including any pixels outside the document.
      const rect = rawFrame(next, doc);
      const local = !composite;
      const frame = local ? { ...doc, width: Math.ceil(rect.width), height: Math.ceil(rect.height) } : doc;
      const dx = local ? rect.x : 0, dy = local ? rect.y : 0;
      const offset = (m: Layer['mask']) => m && ({ ...m, x: m.x - dx, y: m.y - dy });
      const stack = composite ? layers.map(l => l === target ? next : l) :
        [{ ...next, x: next.x - dx, y: next.y - dy, parentId: null, visible: true,
          smartFiltersMask: offset(next.smartFiltersMask), blendMode: 'normal' as const, opacity: 1, clippingMask: false }];
      const rendered = await renderDocumentThumbnailCanvasSmart(frame, stack, surfaceStore, { includeBackground: composite, maxSize: 1440 });
      const { width: w, height: h } = rendered;
      const sx = w / frame.width;
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d')!.drawImage(rendered, 0, 0);
      const bounds = { x: (rect.x - dx) / frame.width, y: (rect.y - dy) / frame.height,
        width: rect.width / frame.width, height: rect.height / frame.height };
      const ctx = canvas.getContext('2d')!;
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const id = doc.workingProfile || doc.colorSpace || 'srgb';
      // Native P3 canvases are already converted by drawImage into this sRGB preview.
      if (doc.workingCustomIccBase64 || (id !== 'srgb' && id !== 'display-p3')) {
        const iccBytes = resolveCustomProfileBytes(id, [], doc.workingCustomIccBase64);
        const display = await transformRgbaBuffer(pixels.data, w, h, { id, iccBytes }, { id: 'srgb' });
        pixels.data.set(display);
        ctx.putImageData(pixels, 0, 0);
      }
      return { canvas, pixels, bounds, pixelScale: sx, hist: computeHistogram(pixels) };
    };
  }, [doc, layers, layerId, filterId, all]);
  useEffect(() => {
    let stale = false;
    setBase(undefined); setResult(undefined); setError(false);
    void render().then(frame => { if (!stale) setBase(frame); }).catch(() => { if (!stale) setError(true); });
    return () => { stale = true; };
  }, [render]);
  const lastRender = useRef(0);
  useEffect(() => {
    if (!base) return;
    let stale = false;
    setBusy(true);
    const timer = window.setTimeout(() => {
      lastRender.current = performance.now();
      void render(d).then(frame => { if (!stale) { setResult(frame); setError(false); } })
        .catch(() => { if (!stale) setError(true); }).finally(() => { if (!stale) setBusy(false); });
    }, Math.max(0, 60 - (performance.now() - lastRender.current)));
    return () => { stale = true; window.clearTimeout(timer); };
  }, [render, d, base]);
  return { base, result, error, busy, isolated: () => !all && base ? Promise.resolve(base) : render(undefined, false) };
}

// Percentile metering ignores the transparent canvas and isolated hot pixels.
export function autoLight({ hist }: Preview) {
  const count = hist.composite.reduce((sum, n) => sum + n, 0);
  if (!count) return {};
  function percentile(q: number) {
    let acc = 0;
    return hist.composite.findIndex(n => (acc += n) >= q * count);
  }
  const low = percentile(.02), high = percentile(.98), mid = percentile(.5);
  const exposure = Math.min(2, Math.max(-2, 2.2 * Math.log2(118 / Math.max(8, mid))));
  return {    
exposure: Math.round(exposure * 20) / 20, highlights: high > 236 ? -28 : 0,
    shadows: low < 26 ? 22 : 0, whites: Math.round((241 - high) * .22), blacks: -Math.round(Math.max(0, low - 12) * .22),
    contrast: high - low < 165 ? 15 : 0  
};
}
