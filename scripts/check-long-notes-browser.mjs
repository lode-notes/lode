import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

test('long vault notes are editable during indexing and before the split preview finishes', { timeout: 60_000 }, async () => {
  const outDir = process.env.LODE_TEST_LONG_NOTES_DIST;
  const options = { host: '127.0.0.1', port: 0, strictPort: false };
  const server = outDir ? await preview({ build: { outDir }, preview: options }) : await createServer({ server: options });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    const executablePath = process.env.LODE_TEST_BROWSER;
    browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const root = '/Projects/Obsidian fixture';
      const paragraph = 'Field notes with observations, **emphasis**, and `source text`.\r\n\r\n';
      const journal = '\ufeff---\r\naliases: [Field journal]\r\n---\r\n# First page\r\n\r\n' + paragraph.repeat(2200) + '## End of journal\r\n';
      const archive = '# Archive starts\r\n\r\n- [ ] Fixture task\r\n\r\n' + paragraph.repeat(2200) + '## Archive conclusion\r\n\r\n[[Field journal]]\r\n';
      const files = new Map([['01 Journal.md', journal], ['02 Archive.md', archive], ['03 Quick.md', '# Quick note\n']]);
      const encoder = new TextEncoder();
      const decoder = new TextDecoder();
      const handles = new Map();
      const reads = new Map();
      let archiveOpening = false;
      let releaseArchive;
      const archiveRead = new Promise((resolve) => { releaseArchive = resolve; });
      let nextHandle = 0;
      const pathOf = (path) => path.slice(root.length + 1);
      const info = { isFile: true, isDirectory: false, isSymlink: false };
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: () => 1,
        invoke: async (command, args = {}) => {
          const path = args.path && pathOf(args.path);
          switch (command) {
            case 'select_project_folder': return root;
            case 'plugin:path|join': return args.paths.join('/');
            case 'plugin:fs|read_dir': return [...files.keys()].map((name) => ({ name, ...info }));
            case 'plugin:fs|read_file':
              reads.set(path, (reads.get(path) ?? 0) + 1);
              if (path === '02 Archive.md') await archiveRead;
              return encoder.encode(files.get(path));
            case 'plugin:fs|stat':
              if (path === '02 Archive.md') archiveOpening = true;
              return { ...info, mtime: null, size: files.get(path)?.length ?? 0 };
            case 'plugin:fs|exists': return files.has(path);
            case 'save_project_text': {
              const current = files.get(path);
              if (current !== args.previous) return current;
              files.set(path, args.markdown);
              return null;
            }
            case 'plugin:fs|open':
              if (!args.options?.createNew || files.has(path)) throw new Error(`Unexpected open: ${path}`);
              files.set(path, '');
              handles.set(++nextHandle, path);
              return nextHandle;
            case 'plugin:fs|write': {
              const name = handles.get(args.rid);
              files.set(name, files.get(name) + decoder.decode(Uint8Array.from(args.data)));
              return args.data.length;
            }
            case 'plugin:resources|close': handles.delete(args.rid); return;
            case 'plugin:fs|rename': {
              const from = pathOf(args.oldPath);
              files.set(pathOf(args.newPath), files.get(from));
              files.delete(from);
              return;
            }
            case 'plugin:event|listen': return 1;
            default: return null;
          }
        },
      };

      // Let the real worker run, but hold selected replies to show which results the UI can work without.
      const paused = new Set(['analyze', 'render']);
      const replies = new Map();
      window.Worker = class extends Worker {
        constructor(url, options) {
          super(url, options);
          if (!String(url).includes('note-analysis-worker')) return;
          super.addEventListener('message', (event) => {
            const kind = event.data.result?.kind;
            if (!paused.has(kind)) return;
            event.stopImmediatePropagation();
            const reply = () => this.dispatchEvent(new MessageEvent('message', { data: event.data }));
            replies.set(kind, [...(replies.get(kind) ?? []), reply]);
          });
        }
      };
      window.indexFixture = {
        saved: (name) => files.get(name),
        reads: (name) => reads.get(name) ?? 0,
        archiveOpening: () => archiveOpening,
        releaseArchive,
        replies: (kind) => replies.get(kind)?.length ?? 0,
        release: (kind) => {
          paused.delete(kind);
          replies.get(kind)?.forEach((reply) => reply());
          replies.delete(kind);
        },
      };
    });
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('button', { name: 'Open project', exact: true }).click();
    await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
    const editor = page.locator('.document-pane[data-active] .cm-content');
    const outline = page.getByRole('navigation', { name: 'Table of contents' });
    const endOfJournal = outline.getByRole('button', { name: 'Heading level 2 End of journal', exact: true });
    await editor.getByText('First page', { exact: true }).waitFor();
    await page.waitForFunction(() => window.indexFixture.replies('analyze') > 0);
    assert.equal(await endOfJournal.count(), 0);
    const journalWords = await page.evaluate(() => `${new Intl.NumberFormat().format(17608)} words`);
    await page.getByText(journalWords, { exact: true }).waitFor();

    await page.waitForFunction(() => window.indexFixture.reads('02 Archive.md') === 1);
    await page.getByRole('button', { name: '02 Archive', exact: true }).click();
    await page.waitForFunction(() => window.indexFixture.archiveOpening());
    assert.deepEqual(await page.evaluate(() => [
      window.indexFixture.reads('02 Archive.md'),
      window.indexFixture.reads('03 Quick.md'),
    ]), [1, 0], 'Opening shares the in-progress read and background reads do not fill the queue');
    await page.evaluate(() => window.indexFixture.releaseArchive());
    await editor.getByText('Archive starts', { exact: true }).waitFor();
    await editor.press('Control+Home');
    await editor.press('End');
    await page.keyboard.insertText(' here');
    await page.waitForFunction(() => window.indexFixture.saved('02 Archive.md').startsWith('# Archive starts here\r\n'));
    await page.getByRole('button', { name: '03 Quick', exact: true }).click();
    await editor.getByText('Quick note', { exact: true }).waitFor();
    await editor.press('Control+End');
    await page.keyboard.insertText('Editing while indexing');
    await editor.getByText('Editing while indexing', { exact: true }).waitFor();
    await page.waitForFunction(() => window.indexFixture.saved('03 Quick.md').includes('Editing while indexing'));

    await page.getByRole('tab', { name: 'Search', exact: true }).click();
    const search = page.getByRole('textbox', { name: 'Search project', exact: true });
    const results = page.getByRole('list', { name: 'Search results', exact: true });
    await search.fill('linksto:"01 Journal.md"');
    await page.evaluate(() => window.indexFixture.release('analyze'));
    await results.getByRole('button', { name: /02 Archive\.md/u }).waitFor();
    await page.getByRole('tab', { name: '02 Archive', exact: true }).click();
    await outline.getByRole('button', { name: 'Heading level 1 Archive starts here', exact: true }).waitFor();
    await page.getByRole('tab', { name: '01 Journal', exact: true }).click();
    await endOfJournal.click();
    await editor.getByText(/End of journal/u).waitFor();

    await page.getByRole('tab', { name: '03 Quick', exact: true }).click();
    await page.getByRole('button', { name: 'Command palette', exact: true }).click();
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    const paletteQuery = palette.getByRole('combobox', { name: 'Search the command palette' });
    await paletteQuery.fill('>Switch to Split');
    await palette.getByRole('option').filter({ hasText: 'Switch to Split' }).waitFor();
    await paletteQuery.press('Enter');
    await page.getByRole('tab', { name: '02 Archive', exact: true }).click();
    const preview = page.getByRole('article', { name: 'Markdown preview' });
    await editor.getByText('# Archive starts here', { exact: true }).waitFor();
    await page.waitForFunction(() => window.indexFixture.replies('render') > 0);
    assert.equal(await preview.getByText('Rendering preview…', { exact: true }).count(), 1);
    await editor.press('Control+Home');
    await editor.press('End');
    await page.keyboard.insertText(' again');
    await editor.getByText('# Archive starts here again', { exact: true }).waitFor();
    await outline.getByRole('button', { name: 'Heading level 1 Archive starts here again', exact: true }).waitFor();
    await page.waitForFunction(() => window.indexFixture.replies('render') > 1);
    await page.evaluate(() => window.indexFixture.release('render'));
    await preview.getByRole('heading', { name: 'Archive starts here again', exact: true }).waitFor();
    assert.equal(await preview.getByRole('heading', { name: 'Archive starts here', exact: true }).count(), 0);
    await preview.getByRole('checkbox', { name: 'Task complete' }).check();
    await page.waitForFunction(() => window.indexFixture.saved('02 Archive.md').includes('- [x] Fixture task\r\n'));
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
