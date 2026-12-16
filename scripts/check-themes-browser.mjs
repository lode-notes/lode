import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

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
    const appearance = page.getByRole('button', { name: 'Appearance', exact: true });
    await appearance.click();
    const builtIn = page.getByRole('group', { name: 'Built-in themes' });
    assert.equal(await builtIn.getByRole('button', { name: 'Graphite', exact: true }).getAttribute('aria-pressed'), 'true');
    await expectValue('--paper', '#242522');
    assert.equal(await token('--accent'), '#c1d298');
    assert.match(await token('--lode-heading-font'), /Georgia, serif$/);
    const activeTab = page.locator('.note-tab[aria-selected="true"]').first();
    assert.equal(await activeTab.evaluate((el) => getComputedStyle(el).borderRadius), '5px 5px 0px 0px');
    const otherWindow = await context.newPage();
    await otherWindow.goto(server.resolvedUrls.local[0]);
    await otherWindow.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    await page.getByRole('button', { name: 'Light', exact: true }).click();
    await expectValue('--paper', '#faf9f5');
    await otherWindow.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    assert.equal(await token('--accent'), '#52663c');
    assert.equal(await builtIn.getByRole('button', { name: 'Paper', exact: true }).getAttribute('aria-pressed'), 'true');
    await page.getByRole('button', { name: 'Dark', exact: true }).click();
    await builtIn.getByRole('button', { name: 'Folio', exact: true }).click();
    await page.getByRole('button', { name: 'Apply Focus layout' }).waitFor();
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
    assert.equal(await page.getByLabel('Note text size').inputValue(), '15');
    await page.getByLabel('Note font', { exact: true }).fill('Times New Roman');
    await expectValue('--font-note', '"Times New Roman"');
    await page.getByRole('button', { name: 'Reset typography to theme defaults' }).click();
    await expectValue('--font-note', '');

    await page.getByRole('tab', { name: 'Colors' }).click();
    await accent.fill('#112233');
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
    await expectValue('--reading-size', '22px');
    assert.equal(await token('--accent'), '#112233');
    await page.locator('.cm-scroller').first().waitFor();
    assert.equal(await page.locator('.cm-scroller').first().evaluate((el) => getComputedStyle(el).lineHeight), '50.6px');
    await page.getByRole('tab', { name: 'Colors' }).click();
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
    await page.getByRole('button', { name: 'Restore bundled version' }).click();
    await expectValue('--reading-size', '15px');
    await page.getByRole('checkbox', { name: 'Test layer' }).uncheck();
    await expectValue('--accent', '#6beacb');

    await importTheme(packageFile('2.0.0', 'body { display: none; }'));
    await page.waitForFunction(() => getComputedStyle(document.body).display === 'none');
    await page.keyboard.press('Control+Shift+F12');
    await page.waitForFunction(() => getComputedStyle(document.body).display !== 'none');
    await page.reload();
    await appearance.waitFor();
    assert.equal(await token('--accent'), '#c1d298');
    assert.deepEqual(errors, []);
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
    await colors();
    assert.equal(await accent.inputValue(), '#99ccaa');
    await choice('Light').click();
    await expectPreset('terminal-light');
    await themes();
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
    await choice('Rosé Pine Dawn').click();
    assert.equal(await toolbarIsTranslucent(), true);
    await choice('Blueprint').click();
    await expectPreset('blueprint-light');
    assert.equal(await toolbarIsTranslucent(), false);
    await page.keyboard.press('Escape');
    await choice('Command palette').click();
    await page.locator('.palette-input-row input').fill('Switch to dark mode');
    await page.keyboard.press('Enter');
    await expectPreset('blueprint-dark');
  } finally { await browser?.close(); await server.close(); }
});
