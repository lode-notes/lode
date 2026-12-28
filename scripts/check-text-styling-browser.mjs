import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

async function withNote(source, run) {
  const cache = await mkdtemp(join(tmpdir(), 'lode-text-styling-'));
  const server = await createServer({ cacheDir: cache, server: { host: '127.0.0.1', port: 4175, strictPort: false, hmr: false, watch: null } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript((markdown) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.layout.v1', JSON.stringify({ formattingToolbar: 'shown' }));
      localStorage.setItem('lode.sample-notes.v1.Start here.md', markdown);
    }, source);
    await page.goto(server.resolvedUrls.local[0]);
    const editor = page.locator('.cm-content');
    const choose = async (name) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('button', { name: 'Commands', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click();
    };
    await run({ page, editor, choose });
  } finally {
    await browser?.close();
    await server.close();
    if (/^lode-text-styling-[a-z\d]+$/iu.test(relative(tmpdir(), cache))) await rm(cache, { recursive: true, force: true });
  }
}

test('the editor toolbar, Live Preview, Reading view, and document exports share text styling', { timeout: 90_000 }, async () => {
  const source = 'Styled words\n\n[Daily notes](<Daily notes.md>){green}\n\n[Colored bold]{green,bold}\n\n[*Literal*]{red,unknown}\n\nQuick color\n\n[Quick styled]{teal,bg:yellow,u}\n\n# Levels\n\n- Parent\n- Child\n\nUnderlined heading\n------------------\n\n**Styled heading**\n\nEnd.';
  await withNote(source, async ({ page, editor, choose }) => {
    await editor.getByText('Styled words', { exact: true }).click();
    await editor.press('Control+Home');
    await editor.press('Shift+End');
    const toolbar = page.getByRole('group', { name: 'Markdown formatting' });
    assert.equal(await toolbar.getByRole('button', { name: 'Strikethrough' }).count(), 1);
    assert.equal(await toolbar.getByRole('button', { name: 'Font size' }).count(), 0);
    const button = (name, pressed) => toolbar.getByRole('button', { name, exact: true, pressed });
    await choose('Markdown link');
    await page.keyboard.insertText('example.com');
    assert.equal(await editor.locator('.cm-line').first().textContent(), '[Styled words](https://example.com)');
    await editor.press('Control+z');
    await editor.press('Control+z');
    await editor.press('Control+Home');
    await editor.press('Shift+End');

    const toolbarBounds = await toolbar.boundingBox();
    const searchBounds = await button('Find and Replace').boundingBox();
    assert.ok(searchBounds.x + searchBounds.width <= toolbarBounds.x + toolbarBounds.width);
    const setValue = async (name, label, value) => {
      const dialog = page.getByRole('dialog', { name, exact: true });
      await dialog.getByLabel(label).fill(value);
      await dialog.getByRole('button', { name: 'Apply' }).click();
      await dialog.waitFor({ state: 'hidden' });
    };
    await button('Bold', false).click();
    await button('Bold', true).waitFor();
    await button('Bold', true).click();
    await button('Bold', false).waitFor();
    await button('Text color').click();
    const colorDialog = page.getByRole('dialog', { name: 'Text color', exact: true });
    await colorDialog.getByLabel('Custom color').fill('red; color: blue');
    await colorDialog.getByRole('button', { name: 'Apply' }).click();
    await colorDialog.getByRole('alert').waitFor();
    const textPicker = colorDialog.getByLabel('Color picker');
    await colorDialog.getByLabel('Custom color').fill('darkorange');
    assert.equal(await textPicker.inputValue(), '#ff8c00');
    await colorDialog.getByLabel('Custom color').fill('#FF5733');
    assert.equal(await textPicker.inputValue(), '#ff5733');
    await colorDialog.getByRole('button', { name: 'Cancel' }).click();
    await button('Text color').click();
    await textPicker.fill('#ff5733');
    assert.equal(await colorDialog.getByLabel('Custom color').inputValue(), '#ff5733');
    await colorDialog.getByRole('button', { name: 'Apply' }).click();
    await button('Highlight color').click();
    await setValue('Highlight color', 'Custom color', 'yellow');
    const layout = page.getByRole('dialog', { name: 'Layout' });
    const setToolbar = async (visibility) => {
      await choose('Customize layout');
      await layout.getByLabel('Formatting toolbar').selectOption(visibility);
      await layout.getByRole('button', { name: 'Close dialog' }).click();
    };
    const openFontSize = async () => {
      await editor.locator('.cm-line').first().getByText('Styled words', { exact: true }).click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Font size…' }).click();
    };
    await setToolbar('hidden');
    await toolbar.waitFor({ state: 'hidden' });
    await openFontSize();
    await setValue('Font size', 'Font size (px)', '18');
    await openFontSize();
    await page.getByRole('dialog', { name: 'Font size', exact: true }).getByRole('button', { name: 'Reset' }).click();
    assert.match(await editor.innerText(), /\[Styled words\]\{#ff5733,bg:yellow\}/u);
    await editor.press('Control+z');
    await setToolbar('shown');
    await button('Underline', false).click();
    await button('Underline', true).waitFor();
    await button('Small caps', false).click();
    await button('Small caps', true).waitFor();
    await button('Superscript', false).click();
    await button('Superscript', true).waitFor();
    assert.match(await editor.innerText(), /\[Styled words\]\{#ff5733,bg:yellow,size:18,u,sc,sup\}/u);
    await editor.press('Control+End');
    const text = editor.locator('sup.cm-live-text-attributes');
    await text.waitFor();
    assert.equal(await text.innerText(), 'Styled words');
    const styles = await text.evaluate((element) => {
      const style = getComputedStyle(element);
      return [style.color, style.backgroundColor, style.fontSize, style.textDecorationLine, style.fontVariantCaps];
    });
    assert.deepEqual(styles, ['rgb(255, 87, 51)', 'rgb(255, 255, 0)', '18px', 'underline', 'small-caps']);
    assert.match(await editor.innerText(), /\[\*Literal\*\]\{red,unknown\}/u);
    assert.doesNotMatch(await editor.innerText(), /\{#ff5733|\{green\}/u);
    const link = editor.getByText('Daily notes', { exact: true });
    const liveLink = await link.evaluate((element) => ({ color: getComputedStyle(element).color, html: element.closest('[data-target]')?.outerHTML }));
    assert.equal(liveLink.color, 'rgb(0, 128, 0)', liveLink.html);
    assert.equal(await link.evaluate((element) => element.closest('[data-target]').dataset.target), 'Daily notes.md');

    await editor.press('Control+Home');
    await editor.press('ArrowRight');
    await button('Text color').click();
    assert.equal(await colorDialog.getByLabel('Custom color').inputValue(), '#ff5733');
    await colorDialog.getByRole('button', { name: 'Purple' }).click();
    await colorDialog.waitFor({ state: 'hidden' });
    assert.match(await editor.innerText(), /\[Styled words\]\{purple,bg:yellow,size:18,u,sc,sup\}/u);
    await editor.press('Control+z');
    assert.match(await editor.innerText(), /\[Styled words\]\{#ff5733,bg:yellow,size:18,u,sc,sup\}/u);

    await button('Text color').click();
    await colorDialog.getByRole('group', { name: 'Grayscale' }).getByRole('button', { name: 'Light gray', exact: true }).click();
    assert.match(await editor.innerText(), /\[Styled words\]\{#d4d4d4,bg:yellow,size:18,u,sc,sup\}/u);
    await editor.press('Control+z');

    const highlightDialog = page.getByRole('dialog', { name: 'Highlight color', exact: true });
    const highlightPicker = highlightDialog.getByLabel('Color picker');
    await button('Highlight color').click();
    assert.equal(await highlightPicker.inputValue(), '#ffff00');
    await highlightDialog.getByRole('group', { name: 'Colors', exact: true }).getByRole('button', { name: 'Navy', exact: true }).click();
    assert.match(await editor.innerText(), /\[Styled words\]\{#ff5733,bg:#00008066,size:18,u,sc,sup\}/u);
    await button('Highlight color').click();
    const blackHighlight = highlightDialog.getByRole('group', { name: 'Grayscale' }).getByRole('button', { name: 'Black', exact: true });
    await blackHighlight.click();
    await button('Highlight color').click();
    assert.equal(await highlightPicker.inputValue(), '#000000');
    assert.equal(await blackHighlight.getAttribute('aria-pressed'), 'true');
    await highlightPicker.fill('#63aafa');
    assert.equal(await highlightDialog.getByLabel('Custom color').inputValue(), '#63aafa');
    await highlightDialog.getByRole('button', { name: 'Apply' }).click();
    assert.match(await editor.innerText(), /\[Styled words\]\{#ff5733,bg:#63aafa,size:18,u,sc,sup\}/u);
    await editor.press('Control+z');
    await editor.press('Control+z');
    await editor.press('Control+z');

    const quickText = editor.getByText('Quick color', { exact: true });
    await quickText.click();
    await editor.press('Home');
    await editor.press('Shift+End');
    await quickText.click({ button: 'right' });
    const highlightEntry = page.getByRole('menuitem', { name: 'Highlight color', exact: true });
    await highlightEntry.press('ArrowRight');
    const colors = page.getByRole('menu', { name: 'Highlight color', exact: true });
    const yellow = colors.getByRole('menuitem', { name: 'Yellow', exact: true });
    assert.equal(await yellow.evaluate((button) => button === document.activeElement), true);
    assert.equal(await colors.locator('.swatch').count(), 10);
    await yellow.press('Escape');
    assert.equal(await highlightEntry.evaluate((button) => button === document.activeElement), true);
    await highlightEntry.click();
    await colors.getByRole('menuitem', { name: 'Blue', exact: true }).click();
    assert.match(await editor.innerText(), /\[Quick color\]\{bg:#3b82f666\}/u);

    const quickStyled = editor.getByText('Quick styled', { exact: true });
    await quickStyled.click({ button: 'right' });
    await highlightEntry.click();
    await colors.getByRole('menuitem', { name: 'Pink', exact: true }).click();
    assert.match(await editor.innerText(), /\[Quick styled\]\{teal,bg:#ec489966,u\}/u);
    await editor.press('Control+End');
    await quickStyled.click({ button: 'right' });
    await highlightEntry.click();
    await colors.getByRole('menuitem', { name: 'Remove highlight' }).click();
    assert.match(await editor.innerText(), /\[Quick styled\]\{teal,u\}/u);
    await editor.press('Control+z');
    assert.match(await editor.innerText(), /\[Quick styled\]\{teal,bg:#ec489966,u\}/u);

    await editor.getByText('Levels', { exact: true }).click();
    const paragraphStyle = toolbar.getByLabel('Paragraph style');
    assert.equal(await paragraphStyle.inputValue(), '1');
    await button('Increase level').click();
    assert.equal(await paragraphStyle.inputValue(), '2');
    await button('Decrease level').click();
    assert.equal(await paragraphStyle.inputValue(), '1');
    await paragraphStyle.selectOption('6');
    assert.equal(await button('Increase level').isDisabled(), true);
    await paragraphStyle.selectOption('0');
    assert.equal(await paragraphStyle.inputValue(), '0');
    await editor.locator('.cm-line').filter({ hasText: 'Child' }).click();
    await button('Bulleted list', true).waitFor();
    await button('Increase level').click();
    assert.match(await editor.innerText(), /  - Child/u);
    await button('Decrease level').click();
    assert.doesNotMatch(await editor.innerText(), /  - Child/u);
    await editor.locator('.cm-line').filter({ hasText: 'Underlined heading' }).click();
    assert.equal(await paragraphStyle.inputValue(), '2');
    await button('Increase level').click();
    assert.equal(await paragraphStyle.inputValue(), '3');
    assert.match(await editor.innerText(), /### Underlined heading/u);
    await editor.locator('.cm-line').filter({ hasText: 'Styled heading' }).click();
    await paragraphStyle.selectOption('2');
    assert.match(await editor.innerText(), /## \*\*Styled heading\*\*/u);

    await choose('Switch to Read');
    const reading = page.getByRole('article', { name: 'Markdown preview' });
    await reading.locator('u .smallcaps sup').getByText('Styled words').waitFor();
    assert.equal(await reading.getByRole('link', { name: 'Daily notes' }).locator('span').evaluate((element) => getComputedStyle(element).color), 'rgb(0, 128, 0)');
    assert.equal(await reading.locator('strong').getByText('Colored bold').evaluate((element) => getComputedStyle(element).color), 'rgb(0, 128, 0)');
    assert.equal(await reading.getByText('Quick color', { exact: true }).evaluate((element) => getComputedStyle(element).backgroundColor), 'rgba(59, 130, 246, 0.4)');
    await reading.getByText('[*Literal*]{red,unknown}', { exact: true }).waitFor();

    const downloadPromise = page.waitForEvent('download');
    await choose('Export note as HTML');
    const download = await downloadPromise;
    const html = await readFile(await download.path(), 'utf8');
    assert.match(html, /style="color: #ff5733; background-color: yellow; font-size: 18px"><u><span class="smallcaps"[^>]*><sup>Styled words<\/sup>/u);
    assert.doesNotMatch(html, /data-lode-text-style/u);
    // An exported link can lose its project-only destination without losing the label's formatting.
    assert.match(html, /<span style="color: green">Daily notes<\/span>/u);

    const exports = await page.evaluate(async () => {
      const { prepareExport, renderDocumentContent } = await import('/src/lib/document-export.ts');
      const { LinkResolver } = await import('/src/lib/paths.ts');
      const source = { title: 'Example', path: 'Example.md', resolver: new LinkResolver(['Example.md']), vault: null,
        markdown: '# First slide\n\n[Link](https://example.com){green,u}\n\n---\n\n# [Second slide]{red}\n\nx[2]{sup}' };
      return { print: (await prepareExport(source, 'slides', false)).markup, document: await renderDocumentContent(source, 'slides', true) };
    });
    assert.match(exports.print, /export-slide.*style="color: green"><u>Link<\/u>/su);
    assert.match(exports.document, /href="https:\/\/example.com"><span style="color: green"><u>Link<\/u><\/span><\/a>/u);
    assert.match(exports.document, /<h1 [^>]*><span style="color: red">Second slide<\/span><\/h1>\s*<p>x<sup>2<\/sup>/u);
  });
});

test('ruby readings render above the base text and reveal their Markdown on click', { timeout: 90_000 }, async () => {
  const source = '{漢字|かんじ} {مَرْحَبًا|marḥaban}\n\n| Reading |\n| --- |\n| {語\\|ご} |\n\nEnd.';
  await withNote(source, async ({ page, editor, choose }) => {
    const assertRuby = async (surface) => {
      const reading = surface.locator('ruby rt').getByText('かんじ', { exact: true });
      await reading.waitFor();
      assert.ok(await reading.evaluate((rt) =>
        rt.getBoundingClientRect().top < rt.closest('ruby').querySelector('bdi').getBoundingClientRect().top));
      await surface.locator('ruby rt').getByText('marḥaban', { exact: true }).waitFor();
      await surface.locator('td ruby rt').getByText('ご', { exact: true }).waitFor();
      return reading;
    };
    await editor.getByText('End.').click();
    const liveReading = await assertRuby(editor);
    await liveReading.click();
    await liveReading.waitFor({ state: 'detached' });
    assert.match(await editor.innerText(), /\{漢字\|かんじ\}/u);
    await editor.press('Control+End');
    await liveReading.waitFor();

    await choose('Switch to Read');
    await assertRuby(page.getByRole('article', { name: 'Markdown preview' }));
    await choose('Switch to Source');
    assert.match(await editor.innerText(), /\{漢字\|かんじ\}/u);
    assert.equal(await editor.locator('ruby').count(), 0);
  });
});
