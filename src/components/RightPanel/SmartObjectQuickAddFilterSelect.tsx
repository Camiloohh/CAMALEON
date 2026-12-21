import React, { useMemo } from 'react';
import {
  PIXEL_ADJUSTMENT_TYPES,
  SmartFilterEffectType,
  getAdjustmentTypeName,
} from '../../types/adjustments';
import { FILTER_MENU_CATEGORIES, getFilterDescriptor } from '../../filters/registry';
import { StyledSelect, StyledSelectOption } from '../Common/StyledSelect';
import { useI18n } from '../../i18n/useI18n';
import {
  getLocalizedAdjustmentName,
  getLocalizedFilterCategoryLabel,
  getLocalizedFilterName,
} from '../../i18n/domainLabels';

interface SmartObjectQuickAddFilterSelectProps {
  layerId: string;
  onAddSmartFilter: (layerId: string, type: SmartFilterEffectType) => void;
}

export const SmartObjectQuickAddFilterSelect: React.FC<SmartObjectQuickAddFilterSelectProps> = ({
  layerId,
  onAddSmartFilter,
}) => {
  const { locale, tr } = useI18n();
  const options = useMemo<StyledSelectOption<SmartFilterEffectType>[]>(() => {
    const items: StyledSelectOption<SmartFilterEffectType>[] = [];
    for (const cat of FILTER_MENU_CATEGORIES) {
      const catLabel = getLocalizedFilterCategoryLabel(cat.category, cat.label, locale);
      const groupLabel = tr(`Filtros · ${catLabel}`, `Filters · ${catLabel}`);
      for (const t of cat.items) {
        items.push({
          value: t,
          label: getLocalizedFilterName(t, getFilterDescriptor(t).name, locale),
          group: groupLabel,
        });
      }
    }
    for (const t of PIXEL_ADJUSTMENT_TYPES) {
      items.push({
        value: t,
        label: getLocalizedAdjustmentName(t, locale) || getAdjustmentTypeName(t),
        group: tr('Ajustes de color', 'Color Adjustments'),
      });
    }
    return items;
  }, [locale, tr]);

  return (
    <div className="relative flex-1 min-w-0">
      <StyledSelect<SmartFilterEffectType>
        ariaLabel={tr('Añadir filtro inteligente', 'Add Smart Filter')}
        testId="props-quick-add-smart-filter"
        value={'' as SmartFilterEffectType}
        placeholder={tr('+ Añadir filtro...', '+ Add filter...')}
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
