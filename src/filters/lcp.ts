import { readLensProfile, type LensProfile, type LcpRow } from './rawLens';
import type { CameraExif } from '../utils/cameraExif';

// Adobe camera-profile RDF uses both attributes and child elements. Scope reads to
// one model so that e.g. a chromatic submodel cannot replace the distortion center.
function field(el: Element, key: string): string {
  for (const a of Array.from(el.attributes)) if (a.localName === key) return a.value.trim();
  for (const c of Array.from(el.children))
    if (c.localName === key && !c.childElementCount) return c.textContent?.trim() ?? '';
  return '';
}
function value(el: Element, key: string, fallback = 0) {
  const text = field(el, key);
  if (!text) return fallback;
  const n = Number(text);
  if (!Number.isFinite(n)) throw new Error('Coeficiente LCP no válido.');
  return n;
}
function description(el: Element) {
  return Array.from(el.children).find((c) => c.localName === 'Description') ?? el;
}
function frame(el: Element, defaultScale: number): [number, number, number, number] {
  const fx = value(el, 'FocalLengthX', defaultScale);
  return [fx, value(el, 'FocalLengthY', fx), value(el, 'ImageXCenter', 0.5), value(el, 'ImageYCenter', 0.5)];
}
export function loadLcp(xml: string, file: string, exif?: CameraExif): LensProfile {
  if (xml.length > 4 * 1024 * 1024 || /<!DOCTYPE|<!ENTITY/i.test(xml)) throw new Error('XML LCP no admitido.');
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const all = Array.from(doc.getElementsByTagName('*'));
  const fisheye = all.some((e) => e.localName === 'FisheyeModel');
  const models = all.filter((e) => e.localName === (fisheye ? 'FisheyeModel' : 'PerspectiveModel'));
  if (all.length > 60000 || models.length > 1024 || all.some((e) => e.localName === 'parsererror'))
    throw new Error('Archivo LCP no válido.');
  if (!models.length) throw new Error('No se encontró un modelo óptico LCP.');
  const first = (key: string) => {
    for (const el of all) {
      const text = field(el, key);
      if (text) return text;
    }
    return '';
  };
  const crop = Number(first('SensorFormatFactor') || 1);
  const selected = new Map<number, { row: LcpRow; score: number }>();
  for (const model of models) {
    if (!model.parentElement) continue;
    const base = description(model),
      parent = model.parentElement!;
    const get = (key: string) =>
      field(base, key) || field(parent, key) || (parent.parentElement ? field(parent.parentElement, key) : '');
    const mm = Number(get('FocalLength'));
    if (!mm || !Number.isFinite(mm)) continue;
    const fallback = Number(get('FocalLength35mm') || mm * crop) / 35;
    const radial = (i: number) => value(base, 'RadialDistortParam' + i);
    const vig =
      model.getElementsByTagNameNS('*', 'VignetteModel')[0] ??
      Array.from(parent.children).find((e) => e.localName === 'VignetteModel');
    const v = vig && description(vig);
    const sub = (key: string) => model.getElementsByTagNameNS('*', key)[0];
    const green = sub('ChromaticGreenModel');
    const reference = frame(green ? description(green) : base, fallback);
    const channel = (key: string) => {
      const node = sub(key);
      if (!node) return [...reference, 0, 0, 0, 0, 0, 1];
      const el = description(node);
      const k = (i: number) => value(el, 'RadialDistortParam' + i);
      return [
        ...frame(el, reference[0]),
        k(1),
        k(2),
        k(3),
        value(el, 'TangentialDistortParam2', k(5)),
        value(el, 'TangentialDistortParam1', k(4)),
        value(el, 'ScaleFactor', 1),
      ];
    };
    const ca = !!(sub('ChromaticRedGreenModel') || sub('ChromaticBlueGreenModel'));
    const row: LcpRow = [
      mm,
      ...frame(base, fallback),
      radial(1),
      radial(2),
      radial(3),
      value(base, 'TangentialDistortParam2', radial(5)),
      value(base, 'TangentialDistortParam1', radial(4)),
      ...frame(v ?? base, fallback),
      ...([1, 2, 3].map((i) => (v ? value(v, 'VignetteModelParam' + i) : 0)) as [number, number, number]),
      ...reference,
      ...channel('ChromaticRedGreenModel'),
      ...channel('ChromaticBlueGreenModel'),
      Number(ca),
    ];
    if (!fisheye && !ca && !row.slice(5, 10).some(Boolean) && !row.slice(14, 17).some(Boolean)) continue;
    const aperture = Number(get('ApertureValue')),
      distance = Number(get('FocusDistance'));
    const score =
      (aperture && exif?.aperture ? Math.abs(aperture - exif.aperture) : 0) +
      (distance > 0 && exif?.distance ? Math.abs(Math.log(distance / exif.distance)) : 0) +
      value(base, 'ResidualMeanError') * 0.001;
    if (!selected.has(mm) || score < selected.get(mm)!.score) selected.set(mm, { row, score });
  }
  const rows = [...selected.values()].map((m) => m.row).sort((a, b) => a[0] - b[0]);
  if (!rows.length) throw new Error('El LCP no contiene distorsión o viñeteado compatible.');
  const focal = Math.max(rows[0][0], Math.min(rows.at(-1)![0], exif?.focal || rows[0][0]));
  const profile = readLensProfile({
    name: first('LensPrettyName') || first('Lens') || file,
    camera: first('CameraPrettyName') || first('Model'),
    crop,
    cameraCrop: crop,
    aspect: 1.5,
    focal,
    a: 0,
    b: 0,
    c: 0,
    amount: 100,
    lcp: {
      rows,
      fisheye,
      vignette: rows.some((r) => r.slice(14, 17).some(Boolean)) ? 100 : 0,
      chromatic: rows.some((r) => r[41]) ? 100 : 0,
    },
  });
  if (!profile) throw new Error('Calibración LCP fuera de rango.');
  return profile;
}
