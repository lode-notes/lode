import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium, devices } from 'playwright-core';
import { createServer } from 'vite';

for (const mobile of [false, true]) {
  test(`plugin porting adapters and trusted UI on ${mobile ? 'mobile' : 'desktop'}`, { timeout: 90_000 }, async () => {
    const server = await createServer({ server: { port: 0 } });
    let browser;
    try {
      await server.listen();
      browser = await chromium.launch(process.env.LODE_TEST_BROWSER
        ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
      const page = await browser.newPage(mobile ? devices['Pixel 7'] : { viewport: { width: 1280, height: 900 } });
      page.setDefaultTimeout(12_000);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.addInitScript((mobile) => {
        const root = mobile ? '/private/Projects/Review fixture' : 'C:/Review fixture';
        const encoder = new TextEncoder();
        const files = new Map([`${root}/Home.md`, `${root}/Today.md`].map((path) => [path, encoder.encode('# Note\n')]));
        const handles = new Map();
        let handle = 0;
        const metadata = (path) => ({ size: files.get(path)?.length ?? 0,
          isFile: files.has(path), isDirectory: path === root, isSymlink: false, mtime: null });
        const plugin = {
          manifest: {
            id: 'example.review', name: 'Review fixture', author: 'Example', description: 'Test the review UI',
            version: '1.0.0', apiVersion: 15, platforms: ['desktop', 'mobile'],
            permissions: ['app:trusted', 'editor:read', 'editor:write', 'vault:read'],
            commands: [{ id: 'select-line', title: 'Select current line' }],
            settings: [{ id: 'label', label: 'Review label', type: 'text', default: 'Review' }],
          },
          sha256: 'a'.repeat(64), repository: null, catalog: null, previousVersion: null, blocked: false, settings: { label: 'Review' },
        };
        localStorage.setItem('lode.guided-tour.v1', 'seen');
        localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify([{
          project: root, id: plugin.manifest.id, fingerprint: plugin.sha256, permissions: plugin.manifest.permissions,
        }]));
        const fixture = window.fixture = { paneStates: [], activations: 0 };
        const replies = new Map();
        let call = 0;
        window.isTauri = true;
        window.__TAURI_INTERNALS__ = {
          metadata: { currentWindow: { label: 'main' } },
          transformCallback: () => 1,
          async invoke(command, args = {}) {
            const { path, rid } = args;
            switch (command) {
              case 'mobile_projects': return args.action.type === 'list' ? ['Review fixture'] : root;
              case 'plugin:dialog|open': return root;
              case 'plugin:path|join': return args.paths.join('/').replace(/\\/g, '/');
              case 'plugin:event|listen': return 1;
              case 'plugin:fs|exists': return path === root || files.has(path);
              case 'plugin:fs|read_dir': return [...files.keys()].filter((file) => file.startsWith(path + '/') && !file.slice(path.length + 1).includes('/'))
                .map((file) => ({ name: file.slice(path.length + 1), ...metadata(file) }));
              case 'plugin:fs|stat': case 'plugin:fs|lstat': return metadata(path);
              case 'plugin:fs|read_file': return [...(files.get(path) ?? [])];
              case 'plugin:fs|open':
                if (args.options?.write) files.set(path, new Uint8Array());
                handles.set(++handle, { path, offset: 0 });
                return handle;
              case 'plugin:fs|fstat': return metadata(handles.get(rid).path);
              case 'plugin:fs|read': {
                const file = handles.get(rid);
                const part = (files.get(file.path) ?? new Uint8Array()).slice(file.offset, file.offset + args.len);
                file.offset += part.length;
                const response = new Uint8Array(part.length + 8);
                response.set(part);
                new DataView(response.buffer).setBigUint64(part.length, BigInt(part.length));
                return response;
              }
              case 'plugin:fs|write': {
                const file = handles.get(rid);
                const original = files.get(file.path) ?? new Uint8Array();
                files.set(file.path, Uint8Array.from([...original, ...args.data]));
                return args.data.length;
              }
              case 'plugin:fs|rename': files.set(args.newPath, files.get(args.oldPath)); files.delete(args.oldPath); return;
              case 'plugin:fs|remove': files.delete(path); return;
              case 'plugin:resources|close': handles.delete(rid); return;
              case 'community_settings': return { enabled: true, safeMode: false, officialRepository: 'lode-notes/official-plugins' };
              case 'community_plugins': return [structuredClone(plugin)];
              case 'community_catalog': return { plugins: [], stale: false };
              case 'community_run': {
                if (args.invocation.command !== 'select-line') return null;
                const request = async (operation, permission, ...values) => {
                  const id = ++call;
                  await args.requests.onmessage({ run: 1, call: id, operation, args: values, permissions: [permission] });
                  const reply = replies.get(id);
                  replies.delete(id);
                  if (!reply?.ok) throw new Error(reply?.value ?? 'Missing editor reply');
                  return reply.value;
                };
                const { portApp, portEditor } = await import('/templates/github-plugin/sdk/porting.ts');
                const { metadataCache } = portApp({
                  notes: {
                    resolveLink: (sourcePath, target) => request('notes.resolveLink', 'vault:read', sourcePath, target, true),
                  },
                  workspace: {},
                });
                fixture.linkDestinations = await Promise.all([
                  metadataCache.getFirstLinkpathDest('Today', ''),
                  metadataCache.getFirstLinkpathDest('Today', 'Home.md'),
                  metadataCache.getFirstLinkpathDest('#Heading', ''),
                ]);
                const editor = await portEditor({
                  snapshot: () => request('editor.snapshot', 'editor:read'),
                  applyTransaction: (changes, selection) => request('editor.applyTransaction', 'editor:write', changes, selection),
                });
                if (!editor) throw new Error('Expected an editor for the command');
                const { line } = editor.getCursor();
                await editor.setSelection({ line, ch: 0 }, { line, ch: editor.getLine(line).length });
                fixture.selectedLine = true;
                return null;
              }
              case 'community_reply': replies.set(args.call, args); return;
              case 'community_save_plugin_settings':
                if (args.id !== plugin.manifest.id || args.sha256 !== plugin.sha256 || !args.patch) throw new Error('Expected a profile settings patch');
                return plugin.settings = { ...plugin.settings, ...args.values };
              case 'community_activate_webview': {
                const { activate } = await import('/templates/github-plugin/src/examples/review-ui.ts');
                window.dispatchEvent(new CustomEvent(`lode:trusted-plugin:${args.token}`, { detail: () => ({
                  activate(api) {
                    fixture.api = api;
                    fixture.activations++;
                    activate(api);
                    api.workspace.onPaneChange((state) => fixture.paneStates.push(state));
                  },
                }) }));
                return;
              }
              default: return null;
            }
          },
        };
      }, mobile);

      await page.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded', timeout: 45_000 });
      await page.getByRole('button', { name: 'Open project', exact: true }).first().click();
      await page.getByRole('button', { name: mobile ? 'Review fixture' : 'Open folder…', exact: true }).click();
      await page.waitForFunction(() => window.fixture.api);
      assert.equal(await page.evaluate(() => window.fixture.api.platform), mobile ? 'mobile' : 'desktop');

      const findCommand = async (title) => {
        await page.getByRole('button', { name: 'Command palette', exact: true }).click();
        await page.getByRole('combobox', { name: 'Search the command palette' }).fill(title);
        return page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(title, { exact: true })) });
      };
      await (await findCommand('Review open note')).click();
      await page.getByText('Reviewing Home.md in pane 1').waitFor();
      const unavailable = await findCommand('Review open note');
      await unavailable.waitFor();
      assert.equal(await unavailable.getAttribute('aria-disabled'), 'true');
      await page.keyboard.press('Escape');

      if (!mobile) {
        const other = page.locator('[data-tree-path="Today.md"]');
        await other.click({ button: 'right' });
        await page.getByRole('menuitem', { name: 'Review this note' }).click();
        await page.getByText('Reviewing Today.md in pane 1').waitFor();
        assert.equal(await page.evaluate(() => window.fixture.api.workspace.getViews('review').length), 2);
        await page.evaluate(async () => {
          const { workspace } = window.fixture.api;
          const view = workspace.getViews('review')[1];
          const pane = await workspace.splitPane(0, 'horizontal');
          await workspace.moveTab(view.path, 0, pane);
        });
        await page.getByText('Reviewing Today.md in pane 2').waitFor();
        await page.evaluate(() => window.fixture.api.workspace.closePane(1));
        await page.getByText('Reviewing Today.md in pane 1').waitFor();
        await page.waitForFunction(() => window.fixture.paneStates.some(({ panes }) => panes.length === 2));
        await page.getByRole('button', { name: 'Close review' }).click();
        await page.getByText('Reviewing Home.md in pane 1').waitFor();
      }

      await (await findCommand('Open community plugins')).click();
      await page.getByRole('button', { name: /^Installed/ }).click();
      await page.getByRole('button', { name: 'Settings for Review fixture' }).click();
      const labelButton = page.getByRole('button', { name: /^Change review label/ });
      await labelButton.click();
      const pluginDialog = page.getByRole('dialog', { name: 'Review label' });
      await pluginDialog.getByRole('textbox', { name: 'Label' }).fill('Verify');
      await pluginDialog.getByRole('button', { name: 'Use label' }).click();
      await page.getByRole('button', { name: 'Change review label (Verify)' }).waitFor().catch(async (error) => {
        const settings = await page.evaluate(() => ({ values: window.fixture.api.settings, activations: window.fixture.activations }));
        throw new Error(JSON.stringify({ settings, errors, dialogs: await page.locator('dialog[open]').allTextContents() }), { cause: error });
      });
      assert.deepEqual(await page.evaluate(() => [window.fixture.api.settings.label, window.fixture.activations]), ['Verify', 1]);
      await labelButton.click();
      await pluginDialog.waitFor();
      await page.keyboard.press('Escape');
      await pluginDialog.waitFor({ state: 'hidden' });
      await labelButton.waitFor();
      await page.getByRole('button', { name: 'Close dialog' }).click();

      await page.getByRole('button', { name: 'Close review' }).click();
      const editor = page.locator('.cm-content');
      await editor.click();
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await page.keyboard.insertText('@review-');
      await page.keyboard.press('Control+Space');
      await page.locator('.cm-tooltip-autocomplete').getByRole('option', { name: /@review-/ }).click();
      assert.match(await editor.innerText(), /Verify/);
      assert.doesNotMatch(await editor.innerText(), /@review-/);
      await page.keyboard.press('Control+z');
      assert.match(await editor.innerText(), /@review-/);

      const before = await editor.innerText();
      await (await findCommand('Select current line')).click();
      await page.waitForFunction(() => window.fixture.selectedLine);
      assert.deepEqual(await page.evaluate(() => window.fixture.linkDestinations.map((file) => file?.path ?? null)),
        ['Today.md', 'Today.md', null]);
      assert.equal(await editor.innerText(), before);
      assert.equal(await page.evaluate(() => {
        const { EditorView } = window.fixture.api.codeMirror.view;
        const { doc, selection: { main: { from, to } } } = EditorView.findFromDOM(document.querySelector('.cm-editor')).state;
        return doc.sliceString(from, to);
      }), '@review-');

      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await server.close();
    }
  });
}
