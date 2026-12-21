/**
 * Deterministic generator for Phase 1 golden regression fixtures:
 * - tests/fixtures/golden-scene-v2.cami
 * - tests/fixtures/golden-scene-legacy-v1.cami
 * - tests/fixtures/golden-scene.psd
 * - tests/fixtures/golden-manifest.json
 *
 * Run via: npm run fixtures:golden
 */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { writePsd, type ColorMode } from 'ag-psd';
import { zipSync } from 'fflate';
import { SurfaceStore, encodeRgbaToUncompressedPngDataUrl } from '../src/engine/SurfaceStore';
import { TiledSurface } from '../src/engine/TiledSurface';
import { createDefaultFilterData } from '../src/filters/registry';
import type { DocumentSettings, Layer } from '../src/types/editor';
import { encodeTiledSurfaceBinarySync } from '../src/utils/camiTilesFormat';
import { createDefaultLayerStyles } from '../src/utils/layerStyles';
import { encodePbrU16Binary, exportCamaleonProject } from '../src/utils/projectFile';
import { buildPsdTreeFromCamaleonLayers } from '../src/utils/psdBridge';

const FIXTURES_DIR = path.resolve(process.cwd(), 'tests/fixtures');

function sha256(data: Uint8Array | Uint8ClampedArray | Uint16Array): string {
  const view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return crypto.createHash('sha256').update(view).digest('hex');
}

function buildDeterministicRgba(width: number, height: number, seed: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      out[idx] = (x * 17 + y * 9 + seed * 31) & 0xff;
      out[idx + 1] = (x * 7 + y * 23 + seed * 13) & 0xff;
      out[idx + 2] = (x * 11 + y * 5 + seed * 53) & 0xff;
      out[idx + 3] = x === 0 && y === 0 ? 0 : (180 + ((x + y + seed) % 76)) & 0xff;
    }
  }
  return out;
}

function buildDeterministicMask(width: number, height: number, seed: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      out[y * width + x] = (x * 19 + y * 13 + seed * 29) & 0xff;
    }
  }
  return out;
}

async function generateCamiV2Fixture() {
  const doc: DocumentSettings = {
    id: 'golden_doc_v2',
    name: 'Golden Scene v2',
    mode: 'hybrid',
    width: 16,
    height: 16,
    unit: 'px',
    dpi: 300,
    backgroundColor: 'transparent',
    colorSpace: 'srgb',
    workingProfile: 'srgb',
    blendColorPolicy: 'srgb-companded',
    colorManagementVersion: 1,
  };

  const basePixels = buildDeterministicRgba(16, 16, 1);
  const baseSurface = new TiledSurface('golden_base_surf', 16, 16, [0, 0, 0, 0], 4);
  baseSurface.writeRect(0, 0, 16, 16, basePixels);

  const maskGray = buildDeterministicMask(16, 16, 2);
  const maskSurface = new TiledSurface('golden_mask_surf', 16, 16, [255, 0, 0, 0], 1);
  maskSurface.writeRect(0, 0, 16, 16, maskGray);

  const clipPixels = buildDeterministicRgba(16, 16, 3);
  const clipSurface = new TiledSurface('golden_clip_surf', 16, 16, [0, 0, 0, 0], 4);
  clipSurface.writeRect(0, 0, 16, 16, clipPixels);

  const smartPixels = buildDeterministicRgba(16, 16, 4);
  const smartSurface = new TiledSurface('golden_smart_surf', 16, 16, [0, 0, 0, 0], 4);
  smartSurface.writeRect(0, 0, 16, 16, smartPixels);

  const fmaskGray = buildDeterministicMask(16, 16, 5);
  const fmaskSurface = new TiledSurface('golden_fmask_surf', 16, 16, [255, 0, 0, 0], 1);
  fmaskSurface.writeRect(0, 0, 16, 16, fmaskGray);

  const pbrPreviewPixels = buildDeterministicRgba(8, 8, 6);
  const pbrPreviewSurface = new TiledSurface('golden_pbr_preview', 8, 8, [0, 0, 0, 0], 4);
  pbrPreviewSurface.writeRect(0, 0, 8, 8, pbrPreviewPixels);
  const pbrU16 = new Uint16Array(8 * 8);
  for (let i = 0; i < pbrU16.length; i++) {
    pbrU16[i] = (i * 1021 + 17) & 0xffff;
  }

  const selGray = buildDeterministicMask(16, 16, 7);
  const selSurface = new TiledSurface('golden_sel_surf', 16, 16, [0, 0, 0, 0], 1);
  selSurface.writeRect(0, 0, 16, 16, selGray);

  const styles = createDefaultLayerStyles();
  styles.dropShadow = {
    enabled: true,
    color: '#112233',
    opacity: 75,
    blendMode: 'multiply',
    angle: 120,
    distance: 6,
    spread: 12,
    size: 10,
  };
  styles.stroke = {
    enabled: true,
    size: 2,
    position: 'outside',
    color: '#90de4d',
    opacity: 100,
    blendMode: 'normal',
  };

  const layers: Layer[] = [
    {
      id: 'grp_outer',
      name: 'Arte Principal',
      type: 'group',
      visible: true,
      locked: false,
      opacity: 0.9,
      blendMode: 'normal',
      parentId: null,
      collapsed: false,
      folderColor: '#90de4d',
      x: 0,
      y: 0,
    },
    {
      id: 'layer_raster_base',
      name: 'Base Pintura',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 0.85,
      blendMode: 'multiply',
      parentId: 'grp_outer',
      x: 0,
      y: 0,
      width: 16,
      height: 16,
      surfaceWidth: 16,
      surfaceHeight: 16,
      layerStyles: styles,
      mask: {
        id: 'mask_base_1',
        imageDataUrl: '',
        enabled: true,
        linked: true,
        density: 92,
        feather: 2.5,
        expandContract: 1,
        smooth: 3,
        backgroundValue: 255,
        x: 0,
        y: 0,
        width: 16,
        height: 16,
      },
    },
    {
      id: 'layer_clip_shade',
      name: 'Sombra Recortada',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 0.6,
      blendMode: 'overlay',
      parentId: 'grp_outer',
      clippingMask: true,
      x: 0,
      y: 0,
      width: 16,
      height: 16,
      surfaceWidth: 16,
      surfaceHeight: 16,
    },
    {
      id: 'layer_text_title',
      name: 'Titulo Editable',
      type: 'text',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: 'grp_outer',
      x: 0,
      y: 0,
      width: 16,
      height: 16,
      objects: [
        {
          id: 'txt_1',
          type: 'text',
          x: 2,
          y: 3,
          width: 12,
          height: 8,
          rotation: 0,
          fill: '#90de4d',
          stroke: 'none',
          strokeWidth: 0,
          opacity: 1,
          text: 'Camaleon Golden',
          fontFamily: 'Inter',
          fontSize: 12,
          fontWeight: 'bold',
          textAlign: 'center',
          lineHeight: 1.2,
        },
      ],
    },
    {
      id: 'layer_shape_card',
      name: 'Tarjeta Redondeada',
      type: 'shape',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'screen',
      parentId: null,
      x: 1,
      y: 1,
      width: 14,
      height: 14,
      objects: [
        {
          id: 'shape_rect_1',
          type: 'shape',
          shapeType: 'rect',
          x: 1,
          y: 1,
          width: 14,
          height: 14,
          rotation: 0,
          fill: '#334455',
          stroke: '#90de4d',
          strokeWidth: 1,
          opacity: 1,
          cornerRadii: { nw: 2, ne: 4, se: 6, sw: 8 },
          cornerRadiiLinked: false,
        },
      ],
    },
    {
      id: 'layer_adj_bc',
      name: 'Brillo Contraste',
      type: 'adjustment',
      visible: true,
      locked: false,
      opacity: 0.75,
      blendMode: 'soft-light',
      parentId: null,
      x: 0,
      y: 0,
      adjustmentData: {
        type: 'brightness-contrast',
        brightness: 14,
        contrast: -8,
      },
    },
    {
      id: 'layer_grad_oklab',
      name: 'Degradado OKLab',
      type: 'gradient',
      visible: true,
      locked: false,
      opacity: 0.7,
      blendMode: 'hard-light',
      parentId: null,
      x: 0,
      y: 0,
      gradientData: {
        shape: 'linear',
        mode: 'smooth',
        bandCount: 8,
        bandHardness: 92,
        interpolation: 'oklab',
        dithering: true,
        reverse: false,
        clipToShape: false,
        centerX: 0,
        centerY: 0,
        endX: 16,
        endY: 16,
        angle: 45,
        scale: 100,
        aspectRatio: 1,
        starPoints: 5,
        starInnerRatio: 0.5,
        rectCornerRadius: 10,
        colorStops: [
          { id: 'c0', color: '#102030', position: 0, midpoint: 50 },
          { id: 'c1', color: '#90de4d', position: 100, midpoint: 50 },
        ],
        opacityStops: [
          { id: 'o0', opacity: 100, position: 0 },
          { id: 'o1', opacity: 50, position: 100 },
        ],
      },
    },
    {
      id: 'layer_smart_fx',
      name: 'Objeto Inteligente FX',
      type: 'smart_object',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: null,
      x: 0,
      y: 0,
      width: 16,
      height: 16,
      surfaceWidth: 16,
      surfaceHeight: 16,
      smartObjectData: {
        originalType: 'raster',
        originalWidth: 16,
        originalHeight: 16,
      },
      smartFiltersEnabled: true,
      smartFiltersCollapsed: false,
      smartFilters: [
        {
          id: 'sf_bc_1',
          type: 'brightness-contrast',
          name: 'Ajuste Inteligente',
          data: { type: 'brightness-contrast', brightness: -20, contrast: 15 },
          enabled: true,
          opacity: 0.8,
          blendMode: 'normal',
        },
        {
          id: 'sf_inv_2',
          type: 'invert',
          name: 'Invertir Suave',
          data: { type: 'invert' },
          enabled: false,
          opacity: 0.5,
          blendMode: 'difference',
        },
      ],
      smartFiltersMask: {
        id: 'fmask_smart_1',
        imageDataUrl: '',
        enabled: true,
        linked: true,
        density: 100,
        feather: 0,
        backgroundValue: 255,
        x: 0,
        y: 0,
        width: 16,
        height: 16,
      },
    },
    {
      id: 'layer_pbr_height',
      name: 'Mapa Altura 16b',
      type: 'raster',
      visible: false,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: null,
      x: 0,
      y: 0,
      width: 8,
      height: 8,
      surfaceWidth: 8,
      surfaceHeight: 8,
      technicalMapMeta: {
        role: 'height',
        bitDepth: 16,
        autoUpdate: false,
        isNonColorData: true,
        manuallyEdited: true,
        filterData: createDefaultFilterData('height-map'),
      },
    },
  ];

  const savedSelection = {
    id: 'sel_golden_1',
    name: 'Seleccion Golden',
    width: 16,
    height: 16,
    createdAt: '2026-01-01T00:00:00.000Z',
    imageDataUrl: '',
  };

  const blob = await exportCamaleonProject(
    doc,
    layers,
    undefined,
    [savedSelection],
    undefined,
    {
      layerRaster: new Map([
        ['layer_raster_base', encodeTiledSurfaceBinarySync(baseSurface)],
        ['layer_clip_shade', encodeTiledSurfaceBinarySync(clipSurface)],
        ['layer_smart_fx', encodeTiledSurfaceBinarySync(smartSurface)],
        ['layer_pbr_height', encodeTiledSurfaceBinarySync(pbrPreviewSurface)],
      ]),
      layerMask: new Map([['layer_raster_base', encodeTiledSurfaceBinarySync(maskSurface)]]),
      layerSmartFiltersMask: new Map([
        ['layer_smart_fx', encodeTiledSurfaceBinarySync(fmaskSurface)],
      ]),
      smartObjectOrigRaster: new Map([
        [
          'layer_smart_fx',
          (() => {
            const pngUrl = encodeRgbaToUncompressedPngDataUrl(smartPixels, 16, 16);
            const pngBytes = Buffer.from(pngUrl.split(',')[1], 'base64');
            return {
              data: new Uint8Array(pngBytes),
              mime: 'image/png',
              ext: 'png',
            };
          })(),
        ],
      ]),
      savedSelections: new Map([['sel_golden_1', encodeTiledSurfaceBinarySync(selSurface)]]),
      pbr16Bit: new Map([
        [
          'layer_pbr_height',
          encodePbrU16Binary({
            width: 8,
            height: 8,
            channels: 1,
            bitDepth: 16,
            u16: pbrU16,
          }),
        ],
      ]),
    }
  );

  const bytes = new Uint8Array(await blob.arrayBuffer());
  await fs.writeFile(path.join(FIXTURES_DIR, 'golden-scene-v2.cami'), bytes);

  return {
    file: 'golden-scene-v2.cami',
    formatVersion: '2.0.0',
    layerCount: layers.length,
    digests: {
      layer_raster_base_rgba: sha256(basePixels),
      layer_raster_base_mask_gray: sha256(maskGray),
      layer_clip_shade_rgba: sha256(clipPixels),
      layer_smart_fx_rgba: sha256(smartPixels),
      layer_smart_fx_fmask_gray: sha256(fmaskGray),
      layer_pbr_height_preview_rgba: sha256(pbrPreviewPixels),
      layer_pbr_height_u16: sha256(pbrU16),
      sel_golden_1_gray: sha256(selGray),
    },
  };
}

async function generateCamiLegacyV1Fixture() {
  const legacyPixels = buildDeterministicRgba(8, 8, 9);
  const legacySurface = new TiledSurface('legacy_surf', 8, 8, [0, 0, 0, 0], 4);
  legacySurface.writeRect(0, 0, 8, 8, legacyPixels);
  const ctilBytes = encodeTiledSurfaceBinarySync(legacySurface);

  const legacyMaskGray = buildDeterministicMask(8, 8, 10);
  const legacyMaskSurface = new TiledSurface('legacy_mask', 8, 8, [255, 0, 0, 0], 1);
  legacyMaskSurface.writeRect(0, 0, 8, 8, legacyMaskGray);
  const maskCtilBytes = encodeTiledSurfaceBinarySync(legacyMaskSurface);

  const v1Manifest = {
    version: '1.0',
    camaleonVersion: '0.9.0',
    created: '2025-05-01T00:00:00.000Z',
    modified: '2025-05-01T00:00:00.000Z',
    document: {
      id: 'legacy_doc_v1',
      name: 'Legacy Project v1',
      mode: 'hybrid',
      width: 8,
      height: 8,
      unit: 'px',
      backgroundColor: 'transparent',
      colorSpace: 'srgb',
    },
    layers: [
      {
        id: 'legacy_layer_1',
        name: 'Fondo V1',
        type: 'raster',
        width: 8,
        height: 8,
        surfaceWidth: 8,
        surfaceHeight: 8,
        rasterFile: 'layers/layer_legacy_layer_1.tiles',
        maskFile: 'layers/mask_legacy_layer_1.tiles',
        mask: {
          id: 'legacy_mask_1',
          width: 8,
          height: 8,
        },
      },
    ],
  };

  const encoder = new TextEncoder();
  const archive = zipSync({
    'manifest.json': [encoder.encode(JSON.stringify(v1Manifest, null, 2)), { level: 6 }],
    'layers/layer_legacy_layer_1.tiles': [ctilBytes, { level: 0 }],
    'layers/mask_legacy_layer_1.tiles': [maskCtilBytes, { level: 0 }],
  });

  await fs.writeFile(path.join(FIXTURES_DIR, 'golden-scene-legacy-v1.cami'), archive);

  return {
    file: 'golden-scene-legacy-v1.cami',
    sourceVersion: '1.0',
    digests: {
      legacy_layer_1_rgba: sha256(legacyPixels),
      legacy_layer_1_mask_gray: sha256(legacyMaskGray),
    },
  };
}

async function generatePsdFixture() {
  const store = new SurfaceStore();
  const baseSurf = store.create('psd_base_surf', 16, 16, [0, 0, 0, 0], 4);
  const basePixels = new Uint8ClampedArray(16 * 16 * 4);
  for (let y = 3; y < 13; y++) {
    for (let x = 2; x < 12; x++) {
      const idx = (y * 16 + x) * 4;
      basePixels[idx] = 220;
      basePixels[idx + 1] = 90 + (x * 7) % 80;
      basePixels[idx + 2] = 40 + (y * 5) % 90;
      basePixels[idx + 3] = 255;
    }
  }
  baseSurf.loadFromFullRgba(basePixels);

  const maskSurf = store.create('psd_mask_surf', 16, 16, [255, 0, 0, 0], 1);
  const maskGray = buildDeterministicMask(16, 16, 11);
  maskSurf.writeRect(0, 0, 16, 16, maskGray);

  const layers: Layer[] = [
    {
      id: 'psd_child',
      name: 'Pintura Multiply',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 0.75,
      blendMode: 'multiply',
      parentId: 'psd_grp',
      x: 0,
      y: 0,
      width: 16,
      height: 16,
      rotation: 0,
      surfaceId: 'psd_base_surf',
      surfaceVersion: baseSurf.version,
      mask: {
        id: 'psd_m1',
        imageDataUrl: '',
        surfaceId: 'psd_mask_surf',
        surfaceVersion: maskSurf.version,
        enabled: true,
        linked: true,
        density: 100,
        feather: 0,
        backgroundValue: 255,
        x: 0,
        y: 0,
        width: 16,
        height: 16,
      },
    },
    {
      id: 'psd_grp',
      name: 'Carpeta Golden PSD',
      type: 'group',
      visible: true,
      locked: false,
      opacity: 0.85,
      blendMode: 'normal',
      parentId: null,
      collapsed: false,
      x: 0,
      y: 0,
    },
  ];

  const psdChildren = await buildPsdTreeFromCamaleonLayers(layers, store, async () => null);
  const psdBuffer = writePsd({
    width: 16,
    height: 16,
    channels: 4,
    bitsPerChannel: 8,
    colorMode: 3 as ColorMode,
    children: psdChildren,
    imageResources: {
      resolutionInfo: {
        horizontalResolution: 300,
        horizontalResolutionUnit: 'PPI',
        widthUnit: 'Inches',
        verticalResolution: 300,
        verticalResolutionUnit: 'PPI',
        heightUnit: 'Inches',
      },
    },
  });

  await fs.writeFile(path.join(FIXTURES_DIR, 'golden-scene.psd'), new Uint8Array(psdBuffer));

  // Tight bounds crop (x: 2..11 -> w=10, y: 3..12 -> h=10)
  const tight = new Uint8ClampedArray(10 * 10 * 4);
  for (let y = 0; y < 10; y++) {
    for (let x = 0; x < 10; x++) {
      const srcIdx = ((y + 3) * 16 + (x + 2)) * 4;
      const dstIdx = (y * 10 + x) * 4;
      tight[dstIdx] = basePixels[srcIdx];
      tight[dstIdx + 1] = basePixels[srcIdx + 1];
      tight[dstIdx + 2] = basePixels[srcIdx + 2];
      tight[dstIdx + 3] = basePixels[srcIdx + 3];
    }
  }

  return {
    file: 'golden-scene.psd',
    width: 16,
    height: 16,
    dpi: 300,
    tightBounds: { x: 2, y: 3, width: 10, height: 10 },
    digests: {
      psd_child_tight_rgba: sha256(tight),
      psd_child_mask_gray: sha256(maskGray),
    },
  };
}

async function main() {
  await fs.mkdir(FIXTURES_DIR, { recursive: true });
  if (process.argv[2] === '--missing-only') {
    const keys = process.argv.slice(3);
    if (keys.includes('camiV2')) await generateCamiV2Fixture();
    if (keys.includes('camiV1')) await generateCamiLegacyV1Fixture();
    if (keys.includes('psd')) await generatePsdFixture();
    return;
  }
  const camiV2 = await generateCamiV2Fixture();
  const camiV1 = await generateCamiLegacyV1Fixture();
  const psd = await generatePsdFixture();

  const manifest = {
    schemaVersion: 1,
    fixtures: {
      camiV2,
      camiV1,
      psd,
    },
  };

  await fs.writeFile(
    path.join(FIXTURES_DIR, 'golden-manifest.json'),
    JSON.stringify(manifest, null, 2) + '\n',
    'utf-8'
  );
  console.log('Generated golden fixtures in tests/fixtures/');
}

main().catch(err => {
  console.error(err);
  process.exit(1);
});
