import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => server.close());
const { parseCanvas, readCanvasDocument, canvasScene, boundsFor, edgeGeometry, fitView } = await server.ssrLoadModule('/src/plugins/visual-workspace/scene.ts');
const { addCanvasNode, addCanvasEdge, moveCanvasNodes, removeCanvasItem, updateCanvasItem, serializeCanvas, canvasEmbedLink } =
  await server.ssrLoadModule('/src/plugins/visual-workspace/canvas-document.ts');
const { boardColumns } = await server.ssrLoadModule('/src/plugins/visual-workspace/notes.ts');
const { noteProperties } = await server.ssrLoadModule('/src/lib/frontmatter.ts');
const { LinkResolver } = await server.ssrLoadModule('/src/lib/paths.ts');

test('JSON Canvas preview preserves signed positions, groups, colors, and port geometry', () => {
  const parsed = parseCanvas(JSON.stringify({ nodes: [
    { id: 'group', type: 'group', x: -500, y: -100, width: 1100, height: 500, label: 'Roadmap', color: '5' },
    { id: 'task', type: 'text', x: -400, y: 0, width: 250, height: 150, text: '# Tasks' },
    { id: 'file', type: 'file', x: 100, y: 10, width: 250, height: 170, file: 'Notes/Roadmap.md', subpath: '#Timeline' },
    { id: 'task', type: 'text', x: 0, y: 0, width: 1, height: 1 },
    { id: 'bad', type: 'link', x: 0, y: 0, width: -1, height: 1 },
  ], edges: [
    { id: 'forward', fromNode: 'task', fromSide: 'right', toNode: 'file', toSide: 'left', label: 'Milestone' },
    { id: 'missing', fromNode: 'file', toNode: 'bad' },
  ] }));
  const [group, from, to] = parsed.nodes;
  assert.equal(parsed.skipped, 3);
  assert.equal(group.color, '#22b8cf');
  assert.equal(to.subpath, '#Timeline');
  assert.equal(parsed.edges[0].toArrow, true);
  const geometry = edgeGeometry(parsed.edges[0], from, to);
  assert.match(geometry.path, /^M -150 75 C .+ 100 95$/);
  const bounds = boundsFor(parsed.nodes);
  assert.deepEqual(bounds, { x: -500, y: -100, width: 1100, height: 500 });
  const view = fitView(bounds, 598, 298);
  assert.deepEqual(view, { x: 274, y: 74, scale: .5 });
  assert.throws(() => parseCanvas('{invalid'), /valid JSON/);
  assert.throws(() => parseCanvas('{"nodes":null}'), /nodes or edges/);
  assert.throws(() => parseCanvas(JSON.stringify({ nodes: Array(2001).fill(null), edges: [] })), /up to 2,000/);
});

test('editing Canvas keeps extension data, moves group contents, and removes incident connectors', () => {
  const source = '\uFEFF' + JSON.stringify({ metadata: { app: 'external' }, nodes: [
    { id: 'foreign', type: 'future' }, { id: 'group', type: 'group', x: 0, y: 0, width: 600, height: 350, background: 'photo.png' },
    { id: 'one', type: 'text', x: 10, y: 20, width: 200, height: 140, text: '# One', extension: ['keep'] },
    { id: 'two', type: 'file', x: 800, y: 20, width: 200, height: 140, file: 'Notes/Two.md', subpath: '#Later' },
  ] }, null, 2).replaceAll('\n', '\r\n');
  const original = readCanvasDocument(source);
  const scene = canvasScene(original);
  let doc = moveCanvasNodes(original, scene.nodes[0], scene, -100, 200);
  assert.deepEqual(doc.nodes.slice(1, 4).map(({ x, y }) => [x, y]), [[-100, 200], [-90, 220], [800, 20]]);
  assert.equal(doc.nodes[1].background, 'photo.png');
  assert.equal(original.nodes[2].x, 10);
  doc = updateCanvasItem(doc, 'nodes', doc.nodes[2], { text: '# Updated' });
  const { data, id } = addCanvasEdge(doc, 'one', 'two');
  doc = updateCanvasItem(data, 'edges', data.edges[0], { fromSide: 'bottom', toEnd: 'none', label: 'Later' });
  assert.equal(canvasScene(doc).edges[0].id, id);
  assert.equal(canvasScene(doc).edges[0].toArrow, false);
  const added = addCanvasNode(doc, 'file', -12.6, 16.9, 'Notes/New.md');
  doc = removeCanvasItem(added.data, 'nodes', 'one');
  const encoded = serializeCanvas(doc, source);
  assert.match(encoded, /^\uFEFF\{\r\n/u);
  const saved = readCanvasDocument(encoded);
  assert.deepEqual(saved.metadata, original.metadata);
  assert.deepEqual(saved.nodes[0], original.nodes[0]);
  assert.deepEqual(saved.edges, []);
  assert.deepEqual(saved.nodes.at(-1), { id: added.id, type: 'file', x: -13, y: 17, width: 250, height: 150, file: 'Notes/New.md' });
  assert.deepEqual(readCanvasDocument('{}'), { nodes: [], edges: [] });
});

test('canvas embed links resolve project paths and filenames with wiki syntax characters', () => {
  assert.equal(canvasEmbedLink('Work/Roadmap.canvas'), '![[/Work/Roadmap.canvas]]');
  const path = 'Work/Phase #1 [draft].canvas';
  const link = canvasEmbedLink(path);
  const target = /\(<([^>]+)>\)/u.exec(link)[1];
  assert.equal(new LinkResolver([path]).resolve('Home.md', { wiki: false, target }), path);
});

test('property board groups actual YAML note metadata and keeps notes with missing or non-scalar values', () => {
  const note = (path, source) => ({ path, fields: noteProperties(source).fields });
  const rows = [
    note('Work/Draft.md', '---\r\nstatus: In progress # keep this\r\nreviewed: false\r\n---\r\nDraft'),
    note('Work/Sent.md', '---\nstatus: "Done"\nreviewed: true\n---\n'),
    note('Work/Unsorted.md', '---\nstatus: [Done, Wait]\n---\n'),
    note('Other/Note.md', 'status: Not a property'),
  ];
  const labels = (property, query) => boardColumns(rows, property, query).map(([key, cards]) => [key, cards.map(({ path }) => path)]);
  assert.deepEqual(labels('status', ''), [
    ['Done', ['Work/Sent.md']], ['In progress', ['Work/Draft.md']], [null, ['Work/Unsorted.md', 'Other/Note.md']],
  ]);
  assert.deepEqual(labels('reviewed', 'draft'), [['false', ['Work/Draft.md']]]);
});
