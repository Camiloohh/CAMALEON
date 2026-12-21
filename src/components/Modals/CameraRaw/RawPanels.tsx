import React, { useState } from 'react';
import { Aperture, ChevronDown, CircleDashed, CircleDot, Eye, EyeOff, Focus, Palette, Plus, RotateCcw, SlidersHorizontal, Sparkles, Sun, Thermometer, Trash2, TrendingUp } from 'lucide-react';
import { bands, limits, maskLimits, rawMask, rawSettings, type CameraRawData, type RawKey, type RawMask } from '../../../filters/cameraRaw';
import { CurvesControl } from '../../RightPanel/AdjustmentControls/CurvesControl';
import { RangeSlider } from '../../Common/RangeSlider';
import { StyledSelect } from '../../Common/StyledSelect';
import { useI18n } from '../../../i18n/useI18n';

const labels: Record<RawKey, string> = {
  exposure: 'Exposición', contrast: 'Contraste', highlights: 'Iluminaciones', shadows: 'Sombras', whites: 'Blancos', blacks: 'Negros',
  temperature: 'Temperatura', tint: 'Matiz', vibrance: 'Intensidad', saturation: 'Saturación',
  texture: 'Textura', clarity: 'Claridad', dehaze: 'Borrar neblina', glow: 'Resplandor',
  sharpen: 'Enfoque', radius: 'Radio', masking: 'Máscara de enfoque', luminanceNoise: 'Ruido de luminancia', colorNoise: 'Ruido de color', detail: 'Conservar detalle',
  vignette: 'Viñeta', midpoint: 'Punto medio', roundness: 'Redondez', feather: 'Desvanecer', grain: 'Grano', grainSize: 'Tamaño', roughness: 'Rugosidad',
  shadowHue: 'Tono', shadowSat: 'Saturación', shadowLight: 'Luminancia', midHue: 'Tono', midSat: 'Saturación', midLight: 'Luminancia',
  highHue: 'Tono', highSat: 'Saturación', highLight: 'Luminancia', balance: 'Equilibrio', blending: 'Fusión',
  redHue: 'Tono rojo', redSat: 'Saturación roja', greenHue: 'Tono verde', greenSat: 'Saturación verde', blueHue: 'Tono azul', blueSat: 'Saturación azul',
  redFringe: 'Franja roja', blueFringe: 'Franja azul', blur: 'Desenfoque', focusX: 'Centro X', focusY: 'Centro Y', focusWidth: 'Zona enfocada', transition: 'Transición',
};
const labelsEn: Record<RawKey, string> = {
  exposure: 'Exposure', contrast: 'Contrast', highlights: 'Highlights', shadows: 'Shadows', whites: 'Whites', blacks: 'Blacks',
  temperature: 'Temperature', tint: 'Tint', vibrance: 'Vibrance', saturation: 'Saturation',
  texture: 'Texture', clarity: 'Clarity', dehaze: 'Dehaze', glow: 'Glow',
  sharpen: 'Sharpen', radius: 'Radius', masking: 'Masking', luminanceNoise: 'Luminance noise', colorNoise: 'Color noise', detail: 'Detail',
  vignette: 'Vignette', midpoint: 'Midpoint', roundness: 'Roundness', feather: 'Feather', grain: 'Grain', grainSize: 'Size', roughness: 'Roughness',
  shadowHue: 'Hue', shadowSat: 'Saturation', shadowLight: 'Luminance', midHue: 'Hue', midSat: 'Saturation', midLight: 'Luminance',
  highHue: 'Hue', highSat: 'Saturation', highLight: 'Luminance', balance: 'Balance', blending: 'Blending',
  redHue: 'Red hue', redSat: 'Red saturation', greenHue: 'Green hue', greenSat: 'Green saturation', blueHue: 'Blue hue', blueSat: 'Blue saturation',
  redFringe: 'Red fringe', blueFringe: 'Blue fringe', blur: 'Blur', focusX: 'Center X', focusY: 'Center Y', focusWidth: 'Focus zone', transition: 'Transition',
};
const groupNamesEn: Record<string, string> = {
  light: 'Light', color: 'Color', effects: 'Effects', curves: 'Curve', mixer: 'Color Mixer',
  grade: 'Color Grading', detail: 'Detail', optics: 'Optics', lens: 'Lens Blur', calibration: 'Calibration',
};
const defaults = rawSettings();
const spectrum = 'linear-gradient(90deg,#f65353,#edce46,#57bd5c,#49b7be,#5c71df,#c766da,#f65353)';
const tracks: Partial<Record<RawKey, string>> = {
  temperature: 'linear-gradient(90deg,#4588f3,#888,#fac354)', tint: 'linear-gradient(90deg,#5dc673,#888,#d968c8)',
  saturation: 'linear-gradient(90deg,#777,#aaa,#f47a4e)', vibrance: 'linear-gradient(90deg,#777,#b8aa99,#64bdda)',
  shadowHue: spectrum, midHue: spectrum, highHue: spectrum,
};
const groups: [string, string, typeof Sun, RawKey[]][] = [
  ['light', 'Luz', Sun, ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks']],
  ['color', 'Color', Thermometer, ['temperature', 'tint', 'vibrance', 'saturation']],
  ['effects', 'Efectos', Sparkles, ['texture', 'clarity', 'dehaze', 'glow', 'vignette', 'midpoint', 'roundness', 'feather', 'grain', 'grainSize', 'roughness']],
  ['curves', 'Curva', TrendingUp, []],
  ['mixer', 'Mezclador de colores', Palette, []],
  ['grade', 'Gradación de color', CircleDot, ['shadowHue', 'shadowSat', 'shadowLight', 'midHue', 'midSat', 'midLight', 'highHue', 'highSat', 'highLight', 'blending', 'balance']],
  ['detail', 'Detalle', Focus, ['sharpen', 'radius', 'masking', 'luminanceNoise', 'colorNoise', 'detail']],
  ['optics', 'Óptica', Aperture, ['redFringe', 'blueFringe']],
  ['lens', 'Desenfoque de lente', CircleDashed, ['blur', 'focusX', 'focusY', 'focusWidth', 'transition']],
  ['calibration', 'Calibración', SlidersHorizontal, ['redHue', 'redSat', 'greenHue', 'greenSat', 'blueHue', 'blueSat']],
];

export function Slider({ id, label, value, spec, change, track }: {
id: string; label: string; value: number; spec: readonly number[];
  change: (v: number) => void; track?: string
}) {
  const { tr } = useI18n();
  const [min, max, base, step] = spec;
  const [draft, setDraft] = useState<{ text: string; value: number } | null>(null);
  return <div className="raw-slider">
    <div className="flex items-center justify-between">
      <label htmlFor={'raw-' + id} title={tr('Doble clic para restablecer', 'Double-click to reset')} onDoubleClick={() => change(base)}>{label}</label>
      <input type="number" data-testid={'raw-' + id} id={'raw-' + id} min={min} max={max} step={step}
        value={draft?.value === value ? draft.text : Number(value.toFixed(2))} onFocus={e => e.currentTarget.select()} onBlur={() => setDraft(null)}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
        onChange={e => {
          const text = e.currentTarget.value;
          const next = text && Number.isFinite(+text) ? Math.max(min, Math.min(max, +text)) : value;
          setDraft({ text, value: next });
          if (next !== value) change(next);
        }} />
    </div>
    <RangeSlider aria-label={label} data-testid={'raw-range-' + id} value={value} min={min} max={max} step={step}
      trackBackground={track} hideFill={!!track} onValueChange={change} />
  </div>;
}

export interface PanelProps { d: CameraRawData; patch: (values: Partial<CameraRawData>) => void }
export function RawPanels({ d, patch }: PanelProps) {
  const { locale, tr } = useI18n();
  const activeLabels = locale === 'en' ? labelsEn : labels;
  const [open, setOpen] = useState(['light', 'color']);
  const [band, setBand] = useState(0);
  const [zone, setZone] = useState(0);
  const control = (key: RawKey) => <Slider key={key} id={key} label={activeLabels[key]} value={d[key]} spec={limits[key]}
    change={v => patch({ [key]: v })} track={tracks[key]} />;
  return <>{groups.map(([id, nameEs, Icon, keys]) => {
    const name = locale === 'en' ? (groupNamesEn[id] ?? nameEs) : nameEs;
    const expanded = open.includes(id);
    const special = id === 'curves' ? 'curves' : id === 'mixer' ? 'mixer' : id === 'color' ? 'mono' : null;
    const changed = keys.some(k => d[k] !== defaults[k]) || (special && JSON.stringify(d[special]) !== JSON.stringify(defaults[special]));
    const reset = () => patch({ ...Object.fromEntries(keys.map(k => [k, defaults[k]])), ...(special ? { [special]: defaults[special] } : {}) });
    return <section key={id}>
      <div className="flex items-center pr-3">
        <button className="raw-section" type="button" data-testid={'raw-section-' + id} aria-expanded={expanded}
          onClick={() => setOpen(expanded ? open.filter(v => v !== id) : [...open, id])}>
          <ChevronDown size={13} className={expanded ? '' : '-rotate-90'} /><Icon size={15} />{name}
          {changed && <i className="raw-dot" />}
        </button>
        <button className="raw-btn" disabled={!changed} aria-label={tr('Restablecer ', 'Reset ') + name} title={tr('Restablecer ', 'Reset ') + name} onClick={reset}><RotateCcw size={13} /></button>
      </div>
      {expanded && <div className="px-4 pb-3">
        {id === 'color' && <div className="raw-segments mb-2">
          <button aria-pressed={!d.mono} onClick={() => patch({ mono: false })}>{tr('Color', 'Color')}</button>
          <button data-testid="raw-mono" aria-pressed={d.mono} onClick={() => patch({ mono: true })}>{tr('Blanco y negro', 'Black & White')}</button>
        </div>}
        {id === 'curves' && <CurvesControl data={d.curves} onChange={p => patch({ curves: { ...d.curves, ...p } })} onReset={reset} />}
        {id === 'mixer' && <>
          <div className="flex items-center justify-between gap-1 mb-2">{bands.map(([label, h], i) =>
            <button key={label} title={label} aria-label={label} aria-pressed={i === band} onClick={() => setBand(i)}
              className="raw-band" style={{ background: 'hsl(' + h + ' 73% 57%)' }} />)}</div>
          <div className="raw-muted mb-2">{bands[band][0]}</div>
          {(['hue', 'saturation', 'lightness'] as const).map((k, i) =>
            <Slider id={'mix-' + k} key={k + band} label={[tr('Tono', 'Hue'), tr('Saturación', 'Saturation'), tr('Luminancia', 'Luminance')][i]} spec={limits.contrast} value={d.mixer[band][k]}
              change={v => patch({ mixer: d.mixer.map((item, j) => band === j ? { ...item, [k]: v } : item) })} />)}
        </>}
        {id === 'grade' ? <>
          <div className="raw-segments mb-3">{[tr('Sombras', 'Shadows'), tr('Medios', 'Midtones'), tr('Luces', 'Highlights')].map((s, i) =>
            <button key={s} aria-pressed={i === zone} onClick={() => setZone(i)}>{s}</button>)}</div>
          <Wheel hue={d[keys[zone * 3]]} sat={d[keys[zone * 3 + 1]]} change={(h, s) => patch({ [keys[zone * 3]]: h, [keys[zone * 3 + 1]]: s })} />
          {[...keys.slice(zone * 3, zone * 3 + 3), ...keys.slice(-2)].map(control)}
        </> : keys.map(k => {
          if ((['midpoint', 'roundness', 'feather'].includes(k) && !d.vignette) ||
            (['grainSize', 'roughness'].includes(k) && !d.grain) ||
            (['radius', 'masking'].includes(k) && !d.sharpen) ||
            (k === 'detail' && !d.luminanceNoise && !d.colorNoise) ||
            (id === 'lens' && k !== 'blur' && !d.blur)) return null;
          return control(k);
        })}
      </div>}
    </section>;
  })}</>;
}

function Wheel({ hue, sat, change }: { hue: number; sat: number; change: (h: number, s: number) => void }) {
  const pick = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const dx = (e.clientX - box.left) / box.width - .5, dy = (e.clientY - box.top) / box.height - .5;
    change((Math.round(Math.atan2(dy, dx) * 180 / Math.PI) + 360) % 360, Math.min(100, Math.round(Math.hypot(dx, dy) * 200)));
  };
  const a = hue * Math.PI / 180;
  return <div className="raw-wheel" onPointerDown={e => { e.currentTarget.setPointerCapture(e.pointerId); pick(e); }}
    onPointerMove={e => { if (e.currentTarget.hasPointerCapture(e.pointerId)) pick(e); }}>
    <span style={{ left: 50 + sat * Math.cos(a) / 2 + '%', top: 50 + sat * Math.sin(a) / 2 + '%' }} />
  </div>;
}

export function MaskPanel({ d, patch, index, select, overlay, toggle, ai }: PanelProps & {
  ai: ReturnType<typeof import('./useSubject').useSubject>;
  index: number; select: (i: number) => void; overlay: boolean; toggle: () => void;
}) {
  const { locale, tr } = useI18n();
  const m = d.masks[index];
  const update = (p: Partial<RawMask>) => {
    if (m.subject && overlay && Object.keys(p).some(k => k in maskLimits)) toggle();
    patch({ masks: d.masks.map((v, i) => i === index ? { ...v, ...p } : v) });
  };
  const baseLabels = locale === 'en' ? labelsEn : labels;
  const names = {
    ...baseLabels,
    x: m?.kind === 'luminance' ? tr('Luminancia', 'Luminance') : tr('Centro X', 'Center X'),
    y: tr('Centro Y', 'Center Y'),
    size: tr('Tamaño', 'Size'),
    angle: tr('Ángulo', 'Angle'),
  };
  return <div className="p-4">
    <div className="flex items-center gap-2 mb-2 font-medium"><Sparkles size={14} className="raw-accent" />{tr('Selección con IA', 'AI Selection')}</div>
    <div className="raw-segments mb-2">
      <button disabled={d.masks.length >= 4} data-testid="raw-subject" onClick={() => ai.create('subject')}>{tr('Sujeto', 'Subject')}</button>
      <button disabled={d.masks.length >= 4} data-testid="raw-background" onClick={() => ai.create('background')}>{tr('Fondo', 'Background')}</button>
      {!ai.objects.length && <button disabled={d.masks.length >= 4} data-testid="raw-detect" onClick={() => ai.create('objects')}>{tr('Detectar', 'Detect')}</button>}
    </div>
    {ai.objects.length > 0 && <StyledSelect className="w-full" ariaLabel={tr('Objeto detectado', 'Detected object')} value={String(ai.index)}
      options={ai.objects.map((o, i) => ({ value: String(i), label: (i + 1) + '. ' + o.label, hint: Math.round(o.score * 100) + '%' }))}
      onChange={v => ai.select(Number(v))} />}
    {ai.error && <div role="alert" className="raw-muted mt-2">{ai.error}</div>}
    <div className="flex gap-2 my-3 flex-wrap">
      {d.masks.map((mask, i) => <button key={i} className="raw-btn" aria-pressed={index === i} onClick={() => select(i)}>#{i + 1} {!mask.enabled && <EyeOff size={12} />}</button>)}
      <button className="raw-btn" data-testid="raw-add-mask" disabled={d.masks.length >= 4}
        onClick={() => { patch({ masks: [...d.masks, rawMask({ exposure: .5 })] }); select(d.masks.length); }}><Plus size={15} />{tr('Máscara', 'Mask')}</button>
    </div>
    {m && <>
      <div className="flex gap-1 mb-3">
        {m.subject ? <span className="flex-1 truncate self-center" data-testid="raw-subject-label">{m.invert ? tr('Fondo', 'Background') : tr('Sujeto', 'Subject')} · {m.subject.label}</span> :
        <StyledSelect<RawMask['kind']> value={m.kind} className="flex-1" ariaLabel={tr('Tipo de máscara', 'Mask type')} onChange={kind => update({ kind })}
            options={[{ value: 'radial', label: tr('Radial', 'Radial') }, { value: 'linear', label: tr('Lineal', 'Linear') }, { value: 'luminance', label: tr('Rango de luminancia', 'Luminance range') }]} />}
        <button className="raw-btn" title={tr('Activar máscara', 'Toggle mask')} aria-label={tr('Activar máscara', 'Toggle mask')} aria-pressed={m.enabled} onClick={() => update({ enabled: !m.enabled })}>{m.enabled ? <Eye size={15} /> : <EyeOff size={15} />}</button>
        <button className="raw-btn" title={tr('Eliminar máscara', 'Delete mask')} aria-label={tr('Eliminar máscara', 'Delete mask')} onClick={() => { patch({ masks: d.masks.filter((_, i) => index !== i) }); select(Math.max(0, index - 1)); }}><Trash2 size={15} /></button>
      </div>
      <div className="flex gap-2 mb-4">
        <button className="raw-btn" aria-pressed={m.invert} onClick={() => update({ invert: !m.invert })}>{tr('Invertir', 'Invert')}</button>
        <button className="raw-btn" aria-pressed={overlay} onClick={toggle}>{tr('Superposición', 'Overlay')}</button>
      </div>
      {(Object.keys(maskLimits) as (keyof typeof maskLimits)[]).map(k =>
        (m.subject && ['angle', 'x', 'y', 'size', 'feather'].includes(k)) || (k === 'angle' && m.kind !== 'linear') || (k === 'y' && m.kind === 'luminance') ? null :
          <Slider key={index + k} id={'mask-' + k} label={names[k]} spec={maskLimits[k]} value={m[k]} change={v => update({ [k]: v })} />)}
    </>}
  </div>;
}
