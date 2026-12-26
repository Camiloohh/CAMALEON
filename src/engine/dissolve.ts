import { dissolveHash } from '../utils/blendModes';
import { canvasPixelOptions } from '../utils/imageColorManagement';

// Canvas2D has no dissolve operator. Threshold coverage on the temporary
// silhouette, after masks, including opacity exactly once. Never touch source tiles.
export function dissolveSilhouette(canvas: HTMLCanvasElement, opacity: number, offsetY: number) {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Missing dissolve context');
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height, canvasPixelOptions(ctx));
  dissolveAlpha(image.data, canvas.width, opacity, offsetY);
  ctx.putImageData(image, 0, 0);
}

export function dissolveAlpha(data: Uint8ClampedArray, width: number, opacity: number, offsetY: number) {
  for (let i = 3, p = 0; i < data.length; i += 4, p++) {
    const a = data[i] * opacity;
    if (a <= 0 || (a < 255 && dissolveHash(p % width, offsetY + Math.floor(p / width)) * 255 >= a)) {
      data[i] = 0;
    } else {
      data[i] = 255;
    }
  }
}
