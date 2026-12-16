import test from 'node:test';
import assert from 'node:assert/strict';
import type { CustomFont, DocumentSettings, Layer } from '../types/editor';
import { buildDocumentSvg } from './svgExporter';

test('buildDocumentSvg preserves groups, masks, layer transforms, blend modes, adjustments, background toggle, and custom fonts', async () => {
  const doc: DocumentSettings = {
    id: 'doc_svg_test',
    name: 'SVG Suite',
    mode: 'hybrid',
    width: 1200,
    height: 800,
    unit: 'px',
    dpi: 300,
    backgroundColor: 'transparent',
    colorSpace: 'srgb',
  };

  const layers: Layer[] = [
    {
      id: 'layer_bg',
      name: 'Color uniforme (Fondo)',
      type: 'adjustment',
      adjustmentData: { type: 'color-fill', color: '#ffffff' },
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
    },
    {
      id: 'grp_main',
      name: 'Grupo Principal',
      type: 'group',
      visible: true,
      locked: false,
      opacity: 0.85,
      blendMode: 'multiply',
      x: 40,
      y: 25,
      width: 400,
      height: 300,
      rotation: 12,
      mask: {
        id: 'mask_grp',
        imageDataUrl: 'data:image/png;base64,AAAA',
        enabled: true,
        linked: true,
        density: 100,
        feather: 4,
        x: 0,
        y: 0,
        width: 1200,
        height: 800,
      },
    },
    {
      id: 'child_rect',
      name: 'Caja Transformada',
      type: 'shape',
      parentId: 'grp_main',
      visible: true,
      locked: false,
      opacity: 0.9,
      blendMode: 'screen',
      x: 100,
      y: 120,
      width: 200,
      height: 150,
      rotation: 45,
      scaleX: 1.5,
      scaleY: 1,
      objects: [
        {
          id: 'obj_r',
          type: 'shape',
          shapeType: 'rect',
          x: 0,
          y: 0,
          width: 200,
          height: 150,
          rotation: 0,
          fill: '#90de4d',
          stroke: 'none',
          strokeWidth: 0,
          opacity: 1,
        },
      ],
    },
    {
      id: 'child_adj',
      name: 'Brillo en Grupo',
      type: 'adjustment',
      parentId: 'grp_main',
      adjustmentData: { type: 'brightness-contrast', brightness: 20, contrast: 15 },
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
    },
  ];

  const fonts: CustomFont[] = [
    {
      id: 'f1',
      name: 'MiFuente',
      format: 'truetype',
      fileName: 'MiFuente.ttf',
      fileSize: 128,
      dataUrl: 'data:font/ttf;base64,AAE=',
      dateAdded: 1000,
    },
  ];

  const svgWithBg = await buildDocumentSvg({
    document: doc,
    layers,
    includeBackground: true,
    customFonts: fonts,
  });

  assert.match(svgWithBg, /data-dpi="300"/);
  assert.match(svgWithBg, /@font-face \{ font-family: 'MiFuente'/);
  assert.match(svgWithBg, /id="layer_adj_layer_bg"/);
  assert.match(svgWithBg, /id="group_grp_main"/);
  assert.match(svgWithBg, /opacity="0\.85"/);
  assert.match(svgWithBg, /mix-blend-mode:multiply/);
  assert.match(svgWithBg, /mask="url\(#mask_grp_main\)"/);
  assert.match(svgWithBg, /<mask id="mask_grp_main"/);
  assert.match(svgWithBg, /<filter id="adj_filter_child_adj"/);
  assert.match(svgWithBg, /rotate\(45 200 195\)/);
  assert.match(svgWithBg, /translate\(100 120\)/);

  const svgNoBg = await buildDocumentSvg({
    document: doc,
    layers,
    includeBackground: false,
  });
  assert.doesNotMatch(svgNoBg, /id="layer_adj_layer_bg"/);
  assert.doesNotMatch(svgNoBg, /id="document-background"/);
  assert.match(svgNoBg, /id="group_grp_main"/);
});

test('buildDocumentSvg sanitizes obj.svgMarkup, layer.svgDataUrl, and blocks unsafe custom font URLs/CDATA breakouts', async () => {
  const doc: DocumentSettings = {
    id: 'doc_svg_sec',
    name: 'SVG Sanitize',
    mode: 'hybrid',
    width: 400,
    height: 300,
    unit: 'px',
    dpi: 72,
    backgroundColor: 'transparent',
    colorSpace: 'srgb',
  };

  const taintedSvgDataUrl =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>steal()</script><rect width="50" height="50" fill="#90de4d"/></svg>'
    );

  const layers: Layer[] = [
    {
      id: 'vec_markup',
      name: 'Markup "<script>"',
      type: 'vector',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 100,
      height: 100,
      objects: [
        {
          id: 'o_bad',
          type: 'path',
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          rotation: 0,
          fill: '#90de4d',
          stroke: 'none',
          strokeWidth: 0,
          opacity: 1,
          svgMarkup:
            '<g onclick="alert(1)"><script>bad()</script><foreignObject><div>no</div></foreignObject><circle cx="25" cy="25" r="20" fill="#90de4d"/></g>',
        },
      ],
    },
    {
      id: 'svg_layer_tainted',
      name: 'SvgUrl',
      type: 'vector',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 10,
      y: 10,
      width: 50,
      height: 50,
      svgDataUrl: taintedSvgDataUrl,
      objects: [],
    },
  ];

  const fonts: CustomFont[] = [
    {
      id: 'f_evil',
      name: 'EvilFont]]>alert',
      format: 'woff2',
      fileName: 'evil.woff2',
      fileSize: 10,
      dataUrl: 'https://evil.example/evil.woff2',
      dateAdded: 1,
    },
    {
      id: 'f_ok',
      name: 'Safe]]Font',
      format: 'truetype',
      fileName: 'safe.ttf',
      fileSize: 10,
      dataUrl: 'data:font/ttf;base64,AAE=',
      dateAdded: 2,
    },
  ];

  const exported = await buildDocumentSvg({
    document: doc,
    layers,
    includeBackground: false,
    customFonts: fonts,
  });

  // No scripts, onclick, foreignObject, or external font URLs survive export
  assert.doesNotMatch(exported, /<script/i);
  assert.doesNotMatch(exported, /onclick=/i);
  assert.doesNotMatch(exported, /<foreignObject/i);
  assert.doesNotMatch(exported, /https:\/\/evil\.example/i);
  // Safe vector circle and escaped safe font survive
  assert.match(exported, /<circle cx="25" cy="25" r="20" fill="#90de4d"\/>/);
  assert.match(exported, /font-family: 'Safe\]\]Font'/);

  // Embedded <image href="data:image/svg+xml..."> must also contain sanitized SVG without script/onload
  const hrefMatch = /href="(data:image\/svg\+xml;utf8,[^"]+)"/.exec(exported);
  assert.ok(hrefMatch, 'Sanitized svgDataUrl should still be embedded safely');
  const innerDecoded = decodeURIComponent(hrefMatch[1].replace('data:image/svg+xml;utf8,', ''));
  assert.doesNotMatch(innerDecoded, /<script|onload=/i);
  assert.match(innerDecoded, /<rect width="50" height="50" fill="#90de4d"\/>/);
});

test('buildDocumentSvg exports clipping masks and layerStyles filters', async () => {
  const { createDefaultLayerStyles } = await import('./layerStyles');
  const doc: DocumentSettings = {
    id: 'doc_svg_fx',
    name: 'Clip & FX SVG',
    mode: 'hybrid',
    width: 400,
    height: 300,
    unit: 'px',
    dpi: 72,
    backgroundColor: 'transparent',
    colorSpace: 'srgb',
  };

  const styles = createDefaultLayerStyles();
  styles.dropShadow.enabled = true;
  styles.stroke.enabled = true;

  const layers: Layer[] = [
    {
      id: 'base_shape',
      name: 'Base',
      type: 'shape',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      layerStyles: styles,
      objects: [
        {
          id: 'r_base',
          type: 'shape',
          shapeType: 'ellipse',
          x: 50,
          y: 50,
          width: 120,
          height: 120,
          rotation: 0,
          fill: '#90de4d',
          stroke: 'none',
          strokeWidth: 0,
          opacity: 1,
        },
      ],
    },
    {
      id: 'clipped_shape',
      name: 'Recorte',
      type: 'shape',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'multiply',
      clippingMask: true,
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      objects: [
        {
          id: 'r_clip',
          type: 'shape',
          shapeType: 'rect',
          x: 90,
          y: 90,
          width: 100,
          height: 100,
          rotation: 0,
          fill: '#ff5500',
          stroke: 'none',
          strokeWidth: 0,
          opacity: 1,
        },
      ],
    },
  ];

  const svg = await buildDocumentSvg({ document: doc, layers, includeBackground: false });
  assert.match(svg, /<filter id="fx_base_shape"/);
  assert.match(svg, /filter="url\(#fx_base_shape\)"/);
  assert.match(svg, /<mask id="clip_base_shape" style="mask-type:alpha"/);
  assert.match(svg, /id="clip_stack_base_shape"/);
  assert.match(svg, /mask="url\(#clip_base_shape\)"/);
});

test('buildDocumentSvg applies clipped adjustment layers ONLY inside base clip stack and avoids double base opacity', async () => {
  const doc: DocumentSettings = {
    id: 'doc_svg_clip_adj',
    name: 'Clip Adj SVG',
    mode: 'hybrid',
    width: 400,
    height: 300,
    unit: 'px',
    dpi: 72,
    backgroundColor: 'transparent',
    colorSpace: 'srgb',
  };

  const layers: Layer[] = [
    {
      id: 'sibling_bg',
      name: 'Sibling BG',
      type: 'shape',
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      objects: [
        {
          id: 's_bg',
          type: 'shape',
          shapeType: 'rect',
          x: 0,
          y: 0,
          width: 400,
          height: 300,
          rotation: 0,
          fill: '#224466',
          stroke: 'none',
          strokeWidth: 0,
          opacity: 1,
        },
      ],
    },
    {
      id: 'semi_base',
      name: 'Semi Base',
      type: 'shape',
      visible: true,
      locked: false,
      opacity: 0.5,
      blendMode: 'multiply',
      x: 0,
      y: 0,
      width: 200,
      height: 200,
      objects: [
        {
          id: 's_base',
          type: 'shape',
          shapeType: 'rect',
          x: 20,
          y: 20,
          width: 150,
          height: 150,
          rotation: 0,
          fill: '#cc3333',
          stroke: 'none',
          strokeWidth: 0,
          opacity: 1,
        },
      ],
    },
    {
      id: 'clipped_inv',
      name: 'Invert Clipped',
      type: 'adjustment',
      adjustmentData: { type: 'invert' },
      clippingMask: true,
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
    },
  ];

  const svg = await buildDocumentSvg({ document: doc, layers, includeBackground: false });
  assert.match(svg, /<g id="clip_src_semi_base">\s*<g id="layer_semi_base"[^>]*opacity="1"/);
  assert.match(svg, /<g id="clip_stack_semi_base" opacity="0\.5"[^>]*mix-blend-mode:multiply/);
  assert.match(svg, /<filter id="adj_filter_clipped_inv"/);
  assert.match(svg, /<g id="layer_adj_clipped_inv"[^>]*filter="url\(#adj_filter_clipped_inv\)"/);
});

test('buildDocumentSvg exports gradient-fill stop-opacity/reverse and hue-saturation colorize filter', async () => {
  const doc: DocumentSettings = {
    id: 'doc_svg_grad_hs',
    name: 'Grad & HS SVG',
    mode: 'hybrid',
    width: 400,
    height: 300,
    unit: 'px',
    dpi: 72,
    backgroundColor: 'transparent',
    colorSpace: 'srgb',
  };

  const layers: Layer[] = [
    {
      id: 'grad_vignette',
      name: 'Viñeta',
      type: 'adjustment',
      adjustmentData: {
        type: 'gradient-fill',
        gradientType: 'radial',
        angle: 90,
        scale: 100,
        reverse: true,
        stops: [
          { id: '1', color: '#ffffff', position: 0, opacity: 0 },
          { id: '2', color: '#000000', position: 100, opacity: 0.8 },
        ],
      },
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
    },
    {
      id: 'hs_col',
      name: 'Colorear',
      type: 'adjustment',
      adjustmentData: {
        type: 'hue-saturation',
        activeRange: 'master',
        colorize: true,
        colorizeHue: 120,
        colorizeSaturation: 60,
        colorizeLightness: 10,
        ranges: {
          master: { hue: 0, saturation: 0, lightness: 0 },
          reds: { hue: 0, saturation: 0, lightness: 0 },
          yellows: { hue: 0, saturation: 0, lightness: 0 },
          greens: { hue: 0, saturation: 0, lightness: 0 },
          cyans: { hue: 0, saturation: 0, lightness: 0 },
          blues: { hue: 0, saturation: 0, lightness: 0 },
          magentas: { hue: 0, saturation: 0, lightness: 0 },
        },
      },
      visible: true,
      locked: false,
      opacity: 1,
      blendMode: 'normal',
      x: 0,
      y: 0,
    },
  ];

  const svg = await buildDocumentSvg({ document: doc, layers, includeBackground: false });
  assert.match(svg, /stop-color="#000000" stop-opacity="0\.800"/);
  assert.match(svg, /stop-color="#ffffff" stop-opacity="0\.000"/);
  assert.match(svg, /<feFlood flood-color="#33cc33"/);
  assert.match(svg, /<feBlend in="hueTint" in2="gray" mode="color"/);
});

test('SVG keeps full tone tables and distinguishes adjacent threshold and posterization values', async () => {
  const base: Layer = {
    id: 'base', name: 'Base', type: 'adjustment', visible: true, locked: false,
    x: 0, y: 0, opacity: 1, blendMode: 'normal',
    adjustmentData: { type: 'color-fill', color: '#808080' },
  };
  const doc: DocumentSettings = {
    id: 'tone', name: 'Tone', mode: 'hybrid', width: 256, height: 1,
    unit: 'px', dpi: 72, colorSpace: 'srgb', backgroundColor: 'transparent',
  };
  async function table(adjustmentData: Layer['adjustmentData']) {
    const svg = await buildDocumentSvg({
      document: doc, layers: [base, { ...base, id: 'adj', adjustmentData }], includeBackground: false,
    });
    const values = svg.match(/<feFuncR [^>]*tableValues="([^"]+)"/)?.[1];
    assert.ok(values);
    const bytes = values.split(' ').map(n => Math.round(Number(n) * 255));
    assert.equal(bytes.length, 256);
    return bytes;
  }
  const contrast = await table({ type: 'brightness-contrast', brightness: 0, contrast: -100 });
  assert.equal(contrast[32], 57);
  assert.equal(contrast[224], 199);
  const cut = await table({ type: 'threshold', threshold: 129 });
  assert.deepEqual(cut.slice(128, 130), [0, 255]);
  const poster = await table({ type: 'posterize', levels: 200 });
  assert.equal(new Set(poster).size, 200);
});
