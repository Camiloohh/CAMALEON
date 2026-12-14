/**
 * WebGL2 GLSL ES 3.00 fragment shaders for Stage 2 Technical & PBR Maps:
 * - Height Map (channel extraction, bilateral/smoothing, levels, contrast, relief preview)
 * - Normal Map (Scharr tangent-space normal generation + OpenGL/DirectX + movable 3D light preview)
 * - Roughness Map (local gradient variance + target mean + Roughness/Glossiness + specular light preview)
 * - Ambient Occlusion (2D HBAO horizon ray-marching)
 * - Curvature Map (2nd-derivative height Laplacian & normal divergence)
 * - Seamless Texture (cyclic frequency seam repair + luminance equalization + 3x3 tiling & seam guides)
 * - Channel Packing (exact linear R/G/B/A routing across textures + single-channel inspector)
 */

const EDGE_SAMPLE_GLSL = `
vec2 resolveUv(vec2 uv, int edgeMode) {
  if (edgeMode == 2) {
    return fract(uv);
  }
  if (edgeMode == 1) {
    vec2 m = abs(mod(uv, 2.0));
    return clamp(mix(m, 2.0 - m, step(1.0, m)), 0.0, 1.0);
  }
  return clamp(uv, 0.0, 1.0);
}

float extractScalarAt(sampler2D tex, vec2 uv, int edgeMode, int channelMode) {
  vec4 c = texture(tex, resolveUv(uv, edgeMode));
  vec3 s = c.a > 0.0001 ? clamp(c.rgb / c.a, 0.0, 1.0) : vec3(0.0);
  if (channelMode == 1) return s.r;
  if (channelMode == 2) return s.g;
  if (channelMode == 3) return s.b;
  if (channelMode == 4) return c.a;
  return dot(s, vec3(0.2126, 0.7152, 0.0722));
}
`;

export const FILTER_PBR_HEIGHT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uBlurTex;
uniform sampler2D uCurveLutTex; // 256x1 scalar curve LUT
uniform vec2 uTexelSize;
uniform int uSourceChannel; // 0=lum, 1=r, 2=g, 3=b, 4=alpha
uniform float uMinLevel;
uniform float uMaxLevel;
uniform float uContrast; // -1..1.5
uniform float uDetailPres; // 0..1
uniform float uMicroDetail; // 0..1
uniform float uHasSmooth; // 0 or 1
uniform float uInvert; // 0 or 1
uniform float uReliefPreview; // 0 or 1
uniform vec2 uLightAngles; // azimuthRad, elevationRad
in vec2 vUv;
out vec4 outColor;
${EDGE_SAMPLE_GLSL}

float evalHeightAt(vec2 uv) {
  float raw = extractScalarAt(uTex, uv, 0, uSourceChannel);
  float base = raw;
  if (uHasSmooth > 0.5) {
    float blurred = extractScalarAt(uBlurTex, uv, 0, uSourceChannel);
    base = clamp(blurred + (raw - blurred) * uDetailPres, 0.0, 1.0);
  }
  if (uMicroDetail > 0.01) {
    float mAvg = (
      extractScalarAt(uTex, uv + vec2(uTexelSize.x, 0.0), 0, uSourceChannel) +
      extractScalarAt(uTex, uv - vec2(uTexelSize.x, 0.0), 0, uSourceChannel) +
      extractScalarAt(uTex, uv + vec2(0.0, uTexelSize.y), 0, uSourceChannel) +
      extractScalarAt(uTex, uv - vec2(0.0, uTexelSize.y), 0, uSourceChannel)
    ) * 0.25;
    base = clamp(base + (base - mAvg) * uMicroDetail * 1.6, 0.0, 1.0);
  }
  float span = max(0.01, uMaxLevel - uMinLevel);
  float v = clamp((base - uMinLevel) / span, 0.0, 1.0);
  float cf = pow(max(0.05, 1.0 + uContrast), 1.6);
  v = clamp((v - 0.5) * cf + 0.5, 0.0, 1.0);
  v = texture(uCurveLutTex, vec2(v, 0.5)).r;
  if (uInvert > 0.5) v = 1.0 - v;
  return v;
}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  float h = evalHeightAt(fboUv);
  if (uReliefPreview > 0.5) {
    float hx = evalHeightAt(fboUv + vec2(uTexelSize.x, 0.0)) - evalHeightAt(fboUv - vec2(uTexelSize.x, 0.0));
    float hy = evalHeightAt(fboUv - vec2(0.0, uTexelSize.y)) - evalHeightAt(fboUv + vec2(0.0, uTexelSize.y));
    vec3 n = normalize(vec3(-hx * 4.5, hy * 4.5, 1.0));
    float el = clamp(uLightAngles.y, 0.08, 1.55);
    vec3 lDir = normalize(vec3(cos(el) * cos(uLightAngles.x), cos(el) * sin(uLightAngles.x), sin(el)));
    float diff = max(0.0, dot(n, lDir));
    float lit = clamp(0.18 + diff * 0.82 * (0.55 + 0.45 * h), 0.0, 1.0);
    outColor = vec4(vec3(lit), 1.0);
    return;
  }
  outColor = vec4(vec3(h), 1.0);
}`;

export const FILTER_PBR_NORMAL_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uCoarseTex;
uniform vec2 uTexelSize;
uniform float uSampleRadius;
uniform float uStrength;
uniform vec2 uScaleXY;
uniform float uDetailLevel; // 0..1
uniform float uSignX; // -1 or 1
uniform float uSignY; // -1 or 1 (combines invertY & OpenGL/DirectX)
uniform float uConvYFlip; // 1 for opengl, -1 for directx (used in light preview)
uniform float uNormalize; // 0 or 1
uniform int uEdgeMode; // 0=clamp, 1=mirror, 2=repeat
uniform float uLightPreview; // 0 or 1
uniform vec3 uLightParams; // azRad, elRad, intensity
in vec2 vUv;
out vec4 outColor;
${EDGE_SAMPLE_GLSL}

float sampleHeightBlend(vec2 uv) {
  float fine = extractScalarAt(uTex, uv, uEdgeMode, 0);
  if (uDetailLevel >= 0.99) return fine;
  float coarse = extractScalarAt(uCoarseTex, uv, uEdgeMode, 0);
  return mix(coarse, fine, uDetailLevel);
}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  vec2 off = uTexelSize * max(1.0, uSampleRadius);

  // Remember fboUv.y=1 is top of screen and fboUv.y=0 is bottom of screen!
  float tl = sampleHeightBlend(fboUv + vec2(-off.x, off.y));
  float t0 = sampleHeightBlend(fboUv + vec2(0.0, off.y));
  float tr = sampleHeightBlend(fboUv + vec2(off.x, off.y));
  float ml = sampleHeightBlend(fboUv + vec2(-off.x, 0.0));
  float mr = sampleHeightBlend(fboUv + vec2(off.x, 0.0));
  float bl = sampleHeightBlend(fboUv + vec2(-off.x, -off.y));
  float b0 = sampleHeightBlend(fboUv + vec2(0.0, -off.y));
  float br = sampleHeightBlend(fboUv + vec2(off.x, -off.y));

  float invSpan = 1.0 / (2.0 * max(1.0, uSampleRadius));
  float dhdx = ((3.0 * tr + 10.0 * mr + 3.0 * br) - (3.0 * tl + 10.0 * ml + 3.0 * bl)) * (1.0 / 16.0) * invSpan * 2.0;
  // Screen +Y down corresponds to decreasing fboUv.y
  float dhdy = ((3.0 * bl + 10.0 * b0 + 3.0 * br) - (3.0 * tl + 10.0 * t0 + 3.0 * tr)) * (1.0 / 16.0) * invSpan * 2.0;

  vec3 n = vec3(-dhdx * uStrength * uScaleXY.x * uSignX, dhdy * uStrength * uScaleXY.y * uSignY, 1.0);
  if (uNormalize > 0.5) {
    n = normalize(n);
  } else {
    n.xy = clamp(n.xy, -1.0, 1.0);
  }

  if (uLightPreview > 0.5) {
    vec3 ln = normalize(vec3(n.x, n.y * uConvYFlip, n.z));
    float el = clamp(uLightParams.y, 0.08, 1.55);
    vec3 lDir = normalize(vec3(cos(el) * cos(uLightParams.x), cos(el) * sin(uLightParams.x), sin(el)));
    vec3 hDir = normalize(lDir + vec3(0.0, 0.0, 1.0));
    float ndotl = max(0.0, dot(ln, lDir));
    float ndoth = max(0.0, dot(ln, hDir));
    float spec = pow(ndoth, 28.0) * 0.45 * uLightParams.z;
    float diff = (0.15 + 0.85 * ndotl * uLightParams.z) * 0.72;
    outColor = vec4(clamp(vec3(diff + spec, diff + spec, diff + spec * 1.04), 0.0, 1.0), 1.0);
    return;
  }

  outColor = vec4(n * 0.5 + 0.5, 1.0);
}`;

export const FILTER_PBR_ROUGHNESS_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uVarBlurTex;
uniform vec2 uTexelSize;
uniform float uBaseRoughness; // 0..1
uniform float uDetailStrength; // 0..1
uniform float uVarianceWeight; // 0..1
uniform float uContrast; // -1..1.5
uniform float uMinLevel;
uniform float uMaxLevel;
uniform float uInvert;
uniform float uGlossiness; // 1 if glossiness, 0 if roughness
uniform float uSpecPreview; // 0 or 1
uniform vec2 uLightAngles;
in vec2 vUv;
out vec4 outColor;
${EDGE_SAMPLE_GLSL}

float evalRoughAt(vec2 uv) {
  float h = extractScalarAt(uTex, uv, 0, 0);
  float hBlur = extractScalarAt(uVarBlurTex, uv, 0, 0);
  float gx = extractScalarAt(uTex, uv + vec2(uTexelSize.x, 0.0), 0, 0) - extractScalarAt(uTex, uv - vec2(uTexelSize.x, 0.0), 0, 0);
  float gy = extractScalarAt(uTex, uv + vec2(0.0, uTexelSize.y), 0, 0) - extractScalarAt(uTex, uv - vec2(0.0, uTexelSize.y), 0, 0);
  float localVar = clamp(length(vec2(gx, gy)) * 1.8 + abs(h - hBlur) * 2.6, 0.0, 1.0);
  float lumOffset = (h - 0.5) * 0.55;
  float micro = localVar * uDetailStrength * 1.45;
  float r = clamp(uBaseRoughness + lumOffset * (1.0 - uVarianceWeight * 0.5) + (micro - 0.18) * uVarianceWeight * 0.85, 0.0, 1.0);
  float cf = pow(max(0.05, 1.0 + uContrast), 1.45);
  r = clamp((r - 0.5) * cf + 0.5, 0.0, 1.0);
  r = clamp(uMinLevel + r * max(0.01, uMaxLevel - uMinLevel), 0.0, 1.0);
  if (uInvert > 0.5) r = 1.0 - r;
  if (uGlossiness > 0.5) r = 1.0 - r;
  return r;
}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  float val = evalRoughAt(fboUv);
  if (uSpecPreview > 0.5) {
    float hx = (extractScalarAt(uTex, fboUv + vec2(uTexelSize.x, 0.0), 0, 0) - extractScalarAt(uTex, fboUv - vec2(uTexelSize.x, 0.0), 0, 0)) * 2.5;
    float hy = (extractScalarAt(uTex, fboUv - vec2(0.0, uTexelSize.y), 0, 0) - extractScalarAt(uTex, fboUv + vec2(0.0, uTexelSize.y), 0, 0)) * 2.5;
    vec3 n = normalize(vec3(-hx, -hy, 1.0));
    float el = clamp(uLightAngles.y, 0.08, 1.55);
    vec3 lDir = normalize(vec3(cos(el) * cos(uLightAngles.x), cos(el) * sin(uLightAngles.x), sin(el)));
    vec3 hDir = normalize(lDir + vec3(0.0, 0.0, 1.0));
    float rough = clamp(uGlossiness > 0.5 ? 1.0 - val : val, 0.05, 1.0);
    float shininess = pow(2.0, (1.0 - rough) * 8.0 + 1.0);
    float ndotl = max(0.0, dot(n, lDir));
    float ndoth = max(0.0, dot(n, hDir));
    float spec = pow(ndoth, shininess) * (1.2 - rough * 0.95);
    float diff = (0.14 + 0.42 * ndotl) * (0.55 + 0.45 * rough);
    outColor = vec4(vec3(clamp(diff + spec * 0.85, 0.0, 1.0)), 1.0);
    return;
  }
  outColor = vec4(vec3(val), 1.0);
}`;

export const FILTER_PBR_AO_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexelSize;
uniform float uRadiusPx;
uniform float uIntensity;
uniform float uBias;
uniform float uContrast;
uniform float uFalloff;
uniform int uDirs;
uniform int uSteps;
uniform int uEdgeMode;
uniform float uInvert;
in vec2 vUv;
out vec4 outColor;
${EDGE_SAMPLE_GLSL}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  float centerH = extractScalarAt(uTex, fboUv, uEdgeMode, 0);
  float stepLen = max(1.0, uRadiusPx) / float(max(1, uSteps));
  float totalOcc = 0.0;

  for (int d = 0; d < 16; d++) {
    if (d >= uDirs) break;
    float theta = (float(d) / float(uDirs)) * 6.28318530718;
    vec2 dir = vec2(cos(theta), sin(theta)) * uTexelSize;
    float maxHorizon = 0.0;
    for (int s = 1; s <= 12; s++) {
      if (s > uSteps) break;
      float distPx = float(s) * stepLen;
      float sh = extractScalarAt(uTex, fboUv + dir * distPx, uEdgeMode, 0);
      float dh = (sh - centerH) - uBias * 0.12;
      if (dh > 0.0) {
        float normDist = distPx / max(1.0, uRadiusPx);
        float wFall = pow(max(0.0, 1.0 - normDist), uFalloff);
        float angleOcc = (dh * 14.0) / max(1.0, distPx * 0.35 + dh * 14.0);
        maxHorizon = max(maxHorizon, angleOcc * wFall);
      }
    }
    totalOcc += maxHorizon;
  }

  float ao = 1.0 - (totalOcc / float(max(1, uDirs))) * uIntensity;
  ao = clamp((ao - 0.5) * uContrast + 0.5, 0.0, 1.0);
  if (uInvert > 0.5) ao = 1.0 - ao;
  outColor = vec4(vec3(ao), 1.0);
}`;

export const FILTER_PBR_CURVATURE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexelSize;
uniform float uRadiusPx;
uniform float uIntensity;
uniform float uDetailWeight; // 0..1
uniform float uContrast;
uniform int uEdgeMode;
uniform int uOutputMode; // 0=concave-convex, 1=convex, 2=concave, 3=dual-channel
uniform int uSourceMode; // 0=height-laplacian, 1=normal-divergence
uniform float uInvert;
in vec2 vUv;
out vec4 outColor;
${EDGE_SAMPLE_GLSL}

float evalCurv(vec2 uv, float rPx) {
  vec2 stepUv = uTexelSize * max(1.0, rPx);
  if (uSourceMode == 1) {
    vec3 nL = texture(uTex, resolveUv(uv - vec2(stepUv.x, 0.0), uEdgeMode)).rgb * 2.0 - 1.0;
    vec3 nR = texture(uTex, resolveUv(uv + vec2(stepUv.x, 0.0), uEdgeMode)).rgb * 2.0 - 1.0;
    vec3 nU = texture(uTex, resolveUv(uv + vec2(0.0, stepUv.y), uEdgeMode)).rgb * 2.0 - 1.0;
    vec3 nD = texture(uTex, resolveUv(uv - vec2(0.0, stepUv.y), uEdgeMode)).rgb * 2.0 - 1.0;
    return ((nR.x - nL.x) + (nU.y - nD.y)) * 0.5;
  }
  float c = extractScalarAt(uTex, uv, uEdgeMode, 0);
  float l = extractScalarAt(uTex, uv - vec2(stepUv.x, 0.0), uEdgeMode, 0);
  float r = extractScalarAt(uTex, uv + vec2(stepUv.x, 0.0), uEdgeMode, 0);
  float u = extractScalarAt(uTex, uv + vec2(0.0, stepUv.y), uEdgeMode, 0);
  float d = extractScalarAt(uTex, uv - vec2(0.0, stepUv.y), uEdgeMode, 0);
  return c - 0.25 * (l + r + u + d);
}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  float fine = evalCurv(fboUv, max(1.0, uRadiusPx * 0.5));
  float broad = evalCurv(fboUv, max(1.5, uRadiusPx));
  float signedCurv = mix(broad, fine, uDetailWeight) * uIntensity * 2.2;
  if (uInvert > 0.5) signedCurv = -signedCurv;

  if (uOutputMode == 3) {
    float conv = clamp(signedCurv * uContrast, 0.0, 1.0);
    float conc = clamp(-signedCurv * uContrast, 0.0, 1.0);
    outColor = vec4(conv, conc, 0.0, 1.0);
    return;
  }

  float v = 0.5;
  if (uOutputMode == 1) {
    v = clamp(signedCurv * uContrast, 0.0, 1.0);
  } else if (uOutputMode == 2) {
    v = clamp(-signedCurv * uContrast, 0.0, 1.0);
  } else {
    v = clamp(0.5 + signedCurv * 0.5 * uContrast, 0.0, 1.0);
  }
  outColor = vec4(vec3(v), 1.0);
}`;

export const FILTER_PBR_SEAMLESS_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uLowTex;
uniform sampler2D uMacroTex;
uniform vec3 uMeanColor;
uniform vec2 uSizePx;
uniform vec2 uOffsetNorm; // 0..1
uniform float uPatternScale;
uniform float uTileH;
uniform float uTileV;
uniform int uMode; // 0=freq-seam-fix, 1=smart-edge-blend, 2=offset-repair, 3=mirror
uniform float uBlendFrac; // 0..0.5
uniform float uDetailPres; // 0..1
uniform float uLumEq; // 0..1
uniform float uPreview3x3;
uniform float uShowGuides;
in vec2 vUv;
out vec4 outColor;

float smoothCos(float t) {
  return 0.5 - 0.5 * cos(3.14159265 * clamp(t, 0.0, 1.0));
}

vec2 tileUvCoord(vec2 uv) {
  vec2 res = uv;
  if (uTileH > 0.5) res.x = fract((uv.x - uOffsetNorm.x) * uPatternScale);
  else res.x = clamp(uv.x * uPatternScale, 0.0, 1.0);
  if (uTileV > 0.5) res.y = fract((uv.y + uOffsetNorm.y) * uPatternScale);
  else res.y = clamp(uv.y * uPatternScale, 0.0, 1.0);
  return res;
}

vec4 evalSeamlessAt(vec2 fboUv) {
  vec2 suv = tileUvCoord(fboUv);
  vec4 c0 = texture(uTex, suv);
  if (uLumEq > 0.01) {
    vec4 macro = texture(uMacroTex, suv);
    vec3 s = c0.a > 0.0001 ? c0.rgb / c0.a : vec3(0.0);
    vec3 m = macro.a > 0.0001 ? macro.rgb / macro.a : uMeanColor;
    s = clamp(s + (uMeanColor - m) * uLumEq * 0.72, 0.0, 1.0);
    c0 = vec4(s * c0.a, c0.a);
  }

  // Frequency seam fix / smart edge blend / offset repair across cyclic shifted seam
  float wx = 0.0;
  float wy = 0.0;
  float bw = max(0.005, uBlendFrac * 0.5);
  if (uTileH > 0.5) {
    float sx = fract(uOffsetNorm.x);
    float dSeam = min(abs(fboUv.x - sx), 1.0 - abs(fboUv.x - sx));
    if (dSeam < bw) wx = 1.0 - smoothCos(dSeam / bw);
  }
  if (uTileV > 0.5) {
    float sy = fract(1.0 - uOffsetNorm.y);
    float dSeam = min(abs(fboUv.y - sy), 1.0 - abs(fboUv.y - sy));
    if (dSeam < bw) wy = 1.0 - smoothCos(dSeam / bw);
  }
  if (wx <= 0.001 && wy <= 0.001) return c0;

  if (uMode == 2) {
    vec4 res = c0;
    if (wx > 0.001) {
      vec4 c1 = texture(uTex, tileUvCoord(vec2(fract(fboUv.x + 0.5), fboUv.y)));
      res = mix(res, c1, wx);
    }
    if (wy > 0.001) {
      vec4 c1 = texture(uTex, tileUvCoord(vec2(fboUv.x, fract(fboUv.y + 0.5))));
      res = mix(res, c1, wy);
    }
    return clamp(res, 0.0, 1.0);
  }

  vec4 low0 = texture(uLowTex, suv);
  vec4 high0 = c0 - low0;
  vec4 res = c0;
  float detailGain = 0.4 + 0.6 * uDetailPres;
  if (wx > 0.001) {
    vec2 sAlt = tileUvCoord(vec2(fract(fboUv.x + 0.5), fboUv.y));
    vec4 c1 = texture(uTex, sAlt);
    vec4 low1 = texture(uLowTex, sAlt);
    vec4 high1 = c1 - low1;
    vec4 lowMix = mix(low0, low1, wx);
    vec4 highMix = mix(high0, high1, wx) * mix(1.0, detailGain, wx);
    res = lowMix + highMix;
  }
  if (wy > 0.001) {
    vec2 sAlt = tileUvCoord(vec2(fboUv.x, fract(fboUv.y + 0.5)));
    vec4 c1 = texture(uTex, sAlt);
    vec4 low1 = texture(uLowTex, sAlt);
    vec4 high1 = c1 - low1;
    vec4 lowMix = mix(res, low1, wy * 0.75);
    res = mix(res, lowMix + high1 * detailGain, wy);
  }
  return clamp(res, 0.0, 1.0);
}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  vec2 evalUv = uPreview3x3 > 0.5 ? fract(fboUv * 3.0) : fboUv;
  vec4 col = evalSeamlessAt(evalUv);

  if (uShowGuides > 0.5) {
    vec2 px = vUv * uSizePx;
    bool dashX = mod(floor(px.y * 0.25), 2.0) < 0.5;
    bool dashY = mod(floor(px.x * 0.25), 2.0) < 0.5;
    bool hit = false;
    if (uPreview3x3 > 0.5) {
      if ((abs(vUv.x - 0.33333) * uSizePx.x < 1.0 || abs(vUv.x - 0.66667) * uSizePx.x < 1.0) && dashX) hit = true;
      if ((abs(vUv.y - 0.33333) * uSizePx.y < 1.0 || abs(vUv.y - 0.66667) * uSizePx.y < 1.0) && dashY) hit = true;
    } else {
      if (uTileH > 0.5 && abs(vUv.x - uOffsetNorm.x) * uSizePx.x < 1.0 && dashX) hit = true;
      if (uTileV > 0.5 && abs(vUv.y - uOffsetNorm.y) * uSizePx.y < 1.0 && dashY) hit = true;
    }
    if (hit) {
      col = vec4(0.565, 0.871, 0.302, 1.0);
    }
  }
  outColor = col;
}`;

export const FILTER_PBR_PACK_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTexR;
uniform sampler2D uTexG;
uniform sampler2D uTexB;
uniform sampler2D uTexA;
// x=kind(0=const,1=tex), y=srcChannel(0=lum,1=r,2=g,3=b,4=a), z=invert(0/1), w=constVal
uniform vec4 uMetaR;
uniform vec4 uMetaG;
uniform vec4 uMetaB;
uniform vec4 uMetaA;
// x=minOut, y=maxOut
uniform vec2 uRangeR;
uniform vec2 uRangeG;
uniform vec2 uRangeB;
uniform vec2 uRangeA;
uniform int uPreviewChannel; // 0=rgba, 1=rgb, 2=r, 3=g, 4=b, 5=a
in vec2 vUv;
out vec4 outColor;

float readCh(sampler2D t, vec2 uv, vec4 meta, vec2 range) {
  float val = meta.w;
  if (meta.x > 0.5) {
    vec4 c = texture(t, uv);
    vec3 s = c.a > 0.0001 ? clamp(c.rgb / c.a, 0.0, 1.0) : vec3(0.0);
    int ch = int(meta.y + 0.5);
    if (ch == 1) val = s.r;
    else if (ch == 2) val = s.g;
    else if (ch == 3) val = s.b;
    else if (ch == 4) val = c.a;
    else val = dot(s, vec3(0.2126, 0.7152, 0.0722));
  }
  if (meta.z > 0.5) val = 1.0 - val;
  return clamp(range.x + val * max(0.01, range.y - range.x), 0.0, 1.0);
}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  float r = readCh(uTexR, fboUv, uMetaR, uRangeR);
  float g = readCh(uTexG, fboUv, uMetaG, uRangeG);
  float b = readCh(uTexB, fboUv, uMetaB, uRangeB);
  float a = readCh(uTexA, fboUv, uMetaA, uRangeA);

  if (uPreviewChannel == 1) {
    outColor = vec4(r, g, b, 1.0);
    return;
  }
  if (uPreviewChannel == 2) {
    outColor = vec4(vec3(r), 1.0);
    return;
  }
  if (uPreviewChannel == 3) {
    outColor = vec4(vec3(g), 1.0);
    return;
  }
  if (uPreviewChannel == 4) {
    outColor = vec4(vec3(b), 1.0);
    return;
  }
  if (uPreviewChannel == 5) {
    outColor = vec4(vec3(a), 1.0);
    return;
  }
  // Compositor blends premultiplied textures
  outColor = vec4(vec3(r, g, b) * a, a);
}`;
