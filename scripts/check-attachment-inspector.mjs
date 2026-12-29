import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { after, test } from 'node:test';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  plugins: [svelte()],
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, ws: false, watch: null },
});
after(() => server.close());
const { scanAttachments } = await server.ssrLoadModule('/src/lib/attachment-inspector.ts');
const { normalizeTreePreferences } = await server.ssrLoadModule('/src/lib/vault-organization.ts');
const { DesktopVault } = await server.ssrLoadModule('/src/lib/vault.ts');
const { checksumFile } = await server.ssrLoadModule('/src/lib/file-fingerprint.ts');

function fixture(notes, attachments, { unreadableFolders = [], onRead, fingerprintAttachments = true } = {}) {
  const sized = [];
  const opened = [];
  const closed = [];
  return {
    sized, opened, closed,
    attachmentIdentity: DesktopVault.prototype.attachmentIdentity,
    digestAttachment: DesktopVault.prototype.digestAttachment,
    async changeFileExists(path) { return attachments[path] != null; },
    storageCapabilities: { writeBases: true, recordAudio: true, fingerprintAttachments },
    async list() {
      return {
        entries: [
          ...Object.keys(notes).map((path) => ({ path, kind: 'note' })),
          ...Object.keys(attachments).map((path) => ({ path, kind: 'attachment' })),
        ],
        skippedFolders: unreadableFolders.length, unreadableFolders,
      };
    },
    async readNote(path) {
      if (notes[path] === null) throw new Error('Unreadable note');
      return notes[path];
    },
    async attachmentSize(path) {
      sized.push(path);
      if (attachments[path] === null) throw new Error('Missing attachment');
      return attachments[path].length;
    },
    async openAttachmentReadOnly(path) {
      opened.push(path);
      const data = attachments[path];
      let offset = 0;
      return {
        async read(buffer) {
          // Exercise short reads within a fixed-size fingerprint chunk.
          const length = Math.min(buffer.length, data.length - offset, 100_000);
          buffer.set(data.subarray(offset, offset + length));
          offset += length;
          onRead?.();
          return length || null;
        },
        async stat() { return { isFile: true, size: data.length, mtime: new Date(0) }; },
        async close() { closed.push(path); },
      };
    },
  };
}

test('scans vault-wide links, embeds, aliases, and current drafts', async () => {
  const vault = fixture({
    'Notes/Start.md': '# Outdated on disk\n\n![[old.png]]',
    'Notes/Target.md': '\uFEFF---\r\naliases: [Section note]\r\n---\r\n# Parent\r\n## Child\r\n\r\nParagraph. ^block-id',
    'Nested/More.md': '[[assets/sound.mp3|Listen]]',
  }, {
    'assets/diagram one.svg': Buffer.from('svg'),
    'assets/figure.png': Buffer.from('figure'),
    'assets/doc.pdf': Buffer.from('pdf'),
    'assets/sound.mp3': Buffer.from('audio'),
    'assets/unused.txt': Buffer.from('text'),
  });
  const drafts = new Map([['Notes/Start.md', `---
example: "![[property.png]]"
---
# Current draft

![Diagram][diagram] ![[figure.png|320]]
[Document](../assets/doc.pdf#page=2)

[diagram]: ../assets/diagram%20one.svg

![[Section note#Parent#Child]] ![[Target#^block-id]] ![[#Current draft]]
![[Target#No heading]] ![[Target#^no-block]]
![[missing.png|300]]
![Missing](missing.png)
![Remote](https://example.org/remote.png) ![CDN](//example.org/cdn.png)
![Data](data:image/gif;base64,R0lGODlh)
[Ordinary missing link](ordinary-missing.pdf)

\`![[code.png]]\`

\`\`\`md
![Fenced](fenced.png)
\`\`\`

%% hidden ![[comment.png]] %%
`]]);
  const report = await scanAttachments(vault, drafts, new AbortController().signal);
  assert.equal(report.notes, 3);
  assert.equal(report.attachments, 5);
  assert.deepEqual(report.unused, ['assets/unused.txt']);
  assert.deepEqual(report.skipped, { folders: 0, notes: 0, attachments: 0 });
  assert.deepEqual(report.broken.map(({ path, target, reason, count }) => [path, target, reason, count]), [
    ['Notes/Start.md', 'Target#No heading', 'Heading not found', 1],
    ['Notes/Start.md', 'Target#^no-block', 'Block not found', 1],
    ['Notes/Start.md', 'missing.png', 'Target could not be resolved', 2],
  ]);
});

test('groups byte-identical attachments across folders, but only offers eligible copies for consolidation', async () => {
  const bytes = Buffer.alloc(512 * 1024 + 30, 3);
  const different = Buffer.from(bytes);
  different[different.length - 1] = 4;
  const vault = fixture({ 'Unreadable.md': null }, {
    'A/first.png': bytes, 'B/second.webp': bytes, 'C/different.png': different,
    'D/single.png': Buffer.from('small'), 'E/missing.zip': null, 'F/file.txt': bytes,
    'G/report.pdf': Buffer.from('pdf'), 'H/report.pdf': Buffer.from('pdf'),
    'I/archive.zip': Buffer.alloc(1024 * 1024, 1), 'J/archive.zip': Buffer.alloc(1024 * 1024, 1),
  }, { unreadableFolders: ['Private'] });
  const report = await scanAttachments(vault, new Map(), new AbortController().signal);
  assert.equal(report.duplicatesChecked, true);
  assert.deepEqual(report.duplicates, [
    { size: 1024 * 1024, paths: ['I/archive.zip', 'J/archive.zip'], keep: 'I/archive.zip' },
    { size: bytes.length, paths: ['A/first.png', 'B/second.webp', 'F/file.txt'], keep: undefined },
    { size: 3, paths: ['G/report.pdf', 'H/report.pdf'], keep: 'G/report.pdf' },
  ]);
  assert.deepEqual(report.skipped, { folders: 1, notes: 1, attachments: 1 });
  assert.deepEqual(vault.opened, [
    'A/first.png', 'B/second.webp', 'C/different.png', 'F/file.txt',
    'G/report.pdf', 'H/report.pdf', 'I/archive.zip', 'J/archive.zip',
  ]);
  assert.deepEqual(vault.closed, vault.opened);
});

test('keeps checking references when storage cannot fingerprint attachments', async () => {
  const bytes = Buffer.from('image');
  const vault = fixture({ 'Start.md': '![[A.png]] ![[Missing.png]]' }, { 'A.png': bytes, 'B.png': bytes },
    { fingerprintAttachments: false });
  const report = await scanAttachments(vault, new Map(), new AbortController().signal);
  assert.equal(report.duplicatesChecked, false);
  assert.deepEqual(report.duplicates, []);
  assert.deepEqual(report.broken.map(({ target }) => target), ['Missing.png']);
  assert.deepEqual(report.unused, ['B.png']);
  assert.deepEqual(report.skipped, { folders: 0, notes: 0, attachments: 0 });
  assert.deepEqual(vault.sized, []);
  assert.deepEqual(vault.opened, []);
});

test('reports distinct broken embed reasons for the same target text', async () => {
  const vault = fixture({
    'Notes/Start.md': '![[Shared#Gone]] ![Image](Shared#Gone) ![[Shared#Gone]]',
    'Reference/Shared.md': '# Present',
  }, {});
  const report = await scanAttachments(vault, new Map(), new AbortController().signal);
  assert.deepEqual(report.broken.map(({ target, reason, count }) => [target, reason, count]), [
    ['Shared#Gone', 'Heading not found', 2],
    ['Shared#Gone', 'Target could not be resolved', 1],
  ]);
});

test('cancellation closes the current image and prevents scanning more files', async () => {
  const job = new AbortController();
  const vault = fixture({}, { 'A.png': Buffer.alloc(1), 'B.png': Buffer.alloc(1) }, { onRead: () => job.abort() });
  await assert.rejects(scanAttachments(vault, new Map(), job.signal), { name: 'AbortError' });
  assert.deepEqual(vault.opened, ['A.png']);
  assert.deepEqual(vault.closed, vault.opened);
});

test('saved project settings preserve a valid interval and default to manual', () => {
  assert.equal(normalizeTreePreferences(null).attachmentCheckMinutes, 0);
  assert.equal(normalizeTreePreferences({ attachmentCheckMinutes: 15 }).attachmentCheckMinutes, 15);
  assert.equal(normalizeTreePreferences({ attachmentCheckMinutes: '15' }).attachmentCheckMinutes, 0);
});

test('checksums match standard SHA-256 for empty and multi-chunk files', async () => {
  for (const data of [Buffer.alloc(0), Buffer.alloc(1024 * 1024 + 13, 42)]) {
    const vault = fixture({}, { 'file.pdf': data });
    const file = await vault.openAttachmentReadOnly('file.pdf');
    assert.equal(await checksumFile(data.length, file.read, new AbortController().signal),
      createHash('sha256').update(data).digest('hex'));
    await file.close();
  }
});
