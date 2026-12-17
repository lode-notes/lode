import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

test('on-demand flashcards capture note lines and remember review schedules across reloads', { timeout: 90_000 }, async () => {
  const server = await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 } });
    page.setDefaultTimeout(12_000);
    const modules = [];
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
      if (new URL(request.url()).pathname.includes('/plugins/flashcards/')) modules.push(request.url());
    });
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const note = 'lode.sample-notes.v1.Start here.md';
      if (!localStorage.getItem(note)) localStorage.setItem(note, '# Study notes\n\nCapital of France? :: Paris\n\nEarth orbits the Sun.\n\n#revision\n');
      const timeKey = 'fixture.flashcards.time';
      if (!localStorage.getItem(timeKey)) localStorage.setItem(timeKey, '1800000000000');
      Date.now = () => Number(localStorage.getItem(timeKey));
      window.advanceReviewTime = (delta) => localStorage.setItem(timeKey, String(Date.now() + delta));
    });

    const run = async (name) => {
      await page.keyboard.press('Control+Shift+P');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(name, { exact: true })) }).click();
    };
    const editorLine = (text) => page.locator('.cm-line').filter({ hasText: text });
    const note = () => page.evaluate(() => localStorage.getItem('lode.sample-notes.v1.Start here.md'));
    const countCards = (count) => page.waitForFunction((expected) =>
      [...localStorage.getItem('lode.sample-notes.v1.Start here.md').matchAll(/<!-- lode-card:/gu)].length === expected, count);
    const review = page.getByRole('dialog', { name: 'Flashcard Review', exact: true });
    const form = page.getByRole('dialog', { name: 'Create flashcard', exact: true });

    await page.goto(server.resolvedUrls.local[0]);
    await editorLine('Study notes').waitFor();
    assert.deepEqual(modules, []);

    const editor = page.locator('.live-editor .cm-content');
    await editor.focus();
    await page.keyboard.press('Control+Home');
    for (let offset = 0; offset <= '# Study notes\n\n'.length; offset++) await page.keyboard.press('ArrowRight');
    const cursorLine = await page.evaluate(() => {
      const anchor = window.getSelection()?.anchorNode;
      return (anchor?.nodeType === Node.ELEMENT_NODE ? anchor : anchor?.parentElement)?.closest('.cm-line')?.textContent;
    });
    await run('Turn line into flashcard');
    await form.waitFor({ timeout: 4_000 }).catch(async (error) => {
      const dialog = await page.locator('dialog').evaluate((element) => ({ kind: element.dataset.dialog, open: element.open, text: element.textContent }));
      throw new Error(`Could not open the card editor. ${JSON.stringify({ cursorLine, dialog, alerts: await page.getByRole('alert').allTextContents(), errors })}`, { cause: error });
    });
    assert.equal(await form.getByLabel('Question', { exact: true }).inputValue(), 'Capital of France?');
    assert.equal(await form.getByLabel('Answer', { exact: true }).inputValue(), 'Paris');
    await form.getByRole('button', { name: 'Save flashcard' }).click();
    await countCards(1);
    assert.ok(modules.length > 0);

    await run('Switch to Source');
    const points = await editorLine('Earth orbits the Sun.').evaluate((line) => {
      const range = document.createRange();
      range.selectNodeContents(line);
      const box = range.getBoundingClientRect();
      return { x: box.left + 5, y: box.top + box.height / 2 };
    });
    await page.mouse.click(points.x, points.y, { button: 'right' });
    await page.getByRole('menuitem', { name: 'Turn line into flashcard', exact: true }).click();
    assert.equal(await form.getByLabel('Answer', { exact: true }).inputValue(), 'Earth orbits the Sun.');
    await form.getByLabel('Question', { exact: true }).fill('What does Earth orbit?');
    await form.getByLabel('Answer', { exact: true }).fill('The Sun');
    await form.getByRole('button', { name: 'Save flashcard' }).click();
    await countCards(2);

    await run('Review flashcards · #revision');
    assert.equal(await review.getByLabel('Review tag').inputValue(), 'revision');
    await review.getByText('2 due · 2 cards').waitFor();
    await review.getByRole('heading', { name: 'Capital of France?' }).waitFor();
    assert.equal(await review.getByText('Paris', { exact: true }).count(), 0);
    await review.getByRole('button', { name: 'Reveal answer' }).click();
    await review.getByText('Paris', { exact: true }).waitFor();
    await review.getByRole('button', { name: /Again.*10 min/u }).click();
    await review.getByRole('heading', { name: 'What does Earth orbit?' }).waitFor();
    await review.getByRole('button', { name: 'Reveal answer' }).click();
    await review.getByRole('button', { name: /Easy.*4 d/u }).click();
    await review.getByText(/No cards are due/u).waitFor();

    await page.reload();
    await editorLine('Study notes').waitFor();
    await run('Review flashcards');
    await review.getByText('0 due · 2 cards').waitFor();
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.advanceReviewTime(10 * 60_000));
    await run('Review flashcards');
    await review.getByText('1 due · 2 cards').waitFor();
    await review.getByRole('heading', { name: 'Capital of France?' }).waitFor();
    await review.getByRole('button', { name: 'Open Start here' }).click();
    await review.waitFor({ state: 'hidden' });

    const card = /Capital of France\? :: Paris <!-- lode-card:([^ ]+) -->/u.exec(await note())[1];
    await run('Turn line into flashcard');
    const edit = page.getByRole('dialog', { name: 'Edit flashcard', exact: true });
    await edit.getByLabel('Answer', { exact: true }).fill('Paris, France');
    await edit.getByRole('button', { name: 'Save flashcard' }).click();
    await page.waitForFunction((id) => localStorage.getItem('lode.sample-notes.v1.Start here.md')?.includes(`Paris, France <!-- lode-card:${id} -->`), card);
    await run('Review flashcards');
    await review.getByText('1 due · 2 cards').waitFor();
    await review.getByRole('button', { name: 'Reveal answer' }).click();
    await review.getByText('Paris, France', { exact: true }).waitFor();
    await review.getByRole('button', { name: /Good.*1 d/u }).click();
    await review.getByText('0 due · 2 cards').waitFor();
    await page.keyboard.press('Escape');

    const saved = await note();
    await page.reload();
    assert.equal(await note(), saved);
    await run('Review flashcards');
    await review.getByText('0 due · 2 cards').waitFor();
    await page.keyboard.press('Escape');
    await run('Manage plugins');
    const settings = page.getByRole('article', { name: 'Flashcard Review' });
    await settings.getByRole('button', { name: 'Settings for Flashcard Review' }).click();
    await settings.getByLabel('Daily review limit').fill('1');
    await settings.getByRole('button', { name: 'Save settings' }).click();
    await settings.getByText('Settings saved.', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.advanceReviewTime(5 * 24 * 60 * 60_000));
    await run('Review flashcards');
    await review.getByText('1 due · 2 cards').waitFor();
    await review.getByRole('button', { name: 'Reveal answer' }).click();
    await review.getByRole('button', { name: /^Good/u }).click();
    await review.getByText(/reached today’s limit/u).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
