import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectEncodedImageColorMetadata } from '../imageColorManagement';
import { applyColorManagementPolicyToRawRgba as apply } from '../decodeColorManagedRgba';
import { buildStandardIccProfileBytes as icc } from './iccProfiles';
import { sameColorProfile, transformRgbaBuffer, buildDisplayProof3DLut } from './lcmsService';
import { resolveLayerIccBytes, uint8ArrayToBase64 } from './colorSettingsStore';
import { convertForOutput } from './outputColor';
import { decodeTiff, encodeTiff } from '../codecs/tiffCodec';

const untagged = inspectEncodedImageColorMetadata(new Uint8Array());
const p3 = icc('display-p3');
const tagged = {
  ...untagged,
  hasEmbeddedIcc: true,
  embeddedIccBytes: p3,
  detectedSpace: 'srgb' as const,
  profileName: 'sRGB',
};
const red = new Uint8ClampedArray([255, 0, 0, 132]);

test('untagged sRGB is converted exactly once to Display P3, preserving straight alpha', async () => {
  const target = { workingProfile: 'display-p3' };
  const result = await apply(red, 1, 1, untagged, target);
  assert.equal(result.layerColorInfo.status, 'converted');
  assert.equal(result.isMissingProfile, true);
  assert.equal(result.isProfileMismatch, false);
  assert.ok(result.rgba.every((v, k) => Math.abs(v - [234, 51, 35, 132][k]) < 2));
  assert.equal(result.rgba[3], 132);
  assert.deepEqual(
    (await apply(red, 1, 1, untagged, { ...target, missingProfilePolicy: 'treat-as-working' })).rgba,
    red
  );
  assert.deepEqual((await apply(red, 1, 1, untagged, { ...target, deferMissing: true })).rgba, red);
});

test('ICC contents win over ambiguous names and stale embedded profiles', async () => {
  const source = new Uint8ClampedArray([180, 90, 90, 50]);
  assert.ok(!sameColorProfile({ id: 'srgb', iccBytes: p3 }, { id: 'srgb' }));
  assert.ok(sameColorProfile({ id: 'display-p3' }, { id: 'external', iccBytes: p3 }));
  const result = await apply(source, 1, 1, tagged, { workingProfile: 'srgb' });
  assert.equal(result.isProfileMismatch, true);
  assert.ok(result.rgba[0] > source[0]);
  assert.equal(result.rgba[3], 50);
  assert.equal(resolveLayerIccBytes(result.layerColorInfo, 'srgb', []), null);
  const pending = await apply(source, 1, 1, tagged, { deferMismatch: true });
  assert.deepEqual(pending.rgba, source);
  assert.deepEqual(resolveLayerIccBytes(pending.layerColorInfo, 'srgb', []), p3);
  const assigned = await apply(source, 1, 1, tagged, { overrideSourceProfileId: 'srgb' });
  assert.deepEqual(assigned.rgba, source);
  assert.equal(resolveLayerIccBytes(assigned.layerColorInfo, 'srgb', []), null);
  const dest = icc('adobe-rgb');
  const next = await apply(source, 1, 1, tagged, { workingProfile: 'custom', targetIccBytes: dest });
  assert.deepEqual(resolveLayerIccBytes(next.layerColorInfo, 'custom', [], uint8ArrayToBase64(p3)), dest);
});

test('output uses the document ICC and embeds the actual destination in TIFF', async () => {
  const doc = {
    colorSpace: 'srgb' as const,
    workingProfile: 'my-p3',
    workingCustomIccBase64: uint8ArrayToBase64(p3),
  };
  const pixels = new Uint8ClampedArray([181, 120, 128, 60]);
  const preserved = await convertForOutput(pixels, 1, 1, doc, {});
  assert.equal(preserved.finalRgba, pixels);
  assert.deepEqual(preserved.iccBytes, p3);
  const output = await convertForOutput(pixels, 1, 1, doc, { convertToSrgb: true });
  assert.notDeepEqual(output.finalRgba, pixels);
  const tiff = decodeTiff(
    encodeTiff(output.finalRgba, 1, 1, { bitDepth: 16, iccProfileBytes: output.iccBytes! })
  );
  assert.deepEqual(tiff.iccProfileBytes, icc('srgb'));
  assert.deepEqual(tiff.rgba8, output.finalRgba);
  const stripped = await convertForOutput(pixels, 1, 1, doc, { outputProfile: 'srgb', embedIccProfile: false });
  assert.deepEqual(stripped.finalRgba, output.finalRgba);
  assert.equal(stripped.iccBytes, null);
});

test('unavailable profiles fail instead of falling back to the sRGB transfer curve', async () => {
  for (const bad of [{ id: 'missing' }, { id: 'srgb', iccBytes: new Uint8Array(9) }]) {
    await assert.rejects(transformRgbaBuffer(red, 1, 1, bad, { id: 'srgb' }), /ICC/);
    await assert.rejects(
      buildDisplayProof3DLut({
        size: 5,
        workingSpec: { id: 'srgb' },
        proofSpec: bad,
        displaySpec: { id: 'srgb' },
      }),
      /ICC/
    );
  }
});

test('managed Rec.709 gray reaches the display through its own transfer curve', async () => {
  const lut = await buildDisplayProof3DLut({
    size: 5,
    workingSpec: { id: 'rec709' },
    displaySpec: { id: 'srgb' },
  });
  const mid = 4 * (2 + 5 * (2 + 5 * 2));
  assert.ok(Math.abs(lut.data[mid] - 140) <= 2);
  assert.equal(lut.data[mid + 3], 0);
});
