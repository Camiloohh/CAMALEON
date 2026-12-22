import { readFileSync } from 'node:fs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { exportCamaleonProject, importCamaleonProject } from './projectFile';
import { CustomFont, DocumentSettings, Layer } from '../types/editor';

test('exportCamaleonProject and importCamaleonProject preserve document and layers', async () => {
  const doc: DocumentSettings = {
    id: 'test_doc_1',
    name: 'Test Project',
    mode: 'hybrid',
    width: 1200,
    height: 800,
    unit: 'px',
    dpi: 300,
    backgroundColor: '#ffffff',
    colorSpace: 'srgb',
  };

  const layers: Layer[] = [
    {
      id: 'l1',
      name: 'Capa Fondo',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      imageDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    },
    {
      id: 'g1',
      name: 'Grupo Elementos',
      type: 'group',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      collapsed: true,
      passThrough: true,
    },
    {
      id: 'l2',
      name: 'Capa Vector',
      type: 'vector',
      visible: true,
      locked: false,
      opacity: 0.85,
      blendMode: 'multiply',
      x: 10,
      y: 20,
      parentId: 'g1',
      mask: {
        id: 'mask_l2',
        imageDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
        enabled: true,
        linked: false,
        density: 75,
        feather: 12,
        backgroundValue: 255,
        x: 5,
        y: 10,
        width: 1200,
        height: 800,
        rotation: 0,
      },
      objects: [
        {
          id: 'v1',
          type: 'shape',
          shapeType: 'rect',
          x: 50,
          y: 50,
          width: 100,
          height: 100,
          rotation: 45,
          fill: '#90de4d',
          stroke: '#000000',
          strokeWidth: 2,
          opacity: 1,
        },
      ],
    },
  ];

  const blob = await exportCamaleonProject(doc, layers);
  assert.ok(blob.size > 0, 'Blob should have non-zero size');

  const loaded = await importCamaleonProject(blob);
  assert.equal(loaded.document.name, 'Test Project');
  assert.equal(loaded.document.width, 1200);
  assert.equal(loaded.document.height, 800);
  assert.equal(loaded.document.dpi, 300);
  assert.equal(loaded.layers.length, 3);

  // Verify group layer
  assert.equal(loaded.layers[1].name, 'Grupo Elementos');
  assert.equal(loaded.layers[1].type, 'group');
  assert.equal(loaded.layers[1].collapsed, true);
  assert.equal(loaded.layers[1].passThrough, true);

  // Verify child layer & its mask
  assert.equal(loaded.layers[2].parentId, 'g1');
  assert.equal(loaded.layers[2].name, 'Capa Vector');
  assert.equal(loaded.layers[2].blendMode, 'multiply');
  assert.ok(loaded.layers[2].mask, 'Restored layer should preserve mask');
  assert.equal(loaded.layers[2].mask?.linked, false);
  assert.equal(loaded.layers[2].mask?.density, 75);
  assert.equal(loaded.layers[2].mask?.feather, 12);
  assert.equal(loaded.layers[2].mask?.x, 5);
  assert.equal(loaded.layers[2].mask?.y, 10);
  assert.ok(loaded.layers[2].mask?.imageDataUrl.startsWith('data:image/png;base64,'));

  // Verify embedded .cami preview icon SVG with Camaleon green (#90de4d)
  const JSZip = (await import('jszip')).default;
  const zip = await JSZip.loadAsync(blob);
  const manifest = JSON.parse(await zip.file('manifest.json')!.async('text'));
  assert.equal(manifest.previewIcon, 'preview-icon.svg');
  const iconSvg = await zip.file('preview-icon.svg')?.async('text');
  const icon = readFileSync('public/icon.svg', 'utf8');
  assert.equal(iconSvg?.slice(iconSvg.indexOf('<g ')), icon.slice(icon.indexOf('<g ')));
  assert.ok(iconSvg && iconSvg.includes('#90de4d') && iconSvg.includes('<path'), 'Embedded preview-icon.svg should contain Camaleon green SVG paths');
});

test('exportCamaleonProject and importCamaleonProject preserve svgDataUrl and smartObjectData (raster & vector)', async () => {
  const { importCamaleonProject: importProj, exportCamaleonProject: exportProj } = await import('./projectFile');
  const doc: DocumentSettings = {
    id: 'doc_so_svg',
    name: 'Smart and SVG',
    mode: 'hybrid',
    width: 600,
    height: 400,
    unit: 'px',
    dpi: 72,
    backgroundColor: 'transparent',
    colorSpace: 'srgb',
  };

  const samplePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const sampleSvg =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" fill="#90de4d"/></svg>');
  const sampleOrigSvg =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" fill="#ff00aa"/></svg>');

  const layers: Layer[] = [
    {
      id: 'svg_layer',
      name: 'SVG Importado',
      type: 'vector',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 50,
      y: 40,
      width: 100,
      height: 100,
      svgDataUrl: sampleSvg,
      objects: [],
    },
    {
      id: 'so_raster',
      name: 'Foto (Objeto Inteligente)',
      type: 'smart_object',
      visible: true,
      locked: false,
      opacity: 0.9,
      blendMode: 'screen',
      x: 10,
      y: 20,
      width: 600,
      height: 400,
      imageDataUrl: samplePng,
      contentBounds: { x: 10, y: 10, width: 200, height: 150 },
      smartObjectData: {
        originalType: 'raster',
        originalObjects: [],
        originalImageDataUrl: samplePng,
        sourceId: 'shared-image',
        originalWidth: 600,
        originalHeight: 400,
      },
    },
    {
      id: 'so_vector_svg',
      name: 'Icono (Objeto Inteligente)',
      type: 'smart_object',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 120,
      y: 80,
      width: 80,
      height: 80,
      svgDataUrl: sampleOrigSvg,
      objects: [],
      smartObjectData: {
        originalType: 'vector',
        originalObjects: [
          {
            id: 'vo_1',
            type: 'shape',
            shapeType: 'rect',
            x: 0,
            y: 0,
            width: 80,
            height: 80,
            rotation: 0,
            fill: '#ff00aa',
            stroke: 'none',
            strokeWidth: 0,
            opacity: 1,
          },
        ],
        originalSvgDataUrl: sampleOrigSvg,
        originalWidth: 80,
        originalHeight: 80,
      },
    },
  ];

  const blob = await exportProj(doc, layers);
  const loaded = await importProj(blob);

  assert.equal(loaded.layers.length, 3);

  const restoredSvgLayer = loaded.layers[0];
  assert.equal(restoredSvgLayer.svgDataUrl, sampleSvg);

  const restoredRasterSo = loaded.layers[1];
  assert.equal(restoredRasterSo.type, 'smart_object');
  assert.equal(restoredRasterSo.imageDataUrl, samplePng);
  assert.deepEqual(restoredRasterSo.contentBounds, { x: 10, y: 10, width: 200, height: 150 });
  assert.equal(restoredRasterSo.smartObjectData?.originalType, 'raster');
  assert.equal(restoredRasterSo.smartObjectData?.originalImageDataUrl, samplePng);
  assert.equal(restoredRasterSo.smartObjectData?.sourceId, 'shared-image');
  assert.equal(restoredRasterSo.smartObjectData?.originalWidth, 600);
  assert.equal(restoredRasterSo.smartObjectData?.originalHeight, 400);

  const restoredVectorSo = loaded.layers[2];
  assert.equal(restoredVectorSo.type, 'smart_object');
  assert.equal(restoredVectorSo.svgDataUrl, sampleOrigSvg);
  assert.equal(restoredVectorSo.smartObjectData?.originalType, 'vector');
  assert.equal(restoredVectorSo.smartObjectData?.originalSvgDataUrl, sampleOrigSvg);
  assert.equal(restoredVectorSo.smartObjectData?.originalObjects?.length, 1);
  assert.equal(restoredVectorSo.smartObjectData?.originalObjects?.[0].fill, '#ff00aa');
});

test('prepareOpenCamaleonProject hydrates raster smart objects cleanly and NEVER mutates live SurfaceStore when a later decode fails', async () => {
  const { prepareOpenCamaleonProject } = await import('./projectFile');
  const { SurfaceStore } = await import('../engine/SurfaceStore');

  // Set up an active live document SurfaceStore with painted pixels
  const liveStore = new SurfaceStore();
  const activeSurf = liveStore.create('surf_existing_layer', 4, 4, [0, 0, 0, 0]);
  const existingRgba = new Uint8ClampedArray(4 * 4 * 4);
  existingRgba[0] = 144;
  existingRgba[1] = 222;
  existingRgba[2] = 77;
  existingRgba[3] = 255;
  activeSurf.loadFromFullRgba(existingRgba);

  const samplePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  const doc: DocumentSettings = {
    id: 'doc_fail_test',
    name: 'Incoming Project',
    mode: 'hybrid',
    width: 4,
    height: 4,
    unit: 'px',
    dpi: 72,
    backgroundColor: '#ffffff',
    colorSpace: 'srgb',
  };

  const incomingLayers: Layer[] = [
    {
      id: 'incoming_so_1',
      name: 'SO Layer 1',
      type: 'smart_object',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 4,
      height: 4,
      imageDataUrl: samplePng,
      smartObjectData: {
        originalType: 'raster',
        originalObjects: [],
        originalImageDataUrl: samplePng,
        originalWidth: 4,
        originalHeight: 4,
      },
    },
    {
      id: 'incoming_layer_2_corrupt',
      name: 'Corrupt Layer 2',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 4,
      height: 4,
      imageDataUrl: samplePng,
    },
  ];

  const blob = await exportCamaleonProject(doc, incomingLayers);

  // Case A: 2nd layer fails during decode -> liveStore must remain 100% untouched!
  let decodeCalls = 0;
  await assert.rejects(
    () =>
      prepareOpenCamaleonProject(
        blob,
        async (_url, w, h) => {
          decodeCalls++;
          if (decodeCalls === 2) {
            throw new Error('Decoded PNG corrupted');
          }
          const buf = new Uint8ClampedArray(w * h * 4);
          buf[3] = 255;
          return buf;
        },
        '__selection_mask__'
      ),
    /Decoded PNG corrupted/
  );

  assert.equal(liveStore.has('surf_existing_layer'), true, 'Existing surface must remain in liveStore after failed open');
  assert.equal(liveStore.has('surf_incoming_so_1'), false, 'Partially staged incoming surface must not leak into liveStore');
  const readBack = liveStore.get('surf_existing_layer')!.readRect(0, 0, 1, 1);
  assert.deepEqual(Array.from(readBack), [144, 222, 77, 255]);

  // Case B: Valid decode -> stagedStore hydrates raster smart_object and atomic commit succeeds
  const prepared = await prepareOpenCamaleonProject(
    blob,
    async (_url, w, h) => {
      const buf = new Uint8ClampedArray(w * h * 4);
      buf[0] = 255;
      buf[3] = 255;
      return buf;
    },
    '__selection_mask__'
  );

  const direct = await importCamaleonProject(blob);
  assert.equal(direct.customFonts, undefined);
  assert.deepEqual(prepared.customFonts, []);
  assert.equal(direct.thumbnailUrl, undefined);
  assert.equal(prepared.thumbnailUrl, undefined);
  assert.equal(prepared.layers[0].type, 'smart_object');
  assert.equal(prepared.layers[0].surfaceId, 'surf_incoming_so_1');
  assert.ok(prepared.layers[0].contentBounds);
  assert.equal(prepared.stagedStore.has('surf_incoming_so_1'), true);

  liveStore.replaceAllFrom(prepared.stagedStore);
  assert.equal(liveStore.has('surf_existing_layer'), false);
  assert.equal(liveStore.has('surf_incoming_so_1'), true);
  assert.equal(liveStore.has('__selection_mask__'), true);
});

test('exportCamaleonProject and prepareOpenCamaleonProject preserve bundled customFonts and native 4K surfaceWidth/surfaceHeight separately from canvas transform', async () => {
  const { prepareOpenCamaleonProject } = await import('./projectFile');
  const doc: DocumentSettings = {
    id: 'doc_4k_font',
    name: '4K Photo & Font',
    mode: 'hybrid',
    width: 1920,
    height: 1080,
    unit: 'px',
    dpi: 300,
    backgroundColor: 'transparent',
    colorSpace: 'srgb',
  };

  const samplePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  const layers: Layer[] = [
    {
      id: 'photo_4k',
      name: 'Foto 4K',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 144,
      y: 81,
      width: 1632,
      height: 918,
      surfaceWidth: 3840,
      surfaceHeight: 2160,
      imageDataUrl: samplePng,
    },
  ];

  const customFonts: CustomFont[] = [
    {
      id: 'font_abc',
      name: 'Brand Sans',
      format: 'woff2',
      fileName: 'BrandSans.woff2',
      fileSize: 64,
      dataUrl: 'data:font/woff2;base64,d09GMgABAAAAAA==',
      dateAdded: 1700000000000,
    },
  ];

  const blob = await exportCamaleonProject(doc, layers, samplePng, undefined, customFonts);
  const loaded = await importCamaleonProject(blob);
  assert.equal(loaded.thumbnailUrl, samplePng);

  const decodedDims: Array<{ w: number; h: number }> = [];
  const prepared = await prepareOpenCamaleonProject(
    blob,
    async (_url, w, h) => {
      decodedDims.push({ w, h });
      const buf = new Uint8ClampedArray(w * h * 4);
      buf[0] = 200;
      buf[3] = 255;
      return buf;
    },
    '__sel__'
  );

  // Decoded buffer MUST use native 3840x2160 resolution, while layer display transform remains 1632x918!
  assert.deepEqual(decodedDims, [{ w: 3840, h: 2160 }]);
  assert.equal(prepared.layers[0].width, 1632);
  assert.equal(prepared.layers[0].height, 918);
  assert.equal(prepared.layers[0].surfaceWidth, 3840);
  assert.equal(prepared.layers[0].surfaceHeight, 2160);
  const restoredSurf = prepared.stagedStore.get(prepared.layers[0].surfaceId!)!;
  assert.equal(restoredSurf.width, 3840);
  assert.equal(restoredSurf.height, 2160);

  assert.equal(prepared.thumbnailUrl, loaded.thumbnailUrl);
  assert.deepEqual(prepared.customFonts, loaded.customFonts);
  // Bundled custom fonts must be restored cleanly
  assert.equal(prepared.customFonts.length, 1);
  assert.equal(prepared.customFonts[0].name, 'Brand Sans');
  assert.equal(prepared.customFonts[0].format, 'woff2');
  assert.equal(prepared.customFonts[0].dataUrl, 'data:font/woff2;base64,d09GMgABAAAAAA==');
});

test('importCamaleonProject enforces archive size, entry count, uncompressed limits, and ZIP path traversal checks', async () => {
  const JSZip = (await import('jszip')).default;
  const { importCamaleonProject: importProj } = await import('./projectFile');

  const validDoc: DocumentSettings = {
    id: 'sec_doc',
    name: 'Sec Test',
    mode: 'hybrid',
    width: 100,
    height: 100,
    unit: 'px',
    dpi: 72,
    backgroundColor: '#ffffff',
    colorSpace: 'srgb',
  };

  // 1. Archive size limit
  const bigBlob = new Blob([new Uint8Array(2048)], { type: 'application/zip' });
  await assert.rejects(
    () => importProj(bigBlob, { limits: { maxArchiveBytes: 512 } }),
    /tamaño máximo/i
  );

  // 2. Entry count limit
  const manyEntriesZip = new JSZip();
  manyEntriesZip.file(
    'manifest.json',
    JSON.stringify({ version: '1.0.0', document: validDoc, layers: [] })
  );
  for (let i = 0; i < 12; i++) {
    manyEntriesZip.file(`extra/f_${i}.txt`, 'x');
  }
  const manyBlob = await manyEntriesZip.generateAsync({ type: 'blob' });
  await assert.rejects(
    () => importProj(manyBlob, { limits: { maxEntryCount: 5 } }),
    /demasiadas entradas/i
  );

  // 3. Uncompressed bomb size limit
  const bombZip = new JSZip();
  bombZip.file(
    'manifest.json',
    JSON.stringify({ version: '1.0.0', document: validDoc, layers: [] })
  );
  bombZip.file('layers/huge.txt', 'A'.repeat(20000));
  const bombBlob = await bombZip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
  await assert.rejects(
    () => importProj(bombBlob, { limits: { maxUncompressedBytes: 4096 } }),
    /descomprimid/i
  );

  // 4. Path traversal inside ZIP entry name
  const travZip = new JSZip();
  travZip.file('../evil.txt', 'bad');
  travZip.file(
    'manifest.json',
    JSON.stringify({ version: '1.0.0', document: validDoc, layers: [] })
  );
  const travBlob = await travZip.generateAsync({ type: 'blob' });
  await assert.rejects(() => importProj(travBlob), /Ruta de recurso/i);
});

test('importCamaleonProject enforces manifest validity, group depth/cycles, spoofed image header dimensions, and SVG sanitization', async () => {
  const JSZip = (await import('jszip')).default;
  const { importCamaleonProject: importProj } = await import('./projectFile');

  const validDoc: DocumentSettings = {
    id: 'val_doc',
    name: 'Validation Doc',
    mode: 'hybrid',
    width: 400,
    height: 300,
    unit: 'px',
    dpi: 72,
    backgroundColor: '#ffffff',
    colorSpace: 'srgb',
  };

  // 1. Excessive group nesting depth (> 32)
  const deepLayers: any[] = [];
  for (let i = 0; i < 35; i++) {
    deepLayers.push({
      id: `grp_${i}`,
      name: `Grupo ${i}`,
      type: 'group',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      parentId: i === 0 ? null : `grp_${i - 1}`,
    });
  }
  const deepZip = new JSZip();
  deepZip.file(
    'manifest.json',
    JSON.stringify({ version: '1.0.0', document: validDoc, layers: deepLayers })
  );
  const deepBlob = await deepZip.generateAsync({ type: 'blob' });
  await assert.rejects(() => importProj(deepBlob), /profundidad de carpetas/i);

  // 2. Group circular parentId cycle
  const cycleLayers = [
    {
      id: 'gA',
      name: 'A',
      type: 'group',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      parentId: 'gB',
    },
    {
      id: 'gB',
      name: 'B',
      type: 'group',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      parentId: 'gA',
    },
  ];
  const cycleZip = new JSZip();
  cycleZip.file(
    'manifest.json',
    JSON.stringify({ version: '1.0.0', document: validDoc, layers: cycleLayers })
  );
  const cycleBlob = await cycleZip.generateAsync({ type: 'blob' });
  await assert.rejects(() => importProj(cycleBlob), /circular/i);

  // 3. Spoofed PNG header claiming 25000x25000px even though manifest claims 100x100px
  const fakePng = new Uint8Array(24);
  fakePng.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  // IHDR length & tag
  fakePng.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
  // width = 25000, height = 25000 big-endian
  new DataView(fakePng.buffer).setUint32(16, 25000, false);
  new DataView(fakePng.buffer).setUint32(20, 25000, false);

  const imgBombZip = new JSZip();
  imgBombZip.file(
    'manifest.json',
    JSON.stringify({
      version: '1.0.0',
      document: validDoc,
      layers: [
        {
          id: 'l_bomb',
          name: 'Bomb Layer',
          type: 'raster',
          visible: true,
          locked: false,
          opacity: 1,
          blendMode: 'normal',
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          rasterFile: 'layers/l_bomb.png',
        },
      ],
    })
  );
  imgBombZip.file('layers/l_bomb.png', fakePng);
  const imgBombBlob = await imgBombZip.generateAsync({ type: 'blob' });
  await assert.rejects(() => importProj(imgBombBlob), /dimensiones.*exceden/i);

  // 4. Disguised non-image payload in rasterFile
  const badRasterZip = new JSZip();
  badRasterZip.file(
    'manifest.json',
    JSON.stringify({
      version: '1.0.0',
      document: validDoc,
      layers: [
        {
          id: 'l_fake',
          name: 'Fake Layer',
          type: 'raster',
          visible: true,
          locked: false,
          opacity: 1,
          blendMode: 'normal',
          x: 0,
          y: 0,
          width: 10,
          height: 10,
          rasterFile: 'layers/l_fake.png',
        },
      ],
    })
  );
  badRasterZip.file('layers/l_fake.png', '<script>alert(1)</script>');
  const badRasterBlob = await badRasterZip.generateAsync({ type: 'blob' });
  await assert.rejects(() => importProj(badRasterBlob), /imagen PNG, JPEG o WebP válida/i);

  // 5. Embedded malicious SVG file inside .cami gets sanitized cleanly on load
  const taintedSvgZip = new JSZip();
  taintedSvgZip.file(
    'manifest.json',
    JSON.stringify({
      version: '1.0.0',
      document: validDoc,
      layers: [
        {
          id: 'l_svg',
          name: 'SVG Tainted',
          type: 'vector',
          visible: true,
          locked: false,
          opacity: 1,
          blendMode: 'normal',
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          svgFile: 'layers/svg_l_svg.svg',
        },
      ],
    })
  );
  taintedSvgZip.file(
    'layers/svg_l_svg.svg',
    '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>evil()</script><circle cx="20" cy="20" r="10" fill="#90de4d"/></svg>'
  );
  const taintedSvgBlob = await taintedSvgZip.generateAsync({ type: 'blob' });
  const loadedClean = await importProj(taintedSvgBlob);
  const decodedSvg = decodeURIComponent(
    (loadedClean.layers[0].svgDataUrl || '').replace('data:image/svg+xml;utf8,', '')
  );
  assert.doesNotMatch(decodedSvg, /<script|onload=/i);
  assert.match(decodedSvg, /<circle cx="20" cy="20" r="10" fill="#90de4d"\/>/);
});

test('importCamaleonProject and exportCamaleonProject normalize application/octet-stream font MIMEs while rejecting unsafe payloads', async () => {
  const JSZip = (await import('jszip')).default;
  const { normalizeFontDataUrlMime, normalizeFontMimeType } = await import('./fonts');
  const { exportCamaleonProject: exportProj, importCamaleonProject: importProj } = await import('./projectFile');

  // 1. Helpers normalize generic binary MIME prefixes
  assert.equal(normalizeFontMimeType('application/octet-stream', 'truetype', 'MiFuente.ttf'), 'font/ttf');
  assert.equal(normalizeFontMimeType('binary/octet-stream', 'opentype', 'MiFuente.otf'), 'font/otf');
  assert.equal(
    normalizeFontDataUrlMime('data:application/octet-stream;base64,AAEAAA==', 'truetype', 'MiFuente.ttf'),
    'data:font/ttf;base64,AAEAAA=='
  );

  const doc: DocumentSettings = {
    id: 'font_mime_doc',
    name: 'Proyecto Con Fuente',
    mode: 'hybrid',
    width: 800,
    height: 600,
    unit: 'px',
    dpi: 72,
    backgroundColor: 'transparent',
    colorSpace: 'srgb',
  };

  // 2. Exporting a custom font whose stored dataUrl had application/octet-stream writes canonical font/ttf
  const octetFont: CustomFont = {
    id: 'font_octet_1',
    name: 'MiFuente',
    format: 'truetype',
    fileName: 'MiFuente.ttf',
    fileSize: 16,
    dataUrl: 'data:application/octet-stream;base64,AAEAAAALAIAAAwAwT1MvMg==',
    dateAdded: 1700000001000,
  };
  const exportedBlob = await exportProj(doc, [], undefined, undefined, [octetFont]);
  const exportedZip = await JSZip.loadAsync(exportedBlob);
  const exportedManifest = JSON.parse(await exportedZip.file('manifest.json')!.async('text'));
  assert.equal(exportedManifest.customFonts[0].mimeType, 'font/ttf');

  // 3. Opening an existing .cami file that already recorded mimeType: "application/octet-stream" succeeds cleanly
  const legacyZip = new JSZip();
  legacyZip.file(
    'manifest.json',
    JSON.stringify({
      version: '1.0.0',
      document: doc,
      layers: [],
      customFonts: [
        {
          id: 'font_legacy_octet',
          name: 'Fuente Legacy',
          format: 'truetype',
          fileName: 'FuenteLegacy.ttf',
          fileSize: 16,
          dateAdded: 1700000002000,
          fontFile: 'fonts/font_font_legacy_octet.ttf',
          mimeType: 'application/octet-stream',
        },
        {
          id: 'font_legacy_otf',
          name: 'Fuente OTF Param',
          format: 'opentype',
          fileName: 'FuenteOTF.otf',
          fileSize: 16,
          dateAdded: 1700000003000,
          fontFile: 'fonts/font_font_legacy_otf.otf',
          mimeType: 'binary/octet-stream; charset=binary',
        },
      ],
    })
  );
  legacyZip.file('fonts/font_font_legacy_octet.ttf', new Uint8Array([0x00, 0x01, 0x00, 0x00, 0x00, 0x0f]));
  legacyZip.file('fonts/font_font_legacy_otf.otf', new Uint8Array([0x4f, 0x54, 0x54, 0x4f, 0x00, 0x0c]));

  const legacyBlob = await legacyZip.generateAsync({ type: 'blob' });
  const loadedLegacy = await importProj(legacyBlob);
  assert.equal(loadedLegacy.customFonts?.length, 2);
  assert.ok(loadedLegacy.customFonts![0].dataUrl.startsWith('data:font/ttf;base64,'));
  assert.ok(loadedLegacy.customFonts![1].dataUrl.startsWith('data:font/otf;base64,'));

  // 4. Disallowed MIME type (text/html) and disguised HTML payload inside font file are still rejected
  const unsafeMimeZip = new JSZip();
  unsafeMimeZip.file(
    'manifest.json',
    JSON.stringify({
      version: '1.0.0',
      document: doc,
      layers: [],
      customFonts: [
        {
          id: 'font_evil_mime',
          name: 'Evil',
          format: 'truetype',
          fileName: 'evil.ttf',
          fileSize: 10,
          dateAdded: 1700000004000,
          fontFile: 'fonts/evil.ttf',
          mimeType: 'text/html',
        },
      ],
    })
  );
  unsafeMimeZip.file('fonts/evil.ttf', new Uint8Array([0x00, 0x01, 0x00, 0x00]));
  const unsafeMimeBlob = await unsafeMimeZip.generateAsync({ type: 'blob' });
  await assert.rejects(() => importProj(unsafeMimeBlob), /Tipo MIME de fuente no permitido/i);

  const disguisedZip = new JSZip();
  disguisedZip.file(
    'manifest.json',
    JSON.stringify({
      version: '1.0.0',
      document: doc,
      layers: [],
      customFonts: [
        {
          id: 'font_evil_payload',
          name: 'Disguised',
          format: 'truetype',
          fileName: 'disguised.ttf',
          fileSize: 32,
          dateAdded: 1700000005000,
          fontFile: 'fonts/disguised.ttf',
          mimeType: 'application/octet-stream',
        },
      ],
    })
  );
  disguisedZip.file('fonts/disguised.ttf', '<script>alert(1)</script>');
  const disguisedBlob = await disguisedZip.generateAsync({ type: 'blob' });
  await assert.rejects(() => importProj(disguisedBlob), /marcado no permitido/i);
});

test('exportCamaleonProject and importCamaleonProject preserve gradient layers and geometry', async () => {
  const { createDefaultGradientData } = await import('./gradientEngine');
  const doc: DocumentSettings = {
    id: 'grad_doc_1',
    name: 'Gradient Roundtrip',
    mode: 'hybrid',
    width: 1000,
    height: 800,
    unit: 'px',
    dpi: 72,
    backgroundColor: 'transparent',
    colorSpace: 'srgb',
  };

  const gradData = {
    ...createDefaultGradientData(1000, 800),
    shape: 'star' as const,
    mode: 'bands' as const,
    bandCount: 6,
    bandHardness: 80,
    starPoints: 7,
    starInnerRatio: 0.38,
    clipToShape: true,
    interpolation: 'oklab' as const,
  };

  const layers: Layer[] = [
    {
      id: 'grad_layer_1',
      name: 'Degradado Estrella',
      type: 'gradient',
      visible: true,
      locked: false,
      opacity: 0.9,
      blendMode: 'screen',
      x: 0,
      y: 0,
      width: 1000,
      height: 800,
      gradientData: gradData,
    },
  ];

  const blob = await exportCamaleonProject(doc, layers);
  const loaded = await importCamaleonProject(blob);
  assert.equal(loaded.layers.length, 1);
  assert.equal(loaded.layers[0].type, 'gradient');
  assert.equal(loaded.layers[0].gradientData?.shape, 'star');
  assert.equal(loaded.layers[0].gradientData?.mode, 'bands');
  assert.equal(loaded.layers[0].gradientData?.bandCount, 6);
  assert.equal(loaded.layers[0].gradientData?.starPoints, 7);
  assert.equal(loaded.layers[0].gradientData?.clipToShape, true);
  assert.equal(loaded.layers[0].gradientData?.colorStops.length, 2);
});

test('exportCamaleonProject and importCamaleonProject preserve Stage 1 Smart Filters including Liquify field', async () => {
  const { createDefaultFilterData } = await import('../filters/registry');
  const { applyLiquifyBrushDab, createLiquifyField, encodeLiquifyFieldToBase64, sampleLiquifyDisplacement, decodeLiquifyFieldFromBase64 } = await import('../filters/liquifyField');

  const doc: DocumentSettings = {
    id: 'stage1_filters_doc',
    name: 'Stage 1 Filters',
    mode: 'hybrid',
    width: 1200,
    height: 800,
    unit: 'px',
    dpi: 72,
    backgroundColor: 'transparent',
    colorSpace: 'srgb',
  };

  const field = createLiquifyField(64, 48, 256);
  applyLiquifyBrushDab(field, {
    tool: 'push',
    docX: 600,
    docY: 400,
    deltaX: 30,
    deltaY: -15,
    docWidth: 1200,
    docHeight: 800,
    brushSizePx: 140,
    strength01: 0.9,
    hardness01: 0.5,
    speed01: 0.8,
  });
  const encoded = encodeLiquifyFieldToBase64(field);

  const samplePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  const layers: Layer[] = [
    {
      id: 'so_stage1',
      name: 'Retrato (Objeto Inteligente)',
      type: 'smart_object',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 1200,
      height: 800,
      imageDataUrl: samplePng,
      smartObjectData: {
        originalType: 'raster',
        originalObjects: [],
        originalImageDataUrl: samplePng,
        originalWidth: 1200,
        originalHeight: 800,
      },
      smartFiltersEnabled: true,
      smartFilters: [
        {
          id: 'sf_gb',
          type: 'gaussian-blur',
          version: 1,
          name: 'Desenfoque gaussiano',
          enabled: true,
          opacity: 0.85,
          blendMode: 'normal',
          data: { ...createDefaultFilterData('gaussian-blur'), radius: 18 } as any,
        },
        {
          id: 'sf_mb',
          type: 'motion-blur',
          version: 1,
          name: 'Desenfoque de movimiento',
          enabled: true,
          opacity: 1,
          blendMode: 'screen',
          data: {
            ...createDefaultFilterData('motion-blur'),
            mode: 'radial',
            distance: 42,
            centerX: 0.35,
            centerY: 0.65,
          } as any,
        },
        {
          id: 'sf_liq',
          type: 'liquify',
          version: 1,
          name: 'Licuar',
          enabled: true,
          opacity: 1,
          blendMode: 'normal',
          data: {
            ...createDefaultFilterData('liquify'),
            gridWidth: field.gridWidth,
            gridHeight: field.gridHeight,
            maxDisplacementPx: field.maxDisplacementPx,
            meshIntensity: 88,
            encodedFieldBase64: encoded.encodedFieldBase64,
          } as any,
        },
      ],
    },
  ];

  const blob = await exportCamaleonProject(doc, layers);
  const loaded = await importCamaleonProject(blob);
  const restored = loaded.layers[0];
  assert.equal(restored.smartFilters?.length, 3);
  assert.equal(restored.smartFilters?.[0]?.data.type, 'gaussian-blur');
  assert.equal((restored.smartFilters?.[0]?.data as any)?.radius, 18);
  assert.equal(restored.smartFilters?.[1]?.data.type, 'motion-blur');
  assert.equal((restored.smartFilters?.[1]?.data as any)?.centerX, 0.35);
  assert.equal(restored.smartFilters?.[2]?.data.type, 'liquify');
  const liqData = restored.smartFilters?.[2].data as any;
  assert.equal(liqData.meshIntensity, 88);
  assert.ok(liqData.encodedFieldBase64);

  const restoredField = decodeLiquifyFieldFromBase64(
    liqData.gridWidth,
    liqData.gridHeight,
    liqData.maxDisplacementPx,
    liqData.encodedFieldBase64
  );
  const origSample = sampleLiquifyDisplacement(field, 0.5, 0.5);
  const restoredSample = sampleLiquifyDisplacement(restoredField, 0.5, 0.5);
  assert.ok(Math.abs(origSample.dx - restoredSample.dx) < 0.05);
  assert.ok(Math.abs(origSample.dy - restoredSample.dy) < 0.05);
});

test('exportCamaleonProject and importCamaleonProject preserve Stage 2 technicalMapMeta and exact 16-bit pbr/<id>.u16 precision', async () => {
  const { encodePbrU16Binary } = await import('./projectFile');
  const { createDefaultFilterData } = await import('../filters/registry');

  const doc: DocumentSettings = {
    id: 'stage2_pbr_doc',
    name: 'Stage 2 PBR Roundtrip',
    mode: 'hybrid',
    width: 16,
    height: 16,
    unit: 'px',
    dpi: 300,
    backgroundColor: 'transparent',
    colorSpace: 'srgb',
  };

  const samplePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  const u16Samples = new Uint16Array(16 * 16);
  for (let i = 0; i < u16Samples.length; i++) {
    u16Samples[i] = 1024 + i * 241; // exact non-8-bit multiples
  }

  const layers: Layer[] = [
    {
      id: 'src_photo',
      name: 'Piedra Base',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 16,
      height: 16,
      imageDataUrl: samplePng,
    },
    {
      id: 'tech_height_16',
      name: 'Altura 16b [Height Map]',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 16,
      height: 16,
      surfaceWidth: 16,
      surfaceHeight: 16,
      imageDataUrl: samplePng,
      technicalMapMeta: {
        role: 'height',
        sourceLayerId: 'src_photo',
        autoUpdate: true,
        manuallyEdited: false,
        bitDepth: 16,
        isNonColorData: true,
        filterData: {
          ...(createDefaultFilterData('height-map') as any),
          type: 'height-map',
          sourceLayerId: 'src_photo',
          bitDepth: 16,
          contrast: 22,
        },
      },
    },
  ];

  const binaryPbr = new Map<string, Uint8Array>();
  binaryPbr.set(
    'tech_height_16',
    encodePbrU16Binary({
      width: 16,
      height: 16,
      channels: 1,
      bitDepth: 16,
      u16: u16Samples,
    })
  );

  const blob = await exportCamaleonProject(doc, layers, undefined, undefined, undefined, { pbr16Bit: binaryPbr });
  const loaded = await importCamaleonProject(blob);

  assert.equal(loaded.layers.length, 2);
  const restoredTech = loaded.layers[1];
  assert.ok(restoredTech.technicalMapMeta);
  assert.equal(restoredTech.technicalMapMeta.role, 'height');
  assert.equal(restoredTech.technicalMapMeta.sourceLayerId, 'src_photo');
  assert.equal(restoredTech.technicalMapMeta.bitDepth, 16);
  assert.equal(restoredTech.technicalMapMeta.isNonColorData, true);
  assert.equal((restoredTech.technicalMapMeta.filterData as any).contrast, 22);

  const restoredPbr = loaded.pbr16BitBuffers?.get('tech_height_16');
  assert.ok(restoredPbr, 'Restored .cami must include decoded 16-bit PBR payload');
  assert.equal(restoredPbr?.width, 16);
  assert.equal(restoredPbr?.height, 16);
  assert.equal(restoredPbr?.channels, 1);
  assert.equal(restoredPbr?.bitDepth, 16);
  assert.deepEqual(Array.from(restoredPbr!.u16), Array.from(u16Samples));
});

test('exportCamaleonProject and importCamaleonProject preserve Stage 1.5 Special Effect layers and Creative Smart Filters', async () => {
  const { createDefaultFilterData } = await import('../filters/registry');

  const doc: DocumentSettings = {
    id: 'stage15_doc',
    name: 'Stage 1.5 Creative Roundtrip',
    mode: 'hybrid',
    width: 1280,
    height: 720,
    unit: 'px',
    dpi: 72,
    backgroundColor: '#090b10',
    colorSpace: 'srgb',
  };

  const samplePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  const flareData = {
    ...(createDefaultFilterData('lens-flare') as any),
    centerX: 0.72,
    centerY: 0.24,
    intensity: 145,
    anamorphicStrength: 95,
  };
  const glassData = {
    ...(createDefaultFilterData('glassmorphism') as any),
    blurRadius: 28,
    refraction: 62,
    tintColor: '#90de4d',
    tintOpacity: 24,
  };
  const bokehData = {
    ...(createDefaultFilterData('bokeh-blur') as any),
    apertureShape: 'star',
    radius: 22,
    highlightBoost: 185,
  };
  const duotoneData = {
    ...(createDefaultFilterData('duotone-tritone') as any),
    mode: 'tritone',
    interpolation: 'oklab',
    midtoneColor: '#90de4d',
  };

  const layers: Layer[] = [
    {
      id: 'photo_smart_15',
      name: 'Retrato Cine',
      type: 'smart_object',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 1280,
      height: 720,
      imageDataUrl: samplePng,
      smartObjectData: {
        originalType: 'raster',
        originalObjects: [],
        originalImageDataUrl: samplePng,
        originalWidth: 1280,
        originalHeight: 720,
      },
      smartFiltersEnabled: true,
      smartFilters: [
        {
          id: 'sf_bokeh',
          type: 'bokeh-blur',
          version: 1,
          name: 'Desenfoque Bokeh / Lente',
          enabled: true,
          opacity: 1,
          blendMode: 'normal',
          data: bokehData,
        },
        {
          id: 'sf_duotone',
          type: 'duotone-tritone',
          version: 1,
          name: 'Duotono / Tritono',
          enabled: true,
          opacity: 0.85,
          blendMode: 'normal',
          data: duotoneData,
        },
      ],
    },
    {
      id: 'special_glass_1',
      name: 'Tarjeta Cristal (Glassmorphism)',
      type: 'smart_object',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 1280,
      height: 720,
      objects: [
        {
          id: 'glass_rect_1',
          type: 'shape',
          shapeType: 'rect',
          x: 340,
          y: 210,
          width: 600,
          height: 300,
          rotation: 0,
          fill: '#ffffff',
          stroke: 'none',
          strokeWidth: 0,
          opacity: 1,
        },
      ],
      smartObjectData: {
        originalType: 'vector',
        originalObjects: [
          {
            id: 'glass_rect_1',
            type: 'shape',
            shapeType: 'rect',
            x: 340,
            y: 210,
            width: 600,
            height: 300,
            rotation: 0,
            fill: '#ffffff',
            stroke: 'none',
            strokeWidth: 0,
            opacity: 1,
          },
        ],
        originalWidth: 1280,
        originalHeight: 720,
      },
      smartFiltersEnabled: true,
      smartFilters: [
        {
          id: 'sf_glass',
          type: 'glassmorphism',
          version: 1,
          name: 'Glassmorphism',
          enabled: true,
          opacity: 1,
          blendMode: 'normal',
          data: glassData,
        },
      ],
      specialEffectMeta: {
        kind: 'glassmorphism',
        data: glassData,
      },
    },
    {
      id: 'special_flare_1',
      name: 'Destello Óptico (Lens Flare)',
      type: 'smart_object',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'screen',
      x: 0,
      y: 0,
      width: 1280,
      height: 720,
      smartObjectData: {
        originalType: 'raster',
        originalObjects: [],
        originalWidth: 1280,
        originalHeight: 720,
      },
      smartFiltersEnabled: true,
      smartFilters: [
        {
          id: 'sf_flare',
          type: 'lens-flare',
          version: 1,
          name: 'Lens Flare',
          enabled: true,
          opacity: 1,
          blendMode: 'normal',
          data: flareData,
        },
      ],
      specialEffectMeta: {
        kind: 'lens-flare',
        data: flareData,
      },
    },
  ];

  const blob = await exportCamaleonProject(doc, layers);
  const loaded = await importCamaleonProject(blob);

  assert.equal(loaded.layers.length, 3);
  const rPhoto = loaded.layers[0];
  assert.equal(rPhoto.smartFilters?.length, 2);
  assert.equal((rPhoto.smartFilters?.[0]?.data as any)?.apertureShape, 'star');
  assert.equal((rPhoto.smartFilters?.[1]?.data as any)?.midtoneColor, '#90de4d');

  const rGlass = loaded.layers[1];
  assert.equal(rGlass.specialEffectMeta?.kind, 'glassmorphism');
  assert.equal((rGlass.specialEffectMeta?.data as any)?.refraction, 62);
  assert.equal((rGlass.smartFilters?.[0]?.data as any)?.tintColor, '#90de4d');

  const rFlare = loaded.layers[2];
  assert.equal(rFlare.blendMode, 'screen');
  assert.equal(rFlare.specialEffectMeta?.kind, 'lens-flare');
  assert.equal((rFlare.specialEffectMeta?.data as any)?.centerX, 0.72);
  assert.equal((rFlare.smartFilters?.[0]?.data as any)?.anamorphicStrength, 95);
});

test('importCamaleonProject and prepareOpenCamaleonProject emit ordered monotonic onProgress events for visual log and percentage tracking', async () => {
  const { prepareOpenCamaleonProject } = await import('./projectFile');
  const doc: DocumentSettings = {
    id: 'progress_doc',
    name: 'Progress Test',
    mode: 'hybrid',
    width: 16,
    height: 16,
    unit: 'px',
    dpi: 72,
    backgroundColor: '#ffffff',
    colorSpace: 'srgb',
  };
  const samplePng =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const layers: Layer[] = [
    {
      id: 'p_layer_1',
      name: 'Capa 1',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 16,
      height: 16,
      imageDataUrl: samplePng,
    },
  ];
  const fonts: CustomFont[] = [
    {
      id: 'font_prog',
      name: 'Prog Sans',
      format: 'woff2',
      fileName: 'ProgSans.woff2',
      fileSize: 32,
      dataUrl: 'data:font/woff2;base64,d09GMgABAAAAAA==',
      dateAdded: 1700000000000,
    },
  ];

  const blob = await exportCamaleonProject(doc, layers, undefined, undefined, fonts);
  const events: Array<{ stepId: string; percent: number; label: string }> = [];
  await prepareOpenCamaleonProject(
    blob,
    async (_url, w, h) => {
      const buf = new Uint8ClampedArray(w * h * 4);
      buf[3] = 255;
      return buf;
    },
    '__sel_prog__',
    {
      onProgress: (ev) => {
        events.push({ stepId: ev.stepId, percent: ev.percent, label: ev.label });
      },
    }
  );

  assert.ok(events.length >= 6);
  const stepIds = events.map(e => e.stepId);
  assert.ok(stepIds.includes('zip-open'));
  assert.ok(stepIds.includes('manifest'));
  assert.ok(stepIds.includes('extract-layers'));
  assert.ok(stepIds.includes('extract-extras'));
  assert.ok(stepIds.includes('hydrate-layers'));
  assert.ok(stepIds.includes('staging'));
  for (let i = 1; i < events.length; i++) {
    assert.ok(events[i].percent >= events[i - 1].percent, 'Progress percent should be non-decreasing');
  }
});

test('importCamaleonProject rejects CSS injection in customFonts manifest names', async () => {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  zip.file(
    'manifest.json',
    JSON.stringify({
      version: '1.0.0',
      document: { id: 'd1', name: 'Bad Font Doc', mode: 'hybrid', width: 64, height: 64, unit: 'px', dpi: 72, backgroundColor: '#ffffff', colorSpace: 'srgb' },
      layers: [],
      customFonts: [
        {
          id: 'evil_font',
          name: "Evil'; } body { background: url(https://evil.example/leak); } /*",
          format: 'woff2',
          fileName: 'evil.woff2',
          fileSize: 16,
          dateAdded: 1700000000000,
          fontFile: 'fonts/evil.woff2',
          mimeType: 'font/woff2',
        },
      ],
    })
  );
  zip.folder('fonts')?.file('evil.woff2', new Uint8Array([0x77, 0x4f, 0x46, 0x32]));

  const blob = await zip.generateAsync({ type: 'blob' });
  await assert.rejects(
    importCamaleonProject(blob),
    /caracteres no permitidos/i
  );
});

test('importCamaleonProject streaming decompression aborts entry exceeding limits even when ZIP header uncompressedSize is forged small', async () => {
  const JSZip = (await import('jszip')).default;
  const zip = new JSZip();
  zip.file(
    'manifest.json',
    JSON.stringify({
      version: '1.0.0',
      document: { id: 'zipbomb', name: 'Bomb', mode: 'hybrid', width: 64, height: 64, unit: 'px', dpi: 72, backgroundColor: '#ffffff', colorSpace: 'srgb' },
      layers: [
        {
          id: 'l1',
          name: 'Bomb Layer',
          type: 'raster',
          width: 64,
          height: 64,
          rasterFile: 'layers/bomb.png',
        },
      ],
    })
  );
  // Create highly compressible payload (~200 KB) inside layers/bomb.png
  const bigRepeated = new Uint8Array(200 * 1024);
  bigRepeated.fill(0x41);
  zip.folder('layers')?.file('bomb.png', bigRepeated);

  const rawZip = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 9 },
  });

  // Load ZIP and overwrite in-memory JSZip entry _data.uncompressedSize to mimic forged ZIP header (12 bytes)
  const parsedZip = await JSZip.loadAsync(rawZip);
  const bombEntry = parsedZip.file('layers/bomb.png') as unknown as {
    _data?: { uncompressedSize?: number };
  };
  assert.ok(bombEntry && bombEntry._data);
  bombEntry._data.uncompressedSize = 12;

  // Verify the streaming reader rejects BEFORE completing when maxEntryBytes is 64 KB
  // Monkey-patch JSZip.loadAsync briefly or forge the binary central/local header directly in rawZip!
  const needle = Buffer.from('layers/bomb.png');
  const forged = Buffer.from(rawZip);
  for (let i = 0; i < forged.length - needle.length; i++) {
    if (forged.subarray(i, i + needle.length).equals(needle)) {
      // Local file header (signature PK\x03\x04) vs Central Directory (signature PK\x01\x02)
      const localHdr = i - 30;
      const cdHdr = i - 46;
      if (localHdr >= 0 && forged.readUInt32LE(localHdr) === 0x04034b50) {
        forged.writeUInt32LE(12, localHdr + 22);
      } else if (cdHdr >= 0 && forged.readUInt32LE(cdHdr) === 0x02014b50) {
        forged.writeUInt32LE(12, cdHdr + 24);
      }
    }
  }

  const forgedBlob = new Blob([forged]);
  await assert.rejects(
    importCamaleonProject(forgedBlob, {
      limits: {
        maxEntryBytes: 64 * 1024,
        maxUncompressedBytes: 128 * 1024,
      },
    }),
    /tamaño máximo/i
  );
});

test('exportCamaleonProject v2 writes metadata + visible layers before hidden layers using STORE for binary assets', async () => {
  const { prepareOpenCamaleonProject, PROJECT_IMPORT_LIMITS } = await import('./projectFile');
  const { parseZipCentralDirectory } = await import('./camiZipStream');
  const { TiledSurface } = await import('../engine/TiledSurface');
  const { encodeTiledSurfaceBinarySync } = await import('./camiTilesFormat');

  const doc: DocumentSettings = {
    id: 'doc_v2_order',
    name: 'V2 Optimization Test',
    mode: 'hybrid',
    width: 300,
    height: 300,
    unit: 'px',
    dpi: 300,
    backgroundColor: '#ffffff',
    colorSpace: 'srgb',
  };

  const visSurf = new TiledSurface('surf_vis', 300, 300, [0, 0, 0, 0], 4);
  visSurf.writeRect(0, 0, 1, 1, new Uint8ClampedArray([123, 45, 67, 17]));

  const hidSurf = new TiledSurface('surf_hid', 300, 300, [0, 0, 0, 0], 4);
  hidSurf.writeRect(256, 0, 1, 1, new Uint8ClampedArray([200, 10, 240, 255]));

  const hidMask = new TiledSurface('surf_hid_mask', 300, 300, [255, 255, 255, 255], 1);
  hidMask.writeRect(0, 0, 1, 1, new Uint8ClampedArray([64, 64, 64, 255]));

  const tinyThumb =
    'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

  const layers: Layer[] = [
    {
      id: 'layer_hidden',
      name: 'Fondo Oculto',
      type: 'raster',
      visible: false,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 300,
      height: 300,
      surfaceWidth: 300,
      surfaceHeight: 300,
      thumbnailUrl: tinyThumb,
      imageDataUrl: '',
      mask: {
        id: 'mask_hid',
        imageDataUrl: '',
        thumbnailUrl: tinyThumb,
        enabled: true,
        linked: true,
        density: 100,
        feather: 0,
        backgroundValue: 255,
        x: 0,
        y: 0,
        width: 300,
        height: 300,
        rotation: 0,
      },
    },
    {
      id: 'layer_visible',
      name: 'Principal Visible',
      type: 'raster',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 300,
      height: 300,
      surfaceWidth: 300,
      surfaceHeight: 300,
      thumbnailUrl: tinyThumb,
      imageDataUrl: '',
    },
  ];

  const rasterAssets = new Map<string, Uint8Array>();
  rasterAssets.set('layer_visible', encodeTiledSurfaceBinarySync(visSurf));
  rasterAssets.set('layer_hidden', encodeTiledSurfaceBinarySync(hidSurf));
  const maskAssets = new Map<string, Uint8Array>();
  maskAssets.set('layer_hidden', encodeTiledSurfaceBinarySync(hidMask));

  const fonts: CustomFont[] = [
    {
      id: 'font_store',
      name: 'Fast WOFF2',
      format: 'woff2',
      fileName: 'Fast.woff2',
      fileSize: 8,
      dataUrl: 'data:font/woff2;base64,d09GMgABAAAAAA==',
      dateAdded: 1700000000000,
    },
  ];

  const streamedChunks: Uint8Array[] = [];
  await exportCamaleonProject(
    doc,
    layers,
    tinyThumb,
    undefined,
    fonts,
    { layerRaster: rasterAssets, layerMask: maskAssets },
    {
      onStreamChunk: chunk => {
        streamedChunks.push(chunk);
      },
    }
  );
  assert.ok(streamedChunks.length >= 1, 'Streaming export should emit at least one ZIP chunk');
  const streamedBlob = new Blob(streamedChunks as BlobPart[], { type: 'application/zip' });
  const parsedCd = await parseZipCentralDirectory(streamedBlob, PROJECT_IMPORT_LIMITS);
  const localEntries = Array.from(parsedCd.values()).sort(
    (a, b) => a.localHeaderOffset - b.localHeaderOffset
  );
  const paths = localEntries.map(e => e.path);

  const idxManifest = paths.indexOf('manifest.json');
  const idxIcon = paths.indexOf('preview-icon.svg');
  const idxThumb = paths.indexOf('thumbnail.png');
  const idxVisible = paths.indexOf('layers/layer_layer_visible.tiles');
  const idxHidden = paths.indexOf('layers/layer_layer_hidden.tiles');
  const idxHiddenMask = paths.indexOf('layers/mask_layer_hidden.tiles');
  const idxFont = paths.indexOf('fonts/font_font_store.woff2');

  assert.equal(idxManifest, 0, 'manifest.json must be first entry');
  assert.equal(idxIcon, 1, 'preview-icon.svg must follow manifest');
  assert.equal(idxThumb, 2, 'thumbnail.png must follow preview icon');
  assert.ok(idxVisible > idxThumb && idxVisible < idxHidden, 'Visible layers must precede hidden layers');
  assert.ok(idxHiddenMask > idxVisible, 'Hidden layer mask must be ordered after visible layers');
  assert.ok(idxFont >= 0);

  // Verify compression methods (0 = STORE, 8 = DEFLATE)
  const methodByPath = new Map(localEntries.map(e => [e.path, e.method]));
  assert.equal(methodByPath.get('manifest.json'), 8);
  assert.equal(methodByPath.get('preview-icon.svg'), 8);
  assert.equal(methodByPath.get('thumbnail.png'), 0);
  assert.equal(methodByPath.get('layers/layer_layer_visible.tiles'), 0);
  assert.equal(methodByPath.get('layers/layer_layer_hidden.tiles'), 0);
  assert.equal(methodByPath.get('layers/mask_layer_hidden.tiles'), 0);
  assert.equal(methodByPath.get('fonts/font_font_store.woff2'), 0);

  // Open with lazyHiddenLayers: true -> hidden layer deferred while visible layer decodes losslessly
  const opened = await prepareOpenCamaleonProject(
    streamedBlob,
    async () => {
      throw new Error('PNG decoder should not be invoked for v2 CTIL .tiles surfaces');
    },
    '__sel_v2__',
    { lazyHiddenLayers: true }
  );

  const openedVis = opened.layers.find(l => l.id === 'layer_visible')!;
  const openedHid = opened.layers.find(l => l.id === 'layer_hidden')!;
  assert.ok(openedVis.surfaceId && opened.stagedStore.has(openedVis.surfaceId));
  assert.equal(openedHid.surfaceId, undefined, 'Hidden layer surface must be deferred on initial open');
  assert.equal(openedHid.thumbnailUrl, tinyThumb, 'Manifest thumbnail preview preserved while deferred');

  const visSurfDecoded = opened.stagedStore.get(openedVis.surfaceId!)!;
  assert.deepEqual(Array.from(visSurfDecoded.readRect(0, 0, 1, 1)), [123, 45, 67, 17]);

  assert.ok(opened.deferredHydrator?.hasPending());
  assert.deepEqual(opened.deferredHydrator?.getPendingLayerIds(), ['layer_hidden']);

  // Hydrate hidden layer on demand (e.g. toggling eye visible or before saving)
  const patch = await opened.deferredHydrator!.hydrateLayer('layer_hidden');
  assert.ok(patch && patch.surfaceId);
  const hidSurfDecoded = patch.hydratedStore.get(patch.surfaceId)!;
  assert.deepEqual(Array.from(hidSurfDecoded.readRect(256, 0, 1, 1)), [200, 10, 240, 255]);
  assert.ok(patch.maskPatch?.surfaceId);
  const hidMaskDecoded = patch.hydratedStore.get(patch.maskPatch.surfaceId)!;
  assert.equal(hidMaskDecoded.channels, 1);
  assert.equal(hidMaskDecoded.readRect(0, 0, 1, 1)[0], 64);
  assert.equal(opened.deferredHydrator!.hasPending(), false);
});



