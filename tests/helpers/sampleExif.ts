export function sampleExif() {
  const t = Buffer.alloc(128);
  t.write('II');
  t.writeUInt16LE(42, 2);
  t.writeUInt32LE(8, 4);
  function entry(i: number, tag: number, type: number, n: number, v: number) {
    t.writeUInt16LE(tag, i);
    t.writeUInt16LE(type, i + 2);
    t.writeUInt32LE(n, i + 4);
    t.writeUInt32LE(v, i + 8);
  }
  t.writeUInt16LE(2, 8);
  entry(10, 0x110, 2, 13, 80);
  entry(22, 0x8769, 4, 1, 40);
  t.writeUInt16LE(2, 40);
  entry(42, 0xa434, 2, 17, 96);
  entry(54, 0x920a, 5, 1, 116);
  t.write('Canon EOS 6D', 80);
  t.write('EF50mm f/1.8 STM', 96);
  t.writeUInt32LE(500, 116);
  t.writeUInt32LE(10, 120);
  return t;
}
