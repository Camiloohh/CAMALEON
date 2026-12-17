import React, { useMemo } from 'react';
import {
  PIXEL_ADJUSTMENT_TYPES,
  SmartFilterEffectType,
  getAdjustmentTypeName,
} from '../../types/adjustments';
import { FILTER_MENU_CATEGORIES, getFilterDescriptor } from '../../filters/registry';
import { StyledSelect, StyledSelectOption } from '../Common/StyledSelect';

interface SmartObjectQuickAddFilterSelectProps {
  layerId: string;
  onAddSmartFilter: (layerId: string, type: SmartFilterEffectType) => void;
}

export const SmartObjectQuickAddFilterSelect: React.FC<SmartObjectQuickAddFilterSelectProps> = ({
  layerId,
  onAddSmartFilter,
}) => {
  const options = useMemo<StyledSelectOption<SmartFilterEffectType>[]>(() => {
    const items: StyledSelectOption<SmartFilterEffectType>[] = [];
    for (const cat of FILTER_MENU_CATEGORIES) {
      const groupLabel = `Filtros · ${cat.label}`;
      for (const t of cat.items) {
        items.push({
          value: t,
          label: getFilterDescriptor(t).name,
          group: groupLabel,
        });
      }
    }
    for (const t of PIXEL_ADJUSTMENT_TYPES) {
      items.push({
        value: t,
        label: getAdjustmentTypeName(t),
        group: 'Ajustes de color',
      });
    }
    return items;
  }, []);

  return (
    <div className="relative flex-1 min-w-0">
      <StyledSelect<SmartFilterEffectType>
        ariaLabel="Añadir filtro inteligente"
        testId="props-quick-add-smart-filter"
        value={'' as SmartFilterEffectType}
        placeholder="+ Añadir filtro..."
        size="sm"
        minMenuWidth={220}
        className="w-full"
        options={options}
        onChange={val => {
          if (val) {
            onAddSmartFilter(layerId, val);
          }
        }}
      />
    </div>
  );
};
