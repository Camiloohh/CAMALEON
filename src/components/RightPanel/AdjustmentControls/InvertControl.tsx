import React from 'react';
import { InvertData } from '../../../types/adjustments';
import { Sliders } from 'lucide-react';
import { useI18n } from '../../../i18n/useI18n';

interface Props {
  data: InvertData;
}

export const InvertControl: React.FC<Props> = () => {
  const { tr } = useI18n();
  return (
    <div className="space-y-3 bg-neutral-950/40 p-3 rounded border border-neutral-800 text-center">
      <div className="w-8 h-8 rounded-full bg-neutral-800 border border-neutral-700 flex items-center justify-center mx-auto text-neutral-300">
        <Sliders className="w-4 h-4" />
      </div>
      <p className="text-xs font-semibold text-neutral-200">{tr('Capa de Invertir', 'Invert Layer')}</p>
      <p className="text-[11px] text-neutral-400 leading-relaxed">
        {tr(
          'Invierte todos los valores de color y luminosidad de las capas inferiores, creando un negativo visual completo. No requiere parámetros adicionales.',
          'Inverts all color and brightness values of the layers below, creating a complete negative. No additional parameters required.'
        )}
      </p>
    </div>
  );
};
