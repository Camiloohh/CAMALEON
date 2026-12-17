import React from 'react';
import { isBrushOrEraserTool, isPenTool, isSelectionTool } from '../constants/shortcuts';
import type { ToolOptionsBarProps } from './toolOptions/types';
import { SelectionOptions } from './toolOptions/SelectionOptions';
import { BrushOptions } from './toolOptions/BrushOptions';
import { FillOptions } from './toolOptions/FillOptions';
import { VectorOptions } from './toolOptions/VectorOptions';
import { TextOptions } from './toolOptions/TextOptions';
import { TransformOptions } from './toolOptions/TransformOptions';
import { CropOptions } from './toolOptions/CropOptions';
import { GradientOptions } from './toolOptions/GradientOptions';

export type { ToolSettings } from './toolOptions/types';

export const ToolOptionsBar: React.FC<ToolOptionsBarProps> = React.memo(props => {
  const { activeTool } = props;
  return (
    <div className={`${activeTool === 'gradient' ? 'min-h-9 py-1' : 'h-9'} border-b border-neutral-800 bg-neutral-900/95 text-neutral-300 px-3 flex items-center gap-3 text-xs select-none z-10 shrink-0 overflow-x-auto`}>
      {isSelectionTool(activeTool) && <SelectionOptions {...props} />}
      {isBrushOrEraserTool(activeTool) && <BrushOptions {...props} />}
      {(activeTool === 'fill' || activeTool === 'eyedropper') && <FillOptions {...props} />}
      {(isPenTool(activeTool) || activeTool === 'shape') && <VectorOptions {...props} />}
      {activeTool === 'text' && <TextOptions {...props} />}
      {(activeTool === 'select' || activeTool === 'direct-select' || activeTool === 'rotate-view') && <TransformOptions {...props} />}
      {activeTool === 'crop' && <CropOptions {...props} />}
      {activeTool === 'gradient' && <GradientOptions {...props} />}
    </div>
  );
});
