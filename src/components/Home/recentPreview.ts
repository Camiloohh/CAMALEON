import { surfaceStore } from '../../engine/SurfaceStore';
import { getRegisteredGpuExporterCompositor, renderDocumentThumbnailCanvasSmart } from '../../engine/gpuExporter';
import type { DocumentSettings, Layer } from '../../types/editor';
import { isSafeThumbnailDataUrl } from '../../utils/project/binary';
import { loadRecentProjects, saveRecentProjects } from '../../utils/recentProjects';

// Best effort only. Never allocate a full-size CPU canvas for a large preview.
export async function captureRecentPreview(doc: DocumentSettings, layers: Layer[]) {
  if (!doc.id || !loadRecentProjects().some(item => item.docId === doc.id)) return;
  try {
    const options = { maxSize: 224, includeBackground: true };
    const gpu = getRegisteredGpuExporterCompositor();
    const canvas = gpu
      ? await gpu.renderThumbnailCanvasGpu(doc, layers, surfaceStore, options)
      : doc.width * doc.height <= 4_000_000
        ? await renderDocumentThumbnailCanvasSmart(doc, layers, surfaceStore, options)
        : null;
    const url = canvas?.toDataURL('image/webp', 0.7);
    if (!isSafeThumbnailDataUrl(url)) return;
    const entries = loadRecentProjects();
    const entry = entries.find(item => item.docId === doc.id);
    if (entry) {
      entry.thumbnailDataUrl = url;
      saveRecentProjects(entries);
    }
  } catch {
    // Missing WebGL or storage must not block navigation.
  }
}
