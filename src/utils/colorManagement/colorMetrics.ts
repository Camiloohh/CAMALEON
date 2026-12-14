import { srgbChannelToLinear } from '../imageColorManagement';
import type { ColorDriftReport } from './types';

export type LabTriple = [number, number, number];

export function srgbByteToXyzD65(rByte: number, gByte: number, bByte: number): [number, number, number] {
  const r = srgbChannelToLinear(rByte / 255);
  const g = srgbChannelToLinear(gByte / 255);
  const b = srgbChannelToLinear(bByte / 255);
  return [
    0.4124564 * r + 0.3575761 * g + 0.1804375 * b,
    0.2126729 * r + 0.7151522 * g + 0.072175 * b,
    0.0193339 * r + 0.119192 * g + 0.9503041 * b,
  ];
}

function labF(t: number): number {
  return t > 216 / 24389 ? Math.cbrt(t) : (841 / 108) * t + 4 / 29;
}

export function xyzD65ToLab(x: number, y: number, z: number): LabTriple {
  const fx = labF(x / 0.95047);
  const fy = labF(y / 1.0);
  const fz = labF(z / 1.08883);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function srgbByteToLab(r: number, g: number, b: number): LabTriple {
  const [x, y, z] = srgbByteToXyzD65(r, g, b);
  return xyzD65ToLab(x, y, z);
}

/**
 * Full CIEDE2000 perceptual color difference (Sharma, Wu, Dalal 2005).
 */
export function deltaE2000(lab1: LabTriple, lab2: LabTriple): number {
  const [L1, a1, b1] = lab1;
  const [L2, a2, b2] = lab2;

  const C1 = Math.hypot(a1, b1);
  const C2 = Math.hypot(a2, b2);
  const Cbar = (C1 + C2) * 0.5;
  const Cbar7 = Math.pow(Cbar, 7);
  const pow25_7 = Math.pow(25, 7);
  const G = 0.5 * (1 - Math.sqrt(Cbar7 / (Cbar7 + pow25_7)));

  const a1p = (1 + G) * a1;
  const a2p = (1 + G) * a2;
  const C1p = Math.hypot(a1p, b1);
  const C2p = Math.hypot(a2p, b2);

  const deg = (rad: number) => (rad * 180) / Math.PI;
  const rad = (d: number) => (d * Math.PI) / 180;

  const hp = (b: number, ap: number) => {
    if (b === 0 && ap === 0) return 0;
    const h = deg(Math.atan2(b, ap));
    return h >= 0 ? h : h + 360;
  };

  const h1p = hp(b1, a1p);
  const h2p = hp(b2, a2p);

  const dLp = L2 - L1;
  const dCp = C2p - C1p;

  let dhp = 0;
  if (C1p * C2p !== 0) {
    const diff = h2p - h1p;
    if (Math.abs(diff) <= 180) dhp = diff;
    else if (diff > 180) dhp = diff - 360;
    else dhp = diff + 360;
  }
  const dHp = 2 * Math.sqrt(C1p * C2p) * Math.sin(rad(dhp * 0.5));

  const Lpbar = (L1 + L2) * 0.5;
  const Cpbar = (C1p + C2p) * 0.5;

  let hpbar = h1p + h2p;
  if (C1p * C2p !== 0) {
    if (Math.abs(h1p - h2p) <= 180) hpbar = (h1p + h2p) * 0.5;
    else if (h1p + h2p < 360) hpbar = (h1p + h2p + 360) * 0.5;
    else hpbar = (h1p + h2p - 360) * 0.5;
  }

  const T =
    1 -
    0.17 * Math.cos(rad(hpbar - 30)) +
    0.24 * Math.cos(rad(2 * hpbar)) +
    0.32 * Math.cos(rad(3 * hpbar + 6)) -
    0.2 * Math.cos(rad(4 * hpbar - 63));

  const dTheta = 30 * Math.exp(-Math.pow((hpbar - 275) / 25, 2));
  const Cpbar7 = Math.pow(Cpbar, 7);
  const RC = 2 * Math.sqrt(Cpbar7 / (Cpbar7 + pow25_7));
  const Lpbar50sq = Math.pow(Lpbar - 50, 2);
  const SL = 1 + (0.015 * Lpbar50sq) / Math.sqrt(20 + Lpbar50sq);
  const SC = 1 + 0.045 * Cpbar;
  const SH = 1 + 0.015 * Cpbar * T;
  const RT = -Math.sin(rad(2 * dTheta)) * RC;

  return Math.sqrt(
    Math.pow(dLp / SL, 2) +
      Math.pow(dCp / SC, 2) +
      Math.pow(dHp / SH, 2) +
      RT * (dCp / SC) * (dHp / SH)
  );
}

/**
 * Compares two equal-length RGBA buffers (expected baseline vs compositor output)
 * and diagnoses gamma drift, shadow/contrast crush, hue shift, or gamut clipping.
 */
export function analyzeColorDrift(
  expectedRgba: Uint8ClampedArray,
  actualRgba: Uint8ClampedArray,
  sampleStride = 1
): ColorDriftReport {
  const totalPixels = Math.min(expectedRgba.length, actualRgba.length) >> 2;
  if (totalPixels === 0) {
    return {
      sampleCount: 0,
      meanDeltaE2000: 0,
      maxDeltaE2000: 0,
      p95DeltaE2000: 0,
      meanDeltaL: 0,
      meanChannelDiff: [0, 0, 0],
      maxChannelDiff: [0, 0, 0],
      midtoneGammaRatio: 1,
      contrastRatio: 1,
      identicalPixelPct: 100,
      outOfGamutPct: 0,
      diagnosedCause: 'Sin píxeles para comparar',
    };
  }

  const step = Math.max(1, Math.round(sampleStride));
  const des: number[] = [];
  let sumDe = 0;
  let maxDe = 0;
  let sumDl = 0;
  let sumDr = 0;
  let sumDg = 0;
  let sumDb = 0;
  let maxDr = 0;
  let maxDg = 0;
  let maxDb = 0;
  let identical = 0;
  let sampleCount = 0;
  let clippedCount = 0;

  let expMinL = 100;
  let expMaxL = 0;
  let actMinL = 100;
  let actMaxL = 0;
  const midExp: number[] = [];
  const midAct: number[] = [];

  for (let p = 0; p < totalPixels; p += step) {
    const i = p * 4;
    if (expectedRgba[i + 3] === 0 && actualRgba[i + 3] === 0) continue;
    sampleCount++;

    const er = expectedRgba[i];
    const eg = expectedRgba[i + 1];
    const eb = expectedRgba[i + 2];
    const ar = actualRgba[i];
    const ag = actualRgba[i + 1];
    const ab = actualRgba[i + 2];

    const dr = ar - er;
    const dg = ag - eg;
    const db = ab - eb;
    sumDr += dr;
    sumDg += dg;
    sumDb += db;
    maxDr = Math.max(maxDr, Math.abs(dr));
    maxDg = Math.max(maxDg, Math.abs(dg));
    maxDb = Math.max(maxDb, Math.abs(db));

    if (dr === 0 && dg === 0 && db === 0 && expectedRgba[i + 3] === actualRgba[i + 3]) {
      identical++;
    }
    if ((ar === 0 || ar === 255 || ag === 0 || ag === 255 || ab === 0 || ab === 255) &&
        (er > 0 && er < 255 && eg > 0 && eg < 255 && eb > 0 && eb < 255)) {
      clippedCount++;
    }

    const labE = srgbByteToLab(er, eg, eb);
    const labA = srgbByteToLab(ar, ag, ab);
    const de = deltaE2000(labE, labA);
    des.push(de);
    sumDe += de;
    if (de > maxDe) maxDe = de;
    sumDl += labA[0] - labE[0];

    if (labE[0] < expMinL) expMinL = labE[0];
    if (labE[0] > expMaxL) expMaxL = labE[0];
    if (labA[0] < actMinL) actMinL = labA[0];
    if (labA[0] > actMaxL) actMaxL = labA[0];

    const eNorm = (0.2126 * er + 0.7152 * eg + 0.0722 * eb) / 255;
    const aNorm = (0.2126 * ar + 0.7152 * ag + 0.0722 * ab) / 255;
    if (eNorm > 0.08 && eNorm < 0.85 && aNorm > 0.01) {
      midExp.push(Math.log(eNorm));
      midAct.push(Math.log(aNorm));
    }
  }

  if (sampleCount === 0) {
    return {
      sampleCount: 0,
      meanDeltaE2000: 0,
      maxDeltaE2000: 0,
      p95DeltaE2000: 0,
      meanDeltaL: 0,
      meanChannelDiff: [0, 0, 0],
      maxChannelDiff: [0, 0, 0],
      midtoneGammaRatio: 1,
      contrastRatio: 1,
      identicalPixelPct: 100,
      outOfGamutPct: 0,
      diagnosedCause: 'Píxeles totalmente transparentes',
    };
  }

  des.sort((a, b) => a - b);
  const p95 = des[Math.min(des.length - 1, Math.floor(des.length * 0.95))];
  const meanDe = sumDe / sampleCount;
  const meanDl = sumDl / sampleCount;
  const expRange = Math.max(1e-3, expMaxL - expMinL);
  const actRange = Math.max(1e-3, actMaxL - actMinL);
  const contrastRatio = actRange / expRange;

  let gammaSum = 0;
  for (let i = 0; i < midExp.length; i++) {
    gammaSum += midAct[i] / midExp[i];
  }
  const midtoneGammaRatio = midExp.length > 0 ? gammaSum / midExp.length : 1;

  let diagnosedCause = 'Fidelidad colorimétrica exacta';
  if (meanDe >= 0.5) {
    if (midtoneGammaRatio > 1.08 && meanDl < -1.2) {
      diagnosedCause = 'Doble curva gamma / aplastamiento de sombras (cICP BT.709 / sRGB implícito)';
    } else if (midtoneGammaRatio < 0.92 && meanDl > 1.2) {
      diagnosedCause = 'Codificación gamma invertida / lavado de negros';
    } else if (Math.abs(sumDr - sumDb) / sampleCount > 2) {
      diagnosedCause = 'Desviación de cromaticidad / matriz de primarios incorrecta';
    } else {
      diagnosedCause = 'Desajuste de perfil de color o transformación implícita';
    }
  }

  return {
    sampleCount,
    meanDeltaE2000: Math.round(meanDe * 1000) / 1000,
    maxDeltaE2000: Math.round(maxDe * 1000) / 1000,
    p95DeltaE2000: Math.round(p95 * 1000) / 1000,
    meanDeltaL: Math.round(meanDl * 1000) / 1000,
    meanChannelDiff: [
      Math.round((sumDr / sampleCount) * 100) / 100,
      Math.round((sumDg / sampleCount) * 100) / 100,
      Math.round((sumDb / sampleCount) * 100) / 100,
    ],
    maxChannelDiff: [maxDr, maxDg, maxDb],
    midtoneGammaRatio: Math.round(midtoneGammaRatio * 1000) / 1000,
    contrastRatio: Math.round(contrastRatio * 1000) / 1000,
    identicalPixelPct: Math.round(((identical / sampleCount) * 100) * 100) / 100,
    outOfGamutPct: Math.round(((clippedCount / sampleCount) * 100) * 100) / 100,
    diagnosedCause,
  };
}
