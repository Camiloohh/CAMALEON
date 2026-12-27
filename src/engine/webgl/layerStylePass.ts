import { BlendMode } from '../../types/editor';
import {
  LayerStylesConfig, SURFACE_EFFECTS, normalizeLayerStyles,
  computeLayerStyleAngleOffset,
  hasActiveLayerStyles,
  hexToRgbNormalized,
} from '../../utils/layerStyles';
import { computeJfaStepsForRadius, getUniformLoc } from './shaders';
import { BLEND_MODE_INDEX, FboTarget } from './types';

export interface LayerStylePassContext {
  gl: WebGL2RenderingContext;
  programs: {
    styleAlphaShiftProg: WebGLProgram;
    styleSdfCoverageProg: WebGLProgram;
    styleTintMaskProg: WebGLProgram;
    blurProg: WebGLProgram;
    compositeProg: WebGLProgram;
    jfaSeedProg: WebGLProgram;
    jfaStepProg: WebGLProgram;
    finalBlitProg: WebGLProgram;
  };
  activeBlendLinear: boolean;
  ensureFbo: (existing: FboTarget | null, w: number, h: number) => FboTarget;
  copyFboToFbo: (src: FboTarget, dst: FboTarget) => void;
  drawQuad: (prog: WebGLProgram, rect: [number, number, number, number], targetSize: [number, number]) => void;
}

export interface LayerStyleScratchPool {
  alpha: FboTarget | null;
  workA: FboTarget | null;
  workB: FboTarget | null;
  tinted: FboTarget | null;
  seedOutA: FboTarget | null;
  seedOutB: FboTarget | null;
  seedInA: FboTarget | null;
  seedInB: FboTarget | null;
  accA: FboTarget | null;
  accB: FboTarget | null;
  bodyA: FboTarget | null;
  bodyB: FboTarget | null;
}

export function createLayerStyleScratchPool(): LayerStyleScratchPool {
  return {
    alpha: null,
    workA: null,
    workB: null,
    tinted: null,
    seedOutA: null,
    seedOutB: null,
    seedInA: null,
    seedInB: null,
    accA: null,
    accB: null,
    bodyA: null,
    bodyB: null,
  };
}

export function releaseLayerStyleScratchPool(
  gl: WebGL2RenderingContext | null,
  pool: LayerStyleScratchPool
): void {
  const keys = Object.keys(pool) as Array<keyof LayerStyleScratchPool>;
  for (const k of keys) {
    const f = pool[k];
    if (f && gl) {
      gl.deleteFramebuffer(f.fbo);
      gl.deleteTexture(f.tex);
    }
    pool[k] = null;
  }
}

export type LayerStylePassPhase = 'all' | 'outer-only' | 'inner-on-body';

/**
 * Applies active non-destructive Layer Styles (Drop Shadow, Outer Glow, Inner Glow, Stroke)
 * on GPU against `srcFbo` (premultiplied RGBA) using JFA SDF + separable Gaussian blur + W3C blend shaders.
 *
 * - `phase = 'all'` (default): full styled result (Drop Shadow -> Outer Glow -> Outside Stroke -> Body + Inner Glow -> Center/Inside Stroke).
 * - `phase = 'outer-only'`: only Drop Shadow + Outer Glow + Outside Stroke (used behind a Clipping Stack base).
 * - `phase = 'inner-on-body'`: Body (`bodySrcFbo`, e.g. clipped composite) + Inner Glow (from `srcFbo` silhouette) + Center/Inside Stroke (from `srcFbo` silhouette).
 */
export function renderWebGL2LayerStylesPass(
  ctx: LayerStylePassContext,
  pool: LayerStyleScratchPool,
  srcFbo: FboTarget,
  styles: LayerStylesConfig,
  pxScale: number,
  phase: LayerStylePassPhase = 'all',
  bodySrcFbo?: FboTarget,
  origin = { x: 0, y: 0 }
): FboTarget {
  if (!hasActiveLayerStyles(styles)) {
    return bodySrcFbo ?? srcFbo;
  }

  const { gl, programs, activeBlendLinear, ensureFbo, copyFboToFbo, drawQuad } = ctx;
  const w = srcFbo.w;
  const h = srcFbo.h;

  const clearFbo = (fbo: FboTarget) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  };

  const extractAlpha = (
    srcTex: WebGLTexture,
    outFbo: FboTarget,
    shiftPxX: number,
    shiftPxY: number,
    invert: boolean
  ) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, outFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    const p = programs.styleAlphaShiftProg;
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, srcTex);
    gl.uniform1i(getUniformLoc(gl, p, 'uSrcTex'), 0);
    gl.uniform2f(getUniformLoc(gl, p, 'uShiftUv'), -shiftPxX / Math.max(1, w), shiftPxY / Math.max(1, h));
    gl.uniform1f(getUniformLoc(gl, p, 'uInvert'), invert ? 1 : 0);
    drawQuad(p, [0, 0, w, h], [w, h]);
    gl.bindTexture(gl.TEXTURE_2D, null);
  };

  const blurMaskInPlace = (target: FboTarget, radiusPx: number, borderLum: number) => {
    if (radiusPx <= 0.25) return;
    pool.workB = ensureFbo(pool.workB, w, h);
    const scratch = pool.workB;
    const blur = programs.blurProg;
    const passes = radiusPx > 14 ? [radiusPx * 0.65, radiusPx * 0.52] : [radiusPx];

    for (const r of passes) {
      gl.useProgram(blur);
      gl.uniform1f(getUniformLoc(gl, blur, 'uRadius'), r);
      gl.uniform4f(getUniformLoc(gl, blur, 'uBorderColor'), borderLum, borderLum, borderLum, 1);

      // Horizontal
      gl.bindFramebuffer(gl.FRAMEBUFFER, scratch.fbo);
      gl.viewport(0, 0, w, h);
      gl.disable(gl.BLEND);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, target.tex);
      gl.uniform1i(getUniformLoc(gl, blur, 'uTex'), 0);
      gl.uniform2f(getUniformLoc(gl, blur, 'uTexelStep'), 1 / Math.max(1, w), 0);
      drawQuad(blur, [0, 0, w, h], [w, h]);

      // Vertical
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.viewport(0, 0, w, h);
      gl.bindTexture(gl.TEXTURE_2D, scratch.tex);
      gl.uniform2f(getUniformLoc(gl, blur, 'uTexelStep'), 0, 1 / Math.max(1, h));
      drawQuad(blur, [0, 0, w, h], [w, h]);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
  };

  const runJfa = (alphaTex: WebGLTexture, modeExpand: boolean, radiusPx: number, outA: FboTarget, outB: FboTarget): FboTarget => {
    const seedProg = programs.jfaSeedProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, outA.fbo);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.useProgram(seedProg);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, alphaTex);
    gl.uniform1i(getUniformLoc(gl, seedProg, 'uMaskTex'), 0);
    gl.uniform1f(getUniformLoc(gl, seedProg, 'uModeExpand'), modeExpand ? 1 : 0);
    gl.uniform1f(getUniformLoc(gl, seedProg, 'uEdgeFill'), 0);
    gl.uniform2i(getUniformLoc(gl, seedProg, 'uSize'), w, h);
    drawQuad(seedProg, [0, 0, w, h], [w, h]);

    const stepProg = programs.jfaStepProg;
    const steps = computeJfaStepsForRadius(radiusPx);
    let curSrc = outA;
    let curDst = outB;
    gl.useProgram(stepProg);
    gl.uniform2i(getUniformLoc(gl, stepProg, 'uSize'), w, h);
    for (const s of steps) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, curDst.fbo);
      gl.viewport(0, 0, w, h);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, curSrc.tex);
      gl.uniform1i(getUniformLoc(gl, stepProg, 'uSeedTex'), 0);
      gl.uniform1i(getUniformLoc(gl, stepProg, 'uStep'), s);
      drawQuad(stepProg, [0, 0, w, h], [w, h]);
      const tmp = curSrc;
      curSrc = curDst;
      curDst = tmp;
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    return curSrc;
  };

  const compositeFbo = (
    dst: FboTarget,
    src: FboTarget,
    out: FboTarget,
    blendMode: BlendMode,
    opacity01: number
  ) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, out.fbo);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    const comp = programs.compositeProg;
    gl.useProgram(comp);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(getUniformLoc(gl, comp, 'uDstTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.uniform1i(getUniformLoc(gl, comp, 'uSrcTex'), 1);
    gl.uniform1f(getUniformLoc(gl, comp, 'uHasMask'), 0);
    gl.uniform1i(getUniformLoc(gl, comp, 'uBlendMode'), BLEND_MODE_INDEX[blendMode] ?? 0);
    gl.uniform1f(getUniformLoc(gl, comp, 'uOpacity'), opacity01);
    gl.uniform1f(getUniformLoc(gl, comp, 'uBlendLinear'), activeBlendLinear ? 1 : 0);
    gl.uniform4f(getUniformLoc(gl, comp, 'uVisDocRect'), 0, 0, w, h);
    drawQuad(comp, [0, 0, w, h], [w, h]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  };

  const tintAndCompositeMask = (
    effectTex: WebGLTexture,
    colorHex: string,
    opacityPct: number,
    blendMode: BlendMode,
    clipToSrc: boolean,
    spreadGain: number,
    accCur: FboTarget,
    accAlt: FboTarget
  ): [FboTarget, FboTarget] => {
    pool.tinted = ensureFbo(pool.tinted, w, h);
    const tinted = pool.tinted;
    const [r, g, b] = hexToRgbNormalized(colorHex);
    const op01 = Math.max(0, Math.min(1, opacityPct / 100));

    gl.bindFramebuffer(gl.FRAMEBUFFER, tinted.fbo);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    const tp = programs.styleTintMaskProg;
    gl.useProgram(tp);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, effectTex);
    gl.uniform1i(getUniformLoc(gl, tp, 'uEffectTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, srcFbo.tex);
    gl.uniform1i(getUniformLoc(gl, tp, 'uSrcTex'), 1);
    gl.uniform3f(getUniformLoc(gl, tp, 'uColor'), r, g, b);
    gl.uniform1f(getUniformLoc(gl, tp, 'uOpacity'), op01);
    gl.uniform1f(getUniformLoc(gl, tp, 'uClipToSrc'), clipToSrc ? 1 : 0);
    gl.uniform1f(getUniformLoc(gl, tp, 'uSpreadGain'), spreadGain);
    drawQuad(tp, [0, 0, w, h], [w, h]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);

    compositeFbo(accCur, tinted, accAlt, blendMode, 1);
    return [accAlt, accCur];
  };

  pool.accA = ensureFbo(pool.accA, w, h);
  pool.accB = ensureFbo(pool.accB, w, h);
  let accCur = pool.accA;
  let accAlt = pool.accB;
  clearFbo(accCur);

  let hasBaseAlpha = false;
  let baseOutSeed: FboTarget | null = null;
  let baseInSeed: FboTarget | null = null;

  const ensureBaseAlpha = (): FboTarget => {
    pool.alpha = ensureFbo(pool.alpha, w, h);
    if (!hasBaseAlpha) {
      extractAlpha(srcFbo.tex, pool.alpha, 0, 0, false);
      hasBaseAlpha = true;
    }
    return pool.alpha;
  };

  const ensureOutSeed = (radiusPx: number): FboTarget => {
    const aFbo = ensureBaseAlpha();
    pool.seedOutA = ensureFbo(pool.seedOutA, w, h);
    pool.seedOutB = ensureFbo(pool.seedOutB, w, h);
    baseOutSeed = runJfa(aFbo.tex, true, radiusPx, pool.seedOutA, pool.seedOutB);
    return baseOutSeed;
  };

  const ensureInSeed = (radiusPx: number): FboTarget => {
    const aFbo = ensureBaseAlpha();
    pool.seedInA = ensureFbo(pool.seedInA, w, h);
    pool.seedInB = ensureFbo(pool.seedInB, w, h);
    baseInSeed = runJfa(aFbo.tex, false, radiusPx, pool.seedInA, pool.seedInB);
    return baseInSeed;
  };

  const renderSdfCoverage = (
    mode: 0 | 1 | 2 | 3 | 4,
    radiusPx: number,
    outFbo: FboTarget,
    seedOut: FboTarget | null,
    seedIn: FboTarget | null,
    alphaTexOverride?: WebGLTexture
  ) => {
    const aTex = alphaTexOverride ?? ensureBaseAlpha().tex;
    const p = programs.styleSdfCoverageProg;
    gl.bindFramebuffer(gl.FRAMEBUFFER, outFbo.fbo);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND);
    gl.useProgram(p);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, aTex);
    gl.uniform1i(getUniformLoc(gl, p, 'uAlphaTex'), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, (seedOut ?? ensureBaseAlpha()).tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uSeedOutTex'), 1);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, (seedIn ?? ensureBaseAlpha()).tex);
    gl.uniform1i(getUniformLoc(gl, p, 'uSeedInTex'), 2);
    if (mode === 4) {
      const config = normalizeLayerStyles(styles);
      const effects = SURFACE_EFFECTS.map(k => config[k]);
      gl.uniform2f(getUniformLoc(gl, p, 'uOrigin'), origin.x, origin.y);
      gl.uniform4fv(getUniformLoc(gl, p, 'uSurfaceColor[0]'), effects.flatMap(v =>
        [...hexToRgbNormalized(v.color), v.enabled ? v.opacity / 100 : 0]));
      gl.uniform4iv(getUniformLoc(gl, p, 'uSurfaceModes'), effects.map(v => BLEND_MODE_INDEX[v.blendMode]));
      gl.uniform4fv(getUniformLoc(gl, p, 'uSurfaceAxis[0]'), effects.flatMap(v => {
        const angle = v.angle * Math.PI / 180;
        return [Math.cos(angle), -Math.sin(angle), v.size, v.distance];
      }));
      gl.uniform3fv(getUniformLoc(gl, p, 'uEndColor'), hexToRgbNormalized(config.gradientOverlay.endColor));
      gl.uniform1f(getUniformLoc(gl, p, 'uChoke'), config.innerShadow.choke / 100);
      gl.uniform3f(getUniformLoc(gl, p, 'uContour'), config.bevel.depth / 1000,
        Number(config.bevel.double), Number(config.satin.double));
    }
    gl.uniform1i(getUniformLoc(gl, p, 'uMode'), mode);
    gl.uniform1f(getUniformLoc(gl, p, 'uRadius'), radiusPx);
    drawQuad(p, [0, 0, w, h], [w, h]);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, null);
  };

  // --- OUTER PHASE (Drop Shadow, Outer Glow, Outside Stroke) ---
  if (phase === 'all' || phase === 'outer-only') {
    if (styles.dropShadow?.enabled && styles.dropShadow.opacity > 0) {
      const ds = styles.dropShadow;
      const { dx, dy } = computeLayerStyleAngleOffset(ds.angle, ds.distance * pxScale);
      const sizePx = Math.max(0, ds.size * pxScale);
      const spread01 = Math.max(0, Math.min(1, ds.spread / 100));
      const dilatePx = spread01 * sizePx * 0.55;
      const blurPx = Math.max(0, sizePx * (1 - spread01 * 0.45));

      pool.workA = ensureFbo(pool.workA, w, h);
      extractAlpha(srcFbo.tex, pool.workA, dx, dy, false);

      if (dilatePx > 0.5) {
        pool.seedOutA = ensureFbo(pool.seedOutA, w, h);
        pool.seedOutB = ensureFbo(pool.seedOutB, w, h);
        const dsSeed = runJfa(pool.workA.tex, true, dilatePx, pool.seedOutA, pool.seedOutB);
        pool.tinted = ensureFbo(pool.tinted, w, h);
        renderSdfCoverage(3, dilatePx, pool.tinted, dsSeed, null, pool.workA.tex);
        copyFboToFbo(pool.tinted, pool.workA);
      }

      blurMaskInPlace(pool.workA, blurPx, 0);
      [accCur, accAlt] = tintAndCompositeMask(
        pool.workA.tex,
        ds.color,
        ds.opacity,
        ds.blendMode,
        false,
        1 + spread01 * 0.8,
        accCur,
        accAlt
      );
    }

    if (styles.outerGlow?.enabled && styles.outerGlow.opacity > 0) {
      const og = styles.outerGlow;
      const sizePx = Math.max(0, og.size * pxScale);
      const spread01 = Math.max(0, Math.min(1, og.spread / 100));
      const dilatePx = spread01 * sizePx * 0.55;
      const blurPx = Math.max(0, sizePx * (1 - spread01 * 0.45));

      pool.workA = ensureFbo(pool.workA, w, h);
      if (dilatePx > 0.5) {
        const outSeed = ensureOutSeed(dilatePx);
        renderSdfCoverage(3, dilatePx, pool.workA, outSeed, null);
      } else {
        copyFboToFbo(ensureBaseAlpha(), pool.workA);
      }

      blurMaskInPlace(pool.workA, blurPx, 0);
      [accCur, accAlt] = tintAndCompositeMask(
        pool.workA.tex,
        og.color,
        og.opacity,
        og.blendMode,
        false,
        1 + spread01 * 0.8,
        accCur,
        accAlt
      );
    }

    if (styles.stroke?.enabled && styles.stroke.opacity > 0 && styles.stroke.position === 'outside') {
      const st = styles.stroke;
      const strokePx = Math.max(0.5, st.size * pxScale);
      const outSeed = ensureOutSeed(strokePx + 2);
      pool.workA = ensureFbo(pool.workA, w, h);
      renderSdfCoverage(0, strokePx, pool.workA, outSeed, null);
      [accCur, accAlt] = tintAndCompositeMask(
        pool.workA.tex,
        st.color,
        st.opacity,
        st.blendMode,
        false,
        1,
        accCur,
        accAlt
      );
    }

    if (phase === 'outer-only') {
      return accCur;
    }
  }

  // --- BODY + INNER GLOW ---
  let activeBody = bodySrcFbo ?? srcFbo;
  if (SURFACE_EFFECTS.some(k => styles[k]?.enabled)) {
    const radius = Math.max(0, ...SURFACE_EFFECTS.map(k => k !== 'gradientOverlay' && styles[k]?.enabled
      ? styles[k].size + styles[k].distance : 0));
    const seed = radius ? ensureInSeed(radius * pxScale + 2) : null;
    pool.workA = ensureFbo(pool.workA, w, h);
    renderSdfCoverage(4, pxScale, pool.workA, null, seed, activeBody.tex);
    activeBody = pool.workA;
  }
  if (styles.innerGlow?.enabled && styles.innerGlow.opacity > 0 && styles.innerGlow.size > 0) {
    const ig = styles.innerGlow;
    const sizePx = Math.max(0.5, ig.size * pxScale);
    const spread01 = Math.max(0, Math.min(1, ig.spread / 100));
    const blurPx = Math.max(0.5, sizePx * (1 - spread01 * 0.4));

    pool.bodyA = ensureFbo(pool.bodyA, w, h);
    pool.bodyB = ensureFbo(pool.bodyB, w, h);
    copyFboToFbo(activeBody, pool.bodyA);

    pool.workA = ensureFbo(pool.workA, w, h);
    extractAlpha(srcFbo.tex, pool.workA, 0, 0, true);
    blurMaskInPlace(pool.workA, blurPx, 1);

    const [bodyAfterIg] = tintAndCompositeMask(
      pool.workA.tex,
      ig.color,
      ig.opacity,
      ig.blendMode,
      true,
      1 + spread01 * 1.4,
      pool.bodyA,
      pool.bodyB
    );
    compositeFbo(accCur, bodyAfterIg, accAlt, 'normal', 1);
    [accCur, accAlt] = [accAlt, accCur];
  } else {
    if (phase === 'inner-on-body') {
      copyFboToFbo(activeBody, accCur);
    } else {
      compositeFbo(accCur, activeBody, accAlt, 'normal', 1);
      [accCur, accAlt] = [accAlt, accCur];
    }
  }

  // --- CENTER / INSIDE STROKE (over body & clipped contents) ---
  if (
    styles.stroke?.enabled &&
    styles.stroke.opacity > 0 &&
    (styles.stroke.position === 'center' || styles.stroke.position === 'inside')
  ) {
    const st = styles.stroke;
    const strokePx = Math.max(0.5, st.size * pxScale);
    const isCenter = st.position === 'center';
    const rNeed = isCenter ? strokePx * 0.5 + 2 : strokePx + 2;
    const outSeed = isCenter ? (baseOutSeed ?? ensureOutSeed(rNeed)) : null;
    const inSeed = baseInSeed ?? ensureInSeed(rNeed);

    pool.workA = ensureFbo(pool.workA, w, h);
    renderSdfCoverage(isCenter ? 1 : 2, strokePx, pool.workA, outSeed, inSeed);
    [accCur, accAlt] = tintAndCompositeMask(
      pool.workA.tex,
      st.color,
      st.opacity,
      st.blendMode,
      false,
      1,
      accCur,
      accAlt
    );
  }

  return accCur;
}
