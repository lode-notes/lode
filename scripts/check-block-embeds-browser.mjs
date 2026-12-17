import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

test('block embeds edit the original note offline in Reading view and Live Preview', { timeout: 90000 }, async () => {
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
    const hostKey = 'lode.sample-notes.v1.Start here.md';
    const sourceKey = 'lode.sample-notes.v1.Writing/Wiki links.md';
    const host = '# Status\n\n![[Writing/Wiki links#^agenda|First copy]]\n\n![[Writing/Wiki links#^agenda|Second copy]]\n\n![[Writing/Wiki links#Agenda|Heading embed]]\n';
    const original = '# Agenda\n\n- Meeting ^agenda\n  - Draft timeline\n- Unrelated task\n';
    await page.addInitScript(({ hostKey, sourceKey, host, original }) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      if (!localStorage.getItem(hostKey)) localStorage.setItem(hostKey, host);
      if (!localStorage.getItem(sourceKey)) localStorage.setItem(sourceKey, original);
    }, { hostKey, sourceKey, host, original });
    await page.goto(url.href);

    async function run(command) {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(`>${command}`);
      await page.getByRole('option', { name: new RegExp(`^${command}(?: |$)`) }).click();
    }

    const first = page.locator('.note-embed').filter({ has: page.getByRole('link', { name: 'First copy', exact: true }) });
    const second = page.locator('.note-embed').filter({ has: page.getByRole('link', { name: 'Second copy', exact: true }) });
    const heading = page.locator('.note-embed').filter({ has: page.getByRole('link', { name: 'Heading embed', exact: true }) });
    const edit = (embed) => embed.getByRole('button', { name: 'Edit block' });
    const field = (embed) => embed.getByRole('textbox', { name: 'Embedded block Markdown' });
    const savedSource = () => page.evaluate((key) => localStorage.getItem(key), sourceKey);

    await run('Switch to Read');
    await first.getByText('Draft timeline').waitFor();
    await heading.getByText('Unrelated task').waitFor();
    assert.equal(await edit(heading).count(), 0);
    await edit(first).click();
    assert.equal(await field(first).inputValue(), '- Meeting ^agenda\n  - Draft timeline');
    await field(first).fill('Invalid replacement');
    await first.getByRole('button', { name: 'Save block' }).click();
    await first.getByRole('alert').filter({ hasText: 'preserve ^agenda' }).waitFor();
    assert.equal(await savedSource(), original);
    await field(first).press('Escape');
    await edit(first).waitFor();
    assert.equal(await edit(first).evaluate((button) => document.activeElement === button), true);

    await edit(first).click();
    await field(first).fill('- Weekly meeting ^agenda\n  - Review timeline\n  - Confirm owners');
    await first.getByRole('button', { name: 'Save block' }).click();
    await first.getByText('Confirm owners').waitFor();
    await second.getByText('Confirm owners').waitFor();
    const revised = original.replace('- Meeting ^agenda\n  - Draft timeline', '- Weekly meeting ^agenda\n  - Review timeline\n  - Confirm owners');
    assert.equal(await savedSource(), revised);

    await run('Switch to Live Preview');
    await edit(second).click();
    await field(second).fill('- Weekly meeting ^agenda\n  - Publish timeline');
    await field(second).press('Control+Enter');
    await first.getByText('Publish timeline').waitFor();
    await second.getByText('Publish timeline').waitFor();
    const live = original.replace('- Meeting ^agenda\n  - Draft timeline', '- Weekly meeting ^agenda\n  - Publish timeline');
    assert.equal(await savedSource(), live);
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), hostKey), host);

    await edit(second).click();
    const external = live.replace('Publish timeline', 'External change');
    await page.evaluate(({ key, external }) => localStorage.setItem(key, external), { key: sourceKey, external });
    await field(second).fill('- Conflicting edit ^agenda');
    await second.getByRole('button', { name: 'Save block' }).click();
    await second.getByRole('alert').filter({ hasText: 'changed in the source note' }).waitFor();
    assert.equal(await field(second).inputValue(), '- Conflicting edit ^agenda');
    assert.equal(await savedSource(), external);
    await page.reload();
    await second.getByText('External change').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
