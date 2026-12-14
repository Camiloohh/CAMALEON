import { RGBA, matchesWithTolerance } from './color';

/**
 * Executes a 4-way BFS flood fill algorithm directly on ImageData
 */
export function floodFill(
  imageData: ImageData,
  startX: number,
  startY: number,
  fillColor: RGBA,
  tolerancePercent: number = 15
): boolean {
  const width = imageData.width;
  const height = imageData.height;
  const data = imageData.data;

  startX = Math.floor(startX);
  startY = Math.floor(startY);

  if (startX < 0 || startX >= width || startY < 0 || startY >= height) {
    return false;
  }

  const startIdx = (startY * width + startX) * 4;
  const targetColor: RGBA = {
    r: data[startIdx],
    g: data[startIdx + 1],
    b: data[startIdx + 2],
    a: data[startIdx + 3],
  };

  // If target color already matches fill color exactly, do nothing
  if (
    targetColor.r === fillColor.r &&
    targetColor.g === fillColor.g &&
    targetColor.b === fillColor.b &&
    Math.abs(targetColor.a - fillColor.a) < 2
  ) {
    return false;
  }

  const visited = new Uint8Array(width * height);
  const queue: number[] = [startX, startY];
  visited[startY * width + startX] = 1;

  while (queue.length > 0) {
    const cy = queue.pop()!;
    const cx = queue.pop()!;
    const pixelIdx = (cy * width + cx) * 4;

    // Apply fill color
    data[pixelIdx] = fillColor.r;
    data[pixelIdx + 1] = fillColor.g;
    data[pixelIdx + 2] = fillColor.b;
    data[pixelIdx + 3] = fillColor.a;

    // Check 4 neighbors (West, East, North, South)
    const neighbors: [number, number][] = [
      [cx - 1, cy],
      [cx + 1, cy],
      [cx, cy - 1],
      [cx, cy + 1],
    ];

    for (let i = 0; i < 4; i++) {
      const [nx, ny] = neighbors[i];
      if (nx >= 0 && nx < width && ny >= 0 && ny < height) {
        const nIndex = ny * width + nx;
        if (visited[nIndex] === 0) {
          visited[nIndex] = 1;
          const pIdx = nIndex * 4;
          const curColor: RGBA = {
            r: data[pIdx],
            g: data[pIdx + 1],
            b: data[pIdx + 2],
            a: data[pIdx + 3],
          };

          if (matchesWithTolerance(targetColor, curColor, tolerancePercent)) {
            queue.push(nx, ny);
          }
        }
      }
    }
  }

  return true;
}
