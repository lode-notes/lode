import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer, transformWithEsbuild } from 'vite';
import { compile, compileModule } from 'svelte/compiler';
import { EditorState } from '@codemirror/state';

const server = await createServer({
  configFile: false,
  plugins: [{ name: 'compile-svelte-for-ssr', async transform(source, filename) {
    if (filename.endsWith('.svelte')) return compile(source, { filename, generate: 'server' }).js;
    if (filename.endsWith('.svelte.ts')) {
      const { code } = await transformWithEsbuild(source, filename);
      return compileModule(code, { filename, generate: 'server' }).js;
    }
  } }],
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => server.close());

const { bookmarkId, importObsidianBookmarks, normalizeBookmarks } = await server.ssrLoadModule('/src/lib/bookmarks.ts');
const { analyzeNote, findHeading, focusedMarkdownBlock, noteBlockAt, noteFootnotes, noteFragment, noteOutline, prepareMarkdownNote, renderMarkdownMarkup, replaceEmbeddedBlock, wikiSyntax } = await server.ssrLoadModule('/src/lib/markdown.ts');
const { outlinePattern, orderedListLabel, parseOrderedListPattern } = await server.ssrLoadModule('/src/lib/ordered-list-style.ts');
const { linkMention, mentionOccurrences, mentionPattern } = await server.ssrLoadModule('/src/lib/note-links.ts');
const { automaticFootnotes, markdownEditor } = await server.ssrLoadModule('/src/lib/live-editor.ts');
const { renameTagBranches, tagRename } = await server.ssrLoadModule('/src/lib/note-tag-rename.ts');
const { moveTagColors, planTagMoves } = await server.ssrLoadModule('/src/lib/tag-browser.ts');
const { noteMetadata } = await server.ssrLoadModule('/src/lib/markdown.ts');
const { editTableCells, editVisibleRows, editTableAxis, insertTable, navigateTable, planTablePaste, readClipboardGrid, resizeTable, runTableCommand, tableAt } = await server.ssrLoadModule('/src/lib/markdown-tables.ts');
const { insertMarkdownAction, markdownActions } = await server.ssrLoadModule('/src/lib/editor-commands.ts');
const { listNewline, listSelection, listSubtreeEdit } = await server.ssrLoadModule('/src/lib/list-subtree.ts');
const { closeTab, cycleTab, notePane, openTab, openTabInPanes, pinTab, stepTab, toggleRecentTab, transferTab } = await server.ssrLoadModule('/src/lib/note-tabs.ts');
const { normalizeSavedWorkspaces, restoreWorkspace } = await server.ssrLoadModule('/src/lib/saved-workspaces.ts');
const { expandTemplate, folderTemplatePath, renderTemplate, templateFields } = await server.ssrLoadModule('/src/lib/templates.ts');
const { addNewNoteFrontmatter, normalizeNewNoteFrontmatter } = await server.ssrLoadModule('/src/lib/new-note-frontmatter.ts');
const { noteProperties, setNoteProperty } = await server.ssrLoadModule('/src/lib/frontmatter.ts');
const { countWords, sectionWordCounts, selectionCounts, writingMetrics } = await server.ssrLoadModule('/src/lib/writing-metrics.ts');
const { charactersChanged } = await server.ssrLoadModule('/src/lib/backup-settings.ts');
const { normalizeLayout } = await server.ssrLoadModule('/src/lib/layout.ts');
const { attachmentInput, attachmentName, transferAttachments } = await server.ssrLoadModule('/src/lib/attachments.ts');
const { DesktopVault, imageType } = await server.ssrLoadModule('/src/lib/vault.ts');
const { indexFolderNotes, missingFolderNotePaths } = await server.ssrLoadModule('/src/lib/vault-organization.ts');
const { calculateTableFormulas, registerTableFormula, summarizeTableValues } = await server.ssrLoadModule('/src/lib/markdown-table-formulas.ts');
const { formulaChange } = await server.ssrLoadModule('/src/lib/markdown-tables.ts');
const { LinkResolver, linkFragment, newNotePath } = await server.ssrLoadModule('/src/lib/paths.ts');
const { missingWikiNote, wikiSuggestions } = await server.ssrLoadModule('/src/lib/wiki-completion.ts');
const { clipboardTextTable, pasteLink, selectionTable } = await server.ssrLoadModule('/src/lib/paste-text.ts');
const { clipboardTableGrid, preparePaste, readClipboard, transferClipboard, writeTableCells, formatTableCells } = await server.ssrLoadModule('/src/lib/paste.ts');
const { pdfMarkdown, pdfOcrMarkdown } = await server.ssrLoadModule('/src/lib/pdf-markdown.ts');
const { pdfHighlightMarkdown } = await server.ssrLoadModule('/src/lib/pdf-highlight.ts');
const { markdownFileLink } = await server.ssrLoadModule('/src/lib/markdown-file-link.ts');
const { moveSection } = await server.ssrLoadModule('/src/lib/outline.ts');
const { rankPaletteEntries } = await server.ssrLoadModule('/src/lib/commands.ts');
const { findPattern, projectPathFilter, replaceProjectText, textMatchContext, textMatches } = await server.ssrLoadModule('/src/lib/find-replace.ts');
const { footnoteDestination } = await server.ssrLoadModule('/src/lib/note-insertions.ts');
const { withMarkdownSyntax } = await server.ssrLoadModule('/src/lib/plugin-markdown.ts');

test('project replacement matches multiline text across disk line endings', () => {
  const options = { text: 'one\ntwo', matchCase: false, wholeWord: true };
  for (const ending of ['\n', '\r\n', '\r']) {
    const source = `\ufeffbefore${ending}ONE${ending}two${ending}after`;
    assert.equal([...textMatches(source.slice(1).replace(/\r\n?/g, '\n'), options)].length, 1);
    assert.equal(replaceProjectText(source, options, '$&\nnew'), `\ufeffbefore${ending}$&${ending}new${ending}after`);
  }
  const mixed = '\ufeffbefore\none\r\ntwo\rafter';
  assert.equal(replaceProjectText(mixed, options, 'one\ntwo'), mixed);
  assert.equal(replaceProjectText(mixed, options, 'new'), '\ufeffbefore\nnew\rafter');
  assert.equal(replaceProjectText('one\r\ntwo', { ...options, text: 'one\n\ntwo' }, 'new'), 'one\r\ntwo');
});

test('regex project replacement expands captures and preserves untouched disk text', () => {
  const options = { text: '^(?<word>item)(?: (\\d+))?$', matchCase: false, wholeWord: false, regex: true };
  const template = '$<word> [${2}/$2] $$ $&';
  assert.equal(replaceProjectText('\ufeffheader\nItem 12\r\nITEM\rtail', options, template),
    '\ufeffheader\nItem [12/12] $ Item 12\r\nITEM [/] $ ITEM\rtail');
  assert.equal(replaceProjectText('\ufeffone\r\ntwo\n😀', { ...options, text: '^' }, '> '), '\ufeff> one\r\n> two\n> 😀');
  assert.equal(replaceProjectText('\ufeffone\r\ntwo', { ...options, text: '(one\\ntwo)' }, '$1'), '\ufeffone\r\ntwo');
  const words = { ...options, text: 'cat|dog', wholeWord: true };
  assert.deepEqual([...textMatches('cats dogma Cat dog', words, '$&')].map(({ insert }) => insert), ['Cat', 'dog']);
  assert.throws(() => findPattern({ ...words, text: ')(' }), SyntaxError);
});

test('project replacement globs use project paths, with exclusions taking precedence', () => {
  const paths = ['Draft.md', 'Notes/A.md', 'Notes/Next/B.md', 'Notes/Archive/C.md', 'Notes/AB.md', 'Draft.txt'];
  assert.deepEqual(paths.filter(projectPathFilter('*.md, Notes/**/?.md', '**/Archive/**')), paths.slice(0, 3));
  assert.deepEqual(paths.filter(projectPathFilter('', 'Notes/**')), ['Draft.md', 'Draft.txt']);
  assert.deepEqual(paths.filter(projectPathFilter('**/*.md', '')), paths.slice(0, 5));
});

test('project replacement previews preserve complete Unicode characters', () => {
  const prefix = '😀' + 'x'.repeat(71);
  const hit = 'a'.repeat(159) + '😀end';
  const suffix = 'y'.repeat(71) + '😀';
  const context = textMatchContext(prefix + hit + suffix, { from: prefix.length, to: prefix.length + hit.length });
  assert.equal(context.before, '…' + 'x'.repeat(71));
  assert.equal(context.text, 'a'.repeat(159) + '…');
  assert.equal(context.after, 'y'.repeat(71) + '…');
});

test('footnote navigation prefers the reference under a shared cursor boundary', () => {
  const source = 'Text[^one][^two]\n\n[^one]: First\n[^two]: Second';
  const [first, second] = noteFootnotes(source);
  assert.equal(first.references[0].to, second.references[0].from);
  assert.deepEqual(footnoteDestination([first, second], second.references[0].from), second.definition);
  assert.deepEqual(footnoteDestination([first, second], second.references[0].to), second.definition);
});

test('typing a footnote creates one definition and deleting the last reference removes it', () => {
  let state = EditorState.create({ doc: 'Text [^Survey', extensions: automaticFootnotes(() => 'document', () => true) });
  const type = (from, insert) => {
    state = state.update({ changes: { from, insert }, selection: { anchor: from + insert.length }, userEvent: 'input.type' }).state;
  };
  const remove = ({ from, to }) => {
    state = state.update({ changes: { from, to }, userEvent: 'delete.selection' }).state;
  };
  type(state.doc.length, ']');
  assert.equal(state.doc.toString(), 'Text [^Survey]\n\n[^Survey]: \n');
  assert.equal(state.selection.main.head, 'Text [^Survey]'.length);
  type(state.doc.line(3).to, 'A source');
  type(state.doc.line(1).to, ' and [^survey]');
  let [note] = noteFootnotes(state.doc.toString());
  assert.equal(note.references.length, 2);
  remove(note.references[0]);
  [note] = noteFootnotes(state.doc.toString());
  assert.equal(note.text, 'A source');
  remove(note.references[0]);
  assert.deepEqual(noteFootnotes(state.doc.toString()), []);
});

test('new footnotes respect section boundaries and ignore code and escaped references', () => {
  const text = '# First\n\n## Detail\n\nText\n\n## Another\n\n# Last\n';
  for (const [placement, following] of [['document', ''], ['h1', '# Last\n'], ['heading', '## Another\n\n# Last\n']]) {
    const state = EditorState.create({ doc: text, extensions: automaticFootnotes(() => placement, () => true) });
    const next = state.update({ changes: { from: text.indexOf('Text') + 4, insert: '[^1]' }, userEvent: 'input.type' }).newDoc.toString();
    assert.ok(next.endsWith(`[^1]: \n${following ? '\n' + following : ''}`), placement);
  }
  for (const source of ['`[^code]`', '\\[^escaped]', '```md\n[^code]\n```']) {
    const state = EditorState.create({ extensions: automaticFootnotes(() => 'document', () => true) });
    assert.equal(state.update({ changes: { from: 0, insert: source }, userEvent: 'input.type' }).newDoc.toString(), source);
  }
});

test('a typed definition replaces the unused footnote placeholder', () => {
  const state = EditorState.create({ doc: '[^Source', extensions: automaticFootnotes(() => 'document', () => true) });
  const completed = state.update({ changes: { from: state.doc.length, insert: ']' }, userEvent: 'input.type' }).state;
  const defined = completed.update({ changes: { from: '[^Source]'.length, insert: ': The citation' }, userEvent: 'input.type' }).newDoc.toString();
  assert.equal(defined.match(/\[\^Source\]:/g)?.length, 1);
  assert.equal(noteFootnotes(defined)[0]?.text, 'The citation');
});

test('the formatting toolbar defaults to shown and preserves saved visibility choices', () => {
  assert.equal(normalizeLayout(null).formattingToolbar, 'shown');
  assert.equal(normalizeLayout({}).formattingToolbar, 'shown');
  assert.equal(normalizeLayout({ formattingToolbar: 'auto' }).formattingToolbar, 'auto');
  assert.equal(normalizeLayout({ formattingToolbar: true }).formattingToolbar, 'shown');
  assert.equal(normalizeLayout({ formattingToolbar: false }).formattingToolbar, 'hidden');
});

test('saving edited notes preserves CR-only line endings and the BOM', async () => {
  const { editorText, diskText } = await server.ssrLoadModule('/src/lib/workspace.svelte.ts');
  for (const ending of ['\n', '\r\n', '\r']) {
    const original = `\ufeffFirst${ending}Second${ending}`;
    const updated = editorText(original).replace('Second', 'Revised') + 'Third\n';
    assert.equal(diskText(updated, original), `\ufeffFirst${ending}Revised${ending}Third${ending}`);
  }
});

test('folder completion keeps project paths distinct from note and cross-project links', async () => {
  const { folderLinkTarget } = await server.ssrLoadModule('/src/lib/paths.ts');
  const path = 'Archive/Plans #2';
  const entries = [{path, kind:'folder'}, {path:'Plans.md', kind:'note'}];
  const results = await wikiSuggestions('folder:plan', {from:'Home.md', entries, notes:[], canCreate:true});
  assert.equal(results.length, 1);
  const [target, label] = results[0].target.split('|');
  assert.equal(label, 'Plans #2');
  assert.equal(folderLinkTarget({target,wiki:true}), path);
  assert.equal(folderLinkTarget({target:'Folder::Home',wiki:true}), undefined);
  assert.deepEqual(noteMetadata(`[[${results[0].target}]]`).links, []);
});

test('date mentions use local calendar days and leave email, invalid dates and code alone', async () => {
  const { dateMention } = await server.ssrLoadModule('/src/lib/local-date.ts');
  const now = new Date(2027, 0, 1, 23, 30);
  assert.equal(dateMention('@next Friday', '', now).date.getDate(), 8);
  assert.equal(dateMention('@yesterday', '', now).date.getFullYear(), 2026);
  assert.equal(dateMention('@29th February 2027'), undefined);
  const html = renderMarkdownMarkup('Meet @next Friday, @tomorrow or @1st January 2028. `@today` x@tomorrow.org @31st April');
  assert.equal(html.match(/class="date-mention"/g)?.length, 3);
  assert.match(html, /datetime="2028-01-01"/);
});

test('rendered contents follow current headings, including duplicates, without interpreting fenced markers', () => {
  const toc = '<!-- lode:toc -->\n\n- [Old](#old)\n\n<!-- /lode:toc -->';
  const html = renderMarkdownMarkup(`${toc}\n\n# New\n\n### New\n\n\`\`\`\n# Hidden\n\`\`\``);
  assert.match(html, /<nav class="note-contents">.*data-target="#new".*data-target="#new-1".*<\/nav>/);
  assert.doesNotMatch(html, /#old|#hidden/);
  assert.doesNotMatch(renderMarkdownMarkup(`\`\`\`\n${toc}\n\`\`\`\n# Title`), /<nav/);
  assert.doesNotMatch(renderMarkdownMarkup(toc), /#old/);
});

test('a UTF-8 BOM before a heading stays out of rendered Markdown and metadata', () => {
  const source = '\uFEFF# Heading\n\nBody';
  assert.match(renderMarkdownMarkup(source), /^<h1\b[^>]*>Heading<\/h1>/);
  assert.deepEqual(noteMetadata(source).headings, ['Heading']);
  assert.equal(analyzeNote(source).outline[0].from, 1);
});

test('bounded note reads close the handle and stop at the first byte over the limit', async () => {
  const vault = new DesktopVault('/Projects/Fixture');
  const source = '\ufeff# Café\r\n';
  const bytes = new TextEncoder().encode(source);
  const controller = new AbortController();
  let limit = 4;
  let offset = 0;
  let closes = 0;
  const priorWindow = globalThis.window;
  globalThis.window = { __TAURI_INTERNALS__: {
    invoke: async (command, args) => {
      switch (command) {
        case 'plugin:path|join': return args.paths.join('/');
        case 'plugin:fs|open':
          assert.equal(args.options.read, true);
          offset = 0;
          return 1;
        case 'plugin:fs|fstat': return { isFile: true, size: 1 };
        case 'plugin:fs|read': {
          // The note grew after stat, and reads can return fewer bytes than requested.
          assert.ok(offset + args.len <= limit + 1);
          const chunk = bytes.subarray(offset, offset + Math.min(args.len, 2));
          offset += chunk.length;
          const response = new Uint8Array(chunk.length + 8);
          response.set(chunk);
          new DataView(response.buffer).setBigUint64(chunk.length, BigInt(chunk.length));
          return response;
        }
        case 'plugin:resources|close': closes++; return;
        default: assert.fail(`Unexpected command: ${command}`);
      }
    },
  } };
  try {
    assert.equal(await vault.readNoteWithin('Note.md', limit, controller.signal), undefined);
    assert.equal(offset, 5);
    limit = bytes.length;
    assert.equal(await vault.readNoteWithin('Note.md', limit, controller.signal), source);
    assert.equal(closes, 2);
  } finally {
    if (priorWindow === undefined) delete globalThis.window;
    else globalThis.window = priorWindow;
  }
});

test('note analysis maps heading offsets back to CRLF and CR sources', () => {
  for (const ending of ['\r\n', '\r']) {
    const source = ['# First', '', 'Body', '', '## Next'].join(ending);
    assert.deepEqual(analyzeNote(source).outline.map(({ from }) => from), [0, source.indexOf('## Next')]);
  }
});

test('opening a saved workspace keeps tabs in the background of an empty pane', () => {
  const [pane] = openTabInPanes([notePane()], 0, 'Background.md', true);
  const [saved] = normalizeSavedWorkspaces([{ name: 'Example', vault: null, panes: [pane], focused: 0 }]);
  const [restored] = restoreWorkspace(saved, new Set(['Background.md'])).panes;
  assert.equal(restored.active, '');
  assert.deepEqual(restored.tabs, [{ path: 'Background.md', pinned: false }]);
});

test('pane sidebar modes restore independently and survive closing the last tab', () => {
  const first = { ...openTab(notePane(), 'First.md'), sidebars: { left: 'shown', right: 'auto' } };
  const second = { ...notePane(), sidebars: { left: 'invalid', right: 'hidden' } };
  const [saved] = normalizeSavedWorkspaces([{ name: 'Sidebars', vault: null, panes: [first, second], focused: 0 }]);
  const { panes } = restoreWorkspace(saved, new Set(['First.md']));
  assert.deepEqual(panes[0].sidebars, { left: 'shown', right: 'auto' });
  assert.deepEqual(panes[1].sidebars, { right: 'hidden' });
  assert.deepEqual(closeTab(panes[0], 'First.md').sidebars, panes[0].sidebars);
  assert.equal(notePane().sidebars, undefined);
});

test('restoring too many active tabs keeps the focused pane populated', () => {
  const paths = Array.from({ length: 7 }, (_, index) => 'Note ' + index + '.md');
  const panes = paths.map((path) => notePane([{ path, pinned: false }]));
  const paneTree = paths.slice(1).reduce((first, _, index) =>
    ({ direction: 'horizontal', first, second: { pane: index + 1 } }), { pane: 0 });
  const [workspace] = normalizeSavedWorkspaces([{ name: 'Notes', vault: null, panes, focused: 6, paneTree }]);
  const restored = restoreWorkspace(workspace, new Set(paths)).panes;
  assert.equal(restored[6].active, paths[6]);
  assert.equal(restored.reduce((total, pane) => total + pane.tabs.length, 0), 6);
});

test('folder notes accept a unique case or Unicode variant and prefer an exact name', () => {
  const alternate = { path: 'Café/CAFE\u0301.md', kind: 'note' };
  const another = { path: 'Café/café.md', kind: 'note' };
  const exact = { path: 'Café/Café.md', kind: 'note' };
  assert.equal(indexFolderNotes([alternate]).get('Café'), alternate);
  assert.equal(indexFolderNotes([alternate, another]).has('Café'), false);
  assert.equal(indexFolderNotes([alternate, exact, another]).get('Café'), exact);
});

test('missing folder notes use each folder’s name and skip existing Markdown variants', () => {
  const folders = ['', 'Café', 'Café/Nested', 'CAFE', 'Café/Nested/Plan.md', 'Projects', 'projects', 'Unreadable'];
  const entries = [
    ...folders.map((path) => ({ path, kind: 'folder' })),
    { path: 'Café/CAFE\u0301.MD', kind: 'note' },
    { path: 'Projects/Projects.md', kind: 'note' },
    { path: 'Café/Nested/Other.md', kind: 'note' },
    { path: 'Café/Nested.md', kind: 'note' },
  ];
  assert.deepEqual(missingFolderNotePaths(entries, ['Unreadable']), [
    'Café/Nested/Nested.md', 'CAFE/CAFE.md', 'Café/Nested/Plan.md/Plan.md.md', 'projects/projects.md',
  ]);
});

test('tab eviction accounts for recent visits through back and forward navigation', () => {
  const paths = ['A.md', 'B.md', 'C.md', 'D.md', 'E.md', 'F.md'];
  let pane = paths.reduce(openTab, notePane());
  for (let step = 0; step < 5; step++) pane = stepTab(pane, -1);
  pane = stepTab(pane, 1);
  const [opened] = openTabInPanes([pane], 0, 'New.md');
  assert.equal(opened.active, 'New.md');
  assert.deepEqual(opened.tabs.map(({ path }) => path), [...paths.slice(0, -1), 'New.md']);
});

test('opening a file from a pane sidebar only replaces tabs in that pane', () => {
  const other = ['A.md', 'B.md', 'C.md', 'D.md', 'E.md'].reduce(openTab, notePane());
  const current = openTab(notePane(), 'Current.md');
  const panes = [other, current];
  const opened = openTabInPanes(panes, 1, 'New.md', false, 'pane');
  assert.equal(opened[0], other);
  assert.deepEqual(opened[1].tabs, [{ path: 'New.md', pinned: false }]);
  assert.equal(openTabInPanes([other, pinTab(current, 'Current.md')], 1, 'New.md', false, 'pane'), undefined);
});

test('evicting the active tab preserves the navigation branch point', () => {
  const paths = ['A.md', 'B.md', 'C.md', 'D.md', 'E.md', 'F.md'];
  let pane = paths.reduce(openTab, notePane());
  for (const path of paths.slice(1)) pane = pinTab(stepTab(pane, -1), path);
  assert.equal(pane.active, 'A.md');

  const [opened] = openTabInPanes([pane], 0, 'New.md');
  assert.equal(opened.active, 'New.md');
  assert.deepEqual(opened.history, ['New.md']);
  assert.equal(stepTab(opened, -1).active, 'New.md');
});

test('whitespace in a file picker behaves like an empty query', () => {
  const entries = [{ id: 'Example.md', title: 'Example', detail: 'Project root', recency: 2 }];
  assert.deepEqual(rankPaletteEntries(entries, '  '), entries);
});

test('generated Markdown links accept caret-prefixed and multiline labels', () => {
  const link = markdownFileLink('Home.md', 'Note.md', '^Draft\r\n\r\nSecond paragraph');
  assert.match(renderMarkdownMarkup(link), /data-target="Note\.md"[^>]*>\^Draft Second paragraph<\/a>/);
  assert.match(renderMarkdownMarkup(pasteLink('https://example.com', '^Draft')), /data-target="https:\/\/example\.com"[^>]*>\^Draft<\/a>/);
});

test('linking a mention with a pipe preserves its display text', () => {
  const source = 'Draft | Active';
  const names = [source];
  const [mention] = mentionOccurrences('Home.md', source, mentionPattern(names));
  const linked = linkMention(source, mention, 'Draft.md', names);
  assert.match(renderMarkdownMarkup(linked), /data-target="Draft\.md"[^>]*>Draft \| Active<\/a>/);
});

test('nested tasks retain the correct block and checkbox source offsets', () => {
  const source = '- [ ] Parent\n  - [ ] Child ^child\n- [ ] Sibling';
  const from = source.indexOf('- [ ] Child');
  const html = renderMarkdownMarkup(source, { interactiveTasks: true });
  assert.match(html, new RegExp(`<li data-block-offset="${from}"><input[^>]+data-task-offset="${from + 3}"`));
  assert.equal(focusedMarkdownBlock(source, 'child').from, from);
});

test('moving a Setext heading after a paragraph keeps the paragraph and heading intact', () => {
  const source = 'First\n=====\n\nOne\n# Second\n\nTwo';
  const headings = noteOutline(source);
  const change = moveSection(source, headings, headings[0], headings[1], 'after');
  assert.equal(change.insert, '# Second\n\nTwo\n\nFirst\n=====\n\nOne');
  assert.deepEqual(noteOutline(change.insert).map(({ title }) => title), ['Second', 'First']);
});

test('moving outline siblings preserves a Setext heading immediately after the moved range', () => {
  const source = '# Parent\n### First\nParagraph\n### Second\nNext\n---\n';
  const headings = noteOutline(source);
  const change = moveSection(source, headings, headings[2], headings[1], 'before');
  const updated = source.slice(0, change.from) + change.insert + source.slice(change.to);
  assert.deepEqual(noteOutline(updated).map(({ title }) => title), ['Parent', 'Second', 'First', 'Next']);
  assert.match(updated, /Paragraph\n\nNext/);
});

test('tab switching activates the only background tab in an empty pane', () => {
  const [pane] = openTabInPanes([notePane()], 0, 'Background.md', true);
  assert.equal(pane.active, '');
  assert.equal(cycleTab(pane, 1).active, 'Background.md');
  assert.equal(toggleRecentTab(pane).active, 'Background.md');
});

test('moving a tab does not use the destination’s previously closed search location', () => {
  const path = 'Moved.md';
  const pendingLocation = { kind: 'heading', id: 'source' };
  const source = notePane([{ path, pinned: false, pendingLocation }]);
  const target = closeTab(notePane([{ path, pinned: false, pendingLocation: { kind: 'heading', id: 'old' } }]), path);
  assert.deepEqual(transferTab(source, target, path)[1].tabs[0].pendingLocation, pendingLocation);
});

test('wiki heading completion links to each duplicate and punctuated heading', async () => {
  const path = 'Example.md';
  const headings = ['Review', 'Review', 'Notes | follow-up]', '100%20 complete'].map((title) => ({ title, level: 1 }));
  const suggestions = await wikiSuggestions('Example#', { from: path, notes: [{ path }], resolver: new LinkResolver([path]),
    aliases: new Map(), headings: () => headings.map(({ title }) => title), canCreate: false });
  assert.deepEqual(suggestions.map(({ target }) => {
    const link = wikiSyntax.exec(`[[${target}]]`);
    return link?.[0] === `[[${target}]]` ? findHeading(headings, linkFragment(link[2])) : -1;
  }), [0, 1, 2, 3]);
});

test('wiki alias completion inserts a valid link for aliases containing closing brackets', async () => {
  const path = 'Example.md';
  const alias = 'Planning [2026]';
  const suggestions = await wikiSuggestions('planning', { from: 'Other.md', notes: [{ path }], resolver: new LinkResolver([path]),
    aliases: new Map([[path, [alias]]]), headings: () => [], canCreate: false });
  const markdown = `[[${suggestions[0].target}]]`;
  assert.equal(wikiSyntax.exec(markdown)?.[0], markdown);
  assert.equal(suggestions[0].title, alias);
});

test('wiki completion bounds target resolution and finds late matches in a large project', async (t) => {
  const notes = Array.from({ length: 100_000 }, (_, i) => ({ path: `people/Person ${String(i).padStart(6, '0')}.md` }));
  const late = 'teams/Café.md';
  notes.push({ path: late }, { path: 'archive/Café.md' });
  const aliases = new Map([[late, ['Person', 'Operations Team']]]);
  const resolver = new LinkResolver(notes.map(({ path }) => path), aliases);
  const targetResolution = t.mock.method(resolver, 'wikiTarget');
  const context = { from: 'Index.md', notes, resolver, aliases, headings: () => [], canCreate: true };

  const results = await wikiSuggestions('Person', context);
  assert.equal(results.length, 8);
  assert.equal(results[0].target, 'teams/Café|Person');
  assert.equal(results.at(-1).target, 'Person 000006');
  assert.equal(targetResolution.mock.callCount(), 9);

  assert.equal((await wikiSuggestions('people/Person 099999.md', context))[0].target, 'Person 099999');
  assert.equal((await wikiSuggestions('Cafe\u0301', context))[1].target, 'archive/Café|Café');
  assert.equal((await wikiSuggestions('ations Te', context))[0].target, 'teams/Café|Operations Team');
  assert.equal((await wikiSuggestions('Operations Team', { ...context, aliases: new Map() }))[0], undefined);
  assert.equal((await wikiSuggestions('New note', context)).at(-1).create, 'New note.md');
});

test('an interrupted wiki lookup drops its results before scanning the rest of the project', async (t) => {
  const notes = Array.from({ length: 2_000 }, (_, i) => ({ path: `Note ${i}.md` }));
  const resolver = new LinkResolver(notes.map(({ path }) => path));
  const context = { from: 'Index.md', notes, resolver, aliases: new Map(), headings: () => [], canCreate: false };
  let time = 0;
  t.mock.method(performance, 'now', () => time += 10);
  const controller = new AbortController();
  const pending = wikiSuggestions('Note 1999', context, controller.signal);
  controller.abort();
  assert.deepEqual(await pending, []);
  assert.equal((await wikiSuggestions('Note 1999', context))[0].target, 'Note 1999');
});

test('missing relative wiki links offer creation at their resolved project paths', () => {
  const from = 'Projects/Notes/Index.md';
  const notes = [{ path: from }, { path: 'Existing.md' }];
  const paths = notes.map(({ path }) => path);
  const resolver = new LinkResolver(paths);
  for (const [target, expected] of [
    ['./Follow-up', 'Projects/Notes/Follow-up.md'],
    ['../Follow-up', 'Projects/Follow-up.md'],
    ['../../Follow-up', 'Follow-up.md'],
  ]) {
    assert.equal(missingWikiNote(from, target, notes, resolver), expected);
    assert.equal(new LinkResolver([...paths, expected]).resolve(from, { target, wiki: true }), expected);
  }
  assert.equal(missingWikiNote(from, '../../../Follow-up', notes, resolver), undefined);
  assert.equal(missingWikiNote(from, '../../Existing', notes, resolver), undefined);
});

test('wiki completion closes an empty alias as a valid link', async () => {
  const path = 'Example.md';
  const context = { from: path, notes: [{ path }], resolver: new LinkResolver([path]),
    aliases: new Map(), headings: () => ['Overview'], canCreate: true };
  for (const query of ['Example|', 'Example\\|', 'Example#Overview|', 'New note|']) {
    const [suggestion] = await wikiSuggestions(query, context);
    const markdown = `[[${suggestion.target}]]`;
    assert.equal(wikiSyntax.exec(markdown)?.[0], markdown);
  }
});

test('wiki creation never suggests a filename that the typed link cannot resolve', () => {
  const from = 'Index.md';
  const notes = [{ path: from }];
  const resolver = new LinkResolver([from]);
  for (const target of ['Folder/ Next', 'Next .md']) {
    assert.equal(missingWikiNote(from, target, notes, resolver), undefined);
  }
  assert.equal(missingWikiNote(from, 'Folder/Next.MD', notes, resolver), 'Folder/Next.md');
});

test('pasted spreadsheet cells preserve comment, highlight, and math punctuation', () => {
  const table = clipboardTextTable('Comment\tHighlight\tMath\n%%visible%%\t==text==\t$x$');
  const html = renderMarkdownMarkup(table);
  assert.match(html, /<td>%%visible%%<\/td>/);
  assert.match(html, /<td>==text==<\/td>/);
  assert.match(html, /<td>\$x\$<\/td>/);
});

test('Paste as table accepts CSV cells containing tabs', () => {
  for (const cell of ['left\tright', '"left\tright"']) {
    assert.equal(clipboardTextTable(`Name,Value\nExample,${cell}`, true),
      '| Name | Value |\n| --- | --- |\n| Example | left\tright |');
  }
});

test('Paste as table reads a BOM before a quoted CSV field', () => {
  assert.equal(clipboardTextTable('\uFEFF"Last, First",Role\r\n"Ng, Taylor",Writer', true),
    '| Last, First | Role |\n| --- | --- |\n| Ng, Taylor | Writer |');
});

test('table clipboard skips gaps but clears selected blanks, including via HTML fallback', () => {
  const source = '| A | B | C |\n| --- | --- | --- |\n| first | keep | last |';
  const state = tableEditor(source, source.indexOf('first'));
  const data = new Map();
  const clipboard = { setData: (key, value) => data.set(key, value), getData: key => data.get(key) ?? '', files: [], items: [] };
  writeTableCells(clipboard, [['new', null, '']]);
  for (const key of ['unused', 'application/x-lode-table-cells']) {
    data.delete(key);
    const plan = planTablePaste(state, tableAt(state), clipboardTableGrid(transferClipboard(clipboard)));
    assert.equal(plan.overwritten, 2);
    assert.deepEqual(tableAt(state.update(plan.change).state).rows[1].cells.map(cell => cell.value), ['new', 'keep', '']);
  }
  const range = { top: 1, bottom: 1, left: 0, right: 2 };
  assert.equal(planTablePaste(state, tableAt(state), [['x']], 1, 0, range).overwritten, 3);
  assert.equal(formatTableCells([['a,b', '"']], 'CSV'), '"a,b",""""');
  assert.equal(formatTableCells([['<b>']], 'HTML'), '<table><tr><td>&lt;b&gt;</td></tr></table>');
});

test('pasting a blank spreadsheet range clears every cell in the range', () => {
  const source = '| A | B |\n| --- | --- |\n| first | second |\n| third | fourth |';
  const state = tableEditor(source, source.indexOf('first'));
  const grid = clipboardTableGrid({ html: '', text: '\t\r\n\t\r\n', files: [] });
  assert.deepEqual(grid, [['', ''], ['', '']]);
  const plan = planTablePaste(state, tableAt(state), grid);
  assert.equal(plan.overwritten, 4);
  assert.deepEqual(tableAt(state.update(plan.change).state).rows.slice(1).map(({ cells }) =>
    cells.map(({ value }) => value)), grid);
});

test('Paste as table preserves an existing Markdown table and its alignment', () => {
  const text = '| Label | Value |\n| :--- | ---: |\n| **Name** | 12 |';
  assert.deepEqual(preparePaste('table', { html: '', text, files: [] }, ''), {
    data: { source: 'text', markdown: text }, block: true,
  });
});

test('smart paste recovers the plain-text representation even when the clipboard also has an image', async (t) => {
  const url = 'https://example.com/photo';
  mockClipboard(t, {
    read: async () => [{ types: ['image/png'], getType: async () => new Blob(['pixels'], { type: 'image/png' }) }],
    readText: async () => url,
  });
  const clipboard = await readClipboard('smart');
  assert.equal(clipboard.files.length, 1);
  assert.equal(clipboard.text, url);
  assert.equal(preparePaste('smart', clipboard, 'Photo').data.markdown, `[Photo](${url})`);
});

test('paste as table can fall back to text-only clipboard access', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const text = 'Name\tValue\nExample\t1';
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    read: async () => { throw new Error('Rich clipboard unavailable'); },
    readText: async () => text,
  } });
  t.after(() => {
    if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor);
    else delete navigator.clipboard;
  });
  assert.deepEqual(await readClipboard('table'), { html: '', text, files: [] });
});

test('paste recovers plain text when rich clipboard access returns no readable text', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const text = 'Name\tValue\nExample\t1';
  t.after(() => {
    if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor);
    else delete navigator.clipboard;
  });
  for (const items of [[], [{ types: ['text/plain'], async getType() { throw new Error('Representation unavailable'); } }]]) {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
      read: async () => items,
      readText: async () => text,
    } });
    assert.deepEqual(await readClipboard('table'), { html: '', text, files: [] });
  }
});

test('paste keeps readable clipboard text when an advertised rich format fails', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const text = 'Name\tValue\nExample\t1';
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: async () => [{
    types: ['text/html', 'text/plain', 'image/png'],
    async getType(type) {
      if (type !== 'text/plain') throw new Error('Representation unavailable');
      return new Blob([text], { type });
    },
  }] } });
  t.after(() => {
    if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor);
    else delete navigator.clipboard;
  });
  for (const mode of ['smart', 'table']) {
    assert.deepEqual(await readClipboard(mode), { html: '', text, files: [] });
  }
  await assert.rejects(readClipboard('attachment'), /Clipboard access is unavailable/);
});

test('paste tries later clipboard items for the same text format', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const text = 'Name\tValue\nExample\t1';
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: async () => [
    { types: ['text/plain', 'text/html'], async getType() { throw new Error('Text unavailable'); } },
    { types: ['text/plain'], async getType() { return new Blob(['']); } },
    { types: ['text/plain'], async getType() { return new Blob([text]); } },
  ] } });
  t.after(() => {
    if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor);
    else delete navigator.clipboard;
  });
  assert.deepEqual(await readClipboard('table'), { html: '', text, files: [] });
});

test('paste keeps a readable attachment when another clipboard item fails', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const pdf = new File(['PDF bytes'], 'Report.pdf', { type: 'application/pdf' });
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: async () => [
    { types: ['image/png'], async getType() { throw new Error('Image unavailable'); } },
    { types: ['application/pdf'], async getType() { return pdf; } },
  ] } });
  t.after(() => {
    if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor);
    else delete navigator.clipboard;
  });
  assert.deepEqual((await readClipboard('attachment')).files, [{ file: pdf, name: 'Report.pdf' }]);
});

test('paste tries the other image representations of a clipboard item', async (t) => {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  const image = new File(['JPEG bytes'], 'Figure.jpg', { type: 'image/jpeg' });
  const requests = [];
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read: async () => [{
    types: ['image/png', 'image/jpeg', 'application/pdf'],
    async getType(type) {
      requests.push(type);
      if (type === 'image/jpeg') return image;
      throw new Error('Representation unavailable');
    },
  }] } });
  t.after(() => {
    if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor);
    else delete navigator.clipboard;
  });
  assert.deepEqual((await readClipboard('attachment')).files, [{ file: image, name: 'Figure.jpg' }]);
  assert.deepEqual(requests, ['image/png', 'image/jpeg']);
});

function mockClipboard(t, clipboard) {
  const descriptor = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: clipboard });
  t.after(() => {
    if (descriptor) Object.defineProperty(navigator, 'clipboard', descriptor);
    else delete navigator.clipboard;
  });
}

test('clipboard attachment paste accepts parameterized PDF MIME types', async (t) => {
  const type = 'application/pdf; version=1.7';
  mockClipboard(t, { read: async () => [{
    types: [type], async getType() { return new Blob(['PDF bytes'], { type }); },
  }] });
  const [attachment] = (await readClipboard('attachment')).files;
  assert.equal(attachment?.name, 'Pasted PDF.pdf');
});

test('clipboard file paste uses the advertised MIME type if the returned File omits it', async (t) => {
  const file = new File(['image bytes'], 'blob');
  mockClipboard(t, { read: async () => [{
    types: ['image/png'], async getType() { return file; },
  }] });
  const [attachment] = (await readClipboard('attachment')).files;
  assert.match(attachment.name, /^Screenshot .*\.png$/u);
  assert.equal(attachment.file.type, 'image/png');
  assert.equal(await attachment.file.text(), 'image bytes');
});

test('smart paste recovers plain text even when rich clipboard HTML is present', async (t) => {
  const html = '<meta charset="utf-8">';
  mockClipboard(t, {
    read: async () => [{ types: ['text/html'], async getType() { return new Blob([html]); } }],
    readText: async () => 'Copied text',
  });
  assert.deepEqual(await readClipboard('smart'), { html, text: 'Copied text', files: [] });
});

test('portable filenames reject Windows device names and preserve ordinary names with spaces', () => {
  assert.throws(() => newNotePath('CONIN$'), /file name/u);
  assert.throws(() => newNotePath('CON .notes'), /file name/u);
  assert.equal(attachmentName('CONOUT$.png'), '_CONOUT$.png');
  assert.equal(attachmentName('CON report.png'), 'CON report.png');
});

test('animated PNG attachments use the image preview type', () => {
  assert.equal(imageType('Assets/Animation.APNG'), 'image/apng');
});

test('PDF highlight quotes render separator dashes and list markers as literal text', () => {
  for (const quote of ['---', '- - -', '- bullet', '1. numbered', '1.', '1)']) {
    const link = pdfHighlightMarkdown('Manual.pdf', 1, [[0, 0, 100, 100]], quote);
    assert.ok(renderMarkdownMarkup(link).includes(`<p>${quote}</p>`), quote);
  }
});

test('imported PDF text keeps literal caret IDs visible', () => {
  const text = 'Reference ^ABC-123';
  const page = [{ text, x: 0, y: 0, size: 12, horizontal: true }];
  for (const markdown of [pdfMarkdown([page]), pdfOcrMarkdown(text)]) {
    assert.match(renderMarkdownMarkup(markdown), /<p>Reference \^ABC-123<\/p>/u);
  }
});

test('PDF OCR imports text containing Markdown extension markers literally', () => {
  const text = 'Keep %%these words%%, ==these marks==, and $x$.';
  assert.equal(renderMarkdownMarkup(pdfOcrMarkdown(text)).trim(), `<p>${text}</p>`);
});

test('PDF OCR preserves pipe-delimited text, entities, and carriage-return line endings', () => {
  const source = '| Name | Value |\r| --- | --- |\r| A | &copy; |\r# End';
  assert.equal(renderMarkdownMarkup(pdfOcrMarkdown(source)).trim(),
    '<p>| Name | Value |\n| --- | --- |\n| A | &amp;copy; |\n# End</p>');
});

test('selectable PDF text preserves entity spellings and table punctuation', () => {
  const line = { text: 'Parts | &copy; | &#65;', x: 0, y: 0, size: 12, horizontal: true };
  assert.equal(pdfMarkdown([[line]]), 'Parts \\| \\&copy; \\| \\&#65;');
  assert.match(renderMarkdownMarkup(pdfMarkdown([[line]])), /Parts \| &amp;copy; \| &amp;#65;/);
});

test('PDF heading conversion preserves trailing hash signs', () => {
  const heading = { text: 'Issue #', x: 0, y: 0, size: 18, horizontal: true, block: { heading: 1 } };
  assert.match(renderMarkdownMarkup(pdfMarkdown([[heading]])), /Issue #<\/h1>/);
});

test('an unnamed PDF from a file clipboard item gets a usable PDF name', () => {
  const file = new File(['test'], '', { type: 'application/pdf' });
  assert.equal(attachmentInput(file, true).name, 'Pasted PDF.pdf');
  const named = new File(['test'], 'Report.pdf', { type: 'application/pdf' });
  assert.equal(attachmentInput(named, true).name, 'Report.pdf');
});

test('block focus selects the nearest list item and preserves source offsets for nested items', () => {
  const source = '\ufeff---\r\ntitle: Agenda\r\n---\r\n\r\n3. Parent ^parent\r\n   - Child\r\n     - Grandchild\r\n   - Another child\r\n4. Sibling\r\n';
  const childFrom = source.indexOf('- Child');
  const childEnd = source.indexOf('Grandchild') + 'Grandchild'.length;
  const child = focusedMarkdownBlock(source, childFrom + 3);
  assert.equal(child.from, childFrom);
  assert.equal(child.to, childEnd);
  assert.equal(child.id, undefined);
  const root = focusedMarkdownBlock(source, 'parent');
  assert.equal(root.from, source.indexOf('3. Parent'));
  assert.equal(root.to, source.indexOf('Another child') + 'Another child'.length);
  assert.equal(focusedMarkdownBlock(source, source.indexOf('title: Agenda')), undefined);
  assert.match(renderMarkdownMarkup(source, { interactiveTasks: true }), new RegExp(`<li data-block-offset="${childFrom}">Child`));
});

test('writing counts segment unspaced languages and keep separate selections independent', () => {
  assert.equal(countWords('你好世界 ภาษาไทย don’t café-au-lait'), 6);
  assert.deepEqual(selectionCounts(['one', 'two 🌱', '你好']), { words: 3, characters: 10 });
  assert.deepEqual(selectionCounts(' '), { words: 0, characters: 1 });
  assert.equal(selectionCounts([]), undefined);
  assert.deepEqual(writingMetrics('One.\nTwo!\n\n🌱', true), { words: 2, size: { characters: 12, lines: 4, sentences: 2 } });
});

test('writing metrics count LF, CRLF, and CR as single line boundaries', () => {
  for (const [separator, characters] of [['\n', 12], ['\r\n', 14], ['\r', 12]]) {
    assert.deepEqual(writingMetrics(`One.${separator}${separator}three.`, true),
      { words: 2, size: { characters, lines: 3, sentences: 2 } });
  }
});

test('automatic backup change counts compare complete Unicode characters', () => {
  assert.equal(charactersChanged('😀', '😁😀'), 1);
  assert.equal(charactersChanged('😁😀', '😀'), 1);
  assert.equal(charactersChanged('😀', '😀𐈀'), 1);
  assert.equal(charactersChanged('😀', '😀'), 0);
});

test('inline footnotes keep square brackets inside code spans', () => {
  for (const [span, bracket] of [['`[`', '['], ['``]``', ']']]) {
    const body = `Use ${span} as a marker.`;
    const source = `Before ^[${body}] after.`;
    const [footnote] = noteFootnotes(source);
    assert.equal(footnote.text, body);
    assert.equal(source.slice(footnote.references[0].from, footnote.references[0].to), `^[${body}]`);
    const html = renderMarkdownMarkup(source);
    assert.match(html, /<\/sup> after\.<\/p>/);
    assert.ok(html.includes(`Use <code>${bracket}</code> as a marker.`));
  }
});

test('pasted generic image names get usable extensions from parameterized MIME types', () => {
  const file = new File([], 'image', { type: 'image/png; charset=utf-8' });
  assert.match(attachmentInput(file, true).name, /^Screenshot .*\.png$/);
  assert.equal(attachmentInput(file, false).name, 'image');
  assert.equal(attachmentInput(new File([], 'diagram.png', { type: file.type }), true).name, 'diagram.png');
});

test('dropped files fall back to the file list when item access is incomplete', () => {
  const first = new File([], 'First.png');
  const second = new File([], 'Second.png');
  const items = [{ kind: 'file', getAsFile: () => first }, { kind: 'file', getAsFile: () => null }];
  assert.deepEqual(transferAttachments({ items, files: [first, second] }).map(({ file }) => file), [first, second]);
  items[1].webkitGetAsEntry = () => ({ isDirectory: true });
  assert.deepEqual(transferAttachments({ items, files: [first, second] }).map(({ file }) => file), [first]);
});

test('section word counts include descendants and exclude the next sibling and preamble', () => {
  const markdown = 'Preamble only.\n\n# Parent\n\nOne two.\n\n## Child\n\nThree.\n\n# Parent\n\nFour.';
  const sections = noteOutline(markdown);
  const counts = sectionWordCounts(markdown, sections);
  assert.deepEqual(sections.map(({ from }) => counts.get(from)), [5, 2, 2]);
});

test('renames nested tags and tag page aliases while preserving unrelated Markdown and YAML', () => {
  const source = '\uFEFF---\r\naliases: ["#WÓRK/Review", Work, "#workbench"] # aliases\r\ntags: ["#WÓRK/Review", wórk/later, workbench] # tags\r\n---\r\n\r\n#wórk #WÓRK/review #workbench `#wórk` [jump](#wórk)\r\n\r\n```txt\r\n#wórk\r\n```\r\n';
  const rename = tagRename('wórk', 'Projects');
  const { markdown, skippedHeader } = rename.update(source);
  assert.equal(skippedHeader, false);
  assert.equal(markdown, source.replaceAll('#WÓRK/Review', '#Projects/Review').replace('wórk/later', 'Projects/later')
    .replace('#wórk #WÓRK/review', '#Projects #Projects/review'));
  assert.deepEqual(noteMetadata(markdown).tagAliases, ['Projects/Review', 'workbench']);
  assert.deepEqual(noteMetadata(markdown).aliases, ['Work']);
  const block = '---\r\ntag: |- # keep this comment\r\n  wórk/later\r\n---\r\n';
  assert.equal(rename.update(block).markdown, block.replace('wórk/later', 'Projects/later'));
  rename.update('---\nalias: "#projects/review"\n---\n\n#projects/later #projectsmanship\n');
  assert.deepEqual(rename.collisions(), ['projects/later', 'projects/review']);
  const caseOnly = tagRename('work', 'Work');
  assert.equal(caseOnly.update('#work/child\n').markdown, '#Work/child\n');
  assert.deepEqual(caseOnly.collisions(), []);
  assert.throws(() => tagRename('Projects', 'projects/active'), /outside this tag branch/);
});

test('moving overlapping selections moves each branch once and detects shared destinations', () => {
  const moves = planTagMoves(['work/review/detail', 'work/review', 'drafts/review'], '#Archive');
  assert.deepEqual(moves, [{ from: 'work/review', to: 'Archive/review' }, { from: 'drafts/review', to: 'Archive/review' }]);
  assert.equal(planTagMoves(['work/review'], 'work/review/detail'), undefined);
  const rename = renameTagBranches(moves);
  assert.equal(rename.update('#work/review/detail #drafts/review/detail #archive/review').markdown,
    '#Archive/review/detail #Archive/review/detail #archive/review');
  assert.deepEqual(rename.collisions(), ['archive/review/detail']);
  const colors = new Map([['work/review/detail', 'red'], ['drafts/review/detail', 'blue'], ['archive/review/detail', 'green']]);
  assert.deepEqual([...moveTagColors(colors, moves)], [['archive/review/detail', 'green']]);
});

test('new note frontmatter fills only the local date and preserves supplied frontmatter', () => {
  const now = new Date(2026, 0, 2, 23, 45);
  assert.equal(addNewNoteFrontmatter('', normalizeNewNoteFrontmatter(null), now), '');
  const settings = normalizeNewNoteFrontmatter({ enabled: true, fields: [' status ', 'owner: team', 'created', 12, 'status', 'true'] });
  const markdown = addNewNoteFrontmatter('\uFEFFHeading\r\nBody', settings, now);
  assert.equal(markdown, '\uFEFF---\r\ncreated: 2026-01-02\r\nstatus:\r\n"owner: team":\r\n"true":\r\n---\r\n\r\nHeading\r\nBody');
  assert.deepEqual(noteProperties(markdown).fields.map(({ name, data, value }) => [name, data, value?.type]), [
    ['created', '2026-01-02', 'date'], ['status', null, 'text'], ['owner: team', null, 'text'], ['true', null, 'text'],
  ]);
  assert.equal(noteProperties(setNoteProperty(markdown, 'status', { type: 'text', input: 'Draft' }, true)).fields[1].data, 'Draft');
  const template = '---\nowner: Team\n---\n\nTemplate body';
  assert.equal(addNewNoteFrontmatter(template, settings, now), template);
});

test('template shortcuts stay out of expanded notes and included snippets', async () => {
  const files = new Map([
    ['Templates/Plan.md', '\uFEFF---\r\nstatus: draft\r\nslash: "/plan"\r\ntags: [work]\r\n---\r\n{{include: Steps}}'],
    ['Templates/Steps.md', '---\nslash: /action-items\n---\nNext step'],
  ]);
  const expand = () => expandTemplate('Templates/Plan.md', async path => files.get(path), [...files.keys()], 'Templates');
  assert.equal(await expand(), '---\r\nstatus: draft\r\ntags: [work]\r\n---\r\nNext step');
  const literal = '---\nslash: /not a command\n---\nslash: /example';
  files.set('Templates/Plan.md', literal);
  assert.equal(await expand(), literal);
});

test('templates expand nested includes and preserve literal answers and editor offsets', async () => {
  const folder = 'Templates';
  const sources = new Map([
    ['Templates/Review.md', '\uFEFF# {{title}}\r\n{{include: Shared/Fields}}\r\n{{cursor}}End {{cursor}}'],
    ['Templates/Shared/Fields.md', '\uFEFF{{path}} | {{folder}} | {{include: Calendar.md}}\r\n{{prompt: Owner}} / {{prompt: Owner}}\r\n{{selection}}'],
    ['Templates/Calendar.md', '{{date}} | {{date+1d: YYYY/MM/DD}} | {{date-1w}} | {{time: HH:mm:ss [local]}}'],
    ['Templates/Loop.md', '{{include: Nested}}'],
    ['Templates/Nested.md', '{{include: Loop}}'],
    ['Templates/Outside.md', '{{include: ../Other}}'],
  ]);
  const paths = [...sources.keys()];
  const read = async (path) => {
    assert.ok(sources.has(path), `Unexpected template read ${path}`);
    return sources.get(path);
  };
  const source = await expandTemplate('Templates/Review.md', read, paths, folder);
  assert.deepEqual(templateFields(source), [{ label: 'Owner', defaultValue: undefined }]);
  const now = new Date(2026, 11, 15, 10, 11, 12);
  const date = new Date(2024, 1, 29, 12);
  const result = renderTemplate(source, 'Projects/Review.md', new Map([['Owner', '{{date}}']]), { now, date, selection: '🪨' });
  const expected = '# Review\r\nProjects/Review.md | Projects | 2024-02-29 | 2024/03/01 | 2024-02-22 | 10:11:12 local\r\n{{date}} / {{date}}\r\n🪨\r\n';
  assert.deepEqual(result, { markdown: `${expected}End `, cursor: expected.replace(/\r\n/g, '\n').length });
  await assert.rejects(expandTemplate('Templates/Loop.md', read, paths, folder), /Circular template include/);
  await assert.rejects(expandTemplate('Templates/Outside.md', read, paths, folder), /include “\.\.\/Other” is unavailable/);
});

test('optional template sections share answers and skip cursors in omitted content', () => {
  const source = [
    '\uFEFF{{#if: Include follow-up?}}',
    'Follow-up',
    '{{#if: Owner}}',
    '{{prompt: Owner}}{{cursor}}',
    '{{/if}}',
    '{{/if}}',
    'Notes{{cursor}}',
    '{{#if: Include follow-up?}}',
    'Reminder',
    '{{/if}}',
    '{{#if: Unclosed}}',
  ].join('\r\n');
  assert.deepEqual(templateFields(source), [
    { label: 'Include follow-up?', checkbox: true }, { label: 'Owner', defaultValue: undefined },
  ]);
  assert.deepEqual(renderTemplate(source, 'Meeting.md', new Map([['Owner', 'Alex']])),
    { markdown: 'Notes\r\n{{#if: Unclosed}}', cursor: 5 });
  assert.deepEqual(renderTemplate(source, 'Meeting.md', new Map([['Include follow-up?', 'yes'], ['Owner', ' ']])),
    { markdown: 'Follow-up\r\nNotes\r\nReminder\r\n{{#if: Unclosed}}', cursor: 15 });
  assert.deepEqual(renderTemplate(source, 'Meeting.md', new Map([['Include follow-up?', 'yes'], ['Owner', 'Alex']])),
    { markdown: 'Follow-up\r\nAlex\r\nNotes\r\nReminder\r\n{{#if: Unclosed}}', cursor: 14 });
});

test('imported template commands use literal arguments and preserve unsupported blocks', async () => {
  const path = 'Templates/Review.md';
  const partial = 'Templates/Shared/Fields.md';
  const preserved = [
    '<%*\r\n{{include: Missing}} {{prompt: Ignore}} {{title}}\r\n%>',
    '<% tp.file.include("[[../Private]]") %>',
    '<% tp.file.include("[[Missing]]") %>',
    '<% tp.date.now("DDDD") %>',
    '<% tp.system.prompt("Dynamic", tp.file.title) %>',
    '<% tp.file.title;',
  ].join('\r\n');
  const source = [
    '# <% tp.file.title %>',
    '<% tp.date.now("dddd, MMMM Do", -1) %> / <% tp.date.tomorrow() %> / <% tp.date.yesterday("MM/DD") %>',
    '<% await tp.file.include("[[Templates/Shared/Fields]]") %>',
    '<% tp.file.selection() %><% tp.file.cursor(1) %>End',
    preserved,
  ].join('\r\n');
  const included = await expandTemplate(path, async (target) => {
    assert.ok(target === path || target === partial);
    return target === path ? source : '<% await tp.system.prompt("Owner, team", "O\'Brien") %> / {{prompt: Owner, team}}';
  }, [path, partial], 'Templates');
  assert.deepEqual(templateFields(included), [{ label: 'Owner, team', defaultValue: "O'Brien" }]);
  const prefix = '# New note\r\nSaturday, February 28th / 2026-03-02 / 02/28\r\n<% tp.file.title %> / <% tp.file.title %>\r\n🪨';
  assert.deepEqual(renderTemplate(included, 'New note.md', new Map([['Owner, team', '<% tp.file.title %>']]), {
    now: new Date(2026, 2, 1, 12), selection: '🪨',
  }), { markdown: `${prefix}End\r\n${preserved}`, cursor: prefix.replace(/\r\n/g, '\n').length, preservedCommands: 6 });
});

test('folder defaults inherit the closest matching template and skip the templates folder', () => {
  const root = 'Templates/_defaults/Default.md';
  const projects = 'Templates/_defaults/Projects/Default.md';
  const paths = [root, projects];
  assert.equal(folderTemplatePath(paths, 'Templates', 'Projects/Client'), projects);
  assert.equal(folderTemplatePath(paths, 'Templates', 'Projects Archive'), root);
  assert.equal(folderTemplatePath(paths, 'Templates', ''), root);
  assert.equal(folderTemplatePath(paths, 'Templates', 'Templates/Shared'), undefined);
  assert.equal(folderTemplatePath([], 'Templates', 'Projects'), undefined);
});

test('bookmarks keep legacy entries, block IDs, and vault-scoped groups', () => {
  const legacy = { kind: 'file', path: 'Draft.md', vault: null };
  const group = { kind: 'group', id: 'research', title: 'Research', vault: 'Vault A' };
  const block = { kind: 'block', path: 'Draft.md', block: 'evidence', title: 'Evidence', vault: 'Vault A', group: group.id };
  assert.deepEqual(normalizeBookmarks(JSON.parse(JSON.stringify([legacy, group, block]))), [legacy, group, block]);
  assert.equal(normalizeBookmarks([group, { ...block, vault: 'Vault B' }])[1].group, undefined);
  assert.notEqual(bookmarkId(block), bookmarkId(legacy));
});

test('Obsidian bookmark import merges note bookmarks and groups within one project', () => {
  const existing = [
    { kind: 'file', vault: 'current', path: 'Existing.md' },
    { kind: 'file', vault: 'other', path: 'New.md' },
  ];
  const source = JSON.stringify({ items: [
    { type: 'group', title: 'Reading', items: [
      { type: 'file', path: 'Existing.md' },
      { type: 'file', path: 'New.md' },
      { type: 'file', path: 'New.md', subpath: '#Heading' },
    ] },
    { type: 'file', path: '../Outside.md' },
    { type: 'search', query: 'tag:#reading' },
  ] });
  const { entries, imported, duplicates, skipped } = importObsidianBookmarks(source, 'current', existing);
  assert.deepEqual({ imported, duplicates, skipped }, { imported: 1, duplicates: 1, skipped: 3 });
  assert.deepEqual(entries.slice(0, 2), existing);
  const [group, note] = entries.slice(2);
  assert.equal(group.title, 'Reading');
  assert.equal(note.group, group.id);
  assert.equal(note.vault, 'current');
  assert.deepEqual(importObsidianBookmarks(source, 'current', entries).entries, entries);
  assert.throws(() => importObsidianBookmarks('{}', 'current', entries), /bookmarks.json/);
});

test('bookmark storage clears cyclic and foreign parents while preserving saved graph views', () => {
  const first = { kind: 'group', vault: 'project', id: 'first', title: 'First', group: 'second' };
  const second = { kind: 'group', vault: 'project', id: 'second', title: 'Second', group: 'first' };
  const graph = { kind: 'graph', vault: 'project', path: 'Draft.md', view: 'Planning', group: 'second' };
  const foreign = { ...graph, vault: 'other' };
  const unsafe = { ...graph, path: '../Draft.md' };
  assert.deepEqual(normalizeBookmarks([first, second, graph, foreign, unsafe]), [
    { ...first, group: undefined }, { ...second, group: undefined }, graph, { ...foreign, group: undefined },
  ]);
  assert.notEqual(bookmarkId(graph), bookmarkId({ ...graph, view: undefined }));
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

test('embedded block edits preserve siblings, standalone anchors, and source line endings', () => {
  const source = '\ufeff---\r\ntitle: Plan\r\n---\r\n\r\n- Parent\r\n  - Agenda ^agenda\r\n    - First step\r\n  - Sibling\r\n\r\n> Status\r\n\r\n^status\r\n\r\nEnd\r\n';
  const note = prepareMarkdownNote(source);
  assert.equal(note.blockSource('agenda'), '- Agenda ^agenda\r\n    - First step');
  const withAgenda = replaceEmbeddedBlock(source, 'agenda', note.blockSource('agenda'), '- Updated agenda ^agenda\n    - Second step\n    - Third step');
  assert.equal(withAgenda, source.replace('Agenda ^agenda\r\n    - First step', 'Updated agenda ^agenda\r\n    - Second step\r\n    - Third step'));
  assert.equal(note.blockSource('status'), '> Status');
  assert.equal(replaceEmbeddedBlock(withAgenda, 'status', '> Status', '> In progress'), withAgenda.replace('> Status', '> In progress'));
  const bom = '\ufeffFirst block ^first\r\n\r\nNext paragraph.';
  assert.equal(prepareMarkdownNote(bom).blockSource('first'), 'First block ^first');
  assert.equal(replaceEmbeddedBlock(bom, 'first', 'First block ^first', 'Updated ^first'), '\ufeffUpdated ^first\r\n\r\nNext paragraph.');
});

test('embedded block edits reject stale blocks, missing anchors, and escaped list items', () => {
  const source = '- Agenda ^agenda\n  - First step\n- Sibling\n';
  const expected = '- Agenda ^agenda\n  - First step';
  assert.throws(() => replaceEmbeddedBlock(source.replace('First step', 'External edit'), 'agenda', expected, '- Updated ^agenda'), /changed in the source note/);
  assert.throws(() => replaceEmbeddedBlock(source, 'agenda', expected, '- Agenda'), /preserve \^agenda/);
  assert.throws(() => replaceEmbeddedBlock(source, 'agenda', expected, '- Agenda ^agenda\n- Escaped child'), /single block/);
  assert.throws(() => replaceEmbeddedBlock(source, 'agenda', expected, ''), /single block/);
  assert.equal(replaceEmbeddedBlock(source, 'agenda', expected, expected), source);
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

test('unlinked mentions skip literal plugin blocks and keep Markdown block prose', () => {
  const rules = [{ name: 'example.plugin/raw', body: 'literal' }, { name: 'example.plugin/rich', body: 'markdown' }];
  const source = '::: example.plugin/raw Atlas\nAtlas in data\n:::\n\n::: example.plugin/rich Atlas\nAtlas in Markdown\n:::\n\nAtlas outside';
  const matches = withMarkdownSyntax(rules, () => mentionOccurrences('Source.md', source, mentionPattern(['Atlas'])));
  assert.deepEqual(matches.map(({ from }) => from), [source.indexOf('Atlas in Markdown'), source.indexOf('Atlas outside')]);
});

test('footnotes track repeated, inline, missing, and unused entries with source ranges', () => {
  const source = [
    '---', 'title: "[^hidden]"', '---', '',
    '`[^ref]` then [^ref] and **[^REF]**. ^[Inline', '[text]]. Missing [^missing].', '',
    '[^ref]: A definition.', '    A continuation.', '', '[^unused]: An unused note.', '',
    '```md', '[^code]: Only code.', '```',
  ].join('\r\n');
  const [named, inline, missing, unused] = noteFootnotes(source);
  assert.equal(named.label, 'ref');
  assert.equal(named.references[0].from, source.indexOf('then [') + 5);
  assert.deepEqual(named.references.map(({ from, to }) => source.slice(from, to)), ['[^ref]', '[^REF]']);
  assert.equal(source.slice(named.definition.from, named.definition.to), '[^ref]: A definition.\r\n    A continuation.');
  assert.equal(inline.text, 'Inline\n[text]');
  assert.equal(missing.definition, undefined);
  assert.equal(unused.references.length, 0);
  assert.equal(noteFootnotes(source).length, 4);
});

test('heading footnotes keep global numbering and fall back to the end outside matching sections', () => {
  const note = [
    'Intro^[Introduction note].', '', '# Chapter', '', 'Chapter text^[Chapter note].', '',
    '## Detail', '', 'Detail text^[Detail note].', '', '# Closing', '', 'Closing text^[Closing note].', '',
    '```md', '## Ignored heading', '^[Ignored footnote]', '```', '', 'After code.',
  ].join('\n');
  const render = (placement) => renderMarkdownMarkup(`---\nlode-footnotes: ${placement}\n---\n\n${note}`);
  const heading = render('heading');
  assert.match(heading, /Chapter note[\s\S]*?<\/section>\s*<h2/);
  assert.match(heading, /Detail note[\s\S]*?<\/section>\s*<h1/);
  const secondLevel = render('h2');
  assert.match(secondLevel, /<ol start="3">[\s\S]*?Detail note[\s\S]*?<\/section>\s*<h1/);
  assert.match(secondLevel, /After code\.[\s\S]*?Introduction note[\s\S]*?Chapter note[\s\S]*?value="4">Closing note/);
  assert.equal((render('h3').match(/<section class="footnotes"/g) ?? []).length, 1);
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

function tableEditor(doc, anchor = doc.length) {
  return EditorState.create({ doc, selection: { anchor }, extensions: [markdownEditor] });
}

test('pasting a Markdown table pads short rows and rejects content outside the table', () => {
  const text = 'First | Second\r\n--- | ---\r\n| One |';
  assert.deepEqual(readClipboardGrid(text), [['First', 'Second'], ['One', '']]);
  assert.equal(readClipboardGrid(text + '\r\n# Heading | outside the table'), undefined);
});

test('table creation, outline conversion, splitting, copying and deletion preserve surrounding paragraphs', () => {
  const empty = tableEditor('');
  const created = tableAt(empty.update(insertTable(empty, 4, 5)).state);
  assert.equal(created.rows.length, 5);
  assert.equal(created.alignments.length, 4);
  const source = '| Name | City |\n| :--- | ---: |\n| Ada | Rome |\n| Ben | Lima |';
  const doc = `Before\n\n${source}\n\nAfter`;
  const state = tableEditor(doc, doc.indexOf('Ben'));
  const apply = command => state.update(runTableCommand(state, command)).state.doc.toString();
  assert.equal(runTableCommand(state, 'copy'), source);
  assert.equal(apply('delete'), 'Before\n\nAfter');
  assert.equal(apply('split'), doc.replace('| Ben', '\n| Name | City |\n| :--- | ---: |\n| Ben'));
  assert.equal(apply('outline'), 'Before\n\n- Ada\n  - City: Rome\n- Ben\n  - City: Lima\n\nAfter');
});

test('table conversion handles labeled children, CSV quoting, TSV blanks and embedded line breaks', () => {
  const convert = text => readClipboardGrid(selectionTable(text, 'Item', 'Detail').markdown);
  assert.deepEqual(convert('1. Ada\n   - City: Rome\n2. Ben\n   - Age: 34'),
    [['Item', 'City', 'Age'], ['Ada', 'Rome', ''], ['Ben', '', '34']]);
  assert.deepEqual(convert('A;B\n1;2'), [['A', 'B'], ['1', '2']]);
  assert.deepEqual(convert('\uFEFF"A","B"\r\n"x","y\r\nz"'), [['A', 'B'], ['x', 'y<br>z']]);
  for (const text of ['A, B\r\n"x,y","one\ntwo"', 'A\tB\nx,y\t"one\ntwo"']) {
    assert.deepEqual(clipboardTableGrid({ text, html: '' }), [['A', 'B'], ['x,y', 'one<br>two']]);
  }
  assert.deepEqual(convert('A\tB\n1\t'), [['A', 'B'], ['1', '']]);
  assert.deepEqual(clipboardTableGrid({ text: 'a,b,c', html: '' }), [['a', 'b', 'c']]);
  assert.equal(clipboardTableGrid({ text: 'Hello, world', html: '' }), undefined);
  for (const text of ['Hello, world\r\n', 'Say "hello", please', '| x,y | z |']) {
    assert.equal(clipboardTableGrid({ text, html: '' }), undefined);
  }
  assert.deepEqual(clipboardTableGrid({ text: '"Hello, world",42', html: '' }), [['Hello, world', '42']]);
});

test('Insert table leaves YAML frontmatter intact', () => {
  const source = '---\ntitle: Meeting\n---\n\nNotes';
  for (const anchor of [0, source.indexOf('Meeting'), source.lastIndexOf('---')]) {
    assert.equal(insertTable(tableEditor(source, anchor)), undefined);
  }
  assert.ok(insertTable(tableEditor(source)));
});

test('range paste previews overwritten cells, clears pasted blanks, and grows from the starting cell', () => {
  const source = '> | A | B |\n> | :- | -: |\n> | left | old |\n\nOutside';
  const state = tableEditor(source, source.indexOf('old') + 1);
  const grid = readClipboardGrid('| | New \\| value |\n| --- | --- |\n| | Tail |');
  const plan = planTablePaste(state, tableAt(state), grid);
  assert.equal(plan.overwritten, 1);
  assert.equal(plan.addedRows, 1);
  assert.equal(plan.addedColumns, 1);
  assert.deepEqual(plan.cells.map(({ before, after }) => [before, after]), [
    ['old', ''], [undefined, 'New \\| value'], [undefined, ''], [undefined, 'Tail'],
  ]);
  const updated = state.update(plan.change).state;
  const table = tableAt(updated);
  assert.deepEqual(table.alignments, ['left', 'right', '']);
  assert.deepEqual(table.rows.map(({ cells }) => cells.map(({ value }) => value)), [
    ['A', 'B', ''], ['left', '', 'New \\| value'], ['', '', 'Tail'],
  ]);
  assert.equal(updated.doc.line(updated.doc.lines).text, 'Outside');
});

test('repair preserves extra cells and alignment and avoids converting prose or code', () => {
  for (const separator of ['| :--- | ---: |\n', '| :--- |\n', '']) {
    const source = '| A | B |\n' + separator + '| keep | and | extra |\n| short |\n\nOutside';
    const state = tableEditor(source, source.indexOf('short') + 1);
    const updated = state.update(runTableCommand(state, 'repair')).state;
    const table = tableAt(updated);
    assert.deepEqual(table.alignments, [separator ? 'left' : '', separator.includes('---:') ? 'right' : '', '']);
    assert.deepEqual(table.rows.map(({ cells }) => cells.map(({ value }) => value)), [
      ['A', 'B', ''], ['keep', 'and', 'extra'], ['short', '', ''],
    ]);
    assert.equal(updated.doc.line(updated.doc.lines).text, 'Outside');
  }
  for (const source of ['Before\n| A | B |\n| keep |', '```md\n| A | B |\n| keep |\n```', '---\nkey: value\n\n| A | B |\n| keep |\n\n---']) {
    const state = tableEditor(source, source.indexOf('keep'));
    assert.equal(runTableCommand(state, 'repair'), undefined);
  }
});

test('a pipe-led heading creates a Markdown table and leaves the caret in its first data cell', () => {
  let state = tableEditor('| Sample \\| name\n# Below', '| Sample \\| name'.length);
  state = state.update(navigateTable(state, 'next')).state;
  assert.equal(state.doc.line(1).text, '| Sample \\| name | ');
  const from = state.selection.main.head;
  state = state.update({ changes: { from, insert: 'Cost' }, selection: { anchor: from + 4 } }).state;
  state = state.update(navigateTable(state, 'next')).state;
  state = state.update(navigateTable(state, 'row')).state;
  const table = tableAt(state);
  assert.deepEqual(table.rows[0].cells.map(({ value }) => value), ['Sample \\| name', 'Cost']);
  assert.equal(table.row, 1);
  assert.equal(table.column, 0);
  assert.equal(state.doc.line(5).text, '# Below');

  const single = tableEditor('| Name');
  assert.equal(tableAt(single.update(navigateTable(single, 'row')).state).alignments.length, 1);
});

test('pipe-led table creation leaves code, YAML, quotes, and multiline prose alone', () => {
  const heading = '| Heading';
  for (const doc of [
    '~~~md\n| Heading\n~~~',
    '    | Heading',
    '---\ntitle: Source\n\n| Heading\n\n---',
    '> | Heading',
    'Prose\n| Heading\ncontinues here',
    '- item\n  | Heading',
  ]) {
    const state = tableEditor(doc, doc.indexOf(heading) + heading.length);
    assert.equal(navigateTable(state, 'next'), undefined, doc);
    assert.equal(navigateTable(state, 'row'), undefined, doc);
  }
});

test('filtered row operations preserve hidden slots and raw Markdown', () => {
  const head = '|Name|Cost|\n|---|---|\n';
  const body = ['|**Z**|12|', '|  [[Hidden]] |99|', '|[A](a.md)|2|'];
  const state = tableEditor(head + body.join('\n'), 1);
  const run = (command, indices) => {
    const change = editVisibleRows(state, tableAt(state), new Set([2]), command, indices, 1);
    return change && state.update(change).state;
  };
  assert.equal(run('sort-ascending', [0]).doc.toString(), head + body.slice().reverse().join('\n'));
  assert.equal(run('delete-row', [1, 3]).doc.toString(), head + body[1]);
  assert.equal(run('delete-row', [1, 2]), undefined);
  const inserted = run('add-row-below', [1]);
  assert.equal(tableAt(inserted).row, 2);
  assert.equal(inserted.doc.line(5).text, body[1]);
});

test('plugin edits validate the whole batch and preserve untouched rows', () => {
  const state = tableEditor('|A|B|\n|---|---|\n|x|y|\n|keep|me|\n|z|w|', 1);
  const table = tableAt(state);
  const edits = [{ row: 3, column: 1, value: 'a|b' }, { row: 1, column: 0, value: 'a\nb' },
    { row: 1, column: 1, value: 'new' }];
  assert.equal(editTableCells(state, table, [...edits, { ...edits[0], row: 4 }]), undefined);
  const next = state.update(editTableCells(state, table, edits)).state;
  assert.equal(next.doc.toString(), '|A|B|\n|---|---|\n| a<br>b | new |\n|keep|me|\n| z | a\\|b |');
});

test('custom table aggregates cannot shadow built-ins and unload cleanly', () => {
  const state = tableEditor('| A |\n| --- |\n| 3 |\n| 4 |\n| 0 |\n\n<!-- TBLFM: @>$1=product(@I..@-1) -->', 2);
  assert.throws(() => registerTableFormula('SUM', () => 0));
  const release = registerTableFormula('product', values => values.reduce((a,b) => a * Number(b), 1));
  const run = () => state.update(runTableCommand(state, 'calculate-formulas')).state;
  try { assert.equal(tableAt(run()).rows.at(-1).cells[0].value, '12'); }
  finally { release(); }
  assert.throws(run);
});

test('table formula recalculation combines ranges and arithmetic in assignment order', () => {
  const doc = [
    '| Item | Sum | Mean | Total | Spread |',
    '| --- | --- | --- | --- | --- |',
    '| A | 1.5 | | | |',
    '| B | 2.5 | | | |',
    '| Results | | | | |',
    '',
    '<!-- TBLFM: @>$2=sum(@I..@-1) :: @>$3=MEAN(@I$2..@-1$2) :: @>$4=(@>$2+@>$3)*2 :: @>$5=max(@I$2..@-1$2)-min(@I$2..@-1$2)+count(@I$2..@-1$2) -->',
  ].join('\n');
  const state = tableEditor(doc, doc.indexOf('Results'));
  const next = state.update(runTableCommand(state, 'calculate-formulas')).state;
  assert.deepEqual(tableAt(next).rows.at(-1).cells.map(({ value }) => value), ['Results', '4', '2', '12', '3']);
  assert.equal(next.doc.line(7).text, state.doc.line(7).text);
});

test('table summaries retain small values when large terms cancel out', () => {
  const values = ['10000000000000000', '3', '-10000000000000000'];
  assert.equal(summarizeTableValues(values, 'sum'), '3');
  assert.equal(summarizeTableValues(values, 'mean'), '1');
});

test('table formulas and summaries preserve safe integers', () => {
  const value = '9007199254740991';
  const source = '| Value |\n| --- |\n| 0 |\n\n<!-- TBLFM: @2$1=' + value + ' -->';
  const state = tableEditor(source, source.indexOf('0'));
  const next = state.update(runTableCommand(state, 'calculate-formulas')).state;
  assert.equal(tableAt(next).rows.at(-1).cells[0].value, value);
  assert.equal(summarizeTableValues([value], 'sum'), value);
});

test('table sums recover a finite result after an intermediate overflow', () => {
  assert.equal(summarizeTableValues(['1e308', '1e308', '-1e308'], 'sum'), '1e+308');
  assert.equal(summarizeTableValues(['1e308', '1e308'], 'sum'), undefined);
  assert.equal(summarizeTableValues(['1e308', '1e308'], 'mean'), '1e+308');
});

test('bulk table operations track original formula coordinates and column alignment', () => {
  let state = tableEditor('| A | B | C |\n| --- | :---: | --- |\n| x | 3 | |\n| y | 4 | |\n| z | 5 | |\n\n<!-- TBLFM: @3$3=@2$2 -->', 2);
  const edit = (...args) => {
    state = state.update(editTableAxis(state, tableAt(state), ...args).change).state;
    return tableAt(state);
  };
  edit('row', 'move', [1, 3], 4);
  edit('column', 'duplicate', [0, 1]);
  assert.equal(tableAt(state).formulas[0].source, '@2$5=@3$2');
  assert.equal(tableAt(state).alignments[3], 'center');
  edit('column', 'delete', [2, 3]);
  edit('row', 'before', [1], 3);
  edit('column', 'after', [0], 2);
  assert.equal(tableAt(state).formulas[0].source, '@5$5=@6$4');
  edit('row', 'clean', []);
  assert.equal(edit('column', 'clean', []).formulas[0].source, '@2$3=@3$2');
});

test('table edits carry formulas and references through insertions, moves, sorting, and transpose', () => {
  const doc = [
    '| Item | Input | Result |', '| --- | --- | --- |', '| B | 4 | |', '| A | 5 | |', '',
    '<!-- TBLFM: @3$3 = @-1$2 + $2  -->', '<!-- TBLFM: @2$3=@3$2*2 -->',
  ].join('\n');
  const command = (source, marker, id) => {
    const state = tableEditor(source, source.indexOf(marker) + 2);
    return state.update(runTableCommand(state, id)).state;
  };
  const sorted = command(doc, '| B', 'sort-ascending');
  assert.match(sorted.doc.toString(), /<!-- TBLFM: @2\$3 = @\+1\$2 \+ \$2  -->\n<!-- TBLFM: @3\$3=@2\$2\*2 -->$/);
  const inserted = command(sorted.doc.toString(), '| A', 'add-column-left');
  assert.deepEqual(tableAt(inserted).formulas.map(({ source }) => source), ['@2$4 = @+1$3 + $3', '@3$4=@2$3*2']);
  const moved = command(inserted.doc.toString(), '| B', 'move-row-up');
  assert.deepEqual(tableAt(moved).formulas.map(({ source }) => source), ['@3$4 = @-1$3 + $3', '@2$4=@3$3*2']);
  const transposed = command(moved.doc.toString(), '| B', 'transpose');
  const calculated = transposed.update(runTableCommand(transposed, 'calculate-formulas')).state;
  assert.deepEqual(tableAt(calculated).rows.at(-1).cells.map(({ value }) => value), ['Result', '10', '9']);
});

test('table edits update ranges and flag deleted cells and noncontiguous ranges', () => {
  const doc = [
    '| Item | Input | Result |', '| --- | --- | --- |', '| A | 4 | |', '| C | 5 | |', '| B | 6 | |', '',
    '<!-- TBLFM: @>$3=sum(@I$2..@-1$2) :: @2$3=@3$2 -->',
  ].join('\n');
  const state = tableEditor(doc, doc.indexOf('| A') + 2);
  assert.equal(runTableCommand(state, 'outline'), undefined);
  const inserted = state.update(runTableCommand(state, 'add-row-below')).state;
  assert.equal(tableAt(inserted).formulas[0].source, '@>$3=sum(@I$2..@-1$2) :: @2$3=@4$2');
  const selected = tableEditor(doc, doc.indexOf('| C') + 2);
  const deleted = selected.update(runTableCommand(selected, 'delete-row')).state;
  assert.equal(tableAt(deleted).formulas[0].source, '@>$3=sum(@I$2..@-1$2) :: @2$3=#REF!');
  assert.throws(() => runTableCommand(deleted, 'calculate-formulas'), /broke a formula reference/);
  const sorted = state.update(runTableCommand(state, 'sort-ascending')).state;
  assert.equal(tableAt(sorted).formulas[0].source, '@3$3=sum(#REF!) :: @2$3=@4$2');

  const extended = state.update(resizeTable(state, tableAt(state), 'add-row', 1)).state;
  assert.equal(tableAt(extended).formulas[0].source, '@4$3=sum(@I$2..@-1$2) :: @2$3=@3$2');
  const resized = extended.update(resizeTable(extended, tableAt(extended), 'remove-column', 1)).state;
  assert.equal(tableAt(resized).formulas[0].source, '#REF!=sum(@I$2..@-1$2) :: #REF!=@3$2');
});

test('advanced table formulas resolve dependencies lazily and fail atomically', () => {
  const rows = [['Qty','Cost','Total','Result'],['2','4','',''],['3','6','','']];
  calculateTableFormulas(rows,4,['[Items]=@2$3..@3$3 :: @2$4=SUM([Items]) :: $3=[Qty]*[Cost] :: @3$4=IF($1>2,INDEX(SPLIT("x,y",","),2),1/0)']);
  assert.deepEqual(rows.slice(1),[['2','4','8','26'],['3','6','18','y']]);
  assert.throws(() => calculateTableFormulas(rows,4,['@2$1=9 :: @2$3=@3$3 :: @3$3=@2$3']),/#CYCLE!/);
  assert.equal(rows[1][0],'2');
  for (const [expr,result] of [
    ['ROUND(PMT(0.01,12,1000),2)','-88.85'], ['IPMT(.01,1,12,1000)','-10'],
    ['SUMIF([Qty],">2",[Cost])','6'], ['LOOKUP(3,[Qty],[Cost])','6'],
    ['DAYS("2024-03-01","2024-02-28")','2'], ['PERCENTILE([Cost],.25)','4.5'],
    ['CONCAT(LEFT("Hello",2),RIGHT("world",2))','Held'],
    ['INDEX(SPLIT("a::#REF!","::"),2)','#REF!'],
    ['IFS(AND(1,NOT(0)),MOD(ABS(-7),3),1,0)','1'],
    ['MEDIAN([Cost])+COUNTIF([Qty],">2")','6'],
    ['YEAR("2025-03-01")+MONTH("2025-03-01")','2028'],
    ['INTEREST(100,0.02,3)','6'],
  ]) {
    calculateTableFormulas(rows,4,['@2$4='+expr]);
    assert.equal(rows[1][3],result,expr);
  }
});

test('offline formula transactions read other tables, preserve comments and detect cycles', () => {
  const doc = '| A |\n| --- |\n| 0 |\n\n| B |\n| --- |\n| 4 |';
  const state = tableEditor(doc,2);
  const lines = ['@2$1=REF("",2,"@2$1")+REF("Tax.md",1,"@2$1")'];
  const notes = {'Tax.md':'| Rate |\n| --- |\n| 5 |'};
  const next = state.update(formulaChange(state,tableAt(state),lines,notes)).state;
  assert.equal(next.doc.toString(),doc.replace('| 0 |',`| 9 |\n\n<!-- TBLFM: ${lines[0]} -->`));
  assert.equal(formulaChange(next,tableAt(next),lines,notes),undefined);
  assert.throws(() => formulaChange(state,tableAt(state),['@2$1=REF("",1,"@2$1")']),/#CYCLE!/);
});

test('invalid table formulas leave the note unchanged', () => {
  const table = '| Quantity | Cost |\n| --- | --- |\n| 2 | 5 |\n';
  for (const [formula, error] of [
    ['@2$2=1@', /Invalid table formula/],
    ['@2$2=@2$1/(1-1)', /divide by zero/],
    ['@2$2=@2$2+1', /own result cell/],
    ['@2$2=@3$1', /outside the table/],
    ['@2$2=@2$1*2 :: @2$1=1/0', /divide by zero/],
  ]) {
    const doc = table + '\n<!-- TBLFM: ' + formula + ' -->';
    const state = tableEditor(doc, doc.indexOf('| 2') + 2);
    assert.throws(() => runTableCommand(state, 'calculate-formulas'), error);
    assert.equal(state.doc.toString(), doc);
  }
});

test('outliner moves sibling subtrees and retains descendants, spacing, and selected text', () => {
  const source = '- Parent\n  - One\n    - Deep\n\n  - Two\n- Next';
  assert.equal(editList(source, 'One', 'down'), '- Parent\n  - Two\n\n  - One\n    - Deep\n- Next');
  assert.equal(editList(source, 'Two', 'up'), '- Parent\n  - Two\n\n  - One\n    - Deep\n- Next');
  assert.equal(editList(source, 'One', 'up'), undefined);
  assert.equal(editList('```md\n- One\n- Two\n```', 'Two', 'up'), undefined);
});

test('outliner indents under a previous sibling and outdents after the original parent tree', () => {
  assert.equal(editList('10. Parent\n11. Target\n    - Child', 'Target', 'indent'),
    '10. Parent\n    1. Target\n       - Child');
  assert.equal(editList('- Parent\n  - Target\n    - Child\n  - Keep\n- Next', 'Target', 'outdent'),
    '- Parent\n  - Keep\n- Target\n  - Child\n- Next');
  assert.equal(editList('---\n- Target\n---\n', 'Target', 'indent'), undefined);
});

test('ordered branches continue their destination list and preserve attached content', () => {
  const source = '8. Parent\n    1. First child\n9. Target\n   - Attached';
  const nested = '8. Parent\n    1. First child\n    2. Target\n       - Attached';
  assert.equal(editList(source, 'Target', 'indent'), nested);
  assert.equal(editList(nested, 'Target', 'outdent'), source);
  assert.equal(editList('9. First\n   - Attached\n10. Second\n    - Child', 'Second', 'up'),
    '9. Second\n   - Child\n10. First\n    - Attached');
});

test('ordered Markdown renders repeating patterns while keeping list boundaries and start values', () => {
  const source = [
    '1. First', '2. Second', '   1. Child', '   2. Next child', '      1. Grandchild', '         1. Third level',
    '            1. Fourth level', '               1. Cycle', '', 'Paragraph', '', '4. Starts at four',
  ].join('\n');
  const lists = (pattern) => renderMarkdownMarkup(source, { listPattern: pattern }).match(/<ol[^>]*>/g);
  assert.deepEqual(lists(outlinePattern), [
    '<ol type="I">', '<ol type="A">', '<ol>', '<ol type="a">', '<ol type="i">', '<ol type="I">', '<ol type="I" start="4">',
  ]);
  assert.deepEqual(lists(['1']), ['<ol>', '<ol>', '<ol>', '<ol>', '<ol>', '<ol>', '<ol start="4">']);
  assert.deepEqual(lists(parseOrderedListPattern('a., I')), [
    '<ol type="a">', '<ol type="I">', '<ol type="a">', '<ol type="I">', '<ol type="a">', '<ol type="I">', '<ol type="a" start="4">',
  ]);
  assert.equal(parseOrderedListPattern('a, 2'), undefined);
  assert.equal(orderedListLabel('A', 27), 'AA');
  assert.equal(orderedListLabel('i', 49), 'xlix');
  const explicit = '<!-- lode-list:I -->\n4. Roman\n   <!-- lode-list:a -->\n   1. Child\n\n<!-- lode-list:1 -->\n7. Decimal';
  for (const pattern of [outlinePattern, ['1'], undefined]) {
    const html = renderMarkdownMarkup(explicit, { listPattern: pattern, interactiveTasks: true });
    assert.deepEqual(html.match(/<ol[^>]*>/g), ['<ol type="I" start="4">', '<ol type="a">', '<ol start="7">']);
    assert.doesNotMatch(html, /lode-list:/);
  }
  assert.match(renderMarkdownMarkup('<!-- lode-list:I -->\n1. '), /<ol type="I">/);
  const nestedStart = '1. Default\n   <!-- lode-list:1 -->\n   1. Decimal\n      1. Child\n\nParagraph\n\n1. Default again';
  assert.deepEqual(renderMarkdownMarkup(nestedStart, { listPattern: outlinePattern }).match(/<ol[^>]*>/g),
    ['<ol type="I">', '<ol>', '<ol type="a">', '<ol type="I">']);

  const state = tableEditor('1. First\n\n');
  const numbered = markdownActions.find(({ id }) => id === 'insert-numbered-list');
  const restarted = state.update(insertMarkdownAction(state, numbered, markdownEditor.language.parser)).state;
  assert.equal(restarted.selection.main.head, restarted.doc.length);
  for (const [pattern, tag] of [[outlinePattern, '<ol type="I">'], [['1'], '<ol>']]) {
    const html = renderMarkdownMarkup(restarted.doc.toString(), { listPattern: pattern });
    assert.deepEqual(html.match(/<ol[^>]*>/g), [tag, tag]);
    assert.doesNotMatch(html, /lode-list:/);
  }
});

test('list Enter adds a child, Shift+Enter adds continuation text, and empty items outdent', () => {
  const parser = markdownEditor.language.parser;
  const source = '- Parent\n  - [x] Existing\n    - Grandchild\n- Keep';
  const state = tableEditor(source, '- Parent'.length);
  const child = state.update(listNewline(state, parser)).state;
  assert.equal(child.doc.toString(), '- Parent\n  - [ ] \n  - [x] Existing\n    - Grandchild\n- Keep');
  assert.equal(child.selection.main.head, '- Parent\n  - [ ] '.length);
  assert.equal(child.update(listNewline(child, parser)).state.doc.toString(),
    '- Parent\n  - [x] Existing\n    - Grandchild\n- [ ] \n- Keep');

  const continued = state.update(listNewline(state, parser, true)).state;
  assert.equal(continued.doc.toString(), '- Parent\n  \n  - [x] Existing\n    - Grandchild\n- Keep');
  const empty = tableEditor('- [ ] ');
  assert.equal(empty.update(listNewline(empty, parser)).state.doc.toString(), '');
  for (const source of ['```md\n- Not a list\n```', '---\n- YAML\n---', '> - Quoted']) {
    const cursor = source.indexOf('\n', source.indexOf('- '));
    assert.equal(listNewline(tableEditor(source, cursor < 0 ? source.length : cursor), parser), undefined, source);
  }
});

test('list selection expands from item text to its containing list', () => {
  let state = tableEditor('# Draft\n\n- Parent\n  - [ ] Child\n  - Sibling\n- End', 28);
  state = state.update(listSelection(state)).state;
  const selected = () => state.sliceDoc(state.selection.main.from, state.selection.main.to);
  assert.equal(selected(), 'Child');
  state = state.update(listSelection(state)).state;
  assert.equal(selected(), '  - [ ] Child\n  - Sibling');
  assert.equal(listSelection(state), undefined);
});

test('a saved workspace restores tabs from a legacy stacked pane', () => {
  const tab = { path: 'Draft.md', pinned: true };
  const pane = { ...notePane([tab], tab.path, 'source'), stacked: true };
  const [saved] = normalizeSavedWorkspaces([{ name: 'Drafting', vault: null, panes: [pane], focused: 0 }]);
  const [restored] = restoreWorkspace(saved, new Set([tab.path])).panes;
  assert.equal(restored.active, tab.path);
  assert.equal(restored.view, 'source');
  assert.equal(Object.hasOwn(saved.panes[0], 'stacked'), false);
  assert.equal(Object.hasOwn(restored, 'stacked'), false);
  assert.deepEqual(restored.tabs, [tab]);
});
