import type { VaultChangeHistory } from './vault-change';
import type { PluginFileChange, PluginFileInfo } from '@lode/plugin-sdk';

export type PluginFileSnapshot = ReadonlyMap<string, { kind: PluginFileInfo['kind']; stamp: string }>;
type FileJournal = {
  cursor: number;
  changes: (PluginFileChange & { cursor: number; recordedAt?: number })[];
  snapshot?: PluginFileSnapshot;
  covered?: PluginFileChange[];
};

export interface DraftContent {
  base: string;
  text: string;
  time: number;
}

export interface RecoveryDraft extends DraftContent {
  vault: string;
  path: string;
  session: string;
}

type DraftUpdate = { session: string; draft: DraftContent | null };

export type RecoveryVersion = { kind: 'previous' | 'outside' | 'edits'; text: string };

export interface RecoverySnapshot extends RecoveryVersion {
  id: string;
  vault: string;
  path: string;
  time: number;
}

export interface AutomaticBackup extends Omit<RecoverySnapshot, 'kind'> {
  kind: 'backup';
}

export interface BackupNote {
  vault: string;
  path: string;
  bytes: number;
  since: number;
  changes: number;
  lastHash?: string;
}

export type RecoveryItem = RecoverySnapshot | AutomaticBackup | (RecoveryDraft & { id: string; kind: 'draft' });

export class FileRecovery {
  private opening?: Promise<IDBDatabase>;

  private database() {
    this.opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('lode-file-recovery', 6);
      request.onupgradeneeded = (event) => {
        if (event.oldVersion < 1) {
          request.result.createObjectStore('versions', { keyPath: 'id' }).createIndex('vault', 'vault');
        }
        if (event.oldVersion < 3) {
          request.result.createObjectStore('backup-notes', { keyPath: ['vault', 'path'] }).createIndex('vault', 'vault');
          request.result.createObjectStore('vault-changes');
        }
        if (event.oldVersion < 2) request.transaction!.objectStore('versions').createIndex('note-kind-time', ['vault', 'path', 'kind', 'time']);
        if (event.oldVersion < 4) request.result.createObjectStore('plugin-files');
        if (event.oldVersion < 5) {
          const drafts = request.result.createObjectStore('draft-checkpoints', { keyPath: ['vault', 'path', 'session'] });
          drafts.createIndex('vault', 'vault');
          drafts.createIndex('note', ['vault', 'path']);
          if (event.oldVersion > 0) {
            const cursor = request.transaction!.objectStore('drafts').openCursor();
            cursor.onsuccess = () => {
              const entry = cursor.result;
              if (!entry) {
                request.result.deleteObjectStore('drafts');
                return;
              }
              drafts.put({ ...entry.value, session: 'legacy' });
              entry.continue();
            };
          }
        }
        if (event.oldVersion < 6) request.transaction!.objectStore('versions').createIndex('vault-time', ['vault', 'time']);
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => { db.close(); this.opening = undefined; };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch((error) => {
      this.opening = undefined;
      throw error;
    });
    return this.opening;
  }

  async write(vault: string, path: string, versions: RecoveryVersion[], update?: DraftUpdate) {
    const time = Date.now();
    const snapshots = await Promise.all(versions.map(async (version): Promise<RecoverySnapshot> => {
      const hash = await contentHash(version.text);
      return { ...version, id: JSON.stringify([vault, path, version.kind, hash]), vault, path, time };
    }));
    const db = await this.database();
    const transaction = db.transaction(['versions', 'draft-checkpoints'], 'readwrite', { durability: 'strict' });
    const done = committed(transaction);
    for (const snapshot of snapshots) transaction.objectStore('versions').put(snapshot);
    if (update) {
      const drafts = transaction.objectStore('draft-checkpoints');
      if (update.draft) drafts.put({ ...update.draft, vault, path, session: update.session });
      else drafts.delete([vault, path, update.session]);
    }
    await done;
  }

  async drafts(vault: string, path: string): Promise<RecoveryDraft[]> {
    const db = await this.database();
    return readResult(db.transaction('draft-checkpoints').objectStore('draft-checkpoints').index('note').getAll([vault, path]));
  }

  async vaultChanges(vault: string): Promise<VaultChangeHistory> {
    const db = await this.database();
    return (await readResult<VaultChangeHistory | undefined>(db.transaction('vault-changes').objectStore('vault-changes').get(vault))) ?? {};
  }

  async saveVaultChanges(vault: string, history: VaultChangeHistory) {
    const db = await this.database();
    const transaction = db.transaction('vault-changes', 'readwrite', { durability: 'strict' });
    const done = committed(transaction);
    const store = transaction.objectStore('vault-changes');
    if (history.last || history.undo?.length || history.redo?.length || history.pending) store.put(history, vault);
    else store.delete(vault);
    await done;
  }

  async appendPluginFiles(vault: string, changes: readonly PluginFileChange[], snapshot?: PluginFileSnapshot) {
    const db = await this.database();
    const transaction = db.transaction('plugin-files', 'readwrite', { durability: 'strict' });
    const done = committed(transaction);
    const store = transaction.objectStore('plugin-files');
    const journal: FileJournal = await readResult(store.get(vault)) ?? { cursor: 0, changes: [] };
    const next = [...changes];
    if (snapshot && journal.snapshot) {
      const covered = journal.covered ?? [];
      const observed = (path: string, operation: PluginFileChange['operation']) =>
        covered.some((change) => operation === 'delete' ? change.previousPath === path || (change.path === path && ['trash', 'delete'].includes(change.operation))
          : change.path === path && (change.operation === operation || (operation === 'create' && ['move', 'restore'].includes(change.operation))));
      for (const [path, entry] of snapshot) {
        const before = journal.snapshot.get(path);
        const operation = before ? 'modify' : 'create';
        if ((!before || before.stamp !== entry.stamp || before.kind !== entry.kind) && !observed(path, operation)) {
          next.push({ operation, path, kind: entry.kind, origin: 'disk' });
        }
      }
      for (const [path, entry] of journal.snapshot) if (!snapshot.has(path) && !observed(path, 'delete')) {
        next.push({ operation: 'delete', path, kind: entry.kind, origin: 'disk' });
      }
    }
    const recordedAt = Date.now();
    const committedChanges = next.map((change) => ({ ...change, cursor: ++journal.cursor, recordedAt }));
    journal.changes = [...journal.changes, ...committedChanges].slice(-1024);
    if (snapshot) {
      journal.snapshot = snapshot;
      journal.covered = [];
    } else {
      journal.covered = [...journal.covered ?? [], ...changes].slice(-1024);
    }
    store.put(journal, vault);
    await done;
    return committedChanges;
  }

  async recentNoteChanges(vault: string) {
    const db = await this.database();
    const journal: FileJournal | undefined = await readResult(db.transaction('plugin-files').objectStore('plugin-files').get(vault));
    return journal?.changes.filter(change => change.kind === 'note') ?? [];
  }

  async pluginFiles(vault: string, after?: number) {
    const db = await this.database();
    const journal: FileJournal = await readResult(db.transaction('plugin-files').objectStore('plugin-files').get(vault))
      ?? { changes: [], cursor: 0 };
    const reset = after !== undefined && (after > journal.cursor || after < (journal.changes[0]?.cursor ?? 1) - 1);
    const changes = after === undefined || reset ? [] : journal.changes.filter((entry) => entry.cursor > after).slice(0, 100);
    const cursor = changes.at(-1)?.cursor ?? journal.cursor;
    return { changes, cursor, more: cursor < journal.cursor, reset };
  }

  async recordBackupEdit(vault: string, path: string, bytes: number, changes: number, time: number) {
    const db = await this.database();
    const transaction = db.transaction('backup-notes', 'readwrite', { durability: 'strict' });
    const done = committed(transaction);
    const store = transaction.objectStore('backup-notes');
    const existing: BackupNote | undefined = await readResult(store.get([vault, path]));
    const note: BackupNote = { vault, path, bytes, since: existing?.since ?? time,
      changes: (existing?.changes ?? 0) + changes, lastHash: existing?.lastHash };
    store.put(note);
    await done;
    return { note, previousBytes: existing?.bytes };
  }

  async backupNotes(vault: string): Promise<BackupNote[]> {
    const db = await this.database();
    return readResult(db.transaction('backup-notes').objectStore('backup-notes').index('vault').getAll(vault));
  }

  async saveBackup(note: BackupNote, text: string, bytes: number, copies: number, time: number, cutoff: number) {
    const hash = await contentHash(text);
    const db = await this.database();
    const transaction = db.transaction(['backup-notes', 'versions'], 'readwrite', { durability: 'strict' });
    const done = committed(transaction);
    const notes = transaction.objectStore('backup-notes');
    const latest: BackupNote | undefined = await readResult(notes.get([note.vault, note.path]));
    if (latest && latest.since === note.since) {
      const versions = transaction.objectStore('versions');
      const hasCopy = latest.lastHash === hash &&
        await readResult(versions.index('note-kind-time').getKey(backupRange(note.vault, note.path, cutoff)));
      if (!hasCopy) {
        const version: AutomaticBackup = { id: crypto.randomUUID(), vault: note.vault, path: note.path, kind: 'backup', text, time };
        versions.put(version);
      }
      notes.put({ ...latest, bytes: latest.changes === note.changes ? bytes : latest.bytes,
        since: time, changes: Math.max(0, latest.changes - note.changes), lastHash: hash });
      trimBackups(versions, note.vault, note.path, copies);
    }
    await done;
  }

  async trimBackups(vault: string, path: string, copies: number) {
    const db = await this.database();
    const transaction = db.transaction(['versions', 'backup-notes'], 'readwrite');
    const done = committed(transaction);
    trimBackups(transaction.objectStore('versions'), vault, path, copies);
    if (!copies) {
      const notes = transaction.objectStore('backup-notes');
      const request = notes.get([vault, path]);
      request.onsuccess = () => {
        const note: BackupNote | undefined = request.result;
        if (note?.lastHash) notes.put({ ...note, lastHash: undefined });
      };
    }
    await done;
  }

  async moveBackups(vault: string, oldPath: string, path: string) {
    const db = await this.database();
    const transaction = db.transaction(['backup-notes', 'versions'], 'readwrite');
    const done = committed(transaction);
    const notes = transaction.objectStore('backup-notes');
    const versions = transaction.objectStore('versions');
    const cursor = versions.index('note-kind-time').openCursor(backupRange(vault, oldPath));
    cursor.onsuccess = () => {
      const entry = cursor.result;
      if (!entry) return;
      entry.update({ ...entry.value, path });
      entry.continue();
    };
    const note: BackupNote | undefined = await readResult(notes.get([vault, oldPath]));
    if (note) {
      notes.delete([vault, oldPath]);
      notes.put({ ...note, path });
    }
    await done;
  }

  async expireSnapshots(vault: string, cutoff: number) {
    if (cutoff === -Infinity) return;
    const db = await this.database();
    const transaction = db.transaction('versions', 'readwrite');
    const done = committed(transaction);
    const versions = transaction.objectStore('versions');
    const range = IDBKeyRange.bound([vault, -Infinity], [vault, cutoff], false, true);
    const request = versions.index('vault-time').openKeyCursor(range);
    request.onsuccess = () => {
      const entry = request.result;
      if (!entry) return;
      versions.delete(entry.primaryKey);
      entry.continue();
    };
    await done;
  }

  async list(vault: string, cutoff = -Infinity): Promise<RecoveryItem[]> {
    await this.expireSnapshots(vault, cutoff);
    const db = await this.database();
    const transaction = db.transaction(['versions', 'draft-checkpoints']);
    const [versions, drafts] = await Promise.all([
      readResult<(RecoverySnapshot | AutomaticBackup)[]>(transaction.objectStore('versions').index('vault').getAll(vault)),
      readResult<RecoveryDraft[]>(transaction.objectStore('draft-checkpoints').index('vault').getAll(vault)),
    ]);
    return [...versions, ...drafts.map((draft) => ({ ...draft, id: JSON.stringify([vault, draft.path, 'draft', draft.session]), kind: 'draft' as const }))]
      .sort((a, b) => b.time - a.time);
  }
}

async function contentHash(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function backupRange(vault: string, path: string, from = 0) {
  return IDBKeyRange.bound([vault, path, 'backup', from], [vault, path, 'backup', Infinity]);
}

function trimBackups(store: IDBObjectStore, vault: string, path: string, copies: number) {
  const request = store.index('note-kind-time').openKeyCursor(backupRange(vault, path), 'prev');
  let kept = 0;
  request.onsuccess = () => {
    const entry = request.result;
    if (!entry) return;
    if (kept++ >= copies) store.delete(entry.primaryKey);
    entry.continue();
  };
}

function committed(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

function readResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
