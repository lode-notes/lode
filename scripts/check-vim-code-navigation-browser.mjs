import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const packagePath = process.env.LODE_TEST_CODE_NAVIGATION_PACKAGE;

test('Code Block Navigation registers trusted Vim motions for the active editor', {
  skip: !packagePath && 'Set LODE_TEST_CODE_NAVIGATION_PACKAGE to the built official plugin',
  timeout: 60_000,
}, async () => {
  const bytes = await readFile(packagePath);
  const { manifest, webview } = JSON.parse(bytes);
  const installed = { manifest, sha256: createHash('sha256').update(bytes).digest('hex'), settings: {}, official: true };
  const source = [
    'Outside the fence',
    '```ts',
    '// 🪵',
    'function first(): number { return 1; }',
    'const second = () => 2;',
    'function third() {}',
    '```',
    'Still outside',
  ].join('\n');
  const server = await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER
      ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage();
    page.setDefaultTimeout(10_000);
    await page.addInitScript((source) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.keyboard.v1', JSON.stringify({ vim: true }));
      localStorage.setItem('lode.sample-notes.v1.Start here.md', source);
    }, source);
    await page.goto(server.resolvedUrls.local[0]);
    const editor = page.getByRole('textbox', { name: 'Markdown editor', exact: true });
    await editor.waitFor();
    await editor.evaluate(async (element, { installed, webview }) => {
      const { pluginCodeMirror } = await import('/src/components/Editor.svelte');
      const { TrustedPlugins } = await import('/src/plugins/trusted.svelte.ts');
      const view = pluginCodeMirror.view.EditorView.findFromDOM(element.closest('.cm-editor'));
      const compartment = new pluginCodeMirror.state.Compartment();
      const errors = [];
      const manager = new TrustedPlugins((id, error) => errors.push(error), () => false);
      const scope = {};
      window.__TAURI_INTERNALS__ = {
        invoke: async (command, { token }) => {
          if (command === 'community_activate_webview') {
            const detail = new Function(`${webview}\nreturn LodeWebviewPlugin;`);
            window.dispatchEvent(new CustomEvent(`lode:trusted-plugin:${token}`, { detail }));
          }
        },
      };
      const host = () => ({ panes: {}, exports: () => ({ document: {} }) });
      view.dispatch({ effects: pluginCodeMirror.state.StateEffect.appendConfig.of(compartment.of([])) });
      window.codeNavigationTest = {
        view, manager, errors,
        configure(grants) {
          manager.reconfigure('project', scope, [installed], () => true, new Map([[installed.manifest.id, grants]]), host);
        },
        updateEditor() { view.dispatch({ effects: compartment.reconfigure(manager.editors) }); },
        moveTo(text) {
          const anchor = view.state.doc.toString().indexOf(text);
          view.dispatch({ selection: { anchor }, scrollIntoView: true });
          view.focus();
        },
      };
    }, { installed, webview });
    const position = () => page.evaluate(() => window.codeNavigationTest.view.state.selection.main.head);
    const doc = () => page.evaluate(() => window.codeNavigationTest.view.state.doc.toString());
    const moveTo = (text) => page.evaluate((text) => window.codeNavigationTest.moveTo(text), text);
    const keys = (text) => page.keyboard.type(text);

    await page.evaluate(() => window.codeNavigationTest.configure(['app:trusted']));
    await page.waitForFunction(() => window.codeNavigationTest.errors.length);
    assert.match(await page.evaluate(() => window.codeNavigationTest.errors[0]), /requires editor:extensions/);
    await moveTo('//');
    await keys(']m');
    assert.equal(await position(), source.indexOf('//'));

    await page.evaluate(() => window.codeNavigationTest.configure(['app:trusted', 'editor:extensions']));
    await page.waitForFunction(() => window.codeNavigationTest.manager.editors.length);
    await page.evaluate(() => window.codeNavigationTest.updateEditor());
    await moveTo('//');
    await keys('2]m');
    assert.equal(await position(), source.indexOf('const second'));
    await keys('[m');
    assert.equal(await position(), source.indexOf('function first'));
    await keys('dif');
    assert.equal(await doc(), source.replace(' return 1; ', ''));
    await keys('u');
    assert.equal(await doc(), source);
    await moveTo('return 1');
    await keys('yaf');
    await moveTo('Still');
    await keys('P');
    assert.equal(await doc(), source.replace('Still outside', 'function first(): number { return 1; }Still outside'));
    await keys('u');
    await moveTo('return 1');
    await keys('vify');
    await moveTo('Still');
    await keys('P');
    assert.equal(await doc(), source.replace('Still outside', ' return 1; Still outside'));
    await keys('u');
    await moveTo('Outside');
    await keys('dif');
    assert.equal(await doc(), source);

    await page.evaluate(() => window.codeNavigationTest.manager.stop());
    await moveTo('//');
    await keys(']m');
    assert.equal(await position(), source.indexOf('//'));
  } finally {
    await browser?.close();
    await server.close();
  }
});
