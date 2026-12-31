import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

async function withApp(run, initialize) {
  const server = await createServer({ cacheDir: 'node_modules/.vite-workspace-context',
    server: { host: '127.0.0.1', port: 4176, strictPort: false, hmr: false, watch: null } });
  let browser;
  try {
    await server.listen();
    const executablePath = process.env.LODE_TEST_BROWSER;
    browser = await chromium.launch(executablePath ? { executablePath } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(10000);
    const appUrl = new URL(server.resolvedUrls.local[0]);
    await page.context().route('**/*', (route) => new URL(route.request().url()).origin === appUrl.origin ? route.continue() : route.abort());
    await page.addInitScript(() => localStorage.setItem('lode.guided-tour.v1', 'seen'));
    if (initialize) await page.addInitScript(initialize);
    await page.goto(appUrl.href, { timeout: 30000 });
    await run(page, browser);
  } finally {
    await browser?.close();
    await server.close();
  }
}

async function seedPaletteNotes(page) {
  await page.addInitScript((notes) => {
    localStorage.setItem('lode.sample-project.v1', JSON.stringify(notes.map(([id, path, markdown]) => ({ id, path, markdown, kind: 'note' }))));
  }, [
    ['Start here.md', 'Start here.md', '[Guide](Writing/Guide.md)\n\nRoot needle.'],
    ['Writing/Paste to Markdown.md', 'Writing/Guide.md', '---\naliases: [Clipboard guide]\nstatus: Draft\neffort: 3\n---\nFolder needle.'],
    ['Writing/Wiki links.md', 'Writing/Incoming.md', '---\nstatus: Current\n---\nBacklink needle.\n\n[Home](../Start%20here.md)'],
    ['Daily notes.md', 'Archive/Writing/guide.md', 'Archive needle.'],
  ]);
  await page.reload();
}

async function runPaletteCommand(page, title) {
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog', { name: 'Command palette' });
  const input = dialog.getByRole('combobox', { name: 'Search the command palette' });
  await input.fill(`>${title}`);
  const option = dialog.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(title, { exact: true })) });
  await option.waitFor();
  assert.equal(await option.getAttribute('aria-selected'), 'true', title);
  assert.notEqual(await option.getAttribute('aria-disabled'), 'true', title);
  await input.press('Enter');
}

test('sliding note panels preserve the source and replace the branch to its right', { timeout: 60000 }, () => withApp(async (page) => {
  await runPaletteCommand(page, 'Toggle sliding note panels');
  const trail = page.getByRole('group', { name: 'Sliding note panels' });
  const start = trail.getByRole('region', { name: 'Start here', exact: true });
  const first = trail.getByRole('region', { name: 'First', exact: true });
  const child = trail.getByRole('region', { name: 'Child', exact: true });
  const alternate = trail.getByRole('region', { name: 'Alternate', exact: true });

  await start.getByText('First', { exact: true }).click();
  await first.getByRole('heading', { name: 'Destination', exact: true }).waitFor();
  const [viewport, source, target] = await Promise.all([trail.boundingBox(), start.boundingBox(), first.boundingBox()]);
  assert.ok(target.x >= source.x + source.width - 1, 'The linked note opens to the right');
  assert.ok(source.x + source.width > viewport.x && target.x < viewport.x + viewport.width, 'Both panels are in view');
  await first.getByText('Child', { exact: true }).click();
  await child.getByRole('button', { name: 'Previous panel' }).click();
  await first.getByRole('button', { name: 'Previous panel' }).click();
  await start.getByText('First', { exact: true }).click();
  assert.equal(await child.count(), 1, 'Revisiting the same link keeps the existing branch');
  await start.getByText('Alternate', { exact: true }).click();
  await alternate.getByText('Other branch.').waitFor();
  assert.equal(await first.count(), 0);
  assert.equal(await child.count(), 0);
  assert.equal(await page.getByRole('tab', { name: 'Start here', exact: true, selected: true }).count(), 1);

  await page.getByRole('button', { name: /^Note view:/ }).click();
  await page.getByRole('menu', { name: 'Note view' }).getByRole('menuitemcheckbox', { name: 'Sliding note panels' }).click();
  await trail.waitFor({ state: 'detached' });
  await page.locator('.reading-pane').getByText('Alternate', { exact: true }).click();
  await page.getByRole('tab', { name: 'Alternate', exact: true, selected: true }).waitFor();
}, () => {
  localStorage.setItem('lode.sample-project.v1', JSON.stringify([
    { id: 'Start here.md', path: 'Start here.md', kind: 'note', markdown: '[[First#Destination|First]]\n\n[[Alternate]]' },
    { id: 'Writing/Paste to Markdown.md', path: 'Writing/First.md', kind: 'note', markdown: '## Destination\n\n[Child](Child.md)' },
    { id: 'Writing/Wiki links.md', path: 'Writing/Child.md', kind: 'note', markdown: 'Child note.' },
    { id: 'Daily notes.md', path: 'Alternate.md', kind: 'note', markdown: 'Other branch.' },
  ]));
}));

test('folder previews show direct notes, refresh after save, and open notes', { timeout: 60000 }, () => withApp(async (page) => {
  const toggle = page.getByRole('button', { name: 'Folder previews', exact: true });
  const previews = page.getByRole('region', { name: 'Folder previews' });
  const files = page.getByRole('navigation', { name: 'Project files' });
  await previews.waitFor({ state: 'hidden' });
  await toggle.click();
  await previews.getByText('Root needle.', { exact: true }).waitFor();
  const [tree, list] = await Promise.all([files.boundingBox(), previews.boundingBox()]);
  assert.ok(list.x >= tree.x + tree.width, 'Preview list should sit beside Files on a wide window');
  await previews.getByRole('button', { name: /Start here/ }).waitFor();
  assert.equal(await previews.getByRole('button').count(), 1);

  const editor = page.getByRole('textbox', { name: 'Markdown editor' });
  await editor.press('Control+a');
  await page.keyboard.insertText('Saved preview text.');
  await editor.press('Control+s');
  await previews.getByText('Saved preview text.').waitFor();
  await previews.locator('time[datetime]').waitFor();

  await files.locator('[data-tree-path="Writing"]').click();
  await previews.getByText('Folder needle.').waitFor();
  assert.equal(await previews.getByRole('button').count(), 2);
  assert.equal(await previews.getByText('status: Draft').count(), 0);
  await previews.getByRole('button', { name: /^Guide/ }).click();
  await page.getByRole('tab', { name: 'Guide', exact: true, selected: true }).waitFor();
  await toggle.click();
  await previews.waitFor({ state: 'hidden' });
}, () => {
  localStorage.setItem('lode.sample-project.v1', JSON.stringify([
    { id: 'Start here.md', path: 'Start here.md', kind: 'note', markdown: 'Root needle.' },
    { id: 'Writing/Paste to Markdown.md', path: 'Writing/Guide.md', kind: 'note', markdown: '---\nstatus: Draft\n---\nFolder needle.' },
    { id: 'Daily notes.md', path: 'Archive/Daily notes.md', kind: 'note', markdown: 'Archive needle.' },
  ]));
}));

test('workspace tools show action names and current shortcuts on hover and keyboard focus', { timeout: 60000 }, () => withApp(async (page) => {
  const rail = page.getByRole('navigation', { name: 'Workspace tools' });
  const palette = rail.getByRole('button', { name: 'Command palette', exact: true });
  const settings = rail.getByRole('button', { name: 'Settings', exact: true });
  const tooltip = page.getByRole('tooltip');
  const defaultKey = process.platform === 'darwin' ? 'Cmd+K' : 'Ctrl+K';

  await page.mouse.move(2, 100);
  await palette.hover();
  await tooltip.getByText(`Command palette (${defaultKey})`, { exact: true }).waitFor();
  const railBounds = await rail.boundingBox();
  assert.ok((await tooltip.boundingBox()).x >= railBounds.x + railBounds.width, 'Tooltip should appear beside the toolbar');
  await page.keyboard.press('Escape');
  await tooltip.waitFor({ state: 'hidden' });

  await settings.hover();
  await tooltip.getByText('Settings', { exact: true }).waitFor();
  await page.mouse.move(2, 100);
  await tooltip.waitFor({ state: 'hidden' });

  await page.evaluate(() => {
    const key = 'lode.keyboard.v1';
    const newValue = JSON.stringify({ overrides: { palette: 'Alt+Shift+k' } });
    localStorage.setItem(key, newValue);
    window.dispatchEvent(new StorageEvent('storage', { key, newValue }));
  });
  await rail.getByRole('button', { name: 'Workspaces', exact: true }).focus();
  await page.keyboard.press('Tab');
  await tooltip.getByText(`Command palette (${process.platform === 'darwin' ? 'Option' : 'Alt'}+Shift+K)`, { exact: true }).waitFor();
  assert.equal(await palette.getAttribute('aria-describedby'), await tooltip.getAttribute('id'));
  await page.keyboard.press('Enter');
  await page.getByRole('dialog', { name: 'Command palette' }).waitFor();
  await tooltip.waitFor({ state: 'hidden' });
}, () => localStorage.setItem('lode.layout.v1', JSON.stringify({ toolRail: 'auto' }))));

test('switching open note tabs keeps the pane populated', { timeout: 60000 }, () => withApp(async (page) => {
  const pane = page.getByRole('region', { name: 'Note pane 1' });
  const note = (path) => pane.locator(`[data-note-path="${path}"] .cm-content`);
  const tab = (name) => page.getByRole('tab', { name, exact: true });
  const home = 'Start here.md';
  const wiki = 'Writing/Wiki links.md';
  await note(home).waitFor();
  await page.locator(`[data-tree-path="${wiki}"]`).click();
  await note(wiki).waitFor();
  const observed = await pane.evaluateHandle((element) => {
    const placeholders = new Set();
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (!(node instanceof Element)) continue;
          if (node.matches('.empty-state, .pane-placeholder') || node.querySelector('.empty-state, .pane-placeholder')) {
            placeholders.add(node.textContent.trim());
          }
        }
      }
    });
    observer.observe(element, { childList: true, subtree: true });
    return { observer, placeholders };
  });
  for (const [name, path] of [['Start here', home], ['Wiki links', wiki]]) {
    await tab(name).click();
    await note(path).waitFor();
    assert.equal(await tab(name).getAttribute('aria-selected'), 'true');
  }
  assert.deepEqual(await observed.evaluate(({ observer, placeholders }) => {
    observer.disconnect();
    return [...placeholders];
  }), []);
}));

test('tab bar and empty pane actions open notes in their own pane', { timeout: 60000 }, () => withApp(async (page) => {
  const header = page.locator('.workspace-tabs');
  const first = page.getByRole('region', { name: 'Note pane 1' });
  const second = page.getByRole('region', { name: 'Note pane 2' });
  const input = page.getByRole('combobox', { name: 'Search the command palette' });
  const tab = (container, name) => container.getByRole('tab', { name, exact: true, selected: true });
  const openFile = async (container) => {
    const trigger = container.getByRole('button', { name: 'Open files and tab actions', exact: true });
    await trigger.click();
    await container.getByRole('group', { name: 'Tab actions', exact: true }).getByRole('button', { name: 'Open file', exact: true }).click();
    assert.equal(await trigger.getAttribute('aria-expanded'), 'false');
  };
  const choose = async (title) => {
    await input.fill(title);
    await page.getByRole('option').filter({ hasText: title }).first().click();
  };

  await tab(header, 'Start here').waitFor();
  const initialTab = await tab(header, 'Start here').boundingBox();
  assert.ok(initialTab.width >= 140 && initialTab.height >= 36, JSON.stringify(initialTab));
  assert.equal(await header.getByRole('button', { name: 'New tab', exact: true }).count(), 0);
  await openFile(header);
  await choose('Wiki links');
  await tab(header, 'Wiki links').waitFor();

  await runPaletteCommand(page, 'Split right');
  const actions = second.locator('.empty-state-actions');
  const find = actions.getByRole('button', { name: 'Find a note', exact: true });
  await find.waitFor();
  const centered = await actions.evaluate((element) => {
    const group = element.getBoundingClientRect();
    const pane = element.parentElement.getBoundingClientRect();
    return Math.abs(group.x + group.width / 2 - pane.x - pane.width / 2) < 2
      && Math.abs(group.y + group.height / 2 - pane.y - pane.height / 2) < 30;
  });
  assert.ok(centered);

  await find.click();
  await choose('Daily notes');
  await tab(second, 'Daily notes').waitFor();

  await openFile(first);
  await choose('Paste to Markdown');
  await tab(first, 'Paste to Markdown').waitFor();
  await tab(second, 'Daily notes').waitFor();
}));

test('opening a note keeps workspace controls at their normal opacity', { timeout: 60000 }, () => withApp(async (page) => {
  const home = '00 Home.md';
  const next = 'Notes/First.md';
  const editor = (path) => page.locator(`[data-note-path="${path}"] .cm-content`);
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
  await editor(home).waitFor();
  await page.getByRole('tab', { name: 'Backlinks', exact: true }).click();
  await page.locator('.note-links-toolbar button:enabled').first().waitFor();
  await page.locator('[data-tree-path="Notes"]').click();

  const workspace = page.locator('.workspace');
  const controls = () => workspace.evaluate((element) => [
    '.workspace-tabs [role="tab"][aria-selected="true"]',
    '[data-tree-path="00 Home.md"]',
    '.note-links-toolbar button',
  ].map((selector) => getComputedStyle(element.querySelector(selector)).opacity));
  assert.deepEqual(await controls(), ['1', '1', '1']);

  await page.evaluate((path) => window.watchFixture.holdNoteRead(path), next);
  await page.locator(`[data-tree-path="${next}"]`).click();
  await page.waitForFunction(() => window.watchFixture.noteReadHeld());
  assert.deepEqual(await controls(), ['1', '1', '1']);
  assert.equal(await workspace.evaluate((element) => element.inert), true);
  assert.equal(await editor(home).count(), 1);

  await page.evaluate(() => window.watchFixture.releaseNoteRead());
  await editor(next).waitFor();
  assert.equal(await workspace.evaluate((element) => element.inert), false);
}, installWatchFixture));

test('project search appends ranked pages and replaces them when the corpus changes', { timeout: 60000 }, () => withApp(async (page) => {
  await page.evaluate(() => {
    for (let number = 1; number <= 81; number++) {
      window.watchFixture.add(`Note ${String(number).padStart(2, '0')}.md`, 'paginationneedle');
    }
    window.searchRequests = [];
    window.Worker = class extends Worker {
      constructor(url, options) {
        super(url, options);
        this.searchWorker = String(url).includes('search-worker');
      }
      postMessage(request, ...options) {
        if (this.searchWorker && ['search', 'page'].includes(request.type)) {
          window.searchRequests.push([request.type, request.offset, request.limit]);
        }
        super.postMessage(request, ...options);
      }
    };
  });
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
  await page.getByRole('tab', { name: 'Search', exact: true }).click();
  const search = page.getByRole('textbox', { name: 'Search project', exact: true });
  const results = page.getByRole('list', { name: 'Search results', exact: true });
  const more = page.getByRole('button', { name: 'Show more files', exact: true });
  await search.fill('content:paginationneedle');
  await page.getByText('81 files', { exact: true }).waitFor();
  await results.getByRole('button', { name: 'Note 40.md', exact: true }).waitFor();
  assert.equal(await results.locator('.file').count(), 40);
  await results.getByRole('button', { name: 'Note 01.md', exact: true }).evaluate((element) => { element.dataset.firstPage = ''; });
  await more.click();
  await results.getByRole('button', { name: 'Note 80.md', exact: true }).waitFor();
  assert.equal(await results.locator('.file').count(), 80);
  assert.equal(await results.locator('[data-first-page]').count(), 1);
  assert.deepEqual(await page.evaluate(() => window.searchRequests.slice(-2)), [['search', 0, 40], ['page', 40, 40]]);

  await page.locator('.document-pane[data-active] .cm-content').press('Control+End');
  await page.keyboard.insertText('\n\npaginationneedle');
  await page.getByText('82 files', { exact: true }).waitFor();
  assert.equal(await results.locator('.file').count(), 80);
  await more.click();
  await results.getByRole('button', { name: 'Note 81.md', exact: true }).waitFor();
  assert.equal(await results.locator('.file').count(), 82);
  assert.deepEqual(await page.evaluate(() => window.searchRequests.slice(-2)), [['search', 0, 80], ['page', 80, 40]]);

  await page.getByRole('combobox', { name: 'Sort search results' }).selectOption('name-desc');
  await results.locator('.file').first().and(results.getByRole('button', { name: 'Note 81.md', exact: true })).waitFor();
  assert.equal(await results.locator('.file').count(), 40);
}, installWatchFixture));

test('backlinks and the local graph reuse saved link resolution and account for unsaved edits', { timeout: 60000 }, () => withApp(async (page) => {
  const observed = await page.evaluate(async () => {
    const { Workspace } = await import('/src/lib/workspace.svelte.ts');
    const model = new Workspace();
    const source = 'Start here.md';
    const target = 'Writing/Wiki links.md';
    const resolver = model.resolver;
    const resolve = resolver.resolve.bind(resolver);
    let lookups = 0;
    resolver.resolve = (from, link) => { lookups++; return resolve(from, link); };
    const signal = new AbortController().signal;
    const direction = async () => (await model.localGraph(target, signal)).neighbors.find(({ path }) => path === source)?.direction;
    const first = await direction();
    const initialLookups = lookups;
    const backlink = (await model.incomingLinks(target, signal)).results.find(({ path }) => path === source)?.match;
    lookups = 0;
    const second = await direction();
    const reusedLookups = lookups;

    const document = model.documents.get(source);
    const original = document.draft;
    document.change('The link was removed.');
    try {
      const draft = await direction();
      const stillLinked = (await model.incomingLinks(target, signal)).results.some(({ path }) => path === source);
      return { first, initialLookups, backlink, second, reusedLookups, draft, stillLinked };
    } finally {
      document.change(original);
    }
  });
  assert.ok(observed.initialLookups > 0);
  assert.deepEqual({ ...observed, initialLookups: undefined }, {
    first: 'both', initialLookups: undefined, backlink: 'an alias', second: 'both', reusedLookups: 0,
    draft: 'outgoing', stillLinked: false,
  });
}, () => {
  localStorage.setItem('lode.sample-notes.v1.Start here.md', '# Home\n\nLinked through [[A sample alias|an alias]].');
  localStorage.setItem('lode.sample-notes.v1.Writing/Wiki links.md', '---\naliases: [A sample alias]\n---\n\n[[Start here]]');
}));

test('native project changes refresh affected folders in batches and reconcile missed events', { timeout: 60000 }, () => withApp(async (page) => {
  await page.clock.install();
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
  const tree = page.getByRole('navigation', { name: 'Project files' });
  const row = (path) => tree.locator(`[data-tree-path="${path}"]`);
  await row('00 Home.md').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Refresh project', exact: true }).count(), 0);
  await page.waitForFunction(() => window.watchFixture.reads('Unchanged/Deep') === 2);
  await page.evaluate(() => window.watchFixture.clearReads());
  await page.clock.fastForward(5500);
  assert.deepEqual(await page.evaluate(() => window.watchFixture.directoryReads()), []);

  await row('Notes').click();
  await page.evaluate(() => {
    const { add, emit } = window.watchFixture;
    add('Notes/Added.md', '# Added');
    add('Notes/Also added.md', '# Also added');
    add('Notes/First.md', '# First\n\nwatchneedle');
    emit({ create: { kind: 'file' } }, ['Notes/Added.md']);
    emit({ create: { kind: 'file' } }, ['Notes/Also added.md', 'Notes/Added.md']);
    emit({ modify: { kind: 'data' } }, ['Notes/First.md']);
    emit({ modify: { kind: 'data' } }, ['.git/index', 'lode-save-00000000-0000-0000-0000-000000000000.tmp']);
  });
  await row('Notes/Added.md').waitFor();
  await row('Notes/Also added.md').waitFor();
  assert.deepEqual(await page.evaluate(() => window.watchFixture.directoryReads()), [['Notes', 1]]);
  await page.getByRole('tab', { name: 'Search', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search project', exact: true }).fill('watchneedle');
  await page.getByRole('list', { name: 'Search results', exact: true }).getByRole('button', { name: /First\.md/u }).waitFor();
  await page.getByRole('tab', { name: 'Files', exact: true }).click();

  await row('Notes/Added.md').click();
  await page.getByRole('tab', { name: 'Added', exact: true, selected: true }).waitFor();
  await page.evaluate(() => {
    const { add, remove, emit } = window.watchFixture;
    remove('Notes/Added.md');
    remove('Old folder');
    remove('Old folder/Nested');
    remove('Old folder/Nested/Moved.md');
    add('Incoming', null);
    add('Incoming/Nested', null);
    add('Incoming/Nested/Moved.md', '# Moved');
    emit({ remove: { kind: 'file' } }, ['Notes/Added.md']);
    emit({ modify: { kind: 'rename', mode: 'both' } }, ['Old folder', 'Incoming']);
  });
  await row('Notes/Added.md').waitFor({ state: 'hidden' });
  await page.getByRole('tab', { name: 'Added', exact: true }).waitFor({ state: 'hidden' });
  await row('Old folder').waitFor({ state: 'hidden' });
  await row('Incoming').click();
  await row('Incoming/Nested').click();
  await row('Incoming/Nested/Moved.md').waitFor();
  assert.equal(await page.evaluate(() => window.watchFixture.reads('Unchanged/Deep')), 0);

  await page.evaluate(() => {
    const { add, emit } = window.watchFixture;
    add('Recovered by overflow.md', '# Overflow');
    emit('other', [], { flag: 'Rescan' });
  });
  await row('Recovered by overflow.md').waitFor();
  await page.evaluate(() => window.watchFixture.add('Recovered by timer.md', '# Timer'));
  await page.clock.fastForward(60_000);
  await row('Recovered by timer.md').waitFor();
}, installWatchFixture));

test('project ignore rules prune folders, filter search, and reload from the watcher', { timeout: 60000 }, () => withApp(async (page) => {
  await page.evaluate(() => {
    const { add } = window.watchFixture;
    add('build', null);
    add('build/Generated.md', '# Generated\n\nprojectignoreneedle');
    add('Notes/Drop.generated.md', '# Drop\n\nprojectignoreneedle');
    add('Notes/Keep.generated.md', '# Keep\n\nprojectignoreneedle');
    add('lode.ignore', '\uFEFF# Generated outputs\r\n/build/\r\n**/*.generated.md\r\n!/Notes/Keep.generated.md\r\n');
  });
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
  const row = (path) => page.locator(`[data-tree-path="${path}"]`);
  await row('Notes').click();
  await row('Notes/Keep.generated.md').waitFor();
  assert.equal(await row('Notes/Drop.generated.md').count(), 0);
  assert.equal(await row('build').count(), 0);
  assert.equal(await row('lode.ignore').count(), 0);
  assert.equal(await page.evaluate(() => window.watchFixture.reads('build')), 0);

  await page.getByRole('tab', { name: 'Search', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search project', exact: true }).fill('projectignoreneedle');
  const results = page.getByRole('list', { name: 'Search results', exact: true });
  await results.getByRole('button', { name: /Keep\.generated\.md/u }).waitFor();
  assert.equal(await results.getByRole('button', { name: /Drop\.generated\.md|Generated\.md/u }).count(), 0);

  await page.evaluate(() => {
    const { add, emit } = window.watchFixture;
    add('lode.ignore', '/build/\n');
    emit({ modify: { kind: 'data' } }, ['lode.ignore']);
  });
  await results.getByRole('button', { name: /Drop\.generated\.md/u }).waitFor();
  assert.equal(await page.evaluate(() => window.watchFixture.reads('build')), 0);

  await page.evaluate(() => {
    const { remove, emit } = window.watchFixture;
    remove('lode.ignore');
    emit({ remove: { kind: 'file' } }, ['lode.ignore']);
  });
  await results.getByRole('button', { name: /Generated\.md/u }).waitFor();
}, installWatchFixture));

test('project settings save separately from the profile and reload from the watcher', { timeout: 60000 }, () => withApp(async (page) => {
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
  const tree = page.getByRole('navigation', { name: 'Project files' });
  await tree.locator('[data-tree-path="00 Home.md"]').waitFor();
  const mode = () => page.locator('html').getAttribute('data-theme');
  const profileMode = await mode();
  const projectMode = profileMode === 'dark' ? 'light' : 'dark';
  const openProjectSettings = async () => {
    await page.getByRole('navigation', { name: 'Workspace tools' }).getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Project files', exact: true }).click();
  };

  await openProjectSettings();
  await page.getByRole('button', { name: 'Save settings in project' }).click();
  await page.getByRole('checkbox', { name: 'Use profile settings on this device' }).waitFor();
  await page.keyboard.press('Escape');
  await runPaletteCommand(page, `Switch to ${projectMode} mode`);
  await page.waitForFunction((mode) => JSON.parse(window.watchFixture.text('.lode')).settings.appearance.mode === mode, projectMode);
  assert.equal(await mode(), projectMode);
  assert.equal(await tree.locator('[data-tree-path=".lode"]').count(), 0);

  await openProjectSettings();
  const useProfile = page.getByRole('checkbox', { name: 'Use profile settings on this device' });
  await useProfile.check();
  assert.equal(await mode(), profileMode);
  await useProfile.uncheck();
  assert.equal(await mode(), projectMode);
  await page.keyboard.press('Escape');

  await page.evaluate((mode) => {
    const fixture = window.watchFixture;
    const file = JSON.parse(fixture.text('.lode'));
    file.settings.appearance.mode = mode;
    file.settings.keyboard = { extraPreference: true };
    delete file.settings.tree;
    fixture.add('.lode', '\uFEFF' + JSON.stringify(file));
    fixture.emit({ modify: { kind: 'data' } }, ['.lode']);
  }, profileMode);
  await page.waitForFunction((mode) => document.documentElement.dataset.theme === mode, profileMode);
  await runPaletteCommand(page, 'Repeat last command');
  await page.waitForFunction((mode) => JSON.parse(window.watchFixture.text('.lode').replace(/^\uFEFF/, '')).settings.appearance.mode === mode, projectMode);
  const saved = await page.evaluate(() => JSON.parse(window.watchFixture.text('.lode')).settings);
  assert.deepEqual(saved.keyboard, { extraPreference: true });
  assert.equal(saved.tree, undefined);

  // A sync client can replace .lode before its watcher event arrives.
  const outside = await page.evaluate(() => {
    const fixture = window.watchFixture;
    const file = JSON.parse(fixture.text('.lode').replace(/^\uFEFF/, ''));
    file.settings.showPasteOptions = false;
    const text = JSON.stringify(file);
    fixture.add('.lode', text);
    return text;
  });
  await runPaletteCommand(page, `Switch to ${profileMode} mode`);
  await page.getByText(/Could not save project settings/).first().waitFor();
  const reads = await page.evaluate(() => {
    const fixture = window.watchFixture;
    fixture.emit({ modify: { kind: 'name' } }, ['.lode']);
    return fixture.settingsReads();
  });
  await page.waitForFunction((reads) => window.watchFixture.settingsReads() > reads, reads);
  await openProjectSettings();
  assert.match(await page.getByRole('dialog').getByRole('alert').textContent(), /Project settings changed on disk/);
  assert.equal(await page.evaluate(() => window.watchFixture.text('.lode')), outside);

  // A Git checkout can first leave conflict markers and then remove the file.
  await page.evaluate(() => {
    const fixture = window.watchFixture;
    fixture.add('.lode', '<<<<<<< HEAD\n');
    fixture.emit({ modify: { kind: 'data' } }, ['.lode']);
  });
  await page.getByRole('dialog').getByText(/Could not read project settings/).waitFor();
  assert.equal(await mode(), projectMode);
  await page.evaluate(() => {
    const fixture = window.watchFixture;
    fixture.remove('.lode');
    fixture.emit({ remove: { kind: 'file' } }, ['.lode']);
  });
  await page.getByRole('button', { name: 'Save settings in project' }).waitFor();
  assert.equal(await mode(), profileMode);
}, installWatchFixture));

test('opening a Nextcloud folder works with polling when the native watcher cannot start', { timeout: 60000 }, () => withApp(async (page) => {
  await page.clock.install();
  await page.evaluate(() => window.watchFixture.failWatch());
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Open project' });
  await picker.getByText('Use a Nextcloud folder', { exact: true }).click();
  assert.equal(await picker.getByRole('link', { name: 'Nextcloud setup and conflict guide' }).getAttribute('href'),
    'https://docs.lodenotes.com/start/projects/#sync-a-project-with-nextcloud');
  await picker.getByRole('button', { name: 'Open synced folder…' }).click();
  const tree = page.getByRole('navigation', { name: 'Project files' });
  await tree.locator('[data-tree-path="00 Home.md"]').waitFor();
  await page.waitForFunction(() => window.watchFixture.attempted());
  const profileMode = await page.locator('html').getAttribute('data-theme');
  const projectMode = profileMode === 'dark' ? 'light' : 'dark';
  await page.evaluate((mode) => {
    const fixture = window.watchFixture;
    fixture.add('Recovered by fallback.md', '# Fallback');
    fixture.add('.lode', JSON.stringify({
      format: 'lode-project-settings', version: 1, settings: { appearance: { mode } },
    }));
  }, projectMode);
  await page.clock.runFor(5500);
  assert.equal(await tree.locator('[data-tree-path="Recovered by fallback.md"]').count(), 0);
  await page.clock.fastForward(25_000);
  await tree.locator('[data-tree-path="Recovered by fallback.md"]').waitFor();
  await page.waitForFunction((mode) => document.documentElement.dataset.theme === mode, projectMode);
}, installWatchFixture));

test('date sorting reuses metadata and refresh reads only changed closed notes', { timeout: 60000 }, () => withApp(async (page) => {
  await page.evaluate(() => {
    const { add } = window.watchFixture;
    add('00 Home.md', '# Home', 100);
    add('Notes/First.md', '# First', 100);
    add('Old folder/Nested/Moved.md', '# Moved', 100);
    add('Unchanged/Deep/Keep.md', '# Keep', 100);
    add('Alpha.md', '# Alpha', 2000);
    add('Beta.md', '# Beta', 3000);
    add('Photo.png', 'image', 1000);
  });
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
  await page.getByRole('navigation', { name: 'Project files' }).locator('[data-tree-path="00 Home.md"]').waitFor();
  await page.waitForFunction(() => window.watchFixture.reads('Unchanged/Deep') === 2);
  await page.getByText('Indexing project…', { exact: true }).waitFor({ state: 'hidden' });
  await page.evaluate(() => window.watchFixture.clearFileReads());

  const waitForOrder = (paths) => page.waitForFunction((expected) => {
    const actual = [...document.querySelectorAll('nav[aria-label="Project files"] [data-tree-path]')]
      .map((row) => row.dataset.treePath).filter((path) => expected.includes(path));
    return actual.join('|') === expected.join('|');
  }, paths);

  await page.getByRole('button', { name: 'Sort files and folders', exact: true }).click();
  await page.getByRole('menuitemradio', { name: 'Last edited (newest)', exact: true }).click();
  await waitForOrder(['Beta.md', 'Alpha.md', 'Photo.png']);
  assert.deepEqual(await page.evaluate(() => window.watchFixture.statReads()), [['Photo.png', 1]]);

  await page.evaluate(() => {
    const { add, emit, clearFileReads } = window.watchFixture;
    clearFileReads();
    add('Photo.png', 'image', 4000);
    emit({ modify: { kind: 'metadata', mode: 'write-time' } }, ['Photo.png']);
  });
  await waitForOrder(['Photo.png', 'Beta.md', 'Alpha.md']);
  assert.deepEqual(await page.evaluate(() => window.watchFixture.statReads()), [['Photo.png', 1]]);

  await page.evaluate(() => {
    window.watchFixture.clearFileReads();
    window.watchFixture.add('Alpha.md', '# Alpha\n\nrefreshneedle', 5000);
  });
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>Refresh project');
  await page.getByRole('option', { name: /^Refresh project\b/u }).click();
  await waitForOrder(['Alpha.md', 'Photo.png', 'Beta.md']);
  const reads = new Map(await page.evaluate(() => window.watchFixture.noteReads()));
  assert.equal(reads.get('Alpha.md'), 1);
  assert.equal(reads.has('Beta.md'), false);
  await page.getByRole('tab', { name: 'Search', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search project', exact: true }).fill('refreshneedle');
  await page.getByRole('list', { name: 'Search results', exact: true }).getByRole('button', { name: /Alpha\.md/u }).waitFor();
}, installWatchFixture));

test('plugin disk scans report each external attachment edit once', { timeout: 60000 }, () => withApp(async (page) => {
  const observations = await page.evaluate(async () => {
    const { Workspace } = await import('/src/lib/workspace.svelte.ts');
    const { DesktopVault } = await import('/src/lib/vault.ts');
    const model = new Workspace();
    const { root, add } = window.watchFixture;
    const vault = new DesktopVault(root);
    const path = 'Notes/Photo.png';
    model.vault = vault;
    model.observesPluginEvent = (type) => type === 'external-edit';
    const events = [];
    model.onPluginEvent = (_vault, event) => events.push(event);

    const observations = [];
    for (const [content, time] of [['first', 1000], ['first', 1000], ['other', 2000], ['other', 2000],
      ['third', null], ['third', 3000], ['third', 3000]]) {
      add(path, content, time);
      const { entries } = await vault.list();
      await model.checkPluginDisk(vault, entries);
      observations.push(events.splice(0));
    }
    return observations;
  });
  const modified = { type: 'external-edit', path: 'Notes/Photo.png', change: 'modified' };
  assert.deepEqual(observations, [[], [], [modified], [], [], [modified], []]);
}, installWatchFixture));

test('File Info reads metadata and Largest Attachments cancels, rescans, and filters a folder', { timeout: 60000 }, () => withApp(async (page) => {
  await page.evaluate(() => {
    const { add } = window.watchFixture;
    add('Notes/big.zip', 'a'.repeat(4096), new Date(2026, 0, 15, 23, 59).getTime());
    add('Notes/small.zip', 'a'.repeat(2048), new Date(2026, 0, 16).getTime());
    add('Notes/undated.zip', 'a'.repeat(1024));
    add('Notes/.hidden.zip', 'hidden');
    add('outside.zip', 'outside the folder');
    const invoke = window.__TAURI_INTERNALS__.invoke;
    window.__TAURI_INTERNALS__.invoke = async (command, args) => {
      const value = await invoke(command, args);
      if (command !== 'plugin:fs|lstat') return value;
      if (args.path.endsWith('/big.zip') && !window.releaseSizeRead) {
        await new Promise((resolve) => { window.releaseSizeRead = resolve; });
      }
      return { ...value, atime: null, readonly: true };
    };
  });
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
  const folder = page.locator('[data-tree-path="Notes"]');
  await folder.click();
  await page.locator('[data-tree-path="Notes/First.md"]').click();
  await runPaletteCommand(page, 'File Info');
  const info = page.getByRole('dialog', { name: 'File Info' });
  await info.getByText('7 bytes', { exact: true }).waitFor();
  assert.deepEqual(await info.locator('dd').allTextContents(), ['Notes', '7 bytes', 'Unavailable', 'Unavailable', 'Unavailable', 'Yes']);
  await info.getByRole('button', { name: 'Notes', exact: true }).click();
  await info.waitFor({ state: 'hidden' });

  await folder.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Largest Attachments' }).click();
  const sizes = page.getByRole('dialog', { name: 'Largest Attachments' });
  await sizes.getByRole('button', { name: 'Scan folder' }).click();
  await page.waitForFunction(() => Boolean(window.releaseSizeRead));
  await sizes.getByRole('button', { name: 'Cancel scan' }).click();
  await page.evaluate(() => window.releaseSizeRead());
  await sizes.getByText('Scan cancelled.').waitFor();
  assert.equal(await sizes.getByRole('list', { name: 'Largest Attachments' }).count(), 0);
  await sizes.getByRole('button', { name: 'Scan folder' }).click();
  const results = sizes.getByRole('list', { name: 'Largest Attachments' });
  await results.waitFor();
  const paths = () => results.locator('strong').allTextContents();
  const allPaths = ['Notes/big.zip', 'Notes/small.zip', 'Notes/undated.zip'];
  assert.deepEqual(await paths(), allPaths);
  const sort = sizes.getByLabel('Sort by');
  await sort.selectOption('date');
  assert.deepEqual(await sizes.getByRole('list', { name: 'Attachments', exact: true }).locator('strong').allTextContents(),
    ['Notes/small.zip', 'Notes/big.zip', 'Notes/undated.zip']);
  await sort.selectOption('size');
  const min = sizes.getByLabel('Minimum size (KiB)');
  const max = sizes.getByLabel('Maximum size (KiB)');
  const from = sizes.getByLabel('Modified from');
  const through = sizes.getByLabel('Modified through');
  await min.fill('2');
  await max.fill('4');
  assert.deepEqual(await paths(), allPaths.slice(0, 2));
  await min.fill('');
  await from.fill('2026-01-15');
  await through.fill('2026-01-15');
  assert.deepEqual(await paths(), ['Notes/big.zip']);
  await max.fill('2');
  await sizes.getByText('No attachments match these filters.').waitFor();
  await from.fill('2026-01-16');
  await sizes.getByText('The end date must be on or after the start date.').waitFor();
  await sizes.getByRole('button', { name: 'Clear filters' }).click();
  assert.deepEqual(await paths(), allPaths);
  await sizes.getByText('Total size of scanned files: 7,175 bytes', { exact: true }).waitFor();
}, installWatchFixture));

function installWatchFixture() {
  const root = 'C:/Projects/Native watch';
  const entries = new Map([
    ['00 Home.md', '# Home'],
    ['Notes', null],
    ['Notes/First.md', '# First'],
    ['Old folder', null],
    ['Old folder/Nested', null],
    ['Old folder/Nested/Moved.md', '# Moved'],
    ['Unchanged', null],
    ['Unchanged/Deep', null],
    ['Unchanged/Deep/Keep.md', '# Keep'],
  ]);
  const reads = new Map();
  const fileReads = new Map();
  const metadataReads = new Map();
  const modifiedAt = new Map();
  const projectFolderRequests = [];
  const restoredProjects = [];
  const fileManagerRequests = [];
  const eventCallbacks = new Map();
  const eventHandlers = new Map();
  const pendingDocuments = [];
  const loosePath = 'C:/Outside/Release Notes.md';
  const looseFile = { path: loosePath, kind: 'markdown', name: 'Release Notes.md', text: '# Standalone note' };
  const recentFiles = [];
  const openFiles = new Map();
  let nextFileId = 100;
  let openingDocument;
  let watcher;
  let failWatch = false;
  let attempted = false;
  let heldNotePath;
  let releaseNoteRead;
  let settingsReads = 0;
  const info = (path) => ({ isFile: typeof entries.get(path) === 'string', isDirectory: entries.get(path) === null, isSymlink: false,
    mtime: modifiedAt.get(path) ?? null, birthtime: null, size: new TextEncoder().encode(entries.get(path) ?? '').length });
  window.isTauri = true;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback: (callback) => {
      const id = eventCallbacks.size + 1;
      eventCallbacks.set(id, callback);
      return id;
    },
    invoke: async (command, args = {}) => {
      const path = args.path?.slice(root.length + 1);
      switch (command) {
        case 'plugin:event|listen': eventHandlers.set(args.event, eventCallbacks.get(args.handler)); return args.handler;
        case 'take_capture_request':
        case 'take_plugin_launches': return [];
        case 'loose_file':
          switch (args.request.action) {
            case 'launch': return pendingDocuments.shift() ?? null;
            case 'drop': if (args.request.open) pendingDocuments.push(looseFile); return null;
            case 'recent': return recentFiles.includes(args.request.path) ? looseFile : null;
            case 'remember': recentFiles.splice(0, recentFiles.length, loosePath); return null;
            case 'forget': recentFiles.splice(recentFiles.indexOf(args.request.path), 1); return null;
            case 'pickerState': return { recent: [...recentFiles], projects: [
              { label: 'project-other', root: 'C:/Projects/Journal', name: 'Journal' },
            ] };
            case 'focusProject': openingDocument = args.request.label; return null;
            case 'detach': openingDocument = loosePath; return null;
            default: return null;
          }
        case 'select_project_folder':
          if (args.rememberedOnly) {
            restoredProjects.push(args.recent);
            if (args.recent !== root) throw new Error('This project folder is unavailable.');
            return root;
          }
          projectFolderRequests.push(args.recent ?? null);
          return root;
        case 'show_project_in_file_manager': fileManagerRequests.push(args); return null;
        case 'plugin:dialog|open': throw new Error('Project selection should use select_project_folder.');
        case 'plugin:path|join': return args.paths.join('/');
        case 'plugin:fs|watch':
          attempted = true;
          if (failWatch) throw new Error('The watch backend is unavailable');
          if (args.paths[0] !== root || !args.options.recursive) throw new Error('Expected a recursive project watch');
          watcher = args.onEvent;
          return 1;
        case 'plugin:fs|read_dir':
          reads.set(path, (reads.get(path) ?? 0) + 1);
          return [...entries.keys()].filter((entry) => (entry.includes('/') ? entry.slice(0, entry.lastIndexOf('/')) : '') === path)
            .map((entry) => ({ name: entry.split('/').at(-1), ...info(entry) }));
        case 'plugin:fs|stat':
          metadataReads.set(path, (metadataReads.get(path) ?? 0) + 1);
          return info(path);
        case 'plugin:fs|lstat': return info(path);
        case 'plugin:fs|open':
          if (!info(path).isFile) throw new Error('File does not exist');
          openFiles.set(++nextFileId, { path, offset: 0 });
          return nextFileId;
        case 'plugin:fs|fstat': return info(openFiles.get(args.rid).path);
        case 'plugin:fs|read': {
          const file = openFiles.get(args.rid);
          const bytes = new TextEncoder().encode(entries.get(file.path)).slice(file.offset, file.offset + args.len);
          file.offset += bytes.length;
          const count = new Uint8Array(8);
          new DataView(count.buffer).setBigUint64(0, BigInt(bytes.length));
          return [...bytes, ...count];
        }
        case 'plugin:resources|close': openFiles.delete(args.rid); return null;
        case 'plugin:fs|read_file':
          if (!entries.has(path)) throw new Error('File does not exist');
          fileReads.set(path, (fileReads.get(path) ?? 0) + 1);
          if (path === heldNotePath) await new Promise((resolve) => { releaseNoteRead = resolve; });
          return new TextEncoder().encode(entries.get(path));
        case 'save_project_text': {
          const current = entries.get(path);
          if (current !== args.previous) return current;
          entries.set(path, args.markdown);
          return null;
        }
        case 'project_settings': {
          const current = entries.get('.lode');
          if (!args.write) {
            settingsReads++;
            return current ?? null;
          }
          if (current !== args.write.previous) throw new Error('Project settings changed on disk.');
          entries.set('.lode', args.write.text);
          return null;
        }
        default: return null;
      }
    },
  };
  window.watchFixture = {
    root,
    projectFolderRequests,
    fileManagerRequests,
    restoredProjects,
    openProjectNote: (relative) => {
      pendingDocuments.push({ project: { root, relative } });
      eventHandlers.get('loose-file-requested')?.({ payload: null });
    },
    dropLooseNote: () => eventHandlers.get('lode-files-dropped')?.({ payload: [1, [loosePath], { x: 12, y: 240 }] }),
    openingDocument: () => openingDocument,
    add: (path, content, time = null) => { entries.set(path, content); modifiedAt.set(path, time); },
    text: (path) => entries.get(path),
    remove: (path) => entries.delete(path),
    failWatch: () => { failWatch = true; },
    attempted: () => attempted,
    holdNoteRead: (path) => { heldNotePath = path; },
    noteReadHeld: () => Boolean(releaseNoteRead),
    releaseNoteRead: () => { heldNotePath = undefined; releaseNoteRead?.(); releaseNoteRead = undefined; },
    reads: (path) => reads.get(path) ?? 0,
    settingsReads: () => settingsReads,
    clearReads: () => reads.clear(),
    directoryReads: () => [...reads],
    clearFileReads: () => { fileReads.clear(); metadataReads.clear(); },
    noteReads: () => [...fileReads],
    statReads: () => [...metadataReads],
    emit: (type, paths, attrs = {}) => watcher.onmessage({ type, attrs,
      paths: paths.map((path) => '\\\\?\\' + `${root}/${path}`.replaceAll('/', '\\')) }),
  };
}

test('pane sidebars target their own pane, reveal at its edges, and restore with a workspace', { timeout: 60000 }, () => withApp(async (page) => {
  const first = page.getByRole('region', { name: 'Note pane 1' });
  const second = page.getByRole('region', { name: 'Note pane 2' });
  const files = second.getByRole('complementary', { name: 'Files in note pane 2' });
  const outline = second.getByRole('complementary', { name: 'Outline in note pane 2' });
  const borderColor = (pane) => pane.evaluate((element) => getComputedStyle(element).borderTopColor);
  assert.equal(await borderColor(first), 'rgb(102, 181, 138)');
  await page.getByRole('button', { name: 'Panes', exact: true }).click();
  await page.getByRole('menuitemradio', { name: '2 panes side by side' }).click();
  await second.waitFor();
  assert.equal(await page.locator('.pane-sidebar:visible').count(), 0);

  const actions = page.getByRole('button', { name: 'Open files and tab actions', exact: true }).nth(1);
  await actions.click();
  const sidebars = page.getByRole('group', { name: 'Pane sidebars', exact: true });
  const left = sidebars.getByRole('combobox', { name: /^Left sidebar \(Files\)/ });
  const right = sidebars.getByRole('combobox', { name: /^Right sidebar \(Outline\)/ });
  assert.equal(await left.inputValue(), 'hidden');
  assert.equal(await right.inputValue(), 'hidden');
  await left.selectOption('shown');
  await right.selectOption('auto');
  await page.keyboard.press('Escape');
  await files.getByRole('button', { name: 'Daily notes', exact: true }).click();
  await page.getByRole('tablist', { name: 'Open files in note pane 2' })
    .getByRole('tab', { name: 'Daily notes', selected: true }).waitFor();
  await page.getByRole('tablist', { name: 'Open files in note pane 1' })
    .getByRole('tab', { name: 'Start here', selected: true }).waitFor();
  await page.getByRole('complementary', { name: 'Project sidebar', exact: true }).waitFor();
  assert.equal(await borderColor(first), 'rgba(0, 0, 0, 0)');
  assert.equal(await borderColor(second), 'rgb(102, 181, 138)');
  assert.equal(await first.locator('.pane-sidebar').count(), 0);

  await page.mouse.move(0, 0);
  const clip = () => outline.evaluate((aside) => getComputedStyle(aside).clipPath);
  assert.notEqual(await clip(), 'none');
  const bounds = await outline.boundingBox();
  await page.mouse.move(bounds.x + bounds.width - 2, bounds.y + bounds.height / 2);
  assert.equal(await clip(), 'none');
  const heading = outline.getByRole('button', { name: /A starting point/ });
  await heading.click();
  assert.equal(await heading.getAttribute('aria-current'), 'location');

  await page.getByRole('button', { name: 'Workspaces', exact: true }).click();
  const workspaces = page.getByRole('dialog', { name: 'Workspaces' });
  await workspaces.getByLabel('Workspace name').fill('Pane sidebars');
  await workspaces.getByRole('button', { name: 'Save workspace' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Workspaces', exact: true }).click();
  await workspaces.getByRole('button', { name: /^Pane sidebars/ }).click();
  await files.waitFor();
  assert.equal(await outline.evaluate((aside) => aside.classList.contains('auto-hide')), true);

  await runPaletteCommand(page, 'Switch to light mode');
  await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
  await page.keyboard.press('Alt+1');
  await first.and(page.locator('[data-active]')).waitFor();
  assert.equal(await borderColor(first), 'rgb(82, 102, 60)');
  assert.equal(await borderColor(second), 'rgba(0, 0, 0, 0)');
}));

test('footnote placement is saved in the note and changes its reading view', { timeout: 60000 }, () => withApp(async (page) => {
  await runPaletteCommand(page, 'Switch to Read');
  const preview = page.getByRole('article', { name: 'Markdown preview' });
  const groups = preview.locator('section.footnotes');
  await groups.filter({ hasText: 'Beta note.' }).waitFor();
  assert.equal(await groups.count(), 1);

  await runPaletteCommand(page, 'Edit note properties');
  const properties = page.getByRole('dialog', { name: 'Note properties' });
  const placement = properties.getByLabel('Footnote placement');
  assert.equal(await placement.inputValue(), 'document');
  await placement.selectOption('h2');
  await properties.getByRole('button', { name: 'Close dialog' }).click();
  await preview.locator('section.footnotes + h2').filter({ hasText: 'Beta' }).waitFor();
  assert.equal(await groups.count(), 2);
  assert.equal(await groups.last().locator('ol').getAttribute('start'), '3');
  const secondReference = preview.getByRole('link', { name: 'Footnote 1', exact: true }).last();
  await secondReference.click();
  await groups.first().getByRole('link', { name: 'Back to reference 2 for footnote 1' }).click();
  assert.equal(await secondReference.evaluate((element) => document.activeElement === element), true);

  await runPaletteCommand(page, 'Save note');
  await page.reload();
  await runPaletteCommand(page, 'Edit note properties');
  assert.equal(await placement.inputValue(), 'h2');
}, () => {
  if (localStorage.getItem('lode.sample-notes.v1.Start here.md')) return;
  localStorage.setItem('lode.sample-notes.v1.Start here.md', [
    '# Chapter', '', '## Alpha', '', 'First claim.[^a]', '', '### Detail', '', 'More detail.^[Detail note.]', '',
    '## Beta', '', 'Second claim.[^a] Other claim.^[Beta note.]', '', '[^a]: Shared note.',
  ].join('\n'));
}));

test('writing statistics follow the selection and include section and project totals', { timeout: 90000 }, () => withApp(async (page) => {
  const status = page.getByLabel('Status bar');
  const wordCount = status.locator('.status-word-count');
  await wordCount.filter({ hasText: /^12 words$/ }).waitFor();
  await runPaletteCommand(page, 'Customize layout');
  const layout = page.getByRole('dialog', { name: 'Layout' });
  await layout.getByLabel('Status bar display').selectOption('detailed');
  await layout.getByRole('checkbox', { name: 'Reading time' }).uncheck();
  await layout.getByRole('checkbox', { name: 'Word counts in Outline' }).check();
  await layout.getByRole('button', { name: 'Close dialog' }).click();
  await status.locator('.status-sentences').waitFor();
  assert.equal(await status.locator('.status-reading').count(), 0);
  const outline = page.getByRole('navigation', { name: 'Table of contents' });
  await outline.getByRole('button', { name: /Chapter 6 words/ }).waitFor();
  await outline.getByRole('button', { name: /Detail 3 words/ }).waitFor();

  await runPaletteCommand(page, 'Switch to Source');
  const editor = page.getByRole('textbox', { name: 'Markdown editor' });
  await editor.press('Control+Home');
  for (let index = 0; index < 5; index++) await editor.press('Shift+ArrowRight');
  await wordCount.filter({ hasText: /^1 word · 5 chars selected$/ }).waitFor();
  assert.equal(await status.locator('.status-sentences').count(), 0);
  await editor.press('ArrowRight');
  await wordCount.filter({ hasText: /^12 words$/ }).waitFor();

  for (const mode of ['Split', 'Read']) {
    await runPaletteCommand(page, `Switch to ${mode}`);
    if (mode === 'Split') {
      await editor.press('Control+Home');
      await editor.press('Shift+ArrowRight');
      await wordCount.filter({ hasText: /^1 word · 1 char selected$/ }).waitFor();
    }
    await page.getByRole('article', { name: 'Markdown preview' }).getByText('你好世界。').evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    });
    await wordCount.filter({ hasText: /^2 words · 5 chars selected$/ }).waitFor();
    if (mode === 'Split') {
      await page.evaluate(() => window.getSelection().removeAllRanges());
      await wordCount.filter({ hasText: /^12 words$/ }).waitFor();
    }
  }
  await wordCount.click();
  const project = page.getByRole('dialog', { name: 'Project writing statistics' });
  await project.getByText('Totals for Markdown notes, including unsaved edits.').waitFor();
  const [notes, words] = await project.locator('dd').allTextContents();
  assert.deepEqual([notes, words], ['4', '16']);
  await project.getByRole('button', { name: 'Close dialog' }).click();
  await page.reload();
  await outline.getByRole('button', { name: /Chapter 6 words/ }).waitFor();
  assert.equal(await status.locator('.status-reading').count(), 0);
}, () => {
  localStorage.setItem('lode.sample-project.v1', JSON.stringify([
    { id: 'Start here.md', path: 'Start here.md', kind: 'note', markdown: 'Hello world. Write more.\n\n# Chapter\n\n你好世界。\n\n## Detail\n\nMore here.\n\n# End\n\nDone.' },
    { id: 'Writing/Paste to Markdown.md', path: 'Extra.md', kind: 'note', markdown: ' '.repeat(65_536) + 'Extra words.' },
    { id: 'Writing/Wiki links.md', path: 'Empty.md', kind: 'note', markdown: '' },
    { id: 'Daily notes.md', path: 'Daily notes.md', kind: 'note', markdown: 'Last note.' },
  ]));
}));

test('footnote clicks jump to definitions and return to the chosen reference', { timeout: 90000 }, () => withApp(async (page) => {
  for (const mode of ['Read', 'Split']) {
    await runPaletteCommand(page, `Switch to ${mode}`);
    const preview = page.getByRole('article', { name: 'Markdown preview' });
    const reference = preview.getByRole('link', { name: 'Footnote 1', exact: true }).nth(1);
    const footnote = preview.getByRole('listitem').filter({ hasText: 'The survey data.' });
    const originalUrl = page.url();
    await reference.click();
    assert.equal(await footnote.evaluate((element) => document.activeElement === element), true);
    await page.waitForFunction(() => document.querySelector('.reading-pane').scrollTop > 300);
    await footnote.getByRole('link', { name: 'Back to reference 2 for footnote 1' }).click();
    assert.equal(await reference.evaluate((element) => document.activeElement === element), true);
    await page.waitForFunction(() => {
      const bounds = document.activeElement.getBoundingClientRect();
      const pane = document.querySelector('.reading-pane').getBoundingClientRect();
      return bounds.top >= pane.top && bounds.bottom <= pane.bottom;
    });
    assert.equal(page.url(), originalUrl);
    const inline = preview.getByRole('link', { name: 'Footnote 2', exact: true });
    await inline.press('Enter');
    const inlineBack = preview.getByRole('link', { name: 'Back to reference 1 for footnote 2' });
    await inlineBack.press('Enter');
    assert.equal(await inline.evaluate((element) => document.activeElement === element), true);
  }

  await runPaletteCommand(page, 'Switch to Live Preview');
  const editor = page.getByRole('textbox', { name: 'Markdown editor' });
  await editor.locator('.cm-line').filter({ hasText: 'Second reference' }).getByRole('button', { name: 'Footnote 1', exact: true }).click();
  const currentLine = () => editor.evaluate(() => window.getSelection().anchorNode?.parentElement?.closest('.cm-line')?.textContent);
  assert.match(await currentLine(), /The survey data\./);
  await editor.getByRole('button', { name: 'Back to text for footnote 1' }).click();
  assert.match(await currentLine(), /Second reference\[\^survey\]/);
}, () => {
  localStorage.setItem('lode.sample-notes.v1.Start here.md', [
    'First reference[^survey].', '', 'Second reference[^survey]. Inline note.^[An inline note.]', '',
    ...Array.from({ length: 24 }, (_, index) => `Field entry ${index + 1}.\n`),
    '[^survey]: The survey data.', '',
  ].join('\n'));
}));

test('Live Preview creates, edits, and removes a typed footnote as part of the note', { timeout: 60000 }, () => withApp(async (page) => {
  await runPaletteCommand(page, 'Open settings');
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Editor', exact: true }).click();
  const settings = page.getByRole('dialog', { name: 'Editor', exact: true });
  const placement = settings.getByLabel('New footnote placement');
  assert.equal(await placement.inputValue(), 'document');
  assert.deepEqual(await placement.locator('option').evaluateAll((options) => options.map(({ value }) => value)), ['document', 'h1', 'heading']);
  await placement.selectOption('h1');
  await settings.getByRole('button', { name: 'Close dialog' }).click();

  const editor = page.getByRole('textbox', { name: 'Markdown editor' });
  const lines = editor.locator('.cm-line');
  const inline = editor.getByRole('button', { name: 'Footnote 1', exact: true });
  assert.equal(await inline.evaluate((element) => getComputedStyle(element).verticalAlign), 'super');
  await inline.click();
  await lines.filter({ hasText: '^[Inline citation]' }).waitFor();

  await lines.filter({ hasText: 'Lead sentence.' }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('[^source');
  await page.keyboard.insertText(']');
  const prompt = page.getByRole('button', { name: 'Edit footnote', exact: true });
  await prompt.click();
  await prompt.waitFor({ state: 'hidden' });
  await page.keyboard.insertText('Citation text');
  const definition = lines.filter({ hasText: '[^source]: Citation text' });
  await definition.waitFor();
  const documentLines = await lines.allTextContents();
  assert.ok(documentLines.findIndex((line) => line.includes('Citation text')) < documentLines.indexOf('Next heading'));
  await editor.getByRole('button', { name: 'Back to text for footnote 2' }).click();
  await lines.filter({ hasText: 'Lead sentence.[^source]' }).waitFor();

  await page.keyboard.press('End');
  for (const _ of '[^source]') await page.keyboard.press('Shift+ArrowLeft');
  await page.keyboard.press('Backspace');
  await definition.waitFor({ state: 'detached' });
  await page.keyboard.press('Control+z');
  await definition.waitFor();

  await lines.filter({ hasText: 'Last sentence.' }).click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('[^other]');
  await prompt.waitFor();
  await page.keyboard.press('ArrowLeft');
  await prompt.waitFor({ state: 'hidden' });
}, () => {
  localStorage.setItem('lode.sample-notes.v1.Start here.md', '# First heading\n\nIntro.^[Inline citation]\n\nLead sentence.\n\n## Details\n\nDetails.\n\n# Next heading\n\nLast sentence.');
}));

test('Live Preview skips superseded footnote analyses and shares the current result with navigation', { timeout: 60000 }, () => withApp(async (page) => {
  const editor = page.getByRole('textbox', { name: 'Markdown editor' });
  const reference = (number) => editor.getByRole('button', { name: `Footnote ${number}`, exact: true });
  await page.waitForFunction(() => window.footnoteFixture.held === 1);

  await editor.press('Control+Home');
  await page.keyboard.insertText('New ');
  await page.keyboard.insertText('[^new]. ');
  await page.keyboard.insertText('And ');
  await editor.evaluate((element) => element.blur());
  assert.equal(await editor.locator('.cm-line').first().textContent(), 'New [^new]. And Original [^old].');

  await page.evaluate(() => window.footnoteFixture.release());
  await page.waitForFunction(() => window.footnoteFixture.held === 1);
  assert.equal(await reference(1).count(), 0, 'The older worker reply must not decorate the edited document');
  assert.deepEqual(await page.evaluate(() => window.footnoteFixture.requestStarts), [
    'Original [^old].',
    'New [^new]. And Original [^old].',
  ]);
  await page.evaluate(() => window.footnoteFixture.release());
  await reference(2).waitFor();
  await reference(1).click();
  await runPaletteCommand(page, 'Jump between footnote reference and definition');
  assert.equal(await page.evaluate(() => getSelection()?.toString()), '[^new]');
  assert.equal(await page.evaluate(() => window.footnoteFixture.requestStarts.length), 2);
}, () => {
  const source = 'Original [^old].\n\n[^old]: Old definition.\n\n[^new]: New definition.\n\n' +
    'Field notes with observations, **emphasis**, and `source text`.\n\n'.repeat(2300);
  localStorage.setItem('lode.sample-notes.v1.Start here.md', source);
  const requestStarts = [];
  const replies = [];
  window.Worker = class extends Worker {
    constructor(url, options) {
      super(url, options);
      if (!String(url).includes('note-analysis-worker')) return;
      this.addEventListener('message', (event) => {
        if (!event.isTrusted || event.data.result?.kind !== 'footnotes') return;
        event.stopImmediatePropagation();
        replies.push(() => this.dispatchEvent(new MessageEvent('message', { data: event.data })));
      });
    }
    postMessage(data, ...options) {
      if (data.job?.kind === 'footnotes') requestStarts.push(data.job.source.split('\n', 1)[0]);
      super.postMessage(data, ...options);
    }
  };
  window.footnoteFixture = {
    requestStarts,
    get held() { return replies.length; },
    release: () => replies.shift()(),
  };
}));

test('inline titles rename files and retarget links without changing Markdown headings', { timeout: 60000 }, () => withApp(async (page) => {
  const titleButton = (name) => page.getByRole('button', { name: `Rename note: ${name}`, exact: true });
  const field = page.getByRole('textbox', { name: 'Note title', exact: true });
  const tab = (name) => page.getByRole('tab', { name, exact: true, selected: true });
  const savedNote = (path) => page.evaluate((path) => {
    const notes = JSON.parse(localStorage.getItem('lode.sample-project.v1'));
    return notes.find((note) => note.path === path)?.markdown;
  }, path);

  await titleButton('Start here').click();
  await page.keyboard.insertText('Cancelled');
  assert.equal(await field.inputValue(), 'Cancelled');
  await field.press('Escape');
  await titleButton('Start here').waitFor();
  await tab('Start here').waitFor();

  await titleButton('Start here').click();
  await field.fill('Daily notes');
  await field.press('Enter');
  await titleButton('Start here').waitFor();
  await page.locator('.workspace [role="alert"]').filter({ hasText: 'Daily notes.md' }).waitFor();
  await tab('Start here').waitFor();

  await runPaletteCommand(page, 'Switch to Split');
  await page.locator('.reading-pane .markdown-body').waitFor();
  assert.equal(await page.locator('.reading-pane .note-title').count(), 0);
  const editor = page.getByRole('textbox', { name: 'Markdown editor' });
  await editor.press('Control+End');
  await page.keyboard.insertText('A saved edit.');
  await titleButton('Start here').click();
  await field.fill('  Project home.md  ');
  await field.press('Enter');
  await tab('Project home').waitFor();
  assert.match(await savedNote('Project home.md'), /^# Start here\n[\s\S]*A saved edit\.$/);
  assert.match(await savedNote('Daily notes.md'), /\[\[Project home\]\]/);

  await runPaletteCommand(page, 'Switch to Read');
  await page.locator('.reading-pane').getByRole('button', { name: 'Rename note: Project home' }).click();
  await field.fill('Project overview');
  await page.locator('.reading-pane .markdown-body h1').click();
  await tab('Project overview').waitFor();
  assert.match(await savedNote('Project overview.md'), /^# Start here\n/);
  assert.equal(await savedNote('Project home.md'), undefined);

  await page.reload();
  await titleButton('Project overview').waitFor();
}, () => {
  localStorage.setItem('lode.sample-notes.v1.Start here.md', '# Start here\n\nThis heading should survive a rename.\n');
}));

test('Ctrl+K copies selections and edits properties without leaving the active note', { timeout: 60000 }, () => withApp(async (page) => {
  await seedPaletteNotes(page);
  const editor = page.locator('.document-pane[data-active] .cm-content');
  const run = (title) => runPaletteCommand(page, title);
  const choose = async (title, query, path = query) => {
    const picker = page.getByRole('dialog', { name: title });
    const input = picker.getByRole('combobox');
    await input.fill(query);
    await picker.getByRole('option').filter({ hasText: path }).waitFor();
    await input.press('Enter');
  };
  const saved = (path) => page.evaluate((path) =>
    JSON.parse(localStorage.getItem('lode.sample-project.v1')).find((note) => note.path === path).markdown, path);
  await editor.waitFor();
  await run('Switch to Source');
  const original = await saved('Start here.md');
  for (const [title, button] of [
    ['Append selection to another note', 'Append selection'],
    ['Prepend selection to another note', 'Prepend selection'],
    ['Copy selection to another note', 'Copy selection'],
  ]) {
    await editor.press('Control+Home');
    await editor.press('Shift+End');
    await run(title);
    await choose('Choose a destination note', 'Writing/Incoming.md');
    const dialog = page.getByRole('dialog', { name: 'Copy selection to another note' });
    if (button === 'Copy selection') await dialog.getByLabel('Placement').selectOption('prepend');
    await dialog.getByRole('button', { name: button }).click();
    await dialog.waitFor({ state: 'hidden' });
  }
  assert.equal(await saved('Start here.md'), original);
  assert.equal(await saved('Writing/Incoming.md'),
    '---\nstatus: Current\n---\n[Guide](Guide.md)\n\n[Guide](Guide.md)\n\nBacklink needle.\n\n[Home](../Start%20here.md)\n\n[Guide](Guide.md)');
  assert.equal(await page.getByRole('tab', { name: 'Start here', selected: true, exact: true }).count(), 1);

  await run('Add property');
  const properties = page.getByRole('dialog', { name: 'Note properties' });
  await properties.getByLabel('Name').fill('status');
  await properties.getByLabel('Value').fill('Current');
  await properties.getByRole('button', { name: 'Add property' }).click();
  await properties.getByRole('button', { name: 'Close dialog' }).click();
  for (const [kind, value] of [['alias', 'My note'], ['tag', '#projects/active']]) {
    await run(`Add ${kind}`);
    const dialog = page.getByRole('dialog', { name: `Add ${kind}` });
    await dialog.getByRole('textbox').fill(value);
    await dialog.getByRole('button', { name: `Add ${kind}` }).click();
  }
  await run('Copy properties from another note');
  await choose('Choose a note to copy properties from', 'Clipboard guide', 'Writing/Guide.md');
  await page.waitForFunction(() =>
    JSON.parse(localStorage.getItem('lode.sample-project.v1')).find((note) => note.path === 'Start here.md').markdown.includes('effort: 3'));
  assert.match(await saved('Start here.md'), /"status": "Current"\n"aliases": \["My note"\]\n"tags": \["projects\/active"\]\neffort: 3/u);
}));

test('moves selected Markdown to an existing note with or without a link', { timeout: 60000 }, () => withApp(async (page) => {
  await seedPaletteNotes(page);
  await runPaletteCommand(page, 'Switch to Source');
  const editor = page.getByRole('textbox', { name: 'Markdown editor' });
  const saved = () => page.evaluate(() => Object.fromEntries(
    JSON.parse(localStorage.getItem('lode.sample-project.v1')).map(({ path, markdown }) => [path, markdown])));
  const original = await saved();
  const title = 'Move selection to another note';
  const dialog = page.getByRole('dialog', { name: title });
  const leaveLink = dialog.getByLabel('Leave a link in the source note');
  const openFromContext = async () => {
    await editor.press('Shift+F10');
    await page.getByRole('menuitem', { name: title }).click();
  };
  const choose = async () => {
    const picker = page.getByRole('dialog', { name: 'Choose a destination note' });
    const input = picker.getByRole('combobox');
    await picker.getByRole('option').first().waitFor();
    assert.equal(await picker.getByRole('option').filter({ hasText: 'Start here.md' }).count(), 0);
    await input.fill('Writing/Incoming.md');
    await picker.getByRole('option').filter({ hasText: 'Writing/Incoming.md' }).click();
  };
  await editor.press('Control+Home');
  await editor.press('Shift+End');
  await runPaletteCommand(page, title);
  await choose();
  assert.equal(await leaveLink.isChecked(), true);
  await dialog.getByRole('button', { name: 'Close dialog' }).click();
  assert.deepEqual(await saved(), original);

  await editor.press('Control+Home');
  await editor.press('Shift+End');
  await openFromContext();
  await choose();
  await dialog.getByRole('button', { name: 'Move selection', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  await editor.getByText('[Incoming](Writing/Incoming.md)', { exact: true }).waitFor();
  let notes = await saved();
  assert.equal(notes['Start here.md'], '[Incoming](Writing/Incoming.md)\n\nRoot needle.');
  assert.equal(notes['Writing/Incoming.md'], original['Writing/Incoming.md'] + '\n\n[Guide](Guide.md)');

  await editor.press('Control+End');
  await editor.press('Shift+Home');
  await openFromContext();
  await choose();
  await leaveLink.uncheck();
  await dialog.getByRole('button', { name: 'Move selection', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  notes = await saved();
  assert.equal(notes['Start here.md'], '[Incoming](Writing/Incoming.md)\n\n');
  assert.equal(notes['Writing/Incoming.md'], original['Writing/Incoming.md'] + '\n\n[Guide](Guide.md)\n\nRoot needle.');
  assert.equal(await page.getByRole('tab', { name: 'Start here', selected: true, exact: true }).count(), 1);
}));

test('Ctrl+K finds note audits and starts editable scoped searches', { timeout: 60000 }, () => withApp(async (page) => {
  await seedPaletteNotes(page);
  const editor = page.locator('.document-pane[data-active] .cm-content');
  const run = (title) => runPaletteCommand(page, title);
  const search = page.getByRole('textbox', { name: 'Search project' });
  const results = page.getByRole('list', { name: 'Search results' });
  await editor.waitFor();
  for (const [title, label, expected] of [
    ['Find orphan notes', 'Orphan notes', /Archive\/Writing/u],
    ['Find notes with no outgoing links', 'Notes with no outgoing links', /Writing/u],
    ['Find duplicate titles', 'Duplicate titles', /Archive\/Writing/u],
  ]) {
    await run(title);
    const audit = page.getByRole('dialog', { name: label });
    await audit.getByRole('option').filter({ hasText: expected }).first().waitFor();
    assert.equal(await audit.locator('.palette-option').count(), label === 'Orphan notes' ? 1 : 2);
    await audit.getByRole('combobox', { name: 'Search the command palette' }).press('Escape');
  }

  await run('Search backlinks');
  assert.match(await search.inputValue(), /linksto:"Start here\.md"/u);
  await results.getByRole('button', { name: /Incoming.md/u }).waitFor();
  const query = await search.inputValue();
  await search.fill(query + ' needle');
  await results.getByRole('button', { name: /Backlink needle/u }).waitFor();
  assert.equal(await results.getByRole('button', { name: /Guide.md/iu }).count(), 0);

  await run('Search current folder');
  await results.getByRole('button', { name: /Start here.md/u }).waitFor();
  assert.equal(await results.getByRole('button', { name: /Incoming.md/u }).count(), 0);
  await run('Switch to Source');
  await editor.press('Control+End');
  await editor.press('Shift+Home');
  await run('Search selection');
  assert.equal(await search.inputValue(), '"Root needle."');
  await run('Switch to Read');
  await page.locator('.document-pane[data-active] .reading-pane p').filter({ hasText: 'Root needle.' }).evaluate((paragraph) => {
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(paragraph);
    selection.removeAllRanges();
    selection.addRange(range);
  });
  await run('Search selection');
  assert.equal(await search.inputValue(), '"Root needle."');

  for (const [kind, example] of [['titles', 'title'], ['aliases', 'alias'], ['tasks', 'task'], ['properties', 'property'], ['attachments', 'pdf']]) {
    await run(`Search ${kind}`);
    assert.deepEqual(await search.evaluate((input) => [document.activeElement === input, input.value.slice(input.selectionStart, input.selectionEnd)]), [true, example]);
  }
  await run('Search titles');
  await search.press('End');
  await search.fill('file:"Incoming"');
  await results.getByRole('button', { name: /Incoming.md/u }).click();
  await run('Search current folder');
  await results.getByRole('button', { name: /Incoming.md/u }).waitFor();
  await results.getByRole('button', { name: /Guide.md/u }).waitFor();
  assert.equal(await results.getByRole('button', { name: /Archive\/Writing/u }).count(), 0);
}));

test('Ctrl+K inserts local dates, a refreshable TOC, footnotes, and Markdown blocks', { timeout: 60000 }, () => withApp(async (page) => {
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  const editor = page.locator('.document-pane[data-active] .cm-content');
  const read = async () => (await editor.locator('.cm-line').allTextContents()).join('\n');
  const run = async (title) => {
    await page.keyboard.press('Control+k');
    const input = palette.getByRole('combobox', { name: 'Search the command palette' });
    await input.fill(`>${title}`);
    const option = palette.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(title, { exact: true })) });
    await option.and(palette.locator(':not([aria-disabled="true"])')).waitFor();
    assert.equal(await option.getAttribute('aria-selected'), 'true', title);
    assert.notEqual(await option.getAttribute('aria-disabled'), 'true', title);
    await input.press('Enter');
    await palette.waitFor({ state: 'hidden' });
  };
  const replace = async (text) => {
    await editor.press('Control+a');
    await page.keyboard.insertText(text);
  };

  await editor.waitFor();
  const sidebarTabs = page.getByRole('tablist', { name: 'Note sidebar views' });
  await sidebarTabs.getByRole('tab', { name: 'Outline', selected: true }).waitFor();
  assert.equal(await sidebarTabs.getByRole('tab', { name: 'Footnotes' }).count(), 0);
  await run('Switch to Source');
  await run('Configure date and time formats');
  await page.getByLabel('Date format', { exact: true }).fill('[date=]DD/MM/YYYY');
  await page.getByLabel('Time format', { exact: true }).fill('[ time=]HH:mm');
  await page.getByLabel('Timestamp format', { exact: true }).fill('[ timestamp=]YYYY-MM-DD[T]HH:mm:ssZ');
  await page.getByRole('button', { name: 'Save formats' }).click();
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
  await page.reload();
  await editor.waitFor();
  await replace('replace me');
  await editor.press('Control+a');
  await run('Insert local date');
  await run('Insert local time');
  await run('Insert local timestamp');
  assert.match(await read(), /^date=\d{2}\/\d{2}\/\d{4} time=\d{2}:\d{2} timestamp=\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$/);

  await replace('---\nlabel: example\n---\n# Root\n\n## Repeat\n\n## Repeat\n\n```\n# Fake\n<!-- lode:toc -->\n<!-- /lode:toc -->\n```');
  await run('Insert or refresh table of contents');
  assert.match(await read(), /^---\nlabel: example\n---\n\n<!-- lode:toc -->\n\n- \[Root\]\(#root\)\n  - \[Repeat\]\(#repeat\)\n  - \[Repeat\]\(#repeat-1\)/);
  await editor.press('Control+End');
  await page.keyboard.insertText('\n\n# Another');
  await run('Insert or refresh table of contents');
  assert.match(await read(), /- \[Another\]\(#another\)\n\n<!-- \/lode:toc -->/);
  assert.equal((await read()).match(/<!-- lode:toc -->/g).length, 2);
  await run('Switch to Split');
  const duplicate = page.locator('.reading-pane [data-target="#repeat-1"]');
  const secondHeading = page.locator('.reading-pane [data-heading="repeat"]').nth(1);
  await secondHeading.evaluate((heading) => {
    const scroll = heading.scrollIntoView.bind(heading);
    heading.scrollIntoView = (options) => { heading.dataset.scrolledTo = 'true'; scroll(options); };
  });
  await duplicate.click();
  await page.locator('.reading-pane [data-heading="repeat"][data-scrolled-to]').waitFor();
  await run('Switch to Source');

  await replace('Claim.\n\nKeep this paragraph.');
  await editor.press('Control+Home');
  await editor.press('End');
  await run('Insert named footnote');
  await page.getByLabel('Footnote name').fill('source-1');
  await page.getByLabel('Definition', { exact: true }).fill('The reference material.');
  await page.getByRole('button', { name: 'Insert footnote' }).click();
  assert.equal(await read(), 'Claim.[^source-1]\n\nKeep this paragraph.\n\n[^source-1]: The reference material.\n');
  await run('Jump between footnote reference and definition');
  assert.equal(await page.evaluate(() => getSelection()?.toString().trimEnd()), '[^source-1]: The reference material.');
  await run('Jump between footnote reference and definition');
  assert.equal(await page.evaluate(() => getSelection()?.toString().trimEnd()), '[^source-1]');

  await editor.press('Control+Home');
  await editor.press('ArrowDown');
  await editor.press('ArrowDown');
  await editor.press('End');
  await run('Insert named footnote');
  await page.getByLabel('Footnote name').fill('source-1');
  await page.getByRole('button', { name: 'Insert footnote' }).click();
  assert.equal(await read(), 'Claim.[^source-1]\n\nKeep this paragraph.[^source-1]\n\n[^source-1]: The reference material.\n');

  const toolbar = page.getByRole('group', { name: 'Markdown formatting' });
  const addFootnote = toolbar.getByRole('button', { name: 'Add footnote' });
  assert.equal(await addFootnote.getAttribute('title'), 'Add footnote (Ctrl+Alt+Shift+F)');
  await replace('Claim.');
  await editor.press('End');
  await toolbar.hover({ position: { x: 4, y: 2 } });
  await addFootnote.click();
  assert.equal(await read(), 'Claim.^[]');
  await page.keyboard.insertText('A source.');
  assert.equal(await read(), 'Claim.^[A source.]');

  await replace('Selected text');
  await editor.press('Control+a');
  await editor.press('Control+Alt+Shift+F');
  assert.equal(await read(), '^[Selected text]');

  await replace('x^2');
  await editor.press('Control+a');
  await run('Insert math block');
  assert.equal(await read(), '$$\nx^2\n$$');
  await run('Undo');
  assert.equal(await read(), 'x^2');
  await replace('flowchart LR\n  A --> B');
  await editor.press('Control+a');
  await run('Insert Mermaid block');
  assert.equal(await read(), '```mermaid\nflowchart LR\n  A --> B\n```');
}, () => {
  if (!localStorage.getItem('lode.layout.v1')) localStorage.setItem('lode.layout.v1', JSON.stringify({ detailsTab: 'footnotes' }));
}));

test('Ctrl+K inserts links and embeds from the project picker', { timeout: 60000 }, () => withApp(async (page) => {
  await page.addInitScript(() => localStorage.setItem('lode.sample-notes.v1.Writing/Wiki links.md',
    '---\naliases: [Link notes]\n---\n# Links\n\n## References\n\nPick this block. ^pick-me\n'));
  await page.reload();
  const paletteInput = page.getByRole('combobox', { name: 'Search the command palette' });
  const editor = page.locator('.document-pane[data-active] .cm-content');
  const picker = page.getByRole('dialog', { name: 'Insert link from project' });
  const run = async (title) => {
    await page.keyboard.press('Control+k');
    await paletteInput.fill(`>${title}`);
    await paletteInput.press('Enter');
  };
  const chooseNote = async () => {
    const notes = picker.getByRole('combobox', { name: 'Search project notes' });
    await notes.fill('Link notes');
    await picker.getByRole('option', { name: /Wiki links/ }).waitFor();
    await notes.press('Enter');
  };
  await editor.waitFor();
  await run('Switch to Source');
  await editor.press('Control+a');
  await page.keyboard.insertText('my reference');
  await editor.press('Control+a');
  await run('Insert link from project');
  await chooseNote();
  await picker.getByLabel('Link target').selectOption('heading');
  const headings = picker.getByRole('combobox', { name: 'Search headings in this note' });
  await headings.fill('references');
  await picker.getByRole('option', { name: /References/ }).waitFor();
  await headings.press('Enter');
  assert.equal(await picker.getByLabel('Display text').inputValue(), 'my reference');
  await picker.getByRole('button', { name: 'Insert link' }).click();
  assert.deepEqual(await editor.locator('.cm-line').allTextContents(), ['[my reference](Writing/Wiki%20links.md#references)']);

  await editor.press('Enter');
  await run('Insert link from project');
  await chooseNote();
  await picker.getByLabel('Format').selectOption('wiki');
  await picker.getByRole('button', { name: 'Insert link' }).click();
  assert.match(await editor.innerText(), /\[\[Wiki links\]\]/);

  await editor.press('Enter');
  await run('Insert link from project');
  await chooseNote();
  await picker.getByLabel('Link target').selectOption('block');
  const blocks = picker.getByRole('combobox', { name: 'Search blocks in this note' });
  await blocks.fill('pick-me');
  await picker.getByRole('option', { name: /Pick this block/ }).waitFor();
  await blocks.press('Enter');
  await picker.getByLabel('Format').selectOption('embed');
  await picker.getByLabel('Display text').fill('Source passage');
  await picker.getByRole('button', { name: 'Insert embed' }).click();
  assert.match(await editor.innerText(), /!\[\[Wiki links#\^pick-me\|Source passage\]\]/);
}));

test('Ctrl+K runs file, editor, and unlinked mention actions', { timeout: 60000 }, () => withApp(async (page) => {
  await page.addInitScript(() => localStorage.setItem('lode.sample-notes.v1.Daily notes.md',
    '# Daily notes\n\nThe Paste to Markdown guide is helpful.\n'));
  await page.reload();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);

  const choose = async (title, query = `>${title}`) => {
    await page.keyboard.press('Control+k');
    const input = page.getByRole('combobox', { name: 'Search the command palette' });
    await input.fill(query);
    const option = page.getByRole('option', { selected: true }).filter({ has: page.getByText(title, { exact: true }) });
    await option.waitFor();
    await input.press('Enter');
  };

  await page.locator('.cm-content').waitFor();
  await choose('Paste to Markdown', 'Writing/Paste to Markdown');
  await choose('Copy note link');
  await page.waitForFunction(async () => await navigator.clipboard.readText() === '[Paste to Markdown](</Writing/Paste%20to%20Markdown.md>)');
  await choose('Copy project-relative path');
  await page.waitForFunction(async () => await navigator.clipboard.readText() === 'Writing/Paste to Markdown.md');

  await choose('Find unlinked mentions');
  await page.getByRole('tab', { name: 'Backlinks', selected: true }).waitFor();
  await page.getByRole('button', { name: 'Link mention in Daily notes.md' }).waitFor();

  await choose('Open current file in other pane');
  const editor = page.locator('.document-pane[data-active] .cm-content');
  await editor.waitFor();
  assert.equal(await page.locator('.note-tabs').getByRole('tab', { name: 'Paste to Markdown', selected: true, exact: true }).count(), 2);

  await choose('Find in note');
  await page.locator('.document-pane[data-active] .cm-search input[name="search"]:focus').waitFor();
  await page.keyboard.press('Escape');
  await editor.press('Control+End');
  await page.keyboard.insertText('palette edit ');
  await choose('Undo');
  assert.doesNotMatch(await editor.innerText(), /palette edit/);
  await choose('Redo');
  assert.match(await editor.innerText(), /palette edit/);
  await choose('Delete line');
  assert.doesNotMatch(await editor.innerText(), /palette edit/);
  await choose('Switch to Source');
  await choose('Fold all sections');
  const folded = page.locator('.document-pane[data-active] .cm-foldPlaceholder').first();
  await folded.waitFor();
  await choose('Unfold all sections');
  await folded.waitFor({ state: 'detached' });
  await choose('Toggle overwrite');
  await page.locator('.document-pane[data-active] [data-caret-shape="block"]').waitFor();
}));

test('Ctrl+K switches to named projects and cross-project workspaces', { timeout: 60000 }, () => withApp(async (page) => {
  await page.addInitScript(() => {
    const studio = '/Projects/Studio';
    const fieldnotes = '/Projects/Fieldnotes';
    const files = { [studio]: ['First.md', 'Manuscript.md'], [fieldnotes]: ['Journal.md'] };
    localStorage.setItem('lode.recent-vaults.v1', JSON.stringify([fieldnotes]));
    localStorage.setItem('lode.workspaces.v1', JSON.stringify([{
      name: 'Drafting', vault: studio, focused: 0,
      panes: [{ tabs: [{ path: 'Manuscript.md', pinned: true }], active: 'Manuscript.md', view: 'source' }],
    }]));
    const requested = [];
    window.projectDialogRequests = requested;
    window.isTauri = true;
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback: () => 1,
      invoke: async (command, args = {}) => {
        switch (command) {
          case 'select_project_folder':
            if (args.rememberedOnly) return null;
            requested.push(args.recent);
            return args.recent;
          case 'take_capture_request':
          case 'take_plugin_launches': return [];
          case 'loose_file': return null;
          case 'plugin:path|join': return args.paths.join('/');
          case 'plugin:fs|read_dir': return files[args.path].map((name) => ({ name, isFile: true, isDirectory: false, isSymlink: false }));
          case 'plugin:fs|read_file': return [...new TextEncoder().encode(`# ${args.path.split('/').at(-1).slice(0, -3)}\n`)];
          case 'plugin:fs|stat': return { size: 128, isFile: true, isDirectory: false, isSymlink: false, mtime: null };
          case 'plugin:event|listen': return 1;
          case 'plugin:event|unlisten': return;
          default: throw new Error(`Unexpected native command: ${command}`);
        }
      },
    };
  });
  await page.reload();
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  const input = palette.getByRole('combobox', { name: 'Search the command palette' });
  const select = async (title, projectsScope = false) => {
    await page.keyboard.press('Control+k');
    if (projectsScope) await palette.getByRole('button', { name: 'Projects', exact: true }).click();
    await input.fill(title);
    await palette.getByRole('group', { name: 'Projects', exact: true }).getByText(title, { exact: true }).click();
    await palette.waitFor({ state: 'hidden' });
  };
  await page.getByRole('region', { name: 'Projects', exact: true }).getByText('Fieldnotes', { exact: true }).waitFor();
  await select('Fieldnotes');
  await page.getByRole('tab', { name: 'Journal', exact: true, selected: true }).waitFor();
  await select('Drafting', true);
  await page.getByRole('tab', { name: 'Manuscript', exact: true, selected: true }).waitFor();
  await page.locator('.cm-line').filter({ hasText: '# Manuscript' }).waitFor();
  await select('Fieldnotes', true);
  await page.getByRole('tab', { name: 'Journal', exact: true, selected: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.projectDialogRequests), ['/Projects/Fieldnotes', '/Projects/Studio']);

  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Project files', exact: true }).click();
  const projectFiles = page.getByRole('dialog', { name: 'Project files', exact: true });
  const openInspector = projectFiles.getByRole('button', { name: 'Attachment inspector', exact: true });
  const scroll = projectFiles.locator('.settings-scroll');
  await openInspector.scrollIntoViewIfNeeded();
  const scrollTop = await scroll.evaluate((element) => element.scrollTop);
  assert.ok(scrollTop > 0);
  await openInspector.click();
  const inspector = page.getByRole('dialog', { name: 'Attachment inspector', exact: true });
  await inspector.getByRole('button', { name: 'Check now' }).waitFor();
  await inspector.getByRole('button', { name: 'Back to settings' }).click();
  await openInspector.and(page.locator(':focus')).waitFor();
  assert.equal(await scroll.evaluate((element) => element.scrollTop), scrollTop);
  await projectFiles.getByRole('button', { name: 'Close dialog' }).click();
  await runPaletteCommand(page, 'Attachment settings');
  await projectFiles.getByLabel('Save new attachments').and(page.locator(':focus')).waitFor();
}));

test('cross-project wiki links open the requested note in a separate project window', { timeout: 60000 }, () => withApp(async (page) => {
  await page.context().addInitScript(() => {
    const contents = {
      '/Projects/Reference/Introduction.md': '# Introduction',
      '/Projects/Reference/Guide #1.md': '# Guide\n\n## Setup\n\nInstructions.',
      '/Projects/Work/Plan.md': '# Plan\n\n[[rEF::/Guide%20%231.md#setup|Reference setup]]\n\n' +
        '[[reference::Introduction|Reference introduction]]\n\n[[Ref::Missing|Missing note]]\n\n[[Unknown::Plan|Unknown project]]',
    };
    const label = location.hash.startsWith('#project=') ? `project-${location.hash.slice(9)}` : 'main';
    window.projectFolder = '/Projects/Reference';
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { window.copied = text; } } });
    const scrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function (...args) {
      if (this.hasAttribute('data-heading')) window.jumpedHeading = this.getAttribute('data-heading');
      scrollIntoView.apply(this, args);
    };
    window.isTauri = true;
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label }, currentWebview: { label } }, transformCallback: () => 1,
      invoke: async (command, args = {}) => {
        switch (command) {
          case 'select_project_folder': return args.recent ?? window.projectFolder;
          case 'plugin:path|join': return args.paths.join('/');
          case 'plugin:fs|read_dir': return Object.keys(contents).filter((path) => path.startsWith(`${args.path}/`))
            .map((path) => ({ name: path.slice(args.path.length + 1), isFile: true, isDirectory: false, isSymlink: false }));
          case 'plugin:fs|read_file': return [...new TextEncoder().encode(contents[args.path])];
          case 'plugin:event|listen': return 1;
          case 'open_project_window': window.open(`#project=${args.token}`, '_blank'); return;
          case 'plugin:window|destroy': window.close(); return;
          default: return null;
        }
      },
    };
  });
  await page.reload();
  const openFolder = async () => {
    await page.getByRole('button', { name: 'Open project', exact: true }).click();
    await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
  };
  const sourceTab = page.getByRole('tab', { name: 'Plan', exact: true, selected: true });
  await openFolder();
  await page.getByRole('tab', { name: 'Introduction', exact: true, selected: true }).waitFor();
  await runPaletteCommand(page, 'Set project link alias');
  const alias = page.getByRole('dialog', { name: 'Set project link alias' });
  await alias.getByLabel('Project link alias').fill('Ref');
  await alias.getByRole('button', { name: 'Save alias' }).click();
  await alias.waitFor({ state: 'hidden' });
  await page.locator('[data-tree-path="Guide #1.md"]').click();
  await page.getByRole('tab', { name: 'Guide #1', exact: true, selected: true }).waitFor();
  await runPaletteCommand(page, 'Copy cross-project note link');
  await page.waitForFunction(() => window.copied === '[[Ref::/Guide%20%231.md|Guide #1]]');

  await page.evaluate(() => { window.projectFolder = '/Projects/Work'; });
  await openFolder();
  await sourceTab.waitFor();
  await runPaletteCommand(page, 'Switch to Read');
  const preview = page.getByRole('article', { name: 'Markdown preview' });
  const opened = page.waitForEvent('popup');
  await preview.getByRole('link', { name: 'Reference setup' }).click();
  const guide = await opened;
  await guide.getByRole('tab', { name: 'Guide #1', exact: true, selected: true }).waitFor().catch(async (error) => {
    const notice = await page.locator('.notice[role="alert"]').textContent({ timeout: 2000 }).catch(() => '');
    throw new Error(`The target note did not open. ${notice}`, { cause: error });
  });
  await guide.waitForFunction(() => window.jumpedHeading === 'setup');
  await sourceTab.waitFor();
  await guide.close();

  const byName = page.waitForEvent('popup');
  await preview.getByRole('link', { name: 'Reference introduction' }).click();
  const introduction = await byName;
  await introduction.getByRole('tab', { name: 'Introduction', exact: true, selected: true }).waitFor();
  await introduction.close();

  await preview.getByRole('link', { name: 'Missing note' }).click();
  await page.getByText(/Could not find a unique note for “Missing”/).waitFor();
  await preview.getByRole('link', { name: 'Unknown project' }).click();
  await page.getByText(/Project “Unknown” is unavailable/).waitFor();
  await sourceTab.waitFor();
}));

test('Sync billing offers payment recovery instead of Checkout when payment fails', { timeout: 60000 }, () => withApp(async (page) => {
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
  await page.getByRole('tab', { name: 'Studio', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Lode Sync', exact: true }).click();
  const sync = page.getByRole('dialog', { name: 'Lode Sync (beta)' });
  const status = sync.getByRole('region', { name: 'Sync status' });
  await status.getByText('Saved on this device', { exact: true }).waitFor();
  await status.getByRole('button', { name: 'Start trial' }).click();

  // The last status said Checkout was available, but a subscription appeared
  // before the click. The controls must switch to payment recovery.
  await status.getByText('Uploads paused until you update payment', { exact: true }).waitFor();
  const update = status.getByRole('button', { name: 'Update payment method' });
  await update.click();
  await sync.getByRole('button', { name: 'Back to billing options' }).click();
  await sync.getByText('Cloud copies are read-only.', { exact: true }).waitFor();
  assert.equal(await sync.getByRole('button', { name: 'Start trial' }).count(), 0);
  assert.deepEqual(await page.evaluate(() => window.billingActions), ['checkout', 'update_payment_method']);

  await page.evaluate(() => { window.billingState = 'canceled'; });
  const account = sync.locator('details.sync-account');
  await account.getByRole('button', { name: 'Refresh subscription status' }).click();
  await sync.getByText('Canceled. Cloud copies are read-only.', { exact: true }).waitFor();
  await status.getByText('Saved on this device', { exact: true }).waitFor();
  await account.getByRole('button', { name: 'Resubscribe' }).waitFor();
  assert.equal(await update.count(), 0);

  await page.evaluate(() => { window.billingState = 'active'; });
  await account.getByRole('button', { name: 'Refresh subscription status' }).click();
  await status.getByText('Uploading 3 files', { exact: true }).waitFor();
  await sync.getByText('Preview support report', { exact: true }).click();
  const report = sync.getByRole('textbox', { name: 'Sync support report' });
  await sync.getByRole('button', { name: 'Copy report' }).and(sync.locator('button:enabled')).waitFor();
  const preview = await report.inputValue();
  assert.match(preview, /App version: \d+\.\d+\.\d+/);
  assert.match(preview, /Queued uploads: 3/);
  assert.match(preview, /Error categories: Billing/);
  assert.doesNotMatch(preview, /\.md|Studio|reader@example\.test|28b01a73/);
  await page.evaluate(() => { window.uploads = []; });
  await status.getByRole('button', { name: 'Sync now' }).click();
  await status.getByText('Up to date', { exact: true }).waitFor();
}, () => {
  const projectId = '28b01a73-9c3d-46fd-951c-c5dbba2876d4';
  const activity = () => ({ projectId, paused: false, downloadOnly: false, lastSuccess: Date.now(),
    uploads: window.uploads, downloads: [], blocked: [], noteReviews: [], attachmentReviews: 0 });
  window.billingActions = [];
  window.billingState = 'none';
  window.uploads = ['One.md', 'Two.md', 'Three.md'];
  window.isTauri = true;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback: () => 1,
    invoke: async (command, args = {}) => {
      switch (command) {
        case 'select_project_folder': return '/Projects/Studio';
        case 'plugin:path|join': return args.paths.join('/');
        case 'plugin:fs|read_dir': return [{ name: 'Studio.md', isFile: true, isDirectory: false, isSymlink: false }];
        case 'plugin:fs|read_file': return [...new TextEncoder().encode('# Notes\n')];
        case 'plugin:event|listen': return 1;
        case 'lode_sync_beta_available': return true;
        case 'lode_sync_account': {
          const { type } = args.action;
          if (type === 'checkout') {
            window.billingActions.push(type);
            window.billingState = 'payment_due';
            throw 'Manage your existing subscription in the billing portal.';
          }
          if (type === 'update_payment_method') window.billingActions.push(type);
          const state = window.billingState;
          return {
            signedIn: true, email: 'reader@example.test',
            usage: { can_write: state === 'active', retain_until: state === 'none' ? null : new Date(Date.now() + 604_800_000).toISOString(),
              bytes_used: 0, bytes_limit: 250_000_000, attachment_bytes_limit: 26_214_400 },
            billing: { state, checkout: state === 'none' ? 'trial' : state === 'canceled' ? 'paid' : null },
          };
        }
        case 'lode_sync_project':
          switch (args.action.type) {
            case 'catalog': return { state: 'linked', projectId, paused: false, uploadApproved: true };
            case 'activity': return activity();
            case 'tick': return { active: true, changed: false, more: false, activity: activity() };
            case 'list': return [{ projectId, name: 'Studio', unlocked: true }];
          }
          return null;
        default: return null;
      }
    },
  };
}));

test('Desktop Sync offers setup choices and previews a folder before connecting it', { timeout: 60000 }, () => withApp(async (page) => {
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
  await page.getByRole('tab', { name: 'Studio', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Lode Sync', exact: true }).click();
  const sync = page.getByRole('dialog', { name: 'Lode Sync (beta)' });
  await sync.getByRole('button', { name: 'Set up Sync', exact: true }).click();
  await sync.getByRole('heading', { name: 'What would you like to do?' }).waitFor();
  await sync.getByRole('button', { name: 'Sync this folder', exact: true }).waitFor();
  await sync.getByRole('button', { name: 'Open my project on this device', exact: true }).click();
  await sync.getByLabel('Synced project').selectOption({ label: 'Field Notes' });
  assert.equal(await sync.getByLabel('New folder name').inputValue(), 'Field Notes');
  await sync.getByRole('button', { name: 'Back to setup options' }).click();

  await sync.getByRole('button', { name: 'Connect a folder that already has notes' }).click();
  await sync.getByRole('button', { name: 'Choose another folder' }).click();
  await sync.getByText('/Projects/Local Notes', { exact: false }).waitFor();
  assert.equal(await sync.getByRole('button', { name: 'Connect folder', exact: true }).count(), 0);
  const previewButton = sync.getByRole('button', { name: 'Preview connection', exact: true });
  await previewButton.click();
  const preview = sync.getByRole('region', { name: 'Connection preview' });
  await preview.getByText('Matching notes', { exact: true }).waitFor();
  assert.deepEqual(await preview.locator('dd').allTextContents(), ['2', '3', '1']);
  assert.equal(await preview.getByRole('button', { name: 'Connect folder' }).isEnabled(), false);
  assert.deepEqual(await page.evaluate(() => window.connectionActions.map(({ type }) => type)), ['preview_link']);

  await sync.getByLabel('Synced project').selectOption({ label: 'Another project' });
  await preview.waitFor({ state: 'hidden' });
  await sync.getByLabel('Synced project').selectOption({ label: 'Field Notes' });
  await previewButton.click();
  const connect = preview.getByRole('button', { name: 'Connect folder', exact: true });
  const exclusive = preview.getByRole('checkbox', { name: /outside Git/ });
  await exclusive.check();
  await connect.click();
  await sync.getByRole('alert').getByText(/Preview the connection again/).waitFor();
  await previewButton.click();
  await exclusive.check();
  await connect.click();
  await sync.waitFor({ state: 'hidden' });
  await page.getByRole('tab', { name: 'Local Notes', exact: true }).waitFor();
  const actions = await page.evaluate(() => window.connectionActions);
  assert.equal(actions.at(-1).root, '/Projects/Local Notes');
  assert.equal(actions.at(-1).previewId, 'preview-3');
}, () => {
  const projectId = '28b01a73-9c3d-46fd-951c-c5dbba2876d4';
  const otherId = '4ae6b6e0-f85e-4baf-88a3-b6d049b965c8';
  let previews = 0;
  let attempted = false;
  window.connectionActions = [];
  window.isTauri = true;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback: () => 1,
    invoke: async (command, args = {}) => {
      switch (command) {
        case 'select_project_folder': return '/Projects/Studio';
        case 'plugin:dialog|open': return args.options.title === 'Choose the folder that already has notes' ? '/Projects/Local Notes' : '/Projects/Studio';
        case 'plugin:path|join': return args.paths.join('/');
        case 'plugin:fs|read_dir': return [{ name: `${args.path.split('/').at(-1)}.md`, isFile: true, isDirectory: false, isSymlink: false }];
        case 'plugin:fs|read_file': return [...new TextEncoder().encode('# Notes\n')];
        case 'plugin:event|listen': return 1;
        case 'lode_sync_beta_available': return true;
        case 'lode_sync_account': return { signedIn: true, email: 'reader@example.test', usage: { can_write: true } };
        case 'lode_sync_project': {
          const action = args.action;
          switch (action.type) {
            case 'catalog': return { state: 'available', entries: [] };
            case 'list': return [{ projectId, name: 'Field Notes', unlocked: true }, { projectId: otherId, name: 'Another project', unlocked: true }];
            case 'preview_link':
              window.connectionActions.push(action);
              return { previewId: `preview-${++previews}`, matches: 2, downloads: 3, needsReview: 1, attachments: 2 };
            case 'link':
              window.connectionActions.push(action);
              if (!attempted) {
                attempted = true;
                throw 'The preview is out of date. Preview the connection again.';
              }
              return { state: 'linked', projectId, paused: false, uploadApproved: false };
          }
          return null;
        }
        default: return null;
      }
    },
  };
}));

test('Desktop Sync keeps searchable upload choices when a review goes stale', { timeout: 60000 }, () => withApp(async (page) => {
  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
  await page.getByRole('tab', { name: 'Studio', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Lode Sync', exact: true }).click();
  const sync = page.getByRole('dialog', { name: 'Lode Sync (beta)' });
  await sync.getByRole('region', { name: 'Sync status' }).getByRole('button', { name: 'Review upload selection' }).click();
  const search = sync.getByRole('searchbox', { name: 'Search folders and files' });
  const folder = sync.getByRole('checkbox', { name: 'Writing 2 notes · 1 attachment' });
  await sync.getByRole('button', { name: 'Expand Writing', exact: true }).click();
  await folder.check();
  await search.fill('private');
  await sync.getByRole('checkbox', { name: 'Private.md · Keep on this device' }).check();
  await search.fill('diagram');
  await sync.getByText('Diagram.png', { exact: false }).waitFor();
  const excluded = sync.getByRole('list', { name: 'Excluded notes' });
  await excluded.getByText('Writing/Drafts/Private.md', { exact: true }).waitFor();
  const preset = sync.getByLabel('Attachment preset');
  assert.equal(await preset.inputValue(), 'manual');
  await preset.selectOption({ label: 'Also sync attachment moves and deletions' });
  const exclusive = sync.getByRole('checkbox', { name: /This project is not synced/ });
  await exclusive.check();
  await search.press('Enter');
  assert.equal(await page.evaluate(() => window.uploadPreviews.length), 0);
  const preview = sync.getByRole('button', { name: 'Preview first upload' });
  await preview.click();
  const approve = sync.getByRole('button', { name: 'Approve this upload selection' });
  await approve.click();
  const changed = sync.getByRole('list', { name: 'Changes since the upload review' });
  await changed.getByText('Writing/Drafts/Chapter.md', { exact: true }).waitFor();
  await changed.getByText('Writing/Drafts/New.md', { exact: true }).waitFor();
  assert.equal(await approve.count(), 0);
  assert.equal(await search.inputValue(), 'diagram');
  assert.equal(await sync.getByRole('checkbox', { name: 'Writing 3 notes · 1 attachment' }).isChecked(), true);
  assert.equal(await exclusive.isChecked(), true);
  assert.equal(await preset.inputValue(), 'changes');
  await excluded.getByText('Writing/Drafts/Private.md', { exact: true }).waitFor();
  await preview.click();
  const previews = await page.evaluate(() => window.uploadPreviews);
  assert.equal(previews.length, 2);
  assert.deepEqual(previews[1], previews[0]);
  assert.deepEqual(previews[1].folders, ['Writing']);
  assert.deepEqual(previews[1].excludedNotes, ['Writing/Drafts/Private.md']);
  assert.equal(previews[1].automaticAttachments, true);
  assert.equal(previews[1].followAttachmentChanges, true);
}, () => {
  const projectId = '28b01a73-9c3d-46fd-951c-c5dbba2876d4';
  const catalog = { state: 'linked', projectId, paused: false, uploadApproved: false };
  const activity = { projectId, paused: false, downloadOnly: true, lastSuccess: null,
    uploads: [], downloads: [], blocked: [], noteReviews: [], attachmentReviews: 0 };
  const entries = [
    { path: 'Writing', kind: 'folder', bytes: 0 },
    { path: 'Writing/Drafts', kind: 'folder', bytes: 0 },
    { path: 'Writing/Drafts/Chapter.md', kind: 'note', bytes: 7 },
    { path: 'Writing/Drafts/Private.md', kind: 'note', bytes: 7 },
    { path: 'Writing/Diagram.png', kind: 'attachment', bytes: 10 },
  ];
  const selection = { folders: [], excludedNotes: [], attachments: true, automaticAttachments: false, followAttachmentChanges: false };
  window.uploadPreviews = [];
  window.isTauri = true;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback: () => 1,
    invoke: async (command, args = {}) => {
      switch (command) {
        case 'select_project_folder': return '/Projects/Studio';
        case 'plugin:path|join': return args.paths.join('/');
        case 'plugin:fs|read_dir': return [{ name: 'Studio.md', isFile: true, isDirectory: false, isSymlink: false }];
        case 'plugin:fs|read_file': return [...new TextEncoder().encode('# Notes\n')];
        case 'plugin:event|listen': return 1;
        case 'lode_sync_beta_available': return true;
        case 'lode_sync_account': return { signedIn: true, email: 'reader@example.test', usage: { can_write: true } };
        case 'lode_sync_project': {
          const action = args.action;
          switch (action.type) {
            case 'catalog': return catalog;
            case 'activity': return activity;
            case 'tick': return { active: true, changed: false, more: false, activity };
            case 'list': return [{ projectId, name: 'Studio', unlocked: true }];
            case 'upload_catalog': return { entries, selection, exclusionReviewNeeded: false };
            case 'preview_upload':
              window.uploadPreviews.push(action);
              return { draftId: 'upload-review', entries: entries.filter(({ path }) => !action.excludedNotes.includes(path))
                .map((entry) => ({ ...entry, blockedReason: null })) };
            case 'confirm_upload':
              entries.push({ path: 'Writing/Drafts/New.md', kind: 'note', bytes: 6 });
              return { state: 'review_stale', changes: { 'Writing/Drafts/Chapter.md': 'modified', 'Writing/Drafts/New.md': 'added' },
                catalog: { entries, selection, exclusionReviewNeeded: false } };
          }
          return null;
        }
        default: return null;
      }
    },
  };
}));

test('Desktop Sync transfers device approvals by QR and restarts an expired request', { timeout: 90000 }, () => withApp(async (page, browser) => {
  const other = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await other.addInitScript(() => localStorage.setItem('lode.guided-tour.v1', 'seen'));
  await other.addInitScript(installDevicePairingFixture);
  const url = new URL(page.url());
  url.searchParams.set('unlocked', 'true');
  other.setDefaultTimeout(10000);
  await other.goto(url.toString());
  async function openSync(device) {
    await device.getByRole('button', { name: 'Open project', exact: true }).click();
    await device.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
    await device.getByRole('tab', { name: 'Studio', exact: true }).waitFor();
    await device.getByRole('button', { name: 'Lode Sync', exact: true }).click();
    return device.getByRole('dialog', { name: 'Lode Sync (beta)' });
  }
  const [newSync, oldSync] = await Promise.all([openSync(page), openSync(other)]);
  await newSync.getByRole('button', { name: 'Set up Sync' }).click();
  await newSync.getByRole('button', { name: 'Open my project on this device' }).click();
  await newSync.getByText('Unlock with another device', { exact: true }).click();
  await oldSync.getByText('Approve a new device', { exact: true }).click();
  await page.clock.install();
  await newSync.getByRole('button', { name: 'Create device request' }).click();
  await newSync.getByRole('timer').filter({ hasText: /Expires in 0:/ }).waitFor();
  await newSync.getByRole('button', { name: 'Copy code', exact: true }).waitFor();
  await page.clock.fastForward(21_000);
  await newSync.getByText('Device setup expired.', { exact: false }).waitFor();
  assert.equal(await newSync.getByRole('button', { name: 'Copy code', exact: true }).count(), 0);
  await newSync.getByRole('button', { name: 'Restart device setup' }).click();
  await newSync.getByRole('radio', { name: 'Scan a QR code' }).check();
  await oldSync.getByRole('radio', { name: 'Scan a QR code' }).check();

  const devicePhoto = (buffer) => ({ name: 'device-code.png', mimeType: 'image/png', buffer });
  const requestImage = await newSync.getByRole('img', { name: 'Device request QR code' }).screenshot();
  await newSync.getByLabel('Scan a QR code from a photo').setInputFiles(devicePhoto(requestImage));
  await newSync.getByRole('alert').getByText(/isn’t a Lode device approval/).waitFor();
  await oldSync.getByLabel('Scan a QR code from a photo').setInputFiles(devicePhoto(requestImage));
  await oldSync.getByText('Device request read.', { exact: false }).waitFor();
  const approve = oldSync.getByRole('button', { name: 'Create approval code' });
  assert.equal(await approve.isEnabled(), false);
  await oldSync.getByLabel('Verification code from the other device').fill('AAAA-BBBB-CCCC');
  await approve.click();
  const approvalImage = await oldSync.getByRole('img', { name: 'Device approval QR code' }).screenshot();
  await newSync.getByLabel('Scan a QR code from a photo').setInputFiles(devicePhoto(approvalImage));
  await newSync.getByText('Device approval read.', { exact: false }).waitFor();
  await newSync.getByLabel('Verification code from the other device').fill('1111-2222-3333');
  await newSync.getByRole('button', { name: 'Unlock this device' }).click();
  await newSync.getByLabel('New folder name').waitFor();

  const steps = await page.evaluate(() => window.pairingSteps);
  assert.deepEqual(steps, [
    { step: 'request' }, { step: 'request' },
    { step: 'accept', code: `lode-approve1-${'ZYx_9'.repeat(40)}-second`, fingerprint: '1111-2222-3333' },
  ]);
  assert.deepEqual(await other.evaluate(() => window.pairingSteps), [
    { step: 'approve', code: `lode-device1-${'Ab3_R7'.repeat(60)}-second`, fingerprint: 'AAAA-BBBB-CCCC' },
  ]);
}, installDevicePairingFixture));

function installDevicePairingFixture() {
  const projectId = '28b01a73-9c3d-46fd-951c-c5dbba2876d4';
  const activity = { projectId, paused: false, downloadOnly: false, lastSuccess: null,
    uploads: [], downloads: [], blocked: [], noteReviews: [], attachmentReviews: 0 };
  let requests = 0;
  window.pairingSteps = [];
  window.isTauri = true;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback: () => 1,
    invoke: async (command, args = {}) => {
      const unlocked = new URL(location.href).searchParams.has('unlocked');
      switch (command) {
        case 'select_project_folder': return '/Projects/Studio';
        case 'plugin:path|join': return args.paths.join('/');
        case 'plugin:fs|read_dir': return [{ name: 'Studio.md', isFile: true, isDirectory: false, isSymlink: false }];
        case 'plugin:fs|read_file': return [...new TextEncoder().encode('# Notes\n')];
        case 'plugin:event|listen': return 1;
        case 'lode_sync_beta_available': return true;
        case 'lode_sync_account': return { signedIn: true, email: 'reader@example.test', usage: { can_write: true } };
        case 'lode_sync_project':
          switch (args.action.type) {
            case 'catalog': return unlocked
              ? { state: 'linked', projectId, paused: false, uploadApproved: true }
              : { state: 'available', entries: [] };
            case 'list': return [{ projectId, name: 'Studio', unlocked }];
            case 'activity': return activity;
            case 'tick': return { active: unlocked, changed: false, more: false, ...(unlocked ? { activity } : {}) };
            case 'pair_device': {
              const pairing = args.action.pairing;
              window.pairingSteps.push(pairing);
              if (pairing.step === 'request') {
                return { code: ++requests === 1 ? 'lode-device1-first' : `lode-device1-${'Ab3_R7'.repeat(60)}-second`,
                  fingerprint: 'AAAA-BBBB-CCCC', expiresAt: Date.now() + (requests === 1 ? 20000 : 600000) };
              }
              if (pairing.step === 'approve') {
                return { code: `lode-approve1-${'ZYx_9'.repeat(40)}-second`, fingerprint: '1111-2222-3333', expiresAt: Date.now() + 600000 };
              }
              return { name: 'Studio' };
            }
          }
          return null;
        default: return null;
      }
    },
  };
}

test('Paid Sync shows activity, reviews saved copies, compares versions, and offers repair', { timeout: 60000 }, () => withApp(async (page) => {
  const projectId = '28b01a73-9c3d-46fd-951c-c5dbba2876d4';
  const sync = page.getByRole('dialog', { name: 'Lode Sync', exact: true });
  const openSync = () => page.getByRole('button', { name: 'Lode Sync', exact: true }).click();
  const repair = async () => {
    await sync.getByText('Project sync settings', { exact: true }).click();
    await sync.getByText('Repair Sync', { exact: true }).click();
  };

  await page.getByRole('button', { name: 'Open project', exact: true }).click();
  await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
  await page.getByRole('tab', { name: 'Studio', exact: true }).waitFor();
  await openSync();
  await sync.getByText('Last successful sync on this device', { exact: false }).waitFor();
  await sync.getByRole('button', { name: 'Verify Sync', exact: true }).click();
  await sync.getByText('Checked 12 cloud records and re-fetched 1. Kept 2 indexed records not listed in the cloud.').waitFor();

  const signInLabel = 'Sign in again · changes saved on this device';
  const reauthenticate = page.getByRole('button', { name: 'Sign in again', exact: true });
  const syncIndicator = page.getByRole('button', { name: 'Lode Sync', exact: true });
  await page.evaluate(() => {
    window.syncSessionExpired = true;
    window.dispatchEvent(new Event('online'));
  });
  await sync.getByText(signInLabel, { exact: true }).waitFor();
  await sync.getByRole('button', { name: 'Close dialog' }).click();
  await reauthenticate.waitFor();
  const expiredTicks = await page.evaluate(() => {
    const ticks = window.expiredSyncTicks;
    window.dispatchEvent(new Event('online'));
    return ticks;
  });
  await page.waitForFunction((ticks) => window.expiredSyncTicks > ticks, expiredTicks);
  await syncIndicator.hover();
  await page.getByRole('tooltip').getByText(`Lode Sync · ${signInLabel}`, { exact: true }).waitFor();
  await reauthenticate.click();
  await sync.getByLabel('Email address').fill('reader@example.test');
  await sync.getByRole('button', { name: 'Email me a code' }).click();
  await sync.getByLabel('Six-digit code').fill('123456');
  await sync.getByRole('button', { name: 'Verify and continue' }).click();
  await sync.getByText('Last successful sync on this device', { exact: false }).waitFor();
  await sync.getByRole('button', { name: 'Close dialog' }).click();
  await reauthenticate.waitFor({ state: 'hidden' });
  await openSync();

  await sync.getByRole('button', { name: 'Review saved copy (1)' }).click();
  await sync.getByText('Waiting to upload (1)', { exact: true }).waitFor();
  await sync.getByRole('button', { name: 'Saved copy.md' }).click();
  const diff = sync.getByRole('region', { name: 'Changes between the two versions' });
  await diff.getByText('Recovered work.').waitFor();
  await sync.getByRole('button', { name: 'Keep both' }).click();
  await sync.getByText('Both copies were kept.').waitFor();
  assert.equal(await sync.getByRole('button', { name: 'Review saved copy (1)' }).count(), 0);
  await sync.getByRole('button', { name: 'Version history', exact: true }).click();
  await sync.getByLabel('File history').selectOption('studio-note');
  await sync.getByRole('button', { name: 'Show versions' }).click();
  await sync.getByRole('button', { name: 'Compare version', exact: true }).last().click();
  await diff.getByText('A complete older paragraph.').waitFor();
  await diff.getByText('A complete newer paragraph.').waitFor();
  await sync.getByRole('button', { name: 'Restore a file version…', exact: true }).click();
  await sync.getByRole('region', { name: 'Restore a file version' }).getByRole('list', { name: 'Edits waiting to sync' }).getByText('Pending.md').waitFor();
  assert.deepEqual(await page.evaluate(() => window.syncRestores), []);
  await sync.getByRole('button', { name: 'Restore a file version', exact: true }).click();
  await sync.getByText(/Restored as a new cloud revision/).waitFor();
  assert.deepEqual(await page.evaluate(() => window.syncRestores.map(({ revision, currentRevision }) => [revision, currentRevision])), [['1', '3']]);
  await repair();
  await sync.getByRole('button', { name: 'Review rebuild' }).click();
  assert.deepEqual(await page.evaluate(() => window.syncRepairs), []);
  await sync.getByRole('button', { name: 'Rebuild download state' }).click();
  await sync.getByText(/Lode will check the cloud again/).waitFor();

  await sync.getByRole('button', { name: 'Locate moved folder' }).click();
  await sync.getByText('/Projects/Moved', { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.syncRepairs), [{ type: 'rebuild_sync', root: '/Projects/Studio' }]);
  await sync.getByRole('button', { name: 'Reconnect this folder' }).click();
  await sync.waitFor({ state: 'hidden' });
  await page.getByRole('tab', { name: 'Moved', exact: true }).waitFor();

  await openSync();
  await repair();
  await sync.getByRole('button', { name: 'Open a fresh copy' }).click();
  await sync.getByLabel('Recovery folder name').fill('Recovery');
  await sync.getByRole('button', { name: 'Choose location and open' }).click();
  await sync.waitFor({ state: 'hidden' });
  await page.getByRole('tab', { name: 'Recovery', exact: true }).waitFor();
  await openSync();
  const status = sync.getByRole('region', { name: 'Sync status' });
  await status.getByText('Saved on this device', { exact: true }).waitFor();
  await status.getByRole('button', { name: 'Check for downloads' }).waitFor();
  await sync.getByText('Project sync settings', { exact: true }).click();
  await sync.getByText(/This recovery copy downloads from Sync/).waitFor();
  assert.equal(await sync.getByRole('button', { name: 'Review upload selection' }).count(), 0);
  assert.deepEqual(await page.evaluate(() => window.syncRepairs), [
    { type: 'rebuild_sync', root: '/Projects/Studio' },
    { type: 'locate_moved_project', root: '/Projects/Moved', projectId },
    { type: 'open_cloud_project', parent: '/Projects', name: 'Recovery', projectId, recoveryCopy: true },
  ]);
  await sync.getByRole('button', { name: 'Download the current cloud copy', exact: true }).click();
  await sync.getByRole('button', { name: 'Choose where to save the ZIP' }).click();
  await sync.getByText('1 of 2 files · 512 bytes downloaded').waitFor();
  await sync.getByRole('button', { name: 'Cancel download' }).click();
  await sync.getByText('Download paused. Resume to continue from the saved files.').waitFor();
  await sync.getByRole('button', { name: 'Resume ZIP download' }).click();
  await sync.getByRole('button', { name: 'Choose where to save the ZIP' }).click();
  await sync.getByText('Project ZIP saved.').waitFor();
  await sync.getByRole('button', { name: 'Recover a project from a date', exact: true }).click();
  assert.equal(await sync.getByRole('option', { name: /Expires/ }).count(), 2);
  await sync.getByLabel('Backup date').selectOption('older-backup');
  await sync.getByText(/1 note, 1 attachment, 0 folders/).waitFor();
  await sync.getByLabel('Recovered folder name').fill('Dated recovery');
  await sync.getByRole('button', { name: 'Choose destination folder' }).click();
  await sync.getByRole('form', { name: 'Recover a project from a date' }).getByText('Lode will create Dated recovery in /Projects.', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => window.syncBackups.some(({ type }) => type === 'open_project_backup')), false);
  await sync.getByRole('button', { name: 'Recover a project from a date', exact: true }).click();
  await sync.waitFor({ state: 'hidden' });
  await page.getByRole('tab', { name: 'Dated recovery', exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.syncBackups), [
    { type: 'export_cloud_project', projectId, name: 'Recovery' },
    { type: 'cancel_cloud_export', projectId },
    { type: 'export_cloud_project', projectId, name: 'Recovery' },
    { type: 'open_project_backup', parent: '/Projects', name: 'Dated recovery', projectId, backupId: 'older-backup' },
  ]);
  await openSync();
  await sync.getByText('Account and subscription', { exact: true }).click();
  await sync.getByRole('button', { name: 'Manage or cancel subscription' }).waitFor();
  await sync.getByText(/Canceling stops renewal for every device/).waitFor();

  await sync.getByText('Project sync settings', { exact: true }).click();
  await sync.getByText(/Pause stops uploads and downloads for this project on this device/).waitFor();
  await sync.getByRole('button', { name: 'Pause sync on this device' }).click();
  await status.getByText(/Review what to upload before your edits can sync again/).waitFor();
  await status.getByRole('button', { name: 'Resume sync' }).click();
  await status.getByRole('button', { name: 'Review upload selection' }).waitFor();

  await sync.getByText('Cloud projects', { exact: true }).click();
  await sync.getByRole('button', { name: 'Delete cloud project…' }).click();
  await sync.getByText(/ends access immediately on every device/).waitFor();
  await sync.getByText('Download the current cloud copy before deleting this project.').locator('..')
    .getByRole('button', { name: 'Download the current cloud copy', exact: true }).click();
  await sync.getByRole('button', { name: 'Choose where to save the ZIP' }).click();
  await sync.getByText('Project ZIP saved.', { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.syncBackups.at(-1)), { type: 'export_cloud_project', projectId, name: 'Studio' });
  assert.deepEqual(await page.evaluate(() => window.syncRemoval), []);
  await sync.getByLabel(/Type .* to confirm deletion/).fill(projectId);
  await sync.getByRole('button', { name: 'Permanently delete cloud project' }).click();
  await status.getByText(/Disconnect removes the link on this device/).waitFor();
  await status.getByRole('button', { name: 'Disconnect this project on this device' }).click();
  await sync.getByText('Disconnected from the missing cloud project. Local files kept.').waitFor();
  assert.deepEqual(await page.evaluate(() => window.syncRemoval), [
    { type: 'delete_cloud_project', projectId, confirmation: projectId },
    { type: 'disconnect_missing_project', projectId, root: '/Projects/Dated recovery' },
  ]);
}, () => {
  const projectId = '28b01a73-9c3d-46fd-951c-c5dbba2876d4';
  window.syncRepairs = [];
  window.syncRestores = [];
  window.syncBackups = [];
  window.syncRemoval = [];
  window.expiredSyncTicks = 0;
  let reviewed = false;
  let pauseDownload;
  let exportPaused = false;
  let paused = false;
  let needsUploadReview = false;
  let cloudDeleted = false;
  const activity = (root) => ({ projectId, paused, downloadOnly: needsUploadReview || root.endsWith('/Recovery'), lastSuccess: Date.parse('2026-01-01T12:00:00Z'),
    uploads: ['Pending.md'], downloads: [], blocked: [], noteReviews: reviewed ? [] : ['Saved copy.md'], attachmentReviews: 0 });
  const versions = ['3', '2', '1'].map((revision) => ({ revision, recordedAt: `2026-01-0${revision}T12:00:00Z`,
    path: 'Studio.md', preview: 'A short preview.', deleted: false }));
  window.isTauri = true;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback: () => 1,
    invoke: async (command, args = {}) => {
      switch (command) {
        case 'select_project_folder': return '/Projects/Studio';
        case 'plugin:dialog|open':
          if (args.options.title === 'Choose the folder you moved') return '/Projects/Moved';
          if (args.options.title === 'Choose where to create the recovery folder') return '/Projects';
           if (args.options.title === 'Recover a project from a date') return '/Projects';
          return '/Projects/Studio';
        case 'plugin:path|join': return args.paths.join('/');
        case 'plugin:fs|read_dir': return [{ name: `${args.path.split('/').at(-1)}.md`, isFile: true, isDirectory: false, isSymlink: false }];
        case 'plugin:fs|read_file': return [...new TextEncoder().encode('# Notes\n')];
        case 'plugin:fs|stat': return { size: 8, isFile: true, isDirectory: false, isSymlink: false, mtime: null };
        case 'plugin:event|listen': return 1;
        case 'lode_sync_beta_available': return true;
        case 'lode_sync_account':
          if (args.action.type === 'verify_code') window.syncSessionExpired = false;
          return window.syncSessionExpired ? { signedIn: false, email: null, usage: null }
            : { signedIn: true, email: 'reader@example.test', usage: { can_write: true, bytes_used: 0, bytes_limit: 100, attachment_bytes_limit: 100 },
              billing: { state: 'active', checkout: null } };
        case 'lode_sync_project': {
          const action = args.action;
          switch (action.type) {
            case 'set_paused':
              paused = action.paused;
              needsUploadReview = true;
              // The local binding is refreshed just as it is when opening settings.
            case 'catalog': return { state: 'linked', projectId, paused, uploadApproved: !needsUploadReview && !action.root.endsWith('/Recovery'), recoveryCopy: action.root.endsWith('/Recovery') };
            case 'activity': return activity(action.root);
            case 'tick':
              if (window.syncSessionExpired) {
                window.expiredSyncTicks++;
                return { active: false, changed: false, more: false, signInRequired: true };
              }
              return { active: true, changed: false, more: false, activity: activity(action.root) };
            case 'note_review':
              if (action.keepBoth) { reviewed = true; return null; }
              return { path: action.path, otherPath: 'Studio.md', saved: 'Recovered work.', other: 'Cloud work.' };
            case 'history_items': return [{ itemId: 'studio-note', path: 'Studio.md', kind: 'note', deleted: false }];
            case 'history_page': return { versions, before: null, currentRevision: '3' };
            case 'compare_history': return { before: 'A complete older paragraph.', after: 'A complete newer paragraph.' };
            case 'restore_revision': window.syncRestores.push(action); return null;
            case 'list': return cloudDeleted ? [] : [{ projectId, name: 'Studio', unlocked: true, repairable: true }];
            case 'delete_cloud_project': cloudDeleted = true; window.syncRemoval.push(action); return null;
            case 'disconnect_missing_project': window.syncRemoval.push(action); return null;
            case 'attachment_reviews': return [];
            case 'verify_sync':
              if (action.root !== '/Projects/Studio') throw new Error('Expected verification of the open project.');
              return { checked: 12, fetched: 1, localOnly: 2 };
            case 'rebuild_sync': window.syncRepairs.push(action); return null;
            case 'locate_moved_project': window.syncRepairs.push(action); return { root: action.root };
            case 'open_cloud_project': window.syncRepairs.push(action); return { root: `${action.parent}/${action.name}` };
            case 'export_cloud_project':
              window.syncBackups.push(action);
              if (action.name === 'Studio') return '/Projects/Studio.zip';
              if (!exportPaused) return new Promise((resolve) => { pauseDownload = resolve; });
              exportPaused = false;
              return '/Projects/Recovery.zip';
            case 'cloud_export_status': return {
              running: !!pauseDownload, resumable: !!pauseDownload || exportPaused, cancellable: !!pauseDownload,
              saving: false, files: 1, totalFiles: 2, bytes: 512,
            };
            case 'cancel_cloud_export':
              window.syncBackups.push(action);
              exportPaused = true;
              pauseDownload(null);
              pauseDownload = undefined;
              return true;
            case 'list_project_backups': return [
              { id: 'current-backup', createdAt: '2026-01-03T12:00:00Z', expiresAt: '2026-01-10T00:00:00Z', notes: 2, attachments: 0, folders: 1 },
              { id: 'older-backup', createdAt: '2026-01-02T12:00:00Z', expiresAt: '2026-01-09T00:00:00Z', notes: 1, attachments: 1, folders: 0 },
            ];
            case 'open_project_backup': window.syncBackups.push(action); return { root: `${action.parent}/${action.name}` };
            default: return null;
          }
        }
        default: return null;
      }
    },
  };
}));

test('the last project reopens after reloading without a folder picker', { timeout: 60000 }, () => withApp(async (page) => {
  const openProject = page.getByRole('button', { name: 'Open project', exact: true });
  const picker = page.getByRole('dialog', { name: 'Open project' });
  const home = page.getByRole('tab', { name: '00 Home', exact: true, selected: true });
  await openProject.click();
  await picker.getByRole('button', { name: 'Open folder…' }).click();
  await home.waitFor();
  await page.locator('[data-tree-path="Notes"]').getByText('Notes', { exact: true }).click();
  await page.locator('[data-tree-path="Notes/First.md"]').click();
  const first = page.getByRole('tab', { name: 'First', exact: true, selected: true });
  await first.waitFor();
  await page.reload();
  await first.waitFor();
  await page.getByRole('tab', { name: '00 Home', exact: true, selected: false }).waitFor();
  await picker.waitFor({ state: 'hidden' });
  assert.deepEqual(await page.evaluate(() => window.watchFixture.restoredProjects), ['C:/Projects/Native watch']);
  assert.deepEqual(await page.evaluate(() => window.watchFixture.projectFolderRequests), []);
}, installWatchFixture));

test('Windows document opens reuse project tabs and remember loose files in the project picker', { timeout: 60000 }, () => withApp(async (page) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'Win32' }));
  await page.reload();
  const openProject = page.getByRole('button', { name: 'Open project', exact: true });
  const picker = page.getByRole('dialog', { name: 'Open project' });
  const loose = page.getByRole('dialog', { name: 'Release Notes.md' });
  await openProject.click();
  await picker.getByRole('button', { name: 'Open folder…' }).click();
  await page.locator('[data-tree-path="Notes"]').getByText('Notes', { exact: true }).click();
  await page.locator('[data-tree-path="Notes/First.md"]').click();
  await page.getByRole('tab', { name: 'First', exact: true, selected: true }).waitFor();

  await page.evaluate(() => window.watchFixture.openProjectNote('00 HOME.md'));
  await page.getByRole('tab', { name: '00 Home', exact: true, selected: true }).waitFor();
  assert.equal(await page.getByRole('tab', { name: '00 Home', exact: true }).count(), 1);
  assert.equal(await page.locator('.loose-file-viewer[open]').count(), 0);

  await openProject.click();
  const projects = picker.getByRole('region', { name: 'Projects', exact: true });
  const files = picker.getByRole('region', { name: 'Open files', exact: true });
  await projects.getByText('Current project', { exact: true }).waitFor();
  assert.ok((await files.boundingBox()).x > (await projects.boundingBox()).x);
  await projects.getByRole('button', { name: /^Journal C:/ }).click();
  assert.equal(await page.evaluate(() => window.watchFixture.openingDocument()), 'project-other');

  await openProject.click();
  await page.evaluate(() => window.watchFixture.dropLooseNote());
  await loose.getByRole('heading', { name: 'Standalone note' }).waitFor();
  await loose.getByRole('button', { name: 'Close', exact: true }).click();
  await openProject.click();
  await files.getByRole('button', { name: /^Release Notes.md C:/ }).click();
  await loose.getByRole('button', { name: 'Open in new window', exact: true }).click();
  await loose.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => window.watchFixture.openingDocument()), 'C:/Outside/Release Notes.md');
  await openProject.click();
  await files.getByRole('button', { name: 'Remove Release Notes.md from recent files' }).click();
  await files.getByText('Files opened outside a project will appear here.').waitFor();
}, installWatchFixture));

test('startup falls back to a compact project list and restores the next project opened', { timeout: 90000 }, () => withApp(async (page) => {
  const root = 'C:/Projects/Native watch';
  const missing = 'C:/Projects/Missing';
  await page.evaluate((projects) => localStorage.setItem('lode.recent-vaults.v1', JSON.stringify(projects)),
    [missing, 'C:/Projects/Recent A', 'C:/Projects/Recent B', root]);
  await page.reload();

  const landing = page.getByRole('region', { name: 'Projects', exact: true });
  const list = landing.getByRole('list', { name: 'Recent projects', exact: true });
  const more = landing.getByRole('button', { name: 'Recent projects', exact: true });
  await list.getByText('Missing', { exact: true }).waitFor();
  assert.deepEqual(await page.evaluate(() => window.watchFixture.restoredProjects), [missing]);
  assert.equal(await list.getByText('Native watch', { exact: true }).count(), 0);
  assert.equal(await more.getAttribute('aria-expanded'), 'false');
  await more.click();
  const filter = landing.getByRole('searchbox', { name: 'Filter recent projects' });
  await filter.fill('Native watch');
  await filter.press('Enter');
  const home = page.getByRole('tab', { name: '00 Home', exact: true, selected: true });
  await home.waitFor();
  await page.reload();
  await home.waitFor();
  assert.deepEqual(await page.evaluate(() => window.watchFixture.restoredProjects), [root]);
  assert.deepEqual(await page.evaluate(() => window.watchFixture.projectFolderRequests), []);
}, installWatchFixture));

test('recent project actions show and copy the folder and forget it without closing it', { timeout: 60000 }, () => withApp(async (page) => {
  const root = 'C:/Projects/Native watch';
  await page.evaluate((path) => {
    localStorage.setItem('lode.recent-vaults.v1', JSON.stringify([path]));
    localStorage.setItem('lode.favorite-vaults.v1', JSON.stringify([path]));
  }, root);
  await page.reload();
  const home = page.getByRole('tab', { name: '00 Home', exact: true, selected: true });
  await home.waitFor();
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { window.copiedProjectPath = text; } } });
  });
  const openProject = page.getByRole('button', { name: 'Open project', exact: true });
  const picker = page.getByRole('dialog', { name: 'Open project' });
  const recent = picker.getByRole('button', { name: 'Recent projects', exact: true });
  const actions = picker.getByRole('button', { name: 'Actions for Native watch' });
  const menu = picker.getByRole('menu', { name: 'Actions for Native watch' });
  await openProject.click();
  await actions.press('Enter');
  await menu.getByRole('menuitem', { name: 'Show in file manager' }).click();
  assert.deepEqual(await page.evaluate(() => window.watchFixture.fileManagerRequests), [{ root, file: null }]);
  assert.deepEqual(await page.evaluate(() => window.watchFixture.projectFolderRequests), []);
  await actions.click();
  await menu.getByRole('menuitem', { name: 'Copy path' }).click();
  assert.equal(await page.evaluate(() => window.copiedProjectPath), root);

  await actions.click();
  await menu.getByRole('menuitem', { name: 'Forget project' }).click();
  await picker.getByText('No recent projects yet.').waitFor();
  const filter = picker.getByRole('searchbox', { name: 'Filter recent projects' });
  assert.equal(await filter.evaluate((input) => input === document.activeElement), true);
  await picker.getByRole('button', { name: 'Close dialog' }).click();
  await home.waitFor();
  await page.reload();
  await openProject.click();
  await recent.click();
  await picker.getByText('No recent projects yet.').waitFor();
}, installWatchFixture));

test('desktop opens the same or a different project in another window with Sync sign-in', { timeout: 90000 }, () => withApp(async (page) => {
  await page.context().addInitScript(() => {
    const projects = { '/Projects/Studio': 'Manuscript.md', '/Projects/Fieldnotes': 'Journal.md' };
    const hash = location.hash.slice(1).split('=');
    const label = hash[0] === 'project' ? `project-${hash[1]}` : 'main';
    let nextFolder = '/Projects/Studio';
    let email = null;
    window.chooseFolder = (folder) => { nextFolder = folder; };
    window.syncActions = [];
    window.discardedSyncDrafts = [];
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { window.syncClipboard = text; } } });
    window.isTauri = true;
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label }, currentWebview: { label } },
      transformCallback: () => 1,
      invoke: async (command, args = {}) => {
        switch (command) {
          case 'select_project_folder': return args.recent ?? nextFolder;
          case 'plugin:path|join': return args.paths.join('/');
          case 'plugin:fs|read_dir': return [{ name: projects[args.path], isFile: true, isDirectory: false, isSymlink: false }];
          case 'plugin:fs|read_file': return [...new TextEncoder().encode(`# ${args.path.split('/').at(-1).slice(0, -3)}\n`)];
          case 'plugin:fs|stat': return { size: 64, isFile: true, isDirectory: false, isSymlink: false, mtime: null };
          case 'plugin:event|listen': return 1;
          case 'open_project_window': window.open(`#project=${args.token}`, '_blank'); return;
          case 'lode_sync_beta_available': return sessionStorage.getItem('mockSyncUnavailable') !== 'true';
          case 'lode_sync_account':
            window.syncActions.push(args.action);
            if (args.action.type === 'verify_code' && args.action.code !== '012345') {
              throw 'That code is invalid or expired. Check the code or request a new one.';
            }
            if (args.action.type === 'verify_code') email = args.action.email;
            return { signedIn: Boolean(email), email, usage: email ? { can_write: true } : null };
          case 'lode_sync_project':
            if (args.action.type === 'prepare') return { draftId: 'preview', entries: [], recoveryKey: 'fixture key' };
            if (args.action.type === 'discard') window.discardedSyncDrafts.push(args.action.draftId);
            return { state: 'available', entries: [] };
          default: return null;
        }
      },
    };
  });
  await page.reload();
  const openPicker = () => page.getByRole('button', { name: 'Open project', exact: true }).click();
  const picker = page.getByRole('dialog', { name: 'Open project' });
  const browse = picker.getByRole('button', { name: 'Open folder…' });
  const recent = picker.getByRole('button', { name: 'Recent projects', exact: true });
  const filter = picker.getByRole('searchbox', { name: 'Filter recent projects' });
  const firstNote = page.getByRole('tab', { name: 'Manuscript', exact: true, selected: true });
  await openPicker();
  assert.equal(await recent.getAttribute('aria-expanded'), 'false');
  assert.equal(await browse.evaluate((button) => button === document.activeElement), true);
  await recent.click();
  await picker.getByText('No recent projects yet.').waitFor();
  assert.equal(await filter.evaluate((input) => input === document.activeElement), true);
  assert.ok((await filter.boundingBox()).y > (await recent.boundingBox()).y);
  await filter.press('Escape');
  assert.equal(await recent.getAttribute('aria-expanded'), 'false');
  assert.equal(await recent.evaluate((button) => button === document.activeElement), true);
  await browse.click();
  await firstNote.waitFor();
  await openPicker();
  await recent.click();
  await picker.getByRole('button', { name: 'Add Studio to favorites', exact: true }).click();
  await picker.getByRole('list', { name: 'Favorites' }).getByText('Studio', { exact: true }).waitFor();

  const duplicatePopup = page.waitForEvent('popup');
  await picker.getByRole('button', { name: 'Open current project in new window', exact: true }).click();
  const duplicate = await duplicatePopup;
  await duplicate.getByRole('tab', { name: 'Manuscript', exact: true, selected: true }).waitFor();
  await picker.waitFor({ state: 'hidden' });
  await duplicate.close();
  await firstNote.waitFor();

  await openPicker();
  await page.evaluate(() => window.chooseFolder('/Projects/Fieldnotes'));
  const popup = page.waitForEvent('popup');
  await picker.getByRole('button', { name: 'Open in new window…' }).click();
  const second = await popup;
  await second.getByRole('tab', { name: 'Journal', exact: true, selected: true }).waitFor();
  await picker.waitFor({ state: 'hidden' });
  await firstNote.waitFor();

  const syncButton = second.getByRole('button', { name: 'Lode Sync', exact: true });
  assert.equal(await syncButton.evaluate((button) => button.nextElementSibling?.getAttribute('aria-label')), 'Settings');
  await syncButton.click();
  const sync = second.getByRole('dialog', { name: 'Lode Sync', exact: true });
  await sync.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'General', exact: true }).click();
  const general = second.getByRole('dialog', { name: 'General', exact: true });
  await general.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Lode Sync', exact: true }).click();
  await sync.getByText('Sign in or create an account').waitFor();
  await sync.getByLabel('Email address').fill('reader@example.test');
  await sync.getByRole('button', { name: 'Email me a code' }).click();
  await sync.getByText('reader@example.test', { exact: true }).waitFor();
  assert.equal(await sync.getByRole('button', { name: /Resend in \d+s/ }).isDisabled(), true);
  await sync.getByRole('button', { name: 'Use another email' }).click();
  assert.equal(await sync.getByRole('button', { name: /Send again in \d+s/ }).isDisabled(), true);
  await sync.getByRole('button', { name: 'Back to code' }).click();
  const code = sync.getByLabel('Six-digit code');
  await code.fill('123456');
  await sync.getByRole('button', { name: 'Verify and continue' }).click();
  await sync.getByRole('alert').getByText('That code is invalid or expired.', { exact: false }).waitFor();
  await code.evaluate((input) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', ' 012-345 ');
    input.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
  });
  assert.equal(await code.inputValue(), '012345');
  await sync.getByRole('button', { name: 'Verify and continue' }).click();
  await sync.getByText('Account and subscription', { exact: true }).click();
  await sync.getByText('Signed in as reader@example.test').waitFor();
  assert.deepEqual(await second.evaluate(() => window.syncActions.filter(({ type }) => type === 'send_code' || type === 'verify_code')), [
    { type: 'send_code', email: 'reader@example.test' },
    { type: 'verify_code', email: 'reader@example.test', code: '123456' },
    { type: 'verify_code', email: 'reader@example.test', code: '012345' },
  ]);
  const status = sync.getByRole('region', { name: 'Sync status' });
  await status.getByText('Saved on this device', { exact: true }).waitFor();
  await status.getByRole('button', { name: 'Set up Sync', exact: true }).click();
  await sync.getByRole('button', { name: 'Sync this folder', exact: true }).click();
  await sync.getByRole('heading', { name: 'Choose what to sync' }).waitFor();
  const entireProject = sync.getByRole('checkbox', { name: /Entire project/ });
  await entireProject.check();
  await sync.getByRole('checkbox', { name: /This project is not synced/ }).check();
  const passphrase = sync.getByLabel('Sync passphrase', { exact: true });
  await passphrase.fill('fixture passphrase');
  assert.equal(await passphrase.getAttribute('type'), 'password');
  await sync.getByRole('button', { name: 'Show passphrase' }).click();
  assert.equal(await passphrase.getAttribute('type'), 'text');
  await sync.getByRole('button', { name: 'Hide passphrase' }).click();
  assert.equal(await passphrase.getAttribute('type'), 'password');
  await sync.getByLabel('Confirm sync passphrase').fill('fixture passphrase');
  await sync.getByRole('button', { name: 'Preview upload and create recovery key' }).click();
  await sync.getByRole('button', { name: 'Copy recovery key' }).click();
  const copiedKey = await second.evaluate(() => window.syncClipboard);
  assert.equal(copiedKey, 'fixture key');
  const savedKey = sync.getByLabel('Paste the recovery key from where you saved it');
  const verifyKey = sync.getByRole('button', { name: 'Verify recovery key', exact: true });
  const approve = sync.getByRole('checkbox', { name: 'I approve this upload selection.' });
  await savedKey.fill('wrong key');
  await verifyKey.click();
  await sync.getByRole('alert').getByText('That key doesn’t match.', { exact: false }).waitFor();
  assert.equal(await approve.isEnabled(), false);
  await savedKey.fill(` ${copiedKey} `);
  await verifyKey.click();
  await sync.getByText('Recovery key verified.', { exact: true }).waitFor();
  await sync.getByText('Preview support report', { exact: true }).click();
  const report = sync.getByRole('textbox', { name: 'Sync support report' });
  await sync.getByRole('button', { name: 'Copy report' }).click();
  const preview = await report.inputValue();
  assert.match(preview, /Error categories: Invalid or expired code/);
  assert.doesNotMatch(preview, /reader@example\.test|012345|fixture key|fixture passphrase|Journal/);
  assert.equal(await second.evaluate(() => window.syncClipboard), preview);
  await approve.check();
  assert.equal(await sync.getByRole('button', { name: 'Turn on Sync', exact: true }).isEnabled(), true);
  await sync.getByRole('button', { name: 'Back to selection' }).click();
  assert.equal(await entireProject.isChecked(), true);
  assert.equal(await sync.getByLabel('Sync passphrase', { exact: true }).inputValue(), '');
  assert.deepEqual(await second.evaluate(() => window.discardedSyncDrafts), ['preview']);
  await second.close();

  await runPaletteCommand(page, 'Recent projects');
  await picker.getByRole('list', { name: 'Recent projects' }).getByText('Fieldnotes', { exact: true }).waitFor();
  await filter.fill('missing project');
  await picker.getByText('No matching projects.').waitFor();
  await filter.fill('\\Projects\\Field');
  const fieldnotes = picker.getByRole('button', { name: /^Fieldnotes / });
  await fieldnotes.waitFor();
  assert.equal(await picker.getByRole('list', { name: 'Favorites' }).count(), 0);
  await page.setViewportSize({ width: 390, height: 490 });
  assert.ok((await filter.boundingBox()).y > (await recent.boundingBox()).y + (await recent.boundingBox()).height);
  await page.setViewportSize({ width: 1280, height: 800 });
  await filter.press('ArrowDown');
  assert.equal(await fieldnotes.evaluate((button) => button === document.activeElement), true);
  await page.keyboard.press('Enter');
  await page.getByRole('tab', { name: 'Journal', exact: true, selected: true }).waitFor();
  await picker.waitFor({ state: 'hidden' });
  await page.evaluate(() => sessionStorage.setItem('mockSyncUnavailable', 'true'));
  await page.reload();
  await openPicker();
  await recent.click();
  await picker.getByRole('list', { name: 'Favorites' }).getByText('Studio', { exact: true }).waitFor();
  await picker.getByRole('button', { name: 'Remove Studio from favorites' }).click();
  await picker.getByRole('list', { name: 'Recent projects' }).getByText('Studio', { exact: true }).waitFor();
  await picker.getByRole('button', { name: 'Close dialog' }).click();
  await page.getByRole('button', { name: 'Lode Sync', exact: true }).click();
  await page.getByRole('dialog', { name: 'Lode Sync', exact: true }).getByText(/configured for the Lode Sync service/).waitFor();
}));

test('Sync writing defaults is opt-in and retries offline edits across restarts', { timeout: 60000 }, () => withApp(async (page) => {
  const sync = page.getByRole('dialog', { name: 'Lode Sync', exact: true });
  const optIn = sync.getByRole('checkbox', { name: 'Sync writing defaults on this device' });
  const lint = sync.getByRole('checkbox', { name: 'Markdown linting' });
  const noteView = sync.getByLabel('Default view for new note tabs');
  const openSync = () => page.getByRole('button', { name: 'Lode Sync', exact: true }).click();
  await openSync();
  await optIn.waitFor();
  assert.equal(await optIn.isChecked(), false);
  assert.equal(await page.evaluate(() => sessionStorage.preferenceRequests), undefined);
  await optIn.check();
  await lint.waitFor();
  assert.equal(await lint.isChecked(), true);
  assert.equal(await noteView.inputValue(), 'read');

  await page.evaluate(() => { sessionStorage.preferencesOffline = 'yes'; });
  await lint.uncheck();
  await sync.getByText('Couldn’t sync writing defaults. Try again when you’re online.').waitFor();
  await page.reload();
  await openSync();
  await lint.waitFor();
  assert.equal(await lint.isChecked(), false);
  await sync.getByText('Couldn’t sync writing defaults. Try again when you’re online.').waitFor();
  await page.evaluate(() => { delete sessionStorage.preferencesOffline; });
  await sync.getByRole('button', { name: 'Retry', exact: true }).click();
  await page.waitForFunction(() => JSON.parse(sessionStorage.writingDefaults).markdownLint.value === false);
  await sync.getByText('Writing defaults are waiting to sync.').waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => localStorage.getItem('lode.markdown-lint.v1')), null);
  await optIn.uncheck();
  await lint.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(() => localStorage.getItem('lode.sync.account-preferences.v1')), null);
}, () => {
  window.isTauri = true;
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
    transformCallback: () => 1,
    invoke: async (command, { action } = {}) => {
      if (command === 'lode_sync_beta_available') return true;
      if (command !== 'lode_sync_account') return null;
      if (action.type !== 'preferences') return { signedIn: true, email: 'writer@example.test', usage: { can_write: true } };
      sessionStorage.preferenceRequests = Number(sessionStorage.preferenceRequests ?? 0) + 1;
      if (sessionStorage.preferencesOffline) throw new Error('Offline');
      const id = '596c516b-e31d-4e84-a46b-3b681c2c853b';
      if (action.account_id && action.account_id !== id) return { signedIn: false };
      const values = JSON.parse(sessionStorage.writingDefaults ?? 'null')
        ?? { noteView: { value: 'read', revision: 1 }, markdownLint: { value: true, revision: 1 } };
      const edit = action.markdown_lint;
      if (edit?.revision === values.markdownLint.revision) {
        values.markdownLint = { value: edit.value, revision: edit.revision + 1 };
      }
      sessionStorage.writingDefaults = JSON.stringify(values);
      return { signedIn: true, preferences: { id, values } };
    },
  };
}));

test('Ctrl+K edits selections, heading subtrees, and Markdown tasks', { timeout: 60000 }, () => withApp(async (page) => {
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  const input = palette.getByRole('combobox', { name: 'Search the command palette' });
  const editor = page.locator('.document-pane[data-active] .cm-content');
  const find = async (title) => {
    await page.keyboard.press('Control+k');
    await input.fill(`>${title}`);
    return palette.getByRole('option').filter({ has: page.locator('strong').filter({ hasText: new RegExp(`^${title}$`) }) });
  };
  const run = async (title) => {
    const option = await find(title);
    await option.waitFor();
    assert.notEqual(await option.getAttribute('aria-disabled'), 'true', title);
    assert.equal(await option.getAttribute('aria-selected'), 'true', title);
    await input.press('Enter');
    await palette.waitFor({ state: 'hidden' });
  };
  const read = async () => (await editor.locator('.cm-line').allTextContents()).join('\n');
  const replace = async (text) => {
    await editor.press('Control+a');
    await page.keyboard.insertText(text);
    assert.equal(await read(), text);
  };

  await editor.waitFor();
  await run('Switch to Source');
  const unavailable = await find('Uppercase selection');
  assert.equal(await unavailable.getAttribute('aria-disabled'), 'true');
  await input.press('Escape');

  const markdown = '**café** [guide](./note.md) [[Notes|draft]]';
  await replace(markdown);
  await editor.press('Control+a');
  await run('Strip Markdown formatting');
  assert.equal(await read(), 'café guide draft');
  await run('Title case selection');
  assert.equal(await read(), 'Café Guide Draft');
  await run('Uppercase selection');
  assert.equal(await read(), 'CAFÉ GUIDE DRAFT');
  await run('Lowercase selection');
  await run('Slugify selection');
  assert.equal(await read(), 'café-guide-draft');
  await run('Undo');
  assert.equal(await read(), 'café guide draft');
  await replace('“It’s ready”—almost…');
  await editor.press('Control+a');
  await run('Normalize punctuation');
  assert.equal(await read(), `"It's ready"---almost...`);

  await replace('keep above\nitem 10\nitem 2\nitem 2\n\nkeep below');
  await editor.press('Control+Home');
  await editor.press('ArrowDown');
  await editor.press('Shift+ArrowDown');
  await editor.press('Shift+ArrowDown');
  await editor.press('Shift+ArrowDown');
  await editor.press('Shift+ArrowDown');
  await run('Sort selected lines A–Z');
  assert.equal(await read(), 'keep above\n\nitem 2\nitem 2\nitem 10\nkeep below');
  await run('Deduplicate selected lines');
  await run('Remove blank lines');
  await run('Sort selected lines Z–A');
  await run('Join selected lines');
  assert.equal(await read(), 'keep above\nitem 10 item 2\nkeep below');

  const sections = '## Parent\n\nParent text\n\n### Child\n\nChild text\n\n## Neighbor\n\nNeighbor text';
  await replace(sections);
  await editor.press('Control+Home');
  await run('Move heading section down');
  assert.equal(await read(), '## Neighbor\n\nNeighbor text\n\n## Parent\n\nParent text\n\n### Child\n\nChild text');
  await run('Move heading section up');
  assert.equal(await read(), sections);
  await run('Promote heading section');
  assert.equal(await read(), sections.replace('## Parent', '# Parent').replace('### Child', '## Child'));
  await run('Undo');
  assert.equal(await read(), sections);
  await run('Demote heading section');
  assert.equal(await read(), sections.replace('## Parent', '### Parent').replace('### Child', '#### Child'));
  await run('Undo');
  assert.equal(await read(), sections);
  await replace('Setext heading #\n--------------\n\n### Child\n\nBody');
  await editor.press('Control+Home');
  await run('Demote heading section');
  assert.equal(await read(), '### Setext heading # ###\n\n#### Child\n\nBody');

  await replace('3) Item ^keep\n\n```md\n- [ ] code\n```');
  await editor.press('Control+Home');
  await run('Convert list item to task');
  assert.match(await read(), /^3\) \[ \] Item \^keep\n/);
  await run('Cycle task status');
  assert.match(await read(), /^3\) \[ \] Item <!-- lode-task:doing --> \^keep\n/);
  await page.getByText('Task marked In progress', { exact: true }).waitFor();
  await run('Cycle task status');
  assert.match(await read(), /^3\) \[x\] Item \^keep\n/);
  await run('Toggle task status');
  assert.match(await read(), /^3\) \[ \] Item \^keep\n/);
  await run('Cycle task status');
  await run('Toggle task status');
  assert.match(await read(), /^3\) \[x\] Item \^keep\n/);
  await run('Cycle task status');
  assert.match(await read(), /^3\) \[ \] Item \^keep\n/);
  await editor.press('Control+End');
  await editor.press('ArrowUp');
  assert.equal(await (await find('Toggle task status')).getAttribute('aria-disabled'), 'true');
}));

test('Markdown tables support keyboard creation, palette navigation, and formula recalculation', { timeout: 60000 }, () => withApp(async (page) => {
  await runPaletteCommand(page, 'Switch to Source');
  const editor = page.getByRole('textbox', { name: 'Markdown editor' });
  await editor.press('Control+End');
  await editor.press('Enter');
  await editor.press('Enter');
  await page.keyboard.insertText('| Item');
  await editor.press('Tab');
  await page.keyboard.insertText('Quantity');
  await editor.press('Enter');
  await page.keyboard.insertText('Tea');
  await runPaletteCommand(page, 'Go to next table cell');
  await page.keyboard.insertText('2');
  await runPaletteCommand(page, 'Go to previous table cell');
  await page.keyboard.insertText(' pot');
  await runPaletteCommand(page, 'Go to next table row');
  await page.keyboard.insertText('Coffee');
  await editor.press('Tab');
  await page.keyboard.insertText('3');
  await editor.press('Enter');
  await page.keyboard.insertText('Total');
  await runPaletteCommand(page, 'Leave table');
  await page.keyboard.insertText('<!-- TBLFM: @>$2=sum(@I..@-1)*2 -->');

  await runPaletteCommand(page, 'Switch to Live Preview');
  await editor.getByRole('cell', { name: 'Tea pot', exact: true }).click();
  await runPaletteCommand(page, 'Recalculate table formulas');
  await runPaletteCommand(page, 'Switch to Read');
  const preview = page.getByRole('article', { name: 'Markdown preview' });
  await preview.getByRole('row', { name: 'Tea pot 2' }).waitFor();
  await preview.getByRole('row', { name: 'Coffee 3' }).waitFor();
  await preview.getByRole('row', { name: 'Total 10' }).waitFor();
}, () => {
  localStorage.setItem('lode.sample-notes.v1.Start here.md', '# Inventory');
}));

test('Ctrl+K pins, browses, repeats, and binds commands', { timeout: 60000 }, () => withApp(async (page) => {
  const input = page.getByRole('combobox', { name: 'Search the command palette' });
  const option = (title) => page.getByRole('option').filter({ has: page.getByText(title, { exact: true }) });
  const search = async (title) => {
    await page.keyboard.press('Control+k');
    await input.fill(`>${title}`);
    await option(title).waitFor();
  };
  const pin = async (title) => {
    await search(title);
    await page.getByRole('button', { name: 'Pin command', exact: true }).click();
    await input.press('Escape');
  };

  await page.locator('.cm-content').waitFor();
  await pin('Toggle overwrite');
  await pin('Switch to Source');
  await page.keyboard.press('Control+k');
  const pinned = page.getByRole('group', { name: 'Pinned commands' });
  await pinned.getByRole('option').first().waitFor();
  await input.press('ArrowDown');
  await page.getByRole('button', { name: 'Move up' }).click();
  assert.deepEqual(await pinned.locator('strong').allTextContents(), ['Switch to Source', 'Toggle overwrite']);
  await input.press('Escape');
  await page.reload();

  await page.keyboard.press('Control+k');
  assert.deepEqual(await pinned.locator('strong').allTextContents(), ['Switch to Source', 'Toggle overwrite']);
  await page.getByRole('button', { name: 'Unpin command' }).click();
  assert.deepEqual(await pinned.locator('strong').allTextContents(), ['Toggle overwrite']);
  await page.getByRole('button', { name: 'Commands', exact: true }).click();
  await page.getByLabel('Command category').selectOption('Markdown table');
  const table = page.getByRole('group', { name: 'Markdown table', exact: true });
  assert.equal(await table.getByRole('option').filter({ hasText: 'Transpose table' }).getAttribute('aria-disabled'), 'true');
  await table.getByText('Place the cursor in a table row or cell where this action applies.').first().waitFor();
  await input.press('Escape');

  await search('Toggle overwrite');
  await page.getByRole('button', { name: 'Change shortcut' }).click();
  const capture = page.getByRole('textbox', { name: 'New shortcut for Toggle overwrite' });
  await capture.press('Control+k');
  await page.getByRole('status').filter({ hasText: 'That shortcut is assigned to Open command palette.' }).waitFor();
  await capture.press('Alt+Shift+7');
  await option('Toggle overwrite').getByText('Alt+Shift+7', { exact: true }).waitFor();
  await input.press('Enter');
  await page.locator('[data-caret-shape="block"]').first().waitFor();

  await search('Repeat last command');
  await input.press('Enter');
  await page.locator('[data-caret-shape="block"]').first().waitFor({ state: 'detached' });
  await search('Find in note');
  await input.press('Enter');
  await page.locator('.cm-search input[name="search"]:focus').waitFor();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await page.getByRole('group', { name: 'Recent commands' }).getByRole('option').filter({ hasText: 'Find in note' }).waitFor();
  await input.press('Escape');

  await page.reload();
  const caret = page.locator('.cm-content').first();
  await caret.waitFor();
  await caret.press('Alt+Shift+7');
  await page.locator('[data-caret-shape="block"]').first().waitFor();

  await search('Switch to Source');
  await input.press('Enter');
  await search('Repeat last command');
  const repeat = option('Repeat last command');
  assert.equal(await repeat.getAttribute('aria-disabled'), 'true');
  await repeat.getByText(/active pane already uses Source/).waitFor();
}));

test('Ctrl+K names saved searches, workspaces, and plugin actions with a persistent pin and shortcut', { timeout: 60000 }, () => withApp(async (page) => {
  const input = page.getByRole('combobox', { name: 'Search the command palette' });
  const button = (name) => page.getByRole('button', { name, exact: true });
  const editor = page.locator('.document-pane[data-active] .cm-content');
  const create = async (title, pin = false) => {
    await button('Create named command').click();
    await page.getByLabel('Command name').fill(title);
    if (pin) await page.getByLabel('Pin command', { exact: true }).check();
    await button('Save named command').click();
    assert.equal(await input.inputValue(), `>${title}`);
  };
  await editor.waitFor();
  await page.keyboard.press('Control+k');
  await button('Notes').click();
  await input.fill('Daily notes');
  await button('Bookmark note search').click();
  await button('Saved searches').click();
  await create('Find my journal', true);
  await button('Assign shortcut').click();
  await page.getByRole('textbox', { name: 'New shortcut for Find my journal' }).press('Alt+Shift+7');
  await button('Change shortcut').waitFor();
  await input.press('Escape');

  await runPaletteCommand(page, 'Save current workspace');
  await page.getByLabel('Workspace name').fill('Writing desk');
  await page.getByRole('dialog', { name: 'Workspaces' }).getByRole('button', { name: 'Save workspace' }).click();
  await page.keyboard.press('Escape');
  await page.keyboard.press('Control+k');
  await input.fill('>Load workspace: Writing desk');
  await create('Restore my writing desk');
  await input.press('Enter');
  await page.getByText('Workspace opened', { exact: true }).waitFor();

  await page.keyboard.press('Control+k');
  await input.fill('>Create task');
  await create('Capture a follow-up');
  await input.press('Enter');
  await page.getByLabel('Task title', { exact: true }).waitFor();
  await page.keyboard.press('Escape');

  await page.reload();
  await editor.waitFor();
  await page.keyboard.press('Control+k');
  await page.getByRole('group', { name: 'Pinned commands' }).getByText('Find my journal', { exact: true }).waitFor();
  await input.press('Escape');
  await editor.press('Alt+Shift+7');
  await input.waitFor();
  assert.equal(await input.inputValue(), 'Daily notes');
}));

test('Ctrl+K opens notes and locations in all five destinations', { timeout: 60000 }, () => withApp(async (page) => {
  await page.addInitScript(() => {
    localStorage.setItem('lode.sample-notes.v1.Daily notes.md',
      '# Daily notes\n\n' + 'A paragraph.\n\n'.repeat(100) + '## Journal target\n\nContent.');
    localStorage.setItem('lode.bookmarks.v1', JSON.stringify([
      { kind: 'heading', path: 'Daily notes.md', section: '["Journal target",1]', title: 'Journal target', vault: null },
    ]));
  });
  await page.reload();
  const input = page.getByRole('combobox', { name: 'Search the command palette' });
  const tabs = page.locator('.workspace-bar .note-tabs');
  const active = (title, pane = 0) => tabs.nth(pane).getByRole('tab', { name: title, exact: true, selected: true });
  const jumped = (window) => window.waitForFunction(() => {
    const scroller = document.querySelector('.document-pane[data-active] .cm-scroller');
    return scroller?.scrollTop > 1000 && scroller.textContent.includes('Journal target');
  });
  const open = async (scope, title, destination) => {
    await page.keyboard.press('Control+k');
    await page.getByRole('button', { name: scope, exact: true }).click();
    await input.fill(title);
    const destinationControl = page.getByLabel('Open in', { exact: true });
    await destinationControl.selectOption(destination);
    await page.getByRole('button', { name: 'Open', exact: true }).click();
  };

  await active('Start here').waitFor();
  await open('Notes', 'Paste to Markdown', 'current');
  await active('Paste to Markdown').waitFor();
  assert.equal(await tabs.first().getByRole('tab').count(), 1);

  await open('Notes', 'Start here', 'new-tab');
  await active('Start here').waitFor();
  assert.equal(await tabs.first().getByRole('tab').count(), 2);

  await open('Bookmarks', 'Journal target', 'background');
  await active('Start here').waitFor();
  await tabs.first().getByRole('tab', { name: 'Daily notes', exact: true, selected: false }).click();
  await jumped(page);

  await open('Headings', 'Journal target', 'other-pane');
  await active('Daily notes', 1).waitFor();
  await jumped(page);

  const newWindow = page.waitForEvent('popup');
  await open('Headings', 'Journal target', 'new-window');
  const popup = await newWindow;
  await jumped(popup);
  await active('Daily notes', 1).waitFor();
  await popup.close();
}));

test('Ctrl+K searches across tabs in All and reveals matches past the initial list', { timeout: 60000 }, () => withApp(async (page) => {
  await page.locator('.cm-content').first().waitFor();
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  const input = palette.getByRole('combobox', { name: 'Search the command palette' });
  const group = (name) => palette.getByRole('group', { name, exact: true });
  const showMore = palette.getByRole('button', { name: 'Show more results', exact: true });
  const headings = group('Project headings').getByRole('option');
  await palette.getByRole('button', { name: 'All', exact: true, pressed: true }).waitFor();
  await group('Open tabs').getByRole('option', { name: /Start here/ }).waitFor();
  await group('Linked notes').getByRole('option', { name: /Paste to Markdown.*Outgoing link/ }).waitFor();
  await group('Saved searches').getByRole('option', { name: /Palette fixture bookmark/ }).waitFor();
  assert.equal(await headings.count(), 5);

  await input.fill('Palette fixture');
  await headings.filter({ hasText: 'Palette fixture section 20' }).waitFor();
  assert.equal(await headings.count(), 20);
  await showMore.click();
  await headings.filter({ hasText: 'Palette fixture section 35' }).waitFor();
  assert.equal(await headings.count(), 35);
  assert.equal(await input.inputValue(), 'Palette fixture');
  assert.equal(await input.evaluate((element) => element === document.activeElement), true);
  await palette.getByRole('button', { name: 'Saved searches', exact: true }).click();
  await group('Saved searches').getByRole('option', { name: /Palette fixture bookmark/ }).waitFor();
  assert.equal(await headings.count(), 0);
  assert.equal(await input.inputValue(), 'Palette fixture');
}, () => {
  localStorage.setItem('lode.sample-notes.v1.Start here.md', '[[Writing/Paste to Markdown]]');
  const headings = Array.from({ length: 35 }, (_, index) => `# Palette fixture section ${index + 1}`).join('\n\n');
  localStorage.setItem('lode.sample-notes.v1.Writing/Paste to Markdown.md', headings);
  localStorage.setItem('lode.bookmarks.v1', JSON.stringify([{ kind: 'search', vault: null, query: 'Palette fixture bookmark' }]));
}));

test('Ctrl+K ranks, previews, and acts on scoped results and file selections', { timeout: 60000 }, () => withApp(async (page) => {
  await page.addInitScript(() => {
    localStorage.setItem('lode.sample-notes.v1.Daily notes.md',
      '---\naliases: [Journal Compass]\ntags: [palette-test]\n---\n# Daily notes\n\nOffline preview marker.\n');
    localStorage.setItem('lode.bookmarks.v1', JSON.stringify([{ kind: 'search', vault: null, query: 'Clipboard guide' }]));
  });
  await page.reload();
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.locator('.cm-content').first().waitFor();
  const palette = page.getByRole('dialog', { name: 'Command palette' });
  const input = palette.getByRole('combobox', { name: 'Search the command palette' });
  const option = (title) => palette.getByRole('option').filter({ has: page.getByText(title, { exact: true }) });
  const note = (title) => palette.getByRole('group', { name: 'Notes', exact: true }).getByRole('option')
    .filter({ has: page.getByText(title, { exact: true }) });
  const scope = (name) => palette.getByRole('button', { name, exact: true }).click();
  const button = (name) => palette.getByRole('button', { name, exact: true });
  const tabs = page.locator('.workspace-bar .note-tabs');

  await page.keyboard.press('Control+k');
  await scope('Notes');
  await input.fill('Journal Compass');
  await option('Daily notes').waitFor();
  assert.equal(await option('Daily notes').getAttribute('aria-selected'), 'true');
  await palette.getByRole('complementary', { name: 'Result preview' }).getByText(/Offline preview marker/).waitFor();
  await button('Copy link').click();
  await page.waitForFunction(async () => await navigator.clipboard.readText() === '[Daily notes](</Daily%20notes.md>)');
  await button('Bookmark').click();
  await button('Remove bookmark').waitFor();
  assert.equal(await input.inputValue(), 'Journal Compass');

  await button('Rename').click();
  const rename = page.getByRole('dialog', { name: 'Rename note' });
  await rename.getByRole('textbox', { name: 'File name' }).fill('Journal notes');
  await rename.getByRole('button', { name: 'Rename', exact: true }).click();
  await option('Journal notes').waitFor();
  assert.equal(await input.inputValue(), 'Journal Compass');
  await button('Move').click();
  await page.keyboard.press('Escape');
  await option('Journal notes').waitFor();
  assert.equal(await input.inputValue(), 'Journal Compass');

  await scope('Folders');
  await input.fill('wrtng');
  await option('Writing').waitFor();
  await button('Reveal in Files').click();
  await page.locator('[data-tree-path="Writing"][data-revealed]').waitFor();
  assert.equal(await input.inputValue(), 'wrtng');
  await scope('Tags');
  await input.fill('#palette-test');
  await option('palette-test').waitFor();
  await input.press('Enter');
  await page.getByRole('tab', { name: 'Tags', selected: true }).waitFor();

  await page.keyboard.press('Control+k');
  await scope('Saved searches');
  await input.fill('Clipboard guide');
  await option('Clipboard guide').waitFor();
  await input.press('Enter');
  await palette.getByRole('button', { name: 'Notes', pressed: true }).waitFor();
  assert.equal(await input.inputValue(), 'Clipboard guide');

  await input.fill('ptm');
  await option('Paste to Markdown').waitFor();
  assert.equal(await option('Paste to Markdown').getAttribute('aria-selected'), 'true');
  await input.press('Shift+Enter');
  await input.fill('Writing/Wiki');
  await option('Wiki links').click();
  await palette.getByText('2 selected', { exact: true }).waitFor();
  await button('Copy links').click();
  const links = '[Paste to Markdown](</Writing/Paste%20to%20Markdown.md>)\n[Wiki links](</Writing/Wiki%20links.md>)';
  await page.waitForFunction(async (value) => await navigator.clipboard.readText() === value, links);
  await button('Open selected').click();
  await tabs.getByRole('tab', { name: 'Paste to Markdown', exact: true, selected: true }).waitFor();
  await tabs.getByRole('tab', { name: 'Wiki links', exact: true, selected: false }).waitFor();
  await page.keyboard.press('Control+k');
  await scope('Recent files');
  assert.equal(await option('Paste to Markdown').getAttribute('aria-selected'), 'true');
  await scope('Open tabs');
  await option('Wiki links').waitFor();
  await scope('Notes');
  await input.fill('Paste to Markdown');
  await input.press('Shift+Enter');
  await input.fill('Wiki links');
  await note('Wiki links').click();
  await button('Move selected').click();
  const move = page.getByRole('dialog', { name: 'Move files' });
  await move.getByLabel('Destination folder').selectOption('Archive');
  await move.getByRole('button', { name: 'Move', exact: true }).click();
  await note('Wiki links').getByText('Archive', { exact: true }).waitFor();
  assert.equal(await input.inputValue(), 'Wiki links');
  await input.fill('Archive/Paste');
  await note('Paste to Markdown').getByText('Archive', { exact: true }).waitFor();
}));

test('project address bar opens files and jumps to parent and sibling folders', { timeout: 60000 }, () => withApp(async (page) => {
  const files = page.locator('#panel-files');
  const go = files.getByRole('combobox', { name: 'Go to project path' });
  const siblings = files.getByRole('combobox', { name: 'Jump to sibling folder' });
  const crumbs = files.getByRole('navigation', { name: 'Project path' });
  const option = (name) => files.getByRole('option', { name, exact: true });

  await runPaletteCommand(page, 'Search project');
  await files.waitFor({ state: 'hidden' });
  await runPaletteCommand(page, 'Go to project path');
  await go.waitFor();
  await page.locator('#panel-files input:focus').waitFor();
  await go.fill('../outside');
  await files.getByRole('status').getByText('No matching project paths.').waitFor();
  await go.fill('writing\\Wiki');
  await option('/Writing/Wiki links.md').waitFor();
  await go.press('ArrowDown');
  assert.equal(await option('/Writing/Wiki links.md').getAttribute('aria-selected'), 'true');
  await go.press('Enter');
  await page.locator('.document-pane[data-active] [data-note-path="Writing/Wiki links.md"]').waitFor();
  await crumbs.getByRole('button', { name: 'Writing' }).click();
  await files.locator('[data-tree-path="Writing"][data-revealed]:focus').waitFor();

  await runPaletteCommand(page, 'Jump to sibling folder');
  await siblings.waitFor();
  await option('/Archive/').waitFor();
  assert.equal(await files.getByRole('option').count(), 1);
  await siblings.fill('Arc');
  await option('/Archive/').click();
  await files.locator('[data-tree-path="Archive"][data-revealed]:focus').waitFor();
  await crumbs.getByRole('button', { name: 'Archive' }).waitFor();
  await crumbs.getByRole('button', { name: 'Sample project' }).click();
  await files.locator('.tree-root:focus').waitFor();

  await files.getByRole('button', { name: 'Go to project path' }).click();
  await go.press('Escape');
  await files.getByRole('button', { name: 'Go to project path' }).and(files.locator(':focus')).waitFor();
}));

test('Ctrl+K manages workspace tabs and layout', { timeout: 60000 }, () => withApp(async (page) => {
  const input = page.getByRole('combobox', { name: 'Search the command palette' });
  const option = (title) => page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(title, { exact: true })) });
  const strips = page.locator('.note-tabs:visible');
  const panes = page.locator('.document-pane');
  const activeEditor = page.locator('.document-pane[data-active] .cm-content');
  const tab = (title, pane = 0, selected) => strips.nth(pane).getByRole('tab', { name: title, exact: true, selected });
  const run = async (title) => {
    await page.keyboard.press('Control+k');
    await input.fill(`>${title}`);
    await option(title).waitFor();
    assert.equal(await option(title).getAttribute('aria-selected'), 'true');
    await input.press('Enter');
  };
  const newTab = async (title) => {
    await run('New tab');
    await input.fill(title);
    await option(title).click();
    await tab(title, 0, true).waitFor();
  };

  await activeEditor.waitFor();
  await run('Go to parent folder');
  await page.locator('.tree-root:focus').waitFor();
  await newTab('Wiki links');
  await newTab('Paste to Markdown');
  await run('Reveal active file in project tree');
  await page.locator('[data-tree-path="Writing/Paste to Markdown.md"][data-revealed]:focus').waitFor();
  await run('Go to parent folder');
  await page.locator('[data-tree-path="Writing"][data-revealed]:focus').waitFor();
  await run('Move tab left');
  assert.deepEqual(await strips.first().getByRole('tab').allTextContents(), ['Start here', 'Paste to Markdown', 'Wiki links']);
  await run('Move tab right');
  await run('Go to tab 1');
  await tab('Start here', 0, true).waitFor();
  await tab('Start here').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pin tab', exact: true }).click();

  await run('Close tabs to the right');
  await tab('Wiki links').waitFor({ state: 'detached' });
  await run('Browse recently closed tabs');
  await input.fill('Wiki links');
  await option('Wiki links').click();
  await tab('Wiki links', 0, true).waitFor();
  await newTab('Paste to Markdown');
  await run('Close other tabs');
  await tab('Wiki links').waitFor({ state: 'detached' });
  assert.equal(await tab('Start here').getAttribute('data-pinned'), '');
  await run('Close unpinned tabs');
  await tab('Start here', 0, true).waitFor();
  await tab('Paste to Markdown').waitFor({ state: 'detached' });

  await run('Split right');
  await panes.nth(1).waitFor();
  assert.equal(await panes.nth(0).evaluate((pane) => pane.offsetTop), await panes.nth(1).evaluate((pane) => pane.offsetTop));
  await run('Search open tabs');
  await option('Start here').click();
  await run('Duplicate tab into split');
  await tab('Start here', 1, true).waitFor();
  await run('Search open tabs');
  await option('Start here').filter({ hasText: 'Pane 1' }).waitFor();
  assert.equal(await option('Start here').count(), 2);
  await option('Start here').filter({ hasText: 'Pane 2' }).click();
  await run('Move current tab to other pane');
  await tab('Start here', 1).waitFor({ state: 'detached' });
  assert.equal(await tab('Start here').getAttribute('data-pinned'), '');
  await run('Split down');
  await page.locator('.document-panes.stack-notes').waitFor();
  assert.ok(await panes.nth(0).evaluate((pane) => pane.offsetTop) < await panes.nth(1).evaluate((pane) => pane.offsetTop));

  await run('Focus note sidebar');
  await page.locator('#tab-outline:focus').waitFor();
  await run('Focus project tree');
  await page.locator('[data-tree-path="Start here.md"]:focus').waitFor();
  await run('Focus editor');
  await page.locator('.document-pane[data-active] .cm-content:focus').waitFor();
  await run('Toggle reading width');
  assert.equal(await page.locator('.workspace').evaluate((element) => element.style.getPropertyValue('--workspace-reading-width')), '1160px');
  await run('Toggle focus mode');
  await page.locator('.workspace.focus-mode').waitFor();
  await panes.nth(1).waitFor({ state: 'hidden' });
  await page.locator('#dock-explorer').waitFor({ state: 'hidden' });
  await page.locator('#dock-details').waitFor({ state: 'hidden' });
  await run('Toggle focus mode');
  await page.locator('#dock-explorer').waitFor();
  await page.locator('#dock-details').waitFor();
  await panes.nth(1).waitFor();
  assert.equal(await page.locator('.document-panes.stack-notes').count(), 1);

  await run('Move current tab to other pane');
  await tab('Start here', 1, true).waitFor();
  assert.equal(await tab('Start here', 1).getAttribute('data-pinned'), '');
  await tab('Start here').waitFor({ state: 'detached' });
}));

test('note sidebar checkboxes save separate tab choices for each workspace', { timeout: 60000 }, () => withApp(async (page) => {
  const sidebar = page.getByLabel('Note sidebar', { exact: true });
  const tabs = sidebar.getByRole('tab');
  const tabNames = () => tabs.evaluateAll((buttons) => buttons.map((button) => button.getAttribute('aria-label')));
  const toggle = page.getByRole('button', { name: 'Toggle note sidebar' });
  const checkbox = (name, checked) => page.getByRole('menuitemcheckbox', { name, checked, exact: true });
  const allTabs = ['Outline', 'Backlinks', 'Outgoing', 'Relations', 'Lookup'];
  for (const name of ['Review', 'Drafting']) {
    await page.getByRole('button', { name: 'Workspaces', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Workspaces' });
    await dialog.getByRole('textbox', { name: 'Workspace name' }).fill(name);
    await dialog.getByRole('button', { name: 'Save workspace' }).click();
  }
  assert.deepEqual(await tabNames(), allTabs);
  assert.ok((await tabs.allTextContents()).every((text) => !text.trim()));
  const iconRows = await tabs.locator('svg').evaluateAll((icons) => icons.map((icon) => icon.getBoundingClientRect().top));
  assert.equal(iconRows.length, allTabs.length);
  assert.equal(new Set(iconRows).size, 1);
  for (const name of allTabs) {
    await sidebar.getByRole('tab', { name, exact: true }).hover();
    await page.getByRole('tooltip').getByText(name, { exact: true }).waitFor();
  }

  const outline = sidebar.getByRole('tab', { name: 'Outline' });
  await outline.focus();
  await outline.click({ button: 'right' });
  await checkbox('Outline', true).click();
  const backlinks = sidebar.getByRole('tab', { name: 'Backlinks', selected: true });
  await backlinks.and(page.locator(':focus')).waitFor();
  for (const name of ['Outgoing', 'Lookup']) {
    await toggle.click({ button: 'right' });
    await checkbox(name, true).click();
  }
  assert.deepEqual(await tabNames(), ['Backlinks', 'Relations']);
  await backlinks.press('ArrowRight');
  await sidebar.getByRole('tab', { name: 'Relations', selected: true }).and(page.locator(':focus')).waitFor();
  await page.getByRole('tooltip').getByText('Relations', { exact: true }).waitFor();

  for (const name of ['Relations', 'Backlinks']) {
    await toggle.click({ button: 'right' });
    await checkbox(name, true).click();
  }
  const choose = sidebar.getByRole('button', { name: 'Choose sidebar views' });
  await choose.click();
  await checkbox('Backlinks', false).click();
  await backlinks.and(page.locator(':focus')).waitFor();
  await runPaletteCommand(page, 'Show outline');
  await sidebar.getByRole('tabpanel', { name: 'Outline' }).waitFor();
  await toggle.click();
  await sidebar.waitFor({ state: 'detached' });
  await toggle.click();
  await backlinks.waitFor();
  await outline.waitFor({ state: 'detached' });

  await runPaletteCommand(page, 'Load workspace: Review');
  await outline.waitFor();
  assert.deepEqual(await tabNames(), allTabs);
  await runPaletteCommand(page, 'Load workspace: Drafting');
  await outline.waitFor({ state: 'detached' });
  assert.deepEqual(await tabNames(), ['Backlinks']);

  await page.reload();
  await backlinks.waitFor();
  assert.deepEqual(await tabNames(), ['Backlinks']);
  await runPaletteCommand(page, 'Load workspace: Review');
  await outline.waitFor();
  assert.deepEqual(await tabNames(), allTabs);
}, () => {
  localStorage.setItem('lode.plugin.word-lookup.v1', JSON.stringify({ installed: true, panel: true }));
}));

test('deleting a saved workspace requires confirmation and persists', { timeout: 60000 }, () => withApp(async (page) => {
  const openWorkspaces = () => page.getByRole('button', { name: 'Workspaces', exact: true }).click();
  const run = async (title) => {
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill(`>${title}`);
    const commandTitle = page.locator('strong').and(page.getByText(title, { exact: true }));
    await page.getByRole('option').filter({ has: commandTitle }).click();
  };
  const nameField = page.getByRole('textbox', { name: 'Workspace name' });
  await page.locator('.cm-content').waitFor();
  for (const name of ['Drafting', 'Review']) {
    await run('Save current workspace');
    await nameField.fill(name);
    await page.getByRole('button', { name: 'Save workspace' }).click();
  }
  await run('Switch to Source');
  await run('Load workspace: Drafting');
  await page.getByText('Workspace opened', { exact: true }).waitFor();
  await page.locator('[data-note-view="live"]').waitFor();

  await openWorkspaces();
  const workspaces = page.getByRole('dialog', { name: 'Workspaces' });
  const remove = page.getByRole('button', { name: 'Delete workspace Drafting' });
  const confirmation = page.getByRole('dialog', { name: 'Delete workspace' });
  const cancel = confirmation.getByRole('button', { name: 'Cancel', exact: true });
  const theme = await workspaces.evaluate((node) => getComputedStyle(node).backgroundColor);
  await remove.click();
  await confirmation.getByText('Delete the saved workspace “Drafting”?').waitFor();
  assert.equal(await confirmation.evaluate((node) => getComputedStyle(node).backgroundColor), theme);
  assert.equal(await cancel.evaluate((button) => document.activeElement === button), true);
  await page.keyboard.press('Escape');
  await confirmation.waitFor({ state: 'hidden' });
  assert.equal(await remove.evaluate((button) => document.activeElement === button), true);
  await remove.click();
  await cancel.click();
  await remove.waitFor();
  await workspaces.getByRole('button', { name: /^Drafting/ }).click({ button: 'right' });
  await workspaces.getByRole('menuitem', { name: 'Delete workspace…' }).click();
  await confirmation.getByRole('button', { name: 'Delete', exact: true }).click();
  await remove.waitFor({ state: 'detached' });
  assert.equal(await nameField.evaluate((input) => document.activeElement === input), true);

  await page.reload();
  await openWorkspaces();
  await page.getByRole('button', { name: 'Delete workspace Review' }).waitFor();
  assert.equal(await remove.count(), 0);
}));

test('workspace controls find, insert and arrange the open note, with bookmarks in its context menu', { timeout: 90000 }, () => withApp(async (page) => {
  const header = page.getByRole('banner', { name: 'Workspace layout' });
  const findButton = header.getByRole('button', { name: 'Find in note' });
  await findButton.click();
  await page.locator('.cm-search input[name="search"]:focus').waitFor();
  await page.keyboard.press('Escape');

  assert.equal(await header.getByRole('button', { name: 'Bookmark note', exact: true }).count(), 0);
  const editor = page.locator('.cm-content');
  await editor.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Bookmark file', exact: true }).click();
  await page.getByRole('tab', { name: 'Bookmarks' }).click();
  const bookmark = page.getByRole('tabpanel', { name: 'Bookmarks' }).getByText('Start here', { exact: true });
  await bookmark.waitFor();
  await editor.click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Remove bookmark', exact: true }).click();
  await bookmark.waitFor({ state: 'detached' });

  const view = header.getByRole('button', { name: /^Note view:/ });
  await view.click();
  await page.getByRole('menu', { name: 'Note view' }).getByRole('menuitemradio', { name: 'Read', exact: true }).click();
  await findButton.click();
  const find = page.getByRole('search', { name: 'Find in note' });
  await find.getByRole('searchbox').fill('a needle');
  await find.getByRole('status').filter({ hasText: '1 of 2' }).waitFor();
  await find.getByRole('button', { name: 'Next match' }).click();
  await find.getByRole('status').filter({ hasText: '2 of 2' }).waitFor();
  await find.getByRole('searchbox').press('Escape');
  await find.waitFor({ state: 'detached' });
  await view.click();
  await page.getByRole('menuitemradio', { name: 'Source', exact: true }).click();

  const toolbar = page.locator('[data-lode-part="format-toolbar"]');
  const insert = toolbar.getByRole('button', { name: 'Insert', exact: true });
  await insert.click();
  const insertMenu = page.getByRole('menu', { name: 'Insert' });
  assert.deepEqual(await insertMenu.getByRole('menuitem').allTextContents().then((titles) => titles.map((title) => title.trim())),
    ['Link to a note', 'Attach file', 'Insert template', 'Insert table', 'Insert block query']);
  await insertMenu.getByRole('menuitem', { name: 'Link to a note' }).click();
  await page.getByRole('dialog', { name: 'Insert link from project' }).getByRole('button', { name: 'Close dialog' }).click();
  await insert.click();
  await insertMenu.getByRole('menuitem', { name: 'Insert table' }).click();
  await page.locator('.cm-line').filter({ hasText: /^\|\s*-+\s*\|\s*-+\s*\|\s*-+\s*\|$/u }).waitFor();

  await insert.click({ button: 'right' });
  await page.getByRole('menuitemcheckbox', { name: 'Insert', checked: true }).click();
  await insert.waitFor({ state: 'detached' });
  await header.click({ button: 'right', position: { x: 1, y: 1 } });
  await page.getByRole('menuitemcheckbox', { name: 'Find in note', checked: true }).click();
  await findButton.waitFor({ state: 'detached' });

  const rail = page.getByRole('navigation', { name: 'Workspace tools' });
  const layout = rail.getByRole('button', { name: 'Panes', exact: true });
  const workspacesButton = rail.getByRole('button', { name: 'Workspaces', exact: true });
  const workspacesBounds = await workspacesButton.boundingBox();
  const panesBounds = await layout.boundingBox();
  assert.equal(panesBounds.x, workspacesBounds.x);
  assert.ok(panesBounds.y >= workspacesBounds.y + workspacesBounds.height);
  assert.equal(await layout.textContent(), '');
  assert.match(await layout.getAttribute('data-tooltip'), /^Arrange note panes/);
  assert.equal(await header.getByRole('button', { name: 'Panes', exact: true }).count(), 0);
  const layoutSettings = rail.getByRole('button', { name: 'Layout', exact: true });
  const appearanceBounds = await rail.getByRole('button', { name: 'Appearance', exact: true }).boundingBox();
  const layoutBounds = await layoutSettings.boundingBox();
  assert.equal(layoutBounds.x, appearanceBounds.x);
  assert.ok(layoutBounds.y >= appearanceBounds.y + appearanceBounds.height);
  assert.equal(await header.getByRole('button', { name: 'Layout', exact: true }).count(), 0);
  const paneLayoutMenu = page.getByRole('menu', { name: 'Pane layout' });
  await layout.click();
  assert.equal(await paneLayoutMenu.getByRole('menuitemradio').count(), 4);
  assert.ok((await paneLayoutMenu.boundingBox()).x >= panesBounds.x + panesBounds.width);
  await page.keyboard.press('Escape');
  const chooseLayout = async (name) => {
    await layout.click();
    await paneLayoutMenu.getByRole('menuitemradio', { name, exact: true }).click();
  };
  const pane = (index) => page.getByRole('region', { name: `Note pane ${index}`, exact: true });
  const tab = (container, name) => container.getByRole('tab', { name, exact: true });
  await chooseLayout('2 panes top and bottom');
  await pane(2).waitFor();
  const top = await pane(1).boundingBox();
  const bottom = await pane(2).boundingBox();
  assert.equal(top.x, bottom.x);
  assert.ok(top.y + top.height <= bottom.y);
  await chooseLayout('2 panes side by side');
  await page.locator('.document-panes.multiple:not(.stack-notes)').waitFor();
  const left = await pane(1).boundingBox();
  const right = await pane(2).boundingBox();
  assert.equal(left.y, right.y);
  assert.ok(left.x + left.width <= right.x);
  const tabActions = (index) => pane(index).getByRole('button', { name: 'Open files and tab actions' });
  await tabActions(1).click();
  await pane(1).getByRole('button', { name: 'Move current tab' }).click();
  await tab(pane(2), 'Start here').waitFor();

  await chooseLayout('4 panes');
  await pane(4).waitFor();
  const [upperLeft, upperRight, lowerLeft, lowerRight] = await Promise.all([1, 2, 3, 4].map((index) => pane(index).boundingBox()));
  assert.equal(upperLeft.x, lowerLeft.x);
  assert.equal(upperRight.x, lowerRight.x);
  assert.equal(upperLeft.y, upperRight.y);
  assert.equal(lowerLeft.y, lowerRight.y);
  assert.ok(upperLeft.y + upperLeft.height <= lowerLeft.y);
  assert.ok(upperLeft.x + upperLeft.width <= upperRight.x);
  await layout.click();
  assert.equal(await page.getByRole('menuitemradio', { name: '4 panes' }).getAttribute('aria-checked'), 'true');
  await page.keyboard.press('Escape');

  await layoutSettings.click();
  const settings = page.getByRole('dialog', { name: 'Layout', exact: true });
  await settings.getByRole('group', { name: 'Sidebars' }).waitFor();
  assert.equal(await settings.getByRole('button', { name: /^Manuscript/ }).count(), 0);
  await settings.getByText('More presets', { exact: true }).click();
  await settings.getByRole('button', { name: /^Manuscript/ }).waitFor();
  const noteView = settings.getByLabel('Note view', { exact: true });
  await noteView.selectOption('split');
  await settings.getByLabel('Source and preview arrangement').selectOption('rows');
  await noteView.selectOption('source');
  await settings.getByRole('button', { name: 'Close dialog' }).click();
  await pane(4).waitFor();

  await tab(pane(2), 'Start here').click({ button: 'right' });
  await page.getByRole('menuitem', { name: 'Pin tab', exact: true }).click();
  await tabActions(2).click();
  await pane(2).getByRole('button', { name: 'Move current tab' }).click();
  await page.getByRole('menu', { name: 'Move tab to pane' }).getByRole('menuitem', { name: 'Pane 4 · Empty' }).click();
  await tab(pane(4), 'Start here').waitFor();
  await workspacesButton.click();
  const workspaces = page.getByRole('dialog', { name: 'Workspaces' });
  await workspaces.getByLabel('Workspace name').fill('Four notes');
  await workspaces.getByRole('button', { name: 'Save workspace' }).click();
  await workspaces.waitFor({ state: 'hidden' });
  const lastEditor = pane(4).locator('.cm-editor');
  await lastEditor.evaluate((editor) => { editor.dataset.layoutTestEditor = ''; });
  await pane(1).getByRole('button', { name: 'Close pane', exact: true }).click();
  await pane(4).waitFor({ state: 'detached' });
  await pane(3).locator('.cm-editor[data-layout-test-editor]').waitFor();
  assert.equal(await tab(pane(3), 'Start here').getAttribute('data-pinned'), '');
  await chooseLayout('2 panes top and bottom');
  await tab(pane(2), 'Start here').waitFor();
  await pane(3).waitFor({ state: 'detached' });
  await chooseLayout('1 pane');
  await tab(header, 'Start here').waitFor();
  await pane(2).waitFor({ state: 'detached' });
  assert.equal(await tab(header, 'Start here').getAttribute('data-pinned'), '');

  await workspacesButton.click();
  await workspaces.getByRole('button', { name: /Four notes.*4 panes/ }).click();
  await tab(pane(4), 'Start here').waitFor();
  await pane(4).getByRole('button', { name: 'Close pane', exact: true }).click();
  await tab(pane(3), 'Start here').waitFor();
  assert.equal(await tab(pane(3), 'Start here').getAttribute('data-pinned'), '');
  await pane(3).getByRole('button', { name: 'Close tab: Start here' }).click();
  await tab(pane(3), 'Start here').waitFor({ state: 'detached' });
  assert.equal(await pane(3).getByRole('button', { name: 'Close pane', exact: true }).count(), 1);
  await pane(3).getByRole('button', { name: 'Open files and tab actions' }).click();
  await pane(3).getByRole('button', { name: 'Reopen closed file' }).click();
  await tab(pane(3), 'Start here').waitFor();

  await layout.click({ button: 'right' });
  await page.getByRole('menuitemcheckbox', { name: 'Panes', exact: true }).click();
  await layout.waitFor({ state: 'detached' });
  await page.keyboard.press('Alt+Shift+Q');
  await page.getByRole('menu', { name: 'Pane layout' }).waitFor();
  await page.keyboard.press('1');
  await tab(header, 'Start here').waitFor();

  await page.reload();
  await toolbar.waitFor();
  assert.equal(await layout.count(), 0);
  assert.equal(await insert.count(), 0);
  assert.equal(await findButton.count(), 0);
  await header.click({ button: 'right', position: { x: 1, y: 1 } });
  await page.getByRole('menuitemcheckbox', { name: 'Find in note', checked: false }).click();
  await findButton.waitFor();
}, () => {
  localStorage.setItem('lode.sample-project.v1', JSON.stringify([
    { id: 'Start here.md', path: 'Start here.md', kind: 'note', markdown: 'A **needle** and a needle.\n' },
    { id: 'Other.md', path: 'Other.md', kind: 'note', markdown: 'A needle in another note.\n' },
  ]));
}));

test('custom command buttons run, move between panels, hide, and persist', { timeout: 90000 }, () => withApp(async (page) => {
  const rail = page.getByRole('navigation', { name: 'Workspace tools' });
  const header = page.getByRole('banner', { name: 'Workspace layout' });
  const status = page.getByLabel('Status bar');
  const find = header.getByRole('button', { name: 'Find in note' });
  await find.click({ button: 'right' });
  await page.getByRole('menuitemcheckbox', { name: 'Find in note', checked: true }).click();
  await find.waitFor({ state: 'detached' });

  const dialog = page.getByRole('dialog', { name: 'Custom buttons' });
  const close = () => dialog.getByRole('button', { name: 'Close dialog' }).click();
  const manage = async () => {
    await rail.getByRole('button', { name: 'Workspaces', exact: true }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Custom buttons…' }).click();
  };
  await manage();
  assert.equal(await dialog.getByLabel('Location').inputValue(), 'rail');
  await dialog.getByRole('searchbox', { name: 'Search commands' }).fill('show bookmarks');
  await dialog.getByLabel('Command', { exact: true }).selectOption('bookmarks');
  await dialog.getByLabel('Button label (optional)').fill('My bookmarks');
  await dialog.getByRole('button', { name: 'Add button' }).click();
  await close();
  await rail.getByRole('button', { name: 'My bookmarks' }).click();
  await page.getByRole('tab', { name: 'Bookmarks', selected: true }).waitFor();

  for (const [location, panel] of [['header', header], ['status', status]]) {
    await manage();
    const saved = dialog.getByLabel('Saved button');
    await saved.selectOption({ label: location === 'header' ? 'My bookmarks · Tool rail' : 'My bookmarks · Top bar' });
    await dialog.getByLabel('Location').selectOption(location);
    await dialog.getByRole('button', { name: 'Save changes' }).click();
    await close();
    await panel.getByRole('button', { name: 'My bookmarks' }).waitFor();
  }
  const button = status.getByRole('button', { name: 'My bookmarks' });
  await button.click({ button: 'right' });
  await page.getByRole('menuitemcheckbox', { name: 'My bookmarks', checked: true }).click();
  await page.reload();
  assert.equal(await button.count(), 0);
  assert.equal(await find.count(), 0);
  await status.click({ button: 'right' });
  await page.getByRole('menuitemcheckbox', { name: 'My bookmarks', checked: false }).click();
  await button.waitFor();
  await manage();
  await dialog.getByLabel('Saved button').selectOption({ label: 'My bookmarks · Status bar' });
  await dialog.getByRole('button', { name: 'Remove button' }).click();
  await close();
  await button.waitFor({ state: 'detached' });
}));

test('the window blocks the browser menu and keeps Lode menus available', { timeout: 60000 }, () => withApp(async (page) => {
  const menu = page.getByRole('menu', { name: 'Context menu' });
  const shouldSuppress = async (target) => {
    assert.equal(await target.evaluate((element) => {
      element.addEventListener('contextmenu', (event) => event.stopPropagation(), { once: true });
      return !element.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, button: 2 }));
    }), true);
  };

  await shouldSuppress(page.getByRole('banner', { name: 'Workspace layout' }));
  assert.equal(await menu.count(), 0);
  await page.getByRole('button', { name: 'Toggle project sidebar' }).click({ button: 'right' });
  await menu.getByRole('menuitem', { name: /sidebar/ }).first().waitFor();
  await page.keyboard.press('Escape');

  await page.locator('.cm-content').click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Bookmark block' }).waitFor();
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Workspaces', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Workspaces' });
  await shouldSuppress(dialog.getByRole('heading', { name: 'Saved workspaces' }));
  const field = dialog.getByRole('textbox', { name: 'Workspace name' });
  await field.fill('Drafting');
  await field.click({ button: 'right' });
  await dialog.getByRole('menuitem', { name: 'Select all' }).click();
  assert.equal(await field.evaluate((input) => input.value.slice(input.selectionStart, input.selectionEnd)), 'Drafting');
  assert.equal(await menu.count(), 0);

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await field.dispatchEvent('contextmenu', { bubbles: true, cancelable: true });
  await dialog.getByRole('menuitem', { name: /^Cut\b/ }).click();
  assert.equal(await field.inputValue(), '');
  await field.dispatchEvent('contextmenu', { bubbles: true, cancelable: true });
  await dialog.getByRole('menuitem', { name: /^Paste\b/ }).click();
  await dialog.getByRole('button', { name: 'Save workspace' }).click();
  await page.getByRole('button', { name: 'Workspaces', exact: true }).click();
  await dialog.getByRole('button', { name: 'Delete workspace Drafting' }).waitFor();
}));

test('tab, search, and bookmark menus act on the selected item', { timeout: 60000 }, () => withApp(async (page) => {
  const menu = page.getByRole('menu', { name: 'Context menu' });
  const tab = page.locator('.note-tab[aria-selected="true"]');
  await tab.click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Pin tab', exact: true }).click();
  assert.equal(await tab.getAttribute('data-pinned'), '');

  await page.getByRole('tab', { name: 'Search', exact: true }).click();
  await page.getByRole('textbox', { name: 'Search project' }).fill('daily');
  const result = page.getByRole('list', { name: 'Search results' }).getByRole('button', { name: 'Daily notes.md', exact: true });
  await result.click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Bookmark file', exact: true }).click();

  await page.getByRole('tab', { name: 'Bookmarks', exact: true }).click();
  const bookmark = page.locator('.bookmark-open').filter({ hasText: 'Daily notes' });
  await bookmark.click({ button: 'right' });
  await menu.getByRole('menuitem', { name: 'Remove bookmark', exact: true }).click();
  await bookmark.waitFor({ state: 'detached' });
}));

test('sample notes and folders move by drag and persist across reloads', { timeout: 60000 }, () => withApp(async (page) => {
  const tree = page.getByRole('navigation', { name: 'Project files' });
  const row = (path) => tree.locator(`[data-tree-path="${path}"]`);
  const root = tree.getByRole('button', { name: 'Sample project', exact: true });
  await row('Start here.md').dragTo(row('Archive'));
  await row('Archive/Start here.md').waitFor();
  assert.equal(await row('Archive/Start here.md').getAttribute('aria-current'), 'page');

  await row('Writing').dragTo(row('Archive'));
  await row('Archive/Writing').waitFor();
  await row('Archive/Writing').click();
  await row('Archive/Writing/Paste to Markdown.md').dragTo(root);
  await row('Paste to Markdown.md').waitFor();
  const sample = await page.evaluate(() => JSON.parse(localStorage.getItem('lode.sample-project.v1')));
  assert.match(sample.find(({ id }) => id === 'Start here.md').markdown, /\[\[Paste to Markdown\|Paste to Markdown\]\]/u);
  assert.equal(await page.getByRole('dialog').count(), 0);

  await page.reload();
  await row('Archive/Start here.md').waitFor();
  assert.equal(await row('Archive/Start here.md').getAttribute('aria-current'), 'page');
  await row('Archive/Writing').waitFor();
  await row('Paste to Markdown.md').waitFor();
}));
