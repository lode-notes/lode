import assert from 'node:assert/strict';

export function trackWebGL() {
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
}

export async function checkGraphAndBoard(page) {
  const run = async (title) => {
    await page.getByRole('button', { name: 'Command palette', exact: true }).click();
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>' + title);
    await page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(title, { exact: true })) }).click();
  };
  const close = async () => {
    await page.keyboard.press('Escape');
    await page.locator('dialog[data-dialog="trusted-modal"]').waitFor({ state: 'detached' });
    await page.locator('dialog[open]').first().waitFor({ state: 'hidden' });
  };
  const graph = page.getByRole('dialog', { name: 'Note graph', exact: true });
  const board = page.getByRole('dialog', { name: 'Note property board', exact: true });
  await run('Manage plugins');
  const plugins = page.getByRole('dialog', { name: 'Official plugins', exact: true });
  await plugins.getByRole('button', { name: /^Installed/ }).click();
  await plugins.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Visual Workspace/ }).click();
  const visual = plugins.getByRole('article', { name: 'Visual Workspace' });
  await visual.getByRole('button', { name: 'Settings for Visual Workspace' }).click();
  await visual.getByLabel('Property board grouping').fill('phase');
  await visual.getByRole('button', { name: 'Save settings' }).click();
  await visual.getByLabel('View name').fill('With tags');
  await visual.getByRole('checkbox', { name: 'Show tags' }).last().check();
  await visual.getByRole('button', { name: 'Save view' }).click();
  await visual.getByText('Settings saved.', { exact: true }).waitFor();
  await close();

  await run('Open project graph');
  await graph.getByText('Color groups (1)', { exact: true }).waitFor();
  await graph.getByLabel('Saved graph view').selectOption('With tags');
  await graph.getByRole('button', { name: 'Select #project', exact: true }).waitFor();
  await page.waitForFunction(() => window.graphPainted && window.graphRequestedHardware);
  const cedar = graph.getByRole('button', { name: 'Select Cedar.md', exact: true });
  await cedar.waitFor();
  await page.waitForFunction(() => {
    const node = document.querySelector('button[aria-label="Select Cedar.md"]');
    return node && getComputedStyle(node).borderTopColor === 'rgb(89, 137, 216)';
  }).catch(async (error) => { throw new Error(await graph.innerText(), { cause: error }); });
  const gpu = graph.locator('[data-graph-renderer="webgl"]');
  await gpu.evaluate((canvas) => canvas.getContext('webgl').getExtension('WEBGL_lose_context').loseContext());
  await graph.locator('[data-graph-renderer="canvas"]').waitFor();
  await close();

  await run('Open settings');
  const settings = page.getByRole('dialog', { name: 'General', exact: true });
  await settings.getByRole('switch', { name: 'Accelerate graph rendering' }).uncheck();
  const tree = page.locator('.vault-tree');
  await close();

  await tree.getByRole('button', { name: 'Cedar', exact: true }).click();
  await page.getByRole('tab', { name: 'Cedar', exact: true, selected: true }).waitFor();
  await run('Open local graph map');
  await graph.getByRole('button', { name: 'Show project graph', exact: true }).waitFor();
  await graph.locator('[data-graph-renderer="canvas"]').waitFor();
  assert.equal(await graph.locator('[data-graph-renderer="webgl"]').count(), 0);
  await graph.getByRole('button', { name: 'Select Atlas.md', exact: true }).click();
  await graph.getByRole('button', { name: 'Open note', exact: true }).click();
  await graph.waitFor({ state: 'hidden' });
  await page.getByRole('tab', { name: 'Atlas', exact: true, selected: true }).waitFor();

  await page.locator('.document-pane[data-active] .cm-content').filter({ hasText: 'Atlas' }).focus();
  await page.keyboard.press('Control+Alt+F8');
  await board.getByRole('region', { name: 'Active', exact: true }).getByRole('button', { name: 'Atlas', exact: true }).waitFor();
  await close();
}
