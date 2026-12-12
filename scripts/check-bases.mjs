import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => server.close());
const { baseRows, parseBase, propertyInventory, updateBaseView } = await server.ssrLoadModule('/src/lib/bases/model.ts');
const { compileExpression, evaluate } = await server.ssrLoadModule('/src/lib/bases/expression.ts');
const { evaluateBase } = await server.ssrLoadModule('/src/lib/bases/evaluate.ts');
const { dataviewFields, parseDataview } = await server.ssrLoadModule('/src/lib/bases/dataview.ts');
const { renameNoteProperty } = await server.ssrLoadModule('/src/lib/frontmatter.ts');

const corpus = [
  { path: 'Projects/Atlas.md', tags: ['work/active'], source: '---\nstatus: Active\nprice: 4\nunits: 3\n---\npriority:: 1\n[estimate:: 5]' },
  { path: 'Projects/Cedar.md', tags: ['work'], source: '---\nstatus: Active\nprice: 6\nunits: 2\n---\npriority:: 2\n[estimate:: 4]' },
  { path: 'Projects/Meridian.md', tags: ['work'], source: '---\nstatus: Planned\nprice: 3\nunits: 2\n---\npriority:: 3\n[estimate:: 8]' },
  { path: 'Reference/Gear.md', source: '---\nstatus: Active\nprice: 2\nunits: 1\n---\npriority:: 4' },
  { path: 'Projects/Images/logo.png' },
];

const base = parseBase([
  'filters:', '  and:', '    - file.ext == "md"', '    - file.inFolder("Projects")',
  'formulas:', '  total: price * units', '  label: \'if(status == "Active", formula.total.toFixed(2), "Later")\'',
  'summaries:', '  Rounded mean: values.mean().round(1)',
  'views:', '  - type: table', '    name: Budget', '    groupBy: {property: note.status, direction: DESC}',
  '    order: [file.name, note.price, formula.total, formula.label]', '    sort: [{property: note.price, direction: DESC}]',
  '    summaries: {formula.total: Sum, note.price: Rounded mean}',
  '  - type: cards', '    name: Current', '    filters: \'status == "Active"\'', '    order: [file.name, note.price]',
].join('\n'));

test('reads native .base YAML and evaluates global filters, grouped sorts, formulas, and summaries', () => {
  const rows = baseRows(corpus);
  const result = evaluateBase(rows.values(), base, base.views[0]);
  assert.equal(result.count, 3);
  assert.deepEqual(result.groups.map((group) => group.value), ['Planned', 'Active']);
  const active = result.groups[1];
  assert.deepEqual(active.rows.map((item) => item.row.name), ['Cedar', 'Atlas']);
  assert.equal(active.rows[0].get('formula.label'), '12.00');
  assert.equal(active.summaries.get('formula.total'), 'Sum: 24');
  assert.equal(result.summary.get('formula.total'), 'Sum: 30');
  assert.equal(result.summary.get('note.price'), 'Rounded mean: 4.3');
  const cards = evaluateBase(rows.values(), base, base.views[1]);
  assert.equal(cards.count, 2);
});

test('Dataview TABLE and LIST support source, inline data, aliases, expressions, sorting, grouping, and limit', () => {
  const query = parseDataview('TABLE estimate + units AS "Effort", status FROM "Projects" AND #work WHERE priority > 1 SORT estimate DESC GROUP BY status LIMIT 1');
  const rows = baseRows(corpus, new Map(), true);
  const [view] = query.views;
  const result = evaluateBase(rows.values(), query, view);
  assert.equal(view.type, 'table');
  assert.equal(result.count, 1);
  assert.equal(result.groups[0].value, 'Active');
  assert.equal(result.groups[0].rows[0].get(view.order[1]), 6);
  const list = parseDataview('LIST WITHOUT ID status FROM -"Projects"');
  assert.equal(evaluateBase(rows.values(), list, list.views[0]).count, 1);
  assert.deepEqual([...dataviewFields('x:: 4\n\n[person:: [[Team|Team name]]]\n\n\`[fake:: 9]\`\n\n~~~\nfake2:: 9\n~~~')], [['x', 4], ['person', '[[Team|Team name]]']]);
});

test('formula engine short-circuits branches and reports invalid or circular expressions', () => {
  const lookup = (key) => ({ a: 3, b: 8 })[key] ?? null;
  assert.equal(evaluate(compileExpression('if(a < b, (b - a) * 2 + -1, 1 / 0)'), lookup), 9);
  assert.throws(() => evaluate(compileExpression('constructor("return 42")'), lookup), /Unsupported function/);
  assert.throws(() => compileExpression('a + (b'), /Expected/);
  const circular = parseBase('formulas: {loop: formula.loop}\nviews: [{type: table, order: [formula.loop]}]');
  const row = evaluateBase(baseRows(corpus).values(), circular, circular.views[0]).groups[0].rows[0];
  assert.equal(row.get('formula.loop'), null);
  assert.match(row.errors.get('formula.loop'), /Circular/);
  assert.throws(() => parseBase('views: &v [{type: table}]\nother: *v'), /alias/i);
});

test('visual settings persist native YAML views and retain other settings and comments', () => {
  const before = '# Team tracker\r\nviews:\r\n  - type: table\r\n    name: First\r\n    customOption: true\r\n';
  const edited = updateBaseView(before, 0, { type: 'list', order: ['file.name', 'note.status'] });
  const after = updateBaseView(edited, 1, { type: 'cards', name: 'Gallery', order: ['file.name', 'formula.cost'] },
    { name: 'cost', expression: 'price * units' });
  const restored = parseBase(after);
  assert.deepEqual(restored.views.map(({ name, type }) => [name, type]), [['First', 'list'], ['Gallery', 'cards']]);
  assert.equal(restored.views[0].config.customOption, true);
  assert.equal(restored.config.formulas.cost, 'price * units');
  assert.ok(after.startsWith('# Team tracker\r\n'));
  assert.throws(() => updateBaseView(after, 1, { name: 'First' }), /unique/);
});

test('property inventory counts note usage and the rename preserves source around the key', () => {
  const inventory = propertyInventory(baseRows(corpus).values());
  assert.equal(inventory.find(({ name }) => name === 'status').paths.length, 4);
  assert.deepEqual([...inventory.find(({ name }) => name === 'price').types], ['number']);
  const source = '\ufeff---\r\nstatus: Active # Keep this\r\ncustom: { nested: true }\r\n---\r\nstatus: text';
  assert.equal(renameNoteProperty(source, 'status', 'project state').source, source.replace('status:', 'project state:'));
  assert.equal(renameNoteProperty(source, 'status', 'custom').conflict, true);
  assert.equal(renameNoteProperty('---\nstatus: [unclosed\n---\n', 'status', 'phase').invalid, true);
  assert.equal(renameNoteProperty('---\n{ "status": ready, "untouched": true }\n---\n', 'status', 'false').source,
    '---\n{ "false": ready, "untouched": true }\n---\n');
});
