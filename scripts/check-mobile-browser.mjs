import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { chromium, devices } from 'playwright-core';
import { createServer, preview } from 'vite';

async function withMobile(check, syncEnabled = false, pluginEnabled = false, officialBundle = null, captureRequests = [], sharedCaptures = null) {
  const outDir = process.env.LODE_TEST_MOBILE_DIST;
  const server = outDir ? await preview({ build: { outDir }, preview: { port: 0 } })
    : await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch({
      ...(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' }),
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    });
    const page = await browser.newPage(devices[sharedCaptures === null ? 'Pixel 7' : 'iPhone 13']);
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const sessionOnly = process.env.LODE_TEST_VISUAL_WORKSPACE_SESSION_ONLY === '1';
    await page.addInitScript(({ syncEnabled, pluginEnabled, officialBundle, captureRequests, sharedCaptures, sessionOnly }) => {
      const dataViews = pluginEnabled === 'bases';
      const platformFixture = pluginEnabled === 'platform';
      const vaultFixture = pluginEnabled === 'vault';
      const markdownFixture = pluginEnabled === 'markdown';
      const trustedFixture = dataViews || platformFixture || markdownFixture || pluginEnabled === 'blocks';
      const projects = new Set(JSON.parse(sessionStorage.getItem('projects') ?? '[]'));
      const files = new Map(JSON.parse(sessionStorage.getItem('files') ?? '[]'));
      const fixtureProject = '/private/Projects/Portable plugin';
      const fixturePlugin = {
        manifest: {
          id: 'fixture.portable', name: 'Portable fixture', version: '1.0.0', apiVersion: 15, platforms: ['desktop', 'mobile'],
          permissions: ['vault:read', 'attachments:read', 'editor:extensions'],
          markdownSyntax: [{ id: 'term', style: 'highlight' }],
          panels: [{ id: 'reader', title: 'Portable attachment viewer' }],
          fileViews: [{ extension: 'log', panel: 'reader' }],
        },
        sha256: 'd'.repeat(64), repository: null, catalog: null, previousVersion: null, blocked: false, settings: {},
      };
      const officialPlugin = officialBundle && {
        manifest: officialBundle.manifest, sha256: officialBundle.sha256, official: true,
        repository: 'lode-notes/official-plugins', catalog: 'lode-notes/official-plugins', blocked: false, settings: {},
      };
      if (officialPlugin) {
        localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify([{
          project: '/private/Projects/Imported notes', id: officialPlugin.manifest.id, fingerprint: officialPlugin.sha256,
          permissions: officialPlugin.manifest.permissions,
        }]));
      }
      const blockSource = [
        ':::: fixture.portable/card wrapper', '**Outer content**', '::: fixture.portable/query', 'Literal *text*', ':::', '::::',
      ].join('\n');
      if (trustedFixture) {
        fixturePlugin.manifest.permissions.push('app:trusted');
        fixturePlugin.manifest.markdownBlocks = [{ id: 'card', body: 'markdown' }, { id: 'query', body: 'literal' }];
      }
      if (platformFixture) fixturePlugin.manifest.permissions.push('folders:external', 'secrets:device');
      if (markdownFixture) {
        fixturePlugin.manifest.markdownSyntax[0].body = 'markdown';
      }
      if (vaultFixture) {
        fixturePlugin.manifest.commands = [{ id: 'inspect', title: 'Inspect project link' }];
      }
      if (pluginEnabled) {
        projects.add('Portable plugin');
        const base = dataViews ? [
          '~~~base', 'filters: file.name == "Home"', 'formulas:', '  value: \'plugin["fixture.portable/double"](21)\'',
          'views:', '  - type: fixture.portable:count', '    name: Mobile result', '    order: [formula.value]', '~~~',
        ].join('\n') : '';
        files.set(fixtureProject + '/Home.md', '# Home\n\n:fixture.portable/term[Portable syntax]'
          + (trustedFixture ? `\n\n${blockSource}\n\nAfter the card.` : '') + '\n\n' + base);
        if (vaultFixture) files.set(fixtureProject + '/Home.md', '# Home\n\n![[Sample.log]]');
        if (pluginEnabled === 'editor-tools') {
          files.set(fixtureProject + '/Home.md', '# Home\n\n- Check @next Friday\n  - Nested detail\n- Sibling\n- [ ] Task\n\n1. Summary\n\n   Extra paragraph\n\n[[folder:Plans|Browse plans]]');
          files.set(fixtureProject + '/Plans/Trip.md', '# Trip');
        }
        if (markdownFixture) {
          files.set(fixtureProject + '/Home.md', '# Home\n\n![[Child]]');
          files.set(fixtureProject + '/Child.md', '![[Grandchild]]');
          files.set(fixtureProject + '/Grandchild.md', ':fixture.portable/term[**Portable syntax**]');
        }
        files.set(fixtureProject + '/Sample.log', 'Fixture log');
        localStorage.setItem('lode.guided-tour.v1', 'seen');
        localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify([{
          project: fixtureProject, id: fixturePlugin.manifest.id, fingerprint: fixturePlugin.sha256,
          permissions: fixturePlugin.manifest.permissions.filter((permission) => !['app:trusted', 'folders:external', 'secrets:device'].includes(permission)),
        }]));
      }
      const syncProject = 'c50ccc91-b310-4ed4-916e-6f60cce596b8';
      let remoteNote = {
        item: 'remote', path: 'Notes/Cloud.md', operation: 'base', state: 'synced',
        text: '# Read offline\r\n\nCached on mobile.\r\n\r\nKeep this paragraph.\n',
      };
      let remoteDeleted = false;
      let edit = JSON.parse(sessionStorage.getItem('sync-edit') ?? 'null');
      const captures = JSON.parse(sessionStorage.getItem('sync-captures') ?? '[]');
      const syncNotes = () => {
        const note = JSON.parse(sessionStorage.getItem('sync-project-settings') ?? 'null');
        const notes = edit?.state === 'queued' ? [edit, ...captures]
          : [...(remoteDeleted ? [] : [remoteNote]), ...captures, ...(edit ? [edit] : [])];
        return note ? [...notes, note] : notes;
      };
      if (syncEnabled) {
        Object.defineProperty(navigator, 'onLine', { get: () => sessionStorage.getItem('sync-offline') !== 'true' });
        localStorage.setItem('lode.guided-tour.v1', 'seen');
      }
      const handles = new Map();
      let pluginSecret = null;
      let vaultReply;
      const encoder = new TextEncoder();
      let handle = 0;
      const record = (path) => ({ size: encoder.encode(files.get(path) ?? '').length, isFile: files.has(path), isDirectory: !files.has(path), isSymlink: false, mtime: null });
      const save = () => sessionStorage.setItem('files', JSON.stringify([...files]));
      const callbacks = new Map();
      let captureListener;
      window.launchCaptureShortcut = (request) => {
        captureRequests.push(request);
        callbacks.get(captureListener)({ event: 'quick-capture-requested', id: captureListener });
      };
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: (callback) => {
        const id = callbacks.size + 1;
        callbacks.set(id, callback);
        return id;
      }, invoke: async (command, args = {}) => {
        const { action, path, paths, rid, data, oldPath, newPath, source, destination, options, len } = args;
        switch (command) {
          case 'plugin:event|listen':
            if (args.event === 'quick-capture-requested') captureListener = args.handler;
            return args.handler;
          case 'take_capture_request': return captureRequests.splice(0);
          case 'shared_captures': {
            const pending = JSON.parse(sessionStorage.getItem('ios-shares') ?? JSON.stringify(sharedCaptures));
            if (args.file) {
              const [id, index] = args.file;
              const name = pending.find((draft) => draft.id === id)?.files?.[index];
              if (!name || index === 1 && sessionStorage.getItem('fail-shared-file')) throw new Error('Shared file is unavailable');
              const bytes = encoder.encode(name);
              return index === 0 ? bytes.buffer : Array.from(bytes);
            }
            if (!args.received) return pending.filter(({ files, id }) => !files?.length || !args.known?.includes(id));
            sessionStorage.setItem('ios-shares', JSON.stringify(pending.filter(({ id }) => !args.received.includes(id))));
            return [];
          }
          case 'open_sample_project': {
            const name = 'Sample project';
            const root = `/private/Projects/${name}`;
            const created = !projects.has(name);
            if (created) {
              projects.add(name);
              sessionStorage.setItem('projects', JSON.stringify([...projects]));
              for (const entry of args.entries) if (entry.kind === 'note') files.set(`${root}/${entry.path}`, entry.markdown);
              save();
            }
            return { root, created };
          }
          case 'mobile_projects': {
            if (action.type === 'list') return [...projects];
            if (action.type === 'close_zip_preview') return null;
            if (action.type === 'preview_zip') return { paths: ['Imported.md', 'Private.md'] };
            const root = `/private/Projects/${action.name}`;
            if (action.type === 'export') return `Saved ${action.name}.zip.`;
            if (action.type === 'create' || action.type === 'restore_zip') {
              projects.add(action.name);
              sessionStorage.setItem('projects', JSON.stringify([...projects]));
              if (action.type === 'restore_zip') {
                files.set(`${root}/Imported.md`, '# Imported\n\nPortable Markdown.');
                files.set(`${root}/Private.md`, '---\npublish: false\n---\n\nPrivate site content.');
                if (['lode-tools.advanced-tables', 'fixture.tables'].includes(officialPlugin?.manifest.id)) {
                  files.set(`${root}/Imported.md`, '# Imported\n\n| City | Region | Code | Status |\n|---|---|---|---|\n| Rome | East | 10 | Ready |\n| Paris | West | 2 | Waiting |\n\nEnd');
                }
                if (officialPlugin?.manifest.id === 'lode-tools.visual-workspace') {
                  files.set(`${root}/Imported.md`, '---\nstatus: Ready\n---\n\n# Imported\n\n'
                    + (sessionOnly ? '[[Private]]' : '![[Map.canvas]]'));
                  files.set(`${root}/Map.canvas`, JSON.stringify({ nodes: [
                    { id: 'intro', type: 'text', x: 0, y: 0, width: 250, height: 120, text: '# Mobile map' },
                    { id: 'note', type: 'file', x: 0, y: 150, width: 250, height: 170, file: 'Imported.md', subpath: '#Imported' },
                  ] }));
                }
                save();
              }
            }
            if (!projects.has(action.name)) throw new Error('Missing project.');
            return root;
          }
          case 'community_settings': return { enabled: pluginEnabled, safeMode: false, officialRepository: 'lode-notes/official-plugins' };
          case 'community_plugins': return pluginEnabled ? [fixturePlugin] : officialPlugin ? [officialPlugin] : [];
          case 'community_catalog': return { plugins: [], stale: false };
          case 'community_activate_webview':
            if (officialBundle && args.id === officialPlugin.manifest.id) {
              const load = new Function('lodeCodeMirror', officialBundle.webview + '\nreturn LodeWebviewPlugin;');
              window.dispatchEvent(new CustomEvent('lode:trusted-plugin:' + args.token, { detail: load }));
              return;
            }
            window.pluginActivation = args;
            window.dispatchEvent(new CustomEvent(`lode:trusted-plugin:${args.token}`, { detail: () => ({
              activate(api) {
                const { EditorView } = api.codeMirror.view;
                window.pluginPlatform = {
                  platform: api.platform,
                  sharedWorkspace: typeof api.workspace?.getPanes === 'function',
                  desktopApi: 'windows' in api || typeof api.workspace?.splitPane === 'function',
                };
                if (platformFixture) window.pluginPlatformApi = api;
                api.codeMirror.register(EditorView.editorAttributes.of({ 'data-mobile-extension': 'active' }));
                api.markdown.registerSerializer('card', ({ html, closed, argument }) =>
                  `<section data-fixture-card="${closed && argument === 'wrapper'}">${html}<script>window.badMarkup = true</script></section>`);
                api.markdown.registerSerializer('query', () => { throw new Error('Use the literal fallback'); });
                if (markdownFixture) {
                  api.markdown.registerInlineSerializer('term', ({ html }) => `<span class="portable-inline">${html}</span>`);
                  api.markdown.registerRenderHook('reading', (root, { scope, path, depth, signal }) => {
                    if (scope !== 'embed') return;
                    root.dataset.portableDepth = String(depth);
                    return () => {
                      if (signal.aborted) (window.portableCleanup ??= []).push(path);
                      delete root.dataset.portableDepth;
                    };
                  });
                }
                if (dataViews) {
                  api.bases.registerFormula('double', ([value]) => value * 2);
                  api.bases.registerView('count', {
                    title: 'Mobile result',
                    mount(element, { subscribe }) {
                      return subscribe((result) => {
                        element.textContent = result ? `Mobile result ${result.readRows()[0]?.values[0]}` : '';
                      });
                    },
                  });
                }
              },
            }) }));
            return;
          case 'community_platform':
            switch (action.type) {
              case 'folder-request': return { id: 'test-folder', name: 'External samples' };
              case 'folder-entries': return { entries: [{ name: 'Reading.md', kind: 'file' }] };
              case 'folder-read': return { data: btoa('External sample') };
              case 'secret-get': return pluginSecret;
              case 'secret-set': pluginSecret = action.value; return null;
              case 'secret-remove': pluginSecret = null; return null;
              case 'folder-close': case 'stop': return null;
              default: throw new Error(`Unexpected platform call ${action.type}`);
            }
          case 'community_run':
            if (vaultFixture && args.invocation.command === 'inspect') {
              await args.requests.onmessage({ run: 1, call: 1, operation: 'notes.metadata', args: ['Home.md'], permissions: ['vault:read'] });
              if (!vaultReply?.ok) throw new Error(vaultReply?.value ?? 'Missing fixture reply');
              window.vaultMetadata = vaultReply.value;
            }
            if (args.invocation.kind === 'panel' && args.invocation.panel === 'reader') {
              return { blocks: [{ type: 'text', text: 'Portable attachment panel' }] };
            }
            return null;
          case 'community_reply': vaultReply = args; return;
          case 'mobile_print_document': window.printRequest = args; return;
          case 'mobile_export': window.siteRequest = source; return 'Saved lode-site.zip.';
          case 'plugin:path|join': return paths.join('/');
          case 'plugin:fs|read_dir': return [...files.keys(), ...(pluginEnabled === 'editor-tools' ? [fixtureProject + '/Plans'] : [])].filter((file) => file.startsWith(path + '/') && !file.slice(path.length + 1).includes('/'))
            .map((file) => ({ name: file.slice(path.length + 1), ...record(file) }));
          case 'plugin:fs|stat': case 'plugin:fs|lstat': return record(path);
          case 'plugin:fs|exists': return files.has(path);
          case 'plugin:fs|read_file': return [...encoder.encode(files.get(path))];
          case 'plugin:fs|open':
            handles.set(++handle, { path, offset: 0 });
            if (options?.write) files.set(path, '');
            return handle;
          case 'plugin:fs|fstat': return record(handles.get(rid).path);
          case 'plugin:fs|read': {
            const file = handles.get(rid);
            const chunk = encoder.encode(files.get(file.path)).slice(file.offset, file.offset + len);
            file.offset += chunk.length;
            const response = new Uint8Array(chunk.length + 8);
            response.set(chunk);
            new DataView(response.buffer).setBigUint64(chunk.length, BigInt(chunk.length));
            return response;
          }
          case 'plugin:fs|write': {
            const file = handles.get(rid);
            files.set(file.path, (files.get(file.path) ?? '') + new TextDecoder().decode(Uint8Array.from(data)));
            save();
            return data.length;
          }
          case 'plugin:fs|mkdir': return;
          case 'save_project_text': {
            const current = files.get(path);
            if (current !== args.previous) return current;
            files.set(path, args.markdown);
            save();
            return null;
          }
          case 'move_project_file':
            if (!files.has(source)) throw new Error('Fixture file is missing');
            if (files.has(destination)) throw new Error('A file or folder with that name already exists.');
            files.set(destination, files.get(source));
            files.delete(source);
            save(); return;
          case 'plugin:fs|rename': files.set(newPath, files.get(oldPath)); files.delete(oldPath); save(); return;
          case 'plugin:fs|remove': files.delete(path); save(); return;
          case 'plugin:resources|close': handles.delete(rid); return;
          case 'lode_sync_beta_available': return syncEnabled;
          case 'lode_sync_realtime': {
            const id = Number(args.onChange.toJSON().slice('__CHANNEL__:'.length));
            if (args.projects.includes(syncProject)) {
              window.wakeFromPeer = () => callbacks.get(id)({ index: 0, message: null });
            } else {
              delete window.wakeFromPeer;
            }
            return;
          }
          case 'lode_sync_account':
            if (action.type === 'verify_code') sessionStorage.setItem('sync-email', action.email);
            if (action.type === 'sign_out') sessionStorage.removeItem('sync-email');
            return { signedIn: sessionStorage.getItem('sync-email') !== null, email: sessionStorage.getItem('sync-email'), usage: null };
          case 'lode_sync_mobile':
            switch (action.type) {
              case 'local_projects': return sessionStorage.getItem('sync-email') && sessionStorage.getItem('sync-unlocked')
                ? [{ id: syncProject, name: sessionStorage.getItem('sync-project-name') }] : [];
              case 'local_changes':
                return [{
                  id: syncProject, name: sessionStorage.getItem('sync-project-name'),
                  changes: syncNotes().filter(({ state }) => state === 'queued' || state === 'conflict').length
                    + Number(sessionStorage.getItem('sync-attachment-draft') !== null),
                }];
              case 'cloud_projects': return [syncProject];
              case 'unlock':
                sessionStorage.setItem('sync-unlocked', 'true');
                sessionStorage.setItem('sync-project-name', action.name);
                return;
              case 'notes': return syncNotes().map(({ item, path, state, conflictSource }) => ({ item, path, state, conflictSource }));
              case 'verify_sync':
                if (action.project !== syncProject) throw new Error('Expected verification of the selected project.');
                return { checked: 12, fetched: 1, localOnly: 2 };
              case 'queued_edits': {
                const draft = JSON.parse(sessionStorage.getItem('sync-attachment-draft'));
                return [...syncNotes().filter(({ state }) => state !== 'synced').map(({ path }) => path),
                  ...(draft ? [`Attachments/fixture/${draft.name}`] : [])];
              }
              case 'folders': return ['Empty synced folder'];
              case 'export_project':
                sessionStorage.setItem('sync-device-export', JSON.stringify(action));
                return {
                  saved: 'Saved device notes.zip.', attachmentWarnings: [],
                  unavailableAttachments: sessionStorage.getItem('sync-offline-attachment') ? [] : ['Notes/Reference.txt'],
                };
              case 'export_cloud_project':
                sessionStorage.setItem('sync-project-download', JSON.stringify(action));
                if (!navigator.onLine) throw new Error('Connect to Lode Sync to download the cloud copy.');
                return 'Saved Field Notes.zip.';
              case 'list_project_backups': return [
                { id: 'current-backup', createdAt: '2026-01-03T12:00:00Z', notes: 3, attachments: 0, folders: 2 },
                { id: 'older-backup', createdAt: '2026-01-02T12:00:00Z', notes: 1, attachments: 1, folders: 0 },
              ];
              case 'open_project_backup': {
                sessionStorage.setItem('sync-project-recovery', JSON.stringify(action));
                const root = `/private/Projects/${action.name}`;
                projects.add(action.name);
                files.set(`${root}/Recovered.md`, '# Recovered cloud note');
                save();
                return root;
              }
              case 'attachments': {
                const files = [{
                  item: 'attachment', path: 'Notes/Reference.txt', bytes: 14, revision: '1',
                  availableOffline: sessionStorage.getItem('sync-offline-attachment') === 'true',
                }];
                const added = sessionStorage.getItem('sync-attachment-sent');
                if (added) files.push({ item: 'added', path: `Attachments/fixture/${added}`, bytes: 11, revision: '1', availableOffline: false });
                const draft = JSON.parse(sessionStorage.getItem('sync-attachment-draft'));
                return { files, upload: draft ? { path: `Attachments/fixture/${draft.name}`, renamePath: null } : null };
              }
              case 'attachment_progress':
                return JSON.parse(sessionStorage.getItem('sync-attachment-progress'));
              case 'download_attachment':
                if (action.offline && !sessionStorage.getItem('sync-offline-attachment')) {
                  throw 'This attachment needs internet. Connect to download it.';
                }
                if (action.keepOffline) {
                  sessionStorage.setItem('offline-downloads', String(Number(sessionStorage.getItem('offline-downloads')) + 1));
                  sessionStorage.setItem('sync-offline-attachment', 'true');
                  return null;
                }
                return { path: 'Notes/Reference.txt', base64: btoa('Reference text') };
              case 'remove_offline_attachment': sessionStorage.removeItem('sync-offline-attachment'); return null;
              case 'queue_attachment':
                sessionStorage.setItem('sync-attachment-draft', JSON.stringify(action));
                return `Attachments/fixture/${action.name}`;
              case 'read': return syncNotes().find(({ item, state }) => item === action.item && (state === 'conflict') === action.conflict) ?? null;
              case 'note_history': return { before: null, versions: [
                { revision: '2', recordedAt: '2026-01-02T12:00:00Z', path: 'Notes/Cloud.md', deleted: false },
                { revision: '1', recordedAt: '2026-01-01T12:00:00Z', path: 'Notes/Cloud.md', deleted: false },
              ] };
              case 'compare_note_history': return { before: 'Original phone example.', after: 'Cached on mobile.' };
              case 'conflict_source':
                if (edit?.state !== 'conflict' || edit.item !== action.item || edit.operation !== action.operation) {
                  throw new Error('The comparison did not request the opened conflict.');
                }
                return remoteDeleted ? { state: 'deleted' } : { state: 'downloaded', note: remoteNote };
              case 'note_conflicts':
                return edit?.state === 'conflict' && action.item === remoteNote.item && !remoteDeleted
                  ? { original: remoteNote, copies: [edit], revision: remoteNote.operation }
                  : null;
              case 'resolve_conflicts':
                if (action.item !== remoteNote.item || edit?.state !== 'conflict') throw new Error('No matching conflict.');
                if (sessionStorage.getItem('sync-review-stale')) {
                  sessionStorage.removeItem('sync-review-stale');
                  remoteNote = { ...remoteNote, operation: 'new-desktop-edit', text: 'A newer desktop edit.' };
                }
                if (action.revision !== remoteNote.operation) return false;
                if (!action.keepBoth) throw new Error('The test expects both versions to be kept.');
                captures.push({ ...edit, conflictSource: undefined, state: 'queued' });
                edit = null;
                sessionStorage.removeItem('sync-edit');
                sessionStorage.setItem('sync-captures', JSON.stringify(captures));
                return true;
              case 'save': {
                const previous = syncNotes().find(note => note.item === action.item && note.operation === action.operation);
                if (!previous || previous.path !== action.path) throw new Error('The editor did not send the opened version.');
                if (action.path === '.lode') {
                  if (sessionStorage.getItem('race-project-settings')) {
                    captures.push({
                      item: 'settings-recovery', path: 'Lode project settings (Recovered).md',
                      operation: 'recovery', state: 'queued', text: action.text,
                    });
                    return true;
                  }
                  sessionStorage.setItem('sync-project-settings', JSON.stringify({
                    ...previous, operation: 'settings-edit', state: 'queued', text: action.text,
                  }));
                  return false;
                }
                if (captures.includes(previous)) {
                  Object.assign(previous, { operation: 'edit', state: 'queued', text: action.text });
                  sessionStorage.setItem('sync-captures', JSON.stringify(captures));
                  return false;
                }
                edit = { ...previous, operation: 'edit', state: 'queued', text: action.text };
                sessionStorage.setItem('sync-edit', JSON.stringify(edit));
                return false;
              }
              case 'create_note':
                captures.push({ item: action.item, path: action.path, text: action.text, operation: action.item, state: 'queued' });
                sessionStorage.setItem('sync-captures', JSON.stringify(captures));
                return;
              case 'rename_note':
                captures.find(({ item }) => item === action.item).path = action.path;
                sessionStorage.setItem('sync-captures', JSON.stringify(captures));
                return;
              case 'batch_notes': {
                const moves = [];
                for (const change of action.changes) {
                  const note = captures.find(({ item }) => item === change.item);
                  if (!note || note.path !== change.path || note.text !== change.previous) {
                    throw new Error('The workspace did not target the selected synced note.');
                  }
                  if (change.destination === null) captures.splice(captures.indexOf(note), 1);
                  else {
                    if (change.destination !== note.path) moves.push([note.path, change.destination]);
                    Object.assign(note, { path: change.destination, text: change.markdown });
                  }
                }
                sessionStorage.setItem('sync-captures', JSON.stringify(captures));
                return { title: action.title, moves };
              }
              case 'delete_note':
                captures.splice(captures.findIndex(({ item }) => item === action.item), 1);
                sessionStorage.setItem('sync-captures', JSON.stringify(captures));
                return;
              case 'recover':
              case 'capture': {
                const item = `capture-${captures.length + 1}`;
                const text = action.type === 'recover' ? edit.text : action.text;
                captures.push({ item, path: `Inbox/${item}.md`, operation: item, text, state: 'queued' });
                sessionStorage.setItem('sync-captures', JSON.stringify(captures));
                if (action.type === 'recover') { edit = null; sessionStorage.removeItem('sync-edit'); }
                return item;
              }
               case 'tick': {
                 if (!navigator.onLine) throw new Error('Attempted an offline tick.');
                 const realtimeTest = sessionStorage.getItem('sync-realtime-test') === 'true';
                 if (realtimeTest) sessionStorage.setItem('sync-ticks', String(Number(sessionStorage.getItem('sync-ticks')) + 1));
                const upload = sessionStorage.getItem('sync-attachment-draft');
                if (upload) {
                  sessionStorage.setItem('sync-attachment-sent', JSON.parse(upload).name);
                  sessionStorage.removeItem('sync-attachment-draft');
                }
                 const deleted = !remoteDeleted && sessionStorage.getItem('sync-delete-remote') === 'true';
                 remoteDeleted ||= deleted;
                 const changed = Boolean(upload) || deleted || edit?.state === 'queued' || captures.some(({ state }) => state === 'queued');
                 if (edit?.state === 'queued') {
                   remoteNote = { ...remoteNote, operation: 'desktop-edit', text: 'Competing desktop edit.' };
                   edit = { ...edit, item: 'recovered', path: 'Notes/Cloud (Recovered).md', state: 'conflict', conflictSource: remoteNote.item };
                   sessionStorage.setItem('sync-edit', JSON.stringify(edit));
                }
                for (const capture of captures) capture.state = 'synced';
                sessionStorage.setItem('sync-captures', JSON.stringify(captures));
                  return { changed, recovered: false, more: false, issue: null,
                   ...(realtimeTest ? { realtimeProjects: [syncProject] } : {}) };
              }
            }
            throw new Error(`Unexpected mobile Sync action: ${action.type}`);
          default: throw new Error(`Unexpected native command: ${command}`);
        }
      } };
    }, { syncEnabled, pluginEnabled, officialBundle, captureRequests, sharedCaptures, sessionOnly });
    await page.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded', timeout: 60_000 });
    const tools = page.getByRole('navigation', { name: 'Workspace tools' });
    try {
      await check(page, tools);
    } catch (error) {
      if (errors.length) throw new AggregateError([error, ...errors], `Mobile page errors: ${errors.join('; ')}`);
      throw error;
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
}

test('mobile opens an external file read-only and imports only on request', { timeout: 60_000 }, () =>
  withMobile(async (page, tools) => {
    await page.getByRole('button', { name: 'Skip tour' }).tap();
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    const projects = page.getByRole('dialog', { name: 'Projects on this device' });
    await projects.getByLabel('New project name').fill('Fieldnotes');
    await projects.getByRole('button', { name: 'Create project' }).tap();
    await projects.waitFor({ state: 'hidden' });

    async function chooseFile(trigger, files) {
      const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 10_000 }), trigger.tap()]);
      await chooser.setFiles(files);
    }

    const openFile = tools.getByRole('button', { name: 'Open file', exact: true });
    const viewer = page.getByRole('dialog', { name: 'Résumé.md' });
    const note = '# Outside the project\r\n\r\nA **read-only** preview.\r\n';
    const storedNote = () => page.evaluate(() => new Map(JSON.parse(sessionStorage.getItem('files') ?? '[]'))
      .get('/private/Projects/Fieldnotes/Résumé.md'));

    await chooseFile(openFile, []);
    assert.equal(await page.locator('.loose-file-viewer[open]').count(), 0);
    await chooseFile(openFile, { name: 'Résumé.md', mimeType: 'application/octet-stream', buffer: Buffer.from(note) });
    await viewer.getByRole('heading', { name: 'Outside the project', exact: true }).waitFor();
    await viewer.getByText('Read-only · Outside the project', { exact: true }).waitFor();
    assert.equal(await viewer.getByRole('button', { name: 'Edit original' }).count(), 0);
    assert.equal(await storedNote(), undefined);
    await viewer.getByRole('button', { name: 'Import into project' }).tap();
    await viewer.getByRole('button', { name: 'Import copy' }).tap();
    await viewer.getByRole('status').filter({ hasText: 'Imported a copy to Résumé.md.' }).waitFor();
    assert.equal(await storedNote(), note);
    await viewer.getByRole('button', { name: 'Close', exact: true }).tap();

    await tools.getByRole('button', { name: 'Command palette', exact: true }).tap();
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('Open file');
    await chooseFile(page.getByRole('option', { name: /^Open file\b/ }), {
      name: 'Readme.txt', mimeType: 'text/plain', buffer: Buffer.from('Plain text from outside the project.'),
    });
    const textViewer = page.getByRole('dialog', { name: 'Readme.txt' });
    await textViewer.getByText('Plain text from outside the project.', { exact: true }).waitFor();
    await textViewer.getByRole('button', { name: 'Close', exact: true }).tap();
  }));

test('mobile shortcuts preserve capture review and open today’s journal note', { timeout: 120_000 }, () => {
  const prefilled = 'Résumé & +\nCapture from another app';
  const capture = (text, path = null) => ({ text, path, today: false });
  return withMobile(async (page) => {
    const review = page.getByRole('dialog', { name: 'Quick capture' });
    const text = review.getByLabel('Capture text');
    const destination = review.getByLabel('Destination note');
    const readCapture = () => page.evaluate(() => new Map(JSON.parse(sessionStorage.getItem('files') ?? '[]'))
      .get('/private/Projects/Fieldnotes/Inbox/Meeting notes.md'));
    await review.waitFor();
    assert.equal(await text.inputValue(), prefilled);
    assert.equal(await destination.inputValue(), 'Inbox/Meeting notes.md');
    assert.equal(await readCapture(), undefined);
    await review.getByRole('button', { name: 'Choose project' }).tap();
    const projects = page.getByRole('dialog', { name: 'Projects on this device' });
    await projects.getByLabel('New project name').fill('Fieldnotes');
    await projects.getByRole('button', { name: 'Create project' }).tap();
    await review.getByRole('button', { name: 'Save capture' }).waitFor();
    assert.equal(await text.inputValue(), prefilled);
    assert.equal(await destination.inputValue(), 'Inbox/Meeting notes.md');
    assert.equal(await readCapture(), undefined);

    await page.evaluate((request) => window.launchCaptureShortcut(request), capture('Discard this capture'));
    assert.equal(await text.inputValue(), prefilled);
    await text.fill(prefilled + '\nReviewed');
    await destination.fill('../Outside.md');
    await review.getByRole('button', { name: 'Save capture' }).tap();
    await review.getByRole('alert').filter({ hasText: 'project-relative Markdown path' }).waitFor();
    assert.equal(await readCapture(), undefined);
    await destination.fill('Inbox/Meeting notes.md');
    await review.getByRole('button', { name: 'Save capture' }).tap();
    await page.waitForFunction(() => document.querySelector('#capture-text')?.value === 'Discard this capture');
    assert.match(await readCapture(), /Résumé & \+\nCapture from another app\nReviewed/u);
    await review.getByRole('button', { name: 'Close dialog' }).tap();
    assert.doesNotMatch(await readCapture(), /Discard this capture/u);

    await page.evaluate(() => window.launchCaptureShortcut({ text: null, path: null, today: true }));
    await page.getByRole('dialog', { name: 'Grant project access' }).getByRole('button', { name: 'Allow', exact: true }).tap();
    await page.locator('.document-pane[data-active] [data-note-path^="Daily/"]').waitFor();
    const daily = await page.locator('.document-pane[data-active] [data-note-path^="Daily/"]').getAttribute('data-note-path');
    const today = await page.evaluate(() => {
      const date = new Date();
      return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
    });
    assert.equal(daily, `Daily/${today}.md`);
  }, false, false, null, [capture(prefilled, 'Inbox/Meeting notes.md')]);
});

test('mobile capture restores drafts and uses project destinations and private shortcuts', { timeout: 120_000 }, () =>
  withMobile(async (page, tools) => {
    await page.getByRole('button', { name: 'Skip tour' }).tap();
    const launch = tools.getByRole('button', { name: 'Quick capture', exact: true });
    const review = page.getByRole('dialog', { name: 'Quick capture' });
    const text = review.getByLabel('Capture text');
    const destination = review.getByLabel('Capture destination', { exact: true });
    const destinationButton = review.locator('.capture-destination');
    const submit = () => review.getByRole('button', { name: 'Save capture' }).tap();
    const close = () => review.getByRole('button', { name: 'Close dialog' }).tap();
    const files = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('files') ?? '[]'));
    const send = (text, direct) => page.evaluate((request) => window.launchCaptureShortcut(request), { text, direct, path: null });

    await launch.tap();
    assert.equal(await text.evaluate((field) => field === document.activeElement), true);
    await text.fill('An interrupted thought');
    await page.reload();
    await launch.tap();
    assert.equal(await text.inputValue(), 'An interrupted thought');

    await send('A separate share');
    assert.equal(await text.inputValue(), 'An interrupted thought');
    await close();
    await page.waitForFunction(() => document.querySelector('#capture-text')?.value === 'A separate share');
    assert.equal(await text.evaluate((field) => field === document.activeElement), false);
    await destinationButton.tap();
    await destination.selectOption('today');
    await review.getByRole('button', { name: 'Make default for this project' }).tap();
    await submit();
    const openNote = page.getByRole('button', { name: 'Open note', exact: true });
    await openNote.tap();
    await page.locator('.document-pane[data-active] [data-note-path^="Daily/"]').waitFor();
    assert.ok((await files()).some(([path, body]) => path.includes('/Daily/') && body.includes('A separate share')));

    await launch.tap();
    assert.equal(await text.inputValue(), 'An interrupted thought');
    assert.match(await destinationButton.innerText(), /Today’s note/u);
    await destinationButton.tap();
    await destination.selectOption('Start here.md');
    await submit();
    await review.waitFor({ state: 'hidden' });
    assert.ok((await files()).some(([path, body]) => path.endsWith('/Start here.md') && body.includes('An interrupted thought')));

    await launch.tap();
    assert.match(await destinationButton.innerText(), /Today’s note/u);
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (value) => { window.captureLink = value; } } });
    });
    await destinationButton.tap();
    await review.getByText('Direct capture shortcut', { exact: true }).tap();
    await review.getByRole('button', { name: 'Enable and copy shortcut link' }).tap();
    const direct = new URL(await page.evaluate(() => window.captureLink)).searchParams.get('direct');
    assert.ok(direct);
    await close();
    await send('From a private shortcut', direct);
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('files') ?? '[]')
      .some(([path, body]) => path.endsWith('/Quick Capture.md') && body.includes('From a private shortcut')));
    assert.equal(await review.isVisible(), false);
    await send('Still needs review', 'e066353b-3d9b-48b0-a3f7-1453201de688');
    await page.waitForFunction(() => document.querySelector('#capture-text')?.value === 'Still needs review');
    assert.ok(!(await files()).some(([, body]) => body.includes('Still needs review')));
  }));

test('iPhone sends reordered notes, page breaks and shared pages to native printing', { timeout: 90_000 }, () =>
  withMobile(async (page, tools) => {
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    await page.getByRole('button', { name: 'Portable plugin', exact: true }).tap();
    const editor = page.locator('.cm-content');
    await editor.tap();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.type('/page break');
    await page.getByText('Page break', { exact: true }).first().tap();
    await editor.filter({ hasText: 'lode:page-break' }).waitFor();
    await page.getByRole('button', { name: 'Toggle project sidebar' }).tap();
    await page.getByRole('button', { name: 'Select files', exact: true }).tap();
    const tree = page.getByRole('navigation', { name: 'Project files' });
    for (const file of ['Home.md', 'Child.md']) {
      await tree.locator(`[data-tree-path="${file}"] input[type=checkbox]`).check();
    }
    await page.getByRole('button', { name: 'Export PDF', exact: true }).tap();
    const order = page.getByRole('group', {name:'Note order'});
    await order.getByRole('button', { name: 'Move up' }).nth(1).tap();
    assert.match(await order.locator('li').first().textContent(), /Home\.md/);
    await order.getByLabel('Start each note on a new page').uncheck();
    await page.getByRole('button', { name: 'Print or save as PDF' }).tap();
    const request = await (await page.waitForFunction(() => window.printRequest)).jsonValue();
    assert.equal(request.name, 'Selected notes');
    assert.match(request.html, /id="export-chapter-1"[^>]*>.*Home.*class="note-page-break".*class="export-chapter continue-page" id="export-chapter-2".*Child/s);
  }, false, 'markdown', null, [], []));

test('iPhone share drafts are kept for review across restarts', { timeout: 120_000 }, () =>
  withMobile(async (page, tools) => {
    const review = page.getByRole('dialog', { name: 'Quick capture' });
    const text = review.getByLabel('Capture text');
    await review.waitFor();
    assert.equal(await text.inputValue(), 'A link from the iPhone share sheet');
    await page.waitForFunction(() => sessionStorage.getItem('ios-shares') === '[]');
    await review.getByRole('button', { name: 'Close dialog' }).tap();
    await page.reload();
    await tools.getByRole('button', { name: 'Quick capture', exact: true }).tap();
    assert.equal(await text.inputValue(), 'A link from the iPhone share sheet');
    assert.ok(!(await page.evaluate(() => sessionStorage.getItem('files') ?? '')).includes('A link from the iPhone share sheet'));
  }, false, false, null, [], [{ id: 'c3b6c75e-d34c-4269-b399-532779e5b044', text: 'A link from the iPhone share sheet' }]));

test('iPhone file shares retry across restarts without duplicating attachments', { timeout: 120_000 }, () =>
  withMobile(async (page, tools) => {
    const review = page.getByRole('dialog', { name: 'Quick capture' });
    const save = review.getByRole('button', { name: 'Save capture' });
    const files = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('files') ?? '[]'));
    await review.getByText('Photo.jpg', { exact: true }).waitFor();
    const choose = review.getByRole('button', { name: 'Choose project' });
    await choose.tap();
    await page.getByRole('dialog').getByRole('button', { name: 'Open sample project' }).tap();
    await review.getByText('Receipt.pdf', { exact: true }).waitFor();
    assert.ok(!(await files()).some(([path]) => path.endsWith('/Photo.jpg')));
    await page.evaluate(() => sessionStorage.setItem('fail-shared-file', '1'));
    await save.tap();
    await review.getByText('Could not open shared captures.').waitFor();
    await page.reload();
    await tools.getByRole('button', { name: 'Quick capture', exact: true }).tap();
    await review.getByText('Photo.jpg', { exact: true }).waitFor();
    await page.evaluate(() => sessionStorage.removeItem('fail-shared-file'));
    await save.tap();
    await review.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => sessionStorage.getItem('ios-shares') === '[]');
    const stored = await files();
    assert.deepEqual(stored.filter(([path]) => path.includes('Photo')).map(([, body]) => body), ['Photo.jpg']);
    assert.ok(stored.some(([path, body]) => path.endsWith('/Receipt.pdf') && body === 'Receipt.pdf'));
    const note = stored.find(([path]) => path.endsWith('/Quick Capture.md'))?.[1];
    assert.match(note, /!\[Photo\.jpg\]\(Photo\.jpg\)/u);
    assert.match(note, /\[Receipt\.pdf\]\(Receipt\.pdf\)/u);
  }, false, false, null, [], [{ id: '21615079-e7a7-4080-a693-815c3f2984ef', text: '', files: ['Photo.jpg', 'Receipt.pdf'] }]));

test('guided tour points to phone controls and ends in Sync', { timeout: 60_000 }, () =>
  withMobile(async (page) => {
    const tour = page.getByRole('dialog', { name: 'Lode guided tour' });
    async function checkStep(title, target) {
      await tour.getByRole('heading', { name: title, exact: true }).waitFor();
      await page.waitForFunction((selector) => {
        const anchor = document.querySelector(selector)?.getBoundingClientRect();
        const light = document.querySelector('.tour-spotlight')?.getBoundingClientRect();
        const card = document.querySelector('.tour-card')?.getBoundingClientRect();
        return anchor && light && card &&
          Math.abs(light.left - anchor.left) <= 4 && Math.abs(light.top - anchor.top) <= 4 &&
          card.left >= 0 && card.right <= innerWidth && card.top >= 0 && card.bottom <= innerHeight &&
          (card.top >= light.bottom || card.bottom <= light.top || card.left >= light.right || card.right <= light.left);
      }, target);
    }
    const next = () => tour.getByRole('button', { name: 'Next' }).tap();
    await checkStep('Open a project', '[data-tour="open-project"]');
    assert.match(await tour.innerText(), /import a ZIP/);
    await next();
    await checkStep('Find your notes', '#toggle-project-sidebar');
    await next();
    await checkStep('Write in Markdown', '.editor-pane');
    await tour.getByRole('button', { name: 'Back' }).tap();
    await checkStep('Find your notes', '#toggle-project-sidebar');
    await next();
    await next();
    await checkStep('Rearrange headings', '#toggle-note-sidebar');
    await next();
    await checkStep('Link your notes', '#toggle-note-sidebar');
    await next();
    await checkStep('Save your workspace', '[data-tour="workspaces"]');
    await next();
    await checkStep('Quick Capture', '[data-tour="quick-capture"]');
    assert.match(await tour.innerText(), /Quick Capture\.md/);
    await next();
    await checkStep('Find notes and commands', '[data-tour="commands"]');
    await next();
    await checkStep('Settings', '[data-tour="settings"]');
    await next();
    await checkStep('Lode Sync', '[data-tour="sync"]');
    assert.match(await tour.innerText(), /Sync across devices and save encrypted backups to the cloud/);
    await tour.getByRole('button', { name: 'Open Sync' }).tap();
    await tour.waitFor({ state: 'hidden' });
    await page.locator('dialog[data-dialog="lode-sync"]').waitFor();
  }));

function checkPhoneWorkspace(publishBundle = null) {
  return withMobile(async (page, tools) => {
    assert.ok(await tools.evaluate((el) => el.getBoundingClientRect().bottom > innerHeight - 10));
    const tour = page.getByRole('dialog', { name: 'Lode guided tour' });
    const editor = page.locator('.cm-content');
    await tour.getByRole('button', { name: 'Skip tour' }).tap();
    await editor.filter({ hasText: 'Start here' }).waitFor();
    await editor.press('End');
    const sampleEdit = 'Sample project autosave test';
    await page.keyboard.insertText(sampleEdit);
    await page.waitForFunction((edit) => new Map(JSON.parse(sessionStorage.getItem('files') ?? '[]'))
      .get('/private/Projects/Sample project/Start here.md')?.includes(edit), sampleEdit);
    await page.reload();
    await editor.filter({ hasText: sampleEdit }).waitFor();
    assert.equal(await tour.count(), 0);

    const openProjects = () => tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    const projects = page.getByRole('dialog', { name: 'Projects on this device' });
    await openProjects();
    await projects.getByLabel('New project name').fill('Fieldnotes');
    await projects.getByRole('button', { name: 'Create project' }).tap();
    await projects.waitFor({ state: 'hidden' });
    const projectToggle = page.getByRole('button', { name: 'Toggle project sidebar' });
    const toggleProject = () => projectToggle.tap();
    const header = page.getByRole('banner', { name: 'Workspace layout' });
    const projectTabs = header.getByRole('tablist', { name: 'Project sidebar views' });
    await projectTabs.waitFor({ state: 'detached' });
    await toggleProject();
    await projectTabs.getByRole('tab', { name: 'Files', selected: true }).press('Escape');
    await projectTabs.waitFor({ state: 'detached' });
    await projectToggle.and(page.locator(':focus')).waitFor();
    await toggleProject();
    await page.getByRole('navigation', { name: 'Project files' }).getByRole('button', { name: 'Fieldnotes', exact: true }).waitFor();
    await page.getByRole('complementary', { name: 'Project sidebar' }).getByRole('button', { name: 'New note', exact: true }).tap();
    await page.getByLabel('File name').fill('Day one');
    await page.getByRole('button', { name: 'Create note' }).tap();
    const runCommand = async (title) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).tap();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(title);
      await page.getByRole('option', { name: new RegExp(title) }).tap();
    };
    await editor.press('End');
    await page.keyboard.insertText('Phone autosave test');
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('files') ?? '[]').some(([path, text]) => path.endsWith('/Day one.md') && text.includes('Phone autosave test')));
    await toggleProject();
    await page.getByRole('button', { name: 'Actions for Day one.md' }).tap();
    await page.getByRole('menuitem', { name: /Rename/ }).waitFor();
    await page.keyboard.press('Escape');
    await toggleProject();
    await runCommand('Export project archive');
    await page.getByText('Saved Fieldnotes.zip.', { exact: true }).waitFor();
    await openProjects();
    await projects.getByRole('button', { name: 'Export current project as ZIP' }).tap();
    await projects.getByText('Saved Fieldnotes.zip.').waitFor();
    await projects.getByRole('button', { name: 'Import ZIP' }).tap();
    await projects.getByText('Imported.md', { exact: true }).waitFor();
    await projects.getByLabel('New folder name').fill('Imported notes');
    await projects.getByRole('button', { name: 'Restore to a new folder' }).tap();
    await editor.filter({ hasText: 'Portable Markdown.' }).waitFor();

    await runCommand('Print and export');
    const exportDialog = page.getByRole('dialog', { name: 'Export note' });
    await exportDialog.getByRole('button', { name: 'Print or save as PDF' }).tap();
    const print = await (await page.waitForFunction(() => window.printRequest)).jsonValue();
    assert.equal(print.name, 'Imported');
    assert.equal(print.slides, false);
    assert.match(print.html, /<main class="export-content">.*Portable Markdown\./s);
    await page.keyboard.press('Escape');

    await runCommand('Manage plugins');
    const official = page.getByRole('dialog', { name: 'Official plugins', exact: true });
    await official.getByRole('button', { name: /^Installed/ }).tap();
    await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Dictionary & Thesaurus/ }).tap();
    const dictionary = official.getByRole('article', { name: 'Dictionary & Thesaurus' });
    await dictionary.getByText('Add a dictionary', { exact: true }).waitFor();
    assert.equal(await dictionary.getByRole('button', { name: 'View on GitHub' }).count(), 0);
    if (publishBundle) {
      await official.getByRole('button', { name: 'Back to plugins' }).tap();
      await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Project Publish/ }).tap();
      const profile = official.getByRole('article', { name: 'Project Publish' });
      await profile.getByRole('button', { name: 'Settings for Project Publish' }).tap();
      const settings = official.getByRole('group', { name: 'Export profiles', exact: true });
      await settings.getByLabel('Profile name').fill('Portable site');
      await settings.getByLabel('Website title').fill('Field notes website');
      for (const note of await settings.getByRole('group', { name: /Notes to publish/ }).getByRole('checkbox').all()) await note.check();
      await settings.getByRole('button', { name: 'Save profile' }).tap();
      await settings.getByText('Settings saved.', { exact: true }).waitFor();
      await page.keyboard.press('Escape');
      await runCommand('Publish project as website');
      const publish = page.getByRole('dialog', { name: 'Project Publish' });
      await publish.getByLabel('Export profile').selectOption('Portable site');
      assert.equal(await publish.getByLabel('Website title').inputValue(), 'Field notes website');
      await publish.getByRole('button', { name: 'Review export' }).tap();
      await publish.getByText(/1 note marked/).waitFor().catch(async (error) => {
        throw new Error(await publish.innerText(), { cause: error });
      });
      await publish.getByRole('button', { name: 'Export website ZIP' }).tap();
      await publish.getByText('Saved lode-site.zip.').waitFor();
      const site = await page.evaluate(() => window.siteRequest);
      assert.equal(site.project, 'Imported notes');
      assert.equal(site.type, 'archive');
      assert.ok(site.files.some(([route, html]) => route.startsWith('notes/') && html.includes('Portable Markdown.')));
      assert.ok(!site.files.some(([, body]) => body.includes('Private site content.')));
      await page.keyboard.press('Escape');
      await runCommand('Open Publish preview for current note');
      await publish.getByText(/Ready to export 1 note and 0 images/).waitFor();
    } else {
      assert.equal(await official.getByRole('article', { name: 'Project Publish' }).count(), 0);
      await page.keyboard.press('Escape');
    }


    await page.reload();
    await editor.filter({ hasText: 'Portable Markdown.' }).waitFor();
    await openProjects();
    await projects.getByRole('button', { name: 'Fieldnotes' }).tap();
    await editor.filter({ hasText: 'Phone autosave test' }).waitFor();
    await runCommand('Record audio');
    const stop = page.getByRole('button', { name: 'Stop recording' });
    await stop.waitFor();
    await page.waitForFunction(() => {
      const files = JSON.parse(sessionStorage.getItem('files') ?? '[]');
      return files.some(([path, data]) => /\/\.Recording-[^/]+\.(webm|m4a|ogg)\.partial$/.test(path) && data);
    });
    await stop.tap();
    await page.waitForFunction(() => {
      const files = JSON.parse(sessionStorage.getItem('files') ?? '[]');
      const note = files.find(([path]) => path.endsWith('/Day one.md'))?.[1];
      const recording = files.find(([path, data]) => /\/Recording-[^/]+\.(webm|m4a|ogg)$/.test(path) && data);
      return note?.includes('Audio recording') && recording && note.includes(recording[0].split('/').at(-1));
    });
  }, false, false, publishBundle);
}

test('phone workspace saves, prints and records in managed projects', { timeout: 60_000 }, () => checkPhoneWorkspace());

test('installed Project Publish manages profiles and exports a reviewed site ZIP on mobile', {
  timeout: 60_000, skip: !process.env.LODE_TEST_PUBLISH_PACKAGE,
}, async () => {
  const bytes = await readFile(process.env.LODE_TEST_PUBLISH_PACKAGE);
  await checkPhoneWorkspace({ ...JSON.parse(bytes), sha256: createHash('sha256').update(bytes).digest('hex') });
});

test('installed Import & Capture scans camera photos into a note on mobile', {
  timeout: 60_000, skip: !process.env.LODE_TEST_IMPORT_INBOX_PACKAGE,
}, async () => {
  const bytes = await readFile(process.env.LODE_TEST_IMPORT_INBOX_PACKAGE);
  const bundle = { ...JSON.parse(bytes), sha256: createHash('sha256').update(bytes).digest('hex') };
  await withMobile(async (page, tools) => {
    await page.getByRole('button', { name: 'Skip tour' }).tap();
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    const projects = page.getByRole('dialog', { name: 'Projects on this device' });
    await projects.getByRole('button', { name: 'Import ZIP' }).tap();
    await projects.getByLabel('New folder name').fill('Imported notes');
    await projects.getByRole('button', { name: 'Restore to a new folder' }).tap();
    await page.getByRole('button', { name: 'Command palette', exact: true }).tap();
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>Scan into current note');
    await page.getByRole('option', { name: /Scan into current note/u }).tap();
    const scanner = page.getByRole('dialog', { name: 'Scan into current note' });
    await scanner.getByRole('button', { name: 'Take photo' }).waitFor();
    const camera = scanner.locator('input[capture="environment"][accept="image/*"]');
    const png = await page.evaluate(() => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 160, height: 240 });
      const context = canvas.getContext('2d');
      context.fillStyle = 'white';
      context.fillRect(0, 0, canvas.width, canvas.height);
      return canvas.toDataURL().split(',')[1];
    });
    const photo = { name: 'camera.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') };
    await camera.setInputFiles(photo);
    await scanner.getByLabel('Page', { exact: true }).getByRole('option', { name: '1 / 1' }).waitFor({ state: 'attached' });
    await camera.setInputFiles(photo);
    await scanner.getByLabel('Page', { exact: true }).getByRole('option', { name: '2 / 2' }).waitFor({ state: 'attached' });
    await scanner.getByRole('button', { name: 'Attach PDF to note' }).tap();
    await scanner.waitFor({ state: 'hidden' });
    await page.waitForFunction(() => {
      const files = new Map(JSON.parse(sessionStorage.getItem('files')));
      const root = '/private/Projects/Imported notes/';
      return files.has(root + 'Scan.pdf') && files.get(root + 'Imported.md').includes('[Scanned document](Scan.pdf)');
    });
  }, false, false, bundle);
});

test('trusted table hooks isolate filters, reject stale edits and release widget resources', { timeout: 60000 }, async () => {
  const bundle = {
    manifest: { id: 'fixture.tables', name: 'Tables', author: 'Fixture', version: '1.0.0', apiVersion: 15,
      platforms: ['desktop', 'mobile'], permissions: ['app:trusted'] },
    sha256: 'b'.repeat(64),
    webview: `var LodeWebviewPlugin = { activate(api) {
      window.releaseFirst = api.tables.registerLiveTable(table => {
        window.firstTable = table;
        table.decorate({ row: 2, column: 0 }, 'fixture-city');
        table.setHiddenRows([1]);
      });
      window.releaseSecond = api.tables.registerLiveTable(table => { window.secondTable = table; });
    } };`,
  };
  await withMobile(async (page, tools) => {
    await page.getByRole('button', { name: 'Skip tour' }).tap();
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    const projects = page.getByRole('dialog', { name: 'Projects on this device' });
    await projects.getByRole('button', { name: 'Import ZIP' }).tap();
    await projects.getByLabel('New folder name').fill('Imported notes');
    await projects.getByRole('button', { name: 'Restore to a new folder' }).tap();
    await page.locator('.fixture-city').waitFor();
    assert.deepEqual(await page.evaluate(() => {
      const table = window.secondTable;
      const { revision } = table.read();
      const edits = [{ row: 2, column: 0, value: 'Lyon' }, { row: 2, column: 1, value: 'South' }];
      const hidden = table.edit(revision, [...edits, { row: 1, column: 0, value: 'Hidden' }]);
      const applied = table.edit(revision, edits);
      const stale = table.edit(revision, [{ row: 2, column: 0, value: 'Old' }]);
      table.setHiddenRows([2]);
      window.releaseFirst();
      const rows = Array.from(table.element.rows, row => row.hidden);
      window.releaseSecond();
      return { hidden, applied, stale, rows, aborted: table.signal.aborted, late: table.edit(revision, edits) };
    }), { hidden: false, applied: true, stale: false, rows: [false, false, true], aborted: true, late: false });
    assert.equal(await page.locator('.fixture-city').count(), 0);
    const rows = page.locator('.cm-live-table tbody tr:visible');
    assert.equal(await rows.count(), 2);
    assert.match(await rows.first().innerText(), /Rome/);
    assert.match(await rows.last().innerText(), /Lyon.*South/s);
  }, false, false, bundle);
});

test('installed Advanced Tables filters live and rendered Markdown on mobile', {
  timeout: 90_000, skip: !process.env.LODE_TEST_TABLES_PACKAGE,
}, async () => {
  const bytes = await readFile(process.env.LODE_TEST_TABLES_PACKAGE);
  const bundle = { ...JSON.parse(bytes), sha256: createHash('sha256').update(bytes).digest('hex') };
  await withMobile(async (page, tools) => {
    await page.getByRole('button', { name: 'Skip tour' }).tap();
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    const projects = page.getByRole('dialog', { name: 'Projects on this device' });
    await projects.getByRole('button', { name: 'Import ZIP' }).tap();
    await projects.getByLabel('New folder name').fill('Imported notes');
    await projects.getByRole('button', { name: 'Restore to a new folder' }).tap();
    for (const selector of ['.cm-live-table', '.reading-pane']) {
      const root = page.locator(selector);
      await root.locator('.advanced-tools > summary').tap();
      await root.getByText('Presentation', {exact:true}).tap();
      await root.getByLabel('Pin header').check();
      await root.getByLabel('Pinned data rows').fill('1');
      await root.getByLabel('Pinned data rows').blur();
      await root.getByLabel('Density', {exact:true}).selectOption('compact');
      await root.getByLabel('Total row', {exact:true}).check();
      await root.locator('.advanced-footer').getByText('Σ 12', {exact:true}).waitFor();
      await root.getByText('Presentation mode', {exact:true}).tap();
      await root.locator('.advanced-presenting').waitFor();
      await root.getByText('Exit presentation', {exact:true}).tap();
      assert.equal(await root.locator('thead').evaluate(node => getComputedStyle(node).position), 'sticky');
      await root.getByLabel('View name').fill('Paris only');
      await root.getByRole('button', { name: 'Save as new view' }).tap();
      await root.getByLabel('Sort by', { exact: true }).selectOption('0');
      await root.getByLabel('Group by', { exact: true }).selectOption('0');
      await root.getByLabel('Subtotal', { exact: true }).selectOption('2');
      const parisGroup = root.locator('.advanced-group').filter({ hasText: 'Paris' });
      assert.match(await parisGroup.innerText(), /Total: 2/);
      await parisGroup.tap();
      assert.equal(await root.locator('td:visible').filter({ hasText: 'Paris' }).count(), 0);
      await parisGroup.tap();
      await root.getByLabel('Group by', { exact: true }).selectOption('');
      await root.getByLabel('Filter rows', { exact: true }).fill('Paris');
      await root.getByRole('button', { name: 'All items', exact: true }).tap();
      assert.equal(await root.getByLabel('Filter rows', { exact: true }).inputValue(), '');
      await root.getByRole('button', { name: 'Paris only', exact: true }).tap();
      assert.equal(await root.getByLabel('Filter rows', { exact: true }).inputValue(), 'Paris');
      await root.getByLabel('Filter rows', { exact: true }).fill('Paris');
      await root.getByLabel('Freeze').selectOption('1');
      await root.getByLabel('Borders').selectOption('Dashed');
      const cell = root.locator('td:visible').filter({ hasText: 'Paris' });
      await cell.waitFor();
      assert.equal(await root.locator('td:visible').filter({ hasText: 'Rome' }).count(), 0);
      assert.deepEqual(await cell.evaluate(c => [getComputedStyle(c).position, getComputedStyle(c).borderTopStyle]), ['sticky', 'dashed']);
      if (selector === '.cm-live-table') {
        assert.equal(await root.locator('.advanced-results').count(), 0);
        await root.locator('output').filter({ hasText: 'Σ Code: 2' }).waitFor();
        await cell.focus();
        await page.keyboard.press('Control+a');
        assert.equal(await root.locator('.cm-live-table-selected').count(), 8);
        const summary = root.locator('.advanced-selection');
        await summary.getByText('8 cells selected').waitFor({ timeout: 3000 });
        await summary.getByText('Average: 2').tap();
        assert.equal(await root.locator('.cm-live-table-selected').count(), 8);
        const copied = await cell.evaluate(node => {
          const clipboardData = new DataTransfer();
          node.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }));
          return clipboardData.getData('text/plain');
        });
        assert.match(copied, /Paris/);
        assert.doesNotMatch(copied, /Rome/);
        await page.keyboard.press('Escape');
        await summary.waitFor({ state: 'hidden', timeout: 3000 });
        await root.getByText('Columns', { exact: true }).tap();
        const type = root.getByLabel('Column type', { exact: true }).first();
        await type.selectOption('dropdown');
        await root.getByLabel('Options (comma-separated)').fill('Paris, Paris typed');
        await cell.tap();
        const typed = page.locator('.advanced-cell-editor');
        await typed.locator('select').selectOption('Paris typed');
        await typed.getByRole('button', { name: 'Save', exact: true }).tap();
        await root.locator('td:visible').filter({ hasText: 'Paris typed' }).waitFor({ timeout: 5000 });
        await type.selectOption('');
        await cell.tap();
        const editor = root.locator('.cm-live-table-input');
        await editor.fill('Paris edited');
        await editor.blur();
        const item = name => page.getByRole('menuitem', { name, exact: true });
        await cell.click({ button: 'right' });
        await item('Insert rows').click();
        await item('Insert row below').click();
        await editor.fill('Paris added', { timeout: 5000 });
        await editor.blur();
        assert.equal(await root.locator('td:visible').filter({ hasText: 'Rome' }).count(), 0);
        const added = root.locator('td:visible').filter({ hasText: 'Paris added' });
        await added.focus();
        await added.click({ button: 'right' });
        await item('Delete row').click();
        await added.waitFor({ state: 'detached' });
        assert.equal(await root.getByLabel('Filter rows', { exact: true }).inputValue(), 'Paris');
      } else {
        assert.match(await cell.innerText(), /Paris edited/);
      }
      await root.getByRole('button', { name: 'Clear filters' }).tap();
      await root.locator('td:visible').filter({ hasText: 'Rome' }).waitFor();
      if (selector === '.reading-pane') break;
      const cleanup = root.locator('.advanced-cleanup');
      await cleanup.locator('summary').tap();
      await cleanup.getByLabel('Operation').selectOption('join');
      await cleanup.locator('textarea').fill('City\tCountry\nRome\tItaly\nParis edited\tFrance');
      await cleanup.getByText('Preview changes').tap();
      await cleanup.locator('section').getByText(/Italy/).waitFor({timeout:4000});
      assert.equal(await root.locator('td').filter({hasText:'Italy'}).count(), 0);
      await cleanup.getByText('Apply changes').tap();
      await root.locator('td').filter({hasText:'Italy'}).waitFor({timeout:4000});
      if (!await root.locator('.advanced-tools').evaluate(node => node.open)) await root.locator('.advanced-tools > summary').tap();
      const formula = root.locator('.advanced-formula input:not([type=checkbox])');
      await formula.fill('@2$4=POWER(');
      await root.locator('td').filter({hasText:/^10$/}).tap();
      assert.equal(await formula.inputValue(), '@2$4=POWER(@2$3');
      await formula.fill('@2$4=POWER(@2$3,2)');
      await root.locator('.advanced-formula button').first().tap();
      await root.locator('td').filter({hasText:/^100$/}).waitFor({timeout:4000});
      await page.getByRole('button', { name: 'Command palette', exact: true }).tap();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>Switch to Read');
      await page.getByRole('option', { name: /^Switch to Read/ }).tap();
    }
  }, false, false, bundle);
});

test('installed Visual Workspace opens its board, graph, and Canvas embed on mobile', {
  timeout: 60_000, skip: !process.env.LODE_TEST_VISUAL_WORKSPACE_PACKAGE,
}, async () => {
  const bytes = await readFile(process.env.LODE_TEST_VISUAL_WORKSPACE_PACKAGE);
  const bundle = { ...JSON.parse(bytes), sha256: createHash('sha256').update(bytes).digest('hex') };
  await withMobile(async (page, tools) => {
    const tour = page.getByRole('dialog', { name: 'Lode guided tour' });
    await tour.getByRole('button', { name: 'Skip tour' }).tap();
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    const projects = page.getByRole('dialog', { name: 'Projects on this device' });
    await projects.getByRole('button', { name: 'Import ZIP' }).tap();
    await projects.getByLabel('New folder name').fill('Imported notes');
    await projects.getByRole('button', { name: 'Restore to a new folder' }).tap();
    const command = async (title) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).tap();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>' + title);
      await page.getByRole('option', { name: new RegExp(title) }).tap();
    };
    await command('Switch to Read');
    if (process.env.LODE_TEST_VISUAL_WORKSPACE_SESSION_ONLY === '1') {
      const preview = page.getByRole('article', { name: 'Markdown preview' });
      await preview.getByRole('link', { name: 'Private', exact: true }).tap();
      await command('Open session map');
      const map = page.getByRole('dialog', { name: 'Session map' });
      await map.getByText('Imported → Private', { exact: true }).waitFor();
      await map.getByRole('button', { name: 'Imported', exact: true }).tap();
      await map.getByRole('button', { name: 'Reopen branch' }).tap();
      await map.waitFor({ state: 'hidden' });
      await preview.getByRole('link', { name: 'Private', exact: true }).waitFor();
      return;
    }
    const inline = page.locator('.lode-canvas-embed[data-embed-path="Map.canvas"]');
    await inline.getByRole('heading', { name: 'Mobile map', exact: true }).waitFor();
    if (bundle.manifest.permissions.includes('vault:modify')) {
      await inline.getByRole('heading', { name: 'Imported', exact: true }).waitFor();
    }
    await inline.getByRole('button', { name: 'Open canvas', exact: true }).tap();
    await page.getByRole('region', { name: /Map\.canvas preview/ }).getByRole('heading', { name: 'Mobile map' }).waitFor();
    const exportPng = page.getByRole('button', { name: 'Export PNG', exact: true });
    if (await exportPng.count()) {
      await exportPng.tap();
      const dialog = page.getByRole('dialog', { name: 'Export Canvas as PNG' });
      await dialog.getByRole('checkbox', { name: 'Mask text and images' }).check();
      await dialog.getByRole('button', { name: 'Save PNG to project' }).tap();
      await dialog.getByText('PNG saved to the project: Map.png', { exact: true }).waitFor();
      await dialog.getByRole('button', { name: 'Close', exact: true }).tap();
    }
    if (bundle.manifest.permissions.includes('attachments:write')) {
      await page.getByRole('button', { name: 'Edit canvas', exact: true }).tap();
      const editor = page.getByRole('region', { name: 'Map.canvas editor', exact: true });
      await editor.locator('.svelte-flow__node[data-id="intro"] .lode-canvas-card-header').tap();
      const field = editor.getByRole('textbox', { name: 'Card text' });
      await field.fill('# Edited mobile map');
      await field.press('Tab');
      await editor.getByRole('heading', { name: 'Edited mobile map', exact: true }).waitFor();
      await editor.getByText('Saved', { exact: true }).waitFor();
      if (bundle.manifest.permissions.includes('vault:write')) {
        await editor.getByRole('textbox', { name: 'Note name', exact: true }).fill('Mobile map note');
        await editor.getByRole('button', { name: 'Convert to note', exact: true }).tap();
        const file = editor.getByRole('combobox', { name: 'Project file', exact: true });
        await file.waitFor();
        assert.equal(await file.inputValue(), 'Mobile map note.md');
        await editor.getByText('Saved', { exact: true }).waitFor();
      }
      await editor.getByRole('button', { name: 'Preview', exact: true }).tap();
      await page.getByRole('region', { name: /Map\.canvas preview/ }).getByRole('heading', { name: 'Edited mobile map' }).waitFor();
    }
    await command('Open note property board');
    const board = page.getByRole('dialog', { name: 'Note property board' });
    await board.getByRole('region', { name: 'Ready' }).getByRole('button', { name: 'Imported' }).tap();
    await board.waitFor({ state: 'hidden' });
    await command('Open local graph map');
    const graph = page.getByRole('dialog', { name: 'Note graph' });
    await graph.getByRole('button', { name: 'Select Imported.md' }).waitFor();
    await graph.getByRole('button', { name: 'Close dialog' }).tap();
  }, false, false, bundle);
});

test('mobile Sync exports the current project and opens the selected daily backup locally', { timeout: 60_000 }, () =>
  withMobile(async (page, tools) => {
    await page.evaluate(() => {
      sessionStorage.setItem('sync-email', 'fixture@example.com');
      sessionStorage.setItem('sync-unlocked', 'true');
      sessionStorage.setItem('sync-project-name', 'Field Notes');
    });
    await page.reload();
    await tools.getByRole('button', { name: 'Lode Sync', exact: true }).tap();
    const sync = page.getByRole('dialog', { name: 'Lode Sync (beta)' });
    await sync.getByRole('heading', { name: 'Field Notes' }).waitFor();
    await sync.getByRole('button', { name: 'Download the current cloud copy', exact: true }).tap();
    await sync.getByText(/Choose where to save the ZIP when the download is ready/).waitFor();
    assert.equal(await page.evaluate(() => sessionStorage.getItem('sync-project-download')), null);
    await sync.getByRole('button', { name: 'Download ZIP', exact: true }).tap();
    await sync.getByText('Saved Field Notes.zip.').waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem('sync-project-download')).name), 'Field Notes');
    await sync.getByRole('button', { name: 'Recover a project from a date', exact: true }).tap();
    await sync.getByLabel('Backup date').selectOption('older-backup');
    await sync.getByText(/1 note, 1 attachment, 0 folders/).waitFor();
    assert.match(await sync.getByLabel('Recovered project name').inputValue(), /^Recovered project 2026-01-0[23]$/);
    await sync.getByText(/A separate local project will appear in Projects/).waitFor();
    await sync.getByRole('button', { name: 'Recover a project from a date', exact: true }).tap();
    await sync.waitFor({ state: 'hidden' });
    await page.getByRole('tab', { name: 'Recovered', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem('sync-project-recovery')).backupId), 'older-backup');
  }, true));

test('synced mobile projects disable local storage commands and report unavailable duplicate scans', { timeout: 60_000 }, () =>
  withMobile(async (page, tools) => {
    await page.evaluate(() => {
      sessionStorage.setItem('sync-email', 'fixture@example.com');
      sessionStorage.setItem('sync-unlocked', 'true');
      sessionStorage.setItem('sync-project-name', 'Field Notes');
    });
    await page.reload();
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    await page.getByRole('dialog', { name: 'Projects on this device' }).getByRole('button', { name: 'Field Notes', exact: true }).tap();
    await page.locator('.cm-content').filter({ hasText: 'Cached on mobile.' }).waitFor();

    const command = async (title) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).tap();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>' + title);
      return page.getByRole('option', { name: new RegExp(`^${title}`) });
    };
    for (const title of ['Create base', 'Record audio', 'Consolidate duplicate attachments']) {
      const option = await command(title);
      await option.getByText(/requires a local project folder/).waitFor();
      assert.equal(await option.isDisabled(), true);
      await page.keyboard.press('Escape');
    }

    await (await command('Attachment inspector')).tap();
    const inspector = page.getByRole('dialog', { name: 'Attachment inspector' });
    await inspector.getByRole('button', { name: 'Check now' }).tap();
    await inspector.getByText('No broken embeds.').waitFor();
    await inspector.getByRole('button', { name: 'Duplicate image groups', exact: true }).tap();
    await inspector.getByText('Checking for identical images requires a local project folder.').waitFor();
    await inspector.getByRole('button', { name: /Potentially unused files/ }).tap();
    await inspector.getByRole('button', { name: 'Notes/Reference.txt', exact: true }).waitFor();
    await inspector.getByRole('button', { name: 'Close dialog' }).tap();

    await (await command('Run project health check')).tap();
    const health = page.getByRole('dialog', { name: 'Project health check' });
    await health.getByRole('button', { name: 'Duplicate attachments', exact: true }).tap();
    await health.getByText('Checking for identical attachments requires a local project folder.').waitFor();
  }, true));

test('mobile Sync exports notes offline and offers a separate cloud ZIP', { timeout: 60_000 }, () =>
  withMobile(async (page, tools) => {
    await page.evaluate(() => {
      sessionStorage.setItem('sync-email', 'fixture@example.com');
      sessionStorage.setItem('sync-unlocked', 'true');
      sessionStorage.setItem('sync-project-name', 'Field Notes');
      sessionStorage.setItem('sync-offline', 'true');
      sessionStorage.setItem('sync-attachment-draft', JSON.stringify({ name: 'Queued.pdf' }));
    });
    await page.reload();
    const projects = page.getByRole('dialog', { name: 'Projects on this device' });
    const openProjects = () => tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    await openProjects();
    await projects.getByRole('button', { name: 'Field Notes', exact: true }).tap();
    await page.locator('.cm-content').filter({ hasText: 'Cached on mobile.' }).waitFor();
    await openProjects();

    await projects.getByRole('button', { name: 'Export notes saved on this device' }).tap();
    await projects.getByText('Saved device notes.zip.').waitFor();
    await projects.getByRole('list', { name: 'Unavailable attachments' }).getByText('Notes/Reference.txt').waitFor();
    assert.deepEqual(await page.evaluate(() => ({
      device: JSON.parse(sessionStorage.getItem('sync-device-export')).name,
      cloud: sessionStorage.getItem('sync-project-download'),
    })), { device: 'Field Notes', cloud: null });

    await projects.getByRole('button', { name: 'Download the current cloud copy', exact: true }).tap();
    await projects.getByRole('list', { name: 'Edits waiting to sync' }).getByText('Attachments/fixture/Queued.pdf').waitFor();
    await projects.getByRole('button', { name: 'Download ZIP', exact: true }).tap();
    await projects.getByRole('alert').getByText('Connect to Lode Sync to download the cloud copy.').waitFor();
    await page.evaluate(() => sessionStorage.removeItem('sync-offline'));
    await projects.getByRole('button', { name: 'Download the current cloud copy', exact: true }).tap();
    await projects.getByRole('button', { name: 'Download ZIP', exact: true }).tap();
    await projects.getByText('Saved Field Notes.zip.').waitFor();
  }, true));

test('mobile workspace opens and renames individual copies with colliding synced paths', { timeout: 60_000 }, () =>
  withMobile(async (page, tools) => {
    await page.evaluate(() => {
      sessionStorage.setItem('sync-email', 'fixture@example.com');
      sessionStorage.setItem('sync-unlocked', 'true');
      sessionStorage.setItem('sync-project-name', 'Field Notes');
      sessionStorage.setItem('sync-offline', 'true');
      sessionStorage.setItem('sync-captures', JSON.stringify([
        { item: '11111111', path: 'Café.md', operation: 'first', text: 'First device', state: 'synced' },
        { item: '22222222', path: 'Café.md', operation: 'second', text: 'Second device', state: 'synced' },
        { item: '33333333', path: 'Cafe\u0301.md', operation: 'third', text: 'Third device', state: 'synced' },
      ]));
    });
    await page.reload();
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    await page.getByRole('dialog', { name: 'Projects on this device' }).getByRole('button', { name: 'Field Notes', exact: true }).tap();
    const tree = page.getByRole('navigation', { name: 'Project files' });
    if (!await tree.isVisible()) await page.getByRole('button', { name: 'Toggle project sidebar' }).tap();
    const first = tree.getByRole('button', { name: 'Café (sync conflict 11111111)', exact: true });
    const second = tree.getByRole('button', { name: 'Café (sync conflict 22222222)', exact: true });
    await first.waitFor();
    await tree.getByRole('button', { name: 'Cafe\u0301 (sync conflict 33333333)', exact: true }).waitFor();
    await second.tap();
    const editor = page.locator('.cm-content').filter({ hasText: 'Second device' });
    await editor.waitFor();
    await editor.press('End');
    await page.keyboard.insertText(' edited');
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('sync-captures'))[1].text === 'Second device edited');
    if (!await tree.isVisible()) await page.getByRole('button', { name: 'Toggle project sidebar' }).tap();
    await tree.getByRole('button', { name: 'Actions for Café (sync conflict 22222222).md', exact: true }).tap();
    await page.getByRole('menuitem', { name: 'Rename note', exact: true }).tap();
    const rename = page.getByRole('dialog', { name: 'Rename note', exact: true });
    await rename.getByRole('textbox').fill('Second copy');
    await rename.getByRole('button', { name: 'Rename', exact: true }).tap();
    await page.getByRole('tab', { name: 'Second copy', exact: true }).waitFor();
    const copies = await page.evaluate(() => JSON.parse(sessionStorage.getItem('sync-captures')));
    assert.deepEqual(copies.map(({ path, text }) => [path, text]), [
      ['Café.md', 'First device'], ['Second copy.md', 'Second device edited'], ['Cafe\u0301.md', 'Third device'],
    ]);
    if (!await tree.isVisible()) await page.getByRole('button', { name: 'Toggle project sidebar' }).tap();
    await tree.getByRole('button', { name: 'Actions for Cafe\u0301 (sync conflict 33333333).md', exact: true }).tap();
    await page.getByRole('menuitem', { name: 'Merge note into another note', exact: true }).tap();
    const merge = page.getByRole('dialog', { name: 'Merge notes', exact: true });
    await merge.getByLabel('Destination note').selectOption('Café (sync conflict 11111111).md');
    await merge.getByRole('button', { name: 'Merge notes', exact: true }).tap();
    await page.getByRole('tab', { name: 'Café', exact: true }).waitFor();
    const merged = await page.evaluate(() => JSON.parse(sessionStorage.getItem('sync-captures')));
    assert.equal(merged.length, 2);
    assert.match(merged.find(({ item }) => item === '11111111').text, /First device\s+Third device/);
  }, true));

test('mobile Sync keeps note and folder attachments offline once', { timeout: 60_000 }, () =>
  withMobile(async (page, tools) => {
    await page.evaluate(() => {
      sessionStorage.setItem('sync-email', 'mobile@example.com');
      sessionStorage.setItem('sync-unlocked', 'true');
      sessionStorage.setItem('sync-project-name', 'Field Notes');
      sessionStorage.setItem('sync-captures', JSON.stringify([{
        item: 'trip', path: 'Trip.md', operation: 'base', state: 'synced',
        text: '![[Notes/Reference.txt]] [again](Notes/Reference.txt)',
      }]));
    });
    await page.reload();
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    await page.getByRole('dialog', { name: 'Projects on this device' }).getByRole('button', { name: 'Field Notes', exact: true }).tap();
    const tree = page.getByRole('navigation', { name: 'Project files' });
    if (!await tree.isVisible()) await page.getByRole('button', { name: 'Toggle project sidebar' }).tap();
    for (const path of ['Trip.md', 'Notes']) {
      await tree.locator(`[data-tree-path="${path}"]`).click({ button: 'right' });
      await page.getByText('Keep attachments offline', { exact: true }).tap();
      await page.getByText('Attachments available offline: 1').waitFor();
      await page.getByText('Attachments available offline: 1').waitFor({ state: 'hidden' });
    }
    assert.equal(await page.evaluate(() => sessionStorage.getItem('offline-downloads')), '1');
  }, true));

test('mobile Sync reads and edits project settings offline without showing .lode as a note', { timeout: 60_000 }, () =>
  withMobile(async (page, tools) => {
    await page.evaluate(() => {
      sessionStorage.setItem('sync-email', 'mobile@example.com');
      sessionStorage.setItem('sync-unlocked', 'true');
      sessionStorage.setItem('sync-project-name', 'Field Notes');
      sessionStorage.setItem('sync-offline', 'true');
      sessionStorage.setItem('sync-project-settings', JSON.stringify({
        item: 'settings', path: '.lode', operation: 'base', state: 'synced',
        text: JSON.stringify({ format: 'lode-project-settings', version: 1, settings: { appearance: { mode: 'light' } } }),
      }));
    });
    await page.reload();
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    await page.getByRole('dialog', { name: 'Projects on this device' }).getByRole('button', { name: 'Field Notes', exact: true }).tap();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    const tree = page.getByRole('navigation', { name: 'Project files' });
    const toggleTree = page.getByRole('button', { name: 'Toggle project sidebar' });
    if (!await tree.isVisible()) await toggleTree.tap();
    assert.equal(await tree.locator('[data-tree-path=".lode"]').count(), 0);
    await toggleTree.tap();
    await tools.getByRole('button', { name: 'Command palette', exact: true }).tap();
    const palette = page.getByRole('dialog', { name: 'Command palette' });
    await palette.getByRole('combobox', { name: 'Search the command palette' }).fill('>Switch to dark mode');
    await palette.getByRole('option').filter({ hasText: 'Switch to dark mode' }).tap();
    await page.waitForFunction(() => {
      const note = JSON.parse(sessionStorage.getItem('sync-project-settings'));
      return note.state === 'queued' && JSON.parse(note.text).settings.appearance.mode === 'dark';
    });
    await page.evaluate(() => sessionStorage.setItem('race-project-settings', 'true'));
    await tools.getByRole('button', { name: 'Command palette', exact: true }).tap();
    await palette.getByRole('combobox', { name: 'Search the command palette' }).fill('>Switch to light mode');
    await palette.getByRole('option', { name: /^Switch to light mode/ }).tap();
    await page.getByText(/Your edit was saved as a recovery copy/).first().waitFor();
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');

    // The local Sync store can replace the record before the file tree refreshes.
    await page.evaluate(() => {
      const note = JSON.parse(sessionStorage.getItem('sync-project-settings'));
      sessionStorage.removeItem('race-project-settings');
      sessionStorage.setItem('sync-project-settings', JSON.stringify({
        ...note, item: 'replacement-settings', operation: 'replacement', state: 'synced',
      }));
    });
    await tools.getByRole('button', { name: 'Command palette', exact: true }).tap();
    await palette.getByRole('combobox', { name: 'Search the command palette' }).fill('>Switch to light mode');
    await palette.getByRole('option', { name: /^Switch to light mode/ }).tap();
    await page.waitForFunction(() => {
      const note = JSON.parse(sessionStorage.getItem('sync-project-settings'));
      return note.item === 'replacement-settings' && note.state === 'queued' &&
        JSON.parse(note.text).settings.appearance.mode === 'light';
    });
  }, true));

test('mobile Sync runs a cursor round when a peer signals a change', { timeout: 60_000 }, () =>
  withMobile(async (page) => {
    await page.evaluate(() => sessionStorage.setItem('sync-realtime-test', 'true'));
    await page.reload();
    await page.waitForFunction(() => typeof window.wakeFromPeer === 'function');
    const previousTicks = await page.evaluate(() => {
      const count = Number(sessionStorage.getItem('sync-ticks'));
      window.wakeFromPeer();
      return count;
    });
    await page.waitForFunction((previous) => Number(sessionStorage.getItem('sync-ticks')) > previous,
      previousTicks, { timeout: 3000 });
  }, true));

test('mobile Sync opens directly and resolves an offline edit from the original note', { timeout: 60_000 }, () =>
  withMobile(async (page, tools) => {
    const sync = page.getByRole('dialog', { name: 'Lode Sync', exact: true });
    const openSync = () => tools.getByRole('button', { name: 'Lode Sync', exact: true }).tap();
    await openSync();
    await sync.getByLabel('Email address').fill('fixture@example.com');
    await sync.getByRole('button', { name: 'Email me a code' }).tap();
    await sync.getByRole('button', { name: 'Use another email' }).tap();
    assert.equal(await sync.getByLabel('Email address').inputValue(), 'fixture@example.com');
    await sync.getByLabel('Email address').fill('mobile@example.com');
    await sync.getByRole('button', { name: 'Email me a code' }).tap();
    await sync.getByLabel('Six-digit code').fill('123456');
    await sync.getByRole('button', { name: 'Verify and continue' }).tap();
    await sync.getByLabel('Sync passphrase or recovery key').fill('fixture passphrase');
    await sync.getByLabel('Project name on this device').fill('Field Notes');
    await sync.getByRole('button', { name: 'Unlock and open project' }).tap();
    await sync.getByRole('heading', { name: 'Field Notes' }).waitFor();
    await sync.getByRole('button', { name: 'Verify Sync', exact: true }).tap();
    await sync.getByText('Checked 12 cloud records and re-fetched 1. Kept 2 indexed records not listed in the cloud.').waitFor();
    const cloudNote = sync.getByRole('button', { name: 'Notes/Cloud.md', exact: true });
    await cloudNote.tap();
    await sync.getByRole('button', { name: 'Version history' }).tap();
    await sync.getByRole('heading', { name: 'Version history' }).waitFor();
    await sync.getByRole('button', { name: /2026/ }).last().tap();
    await sync.getByRole('region', { name: 'Changes between the two versions' }).getByText('Original phone example.').waitFor();
    await sync.getByRole('button', { name: 'Restore a file version…', exact: true }).tap();
    await sync.getByRole('region', { name: 'Restore a file version' }).getByText(/Save to Notes\/Cloud.md on this phone/).waitFor();
    await sync.getByRole('button', { name: 'Cancel restore' }).tap();
    await sync.getByRole('button', { name: 'Back to note', exact: true }).tap();
    await sync.getByRole('button', { name: 'Back to synced notes' }).tap();
    await sync.getByRole('button', { name: 'Attachments', exact: true }).tap();
    await sync.getByText('Needs internet', { exact: true }).waitFor();
    await sync.getByRole('button', { name: 'Keep offline', exact: true }).tap();
    await sync.getByText('Available offline', { exact: true }).waitFor();
    await page.evaluate(() => {
      sessionStorage.setItem('sync-offline', 'true');
      window.dispatchEvent(new Event('offline'));
    });
    await sync.getByRole('button', { name: 'Notes/Cloud.md', exact: true }).tap();
    const reader = sync.getByRole('article', { name: 'Markdown note' });
    await reader.getByText('Cached on mobile.').waitFor();
    await sync.getByRole('button', { name: 'Edit note' }).tap();
    const editor = sync.getByLabel('Markdown editor', { exact: true });
    const replaceText = async (text) => {
      await editor.press('ControlOrMeta+a');
      await page.keyboard.insertText(text);
    };
    const edited = '# Read offline\n\nOffline phone edit.\n\nKeep this paragraph.\n';
    await replaceText(edited);
    assert.equal(await sync.getByRole('button', { name: 'Close dialog' }).isDisabled(), true);
    await page.keyboard.press('Escape');
    assert.equal(await sync.isVisible(), true);
    await sync.getByRole('button', { name: 'Discard changes and go back' }).tap();
    await reader.getByText('Cached on mobile.').waitFor();
    await sync.getByRole('button', { name: 'Edit note' }).tap();
    await replaceText(edited);
    await sync.getByRole('button', { name: 'Save note' }).tap();
    await sync.getByRole('button', { name: 'Notes/Cloud.md · Queued', exact: true }).waitFor();
    const savedText = await page.evaluate(() => JSON.parse(sessionStorage.getItem('sync-edit')).text);
    assert.equal(savedText, '# Read offline\r\n\nOffline phone edit.\r\n\r\nKeep this paragraph.\n');
    await sync.getByRole('button', { name: 'Quick capture to Inbox' }).tap();
    const capture = sync.getByLabel('New Inbox capture');
    const saveCapture = sync.getByRole('button', { name: 'Save to Inbox' });
    const atLimit = 'é'.repeat(360 * 1024 / 2);
    await capture.fill(atLimit);
    assert.equal(await saveCapture.isEnabled(), true);
    await capture.fill(`${atLimit}é`);
    await sync.getByText(/368,640 UTF-8 bytes.*Shorten this draft/).waitFor();
    assert.equal(await saveCapture.isDisabled(), true);
    await capture.fill('# An offline idea\n\nRead this after restarting.');
    await saveCapture.tap();
    await sync.getByRole('button', { name: 'Inbox/capture-1.md · Queued' }).waitFor();
    await sync.locator('input[type="file"]').setInputFiles({ name: 'Sketch.pdf', mimeType: 'application/pdf', buffer: Buffer.from('fixture PDF') });
    await sync.getByText('Sketch.pdf saved on this device and queued for upload.').waitFor();
    await page.evaluate(() => sessionStorage.setItem('sync-attachment-progress', JSON.stringify({
      uploadedBytes: 6 * 1024 * 1024, totalBytes: 8 * 1024 * 1024,
    })));
    await page.reload();
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    await page.getByRole('dialog', { name: 'Projects on this device' }).getByRole('button', { name: 'Field Notes', exact: true }).tap();
    const workspaceEditor = page.locator('.cm-content').filter({ hasText: 'Offline phone edit.' });
    await workspaceEditor.waitFor();
    const tree = page.getByRole('navigation', { name: 'Project files' });
    const toggleTree = page.getByRole('button', { name: 'Toggle project sidebar' });
    if (!await tree.isVisible()) await toggleTree.tap();
    await tree.getByRole('button', { name: 'Empty synced folder', exact: true }).waitFor();
    const notesFolder = tree.getByRole('button', { name: 'Notes', exact: true });
    if (await notesFolder.getAttribute('aria-expanded') === 'false') await notesFolder.tap();
    await tree.getByRole('button', { name: 'Reference.txt Available offline' }).waitFor();
    await toggleTree.tap();
    await workspaceEditor.press('End');
    await page.keyboard.insertText(' Workspace edit.');
    await page.waitForFunction(() => JSON.parse(sessionStorage.getItem('sync-edit') ?? '{}').text?.includes('Workspace edit.'));
    assert.equal(await page.evaluate(() => atob(JSON.parse(sessionStorage.getItem('sync-attachment-draft')).base64)), 'fixture PDF');
    await openSync();
    const activity = sync.locator('details').filter({ has: page.locator('summary', { hasText: 'Sync activity' }) });
    await activity.getByText('Notes/Cloud.md', { exact: true }).waitFor();
    await activity.getByText('Attachments/fixture/Sketch.pdf', { exact: true }).waitFor();
    await activity.getByText('· Waiting for internet.', { exact: true }).waitFor();
    const transfer = activity.getByRole('progressbar', { name: 'Attachment upload progress' });
    await transfer.waitFor();
    assert.equal(await transfer.getAttribute('value'), String(6 * 1024 * 1024));
    assert.equal(await transfer.getAttribute('max'), String(8 * 1024 * 1024));
    await sync.getByRole('button', { name: 'Sign out on this device' }).tap();
    await sync.getByText('3 changes exist only on this phone.').waitFor();
    await sync.getByRole('button', { name: 'Export local ZIP for Field Notes' }).tap();
    await sync.getByText(/Saved device notes.zip./).waitFor();
    assert.equal(await page.evaluate(() => sessionStorage.getItem('sync-email')), 'mobile@example.com');
    await sync.getByRole('button', { name: 'Cancel sign-out' }).tap();
    await sync.getByRole('button', { name: 'Notes/Cloud.md · Queued', exact: true }).tap();
    await reader.getByText('Offline phone edit.', { exact: false }).waitFor();
    await sync.getByRole('button', { name: 'Back to synced notes' }).tap();
    await sync.getByRole('button', { name: 'Inbox/capture-1.md · Queued' }).tap();
    await reader.getByText('Read this after restarting.').waitFor();
    await sync.getByRole('button', { name: 'Back to synced notes' }).tap();
    await page.evaluate(() => {
      sessionStorage.removeItem('sync-offline');
      window.dispatchEvent(new Event('online'));
    });
    await sync.getByRole('button', { name: 'Inbox/capture-1.md', exact: true }).waitFor();
    assert.equal(await sync.getByRole('button', { name: /^Inbox\// }).count(), 1);
     await sync.getByRole('button', { name: 'Notes/Cloud.md', exact: true }).tap();
     await reader.getByText('Competing desktop edit.').waitFor();
     await sync.getByRole('button', { name: 'Resolve conflict', exact: true }).tap();
     await sync.getByRole('region', { name: 'Changes between the two versions' }).getByText('Offline phone edit.', { exact: false }).waitFor();
     await page.evaluate(() => sessionStorage.setItem('sync-review-stale', 'true'));
     await sync.getByRole('button', { name: 'Keep both', exact: true }).tap();
     await sync.getByRole('alert').getByText('The conflict changed. Reload the versions before resolving it.').waitFor();
     await sync.getByRole('button', { name: 'Reload versions' }).tap();
     await sync.getByRole('region', { name: 'Changes between the two versions' }).getByText('A newer desktop edit.').waitFor();
     await sync.getByRole('button', { name: 'Keep both', exact: true }).tap();
     await reader.getByText('A newer desktop edit.').waitFor();
    await sync.getByRole('button', { name: 'Back to synced notes' }).tap();
    await sync.getByRole('button', { name: 'Notes/Cloud (Recovered).md', exact: true }).tap();
    await reader.getByText('Offline phone edit.').waitFor();
    await sync.getByRole('button', { name: 'Back to synced notes' }).tap();
    await page.evaluate(() => {
      sessionStorage.setItem('sync-offline', 'true');
      window.dispatchEvent(new Event('offline'));
    });
    await sync.getByRole('button', { name: 'New note', exact: true }).tap();
    await sync.getByLabel('Note name', { exact: true }).fill('Phone note');
    await replaceText('Written offline.');
    await sync.getByRole('button', { name: 'Create note' }).tap();
    await reader.getByText('Written offline.').waitFor();
    await sync.getByRole('button', { name: 'Rename', exact: true }).tap();
    await sync.getByLabel('Note path').fill('Renamed.md');
    await sync.getByRole('button', { name: 'Rename note' }).tap();
    await sync.getByText('Renamed.md', { exact: true }).waitFor();
    await sync.getByRole('button', { name: 'Delete…', exact: true }).tap();
    await sync.getByRole('button', { name: 'Delete note everywhere' }).tap();
    await sync.getByRole('button', { name: 'Attachments', exact: true }).tap();
    await sync.getByRole('button', { name: 'Attachments/fixture/Sketch.pdf', exact: true }).waitFor();
    await sync.getByRole('button', { name: 'Notes/Reference.txt', exact: true }).tap();
    await sync.getByRole('link', { name: 'Download Reference.txt' }).waitFor();
    await sync.getByRole('button', { name: 'Back from attachment' }).tap();
    await sync.getByRole('button', { name: 'Remove offline copy' }).tap();
    await sync.getByRole('button', { name: 'Notes/Reference.txt', exact: true }).tap();
    await sync.getByRole('alert').filter({ hasText: 'This attachment needs internet.' }).waitFor();
    await sync.getByRole('button', { name: 'Sign out on this device' }).tap();
    await sync.getByRole('button', { name: 'Sign out', exact: true }).tap();
    await sync.getByLabel('Email address').waitFor();
  }, true));

test('mobile editor tools protect edits, fold items, display mentions and open folder links', { timeout: 90_000 }, () =>
  withMobile(async (page, tools) => {
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    await page.getByRole('button', { name: 'Portable plugin', exact: true }).tap();
    const editor = page.locator('.cm-content');
    await editor.locator('time.date-mention').waitFor();
    const date = await editor.locator('time').getAttribute('datetime');
    assert.equal(new Date(`${date}T12:00:00`).getDay(), 5);
    const lock = page.locator('#mobile-edit-lock');
    await lock.tap();
    await page.locator('.cm-content[contenteditable=false]').waitFor();
    assert.equal(await editor.locator('.cm-live-task').isDisabled(), true);
    await editor.locator('.cm-list-fold').first().tap();
    await editor.locator('.cm-list-fold.is-folded').waitFor();
    assert.doesNotMatch(await editor.textContent(), /Nested detail/);
    assert.match(await editor.textContent(), /Sibling/);
    await editor.locator('.cm-list-fold').first().tap();
    await editor.locator('.cm-list-fold').nth(1).tap();
    assert.doesNotMatch(await editor.textContent(), /Extra paragraph/);
    await lock.tap();
    await page.locator('.cm-content[contenteditable=true]').waitFor();
    assert.equal(await editor.locator('.cm-live-task').isDisabled(), false);
    await lock.tap();
    await page.getByRole('button', { name: 'Command palette', exact: true }).tap();
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>Switch to Read');
    await page.getByRole('option', { name: /^Switch to Read/ }).tap();
    const preview = page.locator('.reading-pane');
    await preview.locator('.list-toggle').first().tap();
    assert.equal(await preview.getByText('Nested detail', {exact:true}).isVisible(), false);
    await preview.locator('.list-toggle').nth(1).tap();
    assert.equal(await preview.getByText('Extra paragraph', {exact:true}).isVisible(), false);
    assert.equal(await preview.locator('time').getAttribute('datetime'), date);
    await preview.getByText('Browse plans').tap();
    await page.locator('#folder-previews').getByText('Trip', {exact:true}).waitFor();
  }, false, 'editor-tools'));

test('mobile floating outline follows edits and dismisses on jump', { timeout: 90_000 }, () =>
  withMobile(async (page, tools) => {
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    await page.getByRole('button', { name: 'Portable plugin', exact: true }).tap();
    const editor = page.locator('.cm-content');
    await editor.tap();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('## Second section');
    await page.locator('.floating-outline-button').tap();
    const panel = page.locator('#floating-outline');
    await panel.getByText('Second section', { exact: true }).waitFor();
    await panel.getByText('Home', { exact: true }).tap();
    await panel.waitFor({ state: 'hidden' });
  }, false, true));

test('mobile plugin retains sandboxed inline syntax and attachment viewers', { timeout: 60_000 }, () =>
  withMobile(async (page, tools) => {
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    const projects = page.getByRole('dialog', { name: 'Projects on this device' });
    await projects.getByRole('button', { name: 'Portable plugin', exact: true }).tap();
    await page.locator('.cm-live-highlight').filter({ hasText: 'Portable syntax' }).waitFor();
    await page.getByRole('button', { name: 'Toggle project sidebar' }).tap();
    await page.getByRole('navigation', { name: 'Project files' }).getByRole('button', { name: 'Sample.log', exact: true }).tap();
    await page.getByText('Portable attachment panel', { exact: true }).waitFor();
  }, false, true));

test('mobile v15 runs inline serializers and cleans up nested render scopes on trust revocation', { timeout: 60_000 }, () =>
  withMobile(async (page, tools) => {
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    await page.getByRole('button', { name: 'Portable plugin', exact: true }).tap();
    const command = async (title) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).tap();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(title);
      await page.getByRole('option', { name: new RegExp(`^${title}`) }).tap();
    };
    const trust = async () => {
      await command('Open community plugins');
      await page.getByRole('button', { name: /^Installed/ }).tap();
      await page.getByRole('list', { name: 'Community plugins' }).getByRole('button', { name: /Portable fixture/ }).tap();
      return page.getByRole('checkbox', { name: 'Grant permission to run with Lode’s app-window privileges' });
    };
    await command('Switch to Read');
    await page.locator('.reading-pane mark strong').getByText('Portable syntax').waitFor();
    assert.equal(await page.evaluate(() => window.pluginActivation), undefined);
    await (await trust()).tap();
    await page.getByRole('dialog', { name: 'Trust this plugin release' }).getByRole('button', { name: 'Trust release' }).tap();
    await page.keyboard.press('Escape');
    const nested = page.locator('[data-portable-depth="2"] .portable-inline strong');
    await nested.getByText('Portable syntax').waitFor();
    await (await trust()).tap();
    await page.keyboard.press('Escape');
    await nested.waitFor({ state: 'detached' });
    await page.waitForFunction(() => window.portableCleanup?.includes('Grandchild.md') && window.portableCleanup?.includes('Child.md'));
    await page.locator('.reading-pane mark strong').getByText('Portable syntax').waitFor();
  }, false, 'markdown'));

test('mobile plugin composes block grammars and scopes serializers and CodeMirror to the trust grant', { timeout: 60_000 }, () =>
  withMobile(async (page, tools) => {
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    await page.getByRole('button', { name: 'Portable plugin', exact: true }).tap();
    const liveBlock = page.locator('.cm-live-block').filter({ hasText: 'Outer content' });
    await liveBlock.locator('strong').getByText('Outer content').waitFor();
    await liveBlock.locator('pre code').getByText('Literal *text*').waitFor();
    assert.equal(await page.evaluate(() => window.pluginActivation), undefined);
    const command = async (title) => {
      await page.getByRole('button', { name: 'Command palette', exact: true }).tap();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(title);
      await page.getByRole('option', { name: new RegExp(`^${title}`) }).tap();
    };
    const settings = async () => {
      await command('Open community plugins');
      await page.getByRole('button', { name: /^Installed/ }).tap();
      await page.getByRole('list', { name: 'Community plugins' }).getByRole('button', { name: /Portable fixture/ }).tap();
      return page.getByRole('checkbox', { name: 'Grant permission to run with Lode’s app-window privileges' });
    };
    await (await settings()).tap();
    await page.getByRole('dialog', { name: 'Trust this plugin release' }).getByRole('button', { name: 'Trust release' }).tap();
    const extension = page.locator('[data-mobile-extension="active"]');
    await extension.waitFor();
    assert.deepEqual(await page.evaluate(() => window.pluginPlatform),
      { platform: 'mobile', sharedWorkspace: true, desktopApi: false });
    assert.equal(await page.evaluate(() => window.pluginActivation.project), null);
    await page.keyboard.press('Escape');

    await liveBlock.locator('[data-fixture-card="true"]').waitFor();
    await command('Switch to Read');
    const readCard = page.locator('.reading-pane [data-fixture-card="true"]');
    await readCard.locator('pre code').getByText('Literal *text*').waitFor();
    assert.equal(await readCard.locator('script').count(), 0);
    assert.equal(await page.evaluate(() => window.badMarkup), undefined);

    await command('Print and export');
    await page.getByRole('button', { name: 'Print or save as PDF' }).tap();
    const print = await (await page.waitForFunction(() => window.printRequest)).jsonValue();
    assert.match(print.html, /data-fixture-card="true"/);
    await page.keyboard.press('Escape');

    await (await settings()).tap();
    await page.keyboard.press('Escape');
    await readCard.waitFor({ state: 'detached' });
    await page.locator('.reading-pane strong').getByText('Outer content').waitFor();
    await command('Switch to Source');
    await page.locator('.cm-content').getByText(': fixture.portable/card wrapper', { exact: false }).waitFor();
    assert.equal(await extension.count(), 0);
  }, false, 'blocks'));

test('mobile plugin evaluates a live inline Bases view after project trust', { timeout: 45_000 }, () =>
  withMobile(async (page, tools) => {
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    await page.getByRole('button', { name: 'Portable plugin', exact: true }).tap();
    const embed = page.getByRole('region', { name: 'Embedded base' });
    await embed.getByRole('alert').filter({ hasText: 'fixture.portable:count' }).waitFor();
    await page.getByRole('button', { name: 'Command palette', exact: true }).tap();
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('Open community plugins');
    await page.getByRole('option', { name: /^Open community plugins/ }).tap();
    await page.getByRole('button', { name: /^Installed/ }).tap();
    await page.getByRole('list', { name: 'Community plugins' }).getByRole('button', { name: /Portable fixture/ }).tap();
    await page.getByRole('checkbox', { name: 'Grant permission to run with Lode’s app-window privileges' }).tap();
    await page.getByRole('dialog', { name: 'Trust this plugin release' }).getByRole('button', { name: 'Trust release' }).tap();
    await page.keyboard.press('Escape');
    await embed.getByText('Mobile result 42', { exact: true }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.pluginPlatform),
      { platform: 'mobile', sharedWorkspace: true, desktopApi: false });
  }, false, 'bases'));

test('mobile plugin exposes external folders and secrets after their individual project grants', { timeout: 45_000 }, () =>
  withMobile(async (page, tools) => {
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    await page.getByRole('button', { name: 'Portable plugin', exact: true }).tap();
    await page.getByRole('button', { name: 'Command palette', exact: true }).tap();
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('Open community plugins');
    await page.getByRole('option', { name: /^Open community plugins/ }).tap();
    await page.getByRole('button', { name: /^Installed/ }).tap();
    await page.getByRole('list', { name: 'Community plugins' }).getByRole('button', { name: /Portable fixture/ }).tap();
    await page.getByRole('checkbox', { name: 'Grant permission to run with Lode’s app-window privileges' }).tap();
    await page.getByRole('dialog', { name: 'Trust this plugin release' }).getByRole('button', { name: 'Trust release' }).tap();
    await page.waitForFunction(() => window.pluginPlatformApi);
    assert.equal(await page.evaluate(() => !!window.pluginPlatformApi.externalFolders || !!window.pluginPlatformApi.secrets), false);
    const folders = page.getByRole('checkbox', { name: 'Grant permission to read folders outside the project' });
    await folders.tap();
    await page.getByRole('checkbox', { name: 'Grant permission to read, save, and delete credentials' }).tap();
    await page.waitForFunction(() => window.pluginPlatformApi?.externalFolders && window.pluginPlatformApi?.secrets);
    const result = await page.evaluate(async () => {
      const api = window.pluginPlatformApi;
      const folder = await api.externalFolders.request();
      window.fixtureExternalFolder = folder;
      const [entry] = await folder.entries();
      const data = new TextDecoder().decode(await folder.read(entry.name));
      await api.secrets.set('test-token', 'private value');
      const secret = await api.secrets.get('test-token');
      await api.secrets.remove('test-token');
      return { data, secret, removed: await api.secrets.get('test-token'), desktop: Boolean(api.cli || api.protocol || api.backgroundJobs),
        project: window.pluginActivation.project };
    });
    assert.deepEqual(result, { data: 'External sample', secret: 'private value', removed: null, desktop: false,
      project: '/private/Projects/Portable plugin' });
    await folders.tap();
    await page.waitForFunction(() => !window.pluginPlatformApi?.externalFolders);
    await assert.rejects(page.evaluate(() => window.fixtureExternalFolder.entries()), /session has ended/);
  }, false, 'platform'));

test('mobile plugin reads link destinations and source ranges with vault read access', { timeout: 45_000 }, () =>
  withMobile(async (page, tools) => {
    await tools.getByRole('button', { name: 'Open project', exact: true }).tap();
    await page.getByRole('button', { name: 'Portable plugin', exact: true }).tap();
    await page.getByRole('button', { name: 'Command palette', exact: true }).tap();
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('Inspect project link');
    await page.getByRole('option', { name: /^Inspect project link/ }).tap();
    const metadata = await (await page.waitForFunction(() => window.vaultMetadata)).jsonValue();
    assert.deepEqual(metadata.positions.embeds, [{
      from: 8, to: 23, target: 'Sample.log', wiki: true, label: 'Sample.log',
      destination: { path: 'Sample.log', kind: 'attachment', fragment: '' },
    }]);
  }, false, 'vault'));
