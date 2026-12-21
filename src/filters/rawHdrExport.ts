import { encodeExr } from '../utils/codecs/exrCodec';
import { BUILTIN_COLOR_PROFILES, mulMat3, mulMat3Vec } from '../utils/colorManagement/iccProfiles';
import { linearAt } from '../engine/highPrecision';
import type { TiledSurface } from '../engine/TiledSurface';
import { linearProfileTransform, sceneProfileTransform } from './rawAssets';
import { exposureGains } from './rawColor';
import type { CameraRawData } from './cameraRaw';

type Source = {
  width: number;
  height: number;
  readRect(x: number, y: number, width: number, height: number): Uint8ClampedArray;
};

// Read the layer before the SDR preview, smart filters, masks and display transform.
export function exportProfileExr(source: Source | TiledSurface, d: CameraRawData) {
  const p = d.cameraProfile;
  if (!p?.hdr) throw new Error('Selecciona un DCP HDR.');
  const transform = linearProfileTransform(p, exposureGains(d));
  const spaces = BUILTIN_COLOR_PROFILES;
  const toLinearSrgb = mulMat3(spaces.srgb.xyzD50ToRgb, spaces[p.hdr.working].rgbToXyzD50);
  const { width, height } = source;
  const row = new Float32Array(width * 4);
  if ('precision' in source && source.precision) {
    const plane = source.precision;
    const scene = sceneProfileTransform(p, exposureGains(d));
    const fill = new Uint8ClampedArray(source.defaultFill);
    return encodeExr(null, width, height, { pixelType: 'float' }, y => {
      for (const hit of source.getTilesInRect(0, y, width, 1)) {
        const tile = source.tiles.get(hit.key);
        const data = tile ? plane.resolve(source, hit.key, tile) : fill;
        for (let x = 0; x < hit.width; x++) {
          const at = tile ? (hit.localY * hit.width + x) * 4 : 0;
          const read = (c: number) => linearAt(data, at, c, plane.profile);
          const i = (hit.x + x) * 4;
          row.set(mulMat3Vec(toLinearSrgb, scene(read(0), read(1), read(2))), i);
          row[i + 3] = read(3);
        }
      }
      return row;
    });
  }
  return encodeExr(null, width, height, { pixelType: 'float' }, (y) => {
    const pixels = source.readRect(0, y, width, 1);
    for (let i = 0; i < row.length; i += 4) {
      const rgb = transform(pixels[i], pixels[i + 1], pixels[i + 2]);
      row.set(mulMat3Vec(toLinearSrgb, rgb), i);
      row[i + 3] = pixels[i + 3] / 255;
    }
    return row;
  });
}
