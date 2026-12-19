import type {
  BlendMode,
  CropBox,
  CustomFont,
  Layer,
  SelectionToolSettings,
  ShapeType,
  ToolType,
  VectorObject,
} from '../../types/editor';
import type { GradientLayerData, GradientPreset, GradientToolSettings } from '../../types/gradient';
import type { SnapConfig } from '../../utils/snapping';
import type { BrushPreset } from '../../types/brushes';

export interface ToolSettings {
  brushSize: number;
  brushHardness: number;
  brushOpacity: number;
  brushFlow: number;
  brushSmoothing: number;
  stylusDynamics?: Partial<import('../../utils/stylusDynamics').StylusDynamicsConfig>;
  activeBrushId: string;
  brushColor: string;
  fillTolerance: number;
  shapeFill: string;
  shapeStroke: string;
  shapeStrokeWidth: number;
  shapeLineCap?: 'round' | 'square';
  shapeSides: number;
  fontFamily: string;
  fontSize: number;
  fontWeight: string;
  textAlign: 'left' | 'center' | 'right';
  textColor: string;
  letterSpacing?: number;
  lineHeight?: number;
  wordSpacing?: number;
  textMode?: 'point' | 'box';
  cloneAligned?: boolean;
  cloneSampleAllLayers?: boolean;
  healingMode?: 'spot' | 'sampled';
  penFreeformSmoothing?: number;
  penAutoCloseFreeform?: boolean;
}

export interface ToolOptionsBarProps {
  activeTool: ToolType;
  settings: ToolSettings;
  onUpdateSettings: (settings: Partial<ToolSettings>) => void;
  activeShape: ShapeType;
  onSelectShape: (shape: ShapeType) => void;
  selectedVectorObject?: VectorObject | null;
  onDeleteSelectedObject?: () => void;
  cropBox?: CropBox;
  onUpdateCropBox?: (updates: Partial<CropBox>) => void;
  onApplyCrop?: () => void;
  onCancelCrop?: () => void;
  onFlipHorizontal?: () => void;
  onFlipVertical?: () => void;
  customFonts?: CustomFont[];
  onOpenFontsModal?: () => void;
  onInstallFontFile?: (file: File) => Promise<void>;
  activeBrushPreset?: BrushPreset;
  onOpenBrushesPanel?: () => void;
  isEditingMask?: boolean;
  maskForegroundColor?: string;
  onMaskForegroundColorChange?: (color: string) => void;
  selectionSettings?: SelectionToolSettings;
  onUpdateSelectionSettings?: (updates: Partial<SelectionToolSettings>) => void;
  hasSelection?: boolean;
  onInvertSelection?: () => void;
  onDeselect?: () => void;
  onOpenModifySelection?: () => void;
  viewRotation?: number;
  onViewRotationChange?: (deg: number) => void;
  viewFlipH?: boolean;
  viewFlipV?: boolean;
  onToggleFlipView?: () => void;
  onToggleFlipViewVertical?: () => void;
  onResetViewTransform?: () => void;
  onAiDetectObjects?: () => void;
  onAiRemoveSelectedObject?: () => void;
  detectedObjectsCount?: number;
  onClearDetectedObjects?: () => void;
  isAiBusy?: boolean;
  gradientSettings?: GradientToolSettings;
  onUpdateGradientSettings?: (
    updater:
      | Partial<GradientToolSettings>
      | ((prev: GradientToolSettings) => GradientToolSettings)
  ) => void;
  activeGradientLayer?: Layer | null;
  gradientLayerLocked?: boolean;
  onUpdateActiveGradientLayer?: (
    layerId: string,
    nextData: GradientLayerData,
    opts?: { opacity?: number; blendMode?: BlendMode; actionName?: string | null }
  ) => void;
  onApplyGradientTool?: () => void;
  onResetGradientTool?: () => void;
  gradientPresets?: GradientPreset[];
  onSaveGradientPreset?: (name: string, data: GradientLayerData) => GradientPreset | void;
  onRenameGradientPreset?: (id: string, newName: string) => void;
  onDuplicateGradientPreset?: (preset: GradientPreset) => GradientPreset | void;
  onDeleteGradientPreset?: (id: string) => void;
  cloneSourceAnchor?: { docX: number; docY: number } | null;
  onClearCloneSource?: () => void;
  onUpdateSelectedVectorObject?: (
    id: string,
    updates: Partial<VectorObject>,
    actionName?: string | null
  ) => void;
  snapConfig?: SnapConfig;
  onUpdateSnapConfig?: (partial: Partial<SnapConfig>) => void;
  onSelectTool?: (tool: ToolType) => void;
  onConvertPathToSelection?: () => void;
}
