import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null } });
after(() => server.close());
const { buildProjectGraph } = await server.ssrLoadModule('/src/lib/project-graph.ts');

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
