import { agentPng } from './agentPng';
import type { Frame } from './visualLoop';

function surface(width:number,height:number) {
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  const ctx=canvas.getContext('2d',{colorSpace:'srgb'});
  if(!ctx) throw Error('NO_CANVAS');
  ctx.imageSmoothingQuality='high';
  return ctx;
}
const encode=(ctx:CanvasRenderingContext2D)=>ctx.canvas.toDataURL('image/png').split(',')[1];

export async function decodeReference(input:unknown) {
  if(!input || typeof input!=='object' || Array.isArray(input) ||
    Object.keys(input).some(k=>!['png','maxError'].includes(k))) throw Error('INVALID_REFERENCE');
  const {png,maxError}=input as Record<string,unknown>;
  if(maxError!==undefined && (typeof maxError!=='number' || !Number.isFinite(maxError) || maxError<0 || maxError>1))
    throw Error('INVALID_THRESHOLD');
  const image=await createImageBitmap(agentPng(png));
  try {
    const {width,height}=image;
    const source=surface(width,height);
    source.drawImage(image,0,0);
    const scale=Math.min(1,384/Math.max(width,height));
    const thumb=surface(Math.max(1,Math.round(width*scale)),Math.max(1,Math.round(height*scale)));
    thumb.drawImage(image,0,0,thumb.canvas.width,thumb.canvas.height);
    return {source:source.canvas,thumb:encode(thumb),width,height,maxError};
  } finally {image.close();}
}
export type Reference=Awaited<ReturnType<typeof decodeReference>>;

// Estimate composition from the centroid and spread of local edges, independent of a background color.
function layout({width,height,rgba}:Frame) {
  let weight=0,xSum=0,ySum=0,xx=0,yy=0;
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    const i=(y*width+x)*4;
    let contrast=0;
    for(let c=0;c<4;c++){
      const j=i+c;
      if(x) contrast+=Math.abs(rgba[j]-rgba[j-4]);
      if(y) contrast+=Math.abs(rgba[j]-rgba[j-width*4]);
    }
    weight+=contrast;
    xSum+=contrast*x; ySum+=contrast*y;
    xx+=contrast*x*x; yy+=contrast*y*y;
  }
  if(!weight) return null;
  const x=xSum/weight,y=ySum/weight;
  return {x,y,spreadX:Math.sqrt(Math.max(0,xx/weight-x*x)),spreadY:Math.sqrt(Math.max(0,yy/weight-y*y))};
}

// Compare tonal coverage independently of glyph alignment when the wording changes.
export function effectProfile({rgba,width,height}:Frame){
  let highlights=0,shadows=0,chroma=0,detail=0;
  for(let i=0;i<rgba.length;i+=4){
    const a=rgba[i+3]/255,r=rgba[i]*a,g=rgba[i+1]*a,b=rgba[i+2]*a;
    const l=.2126*r+.7152*g+.0722*b;
    if(l>=178)highlights++;
    if(l<55)shadows++;
    chroma+=Math.max(r,g,b)-Math.min(r,g,b);
    if(i%(4*width))detail+=Math.abs(g-rgba[i-3]*rgba[i-1]/255);
  }
  const n=width*height;
  return {highlights:highlights/n,shadows:shadows/n,chroma:chroma/(255*n),detail:detail/(255*n)};
}

export function compareFrames(current:Frame,target:Frame) {
  const {width,height,rgba}=current;
  if(width!==target.width || height!==target.height || rgba.length!==width*height*4 || target.rgba.length!==rgba.length)
    throw Error('SIZE_MISMATCH');
  const heat=new Uint8ClampedArray(rgba.length);
  const sums=[0,0,0,0];
  let squares=0,changedPixels=0,left=width,top=height,right=-1,bottom=-1;
  for(let i=0;i<rgba.length;i+=4){
    let peak=0;
    for(let c=0;c<4;c++){
      const a=c===3?rgba[i+3]:rgba[i+c]*rgba[i+3]/255;
      const b=c===3?target.rgba[i+3]:target.rgba[i+c]*target.rgba[i+3]/255;
      const d=b-a;
      sums[c]+=d;
      peak=Math.max(peak,Math.abs(d));
      squares+=d*d;
    }
    heat[i]=Math.sqrt(peak/255)*255;
    heat[i+1]=peak;
    heat[i+3]=255;
    if(!peak) continue;
    changedPixels++;
    const x=i/4%width,y=Math.floor(i/4/width);
    left=Math.min(left,x);right=Math.max(right,x);top=Math.min(top,y);bottom=Math.max(bottom,y);
  }
  const from=layout(current),to=layout(target);
  return {heat,metrics:{effects:{current:effectProfile(current),target:effectProfile(target)},rmse:Math.sqrt(squares/rgba.length)/255,changedPixels,
    bounds:changedPixels?{x:left,y:top,width:right-left+1,height:bottom-top+1}:null,
    meanDeltaRGBA:sums.map(n=>n/(width*height)),layout:{current:from,target:to,
      offset:from && to ? {x:to.x-from.x,y:to.y-from.y}:null}}};
}

export function evaluateReference(ref:Reference,frame:Frame,previous?:number) {
  const {width,height}=frame;
  const ctx=surface(width,height);
  const scale=Math.min(width/ref.width,height/ref.height);
  const w=Math.max(1,Math.round(ref.width*scale)),h=Math.max(1,Math.round(ref.height*scale));
  const fit={x:Math.floor((width-w)/2),y:Math.floor((height-h)/2),width:w,height:h};
  ctx.drawImage(ref.source,fit.x,fit.y,w,h);
  const data=ctx.getImageData(0,0,width,height);
  const {metrics,heat}=compareFrames(frame,{width,height,rgba:data.data});
  data.data.set(heat);
  ctx.putImageData(data,0,0);
  return {referencePng:ref.thumb,heatmapPng:encode(ctx),comparison:{...metrics,fit,
    sourceWidth:ref.width,sourceHeight:ref.height,maxError:ref.maxError,
    improvement:previous===undefined?null:previous-metrics.rmse,
    withinLimit:ref.maxError===undefined?null:metrics.rmse<=ref.maxError}};
}
