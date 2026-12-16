import { CustomFont, DocumentSettings, Layer, ProjectManifest, SavedSelectionEntry } from '../../types/editor';
import { SurfaceStore } from '../../engine/SurfaceStore';
import { TiledSurface } from '../../engine/TiledSurface';
import { WorkingColorSpace } from '../imageColorManagement';
import type { DecodeColorOptions } from '../decodeColorManagedRgba';
import type { ProjectImportProgressEvent } from '../projectImportProgress';
import { ProjectImportLimits } from '../projectLimits';
import { assertValidImageDimensions } from './binary';

export const CAMALEON_FORMAT_VERSION = '2.0.0';
export const APP_VERSION = '1.0.0';
export const CAMALEON_PROJECT_EXTENSION = '.cami';
export const CAMALEON_PREVIEW_ICON_PATH = 'preview-icon.svg';

export interface Pbr16BitBufferPayload {
  width: number;
  height: number;
  channels: 1 | 4;
  bitDepth: 8 | 16;
  u16: Uint16Array;
}

export interface ProjectBinaryAssets {
  layerRaster?: Map<string, Blob | Uint8Array>;
  layerMask?: Map<string, Blob | Uint8Array>;
  layerSmartFiltersMask?: Map<string, Blob | Uint8Array>;
  smartObjectOrigRaster?: Map<string, { data: Blob | Uint8Array; mime: string; ext: string }>;
  savedSelections?: Map<string, Blob | Uint8Array>;
  pbr16Bit?: Map<string, Uint8Array>;
  thumbnail?: Blob | Uint8Array;
}

export interface LoadedBinaryAssets {
  layerRaster: Map<string, { bytes: Uint8Array; mime: string }>;
  layerMask: Map<string, { bytes: Uint8Array; mime: string }>;
  layerSmartFiltersMask: Map<string, { bytes: Uint8Array; mime: string }>;
  smartObjectOrigRaster: Map<string, { bytes: Uint8Array; mime: string }>;
  savedSelections: Map<string, { bytes: Uint8Array; mime: string }>;
}

const CP16_MAGIC = [0x43, 0x50, 0x31, 0x36]; // "CP16"

export function encodePbrU16Binary(buf: Pbr16BitBufferPayload): Uint8Array {
  const sampleCount = buf.width * buf.height * buf.channels;
  const out = new Uint8Array(16 + sampleCount * 2);
  out[0] = CP16_MAGIC[0];
  out[1] = CP16_MAGIC[1];
  out[2] = CP16_MAGIC[2];
  out[3] = CP16_MAGIC[3];
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(4, buf.width, true);
  view.setUint32(8, buf.height, true);
  out[12] = buf.channels;
  out[13] = buf.bitDepth;
  out[14] = 0;
  out[15] = 0;
  const count = Math.min(sampleCount, buf.u16.length);
  for (let i = 0; i < count; i++) {
    view.setUint16(16 + i * 2, buf.u16[i], true);
  }
  return out;
}

export function decodePbrU16Binary(
  bytes: Uint8Array,
  limits: ProjectImportLimits,
  label: string
): Pbr16BitBufferPayload {
  if (
    bytes.byteLength < 16 ||
    bytes[0] !== CP16_MAGIC[0] ||
    bytes[1] !== CP16_MAGIC[1] ||
    bytes[2] !== CP16_MAGIC[2] ||
    bytes[3] !== CP16_MAGIC[3]
  ) {
    throw new Error(`El recurso técnico 16-bit "${label}" tiene cabecera inválida.`);
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(4, true);
  const height = view.getUint32(8, true);
  const rawChannels = bytes[12];
  const rawBitDepth = bytes[13];
  if (rawChannels !== 1 && rawChannels !== 4) {
    throw new Error(`Cantidad de canales inválida (${rawChannels}) en recurso 16-bit "${label}".`);
  }
  if (rawBitDepth !== 8 && rawBitDepth !== 16) {
    throw new Error(`Profundidad de bits inválida (${rawBitDepth}) en recurso 16-bit "${label}".`);
  }
  assertValidImageDimensions(width, height, limits, label);
  const expectedSamples = width * height * rawChannels;
  const expectedBytes = 16 + expectedSamples * 2;
  if (bytes.byteLength !== expectedBytes) {
    throw new Error(`Longitud corrupta en recurso técnico 16-bit "${label}".`);
  }
  const u16 = new Uint16Array(expectedSamples);
  for (let i = 0; i < expectedSamples; i++) {
    u16[i] = view.getUint16(16 + i * 2, true);
  }
  return {
    width,
    height,
    channels: rawChannels,
    bitDepth: rawBitDepth,
    u16,
  };
}

export type RgbaBytesDecoder = (
  bytes: Uint8Array,
  mimeType: string,
  width: number,
  height: number,
  colorSpaceOrOptions?: WorkingColorSpace | DecodeColorOptions
) => Promise<Uint8ClampedArray>;

export interface ImportProjectOptions {
  limits?: Partial<ProjectImportLimits>;
  rawBinaryAssets?: boolean;
  decodeBytes?: RgbaBytesDecoder;
  onProgress?: (event: ProjectImportProgressEvent) => void;
  lazyHiddenLayers?: boolean;
}

export interface SerializedSavedSelectionPayload {
  id: string;
  name: string;
  width: number;
  height: number;
  createdAt: string;
  imageDataUrl: string;
}

export interface LoadedProject {
  document: DocumentSettings;
  layers: Layer[];
  thumbnailUrl?: string;
  savedSelections?: SerializedSavedSelectionPayload[];
  customFonts?: CustomFont[];
  binaryAssets?: LoadedBinaryAssets;
  pbr16BitBuffers?: Map<string, Pbr16BitBufferPayload>;
}

export type ManifestLayerEntry = ProjectManifest['layers'][number];

export type RgbaDecoder = (
  dataUrl: string,
  width: number,
  height: number,
  colorSpaceOrOptions?: WorkingColorSpace | DecodeColorOptions
) => Promise<Uint8ClampedArray>;

export interface HydratedDeferredLayerPatch {
  layerId: string;
  surfaceId?: string;
  surfaceVersion?: number;
  surfaceWidth?: number;
  surfaceHeight?: number;
  thumbnailUrl?: string;
  contentBounds?: { x: number; y: number; width: number; height: number } | null;
  smartObjectOriginalImageDataUrl?: string;
  maskPatch?: {
    surfaceId: string;
    surfaceVersion: number;
    thumbnailUrl?: string;
    imageDataUrl: string;
  };
  smartFiltersMaskPatch?: {
    surfaceId: string;
    surfaceVersion: number;
    thumbnailUrl?: string;
    imageDataUrl: string;
  };
  pbr16Bit?: Pbr16BitBufferPayload;
  hydratedStore: SurfaceStore;
}

export interface DeferredCamiLayerHydrator {
  hasPending: () => boolean;
  isLayerPending: (layerId: string) => boolean;
  getPendingLayerIds: () => string[];
  hydrateLayer: (layerId: string) => Promise<HydratedDeferredLayerPatch | null>;
  hydrateLayers: (layerIds: readonly string[]) => Promise<HydratedDeferredLayerPatch[]>;
  hydrateAll: () => Promise<HydratedDeferredLayerPatch[]>;
  dispose: () => Promise<void>;
}

export interface PreparedOpenProject {
  document: DocumentSettings;
  layers: Layer[];
  savedSelections: SavedSelectionEntry[];
  customFonts: CustomFont[];
  stagedStore: SurfaceStore;
  selectionSurface: TiledSurface;
  thumbnailUrl?: string;
  pbr16BitBuffers: Map<string, Pbr16BitBufferPayload>;
  deferredHydrator?: DeferredCamiLayerHydrator;
}
