import { DocumentSettings, Layer, SavedSelectionEntry, SmartObjectData } from '../../types/editor';
import { SurfaceStore } from '../../engine/SurfaceStore';
import { TiledSurface } from '../../engine/TiledSurface';
import { imageWorkerClient } from '../../engine/workerClient';
import { sanitizeSvgDataUrl } from '../svgSecurity';
import { normalizeFilterData } from '../../filters/registry';
import type { DecodeColorOptions } from '../decodeColorManagedRgba';
import { sanitizeOrphanClippingMasks } from '../clippingMasks';
import { getDefaultWorkerConcurrency, runWithConcurrency } from '../concurrency';
import { ZipByteTracker } from '../camiZipStream';
import { camiZipWorkerClient } from '../camiZipWorkerClient';
import { ProjectImportLimits, PROJECT_IMPORT_LIMITS } from '../projectLimits';
import { isLayerEffectivelyVisible } from '../layerVisibility';
import {
  type Pbr16BitBufferPayload,
  type ImportProjectOptions,
  type ManifestLayerEntry,
  type RgbaDecoder,
  type DeferredCamiLayerHydrator,
  type PreparedOpenProject,
} from './format';
import { sanitizeVectorObjectsList, validateProjectManifest } from './manifest';
import {
  rebuildSvgDataUrlFromText,
  isSafeThumbnailDataUrl,
  bytesToBase64,
  assertValidImageDimensions,
  inspectSurfaceOrRasterHeader,
} from './binary';
import {
  buildBaseReconstructedLayer,
  hasDeferrableLayerBinaryAssets,
  extractLayerAssetsFromReader,
  readProjectExtras,
} from './layerReader';
import { validateDecodedBuffer, hydrateExtractedLayerSurfaces } from './surfaces';
import { createDeferredHydrator } from './deferred';

/**
 * Parses, validates, and decodes surfaces for a `.cami` project inside an isolated
 * staging `SurfaceStore` BEFORE mutating live editor state.
 * Supports v2 `.tiles` zero-PNG decoding, bounded concurrency, and optional lazy hidden-layer loading.
 */
export async function prepareOpenCamaleonProject(
  file: File | Blob,
  decodeRgba: RgbaDecoder,
  selectionSurfaceId: string,
  options?: ImportProjectOptions
): Promise<PreparedOpenProject> {
  const limits: ProjectImportLimits = {
    ...PROJECT_IMPORT_LIMITS,
    ...options?.limits,
  };
  const emitProgress = options?.onProgress;
  const decodeBytes = options?.decodeBytes;
  const concurrency = getDefaultWorkerConcurrency();
  const lazyHiddenLayers = Boolean(options?.lazyHiddenLayers);

  if (file.size > limits.maxArchiveBytes) {
    throw new Error(
      `El archivo .cami supera el tamaño máximo permitido (${Math.round(limits.maxArchiveBytes / (1024 * 1024))} MB).`
    );
  }

  emitProgress?.({
    stepId: 'zip-open',
    label: 'Descomprimiendo archivo .cami',
    detail: `${(file.size / 1024).toFixed(1)} KB`,
    percent: 8,
  });

  const reader = await camiZipWorkerClient.openArchiveReader(file, limits);
  let keepReaderOpen = false;

  try {
    const tracker: ZipByteTracker = { totalBytes: 0 };

    const manifestBytes = await reader.readEntry(
      'manifest.json',
      limits.maxManifestBytes,
      limits,
      tracker,
      'El archivo no es un proyecto válido de Camaleon (.cami).'
    );
    const manifestJson = new TextDecoder('utf-8').decode(manifestBytes);

    let parsedRawManifest: unknown;
    try {
      parsedRawManifest = JSON.parse(manifestJson);
    } catch {
      throw new Error('El manifiesto del proyecto (manifest.json) no tiene un formato JSON válido.');
    }

    const manifest = validateProjectManifest(parsedRawManifest, limits);
    const normalizedDoc: DocumentSettings = {
      ...manifest.document,
      workingProfile: manifest.document.workingProfile || manifest.document.colorSpace || 'srgb',
      blendColorPolicy: manifest.document.blendColorPolicy || 'srgb-companded',
      colorManagementVersion: manifest.document.colorManagementVersion ?? 1,
    };

    emitProgress?.({
      stepId: 'manifest',
      label: 'Validando manifiesto y dimensiones',
      detail: `${normalizedDoc.width}×${normalizedDoc.height} px · ${manifest.layers.length} capas`,
      percent: 16,
    });

    const manifestById = new Map(manifest.layers.map(l => [l.id, l]));
    const deferredEntries = new Map<string, ManifestLayerEntry>();

    for (const entry of manifest.layers) {
      if (
        lazyHiddenLayers && !entry.smartTransform &&
        !isLayerEffectivelyVisible(entry, manifestById) &&
        hasDeferrableLayerBinaryAssets(entry)
      ) {
        deferredEntries.set(entry.id, entry);
      }
    }

    const totalLayers = manifest.layers.length;
    const eagerCount = Math.max(0, totalLayers - deferredEntries.size);
    let extractCompleted = 0;

    type EagerExtracted = {
      index: number;
      deferred: boolean;
      layer: Layer;
      rasterBytes?: { bytes: Uint8Array; mime: string };
      maskBytes?: { bytes: Uint8Array; mime: string };
      fmaskBytes?: { bytes: Uint8Array; mime: string };
      pbr16Bit?: Pbr16BitBufferPayload;
    };

    if (totalLayers > 0) {
      emitProgress?.({
        stepId: 'extract-layers',
        label: 'Extrayendo capas y recursos del paquete',
        detail: `0/${eagerCount || totalLayers} capas visibles`,
        percent: 18,
      });
    }

    const extractedItems = await runWithConcurrency<ManifestLayerEntry, EagerExtracted>(
      manifest.layers,
      concurrency,
      async (layerEntry, index) => {
        if (deferredEntries.has(layerEntry.id)) {
          let svgDataUrl: string | undefined;
          if (layerEntry.svgFile) {
            const svgBytes = await reader.readEntry(
              layerEntry.svgFile,
              limits.maxEntryBytes,
              limits,
              tracker,
              `El proyecto está incompleto: falta el recurso vectorial "${layerEntry.svgFile}".`
            );
            svgDataUrl = rebuildSvgDataUrlFromText(new TextDecoder('utf-8').decode(svgBytes));
          } else if (layerEntry.svgDataUrl) {
            svgDataUrl = sanitizeSvgDataUrl(layerEntry.svgDataUrl);
          }

          let smartObjectData: SmartObjectData | undefined;
          if (layerEntry.smartObjectData) {
            smartObjectData = {
              ...layerEntry.smartObjectData,
              originalObjects: layerEntry.smartObjectData.originalObjects
                ? sanitizeVectorObjectsList(
                    layerEntry.smartObjectData.originalObjects,
                    limits,
                    layerEntry.name || layerEntry.id
                  )
                : undefined,
              originalAdjustmentData: layerEntry.smartObjectData.originalAdjustmentData
                ? JSON.parse(JSON.stringify(layerEntry.smartObjectData.originalAdjustmentData))
                : undefined,
              originalGradientData: layerEntry.smartObjectData.originalGradientData
                ? JSON.parse(JSON.stringify(layerEntry.smartObjectData.originalGradientData))
                : undefined,
            };
          }

          let techMeta: Layer['technicalMapMeta'];
          if (layerEntry.technicalMapMeta) {
            const { pbr16BitFile: _omitPbrFile, ...restMeta } = layerEntry.technicalMapMeta;
            techMeta = {
              ...JSON.parse(JSON.stringify(restMeta)),
              filterData: normalizeFilterData(layerEntry.technicalMapMeta.filterData),
            };
          }

          const shellLayer = buildBaseReconstructedLayer(layerEntry, limits, {
            imageDataUrl: undefined,
            svgDataUrl,
            smartObjectData,
            smartFiltersMask: layerEntry.smartFiltersMask
              ? {
                  ...layerEntry.smartFiltersMask,
                  thumbnailUrl: isSafeThumbnailDataUrl(layerEntry.smartFiltersMask.thumbnailUrl)
                    ? layerEntry.smartFiltersMask.thumbnailUrl
                    : undefined,
                  imageDataUrl: '',
                }
              : undefined,
            mask: layerEntry.mask
              ? {
                  ...layerEntry.mask,
                  thumbnailUrl: isSafeThumbnailDataUrl(layerEntry.mask.thumbnailUrl)
                    ? layerEntry.mask.thumbnailUrl
                    : undefined,
                  imageDataUrl: '',
                }
              : undefined,
            technicalMapMeta: techMeta,
          });
          return { index, deferred: true, layer: shellLayer };
        }

        const res = await extractLayerAssetsFromReader(reader, layerEntry, limits, tracker, {
          rawBinaryAssets: true,
        });
        extractCompleted += 1;
        emitProgress?.({
          stepId: 'extract-layers',
          label: 'Extrayendo capas y recursos del paquete',
          detail: `${extractCompleted}/${Math.max(1, eagerCount)}: ${layerEntry.name || layerEntry.id}`,
          percent: 18 + Math.round((extractCompleted / Math.max(1, eagerCount)) * 27),
        });
        return {
          index,
          deferred: false,
          layer: res.layer,
          rasterBytes: res.rasterBytes,
          maskBytes: res.maskBytes,
          fmaskBytes: res.fmaskBytes,
          pbr16Bit: res.pbr16Bit,
        };
      }
    );

    const hasSavedSelections =
      Array.isArray(manifest.savedSelections) && manifest.savedSelections.length > 0;
    const hasCustomFonts = Array.isArray(manifest.customFonts) && manifest.customFonts.length > 0;
    if (hasSavedSelections || hasCustomFonts) {
      emitProgress?.({
        stepId: 'extract-extras',
        label: 'Extrayendo selecciones y fuentes incrustadas',
        detail: `${manifest.savedSelections?.length ?? 0} selecciones · ${manifest.customFonts?.length ?? 0} fuentes`,
        percent: 48,
      });
    }

    const selectionBins = await runWithConcurrency(
      manifest.savedSelections ?? [],
      concurrency,
      async entry => {
        const bytes = await reader.readEntry(
          entry.selectionFile,
          limits.maxEntryBytes,
          limits,
          tracker,
          `El proyecto está incompleto: falta la selección guardada "${entry.selectionFile}".`
        );
        const header = inspectSurfaceOrRasterHeader(bytes, limits, entry.name || entry.id);
        return { entry, bytes, header };
      }
    );

    const { customFonts, thumbnailUrl } = await readProjectExtras(
      reader, manifest, limits, tracker, concurrency
    );

    const stagedStore = new SurfaceStore();
    const pbr16BitBuffers = new Map<string, Pbr16BitBufferPayload>();
    let hydratedCount = 0;

    if (totalLayers > 0) {
      emitProgress?.({
        stepId: 'hydrate-layers',
        label: 'Decodificando píxeles y máscaras en memoria',
        detail: `0/${Math.max(1, eagerCount)} capas`,
        percent: 50,
      });
    }

    const hydratedRawLayers = await runWithConcurrency(
      extractedItems,
      concurrency,
      async item => {
        if (item.pbr16Bit) {
          pbr16BitBuffers.set(item.layer.id, item.pbr16Bit);
        }
        if (item.deferred) {
          return item.layer;
        }
        const outLayer = await hydrateExtractedLayerSurfaces({
          layer: item.layer,
          doc: normalizedDoc,
          limits,
          targetStore: stagedStore,
          rasterBytes: item.rasterBytes,
          maskBytes: item.maskBytes,
          fmaskBytes: item.fmaskBytes,
          decodeRgba,
          decodeBytes,
        });
        hydratedCount += 1;
        emitProgress?.({
          stepId: 'hydrate-layers',
          label: 'Decodificando píxeles y máscaras en memoria',
          detail: `${hydratedCount}/${Math.max(1, eagerCount)}: ${item.layer.name || item.layer.id}`,
          percent: 50 + Math.round((hydratedCount / Math.max(1, eagerCount)) * 38),
        });
        return outLayer;
      }
    );

    const hydratedLayers = sanitizeOrphanClippingMasks(hydratedRawLayers);

    const hydratedSavedSelections: SavedSelectionEntry[] = [];
    if (selectionBins.length > 0) {
      emitProgress?.({
        stepId: 'hydrate-selections',
        label: 'Reconstruyendo selecciones guardadas',
        detail: `${selectionBins.length} selecciones`,
        percent: 90,
      });
      const builtSelections = await runWithConcurrency(
        selectionBins,
        concurrency,
        async ({ entry, bytes, header }) => {
          const sw = Math.max(1, Math.round(entry.width || normalizedDoc.width));
          const sh = Math.max(1, Math.round(entry.height || normalizedDoc.height));
          assertValidImageDimensions(sw, sh, limits, `Selección ${entry.name || entry.id}`);
          const sid = `surf_saved_sel_${entry.id}`;
          let surf: TiledSurface;
          if (header.isCtil) {
            surf = await imageWorkerClient.decodeTilesBinaryOffThread(
              bytes,
              sid,
              limits,
              `Selección ${entry.name || entry.id}`
            );
            stagedStore.set(surf);
          } else {
            const selOpts: DecodeColorOptions = {
              workingProfile: normalizedDoc.colorSpace,
              skipColorConversion: true,
            };
            const rawSel = decodeBytes
              ? await decodeBytes(bytes, header.mime, sw, sh, selOpts)
              : await decodeRgba(
                  `data:${header.mime};base64,${bytesToBase64(bytes)}`,
                  sw,
                  sh,
                  selOpts
                );
            const rgba = validateDecodedBuffer(rawSel, sw, sh, `Selección ${entry.name || entry.id}`);
            surf = stagedStore.create(sid, sw, sh, [255, 255, 255, 0]);
            surf.loadFromFullRgba(rgba);
          }
          return {
            id: entry.id,
            name: entry.name,
            width: sw,
            height: sh,
            surfaceId: sid,
            thumbnailUrl: stagedStore.renderThumbnailDataUrl(sid),
            createdAt: Date.parse(entry.createdAt) || Date.now(),
          };
        }
      );
      hydratedSavedSelections.push(...builtSelections);
    }

    emitProgress?.({
      stepId: 'staging',
      label: 'Preparando lienzo y superficies',
      detail: `${normalizedDoc.width}×${normalizedDoc.height} px`,
      percent: 93,
    });

    const selectionSurface = stagedStore.create(
      selectionSurfaceId,
      normalizedDoc.width,
      normalizedDoc.height,
      [255, 255, 255, 0]
    );

    let deferredHydrator: DeferredCamiLayerHydrator | undefined;
    if (deferredEntries.size > 0) {
      deferredHydrator = createDeferredHydrator({
        deferredEntries, reader, tracker, limits, normalizedDoc, decodeRgba, decodeBytes, concurrency,
      });
      keepReaderOpen = true;
    }

    return {
      document: normalizedDoc,
      layers: hydratedLayers,
      savedSelections: hydratedSavedSelections,
      customFonts,
      stagedStore,
      selectionSurface,
      thumbnailUrl,
      pbr16BitBuffers,
      deferredHydrator,
    };
  } finally {
    if (!keepReaderOpen) {
      await reader.dispose();
    }
  }
}
