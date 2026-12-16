import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null } });
after(() => server.close());
const { writeVaultChange, sameVaultChange } = await server.ssrLoadModule('/src/lib/vault-change.ts');
const { insertNoteSelection, planMerge } = await server.ssrLoadModule('/src/lib/note-composition.ts');
const { LinkResolver } = await server.ssrLoadModule('/src/lib/paths.ts');
const { noteLinkRewriter } = await server.ssrLoadModule('/src/lib/note-relocation.ts');
const { missingWikiNote, wikiSuggestions } = await server.ssrLoadModule('/src/lib/wiki-completion.ts');
const { rewriteCanvasLinks, brokenProjectLinks, repairProjectLinks, retargetProjectAttachments } = await server.ssrLoadModule('/src/lib/vault-change-links.ts');
const { convertNoteProperty } = await server.ssrLoadModule('/src/lib/frontmatter.ts');
const { findAttachmentCopies, verifyAttachmentCopies } = await server.ssrLoadModule('/src/lib/vault-change-attachments.ts');

const note = { path: 'Index.md', previous: '[[Duplicate]]', markdown: '[[Kept]]' };
const archive = { path: 'Duplicate.md', text: '# Duplicate', stored: 'Lode Trash/id/Duplicate.md' };
const merge = { title: 'Merge notes', updates: [note], archives: [archive] };

test('resolves and suggests the shortest unique wiki suffix without changing relative Markdown links', () => {
  const from = 'Notes/Index.md';
  const target = 'Archive/Planning/Roadmap.md';
  const paths = [from, target, 'Old/Roadmap.md', 'Archive/Files/Café.png'];
  const resolver = new LinkResolver(paths, [[target, ['Plan']]]);
  const wiki = (target) => resolver.resolve(from, { target, wiki: true });
  assert.equal(wiki('Roadmap'), undefined);
  assert.equal(wiki('Planning/Roadmap#Next'), target);
  assert.equal(wiki('planning/roadmap.md#^task'), target);
  assert.equal(wiki('Files/Cafe\u0301.png'), 'Archive/Files/Café.png');
  assert.equal(wiki('Plan'), target);
  assert.equal(wiki('/Planning/Roadmap'), undefined);
  assert.equal(wiki('./Planning/Roadmap'), undefined);
  assert.equal(wiki('../Archive/Planning/Roadmap'), target);
  assert.equal(resolver.resolve(from, { target: 'Planning/Roadmap.md', wiki: false }), undefined);
  assert.equal(resolver.wikiTarget(from, target), 'Planning/Roadmap');
  assert.equal(resolver.wikiTarget(from, target, 'project'), 'Archive/Planning/Roadmap');
  assert.equal(resolver.wikiTarget(from, 'Archive/Files/Café.png'), 'Café.png');

  const context = { from, notes: paths.slice(0, 3).map((path) => ({ path })), resolver, index: new Map(), headings: () => [], canCreate: true };
  assert.equal(wikiSuggestions('Planning/Roadmap', context)[0].target, 'Planning/Roadmap|Roadmap');
  assert.equal(wikiSuggestions('Planning/Roadmap', { ...context, pathStyle: 'project' })[0].target, 'Archive/Planning/Roadmap|Roadmap');
  const ambiguous = new LinkResolver([...paths, 'Other/Planning/Roadmap.md']);
  assert.equal(missingWikiNote(from, 'Planning/Roadmap', context.notes, ambiguous), undefined);
  assert.equal(ambiguous.wikiTarget(from, target), 'Archive/Planning/Roadmap');
});

test('preserves v1.3.0 targets for dot-prefixed wiki links', () => {
  const from = 'Projects/Index.md';
  const root = 'Shared/Note.md';
  const local = 'Projects/Shared/Note.md';
  const target = './Shared/Note';
  const wiki = { target, wiki: true };
  assert.equal(new LinkResolver([from, root]).resolve(from, wiki), root);
  assert.equal(new LinkResolver([from, local]).resolve(from, wiki), local);

  const resolver = new LinkResolver([from, root, local], [[root, ['./Legacy']]]);
  assert.equal(resolver.resolve(from, wiki), root);
  assert.equal(resolver.resolve(from, { target: `${target}.md#Heading`, wiki: true }), root);
  assert.equal(resolver.resolve(from, { target: './Legacy', wiki: true }), root);
  assert.equal(resolver.resolve(from, { target: `${target}.md`, wiki: false }), local);
});

test('keeps existing wiki links on their original target when a name collides', () => {
  const source = 'Notes/Index.md';
  const target = 'Archive/Planning/Roadmap.md';
  const paths = [source, target, 'Old/Draft.md'];
  const before = new LinkResolver(paths);
  const after = new LinkResolver([...paths, 'Notes/Roadmap.md']);
  const rewrite = noteLinkRewriter(before, after, new Map());
  const original = '\ufeff[[Roadmap#^next]] ![[Roadmap.md|Original]] `[[Roadmap]]`\r\n\r\n| Link |\r\n| --- |\r\n| [[Roadmap]] |\r\n';
  const updated = '\ufeff[[Planning/Roadmap#^next|Roadmap#^next]] ![[Planning/Roadmap.md|Original]] `[[Roadmap]]`\r\n\r\n| Link |\r\n| --- |\r\n| [[Planning/Roadmap\\|Roadmap]] |\r\n';
  assert.equal(rewrite(original, source), updated);
  assert.equal(after.resolve(source, { target: 'Planning/Roadmap', wiki: true }), target);

  const renamed = 'Old/Roadmap.md';
  const moves = new Map([['Old/Draft.md', renamed]]);
  const afterRename = new LinkResolver(paths.map((path) => moves.get(path) ?? path));
  const rename = noteLinkRewriter(before, afterRename, moves);
  assert.equal(rename('[[Roadmap]] [[Draft|Other]]', source), '[[Planning/Roadmap|Roadmap]] [[Old/Roadmap|Other]]');

  const nextTarget = 'Archive/Planning/Plan.md';
  const oldAliases = [[target, ['Strategy']]];
  const newAliases = [[nextTarget, ['Strategy']]];
  const renameTarget = noteLinkRewriter(new LinkResolver(paths, oldAliases),
    new LinkResolver([source, nextTarget, 'Old/Plan.md'], newAliases), new Map([[target, nextTarget]]));
  assert.equal(renameTarget('[[Planning/Roadmap|Roadmap]] [[Planning/Roadmap|Custom]] [[Strategy]]', source),
    '[[Planning/Plan|Plan]] [[Planning/Plan|Custom]] [[Strategy]]');

  const root = new LinkResolver(['Roadmap.md', 'Notes/Roadmap.md', source]);
  assert.equal(root.resolve(source, { target: 'Roadmap', wiki: true }), 'Notes/Roadmap.md');
  assert.equal(root.wikiTarget(source, 'Roadmap.md'), '/Roadmap');
});

test('prepending a selection protects frontmatter and keeps both reference link destinations', () => {
  const source = '[Source][ref]\n\n[ref]: source.md';
  const target = '---\nstatus: Current\n---\n[Target][ref]\n\n[ref]: target.md';
  const resolver = new LinkResolver(['Origin.md', 'source.md', 'Writing/Target.md', 'Writing/target.md']);
  const result = insertNoteSelection(resolver, 'Origin.md', source, { from: 0, to: source.length }, 'Writing/Target.md', target, 'prepend');
  assert.equal(result, '---\nstatus: Current\n---\n[Source](../source.md)\n\n[Target][ref]\n\n[ref]: target.md');
});

function fixture() {
  const files = new Map([[note.path, note.previous], [archive.path, archive.text]]);
  let fail = false;
  const vault = {
    readChangeText: async (path) => files.get(path),
    saveChangeText: async (path, expected, text) => { assert.equal(files.get(path), expected); files.set(path, text); },
    changeFileExists: async (path) => files.has(path),
    attachmentIdentity: async (path) => files.get(path),
    moveChangeArchive: async (path, stored, restore, verify) => {
      const [from, to] = restore ? [stored, path] : [path, stored];
      await verify();
      if (fail) throw new Error('Simulated archive failure');
      files.set(to, files.get(from));
      files.delete(from);
    },
  };
  return { files, vault, rejectMoves: () => { fail = true; } };
}

test('writes and undoes note and archive changes together, guarding every file before undo', async () => {
  const { files, vault } = fixture();
  await writeVaultChange(vault, merge, false);
  assert.equal(files.get(note.path), note.markdown);
  assert.equal(files.get(archive.stored), archive.text);
  assert.equal(files.has(archive.path), false);

  files.set(note.path, 'an outside edit');
  await assert.rejects(writeVaultChange(vault, merge, true), /Index\.md.*changed/u);
  assert.equal(files.has(archive.path), false);
  assert.equal(files.get(note.path), 'an outside edit');

  files.set(note.path, note.markdown);
  await writeVaultChange(vault, merge, true);
  assert.equal(files.get(note.path), note.previous);
  assert.equal(files.get(archive.path), archive.text);
  assert.equal(files.has(archive.stored), false);
});

test('rolls back writes on failure and recovers a partially applied change', async () => {
  const { files, vault, rejectMoves } = fixture();
  rejectMoves();
  await assert.rejects(writeVaultChange(vault, merge, false), { restored: true, message: 'Simulated archive failure' });
  assert.equal(files.get(note.path), note.previous);
  files.set(note.path, note.markdown);
  await writeVaultChange(vault, merge, true, true);
  assert.equal(files.get(note.path), note.previous);
  assert.equal(files.get(archive.path), archive.text);
});

test('rejects stale previews with additional edits, removed links, or different after text', () => {
  assert.equal(sameVaultChange(merge, structuredClone(merge)), true);
  assert.equal(sameVaultChange(merge, { ...merge, updates: [] }), false);
  assert.equal(sameVaultChange(merge, { ...merge, updates: [{ ...note, markdown: 'different result' }] }), false);
});

test('replays a file move with link edits and recovers an interrupted move', async () => {
  const { files, vault } = fixture();
  vault.relocationExists = async (path) => files.has(path);
  vault.moveChangeRelocation = async (from, to, _move, text) => {
    assert.equal(files.get(from), text);
    assert.ok(!files.has(to));
    files.set(to, files.get(from));
    files.delete(from);
  };
  const relocation = { from: 'Duplicate.md', to: 'Renamed.md', kind: 'note', paths: ['Duplicate.md'], note: archive.text };
  const change = {
    title: 'Move note', relocation, archives: [],
    updates: [
      { path: note.path, previous: note.previous, markdown: '[[Renamed]]' },
      { path: 'Renamed.md', previous: archive.text, markdown: '# Moved' },
    ],
  };
  await writeVaultChange(vault, change, false);
  assert.equal(files.get('Renamed.md'), '# Moved');
  assert.equal(files.get(note.path), '[[Renamed]]');
  await writeVaultChange(vault, change, true);
  assert.equal(files.get(archive.path), archive.text);
  assert.equal(files.get(note.path), note.previous);

  // A crash after the move but before the moved note's link edit.
  await vault.moveChangeRelocation(relocation.from, relocation.to, relocation, archive.text);
  files.set(note.path, '[[Renamed]]');
  await writeVaultChange(vault, change, true, true);
  assert.equal(files.get(archive.path), archive.text);
  assert.equal(files.has(relocation.to), false);
  assert.equal(files.get(note.path), note.previous);
});

test('merges duplicate content once and retargets Markdown aliases and Canvas file cards', () => {
  const files = ['Old.md', 'Kept.md', 'Other.md', 'Board.canvas'];
  const source = '# Heading\n\nA paragraph.\n';
  const plan = planMerge(files, 'Old.md', source, 'Kept.md', source, 'append', [['Old.md', ['Old alias']]]);
  assert.equal(plan.markdown, source);
  assert.equal(plan.rewrite('[[Old alias#Heading]]', 'Other.md'), '[[Kept#Heading]]');
  const board = '{ "nodes": [{"type":"file", "file":"Old.md", "subpath":"#Heading"}, {"type":"text", "text":"[[Old alias]]"}], "edges": [] }';
  assert.equal(rewriteCanvasLinks(board, 'Board.canvas', plan.rewrite, plan.retarget), board.replace('Old.md', 'Kept.md').replace('Old alias', 'Kept'));
});

test('normalizes compatible property types while retaining comments and rejecting ambiguous values', () => {
  const source = '\ufeff---\r\npriority: "4" # keep\r\n---\r\nNote\r\n';
  assert.equal(convertNoteProperty(source, 'priority', 'number').source, source.replace('"4"', '4'));
  assert.equal(convertNoteProperty(source, 'priority', 'checkbox').conflict, true);
  assert.equal(convertNoteProperty('---\npriority: "9007199254740993"\n---\n', 'priority', 'number').conflict, true);
});

test('repairs the selected broken link while preserving valid links, labels, code, and Canvas layout', () => {
  const broken = { path: 'Outside.md', previous: '[[Gone#Old|Label]]\n`[[Gone#Old]]`\n' };
  const working = { path: 'Local/Note.md', previous: '[[Gone#Old]]' };
  const board = { path: 'Board.canvas', previous: '{"nodes":[{"type":"file", "file":"missing.png", "x":1}],"edges":[]}' };
  const snapshot = { files: ['Outside.md', 'Local/Note.md', 'Local/Gone.md', 'Other/Gone.md', 'Kept.md', 'Board.canvas', 'real.png'],
    notes: [broken, working, { path: 'Local/Gone.md', previous: '# Old' }, { path: 'Other/Gone.md', previous: '# Other' },
      { path: 'Kept.md', previous: '# New heading' }], canvases: [board] };
  assert.deepEqual(brokenProjectLinks(snapshot), [
    { target: '/missing.png', wiki: false, count: 1 }, { target: 'Gone#Old', wiki: true, count: 1 },
  ]);
  assert.deepEqual(repairProjectLinks(snapshot, { target: 'Gone#Old', wiki: true }, 'Kept.md', 'New heading'), [
    { ...broken, markdown: '[[Kept#New%20heading|Label]]\n`[[Gone#Old]]`\n' },
  ]);
  assert.deepEqual(repairProjectLinks(snapshot, { target: '/missing.png', wiki: false }, 'real.png', ''), [
    { ...board, markdown: board.previous.replace('missing.png', 'real.png') },
  ]);
});

test('consolidates only matching file bytes and rewrites Markdown and Canvas references', async () => {
  const entries = ['a.png', 'assets/b.png', 'other.png', 'voice.wav', 'voice.vtt', 'copy.wav'].map((path) => ({ path, kind: 'attachment' }));
  const vault = { attachmentSize: async () => 20, attachmentIdentity: async (path) => path === 'other.png' ? 'different' : 'same' };
  assert.deepEqual(await findAttachmentCopies(vault, entries, new AbortController().signal), [{ size: 20, paths: ['a.png', 'assets/b.png'] }]);
  assert.equal(await verifyAttachmentCopies(vault, entries, 'a.png', ['assets/b.png']), 'same');
  await assert.rejects(verifyAttachmentCopies(vault, entries, 'a.png', ['other.png']), /no longer an eligible identical copy/u);
  const note = { path: 'Guide.md', previous: '![Photo](assets/b.png) and ![[assets/b.png]]' };
  const board = { path: 'Board.canvas', previous: '{"nodes":[{"type":"file","file":"assets/b.png"}],"edges":[]}' };
  assert.deepEqual(retargetProjectAttachments({ files: ['Guide.md', 'Board.canvas', 'assets/b.png', 'a.png'], notes: [note], canvases: [board] },
    new Map([['assets/b.png', 'a.png']])), [
    { ...note, markdown: '![Photo](a.png) and ![[a.png]]' }, { ...board, markdown: board.previous.replace('assets/b.png', 'a.png') },
  ]);
});
