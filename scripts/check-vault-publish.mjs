import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

test('vault publishing exports an offline searchable site with private notes excluded', { timeout: 45_000 }, async () => {
  const server = await createServer({
    configFile: false,
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
    server: { host: '127.0.0.1', port: 0, watch: null, ws: false },
  });
  const temporary = await mkdtemp(join(tmpdir(), 'lode-publish-'));
  let browser;
  try {
    server.middlewares.use('/__publish-test', (_req, res) => {
      res.setHeader('Content-Type', 'text/html');
      res.end('<!doctype html><title>Vault Publish fixture</title>');
    });
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER
      ? { executablePath: process.env.LODE_TEST_BROWSER }
      : { channel: 'msedge' });
    const page = await browser.newPage();
    await page.goto(new URL('/__publish-test', server.resolvedUrls.local[0]).href);
    const site = await page.evaluate(async () => {
      const { buildSite } = await import('/src/plugins/vault-publish/site.ts');
      const { saveSite } = await import('/src/plugins/vault-publish/export.ts');
      const { LinkResolver } = await import('/src/lib/paths.ts');
      const notes = new Map([
        ['Home.md', '# Home\n\n[[Travel#Places#Coast|To the coast]] and [Block](Guide/Routes.md#^stop){green}.\n\n![[Travel#Coast]]\n\n![[Private]]\n\n![[Unselected]]\n\n![[cover.png|80x40]]\n\n[Unsafe](javascript:alert(1))\n\n[Styled]{red,bg:yellow,size:18,u,smallcaps}'],
        ['Guide/Routes.md', '---\naliases: [Travel]\n---\n# Routes\n\n## Places\n\n### Coast\n\nA trail through the dunes. ^stop'],
        ['Other/Routes.md', '# Another Routes note\n\nRoutes are documented elsewhere.'],
        ['Private.md', '---\npublish: false\n---\nprivate-marker-317 ![[private.png]]'],
        ['Unselected.md', 'unselected-marker-493'],
      ]);
      const source = {
        title: 'Field Notes <2026>',
        paths: [...notes.keys()].filter((path) => path !== 'Unselected.md'),
        resolver: new LinkResolver([...notes.keys(), 'cover.png', 'private.png'], [['Guide/Routes.md', ['Travel']]]),
        includeImages: true,
        readNote: async (path) => notes.get(path),
        signal: new AbortController().signal,
      };
      const site = await buildSite(source);
      const output = new Map();
      const folders = new Set(['/exports', '/exports/lode-site']);
      const handles = new Map();
      let fail = true;
      let nextHandle = 0;
      window.__TAURI_INTERNALS__ = {
        invoke: async (command, { path, paths, options, rid, data } = {}) => {
          switch (command) {
            case 'plugin:dialog|open': return '/exports';
            case 'plugin:path|join': return paths.join('/');
            case 'plugin:fs|exists': return folders.has(path) || output.has(path);
            case 'plugin:fs|mkdir':
              if (folders.has(path)) throw new Error('Folder already exists');
              folders.add(path);
              return;
            case 'plugin:fs|open':
              if (!options?.createNew || output.has(path)) throw new Error('Expected a fresh output file');
              output.set(path, []);
              handles.set(++nextHandle, path);
              return nextHandle;
            case 'plugin:fs|write':
              if (fail && handles.get(rid).endsWith('/site.css')) throw new Error('Simulated write failure');
              output.get(handles.get(rid)).push(...data);
              return data.length;
            case 'plugin:resources|close': handles.delete(rid); return;
            case 'plugin:fs|remove': output.delete(path); folders.delete(path); return;
            default: throw new Error(command);
          }
        },
      };
      const image = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+tm4EAAAAASUVORK5CYII='), (character) => character.charCodeAt(0));
      const vault = { readAttachmentWithin: async () => image };
      await saveSite(site, vault, source.signal).then(
        () => { throw new Error('Expected the simulated write failure'); },
        (error) => { if (!String(error).includes('Simulated write failure')) throw error; },
      );
      if (output.size || folders.size !== 2 || handles.size) throw new Error('Incomplete export was left behind');
      fail = false;
      const index = await saveSite(site, vault, source.signal);
      const withoutImages = await buildSite({ ...source, includeImages: false, paths: ['Home.md'] });
      return { index, notes: site.notes, excluded: site.excluded, images: [...site.images.keys()],
        withoutImages: withoutImages.images.size, files: [...output].map(([path, bytes]) => [path.slice('/exports/lode-site-2/'.length), bytes]) };
    });
    assert.equal(site.index, '/exports/lode-site-2/index.html');
    assert.deepEqual(site.notes, ['Guide/Routes.md', 'Home.md', 'Other/Routes.md']);
    assert.deepEqual(site.excluded, ['Private.md']);
    assert.deepEqual(site.images, ['cover.png']);
    assert.equal(site.withoutImages, 0);
    const files = new Map(site.files.map(([name, bytes]) => [name, Buffer.from(bytes)]));
    assert.equal([...files.keys()].filter((name) => name.startsWith('notes/')).length, 3);
    for (const [name, bytes] of files) {
      if (!name.startsWith('images/')) assert.doesNotMatch(bytes.toString(), /private-marker-317|unselected-marker-493|href="javascript:/i);
      const path = join(temporary, name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, bytes);
    }

    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto(pathToFileURL(join(temporary, 'index.html')).href);
    const search = page.getByRole('searchbox', { name: 'Search notes' });
    await search.fill('travel dunes', { timeout: 6_000 });
    const results = page.locator('#search-results');
    await results.getByRole('link', { name: 'Routes', exact: true }).click();
    await page.getByRole('heading', { name: 'Linked from' }).waitFor();
    await page.getByRole('link', { name: 'Home', exact: true }).click();
    assert.equal(await page.getByText('A trail through the dunes.', { exact: true }).count(), 1);
    await page.locator('img[width="80"]').scrollIntoViewIfNeeded();
    await page.waitForFunction(() => document.querySelector('img')?.naturalWidth > 0);
    await page.getByRole('link', { name: 'To the coast' }).click();
    assert.match(page.url(), /#section-coast$/);
    await page.getByRole('link', { name: 'Home', exact: true }).click();
    const styled = page.getByText('Styled', { exact: true });
    assert.deepEqual(await styled.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.color, style.fontSize, style.fontVariantCaps, getComputedStyle(element.closest('[class^="lode-text-style-"]')).backgroundColor];
    }), ['rgb(255, 0, 0)', '18px', 'small-caps', 'rgb(255, 255, 0)']);
    const block = page.getByRole('link', { name: 'Block', exact: true });
    assert.equal(await block.locator('span').evaluate((element) => getComputedStyle(element).color), 'rgb(0, 128, 0)');
    await block.click();
    assert.match(decodeURIComponent(page.url()), /#section-\^stop$/);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
    if (/^lode-publish-[a-z\d]+$/i.test(relative(tmpdir(), temporary))) await rm(temporary, { recursive: true, force: true });
  }
});
