import { FontPickerDropdown } from '../Common/FontPickerDropdown';
import { FontWeightDropdown } from '../Common/FontWeightDropdown';
import { AlignCenter, AlignLeft, AlignRight, Upload } from 'lucide-react';
import type { ToolOptionsBarProps } from './types';
import { NumberStepper } from '../Common/NumberStepper';
import { useI18n } from '../../i18n/useI18n';

type Props = Pick<ToolOptionsBarProps,
  'settings' | 'onUpdateSettings' | 'selectedVectorObject' | 'customFonts'
  | 'onOpenFontsModal' | 'onUpdateSelectedVectorObject'
>;

export function TextOptions({
  settings,
  onUpdateSettings,
  selectedVectorObject,
  customFonts,
  onOpenFontsModal,
  onUpdateSelectedVectorObject,
}: Props) {
  const { tr } = useI18n();
  return (
    <div className="flex items-center gap-2.5 shrink-0">
      <div className="flex items-center gap-1.5">
        <span className="text-[11px] text-neutral-400">{tr('Fuente:', 'Font:')}</span>
        <FontPickerDropdown
          variant="compact"
          testId="header-font-picker"
          value={
            selectedVectorObject?.type === 'text'
              ? selectedVectorObject.fontFamily || settings.fontFamily
              : settings.fontFamily
          }
          onChange={fontFamily => {
            onUpdateSettings({ fontFamily });
            if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
              onUpdateSelectedVectorObject(
                selectedVectorObject.id,
                { fontFamily },
                'Cambiar Tipografía'
              );
            }
          }}
          customFonts={customFonts}
          onOpenFontsModal={onOpenFontsModal}
        />

        <button
          type="button"
          data-testid="header-fonts-install-btn"
          onClick={() => onOpenFontsModal?.()}
          className="flex items-center gap-1 px-2.5 py-0.5 bg-[var(--camaleon-accent)] hover:brightness-110 text-[var(--camaleon-accent-contrast)] rounded text-[11px] font-bold transition shrink-0 cursor-pointer"
          title={tr('Instalar y gestionar fuentes', 'Install and manage fonts')}
        >
          <Upload className="w-3 h-3 stroke-[2.5]" />
          <span>{tr('Instalar', 'Install')}</span>
        </button>
      </div>

      <div className="flex items-center gap-1.5 pl-1.5 border-l border-neutral-800">
        <span className="text-[11px] text-neutral-400">{tr('Peso:', 'Weight:')}</span>
        <FontWeightDropdown
          variant="compact"
          testId="header-font-weight-picker"
          fontFamily={
            selectedVectorObject?.type === 'text'
              ? selectedVectorObject.fontFamily || settings.fontFamily
              : settings.fontFamily
          }
          value={
            selectedVectorObject?.type === 'text'
              ? selectedVectorObject.fontWeight || settings.fontWeight
              : settings.fontWeight
          }
          onChange={fontWeight => {
            onUpdateSettings({ fontWeight });
            if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
              onUpdateSelectedVectorObject(
                selectedVectorObject.id,
                { fontWeight },
                'Cambiar Peso Tipográfico'
              );
            }
          }}
        />
      </div>

      <div className="flex items-center gap-1.5 pl-1.5 border-l border-neutral-800">
        <span className="text-[11px] text-neutral-400">{tr('Tamaño:', 'Size:')}</span>
        <NumberStepper
          size="xs"
          ariaLabel={tr('Tamaño de fuente', 'Font size')}
          min={8}
          max={300}
          unit="px"
          value={
            selectedVectorObject?.type === 'text'
              ? selectedVectorObject.fontSize || settings.fontSize
              : settings.fontSize
          }
          onChange={e => {
            const fontSize = Math.max(8, Number(e.target.value));
            onUpdateSettings({ fontSize });
            if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
              onUpdateSelectedVectorObject(
                selectedVectorObject.id,
                { fontSize },
                'Cambiar Tamaño de Fuente'
              );
            }
          }}
          className="w-[96px]"
        />
      </div>

      <div className="flex items-center gap-1.5 pl-1.5 border-l border-neutral-800">
        <span className="text-[11px] text-neutral-400">Color:</span>
        <input
          type="color"
          value={
            selectedVectorObject?.type === 'text' && selectedVectorObject.fill !== 'none'
              ? selectedVectorObject.fill
              : settings.textColor
          }
          onChange={e => {
            const textColor = e.target.value;
            onUpdateSettings({ textColor });
            if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
              onUpdateSelectedVectorObject(
                selectedVectorObject.id,
                { fill: textColor },
                'Color de Texto'
              );
            }
          }}
          className="w-5 h-5 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
          title={tr('Color de texto', 'Text color')}
        />
      </div>

      <div className="flex items-center bg-neutral-800 rounded p-0.5">
        {(['left', 'center', 'right'] as const).map(align => {
          const currentAlign =
            selectedVectorObject?.type === 'text'
              ? selectedVectorObject.textAlign || 'left'
              : settings.textAlign;
          const alignLabel = align === 'left' ? tr('izquierda', 'left') : align === 'center' ? tr('centro', 'center') : tr('derecha', 'right');
          return (
            <button
              key={align}
              type="button"
              aria-label={tr(`Alinear texto a la ${alignLabel}`, `Align text ${alignLabel}`)}
              aria-pressed={currentAlign === align}
              onClick={() => {
                onUpdateSettings({ textAlign: align });
                if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
                  onUpdateSelectedVectorObject(
                    selectedVectorObject.id,
                    { textAlign: align },
                    'Alinear Texto'
                  );
                }
              }}
              className={`p-1 rounded ${
                currentAlign === align ? 'bg-neutral-700 text-white' : 'text-neutral-400 hover:text-white'
              }`}
              title={tr(`Alinear a la ${alignLabel}`, `Align ${alignLabel}`)}
            >
              {align === 'left' && <AlignLeft className="w-3.5 h-3.5" />}
              {align === 'center' && <AlignCenter className="w-3.5 h-3.5" />}
              {align === 'right' && <AlignRight className="w-3.5 h-3.5" />}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800" title={tr('Tracking / Interletrado (px)', 'Tracking / Letter spacing (px)')}>
        <span className="text-[11px] text-neutral-400">Tracking:</span>
        <NumberStepper
          size="xs"
          ariaLabel={tr('Tracking / Interletrado', 'Tracking / Letter spacing')}
          dataTestId="text-tracking-input"
          min={-10}
          max={selectedVectorObject?.textPathData ? 200 : 50}
          unit="px"
          value={
            selectedVectorObject?.type === 'text'
              ? selectedVectorObject.letterSpacing ?? 0
              : settings.letterSpacing ?? 0
          }
          onChange={e => {
            const val = Number(e.target.value);
            onUpdateSettings({ letterSpacing: val });
            if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
              onUpdateSelectedVectorObject(selectedVectorObject.id, { letterSpacing: val }, 'Ajustar Tracking');
            }
          }}
          className="w-[92px]"
        />
      </div>

      <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800" title={tr('Interlineado (multiplicador de renglón)', 'Line height (multiplier)')}>
        <span className="text-[11px] text-neutral-400">{tr('Interlineado:', 'Leading:')}</span>
        <NumberStepper
          size="xs"
          ariaLabel={tr('Interlineado', 'Line height')}
          dataTestId="text-line-height-input"
          min={0.6}
          max={3}
          step={0.05}
          unit="×"
          value={
            selectedVectorObject?.type === 'text'
              ? selectedVectorObject.lineHeight ?? 1.25
              : settings.lineHeight ?? 1.25
          }
          onChange={e => {
            const val = Number(e.target.value);
            onUpdateSettings({ lineHeight: val });
            if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
              onUpdateSelectedVectorObject(selectedVectorObject.id, { lineHeight: val }, 'Ajustar Interlineado');
            }
          }}
          className="w-[96px]"
        />
      </div>

      <div className="flex items-center gap-1.5 pl-2 border-l border-neutral-800" title={tr('Espaciado entre palabras en px', 'Word spacing in px')}>
        <span className="text-[11px] text-neutral-400">{tr('Palabras:', 'Words:')}</span>
        <NumberStepper
          size="xs"
          ariaLabel={tr('Espaciado entre palabras', 'Word spacing')}
          min={0}
          max={50}
          unit="px"
          value={
            selectedVectorObject?.type === 'text'
              ? selectedVectorObject.wordSpacing ?? 0
              : settings.wordSpacing ?? 0
          }
          onChange={e => {
            const val = Number(e.target.value);
            onUpdateSettings({ wordSpacing: val });
            if (selectedVectorObject?.type === 'text' && onUpdateSelectedVectorObject) {
              onUpdateSelectedVectorObject(selectedVectorObject.id, { wordSpacing: val }, 'Ajustar Espaciado');
            }
          }}
          className="w-[92px]"
        />
      </div>
    </div>
  );
}
