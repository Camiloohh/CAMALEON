import type { ElementSpec } from './referenceBlueprint';
import type { Frame } from './visualLoop';
import type { Typography } from './typography';

const clamp=(n:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,Math.round(n)));
const hex=(n:number)=>'#'+n.toString(16).padStart(6,'0').toUpperCase();
const families=['Arial','Times New Roman','Pinyon Script','Great Vibes','Allura','Montserrat','Inter Variable','JetBrains Mono Variable','Plus Jakarta Sans Variable','Courier New','Cromo Nova CM','Tinta Fractura CM','sans-serif','serif','monospace'];

// Compare normalized glyph silhouettes. This is a local shortlist, not a font identity guarantee.
function candidates(text:string,mask:Uint8Array,stride:number,left:number,top:number,w:number,h:number){
  const canvas=document.createElement('canvas');
  canvas.width=224;canvas.height=72;
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
  ctx.textBaseline='top';
  const list=[];
  for(const fontFamily of families) for(const bold of [false,true]){
    const face=fontFamily.includes(' ')?'"'+fontFamily+'"':fontFamily;
    const font=(size:number)=>(bold?'bold ':'normal ')+size+'px '+face;
    ctx.font=font(100);
    const m=ctx.measureText(text);
    const mw=m.actualBoundingBoxRight+m.actualBoundingBoxLeft,mh=m.actualBoundingBoxAscent+m.actualBoundingBoxDescent;
    if(!(mw>0 && mh>0)) continue;
    // Raster bounds exclude side bearings and fallback font padding.
    const size=clamp(100*w/mw,8,300);
    ctx.font=font(size);
    const at=ctx.measureText(text);
    const cw=Math.ceil(at.actualBoundingBoxLeft+at.actualBoundingBoxRight)+16;
    const ch=Math.ceil(at.actualBoundingBoxAscent+at.actualBoundingBoxDescent)+16;
    if(cw>8192 || cw*ch>2000000) continue;
    canvas.width=cw;canvas.height=ch;
    ctx.font=font(size);ctx.textBaseline='top';
    const originX=8+at.actualBoundingBoxLeft,originY=8+at.actualBoundingBoxAscent;
    ctx.fillText(text,originX,originY);
    const image=ctx.getImageData(0,0,cw,ch).data;
    let x0=cw,y0=ch,x1=-1,y1=-1;
    for(let j=0;j<ch;j++) for(let i=0;i<cw;i++) if(image[4*(j*cw+i)+3]>=128){
      x0=Math.min(x0,i);x1=Math.max(x1,i);y0=Math.min(y0,j);y1=Math.max(y1,j);
    }
    if(x1<x0) continue;
    const inkW=x1-x0+1,inkH=y1-y0+1;
    let both=0,either=0;
    for(let y=0;y<72;y++) for(let x=0;x<224;x++){
      const observed=mask[(top+Math.floor((y+.5)*h/72))*stride+left+Math.floor((x+.5)*w/224)];
      const expected=image[4*((y0+Math.floor((y+.5)*inkH/72))*cw+x0+Math.floor((x+.5)*inkW/224))+3]>=128;
      if(observed || expected) either++;
      if(observed && expected) both++;
    }
    const score=both/Math.max(1,either)*Math.min(w*inkH/(h*inkW),h*inkW/(w*inkH));
    const fontSize=clamp(size*w/inkW,8,300);
    list.push({fontFamily,bold,fontSize,score:Math.round(score*1000)/1000,
      dx:Math.round((originX-x0)*fontSize/size),dy:Math.round((originY-y0)*fontSize/size-fontSize*.125)});
  }
  return list.sort((a,b)=>b.score-a.score).slice(0,3);
}

function dominant(hist:Map<number,number>){
  let pixel=0,count=0;
  for(const [key,n] of hist) if(n>count){pixel=key;count=n;}
  return {pixel,count};
}

export function detectType(frame:Frame,e:ElementSpec){
  const {width:w,height:h}=e,n=w*h;
  if(!e.text || e.text.length>160 || /[\r\n]/.test(e.text) || n>1500000) throw Error('INVALID_BLUEPRINT');
  const rgb=new Uint32Array(n),gray=new Float32Array(n),mask=new Uint8Array(n);
  const border=new Map<number,number>(),fill=parseInt(e.fill.slice(1),16);
  let left=w,top=h,right=-1,bottom=-1,area=0;
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const p=4*((y+e.y)*frame.width+e.x+x),i=y*w+x;
    const r=frame.rgba[p],g=frame.rgba[p+1],b=frame.rgba[p+2];
    rgb[i]=frame.rgba[p+3]<128?0x1000000:r<<16|g<<8|b;
    gray[i]=r*.299+g*.587+b*.114;
    if(!x || !y || x===w-1 || y===h-1) border.set(rgb[i],(border.get(rgb[i])??0)+1);
    if(rgb[i]!==0x1000000 && Math.max(Math.abs(r-(fill>>16)),Math.abs(g-(fill>>8&255)),Math.abs(b-(fill&255)))<=65){
      mask[i]=1;
    }
  }
  // Reject thin antialias fringes where the stroke blends with the background.
  const raw=mask.slice();
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const i=y*w+x;
    if(!raw[i]) continue;
    if(!((x && raw[i-1] || x<w-1 && raw[i+1]) && (y && raw[i-w] || y<h-1 && raw[i+w]))) mask[i]=0;
    else {
      area++;
      left=Math.min(x,left);top=Math.min(y,top);right=Math.max(right,x);bottom=Math.max(bottom,y);
    }
  }
  const bg=dominant(border).pixel;
  if(area<40 || area>n*.85) throw Error('NO_TEXT_MASK');
  const fonts=candidates(e.text,mask,w,left,top,right-left+1,bottom-top+1);
  if(!fonts.length) throw Error('NO_TEXT_MASK');
  // Two passes of a city-block distance transform from each side of the glyph boundary.
  const d=new Uint16Array(n);
  d.fill(60000);
  function extend(i:number,j:number){d[i]=Math.min(d[i],mask[i]===mask[j]?d[j]+1:1);}
  for(let i=0;i<n;i++){if(i%w)extend(i,i-1);if(i>=w)extend(i,i-w);}
  for(let i=n-1;i>=0;i--){if(i%w<w-1)extend(i,i+1);if(i<n-w)extend(i,i+w);}
  const rings=Array.from({length:42},()=>new Map<number,number>());
  const counts=new Uint32Array(42);
  let light=0,dark=0,up=0,down=0,noise=0,interior=0;
  for(let i=w;i<n-w;i++){
    if(!mask[i]){
      if(d[i]<42){
        counts[d[i]]++;
        const ring=rings[d[i]];
        if(rgb[i]!==bg && rgb[i]!==0x1000000) ring.set(rgb[i],(ring.get(rgb[i])??0)+1);
      }
    } else if(d[i]<=3){
      if(!mask[i-w]){light+=gray[i];up++;}
      if(!mask[i+w]){dark+=gray[i];down++;}
    } else {
      noise+=Math.abs(gray[i]-(gray[i-1]+gray[i+1]+gray[i-w]+gray[i+w])/4);
      interior++;
    }
  }
  const effects:Typography={};
  const edge=dominant(rings[2]);
  let radius=0;
  if(edge.count>Math.max(8,counts[2]*.55)){
    radius=2;
    while(radius<40 && (rings[radius+1].get(edge.pixel)??0)>counts[radius+1]*.45) radius++;
    effects.outline={size:radius,color:hex(edge.pixel)};
  }
  const shade=new Map<number,number>();
  for(let i=radius+2;i<42;i++) for(const [key,count] of rings[i])
    if(!radius || key!==edge.pixel) shade.set(key,(shade.get(key)??0)+count);
  const shadow=dominant(shade);
  if(shadow.count>Math.max(25,area*.025)){
    let minX=w,maxX=0,minY=h,maxY=0;
    for(let i=0;i<n;i++) if(!mask[i] && rgb[i]===shadow.pixel && d[i]<42){
      minX=Math.min(minX,i%w);maxX=Math.max(maxX,i%w);
      minY=Math.min(minY,Math.floor(i/w));maxY=Math.max(maxY,Math.floor(i/w));
    }
    const x=Math.max(0,maxX-right)-Math.max(0,left-minX),y=Math.max(0,maxY-bottom)-Math.max(0,top-minY);
    if(Math.hypot(x,y)>radius+1) effects.shadow={x:clamp(x,-200,200),y:clamp(y,-200,200),blur:0,color:hex(shadow.pixel)};
  }
  const contrast=light/Math.max(1,up)-dark/Math.max(1,down);
  const grain=noise/Math.max(1,interior);
  if(up>12 && down>12 && Math.abs(contrast)>20) effects.bevel={size:clamp(fonts[0].fontSize*.035,2,12),angle:contrast>0?120:-60};
  if(interior>32 && grain>4) effects.texture={amount:clamp(grain*3,5,100)};
  return {fonts,effects,left:e.x+left,top:e.y+top,edgeContrast:Math.round(contrast),grain:Math.round(grain*10)/10};
}
