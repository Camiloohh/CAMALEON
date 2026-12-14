import { LengthUnit } from '../types/editor';

export type GuideOrientation = 'horizontal' | 'vertical';

export interface GuideLine {
  id: string;
  orientation: GuideOrientation;
  position: number; // Y in doc px when horizontal, X in doc px when vertical
  color?: string;
}

export function createGuide(
  orientation: GuideOrientation,
  position: number,
  color?: string,
  id?: string
): GuideLine {
  return {
    id: id || `guide_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    orientation,
    position: Math.round(position * 10) / 10,
    color,
  };
}

export function moveGuide(
  guides: GuideLine[],
  id: string,
  nextPosition: number
): GuideLine[] {
  const rounded = Math.round(nextPosition * 10) / 10;
  return guides.map((g) => (g.id === id ? { ...g, position: rounded } : g));
}

export function removeGuide(guides: GuideLine[], id: string): GuideLine[] {
  return guides.filter((g) => g.id !== id);
}

export function isGuideInsideRange(
  orientation: GuideOrientation,
  position: number,
  docWidth: number,
  docHeight: number,
  margin = 0
): boolean {
  const limit = orientation === 'vertical' ? docWidth : docHeight;
  return position >= -margin && position <= limit + margin;
}

export function cloneGuides(guides?: GuideLine[]): GuideLine[] | undefined {
  if (!guides) return undefined;
  return guides.map((g) => ({ ...g }));
}

export function formatGuideCoordinate(
  positionPx: number,
  unit: LengthUnit = 'px',
  dpi = 72
): string {
  const safeDpi = Math.max(1, dpi);
  if (unit === 'px') return `${Math.round(positionPx)} px`;
  if (unit === 'in') return `${(positionPx / safeDpi).toFixed(2)} in`;
  if (unit === 'cm') return `${((positionPx / safeDpi) * 2.54).toFixed(2)} cm`;
  return `${((positionPx / safeDpi) * 25.4).toFixed(1)} mm`;
}
