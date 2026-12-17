import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

async function runCommand(page, name) {
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search the command palette' }).fill(`>${name}`);
  await page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(name, { exact: true })) }).click();
}

test('task queries update other notes and refresh dependencies in Reading view and Live Preview', { timeout: 90_000 }, async () => {
  const outDir = process.env.LODE_TEST_TASKS_DIST;
  const server = outDir ? await preview({ build: { outDir }, preview: { port: 0 } })
    : await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 }, locale: 'en-US' });
    page.setDefaultTimeout(12_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      const fence = String.fromCharCode(96).repeat(3);
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', '# Task dashboard\n\n' +
        fence + 'tasks\nnot done\nis not blocked\ngroup by filename\n' + fence + '\n\n' +
        fence + 'tasks\nnot done\ndue before someday\n' + fence + '\n');
      localStorage.setItem('lode.sample-notes.v1.Daily notes.md',
        '# Daily notes\n\n- [ ] Draft 🆔 draft\n- [ ] Review ⛔ draft 🔁 every week 📅 2026-12-15\n');
    });
    await page.goto(server.resolvedUrls.local[0], { timeout: 45_000 });
    await page.locator('.cm-content').first().waitFor();
    const run = (name) => runCommand(page, name);
    await run('Switch to Read');
    const preview = page.getByRole('article', { name: 'Markdown preview' });
    const results = preview.getByRole('region', { name: 'Task query' }).first();
    const draft = results.getByRole('checkbox', { name: 'Complete Draft' });
    await draft.waitFor();
    assert.equal(await results.getByRole('checkbox', { name: 'Complete Review' }).count(), 0);
    await preview.getByRole('alert').filter({ hasText: /Line 2.*Use a date/u }).waitFor();
    await draft.click();
    await results.getByRole('checkbox', { name: 'Complete Review' }).waitFor();
    assert.match(await page.evaluate(() => localStorage.getItem('lode.sample-notes.v1.Daily notes.md')), /\[x\] Draft.*✅ \d{4}-\d{2}-\d{2}/u);

    await run('Switch to Live Preview');
    const live = page.locator('.cm-live-block').getByRole('region', { name: 'Task query' }).first();
    const review = live.getByRole('checkbox', { name: 'Complete Review' });
    await review.click();
    await live.getByText('2026-12-22', { exact: true }).waitFor();
    const recurring = await page.evaluate(() => localStorage.getItem('lode.sample-notes.v1.Daily notes.md'));
    assert.match(recurring, /\[x\] Review.*✅.*\n- \[ \] Review ⛔ draft 🔁 every week 📅 2026-12-22/u);
    await live.getByRole('button', { name: 'Open note for Review' }).click();
    await page.locator('[data-note-path="Daily notes.md"] .cm-content').getByText(/Review/, { exact: false }).first().waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('on-demand task planner edits Markdown, browses dates, and moves Kanban cards', { timeout: 90_000 }, async () => {
  const outDir = process.env.LODE_TEST_TASKS_DIST;
  const server = outDir ? await preview({ build: { outDir }, preview: { port: 0 } })
    : await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ viewport: { width: 1320, height: 880 }, locale: 'en-US' });
    const errors = [];
    const loaded = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('request', (request) => {
      if (/\/TaskPlanner(?:\.svelte|-[^/]+\.js)$/u.test(new URL(request.url()).pathname)) loaded.push(request.url());
    });
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      if (localStorage.getItem('fixture.task-planner')) return;
      localStorage.setItem('fixture.task-planner', 'seeded');
      localStorage.setItem('lode.sample-notes.v1.Start here.md', '# Planning fixtures\n\n' +
        '- [ ] Review report 🔁 every week 📅 2026-12-15 ⏳ 2026-12-12\n' +
        '- [ ] Editor repeat 🔁 every month 📅 2026-12-20\n');
      localStorage.setItem('lode.sample-notes.v1.Daily notes.md', '# Daily notes\n\n- [ ] Draft proposal\n');
    });
    await page.goto(server.resolvedUrls.local[0]);
    await page.locator('.cm-content').first().waitFor();
    assert.deepEqual(loaded, [], 'the planner view loads when opened');
    const run = (name) => runCommand(page, name);
    for (const filter of ['Today', 'Upcoming', 'Overdue']) {
      await run(`Open ${filter} tasks`);
      assert.equal(await page.getByLabel('Filter by date').inputValue(), filter.toLowerCase());
      await page.keyboard.press('Escape');
    }
    await run('Create task');
    await page.getByLabel('Task title', { exact: true }).waitFor();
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
    await page.reload();
    assert.equal(await page.evaluate(() => localStorage.getItem('lode.sample-notes.v1.Start here.md')), updated);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});

test('task and journal calendars open the selected journal day and ISO week', { timeout: 90_000 }, async () => {
  const outDir = process.env.LODE_TEST_TASKS_DIST;
  const server = outDir ? await preview({ build: { outDir }, preview: { port: 0 } })
    : await createServer({ server: { port: 0, strictPort: false } });
  let browser;
  try {
    if ('listen' in server) await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const page = await browser.newPage({ locale: 'en-US', timezoneId: 'America/New_York' });
    await page.clock.setFixedTime(new Date('2026-02-18T17:00:00Z'));
    page.setDefaultTimeout(15_000);
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.addInitScript(() => {
      localStorage.setItem('lode.guided-tour.v1', 'seen');
      const root = 'C:/Journal fixture';
      const settingsPath = 'C:/lode-settings.json';
      const dirs = new Set([root, `${root}/Daily`, `${root}/Templates`, `${root}/Templates/Meetings`,
        `${root}/Templates/_defaults`, `${root}/Templates/_defaults/Daily`]);
      const files = new Map([
        [`${root}/00 Home.md`, '# Home'],
        [`${root}/Daily/2021-01-01.md`, '# A saved daily note'],
        [`${root}/Log.md`, '\uFEFF# Log\r\n\r\n## Captures\r\n\r\nEarlier\r\n\r\n### Details\r\n\r\nChild content\r\n'],
        [`${root}/Templates/Meetings/Brief.md`, 'Meeting brief\r\nNext item'],
        [`${root}/Templates/Wrapper.md`, 'Before {{include: Meetings/Label}}\r\nBegin{{cursor}}End'],
        [`${root}/Templates/Meetings/Label.md`, '{{prompt: Label}} {{selection}}'],
        [`${root}/Templates/Daily.md`, '# {{title}}\n\nTomorrow: {{date+1d: YYYY/MM/DD}}\n\nStart{{cursor}}End'],
        [`${root}/Templates/_defaults/Default.md`, 'Project default'],
        [`${root}/Templates/_defaults/Daily/Default.md`, '# {{title}}\r\n\r\nDaily default for {{path}}\r\n\r\n{{prompt: Goal}}\r\nStart{{cursor}}End'],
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
          const { path, rid, oldPath, newPath } = args;
          switch (command) {
            case 'export_project_archive': window.archivedProject = args.root; return true;
            case 'plugin:dialog|open': return args.options.directory ? root : settingsPath;
            case 'plugin:dialog|save': return settingsPath;
            case 'plugin:path|join': return args.paths.join('/');
            case 'plugin:event|listen': return 1;
            case 'plugin:fs|exists': return dirs.has(path) || files.has(path);
            case 'plugin:fs|read_dir': return [...dirs, ...files.keys()].filter((key) => key.startsWith(path + '/'))
              .filter((key) => !key.slice(path.length + 1).includes('/'))
              .map((key) => ({ name: key.slice(path.length + 1), isFile: files.has(key), isDirectory: dirs.has(key), isSymlink: false }));
            case 'plugin:fs|stat': case 'plugin:fs|lstat': return { size: files.get(path)?.length ?? 0,
              isFile: files.has(path), isDirectory: dirs.has(path), isSymlink: false, mtime: '2026-01-01T00:00:00Z' };
            case 'plugin:fs|read_file': return [...new TextEncoder().encode(files.get(path))];
            case 'plugin:fs|write_text_file':
              window.exportedSettings = new TextDecoder().decode(args);
              files.set(settingsPath, window.exportedSettings);
              return;
            case 'plugin:fs|mkdir': dirs.add(path); return;
            case 'plugin:fs|open':
              if (!args.options?.createNew || files.has(path)) throw new Error('Unexpected open: ' + path);
              files.set(path, '');
              handles.set(++handle, path);
              return handle;
            case 'plugin:fs|write':
              files.set(handles.get(rid), files.get(handles.get(rid)) + new TextDecoder('utf-8', { ignoreBOM: true }).decode(Uint8Array.from(args.data)));
              return args.data.length;
            case 'plugin:fs|rename': files.set(newPath, files.get(oldPath)); files.delete(oldPath); return;
            case 'plugin:fs|remove': files.delete(path); return;
            case 'plugin:resources|close': handles.delete(rid); return;
            default: return null;
          }
        },
      };
    });
    await page.goto(server.resolvedUrls.local[0]);
    await page.getByRole('button', { name: 'Open project', exact: true }).click();
    await page.getByRole('dialog', { name: 'Open project' }).getByRole('button', { name: 'Open folder…' }).click();
    const noteOpen = (text) => page.locator('.cm-line').filter({ hasText: text }).waitFor();
    await noteOpen('Home');
    const run = (name) => runCommand(page, name);
    await run('Export project archive');
    await page.getByText('Project archive exported', { exact: true }).waitFor();
    assert.equal(await page.evaluate(() => window.archivedProject), 'C:/Journal fixture');
    await run('Export settings');
    await page.getByText('Settings exported', { exact: true }).waitFor();
    assert.ok(await page.evaluate(() => JSON.parse(window.exportedSettings).settings.appearance));
    await run('Import settings');
    await page.getByRole('dialog', { name: 'Import settings' }).getByRole('button', { name: 'Import', exact: true }).click();
    await page.getByText('Settings imported', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Settings', exact: true }).click();
    const general = page.getByRole('dialog', { name: 'General', exact: true });
    await general.getByRole('button', { name: 'Import settings', exact: true }).click();
    await page.getByRole('dialog', { name: 'Import settings' }).getByRole('button', { name: 'Back to settings' }).click();
    await general.getByRole('button', { name: 'Close dialog' }).click();
    await run('Open task calendar');
    const planner = page.getByRole('dialog', { name: 'Tasks and Planning' });
    const month = planner.getByLabel('Task calendar month');
    await month.fill('2021-01');
    const jan1 = planner.getByRole('button', { name: /January 1, 2021, 0 tasks/ });
    await jan1.click();
    await planner.getByRole('button', { name: 'Open daily note', exact: true }).click();
    await page.getByRole('dialog', { name: 'Grant project access' }).getByRole('button', { name: 'Allow', exact: true }).click();
    await noteOpen('A saved daily note');

    await run('Open task calendar');
    await jan1.and(planner.getByRole('button', { pressed: true })).waitFor();
    assert.equal(await month.inputValue(), '2021-01');
    await planner.getByRole('button', { name: 'Open weekly note', exact: true }).click();
    const template = page.getByRole('dialog', { name: 'Create weekly note' });
    await template.getByLabel('Focus').fill('Weekly focus');
    await template.getByRole('button', { name: 'Create note', exact: true }).click();
    await noteOpen('Weekly focus');
    assert.equal(await page.evaluate(() => window.readFixture('Weekly/2020-W53.md')), '# 2020-W53\n\nWeek of 2020-12-28\n\nWeekly focus');

    await run('Open journal calendar');
    const standalone = page.getByRole('dialog', { name: 'Journal calendar', exact: true });
    await standalone.getByLabel('Journal month').fill('2021-01');
    await standalone.getByRole('button', { name: /January 1, 2021, existing note/ }).click();
    await noteOpen('A saved daily note');
    await run('Next daily note');
    await noteOpen('2021-01-02');
    assert.equal(await page.evaluate(() => window.readFixture('Daily/2021-01-02.md')), '# 2021-01-02\n\nTomorrow: 2021/01/03\n\nStartEnd');
    await page.keyboard.insertText(' here ');
    await noteOpen('Start here End');

    await run('Open journal note by date');
    const datePicker = page.getByRole('dialog', { name: 'Open journal note by date' });
    await datePicker.getByLabel('Date', { exact: true }).fill('2021-02-30');
    await datePicker.getByRole('button', { name: 'Open note', exact: true }).click();
    await datePicker.getByRole('alert').getByText(/Enter a valid date/).waitFor();
    await datePicker.getByLabel('Date', { exact: true }).fill('2021-01-01');
    await datePicker.getByLabel('Note type').selectOption('weekly');
    await datePicker.getByRole('button', { name: 'Open note', exact: true }).click();
    await noteOpen('Weekly focus');
    await run('Next weekly note');
    await template.getByLabel('Focus').fill('First week');
    await template.getByRole('button', { name: 'Create note', exact: true }).click();
    await noteOpen('First week');
    assert.match(await page.evaluate(() => window.readFixture('Weekly/2021-W01.md')), /Week of 2021-01-04/u);
    await run('Previous weekly note');
    await noteOpen('Weekly focus');

    await run('Open journal note by date');
    await datePicker.getByLabel('Date', { exact: true }).fill('yesterday');
    await datePicker.getByLabel('Note type').selectOption('daily');
    await datePicker.getByRole('button', { name: 'Open note', exact: true }).click();
    await noteOpen('2026-02-17');
    await run('Open journal note by date');
    await datePicker.getByLabel('Date', { exact: true }).fill('2021-01-01');
    await datePicker.getByLabel('Note type').selectOption('weekly');
    await datePicker.getByRole('button', { name: 'Open note', exact: true }).click();
    await noteOpen('Weekly focus');

    await run('Append to a note');
    const destinationPicker = page.getByRole('combobox', { name: 'Search the command palette' });
    await destinationPicker.fill('Log');
    await page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText('Log', { exact: true })) }).click();
    const appendDialog = page.getByRole('dialog', { name: 'Append to a note' });
    await appendDialog.getByLabel('Append to', { exact: true }).selectOption({ label: ' Captures' });
    await appendDialog.getByLabel('Markdown to append').fill('Captured from another tab');
    await appendDialog.getByRole('button', { name: 'Append', exact: true }).click();
    await appendDialog.waitFor({ state: 'hidden' });
    assert.match(await page.evaluate(() => window.readFixture('Log.md')), /^\uFEFF# Log\r\n\r\n## Captures\r\n\r\nEarlier\r\n\r\nCaptured from another tab\r\n\r\n### Details/u);
    await noteOpen('Weekly focus');

    await run('Append to today’s note');
    await appendDialog.getByLabel('Markdown to append').fill('Daily capture');
    await appendDialog.getByRole('button', { name: 'Append', exact: true }).click();
    await page.getByText(/^Appended to Daily\//u).waitFor();
    await noteOpen('Weekly focus');
    await run('Append to this week’s note');
    await appendDialog.getByLabel('Markdown to append').fill('Weekly capture');
    await appendDialog.getByRole('button', { name: 'Append', exact: true }).click();
    await template.getByLabel('Focus').fill('Current week');
    await template.getByRole('button', { name: 'Create note', exact: true }).click();
    await page.getByText('Appended to Weekly/2026-W08.md', { exact: true }).waitFor();
    assert.match(await page.evaluate(() => window.readFixture('Weekly/2026-W08.md')), /Current week\n\nWeekly capture\n$/u);
    await noteOpen('Weekly focus');
    await run('Open today’s note');
    await noteOpen('Daily capture');

    const dailySource = await page.evaluate(() => window.readFixture('Daily/2026-02-18.md'));
    await page.locator('.cm-content').press('Control+a');
    await run('Save selection as template');
    const saveTemplate = page.getByRole('dialog', { name: 'Save selection as template' });
    await saveTemplate.getByLabel('File name').fill('Saved capture');
    await saveTemplate.getByRole('button', { name: 'Save template', exact: true }).click();
    await saveTemplate.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => window.readFixture('Templates/Saved capture.md')), dailySource);
    await noteOpen('Daily capture');

    await page.locator('.cm-content').press('Control+End');
    await run('Insert template · Meetings/Brief');
    await noteOpen('Meeting brief');
    await noteOpen('Next item');
    await run('Insert template · Weekly');
    const named = page.getByRole('dialog', { name: 'Insert template · Weekly' });
    await named.getByLabel('Focus').fill('Inserted prompt answer');
    await named.getByRole('button', { name: 'Insert template', exact: true }).click();
    await noteOpen('Inserted prompt answer');

    const editor = page.locator('.cm-content');
    await editor.press('Control+a');
    await run('Insert template');
    const picker = page.getByRole('dialog', { name: 'Insert template', exact: true });
    await picker.getByLabel('Template', { exact: true }).selectOption('Templates/Wrapper.md');
    await picker.getByLabel('Label', { exact: true }).fill('wrapped');
    await picker.getByRole('button', { name: 'Insert template', exact: true }).click();
    await noteOpen('Before wrapped');
    await noteOpen('Inserted prompt answer');
    await page.keyboard.insertText(' here ');
    await noteOpen('Begin here End');

    await run('New note');
    const newNote = page.getByRole('dialog', { name: 'New note', exact: true });
    await newNote.getByLabel('File name').fill('Created with default');
    await newNote.getByRole('button', { name: 'Create note', exact: true }).click();
    const newFromTemplate = page.getByRole('dialog', { name: 'New note from template', exact: true });
    await newFromTemplate.getByLabel('Goal').fill('Finish the draft');
    await newFromTemplate.getByRole('button', { name: 'Create note', exact: true }).click();
    await noteOpen('Finish the draft');
    assert.equal(await page.evaluate(() => window.readFixture('Daily/Created with default.md')),
      '# Created with default\r\n\r\nDaily default for Daily/Created with default.md\r\n\r\nFinish the draft\r\nStartEnd');
    await page.keyboard.insertText(' here ');
    await noteOpen('Start here End');

    await run('New note');
    await newNote.getByLabel('File name').fill('Plain note');
    await newNote.getByRole('button', { name: 'Create without template', exact: true }).click();
    await noteOpen('Plain note');
    assert.equal(await page.evaluate(() => window.readFixture('Daily/Plain note.md')), '# Plain note\n\n');
    await editor.press('Control+End');
    await page.keyboard.insertText('/');
    const slashMenu = page.getByRole('listbox', { name: 'Slash commands' });
    await slashMenu.waitFor();
    await page.keyboard.insertText('template');
    await slashMenu.getByRole('option', { name: 'Insert template' }).click();
    await picker.getByLabel('Template', { exact: true }).selectOption('Templates/Meetings/Brief.md');
    await picker.getByRole('button', { name: 'Insert template', exact: true }).click();
    await noteOpen('Next item');
    assert.equal(await editor.getByText('/template', { exact: true }).count(), 0);

    await run('New note from template · Meetings/Brief');
    await newFromTemplate.getByLabel('File name').fill('Named template result');
    await newFromTemplate.getByRole('button', { name: 'Create note', exact: true }).click();
    await newFromTemplate.waitFor({ state: 'hidden' });
    await page.locator('[data-note-path="Daily/Named template result.md"] .cm-line').filter({ hasText: 'Meeting brief' }).waitFor();
    assert.equal(await page.evaluate(() => window.readFixture('Daily/Named template result.md')), 'Meeting brief\r\nNext item');

    await run('Manage plugins');
    const official = page.getByRole('dialog', { name: 'Official plugins' });
    await official.getByRole('button', { name: /^Installed/ }).click();
    await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Daily Notes/ }).click();
    const journalSettings = official.getByRole('article', { name: 'Daily Notes' });
    await journalSettings.getByRole('button', { name: 'Settings for Daily Notes' }).click();
    const dailySettings = journalSettings.getByRole('group', { name: 'Daily notes', exact: true });
    await dailySettings.getByLabel('Folder', { exact: true }).fill('Journal/Days');
    await dailySettings.getByLabel('Filename pattern').fill('{day}-{month}-{year}');
    await dailySettings.getByLabel('Template path').fill('Templates/Meetings/Brief.md');
    await journalSettings.getByRole('button', { name: 'Save settings' }).click();
    await journalSettings.getByText('Settings saved.', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await run('Open today’s note');
    await page.locator('[data-note-path="Journal/Days/18-02-2026.md"] .cm-line').filter({ hasText: 'Meeting brief' }).waitFor();
    await run('Next daily note');
    await page.locator('[data-note-path="Journal/Days/19-02-2026.md"] .cm-line').filter({ hasText: 'Meeting brief' }).waitFor();
    await run('Manage plugins');
    await official.getByRole('button', { name: /^Installed/ }).click();
    await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Tasks and Planning/ }).click();
    const taskSettings = official.getByRole('article', { name: 'Tasks and Planning' });
    await taskSettings.getByRole('button', { name: 'Settings for Tasks and Planning' }).click();
    await taskSettings.getByLabel('Default task inbox note').fill('Planning/Tasks.md');
    await taskSettings.getByRole('button', { name: 'Save settings' }).click();
    await taskSettings.getByText('Settings saved.', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await run('Create task');
    await planner.getByLabel('Task title').fill('Use the configured task inbox');
    await planner.getByRole('button', { name: 'Add task', exact: true }).last().click();
    await planner.getByText('Task added', { exact: true }).waitFor();
    assert.match(await page.evaluate(() => window.readFixture('Planning/Tasks.md')), /- \[ \] Use the configured task inbox/u);
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
