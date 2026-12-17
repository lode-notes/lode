import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

function samplePdf() {
  const stream = 'BT /F1 18 Tf 72 700 Td (Inbox PDF example) Tj ET\n';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Length ' + stream.length + ' >>\nstream\n' + stream + 'endstream',
    '<< /Title (PDF fixture title) /Author (PDF fixture author) >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const at = pdf.length;
    pdf += (index + 1) + ' 0 obj\n' + object + '\nendobj\n';
    return String(at).padStart(10, '0') + ' 00000 n \n';
  });
  const xref = pdf.length;
  pdf += 'xref\n0 7\n0000000000 65535 f \n' + offsets.join('') + 'trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n' + xref + '\n%%EOF\n';
  return Buffer.from(pdf);
}

test('imports watched files with saved rules, editable metadata, per-file retry, and durable duplicate detection', { timeout: 90_000 }, async () => {
  const outDir = process.env.LODE_TEST_IMPORT_INBOX_DIST;
  const server = outDir ? await preview({ build: { outDir }, preview: { port: 0 } })
    : await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 } });
    const require = createRequire(import.meta.url);
    await page.route('**/__inbox-fixture/**', (route) => {
      const name = route.request().url().split('/').pop();
      return route.fulfill({ path: require.resolve('pdfjs-dist/legacy/build/' + name), contentType: 'text/javascript' });
    });
    page.setDefaultTimeout(15_000);
    const moduleRequests = [];
    const errors = [];
    page.on('request', (request) => {
      if (/\/(?:ImportInbox-|import-inbox\/)(?:[^/]+\.js|[^/]+\.svelte(?:\.ts)?|[^/]+\.ts)(?:\?|$)/u.test(request.url())) moduleRequests.push(request.url());
    });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const root = 'C:/Import smoke';
      const encoder = new TextEncoder();
      const decoder = new TextDecoder();
      const data = new Map();
      const directories = new Set([root]);
      const opened = new Map();
      const unreadable = new Set();
      let handle = 0;
      let polls = 0;
      let stamp = 0;
      const write = (path, bytes) => data.set(path, { bytes, modified: new Date(Date.UTC(2026, 0, 1) + ++stamp * 1000).toISOString() });
      write(root + '/Home.md', encoder.encode('# Home'));
      const metadata = (path) => {
        const file = data.get(path);
        if (!file && !directories.has(path)) throw new Error('Missing path ' + path);
        return { isFile: Boolean(file), isDirectory: !file, isSymlink: false, size: file?.bytes.length ?? 0,
          mtime: file?.modified ?? '2026-01-01T00:00:00Z', birthtime: '2026-01-01T00:00:00Z' };
      };
      window.fixture = {
        read: (name) => data.has(root + '/' + name) ? decoder.decode(data.get(root + '/' + name).bytes) : null,
        write: (name, source) => write(root + '/' + name, encoder.encode(source)),
        failOnce: (name) => unreadable.add(root + '/' + name),
        polls: () => polls,
      };
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        convertFileSrc: (name) => location.origin + '/__inbox-fixture/' + name,
        invoke: async (command, args = {}) => {
          const { path, rid } = args;
          switch (command) {
            case 'prepare_pdf_engine': return (await fetch('/__inbox-fixture/pdf.worker.min.mjs')).arrayBuffer();
            case 'plugin:dialog|open': return root;
            case 'plugin:path|join': return args.paths.join('/').replace(/\\/g, '/');
            case 'plugin:event|listen': return 1;
            case 'plugin:fs|exists': return directories.has(path) || data.has(path);
            case 'plugin:fs|mkdir': directories.add(path); return;
            case 'plugin:fs|read_dir':
              if (path === root + '/Drop') polls++;
              return [...directories, ...data.keys()].filter((key) => key.startsWith(path + '/'))
                .map((key) => ({ name: key.slice(path.length + 1), ...metadata(key) }))
                .filter(({ name }) => !name.includes('/'));
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return metadata(path);
            case 'plugin:fs|fstat': return metadata(opened.get(rid).path);
            case 'plugin:fs|read_file': return [...data.get(path).bytes];
            case 'plugin:fs|open':
              if (unreadable.delete(path)) throw new Error('Temporarily unavailable');
              if (args.options?.createNew) {
                if (data.has(path)) throw new Error('File exists');
                write(path, new Uint8Array());
              }
              metadata(path);
              opened.set(++handle, { path, at: 0 });
              return handle;
            case 'plugin:fs|read': {
              const file = opened.get(rid);
              const bytes = data.get(file.path).bytes.slice(file.at, file.at + args.len);
              file.at += bytes.length;
              const count = new Uint8Array(8);
              new DataView(count.buffer).setBigUint64(0, BigInt(bytes.length));
              return [...bytes, ...count];
            }
            case 'plugin:fs|write': {
              const file = opened.get(rid);
              const prior = data.get(file.path).bytes;
              const bytes = new Uint8Array(prior.length + args.data.length);
              bytes.set(prior);
              bytes.set(args.data, prior.length);
              write(file.path, bytes);
              return args.data.length;
            }
            case 'plugin:resources|close': opened.delete(rid); return;
            case 'plugin:fs|remove': data.delete(path); return;
            case 'plugin:fs|rename':
              data.set(args.newPath, data.get(args.oldPath));
              data.delete(args.oldPath);
              return;
            default: return null;
          }
        },
      };
    });
    const run = async (name) => {
      await page.keyboard.press('Control+Shift+P');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option', { name: new RegExp(`^${name}(?: |$)`, 'u') }).click();
    };
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('button', { name: 'Open project', exact: true }).click();
    await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
    await page.locator('.cm-content').filter({ hasText: 'Home' }).first().waitFor();
    await run('Manage plugins');
    const inbox = page.getByRole('dialog', { name: 'Import Inbox' });
    const official = page.getByRole('dialog', { name: 'Official plugins' });
    await official.getByRole('button', { name: /^Installed/ }).click();
    await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Import Inbox/ }).click();
    const settings = official.getByRole('article', { name: 'Import Inbox' });
    await settings.getByRole('button', { name: 'Settings for Import Inbox' }).click();
    await settings.getByLabel('Watched folder').fill('Drop');
    await settings.getByRole('button', { name: 'Watch folder', exact: true }).click();
    await settings.getByRole('button', { name: 'Pause watching', exact: true }).click();
    await settings.getByRole('button', { name: 'Add rule' }).click();
    await settings.getByLabel('Rule name').fill('Web clips');
    await settings.getByLabel('File type').selectOption('html');
    await settings.getByLabel('Filename starts with').fill('web-');
    await settings.getByLabel('Destination folder').fill('Clippings');
    await settings.getByRole('button', { name: 'Save rule' }).click();
    await settings.getByLabel('Prepare matching files automatically').check();
    await settings.getByRole('button', { name: 'Resume watching', exact: true }).click();
    await official.getByRole('button', { name: 'Close dialog' }).click();
    const html = '<title>Original title</title><meta name="author" content="A. Author"><h1>Article</h1><p>Hello <strong>Cafe\u0301&nbsp;menu</strong>.</p>';
    await page.evaluate((source) => {
      window.fixture.write('Drop/web-page.html', source);
      window.fixture.write('Drop/retry.txt', 'Try again');
      window.fixture.failOnce('Drop/retry.txt');
      window.fixture.write('Drop/Draft.part', 'unfinished copy');
    }, html);
    const polls = await page.evaluate(() => window.fixture.polls());
    await page.waitForFunction((before) => window.fixture.polls() >= before + 2, polls);
    await run('Open Import Inbox');
    const queue = inbox.getByRole('navigation', { name: 'Import queue' });
    await queue.getByRole('button', { name: 'web-page.html Needs review' }).click();
    assert.equal(await inbox.getByLabel('Destination folder').inputValue(), 'Clippings');
    assert.match(await inbox.getByLabel('Review Markdown').inputValue(), /Hello \*\*Café menu\*\*\./u);
    await inbox.getByText('Extracted metadata', { exact: true }).click();
    assert.equal(await inbox.getByLabel('Document title').inputValue(), 'Original title');
    assert.equal(await inbox.getByLabel('Author', { exact: true }).inputValue(), 'A. Author');
    await inbox.getByLabel('Document title').fill('Reviewed title');
    await inbox.getByLabel('Destination folder').fill('Reviewed/Clips');
    await inbox.getByLabel('Note name').fill('Saved article');
    assert.equal(await page.evaluate(() => window.fixture.read('Reviewed/Clips/Saved article.md')), null);
    await inbox.getByRole('button', { name: 'Import as note' }).click();
    await inbox.getByRole('button', { name: 'Open imported note' }).waitFor();
    const saved = await page.evaluate(() => window.fixture.read('Reviewed/Clips/Saved article.md'));
    assert.match(saved, /import_title: Reviewed title/u);
    assert.match(saved, /lode_import_fingerprint: [\da-f]{64}/u);
    assert.match(saved, /\.\.\/\.\.\/Drop\/web-page\.html/u);
    await queue.getByRole('button', { name: 'retry.txt Failed' }).click();
    await inbox.getByText('Temporarily unavailable', { exact: false }).waitFor();
    await inbox.getByRole('button', { name: 'Retry this file' }).click();
    assert.equal(await inbox.getByLabel('Review Markdown').inputValue(), 'Try again');
    assert.equal(await queue.getByText('Draft.part').count(), 0);
    await inbox.locator('input[type=file]').setInputFiles({ name: 'staged.txt', mimeType: 'text/plain', buffer: Buffer.from('From file picker') });
    await queue.getByRole('button', { name: /^staged\.txt/u }).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.read('Drop/staged.txt')), 'From file picker');
    await inbox.locator('input[type=file]').setInputFiles({ name: 'guide.pdf', mimeType: 'application/pdf', buffer: samplePdf() });
    await queue.getByRole('button', { name: /^guide\.pdf/u }).waitFor();
    await inbox.getByRole('button', { name: 'Scan now' }).click();
    await queue.getByRole('button', { name: 'guide.pdf Needs review' }).click();
    assert.match(await inbox.getByLabel('Review Markdown').inputValue(), /Inbox PDF example/u);
    await inbox.getByText('Extracted metadata', { exact: true }).click();
    assert.equal(await inbox.getByLabel('Document title').inputValue(), 'PDF fixture title');
    await inbox.getByRole('button', { name: 'Close dialog' }).click();
    await run('Open Import Inbox');
    assert.equal(await inbox.getByLabel('Watched folder').inputValue(), 'Drop');
    await inbox.getByRole('button', { name: 'Conversion rules' }).click();
    await inbox.getByText('Web clips', { exact: true }).waitFor();
    await page.evaluate((source) => window.fixture.write('Drop/web-copy.html', source), html);
    await inbox.getByRole('button', { name: 'Scan now' }).click();
    await inbox.getByRole('button', { name: 'Scan now' }).click();
    await queue.getByRole('button', { name: 'web-copy.html Duplicate' }).click();
    await inbox.getByRole('button', { name: 'Open imported note' }).click();
    await page.getByRole('button', { name: 'Saved article', exact: true }).first().waitFor();
    assert.equal(await page.evaluate(() => window.fixture.read('Drop/web-page.html')), html);
    assert.ok(moduleRequests.length > 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
