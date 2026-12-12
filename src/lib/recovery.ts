import type { VaultChangeHistory } from './vault-change';

export interface RecoveryDraft {
  vault: string;
  path: string;
  base: string;
  text: string;
  time: number;
}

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
      const request = indexedDB.open('lode-file-recovery', 3);
      request.onupgradeneeded = (event) => {
        if (event.oldVersion < 1) {
          request.result.createObjectStore('versions', { keyPath: 'id' }).createIndex('vault', 'vault');
          request.result.createObjectStore('drafts', { keyPath: ['vault', 'path'] }).createIndex('vault', 'vault');
        }
        request.result.createObjectStore('backup-notes', { keyPath: ['vault', 'path'] }).createIndex('vault', 'vault');
        if (event.oldVersion < 2) request.transaction!.objectStore('versions').createIndex('note-kind-time', ['vault', 'path', 'kind', 'time']);
        request.result.createObjectStore('vault-changes');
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

  async write(vault: string, path: string, versions: RecoveryVersion[], draft?: RecoveryDraft | null) {
    const time = Date.now();
    const snapshots = await Promise.all(versions.map(async (version): Promise<RecoverySnapshot> => {
      const hash = await contentHash(version.text);
      return { ...version, id: JSON.stringify([vault, path, version.kind, hash]), vault, path, time };
    }));
    const db = await this.database();
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(['versions', 'drafts'], 'readwrite', { durability: 'strict' });
      transaction.oncomplete = () => resolve();
      transaction.onabort = () => reject(transaction.error);
      for (const snapshot of snapshots) transaction.objectStore('versions').put(snapshot);
      if (draft) transaction.objectStore('drafts').put(draft);
      else if (draft === null) transaction.objectStore('drafts').delete([vault, path]);
    });
  }

  async draft(vault: string, path: string): Promise<RecoveryDraft | undefined> {
    const db = await this.database();
    return readResult(db.transaction('drafts').objectStore('drafts').get([vault, path]));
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
    if (history.last || history.pending) store.put(history, vault);
    else store.delete(vault);
    await done;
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

  async saveBackup(note: BackupNote, text: string, bytes: number, copies: number, time: number) {
    const hash = await contentHash(text);
    const db = await this.database();
    const transaction = db.transaction(['backup-notes', 'versions'], 'readwrite', { durability: 'strict' });
    const done = committed(transaction);
    const notes = transaction.objectStore('backup-notes');
    const latest: BackupNote | undefined = await readResult(notes.get([note.vault, note.path]));
    if (latest && latest.since === note.since) {
      const versions = transaction.objectStore('versions');
      if (latest.lastHash !== hash) {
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

  async list(vault: string): Promise<RecoveryItem[]> {
    const db = await this.database();
    const transaction = db.transaction(['versions', 'drafts']);
    const [versions, drafts] = await Promise.all([
      readResult<(RecoverySnapshot | AutomaticBackup)[]>(transaction.objectStore('versions').index('vault').getAll(vault)),
      readResult<RecoveryDraft[]>(transaction.objectStore('drafts').index('vault').getAll(vault)),
    ]);
    return [...versions, ...drafts.map((draft) => ({ ...draft, id: JSON.stringify([vault, draft.path, 'draft']), kind: 'draft' as const }))]
      .sort((a, b) => b.time - a.time);
  }
}

async function contentHash(text: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function backupRange(vault: string, path: string) {
  return IDBKeyRange.bound([vault, path, 'backup', 0], [vault, path, 'backup', Number.MAX_SAFE_INTEGER]);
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
