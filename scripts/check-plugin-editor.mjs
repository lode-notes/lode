import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { EditorState } from '@codemirror/state';
import { CompletionContext } from '@codemirror/autocomplete';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => server.close());
const { editorSuggestionSource, pluginEditorTransaction } = await server.ssrLoadModule('/src/lib/plugin-editor.ts');
const { ManagedPluginView } = await server.ssrLoadModule('/src/lib/plugin-view-lifecycle.ts');
const { portApp, portData, portFrontmatter } = await server.ssrLoadModule('/packages/plugin-sdk/porting.ts');
const { readStructuredFrontmatter, updateStructuredFrontmatter } = await server.ssrLoadModule('/src/lib/frontmatter.ts');

test('v14 frontmatter supports nested values, empty maps, and callback failures', async () => {
  const body = '\ufeff# Note\r\n\r\nText.';
  const path = 'Note.md';
  const file = { path };
  let source = body;
  let writes = 0;
  const process = portFrontmatter({
    readFrontmatter: async () => ({ expected: source, data: readStructuredFrontmatter(source) }),
    updateFrontmatter: async (target, expected, data) => {
      assert.equal(target, path);
      assert.equal(expected, source);
      source = updateStructuredFrontmatter(source, data);
      writes++;
    },
  });
  await process(file, () => {});
  assert.equal(writes, 0);
  await assert.rejects(process(file, (data) => { data.draft = true; throw new Error('Stop'); }), /Stop/);
  assert.equal(writes, 0);
  await process(file, async (data) => { data['😀'] = { labels: [null, false, '☃'], done: true }; });
  assert.deepEqual(readStructuredFrontmatter(source), { '😀': { labels: [null, false, '☃'], done: true } });
  assert.ok(source.startsWith('\ufeff---\r\n'));
  assert.ok(source.endsWith(body.slice(1)));
  await process(file, (data) => { delete data['😀']; });
  assert.deepEqual(readStructuredFrontmatter(source), {});
  assert.throws(() => readStructuredFrontmatter('---\nreview: [\n---\n'), /Fix the YAML/);
  assert.throws(() => readStructuredFrontmatter('---\na: &a 1\nb: *a\n---\n'), /JSON-compatible/);
});

test('plugin transactions use normalized result coordinates and preserve the primary range and direction', () => {
  const state = EditorState.create({
    doc: 'ßeta 😀\nword',
    extensions: [EditorState.allowMultipleSelections.of(true)],
  });
  const spec = pluginEditorTransaction(state, [
    { from: 0, to: 4, insert: 'SSETA' },
    { from: 8, to: 12, insert: 'W\r\nORD' },
  ], {
    ranges: [{ anchor: 5, head: 0 }, { anchor: 8, head: 8 }, { anchor: 9, head: 14 }],
    mainIndex: 2,
  });
  const result = state.update(spec).state;
  assert.equal(result.doc.toString(), 'SSETA 😀\nW\nORD');
  assert.equal(result.selection.mainIndex, 2);
  assert.deepEqual(result.selection.ranges.map(({ anchor, head }) => ({ anchor, head })),
    [{ anchor: 5, head: 0 }, { anchor: 8, head: 8 }, { anchor: 9, head: 14 }]);
});

test('invalid changes and selections never produce a transaction', () => {
  const state = EditorState.create({ doc: 'abc' });
  const changes = [{ from: 1, to: 3, insert: 'x' }];
  assert.throws(() => pluginEditorTransaction(state, changes, { ranges: [{ anchor: 0, head: 3 }], mainIndex: 0 }), /resulting editor text/);
  assert.throws(() => pluginEditorTransaction(state, changes, { ranges: [{ anchor: 0, head: 2 }], mainIndex: 1 }), /main selection index/);
  assert.throws(() => pluginEditorTransaction(state, [...changes, { from: 2, to: 3, insert: '' }]), /nonoverlapping/);
  assert.equal(state.update(pluginEditorTransaction(state, changes)).state.doc.toString(), 'ax');
});

test('trusted suggestions use an explicit replacement range and reject stale or revoked edits', async () => {
  const state = EditorState.create({ doc: '😀\n@review-old', selection: { anchor: 11 } });
  const lifetime = new AbortController();
  const errors = [];
  const source = editorSuggestionSource('Home.md', {
    id: 'review', active: () => !lifetime.signal.aborted, signal: lifetime.signal,
    report: (error) => errors.push(error),
    provide(input) {
      assert.equal(input.lineStart, 3);
      assert.equal(input.cursor, 11);
      return { from: 3, to: 14, items: [{ label: '@review-', insert: 'Review' }] };
    },
  });
  const result = await source(new CompletionContext(state, 11, true));
  assert.ok(result);
  const option = result.options[0];
  const apply = (current) => {
    const view = { state: current, dispatch: (spec) => { view.state = view.state.update(spec).state; } };
    option.apply(view, option, result.from, result.to);
    return view.state;
  };
  const changed = state.update({ changes: { from: 0, insert: 'Edited ' } }).state;
  assert.equal(apply(changed), changed);
  assert.equal(apply(state).doc.toString(), '😀\nReview');
  lifetime.abort();
  assert.equal(apply(state), state);
  assert.deepEqual(errors, []);
});

test('custom view instances retain state across mounts and clean up before closing', async () => {
  let position;
  const events = [];
  const view = new ManagedPluginView('review-1', 'plugin-view:example.review/review/1', {
    title: 'Review',
    create(handle) {
      events.push('create');
      return {
        mount(_root, signal) {
          events.push('mount');
          signal.addEventListener('abort', () => events.push('abort mount'));
          return () => events.push('unmount');
        },
        onChange({ pane, data }) { events.push([pane, data]); },
        onClose() { events.push(['close', handle.signal.aborted]); },
      };
    },
  }, null, { position: () => position }, (error) => assert.fail(error));

  assert.equal(view.sync(), true);
  assert.deepEqual(events, []);
  position = { pane: 0, selected: true, focused: true, visible: true, pinned: false };
  assert.equal(view.sync(), true);
  const first = new AbortController();
  view.mount({}, { signal: first.signal });
  first.abort();
  assert.equal(view.handle.signal.aborted, false);
  view.handle.setState({ path: 'Home.md' });
  position = { ...position, pane: 1 };
  view.sync();
  await Promise.resolve();

  view.mount({}, { signal: new AbortController().signal });
  position = undefined;
  assert.equal(view.sync(), false);
  view.dispose();
  view.dispose();
  assert.deepEqual(events, [
    'create', 'mount', 'abort mount', 'unmount', [1, { path: 'Home.md' }],
    'mount', 'abort mount', 'unmount', ['close', true],
  ]);
});

test('file and workspace adapters keep path values, paging, and pane actions scoped to the hook', async () => {
  const path = 'Notes/Test.md';
  const info = { path, kind: 'note', modifiedAt: 123 };
  const folder = { path: 'Notes', kind: 'folder' };
  const actions = [];
  const app = portApp({
    files: {
      stat: async (path) => [info, folder].find((entry) => entry.path === path) ?? null,
      list: async (...args) => {
        assert.deepEqual(args, ['Notes', 1, 2]);
        return [info];
      },
    },
    notes: {
      page: async (...args) => {
        assert.deepEqual(args, [10, 2]);
        return [{ path, title: 'Test' }];
      },
    },
    workspace: {
      getContext: async () => ({ activeNote: path, targetNote: null }),
      layout: async () => ({ focusedPane: 0, panes: [{ active: path, tabs: [] }] }),
      apply: async (action) => actions.push(action),
    },
  });
  assert.equal((await app.vault.getMarkdownFiles(10, 2))[0].title, 'Test');
  const [file] = await app.vault.listChildren('Notes', 1, 2);
  assert.deepEqual(file, { ...info, name: 'Test.md', basename: 'Test', extension: 'md', parent: 'Notes' });
  assert.equal((await app.vault.getFolderByPath('Notes')).kind, 'folder');
  assert.equal(await app.vault.getFileByPath('Notes'), null);
  assert.equal(await app.vault.getAbstractFileByPath('Missing.md'), null);
  await assert.rejects(() => app.vault.getFileByPath('../Outside.md'), /relative to the project/);
  assert.equal(await app.workspace.getTargetFile(), null);
  const leaf = await app.workspace.getLeaf();
  await leaf.openFile(await app.workspace.getActiveFile());
  await leaf.focus();
  assert.deepEqual(actions, [{ type: 'open', pane: 0, path }, { type: 'focus', pane: 0 }]);
});

test('port data stores and retrieves JSON from project storage', async () => {
  const values = new Map();
  const data = portData({
    get: async (key) => values.get(key) ?? null,
    set: async (key, value) => values.set(key, value),
  });
  assert.equal(await data.loadData(), null);
  await data.saveData({ enabled: true });
  assert.equal(values.get('data'), '{"enabled":true}');
  assert.deepEqual(await data.loadData(), { enabled: true });
});
