import { test, expect, type Page } from '@playwright/test';

test.setTimeout(210000);
async function editor(page: Page) {
  await page.goto('/');
  await page.getByTestId('home-example').waitFor();
  const run = (command:string,args={})=>page.evaluate(([id,p])=>
    Reflect.get(window,'__CAMALEON_COMMANDS__').execute(id,p),[command,args] as const);
  await run('files.create',{name:'Efectos',width:192,height:160,background:'#112233'});
  await page.getByTestId('canvas-artboard').waitFor();
  const read=()=>run('doc.inspect');
  const send=async (id:string,p={})=>run(id,{...p,requestId:crypto.randomUUID(),context:(await read()).context});
  const edit=async (id:string,p={})=>{
    const r=await send(id,p);
    expect(r.status,JSON.stringify([id,p,r.code])).toBe('confirmed');
  };
  const active=async()=>{
    const d=await read();
    return d.layers.find((l:{id:string})=>l.id===d.target.activeLayerId);
  };
  const pathText=async()=>{
    await edit('canvas.configure',{tool:'shape',shape:'ellipse'});
    await edit('canvas.gesture',{tool:'shape',points:[{x:20,y:30},{x:172,y:130}]});
    await edit('canvas.configure',{tool:'text',fontSize:16});
    await edit('canvas.gesture',{tool:'text',points:[{x:96,y:30}],text:'CAMALEON'});
    expect((await active()).objects[0].onPath).toBe(true);
  };
  await edit('canvas.configure',{tool:'shape',shape:'rect'});
  await edit('canvas.gesture',{tool:'shape',points:[{x:10,y:10},{x:180,y:135}]});
  return {run,read,send,edit,active,pathText};
}

test('las rutas de efectos coinciden con los controles del editor', async ({page})=>{
  const {edit,active,run,read,pathText}=await editor(page);
  const command='effects.action';
  const ids = [
    'adjustment.brightness-contrast',
    'adjustment.levels',
    'adjustment.curves',
    'adjustment.hue-saturation',
    'adjustment.color-balance',
    'adjustment.black-white',
    'adjustment.photo-filter',
    'adjustment.invert',
    'adjustment.gradient-map',
    'adjustment.posterize',
    'adjustment.threshold',
    'adjustment.color-fill',
    'adjustment.gradient-fill',
    'filter.gaussian-blur',
    'filter.field-blur',
    'filter.motion-blur',
    'filter.bokeh-blur',
    'filter.tilt-shift',
    'filter.smart-sharpen',
    'filter.median',
    'filter.liquify',
    'filter.reduce-noise',
    'filter.add-noise',
    'filter.bloom',
    'filter.halftone',
    'filter.mosaic',
    'filter.chromatic-aberration',
    'filter.lens-flare',
    'filter.glassmorphism',
    'filter.neon-glow',
    'filter.vignette',
    'filter.duotone-tritone',
    'filter.glass',
    'filter.rgb-glitch',
    'filter.prism-dispersion',
    'filter.normal-map',
    'filter.height-map',
    'filter.roughness-map',
    'filter.ambient-occlusion',
    'filter.curvature-map',
    'filter.seamless-texture',
    'filter.channel-packing',
    'text.separateTypography', 'text.separateTrail'
  ];
  const recipes = (await run('catalog.get')).ui.filter((g:{command?:string})=>g.command===command);
  expect(recipes.map((g:{id:string})=>g.id).sort()).toEqual([...ids].sort());
  await edit(command,{action:'smart'});
  const base=(await active()).id;
  for (const id of ids.filter(i=>i.startsWith('filter.'))) {
    await test.step(id,async()=>{
      const route=(await run('ui.inventory')).find((r:{id:string})=>r.id===id);
      expect(route).toMatchObject({command,status:'executable'});
      if(id==='filter.liquify'){
        await page.getByTestId('props-quick-add-smart-filter').click();
        await page.getByTestId('props-quick-add-smart-filter-option-liquify').click();
        await page.getByTestId('liquify-tool-bloat').click();
        await page.getByTestId('liquify-canvas-overlay').click();
        await page.getByTestId('liquify-apply-btn').click();
        const manual=(await active()).filters.at(-1);
        expect(manual.settings.lastTool).toBe('bloat');
        await edit('history.undo');
        await edit(command,{...route.params,settings:{tool:'bloat'},points:[{x:96,y:80}]});
        expect((await active()).filters.at(-1).settings).toEqual(manual.settings);
        await edit('history.undo');
        await edit('layer.select',{layerId:base});
        return;
      }
      await page.getByTestId('props-quick-add-smart-filter').click();
      await page.getByTestId('props-quick-add-smart-filter-option-'+route.params.kind).click();
      const manual=(await active()).filters.at(-1);
      expect(manual.type).toBe(route.params.kind);
      await edit('history.undo');
      await edit(command,route.params);
      expect((await active()).filters.at(-1).settings).toEqual(manual.settings);
      await edit('history.undo');
      await edit('layer.select',{layerId:base});
    });
  }
  for (const id of ids.filter(i=>i.startsWith('adjustment.'))) {
    await test.step(id,async()=>{
      const guide=recipes.find((g:{id:string})=>g.id===id);
      await page.getByTestId('add-adjustment-layer-btn').click();
      await page.locator('[data-floating-window=true]').getByRole('button',{name:guide.title,exact:true}).click();
      const manual=(await active()).adjustment;
      expect(manual.type).toBe(guide.params.kind);
      await edit('history.undo');
      await edit(command,guide.params);
      expect((await active()).adjustment).toEqual(manual);
      await edit('history.undo');
    });
  }
  await pathText();
  const summary=async()=>(await read()).layers.map((l:{name:string;filters: {type:string}[]})=>[l.name,l.filters.map(f=>f.type)]);
  await page.getByTestId('separate-print').click();
  await expect.poll(async()=> (await active()).objects[0].dependentLayerIds.length).toBe(2);
  const print=await summary();
  await edit('history.undo');
  await edit(command,{action:'separateTypography',settings:{liquid:{length:440,amount:80,seed:31},patina:{amount:55,seed:17}}});
  expect(await summary()).toEqual(print);
  await edit('history.undo');
  const typography=(await run('ui.inventory')).find((r:{id:string})=>r.id==='text.separateTypography');
  expect(typography.status).toBe('executable');
  await page.getByTestId('separate-typography').click();
  await expect.poll(async()=> (await active()).objects[0].dependentLayerIds.length).toBe(4);
  const effects=await summary();
  await edit('history.undo');
  await edit(command,typography.params);
  expect(await summary()).toEqual(effects);
  await edit('history.undo');
  const route=(await run('ui.inventory')).find((r:{id:string})=>r.id==='text.separateTrail');
  await page.getByTestId('separate-trail').click();
  const manual=await summary();
  await edit('history.undo');
  await edit(command,route.params);
  expect(await summary()).toEqual(manual);
});

test('los efectos rechazan tipos, destinos y parámetros inválidos sin historial',async ({page})=>{
  const {run,read,send,edit,active}=await editor(page);
  const command='effects.action';
  const before=await read();
  for(const g of (await run('catalog.get')).ui.filter((g:{command?:string})=>g.command===command)){
    const args=g.params.action==='adjustment'?{...g.params,kind:'median'}:g.params;
    expect((await send(command,args)).status,g.id).toBe('failed');
  }
  expect((await read()).revision).toBe(before.revision);
  await edit(command,{action:'smart'});
  await edit(command,{action:'filter',kind:'median'});
  const args={action:'tune',filterId:(await active()).filters[0].id,kind:'median',settings:{radius:3}};
  const original=await read();
  for(const change of [{filterId:'other'},{kind:'motion-blur'},{settings:{radius:9}},{settings:{type:'glass'}}]){
    expect((await send(command,{...args,...change})).status).toBe('failed');
  }
  expect((await read()).layers).toEqual(original.layers);
  expect((await read()).revision).toBe(original.revision);
});

test('los efectos y la estela conservan propiedades tras reabrir',async ({page},info)=>{
  const {run,read,edit,active,pathText}=await editor(page);
  const command='effects.action';
  const guides=(await run('catalog.get')).ui.filter((g:{command?:string})=>g.command===command);
  await edit(command,{action:'smart'});
  for(const g of guides.filter((g:{params:{action:string}})=>g.params.action==='filter')){
    await edit(command,g.params);
    expect((await active()).filters.at(-1).type).toBe(g.params.kind);
  }
  await edit(command,{action:'liquify',points:[{x:15,y:60},{x:40,y:60}],settings:{brushSize:45}});
  expect((await active()).filters.at(-1).settings).toMatchObject({type:'liquify',brushSize:45});
  const filterId=(await active()).filters.find((f:{type:string})=>f.type==='motion-blur').id;
  await edit(command,{action:'tune',filterId,kind:'motion-blur',settings:{angle:90,distance:180}});
  for(const g of guides.filter((g:{params:{action:string}})=>g.params.action==='adjustment')){
    await edit(command,g.params);
    expect((await active()).adjustment.type).toBe(g.params.kind);
    if(g.params.kind==='gradient-map') await edit(command,{action:'tune',kind:'gradient-map',
      settings:{stops:[{position:0,color:'#111111'},{position:40,color:'#abcdef'},{position:100,color:'#ffffff'}]}});
  }
  await pathText();
  await edit(command,{action:'separateTrail',objectId:(await active()).objects[0].id});
  const state=async()=>(await read()).layers.map((l:{type:string;filters:{settings:unknown}[];adjustment:any;textSourceId:string})=>({
    type:l.type,linked:!!l.textSourceId,filters:l.filters.map(f=>f.settings),
    adjustment:l.adjustment?.stops?l.adjustment.stops.map((s:{color:string})=>s.color):l.adjustment,
  }));
  const expected=await state();
  expect(expected.some((l:{linked:boolean})=>l.linked)).toBe(true);
  const down=page.waitForEvent('download',{timeout:120000});
  await run('files.copy',{context:(await read()).context});
  const file=info.outputPath('Efectos.cami');
  await (await down).saveAs(file);
  const input=await page.evaluateHandle(()=>document.createElement('input'));
  await input.evaluate(el=>{el.type='file'});
  await input.setInputFiles(file);
  const opened=await input.evaluate(el=>Reflect.get(window,'__CAMALEON_COMMANDS__').execute('files.open',{file:el.files![0]}));
  expect(opened.opened).toBe(true);
  expect(await state()).toEqual(expected);
});
