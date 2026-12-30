import { downloadBlob } from './browser-download';
import { t } from './i18n.svelte';
import { attachmentBase64, mobileSync, mobileSyncProjectName, setMobileAttachmentOffline, type MobileAttachmentList, type MobileDeviceExport, type MobileSyncAttachment, type MobileSyncProject, type SyncedBatch, type SyncedNoteChange } from './mobile-sync';
import { fileName, isMarkdown, isReservedFileName, noteTitle, parentPath, safeRelative } from './paths';
import { projectSettingsPath } from './project-settings';
import { DesktopVault, imageType, mediaMimeType, OutsideEdit, type StorageCapabilities, type TrashEntry, type VaultEntry } from './vault';

type SyncedNote = { item: string; path: string; state: 'synced' | 'queued' | 'conflict'; conflictSource?: string };
type Note = { text: string; operation: string };

const pathKey = (path: string) => path.normalize('NFC').toLowerCase();

export class MobileSyncVault extends DesktopVault {
  override readonly storageCapabilities: StorageCapabilities = {
    writeBases: false,
    recordAudio: false,
    fingerprintAttachments: false,
  };
  private notes = new Map<string, SyncedNote>();
  private attachments = new Map<string, MobileSyncAttachment>();
  private folders = new Set<string>();
  private opened = new Map<string, Note & { item: string; path: string }>();
  private attachmentRead?: { key: string; bytes: Promise<Uint8Array<ArrayBuffer>> };

  static rootFor(project: string) { return `lode-sync:${project}`; }

  constructor(readonly project: MobileSyncProject) {
    super(MobileSyncVault.rootFor(project.id), mobileSyncProjectName(project.id, project.name), true);
  }

  override async list(signal?: AbortSignal) {
    const project = this.project.id;
    const [notes, attachments, explicitFolders] = await Promise.all([
      mobileSync<SyncedNote[]>({ type: 'notes', project }),
      mobileSync<MobileAttachmentList>({ type: 'attachments', project }),
      mobileSync<string[]>({ type: 'folders', project }),
    ]);
    signal?.throwIfAborted();
    const liveNotes = notes.filter(({ state, path }) => path !== projectSettingsPath && state !== 'conflict' && safeRelative(path));
    const conflicts = new Set(notes.flatMap(({ conflictSource }) => conflictSource ? [conflictSource] : []));
    const liveFiles = attachments.files.filter(({ path }) => safeRelative(path));
    const folders = new Set(explicitFolders.filter((path) => safeRelative(path)));
    const files = [...liveNotes, ...liveFiles].sort((a, b) => a.item.localeCompare(b.item, 'en'));
    const counts = new Map<string, number>();
    for (const { path } of files) {
      const key = pathKey(path);
      counts.set(key, (counts.get(key) ?? 0) + 1);
      for (const parent of ancestors(path)) folders.add(parent);
    }
    for (const path of folders) for (const parent of ancestors(path)) folders.add(parent);
    this.folders = folders;
    const folderKeys = new Set([...folders].map(pathKey));
    // Reserve real paths before assigning display names; writes still use the stored item and path.
    const occupied = new Set([...folderKeys, ...counts.keys()]);
    const paths = new Map<string, string>();
    for (const file of files) {
      const key = pathKey(file.path);
      const path = counts.get(key) === 1 && !folderKeys.has(key) ? file.path : conflictName(file, occupied);
      paths.set(file.item, path);
    }
    this.notes = new Map(liveNotes.map((file) => [paths.get(file.item)!, file]));
    this.attachments = new Map(liveFiles.map((file) => [paths.get(file.item)!, file]));
    return {
      entries: [
        ...Array.from(this.notes, ([path, { item }]): VaultEntry => ({ path, kind: 'note', syncItem: item, syncConflict: conflicts.has(item) || undefined })),
        ...Array.from(this.attachments, ([path, { item, availableOffline }]): VaultEntry => ({
          path, kind: 'attachment', syncItem: item, availableOffline,
        })),
        ...Array.from(folders, (path): VaultEntry => ({ path, kind: 'folder' })),
      ],
      skippedFolders: 0, unreadableFolders: [],
    };
  }

  itemAt(path: string) {
    return this.notes.get(path)?.item;
  }

  private async projectSettingsNote() {
    const project = this.project.id;
    // Settings can change in a Sync round even when the workspace cannot refresh its file tree.
    const notes = await mobileSync<SyncedNote[]>({ type: 'notes', project });
    const settings = notes.filter(({ path, state }) => path === projectSettingsPath && state !== 'conflict');
    if (!settings.length) return;
    if (settings.length > 1) throw new Error(t('Lode Sync found more than one .lode file.'));
    const { item } = settings[0];
    const note = await mobileSync<(Note & { path: string }) | null>({ type: 'read', project, item, conflict: false });
    if (!note || note.path !== projectSettingsPath) throw new Error(t('The .lode file changed during sync.'));
    return { ...note, item };
  }

  override async readProjectSettings() {
    return (await this.projectSettingsNote())?.text;
  }

  override async writeProjectSettings(previous: string | undefined, text: string) {
    const project = this.project.id;
    const note = await this.projectSettingsNote();
    if (!note || note.text !== previous) throw new Error(t('Project settings changed during sync.'));
    const conflict = await mobileSync<boolean>({ type: 'save', project, item: note.item, operation: note.operation,
      path: projectSettingsPath, text, original: note.text });
    this.wrote();
    if (conflict) throw new Error(t('Project settings changed during sync. Your edit was saved as a recovery copy.'));
  }

  private async note(path: string) {
    const note = this.notes.get(path);
    if (!note) throw new Error('This note is no longer available at that path.');
    const result = await mobileSync<(Note & { path: string }) | null>({
      type: 'read', project: this.project.id, item: note.item, conflict: false,
    });
    if (!result || result.path !== note.path) throw new Error('This synced note moved or was deleted.');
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
    if (known && base.item !== known.item) throw new Error('This synced note moved or was deleted.');
    if (base.text !== previous) throw new OutsideEdit(base.text);
    beforeCommit?.();
    const conflict = await mobileSync<boolean>({ type: 'save', project: this.project.id, item: base.item, operation: base.operation, path: base.path, text, original: previous });
    this.opened.delete(path);
    this.wrote(conflict);
  }

  override async create(path: string, text: string, { createParents = true } = {}) {
    const parent = parentPath(path);
    if (!createParents && parent && !this.folders.has(parent)) throw new Error('The destination folder is no longer available.');
    const item = crypto.randomUUID();
    await mobileSync({ type: 'create_note', project: this.project.id, item, path, text });
    this.notes.set(path, { item, path, state: 'queued' });
    this.wrote();
    return { path, title: noteTitle(path) };
  }

  override async findFolderNote(name: string, folder = '') {
    const path = folder ? `${folder}/${name}` : name;
    const key = pathKey(path);
    return [...this.notes.keys()].find((note) => pathKey(note) === key);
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

  override listTrash() {
    return mobileSync<TrashEntry[]>({ type: 'conflict_trash', project: this.project.id });
  }

  override async restoreTrash(stored: string, path: string) {
    const item = stored.split('/')[1];
    await mobileSync({ type: 'restore_conflict_trash', project: this.project.id, item, path });
    this.notes.set(path, { item, path, state: 'queued' });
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

  exportDeviceNotes() {
    return mobileSync<MobileDeviceExport | null>({ type: 'export_project', project: this.project.id, name: this.name });
  }

  async changeNotes(title: string, changes: SyncedNoteChange[]) {
    const inputs = changes.map((change) => {
      const note = this.notes.get(change.path);
      if (!note) throw new Error('A selected note moved or was deleted. Refresh the project.');
      return { ...change, item: note.item, path: note.path,
        destination: change.destination === change.path ? note.path : change.destination };
    });
    const result = await mobileSync<SyncedBatch>({ type: 'batch_notes', project: this.project.id, title, changes: inputs });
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

  async setAttachmentOffline(path: string, keep: boolean) {
    await setMobileAttachmentOffline(this.project.id, this.file(path), keep);
    this.attachmentRead = undefined;
  }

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
    const offline = !navigator.onLine;
    const key = `${item}:${revision}:${offline}`;
    if (this.attachmentRead?.key !== key) {
      const bytes = mobileSync<{ base64: string }>({ type: 'download_attachment', project: this.project.id, item, revision, offline })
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
    downloadBlob(new Blob([bytes]), fileName(path));
    return undefined;
  }
}

function* ancestors(path: string) {
  for (let folder = parentPath(path); folder; folder = parentPath(folder)) yield folder;
}

function conflictName(file: SyncedNote | MobileSyncAttachment, occupied: Set<string>) {
  const name = fileName(file.path);
  const dot = name.lastIndexOf('.');
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : '';
  const folder = file.path.slice(0, file.path.length - name.length);
  for (let attempt = 1; ; attempt++) {
    const suffix = ` (sync conflict ${file.item.slice(0, 8)}${attempt === 1 ? '' : `-${attempt}`})${extension}`;
    const available = Math.max(0, Math.min(255, 4000 - folder.length) - suffix.length);
    let prefix = stem.slice(0, available).replace(/[\uD800-\uDBFF]$/u, '').trimEnd();
    // Avoid a leading dot or a Windows device name after shortening a long filename.
    if (!prefix || isReservedFileName(prefix + suffix)) prefix = 'Copy';
    const path = folder + prefix + suffix;
    const key = pathKey(path);
    if (!occupied.has(key)) {
      occupied.add(key);
      return path;
    }
  }
}
