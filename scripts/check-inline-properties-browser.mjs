import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

test('bundled inline properties edit YAML and refresh dependent controls offline', { timeout: 90000 }, async () => {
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
      const setNote = (path, source) => {
        const key = `lode.sample-notes.v1.${path}`;
        if (!localStorage.getItem(key)) localStorage.setItem(key, source);
      };
      setNote('Start here.md', `---
done: false # preserve this comment
points: 2
review:
  status: Planned
---
# Start here

Done :lode.properties/input[done; checkbox] :lode.properties/value[done]

Points :lode.properties/input[points; number] :lode.properties/progress[points; 10]

Status :lode.properties/input[/review/status; select; Planned; Doing; Complete] :lode.properties/value[/review/status]

:lode.properties/button[done; Mark done; true]

:lode.properties/input[Writing/Wiki links::owner; text] :lode.properties/value[Writing/Wiki links::owner]

![[Writing/Wiki links]]

\`:lode.properties/input[example; checkbox]\`
`);
      setNote('Writing/Wiki links.md', `---
owner: Taylor
---
# Wiki links

Owner :lode.properties/value[owner]
`);
    });
    await page.goto(url.href);

    async function run(command) {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(`>${command}`);
      await page.getByRole('option', { name: new RegExp(`^${command}(?: |$)`) }).click();
    }

    await run('Manage plugins');
    await page.getByRole('button', { name: 'Install Inline Properties', exact: true }).click();
    await page.keyboard.press('Escape');
    await run('Switch to Read');
    const reading = page.locator('.reading-pane');
    const done = reading.getByRole('checkbox', { name: 'done', exact: true });
    const doneValue = reading.locator('[data-lode-property="value"][data-lode-property-source="done"]');
    await done.waitFor();
    assert.equal(await done.isChecked(), false);
    await reading.getByRole('button', { name: 'Mark done' }).click();
    await doneValue.getByText('true', { exact: true }).waitFor();
    assert.equal(await done.isChecked(), true);
    await done.uncheck();
    await doneValue.getByText('false', { exact: true }).waitFor();
    const points = reading.getByRole('spinbutton', { name: 'points' });
    await points.fill('7');
    await points.press('Enter');
    await reading.getByText('7 / 10', { exact: true }).waitFor();
    assert.equal(await reading.getByRole('progressbar', { name: 'points' }).getAttribute('value'), '7');
    await points.fill('9007199254740993');
    await points.press('Enter');
    await reading.getByRole('status').filter({ hasText: 'Enter a finite number within the supported range.' }).waitFor();
    assert.equal(await reading.getByRole('progressbar', { name: 'points' }).getAttribute('value'), '7');
    await reading.getByRole('combobox', { name: 'review › status' }).selectOption('Doing');
    await reading.getByText('Doing', { exact: true }).last().waitFor();
    const owner = reading.getByRole('textbox', { name: 'owner' });
    assert.equal(await owner.inputValue(), 'Taylor');
    await owner.fill('Sam');
    await owner.press('Enter');
    await reading.locator('.note-embed').getByText('Sam', { exact: true }).waitFor();
    assert.equal(await reading.getByRole('checkbox', { name: 'example' }).count(), 0);

    await run('Switch to Live Preview');
    const editor = page.getByRole('textbox', { name: 'Markdown editor' });
    const liveDone = editor.getByRole('checkbox', { name: 'done', exact: true });
    const liveValue = editor.locator('[data-lode-property="value"][data-lode-property-source="done"]');
    await liveDone.check();
    await liveValue.getByText('true', { exact: true }).waitFor();
    const mac = await page.evaluate(() => /Mac/.test(navigator.platform));
    await editor.press(`${mac ? 'Meta' : 'Control'}+z`);
    await liveValue.getByText('false', { exact: true }).waitFor();
    await liveDone.check();
    await liveValue.getByText('true', { exact: true }).waitFor();
    await run('Switch to Source');
    await editor.getByText('done: true # preserve this comment', { exact: true }).waitFor();
    await editor.getByText('  status: Doing', { exact: false }).waitFor();
    await editor.press(`${mac ? 'Meta+ArrowUp' : 'Control+Home'}`);
    await run('Insert inline property example');
    assert.equal(await editor.locator('.cm-line').first().textContent(), '---');
    await editor.getByText('Status: :lode.properties/input[status; select; Planned; In progress; Done]', { exact: true }).waitFor();
    await page.waitForFunction(() => localStorage.getItem('lode.sample-notes.v1.Start here.md')?.includes('points: 7'));
    await page.reload();
    await run('Switch to Read');
    await reading.getByRole('progressbar', { name: 'points' }).waitFor();
    assert.equal(await reading.getByRole('progressbar', { name: 'points' }).getAttribute('value'), '7');
    assert.equal(await reading.getByRole('textbox', { name: 'owner' }).inputValue(), 'Sam');
    const downloading = page.waitForEvent('download');
    await run('Export note as HTML');
    const download = await downloading;
    const exported = await readFile(await download.path(), 'utf8');
    assert.match(exported, /<span>7 \/ 10<\/span>/u);
    assert.match(exported, /<span>Sam<\/span>/u);
    assert.doesNotMatch(exported, /<[^>]+data-lode-property(?:-source)?=/u);
    await run('Manage plugins');
    await page.getByRole('button', { name: 'Uninstall Inline Properties', exact: true }).click();
    await page.keyboard.press('Escape');
    await done.waitFor({ state: 'detached' });
    await reading.getByText(':lode.properties/button[done; Mark done; true]', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally { await browser?.close(); await server.close(); }
});
