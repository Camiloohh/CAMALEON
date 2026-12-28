import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialLayers } from '../constants/initialProject';
import { getRendererCapabilities } from '../engine/rendererCapabilities';
import { createDefaultAdjustmentData } from '../types/adjustments';
import { preparePreview } from './effects';

test('motor incompatible y parámetros cruzados no generan borrador', () => {
  const l = createInitialLayers()[0];
  const fallback = getRendererCapabilities('canvas2d-fallback');
  for (const p of [{action:'mask',enabled:true},{action:'reverse',enabled:false},{action:'blend',mode:'multiply'}])
    assert.equal(preparePreview(l,p,fallback),'UNSUPPORTED_RENDERER');
  assert.equal(preparePreview(l,{action:'blend',mode:'normal',enabled:true},fallback),'INVALID_PARAMETERS');
});

test('editar una parada conserva el original y las demás paradas', () => {
  const data = createDefaultAdjustmentData('gradient-map');
  if (data.type !== 'gradient-map') throw Error();
  const l = {...createInitialLayers()[0],adjustmentData:data};
  const params = {action:'stop',stopId:data.stops[0].id,color:'#2468ac'};
  const caps = getRendererCapabilities('webgl2');
  const preview = preparePreview(l,params,caps);
  if (typeof preview === 'string' || preview.adjustmentData?.type !== 'gradient-map') throw Error();
  assert.notEqual(data.stops[0].color,params.color);
  assert.deepEqual(preview.adjustmentData.stops,[{...data.stops[0],color:params.color},...data.stops.slice(1)]);
  assert.equal(preparePreview(l,{...params,color:'bad'},caps),'INVALID_PARAMETERS');
});
