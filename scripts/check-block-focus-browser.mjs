import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

test('block focus isolates a list branch and jumps to exact block references offline', { timeout: 90000 }, async () => {
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: false } });
  await server.listen();
  let browser;
  try {
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'] });
    const url = new URL(server.resolvedUrls.local[0]);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    const noteKey = 'lode.sample-notes.v1.Start here.md';
    const referencesKey = 'lode.sample-notes.v1.Writing/Wiki links.md';
    const note = '# Meeting\n\n- Agenda ^agenda\n  - Set dates\n    - Invite speakers\n  - Assign owners\n- Sibling ^other\n- Follow up on [[#^agenda|the agenda]] tomorrow\n';
    const references = '# References\n\n- From a [Markdown link](../Start%20here.md#%5Eagenda)\n- From an ![[Start here#^agenda|embed]]\n- [[Start here#^other|Another block]]\n- [[Start here|The whole note]]\n- `[[Start here#^agenda|Example code]]`\n';
    await page.addInitScript(({ noteKey, referencesKey, note, references }) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem(noteKey, note);
      localStorage.setItem(referencesKey, references);
    }, { noteKey, referencesKey, note, references });
    await page.goto(url.href);

    async function run(command) {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(`>${command}`);
      await page.getByRole('option', { name: new RegExp(`^${command}(?: |$)`) }).click();
    }

    async function focus(target) {
      await target.click({ button: 'right', position: { x: 12, y: 8 } });
      await page.getByRole('menuitem', { name: 'Focus block', exact: true }).click();
    }

    const focused = page.getByRole('region', { name: 'Focused block', exact: true });
    const backlinks = focused.getByRole('region', { name: 'Block backlinks' });
    const fullNote = page.locator('[data-note-path="Start here.md"]');
    const savedNote = () => page.evaluate((key) => localStorage.getItem(key), noteKey);
    await run('Switch to Read');
    await focus(fullNote.locator('.markdown-body > ul > li').first());
    assert.equal(await fullNote.isVisible(), false);
    await focused.getByText('Invite speakers', { exact: true }).waitFor();
    assert.equal(await focused.getByText('Sibling', { exact: true }).count(), 0);
    await backlinks.getByRole('button', { name: /Follow up on the agenda tomorrow/ }).waitFor();
    await backlinks.getByRole('button', { name: /From a Markdown link/ }).waitFor();
    await backlinks.getByRole('button', { name: /From an embed/ }).waitFor();
    assert.equal(await backlinks.locator('.link-occurrence').count(), 3);
    assert.equal(await savedNote(), note);
    await focused.getByRole('button', { name: 'Back to full note' }).press('Control+f');
    const find = focused.getByRole('searchbox', { name: 'Find in note' });
    await find.fill('Invite speakers');
    await focused.getByText('1 of 1', { exact: true }).waitFor();
    await find.fill('Sibling');
    await focused.getByText('No matches', { exact: true }).waitFor();
    await find.press('Escape');
    await find.waitFor({ state: 'hidden' });

    await backlinks.getByRole('button', { name: /Follow up on the agenda tomorrow/ }).click();
    await focused.waitFor({ state: 'hidden' });
    const editor = fullNote.locator('.cm-content');
    await editor.waitFor();
    assert.match(await page.evaluate(() => window.getSelection()?.toString() ?? ''), /\[\[#\^agenda\|the agenda\]\]/);
    await editor.getByText(/Set dates/).click();
    await run('Focus block under cursor');
    await focused.getByText('Invite speakers', { exact: true }).waitFor();
    assert.equal(await focused.getByText('Assign owners', { exact: true }).count(), 0);
    assert.equal(await savedNote(), note);
    await focused.getByRole('button', { name: 'Copy block link' }).click();
    await backlinks.getByText('No backlinks.', { exact: true }).waitFor();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    const id = /#%5E(lode-[\da-f-]+)>\)/.exec(copied)?.[1];
    assert.ok(id, copied);
    await page.waitForFunction(({ noteKey, id }) => localStorage.getItem(noteKey)?.includes(`Set dates ^${id}`), { noteKey, id });
    assert.equal(await savedNote(), note.replace('Set dates', `Set dates ^${id}`));
    await focused.getByRole('button', { name: 'Back to full note' }).click();
    await editor.getByText(/Assign owners/).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
