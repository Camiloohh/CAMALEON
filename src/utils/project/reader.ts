import { Layer } from '../../types/editor';
import { encodeRgbaToUncompressedPngDataUrl } from '../../engine/SurfaceStore';
import { sanitizeOrphanClippingMasks } from '../clippingMasks';
import { decodeTiledSurfaceBinary } from '../camiTilesFormat';
import { getDefaultWorkerConcurrency, runWithConcurrency } from '../concurrency';
import { ZipByteTracker } from '../camiZipStream';
import { camiZipWorkerClient } from '../camiZipWorkerClient';
import { ProjectImportLimits, PROJECT_IMPORT_LIMITS } from '../projectLimits';
import {
  type Pbr16BitBufferPayload,
  type LoadedBinaryAssets,
  type ImportProjectOptions,
  type SerializedSavedSelectionPayload,
  type LoadedProject,
} from './format';
import { validateProjectManifest } from './manifest';
import { bytesToBase64, inspectSurfaceOrRasterHeader } from './binary';
import { extractLayerAssetsFromReader, readProjectExtras } from './layerReader';

/**
 * Parses, validates, and reconstructs a .cami (or legacy .camaleon) ZIP file
 * while enforcing resource limits, path safety, manifest integrity, image/CTIL header
 * dimensions, group nesting depth, and SVG sanitization.
 */
export async function importCamaleonProject(
  file: File | Blob,
  options?: ImportProjectOptions
): Promise<LoadedProject> {
  const limits: ProjectImportLimits = {
    ...PROJECT_IMPORT_LIMITS,
    ...options?.limits,
  };

  if (file.size > limits.maxArchiveBytes) {
    throw new Error(
      `El archivo .cami supera el tamaño máximo permitido (${Math.round(limits.maxArchiveBytes / (1024 * 1024))} MB).`
    );
  }

  const emitProgress = options?.onProgress;
  emitProgress?.({
    stepId: 'zip-open',
    label: 'Descomprimiendo archivo .cami',
    detail: `${(file.size / 1024).toFixed(1)} KB`,
    percent: 8,
  });

  const reader = await camiZipWorkerClient.openArchiveReader(file, limits);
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
    emitProgress?.({
      stepId: 'manifest',
      label: 'Validando manifiesto y dimensiones',
      detail: `${manifest.document.width}×${manifest.document.height} px · ${manifest.layers.length} capas`,
      percent: 16,
    });

    const rawBinary = Boolean(options?.rawBinaryAssets);
    const binaryAssets: LoadedBinaryAssets | undefined = rawBinary
      ? {
          layerRaster: new Map(),
          layerMask: new Map(),
          layerSmartFiltersMask: new Map(),
          smartObjectOrigRaster: new Map(),
          savedSelections: new Map(),
        }
      : undefined;
    const pbr16BitBuffers = new Map<string, Pbr16BitBufferPayload>();
    const totalManifestLayers = manifest.layers.length;
    let extractedLayerCount = 0;

    const concurrency = getDefaultWorkerConcurrency();
    const extracted = await runWithConcurrency(
      manifest.layers,
      concurrency,
      async layerEntry => {
        const res = await extractLayerAssetsFromReader(reader, layerEntry, limits, tracker, {
          rawBinaryAssets: rawBinary,
        });
        extractedLayerCount += 1;
        emitProgress?.({
          stepId: 'extract-layers',
          label: 'Extrayendo capas y recursos del paquete',
          detail: `${extractedLayerCount}/${totalManifestLayers}: ${layerEntry.name || layerEntry.id}`,
          percent:
            18 + Math.round((extractedLayerCount / Math.max(1, totalManifestLayers)) * 27),
        });
        return res;
      }
    );

    const reconstructedLayers: Layer[] = extracted.map(item => {
      if (binaryAssets) {
        if (item.rasterBytes) binaryAssets.layerRaster.set(item.layer.id, item.rasterBytes);
        if (item.maskBytes) binaryAssets.layerMask.set(item.layer.id, item.maskBytes);
        if (item.fmaskBytes) binaryAssets.layerSmartFiltersMask.set(item.layer.id, item.fmaskBytes);
      }
      if (item.pbr16Bit) {
        pbr16BitBuffers.set(item.layer.id, item.pbr16Bit);
      }
      return item.layer;
    });

    const sanitizedLayers = sanitizeOrphanClippingMasks(reconstructedLayers);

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

    const reconstructedSelections: SerializedSavedSelectionPayload[] = await runWithConcurrency(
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
        let imageDataUrl = '';
        if (binaryAssets) {
          binaryAssets.savedSelections.set(entry.id, { bytes, mime: header.mime });
        } else if (header.isCtil) {
          const ssurf = decodeTiledSurfaceBinary(
            bytes,
            `tmp_sel_${entry.id}`,
            limits,
            entry.name || entry.id
          );
          const rgba = ssurf.readRect(0, 0, ssurf.width, ssurf.height);
          imageDataUrl = encodeRgbaToUncompressedPngDataUrl(rgba, ssurf.width, ssurf.height);
        } else {
          imageDataUrl = `data:${header.mime};base64,${bytesToBase64(bytes)}`;
        }
        return {
          id: entry.id,
          name: entry.name,
          width: entry.width || manifest.document.width,
          height: entry.height || manifest.document.height,
          createdAt: entry.createdAt || new Date().toISOString(),
          imageDataUrl,
        };
      }
    );

    const { customFonts, thumbnailUrl } = await readProjectExtras(
      reader, manifest, limits, tracker, concurrency
    );

    return {
      document: {
        ...manifest.document,
        workingProfile: manifest.document.workingProfile || manifest.document.colorSpace || 'srgb',
        blendColorPolicy: manifest.document.blendColorPolicy || 'srgb-companded',
        colorManagementVersion: manifest.document.colorManagementVersion ?? 1,
      },
      layers: sanitizedLayers,
      thumbnailUrl,
      savedSelections: reconstructedSelections.length > 0 ? reconstructedSelections : undefined,
      customFonts: customFonts.length > 0 ? customFonts : undefined,
      binaryAssets,
      pbr16BitBuffers: pbr16BitBuffers.size > 0 ? pbr16BitBuffers : undefined,
    };
  } finally {
    await reader.dispose();
  }
}
