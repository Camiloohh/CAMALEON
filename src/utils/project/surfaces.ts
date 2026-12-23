import { applyPlacement } from '../../engine/smartTransform';
import { DocumentSettings, Layer } from '../../types/editor';
import { SurfaceStore } from '../../engine/SurfaceStore';
import { TiledSurface } from '../../engine/TiledSurface';
import { imageWorkerClient } from '../../engine/workerClient';
import { isRasterBackedLayer } from '../rasterBounds';
import type { DecodeColorOptions } from '../decodeColorManagedRgba';
import { isCtilMagic } from '../camiTilesFormat';
import { ProjectImportLimits } from '../projectLimits';
import { type RgbaBytesDecoder, type RgbaDecoder } from './format';
import { isSafeThumbnailDataUrl, bytesToBase64, assertValidImageDimensions } from './binary';

export function validateDecodedBuffer(
  rgba: Uint8ClampedArray | null | undefined,
  w: number,
  h: number,
  label: string
): Uint8ClampedArray {
  const expected = w * h * 4;
  if (!rgba || rgba.length < expected) {
    throw new Error(`Datos de imagen inválidos al reconstruir "${label}".`);
  }
  return rgba;
}

export async function hydrateExtractedLayerSurfaces(params: {
  layer: Layer;
  doc: DocumentSettings;
  limits: ProjectImportLimits;
  targetStore: SurfaceStore;
  rasterBytes?: { bytes: Uint8Array; mime: string };
  maskBytes?: { bytes: Uint8Array; mime: string };
  fmaskBytes?: { bytes: Uint8Array; mime: string };
  decodeRgba: RgbaDecoder;
  decodeBytes?: RgbaBytesDecoder;
}): Promise<Layer> {
  const { layer, doc, limits, targetStore, rasterBytes, maskBytes, fmaskBytes, decodeRgba, decodeBytes } = params;
  let nextL = layer;
  const rasterSourceUrl =
    layer.imageDataUrl ||
    (layer.type === 'smart_object' && layer.smartObjectData?.originalType === 'raster'
      ? layer.smartObjectData.originalImageDataUrl
      : undefined);

  if (isRasterBackedLayer(layer) && (rasterBytes || rasterSourceUrl)) {
    const w = Math.max(1, Math.round(layer.surfaceWidth || layer.width || doc.width));
    const h = Math.max(1, Math.round(layer.surfaceHeight || layer.height || doc.height));
    assertValidImageDimensions(w, h, limits, layer.name || layer.id);
    const sid = `surf_${layer.id}`;

    let surf: TiledSurface;
    if (rasterBytes && isCtilMagic(rasterBytes.bytes)) {
      surf = await imageWorkerClient.decodeTilesBinaryOffThread(
        rasterBytes.bytes,
        sid,
        limits,
        layer.name || layer.id
      );
      targetStore.set(surf);
    } else {
      const decodeOpts: DecodeColorOptions = {
        workingProfile: doc.workingProfile || doc.colorSpace,
        skipColorConversion: true,
      };
      const rawRgba =
        rasterBytes && decodeBytes
          ? await decodeBytes(rasterBytes.bytes, rasterBytes.mime, w, h, decodeOpts)
          : rasterBytes
            ? await decodeRgba(
                `data:${rasterBytes.mime};base64,${bytesToBase64(rasterBytes.bytes)}`,
                w,
                h,
                decodeOpts
              )
            : await decodeRgba(rasterSourceUrl!, w, h, decodeOpts);
      const rgba = validateDecodedBuffer(rawRgba, w, h, layer.name || layer.id);
      surf = targetStore.create(sid, w, h, [0, 0, 0, 0]);
      surf.loadFromFullRgba(rgba);
    }

    nextL = {
      ...nextL,
      surfaceId: sid,
      surfaceVersion: 0,
      surfaceWidth: surf.width,
      surfaceHeight: surf.height,
      thumbnailUrl:
        isSafeThumbnailDataUrl(layer.thumbnailUrl)
          ? layer.thumbnailUrl
          : targetStore.renderThumbnailDataUrl(sid),
      imageDataUrl: '',
      contentBounds: surf.computeContentBounds(),
    };
  }

  if (layer.mask && (maskBytes || layer.mask.imageDataUrl)) {
    const mw = Math.max(1, Math.round(layer.mask.width || doc.width));
    const mh = Math.max(1, Math.round(layer.mask.height || doc.height));
    assertValidImageDimensions(mw, mh, limits, `Máscara de ${layer.name || layer.id}`);
    const msid = `surf_${layer.mask.id}`;

    if (maskBytes && isCtilMagic(maskBytes.bytes)) {
      const msurf = await imageWorkerClient.decodeTilesBinaryOffThread(
        maskBytes.bytes,
        msid,
        limits,
        `Máscara de ${layer.name || layer.id}`
      );
      targetStore.set(msurf);
    } else {
      const maskOpts: DecodeColorOptions = {
        workingProfile: doc.colorSpace,
        skipColorConversion: true,
      };
      const rawMask =
        maskBytes && decodeBytes
          ? await decodeBytes(maskBytes.bytes, maskBytes.mime, mw, mh, maskOpts)
          : maskBytes
            ? await decodeRgba(
                `data:${maskBytes.mime};base64,${bytesToBase64(maskBytes.bytes)}`,
                mw,
                mh,
                maskOpts
              )
            : await decodeRgba(layer.mask.imageDataUrl, mw, mh, maskOpts);
      const rgba = validateDecodedBuffer(rawMask, mw, mh, `Máscara de ${layer.name || layer.id}`);
      const bg = layer.mask.backgroundValue ?? 255;
      const msurf = targetStore.create(msid, mw, mh, [bg, bg, bg, 255], 1);
      msurf.loadFromFullRgba(rgba);
    }

    nextL = {
      ...nextL,
      mask: {
        ...layer.mask,
        surfaceId: msid,
        surfaceVersion: 0,
        thumbnailUrl: isSafeThumbnailDataUrl(layer.mask.thumbnailUrl)
          ? layer.mask.thumbnailUrl
          : targetStore.renderThumbnailDataUrl(msid),
        imageDataUrl: '',
      },
    };
  }

  if (layer.smartFiltersMask && (fmaskBytes || layer.smartFiltersMask.imageDataUrl)) {
    const mw = Math.max(1, Math.round(layer.smartFiltersMask.width || doc.width));
    const mh = Math.max(1, Math.round(layer.smartFiltersMask.height || doc.height));
    assertValidImageDimensions(mw, mh, limits, `Máscara de filtros de ${layer.name || layer.id}`);
    const fmsid = `surf_${layer.smartFiltersMask.id}`;

    if (fmaskBytes && isCtilMagic(fmaskBytes.bytes)) {
      const fmsurf = await imageWorkerClient.decodeTilesBinaryOffThread(
        fmaskBytes.bytes,
        fmsid,
        limits,
        `Máscara de filtros de ${layer.name || layer.id}`
      );
      targetStore.set(fmsurf);
    } else {
      const fmaskOpts: DecodeColorOptions = {
        workingProfile: doc.colorSpace,
        skipColorConversion: true,
      };
      const rawFmask =
        fmaskBytes && decodeBytes
          ? await decodeBytes(fmaskBytes.bytes, fmaskBytes.mime, mw, mh, fmaskOpts)
          : fmaskBytes
            ? await decodeRgba(
                `data:${fmaskBytes.mime};base64,${bytesToBase64(fmaskBytes.bytes)}`,
                mw,
                mh,
                fmaskOpts
              )
            : await decodeRgba(layer.smartFiltersMask.imageDataUrl, mw, mh, fmaskOpts);
      const rgba = validateDecodedBuffer(
        rawFmask,
        mw,
        mh,
        `Máscara de filtros de ${layer.name || layer.id}`
      );
      const bg = layer.smartFiltersMask.backgroundValue ?? 255;
      const fmsurf = targetStore.create(fmsid, mw, mh, [bg, bg, bg, 255], 1);
      fmsurf.loadFromFullRgba(rgba);
    }

    nextL = {
      ...nextL,
      smartFiltersMask: {
        ...layer.smartFiltersMask,
        surfaceId: fmsid,
        surfaceVersion: 0,
        thumbnailUrl: isSafeThumbnailDataUrl(layer.smartFiltersMask.thumbnailUrl)
          ? layer.smartFiltersMask.thumbnailUrl
          : targetStore.renderThumbnailDataUrl(fmsid),
        imageDataUrl: '',
      },
    };
  }

  return nextL.smartTransform ? applyPlacement(nextL, nextL.smartTransform, targetStore) : nextL;
}
