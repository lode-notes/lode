import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

test('Visual Workspace inherits the old graph install and owns both graphs and the property board', { timeout: 90000 }, async () => {
  const server = await createServer({ server: { port: 0 } });
  await server.listen();
  let browser;
  try {
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      if (localStorage.getItem('fixture.visual-workspace')) return;
      localStorage.setItem('fixture.visual-workspace', 'seeded');
      localStorage.setItem('lode.plugin.graph-exploration.v1', 'installed');
      localStorage.setItem('lode.graph-colors.v1.null', JSON.stringify([{ query: 'tag:#project', color: '#5989d8' }]));
      localStorage.setItem('lode.sample-notes.v1.Start here.md', '---\nstatus: In progress\ntags: [project]\n---\n# Start here\n\n[[Daily notes]]\n');
    });
    await page.goto(server.resolvedUrls.local[0]);

    const search = async (name) => {
      await page.keyboard.press('Control+Shift+P');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      return page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) });
    };
    const run = async (name) => (await search(name)).click();
    const close = () => page.keyboard.press('Escape');
    const graph = page.getByRole('dialog', { name: 'Note graph', exact: true });
    const board = page.getByRole('dialog', { name: 'Note property board', exact: true });

    await run('Manage plugins');
    await page.getByRole('button', { name: 'Uninstall Visual Workspace', exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: 'Graph Exploration', exact: true }).count(), 0);
    await close();

    await run('Open vault graph');
    await graph.getByText('Color groups (1)', { exact: true }).waitFor();
    await graph.getByRole('checkbox', { name: 'Tags', exact: true }).check();
    await graph.getByRole('button', { name: 'Select #project', exact: true }).waitFor();
    await close();

    await run('Open local graph map');
    await graph.getByRole('button', { name: 'Show vault graph', exact: true }).waitFor();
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

    for (const command of ['Open vault graph', 'Open local graph map', 'Open note property board']) {
      assert.equal(await (await search(command)).count(), 0);
      await close();
    }
    await run('Show local graph');
    await page.getByRole('button', { name: 'Close local graph', exact: true }).waitFor();
  } finally { await browser?.close(); await server.close(); }
});
