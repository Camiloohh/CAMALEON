import type { BrushPreset } from '../types/brushes';
import { abrSampleToTipDataUrl, imageFileToBrushTipDataUrl, parseAbrBuffer } from './abrParser';

export async function readBrushFiles(fileList: ArrayLike<File>, tr = (es:string, _en:string) => es) {
  const added: BrushPreset[] = [];
  const errors: string[] = [];

  for (let i = 0; i < fileList.length; i++) {
    const file = fileList[i];
    const lower = file.name.toLowerCase();
    const baseName = file.name.replace(/\.[^.]+$/, '');

    try {
      if (lower.endsWith('.abr')) {
        const buf = await file.arrayBuffer();
        const parsed = parseAbrBuffer(buf, baseName);
        if (parsed.length === 0) {
          errors.push(`${file.name}: ${tr('sin puntas de pincel compatibles', 'no compatible brush tips found')}`);
        } else {
          for (let j = 0; j < Math.min(parsed.length, 24); j++) {
            const sample = parsed[j];
            const tipDataUrl = abrSampleToTipDataUrl(sample);
            if (!tipDataUrl) continue;
            added.push({
              id: `custom_abr_${Date.now()}_${i}_${j}`,
              name: sample.name || `${baseName} ${j + 1}`,
              category: 'custom',
              tipType: 'image',
              hardness: 100,
              spacing: sample.spacing || 0.12,
              angle: 0,
              roundness: 1,
              scatter: 0,
              sizeJitter: 0,
              angleJitter: 0,
              tipDataUrl,
              isCustom: true,
            });
          }
        }
      } else if (
        file.type.startsWith('image/') ||
        lower.endsWith('.png') ||
        lower.endsWith('.svg') ||
        lower.endsWith('.jpg') ||
        lower.endsWith('.jpeg') ||
        lower.endsWith('.webp')
      ) {
        const tipDataUrl = await imageFileToBrushTipDataUrl(file);
        if (tipDataUrl) {
          added.push({
            id: `custom_img_${Date.now()}_${i}`,
            name: baseName,
            category: 'custom',
            tipType: 'image',
            hardness: 100,
            spacing: 0.12,
            angle: 0,
            roundness: 1,
            scatter: 0,
            sizeJitter: 0,
            angleJitter: 0,
            tipDataUrl,
            isCustom: true,
          });
        }
      } else {
        errors.push(`${file.name}: ${tr('formato no soportado', 'unsupported format')}`);
      }
    } catch (err) {
      errors.push(`${file.name}: ${err instanceof Error ? err.message : tr('error al procesar', 'processing error')}`);
    }
  }
  return {added,errors};
}
