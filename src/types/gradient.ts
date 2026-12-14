import type { BlendMode } from './editor';

export type GradientShapeType =
  | 'linear'
  | 'radial'
  | 'angular'
  | 'reflected'
  | 'diamond'
  | 'star'
  | 'heart'
  | 'rectangular';

export type GradientMode = 'smooth' | 'bands';
export type GradientInterpolation = 'rgb' | 'oklab';
export type GradientTargetMode = 'layer' | 'raster';

export interface GradientColorStop {
  id: string;
  color: string; // hex #RRGGBB
  position: number; // 0 to 100 (%)
  midpoint?: number; // 5 to 95 (%), default 50 (relative position between this stop and the next)
}

export interface GradientOpacityStop {
  id: string;
  opacity: number; // 0 to 100 (%)
  position: number; // 0 to 100 (%)
}

export interface GradientLayerData {
  shape: GradientShapeType;
  mode: GradientMode;
  bandCount: number; // 2 to 64
  bandHardness: number; // 0 to 100 (100 = sharp steps, < 100 = smooth edge transition)
  interpolation: GradientInterpolation;
  dithering: boolean;
  reverse: boolean;
  clipToShape: boolean; // true = transparent outside t > 1; false = extend clamp
  // Spatial geometry in document pixel coordinates
  centerX: number; // center/start X in doc px
  centerY: number; // center/start Y in doc px
  endX: number; // end X in doc px (defines direction + primary radius/half-length)
  endY: number; // end Y in doc px
  angle: number; // degrees (-180..360)
  scale: number; // percentage (10..500), default 100
  aspectRatio: number; // width/height proportion (0.2..5.0), default 1.0
  // Shape-specific geometry controls
  starPoints: number; // 3..24 (for 'star')
  starInnerRatio: number; // 0.15..0.90 (for 'star')
  rectCornerRadius: number; // 0..100 (% of min half-extent, for 'rectangular')
  // Stops
  colorStops: GradientColorStop[];
  opacityStops: GradientOpacityStop[];
  presetId?: string;
}

export interface GradientToolSettings {
  targetMode: GradientTargetMode;
  globalOpacity: number; // 1..100 (%)
  blendMode: BlendMode;
  data: GradientLayerData;
}

export interface GradientPreset {
  id: string;
  name: string;
  isBuiltin?: boolean;
  category?: string;
  data: GradientLayerData;
}
