/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { readCameraExif, type CameraExif } from '../../utils/cameraExif';
import { useCallback } from 'react';
import { DocumentSettings, Layer, Point } from '../../types/editor';
import { surfaceStore } from '../../engine/SurfaceStore';
import { PROJECT_IMPORT_LIMITS } from '../../utils/projectLimits';
import { buildImportedImageSmartObjectLayer, hasSameAspectRatio } from '../../utils/rasterBounds';
import { ColorManagementSettings, ProfileImportDecision } from '../../utils/colorManagement/types';
import {
  DEFAULT_COLOR_MANAGEMENT_SETTINGS,
  loadColorManagementSettings,
  resolveCustomProfileBytes,
} from '../../utils/colorManagement/colorSettingsStore';
import { getProfileDisplayName, toCanvasWorkingColorSpace } from '../../utils/colorManagement/iccProfiles';
import { decodeImageBlobWithColorAudit, DecodedColorManagedResult } from '../../utils/decodeColorManagedRgba';
import { LocalFileHandle } from '../../utils/localFileAccess';
import { classifyDroppedFile, computePlacedAssetRect } from '../../utils/dropAndPasteHelpers';
import type { UseProjectLifecycleParams } from './types';

function resolveImportProfile(currentDoc: DocumentSettings, currentSettings?: ColorManagementSettings) {
  const settings =
    currentSettings ||
    (typeof window !== 'undefined'
      ? loadColorManagementSettings()
      : DEFAULT_COLOR_MANAGEMENT_SETTINGS);
  const workingProfile =
    currentDoc.workingProfile || settings.workingRgbProfile || currentDoc.colorSpace || 'srgb';
  const workingProfileName =
    currentDoc.workingProfileName || settings.workingProfileName;
  const targetIccBytes = resolveCustomProfileBytes(
    workingProfile,
    settings.customProfiles,
    currentDoc.workingCustomIccBase64
  );
  return { settings, workingProfile, workingProfileName, targetIccBytes };
}

type Params = Pick<UseProjectLifecycleParams,
    'docRef' | 'layersRef' | 'activeLayerIdRef' | 'colorSettingsRef' | 'activeModalRef'
    | 'setLayers' | 'setActiveLayerId' | 'setSelectedLayerIds' | 'setSelectedVectorObjectId'
    | 'setActiveTool' | 'setProjectStatusError' | 'pushHistory' | 'openModal'
    | 'closeModal'
>;

export function useImageImport(
  {
    docRef,
    layersRef,
    activeLayerIdRef,
    colorSettingsRef,
    activeModalRef,
    setLayers,
    setActiveLayerId,
    setSelectedLayerIds,
    setSelectedVectorObjectId,
    setActiveTool,
    setProjectStatusError,
    pushHistory,
    openModal,
    closeModal,
  }: Params,
  { handleRequestOpenProjectFile }: {
    handleRequestOpenProjectFile: (file: File, fileHandle?: LocalFileHandle | null) => void;
  }
) {
  const commitDecodedImageLayer = useCallback(
    (
      fileName: string,
      dataUrl: string,
      decoded: DecodedColorManagedResult,
      placementOpts?: { dropDocPos?: Point | null; staggerIndex?: number }
    ) => {
      const currentLayers = layersRef.current;
      const currentDoc = docRef.current;
      const workingProfile = currentDoc.workingProfile || currentDoc.colorSpace || 'srgb';
      const canvasWorkingSpace = toCanvasWorkingColorSpace(workingProfile);
      const activeL = currentLayers.find(l => l.id === activeLayerIdRef.current);
      const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const sid = `surf_img_${uniqueSuffix}`;

      const surf = surfaceStore.create(sid, decoded.width, decoded.height, [0, 0, 0, 0]);
      surf.loadFromFullRgba(decoded.rgba);
      surfaceStore.registerDecodedSource(sid, dataUrl, canvasWorkingSpace);
      const thumb = surfaceStore.renderThumbnailDataUrl(sid);
      const contentBounds = surf.computeContentBounds();
      const detectedColorProfile = decoded.layerColorInfo.profileName;
      const staggerIndex = placementOpts?.staggerIndex ?? 0;
      const isAspectCanvasMatch = hasSameAspectRatio(
        decoded.width,
        decoded.height,
        currentDoc.width,
        currentDoc.height
      );
      const placementOverride = isAspectCanvasMatch
        ? { x: 0, y: 0, width: Math.round(currentDoc.width), height: Math.round(currentDoc.height) }
        : placementOpts?.dropDocPos || staggerIndex > 0
          ? computePlacedAssetRect(
              decoded.width,
              decoded.height,
              currentDoc.width,
              currentDoc.height,
              placementOpts?.dropDocPos,
              staggerIndex
            )
          : undefined;

      if (activeL && activeL.type === 'empty' && staggerIndex === 0) {
        const smartLayer = buildImportedImageSmartObjectLayer({
          id: activeL.id,
          fileName,
          dataUrl,
          surfaceId: sid,
          thumbnailUrl: thumb,
          nativeWidth: decoded.width,
          nativeHeight: decoded.height,
          docWidth: currentDoc.width,
          docHeight: currentDoc.height,
          contentBounds,
          detectedColorProfile,
          colorProfileInfo: decoded.layerColorInfo,
          baseLayer: activeL,
          placementOverride,
        });
        const nextLayers = layersRef.current.map(l => (l.id === activeL.id ? smartLayer : l));
        layersRef.current = nextLayers;
        setLayers(nextLayers);
        setSelectedLayerIds([activeL.id]);
        setSelectedVectorObjectId(null);
        setActiveTool('select');
        pushHistory(`Importar Objeto Inteligente: ${smartLayer.name}`, nextLayers);
        return;
      }

      const newLayer = buildImportedImageSmartObjectLayer({
        id: `layer_img_${uniqueSuffix}`,
        fileName,
        dataUrl,
        surfaceId: sid,
        thumbnailUrl: thumb,
        nativeWidth: decoded.width,
        nativeHeight: decoded.height,
        docWidth: currentDoc.width,
        docHeight: currentDoc.height,
        contentBounds,
        detectedColorProfile,
        colorProfileInfo: decoded.layerColorInfo,
        placementOverride,
      });
      const nextLayers = [...layersRef.current, newLayer];
      layersRef.current = nextLayers;
      setLayers(nextLayers);
      setActiveLayerId(newLayer.id);
      setSelectedLayerIds([newLayer.id]);
      setSelectedVectorObjectId(null);
      setActiveTool('select');
      pushHistory(`Importar Objeto Inteligente: ${newLayer.name}`, nextLayers);
    },
    [
      activeLayerIdRef,
      docRef,
      layersRef,
      pushHistory,
      setActiveLayerId,
      setActiveTool,
      setLayers,
      setSelectedLayerIds,
      setSelectedVectorObjectId,
    ]
  );

  // Import SVG with full sanitization and style/transform resolution (lazy-loaded on demand)
  const handleImportSvg = useCallback(
    (svgString: string, options?: { dropDocPos?: Point | null; staggerIndex?: number }) => {
      void (async () => {
        try {
          setProjectStatusError(null);
          const { importSvgDocument } = await import('../../utils/svgSecurity');
          const curDoc = docRef.current;
          const curLayers = layersRef.current;
          const imported = importSvgDocument(svgString);
          const placement = computePlacedAssetRect(
            imported.width,
            imported.height,
            curDoc.width,
            curDoc.height,
            options?.dropDocPos,
            options?.staggerIndex ?? 0
          );
          const posX = Math.round(placement.x);
          const posY = Math.round(placement.y);

          const useSvgUrl = imported.useSvgDataUrlLayer;
          const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const newLayer: Layer = {
            id: `layer_svg_${uniqueSuffix}`,
            name: useSvgUrl
              ? 'SVG Vectorial (Compuesto)'
              : `SVG (${imported.vectorObjects.length} elementos)`,
            type: 'vector',
            visible: true,
            locked: false,
            opacity: 1,
            blendMode: 'normal',
            x: posX,
            y: posY,
            width: imported.width,
            height: imported.height,
            svgDataUrl: useSvgUrl ? imported.sanitizedSvgDataUrl : undefined,
            objects: useSvgUrl ? [] : imported.vectorObjects,
          };

          const nextLayers = [...curLayers, newLayer];
          layersRef.current = nextLayers;
          setLayers(nextLayers);
          setActiveLayerId(newLayer.id);
          setSelectedLayerIds([newLayer.id]);
          if (!useSvgUrl && imported.vectorObjects.length > 0) {
            setSelectedVectorObjectId(imported.vectorObjects[0].id);
          } else {
            setSelectedVectorObjectId(null);
          }
          pushHistory('Importar SVG Vectorial', nextLayers);
        } catch (err: any) {
          console.error('Error al importar SVG:', err);
          setProjectStatusError(err?.message || 'Error al procesar o validar el archivo SVG.');
        }
      })();
    },
    [
      docRef,
      layersRef,
      pushHistory,
      setActiveLayerId,
      setLayers,
      setProjectStatusError,
      setSelectedLayerIds,
      setSelectedVectorObjectId,
    ]
  );

  // Import external raster image at full native resolution with color-managed decode & profile policy
  const handleImportImage = useCallback(
    async (
      file: File,
      options?: { dropDocPos?: Point | null; staggerIndex?: number; cameraExif?: CameraExif }
    ): Promise<void> => {
      if (classifyDroppedFile(file) === 'svg') {
        try {
          if (file.size > 15 * 1024 * 1024) {
            setProjectStatusError('El archivo SVG excede el límite de 15 MB.');
            return;
          }
          const svgText = await file.text();
          handleImportSvg(svgText, options);
        } catch (err: any) {
          console.error('Error al leer SVG:', err);
          setProjectStatusError(err?.message || 'No se pudo cargar el archivo SVG.');
        }
        return;
      }

      const lowerName = (file.name || '').trim().toLowerCase();
      const isTiffFile = lowerName.endsWith('.tif') || lowerName.endsWith('.tiff') || file.type === 'image/tiff';
      const isExrFile = lowerName.endsWith('.exr');
      const isRawFile = /\.(dng|raw|cr2|nef|arw|orf|rw2)$/i.test(lowerName);

      if (isTiffFile || isExrFile || isRawFile) {
        try {
          setProjectStatusError(null);
          const buf = await file.arrayBuffer();
          let cameraInput: import('../../utils/codecs/rawDecoder').CameraInput | undefined;
          let decodedW = 0;
          let decodedH = 0;
          let rgba8: Uint8ClampedArray | null = null;
          let profileLabel = 'sRGB IEC61966-2.1';
          let decodedBitDepth: number | null = 8;
          let embeddedIccBytes: Uint8Array | null = null;

          if (isExrFile) {
            const { decodeExr } = await import('../../utils/codecs/exrCodec');
            const exr = decodeExr(buf);
            decodedW = exr.width;
            decodedH = exr.height;
            rgba8 = exr.rgba8;
            decodedBitDepth = exr.pixelType === 'float' ? 32 : 16;
            profileLabel = exr.pixelType === 'float' ? 'OpenEXR Lineal 32-bit Float' : 'OpenEXR Lineal 16-bit Half';
          } else if (isTiffFile) {
            const { decodeTiff } = await import('../../utils/codecs/tiffCodec');
            const tiff = decodeTiff(buf);
            decodedW = tiff.width;
            decodedH = tiff.height;
            rgba8 = tiff.rgba8;
            decodedBitDepth = tiff.bitDepth;
            embeddedIccBytes = tiff.iccProfileBytes ?? null;
            profileLabel = tiff.bitDepth === 16 ? 'TIFF 16-bit' : 'TIFF 8-bit';
          } else {
            const { decodeRawBaseline } = await import('../../utils/codecs/rawDecoder');
            const raw = decodeRawBaseline(buf);
            if (raw.source === 'embedded-jpeg' && raw.embeddedJpegBytes) {
              const previewBuf = new Uint8Array(raw.embeddedJpegBytes).buffer;
              const previewBlob = new Blob([previewBuf], { type: 'image/jpeg' });
              const previewFile = new File([previewBlob], `${file.name}.jpg`, { type: 'image/jpeg' });
              await handleImportImage(previewFile, { ...options, cameraExif: readCameraExif(new Uint8Array(buf)) });
              return;
            }
            if (raw.rgba8) {
              decodedW = raw.width;
              decodedH = raw.height;
              rgba8 = raw.rgba8;
              cameraInput = raw.cameraInput;
              profileLabel = cameraInput ? 'DNG · RGB de cámara' : 'RAW / DNG (Decodificación base)';
            }
          }

          if (!rgba8 || decodedW <= 0 || decodedH <= 0) {
            throw new Error('No se pudieron decodificar los píxeles del archivo profesional.');
          }
          if (
            decodedW > PROJECT_IMPORT_LIMITS.maxImageDimension ||
            decodedH > PROJECT_IMPORT_LIMITS.maxImageDimension ||
            decodedW * decodedH > PROJECT_IMPORT_LIMITS.maxPixelsPerSurface
          ) {
            setProjectStatusError(
              `La imagen (${decodedW}×${decodedH}px) excede el límite máximo permitido (${PROJECT_IMPORT_LIMITS.maxImageDimension}px).`
            );
            return;
          }

          const { encodeRgbaToUncompressedPngDataUrl } = await import('../../engine/SurfaceStore');
          const dataUrl = encodeRgbaToUncompressedPngDataUrl(rgba8, decodedW, decodedH);
          const colorDecoded: DecodedColorManagedResult = {
            width: decodedW,
            height: decodedH,
            rgba: rgba8,
            detectedSourceProfileId: 'srgb',
            isProfileMismatch: false,
            isMissingProfile: false,
            metadata: {
              format: 'unknown',
              bitDepth: decodedBitDepth,
              numComponents: 4,
              isCmyk: false,
              adobeColorTransform: null,
              hasEmbeddedIcc: Boolean(embeddedIccBytes),
              embeddedIccBytes,
              profileName: profileLabel,
              detectedSpace: 'srgb',
              isWideGamut: false,
              hasLegacyGamma: false,
              gammaValue: null,
              cicp: null,
            },
            layerColorInfo: {
              cameraInput,
              cameraExif: readCameraExif(new Uint8Array(buf)),
              assignedProfileId: 'srgb',
              profileName: profileLabel,
              detectedSpace: 'srgb',
              status: 'matched',
              sourceColorModel: 'RGB',
            },
          };
          commitDecodedImageLayer(file.name, dataUrl, colorDecoded, options);
        } catch (err: any) {
          console.error('Error al importar formato profesional:', err);
          setProjectStatusError(
            err?.message || 'Error al decodificar el archivo TIFF / OpenEXR / RAW.'
          );
        }
        return;
      }

      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => {
          resolve(typeof reader.result === 'string' ? reader.result : '');
        };
        reader.onerror = () => reject(new Error('No se pudo cargar la imagen seleccionada.'));
        reader.readAsDataURL(file);
      }).catch(err => {
        setProjectStatusError(err?.message || 'No se pudo cargar la imagen seleccionada.');
        return '';
      });

      if (!dataUrl) return;

      try {
        setProjectStatusError(null);
        const { settings, workingProfile, workingProfileName, targetIccBytes } =
          resolveImportProfile(docRef.current, colorSettingsRef?.current);

        const decoded = await decodeImageBlobWithColorAudit(file, 0, 0, {
          workingProfile,
          workingProfileName,
          targetIccBytes,
          rgbImportPolicy: settings.rgbImportPolicy,
          missingProfilePolicy: settings.missingProfilePolicy,
          cicpBt709Treatment: settings.cicpBt709Treatment,
          intent: settings.renderingIntent,
          blackPointCompensation: settings.blackPointCompensation,
        });

        if (
          decoded.width > PROJECT_IMPORT_LIMITS.maxImageDimension ||
          decoded.height > PROJECT_IMPORT_LIMITS.maxImageDimension ||
          decoded.width * decoded.height > PROJECT_IMPORT_LIMITS.maxPixelsPerSurface
        ) {
          setProjectStatusError(
            `La imagen (${decoded.width}×${decoded.height}px) excede el límite máximo permitido (${PROJECT_IMPORT_LIMITS.maxImageDimension}px).`
          );
          return;
        }

        if (options?.cameraExif) {
          decoded.metadata.cameraExif = { ...decoded.metadata.cameraExif, ...options.cameraExif };
          decoded.layerColorInfo.cameraExif = decoded.metadata.cameraExif;
        }
        const shouldPromptMismatch =
          (settings.askOnProfileMismatch && decoded.isProfileMismatch) ||
          (settings.warnOnMissingProfile &&
            settings.missingProfilePolicy === 'ask' &&
            decoded.isMissingProfile);

        if (shouldPromptMismatch) {
          openModal({
            type: 'profile-mismatch',
            file,
            dataUrl,
            rgba: decoded.rgba,
            nativeW: decoded.width,
            nativeH: decoded.height,
            metadata: decoded.metadata,
            detectedProfileId: decoded.detectedSourceProfileId,
            detectedProfileName:
              decoded.layerColorInfo.embeddedProfileName || decoded.layerColorInfo.profileName,
            targetProfileName: getProfileDisplayName(workingProfile, workingProfileName),
            isMissingProfile: decoded.isMissingProfile,
            cicpSummary: decoded.layerColorInfo.cicpSummary,
            dropDocPos: options?.dropDocPos ?? null,
            staggerIndex: options?.staggerIndex ?? 0,
          });
          return;
        }

        commitDecodedImageLayer(file.name, dataUrl, decoded, options);
      } catch (err: any) {
        console.error('Error al importar imagen:', err);
        setProjectStatusError(err?.message || 'Error al decodificar la imagen importada.');
      }
    },
    [colorSettingsRef, commitDecodedImageLayer, docRef, handleImportSvg, openModal, setProjectStatusError]
  );

  const handleImportMultipleFiles = useCallback(
    async (files: File[], dropDocPos?: Point | null): Promise<void> => {
      if (!files || files.length === 0) return;

      const projectOrPsd = files.find(f => {
        const kind = classifyDroppedFile(f);
        return kind === 'project' || kind === 'psd';
      });
      if (projectOrPsd) {
        handleRequestOpenProjectFile(projectOrPsd);
        return;
      }

      const importableAssets = files.filter(f => {
        const kind = classifyDroppedFile(f);
        return kind === 'image' || kind === 'svg';
      });

      if (importableAssets.length === 0) {
        setProjectStatusError(
          'Formato no soportado. Usa PNG, JPG, WebP, SVG, PSD o .cami.'
        );
        return;
      }

      for (let i = 0; i < importableAssets.length; i++) {
        await handleImportImage(importableAssets[i], {
          dropDocPos,
          staggerIndex: i,
        });
      }
    },
    [handleImportImage, handleRequestOpenProjectFile, setProjectStatusError]
  );

  const handleResolveProfileMismatch = useCallback(
    async (decision: ProfileImportDecision) => {
      const m = activeModalRef.current;
      if (m.type !== 'profile-mismatch') return;
      if (decision === 'cancel') {
        closeModal();
        return;
      }

      try {
        const { settings, workingProfile, workingProfileName, targetIccBytes } =
          resolveImportProfile(docRef.current, colorSettingsRef?.current);

        // Re-decode cleanly from original file blob when user switches policy so we never double-apply transforms
        const resolved = await decodeImageBlobWithColorAudit(m.file, m.nativeW, m.nativeH, {
          workingProfile,
          workingProfileName,
          targetIccBytes,
          rgbImportPolicy:
            decision === 'convert-to-working' ? 'convert-to-working' : 'preserve-embedded',
          missingProfilePolicy:
            decision === 'assign-srgb' ? 'treat-as-srgb' : 'treat-as-working',
          overrideSourceProfileId: decision === 'assign-srgb' ? 'srgb' : undefined,
          cicpBt709Treatment: settings.cicpBt709Treatment,
          intent: settings.renderingIntent,
          blackPointCompensation: settings.blackPointCompensation,
        });

        const dropDocPos = m.dropDocPos;
        const staggerIndex = m.staggerIndex;
        closeModal();
        commitDecodedImageLayer(m.file.name, m.dataUrl, resolved, {
          dropDocPos,
          staggerIndex,
        });
      } catch (err: any) {
        console.error('Error al resolver perfil de imagen:', err);
        setProjectStatusError(err?.message || 'Error al aplicar política de color.');
        closeModal();
      }
    },
    [
      activeModalRef,
      closeModal,
      colorSettingsRef,
      commitDecodedImageLayer,
      docRef,
      setProjectStatusError,
    ]
  );

  return {
    handleImportImage,
    handleImportMultipleFiles,
    handleResolveProfileMismatch,
    handleImportSvg,
  };
}
