import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { gzipSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

const noteKey = 'lode.sample-notes.v1.Start here.md';
const note = '# Word lookup\n\nSerendipity follows discovery.\n\nAnother paragraph supplies some reading context.\n';

const dictionary = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE LexicalResource SYSTEM "http://globalwordnet.github.io/schemas/WN-LMF-1.3.dtd">
<LexicalResource>
  <Lexicon id="example" label="German test dictionary" language="de" version="1">
    <LexicalEntry id="wolf">
      <Lemma writtenForm="Wolf" partOfSpeech="n"/>
      <Form writtenForm="Wölfe"/>
      <Sense id="wolf-sense" synset="wolves"/>
    </LexicalEntry>
    <LexicalEntry id="grauwolf">
      <Lemma writtenForm="Grauwolf" partOfSpeech="n"/>
      <Sense id="grauwolf-sense" synset="wolves"/>
    </LexicalEntry>
    <Synset id="wolves" partOfSpeech="n"><Definition>Ein wildes Tier.</Definition></Synset>
  </Lexicon>
</LexicalResource>`;

test('word lookup supports offline dictionaries and in-reader Wikipedia previews', { timeout: 90_000 }, async () => {
  const tauri = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
  const connectPolicy = tauri.app.security.csp.split(';').find((rule) => rule.trim().startsWith('connect-src ')).trim();
  const server = process.env.LODE_TEST_PRODUCTION
    ? await preview({ preview: { port: 0, strictPort: false, headers: { 'Content-Security-Policy': connectPolicy } } })
    : await createServer({
      cacheDir: 'node_modules/.vite-word-lookup-tests',
      server: { port: 0, strictPort: false, hmr: false },
    });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    const url = server.resolvedUrls.local[0];
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER
      ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 } });
    page.setDefaultTimeout(12_000);
    const errors = [];
    const datasetRequests = [];
    const wikipediaQueries = [];
    let wikipediaUnavailable = false;
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
      if (request.url().includes('word-lookup-english')) datasetRequests.push(request.url());
    });
    await page.route('**/*', (route) => route.request().url().startsWith(url) ? route.continue() : route.abort());
    await page.route((target) => target.origin === 'https://en.wikipedia.org' && target.pathname === '/w/api.php', async (route) => {
      const headers = {
        'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'api-user-agent', 'Access-Control-Allow-Methods': 'GET, OPTIONS',
      };
      const request = route.request();
      if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
      wikipediaQueries.push(new URL(request.url()).searchParams.get('gsrsearch'));
      assert.equal(request.method(), 'GET');
      assert.equal(request.headers().referer, undefined);
      assert.equal(request.headers().cookie, undefined);
      assert.match(request.headers()['api-user-agent'], /^Lode-WikipediaLookup\//);
      if (wikipediaUnavailable) return route.fulfill({ status: 503, headers });
      return route.fulfill({ headers, json: { query: { pages: [
        { pageid: 1, index: 1, title: 'Serendipity (disambiguation)', extract: 'Several possible meanings.', pageprops: { disambiguation: '' } },
        { pageid: 3, index: 3, title: 'Unexpected discovery', extract: 'A second possible topic.' },
        { pageid: 2, index: 2, title: 'Serendipity', extract: 'An excerpt with <strong>plain text</strong>.' },
      ] } } });
    });
    await page.addInitScript(({ noteKey, note }) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      if (!localStorage.getItem(noteKey)) localStorage.setItem(noteKey, note);
    }, { noteKey, note });

    async function run(name) {
      await page.keyboard.press('Control+Shift+P');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(name, { exact: true })) }).click();
    }

    async function contextOn(line, word, gesture = 'double-click') {
      await line.scrollIntoViewIfNeeded();
      const point = await line.evaluate((element, word) => {
        element.closest('.cm-content')?.focus();
        const node = [...element.childNodes].find((child) => child.nodeType === Node.TEXT_NODE && child.textContent.includes(word));
        const start = node.textContent.indexOf(word);
        const range = new Range();
        range.setStart(node, start);
        range.setEnd(node, start + word.length);
        const { left, top, width, height } = range.getBoundingClientRect();
        if (word.includes(' ')) {
          window.getSelection().removeAllRanges();
          window.getSelection().addRange(range);
        }
        return { x: left + width / 2, y: top + height / 2, left, width };
      }, word);
      if (gesture === 'double-click') await page.mouse.dblclick(point.x, point.y);
      if (gesture === 'drag') {
        await page.mouse.move(point.left + 1, point.y);
        await page.mouse.down();
        await page.mouse.move(point.left + point.width - 1, point.y, { steps: 6 });
        await page.mouse.up();
      }
      await page.mouse.click(point.x, point.y, { button: 'right' });
      return page.getByRole('menu', { name: 'Context menu' });
    }

    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
    const liveLine = page.locator('.live-editor .cm-line').filter({ hasText: 'Serendipity follows discovery.' });
    let menu = await contextOn(liveLine, 'Serendipity', 'right-click');
    await menu.waitFor();
    assert.equal(await menu.getByRole('menuitem', { name: 'Define' }).count(), 0);
    await page.keyboard.press('Escape');

    await run('Manage plugins');
    await page.getByRole('button', { name: 'Enable Dictionary & Thesaurus', exact: true }).click();
    await page.getByRole('button', { name: 'Disable Dictionary & Thesaurus', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    assert.deepEqual(datasetRequests, []);

    menu = await contextOn(liveLine, 'Serendipity', 'right-click');
    await menu.getByRole('menuitem', { name: 'Define' }).click();
    const popup = page.getByRole('dialog', { name: 'Word lookup' });
    await popup.getByText('good luck in making unexpected and fortunate discoveries').waitFor();
    assert.equal(datasetRequests.length, 1);
    await page.keyboard.press('Escape');
    await popup.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('.cm-content').evaluate((editor) => document.activeElement === editor), true);

    await page.keyboard.press('Control+ArrowLeft');
    await page.keyboard.press('Control+Shift+ArrowRight');
    menu = await contextOn(liveLine, 'Serendipity', 'right-click');
    assert.equal(await menu.getByRole('menuitem').filter({ has: page.getByText('Copy', { exact: true }) }).isEnabled(), true);
    await menu.getByRole('menuitem', { name: 'Define' }).click();
    await popup.getByText('good luck in making unexpected and fortunate discoveries').waitFor();
    await page.keyboard.press('Escape');

    await run('Switch to Source');
    const sourceLine = page.locator('.cm-line').filter({ hasText: 'Serendipity follows discovery.' });
    menu = await contextOn(sourceLine, 'discovery', 'drag');
    await menu.waitFor();
    assert.equal(await menu.getByRole('menuitem', { name: 'Look up on Wikipedia' }).count(), 0);
    await menu.getByRole('menuitem', { name: 'Find synonyms' }).click();
    await popup.getByRole('list', { name: 'Synonyms by meaning' }).getByText('find · uncovering').waitFor();
    await popup.getByRole('button', { name: 'Close lookup' }).click();

    await run('Switch to Read');
    const readingLine = page.locator('.reading-pane p').filter({ hasText: 'Serendipity follows discovery.' });
    menu = await contextOn(readingLine, 'Serendipity follows', 'range');
    await menu.waitFor();
    assert.equal(await menu.getByRole('menuitem', { name: 'Define' }).count(), 0);
    assert.deepEqual(wikipediaQueries, []);
    await menu.getByRole('menuitem', { name: 'Look up on Wikipedia' }).click();
    const wikipedia = page.getByRole('dialog', { name: 'Wikipedia lookup' });
    await wikipedia.getByText('An excerpt with <strong>plain text</strong>.', { exact: true }).waitFor();
    assert.deepEqual(wikipediaQueries, ['Serendipity follows']);
    assert.equal(page.context().pages().length, 1);
    const background = await wikipedia.evaluate((element) => getComputedStyle(element).backgroundColor);
    const article = wikipedia.getByRole('combobox', { name: 'Wikipedia article' });
    await article.selectOption({ label: 'Unexpected discovery' });
    await wikipedia.getByText('A second possible topic.').waitFor();
    await wikipedia.getByText('https://en.wikipedia.org/?curid=3', { exact: true }).waitFor();
    assert.equal(wikipediaQueries.length, 1);
    await page.keyboard.press('Escape');
    await wikipedia.waitFor({ state: 'hidden' });
    const originalTheme = await page.locator('html').getAttribute('data-theme');
    const newTheme = originalTheme === 'dark' ? 'light' : 'dark';
    await run(`Switch to ${newTheme} mode`);
    await page.locator(`html[data-theme="${newTheme}"]`).waitFor();

    wikipediaUnavailable = true;
    menu = await contextOn(readingLine, 'Serendipity');
    await menu.getByRole('menuitem', { name: 'Look up on Wikipedia' }).click();
    await wikipedia.getByRole('alert').getByText('Wikipedia is unavailable right now. Try again in a moment.').waitFor();
    assert.notEqual(await wikipedia.evaluate((element) => getComputedStyle(element).backgroundColor), background);
    wikipediaUnavailable = false;
    await wikipedia.getByRole('button', { name: 'Try again' }).click();
    await wikipedia.getByText('An excerpt with <strong>plain text</strong>.', { exact: true }).waitFor();
    assert.deepEqual(wikipediaQueries, ['Serendipity follows', 'Serendipity', 'Serendipity']);
    await wikipedia.getByRole('button', { name: 'Close lookup' }).click();

    menu = await contextOn(readingLine, 'discovery');
    await menu.getByRole('menuitem', { name: 'Find synonyms' }).click();
    await popup.getByRole('button', { name: 'Open lookup panel' }).click();
    const panel = page.getByRole('tabpanel', { name: 'Lookup' });
    await panel.getByText('find · uncovering', { exact: true }).waitFor();
    menu = await contextOn(readingLine, 'Serendipity');
    await menu.getByRole('menuitem', { name: 'Define' }).click();
    await popup.getByText('good luck in making unexpected and fortunate discoveries').waitFor();
    assert.equal(await panel.isVisible(), true);
    await popup.getByRole('button', { name: 'Close lookup' }).click();

    await run('Manage plugins');
    const dictionarySettings = page.getByRole('button', { name: 'Dictionary & Thesaurus settings' });
    await dictionarySettings.click();
    await page.getByRole('button', { name: 'Back to plugins' }).click();
    await dictionarySettings.and(page.locator(':focus')).waitFor();
    assert.equal(await dictionarySettings.getAttribute('aria-expanded'), 'false');
    await dictionarySettings.click();
    const destination = page.getByRole('combobox', { name: 'Right-click lookup results' });
    assert.equal(await destination.inputValue(), 'popup');
    await destination.selectOption('sidebar');
    await page.getByRole('checkbox', { name: 'Show Lookup tab in the note sidebar' }).uncheck();
    await page.getByRole('button', { name: 'Back to plugins' }).click();
    await page.keyboard.press('Escape');
    await panel.waitFor({ state: 'hidden' });
    menu = await contextOn(readingLine, 'discovery');
    await menu.getByRole('menuitem', { name: 'Find synonyms' }).click();
    await panel.getByText('find · uncovering', { exact: true }).waitFor();
    assert.equal(await popup.count(), 0);
    await panel.getByRole('searchbox', { name: 'Word or phrase' }).and(page.locator(':focus')).waitFor();

    await run('Manage plugins');
    await dictionarySettings.click();
    const file = page.locator('input[type=file][accept=".xml,.gz"]');
    await file.setInputFiles({ name: 'invalid.xml', mimeType: 'application/xml', buffer: Buffer.from('<wrong />') });
    await page.getByText('Choose a WordNet WN-LMF XML or XML.GZ file.').waitFor();
    await file.setInputFiles({ name: 'example.xml.gz', mimeType: 'application/gzip', buffer: gzipSync(dictionary) });
    await page.getByText('Installed German test dictionary.').waitFor();
    await page.keyboard.press('Escape');
    await panel.getByRole('searchbox', { name: 'Word or phrase' }).fill('Wölfe');
    await panel.getByRole('button', { name: 'Look up', exact: true }).click();
    await panel.getByText('Ein wildes Tier.').waitFor();

    await page.reload();
    await page.getByRole('tab', { name: 'Lookup' }).waitFor();
    const chosen = panel.getByRole('combobox', { name: 'Lookup dictionary' });
    await chosen.waitFor();
    assert.equal(await chosen.inputValue(), 'de:example');
    await run('Manage plugins');
    await dictionarySettings.click();
    assert.equal(await destination.inputValue(), 'sidebar');
    await page.getByRole('button', { name: 'Remove German test dictionary' }).click();
    await page.getByText('Removed German test dictionary.').waitFor();
    await page.getByRole('button', { name: 'Disable Dictionary & Thesaurus' }).click();
    await page.keyboard.press('Escape');
    assert.equal(await page.getByRole('tab', { name: 'Lookup' }).count(), 0);
    assert.equal(await page.evaluate((key) => localStorage.getItem(key), noteKey), note);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
