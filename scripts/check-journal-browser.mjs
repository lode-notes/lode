import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer, preview } from 'vite';

async function runCommand(page, name) {
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: 'Search the command palette' }).fill(`>${name}`);
  await page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(name, { exact: true })) }).click();
}

test('journal opens notes by calendar, date, and template', { timeout: 90_000 }, async () => {
  const outDir = process.env.LODE_TEST_JOURNAL_DIST;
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
      localStorage.setItem(`lode.built-in-settings.v1.${JSON.stringify([root, 'journal'])}`, JSON.stringify({
        daily: { folder: 'Daily', pattern: '{year}-{month}-{day}', template: 'Templates/Legacy daily.md' },
        weekly: { folder: 'Weekly', pattern: '{year}-W{week}', template: '' },
      }));
      const dirs = new Set([root, `${root}/Daily`, `${root}/Templates`, `${root}/Templates/Meetings`,
        `${root}/Templates/_defaults`, `${root}/Templates/_defaults/Daily`]);
      const files = new Map([
        [`${root}/00 Home.md`, '# Home'],
        [`${root}/Daily/2021-01-01.md`, '# A saved daily note'],
        ...Array.from({ length: 8 }, (_, index) => [
          `${root}/Daily/2025-12-${21 + index}.md`, '# Journal entry\n\n' + '**A rendered paragraph.**\n\n'.repeat(16),
        ]),
        [`${root}/Daily/2025-12-99.md`, '# Not a valid journal date\n\n#feed-check'],
        [`${root}/Log.md`, '\uFEFF# Log\r\n\r\n## Captures\r\n\r\nEarlier\r\n\r\n### Details\r\n\r\nChild content\r\n'],
        [`${root}/Templates/Meetings/Brief.md`, '---\r\nslash: /action-items\r\n---\r\nMeeting brief\r\nNext item'],
        [`${root}/Templates/Decision.md`, '---\nslash: "/decision"\n---\nDecision: {{prompt: Outcome}}\nNext: {{cursor}}.'],
        [`${root}/Templates/Optional follow-up.md`, '{{#if: Include follow-up?}}\n- [ ] Send meeting notes\n{{/if}}\nTopic: {{prompt: Topic}}'],
        [`${root}/Templates/Wrapper.md`, 'Before {{include: Meetings/Label}}\r\nBegin{{cursor}}End'],
        [`${root}/Templates/Meetings/Label.md`, '{{prompt: Label}} {{selection}}'],
        [`${root}/Templates/Imported review.md`, '# <% tp.file.title %>\r\n<% tp.date.now("YYYY-MM-DD", -1) %>\r\n<% await tp.system.prompt("Owner", "Planning") %>\r\n<% tp.file.include("[[Meetings/Brief]]") %>\r\nStart<% tp.file.cursor() %>End\r\n<%* tR += "{{title}}" %>'],
        [`${root}/Templates/Legacy daily.md`, '# {{title}}\n\nTomorrow: {{date+1d: YYYY/MM/DD}}\n\nStart{{cursor}}End'],
        [`${root}/Templates/_defaults/Default.md`, 'Project default'],
        [`${root}/Templates/_defaults/Daily/Default.md`, '# {{title}}\r\n\r\nDaily default for {{path}}\r\n\r\n{{prompt: Goal}}\r\nStart{{cursor}}End'],
        [`${root}/Templates/Weekly.md`, '# {{title}}\n\nWeek of {{date}}\n\n{{prompt: Focus}}'],
        [`${root}/Templates/Monthly.md`, '# {{title}}\n\nMonth starts {{date}}'],
        [`${root}/Templates/Yearly.md`, '# {{title}}\n\nYear starts {{date}}\n\n{{prompt: Intention}}'],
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
            case 'project_backups':
              if (args.action.kind === 'list') return [];
              throw new Error(`Unexpected project backup action: ${args.action.kind}`);
            case 'select_project_folder': return root;
            case 'plugin:dialog|open': return settingsPath;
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
            case 'save_project_text': {
              const current = files.get(path);
              if (current !== args.previous) return current;
              files.set(path, args.markdown);
              return null;
            }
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
    await run('Open daily note feed');
    const feed = page.getByRole('region', { name: 'Note feed' });
    const newest = feed.getByRole('region', { name: '2025-12-28', exact: true });
    await newest.locator('.markdown-body strong').first().waitFor();
    assert.equal(await feed.locator('section').count(), 6);
    assert.ok(await feed.evaluate((node) => node.scrollTop > 0));
    await feed.evaluate((node) => { node.scrollTop = 0; });
    await feed.getByRole('region', { name: '2025-12-21', exact: true }).waitFor();
    assert.ok(await feed.evaluate((node) => node.scrollTop > 0));
    assert.equal(await feed.getByText('Not a valid journal date').count(), 0);
    const closeFeed = () => page.getByRole('dialog', { name: 'Note feed' }).getByRole('button', { name: 'Close dialog' }).click();
    const feedMenu = () => page.getByRole('menuitem', { name: 'Open as note feed', exact: true }).click();
    const marker = feed.getByRole('heading', { name: 'Not a valid journal date', exact: true });
    await closeFeed();
    await page.getByRole('tab', { name: 'Files', exact: true }).click();
    await page.locator('[data-tree-path="Daily"]').click({ button: 'right' });
    await feedMenu();
    await feed.getByRole('heading', { name: 'A saved daily note' }).waitFor();
    await closeFeed();
    await page.getByRole('tab', { name: 'Tags', exact: true }).click();
    await page.getByRole('button', { name: 'Actions for #feed-check' }).click();
    await feedMenu();
    await marker.waitFor();
    await closeFeed();
    await page.getByRole('tab', { name: 'Search', exact: true }).click();
    const query = 'tag:#feed-check';
    await page.getByRole('textbox', { name: 'Search project', exact: true }).fill(query);
    await page.getByRole('button', { name: 'Open as note feed', exact: true }).click();
    await marker.waitFor();
    await closeFeed();
    await page.getByRole('button', { name: 'Bookmark search', exact: true }).click();
    await page.getByRole('tab', { name: 'Bookmarks', exact: true }).click();
    await page.getByRole('button', { name: `${query} Project search`, exact: true }).click({ button: 'right' });
    await feedMenu();
    await marker.waitFor();
    await closeFeed();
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
    const sections = page.getByRole('navigation', { name: 'Settings sections' });
    const navigate = (name) => sections.getByRole('button', { name, exact: true }).click();
    const backups = page.getByRole('dialog', { name: 'Backups', exact: true });
    const importSettings = backups.getByRole('button', { name: 'Import settings', exact: true });
    const projectFiles = page.getByRole('dialog', { name: 'Project files', exact: true });
    const frontmatterSwitch = projectFiles.getByRole('switch', { name: 'Add YAML frontmatter' });
    const fields = projectFiles.getByLabel('Frontmatter fields', { exact: true });
    await navigate('Backups');
    await importSettings.click();
    await page.getByRole('dialog', { name: 'Import settings' }).getByRole('button', { name: 'Back to settings' }).click();
    await backups.waitFor();
    await navigate('Project files');
    assert.equal(await frontmatterSwitch.isChecked(), false);
    await frontmatterSwitch.check();
    await fields.fill('status\nowner');
    await navigate('Backups');
    await backups.getByRole('button', { name: 'Export settings', exact: true }).click();
    await page.waitForFunction(() => JSON.parse(window.exportedSettings).settings.newNoteFrontmatter?.enabled);
    assert.deepEqual(await page.evaluate(() => JSON.parse(window.exportedSettings).settings.newNoteFrontmatter),
      { enabled: true, fields: ['status', 'owner'] });
    await navigate('Project files');
    await frontmatterSwitch.uncheck();
    await navigate('Backups');
    await importSettings.click();
    await page.getByRole('dialog', { name: 'Import settings' }).getByRole('button', { name: 'Import', exact: true }).click();
    await backups.getByRole('status').filter({ hasText: 'Settings imported' }).waitFor();
    await navigate('Project files');
    assert.equal(await fields.inputValue(), 'status\nowner');
    await projectFiles.getByRole('button', { name: 'Close dialog' }).click();
    await run('Open journal calendar');
    const standalone = page.getByRole('dialog', { name: 'Journal calendar', exact: true });
    await standalone.getByLabel('Journal month').fill('2021-01');
    await standalone.getByRole('button', { name: /January 1, 2021, existing note/ }).click();
    await page.getByRole('dialog', { name: 'Grant project access' }).getByRole('button', { name: 'Allow', exact: true }).click();
    await noteOpen('A saved daily note');

    await run('Show journal calendar in sidebar');
    const calendar = page.getByRole('tabpanel', { name: 'Journal calendar', exact: true });
    const calendarMonth = calendar.getByLabel('Journal month');
    assert.equal(await calendarMonth.inputValue(), '2021-01');
    await calendar.getByRole('button', { name: 'Next month' }).click();
    assert.equal(await calendarMonth.inputValue(), '2021-02');
    await run('Reveal active journal note in calendar');
    const januaryFirst = calendar.getByRole('button', { name: /January 1, 2021, existing note/ });
    assert.equal(await januaryFirst.getAttribute('aria-current'), 'true');
    assert.equal(await januaryFirst.locator('.word-dot').count(), 1);
    await januaryFirst.click();
    await page.locator('[data-note-path="Daily/2021-01-01.md"] .cm-content:focus').waitFor();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(`\n\n- [ ] Plan\n\n${'word '.repeat(510)}`);
    await calendar.getByRole('button', { name: /January 1, 2021.*unfinished tasks/ }).waitFor();
    assert.equal(await januaryFirst.locator('.word-dot').count(), 2);
    await page.getByRole('button', { name: 'Toggle note sidebar' }).click();
    await calendar.waitFor({ state: 'hidden' });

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
    const template = page.getByRole('dialog', { name: 'Create weekly note' });
    await template.getByLabel('Focus').fill('Weekly focus');
    await template.getByRole('button', { name: 'Create note', exact: true }).click();
    await noteOpen('Weekly focus');
    assert.match(await page.evaluate(() => window.readFixture('Weekly/2020-W53.md')), /Week of 2020-12-28/u);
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
    await page.locator('[data-note-path="Daily/Plain note.md"] .cm-content').waitFor();
    assert.equal(await page.evaluate(() => window.readFixture('Daily/Plain note.md')), '---\ncreated: 2026-02-18\nstatus:\nowner:\n---\n\n');
    await page.keyboard.insertText('Start writing');
    await noteOpen('Start writing');
    assert.equal(await page.evaluate(() => document.querySelector('[data-note-path="Daily/Plain note.md"] .cm-line:last-child')?.textContent), 'Start writing');
    await editor.press('Control+End');
    await editor.press('Enter');
    await page.keyboard.insertText('/');
    const slashMenu = page.getByRole('listbox', { name: 'Slash commands' });
    await slashMenu.waitFor();
    await page.keyboard.insertText('template');
    await slashMenu.getByRole('option', { name: 'Insert template' }).click();
    await picker.getByLabel('Template', { exact: true }).selectOption('Templates/Meetings/Brief.md');
    await picker.getByRole('button', { name: 'Insert template', exact: true }).click();
    await noteOpen('Next item');
    assert.equal(await editor.getByText('/template', { exact: true }).count(), 0);
    await editor.press('Control+End');
    await editor.press('Enter');
    await page.keyboard.insertText('/');
    await page.keyboard.insertText('decision');
    await slashMenu.getByRole('option', { selected: true, name: /\/decision.*Decision\.md/ }).waitFor();
    await page.keyboard.press('Enter');
    const decision = page.getByRole('dialog', { name: 'Insert template · Decision' });
    await decision.getByLabel('Outcome').fill('Approved');
    await decision.getByRole('button', { name: 'Insert template', exact: true }).click();
    await noteOpen('Decision: Approved');
    await page.keyboard.insertText('Publish');
    await noteOpen('Next: Publish.');
    assert.doesNotMatch(await editor.innerText(), /\/decision|slash:/);
    await editor.press('Control+End');
    await editor.press('Enter');
    await page.keyboard.insertText('/');
    await page.keyboard.insertText('action-items');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.cm-content')?.innerText.split('Meeting brief').length === 3);
    assert.doesNotMatch(await editor.innerText(), /\/action-items|slash:/);

    await run('New note from template · Meetings/Brief');
    await newFromTemplate.getByLabel('File name').fill('Named template result');
    await newFromTemplate.getByRole('button', { name: 'Create note', exact: true }).click();
    await newFromTemplate.waitFor({ state: 'hidden' });
    await page.locator('[data-note-path="Daily/Named template result.md"] .cm-line').filter({ hasText: 'Meeting brief' }).waitFor();
    assert.equal(await page.evaluate(() => window.readFixture('Daily/Named template result.md')), 'Meeting brief\r\nNext item');

    for (const include of [true, false]) {
      const name = include ? 'Meeting with follow-up' : 'Meeting without follow-up';
      await run('New note from template · Optional follow-up');
      await newFromTemplate.getByLabel('File name').fill(name);
      const checkbox = newFromTemplate.getByRole('checkbox', { name: 'Include follow-up?' });
      assert.equal(await checkbox.isChecked(), false);
      if (include) await checkbox.check();
      await newFromTemplate.getByLabel('Topic').fill('Planning');
      await newFromTemplate.getByRole('button', { name: 'Create note', exact: true }).click();
      await newFromTemplate.waitFor({ state: 'hidden' });
      assert.equal(await page.evaluate((name) => window.readFixture(`Daily/${name}.md`), name),
        `${include ? '- [ ] Send meeting notes\n' : ''}Topic: Planning`);
    }

    await run('Manage plugins');
    const official = page.getByRole('dialog', { name: 'Official plugins' });
    await official.getByRole('button', { name: /^Installed/ }).click();
    await official.getByRole('list', { name: 'Official plugins' }).getByRole('button', { name: /Daily Notes/ }).click();
    const journalSettings = official.getByRole('article', { name: 'Daily Notes' });
    const firstDay = journalSettings.getByLabel('First day of the week');
    assert.equal(await firstDay.inputValue(), '1');
    await firstDay.selectOption('0');
    const dailySettings = journalSettings.getByRole('group', { name: 'Daily notes', exact: true });
    assert.equal(await dailySettings.getByLabel('Template path').inputValue(), 'Templates/Legacy daily.md');
    assert.equal(await journalSettings.getByRole('group', { name: 'Yearly notes', exact: true }).getByLabel('Folder').inputValue(), 'Yearly');
    await dailySettings.getByLabel('Folder', { exact: true }).fill('Journal/Days');
    await dailySettings.getByLabel('Filename pattern').fill('{day}-{month}-{year}');
    await dailySettings.getByLabel('Template path').fill('Templates/Meetings/Brief.md');
    const monthlySettings = journalSettings.getByRole('group', { name: 'Monthly notes', exact: true });
    await monthlySettings.getByLabel('Folder', { exact: true }).fill('Journal/Reviews');
    await monthlySettings.getByLabel('Filename pattern').fill('{month}-{year} review');
    await monthlySettings.getByLabel('Template path').fill('Templates/Monthly.md');
    await journalSettings.getByRole('button', { name: 'Save settings' }).click();
    await journalSettings.getByText('Settings saved.', { exact: true }).waitFor();
    await page.keyboard.press('Escape');
    await run('Open today’s note');
    await page.locator('[data-note-path="Journal/Days/18-02-2026.md"] .cm-line').filter({ hasText: 'Meeting brief' }).waitFor();
    await run('Next daily note');
    await page.locator('[data-note-path="Journal/Days/19-02-2026.md"] .cm-line').filter({ hasText: 'Meeting brief' }).waitFor();

    await run('Open journal calendar');
    await standalone.getByLabel('Journal month').fill('2024-12');
    await standalone.getByRole('button', { name: 'Monthly note 12-2024 review', exact: true }).click();
    await noteOpen('Month starts 2024-12-01');
    assert.match(await page.evaluate(() => window.readFixture('Journal/Reviews/12-2024 review.md')), /Month starts 2024-12-01/u);
    await run('Next monthly note');
    await noteOpen('Month starts 2025-01-01');
    await run('Previous monthly note');
    await noteOpen('Month starts 2024-12-01');
    await run('Open journal calendar');
    assert.equal(await standalone.getByLabel('Journal month').inputValue(), '2024-12');
    assert.equal(await standalone.locator('.calendar-days > span').nth(1).getAttribute('title'), 'Sunday');
    await standalone.getByRole('button', { name: 'Monthly note 12-2024 review, existing note', exact: true }).waitFor();
    await standalone.getByRole('button', { name: 'Yearly note 2024', exact: true }).click();
    const yearlyTemplate = page.getByRole('dialog', { name: 'Create yearly note' });
    await yearlyTemplate.getByLabel('Intention').fill('Make time to review');
    await yearlyTemplate.getByRole('button', { name: 'Create note', exact: true }).click();
    await noteOpen('Year starts 2024-01-01');
    assert.match(await page.evaluate(() => window.readFixture('Yearly/2024.md')), /Make time to review/u);

    await run('Open journal calendar');
    await standalone.getByLabel('Journal month').fill('2021-01');
    await standalone.getByRole('button', { name: 'Open calendar in sidebar' }).click();
    assert.equal(await calendarMonth.inputValue(), '2021-01');
    await calendar.getByRole('button', { name: 'Open week 2020-W53, existing note', exact: true }).waitFor();
    await run('Reveal active journal note in calendar');
    assert.equal(await calendarMonth.inputValue(), '2024-01');
    assert.equal(await calendar.getByRole('button', { name: 'Yearly note 2024, existing note', exact: true }).getAttribute('aria-current'), 'true');

    await run('Open journal note by date');
    assert.equal(await datePicker.getByLabel('Note type').inputValue(), 'yearly');
    await datePicker.getByLabel('Note type').selectOption('monthly');
    await datePicker.getByLabel('Date', { exact: true }).fill('2024-13');
    await datePicker.getByRole('button', { name: 'Open note', exact: true }).click();
    await datePicker.getByRole('alert').getByText(/Enter a valid date/).waitFor();
    await datePicker.getByLabel('Date', { exact: true }).fill('2024-02');
    await datePicker.getByRole('button', { name: 'Open note', exact: true }).click();
    await noteOpen('Month starts 2024-02-01');
    await run('Open journal note by date');
    await datePicker.getByLabel('Note type').selectOption('yearly');
    await datePicker.getByLabel('Date', { exact: true }).fill('2024');
    await datePicker.getByRole('button', { name: 'Open note', exact: true }).click();
    await noteOpen('Make time to review');
    await run('Open this month’s note');
    await noteOpen('Month starts 2026-02-01');
    await run('Append to this year’s note');
    await appendDialog.getByLabel('Markdown to append').fill('Yearly capture');
    await appendDialog.getByRole('button', { name: 'Append', exact: true }).click();
    await yearlyTemplate.getByLabel('Intention').fill('Plan the year');
    await yearlyTemplate.getByRole('button', { name: 'Create note', exact: true }).click();
    await page.getByText('Appended to Yearly/2026.md', { exact: true }).waitFor();
    await noteOpen('Month starts 2026-02-01');
    await run('Open this year’s note');
    await noteOpen('Year starts 2026-01-01');
    await noteOpen('Yearly capture');

    await run('New note from template · Imported review');
    await newFromTemplate.getByLabel('File name').fill('Imported result');
    assert.equal(await newFromTemplate.getByLabel('Owner', { exact: true }).inputValue(), 'Planning');
    await newFromTemplate.getByRole('button', { name: 'Create note', exact: true }).click();
    await newFromTemplate.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => window.readFixture('Yearly/Imported result.md')),
      '# Imported result\r\n2026-02-17\r\nPlanning\r\nMeeting brief\r\nNext item\r\nStartEnd\r\n<%* tR += "{{title}}" %>');
    await page.getByText('1 unsupported or unresolved template command was left as text.', { exact: true }).first().waitFor();
    await page.keyboard.insertText(' here ');
    await noteOpen('Start here End');

    await run('New note');
    await newNote.getByLabel('File name').fill('Note from new template');
    await newNote.getByRole('button', { name: 'Use template', exact: true }).click();
    assert.ok(await newFromTemplate.getByLabel('Template', { exact: true }).locator('option[value="Templates/Weekly.md"]').count());
    const createTemplate = newFromTemplate.getByRole('button', { name: 'Create template', exact: true });
    const templateDraft = page.getByRole('dialog', { name: 'Create template', exact: true });
    await createTemplate.click();
    await templateDraft.getByRole('button', { name: 'Back to templates' }).click();
    assert.equal(await newFromTemplate.getByLabel('File name').inputValue(), 'Note from new template');
    await createTemplate.click();
    await templateDraft.getByLabel('File name').fill('Project review');
    const source = '---\nstatus: draft\n---\n\n# {{title}}\n\n{{prompt: Summary}}';
    await templateDraft.getByLabel('Template Markdown').fill(source);
    await templateDraft.getByRole('button', { name: 'Create template', exact: true }).click();
    await newFromTemplate.getByLabel('Summary').fill('Review the draft');
    assert.equal(await newFromTemplate.getByLabel('Template', { exact: true }).inputValue(), 'Templates/Project review.md');
    assert.equal(await newFromTemplate.getByLabel('File name').inputValue(), 'Note from new template');
    assert.equal(await page.evaluate(() => window.readFixture('Templates/Project review.md')), source);
    await newFromTemplate.getByRole('button', { name: 'Create note', exact: true }).click();
    await noteOpen('Review the draft');
    assert.equal(await page.evaluate(() => window.readFixture('Yearly/Note from new template.md')),
      '---\nstatus: draft\n---\n\n# Note from new template\n\nReview the draft');

    const paletteInput = page.getByRole('combobox', { name: 'Search the command palette' });
    const commandSettings = page.getByRole('dialog', { name: 'Name palette command' });
    const openCommandSettings = async (name, action = 'Create named command') => {
      await page.keyboard.press('Control+k');
      await paletteInput.fill(`>${name}`);
      await page.getByRole('button', { name: action, exact: true }).click();
    };
    const saveRule = async () => {
      await commandSettings.getByRole('button', { name: 'Save named command', exact: true }).click();
      await paletteInput.press('Escape');
    };
    await openCommandSettings('New note from template · Project review');
    await commandSettings.getByLabel('Command name').fill('Monthly Review');
    await commandSettings.getByLabel('Filename pattern').fill('{{date: YYYY-MM}} Review');
    await commandSettings.getByLabel('Destination folder').fill('Reviews');
    await saveRule();

    const review = 'Reviews/2026-02 Review.md';
    const reviewEditor = page.locator(`.document-pane[data-active] [data-note-path="${review}"] .cm-content`);
    await run('Monthly Review');
    assert.equal(await newFromTemplate.getByLabel('File name').inputValue(), '2026-02 Review.md');
    await newFromTemplate.getByLabel('Summary').fill('February notes');
    await newFromTemplate.getByRole('button', { name: 'Create note', exact: true }).click();
    await reviewEditor.waitFor();
    const originalReview = '---\nstatus: draft\n---\n\n# 2026-02 Review\n\nFebruary notes';
    assert.equal(await page.evaluate((path) => window.readFixture(path), review), originalReview);
    await run('Open this year’s note');
    await run('Monthly Review');
    await reviewEditor.waitFor();
    assert.equal(await page.evaluate((path) => window.readFixture(path), review), originalReview);

    await openCommandSettings('Monthly Review', 'Edit creation rule');
    await commandSettings.getByLabel('When a note already exists').selectOption({ label: 'Create a numbered copy' });
    await saveRule();
    await run('Monthly Review');
    assert.equal(await newFromTemplate.getByLabel('File name').inputValue(), '2026-02 Review (2).md');
    await newFromTemplate.getByLabel('Summary').fill('Second review');
    await newFromTemplate.getByRole('button', { name: 'Create note', exact: true }).click();
    await noteOpen('Second review');
    assert.equal(await page.evaluate(() => window.readFixture('Reviews/2026-02 Review (2).md')),
      '---\nstatus: draft\n---\n\n# 2026-02 Review (2)\n\nSecond review');

    await openCommandSettings('New note');
    await commandSettings.getByLabel('Command name').fill('Open Monthly Inbox');
    await commandSettings.getByLabel('Filename pattern').fill('Inbox {{date: YYYY-MM}}');
    await saveRule();
    await run('Open Monthly Inbox');
    await page.locator('[data-note-path="Inbox 2026-02.md"] .cm-content').waitFor();
    await page.clock.setFixedTime(new Date('2026-03-01T17:00:00Z'));
    await run('Open Monthly Inbox');
    await page.locator('[data-note-path="Inbox 2026-03.md"] .cm-content').waitFor();
    assert.equal(await page.evaluate(() => window.readFixture('Inbox 2026-02.md')), '---\ncreated: 2026-02-18\nstatus:\nowner:\n---\n\n');
    assert.equal(await page.evaluate(() => window.readFixture('Inbox 2026-03.md')), '---\ncreated: 2026-03-01\nstatus:\nowner:\n---\n\n');
    assert.deepEqual(errors, []);
  } finally {
    await browser?.close();
    await server.close();
  }
});
