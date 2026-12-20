import assert from 'node:assert/strict';

export async function checkProjectGit(page, readOnly = false) {
  const panel = page.getByRole('dialog', { name: 'Project Git', exact: true });
  const run = async (title) => {
    await page.getByRole('button', { name: 'Command palette', exact: true }).click();
    await page.getByRole('combobox', { name: 'Search the command palette' }).fill('>' + title);
    await page.getByRole('option').filter({ has: page.locator('strong').and(page.getByText(title, { exact: true })) }).click();
  };
  const close = async () => {
    await panel.getByRole('button', { name: 'Close dialog' }).click();
    await page.locator('dialog[data-dialog="trusted-modal"]').waitFor({ state: 'detached' });
  };
  const checkConflict = async () => {
    await page.evaluate(() => window.fixture.startGitConflict());
    await run('Open Project Git');
    const open = panel.getByRole('button', { name: readOnly ? 'Review Atlas.md' : 'Resolve Atlas.md', exact: true });
    await open.click();
    const editor = panel.getByRole('form', { name: 'Resolve Markdown conflict' });
    const ours = editor.getByRole('textbox', { name: 'Ours', exact: true });
    const theirs = editor.getByRole('textbox', { name: 'Theirs', exact: true });
    const result = editor.getByRole('textbox', { name: 'Result', exact: true });
    const save = editor.getByRole('button', { name: 'Save and stage resolution' });
    await result.waitFor();
    assert.match(await ours.inputValue(), /Local notes/u);
    assert.match(await theirs.inputValue(), /Incoming notes/u);
    assert.match(await result.inputValue(), /<<<<<<< HEAD/u);
    if (readOnly) {
      assert.equal(await result.isEditable(), false);
      assert.equal(await save.count(), 0);
      await close();
      return;
    }

    assert.equal(await save.isEnabled(), false);
    await editor.getByRole('button', { name: 'Use theirs' }).click();
    assert.equal(await result.inputValue(), '# Atlas\n\nIncoming notes\n');
    const external = '# Atlas\n\nExternal edit during review.\n';
    await page.evaluate((text) => window.fixture.write('Atlas.md', text), external);
    await save.click();
    await panel.getByRole('alert').filter({ hasText: 'This conflict changed' }).waitFor();
    assert.equal(await result.inputValue(), '# Atlas\n\nIncoming notes\n');
    assert.equal(await read('Atlas.md'), external);
    await editor.getByRole('button', { name: 'Cancel', exact: true }).click();
    await open.click();
    await result.waitFor();
    assert.equal(await result.inputValue(), external);
    const combined = '# Atlas\n\nLocal notes and incoming notes.\n';
    await result.fill(combined);
    await save.click();
    await panel.getByText('Resolved and staged Atlas.md.', { exact: true }).waitFor();
    assert.equal(await read('Atlas.md'), combined);
    await panel.getByRole('button', { name: 'Commit merge', exact: true }).click();
    await panel.getByText('Created merge commit ccccccc.', { exact: true }).waitFor();
    assert.equal((await log()).filter(({ kind }) => kind === 'resolveConflict').length, 1);
    await close();
    await run('File Recovery for current note');
    const dialog = page.getByRole('dialog', { name: 'File Recovery', exact: true });
    const saved = dialog.getByRole('textbox', { name: 'Saved version preview' });
    await saved.waitFor();
    assert.equal(await saved.inputValue(), external);
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
  };

  await run('Open Git diff for current note');
  await panel.getByLabel('Unified diff').getByText('+Changed Atlas.md', { exact: true }).waitFor();
  assert.equal(await panel.getByText('Cedar.md', { exact: true }).count(), 0);
  await close();

  await run('Open Git history for current note');
  await panel.getByRole('button', { name: /Edited Atlas/ }).click();
  await panel.getByLabel('Unified diff').getByText('+Changed Atlas.md', { exact: true }).waitFor();
  const log = () => page.evaluate(() => window.fixture.gitActions);
  assert.equal((await log()).find(({ kind }) => kind === 'history').path, 'Atlas.md');
  const read = (path) => page.evaluate((name) => window.fixture.read(name), path);
  const atlas = await read('Atlas.md');
  const cedar = await read('Cedar.md');
  const newline = atlas.match(/\r\n|\r|\n/u)?.[0] ?? '\n';
  const restore = panel.getByRole('button', { name: 'Restore this revision', exact: true });
  const confirmRestore = panel.getByRole('button', { name: 'Restore note', exact: true });
  if (readOnly) {
    await restore.waitFor();
    assert.equal(await restore.isEnabled(), false);
    assert.ok((await log()).every(({ includeRevision }) => !includeRevision));
    await close();
    await run('Open Project Git');
    const enable = panel.getByRole('button', { name: 'Enable schedule' });
    if (await enable.count()) assert.equal(await enable.isEnabled(), false);
    await close();
    await checkConflict();
    return;
  }
  await restore.click();
  await panel.getByRole('button', { name: 'Cancel', exact: true }).click();
  assert.equal(await read('Atlas.md'), atlas);
  await restore.click();
  await confirmRestore.waitFor();
  const concurrent = `${atlas}${newline}Concurrent edit.${newline}`;
  await page.evaluate((text) => window.fixture.write('Atlas.md', text), concurrent);
  await confirmRestore.click();
  await panel.getByRole('alert').filter({ hasText: 'The note changed' }).waitFor();
  assert.equal(await read('Atlas.md'), concurrent);
  await page.locator('.document-pane[data-active] .cm-content').getByText('Concurrent edit.', { exact: true }).waitFor();
  await restore.click();
  await confirmRestore.click();
  await panel.getByText('Restored Atlas.md.', { exact: true }).waitFor();
  assert.equal(await read('Atlas.md'), `${atlas}${newline}Historical content.${newline}`);
  assert.equal(await read('Cedar.md'), cedar);
  assert.ok((await log()).every(({ kind }) => ['status', 'diff', 'history'].includes(kind)));
  await close();
  await run('File Recovery for current note');
  const recovery = page.getByRole('dialog', { name: 'File Recovery', exact: true });
  const saved = recovery.getByRole('textbox', { name: 'Saved version preview' });
  await saved.waitFor();
  assert.equal(await saved.inputValue(), concurrent.replace(/\r\n?/gu, '\n'));
  await page.keyboard.press('Escape');
  await recovery.waitFor({ state: 'hidden' });

  await run('Open Project Git');
  await panel.getByRole('button', { name: 'History', exact: true }).click();
  await panel.getByRole('button', { name: /Edited Atlas/ }).click();
  await panel.getByRole('list', { name: 'Files in commit' }).getByRole('button', { name: /Atlas\.md/ }).click();
  await restore.click();
  await panel.getByText('The note already matches this revision.', { exact: true }).waitFor();
  await panel.getByRole('button', { name: 'Changes', exact: true }).click();
  await panel.getByRole('button', { name: 'Stage Atlas.md', exact: true }).click();
  await panel.getByRole('button', { name: 'Unstage Atlas.md', exact: true }).click();
  await panel.getByRole('button', { name: 'Stage Atlas.md', exact: true }).click();
  await panel.getByRole('button', { name: 'Stage Cedar.md', exact: true }).click();
  await panel.getByLabel('Commit message').fill('Review the notes');
  await panel.getByRole('button', { name: 'Commit 2 files', exact: true }).click();
  await panel.getByText('Created commit bbbbbbb.', { exact: true }).waitFor();

  const sync = panel.getByRole('button', { name: 'Sync', exact: true });
  const confirmation = page.getByRole('dialog', { name: 'Sync Git branch' });
  await sync.click();
  await confirmation.getByText(/origin\/main at https:\/\/example\.test\/notes\.git/).waitFor();
  await confirmation.getByRole('button', { name: 'Cancel' }).click();
  await confirmation.waitFor({ state: 'hidden' });
  assert.equal((await log()).filter(({ kind }) => kind === 'sync').length, 0);
  await sync.click();
  await confirmation.getByRole('button', { name: 'Sync', exact: true }).click();
  await panel.getByText('Pushed local commits.', { exact: true }).waitFor();
  const synced = (await log()).filter(({ kind }) => kind === 'sync');
  assert.equal(synced.length, 1);
  assert.equal(synced[0].target.url, 'https://example.test/notes.git');
  const schedule = panel.getByRole('region', { name: 'Scheduled Git sync' });
  if (process.env.LODE_TEST_PROJECT_GIT_ONLY === '1') await schedule.waitFor();
  if (await schedule.count()) {
    await page.clock.install();
    await schedule.getByLabel('Direction').selectOption('pushOnly');
    await schedule.getByLabel('Run every').selectOption({ label: '5 minutes' });
    const confirmSchedule = page.getByRole('dialog', { name: 'Schedule Git sync' });
    await schedule.getByRole('button', { name: 'Enable schedule' }).click();
    await confirmSchedule.getByRole('button', { name: 'Cancel' }).click();
    await schedule.getByText('Off', { exact: true }).waitFor();
    assert.equal((await log()).filter(({ kind }) => kind === 'scheduledSync').length, 0);
    await schedule.getByRole('button', { name: 'Enable schedule' }).click();
    await confirmSchedule.getByText(/main will use origin\/main at https:\/\/example\.test\/notes\.git/).waitFor();
    await confirmSchedule.getByRole('button', { name: 'Enable schedule' }).click();
    await schedule.getByText(/Next run at/).waitFor();
    await schedule.getByRole('button', { name: 'Run now' }).click();
    await schedule.getByText(/Completed at .*Pushed local commits/).waitFor();
    await close();
    await page.evaluate(() => {
      window.fixture.gitScheduleResult = { status: 'paused', message: 'Local and upstream histories have diverged.' };
    });
    await page.clock.fastForward(5 * 60_000);
    await page.waitForFunction(() => window.fixture.gitActions.filter(({ kind }) => kind === 'scheduledSync').length === 2);
    await run('Open Project Git');
    await schedule.getByText('Paused', { exact: true }).waitFor();
    assert.equal(await schedule.getByRole('button', { name: 'Run now' }).isEnabled(), false);
    const attempts = (await log()).filter(({ kind }) => kind === 'scheduledSync');
    assert.ok(attempts.every(({ direction, target }) => direction === 'pushOnly' && target.upstream === 'origin/main'));
    await schedule.getByRole('button', { name: 'Turn off' }).click();
    await schedule.getByText('Off', { exact: true }).waitFor();
  }
  await close();
  await checkConflict();
}
