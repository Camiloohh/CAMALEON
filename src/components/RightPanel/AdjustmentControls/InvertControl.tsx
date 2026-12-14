import React from 'react';
import { InvertData } from '../../../types/adjustments';
import { Sliders } from 'lucide-react';

interface Props {
  data: InvertData;
}

export const InvertControl: React.FC<Props> = () => {
  return (
    <div className="space-y-3 bg-neutral-950/40 p-3 rounded border border-neutral-800 text-center">
      <div className="w-8 h-8 rounded-full bg-neutral-800 border border-neutral-700 flex items-center justify-center mx-auto text-neutral-300">
        <Sliders className="w-4 h-4" />
      </div>
      <p className="text-xs font-semibold text-neutral-200">Capa de Invertir</p>
      <p className="text-[11px] text-neutral-400 leading-relaxed">
        Invierte todos los valores de color y luminosidad de las capas inferiores, creando un negativo visual completo. No requiere parámetros adicionales.
      </p>
    </div>
  );
};
