import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

test('keyboard navigation switches tabs and panes and scrolls the focused note', { timeout: 90000 }, async () => {
  const server = process.env.LODE_TEST_PRODUCTION ? await preview({ preview: { port: 0 } }) : await createServer({ server: { port: 0 } });
  if ('listen' in server) await server.listen();
  let browser;
  try {
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Daily notes.md', '# Daily notes\n\n' + 'A line of text.\n\n'.repeat(300));
      if (!localStorage.getItem('lode.keyboard.v1')) localStorage.setItem('lode.keyboard.v1', JSON.stringify({ vim: false, overrides: {} }));
    });
    await page.goto(server.resolvedUrls.local[0]);

    const choose = async (scope, name) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('button', { name: scope, exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click();
    };
    const notePanes = page.locator('.document-pane');
    const workspaceBar = page.locator('.workspace-bar');
    const tabGroups = workspaceBar.locator('.note-tabs');
    const activeTab = async (name, pane = 0) => {
      const tab = tabGroups.nth(pane).getByRole('tab', { name, exact: true, selected: true });
      const panel = notePanes.nth(pane).getByRole('tabpanel', { name, exact: true });
      await tab.waitFor();
      assert.equal(await tab.getAttribute('aria-controls'), await panel.getAttribute('id'));
    };
    const tabMenu = (pane) => tabGroups.nth(pane).getByRole('button', { name: 'Open files and tab actions' });
    const activePane = (pane) => notePanes.nth(pane).and(page.locator('.document-pane[data-active]')).waitFor();
    const press = (chord) => page.keyboard.press(chord);

    await choose('Notes', 'Paste to Markdown');
    await choose('Notes', 'Daily notes');
    await activeTab('Daily notes');
    await press('Control+Tab');
    await activeTab('Paste to Markdown');
    await press('Control+Tab');
    await activeTab('Daily notes');

    const scroller = notePanes.first().locator('.cm-scroller');
    await press('Alt+PageDown');
    assert.ok(await scroller.evaluate((el) => el.scrollTop > 0));
    await press('Alt+Home');
    assert.equal(await scroller.evaluate((el) => el.scrollTop), 0);

    await choose('Commands', 'Open keyboard shortcuts');
    const behavior = page.getByLabel('Switch note tab behavior');
    assert.equal(await behavior.inputValue(), 'recent');
    await behavior.selectOption('cycle');
    await press('Escape');
    await press('Control+Tab');
    await activeTab('Start here');
    await press('Control+Shift+Tab');
    await activeTab('Daily notes');

    await choose('Commands', 'Switch to Split');
    await press('Alt+Q');
    const reading = notePanes.first().locator('.reading-pane:focus');
    await reading.waitFor();
    await press('Alt+End');
    assert.ok(await reading.evaluate((el) => el.scrollTop > 0 && Math.abs(el.scrollHeight - el.clientHeight - el.scrollTop) <= 1));
    await press('Alt+Q');
    await notePanes.first().locator('.cm-content:focus').waitFor();

    await choose('Commands', 'Split notes');
    await choose('Notes', 'Wiki links');
    await activePane(1);
    await activeTab('Wiki links', 1);
    await press('Alt+Q');
    await activePane(0);
    await notePanes.first().locator('.cm-content:focus').waitFor();
    await press('Control+Tab');
    await activeTab('Start here');
    await activeTab('Wiki links', 1);
    await press('Alt+Q');
    await activePane(1);
    await notePanes.nth(1).locator('.cm-content:focus').waitFor();

    await page.setViewportSize({ width: 480, height: 800 });
    const [first, second] = await Promise.all([tabGroups.first().boundingBox(), tabGroups.nth(1).boundingBox()]);
    assert.equal(first.y, second.y);
    assert.ok(first.x + first.width <= second.x);
    assert.equal(await notePanes.getByRole('tab').count(), 0);
    await tabMenu(0).click();
    await activePane(0);
    await tabMenu(1).click();
    await activePane(1);
    await workspaceBar.getByRole('button', { name: 'Pin Wiki links' }).click();
    await press('Escape');
    await tabGroups.nth(1).locator('[role="tab"][data-pinned]').waitFor();
    await workspaceBar.getByRole('button', { name: 'Join note panes' }).click();
    await activeTab('Wiki links');
    assert.equal(await tabGroups.count(), 1);

    await page.reload();
    await choose('Commands', 'Open keyboard shortcuts');
    assert.equal(await behavior.inputValue(), 'cycle');
  } finally { await browser?.close(); await server.close(); }
});

test('writing modes support scrolling past the end, typewriter centering, and a clean fullscreen editor', { timeout: 90000 }, async () => {
  const server = process.env.LODE_TEST_PRODUCTION ? await preview({ preview: { port: 0 } }) : await createServer({ server: { port: 0 } });
  if ('listen' in server) await server.listen();
  let browser;
  try {
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Daily notes.md', Array.from({ length: 60 }, (_, index) => `Writing line ${index + 1}.`).join('\n'));
    });
    await page.goto(server.resolvedUrls.local[0]);

    const choose = async (scope, name) => {
      await page.keyboard.press('Control+k');
      await page.getByRole('button', { name: scope, exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click();
    };
    await choose('Notes', 'Daily notes');
    await choose('Commands', 'Switch to Split');
    const editor = page.getByRole('textbox', { name: 'Markdown editor' });
    await editor.focus();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Alt+End');
    await page.waitForFunction(() => {
      const line = [...document.querySelectorAll('.cm-line')].find((element) => element.textContent === 'Writing line 60.');
      const scroller = document.querySelector('.cm-scroller');
      return line && Math.abs(line.getBoundingClientRect().top - scroller.getBoundingClientRect().top) < 5;
    });

    await page.getByRole('button', { name: 'Layout', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Typewriter mode' }).check();
    for (const [name, value] of [['Lines above the cursor', '2'], ['Lines below the cursor', '0']]) {
      const field = page.getByRole('spinbutton', { name });
      await field.fill(value);
      await field.press('Tab');
    }
    await page.keyboard.press('Escape');
    await editor.focus();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('ArrowUp');
    const cursorCentered = () => {
      const cursor = document.querySelector('.cm-cursor-primary')?.getBoundingClientRect();
      const scroller = document.querySelector('.cm-scroller')?.getBoundingClientRect();
      return cursor && scroller && Math.abs((cursor.top + cursor.bottom) / 2 - (scroller.top + scroller.bottom) / 2) < 8;
    };
    await page.waitForFunction(cursorCentered);
    await page.keyboard.press('Control+Home');
    await page.waitForFunction(cursorCentered);
    await page.keyboard.press('Control+End');
    await page.keyboard.press('ArrowUp');

    await choose('Commands', 'Toggle distraction-free mode');
    await page.waitForFunction(() => document.fullscreenElement === document.documentElement);
    await page.waitForFunction(cursorCentered);
    await page.locator('.workspace-bar').waitFor({ state: 'hidden' });
    await page.locator('.reading-pane').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.workspace button:visible').count(), 0);
    await page.waitForFunction(() => {
      const scroller = document.querySelector('.cm-scroller');
      const top = scroller.getBoundingClientRect().top;
      const start = parseFloat(scroller.style.getPropertyValue('--writing-context-start'));
      const end = parseFloat(scroller.style.getPropertyValue('--writing-context-end'));
      const lines = [...scroller.querySelectorAll('.cm-line')];
      const first = lines.find((line) => line.textContent === 'Writing line 57.')?.getBoundingClientRect();
      const last = lines.find((line) => line.textContent === 'Writing line 59.')?.getBoundingClientRect();
      return first && last && getComputedStyle(scroller).maskImage !== 'none' &&
        Math.abs(first.top - top - start) < 2 && Math.abs(last.bottom - top - end) < 2;
    });
    await page.keyboard.press('End');
    await page.keyboard.insertText(' Still editing.');
    await page.locator('.cm-line').filter({ hasText: /^Writing line 59\. Still editing\.$/ }).waitFor();
    await page.waitForFunction(cursorCentered);
    await page.keyboard.press('Control+z');
    await page.locator('.cm-line').filter({ hasText: /^Writing line 59\.$/ }).waitFor();

    await page.keyboard.press('Escape');
    await page.locator('.workspace-bar').waitFor();
    await page.locator('.reading-pane').waitFor();
    await page.waitForFunction(() => !document.fullscreenElement);
    await page.keyboard.press('Control+Shift+d');
    await page.locator('.workspace.distraction-free').waitFor();
    await page.getByText('Writing line 59.', { exact: true }).first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: /Leave distraction-free mode/ }).click();
    await page.locator('.workspace-bar').waitFor();
    await page.waitForFunction(() => !document.fullscreenElement);

    await page.reload();
    await page.getByRole('button', { name: 'Layout', exact: true }).click();
    assert.ok(await page.getByRole('checkbox', { name: 'Typewriter mode' }).isChecked());
    assert.equal(await page.getByRole('spinbutton', { name: 'Lines above the cursor' }).inputValue(), '2');
    assert.equal(await page.getByRole('spinbutton', { name: 'Lines below the cursor' }).inputValue(), '0');
  } finally { await browser?.close(); await server.close(); }
});
