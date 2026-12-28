import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

const require = createRequire(import.meta.url);
const JSZip = createRequire(require.resolve('docx-preview'))('jszip');
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const packages = 'http://schemas.openxmlformats.org/package/2006/relationships';
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const drawing = 'http://schemas.openxmlformats.org/drawingml/2006';

function documentZip(text) {
  const zip = new JSZip();
  zip.file('_rels/.rels', `<Relationships xmlns="${packages}">
    <Relationship Id="doc" Type="${office}/officeDocument" Target="word/document.xml"/>
  </Relationships>`);
  zip.file('word/_rels/document.xml.rels', `<Relationships xmlns="${packages}">
    <Relationship Id="link" Type="${office}/hyperlink" Target="https://example.invalid/" TargetMode="External"/>
    <Relationship Id="html" Type="${office}/aFChunk" Target="extra.html"/>
    <Relationship Id="picture" Type="${office}/image" Target="media/picture.png"/>
  </Relationships>`);
  zip.file('word/extra.html', '<p>Embedded HTML</p>');
  zip.file('word/media/picture.png', Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAADUlEQVR4AQECAP3/AAAAAgABfgUN0gAAAABJRU5ErkJggg==', 'base64'));
  zip.file('word/document.xml', `<w:document xmlns:w="${word}" xmlns:r="${office}"
    xmlns:wp="${drawing}/wordprocessingDrawing" xmlns:a="${drawing}/main" xmlns:pic="${drawing}/picture">
    <w:body><w:p><w:r><w:t>${text}</w:t></w:r></w:p>
    <w:p><w:hyperlink r:id="link"><w:r><w:t>External link</w:t></w:r></w:hyperlink></w:p>
    <w:tbl><w:tr><w:tc><w:p><w:r><w:t>Table cell</w:t></w:r></w:p></w:tc></w:tr></w:tbl>
    <w:p><w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/>
      <a:graphic><a:graphicData><pic:pic><pic:blipFill><a:blip r:embed="picture"/></pic:blipFill>
      <pic:spPr><a:xfrm><a:ext cx="914400" cy="914400"/></a:xfrm></pic:spPr></pic:pic></a:graphicData></a:graphic>
    </wp:inline></w:drawing></w:r></w:p>
    <w:altChunk r:id="html"/>
    </w:body></w:document>`);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

test('Word preview is lazy, read-only, and works for project and loose files', { timeout: 120_000 }, async () => {
  const [report, loose] = await Promise.all([documentZip('Project report'), documentZip('Loose report')]);
  const invalidSize = Buffer.from(report);
  let entry = invalidSize.readUInt32LE(invalidSize.length - 6);
  while (invalidSize.readUInt32LE(entry) === 0x02014b50 && invalidSize.readUInt16LE(entry + 10) !== 8) {
    entry += 46 + invalidSize.readUInt16LE(entry + 28) + invalidSize.readUInt16LE(entry + 30) + invalidSize.readUInt16LE(entry + 32);
  }
  assert.equal(invalidSize.readUInt16LE(entry + 10), 8);
  invalidSize.writeUInt32LE(1, entry + 24);
  const files = {
    'Report.DOCX': report.toString('base64'), 'Broken.docx': 'UEsDBA==', 'Invalid size.docx': invalidSize.toString('base64'),
  };
  const headers = { 'Content-Security-Policy': "frame-src 'none'" };
  const outDir = process.env.LODE_TEST_DOCX_DIST;
  const server = outDir
    ? await preview({ build: { outDir }, preview: { port: 4183, headers } })
    : await createServer({
      optimizeDeps: { entries: ['index.html'] },
      server: { port: 4183, strictPort: false, hmr: false, watch: null, headers },
    });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage();
    page.setDefaultTimeout(15_000);
    const errors = [];
    const requests = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => requests.push(request.url()));
    await page.addInitScript(({ files, loose }) => {
      if (window !== window.top) return;
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const root = 'C:/Word preview';
      const decode = (data) => Uint8Array.from(atob(data), (byte) => byte.charCodeAt(0));
      const paths = new Map(Object.entries(files).map(([name, data]) => [`${root}/${name}`, decode(data)]));
      const callbacks = new Map();
      const handles = new Map();
      let nextHandle = 0;
      let pending;
      const stat = (path) => ({ isFile: paths.has(path), isDirectory: path === root, isSymlink: false,
        size: paths.get(path)?.length ?? 0, mtime: '2026-01-01T00:00:00Z' });
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback(callback) { callbacks.set(callbacks.size + 1, callback); return callbacks.size; },
        async invoke(command, args = {}) {
          const { path, rid } = args;
          switch (command) {
            case 'select_project_folder': return root;
            case 'plugin:event|listen':
              if (args.event === 'loose-file-requested') window.openLooseDocx = () => {
                pending = { kind: 'docx', name: 'Loose.docx', path: 'C:/Documents/Loose.docx' };
                return callbacks.get(args.handler)({ payload: null });
              };
              return args.handler;
            case 'loose_file': {
              if (args.request.action !== 'launch') return null;
              const next = pending;
              pending = undefined;
              return next;
            }
            case 'read_loose_docx':
              if (path !== 'C:/Documents/Loose.docx') throw new Error('Unexpected path');
              return [...decode(loose)];
            case 'plugin:path|join': return args.paths.join('/').replace(/\\/g, '/');
            case 'plugin:fs|read_dir': return path === root ? [...paths.keys()].map((file) => ({ ...stat(file), name: file.slice(root.length + 1) })) : [];
            case 'plugin:fs|exists': return path === root || paths.has(path);
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return stat(path);
            case 'plugin:fs|fstat': return stat(handles.get(rid).path);
            case 'plugin:fs|open': handles.set(++nextHandle, { path, offset: 0 }); return nextHandle;
            case 'plugin:resources|close': handles.delete(rid); return;
            case 'plugin:fs|read': {
              const handle = handles.get(rid);
              const chunk = paths.get(handle.path).subarray(handle.offset, handle.offset + args.len);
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
    }, { files, loose: loose.toString('base64') });

    await page.goto(server.resolvedUrls.local[0], { waitUntil: 'commit' });
    await page.getByRole('button', { name: 'Open project', exact: true }).click({ timeout: 60_000 });
    await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
    const file = (name) => page.locator(`button[data-tree-path="${name}"]`);
    await file('Report.DOCX').waitFor();
    assert.ok(requests.every((url) => !/DocxViewer|docx-preview/.test(url)));
    await file('Report.DOCX').click();
    const reportFrame = page.frameLocator('iframe[title="Report.DOCX"]');
    await reportFrame.getByText('Project report', { exact: true }).waitFor();
    await reportFrame.getByRole('cell', { name: 'Table cell' }).waitFor();
    assert.equal(await reportFrame.locator('img').evaluate(async (image) => {
      await image.decode();
      return image.naturalWidth;
    }), 1);
    assert.equal(await page.locator('iframe[title="Report.DOCX"]').getAttribute('sandbox'), '');
    assert.equal(await reportFrame.locator('a', { hasText: 'External link' }).getAttribute('href'), null);
    assert.equal(await reportFrame.locator('iframe').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Edit source' }).count(), 0);

    for (const name of ['Broken.docx', 'Invalid size.docx']) {
      await file(name).click();
      await page.getByRole('alert').getByText(/Could not preview this Word document/).waitFor();
      assert.equal(await page.locator('iframe[title="Report.DOCX"]').count(), 0);
      await file('Report.DOCX').click();
      await reportFrame.getByText('Project report', { exact: true }).waitFor();
    }
    await page.evaluate(() => window.openLooseDocx());
    const dialog = page.getByRole('dialog', { name: 'Loose.docx' });
    await dialog.frameLocator('iframe').getByText('Loose report', { exact: true }).waitFor();
    await dialog.getByText('Read-only · Outside the project').waitFor();
    assert.equal(await dialog.getByRole('button', { name: 'Edit original' }).count(), 0);
    await dialog.getByRole('button', { name: 'Close', exact: true }).click();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    if ('close' in server) await server.close();
    else await new Promise((resolve) => server.httpServer.close(resolve));
  }
});
