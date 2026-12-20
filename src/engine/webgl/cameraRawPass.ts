import { lensMapping } from '../../filters/rawLens';
import { unpackRawAsset } from '../../filters/rawAssets';
import { buildRawCube, CUBE_SIZE, rawCubeKey, needsRawCube } from '../../filters/rawColor';
import type { CameraRawData } from '../../filters/cameraRaw';
import { getUniformLoc } from './shaders';
import type { FilterPassContext } from './filterPass';
import type { FboTarget } from './types';

export const CAMERA_RAW_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex, uFine, uWide;
uniform sampler2D uMask0, uMask1, uMask2, uMask3;
uniform vec4 uLens, uLcpFrame, uVignetteFrame, uFalloff;
uniform vec2 uTangent;
uniform bool uLcp;
uniform float uFish,uCa;
uniform vec4 uRef,uRedFrame,uBlueFrame,uRedRadial,uBlueRadial;
uniform vec2 uRedTangent,uBlueTangent;
uniform float uScale;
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
vec4 channelSample(vec2 pos,vec4 frame,vec4 k,vec2 o) {
  vec2 q=(pos-uRef.xy)/uRef.zw;
  float s=dot(q,q);
  float f=1.+s*(k.x+s*(k.y+s*k.z))+2.*dot(q,o);
  vec2 p=mix(pos,frame.xy+frame.zw*k.w*(q*f+s*o),uCa);
  vec2 uv=(p*uDocSize-uVisDocRect.xy)/uVisDocRect.zw;
  return texture(uTex,vec2(uv.x,1.-uv.y));
}
void main() {
  vec2 pos=(uVisDocRect.xy+vUv*uVisDocRect.zw)/uDocSize;
  vec2 uv=vec2(vUv.x,1.-vUv.y);
  float gain=1.;
  bool correctChannels=false;
  if(uScale>0. && all(greaterThanEqual(pos,vec2(0.))) && all(lessThanEqual(pos,vec2(1.)))) {
    vec3 abc=uLens.xyz;
    if (uLcp) {
      vec2 q=(pos-uLcpFrame.xy)/(uLens.w*uLcpFrame.zw);
      float r=dot(q,q);
      float f=1.+r*(abc.x+r*(abc.y+r*abc.z))+2.*dot(q,uTangent);
      correctChannels=uCa>0.;
      if (uFish>0.) {
        vec2 delta=(pos-uLcpFrame.xy)*uDocSize/uLens.w;
        float radius=length(delta);
        vec2 focal=uLcpFrame.zw*uDocSize;
        float theta=atan(radius,sqrt(focal.x*focal.y));
        float s=theta*theta;
        float factor=theta*(uFish+s*(abc.x+s*abc.y))/max(radius,.000001);
        pos=uLcpFrame.xy+delta*((1.-uFish)/uDocSize+uLcpFrame.zw*factor);
      } else pos=uLcpFrame.xy+uLcpFrame.zw*(q*f+uTangent*r);
      vec2 v=(pos-uVignetteFrame.xy)/uVignetteFrame.zw;
      float s=dot(v,v);
      float light=1.+s*(uFalloff.x+s*(uFalloff.y+s*uFalloff.z));
      gain=mix(1.,1./max(.125,light),uFalloff.w);
    } else {
      float r=length((pos-.5)*uDocSize)*uScale;
      float f=((abc.x*r+abc.y)*r+abc.z)*r+1.-abc.x-abc.y-abc.z;
      pos=.5+(pos-.5)*clamp(f/uLens.w,.5,1.);
    }
    uv=(pos*uDocSize-uVisDocRect.xy)/uVisDocRect.zw;
    uv.y=1.-uv.y;
  }
  vec4 px=texture(uTex,uv);
  if(px.a<.00001){outColor=px;return;}
  vec3 c=straight(px);
  if(correctChannels){
    vec4 red=channelSample(pos,uRedFrame,uRedRadial,uRedTangent);
    vec4 blue=channelSample(pos,uBlueFrame,uBlueRadial,uBlueTangent);
    if(red.a>0.)c.r=straight(red).r;
    if(blue.a>0.)c.b=straight(blue).b;
  }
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
  for(int i=0;i<4;i++){
    if(i>=uCount) break;
    vec4 b=uBounds[i],m=uMode[i],a=uAdjust[i];
    vec2 q=pos-b.xy;
    float f=b.z*b.w;
    float dist=m.x>1.5 ? abs(l-b.x) : length(q);
    float t=m.x>.5 && m.x<1.5 ? smoothstep(-f,f,dot(q,m.yz)) : 1.-smoothstep(b.z-f,b.z,dist);
    if(m.x>2.5) {
      vec2 st=q/b.zw;
      t=i==0 ? texture(uMask0,st).r : i==1 ? texture(uMask1,st).r :
        i==2 ? texture(uMask2,st).r : texture(uMask3,st).r;
      if(any(lessThan(st,vec2(0.)))||any(greaterThan(st,vec2(1.)))) t=0.;
    }
    if(m.w>.5)t=1.-t;
    vec3 next=expose((c+(c-lum(c))*a.z-.5)*(1.+a.w)+.5,a.x)+vec3(a.y,0.,-a.y);
    c=mix(c,next,t);
  }
  outColor=vec4(clamp(expose(c,gain),0.,1.)*px.a,px.a);
}`;

// One cube per compositor. Spatial controls and repeat draws reuse the same texture.
export function renderRawPass(
  ctx: FilterPassContext,
  src: FboTarget,
  out: FboTarget,
  fine: FboTarget,
  wide: FboTarget,
  d: CameraRawData,
  vis: [number, number, number, number],
  width: number,
  height: number
) {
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
    gl.texImage3D(
      gl.TEXTURE_3D,
      0,
      gl.RGBA8,
      w,
      n,
      n,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      key ? buildRawCube(d) : null
    );
    pool.auxTexCache.set('camera-raw-cube', { sig: key, tex, w, h: n * n });
  }
  gl.uniform1i(loc('uCube'), 3);
  const lens =
    d.lensProfile && (d.lensProfile.amount || d.lensProfile.lcp?.vignette || d.lensProfile.lcp?.chromatic)
      ? lensMapping(d.lensProfile, width, height)
      : null;
  gl.uniform1i(loc('uLcp'), lens?.lcp ? 1 : 0);
  if (lens?.lcp) {
    gl.uniform1f(loc('uFish'), lens.lcp.fish);
    gl.uniform1f(loc('uCa'), lens.lcp.strength);
    if (lens.lcp.strength) {
      gl.uniform4f(loc('uRef'), ...lens.lcp.ref);
      for (const band of ['Red', 'Blue'] as const) {
        const channel = band === 'Red' ? lens.lcp.red : lens.lcp.blue;
        gl.uniform4f(loc('u' + band + 'Frame'), ...channel.target);
        gl.uniform4f(loc('u' + band + 'Radial'), ...channel.coefficients);
        gl.uniform2f(loc('u' + band + 'Tangent'), ...channel.offset);
      }
    }
    gl.uniform4f(loc('uLcpFrame'), ...lens.lcp.base);
    gl.uniform4f(loc('uVignetteFrame'), ...lens.lcp.vig);
    gl.uniform4f(loc('uFalloff'), ...lens.lcp.falloff);
    gl.uniform2f(loc('uTangent'), ...lens.lcp.tangent);
  }
  gl.uniform1f(loc('uScale'), lens?.k ?? 0);
  if (lens) gl.uniform4f(loc('uLens'), lens.a, lens.b, lens.c, lens.zoom);
  for (let i = 0; i < 4; i++) gl.uniform1i(loc('uMask' + i), 0);
  gl.uniform4f(loc('uVisDocRect'), ...vis);
  gl.uniform2f(loc('uDocSize'), width, height);
  gl.uniform2f(loc('uDetail'), d.texture / 100, d.clarity / 100);
  const masks = d.masks.filter((m) => m.enabled);
  gl.uniform1i(loc('uCount'), masks.length);
  masks.forEach((m, i) => {
    const angle = (m.angle * Math.PI) / 180;
    if (m.subject) {
      const { width: w, height: h, data, rect } = m.subject;
      gl.uniform4f(loc('uBounds[' + i + ']'), ...rect);
      const id = 'raw-subject-' + i;
      const prev = pool.auxTexCache.get(id);
      const mask = prev?.tex ?? gl.createTexture();
      gl.activeTexture(gl.TEXTURE4 + i);
      gl.bindTexture(gl.TEXTURE_2D, mask);
      if (prev?.sig !== data || prev.w !== w || prev.h !== h) {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        const align = gl.getParameter(gl.UNPACK_ALIGNMENT);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.R8,
          w,
          h,
          0,
          gl.RED,
          gl.UNSIGNED_BYTE,
          unpackRawAsset(data, w * h) ?? null
        );
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, align);
        pool.auxTexCache.set(id, { sig: data, tex: mask, w, h });
      }
      gl.uniform1i(loc('uMask' + i), 4 + i);
    } else gl.uniform4f(loc('uBounds[' + i + ']'), m.x / 100, m.y / 100, m.size / 100, m.feather / 100);
    gl.uniform4f(
      loc('uMode[' + i + ']'),
      m.subject ? 3 : m.kind === 'linear' ? 1 : m.kind === 'luminance' ? 2 : 0,
      Math.cos(angle),
      Math.sin(angle),
      +m.invert
    );
    gl.uniform4f(
      loc('uAdjust[' + i + ']'),
      2 ** m.exposure,
      (m.temperature * 0.55) / 255,
      m.saturation / 100,
      m.contrast / 100
    );
  });
  drawQuad(p, [0, 0, out.w, out.h], [out.w, out.h], 0, undefined, vis);
  masks.forEach((m, i) => {
    if (m.subject) {
      gl.activeTexture(gl.TEXTURE4 + i);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  });
  gl.activeTexture(gl.TEXTURE3);
  gl.bindTexture(gl.TEXTURE_3D, null);
  for (let i = 2; i >= 0; i--) {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
}
