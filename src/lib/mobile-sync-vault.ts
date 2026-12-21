import { attachmentBase64, mobileSync, mobileSyncProjectName, type MobileSyncProject, type SyncedBatch, type SyncedNoteChange } from './mobile-sync';
import { fileName, isMarkdown, noteTitle, parentPath, safeRelative } from './paths';
import { DesktopVault, imageType, mediaMimeType, OutsideEdit, type StorageCapabilities, type VaultEntry } from './vault';

type SyncedNote = { item: string; path: string; state: 'synced' | 'queued' | 'conflict' };
type Note = { text: string; operation: string };
type SyncedFile = { item: string; path: string; revision: string; bytes: number; pending?: boolean };

export class MobileSyncVault extends DesktopVault {
  override readonly storageCapabilities: StorageCapabilities = {
    writeBases: false,
    recordAudio: false,
    fingerprintAttachments: false,
  };
  private notes = new Map<string, SyncedNote>();
  private attachments = new Map<string, SyncedFile>();
  private folders = new Set<string>();
  private opened = new Map<string, Note & { item: string }>();
  private attachmentRead?: { key: string; bytes: Promise<Uint8Array<ArrayBuffer>> };

  static rootFor(project: string) { return `lode-sync:${project}`; }

  constructor(readonly project: MobileSyncProject) {
    super(MobileSyncVault.rootFor(project.id), mobileSyncProjectName(project.id, project.name), true);
  }

  override async list(signal?: AbortSignal) {
    const project = this.project.id;
    const [notes, attachments, explicitFolders] = await Promise.all([
      mobileSync<SyncedNote[]>({ type: 'notes', project }),
      mobileSync<{ files: SyncedFile[] }>({ type: 'attachments', project }),
      mobileSync<string[]>({ type: 'folders', project }),
    ]);
    signal?.throwIfAborted();
    // Divergent same-path items can be inspected by ID in Sync settings.
    this.notes = this.uniquePaths(notes.filter(({ state }) => state !== 'conflict'));
    this.attachments = this.uniquePaths(attachments.files);
    const entries: VaultEntry[] = [
      ...Array.from(this.notes.keys(), (path): VaultEntry => ({ path, kind: 'note' })),
      ...Array.from(this.attachments.keys(), (path): VaultEntry => ({ path, kind: 'attachment' })),
    ];
    const files = new Set(entries.map(({ path }) => path));
    const folders = new Set(explicitFolders.filter((path) => safeRelative(path)));
    for (const path of explicitFolders) for (const parent of ancestors(path)) folders.add(parent);
    for (const { path } of entries) for (let folder = parentPath(path); folder; folder = parentPath(folder)) folders.add(folder);
    this.folders = new Set([...folders].filter((path) => !files.has(path) && ![...ancestors(path)].some((parent) => files.has(parent))));
    return {
      entries: [...entries.filter(({ path }) => ![...ancestors(path)].some((folder) => files.has(folder))),
        ...Array.from(this.folders, (path): VaultEntry => ({ path, kind: 'folder' }))],
      skippedFolders: 0, unreadableFolders: [],
    };
  }

  private uniquePaths<T extends { path: string }>(files: T[]) {
    const counts = new Map<string, number>();
    const key = (path: string) => path.normalize('NFC').toLowerCase();
    for (const { path } of files) counts.set(key(path), (counts.get(key(path)) ?? 0) + 1);
    return new Map(files.filter(({ path }) => safeRelative(path) && counts.get(key(path)) === 1).map((file) => [file.path, file]));
  }

  private async note(path: string) {
    const note = this.notes.get(path);
    if (!note) throw new Error('This note is no longer available at that path.');
    const result = await mobileSync<(Note & { path: string }) | null>({
      type: 'read', project: this.project.id, item: note.item, conflict: false,
    });
    if (!result || result.path !== path) throw new Error('This synced note moved or was deleted.');
    return { ...result, item: note.item };
  }

  override async readNote(path: string) {
    return (await this.note(path)).text;
  }

  override async readEditableNote(path: string) {
    const note = await this.note(path);
    this.opened.set(path, note);
    return note.text;
  }

  override async readNoteWithin(path: string, maxBytes: number, signal: AbortSignal) {
    signal.throwIfAborted();
    const { text } = await this.note(path);
    if (!signal.aborted && new TextEncoder().encode(text).byteLength <= maxBytes) return text;
  }

  override async noteStamp(path: string) {
    const note = this.notes.has(path) ? await this.note(path) : undefined;
    if (note) return { key: note.operation, size: new TextEncoder().encode(note.text).byteLength, modifiedAt: 0, createdAt: undefined };
  }

  override async save(path: string, previous: string, text: string, beforeCommit?: () => void) {
    const known = this.opened.get(path);
    const base = known?.text === previous ? known : await this.note(path);
    if (base.text !== previous) throw new OutsideEdit(base.text);
    beforeCommit?.();
    await mobileSync({ type: 'save', project: this.project.id, item: base.item, operation: base.operation, path, text, original: previous });
    this.opened.delete(path);
    this.wrote();
  }

  override async create(path: string, text: string) {
    const item = crypto.randomUUID();
    await mobileSync({ type: 'create_note', project: this.project.id, item, path, text });
    this.notes.set(path, { item, path, state: 'queued' });
    this.wrote();
    return { path, title: noteTitle(path) };
  }

  override async findFolderNote(name: string, folder = '') {
    const path = folder ? `${folder}/${name}` : name;
    return [...this.notes.keys()].find((note) => note.normalize('NFC').toLowerCase() === path.normalize('NFC').toLowerCase());
  }

  override async prepareProjectFolder(folder: string, check?: () => void) {
    if (folder && !safeRelative(folder)) throw new Error('Choose a folder inside this project.');
    check?.();
    return folder;
  }

  override async changeFileExists(path: string) {
    return this.notes.has(path) || this.attachments.has(path);
  }

  override async readChangeText(path: string) { return this.readNote(path); }
  override async saveChangeText(path: string, expected: string, markdown: string) { await this.save(path, expected, markdown); }

  override async moveNote(path: string, destination: string, previous: string) {
    const { text, item, operation } = await this.note(path);
    if (text !== previous) throw new OutsideEdit(text);
    await mobileSync({ type: 'rename_note', project: this.project.id, item, operation, path: destination });
    this.notes.delete(path);
    this.notes.set(destination, { item, path: destination, state: 'queued' });
    this.opened.delete(path);
    this.wrote();
  }

  override async trashNote(path: string, previous: string) {
    const { text, item, operation } = await this.note(path);
    if (text !== previous) throw new OutsideEdit(text);
    await mobileSync({ type: 'delete_note', project: this.project.id, item, operation });
    this.notes.delete(path);
    this.opened.delete(path);
    this.wrote();
  }

  override async relocationExists(path: string, kind: VaultEntry['kind']) {
    if (kind === 'folder') return this.folders.has(path);
    return kind === 'note' ? this.notes.has(path) : this.attachments.has(path);
  }

  private async changeFolder(from: string | null, to: string | null) {
    await mobileSync({ type: 'change_folder', project: this.project.id, from, to });
    if (from) this.folders.delete(from);
    if (to) this.folders.add(to);
    this.wrote();
  }

  override createFolder(path: string) { return this.changeFolder(null, path); }
  override renameFolder(path: string, destination: string) { return this.changeFolder(path, destination); }
  override removeEmptyFolder(path: string) { return this.changeFolder(path, null); }

  exportProject() {
    return mobileSync<string | null>({ type: 'export_project', project: this.project.id, name: this.name });
  }

  async changeNotes(title: string, changes: SyncedNoteChange[]) {
    const result = await mobileSync<SyncedBatch>({ type: 'batch_notes', project: this.project.id, title, changes });
    this.opened.clear();
    this.wrote();
    return result;
  }

  async undoChange(redo: boolean) {
    const result = await mobileSync<SyncedBatch | null>({ type: 'undo_batch', project: this.project.id, redo });
    if (result) {
      this.opened.clear();
      this.wrote();
    }
    return result;
  }

  override async importAttachment(folder: string, name: string, contents: Blob, check?: () => void) {
    const base64 = await attachmentBase64(contents);
    check?.();
    const path = await mobileSync<string>({ type: 'queue_attachment', project: this.project.id, folder, name, base64, exactFolder: true });
    this.wrote();
    return path;
  }

  private file(path: string) {
    const attachment = this.attachments.get(path);
    if (!attachment) throw new Error('This attachment is waiting to sync.');
    return attachment;
  }

  override async attachmentSize(path: string) { return this.file(path).bytes; }

  override async moveAttachment(path: string, destination: string) {
    const file = this.file(path);
    if (file.pending) throw new Error('Wait for the queued rename to sync first.');
    await mobileSync({ type: 'edit_attachment', project: this.project.id, item: file.item, revision: file.revision, path: destination });
    this.attachments.delete(path);
    this.attachments.set(destination, { ...file, path: destination, pending: true });
    this.wrote();
  }

  override async trashSyncedAttachment(path: string) {
    const file = this.file(path);
    await mobileSync({ type: 'edit_attachment', project: this.project.id, item: file.item, revision: file.revision, path: null });
    this.attachments.delete(path);
    this.wrote();
  }

  override async fileStamp(path: string) {
    if (isMarkdown(path)) {
      const note = await this.noteStamp(path);
      if (!note) throw new Error('This note is no longer available.');
      return { path, stamp: note.key, size: note.size };
    }
    const file = this.file(path);
    return { path, stamp: file.revision, size: file.bytes };
  }

  override async readAttachmentWithin(path: string, maxBytes: number, signal?: AbortSignal) {
    signal?.throwIfAborted();
    const { item, revision, bytes } = this.file(path);
    if (bytes > maxBytes) throw new Error('This attachment exceeds the preview limit.');
    const key = `${item}:${revision}`;
    if (this.attachmentRead?.key !== key) {
      const bytes = mobileSync<{ base64: string }>({ type: 'download_attachment', project: this.project.id, item, revision })
        .then((content) => Uint8Array.from(atob(content.base64), (char) => char.charCodeAt(0)))
        .catch((error) => {
          if (this.attachmentRead?.key === key) this.attachmentRead = undefined;
          throw error;
        });
      this.attachmentRead = { key, bytes };
    }
    const downloaded = await this.attachmentRead.bytes;
    signal?.throwIfAborted();
    return downloaded.slice();
  }

  override async readImage(path: string) {
    const type = imageType(path);
    if (type) return new Blob([await this.readAttachmentWithin(path, 25 * 1024 * 1024)], { type });
  }

  override async media(path: string) {
    const type = mediaMimeType(path);
    if (!type) throw new Error('This file type cannot be played in Lode.');
    return URL.createObjectURL(new Blob([await this.readAttachmentWithin(path, 25 * 1024 * 1024)], { type }));
  }

  override async exportAttachment(path: string) {
    const bytes = await this.readAttachmentWithin(path, 25 * 1024 * 1024);
    const url = URL.createObjectURL(new Blob([bytes]));
    const link = document.createElement('a');
    link.download = fileName(path);
    link.href = url;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    return undefined;
  }
}

function* ancestors(path: string) {
  for (let folder = parentPath(path); folder; folder = parentPath(folder)) yield folder;
}
