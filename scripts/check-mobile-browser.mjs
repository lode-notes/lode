import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium, devices } from 'playwright-core';
import { createServer } from 'vite';

test('phone workspace saves, prints, publishes and records in managed projects', { timeout: 60_000 }, async () => {
  const server = await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch({
      ...(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' }),
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    });
    const page = await browser.newPage(devices['Pixel 7']);
    page.setDefaultTimeout(10_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      const projects = new Set(JSON.parse(sessionStorage.getItem('projects') ?? '[]'));
      const files = new Map(JSON.parse(sessionStorage.getItem('files') ?? '[]'));
      const handles = new Map();
      const encoder = new TextEncoder();
      let handle = 0;
      const record = (path) => ({ size: encoder.encode(files.get(path) ?? '').length, isFile: files.has(path), isDirectory: !files.has(path), isSymlink: false, mtime: null });
      const save = () => sessionStorage.setItem('files', JSON.stringify([...files]));
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = { invoke: async (command, args = {}) => {
        const { action, path, paths, rid, data, oldPath, newPath, source, options, len } = args;
        switch (command) {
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
            const root = `/private/Projects/${action.name}`;
            if (action.type === 'export') return `Saved ${action.name}.zip.`;
            if (action.type === 'create' || action.type === 'import') {
              projects.add(action.name);
              sessionStorage.setItem('projects', JSON.stringify([...projects]));
              if (action.type === 'import') {
                files.set(`${root}/Imported.md`, '# Imported\n\nPortable Markdown.');
                files.set(`${root}/Private.md`, '---\npublish: false\n---\n\nPrivate site content.');
                save();
              }
            }
            if (!projects.has(action.name)) throw new Error('Missing project.');
            return root;
          }
          case 'mobile_print_document': window.printRequest = args; return;
          case 'mobile_export': window.siteRequest = source; return 'Saved lode-site.zip.';
          case 'plugin:path|join': return paths.join('/');
          case 'plugin:fs|read_dir': return [...files.keys()].filter((file) => file.startsWith(path + '/') && !file.slice(path.length + 1).includes('/'))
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
          case 'plugin:fs|rename': files.set(newPath, files.get(oldPath)); files.delete(oldPath); save(); return;
          case 'plugin:fs|remove': files.delete(path); save(); return;
          case 'plugin:resources|close': handles.delete(rid); return;
          case 'lode_sync_beta_available': return false;
          default: throw new Error(`Unexpected native command: ${command}`);
        }
      } };
    });
    await page.goto(server.resolvedUrls.local[0]);
    const tools = page.getByRole('navigation', { name: 'Workspace tools' });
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
    const toggleProject = () => page.getByRole('button', { name: 'Toggle project sidebar' }).tap();
    await toggleProject();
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
    await projects.getByLabel('New project name').fill('Imported notes');
    await projects.getByRole('button', { name: 'Import ZIP' }).tap();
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
    await page.getByRole('button', { name: 'Install Vault Publish' }).tap();
    await page.getByRole('button', { name: 'Uninstall Vault Publish' }).waitFor();
    await page.keyboard.press('Escape');
    await runCommand('Publish vault as website');
    const publish = page.getByRole('dialog', { name: 'Vault Publish' });
    await publish.getByRole('button', { name: 'Select shown' }).tap();
    await publish.getByRole('button', { name: 'Review export' }).tap();
    await publish.getByText(/1 note marked/).waitFor().catch(async (error) => {
      throw new Error(await publish.innerText(), { cause: error });
    });
    await publish.getByRole('button', { name: 'Export website ZIP' }).tap();
    await publish.getByText('Saved lode-site.zip.').waitFor();
    const site = await page.evaluate(() => window.siteRequest);
    assert.equal(site.project, 'Imported notes');
    assert.equal(site.type, 'site');
    assert.ok(site.files.some(([route, html]) => route.startsWith('notes/') && html.includes('Portable Markdown.')));
    assert.ok(!site.files.some(([, body]) => body.includes('Private site content.')));

    await page.reload();
    await editor.filter({ hasText: 'Portable Markdown.' }).waitFor();
    await openProjects();
    await projects.getByRole('button', { name: 'Fieldnotes' }).tap();
    await editor.filter({ hasText: 'Phone autosave test' }).waitFor();
    await runCommand('Record audio');
    const stop = page.getByRole('button', { name: 'Stop recording' });
    await stop.tap();
    await page.waitForFunction(() => {
      const files = JSON.parse(sessionStorage.getItem('files') ?? '[]');
      const note = files.find(([path]) => path.endsWith('/Day one.md'))?.[1];
      const recording = files.find(([path, data]) => /\/Recording-[^/]+\.(webm|m4a|ogg)$/.test(path) && data);
      return note?.includes('Audio recording') && recording && note.includes(recording[0].split('/').at(-1));
    });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
