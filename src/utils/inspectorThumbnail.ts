import { thumbnailSource } from '../core/documentInspector';
import { surfaceStore } from '../engine/SurfaceStore';
import { renderVectorObjectToContext } from './vector';

export function inspectorThumbnail(...args: Parameters<typeof thumbnailSource>) {
  const { layer, kind, surfaceId } = thumbnailSource(...args);
  let dataUrl = surfaceId ? surfaceStore.renderThumbnailDataUrl(surfaceId, 128, 128) : '';
  if (!dataUrl && kind === 'layer' && layer.objects?.length) {
    const objects = layer.objects;
    const x = Math.min(...objects.map(o => o.x)), y = Math.min(...objects.map(o => o.y));
    const w = Math.max(1, ...objects.map(o => o.x + o.width - x));
    const h = Math.max(1, ...objects.map(o => o.y + o.height - y));
    const scale = 124 / Math.max(w, h);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.translate((128 - w * scale) / 2, (128 - h * scale) / 2);
      ctx.scale(scale, scale);
      for (const o of objects) renderVectorObjectToContext(ctx, o, -x, -y);
      dataUrl = canvas.toDataURL();
    }
  }
  return { layerId: layer.id, kind, dataUrl: dataUrl || null, reason: dataUrl ? null : 'Sin superficie ni vectores disponibles' };
}
