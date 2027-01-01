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
const { compileExpression, evaluate, scalar } = await server.ssrLoadModule('/src/lib/bases/expression.ts');
const { evaluateBase } = await server.ssrLoadModule('/src/lib/bases/evaluate.ts');
const { dataviewFields, parseDataview } = await server.ssrLoadModule('/src/lib/bases/dataview.ts');
const { noteRevision } = await server.ssrLoadModule('/src/lib/vault-search.ts');
const { addNoteMetadata, copyNoteProperties, noteProperties, readTagSchema, renameFrontmatterTags, renameNoteProperty } = await server.ssrLoadModule('/src/lib/frontmatter.ts');
const { resolveTagFields } = await server.ssrLoadModule('/src/lib/tag-schemas.ts');
const { querySnapshot } = await server.ssrLoadModule('/src/lib/query-snapshot.ts');

test('query snapshots refresh only the current result and preserve Markdown boundaries', async () => {
  const model = { searchCorpus: [{ path: 'Lens.md', source: '---\nstatus: "A|B"\n---' }] };
  const fence = '```dataview\nTABLE status\n```';
  const before = `~~~~\n${fence}\n~~~~\n`;
  const run = (note, pos) => querySnapshot(note, pos, 'Index.md', {}, { model });
  assert.equal(await run(before, 9), undefined);
  const first = await run(before + fence, before.length);
  assert.equal(first.from, before.length);
  assert.ok(first.insert.includes('| Lens | A\\|B |'));
  const { renderMarkdownMarkup } = await server.ssrLoadModule('/src/lib/markdown.ts');
  const html = renderMarkdownMarkup(first.insert);
  assert.match(html, /<table\b/);
  assert.doesNotMatch(html, /lode-query/);
  const list = await run('```base\nviews:\n  - type: list\n    order: [file.name]\n```', 8);
  assert.ok(list.insert.includes('\n- Lens\n'));
  model.searchCorpus = [];
  const second = await run(first.insert + '\nAfter', first.anchor);
  assert.equal(second.to, first.insert.length);
  assert.ok(!second.insert.includes('Lens'));
  assert.equal(await run(first.insert.replace('<!-- /lode-query -->', ''), first.anchor), undefined);
});

test('search snapshots include every matching path and refresh hidden queries', async () => {
  const search = { indexAttachments() {}, corpus() {}, excludedFolders() {}, savedSearches() {},
    client: { run(_, options) {
      assert.equal(options.query, 'a--b');
      return { paths: ['One.md', 'Two notes.md'] };
    } } };
  const run = note => querySnapshot(note, 2, 'Folder/Index.md', search);
  const { insert } = await run('```query\na--b\n```');
  assert.ok(insert.includes('- [Two notes.md](../Two%20notes.md)'));
  assert.equal((await run(insert)).insert, insert);
});

test('tag schemas resolve inherited types, choices, overrides, and conflicting tags', () => {
  const definition = (yaml) => readTagSchema(`---\nlode-tag-schema:\n${yaml}\n---\n`);
  const schemas = new Map([
    ['media', definition('  fields: {Author: text, Finished: text, Length: number}')],
    ['catalog', definition('  fields: {Length: text, Location: list}')],
    ['book', definition('  extends: ["#media", catalog]\n  fields: {Finished: date, Status: [Planned, Reading, Done]}')],
    ['loan', definition('  extends: [book, missing, loan]\n  fields: {Author: list, Returned: checkbox}')],
  ]);
  const book = resolveTagFields(['BOOK'], schemas);
  assert.deepEqual(Object.fromEntries(book.fields), {
    Finished: { type: 'date' }, Status: { type: 'text', choices: ['Planned', 'Reading', 'Done'] },
    Author: { type: 'text' }, Length: { type: 'number' }, Location: { type: 'list' },
  });
  assert.equal(book.warnings.size, 0);
  const tagged = resolveTagFields(['book', 'loan'], schemas);
  assert.equal(tagged.fields.has('Author'), false);
  assert.equal(tagged.fields.get('Returned')?.type, 'checkbox');
  assert.match([...tagged.warnings].join('\n'), /#missing[\s\S]+cycle[\s\S]+disagree on “Author”/u);
  assert.throws(() => definition('  fields: {Finished: invalid}'), /Finished/u);

  const yaml = 'aliases: ["#Book"]\r\nlode-tag-schema:\r\n  extends: [\'#media\', catalog] # keep this\r\n  fields: {Author: text}\r\n';
  assert.equal(renameFrontmatterTags(yaml, (tag) => tag === 'media' ? 'references' : undefined), yaml.replace('#media', '#references'));
});

test('adds alias and tag values while keeping legacy fields and copies missing YAML properties', () => {
  let target = '\uFEFF---\r\n{status: Current, alias: Old, tag: "#work"}\r\n---\r\n# Body\r\n';
  target = addNoteMetadata(target, 'alias', 'Alternate');
  target = addNoteMetadata(target, 'tag', '#Projects/Active');
  assert.equal(addNoteMetadata(target, 'tag', 'projects/active'), target);
  const copied = copyNoteProperties('---\nstatus: New\n# from source\nnested:\n  items: [one, 2]\ncount: 3 # keep comment\n---\n# Other', target);
  assert.equal(copied.count, 2);
  assert.match(copied.source, /^\uFEFF---\r\n\{.*# from source/su);
  assert.match(copied.source, /nested: \{ items: \[ one, 2 \] \}/u);
  assert.match(copied.source, /count: 3 # keep comment/u);
  assert.match(copied.source, /---\r\n# Body\r\n$/u);
  const values = Object.fromEntries(noteProperties(copied.source).fields.map(({ name, value }) => [name, value?.input]));
  assert.deepEqual(values, { alias: 'Old\nAlternate', tag: '#work\nProjects/Active', status: 'Current', nested: undefined, count: '3' });
  assert.equal(copyNoteProperties('---\nstatus: Other\n---\n', copied.source).source, copied.source);
});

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

test('plugin formula functions run in nested filters, columns, and summary expressions', () => {
  const definition = parseBase([
    'filters:', '  and:', '    - \'plugin["fixture.data/double"](price) >= 8\'',
    'formulas:', '  doubled: \'plugin["fixture.data/double"](price)\'',
    'summaries:', '  Double sum: \'plugin["fixture.data/double"](values.sum())\'',
    'views:', '  - type: table', '    order: [formula.doubled]', '    summaries: {note.price: Double sum}',
  ].join('\n'));
  const rows = baseRows(corpus);
  const functions = new Map([['fixture.data/double', ([value]) => typeof value === 'number' ? value * 2 : null]]);
  const result = evaluateBase(rows.values(), definition, definition.views[0], { functions });
  assert.deepEqual(result.groups[0].rows.map((row) => row.get('formula.doubled')), [8, 12]);
  assert.equal(result.summary.get('note.price'), 'Double sum: 20');
  assert.throws(() => evaluateBase(rows.values(), definition, definition.views[0]), /Plugin formula “fixture.data\/double” is unavailable/);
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

test('Dataview TASK filters individual Markdown tasks and keeps task metadata scoped to each item', () => {
  const source = '---\r\nproject: Atlas\r\n---\r\n\n'
    + '- [x] Parent [priority:: 1]\r\n  - [ ] Child [priority:: 3] 📅 2026-12-21\r\n'
    + '> 1. [/] Quoted task [priority:: 2]\r\n'
    + '\n- [ ] No priority\n\n~~~\n- [ ] Fenced [priority:: 10]\n~~~';
  const rows = baseRows([
    { path: 'Projects/Atlas.md', source }, { path: 'Elsewhere.md', source },
  ], undefined, 'task');
  const query = parseDataview('TASK FROM "Projects" WHERE project = "Atlas" AND !completed AND priority GROUP BY project SORT priority DESC LIMIT 2');
  const { groups, count } = evaluateBase(rows.values(), query, query.views[0]);
  assert.equal(count, 2);
  assert.equal(groups[0].value, 'Atlas');
  const [child, quoted] = groups[0].rows;
  assert.equal(child.get('text'), 'Child [priority:: 3] 📅 2026-12-21');
  assert.equal(child.get('due'), '2026-12-21');
  assert.equal(child.get('parent'), 4);
  assert.equal(child.task.offset, source.indexOf('[ ] Child') + 1);
  assert.equal(quoted.get('status'), '/');
  assert.equal(quoted.get('checked'), true);
  assert.equal(quoted.get('completed'), false);
  const parent = parseDataview('TASK WHERE completed AND !fullyCompleted');
  assert.equal(evaluateBase(rows.values(), parent, parent.views[0]).count, 2);
  assert.throws(() => parseDataview('TASK WITHOUT ID'), /directly after TASK/u);

  const today = scalar(evaluate(compileExpression('today()'), () => null));
  const datedTasks = baseRows([{ path: 'Today.md', source: `- [ ] Check date(today) [due:: ${today}]\n- [ ] No due date` }], undefined, 'task');
  const due = parseDataview('TASK WHERE due = date(today) AND contains(text, "date(today)")');
  assert.equal(evaluateBase(datedTasks.values(), due, due.views[0]).count, 1);
});

test('Dataview TASK reuses unchanged revisions across searches and views and refreshes edited tasks', () => {
  const note = { path: 'Atlas.md', source: '- [ ] Draft [priority:: 1]\n- [ ] Review' };
  note[noteRevision] = { source: note.source };
  const other = { path: 'Cedar.md', source: '- [ ] Draft' };
  const query = parseDataview('TASK');
  const view = { ...query.views[0], order: ['text'] };
  const searchTasks = (rows, view, search) => evaluateBase(rows.values(), query, view, { search }).groups
    .flatMap(({ rows }) => rows.map(({ task }) => task));

  const rows = baseRows([note, other], undefined, 'task');
  const [draft, otherDraft] = searchTasks(rows, view, 'draft');
  const [review] = searchTasks(rows, view, 'review');
  const datedRows = baseRows([{ ...note, modifiedAt: 100 }, other], undefined, 'task');
  const datedView = { ...view, name: 'Dated tasks', order: ['text', 'file.mtime'] };
  assert.equal(searchTasks(datedRows, datedView, 'draft')[0], draft);
  assert.equal(searchTasks(datedRows, datedView, 'review')[0], review);

  const source = '# Plan\n\n- [x] Draft [priority:: 2]';
  const editedRows = baseRows([{ ...note, source, [noteRevision]: { source } }, other], rows, 'task');
  const [editedDraft, unchangedDraft] = searchTasks(editedRows, view, 'draft');
  assert.notEqual(editedDraft, draft);
  assert.equal(editedDraft.completed, true);
  assert.equal(editedDraft.offset, source.indexOf('[x]') + 1);
  assert.equal(editedDraft.fields.get('priority'), 2);
  assert.equal(unchangedDraft, otherDraft);
  assert.deepEqual(searchTasks(editedRows, view, 'review'), []);
});

test('Dataview CALENDAR maps note expressions and file dates to valid calendar days', () => {
  const rows = baseRows([
    { path: 'Projects/Atlas.md', source: '---\ndue: 2026-12-21\n---\n', createdAt: Date.UTC(2025, 1, 24) },
    { path: 'Projects/Cedar.md', source: 'due:: 2026-12-21T23:30:00-05:00' },
    { path: 'Projects/Invalid.md', source: 'due:: 2026-02-30' },
    { path: 'Projects/Unknown.md', source: '# No date' },
    { path: 'Other.md', source: 'due:: 2026-12-21' },
    { path: 'Journal/2026-05-12 Plan.md', source: '' },
    { path: 'Journal/2026-02-30 Draft.md', source: '---\nDate: 2026-03-04\n---\n' },
  ], undefined, true);
  const evaluate = (source) => {
    const query = parseDataview(source);
    return evaluateBase(rows.values(), query, query.views[0]).groups.flatMap((group) =>
      group.rows.map((item) => [item.row.name, item.day]));
  };
  assert.deepEqual(evaluate('CALENDAR due FROM "Projects"'), [['Atlas', '2026-12-21'], ['Cedar', '2026-12-21']]);
  assert.deepEqual(evaluate('CALENDAR date(due) + "1d" FROM "Projects" WHERE file.name = "Atlas" LIMIT 1'), [['Atlas', '2026-12-22']]);
  assert.deepEqual(evaluate('CALENDAR date(2026-12-22) WHERE file.name = "Atlas"'), [['Atlas', '2026-12-22']]);
  assert.deepEqual(evaluate('CALENDAR file.cday'), [['Atlas', '2025-02-24']]);
  const fileDays = [['2026-02-30 Draft', '2026-03-04'], ['2026-05-12 Plan', '2026-05-12']];
  assert.deepEqual(evaluate('CALENDAR file.day'), fileDays);
  assert.deepEqual(evaluate('CALENDAR FROM "Journal"'), fileDays);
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

test('Base date-only formulas keep calendar days and weeks across daylight saving time', () => {
  const previous = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    const formula = (text) => scalar(evaluate(compileExpression(text), () => null));
    assert.equal(formula('date("2026-10-31") + "2d"'), '2026-11-02');
    assert.equal(formula('date("2026-03-10") - "1w"'), '2026-03-03');
    assert.equal(formula('date("2026-10-31T12:00:00-04:00") + "48h"'), '2026-11-02T16:00:00.000Z');
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test('Base formulas reject impossible calendar dates in timestamps', () => {
  const formula = (text) => scalar(evaluate(compileExpression(text), () => null));
  assert.equal(formula('date("2026-02-30T00:00:00Z")'), null);
  assert.equal(formula('date("2024-02-29T23:30:00-05:00")'), '2024-03-01T04:30:00.000Z');
});

test('Base date summaries sort by instant and skip invalid dates', () => {
  const definition = parseBase('views: [{type: table, summaries: {note.start: Earliest, note.end: Latest, note.span: Range}}]');
  const dates = ['2026-03-01T03:00:00+05:00', '2026-02-28T23:00:00Z', '2026-02-30T00:00:00Z', '2026-00-12'];
  const rows = baseRows(dates.map((date, index) => ({ path: `${index}.md`, source: `---\nstart: ${date}\nend: ${date}\nspan: ${date}\n---\n` })));
  const { summary } = evaluateBase(rows.values(), definition, definition.views[0]);
  assert.equal(summary.get('note.start'), `Earliest: ${dates[0]}`);
  assert.equal(summary.get('note.end'), `Latest: ${dates[1]}`);
  assert.equal(summary.get('note.span'), `Range: ${1 / 24} days`);
});

test('Base median stays finite for large values and retains small values', () => {
  const definition = parseBase('views: [{type: table, summaries: {note.amount: Median, note.single: Median, note.tiny: Median}}]');
  const rows = baseRows([1.6e308, 1.7e308].map((amount, index) => ({ path: `${index}.md`,
    source: `---\namount: ${amount}\n${index ? '' : 'single: 1.7e308\n'}tiny: 5e-324\n---\n` })));
  const { summary } = evaluateBase(rows.values(), definition, definition.views[0]);
  assert.equal(summary.get('note.amount'), 'Median: 1.6499999999999999e+308');
  assert.equal(summary.get('note.single'), 'Median: 1.7e+308');
  assert.equal(summary.get('note.tiny'), 'Median: 5e-324');
});

test('Bases roll up linked properties, dates, contextual links, and visible results', () => {
  const documents = [
    { path: 'Catalog/Camera.md', source: '---\nprice: 30\n---\n' },
    { path: 'Catalog/Lens.md', source: '---\nprice: 15\n---\n' },
    { path: 'Plans/Trip.md', source: '---\ndue: 2024-01-31\nitems: ["[[Camera]]", "[[Lens]]"]\n---\n' },
  ];
  const resolve = (_origin, { target }) => documents.find(({ path }) => path === target || path.endsWith('/' + target + '.md'))?.path;
  const base = parseBase(`filters: 'file.hasLink(this.file)'
formulas:
  cost: items.map(value.asFile().properties.price).reduce(acc + value, 0)
  month_end: '(due + "1M").format("YYYY-MM-DD")'
  after: 'formula.month_end < date("2024-03-01")'
views:
  - type: kanban
    order: [file.name, formula.cost, formula.month_end]
    groupBy: { property: formula.after }
    groupOrder: [false, true]
`);
  const view = base.views[0];
  const rows = baseRows(documents);
  const env = { origin: 'Catalog/Lens.md', resolve };
  const result = evaluateBase(rows.values(), base, view, env);
  assert.deepEqual(result.groups.map(({ value, rows }) => [value, rows.length]), [[false, 0], [true, 1]]);
  const [trip] = result.groups[1].rows;
  assert.equal(trip.get('formula.cost'), 45);
  assert.equal(trip.get('formula.month_end'), '2024-02-29');
  assert.equal(evaluateBase(rows.values(), base, view, { ...env, search: 'trip 45' }).count, 1);
  assert.equal(evaluateBase(rows.values(), base, view, { ...env, search: 'unmatched' }).count, 0);
  const backlinks = parseBase('views: [{type: list, order: [file.backlinks]}]');
  const linked = evaluateBase(rows.values(), backlinks, backlinks.views[0], env).groups[0].rows[0];
  assert.deepEqual(linked.get('file.backlinks'), ['Plans/Trip.md']);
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
