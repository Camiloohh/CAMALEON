// Bounded TIFF IFD shared by standalone DCP files and baseline DNG sensor metadata.
export function profileIfd(bytes: Uint8Array, magic: number) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.length);
  function check(ok: boolean): asserts ok {
    if (!ok) throw new Error('Directorio de perfil no válido.');
  }
  check(bytes.length >= 10);
  const le = v.getUint16(0) === 0x4949;
  const short = (p: number) => v.getUint16(p, le);
  const long = (p: number) => v.getUint32(p, le);
  check((le || short(0) === 0x4d4d) && short(2) === magic);
  const base = long(4);
  check(base >= 8 && base + 2 <= bytes.length);
  const count = short(base);
  check(count <= 2048 && base + 2 + 12 * count <= bytes.length);
  const entries = new Map<number, number>();
  for (let i = 0; i < count; i++) {
    const p = base + 2 + i * 12;
    entries.set(short(p), p);
  }
  const sizes = [0, 1, 1, 2, 4, 8, 1, 1, 2, 4, 8, 4, 8];
  function field(tag: number, limit: number) {
    const off = entries.get(tag);
    if (!off) return;
    const type = short(off + 2),
      size = sizes[type],
      n = long(off + 4);
    check(!!size && n > 0 && n <= limit);
    const p = n * size <= 4 ? off + 8 : long(off + 8);
    check(p >= 8 && p + n * size <= bytes.length);
    return { p, n, type, size };
  }
  return {
    has: (tag: number) => entries.has(tag),
    // UNDEFINED tags have their own packed layout but share the IFD byte order.
    block(tag: number, limit: number) {
      const f = field(tag, limit);
      check(!!f && f.type === 7);
      const data = new DataView(bytes.buffer, bytes.byteOffset + f.p, f.n);
      function range(offset: number, size: number) {
        check(offset >= 0 && offset + size <= f!.n);
      }
      return {
        size: f.n,
        short(i: number) {
          range(i, 2);
          return data.getUint16(i, le);
        },
        long(i: number) {
          range(i, 4);
          return data.getUint32(i, le);
        },
        float(i: number) {
          range(i, 4);
          return data.getFloat32(i, le);
        },
        rational(i: number) {
          range(i, 8);
          const den = data.getUint32(i + 4, le);
          check(den > 0);
          return data.getUint32(i, le) / den;
        },
      };
    },
    text(tag: number) {
      const f = field(tag, 1024);
      if (!f) return '';
      check(f.type === 2 || f.type === 1);
      return new TextDecoder()
        .decode(bytes.subarray(f.p, f.p + f.n))
        .split('\0')[0]
        .trim();
    },
    numbers(tag: number, limit = 16, types = [1, 3, 4, 5, 10, 11]) {
      const f = field(tag, limit);
      if (!f) return [];
      check(types.includes(f.type));
      const result: number[] = [];
      for (let i = 0; i < f.n; i++) {
        const p = f.p + i * f.size;
        const x =
          f.type === 1
            ? v.getUint8(p)
            : f.type === 3
              ? short(p)
              : f.type === 4
                ? long(p)
                : f.type === 5
                  ? long(p) / long(p + 4)
                  : f.type === 10
                    ? v.getInt32(p, le) / v.getInt32(p + 4, le)
                    : v.getFloat32(p, le);
        check(Number.isFinite(x));
        result.push(x);
      }
      return result;
    },
  };
}
