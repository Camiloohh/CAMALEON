import { writeFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';

function driver(page: Page) {
  const run = (command: string, params = {}) => page.evaluate(
    ([id, args]) => Reflect.get(window, '__CAMALEON_COMMANDS__').execute(id, args), [command, params] as const);
  const read = () => run('doc.inspect');
  const send = async (command: string, params = {}) => {
    const before = await read();
    const result = await run(command, { context: before.context, requestId: crypto.randomUUID(), ...params });
    expect(result.status, command + ' ' + result.code).toBe('confirmed');
    return read();
  };
  const configure = (tool: string, opts = {}) => send('canvas.configure', { tool, ...opts });
  const gesture = (tool: string, points: number[][], opts = {}) =>
    send('canvas.gesture', { tool, points: points.map(([x,y]) => ({ x,y })), ...opts });
  return { read, send, configure, gesture, run };
}

test('reproducir en limpio, guardar, reabrir, comparar y editar', async ({page},info) => {
  test.setTimeout(150000);
  await page.goto('/');
  const {read,send,configure,gesture,run} = driver(page);
  const control = async (id:string,p={}) => run(id,{context:(await read()).context,...p});
  const create = async () => {
    const created = await run('files.create',{width:1200,height:800,name:'Pulso',background:'#15132D'});
    expect(created.created).toBe(true);
    await page.getByTestId('canvas-artboard').waitFor();
    await expect.poll(async () => (await read()).available).toBe(true);
    return created.tabId;
  };
  const first = await create();
  const base = (await read()).target.activeLayerId;
  await control('recipe.start');
  const shape = async (name:string,shape:string,shapeFill:string,x:number,y:number,w:number,h:number) => {
    await configure('shape',{shape,shapeFill,shapeStroke:'#15132D',shapeStrokeWidth:0,shapeSides:4,shapeLineCap:'round'});
    await gesture('shape',[[x,y],[x+w,y+h]]);
    await send('layer.rename',{name});
  };
  await shape('Sol','ellipse','#FF633E',570,86,600,600);
  await shape('Eclipse','ellipse','#15132D',517,64,474,474);
  await shape('Luna','ellipse','#FFC86C',759,176,118,118);
  for (let i=0;i<6;i++) await shape('Banda '+(i+1),'rect','#15132D',545,452+i*39,640,5+i*4);
  await shape('Línea','rect','#F6EACB',63,711,1074,3);
  await shape('Estrella norte','star','#F6EACB',650,113,33,33);
  await shape('Estrella sur','star','#F6EACB',892,348,25,25);
  await shape('Satélite','ellipse','#FF633E',685,372,11,11);
  await shape('Sello','ellipse','#FF633E',64,78,24,24);
  await send('layer.select',{layerId:base});
  await send('layer.select',{layerId:(await read()).layers[0].id});
  await configure('text',{fontFamily:'Cromo Nova CM',fontSize:129,lineHeight:1.25,wordSpacing:0,letterSpacing:0,fontWeight:'normal',textColor:'#F6EACB',textAlign:'left'});
  await gesture('text',[[60,289]],{text:'PULSO'});
  await send('layer.rename',{name:'Título'});
  const label = async (text:string,x:number,y:number,fontSize:number,textColor:string) => {
    await send('canvas.action',{action:'newLayer'});
    await configure('text',{fontFamily:'Arial',fontSize,lineHeight:1.25,wordSpacing:0,fontWeight:'bold',textColor,textAlign:'left',letterSpacing:3});
    await gesture('text',[[x,y]],{text});
    await send('layer.rename',{name:text});
  };
  await label('FESTIVAL SONORO',108,76,22,'#F6EACB');
  await label('EDICIÓN   /   06',66,504,22,'#FF633E');
  await label('MEDELLÍN',64,642,30,'#F6EACB');
  await label('17  —  19   JUL',64,735,18,'#F6EACB');
  await label('18:00  H',1024,735,18,'#F6EACB');
  const recipe = await control('recipe.stop');
  expect((await read()).layers.some((l:{objects:{text:string}[]}) => l.objects.some(o => o.text === 'PULSO'))).toBe(true);
  expect(recipe.steps.length).toBeGreaterThan(30);
  const second = await create();
  expect(second).not.toBe(first);
  expect((await read()).target.activeLayerId).not.toBe(base);
  const result = await control('recipe.play',{recipe});
  await writeFile(info.outputPath('Pulso.json'),JSON.stringify({recipe,result},null,2));
  expect(result.ok,JSON.stringify(result).slice(-400)).toBe(true);
  const reference = await control('review.capture');
  const download = page.waitForEvent('download',{timeout:60000});
  expect(await control('files.copy')).toEqual({downloadRequested:true});
  const copy = info.outputPath('Pulso.cami');
  await (await download).saveAs(copy);
  const file = async (path:string,command:string,key:string) => {
    const input = await page.evaluateHandle(() => document.createElement('input'));
    await input.evaluate(i => { i.type='file'; });
    await input.setInputFiles(path);
    return input.evaluate(async (i,[cmd,k]) => {
      const api = Reflect.get(window,'__CAMALEON_COMMANDS__');
      const args = cmd === 'files.open' ? {} : {context:(await api.execute('doc.inspect')).context};
      return api.execute(cmd,{...args,[k]:i.files![0]});
    },[command,key]);
  };
  const reopened = await file(copy,'files.open','file');
  expect(reopened.opened).toBe(true);
  expect([first,second]).not.toContain(reopened.tabId);
  await expect.poll(async () => (await read()).available).toBe(true);
  await expect(page.getByTestId('document-tabs-bar').getByRole('tab')).toHaveCount(3);
  await run('app.openExport');
  await page.getByTestId('export-format-png').click();
  const png = page.waitForEvent('download',{timeout:60000});
  await page.getByTestId('export-submit-btn').click();
  const image = info.outputPath('Pulso.png');
  await (await png).saveAs(image);
  await expect.poll(async () => (await read()).modal).toBe('none');

  const comparison = await file(image,'review.compare','png');
  expect(comparison.match,JSON.stringify(comparison)).toBe(true);
  expect(comparison.file.changedPixels).toBe(0);
  const title = (await read()).layers.find((l:{name:string}) => l.name === 'Título');
  await send('layer.select',{layerId:title.id});
  await send('effects.action',{action:'text',objectId:title.objects[0].id,text:'RITMO'});
  const edited = await control('review.compare');
  expect(edited.match).toBe(false);
  expect(edited.changedLayers.length).toBe(1);
  expect(edited.render.changedPixels).toBeGreaterThan(0);
  await writeFile(info.outputPath('Resultado.json'),JSON.stringify({reference,comparison,
    control:{title:'PULSO → RITMO',saved:false,comparison:edited}},null,2));
  expect((await control('recipe.play',{recipe})).code).toBe('DEPENDENCY_CHANGED');
});

test('los archivos requieren permiso y destino vigente',async ({page}) => {
  await page.goto('/');
  const {run,read} = driver(page);
  await expect(run('files.open',{file:{name:'project.cami'}})).rejects.toThrow('FILE_REQUIRED');
  await expect(run('files.create',{name:'a/b',width:800,height:600})).rejects.toThrow('INVALID_DOCUMENT');
  await run('files.create',{name:'A',width:400,height:300});
  await page.getByTestId('canvas-artboard').waitFor();
  const {context} = await read();
  await run('files.create',{name:'B',width:400,height:300});
  await expect(run('files.copy',{context})).rejects.toThrow('STALE_CONTEXT');
  await expect(run('review.compare',{context:(await read()).context})).rejects.toThrow('NO_REFERENCE');
});
