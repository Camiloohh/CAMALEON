import { unzlibSync } from 'fflate';

function check(valid: boolean): asserts valid {
  if (!valid) throw new Error('Bloque TIFF incompleto o dañado.');
}

// TIFF 6.0 §§13–14. Codes are MSB first in either byte order. TIFF changes
// width one dictionary entry earlier than GIF and resets per strip/tile.
function lzw(input: Uint8Array, length: number) {
  const out = new Uint8Array(length);
  const parent = new Uint16Array(4096),
    last = new Uint8Array(4096),
    stack = new Uint8Array(4096);
  let width = 9,
    bit = 0,
    offset = 0,
    next = 258,
    previous = -1,
    first = 0;
  while (bit + width <= input.length * 8) {
    const p = bit >>> 3;
    const word = (input[p] << 16) | (input[p + 1] << 8) | input[p + 2];
    const code = (word >>> (24 - width - (bit & 7))) & ((1 << width) - 1);
    bit += width;
    if (code === 257) break;
    if (code === 256) {
      width = 9;
      next = 258;
      previous = -1;
      continue;
    }
    check(code <= next && (previous >= 0 || code < 256));
    let cursor = code,
      n = 0;
    if (cursor === next) {
      stack[n++] = first;
      cursor = previous;
    }
    while (cursor >= 258) {
      stack[n++] = last[cursor];
      cursor = parent[cursor];
    }
    first = cursor;
    check(offset + n < length);
    out[offset++] = first;
    while (n) out[offset++] = stack[--n];
    if (previous >= 0 && next < 4096) {
      parent[next] = previous;
      last[next++] = first;
      if (width < 12 && next === (1 << width) - 1) width++;
    }
    previous = code;
  }
  check(offset === length);
  return out;
}

function packBits(input: Uint8Array, length: number) {
  const out = new Uint8Array(length);
  let i = 0,
    o = 0;
  while (i < input.length && o < length) {
    const n = input[i++];
    if (n === 128) continue;
    const count = n > 128 ? 257 - n : n + 1;
    check(o + count <= length && i + (n > 128 ? 1 : count) <= input.length);
    if (n > 128) out.fill(input[i++], o, o + count);
    else {
      out.set(input.subarray(i, i + count), o);
      i += count;
    }
    o += count;
  }
  check(o === length);
  return out;
}

export function unpackBlock(input: Uint8Array, compression: number, size: number) {
  if (compression === 1) {
    check(input.length >= size);
    return input.subarray(0, size);
  }
  if (compression === 5) return lzw(input, size);
  if (compression === 32773) return packBits(input, size);
  if (compression === 8 || compression === 32946) {
    const result = unzlibSync(input, { out: new Uint8Array(size + 1) });
    check(result.length === size);
    return result;
  }
  throw new Error('Códec TIFF no compatible (' + compression + ').');
}

// Predictor 3 stores byte planes, most significant first, with differencing
// continuing across plane boundaries. Predictor 2 works on complete samples.
export function undoPredictor(
  row: Uint8Array,
  predictor: number,
  channels: number,
  bytes: number,
  le: boolean
) {
  const view = new DataView(row.buffer, row.byteOffset, row.length);
  if (predictor === 2) {
    const stride = channels * bytes;
    for (let i = stride; i < row.length; i += bytes) {
      if (bytes === 1) row[i] += row[i - stride];
      else view.setUint16(i, view.getUint16(i, le) + view.getUint16(i - stride, le), le);
    }
  } else if (predictor === 3) {
    for (let i = channels; i < row.length; i++) row[i] += row[i - channels];
    const copy = row.slice(),
      samples = row.length / bytes;
    for (let i = 0; i < samples; i++)
      for (let b = 0; b < bytes; b++) row[i * bytes + b] = copy[(le ? bytes - 1 - b : b) * samples + i];
  }
  return view;
}
