import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => server.close());
const { default: cleanPaste } = await server.ssrLoadModule('/src/plugins/clean-paste.ts');
const { defaultInboxRule, inboxDestination, inboxFormat, matchingRule, outputPath } = await server.ssrLoadModule('/src/plugins/import-inbox/model.ts');
const { prepareInboxDraft } = await server.ssrLoadModule('/src/plugins/import-inbox/convert.ts');
const { importedInboxNote, inboxFingerprint } = await server.ssrLoadModule('/src/plugins/import-inbox/receipt.ts');
const { fingerprintFile } = await server.ssrLoadModule('/src/lib/file-fingerprint.ts');

const signal = new AbortController().signal;
const fixture = (path, bytes) => ({ path, size: bytes.length, stamp: String(bytes.length), modified: Date.UTC(2026, 11, 9) });
const fingerprint = 'f'.repeat(64);

test('prepares a watched text file and saves a portable Markdown draft with its source receipt', async () => {
  const source = 'Cafe\u0301\u00a0menu\r\nSecond line\rLast line\n';
  const bytes = new TextEncoder().encode(source);
  const draft = await prepareInboxDraft(fixture('Inbox/Letter.txt', bytes), 'text', bytes, defaultInboxRule, signal, () => {});
  assert.equal(draft.markdown, 'Café menu\nSecond line\nLast line\n');
  assert.equal(cleanPaste.paste({ source: 'text', markdown: source }), draft.markdown);
  assert.equal(draft.title, 'Letter');
  const path = outputPath(draft.title, draft.destination, 'Inbox');
  const note = importedInboxNote(draft, path, 'Inbox/Letter.txt', 'text', fingerprint);
  assert.equal(path, 'Imported/Letter.md');
  assert.equal(inboxFingerprint(note), fingerprint);
  assert.match(note, /import_source_file: Letter\.txt/);
  assert.match(note, /\[Letter\.txt\]\(\.\.\/Inbox\/Letter\.txt\)/);
});

test('applies the first saved rule by format and prefix and prevents output feeding back into the watch', () => {
  const onlyBills = { ...defaultInboxRule, id: 'bills', name: 'Bills', match: 'pdf', prefix: 'invoice-', destination: 'Bills' };
  assert.equal(matchingRule('Inbox/INVOICE-1.PDF', 'pdf', [onlyBills, defaultInboxRule]), onlyBills);
  assert.equal(matchingRule('Inbox/invoice-1.md', 'markdown', [onlyBills, defaultInboxRule]), defaultInboxRule);
  assert.equal(inboxFormat('Inbox/chart.TSV'), 'table');
  assert.equal(inboxDestination('Incoming', 'Incoming/PDF'), 'Incoming');
  for (const destination of ['inbox', 'Inbox/Converted', '../away', 'Lode Trash/Items', 'C:/Outside']) {
    assert.throws(() => inboxDestination(destination, 'Inbox'), Error, destination);
  }
});

test('converts CSV and TSV with Paste Lab table escaping', async () => {
  for (const [extension, separator] of [['csv', ','], ['tsv', '\t']]) {
    const bytes = new TextEncoder().encode('Name' + separator + 'Cost\r\n"Pen | pencil"' + separator + '2\n');
    const draft = await prepareInboxDraft(fixture('Inbox/Budget.' + extension, bytes), 'table', bytes, defaultInboxRule, signal, () => {});
    assert.equal(draft.markdown, '| Name | Cost |\n| --- | --- |\n| Pen \\| pencil | 2 |');
  }
});

test('preserves Markdown frontmatter and literal text, even with extracted metadata disabled', async () => {
  const bytes = new TextEncoder().encode('---\r\nstatus: draft # keep\r\n---\r\n\r\n    Cafe\u0301\u00a0menu\r\n');
  const rule = { ...defaultInboxRule, includeMetadata: false, linkOriginal: false };
  const file = 'Inbox/Original.md';
  const draft = await prepareInboxDraft(fixture(file, bytes), 'markdown', bytes, rule, signal, () => {});
  const note = importedInboxNote(draft, 'Original.md', file, 'markdown', fingerprint);
  assert.equal(inboxFingerprint(note), fingerprint);
  assert.match(note, /status: draft # keep/u);
  assert.match(note, /\n    Cafe\u0301\u00a0menu\n$/u);
  assert.doesNotMatch(note, /import_source_file/u);
  assert.throws(() => importedInboxNote({ ...draft, markdown: '---\nstatus: [draft,\n---\nText' }, 'Original.md', file, 'markdown', fingerprint), /Fix the draft/u);
});

test('fingerprints match across split reads but detect changed file contents', async () => {
  const bytes = new Uint8Array(600_007).fill(42);
  async function hash(partSize) {
    let position = 0;
    return fingerprintFile(bytes.length, async (into) => {
      const chunk = bytes.subarray(position, position + Math.min(into.length, partSize));
      into.set(chunk);
      position += chunk.length;
      return chunk.length;
    }, signal);
  }
  const first = await hash(8000);
  assert.equal(first, await hash(333_333));
  bytes[510_000] = 43;
  assert.notEqual(first, await hash(8000));
  await assert.rejects(fingerprintFile(10, async () => null, signal), /ended/);
});
