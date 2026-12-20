import { useEffect, useRef, useState } from 'react';
import { detectObjectsOnCanvas, segmentObjectOnCanvas } from '../../../ai/aiRuntime';
import { formatFriendlyAiError, type DetectedObjectBox } from '../../../ai/aiGeometry';
import { packRawAsset, type SubjectMap } from '../../../filters/rawAssets';
import type { Preview } from './useRawPreview';

export type Consent = (model: 'object-detection' | 'object-selection') => Promise<boolean>;

function subjectCanvas(source: HTMLCanvasElement) {
  const scale = Math.min(1, 1024 / Math.max(source.width, source.height));
  if (scale === 1) return source;
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(source.width * scale));
  canvas.height = Math.max(1, Math.round(source.height * scale));
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function useSubject(
  consent: Consent,
  layerId: string,
  source: () => Promise<Preview>,
  add: (subject: SubjectMap, invert: boolean) => void
) {
  const [objects, setObjects] = useState<DetectedObjectBox[]>([]);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [index, select] = useState(0);
  const task = useRef<AbortController | null>(null);
  const cache = useRef<{
    canvas: HTMLCanvasElement;
    bounds: Preview['bounds'];
    id?: string;
    map?: SubjectMap;
  } | null>(null);
  useEffect(() => () => task.current?.abort(), []);

  async function create(mode: 'subject' | 'background' | 'objects') {
    if (task.current) return;
    const controller = new AbortController();
    task.current = controller;
    const { signal } = controller;
    setError('');
    try {
      setStatus('Analizando capa…');
      if (!cache.current) {
        const { canvas, bounds } = await source();
        if (signal.aborted) return;
        cache.current = { canvas: subjectCanvas(canvas), bounds };
      }
      const frame = cache.current;
      const { canvas, bounds } = frame;
      let detections = objects;
      if (!detections.length) {
        if (!(await consent('object-detection')) || signal.aborted) return;
        setStatus('Buscando objetos…');
        detections = await detectObjectsOnCanvas(canvas);
        if (signal.aborted) return;
        if (!detections.length) {
          setError('No se detectaron objetos en esta capa.');
          return;
        }
        // Favor large confident detections near the center over small background objects.
        const rank = ({ box: b, score }: DetectedObjectBox) =>
          (score * Math.sqrt(b.width * b.height)) /
          (1 +
            Math.hypot((b.x + b.width / 2) / canvas.width - 0.5, (b.y + b.height / 2) / canvas.height - 0.5));
        detections.sort((a, b) => rank(b) - rank(a));
        setObjects(detections);
      }
      if (mode === 'objects') return;
      const object = detections[index] ?? detections[0];
      if (!frame.map || object.id !== frame.id) {
        if (!(await consent('object-selection')) || signal.aborted) return;
        setStatus('Creando máscara…');
        const { alphaMask, width, height } = await segmentObjectOnCanvas(canvas, 'raw:' + layerId, {
          box: object.box,
        });
        if (signal.aborted) return;
        if (!alphaMask.some((a) => a > 127) || !alphaMask.some((a) => a < 128)) {
          setError('No se pudo separar el sujeto del fondo.');
          return;
        }
        frame.id = object.id;
        frame.map = {
          width,
          height,
          label: object.label,
          rect: [-bounds.x / bounds.width, -bounds.y / bounds.height, 1 / bounds.width, 1 / bounds.height],
          data: packRawAsset(new Uint8Array(alphaMask.buffer, alphaMask.byteOffset, alphaMask.length)),
        };
      }
      add(frame.map, mode === 'background');
    } catch (err) {
      if (!signal.aborted) setError(formatFriendlyAiError(err));
    } finally {
      if (!signal.aborted) {
        task.current = null;
        setStatus('');
      }
    }
  }
  function cancel() {
    task.current?.abort();
    task.current = null;
    setStatus('');
  }
  return { objects, index, select, status, error, create, cancel };
}
