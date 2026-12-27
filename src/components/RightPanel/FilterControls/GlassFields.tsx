import React, { useState } from 'react';
import type { GlassData } from '../../../filters/types';
import { useI18n } from '../../../i18n/useI18n';
import { FilterSliderField } from './FilterParameterPanel';

async function loadTexture(file: File) {
  const source = await (async () => {
    if (!/\.psd$/i.test(file.name)) return createImageBitmap(file);
    const { readPsd } = await import('ag-psd');
    const bytes = await file.arrayBuffer();
    const header = new DataView(bytes);
    if (header.getUint32(14) * header.getUint32(18) > 64000000) throw new Error();
    const { canvas } = readPsd(bytes, { skipLayerImageData: true, skipThumbnail: true });
    if (!canvas) throw new Error();
    return canvas;
  })();
  const ratio = Math.min(1, 1024 / Math.max(source.width, source.height));
  const canvas = document.createElement('canvas');
  const width = canvas.width = Math.max(1, Math.round(source.width * ratio));
  const height = canvas.height = Math.max(1, Math.round(source.height * ratio));
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(source, 0, 0, width, height);
  if (source instanceof ImageBitmap) source.close();
  const { data } = ctx.getImageData(0, 0, width, height);
  let bytes = '';
  for (let i = 0; i < data.length; i += 4) {
    bytes += String.fromCharCode(Math.round(data[i] * 0.2126 + data[i + 1] * 0.7152 + data[i + 2] * 0.0722));
  }
  return { width, height, pixels: btoa(bytes) };
}

export function GlassFields({ data, onPatch }: {
  data: GlassData;
  onPatch: (patch: Partial<GlassData>) => void;
}) {
  const { tr } = useI18n();
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const fields = [
    ['distortion', tr('Distorsión', 'Distortion'), 0, 20, ''],
    ['smoothness', tr('Suavidad', 'Smoothness'), 0, 15, ''],
    ['scale', tr('Escala', 'Scale'), 10, 400, '%'],
    ['angle', tr('Ángulo', 'Angle'), -180, 180, '°'],
    ['twist', tr('Remolino', 'Twirl'), -360, 360, '°'],
  ] as const;
  return (
    <div className="space-y-3 text-xs">
      {fields.map(([key, label, min, max, unit]) => (
        <FilterSliderField key={key} label={label} min={min} max={max} unit={unit}
          testId={`glass-${key}`} value={data[key]} onChange={v => onPatch({ [key]: v })} />
      ))}
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={data.invert} onChange={e => onPatch({ invert: e.target.checked })} />
        {tr('Invertir', 'Invert')}
      </label>
      <label className="block cursor-pointer rounded border border-neutral-700 p-2 text-center hover:bg-neutral-800">
        {busy ? '…' : tr('Cargar textura…', 'Load texture…')}
        <input type="file" className="sr-only" disabled={busy} accept=".psd,.png,.jpg,.jpeg,.webp"
          onChange={async e => {
            const file = e.target.files?.[0];
            if (!file) return;
            e.target.value = '';
            setBusy(true);
            setError(false);
            try {
              onPatch({ texture: await loadTexture(file) });
            } catch {
              setError(true);
            } finally {
              setBusy(false);
            }
          }} />
      </label>
      {error && <p role="alert">{tr('No se pudo leer la textura.', 'Could not read texture.')}</p>}
      {data.texture && <button type="button" onClick={() => onPatch({ texture: null })}>
        {tr('Volver a estrías', 'Restore ribs')}
      </button>}
    </div>
  );
}
