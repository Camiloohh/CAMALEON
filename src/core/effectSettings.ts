import { createDefaultFilterData, isProfessionalFilterType, normalizeFilterData } from '../filters/registry';
import type { ProfessionalFilterData } from '../filters/types';
import type { AdjustmentLayerData } from '../types/adjustments';

type Fields = Record<string,unknown>;
const record = (v:unknown):v is Fields => !!v && typeof v==='object' && !Array.isArray(v) &&
  Object.getPrototypeOf(v)===Object.prototype && Object.keys(v).length>0;
const numberIn = (v:unknown, min:number, max:number):v is number =>
  typeof v==='number' && Number.isFinite(v) && v>=min && v<=max;
const color = (v:unknown) => typeof v==='string' && /^#[\da-f]{6}$/i.test(v);
const keys = (obj:Fields, allowed:string[]) => Object.keys(obj).every(k=>allowed.includes(k));

// Never accept source layer IDs, image payloads, version changes or arbitrary nested filter data.
export function tuneFilter(data:ProfessionalFilterData, patch:unknown) {
  const kind=data.type;
  if (!record(patch) || !isProfessionalFilterType(kind) || kind==='liquify' || kind==='camera-raw') return null;
  const defaults:Fields={...createDefaultFilterData(kind)};
  for (const [key,value] of Object.entries(patch)) {
    if (kind==='field-blur' && key==='pins') {
      if (!Array.isArray(value) || !value.length || value.length>16 || !value.every(pin=>
        record(pin) && keys(pin,['x','y','radius']) && numberIn(pin.x,0,1) &&
        numberIn(pin.y,0,1) && numberIn(pin.radius,0,150))) return null;
      continue;
    }
    if (!Object.hasOwn(defaults,key) || ['type','version'].includes(key)) return null;
    const sample=defaults[key];
    if (typeof sample!==typeof value || !(typeof value==='boolean' ||
      (typeof value==='number' && Number.isFinite(value)) ||
      (typeof value==='string' && (String(sample).startsWith('#') ? color(value) : /^[a-zA-Z0-9-]{1,48}$/.test(value))))) return null;
  }
  const next=normalizeFilterData({...data,...patch},kind);
  if (!next || Object.entries(patch).some(([k,v])=>k!=='pins' && Reflect.get(next,k)!==(typeof v==='string' && color(v) ? v.toLowerCase() : v))) return null;
  return next;
}

const channels=['rgb','red','green','blue'];
const tones=['shadows','midtones','highlights'];
const ranges=['master','reds','yellows','greens','cyans','blues','magentas'];
const limits:Record<string,Record<string,[number,number]>>={
  'brightness-contrast':{brightness:[-100,100],contrast:[-100,100]},
  levels:{inBlack:[0,253],inWhite:[2,255],gamma:[0.1,9.99],outBlack:[0,255],outWhite:[0,255]},
  'hue-saturation':{colorizeHue:[0,360],colorizeSaturation:[0,100],colorizeLightness:[-100,100]},
  'black-white':{reds:[-200,300],greens:[-200,300],blues:[-200,300],cyans:[-200,300],
    magentas:[-200,300],yellows:[-200,300],tintSaturation:[0,100]},
  'photo-filter':{density:[1,100]},posterize:{levels:[2,255]},threshold:{threshold:[1,255]},
  'gradient-fill':{angle:[-180,180],scale:[10,150]},
};

export function tuneAdjustment(data:AdjustmentLayerData, patch:unknown):AdjustmentLayerData|null {
  if (!record(patch)) return null;
  const next=structuredClone(data);
  for (const [key,v] of Object.entries(patch)) {
    const fields=limits[data.type];
    if (fields && Object.hasOwn(fields,key)) {
      if (!numberIn(v,...fields[key]) || (key!=='gamma' && !Number.isInteger(v))) return null;
    } else if (key==='stops' && (next.type==='gradient-map'||next.type==='gradient-fill')) {
      if (!Array.isArray(v) || v.length<2 || v.length>32 || !v.every((s,i)=>record(s) &&
        keys(s,['color','position','opacity']) && color(s.color) && numberIn(s.position,0,100) &&
        (i===0 || v[i-1].position<=s.position) && (s.opacity===undefined || numberIn(s.opacity,0,1)))) return null;
      next.stops=v.map(({color,position,opacity=1},i)=>({id:next.stops[i]?.id??crypto.randomUUID(),color,position,opacity}));
      continue;
    } else if (next.type==='curves' && channels.includes(key)) {
      if (!Array.isArray(v) || v.length<2 || v.length>32 || !v.every((p,i)=>record(p) && keys(p,['x','y']) &&
        numberIn(p.x,0,255) && numberIn(p.y,0,255) && (i===0 || p.x>v[i-1].x))) return null;
    } else if (next.type==='color-balance' && tones.includes(key)) {
      if (!record(v) || !keys(v,['cyanRed','magentaGreen','yellowBlue']) ||
          !Object.values(v).every(n=>numberIn(n,-100,100))) return null;
      Object.assign(Reflect.get(next,key),v);
      continue;
    } else if (next.type==='hue-saturation' && key==='ranges') {
      if (!record(v) || !keys(v,ranges)) return null;
      for (const [name,values] of Object.entries(v)) {
        if (!record(values) || !keys(values,['hue','saturation','lightness']) ||
          !Object.entries(values).every(([k,n])=>k==='hue'?numberIn(n,-180,180):numberIn(n,-100,100))) return null;
        Object.assign(Reflect.get(next.ranges,name),values);
      }
      continue;
    } else {
      const choices:Record<string,string[]>={channel:channels,activeChannel:channels,activeRange:ranges,
        activeTone:tones,gradientType:['linear','radial']};
      if (!Object.hasOwn(data,key) || !(
        (['color','tintColor'].includes(key) && color(v)) ||
        (['colorize','tintEnabled','preserveLuminosity','reverse'].includes(key) && typeof v==='boolean') ||
        (Object.hasOwn(choices,key) && typeof v==='string' && choices[key].includes(v)))) return null;
    }
    Reflect.set(next,key,v);
  }
  if (next.type==='levels' && next.inBlack>=next.inWhite) return null;
  return next;
}

const liquifyTools=['push','bloat','pucker','twirl','reconstruct','freeze','thaw'] as const;
type Point={x:number;y:number};
export function liquifyStroke(points:unknown, options:unknown, width:number, height:number) {
  if (!Array.isArray(points) || !points.length || points.length>128 || !points.every(pt=>
    record(pt) && keys(pt,['x','y']) && numberIn(pt.x,0,width) && numberIn(pt.y,0,height))) return null;
  if (options!==undefined && !record(options)) return null;
  const {tool='push',...brush}=options??{};
  const mode=liquifyTools.find(t=>t===tool);
  if (!mode || (mode==='push' && points.length<2)) return null;
  const bounds:Record<string,[number,number]>={brushSize:[10,400],brushStrength:[5,100],
    brushHardness:[0,100],brushSpeed:[10,100]};
  if (!Object.entries(brush).every(([k,v])=>Object.hasOwn(bounds,k) && numberIn(v,...bounds[k]))) return null;
  return {mode,brush:brush as Record<string,number>,points:points as Point[]};
}
