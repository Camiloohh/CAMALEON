import { encodeExr } from '../utils/codecs/exrCodec';
import { BUILTIN_COLOR_PROFILES, mulMat3, mulMat3Vec } from '../utils/colorManagement/iccProfiles';
import { linearProfileTransform } from './rawAssets';
import { exposureGains } from './rawColor';
import type { CameraRawData } from './cameraRaw';

type Source = {
  width: number;
  height: number;
  readRect(x: number, y: number, width: number, height: number): Uint8ClampedArray;
};

// Read the layer before the SDR preview, smart filters, masks and display transform.
export function exportProfileExr(source: Source, d: CameraRawData) {
  const p = d.cameraProfile;
  if (!p?.hdr) throw new Error('Selecciona un DCP HDR.');
  const transform = linearProfileTransform(p, exposureGains(d));
  const spaces = BUILTIN_COLOR_PROFILES;
  const toLinearSrgb = mulMat3(spaces.srgb.xyzD50ToRgb, spaces[p.hdr.working].rgbToXyzD50);
  const { width, height } = source;
  const row = new Float32Array(width * 4);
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
