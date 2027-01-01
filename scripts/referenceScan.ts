import { createRequire } from 'node:module';
import { dirname,join } from 'node:path';
import { PNG } from 'pngjs';
import Tesseract from 'tesseract.js';
import { agentPng } from '../src/core/agentPng';
import { segment } from '../src/core/referenceBlueprint';

const resolve=createRequire(import.meta.url).resolve;
const hex=(v:number)=>'#'+v.toString(16).padStart(6,'0').toUpperCase();

// Connected tiles also locate continuous-tone graphics that cannot be represented by flat shapes.
export function locate(data:Uint8Array,width:number,height:number){
  const tile=Math.max(4,Math.ceil(Math.max(width,height)/160));
  const cols=Math.ceil(width/tile),rows=Math.ceil(height/tile);
  const counts=new Uint16Array(cols*rows);
  const samples=[0,1,2,3].map(c=>{
    const values=[];
    for(let y=0;y<height;y+=tile) for(let x=0;x<width;x+=tile) values.push(data[(y*width+x)*4+c]);
    return values.sort((a,b)=>a-b)[values.length>>1];
  });
  for(let y=0;y<height;y++) for(let x=0;x<width;x++){
    const i=4*(y*width+x);
    if(Math.abs(data[i+3]-samples[3])>60 || (data[i+3]>80 && Math.max(
      Math.abs(data[i]-samples[0]),Math.abs(data[i+1]-samples[1]),Math.abs(data[i+2]-samples[2]))>54))
      counts[Math.floor(y/tile)*cols+Math.floor(x/tile)]++;
  }
  const boxes=[];
  const visit=(i:number,q:number[])=>{if(counts[i]>=tile*tile*.12){counts[i]=0;q.push(i);}};
  for(let i=0;i<counts.length;i++){
    const q:number[]=[];visit(i,q);
    let x=width,y=height,right=0,bottom=0;
    for(let j=0;j<q.length;j++){
      const k=q[j],col=k%cols,row=Math.floor(k/cols);
      x=Math.min(x,col*tile);y=Math.min(y,row*tile);
      right=Math.max(right,Math.min(width,(col+1)*tile));bottom=Math.max(bottom,Math.min(height,(row+1)*tile));
      for(let a=Math.max(0,col-1);a<=Math.min(cols-1,col+1);a++)
        for(let b=Math.max(0,row-1);b<=Math.min(rows-1,row+1);b++)visit(b*cols+a,q);
    }
    if(q.length>=3) boxes.push({x,y,width:right-x,height:bottom-y,tiles:q.length});
  }
  return {background:hex(samples[0]<<16|samples[1]<<8|samples[2]),regions:boxes.sort((a,b)=>b.tiles-a.tiles).slice(0,30)};
}

export async function scan(png:unknown,language:unknown='eng'){
  if(language!=='eng' && language!=='spa') throw Error('INVALID_LANGUAGE');
  const bytes=Buffer.from(await agentPng(png).arrayBuffer());
  const {width,height,data}=PNG.sync.read(bytes);
  const graphics=locate(data,width,height);
  const worker=await Tesseract.createWorker(language,Tesseract.OEM.LSTM_ONLY,{
    langPath:join(dirname(resolve('@tesseract.js-data/'+language)),'4.0.0_best_int'),
    cacheMethod:'none',errorHandler:()=>{}
  });
  try{
    await worker.setParameters({tessedit_pageseg_mode:Tesseract.PSM.SPARSE_TEXT});
    const {data:{blocks}}=await worker.recognize(bytes,{}, {blocks:true});
    const lines=(blocks??[]).flatMap(b=>b.paragraphs.flatMap(p=>p.lines)).slice(0,60).flatMap(l=>{
      const text=l.text.trim().slice(0,160);
      const {x0:x,y0:y,x1,y1}=l.bbox;
      if(!text || x<0 || y<0 || x1>width || y1>height || x1<=x || y1<=y) return [];
      const hist=new Map<number,number>();
      const step=Math.max(1,Math.ceil(Math.sqrt((x1-x)*(y1-y)/50000)));
      for(let row=y;row<y1;row+=step) for(let col=x;col<x1;col+=step){
        const i=4*(row*width+col);
        if(data[i+3]<128)continue;
        const key=data[i]<<16|data[i+1]<<8|data[i+2];
        hist.set(key,(hist.get(key)??0)+1);
      }
      const common=[...hist].sort((a,b)=>b[1]-a[1]);
      // A tight OCR box may contain more ink than paper. Sample just outside it.
      const rim=new Map<number,number>();
      for(const row of [y-2,y1+1]) if(row>=0 && row<height) for(let col=x;col<x1;col++){
        const i=4*(row*width+col),key=data[i]<<16|data[i+1]<<8|data[i+2];
        if(data[i+3]>=128)rim.set(key,(rim.get(key)??0)+1);
      }
      const bg=[...rim].sort((a,b)=>b[1]-a[1])[0]?.[0]??common[0]?.[0]??0;
      const fill=common.find(([c])=>[0,8,16].some(s=>Math.abs((c>>s&255)-(bg>>s&255))>80))?.[0]??bg;
      return [{text,x,y,width:x1-x,height:y1-y,fill:hex(fill),confidence:Math.round(l.confidence)}];
    });
    const {found}=segment({width,height,rgba:new Uint8ClampedArray(data)},[],true);
    return {width,height,...graphics,lines,shapes:found};
  } finally {await worker.terminate();}
}
