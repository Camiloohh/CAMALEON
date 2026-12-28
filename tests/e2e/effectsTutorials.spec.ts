import { join } from 'node:path';
import { test, expect } from '@playwright/test';

// The projects can contain private assets. Use local copies and Playwright's isolated output.
const directory = process.env.CAMALEON_TUTORIALS;
const examples = [
  ['Orbita-Capas', 'BLUR EFFECT TEXT'],
  ['Vidrio', 'Retrato'],
  ['Cromo-v2', 'Oro y violeta'],
];

for (const [file, name] of examples) test('Copia editable de ' + file, async ({ page }, info) => {
  test.skip(!directory, 'Indicar CAMALEON_TUTORIALS con los tres proyectos de referencia.');
  test.setTimeout(180000);
  const run = (command: string, params = {}) => page.evaluate(
    ([id, p]) => Reflect.get(window, '__CAMALEON_COMMANDS__').execute(id, p), [command, params] as const);
  const inspect = () => run('doc.inspect');
  const edit = async (command: string, params = {}) => {
    const context = (await inspect()).context;
    const result = await run(command, {context, requestId:crypto.randomUUID(), ...params});
    expect(result).toMatchObject({status:'confirmed'});
  };
  await page.goto('/');
  await page.getByTestId('home-example').click();
  await page.getByTestId('canvas-artboard').waitFor();
  const load = async (path: string) => {
    const tab = (await inspect()).tabId;
    await page.locator('input[accept^=".cami"]').first().setInputFiles(path);
    await expect.poll(async () => {
      const d = await inspect();
      return d.tabId !== tab && d.layers?.some((l: {name:string}) => l.name === name);
    }, {timeout:60000}).toBe(true);
    return (await inspect()).layers;
  };
  const before = await load(join(directory!, file + '.cami'));
  const layer = before.find((l: {name:string}) => l.name === name);
  await edit('layer.select', {layerId:layer.id});
  if (file === 'Orbita-Capas') {
    expect(layer.objects[0].dependentLayerIds).toHaveLength(4);
    await edit('effects.action', {action:'text', objectId:layer.objects[0].id, text:' CAMALEON STUDIO CAMALEON STUDIO'});
    await edit('history.undo');
    await edit('history.redo');
  } else {
    const params = file === 'Vidrio' ? {action:'filter',filterId:layer.filters[0].id,enabled:false} :
      {action:'stop',stopId:layer.adjustment.stops.at(-2).id,color:'#27EDF2'};
    await edit('effects.preview',params);
    await edit('effects.resolve',{action:'cancel'});
    expect((await inspect()).layers).toEqual(before);
    await edit('effects.preview',params);
    await edit('effects.resolve',{action:'apply'});
  }
  type Entry = {name:string;type:string;objects:{text?:string;dependentLayerIds?:string[]}[];
    filters:{type:string;enabled:boolean}[];adjustment?:{stops?:{color:string}[]};styles:string[]};
  const summary = (layers:Entry[]) => layers.map(l => [l.name,l.type,
    l.objects.map(o => [o.text,o.dependentLayerIds?.length]), l.filters.map(f => [f.type,f.enabled]),
    l.adjustment?.stops?.map(s => s.color), l.styles]);
  const after = summary((await inspect()).layers);
  expect(after).not.toEqual(summary(before));
  await run('review.capture',{context:(await inspect()).context});
  await page.getByRole('button',{name:'Archivo',exact:true}).click();
  const copy = page.waitForEvent('download',{timeout:90000});
  await page.getByRole('button',{name:'Guardar una copia'}).click();
  const path = info.outputPath(file + '.cami');
  await (await copy).saveAs(path);
  expect(summary(await load(path))).toEqual(after);
  const compared = await run('review.compare',{context:(await inspect()).context});
  expect(compared.match,JSON.stringify(compared)).toBe(true);
  await run('app.openExport');
  await page.getByTestId('export-format-png').click();
  const png = page.waitForEvent('download',{timeout:90000});
  await page.getByTestId('export-submit-btn').click();
  await (await png).saveAs(info.outputPath(file + '.png'));
});
