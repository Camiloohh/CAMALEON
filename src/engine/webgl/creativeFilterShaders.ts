import { BLEND_FUNCTIONS_GLSL } from './shaders';

/**
 * Stage 1.5 Creative & Cinematic GLSL ES 3.00 Fragment Shaders (Order 1 -> 11).
 * All shaders preserve premultiplied alpha discipline and use top-down `vUv` / `uVisDocRect`
 * mapped to bottom-up WebGL FBO coordinates via `topToFboUv(topUv)`.
 */

// 1. Chromatic Aberration (optical / linear / radial / glitch)
export const FILTER_CHROMATIC_ABERRATION_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uVisDocRect;
uniform vec2 uDocSize;
uniform int uMode; // 0=optical, 1=linear, 2=radial, 3=glitch
uniform float uIntensity; // 0..2
uniform vec3 uShiftsPx; // (shiftR, shiftG, shiftB) in doc px
uniform float uAngleRad;
uniform vec2 uCenterNorm; // normalized 0..1 doc coords
uniform float uRadiusNorm; // 0..1
uniform float uSoftness; // 0..1
uniform float uEdgeDistortion; // 0..1
uniform float uMix; // 0..1
in vec2 vUv;
out vec4 outColor;

vec2 topToFboUv(vec2 topUv) {
  return clamp(vec2(topUv.x, 1.0 - topUv.y), vec2(0.0005), vec2(0.9995));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec4 sampleAtDocOffset(vec2 baseDoc, vec2 deltaDoc, vec3 origStraight) {
  vec2 targetDoc = baseDoc + deltaDoc;
  vec2 topUv = (targetDoc - uVisDocRect.xy) / max(vec2(1.0), uVisDocRect.zw);
  vec4 s = texture(uTex, topToFboUv(topUv));
  if (s.a <= 0.0005) {
    return vec4(origStraight, 0.0);
  }
  return vec4(clamp(s.rgb / s.a, 0.0, 1.0), s.a);
}

void main() {
  vec4 orig = texture(uTex, topToFboUv(vUv));
  if (orig.a <= 0.0005 || uMix <= 0.001 || uIntensity <= 0.001) {
    outColor = orig;
    return;
  }
  vec3 origStraight = clamp(orig.rgb / orig.a, 0.0, 1.0);
  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  vec2 normPos = docPos / max(vec2(1.0), uDocSize);
  vec2 dCenter = normPos - uCenterNorm;
  float aspect = uDocSize.x / max(1.0, uDocSize.y);
  vec2 dScaled = vec2(dCenter.x * aspect, dCenter.y);
  float dist = length(dScaled);

  vec2 dir = vec2(cos(uAngleRad), sin(uAngleRad));
  float falloff = 1.0;

  if (uMode == 0 || uMode == 2) {
    float maxR = max(0.001, length(vec2(0.5 * aspect, 0.5)));
    float nd = dist / maxR;
    float edgeStart = clamp(uRadiusNorm * 0.75, 0.0, 0.95);
    float edgeSoft = max(0.05, uSoftness * 0.85 + 0.05);
    falloff = smoothstep(edgeStart, min(1.35, edgeStart + edgeSoft), nd);
    if (uMode == 0) {
      falloff = mix(nd, pow(nd, 1.0 + uEdgeDistortion * 1.6), 0.7) * mix(0.65, 1.35, falloff);
    }
    dir = dist > 0.0001 ? normalize(dCenter) : dir;
  } else if (uMode == 3) {
    float bandY = floor(docPos.y / 14.0);
    float rnd = hash12(vec2(bandY, 73.1));
    float spike = step(0.58, rnd) * (rnd * 2.0 - 1.0);
    float fine = (hash12(vec2(floor(docPos.y / 4.0), 19.7)) - 0.5) * 0.45;
    falloff = (0.4 + abs(spike) * 1.8 + abs(fine)) * (1.0 + uEdgeDistortion * 0.6);
    dir = vec2(cos(uAngleRad) * (spike >= 0.0 ? 1.0 : -1.0), sin(uAngleRad) * 0.25);
  }

  float edgeWarp = (uMode == 0 || uMode == 2) ? (1.0 + uEdgeDistortion * 0.12 * dist * dist) : 1.0;
  float scaleFactor = uIntensity * falloff * edgeWarp;

  vec4 cR = sampleAtDocOffset(docPos, dir * (uShiftsPx.x * scaleFactor), origStraight);
  vec4 cG = sampleAtDocOffset(docPos, dir * (uShiftsPx.y * scaleFactor), origStraight);
  vec4 cB = sampleAtDocOffset(docPos, dir * (uShiftsPx.z * scaleFactor), origStraight);

  vec3 resStraight = vec3(cR.r, cG.g, cB.b);
  float resAlpha = mix(orig.a, max(orig.a, max(cR.a, max(cG.a, cB.a)) * 0.85), clamp(uIntensity * 0.5, 0.0, 1.0));
  vec3 finalStraight = mix(origStraight, resStraight, uMix);
  float finalA = mix(orig.a, resAlpha, uMix);
  outColor = vec4(finalStraight * finalA, finalA);
}`;

// 2. Add Noise / Photographic Grain (deterministic document-space seed)
export const FILTER_ADD_NOISE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uVisDocRect;
uniform int uMode; // 0=gaussian,1=uniform,2=luminance,3=chroma,4=film-grain,5=digital-iso,6=sensor,7=scanned
uniform float uAmount; // 0..1
uniform float uGrainSize; // 0.5..8.0
uniform float uDensity; // 0.1..1.0
uniform float uRoughness; // 0..1
uniform float uSoftness; // 0..1
uniform float uChromaStrength; // 0..1
uniform vec3 uToneWeights; // (shadows, midtones, highlights)
uniform int uBlendMode; // 0=overlay, 1=soft-light, 2=screen, 3=normal
uniform float uOpacity; // 0..1
uniform float uSeed;
in vec2 vUv;
out vec4 outColor;
${BLEND_FUNCTIONS_GLSL}

vec2 topToFboUv(vec2 topUv) {
  return clamp(vec2(topUv.x, 1.0 - topUv.y), vec2(0.0005), vec2(0.9995));
}

float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}

float valueNoise2D(vec2 p, float seed) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash13(vec3(i, seed));
  float b = hash13(vec3(i + vec2(1.0, 0.0), seed));
  float c = hash13(vec3(i + vec2(0.0, 1.0), seed));
  float d = hash13(vec3(i + vec2(1.0, 1.0), seed));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float approxGauss(vec2 p, float seed) {
  float u1 = hash13(vec3(p, seed));
  float u2 = hash13(vec3(p + vec2(17.3, 41.9), seed + 7.1));
  float u3 = hash13(vec3(p + vec2(91.7, 13.1), seed + 19.3));
  return (u1 + u2 + u3) / 1.5 - 1.0;
}

void main() {
  vec4 orig = texture(uTex, topToFboUv(vUv));
  if (orig.a <= 0.0005 || uAmount <= 0.001 || uOpacity <= 0.001) {
    outColor = orig;
    return;
  }

  vec3 cb = clamp(orig.rgb / orig.a, 0.0, 1.0);
  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  vec2 cell = docPos / max(0.5, uGrainSize);
  vec2 qCell = floor(cell);

  float seedBase = fract(uSeed * 0.00137) * 97.0 + 1.0;
  float densMask = step(1.0 - uDensity, hash13(vec3(qCell, seedBase + 3.7)));

  float nMonoSharp = approxGauss(qCell, seedBase);
  float nMonoSoft = (valueNoise2D(cell * 0.92, seedBase + 11.3) * 2.0 - 1.0) * 0.72
                  + (valueNoise2D(cell * 1.95, seedBase + 23.9) * 2.0 - 1.0) * 0.28;
  float nUni = hash13(vec3(qCell, seedBase + 5.1)) * 2.0 - 1.0;

  float nMono = nMonoSharp;
  if (uMode == 1) {
    nMono = nUni;
  } else if (uMode == 4 || uMode == 7) {
    nMono = mix(nMonoSoft, nMonoSharp, 0.35 + uRoughness * 0.45);
  } else if (uMode == 5 || uMode == 6) {
    float rowStreak = (hash13(vec3(0.0, qCell.y, seedBase + 41.0)) - 0.5) * 0.35;
    nMono = mix(nMonoSharp, nUni, 0.4) + rowStreak * uRoughness;
  }
  nMono = mix(nMono, nMonoSoft, uSoftness * 0.75) * densMask;

  vec3 nCol = vec3(
    approxGauss(qCell + vec2(11.0, 3.0), seedBase + 31.1),
    approxGauss(qCell + vec2(5.0, 29.0), seedBase + 47.7),
    approxGauss(qCell + vec2(37.0, 17.0), seedBase + 61.3)
  );
  if (uMode == 4 || uMode == 7) {
    nCol = mix(nCol, vec3(
      valueNoise2D(cell, seedBase + 71.1) * 2.0 - 1.0,
      valueNoise2D(cell, seedBase + 83.3) * 2.0 - 1.0,
      valueNoise2D(cell, seedBase + 97.7) * 2.0 - 1.0
    ), 0.55 + uSoftness * 0.35);
  }
  nCol *= densMask;

  float chromaAmt = uMode == 2 ? 0.0 : uMode == 3 ? max(0.75, uChromaStrength) : uChromaStrength;
  if (uMode == 5 || uMode == 6) {
    chromaAmt = max(chromaAmt, 0.35 * uChromaStrength + 0.12);
  }

  float luma = dot(cb, vec3(0.2126, 0.7152, 0.0722));
  float wShadow = smoothstep(0.55, 0.0, luma);
  float wHigh = smoothstep(0.45, 1.0, luma);
  float wMid = max(0.0, 1.0 - wShadow - wHigh);
  float toneScale = wShadow * uToneWeights.x + wMid * uToneWeights.y + wHigh * uToneWeights.z;

  vec3 grainSigned = mix(vec3(nMono), nCol, chromaAmt) * (uAmount * 0.48 * toneScale);
  vec3 res = cb;
  if (uBlendMode == 3) {
    res = clamp(cb + grainSigned, 0.0, 1.0);
  } else {
    vec3 grainLayer = clamp(vec3(0.5) + grainSigned, 0.0, 1.0);
    if (uBlendMode == 0) {
      res = blendOverlay(cb, grainLayer);
    } else if (uBlendMode == 1) {
      res = blendSoftLight(cb, grainLayer);
    } else {
      res = blendScreen(cb, clamp(grainSigned, 0.0, 1.0));
    }
  }

  vec3 finalStraight = mix(cb, res, uOpacity);
  outColor = vec4(finalStraight * orig.a, orig.a);
}`;

// 3. Procedural Optical Lens Flare (no static PNG overlays)
export const FILTER_LENS_FLARE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uVisDocRect;
uniform vec2 uDocSize;
uniform vec2 uOrigin; // normalized 0..1 doc coords
uniform vec2 uTarget; // normalized 0..1 doc coords
uniform float uIntensity; // 0..2.5
uniform float uScale; // 0.2..3.0
uniform float uExposure; // 0.2..3.0
uniform float uTemperature; // -1..1
uniform vec3 uMainColor;
uniform float uAnamorphicStrength; // 0..2
uniform float uAnamorphicWidth; // 0.1..1
uniform float uStarRays; // 0..16
uniform float uStarStrength; // 0..2
uniform float uAngleRad;
uniform int uIrisCount; // 0..12
uniform float uIrisSpacing; // 0.1..2.0
uniform float uIrisSize; // 0.2..2.5
uniform float uDispersion; // 0..1
uniform float uSoftness; // 0..1
uniform float uOpacity; // 0..1
uniform int uBlendMode; // 0=screen, 1=normal, 2=color-dodge, 3=lighten
in vec2 vUv;
out vec4 outColor;
${BLEND_FUNCTIONS_GLSL}

vec2 topToFboUv(vec2 topUv) {
  return clamp(vec2(topUv.x, 1.0 - topUv.y), vec2(0.0005), vec2(0.9995));
}

vec3 tempShift(vec3 col, float temp) {
  vec3 warm = vec3(1.18, 0.98, 0.72);
  vec3 cool = vec3(0.72, 0.94, 1.24);
  return col * (temp >= 0.0 ? mix(vec3(1.0), warm, temp) : mix(vec3(1.0), cool, -temp));
}

float hash11(float p) {
  p = fract(p * 0.1031);
  p *= p + 33.33;
  p *= p + p;
  return fract(p);
}

void main() {
  vec4 orig = texture(uTex, topToFboUv(vUv));
  if (uIntensity <= 0.001 || uOpacity <= 0.001) {
    outColor = orig;
    return;
  }

  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  vec2 normPos = docPos / max(vec2(1.0), uDocSize);
  float aspect = uDocSize.x / max(1.0, uDocSize.y);

  vec2 p = vec2((normPos.x - uOrigin.x) * aspect, normPos.y - uOrigin.y);
  float d = length(p) / max(0.15, uScale);

  vec3 baseTint = tempShift(uMainColor, uTemperature);

  float softPow = mix(1.0, 0.55, uSoftness);
  float core = exp(-d * 22.0) * 1.45 + exp(-d * 6.5) * 0.52;
  float halo = pow(max(0.0, 1.0 - d * 1.55), 3.0) * 0.28 + exp(-d * 2.6 * softPow) * 0.35;

  float ringDist = abs(d - 0.19);
  float ringGlow = exp(-ringDist * mix(46.0, 18.0, uSoftness)) * 0.38;
  vec3 rainbowRing = vec3(
    exp(-abs(d - 0.195) * 32.0),
    exp(-abs(d - 0.188) * 32.0),
    exp(-abs(d - 0.180) * 32.0)
  ) * uDispersion * 0.35;

  float ca = cos(uAngleRad);
  float sa = sin(uAngleRad);
  vec2 rp = vec2(p.x * ca + p.y * sa, -p.x * sa + p.y * ca) / max(0.15, uScale);

  float streakY = exp(-abs(rp.y) * mix(160.0, 38.0, uSoftness));
  float streakX = exp(-abs(rp.x) / max(0.08, uAnamorphicWidth * 0.85));
  float anamorphic = streakY * streakX * uAnamorphicStrength * 0.9;
  vec3 anamorphicCol = mix(baseTint, vec3(0.45, 0.78, 1.0), 0.45) * anamorphic;

  float starVal = 0.0;
  if (uStarRays >= 2.0 && uStarStrength > 0.001) {
    float ang = atan(rp.y, rp.x);
    float rays = pow(abs(cos(ang * floor(uStarRays * 0.5 + 0.5))), mix(24.0, 7.0, uSoftness));
    starVal = rays * exp(-d * 4.2) * uStarStrength * 0.85;
  }

  vec3 flareRgb = baseTint * (core + halo + ringGlow + starVal) + rainbowRing + anamorphicCol;

  vec2 axis = vec2((uTarget.x - uOrigin.x) * aspect, uTarget.y - uOrigin.y);
  if (length(axis) < 0.01) axis = vec2((0.5 - uOrigin.x) * aspect, 0.5 - uOrigin.y);

  for (int i = 0; i < 12; i++) {
    if (i >= uIrisCount) break;
    float fi = float(i) + 1.0;
    float t = mix(-0.35, 2.15, fi / max(1.0, float(uIrisCount))) * uIrisSpacing;
    vec2 ghostCenter = vec2(uOrigin.x * aspect, uOrigin.y) + axis * t;
    vec2 gp = vec2(normPos.x * aspect, normPos.y) - ghostCenter;
    float rSeed = hash11(fi * 17.3 + 4.1);
    float gRad = (0.028 + rSeed * 0.075) * uIrisSize * uScale;
    float gd = length(gp) / max(0.005, gRad);

    float disk = smoothstep(1.05, 0.85 - uSoftness * 0.35, gd);
    float rim = smoothstep(0.65, 0.94, gd) * smoothstep(1.04, 0.92, gd);
    float ghostShape = disk * 0.24 + rim * 0.55;

    vec3 irisCol = mix(
      baseTint,
      vec3(
        0.5 + 0.5 * cos(fi * 1.4 + 0.0),
        0.5 + 0.5 * cos(fi * 1.4 + 2.1),
        0.5 + 0.5 * cos(fi * 1.4 + 4.2)
      ),
      uDispersion * 0.85
    );
    flareRgb += irisCol * ghostShape * (0.35 + rSeed * 0.45);
  }

  flareRgb = flareRgb * uIntensity * uExposure;
  vec3 flareSrgb = clamp(flareRgb / (1.0 + flareRgb * 0.32), 0.0, 1.0);
  float flareLum = clamp(max(flareSrgb.r, max(flareSrgb.g, flareSrgb.b)) * 1.25, 0.0, 1.0);

  vec3 cb = orig.a > 0.0005 ? clamp(orig.rgb / orig.a, 0.0, 1.0) : vec3(0.0);
  vec3 blended = flareSrgb;
  if (orig.a > 0.0005) {
    if (uBlendMode == 0) blended = blendScreen(cb, flareSrgb);
    else if (uBlendMode == 2) blended = blendColorDodge(cb, flareSrgb * 0.92);
    else if (uBlendMode == 3) blended = blendLighten(cb, flareSrgb);
    else blended = mix(cb, flareSrgb, flareLum);
  }

  float outA = max(orig.a, flareLum * uOpacity);
  vec3 resStraight = orig.a > 0.0005 ? mix(cb, blended, uOpacity) : flareSrgb;
  outColor = vec4(resStraight * outA, outA);
}`;

// 4. Glow / Neon (Silhouette + Optional Luminance + Inner/Outer Glow using Gaussian blur buffers)
export const FILTER_NEON_GLOW_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uOrigTex;
uniform sampler2D uOuterBlurTex;
uniform sampler2D uInnerBlurTex;
uniform int uSourceMode; // 0=silhouette, 1=luminance, 2=both
uniform float uThreshold; // 0..1
uniform float uIntensity; // 0..2.5
uniform float uSpread; // 0..1
uniform float uSoftness; // 0..1
uniform vec3 uColor;
uniform vec3 uSecondaryColor;
uniform int uBlendMode; // 0=screen, 1=normal, 2=color-dodge, 3=lighten
uniform float uOpacity; // 0..1
uniform float uKnockoutCore; // 0 or 1
in vec2 vUv;
out vec4 outColor;
${BLEND_FUNCTIONS_GLSL}

vec2 topToFboUv(vec2 topUv) {
  return clamp(vec2(topUv.x, 1.0 - topUv.y), vec2(0.0005), vec2(0.9995));
}

void main() {
  vec2 uv = topToFboUv(vUv);
  vec4 orig = texture(uOrigTex, uv);
  float outerRaw = texture(uOuterBlurTex, uv).a;
  float innerInvRaw = texture(uInnerBlurTex, uv).a;

  float choke = mix(1.0, 2.8, uSpread);
  float softPow = mix(1.35, 0.65, uSoftness);
  float outerField = pow(clamp(outerRaw * choke, 0.0, 1.0), softPow);
  float innerField = orig.a * pow(clamp((1.0 - innerInvRaw) * (1.2 + uSpread * 1.4), 0.0, 1.0), softPow);
  if (uSourceMode == 1 && orig.a > 0.001) {
    vec3 origStraight = clamp(orig.rgb / orig.a, 0.0, 1.0);
    float lum = dot(origStraight, vec3(0.2126, 0.7152, 0.0722));
    innerField *= smoothstep(max(0.0, uThreshold - 0.15), min(1.0, uThreshold + 0.15), lum);
  }

  float totalGlow = clamp((outerField * (1.0 - orig.a * 0.45) + innerField * 0.9) * uIntensity, 0.0, 1.8);
  vec3 glowCol = mix(uColor, uSecondaryColor, clamp(pow(totalGlow, 1.6) * 0.75 + innerField * 0.5, 0.0, 1.0));
  vec3 glowSrgb = clamp(glowCol * totalGlow, 0.0, 1.0);
  float glowAlpha = clamp(totalGlow * 0.85, 0.0, 1.0);

  if (uKnockoutCore > 0.5) {
    float edgeMask = clamp(outerField * (1.0 - orig.a * 0.82) + innerField * 1.1, 0.0, 1.0) * uOpacity;
    float koA = clamp(edgeMask * uIntensity, 0.0, 1.0);
    outColor = vec4(glowCol * koA, koA);
    return;
  }

  vec3 cb = orig.a > 0.0005 ? clamp(orig.rgb / orig.a, 0.0, 1.0) : vec3(0.0);
  vec3 comp = glowSrgb;
  if (orig.a > 0.0005) {
    if (uBlendMode == 0) comp = blendScreen(cb, glowSrgb);
    else if (uBlendMode == 2) comp = blendColorDodge(cb, glowSrgb * 0.9);
    else if (uBlendMode == 3) comp = blendLighten(cb, glowSrgb);
    else comp = mix(cb, glowSrgb, glowAlpha);
  }

  float outA = max(orig.a, glowAlpha * uOpacity);
  vec3 resStraight = orig.a > 0.0005 ? mix(cb, comp, uOpacity) : glowSrgb;
  outColor = vec4(resStraight * outA, outA);
}`;

// 5. Vignette
export const FILTER_VIGNETTE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uVisDocRect;
uniform vec2 uDocSize;
uniform int uMode; // 0=darken, 1=lighten, 2=tint
uniform float uIntensity; // 0..1
uniform float uRadius; // 0.1..1.2
uniform float uRoundness; // -1..1
uniform float uSoftness; // 0.05..1
uniform vec2 uCenterNorm; // 0..1
uniform vec3 uColor;
uniform float uRespectAspect;
in vec2 vUv;
out vec4 outColor;

vec2 topToFboUv(vec2 topUv) {
  return clamp(vec2(topUv.x, 1.0 - topUv.y), vec2(0.0005), vec2(0.9995));
}

void main() {
  vec4 orig = texture(uTex, topToFboUv(vUv));
  if (orig.a <= 0.0005 || uIntensity <= 0.001) {
    outColor = orig;
    return;
  }
  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  vec2 normPos = docPos / max(vec2(1.0), uDocSize);
  vec2 d = (normPos - uCenterNorm) * 2.0;
  if (uRespectAspect > 0.5) {
    float aspect = uDocSize.x / max(1.0, uDocSize.y);
    if (aspect >= 1.0) d.x *= aspect;
    else d.y /= max(0.01, aspect);
  }

  float p = mix(4.2, 1.5, clamp((uRoundness + 1.0) * 0.5, 0.0, 1.0));
  if (abs(uRoundness) < 0.01) p = 2.0;
  float dist = pow(pow(abs(d.x), p) + pow(abs(d.y), p), 1.0 / p);

  float innerR = uRadius * 0.65;
  float outerR = innerR + max(0.05, uSoftness * 0.95);
  float vig = smoothstep(innerR, outerR, dist) * uIntensity;

  vec3 cb = clamp(orig.rgb / orig.a, 0.0, 1.0);
  vec3 res = cb;
  if (uMode == 0) {
    res = mix(cb, cb * uColor, vig);
  } else if (uMode == 1) {
    res = mix(cb, 1.0 - (1.0 - cb) * (1.0 - uColor), vig);
  } else {
    res = mix(cb, uColor, vig);
  }
  outColor = vec4(clamp(res, 0.0, 1.0) * orig.a, orig.a);
}`;

// 6. Duotone / Tritone (OKLab or RGB perceptual mapping)
export const FILTER_DUOTONE_TRITONE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform int uMode; // 0=duotone, 1=tritone
uniform vec3 uShadowColor;
uniform vec3 uMidtoneColor;
uniform vec3 uHighlightColor;
uniform float uMidPos; // 0.1..0.9
uniform float uContrast; // -0.5..1.0
uniform float uCurveBias; // -0.5..0.5
uniform int uInterpolation; // 0=oklab, 1=rgb
uniform float uMix; // 0..1
in vec2 vUv;
out vec4 outColor;
${BLEND_FUNCTIONS_GLSL}

vec2 topToFboUv(vec2 topUv) {
  return clamp(vec2(topUv.x, 1.0 - topUv.y), vec2(0.0005), vec2(0.9995));
}

vec3 linearToOklab(vec3 c) {
  float l = 0.4122214708 * c.r + 0.5363325363 * c.g + 0.0514459929 * c.b;
  float m = 0.2119034982 * c.r + 0.6806995451 * c.g + 0.1073969566 * c.b;
  float s = 0.0883024619 * c.r + 0.2817188376 * c.g + 0.6299787005 * c.b;
  float l_ = pow(max(0.0, l), 1.0 / 3.0);
  float m_ = pow(max(0.0, m), 1.0 / 3.0);
  float s_ = pow(max(0.0, s), 1.0 / 3.0);
  return vec3(
    0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_
  );
}

vec3 oklabToLinear(vec3 lab) {
  float l_ = lab.x + 0.3963377774 * lab.y + 0.2158037573 * lab.z;
  float m_ = lab.x - 0.1055613458 * lab.y - 0.0638541728 * lab.z;
  float s_ = lab.x - 0.0894841775 * lab.y - 1.2914855480 * lab.z;
  float l = l_ * l_ * l_;
  float m = m_ * m_ * m_;
  float s = s_ * s_ * s_;
  return clamp(vec3(
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s
  ), 0.0, 1.0);
}

vec3 mixPerceptual(vec3 c0, vec3 c1, float t) {
  if (uInterpolation == 1) {
    return mix(c0, c1, t);
  }
  vec3 lab = mix(linearToOklab(srgbToLinear(c0)), linearToOklab(srgbToLinear(c1)), t);
  return linearToSrgb(oklabToLinear(lab));
}

void main() {
  vec4 orig = texture(uTex, topToFboUv(vUv));
  if (orig.a <= 0.0005 || uMix <= 0.001) {
    outColor = orig;
    return;
  }
  vec3 cb = clamp(orig.rgb / orig.a, 0.0, 1.0);
  float lum = dot(cb, vec3(0.2126, 0.7152, 0.0722));
  float cSlope = 1.0 + uContrast * 1.4;
  float t = clamp((lum - 0.5) * cSlope + 0.5, 0.0, 1.0);
  float gamma = pow(2.0, -uCurveBias * 1.6);
  t = pow(clamp(t, 0.0, 1.0), gamma);

  vec3 mapped;
  if (uMode == 0) {
    mapped = mixPerceptual(uShadowColor, uHighlightColor, t);
  } else {
    if (t <= uMidPos) {
      mapped = mixPerceptual(uShadowColor, uMidtoneColor, t / max(0.05, uMidPos));
    } else {
      mapped = mixPerceptual(uMidtoneColor, uHighlightColor, (t - uMidPos) / max(0.05, 1.0 - uMidPos));
    }
  }
  vec3 res = mix(cb, clamp(mapped, 0.0, 1.0), uMix);
  outColor = vec4(res * orig.a, orig.a);
}`;

// 7. RGB Glitch (Discrete digital blocks, scanlines, RGB tearing, interference bands)
export const FILTER_RGB_GLITCH_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uVisDocRect;
uniform float uAmount; // 0..1
uniform float uBlockSize; // 4..120
uniform float uSliceDisp; // 0..150 px
uniform float uRgbTear; // 0..100 px
uniform float uScanline; // 0..1
uniform float uInterference; // 0..1
uniform float uDigitalNoise; // 0..1
uniform float uVerticalGlitch; // 0..1
uniform float uSeed;
uniform float uMix; // 0..1
in vec2 vUv;
out vec4 outColor;

vec2 topToFboUv(vec2 topUv) {
  return clamp(vec2(topUv.x, 1.0 - topUv.y), vec2(0.0005), vec2(0.9995));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec4 orig = texture(uTex, topToFboUv(vUv));
  if (uAmount <= 0.001 || uMix <= 0.001) {
    outColor = orig;
    return;
  }

  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  float seedS = fract(uSeed * 0.00191) * 89.0 + 3.0;

  float rowBand = floor(docPos.y / max(2.0, uBlockSize * 0.45));
  float colBand = floor(docPos.x / max(4.0, uBlockSize * 1.6));
  float blockRnd = hash12(vec2(colBand, rowBand + seedS));
  float sliceRnd = hash12(vec2(rowBand * 1.37, seedS + 13.7));
  float activeSlice = step(1.0 - (0.18 + uInterference * 0.58) * uAmount, sliceRnd);
  float activeBlock = step(1.0 - (0.12 + uInterference * 0.45) * uAmount, blockRnd);

  float dx = (sliceRnd * 2.0 - 1.0) * uSliceDisp * activeSlice * uAmount;
  dx += (blockRnd * 2.0 - 1.0) * uSliceDisp * 0.55 * activeBlock * uAmount;

  float vertRnd = hash12(vec2(floor(docPos.x / max(4.0, uBlockSize)), seedS + 29.1));
  float dy = step(1.0 - 0.35 * uVerticalGlitch, vertRnd) * (vertRnd * 2.0 - 1.0) * uSliceDisp * 0.45 * uVerticalGlitch * uAmount;

  float tearPx = uRgbTear * uAmount * (0.35 + activeSlice * 1.15 + activeBlock * 0.65);

  vec2 uvR = topToFboUv(((docPos + vec2(dx + tearPx, dy)) - uVisDocRect.xy) / max(vec2(1.0), uVisDocRect.zw));
  vec2 uvG = topToFboUv(((docPos + vec2(dx, dy)) - uVisDocRect.xy) / max(vec2(1.0), uVisDocRect.zw));
  vec2 uvB = topToFboUv(((docPos + vec2(dx - tearPx, dy)) - uVisDocRect.xy) / max(vec2(1.0), uVisDocRect.zw));

  vec4 sR = texture(uTex, uvR);
  vec4 sG = texture(uTex, uvG);
  vec4 sB = texture(uTex, uvB);

  float outA = max(sG.a, max(sR.a, sB.a) * 0.85);
  if (outA <= 0.0005 && orig.a <= 0.0005) {
    outColor = vec4(0.0);
    return;
  }

  vec3 origStraight = orig.a > 0.0005 ? clamp(orig.rgb / orig.a, 0.0, 1.0) : vec3(0.0);
  vec3 glitchRgb = vec3(
    sR.a > 0.0005 ? clamp(sR.rgb / sR.a, 0.0, 1.0).r : origStraight.r,
    sG.a > 0.0005 ? clamp(sG.rgb / sG.a, 0.0, 1.0).g : origStraight.g,
    sB.a > 0.0005 ? clamp(sB.rgb / sB.a, 0.0, 1.0).b : origStraight.b
  );

  float scan = 1.0 - uScanline * 0.42 * (0.5 + 0.5 * sin(docPos.y * 1.5708));
  glitchRgb *= scan;

  if (activeBlock > 0.5 && hash12(vec2(colBand + 5.0, rowBand + seedS)) > 0.72) {
    glitchRgb = glitchRgb.brg;
  }

  if (uDigitalNoise > 0.001) {
    float dn = hash12(vec2(floor(docPos.x / 2.0), floor(docPos.y / 2.0) + seedS * 3.1));
    float dSpike = step(1.0 - 0.16 * uDigitalNoise * uAmount, dn);
    vec3 snow = vec3(hash12(docPos + seedS), hash12(docPos + seedS + 9.1), hash12(docPos + seedS + 21.7));
    glitchRgb = mix(glitchRgb, snow, dSpike * 0.75);
  }

  vec3 finalStraight = mix(origStraight, clamp(glitchRgb, 0.0, 1.0), uMix);
  float finalA = mix(orig.a, outA, uMix);
  outColor = vec4(finalStraight * finalA, finalA);
}`;

// 8. Tilt-Shift Composite (blends sharp + mid blur + full blur + saturation/contrast boost)
export const FILTER_TILT_SHIFT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uOrigTex;
uniform sampler2D uHalfBlurTex;
uniform sampler2D uFullBlurTex;
uniform vec4 uVisDocRect;
uniform vec2 uDocSize;
uniform int uMode; // 0=linear, 1=radial
uniform float uAngleRad;
uniform vec2 uCenterNorm;
uniform vec3 uPins[16];
uniform int uPinCount;
uniform float uFocusWidth; // 0.02..0.8
uniform float uTransSoftness; // 0.02..0.8
uniform float uSatBoost; // -0.5..1.0
uniform float uContrastBoost; // -0.5..1.0
in vec2 vUv;
out vec4 outColor;

vec2 topToFboUv(vec2 topUv) {
  return clamp(vec2(topUv.x, 1.0 - topUv.y), vec2(0.0005), vec2(0.9995));
}

void main() {
  vec2 fuv = topToFboUv(vUv);
  vec4 orig = texture(uOrigTex, fuv);
  vec4 halfB = texture(uHalfBlurTex, fuv);
  vec4 fullB = texture(uFullBlurTex, fuv);
  if (uMode == 2) {
    vec2 pos = uVisDocRect.xy + vUv * uVisDocRect.zw;
    float sum = 0.0, weights = 0.0;
    for (int i = 0; i < 16; ++i) {
      if (i >= uPinCount) break;
      vec2 delta = pos - uPins[i].xy;
      float d2 = max(0.0001, dot(delta, delta));
      float weight = 1.0 / (d2 * d2);
      weights += weight;
      sum += weight * uPins[i].z;
    }
    float t = sum / weights;
    outColor = t < 0.3 ? mix(orig, halfB, t / 0.3) : mix(halfB, fullB, (t - 0.3) / 0.7);
    return;
  }

  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  vec2 normPos = docPos / max(vec2(1.0), uDocSize);
  vec2 d = normPos - uCenterNorm;
  float aspect = uDocSize.x / max(1.0, uDocSize.y);

  float dist = 0.0;
  if (uMode == 0) {
    vec2 axisNormal = vec2(-sin(uAngleRad), cos(uAngleRad));
    dist = abs(dot(vec2(d.x * aspect, d.y), normalize(vec2(axisNormal.x * aspect, axisNormal.y)))) * 1.4;
  } else {
    dist = length(vec2(d.x * aspect, d.y)) * 1.4;
  }

  float halfFocus = uFocusWidth * 0.5;
  float blurT = smoothstep(halfFocus, halfFocus + max(0.02, uTransSoftness), dist);

  vec4 blended = blurT < 0.5
    ? mix(orig, halfB, blurT * 2.0)
    : mix(halfB, fullB, (blurT - 0.5) * 2.0);

  if (blended.a <= 0.0005) {
    outColor = vec4(0.0);
    return;
  }
  vec3 s = clamp(blended.rgb / blended.a, 0.0, 1.0);
  if (abs(uContrastBoost) > 0.001) {
    s = clamp((s - 0.5) * (1.0 + uContrastBoost) + 0.5, 0.0, 1.0);
  }
  if (abs(uSatBoost) > 0.001) {
    float luma = dot(s, vec3(0.2126, 0.7152, 0.0722));
    s = clamp(mix(vec3(luma), s, 1.0 + uSatBoost), 0.0, 1.0);
  }
  outColor = vec4(s * blended.a, blended.a);
}`;

// 9. Prism / Dispersion (multi-facet geometric crystal refraction + 5-band spectrum dispersion)
export const FILTER_PRISM_DISPERSION_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uVisDocRect;
uniform vec2 uDocSize;
uniform int uMode; // 0=linear-facets, 1=radial-crystal, 2=kaleido-edge
uniform float uStrength; // px
uniform float uDispersion; // 0..1
uniform float uAngleRad;
uniform vec2 uCenterNorm;
uniform float uFacetCount;
uniform float uSoftness; // 0..1
uniform float uMix; // 0..1
in vec2 vUv;
out vec4 outColor;

vec2 topToFboUv(vec2 topUv) {
  return clamp(vec2(topUv.x, 1.0 - topUv.y), vec2(0.0005), vec2(0.9995));
}

void main() {
  vec4 orig = texture(uTex, topToFboUv(vUv));
  if (uStrength <= 0.05 || uMix <= 0.001) {
    outColor = orig;
    return;
  }

  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  vec2 normPos = docPos / max(vec2(1.0), uDocSize);
  float aspect = uDocSize.x / max(1.0, uDocSize.y);
  vec2 d = vec2((normPos.x - uCenterNorm.x) * aspect, normPos.y - uCenterNorm.y);

  float ca = cos(uAngleRad);
  float sa = sin(uAngleRad);
  vec2 rd = vec2(d.x * ca + d.y * sa, -d.x * sa + d.y * ca);

  vec2 refractDir;
  float facetWave;
  if (uMode == 0) {
    float phase = rd.x * uFacetCount * 2.2;
    float fIdx = floor(phase);
    float fFrac = fract(phase);
    float softEdge = smoothstep(0.0, 0.15 + uSoftness * 0.35, fFrac) * smoothstep(1.0, 0.85 - uSoftness * 0.35, fFrac);
    float saw = (fFrac - 0.5) * 2.0 * mix(1.0, softEdge, 0.6);
    float alt = mod(fIdx, 2.0) < 0.5 ? 1.0 : -1.0;
    refractDir = vec2(ca * alt - sa * 0.35, sa * alt + ca * 0.35);
    facetWave = saw * alt + 0.35 * alt;
  } else if (uMode == 1) {
    float ang = atan(rd.y, rd.x);
    float sector = 6.2831853 / max(2.0, uFacetCount);
    float fIdx = floor(ang / sector);
    float localAng = mod(ang, sector) - sector * 0.5;
    float r = length(d);
    float crystalMask = smoothstep(0.04, 0.25 + uSoftness * 0.3, r);
    refractDir = normalize(vec2(cos(fIdx * sector + uAngleRad), sin(fIdx * sector + uAngleRad)) + vec2(0.0001));
    facetWave = sin(localAng * uFacetCount * 0.5) * crystalMask + crystalMask * 0.45;
  } else {
    float r = length(d);
    float ang = atan(rd.y, rd.x);
    float kAng = abs(mod(ang, 6.2831853 / max(3.0, uFacetCount)) - 3.14159265 / max(3.0, uFacetCount));
    float edgeMask = smoothstep(0.12, 0.72, r);
    refractDir = normalize(vec2(cos(kAng + uAngleRad), sin(kAng + uAngleRad)) + vec2(0.0001));
    facetWave = edgeMask * (0.65 + 0.5 * cos(r * uFacetCount * 6.0));
  }

  vec2 baseShift = refractDir * (uStrength * facetWave);
  vec3 accRgb = vec3(0.0);
  float accA = 0.0;
  vec3 weightSum = vec3(0.0);

  for (int i = 0; i < 5; i++) {
    float fi = (float(i) - 2.0) * 0.5;
    vec2 specOff = baseShift * (1.0 + fi * uDispersion * 0.85);
    vec2 topUv = ((docPos + specOff) - uVisDocRect.xy) / max(vec2(1.0), uVisDocRect.zw);
    vec4 s = texture(uTex, topToFboUv(topUv));
    vec3 wCol = i == 0 ? vec3(1.0, 0.15, 0.05)
              : i == 1 ? vec3(0.75, 0.85, 0.1)
              : i == 2 ? vec3(0.15, 1.0, 0.35)
              : i == 3 ? vec3(0.1, 0.75, 0.95)
              : vec3(0.35, 0.15, 1.0);
    vec3 straight = s.a > 0.0005 ? clamp(s.rgb / s.a, 0.0, 1.0) : vec3(0.0);
    accRgb += straight * wCol * s.a;
    accA += s.a;
    weightSum += wCol * max(0.001, s.a);
  }

  float resA = clamp(accA / 5.0, 0.0, 1.0);
  vec3 resStraight = weightSum.r > 0.001 ? clamp(accRgb / max(vec3(0.001), weightSum), 0.0, 1.0) : vec3(0.0);
  vec3 origStraight = orig.a > 0.0005 ? clamp(orig.rgb / orig.a, 0.0, 1.0) : vec3(0.0);

  vec3 finalStraight = mix(origStraight, resStraight, uMix);
  float finalA = mix(orig.a, resA, uMix);
  outColor = vec4(finalStraight * finalA, finalA);
}`;

// 10. Bokeh / Lens Blur (True Optical Aperture Diaphragm Kernel, Never Gaussian Fallback)
export const FILTER_BOKEH_BLUR_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uDepthTex;
uniform vec4 uVisDocRect;
uniform vec2 uDocSize;
uniform float uRadiusPx; // 1..60 px
uniform int uApertureShape; // 0=circle,1=hexagon,2=octagon,3=anamorphic,4=heart,5=star
uniform float uBladeRotRad;
uniform float uBladeCurvature; // 0..1
uniform float uHighlightBoost; // 0..3
uniform float uHighlightThresh; // 0..1
uniform int uTapCount; // 24, 44, or 64 (capped <= 64)
uniform float uEdgeOcclusion; // 0..1
uniform int uDepthSource; // 0=uniform, 1=layer, 2=focal-mask
uniform float uInvertDepth;
uniform float uFocalDist; // 0..1
uniform float uFocalRange; // 0.05..1
uniform vec2 uFocusCenter; // 0..1
uniform float uFocusRadius; // 0.05..1
in vec2 vUv;
out vec4 outColor;

vec2 topToFboUv(vec2 topUv) {
  return clamp(vec2(topUv.x, 1.0 - topUv.y), vec2(0.0005), vec2(0.9995));
}

float polyRadialLimit(float ang, float sides, float curvature) {
  float seg = 6.2831853 / sides;
  float a = mod(ang + seg * 0.5, seg) - seg * 0.5;
  float poly = cos(seg * 0.5) / max(0.25, cos(a));
  return mix(poly, 1.0, curvature * 0.85);
}

bool insideAperture(vec2 d, int shape, float rotRad, float curvature) {
  float ca = cos(rotRad);
  float sa = sin(rotRad);
  vec2 p = vec2(d.x * ca + d.y * sa, -d.x * sa + d.y * ca);
  float r = length(p);
  if (r < 0.001) return true;
  float ang = atan(p.y, p.x);

  if (shape == 0) {
    return r <= 1.0;
  } else if (shape == 1) {
    return r <= polyRadialLimit(ang, 6.0, curvature);
  } else if (shape == 2) {
    return r <= polyRadialLimit(ang, 8.0, curvature);
  } else if (shape == 3) {
    vec2 ap = vec2(p.x * 1.75, p.y * 0.82);
    return length(ap) <= 1.0;
  } else if (shape == 4) {
    vec2 hp = vec2(p.x * 1.2, -p.y * 1.2 + 0.15);
    float a = hp.x * hp.x + hp.y * hp.y - 0.65;
    float f = a * a * a - hp.x * hp.x * hp.y * hp.y * hp.y * 1.8;
    return f <= 0.0;
  } else {
    float seg = 6.2831853 / 5.0;
    float a = abs(mod(ang + seg * 0.5, seg) - seg * 0.5);
    float starLimit = mix(0.48, 1.0, pow(max(0.0, cos(a * 2.5)), 1.6));
    return r <= mix(starLimit, 1.0, curvature * 0.45);
  }
}

void main() {
  vec2 fuv = topToFboUv(vUv);
  vec4 centerPx = texture(uTex, fuv);

  float coc = 1.0;
  if (uDepthSource == 1) {
    vec4 dSample = texture(uDepthTex, fuv);
    float depthVal = dSample.a > 0.001 ? dot(dSample.rgb / dSample.a, vec3(0.299, 0.587, 0.114)) : 0.0;
    if (uInvertDepth > 0.5) depthVal = 1.0 - depthVal;
    coc = smoothstep(uFocalRange * 0.2, uFocalRange, abs(depthVal - uFocalDist));
  } else if (uDepthSource == 2) {
    vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
    vec2 normPos = docPos / max(vec2(1.0), uDocSize);
    float aspect = uDocSize.x / max(1.0, uDocSize.y);
    float dist = length(vec2((normPos.x - uFocusCenter.x) * aspect, normPos.y - uFocusCenter.y));
    float dVal = clamp(dist / max(0.05, uFocusRadius), 0.0, 2.0);
    if (uInvertDepth > 0.5) dVal = max(0.0, 1.5 - dVal);
    coc = smoothstep(0.35, 0.35 + max(0.08, uFocalRange), dVal);
  }

  float effRadius = uRadiusPx * coc;
  if (effRadius <= 0.35) {
    outColor = centerPx;
    return;
  }

  vec2 uvPerPx = 1.0 / max(vec2(1.0), uVisDocRect.zw);
  float centerLum = centerPx.a > 0.001 ? dot(centerPx.rgb / centerPx.a, vec3(0.2126, 0.7152, 0.0722)) : 0.0;

  vec3 accRgb = vec3(0.0);
  float accA = 0.0;
  float totalW = 0.0;
  float totalAlphaW = 0.0;

  const float GOLDEN_ANGLE = 2.39996323;
  for (int i = 0; i < 64; i++) {
    if (i >= uTapCount) break;
    float frac = (float(i) + 0.5) / float(uTapCount);
    float rNorm = sqrt(frac);
    float theta = float(i) * GOLDEN_ANGLE;
    vec2 diskPt = vec2(cos(theta), sin(theta)) * rNorm;
    if (!insideAperture(diskPt, uApertureShape, uBladeRotRad, uBladeCurvature)) {
      continue;
    }
    vec2 sampleTopUv = vUv + diskPt * effRadius * uvPerPx;
    vec4 s = texture(uTex, topToFboUv(sampleTopUv));
    float lum = s.a > 0.001 ? dot(s.rgb / s.a, vec3(0.2126, 0.7152, 0.0722)) : 0.0;

    float excess = max(0.0, lum - uHighlightThresh) / max(0.05, 1.0 - uHighlightThresh);
    float specW = 1.0 + uHighlightBoost * excess * excess * 4.0;

    float lumDiff = max(0.0, centerLum - lum);
    float occW = 1.0 - uEdgeOcclusion * 0.65 * lumDiff * step(0.01, centerPx.a);
    float tapW = max(0.05, specW * occW);

    accRgb += s.rgb * tapW;
    accA += s.a * tapW;
    totalW += tapW * max(0.0001, s.a);
    totalAlphaW += tapW;
  }

  if (totalAlphaW <= 0.0001) {
    outColor = centerPx;
    return;
  }
  float outA = clamp(accA / totalAlphaW, 0.0, 1.0);
  vec3 straight = totalW > 0.0001 ? clamp(accRgb / totalW, 0.0, 1.0) : vec3(0.0);
  outColor = vec4(straight * outA, outA);
}`;

// 11. Glassmorphism (True Backdrop Sampling + Refraction + Frost + Rim + Specular + Shadow)
export const FILTER_GLASSMORPHISM_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uShapeTex;
uniform sampler2D uBlurredBackdropTex;
uniform sampler2D uShadowTex;
uniform vec4 uVisDocRect;
uniform float uEdgeBevelPx;
uniform float uRefraction; // 0..1
uniform float uSaturation; // 0.5..2.0
uniform float uBrightness; // -0.5..0.5
uniform vec3 uTintColor;
uniform float uTintOpacity; // 0..0.95
uniform float uFrostedGrain; // 0..1
uniform float uRimWidthPx; // 0..12
uniform float uRimIntensity; // 0..1
uniform vec3 uRimColor;
uniform float uSpecularAngleRad;
uniform float uSpecularIntensity; // 0..1
uniform float uShadowEnabled; // 0 or 1
uniform float uShadowOpacity; // 0..1
in vec2 vUv;
out vec4 outColor;

vec2 topToFboUv(vec2 topUv) {
  return clamp(vec2(topUv.x, 1.0 - topUv.y), vec2(0.0005), vec2(0.9995));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec2 fuv = topToFboUv(vUv);
  vec4 shape = texture(uShapeTex, fuv);
  float shapeA = shape.a;
  vec2 pxStep = 1.0 / max(vec2(1.0), uVisDocRect.zw);

  if (shapeA <= 0.001) {
    if (uShadowEnabled > 0.5) {
      float shA = clamp(texture(uShadowTex, fuv).a * uShadowOpacity, 0.0, 1.0);
      outColor = vec4(0.0, 0.0, 0.0, shA);
      return;
    }
    outColor = vec4(0.0);
    return;
  }

  float bevelR = max(1.0, uEdgeBevelPx);
  float aL = texture(uShapeTex, topToFboUv(vUv - vec2(pxStep.x * bevelR * 0.5, 0.0))).a;
  float aR = texture(uShapeTex, topToFboUv(vUv + vec2(pxStep.x * bevelR * 0.5, 0.0))).a;
  float aU = texture(uShapeTex, topToFboUv(vUv - vec2(0.0, pxStep.y * bevelR * 0.5))).a;
  float aD = texture(uShapeTex, topToFboUv(vUv + vec2(0.0, pxStep.y * bevelR * 0.5))).a;

  vec2 grad = vec2(aL - aR, aU - aD);
  float edgeBand = clamp(length(grad) * 1.8, 0.0, 1.0) * shapeA;

  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  vec2 microJitter = vec2(hash12(docPos) - 0.5, hash12(docPos + vec2(17.1, 31.7)) - 0.5) * uFrostedGrain * 3.5;
  vec2 refractOffsetPx = grad * (uRefraction * bevelR * 1.45) + microJitter;
  vec2 refractedTopUv = vUv + refractOffsetPx * pxStep;

  vec4 bgBlur = texture(uBlurredBackdropTex, topToFboUv(refractedTopUv));
  float hasBg = clamp(bgBlur.a, 0.0, 1.0);
  vec3 bgRaw = bgBlur.a > 0.001 ? clamp(bgBlur.rgb / bgBlur.a, 0.0, 1.0) : uTintColor;
  vec3 ambientFrost = mix(vec3(0.94, 0.97, 1.0), uTintColor, 0.45);
  vec3 bgStraight = mix(ambientFrost, bgRaw, hasBg);

  float luma = dot(bgStraight, vec3(0.2126, 0.7152, 0.0722));
  vec3 satCol = clamp(mix(vec3(luma), bgStraight, uSaturation) + vec3(uBrightness), 0.0, 1.0);

  vec3 tinted = mix(satCol, uTintColor, uTintOpacity);
  float frostNoise = (hash12(floor(docPos)) - 0.5) * 0.14 * uFrostedGrain;
  tinted = clamp(tinted + vec3(frostNoise), 0.0, 1.0);

  vec2 specDir = vec2(cos(uSpecularAngleRad), sin(uSpecularAngleRad));
  float normalSpec = dot(normalize(grad + vec2(0.0001)), specDir) * 0.5 + 0.5;
  float diagSheen = smoothstep(0.15, 0.88, dot(vUv - 0.5, specDir) + 0.5) * 0.35;
  tinted = clamp(tinted + vec3(uSpecularIntensity * (diagSheen + edgeBand * normalSpec * 0.55)), 0.0, 1.0);

  float rimPx = max(0.5, uRimWidthPx);
  float rimL = texture(uShapeTex, topToFboUv(vUv - vec2(pxStep.x * rimPx, 0.0))).a;
  float rimR = texture(uShapeTex, topToFboUv(vUv + vec2(pxStep.x * rimPx, 0.0))).a;
  float rimU = texture(uShapeTex, topToFboUv(vUv - vec2(0.0, pxStep.y * rimPx))).a;
  float rimD = texture(uShapeTex, topToFboUv(vUv + vec2(0.0, pxStep.y * rimPx))).a;
  float minNeigh = min(min(rimL, rimR), min(rimU, rimD));
  float rimMask = clamp((shapeA - minNeigh) * 1.45, 0.0, 1.0) * shapeA;
  float dirRimBoost = mix(0.45, 1.25, clamp(dot(grad * -1.0, specDir) + 0.5, 0.0, 1.0));
  vec3 glassRgb = clamp(mix(tinted, uRimColor, clamp(rimMask * uRimIntensity * dirRimBoost, 0.0, 1.0)), 0.0, 1.0);

  float baseGlassAlpha = mix(clamp(max(uTintOpacity * 1.65, 0.28), 0.16, 0.88), 1.0, hasBg);
  float rimBoostA = rimMask * uRimIntensity * 0.65;
  float glassCov = shapeA * clamp(max(baseGlassAlpha, rimBoostA), 0.0, 1.0);
  if (uShadowEnabled > 0.5 && shapeA < 0.999) {
    float shA = clamp(texture(uShadowTex, fuv).a * uShadowOpacity * (1.0 - shapeA), 0.0, 1.0);
    float totalA = clamp(glassCov + shA * (1.0 - glassCov), 0.0, 1.0);
    outColor = vec4(glassRgb * glassCov, totalA);
    return;
  }

  outColor = vec4(glassRgb * glassCov, glassCov);
}`;

export const FILTER_GLASS_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex, uMap;
uniform vec4 uVisDocRect, uTile, uWarp;
in vec2 vUv;
out vec4 outColor;
void main() {
  vec2 d = uVisDocRect.xy + vUv * uVisDocRect.zw - uTile.xy;
  float falloff = max(0., 1. - length(d) / uWarp.z);
  float a = uWarp.x + uWarp.y * falloff * falloff;
  vec2 axis = vec2(cos(a), sin(a));
  vec2 tangent = vec2(-axis.y, axis.x);
  vec2 uv = vec2(dot(d, axis), dot(d, tangent)) / uTile.zw + 0.5;
  float shift = (texture(uMap, uv).r * 2. - 1.) * uWarp.w;
  vec2 q = vUv + shift * axis / uVisDocRect.zw;
  outColor = texture(uTex, vec2(q.x, 1. - q.y));
}
`;
