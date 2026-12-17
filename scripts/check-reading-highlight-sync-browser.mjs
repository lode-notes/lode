import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

test('keeps a disabled legacy watch paused, syncs after opt-in, and resumes across reloads', { timeout: 75_000 }, async () => {
  const server = await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage();
    page.setDefaultTimeout(15_000);
    const modules = [];
    const errors = [];
    page.on('request', (request) => { if (request.url().includes('/reading-highlight-sync/')) modules.push(request.url()); });
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const root = 'C:/Reading smoke';
      localStorage.setItem('lode.reading-highlight-sync.v1.' + JSON.stringify(root), 'Exports');
      const dirs = new Set([root]);
      const files = new Map();
      const handles = new Map();
      const encoder = new TextEncoder();
      const decoder = new TextDecoder();
      let stamp = 0;
      let rid = 0;
      const save = (path, bytes) => files.set(path, { bytes, mtime: new Date(Date.UTC(2026, 0, 1) + ++stamp * 1000).toISOString() });
      const info = (path) => {
        const file = files.get(path);
        if (!file && !dirs.has(path)) throw new Error('Missing ' + path);
        return { isFile: Boolean(file), isDirectory: !file, isSymlink: false, size: file?.bytes.length ?? 0,
          mtime: file?.mtime ?? '2026-01-01T00:00:00Z', birthtime: '2026-01-01T00:00:00Z' };
      };
      function write(name, text) {
        const path = root + '/' + name;
        dirs.add(path.slice(0, path.lastIndexOf('/')));
        save(path, encoder.encode(text));
      }
      write('Home.md', '# Home');
      window.fixture = {
        write,
        notes: () => [...files].filter(([path]) => path.startsWith(root + '/Library/Highlights/') && path.endsWith('.md'))
          .map(([path, file]) => ({ name: path.slice(root.length + 1), text: decoder.decode(file.bytes), stamp: file.mtime })),
        snapshot: () => ({ dirs: [...dirs], files: [...files].map(([path, file]) => [path, [...file.bytes]]) }),
        restore: (snapshot) => {
          for (const path of snapshot.dirs) dirs.add(path);
          for (const [path, bytes] of snapshot.files) save(path, Uint8Array.from(bytes));
        },
      };
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        invoke: async (command, args = {}) => {
          const { path, rid: handle } = args;
          switch (command) {
            case 'plugin:dialog|open': return root;
            case 'plugin:path|join': return args.paths.join('/').replaceAll('\\', '/');
            case 'plugin:event|listen': return 1;
            case 'plugin:fs|exists': return files.has(path) || dirs.has(path);
            case 'plugin:fs|mkdir': dirs.add(path); return;
            case 'plugin:fs|read_dir':
              return [...dirs, ...files.keys()].filter((key) => key.startsWith(path + '/') && !key.slice(path.length + 1).includes('/'))
                .map((key) => ({ name: key.slice(path.length + 1), ...info(key) }));
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return info(path);
            case 'plugin:fs|fstat': return info(handles.get(handle).path);
            case 'plugin:fs|read_file': return [...files.get(path).bytes];
            case 'plugin:fs|open':
              if (args.options?.createNew) {
                if (files.has(path)) throw new Error('File exists');
                save(path, new Uint8Array());
              }
              info(path);
              handles.set(++rid, { path, offset: 0 });
              return rid;
            case 'plugin:fs|read': {
              const file = handles.get(handle);
              const bytes = files.get(file.path).bytes.slice(file.offset, file.offset + args.len);
              file.offset += bytes.length;
              const count = new Uint8Array(8);
              new DataView(count.buffer).setBigUint64(0, BigInt(bytes.length));
              return [...bytes, ...count];
            }
            case 'plugin:fs|write': {
              const file = handles.get(handle);
              save(file.path, Uint8Array.from([...files.get(file.path).bytes, ...args.data]));
              return args.data.length;
            }
            case 'plugin:resources|close': handles.delete(handle); return;
            case 'plugin:fs|remove': files.delete(path); return;
            case 'plugin:fs|rename':
              files.set(args.newPath, files.get(args.oldPath));
              files.delete(args.oldPath);
              return;
            default: return null;
          }
        },
      };
    });
    const command = async (name) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option', { name: new RegExp(`^${name}(?: |$)`, 'u') }).click();
    };
    const openProject = async () => {
      await page.getByRole('button', { name: 'Open project', exact: true }).click();
      await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
    };
    const dialog = page.getByRole('dialog', { name: 'Reading Highlight Sync' });
    const book = { title: 'A Book', author: 'A Reader', entries: [{ sort: 'highlight', text: 'An original quote', page: 9, time: 1555555555 }] };
    const update = { ...book, entries: [...book.entries, { sort: 'highlight', text: 'A later quote', page: 12, time: 1666666666 }] };
    await page.goto(server.resolvedUrls.local[0]);
    await openProject();
    await page.locator('.cm-content').filter({ hasText: 'Home' }).first().waitFor();
    await command('Open Reading Highlight Sync');
    assert.equal(await dialog.getByLabel('Export folder').inputValue(), 'Exports');
    assert.equal(await dialog.getByRole('button', { name: 'Sync now' }).count(), 0);
    await dialog.getByRole('button', { name: 'Watch folder', exact: true }).click();
    await dialog.getByText('No JSON exports found.', { exact: false }).waitFor();
    await dialog.getByRole('button', { name: 'Close dialog' }).click();
    await command('Manage plugins');
    const official = page.getByRole('dialog', { name: 'Official plugins' });
    await official.getByRole('button', { name: /^Installed/ }).click();
    await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Reading Highlight Sync/ }).click();
    const config = official.getByRole('article', { name: 'Reading Highlight Sync' });
    await config.getByRole('button', { name: 'Settings for Reading Highlight Sync' }).click();
    await config.getByLabel('Destination folder').fill('Library/Highlights');
    await config.getByRole('button', { name: 'Save destination' }).click();
    await config.getByRole('button', { name: 'Pause watching' }).click();
    await config.getByText('Paused.', { exact: false }).waitFor();
    await config.getByRole('button', { name: 'Resume watching' }).click();
    await official.getByRole('button', { name: 'Close dialog' }).click();
    await page.evaluate((book) => {
      window.fixture.write('Exports/book.json', JSON.stringify(book));
      window.fixture.write('Exports/broken.json', '{');
      window.fixture.write('Exports/other.txt', 'ignore');
    }, book);
    await page.waitForFunction(() => window.fixture.notes().some(({ text }) => text.includes('An original quote')));
    const [first] = await page.evaluate(() => window.fixture.notes());
    await command('Manage plugins');
    await official.getByRole('button', { name: /^Installed/ }).click();
    await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Reading Highlight Sync/ }).click();
    if (await config.getByRole('button', { name: 'Settings for Reading Highlight Sync' }).getAttribute('aria-expanded') === 'false') {
      await config.getByRole('button', { name: 'Settings for Reading Highlight Sync' }).click();
    }
    await config.getByLabel('Destination folder').fill('New highlights');
    await config.getByRole('button', { name: 'Save destination' }).click();
    await config.getByText('New highlights', { exact: true }).waitFor();
    await official.getByRole('button', { name: 'Close dialog' }).click();
    await page.evaluate(({ first, update }) => {
      window.fixture.write(first.name, first.text + '\nMy own annotation.\n');
      window.fixture.write('Exports/book.json', JSON.stringify(update));
      window.fixture.write('Exports/copy.JSON', JSON.stringify(update));
    }, { first, update });
    await page.waitForFunction(() => window.fixture.notes().some(({ text }) => text.includes('A later quote')));
    await command('Open Reading Highlight Sync');
    await dialog.getByRole('list', { name: 'Export errors' }).getByText('broken.json').waitFor();
    await dialog.getByRole('button', { name: 'Sync now' }).click();
    await dialog.getByText('Could not sync 1 of 3 exports.', { exact: false }).waitFor();
    const [saved, ...others] = await page.evaluate(() => window.fixture.notes());
    assert.equal(others.length, 0);
    assert.ok(!(await page.evaluate(() => window.fixture.snapshot().files)).some(([path]) => path.includes('/New highlights/')));
    assert.equal(saved.text.match(/An original quote/gu)?.length, 1);
    assert.equal(saved.text.match(/A later quote/gu)?.length, 1);
    assert.match(saved.text, /My own annotation\./u);
    await dialog.getByRole('button', { name: 'A Book', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    await page.locator('.cm-content').filter({ hasText: 'A later quote' }).first().waitFor();

    const snapshot = await page.evaluate(() => window.fixture.snapshot());
    await page.addInitScript((snapshot) => window.addEventListener('DOMContentLoaded', () => window.fixture.restore(snapshot), { once: true }), snapshot);
    await page.reload();
    await openProject();
    await page.locator('.cm-content').filter({ hasText: 'Home' }).first().waitFor();
    await command('Open Reading Highlight Sync');
    assert.equal(await dialog.getByLabel('Export folder').inputValue(), 'Exports');
    await dialog.getByRole('list', { name: 'Export errors' }).getByText('broken.json').waitFor();
    assert.equal((await page.evaluate(() => window.fixture.notes()))[0].text, saved.text);
    await dialog.getByRole('button', { name: 'Stop watching' }).click();
    assert.equal(await dialog.getByRole('button', { name: 'Sync now' }).count(), 0);
    assert.ok(modules.length > 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
