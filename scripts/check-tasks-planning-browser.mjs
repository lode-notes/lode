import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

async function runCommand(page, name) {
  await page.keyboard.press('Control+Shift+P');
  await page.getByRole('combobox', { name: 'Search the command palette' }).fill(name);
  await page.getByRole('option').filter({ has: page.getByText(name, { exact: true }) }).click();
}

test('on-demand task planner edits Markdown, browses dates, and moves Kanban cards', { timeout: 90_000 }, async () => {
  const outDir = process.env.LODE_TEST_TASKS_DIST;
  const server = outDir ? await preview({ build: { outDir }, preview: { port: 0 } })
    : await createServer({ server: { port: 0 } });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 }, locale: 'en-US' });
    const errors = [];
    const loaded = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
      if (/\/tasks-planning\/|\/(?:TaskPlanner|tasks)-[^/]+\.js/u.test(new URL(request.url()).pathname)) loaded.push(request.url());
    });
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', '# Planning fixtures\n\n' +
        '- [ ] Review report 🔁 every week 📅 2026-12-15 ⏳ 2026-12-12\n' +
        '- [ ] Editor repeat 🔁 every month 📅 2026-12-20\n');
      localStorage.setItem('lode.sample-notes.v1.Daily notes.md', '# Daily notes\n\n- [ ] Draft proposal\n');
    });
    await page.goto(server.resolvedUrls.local[0]);
    await page.locator('.cm-content').first().waitFor();
    assert.deepEqual(loaded, [], 'planner implementation stays unloaded until opt-in');
    const run = (name) => runCommand(page, name);
    await run('Manage plugins');
    await page.getByRole('button', { name: 'Install Tasks and Planning', exact: true }).click();
    await page.getByRole('button', { name: 'Uninstall Tasks and Planning', exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await run('Open task planner');
    const planner = page.getByRole('dialog', { name: 'Tasks and Planning', exact: true });
    const inbox = planner.getByRole('list', { name: 'Task inbox', exact: true });
    await inbox.getByRole('button', { name: 'Edit Review report' }).waitFor();
    assert.ok(loaded.length > 0);
    const add = planner.getByRole('button', { name: 'Add task', exact: true });
    await add.click();
    await planner.getByLabel('Task title', { exact: true }).fill('Captured from the planner');
    await planner.locator('form').getByRole('button', { name: 'Add task', exact: true }).click();
    await inbox.getByRole('button', { name: 'Edit Captured from the planner' }).waitFor();
    await inbox.getByRole('button', { name: 'Edit Draft proposal' }).click();
    await planner.getByLabel('Due date', { exact: true }).fill('2026-12-18');
    await planner.getByLabel('Scheduled date', { exact: true }).fill('2026-12-15');
    await planner.getByRole('combobox', { name: /^Priority/ }).selectOption('high');
    await planner.getByRole('button', { name: 'Save task', exact: true }).click();
    await planner.getByText('Task saved', { exact: true }).waitFor();
    assert.match(await page.evaluate(() => localStorage.getItem('lode.sample-notes.v1.Daily notes.md')),
      /Draft proposal.*📅 2026-12-18.*⏳ 2026-12-15.*⏫/u);

    const views = planner.getByRole('navigation', { name: 'Task views' });
    await views.getByRole('button', { name: 'Calendar', exact: true }).click();
    await planner.getByLabel('Task calendar month').fill('2026-12');
    await planner.getByRole('button', { name: /December 18, 2026, 1 task/ }).click();
    await planner.getByRole('list', { name: 'Calendar tasks' }).getByRole('button', { name: 'Edit Draft proposal' }).waitFor();
    assert.equal(await planner.getByRole('button', { name: 'Open daily note', exact: true }).count(), 0, 'sample has no writable project');
    await views.getByRole('button', { name: 'Agenda', exact: true }).click();
    await planner.getByLabel('Agenda start date').fill('2026-12-14');
    await planner.getByRole('region', { name: /December 18, 2026/ }).getByRole('button', { name: 'Edit Draft proposal' }).waitFor();
    await views.getByRole('button', { name: 'Kanban', exact: true }).click();
    const todo = planner.getByRole('region', { name: 'To do', exact: true });
    const doing = planner.getByRole('region', { name: 'In progress', exact: true });
    const done = planner.getByRole('region', { name: 'Done', exact: true });
    const proposal = todo.getByRole('listitem').filter({ has: page.getByRole('button', { name: 'Edit Draft proposal', exact: true }) });
    await proposal.dragTo(doing, { sourcePosition: { x: 6, y: 6 }, targetPosition: { x: 20, y: 65 } });
    await doing.getByRole('button', { name: 'Edit Draft proposal' }).waitFor();
    assert.match(await page.evaluate(() => localStorage.getItem('lode.sample-notes.v1.Daily notes.md')), /\[ \].*<!-- lode-task:doing -->/u);
    await todo.getByRole('checkbox', { name: 'Complete Review report' }).click();
    await done.getByRole('button', { name: 'Edit Review report' }).waitFor();
    await todo.getByText('2026-12-22', { exact: true }).waitFor();
    const withOccurrence = await page.evaluate(() => localStorage.getItem('lode.sample-notes.v1.Start here.md'));
    assert.match(withOccurrence, /- \[x\] Review report.*✅ \d{4}-\d{2}-\d{2}/u);

    await page.keyboard.press('Escape');
    await page.locator('.cm-line').filter({ hasText: 'Editor repeat' }).locator('.cm-live-task').click();
    await page.waitForFunction(() => localStorage.getItem('lode.sample-notes.v1.Start here.md')?.includes('📅 2027-01-20'));
    await run('Switch to Read');
    await page.getByRole('article', { name: 'Markdown preview' }).getByText(/Review report/).first().waitFor();
    assert.doesNotMatch(await page.getByRole('article', { name: 'Markdown preview' }).innerText(), /lode-repeat|lode-task/u);
    const updated = await page.evaluate(() => localStorage.getItem('lode.sample-notes.v1.Start here.md'));
    await run('Manage plugins');
    await page.getByRole('button', { name: 'Uninstall Tasks and Planning', exact: true }).click();
    await page.getByRole('button', { name: 'Install Tasks and Planning', exact: true }).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem('lode.sample-notes.v1.Start here.md')), updated);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('planner opens the selected journal day and ISO week, with a standalone fallback', { timeout: 90_000 }, async () => {
  const outDir = process.env.LODE_TEST_TASKS_DIST;
  const server = outDir ? await preview({ build: { outDir }, preview: { port: 0 } })
    : await createServer({ server: { port: 0 } });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ locale: 'en-US' });
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const root = 'C:/Journal fixture';
      const dirs = new Set([root, `${root}/Daily`, `${root}/Templates`]);
      const files = new Map([
        [`${root}/00 Home.md`, '# Home'],
        [`${root}/Daily/2021-01-01.md`, '# A saved daily note'],
        [`${root}/Templates/Weekly.md`, '# {{title}}\n\nWeek of {{date}}\n\n{{prompt: Focus}}'],
      ]);
      const handles = new Map();
      let handle = 0;
      window.readFixture = (name) => files.get(`${root}/${name}`);
      window.isTauri = true;
      window.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' } },
        transformCallback: () => 1,
        invoke: async (command, args = {}) => {
          const { path, rid } = args;
          switch (command) {
            case 'plugin:dialog|open': return root;
            case 'plugin:dialog|message': return args.title === 'Grant project access' ? 'Allow' : null;
            case 'plugin:path|join': return args.paths.join('/');
            case 'plugin:event|listen': return 1;
            case 'plugin:fs|exists': return dirs.has(path) || files.has(path);
            case 'plugin:fs|read_dir': return [...dirs, ...files.keys()].filter((key) => key.startsWith(path + '/'))
              .filter((key) => !key.slice(path.length + 1).includes('/'))
              .map((key) => ({ name: key.slice(path.length + 1), isFile: files.has(key), isDirectory: dirs.has(key), isSymlink: false }));
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return { size: files.get(path)?.length ?? 0,
              isFile: files.has(path), isDirectory: dirs.has(path), isSymlink: false, mtime: '2026-01-01T00:00:00Z' };
            case 'plugin:fs|read_file': return [...new TextEncoder().encode(files.get(path))];
            case 'plugin:fs|mkdir': dirs.add(path); return;
            case 'plugin:fs|open':
              if (!args.options?.createNew || files.has(path)) throw new Error('Unexpected open: ' + path);
              files.set(path, '');
              handles.set(++handle, path);
              return handle;
            case 'plugin:fs|write':
              files.set(handles.get(rid), files.get(handles.get(rid)) + new TextDecoder().decode(Uint8Array.from(args.data)));
              return args.data.length;
            case 'plugin:resources|close': handles.delete(rid); return;
            default: return null;
          }
        },
      };
    });
    await page.goto(server.resolvedUrls.local[0]);
    await page.locator('.vault-footer').getByRole('button', { name: 'Open project' }).click();
    const noteOpen = (text) => page.locator('.cm-line').filter({ hasText: text }).waitFor();
    await noteOpen('Home');
    const run = (name) => runCommand(page, name);
    await run('Manage plugins');
    await page.getByRole('button', { name: 'Install Tasks and Planning', exact: true }).click();
    await page.keyboard.press('Escape');
    await run('Open journal calendar');
    const planner = page.getByRole('dialog', { name: 'Tasks and Planning' });
    const month = planner.getByLabel('Task calendar month');
    await month.fill('2021-01');
    const jan1 = planner.getByRole('button', { name: /January 1, 2021, 0 tasks/ });
    await jan1.click();
    await planner.getByRole('button', { name: 'Open daily note', exact: true }).click();
    await noteOpen('A saved daily note');

    await run('Open journal calendar');
    await jan1.and(planner.getByRole('button', { pressed: true })).waitFor();
    assert.equal(await month.inputValue(), '2021-01');
    await planner.getByRole('button', { name: 'Open weekly note', exact: true }).click();
    const template = page.getByRole('dialog', { name: 'Create weekly note' });
    await template.getByLabel('Focus').fill('Weekly focus');
    await template.getByRole('button', { name: 'Create note', exact: true }).click();
    await noteOpen('Weekly focus');
    assert.equal(await page.evaluate(() => window.readFixture('Weekly/2020-W53.md')), '# 2020-W53\n\nWeek of 2020-12-28\n\nWeekly focus');

    await run('Manage plugins');
    await page.getByRole('button', { name: 'Uninstall Tasks and Planning', exact: true }).click();
    await page.keyboard.press('Escape');
    await run('Open journal calendar');
    const standalone = page.getByRole('dialog', { name: 'Journal calendar', exact: true });
    await standalone.getByLabel('Journal month').fill('2021-01');
    await standalone.getByRole('button', { name: /January 1, 2021, existing note/ }).click();
    await noteOpen('A saved daily note');
    await run('Next daily note');
    await noteOpen('2021-01-02');
    assert.match(await page.evaluate(() => window.readFixture('Daily/2021-01-02.md')), /^# 2021-01-02/u);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
