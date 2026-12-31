import type { ColorManagementSettings } from '../utils/colorManagement/types';
import { resolveCustomProfileBytes } from '../utils/colorManagement/colorSettingsStore';
import { exportDocumentToBlobWithColorManagement } from '../engine/DocumentExporter';
import { surfaceStore } from '../engine/SurfaceStore';
import { documentSpec, logicalTree, type RecipeFrame } from './recipe';

async function pixels(blob:Blob,width:number,height:number) {
  const image = await createImageBitmap(blob);
  try {
    if (image.width !== width || image.height !== height) throw Error('SIZE_MISMATCH');
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d',{colorSpace:'srgb'});
    if (!ctx) throw Error('NO_CANVAS');
    ctx.drawImage(image,0,0);
    return ctx.getImageData(0,0,width,height).data;
  } finally { image.close(); }
}

export async function renderProjectPng(f:RecipeFrame,settings:ColorManagementSettings) {
  const {doc,layers} = f;
  if (doc.width * doc.height > 16777216) throw Error('REVIEW_TOO_LARGE');
  await document.fonts.ready;
  const spec = documentSpec(doc);
  const icc = resolveCustomProfileBytes(spec.profile,settings.customProfiles,doc.workingCustomIccBase64);
  const {blob} = await exportDocumentToBlobWithColorManagement(doc,layers,surfaceStore,{
    format:'png',exportScale:1,includeBackground:true,workingProfile:spec.profile,
    workingIccBytes:icc,outputProfile:spec.profile,customOutputIccBytes:icc,embedIccProfile:true,
    intent:settings.renderingIntent,blackPointCompensation:settings.blackPointCompensation,
    blendColorPolicy:doc.blendColorPolicy || settings.blendColorPolicy,
  });
  return blob;
}

export async function captureProject(f:RecipeFrame,settings:ColorManagementSettings) {
  const {doc,layers,engine} = f;
  const spec = documentSpec(doc);
  const blob = await renderProjectPng(f,settings);
  return {spec,engine,tree:logicalTree(layers).tree,rgba:await pixels(blob,doc.width,doc.height)};
}
type Capture = Awaited<ReturnType<typeof captureProject>>;

export async function compareProject(a:Capture,b:Capture,png?:File) {
  const sameSize = a.spec.width === b.spec.width && a.spec.height === b.spec.height;
  const sameEngine = a.engine === b.engine;
  const sameProfile = a.spec.profile === b.spec.profile;
  const documentMatches = JSON.stringify(a.spec) === JSON.stringify(b.spec);
  const changedLayers = Array.from({length:Math.max(a.tree.length,b.tree.length)},(_,i) => i)
    .filter(i => JSON.stringify(a.tree[i]) !== JSON.stringify(b.tree[i]));
  const tolerance = !sameProfile ? 0 : !sameEngine ? 0.01 : b.spec.profile === 'srgb' ? 0.001 : 0.004;
  const render = sameSize ? difference(a.rgba,b.rgba,tolerance) : null;
  const file = png ? difference(b.rgba,await pixels(png,b.spec.width,b.spec.height),0) : null;
  return {match:documentMatches && !changedLayers.length && !!render?.match && (!file || file.match),
    documentMatches,changedLayers,engines:[a.engine,b.engine],profiles:[a.spec.profile,b.spec.profile],render,file};
}

export function difference(a:Uint8ClampedArray,b:Uint8ClampedArray,tolerance:number) {
  if (!a.length || a.length !== b.length) throw Error('SIZE_MISMATCH');
  let sum = 0, peak = 0, changedPixels = 0;
  for (let i=0;i<a.length;i+=4) {
    let changed = false;
    for (let c=i;c<i+4;c++) {
      const d = Math.abs(a[c]-b[c]);
      sum += d*d;
      peak = Math.max(peak,d);
      if (d) changed = true;
    }
    if (changed) changedPixels++;
  }
  const rmse = Math.sqrt(sum/a.length)/255;
  return {match:rmse <= tolerance,rmse,tolerance,peak,changedPixels};
}

export async function previewProject(frame:RecipeFrame,settings:ColorManagementSettings) {
  const image=await createImageBitmap(await renderProjectPng(frame,settings));
  try {
    const scale=Math.min(1,768/Math.max(image.width,image.height));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.width*scale));
    canvas.height=Math.max(1,Math.round(image.height*scale));
    const ctx=canvas.getContext('2d',{colorSpace:'srgb'});
    if (!ctx) throw Error('NO_CANVAS');
    ctx.imageSmoothingQuality='high';
    ctx.drawImage(image,0,0,canvas.width,canvas.height);
    return {rgba:ctx.getImageData(0,0,canvas.width,canvas.height).data,width:canvas.width,height:canvas.height,sourceWidth:image.width,sourceHeight:image.height,
      png:canvas.toDataURL('image/png').split(',')[1]};
  } finally { image.close(); }
}
