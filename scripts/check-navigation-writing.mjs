import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';
import { compile } from 'svelte/compiler';
import { EditorState } from '@codemirror/state';

const server = await createServer({
  configFile: false,
  plugins: [{ name: 'compile-svelte-for-ssr', transform(source, filename) {
    if (filename.endsWith('.svelte')) return compile(source, { filename, generate: 'server' }).js;
  } }],
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => server.close());

const { bookmarkId, normalizeBookmarks } = await server.ssrLoadModule('/src/lib/bookmarks.ts');
const { noteBlockAt, noteFootnotes, noteFragment } = await server.ssrLoadModule('/src/lib/markdown.ts');
const { linkMention, mentionOccurrences, mentionPattern } = await server.ssrLoadModule('/src/lib/note-links.ts');
const { markdownEditor } = await server.ssrLoadModule('/src/lib/live-editor.ts');
const { listSubtreeEdit } = await server.ssrLoadModule('/src/lib/list-subtree.ts');
const { closeTab, notePane } = await server.ssrLoadModule('/src/lib/note-tabs.ts');
const { normalizeSavedWorkspaces, restoreWorkspace } = await server.ssrLoadModule('/src/lib/saved-workspaces.ts');

test('bookmarks keep legacy entries, block IDs, and vault-scoped groups', () => {
  const legacy = { kind: 'file', path: 'Draft.md', vault: null };
  const group = { kind: 'group', id: 'research', title: 'Research', vault: 'Vault A' };
  const block = { kind: 'block', path: 'Draft.md', block: 'evidence', title: 'Evidence', vault: 'Vault A', group: group.id };
  assert.deepEqual(normalizeBookmarks(JSON.parse(JSON.stringify([legacy, group, block]))), [legacy, group, block]);
  assert.equal(normalizeBookmarks([group, { ...block, vault: 'Vault B' }])[1].group, undefined);
  assert.notEqual(bookmarkId(block), bookmarkId(legacy));
});

test('block bookmarks reuse anchors and can add one to list items and code blocks', () => {
  const source = '# Draft\n\nTwo lines\nof prose. ^existing\n\n- First\n  - Child\n    Continuation\n- Second\n\n```js\nconst x = 1;\n```\n';
  assert.equal(noteBlockAt(source, source.indexOf('prose'), () => 'unused').block, 'existing');
  assert.equal(noteBlockAt(source, source.indexOf('^existing') + '^existing\n'.length, () => 'unused').block, 'existing');
  for (const [value, expected] of [['Second', '- Second'], ['const x', '```js'], ['Child', '- Child']]) {
    const result = noteBlockAt(source, source.indexOf(value), () => 'new-block');
    assert.equal(result?.block, 'new-block');
    const { from, to, insert } = result.change;
    const updated = source.slice(0, from) + insert + source.slice(to);
    assert.equal(noteFragment(updated, '^new-block').from, updated.indexOf(expected));
    assert.equal(noteBlockAt(updated, updated.indexOf(value), () => 'unused').block, 'new-block');
  }
});

test('linking a mention preserves its spelling and rejects changed or already linked text', () => {
  const path = 'Projects/Source.md';
  const target = 'Reference/Atlas #1.md';
  const names = ['Atlas #1', 'Blue Map'];
  const source = 'A blue map, not `Blue Map` or [Blue Map](elsewhere.md).';
  const [mention] = mentionOccurrences(path, source, mentionPattern(names));
  const linked = linkMention(source, mention, target, names);
  assert.equal(linked, 'A [blue map](../Reference/Atlas%20%231.md), not `Blue Map` or [Blue Map](elsewhere.md).');
  assert.equal(linkMention(linked, mention, target, names), undefined);
  assert.equal(linkMention('A changed map.', mention, target, names), undefined);
});

test('footnotes track repeated, inline, missing, and unused entries with source ranges', () => {
  const source = [
    '---', 'title: "[^hidden]"', '---', '',
    '`[^ref]` then [^ref] and **[^REF]**. ^[Inline [text]]. Missing [^missing].', '',
    '[^ref]: A definition.', '    A continuation.', '', '[^unused]: An unused note.', '',
    '```md', '[^code]: Only code.', '```',
  ].join('\r\n');
  const [named, inline, missing, unused] = noteFootnotes(source);
  assert.equal(named.label, 'ref');
  assert.equal(named.references[0].from, source.indexOf('then [') + 5);
  assert.deepEqual(named.references.map(({ from, to }) => source.slice(from, to)), ['[^ref]', '[^REF]']);
  assert.equal(source.slice(named.definition.from, named.definition.to), '[^ref]: A definition.\r\n    A continuation.');
  assert.equal(inline.text, 'Inline [text]');
  assert.equal(missing.definition, undefined);
  assert.equal(unused.references.length, 0);
  assert.equal(noteFootnotes(source).length, 4);
});

function editList(source, word, action) {
  const anchor = source.indexOf(word);
  const state = EditorState.create({ doc: source, selection: { anchor, head: anchor + word.length } });
  const change = listSubtreeEdit(state, markdownEditor.language.parser, action);
  if (!change) return;
  const next = state.update(change).state;
  assert.equal(next.sliceDoc(next.selection.main.from, next.selection.main.to), word);
  return next.doc.toString();
}

test('outliner moves sibling subtrees and retains descendants, spacing, and selected text', () => {
  const source = '- Parent\n  - One\n    - Deep\n\n  - Two\n- Next';
  assert.equal(editList(source, 'One', 'down'), '- Parent\n  - Two\n\n  - One\n    - Deep\n- Next');
  assert.equal(editList(source, 'Two', 'up'), '- Parent\n  - Two\n\n  - One\n    - Deep\n- Next');
  assert.equal(editList(source, 'One', 'up'), undefined);
  assert.equal(editList('```md\n- One\n- Two\n```', 'Two', 'up'), undefined);
});

test('outliner indents under a previous sibling and outdents after the original parent tree', () => {
  assert.equal(editList('10. Parent\n11. Target\n    - Child', 'Target', 'indent'),
    '10. Parent\n    11. Target\n        - Child');
  assert.equal(editList('- Parent\n  - Target\n    - Child\n  - Keep\n- Next', 'Target', 'outdent'),
    '- Parent\n  - Keep\n- Target\n  - Child\n- Next');
  assert.equal(editList('---\n- Target\n---\n', 'Target', 'indent'), undefined);
});

test('a saved tab group restores its stack setting and retains it after the last tab closes', () => {
  const tab = { path: 'Draft.md', pinned: true };
  const pane = notePane([tab], tab.path, 'source', true);
  const [saved] = normalizeSavedWorkspaces([{ name: 'Drafting', vault: null, panes: [pane], focused: 0 }]);
  const [restored] = restoreWorkspace(saved, new Set([tab.path])).panes;
  assert.equal(restored.stacked, true);
  assert.deepEqual(restored.tabs, [tab]);
  assert.equal(closeTab(restored, tab.path).stacked, true);
});
