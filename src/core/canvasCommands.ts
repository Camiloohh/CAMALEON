import type { CommandParamSchema as Field } from './commandRegistry';
import type { ToolType } from '../types/editor';
import type { GradientColorStop, GradientOpacityStop } from '../types/gradient';

export const canvasCommands = ['canvas.workspace', 'canvas.configure', 'canvas.gesture', 'canvas.action', 'canvas.view', 'canvas.transform'] as const;
export type CanvasCommand = typeof canvasCommands[number];
type Params = Record<string, unknown>;
type Sample = { x: number; y: number; pressure?: number };
export type Gesture = { tool: ToolType; cropHandle?: string; points: Sample[]; shift?: boolean; alt?: boolean; ctrl?: boolean; text?: string };
export interface CanvasPort {
  interaction: string;
  pointerDown: () => boolean;
  draftCount: number;
  dispatch: (gesture: Gesture) => boolean;
  view: () => { panX: number; panY: number; zoom: number; rotation: number; flipH: boolean; flipV: boolean };
}

const num = (minimum: number, maximum: number, unit = '%'): Field =>
  ({ type: 'number', minimum, maximum, description: minimum + ' a ' + maximum + ' ' + unit });
const choice = (...values: string[]): Field => ({ type: 'string', enum: values, description: values.join(', ') });
const flag = (description: string): Field => ({ type: 'boolean', description });
const color: Field = { type: 'string', description: 'Color hexadecimal #RRGGBB' };
const brush = { brushSize: num(1,500,'px'), brushHardness: num(0,100), brushOpacity: num(1,100), brushFlow: num(1,100) };
const painting = { ...brush, brushSmoothing: num(0,100) };
const selection = { mode: choice('new','add','subtract','intersect'), feather: num(0,100,'px'), antialias: flag('Suavizar borde') };
const marquee = { ...selection, marqueeMode: choice('free','1:1','fixed-size'), marqueeWidth: num(1,16384,'px'), marqueeHeight: num(1,16384,'px') };
const vector = { shapeFill: color, shapeStroke: color, shapeStrokeWidth: num(0,50,'px') };
const clone = { ...brush, cloneAligned: flag('Muestra alineada'), cloneSampleAllLayers: flag('Muestrear todas las capas') };
export const controls: Record<ToolType, Record<string, Field>> = {
  select: {}, 'direct-select': {}, hand: {}, zoom: {}, 'rotate-view': {}, crop: {},
  brush: { ...painting, brushColor: color }, eraser: painting, 'clone-stamp': clone,
  'healing-brush': { ...clone, healingMode: choice('spot','sampled') },
  fill: { brushColor: color, fillTolerance: num(0,255,'niveles') }, eyedropper: {},
  'marquee-rect': marquee, 'marquee-ellipse': marquee,
  'select-brush': { ...selection, brushSize: brush.brushSize, brushHardness: brush.brushHardness },
  'magic-wand': { ...selection, wandTolerance: num(0,255,'niveles'), wandContiguous: flag('Contiguo'), wandSampleAllLayers: flag('Todas las capas') },
  lasso: selection, 'poly-lasso': selection, 'ai-select': selection,
  'magnetic-lasso': { ...selection, magneticWidth: num(4,128,'px'), magneticContrast: num(1,100), magneticFrequency: num(0,100) },
  pen: vector, 'pen-curvature': vector, 'pen-add-point': {}, 'pen-delete-point': {}, 'pen-convert-point': {},
  'pen-freeform': { ...vector, penFreeformSmoothing: num(1,10,'niveles'), penAutoCloseFreeform: flag('Cerrar al terminar') },
  shape: { ...vector, shape: choice('rect','ellipse','triangle','polygon','star','line'), shapeSides: num(3,24,'lados'), shapeLineCap: choice('round','square') },
  text: { fontSize: num(8,300,'px'), fontFamily: { type: 'string', description: 'Familia disponible en el editor' },
    fontWeight: choice('normal','bold','400','700'), textColor: color, textAlign: choice('left','center','right'),
    letterSpacing: num(-10,50,'px'), lineHeight: num(0.6,3,'veces'), wordSpacing: num(0,50,'px') },
  gradient: { targetMode: choice('layer','raster'), globalOpacity: num(1,100),
    gradientShape: choice('linear','radial','angular','reflected','diamond','star','heart','rectangular'),
    interpolation: choice('rgb','oklab'), reverse: flag('Invertir dirección'), dithering: flag('Tramado'),
    opacityStops: { type: 'array', description: '2 a 64 paradas ordenadas {position: 0..100, opacity: 0..100}' },
    colorStops: { type: 'array', description: '2 a 64 paradas ordenadas {position: 0..100, color: #RRGGBB, midpoint?: 5..95}' } },
};
export const configureFields = Object.assign({}, ...Object.values(controls)) as Record<string, Field>;
export const viewFields = { zoom: num(0.05,10,'×'), rotation: num(-360,360,'grados'), flipH: flag('Reflejo horizontal'), flipV: flag('Reflejo vertical') };
export const transformFields = { x: num(-32768,32768,'px'), y: num(-32768,32768,'px'),
  width: num(1,16384,'px'), height: num(1,16384,'px'), lockAspectRatio: flag('Conservar proporción'), rotation: num(-360,360,'grados') };
export const actionField = choice('newLayer','startTransform','applyTransform','cancelTransform','applyCrop','cancelCrop','penClose','penFinish','penUndo','penCancel','escape','enter');
export const gestureFields: Record<string, Field> = {
  cropHandle: choice('move','nw','n','ne','e','se','s','sw','w'),
  points: { type: 'array', required: true, description: '1 a 2048 puntos {x, y, pressure?} en px de documento. Presión 0..1, omitir para ratón.' },
  shift: flag('Mantener Shift'), alt: flag('Mantener Alt'), ctrl: flag('Mantener Ctrl'),
  text: { type: 'string', description: 'Contenido que se confirma en el editor de texto en línea.' },
};
export function payload(p: Params) {
  const { requestId: _id, context: _context, tool: _tool, ...rest } = p;
  return rest;
}
const finite = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max;
const hex = (v: unknown) => typeof v === 'string' && /^#[\da-f]{6}$/i.test(v);

export function validateCanvas(command: CanvasCommand, p: Params, width: number, height: number) {
  const tool = p.tool as ToolType;
  const args = payload(p);
  if (command === 'canvas.configure') {
    for (const [k,v] of Object.entries(args)) {
      if (!Object.hasOwn(controls[tool], k)) return 'WRONG_OPTION';
      if (controls[tool][k] === color && !hex(v)) return 'INVALID_COLOR';
      if (k === 'shapeSides' && !Number.isInteger(v)) return 'INVALID_SIDES';
      if (k === 'fontFamily' && (!String(v).trim() || String(v).length > 200)) return 'INVALID_FONT';
      if (k === 'colorStops' || k === 'opacityStops') {
        const stops = v as (GradientColorStop | GradientOpacityStop)[];
        const fields = k === 'colorStops' ? ['position','color','midpoint'] : ['position','opacity'];
        if (stops.length < 2 || stops.length > 64) return 'INVALID_STOPS';
        let last = 0;
        for (const stop of stops) {
          if (!stop || Object.keys(stop).some(key => !fields.includes(key)) || !finite(stop.position,last,100)) return 'INVALID_STOPS';
          if (k === 'colorStops') {
            if (!('color' in stop) || !hex(stop.color) || (stop.midpoint !== undefined && !finite(stop.midpoint,5,95))) return 'INVALID_STOPS';
          } else if (!('opacity' in stop) || !finite(stop.opacity,0,100)) return 'INVALID_STOPS';
          last = stop.position;
        }
      }
    }
  }
  if (command === 'canvas.gesture') {
    if ((tool === 'crop') !== (args.cropHandle !== undefined)) return 'INVALID_HANDLE';
    const points = args.points as Sample[];
    if (points.length < 1 || points.length > 2048) return 'INVALID_POINTS';
    for (const pt of points) {
      if (!pt || Object.keys(pt).some(k => !['x','y','pressure'].includes(k)) ||
          !finite(pt.x,0,width) || !finite(pt.y,0,height) ||
          (pt.pressure !== undefined && !finite(pt.pressure,0,1))) return 'INVALID_POINTS';
    }
    if (tool === 'text' ? !String(args.text ?? '').trim() || String(args.text).length > 10000 : args.text !== undefined)
      return 'INVALID_TEXT';
  }
  if (!Object.keys(args).length && command !== 'canvas.configure') return 'EMPTY_ACTION';
  return null;
}
