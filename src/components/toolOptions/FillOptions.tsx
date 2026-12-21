import { RangeSlider } from '../Common/RangeSlider';
import type { ToolOptionsBarProps } from './types';
import { useI18n } from '../../i18n/useI18n';

type Props = Pick<ToolOptionsBarProps,
  'activeTool' | 'settings' | 'onUpdateSettings' | 'isEditingMask'
  | 'maskForegroundColor' | 'onMaskForegroundColorChange'
>;

export function FillOptions({
  activeTool,
  settings,
  onUpdateSettings,
  isEditingMask = false,
  maskForegroundColor = '#000000',
  onMaskForegroundColorChange,
}: Props) {
  const { tr } = useI18n();
  return (
    <>
      {/* Fill bucket options */}
      {activeTool === 'fill' && (
        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-neutral-400">
              {isEditingMask ? tr('Gris de Máscara:', 'Mask Gray:') : tr('Color de Relleno:', 'Fill Color:')}
            </span>
            {isEditingMask ? (
              <button
                type="button"
                onClick={() =>
                  onMaskForegroundColorChange?.(
                    maskForegroundColor.toLowerCase() === '#000000' ? '#ffffff' : '#000000'
                  )
                }
                style={{ backgroundColor: maskForegroundColor }}
                className="w-6 h-6 rounded border border-neutral-500"
                title={tr('Alternar Negro / Blanco', 'Toggle Black / White')}
              />
            ) : (
              <input
                type="color"
                value={settings.brushColor}
                onChange={e => onUpdateSettings({ brushColor: e.target.value })}
                className="w-6 h-6 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
              />
            )}
            <span className="font-mono text-[11px] text-neutral-300 uppercase">
              {isEditingMask ? maskForegroundColor : settings.brushColor}
            </span>
          </div>

          <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800">
            <span className="text-[11px] text-neutral-400">{tr('Tolerancia:', 'Tolerance:')}</span>
            <RangeSlider
              size="sm"
              min={0}
              max={100}
              value={settings.fillTolerance}
              unit="%"
              onValueChange={val => onUpdateSettings({ fillTolerance: val })}
              className="w-20"
            />
            <span className="font-mono text-[11px] text-neutral-200 w-8">{settings.fillTolerance}%</span>
          </div>
        </div>
      )}

      {/* Eyedropper options */}
      {activeTool === 'eyedropper' && (() => {
        const activeSampleHex = isEditingMask ? maskForegroundColor : settings.brushColor;
        return (
          <div className="flex items-center gap-2 shrink-0" data-testid="eyedropper-options">
            <span className="text-[11px] text-neutral-400">{tr('Color actual:', 'Current color:')}</span>
            <div
              data-testid="eyedropper-current-swatch"
              className="w-5 h-5 rounded border border-neutral-700"
              style={{ backgroundColor: activeSampleHex }}
            />
            <span
              data-testid="eyedropper-current-hex"
              className="font-mono text-[11px] text-neutral-200 uppercase"
            >
              {activeSampleHex}
            </span>
          </div>
        );
      })()}
    </>
  );
}
