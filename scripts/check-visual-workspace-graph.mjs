import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null } });
after(() => server.close());
const { buildProjectGraph } = await server.ssrLoadModule('/src/lib/project-graph.ts');
const { runNoteJob } = await server.ssrLoadModule('/src/lib/note-analysis-jobs.ts');
const { LinkResolver } = await server.ssrLoadModule('/src/lib/paths.ts');
const { NoteLinkIndex } = await server.ssrLoadModule('/src/lib/note-link-index.ts');

const signal = new AbortController().signal;
const files = ['Home.md', 'Work/Plan.md', 'Work/Review.md', 'Elsewhere.md', 'Isolated.md', 'Assets/Chart.png', 'Assets/Unused.pdf'];
const docs = [
  { path: 'Home.md', tags: ['Study/Notes', 'study/notes'] },
  { path: 'Work/Plan.md', aliases: ['The plan'] },
  { path: 'Elsewhere.md', tags: ['STUDY/NOTES'] },
];
const links = new Map([
  ['Home.md', [{ target: 'The plan', wiki: true }, { target: 'The plan#Start', wiki: true }, { target: '#Today', wiki: true }]],
  ['Work/Review.md', [{ target: './Plan.md', wiki: false }, { target: '../Assets/Chart.png', wiki: false }]],
]);
const fixture = () => buildProjectGraph(files, docs, (path) => links.get(path) ?? [], signal);

test('keeps cross-vault links in one view beyond the former page boundary', async () => {
  const paths = Array.from({ length: 275 }, (_, i) => `Notes/${String(i).padStart(3, '0')}.md`);
  const target = paths.at(-1);
  const graph = await buildProjectGraph(paths, [], (path) => path === paths[0] ? [{ target: '/' + target, wiki: false }] : [], signal);
  assert.equal(graph.nodes.size, paths.length);
  assert.deepEqual(graph.edges.map(({ from, to }) => [from, to]), [[paths[0], target]]);
  assert.ok(graph.neighbors.get(target).has(paths[0]));
});

test('the shared graph index resolves aliases, deduplicates links and tags, and includes attachments', async () => {
  const graph = await fixture();
  assert.deepEqual([...graph.neighbors.get('Home.md')], ['Work/Plan.md', 'tag:study/notes']);
  assert.deepEqual([...graph.neighbors.get('Work/Plan.md')], ['Home.md', 'Work/Review.md']);
  assert.deepEqual([...graph.neighbors.get('Assets/Chart.png')], ['Work/Review.md']);
  assert.equal(graph.nodes.get('tag:study/notes').label, '#Study/Notes');
  assert.equal(graph.neighbors.get('Isolated.md').size, 0);
  await assert.rejects(buildProjectGraph([], [], () => [], AbortSignal.abort()), { name: 'AbortError' });
});

test('Canvas cards create backlinks and graph edges with the same path and fragment rules', async () => {
  const board = 'Boards/Plan.canvas';
  const fileNote = 'Work/Plan #1.md';
  const textNote = 'Work/Review.md';
  const paths = [board, fileNote, textNote, 'Boards/Work/Plan #1.md', 'Ignored.md'];
  const cards = [
    { type: 'file', file: fileNote, subpath: '#^todo' },
    { type: 'text', text: '```md\n[[Ignored]]' },
    { type: 'text', text: '[[Review alias]] · [Review](../Work/Review.md) · [[Missing]]' },
    { type: 'group', label: '[[Ignored]]' },
  ];
  const source = JSON.stringify({ nodes: cards.map((card, i) => ({ ...card, id: `${i}`, x: i, y: 0, width: 10, height: 10 })) });
  const { analysis: { links } } = runNoteJob({ kind: 'canvas', source });
  const docs = [{ path: textNote, aliases: ['Review alias'] }];
  const backlinks = new NoteLinkIndex(new LinkResolver(paths, [[textNote, ['Review alias']]]));
  backlinks.add(board, links);
  assert.deepEqual([...backlinks.sources(fileNote, 'todo')], [board]);
  assert.deepEqual([...backlinks.sources(textNote)], [board]);
  const graph = await buildProjectGraph(paths, docs, (path) => path === board ? links : [], signal);
  assert.deepEqual(graph.edges.map(({ from, to }) => [from, to]), [[board, fileNote], [board, textNote]]);
});

test('optionally groups missing local wikilinks and replaces them when the target exists', async () => {
  const note = 'Work/Plan.md';
  const links = [
    ...['Draft', 'draft.md#Section', '/Draft#^block', './Draft', '#Heading', 'Other project::Draft',
      'https://example.org', '../../Outside'].map((target) => ({ target, wiki: true })),
    { target: 'missing.md', wiki: false },
  ];
  const build = (paths, includeUnresolved) =>
    buildProjectGraph(paths, [], (path) => path === note ? links : [], signal, includeUnresolved);
  assert.equal((await build([note])).nodes.size, 1);
  const graph = await build([note], true);
  assert.deepEqual([...graph.neighbors.get(note)], ['unresolved:draft', 'unresolved:work/draft']);
  assert.equal(graph.nodes.get('unresolved:work/draft').target, 'Work/Draft');
  const resolved = await build([note, 'Draft.md', 'Work/Draft.md'], true);
  assert.equal([...resolved.nodes.values()].filter(({ kind }) => kind === 'unresolved').length, 0);
  assert.ok(resolved.neighbors.get(note).has('Work/Draft.md'));
  assert.ok(resolved.neighbors.get(note).has('Draft.md'));
});
