import { buildRawCube, CUBE_SIZE, rawCubeKey, needsRawCube } from '../../filters/rawColor';
import type { CameraRawData } from '../../filters/cameraRaw';
import { getUniformLoc } from './shaders';
import type { FilterPassContext } from './filterPass';
import type { FboTarget } from './types';

export const CAMERA_RAW_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex, uFine, uWide;
uniform highp sampler3D uCube;
uniform vec4 uVisDocRect;
uniform vec2 uDocSize, uDetail;
uniform int uCount;
uniform vec4 uBounds[4], uMode[4], uAdjust[4];
in vec2 vUv;
out vec4 outColor;
float lum(vec3 c) { return dot(c,vec3(.299,.587,.114)); }
vec3 straight(vec4 c){ return c.rgb/max(c.a,.00001); }
vec3 expose(vec3 c, float gain) {
  if (gain == 1.) return c;
  c=clamp(c,0.,1.);
  vec3 lin=mix(pow((c+.055)/1.055,vec3(2.4)),c/12.92,lessThanEqual(c,vec3(.04045)));
  lin=min(lin*gain,vec3(1.));
  return mix(1.055*pow(lin,vec3(1./2.4))-.055,lin*12.92,lessThanEqual(lin,vec3(.0031308)));
}
void main() {
  vec2 uv=vec2(vUv.x,1.-vUv.y);
  vec4 px=texture(uTex,uv);
  if(px.a<.00001){outColor=px;return;}
  vec3 c=straight(px);
  float l=lum(c);
  c+=(l-lum(straight(texture(uFine,uv))))*uDetail.x+
    (l-lum(straight(texture(uWide,uv))))*uDetail.y*(1.-abs(l*2.-1.));
  float n=float(textureSize(uCube,0).x);
  c=clamp(c,0.,1.);
  vec3 coord=(c*(n-1.)+.5)/n;
  if (n==256.) {
    c=vec3(texture(uCube,vec3(coord.r,.5,.5)).r,
           texture(uCube,vec3(coord.g,.5,.5)).g,
           texture(uCube,vec3(coord.b,.5,.5)).b);
  } else if(n>1.) c=texture(uCube,coord).rgb;
  vec2 pos=(uVisDocRect.xy+vUv*uVisDocRect.zw)/uDocSize;
  for(int i=0;i<4;i++){
    if(i>=uCount) break;
    vec4 b=uBounds[i],m=uMode[i],a=uAdjust[i];
    vec2 q=pos-b.xy;
    float f=b.z*b.w;
    float dist=m.x>1.5 ? abs(l-b.x) : length(q);
    float t=m.x>.5 && m.x<1.5 ? smoothstep(-f,f,dot(q,m.yz)) : 1.-smoothstep(b.z-f,b.z,dist);
    if(m.w>.5)t=1.-t;
    vec3 next=expose((c+(c-lum(c))*a.z-.5)*(1.+a.w)+.5,a.x)+vec3(a.y,0.,-a.y);
    c=mix(c,next,t);
  }
  outColor=vec4(clamp(c,0.,1.)*px.a,px.a);
}`;

// One cube per compositor. Spatial controls and repeat draws reuse the same texture.
export function renderRawPass(ctx: FilterPassContext, src: FboTarget, out: FboTarget, fine: FboTarget, wide: FboTarget,
  d: CameraRawData, vis: [number, number, number, number], width: number, height: number) {
  const { gl, pool, programs, drawQuad } = ctx;
  const p = programs.cameraRawProg;
  gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
  gl.viewport(0, 0, out.w, out.h);
  gl.useProgram(p);
  const loc = (name: string) => getUniformLoc(gl, p, name);
  [src, fine, wide].forEach((f, i) => {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, f.tex);
    gl.uniform1i(loc(['uTex', 'uFine', 'uWide'][i]), i);
  });
  gl.activeTexture(gl.TEXTURE3);
  const key = rawCubeKey(d);
  const cached = pool.auxTexCache.get('camera-raw-cube');
  const tex = cached?.tex ?? gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, tex);
  if (cached?.sig !== key) {
    const n = needsRawCube(d) ? CUBE_SIZE : 1;
    const w = n === 1 && key ? 256 : n;
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const axis of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R])
      gl.texParameteri(gl.TEXTURE_3D, axis, gl.CLAMP_TO_EDGE);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, w, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, key ? buildRawCube(d) : null);
    pool.auxTexCache.set('camera-raw-cube', { sig: key, tex, w, h: n * n });
  }
  gl.uniform1i(loc('uCube'), 3);
  gl.uniform4f(loc('uVisDocRect'), ...vis);
  gl.uniform2f(loc('uDocSize'), width, height);
  gl.uniform2f(loc('uDetail'), d.texture / 100, d.clarity / 100);
  const masks = d.masks.filter(m => m.enabled);
  gl.uniform1i(loc('uCount'), masks.length);
  masks.forEach((m, i) => {
    const angle = m.angle * Math.PI / 180;
    gl.uniform4f(loc('uBounds[' + i + ']'), m.x / 100, m.y / 100, m.size / 100, m.feather / 100);
    gl.uniform4f(loc('uMode[' + i + ']'), m.kind === 'linear' ? 1 : m.kind === 'luminance' ? 2 : 0, Math.cos(angle), Math.sin(angle), +m.invert);
    gl.uniform4f(loc('uAdjust[' + i + ']'), 2 ** m.exposure, m.temperature * .55 / 255, m.saturation / 100, m.contrast / 100);
  });
  drawQuad(p, [0, 0, out.w, out.h], [out.w, out.h], 0, undefined, vis);
  gl.bindTexture(gl.TEXTURE_3D, null);
  for (let i = 2; i >= 0; i--) {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
}
