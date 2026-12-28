import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

test('editor gutter controls bring text beside line numbers and reset to the original spacing', { timeout: 90000 }, async () => {
  const server = await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    for (const view of ['source', 'live']) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
      await page.addInitScript((view) => {
        localStorage.setItem('lode.guided-tour.v1', 'seen');
        localStorage.setItem('lode.layout.v1', JSON.stringify({ view, lineNumbers: true, foldArrows: true }));
      }, view);
      await page.goto(server.resolvedUrls.local[0]);
      await page.locator('.source-editor .cm-lineNumbers').first().waitFor();
      const gap = () => page.locator('.source-editor').first().evaluate((editor) => {
        const content = editor.querySelector('.cm-content');
        const number = editor.querySelector('.cm-lineNumbers .cm-gutterElement');
        const range = document.createRange();
        range.selectNodeContents(number);
        return content.getBoundingClientRect().left + parseFloat(getComputedStyle(content).paddingLeft) - range.getBoundingClientRect().right;
      });
      const baseline = await gap();
      assert.ok(baseline > 10, `${view}: initial gap ${baseline}`);
      await page.getByRole('button', { name: 'Appearance', exact: true }).click();
      await page.getByRole('tab', { name: 'Style settings', exact: true }).click();
      await page.getByText('Note page', { exact: true }).click();
      const labels = ['Editor text inset', 'Line number end padding', 'Fold arrow gutter width'];
      for (const label of labels) {
        const input = page.getByLabel(label, { exact: true });
        assert.equal(await input.inputValue(), '');
        await input.fill('0');
        await input.press('Tab');
      }
      assert.ok(Math.abs(await gap()) < 1, `${view}: compact gap ${await gap()}`);
      for (const label of labels) await page.getByRole('button', { name: `Reset ${label}`, exact: true }).click();
      assert.ok(Math.abs(await gap() - baseline) < 1, `${view}: restored gap`);
      await page.close();
    }
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('community theme browser installs palettes and asks before downloading advanced releases', { timeout: 90000 }, async () => {
  const server = await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => localStorage.setItem('lode.guided-tour.v1', 'seen'));
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('textbox', { name: 'Markdown editor' }).waitFor();
    await page.evaluate(() => {
      const repository = 'lode-notes/community-themes';
      const palette = { id: 'test.palette', name: 'Test Palette', author: 'Test', description: 'A blue palette.', version: '1.0.0', tier: 'sanitized', repository, sha256: 'a'.repeat(64) };
      const advanced = { ...palette, id: 'test.interface', name: 'Test Interface', description: 'A full stylesheet.', tier: 'advanced', sha256: 'b'.repeat(64) };
      window.isTauri = true;
      window.themeRequests = [];
      window.__TAURI_INTERNALS__ = {
        async invoke(command, args) {
          if (command === 'style_catalog') return { themes: [palette, advanced], stale: false, repository };
          if (command === 'plugin:dialog|message') {
            window.themeRequests.push(['confirm', args.message]);
            return window.approveTheme ? 'Allow and download' : 'Cancel';
          }
          if (command !== 'style_download') return undefined;
          window.themeRequests.push(['download', args]);
          const { id, name, author, description, version } = args.tier === 'sanitized' ? palette : advanced;
          const css = args.tier === 'sanitized' ? ':root { --accent: #88bbcc; }' : 'button { border-radius: 0; }';
          return new TextEncoder().encode(JSON.stringify({ format: 1, manifest: { id, name, author, description, version, modes: ['dark', 'light'] }, css })).buffer;
        },
      };
    });

    await page.getByRole('button', { name: 'Appearance', exact: true }).click();
    await page.getByRole('tab', { name: 'Themes', exact: true }).click();
    await page.getByRole('button', { name: 'Browse community themes' }).click();
    const store = page.getByRole('region', { name: 'Community themes' });
    await store.getByRole('heading', { name: 'Test Palette' }).waitFor();
    await store.getByRole('searchbox').fill('missing');
    await store.getByText('No themes match your search.').waitFor();
    await store.getByRole('searchbox').clear();
    await store.getByRole('button', { name: 'Download theme' }).click();
    await store.getByRole('button', { name: 'Installed', exact: true }).waitFor();
    await store.getByRole('button', { name: 'Advanced' }).click();
    const download = store.getByRole('button', { name: 'Download theme' });
    await download.click();
    await page.waitForFunction(() => window.themeRequests.length === 2);
    assert.deepEqual(await page.evaluate(() => window.themeRequests.map(([type]) => type)), ['download', 'confirm']);
    await page.evaluate(() => { window.approveTheme = true; });
    await download.click();
    await store.getByRole('button', { name: 'Installed', exact: true }).waitFor();
    const requests = await page.evaluate(() => window.themeRequests);
    assert.match(requests[1][1], /test\.interface 1\.0\.0/);
    assert.equal(requests[3][1].tier, 'advanced');
    assert.equal(requests[3][1].sha256, 'b'.repeat(64));

    await store.getByRole('button', { name: 'Back to themes' }).click();
    const paletteCard = page.getByText('A blue palette.', { exact: false }).locator('..');
    await paletteCard.getByRole('button', { name: 'Use theme' }).click();
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() === '#88bbcc');
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('interface size scales toolbar icons and controls independently of note text', { timeout: 90000 }, async () => {
  const server = process.env.LODE_TEST_PRODUCTION
    ? await preview({ preview: { port: 0, strictPort: false } })
    : await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => localStorage.setItem('lode.guided-tour.v1', 'seen'));
    await page.goto(server.resolvedUrls.local[0]);
    const toggle = page.locator('#toggle-project-sidebar');
    const editor = page.locator('.live-editor .cm-scroller').first();
    const dimensions = async () => ({
      toolbarHeight: (await page.locator('.workspace-bar').boundingBox()).height,
      railWidth: (await page.getByRole('navigation', { name: 'Workspace tools' }).boundingBox()).width,
      buttonWidth: (await toggle.boundingBox()).width,
      iconWidth: (await toggle.locator('svg').boundingBox()).width,
      noteText: await editor.evaluate((el) => getComputedStyle(el).fontSize),
    });

    await editor.waitFor();
    const baseline = await dimensions();
    await page.getByRole('button', { name: 'Appearance', exact: true }).click();
    await page.getByRole('tab', { name: 'Typography' }).click();
    await page.getByRole('slider', { name: 'Interface size', exact: true }).fill('20');
    const larger = await dimensions();
    for (const key of ['toolbarHeight', 'railWidth', 'buttonWidth', 'iconWidth']) {
      assert.ok(Math.abs(larger[key] - baseline[key] * 20 / 14) < 1, key);
    }
    assert.equal(larger.noteText, baseline.noteText);

    await page.getByRole('slider', { name: 'Note text size', exact: true }).fill('22');
    assert.deepEqual(await dimensions(), { ...larger, noteText: '22px' });
    await page.reload();
    await editor.waitFor();
    assert.deepEqual(await dimensions(), { ...larger, noteText: '22px' });
  } finally { await browser?.close(); await server.close(); }
});

test('theme install, app/editor cascade, personal reset, upgrade, and keyboard recovery', { timeout: 90000 }, async () => {
  const server = process.env.LODE_TEST_PRODUCTION
    ? await preview({ preview: { port: 0, strictPort: false } })
    : await createServer({ server: { port: 0, strictPort: false } });
  if ('listen' in server) await server.listen();
  let browser;
  try {
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem('lode.guided-tour.v1', 'seen'));
    await page.goto(server.resolvedUrls.local[0]);
    const token = (name) => page.evaluate((key) => getComputedStyle(document.documentElement).getPropertyValue(key).trim(), name);
    const expectValue = (name, expected) => page.waitForFunction(([name, value]) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() === value, [name, expected]);
    const dividerColors = (target = page) => Promise.all([
      target.locator('.explorer').evaluate((el) => getComputedStyle(el).borderInlineEndColor),
      target.locator('.note-sidebar').evaluate((el) => getComputedStyle(el).borderInlineStartColor),
    ]);
    const hiddenDividers = ['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0)'];
    assert.deepEqual(await dividerColors(), hiddenDividers);
    const editor = page.getByRole('textbox', { name: 'Markdown editor' });
    await editor.waitFor();
    assert.equal(await page.locator('.cm-lineNumbers').count(), 0);
    const firstLine = editor.getByText('This is an editable sample project.', { exact: false });
    await firstLine.click();
    assert.equal(await editor.evaluate((el) => getComputedStyle(el).outlineStyle), 'none');
    await page.keyboard.press('End');
    await page.keyboard.type(' Test edit.');
    await editor.getByText('Test edit.', { exact: false }).waitFor();
    assert.equal(await editor.evaluate((el) => getComputedStyle(el).outlineStyle), 'none');
    assert.deepEqual(await dividerColors(), hiddenDividers);
    await page.keyboard.press('Control+z');
    const appearance = page.getByRole('button', { name: 'Appearance', exact: true });
    await appearance.click();
    const builtIn = page.getByRole('group', { name: 'Built-in themes' });
    assert.equal(await builtIn.getByRole('button', { name: 'Graphite', exact: true }).getAttribute('aria-pressed'), 'true');
    await expectValue('--paper', '#1e1e1e');
    assert.equal(await token('--accent'), '#66b58a');
    assert.equal(await token('--sidebar'), '#252525');
    assert.equal(await token('--link'), '#90c7a7');
    assert.equal(await token('--editor-caret'), '#dedede');
    assert.equal(await token('--font-ui'), 'system-ui');
    assert.equal(await token('--lode-heading-font'), 'system-ui, sans-serif');
    const activeTab = page.locator('.note-tab[aria-selected="true"]').first();
    assert.equal(await activeTab.evaluate((el) => getComputedStyle(el).borderRadius), '6px');
    const otherWindow = await context.newPage();
    await otherWindow.goto(server.resolvedUrls.local[0]);
    await otherWindow.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.getByRole('button', { name: 'Light', exact: true }).click();
    await expectValue('--paper', '#faf9f5');
    await otherWindow.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    assert.equal(await token('--accent'), '#52663c');
    assert.equal(await builtIn.getByRole('button', { name: 'Paper', exact: true }).getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await builtIn.getByRole('button', { name: 'Lode Green', exact: true }).click();
    await expectValue('--paper', '#202820');
    assert.equal(await token('--accent'), '#c1d298');
    assert.match(await token('--lode-heading-font'), /Georgia, serif$/);
    assert.equal(await activeTab.evaluate((el) => getComputedStyle(el).borderRadius), '10px 10px 3px 3px');
    await page.getByRole('button', { name: 'Apply Field notes layout', exact: true }).click();
    assert.equal(await page.getByRole('tab', { name: 'Tags', exact: true }).getAttribute('aria-selected'), 'true');
    assert.equal(await page.locator('#dock-details').count(), 0);
    await page.getByRole('tab', { name: 'Style settings' }).click();
    await page.getByText('Note page', { exact: true }).click();
    const pageTint = page.getByRole('spinbutton', { name: 'Lode Green page tint' });
    await pageTint.fill('18');
    await pageTint.press('Tab');
    await expectValue('--style-workspace-lode-green-page-tint', '18%');
    await page.getByRole('button', { name: 'Use theme defaults', exact: true }).click();
    await page.getByRole('tab', { name: 'Themes' }).click();
    await page.getByRole('button', { name: 'Default layout', exact: true }).click();
    const folio = builtIn.getByRole('button', { name: 'Folio', exact: true });
    const writingLayout = page.getByRole('button', { name: 'Apply Manuscript layout', exact: true });
    const defaultLayout = page.getByRole('button', { name: 'Default layout', exact: true });
    const sidebars = page.locator('#dock-explorer, #dock-details');
    const toolRail = page.locator('[data-lode-part="tool-rail"]');
    const railSettings = toolRail.locator('[data-tour="settings"]');
    await folio.click();
    assert.equal(await sidebars.count(), 2);
    await writingLayout.click();
    assert.equal(await sidebars.count(), 1);
    assert.equal(await page.locator('#dock-explorer').count(), 1);
    assert.equal(await toolRail.count(), 0);
    assert.equal(await page.locator('.workspace').evaluate((el) => getComputedStyle(el).getPropertyValue('--workspace-editor-width').trim()), '620px');
    await defaultLayout.click();
    assert.equal(await sidebars.count(), 2);
    assert.equal(await railSettings.isVisible(), true);
    assert.equal(await folio.getAttribute('aria-pressed'), 'true');
    await writingLayout.click();
    await builtIn.getByRole('button', { name: 'Graphite', exact: true }).click();
    assert.equal(await sidebars.count(), 1);
    assert.equal(await toolRail.count(), 0);
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('left tool bar');
    await page.getByRole('option', { name: /Customize layout/ }).click();
    const leftToolBar = page.getByLabel('Left tool bar', { exact: true });
    assert.equal(await leftToolBar.inputValue(), 'hidden');
    await leftToolBar.selectOption({ label: 'Show' });
    assert.equal(await railSettings.isVisible(), true);
    assert.equal(await sidebars.count(), 1);
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await appearance.click();
    await defaultLayout.click();
    assert.equal(await sidebars.count(), 2);
    await folio.click();
    await page.getByRole('tab', { name: 'Style settings' }).click();
    await page.getByText('Note typography', { exact: true }).click();
    const manuscriptTitle = page.locator('.editor-pane .note-title').first();
    const titleFace = await manuscriptTitle.evaluate((el) => getComputedStyle(el).fontFamily);
    assert.match(titleFace, /monospace/);
    await page.getByLabel('Folio title face', { exact: true }).selectOption({ label: 'Serif' });
    assert.notEqual(await manuscriptTitle.evaluate((el) => getComputedStyle(el).fontFamily), titleFace);
    await page.getByText('Note page', { exact: true }).click();
    const notePane = page.locator('[data-lode-part="editor-pane"]').first();
    assert.notEqual(await notePane.evaluate((el) => getComputedStyle(el).boxShadow), 'none');
    await page.getByLabel('Page finish', { exact: true }).selectOption('none');
    assert.equal(await notePane.evaluate((el) => getComputedStyle(el).boxShadow), 'none');
    const blur = page.getByLabel('Page shadow blur', { exact: true });
    await blur.fill('38');
    await blur.press('Tab');
    await expectValue('--style-workspace-shadow-blur', '38px');
    await page.getByRole('button', { name: 'Use theme defaults', exact: true }).click();
    assert.notEqual(await notePane.evaluate((el) => getComputedStyle(el).boxShadow), 'none');
    await page.getByRole('tab', { name: 'Themes' }).click();
    await builtIn.getByRole('button', { name: 'Switchyard', exact: true }).click();
    await expectValue('--accent', '#6beacb');
    assert.equal(await page.locator('[data-lode-part="tree-row"]').first().evaluate((el) => getComputedStyle(el).borderRadius), '0px');
    await page.getByRole('tab', { name: 'Colors' }).click();
    const accent = page.getByLabel('Accent', { exact: true });
    assert.equal(await accent.inputValue(), '#6beacb');
    await accent.fill('#112233');
    await expectValue('--accent', '#112233');
    await page.getByRole('button', { name: 'Reset colors to theme defaults' }).click();
    await expectValue('--accent', '#6beacb');
    await page.getByRole('tab', { name: 'Typography' }).click();
    const dividers = page.getByRole('checkbox', { name: 'Show editor side dividers' });
    assert.equal(await dividers.isChecked(), false);
    await dividers.check();
    const visibleDividers = await dividerColors();
    for (const color of visibleDividers) assert.notEqual(color, hiddenDividers[0]);
    await otherWindow.reload();
    assert.deepEqual(await dividerColors(otherWindow), visibleDividers);
    await dividers.uncheck();
    assert.deepEqual(await dividerColors(), hiddenDividers);
    assert.equal(await page.getByLabel('Note text size').inputValue(), '15');
    const noteFont = page.getByLabel('Note font', { exact: true });
    assert.deepEqual((await noteFont.locator('option').allTextContents()).slice(0, 2), ['System UI', 'Calibri']);
    assert.equal(await noteFont.inputValue(), '');
    await noteFont.selectOption({ label: 'System UI' });
    await expectValue('--font-note', 'system-ui');
    await noteFont.selectOption({ label: 'Calibri' });
    await expectValue('--font-note', 'Calibri, system-ui');
    await noteFont.selectOption({ label: 'Custom font…' });
    await page.getByLabel('Custom note font', { exact: true }).fill('Times New Roman');
    await expectValue('--font-note', '"Times New Roman"');
    await page.getByRole('button', { name: 'Reset typography to theme defaults' }).click();
    await expectValue('--font-note', '');

    await page.getByRole('tab', { name: 'Themes' }).click();
    const packageFile = (version, css) => ({ name: 'switchyard.lode-theme', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 1,
      manifest: { id: 'lode.switchyard', name: 'Switchyard', author: 'Lode', description: 'Test upgrade', version, modes: ['dark', 'light'] }, css,
    })) });
    const importTheme = async (file) => {
      const choose = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Install from file' }).click();
      await (await choose).setFiles(file);
    };
    await importTheme(packageFile('1.1.0', ':root { --accent: #225566; --reading-size: 22px; } .cm-scroller { line-height: 2.3; }'));
    const installed = page.getByRole('group', { name: 'Installed CSS themes' });
    await installed.getByRole('button', { name: 'Use theme', exact: true }).click();
    await expectValue('--reading-size', '22px');
    assert.equal(await token('--accent'), '#225566');
    await page.locator('.cm-scroller').first().waitFor();
    assert.equal(await page.locator('.cm-scroller').first().evaluate((el) => getComputedStyle(el).lineHeight), '50.6px');
    await page.getByRole('tab', { name: 'Colors' }).click();
    await accent.fill('#112233');
    await expectValue('--accent', '#112233');
    await page.getByRole('button', { name: 'Reset colors to theme defaults' }).click();
    await expectValue('--accent', '#225566');
    await page.getByRole('tab', { name: 'Themes' }).click();

    await page.getByRole('button', { name: 'New snippet' }).click();
    await page.getByLabel('Snippet name').fill('Test layer');
    await page.getByLabel('CSS', { exact: true }).fill(':root { --accent: #336699; }');
    await page.getByRole('button', { name: 'Save snippet' }).click();
    await page.getByRole('checkbox', { name: 'Test layer' }).check();
    await expectValue('--accent', '#336699');
    await otherWindow.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() === '#336699');
    await otherWindow.close();
    await page.getByRole('tab', { name: 'Style settings' }).click();
    await page.getByRole('tabpanel', { name: 'Style settings' }).getByText('Text and accents', { exact: true }).click();
    const sharedAccent = page.getByRole('textbox', { name: 'Accent color', exact: true });
    await sharedAccent.fill('#558866');
    await sharedAccent.press('Tab');
    await expectValue('--accent', '#558866');
    await page.getByRole('button', { name: 'Reset Accent color', exact: true }).click();
    await expectValue('--accent', '#336699');
    await page.getByRole('tab', { name: 'Themes' }).click();
    await installed.getByRole('button', { name: 'Remove', exact: true }).click();
    await expectValue('--reading-size', '15px');
    await page.getByRole('checkbox', { name: 'Test layer' }).uncheck();
    await expectValue('--accent', '#6beacb');

    await builtIn.getByRole('button', { name: 'Graphite', exact: true }).click();
    await importTheme(packageFile('2.0.0', 'body { display: none; }'));
    await installed.getByRole('button', { name: 'Use theme', exact: true }).click();
    await page.waitForFunction(() => getComputedStyle(document.body).display === 'none');
    await page.keyboard.press('Control+Shift+F12');
    await page.waitForFunction(() => getComputedStyle(document.body).display !== 'none');
    await page.reload();
    await appearance.waitFor();
    assert.equal(await token('--accent'), '#66b58a');
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); await server.close(); }
});

test('snippet style settings apply by mode, persist, and round-trip presets', { timeout: 90000 }, async () => {
  const server = process.env.LODE_TEST_PRODUCTION
    ? await preview({ preview: { port: 0, strictPort: false } })
    : await createServer({ server: { port: 0, strictPort: false } });
  if ('listen' in server) await server.listen();
  let browser;
  try {
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ acceptDownloads: true });
    await page.addInitScript(() => localStorage.setItem('lode.guided-tour.v1', 'seen'));
    await page.goto(server.resolvedUrls.local[0]);
    const appearance = page.getByRole('button', { name: 'Appearance', exact: true });
    const chooseStyleSettings = () => page.getByRole('tab', { name: 'Style settings' }).click();
    const button = (name) => page.getByRole('button', { name, exact: true });
    const expectColor = (color) => page.waitForFunction((expected) =>
      getComputedStyle(document.documentElement).getPropertyValue('--style-test-tint').trim() === expected, color);
    await appearance.click();
    await button('New snippet').click();
    await page.getByLabel('Snippet name').fill('Abandoned draft');
    await button('Back to snippets').click();
    await button('New snippet').and(page.locator(':focus')).waitFor();
    await button('New snippet').click();
    assert.equal(await page.getByLabel('Snippet name').inputValue(), '');
    await page.getByLabel('Snippet name').fill('Adjustable tint');
    await page.getByLabel('CSS', { exact: true }).fill(`/* @lode-settings
      { "title": "Note colors", "settings": [
        { "type": "color", "id": "tint", "label": "Tint", "property": "--style-test-tint", "default": { "dark": "#112233", "light": "#bbaacc" } },
        { "type": "toggle", "id": "mark", "label": "Show marker", "flag": "test-show-marker", "default": false }
      ] }
      */
      :root[data-theme] { --style-test-tint: #ff0000; }
      :root[data-lode-style~='test-show-marker'] { --style-test-marker: on; }`);
    await button('Save snippet').click();
    const enabled = page.getByRole('checkbox', { name: 'Adjustable tint' });
    await enabled.check();
    await expectColor('#112233');
    await chooseStyleSettings();
    const tint = page.getByLabel('Tint', { exact: true });
    const changeTint = async (color) => { await tint.fill(color); await tint.press('Tab'); await expectColor(color); };
    await changeTint('#22334480');
    await page.getByLabel('Show marker', { exact: true }).check();
    await page.waitForFunction(() => document.documentElement.dataset.lodeStyle === 'test-show-marker');
    await button('Light').click();
    await expectColor('#bbaacc');
    await changeTint('#556677');

    const downloadEvent = page.waitForEvent('download');
    await button('Export preset').click();
    const download = await downloadEvent;
    const contents = [];
    for await (const chunk of await download.createReadStream()) contents.push(chunk);
    await button('Reset all').click();
    await expectColor('#bbaacc');
    await page.waitForFunction(() => !document.documentElement.dataset.lodeStyle);
    const chooser = page.waitForEvent('filechooser');
    await button('Import preset').click();
    await (await chooser).setFiles({ name: 'lode-style-preset.json', mimeType: 'application/json', buffer: Buffer.concat(contents) });
    await expectColor('#556677');
    await button('Dark').click();
    await expectColor('#22334480');
    await page.reload();
    await expectColor('#22334480');
    await appearance.click();
    await enabled.uncheck();
    await expectColor('');
    await page.waitForFunction(() => !document.documentElement.dataset.lodeStyle);
    await enabled.check();
    await expectColor('#22334480');
    await chooseStyleSettings();
    await button('Reset Tint').click();
    await expectColor('#112233');
    await button('Light').click();
    await expectColor('#556677');
    await page.keyboard.press('Control+Shift+F12');
    await expectColor('');
  } finally { await browser?.close(); await server.close(); }
});

test('shared styles migrate bundled options and keep named presets across themes and restarts', { timeout: 90000 }, async () => {
  const server = await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage();
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      if (!localStorage.getItem('lode.appearance.v1')) localStorage.setItem('lode.appearance.v1', JSON.stringify({
        styles: { dark: 'lode.switchyard' }, styleSettings: { 'theme:lode.switchyard': { 'file-marker-width': 4 } },
        styleColors: { 'lode.switchyard': { dark: { accent: '#66ccbb' } } },
      }));
    });
    await page.goto(server.resolvedUrls.local[0]);
    const button = (name) => page.getByRole('button', { name, exact: true });
    const tab = (name) => page.getByRole('tab', { name, exact: true });
    const token = (name, value) => page.waitForFunction(([key, expected]) =>
      getComputedStyle(document.documentElement).getPropertyValue(key).trim() === expected, [name, value]);
    const number = async (label, value) => {
      const input = page.getByRole('spinbutton', { name: label, exact: true });
      await input.fill(value);
      await input.press('Tab');
    };
    const color = async (value) => {
      const input = page.getByRole('textbox', { name: 'Accent color', exact: true });
      await input.fill(value);
      await input.press('Tab');
    };
    const save = async (name) => {
      await page.getByRole('textbox', { name: 'Preset name', exact: true }).fill(name);
      await button('Save new preset').click();
    };
    const select = (name) => page.getByRole('combobox', { name: 'Saved preset', exact: true }).selectOption({ label: name });
    await page.waitForFunction(() => document.documentElement.dataset.lodePreset === 'switchyard-dark');
    await token('--accent', '#66ccbb');
    await token('--style-workspace-file-marker-width', '4px');

    await button('Appearance').click();
    await tab('Themes').click();
    await button('Apply Workbench layout').click();
    const source = page.locator('.note-panes[data-note-view="source"]');
    const numbers = source.locator('.cm-lineNumbers');
    await source.locator('.cm-content').waitFor();
    assert.equal(await numbers.count(), 0);
    await tab('Typography').click();
    const showNumbers = page.getByRole('checkbox', { name: 'Show line numbers', exact: true });
    assert.equal(await showNumbers.isChecked(), false);
    await showNumbers.check();
    await numbers.waitFor();
    await tab('Style settings').click();
    await page.getByText('Shadows and motion', { exact: true }).click();
    await number('Switchyard scanline strength', '0');
    await token('--style-workspace-switchyard-scanline-strength', '0%');
    await page.getByText('Note typography', { exact: true }).click();
    await number('Note text size', '21');
    await page.getByRole('tabpanel', { name: 'Style settings' }).getByText('Text and accents', { exact: true }).click();
    await color('#22aa66');
    await save('Large and green');
    await number('Note text size', '14');
    await color('#336699');
    await save('Compact and blue');
    await token('--reading-size', '14px');

    await tab('Themes').click();
    await button('Folio').click();
    await button('Light').click();
    await token('--paper', '#f8f0df');
    await token('--accent', '#336699');
    await page.reload();
    await token('--reading-size', '14px');
    await numbers.waitFor();
    await button('Appearance').click();
    await tab('Style settings').click();
    await select('Large and green');
    await button('Apply preset').click();
    await token('--reading-size', '21px');
    await token('--accent', '#22aa66');
    await button('Use theme defaults').click();
    await token('--reading-size', '19px');
    await token('--accent', '#8e442d');
    await select('Compact and blue');
    await button('Delete preset').click();
    assert.equal(await page.getByRole('option', { name: 'Compact and blue' }).count(), 0);
    await tab('Typography').click();
    await showNumbers.uncheck();
    await numbers.waitFor({ state: 'detached' });
  } finally { await browser?.close(); await server.close(); }
});

test('built-in families follow color mode and preserve independent edits from older preferences', { timeout: 90000 }, async () => {
  const server = process.env.LODE_TEST_PRODUCTION
    ? await preview({ preview: { port: 0, strictPort: false } })
    : await createServer({ server: { port: 0, strictPort: false } });
  if ('listen' in server) await server.listen();
  let browser;
  try {
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      if (!localStorage.getItem('lode.appearance.v1')) localStorage.setItem('lode.appearance.v1', JSON.stringify({
        mode: 'dark', presets: { dark: 'oled-black', light: 'solarized-light' }, presetColors: {
          'oled-black': { accent: '#99ccaa' }, 'solarized-light': { accent: '#245578' },
        },
      }));
    });
    await page.goto(server.resolvedUrls.local[0]);
    const appearance = page.getByRole('button', { name: 'Appearance', exact: true });
    const choice = (name) => page.getByRole('button', { name, exact: true });
    const accent = page.getByLabel('Accent', { exact: true });
    const expectPreset = (preset) => page.waitForFunction((id) => document.documentElement.dataset.lodePreset === id, preset);
    await appearance.click();
    await expectPreset('oled-black');
    const colors = () => page.getByRole('tab', { name: 'Colors' }).click();
    const themes = () => page.getByRole('tab', { name: 'Themes' }).click();
    const styles = () => page.getByRole('tab', { name: 'Style settings' }).click();
    await colors();
    assert.equal(await accent.inputValue(), '#99ccaa');
    await choice('Light').click();
    await expectPreset('terminal-light');
    await themes();
    assert.equal(await page.locator('html').evaluate((el) => getComputedStyle(el).getPropertyValue('--lode-menu-shadow').trim()), 'none');
    await choice('Apply Terminal layout').click();
    await page.locator('[data-note-view="source"]').first().waitFor();
    assert.equal(await page.locator('#dock-explorer, #dock-details').count(), 1);
    assert.equal(await choice('Terminal Light').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.note-tab').first().evaluate((el) => getComputedStyle(el).borderRadius), '0px');
    await colors();
    await accent.fill('#336633');
    await choice('Dark').click();
    await expectPreset('oled-black');
    assert.equal(await accent.inputValue(), '#99ccaa');
    await page.reload();
    await appearance.click();
    await choice('Light').click();
    await expectPreset('terminal-light');
    await colors();
    assert.equal(await accent.inputValue(), '#336633');
    await themes();
    await choice('Solarized Light').click();
    const toolbar = page.locator('.workspace-bar');
    const toolbarIsTranslucent = () => toolbar.evaluate((el) => {
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      context.fillStyle = getComputedStyle(el).backgroundColor;
      context.fillRect(0, 0, 1, 1);
      return context.getImageData(0, 0, 1, 1).data[3] < 255;
    });
    assert.equal(await toolbarIsTranslucent(), true);
    await colors();
    assert.equal(await accent.inputValue(), '#245578');
    await themes();
    await choice('Dark').click();
    await expectPreset('solarized-dark');
    assert.equal(await toolbarIsTranslucent(), false);
    const explorer = page.locator('#dock-explorer');
    const sidebarBackground = await explorer.evaluate((el) => getComputedStyle(el).backgroundColor);
    await styles();
    await page.getByText('Workspace and tabs', { exact: true }).click();
    const sidebarContrast = page.getByRole('spinbutton', { name: 'Solarized Dark sidebar contrast' });
    await sidebarContrast.fill('0');
    await sidebarContrast.press('Tab');
    assert.notEqual(await explorer.evaluate((el) => getComputedStyle(el).backgroundColor), sidebarBackground);
    await themes();
    await choice('Light').click();
    await choice('Rosé Pine Dawn').click();
    await expectPreset('rose-pine-dawn');
    assert.equal(await toolbarIsTranslucent(), true);
    const workspace = page.locator('.workspace');
    const blushBackground = await workspace.evaluate((el) => getComputedStyle(el).backgroundImage);
    assert.match(blushBackground, /radial-gradient/);
    const frameAnimation = () => workspace.evaluate((el) => getComputedStyle(el, '::before').animationName);
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    assert.equal(await frameAnimation(), 'rose-pine-drift');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.equal(await frameAnimation(), 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.evaluate(() => document.documentElement.setAttribute('data-no-animations', ''));
    assert.equal(await frameAnimation(), 'none');
    await page.evaluate(() => document.documentElement.removeAttribute('data-no-animations'));
    await styles();
    await page.getByText('Shadows and motion', { exact: true }).click();
    const blush = page.getByRole('spinbutton', { name: 'Rosé Pine blush' });
    await blush.fill('0');
    await blush.press('Tab');
    assert.notEqual(await workspace.evaluate((el) => getComputedStyle(el).backgroundImage), blushBackground);
    await themes();
    await choice('Blueprint').click();
    await expectPreset('blueprint-light');
    assert.equal(await toolbarIsTranslucent(), false);
    assert.equal(await toolbar.evaluate((el) => getComputedStyle(el).backgroundSize), '14px 14px');
    await choice('Apply Drafting layout').click();
    await page.locator('[data-note-view="split"]').waitFor();
    assert.equal(await page.locator('#dock-explorer').count(), 1);
    assert.equal(await page.locator('#dock-details').count(), 0);
    await styles();
    await page.getByText('Workspace and tabs', { exact: true }).click();
    const grid = page.getByRole('spinbutton', { name: 'Blueprint grid spacing' });
    await grid.fill('0');
    await grid.press('Tab');
    assert.equal(await toolbar.evaluate((el) => getComputedStyle(el).backgroundSize), '0px 0px');
    await themes();
    await choice('Newsprint').click();
    await expectPreset('newsprint-light');
    await choice('Apply Read layout').click();
    const lead = page.locator('[data-note-view="read"] .reading-content > .markdown-body > p').first();
    await lead.waitFor();
    assert.equal(await page.locator('#dock-explorer').count(), 0);
    assert.equal(await page.locator('#dock-details').count(), 1);
    await styles();
    await page.getByText('Note typography', { exact: true }).click();
    const leadScale = page.getByRole('spinbutton', { name: 'Newsprint lead paragraph scale' });
    await leadScale.fill('1.25');
    await leadScale.press('Tab');
    assert.equal(await lead.evaluate((el) => getComputedStyle(el).fontSize), '22.5px');
    await themes();
    await choice('Blueprint').click();
    await page.keyboard.press('Escape');
    await choice('Command palette').click();
    await page.locator('.palette-input-row input').fill('Switch to dark mode');
    await page.keyboard.press('Enter');
    await expectPreset('blueprint-dark');
    await appearance.click();
    await themes();
    await choice('Nocturne').click();
    await expectPreset('nocturne-dark');
    assert.match(await toolbar.evaluate((el) => getComputedStyle(el).backgroundImage), /radial-gradient/);
    await choice('Apply Focus layout').click();
    assert.equal(await page.locator('#dock-explorer, #dock-details').count(), 0);
    await styles();
    await page.getByText('Shadows and motion', { exact: true }).click();
    const glow = page.getByRole('spinbutton', { name: 'Nocturne glow' });
    await glow.fill('0');
    await glow.press('Tab');
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--style-workspace-nocturne-glow').trim() === '0%');
    await themes();
    await choice('Nord').click();
    await expectPreset('nord');
    assert.equal(await toolbar.evaluate((el) => getComputedStyle(el).backgroundImage), 'none');
    await choice('Default layout').click();
    assert.equal(await page.locator('#dock-explorer, #dock-details').count(), 2);
    await styles();
    await page.getByText('Workspace and tabs', { exact: true }).click();
    const divider = page.getByRole('spinbutton', { name: 'Nord divider contrast' });
    await divider.fill('0');
    await divider.press('Tab');
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--style-workspace-nord-divider-strength').trim() === '0%');
    await themes();
    await choice('Dracula').click();
    await expectPreset('dracula');
    assert.match(await toolbar.evaluate((el) => getComputedStyle(el).backgroundImage), /linear-gradient/);
    await choice('Apply Focus layout').click();
    assert.equal(await page.locator('#dock-explorer, #dock-details').count(), 0);
    await styles();
    await page.getByText('Shadows and motion', { exact: true }).click();
    const shadow = page.getByRole('spinbutton', { name: 'Dracula shadow strength' });
    await shadow.fill('35');
    await shadow.press('Tab');
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--style-workspace-dracula-shadow-strength').trim() === '35%');
    await themes();
    await choice('Tokyo Night Storm').click();
    await expectPreset('tokyo-night');
    await choice('Apply Stacked layout').click();
    await page.locator('.note-panes.split.stacked').waitFor();
    const neonBackground = await toolbar.evaluate((el) => getComputedStyle(el).backgroundImage);
    assert.match(neonBackground, /linear-gradient/);
    await styles();
    await page.getByText('Shadows and motion', { exact: true }).click();
    const neon = page.getByRole('spinbutton', { name: 'Tokyo Night neon strength' });
    await neon.fill('0');
    await neon.press('Tab');
    assert.notEqual(await toolbar.evaluate((el) => getComputedStyle(el).backgroundImage), neonBackground);
    await themes();
    await choice('Catppuccin Mocha').click();
    await expectPreset('catppuccin-mocha');
    await choice('Apply Writing layout').click();
    assert.equal(await page.locator('#dock-explorer, #dock-details').count(), 1);
    const notePane = page.locator('.note-panes[data-note-view="live"] > .editor-pane');
    await notePane.waitFor();
    const noteBackground = await notePane.evaluate((el) => getComputedStyle(el).backgroundColor);
    await styles();
    await page.getByText('Note page', { exact: true }).click();
    const warmth = page.getByRole('spinbutton', { name: 'Catppuccin page warmth' });
    await warmth.fill('45');
    await warmth.press('Tab');
    assert.notEqual(await notePane.evaluate((el) => getComputedStyle(el).backgroundColor), noteBackground);
    await themes();
    await choice('Light').click();
    await expectPreset('catppuccin-latte');
    assert.equal(await page.locator('#dock-explorer, #dock-details').count(), 1);
    await choice('Gruvbox Light').click();
    await expectPreset('gruvbox-light');
    await styles();
    await page.getByText('Shadows and motion', { exact: true }).click();
    const offset = page.getByRole('spinbutton', { name: 'Gruvbox shadow offset' });
    await offset.fill('6');
    await offset.press('Tab');
    await page.waitForFunction(() => getComputedStyle(document.documentElement).getPropertyValue('--style-workspace-gruvbox-shadow-offset').trim() === '6px');
    await themes();
    const builtInThemes = page.getByRole('group', { name: 'Built-in themes' });
    assert.equal(await builtInThemes.getByRole('button', { name: /Cloud Blue|Mint Green/ }).count(), 0);
    await choice('Strawberry Milk').click();
    await expectPreset('strawberry-milk-light');
    const dottedBackground = await toolbar.evaluate((el) => getComputedStyle(el).backgroundImage);
    assert.match(dottedBackground, /radial-gradient/);
    await styles();
    await page.getByText('Shadows and motion', { exact: true }).click();
    const dots = page.getByRole('spinbutton', { name: 'Strawberry Milk dot intensity' });
    await dots.fill('0');
    await dots.press('Tab');
    assert.notEqual(await toolbar.evaluate((el) => getComputedStyle(el).backgroundImage), dottedBackground);
    await themes();
    await choice('Dark').click();
    await expectPreset('strawberry-milk-dark');
  } finally { await browser?.close(); await server.close(); }
});
