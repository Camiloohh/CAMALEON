import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAbrBuffer } from './abrParser';

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function buildAbrV6WithDesc(params: {
  spacingPct: number;
  hardnessPct: number;
  roundnessPct: number;
  angleDeg: number;
  scatterPct: number;
}): ArrayBuffer {
  // Build a minimal `8BIM desc` section with UntF entries followed by a valid v6.1 2x2 uncompressed `8BIM samp`
  const descPayloadSize = 5 * 20; // 5 tags * (4 key + 4 'UntF' + 4 unit + 8 float64)
  const sampleHeaderSize = 47 + 19; // v6.1 header + bounds/depth/compression
  const sampleBodySize = 4; // 2x2 8-bit uncompressed
  const sampleTotal = sampleHeaderSize + sampleBodySize;
  const sampSectionSize = 4 + sampleTotal; // uint32 sampleSize + sample

  const totalSize = 4 + (12 + descPayloadSize) + (12 + sampSectionSize);
  const buf = new ArrayBuffer(totalSize);
  const view = new DataView(buf);

  view.setUint16(0, 6, false); // major v6
  view.setUint16(2, 1, false); // minor v1

  let off = 4;
  writeAscii(view, off, '8BIM');
  writeAscii(view, off + 4, 'desc');
  view.setUint32(off + 8, descPayloadSize, false);
  off += 12;

  const entries: Array<[string, number]> = [
    ['Spcn', params.spacingPct],
    ['Hrdn', params.hardnessPct],
    ['Rndn', params.roundnessPct],
    ['Angl', params.angleDeg],
    ['Scat', params.scatterPct],
  ];
  for (const [key, val] of entries) {
    writeAscii(view, off, key);
    writeAscii(view, off + 4, 'UntF');
    writeAscii(view, off + 8, '#Prc');
    view.setFloat64(off + 12, val, false);
    off += 20;
  }

  writeAscii(view, off, '8BIM');
  writeAscii(view, off + 4, 'samp');
  view.setUint32(off + 8, sampSectionSize, false);
  off += 12;

  view.setUint32(off, sampleTotal, false);
  off += 4;
  off += 47; // v6.1 header bytes
  view.setInt32(off, 0, false); // top
  view.setInt32(off + 4, 0, false); // left
  view.setInt32(off + 8, 2, false); // bottom
  view.setInt32(off + 12, 2, false); // right
  view.setUint16(off + 16, 8, false); // depth
  view.setUint8(off + 18, 0); // uncompressed
  off += 19;
  view.setUint8(off, 255);
  view.setUint8(off + 1, 180);
  view.setUint8(off + 2, 120);
  view.setUint8(off + 3, 60);

  return buf;
}

test('parseAbrBuffer extracts spacing, hardness, roundness, angle, and scatter from v6 8BIM desc', () => {
  const buf = buildAbrV6WithDesc({
    spacingPct: 18,
    hardnessPct: 72,
    roundnessPct: 65,
    angleDeg: -30,
    scatterPct: 45,
  });

  const parsed = parseAbrBuffer(buf, 'TestBrush');
  assert.equal(parsed.length, 1);
  const b = parsed[0];
  assert.equal(b.width, 2);
  assert.equal(b.height, 2);
  assert.ok(Math.abs(b.spacing - 0.18) < 1e-6);
  assert.equal(b.hardness, 72);
  assert.ok(Math.abs((b.roundness ?? 0) - 0.65) < 1e-6);
  assert.equal(b.angle, -30);
  assert.ok(Math.abs((b.scatter ?? 0) - 0.45) < 1e-6);
  assert.deepEqual(Array.from(b.alphaMask), [255, 180, 120, 60]);
});
