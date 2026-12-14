import React from 'react';
import {
  PIXEL_ADJUSTMENT_TYPES,
  SmartFilterEffectType,
  getAdjustmentTypeName,
} from '../../types/adjustments';
import { FILTER_MENU_CATEGORIES, getFilterDescriptor } from '../../filters/registry';

interface SmartObjectQuickAddFilterSelectProps {
  layerId: string;
  onAddSmartFilter: (layerId: string, type: SmartFilterEffectType) => void;
}

export const SmartObjectQuickAddFilterSelect: React.FC<SmartObjectQuickAddFilterSelectProps> = ({
  layerId,
  onAddSmartFilter,
}) => (
  <div className="relative flex-1 min-w-0">
    <select
      aria-label="Añadir filtro inteligente"
      data-testid="props-quick-add-smart-filter"
      value=""
      onChange={e => {
        const val = e.target.value as SmartFilterEffectType;
        if (val) {
          onAddSmartFilter(layerId, val);
        }
      }}
      className="w-full py-1.5 px-2 rounded bg-neutral-800 hover:bg-neutral-700 text-neutral-200 border border-neutral-700 text-[11px] font-medium cursor-pointer focus:outline-none focus:border-purple-400"
    >
      <option value="" disabled>
        + Añadir filtro...
      </option>
      {FILTER_MENU_CATEGORIES.map(cat => (
        <optgroup key={cat.category} label={`Filtros · ${cat.label}`}>
          {cat.items.map(t => (
            <option key={t} value={t}>
              {getFilterDescriptor(t).name}
            </option>
          ))}
        </optgroup>
      ))}
      <optgroup label="Ajustes de color">
        {PIXEL_ADJUSTMENT_TYPES.map(t => (
          <option key={t} value={t}>
            {getAdjustmentTypeName(t)}
          </option>
        ))}
      </optgroup>
    </select>
  </div>
);
