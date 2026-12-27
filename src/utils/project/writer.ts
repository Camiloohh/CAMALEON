import { CustomFont, DocumentSettings, Layer, ProjectManifest, SmartObjectData } from '../../types/editor';
import { normalizeFontMimeType } from '../fonts';
import { normalizeFilterData } from '../../filters/registry';
import { normalizeFolderColor } from '../../constants/folderColors';
import { hasAnyLayerStyleConfigured, normalizeLayerStyles } from '../layerStyles';
import { ZipWriteEntry } from '../camiZipStream';
import { camiZipWorkerClient } from '../camiZipWorkerClient';
import { PROJECT_IMPORT_LIMITS } from '../projectLimits';
import { isLayerEffectivelyVisible } from '../layerVisibility';
import {
  CAMALEON_FORMAT_VERSION,
  APP_VERSION,
  CAMALEON_PREVIEW_ICON_PATH,
  type ProjectBinaryAssets,
  type SerializedSavedSelectionPayload,
} from './format';
import { normalizeSpecialEffectMeta, sanitizeVectorObjectsList } from './manifest';
import {
  parseBase64DataUrl,
  serializeSvgDataUrlForZip,
  isSafeThumbnailDataUrl,
  textEncoder,
  base64ToBytes,
  blobOrBytesToUint8Array,
  classifyBinaryAssetFormat,
} from './binary';

// Vite embeds the same vector as the favicon. Node also writes fixtures without Vite.
declare const __CAMALEON_ICON__: string;
export function buildCamaleonPreviewIconSvg(): string {
  const svg = typeof __CAMALEON_ICON__ === 'string' ? __CAMALEON_ICON__
    : process.getBuiltinModule('fs').readFileSync(new URL('../../../public/icon.svg', import.meta.url), 'utf8');
  return svg.replace('<g ', '<rect width="2160" height="2160" rx="440" fill="#141812"/>\n<g ');
}

/**
 * Generates a 256x256 (max side) thumbnail PNG dataUrl from a rendered document canvas,
 * stamping the Camaleon #90de4d emblem in the bottom-right corner for branded project previews.
 */
export async function createBrandedThumbnailDataUrl(
  sourceCanvas: HTMLCanvasElement
): Promise<string> {
  const maxDim = 256;
  const scale = Math.min(1, maxDim / Math.max(1, sourceCanvas.width, sourceCanvas.height));
  const w = Math.max(64, Math.round(sourceCanvas.width * scale));
  const h = Math.max(64, Math.round(sourceCanvas.height * scale));

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const ctx = outCanvas.getContext('2d');
  if (!ctx) return sourceCanvas.toDataURL('image/png');

  ctx.drawImage(sourceCanvas, 0, 0, w, h);

  const badgeSize = Math.max(28, Math.round(Math.min(w, h) * 0.24));
  const margin = Math.max(6, Math.round(badgeSize * 0.2));
  const bx = w - badgeSize - margin;
  const by = h - badgeSize - margin;

  try {
    const svgText = buildCamaleonPreviewIconSvg();
    const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        ctx.save();
        ctx.shadowColor = 'rgba(0,0,0,0.55)';
        ctx.shadowBlur = 6;
        ctx.shadowOffsetY = 2;
        ctx.drawImage(img, bx, by, badgeSize, badgeSize);
        ctx.restore();
        URL.revokeObjectURL(url);
        resolve();
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve();
      };
      img.src = url;
    });
  } catch {
    // Fallback cleanly without blocking save
  }

  return outCanvas.toDataURL('image/png');
}

/**
 * Serializes the current document, layers, and saved selections into a streaming `.cami` v2 ZIP archive.
 * - Uses STORE (level 0) for already-compressed / binary resources (.tiles, .png, .jpg, .webp, .u16, .woff/.woff2)
 * - Uses DEFLATE level 6 for manifest.json & SVGs, level 1 for compressible font formats
 * - Places manifest.json, preview-icon.svg, thumbnail.png, and visible layers FIRST
 * - Optionally streams ~1 MB chunks directly to `onStreamChunk` (zero full-blob allocation)
 */
export async function exportCamaleonProject(
  document: DocumentSettings,
  layers: Layer[],
  thumbnailDataUrl?: string,
  savedSelections?: SerializedSavedSelectionPayload[],
  customFonts?: CustomFont[],
  binaryAssets?: ProjectBinaryAssets,
  options?: {
    onProgress?: (progress01: number) => void;
    onStreamChunk?: (chunk: Uint8Array) => Promise<void> | void;
  }
): Promise<Blob> {
  const manifest: ProjectManifest = {
    version: CAMALEON_FORMAT_VERSION,
    camaleonVersion: APP_VERSION,
    created: new Date().toISOString(),
    modified: new Date().toISOString(),
    document: { ...document },
    previewIcon: CAMALEON_PREVIEW_ICON_PATH,
    layers: [],
  };

  const sharedImages = new Map<string, { path: string; mime: string; url: string }>();
  const layerById = new Map(layers.map(l => [l.id, l]));
  const visibleLayerEntries: ZipWriteEntry[] = [];
  const hiddenLayerEntries: ZipWriteEntry[] = [];
  const selectionEntries: ZipWriteEntry[] = [];
  const fontEntries: ZipWriteEntry[] = [];

  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i];
    const targetBucket = isLayerEffectivelyVisible(layer, layerById)
      ? visibleLayerEntries
      : hiddenLayerEntries;

    const layerEntry: ProjectManifest['layers'][0] = {
      id: layer.id,
      name: layer.name,
      type: layer.type,
      smartTransform: layer.smartTransform,
      visible: layer.visible,
      locked: layer.locked,
      opacity: layer.opacity,
      blendMode: layer.blendMode,
      x: layer.x,
      y: layer.y,
      width: layer.width,
      height: layer.height,
      rotation: layer.rotation,
      scaleX: layer.scaleX,
      scaleY: layer.scaleY,
      parentId: layer.parentId,
      collapsed: layer.collapsed,
      passThrough: layer.passThrough,
      folderColor: layer.type === 'group' ? normalizeFolderColor(layer.folderColor) : undefined,
      clippingMask: layer.clippingMask ? true : undefined,
      layerStyles: hasAnyLayerStyleConfigured(layer.layerStyles)
        ? normalizeLayerStyles(layer.layerStyles)
        : undefined,
      ...(layer.colorProfileInfo
        ? { colorProfileInfo: JSON.parse(JSON.stringify(layer.colorProfileInfo)) }
        : {}),
    };

    if (layer.surfaceWidth && layer.surfaceHeight) {
      layerEntry.surfaceWidth = layer.surfaceWidth;
      layerEntry.surfaceHeight = layer.surfaceHeight;
    }

    if (isSafeThumbnailDataUrl(layer.thumbnailUrl)) {
      layerEntry.thumbnailUrl = layer.thumbnailUrl;
    }

    if (layer.contentBounds !== undefined) {
      layerEntry.contentBounds = layer.contentBounds ? { ...layer.contentBounds } : null;
    }

    const binaryRaster = binaryAssets?.layerRaster?.get(layer.id);
    if (binaryRaster && (layer.type === 'raster' || layer.type === 'smart_object')) {
      const bytes = await blobOrBytesToUint8Array(binaryRaster);
      const { ext } = classifyBinaryAssetFormat(bytes);
      const filePath = `layers/layer_${layer.id}.${ext}`;
      layerEntry.rasterFile = filePath;
      targetBucket.push({ path: filePath, data: bytes, compression: 'STORE', level: 0 });
    } else if (layer.imageDataUrl && (layer.type === 'raster' || layer.type === 'smart_object')) {
      const parsed = parseBase64DataUrl(layer.imageDataUrl);
      const filePath = `layers/layer_${layer.id}.${parsed?.ext || 'png'}`;
      layerEntry.rasterFile = filePath;
      const base64Data = parsed?.base64 ?? (layer.imageDataUrl.split(',')[1] || '');
      targetBucket.push({
        path: filePath,
        data: base64ToBytes(base64Data),
        compression: 'STORE',
        level: 0,
      });
    }

    if (layer.svgDataUrl) {
      try {
        const svgSerialized = serializeSvgDataUrlForZip(layer.svgDataUrl);
        if (svgSerialized.svgText !== undefined) {
          const svgPath = `layers/svg_${layer.id}.svg`;
          layerEntry.svgFile = svgPath;
          targetBucket.push({
            path: svgPath,
            data: textEncoder.encode(svgSerialized.svgText),
            compression: 'DEFLATE',
            level: 6,
          });
        } else if (svgSerialized.inline) {
          layerEntry.svgDataUrl = svgSerialized.inline;
        }
      } catch {
        // Omit invalid SVG payloads safely during serialization
      }
    }

    if (layer.objects && layer.objects.length > 0) {
      layerEntry.objects = sanitizeVectorObjectsList(
        layer.objects,
        PROJECT_IMPORT_LIMITS,
        layer.name || layer.id
      );
    }

    if (layer.adjustmentData) {
      layerEntry.adjustmentData = JSON.parse(JSON.stringify(layer.adjustmentData));
    }

    if (layer.gradientData) {
      layerEntry.gradientData = JSON.parse(JSON.stringify(layer.gradientData));
    }

    if (layer.smartObjectData) {
      const smartCopy: SmartObjectData = {
        textSourceId: layer.smartObjectData.textSourceId,
        sourceId: layer.smartObjectData.sourceId,
        originalType: layer.smartObjectData.originalType,
        originalWidth: layer.smartObjectData.originalWidth,
        originalHeight: layer.smartObjectData.originalHeight,
        ...(layer.smartObjectData.detectedColorProfile
          ? { detectedColorProfile: layer.smartObjectData.detectedColorProfile }
          : {}),
        originalObjects: layer.smartObjectData.originalObjects
          ? sanitizeVectorObjectsList(
              layer.smartObjectData.originalObjects,
              PROJECT_IMPORT_LIMITS,
              layer.name || layer.id
            )
          : undefined,
        originalAdjustmentData: layer.smartObjectData.originalAdjustmentData
          ? JSON.parse(JSON.stringify(layer.smartObjectData.originalAdjustmentData))
          : undefined,
        originalGradientData: layer.smartObjectData.originalGradientData
          ? JSON.parse(JSON.stringify(layer.smartObjectData.originalGradientData))
          : undefined,
      };

      const binarySmartOrig = binaryAssets?.smartObjectOrigRaster?.get(layer.id);
      const sharedId = layer.smartObjectData.sourceId;
      const shared = sharedId ? sharedImages.get(sharedId) : undefined;
      if (!binarySmartOrig && shared && shared.url === layer.smartObjectData.originalImageDataUrl) {
        layerEntry.smartObjectOriginalRasterFile = shared.path;
        layerEntry.smartObjectOriginalRasterMime = shared.mime;
      } else if (binarySmartOrig) {
        const bytes = await blobOrBytesToUint8Array(binarySmartOrig.data);
        const origPath = `layers/smart_orig_${layer.id}.${binarySmartOrig.ext}`;
        layerEntry.smartObjectOriginalRasterFile = origPath;
        layerEntry.smartObjectOriginalRasterMime = binarySmartOrig.mime;
        targetBucket.push({ path: origPath, data: bytes, compression: 'STORE', level: 0 });
      } else if (layer.smartObjectData.originalImageDataUrl) {
        const parsedOrig = parseBase64DataUrl(layer.smartObjectData.originalImageDataUrl);
        if (parsedOrig) {
          const origPath = `layers/smart_orig_${layer.id}.${parsedOrig.ext}`;
          layerEntry.smartObjectOriginalRasterFile = origPath;
          layerEntry.smartObjectOriginalRasterMime = parsedOrig.mime;
          if (sharedId) sharedImages.set(sharedId, {
            path: origPath, mime: parsedOrig.mime, url: layer.smartObjectData.originalImageDataUrl,
          });
          targetBucket.push({
            path: origPath,
            data: base64ToBytes(parsedOrig.base64),
            compression: 'STORE',
            level: 0,
          });
        } else {
          smartCopy.originalImageDataUrl = layer.smartObjectData.originalImageDataUrl;
        }
      }

      if (layer.smartObjectData.originalSvgDataUrl) {
        try {
          const origSvgSerialized = serializeSvgDataUrlForZip(
            layer.smartObjectData.originalSvgDataUrl
          );
          if (origSvgSerialized.svgText !== undefined) {
            const origSvgPath = `layers/smart_orig_svg_${layer.id}.svg`;
            layerEntry.smartObjectOriginalSvgFile = origSvgPath;
            targetBucket.push({
              path: origSvgPath,
              data: textEncoder.encode(origSvgSerialized.svgText),
              compression: 'DEFLATE',
              level: 6,
            });
          } else if (origSvgSerialized.inline) {
            smartCopy.originalSvgDataUrl = origSvgSerialized.inline;
          }
        } catch {
          // Omit invalid SVG payloads safely during serialization
        }
      }

      layerEntry.smartObjectData = smartCopy;
    }

    if (layer.smartFilters && layer.smartFilters.length > 0) {
      layerEntry.smartFilters = JSON.parse(JSON.stringify(layer.smartFilters));
      layerEntry.smartFiltersEnabled = layer.smartFiltersEnabled ?? true;
      layerEntry.smartFiltersCollapsed = layer.smartFiltersCollapsed ?? false;
    }

    const binaryFmask = binaryAssets?.layerSmartFiltersMask?.get(layer.id);
    if (layer.smartFiltersMask && (binaryFmask || layer.smartFiltersMask.imageDataUrl)) {
      const { imageDataUrl: fmaskDataUrl, ...fmaskMeta } = layer.smartFiltersMask;
      if (fmaskMeta.thumbnailUrl && !isSafeThumbnailDataUrl(fmaskMeta.thumbnailUrl)) {
        delete fmaskMeta.thumbnailUrl;
      }
      layerEntry.smartFiltersMask = fmaskMeta;
      if (binaryFmask) {
        const bytes = await blobOrBytesToUint8Array(binaryFmask);
        const { ext } = classifyBinaryAssetFormat(bytes);
        const fmaskPath = `layers/fmask_${layer.id}.${ext}`;
        layerEntry.smartFiltersMaskFile = fmaskPath;
        targetBucket.push({ path: fmaskPath, data: bytes, compression: 'STORE', level: 0 });
      } else {
        const fmaskPath = `layers/fmask_${layer.id}.png`;
        layerEntry.smartFiltersMaskFile = fmaskPath;
        const fmaskBase64 = fmaskDataUrl.split(',')[1] || '';
        targetBucket.push({
          path: fmaskPath,
          data: base64ToBytes(fmaskBase64),
          compression: 'STORE',
          level: 0,
        });
      }
    }

    const binaryMask = binaryAssets?.layerMask?.get(layer.id);
    if (layer.mask && (binaryMask || layer.mask.imageDataUrl)) {
      const { imageDataUrl: maskDataUrl, ...maskMeta } = layer.mask;
      if (maskMeta.thumbnailUrl && !isSafeThumbnailDataUrl(maskMeta.thumbnailUrl)) {
        delete maskMeta.thumbnailUrl;
      }
      layerEntry.mask = maskMeta;
      if (binaryMask) {
        const bytes = await blobOrBytesToUint8Array(binaryMask);
        const { ext } = classifyBinaryAssetFormat(bytes);
        const maskPath = `layers/mask_${layer.id}.${ext}`;
        layerEntry.maskFile = maskPath;
        targetBucket.push({ path: maskPath, data: bytes, compression: 'STORE', level: 0 });
      } else {
        const maskPath = `layers/mask_${layer.id}.png`;
        layerEntry.maskFile = maskPath;
        const maskBase64 = maskDataUrl.split(',')[1] || '';
        targetBucket.push({
          path: maskPath,
          data: base64ToBytes(maskBase64),
          compression: 'STORE',
          level: 0,
        });
      }
    }

    if (layer.technicalMapMeta) {
      const metaCopy = {
        ...JSON.parse(JSON.stringify(layer.technicalMapMeta)),
        filterData: normalizeFilterData(layer.technicalMapMeta.filterData),
      };
      delete metaCopy.pbr16BitFile;
      const binaryPbr = binaryAssets?.pbr16Bit?.get(layer.id);
      if (binaryPbr && binaryPbr.byteLength >= 16) {
        const pbrPath = `pbr/pbr_${layer.id}.u16`;
        metaCopy.pbr16BitFile = pbrPath;
        targetBucket.push({
          path: pbrPath,
          data: binaryPbr,
          compression: 'STORE',
          level: 0,
        });
      }
      layerEntry.technicalMapMeta = metaCopy;
    }

    if (layer.specialEffectMeta) {
      const normalizedMeta = normalizeSpecialEffectMeta(layer.specialEffectMeta);
      if (normalizedMeta) {
        layerEntry.specialEffectMeta = normalizedMeta;
      }
    }

    manifest.layers.push(layerEntry);
  }

  if (savedSelections && savedSelections.length > 0) {
    manifest.savedSelections = [];
    for (const sel of savedSelections) {
      const binarySel = binaryAssets?.savedSelections?.get(sel.id);
      let selBytes: Uint8Array;
      let ext = 'png';
      if (binarySel) {
        selBytes = await blobOrBytesToUint8Array(binarySel);
        ext = classifyBinaryAssetFormat(selBytes).ext;
      } else {
        const base64Data = sel.imageDataUrl.split(',')[1] || '';
        selBytes = base64ToBytes(base64Data);
      }
      const selPath = `selections/sel_${sel.id}.${ext}`;
      selectionEntries.push({
        path: selPath,
        data: selBytes,
        compression: 'STORE',
        level: 0,
      });
      manifest.savedSelections.push({
        id: sel.id,
        name: sel.name,
        width: sel.width,
        height: sel.height,
        createdAt: sel.createdAt,
        selectionFile: selPath,
      });
    }
  }

  if (customFonts && customFonts.length > 0) {
    manifest.customFonts = [];
    for (const font of customFonts) {
      if (!font.dataUrl) continue;
      const parsed = parseBase64DataUrl(font.dataUrl);
      const fileExt =
        font.fileName.split('.').pop()?.toLowerCase() || parsed?.ext || 'ttf';
      const safeId = font.id.replace(/[^a-zA-Z0-9_-]/g, '_');
      const fontPath = `fonts/font_${safeId}.${fileExt}`;
      const base64Data = parsed?.base64 ?? (font.dataUrl.split(',')[1] || '');
      const mimeType = normalizeFontMimeType(parsed?.mime, font.format, font.fileName);
      const isPrecompressedFont = fileExt === 'woff' || fileExt === 'woff2';
      fontEntries.push({
        path: fontPath,
        data: base64ToBytes(base64Data),
        compression: isPrecompressedFont ? 'STORE' : 'DEFLATE',
        level: isPrecompressedFont ? 0 : 1,
      });
      manifest.customFonts.push({
        id: font.id,
        name: font.name,
        format: font.format,
        fileName: font.fileName,
        fileSize: font.fileSize,
        dateAdded: font.dateAdded,
        fontFile: fontPath,
        mimeType,
      });
    }
  }

  // Order critical metadata & preview FIRST, then visible layers, then hidden layers, selections, fonts
  const orderedEntries: ZipWriteEntry[] = [
    {
      path: 'manifest.json',
      data: textEncoder.encode(JSON.stringify(manifest, null, 2)),
      compression: 'DEFLATE',
      level: 6,
    },
    {
      path: CAMALEON_PREVIEW_ICON_PATH,
      data: textEncoder.encode(buildCamaleonPreviewIconSvg()),
      compression: 'DEFLATE',
      level: 6,
    },
  ];

  if (binaryAssets?.thumbnail) {
    orderedEntries.push({
      path: 'thumbnail.png',
      data: await blobOrBytesToUint8Array(binaryAssets.thumbnail),
      compression: 'STORE',
      level: 0,
    });
  } else if (thumbnailDataUrl) {
    const thumbBase64 = thumbnailDataUrl.split(',')[1] || '';
    orderedEntries.push({
      path: 'thumbnail.png',
      data: base64ToBytes(thumbBase64),
      compression: 'STORE',
      level: 0,
    });
  }

  orderedEntries.push(
    ...visibleLayerEntries,
    ...hiddenLayerEntries,
    ...selectionEntries,
    ...fontEntries
  );

  if (options?.onStreamChunk) {
    const streamSink = options.onStreamChunk;
    await camiZipWorkerClient.writeZipStream(orderedEntries, {
      onChunk: streamSink,
      onProgress: options.onProgress,
    });
    return new Blob([], { type: 'application/zip' });
  }

  const zipChunks: Uint8Array<ArrayBuffer>[] = [];
  await camiZipWorkerClient.writeZipStream(orderedEntries, {
    onChunk: chunk => {
      zipChunks.push(chunk as Uint8Array<ArrayBuffer>);
    },
    onProgress: options?.onProgress,
  });
  return new Blob(zipChunks, { type: 'application/zip' });
}
