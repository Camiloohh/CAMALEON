import test from 'node:test';
import assert from 'node:assert/strict';
import { writePsd } from 'ag-psd';
import type { ColorMode } from 'ag-psd';
import { SurfaceStore } from '../engine/SurfaceStore';
import { Layer } from '../types/editor';
import {
  buildPsdMaskRgbaFromGray,
  buildPsdTreeFromCamaleonLayers,
  camaleonBlendModeToPsd,
  extractMaskGrayFromPsdRgba,
  parsePsdBufferToProject,
  psdBlendModeToCamaleon,
  trimRgbaToTightBounds,
} from './psdBridge';

test('blend mode mappings round-trip between Photoshop and Camaleon', () => {
  assert.equal(psdBlendModeToCamaleon('multiply'), 'multiply');
  assert.equal(psdBlendModeToCamaleon('color dodge'), 'color-dodge');
  assert.equal(psdBlendModeToCamaleon('pass through'), 'normal');
  assert.equal(camaleonBlendModeToPsd('hard-light'), 'hard light');
  assert.equal(camaleonBlendModeToPsd('normal', true), 'pass through');
});

test('1-channel mask gray extraction & expansion preserves exact values', () => {
  const gray = new Uint8ClampedArray([0, 64, 180, 255]);
  const rgba = buildPsdMaskRgbaFromGray(gray, 2, 2);
  assert.equal(rgba.width, 2);
  assert.equal(rgba.height, 2);
  assert.equal(rgba.data[4], 64);
  assert.equal(rgba.data[7], 255);
  const back = extractMaskGrayFromPsdRgba(rgba.data as Uint8ClampedArray, 2, 2);
  assert.deepEqual(Array.from(back), [0, 64, 180, 255]);
});

test('trimRgbaToTightBounds trims transparent margins around painted pixels', () => {
  const rgba = new Uint8ClampedArray(6 * 6 * 4);
  // Paint pixel at (2,3) and (4,4)
  rgba[(3 * 6 + 2) * 4 + 3] = 255;
  rgba[(3 * 6 + 2) * 4] = 200;
  rgba[(4 * 6 + 4) * 4 + 3] = 128;
  rgba[(4 * 6 + 4) * 4 + 1] = 90;

  const trimmed = trimRgbaToTightBounds(rgba, 6, 6);
  assert.ok(trimmed);
  assert.equal(trimmed.left, 2);
  assert.equal(trimmed.top, 3);
  assert.equal(trimmed.width, 3);
  assert.equal(trimmed.height, 2);
  assert.equal(trimmed.data[0], 200);
  assert.equal(trimmed.data[3], 255);
});

test('PSD export -> import round-trip preserves groups, blend modes, opacity, pixels, and R8 mask', async () => {
  const store = new SurfaceStore();
  const baseSurf = store.create('surf_base', 16, 16, [0, 0, 0, 0], 4);
  const basePixels = new Uint8ClampedArray(16 * 16 * 4);
  for (let y = 4; y < 12; y++) {
    for (let x = 3; x < 10; x++) {
      const idx = (y * 16 + x) * 4;
      basePixels[idx] = 240;
      basePixels[idx + 1] = 80;
      basePixels[idx + 2] = 40;
      basePixels[idx + 3] = 255;
    }
  }
  baseSurf.loadFromFullRgba(basePixels);

  const maskSurf = store.create('surf_mask_1', 16, 16, [255, 0, 0, 0], 1);
  const grayMask = new Uint8ClampedArray(16 * 16);
  grayMask.fill(255);
  grayMask[5 * 16 + 5] = 42;
  maskSurf.writeRect(0, 0, 16, 16, grayMask);

  const layers: Layer[] = [
    {
      id: 'layer_child',
      name: 'Pintura Roja',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 0.75,
      blendMode: 'multiply',
      parentId: 'grp_1',
      x: 0,
      y: 0,
      width: 16,
      height: 16,
      rotation: 0,
      surfaceId: 'surf_base',
      surfaceVersion: baseSurf.version,
      mask: {
        id: 'm1',
        imageDataUrl: '',
        surfaceId: 'surf_mask_1',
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
      id: 'grp_1',
      name: 'Carpeta Arte',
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
  assert.equal(psdChildren.length, 1);
  assert.equal(psdChildren[0].name, 'Carpeta Arte');
  assert.equal(psdChildren[0].children?.length, 1);
  assert.equal(psdChildren[0].children?.[0].name, 'Pintura Roja');
  assert.equal(psdChildren[0].children?.[0].left, 3);
  assert.equal(psdChildren[0].children?.[0].top, 4);

  const buffer = writePsd({
    width: 16,
    height: 16,
    channels: 4,
    bitsPerChannel: 8,
    colorMode: 3 as ColorMode, // ColorMode.RGB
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

  const parsed = await parsePsdBufferToProject(buffer, 'proyecto_cliente.psd', {
    renderThumbnails: false,
  });

  assert.equal(parsed.document.name, 'proyecto_cliente');
  assert.equal(parsed.document.width, 16);
  assert.equal(parsed.document.height, 16);
  assert.equal(parsed.document.dpi, 300);
  assert.equal(parsed.layers.length, 2);

  const child = parsed.layers.find(l => l.name === 'Pintura Roja');
  const group = parsed.layers.find(l => l.name === 'Carpeta Arte');
  assert.ok(child);
  assert.ok(group);
  assert.equal(group.type, 'group');
  assert.equal(child.parentId, group.id);
  assert.equal(child.blendMode, 'multiply');
  assert.ok(Math.abs(child.opacity - 0.75) < 0.02);
  assert.equal(child.x, 3);
  assert.equal(child.y, 4);
  assert.equal(child.width, 7);
  assert.equal(child.height, 8);

  const restoredChildSurf = parsed.stagedStore.get(child.surfaceId!);
  assert.ok(restoredChildSurf);
  const px = restoredChildSurf.readRect(0, 0, 1, 1);
  assert.equal(px[0], 240);
  assert.equal(px[1], 80);
  assert.equal(px[2], 40);
  assert.equal(px[3], 255);

  assert.ok(child.mask);
  const restoredMaskSurf = parsed.stagedStore.get(child.mask.surfaceId!);
  assert.ok(restoredMaskSurf);
  assert.equal(restoredMaskSurf.channels, 1);
  const mPixel = restoredMaskSurf.readGrayRect(5, 5, 1, 1);
  assert.equal(mPixel[0], 42);
});

test('PSD export -> import round-trip preserves clippingMask and layerStyles effects', async () => {
  const { createDefaultLayerStyles } = await import('./layerStyles');
  const store = new SurfaceStore();
  const baseSurf = store.create('surf_b', 8, 8, [255, 255, 255, 255], 4);
  const clipSurf = store.create('surf_c', 8, 8, [255, 0, 0, 255], 4);

  const styles = createDefaultLayerStyles();
  styles.dropShadow = {
    enabled: true,
    color: '#112233',
    opacity: 80,
    blendMode: 'multiply',
    angle: 135,
    distance: 14,
    spread: 10,
    size: 20,
  };
  styles.stroke = {
    enabled: true,
    size: 5,
    position: 'outside',
    color: '#90de4d',
    opacity: 90,
    blendMode: 'normal',
  };

  const layers: Layer[] = [
    {
      id: 'base',
      name: 'Base',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      parentId: null,
      x: 0,
      y: 0,
      width: 8,
      height: 8,
      rotation: 0,
      surfaceId: 'surf_b',
      surfaceVersion: baseSurf.version,
      layerStyles: styles,
    },
    {
      id: 'clipped',
      name: 'Sombra Recortada',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'overlay',
      parentId: null,
      clippingMask: true,
      x: 0,
      y: 0,
      width: 8,
      height: 8,
      rotation: 0,
      surfaceId: 'surf_c',
      surfaceVersion: clipSurf.version,
    },
  ];

  const psdChildren = await buildPsdTreeFromCamaleonLayers(layers, store, async () => null);
  assert.equal(psdChildren[0].effects?.dropShadow?.[0].color && true, true);
  assert.equal(psdChildren[1].clipping, true);

  const buffer = writePsd({
    width: 8,
    height: 8,
    channels: 4,
    bitsPerChannel: 8,
    colorMode: 3 as ColorMode,
    children: psdChildren,
  });

  const parsed = await parsePsdBufferToProject(buffer, 'fx_clip.psd', { renderThumbnails: false });
  const parsedBase = parsed.layers.find(l => l.name === 'Base');
  const parsedClipped = parsed.layers.find(l => l.name === 'Sombra Recortada');
  assert.ok(parsedBase?.layerStyles);
  assert.equal(parsedBase.layerStyles.dropShadow.enabled, true);
  assert.equal(parsedBase.layerStyles.dropShadow.color, '#112233');
  assert.equal(parsedBase.layerStyles.dropShadow.distance, 14);
  assert.equal(parsedBase.layerStyles.dropShadow.size, 20);
  assert.equal(parsedBase.layerStyles.stroke.enabled, true);
  assert.equal(parsedBase.layerStyles.stroke.color, '#90de4d');
  assert.equal(parsedBase.layerStyles.stroke.size, 5);
  assert.equal(parsedBase.layerStyles.stroke.position, 'outside');
  assert.equal(parsedClipped?.clippingMask, true);
});

test('PSD export -> import round-trip preserves editable text layers (TySh metadata)', async () => {
  const store = new SurfaceStore();
  const layers: Layer[] = [
    {
      id: 'layer_txt',
      name: 'Titular Editable',
      type: 'text',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 400,
      height: 200,
      objects: [
        {
          id: 'txt_obj_1',
          type: 'text',
          x: 24,
          y: 32,
          width: 240,
          height: 60,
          rotation: 0,
          stroke: 'none',
          strokeWidth: 0,
          opacity: 1,
          text: 'Hola Camaleon',
          fontFamily: "'Montserrat', sans-serif",
          fontSize: 36,
          fontWeight: 'bold',
          fill: '#90de4d',
          textAlign: 'center',
          lineHeight: 1.25,
        },
      ],
    },
  ];

  const psdChildren = await buildPsdTreeFromCamaleonLayers(layers, store, async () => null);
  assert.equal(psdChildren.length, 1);
  assert.ok(psdChildren[0].text);
  assert.equal(psdChildren[0].text?.text, 'Hola Camaleon');

  const buffer = writePsd({
    width: 400,
    height: 200,
    channels: 4,
    bitsPerChannel: 8,
    colorMode: 3 as ColorMode,
    children: psdChildren,
  });

  const parsed = await parsePsdBufferToProject(buffer, 'tipo_editable.psd', {
    renderThumbnails: false,
  });
  const textLayer = parsed.layers.find(l => l.name === 'Titular Editable');
  assert.ok(textLayer);
  assert.equal(textLayer.type, 'text');
  assert.ok(textLayer.objects && textLayer.objects.length === 1);
  assert.equal(textLayer.objects[0].type, 'text');
  assert.equal(textLayer.objects[0].text, 'Hola Camaleon');
  assert.equal(textLayer.objects[0].fontSize, 36);
  assert.equal(textLayer.objects[0].fontWeight, 'bold');
  assert.equal(textLayer.objects[0].fill, '#90de4d');
  assert.equal(textLayer.objects[0].textAlign, 'center');
});

test('CMYK PSD import converts planar CMYK channels to readable RGB layers without error', async () => {
  const rgba = new Uint8ClampedArray(8 * 8 * 4);
  for (let i = 0; i < 64; i++) {
    rgba[i * 4] = 200;
    rgba[i * 4 + 1] = 100;
    rgba[i * 4 + 2] = 40;
    rgba[i * 4 + 3] = 255;
  }

  const cmykBuffer = writePsd({
    width: 8,
    height: 8,
    channels: 5,
    bitsPerChannel: 8,
    colorMode: 4 as ColorMode, // CMYK
    children: [
      {
        name: 'Impresion CMYK',
        left: 0,
        top: 0,
        right: 8,
        bottom: 8,
        imageData: { width: 8, height: 8, data: rgba },
      },
    ],
  });

  const parsed = await parsePsdBufferToProject(cmykBuffer, 'folleto_cmyk.psd', {
    renderThumbnails: false,
  });
  assert.equal(parsed.layers.length, 1);
  assert.ok(parsed.detectedProfileName.includes('CMYK'));
  const surf = parsed.stagedStore.get(parsed.layers[0].surfaceId!);
  assert.ok(surf);
  const px = surf.readRect(0, 0, 1, 1);
  assert.ok(px[3] === 255);
  assert.ok(px[0] > 150 && px[2] < 90);
});


test('16-bit masks and float masks preserve midtones instead of clipping to white', () => {
  const pixels = new Uint16Array([0, 0, 0, 65535, 32768, 0, 0, 65535, 65535, 0, 0, 65535]);
  assert.deepEqual([...extractMaskGrayFromPsdRgba(pixels, 3, 1)], [0, 128, 255]);
  assert.equal(extractMaskGrayFromPsdRgba(new Float32Array([0.25, 0, 0, 1]), 1, 1)[0], 64);
});

test('NEOBOT opens from real Photoshop layers, including masked adjustments and device links', async () => {
  const { readFile } = await import('node:fs/promises');
  const { lookupCube, applyCubePixel } = await import('./colorManagement/lookupCube');
  const bytes = await readFile('public/examples/NEOBOT.psd');
  const { layers, document } = await parsePsdBufferToProject(bytes.buffer, 'NEOBOT.psd', {
    renderThumbnails: false,
  });
  assert.equal(document.width / document.height, 16 / 9);
  assert.equal(layers.length, 31);
  assert.equal(layers.filter(l => l.mask).length, 17);
  assert.equal(layers.filter(l => l.passThrough).length, 2);
  assert.equal(layers.filter(l => l.type === 'adjustment').length, 17);
  const group = layers.find(l => l.name === 'Grupo 1')!;
  assert.equal(layers.filter(l => l.parentId === group.id).length, 5);
  const objects = layers.filter(l => l.type === 'smart_object');
  assert.equal(objects.length, 8);
  assert.equal(new Set(objects.map(l => l.smartObjectData?.sourceId)).size, 6);
  assert.ok(objects.every(l => l.smartObjectData?.originalImageDataUrl?.startsWith('data:image/')));
  const lookups = layers.filter(l => l.name.startsWith('Consulta de colores'));
  assert.equal(lookups.length, 3);
  for (const layer of lookups) {
    assert.equal(layer.parentId, group.id);
    const adj = layer.adjustmentData;
    assert.ok(adj?.type === 'curves');
    const cube = lookupCube(adj);
    assert.ok(cube);
    const pixel = new Uint8ClampedArray([64, 128, 192, 187]);
    applyCubePixel(cube, pixel, 0);
    assert.notDeepEqual([...pixel], [64, 128, 192, 187]);
    assert.equal(pixel[3], 187);
  }
  assert.deepEqual(layers.find(l => l.name === 'Brillo/contraste 1')?.adjustmentData, {
    type: 'brightness-contrast',
    brightness: 3,
    contrast: 70,
  });
});

test('flattened RGB16 PSD preserves native samples and generates a scaled preview', async () => {
  // RGB, one pixel, empty resources and layer blocks, uncompressed planar RGB16.
  const bytes = new Uint8Array(46);
  bytes.set([56, 66, 80, 83, 0, 1]);
  const view = new DataView(bytes.buffer);
  view.setUint16(12, 3);
  view.setUint32(14, 1);
  view.setUint32(18, 1);
  view.setUint16(22, 16);
  view.setUint16(24, 3);
  view.setUint16(40, 16500);
  view.setUint16(42, 32768);
  view.setUint16(44, 65535);
  const parsed = await parsePsdBufferToProject(bytes.buffer, 'rgb16.psd', { renderThumbnails: false });
  assert.equal(parsed.document.bitDepth, 16);
  const surface = parsed.stagedStore.get(parsed.layers[0].surfaceId!)!;
  assert.deepEqual([...surface.readFullRgba()], [64, 128, 255, 255]);
  assert.deepEqual(Array.from(surface.precision!.tiles.get(0)!), [16500, 32768, 65535, 65535]);
});

test('pass-through mixes the completed group once with premultiplied alpha and mask', async () => {
  const { mixGroup } = await import('../engine/passThrough');
  const bg = new Uint8ClampedArray([0,0,0,255, 255,0,0,0, 1,2,3,255]);
  mixGroup(bg, new Uint8ClampedArray([0,0,255,255, 0,255,0,255, 8,9,10,255]), 0.5,
    new Uint8ClampedArray([255,128,0]));
  assert.deepEqual([...bg], [0,0,128,255, 0,255,0,64, 1,2,3,255]);
  const hdr = new Float32Array([2,0,0,1]);
  mixGroup(hdr, new Float32Array([4,1,0,1]), 0.25);
  assert.deepEqual([...hdr], [2.5,0.25,0,1]);
});

test('pass-through children blend over the backdrop before group opacity', async () => {
  const { renderLinear } = await import('../engine/linearComposite');
  const doc = { width: 1, height: 1, colorSpace: 'srgb', backgroundColor: 'transparent' } as import('../types/editor').DocumentSettings;
  const base = { visible: true, locked: false, x: 0, y: 0, opacity: 1, blendMode: 'normal' } as const;
  const fill = (id: string, color: string, parentId: string | null): Layer => ({
    ...base, id, name: id, type: 'adjustment', parentId, adjustmentData: { type: 'color-fill', color },
  });
  const group: Layer = { ...base, name: 'g', id: 'g', type: 'group', passThrough: true, opacity: 0.5 };
  const layers = [fill('bg', '#000000', null), fill('r', '#ff0000', 'g'), fill('b', '#0000ff', 'g'), group];
  const store = new SurfaceStore();
  assert.deepEqual([...await renderLinear(doc, layers, store)], [0, 0, 0.5, 1]);
  layers[1].visible = false;
  layers[2].blendMode = 'multiply';
  assert.deepEqual([...await renderLinear(doc, layers, store)], [0, 0, 0, 1]);
});

test('PSD round trip embeds a shared raster source once and retains both placements', async () => {
  const objects = ['a', 'b'].map((id, x): Layer => ({
    id, name: id, type: 'smart_object', visible: true, locked: false, opacity: 1, blendMode: 'normal',
    x, y: 0, width: 1, height: 1, smartObjectData: {
      originalType: 'raster', originalWidth: 1, originalHeight: 1, sourceId: 'shared',
      originalImageDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
    },
  }));
  const linkedFiles: NonNullable<import('ag-psd').Psd['linkedFiles']> = [];
  const children = await buildPsdTreeFromCamaleonLayers(objects, new SurfaceStore(), async l => ({
    left: l.x, top: 0, width: 1, height: 1, data: new Uint8ClampedArray([0, 0, 0, 255]),
  }), linkedFiles);
  assert.equal(linkedFiles.length, 1);
  const buffer = writePsd({ width: 2, height: 1, children, linkedFiles });
  const { layers } = await parsePsdBufferToProject(buffer, 'linked.psd', { renderThumbnails: false });
  assert.deepEqual(layers.map(l => l.x), [0, 1]);
  for (const l of layers) {
    assert.equal(l.type, 'smart_object');
    assert.equal(l.smartObjectData?.sourceId, linkedFiles[0].id);
    assert.equal(l.smartObjectData?.originalImageDataUrl, objects[0].smartObjectData?.originalImageDataUrl);
  }
});
