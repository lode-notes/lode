import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

test('the interface mirrors independently of mixed-direction Markdown', { timeout: 90_000 }, async () => {
  const server = await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ locale: 'ar', viewport: { width: 1280, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'] });
    page.setDefaultTimeout(10_000);
    page.setDefaultNavigationTimeout(30_000);
    const english = 'English and العربية';
    const arabic = 'العربية and English';
    const code = 'نص برمجي';
    const markdown = [english, arabic, ['```', code, '```'].join('\n')].join('\n\n');
    await page.addInitScript((note) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', note);
    }, markdown);
    await page.goto(server.resolvedUrls.local[0]);

    const html = page.locator('html');
    const rail = page.locator('[data-lode-part="tool-rail"]');
    const settings = page.locator('[data-tour="settings"]');
    const nav = page.locator('.settings-nav');
    const panel = page.locator('.settings-scroll');
    const preference = page.locator('#interface-language');
    const direction = (element) => element.evaluate((node) => getComputedStyle(node).direction);
    const x = async (element) => (await element.boundingBox()).x;
    const width = page.viewportSize().width;

    await settings.click();
    assert.equal(await html.getAttribute('lang'), 'ar');
    assert.equal(await html.getAttribute('dir'), 'rtl');
    assert.equal(await settings.getAttribute('aria-label'), 'الإعدادات');
    assert.equal(await panel.getByRole('heading', { name: 'عام' }).count(), 1);
    assert.ok(await x(nav) > await x(panel));
    assert.ok(await x(rail) > width / 2);

    await nav.getByRole('button', { name: 'المظهر', exact: true }).click();
    await panel.getByRole('tab', { name: 'إعدادات النمط', exact: true }).click();
    await panel.locator('.style-options summary').filter({ hasText: /^الأسطح$/ }).waitFor();
    await nav.getByRole('button', { name: 'عام', exact: true }).click();

    await preference.selectOption('en');
    await panel.getByRole('heading', { name: 'General' }).waitFor();
    assert.equal(await html.getAttribute('dir'), 'ltr');
    assert.ok(await x(nav) < await x(panel));
    assert.ok(await x(rail) < width / 2);
    await nav.getByRole('button', { name: 'Appearance', exact: true }).click();
    await panel.getByRole('tab', { name: 'Style settings', exact: true }).click();
    await panel.locator('.style-options summary').filter({ hasText: /^Surfaces$/ }).waitFor();
    await page.keyboard.press('Escape');

    async function chooseView(label) {
      await page.locator('#note-view-button').click();
      await page.getByRole('menu').getByRole('menuitemradio', { name: label, exact: true }).click();
    }

    async function checkEditor() {
      const editor = page.locator('.cm-content');
      const line = (content) => editor.locator('.cm-line').filter({ hasText: content });
      assert.equal(await direction(line(english)), 'ltr');
      assert.equal(await direction(line(arabic)), 'rtl');
      await line(arabic).click();
      await page.keyboard.press('Home');
      const selectionOffset = () => page.evaluate(() => getSelection().focusOffset);
      const before = await selectionOffset();
      await page.keyboard.press('ArrowLeft');
      assert.notEqual(await selectionOffset(), before);
      await page.keyboard.press('Control+a');
      await page.keyboard.press('Control+c');
      const clipboard = await page.evaluate(async () => (await navigator.clipboard.readText()).replaceAll('\r\n', '\n'));
      assert.equal(clipboard, markdown);
    }

    await chooseView('Source');
    await checkEditor();
    assert.equal(await direction(page.locator('.cm-line').filter({ hasText: code })), 'ltr');
    await chooseView('Read');
    const preview = page.locator('article.markdown-body');
    const paragraph = (content) => preview.locator('p').filter({ hasText: content });
    assert.equal(await direction(paragraph(english)), 'ltr');
    assert.equal(await direction(paragraph(arabic)), 'rtl');
    assert.equal(await direction(preview.locator('pre')), 'ltr');

    await settings.click();
    await nav.getByRole('button', { name: 'General', exact: true }).click();
    await preference.selectOption('ar');
    await page.keyboard.press('Escape');
    assert.equal(await direction(paragraph(english)), 'ltr');
    assert.equal(await direction(paragraph(arabic)), 'rtl');
    await chooseView('المصدر');
    await checkEditor();
    await chooseView('المعاينة الحية');
    assert.equal(await direction(page.locator('.cm-line').filter({ hasText: arabic })), 'rtl');
    await page.reload();
    await settings.click();
    assert.equal(await preference.inputValue(), 'ar');
    assert.equal(await html.getAttribute('dir'), 'rtl');
  } finally {
    await browser?.close();
    await server.close();
  }
});
