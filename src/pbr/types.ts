import type { ProfessionalFilterType } from '../filters/types';
import type { TechnicalMapRole } from '../types/editor';

export interface TechnicalMapBuffer {
  width: number;
  height: number;
  /** Number of 16-bit channels stored in u16 (1 for height/roughness/ao/curvature, 4 for RGBA normal/packed) */
  channels: 1 | 4;
  bitDepth: 8 | 16;
  /** Exact 16-bit integer samples [0..65535] */
  u16: Uint16Array;
  /** Bumped on every regeneration or manual paint edit */
  version: number;
}

export interface PbrSourceImage {
  width: number;
  height: number;
  rgba: Uint8ClampedArray;
  /** Optional native 16-bit height/scalar/RGBA precision buffer when source is a linked 16-bit technical map */
  u16?: Uint16Array;
  u16Channels?: 1 | 4;
  /** Optional mask alpha buffer [0..255] if Channel Packing targets a layer mask */
  maskAlpha?: Uint8ClampedArray;
  role?: TechnicalMapRole;
  isNonColorData?: boolean;
}

export interface PbrMaterialInputs {
  baseColor?: PbrSourceImage | null;
  normal?: PbrSourceImage | null;
  height?: PbrSourceImage | null;
  roughness?: PbrSourceImage | null;
  ao?: PbrSourceImage | null;
  curvature?: PbrSourceImage | null;
}

export function filterTypeToTechnicalRole(type: ProfessionalFilterType): TechnicalMapRole | null {
  switch (type) {
    case 'height-map':
      return 'height';
    case 'normal-map':
      return 'normal';
    case 'roughness-map':
      return 'roughness';
    case 'ambient-occlusion':
      return 'ao';
    case 'curvature-map':
      return 'curvature';
    case 'seamless-texture':
      return 'seamless';
    case 'channel-packing':
      return 'packed';
    default:
      return null;
  }
}

export function isNonColorTechnicalFilter(type: ProfessionalFilterType): boolean {
  return (
    type === 'normal-map' ||
    type === 'height-map' ||
    type === 'roughness-map' ||
    type === 'ambient-occlusion' ||
    type === 'curvature-map' ||
    type === 'channel-packing'
  );
}
