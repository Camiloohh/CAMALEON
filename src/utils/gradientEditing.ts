import type { GradientLayerData } from '../types/gradient';
import { clampNum, computeGradientGeometryBasis } from './gradientEngine';

export function gradientHex(input: string): string | null {
  const hex = input.trim().replace(/^#/, '');
  if (!/^(?:[a-f\d]{3}|[a-f\d]{6})$/i.test(hex)) return null;
  return '#' + (hex.length === 3 ? hex.replace(/./g, '$&$&') : hex).toLowerCase();
}

export function gradientTrackPosition(percent: number, reverse: boolean) {
  return reverse ? 100 - percent : percent;
}

export function hasGradientAspect(data: GradientLayerData) {
  return data.shape !== 'linear' && data.shape !== 'reflected';
}

// Documents store the unscaled vector. All handles and coordinate inputs use
// the visible endpoint so the pointer stays on the gradient at every scale.
export function gradientEnd(data: GradientLayerData) {
  const { centerX, centerY, radius, ux, uy } = computeGradientGeometryBasis(data);
  return { x: centerX + ux * radius, y: centerY + uy * radius };
}

export function gradientVector(data: GradientLayerData, x: number, y: number, endX: number, endY: number) {
  const scale = clampNum(data.scale / 100, 0.1, 10);
  const dx = endX - x, dy = endY - y;
  const angle = Math.hypot(dx, dy) < 1e-6 ? data.angle : Math.atan2(dy, dx) * 180 / Math.PI;
  return { ...data, centerX: x, centerY: y, endX: x + dx / scale, endY: y + dy / scale,
    angle: Math.round(angle * 10) / 10 };
}

export function rotateGradient(data: GradientLayerData, angle: number) {
  const radius = Math.max(1, Math.hypot(data.endX - data.centerX, data.endY - data.centerY));
  const rad = angle * Math.PI / 180;
  return { ...data, angle, endX: data.centerX + Math.cos(rad) * radius,
    endY: data.centerY + Math.sin(rad) * radius };
}

export function gradientAspectAt(data: GradientLayerData, x: number, y: number) {
  const { centerX, centerY, radius, ux, uy } = computeGradientGeometryBasis(data);
  const distance = Math.abs((y - centerY) * ux - (x - centerX) * uy);
  return Math.round(clampNum(distance / radius, 0.2, 5) * 100) / 100;
}

// The CPU and WebGL star functions have their first valley on the negative Y axis.
export function gradientStarHandle(data: GradientLayerData) {
  const { centerX, centerY, radius, ux, uy, aspectRatio } = computeGradientGeometryBasis(data);
  const distance = radius * aspectRatio * data.starInnerRatio;
  return { x: centerX + uy * distance, y: centerY - ux * distance };
}

export function gradientStarRatioAt(data: GradientLayerData, x: number, y: number) {
  const { centerX, centerY, radius, ux, uy, aspectRatio } = computeGradientGeometryBasis(data);
  const dx = x - centerX, dy = y - centerY;
  const d = Math.hypot(dx * ux + dy * uy, (dy * ux - dx * uy) / aspectRatio);
  return Math.round(clampNum(d / radius, 0.15, 0.9) * 100) / 100;
}
