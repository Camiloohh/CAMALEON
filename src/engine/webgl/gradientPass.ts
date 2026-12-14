import { GradientLayerData, GradientShapeType } from '../../types/gradient';
import {
  buildGradientLutRgba,
  buildGradientLutSignature,
  clampNum,
  computeGradientGeometryBasis,
} from '../../utils/gradientEngine';
import { ScissorBox } from '../compositorCache';
import { getUniformLoc } from './shaders';
import { FboTarget } from './types';

const SHAPE_INDEX: Record<GradientShapeType, number> = {
  linear: 0,
  radial: 1,
  angular: 2,
  reflected: 3,
  diamond: 4,
  star: 5,
  heart: 6,
  rectangular: 7,
};

export interface GradientPassContext {
  gl: WebGL2RenderingContext;
  prog: WebGLProgram;
  gradLutTex: WebGLTexture;
  getCachedLutSig: () => string;
  setCachedLutSig: (sig: string) => void;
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

export function renderWebGL2GradientIntoFbo(
  ctx: GradientPassContext,
  data: GradientLayerData,
  targetFbo: FboTarget,
  visDoc: { x: number; y: number; w: number; h: number },
  scissorBox?: ScissorBox | null
): void {
  const { gl, prog, gradLutTex } = ctx;
  const sig = buildGradientLutSignature(data, false);
  if (ctx.getCachedLutSig() !== sig) {
    const lut = buildGradientLutRgba(data, false);
    gl.bindTexture(gl.TEXTURE_2D, gradLutTex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, lut);
    ctx.setCachedLutSig(sig);
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, targetFbo.fbo);
  gl.viewport(0, 0, targetFbo.w, targetFbo.h);
  gl.disable(gl.BLEND);
  if (scissorBox) {
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(scissorBox.x, scissorBox.y, scissorBox.width, scissorBox.height);
  }

  const basis = computeGradientGeometryBasis(data);
  gl.useProgram(prog);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, gradLutTex);
  gl.uniform1i(getUniformLoc(gl, prog, 'uGradLutTex'), 0);

  gl.uniform1i(getUniformLoc(gl, prog, 'uShape'), SHAPE_INDEX[data.shape] ?? 0);
  gl.uniform1f(getUniformLoc(gl, prog, 'uModeBands'), data.mode === 'bands' ? 1 : 0);
  gl.uniform1f(getUniformLoc(gl, prog, 'uBandCount'), clampNum(data.bandCount, 2, 64));
  gl.uniform1f(getUniformLoc(gl, prog, 'uBandHardness'), clampNum(data.bandHardness, 0, 100));
  gl.uniform1f(getUniformLoc(gl, prog, 'uDithering'), data.dithering ? 1 : 0);
  gl.uniform1f(getUniformLoc(gl, prog, 'uClipToShape'), data.clipToShape ? 1 : 0);
  gl.uniform2f(getUniformLoc(gl, prog, 'uGradCenter'), basis.centerX, basis.centerY);
  gl.uniform2f(getUniformLoc(gl, prog, 'uGradAxis'), basis.ux, basis.uy);
  gl.uniform1f(getUniformLoc(gl, prog, 'uGradRadius'), basis.radius);
  gl.uniform1f(getUniformLoc(gl, prog, 'uGradAspect'), basis.aspectRatio);
  gl.uniform1f(getUniformLoc(gl, prog, 'uStarPoints'), clampNum(data.starPoints || 5, 3, 24));
  gl.uniform1f(
    getUniformLoc(gl, prog, 'uStarInnerRatio'),
    clampNum(data.starInnerRatio || 0.45, 0.15, 0.9)
  );
  gl.uniform1f(
    getUniformLoc(gl, prog, 'uRectCornerRatio'),
    clampNum((data.rectCornerRadius ?? 0) / 100, 0, 1)
  );

  ctx.drawQuad(
    prog,
    [0, 0, targetFbo.w, targetFbo.h],
    [targetFbo.w, targetFbo.h],
    0,
    undefined,
    [visDoc.x, visDoc.y, visDoc.w, visDoc.h]
  );

  if (scissorBox) {
    gl.disable(gl.SCISSOR_TEST);
  }
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, null);
}
