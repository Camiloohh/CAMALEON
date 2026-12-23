import { CustomFont, Layer, ProjectManifest, SmartObjectData } from '../../types/editor';
import { encodeRgbaToUncompressedPngDataUrl } from '../../engine/SurfaceStore';
import { inferFontMimeType, normalizeFontMimeType, sanitizeFontFamilyName } from '../fonts';
import { sanitizeSvgDataUrl } from '../svgSecurity';
import { isProfessionalFilterType, normalizeFilterData } from '../../filters/registry';
import { normalizeFolderColor } from '../../constants/folderColors';
import { hasAnyLayerStyleConfigured, normalizeLayerStyles } from '../layerStyles';
import { decodeTiledSurfaceBinary } from '../camiTilesFormat';
import { runWithConcurrency } from '../concurrency';
import { ZipArchiveReader, ZipByteTracker } from '../camiZipStream';
import { ProjectImportLimits } from '../projectLimits';
import { type Pbr16BitBufferPayload, decodePbrU16Binary, type ManifestLayerEntry } from './format';
import { normalizeSpecialEffectMeta, sanitizeVectorObjectsList } from './manifest';
import {
  looksLikeDisguisedMarkup,
  rebuildSvgDataUrlFromText,
  isSafeThumbnailDataUrl,
  bytesToBase64,
  inspectEncodedRasterHeader,
  inspectSurfaceOrRasterHeader,
} from './binary';

export function buildBaseReconstructedLayer(
  layerEntry: ManifestLayerEntry,
  limits: ProjectImportLimits,
  fields: {
    imageDataUrl?: string;
    svgDataUrl?: string;
    smartObjectData?: SmartObjectData;
    smartFiltersMask?: Layer['smartFiltersMask'];
    mask?: Layer['mask'];
    technicalMapMeta?: Layer['technicalMapMeta'];
  }
): Layer {
  return {
    id: layerEntry.id,
    name: layerEntry.name,
    type: layerEntry.type,
    visible: layerEntry.visible ?? true,
    locked: layerEntry.locked ?? false,
    opacity: layerEntry.opacity ?? 1,
    blendMode: layerEntry.blendMode ?? 'normal',
    x: layerEntry.x ?? 0,
    y: layerEntry.y ?? 0,
    width: layerEntry.width,
    height: layerEntry.height,
    rotation: layerEntry.rotation ?? 0,
    scaleX: layerEntry.scaleX ?? 1,
    scaleY: layerEntry.scaleY ?? 1,
    parentId: layerEntry.parentId ?? null,
    collapsed: layerEntry.collapsed ?? false,
    passThrough: typeof layerEntry.passThrough === 'boolean' ? layerEntry.passThrough : undefined,
    folderColor: layerEntry.type === 'group' ? normalizeFolderColor(layerEntry.folderColor) : undefined,
    clippingMask: layerEntry.clippingMask ? true : undefined,
    layerStyles:
      layerEntry.layerStyles && hasAnyLayerStyleConfigured(layerEntry.layerStyles)
        ? normalizeLayerStyles(layerEntry.layerStyles)
        : undefined,
    imageDataUrl: fields.imageDataUrl,
    surfaceWidth: layerEntry.surfaceWidth,
    surfaceHeight: layerEntry.surfaceHeight,
    thumbnailUrl: isSafeThumbnailDataUrl(layerEntry.thumbnailUrl)
      ? layerEntry.thumbnailUrl
      : undefined,
    svgDataUrl: fields.svgDataUrl,
    objects: layerEntry.objects
      ? sanitizeVectorObjectsList(layerEntry.objects, limits, layerEntry.name || layerEntry.id)
      : [],
    adjustmentData: layerEntry.adjustmentData
      ? JSON.parse(JSON.stringify(layerEntry.adjustmentData))
      : undefined,
    gradientData: layerEntry.gradientData
      ? JSON.parse(JSON.stringify(layerEntry.gradientData))
      : undefined,
    smartObjectData: fields.smartObjectData,
    smartTransform: layerEntry.smartTransform,
    smartFilters: layerEntry.smartFilters
      ? layerEntry.smartFilters.map(sf => ({
          ...JSON.parse(JSON.stringify(sf)),
          data: isProfessionalFilterType(sf.type)
            ? normalizeFilterData(sf.data, sf.type)
            : JSON.parse(JSON.stringify(sf.data)),
        }))
      : undefined,
    smartFiltersEnabled: layerEntry.smartFiltersEnabled,
    smartFiltersCollapsed: layerEntry.smartFiltersCollapsed,
    smartFiltersMask: fields.smartFiltersMask,
    contentBounds:
      layerEntry.contentBounds !== undefined
        ? layerEntry.contentBounds
          ? { ...layerEntry.contentBounds }
          : null
        : undefined,
    mask: fields.mask,
    ...(layerEntry.colorProfileInfo
      ? { colorProfileInfo: JSON.parse(JSON.stringify(layerEntry.colorProfileInfo)) }
      : {}),
    ...(fields.technicalMapMeta
      ? { technicalMapMeta: fields.technicalMapMeta }
      : {}),
    ...(layerEntry.specialEffectMeta
      ? (() => {
          const normalizedMeta = normalizeSpecialEffectMeta(layerEntry.specialEffectMeta);
          return normalizedMeta ? { specialEffectMeta: normalizedMeta } : {};
        })()
      : {}),
  };
}

export function hasDeferrableLayerBinaryAssets(entry: ManifestLayerEntry): boolean {
  return Boolean(
    entry.rasterFile ||
      entry.maskFile ||
      entry.smartFiltersMaskFile ||
      entry.smartObjectOriginalRasterFile ||
      entry.technicalMapMeta?.pbr16BitFile
  );
}

export async function extractLayerAssetsFromReader(
  reader: ZipArchiveReader,
  layerEntry: ManifestLayerEntry,
  limits: ProjectImportLimits,
  tracker: ZipByteTracker,
  options: { rawBinaryAssets: boolean }
): Promise<{
  layer: Layer;
  rasterBytes?: { bytes: Uint8Array; mime: string };
  maskBytes?: { bytes: Uint8Array; mime: string };
  fmaskBytes?: { bytes: Uint8Array; mime: string };
  pbr16Bit?: Pbr16BitBufferPayload;
}> {
  let imageDataUrl: string | undefined = undefined;
  let rasterBytes: { bytes: Uint8Array; mime: string } | undefined = undefined;

  if (layerEntry.rasterFile) {
    const bytes = await reader.readEntry(
      layerEntry.rasterFile,
      limits.maxEntryBytes,
      limits,
      tracker,
      `El proyecto está incompleto: falta el recurso "${layerEntry.rasterFile}".`
    );
    const header = inspectSurfaceOrRasterHeader(bytes, limits, layerEntry.name || layerEntry.id);
    if (options.rawBinaryAssets) {
      rasterBytes = { bytes, mime: header.mime };
    } else if (header.isCtil) {
      const surf = decodeTiledSurfaceBinary(bytes, `tmp_${layerEntry.id}`, limits, layerEntry.name || layerEntry.id);
      const rgba = surf.readRect(0, 0, surf.width, surf.height);
      imageDataUrl = encodeRgbaToUncompressedPngDataUrl(rgba, surf.width, surf.height);
    } else {
      imageDataUrl = `data:${header.mime};base64,${bytesToBase64(bytes)}`;
    }
  }

  let svgDataUrl: string | undefined = undefined;
  if (layerEntry.svgFile) {
    const svgBytes = await reader.readEntry(
      layerEntry.svgFile,
      limits.maxEntryBytes,
      limits,
      tracker,
      `El proyecto está incompleto: falta el recurso vectorial "${layerEntry.svgFile}".`
    );
    const svgText = new TextDecoder('utf-8').decode(svgBytes);
    svgDataUrl = rebuildSvgDataUrlFromText(svgText);
  } else if (layerEntry.svgDataUrl) {
    svgDataUrl = sanitizeSvgDataUrl(layerEntry.svgDataUrl);
  }

  let reconstructedSmartObjectData: SmartObjectData | undefined = undefined;
  if (layerEntry.smartObjectData) {
    reconstructedSmartObjectData = {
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

    if (layerEntry.smartObjectOriginalRasterFile) {
      const bytes = await reader.readEntry(
        layerEntry.smartObjectOriginalRasterFile,
        limits.maxEntryBytes,
        limits,
        tracker,
        `El proyecto está incompleto: falta el recurso de objeto inteligente "${layerEntry.smartObjectOriginalRasterFile}".`
      );
      const header = inspectEncodedRasterHeader(
        bytes,
        limits,
        `Objeto inteligente ${layerEntry.name || layerEntry.id}`
      );
      reconstructedSmartObjectData.originalImageDataUrl = `data:${header.mime};base64,${bytesToBase64(bytes)}`;
    }

    if (layerEntry.smartObjectOriginalSvgFile) {
      const origSvgBytes = await reader.readEntry(
        layerEntry.smartObjectOriginalSvgFile,
        limits.maxEntryBytes,
        limits,
        tracker,
        `El proyecto está incompleto: falta el recurso SVG de objeto inteligente "${layerEntry.smartObjectOriginalSvgFile}".`
      );
      const origSvgText = new TextDecoder('utf-8').decode(origSvgBytes);
      reconstructedSmartObjectData.originalSvgDataUrl = rebuildSvgDataUrlFromText(origSvgText);
    } else if (reconstructedSmartObjectData.originalSvgDataUrl) {
      reconstructedSmartObjectData.originalSvgDataUrl = sanitizeSvgDataUrl(
        reconstructedSmartObjectData.originalSvgDataUrl
      );
    }
  }

  let reconstructedMask: Layer['mask'] = undefined;
  let maskBytesOut: { bytes: Uint8Array; mime: string } | undefined = undefined;
  if (layerEntry.maskFile && layerEntry.mask) {
    const maskBytes = await reader.readEntry(
      layerEntry.maskFile,
      limits.maxEntryBytes,
      limits,
      tracker,
      `El proyecto está incompleto: falta la máscara "${layerEntry.maskFile}".`
    );
    const maskHeader = inspectSurfaceOrRasterHeader(
      maskBytes,
      limits,
      `Máscara de ${layerEntry.name || layerEntry.id}`
    );
    if (options.rawBinaryAssets) {
      maskBytesOut = { bytes: maskBytes, mime: maskHeader.mime };
      reconstructedMask = { ...layerEntry.mask, imageDataUrl: '' };
    } else if (maskHeader.isCtil) {
      const msurf = decodeTiledSurfaceBinary(
        maskBytes,
        `tmp_mask_${layerEntry.id}`,
        limits,
        `Máscara de ${layerEntry.name || layerEntry.id}`
      );
      const rgba = msurf.readRect(0, 0, msurf.width, msurf.height);
      reconstructedMask = {
        ...layerEntry.mask,
        imageDataUrl: encodeRgbaToUncompressedPngDataUrl(rgba, msurf.width, msurf.height),
      };
    } else {
      reconstructedMask = {
        ...layerEntry.mask,
        imageDataUrl: `data:${maskHeader.mime};base64,${bytesToBase64(maskBytes)}`,
      };
    }
  }

  let reconstructedSmartFiltersMask: Layer['smartFiltersMask'] = undefined;
  let fmaskBytesOut: { bytes: Uint8Array; mime: string } | undefined = undefined;
  if (layerEntry.smartFiltersMaskFile && layerEntry.smartFiltersMask) {
    const fmaskBytes = await reader.readEntry(
      layerEntry.smartFiltersMaskFile,
      limits.maxEntryBytes,
      limits,
      tracker,
      `El proyecto está incompleto: falta la máscara de filtros "${layerEntry.smartFiltersMaskFile}".`
    );
    const fmaskHeader = inspectSurfaceOrRasterHeader(
      fmaskBytes,
      limits,
      `Máscara de filtros de ${layerEntry.name || layerEntry.id}`
    );
    if (options.rawBinaryAssets) {
      fmaskBytesOut = { bytes: fmaskBytes, mime: fmaskHeader.mime };
      reconstructedSmartFiltersMask = { ...layerEntry.smartFiltersMask, imageDataUrl: '' };
    } else if (fmaskHeader.isCtil) {
      const fsurf = decodeTiledSurfaceBinary(
        fmaskBytes,
        `tmp_fmask_${layerEntry.id}`,
        limits,
        `Máscara de filtros de ${layerEntry.name || layerEntry.id}`
      );
      const rgba = fsurf.readRect(0, 0, fsurf.width, fsurf.height);
      reconstructedSmartFiltersMask = {
        ...layerEntry.smartFiltersMask,
        imageDataUrl: encodeRgbaToUncompressedPngDataUrl(rgba, fsurf.width, fsurf.height),
      };
    } else {
      reconstructedSmartFiltersMask = {
        ...layerEntry.smartFiltersMask,
        imageDataUrl: `data:${fmaskHeader.mime};base64,${bytesToBase64(fmaskBytes)}`,
      };
    }
  }

  let reconstructedTechnicalMapMeta = undefined;
  let decodedPbr: Pbr16BitBufferPayload | undefined = undefined;
  if (layerEntry.technicalMapMeta) {
    if (layerEntry.technicalMapMeta.pbr16BitFile) {
      const pbrBytes = await reader.readEntry(
        layerEntry.technicalMapMeta.pbr16BitFile,
        limits.maxEntryBytes,
        limits,
        tracker,
        `El proyecto está incompleto: falta el mapa técnico 16-bit "${layerEntry.technicalMapMeta.pbr16BitFile}".`
      );
      decodedPbr = decodePbrU16Binary(
        pbrBytes,
        limits,
        `Mapa 16-bit de ${layerEntry.name || layerEntry.id}`
      );
    }
    const { pbr16BitFile: _omitPbrFile, ...restMeta } = layerEntry.technicalMapMeta;
    reconstructedTechnicalMapMeta = {
      ...JSON.parse(JSON.stringify(restMeta)),
      filterData: normalizeFilterData(layerEntry.technicalMapMeta.filterData),
    };
  }

  return {
    layer: buildBaseReconstructedLayer(layerEntry, limits, {
      imageDataUrl,
      svgDataUrl,
      smartObjectData: reconstructedSmartObjectData,
      smartFiltersMask: reconstructedSmartFiltersMask,
      mask: reconstructedMask,
      technicalMapMeta: reconstructedTechnicalMapMeta,
    }),
    rasterBytes: rasterBytes,
    maskBytes: maskBytesOut,
    fmaskBytes: fmaskBytesOut,
    pbr16Bit: decodedPbr,
  };
}

export async function readProjectExtras(
  reader: ZipArchiveReader,
  manifest: ProjectManifest,
  limits: ProjectImportLimits,
  tracker: ZipByteTracker,
  concurrency: number
) {
  const customFonts: CustomFont[] = await runWithConcurrency(
    manifest.customFonts ?? [],
    concurrency,
    async fontEntry => {
      const bytes = await reader.readEntry(
        fontEntry.fontFile,
        limits.maxEntryBytes,
        limits,
        tracker,
        `El proyecto está incompleto: falta la fuente "${fontEntry.fontFile}".`
      );
      if (looksLikeDisguisedMarkup(bytes)) {
        throw new Error(
          `El recurso de fuente "${fontEntry.fontFile}" contiene marcado no permitido.`
        );
      }
      const base64 = bytesToBase64(bytes);
      const mimeType =
        normalizeFontMimeType(fontEntry.mimeType, fontEntry.format, fontEntry.fileName) ||
        inferFontMimeType(fontEntry.format, fontEntry.fileName);
      return {
        id: fontEntry.id,
        name: sanitizeFontFamilyName(fontEntry.name, 'Fuente Importada'),
        format: fontEntry.format,
        fileName: fontEntry.fileName,
        fileSize: fontEntry.fileSize,
        dateAdded: fontEntry.dateAdded || Date.now(),
        dataUrl: `data:${mimeType};base64,${base64}`,
      };
    }
  );

  let thumbnailUrl: string | undefined;
  if (reader.hasEntry('thumbnail.png')) {
    const thumbBytes = await reader.readEntry(
      'thumbnail.png',
      limits.maxEntryBytes,
      limits,
      tracker,
      'Falta miniatura'
    );
    const header = inspectEncodedRasterHeader(thumbBytes, limits, 'thumbnail.png');
    thumbnailUrl = `data:${header.mime};base64,${bytesToBase64(thumbBytes)}`;
  }

  return { customFonts, thumbnailUrl };
}
