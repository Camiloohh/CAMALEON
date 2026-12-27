import { CUBE_EDGE } from '../../utils/colorManagement/lookupCube';
import { hexToRgb } from '../../utils/adjustmentEngine';

export function parseHexToVec4(hex: string): [number, number, number, number] {
  if (!hex || hex === 'transparent') return [0, 0, 0, 0];
  const [r, g, b] = hexToRgb(hex);
  return [r / 255, g / 255, b / 255, 1];
}

// ---------- GLSL ES 3.00 SHADERS ----------

export const QUAD_VERTEX_SHADER = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos; // [0..1] unit quad
uniform vec4 uRect; // (x, y, w, h) in target pixel space
uniform vec2 uTargetSize; // (w, h) of target FBO/canvas
uniform vec2 uCenter; // pivot in target space (usually rect center)
uniform float uRotationRad;
uniform float uFlipX;
uniform float uFlipPosY;
uniform vec4 uDocRect; // (docX, docY, docW, docH) corresponding to aPos [0..1] when rotated=0
out vec2 vUv;
out vec2 vDocPos;

void main() {
  vec2 local = aPos * uRect.zw;
  vec2 pos = uRect.xy + local;
  if (abs(uRotationRad) > 0.0001 || uFlipX < 0.0 || uFlipPosY < 0.0) {
    vec2 d = pos - uCenter;
    float c = cos(uRotationRad);
    float s = sin(uRotationRad);
    vec2 r = vec2(d.x * c - d.y * s, d.x * s + d.y * c);
    pos = uCenter + vec2(r.x * uFlipX, r.y * uFlipPosY);
  }
  vec2 ndc = (pos / uTargetSize) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, 1.0 - (pos.y / uTargetSize.y) * 2.0, 0.0, 1.0);
  vUv = aPos;
  vDocPos = uDocRect.xy + aPos * uDocRect.zw;
}`;

export const TILE_COPY_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform float uSolidMode;
uniform vec4 uSolidColor;
uniform float uAlpha;
uniform float uFlipY;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 uv = uFlipY > 0.5 ? vec2(vUv.x, 1.0 - vUv.y) : vUv;
  vec4 c = uSolidMode > 0.5
    ? vec4(uSolidColor.rgb * uSolidColor.a, uSolidColor.a)
    : texture(uTex, uv);
  outColor = c * uAlpha;
}`;

export const TILE_ARRAY_VERT_SHADER = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aRect;
layout(location = 2) in vec2 aUvMax; // tile pixel dimensions (w, h) in [1..256]
layout(location = 3) in float aSlice;
uniform vec2 uTargetSize;
uniform vec2 uCenter;
uniform float uRotationRad;
out vec2 vUv;
out vec2 vUvMax;
out float vSlice;

void main() {
  vec2 pos = aRect.xy + aPos * aRect.zw;
  if (abs(uRotationRad) > 0.0001) {
    vec2 d = pos - uCenter;
    float c = cos(uRotationRad);
    float s = sin(uRotationRad);
    pos = uCenter + vec2(d.x * c - d.y * s, d.x * s + d.y * c);
  }
  vec2 ndc = (pos / uTargetSize) * 2.0 - 1.0;
  gl_Position = vec4(ndc.x, 1.0 - (pos.y / uTargetSize.y) * 2.0, 0.0, 1.0);
  vUv = (vec2(1.0) + aPos * aUvMax) / 258.0;
  vUvMax = aUvMax;
  vSlice = aSlice;
}`;

export const TILE_ARRAY_FRAG_SHADER = `#version 300 es
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray uTexArray;
uniform float uSingleChannel;
in vec2 vUv;
in vec2 vUvMax;
in float vSlice;
out vec4 outColor;

void main() {
  vec2 minUv = vec2(0.5 / 258.0);
  vec2 maxUv = (vec2(1.5) + vUvMax) / 258.0;
  vec2 safeUv = clamp(vUv, minUv, max(minUv, maxUv));
  vec4 t = texture(uTexArray, vec3(safeUv, vSlice));
  outColor = uSingleChannel > 0.5 ? vec4(vec3(t.r), 1.0) : t;
}`;

export const BLEND_FUNCTIONS_GLSL = `
vec3 blendNormal(vec3 b, vec3 s) { return s; }
vec3 blendMultiply(vec3 b, vec3 s) { return b * s; }
vec3 blendScreen(vec3 b, vec3 s) { return b + s - b * s; }
vec3 blendOverlay(vec3 b, vec3 s) {
  return mix(2.0 * b * s, 1.0 - 2.0 * (1.0 - b) * (1.0 - s), step(0.5, b));
}
vec3 blendDarken(vec3 b, vec3 s) { return min(b, s); }
vec3 blendLighten(vec3 b, vec3 s) { return max(b, s); }
vec3 blendColorDodge(vec3 b, vec3 s) {
  vec3 res = min(vec3(1.0), b / max(vec3(0.0001), 1.0 - s));
  res = mix(res, vec3(1.0), step(0.9999, s));
  return mix(res, vec3(0.0), step(b, vec3(0.0001)));
}
vec3 blendColorBurn(vec3 b, vec3 s) {
  vec3 res = 1.0 - min(vec3(1.0), (1.0 - b) / max(vec3(0.0001), s));
  res = mix(res, vec3(0.0), step(s, vec3(0.0001)));
  return mix(res, vec3(1.0), step(0.9999, b));
}
vec3 blendHardLight(vec3 b, vec3 s) { return blendOverlay(s, b); }
vec3 blendSoftLight(vec3 b, vec3 s) {
  vec3 d = mix(sqrt(max(b, vec3(0.0))), ((16.0 * b - 12.0) * b + 4.0) * b, step(b, vec3(0.25)));
  vec3 lo = b - (1.0 - 2.0 * s) * b * (1.0 - b);
  vec3 hi = b + (2.0 * s - 1.0) * (d - b);
  return mix(lo, hi, step(0.5, s));
}
vec3 blendDifference(vec3 b, vec3 s) { return abs(b - s); }
vec3 blendExclusion(vec3 b, vec3 s) { return b + s - 2.0 * b * s; }
vec3 blendLinearDodge(vec3 b, vec3 s) { return min(vec3(1.0), b + s); }
vec3 blendLinearBurn(vec3 b, vec3 s) { return max(vec3(0.0), b + s - vec3(1.0)); }
vec3 blendVividLight(vec3 b, vec3 s) {
  vec3 lo = blendColorBurn(b, 2.0 * s);
  vec3 hi = blendColorDodge(b, 2.0 * s - vec3(1.0));
  return mix(lo, hi, step(vec3(0.5), s));
}
vec3 blendLinearLight(vec3 b, vec3 s) {
  return clamp(b + 2.0 * s - vec3(1.0), 0.0, 1.0);
}
vec3 blendPinLight(vec3 b, vec3 s) {
  return mix(min(b, 2.0 * s), max(b, 2.0 * s - vec3(1.0)), step(vec3(0.5), s));
}

// W3C non-separable HSL helpers
float w3cLum(vec3 c) { return dot(c, vec3(0.3, 0.59, 0.11)); }
float w3cSat(vec3 c) { return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); }
vec3 w3cClipColor(vec3 c) {
  float l = w3cLum(c);
  float n = min(c.r, min(c.g, c.b));
  float x = max(c.r, max(c.g, c.b));
  if (n < 0.0) {
    c = l + ((c - l) * l) / max(0.0001, l - n);
  }
  if (x > 1.0) {
    c = l + ((c - l) * (1.0 - l)) / max(0.0001, x - l);
  }
  return clamp(c, 0.0, 1.0);
}
vec3 w3cSetLum(vec3 c, float l) {
  return w3cClipColor(c + (l - w3cLum(c)));
}
vec3 w3cSetSat(vec3 c, float s) {
  float cmin = min(c.r, min(c.g, c.b));
  float cmax = max(c.r, max(c.g, c.b));
  if (cmax <= cmin) return vec3(0.0);
  float scale = s / (cmax - cmin);
  return (c - cmin) * scale;
}
vec3 blendHue(vec3 b, vec3 s) { return w3cSetLum(w3cSetSat(s, w3cSat(b)), w3cLum(b)); }
vec3 blendSaturation(vec3 b, vec3 s) { return w3cSetLum(w3cSetSat(b, w3cSat(s)), w3cLum(b)); }
vec3 blendColor(vec3 b, vec3 s) { return w3cSetLum(s, w3cLum(b)); }
vec3 blendLuminosity(vec3 b, vec3 s) { return w3cSetLum(b, w3cLum(s)); }

float dissolveHash(vec2 p) {
  vec2 fp = floor(p);
  return fract(sin(dot(fp, vec2(12.9898, 78.233))) * 43758.5453123);
}

vec3 applyBlendMode(vec3 b, vec3 s, int mode) {
  if (mode == 1) return blendMultiply(b, s);
  if (mode == 2) return blendScreen(b, s);
  if (mode == 3) return blendOverlay(b, s);
  if (mode == 4) return blendDarken(b, s);
  if (mode == 5) return blendLighten(b, s);
  if (mode == 6) return blendColorDodge(b, s);
  if (mode == 7) return blendColorBurn(b, s);
  if (mode == 8) return blendHardLight(b, s);
  if (mode == 9) return blendSoftLight(b, s);
  if (mode == 10) return blendDifference(b, s);
  if (mode == 11) return blendExclusion(b, s);
  if (mode == 12) return blendLinearDodge(b, s);
  if (mode == 13) return blendLinearBurn(b, s);
  if (mode == 14) return blendVividLight(b, s);
  if (mode == 15) return blendLinearLight(b, s);
  if (mode == 16) return blendPinLight(b, s);
  if (mode == 18) return blendHue(b, s);
  if (mode == 19) return blendSaturation(b, s);
  if (mode == 20) return blendColor(b, s);
  if (mode == 21) return blendLuminosity(b, s);
  return s;
}

uniform float uBlendLinear;

float srgbChToLinear(float c) {
  return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4);
}
float linearChToSrgb(float c) {
  return c <= 0.0031308 ? c * 12.92 : 1.055 * pow(max(c, 0.0), 1.0 / 2.4) - 0.055;
}
vec3 srgbToLinear(vec3 c) {
  return vec3(srgbChToLinear(c.r), srgbChToLinear(c.g), srgbChToLinear(c.b));
}
vec3 linearToSrgb(vec3 c) {
  return clamp(vec3(linearChToSrgb(c.r), linearChToSrgb(c.g), linearChToSrgb(c.b)), 0.0, 1.0);
}

vec4 compositePremult(vec4 dst, vec4 src, int mode) {
  if (src.a <= 0.0001) return dst;
  if (mode == 17) {
    float r = dissolveHash(gl_FragCoord.xy);
    if (r >= src.a) return dst;
    return vec4(clamp(src.rgb / src.a, 0.0, 1.0), 1.0);
  }
  if (uBlendLinear > 0.5) {
    vec3 cb = dst.a > 0.0001 ? srgbToLinear(clamp(dst.rgb / dst.a, 0.0, 1.0)) : vec3(0.0);
    vec3 cs = srgbToLinear(clamp(src.rgb / src.a, 0.0, 1.0));
    vec3 blended = applyBlendMode(cb, cs, mode);
    vec3 outLin = (1.0 - dst.a) * (cs * src.a) + (1.0 - src.a) * (cb * dst.a) + src.a * dst.a * blended;
    float outA = src.a + dst.a * (1.0 - src.a);
    vec3 outSrgb = outA > 0.0001 ? linearToSrgb(clamp(outLin / outA, 0.0, 1.0)) : vec3(0.0);
    return vec4(outSrgb * outA, outA);
  }
  if (mode == 0) {
    return src + dst * (1.0 - src.a);
  }
  vec3 cb = dst.a > 0.0001 ? clamp(dst.rgb / dst.a, 0.0, 1.0) : vec3(0.0);
  vec3 cs = clamp(src.rgb / src.a, 0.0, 1.0);
  vec3 blended = applyBlendMode(cb, cs, mode);
  vec3 outRgb = (1.0 - dst.a) * src.rgb + (1.0 - src.a) * dst.rgb + src.a * dst.a * blended;
  float outA = src.a + dst.a * (1.0 - src.a);
  return vec4(outRgb, outA);
}
`;

export const MASK_SAMPLER_GLSL = `
uniform float uHasMask;
uniform sampler2D uMaskTex;
uniform vec4 uMaskTransform; // (mx, my, mw, mh) in doc space
uniform float uMaskRotRad;
uniform float uMaskDensity; // 0..1
uniform float uMaskEdgeFill; // 0.0 or 1.0
uniform float uMaskPreprocessed; // 1.0 if maskTex is already doc-space feathered
uniform float uMaskSingleChannel; // 1.0 if maskTex is gl.R8 single-channel

float evalMaskAlpha(vec2 docPos) {
  if (uHasMask < 0.5) return 1.0;
  float lum = uMaskEdgeFill;
  if (uMaskPreprocessed > 0.5) {
    vec2 mUv = (docPos - uMaskTransform.xy) / max(vec2(1.0), uMaskTransform.zw);
    if (mUv.x >= 0.0 && mUv.x <= 1.0 && mUv.y >= 0.0 && mUv.y <= 1.0) {
      vec4 m = texture(uMaskTex, vec2(mUv.x, 1.0 - mUv.y));
      lum = uMaskSingleChannel > 0.5 ? m.r : dot(m.rgb, vec3(0.299, 0.587, 0.114));
    }
  } else {
    vec2 center = uMaskTransform.xy + uMaskTransform.zw * 0.5;
    vec2 d = docPos - center;
    if (abs(uMaskRotRad) > 0.0001) {
      float c = cos(-uMaskRotRad);
      float s = sin(-uMaskRotRad);
      d = vec2(d.x * c - d.y * s, d.x * s + d.y * c);
    }
    vec2 mUv = (d / max(vec2(1.0), uMaskTransform.zw)) + 0.5;
    if (mUv.x >= 0.0 && mUv.x <= 1.0 && mUv.y >= 0.0 && mUv.y <= 1.0) {
      vec4 m = texture(uMaskTex, mUv);
      lum = uMaskSingleChannel > 0.5 ? m.r : dot(m.rgb, vec3(0.299, 0.587, 0.114));
    }
  }
  return 1.0 - (1.0 - lum) * uMaskDensity;
}
`;

export const COMPOSITE_FRAG_SHADER = `#version 300 es
precision highp float;
uniform sampler2D uDstTex;
uniform sampler2D uSrcTex;
uniform int uBlendMode;
uniform float uOpacity;
uniform vec4 uVisDocRect; // (docX, docY, docW, docH)
in vec2 vUv;
out vec4 outColor;
${BLEND_FUNCTIONS_GLSL}
${MASK_SAMPLER_GLSL}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  vec4 dst = texture(uDstTex, fboUv);
  vec4 src = texture(uSrcTex, fboUv);
  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  float maskA = evalMaskAlpha(docPos);
  if (uBlendMode == -1) {
    outColor = mix(dst, src, uOpacity * maskA);
    return;
  }
  src *= (uOpacity * maskA);
  outColor = compositePremult(dst, src, uBlendMode);
}`;

export const BLUR_FRAG_SHADER = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexelStep; // (dx, 0) or (0, dy)
uniform float uRadius;
uniform vec4 uBorderColor;
in vec2 vUv;
out vec4 outColor;

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  if (uRadius <= 0.25) {
    outColor = texture(uTex, fboUv);
    return;
  }
  float sigma = max(0.5, uRadius * 0.45);
  vec4 sum = vec4(0.0);
  float wSum = 0.0;
  for (int i = -6; i <= 6; i++) {
    float frac = float(i) / 6.0;
    float offsetPx = frac * uRadius;
    float w = exp(-(offsetPx * offsetPx) / (2.0 * sigma * sigma));
    vec2 sampleUv = fboUv + uTexelStep * offsetPx;
    vec4 s = (sampleUv.x < 0.0 || sampleUv.x > 1.0 || sampleUv.y < 0.0 || sampleUv.y > 1.0)
      ? uBorderColor
      : texture(uTex, sampleUv);
    sum += s * w;
    wSum += w;
  }
  outColor = sum / max(0.0001, wSum);
}`;

export const ADJUSTMENT_FRAG_SHADER = `#version 300 es
precision highp float;
uniform highp sampler2D uDstTex;
uniform highp sampler2D uLutTex;
uniform int uAdjType;
uniform int uBlendMode;
uniform float uOpacity;
uniform vec4 uVisDocRect;
uniform vec2 uDocSize;

uniform float uColorize;
uniform vec3 uColorizeHsl;
uniform vec3 uMasterHsl;
uniform float uHasRanges;
uniform vec3 uRanges[6];

uniform vec3 uShadows;
uniform vec3 uMidtones;
uniform vec3 uHighlights;
uniform float uPreserveLum;

uniform float uBwWeights[6];
uniform float uBwTintEnabled;
uniform vec3 uBwTintColor;
uniform float uBwTintSat;

uniform vec3 uFilterColor;
uniform float uFilterDensity;
uniform float uThresholdVal;

uniform float uGradIsRadial;
uniform float uGradAngleDeg;
uniform float uGradScalePct;
uniform int uGradStopCount;
uniform vec4 uGradStops[16];
uniform float uGradStopAlphas[16];

in vec2 vUv;
out vec4 outColor;
${BLEND_FUNCTIONS_GLSL}
${MASK_SAMPLER_GLSL}

// Same gamut compression and luma coefficients as writeWithLuminosity.
vec3 withLuminosity(vec3 color, float target) {
  float lum = dot(color, vec3(0.299, 0.587, 0.114));
  float below = lum - min(color.r, min(color.g, color.b));
  float above = max(color.r, max(color.g, color.b)) - lum;
  float scale = 1.0;
  if (below > target) scale = target / below;
  if (above > 1.0 - target) scale = min(scale, (1.0 - target) / above);
  return target + (color - lum) * scale;
}

vec3 rgb2hsl(vec3 c) {
  float maxC = max(max(c.r, c.g), c.b);
  float minC = min(min(c.r, c.g), c.b);
  float l = (maxC + minC) * 0.5;
  float s = 0.0;
  float h = 0.0;
  if (maxC != minC) {
    float d = maxC - minC;
    s = l > 0.5 ? d / (2.0 - maxC - minC) : d / (maxC + minC);
    if (maxC == c.r) h = (c.g - c.b) / d + (c.g < c.b ? 6.0 : 0.0);
    else if (maxC == c.g) h = (c.b - c.r) / d + 2.0;
    else h = (c.r - c.g) / d + 4.0;
    h *= 60.0;
  }
  return vec3(h, s, l);
}

float hue2rgb(float p, float q, float t) {
  if (t < 0.0) t += 1.0;
  if (t > 1.0) t -= 1.0;
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}

vec3 hsl2rgb(float h, float s, float l) {
  h = mod(mod(h, 360.0) + 360.0, 360.0);
  s = clamp(s, 0.0, 1.0);
  l = clamp(l, 0.0, 1.0);
  if (s <= 0.0001) return vec3(l);
  float q = l < 0.5 ? l * (1.0 + s) : l + s - l * s;
  float p = 2.0 * l - q;
  float hNorm = h / 360.0;
  return clamp(vec3(
    hue2rgb(p, q, hNorm + 1.0 / 3.0),
    hue2rgb(p, q, hNorm),
    hue2rgb(p, q, hNorm - 1.0 / 3.0)
  ), 0.0, 1.0);
}

vec3 sampleLut(vec3 c) {
  ivec3 index = ivec3(clamp(c, 0.0, 1.0) * 255.0 + 0.5);
  return vec3(texelFetch(uLutTex, ivec2(index.r, 0), 0).r,
              texelFetch(uLutTex, ivec2(index.g, 0), 0).g,
              texelFetch(uLutTex, ivec2(index.b, 0), 0).b);
}

const int edge = ${CUBE_EDGE};
vec3 cubeAt(int i) {
  return texelFetch(uLutTex, ivec2(i % 256, 1 + i / 256), 0).rgb;
}
vec3 cubeSlice(int i, vec2 t) {
  return mix(mix(cubeAt(i), cubeAt(i+1), t.x),
             mix(cubeAt(i+edge), cubeAt(i+edge+1), t.x), t.y);
}
vec3 sampleCube(vec3 c) {
  vec3 p = c * float(edge-1);
  ivec3 k = min(ivec3(p), ivec3(edge-2));
  int i = k.r + edge * (k.g + edge * k.b);
  vec3 t = p - vec3(k);
  return mix(cubeSlice(i, t.xy), cubeSlice(i + edge*edge, t.xy), t.z);
}

vec4 evalGradient(vec2 docPos) {
  float t = 0.0;
  vec2 center = uDocSize * 0.5;
  float scale = max(0.01, uGradScalePct / 100.0);
  if (uGradIsRadial > 0.5) {
    float rad = max(1.0, max(uDocSize.x, uDocSize.y) * 0.5 * scale);
    t = clamp(length(docPos - center) / rad, 0.0, 1.0);
  } else {
    float radAngle = radians(uGradAngleDeg + 90.0);
    float diag = max(1.0, length(uDocSize) * 0.5 * scale);
    vec2 dir = vec2(cos(radAngle), sin(radAngle));
    vec2 p0 = center - dir * diag;
    t = clamp(dot(docPos - p0, dir) / (2.0 * diag), 0.0, 1.0);
  }
  vec3 col = uGradStops[0].rgb;
  float alpha = uGradStopAlphas[0];
  float firstPos = uGradStops[0].a;
  if (t <= firstPos) {
    return vec4(col, alpha);
  }
  for (int i = 0; i < 15; i++) {
    if (i >= uGradStopCount - 1) break;
    float pA = uGradStops[i].a;
    float pB = uGradStops[i + 1].a;
    if (t >= pA && t <= pB) {
      float f = (pB - pA) <= 0.0001 ? 0.0 : clamp((t - pA) / (pB - pA), 0.0, 1.0);
      return vec4(
        mix(uGradStops[i].rgb, uGradStops[i + 1].rgb, f),
        mix(uGradStopAlphas[i], uGradStopAlphas[i + 1], f)
      );
    }
    if (t > pB) {
      col = uGradStops[i + 1].rgb;
      alpha = uGradStopAlphas[i + 1];
    }
  }
  return vec4(col, alpha);
}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  vec4 dst = texture(uDstTex, fboUv);
  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  float maskA = evalMaskAlpha(docPos);
  float effOpacity = uOpacity * maskA;

  if (uAdjType == 7 || uAdjType == 8) {
    vec4 fillRgba = uAdjType == 7 ? vec4(uFilterColor, 1.0) : evalGradient(docPos);
    float finalA = clamp(effOpacity * fillRgba.a, 0.0, 1.0);
    vec4 src = vec4(fillRgba.rgb * finalA, finalA);
    outColor = compositePremult(dst, src, uBlendMode);
    return;
  }

  if (dst.a <= 0.0001) {
    outColor = dst;
    return;
  }

  vec3 rgb = clamp(dst.rgb / dst.a, 0.0, 1.0);
  vec3 adj = rgb;

  if (uAdjType == 10) {
    adj = sampleLut(vec3(dot(rgb, vec3(0.299, 0.587, 0.114))));
  } else if (uAdjType == 9) {
    adj = sampleLut(sampleCube(rgb));
  } else if (uAdjType == 0) {
    adj = sampleLut(rgb);
  } else if (uAdjType == 1) {
    if (uColorize > 0.5) {
      float lum = dot(rgb, vec3(0.299, 0.587, 0.114));
      float nl = uColorizeHsl.z > 0.0 ? lum + (1.0 - lum) * uColorizeHsl.z : lum * (1.0 + uColorizeHsl.z);
      adj = hsl2rgb(uColorizeHsl.x, uColorizeHsl.y, nl);
    } else {
      vec3 hsl = rgb2hsl(rgb);
      vec3 delta = uMasterHsl;
      if (uHasRanges > 0.5 && hsl.y > 0.0) {
        int sector = int(floor((hsl.x + 30.0) / 60.0)) % 6;
        delta += uRanges[sector];
      }
      hsl.x += delta.x;
      hsl.y *= 1.0 + delta.y;
      float dl = clamp(delta.z, -1.0, 1.0);
      hsl.z = dl > 0.0 ? hsl.z + (1.0 - hsl.z) * dl : hsl.z * (1.0 + dl);
      adj = hsl2rgb(hsl.x, hsl.y, hsl.z);
    }
  } else if (uAdjType == 2) {
    float origLum = dot(rgb, vec3(0.299, 0.587, 0.114));
    float wS = max(0.0, (1.070 - 0.7 * origLum) * (1.0 - origLum));
    float wH = max(0.0, (1.070 - 0.7 * (1.0 - origLum)) * origLum);
    float wM = max(0.0, 1.0 - abs(origLum - 0.5) * 2.0);
    vec3 delta = (uShadows * wS + uMidtones * wM + uHighlights * wH) * (1.2 / 255.0);
    adj = clamp(rgb + delta, 0.0, 1.0);
    if (uPreserveLum > 0.5) adj = withLuminosity(adj, origLum);
  } else if (uAdjType == 3) {
    float mx = max(max(rgb.r, rgb.g), rgb.b);
    float mn = min(min(rgb.r, rgb.g), rgb.b);
    float md = rgb.r + rgb.g + rgb.b - mx - mn;
    float gray = mx;
    if (mx != mn) {
      float pW = 0.0;
      float sW = 0.0;
      if (mx == rgb.r && mn == rgb.b) { pW = uBwWeights[0]; sW = uBwWeights[1]; }
      else if (mx == rgb.g && mn == rgb.b) { pW = uBwWeights[2]; sW = uBwWeights[1]; }
      else if (mx == rgb.g && mn == rgb.r) { pW = uBwWeights[2]; sW = uBwWeights[3]; }
      else if (mx == rgb.b && mn == rgb.r) { pW = uBwWeights[4]; sW = uBwWeights[3]; }
      else if (mx == rgb.b && mn == rgb.g) { pW = uBwWeights[4]; sW = uBwWeights[5]; }
      else { pW = uBwWeights[0]; sW = uBwWeights[5]; }
      gray = mn + (mx - md) * pW + (md - mn) * sW;
    }
    gray = clamp(gray, 0.0, 1.0);
    adj = uBwTintEnabled > 0.5
      ? mix(vec3(gray), vec3(gray) * uBwTintColor, uBwTintSat)
      : vec3(gray);
  } else if (uAdjType == 4) {
    float origLum = dot(rgb, vec3(0.299, 0.587, 0.114));
    adj = mix(rgb, rgb * uFilterColor, uFilterDensity);
    if (uPreserveLum > 0.5) adj = withLuminosity(adj, origLum);
  } else if (uAdjType == 5) {
    adj = 1.0 - rgb;
  } else if (uAdjType == 6) {
    float lum = dot(round(rgb * 255.0), vec3(299.0, 587.0, 114.0));
    adj = vec3(lum >= round(uThresholdVal * 255.0) * 1000.0 ? 1.0 : 0.0);
  }

  if (uBlendLinear > 0.5) {
    vec3 lRgb = srgbToLinear(rgb);
    vec3 lAdj = srgbToLinear(adj);
    vec3 lTarget = uBlendMode == 0 ? lAdj : applyBlendMode(lRgb, lAdj, uBlendMode);
    vec3 mixed = linearToSrgb(mix(lRgb, lTarget, effOpacity));
    outColor = vec4(mixed * dst.a, dst.a);
  } else if (uBlendMode == 0) {
    vec3 mixed = mix(rgb, adj, effOpacity);
    outColor = vec4(mixed * dst.a, dst.a);
  } else {
    vec3 blended = applyBlendMode(rgb, adj, uBlendMode);
    vec3 mixed = mix(rgb, blended, effOpacity);
    outColor = vec4(mixed * dst.a, dst.a);
  }
}`;

export const FILTER_MASK_BLEND_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uDstTex;
uniform sampler2D uSrcTex;
uniform vec4 uVisDocRect;
in vec2 vUv;
out vec4 outColor;
${MASK_SAMPLER_GLSL}
void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  vec4 base = texture(uDstTex, fboUv);
  vec4 filt = texture(uSrcTex, fboUv);
  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  float m = evalMaskAlpha(docPos);
  outColor = mix(base, filt, m);
}`;

export const FINAL_BLIT_FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler2D uTex;
uniform sampler3D uColorLutTex;
uniform int uLutMode; // 0: passthrough, 1: 3D LUT proof/display, 2: gamut warning
uniform float uLutSize;
uniform vec3 uGamutWarnColor;
uniform vec4 uUvWindow; // (offsetX, offsetY, scaleX, scaleY) mapping padded quad vUv -> [0..1] doc UV
uniform float uAaEnabled; // 1.0 when rotated for subpixel analytical border AA
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 docUv = vUv * uUvWindow.zw + uUvWindow.xy;
  float edgeCov = 1.0;
  vec2 sampleUv = docUv;
  if (uAaEnabled > 0.5) {
    vec2 fw = max(vec2(1e-5), fwidth(docUv));
    float covL = smoothstep(-fw.x * 0.75, fw.x * 0.75, docUv.x);
    float covR = 1.0 - smoothstep(1.0 - fw.x * 0.75, 1.0 + fw.x * 0.75, docUv.x);
    float covT = smoothstep(-fw.y * 0.75, fw.y * 0.75, docUv.y);
    float covB = 1.0 - smoothstep(1.0 - fw.y * 0.75, 1.0 + fw.y * 0.75, docUv.y);
    edgeCov = covL * covR * covT * covB;
    if (edgeCov <= 0.0005) {
      outColor = vec4(0.0);
      return;
    }
    vec2 texSize = max(vec2(1.0), vec2(textureSize(uTex, 0)));
    vec2 halfTex = 0.5 / texSize;
    sampleUv = clamp(docUv, halfTex, 1.0 - halfTex);
  }
  vec4 texel = texture(uTex, vec2(sampleUv.x, 1.0 - sampleUv.y));
  if (uLutMode == 0 || texel.a <= 0.0001) {
    outColor = texel * edgeCov;
    return;
  }
  vec3 rgb = clamp(texel.rgb / texel.a, 0.0, 1.0);
  float s = max(2.0, uLutSize);
  vec3 lutCoord = (rgb * (s - 1.0) + 0.5) / s;
  vec4 lut = texture(uColorLutTex, lutCoord);
  vec3 mapped = lut.rgb;
  if (uLutMode == 2 && lut.a > 0.5) {
    mapped = mix(mapped, uGamutWarnColor, 0.85);
  }
  float outA = texel.a * edgeCov;
  outColor = vec4(clamp(mapped, 0.0, 1.0) * outA, outA);
}`;

export const MASK_PREVIEW_FRAG = `#version 300 es
precision highp float;
uniform vec4 uVisDocRect;
in vec2 vUv;
out vec4 outColor;
${MASK_SAMPLER_GLSL}
void main() {
  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  float lum = uMaskEdgeFill;
  vec2 center = uMaskTransform.xy + uMaskTransform.zw * 0.5;
  vec2 d = docPos - center;
  if (abs(uMaskRotRad) > 0.0001) {
    float c = cos(-uMaskRotRad);
    float s = sin(-uMaskRotRad);
    d = vec2(d.x * c - d.y * s, d.x * s + d.y * c);
  }
  vec2 mUv = (d / max(vec2(1.0), uMaskTransform.zw)) + 0.5;
  if (mUv.x >= 0.0 && mUv.x <= 1.0 && mUv.y >= 0.0 && mUv.y <= 1.0) {
    vec4 m = texture(uMaskTex, uMaskPreprocessed > 0.5 ? vec2(mUv.x, 1.0 - mUv.y) : mUv);
    lum = uMaskSingleChannel > 0.5 ? m.r : dot(m.rgb, vec3(0.299, 0.587, 0.114));
  }
  outColor = vec4(vec3(lum), 1.0);
}`;

export const GRADIENT_FRAG_SHADER = `#version 300 es
precision highp float;
uniform sampler2D uGradLutTex;
uniform int uShape; // 0:linear, 1:radial, 2:angular, 3:reflected, 4:diamond, 5:star, 6:heart, 7:rectangular
uniform float uModeBands;
uniform float uBandCount;
uniform float uBandHardness;
uniform float uDithering;
uniform float uClipToShape;
uniform vec2 uGradCenter;
uniform vec2 uGradAxis;
uniform float uGradRadius;
uniform float uGradAspect;
uniform float uStarPoints;
uniform float uStarInnerRatio;
uniform float uRectCornerRatio;
in vec2 vDocPos;
out vec4 outColor;

float interleavedGradientNoise(vec2 p) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(p, magic.xy))) - 0.5;
}

float evalHeartNormalizedT(vec2 p) {
  float s = 0.62;
  float hx = abs(p.x) * s;
  float hy = -p.y * s + 0.58578644;
  float sd = 0.0;
  if (hy + hx > 1.0) {
    sd = length(vec2(hx - 0.25, hy - 0.75)) - 0.35355339;
  } else {
    float d1x = hx;
    float d1y = hy - 1.0;
    float m = max(hx + hy, 0.0) * 0.5;
    float d2x = hx - m;
    float d2y = hy - m;
    float dMin = sqrt(min(d1x * d1x + d1y * d1y, d2x * d2x + d2y * d2y));
    float sgn = (hx - hy >= 0.0) ? 1.0 : -1.0;
    sd = dMin * sgn;
  }
  return max(0.0, 1.0 + sd / 0.41421356);
}

float evalStarNormalizedT(vec2 p, float points, float innerRatio) {
  float r = length(p);
  if (r < 1e-6) return 0.0;
  float n = clamp(floor(points + 0.5), 3.0, 24.0);
  float ri = clamp(innerRatio, 0.15, 0.9);
  float sector = 6.28318530718 / n;
  float halfSec = sector * 0.5;
  float theta = atan(p.y, p.x) + 1.57079632679;
  float modTheta = mod(mod(theta, sector) + sector, sector);
  float alpha = abs(modTheta - halfSec);
  float sinH = sin(halfSec);
  float cosH = cos(halfSec);
  float denom = ri * sinH * cos(alpha) + (1.0 - ri * cosH) * sin(alpha);
  float rBoundary = (ri * sinH) / max(1e-5, denom);
  return r / max(1e-5, rBoundary);
}

float quantizeBandedT(float t, float bandCount, float bandHardness) {
  float n = clamp(floor(bandCount + 0.5), 2.0, 64.0);
  float c = clamp(t, 0.0, 1.0);
  if (c >= 1.0) return 1.0;
  float scaled = c * n;
  float idx = min(n - 1.0, floor(scaled));
  float frac = scaled - idx;
  float baseT = idx / (n - 1.0);
  float feather = clamp((1.0 - clamp(bandHardness, 0.0, 100.0) / 100.0) * 0.48, 0.0, 0.48);
  if (feather > 1e-4) {
    if (frac > 1.0 - feather && idx < n - 1.0) {
      float blend = smoothstep(1.0 - feather, 1.0 + feather, frac);
      return baseT + ((idx + 1.0) / (n - 1.0) - baseT) * blend;
    }
    if (frac < feather && idx > 0.0) {
      float blend = smoothstep(-feather, feather, frac);
      float prevT = (idx - 1.0) / (n - 1.0);
      return prevT + (baseT - prevT) * blend;
    }
  }
  return baseT;
}

void main() {
  vec2 d = vDocPos - uGradCenter;
  float lx = d.x * uGradAxis.x + d.y * uGradAxis.y;
  float ly = -d.x * uGradAxis.y + d.y * uGradAxis.x;

  float rx = max(1.0, uGradRadius);
  float ry = max(1.0, uGradRadius * uGradAspect);
  vec2 p = vec2(lx / rx, ly / ry);

  float rawT = 0.0;
  float clipMetric = 0.0;

  if (uShape == 0) {
    rawT = lx / rx;
    if (uClipToShape > 0.5) {
      if (rawT < 0.0) clipMetric = 1.0 + (-rawT) * rx * 0.5;
      else if (rawT > 1.0) clipMetric = 1.0 + (rawT - 1.0) * rx * 0.5;
      else clipMetric = 0.0;
    }
  } else if (uShape == 3) {
    rawT = abs(lx) / rx;
    clipMetric = rawT;
  } else if (uShape == 1) {
    rawT = length(p);
    clipMetric = rawT;
  } else if (uShape == 2) {
    float a = atan(p.y, p.x);
    rawT = fract(a / 6.28318530718);
    clipMetric = length(p);
  } else if (uShape == 4) {
    rawT = abs(p.x) + abs(p.y);
    clipMetric = rawT;
  } else if (uShape == 5) {
    rawT = evalStarNormalizedT(p, uStarPoints, uStarInnerRatio);
    clipMetric = rawT;
  } else if (uShape == 6) {
    rawT = evalHeartNormalizedT(p);
    clipMetric = rawT;
  } else {
    float minHalf = max(1.0, min(rx, ry));
    float rCorner = clamp(uRectCornerRatio, 0.0, 1.0) * minHalf;
    float qx = abs(lx) - (rx - rCorner);
    float qy = abs(ly) - (ry - rCorner);
    float sd = length(max(vec2(qx, qy), vec2(0.0))) + min(max(qx, qy), 0.0) - rCorner;
    rawT = max(0.0, 1.0 + sd / minHalf);
    clipMetric = rawT;
  }

  float shapeAlpha = 1.0;
  if (uClipToShape > 0.5) {
    float aa = 1.25 / max(4.0, min(rx, ry));
    shapeAlpha = 1.0 - smoothstep(1.0 - aa, 1.0 + aa, clipMetric);
  }
  if (shapeAlpha <= 0.001) {
    outColor = vec4(0.0);
    return;
  }

  float t = clamp(rawT, 0.0, 1.0);
  float mappedT = uModeBands > 0.5 ? quantizeBandedT(t, uBandCount, uBandHardness) : t;
  float ign = (uModeBands < 0.5 && uDithering > 0.5) ? interleavedGradientNoise(vDocPos) : 0.0;
  float lutPos = clamp(mappedT * 255.0 + ign * 1.15, 0.0, 255.0);
  vec4 gradRgba = texture(uGradLutTex, vec2((lutPos + 0.5) / 256.0, 0.5));
  vec3 rgb = clamp(gradRgba.rgb + vec3(ign * (0.85 / 255.0)), 0.0, 1.0);
  float outA = clamp(gradRgba.a * shapeAlpha, 0.0, 1.0);
  outColor = vec4(rgb * outA, outA);
}`;

export function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type);
  if (!s) throw new Error('Failed to create shader');
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(s);
    gl.deleteShader(s);
    throw new Error(`Shader compile error: ${log}`);
  }
  return s;
}

export function linkProgram(gl: WebGL2RenderingContext, vsSrc: string, fsSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
  const p = gl.createProgram();
  if (!p) throw new Error('Failed to create program');
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(p);
    gl.deleteProgram(p);
    throw new Error(`Program link error: ${log}`);
  }
  return p;
}

const programUniformCache = new WeakMap<WebGLProgram, Map<string, WebGLUniformLocation | null>>();

export function getUniformLoc(
  gl: WebGL2RenderingContext,
  prog: WebGLProgram,
  name: string
): WebGLUniformLocation | null {
  let map = programUniformCache.get(prog);
  if (!map) {
    map = new Map();
    programUniformCache.set(prog, map);
  }
  let loc = map.get(name);
  if (loc === undefined) {
    loc = gl.getUniformLocation(prog, name);
    map.set(name, loc);
  }
  return loc;
}

export const MASK_SMOOTH_RAMP_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  float v = texture(uTex, fboUv).r * 255.0;
  float r = clamp((v - 112.0) / 32.0, 0.0, 1.0);
  outColor = vec4(r, r, r, 1.0);
}`;

const JFA_COORD_GLSL = `
vec4 encodeCoord12(ivec2 p) {
  int r = p.x & 255;
  int g = p.y & 255;
  int b = ((p.x >> 8) & 15) | (((p.y >> 8) & 15) << 4);
  return vec4(float(r) / 255.0, float(g) / 255.0, float(b) / 255.0, 1.0);
}
ivec2 decodeCoord12(vec4 c) {
  int r = int(round(c.r * 255.0));
  int g = int(round(c.g * 255.0));
  int b = int(round(c.b * 255.0));
  return ivec2(r | ((b & 15) << 8), g | (((b >> 4) & 15) << 8));
}
`;

export const JFA_SEED_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uMaskTex;
uniform float uModeExpand;
uniform float uEdgeFill;
uniform ivec2 uSize;
out vec4 outColor;
${JFA_COORD_GLSL}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float v = texelFetch(uMaskTex, p, 0).r * 255.0;
  bool isSeed = false;
  if (uModeExpand > 0.5) {
    isSeed = v >= 127.5;
  } else {
    bool onEdge = (uEdgeFill < 0.5) && (p.x == 0 || p.y == 0 || p.x == uSize.x - 1 || p.y == uSize.y - 1);
    isSeed = (v < 127.5) || (onEdge && v < 254.5);
  }
  outColor = isSeed ? encodeCoord12(p) : vec4(0.0);
}`;

export const JFA_STEP_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uSeedTex;
uniform int uStep;
uniform ivec2 uSize;
out vec4 outColor;
${JFA_COORD_GLSL}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec4 best = texelFetch(uSeedTex, p, 0);
  float bestD2 = 1e20;
  if (best.a > 0.5) {
    ivec2 d0 = decodeCoord12(best) - p;
    bestD2 = float(d0.x * d0.x + d0.y * d0.y);
  }
  for (int dy = -1; dy <= 1; dy++) {
    for (int dx = -1; dx <= 1; dx++) {
      if (dx == 0 && dy == 0) continue;
      ivec2 q = p + ivec2(dx * uStep, dy * uStep);
      if (q.x < 0 || q.y < 0 || q.x >= uSize.x || q.y >= uSize.y) continue;
      vec4 cand = texelFetch(uSeedTex, q, 0);
      if (cand.a > 0.5) {
        ivec2 d = decodeCoord12(cand) - p;
        float d2 = float(d.x * d.x + d.y * d.y);
        if (d2 < bestD2) {
          bestD2 = d2;
          best = cand;
        }
      }
    }
  }
  outColor = best;
}`;

export const JFA_RESOLVE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uOrigMaskTex;
uniform sampler2D uSeedTex;
uniform float uModeExpand;
uniform float uRadius;
out vec4 outColor;
${JFA_COORD_GLSL}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  float orig = texelFetch(uOrigMaskTex, p, 0).r;
  vec4 seed = texelFetch(uSeedTex, p, 0);
  if (seed.a < 0.5) {
    outColor = vec4(orig, orig, orig, 1.0);
    return;
  }
  ivec2 sp = decodeCoord12(seed);
  float dist = length(vec2(sp - p));
  float innerR = max(0.0, uRadius - 0.5);
  float outerR = uRadius + 0.5;
  float outV = orig;
  if (uModeExpand > 0.5) {
    if (orig >= 0.998 || dist <= innerR) {
      outV = 1.0;
    } else if (dist < outerR) {
      float aa = 1.0 - (dist - innerR) / (outerR - innerR);
      outV = max(orig, aa);
    }
  } else {
    if (orig <= 0.002 || dist <= innerR) {
      outV = 0.0;
    } else if (dist < outerR) {
      float keep = ((dist - innerR) / (outerR - innerR)) * orig;
      outV = min(orig, keep);
    }
  }
  outColor = vec4(outV, outV, outV, 1.0);
}`;

export function packJfaCoord12(x: number, y: number): [number, number, number, number] {
  const ix = Math.max(0, Math.min(4095, x | 0));
  const iy = Math.max(0, Math.min(4095, y | 0));
  const r = ix & 255;
  const g = iy & 255;
  const b = ((ix >> 8) & 15) | (((iy >> 8) & 15) << 4);
  return [r, g, b, 255];
}

export function unpackJfaCoord12(rgba: readonly [number, number, number, number]): [number, number] {
  const r = rgba[0] & 255;
  const g = rgba[1] & 255;
  const b = rgba[2] & 255;
  return [r | ((b & 15) << 8), g | (((b >> 4) & 15) << 8)];
}

export function computeJfaStepsForRadius(radiusPx: number): number[] {
  const target = Math.max(1, Math.ceil(Math.abs(radiusPx) + 1));
  let step = 1;
  while (step < target) step <<= 1;
  const steps: number[] = [];
  for (let s = step; s >= 1; s >>= 1) {
    steps.push(s);
  }
  steps.push(1); // JFA+1 refinement pass
  return steps;
}

export const STYLE_ALPHA_SHIFT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uSrcTex;
uniform vec2 uShiftUv; // (-offsetX / w, +offsetY / h) in FBO texture UV space
uniform float uInvert; // 0.0 = src.a, 1.0 = 1.0 - src.a (for inner glow / inward SDF)
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y) + uShiftUv;
  float a = 0.0;
  if (fboUv.x >= 0.0 && fboUv.x <= 1.0 && fboUv.y >= 0.0 && fboUv.y <= 1.0) {
    a = clamp(texture(uSrcTex, fboUv).a, 0.0, 1.0);
  }
  float v = uInvert > 0.5 ? (1.0 - a) : a;
  outColor = vec4(v, v, v, 1.0);
}`;

export const STYLE_SDF_COVERAGE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uAlphaTex; // .r = source alpha 0..1
uniform sampler2D uSeedOutTex; // nearest foreground pixel (a >= 0.5)
uniform sampler2D uSeedInTex; // nearest background pixel (a < 0.5)
uniform int uMode; // 0=outside stroke, 1=center stroke, 2=inside stroke, 3=dilate silhouette (spread)
uniform float uRadius; // stroke width or dilation radius in FBO pixels
${BLEND_FUNCTIONS_GLSL}
uniform vec4 uSurfaceColor[4];
uniform vec4 uSurfaceAxis[4]; // direction, size and distance in document pixels
uniform ivec4 uSurfaceModes;
uniform vec3 uEndColor;
uniform vec2 uOrigin;
uniform float uChoke;
uniform vec3 uContour; // depth, double bevel, double satin
float peak(float t) { return exp(-t*t); }
float wave(float t) {
  return cos(3.14159265 * (uContour.z > 0.5 ? 4.0 : 2.0) * clamp(t, 0.0, 1.0));
}
vec3 paint(vec3 base, vec3 color, int index, float strength) {
  return mix(base, applyBlendMode(base, color, uSurfaceModes[index]),
    clamp(strength, 0.0, 1.0) * uSurfaceColor[index].a);
}
ivec2 decodeCoord12(vec4 c);
// Sample the distance field at the displaced point. Projecting the nearest
// seed normal instead produces a discontinuity along the medial axis.
float edgeDistance(ivec2 p) {
  p = clamp(p, ivec2(0), textureSize(uSeedInTex, 0) - 1);
  vec4 seed = texelFetch(uSeedInTex, p, 0);
  if (seed.a < 0.5) return 65536.0;
  return max(0.0, length(vec2(decodeCoord12(seed) - p)) - 0.5);
}
float shiftedDistance(ivec2 p, vec2 shift) {
  vec2 v = shift * vec2(uRadius, -uRadius);
  ivec2 a = p + ivec2(floor(v));
  vec2 f = fract(v);
  return mix(mix(edgeDistance(a), edgeDistance(a + ivec2(1,0)), f.x),
             mix(edgeDistance(a + ivec2(0,1)), edgeDistance(a + ivec2(1)), f.x), f.y) / uRadius;
}
vec4 shadeSurface(ivec2 pixel) {
  vec4 src = texelFetch(uAlphaTex, pixel, 0);
  if (src.a < 0.0001) return src;
  vec3 base = src.rgb / src.a;
  vec2 pos = uOrigin + vec2(gl_FragCoord.x, float(textureSize(uAlphaTex, 0).y) - gl_FragCoord.y) / uRadius;
  vec4 g = uSurfaceAxis[0];
  float phase = (dot(pos, g.xy) + g.w) / g.z;
  float f = 0.5 + 0.5 * cos(6.28318531 * phase);
  base = paint(base, mix(uSurfaceColor[0].rgb, uEndColor, f*f), 0, 1.0);
  vec4 s = uSurfaceAxis[1], t = uSurfaceAxis[2], b = uSurfaceAxis[3];
  if (uSurfaceColor[1].a > 0.0) {
    float d = shiftedDistance(pixel, s.xy * s.w);
    base = paint(base, uSurfaceColor[1].rgb, 1, (1.0 - d / s.z) / max(0.001, 1.0 - uChoke));
  }
  if (uSurfaceColor[2].a > 0.0) {
    float a = shiftedDistance(pixel, t.xy * t.w);
    float c = shiftedDistance(pixel, -t.xy * t.w);
    base = paint(base, uSurfaceColor[2].rgb, 2, abs(wave(a/t.z) - wave(c/t.z)) * 0.5);
  }
  if (uSurfaceColor[3].a > 0.0) {
    float d = edgeDistance(pixel);
    if (d < b.z * uRadius + 2.0) {
      // Smooth the profile and differentiate over a wider footprint on large bevels.
      int r = int(clamp(round(b.z * uRadius / 8.0), 1.0, 5.0));
      ivec2 x = ivec2(r,0), y = ivec2(0,r);
      float left = edgeDistance(pixel-x), right = edgeDistance(pixel+x);
      float up = edgeDistance(pixel+y), down = edgeDistance(pixel-y);
      vec2 n = vec2(left-right, up-down);
      float l = dot(n / max(float(r), length(n)), b.xy) * 0.5 + 0.5;
      float q = (4.0*d + left + right + up + down) / (8.0 * b.z * uRadius);
      float reflection = 0.18 + 0.92 * sqrt(max(base.r, max(base.g, base.b)));
      float shine = peak((q - 0.18) / 0.145) * (0.25 + l)
        + uContour.y * peak((q - 0.78) / 0.12) * (1.25 - l);
      base = paint(base, vec3(0.0), 3, uContour.x * peak((q - 0.5) / 0.21) * 0.8);
      base = paint(base, uSurfaceColor[3].rgb, 3, uContour.x * shine * reflection * (1.0 - smoothstep(0.88, 1.0, q)));
    }
  }
  return vec4(base * src.a, src.a);
}
in vec2 vUv;
out vec4 outColor;
${JFA_COORD_GLSL}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  if (uMode == 4) { outColor = shadeSurface(p); return; }
  float srcA = clamp(texelFetch(uAlphaTex, p, 0).r, 0.0, 1.0);
  float cov = 0.0;

  if (uMode == 3) {
    // Dilated silhouette for spread: inside or within uRadius of foreground
    if (srcA >= 0.5) {
      cov = srcA;
    } else {
      vec4 seed = texelFetch(uSeedOutTex, p, 0);
      if (seed.a > 0.5) {
        float dist = length(vec2(decodeCoord12(seed) - p));
        cov = clamp(1.0 - smoothstep(max(0.0, uRadius - 0.5), uRadius + 0.5, dist), 0.0, 1.0);
      }
    }
  } else if (uMode == 0) {
    // Outside stroke
    vec4 seedOut = texelFetch(uSeedOutTex, p, 0);
    if (seedOut.a > 0.5) {
      float dist = length(vec2(decodeCoord12(seedOut) - p));
      float outerCov = 1.0 - smoothstep(max(0.0, uRadius - 0.75), uRadius + 0.75, dist);
      cov = clamp(outerCov * (1.0 - srcA), 0.0, 1.0);
    }
  } else if (uMode == 2) {
    // Inside stroke
    vec4 seedIn = texelFetch(uSeedInTex, p, 0);
    if (seedIn.a > 0.5) {
      float dist = length(vec2(decodeCoord12(seedIn) - p));
      float innerCov = 1.0 - smoothstep(max(0.0, uRadius - 0.75), uRadius + 0.75, dist);
      cov = clamp(innerCov * srcA, 0.0, 1.0);
    }
  } else {
    // Center stroke (half outside, half inside)
    float halfR = uRadius * 0.5;
    float outCov = 0.0;
    float inCov = 0.0;
    vec4 seedOut = texelFetch(uSeedOutTex, p, 0);
    if (seedOut.a > 0.5) {
      float distOut = length(vec2(decodeCoord12(seedOut) - p));
      outCov = 1.0 - smoothstep(max(0.0, halfR - 0.75), halfR + 0.75, distOut);
    }
    vec4 seedIn = texelFetch(uSeedInTex, p, 0);
    if (seedIn.a > 0.5) {
      float distIn = length(vec2(decodeCoord12(seedIn) - p));
      inCov = 1.0 - smoothstep(max(0.0, halfR - 0.75), halfR + 0.75, distIn);
    }
    cov = clamp(max(outCov * (1.0 - srcA), inCov * srcA), 0.0, 1.0);
  }

  outColor = vec4(cov, cov, cov, 1.0);
}`;

export const STYLE_TINT_MASK_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uEffectTex; // .r = effect mask 0..1
uniform sampler2D uSrcTex; // premultiplied source FBO
uniform vec3 uColor;
uniform float uOpacity;
uniform float uClipToSrc; // 1.0 = mask by uSrcTex.a (Inner Glow)
uniform float uSpreadGain; // 1.0 .. 2.5 boost for spread core density
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  float eff = clamp(texture(uEffectTex, fboUv).r * uSpreadGain, 0.0, 1.0);
  if (uClipToSrc > 0.5) {
    float srcA = clamp(texture(uSrcTex, fboUv).a, 0.0, 1.0);
    eff *= srcA;
  }
  float a = clamp(eff * uOpacity, 0.0, 1.0);
  outColor = vec4(uColor * a, a);
}`;

export const CLIP_UNPREMULT_BASE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uBaseMaskTex; // premultiplied base silhouette FBO
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  vec4 b = texture(uBaseMaskTex, fboUv);
  if (b.a <= 0.002) {
    outColor = vec4(0.0);
    return;
  }
  vec3 straightRgb = clamp(b.rgb / b.a, 0.0, 1.0);
  outColor = vec4(straightRgb, 1.0);
}`;

export const CLIP_APPLY_ALPHA_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uContentTex; // premultiplied clipped stack FBO
uniform sampler2D uBaseMaskTex; // .a = base alpha 0..1
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  vec4 c = texture(uContentTex, fboUv);
  float baseA = clamp(texture(uBaseMaskTex, fboUv).a, 0.0, 1.0);
  outColor = c * baseA;
}`;

export const PERSPECTIVE_BLIT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex; // premultiplied upright source FBO [0..1]x[0..1]
uniform mat3 uInvHomography; // maps docPos (x, y, 1) -> source UV homogeneous coords
in vec2 vDocPos;
out vec4 outColor;
void main() {
  vec3 p = uInvHomography * vec3(vDocPos, 1.0);
  if (abs(p.z) < 1e-6) {
    outColor = vec4(0.0);
    return;
  }
  vec2 uv = p.xy / p.z;
  vec2 fw = max(vec2(0.0002), fwidth(uv));
  float edgeX = smoothstep(-fw.x * 0.6, fw.x * 0.6, uv.x) * (1.0 - smoothstep(1.0 - fw.x * 0.6, 1.0 + fw.x * 0.6, uv.x));
  float edgeY = smoothstep(-fw.y * 0.6, fw.y * 0.6, uv.y) * (1.0 - smoothstep(1.0 - fw.y * 0.6, 1.0 + fw.y * 0.6, uv.y));
  float edgeCov = edgeX * edgeY;
  if (edgeCov <= 0.0001) {
    outColor = vec4(0.0);
    return;
  }
  vec2 fboUv = vec2(clamp(uv.x, 0.0, 1.0), 1.0 - clamp(uv.y, 0.0, 1.0));
  outColor = texture(uTex, fboUv) * edgeCov;
}`;
