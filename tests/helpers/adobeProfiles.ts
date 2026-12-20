// Synthetic tags only. No third-party profiles or photographs are distributed.
type Entry = [number, number, number[]];
export function sampleDirectory(entries: Entry[], le = true, magic = 0x4352) {
  const buf = Buffer.alloc(4096);
  const v = new DataView(buf.buffer, buf.byteOffset, buf.length);
  const u16 = (p: number, x: number) => v.setUint16(p, x, le);
  const u32 = (p: number, x: number) => v.setUint32(p, x, le);
  u16(0, le ? 0x4949 : 0x4d4d);
  u16(2, magic);
  u32(4, 8);
  u16(8, entries.length);
  let next = 14 + entries.length * 12;
  entries.forEach(([tag, kind, values], i) => {
    const p = 10 + i * 12;
    u16(p, tag);
    u16(p + 2, kind);
    u32(p + 4, values.length);
    const step = kind <= 2 || kind === 7 ? 1 : kind === 3 ? 2 : kind === 10 || kind === 5 ? 8 : 4;
    const size = step * values.length;
    let offset = p + 8;
    if (size > 4) {
      offset = next;
      u32(p + 8, offset);
      next += size + (size % 2);
    }
    for (const x of values) {
      if (step === 1) v.setUint8(offset, x);
      else if (step === 2) u16(offset, x);
      else if (kind === 11) v.setFloat32(offset, x, le);
      else if (step === 8) {
        u32(offset, Math.round(x * 100000));
        u32(offset + 4, 100000);
      } else u32(offset, x);
      offset += step;
    }
  });
  return buf.subarray(0, next);
}
export function sampleDcp(le = true) {
  return sampleDirectory(
    [
      [50936, 2, [...Buffer.from('Estudio\0')]],
      [50940, 11, [0, 0, 0.5, 0.76, 1, 1]],
      [50981, 4, [1, 2, 2]],
      [50982, 11, [0, 1, 1, 0, 0.55, 1, 0, 1, 1, 0, 0.55, 1]],
      [51108, 4, [1]],
    ],
    le
  );
}

export function sampleLcp(fish = false) {
  const tag = fish ? 'FisheyeModel' : 'PerspectiveModel';
  const model = (mm: number, k: number) => `<rdf:li c:FocalLength="${mm}" c:LensPrettyName="Zoom 18–55">
  <c:${tag} c:FocalLengthX=".6" c:FocalLengthY=".6" c:ImageXCenter=".49" c:RadialDistortParam1="${k}">
    <c:VignetteModel><c:VignetteModelParam1>-0.4</c:VignetteModelParam1></c:VignetteModel>
    <c:ChromaticRedGreenModel c:ScaleFactor="1.01"/>
    <c:ChromaticBlueGreenModel c:ScaleFactor=".99"/>
  </c:${tag}></rdf:li>`;
  return Buffer.from(`<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns:c="http://ns.adobe.com/photoshop/1.0/camera-profile">
 <rdf:Seq>${model(18, -0.2)}${model(55, -0.01)}</rdf:Seq></rdf:RDF>`);
}

export function sampleDng(mosaic = false) {
  const bytes = mosaic ? 4 : 12;
  const tags: Entry[] = [
    [256, 4, [2]],
    [257, 4, [2]],
    [258, 3, [8]],
    [259, 3, [1]],
    [262, 3, [mosaic ? 32803 : 34892]],
    [273, 4, [0]],
    [277, 3, [mosaic ? 1 : 3]],
    [278, 4, [2]],
    [279, 4, [bytes]],
    [33421, 3, [2, 2]],
    [33422, 1, [0, 1, 1, 2]],
    [50706, 1, [1, 4, 0, 0]],
    [50708, 2, [...Buffer.from('Studio\0')]],
    [50728, 5, [1, 1, 1]],
  ];
  tags[5][2][0] = sampleDirectory(tags).length;
  return Buffer.concat([sampleDirectory(tags, true, 42), Buffer.alloc(bytes, 64)]);
}

export function hdrEntries(le = true): Entry[] {
  const id = [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const range = new DataView(new ArrayBuffer(8));
  range.setUint16(0, 1, le);
  range.setUint16(2, 1, le);
  range.setFloat32(4, 8, le);
  return [
    [52551, 7, [...new Uint8Array(range.buffer)]],
    [50778, 3, [17]],
    [50779, 3, [23]],
    [52529, 3, [21]],
    [50721, 10, id],
    [50722, 10, id],
    [52531, 10, id],
    [50937, 4, [1, 2, 1]],
    [50938, 11, [0, 1, 1, 0, 0, 1]],
    [50939, 11, [0, 1, 1, 0, 0.5, 1]],
    [52537, 11, [0, 1, 1, 0, 1, 1]],
    [51109, 10, [3]],
    [50940, 11, [0, 0, 0.5, 0.5, 0.9, 0.9]],
  ];
}
export function sampleHdrDcp(le = true) {
  return sampleDirectory(hdrEntries(le), le);
}
