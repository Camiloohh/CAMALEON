import type { Layer } from '../types/editor';
import { validTypography, effectNames, type Typography } from '../core/typography';
import { DEFAULT_ADD_NOISE } from '../filters/creativeRegistry';
import { DEFAULT_GAUSSIAN_BLUR } from '../filters/registry';
import { createSmartFilterItem } from './smartFilterEngine';
import { createDefaultLayerStyles } from './layerStyles';

export function separateTypography(layers:Layer[],id:string,width:number,height:number,fx:Typography):Layer[] {
  const index=layers.findIndex(l=>l.type==='text' && l.objects?.some(o=>o.id===id));
  const base=layers[index],text=base?.objects?.find(o=>o.id===id);
  if(!text || text.type!=='text' || base.locked || !validTypography(fx) ||
    layers.some(l=>l.smartObjectData?.textSourceId===id || (l!==base && l.objects?.some(o=>o.id===id)))) return layers;
  const above:Layer[]=[],below:Layer[]=[];
  function copy(effect:keyof Typography,fill:string):Layer {
    const key='type_'+crypto.randomUUID();
    const obj={...text!,id:key+'_text',fill,stroke:'none',strokeWidth:0,textPathTrail:undefined,textPathLines:undefined};
    return {id:key,name:effectNames[effect]+' · '+base.name,type:'smart_object',parentId:base.parentId,
      x:base.x,y:base.y,width,height,visible:base.visible,locked:false,opacity:base.opacity,blendMode:'normal',
      smartObjectData:{originalType:'text',textSourceId:id,originalObjects:[obj],originalWidth:width,originalHeight:height},
      smartFiltersEnabled:true,smartFilters:[]};
  }
  if(fx.texture){
    const l=copy('texture','#808080');
    l.blendMode='overlay';
    l.smartFilters=[createSmartFilterItem('add-noise',undefined,{...DEFAULT_ADD_NOISE,amount:fx.texture.amount,chromaStrength:0})];
    above.push(l);
  }
  if(fx.bevel){
    const l=copy('bevel','#808080');
    l.blendMode='overlay';
    const styles=createDefaultLayerStyles();
    styles.enabled=true;
    Object.assign(styles.bevel,{enabled:true,depth:250,...fx.bevel});
    l.layerStyles=styles;
    above.push(l);
  }
  if(fx.outline){
    const l=copy('outline',fx.outline.color);
    const styles=createDefaultLayerStyles();
    styles.enabled=true;
    Object.assign(styles.stroke,{enabled:true,position:'outside',opacity:100,...fx.outline});
    l.layerStyles=styles;
    below.push(l);
  }
  if(fx.shadow){
    const l=copy('shadow',fx.shadow.color);
    l.x+=fx.shadow.x;l.y+=fx.shadow.y;
    if(fx.shadow.blur) l.smartFilters=[createSmartFilterItem('gaussian-blur',undefined,{...DEFAULT_GAUSSIAN_BLUR,radius:fx.shadow.blur})];
    below.push(l);
  }
  return [...layers.slice(0,index),...below.reverse(),base,...above.reverse(),...layers.slice(index+1)];
}
