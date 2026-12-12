import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null } });
after(() => server.close());
const { buildProjectGraph, graphNodeKinds, graphDistances, exploreGraph } = await server.ssrLoadModule('/src/plugins/visual-workspace/graph.ts');

const defaults = { filter: '', orphans: 'all', hops: 1 };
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
  const view = exploreGraph(graph, defaults);
  assert.equal(view.nodes.length, paths.length);
  assert.deepEqual(view.edges.map(({ from, to }) => [from, to]), [[paths[0], target]]);
  assert.equal(view.visible.has(target), true);
});

test('resolves aliases and attachments, traverses incoming and outgoing links, and preserves induced edges', async () => {
  const graph = await fixture();
  assert.equal(graph.edges.filter(({ from, to }) => from === 'Home.md' && to === 'Work/Plan.md').length, 1);
  assert.deepEqual([...graphDistances(graph, 'Home.md', 1)], [['Home.md', 0], ['Work/Plan.md', 1], ['tag:study/notes', 1]]);
  const second = exploreGraph(graph, { ...defaults, center: 'Home.md', hops: 2 });
  assert.equal(second.distances.get('Work/Review.md'), 2);
  assert.equal(second.distances.get('Elsewhere.md'), 2);
  assert.equal(second.visible.has('Assets/Chart.png'), false);
  assert.ok(second.edges.some(({ from, to }) => from === 'Work/Review.md' && to === 'Work/Plan.md'));
  const third = exploreGraph(graph, { ...defaults, center: 'Home.md', hops: 3 });
  assert.equal(third.distances.get('Assets/Chart.png'), 3);
  assert.equal(graph.nodes.get('tag:study/notes').label, '#Study/Notes');
});

test('applies node kinds before orphan detection and keeps degree independent of text filtering', async () => {
  const full = await fixture();
  const orphans = exploreGraph(full, { ...defaults, orphans: 'only' });
  assert.deepEqual(new Set(orphans.nodes.map(({ id }) => id)), new Set(['Isolated.md', 'Assets/Unused.pdf']));
  const notes = graphNodeKinds(full, false, false);
  assert.deepEqual(new Set(exploreGraph(notes, { ...defaults, orphans: 'only' }).nodes.map(({ id }) => id)), new Set(['Elsewhere.md', 'Isolated.md']));
  const filtered = exploreGraph(notes, { ...defaults, orphans: 'hide', filter: 'review' });
  assert.deepEqual([...filtered.visible], ['Work/Review.md']);
  assert.equal(filtered.edges.length, 0);
  await assert.rejects(buildProjectGraph([], [], () => [], AbortSignal.abort()), { name: 'AbortError' });
});
