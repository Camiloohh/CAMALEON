import { CUBE_TEX_ROWS } from '../../utils/colorManagement/lookupCube';
import { createTex2D, createTex3D } from './glPrimitives';
import { linkCoreCompositorPrograms, linkFilterPrograms } from './shaderRegistry';
import { probeWebGL2PrecisionSupport } from './precisionPipeline';

// Programs, buffers and lookup textures are specific to a single WebGL context.
export function createCompositorContext(canvas: HTMLCanvasElement) {
  const gl = canvas.getContext('webgl2', {
    alpha: true,
    premultipliedAlpha: true,
    antialias: false,
    depth: false,
    stencil: false,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
  });
  if (!gl) return null;
  const hwMaxTex = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 4096;
  const maxTextureSize = Math.max(2048, Math.min(8192, hwMaxTex));
  const hwMaxLayers = Number(gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS)) || 256;
  const maxArrayTextureLayers = Math.max(8, Math.min(256, hwMaxLayers));

  const programs = linkCoreCompositorPrograms(gl);
  const filterPrograms = linkFilterPrograms(gl);

  const vao = gl.createVertexArray();
  const vbo = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(
    gl.ARRAY_BUFFER,
    new Float32Array([0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1]),
    gl.STATIC_DRAW
  );
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
  const quadVao = vao;
  const quadVbo = vbo;

  const arrVao = gl.createVertexArray();
  const instVbo = gl.createBuffer();
  gl.bindVertexArray(arrVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, instVbo);
  const stride = 7 * 4;
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 2, gl.FLOAT, false, stride, 16);
  gl.vertexAttribDivisor(2, 1);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 24);
  gl.vertexAttribDivisor(3, 1);
  gl.bindVertexArray(null);
  const tileArrayVao = arrVao;
  const tileInstanceVbo = instVbo;

  const lutTex = createTex2D(gl, 256, 1 + CUBE_TEX_ROWS, null, gl.NEAREST);
  const gradLutTex = createTex2D(gl, 256, 1, null, gl.LINEAR);
  const gradLutSig = '';
  const dummy1x1Tex = createTex2D(gl, 1, 1, new Uint8Array([255, 255, 255, 255]), gl.NEAREST);
  const dummyLut3DTex = createTex3D(
    gl,
    2,
    new Uint8Array([
      0, 0, 0, 0, 255, 0, 0, 0,
      0, 255, 0, 0, 255, 255, 0, 0,
      0, 0, 255, 0, 255, 0, 255, 0,
      0, 255, 255, 0, 255, 255, 255, 0,
    ])
  );
  const colorLut3DTex = null;
  const colorLut3DSig = '';
  const precisionSupport = probeWebGL2PrecisionSupport(gl);
  return {
    gl,
    maxTextureSize,
    maxArrayTextureLayers,
    programs,
    filterPrograms,
    quadVao,
    quadVbo,
    tileArrayVao,
    tileInstanceVbo,
    lutTex,
    gradLutTex,
    gradLutSig,
    dummy1x1Tex,
    dummyLut3DTex,
    colorLut3DTex,
    colorLut3DSig,
    precisionSupport,
  };
}
