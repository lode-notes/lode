import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

test('File Recovery keeps independent draft checkpoints and expires only local snapshots', { timeout: 60_000 }, async () => {
  const server = await createServer({ server: { port: 0 } });
  let browser;
  try {
    await server.listen();
    browser = await chromium.launch(process.env.LODE_TEST_BROWSER ? { executablePath: process.env.LODE_TEST_BROWSER } : { channel: 'msedge' });
    const context = await browser.newContext();
    const url = new URL('/recovery-fixture', server.resolvedUrls.local[0]).href;
    await context.route(url, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    const first = await context.newPage();
    const second = await context.newPage();
    await Promise.all([first.goto(url), second.goto(url)]);

    // Seed the database from before drafts were scoped to a session.
    await first.evaluate(() => new Promise((resolve, reject) => {
      localStorage.setItem('fixture.note', 'Original');
      const request = indexedDB.open('lode-file-recovery', 4);
      request.onupgradeneeded = () => {
        const db = request.result;
        const versions = db.createObjectStore('versions', { keyPath: 'id' });
        versions.createIndex('vault', 'vault');
        versions.createIndex('note-kind-time', ['vault', 'path', 'kind', 'time']);
        for (const kind of ['previous', 'outside', 'edits', 'backup']) {
          versions.put({ id: kind, kind, vault: 'C:/Recovery fixture', path: 'Old.md', text: kind, time: 1 });
        }
        versions.put({ id: 'other', kind: 'previous', vault: 'C:/Other project', path: 'Old.md', text: 'Other project', time: 1 });
        const drafts = db.createObjectStore('drafts', { keyPath: ['vault', 'path'] });
        drafts.createIndex('vault', 'vault');
        drafts.put({ vault: 'C:/Recovery fixture', path: 'Note.md', base: 'Earlier', text: 'Legacy draft', time: 1 });
        db.createObjectStore('backup-notes', { keyPath: ['vault', 'path'] }).createIndex('vault', 'vault');
        db.createObjectStore('vault-changes');
        db.createObjectStore('plugin-files');
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => { request.result.close(); resolve(); };
    }));

    const openNote = (page) => page.evaluate(async () => {
      const { Workspace } = await import('/src/lib/workspace.svelte.ts');
      const { DesktopVault, OutsideEdit } = await import('/src/lib/vault.ts');
      const workspace = new Workspace();
      const vault = new DesktopVault('C:/Recovery fixture');
      vault.noteStamp = async () => undefined;
      vault.readNote = async () => localStorage.getItem('fixture.note');
      vault.save = async (path, previous, text) => {
        const current = await vault.readNote(path);
        if (current !== previous) throw new OutsideEdit(current);
        localStorage.setItem('fixture.note', text);
      };
      workspace.vault = vault;
      if (!await workspace.showNotes(['Note.md'])) throw new Error(workspace.error);
      const note = workspace.documents.get('Note.md');
      if (note.recoveryError) throw new Error(note.recoveryError);
      window.fixture = { workspace, note, vault };
      return { text: note.draft, hasDraft: note.recoveredDraft, dirty: note.dirty };
    });
    for (const opened of await Promise.all([openNote(first), openNote(second)])) {
      assert.deepEqual(opened, { text: 'Original', hasDraft: true, dirty: false });
    }

    await first.evaluate(() => localStorage.setItem('fixture.note', 'Outside edit'));
    const checkpoint = (page, text) => page.evaluate(async (draft) => {
      const { note } = window.fixture;
      note.change(draft);
      if (await note.flush() || note.recoveryError) throw new Error(note.recoveryError || 'Expected a save conflict');
      return note.outsideVersion;
    }, text);
    assert.deepEqual(await Promise.all([checkpoint(first, 'First draft'), checkpoint(second, 'Second draft')]),
      ['Outside edit', 'Outside edit']);
    const drafts = (page) => page.evaluate(async () => (await window.fixture.workspace.recoveryItems())
      .filter(({ kind }) => kind === 'draft'));
    const before = await drafts(first);
    assert.deepEqual(before.map(({ text }) => text).sort(), ['First draft', 'Legacy draft', 'Second draft']);
    assert.equal(new Set(before.map(({ id }) => id)).size, before.length);

    assert.equal(await first.evaluate(async () => {
      const { note, vault } = window.fixture;
      localStorage.setItem('fixture.note', 'Original');
      await note.receiveOutsideEdit(vault, 'Note.md', 'Original');
      return note.flush();
    }), true);
    assert.deepEqual(await drafts(second), before.filter(({ text }) => text !== 'First draft'));
    await second.close();
    await first.reload();
    assert.deepEqual(await openNote(first), { text: 'First draft', hasDraft: true, dirty: false });
    assert.deepEqual(await drafts(first), before.filter(({ text }) => text !== 'First draft'));

    const retention = await first.evaluate(async () => {
      const { workspace, vault } = window.fixture;
      const { loadBackupSettings, normalizeBackupSettings } = await import('/src/lib/backup-settings.ts');
      const oldCopies = (items) => items.filter(({ path }) => path === 'Old.md').map(({ kind }) => kind).sort();
      const defaults = oldCopies(await workspace.recoveryItems());
      const now = Date.now();
      await workspace.recovery.write(vault.root, 'Recent.md', [{ kind: 'previous', text: 'Recent' }]);
      const backup = await workspace.recovery.recordBackupEdit(vault.root, 'Repeat.md', 4, 1, now - 3 * 86_400_000);
      await workspace.recovery.saveBackup(backup.note, 'Same', 4, 2, now - 2 * 86_400_000, -Infinity);
      const { small, large } = workspace.backupSettings;
      const oldSettingsDays = normalizeBackupSettings({ small, large }).retentionDays;
      workspace.updateBackupSettings({ small: { ...small, trigger: 'changes', characters: 1 }, large, retentionDays: 1 });
      await workspace.runScheduledBackups();
      const afterSweep = await workspace.recovery.list(vault.root);
      const repeat = await workspace.recovery.recordBackupEdit(vault.root, 'Repeat.md', 4, 1, now);
      await workspace.recovery.saveBackup(repeat.note, 'Same', 4, 2, now, now - 86_400_000);
      const afterRepeat = await workspace.recoveryItems();
      return {
        defaults, oldSettingsDays, savedDays: loadBackupSettings().retentionDays, expired: oldCopies(afterSweep),
        recent: afterSweep.some(({ path }) => path === 'Recent.md'),
        draft: afterSweep.some(({ text, kind }) => text === 'Legacy draft' && kind === 'draft'),
        other: oldCopies(await workspace.recovery.list('C:/Other project')),
        repeat: afterRepeat.filter(({ path }) => path === 'Repeat.md').map(({ time }) => time - now),
      };
    });
    assert.deepEqual(retention, {
      defaults: ['backup', 'edits', 'outside', 'previous'], oldSettingsDays: 0, savedDays: 1,
      expired: [], recent: true, draft: true, other: ['previous'], repeat: [0],
    });
    await first.clock.setFixedTime(Date.now() + 2 * 86_400_000);
    assert.deepEqual(await first.evaluate(async () => {
      const { workspace, vault } = window.fixture;
      await workspace.recoveryItems();
      return (await workspace.recovery.list(vault.root)).map(({ kind }) => kind);
    }), ['draft', 'draft']);
  } finally {
    await browser?.close();
    await server.close();
  }
});
