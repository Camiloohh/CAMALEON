import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Box,
  Circle,
  Download,
  FileArchive,
  GripHorizontal,
  Layers,
  PackageCheck,
  Sparkles,
  Sun,
  X,
} from 'lucide-react';
import type { DocumentSettings, Layer, TechnicalMapRole } from '../../types/editor';
import { surfaceStore } from '../../engine/SurfaceStore';
import {
  buildPbrSourceFromLayer,
  createLayerPbrResolver,
  generateChannelPackedMap,
  renderJointPbrMaterialPreview,
  technicalMapStore,
  type PbrSourceImage,
} from '../../pbr';
import type { ChannelPackingData } from '../../filters/types';
import { encodePng16Async, encodePng8Async } from '../../utils/png16';
import { StyledSelect } from '../Common/StyledSelect';
import { DraggableFloatingWindow } from './DraggableFloatingWindow';
import { RangeSlider } from '../Common/RangeSlider';
import { useI18n } from '../../i18n/useI18n';

interface PbrBatchExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  document: DocumentSettings;
  layers: Layer[];
}

type PbrSlotKey =
  | 'baseColor'
  | 'normal'
  | 'height'
  | 'roughness'
  | 'ao'
  | 'curvature'
  | 'metallic';

type PackMode = 'none' | 'orm' | 'rma';

const SLOT_DEFS: Array<{
  key: PbrSlotKey;
  label: string;
  suffix: string;
  roles?: TechnicalMapRole[];
  isNonColor: boolean;
}> = [
  { key: 'baseColor', label: 'Base Color / Albedo', suffix: 'BaseColor', isNonColor: false },
  { key: 'normal', label: 'Normal Map', suffix: 'Normal', roles: ['normal'], isNonColor: true },
  { key: 'height', label: 'Height / Displacement', suffix: 'Height', roles: ['height'], isNonColor: true },
  { key: 'roughness', label: 'Roughness Map', suffix: 'Roughness', roles: ['roughness'], isNonColor: true },
  { key: 'ao', label: 'Ambient Occlusion', suffix: 'AO', roles: ['ao'], isNonColor: true },
  { key: 'curvature', label: 'Curvature Map', suffix: 'Curvature', roles: ['curvature'], isNonColor: true },
  { key: 'metallic', label: 'Metallic (Opcional)', suffix: 'Metallic', isNonColor: true },
];

const SLOT_LABEL_EN: Record<PbrSlotKey, string> = {
  baseColor: 'Base Color / Albedo',
  normal: 'Normal Map',
  height: 'Height / Displacement',
  roughness: 'Roughness Map',
  ao: 'Ambient Occlusion',
  curvature: 'Curvature Map',
  metallic: 'Metallic (Optional)',
};

function autoDetectSlots(layers: Layer[]): Record<PbrSlotKey, string> {
  const result: Record<PbrSlotKey, string> = {
    baseColor: '',
    normal: '',
    height: '',
    roughness: '',
    ao: '',
    curvature: '',
    metallic: '',
  };

  const candidates = layers.filter(l => l.type !== 'group' && l.type !== 'empty');

  for (const l of candidates) {
    const role = l.technicalMapMeta?.role;
    if (role === 'normal' && !result.normal) result.normal = l.id;
    else if (role === 'height' && !result.height) result.height = l.id;
    else if (role === 'roughness' && !result.roughness) result.roughness = l.id;
    else if (role === 'ao' && !result.ao) result.ao = l.id;
    else if (role === 'curvature' && !result.curvature) result.curvature = l.id;
  }

  for (const l of candidates) {
    const lower = l.name.toLowerCase();
    if (!result.normal && (lower.includes('normal') || lower.includes('_nrm'))) result.normal = l.id;
    if (!result.height && (lower.includes('height') || lower.includes('altura') || lower.includes('disp')))
      result.height = l.id;
    if (!result.roughness && (lower.includes('rough') || lower.includes('rugos') || lower.includes('gloss')))
      result.roughness = l.id;
    if (!result.ao && (lower.includes('ambient occlusion') || lower.includes('oclusi') || /\bao\b/.test(lower)))
      result.ao = l.id;
    if (!result.curvature && (lower.includes('curvat'))) result.curvature = l.id;
    if (!result.metallic && (lower.includes('metal'))) result.metallic = l.id;
  }

  // Pick Base Color: prefer first visible non-technical raster/smart_object/vector layer
  const colorCandidate =
    candidates.find(
      l =>
        l.visible &&
        !l.technicalMapMeta &&
        (l.name.toLowerCase().includes('base') ||
          l.name.toLowerCase().includes('albedo') ||
          l.name.toLowerCase().includes('color') ||
          l.name.toLowerCase().includes('difus'))
    ) ||
    candidates.find(l => l.visible && !l.technicalMapMeta) ||
    candidates[0];

  if (colorCandidate) result.baseColor = colorCandidate.id;
  return result;
}

function downsamplePbrSource(src: PbrSourceImage | null, maxDim = 256): PbrSourceImage | null {
  if (!src) return null;
  if (src.width <= maxDim && src.height <= maxDim) return src;
  const scale = maxDim / Math.max(src.width, src.height);
  const w = Math.max(2, Math.round(src.width * scale));
  const h = Math.max(2, Math.round(src.height * scale));
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y / h) * src.height));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x / w) * src.width));
      const sp = (sy * src.width + sx) * 4;
      const dp = (y * w + x) * 4;
      rgba[dp] = src.rgba[sp];
      rgba[dp + 1] = src.rgba[sp + 1];
      rgba[dp + 2] = src.rgba[sp + 2];
      rgba[dp + 3] = src.rgba[sp + 3];
    }
  }
  return {
    width: w,
    height: h,
    rgba,
    role: src.role,
    isNonColorData: src.isNonColorData,
  };
}

function expandRgbaToU16(rgba: Uint8ClampedArray, channels: 1 | 4): Uint16Array {
  const pxCount = Math.floor(rgba.length / 4);
  if (channels === 1) {
    const u16 = new Uint16Array(pxCount);
    for (let i = 0; i < pxCount; i++) {
      const p = i * 4;
      const lum = Math.round((0.2126 * rgba[p] + 0.7152 * rgba[p + 1] + 0.0722 * rgba[p + 2]) * 257);
      u16[i] = Math.max(0, Math.min(65535, lum));
    }
    return u16;
  }
  const u16 = new Uint16Array(pxCount * 4);
  for (let i = 0; i < pxCount * 4; i++) {
    u16[i] = rgba[i] * 257;
  }
  return u16;
}

async function encodeLayerAsTechnicalPng(
  layer: Layer,
  bitDepth: 8 | 16,
  isNonColor: boolean
): Promise<Uint8Array> {
  const built = buildPbrSourceFromLayer(layer, surfaceStore);
  if (!built) {
    throw new Error(`La capa "${layer.name}" no tiene píxeles rasterizados exportables.`);
  }
  const { width, height, rgba } = built;

  if (bitDepth === 16 && isNonColor) {
    const stored = technicalMapStore.get(layer.id);
    if (stored && stored.width === width && stored.height === height) {
      return encodePng16Async(stored.u16, width, height, stored.channels);
    }
    const channels: 1 | 4 =
      layer.technicalMapMeta?.role === 'height' ||
      layer.technicalMapMeta?.role === 'roughness' ||
      layer.technicalMapMeta?.role === 'ao' ||
      layer.technicalMapMeta?.role === 'curvature'
        ? 1
        : 4;
    const u16 = expandRgbaToU16(rgba, channels);
    return encodePng16Async(u16, width, height, channels);
  }

  const outChannels: 1 | 4 =
    isNonColor &&
    (layer.technicalMapMeta?.role === 'height' ||
      layer.technicalMapMeta?.role === 'roughness' ||
      layer.technicalMapMeta?.role === 'ao' ||
      layer.technicalMapMeta?.role === 'curvature')
      ? 1
      : 4;
  return encodePng8Async(rgba, width, height, outChannels);
}

function triggerDownloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = window.document.createElement('a');
  link.href = url;
  link.download = filename;
  window.document.body.appendChild(link);
  link.click();
  window.document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const PbrBatchExportModal: React.FC<PbrBatchExportModalProps> = ({
  isOpen,
  onClose,
  document,
  layers,
}) => {
  const { locale, tr } = useI18n();
  const candidateLayers = useMemo(
    () => layers.filter(l => l.type !== 'group' && l.type !== 'empty'),
    [layers]
  );

  const [slots, setSlots] = useState<Record<PbrSlotKey, string>>(() => autoDetectSlots(layers));
  const [selectedForExport, setSelectedForExport] = useState<Record<PbrSlotKey, boolean>>({
    baseColor: true,
    normal: true,
    height: true,
    roughness: true,
    ao: true,
    curvature: true,
    metallic: false,
  });

  const [materialName, setMaterialName] = useState<string>(document.name || 'material_pbr');
  const [exportBitDepth, setExportBitDepth] = useState<8 | 16>(16);
  const [packMode, setPackMode] = useState<PackMode>('orm');
  const [includePacked, setIncludePacked] = useState<boolean>(true);

  // 3D Joint Lighting Config
  const [shapeMode, setShapeMode] = useState<'sphere' | 'plane'>('sphere');
  const [azimuthDeg, setAzimuthDeg] = useState<number>(-40);
  const [elevationDeg, setElevationDeg] = useState<number>(48);
  const [intensity, setIntensity] = useState<number>(1.35);
  const [ambient, setAmbient] = useState<number>(0.22);
  const [metallicValue, setMetallicValue] = useState<number>(0.08);
  const [normalConvention, setNormalConvention] = useState<'opengl' | 'directx'>('opengl');
  const [roughnessIsGlossiness, setRoughnessIsGlossiness] = useState<boolean>(false);

  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportSuccess, setExportSuccess] = useState<string | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setSlots(autoDetectSlots(layers));
    setMaterialName(document.name || 'material_pbr');
    setExportError(null);
    setExportSuccess(null);
  }, [isOpen, layers, document.name]);

  // Read normal convention / glossiness defaults from assigned technical layers
  useEffect(() => {
    if (!isOpen) return;
    const normLayer = layers.find(l => l.id === slots.normal);
    if (normLayer?.technicalMapMeta?.filterData.type === 'normal-map') {
      setNormalConvention(normLayer.technicalMapMeta.filterData.convention);
    }
    const roughLayer = layers.find(l => l.id === slots.roughness);
    if (roughLayer?.technicalMapMeta?.filterData.type === 'roughness-map') {
      setRoughnessIsGlossiness(roughLayer.technicalMapMeta.filterData.outputMode === 'glossiness');
    }
  }, [isOpen, layers, slots.normal, slots.roughness]);

  const downsampledInputs = useMemo(() => {
    if (!isOpen) return {};
    const resolve = (id: string) => {
      if (!id) return null;
      const layer = layers.find(l => l.id === id);
      if (!layer) return null;
      return downsamplePbrSource(buildPbrSourceFromLayer(layer, surfaceStore), 240);
    };
    return {
      baseColor: resolve(slots.baseColor),
      normal: resolve(slots.normal),
      height: resolve(slots.height),
      roughness: resolve(slots.roughness),
      ao: resolve(slots.ao),
      curvature: resolve(slots.curvature),
    };
  }, [isOpen, layers, slots]);

  // Real-time Cook-Torrance GGX 3D preview render
  useEffect(() => {
    if (!isOpen) return;
    const canvas = previewCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const rgba = renderJointPbrMaterialPreview(downsampledInputs, w, h, {
      azimuthDeg,
      elevationDeg,
      intensity,
      ambient,
      metallic: metallicValue,
      normalConvention,
      roughnessIsGlossiness,
      shapeMode,
    });
    const imgData = new ImageData(new Uint8ClampedArray(rgba), w, h);
    ctx.putImageData(imgData, 0, 0);
  }, [
    isOpen,
    downsampledInputs,
    azimuthDeg,
    elevationDeg,
    intensity,
    ambient,
    metallicValue,
    normalConvention,
    roughnessIsGlossiness,
    shapeMode,
  ]);

  if (!isOpen) return null;

  const updateLightFromPointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, -(((e.clientY - rect.top) / rect.height) * 2 - 1)));
    const r = Math.min(1, Math.hypot(nx, ny));
    const az = Math.round((Math.atan2(ny, nx) * 180) / Math.PI);
    const el = Math.round(88 - r * 72);
    setAzimuthDeg(az);
    setElevationDeg(el);
  };

  const buildPackedMapBytes = async (cleanBaseName: string): Promise<{ filename: string; bytes: Uint8Array } | null> => {
    if (packMode === 'none') return null;
    const refId = slots.ao || slots.roughness || slots.metallic || slots.baseColor || candidateLayers[0]?.id;
    const refLayer = layers.find(l => l.id === refId);
    if (!refLayer) return null;
    const selfSrc = buildPbrSourceFromLayer(refLayer, surfaceStore);
    if (!selfSrc) return null;

    const resolver = createLayerPbrResolver(layers, surfaceStore);
    const aoRoute = slots.ao
      ? { kind: 'layer' as const, layerId: slots.ao, sourceChannel: 'r' as const, constantValue: 1, invert: false, minOut: 0, maxOut: 1 }
      : { kind: 'constant' as const, sourceChannel: 'luminance' as const, constantValue: 1, invert: false, minOut: 0, maxOut: 1 };
    const roughRoute = slots.roughness
      ? {
          kind: 'layer' as const,
          layerId: slots.roughness,
          sourceChannel: 'r' as const,
          constantValue: 0.5,
          invert: roughnessIsGlossiness,
          minOut: 0,
          maxOut: 1,
        }
      : { kind: 'constant' as const, sourceChannel: 'luminance' as const, constantValue: 0.5, invert: false, minOut: 0, maxOut: 1 };
    const metalRoute = slots.metallic
      ? { kind: 'layer' as const, layerId: slots.metallic, sourceChannel: 'r' as const, constantValue: metallicValue, invert: false, minOut: 0, maxOut: 1 }
      : { kind: 'constant' as const, sourceChannel: 'luminance' as const, constantValue: metallicValue, invert: false, minOut: 0, maxOut: 1 };

    const packParams: ChannelPackingData = {
      type: 'channel-packing',
      preset: packMode === 'orm' ? 'orm' : 'rma',
      r: packMode === 'orm' ? aoRoute : roughRoute,
      g: packMode === 'orm' ? roughRoute : metalRoute,
      b: packMode === 'orm' ? metalRoute : aoRoute,
      a: { kind: 'constant', sourceChannel: 'luminance', constantValue: 1, invert: false, minOut: 0, maxOut: 1 },
      resampleMode: 'bilinear',
      bitDepth: exportBitDepth,
      previewChannel: 'rgba',
    };

    const packed = generateChannelPackedMap(selfSrc, packParams, {
      layerResolver: resolver,
      includeVisualPreview: false,
    });
    const suffix = packMode === 'orm' ? 'ORM' : 'RMA';
    const bytes =
      exportBitDepth === 16
        ? await encodePng16Async(packed.u16, packed.width, packed.height, 4)
        : await encodePng8Async(packed.rgba, packed.width, packed.height, 4);
    return { filename: `${cleanBaseName}_${suffix}.png`, bytes };
  };

  const handleDownloadSingleSlot = async (slotKey: PbrSlotKey) => {
    const def = SLOT_DEFS.find(s => s.key === slotKey);
    const layerId = slots[slotKey];
    const layer = layers.find(l => l.id === layerId);
    if (!def || !layer) return;
    setIsExporting(true);
    setExportError(null);
    setExportSuccess(null);
    try {
      const cleanName = materialName.trim().replace(/[\\/:*?"<>|]/g, '_') || 'material_pbr';
      const bytes = await encodeLayerAsTechnicalPng(layer, exportBitDepth, def.isNonColor);
      triggerDownloadBlob(new Blob([bytes.buffer as ArrayBuffer], { type: 'image/png' }), `${cleanName}_${def.suffix}.png`);
      setExportSuccess(
        tr(
          `Exportado ${cleanName}_${def.suffix}.png (${exportBitDepth}-bit).`,
          `Exported ${cleanName}_${def.suffix}.png (${exportBitDepth}-bit).`
        )
      );
    } catch (err) {
      setExportError(err instanceof Error ? err.message : tr('Error exportando mapa PBR.', 'Error exporting PBR map.'));
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportZipPack = async () => {
    setIsExporting(true);
    setExportError(null);
    setExportSuccess(null);
    try {
      const cleanName = materialName.trim().replace(/[\\/:*?"<>|]/g, '_') || 'material_pbr';
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();
      let exportedCount = 0;

      for (const def of SLOT_DEFS) {
        if (!selectedForExport[def.key]) continue;
        const layer = layers.find(l => l.id === slots[def.key]);
        if (!layer) continue;
        const bytes = await encodeLayerAsTechnicalPng(layer, exportBitDepth, def.isNonColor);
        zip.file(`${cleanName}_${def.suffix}.png`, bytes);
        exportedCount++;
      }

      if (includePacked && packMode !== 'none') {
        const packed = await buildPackedMapBytes(cleanName);
        if (packed) {
          zip.file(packed.filename, packed.bytes);
          exportedCount++;
        }
      }

      if (exportedCount === 0) {
        setExportError(tr('Selecciona al menos un mapa asignado para exportar.', 'Select at least one assigned map to export.'));
        setIsExporting(false);
        return;
      }

      const zipBlob = await zip.generateAsync({ type: 'blob' });
      triggerDownloadBlob(zipBlob, `${cleanName}_pbr_pack.zip`);
      setExportSuccess(
        tr(
          `Pack PBR generado con ${exportedCount} mapas (${exportBitDepth}-bit, sin ICC en mapas técnicos).`,
          `PBR pack generated with ${exportedCount} maps (${exportBitDepth}-bit, no ICC on technical maps).`
        )
      );
    } catch (err) {
      setExportError(err instanceof Error ? err.message : tr('Error generando el archivo .zip PBR.', 'Error generating PBR .zip file.'));
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <DraggableFloatingWindow
      isOpen={isOpen}
      zIndexClass="z-[150]"
      maxWidthClass="max-w-4xl"
      extraCardClass="flex flex-col"
      testId="pbr-batch-export-modal"
    >
      {/* Header */}
      <div
        data-floating-drag-handle="true"
        className="flex items-center justify-between px-5 py-3.5 border-b border-neutral-800 bg-neutral-950/60 cursor-grab active:cursor-grabbing select-none"
      >
        <div className="flex items-center gap-3">
          <GripHorizontal className="w-4 h-4 text-neutral-500 shrink-0" />
          <div className="w-8 h-8 rounded-lg bg-[var(--camaleon-accent)]/15 text-[var(--camaleon-accent)] flex items-center justify-center">
            <PackageCheck className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">
              {tr('Material PBR 3D y Exportación por Lotes', '3D PBR Material & Batch Export')}
            </h2>
            <p className="text-[11px] text-neutral-400">
              {tr(
                'Vista previa conjunta Cook-Torrance GGX + exportación PNG 8/16-bit lineal sin perfiles ICC en mapas técnicos',
                'Joint Cook-Torrance GGX preview + linear 8/16-bit PNG export without ICC profiles on technical maps'
              )}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={tr('Cerrar ventana', 'Close window')}
          className="p-1.5 rounded-lg text-neutral-400 hover:text-white hover:bg-neutral-800 transition cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Body */}
      <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5 max-h-[78vh] overflow-y-auto">
        {/* Left: Joint 3D PBR Preview */}
        <div className="lg:col-span-5 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-neutral-200 flex items-center gap-1.5">
              <Sun className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
              {tr('Vista Previa Material PBR', 'PBR Material Preview')}
            </span>
            <div className="flex items-center gap-1 bg-neutral-900 border border-neutral-800 rounded-lg p-0.5">
              <button
                type="button"
                data-testid="pbr-preview-shape-sphere"
                onClick={() => setShapeMode('sphere')}
                className={`px-2 py-1 rounded text-[11px] flex items-center gap-1 transition cursor-pointer ${
                  shapeMode === 'sphere' ? 'bg-neutral-700 text-white font-medium' : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                <Circle className="w-3 h-3" />
                {tr('Esfera', 'Sphere')}
              </button>
              <button
                type="button"
                data-testid="pbr-preview-shape-plane"
                onClick={() => setShapeMode('plane')}
                className={`px-2 py-1 rounded text-[11px] flex items-center gap-1 transition cursor-pointer ${
                  shapeMode === 'plane' ? 'bg-neutral-700 text-white font-medium' : 'text-neutral-400 hover:text-neutral-200'
                }`}
              >
                <Box className="w-3 h-3" />
                {tr('Plano', 'Plane')}
              </button>
            </div>
          </div>

          <div className="relative rounded-xl border border-neutral-800 bg-neutral-950 overflow-hidden aspect-square flex items-center justify-center">
            <canvas
              ref={previewCanvasRef}
              width={260}
              height={260}
              data-testid="pbr-joint-preview-canvas"
              onPointerDown={e => {
                e.currentTarget.setPointerCapture(e.pointerId);
                updateLightFromPointer(e);
              }}
              onPointerMove={e => {
                if (e.buttons === 1) updateLightFromPointer(e);
              }}
              className="w-full h-full object-contain cursor-crosshair touch-none"
              title={tr('Arrastra sobre la vista previa para mover la luz 3D', 'Drag over the preview to move the 3D light')}
            />
            <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-neutral-950/80 border border-neutral-800 text-[11px] font-mono text-neutral-300 pointer-events-none">
              {tr(`Luz ${azimuthDeg}° / ${elevationDeg}° · Arrastra para rotar`, `Light ${azimuthDeg}° / ${elevationDeg}° · Drag to rotate`)}
            </span>
          </div>

          <div className="bg-neutral-950/50 border border-neutral-800 rounded-lg p-3 space-y-2.5 text-[11px]">
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <div className="flex justify-between text-neutral-400">
                  <span>Metallic</span>
                  <span className="font-mono text-neutral-200">{Math.round(metallicValue * 100)}%</span>
                </div>
                <RangeSlider
                  min={0}
                  max={1}
                  step={0.01}
                  value={metallicValue}
                  onChange={e => setMetallicValue(parseFloat(e.target.value))}
                  formatValue={v => `${Math.round(v * 100)}%`}
                  size="sm"
                  aria-label="Metallic"
                />
              </label>
              <label className="space-y-1">
                <div className="flex justify-between text-neutral-400">
                  <span>{tr('Intensidad luz', 'Light intensity')}</span>
                  <span className="font-mono text-neutral-200">{Math.round(intensity * 100)}%</span>
                </div>
                <RangeSlider
                  min={0.2}
                  max={2.5}
                  step={0.05}
                  value={intensity}
                  onChange={e => setIntensity(parseFloat(e.target.value))}
                  formatValue={v => `${Math.round(v * 100)}%`}
                  size="sm"
                  aria-label={tr('Intensidad luz', 'Light intensity')}
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <div className="flex justify-between text-neutral-400">
                  <span>{tr('Luz ambiente', 'Ambient light')}</span>
                  <span className="font-mono text-neutral-200">{Math.round(ambient * 100)}%</span>
                </div>
                <RangeSlider
                  min={0}
                  max={0.8}
                  step={0.02}
                  value={ambient}
                  onChange={e => setAmbient(parseFloat(e.target.value))}
                  formatValue={v => `${Math.round(v * 100)}%`}
                  size="sm"
                  aria-label={tr('Luz ambiente', 'Ambient light')}
                />
              </label>
              <div className="flex flex-col justify-end gap-1">
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setNormalConvention('opengl')}
                    className={`flex-1 py-1 rounded border text-[11px] cursor-pointer ${
                      normalConvention === 'opengl'
                        ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/15 text-white'
                        : 'border-neutral-800 text-neutral-400'
                    }`}
                  >
                    OpenGL (Y+)
                  </button>
                  <button
                    type="button"
                    onClick={() => setNormalConvention('directx')}
                    className={`flex-1 py-1 rounded border text-[11px] cursor-pointer ${
                      normalConvention === 'directx'
                        ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/15 text-white'
                        : 'border-neutral-800 text-neutral-400'
                    }`}
                  >
                    DirectX (Y-)
                  </button>
                </div>
              </div>
            </div>
            <label className="flex items-center gap-2 text-neutral-300 cursor-pointer pt-0.5">
              <input
                type="checkbox"
                checked={roughnessIsGlossiness}
                onChange={e => setRoughnessIsGlossiness(e.target.checked)}
                className="accent-[var(--camaleon-accent)] rounded"
              />
              <span>{tr('Interpretar slot Roughness como Glossiness (invertido)', 'Interpret Roughness slot as Glossiness (inverted)')}</span>
            </label>
          </div>
        </div>

        {/* Right: Slot Assignment + Batch Export */}
        <div className="lg:col-span-7 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-neutral-300 mb-1">
                {tr('Nombre base del material', 'Material base name')}
              </label>
              <input
                type="text"
                data-testid="pbr-pack-name-input"
                value={materialName}
                onChange={e => setMaterialName(e.target.value)}
                className="w-full px-3 py-1.5 bg-neutral-800 border border-neutral-700 rounded-lg text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-neutral-300 mb-1">
                {tr('Profundidad de exportación', 'Export bit depth')}
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  data-testid="pbr-export-8bit-btn"
                  onClick={() => setExportBitDepth(8)}
                  className={`py-1.5 px-2 rounded-lg border text-xs cursor-pointer transition ${
                    exportBitDepth === 8
                      ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/15 text-white font-medium'
                      : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                  }`}
                >
                  8-bit PNG
                </button>
                <button
                  type="button"
                  data-testid="pbr-export-16bit-btn"
                  onClick={() => setExportBitDepth(16)}
                  className={`py-1.5 px-2 rounded-lg border text-xs cursor-pointer transition ${
                    exportBitDepth === 16
                      ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/15 text-white font-medium'
                      : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                  }`}
                >
                  16-bit PNG Real
                </button>
              </div>
            </div>
          </div>

          {/* Layer slots */}
          <div className="bg-neutral-950/50 border border-neutral-800 rounded-lg p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-neutral-300 pb-1 border-b border-neutral-800">
              <span className="font-semibold flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
                {tr('Asignación de Capas por Canal PBR', 'Layer Assignment per PBR Channel')}
              </span>
              <span className="text-[11px] text-neutral-500">
                {document.width} × {document.height} px
              </span>
            </div>

            {SLOT_DEFS.map(def => {
              const label = locale === 'en' ? SLOT_LABEL_EN[def.key] : def.label;
              const assignedLayer = layers.find(l => l.id === slots[def.key]);
              const isNative16 = assignedLayer && technicalMapStore.get(assignedLayer.id)?.bitDepth === 16;
              return (
                <div
                  key={def.key}
                  className="grid grid-cols-12 items-center gap-2 text-xs"
                >
                  <label className="col-span-4 flex items-center gap-2 text-neutral-300 cursor-pointer truncate">
                    <input
                      type="checkbox"
                      checked={selectedForExport[def.key] && Boolean(assignedLayer)}
                      disabled={!assignedLayer}
                      onChange={e =>
                        setSelectedForExport(prev => ({ ...prev, [def.key]: e.target.checked }))
                      }
                      className="accent-[var(--camaleon-accent)] rounded"
                    />
                    <span className="truncate" title={label}>
                      {label}
                    </span>
                  </label>

                  <StyledSelect
                    ariaLabel={tr(`Capa asignada para ${def.label}`, `Assigned layer for ${label}`)}
                    testId={`pbr-slot-${def.key}`}
                    size="sm"
                    value={slots[def.key]}
                    onChange={val => setSlots(prev => ({ ...prev, [def.key]: val }))}
                    className="col-span-6 w-full"
                    options={[
                      { value: '', label: tr('(Sin asignar)', '(Unassigned)') },
                      ...candidateLayers.map(l => ({
                        value: l.id,
                        label: `${l.name}${l.technicalMapMeta ? ` [${l.technicalMapMeta.role.toUpperCase()}]` : ''}`,
                      })),
                    ]}
                  />

                  <div className="col-span-2 flex items-center justify-end gap-1">
                    {isNative16 && (
                      <span className="px-1 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[11px] font-mono">
                        16b
                      </span>
                    )}
                    <button
                      type="button"
                      disabled={!assignedLayer || isExporting}
                      onClick={() => void handleDownloadSingleSlot(def.key)}
                      aria-label={tr(`Descargar ${def.suffix}.png`, `Download ${def.suffix}.png`)}
                      title={tr(`Descargar ${def.suffix}.png`, `Download ${def.suffix}.png`)}
                      className="p-1 rounded bg-neutral-800 hover:bg-neutral-700 disabled:opacity-30 text-neutral-200 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Automatic Channel Packing in batch */}
          <div className="bg-neutral-950/50 border border-neutral-800 rounded-lg p-3 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2 text-neutral-200 font-medium cursor-pointer">
                <input
                  type="checkbox"
                  checked={includePacked}
                  onChange={e => setIncludePacked(e.target.checked)}
                  className="accent-[var(--camaleon-accent)] rounded"
                />
                <Sparkles className="w-3.5 h-3.5 text-purple-400" />
                <span>{tr('Generar mapa empaquetado adicional (ORM / RMA)', 'Generate extra packed map (ORM / RMA)')}</span>
              </label>
            </div>
            {includePacked && (
              <div className="grid grid-cols-3 gap-1.5 pt-1">
                {[
                  { id: 'orm' as PackMode, label: 'ORM (Unreal)', sub: 'R:AO G:Rough B:Metal' },
                  { id: 'rma' as PackMode, label: 'RMA', sub: 'R:Rough G:Metal B:AO' },
                  { id: 'none' as PackMode, label: tr('Omitir', 'Skip'), sub: tr('Solo individuales', 'Individual only') },
                ].map(opt => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPackMode(opt.id)}
                    className={`px-2 py-1.5 rounded border text-left transition cursor-pointer ${
                      packMode === opt.id
                        ? 'border-[var(--camaleon-accent)] bg-[var(--camaleon-accent)]/10 text-white'
                        : 'border-neutral-800 bg-neutral-900 text-neutral-400 hover:border-neutral-700'
                    }`}
                  >
                    <div className="text-[11px] font-medium">{opt.label}</div>
                    <div className="text-[11px] opacity-75 truncate">{opt.sub}</div>
                  </button>
                ))}
              </div>
            )}
          </div>

          {exportError && (
            <div className="p-2.5 rounded-lg bg-red-950/60 border border-red-800 text-xs text-red-200">
              {exportError}
            </div>
          )}
          {exportSuccess && (
            <div className="p-2.5 rounded-lg bg-emerald-950/50 border border-emerald-700/60 text-xs text-emerald-200">
              {exportSuccess}
            </div>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between px-5 py-3 border-t border-neutral-800 bg-neutral-950/50">
        <span className="text-[11px] text-neutral-500">
          {tr(
            'Mapas técnicos exportados en espacio numérico lineal (sin sRGB/gAMA/ICC).',
            'Technical maps exported in linear numerical space (no sRGB/gAMA/ICC).'
          )}
        </span>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-medium text-neutral-400 hover:text-white rounded-lg transition cursor-pointer"
          >
            {tr('Cerrar', 'Close')}
          </button>
          <button
            type="button"
            disabled={isExporting}
            data-testid="pbr-export-zip-btn"
            onClick={() => void handleExportZipPack()}
            className="px-4 py-1.5 text-xs font-semibold bg-[var(--camaleon-accent)] hover:brightness-110 disabled:opacity-50 text-[var(--camaleon-accent-contrast)] rounded-lg transition flex items-center gap-1.5 cursor-pointer"
          >
            <FileArchive className="w-4 h-4" />
            {isExporting ? tr('Empaquetando...', 'Packaging...') : tr('Exportar Pack PBR (.zip)', 'Export PBR Pack (.zip)')}
          </button>
        </div>
      </div>
    </DraggableFloatingWindow>
  );
};
