import { CropBox } from '../../types/editor';
import { Magnet, Check, X, Crop } from 'lucide-react';
import type { ToolOptionsBarProps } from './types';
import { StyledSelect } from '../Common/StyledSelect';
import { NumberStepper } from '../Common/NumberStepper';
import { useI18n } from '../../i18n/useI18n';

type Props = Pick<ToolOptionsBarProps,
  'cropBox' | 'onUpdateCropBox' | 'onApplyCrop' | 'onCancelCrop' | 'snapConfig'
  | 'onUpdateSnapConfig'
>;

export function CropOptions({
  cropBox,
  onUpdateCropBox,
  onApplyCrop,
  onCancelCrop,
  snapConfig,
  onUpdateSnapConfig,
}: Props) {
  const { tr } = useI18n();
  return (
    <div className="flex items-center gap-3 shrink-0">
      <div className="flex items-center gap-1.5 text-[var(--camaleon-accent)] font-semibold text-[11px]">
        <Crop className="w-3.5 h-3.5" />
        <span>{tr('Recorte:', 'Crop:')}</span>
      </div>

      {/* Aspect ratio presets */}
      <div className="flex items-center gap-1.5">
        <span className="text-[11px] text-neutral-400">{tr('Proporción:', 'Aspect:')}</span>
        <StyledSelect
          ariaLabel={tr('Proporción de recorte', 'Crop aspect ratio')}
          testId="crop-aspect-ratio-select"
          size="xs"
          value={cropBox?.aspectRatio || 'free'}
          onChange={raw => {
            const ratio: NonNullable<CropBox['aspectRatio']> =
              raw === '1:1' ||
              raw === '16:9' ||
              raw === '4:3' ||
              raw === '9:16' ||
              raw === 'original'
                ? raw
                : 'free';
            if (!cropBox || !onUpdateCropBox) return;
            let newW = cropBox.width;
            let newH = cropBox.height;
            if (ratio === '1:1') {
              const size = Math.min(newW, newH);
              newW = size;
              newH = size;
            } else if (ratio === '16:9') {
              newH = Math.round(newW * (9 / 16));
            } else if (ratio === '4:3') {
              newH = Math.round(newW * (3 / 4));
            } else if (ratio === '9:16') {
              newH = Math.round(newW * (16 / 9));
            }
            onUpdateCropBox({ aspectRatio: ratio, width: newW, height: newH });
          }}
          minMenuWidth={185}
          className="w-[155px]"
          options={[
            { value: 'free', label: tr('Libre (Personalizada)', 'Free (Custom)') },
            { value: '1:1', label: tr('1:1 (Cuadrado)', '1:1 (Square)') },
            { value: '16:9', label: tr('16:9 (Panorámico)', '16:9 (Widescreen)') },
            { value: '4:3', label: tr('4:3 (Estándar)', '4:3 (Standard)') },
            { value: '9:16', label: tr('9:16 (Vertical / Stories)', '9:16 (Vertical / Stories)') },
          ]}
        />
      </div>

      {/* Specific Resolution Inputs (Width x Height px) */}
      <div className="flex items-center gap-2 pl-2 border-l border-neutral-800">
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-neutral-400">{tr('Ancho:', 'Width:')}</span>
          <NumberStepper
            size="xs"
            ariaLabel={tr('Ancho de recorte', 'Crop width')}
            min={20}
            max={10000}
            unit="px"
            value={cropBox ? Math.round(cropBox.width) : 800}
            onChange={e => {
              const w = Math.max(20, Number(e.target.value));
              if (!cropBox || !onUpdateCropBox) return;
              let h = cropBox.height;
              if (cropBox.aspectRatio === '1:1') h = w;
              else if (cropBox.aspectRatio === '16:9') h = Math.round(w * (9 / 16));
              else if (cropBox.aspectRatio === '4:3') h = Math.round(w * (3 / 4));
              else if (cropBox.aspectRatio === '9:16') h = Math.round(w * (16 / 9));
              onUpdateCropBox({ width: w, height: h });
            }}
            className="w-[104px]"
          />
        </div>

        <span className="text-neutral-500 text-[11px]">×</span>

        <div className="flex items-center gap-1.5">
          <span className="text-[11px] text-neutral-400">{tr('Alto:', 'Height:')}</span>
          <NumberStepper
            size="xs"
            ariaLabel={tr('Alto de recorte', 'Crop height')}
            min={20}
            max={10000}
            unit="px"
            value={cropBox ? Math.round(cropBox.height) : 600}
            onChange={e => {
              const h = Math.max(20, Number(e.target.value));
              if (!cropBox || !onUpdateCropBox) return;
              let w = cropBox.width;
              if (cropBox.aspectRatio === '1:1') w = h;
              else if (cropBox.aspectRatio === '16:9') w = Math.round(h * (16 / 9));
              else if (cropBox.aspectRatio === '4:3') w = Math.round(h * (4 / 3));
              else if (cropBox.aspectRatio === '9:16') w = Math.round(h * (9 / 16));
              onUpdateCropBox({ width: w, height: h });
            }}
            className="w-[104px]"
          />
        </div>
      </div>

      {/* Quick preset buttons */}
      <div className="flex items-center gap-1 pl-1">
        <button
          onClick={() => onUpdateCropBox?.({ width: 1080, height: 1080, aspectRatio: '1:1' })}
          className="px-1.5 py-0.5 bg-neutral-800 hover:bg-neutral-700 rounded text-[11px] text-neutral-300"
          title={tr('Resolución 1080x1080 (Cuadrado)', '1080×1080 resolution (Square)')}
        >
          1080²
        </button>
        <button
          onClick={() => onUpdateCropBox?.({ width: 1920, height: 1080, aspectRatio: '16:9' })}
          className="px-1.5 py-0.5 bg-neutral-800 hover:bg-neutral-700 rounded text-[11px] text-neutral-300"
          title={tr('Resolución 1920x1080 (FHD)', '1920×1080 resolution (FHD)')}
        >
          1920×1080
        </button>
        <button
          onClick={() => onUpdateCropBox?.({ width: 1080, height: 1920, aspectRatio: '9:16' })}
          className="px-1.5 py-0.5 bg-neutral-800 hover:bg-neutral-700 rounded text-[11px] text-neutral-300"
          title={tr('Resolución 1080x1920 (Vertical)', '1080×1920 resolution (Vertical)')}
        >
          1080×1920
        </button>
      </div>

      {/* Smart Snap toggle */}
      {onUpdateSnapConfig && (
        <div className="flex items-center gap-1 pl-2 border-l border-neutral-800">
          <button
            type="button"
            data-testid="crop-snap-toggle"
            onClick={() => {
              const active = Boolean(snapConfig?.enabled ?? true);
              onUpdateSnapConfig(
                active
                  ? { enabled: false }
                  : { enabled: true, snapToCanvas: true }
              );
            }}
            className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition cursor-pointer ${
              (snapConfig?.enabled ?? true)
                ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/60 text-[var(--camaleon-accent)]'
                : 'bg-neutral-800 border-neutral-700 text-neutral-400 hover:text-neutral-200'
            }`}
            title={tr('Ajustar recorte automáticamente a los bordes del lienzo, guías y objetos (Ctrl para omitir)', 'Snap crop automatically to canvas edges, guides, and objects (Ctrl to bypass)')}
          >
            <Magnet className="w-3.5 h-3.5" />
            <span>{tr('Ajustar', 'Snap')}</span>
          </button>
        </div>
      )}

      {/* Action buttons: Apply Crop and Cancel */}
      <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
        <button
          onClick={onApplyCrop}
          className="flex items-center gap-1 px-3 py-1 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] font-bold rounded text-[11px] shadow-sm transition active:scale-95"
          title={tr('Confirmar y recortar el lienzo', 'Confirm and crop canvas')}
        >
          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
          <span>{tr('Aplicar Recorte', 'Apply Crop')}</span>
        </button>
        <button
          onClick={onCancelCrop}
          className="flex items-center gap-1 px-2.5 py-1 bg-neutral-800 hover:bg-neutral-700 text-neutral-300 hover:text-white rounded text-[11px] transition"
          title={tr('Cancelar modo de recorte', 'Cancel crop mode')}
        >
          <X className="w-3.5 h-3.5" />
          <span>{tr('Cancelar', 'Cancel')}</span>
        </button>
      </div>
    </div>
  );
}
