import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({ configFile: false, optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null } });
after(() => server.close());
const { parseKOReader, readingNotes } = await server.ssrLoadModule('/src/plugins/reading-highlight-sync/koreader.ts');
const encode = (value) => new TextEncoder().encode(JSON.stringify(value));
const first = { text: 'Read [literally](/elsewhere)\r\n<details>', note: 'My comment', chapter: 'Preface', page: 2, time: 1702004000, sort: 'highlight' };
const second = { text: 'A second highlight', page: 'iv', time: 1702005000 };
const book = (entries) => ({ title: 'Example / book', author: 'Author', created_on: 1702006000, entries });

async function notes(value) {
  const notes = [];
  for await (const note of readingNotes(parseKOReader(encode(value)), new AbortController().signal)) notes.push(note);
  return notes;
}

test('merges overlapping KOReader exports and keeps Markdown, reader comments and line endings intact', async () => {
  const [initial] = await notes(book([first, first]));
  const created = initial.merge();
  assert.equal(created.added, 1);
  assert.match(initial.path, /^Reading Highlights\/Example _ book \([a-f0-9]{12}\)\.md$/u);
  assert.match(created.markdown, /> Read \\\[literally\\\]\(\/elsewhere\)\n> \\<details\\>/u);
  assert.match(created.markdown, /\*Preface · Page 2\*/u);
  assert.match(created.markdown, /> My comment/u);
  const edited = (created.markdown + '\n## My own notes\n\nKeep this.\n').replaceAll('\n', '\r\n');
  const [update] = await notes({ created_on: 1703000000, documents: [book([{ ...first, page: 3, note: 'Changed' }, second])] });
  assert.equal(update.path, initial.path);
  const merged = update.merge(edited);
  assert.equal(merged.added, 1);
  assert.ok(merged.markdown.startsWith(edited));
  assert.match(merged.markdown, /> A second highlight\r\n\r\n\*Page iv\*/u);
  assert.deepEqual(update.merge(merged.markdown), { markdown: merged.markdown, added: 0 });
  assert.throws(() => update.merge('# Unrelated note'), /Move it to another name/u);
});

test('handles multi-book exports, skips non-text highlights, and rejects unrelated or malformed JSON', async () => {
  const batch = await notes({ documents: [book([first]), { ...book([second]), author: 'Different Author' },
    { file: '/book/Article.epub', entries: [{ sort: 'bookmark', text: 'Skip this' }, second] }, { ...book([]), entries: {} }] });
  assert.equal(batch.length, 3);
  assert.notEqual(batch[0].path, batch[1].path);
  assert.equal(batch[2].title, 'Article');
  assert.equal(batch[2].merge().added, 1);
  assert.throws(() => parseKOReader(encode({ title: 'Unrelated', highlights: [] })), /not a supported KOReader/u);
  assert.throws(() => parseKOReader(new TextEncoder().encode('{')), /not valid UTF-8 JSON/u);
});
