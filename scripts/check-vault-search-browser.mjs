import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

test('vault search links the sidebar, editor, saved searches, and query blocks', { timeout: 60_000 }, async () => {
  const outDir = process.env.LODE_TEST_SEARCH_DIST;
  const server = outDir ? await preview({ build: { outDir }, preview: { port: 0 } })
    : await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', '# Search dashboard\n\n' +
        '[[Atlas launch]] · [Guide](Writing/Paste%20to%20Markdown.md) · [[#Search dashboard]] · [[Missing]]\n\n' +
        '```query\nlinksfrom:query:(file:"Start here.md") [status:ready] tag:#work\n```\n\n' +
        '- [1:23](<https://example.com/lecture.webm#t=83> "Lode caption") Circumpolar constellations\n');
      localStorage.setItem('lode.sample-notes.v1.Writing/Wiki links.md',
        '---\r\nstatus: Ready\r\ntags: [work/atlas]\r\naliases: [Atlas launch]\r\n---\r\n# Atlas\r\n\r\n- [ ] Confirm NASA launch\r\n\r\n[[Daily notes]]');
      localStorage.setItem('lode.sample-notes.v1.Daily notes.md', 'a'.repeat(85));
      window.open = (url) => { window.captionDestination = url; return null; };
    });
    await page.goto(server.resolvedUrls.local[0]);
    const embedded = page.getByRole('region', { name: 'Embedded project search' });
    await embedded.getByRole('button', { name: /Wiki links\.md/ }).waitFor();
    await embedded.getByRole('button', { name: 'Open in Search', exact: true }).click();
    const search = page.getByRole('textbox', { name: 'Search project', exact: true });
    assert.equal(await search.inputValue(), 'linksfrom:query:(file:"Start here.md") [status:ready] tag:#work');
    const results = page.getByRole('list', { name: 'Search results', exact: true });
    await results.getByRole('button', { name: 'Wiki links.md Writing' }).waitFor();
    await page.getByRole('button', { name: 'Command palette', exact: true }).click();
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>Search outgoing links');
    await page.getByRole('option', { name: /^Search outgoing links/ }).click();
    const outgoing = 'match-case:linksfrom:"Start here.md"';
    assert.equal(await search.inputValue(), outgoing);
    await results.getByRole('button', { name: 'Paste to Markdown.md Writing' }).waitFor();
    assert.deepEqual(await results.locator('.file strong').allTextContents(), ['Paste to Markdown.md', 'Wiki links.md']);
    await search.fill('linksfrom:(/^start here\\.md$/i OR "Writing/Wiki links.md") -linksfrom:"Start here.md"');
    await results.getByRole('button', { name: 'Daily notes.md', exact: true }).waitFor();
    assert.deepEqual(await results.locator('.file strong').allTextContents(), ['Daily notes.md']);
    await search.fill(outgoing);
    await results.getByRole('button', { name: 'Wiki links.md Writing' }).waitFor();
    await page.locator('.document-pane[data-active] .cm-content').press('Control+End');
    await page.keyboard.insertText('\n\n[[Daily notes]]');
    await results.getByRole('button', { name: 'Daily notes.md', exact: true }).waitFor();
    const query = 'path:Writing/ task-todo:NASA';
    await search.fill(query);
    await results.locator('mark').getByText('NASA', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Bookmark search', exact: true }).click();
    await results.getByRole('button', { name: /Confirm NASA launch/ }).click();
    await page.waitForFunction(() => window.getSelection()?.toString() === 'NASA');
    await page.keyboard.press('Control+Shift+F');
    assert.equal(await search.inputValue(), '"NASA"');
    await page.getByRole('tab', { name: 'Bookmarks' }).click();
    await page.getByRole('button', { name: query + ' Project search', exact: true }).click();
    const searchTab = page.getByRole('region', { name: 'Search tab', exact: true });
    const tabQuery = searchTab.getByRole('textbox', { name: 'Search query' });
    assert.equal(await tabQuery.inputValue(), query);
    const savedMatch = searchTab.getByRole('button', { name: /Confirm NASA launch/ });
    await savedMatch.waitFor();
    await tabQuery.fill('(');
    await searchTab.getByText('Showing the last successful results.', { exact: true }).waitFor();
    await savedMatch.click();
    await page.waitForFunction(() => window.getSelection()?.toString() === 'NASA');
    await page.getByRole('tab', { name: 'Search: (', exact: true }).click();
    assert.equal(await tabQuery.inputValue(), '(');
    await savedMatch.waitFor();
    await tabQuery.fill('file:Daily');
    await searchTab.getByRole('button', { name: 'Daily notes.md', exact: true }).waitFor();
    assert.equal(await savedMatch.count(), 0);
    await page.getByRole('button', { name: 'Edit saved search', exact: true }).click();
    await page.getByRole('textbox', { name: 'Saved search name' }).fill('Atlas Sources');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await tabQuery.fill('linksto:saved:"Atl');
    await page.getByRole('list', { name: 'Saved search suggestions' }).getByText('Atlas Sources', { exact: true }).waitFor();
    await tabQuery.press('ArrowDown');
    await tabQuery.press('Enter');
    assert.equal(await tabQuery.inputValue(), 'linksto:saved:"Atlas Sources"');
    await searchTab.getByRole('button', { name: 'Start here.md', exact: true }).waitFor();
    await page.getByRole('button', { name: 'Edit saved search', exact: true }).click();
    await page.getByRole('tabpanel', { name: 'Bookmarks' }).getByRole('textbox', { name: 'Search query' }).fill('file:"Daily notes.md"');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await searchTab.getByRole('button', { name: 'Wiki links.md Writing/Wiki links.md', exact: true }).waitFor();
    await page.getByRole('tab', { name: 'Search', exact: true }).click();
    await search.fill('linksfrom:"Writing/Wiki');
    await page.getByRole('list', { name: 'Note link suggestions' }).getByRole('button', { name: 'Writing/Wiki links.md' }).click();
    assert.equal(await search.inputValue(), 'linksfrom:"Writing/Wiki links.md"');
    await results.getByRole('button', { name: 'Daily notes.md', exact: true }).waitFor();
    await search.fill('file:Daily');
    await page.getByRole('button', { name: 'Open in Search Tab', exact: true }).click();
    await searchTab.getByRole('button', { name: 'Daily notes.md', exact: true }).waitFor();
    await search.fill('(');
    await page.getByText('Expected a search term', { exact: false }).waitFor();
    await search.fill('file:Daily content:/(a+)+b/');
    await page.getByText('Search stopped taking too long.', { exact: false }).waitFor({ timeout: 10_000 });
    await search.fill('path:Writing/ heading:Atlas');
    await results.locator('mark').getByText('Atlas', { exact: true }).waitFor();
    await search.fill('path:Writing/ task-todo:NASA');
    await results.getByRole('button', { name: /Confirm NASA launch/ }).click();
    await page.waitForFunction(() => window.getSelection()?.toString() === 'NASA');
    await page.keyboard.type('ORBIT');
    await page.keyboard.press('Control+Shift+F');
    await search.fill('task-todo:ORBIT');
    await results.locator('mark').getByText('ORBIT', { exact: true }).waitFor();
    await search.fill('circumpolar');
    await results.getByRole('button', { name: /1:23.*Circumpolar/ }).click();
    await page.waitForFunction(() => window.captionDestination === 'https://example.com/lecture.webm#t=83');
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('block queries can be built, browsed, and updated offline', { timeout: 90_000 }, async () => {
  const outDir = process.env.LODE_TEST_SEARCH_DIST;
  const server = outDir ? await preview({ build: { outDir }, preview: { port: 0 } })
    : await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(15_000);
    const url = new URL(server.resolvedUrls.local[0]);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', '# Dashboard\n\nLocal approval #decision\n\n' +
        '[[Writing/Wiki links]] · [[Writing/Paste to Markdown]]\n\n' +
        '```query-blocks\n#decision (folder:. OR linksfrom:"Start here.md")\n```');
      localStorage.setItem('lode.sample-notes.v1.Daily notes.md', '# Daily notes\n\nApprove launch #decision\n');
      localStorage.setItem('lode.sample-notes.v1.Writing/Wiki links.md', '# Team meeting\n\n- Approve launch #decision\n- Confirm budget #decision');
      localStorage.setItem('lode.sample-notes.v1.Writing/Paste to Markdown.md', '# More decisions\n\n' +
        Array.from({ length: 20 }, (_, index) => `- Follow-up ${index + 1} #decision`).join('\n'));
    });
    await page.goto(url.href);

    const original = page.getByRole('region', { name: 'Block query', exact: true }).first();
    const local = original.getByRole('button', { name: /Local approval #decision/ });
    await original.getByText('24 blocks', { exact: true }).waitFor();
    const results = original.getByRole('list', { name: 'Matching blocks' });
    assert.equal(await results.getByRole('listitem').count(), 20);
    await original.getByRole('button', { name: 'Show more' }).click();
    await original.getByRole('button', { name: /Confirm budget #decision/ }).waitFor();
    assert.equal(await results.getByRole('listitem').count(), 24);
    await original.getByRole('button', { name: 'Open in Search Tab' }).click();
    const tab = page.getByRole('region', { name: 'Search tab', exact: true });
    const tabLocal = tab.getByRole('button', { name: /Local approval #decision/ });
    await tab.getByText('24 blocks', { exact: true }).waitFor();
    await tabLocal.click();
    await page.waitForFunction(() => window.getSelection()?.toString() === 'Local approval #decision');
    await page.keyboard.insertText('Local approval');
    await original.getByText('23 blocks', { exact: true }).waitFor();
    assert.equal(await local.count(), 0);
    await page.getByRole('tab', { name: /^Search: #decision/ }).click();
    await tab.getByText('23 blocks', { exact: true }).waitFor();
    assert.equal(await tabLocal.count(), 0);
    await page.getByRole('tab', { name: /^Start here/ }).click();

    await page.locator('.cm-content').press('Control+End');
    await page.getByRole('button', { name: 'Command palette', exact: true }).click();
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>Insert block query');
    await page.getByRole('option', { name: /^Insert block query/ }).click();
    const builder = page.getByRole('dialog', { name: 'Insert block query', exact: true });
    await builder.getByLabel('Tag', { exact: true }).fill('#decision');
    await builder.getByLabel('Contains text', { exact: true }).fill('launch');
    await builder.getByLabel('Source folder', { exact: true }).fill('Writing');
    await builder.getByRole('button', { name: 'Insert query', exact: true }).click();
    await builder.waitFor({ state: 'hidden' });

    await page.getByRole('button', { name: 'Note view: Live Preview' }).click();
    await page.getByRole('menuitemradio', { name: 'Read', exact: true }).click();
    await page.getByText('23 blocks', { exact: true }).waitFor();
    const inserted = page.getByRole('region', { name: 'Block query', exact: true }).filter({ hasText: '1 block' });
    const result = inserted.getByRole('button', { name: /Approve launch #decision Writing\/Wiki links\.md · Line 3/ });
    await result.click();
    await page.locator('[data-note-path="Writing/Wiki links.md"]').waitFor();
    await page.waitForFunction(() => window.getSelection()?.toString() === 'Approve launch #decision');
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});

function guidePdf() {
  const stream = 'BT /F1 18 Tf 72 700 Td (Searchable manual excerpt) Tj ET\n';
  const page = '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792]';
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    `${page} >>`, `${page} /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}endstream`,
  ];
  let source = '%PDF-1.4\n';
  const offsets = objects.map((object, index) => {
    const offset = source.length;
    source += `${index + 1} 0 obj\n${object}\nendobj\n`;
    return `${String(offset).padStart(10, '0')} 00000 n \n`;
  });
  return Buffer.from(source + `xref\n0 7\n0000000000 65535 f \n${offsets.join('')}trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${source.length}\n%%EOF\n`);
}

function voiceWav() {
  const wav = Buffer.alloc(44 + 8_000 * 2 * 3);
  wav.write('RIFF'); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(8_000, 24); wav.writeUInt32LE(16_000, 28);
  wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
  wav.write('data', 36); wav.writeUInt32LE(wav.length - 44, 40);
  return wav;
}

test('PDF highlight links round-trip alongside original PDF, OCR, and transcript search results', { timeout: 90_000 }, async () => {
  const outDir = process.env.LODE_TEST_SEARCH_DIST;
  const server = outDir ? await preview({ build: { outDir }, preview: { port: 0 } })
    : await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 } });
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    const require = createRequire(import.meta.url);
    await page.route('**/__search-fixture/*.mjs', (route) => route.fulfill({
      path: require.resolve('pdfjs-dist/legacy/build/' + route.request().url().split('/').pop()), contentType: 'text/javascript',
    }));
    const wav = voiceWav();
    await page.route('**/__search-fixture/voice.wav', (route) => {
      const range = /^bytes=(\d+)-(\d*)$/u.exec(route.request().headers().range ?? '');
      const headers = { 'accept-ranges': 'bytes' };
      if (!range) return route.fulfill({ headers, body: wav, contentType: 'audio/wav' });
      const start = Number(range[1]);
      const end = range[2] ? Math.min(Number(range[2]), wav.length - 1) : wav.length - 1;
      return route.fulfill({ status: 206, headers: { ...headers, 'content-range': `bytes ${start}-${end}/${wav.length}` },
        body: wav.subarray(start, end + 1), contentType: 'audio/wav' });
    });
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(({ pdf, image }) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const library = 'C:/Search library';
      const root = library + '/Search fixture';
      const research = library + '/Research';
      const fieldwork = research + '/Fieldwork';
      const directories = [library, root, research, fieldwork];
      const files = new Map();
      const handles = new Map();
      let serial = 0;
      let timestamp = 0;
      let ocr = 0;
      let resumeEmbeddings;
      let failEmbeddings = false;
      const embeddedPassages = [];
      const embeddingModels = [];
      const aiPlugin = { official: true, blocked: false, sha256: 'a'.repeat(64), settings: {},
        manifest: { id: 'lode-tools.ai', name: 'Lode AI', version: '1.0.0', apiVersion: 15, permissions: ['ai:ask', 'app:trusted'] } };
      localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify([{
        project: root, id: aiPlugin.manifest.id, fingerprint: aiPlugin.sha256, permissions: ['ai:ask'],
      }]));
      let systemPdfOpens = 0;
      const loosePdfPath = 'C:/Outside/Loose guide.pdf';
      const write = (name, value) => files.set(name, { bytes: typeof value === 'string' ? new TextEncoder().encode(value) : Uint8Array.from(value),
        mtime: new Date(Date.UTC(2026, 0, 1) + (++timestamp * 1000)).toISOString() });
      write('Home.md', '# Home');
      write('Related ideas.md', '# Index');
      write('Literal.md', '# Notes\n\nThese are related ideas.');
      write('Route.md', '# Trolley route');
      write('Guide.pdf', pdf);
      write('Screenshot.png', image);
      write('Voice.vtt', 'WEBVTT\n\n00:01.125 --> 00:02.000\nSpoken compass');
      write('Voice.wav', []);
      write(fieldwork + '/Findings.md', '\ufeff# Findings\r\n\r\nA related ideas excerpt.');
      const savedFiles = sessionStorage.getItem('search-fixture-files');
      if (savedFiles) {
        for (const [name, file] of JSON.parse(savedFiles)) files.set(name, { ...file, bytes: Uint8Array.from(file.bytes) });
      }
      const nameOf = (path) => path.startsWith(root + '/') ? path.slice(root.length + 1) : path;
      const stat = (path) => {
        const file = files.get(nameOf(path));
        if (!file && !directories.includes(path)) throw new Error('Missing fixture path ' + path);
        return { isFile: Boolean(file), isDirectory: !file, isSymlink: false, size: file?.bytes.length ?? 0,
          mtime: file?.mtime, birthtime: '2026-01-01T00:00:00Z' };
      };
      window.fixture = { write, ocrCalls: () => ocr, embeddedPassages: () => embeddedPassages, embeddingModels: () => embeddingModels, systemPdfOpens: () => systemPdfOpens,
        resumeEmbeddings: () => resumeEmbeddings(), failEmbeddings: () => { failEmbeddings = true; },
        saveFiles: () => sessionStorage.setItem('search-fixture-files',
          JSON.stringify([...files].map(([name, file]) => [name, { ...file, bytes: [...file.bytes] }]))) };
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        convertFileSrc: (path, protocol) => location.origin + '/__search-fixture/' + (protocol === 'vault-media' ? 'voice.wav' : path),
        invoke: async (command, args = {}, options) => {
          const { path, paths, rid, len, inputs, oldPath, newPath } = args;
          switch (command) {
            case 'select_project_folder': return args.rememberedOnly ? null : args.recent ?? root;
            case 'plugin:dialog|open': return args.options.multiple ? [root] : library;
            case 'loose_file':
              if (args.request.action === 'pick') return { path: loosePdfPath, name: 'Loose guide.pdf', kind: 'pdf' };
              if (args.request.action === 'openDefault') systemPdfOpens++;
              return null;
            case 'read_loose_pdf':
              if (path !== loosePdfPath) throw new Error('Unexpected loose PDF path');
              return pdf;
            case 'open_pdf_attachment': systemPdfOpens++; return null;
            case 'plugin:path|join': return paths.join('/').replace(/\\/gu, '/');
             case 'plugin:event|listen': return 1;
            case 'community_settings': return { enabled: true, safeMode: false };
            case 'community_plugins': return [aiPlugin];
            case 'plugin:fs|read_dir': return [...directories, ...[...files.keys()].map((name) => name.startsWith('C:/') ? name : root + '/' + name)]
              .filter((child) => child.startsWith(path + '/') && !child.slice(path.length + 1).includes('/'))
              .map((child) => ({ name: child.slice(path.length + 1), ...stat(child) }));
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return stat(path);
            case 'plugin:fs|fstat': return stat(handles.get(rid).path);
            case 'plugin:fs|read_file': return [...files.get(nameOf(path)).bytes];
            case 'plugin:fs|open': handles.set(++serial, { path, at: 0 }); return serial;
            case 'plugin:fs|read': {
              const file = handles.get(rid);
              const bytes = files.get(nameOf(file.path)).bytes.slice(file.at, file.at + len);
              file.at += bytes.length;
              const count = new Uint8Array(8);
              new DataView(count.buffer).setBigUint64(0, BigInt(bytes.length));
              return [...bytes, ...count];
            }
            case 'plugin:fs|write': {
              const file = handles.get(rid);
              const bytes = Uint8Array.from(args.data);
              write(nameOf(file.path), bytes);
              return bytes.length;
            }
            case 'save_project_text': {
              const name = nameOf(path);
              const current = new TextDecoder('utf-8', { ignoreBOM: true }).decode(files.get(name)?.bytes);
              if (current !== args.previous) return current;
              write(name, args.markdown);
              return null;
            }
            case 'plugin:fs|rename':
              files.set(nameOf(newPath), files.get(nameOf(oldPath)));
              files.delete(nameOf(oldPath));
              return;
            case 'plugin:resources|close': handles.delete(rid); return;
            case 'prepare_pdf_engine': return (await fetch('/__search-fixture/pdf.worker.min.mjs')).arrayBuffer();
            case 'start_pdf_ocr': return ++serial;
            case 'recognize_pdf_page':
              ocr++;
              return options.headers['x-lode-ocr-width'] === '32' ? 'Pixel glyph' : 'Scanned ledger';
             case 'search_embeddings':
              embeddingModels.push(args.model);
               if (failEmbeddings) throw new Error('Ollama is offline.');
              if (inputs[0] !== 'related ideas') {
                const firstBatch = embeddedPassages.length === 0;
                embeddedPassages.push(...inputs);
                if (firstBatch && !savedFiles) await new Promise((resolve) => { resumeEmbeddings = resolve; });
              }
              return { digest: args.model === 'nomic-embed-text' ? 'fixture' : args.model, embeddings: inputs.map((text) =>
                text === 'related ideas' || text === 'public transport' || text.includes('Searchable manual') || text.includes('Trolley route') ? [1, 0] : [0, 1]) };
            default: return null;
          }
        },
      };
    }, { pdf: [...guidePdf()], image: [...readFileSync(new URL('../src-tauri/icons/32x32.png', import.meta.url))] });
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('button', { name: 'Open project', exact: true }).click();
    await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
    await page.locator('.cm-content').filter({ hasText: 'Home' }).first().waitFor();
    const firstPage = page.locator('canvas[aria-label="PDF page 1"]');
    const files = page.getByRole('navigation', { name: 'Project files' });
    const openLoosePdf = async () => {
      await page.getByRole('button', { name: 'Open project', exact: true }).click();
      await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open file…', exact: true }).click();
    };
    await openLoosePdf();
    const loosePdf = page.getByRole('dialog', { name: 'Loose guide.pdf' });
    await loosePdf.locator('canvas[aria-label="PDF page 1"]').waitFor();
    await loosePdf.getByRole('button', { name: 'Next page' }).click();
    await loosePdf.locator('canvas[aria-label="PDF page 2"]').waitFor();
    assert.equal(await loosePdf.getByRole('button', { name: 'Copy highlight' }).count(), 0);
    await loosePdf.getByRole('button', { name: 'Close', exact: true }).click();

    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const viewer = page.getByRole('combobox', { name: 'PDF viewer', exact: true });
    assert.equal(await viewer.inputValue(), 'lode');
    await viewer.selectOption('system');
    await viewer.press('Escape');
    await files.getByRole('button', { name: 'Guide.pdf', exact: true }).click();
    await page.waitForFunction(() => window.fixture.systemPdfOpens() === 1);
    assert.equal(await firstPage.count(), 0);
    await openLoosePdf();
    await page.waitForFunction(() => window.fixture.systemPdfOpens() === 2);
    assert.equal(await loosePdf.count(), 0);
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await viewer.selectOption('lode');
    await viewer.press('Escape');
    await files.getByRole('button', { name: 'Guide.pdf', exact: true }).click();
    await firstPage.waitFor();
    await page.getByRole('tab', { name: /Home/ }).click();
    const openPalette = page.getByRole('button', { name: 'Command palette', exact: true });
    await openPalette.click();
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByRole('button', { name: 'Attachments', exact: true }).click();
    const paletteSearch = palette.getByRole('combobox', { name: 'Search the command palette' });
    await paletteSearch.fill('scrnshot');
    const preview = palette.getByRole('complementary', { name: 'Result preview' });
    await preview.getByRole('img', { name: 'Screenshot.png' }).waitFor();
    await page.waitForFunction(() => document.querySelector('.palette-preview img')?.naturalWidth === 32);
    await paletteSearch.press('Escape');
    await page.getByRole('tab', { name: 'Search', exact: true }).click();
    const search = page.getByRole('textbox', { name: 'Search project', exact: true });
    const results = page.getByRole('list', { name: 'Search results', exact: true });
    await search.fill('manual');
    await results.getByRole('button', { name: /Page 2 Searchable manual excerpt/ }).click();
    await page.locator('canvas[aria-label="PDF page 2"]').waitFor();

    const copyHighlight = page.getByRole('button', { name: 'Copy highlight', exact: true });
    const readClipboard = async () => (await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n');
    const text = page.locator('.text-layer').getByText('Searchable manual excerpt', { exact: true });
    const glyphs = await text.evaluate((span) => {
      const range = document.createRange();
      range.setStart(span.firstChild, 11);
      range.setEnd(span.firstChild, 17);
      const { left, right, top, height } = range.getBoundingClientRect();
      return { left, right, y: top + height / 2 };
    });
    await page.mouse.move(glyphs.left + .1, glyphs.y);
    await page.mouse.down();
    await page.mouse.move(glyphs.right - .1, glyphs.y, { steps: 8 });
    await page.mouse.up();
    assert.equal(await page.evaluate(() => String(window.getSelection())), 'manual');
    await copyHighlight.click();
    await page.getByText('Highlight copied', { exact: true }).waitFor();
    const quote = await readClipboard();
    assert.match(quote, /^> manual\n\n\[Guide\.pdf · Page 2\]\(<\/Guide\.pdf#page%3D2%26highlight%3D/);
    const copiedBox = await page.locator('.pdf-highlight').getAttribute('style');

    await page.getByRole('button', { name: 'Previous page', exact: true }).click();
    await firstPage.waitFor();
    await page.getByRole('button', { name: 'Select region', exact: true }).click();
    const { x, y, width } = await firstPage.boundingBox();
    await page.mouse.move(x + width * .2, y + 80);
    await page.mouse.down();
    await page.mouse.move(x + width * .5, y + 155, { steps: 8 });
    await page.mouse.up();
    await copyHighlight.click();
    await page.getByText('Highlight copied', { exact: true }).waitFor();
    const region = await readClipboard();
    assert.match(region, /^\[Guide\.pdf · Page 1\]\(<\/Guide\.pdf#page%3D1%26highlight%3D/);
    const regionBox = await page.locator('.pdf-highlight').getAttribute('style');

    await page.getByRole('tab', { name: /Home/ }).click();
    const editor = page.locator('.cm-content');
    await editor.press('Control+End');
    await page.keyboard.insertText('\n\n');
    await page.evaluate((markdown) => navigator.clipboard.writeText(markdown), quote + '\n\n' + region);
    await page.keyboard.press('Control+v');
    await editor.getByText('Guide.pdf · Page 2', { exact: true }).waitFor();
    await editor.getByText('Guide.pdf · Page 2', { exact: true }).click({ modifiers: ['Control'] });
    await page.locator('canvas[aria-label="PDF page 2"]').waitFor();
    assert.equal(await page.locator('.pdf-highlight').getAttribute('style'), copiedBox);
    await page.getByRole('tab', { name: /Home/ }).click();
    await page.getByRole('button', { name: 'Note view: Live Preview' }).click();
    await page.getByRole('menuitemradio', { name: 'Read', exact: true }).click();
    await page.getByRole('link', { name: 'Guide.pdf · Page 1', exact: true }).click();
    await firstPage.waitFor();
    assert.equal(await page.locator('.pdf-highlight').getAttribute('style'), regionBox);

    await openPalette.click();
    await palette.getByRole('button', { name: 'Attachments', exact: true }).click();
    await paletteSearch.fill('Guide.pdf');
    await preview.getByText(/Page [12]/).waitFor();
    await paletteSearch.press('Escape');
    await page.getByRole('button', { name: 'Set up OCR' }).click();
    await page.getByText('Advanced OCR options', { exact: true }).click();
    await page.getByRole('button', { name: 'Use installed Tesseract' }).click();
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await search.fill('ledger');
    await results.getByRole('button', { name: /Page 1 Scanned ledger/ }).click();
    await page.locator('canvas[aria-label="PDF page 1"]').waitFor();
    await search.fill('glyph');
    await results.getByRole('button', { name: /OCR Pixel glyph/ }).click();
    await page.getByRole('img', { name: 'Screenshot.png' }).waitFor();
    await search.fill('compass');
    await results.getByRole('button', { name: /0:01\.125 Spoken compass/ }).click();
    await page.getByRole('heading', { name: 'Voice.wav' }).waitFor();
    await page.waitForFunction(() => Math.abs(document.querySelector('audio')?.currentTime - 1.125) < 0.01).catch(async (error) => {
      const audio = await page.locator('audio').evaluate((element) => ({ time: element.currentTime, state: element.readyState,
        error: element.error?.message, seekable: element.seekable.length }));
      throw new Error(`Audio did not seek (${JSON.stringify(audio)}).`, { cause: error });
    });
    const ocrCalls = await page.evaluate(() => window.fixture.ocrCalls());
    assert.equal(ocrCalls, 2);

    await page.evaluate(() => window.fixture.write('Voice.vtt', 'WEBVTT\n\n00:01.125 --> 00:02.000\nRevised transcript'));
    await page.getByText('Search syntax and options', { exact: true }).click();
    await page.getByRole('button', { name: 'Refresh search index' }).click();
    await search.fill('revised');
    await results.getByRole('button', { name: /0:01\.125 Revised transcript/ }).waitFor();
    assert.equal(await page.evaluate(() => window.fixture.ocrCalls()), ocrCalls);
    await search.fill('related ideas');
    await page.getByText('Local semantic search', { exact: true }).click();
    const combined = page.getByRole('button', { name: 'Search keywords and meaning' });
    await combined.click();
    const keywordHit = results.getByRole('button', { name: 'Related ideas.md', exact: true });
    await keywordHit.waitFor();
    await page.waitForFunction(() => window.fixture.embeddedPassages().length > 0);
    await page.evaluate(() => window.fixture.resumeEmbeddings());
    await results.getByRole('button', { name: /Page 2 Searchable manual excerpt/ }).waitFor();
    await keywordHit.waitFor();
    await results.getByRole('button', { name: 'Literal.md', exact: true }).waitFor();
    await page.evaluate(() => {
      window.fixture.write('Literal.md', '# Revised notes heading\n\nThese are related ideas.');
      window.fixture.saveFiles();
    });
    await page.reload();
    await page.getByRole('button', { name: 'Open project', exact: true }).click();
    await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
    await page.getByRole('tab', { name: 'Search', exact: true }).click();
    await search.fill('related ideas');
    await page.getByText('Local semantic search', { exact: true }).click();
    await combined.click();
    await results.getByRole('button', { name: /Page 2 Searchable manual excerpt/ }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.fixture.embeddedPassages()), ['# Revised notes heading']);

    const newTab = page.locator('.note-tabs').getByRole('button', { name: 'New tab', exact: true });
    await newTab.click();
    await palette.getByRole('button', { name: 'Search by meaning' }).click();
    const modelOptions = palette.locator('summary', { hasText: 'Ollama model' });
    await modelOptions.click();
    await palette.getByText('ollama pull qwen3-embedding:0.6b', { exact: true }).waitFor();
    await modelOptions.click();
    await paletteSearch.fill('public transport');
    const routeHit = palette.getByRole('option', { name: /Route.*Trolley route/ });
    await routeHit.waitFor();
    assert.equal(await page.evaluate(() => window.fixture.embeddingModels().at(-1)), 'qwen3-embedding:0.6b');
    await modelOptions.click();
    await palette.getByRole('textbox', { name: 'Ollama model' }).fill('embeddinggemma');
    await palette.getByRole('button', { name: 'Use this model' }).click();
    await page.waitForFunction(() => window.fixture.embeddingModels().at(-1) === 'embeddinggemma');
    await routeHit.waitFor();
    await paletteSearch.press('Escape');
    await newTab.click();
    await palette.getByRole('button', { name: 'Search by meaning' }).click();
    await palette.getByText('embeddinggemma', { exact: true }).waitFor();

    await page.evaluate(() => window.fixture.failEmbeddings());
    await paletteSearch.fill('related ideas');
    await palette.getByText(/Meaning search is unavailable/).waitFor();
    await palette.getByRole('option', { name: /^Related ideas/ }).waitFor();
    await paletteSearch.press('Escape');
    await combined.click();
    await page.getByText('Meaning search unavailable: Ollama is offline.', { exact: true }).waitFor();
    await keywordHit.waitFor();

    await openPalette.click();
    await palette.getByRole('button', { name: 'All projects', exact: true }).click();
    await paletteSearch.fill('related ideas');
    await palette.getByRole('button', { name: 'Choose project folders…', exact: true }).click();
    const projectGroup = palette.getByRole('group', { name: 'Search fixture', exact: true });
    await projectGroup.getByRole('option', { name: /^Related ideas\.md/ }).waitFor();
    assert.equal(await palette.getByRole('group', { name: 'Research', exact: true }).count(), 0);
    await palette.getByRole('button', { name: 'Choose parent folder…', exact: true }).click();
    const researchGroup = palette.getByRole('group', { name: 'Research', exact: true });
    await researchGroup.getByRole('option', { name: /Findings\.md.*related ideas excerpt/ }).waitFor();
    await paletteSearch.fill('fieldwork/');
    await researchGroup.getByRole('option', { name: /Findings\.md.*Fieldwork\/Findings\.md/ }).waitFor();
    assert.equal(await projectGroup.count(), 0);
    await paletteSearch.fill('related ideas excerpt');
    await researchGroup.getByRole('option', { name: /Findings\.md.*related ideas excerpt/ }).waitFor();
    await paletteSearch.press('Enter');
    await page.waitForFunction(() => window.getSelection()?.toString() === 'related ideas excerpt');
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
