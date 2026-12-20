// Retain only optical identifiers. Never persist the entire EXIF block (GPS, serial, etc.).
export interface CameraExif {
  make?: string;
  camera?: string;
  lens?: string;
  focal?: number;
  aperture?: number;
  distance?: number;
}

export function readCameraExif(bytes: Uint8Array): CameraExif | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let start = 0,
    end = bytes.length;
  if (end < 8) return;
  if (view.getUint16(0) === 0xffd8) {
    let pos = 2;
    while (pos + 10 <= end && bytes[pos] === 255) {
      const tag = bytes[pos + 1],
        length = view.getUint16(pos + 2);
      if (tag === 0xda || tag === 0xd9 || length < 2 || pos + 2 + length > end) return;
      if (tag === 0xe1 && view.getUint32(pos + 4) === 0x45786966 && view.getUint16(pos + 8) === 0) {
        start = pos + 10;
        end = pos + 2 + length;
        break;
      }
      pos += 2 + length;
    }
  }
  if (start + 8 > end) return;
  const little = view.getUint16(start) === 0x4949;
  if (!little && view.getUint16(start) !== 0x4d4d) return;
  const u16 = (p: number) => view.getUint16(p, little);
  const u32 = (p: number) => view.getUint32(p, little);
  if (u16(start + 2) !== 42) return;
  const result: CameraExif = {};
  function directory(offset: number, root: boolean) {
    const base = start + offset;
    if (offset < 8 || base + 2 > end) return;
    const count = Math.min(1024, u16(base));
    for (let i = 0; i < count; i++) {
      const p = base + 2 + i * 12;
      if (p + 12 > end) break;
      const tag = u16(p),
        type = u16(p + 2),
        n = u32(p + 4),
        value = u32(p + 8);
      if (root && tag === 0x8769 && type === 4 && n === 1) directory(value, false);
      if (
        (tag === 0x920a || tag === 0x9202 || tag === 0x9206) &&
        type === 5 &&
        n === 1 &&
        start + value + 8 <= end
      ) {
        const f = u32(start + value) / u32(start + value + 4);
        if (f > 0 && f <= 5000)
          result[tag === 0x920a ? 'focal' : tag === 0x9202 ? 'aperture' : 'distance'] =
            Math.round(f * 100) / 100;
      }
      const key = tag === 0x10f ? 'make' : tag === 0x110 ? 'camera' : tag === 0xa434 ? 'lens' : null;
      if (!key || type !== 2 || !n || n > 256) continue;
      const ptr = n <= 4 ? p + 8 : start + value;
      if (ptr + n > end) continue;
      const text = new TextDecoder()
        .decode(bytes.subarray(ptr, ptr + n))
        .split('\0')[0]
        .trim();
      if (text) result[key] = text;
    }
  }
  directory(u32(start + 4), true);
  return Object.keys(result).length ? result : undefined;
}
