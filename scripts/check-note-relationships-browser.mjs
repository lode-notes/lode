import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

test('installs bundled relationships and navigates the live hierarchy offline', { timeout: 90000 }, async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false } });
  await server.listen();
  let browser;
  try {
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const url = new URL(server.resolvedUrls.local[0]);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const setNote = (path, source) => localStorage.setItem(`lode.sample-notes.v1.${path}`, source);
      setNote('Start here.md', `---
up: ['[[Writing/Paste to Markdown]]', '[[Missing parent]]']
next: '[[Daily notes]]'
relationship.cites: '[[Writing/Paste to Markdown]]'
---
# Start here`);
      setNote('Writing/Wiki links.md', `---
up: '[[Start here]]'
down: '[[Start here]]'
---
# Wiki links`);
    });
    await page.goto(url.href);

    async function run(command) {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(`>${command}`);
      await page.getByRole('option', { name: new RegExp(`^${command}(?: |$)`) }).click();
    }

    const relationsTab = page.getByRole('tab', { name: 'Relations', exact: true });
    const panel = page.getByRole('tabpanel', { name: 'Relations', exact: true });
    const navigation = page.getByRole('navigation', { name: 'Note relationships' });
    const editor = page.getByRole('textbox', { name: 'Markdown editor' });
    await editor.waitFor();
    assert.equal(await navigation.count(), 0);
    await run('Manage plugins');
    await page.getByRole('button', { name: 'Install Note Relationships', exact: true }).click();
    await page.keyboard.press('Escape');
    await navigation.getByRole('list', { name: 'Ancestor trail' }).getByRole('button', { name: 'Paste to Markdown', exact: true }).waitFor();

    await run('Show note relationships');
    await relationsTab.waitFor();
    await panel.getByRole('region', { name: 'Parents' }).getByRole('button', { name: 'Wiki links', exact: true }).waitFor();
    await panel.getByRole('region', { name: 'Unresolved relationships' }).getByText('Missing parent', { exact: false }).waitFor();
    const children = panel.getByRole('region', { name: 'Children', exact: true });
    await children.getByRole('button', { name: 'Expand Wiki links', exact: true }).click();
    await children.getByText('Cycle', { exact: true }).waitFor();
    await children.getByRole('button', { name: 'Collapse Wiki links', exact: true }).click();
    await children.getByText('Cycle', { exact: true }).waitFor({ state: 'hidden' });

    await run('Switch to Read');
    await page.locator('[data-note-path="Start here.md"][data-note-view="read"]').waitFor();
    await navigation.getByRole('group', { name: 'Next' }).getByRole('button', { name: 'Daily notes' }).click();
    await page.getByRole('tab', { name: 'Daily notes', selected: true, exact: true }).waitFor();
    await navigation.getByRole('group', { name: 'Previous' }).getByRole('button', { name: 'Start here' }).click();
    await page.getByRole('tab', { name: 'Start here', selected: true, exact: true }).waitFor();
    await navigation.getByRole('list', { name: 'Ancestor trail' }).getByRole('button', { name: 'Paste to Markdown' }).click();
    await panel.getByRole('region', { name: 'Incoming · cites' }).getByRole('button', { name: 'Start here', exact: true }).click();
    await page.getByRole('tab', { name: 'Start here', selected: true, exact: true }).waitFor();

    await run('Switch to Source');
    const mod = await page.evaluate(() => /Mac/.test(navigator.platform) ? 'Meta' : 'Control');
    await editor.press(`${mod}+a`);
    await page.keyboard.insertText('---\nnext: "[[Writing/Wiki links]]"\n---\n# Start here');
    await navigation.getByRole('group', { name: 'Next' }).getByRole('button', { name: 'Wiki links', exact: true }).waitFor();
    await panel.getByRole('region', { name: 'Unresolved relationships' }).waitFor({ state: 'hidden' });

    await run('Manage plugins');
    await page.getByRole('button', { name: 'Uninstall Note Relationships', exact: true }).click();
    await page.keyboard.press('Escape');
    await relationsTab.waitFor({ state: 'hidden' });
    await navigation.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); await server.close(); }
});
