import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

test('bases round-trip saved views, edit a Markdown property, and preview safe bulk renames', { timeout: 90_000 }, async () => {
  const outDir = process.env.LODE_TEST_BASES_DIST;
  const server = outDir ? await preview({ build: { outDir }, preview: { port: 0 } })
    : await createServer({ server: { port: 0 } });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 } });
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const fence = String.fromCharCode(96).repeat(3);
      const root = 'C:/Bases smoke';
      const encoder = new TextEncoder();
      const decoder = new TextDecoder();
      const data = new Map(Object.entries({
        '00 Dashboard.md': '# Dashboard\n\n![[Budget.base#Budget]]\n\n' + fence + 'dataview\nLIST price WHERE price > 0 SORT price DESC\n' + fence,
        'Atlas.md': '---\nstatus: Active # preserve\nprice: 4\nqty: 3\n---\n# Atlas\n',
        'Cedar.md': '---\nstatus: Active\nprice: 5\nqty: 2\n---\n# Cedar\n',
        'Budget.base': 'filters: price > 0\nformulas:\n  total: price * qty\nviews:\n  - type: table\n    name: Budget\n    order: [file.name, note.price, formula.total]\n    groupBy: {property: note.status}\n    summaries: {formula.total: Sum}\n',
      }).map(([path, text]) => [root + '/' + path, encoder.encode(text)]));
      const opened = new Map();
      let handle = 0;
      const metadata = (path) => {
        if (!data.has(path)) throw new Error('Missing file ' + path);
        return { isFile: true, isDirectory: false, isSymlink: false,
          size: data.get(path).length, mtime: '2026-02-01T00:00:00Z', birthtime: '2026-01-01T00:00:00Z' };
      };
      window.fixture = {
        read: (name) => decoder.decode(data.get(root + '/' + name)),
        write: (name, source) => data.set(root + '/' + name, encoder.encode(source)),
      };
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        invoke: async (command, args = {}) => {
          const { path, rid } = args;
          switch (command) {
            case 'plugin:dialog|open': return root;
            case 'plugin:path|join': return args.paths.join('/').replace(/\\/g, '/');
            case 'plugin:event|listen': return 1;
            case 'plugin:fs|exists': return path === root || data.has(path);
            case 'plugin:fs|read_dir': return [...data.keys()].filter((key) => key.startsWith(path + '/'))
              .map((key) => key.slice(path.length + 1)).filter((name) => !name.includes('/'))
              .map((name) => ({ name, isFile: true, isDirectory: false, isSymlink: false }));
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return metadata(path);
            case 'plugin:fs|fstat': return metadata(opened.get(rid).path);
            case 'plugin:fs|read_file': return [...data.get(path)];
            case 'plugin:fs|open':
              if (args.options?.createNew) {
                if (data.has(path)) throw new Error('File exists');
                data.set(path, new Uint8Array());
              }
              metadata(path);
              opened.set(++handle, { path, at: 0 });
              return handle;
            case 'plugin:fs|read': {
              const file = opened.get(rid);
              const bytes = data.get(file.path).slice(file.at, file.at + args.len);
              file.at += bytes.length;
              const count = new Uint8Array(8);
              new DataView(count.buffer).setBigUint64(0, BigInt(bytes.length));
              return [...bytes, ...count];
            }
            case 'plugin:fs|write': {
              const file = opened.get(rid);
              const prior = data.get(file.path);
              const next = new Uint8Array(prior.length + args.data.length);
              next.set(prior);
              next.set(args.data, prior.length);
              data.set(file.path, next);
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
    await page.goto(server.resolvedUrls.local[0]);
    await page.locator('.vault-footer').getByRole('button', { name: 'Open project' }).click();
    const embed = page.getByRole('region', { name: 'Embedded base', exact: true });
    await embed.getByRole('table', { name: 'Budget' }).getByText('Sum: 22', { exact: true }).waitFor();
    const dataview = page.getByRole('region', { name: 'Embedded Dataview' });
    await dataview.getByRole('button', { name: 'Cedar', exact: true }).waitFor();
    await embed.getByRole('button', { name: 'Budget.base' }).click();
    const base = page.getByRole('region', { name: 'Budget.base', exact: true });
    await base.getByRole('button', { name: 'Edit price in Atlas' }).click();
    await base.getByLabel('Value', { exact: true }).fill('8');
    await base.getByRole('button', { name: 'Save property' }).click();
    await base.getByText('Sum: 34', { exact: true }).waitFor();
    assert.match(await page.evaluate(() => window.fixture.read('Atlas.md')), /price: 8/);
    await base.getByRole('button', { name: 'Add view', exact: true }).click();
    await base.getByLabel('View name').fill('Gallery');
    await base.getByRole('combobox', { name: /^Layout/ }).selectOption('cards');
    await base.getByRole('combobox', { name: /^Add a column/ }).selectOption('note.status');
    await base.getByRole('button', { name: 'Save view', exact: true }).click();
    await base.locator('.base-items.cards li').first().waitFor();
    assert.match(await page.evaluate(() => window.fixture.read('Budget.base')), /name: Gallery/);
    assert.equal(await base.getByRole('combobox', { name: 'Base view' }).inputValue(), 'Gallery');

    const run = async (name) => {
      await page.keyboard.press('Control+Shift+P');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click();
    };
    await run('Create base');
    await page.getByLabel('Base name').fill('Composed');
    await page.getByRole('dialog').getByRole('button', { name: 'Create base', exact: true }).click();
    await page.getByRole('region', { name: 'Composed.base', exact: true }).getByRole('table', { name: 'Table' }).waitFor();
    assert.match(await page.evaluate(() => window.fixture.read('Composed.base')), /type: table/);

    await run('Browse vault properties');
    const inventory = page.getByRole('dialog', { name: 'Vault properties' });
    await inventory.getByRole('button', { name: /status.*2/ }).click();
    await inventory.getByLabel('New property name').fill('price');
    await inventory.getByRole('button', { name: 'Preview rename' }).click();
    await inventory.getByText('The new name is already used in 2 affected notes.').waitFor();
    assert.match(await page.evaluate(() => window.fixture.read('Atlas.md')), /status: Active/);
    await inventory.getByLabel('New property name').fill('phase');
    await inventory.getByRole('button', { name: 'Preview rename' }).click();
    await inventory.getByRole('button', { name: 'Rename in 2 notes' }).click();
    await inventory.getByText('Renamed the property in 2 notes.').waitFor();
    assert.match(await page.evaluate(() => window.fixture.read('Atlas.md')), /phase: Active # preserve/);
    assert.match(await page.evaluate(() => window.fixture.read('Cedar.md')), /phase: Active/);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
