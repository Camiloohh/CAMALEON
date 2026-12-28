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
  const action = (action: string) => send('canvas.action', { action });
  const active = (s: Awaited<ReturnType<typeof read>>) => s.layers.find((l: { id: string }) => l.id === s.target.activeLayerId);
  return { read, send, configure, gesture, action, active, run };
}
test.beforeEach(async ({ page }) => {
  page.on('pageerror', err => { throw err; });
  await page.goto('/');
  await page.getByTestId('home-example').click();
  await page.getByTestId('canvas-artboard').waitFor();
});

for (const zoom of [0.5, 1.25]) test('gestures in document space at ' + zoom, async ({ page }) => {
  const { read, send, configure, gesture, action, active, run } = driver(page);
  await send('canvas.view', { zoom, rotation: zoom === 0.5 ? 0 : 30, flipH: zoom > 1 });
  await expect.poll(async () => (await read()).canvas.view.zoom).toBe(zoom);
  await action('newLayer');
  await configure('brush', { brushSize: 40, brushSmoothing: 0, brushHardness: 100 });
  const dot = await gesture('brush', [[100,100]]);
  const line = await gesture('brush', [[500,100]], { shift: true });
  expect(line.revision).toBe(dot.revision + 1);
  expect(line.target.activeLayerId).toBe(dot.target.activeLayerId);
  const thumb = async () => (await run('doc.thumbnail')).dataUrl;
  const painted = await thumb();
  const samples = async (url: string) => page.evaluate(async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(image, 0, 0);
    return [[110,100],[300,100],[490,100],[300,190]].map(([x,y]) =>
      ctx.getImageData(Math.floor(x * image.width / 1440), Math.floor(y * image.height / 900), 1, 1).data[3] > 0);
  }, url);
  expect(await samples(painted)).toEqual([true,true,true,false]);
  await send('history.undo');
  expect((await thumb()) === painted).toBe(false);
  await send('history.redo');
  expect((await thumb()) === painted).toBe(true);
  await configure('eraser', { brushSize: 48, brushHardness: 100 });
  await gesture('eraser', [[100,100]]);
  await gesture('eraser', [[500,100]], { shift: true });
  expect(await samples(await thumb())).toEqual([false,false,false,false]);
  await configure('marquee-rect', { mode: 'new', feather: 0 });
  const selected = await gesture('marquee-rect', [[200,300],[440,480]]);
  expect(selected.pixelSelection.bounds).toEqual({ x: 200, y: 300, width: 240, height: 180 });
  expect((await send('history.undo')).pixelSelection.active).toBe(false);
  await configure('gradient', { gradientShape: 'linear', targetMode: 'layer',
    colorStops: [{ position: 0, color: '#ff0000' }, { position: 100, color: '#0000ff' }] });
  const grad = active(await gesture('gradient', [[100,130],[420,230]], { ctrl: true }));
  expect(grad.gradient).toMatchObject({ centerX:100,centerY:130,endX:420,endY:230 });
  expect(grad.gradient.colorStops.map((s: { color: string }) => s.color)).toEqual(['#ff0000','#0000ff']);
  const updated = await configure('gradient', { reverse: true });
  expect(active(updated).gradient.reverse).toBe(true);
  expect(active(updated).id).toBe(grad.id);
  expect(active(await send('history.undo')).gradient.reverse).toBe(false);
  await configure('shape', { shape: 'ellipse' });
  const ellipse = active(await gesture('shape', [[720,480],[1120,720]]));
  expect(ellipse.objects[0]).toMatchObject({shape:'ellipse',x:720,y:480,width:400,height:240});
  await configure('text', { fontSize: 38 });
  const typed = await gesture('text', [[920,480]], { text: 'CAMALEON' });
  expect(active(typed).objects[0]).toMatchObject({ text: 'CAMALEON', onPath: true, size: 38 });
  expect(typed.layers.some((l:{id:string}) => l.id === ellipse.id)).toBe(true);
  const changed = active(await configure('text', { fontSize: 44 }));
  expect(changed.objects[0]).toMatchObject({onPath:true,size:44});
  expect(active(await send('history.undo')).objects[0]).toMatchObject({onPath:true,size:38});
  const pending = await page.evaluate(async context => {
    const api = Reflect.get(window, '__CAMALEON_COMMANDS__');
    const requestId = crypto.randomUUID();
    const result = api.execute('canvas.gesture', { context, requestId, tool: 'text', text: 'Cancelar', points: [{x:32,y:32}] });
    await api.execute('operations.cancel',{requestId});
    return result;
  }, (await read()).context);
  expect(pending.status).toBe('cancelled');
  expect((await read()).revision).toBe(typed.revision + 2);
});

test('crop, transform, navigation and editable pen nodes', async ({ page }) => {
  const { read, send, configure, gesture, action, active } = driver(page);
  const before = await read();
  await configure('hand');
  const pan = await gesture('hand', [[400,400],[460,420]]);
  expect(pan.canvas.view.panX).not.toBe(before.canvas.view.panX);
  await configure('crop');
  const crop = await gesture('crop', [[1440,900],[1220,720]], { cropHandle: 'se', ctrl: true });
  expect(crop.canvas.crop).toMatchObject({width:1220,height:720});
  await action('cancelCrop');
  expect((await read()).revision).toBe(before.revision);
  await configure('select');
  const start = await action('startTransform');
  expect(start.canvas.transform).toBeTruthy();
  const preview = await send('canvas.transform',{rotation:20});
  expect(preview.canvas.transform.rotation).toBe(20);
  const cancelled = await action('cancelTransform');
  expect(cancelled.revision).toBe(before.revision);
  await action('startTransform');
  await send('canvas.transform', { rotation: 35 });
  const applied = await action('applyTransform');
  expect(applied.revision).toBe(before.revision + 1);
  await send('history.undo');
  await configure('pen');
  for (const point of [[140,620],[260,620],[320,780]]) await gesture('pen',[point]);
  const path = active(await action('penClose'));
  expect(path.objects[0]).toMatchObject({type:'path',closed:true,nodeCount:3});
});

test('canvas rejects stale tools and malformed samples without partial drawing', async ({ page }) => {
  const { run, read, configure, action } = driver(page);
  await action('newLayer');
  const initial = await read();
  const before = await configure('brush');
  const request = () => ({context:before.context,requestId:crypto.randomUUID(),tool:'brush',points:[{x:90,y:70}]});
  for (const [patch,code] of [
    [{context:initial.context}, 'STALE_CONTEXT'],
    [{tool:'eraser'},'WRONG_TOOL'],
    [{points:[{x:22,y:44},{x:25,y:55,pressure:2}]},'INVALID_POINTS'],
  ] as const) expect((await run('canvas.gesture',{...request(),...patch})).code).toBe(code);
  expect(await read()).toEqual(before);
});

test('move, pressure, sampled retouch and crop use the active tool', async ({ page }) => {
  const { send, configure, gesture, action, active, read } = driver(page);
  await send('layer.select', { layerId: 'layer_rect' });
  await configure('select');
  const before = await read();
  const moved = await gesture('select', [[690,290],[730,308],[770,322]], {shift:true});
  expect(moved.revision).toBeGreaterThan(before.revision);
  await action('newLayer');
  await configure('brush', {brushHardness:100,brushSize:72,brushSmoothing:0});
  const paint = await send('canvas.gesture', { tool:'brush',
    points:[{x:300,y:300,pressure:0.7},{x:325,y:300,pressure:1},{x:360,y:300,pressure:0.9}] });
  await configure('clone-stamp', {brushSize:36,cloneAligned:true});
  await gesture('clone-stamp', [[325,300]], {alt:true});
  const copy = await gesture('clone-stamp', [[500,450],[512,450]]);
  expect(active(copy).id).toBe(active(paint).id);
  expect(copy.revision).toBeGreaterThan(paint.revision);
  await configure('crop');
  await gesture('crop', [[1440,900],[1000,710]], {cropHandle:'se',ctrl:true});
  const cropped = await action('applyCrop');
  expect(cropped.document).toMatchObject({width:1000,height:710});
  expect((await send('history.undo')).document).toMatchObject({width:1440,height:900});
});
