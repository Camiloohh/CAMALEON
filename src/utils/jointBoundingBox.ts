/**
 * Joint Bounding Box calculation and multi-object transformation engine.
 * Computes exact outer envelope bounds taking position, size, and rotation into account,
 * matching Photoshop's Free Transform & Show Transform Controls.
 */

export interface BoundingBoxElement {
  id: string;
  layerId: string;
  type: 'vector' | 'raster' | 'group' | 'smart_object';
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
  fontSize?: number;
}

export interface JointBoundingBox {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  isMulti: boolean;
  elementIds: string[];
}

/**
 * Rotates a 2D point around a center origin by angle in degrees
 */
export function rotatePoint(
  x: number,
  y: number,
  cx: number,
  cy: number,
  angleDeg: number
): { x: number; y: number } {
  if (!angleDeg) return { x, y };
  const rad = (angleDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = x - cx;
  const dy = y - cy;
  return {
    x: cx + dx * cos - dy * sin,
    y: cy + dx * sin + dy * cos,
  };
}

/**
 * Calculates the 4 rotated corner coordinates of an element in canvas coordinate space
 */
export function getElementRotatedCorners(elem: {
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
}): Array<{ x: number; y: number }> {
  const { x, y, width, height, rotation = 0 } = elem;
  const cx = x + width / 2;
  const cy = y + height / 2;

  const corners = [
    { x, y }, // Top-Left (NW)
    { x: x + width, y }, // Top-Right (NE)
    { x: x + width, y: y + height }, // Bottom-Right (SE)
    { x, y: y + height }, // Bottom-Left (SW)
  ];

  if (!rotation) return corners;
  return corners.map((p) => rotatePoint(p.x, p.y, cx, cy, rotation));
}

/**
 * Calculates the dynamic bounding box for one or multiple elements.
 * For a single element: returns its oriented box (with its own rotation angle).
 * For multiple elements: returns the outer axis-aligned envelope enclosing all elements' rotated vertices.
 */
export function calculateJointBoundingBox(
  elements: BoundingBoxElement[]
): JointBoundingBox | null {
  if (!elements || elements.length === 0) return null;

  if (elements.length === 1) {
    const el = elements[0];
    return {
      x: el.x,
      y: el.y,
      width: Math.max(2, el.width),
      height: Math.max(2, el.height),
      rotation: el.rotation || 0,
      isMulti: false,
      elementIds: [el.id],
    };
  }

  // Multiple elements: calculate outer enclosing envelope across all rotated vertices
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  for (const el of elements) {
    const corners = getElementRotatedCorners(el);
    for (const pt of corners) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
  }

  if (minX === Infinity || minY === Infinity || maxX < minX || maxY < minY) {
    return null;
  }

  return {
    x: minX,
    y: minY,
    width: Math.max(2, maxX - minX),
    height: Math.max(2, maxY - minY),
    rotation: 0, // Outer joint envelope is axis-aligned
    isMulti: true,
    elementIds: elements.map((e) => e.id),
  };
}

/**
 * Computes updated transform for elements when transforming via joint bounding box.
 */
export function transformElementsWithJointBox(
  originalElements: BoundingBoxElement[],
  origJointBox: { x: number; y: number; width: number; height: number },
  newJointBox: { x: number; y: number; width: number; height: number },
  isCornerHandle = false
): Array<{
  id: string;
  layerId: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fontSize?: number;
}> {
  const origW = Math.max(1, origJointBox.width);
  const origH = Math.max(1, origJointBox.height);
  const scaleX = newJointBox.width / origW;
  const scaleY = newJointBox.height / origH;

  return originalElements.map((el) => {
    // Relative position normalized to original joint box
    const relX = (el.x - origJointBox.x) / origW;
    const relY = (el.y - origJointBox.y) / origH;

    const newX = Math.round(newJointBox.x + relX * newJointBox.width);
    const newY = Math.round(newJointBox.y + relY * newJointBox.height);
    const newW = Math.max(5, Math.round(el.width * scaleX));
    const newH = Math.max(5, Math.round(el.height * scaleY));

    let newFontSize = el.fontSize;
    if (el.fontSize) {
      if (isCornerHandle) {
        const fontScale = Math.max(scaleX, scaleY);
        newFontSize = Math.max(8, Math.round(el.fontSize * fontScale));
      }
    }

    return {
      id: el.id,
      layerId: el.layerId,
      x: newX,
      y: newY,
      width: newW,
      height: newH,
      fontSize: newFontSize,
    };
  });
}

export type ScaleHandleType = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w';

export interface BoxTransformParams {
  origX: number;
  origY: number;
  origW: number;
  origH: number;
  handle: ScaleHandleType | 'move';
  dx: number;
  dy: number;
  isShift: boolean;
  isAlt: boolean;
}

export interface BoxTransformResult {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Computes updated bounding box dimensions and position supporting Photoshop-style
 * modifier keys:
 * - Shift: Preserves aspect ratio proportionally from corners
 * - Alt: Scales with center anchor (uniform expansion/reduction in all directions without deformation)
 * - Shift + Alt: Proportional scaling anchored at object center
 */
export function computeScaledBox(params: BoxTransformParams): BoxTransformResult {
  const { origX, origY, origW, origH, handle, dx, dy, isShift, isAlt } = params;

  if (handle === 'move') {
    return {
      x: Math.round(origX + dx),
      y: Math.round(origY + dy),
      width: origW,
      height: origH,
    };
  }

  const isCorner = ['nw', 'ne', 'se', 'sw'].includes(handle);
  const aspect = origW / Math.max(1, origH);
  const cx = origX + origW / 2;
  const cy = origY + origH / 2;

  // Aspect ratio is locked when Shift is held on corners, or Alt on corners (uniform non-deformed)
  const lockAspect = (isCorner && (isShift || isAlt)) || (!isCorner && isShift);

  if (isAlt) {
    // Center anchor scaling: expansions are mirrored symmetrically across the center origin
    let rawW = origW;
    let rawH = origH;

    switch (handle) {
      case 'se':
        rawW = origW + 2 * dx;
        rawH = origH + 2 * dy;
        break;
      case 'nw':
        rawW = origW - 2 * dx;
        rawH = origH - 2 * dy;
        break;
      case 'ne':
        rawW = origW + 2 * dx;
        rawH = origH - 2 * dy;
        break;
      case 'sw':
        rawW = origW - 2 * dx;
        rawH = origH + 2 * dy;
        break;
      case 'e':
        rawW = origW + 2 * dx;
        break;
      case 'w':
        rawW = origW - 2 * dx;
        break;
      case 's':
        rawH = origH + 2 * dy;
        break;
      case 'n':
        rawH = origH - 2 * dy;
        break;
    }

    rawW = Math.max(10, rawW);
    rawH = Math.max(10, rawH);

    let finalW = rawW;
    let finalH = rawH;

    if (lockAspect) {
      const changeW = Math.abs(rawW - origW) / origW;
      const changeH = Math.abs(rawH - origH) / origH;
      if (changeW >= changeH) {
        finalW = rawW;
        finalH = Math.max(10, Math.round(finalW / aspect));
      } else {
        finalH = rawH;
        finalW = Math.max(10, Math.round(finalH * aspect));
      }
    }

    const newX = Math.round(cx - finalW / 2);
    const newY = Math.round(cy - finalH / 2);

    return {
      x: newX,
      y: newY,
      width: finalW,
      height: finalH,
    };
  }

  // Standard opposite-anchor scaling
  let rawW = origW;
  let rawH = origH;

  switch (handle) {
    case 'se':
      rawW = Math.max(10, origW + dx);
      rawH = Math.max(10, origH + dy);
      break;
    case 'nw':
      rawW = Math.max(10, origW - dx);
      rawH = Math.max(10, origH - dy);
      break;
    case 'ne':
      rawW = Math.max(10, origW + dx);
      rawH = Math.max(10, origH - dy);
      break;
    case 'sw':
      rawW = Math.max(10, origW - dx);
      rawH = Math.max(10, origH + dy);
      break;
    case 'e':
      rawW = Math.max(10, origW + dx);
      break;
    case 'w':
      rawW = Math.max(10, origW - dx);
      break;
    case 's':
      rawH = Math.max(10, origH + dy);
      break;
    case 'n':
      rawH = Math.max(10, origH - dy);
      break;
  }

  let finalW = rawW;
  let finalH = rawH;

  if (lockAspect) {
    if (isCorner) {
      const changeW = Math.abs(rawW - origW) / origW;
      const changeH = Math.abs(rawH - origH) / origH;
      if (changeW >= changeH) {
        finalW = rawW;
        finalH = Math.max(10, Math.round(finalW / aspect));
      } else {
        finalH = rawH;
        finalW = Math.max(10, Math.round(finalH * aspect));
      }
    } else if (handle === 'e' || handle === 'w') {
      finalW = rawW;
      finalH = Math.max(10, Math.round(finalW / aspect));
    } else if (handle === 'n' || handle === 's') {
      finalH = rawH;
      finalW = Math.max(10, Math.round(finalH * aspect));
    }
  }

  let newX = origX;
  let newY = origY;

  switch (handle) {
    case 'se':
      newX = origX;
      newY = origY;
      break;
    case 'nw':
      newX = Math.round(origX + (origW - finalW));
      newY = Math.round(origY + (origH - finalH));
      break;
    case 'ne':
      newX = origX;
      newY = Math.round(origY + (origH - finalH));
      break;
    case 'sw':
      newX = Math.round(origX + (origW - finalW));
      newY = origY;
      break;
    case 'e':
      newX = origX;
      if (lockAspect) newY = Math.round(cy - finalH / 2);
      break;
    case 'w':
      newX = Math.round(origX + (origW - finalW));
      if (lockAspect) newY = Math.round(cy - finalH / 2);
      break;
    case 's':
      newY = origY;
      if (lockAspect) newX = Math.round(cx - finalW / 2);
      break;
    case 'n':
      newY = Math.round(origY + (origH - finalH));
      if (lockAspect) newX = Math.round(cx - finalW / 2);
      break;
  }

  return {
    x: newX,
    y: newY,
    width: finalW,
    height: finalH,
  };
}

/**
 * Scales an oriented bounding box (with arbitrary rotation in degrees) while keeping
 * its world-space opposite corner/edge (or world center when isAlt=true) strictly fixed.
 */
export function computeRotatedScaledBox(
  params: BoxTransformParams & { rotation?: number }
): BoxTransformResult {
  const rotation = params.rotation || 0;
  if (params.handle === 'move' || Math.abs(rotation) < 1e-4) {
    return computeScaledBox(params);
  }

  const { origX, origY, origW, origH, handle, dx, dy, isShift, isAlt } = params;

  // Project world-space pointer movement onto the rotated box's local axes
  const localDelta = rotatePoint(dx, dy, 0, 0, -rotation);
  const localScaled = computeScaledBox({
    origX,
    origY,
    origW,
    origH,
    handle,
    dx: localDelta.x,
    dy: localDelta.y,
    isShift,
    isAlt,
  });

  const finalW = Math.max(10, Math.round(localScaled.width));
  const finalH = Math.max(10, Math.round(localScaled.height));

  // Derive exact local center displacement from final dimensions & anchored side/corner
  let localCxDelta = 0;
  let localCyDelta = 0;
  if (!isAlt) {
    if (handle === 'se' || handle === 'e' || handle === 'ne') {
      localCxDelta = (finalW - origW) / 2;
    } else if (handle === 'nw' || handle === 'w' || handle === 'sw') {
      localCxDelta = -(finalW - origW) / 2;
    }

    if (handle === 'se' || handle === 's' || handle === 'sw') {
      localCyDelta = (finalH - origH) / 2;
    } else if (handle === 'nw' || handle === 'n' || handle === 'ne') {
      localCyDelta = -(finalH - origH) / 2;
    }
  }

  const worldCenterDelta = rotatePoint(localCxDelta, localCyDelta, 0, 0, rotation);
  const origCx = origX + origW / 2;
  const origCy = origY + origH / 2;
  const nextCx = origCx + worldCenterDelta.x;
  const nextCy = origCy + worldCenterDelta.y;

  return {
    x: Math.round(nextCx - finalW / 2),
    y: Math.round(nextCy - finalH / 2),
    width: finalW,
    height: finalH,
  };
}
