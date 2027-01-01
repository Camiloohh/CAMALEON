import type { Liquid,Patina,PrintEffect } from '../core/typography';

function generator(seed:number){
  let state=seed;
  return ()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296);
}

// Shared by canvas, WebGL texture upload and banded export. Work in layer coordinates.
export function renderPrint(effect:PrintEffect,draw:(ctx:CanvasRenderingContext2D)=>void){
  const {width,height}=effect;
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<1||height<1||width>32768||height>32768) return;
  const scale=Math.min(1,4096/Math.max(width,height),Math.sqrt(4194304/(width*height)));
  const canvas=document.createElement('canvas');
  const w=canvas.width=Math.max(1,Math.round(width*scale)),h=canvas.height=Math.max(1,Math.round(height*scale));
  const ctx=canvas.getContext('2d',{willReadFrequently:true})!;
  if(effect.liquid){
    ctx.save();ctx.scale(w/width,h/height);draw(ctx);ctx.restore();
    const pixels=ctx.getImageData(0,0,w,h);
    cascade(pixels.data,w,h,{...effect.liquid,length:effect.liquid.length*scale});
    ctx.putImageData(pixels,0,0);
  } else if(effect.patina) distress(ctx,w,h,effect.patina);
  return canvas;
}

function distress(ctx:CanvasRenderingContext2D,w:number,h:number,{amount,seed}:Patina){
  const random=generator(seed),k=amount/100;
  const image=ctx.createImageData(w,h),d=image.data;
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const i=4*(w*y+x);
    const edge=Math.min(x,y,w-x,h-y);
    const wear=Math.max(0,1-edge/13)**3;
    const delta=(random()+random()-1)*36+wear*random()*102;
    d[i]=d[i+1]=d[i+2]=delta>0?255:0;
    d[i+3]=k*Math.abs(delta);
  }
  ctx.putImageData(image,0,0);
  for(let i=0;i<w*h/260;i++){
    const x=random()*w,y=random()*h;
    ctx.globalAlpha=k*(.08+.62*random()**3);
    ctx.fillStyle=random()>.48?'#eeeeea':'#050505';
    ctx.fillRect(x,y,.6+random()**5*2,.6+random()**4*2);
    if(random()>.023)continue;
    ctx.strokeStyle=ctx.fillStyle;ctx.lineWidth=.75;
    ctx.beginPath();ctx.moveTo(x,y);
    ctx.quadraticCurveTo(x+10,y-5,x+random()*90,y-random()*40);ctx.stroke();
  }
}

// Stretch the actual glyph coverage vertically. Vary reflection bands and falloff
// across columns while preserving the first edge and gaps between words.
export function cascade(d:Uint8ClampedArray,w:number,h:number,{amount,length,seed}:Liquid){
  const random=generator(seed);
  const top=new Int32Array(w).fill(h),bottom=new Int32Array(w).fill(-1);
  for(let i=0;i<w*h;i++) if(d[i*4+3]>64){
    const x=i%w,y=Math.floor(i/w);
    top[x]=Math.min(top[x],y);bottom[x]=y;
  }
  const gain=amount/80,s=Math.max(.35,w/1200);
  for(let x=0;x<w;x++){
    const u=x/s+seed*19;
    let first=h,last=-1;
    for(let j=Math.max(0,x-4);j<=Math.min(w-1,x+4);j++){
      first=Math.min(first,top[j]+Math.abs(x-j)*2);last=Math.max(last,bottom[j]);
    }
    const a=Math.sin(u*.049),b=Math.sin(u*.105+1),c=Math.cos(u*.023);
    const span=length*(.61+.155*a+.12*b+.115*c+.05*Math.sin(u*.182));
    let start=-1;
    for(let y=0;y<h;y++){
      const i=(y*w+x)*4,ink=d[i+3]/255;
      d[i+3]=0;
      if(y<first || y>last+span)continue;
      if(ink>.25 || start<0)start=y;
      const t=(y-start)/Math.max(1,span),v=(y-first)/s;
      const wave=Math.sin(u*.074+1.5*Math.sin(v*.016)+c*2);
      const fine=Math.sin(u*.192+wave+.6*Math.sin(v*.035));
      const glint=Math.exp(-Math.max(0,y-start)/(10*s));
      const ripple=Math.sin(v*.053+a*2+wave)*Math.exp(-v/155);
      const light=Math.min(1,Math.max(0,(.37+.208*a+.11*b+.135*wave+.070*fine+.13*ripple+.34*glint+
        .12*(random()-.5))*gain));
      const spec=Math.max(0,(light-.58)*3.7);
      d[i]=23+light*16+spec*177;
      d[i+1]=27+Math.min(1,light*light*1.92)*196+spec*8;
      d[i+2]=66+Math.min(1,light*1.83)*171;
      d[i+3]=255*Math.min(1,(1-t)*2.15)*Math.min(1,light*2.85)*Math.min(1,(y-first+2)/5);
    }
  }
}
