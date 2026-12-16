import { DocumentSettings } from '../../types/editor';
import { SurfaceStore } from '../../engine/SurfaceStore';
import { runWithConcurrency } from '../concurrency';
import { ZipArchiveReader, ZipByteTracker } from '../camiZipStream';
import { ProjectImportLimits } from '../projectLimits';
import {
  type RgbaBytesDecoder,
  type ManifestLayerEntry,
  type RgbaDecoder,
  type HydratedDeferredLayerPatch,
  type DeferredCamiLayerHydrator,
} from './format';
import { extractLayerAssetsFromReader } from './layerReader';
import { hydrateExtractedLayerSurfaces } from './surfaces';

interface DeferredOptions {
  deferredEntries: Map<string, ManifestLayerEntry>;
  reader: ZipArchiveReader;
  limits: ProjectImportLimits;
  tracker: ZipByteTracker;
  normalizedDoc: DocumentSettings;
  decodeRgba: RgbaDecoder;
  decodeBytes?: RgbaBytesDecoder;
  concurrency: number;
}

export function createDeferredHydrator({
  deferredEntries, reader, limits, tracker, normalizedDoc, decodeRgba, decodeBytes, concurrency,
}: DeferredOptions): DeferredCamiLayerHydrator {
  const inFlightById = new Map<string, Promise<HydratedDeferredLayerPatch | null>>();
  let disposed = false;

  const maybeAutoDispose = async () => {
    if (!disposed && deferredEntries.size === 0) {
      disposed = true;
      await reader.dispose();
    }
  };

  const hydrateSingle = (layerId: string): Promise<HydratedDeferredLayerPatch | null> => {
    const existingPromise = inFlightById.get(layerId);
    if (existingPromise) return existingPromise;
    const entry = deferredEntries.get(layerId);
    if (!entry || disposed) return Promise.resolve(null);

    const job = (async (): Promise<HydratedDeferredLayerPatch | null> => {
      const extractedLayer = await extractLayerAssetsFromReader(reader, entry, limits, tracker, {
        rawBinaryAssets: true,
      });
      const hydratedStore = new SurfaceStore();
      const hydrated = await hydrateExtractedLayerSurfaces({
        layer: extractedLayer.layer,
        doc: normalizedDoc,
        limits,
        targetStore: hydratedStore,
        rasterBytes: extractedLayer.rasterBytes,
        maskBytes: extractedLayer.maskBytes,
        fmaskBytes: extractedLayer.fmaskBytes,
        decodeRgba,
        decodeBytes,
      });
      deferredEntries.delete(layerId);

      const patch: HydratedDeferredLayerPatch = {
        layerId,
        surfaceId: hydrated.surfaceId,
        surfaceVersion: hydrated.surfaceVersion,
        surfaceWidth: hydrated.surfaceWidth,
        surfaceHeight: hydrated.surfaceHeight,
        thumbnailUrl: hydrated.thumbnailUrl,
        contentBounds: hydrated.contentBounds,
        smartObjectOriginalImageDataUrl: hydrated.smartObjectData?.originalImageDataUrl,
        maskPatch: hydrated.mask?.surfaceId
          ? {
              surfaceId: hydrated.mask.surfaceId,
              surfaceVersion: hydrated.mask.surfaceVersion ?? 0,
              thumbnailUrl: hydrated.mask.thumbnailUrl,
              imageDataUrl: '',
            }
          : undefined,
        smartFiltersMaskPatch: hydrated.smartFiltersMask?.surfaceId
          ? {
              surfaceId: hydrated.smartFiltersMask.surfaceId,
              surfaceVersion: hydrated.smartFiltersMask.surfaceVersion ?? 0,
              thumbnailUrl: hydrated.smartFiltersMask.thumbnailUrl,
              imageDataUrl: '',
            }
          : undefined,
        pbr16Bit: extractedLayer.pbr16Bit,
        hydratedStore,
      };
      await maybeAutoDispose();
      return patch;
    })().finally(() => {
      inFlightById.delete(layerId);
    });

    inFlightById.set(layerId, job);
    return job;
  };

  return {
    hasPending: () => !disposed && deferredEntries.size > 0,
    isLayerPending: (layerId: string) => !disposed && deferredEntries.has(layerId),
    getPendingLayerIds: () => (disposed ? [] : Array.from(deferredEntries.keys())),
    hydrateLayer: hydrateSingle,
    hydrateLayers: async (layerIds: readonly string[]) => {
      const unique = Array.from(new Set(layerIds)).filter(
        id => deferredEntries.has(id) || inFlightById.has(id)
      );
      if (unique.length === 0) return [];
      const results = await runWithConcurrency(unique, concurrency, id => hydrateSingle(id));
      return results.filter((p): p is HydratedDeferredLayerPatch => Boolean(p));
    },
    hydrateAll: async () => {
      const allIds = Array.from(deferredEntries.keys());
      if (allIds.length === 0) return [];
      const results = await runWithConcurrency(allIds, concurrency, id => hydrateSingle(id));
      return results.filter((p): p is HydratedDeferredLayerPatch => Boolean(p));
    },
    dispose: async () => {
      if (disposed) return;
      disposed = true;
      deferredEntries.clear();
      await reader.dispose();
    },
  };
}
