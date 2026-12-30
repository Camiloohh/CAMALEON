import React from 'react';
import {
  PaintBucket,
  Sparkles,
  SunMedium,
  SlidersHorizontal,
  TrendingUp,
  Disc,
  Scale,
  CircleDot,
  Camera,
  FlipHorizontal,
  LayoutGrid,
  Binary,
  Droplets,
  Wind,
  Focus,
  ShieldCheck,
  Sun,
  Grid2x2,
  CircleDashed,
  Waves,
  Compass,
  Mountain,
  Gauge,
  Contrast,
  Activity,
  Grid3x3,
  Layers,
  Aperture,
  Sliders,
  Film,
  Zap,
  Circle,
  Palette,
  Tv,
  ScanLine,
  Gem,
  SquareDot,
} from 'lucide-react';
import { AdjustmentType, SmartFilterEffectType } from '../../types/adjustments';

interface AdjustmentIconProps {
  type: AdjustmentType | SmartFilterEffectType;
  className?: string;
}

export const AdjustmentIcon: React.FC<AdjustmentIconProps> = ({ type, className = 'w-4 h-4' }) => {
  switch (type) {
    case 'camera-raw': return <Aperture className={className} />;
    case 'color-fill':
      return <PaintBucket className={`${className} text-rose-400`} />;
    case 'gradient-map':
    case 'gradient-fill':
      return <Sparkles className={`${className} text-pink-400`} />;
    case 'brightness-contrast':
      return <SunMedium className={`${className} text-amber-400`} />;
    case 'levels':
      return <SlidersHorizontal className={`${className} text-sky-400`} />;
    case 'curves':
      return <TrendingUp className={`${className} text-[var(--camaleon-accent)]`} />;
    case 'hue-saturation':
      return <Disc className={`${className} text-fuchsia-400`} />;
    case 'color-balance':
      return <Scale className={`${className} text-cyan-400`} />;
    case 'black-white':
      return <CircleDot className={`${className} text-neutral-300`} />;
    case 'photo-filter':
      return <Camera className={`${className} text-orange-400`} />;
    case 'invert':
      return <FlipHorizontal className={`${className} text-indigo-400`} />;
    case 'posterize':
      return <LayoutGrid className={`${className} text-teal-400`} />;
    case 'threshold':
      return <Binary className={`${className} text-violet-300`} />;
    case 'field-blur':
    case 'gaussian-blur':
      return <Droplets className={`${className} text-sky-400`} />;
    case 'motion-blur':
      return <Wind className={`${className} text-cyan-400`} />;
    case 'smart-sharpen':
      return <Focus className={`${className} text-[var(--camaleon-accent)]`} />;
    case 'median':
    case 'reduce-noise':
      return <ShieldCheck className={`${className} text-emerald-400`} />;
    case 'bloom':
      return <Sun className={`${className} text-amber-300`} />;
    case 'halftone':
      return <CircleDashed className={`${className} text-pink-400`} />;
    case 'mosaic':
      return <Grid2x2 className={`${className} text-indigo-400`} />;
    case 'liquify':
      return <Waves className={`${className} text-purple-400`} />;
    case 'normal-map':
      return <Compass className={`${className} text-indigo-400`} />;
    case 'height-map':
      return <Mountain className={`${className} text-stone-300`} />;
    case 'roughness-map':
      return <Gauge className={`${className} text-amber-400`} />;
    case 'ambient-occlusion':
      return <Contrast className={`${className} text-neutral-300`} />;
    case 'curvature-map':
      return <Activity className={`${className} text-emerald-400`} />;
    case 'seamless-texture':
      return <Grid3x3 className={`${className} text-cyan-400`} />;
    case 'channel-packing':
      return <Layers className={`${className} text-[var(--camaleon-accent)]`} />;
    case 'chromatic-aberration':
      return <Sliders className={`${className} text-rose-400`} />;
    case 'add-noise':
      return <Film className={`${className} text-amber-300`} />;
    case 'lens-flare':
      return <Sun className={`${className} text-yellow-300`} />;
    case 'neon-glow':
      return <Zap className={`${className} text-cyan-300`} />;
    case 'vignette':
      return <Circle className={`${className} text-neutral-400`} />;
    case 'duotone-tritone':
      return <Palette className={`${className} text-violet-400`} />;
    case 'glass':
    case 'rgb-glitch':
      return <Tv className={`${className} text-fuchsia-400`} />;
    case 'tilt-shift':
      return <ScanLine className={`${className} text-sky-300`} />;
    case 'prism-dispersion':
      return <Gem className={`${className} text-indigo-300`} />;
    case 'bokeh-blur':
      return <Aperture className={`${className} text-emerald-300`} />;
    case 'glassmorphism':
      return <SquareDot className={`${className} text-sky-200`} />;
    default:
      return <SunMedium className={`${className} text-[var(--camaleon-accent)]`} />;
  }
};
