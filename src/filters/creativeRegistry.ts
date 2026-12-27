import { DEFAULT_GLASS, validGlassTexture } from './glass';
import {
  AddNoiseData,
  BokehBlurData,
  ChromaticAberrationData,
  DuotoneTritoneData,
  FilterDescriptor,
  FilterQuality,
  GlassmorphismData,
  LensFlareData,
  NeonGlowData,
  PrismDispersionData,
  ProfessionalFilterData,
  RgbGlitchData,
  STAGE1_5_CREATIVE_FILTER_TYPES,
  Stage15CreativeFilterType,
  TiltShiftData,
  VignetteData,
} from './types';

export type Stage15FilterType = Stage15CreativeFilterType;

export function isStage15CreativeFilterType(type: unknown): type is Stage15FilterType {
  return typeof type === 'string' && (STAGE1_5_CREATIVE_FILTER_TYPES as readonly string[]).includes(type);
}

export function isSpecialEffectLayerFilterType(type: unknown): type is 'lens-flare' | 'glassmorphism' {
  return type === 'lens-flare' || type === 'glassmorphism';
}

function clampNum(n: unknown, min: number, max: number, fallback: number): number {
  const num = typeof n === 'number' ? n : Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function safeHex(val: unknown, fallback: string): string {
  if (typeof val === 'string' && /^#[0-9a-fA-F]{6}$/.test(val.trim())) {
    return val.trim().toLowerCase();
  }
  return fallback;
}

function safeQuality(val: unknown, fallback: FilterQuality = 'balanced'): FilterQuality {
  return val === 'fast' || val === 'balanced' || val === 'high' ? val : fallback;
}

function safeLayerIdRef(val: unknown): string | null {
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : null;
}

// ---------- Default Filter Configs (Order 1 -> 11) ----------

export const DEFAULT_CHROMATIC_ABERRATION: ChromaticAberrationData = {
  type: 'chromatic-aberration',
  version: 1,
  mode: 'optical',
  intensity: 65,
  shiftR: 8,
  shiftG: 0,
  shiftB: -8,
  angle: 0,
  centerX: 0.5,
  centerY: 0.5,
  radius: 25,
  softness: 55,
  edgeDistortion: 45,
  mix: 100,
};

export const DEFAULT_ADD_NOISE: AddNoiseData = {
  type: 'add-noise',
  version: 1,
  mode: 'film-grain',
  amount: 26,
  grainSize: 1.35,
  density: 85,
  roughness: 50,
  softness: 28,
  chromaStrength: 22,
  shadowWeight: 115,
  midtoneWeight: 100,
  highlightWeight: 70,
  blendMode: 'overlay',
  opacity: 100,
  seed: 4219,
};

export const DEFAULT_LENS_FLARE: LensFlareData = {
  type: 'lens-flare',
  version: 1,
  centerX: 0.28,
  centerY: 0.28,
  targetX: 0.5,
  targetY: 0.5,
  intensity: 110,
  scale: 1.0,
  exposure: 1.05,
  temperature: 28,
  mainColor: '#ffd99e',
  anamorphicStrength: 48,
  anamorphicWidth: 68,
  starburstRays: 8,
  starburstStrength: 62,
  angle: 12,
  irisCount: 7,
  irisSpacing: 0.85,
  irisSize: 1.0,
  dispersion: 55,
  softness: 45,
  opacity: 100,
  blendMode: 'screen',
  trackBrightest: false,
};

export const DEFAULT_NEON_GLOW: NeonGlowData = {
  type: 'neon-glow',
  version: 1,
  sourceMode: 'silhouette',
  threshold: 45,
  outerRadius: 28,
  innerRadius: 10,
  intensity: 135,
  spread: 32,
  softness: 55,
  color: '#00e5ff',
  secondaryColor: '#ffffff',
  blendMode: 'screen',
  opacity: 100,
  knockoutCore: false,
};

export const DEFAULT_VIGNETTE: VignetteData = {
  type: 'vignette',
  version: 1,
  mode: 'darken',
  intensity: 58,
  radius: 68,
  roundness: 0,
  softness: 55,
  centerX: 0.5,
  centerY: 0.5,
  color: '#080a0f',
  respectAspectRatio: true,
};

export const DEFAULT_DUOTONE_TRITONE: DuotoneTritoneData = {
  type: 'duotone-tritone',
  version: 1,
  mode: 'tritone',
  shadowColor: '#0e172a',
  midtoneColor: '#2563eb',
  highlightColor: '#fef08a',
  midtonePosition: 0.5,
  contrast: 10,
  curveBias: 0,
  interpolation: 'oklab',
  mix: 100,
};

export const DEFAULT_RGB_GLITCH: RgbGlitchData = {
  type: 'rgb-glitch',
  version: 1,
  amount: 55,
  blockSize: 28,
  sliceDisplacement: 34,
  rgbTear: 22,
  scanlineIntensity: 30,
  interferenceDensity: 45,
  digitalNoise: 20,
  verticalGlitch: 15,
  seed: 1337,
  mix: 100,
};

export const DEFAULT_TILT_SHIFT: TiltShiftData = {
  type: 'tilt-shift',
  version: 1,
  mode: 'linear',
  blurRadius: 18,
  angle: 0,
  centerX: 0.5,
  centerY: 0.5,
  focusWidth: 24,
  transitionSoftness: 28,
  saturationBoost: 15,
  contrastBoost: 8,
  quality: 'balanced',
};

export const DEFAULT_PRISM_DISPERSION: PrismDispersionData = {
  type: 'prism-dispersion',
  version: 1,
  mode: 'linear-facets',
  strength: 42,
  dispersion: 68,
  angle: 22,
  centerX: 0.5,
  centerY: 0.5,
  facetCount: 7,
  softness: 42,
  mix: 100,
};

export const DEFAULT_BOKEH_BLUR: BokehBlurData = {
  type: 'bokeh-blur',
  version: 1,
  radius: 16,
  apertureShape: 'hexagon',
  bladeRotation: 0,
  bladeCurvature: 22,
  highlightBoost: 115,
  highlightThreshold: 62,
  quality: 'balanced',
  edgeOcclusion: 55,
  depthSource: 'uniform',
  sourceLayerId: null,
  invertDepth: false,
  focalDistance: 50,
  focalRange: 30,
  focusCenterX: 0.5,
  focusCenterY: 0.5,
  focusRadius: 35,
};

export const DEFAULT_GLASSMORPHISM: GlassmorphismData = {
  type: 'glassmorphism',
  version: 1,
  blurRadius: 22,
  refraction: 38,
  edgeBevel: 14,
  saturation: 122,
  brightness: 6,
  tintColor: '#e6f4ff',
  tintOpacity: 18,
  frostedGrain: 14,
  rimWidth: 2.5,
  rimIntensity: 78,
  rimColor: '#ffffff',
  specularAngle: -38,
  specularIntensity: 48,
  shadowEnabled: true,
  shadowOpacity: 28,
  shadowBlur: 24,
  shadowOffsetY: 10,
};

export function createDefaultCreativeFilterData(type: Stage15FilterType): ProfessionalFilterData {
  switch (type) {
    case 'chromatic-aberration':
      return { ...DEFAULT_CHROMATIC_ABERRATION };
    case 'add-noise':
      return { ...DEFAULT_ADD_NOISE };
    case 'lens-flare':
      return { ...DEFAULT_LENS_FLARE };
    case 'neon-glow':
      return { ...DEFAULT_NEON_GLOW };
    case 'vignette':
      return { ...DEFAULT_VIGNETTE };
    case 'duotone-tritone':
      return { ...DEFAULT_DUOTONE_TRITONE };
    case 'glass':
      return { ...DEFAULT_GLASS };
    case 'rgb-glitch':
      return { ...DEFAULT_RGB_GLITCH };
    case 'tilt-shift':
      return { ...DEFAULT_TILT_SHIFT };
    case 'prism-dispersion':
      return { ...DEFAULT_PRISM_DISPERSION };
    case 'bokeh-blur':
      return { ...DEFAULT_BOKEH_BLUR };
    case 'glassmorphism':
      return { ...DEFAULT_GLASSMORPHISM };
  }
}

export function normalizeCreativeFilterData(
  obj: Record<string, unknown>,
  type: Stage15FilterType
): ProfessionalFilterData {
  switch (type) {
    case 'chromatic-aberration': {
      const mode =
        obj.mode === 'optical' || obj.mode === 'linear' || obj.mode === 'radial' || obj.mode === 'glitch'
          ? obj.mode
          : DEFAULT_CHROMATIC_ABERRATION.mode;
      return {
        type: 'chromatic-aberration',
        version: 1,
        mode,
        intensity: clampNum(obj.intensity, 0, 200, DEFAULT_CHROMATIC_ABERRATION.intensity),
        shiftR: clampNum(obj.shiftR, -50, 50, DEFAULT_CHROMATIC_ABERRATION.shiftR),
        shiftG: clampNum(obj.shiftG, -50, 50, DEFAULT_CHROMATIC_ABERRATION.shiftG),
        shiftB: clampNum(obj.shiftB, -50, 50, DEFAULT_CHROMATIC_ABERRATION.shiftB),
        angle: clampNum(obj.angle, -180, 180, DEFAULT_CHROMATIC_ABERRATION.angle),
        centerX: clampNum(obj.centerX, 0, 1, DEFAULT_CHROMATIC_ABERRATION.centerX),
        centerY: clampNum(obj.centerY, 0, 1, DEFAULT_CHROMATIC_ABERRATION.centerY),
        radius: clampNum(obj.radius, 0, 100, DEFAULT_CHROMATIC_ABERRATION.radius),
        softness: clampNum(obj.softness, 0, 100, DEFAULT_CHROMATIC_ABERRATION.softness),
        edgeDistortion: clampNum(obj.edgeDistortion, 0, 100, DEFAULT_CHROMATIC_ABERRATION.edgeDistortion),
        mix: clampNum(obj.mix, 0, 100, DEFAULT_CHROMATIC_ABERRATION.mix),
      };
    }
    case 'add-noise': {
      const mode =
        obj.mode === 'gaussian' ||
        obj.mode === 'uniform' ||
        obj.mode === 'luminance' ||
        obj.mode === 'chroma' ||
        obj.mode === 'film-grain' ||
        obj.mode === 'digital-iso' ||
        obj.mode === 'sensor-noise' ||
        obj.mode === 'scanned-film'
          ? obj.mode
          : DEFAULT_ADD_NOISE.mode;
      const blendMode =
        obj.blendMode === 'overlay' ||
        obj.blendMode === 'soft-light' ||
        obj.blendMode === 'screen' ||
        obj.blendMode === 'normal'
          ? obj.blendMode
          : DEFAULT_ADD_NOISE.blendMode;
      return {
        type: 'add-noise',
        version: 1,
        mode,
        amount: clampNum(obj.amount, 0, 100, DEFAULT_ADD_NOISE.amount),
        grainSize: clampNum(obj.grainSize, 0.5, 8.0, DEFAULT_ADD_NOISE.grainSize),
        density: clampNum(obj.density, 10, 100, DEFAULT_ADD_NOISE.density),
        roughness: clampNum(obj.roughness, 0, 100, DEFAULT_ADD_NOISE.roughness),
        softness: clampNum(obj.softness, 0, 100, DEFAULT_ADD_NOISE.softness),
        chromaStrength: clampNum(obj.chromaStrength, 0, 100, DEFAULT_ADD_NOISE.chromaStrength),
        shadowWeight: clampNum(obj.shadowWeight, 0, 200, DEFAULT_ADD_NOISE.shadowWeight),
        midtoneWeight: clampNum(obj.midtoneWeight, 0, 200, DEFAULT_ADD_NOISE.midtoneWeight),
        highlightWeight: clampNum(obj.highlightWeight, 0, 200, DEFAULT_ADD_NOISE.highlightWeight),
        blendMode,
        opacity: clampNum(obj.opacity, 0, 100, DEFAULT_ADD_NOISE.opacity),
        seed: Math.round(clampNum(obj.seed, 1, 999999, DEFAULT_ADD_NOISE.seed)),
        ...(typeof obj.stylizedPresetLabel === 'string' && obj.stylizedPresetLabel.trim()
          ? { stylizedPresetLabel: obj.stylizedPresetLabel.trim().slice(0, 80) }
          : {}),
      };
    }
    case 'lens-flare': {
      const blendMode =
        obj.blendMode === 'screen' ||
        obj.blendMode === 'normal' ||
        obj.blendMode === 'color-dodge' ||
        obj.blendMode === 'lighten'
          ? obj.blendMode
          : DEFAULT_LENS_FLARE.blendMode;
      return {
        type: 'lens-flare',
        version: 1,
        centerX: clampNum(obj.centerX, -0.25, 1.25, DEFAULT_LENS_FLARE.centerX),
        centerY: clampNum(obj.centerY, -0.25, 1.25, DEFAULT_LENS_FLARE.centerY),
        targetX: clampNum(obj.targetX, -0.25, 1.25, DEFAULT_LENS_FLARE.targetX),
        targetY: clampNum(obj.targetY, -0.25, 1.25, DEFAULT_LENS_FLARE.targetY),
        intensity: clampNum(obj.intensity, 0, 250, DEFAULT_LENS_FLARE.intensity),
        scale: clampNum(obj.scale, 0.2, 3.0, DEFAULT_LENS_FLARE.scale),
        exposure: clampNum(obj.exposure, 0.2, 3.0, DEFAULT_LENS_FLARE.exposure),
        temperature: clampNum(obj.temperature, -100, 100, DEFAULT_LENS_FLARE.temperature),
        mainColor: safeHex(obj.mainColor, DEFAULT_LENS_FLARE.mainColor),
        anamorphicStrength: clampNum(obj.anamorphicStrength, 0, 200, DEFAULT_LENS_FLARE.anamorphicStrength),
        anamorphicWidth: clampNum(obj.anamorphicWidth, 10, 100, DEFAULT_LENS_FLARE.anamorphicWidth),
        starburstRays: Math.round(clampNum(obj.starburstRays, 0, 16, DEFAULT_LENS_FLARE.starburstRays)),
        starburstStrength: clampNum(obj.starburstStrength, 0, 200, DEFAULT_LENS_FLARE.starburstStrength),
        angle: clampNum(obj.angle, -180, 180, DEFAULT_LENS_FLARE.angle),
        irisCount: Math.round(clampNum(obj.irisCount, 0, 12, DEFAULT_LENS_FLARE.irisCount)),
        irisSpacing: clampNum(obj.irisSpacing, 0.1, 2.0, DEFAULT_LENS_FLARE.irisSpacing),
        irisSize: clampNum(obj.irisSize, 0.2, 2.5, DEFAULT_LENS_FLARE.irisSize),
        dispersion: clampNum(obj.dispersion, 0, 100, DEFAULT_LENS_FLARE.dispersion),
        softness: clampNum(obj.softness, 0, 100, DEFAULT_LENS_FLARE.softness),
        opacity: clampNum(obj.opacity, 0, 100, DEFAULT_LENS_FLARE.opacity),
        blendMode,
        trackBrightest: Boolean(obj.trackBrightest),
      };
    }
    case 'neon-glow': {
      const sourceMode =
        obj.sourceMode === 'silhouette' || obj.sourceMode === 'luminance' || obj.sourceMode === 'both'
          ? obj.sourceMode
          : DEFAULT_NEON_GLOW.sourceMode;
      const blendMode =
        obj.blendMode === 'screen' ||
        obj.blendMode === 'normal' ||
        obj.blendMode === 'color-dodge' ||
        obj.blendMode === 'lighten'
          ? obj.blendMode
          : DEFAULT_NEON_GLOW.blendMode;
      return {
        type: 'neon-glow',
        version: 1,
        sourceMode,
        threshold: clampNum(obj.threshold, 0, 100, DEFAULT_NEON_GLOW.threshold),
        outerRadius: clampNum(obj.outerRadius, 0, 120, DEFAULT_NEON_GLOW.outerRadius),
        innerRadius: clampNum(obj.innerRadius, 0, 60, DEFAULT_NEON_GLOW.innerRadius),
        intensity: clampNum(obj.intensity, 0, 250, DEFAULT_NEON_GLOW.intensity),
        spread: clampNum(obj.spread, 0, 100, DEFAULT_NEON_GLOW.spread),
        softness: clampNum(obj.softness, 0, 100, DEFAULT_NEON_GLOW.softness),
        color: safeHex(obj.color, DEFAULT_NEON_GLOW.color),
        secondaryColor: safeHex(obj.secondaryColor, DEFAULT_NEON_GLOW.secondaryColor),
        blendMode,
        opacity: clampNum(obj.opacity, 0, 100, DEFAULT_NEON_GLOW.opacity),
        knockoutCore: Boolean(obj.knockoutCore),
      };
    }
    case 'vignette': {
      const mode =
        obj.mode === 'darken' || obj.mode === 'lighten' || obj.mode === 'tint'
          ? obj.mode
          : DEFAULT_VIGNETTE.mode;
      return {
        type: 'vignette',
        version: 1,
        mode,
        intensity: clampNum(obj.intensity, 0, 100, DEFAULT_VIGNETTE.intensity),
        radius: clampNum(obj.radius, 10, 120, DEFAULT_VIGNETTE.radius),
        roundness: clampNum(obj.roundness, -100, 100, DEFAULT_VIGNETTE.roundness),
        softness: clampNum(obj.softness, 5, 100, DEFAULT_VIGNETTE.softness),
        centerX: clampNum(obj.centerX, 0, 1, DEFAULT_VIGNETTE.centerX),
        centerY: clampNum(obj.centerY, 0, 1, DEFAULT_VIGNETTE.centerY),
        color: safeHex(obj.color, DEFAULT_VIGNETTE.color),
        respectAspectRatio: obj.respectAspectRatio !== undefined ? Boolean(obj.respectAspectRatio) : true,
      };
    }
    case 'duotone-tritone': {
      const mode = obj.mode === 'duotone' || obj.mode === 'tritone' ? obj.mode : DEFAULT_DUOTONE_TRITONE.mode;
      const interpolation =
        obj.interpolation === 'oklab' || obj.interpolation === 'rgb'
          ? obj.interpolation
          : DEFAULT_DUOTONE_TRITONE.interpolation;
      return {
        type: 'duotone-tritone',
        version: 1,
        mode,
        shadowColor: safeHex(obj.shadowColor, DEFAULT_DUOTONE_TRITONE.shadowColor),
        midtoneColor: safeHex(obj.midtoneColor, DEFAULT_DUOTONE_TRITONE.midtoneColor),
        highlightColor: safeHex(obj.highlightColor, DEFAULT_DUOTONE_TRITONE.highlightColor),
        midtonePosition: clampNum(obj.midtonePosition, 0.1, 0.9, DEFAULT_DUOTONE_TRITONE.midtonePosition),
        contrast: clampNum(obj.contrast, -50, 100, DEFAULT_DUOTONE_TRITONE.contrast),
        curveBias: clampNum(obj.curveBias, -50, 50, DEFAULT_DUOTONE_TRITONE.curveBias),
        interpolation,
        mix: clampNum(obj.mix, 0, 100, DEFAULT_DUOTONE_TRITONE.mix),
      };
    }
    case 'glass':
      return {
        ...DEFAULT_GLASS,
        distortion: clampNum(obj.distortion, 0, 20, DEFAULT_GLASS.distortion),
        smoothness: clampNum(obj.smoothness, 0, 15, DEFAULT_GLASS.smoothness),
        scale: clampNum(obj.scale, 10, 400, 100),
        angle: clampNum(obj.angle, -180, 180, 0),
        twist: clampNum(obj.twist, -360, 360, 0),
        invert: typeof obj.invert === 'boolean' ? obj.invert : true,
        texture: validGlassTexture(obj.texture) ? obj.texture : null,
      };
    case 'rgb-glitch':
      return {
        type: 'rgb-glitch',
        version: 1,
        amount: clampNum(obj.amount, 0, 100, DEFAULT_RGB_GLITCH.amount),
        blockSize: clampNum(obj.blockSize, 4, 120, DEFAULT_RGB_GLITCH.blockSize),
        sliceDisplacement: clampNum(obj.sliceDisplacement, 0, 150, DEFAULT_RGB_GLITCH.sliceDisplacement),
        rgbTear: clampNum(obj.rgbTear, 0, 100, DEFAULT_RGB_GLITCH.rgbTear),
        scanlineIntensity: clampNum(obj.scanlineIntensity, 0, 100, DEFAULT_RGB_GLITCH.scanlineIntensity),
        interferenceDensity: clampNum(obj.interferenceDensity, 0, 100, DEFAULT_RGB_GLITCH.interferenceDensity),
        digitalNoise: clampNum(obj.digitalNoise, 0, 100, DEFAULT_RGB_GLITCH.digitalNoise),
        verticalGlitch: clampNum(obj.verticalGlitch, 0, 100, DEFAULT_RGB_GLITCH.verticalGlitch),
        seed: Math.round(clampNum(obj.seed, 1, 999999, DEFAULT_RGB_GLITCH.seed)),
        mix: clampNum(obj.mix, 0, 100, DEFAULT_RGB_GLITCH.mix),
      };
    case 'tilt-shift': {
      const mode = obj.mode === 'linear' || obj.mode === 'radial' ? obj.mode : DEFAULT_TILT_SHIFT.mode;
      return {
        type: 'tilt-shift',
        version: 1,
        mode,
        blurRadius: clampNum(obj.blurRadius, 0, 80, DEFAULT_TILT_SHIFT.blurRadius),
        angle: clampNum(obj.angle, -180, 180, DEFAULT_TILT_SHIFT.angle),
        centerX: clampNum(obj.centerX, 0, 1, DEFAULT_TILT_SHIFT.centerX),
        centerY: clampNum(obj.centerY, 0, 1, DEFAULT_TILT_SHIFT.centerY),
        focusWidth: clampNum(obj.focusWidth, 2, 80, DEFAULT_TILT_SHIFT.focusWidth),
        transitionSoftness: clampNum(obj.transitionSoftness, 2, 80, DEFAULT_TILT_SHIFT.transitionSoftness),
        saturationBoost: clampNum(obj.saturationBoost, -50, 100, DEFAULT_TILT_SHIFT.saturationBoost),
        contrastBoost: clampNum(obj.contrastBoost, -50, 100, DEFAULT_TILT_SHIFT.contrastBoost),
        quality: safeQuality(obj.quality, DEFAULT_TILT_SHIFT.quality),
      };
    }
    case 'prism-dispersion': {
      const mode =
        obj.mode === 'linear-facets' || obj.mode === 'radial-crystal' || obj.mode === 'kaleido-edge'
          ? obj.mode
          : DEFAULT_PRISM_DISPERSION.mode;
      return {
        type: 'prism-dispersion',
        version: 1,
        mode,
        strength: clampNum(obj.strength, 0, 150, DEFAULT_PRISM_DISPERSION.strength),
        dispersion: clampNum(obj.dispersion, 0, 100, DEFAULT_PRISM_DISPERSION.dispersion),
        angle: clampNum(obj.angle, -180, 180, DEFAULT_PRISM_DISPERSION.angle),
        centerX: clampNum(obj.centerX, 0, 1, DEFAULT_PRISM_DISPERSION.centerX),
        centerY: clampNum(obj.centerY, 0, 1, DEFAULT_PRISM_DISPERSION.centerY),
        facetCount: Math.round(clampNum(obj.facetCount, 2, 24, DEFAULT_PRISM_DISPERSION.facetCount)),
        softness: clampNum(obj.softness, 0, 100, DEFAULT_PRISM_DISPERSION.softness),
        mix: clampNum(obj.mix, 0, 100, DEFAULT_PRISM_DISPERSION.mix),
      };
    }
    case 'bokeh-blur': {
      const apertureShape =
        obj.apertureShape === 'circle' ||
        obj.apertureShape === 'hexagon' ||
        obj.apertureShape === 'octagon' ||
        obj.apertureShape === 'anamorphic' ||
        obj.apertureShape === 'heart' ||
        obj.apertureShape === 'star'
          ? obj.apertureShape
          : DEFAULT_BOKEH_BLUR.apertureShape;
      const depthSource =
        obj.depthSource === 'uniform' || obj.depthSource === 'layer' || obj.depthSource === 'focal-mask'
          ? obj.depthSource
          : DEFAULT_BOKEH_BLUR.depthSource;
      return {
        type: 'bokeh-blur',
        version: 1,
        radius: clampNum(obj.radius, 1, 60, DEFAULT_BOKEH_BLUR.radius),
        apertureShape,
        bladeRotation: clampNum(obj.bladeRotation, -180, 180, DEFAULT_BOKEH_BLUR.bladeRotation),
        bladeCurvature: clampNum(obj.bladeCurvature, 0, 100, DEFAULT_BOKEH_BLUR.bladeCurvature),
        highlightBoost: clampNum(obj.highlightBoost, 0, 300, DEFAULT_BOKEH_BLUR.highlightBoost),
        highlightThreshold: clampNum(obj.highlightThreshold, 0, 100, DEFAULT_BOKEH_BLUR.highlightThreshold),
        quality: safeQuality(obj.quality, DEFAULT_BOKEH_BLUR.quality),
        edgeOcclusion: clampNum(obj.edgeOcclusion, 0, 100, DEFAULT_BOKEH_BLUR.edgeOcclusion),
        depthSource,
        sourceLayerId: safeLayerIdRef(obj.sourceLayerId),
        invertDepth: Boolean(obj.invertDepth),
        focalDistance: clampNum(obj.focalDistance, 0, 100, DEFAULT_BOKEH_BLUR.focalDistance),
        focalRange: clampNum(obj.focalRange, 5, 100, DEFAULT_BOKEH_BLUR.focalRange),
        focusCenterX: clampNum(obj.focusCenterX, 0, 1, DEFAULT_BOKEH_BLUR.focusCenterX),
        focusCenterY: clampNum(obj.focusCenterY, 0, 1, DEFAULT_BOKEH_BLUR.focusCenterY),
        focusRadius: clampNum(obj.focusRadius, 5, 100, DEFAULT_BOKEH_BLUR.focusRadius),
      };
    }
    case 'glassmorphism':
      return {
        type: 'glassmorphism',
        version: 1,
        blurRadius: clampNum(obj.blurRadius, 0, 60, DEFAULT_GLASSMORPHISM.blurRadius),
        refraction: clampNum(obj.refraction, 0, 100, DEFAULT_GLASSMORPHISM.refraction),
        edgeBevel: clampNum(obj.edgeBevel, 0, 40, DEFAULT_GLASSMORPHISM.edgeBevel),
        saturation: clampNum(obj.saturation, 50, 200, DEFAULT_GLASSMORPHISM.saturation),
        brightness: clampNum(obj.brightness, -50, 50, DEFAULT_GLASSMORPHISM.brightness),
        tintColor: safeHex(obj.tintColor, DEFAULT_GLASSMORPHISM.tintColor),
        tintOpacity: clampNum(obj.tintOpacity, 0, 95, DEFAULT_GLASSMORPHISM.tintOpacity),
        frostedGrain: clampNum(obj.frostedGrain, 0, 100, DEFAULT_GLASSMORPHISM.frostedGrain),
        rimWidth: clampNum(obj.rimWidth, 0, 12, DEFAULT_GLASSMORPHISM.rimWidth),
        rimIntensity: clampNum(obj.rimIntensity, 0, 100, DEFAULT_GLASSMORPHISM.rimIntensity),
        rimColor: safeHex(obj.rimColor, DEFAULT_GLASSMORPHISM.rimColor),
        specularAngle: clampNum(obj.specularAngle, -180, 180, DEFAULT_GLASSMORPHISM.specularAngle),
        specularIntensity: clampNum(obj.specularIntensity, 0, 100, DEFAULT_GLASSMORPHISM.specularIntensity),
        shadowEnabled: obj.shadowEnabled !== undefined ? Boolean(obj.shadowEnabled) : DEFAULT_GLASSMORPHISM.shadowEnabled,
        shadowOpacity: clampNum(obj.shadowOpacity, 0, 100, DEFAULT_GLASSMORPHISM.shadowOpacity),
        shadowBlur: clampNum(obj.shadowBlur, 0, 60, DEFAULT_GLASSMORPHISM.shadowBlur),
        shadowOffsetY: clampNum(obj.shadowOffsetY, -30, 40, DEFAULT_GLASSMORPHISM.shadowOffsetY),
      };
  }
}

export function computeCreativeFilterMaxExtentPx(data: ProfessionalFilterData): number {
  switch (data.type) {
    case 'chromatic-aberration': {
      if ((data.intensity ?? 0) <= 0 || (data.mix ?? 100) <= 0) return 0;
      const maxShift = Math.max(Math.abs(data.shiftR), Math.abs(data.shiftG), Math.abs(data.shiftB));
      return Math.min(120, Math.ceil((maxShift + (data.edgeDistortion || 0) * 0.25) * ((data.intensity || 100) / 100)));
    }
    case 'add-noise':
      return 0; // pointwise document-space hash
    case 'lens-flare':
      return 0; // analytical procedural rendering across visDoc
    case 'neon-glow':
      return Math.min(200, Math.ceil((data.outerRadius || 0) * 1.8 + 8));
    case 'vignette':
      return 0;
    case 'duotone-tritone':
      return 0;
    case 'glass':
      return Math.ceil(data.distortion * 4);
    case 'rgb-glitch':
      return Math.min(180, Math.ceil((data.sliceDisplacement + data.rgbTear) * ((data.amount || 100) / 100)));
    case 'tilt-shift':
      return Math.min(150, Math.ceil((data.blurRadius || 0) * 2.0));
    case 'prism-dispersion':
      return Math.min(180, Math.ceil((data.strength || 0) * 1.4));
    case 'bokeh-blur':
      return Math.min(140, Math.ceil((data.radius || 0) * 1.6));
    case 'glassmorphism':
      return Math.min(160, Math.ceil(Math.max(data.blurRadius * 2.0, data.shadowEnabled ? data.shadowBlur + Math.abs(data.shadowOffsetY) : 0)));
    default:
      return 0;
  }
}

export const CREATIVE_FILTER_REGISTRY: Record<Stage15FilterType, FilterDescriptor> = {
  'chromatic-aberration': {
    id: 'chromatic-aberration',
    name: 'Aberración cromática',
    shortName: 'Aberración RGB',
    category: 'effects',
    categoryLabel: 'Efectos',
    description: 'Separación óptica y estilizada de canales R/G/B (óptico, lineal, radial o glitch) con bordes limpios.',
    supportsSmartObject: true,
    supportsDestructive: true,
    hasCanvasHandles: true,
    createDefaultData: () => createDefaultCreativeFilterData('chromatic-aberration'),
    builtInPresets: [
      { id: 'ca-subtle-lens', name: 'Lente vintage sutil', builtIn: true, data: { ...DEFAULT_CHROMATIC_ABERRATION, mode: 'optical', intensity: 45, shiftR: 5, shiftG: 0, shiftB: -5, edgeDistortion: 30 } },
      { id: 'ca-anamorphic', name: 'Anamórfico azul/rojo', builtIn: true, data: { ...DEFAULT_CHROMATIC_ABERRATION, mode: 'radial', intensity: 95, shiftR: 14, shiftG: 0, shiftB: -14, radius: 15, edgeDistortion: 65 } },
      { id: 'ca-linear-split', name: 'Desplazamiento diagonal', builtIn: true, data: { ...DEFAULT_CHROMATIC_ABERRATION, mode: 'linear', intensity: 85, shiftR: 12, shiftG: -2, shiftB: -12, angle: 32 } },
      { id: 'ca-cyber-glitch', name: 'Glitch cromático', builtIn: true, data: { ...DEFAULT_CHROMATIC_ABERRATION, mode: 'glitch', intensity: 130, shiftR: 22, shiftG: -4, shiftB: -22, edgeDistortion: 75 } },
    ],
  },
  'add-noise': {
    id: 'add-noise',
    name: 'Añadir ruido / Grano fotográfico',
    shortName: 'Grano / Ruido',
    category: 'sharpen-noise',
    categoryLabel: 'Nitidez y ruido',
    description: 'Grano fílmico orgánico, ruido digital ISO y textura escaneada determinista en espacio documento (presets estilizados).',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultCreativeFilterData('add-noise'),
    builtInPresets: [
      { id: 'noise-35mm', name: '35mm Clásico (Estilizado)', builtIn: true, data: { ...DEFAULT_ADD_NOISE, mode: 'film-grain', amount: 24, grainSize: 1.4, density: 88, softness: 32, chromaStrength: 18, shadowWeight: 125, midtoneWeight: 100, highlightWeight: 65, blendMode: 'overlay', stylizedPresetLabel: 'Preset estilizado (recreación creativa)' } },
      { id: 'noise-cine-500t', name: 'Cine Tungsteno 500T (Estilizado)', builtIn: true, data: { ...DEFAULT_ADD_NOISE, mode: 'film-grain', amount: 34, grainSize: 1.85, density: 92, softness: 28, chromaStrength: 35, shadowWeight: 145, midtoneWeight: 105, highlightWeight: 70, blendMode: 'soft-light', stylizedPresetLabel: 'Preset estilizado (recreación creativa)' } },
      { id: 'noise-bw-trix', name: 'B&N Alto Contraste (Estilizado)', builtIn: true, data: { ...DEFAULT_ADD_NOISE, mode: 'luminance', amount: 42, grainSize: 1.7, density: 94, roughness: 72, softness: 16, chromaStrength: 0, shadowWeight: 130, midtoneWeight: 115, highlightWeight: 85, blendMode: 'overlay', stylizedPresetLabel: 'Preset estilizado (recreación creativa)' } },
      { id: 'noise-iso6400', name: 'ISO 6400 Nocturno (Estilizado)', builtIn: true, data: { ...DEFAULT_ADD_NOISE, mode: 'digital-iso', amount: 44, grainSize: 1.15, density: 95, roughness: 80, softness: 8, chromaStrength: 78, shadowWeight: 175, midtoneWeight: 95, highlightWeight: 45, blendMode: 'soft-light', stylizedPresetLabel: 'Preset estilizado (recreación creativa)' } },
      { id: 'noise-apsc', name: 'Sensor APS-C Fino (Estilizado)', builtIn: true, data: { ...DEFAULT_ADD_NOISE, mode: 'sensor-noise', amount: 16, grainSize: 1.0, density: 75, roughness: 42, softness: 12, chromaStrength: 32, shadowWeight: 135, midtoneWeight: 85, highlightWeight: 50, blendMode: 'overlay', stylizedPresetLabel: 'Preset estilizado (recreación creativa)' } },
      { id: 'noise-16mm', name: 'Película 16mm Orgánica (Estilizado)', builtIn: true, data: { ...DEFAULT_ADD_NOISE, mode: 'scanned-film', amount: 52, grainSize: 2.8, density: 90, roughness: 65, softness: 42, chromaStrength: 28, shadowWeight: 140, midtoneWeight: 120, highlightWeight: 80, blendMode: 'overlay', stylizedPresetLabel: 'Preset estilizado (recreación creativa)' } },
      { id: 'noise-anamorphic', name: 'CineScope Texturizado (Estilizado)', builtIn: true, data: { ...DEFAULT_ADD_NOISE, mode: 'film-grain', amount: 28, grainSize: 1.6, density: 85, softness: 38, chromaStrength: 22, shadowWeight: 110, midtoneWeight: 100, highlightWeight: 90, blendMode: 'soft-light', stylizedPresetLabel: 'Preset estilizado (recreación creativa)' } },
      { id: 'noise-vhs', name: 'Cinta Retro / VHS (Estilizado)', builtIn: true, data: { ...DEFAULT_ADD_NOISE, mode: 'chroma', amount: 48, grainSize: 2.3, density: 82, roughness: 85, softness: 20, chromaStrength: 95, shadowWeight: 130, midtoneWeight: 110, highlightWeight: 90, blendMode: 'normal', opacity: 65, stylizedPresetLabel: 'Preset estilizado (recreación creativa)' } },
      { id: 'noise-instant', name: 'Instantánea Vintage (Estilizado)', builtIn: true, data: { ...DEFAULT_ADD_NOISE, mode: 'scanned-film', amount: 30, grainSize: 2.1, density: 78, softness: 48, chromaStrength: 38, shadowWeight: 120, midtoneWeight: 95, highlightWeight: 65, blendMode: 'soft-light', stylizedPresetLabel: 'Preset estilizado (recreación creativa)' } },
      { id: 'noise-scan', name: 'Escáner Negativo Suave (Estilizado)', builtIn: true, data: { ...DEFAULT_ADD_NOISE, mode: 'gaussian', amount: 20, grainSize: 1.25, density: 92, softness: 36, chromaStrength: 15, shadowWeight: 105, midtoneWeight: 100, highlightWeight: 95, blendMode: 'overlay', stylizedPresetLabel: 'Preset estilizado (recreación creativa)' } },
    ],
  },
  'lens-flare': {
    id: 'lens-flare',
    name: 'Lens Flare',
    shortName: 'Lens Flare',
    category: 'effects',
    categoryLabel: 'Efectos',
    description: 'Destellos ópticos 100% procedurales con halos anamórficos, anillos de iris, rayos starburst y dispersión espectral.',
    supportsSmartObject: true,
    supportsDestructive: true,
    hasCanvasHandles: true,
    createDefaultData: () => createDefaultCreativeFilterData('lens-flare'),
    builtInPresets: [
      { id: 'lf-cinema-blue', name: 'Anamórfico Sci-Fi Azul', builtIn: true, data: { ...DEFAULT_LENS_FLARE, mainColor: '#7dd3fc', temperature: -58, anamorphicStrength: 135, anamorphicWidth: 92, starburstRays: 6, starburstStrength: 45, irisCount: 8, dispersion: 70 } },
      { id: 'lf-golden-hour', name: 'Hora Dorada Cálida', builtIn: true, data: { ...DEFAULT_LENS_FLARE, mainColor: '#ffcc70', temperature: 65, intensity: 125, exposure: 1.35, anamorphicStrength: 35, starburstRays: 10, starburstStrength: 85, irisCount: 9, irisSize: 1.25 } },
      { id: 'lf-35mm-prime', name: 'Prime 35mm Clásico', builtIn: true, data: { ...DEFAULT_LENS_FLARE, mainColor: '#ffe4b8', temperature: 20, intensity: 95, anamorphicStrength: 20, starburstRays: 8, starburstStrength: 55, irisCount: 6, dispersion: 45 } },
      { id: 'lf-sunburst', name: 'Estrella Solar Intensa', builtIn: true, data: { ...DEFAULT_LENS_FLARE, mainColor: '#fff0c2', temperature: 42, intensity: 145, exposure: 1.6, starburstRays: 14, starburstStrength: 140, anamorphicStrength: 15, irisCount: 7 } },
      { id: 'lf-subtle-glint', name: 'Destello Sutil de Estudio', builtIn: true, data: { ...DEFAULT_LENS_FLARE, mainColor: '#ffffff', temperature: 0, intensity: 68, exposure: 0.9, scale: 0.75, anamorphicStrength: 28, starburstRays: 6, starburstStrength: 35, irisCount: 4 } },
      { id: 'lf-neon-prism', name: 'Prisma Neón Espectral', builtIn: true, data: { ...DEFAULT_LENS_FLARE, mainColor: '#e879f9', temperature: -25, intensity: 120, anamorphicStrength: 105, dispersion: 100, irisCount: 10, irisSpacing: 1.05 } },
    ],
  },
  'neon-glow': {
    id: 'neon-glow',
    name: 'Glow / Neon',
    shortName: 'Glow / Neon',
    category: 'effects',
    categoryLabel: 'Efectos',
    description: 'Resplandor neón interior y exterior sobre silueta alfa o luminancia con radio, expansión y mezcla independiente de Bloom.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultCreativeFilterData('neon-glow'),
    builtInPresets: [
      { id: 'ng-cyan-cyber', name: 'Neón Cian Cyber', builtIn: true, data: { ...DEFAULT_NEON_GLOW, color: '#00e5ff', secondaryColor: '#e0f7ff', outerRadius: 32, innerRadius: 12, intensity: 150, spread: 36 } },
      { id: 'ng-magenta', name: 'Synthwave Magenta', builtIn: true, data: { ...DEFAULT_NEON_GLOW, color: '#ff2e93', secondaryColor: '#ffd6eb', outerRadius: 36, innerRadius: 14, intensity: 165, spread: 42 } },
      { id: 'ng-toxic-lime', name: 'Camaleon Lima Eléctrico', builtIn: true, data: { ...DEFAULT_NEON_GLOW, color: '#90de4d', secondaryColor: '#f4ffe8', outerRadius: 28, innerRadius: 10, intensity: 140, spread: 30 } },
      { id: 'ng-tube-contour', name: 'Tubo Neón Hueco (Contorno)', builtIn: true, data: { ...DEFAULT_NEON_GLOW, color: '#ff6b2b', secondaryColor: '#ffffff', outerRadius: 24, innerRadius: 6, intensity: 175, spread: 48, knockoutCore: true } },
    ],
  },
  'vignette': {
    id: 'vignette',
    name: 'Viñeta',
    shortName: 'Viñeta',
    category: 'effects',
    categoryLabel: 'Efectos',
    description: 'Viñeta óptica personalizable con centro móvil, redondez, suavidad y modos oscurecer, iluminar o teñir.',
    supportsSmartObject: true,
    supportsDestructive: true,
    hasCanvasHandles: true,
    createDefaultData: () => createDefaultCreativeFilterData('vignette'),
    builtInPresets: [
      { id: 'vig-cinema', name: 'Cinematográfica Suave', builtIn: true, data: { ...DEFAULT_VIGNETTE, intensity: 58, radius: 68, softness: 58, color: '#06080d' } },
      { id: 'vig-dramatic', name: 'Dramática Profunda', builtIn: true, data: { ...DEFAULT_VIGNETTE, intensity: 85, radius: 52, softness: 45, roundness: -15, color: '#050507' } },
      { id: 'vig-ethereal', name: 'Halo Blanco Etéreo', builtIn: true, data: { ...DEFAULT_VIGNETTE, mode: 'lighten', intensity: 48, radius: 64, softness: 65, color: '#fff8eb' } },
      { id: 'vig-warm-tint', name: 'Tinte Ámbar Retro', builtIn: true, data: { ...DEFAULT_VIGNETTE, mode: 'tint', intensity: 62, radius: 58, softness: 60, color: '#5c240a' } },
    ],
  },
  'duotone-tritone': {
    id: 'duotone-tritone',
    name: 'Duotono / Tritono',
    shortName: 'Duotono / Tritono',
    category: 'effects',
    categoryLabel: 'Efectos',
    description: 'Mapeo tonal artístico de sombras, medios tonos y altas luces en espacio perceptual OKLab o RGB con presets guardables.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultCreativeFilterData('duotone-tritone'),
    builtInPresets: [
      { id: 'dt-cobalt-gold', name: 'Cobalto & Oro', builtIn: true, data: { ...DEFAULT_DUOTONE_TRITONE, mode: 'tritone', shadowColor: '#0e172a', midtoneColor: '#2563eb', highlightColor: '#fef08a' } },
      { id: 'dt-teal-orange', name: 'Cine Teal & Orange', builtIn: true, data: { ...DEFAULT_DUOTONE_TRITONE, mode: 'tritone', shadowColor: '#07242b', midtoneColor: '#0e7490', highlightColor: '#fb923c' } },
      { id: 'dt-cyber-pink', name: 'Neón Ultravioleta', builtIn: true, data: { ...DEFAULT_DUOTONE_TRITONE, mode: 'tritone', shadowColor: '#19082e', midtoneColor: '#7c3aed', highlightColor: '#f472b6' } },
      { id: 'dt-sepia-duo', name: 'Plata & Sepia Clásico', builtIn: true, data: { ...DEFAULT_DUOTONE_TRITONE, mode: 'duotone', shadowColor: '#1c140d', midtoneColor: '#85603f', highlightColor: '#f5ebd6' } },
      { id: 'dt-camaleon', name: 'Obsidiana & Lima', builtIn: true, data: { ...DEFAULT_DUOTONE_TRITONE, mode: 'duotone', shadowColor: '#09110a', midtoneColor: '#3f7d20', highlightColor: '#b7f57a' } },
    ],
  },
  glass: {
    id: 'glass', name: 'Vidrio', shortName: 'Vidrio', category: 'distort',
    categoryLabel: 'Distorsión', description: 'Desplaza la imagen según una textura de luminosidad.',
    supportsSmartObject: true, supportsDestructive: true,
    createDefaultData: () => ({ ...DEFAULT_GLASS }),
    builtInPresets: [
      { id: 'glass-ribs', name: 'Estrías', builtIn: true, data: { ...DEFAULT_GLASS } },
      { id: 'glass-diagonal', name: 'Diagonal', builtIn: true, data: { ...DEFAULT_GLASS, angle: 17, scale: 175 } },
      { id: 'glass-swirl', name: 'Remolino', builtIn: true, data: { ...DEFAULT_GLASS, twist: 220, scale: 185 } },
    ],
  },
  'rgb-glitch': {
    id: 'rgb-glitch',
    name: 'Glitch RGB',
    shortName: 'Glitch RGB',
    category: 'distort',
    categoryLabel: 'Distorsión',
    description: 'Corrupción digital discreta con bloques desplazados, desgarro RGB, bandas de interferencia y scanlines.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultCreativeFilterData('rgb-glitch'),
    builtInPresets: [
      { id: 'gl-signal-loss', name: 'Pérdida de Señal', builtIn: true, data: { ...DEFAULT_RGB_GLITCH, amount: 62, blockSize: 24, sliceDisplacement: 42, rgbTear: 26, scanlineIntensity: 35, interferenceDensity: 55 } },
      { id: 'gl-vhs-tracking', name: 'Tracking VHS', builtIn: true, data: { ...DEFAULT_RGB_GLITCH, amount: 45, blockSize: 12, sliceDisplacement: 24, rgbTear: 16, scanlineIntensity: 70, interferenceDensity: 68, verticalGlitch: 5 } },
      { id: 'gl-heavy-corrupt', name: 'Corrupción Extrema', builtIn: true, data: { ...DEFAULT_RGB_GLITCH, amount: 90, blockSize: 44, sliceDisplacement: 85, rgbTear: 55, scanlineIntensity: 40, interferenceDensity: 80, digitalNoise: 48, verticalGlitch: 35 } },
    ],
  },
  'tilt-shift': {
    id: 'tilt-shift',
    name: 'Tilt-Shift',
    shortName: 'Tilt-Shift',
    category: 'blur',
    categoryLabel: 'Desenfoque',
    description: 'Plano focal selectivo lineal o radial con efecto maqueta miniatura, ángulo editable en lienzo y realce cromático.',
    supportsSmartObject: true,
    supportsDestructive: true,
    hasCanvasHandles: true,
    createDefaultData: () => createDefaultCreativeFilterData('tilt-shift'),
    builtInPresets: [
      { id: 'ts-miniature', name: 'Efecto Maqueta Urbano', builtIn: true, data: { ...DEFAULT_TILT_SHIFT, mode: 'linear', blurRadius: 24, focusWidth: 20, transitionSoftness: 24, saturationBoost: 28, contrastBoost: 12 } },
      { id: 'ts-portrait-radial', name: 'Enfoque Radial Retrato', builtIn: true, data: { ...DEFAULT_TILT_SHIFT, mode: 'radial', blurRadius: 20, focusWidth: 32, transitionSoftness: 34, saturationBoost: 8, contrastBoost: 6 } },
      { id: 'ts-diagonal', name: 'Plano Diagonal Cinematográfico', builtIn: true, data: { ...DEFAULT_TILT_SHIFT, mode: 'linear', angle: -24, blurRadius: 18, focusWidth: 26, transitionSoftness: 30, saturationBoost: 10 } },
    ],
  },
  'prism-dispersion': {
    id: 'prism-dispersion',
    name: 'Prisma / Dispersión',
    shortName: 'Prisma',
    category: 'distort',
    categoryLabel: 'Distorsión',
    description: 'Refracción geométrica multifaceta en cristal con dispersión espectral arcoíris.',
    supportsSmartObject: true,
    supportsDestructive: true,
    hasCanvasHandles: true,
    createDefaultData: () => createDefaultCreativeFilterData('prism-dispersion'),
    builtInPresets: [
      { id: 'pr-glass-facets', name: 'Facetas de Cristal', builtIn: true, data: { ...DEFAULT_PRISM_DISPERSION, mode: 'linear-facets', strength: 45, dispersion: 70, facetCount: 7, softness: 40 } },
      { id: 'pr-radial-burst', name: 'Cristal Radial', builtIn: true, data: { ...DEFAULT_PRISM_DISPERSION, mode: 'radial-crystal', strength: 58, dispersion: 85, facetCount: 9, softness: 35 } },
      { id: 'pr-kaleido', name: 'Borde Caleidoscópico', builtIn: true, data: { ...DEFAULT_PRISM_DISPERSION, mode: 'kaleido-edge', strength: 75, dispersion: 95, facetCount: 12, softness: 28 } },
    ],
  },
  'bokeh-blur': {
    id: 'bokeh-blur',
    name: 'Desenfoque Bokeh / Lente',
    shortName: 'Bokeh / Lente',
    category: 'blur',
    categoryLabel: 'Desenfoque',
    description: 'Simulación real de diafragma óptico (hexágono, octágono, anamórfico, estrella, corazón) con realce especular y mapa de profundidad.',
    supportsSmartObject: true,
    supportsDestructive: true,
    hasCanvasHandles: true,
    createDefaultData: () => createDefaultCreativeFilterData('bokeh-blur'),
    builtInPresets: [
      { id: 'bk-50mm-hex', name: '50mm f/1.4 Hexagonal', builtIn: true, data: { ...DEFAULT_BOKEH_BLUR, apertureShape: 'hexagon', radius: 18, bladeCurvature: 24, highlightBoost: 140, highlightThreshold: 58 } },
      { id: 'bk-anamorphic', name: 'Anamórfico Óvalo Cine', builtIn: true, data: { ...DEFAULT_BOKEH_BLUR, apertureShape: 'anamorphic', radius: 22, bladeCurvature: 35, highlightBoost: 170, highlightThreshold: 55 } },
      { id: 'bk-star-festive', name: 'Diafragma Estrella', builtIn: true, data: { ...DEFAULT_BOKEH_BLUR, apertureShape: 'star', radius: 20, bladeCurvature: 8, highlightBoost: 210, highlightThreshold: 52 } },
      { id: 'bk-depth-focal', name: 'Enfoque Radial Profundo', builtIn: true, data: { ...DEFAULT_BOKEH_BLUR, depthSource: 'focal-mask', apertureShape: 'octagon', radius: 20, focusRadius: 32, focalRange: 36, highlightBoost: 130 } },
    ],
  },
  'glassmorphism': {
    id: 'glassmorphism',
    name: 'Glassmorphism',
    shortName: 'Glassmorphism',
    category: 'effects',
    categoryLabel: 'Efectos',
    description: 'Cristal esmerilado con muestreo real del fondo detrás del elemento, refracción en bordes, reflejo especular y sombra.',
    supportsSmartObject: true,
    supportsDestructive: true,
    createDefaultData: () => createDefaultCreativeFilterData('glassmorphism'),
    builtInPresets: [
      { id: 'gl-frosted-apple', name: 'Cristal Esmerilado Claro', builtIn: true, data: { ...DEFAULT_GLASSMORPHISM, blurRadius: 24, tintColor: '#ffffff', tintOpacity: 20, saturation: 130, rimIntensity: 85, refraction: 40 } },
      { id: 'gl-obsidian', name: 'Cristal Ahumado Oscuro', builtIn: true, data: { ...DEFAULT_GLASSMORPHISM, blurRadius: 26, tintColor: '#0b101b', tintOpacity: 44, saturation: 115, brightness: -12, rimColor: '#94a3b8', rimIntensity: 55, refraction: 35 } },
      { id: 'gl-crystal-prism', name: 'Cristal Líquido Biselado', builtIn: true, data: { ...DEFAULT_GLASSMORPHISM, blurRadius: 16, refraction: 78, edgeBevel: 22, saturation: 145, rimWidth: 3.5, rimIntensity: 95, specularIntensity: 75 } },
    ],
  },
};
