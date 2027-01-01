// Corrections use the regular registry, context checks and undo history.
export const corrections = ['layer.select','layer.opacity','layer.visibility','editing.layers.position','editing.layers.fillObject',
  'effects.action.tune','effects.action.retouch','smartFilter.visibility'] as const;

export type Frame = {width:number;height:number;rgba:Uint8ClampedArray};
export function measure(frame:Frame,prior?:Frame) {
  const {width,height,rgba}=frame;
  const previous=prior?.width===width && prior.height===height ? prior.rgba : undefined;
  let left=width,top=height,right=-1,bottom=-1,changedPixels=0,transparentPixels=0;
  for(let i=0;i<rgba.length;i+=4){
    if(!rgba[i+3]) transparentPixels++;
    if(!previous || (rgba[i]===previous[i] && rgba[i+1]===previous[i+1] &&
      rgba[i+2]===previous[i+2] && rgba[i+3]===previous[i+3])) continue;
    changedPixels++;
    const x=(i/4)%width,y=Math.floor(i/4/width);
    left=Math.min(left,x); top=Math.min(top,y); right=Math.max(right,x); bottom=Math.max(bottom,y);
  }
  return {transparentPixels,delta:previous ? {changedPixels,
    bounds:changedPixels ? {x:left,y:top,width:right-left+1,height:bottom-top+1} : null} : null};
}

export type Visual = {
  actions:string[];maxEdits:number;used:number;start:number;
  phase:'plan'|'preview'|'decide'|'correct'|'accepted';
  reference?:{width:number;height:number;maxError?:number};error?:number;
  previewId?:string;next?:string;reason?:string;
};
export function visualPlan(value:unknown,plan:string[],files:readonly string[]):Visual|undefined {
  if(!value || typeof value!=='object' || Object.keys(value).some(k=>k!=='actions' && k!=='maxEdits' && k!=='reference')) return;
  const {actions,maxEdits}=value as Visual;
  if(!Array.isArray(actions) || !actions.length || new Set(actions).size!==actions.length ||
    actions.some(a=>!corrections.some(c=>c===a)) || !Number.isInteger(maxEdits) || maxEdits<1 || maxEdits>12) return;
  const index=plan.findIndex(c=>files.includes(c));
  const start=index<0 ? plan.length : index;
  if(plan.slice(start).some(c=>c!=='files.png' && c!=='files.copy')) return;
  return {actions:[...actions],maxEdits,start,used:0,phase:start?'plan':'preview'};
}
