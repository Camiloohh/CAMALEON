import { getUniformLoc, linkProgram } from './shaders';
import {
  ADJUSTMENT_FRAG_SHADER,
  BLUR_FRAG_SHADER,
  CLIP_APPLY_ALPHA_FRAG,
  CLIP_UNPREMULT_BASE_FRAG,
  COMPOSITE_FRAG_SHADER,
  FILTER_MASK_BLEND_FRAG,
  FINAL_BLIT_FRAG,
  GRADIENT_FRAG_SHADER,
  JFA_RESOLVE_FRAG,
  JFA_SEED_FRAG,
  JFA_STEP_FRAG,
  MASK_PREVIEW_FRAG,
  MASK_SMOOTH_RAMP_FRAG,
  PERSPECTIVE_BLIT_FRAG,
  QUAD_VERTEX_SHADER,
  STYLE_ALPHA_SHIFT_FRAG,
  STYLE_SDF_COVERAGE_FRAG,
  STYLE_TINT_MASK_FRAG,
  TILE_ARRAY_FRAG_SHADER,
  TILE_ARRAY_VERT_SHADER,
  TILE_COPY_FRAG,
} from './shaders';
import {
  FILTER_BLEND_OUTPUT_FRAG,
  FILTER_BLOOM_COMPOSITE_FRAG,
  FILTER_BLOOM_EXTRACT_FRAG,
  FILTER_GAUSSIAN_FRAG,
  FILTER_HALFTONE_FRAG,
  FILTER_LIQUIFY_FRAG,
  FILTER_MEDIAN_FRAG,
  FILTER_MOSAIC_FRAG,
  FILTER_MOTION_FRAG,
  FILTER_REDUCE_NOISE_FRAG,
  FILTER_SMART_SHARPEN_FRAG,
} from './filterShaders';
import {
  FILTER_PBR_AO_FRAG,
  FILTER_PBR_CURVATURE_FRAG,
  FILTER_PBR_HEIGHT_FRAG,
  FILTER_PBR_NORMAL_FRAG,
  FILTER_PBR_PACK_FRAG,
  FILTER_PBR_ROUGHNESS_FRAG,
  FILTER_PBR_SEAMLESS_FRAG,
} from './pbrShaders';
import {
  FILTER_ADD_NOISE_FRAG,
  FILTER_BOKEH_BLUR_FRAG,
  FILTER_CHROMATIC_ABERRATION_FRAG,
  FILTER_DUOTONE_TRITONE_FRAG,
  FILTER_GLASSMORPHISM_FRAG,
  FILTER_LENS_FLARE_FRAG,
  FILTER_NEON_GLOW_FRAG,
  FILTER_PRISM_DISPERSION_FRAG,
  FILTER_GLASS_FRAG,
  FILTER_RGB_GLITCH_FRAG,
  FILTER_TILT_SHIFT_FRAG,
  FILTER_VIGNETTE_FRAG,
} from './creativeFilterShaders';
import { CAMERA_RAW_FRAG } from './cameraRawPass';
import { FilterPrograms } from './filterPass';

export interface CoreCompositorPrograms {
  tileCopyProg: WebGLProgram | null;
  tileArrayProg: WebGLProgram | null;
  compositeProg: WebGLProgram | null;
  blurProg: WebGLProgram | null;
  adjProg: WebGLProgram | null;
  filterMaskBlendProg: WebGLProgram | null;
  finalBlitProg: WebGLProgram | null;
  maskPreviewProg: WebGLProgram | null;
  gradientProg: WebGLProgram | null;
  maskSmoothRampProg: WebGLProgram | null;
  jfaSeedProg: WebGLProgram | null;
  jfaStepProg: WebGLProgram | null;
  jfaResolveProg: WebGLProgram | null;
  styleAlphaShiftProg: WebGLProgram | null;
  styleSdfCoverageProg: WebGLProgram | null;
  styleTintMaskProg: WebGLProgram | null;
  clipUnpremultBaseProg: WebGLProgram | null;
  clipApplyAlphaProg: WebGLProgram | null;
  perspectiveBlitProg: WebGLProgram | null;
}

export function linkCoreCompositorPrograms(gl: WebGL2RenderingContext): CoreCompositorPrograms {
  return {
    tileCopyProg: linkProgram(gl, QUAD_VERTEX_SHADER, TILE_COPY_FRAG),
    tileArrayProg: linkProgram(gl, TILE_ARRAY_VERT_SHADER, TILE_ARRAY_FRAG_SHADER),
    compositeProg: linkProgram(gl, QUAD_VERTEX_SHADER, COMPOSITE_FRAG_SHADER),
    blurProg: linkProgram(gl, QUAD_VERTEX_SHADER, BLUR_FRAG_SHADER),
    adjProg: linkProgram(gl, QUAD_VERTEX_SHADER, ADJUSTMENT_FRAG_SHADER),
    filterMaskBlendProg: linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_MASK_BLEND_FRAG),
    finalBlitProg: linkProgram(gl, QUAD_VERTEX_SHADER, FINAL_BLIT_FRAG),
    maskPreviewProg: linkProgram(gl, QUAD_VERTEX_SHADER, MASK_PREVIEW_FRAG),
    gradientProg: linkProgram(gl, QUAD_VERTEX_SHADER, GRADIENT_FRAG_SHADER),
    maskSmoothRampProg: linkProgram(gl, QUAD_VERTEX_SHADER, MASK_SMOOTH_RAMP_FRAG),
    jfaSeedProg: linkProgram(gl, QUAD_VERTEX_SHADER, JFA_SEED_FRAG),
    jfaStepProg: linkProgram(gl, QUAD_VERTEX_SHADER, JFA_STEP_FRAG),
    jfaResolveProg: linkProgram(gl, QUAD_VERTEX_SHADER, JFA_RESOLVE_FRAG),
    styleAlphaShiftProg: linkProgram(gl, QUAD_VERTEX_SHADER, STYLE_ALPHA_SHIFT_FRAG),
    styleSdfCoverageProg: linkProgram(gl, QUAD_VERTEX_SHADER, STYLE_SDF_COVERAGE_FRAG),
    styleTintMaskProg: linkProgram(gl, QUAD_VERTEX_SHADER, STYLE_TINT_MASK_FRAG),
    clipUnpremultBaseProg: linkProgram(gl, QUAD_VERTEX_SHADER, CLIP_UNPREMULT_BASE_FRAG),
    clipApplyAlphaProg: linkProgram(gl, QUAD_VERTEX_SHADER, CLIP_APPLY_ALPHA_FRAG),
    perspectiveBlitProg: linkProgram(gl, QUAD_VERTEX_SHADER, PERSPECTIVE_BLIT_FRAG),
  };
}

export function linkFilterPrograms(gl: WebGL2RenderingContext): FilterPrograms | null {
  const raw = linkProgram(gl, QUAD_VERTEX_SHADER, CAMERA_RAW_FRAG);
  const fBlend = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_BLEND_OUTPUT_FRAG);
  const fGauss = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_GAUSSIAN_FRAG);
  const fMotion = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_MOTION_FRAG);
  const fSharp = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_SMART_SHARPEN_FRAG);
  const fNoise = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_REDUCE_NOISE_FRAG);
  const fBloomExt = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_BLOOM_EXTRACT_FRAG);
  const fBloomComp = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_BLOOM_COMPOSITE_FRAG);
  const fMedian = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_MEDIAN_FRAG);
  const fMosaic = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_MOSAIC_FRAG);
  const fHalftone = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_HALFTONE_FRAG);
  const fLiquify = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_LIQUIFY_FRAG);
  const fPbrHeight = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_PBR_HEIGHT_FRAG);
  const fPbrNormal = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_PBR_NORMAL_FRAG);
  const fPbrRough = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_PBR_ROUGHNESS_FRAG);
  const fPbrAo = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_PBR_AO_FRAG);
  const fPbrCurv = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_PBR_CURVATURE_FRAG);
  const fPbrSeamless = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_PBR_SEAMLESS_FRAG);
  const fPbrPack = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_PBR_PACK_FRAG);
  const fChromaticAberration = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_CHROMATIC_ABERRATION_FRAG);
  const fAddNoise = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_ADD_NOISE_FRAG);
  const fLensFlare = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_LENS_FLARE_FRAG);
  const fNeonGlow = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_NEON_GLOW_FRAG);
  const fVignette = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_VIGNETTE_FRAG);
  const fDuotoneTritone = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_DUOTONE_TRITONE_FRAG);
  const fGlass = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_GLASS_FRAG);
  const fRgbGlitch = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_RGB_GLITCH_FRAG);
  const fTiltShift = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_TILT_SHIFT_FRAG);
  const fPrismDispersion = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_PRISM_DISPERSION_FRAG);
  const fBokehBlur = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_BOKEH_BLUR_FRAG);
  const fGlassmorphism = linkProgram(gl, QUAD_VERTEX_SHADER, FILTER_GLASSMORPHISM_FRAG);

  if (
    raw &&
    fBlend &&
    fGauss &&
    fMotion &&
    fSharp &&
    fNoise &&
    fBloomExt &&
    fBloomComp &&
    fMedian &&
    fMosaic &&
    fHalftone &&
    fLiquify &&
    fPbrHeight &&
    fPbrNormal &&
    fPbrRough &&
    fPbrAo &&
    fPbrCurv &&
    fPbrSeamless &&
    fPbrPack &&
    fChromaticAberration &&
    fAddNoise &&
    fLensFlare &&
    fNeonGlow &&
    fVignette &&
    fDuotoneTritone &&
    fGlass &&
    fRgbGlitch &&
    fTiltShift &&
    fPrismDispersion &&
    fBokehBlur &&
    fGlassmorphism
  ) {
    return {
      cameraRawProg: raw,
      filterBlendOutputProg: fBlend,
      filterGaussianProg: fGauss,
      filterMotionProg: fMotion,
      filterSmartSharpenProg: fSharp,
      filterReduceNoiseProg: fNoise,
      filterBloomExtractProg: fBloomExt,
      filterBloomCompositeProg: fBloomComp,
      filterMedianProg: fMedian,
      filterMosaicProg: fMosaic,
      filterHalftoneProg: fHalftone,
      filterLiquifyProg: fLiquify,
      filterPbrHeightProg: fPbrHeight,
      filterPbrNormalProg: fPbrNormal,
      filterPbrRoughnessProg: fPbrRough,
      filterPbrAoProg: fPbrAo,
      filterPbrCurvatureProg: fPbrCurv,
      filterPbrSeamlessProg: fPbrSeamless,
      filterPbrPackProg: fPbrPack,
      filterChromaticAberrationProg: fChromaticAberration,
      filterAddNoiseProg: fAddNoise,
      filterLensFlareProg: fLensFlare,
      filterNeonGlowProg: fNeonGlow,
      filterVignetteProg: fVignette,
      filterDuotoneTritoneProg: fDuotoneTritone,
      filterGlassProg: fGlass,
      filterRgbGlitchProg: fRgbGlitch,
      filterTiltShiftProg: fTiltShift,
      filterPrismDispersionProg: fPrismDispersion,
      filterBokehBlurProg: fBokehBlur,
      filterGlassmorphismProg: fGlassmorphism,
    };
  }
  return null;
}

export function releaseAllCompositorPrograms(
  gl: WebGL2RenderingContext,
  core: CoreCompositorPrograms,
  filters: FilterPrograms | null
): void {
  for (const p of Object.values(core)) {
    if (p) gl.deleteProgram(p);
  }
  if (filters) {
    for (const p of Object.values(filters)) {
      if (p) gl.deleteProgram(p);
    }
  }
}

export function configureFinalBlitPassthroughHelper(
  gl: WebGL2RenderingContext,
  blit: WebGLProgram,
  texUnit0: WebGLTexture,
  dummyLut3DTex: WebGLTexture | null
): void {
  gl.useProgram(blit);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texUnit0);
  gl.uniform1i(getUniformLoc(gl, blit, 'uTex'), 0);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_3D, dummyLut3DTex);
  gl.uniform1i(getUniformLoc(gl, blit, 'uColorLutTex'), 1);
  gl.uniform1i(getUniformLoc(gl, blit, 'uLutMode'), 0);
  gl.uniform1f(getUniformLoc(gl, blit, 'uLutSize'), 2);
  gl.uniform3f(getUniformLoc(gl, blit, 'uGamutWarnColor'), 1, 0, 1);
  gl.uniform4f(getUniformLoc(gl, blit, 'uUvWindow'), 0, 0, 1, 1);
  gl.uniform1f(getUniformLoc(gl, blit, 'uAaEnabled'), 0);
  gl.activeTexture(gl.TEXTURE0);
}
