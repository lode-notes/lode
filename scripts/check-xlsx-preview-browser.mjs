import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';
import { utils, write } from 'xlsx';

test('XLSX attachments render a bounded grid with access to every row and column', { timeout: 90_000 }, async () => {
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
  const server = outDir ? await preview({ build: { outDir }, preview: { port: 0 } }) : await createServer({ server: { port: 0 } });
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
      const files = new Map([
        [root + '/00 Readme.md', new TextEncoder().encode('# Readme\n\n[[Workbook.XLSX]]\n')],
        [root + '/Workbook.XLSX', Uint8Array.from(atob(content), (char) => char.charCodeAt(0))],
        [root + '/Broken.xlsx', new Uint8Array([0x50, 0x4b, 0x03, 0x04])],
      ]);
      const handles = new Map();
      let nextHandle = 0;
      const stat = (path) => ({ isFile: files.has(path), isDirectory: path === root, isSymlink: false,
        size: files.get(path)?.length ?? 0, mtime: '2026-01-01T00:00:00Z' });
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        invoke: async (command, args = {}) => {
          const { path, rid } = args;
          switch (command) {
            case 'select_project_folder': return root;
            case 'plugin:event|listen': return 1;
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

    await page.goto(server.resolvedUrls.local[0]);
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
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    if ('close' in server) await server.close();
    else await new Promise((resolve) => server.httpServer.close(resolve));
  }
});
