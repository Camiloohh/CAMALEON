import { detectType } from './typeDetection';
import { validTypography, type Typography } from './typography';
import type { Frame } from './visualLoop';

export const kinds=['rect','ellipse','triangle','star','polygon','text','gradient'] as const;
export type ElementSpec={
  kind:typeof kinds[number]; name:string; x:number; y:number; width:number; height:number;
  fill:string; text?:string; fontSize?:number; fontFamily?:string; bold?:boolean;
  analyze?:boolean;effects?:Typography;analysis?:ReturnType<typeof detectType>;
  endColor?:string; sides?:number;
};
type Step={command:string;args:Record<string,unknown>};
export type Blueprint={name:string;width:number;height:number;background:string;elements:ElementSpec[];
  steps:Step[];plan:string[];unresolvedPixels:number};
const hex=(n:number)=>'#'+n.toString(16).padStart(6,'0').toUpperCase();
const color=(v:unknown)=>typeof v==='string' && /^#[a-f0-9]{6}$/i.test(v);
const label=(v:unknown)=>typeof v==='string' && v.trim().length && v===v.trim() && v.length<=100 && !/[\x00-\x1f]/.test(v);
const range=(n:number,min:number,max:number)=>Number.isInteger(n) && n>=min && n<=max;
function validate(e:ElementSpec,w:number,h:number){
  if(!e || !kinds.includes(e.kind) || !label(e.name) || !color(e.fill) ||
    !range(e.x,0,w-1) || !range(e.y,0,h-1) || !range(e.width,1,w-e.x) || !range(e.height,1,h-e.y)) return false;
  const fields=['kind','name','x','y','width','height','fill'];
  if(e.kind!=='text' && Math.hypot(e.width,e.height)<6) return false;
  if(e.kind==='text'){
    fields.push('analyze','effects');
    if((e.analyze!==undefined && typeof e.analyze!=='boolean') ||
      (e.effects!==undefined && !validTypography(e.effects))) return false;
    fields.push('fontSize','fontFamily','bold','text');
    if(typeof e.text!=='string' || !e.text.trim() || e.text.length>2000 ||
      !range(e.fontSize??(e.analyze?80:e.height),8,300) || (e.fontFamily!==undefined && !label(e.fontFamily)) ||
      (e.bold!==undefined && typeof e.bold!=='boolean')) return false;
  } else if(e.kind==='gradient'){
    fields.push('endColor');
    if(!color(e.endColor)) return false;
  } else if(e.kind==='star' || e.kind==='polygon'){
    fields.push('sides');
    if(!range(e.sides??5,3,24)) return false;
  }
  return Object.keys(e).every(k=>fields.includes(k));
}

// Use boundary colors for the background. Flood only connected flat colors, never trace individual pixels.
export function segment({width:w,height:h,rgba}:Frame,manual:ElementSpec[],detect:boolean){
  const rgb=(i:number)=>(rgba[i*4]<<16)|(rgba[i*4+1]<<8)|rgba[i*4+2];
  const border=new Map<number,number>();
  function count(i:number){
    const c=rgba[i*4+3]<128?-1:rgb(i);
    border.set(c,(border.get(c)??0)+1);
  }
  for(let x=0;x<w;x++){count(x);count((h-1)*w+x);}
  for(let y=1;y<h-1;y++){count(y*w);count(y*w+w-1);}
  const bg=[...border].sort((a,b)=>b[1]-a[1])[0][0];
  const background=bg<0?'transparent':hex(bg);
  const found:ElementSpec[]=[];
  let unresolvedPixels=0;
  if(!detect) return {background,found,unresolvedPixels};
  const seen=new Uint8Array(w*h),queue=new Int32Array(w*h);
  for(const e of manual) for(let y=e.y;y<e.y+e.height;y++)
    seen.fill(1,y*w+e.x,y*w+e.x+e.width);
  const near=(i:number,c:number)=>Math.abs(rgba[i*4]-(c>>16))<=8 &&
    Math.abs(rgba[i*4+1]-((c>>8)&255))<=8 && Math.abs(rgba[i*4+2]-(c&255))<=8;
  let seed=0,size=0;
  function add(i:number){
    if(seen[i] || rgba[4*i+3]<245 || !near(i,seed)) return;
    seen[i]=1;queue[size++]=i;
  }
  for(let i=0;i<w*h;i++){
    if(seen[i] || rgba[4*i+3]<128 || (bg>=0 && near(i,bg))) continue;
    if(rgba[4*i+3]<245){unresolvedPixels++;continue;}
    seed=rgb(i);size=0;add(i);
    let x=w,y=h,right=0,bottom=0;
    for(let p=0;p<size;p++){
      const at=queue[p],col=at%w,row=Math.floor(at/w);
      x=Math.min(x,col);y=Math.min(y,row);right=Math.max(right,col);bottom=Math.max(bottom,row);
      if(col) add(at-1);
      if(col+1<w) add(at+1);
      if(row) add(at-w);
      if(row+1<h) add(at+w);
    }
    const width=right-x+1,height=bottom-y+1,area=width*height;
    if(size<32 || Math.hypot(width,height)<6 || size<area*0.65){unresolvedPixels+=size;continue;}
    let kind:ElementSpec['kind']='rect';
    if(size<area*0.97){
      let outside=0;
      for(let p=0;p<size;p++){
        const dx=(queue[p]%w-x+0.5)/width-0.5,dy=(Math.floor(queue[p]/w)-y+0.5)/height-0.5;
        if(dx*dx+dy*dy>0.25) outside++;
      }
      if(size>area*0.84 || outside>size*0.025){unresolvedPixels+=size;continue;}
      kind='ellipse';
    }
    found.push({kind,x,y,width,height,fill:hex(seed),name:(kind==='rect'?'Rectángulo ':'Elipse ')+(found.length+1)});
  }
  found.sort((a,b)=>b.width*b.height-a.width*a.height);
  for(const e of found.splice(30-manual.length)) unresolvedPixels+=e.width*e.height;
  return {background,found,unresolvedPixels};
}

export function blueprint(frame:Frame,args:Record<string,unknown>):Blueprint {
  const {width,height}=frame;
  const {name='Réplica',detect=true,elements=[]}=args;
  if(!range(width,10,4096) || !range(height,10,4096) || typeof name!=='string' || !label(name) ||
    name.includes('/') || name.includes('\\') || typeof detect!=='boolean' ||
    !Array.isArray(elements) || elements.length>30 || elements.some(e=>!validate(e,width,height)) ||
    (args.background!==undefined && args.background!=='transparent' && !color(args.background))) throw Error('INVALID_BLUEPRINT');
  const scan=segment(frame,elements,detect);
  const background=String(args.background??scan.background);
  if(elements.filter(e=>e.analyze).length>6) throw Error('INVALID_BLUEPRINT');
  const layers:ElementSpec[]=[...scan.found,...elements.map((e:ElementSpec)=>{
    if(!e.analyze) return e;
    const analysis=detectType(frame,e);
    const best=analysis.fonts[0];
    return {...e,analysis,fontSize:e.fontSize??best.fontSize,fontFamily:e.fontFamily??best.fontFamily,
      bold:e.bold??best.bold,effects:e.effects??(validTypography(analysis.effects)?analysis.effects:undefined)};
  })];
  const steps:Step[]=[];
  const step=(command:string,args:Record<string,unknown>)=>steps.push({command,args});
  step('files.create',{width,height,name,background});
  for(const [i,e] of layers.entries()){
    const {kind,x,y,fill}=e;
    const points=[{x,y},{x:x+e.width,y:y+e.height}];
    if(kind==='text'){
      if(layers[i-1]?.kind==='text') step('canvas.action',{action:'newLayer'});
      step('canvas.configure',{tool:'text',fontSize:e.fontSize??e.height,fontFamily:e.fontFamily??'Arial',
        textColor:fill,fontWeight:e.bold?'bold':'normal',lineHeight:1.25,letterSpacing:0,wordSpacing:0,textAlign:'left'});
      step('canvas.gesture',{tool:'text',shift:true,points:[e.analysis?{
        x:Math.max(0,e.analysis.left+e.analysis.fonts[0].dx),
        y:Math.max(0,e.analysis.top+e.analysis.fonts[0].dy)}:{x,y}],text:e.text});
    } else if(kind==='gradient'){
      if(layers[i-1]?.kind==='gradient') step('canvas.action',{action:'newLayer'});
      step('canvas.configure',{tool:'gradient',targetMode:'layer',gradientShape:'linear',globalOpacity:100,
        reverse:false,dithering:false,interpolation:'rgb',opacityStops:[{position:0,opacity:100},{position:100,opacity:100}],
        colorStops:[{position:0,color:fill},{position:100,color:e.endColor}]});
      step('canvas.gesture',{tool:'gradient',points,ctrl:true});
    } else {
      step('canvas.configure',{tool:'shape',shape:kind,shapeFill:fill,shapeStroke:fill,shapeStrokeWidth:0,shapeSides:e.sides??5});
      step('canvas.gesture',{tool:'shape',points,ctrl:Math.min(e.width,e.height)<8});
    }
    step('layer.rename',{name:e.name});
    if(e.effects) step('effects.action',{action:'separateTypography',settings:e.effects});
  }
  if(steps.length>126 || layers.reduce((sum,e)=>sum+Object.keys(e.effects??{}).length,0)>24) throw Error('INVALID_BLUEPRINT');
  return {name,width,height,background,elements:layers,steps,plan:steps.map(s=>s.command),unresolvedPixels:scan.unresolvedPixels};
}
