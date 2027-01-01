import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

test('project icons inherit, appear on note surfaces, and remember local overrides', { timeout: 60_000 }, async () => {
  const production = process.env.LODE_TEST_PRODUCTION;
  const server = production ? await preview({ preview: { port: 0 } })
    : await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER
      ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 850 } });
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Writing/Wiki links.md', '---\nicon: "🧭"\ntags: [research]\n---\n\nA note.');
      localStorage.setItem('lode.sample-notes.v1.Writing/Paste to Markdown.md', 'A reference. #research/sources');
    });
    await page.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded', timeout: 30_000 });
    async function chooseCommand(name) {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('button', { name: 'Commands', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click();
    }
    const writing = page.locator('[data-tree-path="Writing"]').first();
    const wiki = page.locator('[data-tree-path="Writing/Wiki links.md"]');
    const paste = page.locator('[data-tree-path="Writing/Paste to Markdown.md"]');
    const dialog = page.getByRole('dialog', { name: 'Customize file icon' });
    async function openIcon(target) {
      await target.click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Customize icon' }).click();
      await dialog.waitFor();
    }
    await openIcon(writing);
    await dialog.getByLabel('Icon name or emoji').fill('📚');
    await dialog.getByRole('checkbox', { name: 'Use as the default for items inside this folder' }).check();
    await dialog.getByRole('button', { name: 'Save icon' }).click();

    if (!await paste.isVisible()) await writing.click();
    assert.equal(await paste.locator('.project-icon').textContent(), '📚');
    await page.getByRole('tab', { name: 'Tags', exact: true }).click();
    await page.locator('#panel-tags .tag-branch-label[aria-label^="#research,"]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Customize icon for tagged notes' }).click();
    await dialog.getByLabel('Icon name or emoji').fill('🔬');
    await dialog.getByRole('button', { name: 'Save icon' }).click();
    await page.getByRole('tab', { name: 'Files', exact: true }).click();
    assert.equal(await paste.locator('.project-icon').textContent(), '🔬');
    await paste.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Hide note', exact: true }).click();
    await paste.waitFor({ state: 'detached' });
    await page.getByRole('tab', { name: 'Search', exact: true }).click();
    await page.getByRole('textbox', { name: 'Search project', exact: true }).fill('file:"Paste to Markdown.md"');
    await page.getByRole('list', { name: 'Search results' }).getByRole('button', { name: 'Paste to Markdown.md Writing' }).waitFor();
    await page.getByRole('tab', { name: 'Files', exact: true }).click();
    assert.equal(await wiki.locator('.project-icon').textContent(), '🧭');
    await wiki.click();
    const tab = page.getByRole('tab', { name: 'Wiki links', exact: true });
    const title = page.locator('.note-title:visible .project-icon').first();
    assert.equal(await tab.locator('.project-icon').textContent(), '🧭');
    assert.equal(await title.textContent(), '🧭');

    await openIcon(tab);
    await dialog.getByRole('button', { name: 'Star', exact: true }).click();
    await dialog.getByRole('checkbox', { name: 'Custom color' }).check();
    await dialog.getByLabel('Icon color', { exact: true }).fill('#116655');
    await dialog.getByRole('button', { name: 'Save icon' }).click();
    await title.locator('svg').waitFor();
    assert.equal(await title.evaluate((element) => element.style.color), 'rgb(17, 102, 85)');
    await chooseCommand('Switch to Read');
    await page.locator('.reading-pane .note-title .project-icon svg').waitFor();

    await page.reload();
    if (!await wiki.isVisible()) await writing.click();
    await wiki.locator('.project-icon svg').waitFor();
    assert.equal(await paste.count(), 0);
    await page.getByRole('button', { name: 'Show hidden items' }).click();
    assert.equal(await paste.locator('.project-icon').textContent(), '🔬');
    await paste.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Unhide note', exact: true }).click();
    await openIcon(wiki);
    await dialog.getByRole('button', { name: 'Remove assignment' }).click();
    assert.equal(await wiki.locator('.project-icon').textContent(), '🧭');
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    if ('close' in server) await server.close();
    else await new Promise((resolve, reject) => server.httpServer.close((error) => error ? reject(error) : resolve()));
  }
});
