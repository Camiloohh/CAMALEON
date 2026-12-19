/**
 * Pure stylus dynamics engine for graphic tablets (Wacom / Huion / Apple Pencil / Surface Pen).
 * Maps PointerEvent pressure, tiltX, tiltY, twist, and stroke velocity to brush size,
 * opacity, flow, angle, roundness, scatter, grain, and wet smudge pigment pickup.
 */

export interface StylusTelemetry {
  pointerType: string;
  pressure: number; // 0..1
  tiltX: number; // -90..90 deg
  tiltY: number; // -90..90 deg
  twist: number; // 0..359 deg
  velocityPxPerMs: number; // >= 0
}

export interface StylusDynamicsConfig {
  enabled: boolean;
  sizeFromPressure: boolean;
  flowFromPressure: boolean;
  sizeFromTilt: boolean;
  opacityFromTilt: boolean;
  angleFromTwist: boolean;
  roundnessFromTilt: boolean;
  usePredictedEvents: boolean;
  scatterAmount: number; // 0..1 (fraction of brush size)
  grainAmount: number; // 0..1
  smudgeStrength: number; // 0..1 (0 = normal paint, >0 = wet pigment drag)
}

export const DEFAULT_STYLUS_DYNAMICS: StylusDynamicsConfig = {
  enabled: true,
  sizeFromPressure: true,
  flowFromPressure: true,
  sizeFromTilt: false,
  opacityFromTilt: false,
  angleFromTwist: true,
  roundnessFromTilt: true,
  usePredictedEvents: false,
  scatterAmount: 0,
  grainAmount: 0,
  smudgeStrength: 0,
};

export interface EvaluatedStylusDab {
  size: number;
  opacityPct: number;
  flowPct: number;
  angleDeg: number;
  roundness: number; // 0.1..1.0
  scatterOffsetX: number;
  scatterOffsetY: number;
  grainMultiplier: number; // 0.25..1.0
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/**
 * Computes normalized tilt magnitude [0..1] and azimuth angle in degrees from tiltX/tiltY.
 */
export function computeTiltPolar(tiltX: number, tiltY: number): {
  magnitude01: number;
  azimuthDeg: number;
} {
  const tx = clamp(Number.isFinite(tiltX) ? tiltX : 0, -90, 90);
  const ty = clamp(Number.isFinite(tiltY) ? tiltY : 0, -90, 90);
  const mag = clamp(Math.hypot(tx, ty) / 90, 0, 1);
  const azimuthDeg = mag > 0.001 ? ((Math.atan2(ty, tx) * 180) / Math.PI + 360) % 360 : 0;
  return { magnitude01: mag, azimuthDeg };
}

/**
 * Deterministic pseudo-random float in [-1, 1] for repeatable scatter / grain jitter.
 */
export function deterministicSignedHash(seed: number): number {
  const s = Math.sin(seed * 12.9898 + 78.233) * 43758.5453123;
  return (s - Math.floor(s)) * 2 - 1;
}

/**
 * Evaluates all per-dab brush parameters driven by stylus hardware telemetry.
 */
export function evaluateStylusDab(
  base: {
    size: number;
    opacityPct: number;
    flowPct: number;
    angleDeg: number;
    roundness: number;
  },
  telemetry: StylusTelemetry,
  config: Partial<StylusDynamicsConfig> = {},
  dabSeed = 0
): EvaluatedStylusDab {
  const cfg: StylusDynamicsConfig = { ...DEFAULT_STYLUS_DYNAMICS, ...config };
  const isPen = telemetry.pointerType === 'pen';
  const p = isPen ? clamp(Number.isFinite(telemetry.pressure) ? telemetry.pressure : 0.5, 0.05, 1) : 1;
  const { magnitude01: tiltMag, azimuthDeg } = isPen
    ? computeTiltPolar(telemetry.tiltX, telemetry.tiltY)
    : { magnitude01: 0, azimuthDeg: 0 };
  const twist = isPen && Number.isFinite(telemetry.twist) ? ((telemetry.twist % 360) + 360) % 360 : 0;

  let size = Math.max(1, base.size);
  let opacityPct = clamp(base.opacityPct, 1, 100);
  let flowPct = clamp(base.flowPct, 1, 100);
  let angleDeg = base.angleDeg;
  let roundness = clamp(base.roundness, 0.1, 1);

  if (cfg.enabled && isPen) {
    if (cfg.sizeFromPressure) {
      size = Math.max(1, size * (0.25 + 0.75 * p));
    }
    if (cfg.flowFromPressure) {
      flowPct = Math.max(5, flowPct * (0.35 + 0.65 * p));
    }
    if (cfg.sizeFromTilt && tiltMag > 0.01) {
      // Tilting stylus widens the tip up to +80% (graphite shading feel)
      size = Math.max(1, size * (1 + tiltMag * 0.8));
    }
    if (cfg.opacityFromTilt && tiltMag > 0.01) {
      // Tilting slightly softens opacity for natural shading
      opacityPct = clamp(opacityPct * (1 - tiltMag * 0.45), 10, 100);
    }
    if (cfg.roundnessFromTilt && tiltMag > 0.01) {
      roundness = clamp(roundness * (1 - tiltMag * 0.65), 0.15, 1);
    }
    if (cfg.angleFromTwist) {
      if (twist > 0.01) {
        angleDeg = (angleDeg + twist) % 360;
      } else if (tiltMag > 0.08) {
        angleDeg = (angleDeg + azimuthDeg) % 360;
      }
    }
  }

  const scatter = clamp(cfg.scatterAmount, 0, 1.5);
  const scatterOffsetX =
    scatter > 0 ? deterministicSignedHash(dabSeed + 1.37) * size * scatter : 0;
  const scatterOffsetY =
    scatter > 0 ? deterministicSignedHash(dabSeed + 5.91) * size * scatter : 0;

  const grain = clamp(cfg.grainAmount, 0, 1);
  const grainNoise = (deterministicSignedHash(dabSeed * 3.17 + 11.4) + 1) * 0.5;
  const grainMultiplier = grain > 0 ? 1 - grain * 0.65 * (1 - grainNoise) : 1;

  return {
    size,
    opacityPct,
    flowPct,
    angleDeg,
    roundness,
    scatterOffsetX,
    scatterOffsetY,
    grainMultiplier: clamp(grainMultiplier, 0.25, 1),
  };
}

/**
 * Mixes wet pigment between an existing canvas pixel and the brush pickup buffer (Smudge mode).
 * Returns straight-alpha RGBA values without mutating input arrays.
 */
export function mixSmudgePigment(
  dstRgba: readonly [number, number, number, number],
  pickupRgba: readonly [number, number, number, number],
  strength: number,
  flow01 = 1
): {
  outPixel: [number, number, number, number];
  nextPickup: [number, number, number, number];
} {
  const s = clamp(strength, 0, 1) * clamp(flow01, 0, 1);
  const dstA = clamp(dstRgba[3] / 255, 0, 1);
  const pickA = clamp(pickupRgba[3] / 255, 0, 1);

  const outA = clamp(dstA * (1 - s) + pickA * s, 0, 1);
  const outR = outA > 1e-4 ? (dstRgba[0] * dstA * (1 - s) + pickupRgba[0] * pickA * s) / outA : 0;
  const outG = outA > 1e-4 ? (dstRgba[1] * dstA * (1 - s) + pickupRgba[1] * pickA * s) / outA : 0;
  const outB = outA > 1e-4 ? (dstRgba[2] * dstA * (1 - s) + pickupRgba[2] * pickA * s) / outA : 0;

  // Brush pickup absorbs a portion of the underlying pigment while dragging
  const absorb = 1 - s * 0.55;
  const nextA = clamp(pickA * (1 - absorb) + dstA * absorb, 0, 1);
  const nextR = nextA > 1e-4 ? (pickupRgba[0] * pickA * (1 - absorb) + dstRgba[0] * dstA * absorb) / nextA : 0;
  const nextG = nextA > 1e-4 ? (pickupRgba[1] * pickA * (1 - absorb) + dstRgba[1] * dstA * absorb) / nextA : 0;
  const nextB = nextA > 1e-4 ? (pickupRgba[2] * pickA * (1 - absorb) + dstRgba[2] * dstA * absorb) / nextA : 0;

  return {
    outPixel: [
      Math.round(clamp(outR, 0, 255)),
      Math.round(clamp(outG, 0, 255)),
      Math.round(clamp(outB, 0, 255)),
      Math.round(outA * 255),
    ],
    nextPickup: [
      Math.round(clamp(nextR, 0, 255)),
      Math.round(clamp(nextG, 0, 255)),
      Math.round(clamp(nextB, 0, 255)),
      Math.round(nextA * 255),
    ],
  };
}
