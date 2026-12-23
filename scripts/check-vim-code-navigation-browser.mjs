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
    '',
    '## First section',
    '',
    '> ```js',
    '> class Example {',
    '>   fourth(x, y) {',
    '>     return 4;',
    '>   }',
    '> }',
    '> ```',
    '',
    'Second section',
    '--------------',
    '',
    '- ```py',
    '  # Inside a fence',
    '  def last():',
    '      return 5',
    '  ```',
    '',
    '```js',
    'function broken( {',
    '```',
    '',
    '> ```js',
    '> function quoted() {',
    '>   return 6;',
    '> }',
    '> ```',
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
      const { installVimMappings } = await import('/src/lib/vim-keys.ts');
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
      const host = () => ({ panes: {}, exports: () => ({ document: {} }), dialogs: {
        suggest: async (options) => options.items.find(({ label }) => label === 'last')?.id ?? null,
      } });
      view.dispatch({ effects: pluginCodeMirror.state.StateEffect.appendConfig.of(compartment.of([])) });
      window.codeNavigationTest = {
        view, manager, errors,
        configure(grants, settings = {}) {
          manager.reconfigure('project', scope, [{ ...installed, settings }], () => true, new Map([[installed.manifest.id, grants]]), host);
        },
        updateEditor() { view.dispatch({ effects: compartment.reconfigure(manager.editors) }); },
        moveTo(text) {
          const anchor = view.state.doc.toString().indexOf(text);
          view.dispatch({ selection: { anchor }, scrollIntoView: true });
          view.focus();
        },
        selectCursors(texts) {
          const { EditorSelection } = pluginCodeMirror.state;
          const source = view.state.doc.toString();
          view.dispatch({ selection: EditorSelection.create(texts.map((text) => EditorSelection.cursor(source.indexOf(text)))) });
          view.focus();
        },
        selections() { return view.state.selection.ranges.map(({ from, to }) => view.state.sliceDoc(from, to)); },
        async run(id) {
          return manager.commands.find(({ id: full }) => full.endsWith(':' + id)).run({
            surface: 'command', path: 'Start here.md', kind: 'note', pane: 0, view: 'live', selection: '',
          });
        },
        installVimMappings,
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
    assert.equal(await position(), source.indexOf('{'));

    await page.evaluate(() => window.codeNavigationTest.configure(['app:trusted', 'editor:extensions']));
    await page.waitForFunction(() => window.codeNavigationTest.manager.editors.length);
    await page.evaluate(() => window.codeNavigationTest.updateEditor());
    await moveTo('Outside');
    await keys('2]m');
    assert.equal(await position(), source.indexOf('{', source.indexOf('third')));
    await moveTo('Still');
    await keys('2[m');
    assert.equal(await position(), source.indexOf('{'));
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

    const selections = () => page.evaluate(() => window.codeNavigationTest.selections());
    const run = (id) => page.evaluate((id) => window.codeNavigationTest.run(id), id);
    const escape = () => page.keyboard.press('Escape');

    await moveTo('first');
    await keys(']F');
    const functionEnd = source.indexOf('}', source.indexOf('first'));
    assert.equal(await position(), functionEnd);
    await moveTo('const');
    await keys('[F');
    assert.equal(await position(), functionEnd);
    await page.evaluate(() => {
      window.codeNavigationTest.removeMappings = window.codeNavigationTest.installVimMappings([
        'nnoremap Q ]F', 'nnoremap ]F l', 'onoremap z if', 'vnoremap z af',
      ].join('\n'));
    });
    await moveTo('first');
    await keys('Q');
    assert.equal(await position(), functionEnd);
    await moveTo('return 1');
    await keys('vz');
    assert.deepEqual(await selections(), ['function first(): number { return 1; }']);
    await escape();
    await moveTo('return 1');
    await keys('dz');
    assert.equal(await doc(), source.replace(' return 1; ', ''));
    await keys('u');
    await page.evaluate(() => window.codeNavigationTest.removeMappings());

    const withoutNestedBody = source.replace('{\n>     return 4;\n>   }', '{}');
    await moveTo('return 1');
    await keys('dif');
    await moveTo('return 4');
    await keys('.');
    assert.equal(await doc(), withoutNestedBody.replace(' return 1; ', ''));
    await keys('uu');
    assert.equal(await doc(), source);

    for (const sequence of ['dif', 'vifd']) {
      await moveTo('return 6');
      await keys(sequence);
      assert.equal(await doc(), source.replace('quoted() {\n>   return 6;\n> }', 'quoted() {}'));
      await keys('u');
      assert.equal(await doc(), source);
    }

    await moveTo('return 1');
    await keys('qadifq');
    await moveTo('return 4');
    await keys('@a');
    assert.equal(await doc(), withoutNestedBody.replace(' return 1; ', ''));
    await keys('uu');
    assert.equal(await doc(), source);

    await moveTo('return 4');
    await keys('Vaf');
    const visualLines = await selections();
    assert.match(visualLines[0], /^>   fourth\(x, y\) \{\n>     return 4;\n>   \}/);
    assert.ok(!visualLines[0].includes('\n> }'));
    await escape();
    await moveTo('return 4');
    await page.keyboard.press('Control+q');
    await keys('j');
    const rectangle = await selections();
    assert.equal(rectangle.length, 2);
    await keys('af');
    assert.deepEqual(await selections(), rectangle);
    await escape();

    await page.evaluate(() => window.codeNavigationTest.selectCursors(['return 1', 'return 4']));
    await keys('dif');
    assert.equal(await doc(), withoutNestedBody.replace(' return 1; ', ''));
    await keys('u');
    assert.equal(await doc(), source);
    await moveTo('x, y');
    await keys('daa');
    assert.equal(await doc(), source.replace('fourth(x, y)', 'fourth(y)'));
    await keys('u');

    await moveTo('Still');
    await keys('2]h');
    assert.equal(await position(), source.indexOf('Second section'));
    await keys('[h');
    assert.equal(await position(), source.indexOf('## First section'));
    await keys('vaS');
    assert.equal((await selections())[0].trimEnd(), source.slice(source.indexOf('## First section'), source.indexOf('Second section')).trimEnd());
    await escape();
    await moveTo('# Inside');
    await keys(']m');
    assert.equal(await position(), source.indexOf('def last'));

    await moveTo('return 4');
    await page.getByRole('navigation', { name: 'Code breadcrumbs' }).getByRole('button', { name: 'fourth' }).waitFor();
    assert.equal(await run('code-outline'), true);
    const outline = page.getByRole('region', { name: 'Code outline' });
    await outline.getByRole('button', { name: /Example.*class/ }).waitFor();
    await outline.getByRole('button', { name: /last.*function/ }).click();
    assert.equal(await position(), source.indexOf('def last'));
    await outline.getByRole('button', { name: 'Close' }).click();
    assert.equal(await run('jump-to-function'), true);
    assert.equal(await position(), source.indexOf('def last'));

    await moveTo('return 4');
    assert.equal(await run('fold-code-symbol'), true);
    await page.locator('.cm-foldPlaceholder').waitFor();
    assert.equal(await run('fold-code-symbol'), true);
    await page.locator('.cm-foldPlaceholder').waitFor({ state: 'detached' });
    await moveTo('4;');
    assert.equal(await run('expand-syntax-selection'), true);
    assert.deepEqual(await selections(), ['4']);
    assert.equal(await run('expand-syntax-selection'), true);
    assert.deepEqual(await selections(), ['return 4;']);
    await escape();

    const diagnostics = page.locator('.lode-code-error-range, .lode-code-error');
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('button', { name: 'Commands', exact: true }).click();
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('Switch to Source');
    await page.getByRole('option').filter({ hasText: 'Switch to Source' }).click();
    await moveTo('broken');
    await page.locator('.cm-line').filter({ hasText: 'function broken' }).waitFor();
    assert.equal(await diagnostics.count(), 0);
    await page.evaluate(() => window.codeNavigationTest.configure(['app:trusted', 'editor:extensions'], { 'syntax-errors': true }));
    await page.waitForFunction(() => window.codeNavigationTest.manager.editors.length === 3);
    await page.evaluate(() => window.codeNavigationTest.updateEditor());
    await diagnostics.first().waitFor();

    const rendered = page.getByTestId('code-navigation-rendered');
    await page.evaluate(() => {
      const { manager } = window.codeNavigationTest;
      const root = document.createElement('div');
      root.dataset.testid = 'code-navigation-rendered';
      const pre = document.createElement('pre');
      const code = document.createElement('code');
      code.className = 'language-js';
      code.textContent = 'function broken( {';
      pre.append(code);
      root.append(pre);
      document.body.append(root);
      manager.renderMarkdownScope(root, {
        scope: 'widget', surface: 'live-preview', path: 'Start here.md', hostPath: 'Start here.md',
        depth: 0, fragment: '', signal: new AbortController().signal,
      });
    });
    assert.equal(await rendered.textContent(), 'function broken( {');
    await rendered.locator(diagnostics).first().waitFor({ state: 'attached' });

    await page.evaluate(() => window.codeNavigationTest.configure(['app:trusted', 'editor:extensions'], { 'syntax-errors': false }));
    await page.waitForFunction(() => window.codeNavigationTest.manager.editors.length === 2);
    await page.evaluate(() => window.codeNavigationTest.updateEditor());
    await diagnostics.first().waitFor({ state: 'detached' });

    const large = '\n\n```js\n' + ('// large fence ' + 'x'.repeat(80) + '\n').repeat(800) + 'function large() {}\n```';
    await page.evaluate((large) => {
      const { view } = window.codeNavigationTest;
      view.dispatch({ changes: { from: view.state.doc.length, insert: large } });
      window.codeNavigationTest.moveTo('// large fence');
    }, large);
    await keys(']m');
    assert.equal(await position(), source.length + large.indexOf('function large'));

    await page.evaluate(() => window.codeNavigationTest.manager.stop());
    await page.evaluate(() => window.codeNavigationTest.updateEditor());
    await diagnostics.first().waitFor({ state: 'detached' });
    await moveTo('//');
    await keys(']m');
    assert.equal(await position(), source.indexOf('{'));
    await keys(']F');
    assert.equal(await position(), source.indexOf('{'));
    assert.deepEqual(await page.evaluate(() => window.codeNavigationTest.errors.slice(1)), []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
