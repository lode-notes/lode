import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

async function withProject(run) {
  const server = await createServer({ server: { port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 } });
    page.setDefaultTimeout(12_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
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
      let serial = 0;
      const persist = () => {
        sessionStorage.setItem('fixture.files', JSON.stringify([...files]));
        sessionStorage.setItem('fixture.dirs', JSON.stringify([...directories]));
      };
      const info = (path) => {
        const isFile = files.has(path);
        if (!isFile && !directories.has(path)) throw new Error('Missing fixture path ' + path);
        return { isFile, isDirectory: !isFile, isSymlink: false, size: isFile ? encoder.encode(files.get(path)).length : 0,
          mtime: '2026-02-01T00:00:00Z', birthtime: '2026-02-01T00:00:00Z' };
      };
      window.fixture = {
        read: (name) => files.get(root + '/' + name) ?? null,
        write: (name, text) => { files.set(root + '/' + name, text); persist(); },
      };
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } }, transformCallback: () => 1,
        invoke: async (command, { path, paths, rid, len, data, options, oldPath, newPath } = {}) => {
          switch (command) {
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
    });

    const read = (path) => page.evaluate((name) => window.fixture.read(name), path);
    const openProject = async () => {
      await page.locator('.vault-footer').getByRole('button', { name: 'Open project' }).click();
      await page.locator('.vault-name').getByText('Vault changes fixture', { exact: true }).waitFor();
      await page.locator('.cm-content').filter({ hasText: /Home|Identical notes/u }).first().waitFor();
    };
    await page.goto(server.resolvedUrls.local[0]);
    await openProject();
    await run({ page, read, openProject });
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
}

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

test('creates notes and folders from the file tree and drags them between folders and the root', { timeout: 90_000 }, () =>
  withProject(async ({ page, read }) => {
    const tree = page.getByRole('navigation', { name: 'Project files' });
    const root = tree.getByRole('button', { name: 'Project root' });
    const row = (path) => tree.getByRole('button').and(tree.locator(`[title="${path}"]`));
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
