import { FontPickerDropdown } from '../Common/FontPickerDropdown';
import { FontWeightDropdown } from '../Common/FontWeightDropdown';
import { AlignCenter, AlignLeft, AlignRight, Upload } from 'lucide-react';
import type { ToolOptionsBarProps } from './types';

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
  return (
    <div className="flex items-center gap-2.5 shrink-0">
      <div className="flex items-center gap-1.5">
        <span className="text-[11px] text-neutral-400">Fuente:</span>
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
          title="Instalar y gestionar fuentes"
        >
          <Upload className="w-3 h-3 stroke-[2.5]" />
          <span>Instalar</span>
        </button>
      </div>

      <div className="flex items-center gap-1.5 pl-1.5 border-l border-neutral-800">
        <span className="text-[11px] text-neutral-400">Peso:</span>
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

      <div className="flex items-center gap-1 pl-1.5 border-l border-neutral-800">
        <span className="text-[11px] text-neutral-400">Tamaño:</span>
        <input
          type="number"
          min="8"
          max="300"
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
          className="w-14 px-1.5 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white font-mono"
        />
        <span className="text-[11px] text-neutral-500">px</span>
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
          title="Color de texto"
        />
      </div>

      <div className="flex items-center bg-neutral-800 rounded p-0.5">
        {(['left', 'center', 'right'] as const).map(align => {
          const currentAlign =
            selectedVectorObject?.type === 'text'
              ? selectedVectorObject.textAlign || 'left'
              : settings.textAlign;
          return (
            <button
              key={align}
              type="button"
              aria-label={`Alinear texto a la ${align === 'left' ? 'izquierda' : align === 'center' ? 'centro' : 'derecha'}`}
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
              title={`Alinear a la ${align === 'left' ? 'izquierda' : align === 'center' ? 'centro' : 'derecha'}`}
            >
              {align === 'left' && <AlignLeft className="w-3.5 h-3.5" />}
              {align === 'center' && <AlignCenter className="w-3.5 h-3.5" />}
              {align === 'right' && <AlignRight className="w-3.5 h-3.5" />}
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-1 pl-2 border-l border-neutral-800" title="Tracking / Interletrado (px)">
        <span className="text-[11px] text-neutral-400">Tracking:</span>
        <input
          type="number"
          data-testid="text-tracking-input"
          min="-10"
          max="50"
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
          className="w-12 px-1 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white font-mono"
        />
        <span className="text-[11px] text-neutral-500">px</span>
      </div>

      <div className="flex items-center gap-1 pl-2 border-l border-neutral-800" title="Interlineado (multiplicador de renglón)">
        <span className="text-[11px] text-neutral-400">Interlineado:</span>
        <input
          type="number"
          data-testid="text-line-height-input"
          min="0.6"
          max="3"
          step="0.05"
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
          className="w-14 px-1 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white font-mono"
        />
        <span className="text-[11px] text-neutral-500">×</span>
      </div>

      <div className="flex items-center gap-1 pl-2 border-l border-neutral-800" title="Espaciado entre palabras en px">
        <span className="text-[11px] text-neutral-400">Palabras:</span>
        <input
          type="number"
          min="0"
          max="50"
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
          className="w-12 px-1 py-0.5 bg-neutral-800 border border-neutral-700 rounded text-[11px] text-white font-mono"
        />
        <span className="text-[11px] text-neutral-500">px</span>
      </div>
    </div>
  );
}
