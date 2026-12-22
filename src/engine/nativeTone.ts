import type { SmartFilterData } from '../types/adjustments';
import { monotoneCurve, buildBrightnessContrastCurve, buildLevelsCurve } from '../utils/adjustmentEngine';
import {
  BUILTIN_COLOR_PROFILES,
  decodeTrcChannel,
  encodeTrcChannel,
} from '../utils/colorManagement/iccProfiles';
import { clip } from './highPrecision';

// The same continuous functions drive adjustment layers, smart filters and
// destructive edits. Avoid the 256-entry LUT in the native precision path.
export function nativeTone(d: SmartFilterData, id: keyof typeof BUILTIN_COLOR_PROFILES) {
  // Device links mix RGB channels. A separable curve would silently ignore the cube.
  if (d.type === 'curves' && d.lookupRGB) return;
  if (d.type === 'invert') return (v: number) => 1 - v;
  if (d.type !== 'curves' && d.type !== 'levels' && d.type !== 'brightness-contrast') return;
  const curves =
    d.type === 'curves' ? [d.rgb, d.red, d.green, d.blue].map((points) => monotoneCurve(points)) : null;
  const curve =
    d.type === 'levels'
      ? buildLevelsCurve(d)
      : d.type === 'brightness-contrast'
        ? buildBrightnessContrastCurve(d)
        : null;
  const trc = BUILTIN_COLOR_PROFILES[id].trc;
  const channel = d.type === 'levels' && d.channel ? ['red', 'green', 'blue'].indexOf(d.channel) : -1;
  return (v: number, c: number) => {
    if (channel !== -1 && channel !== c) return v;
    const x = encodeTrcChannel(v, trc) * 255;
    const value = curves ? curves[0](curves[c + 1](x)) : curve!(x);
    return decodeTrcChannel(value / 255, trc) + (v - clip(v));
  };
}
