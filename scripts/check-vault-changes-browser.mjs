import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

async function withProject(run, startInSample = false, pluginFixture = null, trusted = pluginFixture === 'trusted', exportPackages = []) {
  const server = await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 } });
    page.setDefaultTimeout(12_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    if (pluginFixture === 'services') {
      await page.route((url) => url.pathname === '/', async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': "frame-src 'none'" } });
      });
    }
    await page.addInitScript(({ pluginFixture, startInSample, trusted, exportPackages }) => {
      if (window !== window.top) return;
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const root = 'C:/Vault changes fixture';
      const keptNote = '---\npriority: "4" # keep\n---\n# Details\n\nIdentical notes.';
      const initial = Object.entries({
        '00 Home.md': '# Home\n\n[[Copy#Details]]\n\n[Copy note](Copy.md)\n\n[Fix me](missing.md)\n\n![Photo](images/copy.png)\n',
        'Copy.md': keptNote, 'Kept.md': keptNote, 'images/copy.png': 'same bytes', 'images/original.png': 'same bytes',
        'Board.canvas': '{"nodes":[{"type":"file","file":"Copy.md"},{"type":"file","file":"images/copy.png"}],"edges":[]}',
      }).map(([name, text]) => [root + '/' + name, text]);
      const files = new Map(JSON.parse(sessionStorage.getItem('fixture.files') ?? JSON.stringify(initial)));
      if (pluginFixture && !['commands', 'forms'].includes(pluginFixture) && !sessionStorage.getItem('fixture.files')) {
        files.set(root + '/00 Home.md', '# Home\n\n```plugin:fixture.shortcuts/block\nexample\n```\n\n![[plugin:fixture.shortcuts/embed example]]\n');
        for (const name of ['Copy.md', 'Kept.md']) files.set(root + '/' + name, keptNote + '\n\n#work/review\n');
      }
      const directories = new Set(JSON.parse(sessionStorage.getItem('fixture.dirs') ?? JSON.stringify([root, root + '/images'])));
      if (pluginFixture === 'forms') directories.add(root + '/Folder.md');
      const handles = new Map();
      const encoder = new TextEncoder();
      const decoder = new TextDecoder('utf-8', { ignoreBOM: true });
      let plugin = {
        manifest: { id: 'fixture.shortcuts', name: 'Shortcut Fixture', version: '1.0.0', apiVersion: 15, permissions: [],
          commands: [{ id: 'run', title: 'Run fixture command' }] },
        sha256: 'a'.repeat(64), repository: null, catalog: null, previousVersion: null, blocked: false, settings: {},
      };
      const provider = {
        manifest: { id: 'fixture.provider', name: 'Fixture Provider', version: '1.2.0', apiVersion: 15, permissions: [], services: ['lookup'] },
        sha256: 'b'.repeat(64), repository: null, catalog: null, previousVersion: null, blocked: false, settings: {},
      };
      if (pluginFixture && pluginFixture !== 'commands') {
        plugin.manifest.permissions = ['vault:read', 'vault:modify', 'editor:read', 'editor:write', 'storage:project'];
        if (pluginFixture === 'hooks') plugin.manifest.permissions.push('attachments:read');
        plugin.manifest.commands[0].noteMenu = true;
        plugin.manifest.panels = [{ id: 'form', title: 'Open fixture form' }];
        const grants = [
          { id: plugin.manifest.id, project: root, fingerprint: plugin.sha256, permissions: plugin.manifest.permissions },
        ];
        localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify(grants));
      }
      if (pluginFixture === 'forms') {
        plugin.manifest.commands.push({ id: 'inspect-target', title: 'Inspect fixture target' });
        plugin.manifest.menus = [{ command: 'inspect-target', surface: 'file-tree' }];
        plugin.manifest.settingsPages = ['form'];
      }
      if (pluginFixture === 'hooks') {
        plugin.manifest.panels[0].dock = 'right';
        plugin.manifest.toolbar = [{ kind: 'panel', id: 'form' }, { kind: 'command', id: 'run' }];
        plugin.manifest.events = ['project-open', 'note-open', 'note-save', 'note-rename', 'note-trash'];
        plugin.manifest.editor = ['analyze', 'complete'];
        plugin.manifest.renderers = [{ id: 'block', kind: 'block' }, { id: 'embed', kind: 'embed' }];
      }
      if (pluginFixture === 'automation') {
        plugin.manifest.panels[0].dock = 'tab';
        plugin.manifest.commands.push({ id: 'dialog', title: 'Open fixture as dialog' });
        plugin.manifest.commands.push({ id: 'edit', title: 'Run fixture transaction' });
        plugin.manifest.events = ['file-create', 'query-change'];
        plugin.manifest.queries = ['notes'];
        plugin.manifest.editor = ['analyze'];
        plugin.manifest.renderers = [{ id: 'block', kind: 'block' }];
        plugin.manifest.permissions.push('vault:write', 'vault:background-write', 'folders:write', 'attachments:read', 'attachments:write', 'editor:quick-fix');
        localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify([{
          id: plugin.manifest.id, project: root, fingerprint: plugin.sha256,
          permissions: plugin.manifest.permissions.filter((permission) => permission !== 'vault:background-write'),
        }]));
      }
      if (pluginFixture === 'services') {
        Object.assign(plugin.manifest, {
          panels: [{ id: 'form', title: 'Open fixture form', dock: 'tab', persistent: true, html: true }],
          toolbar: [{ kind: 'panel', id: 'form' }, { kind: 'command', id: 'run', location: 'status' }],
          events: ['project-open', 'timer', 'files-changed'],
          timers: ['tick'],
          postprocess: true,
          editorMarks: [{ text: 'Home', style: 'underline' }],
          dependencies: [{ id: provider.manifest.id, minVersion: '1.1.0', maxVersion: '2.0.0' }],
        });
        plugin.manifest.permissions.push('editor:extensions', 'views:html', 'markdown:postprocess', 'workspace:layout',
          'process:run', 'attachments:read', 'attachments:write', 'folders:write', 'plugins:call');
        localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify([plugin, provider].map(({ manifest, sha256 }) => ({
          id: manifest.id, project: root, fingerprint: sha256, permissions: manifest.permissions,
        }))));
      }
      if (trusted) {
        plugin.manifest.permissions = ['app:trusted'];
        if (pluginFixture === 'markdown') {
          plugin.manifest.permissions.push('editor:extensions');
          plugin.manifest.markdownSyntax = [{ id: 'term', style: 'highlight', body: 'markdown' }];
        }
        plugin.repository = 'fixture/trusted';
        plugin.catalog = 'fixture/catalog';
        localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify([{
          id: plugin.manifest.id, project: root, fingerprint: plugin.sha256, permissions: plugin.manifest.permissions,
        }]));
        files.set(root + '/00 Home.md', '# Home\n\n[Open plugin](lode://plugin/fixture.shortcuts/show)\n\n| **A** | B |\n| --- | --- |\n| a | b |\n');
        if (pluginFixture === 'markdown') {
          files.set(root + '/00 Home.md', '# Home\n\nA :fixture.shortcuts/term[**rich** [Visit child](Copy.md)] directive.\n\n![[Copy#Details]]\n');
          files.set(root + '/Copy.md', '# Details\n\n![[Kept#^probe]]\n\n## Subheading\n\nChild note.');
          files.set(root + '/Kept.md', ':fixture.shortcuts/term[**nested**] ^probe\n');
        }
        directories.add('C:/Trusted mount fixture');
        files.set('C:/Trusted mount fixture/Input.txt', 'external bytes');
      }
      if (pluginFixture === 'jobs' && !trusted) {
        Object.assign(plugin.manifest, {
          toolbar: [{ kind: 'command', id: 'run', location: 'status' }],
          events: ['workspace-change', 'index-ready', 'job'],
          jobs: ['refresh'],
          markdownSyntax: [{ id: 'term', style: 'highlight' }],
        });
        plugin.manifest.permissions.push('editor:extensions', 'process:run');
        localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify([{
          id: plugin.manifest.id, project: root, fingerprint: plugin.sha256, permissions: plugin.manifest.permissions,
        }]));
        if (!sessionStorage.getItem('fixture.files')) files.set(root + '/00 Home.md', '# Home\n\n:fixture.shortcuts/term[Portable term]\n');
      }
      if (pluginFixture === 'vault-events') {
        plugin.manifest.events = ['vault-change', 'note-cache-change', 'index-ready', 'files-changed'];
        localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify([{
          id: plugin.manifest.id, project: root, fingerprint: plugin.sha256, permissions: plugin.manifest.permissions,
        }]));
        files.set(root + '/00 Home.md', '\ufeff---\r\nreview:\r\n  stage: draft # keep this comment\r\n---\r\n'
          + '# Home 😀\r\n\r\n[[Shortcut#Details|Jump]] and [reference][copy].\r\n\r\n'
          + '> ![[images/copy.png]] ^photo\r\n\r\n`[[Ignored]]`\r\n\r\n[copy]: Copy.md\r\n');
        files.set(root + '/Copy.md', '---\naliases: [Shortcut]\n---\n# Details\n');
      }
      const exports = exportPackages.map(({ manifest, sha256 }) => ({
        manifest, sha256, repository: 'lode-notes/official-plugins', catalog: 'lode-notes/official-plugins',
        official: true, blocked: false, settings: {},
      }));
      if (exports.length) {
        localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify(exports.map(({ manifest, sha256 }) => ({
          id: manifest.id, project: root, fingerprint: sha256, permissions: manifest.permissions,
        }))));
      }
      const localPackage = 'C:/fixture-local.lode-plugin';
      if (pluginFixture === 'hooks') files.set(localPackage, JSON.stringify({ format: 1, manifest: plugin.manifest, code: 'build 1' }));
      const savedMountKey = 'fixture.external-mount';
      let mountSession;
      const savedMount = { id: 'fixture-mount', name: 'Trusted mount fixture', access: 'read' };
      window.pluginInvocations = [];

      const replies = new Map();
      let requestId = 0;
      let serial = 0;
      const persist = () => {
        sessionStorage.setItem('fixture.files', JSON.stringify([...files]));
        sessionStorage.setItem('fixture.dirs', JSON.stringify([...directories]));
      };
      const info = (path) => {
        const isFile = files.has(path);
        if (!isFile && !directories.has(path)) throw new Error('Missing fixture path ' + path);
        return { isFile, isDirectory: !isFile, isSymlink: false, size: isFile ? encoder.encode(files.get(path)).length : 0,
          mtime: path.endsWith('/Kept.md') ? '2026-04-01T00:00:00Z' : '2026-02-01T00:00:00Z',
          birthtime: path.endsWith('/Copy.md') ? '2026-01-01T00:00:00Z' : '2026-02-01T00:00:00Z' };
      };
      window.fixture = {
        read: (name) => files.get(root + '/' + name) ?? null,
        write: (name, text) => { files.set(root + '/' + name, text); persist(); },
        remove: (name) => { files.delete(root + '/' + name); persist(); },
        mkdir: (name) => { directories.add(root + '/' + name); persist(); },
        rebuild: (newPermissions) => {
          const bundle = JSON.parse(files.get(localPackage));
          bundle.code += ' rebuilt';
          if (newPermissions) bundle.manifest.permissions.push('vault:write');
          files.set(localPackage, JSON.stringify(bundle));
        },
      };
      if (startInSample && !sessionStorage.getItem('fixture.installed')) return;
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } }, callbacks: new Map(),
        transformCallback(callback) {
          this.callbacks.set(++serial, callback);
          return serial;
        },
        invoke: async (command, { path, paths, rid, len, data, options, buttons, id, oldPath, newPath, invocation, entries, requests, call, ok, value, source, destination, session, token, onEvent, action, project, revoke, previous, markdown, event, handler } = {}) => {
          switch (command) {
            case 'open_sample_project': {
              const sample = root + '/Sample project';
              const created = !directories.has(sample);
              if (created) {
                directories.add(sample);
                for (const entry of entries) {
                  const destination = sample + '/' + entry.path;
                  if (entry.kind === 'folder') directories.add(destination);
                  else files.set(destination, entry.markdown);
                }
                persist();
              }
              return { root: sample, created };
            }
            case 'community_settings': return {
              enabled: !!pluginFixture, safeMode: false, defaultRepository: pluginFixture === 'forms' ? 'fixture/catalog' : null,
            };
            case 'community_native_export':
              if (action.type !== 'status') throw new Error('Unexpected native export request');
              return { version: 'pandoc fixture', ebookConversion: true, ebookReaders: ['epub'], formats: [
                { writer: 'docx', label: 'Word', extension: 'docx', tableOfContents: true },
                { writer: 'html5', label: 'Pandoc HTML', extension: 'html', templateExtension: 'html', tableOfContents: true },
              ] };
            case 'community_plugins': return pluginFixture === 'services' ? [plugin, provider]
              : pluginFixture ? [plugin] : exports;
            case 'open_detached_note':
            case 'open_project_window': {
              if (window.fixtureWindowError) throw new Error(window.fixtureWindowError);
              const key = 'lode.detach-note.' + token;
              const { request } = JSON.parse(localStorage.getItem(key));
              (window.fixtureWindowRequests ??= []).push({ command, request });
              localStorage.setItem(key, JSON.stringify({ result: true }));
              return;
            }
            case 'community_activate_webview':
              if (project === root) mountSession = token;
              {
                const bundle = exportPackages.find(({ manifest }) => manifest.id === id);
                if (bundle) {
                  const load = new Function('lodeCodeMirror', bundle.webview + '\nreturn LodeWebviewPlugin;');
                  window.dispatchEvent(new CustomEvent('lode:trusted-plugin:' + token, { detail: load }));
                  return;
                }
              }
              window.dispatchEvent(new CustomEvent('lode:trusted-plugin:' + token, { detail: () => ({
                activate(api) {
                  window.trustedFixture = api;
                  api.addStyle('.trusted-probe { color: rgb(15, 25, 35); }');
                  api.codeMirror.register(api.codeMirror.view.EditorView.editorAttributes.of({ 'data-test-extension': 'active' }));
                  api.workspace.registerView('report', 'Trusted report', (element) => { element.textContent = 'Scripted view body'; });
                  api.workspace.registerWidget('status', (element) => {
                    element.classList.add('trusted-probe');
                    element.textContent = 'Trusted widget';
                  });
                  api.workspace.registerFileViewer('png', (element, { path }) => { element.textContent = 'Custom viewer: ' + path; });
                  api.registerProtocolHandler('show', () => api.workspace.openView('report', 2));
                  for (const surface of ['reading', 'live-preview', 'export']) api.registerMarkdownHook(surface, (element) => {
                    element.dataset.trustedMarkdown = surface;
                    return () => { delete element.dataset.trustedMarkdown; };
                  });
                  if (pluginFixture === 'markdown') {
                    window.markdownMounts = [];
                    api.markdown.registerInlineSerializer('term', ({ html }) => `<span class="fixture-inline" onclick="throw 1">${html}</span>`);
                    window.removeMarkdownHooks = ['reading', 'live-preview', 'export'].map((surface) =>
                      api.markdown.registerRenderHook(surface, (element, { signal, ...context }) => {
                        const mount = { ...context, cleanups: 0, aborted: false };
                        window.markdownMounts.push(mount);
                        element.dataset.fixtureScope = `${context.surface}:${context.path}:${context.fragment}`;
                        return () => {
                          mount.cleanups++;
                          mount.aborted = signal.aborted;
                          delete element.dataset.fixtureScope;
                        };
                      }));
                  }
                },
              }) }));
              return;
            case 'community_manage_mounts':
              if (revoke === savedMount.id) localStorage.removeItem(savedMountKey);
              return localStorage.getItem(savedMountKey)
                ? [{ mount: savedMount, path: 'C:/Trusted mount fixture', sha256: plugin.sha256 }] : [];
            case 'community_mount': {
              if (token !== mountSession) throw new Error('Inactive mount session.');
              if (action.type === 'stop') { mountSession = undefined; return null; }
              if (action.type === 'request') { localStorage.setItem(savedMountKey, 'allowed'); return savedMount; }
              const granted = localStorage.getItem(savedMountKey);
              if (action.type === 'grants') return granted ? [savedMount] : [];
              if (!granted || action.id !== savedMount.id) throw new Error('This mount grant is unavailable.');
              if (action.type === 'read' && action.path === 'Input.txt') return btoa('external bytes');
              throw new Error('Unexpected saved mount operation.');
            }
            case 'community_install': {
              const trustedUpdate = source.kind === 'catalogBatch' ? source.releases[0] : source;
              if (pluginFixture === 'trusted' && trustedUpdate?.id === 'fixture.shortcuts') {
                plugin = { ...plugin, manifest: { ...plugin.manifest, version: '1.1.0' }, previousVersion: plugin.manifest.version, sha256: trustedUpdate.sha256 };
                return plugin;
              }
              const bundle = JSON.parse(source.package);
              plugin = { ...plugin, manifest: bundle.manifest, sha256: bundle.code === 'build 1' ? plugin.sha256 : source.package.length.toString(16).padStart(64, '0') };
              return plugin;
            }
            case 'community_catalog': return { stale: false, plugins: [
              { id: 'fixture.catalog-current', name: 'Current catalog package', author: 'Fixture', version: '1.0.0',
                description: 'Compatible plugin', repository: 'fixture/plugin-current', sha256: 'b'.repeat(64), apiVersion: 15 },
              { id: 'fixture.catalog-future', name: 'Future catalog package', author: 'Fixture', version: '1.0.0',
                description: 'Future plugin', repository: 'fixture/plugin-future', sha256: 'd'.repeat(64), apiVersion: 16 },
              ...(pluginFixture === 'trusted' ? [{ id: 'fixture.shortcuts', name: 'Shortcut Fixture', author: 'Fixture', version: '1.1.0',
                description: 'Trusted update', repository: 'fixture/trusted', sha256: '2'.repeat(64), apiVersion: 15 }] : []),
            ] };
            case 'community_run':
              window.pluginInvocations.push(session ? { ...invocation, session } : invocation);
              return await window.pluginHook?.(invocation, async (operation, ...args) => {
                const call = ++requestId;
                const permissions = pluginFixture === 'automation' && invocation.kind === 'event' && operation === 'notes.create'
                  ? ['vault:write', 'vault:background-write'] : pluginFixture === 'vault-events' && operation === 'notes.updateFrontmatter' ? ['vault:modify'] : [];
                await requests.onmessage({ run: 1, call, operation, args, permissions });
                const reply = replies.get(call);
                replies.delete(call);
                if (!reply?.ok) throw new Error(reply?.value ?? 'Missing fixture reply');
                return reply.value;
              }) ?? null;
            case 'community_reply': replies.set(call, { ok, value }); return;
            case 'select_project_folder': return root;
            case 'plugin:dialog|open':
              if (options?.title === 'Choose an external folder for this plugin') return 'C:/Trusted mount fixture';
              return options?.filters?.[0]?.extensions?.includes('lode-plugin') ? localPackage : root;
            case 'plugin:dialog|message': return pluginFixture === 'hooks' || pluginFixture === 'trusted' ? buttons?.OkCancelCustom?.[0] ?? 'Ok' : null;
            case 'plugin:path|join': return paths.join('/').replace(/\\/gu, '/');
            case 'plugin:event|listen':
              if (event === 'tauri://close-requested') window.fixtureCloseRequested = window.__TAURI_INTERNALS__.callbacks.get(handler);
              return 1;
            case 'plugin:window|destroy': window.fixtureWindowDestroyed = true; return;
            case 'plugin:fs|exists': return directories.has(path) || files.has(path);
            case 'plugin:fs|watch':
              window.emitFileEvent = (event) => onEvent.onmessage(event);
              return ++serial;
            case 'plugin:fs|mkdir': directories.add(path); persist(); return;
            case 'plugin:fs|read_dir': return [...files.keys(), ...directories].filter((item) => item.startsWith(path + '/') &&
              !item.slice(path.length + 1).includes('/')).map((item) => ({ name: item.slice(path.length + 1), ...info(item) }));
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return info(path);
            case 'plugin:fs|fstat': return info(handles.get(rid).path);
            case 'plugin:fs|read_file':
              await window.fixtureBeforeRead?.(path);
              if (!files.has(path)) throw new Error('Fixture file is missing');
              return [...encoder.encode(files.get(path))];
            case 'plugin:fs|open':
              if (options?.createNew) {
                if (files.has(path) || directories.has(path)) throw new Error('Fixture path exists');
                files.set(path, ''); persist();
              }
              info(path);
              handles.set(++serial, { path, at: 0 }); return serial;
            case 'plugin:fs|read': {
              const file = handles.get(rid);
              const bytes = encoder.encode(files.get(file.path)).slice(file.at, file.at + len);
              file.at += bytes.length;
              const count = new Uint8Array(8);
              new DataView(count.buffer).setBigUint64(0, BigInt(bytes.length));
              return [...bytes, ...count];
            }
            case 'plugin:fs|write': {
              const file = handles.get(rid);
              files.set(file.path, files.get(file.path) + decoder.decode(Uint8Array.from(data))); persist(); return data.length;
            }
            case 'save_project_text': {
              await window.fixtureBeforeSave?.(path);
              const current = files.get(path);
              if (current === undefined) throw { unavailable: 'Fixture file is missing' };
              if (current !== previous) return current;
              files.set(path, markdown);
              persist();
              return null;
            }
            case 'move_project_file':
              await window.fixtureBeforeRename?.(source, destination);
              if (!files.has(source)) throw new Error('Fixture file is missing');
              if (files.has(destination) || directories.has(destination)) throw new Error('A file or folder with that name already exists.');
              files.set(destination, files.get(source));
              files.delete(source);
              persist(); return;
            case 'plugin:fs|rename':
              await window.fixtureBeforeRename?.(oldPath, newPath);
              if (directories.has(oldPath)) {
                for (const directory of [...directories]) if (directory === oldPath || directory.startsWith(oldPath + '/')) {
                  directories.delete(directory);
                  directories.add(newPath + directory.slice(oldPath.length));
                }
                for (const [name, text] of [...files]) if (name.startsWith(oldPath + '/')) {
                  files.delete(name);
                  files.set(newPath + name.slice(oldPath.length), text);
                }
              } else {
                files.set(newPath, files.get(oldPath));
                files.delete(oldPath);
              }
              persist(); return;
            case 'plugin:fs|remove': files.delete(path); directories.delete(path); persist(); return;
            case 'plugin:resources|close': handles.delete(rid); return;
            default: return null;
          }
        },
      };
    }, { pluginFixture, startInSample, trusted, exportPackages });

    const read = (path) => page.evaluate((name) => window.fixture.read(name), path);
    const openProject = async () => {
      await page.getByRole('button', { name: 'Open project', exact: true }).click();
      await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
      await page.locator('.cm-content').filter({ hasText: /Home|Identical notes/u }).first().waitFor();
    };
    await page.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded', timeout: 30_000 });
    if (!startInSample) await openProject();
    await run({ page, read, openProject });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
}

test('moving a note takes only exclusive attachments and rechecks sharing before writing', { timeout: 90_000 }, () =>
  withProject(async ({ page, read, openProject }) => {
    await page.evaluate(() => {
      window.fixture.write('00 Home.md', '# Home\n\n![mine](mine.png)\n\n![[shared.png]]\n\n[board](board.png)');
      for (const file of ['mine.png', 'shared.png', 'board.png']) window.fixture.write(file, file);
      window.fixture.write('Kept.md', '![shared](shared.png)');
      window.fixture.write('Board.canvas', JSON.stringify({ nodes: [{ type: 'file', file: 'board.png' }] }));
      sessionStorage.setItem('fixture.installed', 'true');
    });
    await page.reload();
    await openProject();
    await page.getByRole('button', { name: 'Command palette', exact: true }).click();
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByRole('combobox').fill('>Move note');
    await palette.getByRole('option').filter({ has: page.getByText('Move note', { exact: true }) }).click();
    const move = page.getByRole('dialog', { name: 'Move files' });
    await move.getByLabel('Destination folder').selectOption('images');
    const include = move.getByRole('checkbox', { name: /Move attachments used only/ });
    assert.equal(await include.isChecked(), false);
    await include.check();
    await move.getByText('images/mine.png', { exact: true }).waitFor();
    assert.equal(await move.locator('.relocation-preview li').count(), 2);
    await page.evaluate(() => window.fixture.write('Copy.md', '![[mine.png]]'));
    const submit = move.getByRole('button', { name: 'Move', exact: true });
    await submit.click();
    await move.getByText(/Attachment links changed/).waitFor();
    assert.equal(await read('mine.png'), 'mine.png');
    await page.evaluate(() => window.fixture.write('Copy.md', 'No references'));
    await submit.click();
    await move.waitFor({ state: 'hidden' });
    assert.equal(await read('images/mine.png'), 'mine.png');
    assert.equal(await read('mine.png'), null);
    assert.equal(await read('shared.png'), 'shared.png');
    assert.equal(await read('board.png'), 'board.png');
    assert.match(await read('images/00 Home.md'), /!\[mine\]\(mine\.png\)[\s\S]*\[board\]\(\.\.\/board\.png\)/);
  }, true));

test('project media players copy a timestamp link that seeks when followed', { timeout: 90_000 }, () =>
  withProject(async ({ page }) => {
    await page.evaluate(() => {
      // Two seconds of silent 8-bit PCM.
      const pcm = new Uint8Array(44 + 16_000).fill(128, 44);
      const view = new DataView(pcm.buffer);
      for (const [offset, name] of [[0, 'RIFF'], [8, 'WAVEfmt '], [36, 'data']]) {
        pcm.set(new TextEncoder().encode(name), offset);
      }
      for (const [offset, value] of [[4, pcm.length - 8], [16, 16], [24, 8000], [28, 8000], [40, pcm.length - 44]]) {
        view.setUint32(offset, value, true);
      }
      for (const [offset, value] of [[20, 1], [22, 1], [32, 1], [34, 8]]) view.setUint16(offset, value, true);
      const media = new Blob([pcm], { type: 'audio/wav' });
      window.__TAURI_INTERNALS__.convertFileSrc = () => URL.createObjectURL(media);
      Object.defineProperty(navigator.clipboard, 'writeText', { value: async (text) => { window.copiedMediaLink = text; } });
      window.fixture.write('images/Clip #1.wav', '');
      window.fixture.write('00 Home.md', '# Home\n\n[Clip](/images/Clip%20%231.wav#t=0.5)\n');
    });
    const run = async (title) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      const palette = page.getByRole('dialog', { name: 'Command palette' });
      await palette.getByRole('combobox').fill('>' + title);
      await palette.getByRole('option').filter({ has: page.getByText(title, { exact: true }) }).click();
      await palette.waitFor({ state: 'hidden' });
    };
    await run('Refresh project');
    await page.locator('.cm-content').filter({ hasText: 'Clip' }).waitFor();
    await run('Switch to Read');
    const reading = page.locator('.reading-pane');
    await reading.getByRole('link', { name: 'Clip', exact: true }).waitFor();
    await page.waitForFunction(() => document.querySelector('.reading-pane audio')?.currentTime === 0.5);
    await reading.getByRole('button', { name: 'Copy link at current time', exact: true }).click();
    assert.equal(await page.evaluate(() => window.copiedMediaLink), '[Clip #1.wav · 0:00.500](/images/Clip%20%231.wav#t=0.5)');
    await reading.getByRole('link', { name: 'Clip', exact: true }).click();
    const attachment = page.locator('.attachment-pane');
    await page.waitForFunction(() => document.querySelector('.attachment-pane audio')?.currentTime === 0.5);
    await attachment.locator('audio').evaluate((player) => { player.currentTime = 1.125; });
    await attachment.getByRole('button', { name: 'Copy link at current time', exact: true }).click();
    assert.equal(await page.evaluate(() => window.copiedMediaLink), '[Clip #1.wav · 0:01.125](/images/Clip%20%231.wav#t=1.125)');
  }));

test('note covers pick an image, preview and save the crop, and remove it from Reading view', { timeout: 90_000 }, () =>
  withProject(async ({ page, read }) => {
    await page.evaluate(() => window.fixture.write('images/cover.svg',
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400"><rect width="400" height="400" fill="orange"/></svg>'));
    const run = async (title) => {
      await page.keyboard.press('Control+k');
      const palette = page.getByRole('dialog', { name: 'Command palette' });
      await palette.getByRole('combobox').fill('>' + title);
      await palette.getByRole('option').filter({ has: page.getByText(title, { exact: true }) }).click();
    };
    await run('Refresh project');
    await run('Set note cover…');
    const picker = page.getByRole('dialog', { name: 'Choose note cover' });
    await picker.getByRole('combobox', { name: 'Search project images' }).fill('cover.svg');
    await picker.getByRole('option', { name: /cover\.svg/ }).click();
    const cover = page.locator('[data-lode-part="note-cover"]');
    await cover.locator('img').waitFor();
    await page.waitForFunction(() => document.querySelector('[data-lode-part="note-cover"] img')?.naturalWidth > 0);
    await cover.getByRole('button', { name: 'Reposition cover' }).click();
    await cover.getByRole('slider', { name: 'Vertical position' }).press('End');
    await cover.getByRole('button', { name: 'Save position' }).click();
    await page.waitForFunction(() => /image: \/images\/cover\.svg\s+x: 50\s+y: 100/.test(window.fixture.read('00 Home.md')));
    await run('Switch to Read');
    await page.locator('[data-note-view="read"]').locator('[data-lode-part="note-cover"] img').waitFor();
    assert.equal(await cover.locator('img').evaluate((image) => getComputedStyle(image).objectPosition), '50% 100%');
    await cover.getByRole('button', { name: 'Remove cover' }).click();
    await cover.waitFor({ state: 'detached' });
    await page.waitForFunction(() => !window.fixture.read('00 Home.md').includes('lode-cover:'));
    assert.match(await read('images/cover.svg'), /<svg/);
    assert.match(await read('00 Home.md'), /# Home/);
  }));

test('relationship graph arranges notes, connects a reference, and creates a linked child', { timeout: 90_000 }, () =>
  withProject(async ({ page, read }) => {
    await page.evaluate(() => window.fixture.write('00 Home.md',
      '---\nup: "[[Copy]]"\ndown: "[[Kept]]"\nrelationship.cites: "[[Copy]]"\n---\n\n# Home\n'));
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    const run = async (title) => {
      await page.keyboard.press('Control+k');
      await palette.getByRole('combobox').fill('>' + title);
      await palette.getByRole('option').filter({ has: page.getByText(title, { exact: true }) }).click();
    };
    await run('Refresh project');
    await run('Show note relationships');
    await page.getByRole('button', { name: 'Show relationship graph' }).click();
    const graph = page.getByRole('group', { name: 'Relationship graph' });
    const active = graph.getByText('00 Home', { exact: true });
    const parents = graph.getByRole('region', { name: 'Parents' });
    const children = graph.getByRole('region', { name: 'Children' });
    const references = graph.getByRole('region', { name: 'cites', exact: true });
    assert.ok((await parents.boundingBox()).y < (await active.boundingBox()).y);
    assert.ok((await children.boundingBox()).y > (await active.boundingBox()).y);
    assert.ok((await references.boundingBox()).x > (await active.boundingBox()).x);

    await graph.getByRole('combobox', { name: 'Relationship type' }).selectOption('relationship.references');
    await graph.getByRole('button', { name: 'Connect note…' }).click();
    await page.getByRole('dialog', { name: 'Choose a note to connect' }).getByRole('option').filter({ hasText: 'Kept' }).click();
    await graph.getByRole('region', { name: 'References', exact: true }).getByRole('button', { name: 'Kept' }).waitFor();

    await graph.getByText('Create linked child').click();
    await graph.getByRole('textbox', { name: 'Child note title' }).fill('New child');
    await graph.getByRole('button', { name: 'Create', exact: true }).click();
    await children.getByRole('button', { name: 'New child' }).click();
    await parents.getByRole('button', { name: '00 Home' }).waitFor();
    assert.match(await read('00 Home.md'), /relationship\.references.*\[Kept\]\(Kept\.md\)/u);
    assert.match(await read('New child.md'), /up.*\[00 Home\]\(00%20Home\.md\)/u);
    await page.getByRole('button', { name: 'Show relationship list' }).click();
    await graph.waitFor({ state: 'hidden' });
  }));

test('pasted images can be previewed, cancelled, and named before saving', { timeout: 90_000 }, () =>
  withProject(async ({ page, read }) => {
    const note = '00 Home.md';
    const editor = page.locator('.document-pane[data-active] .cm-content');
    const dialog = page.getByRole('dialog', { name: 'Name pasted image' });
    const name = dialog.getByRole('textbox', { name: 'File name (.png)' });
    const pasteImage = async (filename) => {
      await editor.press('Control+End');
      await editor.evaluate((element, filename) => {
        const png = atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aP9sAAAAASUVORK5CYII=');
        const file = new File([Uint8Array.from(png, (char) => char.charCodeAt(0))], filename, { type: 'image/png' });
        const clipboardData = new DataTransfer();
        clipboardData.items.add(file);
        element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
      }, filename);
    };

    await pasteImage('Immediate.png');
    await page.waitForFunction(() => window.fixture.read('00 Home.md').includes('![Immediate.png](Immediate.png)'));
    assert.notEqual(await read('Immediate.png'), null);
    assert.equal(await dialog.count(), 0);

    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const sections = page.getByRole('navigation', { name: 'Settings sections' });
    await sections.getByRole('button', { name: 'Editor', exact: true }).click();
    await page.getByRole('switch', { name: 'Name pasted images before saving' }).click();
    await sections.getByRole('button', { name: 'Project files', exact: true }).click();
    await page.getByLabel('Save new attachments').selectOption('subfolder');
    await page.getByRole('button', { name: 'Close dialog' }).click();

    const original = await read(note);
    await pasteImage('image.png');
    await dialog.getByText('Save to: Attachments', { exact: true }).waitFor();
    await dialog.getByText('File size: 68 byte', { exact: true }).waitFor();
    const preview = dialog.getByRole('img', { name: 'Pasted image preview' });
    assert.equal(await preview.evaluate(async (img) => { await img.decode(); return img.naturalWidth; }), 1);
    assert.match(await name.inputValue(), /^Screenshot /u);
    await name.fill('Cancelled');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await read('Attachments/Cancelled.png'), null);
    assert.equal(await read(note), original);

    await page.evaluate(() => {
      window.fixture.mkdir('Attachments');
      window.fixture.write('Attachments/Meeting notes.png', 'existing');
    });
    await pasteImage('image.png');
    await name.fill('../bad');
    assert.equal(await dialog.getByRole('button', { name: 'Save image' }).isEnabled(), false);
    await name.fill('Meeting notes');
    await name.press('Enter');
    await page.waitForFunction(() => window.fixture.read('00 Home.md').includes('Attachments/Meeting%20notes%20%282%29.png'));
    assert.equal(await read('Attachments/Meeting notes.png'), 'existing');
    assert.notEqual(await read('Attachments/Meeting notes (2).png'), null);
  }));

test('new attachments use per-note folders until the setting is switched off', { timeout: 90_000 }, () =>
  withProject(async ({ page, read, openProject }) => {
    const openProjectFiles = async () => {
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Project files', exact: true }).click();
    };
    const pasteImage = async (name) => {
      const editor = page.locator('.document-pane[data-active] .cm-content');
      await editor.press('Control+End');
      await editor.evaluate((element, name) => {
        const clipboardData = new DataTransfer();
        clipboardData.items.add(new File(['image bytes'], name, { type: 'image/png' }));
        element.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
      }, name);
    };
    const perNote = page.getByRole('switch', { name: 'Use a subfolder for each note' });
    const closeSettings = page.getByRole('button', { name: 'Close dialog' });

    await openProjectFiles();
    await page.getByLabel('Save new attachments').selectOption('shared');
    assert.equal(await perNote.isChecked(), false);
    await perNote.check();
    await closeSettings.click();
    await page.reload();
    await openProject();

    await pasteImage('Per note.png');
    await page.waitForFunction(() => window.fixture.read('00 Home.md').includes('Attachments/00%20Home/Per%20note.png'));
    assert.notEqual(await read('Attachments/00 Home/Per note.png'), null);

    await openProjectFiles();
    await perNote.uncheck();
    await closeSettings.click();
    await pasteImage('Shared again.png');
    await page.waitForFunction(() => window.fixture.read('00 Home.md').includes('Attachments/Shared%20again.png'));
    assert.notEqual(await read('Attachments/Shared again.png'), null);
    assert.notEqual(await read('Attachments/00 Home/Per note.png'), null);
  }));

test('editor selection becomes linked notes through the command palette', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const editor = page.locator('.document-pane[data-active] .cm-content');
    await editor.press('Control+Home');
    await editor.press('Control+Shift+End');
    await page.keyboard.insertText('- First topic\n  - Child item\n- Second topic');
    await editor.press('Control+Home');
    await editor.press('Control+Shift+End');
    await page.keyboard.press('Control+k');
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByRole('combobox').fill('>Turn list items into linked notes');
    await palette.getByRole('option', { name: /Turn list items into linked notes/u }).click();
    await page.getByText('Created 2 linked notes', { exact: true }).waitFor();
    assert.equal(await read('00 Home.md'), '- [[First topic]]\n- [[Second topic]]');
    assert.equal(await read('First topic.md'), 'First topic\n- Child item');
    assert.equal(await read('Second topic.md'), 'Second topic');
  }));

test('autosave accepts an outside rewrite of the note line endings and BOM', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const path = '00 Home.md';
    const original = await read(path);
    const rewritten = '\ufeff' + original.replaceAll('\n', '\r\n');
    await page.evaluate(({ path, rewritten }) => {
      window.fixtureBeforeSave = (absolute) => {
        if (!absolute.endsWith('/' + path)) return;
        delete window.fixtureBeforeSave;
        window.fixture.write(path, rewritten);
      };
    }, { path, rewritten });
    await page.locator('.document-pane[data-active] .cm-content').press('Control+End');
    await page.keyboard.insertText('My edit');
    await page.waitForFunction(({ path, rewritten }) => window.fixture.read(path) === rewritten + 'My edit', { path, rewritten });
    assert.equal(await page.getByText('This note also changed outside Lode.').count(), 0);
  }));

test('autosave presents both versions when another writer saves the same note', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const path = '00 Home.md';
    const original = await read(path);
    const outside = original + '\nExternal edit\n';
    const editor = page.locator('.document-pane[data-active] .cm-content');
    await page.evaluate(({ path, outside }) => {
      window.fixtureBeforeSave = (absolute) => {
        if (!absolute.endsWith('/' + path)) return;
        delete window.fixtureBeforeSave;
        window.fixture.write(path, outside);
      };
    }, { path, outside });
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText('My edit');
    await page.getByText('This note also changed outside Lode.', { exact: true }).waitFor();
    assert.equal(await read(path), outside);
    await page.getByRole('button', { name: 'Compare', exact: true }).click();
    const comparison = page.getByRole('dialog', { name: 'Compare versions' });
    assert.match(await comparison.getByLabel('Your edits').inputValue(), /My edit/u);
    assert.equal(await comparison.getByLabel('Other version').inputValue(), outside);
    await comparison.getByRole('button', { name: 'Keep my edits' }).click();
    await comparison.waitFor({ state: 'hidden' });
    assert.match(await read(path), /My edit/u);
  }));

test('autosave waits for a briefly missing note and saves the draft without a conflict', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const path = '00 Home.md';
    const original = await read(path);
    await page.evaluate(({ path, original }) => {
      window.missingNoteNoticeShown = false;
      new MutationObserver(() => {
        if (document.body.textContent.includes('This note was moved or deleted outside Lode.')) window.missingNoteNoticeShown = true;
      }).observe(document.body, { subtree: true, childList: true });
      window.fixtureBeforeSave = (absolute) => {
        if (!absolute.endsWith('/' + path)) return;
        delete window.fixtureBeforeSave;
        window.fixture.remove(path);
        window.emitFileEvent({ paths: [absolute], type: { remove: {} } });
        setTimeout(() => window.fixture.write(path, original), 350);
      };
    }, { path, original });
    await page.locator('.document-pane[data-active] .cm-content').press('Control+End');
    await page.keyboard.insertText('My edit');
    await page.waitForFunction(({ path, original }) => window.fixture.read(path) === original + 'My edit', { path, original });
    assert.equal(await page.evaluate(() => window.missingNoteNoticeShown), false);
  }));

test('an unreadable note keeps its draft and resumes autosave when it is readable', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const path = '00 Home.md';
    const original = await read(path);
    await page.evaluate((path) => {
      const unavailable = (absolute) => {
        if (absolute.endsWith('/' + path)) throw { unavailable: 'Fixture file is unreadable' };
      };
      window.fixtureBeforeSave = unavailable;
      window.fixtureBeforeRead = unavailable;
    }, path);
    const editor = page.locator('.document-pane[data-active] .cm-content');
    await editor.press('Control+End');
    await page.keyboard.insertText('My edit');
    const unavailable = page.getByText('This note is currently unavailable on disk.', { exact: true });
    await unavailable.waitFor();
    assert.equal(await page.getByText('This note was moved or deleted outside Lode.').count(), 0);
    assert.equal(await read(path), original);
    assert.match(await editor.textContent(), /My edit/u);
    await page.evaluate(() => { delete window.fixtureBeforeSave; delete window.fixtureBeforeRead; });
    await page.getByRole('button', { name: 'Retry', exact: true }).click();
    await unavailable.waitFor({ state: 'hidden' });
    await page.waitForFunction(({ path, original }) => window.fixture.read(path) === original + 'My edit', { path, original });
  }));

test('a clean note tab stays open through a brief disappearance', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const path = '00 Home.md';
    const original = await read(path);
    const tab = page.locator('[role="tab"][title="00 Home.md"]');
    await tab.waitFor();
    await page.evaluate(async ({ path, original }) => {
      const absolute = 'C:/Vault changes fixture/' + path;
      window.fixture.remove(path);
      window.emitFileEvent({ paths: [absolute], type: { remove: {} } });
      await new Promise((resolve) => setTimeout(resolve, 450));
      window.fixture.write(path, original);
      window.emitFileEvent({ paths: [absolute], type: { create: {} } });
    }, { path, original });
    assert.equal(await tab.isVisible(), true);

    await page.evaluate((path) => {
      window.fixture.remove(path);
      window.emitFileEvent({ paths: ['C:/Vault changes fixture/' + path], type: { remove: {} } });
    }, path);
    await tab.waitFor({ state: 'detached' });
  }));

test('a watched note moved outside Lode can be saved as a copy', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const path = '00 Home.md';
    const original = await read(path);
    const editor = page.locator('.document-pane[data-active] .cm-content');
    await editor.press('Control+End');
    await page.keyboard.insertText('Unpublished edit');
    await page.evaluate(({ path, original }) => {
      window.fixture.remove(path);
      window.fixture.write('Moved.md', original);
      window.fixture.write('00 Home (recovered).md', 'Existing copy');
      window.emitFileEvent({ paths: ['C:/Vault changes fixture/' + path], type: { remove: {} } });
    }, { path, original });
    await page.getByText('This note was moved or deleted outside Lode.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Save as copy', exact: true }).click();
    await editor.filter({ hasText: 'Unpublished edit' }).waitFor();
    await page.getByText('Draft saved as a copy', { exact: true }).waitFor();
    assert.equal(await read(path), null);
    assert.equal(await read('Moved.md'), original);
    assert.equal(await read('00 Home (recovered).md'), 'Existing copy');
    assert.equal(await read('00 Home (recovered 2).md'), original + 'Unpublished edit');
  }));

test('a note deleted before autosave can be recovered and discarded', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const path = '00 Home.md';
    const original = await read(path);
    const editor = page.locator('.document-pane[data-active] .cm-content');
    const recovery = page.getByRole('dialog', { name: 'File Recovery', exact: true });
    const openRecovery = async (command) => {
      await page.keyboard.press('Control+k');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(`>${command}`);
      await page.keyboard.press('Enter');
      await recovery.waitFor();
    };
    await page.evaluate((path) => window.fixture.remove(path), path);
    await editor.press('Control+End');
    await page.keyboard.insertText('Recover this draft');
    const missing = page.getByText('This note was moved or deleted outside Lode.', { exact: true });
    await missing.waitFor();
    await openRecovery('File Recovery for current note');
    await recovery.getByRole('option', { name: /^00 Home\.md · Unsaved draft/u }).waitFor({ state: 'attached' });
    await recovery.getByRole('button', { name: 'Recover as copy' }).click();
    await recovery.waitFor({ state: 'hidden' });
    await page.getByText('Recovered as a new note', { exact: true }).waitFor();
    await page.locator('[role="tab"][title="00 Home.md"]').waitFor({ state: 'detached' });
    assert.equal(await read('00 Home (recovered).md'), original + 'Recover this draft');
    assert.equal(await read(path), null);

    await page.evaluate(() => window.fixture.remove('00 Home (recovered).md'));
    await editor.press('Control+End');
    await page.keyboard.insertText('Discard this edit');
    await missing.waitFor();
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
    await page.getByRole('dialog', { name: 'Discard draft' }).getByRole('button', { name: 'Discard', exact: true }).click();
    await missing.waitFor({ state: 'hidden' });
    await page.getByText('Draft discarded', { exact: true }).waitFor();
    assert.equal(await read('00 Home (recovered).md'), null);
    await openRecovery('File Recovery');
    await recovery.getByRole('option', { name: /^00 Home\.md · Unsaved draft/u }).waitFor({ state: 'attached' });
    assert.equal(await recovery.getByRole('option', { name: /^00 Home \(recovered\)\.md · Unsaved draft/u }).count(), 0);
  }));

test('normal window close checkpoints a missing note before exiting', { timeout: 60_000 }, () =>
  withProject(async ({ page }) => {
    const editor = page.locator('.document-pane[data-active] .cm-content');
    await editor.press('Control+End');
    await page.keyboard.insertText('Keep through close');
    await page.evaluate(async () => {
      window.fixture.remove('00 Home.md');
      await window.fixtureCloseRequested({ event: 'tauri://close-requested', id: 1 });
    });
    assert.equal(await page.evaluate(() => window.fixtureWindowDestroyed), true);
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>File Recovery for current note');
    await page.keyboard.press('Enter');
    const recovery = page.getByRole('dialog', { name: 'File Recovery', exact: true });
    await recovery.getByRole('option', { name: /^00 Home\.md · Unsaved draft/u }).waitFor({ state: 'attached' });
    assert.match(await recovery.locator('textarea').inputValue(), /Keep through close/u);
  }));

test('creates, opens, hides, and reveals folder notes in Files', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const tree = page.getByRole('navigation', { name: 'Project files' });
    const row = (path) => tree.locator(`[data-tree-path="${path}"]`);
    const run = async (command) => {
      await page.keyboard.press('Control+k');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(command);
      await page.keyboard.press('Enter');
    };
    const createFromFolder = async (path) => {
      await row(path).click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Create folder note', exact: true }).click();
      return page.getByRole('dialog', { name: 'Create folder note' });
    };

    const plain = await createFromFolder('images');
    assert.equal(await plain.getByLabel('File name').inputValue(), 'images');
    await plain.getByRole('button', { name: 'Create note', exact: true }).click();
    await plain.waitFor({ state: 'hidden' });
    assert.equal(await read('images/images.md'), '# images\n\n');

    await page.evaluate(() => {
      for (const folder of ['images/Planning.md', 'Templates', 'Templates/_defaults', 'Templates/_defaults/images']) window.fixture.mkdir(folder);
      window.fixture.write('images/Planning.md/Child.md', '# Child\n');
      window.fixture.write('Templates/_defaults/images/Default.md', '# {{title}}\n\nOwner: {{prompt: Owner}}\n');
    });
    await run('>Refresh project');
    await row('images').getByRole('button', { name: 'Expand images' }).click();
    const nested = await createFromFolder('images/Planning.md');
    await nested.getByRole('button', { name: 'Create note', exact: true }).click();
    const template = page.getByRole('dialog', { name: 'New note from template' });
    assert.equal(await template.getByLabel('File name').inputValue(), 'Planning.md');
    assert.equal(await template.getByLabel('File name').getAttribute('readonly'), '');
    await template.getByLabel('Owner').fill('Pat');
    await template.getByRole('button', { name: 'Create note', exact: true }).click();
    await template.waitFor({ state: 'hidden' });
    const nestedPath = 'images/Planning.md/Planning.md.md';
    assert.equal(await read(nestedPath), '# Planning.md\n\nOwner: Pat\n');

    await row('images/Planning.md').getByRole('button', { name: 'Expand Planning.md' }).click();
    await row('images/Planning.md/Child.md').waitFor();
    assert.equal(await row(nestedPath).count(), 0);
    assert.equal(await row('images/images.md').count(), 0);
    await row('images/Planning.md/Child.md').click();
    await row('images/Planning.md/Child.md').and(tree.locator('[aria-current="page"]:enabled')).waitFor();
    await run('Open containing folder note');
    await page.getByRole('tab', { name: 'Planning.md', exact: true, selected: true }).waitFor();
    await run('Open containing folder note');
    await page.getByRole('tab', { name: 'images', exact: true, selected: true }).waitFor();

    const folderRow = row('images/Planning.md');
    const folderLabel = folderRow.getByRole('button', { name: 'Planning.md', exact: true });
    const selectedTab = (name) => page.getByRole('tab', { name, exact: true, selected: true });
    await folderRow.getByRole('button', { name: 'Collapse Planning.md', exact: true }).click();
    await selectedTab('images').waitFor();
    await folderLabel.click();
    await selectedTab('Planning.md').waitFor();
    assert.equal(await row('images/Planning.md/Child.md').count(), 0);
    await folderRow.getByRole('button', { name: 'Expand Planning.md', exact: true }).click();
    await row('images/Planning.md/Child.md').waitFor();
    await selectedTab('Planning.md').waitFor();
    assert.equal(await row(nestedPath).count(), 0);
    assert.equal(await folderLabel.getAttribute('aria-current'), 'page');

    await page.getByRole('button', { name: 'Select files', exact: true }).click();
    await row(nestedPath).getByRole('checkbox').waitFor();
    await page.getByRole('button', { name: 'Clear selection', exact: true }).click();
    await row(nestedPath).waitFor({ state: 'hidden' });
    await folderLabel.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Reveal folder note file', exact: true }).click();
    await row(nestedPath).waitFor();
    assert.equal(await row(nestedPath).getAttribute('aria-current'), 'page');
  }));

test('automatically creates blank folder notes and respects the project setting', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const tree = page.getByRole('navigation', { name: 'Project files' });
    const row = (path) => tree.locator(`[data-tree-path="${path}"]`);
    const create = async (name) => {
      await page.getByRole('button', { name: 'New folder', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'New folder', exact: true });
      await dialog.getByLabel('Folder name').fill(name);
      await dialog.getByRole('button', { name: 'Create folder', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
    };

    await create('Projects');
    assert.equal(await read('Projects/Projects.md'), '');
    assert.equal(await read('images/images.md'), null);
    const projects = row('Projects');
    const label = projects.getByRole('button', { name: 'Projects', exact: true });
    const expand = projects.getByRole('button', { name: 'Expand Projects', exact: true });
    const collapse = projects.getByRole('button', { name: 'Collapse Projects', exact: true });
    await collapse.waitFor();
    assert.equal(await row('Projects/Projects.md').count(), 0);
    await label.dblclick();
    await expand.waitFor();
    await expand.click();
    await collapse.waitFor();
    assert.equal(await page.getByRole('tab', { name: 'Projects', exact: true }).count(), 0);
    await label.click();
    await page.getByRole('tab', { name: 'Projects', exact: true, selected: true }).waitFor();
    await collapse.waitFor();
    assert.equal(await row('Projects/Projects.md').count(), 0);

    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('Open settings');
    await page.keyboard.press('Enter');
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Project files', exact: true }).click();
    const setting = page.getByRole('switch', { name: 'Automatically create folder notes' });
    assert.equal(await setting.isChecked(), true);
    await setting.uncheck();
    await page.getByRole('button', { name: 'Close dialog' }).click();
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('lode.file-tree.v1."C:/Vault changes fixture"')).createFolderNotes), false);

    await create('Scratch');
    assert.equal(await read('Scratch/Scratch.md'), null);
    const scratch = row('Scratch');
    assert.equal(await scratch.getAttribute('aria-expanded'), 'true');
    await scratch.getByText('Scratch', { exact: true }).click();
    assert.equal(await scratch.getAttribute('aria-expanded'), 'false');
    await scratch.getByText('Scratch', { exact: true }).click();
    assert.equal(await scratch.getAttribute('aria-expanded'), 'true');
    assert.equal(await projects.getByRole('button', { name: 'Projects', exact: true }).getAttribute('aria-current'), 'page');
  }));

test('creates blank folder notes throughout a project and skips existing notes on repeat', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    await page.evaluate(() => {
      window.fixture.mkdir('images/Nested');
      window.fixture.mkdir('Existing');
      window.fixture.write('Existing/existing.MD', '# Keep this note\n');
      window.fixture.write('images/Nested/Unrelated.md', '# Some content\n');
    });
    const run = async () => {
      await page.keyboard.press('Control+k');
      const palette = page.getByRole('dialog', { name: 'Command palette' });
      await palette.getByRole('combobox').fill('>Create missing folder notes');
      await palette.getByRole('option', { name: /^Create missing folder notes /u }).click();
      await palette.waitFor({ state: 'hidden' });
    };
    await run();
    await page.waitForFunction(() => window.fixture.read('images/Nested/Nested.md') === '');
    assert.equal(await read('images/images.md'), '');
    assert.equal(await read('images/Nested/Nested.md'), '');
    assert.equal(await read('Existing/existing.MD'), '# Keep this note\n');
    assert.equal(await read('Existing/Existing.md'), null);
    assert.equal(await read('Vault changes fixture.md'), null);

    await page.evaluate(() => window.fixture.write('images/images.md', '# Edited afterwards\n'));
    await run();
    await page.getByText('No missing folder notes.', { exact: true }).waitFor();
    assert.equal(await read('images/images.md'), '# Edited afterwards\n');
  }));

test('opens wiki path suffixes and keeps links intact when creating a same-name note', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const tree = page.getByRole('navigation', { name: 'Project files' });
    const row = (path) => tree.locator(`[data-tree-path="${path}"]`);
    const create = async (folder, name) => {
      const target = folder ? row(folder) : tree.getByRole('button', { name: 'Vault changes fixture', exact: true });
      await target.click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'New note', exact: true }).click();
      const dialog = page.getByRole('dialog', { name: 'New note', exact: true });
      await dialog.getByLabel('File name').fill(name);
      await dialog.getByRole('button', { name: 'Create note' }).click();
      await dialog.waitFor({ state: 'hidden' });
      await page.getByRole('tab', { name, selected: true }).waitFor();
    };
    const run = async (command) => {
      await page.keyboard.press('Control+k');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(command);
      await page.keyboard.press('Enter');
    };
    await row('images').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'New folder', exact: true }).click();
    const newFolder = page.getByRole('dialog', { name: 'New folder', exact: true });
    await newFolder.getByLabel('Folder name').fill('Planning');
    await newFolder.getByRole('button', { name: 'Create folder' }).click();
    await row('images/Planning').waitFor();
    await page.evaluate(() => {
      const path = '00 Home.md';
      window.fixture.write(path, window.fixture.read(path) + '\n[[Planning/Copy#Details|Open original]]\n\n[[Kept]]\n');
    });
    await row('Copy.md').dragTo(row('images/Planning'));
    await row('images/Planning/Copy.md').waitFor();
    await row('00 Home.md').click();
    await run('Switch to Read');
    await page.getByRole('link', { name: 'Open original', exact: true }).click();
    await page.locator('.document-pane[data-active] [data-note-path="images/Planning/Copy.md"]').waitFor();

    await run('Show backlinks');
    await page.locator('#panel-backlinks').getByRole('button', { name: /Open original/u }).waitFor();
    await create('', 'Copy');
    assert.match(await read('00 Home.md'), /\[\[Planning\/Copy#Details\|Copy#Details\]\]/u);
    assert.match(await read('00 Home.md'), /\[\[Planning\/Copy#Details\|Open original\]\]/u);
    assert.match(await read('00 Home.md'), /\[Copy note\]\(images\/Planning\/Copy\.md\)/u);

    await run('Open settings');
    await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Project files', exact: true }).click();
    const settings = page.getByRole('dialog', { name: 'Project files', exact: true });
    await settings.getByLabel('New wiki link paths').selectOption('project');
    await settings.getByRole('switch', { name: 'Update links after file changes' }).uncheck();
    await settings.getByRole('button', { name: 'Close dialog' }).click();
    const previous = await read('00 Home.md');
    await create('images', 'Kept');
    assert.equal(await read('00 Home.md'), previous);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('lode.link-settings.v1'))),
      { wikiPathStyle: 'project', updateLinks: false });

    await run('Switch to Source');
    const editor = page.locator('.document-pane[data-active] .cm-content');
    await editor.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText('| Target |\n| --- |\n| cell |\n');
    await editor.locator('.cm-line').filter({ hasText: '| cell |' }).click();
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('ArrowRight');
    await run('Insert link from project');
    const picker = page.getByRole('dialog', { name: 'Insert link from project' });
    await picker.getByRole('combobox', { name: 'Search project notes' }).fill('images/Planning/Copy');
    await picker.getByRole('option').first().click();
    await picker.getByLabel('Format').selectOption('wiki');
    await picker.getByRole('button', { name: 'Insert link', exact: true }).click();
    await picker.waitFor({ state: 'hidden' });
    await editor.getByText(/\[\[images\/Planning\/Copy\\\|Copy\]\]/u).waitFor();
  }));

test('Plugin API v15 renders rich inline Markdown and cleans up each nested embed', { timeout: 60_000 }, () =>
  withProject(async ({ page }) => {
    const run = async (command) => {
      await page.keyboard.press('Control+k');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(command);
      await page.keyboard.press('Enter');
    };
    const widget = page.locator('.cm-live-directive .fixture-inline');
    await widget.locator('strong').getByText('rich').waitFor();
    assert.equal(await widget.getAttribute('onclick'), null);
    await page.locator('[data-fixture-scope="live-preview:Kept.md:^probe"] .fixture-inline strong').getByText('nested').waitFor();
    await page.evaluate(() => {
      const view = window.trustedFixture.codeMirror.view.EditorView.findFromDOM(document.querySelector('.cm-editor'));
      view.focus();
      view.dispatch({ selection: { anchor: view.state.doc.toString().indexOf('![[Copy') + 3 } });
    });
    await page.locator('[data-fixture-scope="live-preview:Kept.md:^probe"]').waitFor({ state: 'detached' });
    await page.waitForFunction(() => window.markdownMounts.some((mount) => mount.path === 'Kept.md' && mount.cleanups === 1 && mount.aborted));
    await run('Switch to Read');
    await page.locator('[data-fixture-scope="reading:Copy.md:Details"]').waitFor();
    await page.locator('[data-fixture-scope="reading:Kept.md:^probe"] .fixture-inline').waitFor();
    await page.evaluate(() => {
      const invoke = window.__TAURI_INTERNALS__.invoke;
      window.__TAURI_INTERNALS__.invoke = async (command, args, options) => {
        if (command === 'plugin:dialog|save') return 'C:/Exports/Markdown.html';
        if (command === 'plugin:fs|write_text_file') { window.trustedExport = new TextDecoder().decode(args); return; }
        return invoke(command, args, options);
      };
    });
    await run('Export note as HTML');
    await page.getByText('HTML exported', { exact: true }).waitFor();
    assert.match(await page.evaluate(() => window.trustedExport), /data-fixture-scope="export:Kept\.md:\^probe"/u);
    const exported = await page.evaluate(() => window.markdownMounts.filter(({ surface }) => surface === 'export'));
    assert.deepEqual(exported.map(({ path, scope, depth, fragment }) => [path, scope, depth, fragment]), [
      ['00 Home.md', 'note', 0, ''], ['Copy.md', 'embed', 1, 'Details'], ['Kept.md', 'embed', 2, '^probe'],
    ]);
    assert.ok(exported.every(({ aborted, cleanups, hostPath }) => aborted && cleanups === 1 && hostPath === '00 Home.md'));
    await page.evaluate(() => window.removeMarkdownHooks.forEach((remove) => remove()));
    await page.locator('[data-fixture-scope]').first().waitFor({ state: 'detached' });
    const mounts = await page.evaluate(() => window.markdownMounts);
    assert.ok(mounts.every(({ aborted, cleanups }) => aborted && cleanups === 1));
    await run('Switch to Live');
    await widget.getByRole('link', { name: 'Visit child' }).click({ modifiers: ['Control'] });
    await page.locator('.note-panes[data-note-path="Copy.md"] .cm-content').waitFor();
  }, false, 'markdown', true));

test('Plugin resolves links, updates structured frontmatter with undo, and reports vault events', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const path = '00 Home.md';
    const original = await read(path);
    await page.waitForFunction(() => window.pluginInvocations.some(({ event }) => event?.type === 'index-ready'));
    await page.getByText('Copy', { exact: true }).first().click();
    await page.locator('.document-pane[data-active] .cm-content').filter({ hasText: 'Details' }).waitFor();
    await page.getByText('00 Home', { exact: true }).first().click();
    await page.waitForFunction(() => window.pluginInvocations.some(({ event }) => event?.type === 'files-changed'));
    await page.evaluate((path) => {
      window.pluginHook = async (invocation, call) => {
        if (invocation.kind !== 'command') return;
        const metadata = await call('notes.metadata', path);
        const resolved = await call('notes.resolveLink', path, 'Shortcut#Details', true);
        const attachment = await call('notes.resolveLink', path, './images/copy.png', false);
        const missing = await call('notes.resolveLink', path, 'missing', true);
        const { data, expected } = await call('notes.readFrontmatter', path);
        data.review.checklist = [true, null, { score: 2 }];
        await call('notes.updateFrontmatter', path, expected, data);
        let conflict;
        try { await call('notes.updateFrontmatter', path, expected, {}); }
        catch (error) { conflict = error.message; }
        window.vaultResult = { metadata, resolved, attachment, missing, data, conflict };
      };
    }, path);
    const run = async (title) => {
      await page.keyboard.press('Control+k');
      const input = page.getByRole('combobox', { name: 'Search the command palette' });
      await input.fill('>' + title);
      await input.press('Enter');
    };
    await run('Run fixture command');
    const { metadata, resolved, attachment, missing, data, conflict } = await (await page.waitForFunction(() => window.vaultResult)).jsonValue();
    const source = original.replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
    const slices = (ranges) => ranges.map(({ from, to }) => source.slice(from, to));
    assert.deepEqual(metadata.headings, ['Home 😀']);
    assert.deepEqual(slices(metadata.positions.headings), ['# Home 😀']);
    assert.deepEqual(slices(metadata.positions.blocks), ['![[images/copy.png]] ^photo']);
    assert.deepEqual(slices(metadata.positions.links), ['[[Shortcut#Details|Jump]]', '[reference][copy]']);
    assert.deepEqual(slices(metadata.positions.embeds), ['![[images/copy.png]]']);
    assert.deepEqual(resolved, { path: 'Copy.md', kind: 'note', fragment: 'Details' });
    assert.deepEqual(metadata.positions.links[0].destination, resolved);
    assert.deepEqual(attachment, { path: 'images/copy.png', kind: 'attachment', fragment: '' });
    assert.equal(missing, null);
    assert.deepEqual(data.review, { stage: 'draft', checklist: [true, null, { score: 2 }] });
    assert.match(conflict, /note changed/i);
    assert.match(await read(path), /^\ufeff---\r\nreview:\r\n  stage: draft # keep this comment\r\n  checklist:/);
    assert.equal((await read(path)).split('# Home')[1], original.split('# Home')[1]);
    await page.waitForFunction((path) => window.pluginInvocations.some(({ event }) =>
      event?.type === 'note-cache-change' && event.path === path && event.origin === 'lode')
      && window.pluginInvocations.some(({ event }) => event?.type === 'vault-change'
        && event.changes.some((change) => change.path === path && change.operation === 'modify' && change.cursor > 0)), path);
    await run('Undo last project change');
    await page.waitForFunction(({ path, original }) => window.fixture.read(path) === original, { path, original });
    // A later filesystem scan reports changes made outside Lode with their file kind and origin.
    await page.evaluate(() => window.fixture.write('images/outside.png', 'outside'));
    await page.waitForFunction(() => window.pluginInvocations.some(({ event }) => event?.type === 'vault-change'
      && event.changes.some((change) => change.path === 'images/outside.png'
        && change.kind === 'attachment' && change.operation === 'create' && change.origin === 'disk')));
  }, false, 'vault-events'));

test('Ctrl+K attaches local files and picks existing project attachments', { timeout: 60000 }, () =>
  withProject(async ({ page, read }) => {
    const paletteInput = page.getByRole('combobox', { name: 'Search the command palette' });
    const editor = page.locator('.document-pane[data-active] .cm-content');
    const run = async (title) => {
      await page.keyboard.press('Control+k');
      await paletteInput.fill(`>${title}`);
      await paletteInput.press('Enter');
    };
    await run('Switch to Source');
    await editor.press('Control+End');
    await run('Insert existing attachment');
    const attachments = page.getByRole('combobox', { name: 'Search project attachments' });
    await attachments.fill('original.png');
    await attachments.press('Enter');
    await editor.locator('.cm-line').filter({ hasText: '![original.png](images/original.png)' }).waitFor();

    const chooser = page.waitForEvent('filechooser');
    await run('Attach local file');
    await (await chooser).setFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('attached locally') });
    await editor.locator('.cm-line').filter({ hasText: '[notes.txt](notes.txt)' }).waitFor();
    assert.equal(await read('notes.txt'), 'attached locally');
  }));

test('Ctrl+K binds a community command only while its project grant is active', { timeout: 60000 }, () =>
  withProject(async ({ page }) => {
    const input = page.getByRole('combobox', { name: 'Search the command palette' });
    const command = (title) => page.getByRole('option').filter({ has: page.getByText(title, { exact: true }) });
    const search = async (title) => {
      await page.keyboard.press('Control+k');
      await input.fill(`>${title}`);
      await command(title).waitFor();
    };
    const title = 'Run fixture command';
    const grant = async (allowed) => {
      await search('Open community plugins');
      await command('Open community plugins').click();
      await page.getByRole('button', { name: /^Installed/ }).click();
      await page.getByRole('list', { name: 'Community plugins' }).getByRole('button', { name: /Shortcut Fixture/ }).click();
      const toggle = page.getByRole('switch', { name: 'Enable Shortcut Fixture for this project' });
      await toggle.click();
      if (allowed) {
        await page.getByRole('dialog', { name: 'Enable plugin' }).getByRole('button', { name: 'Enable', exact: true }).click();
      }
      await page.getByRole('switch', { name: 'Enable Shortcut Fixture for this project', checked: allowed }).waitFor();
      await page.keyboard.press('Escape');
    };

    await search(title);
    await command(title).getByText('Allow this plugin in the current project.').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Assign shortcut' }).count(), 0);
    await input.press('Escape');
    await grant(true);
    await search(title);
    await page.getByRole('button', { name: 'Assign shortcut' }).click();
    await page.getByRole('textbox', { name: `New shortcut for ${title}` }).press('Alt+Shift+7');
    await command(title).getByText('Alt+Shift+7', { exact: true }).waitFor();
    await input.press('Escape');
    await page.locator('dialog[data-dialog="palette"]').waitFor({ state: 'detached' });
    await page.keyboard.press('Alt+Shift+7');
    await page.waitForFunction(() => window.pluginInvocations.length || document.querySelector('.notice[role="alert"]'));
    assert.deepEqual(await page.locator('.notice[role="alert"]').allTextContents(), []);
    assert.deepEqual(await page.evaluate(() => window.pluginInvocations), [{ kind: 'command', command: 'run' }]);

    await grant(false);
    await page.keyboard.press('Alt+Shift+7');
    await search(title);
    await command(title).getByText('Allow this plugin in the current project.').waitFor();
    assert.equal(await page.evaluate(() => window.pluginInvocations.length), 1);
  }, false, 'commands'));

test('Plugin commands, panels, and catalog compatibility use API v15', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    await page.evaluate(() => {
      window.pluginResults = [];
      window.pluginHook = async (invocation, call) => {
        const workspace = await call('workspace.getContext');
        if (invocation.kind === 'command') {
          const selection = await call('editor.selection');
          if (workspace.source === 'command') await call('editor.replaceSelection', '# Plugin edit');
          if (invocation.command === 'inspect-target') {
            const { portApp } = await import('/packages/plugin-sdk/porting.ts');
            const { workspace: appWorkspace } = portApp({
              notes: {},
              workspace: { getContext: () => call('workspace.getContext') },
              files: { stat: (path) => call('files.stat', path) },
            });
            window.inspectedTarget = await appWorkspace.getTargetEntry();
          } else window.pluginResults.push({ workspace, selection });
          return null;
        }
        if (invocation.action === 'save') {
          const notes = await call('notes.search', 'Copy.md');
          const { properties } = await call('notes.metadata', notes[0].path);
          const before = await call('notes.read', 'Copy.md');
          await call('notes.update', 'Copy.md', before, `# ${invocation.values.title}`);
          let stale;
          try { await call('notes.update', 'Copy.md', before, '# Stale'); }
          catch (error) { stale = error.message; }
          await call('storage.set', 'last-title', invocation.values.title);
          window.pluginResults.push({ values: invocation.values, properties, stale });
        }
        return {
          blocks: [
            { type: 'input', id: 'title', label: 'Note title', value: await call('storage.get', 'last-title') ?? '' },
            { type: 'checkbox', id: 'remember', label: 'Remember this' },
            { type: 'select', id: 'format', label: 'Format', options: ['short', 'long'] },
            { type: 'button', action: 'save', label: 'Update fixture note' },
          ],
        };
      };
    });
    const input = page.getByRole('combobox', { name: 'Search the command palette' });
    const run = async (title) => {
      await page.keyboard.press('Control+k');
      await input.fill(`>${title}`);
      await page.getByRole('option', { name: new RegExp(`^${title}(?: |$)`, 'u') }).click();
    };

    await run('Switch to Source');
    const editor = page.locator('.document-pane[data-active] .cm-content');
    await editor.press('Control+Home');
    await editor.press('Shift+End');
    await run('Run fixture command');
    await editor.getByText('# Plugin edit', { exact: true }).waitFor();
    await editor.press('Control+z');
    await editor.getByText('# Home', { exact: true }).waitFor();

    await page.locator('#panel-files').getByRole('button', { name: 'Copy', exact: true }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Run fixture command' }).click();
    await page.waitForFunction(() => window.pluginResults.length === 2);
    const [command, menu] = await page.evaluate(() => window.pluginResults);
    assert.deepEqual(command.selection, { path: '00 Home.md', from: 0, to: 6, text: '# Home' });
    assert.equal(menu.workspace.source, 'note-menu');
    assert.equal(menu.workspace.targetNote, 'Copy.md');
    assert.equal(menu.workspace.activeNote, '00 Home.md');
    assert.equal(menu.selection, null);

    await page.locator('#panel-files [data-tree-path="Folder.md"]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Inspect fixture target' }).click();
    await page.waitForFunction(() => window.inspectedTarget?.path === 'Folder.md');
    assert.equal(await page.evaluate(() => window.inspectedTarget.kind), 'folder');

    await run('Open fixture form');
    const panel = page.getByRole('dialog', { name: 'Open fixture form' });
    await panel.getByRole('textbox', { name: 'Note title' }).fill('Edited from a panel');
    await panel.getByRole('checkbox', { name: 'Remember this' }).check();
    await panel.getByLabel('Format').selectOption('long');
    await panel.getByRole('button', { name: 'Update fixture note' }).click();
    await page.waitForFunction(() => window.pluginResults.length === 3);
    const form = await page.evaluate(() => window.pluginResults.at(-1));
    assert.deepEqual(form.values, { title: 'Edited from a panel', remember: true, format: 'long' });
    assert.deepEqual(form.properties, [{ name: 'priority', type: 'text', input: '4' }]);
    assert.match(form.stale, /note changed/u);
    assert.equal(await read('Copy.md'), '# Edited from a panel');
    await panel.getByRole('button', { name: 'Close dialog' }).click();
    await run('Open keyboard shortcuts');
    const keyboard = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await keyboard.getByRole('searchbox', { name: 'Search keyboard shortcuts' }).fill('Open fixture form');
    await keyboard.getByRole('button', { name: 'Change shortcut for Open fixture form' }).click();
    await page.keyboard.press('Alt+Shift+8');
    await keyboard.getByRole('button', { name: 'Reset shortcut for Open fixture form' }).waitFor();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Alt+Shift+8');
    assert.equal(await panel.getByRole('textbox', { name: 'Note title' }).inputValue(), 'Edited from a panel');
    await panel.getByRole('button', { name: 'Close dialog' }).click();

    await run('Open community plugins');
    const catalog = page.getByRole('list', { name: 'Community plugins' });
    const backToPlugins = page.getByRole('button', { name: 'Back to plugins', exact: true });
    await catalog.getByRole('button', { name: /Current catalog package/ }).click();
    await page.getByRole('heading', { name: 'Current catalog package' }).waitFor();
    const install = page.getByRole('button', { name: 'Install', exact: true });
    assert.equal(await install.isEnabled(), true);
    await backToPlugins.click();
    await catalog.getByRole('button', { name: /Future catalog package/ }).click();
    await page.getByText('This version is incompatible with this release of Lode.').waitFor();
    assert.equal(await install.count(), 0);
    await backToPlugins.click();
    await page.getByRole('button', { name: /^Installed/ }).click();
    await page.getByRole('list', { name: 'Community plugins' }).getByRole('button', { name: /Shortcut Fixture/ }).click();
    await page.getByRole('button', { name: 'Settings for Shortcut Fixture' }).click();
    await page.getByRole('heading', { name: 'Shortcut Fixture settings' }).waitFor();
    await page.getByText('Open fixture form', { exact: true }).click();
    assert.equal(await page.getByRole('textbox', { name: 'Note title' }).inputValue(), 'Edited from a panel');
    await page.keyboard.press('Escape');
  }, false, 'forms'));

test('Plugin grants, custom tabs, live queries, streams, and vault history reach the app', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    await page.evaluate(() => {
      window.pluginResults = { denied: [], queries: [] };
      window.pluginHook = async (invocation, call) => {
        if (invocation.kind === 'analyze') return !invocation.markdown.startsWith('# Home') ? {} : {
          diagnostics: [{ from: 2, to: 6, severity: 'warning', message: 'Test warning',
            fixes: [{ label: 'Fix fixture heading', changes: [{ from: 2, to: 6, insert: 'Fixed' }] }] }],
        };
        if (invocation.kind === 'render') return {
          text: invocation.interaction ? 'Plugin action received' : 'Interactive card',
          buttons: [{ label: 'Run card action', action: 'activate' }],
        };
        if (invocation.kind === 'panel') return { blocks: [{ type: 'text', text: 'Plugin tab content' }] };
        if (invocation.event?.type === 'query-change') {
          window.pluginResults.queries.push(invocation.event.page);
          return null;
        }
        if (invocation.event?.type === 'file-create') {
          try { await call('notes.create', 'Denied.md', 'Should not be written'); }
          catch (error) { window.pluginResults.denied.push(error.message); }
          return null;
        }
        if (invocation.kind !== 'command') return null;
        if (invocation.command === 'dialog') return call('workspace.openDialog', 'form');
        if (invocation.command === 'edit') {
          window.pluginResults.selections = await call('editor.selections');
          return call('editor.transact', [{ from: 0, to: 1, insert: '>' }, { from: 2, to: 6, insert: 'Edited' }]);
        }
        await call('folders.create', 'Outputs');
        await call('attachments.beginWrite', 'Outputs/example.txt', null);
        await call('attachments.writeChunk', 'SGVsbG8g');
        await call('attachments.writeChunk', 'd29ybGQ=');
        await call('attachments.finishWrite');
        window.pluginResults.chunk = await call('attachments.readChunk', 'Outputs/example.txt', 0, 5, null);
        const expected = await call('notes.read', 'Copy.md');
        await call('notes.editBatch', [{ path: 'Copy.md', expected, markdown: '# First' }]);
        await call('notes.editBatch', [{ path: 'Copy.md', expected: '# First', markdown: '# Second' }]);
        await call('history.undo');
        await call('history.undo');
        await call('history.redo');
        await call('search.subscribe', 'notes', { query: 'First' });
        await call('workspace.openView', 'form');
        return null;
      };
    });
    const input = page.getByRole('combobox', { name: 'Search the command palette' });
    const run = async (title) => {
      await page.keyboard.press('Control+k');
      await input.fill(`>${title}`);
      await page.getByRole('option', { name: new RegExp(`^${title}(?: |$)`, 'u') }).click();
    };
    await run('Switch to Source');
    const editor = page.locator('.document-pane[data-active] .cm-content');
    await editor.locator('.cm-lintRange-warning').waitFor();
    await page.getByRole('button', { name: 'Plugin quick fixes', exact: true }).click();
    const lintPanel = page.locator('.cm-panel-lint');
    await lintPanel.waitFor();
    assert.match(await lintPanel.innerText(), /Test warning.*Fix fixture heading/su);
    await lintPanel.locator('.cm-diagnosticAction').filter({ hasText: 'Fix fixture heading' }).click();
    await editor.getByText('# Fixed', { exact: true }).waitFor();
    await editor.press('Control+z');
    await editor.getByText('# Home', { exact: true }).waitFor();
    await editor.press('Control+Home');
    await editor.locator('.cm-line').nth(2).click({ modifiers: ['Control'], position: { x: 3, y: 8 } });
    await run('Run fixture transaction');
    await editor.getByText('> Edited', { exact: true }).waitFor();
    await editor.press('Control+z');
    await editor.getByText('# Home', { exact: true }).waitFor();
    await run('Switch to Read');
    await page.getByRole('button', { name: 'Run card action' }).click();
    await page.getByText('Plugin action received', { exact: true }).waitFor();
    await run('Run fixture command');
    await page.getByRole('tab', { name: 'Open fixture form' }).waitFor();
    await page.getByText('Plugin tab content', { exact: true }).waitFor();
    await page.waitForFunction(() => window.pluginResults.denied.length && window.pluginResults.queries.some((page) => page.results.some(({ path }) => path === 'Copy.md')));
    const results = await page.evaluate(() => window.pluginResults);
    assert.equal(results.selections.ranges.length, 2);
    assert.equal(results.selections.mainIndex, 1);
    assert.deepEqual(results.selections.ranges[0], { from: 0, to: 0, path: '00 Home.md', text: '' });
    assert.match(results.denied[0], /vault:background-write/u);
    assert.equal(results.chunk.data, 'SGVsbG8=');
    assert.equal(results.chunk.nextOffset, 5);
    assert.equal(await read('Denied.md'), null);
    assert.equal(await read('Copy.md'), '# First');
    assert.equal(await read('Outputs/example.txt'), 'Hello world');
    await run('Open fixture as dialog');
    await page.getByRole('dialog', { name: 'Open fixture form' }).getByText('Plugin tab content', { exact: true }).waitFor();
  }, false, 'automation'));

test('Plugin extends the editor, views, timers, and the durable vault lifecycle', { timeout: 60_000 }, () =>
  withProject(async ({ page, read, openProject }) => {
    await page.evaluate(() => {
      const result = window.pluginResults = { tick: 0, phase: 0 };
      window.pluginHook = async (invocation, call) => {
        if (invocation.kind === 'postprocess') return invocation.html + '<p data-marker="postprocessed">Processed by fixture</p>';
        if (invocation.kind === 'event') {
          if (invocation.event.type === 'project-open') await call('process.schedule', 'tick', 250, false);
          if (invocation.event.type === 'timer') result.tick++;
          return;
        }
        if (invocation.kind === 'panel') {
          const state = invocation.action ? String(Number(invocation.state ?? '1') + 1) : invocation.state ?? '1';
          return { blocks: [{ type: 'button', label: 'Increment fixture state', action: 'increment' }, { type: 'text', text: `View state ${state}` }],
            state,
            document: { html: '<p class="sample">Isolated fixture view</p>', css: '.sample { color: rgb(10, 20, 30) }' } };
        }
        switch (++result.phase) {
          case 1:
            result.baseline = (await call('files.changes', null)).cursor;
            result.provider = await call('plugins.resolve', 'fixture.provider');
            result.id = await call('transfers.begin', 'images/transfer.txt', null);
            await call('workspace.apply', { type: 'split', direction: 'horizontal' });
            result.layout = await call('workspace.layout');
            await call('workspace.apply', { type: 'view', pane: 0, view: 'read' });
            break;
          case 2:
            result.offset = await call('transfers.write', result.id, 0, 'djUgYnl0ZXM=');
            break;
          case 3:
            await call('transfers.finish', result.id);
            await call('files.move', 'Copy.md', 'Moved.md');
            break;
          case 4:
            result.undo = await call('history.undo');
            break;
          case 5:
            result.redo = await call('history.redo');
            result.trash = await call('files.trash', 'Moved.md');
            break;
          case 6:
            result.restored = await call('files.restore', result.trash);
            break;
          case 7:
            result.changes = await call('files.changes', result.baseline);
            break;
          case 8:
            result.folderTrash = await call('files.trash', 'images');
            break;
          case 9:
            result.folderRestored = await call('files.restore', result.folderTrash);
        }
        result.done = result.phase;
      };
    });
    // The mock attaches after the project opens, so also start the timer from the first command.
    await page.evaluate(() => {
      const original = window.pluginHook;
      window.pluginHook = async (invocation, call) => {
        if (invocation.kind === 'command' && window.pluginResults.phase === 0) await call('process.schedule', 'tick', 250, false);
        return original(invocation, call);
      };
    });
    await page.locator('.plugin-mark-underline').filter({ hasText: 'Home' }).first().waitFor();
    const run = async (phase) => {
      await page.getByRole('button', { name: 'Run fixture command', exact: true }).click();
      await page.waitForFunction((done) => window.pluginResults.done === done, phase);
    };
    await run(1);
    await page.getByText('Processed by fixture').waitFor();
    await page.waitForFunction(() => window.pluginResults.tick > 0);
    await run(2);
    assert.equal(await read('images/transfer.txt'), null);
    await run(3);
    assert.equal(await read('images/transfer.txt'), 'transfer bytes');
    assert.match(await read('Moved.md'), /Identical notes/u);
    await run(4);
    assert.equal(await read('Moved.md'), null);
    assert.match(await read('Copy.md'), /Identical notes/u);
    await run(5);
    assert.equal(await read('Copy.md'), null);
    assert.equal(await read('Moved.md'), null);
    await run(6);
    assert.match(await read('Moved.md'), /Identical notes/u);
    await run(7);
    const result = await page.evaluate(() => window.pluginResults);
    assert.equal(result.layout.panes.length, 2);
    assert.deepEqual(result.provider, { id: 'fixture.provider', version: '1.2.0', apiVersion: 15, services: ['lookup'] });
    assert.equal(result.offset, 8);
    assert.equal(result.undo, 'Move Copy.md');
    assert.equal(result.redo, 'Move Copy.md');
    assert.equal(result.restored, 'Moved.md');
    assert.ok(result.changes.changes.some(({ operation, previousPath, path }) => operation === 'move' && previousPath === 'Copy.md' && path === 'Moved.md'));
    assert.ok(result.changes.changes.some(({ operation, path }) => operation === 'restore' && path === 'Moved.md'));
    await run(8);
    assert.equal(await read('images/transfer.txt'), null);
    await run(9);
    assert.equal(await read('images/transfer.txt'), 'transfer bytes');
    const sessions = await page.evaluate(() => window.pluginInvocations
      .filter((entry) => entry.kind === 'command' || entry.event?.type === 'timer').map(({ session }) => session));
    assert.match(sessions[0], /^[\da-f-]{36}$/u);
    assert.equal(new Set(sessions).size, 1);

    const openPanel = page.getByRole('button', { name: 'Shortcut Fixture: Open fixture form' });
    await openPanel.click();
    const frame = page.frameLocator('iframe[title="Plugin view"]');
    await frame.getByText('Isolated fixture view').waitFor();
    assert.equal(await frame.getByText('Isolated fixture view').evaluate((element) => getComputedStyle(element).color), 'rgb(10, 20, 30)');
    assert.equal(await page.locator('iframe[title="Plugin view"]').getAttribute('sandbox'), '');
    await page.getByRole('button', { name: 'Increment fixture state' }).click();
    await page.getByText('View state 2').waitFor();
    await page.getByRole('tab', { name: 'Open fixture form' }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Close tab', exact: true }).click();
    await openPanel.click();
    await page.getByText('View state 2').waitFor();

    await page.reload();
    await openProject();
    await page.evaluate((cursor) => {
      window.pluginHook = async (invocation, call) => {
        if (invocation.kind === 'command') window.replayedFiles = await call('files.changes', cursor);
        if (invocation.kind === 'panel') return { blocks: [{ type: 'text', text: `View state ${invocation.state}` }] };
      };
    }, result.baseline);
    await page.getByRole('button', { name: 'Run fixture command', exact: true }).click();
    await page.waitForFunction(() => window.replayedFiles?.changes.some(({ operation, path }) => operation === 'restore' && path === 'images'));
    await openPanel.click();
    await page.getByText('View state 2').waitFor();
  }, false, 'services'));

test('Plugin mounts trusted UI, uses host CodeMirror, routes links, and resumes transfers', { timeout: 60_000 }, () =>
  withProject(async ({ page, read, openProject }) => {
    const widget = page.getByText('Trusted widget', { exact: true });
    await widget.waitFor();
    assert.equal(await page.evaluate(() => typeof window.trustedFixture.dialogs.open), 'function');
    assert.equal(await widget.evaluate((element) => getComputedStyle(element).color), 'rgb(15, 25, 35)');
    await page.locator('.cm-editor[data-test-extension="active"]').first().waitFor();
    await page.locator('[data-trusted-markdown="live-preview"]').first().waitFor();
    const mount = await page.evaluate(async () => {
      const mount = await window.trustedFixture.files.mount();
      const files = await mount.list();
      const data = new TextDecoder().decode(await mount.read('Input.txt'));
      await mount.write('Output.txt', new TextEncoder().encode('output'));
      let received;
      await mount.watch((event) => { received = event; });
      window.emitFileEvent({ paths: ['C:\\Trusted mount fixture\\Output.txt'], type: { create: {} } });
      mount.close();
      let closed = false;
      try { await mount.list(); } catch { closed = true; }
      return { files, data, received, closed };
    });
    assert.deepEqual(mount, { files: [{ name: 'Input.txt', kind: 'file' }], data: 'external bytes',
      received: { kind: 'create', paths: ['Output.txt'] }, closed: true });
    assert.equal(await page.evaluate(() => window.trustedFixture.workspace.setLayout({
      direction: 'horizontal', first: { pane: 0 }, second: { direction: 'vertical', first: { pane: 1 }, second: { pane: 2 } },
    })), true);
    assert.equal(await page.locator('.document-pane').count(), 3);
    assert.equal(await page.evaluate(() => window.trustedFixture.workspace.openFile('images/copy.png', 1)), true);
    await page.getByText('Custom viewer: images/copy.png', { exact: true }).waitFor();
    const id = await page.evaluate(async () => {
      const { transfers } = window.trustedFixture;
      const id = await transfers.begin('images/resumed.txt');
      await transfers.write(id, 0, new TextEncoder().encode('first '));
      return id;
    });
    await page.reload();
    await openProject();
    await widget.waitFor();
    const completed = await page.evaluate(async (id) => {
      const { transfers } = window.trustedFixture;
      const pending = await transfers.list();
      await transfers.write(id, pending[0].offset, new TextEncoder().encode('second'));
      await transfers.finish(id);
      return pending;
    }, id);
    assert.deepEqual(completed, [{ id, path: 'images/resumed.txt', offset: 6 }]);
    assert.equal(await read('images/resumed.txt'), 'first second');
    const deletion = page.evaluate(() => window.trustedFixture.files.deletePermanent('images/resumed.txt'));
    await page.getByRole('dialog', { name: 'Permanently delete project item' }).getByRole('button', { name: 'Delete permanently' }).click();
    assert.equal(await deletion, true);
    assert.equal(await read('images/resumed.txt'), null);
    assert.equal(await page.evaluate(() => window.trustedFixture.workspace.setLayout({
      direction: 'horizontal', first: { pane: 0 }, second: { direction: 'vertical', first: { pane: 1 }, second: { pane: 2 } },
    })), true);
    await page.evaluate(() => {
      const invoke = window.__TAURI_INTERNALS__.invoke;
      window.__TAURI_INTERNALS__.invoke = async (command, args, options) => {
        if (command === 'plugin:dialog|save') return 'C:/Exports/Trusted.html';
        if (command === 'plugin:fs|write_text_file') { window.trustedExport = new TextDecoder().decode(args); return; }
        return invoke(command, args, options);
      };
    });
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('Export note as HTML');
    await page.keyboard.press('Enter');
    await page.getByText('HTML exported', { exact: true }).waitFor();
    assert.match(await page.evaluate(() => window.trustedExport), /data-trusted-markdown="export"/u);
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('Switch to Read');
    await page.keyboard.press('Enter');
    await page.locator('[data-trusted-markdown="reading"]').getByText('Open plugin', { exact: true }).click();
    await page.getByText('Scripted view body', { exact: true }).waitFor();
  }, false, 'trusted'));

test('Plugin update checks keep the active release until the user installs', { timeout: 60_000 }, () =>
  withProject(async ({ page }) => {
    const widget = page.getByText('Trusted widget', { exact: true });
    await widget.waitFor();
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>Open community plugins');
    await page.keyboard.press('Enter');
    await page.getByRole('button', { name: /^Installed/ }).click();
    await page.getByRole('list', { name: 'Community plugins' }).getByRole('button', { name: /Shortcut Fixture/ }).click();
    await page.getByLabel('Automatically check for plugin updates').check();
    await page.getByText('Plugin updates available: 1', { exact: true }).waitFor();
    assert.equal(await page.locator('style[data-lode-plugin="fixture.shortcuts"]').count(), 1);
    await page.getByRole('button', { name: 'Check for plugin updates', exact: true }).click();
    await page.getByRole('button', { name: 'Update Shortcut Fixture' }).click();
    await page.getByText('Plugin updates installed: 1', { exact: true }).waitFor();
    await page.getByText('This release or its capabilities changed. Allow it again in this project.').waitFor();
    await widget.waitFor({ state: 'detached' });
    assert.equal(await page.locator('style[data-lode-plugin="fixture.shortcuts"]').count(), 0);
  }, false, 'trusted'));

test('Plugin wires lifecycle, editor, rendering, docking, and undoable vault operations', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    await page.evaluate(() => {
      window.pluginHook = async (invocation, call) => {
        if (invocation.kind === 'analyze') {
          return { diagnostics: [{ from: 0, to: 1, severity: 'warning', message: 'Fixture diagnostic' }],
            decorations: [{ from: 0, to: 1, style: 'highlight' }] };
        }
        if (invocation.kind === 'complete') return [{ label: 'fixture token', insert: 'fixture insertion' }];
        if (invocation.kind === 'render') return { text: `${invocation.renderer}: <${invocation.text.trim()}>` };
        if (invocation.kind === 'panel') return { blocks: [{ type: 'text', text: 'Docked dashboard' }] };
        if (invocation.kind !== 'command') return null;
        const workspace = await call('workspace.getContext');
        const first = await call('notes.searchPage', { query: 'Identical', tags: ['#work/review'], properties: [{ name: 'priority', value: '4' }], limit: 1 });
        const second = await call('notes.searchPage', { query: 'Identical', tags: ['work/review'], properties: [{ name: 'priority' }], offset: first.nextOffset, limit: 1 });
        const attachments = await call('attachments.page', 0, 200);
        const data = await call('attachments.read', 'images/copy.png');
        const original = await call('notes.read', 'Copy.md');
        const edits = [{ path: 'Copy.md', expected: original, properties: [{ name: 'priority', value: { type: 'number', input: '7' } }] },
          { path: 'Kept.md', expected: '# Stale', markdown: '# Edited' }];
        let stale;
        try { await call('notes.editBatch', edits); }
        catch (error) { stale = error.message; }
        const unchanged = await call('notes.read', 'Copy.md');
        edits[1].expected = await call('notes.read', 'Kept.md');
        await call('notes.editBatch', edits);
        await call('log', 'info', 'Fixture batch complete');
        window.result = { workspace, first, second, attachments, data, original, unchanged, stale };
        return null;
      };
    });
    const input = page.getByRole('combobox', { name: 'Search the command palette' });
    const run = async (title) => {
      await page.keyboard.press('Control+k');
      await input.fill(`>${title}`);
      await page.getByRole('option', { name: new RegExp(`^${title}(?: |$)`, 'u') }).click();
    };
    await page.waitForFunction(() => window.pluginInvocations.some(({ event }) => event?.type === 'project-open'));
    await page.waitForFunction(() => window.pluginInvocations.some(({ event }) => event?.type === 'note-open' && event.path === '00 Home.md'));
    await run('Switch to Source');
    const editor = page.locator('.document-pane[data-active] .cm-content');
    await editor.locator('.plugin-mark-highlight').first().waitFor();
    await editor.press('Control+End');
    await editor.press('Control+Space');
    await page.getByRole('option', { name: 'fixture token' }).click();
    await editor.getByText('fixture insertion', { exact: true }).waitFor();
    await page.waitForFunction(() => window.pluginInvocations.some(({ event }) => event?.type === 'note-save' && event.path === '00 Home.md'));

    await run('Switch to Read');
    const preview = page.getByRole('article', { name: 'Markdown preview' });
    await preview.getByText('block: <example>', { exact: true }).waitFor();
    await preview.getByText('embed: <example>', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Shortcut Fixture: Open fixture form' }).click();
    const dock = page.getByRole('complementary', { name: 'Open fixture form' });
    await dock.getByText('Docked dashboard').waitFor();
    await page.locator('#panel-files').getByRole('button', { name: 'Copy', exact: true }).click();
    await dock.getByText('Docked dashboard').waitFor();
    await page.getByRole('button', { name: 'Shortcut Fixture: Run fixture command' }).click();
    await page.waitForFunction(() => window.result);
    const { workspace, first, second, attachments, data, original, unchanged, stale } = await page.evaluate(() => window.result);
    assert.equal(workspace.source, 'toolbar');
    assert.equal(first.total, 2);
    assert.equal(first.results[0].matches[0].text, 'Identical');
    assert.equal(second.results.length, 1);
    assert.notEqual(first.results[0].path, second.results[0].path);
    assert.equal(second.nextOffset, null);
    assert.ok(attachments.some(({ path }) => path === 'images/copy.png'));
    assert.equal(Buffer.from(data, 'base64').toString(), 'same bytes');
    assert.match(stale, /Kept\.md.*changed/u);
    assert.equal(original, unchanged);
    assert.match(await read('Copy.md'), /priority: 7 # keep/u);
    assert.equal(await read('Kept.md'), '# Edited');
    await run('Undo last project change');
    await page.waitForFunction(() => window.fixture.read('Copy.md').includes('priority: "4"'));
    assert.equal(await read('Copy.md'), original);
    assert.equal(await read('Kept.md'), original);

    const files = page.locator('#panel-files');
    await files.getByRole('button', { name: 'Copy', exact: true }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Rename note' }).click();
    const rename = page.getByRole('dialog', { name: 'Rename note' });
    await rename.getByRole('textbox', { name: 'File name' }).fill('Renamed');
    await rename.getByRole('button', { name: 'Rename', exact: true }).click();
    await page.waitForFunction(() => window.pluginInvocations.some(({ event }) =>
      event?.type === 'note-rename' && event.previousPath === 'Copy.md' && event.path === 'Renamed.md'));
    await files.getByRole('button', { name: 'Renamed', exact: true }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Delete note' }).click();
    await page.getByRole('dialog', { name: 'Delete note' }).getByRole('button', { name: 'Move to Trash' }).click();
    await page.waitForFunction(() => window.pluginInvocations.some(({ event }) => event?.type === 'note-trash' && event.path === 'Renamed.md'));
    assert.equal(await read('Renamed.md'), null);
    await page.waitForFunction(() => !document.querySelector('button[aria-label="Panes"]')?.disabled);

    await run('Open community plugins');
    await page.getByRole('button', { name: /^Installed/ }).click();
    await page.getByRole('list', { name: 'Community plugins' }).getByRole('button', { name: /Shortcut Fixture/ }).click();
    await page.getByText('Allowed in this project (API v15).').waitFor();
    await page.getByText('Catalog tools', { exact: true }).click();
    await page.getByText(/^Plugin logs/).click();
    await page.getByText('Fixture batch complete', { exact: true }).waitFor();
  }, false, 'hooks'));

test('Plugin reloads a watched local file and renews consent for changed permissions', { timeout: 60_000 }, () =>
  withProject(async ({ page }) => {
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>Open community plugins');
    await page.getByRole('option', { name: /^Open community plugins/u }).click();
    await page.getByRole('button', { name: /^Installed/ }).click();
    await page.getByText('Catalog tools', { exact: true }).click();
    await page.getByRole('button', { name: 'Watch local package…' }).click();
    await page.getByRole('dialog', { name: 'Watch local plugin' }).getByRole('button', { name: 'Watch file' }).click();
    await page.getByRole('button', { name: 'Stop watching local plugin' }).waitFor();
    await page.getByText(/^Plugin logs/).click();
    const loaded = page.getByText('Loaded local package 1.0.0.', { exact: true });
    await loaded.first().waitFor();
    await page.evaluate(() => window.fixture.rebuild(false));
    await loaded.nth(1).waitFor();
    await page.getByRole('switch', { name: 'Enable Shortcut Fixture for this project', checked: true }).waitFor();
    await page.evaluate(() => window.fixture.rebuild(true));
    await loaded.nth(2).waitFor();
    await page.getByRole('switch', { name: 'Enable Shortcut Fixture for this project', checked: false }).waitFor();
    await page.getByText('This release or its capabilities changed. Allow it again in this project.').waitFor();
    const enable = page.getByRole('switch', { name: 'Enable Shortcut Fixture for this project' });
    await enable.click();
    const consent = page.getByRole('dialog', { name: 'Enable plugin' });
    await consent.getByRole('button', { name: 'Enable', exact: true }).click();
    await page.getByRole('switch', { name: 'Enable Shortcut Fixture for this project', checked: true }).waitFor();
    await page.getByRole('button', { name: 'Stop watching local plugin' }).click();
    await page.getByRole('button', { name: 'Watch local package…' }).waitFor();
  }, false, 'hooks'));

function checkDesktopExport(exportPackages = []) {
  return withProject(async ({ page, read, openProject }) => {
    await page.evaluate(() => {
      window.fixture.write('00 Home.md', '# Home\n\n#work/review\n');
      window.fixture.write('Copy.md', '---\ntags: [work/review]\n---\n# Copy\n');
      window.fixture.write('Report.pdf', '%PDF fixture');
      window.fixture.write('Résumé final.DOCX', 'document fixture');
      window.fixture.write('Setup.exe', 'unsupported file fixture');
      const invoke = window.__TAURI_INTERNALS__.invoke;
      const calls = window.paletteCalls = [];
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (text) => { calls.push(['clipboard', text]); } } });
      const printed = () => document.querySelector('.print-surface')?.textContent;
      window.print = () => { calls.push(['pdf', printed()]); window.dispatchEvent(new Event('afterprint')); };
      window.__TAURI_INTERNALS__.invoke = async (command, args, options) => {
        switch (command) {
          case 'plugin:dialog|save': return `C:/Exports/${args.options.defaultPath}`;
          case 'plugin:fs|write_text_file': calls.push(['html', new TextDecoder().decode(args)]); return;
          case 'save_print_pdf': calls.push(['pdf', printed()]); return true;
          case 'community_native_export':
            if (args.action.type === 'status') return invoke(command, args, options);
            if (args.action.type === 'ebook') {
              calls.push(['ebook', args.action]);
              return calls.filter(([kind]) => kind === 'ebook').length === 1 ? null : { warning: '' };
            }
            calls.push(['pandoc', args.action]);
            return { warning: '' };
          case 'open_project_attachment': calls.push(['viewer', args]); return;
          case 'plugin:fs|copy_file': calls.push(['copy', args.fromPath, args.toPath]); return;
          default: return invoke(command, args, options);
        }
      };
    });
    const input = page.getByRole('combobox', { name: 'Search the command palette' });
    const choose = (title) => page.getByRole('option').filter({
      has: page.locator('strong').and(page.getByText(title, { exact: true })),
    }).click();
    const run = async (title) => {
      await page.keyboard.press('Control+k');
      await input.fill(`>${title}`);
      await choose(title);
    };
    const calls = (type) => page.evaluate((kind) => window.paletteCalls.filter(([name]) => name === kind), type);
    const tree = page.locator('#panel-files');
    const editor = page.locator('.document-pane[data-active] .cm-content');
    await run('Refresh project');
    await tree.getByRole('button', { name: 'Report.pdf', exact: true }).waitFor();
    await run('Rename tag across project');
    await page.getByRole('dialog', { name: 'Choose a tag to rename' }).waitFor();
    await input.fill('#work/rev');
    await choose('#work/review');
    const rename = page.getByRole('dialog', { name: 'Rename tag', exact: true });
    await rename.getByLabel('New name for #work/review').fill('work/done');
    await rename.getByRole('button', { name: 'Rename tag', exact: true }).click();
    await rename.waitFor({ state: 'hidden' });
    assert.match(await read('00 Home.md'), /#work\/done/u);
    assert.match(await read('Copy.md'), /tags: \[work\/done\]/u);

    await run('Show files');
    await run('Open current file in other pane');
    await tree.getByRole('button', { name: 'Copy', exact: true }).click();
    await page.locator('.document-pane[data-active] [data-note-path="Copy.md"]').waitFor();
    await run('File Recovery for current note');
    const recovery = page.getByRole('dialog', { name: 'File Recovery', exact: true });
    const versions = recovery.getByRole('combobox', { name: 'Saved version' });
    await versions.waitFor();
    assert.ok((await versions.getByRole('option').allTextContents()).every((text) => text.startsWith('Copy.md ·')));
    await recovery.getByRole('button', { name: 'Show all project versions' }).click();
    await versions.getByRole('option', { name: /^00 Home\.md ·/u }).first().waitFor({ state: 'attached' });
    await page.keyboard.press('Escape');

    await run('Reload note from disk');
    await page.getByText('Note reloaded from disk', { exact: true }).waitFor();
    const reload = page.getByRole('dialog', { name: 'Reload note' });
    assert.equal(await reload.count(), 0);
    await editor.press('Control+End');
    await page.keyboard.insertText('Unsaved palette draft');
    await page.evaluate(() => window.fixture.write('Copy.md', '# Copy\n\nOutside palette edit.\n'));
    await page.getByText('This note also changed outside Lode.', { exact: true }).waitFor();
    await run('Reload note from disk');
    await reload.waitFor();
    assert.equal(await reload.evaluate((dialog) => {
      const reference = document.createElement('dialog');
      document.body.append(reference);
      const matches = getComputedStyle(dialog).backgroundColor === getComputedStyle(reference).backgroundColor;
      reference.remove();
      return matches;
    }), true);
    assert.match(await editor.innerText(), /Unsaved palette draft/u);
    await page.keyboard.press('Escape');
    await reload.waitFor({ state: 'hidden' });
    assert.match(await editor.innerText(), /Unsaved palette draft/u);
    await run('Reload note from disk');
    await reload.getByRole('button', { name: 'Reload', exact: true }).click();
    await editor.filter({ hasText: 'Outside palette edit.' }).waitFor();
    await run('File Recovery for current note');
    await recovery.getByRole('option', { name: /^Copy\.md · Your edits ·/u }).waitFor({ state: 'attached' });
    await page.keyboard.press('Escape');

    await run('Export note as HTML');
    await page.getByText('HTML exported', { exact: true }).waitFor();
    assert.match((await calls('html'))[0][1], /Outside palette edit\./u);
    await run('Export note as PDF');
    await page.waitForFunction(() => window.paletteCalls.some(([name]) => name === 'pdf'));
    assert.match((await calls('pdf'))[0][1], /Outside palette edit\./u);
    const hasPandoc = exportPackages.some(({ manifest }) => manifest.id === 'lode-tools.pandoc-export');
    if (hasPandoc) {
      await run('Open keyboard shortcuts');
      const keyboard = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
      await keyboard.getByRole('searchbox', { name: 'Search keyboard shortcuts' }).fill('Pandoc');
      await keyboard.getByRole('button', { name: 'Change shortcut for Export note as Word' }).click();
      await page.keyboard.press('Control+Alt+F9');
      await keyboard.getByRole('button', { name: 'Reset shortcut for Export note as Word' }).waitFor();
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('lode.keyboard.v1')).overrides['trusted:lode-tools.pandoc-export:docx']), 'Mod+Alt+F9');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Control+Alt+F9');
      await page.getByText('Word exported', { exact: true }).waitFor();
      const [[, word]] = await calls('pandoc');
      assert.equal(word.name, 'Copy');
      assert.equal(word.writer, 'docx');
      assert.match(word.source, /Outside palette edit\./u);

      const manuscript = '# Studies\n\n![[00 Home#Home|Chapter preview label]]\n\nSee [@quinn].';
      await editor.press('Control+a');
      await page.keyboard.insertText(`---\ntitle: Field Guide\nauthor: [Casey Quinn, A. Coates]\nbibliography: ignored.bib\n---\n\n${manuscript}`);
      await run('Print and export');
      const exportDialog = page.getByRole('dialog', { name: 'Print and export' });
      await exportDialog.getByLabel('Format', { exact: true }).selectOption('html5').catch(async (error) => {
        throw new Error(await exportDialog.innerText(), { cause: error });
      });
      await exportDialog.getByLabel('Choose a custom template').check();
      await exportDialog.getByLabel('Add a table of contents').check();
      await exportDialog.getByRole('button', { name: 'Export with Pandoc' }).click();
      await exportDialog.getByText('Pandoc HTML exported', { exact: true }).waitFor();
      const [, [, assembled]] = await calls('pandoc');
      assert.match(assembled.source, /<h1[^>]*>Studies<\/h1>\s*<h1[^>]*>Home<\/h1>/u);
      assert.doesNotMatch(assembled.source, /Chapter preview label|note-embed/u);
      assert.deepEqual(assembled.metadata, { title: 'Field Guide', author: ['Casey Quinn', 'A. Coates'] });
      assert.equal(assembled.citations, false);
      assert.equal(assembled.template, 'html');
      assert.equal(assembled.tableOfContents, true);

      await exportDialog.getByLabel('Format citations from a bibliography').check();
      await exportDialog.getByRole('button', { name: 'Export with Pandoc' }).click();
      await page.waitForFunction(() => window.paletteCalls.filter(([name]) => name === 'pandoc').length === 3);
      const [, , [, cited]] = await calls('pandoc');
      assert.equal(cited.citations, true);
      assert.equal(cited.source.trim(), manuscript);
      assert.deepEqual(cited.metadata, assembled.metadata);

      const format = exportDialog.getByLabel('Format', { exact: true });
      await format.selectOption('docx');
      assert.equal(await exportDialog.getByLabel('Add a table of contents').isChecked(), false);
      assert.equal(await exportDialog.getByLabel('Format citations from a bibliography').isChecked(), false);
      await exportDialog.getByLabel('Choose a reference document for styles and layout').check();
      await format.selectOption('html5');
      assert.equal(await exportDialog.getByLabel('Add a table of contents').isChecked(), true);
      assert.equal(await exportDialog.getByLabel('Format citations from a bibliography').isChecked(), true);
      await exportDialog.getByLabel('Choose a custom template').uncheck();
      await page.keyboard.press('Escape');

      await run('Convert ebook with Pandoc');
      const ebook = page.getByRole('dialog', { name: 'Convert ebook with Pandoc' });
      await ebook.getByLabel('Format', { exact: true }).selectOption('html5');
      assert.equal(await ebook.getByLabel('Choose a custom template').count(), 0);
      const chooseEbook = ebook.getByRole('button', { name: 'Choose ebook…', exact: true });
      await chooseEbook.click();
      await page.waitForFunction(() => window.paletteCalls.some(([kind]) => kind === 'ebook'));
      assert.equal(await ebook.getByText('Ebook converted to Pandoc HTML', { exact: true }).count(), 0);
      await chooseEbook.click();
      await ebook.getByText('Ebook converted to Pandoc HTML', { exact: true }).waitFor();
      assert.deepEqual((await calls('ebook'))[1][1], {
        type: 'ebook', writer: 'html5', label: 'Pandoc HTML', extension: 'html', readers: ['epub'],
      });
      await page.keyboard.press('Escape');

    } else {
      await run('Print and export');
      const exportDialog = page.getByRole('dialog', { name: 'Print and export' });
      await exportDialog.waitFor();
      assert.equal(await exportDialog.getByText('More formats with Pandoc').count(), 0);
      await page.keyboard.press('Escape');
    }

    await tree.getByRole('button', { name: 'Report.pdf', exact: true }).click();
    await run('Open in default app');
    await page.waitForFunction(() => window.paletteCalls.some(([name]) => name === 'viewer'));
    const root = 'C:/Vault changes fixture';
    assert.deepEqual(await calls('viewer'), [['viewer', { root, file: `${root}/Report.pdf`, chooseApp: false }]]);
    await run('Save a copy of attachment');
    await page.waitForFunction(() => window.paletteCalls.some(([name]) => name === 'copy'));
    assert.deepEqual(await calls('copy'), [['copy', 'C:/Vault changes fixture/Report.pdf', 'C:/Exports/Report.pdf']]);

    const document = 'Résumé final.DOCX';
    await tree.getByRole('button', { name: document, exact: true }).click();
    await run('Copy project-relative path');
    await run('Copy absolute path');
    assert.deepEqual(await calls('clipboard'), [['clipboard', document], ['clipboard', `${root}/${document}`]]);
    await page.getByRole('button', { name: 'Open in default app', exact: true }).click();
    await page.waitForFunction(() => window.paletteCalls.filter(([kind]) => kind === 'viewer').length === 2);
    assert.deepEqual((await calls('viewer')).at(-1), ['viewer', { root, file: `${root}/${document}`, chooseApp: false }]);
    if (await page.evaluate(() => /Win/.test(navigator.platform))) {
      await run('Open with…');
      await page.waitForFunction(() => window.paletteCalls.some(([kind, args]) => kind === 'viewer' && args.chooseApp));
      assert.deepEqual((await calls('viewer')).at(-1), ['viewer', { root, file: `${root}/${document}`, chooseApp: true }]);
    }
    await tree.getByRole('button', { name: 'Setup.exe', exact: true }).click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Open', exact: true }).waitFor();
    assert.equal(await page.getByRole('menuitem', { name: 'Open in default app' }).count(), 0);
    await page.keyboard.press('Escape');

    if (hasPandoc) {
      await page.reload();
      await openProject();
      await run('Print and export');
      const exportDialog = page.getByRole('dialog', { name: 'Print and export' });
      const format = exportDialog.getByLabel('Format', { exact: true });
      await format.selectOption('docx');
      assert.equal(await exportDialog.getByLabel('Choose a reference document for styles and layout').isChecked(), true);
      await format.selectOption('html5');
      assert.equal(await exportDialog.getByLabel('Choose a custom template').isChecked(), false);
      assert.equal(await exportDialog.getByLabel('Add a table of contents').isChecked(), true);
      assert.equal(await exportDialog.getByLabel('Format citations from a bibliography').isChecked(), true);
      await page.keyboard.press('Escape');

      await run('Manage plugins');
      const official = page.getByRole('dialog', { name: 'Official plugins' });
      await official.getByRole('button', { name: /^Installed/ }).click();
      await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Pandoc Export/ }).click();
      const attachmentGrant = { name: 'Grant permission to read and search attachments' };
      await official.getByRole('checkbox', { ...attachmentGrant, checked: true }).click();
      await official.getByRole('checkbox', { ...attachmentGrant, checked: false }).waitFor();
      await official.getByRole('button', { name: 'Close dialog' }).click();
      await run('Print and export');
      await exportDialog.waitFor();
      assert.equal(await exportDialog.getByText('More formats with Pandoc').count(), 0);
    }
  }, false, null, false, exportPackages);
}

test('Ctrl+K scopes tag rename, recovery, reload, export, and attachment actions', { timeout: 90_000 }, () => checkDesktopExport());

test('installed Pandoc Export registers note export and ebook conversion commands', {
  timeout: 90_000, skip: !process.env.LODE_TEST_PANDOC_PACKAGE,
}, async () => {
  const bytes = await readFile(process.env.LODE_TEST_PANDOC_PACKAGE);
  await checkDesktopExport([{ ...JSON.parse(bytes), sha256: createHash('sha256').update(bytes).digest('hex') }]);
});

test('organizes tag branches, opens tag pages, and confirms tag merges before writing', { timeout: 90_000 }, () =>
  withProject(async ({ page, read }) => {
    await page.evaluate(() => {
      window.fixture.write('00 Home.md', '# Home\n\n#work/review #work/draft #weekend\n');
      window.fixture.write('Copy.md', '---\ntags: [Archive/review]\n---\n# Copy\n');
    });
    const palette = page.getByRole('combobox', { name: 'Search the command palette' });
    const run = async (title) => {
      await page.keyboard.press('Control+k');
      await palette.fill(`>${title}`);
      await page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(title, { exact: true })) }).click();
    };
    const tagRow = (tag) => page.getByRole('button', { name: new RegExp(`^#${tag},`) });
    const tagAction = async (tag, action) => {
      await page.getByRole('button', { name: `Actions for #${tag}`, exact: true }).click();
      await page.getByRole('menuitem', { name: action, exact: true }).click();
    };
    await run('Refresh project');
    await page.getByRole('tab', { name: 'Tags', exact: true }).click();
    await tagRow('work').waitFor();
    assert.equal(await tagRow('work').getAttribute('aria-label'), '#work, 1 note');
    await page.getByRole('button', { name: 'Collapse #work', exact: true }).click();
    assert.equal(await tagRow('work/review').count(), 0);
    await page.getByRole('button', { name: 'Expand #work', exact: true }).click();
    await tagAction('work/review', 'Create tag page');
    await page.locator('.document-pane[data-active] [data-note-path="Tag - work - review.md"]').waitFor();
    assert.match(await read('Tag - work - review.md'), /- "#work\/review"/u);

    await tagAction('work', 'Search for tag');
    const search = page.getByRole('textbox', { name: 'Search project' });
    await search.fill('home OR copy');
    await page.getByRole('tab', { name: 'Tags', exact: true }).click();
    await tagAction('work', 'Require tag in search');
    assert.equal(await search.inputValue(), '(home OR copy) tag:#work');
    await page.getByRole('tab', { name: 'Tags', exact: true }).click();
    await tagAction('weekend', 'Exclude tag from search');
    assert.equal(await search.inputValue(), '((home OR copy) tag:#work) -tag:#weekend');

    await page.getByRole('tab', { name: 'Tags', exact: true }).click();
    await tagRow('work/review').dragTo(tagRow('Archive'));
    const rename = page.getByRole('dialog', { name: 'Rename tag', exact: true });
    const destination = rename.getByLabel('New name for #work/review');
    assert.equal(await destination.inputValue(), 'Archive/review');
    await rename.getByRole('button', { name: 'Rename tag', exact: true }).click();
    await rename.getByRole('alert').filter({ hasText: 'merge into #archive/review' }).waitFor();
    assert.match(await read('00 Home.md'), /#work\/review/u);
    assert.match(await read('Tag - work - review.md'), /"#work\/review"/u);
    await rename.getByRole('button', { name: 'Merge tags', exact: true }).click();
    await rename.waitFor({ state: 'hidden' });
    assert.match(await read('00 Home.md'), /#Archive\/review #work\/draft #weekend/u);
    assert.match(await read('Tag - work - review.md'), /"#Archive\/review"/u);

    await page.locator('#panel-tags').getByRole('button', { name: /Home Project root/ }).click();
    await page.locator('.document-pane[data-active] [data-note-path="00 Home.md"]').waitFor();
    await page.keyboard.press('Control+k');
    await palette.fill('#Archive/review');
    await page.getByRole('option').filter({ hasText: 'Tag - work - review' }).waitFor();
    await page.keyboard.press('Escape');
    await run('Switch to Read');
    const link = page.locator('.reading-pane .note-tag').filter({ hasText: '#Archive/review' });
    await link.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Open tag page', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await link.click({ modifiers: ['Alt'] });
    await page.locator('.document-pane[data-active] [data-note-path="Tag - work - review.md"]').waitFor();
  }));

test('sorts, recolors, applies, and moves selected tag branches', { timeout: 90_000 }, () =>
  withProject(async ({ page, read }) => {
    await page.evaluate(() => {
      window.fixture.write('Copy.md', '# Copy\n\n#zeta/child #alpha\n');
      window.fixture.write('Other.md', '# Other\n\n#zeta/child #target\n');
      window.fixture.write('Kept.md', '# Kept\n\n#newest\n');
    });
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>Refresh project');
    await page.getByRole('option').filter({ hasText: 'Refresh project' }).click();
    await page.getByRole('tab', { name: 'Tags', exact: true }).click();
    const panel = page.locator('#panel-tags');
    const row = (tag) => panel.getByRole('button', { name: new RegExp(`^#${tag},`) });
    const firstTag = () => panel.locator('.tag-branch-label').first().getAttribute('aria-label');
    await panel.getByRole('button', { name: '#zeta/child, 2 notes', exact: true }).waitFor();
    await panel.getByLabel('Sort tags').selectOption('usage');
    assert.equal(await firstTag(), '#zeta, 2 notes');
    await panel.getByLabel('Sort tags').selectOption('recent');
    await page.waitForFunction(() => document.querySelector('#panel-tags .tag-branch-label')?.getAttribute('aria-label') === '#newest, 1 note');

    const selectTags = async () => {
      await panel.getByRole('button', { name: 'Select tags', exact: true }).click();
      await panel.getByRole('checkbox', { name: 'Select #zeta/child', exact: true }).check();
      await panel.getByRole('checkbox', { name: 'Select #alpha', exact: true }).check();
    };
    await selectTags();
    await panel.getByLabel('Set tag color').selectOption('purple');
    await panel.getByLabel('Filter by color').selectOption('purple');
    assert.equal(await panel.locator('.tag-branch-label').count(), 2);
    await panel.getByRole('button', { name: 'Apply to current note', exact: true }).click();
    await page.getByText('Tags applied to the current note.', { exact: true }).waitFor();
    await page.keyboard.press('Control+s');
    await page.waitForFunction(() => /"tags": \[[^\n]*"zeta\/child"[^\n]*"alpha"/u.test(window.fixture.read('00 Home.md')));

    await selectTags();
    await panel.getByRole('button', { name: 'Move tags…', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Move tags', exact: true });
    await dialog.getByLabel('Destination parent tag').fill('zeta/child');
    assert.equal(await dialog.getByRole('button', { name: 'Move tags', exact: true }).isDisabled(), true);
    await dialog.getByLabel('Destination parent tag').fill('target');
    await dialog.getByRole('button', { name: 'Move tags', exact: true }).click();
    await dialog.waitFor({ state: 'hidden' });
    assert.match(await read('Copy.md'), /#target\/child #target\/alpha/u);
    assert.match(await read('00 Home.md'), /"tags": \[[^\n]*"target\/child"[^\n]*"target\/alpha"/u);
    assert.match(await row('target/child').getAttribute('aria-label'), /Purple$/u);
    assert.match(await row('target/alpha').getAttribute('aria-label'), /Purple$/u);
    assert.equal(await panel.locator('.tag-branch-label').count(), 2);
  }));

test('scopes the Tags sidebar to the active note, its folder tree, or the project', { timeout: 90_000 }, () =>
  withProject(async ({ page }) => {
    await page.evaluate(() => {
      for (const folder of ['images/nested', 'images-old']) window.fixture.mkdir(folder);
      window.fixture.write('images/Scoped.md', '# Scoped\n\n#shared/local #current');
      window.fixture.write('images/nested/Nested.md', '---\ntags: [shared/nested]\naliases: ["#pages/nested"]\n---\n# Nested');
      window.fixture.write('images-old/Outside.md', '# Outside\n\n#shared/outside');
      window.fixture.write('00 Home.md', '# Home\n\n#shared/root');
    });
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>Refresh project');
    await page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText('Refresh project', { exact: true })) }).click();

    const filesTab = page.getByRole('tab', { name: 'Files', exact: true });
    const tagsTab = page.getByRole('tab', { name: 'Tags', exact: true });
    const files = page.getByRole('navigation', { name: 'Project files' });
    await files.locator('[data-tree-path="images"]').click();
    await files.locator('[data-tree-path="images/Scoped.md"]').click();
    await page.locator('.document-pane[data-active] [data-note-path="images/Scoped.md"]').waitFor();
    await tagsTab.click();

    const tags = page.locator('#panel-tags');
    const scope = tags.getByRole('combobox', { name: 'Search in', exact: true });
    const tagRow = (tag, count) => tags.getByRole('button', { name: '#' + tag + ', ' + count + (count === 1 ? ' note' : ' notes'), exact: true });
    assert.equal(await scope.inputValue(), 'project');
    await tagRow('shared', 4).waitFor();

    await scope.selectOption('note');
    await tagRow('shared', 1).click();
    await tags.getByRole('button', { name: 'Scoped images', exact: true }).waitFor();
    assert.equal(await tags.getByRole('button', { name: /Nested|Outside|Home/u }).count(), 0);

    await scope.selectOption('folder');
    await tags.getByRole('button', { name: 'Nested images/nested', exact: true }).waitFor();
    assert.equal(await tags.getByRole('button', { name: /Outside|Home/u }).count(), 0);
    await tags.getByRole('button', { name: 'All tags', exact: true }).click();
    await tagRow('shared', 2).waitFor();
    await tagRow('pages/nested', 0).waitFor();
    const filter = tags.getByRole('searchbox', { name: 'Filter tags' });
    await filter.fill('outside');
    await tags.getByText('No matching tags.', { exact: true }).waitFor();
    await filter.clear();

    await tags.getByRole('button', { name: 'Actions for #shared', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Search for tag', exact: true }).click();
    const search = page.getByRole('textbox', { name: 'Search project' });
    assert.equal(await search.inputValue(), 'match-case:path:/^images\\// tag:#shared');
    const results = page.getByRole('list', { name: 'Search results' });
    await results.locator('button[title="images/Scoped.md"]').waitFor();
    await results.locator('button[title="images/nested/Nested.md"]').waitFor();
    assert.equal(await results.getByRole('listitem').count(), 2);
    await tagsTab.click();
    assert.equal(await scope.inputValue(), 'folder');

    await filesTab.click();
    await files.locator('[data-tree-path="00 Home.md"]').click();
    await page.locator('.document-pane[data-active] [data-note-path="00 Home.md"]').waitFor();
    await tagsTab.click();
    await tagRow('shared', 4).waitFor();
    await scope.selectOption('note');
    await tagRow('shared', 1).click();
    await tags.locator('button[title="00 Home.md"]').waitFor();
  }));

test('previews ordered frontmatter migrations and undoes all their steps together', { timeout: 90_000 }, () =>
  withProject(async ({ page, read, openProject }) => {
    const command = async (name) => {
      await page.keyboard.press('Control+Shift+P');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      return page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) });
    };
    const run = async (name) => (await command(name)).click();
    const migrationCommand = 'Migrate project frontmatter';
    const write = (path, text) => page.evaluate(([name, source]) => window.fixture.write(name, source), [path, text]);
    const original = '\ufeff' + (await read('Copy.md')).replaceAll('\n', '\r\n');
    const invalid = '---\npriority: [incomplete\n---\n# Broken YAML\n';
    await write('Copy.md', original);
    await write('Broken.md', invalid);

    await run(migrationCommand);
    const properties = page.getByRole('dialog', { name: 'Project properties' });
    await properties.getByRole('button', { name: /priority.*2/u }).click();
    await properties.getByLabel('New property name').fill('rank');
    await properties.getByRole('button', { name: 'Add step', exact: true }).click();
    const secondStep = properties.getByRole('group', { name: 'Step 2' });
    await secondStep.getByLabel('Property name', { exact: true }).fill('rank');
    await secondStep.getByLabel('Property change').selectOption('convert');
    await secondStep.getByLabel('New property type').selectOption('checkbox');

    const preview = properties.getByRole('button', { name: 'Preview migration' });
    const apply = properties.getByRole('button', { name: 'Migrate frontmatter in 2 notes' });
    await preview.click();
    await properties.getByText('Copy.md · Step 2 · “rank” cannot be converted to checkbox.').waitFor();
    assert.equal(await apply.count(), 0);
    assert.equal(await read('Copy.md'), original);

    await secondStep.getByLabel('New property type').selectOption('number');
    await preview.click();
    await properties.getByText('1 note has invalid YAML and will be skipped.').waitFor();
    await properties.getByLabel(/Review affected files/).selectOption('Copy.md');
    assert.match(await properties.getByLabel('Before', { exact: true }).inputValue(), /priority: "4" # keep/u);
    assert.match(await properties.getByLabel('After', { exact: true }).inputValue(), /rank: 4 # keep/u);
    assert.equal(await read('Copy.md'), original);

    const edited = original + '\r\nOutside edit';
    await write('Copy.md', edited);
    await apply.click();
    await properties.getByRole('alert').filter({ hasText: 'Project files changed after the preview' }).waitFor();
    assert.equal(await read('Copy.md'), edited);
    assert.match(await read('Kept.md'), /priority: "4"/u);

    await preview.click();
    await apply.click();
    await properties.getByText('Migrated frontmatter in 2 notes.').waitFor();
    assert.equal(await read('Copy.md'), edited.replace('priority: "4"', 'rank: 4'));
    assert.match(await read('Kept.md'), /rank: 4 # keep/u);
    assert.equal(await read('Broken.md'), invalid);

    await page.reload();
    await openProject();
    await run('Undo last project change');
    await page.getByText('Project change undone · Migrate frontmatter', { exact: true }).waitFor();
    assert.equal(await read('Copy.md'), edited);
    assert.match(await read('Kept.md'), /priority: "4" # keep/u);
    assert.equal(await read('Broken.md'), invalid);
  }));

test('rolls back a failed selection move and undoes a successful retry', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const run = async (name) => {
      await page.keyboard.press('Control+Shift+P');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click();
    };
    const block = '![Photo](images/copy.png) ^moving';
    const source = '\ufeff---\r\nstatus: Current\r\n---\r\n\r\nKeep this.\r\n\r\n' + block;
    const links = '[[00 Home#^moving]]';
    const board = '{"nodes":[{"type":"file","file":"00 Home.md","subpath":"#^moving"}],"edges":[]}';
    await page.evaluate(({ source, links, board }) => {
      window.fixture.write('00 Home.md', source);
      window.fixture.write('Copy.md', links);
      window.fixture.write('Board.canvas', board);
    }, { source, links, board });
    const destination = await read('Kept.md');
    await page.locator('[data-tree-path="Copy.md"]').click();
    await page.locator('[data-tree-path="00 Home.md"]').click();
    await run('Reload note from disk');
    await run('Switch to Source');
    const editor = page.getByRole('textbox', { name: 'Markdown editor' });
    await editor.getByText(block, { exact: true }).waitFor();
    await editor.press('Control+End');
    await editor.press('Shift+Home');
    await run('Move selection to another note');
    const picker = page.getByRole('dialog', { name: 'Choose a destination note' });
    await picker.getByRole('combobox').fill('Kept.md');
    await picker.getByRole('option').filter({ hasText: 'Kept.md' }).click();
    const dialog = page.getByRole('dialog', { name: 'Move selection to another note' });
    const submit = dialog.getByRole('button', { name: 'Move selection', exact: true });

    await page.evaluate(() => {
      window.fixtureBeforeSave = (path) => {
        if (path.endsWith('/00 Home.md')) throw new Error('Fixture source write failed');
      };
    });
    await submit.click();
    await dialog.getByRole('alert').filter({ hasText: 'Fixture source write failed' }).waitFor();
    assert.equal(await read('00 Home.md'), source);
    assert.equal(await read('Kept.md'), destination);
    assert.equal(await read('Copy.md'), links);
    assert.equal(await read('Board.canvas'), board);

    await page.evaluate(() => { delete window.fixtureBeforeSave; });
    await submit.click();
    await dialog.waitFor({ state: 'hidden' });
    assert.equal(await read('00 Home.md'), source.replace(block, '[Kept](Kept.md)'));
    assert.equal(await read('Kept.md'), destination + '\n\n' + block);
    assert.equal(await read('Copy.md'), '[[Kept#^moving]]');
    assert.equal(await read('Board.canvas'), board.replace('00 Home.md', 'Kept.md'));

    await run('Undo last project change');
    await page.getByText('Project change undone · Move selection to another note', { exact: true }).waitFor();
    assert.equal(await read('00 Home.md'), source);
    assert.equal(await read('Kept.md'), destination);
    assert.equal(await read('Copy.md'), links);
    assert.equal(await read('Board.canvas'), board);
  }));

test('reviews and undoes merges, property normalization, link repairs, and attachment consolidation', { timeout: 90_000 }, () =>
  withProject(async ({ page, read, openProject }) => {
    const run = async (name) => {
      await page.keyboard.press('Control+Shift+P');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click();
    };
    const undo = async (title) => {
      await run('Undo last project change');
      await page.getByText(`Project change undone · ${title}`, { exact: true }).waitFor();
    };
    const reviewFile = (dialog, path) => dialog.getByLabel(/Review affected files/).selectOption(path);

    const home = await read('00 Home.md');
    const board = await read('Board.canvas');
    const copy = await read('Copy.md');
    await page.locator('#panel-files').getByRole('button', { name: 'Copy', exact: true }).click();
    await page.locator('.cm-content').filter({ hasText: 'Identical notes.' }).waitFor();
    await run('Merge note into another note');
    const merge = page.getByRole('dialog', { name: 'Merge notes' });
    await merge.getByLabel('Destination note').selectOption('Kept.md');
    await reviewFile(merge, '00 Home.md');
    assert.match(await merge.getByLabel('After', { exact: true }).inputValue(), /\[\[Kept#Details\]\]/u);
    await reviewFile(merge, 'Board.canvas');
    assert.match(await merge.getByLabel('After', { exact: true }).inputValue(), /"file":"Kept\.md"/u);
    await reviewFile(merge, 'Copy.md');
    assert.equal(await merge.getByLabel('Original to be archived').inputValue(), copy);
    assert.equal(await read('00 Home.md'), home);
    await merge.getByRole('button', { name: 'Merge notes', exact: true }).click();
    await merge.waitFor({ state: 'hidden' });
    assert.equal(await read('Copy.md'), null);
    assert.equal(await read('Kept.md'), copy);

    await page.reload();
    await openProject();
    await undo('Merge notes');
    assert.equal(await read('Copy.md'), copy);
    assert.equal(await read('00 Home.md'), home);
    assert.equal(await read('Board.canvas'), board);

    await run('Browse project properties');
    const properties = page.getByRole('dialog', { name: 'Project properties' });
    await properties.getByRole('button', { name: /priority.*2/u }).click();
    await properties.getByLabel('Property change').selectOption('convert');
    await properties.getByLabel('New property type').selectOption('number');
    await properties.getByRole('button', { name: 'Preview conversion' }).click();
    await reviewFile(properties, 'Kept.md');
    assert.match(await properties.getByLabel('After', { exact: true }).inputValue(), /priority: 4 # keep/u);
    await properties.getByRole('button', { name: 'Convert in 2 notes' }).click();
    await properties.getByText('Converted the property in 2 notes.').waitFor();
    await properties.getByRole('button', { name: 'Close dialog' }).click();
    await undo('Convert property type');
    assert.equal(await read('Kept.md'), copy);
    assert.equal(await read('Copy.md'), copy);

    await run('Repair broken links');
    const repair = page.getByRole('dialog', { name: 'Repair broken links' });
    await repair.waitFor();
    await repair.getByLabel('Broken link').selectOption({ label: 'missing.md (1 file)' }).catch(async (error) => {
      throw new Error(`Link repair did not list the broken target. ${await repair.innerText()}`, { cause: error });
    });
    await repair.getByLabel('Replacement file').selectOption('Kept.md');
    await repair.getByRole('button', { name: 'Preview changes' }).click();
    await reviewFile(repair, '00 Home.md');
    assert.match(await repair.getByLabel('After', { exact: true }).inputValue(), /\[Fix me\]\(Kept\.md\)/u);
    await repair.getByRole('button', { name: 'Apply project change' }).click();
    await repair.waitFor({ state: 'hidden' });
    assert.match(await read('00 Home.md'), /\(Kept\.md\)/u);
    await undo('Repair links');
    assert.equal(await read('00 Home.md'), home);

    await run('Consolidate duplicate attachments');
    const consolidate = page.getByRole('dialog', { name: 'Consolidate duplicate attachments' });
    await consolidate.getByLabel('Attachment to keep').selectOption('images/original.png');
    await consolidate.getByRole('button', { name: 'Preview changes' }).click();
    await reviewFile(consolidate, 'images/copy.png');
    await consolidate.getByText(/Move images\/copy\.png to Lode Trash/u).waitFor();
    await consolidate.getByRole('button', { name: 'Apply project change' }).click();
    await consolidate.waitFor({ state: 'hidden' });
    assert.equal(await read('images/copy.png'), null);
    assert.match(await read('00 Home.md'), /\(images\/original\.png\)/u);
    assert.match(await read('Board.canvas'), /"file":"images\/original\.png"/u);
    await undo('Consolidate attachments');
    assert.equal(await read('images/copy.png'), 'same bytes');
    assert.equal(await read('00 Home.md'), home);
    assert.equal(await read('Board.canvas'), board);
  }));

test('attachment gallery loads thumbnails on scroll, copies a checksum, and opens duplicate review', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const pdf = '%PDF identical attachment';
    const openInspector = async () => {
      await page.keyboard.press('Control+Shift+P');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill('Attachment inspector');
      await page.getByRole('option', { name: 'Attachment inspector Attachments', exact: true }).click();
    };
    await page.evaluate((content) => {
      window.fixture.write('First.pdf', content);
      window.fixture.write('Second.pdf', content);
      for (let index = 0; index < 32; index++) window.fixture.write(`padding-${index}.zip`, 'x'.repeat(200));
      window.fixture.write('z-preview.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>');
      Object.defineProperty(navigator.clipboard, 'writeText', { value: async (text) => { window.copiedChecksum = text; } });
    }, pdf);
    await openInspector();
    const inspector = page.getByRole('dialog', { name: 'Attachment inspector' });
    await inspector.getByRole('button', { name: 'Attachment Gallery' }).click();
    const gallery = page.getByRole('dialog', { name: 'Attachment Gallery' });
    const preview = gallery.getByRole('button', { name: /^z-preview\.svg/u }).locator('img');
    await gallery.getByText('z-preview.svg', { exact: true }).waitFor({ state: 'attached' });
    assert.equal(await preview.count(), 0);
    const tile = gallery.getByRole('slider', { name: 'Tile size' });
    await tile.press('End');
    assert.equal(await tile.inputValue(), '240');
    await gallery.getByText('z-preview.svg', { exact: true }).scrollIntoViewIfNeeded();
    await preview.waitFor();
    await gallery.getByRole('button', { name: 'Details', exact: true }).click();
    assert.equal(await gallery.locator('img').count(), 0);
    await gallery.getByRole('button', { name: 'File Info for First.pdf', exact: true }).click();
    const info = page.getByRole('dialog', { name: 'File Info' });
    await info.getByRole('button', { name: 'Calculate SHA-256' }).click();
    await info.getByRole('button', { name: 'Copy checksum' }).click();
    await info.getByText('Checksum copied.', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.copiedChecksum), createHash('sha256').update(pdf).digest('hex'));
    await info.getByRole('button', { name: 'Review archive' }).click();
    const archive = page.getByRole('dialog', { name: 'Archive files' });
    await archive.getByRole('list', { name: 'Destination paths' }).getByText('Archive/First.pdf').waitFor();
    assert.equal(await read('First.pdf'), pdf);
    await archive.getByRole('button', { name: 'Close dialog' }).click();

    await openInspector();
    await inspector.getByRole('button', { name: 'Check now' }).click();
    await inspector.getByRole('button', { name: /Duplicate attachment groups/u }).click();
    const group = inspector.locator('.duplicate-group').filter({ hasText: 'Second.pdf' });
    await group.getByRole('button', { name: 'Review consolidation' }).click();
    const review = page.getByRole('dialog', { name: 'Consolidate duplicate attachments' });
    await review.getByRole('button', { name: 'Preview changes' }).click();
    await review.getByText(/Move Second\.pdf to Lode Trash/u).waitFor();
    assert.equal(await read('Second.pdf'), pdf);
  }));

test('project Markdown formatting previews saved rules and updates only included notes', { timeout: 90_000 }, () =>
  withProject(async ({ page, read }) => {
    const run = async (name) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option', { name: new RegExp(`^${name}(?: |$)`, 'u') }).click();
    };
    const source = '# Heading\r\nText';
    await page.evaluate((text) => {
      window.fixture.write('Copy.md', text);
      window.fixture.write('Kept.md', text);
    }, source);
    await run('Format project Markdown');
    const format = page.getByRole('dialog', { name: 'Format Markdown' });
    await format.getByRole('checkbox', { name: 'Add blank lines around headings' }).check();
    await format.getByRole('checkbox', { name: 'End the note with a newline' }).check();
    await format.getByRole('button', { name: 'Preview changes' }).click();
    await format.getByText('2 notes would change.').waitFor();
    assert.equal(await read('Copy.md'), source);
    await format.locator('summary').filter({ hasText: 'Kept.md' }).click();
    await format.getByRole('checkbox', { name: 'Apply to Kept.md' }).uncheck();
    await format.getByRole('button', { name: 'Apply to 1 note' }).click();
    await format.getByText('Formatted 1 note.').waitFor();
    assert.equal(await read('Copy.md'), '# Heading\r\n\r\nText\r\n');
    assert.equal(await read('Kept.md'), source);

    await format.getByRole('button', { name: 'Close dialog' }).click();
    await page.locator('#panel-files').getByRole('button', { name: 'Kept', exact: true }).click();
    await run('Enable Markdown linting');
    await page.getByText('Markdown lint · 2 issues', { exact: true }).click();
    await page.getByRole('button', { name: /Add a blank line next to this heading/ }).click();
    await page.getByRole('button', { name: /Add a newline at the end of the note/ }).waitFor();

    await run('Format Markdown');
    assert.equal(await format.getByRole('checkbox', { name: 'Add blank lines around headings' }).isChecked(), true);
    assert.equal(await format.getByRole('checkbox', { name: 'End the note with a newline' }).isChecked(), true);
    await format.getByText('1 Markdown note selected.').waitFor();
  }));

test('Find and Replace searches notes, folders, and the project and previews bulk replacements', { timeout: 90_000 }, () =>
  withProject(async ({ page, read }) => {
    const input = page.getByRole('combobox', { name: 'Search the command palette' });
    const run = async (name) => {
      await page.keyboard.press('Control+k');
      await input.fill(name);
      await page.getByRole('option', { name: new RegExp(`^${name}(?: |$)`, 'u') }).click();
    };
    await page.evaluate(() => {
      window.fixture.mkdir('images/nested');
      window.fixture.write('images/Scoped.md', 'Token tokens TOKEN\r\nToken.');
      window.fixture.write('images/nested/Nested.md', 'TOKEN');
    });
    await page.keyboard.press('Control+h');
    const replace = page.getByRole('dialog', { name: 'Find and Replace' });
    const scope = replace.getByLabel('Look in');
    const find = replace.getByLabel('Find text');
    assert.equal(await scope.inputValue(), 'note');
    await find.fill('Copy');
    await replace.getByText(/Match 1 of 3/u).waitFor();
    await replace.getByRole('button', { name: 'Find next' }).click();
    await replace.getByText(/Match 2 of 3/u).waitFor();
    await replace.getByRole('button', { name: 'Find previous' }).click();
    await replace.getByText(/Match 1 of 3/u).waitFor();
    await replace.getByRole('button', { name: 'Go to match' }).click();
    await replace.waitFor({ state: 'hidden' });
    await page.keyboard.press('Control+h');
    assert.equal(await find.inputValue(), 'Copy');
    await find.fill('Home');
    await replace.getByLabel('Replace with').fill('Updated Home');
    await replace.getByRole('button', { name: 'Replace', exact: true }).click();
    await replace.getByText('Replaced 1 match.').waitFor();
    await replace.getByRole('button', { name: 'Close dialog' }).click();
    await page.locator('.cm-content').filter({ hasText: 'Updated Home' }).waitFor();
    await page.locator('.cm-content').press('Control+z');
    await page.locator('.cm-content').filter({ hasNotText: 'Updated Home' }).waitFor();

    await run('Switch to Read');
    await page.keyboard.press('Control+h');
    await find.fill('Home');
    await replace.getByLabel('Replace with').fill('Read replacement');
    await replace.getByRole('button', { name: 'Replace all in note' }).click();
    await replace.getByText('Replaced 1 match.').waitFor();
    await replace.getByRole('button', { name: 'Close dialog' }).click();
    await page.locator('.cm-content').filter({ hasText: 'Read replacement' }).waitFor();
    await page.locator('.cm-content').press('Control+z');
    await page.locator('.cm-content').filter({ hasNotText: 'Read replacement' }).waitFor();

    await run('Find and Replace');
    await scope.selectOption('folder');
    await replace.getByLabel('Folder', { exact: true }).selectOption('images');
    await find.fill('token');
    await replace.getByLabel('Match case').uncheck();
    await replace.getByLabel('Whole words').check();
    await replace.getByLabel('Include subfolders').uncheck();
    await replace.getByRole('button', { name: 'Find all' }).click();
    await replace.getByText('3 matches in 1 note.').waitFor();
    await replace.getByLabel('Include subfolders').check();
    await replace.getByRole('button', { name: 'Find all' }).click();
    await replace.getByText('4 matches in 2 notes.').waitFor();
    await replace.getByLabel('Include subfolders').uncheck();
    await replace.getByLabel('Replace with').fill('Changed');
    await replace.getByRole('button', { name: 'Preview changes' }).click();
    await replace.getByLabel(/Review affected files/).selectOption('images/Scoped.md');
    assert.equal(await read('images/Scoped.md'), 'Token tokens TOKEN\r\nToken.');
    await replace.getByRole('button', { name: 'Apply to 1 note' }).click();
    await replace.waitFor({ state: 'hidden' });
    assert.equal(await read('images/Scoped.md'), 'Changed tokens Changed\r\nChanged.');
    assert.equal(await read('images/nested/Nested.md'), 'TOKEN');

    await run('Find and Replace');
    await scope.selectOption('project');
    await replace.getByLabel('Find text').fill('Identical notes.');
    await replace.getByLabel('Replace with').fill('Replaced $& literally.');
    await replace.getByRole('button', { name: 'Preview changes' }).click();
    await replace.getByLabel(/Review affected files/).selectOption('Copy.md');
    assert.match(await replace.getByLabel('After', { exact: true }).inputValue(), /Replaced \$& literally\./u);
    await replace.getByRole('checkbox', { name: 'Kept.md' }).uncheck();
    await replace.getByRole('button', { name: 'Apply to 1 note' }).click();
    await replace.waitFor({ state: 'hidden' });
    assert.match(await read('Copy.md'), /Replaced \$& literally\./u);
    assert.match(await read('Kept.md'), /Identical notes\./u);

    const toolbar = page.getByRole('group', { name: 'Markdown formatting' });
    await toolbar.hover({ position: { x: 4, y: 2 } });
    await toolbar.getByRole('button', { name: 'Find and Replace' }).click();
    await replace.getByLabel('Find text').waitFor();
    await replace.getByRole('button', { name: 'Close dialog' }).click();

    await run('Compare two notes');
    const notes = page.getByRole('dialog', { name: 'Compare notes' });
    await notes.getByLabel('First note').selectOption('Copy.md');
    await notes.getByLabel('Second note').selectOption('Kept.md');
    await notes.getByRole('button', { name: 'Compare', exact: true }).click();
    await notes.getByText('First difference at line 6.').waitFor();
    await notes.getByRole('button', { name: 'Close dialog' }).click();

    await page.locator('#panel-files').getByRole('button', { name: 'Copy', exact: true }).click();
    await page.locator('.cm-content').filter({ hasText: 'Replaced $& literally.' }).waitFor();
    await run('Compare current note with recovery snapshot');
    const snapshot = page.getByRole('dialog', { name: 'Compare with recovery snapshot' });
    await snapshot.getByRole('button', { name: 'Compare', exact: true }).click();
    assert.match(await snapshot.getByRole('textbox', { name: 'Recovery snapshot' }).inputValue(), /Identical notes\./u);
    await snapshot.getByRole('button', { name: 'Close dialog' }).click();

    await run('Open recently opened files');
    await input.fill('Copy');
    await page.getByRole('option').filter({ has: page.getByText('Copy', { exact: true }) }).waitFor();
    await page.keyboard.press('Escape');
    await run('Open recently edited files');
    await input.fill('Kept');
    await page.getByRole('option').filter({ has: page.getByText('Kept', { exact: true }) }).click();
    await page.getByRole('tab', { name: 'Kept', selected: true }).waitFor();

    await run('Undo last project change');
    await page.getByText('Project change undone · Replace in project', { exact: true }).waitFor();
    assert.match(await read('Copy.md'), /Identical notes\./u);
  }));

test('Find and Replace uses regex captures and path globs in the reviewed changes', { timeout: 90_000 }, () =>
  withProject(async ({ page, read }) => {
    await page.evaluate(() => {
      window.fixture.mkdir('images/nested');
      window.fixture.write('images/First.md', 'Code 12\r\nCode 34');
      window.fixture.write('images/Second.md', 'Code 56');
      window.fixture.write('images/nested/Skipped.md', 'Code 78');
      window.fixture.write('Outside.md', 'Code 90');
    });
    await page.keyboard.press('Control+h');
    const replace = page.getByRole('dialog', { name: 'Find and Replace' });
    const find = replace.getByLabel('Find text');
    await replace.getByRole('checkbox', { name: 'Regular expression' }).check();
    await find.fill('(');
    await replace.getByText('Invalid regular expression.').waitFor();
    assert.equal(await replace.getByRole('button', { name: 'Replace', exact: true }).isEnabled(), false);
    await find.fill('(?<name>Home)');
    await replace.getByLabel('Replace with').fill('$<name>!');
    await replace.getByRole('button', { name: 'Replace', exact: true }).click();
    await replace.getByText('Replaced 1 match.').waitFor();
    await replace.getByRole('button', { name: 'Close dialog' }).click();
    await page.locator('.cm-content').filter({ hasText: 'Home!' }).waitFor();
    await page.locator('.cm-content').press('Control+z');

    await page.keyboard.press('Control+h');
    await replace.getByLabel('Look in').selectOption('project');
    await replace.getByRole('checkbox', { name: 'Regular expression' }).check();
    await find.fill('^(?<label>Code) (\\d+)$');
    await replace.getByLabel('Replace with').fill('$2: $<label> $$');
    await replace.getByLabel('Include globs').fill('images/**/*.md');
    await replace.getByLabel('Exclude globs').fill('images/nested/**');
    await replace.getByRole('button', { name: 'Find all' }).click();
    await replace.getByText('3 matches in 2 notes.').waitFor();
    await replace.getByRole('button', { name: 'Preview changes' }).click();
    await replace.getByLabel(/Review affected files/).selectOption('images/First.md');
    assert.equal(await replace.getByLabel('After', { exact: true }).inputValue(), '12: Code $\n34: Code $');
    await replace.getByRole('checkbox', { name: 'images/Second.md' }).uncheck();
    await replace.getByRole('button', { name: 'Apply to 1 note' }).click();
    await replace.waitFor({ state: 'hidden' });
    assert.equal(await read('images/First.md'), '12: Code $\r\n34: Code $');
    assert.equal(await read('images/Second.md'), 'Code 56');
    assert.equal(await read('images/nested/Skipped.md'), 'Code 78');
    assert.equal(await read('Outside.md'), 'Code 90');
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('Undo last project change');
    await page.getByRole('option', { name: /^Undo last project change/u }).click();
    await page.getByText('Project change undone · Replace in project', { exact: true }).waitFor();
    assert.equal(await read('images/First.md'), 'Code 12\r\nCode 34');
  }));

test('browses and inserts note attachments and creates a new copy from a template', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const run = async (name) => {
      await page.keyboard.press('Control+k');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(`>${name}`);
      await page.getByRole('option', { name: new RegExp(`^${name}(?: |$)`, 'u') }).click();
    };
    await page.evaluate(() => {
      window.fixture.mkdir('Templates');
      window.fixture.mkdir('Templates/Attachments');
      window.fixture.write('Templates/Attachments/Workbook.xlsx', 'Template bytes');
      window.fixture.write('Workbook.xlsx', 'Existing workbook');
      window.fixture.write('images/Diagram.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12"><rect width="12" height="12"/></svg>');
    });
    await run('Refresh project');
    await run('Switch to Source');
    await run('Show note attachments');

    const panel = page.getByRole('tabpanel', { name: 'Attachments', exact: true });
    const files = panel.getByRole('list', { name: 'Linked attachments' });
    const editor = page.locator('.document-pane[data-active] .cm-content');
    await files.getByRole('button', { name: /^copy\.png/u }).waitFor();
    assert.equal(await files.getByText('original.png', { exact: true }).count(), 0);
    await editor.press('Control+End');
    await page.keyboard.insertText('\n![[Diagram.svg]]\n');
    const diagram = files.getByRole('button', { name: /^Diagram\.svg/u });
    await diagram.locator('img:not([hidden])').waitFor();
    await panel.getByRole('button', { name: 'Insert Diagram.svg' }).click();
    await editor.getByText('![Diagram.svg](images/Diagram.svg)', { exact: true }).waitFor();

    await editor.press('Control+End');
    await editor.press('Enter');
    await diagram.dragTo(editor.locator('.cm-line').last(), { targetPosition: { x: 3, y: 6 } });
    assert.equal(await editor.getByText('![Diagram.svg](images/Diagram.svg)', { exact: true }).count(), 2);

    await panel.getByRole('combobox', { name: 'Attachment template' }).selectOption('Templates/Attachments/Workbook.xlsx');
    await panel.getByRole('button', { name: 'New from template', exact: true }).click();
    await files.getByRole('button', { name: 'Workbook (2).xlsx', exact: true }).waitFor();
    assert.equal(await read('Workbook (2).xlsx'), 'Template bytes');
    assert.equal(await read('Workbook.xlsx'), 'Existing workbook');
    assert.equal(await read('Templates/Attachments/Workbook.xlsx'), 'Template bytes');
    await page.waitForFunction(() => window.fixture.read('00 Home.md').includes('[Workbook (2).xlsx](Workbook%20%282%29.xlsx)'));

    await run('Switch to Read');
    assert.equal(await panel.getByRole('button', { name: 'Insert Diagram.svg' }).isDisabled(), true);
    assert.equal(await panel.getByRole('button', { name: 'New from template' }).isDisabled(), true);
    await page.getByRole('navigation', { name: 'Project files' }).getByRole('button', { name: 'Copy', exact: true }).click();
    await panel.getByText('This note has no linked attachments.').waitFor();
  }));

test('deletes an attachment from Files or after removing its last project link', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const run = async (name) => {
      await page.keyboard.press('Control+k');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option', { name: new RegExp(`^${name}(?: |$)`, 'u') }).click();
    };
    await run('Switch to Source');
    const editor = page.locator('.document-pane[data-active] .cm-content');
    await editor.press('Control+End');
    const chooser = page.waitForEvent('filechooser');
    await run('Attach local file');
    await (await chooser).setFiles({ name: 'attachment.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF fixture') });
    const attached = page.locator('#panel-files [data-tree-path="attachment.pdf"]');
    await attached.waitFor();
    await editor.locator('.cm-line').filter({ hasText: '[attachment.pdf](attachment.pdf)' }).waitFor();

    const deleteFromFiles = async () => {
      await attached.click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Delete attachment', exact: true }).click();
    };
    const deletion = page.getByRole('dialog', { name: 'Delete attachment', exact: true });
    await deleteFromFiles();
    await deletion.getByRole('button', { name: 'Cancel' }).click();
    assert.equal(await read('attachment.pdf'), '%PDF fixture');
    await deleteFromFiles();
    await deletion.getByRole('button', { name: 'Move to Trash' }).click();
    await attached.waitFor({ state: 'hidden' });
    assert.equal(await read('attachment.pdf'), null);
    await run('Undo last project change');
    await attached.waitFor();

    const edit = async (source) => {
      await editor.press('Control+Home');
      await editor.press('Control+Shift+End');
      await page.keyboard.insertText(source);
    };
    const removed = page.getByRole('dialog', { name: /^Attachment links? removed$/u });
    await edit('# Home\n\n[Renamed](./attachment.pdf)\n');
    // The label changed and the image still has a file card in Board.canvas.
    await assert.rejects(removed.waitFor({ timeout: 1600 }), { name: 'TimeoutError' });
    await edit('# Home\n\nAttachment removed.\n');
    await removed.getByText(/attachment\.pdf/u).waitFor();
    await removed.getByRole('button', { name: 'Keep file', exact: true }).click();
    assert.equal(await read('attachment.pdf'), '%PDF fixture');

    await edit('# Home\n\n[[attachment.pdf]]\n');
    await page.waitForFunction(() => window.fixture.read('00 Home.md').includes('[[attachment.pdf]]'));
    await edit('# Home\n\nNo attachment.\n');
    await removed.getByRole('button', { name: 'Move to Trash' }).click();
    await attached.waitFor({ state: 'hidden' });
    assert.equal(await read('attachment.pdf'), null);
    assert.equal(await read('images/copy.png'), 'same bytes');
    assert.equal(await read('00 Home.md'), '# Home\n\nNo attachment.\n');
  }));

test('Ctrl+K previews file paths, restores Trash, and opens project health repairs', { timeout: 90_000 }, () =>
  withProject(async ({ page, read }) => {
    const input = page.getByRole('combobox', { name: 'Search the command palette' });
    const run = async (name) => {
      await page.keyboard.press('Control+k');
      await input.fill(name);
      await page.getByRole('option', { name: new RegExp(`^${name}(?: |$)`, 'u') }).click();
    };
    const close = (dialog) => dialog.getByRole('button', { name: 'Close dialog' }).click();
    await run('Run project health check');
    const health = page.getByRole('dialog', { name: 'Project health check' });
    const broken = health.getByRole('list', { name: 'Broken links', exact: true });
    const finding = broken.getByRole('listitem').filter({ has: page.getByText('missing.md', { exact: true }) });
    await finding.getByRole('button', { name: '00 Home.md', exact: true }).waitFor();
    await finding.getByRole('button', { name: 'Repair link', exact: true }).click();
    const repair = page.getByRole('dialog', { name: 'Repair broken links' });
    await repair.getByRole('button', { name: 'Preview changes' }).waitFor();
    assert.equal(await repair.getByLabel('Broken link').inputValue(), JSON.stringify([false, 'missing.md']));
    await close(repair);

    await run('Run project health check');
    await health.getByRole('button', { name: 'Potentially unused attachments · 1' }).click();
    await health.getByRole('button', { name: 'images/original.png' }).waitFor();
    await health.getByRole('button', { name: 'Duplicate attachments · 1', exact: true }).click();
    await health.getByRole('button', { name: 'Review consolidation' }).click();
    const consolidation = page.getByRole('dialog', { name: 'Consolidate duplicate attachments' });
    await consolidation.getByRole('button', { name: 'Preview changes' }).click();
    await consolidation.getByRole('button', { name: 'Apply project change' }).click();
    await consolidation.waitFor({ state: 'hidden' });
    assert.equal(await read('images/original.png'), null);

    await run('Browse project Trash');
    const trash = page.getByRole('dialog', { name: 'Lode Trash' });
    const trashedFile = trash.getByLabel('Trashed file');
    await trashedFile.selectOption({ label: await trashedFile.getByRole('option', { name: /images\/original.png/u }).innerText() });
    assert.equal(await trash.getByLabel('Restore to folder').inputValue(), 'images');
    await trash.getByText('images/original.png', { exact: true }).waitFor();
    await trash.getByLabel('Restore as').fill('copy.png');
    await trash.getByText('That path is already in use.').waitFor();
    assert.equal(await trash.getByRole('button', { name: 'Restore file' }).isDisabled(), true);
    await trash.getByLabel('Restore as').fill('restored.png');
    await trash.getByRole('button', { name: 'Restore file' }).click();
    await trash.getByText('Restored to images/restored.png.').waitFor();
    assert.equal(await read('images/restored.png'), 'same bytes');
    await close(trash);

    await page.locator('#panel-files').getByRole('button', { name: 'Copy', exact: true }).click();
    await page.getByRole('tab', { name: 'Copy', selected: true }).waitFor();
    await run('Rename files by pattern');
    const rename = page.getByRole('dialog', { name: 'Rename files by pattern' });
    await rename.getByLabel('Filename pattern').fill('Kept');
    await rename.getByText(/already exists/u).waitFor();
    assert.equal(await rename.getByRole('button', { name: 'Rename', exact: true }).isDisabled(), true);
    await rename.getByLabel('Filename pattern').fill('{n} - {name}');
    await rename.getByText('1 - Copy.md', { exact: true }).waitFor();
    await rename.getByRole('button', { name: 'Rename', exact: true }).click();
    await rename.waitFor({ state: 'hidden' });
    assert.match(await read('1 - Copy.md'), /Identical notes/u);

    await run('Archive files');
    const archive = page.getByRole('dialog', { name: 'Archive files' });
    await archive.getByText('Archive/1 - Copy.md', { exact: true }).waitFor();
    await archive.getByRole('button', { name: 'Archive', exact: true }).click();
    await archive.waitFor({ state: 'hidden' });
    assert.match(await read('Archive/1 - Copy.md'), /Identical notes/u);

    await run('Move selected files');
    const move = page.getByRole('dialog', { name: 'Move files' });
    await move.getByLabel('Destination folder').selectOption('images');
    await move.getByText('images/1 - Copy.md', { exact: true }).waitFor();
    await move.getByRole('button', { name: 'Move', exact: true }).click();
    await move.waitFor({ state: 'hidden' });
    assert.match(await read('images/1 - Copy.md'), /Identical notes/u);
  }));

test('large Files folders preserve tab order, range selection, and offscreen reveal', { timeout: 60_000 }, () =>
  withProject(async ({ page }) => {
    const run = async (name) => {
      await page.keyboard.press('Control+Shift+P');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click();
    };
    const folder = 'Large folder';
    const names = Array.from({ length: 160 }, (_, index) => `Note ${String(index).padStart(3, '0')}.md`);
    await page.evaluate(({ folder, names }) => {
      window.fixture.mkdir(folder);
      for (const name of names) window.fixture.write(`${folder}/${name}`, '# Note\n');
    }, { folder, names });
    await run('Refresh project');
    const tree = page.locator('#panel-files .vault-tree');
    const row = (index) => tree.locator(`[data-tree-path="${folder}/${names[index]}"]`);
    await tree.locator(`[data-tree-path="${folder}"]`).click();

    await row(31).focus();
    await page.keyboard.press('Tab');
    assert.equal(await page.locator(':focus').getAttribute('data-tree-path'), `${folder}/${names[32]}`);
    await row(0).click({ modifiers: ['Control'] });
    await tree.evaluate((element) => { element.scrollTop = element.scrollHeight; });
    await row(159).click({ modifiers: ['Shift'] });
    assert.equal(await tree.locator('[data-tree-path][data-selected]').count(), names.length);

    await row(159).click();
    await row(159).and(tree.locator('[aria-current="page"]')).waitFor();
    await tree.evaluate((element) => { element.scrollTop = 0; });
    await run('Reveal active file in project tree');
    assert.equal(await page.locator(':focus').getAttribute('data-tree-path'), `${folder}/${names[159]}`);
    assert.ok(await row(159).evaluate((element) => {
      const row = element.getBoundingClientRect();
      const tree = element.closest('nav').getBoundingClientRect();
      return row.top >= tree.top && row.bottom <= tree.bottom;
    }));
  }));

test('selects files and folders together and moves, bookmarks, copies, and trashes them', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const run = async (name) => {
      await page.keyboard.press('Control+Shift+P');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click();
    };
    await page.evaluate(() => {
      window.fixture.mkdir('Zulu');
      window.fixture.write('images/Child.md', '# Child');
      window.fixture.write('00 Home.md', '[Child](images/Child.md)');
    });
    await run('Refresh project');
    await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: async (text) => { window.copiedPaths = text; } },
    }));
    const row = (path) => page.locator(`#panel-files [data-tree-path="${path}"]`);
    const selected = () => page.locator('#panel-files [data-selected][data-tree-path]').evaluateAll((rows) =>
      rows.map((row) => row.dataset.treePath));
    const action = (name) => page.getByRole('menuitem', { name, exact: true }).click();
    const actions = () => page.getByRole('button', { name: 'Selection actions' }).click();

    await row('images').click();
    await row('images/Child.md').click();
    await row('Kept.md').click({ modifiers: ['Control'] });
    await row('images').click({ modifiers: ['Shift'] });
    assert.deepEqual(await selected(), ['Kept.md', 'images']);
    await row('images').click({ button: 'right' });
    await action('Copy selected paths');
    assert.deepEqual((await page.evaluate(() => window.copiedPaths)).split('\n').sort(), ['Kept.md', 'images']);
    await actions();
    await action('Bookmark selected items');
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('lode.bookmarks.v1'))
      .map(({ kind, path }) => `${kind}:${path}`).sort()), ['file:Kept.md', 'folder:images']);

    await row('images/Child.md').click({ modifiers: ['Meta'] });
    await page.getByRole('button', { name: 'Move selected (3)' }).click();
    const move = page.getByRole('dialog', { name: 'Move files' });
    await move.getByLabel('Destination folder').selectOption('Zulu');
    await move.getByRole('button', { name: 'Move', exact: true }).click();
    await move.waitFor({ state: 'hidden' });
    await page.locator('[data-note-path="Zulu/images/Child.md"]').waitFor();
    assert.equal(await read('00 Home.md'), '[Child](Zulu/images/Child.md)');
    assert.equal(await read('Zulu/Kept.md') !== null, true);

    await page.getByRole('tab', { name: 'Bookmarks' }).click();
    await page.locator('#panel-bookmarks .bookmark-open').filter({ hasText: 'images' }).click();
    assert.equal(await row('Zulu/images').getAttribute('data-revealed'), '');
    await page.getByRole('button', { name: 'Select files', exact: true }).click();
    await row('Zulu/images').getByRole('checkbox').check();
    await row('Zulu/images/Child.md').getByRole('checkbox').check();
    await row('Zulu/Kept.md').getByRole('checkbox').check();
    await actions();
    await action('Move selected items to Trash');
    await page.getByRole('dialog', { name: 'Trash selected items' }).getByRole('button', { name: 'Move to Trash' }).click();
    await row('Zulu/images').waitFor({ state: 'detached' });
    assert.equal(await read('Zulu/images/Child.md'), null);
    assert.equal(await read('Zulu/Kept.md'), null);
    await page.locator('[data-note-path="Zulu/images/Child.md"]').waitFor({ state: 'detached' });

    await run('Browse project Trash');
    const trash = page.getByRole('dialog', { name: 'Lode Trash' });
    const items = trash.getByLabel('Trashed file or folder');
    const folder = items.getByRole('option', { name: /^Zulu\/images ·/u });
    await items.selectOption(await folder.getAttribute('value'));
    await trash.getByRole('button', { name: 'Restore folder' }).click();
    await trash.getByText('Restored to Zulu/images.').waitFor();
    assert.equal(await read('Zulu/images/Child.md'), '# Child');
  }));

test('Files menu reveals notes and opens folders in the file manager and copies their absolute paths', { timeout: 60_000 }, () =>
  withProject(async ({ page }) => {
    await page.evaluate(() => {
      window.fileManagerCalls = [];
      window.copiedPaths = [];
      Object.defineProperty(navigator.clipboard, 'writeText', { value: async (path) => { window.copiedPaths.push(path); } });
      const invoke = window.__TAURI_INTERNALS__.invoke;
      window.__TAURI_INTERNALS__.invoke = async (command, args, options) => {
        if (command === 'show_project_in_file_manager') {
          window.fileManagerCalls.push(args);
          return;
        }
        return invoke(command, args, options);
      };
    });
    const root = 'C:/Vault changes fixture';
    const paths = ['00 Home.md', 'images'];
    for (const path of paths) {
      const row = page.locator(`#panel-files [data-tree-path="${path}"]`);
      await row.click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Show in file manager', exact: true }).click();
      await row.click({ button: 'right' });
      await page.getByRole('menuitem', { name: 'Copy absolute path', exact: true }).click();
    }
    await page.waitForFunction(() => window.fileManagerCalls.length === 2 && window.copiedPaths.length === 2);
    assert.deepEqual(await page.evaluate(() => window.fileManagerCalls), [
      { root, file: `${root}/00 Home.md`, isFolder: false },
      { root, file: `${root}/images`, isFolder: true },
    ]);
    assert.deepEqual(await page.evaluate(() => window.copiedPaths), paths.map((path) => `${root}/${path}`));
  }));

test('opens folder bookmarks and persists bookmark nesting and drag order', { timeout: 60_000 }, () =>
  withProject(async ({ page, openProject }) => {
    const folder = page.locator('#panel-files [data-tree-path="images"]');
    await folder.click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Bookmark folder', exact: true }).click();
    await page.locator('#panel-files [data-tree-path="Kept.md"]').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Bookmark file', exact: true }).click();
    const showBookmarks = () => page.getByRole('tab', { name: 'Bookmarks', exact: true }).click();
    await showBookmarks();
    const panel = page.locator('#panel-bookmarks');
    for (const name of ['Reference', 'Images']) {
      await panel.getByRole('button', { name: 'New group' }).click();
      await panel.getByRole('textbox', { name: 'Bookmark group name' }).fill(name);
      await panel.getByRole('button', { name: 'Save', exact: true }).click();
    }
    const summary = (name) => panel.locator('summary').filter({ hasText: new RegExp(`^\\s*${name}$`) });
    const grip = (name) => panel.locator('.bookmark-row').filter({ has: page.getByText(name, { exact: true }) }).locator('.bookmark-grip');
    await summary('Images').locator('.bookmark-grip').dragTo(summary('Reference'));
    await grip('images').dragTo(summary('Images'));
    const reference = panel.getByRole('list', { name: 'Reference', exact: true });
    const images = reference.getByRole('list', { name: 'Images', exact: true });
    await images.getByText('images', { exact: true }).waitFor();
    await grip('Kept').dragTo(images.locator('.bookmark-row'), { targetPosition: { x: 20, y: 5 } });
    assert.deepEqual(await images.locator('.bookmark-open strong').allTextContents(), ['Kept', 'images']);
    assert.equal(await panel.getByRole('combobox', { name: 'Move Reference', exact: true })
      .getByRole('option', { name: 'Reference / Images' }).count(), 0);
    await page.reload();
    await openProject();
    await showBookmarks();
    assert.deepEqual(await images.locator('.bookmark-open strong').allTextContents(), ['Kept', 'images']);
    await images.locator('.bookmark-open').filter({ has: page.getByText('images', { exact: true }) }).click();
    assert.equal(await folder.getAttribute('data-revealed'), '');
    assert.equal(await folder.getAttribute('aria-expanded'), 'true');

    await page.locator('#panel-files [data-tree-path="Kept.md"]').click();
    await page.keyboard.press('Control+Shift+P');
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('Show local graph');
    await page.getByRole('option').filter({ has: page.getByText('Show local graph', { exact: true }) }).click();
    await page.getByRole('button', { name: 'Bookmark local graph', exact: true }).click();
    const closeGraph = page.getByRole('button', { name: 'Close local graph', exact: true });
    await closeGraph.click();
    await page.locator('#panel-files [data-tree-path="Copy.md"]').click();
    await showBookmarks();
    await panel.locator('.bookmark-open').filter({ has: page.getByText('Local graph: Kept', { exact: true }) }).click();
    await closeGraph.waitFor();
    await page.getByRole('tab', { name: 'Kept', exact: true, selected: true }).waitFor();
  }));

test('creates notes and folders from the file tree and drags them between folders and the root', { timeout: 90_000 }, () =>
  withProject(async ({ page, read }) => {
    const tree = page.getByRole('navigation', { name: 'Project files' });
    const root = tree.getByRole('button', { name: 'Vault changes fixture', exact: true });
    const row = (path) => tree.locator(`[data-tree-path="${path}"]`);
    const folderLabel = (path) => row(path).locator('.tree-folder-label');
    const dragOver = async (source, target) => {
      const from = await source.boundingBox();
      const to = await target.boundingBox();
      await page.mouse.move(from.x + 12, from.y + from.height / 2);
      await page.mouse.down();
      await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 8 });
      assert.equal(await source.getAttribute('data-drag-source'), '');
      assert.equal(await target.getAttribute('data-drop-target'), '');
      const preview = page.locator('[data-lode-part="file-drag-preview"]');
      await preview.waitFor();
      assert.equal(await preview.innerText(), (await source.innerText()).trim());
      assert.equal(await preview.evaluate((node) => getComputedStyle(node).pointerEvents), 'none');
    };
    const create = async (source, kind, name, folder, position) => {
      await source.click({ button: 'right', position });
      await page.getByRole('menuitem', { name: `New ${kind}`, exact: true }).click();
      const dialog = page.getByRole('dialog', { name: `New ${kind}`, exact: true });
      await dialog.getByText(`Create in ${folder || 'the project root'}.`, { exact: true }).waitFor();
      await dialog.getByLabel(kind === 'note' ? 'File name' : 'Folder name').fill(name);
      await dialog.getByRole('button', { name: `Create ${kind}` }).click();
      await dialog.waitFor({ state: 'hidden' });
    };

    await create(root, 'folder', 'Projects', '');
    await create(row('Projects'), 'folder', 'Archive', 'Projects');
    await create(row('Projects'), 'note', 'Plan', 'Projects');
    await row('Projects/Plan.md').waitFor();
    assert.equal(await read('Projects/Plan.md'), '# Plan\n\n');

    await folderLabel('Projects').dragTo(row('Projects/Archive'));
    await row('Projects/Archive').waitFor();
    assert.equal(await read('Projects/Plan.md'), '# Plan\n\n');
    assert.equal(await page.getByRole('alert').count(), 0);

    await row('Projects/Archive').getByRole('button', { name: 'Collapse Archive', exact: true }).click();
    await row('Projects/Archive').getByRole('button', { name: 'Expand Archive', exact: true }).waitFor();
    await row('Copy.md').click();
    await row('Copy.md').dragTo(row('Projects/Archive'));
    const copy = row('Projects/Archive/Copy.md');
    await copy.waitFor();
    assert.equal(await copy.getAttribute('aria-current'), 'page');
    assert.equal(await read('Copy.md'), null);
    assert.match(await read('00 Home.md'), /\(Projects\/Archive\/Copy\.md\)/u);

    await dragOver(copy, root);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await page.locator('[data-lode-part="file-drag-preview"]').waitFor({ state: 'detached' });
    assert.equal(await read('Copy.md'), null);
    await dragOver(copy, root);
    await page.mouse.up();
    await row('Copy.md').waitFor();
    assert.equal(await read('Projects/Archive/Copy.md'), null);
    assert.match(await read('00 Home.md'), /\(Copy\.md\)/u);
    assert.equal(await page.getByRole('dialog').count(), 0);
    await row('Copy.md').dragTo(row('Projects/Archive'));
    await copy.waitFor();

    await folderLabel('Projects/Archive').dragTo(root);
    await row('Archive').waitFor();
    assert.equal(await read('Projects/Archive/Copy.md'), null);
    assert.match(await read('00 Home.md'), /\(Archive\/Copy\.md\)/u);

    await folderLabel('Projects').dragTo(row('Archive'));
    await row('Archive/Projects').waitFor();
    assert.equal(await read('Archive/Projects/Plan.md'), '# Plan\n\n');
    assert.equal(await read('Projects/Plan.md'), null);
    await tree.locator('[data-drop-target], [data-drag-source]').first().waitFor({ state: 'hidden' });

    const { height } = await tree.boundingBox();
    await create(tree, 'note', 'Copy', '', { x: 20, y: height - 10 });
    const original = await read('Archive/Copy.md');
    await row('Copy.md').dragTo(row('Archive'));
    await page.getByRole('alert').filter({ hasText: 'already exists in Archive' }).waitFor();
    assert.equal(await read('Archive/Copy.md'), original);
    assert.equal(await read('Copy.md'), '# Copy\n\n');
  }));

test('shows an inline rename immediately and preserves edits made during link planning', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    await page.locator('[data-tree-path="Copy.md"]').click();
    const editor = page.locator('[data-note-path="Copy.md"] .cm-editor');
    await editor.waitFor();
    await page.evaluate(() => {
      window.fixtureBeforeRead = (path) => {
        if (path.endsWith('/00 Home.md') && !window.finishRenameRead) {
          return new Promise((resolve) => { window.finishRenameRead = resolve; });
        }
      };
    });
    const rename = async (title) => {
      await page.locator('.cm-document-title .note-title-button').click();
      const input = page.getByRole('textbox', { name: 'Note title' });
      await input.fill(title);
      await input.press('Enter');
    };

    await rename('Renamed');
    await page.waitForFunction(() => typeof window.finishRenameRead === 'function');
    await editor.getByRole('button', { name: 'Rename note: Renamed' }).waitFor();
    await page.getByRole('tab', { name: 'Renamed', exact: true }).waitFor();
    assert.equal(await read('Renamed.md'), null);

    const body = editor.locator('.cm-content');
    await body.press('Control+End');
    await page.keyboard.insertText('\n\nEdited during rename. [[Copy]]');
    await body.getByText(/Edited during rename/u).waitFor();
    await page.evaluate(() => {
      delete window.fixtureBeforeRead;
      window.finishRenameRead();
    });
    await page.locator('[data-note-path="Renamed.md"] .cm-editor').waitFor();
    assert.equal(await read('Copy.md'), null);
    assert.match(await read('Renamed.md'), /Edited during rename\. \[\[Renamed\]\]/u);
    assert.match(await read('00 Home.md'), /\[\[Renamed#Details\]\]/u);

    const kept = await read('Kept.md');
    await rename('Kept');
    await page.getByText(/already exists/u).first().waitFor();
    await page.getByRole('button', { name: 'Rename note: Renamed' }).waitFor();
    assert.equal(await read('Kept.md'), kept);
  }));

test('preserves a destination created just before moving a note', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const original = await read('Copy.md');
    await page.evaluate(() => {
      window.fixtureBeforeRename = (_source, destination) => {
        if (!destination.endsWith('/images/Copy.md')) return;
        window.previousDestination = window.fixture.read('images/Copy.md');
        window.fixture.write('images/Copy.md', '# Outside edit');
      };
    });
    await page.locator('[data-tree-path="Copy.md"]').dragTo(page.locator('[data-tree-path="images"]'));
    await page.getByText(/A file or folder with that name already exists\./u).first().waitFor();
    assert.equal(await page.evaluate(() => window.previousDestination), null);
    assert.equal(await read('Copy.md'), original);
    assert.equal(await read('images/Copy.md'), '# Outside edit');
  }));

test('keeps the editor and workspace steady while dragging notes between folders', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const row = (path) => page.locator(`[data-tree-path="${path}"]`);
    const editor = page.locator('.cm-editor');
    await page.evaluate(() => {
      window.fixture.write('Copy.md', '# Details\n\n' + 'A paragraph to scroll past.\n\n'.repeat(120));
      window.fixtureBeforeRename = (from) => {
        if (from.endsWith('/Copy.md')) return new Promise((resolve) => { window.finishNoteMove = resolve; });
      };
    });
    await row('Copy.md').click();
    await page.locator('[data-note-path="Copy.md"] .cm-editor').waitFor();
    await editor.evaluate((element) => {
      window.originalEditor = element;
      const scroller = element.querySelector('.cm-scroller');
      scroller.scrollTop = 600;
      document.querySelector('[data-tree-path="Copy.md"]').addEventListener('pointerdown', () => {
        window.beforeMoveScrollTop = scroller.scrollTop;
      }, { once: true });
    });

    const split = page.getByRole('button', { name: 'Panes', exact: true });
    const undo = page.locator('.format-toolbar button[aria-label="Undo"]');
    const opacity = (control) => control.evaluate((element) => getComputedStyle(element).opacity);
    const splitOpacity = await opacity(split);
    const undoOpacity = await opacity(undo);
    await row('Copy.md').dragTo(row('images'));
    await page.waitForFunction(() => typeof window.finishNoteMove === 'function');
    assert.equal(await opacity(split), splitOpacity);
    assert.equal(await opacity(undo), undoOpacity);
    const scrollTop = await page.evaluate(() => window.beforeMoveScrollTop);
    assert.ok(scrollTop > 0);
    const editorScrollTop = () => editor.locator('.cm-scroller').evaluate((element) => element.scrollTop);
    assert.equal(await editorScrollTop(), scrollTop);
    await page.evaluate(() => window.finishNoteMove());
    await page.locator('[data-note-path="images/Copy.md"]').waitFor();
    assert.equal(await editor.evaluate((element) => element === window.originalEditor), true);
    assert.equal(await editorScrollTop(), scrollTop);
    assert.match(await read('00 Home.md'), /\(images\/Copy\.md\)/u);

    await row('00 Home.md').click();
    await page.locator('[data-note-path="00 Home.md"] .cm-editor').waitFor();
    await editor.evaluate((element) => { window.originalEditor = element; });
    await page.evaluate(() => { delete window.fixtureBeforeRename; });
    await row('images/Copy.md').dragTo(page.locator('button.tree-root[title="C:/Vault changes fixture"]'));
    await row('Copy.md').waitFor();
    assert.match(await read('00 Home.md'), /\(Copy\.md\)/u);
    assert.equal(await editor.evaluate((element) => element === window.originalEditor), true);

    await row('Copy.md').click();
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>Switch to Read');
    await page.getByRole('option', { name: /^Switch to Read/u }).click();
    const preview = page.locator('.reading-pane');
    await preview.getByRole('heading', { name: 'Details', exact: true }).waitFor();
    await preview.evaluate((element) => { window.originalPreview = element; element.scrollTop = 600; });
    await row('Copy.md').dragTo(row('images'));
    await page.locator('[data-note-path="images/Copy.md"]').waitFor();
    assert.equal(await preview.evaluate((element) => element === window.originalPreview && element.scrollTop === 600), true);
  }));

test('sorts folders independently and persists manual row order without changing files', { timeout: 60_000 }, () =>
  withProject(async ({ page, read, openProject }) => {
    await page.evaluate(() => {
      for (const folder of ['Journal', 'Reference']) {
        window.fixture.mkdir(folder);
        window.fixture.write(`${folder}/Copy.md`, '# Copy\n');
        window.fixture.write(`${folder}/Kept.md`, '# Kept\n');
      }
    });
    await page.reload();
    await openProject();
    const tree = page.getByRole('navigation', { name: 'Project files' });
    const row = (path) => tree.locator(`[data-tree-path="${path}"]`);
    const menuItem = (name, role = 'menuitem') => page.getByRole(role, { name, exact: true });
    const setSort = async (folder, sort) => {
      await row(folder).click({ button: 'right' });
      await menuItem('Sort this folder').click();
      await menuItem(sort, 'menuitemradio').click();
    };
    const expectOrder = async (folder, names) => {
      const rows = tree.locator(`[data-tree-path^="${folder}/"]`);
      await rows.first().and(row(`${folder}/${names[0]}.md`)).waitFor();
      assert.deepEqual(await rows.evaluateAll((items) => items.map((item) => item.dataset.treePath)),
        names.map((name) => `${folder}/${name}.md`));
    };
    for (const folder of ['Journal', 'Reference']) await row(folder).click();
    await setSort('Journal', 'Last edited (newest)');
    await setSort('Reference', 'Name A–Z');
    await expectOrder('Journal', ['Kept', 'Copy']);
    await page.getByRole('button', { name: 'Sort files and folders' }).click();
    await menuItem('Name Z–A', 'menuitemradio').click();
    await expectOrder('Reference', ['Copy', 'Kept']);
    await setSort('Reference', 'Use project sort');
    await expectOrder('Reference', ['Kept', 'Copy']);

    await setSort('Journal', 'Manual order');
    await expectOrder('Journal', ['Kept', 'Copy']);
    await row('Journal/Copy.md').dragTo(row('Journal/Kept.md'), { targetPosition: { x: 20, y: 3 } });
    await expectOrder('Journal', ['Copy', 'Kept']);
    await row('Journal/Kept.md').click({ button: 'right' });
    await menuItem('Move up in folder').click();
    await expectOrder('Journal', ['Kept', 'Copy']);
    assert.equal(await read('Journal/Kept.md'), '# Kept\n');
    assert.equal(await read('Journal/Copy.md'), '# Copy\n');

    await row('Journal').click({ button: 'right' });
    await menuItem('Rename folder').click();
    const rename = page.getByRole('dialog', { name: 'Rename folder' });
    await rename.getByLabel('Folder name').fill('Diary');
    await rename.getByRole('button', { name: 'Rename' }).click();
    await row('Diary').waitFor();
    await page.reload();
    await openProject();
    await row('Diary').click();
    await expectOrder('Diary', ['Kept', 'Copy']);
    await row('Diary').click({ button: 'right' });
    await menuItem('Sort this folder').click();
    assert.equal(await menuItem('Manual order', 'menuitemradio').getAttribute('aria-checked'), 'true');
  }));

test('sorts project files by last edit, creation date, and file type', { timeout: 60_000 }, () =>
  withProject(async ({ page }) => {
    const sort = page.getByRole('button', { name: 'Sort files and folders' });
    const sortMenu = page.getByRole('menu', { name: 'Sort files and folders' });
    const chooseSort = async (name) => {
      await sort.click();
      await sortMenu.getByRole('menuitemradio', { name, exact: true }).click();
    };
    const tree = page.getByRole('navigation', { name: 'Project files' });
    const rows = tree.locator(':scope > [data-tree-path]');
    const files = tree.locator(':scope > [data-file-kind]');
    const firstFile = async (path) => {
      await files.first().and(page.locator(`[data-tree-path="${path}"]`)).waitFor();
      assert.equal(await rows.first().getAttribute('data-tree-path'), 'images');
    };
    await sort.press('Enter');
    const activeSort = sortMenu.getByRole('menuitemradio', { name: 'Name A–Z', checked: true });
    await activeSort.waitFor();
    assert.equal(await activeSort.evaluate((item) => item === document.activeElement), true);
    await sortMenu.getByRole('menuitemradio', { name: 'Last edited (newest)', exact: true }).click();
    assert.equal(await sort.evaluate((button) => button === document.activeElement), true);
    await firstFile('Kept.md');
    await chooseSort('Last edited (oldest)');
    await firstFile('00 Home.md');
    await chooseSort('Date created (oldest)');
    await firstFile('Copy.md');
    await chooseSort('File type');
    await firstFile('Board.canvas');

    await rows.first().click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Hide folder', exact: true }).click();
    const resize = page.getByRole('separator', { name: 'Resize project sidebar' });
    await resize.press('Home');
    const header = page.getByRole('banner', { name: 'Workspace layout' });
    const tabs = header.getByRole('tablist', { name: 'Project sidebar views' });
    const toggle = header.getByRole('button', { name: 'Toggle project sidebar' });
    if (await page.evaluate(() => /Win/.test(navigator.platform))) {
      await header.getByRole('button', { name: 'Minimize window' }).waitFor();
      const noteToggle = header.getByRole('button', { name: 'Toggle note sidebar' });
      assert.equal(await noteToggle.evaluate((button) =>
        button.nextElementSibling?.querySelector('button')?.getAttribute('aria-label')), 'Minimize window');
    }
    const actions = page.getByRole('group', { name: 'Project sidebar actions' });
    const buttons = await actions.getByRole('button').evaluateAll((items) => items.map((item) => ({
      top: item.getBoundingClientRect().top,
      right: item.getBoundingClientRect().right,
      text: item.textContent.trim(),
      tooltip: item.title,
    })));
    assert.equal(buttons.length, 7);
    const tabsBounds = await tabs.boundingBox();
    const actionsBounds = await actions.boundingBox();
    assert.ok(buttons[0].top >= tabsBounds.y + tabsBounds.height);
    assert.ok(buttons.every(({ top, right, text, tooltip }) =>
      top === buttons[0].top && right <= actionsBounds.x + actionsBounds.width && !text && tooltip));

    const toggleBounds = await toggle.boundingBox();
    assert.ok(tabsBounds.x >= toggleBounds.x + toggleBounds.width);
    assert.ok(tabsBounds.x - toggleBounds.x - toggleBounds.width < 12);
    await toggle.click();
    const sidebar = page.getByRole('complementary', { name: 'Project sidebar' });
    await sidebar.waitFor({ state: 'detached' });
    await tabs.waitFor({ state: 'detached' });
    await header.getByRole('tablist', { name: 'Open files', exact: true }).waitFor();
    await toggle.click();
    await tabs.getByRole('tab', { name: 'Files', selected: true }).waitFor();
    const searchTab = tabs.getByRole('tab', { name: 'Search', exact: true });
    await searchTab.click();
    await sidebar.getByRole('textbox', { name: 'Search project', exact: true }).and(page.locator(':focus')).waitFor();
    await searchTab.press('End');
    await tabs.getByRole('tab', { name: 'Tags', selected: true }).and(page.locator(':focus')).waitFor();
    await tabs.getByRole('tab', { name: 'Files', exact: true }).click();
    await tree.getByRole('button', { name: 'Vault changes fixture', exact: true }).waitFor();

    await actions.getByRole('button', { name: 'Go to note', exact: true }).click();
    await page.getByPlaceholder('Search notes…', { exact: true }).waitFor();
  }));

test('opens the legacy sample as a local folder with its edits and settings', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const tree = page.getByRole('navigation', { name: 'Project files' });
    const row = (path) => tree.locator(`[data-tree-path="${path}"]`);
    const sort = page.getByRole('button', { name: 'Sort files and folders' });
    const sortMenu = page.getByRole('menu', { name: 'Sort files and folders' });
    await sort.click();
    await sortMenu.getByRole('menuitemradio', { name: 'File type', exact: true }).click();
    await row('Start here.md').dragTo(row('Archive'));
    await row('Archive/Start here.md').click({ button: 'right' });
    await page.getByRole('menuitem', { name: 'Bookmark file' }).click();

    const showWorkspaces = () => page.getByRole('button', { name: 'Workspaces', exact: true }).click();
    await showWorkspaces();
    await page.getByRole('textbox', { name: 'Workspace name' }).fill('My layout');
    await page.getByRole('button', { name: 'Save workspace' }).click();

    await page.evaluate(() => sessionStorage.setItem('fixture.installed', 'true'));
    await page.reload();
    await page.getByRole('tab', { name: 'Start here', exact: true, selected: true }).waitFor();
    await sort.click();
    await sortMenu.getByRole('menuitemradio', { name: 'File type', exact: true, checked: true }).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await row('Archive/Start here.md').getAttribute('aria-current'), 'page');
    assert.match(await read('Sample project/Archive/Start here.md'), /## Try the workspace/u);
    assert.match(await read('Sample project/Writing/Paste to Markdown.md'), /\[\[Start here\]\]/u);
    assert.equal(await read('images/copy.png'), 'same bytes');

    await showWorkspaces();
    await page.getByRole('button', { name: 'Delete workspace My layout' }).waitFor();
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await page.getByRole('tab', { name: 'Bookmarks', exact: true }).click();
    await page.getByRole('button', { name: 'Remove bookmark for Start here' }).waitFor();
  }, true));

test('Plugin renders shared syntax, restores to a renamed path, and resumes a job after reopening', { timeout: 60_000 }, () =>
  withProject(async ({ page, read, openProject }) => {
    await page.addInitScript(() => {
      window.pluginHook = async ({ kind, event }) => {
        if (kind === 'event' && event.type === 'job') window.resumedJob = event;
      };
    });
    await page.evaluate(() => {
      window.pluginHook = async (invocation, call) => {
        if (invocation.kind === 'event') return;
        if (invocation.kind === 'panel') return invocation.action ? { close: true, blocks: [] }
          : { blocks: [{ type: 'text', text: invocation.state }, { type: 'button', label: 'Finish fixture', action: 'finish' }] };
        const id = await call('files.trash', 'Copy.md');
        const restored = await call('files.restoreTo', id, 'images/Restored.md');
        const undone = await call('history.undo');
        const redone = await call('history.redo');
        window.restoreCheck = [restored, undone, redone];
        await call('jobs.schedule', 'refresh', { path: restored }, 5000);
        await call('workspace.openModal', 'form', restored);
      };
    });
    await page.locator('.cm-live-highlight').filter({ hasText: 'Portable term' }).waitFor();
    await page.getByRole('button', { name: 'Run fixture command', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Open fixture form' });
    await modal.getByText('images/Restored.md').waitFor();
    assert.deepEqual(await page.evaluate(() => window.restoreCheck),
      ['images/Restored.md', 'Restore images/Restored.md', 'Restore images/Restored.md']);
    assert.match(await read('images/Restored.md'), /Identical notes/u);
    await modal.getByRole('button', { name: 'Finish fixture' }).click();
    await modal.waitFor({ state: 'hidden' });
    await page.reload();
    await openProject();
    await page.waitForFunction(() => window.resumedJob?.data.path === 'images/Restored.md', undefined, { timeout: 12000 });
    assert.equal(await page.evaluate(() => window.resumedJob.attempt), 1);
  }, false, 'jobs'));

test('Trusted plugin saved mount handles reopen across restart and stop after revocation', { timeout: 60_000 }, () =>
  withProject(async ({ page, openProject }) => {
    await page.waitForFunction(() => Boolean(window.trustedFixture?.files.mounts));
    const initial = await page.evaluate(async () => {
      const mounts = window.trustedFixture.files.mounts;
      const grant = await mounts.request();
      const mount = await mounts.open(grant.id);
      return new TextDecoder().decode(await mount.read('Input.txt'));
    });
    assert.equal(initial, 'external bytes');
    await page.reload();
    await openProject();
    await page.waitForFunction(() => Boolean(window.trustedFixture?.files.mounts));
    const reopened = await page.evaluate(async () => {
      const mounts = window.trustedFixture.files.mounts;
      const [grant] = await mounts.list();
      window.savedFixtureMount = await mounts.open(grant.id);
      return new TextDecoder().decode(await window.savedFixtureMount.read('Input.txt'));
    });
    assert.equal(reopened, initial);

    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>Open community plugins');
    await page.getByRole('option', { name: /^Open community plugins/u }).click();
    await page.getByRole('button', { name: /^Installed/u }).click();
    await page.getByRole('list', { name: 'Community plugins' }).getByRole('button', { name: /Shortcut Fixture/ }).click();
    await page.getByText('Saved external folders', { exact: true }).click();
    await page.getByRole('button', { name: 'Revoke Trusted mount fixture' }).click();
    await page.getByText('No saved folders for this project.', { exact: true }).waitFor();
    assert.match(await page.evaluate(async () => {
      try { await window.savedFixtureMount.read('Input.txt'); }
      catch (error) { return String(error); }
      return '';
    }), /grant is unavailable/u);
  }, false, 'jobs', true));

test('Trusted plugin manages panes, opens native windows, and selects suggestions from scoped hotkeys', { timeout: 60_000 }, () =>
  withProject(async ({ page }) => {
    await page.waitForFunction(() => Boolean(window.trustedFixture?.dialogs));
    const state = await page.evaluate(async () => {
      const { workspace, windows } = window.trustedFixture;
      const second = await workspace.splitPane(0, 'horizontal', 0.4);
      const third = await workspace.splitPane(second, 'vertical');
      await workspace.openFile('Copy.md', second);
      await workspace.openFile('Kept.md', third);
      await workspace.moveTab('Copy.md', second, third);
      await workspace.setPaneView(third, 'read');
      const split = workspace.getPanes();
      window.fixtureWindowError = 'The destination window failed to open.';
      let failure;
      try { await windows.openFile('Copy.md', { moveFromPane: third }); }
      catch (error) { failure = String(error); }
      const afterFailure = workspace.getPanes();
      window.fixtureWindowError = null;
      await windows.openFile('Copy.md', { moveFromPane: third });
      await workspace.closePane(second);
      const merged = workspace.getPanes();
      await windows.openProject();
      await workspace.closeTab('Kept.md', 1);
      await workspace.focusPane(0);
      return { split, merged, failure, afterFailure, window: windows.current(), requests: window.fixtureWindowRequests,
        final: workspace.getPanes() };
    });
    assert.deepEqual(state.split.panes.map(({ tabs }) => tabs.map(({ path }) => path)), [['00 Home.md'], [], ['Kept.md', 'Copy.md']]);
    assert.equal(state.split.panes[2].view, 'read');
    assert.match(state.failure, /destination window failed/u);
    assert.deepEqual(state.afterFailure, state.split);
    assert.deepEqual(state.merged.panes.map(({ tabs }) => tabs.map(({ path }) => path)), [['00 Home.md'], ['Kept.md']]);
    assert.deepEqual(state.merged.tree, { direction: 'horizontal', ratio: 0.4, first: { pane: 0 }, second: { pane: 1 } });
    assert.deepEqual(state.window, { id: 'main', kind: 'main' });
    assert.deepEqual(state.requests, [
      { command: 'open_detached_note', request: { tab: { path: 'Copy.md', pinned: false }, vault: 'C:/Vault changes fixture', view: 'read' } },
      { command: 'open_project_window', request: { kind: 'project', vault: 'C:/Vault changes fixture' } },
    ]);
    assert.equal(state.final.focusedPane, 0);
    assert.deepEqual(state.final.panes[1].tabs, []);
    assert.equal(await page.locator('.document-pane').count(), 2);

    await page.evaluate(() => {
      const { hotkeys, dialogs } = window.trustedFixture;
      window.v8WorkspaceHits = 0;
      hotkeys.register({ key: 'Mod+Alt+j', scope: 'workspace', run: () => window.v8WorkspaceHits++ });
      window.removeFixtureHotkey = hotkeys.register({
        key: 'Mod+Alt+j', scope: 'editor',
        run: async () => {
          window.v8Choice = await dialogs.suggest({ title: 'Choose a fixture', initialQuery: 're',
            items: [{ id: 'first', label: 'Reference' }, { id: 'second', label: 'Review', keywords: ['pending'] }] });
        },
      });
      hotkeys.register({ key: 'Mod+k', scope: 'workspace', run: () => window.v8WorkspaceHits++ });
    });
    const editor = page.locator('.cm-content').first();
    await editor.focus();
    await page.keyboard.press('Control+Alt+j');
    const picker = page.getByRole('dialog', { name: 'Choose a fixture' });
    const search = picker.getByRole('combobox', { name: 'Search suggestions' });
    assert.equal(await search.inputValue(), 're');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => window.v8Choice === 'second');
    await editor.focus();
    await page.keyboard.press('Control+Alt+j');
    await search.fill('pending');
    assert.equal(await picker.getByRole('option').count(), 1);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.v8Choice === null);
    await page.evaluate(() => window.removeFixtureHotkey());
    await editor.focus();
    await page.keyboard.press('Control+Alt+j');
    assert.equal(await picker.count(), 0);
    const treeRow = page.locator('[data-tree-path="Copy.md"]');
    await treeRow.focus();
    await page.keyboard.press('Control+Alt+j');
    assert.equal(await page.evaluate(() => window.v8WorkspaceHits), 1);
    await page.keyboard.press('Control+k');
    const paletteSearch = page.getByRole('combobox', { name: 'Search the command palette' });
    await paletteSearch.fill('>Open keyboard shortcuts');
    assert.equal(await page.evaluate(() => window.v8WorkspaceHits), 1);
    await page.getByRole('option', { name: /^Open keyboard shortcuts/u }).click();
    const keyboard = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
    await keyboard.getByRole('searchbox', { name: 'Search keyboard shortcuts' }).fill('Ctrl+Alt+J');
    const contextual = keyboard.getByRole('list', { name: 'Contextual shortcuts' });
    await contextual.getByText('Workspace', { exact: true }).waitFor();
    assert.equal(await contextual.getByText('Markdown editor', { exact: true }).count(), 0);
  }, false, 'panes', true));

test('Trusted plugin contributes file tree badges and file drag targets', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    await page.waitForFunction(() => Boolean(window.trustedFixture?.fileTree));
    await page.evaluate(() => {
      const { fileTree, hotkeys } = window.trustedFixture;
      window.v8FileTreeHits = 0;
      hotkeys.register({ key: 'Mod+Alt+j', scope: 'file-tree', run: () => window.v8FileTreeHits++ });
      const badge = fileTree.registerBadge('Kept.md', { text: 'Review', tooltip: 'Needs review', tone: 'accent' });
      const target = fileTree.registerDropTarget({
        path: 'Kept.md', label: 'Queue review', accepts: ({ path }) => path === 'Copy.md',
        onDrop: (event) => { window.v8Drop = event; },
      });
      window.removeTreeFixture = () => { badge(); target(); };
    });
    const source = page.locator('[data-tree-path="Copy.md"]');
    const target = page.locator('[data-tree-path="Kept.md"]');
    await target.getByText('Review', { exact: true }).waitFor();
    assert.equal(await target.getByTitle('Needs review').count(), 1);
    await target.focus();
    await page.keyboard.press('Control+Alt+j');
    assert.equal(await page.evaluate(() => window.v8FileTreeHits), 1);

    await page.locator('[data-tree-path="00 Home.md"]').dragTo(target);
    assert.equal(await page.evaluate(() => window.v8Drop), undefined);
    await source.dragTo(target);
    await page.waitForFunction(() => Boolean(window.v8Drop));
    assert.deepEqual(await page.evaluate(() => window.v8Drop), {
      source: { path: 'Copy.md', kind: 'note' }, target: { path: 'Kept.md', kind: 'note' },
    });
    assert.ok(await read('Copy.md'));
    assert.ok(await read('Kept.md'));
    await page.evaluate(() => window.removeTreeFixture());
    await target.getByText('Review', { exact: true }).waitFor({ state: 'detached' });
    await page.evaluate(() => { window.v8Drop = null; });
    await source.dragTo(target);
    assert.equal(await page.evaluate(() => window.v8Drop), null);
  }, false, 'panes', true));
