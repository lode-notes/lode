import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

const serverOptions = { port: 0, strictPort: false };
const testServer = () => process.env.LODE_TEST_PRODUCTION ? preview({ preview: serverOptions }) : createServer({ server: serverOptions });

test('caret colors apply to regular and Vim cursors, persist, and reset', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(8000);
    const url = new URL(server.resolvedUrls.local[0]);
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await page.addInitScript(() => localStorage.setItem('lode.guided-tour.v1', 'seen'));
    await page.goto(url.href, { timeout: 30000 });

    const editor = page.getByRole('textbox', { name: 'Markdown editor', exact: true });
    const editorSettings = page.getByRole('dialog', { name: 'Editor', exact: true });
    const openSettings = async () => {
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Editor', exact: true }).click();
    };
    const closeSettings = async () => {
      await page.getByRole('button', { name: 'Close dialog' }).click();
      await editor.click();
    };
    const bar = '.cm-focused .cm-cursor.cm-cursor-primary';
    const block = '.cm-focused .cm-fat-cursor.cm-cursor-primary';
    const expectColor = (selector, property, color) => page.waitForFunction(
      ([selector, property, color]) => {
        const cursor = document.querySelector(selector);
        return cursor && getComputedStyle(cursor)[property] === color;
      }, [selector, property, color], { timeout: 8000 },
    );
    const custom = 'rgb(18, 171, 52)';
    const vim = 'rgb(237, 107, 47)';

    await editor.click();
    const themeColor = await page.locator(bar).evaluate((el) => getComputedStyle(el).borderLeftColor);
    await openSettings();
    await editorSettings.getByLabel('Caret color', { exact: true }).fill('#12ab34');
    await closeSettings();
    await expectColor(bar, 'borderLeftColor', custom);

    await openSettings();
    await editorSettings.getByRole('button', { name: 'Keyboard shortcuts', exact: true }).click();
    await page.getByRole('checkbox', { name: 'Vim-style editing' }).check();
    await closeSettings();
    await expectColor(block, 'backgroundColor', custom);

    await openSettings();
    await editorSettings.getByLabel('Vim caret color', { exact: true }).fill('#ed6b2f');
    await closeSettings();
    await expectColor(block, 'backgroundColor', vim);
    await page.keyboard.press('i');
    await expectColor(bar, 'borderLeftColor', vim);

    await page.reload({ timeout: 30000 });
    await editor.click();
    await expectColor(block, 'backgroundColor', vim);
    await openSettings();
    await editorSettings.getByRole('button', { name: 'Reset Vim caret color' }).click();
    await closeSettings();
    await expectColor(block, 'backgroundColor', custom);
    await openSettings();
    await editorSettings.getByRole('button', { name: 'Reset caret color', exact: true }).click();
    await closeSettings();
    await expectColor(block, 'backgroundColor', themeColor);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('Vim mode is opt-in and supports motions, visual selections, and vimrc import', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(8000);
    const url = new URL(server.resolvedUrls.local[0]);
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const note = 'lode.sample-notes.v1.Start here.md';
      if (localStorage.getItem(note) === null) localStorage.setItem(note, 'one two three four\nfive six');
    });
    await page.goto(url.href, { timeout: 30000 });
    async function choose(command) {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      const palette = page.getByRole('dialog', { name: 'Command palette' });
      await palette.getByRole('button', { name: 'Commands', exact: true }).click();
      await palette.getByRole('combobox', { name: 'Search the command palette' }).fill(command);
      await palette.getByRole('option', { name: new RegExp(`^${command}\\b`) }).click();
    }
    const editor = page.getByRole('textbox', { name: 'Markdown editor', exact: true });
    const indicator = page.locator('output[aria-label="Vim editing mode"]');
    const mappingEditor = page.getByRole('textbox', { name: 'Custom Vim bindings' });
    const firstLine = editor.locator('.cm-line').first();
    const expectMode = (mode) => indicator.filter({ hasText: new RegExp(`^${mode}$`) }).waitFor();
    const expectLine = async (line) => assert.equal(await firstLine.textContent(), line);
    const press = (key) => page.keyboard.press(key);
    const keys = (sequence) => page.keyboard.type(sequence);
    await editor.click();
    await press('Control+Home');
    await keys('i');
    await expectLine('ione two three four');
    await press('Backspace');
    assert.equal(await indicator.count(), 0);

    await choose('Open keyboard shortcuts');
    const toggle = page.getByRole('checkbox', { name: 'Vim-style editing' });
    await toggle.check();
    await mappingEditor.fill('invalid');
    const save = page.getByRole('button', { name: 'Save Vim mappings' });
    await save.click();
    await page.getByText('Line 1 needs a mapping', { exact: false }).waitFor();
    const mappings = 'inoremap jk <C-[>\nnnoremap <C-k> gg\nnnoremap <S-C-k> G\nonoremap Q iw\nvnoremap Q <Nop>';
    await mappingEditor.fill(mappings);
    await save.click();
    await page.getByText('Vim mappings saved.', { exact: true }).waitFor();
    await press('Escape');

    await editor.click();
    await expectMode('Normal');
    await keys('gg');
    await press('Control+Shift+KeyK');
    await keys('0iXjk');
    await expectLine('one two three four');
    assert.equal(await editor.locator('.cm-line').last().textContent(), 'Xfive six');
    await keys('u');
    await expectLine('one two three four');
    await keys('gg2dw');
    await expectLine('three four');
    await keys('dQ');
    await expectLine(' four');
    await keys('uu');
    await expectLine('one two three four');
    await keys('gg0vQ');
    await expectMode('Visual');
    await press('Escape');
    await press('Control+v');
    await expectMode('Visual Block');
    await press('Escape');
    await keys('V');
    await expectMode('Visual Line');
    await press('Escape');
    await keys('G');
    await press('Control+k');
    await keys('0iXjk');
    await expectMode('Normal');
    await expectLine('Xone two three four');
    await keys('u');
    await expectLine('one two three four');
    await keys('/six');
    await press('Enter');
    await keys('ciwSIXjk');
    await expectMode('Normal');
    assert.equal(await editor.locator('.cm-line').last().textContent(), 'five SIX');

    await choose('Switch to Source');
    await editor.click();
    await expectMode('Normal');
    await keys('gg0RZjk');
    await expectMode('Normal');
    await expectLine('Zne two three four');
    await page.reload({ timeout: 30000 });
    await editor.click();
    await expectMode('Normal');
    await keys('ggiYjk');
    await expectMode('Normal');
    await expectLine('YZne two three four');

    await choose('Open keyboard shortcuts');
    assert.equal(await mappingEditor.inputValue(), mappings);
    const vimrc = page.locator('.vim-mappings input[type=file]');
    const importFile = (text) => vimrc.setInputFiles({
      name: '.vimrc', mimeType: 'text/plain', buffer: Buffer.from(text),
    });
    await importFile('set number');
    await page.getByText('No supported Vim mappings were found.', { exact: true }).waitFor();
    assert.equal(await mappingEditor.inputValue(), mappings);
    assert.equal(await save.isDisabled(), true);

    await importFile([
      '" Vim configuration',
      'set number',
      'let mapleader = " "',
      'nnoremap <leader>w w',
      "let mapleader = '\\'",
      'noremap <leader>h ^',
      ':inoremap <silent> jj <esc>',
      'xnoremap H ^',
      'nnoremap <Plug>Example dd',
      'if has("unix")',
      'inoremap jk <Esc>',
      'endif',
    ].join('\r\n'));
    await page.getByText('Review the imported mappings, then select Save Vim mappings.', { exact: true }).waitFor();
    const imported = 'nnoremap \\h ^\nvnoremap \\h ^\nonoremap \\h ^\ninoremap jj <Esc>\nvnoremap H ^';
    assert.equal(await mappingEditor.inputValue(), imported);
    await page.getByText('Skipped vimrc lines: 6', { exact: true }).click();
    await page.getByText('set number', { exact: true }).waitFor();
    await page.getByText('inoremap jk <Esc>', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('lode.keyboard.v1')).vimMappings), mappings);
    await save.click();
    await page.getByText('Vim mappings saved.', { exact: true }).waitFor();
    await press('Escape');
    await editor.click();
    await keys('gg$\\h');
    await keys('iXjj');
    await expectMode('Normal');
    await expectLine('XYZne two three four');
    await keys('u');
    await expectLine('YZne two three four');
    await keys('gg0x.');
    await expectLine('ne two three four');
    await keys('uu');
    await keys('gg0"ayiwG$"ap');
    assert.equal(await editor.locator('.cm-line').last().textContent(), 'five SIXYZne');
    await keys('u');

    await choose('Open keyboard shortcuts');
    assert.equal(await mappingEditor.inputValue(), imported);
    await mappingEditor.fill('');
    await save.click();
    await page.getByText('Vim mappings saved.', { exact: true }).waitFor();
    await press('Escape');
    await editor.click();
    await keys('gg0ijk');
    await expectMode('Insert');
    await expectLine('jkYZne two three four');
    await press('Escape');
    await choose('Open keyboard shortcuts');
    await toggle.uncheck();
    await press('Escape');
    await indicator.waitFor({ state: 'detached' });
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('Vim system clipboard is opt-in and uses Vim yank and put commands', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const note = 'lode.sample-notes.v1.Start here.md';
      if (localStorage.getItem(note) === null) localStorage.setItem(note, 'one two\nthree four');
      let text = 'external';
      Object.defineProperty(navigator, 'clipboard', {
        value: {
          readText: async () => text,
          writeText: async (value) => { text = value; },
        },
      });
    });
    await page.goto(server.resolvedUrls.local[0]);
    const editor = page.getByRole('textbox', { name: 'Markdown editor', exact: true });
    const lines = editor.locator('.cm-line');
    const clipboard = page.getByRole('checkbox', { name: 'Use system clipboard for Vim' });
    const keys = (sequence) => page.keyboard.type(sequence);
    const readClipboard = () => page.evaluate(() => navigator.clipboard.readText());
    const writeClipboard = (text) => page.evaluate((value) => navigator.clipboard.writeText(value), text);
    const expectLines = (expected) => lines.filter({ hasText: expected }).first().waitFor();

    async function openShortcuts() {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      const palette = page.getByRole('dialog', { name: 'Command palette' });
      await palette.getByRole('button', { name: 'Commands', exact: true }).click();
      await palette.getByRole('combobox', { name: 'Search the command palette' }).fill('Open keyboard shortcuts');
      await palette.getByRole('option', { name: /^Open keyboard shortcuts\b/ }).click();
    }

    await openShortcuts();
    await page.getByRole('checkbox', { name: 'Vim-style editing' }).check();
    assert.equal(await clipboard.isChecked(), false);
    await page.keyboard.press('Escape');
    await editor.click();
    await keys('gg0yyp');
    await lines.nth(2).waitFor();
    assert.deepEqual(await lines.allTextContents(), ['one two', 'one two', 'three four']);
    assert.equal(await readClipboard(), 'external');
    await keys('u');

    await openShortcuts();
    await clipboard.check();
    await page.keyboard.press('Escape');
    await editor.click();
    await keys('gg0yy');
    assert.equal(await readClipboard(), 'one two\n');
    await keys('p');
    await lines.nth(2).waitFor();
    assert.deepEqual(await lines.allTextContents(), ['one two', 'one two', 'three four']);
    await keys('ugg0vely');
    assert.equal(await readClipboard(), 'one ');

    await writeClipboard('X');
    await keys('gg0p');
    await expectLines('oXne two');
    await keys('ugg0"ayydd""P');
    assert.equal(await readClipboard(), 'X');
    assert.deepEqual(await lines.allTextContents(), ['one two', 'three four']);
    await keys('gg0ve');
    await writeClipboard('XYZ');
    await keys('p');
    await expectLines('XYZ two');
    await keys('gg0iy');
    await page.keyboard.press('Escape');
    await expectLines('yXYZ two');

    await page.evaluate(() => {
      navigator.clipboard.readText = () => new Promise((resolve) => { window.finishClipboardRead = resolve; });
    });
    await keys('gg0pj');
    await page.evaluate(() => window.finishClipboardRead('late paste'));
    assert.deepEqual(await lines.allTextContents(), ['yXYZ two', 'three four']);

    await page.reload();
    await openShortcuts();
    assert.equal(await clipboard.isChecked(), true);
    await clipboard.uncheck();
    await page.keyboard.press('Escape');
    await editor.click();
    await keys('gg0yy');
    assert.equal(await readClipboard(), 'external');
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('normal paste offers basic and advanced formats, remembers choices, and supports shortcuts', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      if (localStorage.getItem('lode.sample-notes.v1.Start here.md') === null) {
        localStorage.setItem('lode.sample-notes.v1.Start here.md', 'Start of note');
      }
    });
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('button', { name: 'Command palette', exact: true }).click();
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByRole('button', { name: 'Commands', exact: true }).click();
    await palette.getByRole('combobox', { name: 'Search the command palette' }).fill('Switch to Source');
    const source = palette.getByRole('option').filter({ hasText: 'Switch to Source' });
    if (await source.isEnabled()) await source.click();
    else await page.keyboard.press('Escape');

    const editor = page.getByRole('textbox', { name: 'Markdown editor', exact: true });
    const menu = page.getByRole('listbox', { name: 'Paste options' });
    const option = (name) => menu.getByRole('option', { name, exact: true });
    const popup = page.locator('.paste-options-menu');
    const advanced = popup.getByRole('button', { name: 'Advanced', exact: true });
    const advancedOption = (name) => popup.getByRole('listbox', { name: 'Advanced paste formats' }).getByRole('option', { name, exact: true });
    const content = async () => (await editor.locator('.cm-line').allTextContents()).join('\n');
    const paste = (formats) => editor.evaluate((element, formats) => {
      const clipboardData = new DataTransfer();
      for (const [type, text] of Object.entries(formats)) clipboardData.setData(type, text);
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
      return [...element.querySelectorAll('.cm-line')].map((line) => line.textContent).join('\n');
    }, formats);
    const reset = async (text) => {
      await editor.click();
      await editor.press('Control+Home');
      await editor.press('Control+Shift+End');
      await editor.press('Backspace');
      await page.keyboard.insertText(text);
      assert.equal(await content(), text);
    };

    const openSettings = page.getByRole('button', { name: 'Settings', exact: true });
    const editorSettings = page.getByRole('dialog', { name: 'Editor', exact: true });
    const setting = editorSettings.getByRole('switch', { name: 'Show paste options' });
    const toggleSettings = editorSettings.getByRole('button', { name: 'Close dialog', exact: true });
    await openSettings.click();
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Editor', exact: true }).click();
    assert.equal(await setting.isChecked(), true);
    await toggleSettings.click();
    await reset('Outside ');
    await paste({ 'text/plain': 'text' });
    await menu.waitFor();
    assert.equal(await content(), 'Outside text');
    await editor.press('Escape');
    await reset('Before after');
    await editor.press('Home');
    for (let index = 0; index < 'Before '.length; index++) await editor.press('ArrowRight');
    const url = 'https://example.com/topic';
    await paste({ 'text/uri-list': `# Copied link\r\n${url}` });
    await menu.waitFor();
    assert.equal(await content(), `Before ${url}after`);
    assert.equal(await option('HTML source').count(), 0);
    for (let index = 0; index < 3; index++) await editor.press('ArrowDown');
    assert.equal(await option('Markdown link').getAttribute('aria-selected'), 'true');
    await editor.press('Enter');
    await menu.waitFor({ state: 'hidden' });
    assert.equal(await content(), `Before [example.com](${url})after`);

    await reset('Before ');
    const rich = '<p>Rich <strong>text</strong><br>Second line</p>';
    assert.match(await paste({ 'text/html': rich }), /Rich \*\*text\*\*/);
    await menu.waitFor();
    await option('Paste as HTML').waitFor();
    await option('Code block').waitFor();
    assert.equal(await advancedOption('HTML source').count(), 0);
    await advanced.click();
    await advancedOption('HTML source').waitFor();
    assert.match(await content(), /Rich \*\*text\*\*/);
    await option('Plain text').click();
    await menu.waitFor({ state: 'hidden' });
    assert.equal(await content(), 'Before Rich text\nSecond line');

    for (const [html, expected] of [
      ['<ul><li>[ ] Snap zoom</li><li>[x] Done</li></ul>', /- +\[ \] Snap zoom\n- +\[x\] Done/],
      ['<p>- [ ] Rename</p>', /- \[ \] Rename/],
      ['<h3>[Beta] file_name</h3><p>C:\\Notes\\file_name, 2 * 3</p>', /### \[Beta\] file_name\n\nC:\\Notes\\file_name, 2 \* 3/],
      ['<p><a href="https://example.org">my_link</a> <code>[ ] x_y</code></p>', /\[my_link\]\(https:\/\/example.org\) `\[ \] x_y`/],
      ['<p>*literal* [label](url)</p>', /\\\*literal\\\* \\\[label\\\]\(url\)/],
    ]) {
      await reset('');
      assert.match(await paste({ 'text/html': html }), expected);
      await editor.press('Escape');
    }

    await reset('');
    assert.equal(await paste({
      'text/html': '<h1>15. Behavioral Interview Questions</h1><p>15. This is a paragraph.</p>',
      'text/plain': '15. Behavioral Interview Questions\n15. This is a paragraph.',
    }), '# 15. Behavioral Interview Questions\n\n15\\. This is a paragraph.\n');
    await editor.press('Escape');

    await reset('');
    assert.equal(await paste({
      'text/html': '<p><strong>1. INTAKE AND INITIAL ISSUE MAP</strong></p><p>Details below.</p>',
      'text/plain': '1. INTAKE AND INITIAL ISSUE MAP\nDetails below.',
    }), '**1. INTAKE AND INITIAL ISSUE MAP**\n\nDetails below.');
    await editor.press('Escape');

    await reset('');
    const numberedMarkdown = '1. First item\nDetails below.';
    assert.equal(await paste({ 'text/plain': numberedMarkdown }), numberedMarkdown);
    await editor.press('Escape');
    await editor.press('Control+Home');
    await editor.press('End');
    await editor.press('ArrowLeft');
    await editor.press('Enter');
    assert.doesNotMatch(await content(), /\n\s*2\./);

    await reset('');
    assert.equal(await paste({ 'text/plain': numberedMarkdown }), numberedMarkdown);
    await editor.press('Escape');
    await editor.press('Control+Home');
    await editor.press('End');
    await editor.press('Enter');
    assert.equal(await content(), '1. First item\n2. \nDetails below.');

    await reset('Before ');
    await paste({ 'text/html': '<em style="font-size: 50px">Rich version</em>', 'text/plain': 'Plain version' });
    await option('Markdown from HTML').waitFor();
    await option('Paste as HTML').click();
    assert.equal(await content(), 'Before <em>Rich version</em>');

    await reset('Before ');
    assert.equal(await paste({ 'text/plain': '<em>HTML source</em>' }), 'Before _HTML source_');
    await option('Plain text').click();
    assert.equal(await content(), 'Before <em>HTML source</em>');

    await reset('Before ');
    await paste({ 'text/plain': '`name`' });
    await advanced.click();
    await advancedOption('Inline code').click();
    assert.equal(await content(), 'Before `` `name` ``');

    await reset('Before ');
    const tableMarkdown = '| Name | Count |\n| --- | --- |\n| Example | 4 |';
    assert.equal(await paste({ 'text/plain': 'Name,Count\nExample,4' }), `Before \n\n${tableMarkdown}\n`);
    await option('Markdown table').waitFor();
    await editor.press('Escape');
    await menu.waitFor({ state: 'hidden' });

    for (const formats of [
      { 'text/plain': 'Name\tCount\r\nExample\t4', 'text/html': '<pre>Name\tCount\nExample\t4</pre>' },
      { 'text/plain': tableMarkdown },
      { 'text/html': '<table><tr><th>Name</th><th>Count</th></tr><tr><td>Example</td><td>4</td></tr></table>' },
    ]) {
      await reset('Before ');
      assert.equal(await paste(formats), `Before \n\n${tableMarkdown}\n`);
    }

    const linkedRow = `| See [Guide \\| FAQ](${url}) | File\\_name |`;
    for (const formats of [
      { 'text/plain': `Name\tDetail\nSee [Guide | FAQ](${url})\tFile_name` },
      { 'text/plain': `| Name | Detail |\n| --- | --- |\n${linkedRow}` },
    ]) {
      await reset('Before ');
      assert.equal(await paste(formats), `Before \n\n| Name | Detail |\n| --- | --- |\n${linkedRow}\n`);
    }
    await reset('Before ');
    assert.equal(await paste({
      'text/plain': 'Name\tDetail\nSee Guide | FAQ\tFile name',
      'text/html': `<table><tr><th>Name</th><th>Detail</th></tr><tr><td>See <a href="${url}">Guide | FAQ</a></td><td>File name</td></tr></table>`,
    }), `Before \n\n| Name | Detail |\n| --- | --- |\n| See [Guide \\| FAQ](${url}) | File name |\n`);

    await reset('Before ');
    const prose = 'Yes, that works.\nNo, thank you.';
    assert.equal(await paste({ 'text/plain': prose }), `Before ${prose}`);

    await paste({ 'text/plain': 'Words' });
    await option('Quote').waitFor();
    await page.keyboard.insertText(' continue');
    await menu.waitFor({ state: 'hidden' });
    assert.match(await content(), /Words continue$/);

    await reset('Before ');
    const wiki = '[[Writing/Paste to Markdown]]';
    await paste({ 'text/plain': wiki });
    await option('Embed project item').click();
    assert.equal(await content(), `Before !${wiki}`);

    await reset('Before ');
    await paste({ 'text/plain': `${url}?utm_source=example&view=full` });
    await advanced.click();
    await advancedOption('Remove tracking parameters').waitFor();
    await popup.getByRole('button', { name: 'Remember next format for URL' }).click();
    await advancedOption('Remove tracking parameters').click();
    assert.equal(await content(), `Before ${url}?view=full`);
    await reset('Before ');
    await paste({ 'text/plain': `${url}?utm_source=again&view=plain` });
    await option('Use normal format').waitFor();
    assert.equal(await content(), `Before ${url}?view=plain`);
    await advanced.click();
    await popup.getByRole('button', { name: 'Turn off paste popup' }).click();
    await menu.waitFor({ state: 'hidden' });
    await page.reload();
    await openSettings.click();
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Editor', exact: true }).click();
    assert.equal(await setting.isChecked(), false);
    await toggleSettings.click();

    await page.getByRole('button', { name: 'Command palette', exact: true }).click();
    await palette.getByRole('button', { name: 'Commands', exact: true }).click();
    await palette.getByRole('combobox', { name: 'Search the command palette' }).fill('Open keyboard shortcuts');
    await palette.getByRole('option').filter({ hasText: 'Open keyboard shortcuts' }).click();
    const search = page.getByRole('searchbox', { name: 'Search keyboard shortcuts' });
    for (const [command, key] of [['Show paste options', '6'], ['Normal paste', '7']]) {
      await search.fill(command);
      await page.getByRole('button', { name: `Change shortcut for ${command}`, exact: true }).click();
      await page.keyboard.press(`ControlOrMeta+Alt+${key}`);
      await page.getByRole('button', { name: `Reset shortcut for ${command}`, exact: true }).waitFor();
    }
    await page.keyboard.press('Escape');
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { readText: async () => 'from clipboard' },
    }));

    await reset('Before ');
    assert.equal(await paste({ 'text/html': '<strong>Markdown</strong>', 'text/plain': 'Markdown' }), 'Before **Markdown**');
    assert.equal(await menu.count(), 0);
    await editor.press('ControlOrMeta+Alt+6');
    await option('Paste as HTML').click();
    assert.equal(await content(), 'Before <strong>Markdown</strong>');
    await editor.press('ControlOrMeta+Alt+6');
    await option('Use normal format').click();
    assert.equal(await content(), 'Before **Markdown**');

    await reset('Before ');
    await editor.press('ControlOrMeta+Alt+7');
    await editor.locator('.cm-line').filter({ hasText: 'Before from clipboard' }).waitFor();
    assert.equal(await menu.count(), 0);
    await editor.press('ControlOrMeta+Alt+6');
    await menu.waitFor();
    await advanced.click();
    await popup.getByRole('button', { name: 'Turn on paste popup' }).click();

    await reset('Before ');
    await editor.press('ControlOrMeta+Shift+v');
    await editor.locator('.cm-line').filter({ hasText: 'Before from clipboard' }).waitFor();
    assert.equal(await menu.count(), 0);
    await editor.press('ControlOrMeta+Alt+6');
    assert.equal(await menu.count(), 0);

    await reset('Before ');
    assert.match(await paste({ 'text/plain': '[{"Name":"Ada","Count":2}]' }), /```json\n\[\{"Name":"Ada","Count":2\}\]\n```/);
    await advanced.click();
    await advancedOption('JSON as Markdown table').click();
    assert.match(await content(), /\| Name \| Count \|[\s\S]*\| Ada \| 2 \|/);

    await reset('Before ');
    await paste({ 'text/plain': 'Reference title', 'text/html': `<a href="${url}">Reference title</a>` });
    await advanced.click();
    await advancedOption('Source citation').click();
    assert.match(await content(), /Source: \[Reference title\]\(https:\/\/example\.com\/topic\)/);

    await reset('Before ');
    await paste({ 'text/plain': 'Review draft\nSend notes' });
    await advanced.click();
    await advancedOption('Task list').click();
    assert.match(await content(), /- \[ \] Review draft\n- \[ \] Send notes/);
  } finally { await browser?.close(); await server.close(); }
});

test('Markdown pairs and fences complete by default and respect the saved toggle', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(8000);
    const url = new URL(server.resolvedUrls.local[0]);
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await page.addInitScript(() => localStorage.setItem('lode.guided-tour.v1', 'seen'));
    await page.goto(url.href);
    const editor = page.getByRole('textbox', { name: 'Markdown editor', exact: true });
    const content = async () => (await editor.locator('.cm-line').allTextContents()).join('\n');
    const reset = async () => {
      await editor.focus();
      await page.keyboard.press('Control+Home');
      await page.keyboard.press('Control+Shift+End');
      await page.keyboard.press('Backspace');
    };

    await reset();
    await page.keyboard.type('(live');
    assert.equal(await content(), '(live)');
    await page.keyboard.type(').');
    assert.equal(await content(), '(live).');
    await page.getByRole('button', { name: 'Command palette', exact: true }).click();
    await page.getByRole('button', { name: 'Commands', exact: true }).click();
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('Switch to Source');
    const source = page.getByRole('option').filter({ hasText: 'Switch to Source' });
    if (await source.isEnabled()) await source.click();
    else await page.keyboard.press('Escape');

    for (const [opening, closing] of [['(', ')'], ['[', ']'], ['{', '}'], ['<', '>'], ['"', '”'], ["'", '’'], ['`', '`']]) {
      await reset();
      await page.keyboard.type(opening);
      assert.equal(await content(), (({ '"': '“', "'": '‘' })[opening] ?? opening) + closing, opening);
      await page.keyboard.press('Backspace');
      assert.equal(await content(), '');
    }
    await page.keyboard.type('Use **bold** and ~~strike~~ and "quotes"');
    assert.equal(await content(), 'Use **bold** and ~~strike~~ and “quotes”');
    await reset();
    await page.keyboard.type('```');
    assert.equal(await content(), '```\n\n```');
    await page.keyboard.type('const x = (');
    assert.equal(await content(), '```\nconst x = (\n```');
    await reset();
    await page.keyboard.insertText('```');
    await page.keyboard.type('single input');
    assert.equal(await content(), '```\nsingle input\n```');

    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Editor', exact: true }).click();
    const toggle = page.getByRole('switch', { name: 'Auto-close Markdown pairs' });
    assert.equal(await toggle.isChecked(), true);
    await toggle.uncheck();
    await page.getByRole('dialog', { name: 'Editor', exact: true }).getByRole('button', { name: 'Close dialog' }).click();
    await reset();
    await page.keyboard.type('(');
    assert.equal(await content(), '(');
    await page.reload();
    await reset();
    await page.keyboard.type('```');
    assert.equal(await content(), '```');
  } finally { await browser?.close(); await server.close(); }
});

test('wiki suggestions follow the latest query and insert a heading with Tab', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const url = new URL(server.resolvedUrls.local[0]);
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', 'Start of note');
      localStorage.setItem('lode.sample-notes.v1.Writing/Paste to Markdown.md', '## Clipboard workflow\n\nUse the clipboard.');
    });
    await page.goto(url.href);
    await page.getByRole('button', { name: 'Command palette', exact: true }).click();
    await page.getByRole('button', { name: 'Commands', exact: true }).click();
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('Switch to Source');
    const source = page.getByRole('option').filter({ has: page.getByText('Switch to Source', { exact: true }) });
    if (await source.isEnabled()) await source.click();
    else await page.keyboard.press('Escape');

    const editor = page.getByRole('textbox', { name: 'Markdown editor', exact: true });
    const menu = page.getByRole('listbox', { name: 'Link suggestions' });
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.type('[[Dai');
    await menu.getByRole('option', { name: /Daily notes/, selected: true }).waitFor();
    for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace');
    await page.keyboard.type('Paste to Markdown#Cli');
    await menu.getByRole('option', { name: /^Clipboard workflow/, selected: true }).waitFor();
    assert.equal(await menu.getByRole('option').count(), 1);
    await page.keyboard.press('Tab');
    await editor.locator('.cm-line').filter({ hasText: '[[Paste to Markdown#clipboard-workflow]]' }).waitFor();

    await page.keyboard.press('Enter');
    await page.keyboard.type('[[Wiki');
    await page.keyboard.press('Escape');
    await menu.waitFor({ state: 'hidden' });
  } finally { await browser?.close(); await server.close(); }
});

test('Live Preview places the caret in the heading the pointer hits', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const url = new URL(server.resolvedUrls.local[0]);
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md',
        'Plain paragraph\n\n# A heading that wraps across multiple rows of text as the available editor width changes, ending here\n\n\n\nUnderlined heading\n==================\n\n\n\nLast paragraph');
    });
    await page.goto(url.href);
    await page.getByRole('button', { name: 'Command palette', exact: true }).click();
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByRole('button', { name: 'Commands', exact: true }).click();
    await palette.getByRole('combobox', { name: 'Search the command palette' }).fill('Switch to Live Preview');
    const livePreview = palette.getByRole('option').filter({ hasText: 'Switch to Live Preview' });
    if (await livePreview.isEnabled()) await livePreview.click();
    else await page.keyboard.press('Escape');

    const editor = page.getByRole('textbox', { name: 'Markdown editor', exact: true });
    const heading = editor.locator('.cm-live-heading').filter({ hasText: 'ending here' });
    await heading.waitFor();
    // Move the rendered headings while leaving their positions in CodeMirror's height map.
    await page.addStyleTag({ content: '.live-editor .cm-content { max-width: 480px; } .cm-live-heading { top: 40px; }' });
    const clickWord = async (line, word) => {
      const point = await line.evaluate((element, word) => {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const offset = node.data.indexOf(word);
          if (offset < 0) continue;
          const range = document.createRange();
          range.setStart(node, offset);
          range.setEnd(node, offset + 1);
          const rect = range.getBoundingClientRect();
          return { x: rect.left + rect.width / 4, y: rect.top + rect.height / 2 };
        }
        throw new Error(`Missing text: ${word}`);
      }, word);
      await page.mouse.click(point.x, point.y);
      await page.keyboard.insertText('!');
    };

    const paragraph = editor.locator('.cm-line').filter({ hasText: 'Plain paragraph' });
    await clickWord(paragraph, 'paragraph');
    assert.equal(await editor.getByText('Plain !paragraph', { exact: true }).count(), 1);

    await clickWord(heading, 'here');
    assert.match(await editor.locator('.cm-live-heading').first().textContent(), /ending !here$/u);

    const setext = editor.locator('.cm-live-heading').filter({ hasText: 'Underlined heading' });
    await clickWord(setext, 'heading');
    assert.equal(await editor.locator('.cm-live-heading').last().textContent(), 'Underlined !heading');
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('Live Preview reveals links only at the caret', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md',
        '[[Daily notes|Plan]] between [Read](https://example.com) [Styled](https://example.org){bold} <https://example.net>');
    });
    await page.goto(server.resolvedUrls.local[0]);
    const line = page.locator('.live-editor .cm-line').filter({ hasText: 'between' });
    const point = await line.evaluate((element) => {
      const text = [...element.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.includes('between'));
      const range = document.createRange();
      range.selectNodeContents(text);
      const rect = range.getBoundingClientRect();
      return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    });
    await page.mouse.click(point.x, point.y);
    assert.equal(await line.textContent(), 'Plan between Read Styled https://example.net');

    await line.locator('.cm-live-link').getByText('Read', { exact: true }).click();
    assert.equal(await line.textContent(), 'Plan between [Read](https://example.com) Styled https://example.net');

    await line.locator('.cm-live-link').getByText('Styled', { exact: true }).click();
    assert.equal(await line.textContent(), 'Plan between Read [Styled](https://example.org){bold} https://example.net');

    await page.keyboard.press('Home');
    assert.equal(await line.textContent(), '[[Daily notes|Plan]] between Read Styled https://example.net');

    await page.keyboard.press('End');
    assert.equal(await line.textContent(), 'Plan between Read Styled <https://example.net>');
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('Live Preview renders bullets while typing a list item', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', 'Shopping list\n');
    });
    await page.goto(server.resolvedUrls.local[0]);
    const lines = page.locator('.live-editor .cm-line');
    const item = lines.nth(1);
    const marker = item.locator('.cm-live-editing-bullet');
    await item.click();
    await page.keyboard.type('- A');
    assert.equal(await item.textContent(), '- A');
    assert.match(await marker.evaluate((element) => getComputedStyle(element, '::before').content), /^"•"/);

    await page.keyboard.type('pples');
    assert.equal(await item.textContent(), '- Apples');
    await marker.waitFor();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowLeft');
    assert.equal(await item.textContent(), '- Apples');
    await marker.waitFor({ state: 'detached' });
    await page.keyboard.press('End');
    await marker.waitFor();

    await page.keyboard.press('Enter');
    await page.keyboard.type('Bananas');
    assert.equal(await lines.nth(2).textContent(), '- Bananas');
    await lines.nth(2).locator('.cm-live-editing-bullet').waitFor();
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('fold arrows are optional and heading arrows appear on hover in Live Preview', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const url = new URL(server.resolvedUrls.local[0]);
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', 'Intro\n\n## Section\n\nSection body\n\nSetext heading\n--------------\n\nSetext body\n\n## Empty');
    });
    await page.goto(url.href);
    const choose = async (scope, name) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('button', { name: scope, exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      const option = page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) });
      if (await option.isEnabled()) await option.click();
      else await page.keyboard.press('Escape');
    };
    const switchMode = (name) => choose('Commands', name);
    await switchMode('Switch to Live Preview');

    const editor = page.getByRole('textbox', { name: 'Markdown editor', exact: true });
    const intro = editor.getByText('Intro', { exact: true });
    const headings = editor.locator('.cm-live-heading');
    const heading = headings.filter({ hasText: 'Section' });
    const arrow = heading.locator('.cm-heading-fold');
    const body = editor.getByText('Section body', { exact: true });
    const gutter = page.locator('.cm-foldGutter');
    const opacity = () => arrow.evaluate((button) => getComputedStyle(button).opacity);

    await heading.hover();
    assert.equal(await arrow.count(), 0);
    assert.equal(await gutter.count(), 0);
    await heading.click();
    const foldShortcut = process.platform === 'darwin' ? 'Meta+Alt' : 'Control+Shift';
    await page.keyboard.press(`${foldShortcut}+BracketLeft`);
    await body.waitFor({ state: 'detached' });
    await page.keyboard.press(`${foldShortcut}+BracketRight`);
    await body.waitFor();

    await page.getByRole('button', { name: 'Layout', exact: true }).click();
    const showArrows = page.getByRole('checkbox', { name: 'Fold arrows', exact: true });
    assert.equal(await showArrows.isChecked(), false);
    await page.getByRole('checkbox', { name: 'Line numbers', exact: true }).check();
    await showArrows.check();
    await gutter.waitFor();
    await page.reload();

    await intro.click();
    assert.equal(await opacity(), '0');
    await heading.hover();
    assert.equal(await opacity(), '1');
    assert.ok((await arrow.boundingBox()).x < (await heading.boundingBox()).x);
    assert.equal(await headings.filter({ hasText: 'Empty' }).locator('.cm-heading-fold').count(), 0);
    await page.locator('.cm-foldGutter .cm-heading-gutter .fold-marker').first().waitFor({ state: 'hidden' });

    await heading.click();
    await heading.filter({ hasText: '## Section' }).waitFor();
    await arrow.waitFor({ state: 'detached' });
    await intro.click();
    await arrow.click();
    await body.waitFor({ state: 'detached' });
    assert.equal(await arrow.getAttribute('aria-expanded'), 'false');
    await intro.hover();
    assert.equal(await opacity(), '0');
    await heading.hover();
    assert.equal(await opacity(), '1');
    await arrow.click();
    await body.waitFor();
    assert.equal(await arrow.getAttribute('aria-expanded'), 'true');

    const setext = headings.filter({ hasText: 'Setext heading' });
    const setextArrow = setext.locator('.cm-heading-fold');
    const setextBody = editor.getByText('Setext body', { exact: true });
    await setextArrow.click();
    await setextBody.waitFor({ state: 'detached' });
    await setext.waitFor();
    await setextArrow.click();
    await setextBody.waitFor();

    await switchMode('Switch to Source');
    await editor.getByText('## Section', { exact: true }).waitFor();
    await gutter.locator('[title="Fold line"]').first().click();
    await body.waitFor({ state: 'detached' });

    await page.getByRole('button', { name: 'Appearance', exact: true }).click();
    await page.getByRole('tab', { name: 'Typography', exact: true }).click();
    const typographyArrows = page.getByRole('checkbox', { name: 'Show fold arrows', exact: true });
    assert.equal(await typographyArrows.isChecked(), true);
    await typographyArrows.uncheck();
    await gutter.waitFor({ state: 'detached' });
    await page.locator('.cm-lineNumbers').waitFor();
    assert.equal(await body.count(), 0);
    await page.keyboard.press('Escape');
    await editor.locator('.cm-foldPlaceholder').click();
    await body.waitFor();

    const foldSection = async () => {
      await editor.getByText('## Section', { exact: true }).click();
      await page.keyboard.press(`${foldShortcut}+BracketLeft`);
      await editor.locator('.cm-foldPlaceholder').waitFor();
      await body.waitFor({ state: 'detached' });
    };
    const reopenEditor = async () => {
      await switchMode('Switch to Read');
      await editor.waitFor({ state: 'detached' });
      await switchMode('Switch to Source');
    };
    await foldSection();
    await choose('Notes', 'Daily notes');
    await page.getByRole('tab', { name: 'Daily notes', selected: true }).waitFor();
    assert.equal(await editor.locator('.cm-foldPlaceholder').count(), 0);
    await page.getByRole('tab', { name: 'Start here', exact: true }).click();
    await editor.locator('.cm-foldPlaceholder').waitFor();
    await reopenEditor();
    await editor.locator('.cm-foldPlaceholder').waitFor();
    await body.waitFor({ state: 'detached' });
    await page.reload();
    await editor.locator('.cm-foldPlaceholder').waitFor();
    await body.waitFor({ state: 'detached' });

    await intro.click();
    await page.keyboard.press('Home');
    await page.keyboard.insertText('Edited ');
    await reopenEditor();
    await editor.getByText('Edited Intro', { exact: true }).waitFor();
    await editor.locator('.cm-foldPlaceholder').waitFor();
    await body.waitFor({ state: 'detached' });

    await editor.locator('.cm-foldPlaceholder').click();
    await reopenEditor();
    await body.waitFor();
    await foldSection();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Editor', exact: true }).click();
    const remember = page.getByRole('switch', { name: 'Remember folded sections' });
    assert.equal(await remember.isChecked(), true);
    await remember.uncheck();
    await page.keyboard.press('Escape');
    await reopenEditor();
    await body.waitFor();
    await foldSection();
    await reopenEditor();
    await body.waitFor();
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('Live Preview code panels write Markdown and share note undo history', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(8000);
    const url = new URL(server.resolvedUrls.local[0]);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    const note = 'lode.sample-notes.v1.Start here.md';
    const original = ['Before', '', '```js example', 'const value = 1;', '```', '', '~~~', '~~~', '', 'After'].join('\n');
    await page.addInitScript(({ note, original }) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      if (localStorage.getItem(note) === null) localStorage.setItem(note, original);
    }, { note, original });
    await page.goto(url.href, { timeout: 30000 });
    const switchToLive = async () => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Commands', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill('Switch to Live Preview');
      const option = page.getByRole('option').filter({ hasText: 'Switch to Live Preview' });
      if (await option.isEnabled()) await option.click();
      else await page.keyboard.press('Escape');
    };
    await switchToLive();
    const panels = page.locator('.cm-live-code-panel');
    const first = panels.first();
    const input = first.getByRole('textbox', { name: 'Code block', exact: true });
    const language = first.getByRole('combobox', { name: 'Code language' });
    await first.locator('.hljs-keyword').getByText('const').waitFor();
    assert.equal(await language.inputValue(), 'js');
    assert.equal(await input.evaluate((element) => getComputedStyle(element).resize), 'none');
    const code = 'const value = 2;\n```\n';
    await input.fill(code);
    assert.equal(await input.inputValue(), code);
    await input.press('ControlOrMeta+z');
    assert.equal(await input.inputValue(), 'const value = 1;');
    await input.press('ControlOrMeta+Shift+z');
    assert.equal(await input.inputValue(), code);
    await language.click();
    const options = first.getByRole('option');
    assert.equal(await options.first().textContent(), 'Plain text');
    await language.pressSequentially('no-such-language');
    assert.equal(await language.inputValue(), 'no-such-language');
    assert.deepEqual(await options.allTextContents(), ['Plain text']);
    await options.first().click();
    assert.equal(await language.inputValue(), 'Plain text');
    await language.press('ControlOrMeta+z');
    assert.equal(await language.inputValue(), 'js');
    await language.click();
    await language.pressSequentially('ts');
    assert.equal(await options.first().textContent(), 'Plain text');
    await first.getByRole('option', { name: 'typescript', exact: true }).waitFor();
    await language.press('Enter');
    assert.equal(await language.inputValue(), 'typescript');
    await language.press('ControlOrMeta+z');
    assert.equal(await language.inputValue(), 'js');
    await language.press('ControlOrMeta+Shift+z');
    await first.getByRole('button', { name: 'Copy code' }).click();
    await first.getByRole('status').getByText('Copied').waitFor();
    assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replaceAll('\r\n', '\n'), code);
    const empty = panels.nth(1).getByRole('textbox', { name: 'Code block', exact: true });
    await empty.fill('fresh');
    const saved = ['Before', '', '````typescript example', code, '````', '', '~~~', 'fresh', '~~~', '', 'After'].join('\n');
    await page.waitForFunction(({ note, saved }) => localStorage.getItem(note) === saved, { note, saved });
    await empty.press('Escape');
    const editor = page.getByRole('textbox', { name: 'Markdown editor', exact: true });
    await editor.locator('.cm-line').getByText('fresh', { exact: true }).waitFor();
    await editor.press('ControlOrMeta+z');
    await page.waitForFunction(({ note, saved }) => localStorage.getItem(note) === saved.replace('~~~\nfresh\n~~~', '~~~\n~~~'), { note, saved });
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('Touch table selection, RTL handles and keyboard viewport navigation', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 390, height: 800 }, hasTouch: true });
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', 'Touch\n\n| اسم | عدد |\n| --- | --- |\n| 1 | 2 |\n| 3 | 4 |\n');
    });
    await page.goto(server.resolvedUrls.local[0]);
    page.setDefaultTimeout(10000);
    const root = page.locator('.cm-live-table').first();
    await root.locator('.cm-table-expand').tap();
    assert.equal(await root.locator('table').evaluate(el => getComputedStyle(el).direction), 'rtl');
    const cells = root.locator('td');
    const touch = await page.context().newCDPSession(page);
    const send = async (type, target) => {
      const rect = await target?.boundingBox();
      await touch.send('Input.dispatchTouchEvent', { type, touchPoints: rect ?
        [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 }] : [] });
    };
    await send('touchStart', cells.first());
    await root.locator('.cm-table-grip.end').waitFor();
    await send('touchEnd');
    await send('touchStart', root.locator('.cm-table-grip.end'));
    await send('touchMove', cells.last());
    await send('touchEnd');
    assert.equal(await root.locator('.cm-live-table-selected').count(), 4);
    assert.equal(await root.getByRole('status').textContent(), '4 selected. Row 2, column 2');
    const bar = root.locator('.cm-table-actions');
    await bar.getByText('Column', { exact: true }).tap();
    await bar.getByText('Insert column to the right').waitFor();
    await bar.getByText('Done').tap();
    await cells.first().tap();
    await page.setViewportSize({ width: 390, height: 380 });
    await bar.getByText('Next').tap();
    await cells.nth(1).locator('textarea:focus').waitFor();
    assert.ok((await bar.boundingBox()).y < 340);
    await bar.getByText('Done').tap();
    await page.setViewportSize({ width: 390, height: 800 });
    await bar.getByText('Toggle fullscreen').tap();
    assert.equal(await root.evaluate(el => el.matches(':popover-open')), false);
    await cells.first().scrollIntoViewIfNeeded();
    await cells.first().tap({ trial: true });
    await send('touchStart', cells.first());
    await root.locator('.cm-table-grip.start').waitFor();
    await send('touchEnd');
    await bar.getByText('Row', { exact: true }).tap();
    await bar.getByText('Insert row below').tap();
    await root.locator('tbody tr').nth(2).waitFor();
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('Live Preview tables stay rendered while editing, resizing, and leaving the table', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const url = new URL(server.resolvedUrls.local[0]);
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
        localStorage.setItem('lode.sample-notes.v1.Start here.md', 'Table notes');
    });
    await page.goto(url.href, { timeout: 60000 });
    page.setDefaultTimeout(10000);
    const command = async (name) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('button', { name: 'Commands', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      const option = page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) });
      if (await option.isEnabled()) await option.click();
      else await page.keyboard.press('Escape');
    };
    await command('Switch to Live Preview');
    const editor = page.getByRole('textbox', { name: 'Markdown editor', exact: true });
    const lines = editor.locator('.cm-line');
    const intro = lines.getByText('Table notes', { exact: true });
    await intro.click();
    await command('Insert table');
    await page.getByRole('dialog', { name: 'Insert table' }).getByRole('button', { name: '3 columns × 3 rows' }).click();

    const table = editor.getByRole('table');
    const cellInput = (name) => editor.getByRole('textbox', { name, exact: true });
    const first = cellInput('Header, column 1');
    await first.and(page.locator(':focus')).waitFor();
    assert.equal(await table.getByRole('row').count(), 3);
    assert.equal(await table.getByRole('columnheader').count(), 3);
    await first.pressSequentially('**Name** | label');
    assert.equal(await first.inputValue(), '**Name** | label');
    assert.equal(await lines.filter({ hasText: /\| ---/ }).count(), 0);
    await first.press('Tab');
    const second = cellInput('Header, column 2');
    await second.and(page.locator(':focus')).waitFor();
    await table.locator('strong').getByText('Name', { exact: true }).waitFor();
    await second.fill('Temporary');
    await second.press('ControlOrMeta+z');
    assert.equal(await second.inputValue(), '');
    await intro.click();
    await second.waitFor({ state: 'detached' });

    const menuItem = (name) => page.getByRole('menuitem', { name, exact: true });
    const middle = table.locator('tbody tr').first().locator('td').nth(1);
    await middle.click({ button: 'right' });
    await menuItem('Insert rows').click();
    await menuItem('Insert row below').click();
    await cellInput('Row 2, column 2').fill('Target');
    await middle.click({ button: 'right' });
    await menuItem('Insert columns').click();
    await menuItem('Insert column to the left').click();
    const target = table.getByText('Target', { exact: true });
    assert.equal(await target.evaluate((node) => node.closest('td').cellIndex), 2);
    await middle.click({ button: 'right' });
    await menuItem('Delete column').click();
    assert.equal(await target.evaluate((node) => node.closest('td').cellIndex), 1);
    await target.click({ button: 'right' });
    await menuItem('Delete row').click();
    assert.equal(await target.count(), 0);
    await intro.click();

    const options = editor.getByRole('button', { name: 'Table options' });
    const grip = table.locator('th .cm-live-table-resizer').first();
    const widths = () => table.locator('th').evaluateAll(cells => cells.map(cell => cell.offsetWidth));
    const initial = await widths();
    const boundary = await grip.boundingBox();
    await page.mouse.move(boundary.x + 4, boundary.y + 10);
    await page.mouse.down();
    await page.mouse.move(boundary.x + 84, boundary.y + 10, { steps: 5 });
    await page.mouse.up();
    const resized = await widths();
    assert.ok(Math.abs(resized[0] - initial[0] - 80) < 3);
    await command('Switch to Source');
    await command('Switch to Live Preview');
    await grip.waitFor();
    assert.deepEqual(await widths(), resized);
    const scroll = editor.locator('.cm-live-table-scroll');
    const box = await scroll.boundingBox();
    await page.mouse.move(box.x + 40, box.y + 30);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width + 40, box.y + 30, { steps: 6 });
    await page.waitForFunction(() => document.querySelector('.cm-live-table-scroll').scrollLeft > 0);
    await page.mouse.up();
    await scroll.evaluate(node => { node.scrollLeft = 0; });
    await grip.dblclick();
    assert.ok((await widths())[0] < resized[0]);
    await options.click();
    await editor.getByText('Distribute columns evenly').click();
    const even = await widths();
    assert.ok(Math.max(...even) - Math.min(...even) <= 1);
    await options.click();
    await editor.getByText('Fit table to editor width').click();
    await options.click();
    await editor.getByRole('button', { name: 'Add row', exact: true }).click();
    await cellInput('Row 3, column 1').and(page.locator(':focus')).waitFor();
    assert.equal(await table.getByRole('row').count(), 4);
    await options.click();
    await editor.getByRole('button', { name: 'Add column', exact: true }).click();
    await cellInput('Header, column 4').and(page.locator(':focus')).waitFor();
    assert.equal(await table.getByRole('columnheader').count(), 4);

    await options.click();
    await editor.getByRole('button', { name: 'Remove row', exact: true }).click();
    await editor.getByRole('spinbutton', { name: 'Rows to remove from the bottom' }).fill('2');
    await editor.getByRole('button', { name: 'Remove', exact: true }).click();
    assert.equal(await table.getByRole('row').count(), 2);
    await options.click();
    await editor.getByRole('button', { name: 'Remove column', exact: true }).click();
    const columns = editor.getByRole('spinbutton', { name: 'Columns to remove from the right' });
    await editor.getByRole('button', { name: 'Increase count' }).click();
    assert.equal(await columns.inputValue(), '2');
    await columns.press('Enter');
    assert.equal(await table.getByRole('columnheader').count(), 2);

    await table.getByRole('cell').last().click();
    const last = cellInput('Row 1, column 2');
    await last.fill('Last cell');
    await last.press('Enter');
    await editor.and(page.locator(':focus')).waitFor();
    await page.keyboard.insertText('Below the table');
    await lines.getByText('Below the table', { exact: true }).waitFor();
    assert.equal(await table.getByRole('row').count(), 2);

    const pastePreview = page.getByRole('dialog', { name: 'Paste into table', exact: true });
    const pasteGrid = (target, text) => target.evaluate((element, data) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', data);
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    }, text);
    const editorSettings = page.getByRole('dialog', { name: 'Editor', exact: true });
    const previewSetting = editorSettings.getByRole('switch', { name: 'Preview table pastes' });
    const openEditorSettings = async () => {
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Editor', exact: true }).click();
    };
    const closeEditorSettings = () => editorSettings.getByRole('button', { name: 'Close dialog' }).click();
    await openEditorSettings();
    assert.equal(await previewSetting.isChecked(), false);
    await previewSetting.check();
    await closeEditorSettings();
    for (const action of ['Cancel', 'Apply paste']) {
      await table.getByRole('cell', { name: 'Last cell', exact: true }).click();
      await pasteGrid(last, 'Edited\tExtra\nNext\tTail');
      await pastePreview.getByText('1 cell to overwrite · 1 new row · 1 new column', { exact: true }).waitFor();
      await pastePreview.getByRole('row', { name: /Row 1, column 2 Last cell Edited/ }).waitFor();
      await pastePreview.getByRole('row', { name: /Row 2, column 3 New cell Tail/ }).waitFor();
      await pastePreview.getByRole('button', { name: action, exact: true }).click();
      await pastePreview.waitFor({ state: 'hidden' });
    }
    await table.getByRole('cell', { name: 'Tail', exact: true }).waitFor();
    assert.equal(await table.getByRole('columnheader').count(), 3);
    assert.equal(await table.getByRole('row').count(), 3);
    await page.keyboard.press('ControlOrMeta+z');
    await table.getByRole('cell', { name: 'Last cell', exact: true }).waitFor();
    assert.equal(await table.getByRole('columnheader').count(), 2);
    assert.equal(await table.getByRole('row').count(), 2);

    await openEditorSettings();
    await previewSetting.uncheck();
    await closeEditorSettings();
    await command('Switch to Source');
    await lines.filter({ hasText: '**Name** \\| label' }).waitFor();
    await lines.filter({ hasText: /\|\s+\| Last cell\s+\|/ }).click();
    await page.keyboard.press('End');
    await pasteGrid(editor, 'Edited\tExtra\nNext\tTail');
    await pastePreview.getByRole('button', { name: 'Apply paste' }).click();
    await lines.filter({ hasText: /\| Next\s+\| Tail\s+\|/ }).waitFor();
    assert.equal(await pastePreview.isVisible(), false);
    await page.keyboard.press('ControlOrMeta+z');
    await lines.filter({ hasText: /\|\s+\| Last cell\s+\|/ }).waitFor();
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      configurable: true, value: { readText: async () => 'CSV value,Extra\nNext,Tail' },
    }));
    await command('Paste into table…');
    await pastePreview.getByRole('row', { name: /Row 1, column 2 Last cell CSV value/ }).waitFor();
    await page.keyboard.press('Escape');
    await pastePreview.waitFor({ state: 'hidden' });
    await lines.getByText('Below the table', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.insertText('\n\n> [!note] Existing table\n>\n> | Header |\n> | --- |\n> | Inside |');
    await lines.filter({ hasText: '| Inside |' }).waitFor();
    await intro.click();
    await command('Switch to Live Preview');
    await editor.getByRole('cell', { name: 'Inside', exact: true }).click();
    const inside = cellInput('Row 1, column 1');
    await inside.and(page.locator(':focus')).waitFor();
    await inside.fill('Edited inside a callout');
    await intro.click();
    await editor.getByRole('cell', { name: 'Edited inside a callout', exact: true }).waitFor();

    await command('Switch to Source');
    await editor.press('Control+End');
    await page.keyboard.insertText('\n\n| First | Second |\n| --- |\n| Keep | All | Values |');
    const malformed = lines.filter({ hasText: '| Keep | All | Values |' });
    await malformed.waitFor();
    await command('Repair table');
    await lines.filter({ hasText: /\| Keep\s+\| All\s+\| Values \|/ }).waitFor();
    await page.keyboard.press('ControlOrMeta+z');
    await malformed.waitFor();
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('Live Preview table saves preserve exact Markdown while a cell is active', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(8000);
    const url = new URL(server.resolvedUrls.local[0]);
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    const note = 'lode.sample-notes.v1.Start here.md';
    const original = [
      'Before the table', '', '| Status  |Details |', '| :--- | ---: |',
      '| Draft   |  **A** \\| B |', '|Keep|Tail|', '', 'After the table', '',
    ].join('\n');
    const saved = original.replace('Draft', 'Ready \\| reviewed \\| final');
    await page.addInitScript(({ note, original }) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem(note, original);
    }, { note, original });
    await page.clock.install();
    await page.goto(url.href, { timeout: 30000 });

    const editor = page.getByRole('textbox', { name: 'Markdown editor', exact: true });
    const table = editor.getByRole('table');
    const draft = table.getByRole('cell', { name: 'Draft', exact: true });
    const input = editor.getByRole('textbox', { name: 'Row 1, column 1', exact: true });
    const focusedInput = input.and(page.locator(':focus'));
    const storedMarkdown = () => page.evaluate((key) => localStorage.getItem(key), note);
    await table.getByRole('cell', { name: 'A | B', exact: true }).waitFor();
    await draft.click();
    await focusedInput.waitFor();

    // Pause the autosave timer so only the keyboard shortcut can persist this edit.
    await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 1000);
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('Ready | reviewed \\| final');
    assert.equal(await input.inputValue(), 'Ready | reviewed \\| final');
    assert.equal(await storedMarkdown(), original);
    await page.keyboard.press('ControlOrMeta+s');
    assert.equal(await storedMarkdown(), saved);
    assert.equal(await focusedInput.count(), 1);
    await page.clock.resume();

    await editor.getByText('Before the table', { exact: true }).click();
    await table.getByRole('cell', { name: 'Ready | reviewed | final', exact: true }).waitFor();
    assert.equal(await table.getByRole('row').count(), 3);
    await page.keyboard.press('ControlOrMeta+z');
    await draft.waitFor();
    await page.keyboard.press('ControlOrMeta+s');
    assert.equal(await storedMarkdown(), original);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('Live Preview table selections copy, paste, and cut through the system clipboard', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, permissions: ['clipboard-read', 'clipboard-write'] });
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', [
        '| A | B | C | D | E |', '| --- | :---: | --- | --- | --- |',
        '| **Alpha** \\| tag | | "quoted" | Omega | Keep source |',
        '| Old 1 | Old 2 | Old 3 | Old 4 | Keep target |', '', 'After the table',
      ].join('\n'));
    });
    await page.goto(server.resolvedUrls.local[0]);
    const table = page.locator('.cm-live-table table');
    const source = table.getByRole('row').nth(1).getByRole('cell');
    const target = table.getByRole('row').nth(2).getByRole('cell');
    const selected = table.locator('.cm-live-table-selected');
    const cellText = (cells) => cells.allTextContents();

    const wrapped = target.nth(4);
    await wrapped.click();
    await page.keyboard.press('Escape');
    assert.deepEqual(await cellText(selected), ['Keep target']);
    await page.keyboard.press('F2');
    const editing = table.locator('.cm-live-table-input');
    assert.equal(await editing.inputValue(), 'Keep target');
    assert.equal(await table.locator('.cm-table-column').count(), 3);
    await page.keyboard.press('Alt+Enter');
    await page.keyboard.type('second');
    await page.keyboard.press('Escape');
    assert.equal(await wrapped.locator('br').count(), 1);
    await page.keyboard.press('F2');
    assert.equal(await editing.inputValue(), 'Keep target\nsecond');
    await editing.fill('Keep target');
    await page.evaluate(() => localStorage.setItem('lode.table-navigation.v1', JSON.stringify({ Enter: 'right', Tab: 'stay', append: true })));
    await editing.press('Enter');
    assert.equal(await table.getByRole('row').count(), 4);
    assert.equal(await editing.getAttribute('aria-label'), 'Row 3, column 1');
    await editing.press('Tab');
    assert.equal(await editing.count(), 0);
    await page.evaluate(() => localStorage.removeItem('lode.table-navigation.v1'));
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await table.getByRole('row').count(), 3);
    await target.first().click();
    await page.keyboard.press('ControlOrMeta+f');
    const find = page.getByRole('textbox', { name: 'Find in table', exact: true });
    await find.fill('old');
    assert.equal(await table.locator('.cm-table-match').textContent(), 'Old 1');
    await find.press('Enter');
    assert.equal(await table.locator('.cm-table-match').textContent(), 'Old 2');
    await page.getByRole('textbox', { name: 'Replace with', exact: true }).fill('New');
    await page.getByRole('button', { name: 'Replace all', exact: true }).click();
    assert.deepEqual(await cellText(target), ['New 1', 'New 2', 'New 3', 'New 4', 'Keep target']);
    await page.keyboard.press('Escape');
    await target.first().click();
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('Escape');
    assert.deepEqual(await cellText(target), ['Old 1', 'Old 2', 'Old 3', 'Old 4', 'Keep target']);
    const rows = table.locator('.cm-live-table-row-handle');
    const columns = table.locator('.cm-live-table-column-handle');
    const menuItem = name => page.getByRole('menuitem', { name, exact: true });
    await page.getByRole('button', { name: 'Append row' }).click();
    assert.equal(await rows.count(), 4);
    await rows.nth(1).click();
    await rows.nth(2).click({ modifiers: ['Shift'] });
    await source.nth(2).click({ button: 'right' });
    assert.equal(await selected.count(), 10);
    assert.equal(await menuItem('Insert columns').count(), 0);
    await menuItem('Duplicate selected rows').click();
    assert.equal(await rows.count(), 6);
    await page.keyboard.press('ControlOrMeta+z');
    await columns.nth(1).click();
    await columns.nth(2).click({ modifiers: ['Shift'] });
    await target.nth(1).click({ button: 'right' });
    assert.equal(await menuItem('Insert rows').count(), 0);
    await menuItem('Delete selected columns').click();
    assert.equal(await columns.count(), 3);
    await page.keyboard.press('ControlOrMeta+z');
    await rows.nth(1).click();
    await page.keyboard.press('ControlOrMeta+a');
    await target.nth(2).click({ button: 'right' });
    await menuItem('Table options').waitFor();
    assert.equal(await selected.count(), 20);
    assert.equal(await menuItem('Delete selected columns').count(), 0);
    await page.keyboard.press('Escape');
    assert.equal(await selected.count(), 20);
    await rows.nth(2).click();
    assert.equal(await selected.count(), 5);
    await page.keyboard.press('ControlOrMeta+b');
    assert.equal(await target.locator('strong').count(), 5);
    assert.equal(await selected.count(), 5);
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await target.locator('strong').count(), 0);
    for (const host of ['one', 'two']) {
      await rows.nth(2).click();
      page.once('dialog', dialog => dialog.accept(`https://${host}.example`));
      await page.keyboard.press('ControlOrMeta+Alt+k');
      assert.equal(await target.locator(`a[href^="https://${host}.example"]`).count(), 5);
      assert.equal(await target.first().textContent(), 'Old 1');
    }
    await page.keyboard.press('ControlOrMeta+z');
    await page.keyboard.press('ControlOrMeta+z');
    await rows.nth(2).click();
    await page.keyboard.press('ControlOrMeta+p');
    await page.locator('[data-palette-input]').fill('Uppercase selection');
    await page.keyboard.press('Enter');
    await target.first().getByText('OLD 1', { exact: true }).waitFor({ timeout: 3000 });
    await page.keyboard.press('ControlOrMeta+z');
    await rows.nth(1).click();
    await rows.nth(2).click({ modifiers: ['Shift'] });
    await rows.nth(1).dragTo(rows.nth(3), { targetPosition: { x: 4, y: 22 } });
    assert.equal(await source.first().textContent(), '');
    assert.equal(await selected.count(), 10);
    await page.getByRole('button', { name: 'Table options' }).click();
    await page.getByRole('button', { name: 'Remove empty rows' }).click();
    assert.equal(await rows.count(), 3);
    await rows.nth(2).click();
    await page.keyboard.press('Alt+ArrowUp');
    assert.equal(await source.first().textContent(), 'Old 1');
    await page.keyboard.press('Alt+ArrowDown');
    assert.equal(await target.first().textContent(), 'Old 1');
    await columns.nth(1).click();
    await columns.nth(2).click({ modifiers: ['Shift'] });
    await columns.nth(1).dragTo(columns.nth(4), { targetPosition: { x: 60, y: 4 } });
    assert.deepEqual(await cellText(target), ['Old 1', 'Old 4', 'Keep target', 'Old 2', 'Old 3']);
    await page.keyboard.press('ControlOrMeta+z');
    await rows.nth(1).click();
    await page.getByRole('button', { name: 'Table options' }).click();
    await page.getByRole('button', { name: 'Duplicate rows' }).click();
    assert.equal(await rows.count(), 4);
    await page.keyboard.press('ControlOrMeta+z');
    assert.equal(await rows.count(), 3);
    await rows.first().click();
    await rows.nth(2).click({ modifiers: ['ControlOrMeta'] });
    assert.equal(await selected.count(), 10);
    await rows.first().click({ modifiers: ['Shift'] });
    assert.equal(await selected.count(), 15);
    await columns.nth(1).click();
    await columns.nth(3).click({ modifiers: ['ControlOrMeta'] });
    assert.equal(await selected.count(), 6);
    await page.keyboard.press('ControlOrMeta+i');
    assert.equal(await table.locator('em').count(), 5);
    assert.equal(await selected.locator('em').count(), 5);
    await page.keyboard.press('ControlOrMeta+i');
    assert.equal(await table.locator('em').count(), 0);
    await page.keyboard.press('ControlOrMeta+d');
    assert.deepEqual(await cellText(target), ['Old 1', 'B', 'Old 3', 'D', 'Keep target']);
    await page.keyboard.press('ControlOrMeta+z');
    await rows.nth(2).click();
    await page.keyboard.press('ControlOrMeta+r');
    assert.deepEqual(await cellText(target), Array(5).fill('Old 1'));
    await page.keyboard.press('ControlOrMeta+z');
    await source.first().click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('ControlOrMeta+ArrowRight');
    assert.deepEqual(await cellText(selected), ['"quoted"']);
    await page.keyboard.press('ControlOrMeta+Shift+ArrowRight');
    assert.equal(await selected.count(), 3);
    await page.keyboard.press('Shift+Space');
    assert.equal(await selected.count(), 5);
    await page.keyboard.press('ControlOrMeta+Space');
    assert.equal(await selected.count(), 3);
    await page.keyboard.press('Escape');
    assert.equal(await selected.count(), 0);
    await target.first().click({ modifiers: ['ControlOrMeta'] });
    await page.keyboard.down('Control');
    await source.nth(2).hover();
    await page.mouse.down();
    await target.nth(4).hover();
    await target.nth(3).hover();
    await page.mouse.up();
    await page.keyboard.up('Control');
    assert.deepEqual(await cellText(selected), ['"quoted"', 'Omega', 'Old 1', 'Old 3', 'Old 4']);
    await page.keyboard.press('Escape');
    await target.first().click({ modifiers: ['ControlOrMeta'] });
    await target.nth(2).click({ modifiers: ['ControlOrMeta', 'Shift'] });
    await page.keyboard.type('Test');
    await page.keyboard.press('ControlOrMeta+Enter');
    assert.deepEqual(await cellText(target), ['Test', 'Test', 'Test', 'Old 4', 'Keep target']);
    await page.keyboard.press('Backspace');
    assert.deepEqual(await cellText(target), ['', '', '', 'Old 4', 'Keep target']);
    await page.keyboard.press('ControlOrMeta+z');
    assert.deepEqual(await cellText(selected), ['Test', 'Test', 'Test']);
    await page.keyboard.press('ControlOrMeta+z');
    assert.deepEqual(await cellText(selected), ['Old 1', 'Old 2', 'Old 3']);
    await page.keyboard.press('ControlOrMeta+Shift+z');
    assert.deepEqual(await cellText(selected), ['Test', 'Test', 'Test']);
    await page.keyboard.press('ControlOrMeta+z');
    await target.nth(1).click();
    await target.nth(3).click({ modifiers: ['Shift'] });
    assert.deepEqual(await cellText(selected), ['Old 2', 'Old 3', 'Old 4']);
    await target.nth(2).click({ modifiers: ['ControlOrMeta'] });
    assert.deepEqual(await cellText(selected), ['Old 2', 'Old 4']);
    await page.keyboard.press('Delete');
    assert.deepEqual(await cellText(target), ['Old 1', '', 'Old 3', '', 'Keep target']);
    await page.keyboard.press('ControlOrMeta+z');
    await target.nth(0).click();
    await target.nth(2).click({ modifiers: ['ControlOrMeta'] });
    assert.deepEqual(await cellText(selected), ['Old 1', 'Old 3']);
    const applyPaste = page.getByRole('button', { name: 'Apply paste', exact: true });
    await target.nth(2).click({ button: 'right' });
    assert.equal(await selected.count(), 2);
    await menuItem('Copy as').click();
    await menuItem('CSV').click();
    await page.waitForFunction(async () => await navigator.clipboard.readText() === 'Old 1,,Old 3', null, { timeout: 3000 });
    await source.nth(1).click({ button: 'right' });
    await menuItem('Paste special').click();
    await menuItem('Paste values only').click();
    await applyPaste.click();
    assert.deepEqual(await cellText(source), ['Alpha | tag', 'Old 1', '"quoted"', 'Old 3', 'Keep source']);
    await page.keyboard.press('ControlOrMeta+z');
    await page.evaluate(() => navigator.clipboard.writeText('**Plain**'));
    await target.first().click({ modifiers: ['ControlOrMeta'] });
    await target.nth(2).click({ modifiers: ['Shift'] });
    await target.first().click({ button: 'right' });
    await menuItem('Paste special').click();
    await menuItem('Paste without Markdown formatting').click();
    await applyPaste.click();
    assert.deepEqual(await cellText(target), ['Plain', 'Plain', 'Plain', 'Old 4', 'Keep target']);
    assert.equal(await target.locator('strong').count(), 0);
    await page.keyboard.press('ControlOrMeta+z');
    await target.first().click();
    await target.nth(2).click({ modifiers: ['ControlOrMeta'] });
    await page.keyboard.press('ControlOrMeta+c');
    await page.keyboard.press('Escape');
    await source.nth(1).click({ modifiers: ['ControlOrMeta'] });
    await page.keyboard.press('ControlOrMeta+v');
    await applyPaste.click();
    assert.deepEqual(await cellText(source), ['Alpha | tag', 'Old 1', '"quoted"', 'Old 3', 'Keep source']);
    await page.keyboard.press('ControlOrMeta+z');
    await wrapped.click();
    const editor = wrapped.getByRole('textbox');
    const long = 'Keep target text visible across several wrapped lines while editing this cell.';
    await editor.fill(long);
    await page.keyboard.press('Escape');
    const height = (await wrapped.boundingBox()).height;
    const points = await wrapped.locator('.cm-live-table-value').evaluate((value) => {
      const range = document.createRange();
      return [2, 29].map(offset => {
        range.setStart(value.firstChild, offset);
        range.collapse(true);
        const rect = range.getBoundingClientRect();
        return { x: rect.x, y: rect.y + rect.height / 2 };
      });
    });
    const highlight = async () => {
      await page.mouse.move(points[0].x, points[0].y);
      await page.mouse.down();
      await page.mouse.move(points[1].x, points[1].y, { steps: 10 });
      await page.mouse.up();
    };
    await highlight();
    assert.equal(await page.evaluate(() => getSelection().toString()), long.slice(2, 29));
    await page.keyboard.press('ControlOrMeta+c');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), long.slice(2, 29));
    await page.mouse.click(points[0].x, points[0].y);
    assert.equal(await editor.evaluate(el => el.selectionStart, undefined, { timeout: 2000 }), 2);
    assert.ok(Math.abs((await wrapped.boundingBox()).height - height) < 2);
    assert.ok(await editor.evaluate(el => el.scrollHeight <= el.clientHeight + 1));
    await highlight();
    assert.equal(await editor.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), long.slice(2, 29));
    await editor.fill('Keep target');
    await page.keyboard.press('Escape');

    await source.nth(2).click();
    await target.nth(3).click({ modifiers: ['Shift'] });
    await page.keyboard.press('Delete');
    assert.deepEqual(await cellText(source), ['Alpha | tag', '', '', '', 'Keep source']);
    assert.deepEqual(await cellText(target), ['Old 1', 'Old 2', '', '', 'Keep target']);
    await page.keyboard.press('ControlOrMeta+z');
    assert.deepEqual(await cellText(target), ['Old 1', 'Old 2', 'Old 3', 'Old 4', 'Keep target']);

    await source.nth(3).click();
    await source.nth(0).click({ modifiers: ['Shift'] });
    assert.equal(await selected.count(), 4);
    await page.keyboard.press('ControlOrMeta+c');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '**Alpha** \\| tag\t\t"""quoted"""\tOmega');

    const start = await target.nth(3).boundingBox();
    const end = await target.nth(0).boundingBox();
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2);
    await page.mouse.down();
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 10 });
    await page.mouse.up();
    assert.deepEqual(await cellText(selected), ['Old 1', 'Old 2', 'Old 3', 'Old 4']);
    await page.keyboard.press('ControlOrMeta+v');
    await applyPaste.click();
    await target.locator('strong').getByText('Alpha', { exact: true }).waitFor();
    assert.deepEqual(await cellText(target), ['Alpha | tag', '', '"quoted"', 'Omega', 'Keep target']);

    await page.keyboard.press('ControlOrMeta+a');
    assert.equal(await selected.count(), 15);
    await page.keyboard.press('ControlOrMeta+x');
    assert.ok((await cellText(table.locator('th, td'))).every((value) => !value));
    assert.equal(await table.getByRole('row').count(), 3);
    await page.keyboard.press('ControlOrMeta+z');
    assert.deepEqual(await cellText(target), ['Alpha | tag', '', '"quoted"', 'Omega', 'Keep target']);
    assert.equal(await table.getByRole('columnheader').nth(1).getAttribute('align'), 'center');

    await target.nth(4).click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('ControlOrMeta+x');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'Keep target');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.evaluate(() => navigator.clipboard.writeText('| Replacement | **Last** |'));
    await page.keyboard.press('ControlOrMeta+v');
    await applyPaste.click();
    assert.deepEqual(await cellText(target), ['Alpha | tag', '', '"quoted"', 'Replacement', 'Last']);

    await page.evaluate(() => navigator.clipboard.writeText('One\tTwo\tThree'));
    await page.keyboard.press('ControlOrMeta+v');
    await applyPaste.click();
    const preview = page.getByRole('dialog', { name: 'Paste into table', exact: true });
    await target.getByText('Three', { exact: true }).waitFor();
    assert.equal(await preview.isVisible(), false);
    assert.deepEqual(await cellText(target), ['Alpha | tag', '', '"quoted"', 'One', 'Two', 'Three']);
    assert.equal(await table.getByRole('columnheader').count(), 6);

    await source.nth(3).click();
    await source.nth(0).click({ modifiers: ['Shift'] });
    assert.equal(await selected.count(), 4);
    await page.keyboard.press('ControlOrMeta+c');
    await page.locator('.cm-content').getByText('After the table', { exact: true }).click();
    await page.keyboard.press('End');
    await page.keyboard.press('ControlOrMeta+v');
    await table.nth(1).locator('strong').getByText('Alpha', { exact: true }).waitFor();
    assert.deepEqual(await cellText(table.nth(1).getByRole('columnheader')), ['Alpha | tag', '', '"quoted"', 'Omega']);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('settings expose editor preferences, built-in commands, and contextual keys offline', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const url = new URL(server.resolvedUrls.local[0]);
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await page.addInitScript(() => localStorage.setItem('lode.guided-tour.v1', 'seen'));
    await page.goto(url.href);
    const openSettings = () => page.getByRole('button', { name: 'Settings', exact: true }).click();
    const general = page.getByRole('dialog', { name: 'General', exact: true });
    const editorSettings = page.getByRole('dialog', { name: 'Editor', exact: true });
    const configureFormats = editorSettings.getByRole('button', { name: 'Configure date and time formats' });
    const formats = page.getByRole('dialog', { name: 'Configure date and time formats' });
    const dateFormat = formats.getByLabel('Date format', { exact: true });
    await openSettings();
    assert.equal(await general.getByRole('link', { name: 'General guide' }).getAttribute('href'), 'https://docs.lodenotes.com/settings/general/');
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Editor', exact: true }).click();
    await editorSettings.getByRole('switch', { name: 'Markdown linting' }).check();
    await configureFormats.click();
    const originalFormat = await dateFormat.inputValue();
    await dateFormat.fill('DD/MM/YYYY');
    await formats.getByRole('button', { name: 'Back to settings' }).click();
    await configureFormats.and(page.locator(':focus')).waitFor();
    await configureFormats.click();
    assert.equal(await dateFormat.inputValue(), originalFormat);
    await page.keyboard.press('Escape');
    await configureFormats.and(page.locator(':focus')).waitFor();
    await configureFormats.click();
    await dateFormat.fill('DD/MM/YYYY');
    await formats.getByRole('button', { name: 'Save formats' }).click();
    await configureFormats.and(page.locator(':focus')).waitFor();
    await configureFormats.click();
    assert.equal(await dateFormat.inputValue(), 'DD/MM/YYYY');
    await formats.getByRole('button', { name: 'Close dialog' }).click();
    await page.getByRole('dialog').waitFor({ state: 'hidden' });

    await openSettings();
    const sections = general.getByRole('navigation', { name: 'Settings sections' });
    for (const name of ['Editor', 'Appearance', 'Layout', 'Keyboard shortcuts', 'Project files', 'Backups', 'Official plugins', 'About']) {
      await sections.getByRole('button', { name, exact: true }).click();
      await page.getByRole('dialog', { name, exact: true }).getByRole('button', { name: 'Back to settings' }).click();
      await general.waitFor();
    }
    const startTour = general.getByRole('button', { name: 'Start tour' });
    await startTour.click();
    const tour = page.getByRole('dialog', { name: 'Lode guided tour' });
    await tour.getByRole('heading', { name: 'Open a project', exact: true }).waitFor();
    assert.match(await tour.innerText(), /You’re in the sample project/);
    await tour.getByRole('button', { name: 'Back to settings' }).click();
    await startTour.and(page.locator(':focus')).waitFor();

    await general.getByRole('button', { name: 'Official plugins', exact: true }).click();
    const plugins = page.getByRole('dialog', { name: 'Official plugins', exact: true });
    await plugins.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Dictionary & Thesaurus/ }).waitFor();
    assert.equal(await plugins.getByRole('article').count(), 0);
    await plugins.getByRole('button', { name: 'Close dialog' }).click();
    const findCommand = async (title) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(title);
      return page.getByRole('option', { name: new RegExp(`^${title}(?: |$)`, 'u') });
    };
    await (await findCommand('Disable Clean Paste')).click();
    await page.reload();
    await (await findCommand('Enable Clean Paste')).waitFor();
    await page.keyboard.press('Escape');
    await openSettings();
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Editor', exact: true }).click();
    await editorSettings.getByRole('switch', { name: 'Markdown linting', checked: true }).waitFor();
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Keyboard shortcuts' }).click();
    const search = page.getByRole('searchbox', { name: 'Search keyboard shortcuts' });
    await search.fill('F12');
    const contextual = page.getByRole('list', { name: 'Contextual shortcuts' });
    await contextual.getByText('Pause community themes and CSS snippets', { exact: true }).waitFor();
    assert.equal(await contextual.getByRole('button').count(), 0);
    await search.fill('Inline Properties');
    await page.getByRole('button', { name: 'Change shortcut for Insert inline property example' }).waitFor();
  } finally { await browser?.close(); await server.close(); }
});

test('interface motion defaults to On and respects saved System and Off choices', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 850, height: 800 }, reducedMotion: 'reduce' });
    await page.addInitScript(() => localStorage.setItem('lode.guided-tour.v1', 'seen'));
    await page.goto(server.resolvedUrls.local[0]);

    const openSettings = () => page.getByRole('button', { name: 'Settings', exact: true }).click();
    const animations = page.getByRole('combobox', { name: 'Interface animations' });
    const smoothScrolling = page.getByRole('switch', { name: 'Smooth navigation scrolling' });
    const settingsDialog = page.locator('dialog.settings-dialog[open]');
    const noteTab = page.locator('.note-tab').first();
    const sidebar = page.getByRole('button', { name: 'Toggle project sidebar' });
    const drawer = page.locator('#dock-explorer.drawer');
    const expectDrawer = (name) => page.waitForFunction((name) => {
      const drawer = document.querySelector('#dock-explorer.drawer');
      return drawer && getComputedStyle(drawer).animationName === name;
    }, name);
    const scrollBehavior = () => drawer.locator('.vault-tree').evaluate((tree) => getComputedStyle(tree).scrollBehavior);
    const animationName = (element) => element.evaluate((el) => getComputedStyle(el).animationName);
    const tabTransition = () => noteTab.evaluate((el) => getComputedStyle(el).transitionDuration);
    const expectContextMenu = async (name) => {
      await noteTab.click({ button: 'right' });
      assert.equal(await animationName(page.locator('.context-menu')), name);
      await page.keyboard.press('Escape');
    };

    await openSettings();
    assert.equal(await animations.inputValue(), 'true');
    assert.equal(await animationName(settingsDialog), 'lode-surface-enter');
    await animations.selectOption({ label: 'System' });
    await page.reload();

    await openSettings();
    assert.equal(await animations.inputValue(), 'system');
    assert.equal(await animationName(settingsDialog), 'none');
    await page.getByRole('button', { name: 'Close dialog' }).click();
    assert.equal(await tabTransition(), '0s');
    await expectContextMenu('none');
    await sidebar.click();
    await expectDrawer('none');
    assert.equal(await scrollBehavior(), 'smooth');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expectDrawer('lode-sidebar-enter');
    assert.equal(await tabTransition(), '0.14s');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expectDrawer('none');
    await sidebar.click();

    await openSettings();
    await animations.selectOption({ label: 'On' });
    await page.reload();
    await page.getByRole('textbox', { name: 'Markdown editor', exact: true }).focus();
    await page.waitForFunction(() => {
      const cursor = document.querySelector('.cm-focused .cm-cursorLayer');
      return cursor && getComputedStyle(cursor).animationName !== 'none';
    });
    await sidebar.click();
    await expectDrawer('lode-sidebar-enter');
    assert.equal(await scrollBehavior(), 'smooth');
    await sidebar.click();
    await expectContextMenu('lode-surface-enter');

    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await openSettings();
    assert.equal(await animations.locator('option:checked').textContent(), 'On');
    await animations.selectOption({ label: 'Off' });
    await smoothScrolling.uncheck();
    await page.reload();
    await openSettings();
    assert.equal(await animations.inputValue(), 'false');
    assert.equal(await animationName(settingsDialog), 'none');
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await sidebar.click();
    await expectDrawer('none');
    assert.equal(await scrollBehavior(), 'auto');
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('Ctrl+O, the plus button, and the tab menu open the same file picker with offline contents search', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(20000);
    const url = new URL(server.resolvedUrls.local[0]);
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Writing/Paste to Markdown.md', '# Paste to Markdown\n\nThe silver umbrella is missing.');
    });
    await page.goto(url.href, { waitUntil: 'commit' });
    const dialog = page.getByRole('dialog', { name: 'Command palette' });
    const search = dialog.getByRole('combobox', { name: 'Search the command palette' });
    const tabs = page.locator('.note-tabs');
    const scope = dialog.getByRole('group', { name: 'Search scope' });
    const names = scope.getByRole('button', { name: 'File names', pressed: true });
    const opens = [
      () => page.keyboard.press(process.platform === 'darwin' ? 'Meta+o' : 'Control+o'),
      () => tabs.getByRole('button', { name: 'New tab', exact: true }).click(),
      async () => {
        await tabs.getByRole('button', { name: 'Open files and tab actions', exact: true }).click();
        await tabs.getByRole('button', { name: 'Open file', exact: true }).click();
      },
    ];
    await tabs.getByRole('button', { name: 'New tab', exact: true }).waitFor({ timeout: 60000 });
    for (const open of opens) {
      await open();
      await names.waitFor();
      await dialog.locator('input:focus').waitFor();
      await page.keyboard.type('Paste to Markdown');
      await dialog.getByRole('option', { name: /^Paste to Markdown/ }).waitFor();
      await page.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
    }

    await opens[0]();
    await scope.getByRole('button', { name: 'Search by meaning' }).click();
    await dialog.getByText('Search by meaning requires Lode AI. Download it from Official plugins in Lode Desktop.', { exact: true }).waitFor();
    await search.fill('Paste to Markdown');
    await scope.getByRole('button', { name: 'Attachments' }).click();
    await dialog.getByText('No matches.', { exact: true }).waitFor();
    await scope.getByRole('button', { name: 'Notes', exact: true }).click();
    await dialog.getByRole('option', { name: /^Paste to Markdown/ }).waitFor();
    await search.fill('silver umbrella');
    await dialog.getByText('No matches.', { exact: true }).waitFor();
    await scope.getByRole('button', { name: 'File contents' }).click();
    assert.equal(await search.inputValue(), 'silver umbrella');
    await dialog.getByRole('option', { name: /Paste to Markdown.*silver umbrella/ }).waitFor();
    await scope.getByRole('button', { name: 'File names' }).click();
    await dialog.getByText('No matches.', { exact: true }).waitFor();
    await scope.getByRole('button', { name: 'File contents' }).click();
    await dialog.getByRole('option', { name: /Paste to Markdown.*silver umbrella/ }).waitFor();
    await page.keyboard.press('Enter');
    await page.getByRole('tab', { name: 'Paste to Markdown', selected: true }).waitFor();

    await page.evaluate(() => localStorage.setItem('lode.keyboard.v1', JSON.stringify({ overrides: { commands: 'Mod+o' } })));
    await page.reload();
    await tabs.getByRole('button', { name: 'New tab', exact: true }).waitFor();
    await opens[0]();
    await dialog.getByRole('button', { name: 'Commands', exact: true, pressed: true }).waitFor();
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('the palette jumps to project headings and note symbols and finds linked notes offline', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const url = new URL(server.resolvedUrls.local[0]);
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', '# Start here\n\n[[Writing/Paste to Markdown]]\n\n#active-tag\n\n[[#^clip-check]]');
      localStorage.setItem('lode.sample-notes.v1.Writing/Paste to Markdown.md', [
        '---', 'tags: [frontmatter-only]', '---', '# Paste to Markdown', '', '## Clipboard workflow', '',
        '#symbol-tag [[Daily notes|Plan the day]] ![[Writing/Wiki links|Wiki guide]]', '',
        '> [!tip] Clipboard shortcut', '', '```md', '#code-only', '```', '',
        '## Clipboard workflow', '', 'Second section.', '', 'Check the clipboard first. ^clip-check', '', '```', 'Example ^clip-fake', '```',
      ].join('\n'));
    });
    await page.goto(url.href);
    const dialog = page.getByRole('dialog', { name: 'Command palette' });
    const search = dialog.getByRole('combobox', { name: 'Search the command palette' });
    const open = async () => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await dialog.locator('input:focus').waitFor();
    };
    const press = (key) => page.keyboard.press(key);

    await open();
    await search.fill('#Clipboard workflow');
    await dialog.getByText('No matches.', { exact: true }).waitFor();
    await search.fill('^clip');
    const blocks = dialog.getByRole('group', { name: 'Project blocks', exact: true }).getByRole('option');
    await blocks.filter({ hasText: '^clip-check' }).waitFor();
    assert.equal(await blocks.count(), 1);
    await dialog.locator('.palette-excerpt').filter({ hasText: 'Check the clipboard first.' }).waitFor();
    await press('Enter');
    await page.waitForFunction(() => window.getSelection()?.anchorNode?.parentElement?.closest('.cm-line')?.textContent.includes('Check the clipboard first.'));
    await open();
    await search.fill('##Clipboard workflow');
    const headings = dialog.getByRole('group', { name: 'Project headings', exact: true }).getByRole('option', { name: /Clipboard workflow/ });
    await headings.nth(1).waitFor();
    assert.equal(await headings.count(), 2);
    await press('ArrowDown');
    await press('Enter');
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => {
      const line = window.getSelection()?.anchorNode?.parentElement?.closest('.cm-line');
      return line?.textContent.includes('Clipboard workflow') && line.nextElementSibling?.nextElementSibling?.textContent === 'Second section.';
    });

    await open();
    await dialog.getByRole('button', { name: 'Linked notes', exact: true }).click();
    await dialog.getByRole('option', { name: /Start here.*Incoming link/ }).waitFor();
    await dialog.getByRole('option', { name: /Daily notes.*Outgoing link/ }).waitFor();
    await dialog.getByRole('option', { name: /Wiki links.*Links both ways/ }).waitFor();
    await search.fill('start here');
    await press('Enter');
    await dialog.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Open files and tab actions', exact: true }).click();
    await page.getByRole('button', { name: 'Close Paste to Markdown', exact: true }).click();
    await page.getByRole('tab', { name: 'Paste to Markdown', exact: true }).waitFor({ state: 'detached' });

    await open();
    await search.fill('@active-tag');
    await dialog.getByRole('option', { name: /#active-tag.*Tag/ }).waitFor();
    await search.fill('>Switch to Read');
    await dialog.getByRole('option', { name: /^Switch to Read\b/ }).click();
    await page.locator('.reading-pane').waitFor();
    await page.locator('.reading-pane a[data-target="#^clip-check"]').click();
    await page.getByRole('tab', { name: 'Paste to Markdown', selected: true }).waitFor();

    await open();
    await dialog.getByRole('button', { name: 'Notes', exact: true }).click();
    await search.fill('Paste to Markdown');
    await dialog.getByRole('option', { name: /Paste to Markdown/, selected: true }).waitFor();
    await press('Alt+ArrowRight');
    await dialog.getByRole('option', { name: /#symbol-tag.*Tag/ }).waitFor();
    await dialog.getByRole('option', { name: /Plan the day.*Link/ }).waitFor();
    await dialog.getByRole('option', { name: /Wiki guide.*Embed/ }).waitFor();
    await dialog.getByRole('option', { name: /Clipboard shortcut.*Callout/ }).waitFor();
    assert.equal(await dialog.getByRole('option', { name: /code-only|frontmatter-only/ }).count(), 0);
    await press('Alt+ArrowLeft');
    assert.equal(await search.inputValue(), 'Paste to Markdown');
    await dialog.getByRole('button', { name: 'Search note symbols', exact: true }).click();
    await search.fill('#symbol-tag');
    await dialog.getByRole('option', { name: /#symbol-tag.*Tag/, selected: true }).waitFor();
    await press('Enter');
    await dialog.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => window.getSelection()?.toString() === '#symbol-tag');
  } finally { await browser?.close(); await server.close(); }
});

test('the emoji picker searches offline and inserts into the active editor', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const url = new URL(server.resolvedUrls.local[0]);
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', 'Status: draft');
    });
    await page.goto(url.href);

    const editor = page.getByRole('textbox', { name: 'Markdown editor' });
    const picker = page.getByRole('dialog', { name: 'Insert emoji' });
    const search = picker.getByRole('combobox', { name: 'Search emojis' });
    const toolbar = page.getByRole('group', { name: 'Markdown formatting' });
    const toolbarButton = toolbar.getByRole('button', { name: 'Insert emoji' });
    const mod = await page.evaluate(() => /Mac/.test(navigator.platform) ? 'Meta' : 'Control');
    const press = (chord) => page.keyboard.press(chord);

    await editor.locator('.cm-line').filter({ hasText: 'Status: draft' }).click();
    await press('End');
    for (const _ of 'draft') await press('Shift+ArrowLeft');
    await press(`${mod}+Shift+Period`);
    await picker.locator('input:focus').waitFor();
    await search.fill('tada');
    await picker.getByRole('option', { name: 'party popper', exact: true, selected: true }).waitFor();
    await press('Enter');
    await editor.locator('.cm-line').getByText('Status: 🎉', { exact: true }).waitFor();
    assert.equal(await editor.evaluate((element) => element === document.activeElement), true);
    await press(`${mod}+z`);
    await editor.locator('.cm-line').getByText('Status: draft', { exact: true }).waitFor();

    await toolbar.hover({ position: { x: 4, y: 2 } });
    await toolbarButton.click();
    assert.equal(await picker.getByRole('option').first().textContent(), '🎉party popper');
    await search.fill('no-such-emoji-zzz');
    await picker.getByRole('status').getByText('No matching emojis.').waitFor();
    await press('Escape');
    await picker.waitFor({ state: 'hidden' });
    await page.getByRole('button', { name: 'Command palette', exact: true }).click();
    await page.getByRole('button', { name: 'Commands', exact: true }).click();
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('insert emoji');
    const command = page.getByRole('option').filter({ has: page.getByText('Insert emoji', { exact: true }) });
    assert.equal(await command.isEnabled(), true, await command.innerText());
    await command.click();
    await search.fill('thumbs up');
    const plainThumb = picker.getByRole('option', { name: 'thumbs up', exact: true });
    assert.equal(await plainThumb.getAttribute('aria-selected'), 'true');
    await press('ArrowDown');
    assert.equal(await plainThumb.getAttribute('aria-selected'), 'false');
    await search.fill(':thumbs_up_medium_skin_tone:');
    await picker.getByRole('option', { name: 'thumbs up: medium skin tone', exact: true, selected: true }).click();
    await editor.locator('.cm-line').getByText('Status: 👍🏽', { exact: true }).waitFor();
  } finally { await browser?.close(); await server.close(); }
});

test('outline shortcuts edit Markdown branches in the note pane', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const source = '# Outline\n\n- Parent\n  - Child\n- Second\n- Last';
    await page.addInitScript((markdown) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', markdown);
    }, source);
    await page.goto(server.resolvedUrls.local[0]);
    const switchMode = async (name) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('button', { name: 'Commands', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click();
    };
    await switchMode('Switch to Source');
    const editor = page.getByRole('textbox', { name: 'Markdown editor' });
    const lines = editor.locator('.cm-line');
    const parent = lines.filter({ hasText: /Parent/ });
    const child = lines.filter({ hasText: /Child/ });
    const press = (chord) => page.keyboard.press(chord);
    const mod = await page.evaluate(() => /Mac/.test(navigator.platform) ? 'Meta' : 'Control');

    await parent.click();
    assert.equal(await page.locator('.cm-list-drag').count(), 0);
    await press('End');
    await press(`${mod}+ArrowUp`);
    await child.waitFor({ state: 'detached' });
    await press(`${mod}+ArrowDown`);
    await child.waitFor();
    await press('Enter');
    await page.keyboard.insertText('New branch');
    assert.deepEqual((await lines.allTextContents()).slice(2, 5), ['- Parent', '  - New branch', '  - Child']);
    await press('Shift+Enter');
    await page.keyboard.insertText('Detail');
    assert.deepEqual((await lines.allTextContents()).slice(3, 6), ['  - New branch', '    Detail', '  - Child']);

    await child.click();
    const selected = () => page.evaluate(() => window.getSelection().toString());
    await press(`${mod}+a`);
    assert.equal(await selected(), 'Child');
    await press(`${mod}+a`);
    assert.match(await selected(), /New branch[\s\S]*Child/);
    await press(`${mod}+a`);
    assert.match(await selected(), /Outline[\s\S]*Last/);

    await switchMode('Switch to Live Preview');
    await child.locator('.cm-live-list-guide').waitFor();
    assert.equal(await page.locator('.cm-list-drag').count(), 0);
    await editor.focus();
    await press(`${mod}+End`);
    await press('ArrowUp');
    await press('ArrowUp');
    await press('End');
    await press('Shift+Home');
    assert.equal(await selected(), 'Child');
  } finally { await browser?.close(); await server.close(); }
});

test('numbered outlines repeat by level and remember custom and classic styles', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const source = ['1. First', '2. Second', '   1. Child', '   2. Next child', '      1. Grandchild',
      '         1. Third level', '            1. Fourth level', '               1. Cycle', '3. Move under Second'].join('\n');
    const url = new URL(server.resolvedUrls.local[0]);
    await page.route('**/*', (route) => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
    await page.addInitScript((markdown) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.layout.v1', JSON.stringify({ formattingToolbar: 'shown' }));
      if (!localStorage.getItem('lode.sample-notes.v1.Start here.md')) localStorage.setItem('lode.sample-notes.v1.Start here.md', markdown);
    }, source);
    await page.goto(url.href);
    const switchMode = async (name) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('button', { name: 'Commands', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      const option = page.getByRole('option', { name: new RegExp(`^${name}(?: |$)`) });
      if (await option.isEnabled()) await option.click();
      else await page.keyboard.press('Escape');
    };
    const openSettings = async () => {
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Editor', exact: true }).click();
    };
    const closeSettings = () => page.getByRole('button', { name: 'Close dialog', exact: true }).click();
    const mode = page.getByLabel('Numbered list style');
    const editor = page.getByRole('textbox', { name: 'Markdown editor' });
    const line = (body) => editor.locator('.cm-line').filter({ hasText: body });
    const lists = page.getByRole('article', { name: 'Markdown preview' }).locator('ol');
    const readTypes = () => lists.evaluateAll((elements) => elements.map((element) => getComputedStyle(element).listStyleType));

    await switchMode('Switch to Live Preview');
    for (const [body, marker] of [['First', 'I.'], ['Second', 'II.'], ['Next child', 'B.'], ['Third level', 'a.'], ['Fourth level', 'i.'], ['Cycle', 'I.']]) {
      await line(new RegExp(`\\b${body}$`)).getByText(marker, { exact: true }).waitFor();
    }
    await switchMode('Switch to Read');
    await lists.last().waitFor();
    assert.deepEqual(await readTypes(), ['upper-roman', 'upper-alpha', 'decimal', 'lower-alpha', 'lower-roman', 'upper-roman']);

    await openSettings();
    assert.equal(await mode.inputValue(), 'outline');
    await mode.selectOption('custom');
    const custom = page.getByLabel('Custom level order');
    await custom.fill('a., I');
    await closeSettings();
    await lists.first().and(page.locator('ol[type="a"]')).waitFor();
    assert.deepEqual(await readTypes(), ['lower-alpha', 'upper-roman', 'lower-alpha', 'upper-roman', 'lower-alpha', 'upper-roman']);

    await page.reload();
    await openSettings();
    assert.equal(await mode.inputValue(), 'custom');
    assert.equal(await custom.inputValue(), 'a, I');
    await mode.selectOption('classic');
    await closeSettings();
    await switchMode('Switch to Read');
    await lists.last().waitFor();
    assert.deepEqual(await readTypes(), Array(6).fill('decimal'));

    await switchMode('Switch to Source');
    const moved = line(/Move under Second$/);
    await moved.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Tab');
    assert.equal(await moved.textContent(), '   3. Move under Second');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('Next sibling');
    assert.equal(await line(/Next sibling$/).textContent(), '   4. Next sibling');

    await page.keyboard.insertText('\n\nA separate paragraph.\n\nNew outline');
    const outline = page.getByRole('button', { name: /^Outline \(I\./ });
    const numbered = page.getByRole('button', { name: 'Numbered list', exact: true });
    await outline.click();
    assert.equal(await line(/New outline$/).textContent(), '1. New outline');
    await openSettings();
    await mode.selectOption('outline');
    await closeSettings();
    await switchMode('Switch to Live Preview');
    await line(/New outline$/).getByText('I.', { exact: true }).waitFor();

    await line(/New outline$/).click();
    await page.keyboard.press('End');
    await page.keyboard.insertText('\n\n  ');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.getByRole('button', { name: 'Bulleted list', exact: true }).click();
    await page.keyboard.type('Toolbar bullet');
    await line(/Toolbar bullet$/).filter({ hasText: /^  - Toolbar bullet$/ }).locator('.cm-live-editing-bullet').waitFor({ timeout: 5000 });
    await page.keyboard.insertText('\n\n');
    await outline.click();
    await page.keyboard.type('Toolbar outline');
    await line(/Toolbar outline$/).filter({ hasText: /^I\. Toolbar outline$/ }).waitFor({ timeout: 5000 });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await outline.click();
    await page.keyboard.type('Restarted outline');
    await line(/Restarted outline$/).filter({ hasText: /^I\. Restarted outline$/ }).waitFor({ timeout: 5000 });
    await page.keyboard.insertText('\n\n');
    await page.keyboard.type('1. Typed decimal');
    await line(/Typed decimal$/).filter({ hasText: /^1\. / }).waitFor();
    await page.keyboard.press('Enter');
    await page.keyboard.type('Next decimal');
    await line(/Next decimal$/).filter({ hasText: /^2\. / }).waitFor();
    await page.keyboard.press('Tab');
    await line(/Next decimal$/).filter({ hasText: /^\s*a\. / }).waitFor({ timeout: 5000 });
    await page.keyboard.press('Enter');
    await page.keyboard.type('Next letter');
    await line(/Next letter$/).filter({ hasText: /^\s*b\. / }).waitFor();
    await page.keyboard.insertText('\n\n');
    await page.keyboard.type('4. Starts at four');
    await line(/Starts at four$/).filter({ hasText: /^4\. / }).waitFor();

    await page.keyboard.insertText('\n\n');
    await page.keyboard.type('I. Typed Roman');
    await line(/Typed Roman$/).filter({ hasText: /^I\. / }).waitFor();
    await page.keyboard.press('Enter');
    await line(/^II\.\s*$/).waitFor();
    await page.keyboard.press('Tab');
    await page.keyboard.type('Nested item');
    await line(/Nested item$/).filter({ hasText: /^\s*A\. / }).waitFor();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Tab');
    await page.keyboard.type('Nested decimal');
    await line(/Nested decimal$/).filter({ hasText: /^\s*1\. Nested decimal$/ }).waitFor({ timeout: 5000 });
    await page.keyboard.press('Enter');
    await page.keyboard.type('   Wide decimal');
    await line(/Wide decimal$/).filter({ hasText: /^\s*2\. {4}Wide decimal$/ }).waitFor();
    await page.keyboard.press('Enter');
    await page.keyboard.type('Next nested decimal');
    await line(/Next nested decimal$/).filter({ hasText: /^\s*3\. Next nested decimal$/ }).waitFor({ timeout: 5000 });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Shift+Tab');
    await line(/^\s*B\.\s*$/).waitFor();
    await page.keyboard.press('Backspace');
    const detached = line(/^B\.\s*$/);
    await detached.waitFor();
    assert.equal(await detached.locator('.cm-live-glyph').count(), 0);
    await page.keyboard.press('ControlOrMeta+z');
    await line(/^\s*B\.\s*$/).getByText('B.', { exact: true }).waitFor();
    await page.keyboard.press('Delete');
    await detached.waitFor();
    await page.keyboard.type('Plain text');
    await page.keyboard.press('Enter');
    await page.keyboard.type('Still plain');
    await line(/^B\. Plain text$/).waitFor();
    await line(/^Still plain$/).waitFor();

    await page.keyboard.insertText('\n\n');
    await page.keyboard.type('7. ');
    await line(/^7\.\s*$/).waitFor();
    await page.keyboard.press('Backspace');
    await page.keyboard.type('Detached decimal');
    await line(/^7\. Detached decimal$/).waitFor();

    await page.keyboard.press('Control+End');
    await editor.evaluate((element) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', '\n\nSteps:\n\n1. Paste one\n2. Paste two\n3. Paste three');
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    });
    await line(/^3\. Paste three$/).waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Shift+ArrowUp');
    await page.keyboard.press('Shift+ArrowUp');
    await page.keyboard.press('Shift+Home');
    await outline.click();
    await line(/^III\. Paste three$/).waitFor({ timeout: 5000 });
    await numbered.click();
    await line(/^3\. Paste three$/).waitFor({ timeout: 5000 });
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await line(/^4\.\s*$/).waitFor({ timeout: 5000 });
    await editor.evaluate((element) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', '1. Fresh one\n2. Fresh two\n3. Fresh three');
      element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
    });
    await line(/^1\. Fresh one$/).waitFor({ timeout: 5000 });
    await line(/^3\. Fresh three$/).waitFor({ timeout: 5000 });
    await page.keyboard.press('Escape');
    await switchMode('Switch to Read');
    assert.equal(await lists.filter({ hasText: 'Fresh one' }).locator(':scope > li').count(), 3);
    assert.equal(await lists.filter({ hasText: 'Paste three' }).getAttribute('type'), null);
    const restarted = lists.filter({ hasText: 'Restarted outline' });
    await restarted.waitFor();
    assert.equal((await restarted.textContent()).trim(), 'Restarted outline');
    assert.equal(await restarted.getAttribute('start'), null);
    assert.equal(await restarted.getAttribute('type'), 'I');
    await lists.filter({ hasText: 'Typed decimal' }).waitFor();
    assert.equal(await lists.filter({ hasText: 'Typed decimal' }).getAttribute('type'), null);
    assert.equal(await lists.filter({ hasText: 'Typed decimal' }).locator('ol').getAttribute('type'), 'a');
    assert.equal(await lists.filter({ hasText: 'Starts at four' }).getAttribute('start'), '4');
    assert.equal(await lists.filter({ hasText: 'Typed Roman' }).getAttribute('type'), 'I');
    await page.getByRole('article', { name: 'Markdown preview' }).locator('p').filter({ hasText: /^B\. Plain text/ }).waitFor();
    await page.getByRole('article', { name: 'Markdown preview' }).locator('p').filter({ hasText: /^7\. Detached decimal$/ }).waitFor();
  } finally { await browser?.close(); await server.close(); }
});

test('heading shortcuts set Markdown heading levels in the focused editor', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', 'Heading text\n\nOther text\n\n');
    });
    await page.goto(server.resolvedUrls.local[0]);
    const choose = async (name) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click();
    };
    await choose('Switch to Source');
    const editor = page.getByRole('textbox', { name: 'Markdown editor' });
    const lines = editor.locator('.cm-line');
    const mod = await page.evaluate(() => /Mac/.test(navigator.platform) ? 'Meta' : 'Control');
    await lines.first().click();
    for (let level = 1; level <= 6; level++) {
      await page.keyboard.press(`${mod}+${level}`);
      assert.equal(await lines.first().textContent(), `${'#'.repeat(level)} Heading text`);
    }
    await page.keyboard.press(`${mod}+a`);
    await page.keyboard.press(`${mod}+2`);
    assert.equal(await lines.first().textContent(), '## Heading text');
    assert.equal(await lines.nth(2).textContent(), '## Other text');
    await page.keyboard.press(`${mod}+z`);
    assert.equal(await lines.first().textContent(), '###### Heading text');
    assert.equal(await lines.nth(2).textContent(), 'Other text');

    await lines.last().click();
    await page.keyboard.press(`${mod}+3`);
    await page.keyboard.insertText('New heading');
    assert.equal(await lines.last().textContent(), '### New heading');

    await choose('Open keyboard shortcuts');
    await page.getByRole('searchbox', { name: 'Search keyboard shortcuts' }).fill('Set heading level 6');
    await page.getByRole('button', { name: 'Change shortcut for Set heading level 6' }).click();
    await page.keyboard.press(`${mod}+Shift+6`);
    await page.getByRole('button', { name: 'Reset shortcut for Set heading level 6' }).waitFor();
    await page.keyboard.press('Escape');
    await lines.last().click();
    await page.keyboard.press(`${mod}+6`);
    assert.equal(await lines.last().textContent(), '### New heading');
    await page.keyboard.press(`${mod}+Shift+6`);
    assert.equal(await lines.last().textContent(), '###### New heading');
  } finally { await browser?.close(); await server.close(); }
});

test('formatting shortcuts toggle selected Markdown without wrapping edge whitespace', { timeout: 90000 }, async () => {
  const server = await testServer();
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const appUrl = new URL(server.resolvedUrls.local[0]);
    await page.route('**/*', (route) => new URL(route.request().url()).origin === appUrl.origin ? route.continue() : route.abort());
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', 'Word \nNext line');
    });
    await page.goto(appUrl.href);
    const choose = async (name) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click();
    };
    await choose('Switch to Source');
    const editor = page.getByRole('textbox', { name: 'Markdown editor' });
    const first = editor.locator('.cm-line').first();
    const mod = await page.evaluate(() => /Mac/.test(navigator.platform) ? 'Meta' : 'Control');
    const selectWordAndSpace = async () => {
      await first.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Shift+Home');
    };
    for (const [key, marker] of [['b', '**'], ['i', '*'], ['Shift+x', '~~'], ['Shift+h', '=='], ['Shift+Backquote', '`'], ['/', '%%']]) {
      await selectWordAndSpace();
      await page.keyboard.press(`${mod}+${key}`);
      assert.equal(await first.textContent(), `${marker}Word${marker} `);
      assert.equal(await page.evaluate(() => window.getSelection().toString()), 'Word');
      await page.keyboard.press(`${mod}+${key}`);
      assert.equal(await first.textContent(), 'Word ');
    }

    await first.click();
    await page.keyboard.press('End');
    await page.keyboard.press('Shift+ArrowLeft');
    await page.keyboard.press(`${mod}+b`);
    assert.equal(await first.textContent(), 'Word ');

    await first.click();
    await page.keyboard.press('Home');
    await page.keyboard.press('Shift+End');
    await page.keyboard.press('Shift+ArrowRight');
    await page.keyboard.press(`${mod}+Shift+Backquote`);
    assert.equal(await first.textContent(), '`Word` ');
    await page.keyboard.press(`${mod}+z`);
    assert.equal(await first.textContent(), 'Word ');

    await selectWordAndSpace();
    await page.keyboard.press(`${mod}+Alt+k`);
    assert.equal(await first.textContent(), '[Word](https://) ');
    await page.keyboard.insertText('example.com');
    assert.equal(await first.textContent(), '[Word](https://example.com) ');
    await page.keyboard.press(`${mod}+z`);
    await page.keyboard.press(`${mod}+z`);

    await selectWordAndSpace();
    await page.keyboard.press(`${mod}+Alt+l`);
    assert.equal(await first.textContent(), '[[Word]] ');
    await page.keyboard.press(`${mod}+z`);

    await choose('Switch to Live Preview');
    await selectWordAndSpace();
    await page.keyboard.press(`${mod}+b`);
    await choose('Switch to Source');
    assert.equal(await first.textContent(), '**Word** ');
    await selectWordAndSpace();
    await page.keyboard.press(`${mod}+b`);
    assert.equal(await first.textContent(), 'Word ');

    await choose('Open keyboard shortcuts');
    const search = page.getByRole('searchbox', { name: 'Search keyboard shortcuts' });
    const settingsMod = mod === 'Meta' ? 'Cmd' : 'Ctrl';
    const alt = mod === 'Meta' ? 'Option' : 'Alt';
    for (const [name, key] of [
      ['Bold', 'B'], ['Italic', 'I'], ['Strikethrough', 'Shift+X'], ['Highlight', 'Shift+H'],
      ['Inline code', 'Shift+`'], ['Markdown comment', '/'], ['Markdown link', `${alt}+K`], ['Wiki link', `${alt}+L`],
    ]) {
      await search.fill(name);
      const row = page.getByRole('listitem').filter({ has: page.getByRole('button', { name: `Change shortcut for ${name}`, exact: true }) });
      await row.getByText(`${settingsMod}+${key}`, { exact: true }).waitFor();
    }
    await search.fill('Bold');
    await page.getByRole('button', { name: 'Change shortcut for Bold', exact: true }).click();
    await page.keyboard.press(`${mod}+Alt+b`);
    await page.getByRole('button', { name: 'Reset shortcut for Bold', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await selectWordAndSpace();
    await page.keyboard.press(`${mod}+b`);
    assert.equal(await first.textContent(), 'Word ');
    await page.keyboard.press(`${mod}+Alt+b`);
    assert.equal(await first.textContent(), '**Word** ');

    await page.evaluate(() => localStorage.setItem('lode.keyboard.v1', JSON.stringify({ overrides: { 'insert-italic': 'Mod+b' } })));
    await page.reload();
    await selectWordAndSpace();
    await page.keyboard.press(`${mod}+b`);
    assert.equal(await first.textContent(), '*Word* ');
    await page.keyboard.press(`${mod}+i`);
    assert.equal(await first.textContent(), '*Word* ');
  } finally { await browser?.close(); await server.close(); }
});

test('keyboard navigation switches tabs and panes and scrolls the focused note', { timeout: 90000 }, async () => {
  const server = await testServer();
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
    const tabGroups = page.locator('.note-tabs:visible');
    const activeTab = async (name, pane = 0) => {
      const tab = tabGroups.nth(pane).getByRole('tab', { name, exact: true, selected: true });
      const panel = notePanes.nth(pane).getByRole('tabpanel', { name, exact: true });
      await tab.waitFor();
      assert.equal(await tab.getAttribute('aria-controls'), await panel.getAttribute('id'));
    };
    const tabMenu = (pane) => tabGroups.nth(pane).getByRole('button', { name: 'Open files and tab actions' });
    const activePane = (pane) => notePanes.nth(pane).and(page.locator('.document-pane[data-active]')).waitFor();
    const press = (chord) => page.keyboard.press(chord);
    const windowTitle = (name) => page.waitForFunction((name) => document.title === `${name} — Lode`, name);

    await choose('Notes', 'Paste to Markdown');
    await choose('Notes', 'Daily notes');
    await activeTab('Daily notes');
    assert.equal(await notePanes.first().evaluate((pane) => getComputedStyle(pane).borderTopWidth), '0px');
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
    await windowTitle('Note pane 2');
    await press('Alt+1');
    await notePanes.first().locator('.cm-content:focus').waitFor();
    await windowTitle('Daily notes');
    await press('Alt+ArrowRight');
    await activePane(1);
    const [inactiveBorder, activeBorder] = await notePanes.evaluateAll((panes) => panes.map((pane) => getComputedStyle(pane).borderTopColor));
    assert.notEqual(activeBorder, inactiveBorder);
    await press('Alt+ArrowRight');
    await press('Alt+8');
    await windowTitle('Note pane 2');
    await choose('Notes', 'Wiki links');
    await activePane(1);
    await activeTab('Wiki links', 1);
    await windowTitle('Wiki links');
    await press('Alt+Q');
    await activePane(0);
    await notePanes.first().locator('.cm-content:focus').waitFor();
    await press('Control+Tab');
    await activeTab('Start here');
    await activeTab('Wiki links', 1);
    await press('Alt+Q');
    await activePane(1);
    await notePanes.nth(1).locator('.cm-content:focus').waitFor();

    await press('Alt+ArrowLeft');
    await windowTitle('Start here');
    await press('Alt+2');
    await windowTitle('Wiki links');
    await choose('Commands', 'Split down');
    await press('Alt+ArrowUp');
    await windowTitle('Start here');
    await press('Alt+ArrowDown');
    await windowTitle('Wiki links');

    await page.setViewportSize({ width: 480, height: 800 });
    const [first, second] = await Promise.all([tabGroups.first().boundingBox(), tabGroups.nth(1).boundingBox()]);
    assert.equal(first.x, second.x);
    assert.ok(first.y + first.height <= second.y);
    assert.equal(await notePanes.nth(1).locator('.note-tabs').count(), 1);
    await tabMenu(0).click();
    await activePane(0);
    await windowTitle('Start here');
    await tabMenu(1).click();
    await activePane(1);
    await windowTitle('Wiki links');
    await tabGroups.nth(1).getByRole('button', { name: 'Pin Wiki links' }).click();
    await press('Escape');
    await tabGroups.nth(1).locator('[role="tab"][data-pinned]').waitFor();
    await workspaceBar.getByRole('button', { name: 'Panes', exact: true }).click();
    await page.getByRole('menu', { name: 'Pane layout' }).getByRole('menuitemradio', { name: '1 pane' }).click();
    await activeTab('Wiki links');
    assert.equal(await tabGroups.count(), 1);
    assert.equal(await notePanes.first().evaluate((pane) => getComputedStyle(pane).borderTopWidth), '0px');

    const paneMenu = page.getByRole('menu', { name: 'Pane layout' });
    await notePanes.first().locator('.cm-content').focus();
    await press('Alt+Shift+Q');
    await paneMenu.getByRole('menuitemradio', { name: '1 pane', checked: true }).and(page.locator(':focus')).waitFor();
    await press('Escape');
    await notePanes.first().locator('.cm-content:focus').waitFor();
    await press('Alt+Shift+Q');
    await paneMenu.waitFor();
    await press('4');
    await notePanes.nth(3).waitFor();
    await notePanes.first().locator('.cm-content:focus').waitFor();
    await press('Alt+ArrowDown');
    await activePane(2);
    await press('Alt+ArrowRight');
    await activePane(3);
    await choose('Commands', 'Close focused pane');
    await notePanes.nth(3).waitFor({ state: 'detached' });
    await press('Alt+Shift+Q');
    await paneMenu.waitFor();
    await press('1');
    await activeTab('Wiki links');
    assert.equal(await notePanes.count(), 1);

    await page.reload();
    await choose('Commands', 'Open keyboard shortcuts');
    assert.equal(await behavior.inputValue(), 'cycle');
  } finally { await browser?.close(); await server.close(); }
});

test('writing focus dims surrounding sentences or paragraphs in Source and Live Preview', { timeout: 90000 }, async () => {
  const server = await testServer();
  if ('listen' in server) await server.listen();
  let browser;
  try {
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    page.setDefaultTimeout(8000);
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Daily notes.md',
        'First sentence. Second sentence.\nContinuation of the paragraph.\n\nAnother paragraph.');
    });
    await page.goto(server.resolvedUrls.local[0], { timeout: 30000 });

    const choose = async (scope, name) => {
      await page.keyboard.press('Control+k');
      await page.getByRole('button', { name: scope, exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click();
    };
    await choose('Notes', 'Daily notes');
    await choose('Commands', 'Switch to Source');
    const editor = page.getByRole('textbox', { name: 'Markdown editor' });
    const dimmed = (text) => editor.locator('.cm-writing-dim').filter({ hasText: text });
    const setting = page.getByLabel('Writing focus', { exact: true });
    await page.getByRole('button', { name: 'Layout', exact: true }).click();
    assert.equal(await setting.inputValue(), 'off');
    await setting.selectOption('sentence');
    await page.keyboard.press('Escape');
    await editor.focus();
    await page.keyboard.press('Control+Home');
    await dimmed('Second sentence.').waitFor();
    assert.equal(await dimmed('First sentence.').count(), 0);
    await page.keyboard.press('End');
    await dimmed('First sentence.').waitFor();
    assert.equal(await dimmed('Second sentence.').count(), 0);

    await choose('Commands', 'Switch to Live Preview');
    await page.getByRole('button', { name: 'Layout', exact: true }).click();
    await setting.selectOption('paragraph');
    await page.keyboard.press('Escape');
    await editor.focus();
    await page.keyboard.press('Control+Home');
    await dimmed('Another paragraph.').waitFor();
    assert.equal(await dimmed('Continuation of the paragraph.').count(), 0);
    await page.keyboard.press('Control+End');
    await dimmed('Continuation of the paragraph.').waitFor();
    assert.equal(await dimmed('Another paragraph.').count(), 0);
    await page.reload();
    await page.getByRole('button', { name: 'Layout', exact: true }).click();
    assert.equal(await setting.inputValue(), 'paragraph');
  } finally { await browser?.close(); await server.close(); }
});

test('distraction-free mode shows all lines by default and follows scrolling with typewriter mode', { timeout: 90000 }, async () => {
  const server = await testServer();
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

    const workspace = page.locator('.workspace.distraction-free');
    const scroller = page.locator('.cm-scroller');
    await page.keyboard.press('Control+Shift+d');
    await workspace.waitFor();
    assert.equal(await scroller.evaluate((element) => getComputedStyle(element).maskImage), 'none');
    await page.keyboard.press('Alt+Home');
    await page.waitForFunction(() => document.querySelector('.cm-scroller').scrollTop === 0);
    assert.equal(await scroller.evaluate((element) => getComputedStyle(element).maskImage), 'none');
    await page.keyboard.press('Escape');
    await workspace.waitFor({ state: 'hidden' });

    await page.getByRole('button', { name: 'Layout', exact: true }).click();
    const typewriter = page.getByRole('checkbox', { name: 'Typewriter mode' });
    assert.equal(await typewriter.isChecked(), false);
    assert.ok(await page.getByRole('spinbutton', { name: 'Lines above center' }).isDisabled());
    await typewriter.check();
    for (const [name, value] of [['Lines above center', '2'], ['Lines below center', '1'], ['Fade-out lines', '2']]) {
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
    await page.locator('.workspace-bar').waitFor({ state: 'hidden' });
    await page.locator('.reading-pane').waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.workspace button:visible').count(), 0);
    const contextMatches = (centerLine) => page.waitForFunction((number) => {
      const scroller = document.querySelector('.cm-scroller');
      const { top, height } = scroller.getBoundingClientRect();
      const start = parseFloat(scroller.style.getPropertyValue('--writing-context-start'));
      const end = parseFloat(scroller.style.getPropertyValue('--writing-context-end'));
      const fadeStart = parseFloat(scroller.style.getPropertyValue('--writing-context-fade-start'));
      const fadeEnd = parseFloat(scroller.style.getPropertyValue('--writing-context-fade-end'));
      const lines = [...scroller.querySelectorAll('.cm-line')];
      const bounds = (number) => lines.find((line) => line.textContent === `Writing line ${number}.`)?.getBoundingClientRect();
      const first = bounds(Math.max(1, number - 2));
      const last = bounds(Math.min(60, number + 1));
      const fadeFirst = bounds(Math.max(1, number - 4));
      const fadeLast = bounds(Math.min(60, number + 3));
      const center = bounds(number);
      const middle = top + height / 2;
      return first && last && fadeFirst && fadeLast && center && getComputedStyle(scroller).maskImage !== 'none' &&
        (number === 1 || middle >= center.top) && (number === 60 || middle < center.bottom) &&
        Math.abs(Math.max(0, first.top - top) - start) < 2 && Math.abs(last.bottom - top - end) < 2 &&
        Math.abs(fadeFirst.top - top - fadeStart) < 2 && Math.abs(fadeLast.bottom - top - fadeEnd) < 2;
    }, centerLine);
    const centerLine59 = async () => {
      await page.keyboard.press('Control+End');
      await page.keyboard.press('ArrowUp');
      await page.waitForFunction(cursorCentered);
      await contextMatches(59);
    };
    await centerLine59();

    const { x, y, width, height } = await scroller.boundingBox();
    const lineHeight = await scroller.getByText('Writing line 59.', { exact: true }).evaluate((line) => line.getBoundingClientRect().height);
    await page.mouse.move(x + width / 2, y + height / 2);
    await page.mouse.wheel(0, -Math.round(20 * lineHeight));
    await contextMatches(39);
    const scrollTop = await scroller.evaluate((element) => element.scrollTop);
    await scroller.getByText('Writing line 37.', { exact: true }).click();
    await contextMatches(39);
    assert.equal(await scroller.evaluate((element) => element.scrollTop), scrollTop);

    await centerLine59();
    await page.keyboard.press('End');
    await page.keyboard.insertText(' Still editing.');
    await page.locator('.cm-line').filter({ hasText: /^Writing line 59\. Still editing\.$/ }).waitFor();
    await page.waitForFunction(cursorCentered);
    await page.keyboard.press('Control+z');
    await page.locator('.cm-line').filter({ hasText: /^Writing line 59\.$/ }).waitFor();

    await page.keyboard.press('Alt+Home');
    await contextMatches(1);
    await page.keyboard.press('Alt+End');
    await contextMatches(60);

    await page.keyboard.press('Escape');
    await page.locator('.workspace-bar').waitFor();
    await page.locator('.reading-pane').waitFor();
    await page.waitForFunction(() => !document.fullscreenElement);
    await page.keyboard.press('Control+Shift+d');
    await workspace.waitFor();
    await centerLine59();
    await page.getByText('Writing line 59.', { exact: true }).first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: /Leave distraction-free mode/ }).click();
    await page.locator('.workspace-bar').waitFor();
    await page.waitForFunction(() => !document.fullscreenElement);

    await page.keyboard.press('Control+Shift+d');
    await workspace.waitFor();
    await centerLine59();
    await page.getByText('Writing line 59.', { exact: true }).first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Focus block', exact: true }).click();
    await page.getByRole('region', { name: 'Focused block' }).waitFor();
    await page.locator('.workspace-bar').waitFor();
    await page.waitForFunction(() => !document.fullscreenElement);

    await page.reload();
    await page.getByRole('button', { name: 'Layout', exact: true }).click();
    assert.ok(await typewriter.isChecked());
    assert.equal(await page.getByRole('spinbutton', { name: 'Lines above center' }).inputValue(), '2');
    assert.equal(await page.getByRole('spinbutton', { name: 'Lines below center' }).inputValue(), '1');
    assert.equal(await page.getByRole('spinbutton', { name: 'Fade-out lines' }).inputValue(), '2');
  } finally { await browser?.close(); await server.close(); }
});
