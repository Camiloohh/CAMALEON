import { remoteRoute } from '../src/core/mcpSession';
import { assistedIds, localRoutes } from '../src/core/assistedRoutes';
import { editingRoutes } from '../src/core/editingRoutes';
import { parse } from '@babel/parser';
import { readFileSync } from 'node:fs';
import { DEFAULT_KEYBOARD_SHORTCUTS } from '../src/constants/shortcuts';
import { inventory, maskRoutes, type Contribution } from '../src/core/uiInventory';
import { panelRoutes } from '../src/core/panelRoutes';
import { workspaceRoutes } from '../src/core/workspaceRoutes';
import { stackCommands, stackRoutes, filterCommands, filterRoutes } from '../src/core/smartFilterCommands';
import { maskCommands, transferCommands } from '../src/core/effects';
import { getEditorCatalog } from '../src/core/editorCatalog';
import * as starter from '../src/plugins/officialStarterPack';

export type Proof = { parity:string; rejection:string } & (
  { persistence:string; transient?:never } | { transient:string; persistence?:never }
);
type Row = {params?:Record<string,unknown>;maskTarget?:string; command:string|null; guide:string|null; status:string; test:string; proof?:Proof};
export type Index = Record<string,Row>;
const layerParity = 'tests/e2e/editCommands.spec.ts#layer commands produce the same layers, history and pixels as panel and menu actions';
const layerReject = 'tests/e2e/editCommands.spec.ts#no partial changes for stale targets, invalid input or cancellation';
const rename = { parity:layerParity, rejection:layerReject,
  persistence:'tests/e2e/recipe.spec.ts#reproducir en limpio, guardar, reabrir, comparar y editar' };
const inventoryProof = {
  parity:'tests/e2e/inspector.spec.ts#inventario refleja la selección sin alterar el historial',
  rejection:'tests/e2e/inspector.spec.ts#inventario rechaza parámetros de escritura',
  transient:'Consulta de la sesión sin cambios en el documento.',
};
const proofs:Record<string,Proof> = {
  'command:review.preview':{
    parity:'tests/e2e/mcp.spec.ts#MCP diseño desde Inicio y vista PNG',
    rejection:'tests/e2e/mcp.spec.ts#MCP diseño sin permiso de lectura',
    transient:'El PNG se entrega en memoria y no crea una revisión ni modifica el documento.'},
  'command:ui.inventory':inventoryProof,
  'command:layer.rename':rename,
  'panel.LayersPanel.rename':rename,
  'command:layer.select':{parity:layerParity,rejection:layerReject,
    transient:'Se verifica la selección activa en la sesión del editor.'},
  'panel.LayersPanel.onSelectLayer':{parity:layerParity,rejection:layerReject,
    transient:'Se verifica la selección activa en la sesión del editor.'},
};

for (const command of maskCommands) {
  const common = {
    parity:'tests/e2e/masks.spec.ts#máscaras coinciden con Propiedades, miniaturas y menú contextual',
    rejection:'tests/e2e/masks.spec.ts#máscaras rechazan destinos ausentes o incorrectos sin cambios',
  };
  const evidence:Proof = command==='mask.view'
    ? {...common,transient:'La vista en grises es temporal y no cambia la revisión del documento.'}
    : {...common,persistence:'tests/e2e/masks.spec.ts#máscaras conservan píxeles y eliminaciones en copias editables'};
  proofs['command:'+command] = evidence;
  for (const route of maskRoutes) if (route.command===command) proofs[route.id] = evidence;
}

for (const command of transferCommands) {
  const proof = {
    parity:'tests/e2e/masks.spec.ts#transferencia de máscaras por panel, menú y arrastre',
    rejection:'tests/e2e/masks.spec.ts#transferencias rechazan destinos y copias no autorizadas',
    persistence:'tests/e2e/masks.spec.ts#persisten copias independientes y aplicación confirmada',
  };
  proofs['command:'+command] = proof;
  for (const route of maskRoutes) if (route.command===command) proofs[route.id] = proof;
}

for (const command of filterCommands) {
  const common = {
    parity:'tests/e2e/smartFilters.spec.ts#filtros coinciden con las filas, propiedades y arrastre',
    rejection:'tests/e2e/smartFilters.spec.ts#filtros rechazan IDs ajenos y destinos de máscara',
  };
  const proof:Proof = command==='smartFilter.select' || command==='smartFilter.collapse'
    ? {...common,transient:'La selección y el plegado solo afectan a la navegación del panel.'}
    : {...common,persistence:'tests/e2e/smartFilters.spec.ts#filtros conservan orden, estados y máscara al reabrir'};
  proofs['command:'+command] = proof;
  for (const route of filterRoutes) if (route.command===command) proofs[route.id] = proof;
}

for (const command of stackCommands) {
  const proof = {
    parity:'tests/e2e/smartFilters.spec.ts#copiar y eliminar filtros coincide con Alt y menú contextual',
    rejection:'tests/e2e/smartFilters.spec.ts#la transferencia rechaza destinos y filtros inexistentes',
    persistence:'tests/e2e/smartFilters.spec.ts#la pila copiada recupera su máscara al deshacer y reabrir',
  };
  proofs['command:'+command] = proof;
  for (const route of stackRoutes) if (route.command===command) proofs[route.id]=proof;
}

const workspaceProof = {
  parity:'tests/e2e/workspace.spec.ts#atajos y controles coinciden con la interfaz',
  rejection:'tests/e2e/workspace.spec.ts#los controles rechazan destino y contexto incorrectos',
};
const preferences = {...workspaceProof,
  persistence:'tests/e2e/workspace.spec.ts#las preferencias sobreviven al reinicio y la selección se deshace'};
proofs['command:canvas.workspace']=preferences;
for (const [id,{command,params}] of workspaceRoutes) {
  if (command==='advanced.open') proofs[id]={...workspaceProof,
    parity:'tests/e2e/workspace.spec.ts#los diálogos coinciden con menú y teclado sin confirmar cambios',
    transient:'Solo abre el diálogo. La confirmación corresponde al usuario.'};
  else if (command==='canvas.workspace' && !/^(mask|swapMask|resetMask|brush|zoom|fit|resetView)/.test(String(params.action)))
    proofs[id]=preferences;
  else proofs[id]={...workspaceProof,transient:'Control de herramienta, color de máscara o vista sin cambios en el documento.'};
}

const panelTest='tests/e2e/panels.spec.ts#';
for(const route of panelRoutes) {
  const proof={
    parity:panelTest+(route.command==='panel.gradient'?'degradados y presets coinciden con Propiedades':
      route.command==='panel.history'?'pasos versiones y comentarios coinciden con Historial':
      'capas y estilos coinciden con los botones y el menú'),
    rejection:panelTest+'los paneles rechazan destinos y parámetros sin efectos parciales',
    persistence:panelTest+'persisten capas estilos degradados y anotaciones al reabrir',
  };
  proofs['command:'+route.command]=proof;
  proofs[route.id]=route.action==='copy'||route.action==='open'?
    {parity:proof.parity,rejection:proof.rejection,transient:'El portapapeles de estilo y la apertura de Propiedades son locales a la sesión.'}:proof;
}
proofs['command:panel.inspect']=proofs['command:panel.history'];


const editingTest='tests/e2e/editing.spec.ts#';
const editingParity={
  'editing.pixels':'selección y píxeles coinciden con los atajos',
  'editing.layers':'capas coinciden con menú y fusión por teclado',
  'editing.options':'opciones coinciden con el panel de pinceles',
  'editing.open':'aperturas coinciden con ventanas del editor',
};
for(const route of editingRoutes) {
  if(route.command==='editing.document') continue;
  const common={parity:editingTest+editingParity[route.command],rejection:editingTest+'edición rechaza parámetros y destinos incompatibles'};
  const durable={...common,persistence:editingTest+'edición conserva capas guías y píxeles al reabrir'};
  const dialog={...common,transient:'Solo abre un panel o diálogo. La decisión final sigue en la interfaz.'};
  proofs['command:'+route.command]=route.command==='editing.open'?dialog:durable;
  proofs[route.id]=route.command==='editing.open'?dialog:
    (['range','copy'].includes(route.action)||(route.command==='editing.options' && route.action!=='color'))?
    {...common,transient:'Selección, comparación, herramienta o preferencia local fuera del archivo .cami.'}:durable;
}

const projectTest='tests/e2e/project.spec.ts#';
const projectProof={
  parity:projectTest+'documento y propiedades coinciden con menú y paneles',
  rejection:projectTest+'documento rechaza destinos incompatibles sin mutar',
  persistence:projectTest+'documento conserva geometría y capas al reabrir',
};
const navigationProof={parity:projectProof.parity,rejection:projectProof.rejection,
  transient:'Cambio local de vista, detecciones o diálogo sin escritura en el proyecto.'};
proofs['command:editing.document']=projectProof;
for(const route of editingRoutes) {
  if(route.command==='editing.document') proofs[route.id]=['clearDetection','research','home','liquify'].includes(route.action)
    ?navigationProof:projectProof;
}
for(const id of ['context.AdjustmentLayerPortalMenu.onSelect','panel.LayersPanel.onCommitHistory',
  'panel.PropertiesPanel.onCommitHistory','panel.RightSidebar.onCommitHistory']) proofs[id]=projectProof;
proofs['panel.RightSidebar.onClearRequestedTopTab']=navigationProof;
for(const id of assistedIds) proofs[id]={
  parity:projectTest+'guías locales coinciden con el inventario y los controles',
  rejection:projectTest+'las guías no autorizan ejecutar código ni escribir archivos',
  transient:'Solo se comprueba la orientación visible y la ausencia de un comando automático. La intervención humana queda fuera de la sesión de prueba.',
};


const resourceTest='tests/e2e/resources.spec.ts#';
function resourceEvidence(command:string):Proof {
  const parity = resourceTest + (['files.atlas','plugin.run','advanced.open'].includes(command)
    ? 'los complementos habilitados operan en el documento' : command==='selection.ai'
    ? 'la IA conserva el consentimiento del modelo' : command==='files.recovery'
    ? 'los borradores se recuperan sin reemplazar la pestaña' : 'recursos locales y menús respetan los controles');
  const rejection = resourceTest+'las acciones rechazan recursos y destinos no autorizados';
  if (['files.asset','files.importPng','files.png','files.save','plugin.run'].includes(command))
    return {parity,rejection,persistence:resourceTest+'los recursos y filtros se conservan al reabrir'};
  return {parity,rejection,transient: command==='selection.ai'
    ? 'Se verifica la solicitud y cancelación antes de descargar modelos. La inferencia requiere pesos locales.'
    : 'Estado de menú, pestañas recuperadas o archivo de salida independiente del proyecto guardado.'};
}
for (const [id,{command}] of Object.entries(localRoutes)) {
  proofs[id]=resourceEvidence(command);
  if (command!=='advanced.open') proofs['command:'+command]=resourceEvidence(command);
}
for (const command of ['files.png','files.importPng']) proofs['command:'+command]=resourceEvidence(command);

for (const guide of getEditorCatalog().ui) {
  if ('command' in guide && guide.command==='effects.action') proofs[guide.id]={
    parity:'tests/e2e/automaticEffects.spec.ts#las rutas de efectos coinciden con los controles del editor',
    rejection:'tests/e2e/automaticEffects.spec.ts#los efectos rechazan tipos, destinos y parámetros inválidos sin historial',
    persistence:guide.id==='text.separateTypography'
      ? 'tests/e2e/mcp.spec.ts#tipografía MCP reconoce y separa efectos vinculados en un cartel externo'
      : 'tests/e2e/automaticEffects.spec.ts#los efectos y la estela conservan propiedades tras reabrir',
  };
}

// Resolve a named, runnable test, never a comment, skipped test or file alone.
export function verifyProof(id:string,proof:Proof,read=(file:string)=>readFileSync(file,'utf8'), surface=id, cache=new Map<string,ReturnType<typeof parse>>()) {
  if (!proof.parity || !proof.rejection || (!proof.persistence && (proof.transient?.trim().length ?? 0)<20)
      || (proof.persistence && proof.transient)) throw Error('Evidencia incompleta para '+id);
  const refs = [proof.parity,proof.rejection,...(proof.persistence ? [proof.persistence] : [])];
  if (new Set(refs).size!==refs.length) throw Error('Se necesitan casos distintos para '+id);
  for (const ref of refs) {
    const [path,title,...extra] = ref.split('#');
    if (extra.length || !title || !/^(tests\/e2e\/(?:[\w-]+\/)*[\w.-]+\.spec|src\/(?:[\w-]+\/)*[\w.-]+\.test)\.ts$/.test(path)
        || (ref===proof.parity && !path.startsWith('tests/e2e/'))) throw Error('Referencia inválida para '+id+' '+ref);
    const parsed = cache.get(path) ?? parse(read(path),{sourceType:'module',plugins:['typescript'],tokens:true});
    cache.set(path,parsed);
    const matches = parsed.program.body.flatMap(node=>{
      if (node.type!=='ExpressionStatement' || node.expression.type!=='CallExpression') return [];
      const {callee,arguments:[name,fn]} = node.expression;
      if (callee.type!=='Identifier' || callee.name!=='test' || name?.type!=='StringLiteral' || name.value!==title ||
          (fn?.type!=='ArrowFunctionExpression' && fn?.type!=='FunctionExpression')) return [];
      const words = parsed.tokens!.filter(t=>t.start>=fn.start! && t.end<=fn.end! && typeof t.type!=='string');
      const strings = words.filter(t=>t.type.label==='string').map(t=>t.value);
      const code = words.map(t=>t.type.label==='name' ? t.value : t.type.label).join(' ');
      return [strings.includes(id) && (ref!==proof.parity || strings.includes(surface)) &&
        /\b(expect|assert) (?:\(|\.)/.test(code) && !/\btest \. (skip|fixme) /.test(code)];
    });
    if (matches.length!==1 || !matches[0])
      throw Error('Caso ausente, omitido o sin referencia a '+id+' en '+ref);
  }
}

export function checkClassified(index:Index) {
  const missing=Object.keys(index).filter(id=>index[id].status==='pending');
  if(missing.length) throw Error('Rutas sin clasificar en el inventario base — '+missing.join(', '));
}

export function checkIncrease(old:Index, current:Index) {
  for (const [id,row] of Object.entries(current)) {
    const prior = old[id];
    if (prior && ((prior.command && !row.command) || (prior.guide && !row.guide) || (prior.proof && !row.proof)))
      throw Error('Retroceso de cobertura en '+id);
    if ((!prior || prior.command!==row.command || prior.guide!==row.guide || prior.maskTarget!==row.maskTarget) &&
        ((!row.command && !row.guide) || !row.proof)) throw Error('Añade ficha y pruebas para '+id);
  }
}

export function starterItems() {
  const result:Contribution[] = [];
  for (const manifest of Object.values(starter)) {
    if (typeof manifest==='string') continue;
    for (const kind of ['filter','panel','command','exporter'] as const) {
      for (const {id} of manifest.contributes[`${kind}s` as const] ?? [])
        result.push({kind,id,pluginId:manifest.id,pluginVersion:manifest.version});
    }
  }
  return result;
}

export function coverage() {
  const catalog = getEditorCatalog();
  const rows = inventory(DEFAULT_KEYBOARD_SHORTCUTS,{plugins:starterItems()});
  const commands = new Set(catalog.commands.map(c=>c.id));
  const guides = new Set(catalog.ui.map(c=>c.id));
  const mcp = new Set<string>(['catalog.get',...Object.values(catalog.mcp.access).flat()]);
  for (const id of mcp) if (!commands.has(id)) throw Error('MCP sin comando '+id);
  const index:Index = Object.create(null);
  const parsedFiles = new Map<string,ReturnType<typeof parse>>();
  function add(id:string,row:Row) {
    if (index[id] || !row.test || (row.command && !commands.has(row.command)) || (row.guide && !guides.has(row.guide)))
      throw Error('Cruce de inventario inválido '+id);
    const proof = proofs[id];
    if (proof) verifyProof(row.command ?? id,proof,undefined,id.replace(/^command:/,''),parsedFiles);
    index[id] = {...row,proof};
  }
  for (const row of rows) {
    const {id,command,guide,status,test,maskTarget} = row;
    add(id,{command,guide,status,test,maskTarget,params:row.params});
  }
  for (const id of commands) add('command:'+id,{command:id,guide:null,status:'registered',
    test:'src/core/editorCatalog.test.ts#catalog.get exposes exactly the built-in commands and never invokes editing handlers'});
  for (const key of Object.keys(proofs)) if (!index[key]) throw Error('Prueba huérfana '+key);
  const families = [...new Set(rows.map(r=>r.family))].sort();
  const table = [...families,'Total'].map(name=>{
    const list = name==='Total' ? rows : rows.filter(r=>r.family===name);
    return '| '+[name,list.length,...['executable','assisted','blocked','pending'].map(s=>list.filter(r=>r.status===s).length),
      list.filter(r=>index[r.id].proof).length].join(' | ')+' |';
  });
  const code = (ids:string[])=>ids.map(x=>'`'+x+'`').join(', ') || '—';
  const md = [
    '# Cobertura de CAMALEON',
    '', 'Catálogo '+catalog.catalogVersion+' · [Matriz por ID](cobertura.json) · [Criterios y actualización](../Plan-IA-CAMALEON.md#fase-8--cobertura-continua)',
    '', 'Instantánea sin documento de prueba ni bloqueos simulados. Incluye el paquete inicial de plugins. En la sesión real consulta `ui.inventory` para ver las contribuciones activas y los bloqueos transitorios.',
    '', '| Familia | Total | Ejecutables | Asistidas | Bloqueadas | Pendientes | Con pruebas vinculadas |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |', ...table,
    '', 'La última columna es transversal. Cuenta conjuntos de pruebas de comportamiento vinculados y validados por nombre, no resultados de ejecución. Las demás filas solo tienen comprobación de contrato en esta matriz.',
    '', 'Las tres rutas onUpdateSmartFilter cubren el control de visibilidad individual. No se ha verificado aquí cada parámetro específico de los filtros.',
    '', 'Los ejemplos params de la matriz usan los valores iniciales. Consultar ui.inventory para las variantes activas de pluma, marco y reflejos. El zoom por gesto cubre la escala centrada. onUpdateSnapConfig cubre ajuste, guías inteligentes, cuadrícula y guía de composición. Las aperturas solo muestran el diálogo. Curvas requiere una capa raster desbloqueada.',
    '', 'En panel.* la matriz indica la acción. Completar los campos según el catálogo y los identificadores de panel.inspect o doc.inspect. onUpdateLayer de Capas y barra lateral cubre color de carpeta. Las tres rutas de actualización de degradado cubren inversión. Aplicar solo admite modo capa.',
    '', '## Documento e intervención humana', '',
    'Las rutas asistidas ofrecen pasos y límites. El registro rechaza sus IDs como comandos. La prueba de una guía comprueba su disponibilidad y controles representativos, sin ejecutar descargas, plugins ni descartes.',
    'Los callbacks de historial se recorren mediante opacidad o densidad y el cambio de panel mediante sidebar. Las capas técnicas admiten actualización automática y recálculo. Los destellos permiten cambiar intensidad y localizar el centro.',
    'La matriz incluye las cinco contribuciones de ejemplo. Un plugin desconocido sigue pendiente hasta documentarse. El inventario en vivo solo incluye contribuciones activas.',
    '', '## Alcance de edición local', '',
    'Los parámetros de cada fila identifican la acción. Completar argumentos en el catálogo 6.15 y consultar ui.inventory antes de ejecutar.',
    'Copiar, cortar y pegar usan solo el portapapeles interno. La miniatura selecciona contenido en modo nuevo. El filtro rápido admite invertir en raster.',
    'Las actualizaciones de propiedades cubren posición, relleno y densidad. La transformación inteligente alterna su estado. Las aperturas no confirman ni guardan.',
    'Los casos de paridad comparan operaciones representativas por familia. La reapertura comprueba un documento combinado, sin certificar cada variante de cada control.',
    '', '## Comandos del editor', '',
    mcp.size+' de '+commands.size+' comandos disponibles por MCP, incluido catalog.get. '+rows.filter(r=>remoteRoute(r).mcp).length+' rutas del inventario base tienen una variante remota. La disponibilidad en cada documento depende de los permisos y del estado de la interfaz.',
    '', 'Accesibles por MCP con sus restricciones — '+code([...mcp].sort()),
    '', 'Solo locales — '+code([...commands].filter(c=>!mcp.has(c)).sort()),
    '', 'Sin conjunto de pruebas vinculado — '+code([...commands].filter(c=>!proofs['command:'+c]).sort()),
    '', '## Brechas por familia',
    ...families.flatMap(name=>{
      const list = rows.filter(r=>r.family===name);
      return ['', '### '+name,'',
        ...['pending','assisted','executable'].flatMap((s,i)=>{
          const ids = list.filter(r=>r.status===s && !index[r.id].proof).map(r=>r.id);
          return ids.length ? [['Sin guía ni comando','Con guía manual','Con comando sin pruebas vinculadas'][i]+' — '+code(ids),''] : [];
        })];
    }),
  ].join('\n').trimEnd()+'\n';
  return {index,md};
}
