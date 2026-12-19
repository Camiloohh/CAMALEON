import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { writePsd, type ColorMode } from 'ag-psd';
import { SELECTION_SURFACE_ID } from '../constants/initialProject';
import { materializeLayersForProjectSaveBinary } from '../engine/DocumentExporter';
import { assetsForCami, fileLayerId, isolateCamiOpening, layersForCami } from '../state/workspaceIsolation';
import { encodePbrU16Binary, exportCamaleonProject, prepareOpenCamaleonProject } from './projectFile';
import { buildPsdTreeFromCamaleonLayers, parsePsdBufferToProject } from './psdBridge';

const FIXTURES_DIR = path.resolve(process.cwd(), 'tests/fixtures');

function sha256(data: Uint8Array | Uint8ClampedArray | Uint16Array): string {
  const view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  return crypto.createHash('sha256').update(view).digest('hex');
}

async function loadGoldenManifest() {
  const raw = await fs.readFile(path.join(FIXTURES_DIR, 'golden-manifest.json'), 'utf-8');
  return JSON.parse(raw) as {
    schemaVersion: number;
    fixtures: {
      camiV2: { file: string; formatVersion: string; layerCount: number; digests: Record<string, string> };
      camiV1: { file: string; sourceVersion: string; digests: Record<string, string> };
      psd: {
        file: string;
        width: number;
        height: number;
        dpi: number;
        tightBounds: { x: number; y: number; width: number; height: number };
        digests: Record<string, string>;
      };
    };
  };
}

test('golden .cami v2 fixture preserves structure, metadata, and exact pixel/mask/PBR16 digests across open -> edit -> save -> reopen', async () => {
  const golden = (await loadGoldenManifest()).fixtures.camiV2;
  const rawBytes = await fs.readFile(path.join(FIXTURES_DIR, golden.file));
  const inputBlob = new Blob([rawBytes], { type: 'application/zip' });

  const openCami = (blob: Blob) =>
    prepareOpenCamaleonProject(
      blob,
      async () => {
        throw new Error('Expected CTIL binary tile payloads in golden .cami v2 fixture');
      },
      SELECTION_SURFACE_ID
    );

  const opened = isolateCamiOpening(await openCami(inputBlob));
  assert.equal(opened.document.id, 'golden_doc_v2');
  assert.equal(opened.document.dpi, 300);
  assert.equal(opened.document.workingProfile, 'srgb');
  assert.equal(opened.document.blendColorPolicy, 'srgb-companded');
  assert.equal(opened.document.colorManagementVersion, 1);
  assert.equal(opened.layers.length, golden.layerCount);

  const byId = new Map(opened.layers.map(l => [fileLayerId(l), l]));
  const group = byId.get('grp_outer')!;
  const base = byId.get('layer_raster_base')!;
  const clipped = byId.get('layer_clip_shade')!;
  const textLayer = byId.get('layer_text_title')!;
  const shapeLayer = byId.get('layer_shape_card')!;
  const adjLayer = byId.get('layer_adj_bc')!;
  const gradLayer = byId.get('layer_grad_oklab')!;
  const smartLayer = byId.get('layer_smart_fx')!;
  const pbrLayer = byId.get('layer_pbr_height')!;

  assert.equal(group.type, 'group');
  assert.equal(group.folderColor, '#90de4d');
  assert.equal(base.parentId, group.id);
  assert.equal(base.blendMode, 'multiply');
  assert.equal(base.layerStyles?.dropShadow.enabled, true);
  assert.equal(base.layerStyles?.stroke.color, '#90de4d');
  assert.equal(base.mask?.density, 92);
  assert.equal(base.mask?.feather, 2.5);
  assert.equal(base.mask?.expandContract, 1);
  assert.equal(base.mask?.smooth, 3);
  assert.equal(clipped.clippingMask, true);
  assert.equal(textLayer.objects?.[0]?.text, 'Camaleon Golden');
  assert.deepEqual(shapeLayer.objects?.[0]?.cornerRadii, { nw: 2, ne: 4, se: 6, sw: 8 });
  assert.equal(adjLayer.adjustmentData?.type, 'brightness-contrast');
  assert.equal(gradLayer.gradientData?.interpolation, 'oklab');
  assert.equal(smartLayer.type, 'smart_object');
  assert.equal(smartLayer.smartFilters?.length, 2);
  assert.equal(smartLayer.smartFilters?.[1].enabled, false);
  assert.equal(pbrLayer.visible, false);

  // Exact digest assertions on first open
  assert.equal(sha256(opened.stagedStore.get(base.surfaceId!)!.readFullRgba()), golden.digests.layer_raster_base_rgba);
  assert.equal(sha256(opened.stagedStore.get(base.mask!.surfaceId!)!.readGrayRect(0, 0, 16, 16)), golden.digests.layer_raster_base_mask_gray);
  assert.equal(sha256(opened.stagedStore.get(clipped.surfaceId!)!.readFullRgba()), golden.digests.layer_clip_shade_rgba);
  assert.equal(sha256(opened.stagedStore.get(smartLayer.surfaceId!)!.readFullRgba()), golden.digests.layer_smart_fx_rgba);
  assert.equal(sha256(opened.stagedStore.get(smartLayer.smartFiltersMask!.surfaceId!)!.readGrayRect(0, 0, 16, 16)), golden.digests.layer_smart_fx_fmask_gray);
  assert.equal(sha256(opened.stagedStore.get(pbrLayer.surfaceId!)!.readFullRgba()), golden.digests.layer_pbr_height_preview_rgba);
  assert.equal(sha256(opened.pbr16BitBuffers.get(pbrLayer.id)!.u16), golden.digests.layer_pbr_height_u16);
  assert.equal(sha256(opened.stagedStore.get(opened.savedSelections[0].surfaceId)!.readGrayRect(0, 0, 16, 16)), golden.digests.sel_golden_1_gray);

  // Mutate a single pixel on clipped layer, re-save, reopen, and verify zero drift elsewhere
  const clipSurf = opened.stagedStore.get(clipped.surfaceId!)!;
  const beforeMutatedPixel = Array.from(clipSurf.readRect(4, 4, 1, 1));
  const mutatedPixel = Uint8ClampedArray.of(
    (beforeMutatedPixel[0] + 17) & 0xff,
    (beforeMutatedPixel[1] + 29) & 0xff,
    beforeMutatedPixel[2],
    255
  );
  clipSurf.writeRect(4, 4, 1, 1, mutatedPixel);

  const saved = await materializeLayersForProjectSaveBinary(opened.layers, opened.stagedStore);
  const pbrMap = opened.pbr16BitBuffers.get(pbrLayer.id)!;
  const selMeta = opened.savedSelections[0];
  const selSurf = opened.stagedStore.get(selMeta.surfaceId)!;
  // Re-save with mutated pixel, original PBR16 payload, and saved selection
  const { encodeTiledSurfaceBinarySync } = await import('./camiTilesFormat');
  const savedBlob = await exportCamaleonProject(
    opened.document,
    layersForCami(saved.layers),
    undefined,
    [
      {
        id: selMeta.id,
        name: selMeta.name,
        width: selMeta.width,
        height: selMeta.height,
        createdAt: new Date(selMeta.createdAt).toISOString(),
        imageDataUrl: '',
      },
    ],
    undefined,
    assetsForCami(saved.layers, {
      ...saved.binaryAssets,
      pbr16Bit: new Map([[pbrLayer.id, encodePbrU16Binary(pbrMap)]]),
      savedSelections: new Map([[selMeta.id, encodeTiledSurfaceBinarySync(selSurf)]]),
    })
  );

  const reopened = isolateCamiOpening(await openCami(savedBlob));
  const reopenedById = new Map(reopened.layers.map(l => [fileLayerId(l), l]));
  const reopenedClip = reopenedById.get('layer_clip_shade')!;
  const reopenedBase = reopenedById.get('layer_raster_base')!;
  const reopenedSmart = reopenedById.get('layer_smart_fx')!;
  const reopenedPbr = reopenedById.get('layer_pbr_height')!;

  assert.deepEqual(Array.from(reopened.stagedStore.get(reopenedClip.surfaceId!)!.readRect(4, 4, 1, 1)), Array.from(mutatedPixel));
  assert.equal(sha256(reopened.stagedStore.get(reopenedBase.surfaceId!)!.readFullRgba()), golden.digests.layer_raster_base_rgba);
  assert.equal(sha256(reopened.stagedStore.get(reopenedBase.mask!.surfaceId!)!.readGrayRect(0, 0, 16, 16)), golden.digests.layer_raster_base_mask_gray);
  assert.equal(sha256(reopened.stagedStore.get(reopenedSmart.surfaceId!)!.readFullRgba()), golden.digests.layer_smart_fx_rgba);
  assert.equal(sha256(reopened.stagedStore.get(reopenedSmart.smartFiltersMask!.surfaceId!)!.readGrayRect(0, 0, 16, 16)), golden.digests.layer_smart_fx_fmask_gray);
  assert.equal(sha256(reopened.pbr16BitBuffers.get(reopenedPbr.id)!.u16), golden.digests.layer_pbr_height_u16);
  assert.equal(sha256(reopened.stagedStore.get(reopened.savedSelections[0].surfaceId)!.readGrayRect(0, 0, 16, 16)), golden.digests.sel_golden_1_gray);
});

test('golden legacy .cami v1 fixture migrates cleanly to v2 defaults and preserves pixels', async () => {
  const golden = (await loadGoldenManifest()).fixtures.camiV1;
  const rawBytes = await fs.readFile(path.join(FIXTURES_DIR, golden.file));
  const inputBlob = new Blob([rawBytes], { type: 'application/zip' });

  const opened = isolateCamiOpening(
    await prepareOpenCamaleonProject(
      inputBlob,
      async () => {
        throw new Error('Expected CTIL binary tile payloads in legacy v1 fixture');
      },
      SELECTION_SURFACE_ID
    )
  );

  assert.equal(opened.document.id, 'legacy_doc_v1');
  assert.equal(opened.document.dpi, 72);
  assert.equal(opened.document.workingProfile, 'srgb');
  assert.equal(opened.document.blendColorPolicy, 'srgb-companded');
  assert.equal(opened.document.colorManagementVersion, 1);

  const layer = opened.layers[0];
  assert.equal(layer.visible, true);
  assert.equal(layer.locked, false);
  assert.equal(layer.opacity, 1);
  assert.equal(layer.blendMode, 'normal');
  assert.equal(layer.mask?.enabled, true);
  assert.equal(layer.mask?.linked, true);
  assert.equal(layer.mask?.density, 100);
  assert.equal(layer.mask?.backgroundValue, 255);

  assert.equal(sha256(opened.stagedStore.get(layer.surfaceId!)!.readFullRgba()), golden.digests.legacy_layer_1_rgba);
  assert.equal(sha256(opened.stagedStore.get(layer.mask!.surfaceId!)!.readGrayRect(0, 0, 8, 8)), golden.digests.legacy_layer_1_mask_gray);
});

test('golden .psd fixture imports and re-exports with exact hierarchy, pixels, and mask digest', async () => {
  const golden = (await loadGoldenManifest()).fixtures.psd;
  const psdBytes = await fs.readFile(path.join(FIXTURES_DIR, golden.file));
  const parsed = await parsePsdBufferToProject(
    psdBytes.buffer.slice(psdBytes.byteOffset, psdBytes.byteOffset + psdBytes.byteLength),
    golden.file,
    { renderThumbnails: false }
  );

  assert.equal(parsed.document.width, golden.width);
  assert.equal(parsed.document.height, golden.height);
  assert.equal(parsed.document.dpi, golden.dpi);

  const grp = parsed.layers.find(l => l.name === 'Carpeta Golden PSD')!;
  const child = parsed.layers.find(l => l.name === 'Pintura Multiply')!;
  assert.equal(grp.type, 'group');
  assert.equal(child.parentId, grp.id);
  assert.equal(child.blendMode, 'multiply');
  assert.ok(Math.abs(child.opacity - 0.75) < 0.02);
  assert.equal(child.x, golden.tightBounds.x);
  assert.equal(child.y, golden.tightBounds.y);
  assert.equal(child.width, golden.tightBounds.width);
  assert.equal(child.height, golden.tightBounds.height);

  assert.equal(sha256(parsed.stagedStore.get(child.surfaceId!)!.readFullRgba()), golden.digests.psd_child_tight_rgba);
  assert.equal(sha256(parsed.stagedStore.get(child.mask!.surfaceId!)!.readGrayRect(0, 0, 16, 16)), golden.digests.psd_child_mask_gray);

  // Re-export and re-import to assert zero drift
  const reexportTree = await buildPsdTreeFromCamaleonLayers(parsed.layers, parsed.stagedStore, async () => null);
  const reexportBuffer = writePsd({
    width: golden.width,
    height: golden.height,
    channels: 4,
    bitsPerChannel: 8,
    colorMode: 3 as ColorMode,
    children: reexportTree,
    imageResources: {
      resolutionInfo: {
        horizontalResolution: golden.dpi,
        horizontalResolutionUnit: 'PPI',
        widthUnit: 'Inches',
        verticalResolution: golden.dpi,
        verticalResolutionUnit: 'PPI',
        heightUnit: 'Inches',
      },
    },
  });
  const reparsed = await parsePsdBufferToProject(reexportBuffer, 'reexport.psd', { renderThumbnails: false });
  const rChild = reparsed.layers.find(l => l.name === 'Pintura Multiply')!;
  assert.equal(sha256(reparsed.stagedStore.get(rChild.surfaceId!)!.readFullRgba()), golden.digests.psd_child_tight_rgba);
  assert.equal(sha256(reparsed.stagedStore.get(rChild.mask!.surfaceId!)!.readGrayRect(0, 0, 16, 16)), golden.digests.psd_child_mask_gray);
});
