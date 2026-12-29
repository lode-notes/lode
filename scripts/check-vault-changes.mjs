import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, plugins: [svelte()], optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null } });
after(() => server.close());
const { writeVaultChange, sameVaultChange } = await server.ssrLoadModule('/src/lib/vault-change.ts');
const { insertNoteSelection, moveNoteSelection, planExtraction, planListExtraction, planMerge } = await server.ssrLoadModule('/src/lib/note-composition.ts');
const { writeNoteComposition } = await server.ssrLoadModule('/src/lib/note-composition-write.ts');
const { selectedNoteListItems } = await server.ssrLoadModule('/src/lib/markdown.ts');
const { noteFragment } = await server.ssrLoadModule('/src/lib/markdown.ts');
const { LinkResolver } = await server.ssrLoadModule('/src/lib/paths.ts');
const { noteLinkRewriter } = await server.ssrLoadModule('/src/lib/note-relocation.ts');
const { missingWikiNote, wikiSuggestions } = await server.ssrLoadModule('/src/lib/wiki-completion.ts');
const { rewriteCanvasLinks, brokenProjectLinks, inspectProjectLinks, repairProjectLinks, retargetProjectAttachments } = await server.ssrLoadModule('/src/lib/vault-change-links.ts');
const { convertNoteProperty, frontmatter, noteCover, noteProperties, setNoteProperty, writeNoteCover } = await server.ssrLoadModule('/src/lib/frontmatter.ts');
const { consolidatableAttachments, findAttachmentCopies, verifyAttachmentCopies } = await server.ssrLoadModule('/src/lib/vault-change-attachments.ts');

const note = { path: 'Index.md', previous: '[[Duplicate]]', markdown: '[[Kept]]' };
const archive = { path: 'Duplicate.md', text: '# Duplicate', stored: 'Lode Trash/id/Duplicate.md' };
const merge = { title: 'Merge notes', updates: [note], archives: [archive] };

test('note covers preserve the note and count as attachment references when files move', () => {
  const path = 'Notes/Index.md';
  const image = 'Images/Old #1.jpg';
  const moved = 'Cover.jpg';
  const cover = { image: '/Images/Old%20%231.jpg', x: 0, y: 75 };
  const source = '\ufeff---\r\nstatus: Draft # keep\r\n---\r\n\r\n# Note\r\n';
  const previous = writeNoteCover(source, cover);
  assert.equal(noteCover(frontmatter(previous).text).x, 0);
  assert.match(previous, /status: Draft # keep\r\n/);
  assert.ok(previous.startsWith('\ufeff---\r\n') && previous.endsWith('\r\n# Note\r\n'));
  assert.ok(inspectProjectLinks({ files: [path, image], notes: [{ path, previous }], canvases: [] }).referenced.has(image));
  const before = new LinkResolver([path, image]);
  const after = new LinkResolver([path, moved]);
  const rewritten = noteLinkRewriter(before, after, new Map([[image, moved]]))(previous, path);
  assert.equal(rewritten, previous.replace(cover.image, '"/Cover.jpg"'));
  assert.equal(writeNoteCover(rewritten, null), source);
  assert.ok(writeNoteCover('Plain note', cover).endsWith('---\n\nPlain note'));
});

test('prepending a merge preserves the destination frontmatter and both heading targets', () => {
  const source = 'Source.md';
  const destination = 'Destination.md';
  const merged = planMerge([source, destination], source, '# Review\n\nIncoming', destination,
    '---\nstatus: Active\n---\n\n# Review\n\nOriginal', 'prepend');
  assert.equal(noteProperties(merged.markdown).fields[0]?.data, 'Active');
  assert.ok(merged.markdown.indexOf('Incoming') < merged.markdown.indexOf('Original'));
  const incoming = merged.retarget(source, '#Review');
  assert.equal(incoming?.path, destination);
  const incomingJump = noteFragment(merged.markdown, decodeURIComponent(incoming.fragment.slice(1)));
  const originalJump = noteFragment(merged.markdown, 'Review');
  assert.equal(incomingJump?.from, merged.markdown.indexOf('# Review (2)'));
  assert.equal(originalJump?.from, merged.markdown.lastIndexOf('# Review'));
});

test('resolves and suggests the shortest unique wiki suffix without changing relative Markdown links', async () => {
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

  const context = { from, notes: paths.slice(0, 3).map((path) => ({ path })), resolver, aliases: new Map(), headings: () => [], canCreate: true };
  assert.equal((await wikiSuggestions('Planning/Roadmap', context))[0].target, 'Planning/Roadmap|Roadmap');
  assert.equal((await wikiSuggestions('Planning/Roadmap', { ...context, pathStyle: 'project' }))[0].target, 'Archive/Planning/Roadmap|Roadmap');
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

test('retargets heading paths, duplicate slugs, and block IDs when merging notes', () => {
  const files = ['Old.md', 'Kept.md', 'Other.md'];
  const source = '# Old group\n\n## Detail\n\nFirst ^same\n\n## Detail\n\n- Second ^item\n';
  const retained = '# Kept group\n\n## Detail\n\nKept ^same\n\n- Kept item ^item\n';
  for (const placement of ['prepend', 'append']) {
    const plan = planMerge(files, 'Old.md', source, 'Kept.md', retained, placement);
    const paths = [['#Old%20group%23Detail', 'First'], ['#detail-1', '- Second'], ['#^same', 'First'], ['#^item', '- Second']];
    for (const [fragment, content] of paths) {
      const next = plan.retarget('Old.md', fragment);
      assert.equal(next.path, 'Kept.md');
      const jump = noteFragment(plan.markdown, decodeURIComponent(next.fragment.slice(1)));
      assert.ok(jump);
      const text = plan.markdown.slice(jump.from);
      assert.ok((fragment.startsWith('#^') ? text : text.split('\n\n')[1]).startsWith(content));
    }
    assert.match(plan.rewrite('[[Old#^same]] [Second](Old.md#detail-1) [[Kept#^same]]', 'Other.md'),
      /\[\[Kept#\^same-2\]\] \[Second\]\(Kept\.md#detail-3\) \[\[Kept#\^same\]\]/);
  }
});

test('links follow moved and extracted headings and blocks while retained anchors still resolve', () => {
  const files = ['Origin.md', 'Target.md', 'Index.md'];
  const source = '# Same\n\nFirst\n\n# Same\n\nSecond ^id\n\n[[#Same]] [[#Same-1]]';
  const range = { from: source.indexOf('# Same', 1), to: source.indexOf('\n\n[[#Same]]') };
  const retained = '# Same\n\nKept ^id';
  const move = moveNoteSelection(new LinkResolver(files), 'Origin.md', source, range, 'Target.md', retained, false);
  assert.equal(move.rewrite('[[Origin#Same]] [[Origin#Same-1]] [Block](Origin.md#%5Eid)', 'Index.md'),
    '[[Origin#Same]] [[Target#Same-1]] [Block](Target.md#^id-2)');
  assert.match(move.markdown, /Second \^id-2/);
  assert.match(move.rewrite(source, 'Origin.md'), /\[\[#Same\]\] \[\[Target#Same-1\]\]/);

  const extract = planExtraction(files, 'Origin.md', source, range, 'Extract.md');
  assert.equal(extract.rewrite('[[Origin#Same-1]] ![[Origin#^id]]', 'Index.md'), '[[Extract#same]] ![[Extract#^id]]');
});

test('list extraction preserves numbering, task status, child content, and links without overwriting notes', () => {
  const origin = 'Notes/Outline.md';
  const source = '# Outline\n\n3. [x] **Topic** ^topic\n   - Child ^child\n4. Topic\n5. Keep\n\n';
  const entries = [origin, 'Notes/topic.md', 'Index.md'].map((path) => ({ path, kind: 'note' }));
  const plan = planListExtraction(entries, origin, source, { from: source.indexOf('3.'), to: source.indexOf('5.') });
  assert.deepEqual(plan.destinations, [
    { path: 'Notes/Topic (2).md', markdown: '**Topic** ^topic\n- Child ^child' },
    { path: 'Notes/Topic (3).md', markdown: 'Topic' },
  ]);
  assert.equal(plan.rewrite(source, origin), '# Outline\n\n3. [x] [[Topic (2)]]\n4. [[Topic (3)]]\n5. Keep\n\n');
  assert.equal(plan.rewrite('[[Outline#^topic]] [[Outline#^child]]', 'Index.md'),
    '[[Topic (2)#^topic]] [[Topic (2)#^child]]');
});

test('list extraction requires complete siblings and keeps nested list indentation', () => {
  const source = '- Parent\n  - First\n  - Second\n- Other';
  const from = source.indexOf('  - First');
  const to = source.indexOf('- Other');
  const origin = 'Outline.md';
  const plan = planListExtraction([{ path: origin, kind: 'note' }], origin, source, { from, to });
  assert.equal(plan.rewrite(source, origin), '- Parent\n  - [[First]]\n  - [[Second]]\n- Other');
  assert.equal(selectedNoteListItems(source, { from, to: source.length }), undefined);
  assert.equal(selectedNoteListItems(source, { from, to: to - 3 }), undefined);
  assert.equal(selectedNoteListItems('```\n- Code\n```', { from: 4, to: 10 }), undefined);
});

test('a failed batch creation rolls back new notes before changing the outline', async () => {
  const files = new Map([['Outline.md', '- First\n- Second']]);
  const originals = new Map(files);
  const vault = {
    create: async (path, markdown) => {
      if (path === 'Second.md') throw new Error('File already exists');
      files.set(path, markdown);
    },
    readNote: async (path) => files.get(path),
    save: async (path, previous, markdown) => {
      assert.equal(files.get(path), previous);
      files.set(path, markdown);
    },
    trashNote: async (path, previous) => {
      assert.equal(files.get(path), previous);
      files.delete(path);
    },
  };
  const destinations = [{ path: 'First.md', markdown: 'First' }, { path: 'Second.md', markdown: 'Second' }];
  const updates = [{ path: 'Outline.md', previous: files.get('Outline.md'), markdown: '- [[First]]\n- [[Second]]' }];
  await assert.rejects(writeNoteComposition(vault, { destinations, updates, originals, create: true }, async () => {}),
    /File already exists/);
  assert.deepEqual(files, originals);
});

test('normalizes compatible property types while retaining comments and rejecting ambiguous values', () => {
  const source = '\ufeff---\r\npriority: "4" # keep\r\n---\r\nNote\r\n';
  assert.equal(convertNoteProperty(source, 'priority', 'number').source, source.replace('"4"', '4'));
  assert.equal(convertNoteProperty(source, 'priority', 'checkbox').conflict, true);
  assert.equal(convertNoteProperty('---\npriority: "9007199254740993"\n---\n', 'priority', 'number').conflict, true);
});

test('property edits and conversions reject precision loss and preserve existing numeric spelling', () => {
  const property = (input) => ({ type: 'number', input });
  for (const input of ['9007199254740993', '1.0000000000000001', '1e-400']) {
    const source = `---\nprice: "${input}"\n---\n`;
    assert.throws(() => setNoteProperty('', 'price', property(input)), /lose precision/);
    assert.throws(() => setNoteProperty(source, 'price', property(input), true), /lose precision/);
    assert.equal(convertNoteProperty(source, 'price', 'number').conflict, true);
    const existing = source.replaceAll('"', '');
    assert.equal(noteProperties(existing).fields[0].value.input, input);
    assert.equal(setNoteProperty(existing, 'price', property(input), true), existing);
    assert.equal(convertNoteProperty(existing, 'price', 'text').source, source);
  }
  assert.match(setNoteProperty('', 'price', property(' +001.250e-2 ')), /0\.0125/);
  assert.match(setNoteProperty('', 'price', property('9007199254740991')), /9007199254740991/);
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

test('project health skips cross-project links and still reports missing local notes', () => {
  const files = ['Source.md'];
  const notes = [{ path: files[0], previous: '[[Field notes::/Guide%20book.md#Setup|Guide]]\n\n[[Missing]]' }];
  assert.deepEqual(brokenProjectLinks({ files, notes, canvases: [] }), [{ target: 'Missing', wiki: true, count: 1 }]);
});

test('consolidation protects recordings with canonically equivalent transcript names', () => {
  const entries = ['Audio/Café.MP4', 'audio/Cafe\u0301.mp4.vtt', 'Audio/Plain.mp4']
    .map((path) => ({ path, kind: 'attachment' }));
  assert.deepEqual(consolidatableAttachments(entries), ['Audio/Plain.mp4']);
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
