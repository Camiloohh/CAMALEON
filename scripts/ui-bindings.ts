import { parse as parseModule } from '@babel/parser';
import { readFileSync } from 'node:fs';

// Use actual component contracts. Keep the compiler out of the browser bundle.
function parse(path: string) {
  return parseModule(readFileSync(path, 'utf8'), {
    sourceType: 'module', plugins: ['typescript', 'jsx'],
  }).program.body.map(n => n.type === 'ExportNamedDeclaration' ? n.declaration : n);
}

export function generateBindings() {
  const rows: Record<string, string[]> = {};
  const panels = ['LayersPanel', 'HistoryPanel', 'ColorPanel', 'CustomBrushesPanel', 'PropertiesPanel', 'RightSidebar'];
  const sources: Record<string, string> = {
    Navbar: 'navbar/types.ts', Toolbar: 'Toolbar.tsx', ToolOptionsBar: 'toolOptions/types.ts',
    LayerContextMenu: 'RightPanel/LayerContextMenus.tsx',
    AdjustmentLayerPortalMenu: 'RightPanel/LayerContextMenus.tsx',
    ...Object.fromEntries(panels.map(p => [p, 'RightPanel/' + p + '.tsx'])),
  };
  for (const [name, file] of Object.entries(sources)) {
    const props = parse('src/components/' + file)
      .filter(n => n?.type === 'TSInterfaceDeclaration').find(n => n.id.name === name + 'Props');
    if (!props) throw Error('Contrato ausente en ' + file);
    const prefix = name === 'Navbar' ? 'menu' : name.endsWith('Menu') ? 'context' : 'panel';
    rows[prefix + '.' + name] = props.body.body.flatMap(m =>
      'key' in m && m.key.type === 'Identifier' && /^on[A-Z]/.test(m.key.name) ? [m.key.name] : []);
  }
  const modal = parse('src/state/editorMachines.ts').filter(n => n?.type === 'TSTypeAliasDeclaration')
    .find(n => n.id.name === 'ActiveModalState')?.typeAnnotation;
  if (modal?.type !== 'TSUnionType') throw Error('Revisar ActiveModalState');
  rows.modal = modal.types.map(t => {
    if (t.type === 'TSTypeLiteral') for (const m of t.members) {
      if (m.type !== 'TSPropertySignature' || m.key.type !== 'Identifier' || m.key.name !== 'type') continue;
      const v = m.typeAnnotation?.typeAnnotation;
      if (v?.type === 'TSLiteralType' && v.literal.type === 'StringLiteral') return v.literal.value;
    }
    throw Error('Revisar variante modal');
  }).filter(x => x !== 'none');
  return '// Generado por npm run ai:generate\nexport const bindings = ' + JSON.stringify(rows, null, 2) + ' as const;\n';
}
