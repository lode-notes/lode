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

export async function checkGraphAndBoard(page, checkBoard = true) {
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
  const unresolvedSetting = visual.getByRole('checkbox', { name: 'Show unresolved links', exact: true });
  const hasUnresolved = await unresolvedSetting.count() > 0;
  if (hasUnresolved) {
    await unresolvedSetting.last().check();
    await visual.getByText('Display and forces', { exact: true }).last().click();
    await visual.getByRole('checkbox', { name: 'Show arrowheads', exact: true }).uncheck();
  }
  await visual.getByRole('button', { name: 'Save view' }).click();
  await visual.getByText('Settings saved.', { exact: true }).waitFor();
  await close();

  await run('Open project graph');
  await graph.getByText('Color groups (1)', { exact: true }).waitFor();
  const missing = graph.getByRole('button', { name: 'Select Missing plan', exact: true });
  assert.equal(await missing.count(), 0);
  await graph.getByRole('button', { name: 'Bookmark project graph', exact: true }).click();
  await graph.getByLabel('Saved graph view').selectOption('With tags');
  await graph.getByRole('button', { name: 'Select #project', exact: true }).waitFor();
  await graph.getByRole('button', { name: 'Bookmark saved graph view', exact: true }).click();
  await page.waitForFunction(() => window.graphPainted && window.graphRequestedHardware);
  const cedar = graph.getByRole('button', { name: 'Select Cedar.md', exact: true });
  await cedar.waitFor();
  await page.waitForFunction(() => {
    const node = document.querySelector('button[aria-label="Select Cedar.md"]');
    return node && getComputedStyle(node).borderTopColor === 'rgb(89, 137, 216)';
  }).catch(async (error) => { throw new Error(await graph.innerText(), { cause: error }); });
  if (hasUnresolved) {
    await missing.click();
    await graph.getByText('Unresolved wikilink: Missing plan', { exact: true }).waitFor();
    assert.equal(await graph.getByRole('button', { name: 'Open note', exact: true }).count(), 0);
    await graph.getByText('Display and forces', { exact: true }).click();
    assert.equal(await graph.getByRole('checkbox', { name: 'Show arrowheads', exact: true }).isChecked(), false);
    await graph.getByRole('checkbox', { name: 'Show arrowheads', exact: true }).check();
    const edgeThickness = graph.getByRole('slider', { name: 'Edge thickness', exact: true });
    await edgeThickness.press('ArrowRight');
    assert.equal(await edgeThickness.inputValue(), '1.25');
    const nodeSize = graph.getByRole('slider', { name: 'Node size', exact: true });
    await nodeSize.press('ArrowLeft');
    assert.equal(await nodeSize.inputValue(), '0.95');
    const nodeBox = () => cedar.evaluate((node) => {
      const { width, left, top } = node.parentElement.style;
      return { width, left, top };
    });
    const beforeForce = await nodeBox();
    assert.equal(beforeForce.width, '152px');
    await graph.getByRole('checkbox', { name: 'Force-directed layout', exact: true }).check();
    const linkDistance = graph.getByRole('slider', { name: 'Link distance', exact: true });
    await linkDistance.press('ArrowRight');
    assert.equal(await linkDistance.inputValue(), '230');
    assert.notDeepEqual(await nodeBox(), beforeForce);
  }
  const gpu = graph.locator('[data-graph-renderer="webgl"]');
  await gpu.evaluate((canvas) => canvas.getContext('webgl').getExtension('WEBGL_lose_context').loseContext());
  await graph.locator('[data-graph-renderer="canvas"]').waitFor();
  await close();

  await page.getByRole('tab', { name: 'Bookmarks', exact: true }).click();
  const bookmark = (title) => page.locator('#panel-bookmarks .bookmark-open').filter({
    has: page.locator('strong').and(page.getByText(title, { exact: true })),
  });
  await bookmark('With tags').click();
  await graph.getByRole('checkbox', { name: 'Tags', exact: true }).waitFor();
  assert.equal(await graph.getByRole('checkbox', { name: 'Tags', exact: true }).isChecked(), true);
  await graph.getByRole('button', { name: 'Select #project', exact: true }).waitFor();
  if (hasUnresolved) {
    await missing.waitFor();
    await graph.getByText('Display and forces', { exact: true }).click();
    assert.equal(await graph.getByRole('checkbox', { name: 'Show arrowheads', exact: true }).isChecked(), false);
  }
  await close();
  await bookmark('Project graph').click();
  await graph.getByRole('checkbox', { name: 'Tags', exact: true }).waitFor();
  assert.equal(await graph.getByRole('checkbox', { name: 'Tags', exact: true }).isChecked(), false);
  await close();
  await page.getByRole('tab', { name: 'Files', exact: true }).click();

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
  await graph.getByRole('button', { name: 'Bookmark local graph', exact: true }).click();
  assert.equal(await graph.locator('[data-graph-renderer="webgl"]').count(), 0);
  if (hasUnresolved) {
    await graph.getByRole('checkbox', { name: 'Unresolved links', exact: true }).check();
    await missing.waitFor();
    await graph.getByRole('checkbox', { name: 'Unresolved links', exact: true }).uncheck();
    await missing.waitFor({ state: 'detached' });
  }
  await graph.getByRole('button', { name: 'Select Atlas.md', exact: true }).click();
  await graph.getByRole('button', { name: 'Open note', exact: true }).click();
  await graph.waitFor({ state: 'hidden' });
  await page.getByRole('tab', { name: 'Atlas', exact: true, selected: true }).waitFor();

  await page.getByRole('tab', { name: 'Bookmarks', exact: true }).click();
  await bookmark('Local graph map: Cedar').click();
  await graph.getByRole('button', { name: 'Show project graph', exact: true }).waitFor();
  await close();
  await page.getByRole('tab', { name: 'Files', exact: true }).click();

  if (process.env.LODE_TEST_VISUAL_WORKSPACE_LINKED_GRAPH === '1') {
    const atlas = page.getByRole('tab', { name: 'Atlas', exact: true });
    const cedar = page.getByRole('tab', { name: 'Cedar', exact: true });
    const graphTab = page.getByRole('tab', { name: 'Local graph', exact: true });
    const graphPane = page.getByRole('tabpanel', { name: 'Local graph', exact: true });
    const menu = page.getByRole('menu', { name: 'Context menu' });
    const badge = (tab) => tab.locator('.tab-badge');
    await run('Open local graph beside');
    await graphPane.getByText('Near Atlas', { exact: true }).waitFor();
    await badge(atlas).waitFor();
    assert.equal(await badge(atlas).textContent(), await badge(graphTab).textContent());

    await tree.getByRole('button', { name: 'Cedar', exact: true }).click();
    await graphPane.getByText('Near Cedar', { exact: true }).waitFor();
    await badge(cedar).waitFor();
    await badge(atlas).waitFor({ state: 'detached' });

    await run('Swap note panes');
    await graphPane.getByRole('button', { name: 'Select Atlas.md', exact: true }).click();
    await graphPane.getByText('Near Atlas', { exact: true }).waitFor();
    await page.getByRole('tab', { name: 'Atlas', exact: true, selected: true }).waitFor();
    await page.locator('.document-pane[data-active]').getByRole('tabpanel', { name: 'Local graph', exact: true }).waitFor();

    await atlas.click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Unlink graph and editor', exact: true }).click();
    await badge(graphTab).waitFor({ state: 'detached' });
    await tree.getByRole('button', { name: 'Cedar', exact: true }).click();
    await page.getByRole('tab', { name: 'Cedar', exact: true, selected: true }).waitFor();
    await graphPane.getByText('Near Atlas', { exact: true }).waitFor();

    await graphTab.click({ button: 'right' });
    await menu.getByRole('menuitem', { name: 'Link to pane 2', exact: true }).click();
    await graphPane.getByText('Near Cedar', { exact: true }).waitFor();
    await page.getByRole('region', { name: 'Note pane 2', exact: true }).getByRole('button', { name: 'Close pane', exact: true }).click();
    await badge(graphTab).waitFor({ state: 'detached' });
    await page.getByRole('button', { name: 'Close tab: Local graph', exact: true }).click();
    await atlas.click();
  }

  if (!checkBoard) return;
  await page.locator('.document-pane[data-active] .cm-content').filter({ hasText: 'Atlas' }).focus();
  await page.keyboard.press('Control+Alt+F8');
  await board.getByRole('region', { name: 'Active', exact: true }).getByRole('button', { name: 'Atlas', exact: true }).waitFor();
  await close();
}

export async function checkSessionMap(page, run) {
  const tree = page.locator('.vault-tree');
  const open = (path) => tree.locator(`[data-tree-path="${path}.md"]`).click();
  const selected = (name) => page.getByRole('tab', { name, exact: true, selected: true }).waitFor();
  const preview = page.getByRole('article', { name: 'Markdown preview' });
  const map = page.getByRole('dialog', { name: 'Session map', exact: true });

  await open('Starting point');
  await run('Switch to Read');
  await open('Cedar');
  await selected('Cedar');
  await run('Open session map');
  await map.getByRole('button', { name: 'Cedar', pressed: true }).waitFor();
  assert.equal(await map.getByText('Starting point → Cedar', { exact: true }).count(), 0);
  await map.getByRole('button', { name: 'Close dialog' }).click();

  await open('Starting point');
  await preview.getByRole('link', { name: 'Cedar', exact: true }).click();
  await selected('Cedar');
  await preview.getByRole('link', { name: 'Atlas', exact: true }).click();
  await selected('Atlas');
  await open('Starting point');
  await preview.getByRole('link', { name: 'Follow-up', exact: true }).click();
  await selected('Calendar follow-up');
  for (const title of ['Atlas', 'Cedar', 'Starting point']) {
    await page.getByRole('button', { name: `Close tab: ${title}`, exact: true }).click();
  }
  await run('Open session map');
  await map.getByText('Starting point → Calendar follow-up', { exact: true }).waitFor();
  await map.getByRole('button', { name: 'Atlas', exact: true }).click();
  await map.getByText('Starting point → Cedar → Atlas', { exact: true }).waitFor();
  await map.getByRole('button', { name: 'Reopen branch', exact: true }).click();
  await map.waitFor({ state: 'hidden' });
  await selected('Atlas');
  for (const name of ['Starting point', 'Cedar']) await page.getByRole('tab', { name, exact: true }).waitFor();

  await run('Open project graph');
  const graph = page.getByRole('dialog', { name: 'Note graph', exact: true });
  await graph.getByRole('button', { name: 'Open session map', exact: true }).click();
  await map.getByText('Starting point → Cedar → Atlas', { exact: true }).waitFor();
  await map.getByRole('button', { name: 'Close dialog' }).click();

  await run('Manage plugins');
  const plugins = page.getByRole('dialog', { name: 'Official plugins', exact: true });
  await plugins.getByRole('button', { name: /^Installed/ }).click();
  await plugins.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Visual Workspace/ }).click();
  await plugins.getByRole('checkbox', { name: 'Grant permission to read, search, and open notes' }).click();
  await page.waitForFunction(() => JSON.parse(localStorage.getItem('lode.community-plugin-grants.v1') ?? '[]')
    .some(({ id, permissions }) => id === 'lode-tools.visual-workspace' && !permissions.includes('vault:read')));
  await plugins.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'Command palette', exact: true }).click();
  await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>Open session map');
  assert.equal(await page.getByRole('option').filter({ hasText: 'Open session map' }).count(), 0);
}

export async function checkCanvasPng(page) {
  const pane = page.locator('.document-pane[data-active]');
  const button = pane.getByRole('button', { name: 'Export PNG', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Export Canvas as PNG' });
  const save = dialog.getByRole('button', { name: 'Save PNG', exact: true });
  const output = async () => {
    await save.click();
    await dialog.getByText('PNG saved.', { exact: true }).waitFor();
    const { bytes, text, destination } = await page.evaluate(() => {
      const { destination, text } = window.fixture.pngExport;
      return { bytes: window.fixture.bytes(destination), text, destination };
    });
    assert.equal(destination, 'C:/Exports/Planning.png');
    const png = Buffer.from(bytes);
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    return { width: png.readUInt32BE(16), height: png.readUInt32BE(20), text };
  };
  await button.click();
  await save.click();
  await dialog.locator('button[type="submit"]:enabled').waitFor();
  assert.equal(await page.evaluate(() => window.fixture.pngExport.destination), '');
  await page.evaluate(() => { Object.assign(window.fixture.pngExport, { cancel: false, text: [] }); });
  const full = await output();
  assert.deepEqual([full.width, full.height], [588, 288]);
  for (const value of ['Launch plan', 'Milestones', 'Atlas', 'Review']) assert.ok(full.text.includes(value), value);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();

  await pane.getByRole('button', { name: 'Edit canvas', exact: true }).click();
  const editor = pane.getByRole('region', { name: 'Planning.canvas editor' });
  const viewport = await editor.locator('.board').evaluate(({ clientWidth, clientHeight }) => [clientWidth, clientHeight]);
  await editor.getByRole('button', { name: 'Export PNG', exact: true }).click();
  await dialog.getByLabel('Area').selectOption('viewport');
  await dialog.getByLabel('Scale').selectOption({ label: '2×' });
  await dialog.getByLabel('Mask text and images').check();
  await page.evaluate(() => { window.fixture.pngExport.text = []; });
  const masked = await output();
  assert.deepEqual([masked.width, masked.height], viewport.map((size) => size * 2));
  assert.deepEqual(masked.text, []);
  await dialog.getByRole('button', { name: 'Close', exact: true }).click();
  await editor.getByRole('button', { name: 'Preview', exact: true }).click();
}

export async function checkCanvasEditing(page, run, convertNotes, readOnly = false) {
  const pane = page.locator('.document-pane[data-active]');
  const edit = () => pane.getByRole('button', { name: 'Edit canvas', exact: true }).click();
  const planning = pane.getByRole('region', { name: 'Planning.canvas editor', exact: true });
  const readCanvas = (path) => page.evaluate((file) => JSON.parse(window.fixture.read(file)), path);
  await edit();
  const text = planning.locator('.svelte-flow__node[data-id="text"]');
  await text.locator('.lode-canvas-card-header').click().catch(async (error) => {
    throw new Error(`Canvas editor did not render the text card. ${JSON.stringify(await pane.allTextContents())}`, { cause: error });
  });
  const textField = planning.getByRole('textbox', { name: 'Card text' });
  await textField.fill('# Revised milestones');
  await textField.press('Tab');
  await page.waitForFunction(() => JSON.parse(window.fixture.read('Planning.canvas')).nodes.find(({ id }) => id === 'text').text === '# Revised milestones');
  await planning.getByRole('button', { name: 'Undo', exact: true }).click();
  await page.waitForFunction(() => JSON.parse(window.fixture.read('Planning.canvas')).nodes.find(({ id }) => id === 'text').text.startsWith('# Milestones'));
  await planning.getByRole('button', { name: 'Redo', exact: true }).click();
  await page.waitForFunction(() => JSON.parse(window.fixture.read('Planning.canvas')).nodes.find(({ id }) => id === 'text').text === '# Revised milestones');

  const header = text.locator('.lode-canvas-card-header');
  const groupTools = planning.getByRole('group', { name: 'Canvas arrangement' });
  const arrangeCards = await groupTools.count() > 0;
  if (arrangeCards) await groupTools.getByRole('button', { name: 'Snap to grid' }).click();
  const box = await header.boundingBox();
  assert.ok(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 35, { steps: 8 });
  await page.mouse.up();
  await page.waitForFunction(() => JSON.parse(window.fixture.read('Planning.canvas')).nodes.find(({ id }) => id === 'text').x !== -220);
  if (arrangeCards) {
    const { x, y } = (await readCanvas('Planning.canvas')).nodes.find(({ id }) => id === 'text');
    assert.ok(Number.isInteger(x / 24) && Number.isInteger(y / 24));
    await groupTools.getByRole('button', { name: 'Snap to grid' }).click();
  }
  await header.click();
  const resize = text.locator('.svelte-flow__resize-control.bottom.right.handle');
  await resize.waitFor();
  const grip = await resize.boundingBox();
  assert.ok(grip);
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2 + 30, grip.y + grip.height / 2 + 20, { steps: 5 });
  await page.mouse.up();
  await page.waitForFunction(() => JSON.parse(window.fixture.read('Planning.canvas')).nodes.find(({ id }) => id === 'text').width > 210);

  const handle = (id, side) => planning.locator(`.svelte-flow__node[data-id="${id}"] [data-handleid="${side}"]`);
  await handle('text', 'bottom').click();
  await handle('file', 'bottom').click();
  await page.waitForFunction(() => JSON.parse(window.fixture.read('Planning.canvas')).edges.length === 2);
  if (arrangeCards) {
    const boxes = await Promise.all(['text', 'file'].map((id) => planning.locator(`.svelte-flow__node[data-id="${id}"]`).boundingBox()));
    assert.ok(boxes.every(Boolean));
    const left = Math.min(...boxes.map(({ x }) => x));
    const top = Math.min(...boxes.map(({ y }) => y));
    const right = Math.max(...boxes.map(({ x, width }) => x + width));
    const bottom = Math.max(...boxes.map(({ y, height }) => y + height));
    const boxSelect = groupTools.getByRole('button', { name: 'Box select' });
    await boxSelect.click();
    await page.mouse.move(left - 6, top - 6);
    await page.mouse.down();
    await page.mouse.move(right + 6, bottom + 6, { steps: 8 });
    await page.mouse.up();
    await boxSelect.click();
    await groupTools.getByRole('combobox', { name: 'Arrangement' }).selectOption('top');
    await groupTools.getByRole('button', { name: 'Arrange', exact: true }).click();
    await page.waitForFunction(() => {
      const nodes = JSON.parse(window.fixture.read('Planning.canvas')).nodes;
      return nodes.find(({ id }) => id === 'text').y === nodes.find(({ id }) => id === 'file').y;
    });
    await groupTools.getByRole('button', { name: 'Group selection' }).click();
    if (await page.evaluate(() => Boolean(window.fixture.read('Card image.svg')))) {
      const background = planning.getByRole('combobox', { name: 'Background image' });
      await background.fill('Card image.svg');
      await background.press('Tab');
      await planning.locator('.lode-canvas-group-node img').waitFor();
    }
    await groupTools.getByRole('button', { name: 'Copy selected cards' }).press('ControlOrMeta+c');
    await page.waitForFunction(() => JSON.parse(window.fixture.read('Planning.canvas')).nodes.length === 4);
  }
  const saved = await readCanvas('Planning.canvas');
  assert.deepEqual(saved.metadata, { vendor: 'fixtures' });
  assert.deepEqual(saved.nodes.find(({ id }) => id === 'file').metadata, { keep: true });
  assert.equal(saved.nodes.find(({ id }) => id === 'file').subpath, '#Atlas');
  assert.equal(saved.edges.find(({ id }) => id === 'review').label, 'Review');
  assert.equal(saved.edges[1].fromSide, 'bottom');
  assert.equal(saved.edges[1].toSide, 'bottom');

  await page.evaluate(() => window.fixture.write('Planning.canvas', window.fixture.read('Planning.canvas') + '\n '));
  await planning.getByRole('button', { name: 'Add group', exact: true }).click();
  await planning.getByRole('alert').filter({ hasText: 'The source file changed' }).waitFor();
  assert.equal((await readCanvas('Planning.canvas')).nodes.length, saved.nodes.length);
  await planning.getByRole('button', { name: 'Save as a new canvas' }).click();
  await pane.getByRole('region', { name: /^Planning copy\.canvas preview/ }).waitFor().catch(async (error) => {
    throw new Error(`Canvas copy did not open. ${JSON.stringify(await pane.allTextContents())}`, { cause: error });
  });
  assert.equal((await readCanvas('Planning copy.canvas')).nodes.length, saved.nodes.length + 1);
  if (saved.nodes.some(({ background }) => background)) await pane.locator('.canvas-card.group img').waitFor();

  if (convertNotes) {
    const path = 'Planning copy.canvas';
    const before = await readCanvas(path);
    const original = before.nodes.find(({ id }) => id === 'text');
    const atlas = await page.evaluate(() => window.fixture.read('Atlas.md'));
    await edit();
    const copy = pane.getByRole('region', { name: `${path} editor`, exact: true });
    await copy.locator('.svelte-flow__node[data-id="text"] .lode-canvas-card-header').click();
    await copy.getByRole('textbox', { name: 'Note name', exact: true }).fill('Atlas.md');
    await copy.getByRole('button', { name: 'Convert to note', exact: true }).click();
    if (readOnly) {
      await copy.getByRole('alert').getByText(/needs vault:write/).waitFor();
      assert.deepEqual(await readCanvas(path), before);
      assert.equal(await page.evaluate(() => window.fixture.read('Atlas (2).md')), '');
    } else {
      await copy.getByRole('combobox', { name: 'Project file', exact: true }).waitFor();
      await copy.getByText('Saved', { exact: true }).waitFor();
      const after = await readCanvas(path);
      const { text, ...fields } = original;
      const file = 'Atlas (2).md';
      assert.deepEqual(after.nodes.find(({ id }) => id === 'text'), { ...fields, type: 'file', file });
      assert.deepEqual(after.edges, before.edges);
      assert.equal(await page.evaluate((path) => window.fixture.read(path), file), text);
      await copy.getByRole('button', { name: 'Undo', exact: true }).click();
      await copy.getByText('Saved', { exact: true }).waitFor();
      assert.deepEqual(await readCanvas(path), before);
      assert.equal(await page.evaluate((path) => window.fixture.read(path), file), text);
      await copy.getByRole('button', { name: 'Redo', exact: true }).click();
      await copy.getByText('Saved', { exact: true }).waitFor();
      assert.deepEqual(await readCanvas(path), after);
    }
    assert.equal(await page.evaluate(() => window.fixture.read('Atlas.md')), atlas);
  }

  await run('New Canvas');
  const create = page.getByRole('dialog', { name: 'New Canvas', exact: true });
  await create.getByRole('textbox', { name: 'Canvas name', exact: true }).fill('Fresh board');
  await create.getByRole('button', { name: 'Create canvas', exact: true }).click();
  await pane.getByText('No cards to show.', { exact: true }).waitFor();
  assert.deepEqual(await readCanvas('Fresh board.canvas'), { nodes: [], edges: [] });
  await edit();
  const fresh = pane.getByRole('region', { name: 'Fresh board.canvas editor', exact: true });
  if (arrangeCards) {
    await fresh.getByRole('button', { name: 'Paste cards', exact: true }).click();
    await page.waitForFunction(() => JSON.parse(window.fixture.read('Fresh board.canvas')).edges.length === 2);
    const pasted = await readCanvas('Fresh board.canvas');
    assert.equal(pasted.nodes.length, 3, JSON.stringify(pasted.nodes.map(({ type, label, x, y, width, height }) =>
      ({ type, label, x, y, width, height }))));
    assert.ok(pasted.nodes.every(({ id }) => !saved.nodes.some((node) => node.id === id)));
    assert.equal(pasted.edges[0].label, 'Review');
    assert.equal(pasted.nodes.find(({ id }) => id === pasted.edges[0].fromNode).type, 'text');
    assert.equal(pasted.nodes.find(({ id }) => id === pasted.edges[0].toNode).type, 'file');
    await fresh.getByRole('button', { name: 'Undo', exact: true }).click();
    await page.waitForFunction(() => JSON.parse(window.fixture.read('Fresh board.canvas')).nodes.length === 0);
  }
  await fresh.getByRole('button', { name: 'Add text card', exact: true }).click();
  const freshText = fresh.getByRole('textbox', { name: 'Card text' });
  await freshText.fill('A new board');
  await freshText.press('Tab');
  await page.waitForFunction(() => JSON.parse(window.fixture.read('Fresh board.canvas')).nodes[0]?.text === 'A new board');
  await fresh.getByRole('button', { name: 'Delete', exact: true }).click();
  await page.waitForFunction(() => JSON.parse(window.fixture.read('Fresh board.canvas')).nodes.length === 0);
}

export async function checkCanvasFileCards(page, run, readOnly) {
  await run('Open Canvas · Card content');
  const pane = page.locator('.document-pane[data-active]');
  const card = pane.locator('.note-content');
  await card.getByRole('heading', { name: 'Plan', exact: true }).waitFor();
  assert.equal(await card.getByText('Outside the target.').count(), 0);
  await pane.getByRole('img', { name: 'Card image.svg' }).waitFor();
  assert.ok(await pane.getByRole('img', { name: 'Card image.svg' }).evaluate((img) => img.decode().then(() => img.naturalWidth)));
  await pane.getByRole('button', { name: 'Load audio' }).click();
  const audio = pane.locator('audio[controls]');
  await audio.waitFor({ state: 'attached' });
  await page.waitForFunction(() => document.querySelector('.document-pane[data-active] audio')?.duration > 0);

  await pane.getByRole('button', { name: 'Edit canvas', exact: true }).click();
  const note = pane.locator('.svelte-flow__node[data-id="card-0"]');
  await note.locator('.lode-canvas-card-header').click();
  const target = pane.getByRole('combobox', { name: 'Heading or block' });
  await target.selectOption('#^focus');
  await note.locator('.note-content strong').getByText('focused', { exact: true }).waitFor();
  assert.equal(await note.getByRole('heading', { name: 'Plan', exact: true }).count(), 0);
  const edit = note.getByRole('button', { name: 'Edit note', exact: true });
  if (readOnly) {
    assert.equal(await edit.count(), 0);
    return;
  }
  await edit.click();
  const markdown = note.getByRole('textbox', { name: 'Note Markdown' });
  await markdown.fill('An **updated** paragraph.');
  await note.getByRole('button', { name: 'Save note', exact: true }).click();
  await note.getByRole('alert').getByText(/preserve \^focus/).waitFor();
  await markdown.fill('An **updated** paragraph. ^focus');
  await note.getByRole('button', { name: 'Save note', exact: true }).click();
  await note.locator('.note-content strong').getByText('updated', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.fixture.read('Canvas card note.md')),
    '---\r\nstatus: Draft # keep\r\n---\r\n# Plan\r\n\r\nAn **updated** paragraph. ^focus\r\n\r\n# Elsewhere\r\n\r\nOutside the target.\r\n');

  await target.selectOption('');
  await note.getByText('Outside the target.', { exact: true }).waitFor();
  await edit.click();
  await markdown.fill('Unsaved card draft');
  await page.evaluate(() => window.fixture.write('Canvas card note.md', '# External change\n'));
  await note.getByRole('button', { name: 'Save note', exact: true }).click();
  await note.getByRole('alert').getByText(/changed/).waitFor();
  assert.equal(await markdown.inputValue(), 'Unsaved card draft');
  assert.equal(await page.evaluate(() => window.fixture.read('Canvas card note.md')), '# External change\n');
}
