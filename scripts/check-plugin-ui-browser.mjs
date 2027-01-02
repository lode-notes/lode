import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { chromium, devices } from 'playwright-core';
import { createServer } from 'vite';

async function readPackage(path) {
  if (!path) return;
  const bytes = await readFile(path);
  return { ...JSON.parse(bytes), sha256: createHash('sha256').update(bytes).digest('hex') };
}
const [aiPackage, chartsPackage, spreadsheetPackage, reviewPackage] = await Promise.all([
  readPackage(process.env.LODE_TEST_AI_PACKAGE), readPackage(process.env.LODE_TEST_CHARTS_PACKAGE),
  readPackage(process.env.LODE_TEST_IRONCALC_PACKAGE), readPackage(process.env.LODE_TEST_PROJECT_REVIEW_PACKAGE),
]);

async function testSettingsSearch(page) {
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  const search = page.getByRole('searchbox', { name: 'Search settings', exact: true });
  const results = page.getByRole('dialog', { name: 'Search results', exact: true });
  for (const [query, heading, target] of [
    ['footnote placement', 'Editor', '#new-footnote-placement'],
    ['folder notes', 'Project files', '#folder-notes'],
    ['note text size', 'Appearance', '#typography-bodySize'],
  ]) {
    await search.fill(query);
    await search.press('Enter');
    await page.getByRole('dialog', { name: heading, exact: true }).waitFor();
    await page.locator(`${target}:focus`).waitFor();
  }
  await search.fill('review label');
  await results.getByRole('button', { name: 'Review label Review fixture', exact: true }).click();
  const community = page.getByRole('dialog', { name: 'Community plugins', exact: true });
  await community.locator('[data-plugin-setting="label"] input:focus').waitFor();
  await search.fill('review options');
  await results.getByRole('button', { name: 'Review options Review fixture', exact: true }).click();
  await community.locator('[data-plugin-panel="review-options"][open] summary:focus').waitFor();
  await community.getByText('Review options panel loaded').waitFor();
  await search.fill('review labels');
  await results.getByRole('button', { name: 'Review labels Review fixture', exact: true }).click();
  await community.locator('[data-trusted-settings-panel="example.review/review"]:focus').waitFor();
  await search.fill('unmatched setting');
  await results.getByText('No matching settings').waitFor();
  await search.press('Escape');
  await community.waitFor();
  await community.getByRole('button', { name: 'Close dialog' }).click();
}

test('plugin discovery stays offline until explicitly requested', { timeout: 75_000 }, async () => {
  const server = await createServer({
    cacheDir: 'node_modules/.vite-lode-offline-test',
    optimizeDeps: { entries: ['index.html'] },
    server: { port: 0, strictPort: false },
  });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER
      ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage();
    page.setDefaultTimeout(15_000);
    await page.addInitScript(() => {
      let offline = true;
      let enabled = false;
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      window.catalogRequests = [];
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        async invoke(command, args = {}) {
          switch (command) {
            case 'offline_mode': return offline = args.enabled ?? offline;
            case 'community_settings': return { enabled, safeMode: false, defaultRepository: 'example/catalog', officialRepository: 'lode-notes/official-plugins' };
            case 'community_plugins': return [];
            case 'community_opt_in': enabled = args.enabled; return;
            case 'community_catalog':
              window.catalogRequests.push(args.repositoryName);
              return { plugins: [], stale: false };
            default: return null;
          }
        },
      };
    });
    await page.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded', timeout: 45_000 });
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const navigation = page.getByRole('navigation', { name: 'Settings sections' });
    const community = page.getByRole('dialog', { name: 'Community plugins' });
    const offlineSwitch = page.getByRole('switch', { name: 'Offline mode', exact: true });
    assert.equal(await offlineSwitch.isChecked(), true);
    assert.equal(await page.getByLabel('Automatic updates', { exact: true }).inputValue(), 'off');
    await navigation.getByRole('button', { name: 'Community plugins', exact: true }).click();
    const catalog = community.getByRole('button', { name: 'Load plugin catalog' });
    const install = community.getByRole('button', { name: 'Install from file' });
    const optIn = community.getByRole('switch', { name: 'Allow community plugins in this Lode profile' });
    await community.getByText(/Lode never accesses the internet by default/).waitFor();
    assert.equal(await install.isDisabled(), true);
    await optIn.check();
    await install.and(page.locator(':enabled')).waitFor();
    assert.equal(await catalog.isDisabled(), true);
    const goOnline = community.getByRole('button', { name: 'Turn off Offline mode' });
    assert.deepEqual(await page.evaluate(() => window.catalogRequests), []);
    await goOnline.click();
    await goOnline.waitFor({ state: 'hidden' });
    await catalog.and(page.locator(':enabled')).waitFor();
    assert.deepEqual(await page.evaluate(() => window.catalogRequests), []);
    await catalog.click();
    await community.getByText('No plugins in this catalog').waitFor();
    assert.deepEqual(await page.evaluate(() => window.catalogRequests), ['example/catalog']);
    await community.getByRole('button', { name: 'Back to settings' }).click();
    assert.equal(await offlineSwitch.isChecked(), false);
  } finally {
    await browser?.close();
    await server.close();
  }
});

let workbookBytes;
if (spreadsheetPackage) {
  const { utils, write } = await import('xlsx');
  const workbook = utils.book_new();
  utils.book_append_sheet(workbook, utils.aoa_to_sheet([[10, { t: 'n', f: 'A1*2', v: 20 }]]), 'Summary');
  utils.book_append_sheet(workbook, utils.aoa_to_sheet([['Second sheet']]), 'Details');
  workbookBytes = [...new Uint8Array(write(workbook, { type: 'array', bookType: 'xlsx' }))];
}

for (const mobile of [false, true]) {
  const packagedAi = !mobile && aiPackage;
  test(`plugin porting adapters and trusted UI on ${mobile ? 'mobile' : 'desktop'}`, { timeout: packagedAi ? 160_000 : 90_000 }, async (t) => {
    const server = await createServer({
      optimizeDeps: { include: mobile ? [] : ['@xterm/xterm', '@xterm/addon-fit'] },
      server: { port: 0, strictPort: false },
    });
    let browser;
    try {
      await server.listen();
      browser = await chromium.launch(process.env.LODE_TEST_BROWSER
        ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
      const context = await browser.newContext(mobile ? devices['Pixel 7'] : { viewport: { width: 1280, height: 900 } });
      const page = await context.newPage();
      page.setDefaultTimeout(12_000);
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await context.addInitScript(({ mobile, aiPackage, chartsPackage, spreadsheetPackage, workbookBytes, reviewPackage }) => {
        const root = mobile ? '/private/Projects/Review fixture' : 'C:/Review fixture';
        const encoder = new TextEncoder();
        const files = new Map([`${root}/Home.md`, `${root}/Today.md`].map((path) => [path, encoder.encode('# Note\n')]));
        if (reviewPackage) {
          files.set(`${root}/Review source.md`, encoder.encode(
            'Refer to Zebra Guide and [[Missing reference]]. [[Today]]\n\n- [ ] Send report [due:: 2000-01-01]\n',
          ));
          files.set(`${root}/Zebra Guide.md`, encoder.encode('# Zebra Guide\n'));
        }
        const directories = new Set([root]);
        if (!mobile) {
          directories.add(`${root}/Shell & notes`);
          directories.add(`${root}/Shell & notes/Nested`);
          files.set(`${root}/Shell & notes/Nested/Terminal note.md`, encoder.encode('# Terminal note\n'));
        }
        if (aiPackage && !mobile) {
          for (const folder of ['AI Workflows', 'Research', 'Research/Interviews', 'Research archive', 'Templates']) directories.add(`${root}/${folder}`);
          localStorage.setItem('lode.built-in-settings.v1.' + JSON.stringify([root, 'journal']), JSON.stringify({
            daily: { folder: 'Journal/Work', pattern: 'Work {year}-{month}-{day}', template: 'Templates/Workday.md' },
          }));
          files.set(`${root}/Templates/Workday.md`, encoder.encode('# Journal {{date}}\n\n## Plan\n{{prompt: Focus}}\n'));
          files.set(`${root}/AI Workflows/Meeting follow-up.md`, encoder.encode('1. List decisions.\n2. Draft a follow-up email.\n'));
          files.set(`${root}/AI Workflows/Meeting oversized.md`, encoder.encode('é'.repeat(4097)));
          files.set(`${root}/Research/Meeting outside.md`, encoder.encode('Not a workflow.'));
          files.set(`${root}/Research/Overview.md`, encoder.encode('# Research overview\n'));
           files.set(`${root}/Research/Interviews/Notes.md`, encoder.encode('The next milestone is a field interview.\n'));
          if (aiPackage.webview.includes('Propose project action')) {
            files.set(`${root}/Action plan.md`, encoder.encode('# Action plan\n\n- [ ] Send the invoice\n'));
            files.set(`${root}/Action receipt.txt`, encoder.encode('Receipt'));
          }
          files.set(`${root}/Code sample.md`, encoder.encode('```js\nconst total = 2 + 3;\n```\n'));
          files.set(`${root}/Research/Interviews/Recording.vtt`, encoder.encode('WEBVTT\n\n00:12.500 --> 00:15.000\nDiscuss the field interview'));
          files.set(`${root}/Research archive/Private.vtt`, encoder.encode('WEBVTT\n\n00:02.000 --> 00:04.000\nPrivate field interview'));
          for (let i = 0; i < 31; i++) files.set(`${root}/Research archive/milestone ${i}.md`, encoder.encode('Outside this folder.'));
        }
        const workbookPath = `${root}/Workbook fixture.xlsx`;
        const stamps = new Map();
        const updateWorkbook = (data) => {
          files.set(workbookPath, Uint8Array.from(data));
          stamps.set(workbookPath, (stamps.get(workbookPath) ?? Date.now()) + 1000);
        };
        if (spreadsheetPackage) updateWorkbook(workbookBytes);
        const updateProjectFile = (name, text) => {
          const path = `${root}/${name}`;
          files.set(path, encoder.encode(text));
          stamps.set(path, (stamps.get(path) ?? Date.now()) + 1000);
        };
        if (chartsPackage) {
          updateProjectFile('Chart fixture.csv', 'Month,Total\nJun,12\n');
          updateProjectFile('Chart fixture.tsv', 'Week\tHours\nJun 1\t7\n');
        }
        const handles = new Map();
        let handle = 0;
        const metadata = (path) => ({ size: files.get(path)?.length ?? 0,
          isFile: files.has(path), isDirectory: directories.has(path), isSymlink: false,
          mtime: stamps.has(path) ? new Date(stamps.get(path)).toISOString() : null });
        const plugin = {
          manifest: {
            id: 'example.review', name: 'Review fixture', author: 'Example', description: 'Test the review UI',
            version: '1.0.0', apiVersion: 15, platforms: ['desktop', 'mobile'],
            permissions: ['app:trusted', 'editor:read', 'editor:write', 'vault:read'],
            commands: [{ id: 'select-line', title: 'Select current line' }],
            settings: [{ id: 'label', label: 'Review label', type: 'text', default: 'Review' }],
            panels: [{ id: 'review-options', title: 'Review options' }], settingsPages: ['review-options'],
          },
          sha256: 'a'.repeat(64), repository: 'example/review', catalog: 'example/catalog', previousVersion: null, blocked: false, settings: { label: 'Review' },
        };
        const terminal = {
          ...plugin, official: true, sha256: 'c'.repeat(64), repository: null, catalog: null, settings: {},
          manifest: {
            id: 'lode-tools.terminal', name: 'Project Terminal', author: 'Lode', description: 'Open a project shell',
            version: '1.0.0', apiVersion: 15, platforms: ['desktop'], permissions: ['terminal:open'],
            commands: [{ id: 'open', title: 'Open Project Terminal' }],
          },
        };
        const ai = aiPackage && {
          ...terminal, sha256: aiPackage.sha256,
          manifest: {
            ...aiPackage.manifest,
            toolbar: [{ kind: 'command', id: 'ask', location: 'workspace' }],
          },
        };
        const charts = chartsPackage && { ...terminal, sha256: chartsPackage.sha256, manifest: chartsPackage.manifest };
        const spreadsheets = spreadsheetPackage && { ...terminal, sha256: spreadsheetPackage.sha256, manifest: spreadsheetPackage.manifest };
        const projectReview = reviewPackage && { ...terminal, sha256: reviewPackage.sha256, manifest: reviewPackage.manifest };
        const catalogListing = {
          id: 'example.catalog-only', name: 'Catalog-only fixture', author: 'Example', description: 'A downloadable plugin',
          version: '1.0.0', apiVersion: 15, repository: 'example/catalog-only', sha256: 'f'.repeat(64),
        };
        localStorage.setItem('lode.guided-tour.v1', 'seen');
        const grantsKey = 'lode.community-plugin-grants.v1';
        if (localStorage.getItem(grantsKey) === null) localStorage.setItem(grantsKey, JSON.stringify([{
          project: root, id: plugin.manifest.id, fingerprint: plugin.sha256, permissions: plugin.manifest.permissions,
        }, {
          project: root, id: terminal.manifest.id, fingerprint: terminal.sha256, permissions: [],
        }, ...[ai, charts, spreadsheets, projectReview].filter(Boolean).map(({ manifest, sha256 }) => ({
          project: root, id: manifest.id, fingerprint: sha256, permissions: manifest.permissions,
        }))]));
        const fixture = window.fixture = { paneStates: [], activations: 0, cleanups: 0, questions: [], terminalOpens: [], models: ['local-model:latest'], updateProjectFile,
          updateWorkbook: () => updateWorkbook(workbookBytes), readWorkbook: () => [...files.get(workbookPath)],
          readProjectNote: (path) => new TextDecoder().decode(files.get(`${root}/${path}`)),
          setAiModify: (allowed) => {
            const grants = JSON.parse(localStorage.getItem(grantsKey));
            grants.find(({ id }) => id === ai.manifest.id).permissions =
              ai.manifest.permissions.filter((permission) => allowed || permission !== 'vault:modify');
            localStorage.setItem(grantsKey, JSON.stringify(grants));
          },
          hasProjectNote: (path) => files.has(`${root}/${path}`), mcpProject: null };
        const pluginStartup = new Promise((resolve) => { fixture.finishPluginStartup = resolve; });
        if (aiPackage && !mobile) {
          Object.defineProperty(navigator, 'clipboard', {
            value: { writeText: async (text) => { fixture.copiedText = text; } },
          });
        }
        let mcpSharing = null;
        const rememberedClients = [];
        fixture.queueMcpProposals = (...drafts) => mcpSharing.drafts.push(...drafts);
        let imported;
        let catalogInstall;
        const replies = new Map();
        const pendingAi = new Map();
        let call = 0;
        window.isTauri = true;
        window.__TAURI_INTERNALS__ = {
          metadata: { currentWindow: { label: 'main' } },
          transformCallback: () => 1,
          async invoke(command, args = {}) {
            const { path, rid } = args;
            switch (command) {
              case 'mobile_projects': return args.action.type === 'list' ? ['Review fixture'] : root;
              case 'select_project_folder': return root;
              case 'terminal_session':
                if (args.action.kind !== 'open') throw new Error('Expected terminal launch only');
                fixture.terminalOpens.push(args.action);
                return Uint8Array.of(0).buffer; // Simulate canceling the native confirmation.
              case 'mcp_workspace':
                if (args.project && (args.project !== root || args.owner !== ai?.sha256)) throw new Error('Expected the project and its active Lode AI release');
                if (fixture.mcpProject !== args.project) mcpSharing = null;
                fixture.mcpProject = args.project;
                return;
              case 'mcp_settings': {
                if (!fixture.mcpProject || args.project !== fixture.mcpProject) throw new Error('MCP project access ended');
                const { action, folder, allowDrafts, allowEdits, allowAttachments, id } = args.request;
                const status = () => ({ sharing: structuredClone(mcpSharing), activity: [],
                  attachmentSearchAvailable: true, rememberedClients: structuredClone(rememberedClients) });
                if (action === 'start') {
                  if (aiPackage.webview.includes('Copy remembered configuration')) {
                    if (args.request.workflows?.length !== 5 || args.request.workflows[0]?.name !== 'summarize_folder') {
                      throw new Error('Expected Lode AI to provide its five MCP workflows');
                    }
                  }
                  mcpSharing = { url: 'http://127.0.0.1:1234/mcp', token: 'test', folder,
                    clients: [{ id: 'active', name: 'Fixture client', ready: true }], allowDrafts, allowEdits, allowAttachments, drafts: [] };
                  if (allowDrafts) mcpSharing.drafts = [
                    { id: 'save', client: 'Fixture', path: `${folder}/Proposed.md`, markdown: '# Draft\n\n<b>raw Markdown</b>' },
                    { id: 'dismiss', client: 'Fixture', path: `${folder}/Dismissed.md`, markdown: '# Dismiss me' },
                  ];
                  if (allowEdits) {
                    mcpSharing.drafts.push(
                      { id: 'edit', kind: 'edit', client: 'Fixture', path: 'Research/Overview.md',
                        oldText: 'Research overview', newText: 'Research summary', line: 1, column: 3 },
                      { id: 'stale', kind: 'edit', client: 'Fixture', path: 'Research/Interviews/Notes.md',
                        oldText: 'field interview', newText: 'video call', line: 1, column: 25 },
                    );
                  }
                } else if (action === 'stop') mcpSharing = null;
                else if (action === 'finishDraft') mcpSharing.drafts = mcpSharing.drafts.filter((draft) => draft.id !== id);
                else if (action === 'prepareEdit') {
                  const draft = mcpSharing.drafts.find((draft) => draft.id === id && draft.kind === 'edit');
                  if (!draft) throw new Error('This edit is no longer available.');
                  const previous = fixture.readProjectNote(draft.path);
                  if (id === 'stale') fixture.staleMcpSave = draft.path;
                  return { ...status(),
                    preparedEdit: { path: draft.path, previous, markdown: previous.replace(draft.oldText, draft.newText) } };
                } else if (action === 'testConnection') {
                  return { ...status(), connectionTest: 'Local MCP endpoint replied.' };
                } else if (action === 'rememberClient') {
                  rememberedClients.push({ id: 'remembered', name: 'Fixture client', folder: mcpSharing.folder,
                    allowDrafts: true, allowEdits: true, allowAttachments: mcpSharing.allowAttachments });
                  return { ...status(), clientToken: 'remembered-test' };
                } else if (action === 'revokeClient') {
                  rememberedClients.splice(0);
                } else if (action === 'prepareBatch') {
                  const draft = mcpSharing.drafts.find((draft) => draft.id === id && draft.kind === 'batch');
                  return { ...status(), preparedBatch: args.request.selected.map((index) => {
                    const edit = draft.edits[index];
                    const previous = fixture.readProjectNote(edit.path);
                    return { path: edit.path, previous, markdown: previous.replace(edit.oldText, edit.newText) };
                  }) };
                } else if (action === 'checkDaily' && mcpSharing.folder && !args.request.path.startsWith(mcpSharing.folder + '/')) {
                  throw new Error('The configured daily note is outside the shared folder.');
                }
                return status();
              }
              case 'plugin:path|join': return args.paths.join('/').replace(/\\/g, '/');
              case 'plugin:event|listen': return 1;
              case 'plugin:fs|exists': return directories.has(path) || files.has(path);
              case 'plugin:fs|read_dir': return [...directories, ...files.keys()].filter((file) => file.startsWith(path + '/') && !file.slice(path.length + 1).includes('/'))
                .map((file) => ({ name: file.slice(path.length + 1), ...metadata(file) }));
              case 'plugin:fs|mkdir': directories.add(path); return;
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
              case 'save_project_text': {
                if (path === `${root}/${fixture.staleMcpSave}`) {
                  files.set(path, encoder.encode('An outside edit won.\n'));
                  fixture.staleMcpSave = undefined;
                }
                const current = new TextDecoder('utf-8', { ignoreBOM: true }).decode(files.get(path));
                if (current !== args.previous) return current;
                files.set(path, encoder.encode(args.markdown));
                return null;
              }
              case 'plugin:fs|rename':
                if (args.newPath === workbookPath) updateWorkbook(files.get(args.oldPath));
                else files.set(args.newPath, files.get(args.oldPath));
                files.delete(args.oldPath);
                return;
              case 'move_project_file':
                if (!files.has(args.source) || files.has(args.destination)) throw new Error('Cannot move the fixture file');
                files.set(args.destination, files.get(args.source));
                files.delete(args.source);
                return;
              case 'plugin:fs|remove': files.delete(path); return;
              case 'plugin:resources|close': handles.delete(rid); return;
              case 'offline_mode': return false;
              case 'community_settings':
                await pluginStartup;
                return { enabled: true, safeMode: false, defaultRepository: 'example/catalog', officialRepository: 'lode-notes/official-plugins' };
              case 'community_plugins': return structuredClone([plugin, terminal, ai, charts, spreadsheets, projectReview, imported, catalogInstall].filter(Boolean));
              case 'community_ai_key': return args.provider === 'open-ai';
              case 'community_ai_list_models':
                if (args.provider !== 'local' || args.endpoint !== 'http://127.0.0.1:11434/v1') throw new Error('Expected the local model endpoint');
                return fixture.models;
              case 'community_ai_model_options':
                if (args.provider === 'open-ai' && args.model === 'gpt-5-mini') {
                  return { thinkingLevels: ['low', 'high'], fast: true };
                }
                if (args.provider !== 'local' || args.endpoint !== 'http://127.0.0.1:11434/v1') throw new Error('Expected the local model endpoint');
                return { thinkingLevels: args.model === 'local-model:latest' ? [] : ['low', 'high'], fast: false };
              case 'community_ai_research':
                if (args.query !== 'public deadline' || args.token !== 'fixture-key' || args.ask) throw new Error('Unexpected research payload');
                return [{ url: 'https://example.org/deadline', content: 'Deadline: Friday' }];
              case 'community_ai_ask':
                fixture.questions.push(args.ask);
                if (args.ask.question.startsWith('Suggest only a new file name')) return '{"destination":"Approved receipt.txt"}';
                if (args.ask.question.startsWith('Suggest only a destination folder')) return '{"destination":"Research"}';
                if (args.ask.question.startsWith('Update one of the supplied Markdown tasks')) return '{"task":1,"text":"[x] Send the invoice"}';
                if (args.ask.question.startsWith('Answer the search below')) {
                  fixture.searchAnswerRequest = args.request;
                  if (fixture.searchAnswer === null) return new Promise((_resolve, reject) => pendingAi.set(args.request, reject));
                  return fixture.searchAnswer ?? 'This note is not a workflow [1].';
                }
                if (args.ask.question === 'Reply with OK.') {
                  if (args.ask.sources.length || args.ask.history?.length) throw new Error('Connection test included chat data');
                  return 'OK';
                }
                if (args.ask.question.endsWith('\nClarify the research notes.')) {
                  return JSON.stringify([
                    { note: 1, before: 'overview', after: 'summary' },
                    { note: 2, before: 'next milestone', after: 'next step' },
                    { note: 2, before: 'field interview', after: 'site visit' },
                  ]);
                }
                if (args.ask.question === 'Wait for cancellation.') {
                  return new Promise((_resolve, reject) => pendingAi.set(args.request, reject));
                }
                if (args.ask.question === 'Fail this step.') throw new Error('Workflow step fixture failed.');
                if (args.ask.question === 'Cite the note and recording.') return 'The milestone is an interview [1]. It comes up in the recording [2]. Missing [3].';
                if (args.ask.question === 'Rewrite this label on two lines.') return '@approved\nNext line';
                return `Answer ${fixture.questions.length}`;
              case 'community_ai_cancel': {
                const reject = pendingAi.get(args.request);
                if (!reject) return;
                pendingAi.delete(args.request);
                if (args.request === fixture.searchAnswerRequest) fixture.searchAnswerCancelled = true;
                reject('AI request cancelled.');
                return;
              }
              case 'community_catalog': {
                if (args.repositoryName === 'lode-notes/official-plugins') {
                  return { plugins: [
                    catalogListing,
                    { ...catalogListing, id: 'lode-tools.ai', name: 'Lode AI', author: 'Lode', repository: 'lode-notes/official-plugins' },
                  ], stale: false, officialUpdatesRequireLode: '1.6.0' };
                }
                if (args.repositoryName !== 'example/catalog') return { plugins: [], stale: false };
                if (fixture.catalogOffline) throw new Error('Catalog is offline');
                return { plugins: [
                  { ...plugin.manifest, repository: plugin.repository, sha256: plugin.sha256 },
                  catalogListing,
                ], stale: false };
              }
              case 'community_install': {
                if (args.source.kind === 'catalog' && args.source.sha256 === catalogListing.sha256) {
                  const { repository, sha256, ...manifest } = catalogListing;
                  return catalogInstall = {
                    ...plugin, manifest: { ...manifest, platforms: ['desktop', 'mobile'], permissions: ['vault:read'] },
                    repository, sha256, settings: {},
                  };
                }
                if (args.source.kind !== 'file') throw new Error('Expected a local package');
                const { manifest } = JSON.parse(args.source.package);
                return imported = { ...plugin, manifest, repository: null, catalog: null,
                  sha256: (manifest.version === '1.0.0' ? 'b' : 'd').repeat(64), settings: {} };
              }
              case 'community_run': {
                if (args.invocation.kind === 'panel' && args.invocation.panel === 'review-options') {
                  return { blocks: [{ type: 'text', text: 'Review options panel loaded' }] };
                }
                const request = async (operation, permission, ...values) => {
                  const id = ++call;
                  await args.requests.onmessage({ run: 1, call: id, operation, args: values, permissions: [permission] });
                  const reply = replies.get(id);
                  replies.delete(id);
                  if (!reply?.ok) throw new Error(reply?.value ?? 'Missing editor reply');
                  return reply.value;
                };
                if (args.id === ai?.manifest.id) {
                  const plugin = new Function(aiPackage.code + '\nreturn LodePlugin.default;')();
                  await plugin.commands[args.invocation.command]({ ai: {
                    open: (scope) => request('ai.open', 'ai:ask', scope),
                  } });
                  return null;
                }
                if (args.invocation.command !== 'select-line') return null;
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
                if (args.officialAiUi) {
                  if ((mobile && !ai?.manifest.platforms?.includes('mobile')) || args.id !== ai?.manifest.id || args.sha256 !== ai.sha256 || args.project) {
                    throw new Error('Expected the official AI package without a native project session');
                  }
                  const detail = new Function('lodeCodeMirror', aiPackage.webview + '\nreturn LodeWebviewPlugin;');
                  window.dispatchEvent(new CustomEvent(`lode:trusted-plugin:${args.token}`, { detail }));
                  fixture.aiActivations = (fixture.aiActivations ?? 0) + 1;
                  return;
                }
                if (args.id === ai?.manifest.id) throw new Error('Lode AI loads its UI only when opened');
                if (args.id === charts?.manifest.id) {
                  if (args.sha256 !== charts.sha256) throw new Error('Expected the official Offline Charts package');
                  const detail = new Function('lodeCodeMirror', chartsPackage.webview + '\nreturn LodeWebviewPlugin;');
                  window.dispatchEvent(new CustomEvent(`lode:trusted-plugin:${args.token}`, { detail }));
                  return;
                }
                if (args.id === spreadsheets?.manifest.id) {
                  if (mobile || args.sha256 !== spreadsheets.sha256) throw new Error('Expected the desktop IronCalc package');
                  const detail = new Function(spreadsheetPackage.webview + '\nreturn LodeWebviewPlugin;');
                  window.dispatchEvent(new CustomEvent(`lode:trusted-plugin:${args.token}`, { detail }));
                  return;
                }
                if (args.id === projectReview?.manifest.id) {
                  if (args.sha256 !== projectReview.sha256) throw new Error('Expected the Project Review package');
                  const detail = new Function(reviewPackage.webview + '\nreturn LodeWebviewPlugin;');
                  window.dispatchEvent(new CustomEvent(`lode:trusted-plugin:${args.token}`, { detail }));
                  return;
                }
                if (args.id === imported?.manifest.id) {
                  window.dispatchEvent(new CustomEvent(`lode:trusted-plugin:${args.token}`, { detail: () => ({
                    activate() {
                      fixture.importedTrustedReleases = (fixture.importedTrustedReleases ?? 0) + 1;
                      return () => { fixture.importedCleanups = (fixture.importedCleanups ?? 0) + 1; };
                    },
                  }) }));
                  return;
                }
                const { activate } = await import('/templates/github-plugin/src/examples/review-ui.ts');
                window.dispatchEvent(new CustomEvent(`lode:trusted-plugin:${args.token}`, { detail: () => ({
                  activate(api) {
                    fixture.api = api;
                    fixture.activations++;
                    activate(api);
                    api.workspace.onPaneChange((state) => fixture.paneStates.push(state));
                    return () => { fixture.cleanups++; };
                  },
                }) }));
                return;
              }
              default: return null;
            }
          },
        };
      }, { mobile, aiPackage, chartsPackage, spreadsheetPackage: mobile ? undefined : spreadsheetPackage,
        workbookBytes, reviewPackage });

      await page.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded', timeout: packagedAi ? 110_000 : 45_000 });
      if (!mobile && aiPackage) {
        await page.evaluate(() => window.fixture.finishPluginStartup());
        await page.getByRole('button', { name: 'Settings', exact: true }).click();
        await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Official plugins', exact: true }).click();
        const official = page.getByRole('dialog', { name: 'Official plugins' });
        await official.getByRole('button', { name: 'Load plugin catalog' }).click();
        await official.getByText('Newer official plugins require Lode 1.6.0 or later.').waitFor();
        await official.getByRole('button', { name: 'Get the latest Lode' }).waitFor();
        await official.getByRole('button', { name: /^Installed/ }).click();
        await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Lode AI/ }).click();
        await official.getByRole('button', { name: 'Settings for Lode AI' }).click();
        await official.getByRole('textbox', { name: 'Model ID', exact: true }).fill('setup-model');
        await official.getByRole('button', { name: 'Test connection' }).click();
        await official.getByText('Connection works.', { exact: true }).waitFor();
        const [connectionTest] = await page.evaluate(() => window.fixture.questions);
        assert.equal(connectionTest.model, 'setup-model');
        assert.deepEqual(connectionTest.sources, []);
        await official.getByRole('button', { name: 'Close dialog' }).click();
        await page.evaluate(() => {
          window.fixture.questions = [];
          localStorage.removeItem('lode.ai-connection.v1');
        });
      }
      await page.getByRole('button', { name: 'Open project', exact: true }).first().click();
      await page.getByRole('dialog').getByRole('button', { name: mobile ? 'Review fixture' : 'Open folder…', exact: true }).click();
      if (mobile || !aiPackage) {
        await page.locator('.cm-content').getByText('Note', { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => window.fixture.activations), 0);
        await page.evaluate(() => window.fixture.finishPluginStartup());
      }
      await page.waitForFunction(() => window.fixture.api);
      assert.equal(await page.evaluate(() => window.fixture.api.platform), mobile ? 'mobile' : 'desktop');

      await testSettingsSearch(page);
      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Official plugins', exact: true }).click();
      const official = page.getByRole('dialog', { name: 'Official plugins' });
      await official.getByRole('button', { name: /^(Load plugin catalog|Refresh catalog)$/ }).click();
      const officialList = official.getByRole('list', { name: 'Official plugins' });
      await officialList.getByRole('button', { name: 'Catalog-only fixture' }).waitFor();
      const officialSort = official.getByRole('combobox', { name: 'Sort' });
      const firstOfficialCard = officialList.getByRole('button').first();
      const lodeAiCard = officialList.getByRole('button', { name: 'Lode AI', exact: true });
      for (const sort of ['name', 'name-desc', 'installed']) {
        await officialSort.selectOption(sort);
        await firstOfficialCard.and(lodeAiCard).waitFor();
      }
      const officialSearch = official.getByRole('searchbox', { name: 'Search official plugins' });
      await officialSearch.fill('Daily Notes');
      await firstOfficialCard.and(officialList.getByRole('button', { name: 'Daily Notes', exact: true })).waitFor();
      assert.equal(await lodeAiCard.count(), 0);
      await official.getByRole('button', { name: 'Close dialog' }).click();

      const findCommand = async (title) => {
        await page.getByRole('button', { name: 'Command palette', exact: true }).click();
        await page.getByRole('combobox', { name: 'Search the command palette' }).fill(title);
        return page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(title, { exact: true })) });
      };
      if (!mobile) {
        await page.evaluate(() => {
          const { commands } = window.fixture.api;
          window.fixture.removePerformanceCommand = commands.register('test-stall', {
            title: 'Trigger test stall',
            run() {
              const until = performance.now() + 120;
              while (performance.now() < until) { /* Simulate a blocked UI callback. */ }
            },
          });
        });
        const alert = page.getByRole('alert').filter({ hasText: 'Review fixture blocked the interface' });
        for (let count = 0; count < 2; count++) await (await findCommand('Trigger test stall')).click();
        assert.equal(await alert.count(), 0);
        await (await findCommand('Trigger test stall')).click();
        await alert.waitFor();
        assert.match(await alert.innerText(), /3 times within one minute \(longest: \d+ ms\)/);
        await page.getByRole('button', { name: 'Disable for this project', exact: true }).waitFor();
        await page.getByRole('button', { name: 'View plugin logs', exact: true }).click();
        const community = page.getByRole('dialog', { name: 'Community plugins', exact: true });
        const logs = community.locator('details.plugin-logs[open]');
        await logs.getByText(/WebView activation: \d+ ms elapsed/).waitFor();
        assert.equal(await logs.getByText(/Command: blocked the UI/).count(), 3);
        await community.getByRole('button', { name: 'Close dialog' }).click();
        await page.getByRole('button', { name: 'Dismiss plugin performance alert' }).click();
        await (await findCommand('Trigger test stall')).click();
        assert.equal(await alert.count(), 0);
        await page.evaluate(() => window.fixture.removePerformanceCommand());
      }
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

      await page.getByRole('button', { name: 'Settings', exact: true }).click();
      await page.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Community plugins', exact: true }).click();
      const community = page.getByRole('dialog', { name: 'Community plugins' });
      const pluginList = community.getByRole('list', { name: 'Community plugins' });
      const pluginSettings = community.getByRole('button', { name: 'Settings for Review fixture' });
      const installedFilter = community.getByRole('button', { name: /^Installed/ });
      const catalogOnly = pluginList.getByRole('button', { name: /Catalog-only fixture/ });
      const reviewCard = pluginList.getByRole('button', { name: /Review fixture/ });
      const searchPlugins = community.getByRole('searchbox', { name: 'Search community plugins' });
      const backToPlugins = community.getByRole('button', { name: 'Back to plugins', exact: true });
      const installReview = page.getByRole('dialog', { name: 'Plugin installed', exact: true });
      await community.getByRole('button', { name: 'Load plugin catalog' }).click();
      await catalogOnly.waitFor();
      assert.equal(await reviewCard.count(), 1);
      assert.equal(await community.getByRole('article').count(), 0);
      const cardStyle = await catalogOnly.evaluate((card) => {
        const { borderTopStyle, backgroundColor } = getComputedStyle(card);
        return { borderTopStyle, backgroundColor };
      });
      assert.equal(cardStyle.borderTopStyle, 'solid');
      assert.notEqual(cardStyle.backgroundColor, 'rgba(0, 0, 0, 0)');
      const catalogBounds = await catalogOnly.boundingBox();
      const reviewBounds = await reviewCard.boundingBox();
      assert.ok(mobile ? catalogBounds.y + catalogBounds.height <= reviewBounds.y : catalogBounds.x + catalogBounds.width <= reviewBounds.x);

      const sort = community.getByRole('combobox', { name: 'Sort' });
      await sort.selectOption('name-desc');
      assert.match(await pluginList.getByRole('button').first().innerText(), /Review fixture/);
      await community.getByRole('button', { name: /^Not installed/ }).click();
      await reviewCard.waitFor({ state: 'hidden' });
      await catalogOnly.click();
      await community.getByRole('article', { name: 'Catalog-only fixture' }).getByRole('button', { name: 'Install', exact: true }).waitFor();
      await pluginList.waitFor({ state: 'hidden' });
      await backToPlugins.click();
      await catalogOnly.and(page.locator(':focus')).waitFor();
      await reviewCard.waitFor({ state: 'hidden' });
      assert.equal(await sort.inputValue(), 'name-desc');

      await searchPlugins.fill('fixture');
      await installedFilter.click();
      await catalogOnly.waitFor({ state: 'hidden' });
      await page.evaluate(() => { window.fixture.catalogOffline = true; });
      await community.getByRole('button', { name: 'Refresh catalog' }).click();
      await community.getByRole('alert').filter({ hasText: 'Catalog is offline' }).waitFor();
      await page.evaluate(() => { window.fixture.catalogOffline = false; });
      await reviewCard.click();
      const details = community.getByRole('article', { name: 'Review fixture' });
      await details.getByRole('heading', { name: 'Review fixture' }).and(page.locator(':focus')).waitFor();
      await details.getByRole('switch', { name: 'Enable Review fixture for this project' }).waitFor();
      await pluginSettings.click();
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
      await pluginDialog.getByRole('button', { name: 'Back to settings' }).click();
      await labelButton.and(page.locator(':focus')).waitFor();
      await labelButton.click();
      await pluginDialog.waitFor();
      await page.keyboard.press('Escape');
      await pluginDialog.waitFor({ state: 'hidden' });
      await labelButton.waitFor();
      await pluginSettings.click();
      await labelButton.waitFor({ state: 'hidden' });
      await backToPlugins.click();
      assert.equal(await searchPlugins.inputValue(), 'fixture');
      await catalogOnly.waitFor({ state: 'hidden' });
      await community.getByRole('button', { name: /^All / }).click();
      await catalogOnly.click();
      await community.getByRole('article', { name: 'Catalog-only fixture' }).getByRole('button', { name: 'Install', exact: true }).click();
      await installReview.getByRole('button', { name: 'Enable', exact: true }).click();
      const catalogEnabled = community.getByRole('switch', { name: 'Enable Catalog-only fixture for this project' });
      await catalogEnabled.and(page.locator(':checked')).waitFor();
      await community.getByRole('button', { name: 'Back to settings', exact: true }).click();
      await page.getByRole('dialog', { name: 'General' }).getByRole('button', { name: 'Close dialog' }).click();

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

      if (mobile && aiPackage?.manifest.platforms?.includes('mobile')) {
        await (await findCommand('Ask AI about this selection')).click();
        const dialog = page.getByRole('dialog', { name: 'Ask AI' });
        await dialog.getByText('Connect AI', { exact: true }).click();
        await dialog.getByRole('textbox', { name: 'Model ID', exact: true }).fill('local-model:latest');
        await dialog.getByRole('textbox', { name: 'Question', exact: true }).fill('Rewrite the selection.');
        await dialog.getByRole('button', { name: 'Send to local server' }).click();
        const review = dialog.getByRole('button', { name: 'Review replacement' });
        await review.click();
        assert.match(await dialog.getByRole('group', { name: 'Review replacement' }).innerText(),
          /Original selection\s+@review-\s+Proposed Markdown\s+Answer 1/);
        await dialog.getByRole('button', { name: 'Keep original' }).click();
        assert.equal(await editor.innerText(), before);
        await review.click();
        await dialog.getByRole('button', { name: 'Replace selection' }).click();
        await dialog.waitFor({ state: 'hidden' });
        assert.equal(await editor.innerText(), before.replace('@review-', 'Answer 1'));
        await page.keyboard.press('Control+z');
        assert.equal(await editor.innerText(), before);
      }
      if (!mobile && aiPackage) {
        assert.equal(await page.evaluate(() => window.fixture.aiActivations), 1);
        const launch = page.getByRole('button', { name: 'Lode AI: Ask AI…' });
        const dialog = page.getByRole('dialog', { name: 'Ask AI' });
        const aiMenu = page.getByRole('menuitem', { name: 'Lode AI', exact: true });
        const showSources = () => dialog.getByRole('button', { name: /^(Add notes|Review or change sources)$/ }).click();
        const question = dialog.getByRole('textbox', { name: 'Question', exact: true });
        const contextActions = aiPackage.webview.includes('Paraphrase the attached text');
        if (contextActions) {
          await editor.dispatchEvent('contextmenu', { bubbles: true });
          await aiMenu.click();
          await page.getByRole('menuitem', { name: 'Paraphrase', exact: true }).click();
          await question.waitFor();
          assert.match(await question.inputValue(), /^Paraphrase the attached text/);
          await showSources();
          assert.equal(await dialog.getByLabel('Include').inputValue(), 'selection');
          assert.deepEqual(await page.evaluate(() => window.fixture.questions), []);
          await dialog.getByRole('button', { name: 'Close dialog' }).click();

          await page.locator('[data-tree-path="Today.md"]').click({ button: 'right' });
          await aiMenu.click();
          await page.getByRole('menuitem', { name: 'Create an outline' }).click();
          await question.waitFor();
          assert.match(await question.inputValue(), /into a Markdown outline/);
          await showSources();
          assert.equal(await dialog.getByLabel('Include').inputValue(), 'note');
          await dialog.getByRole('button', { name: 'Close dialog' }).click();
        }
        await launch.click();
        await showSources();
        assert.equal(await dialog.getByLabel('Include').inputValue(), 'selection');
        await dialog.getByRole('group', { name: 'Suggested actions' }).getByRole('button', { name: 'Rewrite for clarity' }).click();
        const starterDraft = await question.inputValue();
        assert.match(starterDraft, /Rewrite the attached text/);
        await dialog.getByRole('button', { name: 'Choose a model', exact: true }).click();
        await dialog.getByRole('button', { name: 'local-model:latest', exact: true }).waitFor();
        await dialog.getByRole('button', { name: 'Close', exact: true }).click();
        assert.equal(await question.inputValue(), starterDraft);
        await dialog.getByText('Connect AI', { exact: true }).click();
        const model = dialog.getByRole('textbox', { name: 'Model ID', exact: true });
        const available = dialog.getByLabel('Available models');
        await dialog.getByRole('button', { name: 'Load models' }).click();
        await available.getByRole('option', { name: 'local-model:latest' }).waitFor({ state: 'attached' });
        assert.equal(await model.inputValue(), 'local-model:latest');
        await page.evaluate(() => { window.fixture.models = ['new-model:latest', 'test-model:latest']; });
        await dialog.getByRole('button', { name: 'Refresh models' }).click();
        await available.getByRole('option', { name: 'test-model:latest' }).waitFor({ state: 'attached' });
        assert.equal(await model.inputValue(), 'local-model:latest');
        await available.selectOption('test-model:latest');
        assert.equal(await model.inputValue(), 'test-model:latest');
        await dialog.getByRole('button', { name: 'Test connection', exact: true }).click();
        await dialog.getByRole('status').filter({ hasText: 'Connection works.' }).waitFor();
        assert.equal(await question.inputValue(), starterDraft);
        const chatConnectionTest = await page.evaluate(() => window.fixture.questions.pop());
        assert.equal(chatConnectionTest.model, 'test-model:latest');
        assert.deepEqual(chatConnectionTest.sources, []);
        await dialog.getByRole('button', { name: 'Browse actions' }).click();
        await dialog.getByRole('group', { name: 'Built-in actions' }).getByRole('button', { name: 'Rewrite for clarity' }).click();
        assert.equal(await question.inputValue(), starterDraft);
        await question.fill('/rew');
        await dialog.getByRole('group', { name: 'Matching prompts' }).getByRole('button', { name: 'Rewrite for clarity' }).click();
        assert.match(await question.inputValue(), /Rewrite the attached text/);
        await question.fill('Improve this label.');
        await dialog.getByRole('button', { name: 'Save question as prompt' }).click();
        await dialog.getByLabel('Prompt name').fill('Improve label');
        await dialog.getByRole('button', { name: 'Save prompt', exact: true }).click();
        const thinking = dialog.getByLabel('Thinking level', { exact: true });
        await thinking.selectOption('high');
        assert.equal(await dialog.getByLabel('Response speed', { exact: true }).count(), 0);
        await dialog.getByRole('button', { name: 'Send to local server' }).click();
        await dialog.getByText('Answer 1', { exact: true }).waitFor();
        assert.equal(await dialog.getByLabel('AI service').isDisabled(), true);
        await dialog.getByRole('textbox', { name: 'Follow-up question' }).fill('Make it shorter.');
        await dialog.getByRole('button', { name: 'Model: test-model:latest', exact: true }).click();
        const modelSearch = dialog.getByRole('searchbox', { name: 'Search models' });
        await modelSearch.fill('unmatched');
        await dialog.getByRole('status').filter({ hasText: 'No matching models.' }).waitFor();
        await modelSearch.fill('NEW-MODEL');
        await dialog.getByRole('button', { name: 'new-model:latest', exact: true }).waitFor();
        await modelSearch.press('Enter');
        await dialog.getByRole('button', { name: 'Model: new-model:latest', exact: true }).waitFor();
        await thinking.waitFor();
        assert.equal(await thinking.inputValue(), '');
        await thinking.selectOption('low');
        assert.equal(await dialog.getByRole('textbox', { name: 'Follow-up question' }).inputValue(), 'Make it shorter.');
        await dialog.getByRole('button', { name: 'Send to local server' }).click();
        await dialog.getByText('Answer 2', { exact: true }).waitFor();
        const [firstQuestion, followUp] = await page.evaluate(() => window.fixture.questions);
        assert.equal(firstQuestion.model, 'test-model:latest');
        assert.equal(followUp.model, 'new-model:latest');
        assert.equal(firstQuestion.thinkingLevel, 'high');
        assert.equal(followUp.thinkingLevel, 'low');
        assert.deepEqual(followUp.history, [{ question: 'Improve this label.', answer: 'Answer 1' }]);
        assert.deepEqual(followUp.sources, [{ label: null, markdown: '@review-' }]);
        const followUpQuestion = dialog.getByRole('textbox', { name: 'Follow-up question' });
        await followUpQuestion.fill('Keep this draft.');
        await dialog.getByRole('button', { name: 'Ask a side question' }).click();
        await dialog.getByRole('textbox', { name: 'Side question', exact: true }).fill('What does this mean?');
        const web = dialog.getByLabel('Search the web for this question only');
        const supportsResearch = await web.count();
        if (supportsResearch) {
          await web.check();
          await dialog.getByLabel('Search terms (up to 400 bytes)').fill('public deadline');
          await dialog.getByLabel('Tavily API key (this dialog only)').fill('fixture-key');
          await dialog.getByText('Manage memory', { exact: true }).click();
          await dialog.getByLabel('New memory (up to 400 bytes, 10 items)').fill('Use bullet points');
          await dialog.getByRole('button', { name: 'Remember', exact: true }).click();
          await dialog.getByLabel(/Send saved memories/).check();
        }
        await dialog.getByRole('button', { name: 'Send to local server' }).click();
        await dialog.getByRole('region', { name: 'Side conversation' }).getByText('Answer 3', { exact: true }).waitFor();
        if (supportsResearch) {
          const ask = await page.evaluate(() => window.fixture.questions.at(-1));
          assert.match(ask.question, /Use bullet points/);
          assert.equal(JSON.stringify(ask).includes('fixture-key'), false);
          assert.equal(ask.sources.at(-1).markdown, 'Deadline: Friday');
          assert.equal(await web.isChecked(), false);
          await dialog.getByRole('button', { name: /example.org\/deadline/ }).waitFor();
          await dialog.getByRole('button', { name: 'Clear all memories' }).click();
        }
        assert.deepEqual((await page.evaluate(() => window.fixture.questions.at(-1))).history.map(({ answer }) => answer), ['Answer 1', 'Answer 2']);
        await dialog.getByRole('textbox', { name: 'Side question', exact: true }).fill('Give an example.');
        await dialog.getByRole('button', { name: 'Send to local server' }).click();
        await dialog.getByText('Answer 4', { exact: true }).waitFor();
        if (supportsResearch) {
          const ask = await page.evaluate(() => window.fixture.questions.at(-1));
          assert.doesNotMatch(JSON.stringify(ask), /Use bullet points|Deadline: Friday/);
        }
        assert.deepEqual((await page.evaluate(() => window.fixture.questions.at(-1))).history.map(({ answer }) => answer), ['Answer 1', 'Answer 2', 'Answer 3']);
        await dialog.getByRole('button', { name: 'Return to conversation' }).click();
        assert.equal(await followUpQuestion.inputValue(), 'Keep this draft.');
        assert.equal(await dialog.getByRole('region', { name: 'Side conversation' }).count(), 0);
        await dialog.getByRole('button', { name: 'Send to local server' }).click();
        await dialog.getByText('Answer 5', { exact: true }).waitFor();
        assert.deepEqual((await page.evaluate(() => window.fixture.questions.at(-1))).history.map(({ answer }) => answer), ['Answer 1', 'Answer 2']);

        const reviewReplacement = dialog.getByRole('button', { name: 'Review replacement' });
        await reviewReplacement.click();
        const replacement = dialog.getByRole('group', { name: 'Review replacement' });
        assert.match(await replacement.innerText(), /Original selection\s+@review-\s+Proposed Markdown\s+Answer 5/);
        assert.equal(await editor.innerText(), before);
        await dialog.getByRole('button', { name: 'Keep original' }).click();
        assert.equal(await replacement.count(), 0);
        await reviewReplacement.click();
        await dialog.getByRole('button', { name: 'Replace selection' }).click();
        await dialog.waitFor({ state: 'hidden' });
        assert.match(await editor.innerText(), /Answer 5/);
        assert.doesNotMatch(await editor.innerText(), /@review-/);
        await page.keyboard.press('Control+z');
        assert.equal(await editor.innerText(), before);

        await launch.click();
        await dialog.getByText(/^Connection settings/).click();
        assert.equal(await model.inputValue(), 'new-model:latest');
        await thinking.waitFor();
        assert.equal(await thinking.inputValue(), 'low');
        await question.fill('Summarize this.\n@Tod');
        await dialog.getByRole('group', { name: 'Choose notes as context' }).getByRole('button', { name: 'Today.md' }).click();
        assert.equal(await dialog.getByLabel('Include').inputValue(), 'selected-notes');
        assert.equal((await question.inputValue()).trimEnd(), 'Summarize this.');
        const send = dialog.getByRole('button', { name: 'Send to local server' });
        assert.equal(await send.isDisabled(), true);
        await dialog.getByRole('button', { name: 'Review notes to send' }).click();
        await dialog.getByText('[1] Today.md', { exact: true }).waitFor();
        await send.click();
        await dialog.getByText('Answer 6', { exact: true }).waitFor();
        assert.deepEqual((await page.evaluate(() => window.fixture.questions.at(-1))).sources, [{ label: 'Today.md', markdown: '# Note\n' }]);

        await dialog.getByRole('button', { name: 'New chat' }).click();
        await dialog.getByLabel('Include').selectOption({ label: 'No notes' });
        await dialog.getByRole('button', { name: 'Add notes', exact: true }).click();
        assert.equal(await dialog.getByLabel('Include').inputValue(), 'selected-notes');
        await dialog.getByLabel('Include').selectOption({ label: 'No notes' });
        await question.fill('/Improve');
        await dialog.getByRole('group', { name: 'Matching prompts' }).getByRole('button', { name: 'Improve label' }).click();
        assert.equal(await question.inputValue(), 'Improve this label.');
        await dialog.getByRole('button', { name: 'Send to local server' }).click();
        await dialog.getByText('Answer 7', { exact: true }).waitFor();
        const chat = await page.evaluate(() => window.fixture.questions.at(-1));
        assert.deepEqual([chat.history, chat.sources], [[], []]);
        await dialog.getByRole('button', { name: 'New chat' }).click();
        assert.equal(await dialog.getByRole('region', { name: 'Conversation' }).count(), 0);
        assert.equal(await dialog.getByLabel('AI service').isEnabled(), true);
        await question.fill('Wait for cancellation.');
        await send.click();
        await dialog.getByRole('button', { name: 'Cancel request' }).click();
        await dialog.getByRole('alert').filter({ hasText: 'AI request cancelled.' }).waitFor();
        assert.equal(await dialog.getByRole('region', { name: 'Conversation' }).count(), 0);
        await dialog.getByRole('button', { name: 'Close dialog' }).click();

        if (aiPackage.webview.includes('Matching project workflows')) {
          await launch.click();
          const requestsBefore = await page.evaluate(() => window.fixture.questions.length);
          await showSources();
          await dialog.getByLabel('Include').selectOption('selected-notes');
          await dialog.getByRole('checkbox', { name: 'Today.md', exact: true }).check();
          await dialog.getByRole('button', { name: 'Review notes to send' }).click();
          await dialog.getByText('[1] Today.md', { exact: true }).waitFor();
          await dialog.getByRole('button', { name: 'Browse actions' }).click();
          const browsedWorkflows = dialog.getByRole('group', { name: 'Project workflows', exact: true });
          await browsedWorkflows.getByRole('button', { name: 'Meeting follow-up' }).click();
          await browsedWorkflows.waitFor({ state: 'hidden' });
          const instructions = '1. List decisions.\n2. Draft a follow-up email.';
          assert.equal(await question.inputValue(), instructions);
          await question.fill('/MEETING');
          const workflows = dialog.getByRole('group', { name: 'Matching project workflows' });
          assert.deepEqual(await workflows.getByRole('button').allTextContents(), ['Meeting follow-up', 'Meeting oversized']);
          await workflows.getByRole('button', { name: 'Meeting oversized' }).click();
          await dialog.getByRole('alert').filter({ hasText: 'Keep workflow instructions under 8 KiB.' }).waitFor();
          assert.equal(await question.inputValue(), '/MEETING');
          await workflows.getByRole('button', { name: 'Meeting follow-up' }).click();
          await workflows.waitFor({ state: 'hidden' });
          assert.equal(await question.inputValue(), instructions);
          assert.equal(await page.evaluate(() => window.fixture.questions.length), requestsBefore);
          await send.click();
          const progress = dialog.getByRole('region', { name: 'Workflow progress' });
          const lastRequest = () => page.evaluate(() => window.fixture.questions.at(-1));
          const expectedSources = [{ label: 'Today.md', markdown: '# Note\n' }];
          if (!aiPackage.webview.includes('Workflow progress')) {
            await dialog.getByText(`Answer ${requestsBefore + 1}`, { exact: true }).waitFor();
            const request = await lastRequest();
            assert.equal(request.question, instructions);
            assert.deepEqual(request.sources, expectedSources);
          } else await t.test('AI workflow progress and cancellation', async () => {
            const steps = progress.getByRole('listitem');
            await steps.nth(1).getByText(/Completed/).waitFor();
            assert.match(await steps.nth(0).innerText(), /List decisions\..*Completed/);
            const request = await lastRequest();
            assert.equal(request.question, 'Draft a follow-up email.');
            assert.deepEqual(request.history, [{ question: 'List decisions.', answer: `Answer ${requestsBefore + 1}` }]);
            assert.deepEqual(request.sources, expectedSources);
            await dialog.getByRole('region', { name: 'Conversation', exact: true })
              .getByText(`Answer ${requestsBefore + 2}`, { exact: true }).waitFor();

            await dialog.getByRole('button', { name: 'New chat', exact: true }).click();
            await question.fill('/meeting');
            await workflows.getByRole('button', { name: 'Meeting follow-up' }).click();
            await workflows.waitFor({ state: 'hidden' });
            for (const stopped of [true, false]) {
              const blocked = stopped ? 'Wait for cancellation.' : 'Fail this step.';
              await question.fill(`1. List decisions.\n2. ${blocked}\n3. Never start this step.`);
              const count = await page.evaluate(() => window.fixture.questions.length);
              await send.click();
              if (stopped) {
                await page.waitForFunction((text) => window.fixture.questions.at(-1)?.question === text, blocked);
                await steps.nth(1).getByText(/Running/).waitFor();
                await steps.nth(2).getByText(/Waiting/).waitFor();
                await progress.getByText('View step output', { exact: true }).click();
                await progress.getByText(`Answer ${count + 1}`, { exact: true }).waitFor();
                await dialog.getByRole('button', { name: 'Stop', exact: true }).click();
                await steps.nth(1).getByText(/Cancelled/).waitFor();
              } else {
                await steps.nth(1).getByText(/Failed/).waitFor();
                await steps.nth(1).getByText('Workflow step fixture failed.', { exact: true }).waitFor();
              }
              await steps.nth(0).getByText(/Completed/).waitFor();
              await steps.nth(2).getByText(/Waiting/).waitFor();
              await send.and(page.locator(':enabled')).waitFor();
              assert.deepEqual(await page.evaluate((start) => window.fixture.questions.slice(start).map(({ question }) => question), count),
                ['List decisions.', blocked]);
            }
          });
          await dialog.getByRole('button', { name: 'Close dialog' }).click();
        }

        if (aiPackage.webview.includes('Review in editor')) {
          await (await findCommand('Manage plugins')).click();
          const official = page.getByRole('dialog', { name: 'Official plugins' });
          await official.getByRole('button', { name: /^Installed/ }).click();
          await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Lode AI/ }).click();
          await official.getByRole('button', { name: 'Settings for Lode AI' }).click();
          const reviewMode = official.getByLabel('Replacement review');
          assert.equal(await reviewMode.inputValue(), 'side-by-side');
          await reviewMode.selectOption('inline');
          await official.getByRole('button', { name: 'Close dialog' }).click();

          const readMarkdown = () => editor.evaluate((content) =>
            window.fixture.api.codeMirror.view.EditorView.findFromDOM(content.closest('.cm-editor')).state.doc.toString());
          const original = await readMarkdown();
          for (const action of ['Discard', 'Accept', 'Move selection']) {
            await launch.click();
            await showSources();
            assert.equal(await dialog.getByLabel('Include').inputValue(), 'selection');
            await question.fill('Rewrite this label on two lines.');
            await send.click();
            await dialog.getByRole('button', { name: 'Review in editor' }).click();
            await dialog.waitFor({ state: 'hidden' });
            const actions = editor.getByRole('group', { name: 'Review AI replacement' });
            await actions.waitFor();
            assert.equal(await readMarkdown(), original);
            assert.equal(await editor.locator('.cm-ai-removed').textContent(), 'review-');
            assert.equal(await editor.locator('.cm-ai-added').textContent(), 'approved\nNext line');
            if (action === 'Move selection') {
              await page.keyboard.press('ArrowRight');
            } else {
              await page.keyboard.press('Tab');
              if (action === 'Discard') await page.keyboard.press('Tab');
              assert.equal(await actions.getByRole('button', { name: action }).evaluate((button) => document.activeElement === button), true);
              await page.keyboard.press('Enter');
            }
            await actions.waitFor({ state: 'hidden' });
            if (action === 'Accept') {
              assert.equal(await readMarkdown(), original.replace('@review-', '@approved\nNext line'));
              await page.keyboard.press('Control+z');
            }
            assert.equal(await readMarkdown(), original);
          }
        }

        await page.locator('[data-tree-path="Research"]').click({ button: 'right' });
        await aiMenu.click();
        await page.getByRole('menuitem', { name: 'Ask AI about this folder…' }).click();
        const folderChat = page.getByRole('dialog', { name: 'Ask AI about this folder' });
        const group = folderChat.getByRole('group', { name: 'Notes in Research' });
        const folderSend = folderChat.getByRole('button', { name: 'Send to local server' });
        const earlierRequests = await page.evaluate(() => window.fixture.questions.length);
        await folderChat.getByRole('textbox', { name: 'Question', exact: true }).fill('What is the next milestone?');
        assert.equal(await folderSend.isDisabled(), true);
        await group.getByRole('button', { name: 'Review notes' }).click();
        await group.getByText(/Research\/Overview\.md/).waitFor();
        assert.equal(await group.getByText(/Research archive/).count(), 0);
        await group.getByRole('textbox', { name: 'Find notes (optional)' }).fill('milestone');
        assert.equal(await folderSend.isDisabled(), true);
        await group.getByRole('button', { name: 'Review notes' }).click();
        await group.getByText('[1] Research/Interviews/Notes.md', { exact: true }).waitFor();
        assert.equal(await page.evaluate(() => window.fixture.questions.length), earlierRequests);
        await folderSend.click();
        await folderChat.getByRole('button', { name: '[1] Research/Interviews/Notes.md' }).waitFor();
        const folderRequest = await page.evaluate(() => window.fixture.questions.at(-1));
        assert.deepEqual(folderRequest.history, []);
        assert.deepEqual(folderRequest.sources, [{ label: 'Research/Interviews/Notes.md', markdown: 'The next milestone is a field interview.\n' }]);
        await folderChat.getByRole('textbox', { name: 'New note title' }).fill('Milestone summary');
        await folderChat.getByRole('button', { name: 'Save response as note' }).click();
        await folderChat.waitFor({ state: 'hidden' });
        assert.equal(await page.evaluate(() => window.fixture.readProjectNote('Research/Milestone summary.md')), `Answer ${earlierRequests + 1}`);

        await page.locator('[data-tree-path="Research"]').click({ button: 'right' });
        await aiMenu.click();
        await page.getByRole('menuitem', { name: 'Ask AI about this folder…' }).click();
        await group.getByRole('textbox', { name: 'Find notes (optional)' }).fill('field interview');
        const attachments = group.getByRole('checkbox', { name: 'Also search PDFs and transcripts' });
        assert.equal(await attachments.isChecked(), false);
        await attachments.check();
        await group.getByRole('button', { name: 'Review notes' }).click();
        await group.getByText('[2] Research/Interviews/Recording.vtt · 0:12.500', { exact: true }).waitFor();
        assert.equal(await group.getByText(/Private\.vtt/).count(), 0);
        await folderChat.getByRole('textbox', { name: 'Question', exact: true }).fill('Cite the note and recording.');
        await folderSend.click();
        const response = folderChat.locator('.ai-turn pre').last();
        await response.getByRole('button', { name: '[1] Research/Interviews/Notes.md', exact: true }).click();
        await page.waitForFunction(() => {
          const { EditorView } = window.fixture.api.codeMirror.view;
          const view = EditorView.findFromDOM(document.querySelector('.cm-editor'));
          const main = view?.state.selection.main;
          return main && view.state.sliceDoc(main.from, main.to) === 'field interview';
        });
        await response.getByRole('button', { name: '[2] Research/Interviews/Recording.vtt · 0:12.500', exact: true }).click();
        await page.locator('.search-passage').getByText('0:12.500', { exact: true }).waitFor();
        assert.match(await response.innerText(), /Missing \[3\]\./);
        assert.equal(await response.getByRole('button').count(), 2);
        const citedRequest = await page.evaluate(() => window.fixture.questions.at(-1));
        assert.deepEqual(citedRequest.sources.map(({ label }) => label),
          ['Research/Interviews/Notes.md', 'Research/Interviews/Recording.vtt · 0:12.500']);
        await folderChat.getByRole('button', { name: 'Close dialog' }).click();

        if (aiPackage.manifest.permissions.includes('vault:modify') && aiPackage.webview.includes('Propose edits')) {
          const overview = 'Research/Overview.md';
          const interview = 'Research/Interviews/Notes.md';
          const readNotes = () => page.evaluate((paths) => paths.map(window.fixture.readProjectNote), [overview, interview]);
          const original = await readNotes();
          const setModify = (allowed) => page.evaluate((grant) => window.fixture.setAiModify(grant), allowed);
          const prepare = async () => {
            await launch.click();
            await showSources();
            await dialog.getByLabel('Include').selectOption('selected-notes');
            for (const path of [overview, interview]) await dialog.getByRole('checkbox', { name: path, exact: true }).check();
            await dialog.getByRole('button', { name: 'Review notes to send' }).click();
            await dialog.getByText(`[2] ${interview}`, { exact: true }).waitFor();
            await question.fill('Clarify the research notes.');
          };
          const propose = dialog.getByRole('button', { name: 'Propose edits', exact: true });
          const review = dialog.getByRole('group', { name: 'Review proposed edits' });
          const apply = review.getByRole('button', { name: 'Apply selected edits (2)', exact: true });
          await setModify(false);
          await prepare();
          assert.equal(await propose.count(), 0);
          await send.and(page.locator(':enabled')).waitFor();
          await dialog.getByRole('button', { name: 'Close dialog' }).click();
          await setModify(true);

          await prepare();
          await propose.click();
          await review.waitFor();
          assert.deepEqual(await readNotes(), original);
          assert.deepEqual((await page.evaluate(() => window.fixture.questions.at(-1))).history, []);
          assert.equal(await review.getByRole('button', { name: 'Apply selected edits (0)', exact: true }).isDisabled(), true);
          await review.getByRole('checkbox', { name: `Approve edit 1 in ${overview}` }).check();
          await review.getByRole('checkbox', { name: `Approve edit 3 in ${interview}` }).check();

          await setModify(false);
          await apply.click();
          await dialog.getByRole('alert').filter({ hasText: 'vault:modify' }).waitFor();
          assert.deepEqual(await readNotes(), original);
          await setModify(true);
          await page.evaluate(([path, markdown]) => window.fixture.updateProjectFile(path, markdown), [interview, 'Changed on disk.\n']);
          await apply.click();
          await dialog.getByRole('alert').filter({ hasText: 'changed. Read it again' }).waitFor();
          assert.deepEqual(await readNotes(), [original[0], 'Changed on disk.\n']);
          await page.evaluate(([path, markdown]) => window.fixture.updateProjectFile(path, markdown), [interview, original[1]]);

          await apply.click();
          await dialog.getByRole('status').filter({ hasText: 'Selected edits applied' }).waitFor();
          assert.deepEqual(await readNotes(), ['# Research summary\n', 'The next milestone is a site visit.\n']);
          await dialog.getByRole('button', { name: 'Close dialog' }).click();
          await (await findCommand('Undo last project change')).click();
          await page.waitForFunction(([overview, interview, ...original]) =>
            [overview, interview].every((path, index) => window.fixture.readProjectNote(path) === original[index]),
            [overview, interview, ...original]);
        }

        await launch.click();
        await dialog.getByText(/^Connection settings/).click();
        await dialog.getByLabel('AI service').selectOption('open-ai');
        const speed = dialog.getByLabel('Response speed', { exact: true });
        await speed.selectOption('fast');
        await dialog.getByRole('button', { name: 'Close dialog' }).click();
        await launch.click();
        await speed.waitFor();
        assert.equal(await speed.inputValue(), 'fast');
        await showSources();
        await dialog.getByLabel('Include').selectOption('none');
        await question.fill('Is my speed preference active?');
        await dialog.getByRole('button', { name: 'Send to OpenAI', exact: true }).click();
        await dialog.getByText('Use latest response', { exact: true }).waitFor();
        assert.equal((await page.evaluate(() => window.fixture.questions.at(-1))).speed, 'fast');
        await dialog.getByRole('button', { name: 'Close dialog' }).click();

        if (contextActions) {
          const codeNote = page.locator('[data-tree-path="Code sample.md"]');
          await codeNote.click();
          const requestCount = await page.evaluate(() => window.fixture.questions.length);
          const explain = async (target) => {
            await target.dispatchEvent('contextmenu', { bubbles: true });
            await aiMenu.click();
            assert.equal(await page.getByRole('menuitem', { name: 'Paraphrase', exact: true }).count(), 0);
            await page.getByRole('menuitem', { name: 'Explain code', exact: true }).click();
            await question.waitFor();
            assert.match(await question.inputValue(), /^Explain what the selected code does/);
            await showSources();
            assert.equal(await dialog.getByLabel('Include').inputValue(), 'selection');
            await dialog.getByText('[1] Selected text', { exact: true }).click();
            await dialog.getByText('const total = 2 + 3;', { exact: true }).waitFor();
            await dialog.getByRole('button', { name: 'Close dialog' }).click();
          };
          await (await findCommand('Switch to Source')).click();
          await editor.evaluate((element) => {
            const view = window.fixture.api.codeMirror.view.EditorView.findFromDOM(element.closest('.cm-editor'));
            const line = view.state.doc.line(2);
            view.dispatch({ selection: { anchor: line.from, head: line.to } });
          });
          await explain(editor);
          await (await findCommand('Switch to Live Preview')).click();
          const codeField = page.locator('.cm-live-code-body textarea');
          await codeField.evaluate((field) => field.select());
          await explain(codeField);
          await (await findCommand('Switch to Read')).click();
          const code = page.locator('.reading-pane pre code');
          await code.evaluate((element) => window.getSelection().selectAllChildren(element));
          await explain(code);
          assert.equal(await page.evaluate(() => window.fixture.questions.length), requestCount);
          await (await findCommand('Switch to Live Preview')).click();
        }

        if (aiPackage.webview.includes('mountSearchAnswer(')) {
          await (await findCommand('Search project')).click();
          const query = page.getByRole('textbox', { name: 'Search project', exact: true });
          const searchQuery = 'path:"Research/Meeting outside.md" line:workflow';
          const ask = page.getByRole('button', { name: 'Answer with AI', exact: true });
          const answer = page.getByRole('region', { name: 'AI search answer' });
          const requestsBefore = await page.evaluate(() => window.fixture.questions.length);
          await query.fill(searchQuery);
          await ask.waitFor();
          assert.equal(await page.evaluate(() => window.fixture.questions.length), requestsBefore);
          await ask.click();
          const citation = answer.getByRole('button', { name: 'Open source [1]: Research/Meeting outside.md', exact: true });
          await citation.waitFor();
          const sent = await page.evaluate(() => window.fixture.questions.at(-1));
          assert.ok(sent.question.endsWith(`Search: ${searchQuery}`));
          assert.deepEqual(sent.sources, [{ label: null, markdown: 'Not a workflow.' }]);
          assert.equal(sent.history, undefined);
          await citation.click();
          await page.getByRole('tab', { name: /Meeting outside/, selected: true }).waitFor();

          await page.evaluate(() => { window.fixture.searchAnswer = 'Invalid source [2].'; });
          await ask.click();
          await answer.getByText('The matching excerpts did not yield a short answer with citations.').waitFor();
          assert.equal(await citation.count(), 0);
          await page.evaluate(() => { window.fixture.searchAnswer = null; window.fixture.searchAnswerRequest = null; });
          await ask.click();
          await page.waitForFunction(() => window.fixture.searchAnswerRequest);
          await query.fill('no-such-search-answer');
          await page.waitForFunction(() => window.fixture.searchAnswerCancelled);
          await answer.waitFor({ state: 'hidden' });
          await page.getByRole('tab', { name: 'Files', exact: true }).click();
        }

        if (aiPackage.webview.includes('Attach an Office file')) {
          await launch.click();
          const include = dialog.getByLabel('Include');
          if (!await include.isVisible()) await showSources();
          await include.selectOption('none');
          const filePicker = dialog.getByLabel('Attach an Office file', { exact: true });
          const require = createRequire(import.meta.url);
          const JSZip = createRequire(require.resolve('docx-preview'))('jszip');
          const zip = new JSZip();
          zip.file('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
            <w:body><w:p><w:r><w:t>The Office fixture identifies Cedar.</w:t></w:r></w:p></w:body>
          </w:document>`);
          const docx = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
          const requestCount = await page.evaluate(() => window.fixture.questions.length);
          await filePicker.setInputFiles({ name: 'Unreadable.docx', mimeType: 'application/octet-stream', buffer: Buffer.from('invalid') });
          await dialog.getByText('This Office file could not be read.', { exact: false }).waitFor();
          await filePicker.setInputFiles({ name: 'Brief.docx', mimeType: 'application/octet-stream', buffer: docx });
          await dialog.getByText('Brief.docx', { exact: true }).click();
          await dialog.getByText('Paragraph 1: The Office fixture identifies Cedar.', { exact: true }).waitFor();
          assert.equal(await page.evaluate(() => window.fixture.questions.length), requestCount);
          await question.fill('What does the Office attachment identify?');
          await dialog.getByRole('button', { name: /^Send to / }).click();
          await dialog.getByRole('group', { name: 'Sources sent' }).getByText('[1] Brief.docx', { exact: true }).waitFor();
          assert.deepEqual((await page.evaluate(() => window.fixture.questions.at(-1))).sources,
            [{ label: 'Brief.docx', markdown: 'Paragraph 1: The Office fixture identifies Cedar.' }]);
          await dialog.getByRole('button', { name: 'Remove attachment: Brief.docx', exact: true }).click();
          await dialog.getByRole('textbox', { name: 'Follow-up question' }).fill('Continue without the file.');
          await dialog.getByRole('button', { name: /^Send to / }).click();
          await page.waitForFunction((count) => window.fixture.questions.length === count + 2, requestCount);
          assert.deepEqual((await page.evaluate(() => window.fixture.questions.at(-1))).sources, []);
          await dialog.getByRole('button', { name: 'Close dialog' }).click();
        }

        if (aiPackage.webview.includes('Propose project action')) await t.test('AI project actions require approval and reject stale previews', async () => {
          await launch.click();
          await dialog.getByText('Propose project action', { exact: true }).click();
          const action = dialog.getByLabel('Action', { exact: true });
          const target = dialog.getByLabel('Target file', { exact: true });
          const request = dialog.getByLabel('Describe the change', { exact: true });
          const preview = dialog.getByRole('group', { name: 'Project action preview' });
          const propose = async (instruction, before, after) => {
            await request.fill(instruction);
            await dialog.getByRole('button', { name: 'Generate action preview' }).click();
            await preview.getByText(before, { exact: true }).waitFor();
            await preview.getByText(after, { exact: true }).waitFor();
          };
          const approve = async () => {
            await preview.getByRole('button', { name: 'Approve and apply' }).click();
            await dialog.getByRole('status').filter({ hasText: 'Approved action applied.' }).waitFor();
          };
          const hasFile = (path) => page.evaluate((path) => window.fixture.hasProjectNote(path), path);
          await target.selectOption('Action receipt.txt');
          await propose('Rename the receipt.', 'Action receipt.txt', 'Approved receipt.txt');
          await preview.getByRole('button', { name: 'Discard proposal' }).click();
          assert.equal(await hasFile('Action receipt.txt'), true);
          assert.equal(await hasFile('Approved receipt.txt'), false);
          await propose('Rename the receipt.', 'Action receipt.txt', 'Approved receipt.txt');
          await approve();
          assert.equal(await hasFile('Action receipt.txt'), false);
          assert.equal(await page.evaluate(() => window.fixture.readProjectNote('Approved receipt.txt')), 'Receipt');

          await action.selectOption('move');
          await target.selectOption('Action plan.md');
          await propose('Move it to Research.', 'Action plan.md', 'Research/Action plan.md');
          await page.evaluate(() => window.fixture.updateProjectFile('Action plan.md', '# Action plan\n\n- [ ] Send the invoice\n\nAdded outside Lode.\n'));
          await preview.getByRole('button', { name: 'Approve and apply' }).click();
          await dialog.getByRole('alert').filter({ hasText: 'The file changed after the preview.' }).waitFor();
          assert.equal(await hasFile('Research/Action plan.md'), false);
          await propose('Move it to Research.', 'Action plan.md', 'Research/Action plan.md');
          assert.equal(await hasFile('Research/Action plan.md'), false);
          await approve();
          assert.equal(await hasFile('Action plan.md'), false);

          await action.selectOption('task');
          const moved = 'Research/Action plan.md';
          await target.selectOption(moved);
          const readMoved = () => page.evaluate((path) => window.fixture.readProjectNote(path), moved);
          await propose('Mark the invoice task complete.', '- [ ] Send the invoice', '- [x] Send the invoice');
          await preview.getByText(`${moved}, line 3`, { exact: true }).waitFor();
          assert.match(await readMoved(), /- \[ \] Send the invoice/);
          await approve();
          assert.match(await readMoved(), /- \[x\] Send the invoice\n\nAdded outside Lode\./);
          await dialog.getByRole('button', { name: 'Close dialog' }).click();
          await (await findCommand('Undo last project change')).click();
          await page.waitForFunction((path) => window.fixture.readProjectNote(path).includes('- [ ] Send the invoice'), moved);
        });

        if (aiPackage.webview.includes('mountMcp(')) {
          await (await findCommand('Manage plugins')).click();
          const official = page.getByRole('dialog', { name: 'Official plugins' });
          await official.getByRole('button', { name: /^Installed/ }).click();
          await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Lode AI/ }).click();
          await official.getByRole('button', { name: 'Settings for Lode AI' }).click();
          await official.getByRole('button', { name: 'Local MCP sharing' }).click();
          const mcp = page.getByRole('dialog', { name: 'Local MCP' });
          await mcp.getByLabel('Folder to share').selectOption('Research');
          const allowDrafts = mcp.getByRole('checkbox', { name: 'Allow draft proposals' });
          assert.equal(await allowDrafts.isChecked(), false);
          await allowDrafts.check();
          const includesPdfs = aiPackage.webview.includes('Include PDF attachments');
          const allowAttachments = mcp.getByRole('checkbox', { name: 'Include PDF attachments' });
          if (includesPdfs) {
            assert.equal(await allowAttachments.isChecked(), false);
            await allowAttachments.check();
          }
          if (aiPackage.webview.includes('Copy remembered configuration')) {
            const allowEdits = mcp.getByRole('checkbox', { name: 'Allow edits to existing notes' });
            await allowEdits.check();
          }
          await mcp.getByRole('button', { name: 'Start sharing' }).click();
          const pdfSharing = mcp.getByText('Approved clients can search PDF text in this folder.');
          if (includesPdfs) await pdfSharing.waitFor();
          await mcp.getByText('Research/Proposed.md', { exact: true }).click();
          assert.equal(await mcp.locator('details[open] pre').textContent(), '# Draft\n\n<b>raw Markdown</b>');
          assert.equal(await page.evaluate(() => window.fixture.hasProjectNote('Research/Proposed.md')), false);
          await mcp.getByRole('button', { name: 'Save new note' }).click();
          await mcp.getByText('Research/Proposed.md', { exact: true }).waitFor({ state: 'hidden' });
          assert.equal(await page.evaluate(() => window.fixture.readProjectNote('Research/Proposed.md')), '# Draft\n\n<b>raw Markdown</b>');
          await mcp.getByText('Research/Dismissed.md', { exact: true }).click();
          await mcp.getByRole('button', { name: 'Dismiss draft' }).click();
          if (aiPackage.webview.includes('Copy client configuration')) {
            await mcp.getByLabel('Configuration format').selectOption('vscode');
            await mcp.getByRole('button', { name: 'Copy client configuration' }).click();
            assert.deepEqual(JSON.parse(await page.evaluate(() => window.fixture.copiedText)), {
              servers: { lode: { type: 'http', url: 'http://127.0.0.1:1234/mcp', headers: { Authorization: 'Bearer test' } } },
            });
            if (aiPackage.webview.includes('Download command-line script')) {
              await mcp.getByLabel('Configuration format').selectOption('cli-json');
              await mcp.getByRole('button', { name: 'Copy client configuration' }).click();
              assert.deepEqual(JSON.parse(await page.evaluate(() => window.fixture.copiedText)), {
                url: 'http://127.0.0.1:1234/mcp', token: 'test', format: 'json',
              });
              const [download] = await Promise.all([
                page.waitForEvent('download', { timeout: 5000 }),
                mcp.getByRole('button', { name: 'Download command-line script' }).click(),
              ]);
              assert.equal(download.suggestedFilename(), 'lode-cli.mjs');
              assert.equal(await download.failure(), null);
              await mcp.getByLabel('Configuration format').selectOption('vscode');
            }
            await mcp.getByText('Research/Overview.md', { exact: true }).click();
            const diff = mcp.locator('details[open]').getByLabel('Proposed text diff');
            assert.equal(await diff.textContent(), '− Research overview+ Research summary');
            assert.equal(await page.evaluate(() => window.fixture.readProjectNote('Research/Overview.md')), '# Research overview\n');
            await mcp.getByRole('button', { name: 'Apply edit' }).click();
            await mcp.getByText('Research/Overview.md', { exact: true }).waitFor({ state: 'hidden' });
            assert.equal(await page.evaluate(() => window.fixture.readProjectNote('Research/Overview.md')), '# Research summary\n');
            await mcp.getByText('Research/Interviews/Notes.md', { exact: true }).click();
            await mcp.getByRole('button', { name: 'Apply edit' }).click();
            await mcp.getByRole('alert').filter({ hasText: 'The note changed.' }).waitFor();
            assert.equal(await page.evaluate(() => window.fixture.readProjectNote('Research/Interviews/Notes.md')), 'An outside edit won.\n');
            await mcp.getByRole('button', { name: 'Dismiss draft' }).click();
          }
          await mcp.getByText('No drafts are awaiting review.').waitFor();
          assert.equal(await page.evaluate(() => window.fixture.hasProjectNote('Research/Dismissed.md')), false);
          if (aiPackage.webview.includes('Copy remembered configuration')) {
            await mcp.getByRole('button', { name: 'Test connection' }).click();
            await mcp.getByText('Local MCP endpoint replied.').waitFor();
            await mcp.getByRole('button', { name: 'Remember', exact: true }).click();
            if (includesPdfs) await mcp.getByRole('group', { name: 'Remembered clients' }).getByText(/PDF attachments/).first().waitFor();
            await mcp.getByRole('button', { name: 'Copy remembered configuration' }).click();
            assert.equal(JSON.parse(await page.evaluate(() => window.fixture.copiedText)).servers.lode.headers.Authorization, 'Bearer remembered-test');
            await mcp.getByRole('button', { name: 'Revoke access' }).click();
            await mcp.getByRole('group', { name: 'Remembered clients' }).waitFor({ state: 'hidden' });
            await page.evaluate(() => window.fixture.queueMcpProposals(
              { id: 'batch-smoke', kind: 'batch', client: 'Fixture', path: '2 notes', edits: [
                { path: 'Research/Overview.md', oldText: 'Research summary', newText: 'Batch summary', line: 1, column: 3 },
                { path: 'Research/Interviews/Notes.md', oldText: 'An outside edit won.', newText: 'Skipped', line: 1, column: 1 },
              ] },
              { id: 'daily-smoke', kind: 'daily', client: 'Fixture', path: '2026-12-23', date: '2026-12-23' },
            ));
            const batch = mcp.locator('details').filter({ hasText: 'Batch · 2 notes' });
            await batch.locator('summary').click();
            assert.equal(await batch.getByRole('button', { name: 'Apply selected edits' }).isEnabled(), false);
            await batch.getByRole('checkbox', { name: 'Research/Overview.md' }).check();
            await batch.getByRole('button', { name: 'Apply selected edits' }).click();
            await batch.waitFor({ state: 'hidden' });
            assert.equal(await page.evaluate(() => window.fixture.readProjectNote('Research/Overview.md')), '# Batch summary\n');
            assert.equal(await page.evaluate(() => window.fixture.readProjectNote('Research/Interviews/Notes.md')), 'An outside edit won.\n');
            await mcp.getByRole('button', { name: 'Undo latest MCP batch' }).click();
            await mcp.getByRole('button', { name: 'Undo latest MCP batch' }).waitFor({ state: 'hidden' });
            assert.equal(await page.evaluate(() => window.fixture.readProjectNote('Research/Overview.md')), '# Research summary\n');
            const daily = mcp.locator('details').filter({ hasText: 'Daily note for 2026-12-23' });
            await daily.locator('summary').click();
            await daily.getByRole('button', { name: 'Create or open daily note' }).click();
            await mcp.getByRole('alert').filter({ hasText: 'outside the shared folder' }).waitFor();
            await daily.getByRole('button', { name: 'Dismiss draft' }).click();
          }
          await mcp.getByRole('button', { name: 'Stop sharing' }).click();
          await mcp.getByRole('button', { name: 'Start sharing' }).waitFor();
          await allowDrafts.uncheck();
          if (includesPdfs) await allowAttachments.uncheck();
          await mcp.getByRole('button', { name: 'Start sharing' }).click();
          await mcp.getByText('Read-only access.', { exact: false }).waitFor();
          assert.equal(await pdfSharing.count(), 0);
          if (aiPackage.webview.includes('Copy remembered configuration')) {
            await mcp.getByRole('button', { name: 'Stop sharing' }).click();
            await mcp.getByLabel('Folder to share').selectOption('');
            await allowDrafts.check();
            await mcp.getByRole('button', { name: 'Start sharing' }).click();
            await mcp.getByText('New note and edit proposals are allowed.', { exact: false }).waitFor();
            await page.evaluate(() => window.fixture.queueMcpProposals(
              { id: 'daily-create', kind: 'daily', client: 'Fixture', path: '2026-12-23', date: '2026-12-23' },
            ));
            const daily = mcp.locator('details').filter({ hasText: 'Daily note for 2026-12-23' });
            await daily.locator('summary').click();
            await daily.getByRole('button', { name: 'Create or open daily note' }).click();
            const template = page.getByRole('dialog', { name: 'Create daily note' });
            await template.getByLabel('Focus').fill('Ship MCP updates');
            await template.getByRole('button', { name: 'Create note', exact: true }).click();
            await mcp.getByText('New note and edit proposals are allowed.', { exact: false }).waitFor();
            await daily.waitFor({ state: 'hidden' });
            assert.equal(await page.evaluate(() => window.fixture.readProjectNote('Journal/Work/Work 2026-12-23.md')), '# Journal 2026-12-23\n\n## Plan\nShip MCP updates\n');
          }
          await mcp.getByRole('button', { name: 'Close dialog' }).click();
          await page.getByRole('button', { name: 'MCP sharing', exact: true }).waitFor();
          await (await findCommand('Manage plugins')).click();
          await official.getByRole('button', { name: /^Installed/ }).click();
          await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Lode AI/ }).click();
          await official.getByRole('switch', { name: 'Enable Lode AI for this project' }).click();
          await page.waitForFunction(() => window.fixture.mcpProject === null);
          await official.getByRole('button', { name: 'Close dialog' }).click();
          await page.getByRole('button', { name: 'MCP sharing', exact: true }).waitFor({ state: 'hidden' });
          await page.locator('[data-tree-path="Today.md"]').click({ button: 'right' });
          assert.equal(await aiMenu.count(), 0);
          await page.keyboard.press('Escape');
          if (aiPackage.webview.includes('mountSearchAnswer(')) {
            await (await findCommand('Search project')).click();
            await page.getByRole('textbox', { name: 'Search project', exact: true }).fill('line:workflow');
            await page.getByRole('list', { name: 'Search results', exact: true })
              .getByRole('button', { name: /Meeting outside\.md/ }).waitFor();
            assert.equal(await page.getByRole('button', { name: 'Answer with AI', exact: true }).count(), 0);
            await page.getByRole('tab', { name: 'Files', exact: true }).click();
          }
        }
      }

      await (await findCommand('Open community plugins')).click();
      await searchPlugins.fill('Review fixture');
      const importAccessPackage = (version) => page.locator('input[type=file][accept=".lode-plugin"]').setInputFiles({
        name: 'access.lode-plugin', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({
          manifest: {
            id: 'example.access', name: 'Access fixture', author: 'Example', description: 'Review requested access',
            version, apiVersion: 15, platforms: ['desktop', 'mobile'],
            permissions: ['vault:read', 'editor:read', 'network:request', 'app:trusted', 'process:run'],
            networkOrigins: ['https://example.com', 'https://example.org:8443'], pasteTransform: true,
            editor: ['analyze'], events: ['note-open', 'timer'], timers: ['check'],
          },
        })),
      });
      await importAccessPackage('1.0.0');
      await installReview.getByRole('button', { name: 'Keep disabled' }).click();
      await searchPlugins.waitFor({ state: 'hidden' });
      const enable = page.getByRole('switch', { name: 'Enable Access fixture for this project' });
      assert.equal(await enable.isChecked(), false);
      const access = page.getByRole('article').filter({ has: page.getByRole('heading', { name: 'Access fixture' }) });
      const row = (container, capability) => container.getByRole('row').filter({ hasText: capability });
      const trust = access.getByRole('checkbox', { name: 'Grant permission to run with Lode’s app-window privileges' });
      await access.getByText('Runs with Lode’s app-window privileges', { exact: true }).waitFor();
      await trust.and(page.locator(':checked')).waitFor();
      await trust.uncheck();
      assert.match(await row(access, 'Send HTTPS requests').innerText(), /https:\/\/example\.com, https:\/\/example\.org:8443\s+Off/);
      await access.getByRole('checkbox', { name: 'Grant permission to read the active editor' }).uncheck();
      assert.match(await row(access, 'Analyze notes').innerText(), /Off$/);
      await enable.click();
      const review = page.getByRole('dialog', { name: 'Enable plugin' });
      await review.getByRole('table', { name: 'Project access' }).waitFor();
      assert.equal(await review.evaluate((dialog) => dialog.scrollTop), 0);
      assert.match(await row(review, 'Read, search, and open notes').innerText(), /Allow on enable$/);
      assert.match(await row(review, 'Process and transform pasted text').innerText(), /Enabled with plugin$/);
      assert.match(await row(review, 'React to project activity').innerText(), /opened note paths/);
      assert.match(await row(review, 'Run timer or job hooks').innerText(), /Off$/);
      assert.match(await review.innerText(), /Lode does not vet community plugins for security/);
      await review.getByRole('button', { name: 'Back to plugins' }).click();
      assert.equal(await enable.isChecked(), false);
      await enable.click();
      await review.getByRole('button', { name: 'Enable', exact: true }).click();
      await row(access, 'Process and transform pasted text').getByText('Allowed', { exact: true }).waitFor();
      assert.match(await row(access, 'Read the active editor').innerText(), /Off$/);
      assert.match(await row(access, 'Run with Lode’s app-window privileges').innerText(), /Off$/);
      assert.equal(await page.evaluate(() => window.fixture.importedTrustedReleases), undefined);

      await trust.click();
      const trustRelease = page.getByRole('dialog', { name: 'Trust this plugin release' });
      await trustRelease.getByRole('button', { name: 'Trust release' }).click();
      await row(access, 'Run with Lode’s app-window privileges').getByText('Allowed', { exact: true }).waitFor();
      await page.waitForFunction(() => window.fixture.importedTrustedReleases === 1);

      await backToPlugins.click();
      assert.equal(await searchPlugins.inputValue(), 'Review fixture');
      await importAccessPackage('1.0.1');
      await installReview.getByText(/runs? with Lode’s app-window privileges/i).first().waitFor();
      assert.equal(await page.evaluate(() => window.fixture.importedTrustedReleases), 1);
      const permissions = installReview.getByRole('table', { name: 'Project access' });
      await permissions.waitFor({ state: 'hidden' });
      await installReview.getByText('Review permissions', { exact: true }).click();
      assert.match(await row(permissions, 'Run with Lode’s app-window privileges').innerText(), /Allow on enable$/);
      assert.match(await row(permissions, 'Send HTTPS requests').innerText(), /Off$/);
      await installReview.getByRole('button', { name: 'Enable and trust' }).click();
      await access.getByText(/^v1\.0\.1/).waitFor();
      await page.waitForFunction(() => window.fixture.importedTrustedReleases === 2);
      await trust.and(page.locator(':checked')).waitFor();
      assert.equal(await enable.isChecked(), true);

      await trust.click();
      await row(access, 'Run with Lode’s app-window privileges').getByText('Off', { exact: true }).waitFor();
      assert.equal(await enable.isChecked(), true);
      await page.waitForFunction(() => window.fixture.importedCleanups === 2);
      await backToPlugins.click();
      await importAccessPackage('1.0.1');
      await community.getByRole('status').filter({ hasText: /^Access fixture installed\.$/ }).waitFor();
      assert.equal(await trust.isChecked(), false);
      assert.equal(await page.evaluate(() => window.fixture.importedTrustedReleases), 2);

      if (!mobile) {
        await page.getByRole('button', { name: 'Close dialog' }).click();
        const terminalCommand = await findCommand('Open Project Terminal');
        assert.equal(await terminalCommand.getAttribute('aria-disabled'), 'true');
        assert.match(await terminalCommand.innerText(), /Allow terminal access for this project/);
        await page.keyboard.press('Escape');
        assert.equal(await (await findCommand('Open Terminal Here')).getAttribute('aria-disabled'), 'true');
        await page.keyboard.press('Escape');
        const folder = page.locator('[data-tree-path="Shell & notes"]');
        const terminalHere = page.getByRole('menuitem', { name: 'Open Terminal Here', exact: true });
        await folder.click({ button: 'right' });
        await page.getByRole('menu', { name: 'Context menu' }).waitFor();
        assert.equal(await terminalHere.count(), 0);
        await page.keyboard.press('Escape');
        await (await findCommand('Manage plugins')).click();
        await page.getByRole('button', { name: /^Installed/ }).click();
        await page.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Project Terminal/ }).click();
        const allowShell = page.getByRole('checkbox', { name: 'Grant permission to open a local shell' });
        await allowShell.click();
        await allowShell.and(page.locator(':checked')).waitFor();
        await page.getByRole('button', { name: 'Close dialog' }).click();
        const checkLaunch = async (choose, expectedFolder) => {
          const before = await page.evaluate(() => window.fixture.terminalOpens.length);
          await choose();
          await page.waitForFunction((count) => window.fixture.terminalOpens.length === count + 1, before);
          const launch = await page.evaluate(() => window.fixture.terminalOpens.at(-1));
          assert.equal(launch.root, 'C:/Review fixture');
          assert.equal(launch.folder, expectedFolder);
          await page.getByRole('dialog', { name: 'Project Terminal' }).waitFor({ state: 'hidden' });
        };
        await checkLaunch(async () => (await findCommand('Open Project Terminal')).click(), undefined);
        await checkLaunch(async () => {
          await folder.click({ button: 'right' });
          await terminalHere.click();
        }, 'Shell & notes');
        await folder.click();
        await page.locator('[data-tree-path="Shell & notes/Nested"]').click();
        const nestedNote = page.locator('[data-tree-path="Shell & notes/Nested/Terminal note.md"]');
        await checkLaunch(async () => {
          await nestedNote.click({ button: 'right' });
          await terminalHere.click();
        }, 'Shell & notes/Nested');
        await nestedNote.click();
        const noteTab = page.getByRole('tab', { name: 'Terminal note', exact: true });
        await noteTab.waitFor();
        await checkLaunch(async () => {
          await noteTab.click({ button: 'right' });
          await terminalHere.click();
        }, 'Shell & notes/Nested');
        await checkLaunch(async () => (await findCommand('Open Terminal Here')).click(), 'Shell & notes/Nested');
      } else {
        await page.getByRole('button', { name: 'Close dialog', exact: true }).click();
      }

      if (chartsPackage) {
        await (await findCommand('Switch to Source')).click();
        const table = '| Week | Cost |\n| --- | ---: |\n| Jun 1 | 42 |\n| Jun 8 | 55 |\n';
        await editor.waitFor();
        await page.evaluate((markdown) => {
          const { EditorView } = window.fixture.api.codeMirror.view;
          const view = EditorView.findFromDOM(document.querySelector('.cm-editor'));
          view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: markdown }, selection: { anchor: 3 } });
        }, table);
        const setup = page.getByRole('dialog', { name: 'Create offline chart' });
        await (await findCommand('Create offline chart')).click();
        assert.equal(await setup.getByLabel('Data source').inputValue(), 'table');
        await setup.getByLabel('Chart type').selectOption('line');
        await setup.getByRole('button', { name: 'Insert chart' }).click();
        await setup.waitFor({ state: 'hidden' });
        assert.match(await editor.innerText(), /lode-chart-table:.+\s+[\s\S]*```lode-chart/);

        for (const path of ['Chart fixture.csv', 'Chart fixture.tsv']) {
          await (await findCommand('Create offline chart')).click();
          await setup.getByLabel('Data source').selectOption({ label: 'Local CSV or TSV' });
          await setup.locator(`datalist option[value="${path}"]`).waitFor({ state: 'attached' });
          await setup.getByLabel(/CSV or TSV path/).fill(path);
          await setup.getByRole('button', { name: 'Insert chart' }).click();
          await setup.waitFor({ state: 'hidden' });
        }
        await (await findCommand('Switch to Live Preview')).click();
        const tableChart = page.getByRole('img', { name: 'line chart: Cost by Week, 2 points' });
        const csvChart = page.getByRole('img', { name: 'bar chart: Total by Month, 2 points' });
        const tsvChart = page.getByRole('img', { name: 'bar chart: Hours by Week, 2 points' });
        await tableChart.waitFor();
        await page.getByRole('img', { name: 'bar chart: Hours by Week, 1 points' }).waitFor();
        await page.evaluate(() => {
          window.fixture.updateProjectFile('Chart fixture.csv', 'Month,Total\nJun,12\nJul,24\n');
          window.fixture.updateProjectFile('Chart fixture.tsv', 'Week\tHours\nJun 1\t7\nJun 8\t9\n');
        });
        await csvChart.waitFor();
        await tsvChart.waitFor();

        await (await findCommand('Switch to Read')).click();
        await tableChart.waitFor();
        await csvChart.waitFor();
        await tsvChart.waitFor();
        await (await findCommand('Manage plugins')).click();
        const official = page.getByRole('dialog', { name: 'Official plugins' });
        await official.getByRole('button', { name: /^Installed/ }).click();
        await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Offline Charts/ }).click();
        await official.getByRole('checkbox', { name: 'Grant permission to read and search attachments' }).uncheck();
        await official.getByRole('button', { name: 'Close dialog' }).click();
        await tableChart.waitFor();
        await csvChart.waitFor({ state: 'detached' });
        await tsvChart.waitFor({ state: 'detached' });
        const deniedCharts = page.locator('.lode-chart-detail').filter({ hasText: 'This operation needs attachments:read' });
        await deniedCharts.nth(1).waitFor();

        await (await findCommand('Manage plugins')).click();
        await official.getByRole('button', { name: /^Installed/ }).click();
        await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Offline Charts/ }).click();
        await official.getByRole('switch', { name: 'Enable Offline Charts for this project' }).uncheck();
        await official.getByRole('button', { name: 'Close dialog' }).click();
        await tableChart.waitFor({ state: 'detached' });
        await csvChart.waitFor({ state: 'detached' });
        await tsvChart.waitFor({ state: 'detached' });
        const fallback = page.locator('pre > code.language-lode-chart:visible');
        assert.deepEqual((await fallback.allTextContents()).map((code) => JSON.parse(code).source.kind).sort(), ['csv', 'table', 'tsv']);
      }

      if (spreadsheetPackage && !mobile) {
        await page.evaluate(() => window.fixture.api.workspace.openFile('Workbook fixture.xlsx'));
        const spreadsheet = page.getByRole('region', { name: 'Spreadsheet Workbook fixture.xlsx' });
        await spreadsheet.getByRole('button', { name: 'B1, 20', exact: true }).waitFor();
        const denied = await page.evaluate(async () => {
          try {
            await window.fixture.api.projectFiles.replace({ path: 'Workbook fixture.xlsx', size: 0, stamp: '' }, new Blob());
          } catch (error) { return error.message; }
        });
        assert.match(denied, /attachments:write/);
        await spreadsheet.getByRole('textbox', { name: 'Edit A1' }).fill('30');
        await spreadsheet.getByRole('button', { name: 'Apply', exact: true }).click();
        await spreadsheet.getByRole('button', { name: 'B1, 60', exact: true }).waitFor();
        await spreadsheet.getByRole('button', { name: 'Save', exact: true }).click();
        await spreadsheet.getByRole('status').getByText('Saved.', { exact: true }).waitFor();
        const { read } = await import('xlsx');
        const edited = read(Uint8Array.from(await page.evaluate(() => window.fixture.readWorkbook())));
        assert.equal(edited.Sheets.Summary.A1.v, 30);
        assert.equal(edited.Sheets.Summary.B1.f, 'A1*2');
        assert.equal(edited.Sheets.Details.A1.v, 'Second sheet');
        await spreadsheet.getByRole('button', { name: 'C1', exact: true }).click();
        await spreadsheet.getByRole('textbox', { name: 'Edit C1' }).fill('Updated');
        await spreadsheet.getByRole('button', { name: 'Apply', exact: true }).click();
        await spreadsheet.getByRole('button', { name: 'Save', exact: true }).click();
        await spreadsheet.getByRole('status').getByText('Saved.', { exact: true }).waitFor();
        const resaved = read(Uint8Array.from(await page.evaluate(() => window.fixture.readWorkbook())));
        assert.equal(resaved.Sheets.Summary.A1.v, 30);
        assert.equal(resaved.Sheets.Summary.C1.v, 'Updated');
        await spreadsheet.getByRole('textbox', { name: 'Edit C1' }).fill('Conflicting edit');
        await spreadsheet.getByRole('button', { name: 'Apply', exact: true }).click();
        await page.evaluate(() => window.fixture.updateWorkbook());
        await spreadsheet.getByRole('button', { name: 'Save', exact: true }).click();
        await spreadsheet.getByRole('alert').getByText(/source file changed/).waitFor();
        assert.deepEqual(await page.evaluate(() => window.fixture.readWorkbook()), workbookBytes);
        await spreadsheet.getByRole('button', { name: 'Reload', exact: true }).click();
        await spreadsheet.getByRole('button', { name: 'Discard and reload', exact: true }).click();
        await spreadsheet.getByRole('button', { name: 'B1, 20', exact: true }).waitFor();
      }

      if (reviewPackage) {
        await (await findCommand('Open project review')).click();
        const review = page.locator('.lode-project-review');
        if (reviewPackage.manifest.settings?.some(setting => setting.id === 'overview')) {
          const overview = review.locator('.review-overview');
          await overview.getByText(/Open tasks · [1-9]/).waitFor();
          await overview.getByText('Top tags · notes').waitFor();
          if (reviewPackage.manifest.settings.some(setting => setting.id === 'heatmap-weeks')) {
            const days = overview.locator('.review-days button');
            await days.last().waitFor();
            assert.ok(await days.count() >= 78);
            await days.first().click();
            assert.equal(await days.first().getAttribute('aria-pressed'), 'true');
          }
          await overview.getByText('Most edited · recent changes').waitFor();
          await overview.getByText(/\d+ attachments/).waitFor();
        }
        const broken = review.getByRole('listitem').filter({ hasText: 'Missing reference' });
        const overdue = review.getByRole('listitem').filter({ hasText: 'Send report' });
        const suggested = review.getByRole('listitem').filter({ hasText: 'Zebra Guide' });
        await Promise.all([broken.waitFor(), overdue.waitFor(), suggested.waitFor()]);
        assert.ok(await review.evaluate(el => el.scrollWidth <= el.clientWidth));
        assert.equal(await review.getByRole('listitem').count(), 3);
        await broken.getByRole('button', { name: 'Dismiss' }).click();
        await broken.waitFor({ state: 'hidden' });
        await overdue.getByRole('button', { name: 'Open source' }).click();
        await page.locator('.cm-content').getByText(/Send report/).waitFor();
        await (await findCommand('Open project review')).click();
        await overdue.waitFor();
        await review.getByRole('checkbox', { name: 'Show dismissed' }).check();
        await broken.getByRole('button', { name: 'Restore' }).click();
        await review.getByRole('checkbox', { name: 'Show dismissed' }).uncheck();
        await review.getByRole('combobox', { name: 'Type' }).selectOption('broken');
        await broken.waitFor();
        assert.equal(await review.getByRole('listitem').count(), 1);
        await review.getByRole('button', { name: 'Refresh findings' }).click();
        await review.getByRole('status').getByText('Showing 1–1 of 1 findings.').waitFor();
      }

      if (!mobile) {
        const peer = await context.newPage();
        peer.setDefaultTimeout(12_000);
        peer.on('pageerror', (error) => errors.push(error.message));
        await peer.goto(server.resolvedUrls.local[0], { waitUntil: 'domcontentloaded', timeout: 45_000 });
        await peer.evaluate(() => window.fixture.finishPluginStartup());
        await peer.getByRole('button', { name: 'Open project', exact: true }).first().click();
        await peer.getByRole('dialog').getByRole('button', { name: 'Open folder…', exact: true }).click();
        await peer.waitForFunction(() => window.fixture.api);
        if (await peer.locator('dialog[data-dialog="recent-vaults"][open]').count()) await peer.keyboard.press('Escape');
        await page.evaluate(() => {
          window.fixture.beforeRevocation = window.fixture.api;
          window.fixture.priorCleanups = window.fixture.cleanups;
        });
        assert.ok(await page.evaluate(() => window.fixture.beforeRevocation.notes.read('Home.md')));
        assert.equal(await page.evaluate(async () => {
          const [link] = await window.fixture.api.notes.links('Home.md', '[[Today]]');
          return link.destination.path;
        }), 'Today.md');

        await page.evaluate(() => {
          window.fixture.unloadLibrary = window.fixture.api.notes.registerLibrary({
            templates: { 'Shared.md': 'Agenda' },
            commands: [{ title: 'Shared agenda', template: 'Shared.md', action: 'create' }],
            settings: JSON.stringify({format:'lode-project-settings',version:1,settings:{appearance:{mode:'dark'}}}),
          });
        });
        await (await findCommand('Shared agenda')).waitFor();
        await page.keyboard.press('Escape');
        await page.evaluate(() => window.fixture.unloadLibrary());
        await peer.getByRole('button', { name: 'Settings', exact: true }).click();
        await peer.getByRole('navigation', { name: 'Settings sections' }).getByRole('button', { name: 'Community plugins', exact: true }).click();
        await peer.getByRole('list', { name: 'Community plugins' }).getByRole('button', { name: /Review fixture/ }).click();
        const access = peer.getByRole('article', { name: 'Review fixture' });
        const enabled = access.getByRole('switch', { name: 'Enable Review fixture for this project' });
        const read = access.getByRole('checkbox', { name: 'Grant permission to read, search, and open notes' });
        await read.click();
        await page.waitForFunction(() => window.fixture.cleanups === window.fixture.priorCleanups + 1
          && window.fixture.api !== window.fixture.beforeRevocation);
        assert.equal(await enabled.isChecked(), true);
        await assert.rejects(page.evaluate(() => window.fixture.beforeRevocation.notes.read('Home.md')), /needs vault:read/);
        await assert.rejects(page.evaluate(() => window.fixture.api.notes.read('Home.md')), /needs vault:read/);
        await assert.rejects(page.evaluate(() => window.fixture.api.notes.recentChanges()), /needs vault:read/);
        await assert.rejects(page.evaluate(() => window.fixture.api.notes.registerLibrary({templates:{}})), /needs vault:read/);
        await assert.rejects(page.evaluate(() => window.fixture.api.notes.links('Home.md', '[[Today]]')), /needs vault:read/);

        await enabled.click();
        await page.waitForFunction(() => window.fixture.cleanups === window.fixture.priorCleanups + 2);
        await assert.rejects(page.evaluate(() => window.fixture.api.workspace.getViews()), /no longer active/);
        await peer.close();
      }

      assert.deepEqual(errors, []);
    } finally {
      await browser?.close();
      await server.close();
    }
  });
}
