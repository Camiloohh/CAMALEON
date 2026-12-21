import React, { useEffect, useRef, useState } from 'react';
import { AI_MODEL_REGISTRY, fetchAndCacheOnnxModel } from '../../ai/aiModelManager';
import { surfaceStore } from '../../engine/SurfaceStore';
import { isRasterBackedLayer } from '../../utils/rasterBounds';
import type { DocumentSettings, Layer } from '../../types/editor';
import type { useProjectLifecycle } from '../../hooks/useProjectLifecycle';
import { StyledSelect } from '../Common/StyledSelect';
import { useI18n } from '../../i18n/useI18n';

export interface UpscaleProps {
  doc: DocumentSettings;
  layers: Layer[];
  activeLayerId: string;
  onCreate: ReturnType<typeof useProjectLifecycle>['handleCreateDocument'];
  onClose: () => void;
}

export function SuperResolutionPanel({ doc, layers, activeLayerId, onCreate, onClose }: UpscaleProps) {
  const { locale, tr } = useI18n();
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
    setStatus(tr('Preparando capa…', 'Preparing layer…'));
    try {
      const url = layer.imageDataUrl || layer.smartObjectData?.originalImageDataUrl;
      const source = surface ?? (url && await surfaceStore.ensureFromDataUrlAsync(
        sid, width, height, url, [0, 0, 0, 0], doc.colorSpace
      ));
      if (!source || !source.computeContentBounds()) throw new Error(tr('La capa no contiene píxeles disponibles.', 'The layer has no available pixels.'));
      signal.throwIfAborted();
      const model = await fetchAndCacheOnnxModel(modelId, info => {
        if (!signal.aborted) setStatus(`${tr('Modelo', 'Model')} · ${info.percent} %`);
      }, signal);
      signal.throwIfAborted();
      setStatus(tr('Iniciando el motor de IA…', 'Starting AI engine…'));
      const rgba = source.readRect(0, 0, width, height);
      const worker = new Worker(new URL('../../ai/superResolutionWorker.ts', import.meta.url), { type: 'module' });
      const result = await new Promise<Uint8ClampedArray>((resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        worker.onerror = () => reject(new Error(tr('No se pudo iniciar el motor de superresolución.', 'Could not start the super-resolution engine.')));
        worker.onmessage = ({ data }) => {
          if (data.error) reject(new Error(data.error));
          else if (data.pixels) resolve(data.pixels);
          else setStatus(`${tr('Ampliando', 'Upscaling')} · ${data.percent} %`);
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
        ? tr('No se pudo cargar el modelo. Revisa tu conexión y vuelve a intentar.', 'Could not load the model. Check your connection and try again.')
        : err instanceof Error ? err.message : tr('No se pudo ampliar la capa.', 'Could not upscale the layer.'));
    } finally {
      task.current = null;
      if (!signal.aborted) setStatus('');
    }
  };

  return <div className="px-5 pb-5 space-y-4 text-xs">
    <div className="space-y-1.5">
      <span className="block text-neutral-300 font-medium">{tr('Capa de imagen', 'Image layer')}</span>
      <StyledSelect
        ariaLabel={tr('Capa de imagen', 'Image layer')}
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
      <span className="block text-neutral-300 font-medium">{tr('Modelo', 'Model')}</span>
      <StyledSelect
        ariaLabel={tr('Modelo', 'Model')}
        testId="upscale-model-select"
        size="md"
        disabled={!!status}
        value={String(scale)}
        onChange={val => { setScale(val === '2' ? 2 : 3); setError(''); }}
        className="w-full"
        options={[
          { value: '3', label: tr('×3 · Sub-Pixel CNN · Rápido', '×3 · Sub-Pixel CNN · Fast') },
          { value: '2', label: tr('×2 · Swin2SR Lightweight · Detalle', '×2 · Swin2SR Lightweight · Detail') },
        ]}
      />
    </div>
    {!layer ? <p>{tr('Necesitas una capa rasterizada o una imagen como objeto inteligente.', 'You need a rasterized layer or an image smart object.')}</p> : <>
      <div className="flex items-center justify-between bg-neutral-950/50 border border-neutral-800 rounded-lg p-3">
        <span>{tr('Nueva pestaña', 'New tab')}</span>
        <strong className="font-mono">{width} × {height} → {width * scale} × {height * scale} px</strong>
      </div>
      <p className="text-neutral-400 leading-relaxed">{tr('Usa los píxeles originales de la capa, sin máscaras ni efectos. El modelo se descarga una vez', 'Uses the original layer pixels without masks or effects. The model downloads once')} ({meta.estimatedMB.toLocaleString(locale === 'en' ? 'en-US' : 'es-CO')} MB). {tr('El procesamiento es local.', 'Processing runs locally.')}
        {scale === 2 && tr(' Swin2SR puede tardar varios minutos.', ' Swin2SR may take several minutes.')}</p>
    </>}
    {tooLarge && layer && <p role="alert">{tr('La salida supera el límite de 10 000 px por lado.', 'Output exceeds the 10,000 px per side limit.')}</p>}
    {error && <p role="alert" className="text-red-300">{error}</p>}
    <div className="flex items-center justify-end gap-2">
      <span role="status" className="mr-auto">{status}</span>
      <button type="button" onClick={() => { task.current?.abort(); onClose(); }}
        className="px-3 py-2 rounded-lg bg-neutral-800">{tr('Cancelar', 'Cancel')}</button>
      <button type="button" disabled={!!status || !layer || tooLarge} onClick={() => void start()}
        className="px-4 py-2 rounded-lg bg-[var(--camaleon-accent)] text-[var(--camaleon-accent-contrast)] disabled:opacity-50">
        {tr('Ampliar', 'Upscale')} ×{scale}
      </button>
    </div>
  </div>;
}
