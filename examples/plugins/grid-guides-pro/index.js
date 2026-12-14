function hexToRgb(hex) {
  const clean = String(hex || '#38bdf8').replace('#', '');
  const n = parseInt(clean.length === 6 ? clean : '38bdf8', 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function buildGridRaster(width, height, columns, gutter, margin, colorRgb) {
  const rgba = new Uint8ClampedArray(width * height * 4);
  const usableW = Math.max(24, width - margin * 2);
  const colW = (usableW - gutter * (columns - 1)) / columns;
  if (colW < 4) return rgba;

  const r = colorRgb[0];
  const g = colorRgb[1];
  const b = colorRgb[2];

  for (let c = 0; c < columns; c++) {
    const x0 = Math.max(0, Math.round(margin + c * (colW + gutter)));
    const x1 = Math.min(width, Math.round(x0 + colW));
    const y0 = Math.max(0, Math.round(margin));
    const y1 = Math.min(height, Math.round(height - margin));

    for (let y = y0; y < y1; y++) {
      const rowOff = y * width * 4;
      const isBorderY = y === y0 || y === y1 - 1;
      for (let x = x0; x < x1; x++) {
        const idx = rowOff + x * 4;
        const isBorderX = x === x0 || x === x1 - 1;
        rgba[idx] = r;
        rgba[idx + 1] = g;
        rgba[idx + 2] = b;
        rgba[idx + 3] = isBorderX || isBorderY ? 190 : 38;
      }
    }
  }
  return rgba;
}

camaleon.registerPanel('modular-grid-builder', function (ctx) {
  const columns = Math.max(2, Math.min(12, Math.round(Number(ctx.params.columns ?? 6))));
  const gutter = Math.max(8, Math.round(Number(ctx.params.gutter ?? 24)));
  const margin = Math.max(16, Math.round(Number(ctx.params.margin ?? 48)));
  const colorHex = String(ctx.params.guideColor || '#38bdf8');
  const usableW = Math.max(1, ctx.doc.width - margin * 2);
  const colW = Math.max(1, Math.round((usableW - gutter * (columns - 1)) / columns));

  camaleon.log(
    'Retícula ' + columns + ' cols · ancho col=' + colW + 'px · acción=' + ctx.actionId
  );

  const blocks = [
    {
      type: 'metric',
      label: 'Ancho por columna',
      value: colW + ' px',
    },
    {
      type: 'metric',
      label: 'Área útil interior',
      value: usableW + '×' + Math.max(1, ctx.doc.height - margin * 2) + ' px',
    },
    {
      type: 'code',
      title: 'CSS Grid equivalente',
      language: 'css',
      content:
        '.layout-grid {\n' +
        '  display: grid;\n' +
        '  grid-template-columns: repeat(' +
        columns +
        ', minmax(0, 1fr));\n' +
        '  gap: ' +
        gutter +
        'px;\n' +
        '  padding: ' +
        margin +
        'px;\n' +
        '}',
    },
  ];

  const mutations = [];
  if (ctx.actionId === 'insert-grid') {
    const rgba = buildGridRaster(
      ctx.doc.width,
      ctx.doc.height,
      columns,
      gutter,
      margin,
      hexToRgb(colorHex)
    );
    mutations.push({
      type: 'create-raster-layer',
      name: 'Guías Retícula ' + columns + ' Cols',
      width: ctx.doc.width,
      height: ctx.doc.height,
      rgba: rgba,
      opacity: 0.75,
      blendMode: 'normal',
    });
    mutations.push({
      type: 'notify',
      message: 'Retícula de ' + columns + ' columnas añadida como capa guía.',
    });
  }

  return { blocks: blocks, mutations: mutations };
});

camaleon.registerCommand('add-safe-margin-frame', function (doc) {
  const w = Math.max(1, doc.width);
  const h = Math.max(1, doc.height);
  const mx = Math.round(w * 0.1);
  const my = Math.round(h * 0.1);
  const rgba = new Uint8ClampedArray(w * h * 4);

  for (let y = my; y < h - my; y++) {
    for (let x = mx; x < w - mx; x++) {
      if (y !== my && y !== h - my - 1 && x !== mx && x !== w - mx - 1) continue;
      const idx = (y * w + x) * 4;
      rgba[idx] = 144;
      rgba[idx + 1] = 222;
      rgba[idx + 2] = 77;
      rgba[idx + 3] = 220;
    }
  }

  camaleon.log('Área segura 10% creada para', w + 'x' + h);
  return [
    {
      type: 'create-raster-layer',
      name: 'Área Segura (10%)',
      width: w,
      height: h,
      rgba: rgba,
      opacity: 1,
      blendMode: 'normal',
    },
    {
      type: 'notify',
      message: 'Capa guía de área segura creada.',
    },
  ];
});
