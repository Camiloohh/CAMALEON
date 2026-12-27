import { shadeSurface } from './surfaceStyles';
import { BlendMode } from '../types/editor';
import { ALLOWED_BLEND_MODES as VALID_BLEND_MODES, mapBlendModeToCanvas2D as mapBlendToCanvas2D } from './blendModes';

export type StrokePosition = 'outside' | 'center' | 'inside';

export interface DropShadowStyle {
  enabled: boolean;
  color: string;
  opacity: number; // 0..100
  blendMode: BlendMode;
  angle: number; // -180..180 degrees (light angle: 120 = top-left light casting shadow bottom-right)
  distance: number; // 0..200 px
  spread: number; // 0..100 %
  size: number; // 0..150 px
}

export interface OuterGlowStyle {
  enabled: boolean;
  color: string;
  opacity: number; // 0..100
  blendMode: BlendMode;
  spread: number; // 0..100 %
  size: number; // 0..150 px
}

export interface InnerGlowStyle {
  enabled: boolean;
  color: string;
  opacity: number; // 0..100
  blendMode: BlendMode;
  spread: number; // 0..100 %
  size: number; // 0..150 px
}

export interface StrokeStyle {
  enabled: boolean;
  size: number; // 1..100 px
  position: StrokePosition;
  color: string;
  opacity: number; // 0..100
  blendMode: BlendMode;
}

export const SURFACE_EFFECTS = ['gradientOverlay', 'innerShadow', 'satin', 'bevel'] as const;
export type SurfaceEffect = typeof SURFACE_EFFECTS[number];
export interface SurfaceStyle {
  enabled: boolean;
  color: string;
  blendMode: BlendMode;
  opacity: number;
  angle: number;
  size: number;
  distance: number;
  depth: number;
  choke: number;
  double: boolean;
  endColor: string;
}

const surfaceDefaults: SurfaceStyle = {
  enabled: false, color: '#000000', endColor: '#ffffff', blendMode: 'normal',
  opacity: 100, angle: 120, size: 24, distance: 0, depth: 100, choke: 0, double: false,
};

export interface LayerStylesConfig extends Record<SurfaceEffect, SurfaceStyle> {
  enabled: boolean;
  dropShadow: DropShadowStyle;
  outerGlow: OuterGlowStyle;
  innerGlow: InnerGlowStyle;
  stroke: StrokeStyle;
}

export const DEFAULT_DROP_SHADOW: DropShadowStyle = {
  enabled: false,
  color: '#000000',
  opacity: 65,
  blendMode: 'multiply',
  angle: 120,
  distance: 12,
  spread: 0,
  size: 16,
};

export const DEFAULT_OUTER_GLOW: OuterGlowStyle = {
  enabled: false,
  color: '#90de4d',
  opacity: 75,
  blendMode: 'screen',
  spread: 0,
  size: 20,
};

export const DEFAULT_INNER_GLOW: InnerGlowStyle = {
  enabled: false,
  color: '#ffffff',
  opacity: 65,
  blendMode: 'screen',
  spread: 0,
  size: 14,
};

export const DEFAULT_STROKE: StrokeStyle = {
  enabled: false,
  size: 4,
  position: 'outside',
  color: '#ffffff',
  opacity: 100,
  blendMode: 'normal',
};

export function createDefaultLayerStyles(): LayerStylesConfig {
  return {
    enabled: true,
    gradientOverlay: { ...surfaceDefaults, angle: 48, size: 360, color: '#151515' },
    innerShadow: { ...surfaceDefaults, blendMode: 'multiply', opacity: 60, distance: 15 },
    satin: { ...surfaceDefaults, blendMode: 'vivid-light', angle: -135, opacity: 50, distance: 3, size: 68, double: true },
    bevel: { ...surfaceDefaults, color: '#ffffff', size: 30, depth: 1000, double: true },
    dropShadow: { ...DEFAULT_DROP_SHADOW },
    outerGlow: { ...DEFAULT_OUTER_GLOW },
    innerGlow: { ...DEFAULT_INNER_GLOW },
    stroke: { ...DEFAULT_STROKE },
  };
}



function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeColor(c: unknown, fallback: string): string {
  if (typeof c === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(c.trim())) {
    const raw = c.trim();
    if (raw.length === 4) {
      return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`.toLowerCase();
    }
    return raw.slice(0, 7).toLowerCase();
  }
  return fallback;
}

function normalizeBlendMode(b: unknown, fallback: BlendMode): BlendMode {
  return typeof b === 'string' && VALID_BLEND_MODES.has(b as BlendMode) ? (b as BlendMode) : fallback;
}

export function normalizeLayerStyles(raw: Partial<LayerStylesConfig> | undefined | null): LayerStylesConfig {
  const def = createDefaultLayerStyles();
  if (!raw || typeof raw !== 'object') return def;

  const surface = (key: SurfaceEffect): SurfaceStyle => {
    const d = def[key], v = raw[key];
    if (!v) return d;
    return {
      enabled: Boolean(v.enabled), color: normalizeColor(v.color, d.color),
      endColor: normalizeColor(v.endColor, d.endColor), blendMode: normalizeBlendMode(v.blendMode, d.blendMode),
      opacity: clampNum(v.opacity, 0, 100, d.opacity), angle: clampNum(v.angle, -180, 180, d.angle),
      size: clampNum(v.size, 1, key === 'gradientOverlay' ? 4096 : 200, d.size),
      distance: clampNum(v.distance, key === 'gradientOverlay' ? -4096 : 0, key === 'gradientOverlay' ? 4096 : 200, d.distance), depth: clampNum(v.depth, 0, 1000, d.depth),
      choke: clampNum(v.choke, 0, 100, 0),
      double: typeof v.double === "boolean" ? v.double : d.double,
    };
  };
  const ds: Partial<DropShadowStyle> = raw.dropShadow && typeof raw.dropShadow === 'object' ? raw.dropShadow : {};
  const og: Partial<OuterGlowStyle> = raw.outerGlow && typeof raw.outerGlow === 'object' ? raw.outerGlow : {};
  const ig: Partial<InnerGlowStyle> = raw.innerGlow && typeof raw.innerGlow === 'object' ? raw.innerGlow : {};
  const st: Partial<StrokeStyle> = raw.stroke && typeof raw.stroke === 'object' ? raw.stroke : {};

  const pos: StrokePosition =
    st.position === 'outside' || st.position === 'center' || st.position === 'inside'
      ? st.position
      : DEFAULT_STROKE.position;

  return {
    enabled: raw.enabled !== false,
    bevel: surface('bevel'), innerShadow: surface('innerShadow'),
    satin: surface('satin'), gradientOverlay: surface('gradientOverlay'),
    dropShadow: {
      enabled: Boolean(ds.enabled),
      color: normalizeColor(ds.color, DEFAULT_DROP_SHADOW.color),
      opacity: clampNum(ds.opacity, 0, 100, DEFAULT_DROP_SHADOW.opacity),
      blendMode: normalizeBlendMode(ds.blendMode, DEFAULT_DROP_SHADOW.blendMode),
      angle: clampNum(ds.angle, -180, 180, DEFAULT_DROP_SHADOW.angle),
      distance: clampNum(ds.distance, 0, 200, DEFAULT_DROP_SHADOW.distance),
      spread: clampNum(ds.spread, 0, 100, DEFAULT_DROP_SHADOW.spread),
      size: clampNum(ds.size, 0, 150, DEFAULT_DROP_SHADOW.size),
    },
    outerGlow: {
      enabled: Boolean(og.enabled),
      color: normalizeColor(og.color, DEFAULT_OUTER_GLOW.color),
      opacity: clampNum(og.opacity, 0, 100, DEFAULT_OUTER_GLOW.opacity),
      blendMode: normalizeBlendMode(og.blendMode, DEFAULT_OUTER_GLOW.blendMode),
      spread: clampNum(og.spread, 0, 100, DEFAULT_OUTER_GLOW.spread),
      size: clampNum(og.size, 0, 150, DEFAULT_OUTER_GLOW.size),
    },
    innerGlow: {
      enabled: Boolean(ig.enabled),
      color: normalizeColor(ig.color, DEFAULT_INNER_GLOW.color),
      opacity: clampNum(ig.opacity, 0, 100, DEFAULT_INNER_GLOW.opacity),
      blendMode: normalizeBlendMode(ig.blendMode, DEFAULT_INNER_GLOW.blendMode),
      spread: clampNum(ig.spread, 0, 100, DEFAULT_INNER_GLOW.spread),
      size: clampNum(ig.size, 0, 150, DEFAULT_INNER_GLOW.size),
    },
    stroke: {
      enabled: Boolean(st.enabled),
      size: clampNum(st.size, 1, 100, DEFAULT_STROKE.size),
      position: pos,
      color: normalizeColor(st.color, DEFAULT_STROKE.color),
      opacity: clampNum(st.opacity, 0, 100, DEFAULT_STROKE.opacity),
      blendMode: normalizeBlendMode(st.blendMode, DEFAULT_STROKE.blendMode),
    },
  };
}

export function cloneLayerStyles(styles: LayerStylesConfig | undefined | null): LayerStylesConfig | undefined {
  if (!styles) return undefined;
  return normalizeLayerStyles(styles);
}

export function hasAnyLayerStyleConfigured(styles: LayerStylesConfig | undefined | null): boolean {
  if (!styles) return false;
  return Boolean(
    SURFACE_EFFECTS.some(k => styles[k]?.enabled) ||
    styles.dropShadow?.enabled ||
      styles.outerGlow?.enabled ||
      styles.innerGlow?.enabled ||
      styles.stroke?.enabled
  );
}

export function hasActiveLayerStyles(styles: LayerStylesConfig | undefined | null): boolean {
  if (!styles || styles.enabled === false) return false;
  return Boolean(
    SURFACE_EFFECTS.some(k => styles[k]?.enabled && styles[k].opacity > 0) ||
    (styles.dropShadow?.enabled && styles.dropShadow.opacity > 0) ||
      (styles.outerGlow?.enabled && styles.outerGlow.opacity > 0 && styles.outerGlow.size >= 0) ||
      (styles.innerGlow?.enabled && styles.innerGlow.opacity > 0 && styles.innerGlow.size > 0) ||
      (styles.stroke?.enabled && styles.stroke.opacity > 0 && styles.stroke.size > 0)
  );
}

export function serializeLayerStyles(styles: LayerStylesConfig | undefined | null): string {
  if (!styles || !hasAnyLayerStyleConfigured(styles)) return 'none';
  const s = normalizeLayerStyles(styles);
  return [
    s.enabled ? '1' : '0',
    ...SURFACE_EFFECTS.filter(k => s[k].enabled).map(k => k + JSON.stringify(s[k])),
    s.dropShadow.enabled
      ? `ds:${s.dropShadow.color}:${s.dropShadow.opacity}:${s.dropShadow.blendMode}:${s.dropShadow.angle}:${s.dropShadow.distance}:${s.dropShadow.spread}:${s.dropShadow.size}`
      : 'ds:0',
    s.outerGlow.enabled
      ? `og:${s.outerGlow.color}:${s.outerGlow.opacity}:${s.outerGlow.blendMode}:${s.outerGlow.spread}:${s.outerGlow.size}`
      : 'og:0',
    s.innerGlow.enabled
      ? `ig:${s.innerGlow.color}:${s.innerGlow.opacity}:${s.innerGlow.blendMode}:${s.innerGlow.spread}:${s.innerGlow.size}`
      : 'ig:0',
    s.stroke.enabled
      ? `st:${s.stroke.size}:${s.stroke.position}:${s.stroke.color}:${s.stroke.opacity}:${s.stroke.blendMode}`
      : 'st:0',
  ].join('|');
}

/**
 * Light-angle convention (Photoshop standard):
 * 120 deg = light from top-left -> shadow shifts down-right (+X, +Y).
 * 0 deg = light from right -> shadow shifts left (-X).
 * 90 deg = light from top -> shadow shifts down (+Y).
 */
export function computeLayerStyleAngleOffset(angleDeg: number, distance: number): { dx: number; dy: number } {
  const rad = (angleDeg * Math.PI) / 180;
  return {
    dx: -Math.cos(rad) * distance,
    dy: Math.sin(rad) * distance,
  };
}

/**
 * Maximum outward document-pixel extent produced by active styles on a layer
 * (used for offscreen padding & banded GPU export overlap halos).
 */
export function computeLayerStyleMaxExtentPx(styles: LayerStylesConfig | undefined | null): number {
  if (!styles || !hasActiveLayerStyles(styles)) return 0;
  let maxPx = 0;
  for (const k of SURFACE_EFFECTS) {
    const effect = styles[k];
    if (effect?.enabled) maxPx = Math.max(maxPx, k === 'gradientOverlay' ? 1 : Math.ceil(effect.size + effect.distance + 3));
  }
  if (styles.dropShadow?.enabled && styles.dropShadow.opacity > 0) {
    maxPx = Math.max(
      maxPx,
      Math.ceil(styles.dropShadow.distance + styles.dropShadow.size * 1.8 + 4)
    );
  }
  if (styles.outerGlow?.enabled && styles.outerGlow.opacity > 0) {
    maxPx = Math.max(maxPx, Math.ceil(styles.outerGlow.size * 1.8 + 4));
  }
  if (styles.stroke?.enabled && styles.stroke.opacity > 0) {
    const outRatio =
      styles.stroke.position === 'outside' ? 1 : styles.stroke.position === 'center' ? 0.5 : 0;
    maxPx = Math.max(maxPx, Math.ceil(styles.stroke.size * outRatio + 3));
  }
  return maxPx;
}

export function hexToRgbNormalized(hex: string): [number, number, number] {
  const clean = normalizeColor(hex, '#000000').slice(1);
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}



function makeOffscreenCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

function buildAlphaTintedBlurCanvas(
  sourceCanvas: HTMLCanvasElement,
  color: string,
  blurPx: number,
  spreadPct: number,
  offsetX: number,
  offsetY: number
): HTMLCanvasElement {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const out = makeOffscreenCanvas(w, h);
  const ctx = out.getContext('2d');
  if (!ctx) return out;

  // Create solid-tinted silhouette first
  const sil = makeOffscreenCanvas(w, h);
  const silCtx = sil.getContext('2d');
  if (!silCtx) return out;
  silCtx.drawImage(sourceCanvas, 0, 0);
  silCtx.globalCompositeOperation = 'source-in';
  silCtx.fillStyle = color;
  silCtx.fillRect(0, 0, w, h);

  const spread01 = Math.max(0, Math.min(1, spreadPct / 100));
  const effBlur = Math.max(0, blurPx * (1 - spread01 * 0.45));

  ctx.save();
  if (effBlur > 0.1) {
    ctx.filter = `blur(${(effBlur * 0.5).toFixed(2)}px)`;
  }
  ctx.drawImage(sil, offsetX, offsetY);
  // Subtle reinforcement when spread > 0 so spread expands core silhouette density
  if (spread01 > 0.05) {
    const passes = Math.min(4, Math.ceil(spread01 * 3));
    ctx.globalAlpha = Math.min(1, spread01 * 0.85);
    for (let i = 0; i < passes; i++) {
      ctx.drawImage(sil, offsetX, offsetY);
    }
  }
  ctx.restore();
  return out;
}

function buildStrokeRingCanvas(
  sourceCanvas: HTMLCanvasElement,
  sizePx: number,
  position: StrokePosition,
  color: string
): HTMLCanvasElement {
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const out = makeOffscreenCanvas(w, h);
  const ctx = out.getContext('2d');
  if (!ctx || sizePx <= 0) return out;

  // Multi-angle stamp dilation creates accurate morphological stroke around arbitrary alpha silhouettes
  const steps = Math.max(12, Math.min(48, Math.ceil(sizePx * 3)));
  const sil = makeOffscreenCanvas(w, h);
  const silCtx = sil.getContext('2d');
  if (!silCtx) return out;
  silCtx.drawImage(sourceCanvas, 0, 0);
  silCtx.globalCompositeOperation = 'source-in';
  silCtx.fillStyle = color;
  silCtx.fillRect(0, 0, w, h);

  if (position === 'outside' || position === 'center') {
    const outerRadius = position === 'outside' ? sizePx : sizePx * 0.5;
    const dilated = makeOffscreenCanvas(w, h);
    const dCtx = dilated.getContext('2d');
    if (dCtx) {
      for (let i = 0; i < steps; i++) {
        const a = (i / steps) * Math.PI * 2;
        dCtx.drawImage(sil, Math.cos(a) * outerRadius, Math.sin(a) * outerRadius);
      }
      if (outerRadius > 2) {
        const midR = outerRadius * 0.5;
        for (let i = 0; i < steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          dCtx.drawImage(sil, Math.cos(a) * midR, Math.sin(a) * midR);
        }
      }
      dCtx.drawImage(sil, 0, 0);
      if (position === 'outside') {
        dCtx.globalCompositeOperation = 'destination-out';
        dCtx.drawImage(sourceCanvas, 0, 0);
      }
      ctx.drawImage(dilated, 0, 0);
    }
  }

  if (position === 'inside' || position === 'center') {
    const innerRadius = position === 'inside' ? sizePx : sizePx * 0.5;
    // Inverted silhouette eroded inward via dilation of complement
    const inv = makeOffscreenCanvas(w, h);
    const invCtx = inv.getContext('2d');
    if (invCtx) {
      invCtx.fillStyle = color;
      invCtx.fillRect(0, 0, w, h);
      invCtx.globalCompositeOperation = 'destination-out';
      invCtx.drawImage(sourceCanvas, 0, 0);

      const innerRing = makeOffscreenCanvas(w, h);
      const irCtx = innerRing.getContext('2d');
      if (irCtx) {
        for (let i = 0; i < steps; i++) {
          const a = (i / steps) * Math.PI * 2;
          irCtx.drawImage(inv, Math.cos(a) * innerRadius, Math.sin(a) * innerRadius);
        }
        if (innerRadius > 2) {
          const midR = innerRadius * 0.5;
          for (let i = 0; i < steps; i++) {
            const a = (i / steps) * Math.PI * 2;
            irCtx.drawImage(inv, Math.cos(a) * midR, Math.sin(a) * midR);
          }
        }
        irCtx.drawImage(inv, 0, 0);
        irCtx.globalCompositeOperation = 'destination-in';
        irCtx.drawImage(sourceCanvas, 0, 0);
        ctx.drawImage(innerRing, 0, 0);
      }
    }
  }

  return out;
}

/**
 * Software Canvas2D parity renderer for Layer Styles (Drop Shadow, Outer Glow, Inner Glow, Stroke).
 * Accepts `sourceCanvas` holding the layer's rendered RGBA pixels in the target viewport/export space,
 * and returns a composited canvas with all active layer styles applied at `pxScale` (viewport/export scale).
 */
export function renderLayerWithStylesCanvas2D(
  sourceCanvas: HTMLCanvasElement,
  styles: LayerStylesConfig | undefined | null,
  pxScale = 1,
  bodyOverrideCanvas?: HTMLCanvasElement, offsetY = 0, offsetX = 0
): HTMLCanvasElement {
  const bodySrc = bodyOverrideCanvas ?? sourceCanvas;
  if (!styles || !hasActiveLayerStyles(styles)) return bodySrc;
  const w = sourceCanvas.width;
  const h = sourceCanvas.height;
  const out = makeOffscreenCanvas(w, h);
  const ctx = out.getContext('2d');
  if (!ctx) return bodySrc;

  // 1. Drop Shadow (behind layer)
  if (styles.dropShadow?.enabled && styles.dropShadow.opacity > 0) {
    const { dx, dy } = computeLayerStyleAngleOffset(
      styles.dropShadow.angle,
      styles.dropShadow.distance * pxScale
    );
    const dsCanvas = buildAlphaTintedBlurCanvas(
      sourceCanvas,
      styles.dropShadow.color,
      styles.dropShadow.size * pxScale,
      styles.dropShadow.spread,
      dx,
      dy
    );
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, styles.dropShadow.opacity / 100));
    ctx.globalCompositeOperation = mapBlendToCanvas2D(styles.dropShadow.blendMode);
    ctx.drawImage(dsCanvas, 0, 0);
    ctx.restore();
  }

  // 2. Outer Glow (behind layer)
  if (styles.outerGlow?.enabled && styles.outerGlow.opacity > 0) {
    const ogCanvas = buildAlphaTintedBlurCanvas(
      sourceCanvas,
      styles.outerGlow.color,
      styles.outerGlow.size * pxScale,
      styles.outerGlow.spread,
      0,
      0
    );
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, styles.outerGlow.opacity / 100));
    ctx.globalCompositeOperation = mapBlendToCanvas2D(styles.outerGlow.blendMode);
    ctx.drawImage(ogCanvas, 0, 0);
    ctx.restore();
  }

  // 3. Outside Stroke (behind layer fill so semi-transparent border fringes cleanly)
  if (styles.stroke?.enabled && styles.stroke.opacity > 0 && styles.stroke.position === 'outside') {
    const stCanvas = buildStrokeRingCanvas(
      sourceCanvas,
      Math.max(0.5, styles.stroke.size * pxScale),
      'outside',
      styles.stroke.color
    );
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, styles.stroke.opacity / 100));
    ctx.globalCompositeOperation = mapBlendToCanvas2D(styles.stroke.blendMode);
    ctx.drawImage(stCanvas, 0, 0);
    ctx.restore();
  }

  // 4. Layer content + Inner Glow (clipped to layer alpha)
  const body = makeOffscreenCanvas(w, h);
  const bodyCtx = body.getContext('2d');
  if (bodyCtx) {
    bodyCtx.drawImage(bodySrc, 0, 0);
    if (SURFACE_EFFECTS.some(k => styles[k]?.enabled)) {
      const image = bodyCtx.getImageData(0, 0, w, h);
      shadeSurface(image.data, w, h, normalizeLayerStyles(styles), pxScale, offsetX, offsetY, hexToRgbNormalized);
      bodyCtx.putImageData(image, 0, 0);
    }
    if (styles.innerGlow?.enabled && styles.innerGlow.opacity > 0 && styles.innerGlow.size > 0) {
      const inv = makeOffscreenCanvas(w, h);
      const invCtx = inv.getContext('2d');
      if (invCtx) {
        invCtx.fillStyle = styles.innerGlow.color;
        invCtx.fillRect(0, 0, w, h);
        invCtx.globalCompositeOperation = 'destination-out';
        invCtx.drawImage(sourceCanvas, 0, 0);

        const blurredInv = makeOffscreenCanvas(w, h);
        const biCtx = blurredInv.getContext('2d');
        if (biCtx) {
          const igBlur = Math.max(
            0.5,
            styles.innerGlow.size * pxScale * (1 - (styles.innerGlow.spread / 100) * 0.45)
          );
          biCtx.filter = `blur(${(igBlur * 0.5).toFixed(2)}px)`;
          biCtx.drawImage(inv, 0, 0);

          const clippedIg = makeOffscreenCanvas(w, h);
          const ciCtx = clippedIg.getContext('2d');
          if (ciCtx) {
            ciCtx.drawImage(blurredInv, 0, 0);
            ciCtx.globalCompositeOperation = 'destination-in';
            ciCtx.drawImage(sourceCanvas, 0, 0);

            bodyCtx.save();
            bodyCtx.globalAlpha = Math.max(0, Math.min(1, styles.innerGlow.opacity / 100));
            bodyCtx.globalCompositeOperation = mapBlendToCanvas2D(styles.innerGlow.blendMode);
            bodyCtx.drawImage(clippedIg, 0, 0);
            bodyCtx.restore();
          }
        }
      }
    }
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.drawImage(body, 0, 0);
    ctx.restore();
  }

  // 5. Center / Inside Stroke (over layer fill)
  if (
    styles.stroke?.enabled &&
    styles.stroke.opacity > 0 &&
    (styles.stroke.position === 'center' || styles.stroke.position === 'inside')
  ) {
    const stCanvas = buildStrokeRingCanvas(
      sourceCanvas,
      Math.max(0.5, styles.stroke.size * pxScale),
      styles.stroke.position,
      styles.stroke.color
    );
    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, styles.stroke.opacity / 100));
    ctx.globalCompositeOperation = mapBlendToCanvas2D(styles.stroke.blendMode);
    ctx.drawImage(stCanvas, 0, 0);
    ctx.restore();
  }

  return out;
}
