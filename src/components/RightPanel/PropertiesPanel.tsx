import { retouch } from '../../utils/layeredTypography';
import { sampleTypography, printDefaults } from '../../core/typography';
import React, { Suspense, useRef, useEffect, useCallback } from 'react';
import {
  CustomFont,
  DocumentSettings,
  Layer,
  LayerMask,
  TechnicalMapLayerMeta,
  ToolType,
  VectorObject,
} from '../../types/editor';
import {
  SmartFilterEffectType,
  SmartFilterItem,
} from '../../types/adjustments';
import { LayerEditTarget, MaskViewMode } from '../../state/editorMachines';
import {
  Type,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlertTriangle,
  Edit2,
  Palette,
  Link2,
  Unlink,
  ArrowLeftRight,
  Crosshair,
  Sparkles,
} from 'lucide-react';
import {
  getMaxShapeCornerRadius,
  getStarCornerMaxRadii,
  RectCornerKey,
  resolveRectCornerRadii,
  supportsCornerRounding,
} from '../../utils/shapeGeometry';
import { RendererCapabilities } from '../../engine/rendererCapabilities';
import { isLayerOrParentLocked } from '../../utils/layerHitTest';
import { applyVectorBoolean, type VectorBooleanOp } from '../../utils/vectorBoolean';
import { TEXT_ON_PATH_PRESETS } from '../../utils/typographyOpenType';
import type { GradientLayerData, GradientPreset } from '../../types/gradient';

const AdjustmentPropertiesView = React.lazy(() =>
  import('./AdjustmentControls/AdjustmentPropertiesView').then(m => ({
    default: m.AdjustmentPropertiesView,
  }))
);
const SmartFilterPropertiesView = React.lazy(() =>
  import('./AdjustmentControls/SmartFilterPropertiesView').then(m => ({
    default: m.SmartFilterPropertiesView,
  }))
);
const MaskPropertiesView = React.lazy(() =>
  import('./MaskPropertiesView').then(m => ({ default: m.MaskPropertiesView }))
);
const GradientLayerPropertiesView = React.lazy(() =>
  import('./GradientLayerPropertiesView').then(m => ({
    default: m.GradientLayerPropertiesView,
  }))
);
const TechnicalMapPropertiesView = React.lazy(() =>
  import('./TechnicalMapPropertiesView').then(m => ({
    default: m.TechnicalMapPropertiesView,
  }))
);
const SpecialEffectPropertiesView = React.lazy(() =>
  import('./SpecialEffectPropertiesView').then(m => ({
    default: m.SpecialEffectPropertiesView,
  }))
);
const SmartObjectQuickAddFilterSelect = React.lazy(() =>
  import('./SmartObjectQuickAddFilterSelect').then(m => ({
    default: m.SmartObjectQuickAddFilterSelect,
  }))
);
import type { GlassmorphismData, LensFlareData } from '../../filters/types';
import type { ColorManagementSettings, EyedropperSampleTarget } from '../../utils/colorManagement/types';
import { getProfileDisplayName } from '../../utils/colorManagement/iccProfiles';
import type { EyedropperSampleDetail } from '../canvas/types';
import { FontPickerDropdown } from '../Common/FontPickerDropdown';
import { FontWeightDropdown } from '../Common/FontWeightDropdown';
import { RangeSlider } from '../Common/RangeSlider';
import { NumberStepper } from '../Common/NumberStepper';
import { StyledSelect, StyledSelectOption } from '../Common/StyledSelect';
import { canLayerBeClipped } from '../../utils/clippingMasks';
import { useI18n } from '../../i18n/useI18n';

interface PropertiesPanelProps {
  activeLayer?: Layer;
  activeEditTarget?: LayerEditTarget;
  maskViewMode?: MaskViewMode;
  hasCopiedMask?: boolean;
  selectedObject?: VectorObject | null;
  onSeparateTrail?: (objectId: string, effects?:import('../../core/typography').Typography) => void;
  onUpdateObject?: (id: string, updates: Partial<VectorObject>, actionName?: string | null) => void;
  onUpdateLayer?: (id: string, updates: Partial<Layer>, actionName?: string | null) => void;
  onUpdateMask?: (layerId: string, updates: Partial<LayerMask>, actionName?: string | null) => void;
  onToggleMaskEnabled?: (layerId: string) => void;
  onToggleMaskLink?: (layerId: string) => void;
  onInvertMask?: (layerId: string) => void;
  onResetMask?: (layerId: string, value: 0 | 255) => void;
  onCopyMask?: (layerId: string) => void;
  onPasteMask?: (layerId: string) => void;
  onToggleMaskPreview?: () => void;
  onRequestApplyMask?: (layerId: string) => void;
  onDeleteMask?: (layerId: string) => void;
  customFonts?: CustomFont[];
  onOpenFontsModal?: () => void;
  onCommitHistory?: (actionName: string) => void;
  rendererCapabilities?: RendererCapabilities;
  selectedSmartFilterId?: string | null;
  onSelectSmartFilter?: (layerId: string, filterId: string | null) => void;
  onAddSmartFilter?: (layerId: string, type: SmartFilterEffectType) => void;
  smartFilterCompareOriginal?: boolean;
  onCompareSmartFilterOriginal?: (compare: boolean) => void;
  onOpenCameraRaw?: (layerId:string, filterId:string) => void;
  onOpenLiquifyWorkspace?: (layerId: string, filterId: string) => void;
  onUpdateSmartFilter?: (
    layerId: string,
    filterId: string,
    updates: Partial<SmartFilterItem>,
    actionName?: string | null
  ) => void;
  onRemoveSmartFilter?: (layerId: string, filterId: string) => void;
  onUpdateFilterMask?: (layerId: string, updates: Partial<LayerMask>, actionName?: string | null) => void;
  onToggleFilterMaskEnabled?: (layerId: string) => void;
  onToggleFilterMaskLink?: (layerId: string) => void;
  onInvertFilterMask?: (layerId: string) => void;
  onResetFilterMask?: (layerId: string, value: 0 | 255) => void;
  onCopyFilterMask?: (layerId: string) => void;
  onPasteFilterMask?: (layerId: string) => void;
  onToggleFilterMaskPreview?: () => void;
  onDeleteFilterMask?: (layerId: string) => void;
  onOpenEditSmartObject?: (layerId: string) => void;
  docWidth?: number;
  docHeight?: number;
  gradientPresets?: GradientPreset[];
  onUpdateGradientLayer?: (
    layerId: string,
    nextData: GradientLayerData,
    opts?: { actionName?: string | null }
  ) => void;
  onSaveGradientPreset?: (name: string, data: GradientLayerData) => GradientPreset | void;
  onRenameGradientPreset?: (id: string, newName: string) => void;
  onDuplicateGradientPreset?: (preset: GradientPreset) => GradientPreset | void;
  onDeleteGradientPreset?: (id: string) => void;
  onRasterizeLayer?: (layerId: string) => void;
  doc?: DocumentSettings;
  colorSettings?: ColorManagementSettings;
  sampledColorDetail?: EyedropperSampleDetail | null;
  onChangeEyedropperTarget?: (target: EyedropperSampleTarget) => void;
  onOpenColorSettings?: () => void;
  onOpenAssignProfile?: () => void;
  onOpenConvertProfile?: () => void;
  onConvertActiveLayerToWorking?: () => void;
  layers?: Layer[];
  onUpdateTechnicalLayer?: (
    layerId: string,
    updates: Partial<TechnicalMapLayerMeta>,
    actionName?: string | null,
    options?: { visualPreviewOnly?: boolean }
  ) => void;
  onForceRecomputeTechnicalLayer?: (layerId: string) => void;
  onUpdateSpecialEffectLayer?: (
    layerId: string,
    nextData: LensFlareData | GlassmorphismData,
    actionName?: string | null
  ) => void;
  onLocateBrightestFlare?: (layerId: string) => { centerX: number; centerY: number } | null;
  onSelectTool?: (tool: ToolType) => void;
  activeTool?: ToolType;
  onConvertPathToSelection?: (obj: VectorObject, layer?: Layer) => void;
  onToggleClippingMask?: (layerId?: string) => void;
}

export const PropertiesPanel: React.FC<PropertiesPanelProps> = React.memo(({
  activeLayer,
  activeEditTarget = 'layer',
  maskViewMode = 'normal',
  hasCopiedMask = false,
  selectedObject,
  onSeparateTrail,
  onUpdateObject,
  onUpdateLayer,
  onUpdateMask,
  onToggleMaskEnabled,
  onToggleMaskLink,
  onInvertMask,
  onResetMask,
  onCopyMask,
  onPasteMask,
  onToggleMaskPreview,
  onRequestApplyMask,
  onDeleteMask,
  customFonts,
  onOpenFontsModal,
  onCommitHistory,
  rendererCapabilities,
  selectedSmartFilterId,
  onSelectSmartFilter,
  onAddSmartFilter,
  smartFilterCompareOriginal,
  onCompareSmartFilterOriginal,
  onOpenCameraRaw,
  onOpenLiquifyWorkspace,
  onUpdateSmartFilter,
  onRemoveSmartFilter,
  onUpdateFilterMask,
  onToggleFilterMaskEnabled,
  onToggleFilterMaskLink,
  onInvertFilterMask,
  onResetFilterMask,
  onCopyFilterMask,
  onPasteFilterMask,
  onToggleFilterMaskPreview,
  onDeleteFilterMask,
  onOpenEditSmartObject,
  docWidth = 1920,
  docHeight = 1080,
  gradientPresets = [],
  onUpdateGradientLayer,
  onSaveGradientPreset,
  onRenameGradientPreset,
  onDuplicateGradientPreset,
  onDeleteGradientPreset,
  onRasterizeLayer,
  doc,
  colorSettings,
  sampledColorDetail,
  onChangeEyedropperTarget,
  onOpenColorSettings,
  onOpenAssignProfile,
  onOpenConvertProfile,
  onConvertActiveLayerToWorking,
  layers = [],
  onUpdateTechnicalLayer,
  onForceRecomputeTechnicalLayer,
  onUpdateSpecialEffectLayer,
  onLocateBrightestFlare,
  onSelectTool,
  activeTool,
  onConvertPathToSelection,
  onToggleClippingMask,
}) => {
  const { tr } = useI18n();
  const pendingActionRef = useRef<string | null>(null);
  const settleTimerRef = useRef<number | null>(null);
  const isPointerDownRef = useRef(false);

  const flushPendingCommit = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current);
      settleTimerRef.current = null;
    }
    if (pendingActionRef.current) {
      const action = pendingActionRef.current;
      pendingActionRef.current = null;
      onCommitHistory?.(action);
    }
  }, [onCommitHistory]);

  const scheduleSettleCommit = useCallback(
    (actionName: string, delayMs: number = 350) => {
      pendingActionRef.current = actionName;
      if (settleTimerRef.current !== null) {
        window.clearTimeout(settleTimerRef.current);
      }
      if (!isPointerDownRef.current) {
        settleTimerRef.current = window.setTimeout(() => {
          flushPendingCommit();
        }, delayMs);
      }
    },
    [flushPendingCommit]
  );

  useEffect(() => {
    const handleWindowRelease = () => {
      if (isPointerDownRef.current) {
        isPointerDownRef.current = false;
        flushPendingCommit();
      }
    };
    window.addEventListener('pointerup', handleWindowRelease);
    window.addEventListener('mouseup', handleWindowRelease);
    return () => {
      window.removeEventListener('pointerup', handleWindowRelease);
      window.removeEventListener('mouseup', handleWindowRelease);
      flushPendingCommit();
    };
  }, [selectedObject?.id, flushPendingCommit]);

  if (!activeLayer) {
    return (
      <div className="p-4 text-center text-neutral-500 text-xs">
        {tr('No hay ninguna capa seleccionada.', 'No layer selected.')}
      </div>
    );
  }

  const shapeLabels: Record<string, string> = {
    rect: tr('Rectángulo', 'Rectangle'),
    ellipse: tr('Elipse', 'Ellipse'),
    triangle: tr('Triángulo', 'Triangle'),
    star: tr('Estrella', 'Star'),
    polygon: tr('Polígono', 'Polygon'),
    line: tr('Línea', 'Line'),
  };

  const objName = selectedObject
    ? selectedObject.type === 'text'
      ? tr('Texto', 'Text')
      : selectedObject.type === 'path'
      ? tr('Trazado Bézier', 'Bézier Path')
      : selectedObject.shapeType
      ? tr(`Forma (${shapeLabels[selectedObject.shapeType] || selectedObject.shapeType})`, `Shape (${shapeLabels[selectedObject.shapeType] || selectedObject.shapeType})`)
      : tr('Objeto', 'Object')
    : tr('Objeto', 'Object');

  const isEditingMask = activeEditTarget === 'mask' && Boolean(activeLayer.mask);
  const isEditingFilterMask =
    activeEditTarget === 'filter-mask' && Boolean(activeLayer.smartFiltersMask);
  const selectedSmartFilter =
    activeLayer.type === 'smart_object' && selectedSmartFilterId
      ? activeLayer.smartFilters?.find(f => f.id === selectedSmartFilterId)
      : undefined;

  return (
    <div
      className="flex flex-col h-full bg-neutral-900 text-neutral-200 text-xs p-3 space-y-4 overflow-y-auto"
      onPointerDownCapture={() => {
        isPointerDownRef.current = true;
      }}
      onPointerUpCapture={() => {
        isPointerDownRef.current = false;
        flushPendingCommit();
      }}
    >
      {rendererCapabilities?.isFallback &&
        (isEditingMask || Boolean(activeLayer.mask) || activeLayer.type === 'adjustment') && (
          <div
            data-testid="fallback-layer-notice"
            className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-950/30 border border-amber-700/50 text-amber-200 text-[11px] leading-relaxed"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
            <span>
              {tr(
                'Previsualización en vivo no disponible sin WebGL 2. Los cambios en máscaras y ajustes se conservan al guardar .cami o exportar.',
                'Live preview is unavailable without WebGL 2. Mask and adjustment changes are preserved when saving .cami or exporting.'
              )}
            </span>
          </div>
        )}

      {/* Layer Mask Properties when mask thumbnail is selected */}
      {isEditingMask && activeLayer.mask && onUpdateMask && onToggleMaskEnabled && onToggleMaskLink && onInvertMask && onResetMask && onDeleteMask && (
        <Suspense fallback={<div className="p-2 text-[11px] text-neutral-400">{tr('Cargando máscara...', 'Loading mask...')}</div>}>
          <MaskPropertiesView
            layer={activeLayer}
            mask={activeLayer.mask}
            maskViewMode={maskViewMode}
            hasCopiedMask={hasCopiedMask}
            onUpdateMask={onUpdateMask}
            onToggleMaskEnabled={onToggleMaskEnabled}
            onToggleMaskLink={onToggleMaskLink}
            onInvertMask={onInvertMask}
            onResetMask={onResetMask}
            onCopyMask={onCopyMask}
            onPasteMask={onPasteMask}
            onToggleMaskPreview={onToggleMaskPreview}
            onRequestApplyMask={onRequestApplyMask}
            onDeleteMask={onDeleteMask}
            onCommitHistory={onCommitHistory}
          />
        </Suspense>
      )}

      {/* Shared Smart Filters Mask Properties */}
      {isEditingFilterMask &&
        activeLayer.smartFiltersMask &&
        onUpdateFilterMask &&
        onToggleFilterMaskEnabled &&
        onToggleFilterMaskLink &&
        onInvertFilterMask &&
        onResetFilterMask &&
        onDeleteFilterMask && (
          <Suspense fallback={<div className="p-2 text-[11px] text-neutral-400">{tr('Cargando máscara de filtro...', 'Loading filter mask...')}</div>}>
            <MaskPropertiesView
              isFilterMask
              layer={activeLayer}
              mask={activeLayer.smartFiltersMask}
              maskViewMode={maskViewMode}
              hasCopiedMask={hasCopiedMask}
              onUpdateMask={onUpdateFilterMask}
              onToggleMaskEnabled={onToggleFilterMaskEnabled}
              onToggleMaskLink={onToggleFilterMaskLink}
              onInvertMask={onInvertFilterMask}
              onResetMask={onResetFilterMask}
              onCopyMask={onCopyFilterMask}
              onPasteMask={onPasteFilterMask}
              onToggleMaskPreview={onToggleFilterMaskPreview}
              onDeleteMask={onDeleteFilterMask}
              onCommitHistory={onCommitHistory}
            />
          </Suspense>
        )}

      {/* Selected Smart Filter Properties */}
      {!isEditingMask &&
        !isEditingFilterMask &&
        selectedSmartFilter &&
        onUpdateSmartFilter &&
        onRemoveSmartFilter && (
          <Suspense fallback={<div className="p-2 text-[11px] text-neutral-400">{tr('Cargando filtro inteligente...', 'Loading smart filter...')}</div>}>
            <SmartFilterPropertiesView
              layer={activeLayer}
              filter={selectedSmartFilter}
              onUpdateFilter={onUpdateSmartFilter}
              onRemoveFilter={onRemoveSmartFilter}
              onBackToLayer={() => onSelectSmartFilter?.(activeLayer.id, null)}
              onCommitHistory={onCommitHistory}
              compareOriginal={smartFilterCompareOriginal}
              onCompareOriginalChange={onCompareSmartFilterOriginal}
              onOpenCameraRaw={onOpenCameraRaw}
              onOpenLiquifyWorkspace={onOpenLiquifyWorkspace}
              availableLayers={layers}
              onLocateBrightestFlare={
                onLocateBrightestFlare ? () => onLocateBrightestFlare(activeLayer.id) : undefined
              }
            />
          </Suspense>
        )}

      {/* Standalone Editable Special Effect Layer (Lens Flare / Glassmorphism) */}
      {!isEditingMask &&
        !isEditingFilterMask &&
        !selectedSmartFilter &&
        activeLayer.specialEffectMeta &&
        onUpdateSpecialEffectLayer && (
          <Suspense fallback={<div className="p-2 text-[11px] text-neutral-400">{tr('Cargando efecto...', 'Loading effect...')}</div>}>
            <SpecialEffectPropertiesView
              layer={activeLayer}
              meta={activeLayer.specialEffectMeta}
              availableLayers={layers}
              onUpdateSpecialEffectLayer={onUpdateSpecialEffectLayer}
              onLocateBrightestFlare={
                onLocateBrightestFlare ? () => onLocateBrightestFlare(activeLayer.id) : undefined
              }
              onCommitHistory={onCommitHistory}
            />
          </Suspense>
        )}

      {/* Linked PBR Technical Map Properties */}
      {!isEditingMask &&
        !isEditingFilterMask &&
        activeLayer.technicalMapMeta &&
        onUpdateTechnicalLayer &&
        onForceRecomputeTechnicalLayer && (
          <Suspense fallback={<div className="p-2 text-[11px] text-neutral-400">{tr('Cargando mapa técnico PBR...', 'Loading PBR technical map...')}</div>}>
            <TechnicalMapPropertiesView
              layer={activeLayer}
              meta={activeLayer.technicalMapMeta}
              availableLayers={layers}
              onUpdateTechnicalLayer={onUpdateTechnicalLayer}
              onForceRecompute={onForceRecomputeTechnicalLayer}
              onCommitHistory={onCommitHistory}
            />
          </Suspense>
        )}

      {/* Adjustment Layer Properties */}
      {activeLayer.type === 'adjustment' && activeLayer.adjustmentData && onUpdateLayer && (
        <Suspense fallback={<div className="p-2 text-[11px] text-neutral-400">{tr('Cargando ajustes...', 'Loading adjustments...')}</div>}>
          <AdjustmentPropertiesView
            layer={activeLayer}
            canClip={canLayerBeClipped(layers, activeLayer.id)}
            onToggleClippingMask={onToggleClippingMask}
            onUpdateLayer={onUpdateLayer}
            onCommitHistory={onCommitHistory}
          />
        </Suspense>
      )}

      {/* Gradient Layer Properties */}
      {!isEditingMask &&
        !isEditingFilterMask &&
        activeLayer.type === 'gradient' &&
        activeLayer.gradientData &&
        onUpdateGradientLayer && (
          <Suspense fallback={<div className="p-2 text-[11px] text-neutral-400">{tr('Cargando degradado...', 'Loading gradient...')}</div>}>
            <GradientLayerPropertiesView
              key={activeLayer.id}
              locked={isLayerOrParentLocked(layers, activeLayer)}
              layer={activeLayer}
              docWidth={docWidth}
              docHeight={docHeight}
              presets={gradientPresets}
              onUpdateGradient={onUpdateGradientLayer}
              onSavePreset={onSaveGradientPreset}
              onRenamePreset={onRenameGradientPreset}
              onDuplicatePreset={onDuplicateGradientPreset}
              onDeletePreset={onDeleteGradientPreset}
              onRasterizeLayer={onRasterizeLayer}
            />
          </Suspense>
        )}

      {/* Empty Layer Guide Card */}
      {activeLayer.type === 'empty' && !isEditingMask && (
        <div className="bg-neutral-950/60 p-4 rounded-lg border border-dashed border-neutral-700 text-center space-y-2">
          <div className="w-8 h-8 rounded-full bg-[var(--camaleon-accent)]/10 border border-[var(--camaleon-accent)]/30 flex items-center justify-center mx-auto text-[var(--camaleon-accent)]">
            📄
          </div>
          <p className="font-semibold text-neutral-200 text-xs">{tr('Capa Vacía', 'Empty Layer')}</p>
          <p className="text-[11px] text-neutral-400 leading-relaxed">
            {tr('Usa cualquier herramienta (Formas ', 'Use any tool (Shapes ')}
            <span className="font-mono text-[var(--camaleon-accent)]">U</span>
            {tr(', Texto ', ', Text ')}
            <span className="font-mono text-[var(--camaleon-accent)]">T</span>
            {tr(', Pluma ', ', Pen ')}
            <span className="font-mono text-[var(--camaleon-accent)]">P</span>
            {tr(' o Pincel ', ' or Brush ')}
            <span className="font-mono text-[var(--camaleon-accent)]">B</span>
            {tr('). Esta capa se convertirá automáticamente en el tipo correspondiente.', '). This layer will automatically convert to that type.')}
          </p>
        </div>
      )}

      {/* Smart Object Card */}
      {activeLayer.type === 'smart_object' && !isEditingMask && !isEditingFilterMask && !selectedSmartFilter && (
        <div className="bg-purple-950/30 p-3 rounded-lg border border-purple-800/40 space-y-2.5">
          <div className="flex items-center justify-between text-purple-300 font-semibold text-xs">
            <span>{tr('Objeto Inteligente', 'Smart Object')}</span>
            <span className="text-[11px] font-mono bg-purple-900/60 px-1.5 py-0.5 rounded border border-purple-700/50">
              {tr('No destructivo', 'Non-destructive')}
            </span>
          </div>
          {onUpdateLayer && (['liquid','patina'] as const).map(kind=>{
            const effect=activeLayer.smartObjectData?.originalObjects?.[0]?.printEffect?.[kind];
            if(!effect)return null;
            return Object.entries(effect).map(([field,value])=>
              <label key={kind+field} className="flex justify-between items-center text-xs">
                {field==='length'?tr('Longitud','Length'):field==='seed'?tr('Semilla','Seed'):tr('Intensidad','Strength')}
                <input type="number" key={activeLayer.id+field+value} min={1} max={field==='length'?2000:field==='seed'?9999:100}
                  className="w-20 rounded bg-neutral-900 px-2 py-1" disabled={activeLayer.locked}
                  defaultValue={value} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur();}}
                  onBlur={e=>{
                    const next=e.target.valueAsNumber;
                    if(next===value)return;
                    const smartObjectData=retouch(activeLayer,{[kind]:{...effect,[field]:next}});
                    if(smartObjectData)onUpdateLayer(activeLayer.id,{smartObjectData},'Ajustar efecto de impresión');
                    else e.target.value=String(value);
                  }}/>
              </label>);
          })}
          {activeLayer.smartObjectData?.textSourceId && onUpdateLayer ? (
            <button type="button" disabled={activeLayer.locked}
              className="flex items-center gap-1 text-[11px] text-purple-200 hover:text-white"
              onClick={() => onUpdateLayer(activeLayer.id, {
                smartObjectData: { ...activeLayer.smartObjectData!, textSourceId: undefined },
              }, 'Desvincular texto')}>
              <Unlink className="w-3 h-3" /> {tr('Desvincular del texto', 'Unlink from text')}
            </button>
          ) : (
            <p className="text-[11px] text-neutral-300 leading-relaxed">
              {tr(
                'Preserva la resolución y los vectores originales al escalar, rotar o aplicar Filtros inteligentes.',
                'Preserves original resolution and vectors when scaling, rotating, or applying Smart Filters.'
              )}
            </p>
          )}
          <div className="flex items-center gap-1.5 pt-1">
            {onOpenEditSmartObject && (
              <button
                type="button"
                data-testid="props-edit-smart-object-btn"
                onClick={() => onOpenEditSmartObject(activeLayer.id)}
                className="flex-1 py-1.5 px-2 rounded bg-purple-600/25 hover:bg-purple-600/40 text-purple-200 border border-purple-500/40 text-[11px] font-medium flex items-center justify-center gap-1.5 transition"
              >
                <Edit2 className="w-3 h-3" />
                <span>{tr('Editar contenido', 'Edit content')}</span>
              </button>
            )}
            {onAddSmartFilter && (
              <Suspense
                fallback={
                  <div className="flex-1 py-1.5 px-2 rounded bg-neutral-800 border border-neutral-700 text-[11px] text-neutral-400">
                    {tr('+ Añadir filtro...', '+ Add filter...')}
                  </div>
                }
              >
                <SmartObjectQuickAddFilterSelect
                  layerId={activeLayer.id}
                  onAddSmartFilter={onAddSmartFilter}
                />
              </Suspense>
            )}
          </div>
        </div>
      )}

      {/* Raster / Group Layer Transform Properties */}
      {!isEditingMask && !selectedObject && (activeLayer.type === 'raster' || activeLayer.type === 'group') && onUpdateLayer && (
        <div
          data-testid="raster-layer-properties"
          className="space-y-3 bg-neutral-950/60 p-3 rounded-lg border border-neutral-800"
        >
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--camaleon-accent)] uppercase tracking-wider text-[11px]">
              {activeLayer.type === 'group' ? tr('Carpeta / Grupo', 'Folder / Group') : tr('Capa Rasterizada', 'Raster Layer')}
            </span>
            <span className="text-[11px] text-neutral-400 truncate max-w-[140px]">
              {activeLayer.name}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-neutral-400 mb-0.5">{tr('Posición X (px)', 'Position X (px)')}</label>
              <NumberStepper
                size="sm"
                ariaLabel={tr('Posición X de capa (px)', 'Layer X position (px)')}
                value={Math.round(activeLayer.x || 0)}
                onValueChange={val => {
                  onUpdateLayer(activeLayer.id, { x: val }, null);
                  scheduleSettleCommit(`Mover ${activeLayer.name}`, 400);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                onBlur={flushPendingCommit}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-400 mb-0.5">{tr('Posición Y (px)', 'Position Y (px)')}</label>
              <NumberStepper
                size="sm"
                ariaLabel={tr('Posición Y de capa (px)', 'Layer Y position (px)')}
                value={Math.round(activeLayer.y || 0)}
                onValueChange={val => {
                  onUpdateLayer(activeLayer.id, { y: val }, null);
                  scheduleSettleCommit(`Mover ${activeLayer.name}`, 400);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                onBlur={flushPendingCommit}
                className="w-full"
              />
            </div>
            {activeLayer.type === 'raster' && (
              <>
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-0.5">{tr('Ancho (px)', 'Width (px)')}</label>
                  <NumberStepper
                    size="sm"
                    ariaLabel={tr('Ancho de capa (px)', 'Layer width (px)')}
                    min={1}
                    value={Math.round(activeLayer.width || 0)}
                    onValueChange={val => {
                      onUpdateLayer(
                        activeLayer.id,
                        { width: Math.max(1, val) },
                        null
                      );
                      scheduleSettleCommit(`Escalar ${activeLayer.name}`, 400);
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    }}
                    onBlur={flushPendingCommit}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-0.5">{tr('Alto (px)', 'Height (px)')}</label>
                  <NumberStepper
                    size="sm"
                    ariaLabel={tr('Alto de capa (px)', 'Layer height (px)')}
                    min={1}
                    value={Math.round(activeLayer.height || 0)}
                    onValueChange={val => {
                      onUpdateLayer(
                        activeLayer.id,
                        { height: Math.max(1, val) },
                        null
                      );
                      scheduleSettleCommit(`Escalar ${activeLayer.name}`, 400);
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    }}
                    onBlur={flushPendingCommit}
                    className="w-full"
                  />
                </div>
              </>
            )}
          </div>

          {activeLayer.type === 'raster' && (
            <div>
              <div className="flex justify-between text-[11px] text-neutral-400 mb-1">
                <span>{tr('Rotación', 'Rotation')}</span>
                <span className="font-mono text-white">{Math.round(activeLayer.rotation || 0)}°</span>
              </div>
              <RangeSlider
                aria-label={tr('Rotación de capa', 'Layer rotation')}
                min={0}
                max={360}
                value={activeLayer.rotation || 0}
                unit="°"
                size="sm"
                onChange={e => {
                  onUpdateLayer(activeLayer.id, { rotation: Number(e.target.value) }, null);
                  pendingActionRef.current = `Rotar ${activeLayer.name}`;
                }}
                onKeyUp={() => scheduleSettleCommit(`Rotar ${activeLayer.name}`, 150)}
                onPointerUp={flushPendingCommit}
                className="w-full"
              />
            </div>
          )}
        </div>
      )}

      {/* Selected Vector Object Properties */}
      {selectedObject && onUpdateObject && (
        <div className="space-y-3 bg-neutral-950/60 p-3 rounded-lg border border-neutral-800">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[var(--camaleon-accent)] uppercase tracking-wider text-[11px]">
              {selectedObject.type === 'text'
                ? tr('Texto', 'Text')
                : selectedObject.type === 'path'
                ? tr('Trazado Vectorial', 'Vector Path')
                : selectedObject.type === 'shape'
                ? tr(`Forma: ${shapeLabels[selectedObject.shapeType || 'rect'] || selectedObject.shapeType}`, `Shape: ${shapeLabels[selectedObject.shapeType || 'rect'] || selectedObject.shapeType}`)
                : tr(`Objeto Vectorial: ${selectedObject.type}`, `Vector Object: ${selectedObject.type}`)}
            </span>
          </div>

          {/* Text Content & Typography if text object */}
          {selectedObject.type === 'text' && (
            <div className="space-y-2.5 pb-2 border-b border-neutral-800">
              <div>
                {onSeparateTrail && activeLayer.type==='text' && !activeLayer.locked &&
                  !layers.some(l=>l.smartObjectData?.textSourceId===selectedObject.id) &&
                  <><button type="button" data-testid="separate-print"
                    className="mb-2 w-full rounded border border-neutral-700 py-1 text-[11px] hover:border-[var(--camaleon-accent)]"
                    onClick={()=>onSeparateTrail(selectedObject.id,printDefaults)}>
                    {tr('Crear cromo líquido y desgaste','Create liquid chrome and wear')}
                  </button>
                  <button type="button" data-testid="separate-typography"
                    className="mb-2 w-full rounded border border-neutral-700 py-1 text-[11px] hover:border-[var(--camaleon-accent)]"
                    onClick={()=>onSeparateTrail(selectedObject.id,sampleTypography)}>
                    {tr('Crear contorno, sombra, bisel y textura','Create outline, shadow, bevel and texture')}
                  </button></>}
                <label className="block text-[11px] text-neutral-400 mb-1">{tr('Contenido de Texto', 'Text Content')}</label>
                <textarea
                  value={selectedObject.text || ''}
                  onChange={e => onUpdateObject(selectedObject.id, { text: e.target.value }, null)}
                  onBlur={() => onCommitHistory?.('Editar Contenido de Texto')}
                  rows={2}
                  className="w-full px-2 py-1 bg-neutral-800 border border-neutral-700 rounded text-xs text-white focus:outline-none focus:border-[var(--camaleon-accent)]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-neutral-400">{tr('Fuente Tipográfica', 'Font Family')}</label>
                  {onOpenFontsModal && (
                    <button
                      type="button"
                      onClick={onOpenFontsModal}
                      className="text-[11px] text-[var(--camaleon-accent)] hover:brightness-110 flex items-center gap-0.5 cursor-pointer"
                    >
                      <Type className="w-3 h-3" />
                      <span>{tr('Gestionar', 'Manage')}</span>
                    </button>
                  )}
                </div>
                <FontPickerDropdown
                  variant="full"
                  testId="properties-font-picker"
                  value={selectedObject.fontFamily || 'Inter, sans-serif'}
                  onChange={fontFamily =>
                    onUpdateObject(selectedObject.id, { fontFamily }, 'Cambiar Tipografía')
                  }
                  customFonts={customFonts}
                  onOpenFontsModal={onOpenFontsModal}
                />
              </div>

              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">{tr('Peso Tipográfico', 'Font Weight')}</label>
                <FontWeightDropdown
                  variant="full"
                  testId="properties-font-weight-picker"
                  fontFamily={selectedObject.fontFamily || 'Inter, sans-serif'}
                  value={selectedObject.fontWeight || '400'}
                  onChange={fontWeight =>
                    onUpdateObject(selectedObject.id, { fontWeight }, 'Cambiar Peso Tipográfico')
                  }
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">{tr('Tamaño (px)', 'Size (px)')}</label>
                  <NumberStepper
                    size="sm"
                    ariaLabel={tr('Tamaño de fuente (px)', 'Font size (px)')}
                    min={8}
                    max={300}
                    value={selectedObject.fontSize || 32}
                    onValueChange={val => {
                      onUpdateObject(selectedObject.id, { fontSize: Math.max(8, val) }, null);
                      scheduleSettleCommit('Cambiar Tamaño de Fuente', 450);
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    }}
                    onBlur={flushPendingCommit}
                    className="w-full"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-neutral-400 mb-1">{tr('Alineación', 'Alignment')}</label>
                  <div className="flex items-center bg-neutral-800 rounded p-0.5 h-[26px]">
                    {(['left', 'center', 'right'] as const).map(align => (
                      <button
                        key={align}
                        type="button"
                        aria-label={tr(
                          `Alinear texto a la ${align === 'left' ? 'izquierda' : align === 'center' ? 'centro' : 'derecha'}`,
                          `Align text ${align}`
                        )}
                        aria-pressed={(selectedObject.textAlign || 'left') === align}
                        title={tr(
                          `Alinear a la ${align === 'left' ? 'izquierda' : align === 'center' ? 'centro' : 'derecha'}`,
                          `Align ${align}`
                        )}
                        onClick={() => onUpdateObject(selectedObject.id, { textAlign: align }, 'Alinear Texto')}
                        className={`flex-1 flex items-center justify-center py-1 rounded ${
                          (selectedObject.textAlign || 'left') === align
                            ? 'bg-neutral-700 text-white'
                            : 'text-neutral-400 hover:text-white'
                        }`}
                      >
                        {align === 'left' && <AlignLeft className="w-3.5 h-3.5" />}
                        {align === 'center' && <AlignCenter className="w-3.5 h-3.5" />}
                        {align === 'right' && <AlignRight className="w-3.5 h-3.5" />}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Typography Spacing: Interletrado, Interlinaje, Espaciado entre palabras */}
              <div className="space-y-2 pt-2 border-t border-neutral-800/80">
                <div className="flex items-center justify-between text-[11px] text-neutral-400">
                  <span className="font-semibold text-neutral-300 uppercase tracking-wider text-[11px]">{tr('Espaciado Tipográfico', 'Typography Spacing')}</span>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <div className="flex justify-between text-[11px] text-neutral-400 mb-0.5">
                      <span>{tr('Interletrado', 'Letter Spacing')}</span>
                      <span className="font-mono text-white">{selectedObject.letterSpacing ?? 0}px</span>
                    </div>
                    <RangeSlider
                      min={-5}
                      max={selectedObject.textPathData ? 200 : 40}
                      step={1}
                      value={selectedObject.letterSpacing ?? 0}
                      unit=" px"
                      size="sm"
                      onChange={e => {
                        onUpdateObject(selectedObject.id, { letterSpacing: Number(e.target.value) }, null);
                        pendingActionRef.current = 'Ajustar Interletrado';
                      }}
                      onKeyUp={() => scheduleSettleCommit('Ajustar Interletrado', 150)}
                      onPointerUp={flushPendingCommit}
                      className="w-full"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-neutral-400 mb-0.5">
                      <span>{tr('Interlinaje', 'Line Height')}</span>
                      <span className="font-mono text-white">{(selectedObject.lineHeight ?? 1.25).toFixed(2)}×</span>
                    </div>
                    <RangeSlider
                      min={0.8}
                      max={3.0}
                      step={0.05}
                      value={selectedObject.lineHeight ?? 1.25}
                      unit="×"
                      size="sm"
                      onChange={e => {
                        onUpdateObject(selectedObject.id, { lineHeight: Number(e.target.value) }, null);
                        pendingActionRef.current = 'Ajustar Interlinaje';
                      }}
                      onKeyUp={() => scheduleSettleCommit('Ajustar Interlinaje', 150)}
                      onPointerUp={flushPendingCommit}
                      className="w-full"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[11px] text-neutral-400 mb-0.5">
                    <span>{tr('Espaciado entre Palabras', 'Word Spacing')}</span>
                    <span className="font-mono text-white">{selectedObject.wordSpacing ?? 0}px</span>
                  </div>
                  <RangeSlider
                    min={0}
                    max={40}
                    step={1}
                    value={selectedObject.wordSpacing ?? 0}
                    unit=" px"
                    size="sm"
                    onChange={e => {
                      onUpdateObject(selectedObject.id, { wordSpacing: Number(e.target.value) }, null);
                      pendingActionRef.current = 'Ajustar Espaciado entre Palabras';
                    }}
                    onKeyUp={() => scheduleSettleCommit('Ajustar Espaciado entre Palabras', 150)}
                    onPointerUp={flushPendingCommit}
                    className="w-full"
                  />
                </div>

                {/* OpenType & Text-on-Path controls */}
                <div
                  data-testid="typography-opentype-section"
                  className="pt-2 border-t border-neutral-800/80 space-y-2"
                >
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                    {tr('OpenType y Trazado', 'OpenType & Path')}
                  </div>

                  <div className="space-y-1">
                    <label className="block text-[11px] text-neutral-400">{tr('Texto sobre trazado', 'Text on path')}</label>
                    <StyledSelect
                      size="xs"
                      ariaLabel={tr('Texto sobre trazado', 'Text on path')}
                      testId="text-on-path-select"
                      value={
                        TEXT_ON_PATH_PRESETS.find(p => p.pathData === (selectedObject.textPathData ?? ''))?.id ??
                        'custom'
                      }
                      options={[
                        ...TEXT_ON_PATH_PRESETS.map(p => ({ value: p.id, label: p.label })),
                        ...(selectedObject.textPathData && !TEXT_ON_PATH_PRESETS.some(p => p.pathData === selectedObject.textPathData)
                          ? [{ value: 'custom', label: tr('Forma del lienzo', 'Canvas shape') }] : []),
                      ]}
                      onChange={presetId => {
                        if (presetId === 'custom') return;
                        const preset = TEXT_ON_PATH_PRESETS.find(p => p.id === presetId);
                        const ring = presetId === 'ring';
                        const width = Math.max(selectedObject.width, (selectedObject.fontSize || 24) * (ring ? 4 : 2));
                        onUpdateObject(
                          selectedObject.id,
                          {
                            textPathData: preset?.pathData || undefined,
                            textPathBox: ring ? { x: 0, y: 0, width: 900, height: 900 } : undefined,
                            textPathFit: !!preset?.pathData, textPathOffset: 0,
                            textPathPerspective: 0, textPathReverse: false,
                            ...(preset?.pathData ? { width, height: ring ? width : width * 80 / 300 } : {}),
                          },
                          'Texto sobre trazado'
                        );
                      }}
                      className="w-full"
                    />
                  </div>

                  {selectedObject.textPathData && (
                    <div className="space-y-2">
                      <div className="flex gap-2">
                        {([
                          ['textPathFit', tr('Ajustar al trazado', 'Fit to path')],
                          ['textPathReverse', tr('Invertir', 'Reverse')],
                        ] as const).map(([key, label]) => (
                          <button key={key} type="button" aria-pressed={!!selectedObject[key]}
                            className="flex-1 rounded border border-neutral-700 py-1 text-[11px] aria-pressed:border-[var(--camaleon-accent)] aria-pressed:text-[var(--camaleon-accent)]"
                            onClick={() => onUpdateObject(selectedObject.id, { [key]: !selectedObject[key] }, label)}>
                            {label}
                          </button>
                        ))}
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {([
                          ['width', tr('Ancho', 'Width'), 1, 32000, 'px'],
                          ['height', tr('Alto', 'Height'), 1, 32000, 'px'],
                          ['textPathOffset', tr('Inicio', 'Offset'), 0, 100, '%'],
                          ['textPathPerspective', tr('Perspectiva', 'Perspective'), 0, 80, '%'],
                          ...((selectedObject.textPathTrail || selectedObject.textPathLines) ? [
                            ['textPathTrail', tr('Estela vertical', 'Vertical trail'), 0, 4000, 'px'],
                            ['textPathLines', tr('Trama', 'Line pitch'), 0, 100, 'px'],
                          ] as const : []),
                        ] as const).map(([key, label, min, max, unit]) => (
                          <div key={key}>
                            <div className="text-[11px] text-neutral-400">{label}</div>
                            <NumberStepper size="sm" ariaLabel={label} min={min} max={max}
                              unit={unit} value={selectedObject[key] ?? 0}
                              onValueChange={value => {
                                onUpdateObject(selectedObject.id, { [key]: value }, null);
                                scheduleSettleCommit(label, 350);
                              }}
                              onBlur={flushPendingCommit} className="w-full" />
                          </div>
                        ))}
                        {onSeparateTrail && activeLayer.type === 'text' && !activeLayer.locked && (
                          <button type="button" data-testid="separate-trail"
                            className="col-span-2 w-full rounded border border-neutral-700 py-1 text-[11px] hover:border-[var(--camaleon-accent)]"
                            onClick={() => onSeparateTrail(selectedObject.id)}>
                            {tr('Crear estela por capas', 'Create layered trail')}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      data-testid="ot-ligatures-toggle"
                      aria-pressed={selectedObject.openTypeLigatures !== false}
                      onClick={() =>
                        onUpdateObject(
                          selectedObject.id,
                          { openTypeLigatures: selectedObject.openTypeLigatures === false },
                          'Alternar Ligaduras OpenType'
                        )
                      }
                      className={`flex-1 py-1 px-1.5 rounded text-[11px] border transition cursor-pointer ${
                        selectedObject.openTypeLigatures !== false
                          ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/60 text-[var(--camaleon-accent)]'
                          : 'bg-neutral-900 border-neutral-700 text-neutral-400 hover:text-white'
                      }`}
                    >
                      {tr('Ligaduras', 'Ligatures')}
                    </button>
                    <button
                      type="button"
                      data-testid="ot-alternates-toggle"
                      aria-pressed={Boolean(selectedObject.openTypeStylisticAlternates)}
                      onClick={() =>
                        onUpdateObject(
                          selectedObject.id,
                          { openTypeStylisticAlternates: !selectedObject.openTypeStylisticAlternates },
                          'Alternar Estilísticas OpenType'
                        )
                      }
                      className={`flex-1 py-1 px-1.5 rounded text-[11px] border transition cursor-pointer ${
                        selectedObject.openTypeStylisticAlternates
                          ? 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/60 text-[var(--camaleon-accent)]'
                          : 'bg-neutral-900 border-neutral-700 text-neutral-400 hover:text-white'
                      }`}
                    >
                      {tr('Estilísticas', 'Stylistic')}
                    </button>
                  </div>

                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] text-neutral-400">Kerning</span>
                    <StyledSelect<'auto' | 'normal' | 'none'>
                      size="xs"
                      ariaLabel={tr('Modo de kerning', 'Kerning mode')}
                      testId="ot-kerning-select"
                      value={selectedObject.kerningMode ?? 'auto'}
                      options={[
                        { value: 'auto', label: tr('Automático', 'Auto') },
                        { value: 'normal', label: tr('Métrico (normal)', 'Metric (normal)') },
                        { value: 'none', label: tr('Desactivado', 'Off') },
                      ]}
                      onChange={kerningMode =>
                        onUpdateObject(selectedObject.id, { kerningMode }, 'Cambiar Kerning')
                      }
                      className="min-w-[125px]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-[11px] text-neutral-400 mb-0.5">
                      <span>{tr('Eje variable Peso (wght)', 'Variable axis Weight (wght)')}</span>
                      <span className="font-mono text-white">
                        {selectedObject.variableAxes?.wght ?? Number(selectedObject.fontWeight || 400)}
                      </span>
                    </div>
                    <RangeSlider
                      min={100}
                      max={900}
                      step={10}
                      value={selectedObject.variableAxes?.wght ?? (Number(selectedObject.fontWeight) || 400)}
                      size="sm"
                      onChange={e => {
                        const wght = Number(e.target.value);
                        onUpdateObject(
                          selectedObject.id,
                          {
                            fontWeight: String(wght),
                            variableAxes: { ...(selectedObject.variableAxes ?? {}), wght },
                          },
                          null
                        );
                        pendingActionRef.current = 'Ajustar eje variable wght';
                      }}
                      onKeyUp={() => scheduleSettleCommit('Ajustar eje variable wght', 150)}
                      onPointerUp={flushPendingCommit}
                      className="w-full"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Coordinates & Size */}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[11px] text-neutral-400 mb-0.5">{tr('Posición X (px)', 'Position X (px)')}</label>
              <NumberStepper
                size="sm"
                ariaLabel={tr('Posición X del objeto (px)', 'Object X position (px)')}
                value={Math.round(selectedObject.x)}
                onValueChange={val => {
                  onUpdateObject(selectedObject.id, { x: val }, null);
                  scheduleSettleCommit(`Mover ${objName}`, 450);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                onBlur={flushPendingCommit}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-400 mb-0.5">{tr('Posición Y (px)', 'Position Y (px)')}</label>
              <NumberStepper
                size="sm"
                ariaLabel={tr('Posición Y del objeto (px)', 'Object Y position (px)')}
                value={Math.round(selectedObject.y)}
                onValueChange={val => {
                  onUpdateObject(selectedObject.id, { y: val }, null);
                  scheduleSettleCommit(`Mover ${objName}`, 450);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                onBlur={flushPendingCommit}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-400 mb-0.5">{tr('Ancho (px)', 'Width (px)')}</label>
              <NumberStepper
                size="sm"
                ariaLabel={tr('Ancho del objeto (px)', 'Object width (px)')}
                min={1}
                value={Math.round(selectedObject.width)}
                onValueChange={val => {
                  onUpdateObject(selectedObject.id, { width: Math.max(1, val) }, null);
                  scheduleSettleCommit(`Redimensionar ${objName}`, 450);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                onBlur={flushPendingCommit}
                className="w-full"
              />
            </div>
            <div>
              <label className="block text-[11px] text-neutral-400 mb-0.5">{tr('Alto (px)', 'Height (px)')}</label>
              <NumberStepper
                size="sm"
                ariaLabel={tr('Alto del objeto (px)', 'Object height (px)')}
                min={1}
                value={Math.round(selectedObject.height)}
                onValueChange={val => {
                  onUpdateObject(selectedObject.id, { height: Math.max(1, val) }, null);
                  scheduleSettleCommit(`Redimensionar ${objName}`, 450);
                }}
                onKeyDown={e => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                }}
                onBlur={flushPendingCommit}
                className="w-full"
              />
            </div>
          </div>

          {/* Rotation with dedicated commit on release */}
          <div>
            <div className="flex justify-between text-[11px] text-neutral-400 mb-0.5">
              <span>{tr('Rotación', 'Rotation')}</span>
              <span className="font-mono">{Math.round(selectedObject.rotation || 0)}°</span>
            </div>
            <RangeSlider
              aria-label={tr('Rotación', 'Rotation')}
              min={0}
              max={360}
              value={selectedObject.rotation || 0}
              unit="°"
              size="sm"
              onChange={e => {
                onUpdateObject(selectedObject.id, { rotation: Number(e.target.value) }, null);
                pendingActionRef.current = `Rotar ${objName}`;
              }}
              onKeyUp={() => scheduleSettleCommit(`Rotar ${objName}`, 150)}
              onPointerUp={flushPendingCommit}
              className="w-full"
            />
          </div>

          {/* Shape-specific Geometry & Corner Rounding */}
          {selectedObject.type === 'shape' &&
            (selectedObject.shapeType === 'polygon' || selectedObject.shapeType === 'star') && (
              <div className="pt-1 border-t border-neutral-800 space-y-1">
                <div className="flex justify-between text-[11px] text-neutral-400">
                  <span>{selectedObject.shapeType === 'star' ? tr('Puntas de estrella', 'Star points') : tr('Lados del polígono', 'Polygon sides')}</span>
                  <span className="font-mono text-white">{selectedObject.sides || (selectedObject.shapeType === 'star' ? 5 : 6)}</span>
                </div>
                <RangeSlider
                  aria-label={tr('Lados o puntas', 'Sides or points')}
                  min={3}
                  max={24}
                  value={selectedObject.sides || (selectedObject.shapeType === 'star' ? 5 : 6)}
                  size="sm"
                  onChange={e => {
                    onUpdateObject(selectedObject.id, { sides: Number(e.target.value) }, null);
                    pendingActionRef.current = `Ajustar ${objName}`;
                  }}
                  onKeyUp={() => scheduleSettleCommit(`Ajustar ${objName}`, 150)}
                  onPointerUp={flushPendingCommit}
                  className="w-full"
                />
              </div>
            )}

          {selectedObject.type === 'shape' && supportsCornerRounding(selectedObject.shapeType) && (() => {
            const shapeType = selectedObject.shapeType!;
            const isRect = shapeType === 'rect';
            const isStar = shapeType === 'star';

            if (isStar) {
              const sides = selectedObject.sides || 5;
              const { outerMaxR, innerMaxR } = getStarCornerMaxRadii(
                selectedObject.width,
                selectedObject.height,
                sides
              );
              const outerR = Math.min(
                outerMaxR,
                Math.round((selectedObject.cornerRadius ?? 0) * 10) / 10
              );
              const innerR = Math.min(
                innerMaxR,
                Math.round((selectedObject.innerCornerRadius ?? 0) * 10) / 10
              );
              const hasCustomVertices = Boolean(
                Array.isArray(selectedObject.vertexRadii) &&
                  selectedObject.vertexRadii.length > 0
              );

              const applyStarOuter = (rawVal: number) => {
                const clamped = Math.max(0, Math.min(outerMaxR, Number.isFinite(rawVal) ? rawVal : 0));
                let nextVertexRadii: number[] | undefined = undefined;
                if (Array.isArray(selectedObject.vertexRadii) && selectedObject.vertexRadii.length > 0) {
                  const updated = selectedObject.vertexRadii.map((v, idx) =>
                    idx % 2 === 0 ? clamped : v
                  );
                  const hasCustomInner = updated.some(
                    (v, idx) => idx % 2 === 1 && Math.abs(v - innerR) > 0.05
                  );
                  nextVertexRadii = hasCustomInner ? updated : undefined;
                }
                onUpdateObject(
                  selectedObject.id,
                  {
                    cornerRadius: clamped,
                    vertexRadii: nextVertexRadii,
                  },
                  null
                );
                pendingActionRef.current = `Redondear Puntas (${objName})`;
              };

              const applyStarInner = (rawVal: number) => {
                const clamped = Math.max(0, Math.min(innerMaxR, Number.isFinite(rawVal) ? rawVal : 0));
                let nextVertexRadii: number[] | undefined = undefined;
                if (Array.isArray(selectedObject.vertexRadii) && selectedObject.vertexRadii.length > 0) {
                  const updated = selectedObject.vertexRadii.map((v, idx) =>
                    idx % 2 === 1 ? clamped : v
                  );
                  const hasCustomOuter = updated.some(
                    (v, idx) => idx % 2 === 0 && Math.abs(v - outerR) > 0.05
                  );
                  nextVertexRadii = hasCustomOuter ? updated : undefined;
                }
                onUpdateObject(
                  selectedObject.id,
                  {
                    innerCornerRadius: clamped,
                    vertexRadii: nextVertexRadii,
                  },
                  null
                );
                pendingActionRef.current = `Redondear Ángulos Interiores (${objName})`;
              };

              return (
                <div
                  data-testid="shape-corner-radius-section"
                  className="pt-2 border-t border-neutral-800 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium text-neutral-300">
                      {tr('Redondeado de Esquinas', 'Corner Rounding')}
                    </span>
                    {hasCustomVertices && (
                      <button
                        type="button"
                        data-testid="reset-custom-vertex-radii"
                        onClick={() =>
                          onUpdateObject(
                            selectedObject.id,
                            { vertexRadii: undefined },
                            `Enlazar esquinas (${objName})`
                          )
                        }
                        className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] border bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/50 text-[var(--camaleon-accent)] hover:bg-[var(--camaleon-accent)]/25 transition cursor-pointer"
                        title={tr('Unificar esquinas editadas con Alt', 'Unify corners edited with Alt')}
                      >
                        <Link2 className="w-3 h-3" />
                        <span>{tr('Unificar', 'Unify')}</span>
                      </button>
                    )}
                  </div>

                  {/* Outer star tips */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-neutral-400">
                      <span>{tr('Puntas exteriores', 'Outer tips')}</span>
                      <span className="font-mono text-neutral-500">{tr('máx', 'max')} {outerMaxR} px</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <RangeSlider
                        aria-label={tr('Redondeado de puntas exteriores', 'Outer tips rounding')}
                        data-testid="star-outer-corner-slider"
                        min={0}
                        max={Math.max(0.5, outerMaxR)}
                        step={0.5}
                        value={outerR}
                        unit=" px"
                        size="sm"
                        onChange={e => applyStarOuter(Number(e.target.value))}
                        onKeyUp={() => scheduleSettleCommit(`Redondear Puntas (${objName})`, 150)}
                        onPointerUp={flushPendingCommit}
                        className="flex-1"
                      />
                      <NumberStepper
                        size="xs"
                        ariaLabel={tr('Redondeado de puntas exteriores (px)', 'Outer tips rounding (px)')}
                        dataTestId="star-outer-corner-input"
                        min={0}
                        max={outerMaxR}
                        step={0.5}
                        unit="px"
                        value={outerR}
                        onValueChange={val => {
                          applyStarOuter(val);
                          scheduleSettleCommit(`Redondear Puntas (${objName})`, 400);
                        }}
                        onKeyDown={e => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        }}
                        onBlur={flushPendingCommit}
                        className="w-[88px] shrink-0"
                      />
                    </div>
                  </div>

                  {/* Inner star angles */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] text-neutral-400">
                      <span>{tr('Ángulos interiores', 'Inner angles')}</span>
                      <span className="font-mono text-neutral-500">{tr('máx', 'max')} {innerMaxR} px</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <RangeSlider
                        aria-label={tr('Redondeado de ángulos interiores', 'Inner angles rounding')}
                        data-testid="star-inner-corner-slider"
                        min={0}
                        max={Math.max(0.5, innerMaxR)}
                        step={0.5}
                        value={innerR}
                        unit=" px"
                        size="sm"
                        onChange={e => applyStarInner(Number(e.target.value))}
                        onKeyUp={() => scheduleSettleCommit(`Redondear Ángulos Interiores (${objName})`, 150)}
                        onPointerUp={flushPendingCommit}
                        className="flex-1"
                      />
                      <NumberStepper
                        size="xs"
                        ariaLabel={tr('Redondeado de ángulos interiores (px)', 'Inner angles rounding (px)')}
                        dataTestId="star-inner-corner-input"
                        min={0}
                        max={innerMaxR}
                        step={0.5}
                        unit="px"
                        value={innerR}
                        onValueChange={val => {
                          applyStarInner(val);
                          scheduleSettleCommit(`Redondear Ángulos Interiores (${objName})`, 400);
                        }}
                        onKeyDown={e => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        }}
                        onBlur={flushPendingCommit}
                        className="w-[88px] shrink-0"
                      />
                    </div>
                  </div>
                </div>
              );
            }

            const maxR = Math.max(
              0,
              getMaxShapeCornerRadius(shapeType, selectedObject.width, selectedObject.height, selectedObject.sides)
            );
            const isLinked = !isRect || selectedObject.cornerRadiiLinked !== false;
            const rectRadii = isRect
              ? resolveRectCornerRadii(selectedObject)
              : { nw: 0, ne: 0, se: 0, sw: 0 };
            const uniformR = Math.min(
              maxR,
              Math.round((selectedObject.cornerRadius ?? (isRect ? rectRadii.nw : 0)) * 10) / 10
            );
            const hasCustomVertices =
              !isRect &&
              Boolean(
                Array.isArray(selectedObject.vertexRadii) &&
                  selectedObject.vertexRadii.length > 0
              );

            const cornerLabel =
              shapeType === 'rect'
                ? tr('Redondeado de Bordes', 'Corner Rounding')
                : shapeType === 'triangle'
                ? tr('Redondeado de Esquinas', 'Corner Rounding')
                : tr('Redondeado de Vértices', 'Vertex Rounding');

            const applyUniformCornerRadius = (rawVal: number, commitImmediate = false) => {
              const clamped = Math.max(0, Math.min(maxR, Number.isFinite(rawVal) ? rawVal : 0));
              onUpdateObject(
                selectedObject.id,
                {
                  cornerRadius: clamped,
                  ...(isRect
                    ? {
                        cornerRadiiLinked: true,
                        cornerRadii: { nw: clamped, ne: clamped, se: clamped, sw: clamped },
                      }
                    : {
                        vertexRadii: undefined,
                      }),
                },
                commitImmediate ? `Redondear ${objName}` : null
              );
              if (!commitImmediate) {
                pendingActionRef.current = `Redondear ${objName}`;
              }
            };

            const applyRectCorner = (key: RectCornerKey, rawVal: number) => {
              const clamped = Math.max(0, Math.min(maxR, Number.isFinite(rawVal) ? rawVal : 0));
              onUpdateObject(
                selectedObject.id,
                {
                  cornerRadiiLinked: false,
                  cornerRadii: { ...rectRadii, [key]: clamped },
                },
                null
              );
              scheduleSettleCommit(`Redondear esquina (${objName})`, 350);
            };

            return (
              <div
                data-testid="shape-corner-radius-section"
                className="pt-2 border-t border-neutral-800 space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-neutral-300">{cornerLabel}</span>
                  {isRect ? (
                    <button
                      type="button"
                      data-testid="toggle-corner-link"
                      onClick={() => {
                        if (isLinked) {
                          onUpdateObject(
                            selectedObject.id,
                            {
                              cornerRadiiLinked: false,
                              cornerRadii: { nw: uniformR, ne: uniformR, se: uniformR, sw: uniformR },
                            },
                            'Esquinas independientes'
                          );
                        } else {
                          const avg = Math.round(((rectRadii.nw + rectRadii.ne + rectRadii.se + rectRadii.sw) / 4) * 10) / 10;
                          onUpdateObject(
                            selectedObject.id,
                            {
                              cornerRadiiLinked: true,
                              cornerRadius: avg,
                              cornerRadii: { nw: avg, ne: avg, se: avg, sw: avg },
                            },
                            'Enlazar esquinas'
                          );
                        }
                      }}
                      title={isLinked ? tr('Editar cada esquina por separado', 'Edit each corner independently') : tr('Enlazar todas las esquinas', 'Link all corners')}
                      className={`flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] border transition cursor-pointer ${
                        isLinked
                          ? 'bg-neutral-800 border-neutral-700 text-neutral-300 hover:text-white'
                          : 'bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/50 text-[var(--camaleon-accent)]'
                      }`}
                    >
                      {isLinked ? <Link2 className="w-3 h-3" /> : <Unlink className="w-3 h-3" />}
                      <span>{isLinked ? tr('Enlazado', 'Linked') : tr('Individual', 'Individual')}</span>
                    </button>
                  ) : hasCustomVertices ? (
                    <button
                      type="button"
                      data-testid="reset-custom-vertex-radii"
                      onClick={() =>
                        onUpdateObject(
                          selectedObject.id,
                          { vertexRadii: undefined },
                          `Unificar esquinas (${objName})`
                        )
                      }
                      className="flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] border bg-[var(--camaleon-accent)]/15 border-[var(--camaleon-accent)]/50 text-[var(--camaleon-accent)] hover:bg-[var(--camaleon-accent)]/25 transition cursor-pointer"
                      title={tr('Unificar esquinas editadas con Alt', 'Unify corners edited with Alt')}
                    >
                      <Link2 className="w-3 h-3" />
                      <span>{tr('Unificar', 'Unify')}</span>
                    </button>
                  ) : null}
                </div>

                {isLinked ? (
                  <div className="flex items-center gap-2">
                    <RangeSlider
                      aria-label={cornerLabel}
                      data-testid="shape-corner-radius-slider"
                      min={0}
                      max={Math.max(1, maxR)}
                      step={0.5}
                      value={uniformR}
                      unit=" px"
                      size="sm"
                      className="flex-1"
                      onValueChange={v => applyUniformCornerRadius(v)}
                      onKeyUp={() => scheduleSettleCommit(`Redondear ${objName}`, 150)}
                      onPointerUp={flushPendingCommit}
                    />
                    <NumberStepper
                      size="xs"
                      ariaLabel={`${cornerLabel} (px)`}
                      dataTestId="shape-corner-radius-input"
                      min={0}
                      max={maxR}
                      step={1}
                      unit="px"
                      value={Math.round(uniformR * 10) / 10}
                      onValueChange={val => {
                        applyUniformCornerRadius(val);
                        scheduleSettleCommit(`Redondear ${objName}`, 400);
                      }}
                      onKeyDown={e => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      }}
                      onBlur={flushPendingCommit}
                      className="w-[88px] shrink-0"
                    />
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        { key: 'nw', label: tr('Sup. Izq', 'Top Left') },
                        { key: 'ne', label: tr('Sup. Der', 'Top Right') },
                        { key: 'sw', label: tr('Inf. Izq', 'Bottom Left') },
                        { key: 'se', label: tr('Inf. Der', 'Bottom Right') },
                      ] as const
                    ).map(c => (
                      <div key={c.key} className="bg-neutral-900/80 border border-neutral-800 rounded p-1.5 space-y-1">
                        <span className="block text-[10px] text-neutral-400">{c.label}</span>
                        <NumberStepper
                          size="xs"
                          ariaLabel={tr(`Radio esquina ${c.label}`, `Corner radius ${c.label}`)}
                          dataTestId={`corner-radius-${c.key}`}
                          min={0}
                          max={maxR}
                          step={1}
                          value={Math.round(rectRadii[c.key] * 10) / 10}
                          onValueChange={val => applyRectCorner(c.key, val)}
                          onKeyDown={e => {
                            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                          }}
                          onBlur={flushPendingCommit}
                          className="w-full"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}

          {selectedObject.type === 'shape' && selectedObject.shapeType === 'line' ? (
            <div data-testid="line-properties-section" className="pt-2 border-t border-neutral-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-[11px] text-neutral-400">{tr('Color de línea', 'Line color')}</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    aria-label={tr('Color de línea', 'Line color')}
                    value={selectedObject.stroke === 'none' ? '#000000' : selectedObject.stroke}
                    onChange={e => {
                      onUpdateObject(selectedObject.id, { stroke: e.target.value }, null);
                      scheduleSettleCommit(`Color (${objName})`, 350);
                    }}
                    onBlur={flushPendingCommit}
                    className="w-6 h-6 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
                  />
                  <span className="font-mono text-[11px] uppercase text-neutral-300">
                    {selectedObject.stroke === 'none' ? '#000000' : selectedObject.stroke}
                  </span>
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] text-neutral-400">
                  <span>{tr('Grosor', 'Thickness')}</span>
                  <span className="font-mono text-white">{Math.max(1, selectedObject.strokeWidth || 1)} px</span>
                </div>
                <div className="flex items-center gap-2">
                  <RangeSlider
                    aria-label={tr('Grosor de línea', 'Line thickness')}
                    data-testid="line-thickness-slider"
                    min={1}
                    max={100}
                    step={1}
                    value={Math.max(1, selectedObject.strokeWidth || 1)}
                    unit=" px"
                    size="sm"
                    onChange={e => {
                      const nextW = Math.max(1, Math.min(100, Number(e.target.value) || 1));
                      onUpdateObject(selectedObject.id, { strokeWidth: nextW }, null);
                      pendingActionRef.current = `Grosor (${objName})`;
                    }}
                    onKeyUp={() => scheduleSettleCommit(`Grosor (${objName})`, 150)}
                    onPointerUp={flushPendingCommit}
                    className="flex-1"
                  />
                  <NumberStepper
                    size="xs"
                    ariaLabel={tr('Grosor de línea (px)', 'Line thickness (px)')}
                    dataTestId="line-thickness-input"
                    min={1}
                    max={100}
                    unit="px"
                    value={Math.max(1, selectedObject.strokeWidth || 1)}
                    onValueChange={val => {
                      const nextW = Math.max(1, Math.min(100, val || 1));
                      onUpdateObject(selectedObject.id, { strokeWidth: nextW }, null);
                      scheduleSettleCommit(`Grosor (${objName})`, 400);
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    }}
                    onBlur={flushPendingCommit}
                    className="w-[88px] shrink-0"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <span className="block text-[11px] text-neutral-400">{tr('Puntas', 'Line caps')}</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="line-cap-round"
                    onClick={() =>
                      onUpdateObject(
                        selectedObject.id,
                        { strokeLinecap: 'round' },
                        'Puntas redondas'
                      )
                    }
                    className={`py-1 px-2 rounded text-[11px] border transition cursor-pointer ${
                      selectedObject.strokeLinecap === 'round'
                        ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                        : 'bg-neutral-800 border-neutral-700 text-neutral-300 hover:text-white'
                    }`}
                  >
                    {tr('Redondas', 'Round')}
                  </button>
                  <button
                    type="button"
                    data-testid="line-cap-square"
                    onClick={() =>
                      onUpdateObject(
                        selectedObject.id,
                        { strokeLinecap: 'square' },
                        'Puntas cuadradas'
                      )
                    }
                    className={`py-1 px-2 rounded text-[11px] border transition cursor-pointer ${
                      selectedObject.strokeLinecap !== 'round'
                        ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                        : 'bg-neutral-800 border-neutral-700 text-neutral-300 hover:text-white'
                    }`}
                  >
                    {tr('Cuadradas', 'Square')}
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={() =>
                  onUpdateObject(
                    selectedObject.id,
                    { lineFlipped: !selectedObject.lineFlipped },
                    'Invertir diagonal de línea'
                  )
                }
                className="w-full py-1 px-2 rounded bg-neutral-800 hover:bg-neutral-750 border border-neutral-700 text-neutral-200 text-[11px] flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                <ArrowLeftRight className="w-3 h-3 text-[var(--camaleon-accent)]" />
                <span>{tr('Invertir orientación diagonal', 'Flip diagonal orientation')}</span>
              </button>
            </div>
          ) : (
            /* Stroke & Fill */
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-neutral-800">
              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">{tr('Relleno', 'Fill')}</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    aria-label={tr('Color de relleno', 'Fill color')}
                    value={selectedObject.fill === 'none' ? '#ffffff' : selectedObject.fill}
                    onChange={e => {
                      onUpdateObject(selectedObject.id, { fill: e.target.value }, null);
                      scheduleSettleCommit(`Color de Relleno (${objName})`, 350);
                    }}
                    onBlur={flushPendingCommit}
                    className="w-6 h-6 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateObject(
                        selectedObject.id,
                        { fill: selectedObject.fill === 'none' ? '#90de4d' : 'none' },
                        `Alternar Relleno (${objName})`
                      )
                    }
                    className="text-[11px] text-neutral-400 hover:text-white"
                  >
                    {selectedObject.fill === 'none' ? tr('Ninguno', 'None') : 'Color'}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-neutral-400 mb-1">{tr('Contorno', 'Stroke')}</label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="color"
                    aria-label={tr('Color de contorno', 'Stroke color')}
                    value={selectedObject.stroke === 'none' ? '#000000' : selectedObject.stroke}
                    onChange={e => {
                      onUpdateObject(selectedObject.id, { stroke: e.target.value }, null);
                      scheduleSettleCommit(`Color de Contorno (${objName})`, 350);
                    }}
                    onBlur={flushPendingCommit}
                    className="w-6 h-6 rounded cursor-pointer border border-neutral-700 bg-transparent p-0"
                  />
                  <NumberStepper
                    size="sm"
                    ariaLabel={tr('Grosor de contorno', 'Stroke width')}
                    min={0}
                    max={50}
                    unit="px"
                    value={selectedObject.strokeWidth}
                    onValueChange={val => {
                      onUpdateObject(selectedObject.id, { strokeWidth: val }, null);
                      scheduleSettleCommit(`Grosor de Contorno (${objName})`, 450);
                    }}
                    onKeyDown={e => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    }}
                    onBlur={flushPendingCommit}
                    className="flex-1 min-w-[96px]"
                  />
                </div>
              </div>
            </div>
          )}
          {onUpdateLayer &&
            activeLayer.objects &&
            activeLayer.objects.filter(o => o.type === 'shape' || (o.type === 'path' && (o.points?.length ?? 0) >= 3)).length >= 2 && (
              <div
                data-testid="vector-boolean-ops-section"
                className="pt-2 border-t border-neutral-800 space-y-1.5"
              >
                <span className="block text-[10px] font-semibold uppercase tracking-wide text-neutral-400">
                  {tr('Operaciones Booleanas', 'Boolean Operations')}
                </span>
                <div className="grid grid-cols-4 gap-1">
                  {(
                    [
                      ['union', tr('Unir', 'Union'), tr('Unión booleana (A ∪ B)', 'Boolean union (A ∪ B)')],
                      ['subtract', tr('Restar', 'Subtract'), tr('Resta booleana (A \\ B)', 'Boolean subtract (A \\ B)')],
                      ['intersect', tr('Intersec.', 'Intersect'), tr('Intersección booleana (A ∩ B)', 'Boolean intersect (A ∩ B)')],
                      ['exclude', tr('Excluir', 'Exclude'), tr('Exclusión XOR (A △ B)', 'Boolean XOR exclude (A △ B)')],
                    ] as Array<[VectorBooleanOp, string, string]>
                  ).map(([op, label, title]) => (
                    <button
                      key={op}
                      type="button"
                      data-testid={`vector-bool-${op}`}
                      title={title}
                      onClick={() => {
                        const objs = activeLayer.objects || [];
                        const eligible = objs.filter(
                          o => o.type === 'shape' || (o.type === 'path' && (o.points?.length ?? 0) >= 3)
                        );
                        if (eligible.length < 2) return;
                        const a = eligible.find(o => o.id === selectedObject.id) ?? eligible[0];
                        const b = eligible.find(o => o.id !== a.id);
                        if (!a || !b) return;
                        const result = applyVectorBoolean(a, b, op);
                        if (!result) return;
                        const remaining = objs.filter(o => o.id !== a.id && o.id !== b.id);
                        onUpdateLayer(
                          activeLayer.id,
                          { objects: [...remaining, result] },
                          `Operación booleana: ${label}`
                        );
                      }}
                      className="py-1 px-1 rounded bg-neutral-800/90 hover:bg-neutral-700 border border-neutral-700 text-[10px] font-medium text-neutral-200 transition cursor-pointer"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
          {selectedObject.type === 'path' && (
            <div data-testid="path-properties-section" className="pt-2 border-t border-neutral-800 space-y-2.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-neutral-400 font-medium">{tr('Nodos Bézier', 'Bézier Nodes')}</span>
                <span className="font-mono text-white" data-testid="path-node-count">
                  {selectedObject.points?.length || 0} {tr('puntos', 'points')}
                </span>
              </div>

              <div className="space-y-1">
                <span className="block text-[11px] text-neutral-400">{tr('Estado del Trazado', 'Path State')}</span>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    data-testid="path-closed-btn"
                    onClick={() =>
                      onUpdateObject(
                        selectedObject.id,
                        { closed: true },
                        'Cerrar trazado vectorial'
                      )
                    }
                    className={`py-1 px-2 rounded text-[11px] border transition cursor-pointer ${
                      selectedObject.closed !== false
                        ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                        : 'bg-neutral-800 border-neutral-700 text-neutral-300 hover:text-white'
                    }`}
                  >
                    {tr('Cerrado', 'Closed')}
                  </button>
                  <button
                    type="button"
                    data-testid="path-open-btn"
                    onClick={() =>
                      onUpdateObject(
                        selectedObject.id,
                        { closed: false },
                        'Abrir trazado vectorial'
                      )
                    }
                    className={`py-1 px-2 rounded text-[11px] border transition cursor-pointer ${
                      selectedObject.closed === false
                        ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                        : 'bg-neutral-800 border-neutral-700 text-neutral-300 hover:text-white'
                    }`}
                  >
                    {tr('Abierto', 'Open')}
                  </button>
                </div>
              </div>

              {selectedObject.closed === false && (
                <div className="space-y-1">
                  <span className="block text-[11px] text-neutral-400">{tr('Puntas', 'Caps')}</span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      data-testid="path-cap-round"
                      onClick={() =>
                        onUpdateObject(
                          selectedObject.id,
                          { strokeLinecap: 'round' },
                          'Puntas redondas'
                        )
                      }
                      className={`py-1 px-2 rounded text-[11px] border transition cursor-pointer ${
                        selectedObject.strokeLinecap !== 'square'
                          ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                          : 'bg-neutral-800 border-neutral-700 text-neutral-300 hover:text-white'
                      }`}
                    >
                      {tr('Redondas', 'Round')}
                    </button>
                    <button
                      type="button"
                      data-testid="path-cap-square"
                      onClick={() =>
                        onUpdateObject(
                          selectedObject.id,
                          { strokeLinecap: 'square' },
                          'Puntas cuadradas'
                        )
                      }
                      className={`py-1 px-2 rounded text-[11px] border transition cursor-pointer ${
                        selectedObject.strokeLinecap === 'square'
                          ? 'bg-[var(--camaleon-accent)]/20 border-[var(--camaleon-accent)] text-[var(--camaleon-accent)] font-semibold'
                          : 'bg-neutral-800 border-neutral-700 text-neutral-300 hover:text-white'
                      }`}
                    >
                      {tr('Cuadradas', 'Square')}
                    </button>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-1.5 pt-1">
                {onSelectTool && (
                  <button
                    type="button"
                    data-testid="path-edit-nodes-btn"
                    onClick={() => onSelectTool('direct-select')}
                    className="py-1.5 px-2 rounded bg-neutral-800 hover:bg-neutral-700 border border-neutral-700 text-neutral-200 text-[11px] font-medium flex items-center justify-center gap-1 transition cursor-pointer"
                  >
                    <Crosshair className="w-3 h-3 text-[var(--camaleon-accent)]" />
                    <span>{tr('Editar Nodos (A)', 'Edit Nodes (A)')}</span>
                  </button>
                )}
                {onConvertPathToSelection && (
                  <button
                    type="button"
                    data-testid="path-to-selection-btn"
                    onClick={() => onConvertPathToSelection(selectedObject, activeLayer)}
                    className="py-1.5 px-2 rounded bg-[var(--camaleon-accent)]/15 hover:bg-[var(--camaleon-accent)]/25 border border-[var(--camaleon-accent)]/50 text-[var(--camaleon-accent)] text-[11px] font-semibold flex items-center justify-center gap-1 transition cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>{tr('Convertir en Selección', 'Make Selection')}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {selectedObject.type === 'shape' &&
            selectedObject.shapeType !== 'line' &&
            onConvertPathToSelection && (
              <div className="pt-2 border-t border-neutral-800">
                <button
                  type="button"
                  data-testid="shape-to-selection-btn"
                  onClick={() => onConvertPathToSelection(selectedObject, activeLayer)}
                  className="w-full py-1.5 px-2 rounded bg-[var(--camaleon-accent)]/15 hover:bg-[var(--camaleon-accent)]/25 border border-[var(--camaleon-accent)]/50 text-[var(--camaleon-accent)] text-[11px] font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer"
                >
                  <Sparkles className="w-3 h-3" />
                  <span>{tr('Convertir en Selección', 'Make Selection')}</span>
                </button>
              </div>
            )}
        </div>
      )}

      {/* Color Management Inspector */}
      {doc &&
        activeTool !== 'gradient' &&
        activeLayer.type !== 'adjustment' &&
        activeLayer.type !== 'gradient' &&
        activeLayer.type !== 'text' &&
        selectedObject?.type !== 'text' &&
        activeLayer.type !== 'shape' &&
        selectedObject?.type !== 'shape' &&
        selectedObject?.type !== 'path' && (
        <div
          data-testid="properties-color-management"
          className="pt-3 border-t border-neutral-800 space-y-2.5 text-[11px]"
        >
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-semibold text-neutral-300">
              <Palette className="w-3.5 h-3.5 text-[var(--camaleon-accent)]" />
              <span>{tr('Gestión de Color', 'Color Management')}</span>
            </span>
            <button
              type="button"
              onClick={onOpenColorSettings}
              className="text-[11px] text-neutral-400 hover:text-white underline-offset-2 hover:underline cursor-pointer"
            >
              {tr('Ajustes...', 'Settings...')}
            </button>
          </div>

          <div className="space-y-1 text-neutral-400">
            <div className="flex items-center justify-between gap-2">
              <span>{tr('Documento', 'Document')}</span>
              <span className="font-mono text-neutral-200 truncate">
                {getProfileDisplayName(
                  doc.workingProfile || doc.colorSpace || 'srgb',
                  doc.workingProfileName
                )}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span>{tr('Fusión', 'Blending')}</span>
              <span className="font-mono text-neutral-300">
                {(doc.blendColorPolicy || colorSettings?.blendColorPolicy) === 'linear-rgb'
                  ? tr('RGB Lineal (1.0)', 'Linear RGB (1.0)')
                  : tr('Gamma sRGB (2.2)', 'sRGB Gamma (2.2)')}
              </span>
            </div>
            {activeLayer.colorProfileInfo && (
              <div className="flex items-center justify-between gap-2">
                <span>{tr('Capa', 'Layer')}</span>
                <span className="font-mono text-neutral-200 truncate">
                  {activeLayer.colorProfileInfo.profileName}
                </span>
              </div>
            )}
          </div>

          {activeLayer.colorProfileInfo?.warningMessage && (
            <div className="text-[11px] text-amber-300/90 leading-snug border-l-2 border-amber-500/60 pl-2">
              {activeLayer.colorProfileInfo.warningMessage}
            </div>
          )}

          {activeLayer.colorProfileInfo &&
            (activeLayer.colorProfileInfo.status === 'preserved-embedded' ||
              activeLayer.colorProfileInfo.isMissingProfile) &&
            onConvertActiveLayerToWorking && (
              <button
                type="button"
                onClick={onConvertActiveLayerToWorking}
                className="w-full py-1 px-2 rounded bg-neutral-800 hover:bg-neutral-750 border border-neutral-700 text-neutral-200 text-[11px] font-medium transition-colors"
              >
                {tr('Convertir capa al espacio de trabajo', 'Convert layer to working space')}
              </button>
            )}

          <div className="flex items-center gap-1.5 pt-0.5">
            <button
              type="button"
              onClick={onOpenAssignProfile}
              className="flex-1 py-1 px-2 rounded bg-neutral-950 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 text-[11px] transition-colors"
            >
              {tr('Asignar...', 'Assign...')}
            </button>
            <button
              type="button"
              onClick={onOpenConvertProfile}
              className="flex-1 py-1 px-2 rounded bg-neutral-950 hover:bg-neutral-800 border border-neutral-800 text-neutral-300 text-[11px] transition-colors"
            >
              {tr('Convertir...', 'Convert...')}
            </button>
          </div>

          {colorSettings && onChangeEyedropperTarget && (
            <div className="pt-1 border-t border-neutral-800/70 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-neutral-400">{tr('Cuentagotas', 'Eyedropper')}</span>
                <StyledSelect
                  size="xs"
                  ariaLabel={tr('Modo de muestreo de cuentagotas', 'Eyedropper sampling mode')}
                  testId="eyedropper-target-select"
                  value={colorSettings.eyedropperTarget}
                  options={[
                    { value: 'composited', label: tr('Compuesto', 'Composited') },
                    { value: 'layer-original', label: tr('Capa original', 'Original layer') },
                  ] as ReadonlyArray<StyledSelectOption<EyedropperSampleTarget>>}
                  onChange={val => onChangeEyedropperTarget(val)}
                  className="min-w-[120px]"
                />
              </div>
              {sampledColorDetail && (
                <div
                  data-testid="sampled-color-rgb-readout"
                  className="flex items-center justify-between font-mono tabular-nums text-[11px] text-neutral-300"
                >
                  <span>
                    RGB ({sampledColorDetail.r}, {sampledColorDetail.g}, {sampledColorDetail.b})
                  </span>
                  <span className="uppercase text-neutral-400">{sampledColorDetail.hex}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
});
