import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { checkCanvasEditing, checkCanvasFileCards, checkCanvasPng, checkGraphAndBoard, checkSessionMap, trackWebGL } from './visual-workspace-browser.mjs';
import { checkProjectGit } from './project-git-browser.mjs';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

async function fixturePackage(path) {
  if (!path) return null;
  const bytes = await readFile(path);
  return { ...JSON.parse(bytes), sha256: createHash('sha256').update(bytes).digest('hex') };
}

const gitOnly = process.env.LODE_TEST_PROJECT_GIT_ONLY === '1';
const canvasOnly = process.env.LODE_TEST_CANVAS_ONLY === '1';
const graphOnly = process.env.LODE_TEST_VISUAL_WORKSPACE_GRAPH_ONLY === '1';
const sessionOnly = process.env.LODE_TEST_VISUAL_WORKSPACE_SESSION_ONLY === '1';
test(sessionOnly ? 'Visual Workspace records followed links and reopens a previous branch'
  : canvasOnly ? 'Visual Workspace creates and edits project Canvas files'
  : gitOnly ? 'Project Git restores revisions, resolves conflicts, and commits saved note edits'
  : graphOnly ? 'Visual Workspace opens project, local, and saved graph bookmarks'
  : 'project palette opens Bases and scoped views from installed official plugins', { timeout: 120_000 }, async () => {
  const [visual, git] = await Promise.all([
    fixturePackage(process.env.LODE_TEST_VISUAL_WORKSPACE_PACKAGE),
    fixturePackage(process.env.LODE_TEST_PROJECT_GIT_PACKAGE),
  ]);
  const gitReadOnly = process.env.LODE_TEST_PROJECT_GIT_READ_ONLY === '1';
  const editableCanvas = visual?.manifest.permissions.includes('attachments:write');
  const convertNotes = visual?.manifest.permissions.includes('vault:write');
  if (gitOnly && !git) throw new Error('Set LODE_TEST_PROJECT_GIT_PACKAGE to the built package.');
  if (canvasOnly && !editableCanvas) throw new Error('Set LODE_TEST_VISUAL_WORKSPACE_PACKAGE to a Canvas editing build.');
  if ((graphOnly || sessionOnly) && !visual) throw new Error('Set LODE_TEST_VISUAL_WORKSPACE_PACKAGE to the built package.');
  const outDir = process.env.LODE_TEST_BASES_DIST;
  const server = outDir ? await preview({ build: { outDir }, preview: { port: 0 } })
    : await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch({
      ...(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' }),
      args: visual ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [],
    });
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 } });
    page.setDefaultTimeout(15_000);
    const noteCards = canvasOnly && visual.manifest.permissions.includes('vault:modify');
    const noteCardsReadOnly = process.env.LODE_TEST_CANVAS_READ_ONLY === '1';
    // A tenth of a second of silent 8 kHz mono PCM.
    const wave = Buffer.alloc(844, 128);
    Buffer.from('524946464403000057415645666d74201000000001000100401f0000401f0000010008006461746120030000', 'hex').copy(wave);
    if (noteCards) await page.route('**/__media/**', (route) => route.fulfill({ contentType: 'audio/wav', body: wave }));
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    if (visual) await page.addInitScript(trackWebGL);
    await page.addInitScript(({ visual, git, gitReadOnly, noteCards, noteCardsReadOnly, sessionOnly, wave }) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const fence = String.fromCharCode(96).repeat(3);
      const root = 'C:/Bases smoke';
      const encoder = new TextEncoder();
      const decoder = new TextDecoder();
      const plugin = {
        manifest: { id: 'fixture.data', name: 'Data Fixture', version: '1.0.0', apiVersion: 15, permissions: ['app:trusted'] },
        sha256: 'b'.repeat(64), repository: null, catalog: null, previousVersion: null, blocked: false, settings: {},
      };
      const packages = [visual, git].filter(Boolean);
      const official = packages.map(({ manifest, sha256 }) => ({
        manifest, sha256, repository: 'lode-notes/official-plugins', catalog: 'lode-notes/official-plugins',
        official: true, blocked: false, settings: {},
      }));
      if (visual) {
        localStorage.setItem('lode.graph-colors.v1.' + JSON.stringify(root),
          JSON.stringify([{ query: 'tag:#project', color: '#5989d8' }]));
        localStorage.setItem('lode.keyboard.v1', JSON.stringify({ overrides: { 'property-board': 'Mod+Alt+F8' } }));
      }
      localStorage.setItem('lode.community-plugin-grants.v1', JSON.stringify([
        { project: root, id: plugin.manifest.id, fingerprint: plugin.sha256, permissions: ['app:trusted'] },
        ...official.map(({ manifest, sha256 }) => ({ project: root, id: manifest.id, fingerprint: sha256,
          permissions: gitReadOnly && manifest.id === git?.manifest.id
            ? manifest.permissions.filter((permission) => ['app:trusted', 'vault:read', 'attachments:read'].includes(permission))
            : noteCardsReadOnly && manifest.id === visual?.manifest.id
              ? manifest.permissions.filter((permission) => permission !== 'vault:modify' && permission !== 'vault:write')
              : manifest.permissions })),
      ]));
      const data = new Map(Object.entries({
        '00 Dashboard.md': '# Dashboard\n\n![[Budget.base#Budget]]\n\n' + fence + 'dataview\nLIST price WHERE price > 0 SORT price DESC\n' + fence
          + '\n\n' + fence + 'dataview\nTASK WHERE contains(text, "draft")\n' + fence
          + '\n\n' + fence + 'dataview\nCALENDAR due\n' + fence
          + '\n\n![[Budget.base#Live]]\n\n' + fence + 'base\nfilters: price > 0\nviews:\n  - type: fixture.data:report\n    name: Inline report\n    order: [note.price]\n' + fence
          + '\n\n![[Planning.canvas]]\n',
        'Atlas.md': '---\r\nstatus: Active # preserve\r\nprice: 4\r\nqty: 3\r\ndue: 2026-12-21\r\n---\r\n# Atlas\r\n\r\n- [ ] Review draft\r\n',
        'Cedar.md': '---\nstatus: Active\nprice: 5\nqty: 2\ntags: [project]\ndue: 2026-12-21\n---\n# Cedar\n\n[[Atlas]] [[Missing plan#Outline|Plan]]\n',
        'Calendar follow-up.md': 'due:: 2027-04-10\n',
        'Tag - project.md': '---\naliases: ["#project"]\nlode-tag-schema:\n  extends: [collection]\n  fields:\n    Review Status: [Planned, In review, Done]\n---\n',
        'Tag - collection.md': '---\naliases: ["#collection"]\nlode-tag-schema:\n  fields: {Review Date: date}\n---\n',
        'Planning.canvas': JSON.stringify({ metadata: { vendor: 'fixtures' }, nodes: [
          { id: 'group', type: 'group', x: -240, y: -120, width: 540, height: 240, label: 'Launch plan', color: '5' },
          { id: 'text', type: 'text', x: -220, y: -80, width: 210, height: 160, text: '# Milestones\n\n' + 'Progress update\n\n'.repeat(16) },
          { id: 'file', type: 'file', x: 60, y: -80, width: 210, height: 160, file: 'Atlas.md', subpath: '#Atlas', metadata: { keep: true } },
        ], edges: [{ id: 'review', fromNode: 'text', toNode: 'file', label: 'Review' }] }),
        'Templates/Standup.md': 'Standup for {{title}}\n',
        'Budget.base': 'filters: price > 0\nformulas:\n  total: price * qty\nviews:\n  - type: table\n    name: Budget\n    order: [file.name, note.price, formula.total]\n    groupBy: {property: note.status}\n    summaries: {formula.total: Sum}\n',
      }).map(([path, text]) => [root + '/' + path, encoder.encode(text)]));
      if (sessionOnly) {
        data.set(root + '/Starting point.md', encoder.encode('# Starting point\n\n[[Cedar]] · [Follow-up](Calendar%20follow-up.md)'));
      }
      if (noteCards) {
        const files = ['Canvas card note.md', 'Card image.svg', 'Card audio.wav'];
        const nodes = files.map((file, index) => ({
          id: `card-${index}`, type: 'file', file, x: index * 340, y: 0, width: 320, height: 280,
          ...(index === 0 ? { subpath: '#Plan' } : {}),
        }));
        const fixtures = {
          'Card content.canvas': JSON.stringify({ nodes, edges: [] }),
          'Canvas card note.md': '---\r\nstatus: Draft # keep\r\n---\r\n# Plan\r\n\r\nA **focused** paragraph. ^focus\r\n\r\n# Elsewhere\r\n\r\nOutside the target.\r\n',
          'Card image.svg': '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="teal"/></svg>',
        };
        for (const [name, text] of Object.entries(fixtures)) data.set(root + '/' + name, encoder.encode(text));
        data.set(root + '/Card audio.wav', new Uint8Array(wave));
      }
      const opened = new Map();
      let handle = 0;
      const metadata = (path) => {
        if (path === root + '/Templates') return { isDirectory: true, isFile: false, isSymlink: false };
        if (!data.has(path)) throw new Error('Missing file ' + path);
        return { isFile: true, isDirectory: false, isSymlink: false,
          size: data.get(path).length, mtime: '2026-02-01T00:00:00Z', birthtime: '2026-01-01T00:00:00Z' };
      };
      const staged = new Set();
      const dirty = new Set(['Atlas.md', 'Cedar.md']);
      const revisions = new Map();
      let merging = false;
      let conflictPath;
      let gitToken;
      const syncTarget = { branch: 'main', upstream: 'origin/main', remote: 'origin',
        remoteRef: 'refs/heads/main', trackingRef: 'refs/remotes/origin/main', url: 'https://example.test/notes.git' };
      const assertRemote = (remote) => { if (remote !== syncTarget.url) throw new Error('Unexpected clone remote'); };
      window.fixture = {
        gitActions: [],
        seedLegacySchedule: () => {
          const key = 'lode.project-git-schedule.v1:' + root;
          const value = JSON.stringify({
            target: { ...syncTarget, url: 'https://example.test/old.git' },
            direction: 'pullOnly', minutes: 60, lastPush: { at: Date.now(), commit: 'e'.repeat(40) },
          });
          localStorage.setItem(key, value);
          window.dispatchEvent(new StorageEvent('storage', { key, newValue: value }));
        },
        savedBackup: () => JSON.parse(localStorage.getItem('lode.project-git-backup.v1:' + root)),
        gitImports: [],
        pngExport: { cancel: true, destination: '', text: [] },
        bytes: (path) => [...data.get(path) ?? []],
        read: (name) => decoder.decode(data.get(root + '/' + name)),
        write: (name, source) => data.set(root + '/' + name, encoder.encode(source)),
        startGitConflict: () => {
          merging = true;
          conflictPath = 'Atlas.md';
          dirty.add(conflictPath);
          window.fixture.write(conflictPath, '# Atlas\n\n<<<<<<< HEAD\nLocal notes\n=======\nIncoming notes\n>>>>>>> incoming\n');
        },
      };
      const fillText = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.fillText = function (text, ...args) {
        if (!this.canvas.isConnected) window.fixture.pngExport.text.push(text);
        return fillText.call(this, text, ...args);
      };
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        convertFileSrc: (path, scheme) => `${location.origin}/__media/${scheme}/${encodeURIComponent(path)}`,
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        invoke: async (command, args = {}) => {
          const { path, rid } = args;
          switch (command) {
            case 'select_project_folder': return root;
            case 'list_git_clone_branches': {
              assertRemote(args.remote);
              return { defaultBranch: 'main', branches: ['main', 'release/v2'] };
            }
            case 'clone_git_project': {
              assertRemote(args.remote);
              if (args.branch !== 'release/v2' || args.source !== root) throw new Error('Expected the selected branch and local project');
              data.set(root + '-clone/Remote.md', encoder.encode('# Remote'));
              return root + '-clone';
            }
            case 'preview_git_import': {
              if (args.source !== root || args.destination !== root + '-clone') throw new Error('Expected scoped project paths');
              return { identical: 1, files: [
                { path: 'Local.md', destination: 'Local.md', digest: 'new', collision: false },
                { path: 'Remote.md', destination: 'Recovered local files/Remote.md', digest: 'collision', collision: true },
              ] };
            }
            case 'recover_git_history': {
              if (args.source !== root || args.destination !== root + '-clone') throw new Error('Expected scoped project paths');
              return 2;
            }
            case 'apply_git_import': {
              if (args.source !== root || args.destination !== root + '-clone') throw new Error('Expected scoped project paths');
              window.fixture.gitImports.push(args.selected);
              return args.selected.length;
            }
            case 'plugin:path|join': return args.paths.join('/').replace(/\\/g, '/');
            case 'plugin:event|listen': return 1;
            case 'plugin:dialog|save':
              if (window.fixture.pngExport.cancel) return null;
              return window.fixture.pngExport.destination = `C:/Exports/${args.options.defaultPath}`;
            case 'plugin:fs|exists': return path === root || path === root + '-clone' || path === root + '/Templates' || data.has(path);
            case 'plugin:fs|read_dir': return [...data.keys()].filter((key) => key.startsWith(path + '/'))
              .map((key) => key.slice(path.length + 1)).filter((name) => !name.includes('/'))
              .map((name) => ({ name, isFile: true, isDirectory: false, isSymlink: false }))
              .concat(path === root ? [{ name: 'Templates', isFile: false, isDirectory: true, isSymlink: false }] : []);
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return metadata(path);
            case 'plugin:fs|fstat': return metadata(opened.get(rid).path);
            case 'plugin:fs|read_file': return [...data.get(path)];
            case 'plugin:fs|open':
              if (args.options?.createNew) {
                if (data.has(path)) throw new Error('File exists');
                data.set(path, new Uint8Array());
              }
              if (path === window.fixture.pngExport.destination && args.options?.create && args.options?.truncate) {
                data.set(path, new Uint8Array());
              }
              metadata(path);
              opened.set(++handle, { path, at: 0 });
              return handle;
            case 'plugin:fs|read': {
              const file = opened.get(rid);
              const bytes = data.get(file.path).slice(file.at, file.at + args.len);
              file.at += bytes.length;
              const count = new Uint8Array(8);
              new DataView(count.buffer).setBigUint64(0, BigInt(bytes.length));
              return [...bytes, ...count];
            }
            case 'plugin:fs|write': {
              const file = opened.get(rid);
              const prior = data.get(file.path);
              const next = new Uint8Array(prior.length + args.data.length);
              next.set(prior);
              next.set(args.data, prior.length);
              data.set(file.path, next);
              return args.data.length;
            }
            case 'plugin:resources|close': opened.delete(rid); return;
            case 'plugin:fs|remove': data.delete(path); return;
            case 'save_project_text': {
              const current = new TextDecoder('utf-8', { ignoreBOM: true }).decode(data.get(path));
              if (current !== args.previous) return current;
              data.set(path, encoder.encode(args.markdown));
              return null;
            }
            case 'move_project_file': {
              const { source, destination } = args;
              metadata(source);
              if (data.has(destination) || destination === root + '/Templates') throw new Error('A file or folder with that name already exists.');
              data.set(destination, data.get(source));
              data.delete(source);
              return;
            }
            case 'plugin:fs|rename':
              data.set(args.newPath, data.get(args.oldPath));
              data.delete(args.oldPath);
              return;
            case 'project_git_badges': {
              if (!git || args.roots.some((project) => project !== root)) throw new Error('Unexpected Git badge root');
              return { [root]: {
                label: args.includeChanges ? syncTarget.branch : 'worktree/review', detached: false,
                sync: args.includeSync ? { state: dirty.size ? 'unsynced' : 'synced', upstream: syncTarget.trackingRef } : undefined,
                changes: args.includeChanges ? [...dirty].map((path) => ({
                  path, staged: staged.has(path) ? 'M' : null, unstaged: path === conflictPath ? 'U' : staged.has(path) ? null : 'M',
                })) : [],
              } };
            }
            case 'community_native_git': {
              if (args.token !== gitToken || 'root' in args) throw new Error('Git request escaped its project session');
              const action = args.action;
              window.fixture.gitActions.push(action);
              if (action.kind === 'status') return {
                branch: 'main', head: 'a'.repeat(40), upstream: 'origin/main', ahead: 1, behind: 0,
                merging, inProgress: merging, indexKey: merging ? 'reviewed-merge' : 'reviewed',
                changes: [...dirty].map((path) => ({ path, index: path === conflictPath ? 'U' : staged.has(path) ? 'M' : '.',
                  worktree: path === conflictPath ? 'U' : staged.has(path) ? '.' : 'M', conflict: path === conflictPath, submodule: false })),
              };
              if (action.kind === 'conflict' && action.path === conflictPath) {
                const working = window.fixture.read(conflictPath);
                return { path: conflictPath, key: 'conflict:' + working, working, base: '# Atlas\n',
                  ours: '# Atlas\n\nLocal notes\n', theirs: '# Atlas\n\nIncoming notes\n', markerSize: 7 };
              }
              if (action.kind === 'resolveConflict' && !gitReadOnly && action.path === conflictPath &&
                action.key === 'conflict:' + window.fixture.read(conflictPath) && action.resolution.kind === 'text') {
                window.fixture.write(conflictPath, action.resolution.markdown);
                staged.add(conflictPath);
                conflictPath = undefined;
                return null;
              }
              if (action.kind === 'commitMerge' && !gitReadOnly && merging && !conflictPath && action.indexKey === 'reviewed-merge') {
                merging = false;
                for (const path of staged) dirty.delete(path);
                staged.clear();
                return 'ccccccc';
              }
              if (action.kind === 'diff') {
                const diff = { text: `+Changed ${action.path}`, truncated: false };
                if (action.includeRevision) {
                  if (!revisions.has(action.path)) {
                    const note = window.fixture.read(action.path);
                    const newline = note.match(/\r\n|\r|\n/u)?.[0] ?? '\n';
                    revisions.set(action.path, `${note}${newline}Historical content.${newline}`);
                  }
                  diff.revision = revisions.get(action.path);
                }
                return diff;
              }
              if (action.kind === 'history') return [{ id: 'a'.repeat(40), shortId: 'aaaaaaa', author: 'Test',
                date: '2026-01-01T00:00:00Z', subject: 'Edited Atlas' }, { id: 'b'.repeat(40), shortId: 'bbbbbbb',
                author: 'Test', date: '2025-12-30T00:00:00Z', subject: 'Created Atlas', path: 'Old Atlas.md' }];
              if (action.kind === 'recoveredRefs') return [{ id: 'b'.repeat(40), label: 'drafts', snapshot: 'c'.repeat(64),
                reference: 'refs/lode-recovery/' + 'c'.repeat(64) + '/heads/drafts' }];
              if (action.kind === 'commitFiles') return [{ path: 'Atlas.md', status: 'M' }, { path: 'Cedar.md', status: 'M' }];
              if (action.kind === 'stage') { staged.add(action.path); return null; }
              if (action.kind === 'unstage') { staged.delete(action.path); return null; }
              if (action.kind === 'commit' && action.indexKey === 'reviewed') {
                for (const path of staged) dirty.delete(path);
                staged.clear();
                return 'bbbbbbb';
              }
              if (action.kind === 'autoCommit' && !gitReadOnly && action.branch === 'main') {
                for (const { path } of action.notes) dirty.delete(path);
                return 'ddddddd';
              }
              if (action.kind === 'syncTarget' || action.kind === 'scheduleTarget') return syncTarget;
              if (action.kind === 'scheduledSync' && !gitReadOnly) {
                if (JSON.stringify(action.target) !== JSON.stringify(syncTarget)) throw new Error('Scheduled Git destination changed');
                return window.fixture.gitScheduleResult ?? { status: 'complete', message: 'Pushed local commits.', remoteHead: 'a'.repeat(40), pushed: true };
              }
              if (action.kind === 'publishPreview' && !gitReadOnly) return {
                target: syncTarget, localHead: 'a'.repeat(40), remoteHead: 'b'.repeat(40),
                changes: 'M\tAtlas.md', ignored: ['private.md'],
                review: { local: [{ id: 'a'.repeat(40), shortId: 'aaaaaaa', subject: 'Review the notes' }], upstream: [] },
              };
              if (action.kind === 'publish' && !gitReadOnly && action.localHead === 'a'.repeat(40) && action.remoteHead === 'b'.repeat(40)) {
                return { status: 'complete', message: 'Published reviewed commits.', remoteHead: 'c'.repeat(40), pushed: true };
              }
              if (action.kind === 'sync') {
                if (window.fixture.gitSyncFailure) throw new Error('Remote is unreachable.');
                return { status: 'complete', message: 'Pushed local commits.', remoteHead: 'd'.repeat(40), pushed: true };
              }
              throw new Error(`Unexpected Git action ${action.kind}`);
            }
            case 'lode_sync_beta_available': return true;
            case 'lode_sync_account': return { signedIn: true, email: null, usage: null };
            case 'lode_sync_project':
              if (args.action.type === 'catalog') return { state: 'linked', projectId: 'fixture', paused: true, uploadApproved: true };
              return null;
            case 'community_settings': return { enabled: true, safeMode: false,
              defaultRepository: 'fixture/catalog', officialRepository: 'lode-notes/official-plugins' };
            case 'community_plugins': return [plugin, ...official];
            case 'community_catalog': return { stale: false, plugins: [16, 15].map((apiVersion) => ({
              id: 'fixture.listed', name: 'Catalog fixture', author: 'Example', description: 'Catalog package',
              apiVersion, repository: 'fixture/listed', version: `${apiVersion}.0.0`, sha256: String(apiVersion).repeat(32),
            })) };
            case 'community_activate_webview':
              {
                const bundle = packages.find(({ manifest }) => manifest.id === args.id);
                if (bundle) {
                  if (git && args.id === git.manifest.id) {
                    if (args.project !== root || args.projectGrants.includes('attachments:write') === gitReadOnly) {
                      throw new Error('Missing scoped Project Git grant');
                    }
                    gitToken = args.token;
                  }
                  const load = new Function('lodeCodeMirror', bundle.webview + '\nreturn LodeWebviewPlugin;');
                  window.dispatchEvent(new CustomEvent('lode:trusted-plugin:' + args.token, { detail: load }));
                  return;
                }
              }
              window.dispatchEvent(new CustomEvent('lode:trusted-plugin:' + args.token, { detail: () => ({
                activate(api) {
                  window.fixture.api = api;
                  window.fixture.unregisterFormula = api.bases.registerFormula('twice', ([value]) => value * 2);
                  window.fixture.unregisterView = api.bases.registerView('report', {
                    title: 'Live report',
                    options: [{ id: 'heading', label: 'Report heading', type: 'text', default: 'Report' },
                      { id: 'show-total', label: 'Show total', type: 'checkbox', default: true }],
                    mount(element, context) {
                      element.dataset.report = context.path ?? 'inline';
                      element.dataset.mount = String(window.fixture.mounts = (window.fixture.mounts ?? 0) + 1);
                      context.subscribe((snapshot) => {
                        if (snapshot) {
                          const rows = snapshot.readRows(0, 2).map(({ values, errors }) => errors[snapshot.columns[0].id] ?? values[0]);
                          element.textContent = [snapshot.name, snapshot.options.heading, rows.join(', '),
                            snapshot.options['show-total'] ? snapshot.total : 'hidden'].join(' | ');
                        }
                      });
                      return () => { window.fixture.unmounted = (window.fixture.unmounted ?? 0) + 1; };
                    },
                  });
                  api.graph.registerNodeColor('accent', ({ id }) => id === 'Atlas.md' ? '#225588' : null);
                  window.fixture.unregisterLayout = api.graph.registerLayout('column', 'Plugin column', ({ nodes }) =>
                    nodes.map(({ id }, index) => ({ id, x: 0, y: index * 55 })));
                },
              }) }));
              return;
            default: return null;
          }
        },
      };
    }, { visual, git, gitReadOnly, noteCards, noteCardsReadOnly, sessionOnly, wave: [...wave] });
    await page.goto(server.resolvedUrls.local[0], { timeout: 45_000 });
    await page.getByRole('button', { name: 'Open project', exact: true }).click();
    await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
    const run = async (name) => {
      await page.keyboard.press('Control+Shift+P');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name).catch(async (error) => {
        const dialog = await page.locator('dialog[open]').allTextContents();
        throw new Error(`Could not open the palette for “${name}”. ${JSON.stringify({ dialog, errors })}`, { cause: error });
      });
      await page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(name, { exact: true })) }).click();
    };
    const embed = page.getByRole('region', { name: 'Embedded base', exact: true }).filter({ has: page.getByRole('table', { name: 'Budget' }) });
    await embed.getByRole('table', { name: 'Budget' }).getByText('Sum: 22', { exact: true }).waitFor();
    if (sessionOnly) {
      await checkSessionMap(page, run);
      assert.deepEqual(errors, []);
      return;
    }
    if (graphOnly) {
      await checkGraphAndBoard(page, false);
      assert.deepEqual(errors, []);
      return;
    }
    if (canvasOnly) {
      await run('Open Canvas · Planning');
      await checkCanvasPng(page);
      await checkCanvasEditing(page, run, convertNotes, noteCardsReadOnly).catch((error) => {
        assert.deepEqual(errors, [], `Canvas browser errors before ${error.message}`);
        throw error;
      });
      if (noteCards) await checkCanvasFileCards(page, run, noteCardsReadOnly);
      assert.deepEqual(errors, []);
      return;
    }
    if (gitOnly) {
      await page.locator('.vault-tree [data-tree-path="Atlas.md"]').getByRole('img', { name: 'Working tree: Modified' }).waitFor();
      assert.equal(await page.locator('.vault-tree [data-tree-path="00 Dashboard.md"]').getByRole('img', { name: 'Working tree: Modified' }).count(), 0);
      await page.getByRole('button', { name: 'Open project', exact: true }).click();
      const badgesPicker = page.getByRole('dialog', { name: 'Open project' });
      await badgesPicker.locator('.current-project').getByTitle('Git branch: worktree/review').waitFor();
      await badgesPicker.getByRole('button', { name: 'Recent projects', exact: true }).click();
      await badgesPicker.getByRole('region', { name: 'Recent projects' }).getByTitle('Git branch: worktree/review').waitFor();
      await badgesPicker.getByRole('button', { name: 'Close dialog' }).click();
      const status = page.locator('#panel-files .files-git-status');
      const setGitStatus = async (enabled) => {
        await run('Open settings');
        await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Project files', exact: true }).click();
        await page.getByRole('switch', { name: 'Show Git sync status in Files' }).setChecked(enabled);
        await page.getByRole('button', { name: 'Close dialog' }).click();
      };
      assert.equal(await status.count(), 0);
      await setGitStatus(true);
      await status.getByText('Git: Unsynced changes', { exact: true }).waitFor();
      await page.locator('.vault-tree [data-tree-path="Atlas.md"]').click();
      await page.locator('.document-pane[data-active] .cm-content').filter({ hasText: 'Atlas' }).focus();
      await checkProjectGit(page, gitReadOnly, status);
      await setGitStatus(false);
      await status.waitFor({ state: 'detached' });
      if (!gitReadOnly) {
        await page.getByRole('button', { name: 'Open project', exact: true }).click();
        const picker = page.getByRole('dialog', { name: 'Open project' });
        await picker.getByRole('button', { name: 'Clone and bring local files…' }).click();
        await picker.getByLabel('Git remote').fill('https://example.test/notes.git');
        await picker.getByRole('button', { name: 'List branches' }).click();
        await picker.getByRole('option', { name: 'Remote default · main', exact: true }).waitFor({ state: 'attached' });
        await picker.getByRole('combobox', { name: 'Branch' }).selectOption('release/v2');
        await picker.getByRole('button', { name: 'Clone and review files…' }).click();
        const review = picker.getByRole('region', { name: 'Local files to bring' });
        await review.getByText('1 identical files skipped').waitFor();
        await review.getByRole('button', { name: 'Recover Git history', exact: true }).click();
        await review.getByText('Commit history recovered. Open Recovered history in Project Git.').waitFor();
        assert.equal(await review.getByRole('checkbox', { name: 'Local.md', exact: true }).isChecked(), true);
        const collision = review.getByRole('checkbox', { name: /Remote.md/ });
        assert.equal(await collision.isChecked(), false);
        await collision.check();
        await review.getByRole('button', { name: 'Copy 2 files and open' }).click();
        await page.waitForFunction(() => window.fixture.gitImports.length === 1);
        const [selected] = await page.evaluate(() => window.fixture.gitImports);
        assert.deepEqual(selected.map(({ destination }) => destination), ['Local.md', 'Recovered local files/Remote.md']);
      }
      assert.deepEqual(errors, []);
      return;
    }
    await page.locator('.vault-tree [data-tree-path="Atlas.md"]').click();
    await page.getByRole('tab', { name: 'Backlinks', exact: true }).click();
    await page.locator('.link-occurrence').filter({ hasText: 'Planning.canvas' }).click();
    await page.getByRole('tab', { name: 'Planning.canvas', exact: true, selected: true }).waitFor();
    await page.locator('.vault-tree [data-tree-path="00 Dashboard.md"]').click();

    const dataview = page.getByRole('region', { name: 'Embedded Dataview' });
    await dataview.filter({ hasNot: page.getByRole('table', { name: 'Dataview calendar' }) })
      .getByRole('button', { name: 'Cedar', exact: true }).waitFor();
    const task = dataview.getByRole('checkbox', { name: 'Review draft' });
    const beforeTask = await page.evaluate(() => window.fixture.read('Atlas.md'));
    await task.click();
    await page.waitForFunction(() => window.fixture.read('Atlas.md').includes('- [x] Review draft'));
    assert.equal(await page.evaluate(() => window.fixture.read('Atlas.md')), beforeTask.replace('[ ] Review draft', '[x] Review draft'));
    await task.click();
    await page.waitForFunction(() => window.fixture.read('Atlas.md').includes('- [ ] Review draft'));
    assert.equal(await page.evaluate(() => window.fixture.read('Atlas.md')), beforeTask);
    await page.evaluate((source) => window.fixture.write('Atlas.md', source + '\r\nExternal edit.\r\n'), beforeTask);
    await task.click();
    await dataview.getByRole('alert').filter({ hasText: 'source note changed' }).waitFor();
    assert.equal(await task.isChecked(), false);
    assert.equal(await page.evaluate(() => window.fixture.read('Atlas.md')), beforeTask + '\r\nExternal edit.\r\n');
    await page.evaluate((source) => window.fixture.write('Atlas.md', source), beforeTask);
    const calendar = dataview.filter({ has: page.getByRole('table', { name: 'Dataview calendar' }) });
    await calendar.getByLabel('Calendar month').fill('2026-12');
    await calendar.getByRole('button', { name: /2 notes/u }).click();
    await calendar.getByRole('list', { name: 'Notes for 2026-12-21' }).getByRole('button', { name: 'Cedar' }).waitFor();
    await calendar.getByRole('button', { name: 'Next month with results' }).click();
    await calendar.getByRole('list', { name: 'Notes for 2027-04-10' }).getByRole('button', { name: 'Calendar follow-up' }).waitFor();
    await calendar.getByLabel('Calendar month').fill('2027-02');
    await calendar.getByText('No dated notes this month.').waitFor();
    await calendar.getByRole('button', { name: 'Previous month with results' }).click();
    await calendar.getByRole('list', { name: 'Notes for 2026-12-21' }).getByRole('button', { name: 'Cedar' }).click();
    const cedarNote = page.locator('.document-pane[data-active] [data-note-path="Cedar.md"]');
    await cedarNote.waitFor();
    await page.locator('.vault-tree [data-tree-path="00 Dashboard.md"]').click();
    await embed.getByRole('button', { name: 'Budget.base' }).click();
    const base = page.getByRole('region', { name: 'Budget.base', exact: true });
    await base.getByRole('button', { name: 'Edit price in Atlas' }).click();
    await base.getByLabel('Value', { exact: true }).fill('8');
    await base.getByRole('button', { name: 'Save property' }).click();
    await base.getByText('Sum: 34', { exact: true }).waitFor();
    assert.match(await page.evaluate(() => window.fixture.read('Atlas.md')), /price: 8/);
    const price = base.getByRole('button', { name: 'Edit price in Atlas', exact: true }).locator('..');
    const pastePrices = (text) => price.evaluate((node, text) => {
      node.focus();
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', text);
      node.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }));
    }, text);
    await pastePrices('7\n6');
    await base.getByText('Sum: 33', { exact: true }).waitFor();
    assert.match(await page.evaluate(() => window.fixture.read('Atlas.md')), /price: 7/);
    assert.match(await page.evaluate(() => window.fixture.read('Cedar.md')), /price: 6/);
    await pastePrices('8\n5');
    await base.getByText('Sum: 34', { exact: true }).waitFor();
    await base.getByRole('button', { name: 'Add view', exact: true }).click();
    await base.getByLabel('View name').fill('Gallery');
    await base.getByRole('combobox', { name: /^Layout/ }).selectOption('cards');
    await base.getByRole('combobox', { name: /^Add a column/ }).selectOption('note.status');
    await base.getByRole('combobox', { name: /^Add a column/ }).selectOption('note.Review Status');
    await base.getByRole('button', { name: 'Save view', exact: true }).click();
    await base.locator('.base-items.cards li').first().waitFor();
    assert.match(await page.evaluate(() => window.fixture.read('Budget.base')), /name: Gallery/);
    assert.equal(await base.getByRole('combobox', { name: 'Base view' }).inputValue(), 'Gallery');
    await base.getByRole('button', { name: 'Edit Review Status in Cedar', exact: true }).click();
    await base.getByRole('combobox', { name: 'Value', exact: true }).selectOption('In review');
    await base.getByRole('button', { name: 'Save property', exact: true }).click();
    await base.getByRole('button', { name: 'Edit Review Status in Cedar', exact: true }).getByText('In review').waitFor();
    assert.match(await page.evaluate(() => window.fixture.read('Cedar.md')), /"Review Status": "In review"/u);

    await base.getByRole('searchbox', { name: 'Search base results' }).fill('cedar');
    await base.getByRole('button', { name: 'Atlas', exact: true }).waitFor({ state: 'hidden' });
    await base.getByRole('button', { name: 'Cedar', exact: true }).waitFor();
    await base.getByRole('searchbox', { name: 'Search base results' }).clear();
    await base.getByRole('button', { name: 'Add view', exact: true }).click();
    await base.getByLabel('View name').fill('Board');
    await base.getByRole('combobox', { name: /^Layout/ }).selectOption('kanban');
    await base.getByLabel('Group by', { exact: true }).fill('note.status');
    await base.getByRole('button', { name: 'Save view', exact: true }).click();
    await base.getByRole('button', { name: 'Manage groups', exact: true }).click();
    await base.getByRole('textbox', { name: 'New text group' }).fill('Backlog');
    await base.getByRole('button', { name: 'Add group', exact: true }).click();
    await base.getByRole('button', { name: 'Save groups', exact: true }).click();
    const move = base.getByRole('combobox', { name: 'Move Atlas', exact: true });
    await move.selectOption({ label: 'Backlog' });
    await base.getByRole('region', { name: 'Backlog', exact: true }).getByRole('button', { name: 'Atlas', exact: true }).waitFor();
    assert.match(await page.evaluate(() => window.fixture.read('Atlas.md')), /status: "?Backlog"?/);
    await move.selectOption({ label: 'Active' });
    await base.getByRole('region', { name: 'Active', exact: true }).getByRole('button', { name: 'Atlas', exact: true }).waitFor();

    const view = base.getByRole('combobox', { name: 'Base view' });
    await view.selectOption('Budget');
    await run('Open Base view · Gallery');
    await base.locator('.base-items.cards li').first().waitFor();
    await view.selectOption('Budget');
    await run('Open Base view · Gallery');
    assert.equal(await view.inputValue(), 'Gallery');
    await run('Create base');
    await page.getByLabel('Base name').fill('Composed');
    await page.getByRole('dialog').getByRole('button', { name: 'Create base', exact: true }).click();
    await page.getByRole('region', { name: 'Composed.base', exact: true }).getByRole('table', { name: 'Table' }).waitFor();
    assert.match(await page.evaluate(() => window.fixture.read('Composed.base')), /type: table/);

    await run('Browse project properties');
    const inventory = page.getByRole('dialog', { name: 'Project properties' });
    await inventory.getByRole('button', { name: /status.*2/ }).click();
    await inventory.getByLabel('New property name').fill('price');
    await inventory.getByRole('button', { name: 'Preview rename' }).click();
    await inventory.getByText('Resolve the conflicts in 2 notes before applying.').waitFor();
    assert.match(await page.evaluate(() => window.fixture.read('Atlas.md')), /status: "?Active"?/);
    await inventory.getByLabel('New property name').fill('phase');
    await inventory.getByRole('button', { name: 'Preview rename' }).click();
    await inventory.getByRole('button', { name: 'Rename in 2 notes' }).click();
    await inventory.getByText('Renamed the property in 2 notes.').waitFor();
    assert.match(await page.evaluate(() => window.fixture.read('Atlas.md')), /phase: "?Active"? # preserve/);
    assert.match(await page.evaluate(() => window.fixture.read('Cedar.md')), /phase: Active/);
    await page.keyboard.press('Escape');

    await page.locator('.vault-tree [data-tree-path="Cedar.md"]').click();
    await cedarNote.waitFor();
    await run('Edit note properties');
    const properties = page.getByRole('dialog', { name: 'Note properties' });
    await properties.getByRole('button', { name: 'Review Date Add date' }).click();
    assert.equal(await properties.getByLabel('Value', { exact: true }).getAttribute('type'), 'date');
    await properties.getByLabel('Value', { exact: true }).fill('2026-12-20');
    await properties.getByRole('button', { name: 'Add property', exact: true }).click();
    await properties.getByRole('button', { name: 'Review Date 2026-12-20' }).waitFor();
    await properties.getByRole('button', { name: '#project', exact: true }).click();
    await page.getByRole('button', { name: 'Tag actions', exact: true }).click();
    await page.getByRole('menuitem', { name: 'Edit tag schema', exact: true }).click();
    const schemaEditor = page.locator('.document-pane[data-active] [data-note-view="source"]').getByRole('textbox', { name: 'Markdown editor' });
    await schemaEditor.getByText('  extends: [collection]', { exact: false }).waitFor();
    await page.waitForFunction(() => window.fixture.read('Cedar.md').includes('"Review Date": 2026-12-20'));
    assert.match(await page.evaluate(() => window.fixture.read('Tag - project.md')), /Review Status: \[Planned, In review, Done\]/u);
    await run('Switch to Live Preview');
    await run('Show files');

    if (visual) {
      const originalCanvas = await page.evaluate(() => window.fixture.read('Planning.canvas'));
      await run('Open Canvas · Planning');
      const canvas = page.locator('.document-pane[data-active]');
      const canvasScene = canvas.locator('.canvas-compositing');
      const canvasFrame = canvas.getByRole('region', { name: /^Planning\.canvas preview/ });
      await canvasFrame.getByText('Launch plan', { exact: true }).waitFor();
      await canvasFrame.getByRole('heading', { name: 'Milestones' }).waitFor();
      await canvasFrame.getByText('Review', { exact: true }).waitFor();
      await canvas.getByRole('button', { name: 'Copy embed link' }).waitFor();
      assert.equal(await canvas.getByRole('button', { name: 'Edit canvas', exact: true }).count(), editableCanvas ? 1 : 0);
      assert.equal(await canvasScene.evaluate((scene) => getComputedStyle(scene).willChange), 'transform');
      await canvas.getByRole('button', { name: 'Fit', exact: true }).click();
      const fitted = await canvasScene.evaluate((scene) => getComputedStyle(scene).transform);
      await canvasFrame.press('ArrowRight');
      assert.notEqual(await canvasScene.evaluate((scene) => getComputedStyle(scene).transform), fitted);
      await canvas.getByRole('button', { name: 'Fit', exact: true }).click();
      await canvas.getByRole('button', { name: 'Zoom in' }).click();
      assert.notEqual(await canvasScene.evaluate((scene) => getComputedStyle(scene).transform), fitted);
      await canvas.getByRole('button', { name: 'Fit', exact: true }).click();
      const textCard = canvasFrame.locator('[data-spatial-scroll]').filter({ hasText: 'Milestones' });
      await textCard.hover();
      await page.mouse.wheel(0, 120);
      await page.waitForFunction(() => document.querySelector('.document-pane[data-active] [data-spatial-scroll]')?.scrollTop > 0);
      assert.equal(await canvasScene.evaluate((scene) => getComputedStyle(scene).transform), fitted);
      await canvasFrame.getByRole('button', { name: 'Open file', exact: true }).click();
      await page.locator('.document-pane[data-active] .cm-content').filter({ hasText: 'Atlas' }).waitFor();

      await page.keyboard.press('Control+Shift+P');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill('canvas');
      await page.getByRole('option', { name: /^Open Canvas · Planning\b/ }).waitFor();
      assert.equal(await page.getByRole('option', { name: /^New Canvas\b/ }).count(), editableCanvas ? 1 : 0);
      await page.keyboard.press('Escape');

      const fileMenu = page.getByRole('menu', { name: 'Context menu' });
      await page.locator('.vault-tree [data-tree-path="Planning.canvas"]').click({ button: 'right' });
      await fileMenu.getByRole('menuitem', { name: 'Open', exact: true }).waitFor();
      assert.equal(await fileMenu.getByRole('menuitem', { name: 'Edit canvas' }).count(), 0);
      await page.keyboard.press('Escape');
      await page.locator('.vault-tree [data-tree-path="Templates"]').click({ button: 'right' });
      await fileMenu.getByRole('menuitem', { name: 'New note', exact: true }).waitFor();
      assert.equal(await fileMenu.getByRole('menuitem', { name: 'New canvas here' }).count(), 0);
      await page.keyboard.press('Escape');

      await page.locator('.vault-tree [data-tree-path="00 Dashboard.md"]').click();
      const embeddedCanvas = canvas.locator('.lode-canvas-embed[data-embed-path="Planning.canvas"]');
      await embeddedCanvas.getByRole('heading', { name: 'Milestones' }).waitFor();
      assert.equal(await embeddedCanvas.getByRole('button', { name: 'Edit canvas' }).count(), 0);
      await run('Switch to Read');
      await canvas.getByLabel('Markdown preview').locator('.lode-canvas-embed').getByRole('heading', { name: 'Milestones' }).waitFor();
      await run('Switch to Live Preview');
      await embeddedCanvas.getByRole('button', { name: 'Open canvas', exact: true }).click();
      await canvas.getByRole('button', { name: 'Reload canvas', exact: true }).click();
      await canvasFrame.getByRole('heading', { name: 'Milestones' }).waitFor();
      assert.equal(await page.evaluate(() => window.fixture.read('Planning.canvas')), originalCanvas);

      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      const settings = page.getByRole('dialog', { name: 'General', exact: true });
      await settings.getByRole('switch', { name: 'Accelerate Canvas pan and zoom' }).uncheck();
      await settings.getByRole('button', { name: 'Close dialog' }).click();
      await page.locator('.vault-tree [data-tree-path="Planning.canvas"]').click();
      assert.equal(await canvasScene.evaluate((scene) => getComputedStyle(scene).willChange), 'auto');
      if (editableCanvas) await checkCanvasEditing(page, run, convertNotes, noteCardsReadOnly);
    } else {
      await page.locator('.vault-tree [data-tree-path="00 Dashboard.md"]').click();
      const note = page.locator('.document-pane[data-active]');
      await note.locator('[data-kind="wiki-embed"][data-target="Planning.canvas"]').waitFor();
      assert.equal(await note.locator('.lode-canvas-embed').count(), 0);
    }
    await page.locator('.vault-tree [data-tree-path="Atlas.md"]').click();
    await page.locator('.document-pane[data-active] .cm-content').filter({ hasText: 'Atlas' }).focus();

    if (git) await checkProjectGit(page, gitReadOnly);
    else {
      await page.getByRole('button', { name: 'Command palette', exact: true }).click();
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>Open Project Git');
      assert.equal(await page.getByRole('option', { name: /^Open Project Git/ }).count(), 0);
      await page.keyboard.press('Escape');
    }
    await run('Open Sync status');
    await page.getByRole('dialog', { name: 'Lode Sync (beta)' }).getByText(/Sync paused on this device/).waitFor();
    await page.keyboard.press('Escape');

    await run('Open Base · Budget');
    await base.getByRole('button', { name: 'Add view', exact: true }).click();
    await base.getByLabel('View name').fill('Live');
    await base.getByRole('combobox', { name: /^Layout/ }).selectOption('fixture.data:report');
    await base.getByLabel('Report heading').fill('Costs');
    await base.getByLabel('Show total').uncheck();
    await base.getByText('Add or update a formula').click();
    await base.getByLabel('Formula name').fill('twice');
    await base.getByLabel('Expression', { exact: true }).fill('plugin["fixture.data/twice"](price)');
    await base.getByLabel(/^Columns/).fill('formula.twice');
    await base.getByRole('button', { name: 'Save view', exact: true }).click();
    await base.getByText('Live | Costs | 16, 10 | hidden', { exact: true }).waitFor().catch(async (error) => {
      throw new Error(`Custom view did not render the saved results. ${JSON.stringify({ text: await base.innerText(), errors })}`, { cause: error });
    });
    assert.match(await page.evaluate(() => window.fixture.read('Budget.base')), /show-total: false/);

    await page.evaluate(async () => {
      const { workspace } = window.fixture.api;
      const pane = await workspace.splitPane(0, 'horizontal');
      await workspace.openFile('00 Dashboard.md', pane);
    });
    const customEmbed = page.getByRole('region', { name: 'Embedded base', exact: true }).locator('[data-report="Budget.base"]');
    await customEmbed.filter({ hasText: 'Live | Costs | 16, 10 | hidden' }).waitFor();
    await page.getByText('Inline report | Report | 8, 5 | 2', { exact: true }).waitFor();
    await base.getByRole('button', { name: 'Configure view', exact: true }).click();
    await base.getByLabel('Report heading').fill('Updated');
    await base.getByRole('button', { name: 'Save view', exact: true }).click();
    await customEmbed.filter({ hasText: 'Live | Updated | 16, 10 | hidden' }).waitFor();
    await view.selectOption('Budget');
    await base.getByRole('button', { name: 'Edit price in Atlas' }).click();
    await base.getByLabel('Value', { exact: true }).fill('9');
    await base.getByRole('button', { name: 'Save property' }).click();
    await customEmbed.filter({ hasText: 'Live | Updated | 18, 10 | hidden' }).waitFor();

    if (visual) {
      await checkGraphAndBoard(page);
      await run('Open project graph');
      const graph = page.getByRole('dialog', { name: 'Note graph', exact: true });
      const atlas = graph.getByRole('button', { name: 'Select Atlas.md', exact: true });
      await atlas.waitFor();
      const layout = graph.getByLabel('Graph layout');
      await layout.waitFor();
      assert.equal(await atlas.evaluate((button) => getComputedStyle(button).borderTopColor), 'rgb(34, 85, 136)');
      const before = await atlas.boundingBox();
      await layout.selectOption({ label: 'Plugin column' });
      await page.waitForFunction((x) => {
        const node = document.querySelector('button[aria-label="Select Atlas.md"]');
        return node && Math.abs(node.getBoundingClientRect().x - x) > 1;
      }, before.x);
      await page.evaluate(() => window.fixture.unregisterLayout());
      await layout.waitFor({ state: 'hidden' });
      await graph.getByRole('button', { name: 'Close dialog' }).click();

    }

    const mount = await customEmbed.getAttribute('data-mount');
    await page.evaluate(() => window.fixture.unregisterFormula());
    await customEmbed.filter({ hasText: /Plugin formula “fixture.data\/twice” is unavailable/ }).waitFor();
    assert.equal(await customEmbed.getAttribute('data-mount'), mount);
    const beforeUnmount = await page.evaluate(() => window.fixture.unmounted);
    await page.evaluate(() => window.fixture.unregisterView());
    await customEmbed.waitFor({ state: 'detached' });
    assert.ok(await page.evaluate(() => window.fixture.unmounted) > beforeUnmount);

    await run('Open community plugins');
    await page.getByRole('list', { name: 'Community plugins' }).getByRole('button', { name: /Catalog fixture/ }).click();
    const catalog = page.getByRole('article', { name: 'Catalog fixture' });
    await catalog.getByText('Example · v15.0.0 in catalog', { exact: true }).waitFor();
    await catalog.getByRole('button', { name: 'Install', exact: true }).waitFor();
    await page.keyboard.press('Escape');

    await page.locator('.vault-tree [data-tree-path="Atlas.md"]').click();
    await page.locator('.document-pane[data-active] .cm-content').filter({ hasText: 'Atlas' }).focus();
    await page.keyboard.press('Control+k');
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>Insert template · Standup');
    await page.getByRole('button', { name: 'Create named command' }).click();
    await page.getByLabel('Command name').fill('Insert my standup');
    await page.getByRole('button', { name: 'Save named command' }).click();
    await page.getByRole('combobox', { name: 'Search the command palette' }).press('Enter');
    await page.locator('.document-pane[data-active] .cm-content').getByText(/Standup for Atlas/).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
