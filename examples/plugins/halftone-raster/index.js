function parseHex(hex) {
  const clean = String(hex || '#000000').replace('#', '');
  const n = parseInt(clean.length === 6 ? clean : '000000', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

camaleon.registerFilter('halftone-dots', function (ctx) {
  const w = ctx.width;
  const h = ctx.height;
  const data = ctx.data;
  const cell = Math.max(4, Math.min(24, Math.round(Number(ctx.params.cellSize ?? 8))));
  const ink = parseHex(ctx.params.inkColor || '#111827');
  const paper = parseHex(ctx.params.paperColor || '#f8fafc');
  const preserveColor = ctx.params.preserveColor === true;
  const copy = new Uint8ClampedArray(data);
  const maxRadius = cell * 0.56;

  for (let cy = 0; cy < h; cy += cell) {
    const ch = Math.min(cell, h - cy);
    for (let cx = 0; cx < w; cx += cell) {
      const cw = Math.min(cell, w - cx);
      let sumLuma = 0;
      let sumR = 0;
      let sumG = 0;
      let sumB = 0;
      let count = 0;

      for (let py = 0; py < ch; py++) {
        const rowOff = (cy + py) * w * 4;
        for (let px = 0; px < cw; px++) {
          const idx = rowOff + (cx + px) * 4;
          const a = copy[idx + 3];
          if (a === 0) continue;
          const r = copy[idx];
          const g = copy[idx + 1];
          const b = copy[idx + 2];
          sumR += r;
          sumG += g;
          sumB += b;
          sumLuma += (0.299 * r + 0.587 * g + 0.114 * b) / 255;
          count++;
        }
      }

      if (count === 0) continue;
      const avgLuma = sumLuma / count;
      const dotRadius = Math.sqrt(Math.max(0, 1 - avgLuma)) * maxRadius;
      const centerX = cx + cw * 0.5;
      const centerY = cy + ch * 0.5;
      const avgR = Math.round(sumR / count);
      const avgG = Math.round(sumG / count);
      const avgB = Math.round(sumB / count);

      for (let py = 0; py < ch; py++) {
        const y = cy + py;
        const dy = y + 0.5 - centerY;
        const rowOff = y * w * 4;
        for (let px = 0; px < cw; px++) {
          const x = cx + px;
          const idx = rowOff + x * 4;
          if (copy[idx + 3] === 0) continue;
          const dx = x + 0.5 - centerX;
          const dist = Math.sqrt(dx * dx + dy * dy);
          const edge = Math.max(0, Math.min(1, dotRadius - dist + 0.5));
          const dotR = preserveColor ? avgR : ink[0];
          const dotG = preserveColor ? avgG : ink[1];
          const dotB = preserveColor ? avgB : ink[2];

          data[idx] = Math.round(paper[0] + (dotR - paper[0]) * edge);
          data[idx + 1] = Math.round(paper[1] + (dotG - paper[1]) * edge);
          data[idx + 2] = Math.round(paper[2] + (dotB - paper[2]) * edge);
        }
      }
    }
  }
});
