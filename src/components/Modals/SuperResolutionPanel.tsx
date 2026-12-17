import React, { useEffect, useRef, useState } from 'react';
import { AI_MODEL_REGISTRY, fetchAndCacheOnnxModel } from '../../ai/aiModelManager';
import { surfaceStore } from '../../engine/SurfaceStore';
import { isRasterBackedLayer } from '../../utils/rasterBounds';
import type { DocumentSettings, Layer } from '../../types/editor';
import type { useProjectLifecycle } from '../../hooks/useProjectLifecycle';
import { StyledSelect } from '../Common/StyledSelect';

export interface UpscaleProps {
  doc: DocumentSettings;
  layers: Layer[];
  activeLayerId: string;
  onCreate: ReturnType<typeof useProjectLifecycle>['handleCreateDocument'];
  onClose: () => void;
}

export function SuperResolutionPanel({ doc, layers, activeLayerId, onCreate, onClose }: UpscaleProps) {
  const images = layers.filter(l => isRasterBackedLayer(l) && !l.technicalMapMeta).reverse();
  const [id, setId] = useState(images.find(l => l.id === activeLayerId)?.id ?? images[0]?.id);
  const [scale, setScale] = useState<2 | 3>(3);
  const modelId = scale === 2 ? 'swin2sr' : 'subpixel';
  const meta = AI_MODEL_REGISTRY[modelId];
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const task = useRef<AbortController | null>(null);
  const layer = images.find(l => l.id === id);
  const sid = layer?.surfaceId || `surf_${id}`;
  const surface = surfaceStore.get(sid);
  const width = Math.round(surface?.width || layer?.surfaceWidth || layer?.smartObjectData?.originalWidth || layer?.width || doc.width);
  const height = Math.round(surface?.height || layer?.surfaceHeight || layer?.smartObjectData?.originalHeight || layer?.height || doc.height);
  const tooLarge = Math.max(width, height) * scale > 10000;
  useEffect(() => () => task.current?.abort(), []);

  const start = async () => {
    if (!layer || tooLarge || task.current) return;
    const controller = new AbortController();
    task.current = controller;
    const { signal } = controller;
    setError('');
    setStatus('Preparando capa…');
    try {
      const url = layer.imageDataUrl || layer.smartObjectData?.originalImageDataUrl;
      const source = surface ?? (url && await surfaceStore.ensureFromDataUrlAsync(
        sid, width, height, url, [0, 0, 0, 0], doc.colorSpace
      ));
      if (!source || !source.computeContentBounds()) throw new Error('La capa no contiene píxeles disponibles.');
      signal.throwIfAborted();
      const model = await fetchAndCacheOnnxModel(modelId, info => {
        if (!signal.aborted) setStatus(`Modelo · ${info.percent} %`);
      }, signal);
      signal.throwIfAborted();
      setStatus('Iniciando el motor de IA…');
      const rgba = source.readRect(0, 0, width, height);
      const worker = new Worker(new URL('../../ai/superResolutionWorker.ts', import.meta.url), { type: 'module' });
      const result = await new Promise<Uint8ClampedArray>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        worker.onerror = () => reject(new Error('No se pudo iniciar el motor de superresolución.'));
        worker.onmessage = ({ data }) => {
          if (data.error) reject(new Error(data.error));
          else if (data.pixels) resolve(data.pixels);
          else setStatus(`Ampliando · ${data.percent} %`);
        };
        worker.postMessage({ model, rgba, width, height, scale }, [model.buffer, rgba.buffer]);
      }).finally(() => worker.terminate());
      signal.throwIfAborted();
      const name = layer.name + ' ×' + scale;
      onCreate({ ...doc, id: 'doc_' + crypto.randomUUID(), name, width: width * scale,
        height: height * scale, guides: [], backgroundColor: 'transparent' }, {
        fileName: name + '.png', generated: true, decoded: { width: width * scale, height: height * scale, rgba: result },
      });
      onClose();
    } catch (err) {
      if (!signal.aborted) setError(err instanceof TypeError
        ? 'No se pudo cargar el modelo. Revisa tu conexión y vuelve a intentar.'
        : err instanceof Error ? err.message : 'No se pudo ampliar la capa.');
    } finally {
      task.current = null;
      if (!signal.aborted) setStatus('');
    }
  };

  return <div className="px-5 pb-5 space-y-4 text-xs">
    <div className="space-y-1.5">
      <span className="block text-neutral-300 font-medium">Capa de imagen</span>
      <StyledSelect
        ariaLabel="Capa de imagen"
        testId="upscale-layer-select"
        size="md"
        disabled={!!status || !layer}
        value={id || ''}
        onChange={val => { setId(val); setError(''); }}
        className="w-full"
        options={images.map(l => ({ value: l.id, label: l.name }))}
      />
    </div>
    <div className="space-y-1.5">
      <span className="block text-neutral-300 font-medium">Modelo</span>
      <StyledSelect
        ariaLabel="Modelo"
        testId="upscale-model-select"
        size="md"
        disabled={!!status}
        value={String(scale)}
        onChange={val => { setScale(val === '2' ? 2 : 3); setError(''); }}
        className="w-full"
        options={[
          { value: '3', label: '×3 · Sub-Pixel CNN · Rápido' },
          { value: '2', label: '×2 · Swin2SR Lightweight · Detalle' },
        ]}
      />
    </div>
    {!layer ? <p>Necesitas una capa rasterizada o una imagen como objeto inteligente.</p> : <>
      <div className="flex items-center justify-between bg-neutral-950/50 border border-neutral-800 rounded-lg p-3">
        <span>Nueva pestaña</span>
        <strong className="font-mono">{width} × {height} → {width * scale} × {height * scale} px</strong>
      </div>
      <p className="text-neutral-400 leading-relaxed">Usa los píxeles originales de la capa, sin máscaras ni efectos.
        El modelo se descarga una vez ({meta.estimatedMB.toLocaleString('es-CO')} MB). El procesamiento es local.
        {scale === 2 && ' Swin2SR puede tardar varios minutos.'}</p>
    </>}
    {tooLarge && layer && <p role="alert">La salida supera el límite de 10 000 px por lado.</p>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
    <div className="flex items-center justify-end gap-2">
      <span role="status" className="mr-auto">{status}</span>
      <button type="button" onClick={() => { task.current?.abort(); onClose(); }}
        className="px-3 py-2 rounded-lg bg-neutral-800">Cancelar</button>
      <button type="button" disabled={!!status || !layer || tooLarge} onClick={() => void start()}
        className="px-4 py-2 rounded-lg bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] disabled:opacity-50">
        Ampliar ×{scale}
      </button>
    </div>
  </div>;
}
