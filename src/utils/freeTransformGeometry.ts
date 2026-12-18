import type { FreeTransformState, Point } from '../types/editor';
import {
  computeQuadBoundingBox, getDefaultQuadCorners, isNonRectangularQuad, type QuadCorners,
} from './perspectiveTransform';

type Box = Pick<FreeTransformState, 'x' | 'y' | 'width' | 'height' | 'rotation'>;
type Geometry = Box & Pick<FreeTransformState, 'quadCorners'>;

export function originalGeometry(ft: FreeTransformState): Geometry {
  return { x: ft.origX, y: ft.origY, width: ft.origW, height: ft.origH, rotation: ft.origRotation, quadCorners: undefined };
}

export function hasGeometryChange(ft: FreeTransformState) {
  return !!ft.flip || !!(ft.quadCorners && isNonRectangularQuad(ft.quadCorners)) ||
    Math.abs(ft.x - ft.origX) > 1e-6 || Math.abs(ft.y - ft.origY) > 1e-6 ||
    Math.abs(ft.width - ft.origW) > 1e-6 || Math.abs(ft.height - ft.origH) > 1e-6 ||
    Math.abs((ft.rotation - ft.origRotation) % 360) > 1e-6;
}

export function transformCorners(box: Geometry) {
  return box.quadCorners ?? getDefaultQuadCorners(box.x, box.y, box.width, box.height, box.rotation);
}

function side(a: Point, b: Point, p: Point) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

export function containsPoint(box: Geometry, point: Point) {
  const q = transformCorners(box);
  return q.every((a, i) => side(a, q[(i + 1) % 4], point) >= -1e-6);
}

// Crossed or collapsed edges cannot be mapped to the source by a single homography.
export function validQuad(q: QuadCorners) {
  return q.every((a, i) => {
    const b = q[(i + 1) % 4];
    const area = side(a, b, q[(i + 2) % 4]);
    return Number.isFinite(area) && area > 0.01 && Math.hypot(b.x - a.x, b.y - a.y) >= 0.5;
  });
}

export function geometryFromQuad(q: QuadCorners): Geometry {
  if (isNonRectangularQuad(q)) return { ...computeQuadBoundingBox(q), rotation: 0, quadCorners: q };
  // Recover the oriented rectangle, not the larger axis-aligned outline.
  const [a, b, c, d] = q;
  const width = Math.hypot(b.x - a.x, b.y - a.y);
  const height = Math.hypot(d.x - a.x, d.y - a.y);
  return {
    x: (a.x + c.x - width) / 2, y: (a.y + c.y - height) / 2, width, height,
    rotation: Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI, quadCorners: undefined,
  };
}

// Normal mode scales the entire deformed outline. Keep its relative corner offsets.
export function resizeCorners(q: QuadCorners, from: Omit<Box,'rotation'>, to: Omit<Box,'rotation'>): QuadCorners {
  return q.map(p => ({
    x: to.x + (p.x - from.x) * to.width / from.width,
    y: to.y + (p.y - from.y) * to.height / from.height,
  })) as QuadCorners;
}

export function translateTransform(ft: FreeTransformState, dx: number, dy: number) {
  const quadCorners = ft.quadCorners?.map(p => ({ x: p.x + dx, y: p.y + dy })) as QuadCorners | undefined;
  return { x: ft.x + dx, y: ft.y + dy, quadCorners };
}

export function resizeTransform(ft: FreeTransformState, axis: 'width' | 'height', value: number): Geometry {
  const scale = value / ft[axis];
  const width = axis === 'width' ? value : ft.lockAspectRatio ? Math.max(1, Math.round(ft.width * scale)) : ft.width;
  const height = axis === 'height' ? value : ft.lockAspectRatio ? Math.max(1, Math.round(ft.height * scale)) : ft.height;
  const box = { x: ft.x + (ft.width - width) / 2, y: ft.y + (ft.height - height) / 2, width, height };
  if (ft.quadCorners && isNonRectangularQuad(ft.quadCorners)) {
    const q = resizeCorners(ft.quadCorners, ft, box);
    return validQuad(q) ? { ...box, rotation: 0, quadCorners: q } : ft;
  }
  return { ...box, rotation: ft.rotation, quadCorners: undefined };
}

export function outlineAngle(box: Geometry) {
  const q = box.quadCorners;
  return q && isNonRectangularQuad(q)
    ? Math.atan2(q[1].y - q[0].y, q[1].x - q[0].x) * 180 / Math.PI
    : box.rotation;
}

export function rotateTransform(box: Geometry, angle: number): Geometry {
  const { x, y, width, height, quadCorners: q } = box;
  if (!q || !isNonRectangularQuad(q)) return { x, y, width, height, rotation: angle, quadCorners: undefined };
  const cx = x + width / 2, cy = y + height / 2;
  const rad = (angle - outlineAngle(box)) * Math.PI / 180;
  const cos = Math.cos(rad), sin = Math.sin(rad);
  return geometryFromQuad(q.map(p => ({
    x: cx + (p.x - cx) * cos - (p.y - cy) * sin,
    y: cy + (p.x - cx) * sin + (p.y - cy) * cos,
  })) as QuadCorners);
}
