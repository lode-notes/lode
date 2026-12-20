import assert from 'node:assert/strict';

export async function checkProjectGit(page, expectSchedule = false) {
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

  await run('Open Git diff for current note');
  await panel.getByLabel('Unified diff').getByText('+Changed Atlas.md', { exact: true }).waitFor();
  assert.equal(await panel.getByText('Cedar.md', { exact: true }).count(), 0);
  await close();

  await run('Open Git history for current note');
  await panel.getByRole('button', { name: /Edited Atlas/ }).click();
  await panel.getByLabel('Unified diff').getByText('+Changed Atlas.md', { exact: true }).waitFor();
  const log = () => page.evaluate(() => window.fixture.gitActions);
  assert.equal((await log()).find(({ kind }) => kind === 'history').path, 'Atlas.md');
  await close();

  await run('Open Project Git');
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
  if (expectSchedule) await schedule.waitFor();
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
}
