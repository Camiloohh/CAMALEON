import { CUBE_TEX_ROWS, lookupCube } from '../../utils/colorManagement/lookupCube';
import { BlendMode, DocumentSettings } from '../../types/editor';
import {
  AdjustmentLayerData,
  HueSaturationChannelData,
  HueSaturationData,
} from '../../types/adjustments';
import {
  buildBrightnessContrastLut,
  gradientMapLut,
  buildCurveLut,
  buildLevelsLut,
  buildPosterizeLut,
  hexToRgb,
  normalizeGradientStops,
} from '../../utils/adjustmentEngine';
import { ScissorBox } from '../compositorCache';
import { getUniformLoc } from './shaders';
import { BLEND_MODE_INDEX, FboTarget, PreparedMaskShaderInfo } from './types';

export interface AdjustmentPassContext {
  gl: WebGL2RenderingContext;
  prog: WebGLProgram;
  lutTex: WebGLTexture;
  uploadLut: (rLut: Uint8Array, gLut: Uint8Array, bLut: Uint8Array) => void;
  bindMaskUniforms: (prog: WebGLProgram, maskInfo: PreparedMaskShaderInfo | null) => void;
  drawQuad: (
    prog: WebGLProgram,
    rect: [number, number, number, number],
    targetSize: [number, number],
    rotRad?: number,
    center?: [number, number],
    docRect?: [number, number, number, number],
    flipX?: number
  ) => void;
}

export function renderWebGL2AdjustmentPass(
  ctx: AdjustmentPassContext,
  dst: FboTarget,
  out: FboTarget,
  style: { blendMode: BlendMode; opacity: number },
  adj: AdjustmentLayerData,
  doc: DocumentSettings,
  visDoc: { x: number; y: number; w: number; h: number },
  maskInfo: PreparedMaskShaderInfo | null,
  scissorBox?: ScissorBox | null,
  blendLinear = false
): void {
  const { gl, prog } = ctx;
  gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
  gl.viewport(0, 0, out.w, out.h);
  gl.disable(gl.BLEND);
  if (scissorBox) {
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(scissorBox.x, scissorBox.y, scissorBox.width, scissorBox.height);
  }
  gl.useProgram(prog);

  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, dst.tex);
  gl.uniform1i(getUniformLoc(gl, prog, 'uDstTex'), 0);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, ctx.lutTex);
  gl.uniform1i(getUniformLoc(gl, prog, 'uLutTex'), 1);
  ctx.bindMaskUniforms(prog, maskInfo);

  gl.uniform1i(getUniformLoc(gl, prog, 'uBlendMode'), BLEND_MODE_INDEX[style.blendMode] ?? 0);
  gl.uniform1f(getUniformLoc(gl, prog, 'uOpacity'), style.opacity);
  gl.uniform1f(getUniformLoc(gl, prog, 'uBlendLinear'), blendLinear ? 1 : 0);
  gl.uniform4f(getUniformLoc(gl, prog, 'uVisDocRect'), visDoc.x, visDoc.y, visDoc.w, visDoc.h);
  gl.uniform2f(getUniformLoc(gl, prog, 'uDocSize'), doc.width, doc.height);

  let adjType = 0;
  if (adj.type === 'brightness-contrast') {
    const lut = buildBrightnessContrastLut(adj);
    ctx.uploadLut(lut, lut, lut);
    adjType = 0;
  } else if (adj.type === 'levels') {
    const lut = buildLevelsLut(adj);
    const idLut = new Uint8Array(256);
    for (let i = 0; i < 256; i++) idLut[i] = i;
    const ch = adj.channel || 'rgb';
    ctx.uploadLut(
      ch === 'rgb' || ch === 'red' ? lut : idLut,
      ch === 'rgb' || ch === 'green' ? lut : idLut,
      ch === 'rgb' || ch === 'blue' ? lut : idLut
    );
    adjType = 0;
  } else if (adj.type === 'gradient-map') {
    ctx.uploadLut(...gradientMapLut(adj));
    adjType = 10;
  } else if (adj.type === 'curves') {
    const comp = buildCurveLut(adj.rgb);
    const rSrc = buildCurveLut(adj.red);
    const gSrc = buildCurveLut(adj.green);
    const bSrc = buildCurveLut(adj.blue);
    const rLut = new Uint8Array(256);
    const gLut = new Uint8Array(256);
    const bLut = new Uint8Array(256);
    for (let i = 0; i < 256; i++) {
      rLut[i] = comp[rSrc[i]];
      gLut[i] = comp[gSrc[i]];
      bLut[i] = comp[bSrc[i]];
    }
    ctx.uploadLut(rLut, gLut, bLut);
    const cube = lookupCube(adj);
    if (cube) {
      const rgba = new Uint8Array(256 * CUBE_TEX_ROWS * 4);
      for (let i = 0, j = 0; i < cube.length; i += 3, j += 4) {
        rgba[j] = cube[i];
        rgba[j + 1] = cube[i + 1];
        rgba[j + 2] = cube[i + 2];
        rgba[j + 3] = 255;
      }
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 1, 256, CUBE_TEX_ROWS, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      adjType = 9;
    }
  } else if (adj.type === 'posterize') {
    const lut = buildPosterizeLut(adj);
    ctx.uploadLut(lut, lut, lut);
    adjType = 0;
  } else if (adj.type === 'hue-saturation') {
    adjType = 1;
    const hs = adj as HueSaturationData;
    gl.uniform1f(getUniformLoc(gl, prog, 'uColorize'), hs.colorize ? 1 : 0);
    gl.uniform3f(
      getUniformLoc(gl, prog, 'uColorizeHsl'),
      hs.colorizeHue,
      hs.colorizeSaturation / 100,
      hs.colorizeLightness / 100
    );
    gl.uniform3f(
      getUniformLoc(gl, prog, 'uMasterHsl'),
      hs.ranges.master.hue,
      hs.ranges.master.saturation / 100,
      hs.ranges.master.lightness / 100
    );
    const list: HueSaturationChannelData[] = [
      hs.ranges.reds,
      hs.ranges.yellows,
      hs.ranges.greens,
      hs.ranges.cyans,
      hs.ranges.blues,
      hs.ranges.magentas,
    ];
    const hasSpecific = list.some(r => r.hue !== 0 || r.saturation !== 0 || r.lightness !== 0);
    gl.uniform1f(getUniformLoc(gl, prog, 'uHasRanges'), hasSpecific ? 1 : 0);
    const flat = new Float32Array(18);
    for (let i = 0; i < 6; i++) {
      flat[i * 3] = list[i].hue;
      flat[i * 3 + 1] = list[i].saturation / 100;
      flat[i * 3 + 2] = list[i].lightness / 100;
    }
    gl.uniform3fv(getUniformLoc(gl, prog, 'uRanges[0]'), flat);
  } else if (adj.type === 'color-balance') {
    adjType = 2;
    gl.uniform3f(
      getUniformLoc(gl, prog, 'uShadows'),
      adj.shadows.cyanRed,
      adj.shadows.magentaGreen,
      adj.shadows.yellowBlue
    );
    gl.uniform3f(
      getUniformLoc(gl, prog, 'uMidtones'),
      adj.midtones.cyanRed,
      adj.midtones.magentaGreen,
      adj.midtones.yellowBlue
    );
    gl.uniform3f(
      getUniformLoc(gl, prog, 'uHighlights'),
      adj.highlights.cyanRed,
      adj.highlights.magentaGreen,
      adj.highlights.yellowBlue
    );
    gl.uniform1f(getUniformLoc(gl, prog, 'uPreserveLum'), adj.preserveLuminosity ? 1 : 0);
  } else if (adj.type === 'black-white') {
    adjType = 3;
    const weights = new Float32Array([
      adj.reds / 100,
      adj.yellows / 100,
      adj.greens / 100,
      adj.cyans / 100,
      adj.blues / 100,
      adj.magentas / 100,
    ]);
    gl.uniform1fv(getUniformLoc(gl, prog, 'uBwWeights[0]'), weights);
    gl.uniform1f(getUniformLoc(gl, prog, 'uBwTintEnabled'), adj.tintEnabled ? 1 : 0);
    const [tr, tg, tb] = hexToRgb(adj.tintColor);
    gl.uniform3f(getUniformLoc(gl, prog, 'uBwTintColor'), tr / 255, tg / 255, tb / 255);
    gl.uniform1f(getUniformLoc(gl, prog, 'uBwTintSat'), adj.tintSaturation / 100);
  } else if (adj.type === 'photo-filter') {
    adjType = 4;
    const [fr, fg, fb] = hexToRgb(adj.color);
    gl.uniform3f(getUniformLoc(gl, prog, 'uFilterColor'), fr / 255, fg / 255, fb / 255);
    gl.uniform1f(
      getUniformLoc(gl, prog, 'uFilterDensity'),
      Math.max(0, Math.min(1, adj.density / 100))
    );
    gl.uniform1f(getUniformLoc(gl, prog, 'uPreserveLum'), adj.preserveLuminosity ? 1 : 0);
  } else if (adj.type === 'invert') {
    adjType = 5;
  } else if (adj.type === 'threshold') {
    adjType = 6;
    gl.uniform1f(getUniformLoc(gl, prog, 'uThresholdVal'), adj.threshold / 255);
  } else if (adj.type === 'color-fill') {
    adjType = 7;
    const [cr, cg, cb] = hexToRgb(adj.color);
    gl.uniform3f(getUniformLoc(gl, prog, 'uFilterColor'), cr / 255, cg / 255, cb / 255);
  } else if (adj.type === 'gradient-fill') {
    adjType = 8;
    gl.uniform1f(getUniformLoc(gl, prog, 'uGradIsRadial'), adj.gradientType === 'radial' ? 1 : 0);
    gl.uniform1f(getUniformLoc(gl, prog, 'uGradAngleDeg'), Number.isFinite(adj.angle) ? adj.angle : 90);
    gl.uniform1f(
      getUniformLoc(gl, prog, 'uGradScalePct'),
      Math.max(10, Number.isFinite(adj.scale) ? adj.scale : 100)
    );
    const stops = normalizeGradientStops(adj.stops, adj.reverse);
    const count = Math.min(16, Math.max(1, stops.length));
    gl.uniform1i(getUniformLoc(gl, prog, 'uGradStopCount'), count);
    const stopData = new Float32Array(16 * 4);
    const stopAlphas = new Float32Array(16);
    for (let i = 0; i < count; i++) {
      stopData[i * 4] = stops[i].r / 255;
      stopData[i * 4 + 1] = stops[i].g / 255;
      stopData[i * 4 + 2] = stops[i].b / 255;
      stopData[i * 4 + 3] = stops[i].position / 100;
      stopAlphas[i] = stops[i].opacity;
    }
    gl.uniform4fv(getUniformLoc(gl, prog, 'uGradStops[0]'), stopData);
    gl.uniform1fv(getUniformLoc(gl, prog, 'uGradStopAlphas[0]'), stopAlphas);
  }

  gl.uniform1i(getUniformLoc(gl, prog, 'uAdjType'), adjType);
  ctx.drawQuad(prog, [0, 0, out.w, out.h], [out.w, out.h], 0, undefined, [
    visDoc.x,
    visDoc.y,
    visDoc.w,
    visDoc.h,
  ]);
  if (scissorBox) {
    gl.disable(gl.SCISSOR_TEST);
  }
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, null);
}
