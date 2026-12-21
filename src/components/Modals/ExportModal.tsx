import { convertForOutput } from '../../utils/colorManagement/outputColor';
import { canvasPixelOptions, get2DContextWithColorSpace } from '../../utils/imageColorManagement';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CustomFont, DocumentSettings, Layer } from '../../types/editor';
import { surfaceStore } from '../../engine/SurfaceStore';
import {
  collectLayersForExportScope,
  exportDocumentToBlobWithColorManagement,
  renderFilterMaskToPngDataUrl,
  renderLayerMaskToPngDataUrl,
} from '../../engine/DocumentExporter';
import { buildDocumentSvg, getEffectiveDocumentBackgroundColor } from '../../utils/svgExporter';
import {
  BUILTIN_PROFILE_OPTIONS,
  buildStandardIccProfileBytes, isBuiltinProfileId,
  getProfileDisplayName,
} from '../../utils/colorManagement/iccProfiles';
import {
  DEFAULT_COLOR_MANAGEMENT_SETTINGS,
  resolveCustomProfileBytes,
} from '../../utils/colorManagement/colorSettingsStore';
import type {
  ColorManagementSettings,
  ColorProfileId,
  RenderingIntent,
} from '../../utils/colorManagement/types';
import {
  computePdfPrintPageLayout,
  type PdfExportMode,
} from '../../utils/pdfLayout';
import { renderDocumentToCanvasSmart } from '../../engine/gpuExporter';
import { resolveFilterParams } from '../../plugins/manifest';
import type {
  PluginExportResult,
  PluginParamValue,
  RegisteredPluginExporterItem,
} from '../../plugins/types';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileDown,
  GripHorizontal,
  Layers,
  Palette,
  Puzzle,
  X,
} from 'lucide-react';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { RangeSlider } from '../Common/RangeSlider';
import { StyledSelect, type StyledSelectOption } from '../Common/StyledSelect';
import { BatchLayerExportSection } from './BatchLayerExportSection';
import {
  type BatchDeliveryMode,
  type BatchNamingMode,
  type BatchSelectionSource,
  type BatchVersionStyle,
  type ExportFormatId,
  buildBatchExportEntries,
  collectSingleLayerForIsolatedExport,
  flattenLayersTopToBottom,
  getFolderHierarchyOptions,
  resolveLayersForBatchExport,
  sanitizeExportFilenamePart,
} from '../../utils/batchLayerExport';
import {
  buildSpriteSheetAtlasJson,
  isAvifEncodeSupported,
  renderSpriteSheetRgba,
} from '../../utils/codecs/modernExport';
import { useI18n } from '../../i18n/useI18n';

interface ExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  document: DocumentSettings;
  layers: Layer[];
  activeLayerId?: string;
  customFonts?: CustomFont[];
  colorSettings?: ColorManagementSettings;
  compositeCanvasGetter?: (options?: {
    includeBackground?: boolean;
  }) => HTMLCanvasElement | null | Promise<HTMLCanvasElement | null>;
  onOpenPbrBatchExport?: () => void;
  pluginExporters?: RegisteredPluginExporterItem[];
  onRunPluginExporter?: (
    pluginId: string,
    exporterId: string,
    rgba: Uint8ClampedArray,
    width: number,
    height: number,
    name: string,
    params: Record<string, PluginParamValue>
  ) => Promise<PluginExportResult>;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  isOpen,
  onClose,
  document,
  layers,
  activeLayerId,
  customFonts,
  colorSettings = DEFAULT_COLOR_MANAGEMENT_SETTINGS,
  onOpenPbrBatchExport,
  pluginExporters = [],
  onRunPluginExporter,
}) => {
  const { tr } = useI18n();
  const intentOptions = useMemo<StyledSelectOption<RenderingIntent>[]>(
    () => [
      { value: 'relative-colorimetric', label: tr('Colorimétrico relativo', 'Relative colorimetric') },
      { value: 'perceptual', label: tr('Perceptual', 'Perceptual') },
      { value: 'saturation', label: tr('Saturación', 'Saturation') },
      { value: 'absolute-colorimetric', label: tr('Colorimétrico absoluto', 'Absolute colorimetric') },
    ],
    [tr]
  );
  const docWorkingProfile: ColorProfileId =
    document.workingProfile || document.colorSpace || colorSettings.workingRgbProfile || 'srgb';

  const [format, setFormat] = useState<ExportFormatId>('png');
  const [selectedPluginExporterKey, setSelectedPluginExporterKey] = useState<string | null>(null);
  const [pluginExporterParams, setPluginExporterParams] = useState<Record<string, PluginParamValue>>({});
  const [exportScope, setExportScope] = useState<'document' | 'active-layer' | 'multi-layers'>(
    'document'
  );
  const [exportScale, setExportScale] = useState<number>(1);
  const [pdfMode, setPdfMode] = useState<PdfExportMode>('vector-hybrid');
  const [pdfBleedMm, setPdfBleedMm] = useState<number>(0);
  const [pdfCropMarks, setPdfCropMarks] = useState<boolean>(false);
  const [pdfCmykMode, setPdfCmykMode] = useState<boolean>(false);
  const [pdfCompression, setPdfCompression] = useState<'lossless' | 'jpeg'>('lossless');
  const [psdColorMode, setPsdColorMode] = useState<'rgb' | 'cmyk'>('rgb');
  const [tiffBitDepth, setTiffBitDepth] = useState<8 | 16 | 32>(document.bitDepth===32?32:16);
  const [deflate,setDeflate]=useState(false);
  const [exrPixelType, setExrPixelType] = useState<'half' | 'float'>(document.bitDepth===32?'float':'half');
  const [avifSupported, setAvifSupported] = useState<boolean | null>(null);
  const [quality, setQuality] = useState<number>(92);
  const [includeDocBackground, setIncludeDocBackground] = useState<boolean>(true);
  const [includeIsolatedBackground, setIncludeIsolatedBackground] = useState<boolean>(false);
  const [fileName, setFileName] = useState<string>(document.name || 'proyecto');
  const [convertToSrgb, setConvertToSrgb] = useState<boolean>(false);
  const [outputProfile, setOutputProfile] = useState<ColorProfileId>(docWorkingProfile);
  const [embedIccProfile, setEmbedIccProfile] = useState<boolean>(true);
  const [intent, setIntent] = useState<RenderingIntent>(colorSettings.renderingIntent);
  const [blackPointCompensation, setBlackPointCompensation] = useState<boolean>(
    colorSettings.blackPointCompensation
  );

  // Multi-layer & folder batch export state
  const [batchSelectionSource, setBatchSelectionSource] =
    useState<BatchSelectionSource>('selected-layers');
  const [batchSelectedLayerIds, setBatchSelectedLayerIds] = useState<string[]>([]);
  const [batchSelectedFolderId, setBatchSelectedFolderId] = useState<string | null>(null);
  const [batchIncludeSubfolders, setBatchIncludeSubfolders] = useState<boolean>(false);
  const [batchOnlyVisibleInFolder, setBatchOnlyVisibleInFolder] = useState<boolean>(true);
  const [batchNamingMode, setBatchNamingMode] = useState<BatchNamingMode>('layer-name');
  const [batchCustomBaseName, setBatchCustomBaseName] = useState<string>(
    document.name || 'imagen'
  );
  const [batchVersionStyle, setBatchVersionStyle] = useState<BatchVersionStyle>('numeric-2');
  const [batchVersionStartNumber, setBatchVersionStartNumber] = useState<number>(1);
  const [batchDeliveryMode, setBatchDeliveryMode] =
    useState<BatchDeliveryMode>('individual-files');

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    filename: string;
  } | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);

  const flattenedNodes = useMemo(() => flattenLayersTopToBottom(layers), [layers]);
  const folderOptions = useMemo(() => getFolderHierarchyOptions(layers), [layers]);

  const activeLayerObj = useMemo(
    () => (activeLayerId ? layers.find(l => l.id === activeLayerId) : undefined),
    [layers, activeLayerId]
  );

  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (!isOpen) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    void isAvifEncodeSupported().then(setAvifSupported);

    setFileName(document.name || 'proyecto');
    setBatchCustomBaseName(document.name || 'imagen');
    setOutputProfile(docWorkingProfile);
    setBatchProgress(null);
    setExportError(null);
    setExportNotice(null);
    setExportSuccess(null);
    setSelectedPluginExporterKey(null);
    setPluginExporterParams({});

    const visibleExportableIds = flattenedNodes
      .filter(n => n.exportable && n.layer.visible)
      .map(n => n.layer.id);
    setBatchSelectedLayerIds(visibleExportableIds);

    const preferredFolderId =
      activeLayerObj?.type === 'group'
        ? activeLayerObj.id
        : activeLayerObj?.parentId && folderOptions.some(f => f.id === activeLayerObj.parentId)
        ? activeLayerObj.parentId
        : folderOptions[0]?.id ?? null;
    setBatchSelectedFolderId(preferredFolderId);
  }, [isOpen, document.name, docWorkingProfile, flattenedNodes, folderOptions, activeLayerObj]);

  const activePluginExporter = useMemo(() => {
    if (!selectedPluginExporterKey) return null;
    return (
      pluginExporters.find(
        item => `${item.pluginId}:${item.exporter.id}` === selectedPluginExporterKey
      ) ?? null
    );
  }, [pluginExporters, selectedPluginExporterKey]);

  const effectiveTargetProfile: ColorProfileId = convertToSrgb ? 'srgb' : outputProfile;
  const isWideTargetWithoutIcc =
    !activePluginExporter &&
    !embedIccProfile &&
    effectiveTargetProfile !== 'srgb' &&
    effectiveTargetProfile !== 'rec709' &&
    format !== 'svg' &&
    format !== 'pdf';

  const pdfLayout = useMemo(
    () =>
      computePdfPrintPageLayout(
        document.width,
        document.height,
        document.dpi,
        pdfBleedMm,
        pdfCropMarks
      ),
    [document.width, document.height, document.dpi, pdfBleedMm, pdfCropMarks]
  );

  const scopedLayers = useMemo(() => {
    if (exportScope === 'multi-layers') return layers;
    return collectLayersForExportScope(layers, activeLayerId, exportScope);
  }, [layers, activeLayerId, exportScope]);

  const resolvedBatchLayers = useMemo(
    () =>
      resolveLayersForBatchExport(layers, {
        source: batchSelectionSource,
        selectedLayerIds: batchSelectedLayerIds,
        folderId: batchSelectedFolderId,
        includeSubfolders: batchIncludeSubfolders,
        onlyVisibleInFolder: batchOnlyVisibleInFolder,
      }),
    [
      layers,
      batchSelectionSource,
      batchSelectedLayerIds,
      batchSelectedFolderId,
      batchIncludeSubfolders,
      batchOnlyVisibleInFolder,
    ]
  );

  const batchEntries = useMemo(() => {
    const raw = buildBatchExportEntries(resolvedBatchLayers, {
      format,
      exportScale,
      namingMode: batchNamingMode,
      customBaseName: batchCustomBaseName,
      versionStyle: batchVersionStyle,
      versionStartNumber: batchVersionStartNumber,
      fallbackBaseName: document.name || 'imagen',
    });
    if (!activePluginExporter) return raw;
    const ext = activePluginExporter.exporter.extension;
    return raw.map(entry => ({
      ...entry,
      filename: `${entry.baseName}.${ext}`,
    }));
  }, [
    resolvedBatchLayers,
    format,
    exportScale,
    batchNamingMode,
    batchCustomBaseName,
    batchVersionStyle,
    batchVersionStartNumber,
    document.name,
    activePluginExporter,
  ]);

  const currentIncludeBackground =
    exportScope === 'document' ? includeDocBackground : includeIsolatedBackground;
  const setCurrentIncludeBackground = (nextVal: boolean) => {
    if (exportScope === 'document') {
      setIncludeDocBackground(nextVal);
    } else {
      setIncludeIsolatedBackground(nextVal);
    }
  };
  const effectiveIncludeBg = !activePluginExporter && format === 'jpeg' ? true : currentIncludeBackground;

  const scaledWidthPx = Math.max(1, Math.round(document.width * exportScale));
  const scaledHeightPx = Math.max(1, Math.round(document.height * exportScale));

  const rgbCustomProfiles = useMemo(
    () => (colorSettings.customProfiles || []).filter(p => p.colorSpace === 'RGB'),
    [colorSettings.customProfiles]
  );

  const profileSelectOptions = useMemo<StyledSelectOption<string>[]>(() => {
    const builtins: StyledSelectOption<string>[] = BUILTIN_PROFILE_OPTIONS.map(p => ({
      value: p.id,
      label: p.name,
    }));
    const customs: StyledSelectOption<string>[] = rgbCustomProfiles.map(p => ({
      value: p.id,
      label: `${p.name} (ICC)`,
      group: tr('Perfiles ICC personalizados', 'Custom ICC profiles'),
    }));
    return [...builtins, ...customs];
  }, [rgbCustomProfiles, tr]);

  if (!isOpen) return null;

  const effectiveBgColor = getEffectiveDocumentBackgroundColor(document, layers);

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = filename;
    window.document.body.appendChild(link);
    link.click();
    window.document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const renderTargetLayersToBlob = async (
    targetLayers: Layer[],
    targetDoc: DocumentSettings,
    entryBaseName = fileName
  ): Promise<{
    blob: Blob;
    outOfGamutPct: number;
    effectiveOutputProfileName: string;
    extensionOverride?: string;
  }> => {
    if (activePluginExporter && onRunPluginExporter) {
      const renderedCanvas = await renderDocumentToCanvasSmart(
        targetDoc,
        targetLayers,
        surfaceStore,
        {
          includeBackground: effectiveIncludeBg,
          blendColorPolicy: targetDoc.blendColorPolicy || colorSettings.blendColorPolicy,
        }
      );
      const outW = Math.max(1, Math.round(renderedCanvas.width * exportScale));
      const outH = Math.max(1, Math.round(renderedCanvas.height * exportScale));
      const workCanvas = window.document.createElement('canvas');
      workCanvas.width = outW;
      workCanvas.height = outH;
      const ctx = workCanvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        throw new Error(tr('No se pudo obtener contexto 2D para el exportador de plugin.', 'Could not get a 2D context for the plugin exporter.'));
      }
      ctx.drawImage(renderedCanvas, 0, 0, outW, outH);
      const rgba = new Uint8ClampedArray(ctx.getImageData(0, 0, outW, outH, canvasPixelOptions(ctx)).data);
      const cleanEntryName = sanitizeExportFilenamePart(entryBaseName, 'proyecto');
      const result = await onRunPluginExporter(
        activePluginExporter.pluginId,
        activePluginExporter.exporter.id,
        rgba,
        outW,
        outH,
        cleanEntryName,
        pluginExporterParams
      );
      const byteCopy = new Uint8Array(result.bytes);
      return {
        blob: new Blob([byteCopy.buffer], { type: result.mimeType }),
        outOfGamutPct: 0,
        effectiveOutputProfileName: activePluginExporter.exporter.name,
        extensionOverride: result.extension,
      };
    }

    if (format === 'svg') {
      const fullSvg = await buildDocumentSvg({
        document: targetDoc,
        layers: targetLayers,
        includeBackground: effectiveIncludeBg,
        customFonts,
        resolveRasterHref: async layer =>
          layer.surfaceId && surfaceStore.has(layer.surfaceId)
            ? await surfaceStore.toPngDataUrlAsync(
                layer.surfaceId,
                targetDoc.colorSpace === 'display-p3' ? 'display-p3' : 'srgb'
              )
            : layer.imageDataUrl ||
              (layer.type === 'smart_object'
                ? layer.smartObjectData?.originalImageDataUrl
                : undefined),
        resolveMaskHref: layer =>
          renderLayerMaskToPngDataUrl(layer, targetDoc.width, targetDoc.height, surfaceStore),
        resolveFilterMaskHref: layer =>
          renderFilterMaskToPngDataUrl(layer, targetDoc.width, targetDoc.height, surfaceStore),
      });

      return {
        blob: new Blob([fullSvg], { type: 'image/svg+xml;charset=utf-8' }),
        outOfGamutPct: 0,
        effectiveOutputProfileName: 'SVG (sRGB CSS)',
      };
    }


    const workingIccBytes = resolveCustomProfileBytes(
      docWorkingProfile,
      colorSettings.customProfiles,
      targetDoc.workingCustomIccBase64
    );
    const customOutputRecord = rgbCustomProfiles.find(p => p.id === effectiveTargetProfile);
    const customOutputIccBytes = resolveCustomProfileBytes(
      effectiveTargetProfile,
      colorSettings.customProfiles,
      effectiveTargetProfile === docWorkingProfile ? targetDoc.workingCustomIccBase64 : customOutputRecord?.base64
    );

    const outputOptions = {
      workingProfile: docWorkingProfile,
      workingProfileName: targetDoc.workingProfileName || colorSettings.workingProfileName,
      workingIccBytes,
      outputProfile: effectiveTargetProfile,
      outputProfileName: customOutputRecord?.name,
      customOutputIccBytes,
      convertToSrgb,
      embedIccProfile,
      intent,
      blackPointCompensation,
    };

    if (format === 'psd') {
      const { exportCamaleonToPsdBlob } = await import('../../utils/psdBridge');
      const psdBlob = await exportCamaleonToPsdBlob(targetDoc, targetLayers, surfaceStore, {
        includeBackground: effectiveIncludeBg,
        embedIccProfile,
        iccBytes: workingIccBytes ?? undefined,
        colorMode: psdColorMode,
      });
      return {
        blob: psdBlob,
        outOfGamutPct: 0,
        effectiveOutputProfileName: getProfileDisplayName(docWorkingProfile, targetDoc.workingProfileName),
      };
    }

    if (format === 'pdf') {
      const { exportCamaleonToPdfBlob } = await import('../../utils/pdfExporter');
      const pdfRes = await exportCamaleonToPdfBlob(targetDoc, targetLayers, surfaceStore, {
        includeBackground: effectiveIncludeBg,
        pdfMode,
        bleedMm: pdfBleedMm,
        includeCropMarks: pdfCropMarks,
        cmykColorMode: pdfCmykMode,
        compressionMode: pdfCompression,
        quality,
        workingProfile: docWorkingProfile,
        workingProfileName: targetDoc.workingProfileName || colorSettings.workingProfileName,
        workingIccBytes: workingIccBytes ?? undefined,
        outputProfile: effectiveTargetProfile,
        outputProfileName: customOutputRecord?.name,
        customOutputIccBytes: customOutputIccBytes ?? undefined,
        convertToSrgb,
        intent,
        blackPointCompensation,
        blendColorPolicy: targetDoc.blendColorPolicy || colorSettings.blendColorPolicy,
      });

      return {
        blob: pdfRes.blob,
        outOfGamutPct: pdfRes.outOfGamutPct,
        effectiveOutputProfileName: pdfRes.effectiveOutputProfileName,
      };
    }

    const highPrecision = (targetDoc.bitDepth ?? 8) > 8;
    if (
      (highPrecision && format === 'exr') ||
      (format === 'tiff' && (tiffBitDepth === 32 || (tiffBitDepth === 16 && highPrecision)))
    ) {
      const output = format === 'exr' ? 'srgb' : effectiveTargetProfile;
      const integer = format === 'tiff' && tiffBitDepth === 16;
      const destination = integer ? docWorkingProfile : output;
      if (!isBuiltinProfileId(destination) || !isBuiltinProfileId(docWorkingProfile))
        throw new Error(tr('Para salida lineal usa un espacio RGB integrado.', 'Use a built-in RGB space for linear output.'));
      const width = Math.max(1, Math.round(targetDoc.width * exportScale));
      const height = Math.max(1, Math.round(targetDoc.height * exportScale));
      const { renderLinear } = await import('../../engine/linearComposite');
      const linear = await renderLinear(targetDoc, targetLayers, surfaceStore, {
        width,
        height,
        includeBackground: effectiveIncludeBg,
        destination,
      });
      if (format === 'exr') {
        const { encodeExr } = await import('../../utils/codecs/exrCodec');
        const data = encodeExr(null, width, height, { pixelType: exrPixelType }, linear);
        return {
          blob: new Blob([new Uint8Array(data)], { type: 'image/x-exr' }),
          outOfGamutPct: 0,
          effectiveOutputProfileName:
            exrPixelType === 'float'
              ? tr('OpenEXR 32 bits · Lineal', 'OpenEXR 32-bit · Linear')
              : tr('OpenEXR 16 bits · Lineal', 'OpenEXR 16-bit · Linear'),
        };
      }
      const { encodeTiff } = await import('../../utils/codecs/tiffCodec');
      let sixteen: Uint16Array | undefined;
      if (integer) {
        const { convertSamples } = await import('../../engine/highPrecision');
        const { transformRgbaBuffer } = await import('../../utils/colorManagement/lcmsService');
        const samples = convertSamples(linear, 16, destination, destination) as Uint16Array;
        sixteen =
          output === destination
            ? samples
            : await transformRgbaBuffer(
                samples,
                width,
                height,
                { id: destination },
                { id: output, iccBytes: customOutputIccBytes },
                { intent, blackPointCompensation }
              );
      }
      const data = encodeTiff(
        new Uint8Array(),
        width,
        height,
        {
          bitDepth: tiffBitDepth,
          compression: deflate ? 'deflate' : 'none',
          dpi: targetDoc.dpi,
          iccProfileBytes: embedIccProfile
            ? isBuiltinProfileId(output)
              ? buildStandardIccProfileBytes(output, !integer)
              : (customOutputIccBytes ?? undefined)
            : undefined,
          linearRgba: integer ? undefined : linear,
        },
        sixteen
      );
      return {
        blob: new Blob([new Uint8Array(data)], { type: 'image/tiff' }),
        outOfGamutPct: 0,
        effectiveOutputProfileName:
          getProfileDisplayName(output, customOutputRecord?.name) + (integer ? '' : tr(' · Lineal', ' · Linear')),
      };
    }
    if (format === 'tiff' || format === 'avif' || format === 'exr') {
      const renderedCanvas = await renderDocumentToCanvasSmart(targetDoc, targetLayers, surfaceStore, {
        includeBackground: effectiveIncludeBg,
        blendColorPolicy: targetDoc.blendColorPolicy || colorSettings.blendColorPolicy,
      });
      const outW = Math.max(1, Math.round(renderedCanvas.width * exportScale));
      const outH = Math.max(1, Math.round(renderedCanvas.height * exportScale));
      const workCanvas = window.document.createElement('canvas');
      workCanvas.width = outW;
      workCanvas.height = outH;
      const colorSpace = targetDoc.colorSpace === 'display-p3' ? 'display-p3' : 'srgb';
      const ctx = get2DContextWithColorSpace(workCanvas, colorSpace, { willReadFrequently: true });
      if (!ctx) throw new Error(tr('No se pudo preparar la imagen.', 'Could not prepare the image.'));
      ctx.drawImage(renderedCanvas, 0, 0, outW, outH);
      const {
        finalRgba: rgba,
        iccBytes,
        outputSpec,
        outOfGamutPct,
      } = await convertForOutput(
        ctx.getImageData(0, 0, outW, outH, canvasPixelOptions(ctx)).data,
        outW,
        outH,
        targetDoc,
        format === 'tiff' ? outputOptions : { ...outputOptions, convertToSrgb: true, embedIccProfile: false }
      );
      if (format === 'tiff') {
        const { encodeTiff } = await import('../../utils/codecs/tiffCodec');
        const tiffBytes = encodeTiff(rgba, outW, outH, {
          bitDepth: tiffBitDepth,
          compression: deflate ? 'deflate' : 'none',
          dpi: targetDoc.dpi || 72,
          iccProfileBytes: iccBytes ?? undefined,
        });
        const copy = new Uint8Array(tiffBytes);
        return {
          blob: new Blob([copy.buffer], { type: 'image/tiff' }),
          outOfGamutPct,
          effectiveOutputProfileName: `TIFF ${tiffBitDepth}-bit · ${outputSpec.name}`,
        };
      }

      if (format === 'avif') {
        const avifCanvas = window.document.createElement('canvas');
        avifCanvas.width = outW;
        avifCanvas.height = outH;
        const avifCtx = avifCanvas.getContext('2d');
        if (!avifCtx) throw new Error(tr('No se pudo preparar AVIF.', 'Could not prepare AVIF.'));
        avifCtx.putImageData(new ImageData(new Uint8ClampedArray(rgba), outW, outH), 0, 0);
        const avifBlob = await new Promise<Blob>((resolve, reject) => {
          avifCanvas.toBlob(
            b =>
              b && b.type === 'image/avif'
                ? resolve(b)
                : reject(new Error(tr('Este navegador no soporta codificación AVIF nativa.', 'This browser does not support native AVIF encoding.'))),
            'image/avif',
            Math.max(0.1, Math.min(1, quality / 100))
          );
        });
        return {
          blob: avifBlob,
          outOfGamutPct,
          effectiveOutputProfileName: tr('AVIF (sRGB / navegador)', 'AVIF (sRGB / browser)'),
        };
      }

      const { encodeExr } = await import('../../utils/codecs/exrCodec');
      const exrBytes = encodeExr(rgba, outW, outH, {
        pixelType: exrPixelType,
        convertSrgbToLinear: true,
      });
      const copy = new Uint8Array(exrBytes);
      return {
        blob: new Blob([copy.buffer], { type: 'image/x-exr' }),
        outOfGamutPct,
        effectiveOutputProfileName:
          exrPixelType === 'float'
            ? tr('OpenEXR 32-bit Float (Lineal)', 'OpenEXR 32-bit Float (Linear)')
            : tr('OpenEXR 16-bit Half (Lineal)', 'OpenEXR 16-bit Half (Linear)'),
      };
    }

    const res = await exportDocumentToBlobWithColorManagement(targetDoc, targetLayers, surfaceStore, {
      format,
      quality,
      exportScale,
      includeBackground: effectiveIncludeBg,
      ...outputOptions,
      blendColorPolicy: targetDoc.blendColorPolicy || colorSettings.blendColorPolicy,
    });

    return {
      blob: res.blob,
      outOfGamutPct: res.outOfGamutPct,
      effectiveOutputProfileName: res.effectiveOutputProfileName,
    };
  };

  const handleToggleBatchLayerId = (layerId: string) => {
    setBatchSelectedLayerIds(prev =>
      prev.includes(layerId) ? prev.filter(id => id !== layerId) : [...prev, layerId]
    );
  };

  const handleSelectAllBatchLayers = () => {
    setBatchSelectedLayerIds(flattenedNodes.filter(n => n.exportable).map(n => n.layer.id));
  };

  const handleSelectVisibleBatchLayers = () => {
    setBatchSelectedLayerIds(
      flattenedNodes.filter(n => n.exportable && n.layer.visible).map(n => n.layer.id)
    );
  };

  const handleSelectNoBatchLayers = () => {
    setBatchSelectedLayerIds([]);
  };

  const handleExport = async () => {
    setIsExporting(true);
    setExportError(null);
    setExportNotice(null);
    setExportSuccess(null);
    setBatchProgress(null);

    try {
      const effectiveDoc: DocumentSettings =
        exportScope !== 'document' &&
        effectiveIncludeBg &&
        effectiveBgColor !== 'transparent' &&
        (!document.backgroundColor || document.backgroundColor === 'transparent')
          ? { ...document, backgroundColor: effectiveBgColor }
          : document;

      if (exportScope === 'multi-layers') {
        if (batchEntries.length === 0) {
          setExportError(
            batchSelectionSource === 'folder'
              ? tr('La carpeta seleccionada no tiene capas exportables con los filtros actuales.', 'The selected folder has no exportable layers matching the current filters.')
              : tr('Selecciona al menos una capa para exportar.', 'Select at least one layer to export.')
          );
          setIsExporting(false);
          return;
        }

        let maxGamutPct = 0;
        let lastProfileName = '';

        if (batchDeliveryMode === 'zip') {
          const { default: JSZip } = await import('jszip');
          const zip = new JSZip();
          const alreadyCompressed = format === 'png' || format === 'jpeg' || format === 'webp';

          for (let i = 0; i < batchEntries.length; i++) {
            const entry = batchEntries[i];
            setBatchProgress({
              current: i + 1,
              total: batchEntries.length,
              filename: entry.filename,
            });

            const singleLayers = collectSingleLayerForIsolatedExport(entry.layer);
            const res = await renderTargetLayersToBlob(singleLayers, effectiveDoc, entry.baseName);
            if (res.outOfGamutPct > maxGamutPct) {
              maxGamutPct = res.outOfGamutPct;
              lastProfileName = res.effectiveOutputProfileName;
            }
            zip.file(entry.filename, res.blob, {
              compression: alreadyCompressed && !activePluginExporter ? 'STORE' : 'DEFLATE',
            });
          }

          const selectedFolderObj = folderOptions.find(f => f.id === batchSelectedFolderId);
          const zipBaseName =
            batchNamingMode === 'custom-versioned'
              ? sanitizeExportFilenamePart(batchCustomBaseName, 'capas')
              : batchSelectionSource === 'folder' && selectedFolderObj
              ? sanitizeExportFilenamePart(selectedFolderObj.name, 'carpeta')
              : sanitizeExportFilenamePart(document.name || 'capas', 'capas');

          const zipBlob = await zip.generateAsync({ type: 'blob' });
          triggerDownload(zipBlob, `${zipBaseName}_capas.zip`);
          setExportSuccess(
            tr(
              `Se exportó "${zipBaseName}_capas.zip" con ${batchEntries.length} ${batchEntries.length === 1 ? 'archivo' : 'archivos'}.`,
              `Exported "${zipBaseName}_capas.zip" with ${batchEntries.length} ${batchEntries.length === 1 ? 'file' : 'files'}.`
            )
          );
        } else {
          for (let i = 0; i < batchEntries.length; i++) {
            const entry = batchEntries[i];
            setBatchProgress({
              current: i + 1,
              total: batchEntries.length,
              filename: entry.filename,
            });

            const singleLayers = collectSingleLayerForIsolatedExport(entry.layer);
            const res = await renderTargetLayersToBlob(singleLayers, effectiveDoc, entry.baseName);
            if (res.outOfGamutPct > maxGamutPct) {
              maxGamutPct = res.outOfGamutPct;
              lastProfileName = res.effectiveOutputProfileName;
            }
            triggerDownload(res.blob, entry.filename);

            if (i < batchEntries.length - 1) {
              await new Promise(resolve => window.setTimeout(resolve, 180));
            }
          }

          setExportSuccess(
            tr(
              `Se ${batchEntries.length === 1 ? 'descargó 1 archivo individual' : `descargaron ${batchEntries.length} archivos individuales`}.`,
              `Downloaded ${batchEntries.length === 1 ? '1 individual file' : `${batchEntries.length} individual files`}.`
            )
          );
        }

        if (maxGamutPct >= 0.5 && lastProfileName) {
          setExportNotice(
            tr(
              `Se recortó/comprimió hasta ~${maxGamutPct.toFixed(1)}% de colores fuera de gama hacia ${lastProfileName}.`,
              `Clipped/compressed up to ~${maxGamutPct.toFixed(1)}% out-of-gamut colors to ${lastProfileName}.`
            )
          );
        }

        setBatchProgress(null);
        setIsExporting(false);
        return;
      }

      const cleanName = sanitizeExportFilenamePart(fileName, 'proyecto');
      const res = await renderTargetLayersToBlob(scopedLayers, effectiveDoc, cleanName);

      if (res.outOfGamutPct >= 0.5) {
        setExportNotice(
          tr(
            `Se recortó/comprimió ~${res.outOfGamutPct.toFixed(1)}% de colores fuera de gama hacia ${res.effectiveOutputProfileName}.`,
            `Clipped/compressed ~${res.outOfGamutPct.toFixed(1)}% out-of-gamut colors to ${res.effectiveOutputProfileName}.`
          )
        );
      }

      const ext = res.extensionOverride || (format === 'jpeg' ? 'jpg' : format);
      const scaleSuffix =
        !activePluginExporter &&
        (format === 'png' || format === 'jpeg' || format === 'webp') &&
        exportScale !== 1
          ? `@${exportScale}x`
          : '';
      triggerDownload(res.blob, `${cleanName}${scaleSuffix}.${ext}`);

      setIsExporting(false);
      onClose();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : tr('Error durante la exportación del archivo.', 'Error exporting the file.');
      setExportError(msg);
      setBatchProgress(null);
      setIsExporting(false);
    }
  };

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[150]"
      maxWidthClass={exportScope === 'multi-layers' ? 'max-w-xl' : 'max-w-lg'}
      extraCardClass="max-h-[90vh] flex flex-col"
      testId="export-modal"
    >
      {/* Header */}
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-6 py-4 border-b border-neutral-800 bg-neutral-950/50 cursor-grab active:cursor-grabbing select-none"
        title={tr('Arrastrar para mover ventana', 'Drag to move window')}
      >
        <div className="flex items-center gap-3">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <div className="w-8 h-8 rounded-lg bg-[var(--camaleon-accent)]/15 text-[var(--camaleon-accent)] flex items-center justify-center">
            <FileDown className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">{tr('Exportar Documento', 'Export Document')}</h2>
            <p className="text-xs text-neutral-400">{tr('Salida de alta calidad con gestión ICC', 'High-quality output with ICC management')}</p>
          </div>
        </div>
        <button
          onClick={onClose}
          aria-label={tr('Cerrar ventana', 'Close window')}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Body */}
      <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
        {exportScope !== 'multi-layers' && (
          <div>
            <label className="block text-xs font-medium text-neutral-300 mb-1">
              {tr('Nombre del Archivo', 'File Name')}
            </label>
            <input
              type="text"
              value={fileName}
              onChange={e => setFileName(e.target.value)}
              className="w-full px-3 py-1.5 bg-neutral-800 border border-neutral-700 rounded-lg text-sm text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
            />
          </div>
        )}

        {/* Format selection */}
        <div>
          <label className="block text-xs font-medium text-neutral-300 mb-1.5">
            {tr('Formato de Salida', 'Output Format')}
          </label>
          <div className="grid grid-cols-3 gap-2">
            {[
              { id: 'png', label: 'PNG', sub: 'RGBA' },
              { id: 'jpeg', label: 'JPG', sub: tr('Foto', 'Photo') },
              { id: 'webp', label: 'WebP', sub: 'Web' },
              {
                id: 'avif',
                label: 'AVIF',
                sub: avifSupported === false ? tr('No sop.', 'Unsupp.') : 'SDR Web',
                disabled: avifSupported === false,
              },
              { id: 'svg', label: 'SVG', sub: 'Vector' },
              { id: 'pdf', label: 'PDF', sub: tr('Imprimir', 'Print') },
              { id: 'psd', label: 'PSD', sub: tr('Capas', 'Layers') },
              { id: 'tiff', label: 'TIFF', sub: '8/16/32b' },
              { id: 'exr', label: 'EXR', sub: 'HDR' },
            ].map(f => (
              <button
                key={f.id}
                type="button"
                disabled={Boolean(f.disabled)}
                data-testid={`export-format-${f.id}`}
                title={
                  f.disabled
                    ? tr('La codificación AVIF nativa no está disponible en este navegador', 'Native AVIF encoding is not available in this browser')
                    : undefined
                }
                onClick={() => {
                  setSelectedPluginExporterKey(null);
                  setFormat(f.id as ExportFormatId);
                }}
                className={`p-2 rounded-lg border text-center transition flex flex-col items-center cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  !activePluginExporter && format === f.id
                    ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-semibold'
                    : 'border-neutral-800 bg-neutral-800/40 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                <span className="text-xs">{f.label}</span>
                <span className="text-[11px] opacity-70 truncate w-full">{f.sub}</span>
              </button>
            ))}
          </div>

          {pluginExporters.length > 0 && (
            <div className="mt-2.5 pt-2.5 border-t border-neutral-800/80 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] text-neutral-400">
                <Puzzle className="w-3 h-3 text-[var(--camaleon-accent)]" />
                <span>{tr('Formatos de Plugins', 'Plugin Formats')}</span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {pluginExporters.map(item => {
                  const key = `${item.pluginId}:${item.exporter.id}`;
                  const isActive = selectedPluginExporterKey === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      data-testid={`export-format-plugin-${item.pluginId}-${item.exporter.id}`}
                      onClick={() => {
                        setSelectedPluginExporterKey(key);
                        setPluginExporterParams(
                          resolveFilterParams(item.exporter.paramsSchema ?? [])
                        );
                      }}
                      className={`p-2 rounded-lg border text-left transition cursor-pointer ${
                        isActive
                          ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-semibold'
                          : 'border-neutral-800 bg-neutral-900/60 text-neutral-300 hover:border-neutral-700'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs truncate">{item.exporter.shortLabel}</span>
                        <span className="text-[10px] font-mono text-neutral-500">
                          .{item.exporter.extension}
                        </span>
                      </div>
                      <span className="block text-[10px] opacity-75 truncate mt-0.5">
                        {item.exporter.name}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Scope & Scale Presets (Document / Active Layer / Multi-Layer Batch + Scale) */}
        <div className="grid grid-cols-1 gap-3 bg-neutral-950/40 p-3 rounded-lg border border-neutral-800">
          <div>
            <label className="block text-[11px] font-medium text-neutral-300 mb-1.5">
              {tr('Alcance', 'Scope')}
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              <button
                type="button"
                data-testid="export-scope-document"
                onClick={() => setExportScope('document')}
                className={`px-2 py-1.5 rounded border text-[11px] transition cursor-pointer whitespace-nowrap ${
                  exportScope === 'document'
                    ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                {tr('Documento', 'Document')}
              </button>
              <button
                type="button"
                data-testid="export-scope-active-layer"
                disabled={!activeLayerObj}
                onClick={() => setExportScope('active-layer')}
                title={
                  activeLayerObj
                    ? tr(`Exportar solo "${activeLayerObj.name}"`, `Export only "${activeLayerObj.name}"`)
                    : tr('Selecciona una capa para exportar', 'Select a layer to export')
                }
                className={`px-2 py-1.5 rounded border text-[11px] transition cursor-pointer disabled:opacity-40 whitespace-nowrap ${
                  exportScope === 'active-layer'
                    ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                {tr('Capa activa', 'Active layer')}
              </button>
              <button
                type="button"
                data-testid="export-scope-multi-layers"
                onClick={() => setExportScope('multi-layers')}
                title={tr('Exportar varias capas o una carpeta como imágenes individuales', 'Export multiple layers or a folder as individual images')}
                className={`px-2 py-1.5 rounded border text-[11px] transition cursor-pointer whitespace-nowrap ${
                  exportScope === 'multi-layers'
                    ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                {tr('Varias capas', 'Multiple layers')}
              </button>
            </div>
          </div>

          {(format === 'png' || format === 'jpeg' || format === 'webp') && (
            <div>
              <label className="block text-[11px] font-medium text-neutral-300 mb-1.5">
                {tr('Escala de Salida', 'Output Scale')}
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {[0.5, 1, 2, 3].map(sc => (
                  <button
                    key={sc}
                    type="button"
                    data-testid={`export-scale-${sc}x`}
                    onClick={() => setExportScale(sc)}
                    className={`py-1.5 rounded border text-[11px] font-mono transition cursor-pointer ${
                      exportScale === sc
                        ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-semibold'
                        : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                    }`}
                  >
                    @{sc}x
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Multi-layer / Folder Individual Export Controls */}
        {exportScope === 'multi-layers' && (
          <BatchLayerExportSection
            flattenedNodes={flattenedNodes}
            folderOptions={folderOptions}
            selectionSource={batchSelectionSource}
            onChangeSelectionSource={setBatchSelectionSource}
            selectedLayerIds={batchSelectedLayerIds}
            onToggleLayerId={handleToggleBatchLayerId}
            onSelectAllLayers={handleSelectAllBatchLayers}
            onSelectVisibleLayers={handleSelectVisibleBatchLayers}
            onSelectNoLayers={handleSelectNoBatchLayers}
            selectedFolderId={batchSelectedFolderId}
            onChangeSelectedFolderId={setBatchSelectedFolderId}
            includeSubfolders={batchIncludeSubfolders}
            onChangeIncludeSubfolders={setBatchIncludeSubfolders}
            onlyVisibleInFolder={batchOnlyVisibleInFolder}
            onChangeOnlyVisibleInFolder={setBatchOnlyVisibleInFolder}
            resolvedLayers={resolvedBatchLayers}
            namingMode={batchNamingMode}
            onChangeNamingMode={setBatchNamingMode}
            customBaseName={batchCustomBaseName}
            onChangeCustomBaseName={setBatchCustomBaseName}
            versionStyle={batchVersionStyle}
            onChangeVersionStyle={setBatchVersionStyle}
            versionStartNumber={batchVersionStartNumber}
            onChangeVersionStartNumber={setBatchVersionStartNumber}
            deliveryMode={batchDeliveryMode}
            onChangeDeliveryMode={setBatchDeliveryMode}
            previewEntries={batchEntries}
          />
        )}

        {/* PDF print-ready options: Hybrid Vector+Raster, Bleed mm, Crop Marks, CMYK */}
        {!activePluginExporter && format === 'pdf' && (
          <div className="bg-neutral-950/40 p-3 rounded-lg border border-neutral-800 space-y-3">
            <div className="flex items-center justify-between text-xs text-neutral-300">
              <span>{tr('Prensa y Modo PDF', 'Print & PDF Mode')}</span>
              <span className="text-[11px] font-mono text-neutral-400 tabular-nums">
                {((pdfLayout.pageWidthPt / 72) * 25.4).toFixed(1)} ×{' '}
                {((pdfLayout.pageHeightPt / 72) * 25.4).toFixed(1)} mm
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="pdf-mode-hybrid"
                onClick={() => setPdfMode('vector-hybrid')}
                className={`px-2.5 py-1.5 rounded border text-xs transition cursor-pointer ${
                  pdfMode === 'vector-hybrid'
                    ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                {tr('Vectorial + Raster', 'Vector + Raster')}
              </button>
              <button
                type="button"
                data-testid="pdf-mode-raster"
                onClick={() => setPdfMode('raster')}
                className={`px-2.5 py-1.5 rounded border text-xs transition cursor-pointer ${
                  pdfMode === 'raster'
                    ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                {tr('Imagen Acoplada', 'Flattened Image')}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 items-end">
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">{tr('Sangrado (Bleed)', 'Bleed')}</label>
                <div className="grid grid-cols-3 gap-1">
                  {[0, 3, 5].map(mm => (
                    <button
                      key={mm}
                      type="button"
                      data-testid={`pdf-bleed-${mm}mm`}
                      onClick={() => setPdfBleedMm(mm)}
                      className={`py-1 rounded border text-[11px] font-mono transition cursor-pointer ${
                        pdfBleedMm === mm
                          ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-medium'
                          : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                      }`}
                    >
                      {mm}mm
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="flex items-center gap-2 cursor-pointer text-[11px] text-neutral-300">
                  <input
                    type="checkbox"
                    checked={pdfCropMarks}
                    onChange={e => setPdfCropMarks(e.target.checked)}
                    data-testid="pdf-crop-marks"
                    className="rounded accent-[var(--camaleon-accent)]"
                  />
                  <span>{tr('Marcas de corte', 'Crop marks')}</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-[11px] text-neutral-300">
                  <input
                    type="checkbox"
                    checked={pdfCmykMode}
                    onChange={e => setPdfCmykMode(e.target.checked)}
                    data-testid="pdf-cmyk-mode"
                    className="rounded accent-[var(--camaleon-accent)]"
                  />
                  <span>{tr('Vectores CMYK (Imprenta)', 'CMYK Vectors (Print)')}</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-neutral-800/70">
              <button
                type="button"
                onClick={() => setPdfCompression('lossless')}
                className={`px-2.5 py-1.5 rounded border text-xs transition cursor-pointer ${
                  pdfCompression === 'lossless'
                    ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                {tr('Raster sin pérdida', 'Lossless raster')}
              </button>
              <button
                type="button"
                onClick={() => setPdfCompression('jpeg')}
                className={`px-2.5 py-1.5 rounded border text-xs transition cursor-pointer ${
                  pdfCompression === 'jpeg'
                    ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                {tr('JPEG (Ligero)', 'JPEG (Smaller)')}
              </button>
            </div>
          </div>
        )}

        {/* TIFF integer and floating-point output */}
        {!activePluginExporter && format === 'tiff' && (
          <div
            data-testid="tiff-export-options"
            className="bg-neutral-950/40 p-3 rounded-lg border border-neutral-800 space-y-2.5 text-xs text-neutral-300"
          >
            <div className="flex items-center justify-between">
              <span className="font-medium text-neutral-200">{tr('Profundidad TIFF', 'TIFF Bit Depth')}</span>
              <span className="text-[11px] font-mono text-neutral-400">{tr('Sin pérdida', 'Lossless')}</span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                data-testid="tiff-depth-8"
                onClick={() => setTiffBitDepth(8)}
                className={`px-2.5 py-1.5 rounded border text-xs transition cursor-pointer ${
                  tiffBitDepth === 8
                    ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                {tr('8 bits', '8-bit')}
              </button>
              <button
                type="button"
                data-testid="tiff-depth-16"
                onClick={() => setTiffBitDepth(16)}
                className={`px-2.5 py-1.5 rounded border text-xs transition cursor-pointer ${
                  tiffBitDepth === 16
                    ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                {tr('16 bits', '16-bit')}
              </button>
              <button type="button" data-testid="tiff-depth-32" onClick={()=>setTiffBitDepth(32)}
                aria-pressed={tiffBitDepth===32} className="rounded border border-neutral-800 aria-pressed:border-[var(--camaleon-accent)]">{tr('32 bits · HDR', '32-bit · HDR')}</button>
            </div>
            <label className="flex gap-2 items-center"><input type="checkbox" data-testid="tiff-deflate"
              checked={deflate} onChange={e=>setDeflate(e.target.checked)}/>{tr('Compresión ZIP', 'ZIP compression')}</label>
          </div>
        )}

        {/* OpenEXR HDR HALF / FLOAT options */}
        {!activePluginExporter && format === 'exr' && (
          <div
            data-testid="exr-export-options"
            className="bg-neutral-950/40 p-3 rounded-lg border border-neutral-800 space-y-2.5 text-xs text-neutral-300"
          >
            <div className="flex items-center justify-between">
              <span className="font-medium text-neutral-200">{tr('Precisión OpenEXR (Lineal)', 'OpenEXR Precision (Linear)')}</span>
              <span className="text-[11px] font-mono text-neutral-400">PBR / VFX / HDR</span>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="exr-type-half"
                onClick={() => setExrPixelType('half')}
                className={`px-2.5 py-1.5 rounded border text-xs transition cursor-pointer ${
                  exrPixelType === 'half'
                    ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                HALF 16-bit Float
              </button>
              <button
                type="button"
                data-testid="exr-type-float"
                onClick={() => setExrPixelType('float')}
                className={`px-2.5 py-1.5 rounded border text-xs transition cursor-pointer ${
                  exrPixelType === 'float'
                    ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                FLOAT 32-bit Float
              </button>
            </div>
          </div>
        )}

        {/* PSD layer preservation & CMYK option */}
        {!activePluginExporter && format === 'psd' && (
          <div className="bg-neutral-950/40 p-3 rounded-lg border border-neutral-800 space-y-2.5 text-xs text-neutral-300">
            <div className="flex items-start gap-2.5">
              <Layers className="w-4 h-4 text-[var(--camaleon-accent)] shrink-0 mt-0.5" />
              <p className="leading-snug text-neutral-300">
                {tr(
                  'Exporta capas, carpetas, máscaras, estilos, texto editable (Type Tool) y perfil ICC compatibles con Adobe Photoshop (.psd).',
                  'Exports layers, folders, masks, styles, editable text (Type Tool), and ICC profile compatible with Adobe Photoshop (.psd).'
                )}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                data-testid="psd-mode-rgb"
                onClick={() => setPsdColorMode('rgb')}
                className={`px-2.5 py-1.5 rounded border text-xs transition cursor-pointer ${
                  psdColorMode === 'rgb'
                    ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                PSD RGB (8-bit)
              </button>
              <button
                type="button"
                data-testid="psd-mode-cmyk"
                onClick={() => setPsdColorMode('cmyk')}
                className={`px-2.5 py-1.5 rounded border text-xs transition cursor-pointer ${
                  psdColorMode === 'cmyk'
                    ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white font-medium'
                    : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                }`}
              >
                {tr('PSD CMYK (Prensa)', 'PSD CMYK (Print)')}
              </button>
            </div>
          </div>
        )}

        {/* Active Plugin Exporter Parameters */}
        {activePluginExporter && (
          <div
            data-testid="plugin-exporter-options"
            className="bg-neutral-950/50 p-3.5 rounded-lg border border-neutral-800 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-neutral-200">
                <Puzzle className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                <span>{activePluginExporter.exporter.name}</span>
              </div>
              <span className="text-[11px] font-mono text-neutral-400">
                {activePluginExporter.pluginName}
              </span>
            </div>
            {activePluginExporter.exporter.description && (
              <p className="text-[11px] text-neutral-400 leading-snug">
                {activePluginExporter.exporter.description}
              </p>
            )}
            {(activePluginExporter.exporter.paramsSchema ?? []).map(field => {
              const val = pluginExporterParams[field.key];
              if (field.type === 'range') {
                const numVal = typeof val === 'number' ? val : field.default;
                return (
                  <div key={field.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs text-neutral-300">
                      <span>{field.label}</span>
                      <span className="font-mono font-semibold text-[var(--camaleon-accent)] tabular-nums">
                        {numVal}
                        {field.unit ? ` ${field.unit}` : ''}
                      </span>
                    </div>
                    <RangeSlider
                      value={numVal}
                      min={field.min}
                      max={field.max}
                      step={field.step ?? 1}
                      unit={field.unit}
                      size="sm"
                      aria-label={field.label}
                      data-testid={`export-plugin-param-${field.key}`}
                      onValueChange={next =>
                        setPluginExporterParams(prev => ({ ...prev, [field.key]: next }))
                      }
                    />
                  </div>
                );
              }
              if (field.type === 'select') {
                const strVal = typeof val === 'string' ? val : field.default;
                return (
                  <div key={field.key} className="space-y-1">
                    <label className="block text-[11px] text-neutral-300">{field.label}</label>
                    <StyledSelect
                      ariaLabel={field.label}
                      value={strVal}
                      options={field.options}
                      onChange={next =>
                        setPluginExporterParams(prev => ({ ...prev, [field.key]: next }))
                      }
                      className="w-full"
                    />
                  </div>
                );
              }
              if (field.type === 'toggle') {
                const boolVal = typeof val === 'boolean' ? val : field.default;
                return (
                  <label
                    key={field.key}
                    className="flex items-center justify-between gap-2 cursor-pointer text-xs text-neutral-300"
                  >
                    <span>{field.label}</span>
                    <input
                      type="checkbox"
                      checked={boolVal}
                      onChange={e =>
                        setPluginExporterParams(prev => ({
                          ...prev,
                          [field.key]: e.target.checked,
                        }))
                      }
                      className="rounded accent-[var(--camaleon-accent)]"
                    />
                  </label>
                );
              }
              return null;
            })}
          </div>
        )}

        {/* Quality slider for JPG / WebP / JPEG-PDF */}
        {!activePluginExporter &&
          (format === 'jpeg' ||
            format === 'webp' ||
            (format === 'pdf' && pdfCompression === 'jpeg')) && (
          <div className="bg-neutral-950/40 p-3 rounded-lg border border-neutral-800">
            <div className="flex items-center justify-between text-xs text-neutral-300 mb-1.5">
              <span>{tr('Calidad de Compresión', 'Compression Quality')}</span>
              <span className="font-mono font-semibold text-[var(--camaleon-accent)] tabular-nums">
                {quality}%
              </span>
            </div>
            <RangeSlider
              min={10}
              max={100}
              value={quality}
              onChange={e => setQuality(Number(e.target.value))}
              unit="%"
              size="sm"
              aria-label={tr('Calidad de Compresión', 'Compression Quality')}
            />
            <p className="text-[11px] text-neutral-400 mt-1">
              {quality > 85
                ? tr('Excelente calidad (archivo mayor)', 'Excellent quality (larger file)')
                : quality > 60
                ? tr('Equilibrado para web', 'Balanced for web')
                : tr('Compresión agresiva (menor tamaño)', 'Aggressive compression (smaller size)')}
            </p>
          </div>
        )}

        {/* Color Management Section */}
        {!activePluginExporter && format !== 'svg' && format !== 'psd' && format !== 'exr' && format !== 'avif' && (
          <div className="bg-neutral-950/50 p-3.5 rounded-lg border border-neutral-800 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-semibold text-neutral-200">
                <Palette className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                <span>{tr('Espacio de Color e ICC', 'Color Space & ICC')}</span>
              </div>
              <span className="text-[11px] font-mono text-neutral-400">
                {tr('Trabajo:', 'Working:')} {getProfileDisplayName(docWorkingProfile, document.workingProfileName)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2">
              <label className="flex items-center gap-2 cursor-pointer text-xs text-neutral-200">
                <input
                  type="checkbox"
                  checked={convertToSrgb}
                  onChange={e => setConvertToSrgb(e.target.checked)}
                  data-testid="export-convert-srgb"
                  className="rounded accent-[var(--camaleon-accent)]"
                />
                <span>{tr('Convertir a sRGB IEC61966-2.1 al exportar (recomendado web)', 'Convert to sRGB IEC61966-2.1 on export (recommended for web)')}</span>
              </label>

              {!convertToSrgb && (
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">
                    {tr('Perfil de Salida', 'Output Profile')}
                  </label>
                  <StyledSelect
                    value={outputProfile}
                    options={profileSelectOptions}
                    onChange={val => setOutputProfile(val as ColorProfileId)}
                    ariaLabel={tr('Perfil de Salida', 'Output Profile')}
                    testId="export-profile-select"
                    className="w-full"
                  />
                </div>
              )}

              {effectiveTargetProfile !== docWorkingProfile && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label className="block text-[11px] text-neutral-400 mb-1">{tr('Propósito', 'Intent')}</label>
                    <StyledSelect
                      value={intent}
                      options={intentOptions}
                      onChange={val => setIntent(val as RenderingIntent)}
                      ariaLabel={tr('Propósito de conversión', 'Conversion intent')}
                      testId="export-intent-select"
                      className="w-full"
                    />
                  </div>
                  <label className="flex items-center gap-2 self-end pb-1 cursor-pointer text-[11px] text-neutral-300">
                    <input
                      type="checkbox"
                      checked={blackPointCompensation}
                      onChange={e => setBlackPointCompensation(e.target.checked)}
                      className="rounded accent-[var(--camaleon-accent)]"
                    />
                    <span>{tr('Comp. punto negro', 'Black point comp.')}</span>
                  </label>
                </div>
              )}

              {format !== 'pdf' && (
                <label className="flex items-center gap-2 cursor-pointer text-xs text-neutral-300">
                  <input
                    type="checkbox"
                    checked={embedIccProfile}
                    onChange={e => setEmbedIccProfile(e.target.checked)}
                    data-testid="export-embed-icc"
                    className="rounded accent-[var(--camaleon-accent)]"
                  />
                  <span>
                    {tr('Incrustar perfil ICC', 'Embed ICC profile')} ({getProfileDisplayName(effectiveTargetProfile)})
                  </span>
                </label>
              )}
            </div>

            {isWideTargetWithoutIcc && (
              <div className="flex items-start gap-2 p-2 rounded bg-amber-950/40 border border-amber-800/60 text-[11px] text-amber-200">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-400" />
                <span>
                  {tr(
                    `Exportar un espacio amplio (${getProfileDisplayName(effectiveTargetProfile)}) sin perfil ICC incrustado hará que otros visores lo interpreten como sRGB desaturado.`,
                    `Exporting a wide gamut (${getProfileDisplayName(effectiveTargetProfile)}) without an embedded ICC profile may cause other viewers to display it as desaturated sRGB.`
                  )}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Background toggle */}
        {format !== 'jpeg' && (
          <label className="flex items-center gap-2 cursor-pointer text-xs text-neutral-300 bg-neutral-950/30 p-2.5 rounded-lg border border-neutral-800">
            <input
              type="checkbox"
              checked={currentIncludeBackground}
              onChange={e => setCurrentIncludeBackground(e.target.checked)}
              data-testid="export-include-background"
              className="rounded accent-[var(--camaleon-accent)]"
            />
            <span>{tr('Incluir fondo del documento', 'Include document background')} ({effectiveBgColor})</span>
          </label>
        )}

        {/* Summary */}
        <div className="p-3 bg-neutral-950/60 rounded-lg border border-neutral-800 text-xs text-neutral-400 space-y-1">
          <div className="flex justify-between">
            <span>{tr('Resolución de salida:', 'Output resolution:')}</span>
            <span className="text-neutral-200 font-mono tabular-nums">
              {format === 'png' || format === 'jpeg' || format === 'webp'
                ? `${scaledWidthPx} × ${scaledHeightPx} px (@${exportScale}x)`
                : `${document.width} × ${document.height} px`}
            </span>
          </div>
          <div className="flex justify-between">
            <span>{tr('Resolución física (PPP):', 'Print resolution (DPI):')}</span>
            <span className="text-neutral-200 font-mono tabular-nums">{document.dpi} DPI</span>
          </div>
          <div className="flex justify-between">
            <span>{tr('Perfil de salida:', 'Output profile:')}</span>
            <span className="text-neutral-200 font-mono">
              {format === 'svg'
                ? 'SVG (sRGB CSS)'
                : format === 'exr'
                ? exrPixelType === 'float'
                  ? tr('OpenEXR 32-bit Float (Lineal)', 'OpenEXR 32-bit Float (Linear)')
                  : tr('OpenEXR 16-bit Half (Lineal)', 'OpenEXR 16-bit Half (Linear)')
                : format === 'tiff'
                ? `TIFF ${tiffBitDepth}-bit (${getProfileDisplayName(effectiveTargetProfile)})`
                : format === 'psd'
                ? psdColorMode === 'cmyk'
                  ? tr('CMYK (4 canales + Alfa)', 'CMYK (4 channels + Alpha)')
                  : getProfileDisplayName(docWorkingProfile, document.workingProfileName)
                : format === 'pdf' && pdfCmykMode
                ? tr('CMYK Prensa + Vectores', 'CMYK Print + Vectors')
                : getProfileDisplayName(effectiveTargetProfile)}
            </span>
          </div>
          <div className="flex justify-between">
            <span>{tr('Capas a procesar:', 'Layers to process:')}</span>
            <span className="text-neutral-200 tabular-nums">
              {exportScope === 'multi-layers'
                ? batchDeliveryMode === 'zip'
                  ? tr(`${batchEntries.length} capas en 1 archivo .zip`, `${batchEntries.length} layers in 1 .zip file`)
                  : tr(
                      `${batchEntries.length} ${batchEntries.length === 1 ? 'archivo individual' : 'archivos individuales'}`,
                      `${batchEntries.length} ${batchEntries.length === 1 ? 'individual file' : 'individual files'}`
                    )
                : format === 'psd'
                ? tr(`${scopedLayers.length} capas (árbol editable)`, `${scopedLayers.length} layers (editable tree)`)
                : tr(`${scopedLayers.filter(l => l.visible).length} capas visibles`, `${scopedLayers.filter(l => l.visible).length} visible layers`)}
            </span>
          </div>
        </div>

        {/* Sprite sheet export utility for UI / games */}
        <div
          data-testid="sprite-sheet-export-box"
          className="p-3 bg-neutral-950/40 rounded-lg border border-neutral-800 flex items-center justify-between gap-3 text-xs"
        >
          <div className="min-w-0">
            <div className="font-medium text-neutral-200">{tr('Hoja de Sprites (PNG + JSON)', 'Sprite Sheet (PNG + JSON)')}</div>
            <div className="text-[11px] text-neutral-400">
              {tr('Empaqueta las capas visibles exportables en un atlas con coordenadas JSON.', 'Packs visible exportable layers into an atlas with JSON coordinates.')}
            </div>
          </div>
          <button
            type="button"
            data-testid="export-sprite-sheet-btn"
            disabled={isExporting}
            onClick={() => {
              void (async () => {
                setIsExporting(true);
                setExportError(null);
                setExportSuccess(null);
                try {
                  const exportableVisible = flattenedNodes
                    .filter(n => n.exportable && n.layer.visible)
                    .map(n => n.layer);
                  if (exportableVisible.length === 0) {
                    throw new Error(tr('No hay capas visibles exportables para la hoja de sprites.', 'There are no visible exportable layers for the sprite sheet.'));
                  }
                  const frames = [];
                  for (const layer of exportableVisible) {
                    const c = await renderDocumentToCanvasSmart(
                      document,
                      collectSingleLayerForIsolatedExport(layer),
                      surfaceStore,
                      {
                        includeBackground: false,
                        blendColorPolicy: document.blendColorPolicy || colorSettings.blendColorPolicy,
                      }
                    );
                    const ctx = c.getContext('2d', { willReadFrequently: true });
                    if (!ctx) continue;
                    const img = ctx.getImageData(0, 0, c.width, c.height);
                    frames.push({
                      id: layer.id,
                      name: layer.name,
                      width: c.width,
                      height: c.height,
                      rgba: new Uint8ClampedArray(img.data),
                    });
                  }
                  const packed = renderSpriteSheetRgba(frames, { padding: 2 });
                  const base = sanitizeExportFilenamePart(fileName || document.name, 'sprites');
                  const pngName = `${base}_spritesheet.png`;
                  const atlas = buildSpriteSheetAtlasJson(packed.layout, pngName);

                  const sheetCanvas = window.document.createElement('canvas');
                  sheetCanvas.width = packed.width;
                  sheetCanvas.height = packed.height;
                  const sCtx = sheetCanvas.getContext('2d');
                  if (!sCtx) throw new Error(tr('No se pudo generar el lienzo del sprite sheet.', 'Could not create the sprite sheet canvas.'));
                  sCtx.putImageData(
                    new ImageData(new Uint8ClampedArray(packed.rgba), packed.width, packed.height),
                    0,
                    0
                  );
                  const pngBlob = await new Promise<Blob>((resolve, reject) => {
                    sheetCanvas.toBlob(
                      b => (b ? resolve(b) : reject(new Error(tr('Error codificando sprite sheet PNG.', 'Error encoding sprite sheet PNG.')))),
                      'image/png'
                    );
                  });

                  const { default: JSZip } = await import('jszip');
                  const zip = new JSZip();
                  zip.file(pngName, pngBlob);
                  zip.file(`${base}_spritesheet.json`, JSON.stringify(atlas, null, 2));
                  const zipBlob = await zip.generateAsync({ type: 'blob' });
                  triggerDownload(zipBlob, `${base}_spritesheet.zip`);
                  setExportSuccess(
                    tr(
                      `Hoja de sprites exportada (${frames.length} frames, ${packed.width}×${packed.height}px).`,
                      `Sprite sheet exported (${frames.length} frames, ${packed.width}×${packed.height}px).`
                    )
                  );
                } catch (err) {
                  setExportError(
                    err instanceof Error ? err.message : tr('No se pudo exportar la hoja de sprites.', 'Could not export the sprite sheet.')
                  );
                } finally {
                  setIsExporting(false);
                }
              })();
            }}
            className="px-3 py-1.5 rounded-lg border border-neutral-700 bg-neutral-900 hover:bg-neutral-800 text-neutral-100 font-medium text-[11px] shrink-0 cursor-pointer disabled:opacity-40"
          >
            {tr('Exportar atlas', 'Export atlas')}
          </button>
        </div>

        {/* Batch export live progress bar */}
        {batchProgress && (
          <div className="p-2.5 rounded-lg bg-neutral-900/90 border border-neutral-700/80 space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-neutral-200">
              <span className="truncate pr-2">{tr('Exportando', 'Exporting')} {batchProgress.filename}...</span>
              <span className="font-mono tabular-nums shrink-0 text-[var(--camaleon-accent)]">
                {batchProgress.current} / {batchProgress.total}
              </span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-neutral-800 overflow-hidden">
              <div
                className="h-full bg-[var(--camaleon-accent)] transition-all duration-150"
                style={{
                  width: `${Math.round((batchProgress.current / Math.max(1, batchProgress.total)) * 100)}%`,
                }}
              />
            </div>
          </div>
        )}

        {exportSuccess && (
          <div
            data-testid="export-success-banner"
            className="flex items-center gap-2 p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-800/70 text-xs text-emerald-200"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
            <span>{exportSuccess}</span>
          </div>
        )}

        {exportNotice && (
          <div className="p-2.5 rounded-lg bg-amber-950/50 border border-amber-800/70 text-xs text-amber-200">
            {exportNotice}
          </div>
        )}

        {exportError && (
          <div
            role="alert"
            className="p-2.5 rounded-lg bg-red-950/60 border border-red-800 text-xs text-red-200"
          >
            {exportError}
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 px-6 py-3 border-t border-neutral-800 bg-neutral-950/40">
        {onOpenPbrBatchExport ? (
          <button
            type="button"
            data-testid="export-open-pbr-pack-btn"
            onClick={() => {
              onClose();
              onOpenPbrBatchExport();
            }}
            className="px-3 py-1.5 text-[11px] font-medium bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700 rounded-lg transition cursor-pointer whitespace-nowrap"
          >
            {tr('Pack PBR 3D (.zip 8/16b)...', '3D PBR Pack (.zip 8/16b)...')}
          </button>
        ) : (
          <span />
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-medium text-neutral-400 hover:text-white rounded-lg transition cursor-pointer whitespace-nowrap"
          >
            {tr('Cancelar', 'Cancel')}
          </button>
          <button
            type="button"
            onClick={handleExport}
            disabled={isExporting || (exportScope === 'multi-layers' && batchEntries.length === 0)}
            data-testid="export-submit-btn"
            className="px-5 py-2 text-xs font-semibold bg-[var(--camaleon-accent)] hover:brightness-110 disabled:opacity-50 text-[var(--camaleon-accent-contrast)] rounded-lg transition flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            {isExporting
              ? tr('Procesando...', 'Processing...')
              : exportScope === 'multi-layers'
              ? batchDeliveryMode === 'zip'
                ? tr(`Descargar ZIP (${batchEntries.length})`, `Download ZIP (${batchEntries.length})`)
                : tr(`Exportar (${batchEntries.length})`, `Export (${batchEntries.length})`)
              : tr('Descargar Archivo', 'Download File')}
          </button>
        </div>
      </div>
    </DraggableFloatingWindow>
  );
};
