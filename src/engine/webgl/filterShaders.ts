import { BLEND_FUNCTIONS_GLSL } from './shaders';

/**
 * Shared final composite pass for Smart Filters:
 * composites `uFilteredTex` over `uDstTex` using W3C `uBlendMode`, `uOpacity`, and `uBlendLinear`,
 * respecting premultiplied alpha.
 */
export const FILTER_BLEND_OUTPUT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uDstTex;
uniform sampler2D uFilteredTex;
uniform int uBlendMode;
uniform float uOpacity;
in vec2 vUv;
out vec4 outColor;
${BLEND_FUNCTIONS_GLSL}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  vec4 dst = texture(uDstTex, fboUv);
  vec4 src = texture(uFilteredTex, fboUv);
  if (uBlendMode == 0 && uOpacity >= 0.999) {
    outColor = src;
    return;
  }
  vec4 mixed = mix(dst, src, clamp(uOpacity, 0.0, 1.0));
  if (uBlendMode == 0) {
    outColor = mixed;
    return;
  }
  // Blend RGB in straight alpha while preserving filtered alpha * opacity transition
  float outA = mix(dst.a, src.a, clamp(uOpacity, 0.0, 1.0));
  vec3 cb = dst.a > 0.0001 ? clamp(dst.rgb / dst.a, 0.0, 1.0) : vec3(0.0);
  vec3 cs = src.a > 0.0001 ? clamp(src.rgb / src.a, 0.0, 1.0) : vec3(0.0);
  if (uBlendLinear > 0.5) {
    vec3 bl = linearToSrgb(applyBlendMode(srgbToLinear(cb), srgbToLinear(cs), uBlendMode));
    vec3 finalRgb = mix(cb, bl, clamp(uOpacity, 0.0, 1.0));
    outColor = vec4(finalRgb * outA, outA);
  } else {
    vec3 bl = applyBlendMode(cb, cs, uBlendMode);
    vec3 finalRgb = mix(cb, bl, clamp(uOpacity, 0.0, 1.0));
    outColor = vec4(finalRgb * outA, outA);
  }
}`;

/**
 * Separable Gaussian Blur pass (1D horizontal or vertical) on premultiplied RGBA.
 * Supports edge modes: 0 = clamp, 1 = transparent, 2 = mirror.
 * Quality taps controlled via uTapCount (e.g. 9, 15, 23).
 */
export const FILTER_GAUSSIAN_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexelStep; // (1/w, 0) or (0, 1/h)
uniform float uRadiusPx;
uniform int uEdgeMode; // 0=clamp, 1=transparent, 2=mirror
uniform int uTapHalf; // 4..24
in vec2 vUv;
out vec4 outColor;

vec4 sampleEdge(vec2 uv) {
  if (uv.x >= 0.0 && uv.x <= 1.0 && uv.y >= 0.0 && uv.y <= 1.0) {
    return texture(uTex, uv);
  }
  if (uEdgeMode == 1) {
    return vec4(0.0);
  }
  if (uEdgeMode == 2) {
    vec2 m = abs(mod(uv, 2.0));
    m = mix(m, 2.0 - m, step(1.0, m));
    return texture(uTex, clamp(m, 0.0, 1.0));
  }
  return texture(uTex, clamp(uv, 0.0, 1.0));
}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  if (uRadiusPx <= 0.15) {
    outColor = texture(uTex, fboUv);
    return;
  }
  float sigma = max(0.35, uRadiusPx * 0.5);
  int halfTaps = max(2, min(24, uTapHalf));
  float stepSpan = max(0.25, (sigma * 2.5) / float(halfTaps));

  vec4 sum = texture(uTex, fboUv);
  float wSum = 1.0;
  for (int i = 1; i <= 24; i++) {
    if (i > halfTaps) break;
    float offPx = float(i) * stepSpan;
    float w = exp(-(offPx * offPx) / (2.0 * sigma * sigma));
    vec2 duv = uTexelStep * offPx;
    sum += sampleEdge(fboUv + duv) * w;
    sum += sampleEdge(fboUv - duv) * w;
    wSum += 2.0 * w;
  }
  outColor = sum / max(0.0001, wSum);
}`;

/**
 * Motion Blur: 0=Linear, 1=Radial, 2=Zoom in document-space coordinates.
 */
export const FILTER_MOTION_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uVisDocRect; // (docX, docY, docW, docH)
uniform vec2 uDocSize;
uniform int uMode; // 0=linear, 1=radial, 2=zoom
uniform float uDistance;
uniform float uAngleRad;
uniform vec2 uCenterNorm; // (0..1, 0..1)
uniform int uSamples; // 6..64
uniform float uBalance; // -1..1
in vec2 vUv;
out vec4 outColor;

vec2 docToFboUv(vec2 docPos) {
  vec2 uv = (docPos - uVisDocRect.xy) / max(vec2(1e-4), uVisDocRect.zw);
  return vec2(uv.x, 1.0 - uv.y);
}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  if (uDistance <= 0.25) {
    outColor = texture(uTex, fboUv);
    return;
  }
  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  vec2 centerDoc = uCenterNorm * uDocSize;
  int count = max(5, min(64, uSamples));
  float tMin = -0.5 + uBalance * 0.5;
  float tMax = 0.5 + uBalance * 0.5;
  float maxDiag = max(1.0, length(uDocSize) * 0.5);

  vec4 sum = vec4(0.0);
  float wSum = 0.0;

  vec2 linVec = vec2(cos(uAngleRad), sin(uAngleRad)) * uDistance;
  vec2 rel = docPos - centerDoc;
  float rDist = length(rel);
  float maxTheta = (uDistance / 250.0) * 0.85 * min(1.25, rDist / (maxDiag * 0.35) + 0.12);
  float zoomSpan = (uDistance / 250.0) * 0.55;

  for (int i = 0; i < 64; i++) {
    if (i >= count) break;
    float u = count == 1 ? 0.0 : float(i) / float(count - 1);
    float t = mix(tMin, tMax, u);
    float w = 1.0 - abs(u * 2.0 - 1.0) * 0.35;

    vec2 sampleDoc = docPos;
    if (uMode == 0) {
      sampleDoc = docPos + linVec * t;
    } else if (uMode == 1) {
      float th = maxTheta * t;
      float c = cos(th);
      float s = sin(th);
      sampleDoc = centerDoc + vec2(rel.x * c - rel.y * s, rel.x * s + rel.y * c);
    } else {
      sampleDoc = centerDoc + rel * (1.0 - zoomSpan * t);
    }

    vec2 suv = clamp(docToFboUv(sampleDoc), 0.0, 1.0);
    sum += texture(uTex, suv) * w;
    wSum += w;
  }

  outColor = sum / max(0.0001, wSum);
}`;

/**
 * Smart Sharpen: uses original `uTex` + Gaussian-blurred `uBlurTex` to apply perceptual sharpening
 * with detail threshold, edge protection, halo overshoot clamping, and noise guard.
 */
export const FILTER_SMART_SHARPEN_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uBlurTex;
uniform vec2 uTexelSize; // (1/w, 1/h)
uniform float uAmount; // 0..3.0
uniform float uThreshold; // 0..0.25
uniform float uEdgeProt; // 0..1
uniform float uHaloRed; // 0..1
uniform float uNoiseGuard; // 0..1
in vec2 vUv;
out vec4 outColor;

float lumAtUv(vec2 uv) {
  vec4 c = texture(uTex, clamp(uv, 0.0, 1.0));
  vec3 s = c.a > 0.0001 ? c.rgb / c.a : vec3(0.0);
  return dot(s, vec3(0.2126, 0.7152, 0.0722));
}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  vec4 origP = texture(uTex, fboUv);
  if (origP.a <= 0.0001 || uAmount <= 0.001) {
    outColor = origP;
    return;
  }
  vec4 blurP = texture(uBlurTex, fboUv);
  vec3 s = clamp(origP.rgb / origP.a, 0.0, 1.0);
  vec3 b = blurP.a > 0.0001 ? clamp(blurP.rgb / blurP.a, 0.0, 1.0) : s;

  float lumS = dot(s, vec3(0.2126, 0.7152, 0.0722));
  float lumB = dot(b, vec3(0.2126, 0.7152, 0.0722));
  float diffL = lumS - lumB;

  float lN = lumAtUv(fboUv + vec2(0.0, uTexelSize.y));
  float lS = lumAtUv(fboUv - vec2(0.0, uTexelSize.y));
  float lW = lumAtUv(fboUv - vec2(uTexelSize.x, 0.0));
  float lE = lumAtUv(fboUv + vec2(uTexelSize.x, 0.0));
  float grad = length(vec2(lE - lW, lS - lN));

  float minN = min(lumS, min(min(lN, lS), min(lW, lE)));
  float maxN = max(lumS, max(max(lN, lS), max(lW, lE)));

  float effThresh = uThreshold + uNoiseGuard * 0.045;
  float absD = abs(diffL);
  float gain = 0.0;
  if (absD > effThresh) {
    float ramp = clamp((absD - effThresh) / max(0.015, effThresh + 0.03), 0.0, 1.0);
    float edgeDamp = 1.0 - uEdgeProt * clamp((grad - 0.14) * 3.0, 0.0, 1.0) * 0.72;
    gain = uAmount * ramp * edgeDamp;
  }

  vec3 dRgb = (s - b) * gain;
  if (uHaloRed > 0.01) {
    float allowUp = (maxN - lumS) + (1.0 - uHaloRed) * 0.35 + 0.03;
    float allowDown = (lumS - minN) + (1.0 - uHaloRed) * 0.35 + 0.03;
    float dLum = dot(dRgb, vec3(0.2126, 0.7152, 0.0722));
    if (dLum > allowUp && dLum > 0.00001) {
      dRgb *= allowUp / dLum;
    } else if (dLum < -allowDown && dLum < -0.00001) {
      dRgb *= allowDown / -dLum;
    }
  }

  vec3 outStraight = clamp(s + dRgb, 0.0, 1.0);
  outColor = vec4(outStraight * origP.a, origP.a);
}`;

/**
 * Reduce Noise: YCbCr bilateral denoising with independent luminance & chrominance strength.
 */
export const FILTER_REDUCE_NOISE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec2 uTexelSize;
uniform float uLumStr; // 0..1
uniform float uChromaStr; // 0..1
uniform float uDetailPres; // 0..1
uniform float uEdgePres; // 0..1
uniform int uRadius; // 1..3
in vec2 vUv;
out vec4 outColor;

vec3 rgbToYcbcr(vec3 c) {
  float y = dot(c, vec3(0.299, 0.587, 0.114));
  float cb = (c.b - y) * 0.564;
  float cr = (c.r - y) * 0.713;
  return vec3(y, cb, cr);
}

vec3 ycbcrToRgb(vec3 ycc) {
  float r = ycc.x + 1.403 * ycc.z;
  float b = ycc.x + 1.773 * ycc.y;
  float g = ycc.x - 0.714 * ycc.z - 0.344 * ycc.y;
  return clamp(vec3(r, g, b), 0.0, 1.0);
}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  vec4 origP = texture(uTex, fboUv);
  if (origP.a <= 0.0001 || (uLumStr <= 0.005 && uChromaStr <= 0.005)) {
    outColor = origP;
    return;
  }
  vec3 centerRgb = clamp(origP.rgb / origP.a, 0.0, 1.0);
  vec3 centerYcc = rgbToYcbcr(centerRgb);

  int rad = max(1, min(3, uRadius));
  float sigmaY = max(0.005, (0.02 + uLumStr * 0.22) * (1.0 - uEdgePres * 0.62));
  float sigmaC = max(0.008, (0.03 + uChromaStr * 0.34) * (1.0 - uEdgePres * 0.35));
  float inv2SigY = 1.0 / (2.0 * sigmaY * sigmaY);
  float inv2SigC = 1.0 / (2.0 * sigmaC * sigmaC);
  float inv2Spatial = 1.0 / (2.0 * pow(max(1.0, float(rad) * 0.85), 2.0));

  float sumY = 0.0;
  float wSumY = 0.0;
  vec2 sumC = vec2(0.0);
  float wSumC = 0.0;

  for (int ky = -3; ky <= 3; ky++) {
    if (abs(ky) > rad) continue;
    for (int kx = -3; kx <= 3; kx++) {
      if (abs(kx) > rad) continue;
      vec2 suv = clamp(fboUv + vec2(float(kx), float(ky)) * uTexelSize, 0.0, 1.0);
      vec4 np = texture(uTex, suv);
      if (np.a <= 0.0001) continue;
      vec3 nYcc = rgbToYcbcr(clamp(np.rgb / np.a, 0.0, 1.0));
      float ws = exp(-float(kx * kx + ky * ky) * inv2Spatial);
      float dy = nYcc.x - centerYcc.x;
      vec2 dc = nYcc.yz - centerYcc.yz;
      float wy = ws * exp(-(dy * dy) * inv2SigY);
      float wc = ws * exp(-(dot(dc, dc) + dy * dy * 0.25) * inv2SigC);
      sumY += nYcc.x * wy;
      wSumY += wy;
      sumC += nYcc.yz * wc;
      wSumC += wc;
    }
  }

  float denY = wSumY > 0.0 ? sumY / wSumY : centerYcc.x;
  vec2 denC = wSumC > 0.0 ? sumC / wSumC : centerYcc.yz;
  float presMix = uDetailPres * 0.45 * (1.0 - uLumStr * 0.5);
  float finalY = mix(denY, centerYcc.x, presMix);

  vec3 outYcc = vec3(
    mix(centerYcc.x, finalY, uLumStr),
    mix(centerYcc.yz, denC, uChromaStr)
  );
  vec3 outRgb = ycbcrToRgb(outYcc);
  outColor = vec4(outRgb * origP.a, origP.a);
}`;

/**
 * Bloom Pass 1: Bright-pass extraction with soft knee, saturation, and optional glow tint.
 */
export const FILTER_BLOOM_EXTRACT_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform float uThreshold; // 0..1
uniform float uSoftness; // 0..1
uniform float uSaturation; // 0..2
uniform float uTintEnabled;
uniform vec3 uTintColor;
in vec2 vUv;
out vec4 outColor;

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  vec4 p = texture(uTex, fboUv);
  if (p.a <= 0.0001) {
    outColor = vec4(0.0);
    return;
  }
  vec3 rgb = clamp(p.rgb / p.a, 0.0, 1.0);
  float lum = max(max(rgb.r, rgb.g), rgb.b) * 0.55 + dot(rgb, vec3(0.2126, 0.7152, 0.0722)) * 0.45;
  float knee = uThreshold * max(0.02, uSoftness * 0.45) + 0.0001;
  float rq = clamp((lum - uThreshold + knee) / (2.0 * knee), 0.0, 1.0);
  float softC = rq * rq * knee;
  float hardC = max(0.0, lum - uThreshold);
  float weight = max(hardC, softC) / max(0.0001, lum);

  vec3 b = rgb * weight;
  float bLum = dot(b, vec3(0.2126, 0.7152, 0.0722));
  b = max(vec3(0.0), mix(vec3(bLum), b, uSaturation));
  if (uTintEnabled > 0.5) {
    b *= uTintColor;
  }
  outColor = vec4(b * p.a, p.a * clamp(weight * 1.4, 0.0, 1.0));
}`;

/**
 * Bloom Pass 2: Multi-res recombination with soft shoulder highlight protection.
 */
export const FILTER_BLOOM_COMPOSITE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uOrigTex;
uniform sampler2D uBloomTightTex;
uniform sampler2D uBloomWideTex;
uniform float uIntensity; // 0..2
uniform float uMix; // 0..1
in vec2 vUv;
out vec4 outColor;

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  vec4 orig = texture(uOrigTex, fboUv);
  vec4 tight = texture(uBloomTightTex, fboUv);
  vec4 wide = texture(uBloomWideTex, fboUv);
  vec4 glow = (tight * 0.45 + wide * 0.85) * uIntensity;

  vec3 comp = orig.rgb + glow.rgb;
  vec3 softRgb = comp / (1.0 + max(vec3(0.0), comp - 0.85) * 0.65);
  float outA = max(orig.a, clamp(orig.a + glow.a * (1.0 - orig.a), 0.0, 1.0));
  outColor = mix(orig, vec4(softRgb, outA), clamp(uMix, 0.0, 1.0));
}`;

/**
 * Mosaic / Pixelate: Document-space geometric tessellation (square, rectangle, hexagon)
 * independent of zoom/pan.
 */
export const FILTER_MEDIAN_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform int uRadius;
out vec4 outColor;

void main() {
  ivec2 last = textureSize(uTex, 0) - 1;
  ivec2 center = ivec2(gl_FragCoord.xy);
  int side = 2 * uRadius + 1;
  vec4 rank = vec4(float(side * side / 2));
  // Binary selection for all four 8-bit channels in parallel.
  vec4 lo = vec4(0.0);
  for (int bit = 128; bit > 0; bit /= 2) {
    vec4 split = lo + float(bit);
    vec4 below = vec4(0.0);
    for (int y = -uRadius; y <= uRadius; y++) {
      for (int x = -uRadius; x <= uRadius; x++) {
        ivec2 pos = clamp(center + ivec2(x, y), ivec2(0), last);
        vec4 v = round(texelFetch(uTex, pos, 0) * 255.0);
        below += vec4(lessThan(v, split));
      }
    }
    lo = mix(lo, split, lessThanEqual(below, rank));
  }
  outColor = lo / 255.0;
}
`;

export const FILTER_MOSAIC_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uVisDocRect; // (docX, docY, docW, docH)
uniform vec2 uDocSize;
uniform int uMode; // 0=square, 1=rectangle, 2=hexagon
uniform vec2 uCellSize; // (cellW, cellH) in doc px
uniform vec2 uOffset;
uniform float uRotRad;
uniform int uCenterOnly; // 1=center, 0=average
in vec2 vUv;
out vec4 outColor;

vec2 docToFboUv(vec2 docPos) {
  vec2 uv = (docPos - uVisDocRect.xy) / max(vec2(1e-4), uVisDocRect.zw);
  return vec2(uv.x, 1.0 - uv.y);
}

vec2 cubeHexRound(float qx, float qy) {
  float x = qx;
  float z = qy;
  float y = -x - z;
  float rx = floor(x + 0.5);
  float ry = floor(y + 0.5);
  float rz = floor(z + 0.5);
  float dx = abs(rx - x);
  float dy = abs(ry - y);
  float dz = abs(rz - z);
  if (dx > dy && dx > dz) rx = -ry - rz;
  else if (dy > dz) ry = -rx - rz;
  else rz = -rx - ry;
  return vec2(rx, rz);
}

vec2 unrotateDoc(vec2 lpos, vec2 docCenter, float c, float s) {
  vec2 shifted = lpos + uOffset;
  return docCenter + vec2(shifted.x * c - shifted.y * s, shifted.x * s + shifted.y * c);
}

void main() {
  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  vec2 docCenter = uDocSize * 0.5;
  float c = cos(uRotRad);
  float s = sin(uRotRad);
  vec2 rel = docPos - docCenter;
  vec2 gpos = vec2(rel.x * c + rel.y * s, -rel.x * s + rel.y * c) - uOffset;

  vec2 centerG = vec2(0.0);
  if (uMode == 2) {
    float SQRT3 = 1.7320508;
    float size = max(2.0, uCellSize.y * 0.58);
    float q = ((SQRT3 / 3.0) * gpos.x - (1.0 / 3.0) * gpos.y) / size;
    float r = ((2.0 / 3.0) * gpos.y) / size;
    vec2 hr = cubeHexRound(q, r);
    centerG = vec2(size * (SQRT3 * hr.x + (SQRT3 * 0.5) * hr.y), size * (1.5 * hr.y));
  } else {
    centerG = (floor(gpos / uCellSize) + 0.5) * uCellSize;
  }

  if (uCenterOnly == 1) {
    vec2 cd = unrotateDoc(centerG, docCenter, c, s);
    outColor = texture(uTex, clamp(docToFboUv(cd), 0.0, 1.0));
    return;
  }

  vec2 off[5];
  off[0] = vec2(0.0);
  off[1] = vec2(-0.28, -0.28) * uCellSize;
  off[2] = vec2(0.28, -0.28) * uCellSize;
  off[3] = vec2(-0.28, 0.28) * uCellSize;
  off[4] = vec2(0.28, 0.28) * uCellSize;

  vec4 sum = vec4(0.0);
  for (int i = 0; i < 5; i++) {
    vec2 sd = unrotateDoc(centerG + off[i], docCenter, c, s);
    sum += texture(uTex, clamp(docToFboUv(sd), 0.0, 1.0));
  }
  outColor = sum * 0.2;
}`;

/**
 * Halftone: Document-space screen dots/lines/squares & graphic CMYK simulation.
 */
export const FILTER_HALFTONE_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform vec4 uVisDocRect;
uniform int uMode; // 0=circle, 1=line, 2=cmyk, 3=square
uniform float uPitch;
uniform float uAngleRad;
uniform float uContrastFactor;
uniform float uSoftness; // 0..1
uniform vec3 uInkColor;
uniform vec3 uPaperColor;
uniform float uPreserveColor;
uniform vec4 uCmykAnglesRad;
uniform float uChannelSep;
in vec2 vUv;
out vec4 outColor;

float evalDotCov(vec2 docPos, float pitch, float angleRad, float intensity, int shapeMode, float soft) {
  float c = cos(angleRad);
  float s = sin(angleRad);
  vec2 uv = vec2(docPos.x * c + docPos.y * s, -docPos.x * s + docPos.y * c) / pitch;
  vec2 f = fract(uv) - 0.5;
  float dist = 0.0;
  float maxR = 0.7071;
  if (shapeMode == 4) {
    int row = int(floor(uv.y * 3.0));
    int cell = int(floor(uv.x + float(row) * 0.37));
    uint h = uint(row) * 1597334677u ^ uint(cell) * 3812015801u;
    float threshold = float((h ^ (h >> 16u)) * 2246822519u) / 4294967296.0;
    return clamp((intensity - threshold) / (0.05 + soft * 0.45) + 0.5, 0.0, 1.0);
  }
  if (shapeMode == 1) {
    dist = abs(f.y);
    maxR = 0.5;
  } else if (shapeMode == 3) {
    dist = max(abs(f.x), abs(f.y));
    maxR = 0.5;
  } else {
    dist = length(f);
    maxR = 0.7071;
  }
  float targetR = sqrt(clamp(intensity, 0.0, 1.0)) * maxR;
  float aa = max(0.025, soft * 0.22 + 1.0 / pitch);
  return smoothstep(targetR + aa * 0.5, targetR - aa * 0.5, dist);
}

float applyContrast(float v) {
  return clamp((v - 0.5) * uContrastFactor + 0.5, 0.0, 1.0);
}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  vec4 p = texture(uTex, fboUv);
  if (p.a <= 0.0001) {
    outColor = vec4(0.0);
    return;
  }
  vec3 rgb = clamp(p.rgb / p.a, 0.0, 1.0);
  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  vec3 outRgb = rgb;

  if (uMode == 2) {
    float kRaw = 1.0 - max(max(rgb.r, rgb.g), rgb.b);
    float invK = (1.0 - kRaw) > 0.0001 ? 1.0 / (1.0 - kRaw) : 0.0;
    float cRaw = clamp((1.0 - rgb.r - kRaw) * invK, 0.0, 1.0);
    float mRaw = clamp((1.0 - rgb.g - kRaw) * invK, 0.0, 1.0);
    float yRaw = clamp((1.0 - rgb.b - kRaw) * invK, 0.0, 1.0);

    float covC = evalDotCov(docPos, uPitch, uCmykAnglesRad.x, applyContrast(cRaw), 0, uSoftness);
    float covM = evalDotCov(docPos, uPitch, uCmykAnglesRad.y, applyContrast(mRaw), 0, uSoftness);
    float covY = evalDotCov(docPos, uPitch, uCmykAnglesRad.z, applyContrast(yRaw), 0, uSoftness);
    float covK = evalDotCov(docPos, uPitch, uCmykAnglesRad.w, applyContrast(kRaw), 0, uSoftness);

    vec3 sub;
    sub.r = uPaperColor.r * (1.0 - covC * 0.92 * uChannelSep) * (1.0 - covM * 0.14 * uChannelSep) * (1.0 - covK);
    sub.g = uPaperColor.g * (1.0 - covM * 0.92 * uChannelSep) * (1.0 - covC * 0.16 * uChannelSep) * (1.0 - covK);
    sub.b = uPaperColor.b * (1.0 - covY * 0.92 * uChannelSep) * (1.0 - covM * 0.12 * uChannelSep) * (1.0 - covK);
    outRgb = mix(rgb, sub, uChannelSep);
  } else {
    float lum = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
    float darkness = applyContrast(1.0 - lum);
    float cov = evalDotCov(docPos - vec2(0.5), uPitch, uAngleRad, darkness, uMode, uSoftness);
    vec3 inkCol = uPreserveColor > 0.5 ? rgb : uInkColor;
    outRgb = mix(uPaperColor, inkCol, cov);
  }

  outColor = vec4(outRgb * p.a, p.a);
}`;

/**
 * Liquify Displacement Warp: Decodes 16-bit packed displacement texture `(R*256+G, B*256+A)`
 * using manual bilinear texelFetch interpolation so RGBA8 carries are never corrupted.
 */
export const FILTER_LIQUIFY_FRAG = `#version 300 es
precision highp float;
uniform sampler2D uTex;
uniform sampler2D uDispTex; // RGBA8 NEAREST, gridW x gridH
uniform vec2 uDispSize;
uniform vec4 uVisDocRect;
uniform vec2 uDocSize;
uniform float uMaxDispPx;
uniform float uMeshIntensity; // 0..1
uniform int uEdgeMode; // 0=clamp, 1=transparent
in vec2 vUv;
out vec4 outColor;

vec2 decodeDispTexel(ivec2 coord, ivec2 maxCoord) {
  ivec2 c = clamp(coord, ivec2(0), maxCoord);
  vec4 t = texelFetch(uDispTex, c, 0);
  float ux = (t.r * 255.0 * 256.0 + t.g * 255.0) / 65535.0;
  float uy = (t.b * 255.0 * 256.0 + t.a * 255.0) / 65535.0;
  return vec2(ux * 2.0 - 1.0, uy * 2.0 - 1.0) * uMaxDispPx;
}

vec2 sampleDisplacementBilinear(vec2 uv01) {
  vec2 g = clamp(uv01, 0.0, 1.0) * (uDispSize - 1.0);
  ivec2 g0 = ivec2(floor(g));
  ivec2 maxCoord = ivec2(uDispSize) - 1;
  vec2 t = g - vec2(g0);
  vec2 d00 = decodeDispTexel(g0, maxCoord);
  vec2 d10 = decodeDispTexel(g0 + ivec2(1, 0), maxCoord);
  vec2 d01 = decodeDispTexel(g0 + ivec2(0, 1), maxCoord);
  vec2 d11 = decodeDispTexel(g0 + ivec2(1, 1), maxCoord);
  return mix(mix(d00, d10, t.x), mix(d01, d11, t.x), t.y);
}

void main() {
  vec2 fboUv = vec2(vUv.x, 1.0 - vUv.y);
  if (uMeshIntensity <= 0.001) {
    outColor = texture(uTex, fboUv);
    return;
  }
  vec2 docPos = uVisDocRect.xy + vUv * uVisDocRect.zw;
  vec2 disp = sampleDisplacementBilinear(docPos / max(vec2(1.0), uDocSize)) * uMeshIntensity;
  vec2 srcDoc = docPos - disp;
  vec2 srcUv01 = (srcDoc - uVisDocRect.xy) / max(vec2(1e-4), uVisDocRect.zw);
  vec2 srcFboUv = vec2(srcUv01.x, 1.0 - srcUv01.y);
  if (uEdgeMode == 1 && (srcFboUv.x < 0.0 || srcFboUv.x > 1.0 || srcFboUv.y < 0.0 || srcFboUv.y > 1.0)) {
    outColor = vec4(0.0);
    return;
  }
  outColor = texture(uTex, clamp(srcFboUv, 0.0, 1.0));
}`;
