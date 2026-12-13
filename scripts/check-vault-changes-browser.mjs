import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

async function withProject(run, startInSample = false, shortcutPlugin = false) {
  const server = await createServer({ server: { port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 } });
    page.setDefaultTimeout(12_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(({ shortcutPlugin, startInSample }) => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const root = 'C:/Vault changes fixture';
      const keptNote = '---\npriority: "4" # keep\n---\n# Details\n\nIdentical notes.';
      const initial = Object.entries({
        '00 Home.md': '# Home\n\n[[Copy#Details]]\n\n[Copy note](Copy.md)\n\n[Fix me](missing.md)\n\n![Photo](images/copy.png)\n',
        'Copy.md': keptNote, 'Kept.md': keptNote, 'images/copy.png': 'same bytes', 'images/original.png': 'same bytes',
        'Board.canvas': '{"nodes":[{"type":"file","file":"Copy.md"},{"type":"file","file":"images/copy.png"}],"edges":[]}',
      }).map(([name, text]) => [root + '/' + name, text]);
      const files = new Map(JSON.parse(sessionStorage.getItem('fixture.files') ?? JSON.stringify(initial)));
      const directories = new Set(JSON.parse(sessionStorage.getItem('fixture.dirs') ?? JSON.stringify([root, root + '/images'])));
      const handles = new Map();
      const encoder = new TextEncoder();
      const decoder = new TextDecoder();
      const plugin = {
        manifest: { id: 'fixture.shortcuts', name: 'Shortcut Fixture', version: '1.0.0', permissions: [],
          commands: [{ id: 'run', title: 'Run fixture command' }] },
        sha256: 'a'.repeat(64), repository: null, catalog: null, previousVersion: null, blocked: false, settings: {},
      };
      window.pluginInvocations = [];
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
      };
      if (startInSample && !sessionStorage.getItem('fixture.installed')) return;
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } }, transformCallback: () => 1,
        invoke: async (command, { path, paths, rid, len, data, options, oldPath, newPath, invocation, entries } = {}) => {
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
            case 'community_settings': return { enabled: shortcutPlugin, safeMode: false, defaultRepository: null };
            case 'community_plugins': return shortcutPlugin ? [plugin] : [];
            case 'community_run': window.pluginInvocations.push(invocation); return null;
            case 'plugin:dialog|open': return root;
            case 'plugin:path|join': return paths.join('/').replace(/\\/gu, '/');
            case 'plugin:event|listen': return 1;
            case 'plugin:fs|exists': return directories.has(path) || files.has(path);
            case 'plugin:fs|mkdir': directories.add(path); persist(); return;
            case 'plugin:fs|read_dir': return [...files.keys(), ...directories].filter((item) => item.startsWith(path + '/') &&
              !item.slice(path.length + 1).includes('/')).map((item) => ({ name: item.slice(path.length + 1), ...info(item) }));
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return info(path);
            case 'plugin:fs|fstat': return info(handles.get(rid).path);
            case 'plugin:fs|read_file': return [...encoder.encode(files.get(path))];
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
            case 'plugin:fs|rename':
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
    }, { shortcutPlugin, startInSample });

    const read = (path) => page.evaluate((name) => window.fixture.read(name), path);
    const openProject = async () => {
      await page.getByRole('button', { name: 'Open project', exact: true }).click();
      await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
      await page.locator('.vault-name').getByText('Vault changes fixture', { exact: true }).waitFor();
      await page.locator('.cm-content').filter({ hasText: /Home|Identical notes/u }).first().waitFor();
    };
    await page.goto(server.resolvedUrls.local[0]);
    if (!startInSample) await openProject();
    await run({ page, read, openProject });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
}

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
      const toggle = page.getByRole('switch', { name: 'Enable Shortcut Fixture for this project' });
      await toggle.click();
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
  }, false, true));

test('Ctrl+K scopes tag rename, recovery, reload, export, and attachment actions', { timeout: 90_000 }, () =>
  withProject(async ({ page, read }) => {
    await page.evaluate(() => {
      window.fixture.write('00 Home.md', '# Home\n\n#work/review\n');
      window.fixture.write('Copy.md', '---\ntags: [work/review]\n---\n# Copy\n');
      window.fixture.write('Report.pdf', '%PDF fixture');
      const invoke = window.__TAURI_INTERNALS__.invoke;
      const calls = window.paletteCalls = [];
      window.reloadResponse = 'Cancel';
      const printed = () => document.querySelector('.print-surface')?.textContent;
      window.print = () => { calls.push(['pdf', printed()]); window.dispatchEvent(new Event('afterprint')); };
      window.__TAURI_INTERNALS__.invoke = async (command, args, options) => {
        switch (command) {
          case 'plugin:dialog|message': calls.push(['confirm', args.message]); return window.reloadResponse;
          case 'plugin:dialog|save': return `C:/Exports/${args.options.defaultPath}`;
          case 'plugin:fs|write_text_file': calls.push(['html', new TextDecoder().decode(args)]); return;
          case 'save_print_pdf': calls.push(['pdf', printed()]); return true;
          case 'pandoc_status': return { version: 'pandoc fixture', formats: [{ writer: 'docx', label: 'Word', extension: 'docx' }] };
          case 'export_with_pandoc': calls.push(['pandoc', args]); return { warning: '' };
          case 'open_pdf_attachment': calls.push(['viewer', args.path]); return;
          case 'plugin:fs|copy_file': calls.push(['copy', args.fromPath, args.toPath]); return;
          default: return invoke(command, args, options);
        }
      };
    });
    const input = page.getByRole('combobox', { name: 'Search the command palette' });
    const choose = (title) => page.getByRole('option').filter({ has: page.getByText(title, { exact: true }) }).click();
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
    assert.deepEqual(await calls('confirm'), []);
    await editor.press('Control+End');
    await page.keyboard.insertText('Unsaved palette draft');
    await page.evaluate(() => window.fixture.write('Copy.md', '# Copy\n\nOutside palette edit.\n'));
    await page.getByText('This note also changed outside Lode.', { exact: true }).waitFor();
    await run('Reload note from disk');
    await page.waitForFunction(() => window.paletteCalls.some(([name]) => name === 'confirm'));
    assert.match(await editor.innerText(), /Unsaved palette draft/u);
    await page.evaluate(() => { window.reloadResponse = 'Reload'; });
    await run('Reload note from disk');
    await editor.filter({ hasText: 'Outside palette edit.' }).waitFor();
    assert.equal((await calls('confirm')).length, 2);
    await run('File Recovery for current note');
    await recovery.getByRole('option', { name: /^Copy\.md · Your edits ·/u }).waitFor({ state: 'attached' });
    await page.keyboard.press('Escape');

    await run('Export note as HTML');
    await page.getByText('HTML exported', { exact: true }).waitFor();
    assert.match((await calls('html'))[0][1], /Outside palette edit\./u);
    await run('Export note as PDF');
    await page.waitForFunction(() => window.paletteCalls.some(([name]) => name === 'pdf'));
    assert.match((await calls('pdf'))[0][1], /Outside palette edit\./u);
    await run('Export note as Word');
    await page.getByText('Word exported', { exact: true }).waitFor();
    const [[, word]] = await calls('pandoc');
    assert.equal(word.name, 'Copy');
    assert.equal(word.writer, 'docx');
    assert.match(word.html, /Outside palette edit\./u);

    await tree.getByRole('button', { name: 'Report.pdf', exact: true }).click();
    await run('Open attachment in system viewer');
    await page.waitForFunction(() => window.paletteCalls.some(([name]) => name === 'viewer'));
    assert.deepEqual(await calls('viewer'), [['viewer', 'C:/Vault changes fixture/Report.pdf']]);
    await run('Save a copy of attachment');
    await page.waitForFunction(() => window.paletteCalls.some(([name]) => name === 'copy'));
    assert.deepEqual(await calls('copy'), [['copy', 'C:/Vault changes fixture/Report.pdf', 'C:/Exports/Report.pdf']]);
  }));

test('reviews and undoes merges, property normalization, link repairs, and attachment consolidation', { timeout: 90_000 }, () =>
  withProject(async ({ page, read, openProject }) => {
    const run = async (name) => {
      await page.keyboard.press('Control+Shift+P');
      await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
      await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click();
    };
    const undo = async (title) => {
      await run('Undo last vault change');
      await page.getByText(`Vault change undone · ${title}`, { exact: true }).waitFor();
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

    await run('Browse vault properties');
    const properties = page.getByRole('dialog', { name: 'Vault properties' });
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
    await repair.getByRole('button', { name: 'Apply vault change' }).click();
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
    await consolidate.getByRole('button', { name: 'Apply vault change' }).click();
    await consolidate.waitFor({ state: 'hidden' });
    assert.equal(await read('images/copy.png'), null);
    assert.match(await read('00 Home.md'), /\(images\/original\.png\)/u);
    assert.match(await read('Board.canvas'), /"file":"images\/original\.png"/u);
    await undo('Consolidate attachments');
    assert.equal(await read('images/copy.png'), 'same bytes');
    assert.equal(await read('00 Home.md'), home);
    assert.equal(await read('Board.canvas'), board);
  }));

test('Ctrl+K previews selected project replacements and compares notes and recovery snapshots', { timeout: 90_000 }, () =>
  withProject(async ({ page, read }) => {
    const input = page.getByRole('combobox', { name: 'Search the command palette' });
    const run = async (name) => {
      await page.keyboard.press('Control+k');
      await input.fill(name);
      await page.getByRole('option', { name: new RegExp(`^${name}(?: |$)`, 'u') }).click();
    };
    await run('Replace Across Project');
    const replace = page.getByRole('dialog', { name: 'Replace Across Project' });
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

    await page.getByRole('group', { name: 'Markdown formatting' }).getByRole('button', { name: 'Replace Across Project' }).click();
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

    await run('Undo last vault change');
    await page.getByText('Vault change undone · Replace Across Project', { exact: true }).waitFor();
    assert.match(await read('Copy.md'), /Identical notes\./u);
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
    await broken.getByRole('button', { name: '00 Home.md' }).waitFor();
    await broken.getByRole('button', { name: 'Repair link' }).click();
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
    await consolidation.getByRole('button', { name: 'Apply vault change' }).click();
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

test('creates notes and folders from the file tree and drags them between folders and the root', { timeout: 90_000 }, () =>
  withProject(async ({ page, read }) => {
    const tree = page.getByRole('navigation', { name: 'Project files' });
    const root = tree.getByRole('button', { name: 'Project root' });
    const row = (path) => tree.getByRole('button').and(tree.locator(`[title="${path}"]`));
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

    await row('Projects').dragTo(row('Projects/Archive'));
    await row('Projects/Archive').waitFor();
    assert.equal(await read('Projects/Plan.md'), '# Plan\n\n');
    assert.equal(await page.getByRole('alert').count(), 0);

    await row('Projects/Archive').click();
    assert.equal(await row('Projects/Archive').getAttribute('aria-expanded'), 'false');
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

    await row('Projects/Archive').dragTo(root);
    await row('Archive').waitFor();
    assert.equal(await read('Projects/Archive/Copy.md'), null);
    assert.match(await read('00 Home.md'), /\(Archive\/Copy\.md\)/u);

    await row('Projects').dragTo(row('Archive'));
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

test('sorts project files by last edit, creation date, and file type', { timeout: 60_000 }, () =>
  withProject(async ({ page }) => {
    const sort = page.getByRole('combobox', { name: 'Sort files and folders' });
    const rows = page.getByRole('navigation', { name: 'Project files' }).locator(':scope > [data-tree-path]');
    const firstFile = async (path) => {
      await rows.nth(1).and(page.locator(`[data-tree-path="${path}"]`)).waitFor();
      assert.equal(await rows.first().getAttribute('data-tree-path'), 'images');
    };
    await sort.selectOption('modified-desc');
    await firstFile('Kept.md');
    await sort.selectOption('modified-asc');
    await firstFile('00 Home.md');
    await sort.selectOption('created-asc');
    await firstFile('Copy.md');
    await sort.selectOption('type');
    await firstFile('Board.canvas');
  }));

test('opens the legacy sample as a local folder with its edits and settings', { timeout: 60_000 }, () =>
  withProject(async ({ page, read }) => {
    const tree = page.getByRole('navigation', { name: 'Project files' });
    const row = (path) => tree.locator(`[data-tree-path="${path}"]`);
    const sort = page.getByRole('combobox', { name: 'Sort files and folders' });
    await sort.selectOption('type');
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
    assert.equal(await sort.inputValue(), 'type');
    assert.equal(await row('Archive/Start here.md').getAttribute('aria-current'), 'page');
    assert.match(await read('Sample project/Archive/Start here.md'), /^# Start here/u);
    assert.match(await read('Sample project/Writing/Paste to Markdown.md'), /\[\[Start here\]\]/u);
    assert.equal(await read('images/copy.png'), 'same bytes');

    await showWorkspaces();
    await page.getByRole('button', { name: 'Delete workspace My layout' }).waitFor();
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await page.getByRole('tab', { name: 'Bookmarks', exact: true }).click();
    await page.getByRole('button', { name: 'Remove bookmark for Start here' }).waitFor();
  }, true));
