import { generateBindings } from './ui-bindings';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { getEditorCatalog } from '../src/core/editorCatalog';
import { type ChangeNote, validateCatalog, validateChanges } from '../src/core/catalogValidation';

const catalog = getEditorCatalog();
const ids = validateCatalog(catalog);
const json = JSON.stringify(catalog, null, 2) + '\n';
const manual = [
  '# Catálogo de CAMALEON para agentes',
  '',
  'Versión de recetas ' + catalog.catalogVersion + ' · Esquema ' + catalog.schemaVersion + '.',
  '',
  'Generado con `npm run ai:generate`. Edita las fuentes indicadas en el [plan](../Plan-IA-CAMALEON.md).',
  'Consulta [el JSON](../../public/ai/catalog.json) para ver parámetros y valores iniciales. El manifiesto de la sesión determina qué comandos están registrados.',
  '',
  'Consulta [la cobertura por familia](Cobertura.md) y [la matriz de pruebas](cobertura.json).',
  '',
  '## Adaptador MCP local',
  '',
  'Ver [instalación, permisos y ejemplo](../Plan-IA-CAMALEON.md#fase-7--conexión-de-agentes-mediante-mcp). El proceso publica catalog.get y los siguientes controles por stdio. Consultar tools/list para obtener los esquemas efectivos.',
  '',
  ...Object.entries(catalog.mcp.control).map(([id,text]) => '- `'+id+'` — '+text),
  '',
  'Correcciones opcionales antes de exportar · '+catalog.mcp.corrections.join(', ')+'. Para las variantes de tres partes, enviar la tercera en action al invocar el comando.',
  '',
  ...Object.entries(catalog.mcp.access).map(([key,ids]) => '- **'+key+'** — '+ids.map(id => '`'+id+'`').join(', ')),
  '',
  'Herramientas de lienzo por MCP · '+catalog.mcp.tools.join(', ')+'. El adaptador crea el UUID de las transacciones. Las lecturas se devuelven en untrustedData.',
  '',
  'Variantes limitadas por MCP. Los esquemas de tools/list y los permisos del plan se aplican también a los ejemplos locales de este catálogo.',
  '',
  ...Object.entries(catalog.mcp.actions).map(([id,actions])=>'- `'+id+'` · '+actions.join(', ')),
  '',
  '### Comandos reservados al editor local', '',
  ...Object.entries(catalog.mcp.localReasons).map(([id,reason])=>'- `'+id+'` · '+reason),
  '',
  '## Comandos del editor',
  '',
  ...catalog.commands.map(c => '### ' + c.title + ' · `' + c.id + '`\n\n' + c.description +
    '\n\n**Requisito** — ' + c.requires +
    (Object.keys(c.paramsSchema).length ? '\n\n' + Object.entries(c.paramsSchema).map(([key, field]) =>
      '- `' + key + '` (' + field.type + ', ' + (field.required ? 'obligatorio' : 'opcional') + ') — ' + field.description
    ).join('\n') + '\n\n```json\n' + JSON.stringify(c.example) + '\n```' : '') +
    '\n\n**Control** — ' + c.verify + '\n'),
  '## Guías de interfaz',
  '',
  'Estos identificadores sirven para consultar instrucciones. No los pases a execute.',
  '',
  ...catalog.ui.map(c => '### ' + c.title + ' · `' + c.id + '`\n\n' + c.route + ' · ' + c.requires +
    '\n\n' + c.steps +
    ('params' in c && 'command' in c && c.command==='effects.action'
      ? '\n\nMCP · `effects.action` con `' + JSON.stringify(c.params) + '` y context vigente.' +
        (c.id==='filter.liquify' ? ' Añadir points y las opciones del pincel en settings.' : c.id==='text.separateTrail' ? ' Añadir objectId.' : c.id==='adjustment.invert' ? '' :
        ' Para cambiar propiedades usar tune con kind y settings.' + (c.id.startsWith('filter.') ? ' Indicar filterId.' : '')) : '') +
    ('options' in c && c.options ?
      '\n\nUsar `canvas.configure` y luego `canvas.gesture` con `tool` igual a `' + c.id.slice(5) + '`.' +
      Object.entries(c.options).map(([key, value]) => '\n\n- `' + key + '` — ' + value.description).join('') : '') +
    '\n\n**Control** — ' + c.verify + '\n'),
].join('\n');

function generated(file:string, content:string) {
  if (process.argv.includes('--write')) {
    mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true });
    writeFileSync(file, content);
  } else if (readFileSync(file, 'utf8').replace(/\r\n/g, '\n') !== content) {
    throw new Error(file + ' está desactualizado. Ejecuta npm run ai:generate y revisa el cambio.');
  }
}

generated('src/core/uiBindings.ts',generateBindings());
// Import after refreshing the bindings so a single generation sees newly added UI props.
const {coverage,checkIncrease,checkClassified} = await import('./ai-coverage');
const {index,md} = coverage();
const matrix = 'docs/ia/cobertura.json';
generated(matrix,JSON.stringify(index,null,2)+'\n');
generated('docs/ia/Cobertura.md',md);
generated('public/ai/catalog.json',json);
generated('docs/ia/Catalogo.md',manual);
console.log(md.split('\n').find(row=>row.startsWith('| Total |')));
if (!process.argv.includes('--write')) checkClassified(index);
const arg = process.argv.indexOf('--base');
if (arg !== -1) {
  const base = process.argv[arg + 1];
  if (!base || !/^[a-f0-9]{7,64}$/i.test(base)) throw new Error('Indica el SHA base de la revisión.');
  const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' });
  const from = /^0+$/.test(base) ? git('hash-object', '-t', 'tree', '/dev/null').trim() : base;
  if (git('ls-tree','--name-only',from,'--',matrix).trim())
    checkIncrease(JSON.parse(git('show',from+':'+matrix)),index);
  const changed = (status: string) => git('diff', '--no-renames', '--name-only', '-z', '--diff-filter=' + status, from, 'HEAD', '--')
    .split('\0').filter(Boolean);
  const files = changed('ACDMRT').filter(f => !/^(docs\/|.*\.md$|public\/ai\/catalog\.json$)/i.test(f));
  const fresh = changed('A').filter(f => /^docs\/ia\/cambios\/[\w.-]+\.json$/.test(f));
  const notes: ChangeNote[] = fresh.map(f => JSON.parse(readFileSync(f, 'utf8')));
  validateChanges(files, notes, ids);
  const catalogPath = 'public/ai/catalog.json';
  if (git('ls-tree', '--name-only', from, '--', catalogPath).trim()) {
    const previous = JSON.parse(git('show', from + ':' + catalogPath)) as typeof catalog;
    // A recipe must never silently inherit a different command or parameter contract.
    const contracts = (c: typeof catalog) => JSON.stringify(c.commands.map(cmd => [
      cmd.id, Object.entries(cmd.paramsSchema).map(([name, field]) =>
        [name,field.type,field.required,field.default,field.minimum,field.maximum,field.enum]),
    ]));
    if (previous.catalogVersion === catalog.catalogVersion && contracts(previous) !== contracts(catalog)) {
      throw Error('Cambió el contrato de comandos. Actualiza catalogVersion y documenta la compatibilidad de las recetas.');
    }
    const old = new Map([...previous.commands, ...previous.ui].map(row => [row.id, JSON.stringify(row)]));
    const updated = new Set([...catalog.commands, ...catalog.ui]
      .filter(row => old.get(row.id) !== JSON.stringify(row)).map(row => row.id));
    const features = notes.filter(n => n.kind === 'feature');
    for (const note of features) {
      if (!note.capabilities.some(id => updated.has(id))) {
        throw new Error('Actualiza la ficha de la función modificada ' + note.capabilities.join(', '));
      }
    }
    const covered = new Set(features.flatMap(n => n.capabilities));
    for (const id of updated) {
      if (!covered.has(id)) throw new Error('Falta una nota de función para ' + id);
    }
  }
  console.log(files.length + ' archivos cubiertos por ' + fresh.length + ' notas nuevas.');
}
console.log(catalog.commands.length + ' comandos y ' + catalog.ui.length + ' guías de interfaz.');
