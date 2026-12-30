import test from 'node:test';
import assert from 'node:assert/strict';
import { PROFESSIONAL_FILTER_TYPES } from './types';
import {
  FILTER_MENU_CATEGORIES,
  FILTER_REGISTRY,
  computeFilterMaxExtentPx,
  computeSmartFiltersMaxExtentPx,
  createDefaultFilterData,
  normalizeFilterData,
  validateFilterData,
} from './registry';
import {
  applyLiquifyBrushDab,
  createLiquifyField,
  decodeLiquifyFieldFromBase64,
  encodeLiquifyFieldToBase64,
  sampleLiquifyDisplacement,
} from './liquifyField';
import { applyProfessionalFilterCpu } from './cpuFilters';

function makeTestImage(w: number, h: number): Uint8ClampedArray {
  const buf = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inSquare = x >= Math.floor(w * 0.25) && x < Math.floor(w * 0.75) && y >= Math.floor(h * 0.25) && y < Math.floor(h * 0.75);
      if (inSquare) {
        buf[i] = Math.round((x / w) * 255);
        buf[i + 1] = Math.round((y / h) * 255);
        buf[i + 2] = 220;
        buf[i + 3] = 255;
      } else {
        buf[i] = 0;
        buf[i + 1] = 0;
        buf[i + 2] = 0;
        buf[i + 3] = 0;
      }
    }
  }
  return buf;
}

test('Filter registry and menu categories cover Stage 1 and Stage 2 filters cleanly', () => {
  const listed = FILTER_MENU_CATEGORIES.flatMap(c => c.items);
  assert.deepEqual(
    [...listed].sort(),
    [...PROFESSIONAL_FILTER_TYPES].sort(),
    'FILTER_MENU_CATEGORIES must include every registered filter'
  );
  assert.equal(FILTER_MENU_CATEGORIES[0].label, 'Desenfoque');
  assert.equal(FILTER_MENU_CATEGORIES[1].label, 'Nitidez y ruido');
  assert.equal(FILTER_MENU_CATEGORIES[2].label, 'Efectos');
  assert.equal(FILTER_MENU_CATEGORIES[3].label, 'Distorsión');
  assert.equal(FILTER_MENU_CATEGORIES[4].label, 'Mapas técnicos');

  for (const t of PROFESSIONAL_FILTER_TYPES) {
    const desc = FILTER_REGISTRY[t];
    assert.ok(desc, `Missing descriptor for ${t}`);
    const def = createDefaultFilterData(t, { width: 1280, height: 720 });
    assert.equal(def.type, t);
    const val = validateFilterData(def);
    assert.equal(val.ok, true);
  }
});

test('normalizeFilterData clamps out-of-range inputs and computeSmartFiltersMaxExtentPx aggregates active halos', () => {
  const norm = normalizeFilterData({
    type: 'gaussian-blur',
    radius: 9999,
    intensity: -40,
    edgeMode: 'invalid',
    quality: 'ultra',
  });
  assert.ok(norm && norm.type === 'gaussian-blur');
  assert.equal(norm.radius, 150);
  assert.equal(norm.intensity, 0);
  assert.equal(norm.edgeMode, 'clamp');
  assert.equal(norm.quality, 'balanced');

  const ext = computeSmartFiltersMaxExtentPx([
    { enabled: true, opacity: 1, data: { ...createDefaultFilterData('gaussian-blur'), radius: 20 } },
    { enabled: false, opacity: 1, data: { ...createDefaultFilterData('motion-blur'), distance: 180 } },
  ]);
  assert.equal(ext, computeFilterMaxExtentPx({ ...createDefaultFilterData('gaussian-blur'), radius: 20 }));
});

test('Liquify displacement field handles brush tools, freeze protection, selection clip, and RLE roundtrip', () => {
  const field = createLiquifyField(64, 64, 128);

  // Freeze upper-left quadrant
  const froze = applyLiquifyBrushDab(field, {
    tool: 'freeze',
    docX: 160,
    docY: 160,
    deltaX: 0,
    deltaY: 0,
    docWidth: 1000,
    docHeight: 1000,
    brushSizePx: 220,
    strength01: 1,
    hardness01: 1,
    speed01: 1,
  });
  assert.equal(froze, true);

  // Push directly on frozen zone -> minimal / blocked movement
  applyLiquifyBrushDab(field, {
    tool: 'push',
    docX: 160,
    docY: 160,
    deltaX: 40,
    deltaY: 0,
    docWidth: 1000,
    docHeight: 1000,
    brushSizePx: 80,
    strength01: 1,
    hardness01: 0.8,
    speed01: 1,
  });
  const frozenDisp = sampleLiquifyDisplacement(field, 0.16, 0.16);
  assert.ok(Math.abs(frozenDisp.dx) < 12, 'Frozen region should resist displacement');

  // Push in unfrozen area with selection mask blocking right half
  applyLiquifyBrushDab(field, {
    tool: 'push',
    docX: 350,
    docY: 700,
    deltaX: 36,
    deltaY: -18,
    docWidth: 1000,
    docHeight: 1000,
    brushSizePx: 140,
    strength01: 0.9,
    hardness01: 0.7,
    speed01: 0.9,
    sampleSelection01: x => (x < 500 ? 1 : 0),
  });
  const pushed = sampleLiquifyDisplacement(field, 0.35, 0.7);
  assert.ok(pushed.dx > 5 && pushed.dy < -2, 'Unfrozen selected region should displace smoothly');
  const blockedBySel = sampleLiquifyDisplacement(field, 0.65, 0.7);
  assert.equal(blockedBySel.dx, 0);

  // Bloat, pucker, twirl & reconstruct
  applyLiquifyBrushDab(field, {
    tool: 'bloat',
    docX: 750,
    docY: 300,
    deltaX: 0,
    deltaY: 0,
    docWidth: 1000,
    docHeight: 1000,
    brushSizePx: 120,
    strength01: 0.8,
    hardness01: 0.5,
    speed01: 0.8,
  });
  applyLiquifyBrushDab(field, {
    tool: 'twirl',
    docX: 750,
    docY: 750,
    deltaX: 0,
    deltaY: 0,
    docWidth: 1000,
    docHeight: 1000,
    brushSizePx: 120,
    strength01: 0.8,
    hardness01: 0.5,
    speed01: 0.8,
  });

  const { encodedFieldBase64, encodedFreezeBase64 } = encodeLiquifyFieldToBase64(field);
  assert.ok(encodedFieldBase64?.startsWith('rle4:'));
  assert.ok(encodedFreezeBase64?.startsWith('rle1:'));

  const decoded = decodeLiquifyFieldFromBase64(
    field.gridWidth,
    field.gridHeight,
    field.maxDisplacementPx,
    encodedFieldBase64,
    encodedFreezeBase64
  );
  const decodedDisp = sampleLiquifyDisplacement(decoded, 0.35, 0.7);
  assert.ok(Math.abs(decodedDisp.dx - pushed.dx) < 0.05);
  assert.ok(Math.abs(decodedDisp.dy - pushed.dy) < 0.05);

  // Reconstruct relaxes displacement toward 0
  const beforeRec = Math.hypot(decodedDisp.dx, decodedDisp.dy);
  applyLiquifyBrushDab(decoded, {
    tool: 'reconstruct',
    docX: 350,
    docY: 700,
    deltaX: 0,
    deltaY: 0,
    docWidth: 1000,
    docHeight: 1000,
    brushSizePx: 140,
    strength01: 0.9,
    hardness01: 0.8,
    speed01: 1,
  });
  const afterRec = sampleLiquifyDisplacement(decoded, 0.35, 0.7);
  assert.ok(Math.hypot(afterRec.dx, afterRec.dy) < beforeRec);
});

test('CPU Stage 1 filters preserve transparency without black fringes and produce valid output', () => {
  const w = 64;
  const h = 64;
  const src = makeTestImage(w, h);
  const coord = { docWidth: w, docHeight: h };

  // Gaussian blur should soften edges without introducing dark RGB in transparent pixels
  const gb = applyProfessionalFilterCpu(
    src,
    w,
    h,
    { type: 'gaussian-blur', radius: 4, intensity: 100, edgeMode: 'transparent', quality: 'high' },
    coord
  );
  assert.equal(gb.length, src.length);
  // Corner (0,0) far from square must remain fully transparent
  assert.equal(gb[3], 0);
  // Edge pixel right outside square (15, 32) should gain partial alpha AND clean non-black color
  const edgeIdx = (32 * w + 15) * 4;
  assert.ok(gb[edgeIdx + 3] > 0 && gb[edgeIdx + 3] < 255);
  assert.ok(gb[edgeIdx + 2] > 150, 'Premultiplied blur should preserve bright blue without black fringe');

  // Motion blur (linear, radial, zoom)
  for (const mode of ['linear', 'radial', 'zoom'] as const) {
    const mb = applyProfessionalFilterCpu(
      src,
      w,
      h,
      {
        type: 'motion-blur',
        mode,
        distance: 14,
        angle: 30,
        centerX: 0.5,
        centerY: 0.5,
        samples: 16,
        quality: 'balanced',
        directionBalance: 0,
      },
      coord
    );
    assert.equal(mb.length, src.length);
  }

  // Smart sharpen & Reduce noise
  const ss = applyProfessionalFilterCpu(
    src,
    w,
    h,
    {
      type: 'smart-sharpen',
      amount: 120,
      radius: 1.5,
      threshold: 2,
      edgeProtection: 50,
      haloReduction: 50,
      noiseGuard: 30,
    },
    coord
  );
  assert.equal(ss[3], 0);

  const rn = applyProfessionalFilterCpu(
    src,
    w,
    h,
    {
      type: 'reduce-noise',
      luminanceStrength: 60,
      chromaStrength: 75,
      detailPreservation: 50,
      edgePreservation: 65,
      quality: 'balanced',
    },
    coord
  );
  assert.equal(rn[3], 0);

  // Bloom
  const bl = applyProfessionalFilterCpu(
    src,
    w,
    h,
    {
      type: 'bloom',
      threshold: 40,
      intensity: 120,
      radius: 12,
      softness: 75,
      tintEnabled: true,
      tintColor: '#ffaa44',
      saturation: 120,
      mix: 100,
    },
    coord
  );
  assert.equal(bl.length, src.length);

  // Halftone all 4 modes
  for (const mode of ['circle', 'line', 'cmyk', 'square'] as const) {
    const ht = applyProfessionalFilterCpu(
      src,
      w,
      h,
      {
        type: 'halftone',
        mode,
        dotSize: 8,
        frequency: 1,
        angle: 35,
        contrast: 15,
        shapeSoftness: 20,
        inkColor: '#111111',
        paperColor: '#ffffff',
        preserveSourceColor: false,
        cmykAngles: { c: 15, m: 75, y: 0, k: 45 },
        channelSeparation: 100,
      },
      coord
    );
    assert.equal(ht.length, src.length);
  }

  // Mosaic all 3 modes
  for (const mode of ['square', 'rectangle', 'hexagon'] as const) {
    const ms = applyProfessionalFilterCpu(
      src,
      w,
      h,
      {
        type: 'mosaic',
        mode,
        cellSize: 10,
        aspectRatio: 1.5,
        offsetX: 0,
        offsetY: 0,
        rotation: 15,
        sampling: 'average',
      },
      coord
    );
    assert.equal(ms.length, src.length);
  }
});

test('Document-space coordinates guarantee zero tile seams for Halftone & Mosaic across tiled sub-patches', () => {
  const W = 96;
  const H = 64;
  const fullSrc = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      fullSrc[i] = (x * 3) % 256;
      fullSrc[i + 1] = (y * 4) % 256;
      fullSrc[i + 2] = 180;
      fullSrc[i + 3] = 255;
    }
  }

  const halftoneFilter = {
    type: 'halftone' as const,
    mode: 'cmyk' as const,
    dotSize: 10,
    frequency: 1.1,
    angle: 25,
    contrast: 10,
    shapeSoftness: 20,
    inkColor: '#111111',
    paperColor: '#fafafa',
    preserveSourceColor: false,
    cmykAngles: { c: 15, m: 75, y: 0, k: 45 },
    channelSeparation: 100,
  };

  const fullHt = applyProfessionalFilterCpu(fullSrc, W, H, halftoneFilter, {
    docWidth: W,
    docHeight: H,
    offsetX: 0,
    offsetY: 0,
  });

  // Extract a sub-band starting at y = 24, height = 24 with matching offsetY = 24
  const bandY = 24;
  const bandH = 24;
  const bandSrc = fullSrc.slice(bandY * W * 4, (bandY + bandH) * W * 4);
  const bandHt = applyProfessionalFilterCpu(bandSrc, W, bandH, halftoneFilter, {
    docWidth: W,
    docHeight: H,
    offsetX: 0,
    offsetY: bandY,
  });

  let maxDiff = 0;
  for (let i = 0; i < bandHt.length; i++) {
    const d = Math.abs(bandHt[i] - fullHt[bandY * W * 4 + i]);
    if (d > maxDiff) maxDiff = d;
  }
  assert.equal(maxDiff, 0, 'Document-space halftone band must match full-frame pixel-for-pixel');

  // Same check for Hexagon Mosaic with center sampling across arbitrary tile offset
  const mosaicFilter = {
    type: 'mosaic' as const,
    mode: 'hexagon' as const,
    cellSize: 12,
    aspectRatio: 1,
    offsetX: 3,
    offsetY: -2,
    rotation: 20,
    sampling: 'center' as const,
  };
  const fullMs = applyProfessionalFilterCpu(fullSrc, W, H, mosaicFilter, {
    docWidth: W,
    docHeight: H,
  });
  const tileX = 16;
  const tileY = 16;
  const tileW = 48;
  const tileH = 32;
  const pad = 20;
  const px0 = tileX - pad; // padded so cell center stays inside patch
  const py0 = tileY - pad;
  const pw = tileW + pad * 2;
  const ph = tileH + pad * 2;
  const patch = new Uint8ClampedArray(pw * ph * 4);
  for (let r = 0; r < ph; r++) {
    const sy = Math.max(0, Math.min(H - 1, py0 + r));
    for (let c = 0; c < pw; c++) {
      const sx = Math.max(0, Math.min(W - 1, px0 + c));
      const si = (sy * W + sx) * 4;
      const di = (r * pw + c) * 4;
      patch[di] = fullSrc[si];
      patch[di + 1] = fullSrc[si + 1];
      patch[di + 2] = fullSrc[si + 2];
      patch[di + 3] = fullSrc[si + 3];
    }
  }
  const tileMs = applyProfessionalFilterCpu(patch, pw, ph, mosaicFilter, {
    docWidth: W,
    docHeight: H,
    offsetX: px0,
    offsetY: py0,
  });
  for (let r = 0; r < tileH; r++) {
    for (let c = 0; c < tileW; c++) {
      const pi = ((r + pad) * pw + (c + pad)) * 4;
      const fi = ((tileY + r) * W + (tileX + c)) * 4;
      assert.equal(tileMs[pi], fullMs[fi]);
      assert.equal(tileMs[pi + 1], fullMs[fi + 1]);
      assert.equal(tileMs[pi + 2], fullMs[fi + 2]);
    }
  }
});

test('4K (3840x2160) CPU filter throughput benchmark completes cleanly', () => {
  const W = 3840;
  const H = 2160;
  const src = new Uint8ClampedArray(W * H * 4);
  src.fill(180);

  const t0 = performance.now();
  const msOut = applyProfessionalFilterCpu(
    src,
    W,
    H,
    {
      type: 'mosaic',
      mode: 'square',
      cellSize: 16,
      aspectRatio: 1,
      offsetX: 0,
      offsetY: 0,
      rotation: 0,
      sampling: 'center',
    },
    { docWidth: W, docHeight: H }
  );
  const msMs = performance.now() - t0;

  const t1 = performance.now();
  const gbOut = applyProfessionalFilterCpu(
    src,
    W,
    H,
    { type: 'gaussian-blur', radius: 6, intensity: 100, edgeMode: 'clamp', quality: 'fast' },
    { docWidth: W, docHeight: H }
  );
  const gbMs = performance.now() - t1;

  assert.equal(msOut.length, W * H * 4);
  assert.equal(gbOut.length, W * H * 4);
  console.log(
    `[4K Benchmark] Mosaic(square,center): ${msMs.toFixed(1)} ms | GaussianBlur(r=6,fast): ${gbMs.toFixed(1)} ms`
  );
});

test('field blur preserves focus, spreads alpha, and anchors pins across export bands', () => {
  const data = normalizeFilterData({ type: 'field-blur', selected: 99,
    pins: [{ x: 0.5, y: 0.25, radius: -2 }, { x: 0.5, y: 0.75, radius: 5 }] });
  assert.ok(data?.type === 'field-blur');
  assert.equal(data.selected, 1);
  assert.equal(data.pins[0].radius, 0);
  const w = 31, h = 62;
  const src = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) src.set([255, 255, 255, 255], (w * y + 15) * 4);
  const out = applyProfessionalFilterCpu(src, w, h, data);
  assert.equal(out[(w * 15 + 15) * 4 + 3], 255);
  const edge = (w * 46 + 14) * 4;
  assert.ok(out[edge + 3] > 0 && out[edge + 3] < 255);
  assert.equal(out[edge], 255);
  const band = applyProfessionalFilterCpu(src.slice(31 * w * 4), w, 31, data,
    { docWidth: w, docHeight: h, offsetY: 31 });
  assert.deepEqual(band, out.slice(31 * w * 4));
});

test('Mediana filtra RGBA, repite el borde y respeta el radio normalizado', () => {
  const src = Uint8ClampedArray.from({ length: 7 * 5 * 4 }, (_, i) => (i * 73 + i ** 2) % 256);
  for (const radius of [0, 1, 2, 8]) {
    const data = { type:'median', version:1, radius } as const;
    const result = applyProfessionalFilterCpu(src,7,5,data);
    assert.equal(computeFilterMaxExtentPx(data),radius);
    for (let i = 0; i < result.length; i++) {
      const values: number[] = [];
      for (let dy = -radius; dy <= radius; dy++) for (let dx = -radius; dx <= radius; dx++) {
        const x = Math.min(6,Math.max(0,Math.floor(i / 4) % 7 + dx));
        const y = Math.min(4,Math.max(0,Math.floor(i / 28) + dy));
        values.push(src[(y * 7 + x) * 4 + i % 4]);
      }
      assert.equal(result[i],values.sort((a,b) => a-b)[values.length >> 1]);
    }
  }
  assert.deepEqual(normalizeFilterData({type:'median',radius:99},'median'),{type:'median',version:1,radius:8});
});
