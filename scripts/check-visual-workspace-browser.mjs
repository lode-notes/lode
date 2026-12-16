import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

test('Visual Workspace inherits the old graph install and owns both graphs and the property board', { timeout: 90000 }, async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false } });
  await server.listen();
  let browser;
  try {
    browser = await chromium.launch({
      ...(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' }),
      args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const context = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, options) {
        if (type !== 'webgl') return context.call(this, type, options);
        window.graphRequestedHardware = options?.failIfMajorPerformanceCaveat === true;
        // Exercise actual WebGL drawing on CI machines that only have a software driver.
        return context.call(this, type, { ...options, failIfMajorPerformanceCaveat: false });
      };
      const draw = WebGLRenderingContext.prototype.drawArrays;
      WebGLRenderingContext.prototype.drawArrays = function (mode, start, count) {
        draw.call(this, mode, start, count);
        if (window.graphPainted || !count) return;
        const width = this.drawingBufferWidth, height = this.drawingBufferHeight;
        const pixels = new Uint8Array(width * height * 4);
        this.readPixels(0, 0, width, height, this.RGBA, this.UNSIGNED_BYTE, pixels);
        window.graphPainted = pixels.some((channel, index) => index % 4 === 3 && channel !== 0);
      };
      if (localStorage.getItem('fixture.visual-workspace')) return;
      localStorage.setItem('fixture.visual-workspace', 'seeded');
      localStorage.setItem('lode.plugin.graph-exploration.v1', 'installed');
      localStorage.setItem('lode.graph-colors.v1.null', JSON.stringify([{ query: 'tag:#project', color: '#5989d8' }]));
      localStorage.setItem('lode.sample-notes.v1.Start here.md', '---\nstatus: In progress\ntags: [project]\n---\n# Start here\n\n[[Daily notes]]\n');
    });
    await page.goto(server.resolvedUrls.local[0]);

    const search = async (name) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(`>${name}`);
      return page.getByRole('option', { name: new RegExp(`^${name}(?: |$)`) });
    };
    const run = async (name) => (await search(name)).click();
    const close = () => page.keyboard.press('Escape');
    const graph = page.getByRole('dialog', { name: 'Note graph', exact: true });
    const board = page.getByRole('dialog', { name: 'Note property board', exact: true });

    await run('Manage plugins');
    await page.getByRole('button', { name: 'Uninstall Visual Workspace', exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Graph Exploration', exact: true }).count(), 0);
    await close();

    await run('Open project graph');
    await graph.getByText('Color groups (1)', { exact: true }).waitFor();
    await graph.getByRole('checkbox', { name: 'Tags', exact: true }).check();
    await graph.getByRole('button', { name: 'Select #project', exact: true }).waitFor();
    await page.waitForFunction(() => window.graphPainted && window.graphRequestedHardware);
    const gpu = graph.locator('[data-graph-renderer="webgl"]');
    await gpu.evaluate((canvas) => canvas.getContext('webgl').getExtension('WEBGL_lose_context').loseContext());
    await graph.locator('[data-graph-renderer="canvas"]').waitFor();
    await graph.getByRole('button', { name: 'Zoom in' }).click();
    await close();

    await run('Open settings');
    const settings = page.getByRole('dialog', { name: 'General', exact: true });
    await settings.getByRole('switch', { name: 'Accelerate graph rendering' }).uncheck();
    await settings.getByRole('switch', { name: 'Smooth navigation scrolling' }).check();
    const tree = page.locator('.vault-tree');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert.equal(await tree.evaluate((node) => getComputedStyle(node).scrollBehavior), 'smooth');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await tree.evaluate((node) => getComputedStyle(node).scrollBehavior), 'auto');
    await close();

    await run('Open local graph map');
    await graph.getByRole('button', { name: 'Show project graph', exact: true }).waitFor();
    await graph.locator('[data-graph-renderer="canvas"]').waitFor();
    assert.equal(await graph.locator('[data-graph-renderer="webgl"]').count(), 0);
    await graph.getByRole('button', { name: 'Select Daily notes.md', exact: true }).click();
    await graph.getByRole('button', { name: 'Open note', exact: true }).click();
    await graph.waitFor({ state: 'hidden' });
    await page.getByRole('tab', { name: 'Daily notes', exact: true, selected: true }).waitFor();

    await run('Open note property board');
    await board.getByRole('region', { name: 'In progress', exact: true }).getByRole('button', { name: 'Start here', exact: true }).waitFor();
    await close();

    await run('Manage plugins');
    await page.getByRole('button', { name: 'Uninstall Visual Workspace', exact: true }).click();
    await page.reload();
    await run('Manage plugins');
    await page.getByRole('button', { name: 'Install Visual Workspace', exact: true }).waitFor();
    await close();

    for (const command of ['Open project graph', 'Open local graph map', 'Open note property board']) {
      assert.equal(await (await search(command)).and(page.locator(':not([aria-disabled="true"])')).count(), 0);
      await close();
    }
    await run('Show local graph');
    await page.getByRole('button', { name: 'Close local graph', exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); await server.close(); }
});
