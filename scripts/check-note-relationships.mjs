import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';

const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  plugins: [svelte({ configFile: false })],
  server: { middlewareMode: true, ws: false, watch: null } });
after(() => server.close());
const { RelationshipIndex } = await server.ssrLoadModule('/src/plugins/note-relationships/graph.ts');
const { addRelationship } = await server.ssrLoadModule('/src/plugins/note-relationships/edit.ts');
const { defaultRelations } = await server.ssrLoadModule('/src/lib/built-in-settings.ts');
const { LinkResolver } = await server.ssrLoadModule('/src/lib/paths.ts');
const { noteLinkRewriter } = await server.ssrLoadModule('/src/lib/note-relocation.ts');

const note = (yaml, body = '') => `---\n${yaml}\n---\n${body}`;
const paths = (files) => [...files.keys()].map((path) => ({ path }));

test('resolves typed property links with project paths and aliases and groups their inverses', () => {
  const files = new Map([
    ['Guide.md', note('down: "[[Topics/Chap 1]]"')],
    ['Topics/Chap 1.md', note(`up: ['[[Manual|The guide]]', '[[Missing]]']
next: '[Chapter 2](Chap%202.md#intro)'
same: ['[[Topics/Chap 2]]', '[[Chap 1]]']
relationship.cites: ['[[Guide]]', '[[Guide]]', '[[Photo.png]]']
relationship.reads: '[External](https://example.com)'
other: '[[Guide]]'`)],
    ['Topics/Chap 2.md', note('prev: "[[Chap 1]]"')],
  ]);
  const resolver = new LinkResolver([...files.keys(), 'Photo.png'], [['Guide.md', ['Manual']]]);
  const graph = new RelationshipIndex().update(paths(files), (path) => files.get(path), resolver);
  const links = (path, field) => [...graph.links(path, field)];
  assert.deepEqual(links('Topics/Chap 1.md', 'up'), ['Guide.md']);
  assert.deepEqual(links('Guide.md', 'down'), ['Topics/Chap 1.md']);
  assert.deepEqual(links('Topics/Chap 1.md', 'next'), ['Topics/Chap 2.md']);
  assert.deepEqual(links('Topics/Chap 2.md', 'prev'), ['Topics/Chap 1.md']);
  assert.deepEqual(links('Topics/Chap 1.md', 'same'), ['Topics/Chap 2.md']);
  assert.deepEqual(links('Topics/Chap 2.md', 'same'), ['Topics/Chap 1.md']);
  assert.deepEqual(links('Guide.md', 'incoming:relationship.cites'), ['Topics/Chap 1.md']);
  assert.deepEqual(links('Topics/Chap 1.md', 'relationship.cites'), ['Guide.md']);
  assert.deepEqual([...graph.unresolved('Topics/Chap 1.md')].map(([field, targets]) => [field, [...targets]]),
    [['up', ['Missing']], ['relationship.cites', ['Photo.png']]]);
  assert.deepEqual(graph.ancestors('Topics/Chap 1.md'), ['Guide.md']);
  const index = new RelationshipIndex();
  const read = (fields) => index.update(paths(files), (path) => files.get(path), resolver, fields);
  assert.deepEqual([...read().links('Topics/Chap 1.md', 'down')], []);
  assert.deepEqual([...read({ down: 'other' }).links('Topics/Chap 1.md', 'down')], ['Guide.md']);
  assert.deepEqual([...read().links('Topics/Chap 1.md', 'down')], []);
});

test('finds a root through multiple parents, bounds cycles, and updates when drafts or paths change', () => {
  const files = new Map([
    ['A.md', note('up: ["[[B]]", "[[C]]"]')], ['B.md', note('up: "[[A]]"')],
    ['C.md', note('up: "[[D]]"')], ['D.md', 'No parent'],
  ]);
  const index = new RelationshipIndex();
  let resolver = new LinkResolver([...files.keys()]);
  const graph = () => index.update(paths(files), (path) => files.get(path), resolver);
  const initial = graph();
  assert.deepEqual(initial.ancestors('A.md'), ['D.md', 'C.md']);
  files.set('A.md', note('up: ["[[B]]", "[[C]]"]', 'Changed prose'));
  assert.equal(graph(), initial);
  files.set('A.md', note('up: "[[B]]"'));
  assert.deepEqual(graph().ancestors('A.md'), ['B.md']);
  files.delete('B.md');
  resolver = new LinkResolver([...files.keys()]);
  assert.deepEqual(graph().ancestors('A.md'), []);
  assert.deepEqual([...graph().unresolved('A.md').get('up')], ['B']);
});

test('existing rename handling preserves YAML relationship links', () => {
  const files = ['Chapter.md', 'Guide.md', 'Summary.md'];
  const moves = new Map([['Guide.md', 'Manual.md'], ['Summary.md', 'Docs/Summary.md']]);
  const before = new LinkResolver(files);
  const after = new LinkResolver(files.map((path) => moves.get(path) ?? path));
  const rewrite = noteLinkRewriter(before, after, moves);
  const source = note(`up: '[[Guide]]'\nrelationship.cites:\n  - '[Summary](Summary.md)'`);
  const updated = rewrite(source, 'Chapter.md');
  const index = new RelationshipIndex();
  const graph = index.update(files.map((path) => ({ path: moves.get(path) ?? path })),
    (path) => path === 'Chapter.md' ? updated : '', after);
  assert.deepEqual([...graph.links('Chapter.md', 'up')], ['Manual.md']);
  assert.deepEqual([...graph.links('Chapter.md', 'relationship.cites')], ['Docs/Summary.md']);
});

test('graph edits append to the configured field and a new child declares its parent', () => {
  const fields = { ...defaultRelations, up: 'parent' };
  const files = new Map([
    ['Root.md', 'Root'],
    ['Second (root).md', 'Second'],
    ['Topics/Child.md', note(`Parent: '[[Root]]'\nstatus: Draft # keep`, '\nChild body\n')],
  ]);
  const child = 'Topics/Child.md';
  const updated = addRelationship(files.get(child), child, 'Second (root).md', 'up', fields);
  assert.match(updated, /^---\nParent: /u);
  assert.match(updated, /status: Draft # keep\n---\n\nChild body\n$/u);
  assert.equal(addRelationship(updated, child, 'Second (root).md', 'up', fields), updated);
  files.set(child, updated);
  files.set('Topics/Grandchild.md', addRelationship('', 'Topics/Grandchild.md', child, 'up', fields));
  const graph = new RelationshipIndex().update(paths(files), (path) => files.get(path), new LinkResolver([...files.keys()]), fields);
  assert.deepEqual([...graph.links(child, 'up')], ['Root.md', 'Second (root).md']);
  assert.deepEqual([...graph.links(child, 'down')], ['Topics/Grandchild.md']);
  assert.throws(() => addRelationship(note('parent: {custom: data}'), child, 'Root.md', 'up', fields), /Source view/u);
});
