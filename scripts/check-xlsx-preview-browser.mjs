import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';
import { utils, write } from 'xlsx';

test('workbooks and editable text files open through the project and loose-file viewers', { timeout: 120_000 }, async () => {
  const workbook = utils.book_new();
  const sheet = utils.aoa_to_sheet(Array.from({ length: 20_000 }, (_, index) => [`Item ${index + 1}`]));
  sheet.B1 = { t: 'n', v: 42, f: '6*7' };
  sheet.AZ20000 = { t: 's', v: 'Last cell' };
  sheet['!ref'] = 'A1:AZ20000';
  utils.book_append_sheet(workbook, sheet, 'Inventory');
  utils.book_append_sheet(workbook, { '!ref': 'A1:XFD1', XFD1: { t: 's', v: 'Far column' } }, 'Wide');
  utils.book_append_sheet(workbook, utils.aoa_to_sheet([['<b>Literal text</b>']]), 'Notes');
  utils.book_append_sheet(workbook, utils.aoa_to_sheet([]), 'Empty');
  const bytes = write(workbook, { type: 'buffer', bookType: 'xlsx', compression: true }).toString('base64');
  const outDir = process.env.LODE_TEST_XLSX_DIST;
  const server = outDir ? await preview({ build: { outDir }, preview: { port: 0 } }) : await createServer({
    server: { port: 4182, strictPort: false, hmr: false, watch: null },
  });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(15_000);
    const errors = [];
    const requests = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => requests.push(request.url()));
    await page.addInitScript((content) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const root = 'C:/Workbook preview';
      const encode = (text) => new TextEncoder().encode(text);
      const inventory = '\ufeffsku,name,expression\r\n00123,"Café, large",=1+2\r\n';
      const files = new Map([
        [root + '/00 Readme.md', encode('# Readme\n\n[[Workbook.XLSX]]\n')],
        [root + '/Workbook.XLSX', Uint8Array.from(atob(content), (char) => char.charCodeAt(0))],
        [root + '/Broken.xlsx', new Uint8Array([0x50, 0x4b, 0x03, 0x04])],
        [root + '/inventory.csv', encode(inventory + '00456,Other,TRUE\r\n'.repeat(100))],
        [root + '/table.tsv', encode('id\tvalue\n00008\t"one\ntwo"\t')],
        [root + '/settings.yaml', encode('settings:\n  # retain this comment\n  rows: 00123\n')],
        [root + '/settings.json', encode('{\n  "settings": {\n    "rows": 123\n  }\n}\n')],
        [root + '/app.log', encode('unfamiliar message\n2026-12-27T12:00:00Z ERROR something failed\n[WARN] try again\n')],
        [root + '/config.toml', encode('[theme]\nname = "default"\n')],
        [root + '/invalid.txt', new Uint8Array([0xff])],
      ]);
      const handles = new Map();
      let nextHandle = 0;
      const callbacks = new Map();
      let pending;
      let looseText = inventory;
      const projectText = (path) => new TextDecoder('utf-8', { ignoreBOM: true }).decode(files.get(path));
      window.previewFixture = {
        read: (path) => projectText(`${root}/${path}`),
        overwrite: (path, text) => files.set(`${root}/${path}`, encode(text)),
        looseText: () => looseText,
      };
      const stat = (path) => ({ isFile: files.has(path), isDirectory: path === root, isSymlink: false,
        size: files.get(path)?.length ?? 0, mtime: '2026-01-01T00:00:00Z' });
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: (callback) => {
          const id = callbacks.size + 1;
          callbacks.set(id, callback);
          return id;
        },
        invoke: async (command, args = {}) => {
          const { path, rid } = args;
          switch (command) {
            case 'select_project_folder': return root;
            case 'plugin:event|listen':
              if (args.event === 'loose-file-requested') window.openLooseCsv = () => {
                pending = { kind: 'text', name: 'loose.csv', text: looseText };
                return callbacks.get(args.handler)({ payload: null });
              };
              return args.handler;
            case 'loose_file':
              if (args.request.action === 'launch') {
                const next = pending;
                pending = undefined;
                return next;
              }
              return null;
            case 'save_project_text': {
              const previous = projectText(path);
              if (previous !== args.previous) return previous;
              files.set(path, encode(args.markdown));
              return null;
            }
            case 'save_loose_file':
              if (looseText !== args.previous) return false;
              looseText = args.text;
              return true;
            case 'plugin:path|join': return args.paths.join('/').replace(/\\/g, '/');
            case 'plugin:fs|read_dir': return path === root ? [...files.keys()].map((file) => ({ ...stat(file), name: file.slice(root.length + 1) })) : [];
            case 'plugin:fs|exists': return path === root || files.has(path);
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return stat(path);
            case 'plugin:fs|fstat': return stat(handles.get(rid).path);
            case 'plugin:fs|read_file': return [...files.get(path)];
            case 'plugin:fs|open': handles.set(++nextHandle, { path, offset: 0 }); return nextHandle;
            case 'plugin:resources|close': handles.delete(rid); return;
            case 'plugin:fs|read': {
              const handle = handles.get(rid);
              const chunk = files.get(handle.path).subarray(handle.offset, handle.offset + args.len);
              handle.offset += chunk.length;
              const response = new Uint8Array(chunk.length + 8);
              response.set(chunk);
              new DataView(response.buffer).setBigUint64(chunk.length, BigInt(chunk.length));
              return [...response];
            }
            case 'community_plugins': return [];
            default: return null;
          }
        },
      };
    }, bytes);

    await page.goto(server.resolvedUrls.local[0], { timeout: 45_000 });
    await page.getByRole('button', { name: 'Open project', exact: true }).click();
    await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
    const workbookFile = page.locator('button[data-tree-path="Workbook.XLSX"]');
    await workbookFile.waitFor();
    assert.ok(requests.every((url) => !/xlsx-preview-worker|SpreadsheetViewer/.test(url)));
    await workbookFile.click();
    const grid = page.getByRole('region', { name: 'Inventory', exact: true });
    const table = grid.getByRole('table');
    const firstCell = grid.getByRole('cell', { name: 'Item 1', exact: true });
    const previewError = page.locator('.spreadsheet-viewer [role="alert"]');
    await firstCell.or(previewError).waitFor();
    assert.equal(await previewError.count(), 0, (await previewError.allTextContents()).join('\n'));
    await grid.getByRole('cell', { name: '42', exact: true }).waitFor();
    assert.equal(await table.getAttribute('aria-rowcount'), '20001');
    assert.equal(await table.getAttribute('aria-colcount'), '53');
    assert.ok(await grid.getByRole('row').count() < 70);

    await grid.evaluate((node) => { node.scrollTop = 9_999 * 28; });
    await grid.getByRole('cell', { name: 'Item 10000', exact: true }).waitFor();
    await grid.evaluate((node) => { node.scrollTop = node.scrollHeight; node.scrollLeft = node.scrollWidth; });
    await grid.getByRole('columnheader', { name: 'AZ', exact: true }).waitFor();
    const lastCell = grid.getByRole('cell', { name: 'Last cell', exact: true });
    await lastCell.waitFor();
    assert.ok(await lastCell.evaluate((cell) => {
      const bounds = cell.getBoundingClientRect();
      const viewport = cell.closest('.worksheet-scroll').getBoundingClientRect();
      return bounds.x >= viewport.x && bounds.y >= viewport.y && bounds.right <= viewport.right && bounds.bottom <= viewport.bottom;
    }));
    assert.ok(await grid.getByRole('row').count() < 70);
    const columnHeaders = await grid.getByRole('columnheader').count();
    const viewportWidth = await grid.evaluate((node) => node.clientWidth);
    assert.ok(columnHeaders < 20, `Rendered ${columnHeaders} column headers for a ${viewportWidth}px viewport`);

    const picker = page.getByRole('combobox', { name: 'Sheet', exact: true });
    await picker.selectOption({ label: 'Wide' });
    const wide = page.getByRole('region', { name: 'Wide', exact: true });
    await wide.evaluate((node) => { node.scrollLeft = node.scrollWidth; });
    await wide.getByRole('columnheader', { name: 'XFD', exact: true }).waitFor();
    await wide.getByRole('cell', { name: 'Far column', exact: true }).waitFor();
    await picker.selectOption({ label: 'Notes' });
    await page.getByRole('cell', { name: '<b>Literal text</b>', exact: true }).waitFor();
    await picker.selectOption({ label: 'Empty' });
    await page.getByText('This worksheet is empty.').waitFor();
    await picker.selectOption({ label: 'Inventory' });
    await grid.getByRole('cell', { name: 'Item 1', exact: true }).waitFor();
    await page.locator('button[data-tree-path="Broken.xlsx"]').click();
    await previewError.waitFor();

    const open = (path) => page.locator(`button[data-tree-path="${path}"]`).click();
    await open('inventory.csv');
    const csv = page.getByRole('table', { name: 'inventory.csv' });
    await csv.getByRole('columnheader', { name: 'sku', exact: true }).waitFor();
    await csv.getByRole('cell', { name: '00123', exact: true }).waitFor();
    await csv.getByRole('cell', { name: 'Café, large', exact: true }).waitFor();
    await csv.getByRole('cell', { name: '=1+2', exact: true }).waitFor();
    await csv.evaluate((node) => { node.parentElement.scrollTop = 1000; });
    assert.ok(await csv.getByRole('columnheader', { name: 'sku', exact: true }).evaluate((cell) =>
      Math.abs(cell.getBoundingClientRect().top - cell.closest('.worksheet-scroll').getBoundingClientRect().top) < 2));
    await page.getByRole('button', { name: 'Source', exact: true }).click();
    const source = page.locator('.text-source .cm-content');
    await source.getByText('00123,"Café, large",=1+2', { exact: true }).waitFor();
    assert.equal(await source.getAttribute('contenteditable'), 'false');
    await page.getByRole('button', { name: 'Grid', exact: true }).click();
    await csv.getByRole('cell', { name: '00123', exact: true }).waitFor();

    await open('table.tsv');
    await page.getByRole('columnheader', { name: 'C', exact: true }).waitFor();
    await page.getByRole('cell', { name: '00008', exact: true }).waitFor();
    assert.equal(await page.getByRole('cell', { name: 'one two', exact: true }).getAttribute('title'), 'one\ntwo');
    await open('settings.yaml');
    await source.locator('span', { hasText: '# retain this comment' }).waitFor();
    await page.locator('.cm-lineNumbers').getByText('2', { exact: true }).waitFor();
    await page.locator('.cm-foldGutter [title="Fold line"]').first().click();
    await source.locator('[aria-label="Folded section"]').waitFor();
    await source.focus();
    await page.keyboard.press('Control+f');
    await page.getByRole('textbox', { name: 'Find', exact: true }).fill('retain');
    await page.getByRole('button', { name: 'Next', exact: true }).click();
    await source.locator('.cm-searchMatch-selected', { hasText: 'retain' }).waitFor();

    await open('settings.json');
    await source.locator('span', { hasText: '"settings"' }).waitFor();
    await page.locator('.cm-foldGutter [title="Fold line"]').first().click();
    await source.locator('[aria-label="Folded section"]').waitFor();
    await open('app.log');
    await source.getByText('unfamiliar message', { exact: true }).waitFor();
    await source.locator('.text-log-error', { hasText: 'ERROR' }).waitFor();
    await source.locator('.text-log-warning', { hasText: 'WARN' }).waitFor();
    await page.getByRole('checkbox', { name: 'Wrap lines' }).check();
    assert.match(await page.locator('.text-source .cm-content').getAttribute('class'), /cm-lineWrapping/);
    await open('config.toml');
    await source.locator('span', { hasText: '"default"' }).waitFor();
    await open('invalid.txt');
    await page.getByRole('alert').getByText('This file is not UTF-8 text.').waitFor();
    await page.getByRole('button', { name: 'Save a copy', exact: true }).waitFor();

    const writeSource = async (dialog, text) => {
      const editor = dialog.getByRole('textbox', { name: 'File contents', exact: true });
      await editor.focus();
      await page.keyboard.press('Control+a');
      await page.keyboard.insertText(text);
    };
    await open('inventory.csv');
    await page.getByRole('button', { name: 'Edit source', exact: true }).click();
    const projectEdit = page.getByRole('dialog', { name: 'inventory.csv' });
    await writeSource(projectEdit, 'sku,name,expression\n00017,"Other, large",=1+2\n');
    await page.keyboard.press('Control+s');
    await projectEdit.getByText('Saved to the original file.').waitFor();
    const afterSave = '\ufeffsku,name,expression\r\n00017,"Other, large",=1+2\r\n';
    assert.equal(await page.evaluate(() => window.previewFixture.read('inventory.csv')), afterSave);
    const save = projectEdit.getByRole('button', { name: 'Save original', exact: true });
    assert.equal(await save.isDisabled(), true);

    // Undo still works after save, and a competing disk edit must leave the draft intact.
    await page.keyboard.press('Control+z');
    await projectEdit.locator('.cm-content').getByText('00123,"Café, large",=1+2', { exact: true }).waitFor();
    await page.evaluate(() => window.previewFixture.overwrite('inventory.csv', 'sku,name\n00021,External\n'));
    await save.click();
    await projectEdit.getByRole('alert').getByText(/changed outside Lode/).waitFor();
    assert.equal(await page.evaluate(() => window.previewFixture.read('inventory.csv')), 'sku,name\n00021,External\n');
    await projectEdit.getByRole('button', { name: 'Reload from disk', exact: true }).click();
    await page.getByRole('dialog', { name: 'Unsaved changes' }).getByRole('button', { name: 'Discard changes', exact: true }).click();
    await projectEdit.locator('.cm-content').getByText('00021,External', { exact: true }).waitFor();
    await projectEdit.getByRole('button', { name: 'Close', exact: true }).click();
    await csv.getByRole('cell', { name: '00021', exact: true }).waitFor();

    await page.evaluate(() => window.openLooseCsv());
    const loose = page.getByRole('dialog', { name: 'loose.csv' });
    await loose.getByRole('cell', { name: '00123', exact: true }).waitFor();
    await loose.getByRole('button', { name: 'Edit original', exact: true }).click();
    await loose.getByRole('button', { name: 'Enable editing', exact: true }).click();
    await writeSource(loose, 'sku,name,expression\n00099,Loose,=1+2\n');
    await loose.getByRole('button', { name: 'Save original', exact: true }).click();
    await loose.getByText('Saved to the original file.').waitFor();
    assert.equal(await page.evaluate(() => window.previewFixture.looseText()), '\ufeffsku,name,expression\r\n00099,Loose,=1+2\r\n');
    await loose.getByRole('button', { name: 'Back to preview', exact: true }).click();
    await loose.getByRole('cell', { name: '00099', exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    if ('close' in server) await server.close();
    else await new Promise((resolve) => server.httpServer.close(resolve));
  }
});
