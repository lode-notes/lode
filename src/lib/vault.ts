import { join } from '@tauri-apps/api/path';
import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { open as dialogOpen, save as dialogSave } from '@tauri-apps/plugin-dialog';
import { copyFile, exists, lstat, mkdir, open, readDir, readFile, remove, rename, SeekMode, stat } from '@tauri-apps/plugin-fs';
import type { NoteInfo, PluginProjectFile } from '@lode/plugin-sdk';
import ignore from 'ignore';
import { mediaKind } from './attachments';
import { fileName, isBase, isCanvas, isMarkdown, noteTitle, parentPath, projectFileDestination, requirePortableProjectPath, safeRelative } from './paths';
import { checksumFile, fingerprintFile } from './file-fingerprint';
import type { FolderArchiveEntry, VaultRelocation } from './vault-change';
import { mobileApp, saveMobileExport } from './mobile';
import { t } from './i18n.svelte';

export type VaultEntry = { path: string; kind: 'folder' | 'note' | 'attachment'; modifiedAt?: number; createdAt?: number; syncItem?: string; syncConflict?: boolean; availableOffline?: boolean };
export type TrashEntry = { stored: string; name: string; original?: string; folder?: boolean };
export type StorageCapabilities = Readonly<{
  writeBases: boolean;
  recordAudio: boolean;
  fingerprintAttachments: boolean;
}>;

const markdownDecoder = new TextDecoder('utf-8', { ignoreBOM: true, fatal: true });
const noteReadRetryDelay = 750;
const saveTemporary = /^lode-save-[\da-f-]{36}\.tmp$/i;
const linuxMediaLimit = 32 * 1024 * 1024;
export const trashFolder = 'Lode Trash';
export const projectIgnorePath = 'lode.ignore';
const trashMarker = 'lode-trash-marker.v1';
const trashId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/u;
const trashOrigin = (id: string) => `${trashFolder}/${id}.json`;
const waitForNoteReadRetry = () => new Promise<void>((resolve) => setTimeout(resolve, noteReadRetryDelay));
let syncAvailable: Promise<boolean> | undefined;

export function visibleVaultPath(path: string) {
  return path !== projectIgnorePath && safeRelative(path) && path.split('/').every((name) => !name.startsWith('.') && !saveTemporary.test(name));
}

export async function writeBytes(file: Awaited<ReturnType<typeof open>>, bytes: Uint8Array) {
  let offset = 0;
  while (offset < bytes.length) {
    const count = await file.write(bytes.subarray(offset));
    if (count === 0) throw new Error('The file could not be written.');
    offset += count;
  }
}

const pluginAttachmentVersion = (info: Awaited<ReturnType<typeof lstat>>) =>
  [info.size, info.mtime?.getTime(), info.birthtime?.getTime(), info.ino].join(':');

export class OutsideEdit extends Error {
  constructor(readonly text: string) {
    super('This note also changed outside Lode.');
  }
}

export class NoteUnavailable extends Error {}

type ProjectIgnore = (path: string, kind: VaultEntry['kind']) => boolean;

export class DesktopVault {
  readonly name: string;
  readonly storageCapabilities: StorageCapabilities = {
    writeBases: true,
    recordAudio: true,
    fingerprintAttachments: true,
  };
  private readonly writes = new EventTarget();
  private ignorePaths?: ProjectIgnore;

  get projectIgnore() { return this.ignorePaths; }

  onLocalWrite(listener: (syncConflict: boolean) => void) {
    const receive = (event: Event) => listener((event as CustomEvent<boolean>).detail);
    this.writes.addEventListener('write', receive);
    return () => this.writes.removeEventListener('write', receive);
  }

  protected wrote(syncConflict = false) { this.writes.dispatchEvent(new CustomEvent('write', { detail: syncConflict })); }

  constructor(readonly root: string, name?: string, readonly synced = false) {
    this.name = name ?? root.split(/[\\/]/).filter(Boolean).at(-1) ?? root;
  }

  static async pick(defaultPath?: string, title = t('Open project')) {
    const root = await dialogOpen({ directory: true, recursive: true, title, defaultPath });
    return root ? new DesktopVault(root) : null;
  }

  private absolute(path: string) {
    if (this.synced) throw new Error(t('This action requires a local project folder.'));
    if (!safeRelative(path)) throw new Error(t('This path is outside the project.'));
    return join(this.root, ...path.split('/'));
  }

  private async readProjectIgnore(signal?: AbortSignal): Promise<ProjectIgnore | undefined> {
    try {
      const bytes = await this.readAttachmentWithin(projectIgnorePath, 64 * 1024, signal);
      const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      if (!text.trim()) return;
      const rules = ignore({ ignorecase: false }).add(text);
      return (path, kind) => rules.ignores(kind === 'folder' ? `${path}/` : path);
    } catch {
      // No usable rules file. A project can still be opened and edited.
      signal?.throwIfAborted();
    }
  }

  private async listChildren(folder: string, ignored?: ProjectIgnore) {
    const children = await readDir(await this.directory(folder));
    const entries: VaultEntry[] = [];
    for (const entry of children) {
      const path = folder ? `${folder}/${entry.name}` : entry.name;
      if (entry.isSymlink || !visibleVaultPath(path)) continue;
      if (entry.isDirectory) {
        if (ignored?.(path, 'folder')) continue;
        if (path === trashFolder && await this.hasTrashMarker(await this.absolute(path))) continue;
        entries.push({ path, kind: 'folder' });
      } else if (entry.isFile) {
        const kind = isMarkdown(path) ? 'note' : 'attachment';
        if (!ignored?.(path, kind)) entries.push({ path, kind });
      }
    }
    return entries;
  }

  private async listFolders(pending: string[], signal?: AbortSignal, checkPaths = false, ignored?: ProjectIgnore) {
    const entries: VaultEntry[] = [];
    const unreadableFolders: string[] = [];
    for (let offset = 0; offset < pending.length;) {
      signal?.throwIfAborted();
      const batch = pending.slice(offset, offset + 8);
      offset += batch.length;
      const children = await Promise.all(batch.map(async (folder) => {
        try {
          if (checkPaths) await this.checkRegularFolders(folder, signal);
          return await this.listChildren(folder, ignored);
        } catch (error) {
          if (!folder) throw error;
          unreadableFolders.push(folder);
          return [];
        }
      }));
      signal?.throwIfAborted();
      for (const group of children) for (const entry of group) {
        entries.push(entry);
        if (entry.kind === 'folder') pending.push(entry.path);
      }
    }
    return { entries, skippedFolders: unreadableFolders.length, unreadableFolders };
  }

  async list(signal?: AbortSignal, { includeIgnored = false } = {}) {
    if (includeIgnored) return this.listFolders([''], signal);
    const ignored = await this.readProjectIgnore(signal);
    const listing = await this.listFolders([''], signal, false, ignored);
    this.ignorePaths = ignored;
    return listing;
  }

  async listForProjectSearch(signal: AbortSignal, shallow = false) {
    signal.throwIfAborted();
    const info = await lstat(this.root);
    if (!info.isDirectory || info.isSymlink) throw new Error(t('Use a regular project folder.'));
    const ignored = await this.readProjectIgnore(signal);
    if (shallow) return { entries: await this.listChildren('', ignored), skippedFolders: 0 };
    return this.listFolders([''], signal, true, ignored);
  }

  async listChanged(previous: readonly VaultEntry[], paths: ReadonlySet<string>, signal: AbortSignal) {
    const ignored = this.projectIgnore;
    const entries = new Map(previous.map((entry) => [entry.path, entry]));
    const childrenByFolder = new Map<string, VaultEntry[]>();
    for (const entry of previous) {
      const folder = parentPath(entry.path);
      const children = childrenByFolder.get(folder);
      if (children) children.push(entry);
      else childrenByFolder.set(folder, [entry]);
    }
    const folders = new Set<string>();
    for (const path of paths) {
      const markerChanged = path === `${trashFolder}/${trashMarker}`;
      if (!markerChanged && path.startsWith(`${trashFolder}/`) && !entries.has(trashFolder)) continue;
      let folder = markerChanged ? '' : parentPath(path);
      if (folder && ignored?.(folder, 'folder')) continue;
      while (folder && entries.get(folder)?.kind !== 'folder') folder = parentPath(folder);
      folders.add(folder);
      if (entries.get(path)?.kind === 'folder') folders.add(path);
    }

    const validated = new Set(['']);
    const validate = async (folder: string): Promise<void> => {
      if (validated.has(folder)) return;
      await validate(parentPath(folder));
      signal.throwIfAborted();
      const info = await lstat(await this.absolute(folder));
      if (!info.isDirectory || info.isSymlink) throw new Error('A project folder changed during the scan.');
      validated.add(folder);
    };
    const addedFolders: string[] = [];
    for (const folder of [...folders].sort((a, b) => a.length - b.length)) {
      signal.throwIfAborted();
      if (folder && entries.get(folder)?.kind !== 'folder') continue;
      await validate(folder);
      const children = await this.listChildren(folder, ignored);
      const kinds = new Map(children.map(({ path, kind }) => [path, kind]));
      const removed = (childrenByFolder.get(folder) ?? []).filter(({ path, kind }) => kinds.get(path) !== kind);
      for (const { path, kind } of removed) {
        entries.delete(path);
        if (kind === 'folder') for (const child of childrenByFolder.get(path) ?? []) removed.push(child);
      }
      for (const entry of children) {
        if (entries.has(entry.path)) continue;
        entries.set(entry.path, entry);
        if (entry.kind === 'folder') addedFolders.push(entry.path);
      }
    }
    const added = await this.listFolders(addedFolders, signal, false, ignored);
    for (const entry of added.entries) entries.set(entry.path, entry);
    return { ...added, entries: [...entries.values()] };
  }

  async readNote(path: string) {
    if (!isMarkdown(path)) throw new Error('Select a Markdown note.');
    return markdownDecoder.decode(await readFile(await this.absolute(path)));
  }

  async noteDirectory(path: string) {
    if (!safeRelative(path)) throw new Error(t('This path is outside the project.'));
    let folder = '';
    let entries = await readDir(await this.directory(folder));
    for (const name of path.split('/').slice(0, -1)) {
      const entry = entries.find((entry) => entry.name === name);
      if (!entry) return;
      folder = folder ? `${folder}/${name}` : name;
      if (!entry.isDirectory || entry.isSymlink) throw new Error(`“${folder}” is no longer a regular project folder.`);
      entries = await readDir(await this.directory(folder));
    }
    return { folder, entries };
  }

  async noteMissing(path: string) {
    // A successful directory listing can confirm absence even when a read error cannot.
    const directory = await this.noteDirectory(path);
    return !directory?.entries.some(({ name }) => name === fileName(path));
  }

  async recheckMissingNote(path: string) {
    await waitForNoteReadRetry();
    return this.noteMissing(path);
  }

  async readOutsideVersion(path: string) {
    try { return await this.readNote(path); }
    catch (error) {
      if (this.synced) throw error;
      const missing = await this.noteMissing(path).catch(() => false);
      await waitForNoteReadRetry();
      try { return await this.readNote(path); }
      catch (retryError) {
        if (missing && await this.noteMissing(path).catch(() => false)) return null;
        throw new NoteUnavailable(retryError instanceof Error ? retryError.message : String(retryError));
      }
    }
  }

  readEditableNote(path: string) { return this.readNote(path); }

  async findFolderNote(name: string, folder = '') {
    const siblings = await readDir(await this.directory(folder));
    const entry = siblings.find((file) => file.name === name)
      ?? siblings.find((file) => file.name.normalize('NFC').toLowerCase() === name.normalize('NFC').toLowerCase());
    if (!entry) return;
    if (!entry.isFile || entry.isSymlink) throw new Error(`“${name}” is already in use in ${folder || 'the project root'}.`);
    return folder ? `${folder}/${entry.name}` : entry.name;
  }

  async readNoteWithin(path: string, maxBytes: number, signal: AbortSignal) {
    if (!isMarkdown(path) || signal.aborted) return;
    const absolute = await this.absolute(path);
    if (signal.aborted) return;
    const file = await open(absolute, { read: true });
    try {
      const { isFile, size } = await file.stat();
      if (!isFile || size > maxBytes || signal.aborted) return;

      // Allow one extra byte to distinguish EOF at the limit from a growing file.
      let bytes = new Uint8Array(size + 1);
      let length = 0;
      while (!signal.aborted) {
        const count = await file.read(bytes.subarray(length, length + 512 * 1024));
        if (signal.aborted) return;
        if (!count) return markdownDecoder.decode(bytes.subarray(0, length));
        length += count;
        if (length > maxBytes) return;
        if (length === bytes.length) {
          const expanded = new Uint8Array(maxBytes + 1);
          expanded.set(bytes);
          bytes = expanded;
        }
      }
    } finally { await file.close(); }
  }

  checkPluginNotePath(path: string, allowMissing: boolean, active: () => boolean) {
    return this.checkPluginPath(path, 'note', allowMissing ? 'parents' : 'exists', active);
  }

  async checkPluginPath(path: string, kind: VaultEntry['kind'], mode: 'exists' | 'new' | 'parents', active: () => boolean) {
    const parts = path.split('/');
    if (path === projectIgnorePath || !safeRelative(path) || (kind === 'note' && !isMarkdown(path)) || (kind === 'attachment' && isMarkdown(path))
      || saveTemporary.test(fileName(path)) || parts[0].toLowerCase() === trashFolder.toLowerCase()
      || parts.some((part) => /^\.|[ .]$|[<>"|?*\x00-\x1f]|^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])(?:\.|$)/i.test(part))) {
      throw new Error('Use a regular project-relative path of the requested kind.');
    }
    let directory = '';
    for (const [index, part] of parts.entries()) {
      if (!active()) throw new Error('Project access is no longer active.');
      const entries = await readDir(await this.directory(directory));
      const entry = entries.find(({ name }) => name === part);
      const final = index === parts.length - 1;
      const comparable = (name: string) => name.normalize('NFC').toLowerCase();
      if (!entry && (mode === 'parents' || (mode === 'new' && final))
        && !entries.some(({ name }) => comparable(name) === comparable(part))) return;
      if (!entry || entry.isSymlink || (final && mode === 'new') || (final && kind !== 'folder' ? !entry.isFile : !entry.isDirectory)) {
        throw new Error('The plugin cannot use that path. Check the spelling and avoid symbolic links.');
      }
      directory = directory ? `${directory}/${part}` : part;
    }
  }

  async pluginFileInfo(path: string, kind: VaultEntry['kind'], active: () => boolean) {
    await this.checkPluginPath(path, kind, 'exists', active);
    const info = await lstat(await this.absolute(path));
    if (info.isSymlink || (kind === 'folder' ? !info.isDirectory : !info.isFile)) throw new Error('The project path changed.');
    return { path, kind, size: info.size, modifiedAt: info.mtime?.getTime(), createdAt: info.birthtime?.getTime() };
  }

  async pluginFileSnapshot(signal: AbortSignal) {
    const { entries, skippedFolders } = await this.list(signal);
    if (skippedFolders) throw new Error('Some project folders could not be scanned.');
    const snapshot = new Map<string, { kind: VaultEntry['kind']; stamp: string }>();
    for (let offset = 0; offset < entries.length; offset += 32) {
      signal.throwIfAborted();
      const batch = await Promise.all(entries.slice(offset, offset + 32).map(async ({ path, kind }) => {
        const info = await lstat(await this.absolute(path));
        if (info.isSymlink || (kind === 'folder' ? !info.isDirectory : !info.isFile)) throw new Error('The project changed during a scan.');
        return [path, { kind, stamp: kind === 'folder' ? '' : pluginAttachmentVersion(info) }] as const;
      }));
      for (const [path, entry] of batch) snapshot.set(path, entry);
    }
    signal.throwIfAborted();
    return snapshot;
  }

  async readPluginAttachmentChunk(path: string, offset: number, length: number, version: string | null, active: () => boolean) {
    await this.checkPluginPath(path, 'attachment', 'exists', active);
    const file = await this.openAttachmentReadOnly(path);
    try {
      const info = await file.stat();
      const current = pluginAttachmentVersion(info);
      if (!info.isFile || (version !== null && version !== current) || offset > info.size) throw new Error('The attachment changed or the offset is invalid.');
      if (offset) await file.seek(offset, SeekMode.Start);
      const bytes = new Uint8Array(Math.min(length, info.size - offset));
      let read = 0;
      while (read < bytes.length) {
        if (!active()) throw new Error('Project access is no longer active.');
        const count = await file.read(bytes.subarray(read));
        if (!count) break;
        read += count;
      }
      if (read !== bytes.length || current !== pluginAttachmentVersion(await file.stat())) throw new Error('The attachment changed while reading.');
      return { bytes, size: info.size, version: current, nextOffset: offset + read < info.size ? offset + read : null };
    } finally { await file.close(); }
  }

  async stagePluginAttachment(path: string, expectedVersion: string | null, active: () => boolean) {
    const check = async () => {
      await this.checkPluginPath(path, 'attachment', expectedVersion === null ? 'new' : 'exists', active);
      if (expectedVersion !== null && pluginAttachmentVersion((await this.regularFile(path)).info) !== expectedVersion) {
        throw new Error('The attachment changed. Read its current version before writing.');
      }
      if (!active()) throw new Error('Project access is no longer active.');
    };
    await check();
    const folder = parentPath(path);
    const temporary = await this.absolute(`${folder ? `${folder}/` : ''}lode-save-${crypto.randomUUID()}.tmp`);
    const destination = await this.absolute(path);
    if (!active()) throw new Error('Project access is no longer active.');
    let file: Awaited<ReturnType<typeof open>> | undefined = await open(temporary, { write: true, createNew: true });
    const close = async () => {
      const handle = file;
      file = undefined;
      await handle?.close();
    };
    return {
      path, replacing: expectedVersion !== null,
      write: async (bytes: Uint8Array) => {
        if (!file || !active()) throw new Error('No active attachment write.');
        await writeBytes(file, bytes);
      },
      finish: async () => {
        await close();
        await check();
        if (expectedVersion !== null) await rename(temporary, destination);
        else await this.renameToNewPath(temporary, destination, () => {
          if (!active()) throw new Error('Project access is no longer active.');
        });
        this.wrote();
      },
      cancel: async () => {
        try { await close(); }
        finally { await remove(temporary).catch(() => undefined); }
      },
    };
  }

  async pluginResumableAttachment(path: string, id: string, expected: string | null, active: () => boolean) {
    if (!trashId.test(id) || !safeRelative(path) || isMarkdown(path)) throw new Error('Invalid attachment transfer.');
    const folder = parentPath(path);
    const staged = `${folder ? `${folder}/` : ''}lode-save-${id}.tmp`;
    const check = async () => {
      await this.checkPluginPath(path, 'attachment', expected === null ? 'new' : 'exists', active);
      if (expected !== null && pluginAttachmentVersion((await this.regularFile(path)).info) !== expected) {
        throw new Error('The attachment changed since the transfer began.');
      }
      if (!active()) throw new Error('Project access is no longer active.');
    };
    const checkedStage = async () => {
      if (!active()) throw new Error('Project access is no longer active.');
      return this.checkedEntry(staged, 'file');
    };
    return {
      path, replacing: expected !== null,
      begin: async () => { await check(); await this.writeNew(await this.absolute(staged), ''); },
      exists: () => this.changeFileExists(staged),
      size: async () => (await lstat(await checkedStage())).size,
      write: async (offset: number, bytes: Uint8Array) => {
        const file = await open(await checkedStage(), { append: true });
        try {
          const { size } = await file.stat();
          if (size !== offset) throw new Error('Resume the transfer from the current stored offset.');
          if (!active()) throw new Error('Project access is no longer active.');
          await writeBytes(file, bytes);
          return size + bytes.byteLength;
        } finally { await file.close(); }
      },
      finish: async () => {
        await check();
        const from = await checkedStage();
        const to = await this.absolute(path);
        if (!active()) throw new Error('Project access is no longer active.');
        if (expected === null) await this.renameToNewPath(from, to, () => {
          if (!active()) throw new Error('Project access is no longer active.');
        });
        else await rename(from, to);
        this.wrote();
      },
      cancel: async () => {
        if (await this.changeFileExists(staged)) await remove(await checkedStage());
      },
    };
  }

  async deletePluginPath(path: string, kind: VaultEntry['kind'], recursive: boolean, active: () => boolean) {
    await this.checkPluginPath(path, kind, 'exists', active);
    const absolute = await this.checkedEntry(path, kind === 'folder' ? 'folder' : 'file');
    if (!active()) throw new Error('Project access is no longer active.');
    await remove(absolute, { recursive: kind === 'folder' && recursive });
    this.wrote();
  }

  async pluginAttachmentVersion(path: string, active: () => boolean) {
    await this.checkPluginPath(path, 'attachment', 'exists', active);
    const { info } = await this.regularFile(path);
    if (!active()) throw new Error('Project access is no longer active.');
    return pluginAttachmentVersion(info);
  }

  async writePluginMountFile(path: string, bytes: Uint8Array, active: () => boolean) {
    const kind = isMarkdown(path) ? 'note' : 'attachment';
    const replacing = await this.changeFileExists(path);
    await this.checkPluginPath(path, kind, replacing ? 'exists' : 'new', active);
    const folder = parentPath(path);
    const temporary = await this.absolute(`${folder ? `${folder}/` : ''}lode-save-${crypto.randomUUID()}.tmp`);
    const destination = await this.absolute(path);
    await this.writeNew(temporary, new Blob([new Uint8Array(bytes)]));
    try {
      await this.checkPluginPath(path, kind, replacing ? 'exists' : 'new', active);
      if (!active()) throw new Error('Mount access is no longer active.');
      if (replacing) await rename(temporary, destination);
      else await this.renameToNewPath(temporary, destination, () => {
        if (!active()) throw new Error('Mount access is no longer active.');
      });
    } finally { await remove(temporary).catch(() => undefined); }
  }

  async noteStamp(path: string) {
    const { size, mtime, birthtime, dev, ino } = await stat(await this.absolute(path));
    const modifiedAt = mtime?.getTime();
    const createdAt = birthtime?.getTime();
    if (modifiedAt !== undefined) return { key: [size, modifiedAt, createdAt, dev, ino].join(':'), size, modifiedAt, createdAt };
  }

  private async writeNew(absolute: string, content: string | Blob) {
    const file = await open(absolute, { write: true, createNew: true });
    try {
      try {
        if (typeof content === 'string') await writeBytes(file, new TextEncoder().encode(content));
        else {
          const chunkSize = 512 * 1024;
          for (let offset = 0; offset < content.size; offset += chunkSize) {
            const chunk = await content.slice(offset, offset + chunkSize).arrayBuffer();
            await writeBytes(file, new Uint8Array(chunk));
          }
        }
      } finally {
        await file.close();
      }
    } catch (error) {
      await remove(absolute).catch(() => undefined);
      throw error;
    }
  }

  async create(path: string, markdown: string, { createParents = true } = {}): Promise<NoteInfo> {
    if (!isMarkdown(path)) throw new Error('Notes need an .md extension.');
    requirePortableProjectPath(path);
    const absolute = await this.absolute(path);
    const folder = parentPath(path);
    if (folder) {
      if (createParents) {
        const directory = await this.absolute(folder);
        if (!(await exists(directory))) await mkdir(directory, { recursive: true });
      } else {
        const directory = await this.noteDirectory(path);
        if (!directory) throw new Error('The destination folder is no longer available.');
        const name = fileName(path).normalize('NFC').toLowerCase();
        if (directory.entries.some((entry) => entry.name.normalize('NFC').toLowerCase() === name)) {
          throw new Error('A file or folder with this name already exists.');
        }
      }
    }
    if (await exists(absolute)) throw new Error('A note with this name already exists.');
    await this.writeNew(absolute, markdown);
    this.wrote();
    return { path, title: noteTitle(path) };
  }

  async createFolder(path: string) {
    requirePortableProjectPath(path);
    await mkdir(await this.absolute(path));
    this.wrote();
  }

  async removeEmptyFolder(path: string) {
    await remove(await this.checkedEntry(path, 'folder'), { recursive: false });
    this.wrote();
  }


  async createBase(path: string, text: string) {
    if (!this.storageCapabilities.writeBases) throw new Error('Creating bases requires a local project folder.');
    if (!isBase(path) || !safeRelative(path)) throw new Error('Choose a .base file inside the project.');
    return this.createProjectAttachment(path, text);
  }

  private async createProjectAttachment(path: string, text: string) {
    requirePortableProjectPath(path);
    const folder = await this.prepareProjectFolder(parentPath(path));
    const destination = (folder ? folder + '/' : '') + fileName(path);
    await this.writeNew(await this.absolute(destination), text);
    return destination;
  }

  async readBase(path: string) {
    if (!isBase(path)) throw new Error('Choose a .base file.');
    return markdownDecoder.decode(await this.readAttachmentWithin(path, 512 * 1024));
  }

  async readCanvas(path: string, maxBytes: number, signal?: AbortSignal) {
    if (!isCanvas(path)) throw new Error('Choose a .canvas file.');
    return markdownDecoder.decode(await this.readAttachmentWithin(path, maxBytes, signal));
  }

  async prepareProjectFolder(folder: string, check?: () => void) {
    if (!folder) return '';
    if (!safeRelative(folder)) throw new Error('Choose a folder in the project.');
    let current = '';
    for (const segment of folder.split('/')) {
      const entries = await readDir(await this.directory(current));
      check?.();
      const entry = entries.find(({ name }) => name === segment)
        ?? entries.find(({ name }) => name.toLowerCase() === segment.toLowerCase());
      if (entry && (!entry.isDirectory || entry.isSymlink)) throw new Error(`“${segment}” is already in use. Choose a different folder.`);
      current = current ? `${current}/${entry?.name ?? segment}` : entry?.name ?? segment;
      if (!entry) await mkdir(await this.absolute(current), { recursive: true });
    }
    return current;
  }

  async importAttachment(folder: string, name: string, contents: Blob, check?: () => void) {
    const entries = await readDir(await this.directory(folder));
    const taken = new Set(entries.map(({ name }) => name.normalize('NFC').toLowerCase()));
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    let candidate = name;
    for (let copy = 2; taken.has(candidate.normalize('NFC').toLowerCase()); copy++) candidate = `${stem} (${copy})${ext}`;
    const path = folder ? `${folder}/${candidate}` : candidate;
    requirePortableProjectPath(path);
    const temporary = await this.absolute(`${folder ? `${folder}/` : ''}lode-save-${crypto.randomUUID()}.tmp`);
    await this.writeNew(temporary, contents);
    try {
      const destination = await this.absolute(path);
      check?.();
      await this.renameToNewPath(temporary, destination);
      return path;
    } catch (error) {
      await remove(temporary).catch(() => undefined);
      throw error;
    }
  }

  async save(path: string, previous: string, markdown: string, beforeCommit?: () => void) {
    const absolute = await this.absolute(path);
    beforeCommit?.();
    const outside = await invoke<string | null>('save_project_text', {
      // Match UTF-8 encoding of lone surrogates without copying well-formed text.
      root: this.root, path: absolute, previous, markdown: markdown.replace(/[\uD800-\uDFFF]/gu, '\uFFFD'),
    }).catch((error: unknown) => {
      if (error && typeof error === 'object' && 'unavailable' in error && typeof error.unavailable === 'string') {
        throw new NoteUnavailable(error.unavailable);
      }
      throw error;
    });
    if (outside !== null) throw new OutsideEdit(outside);
    this.wrote();
  }

  async readProjectSettings(): Promise<string | undefined> {
    if (this.synced) throw new Error(t('This action requires a local project folder.'));
    return (await invoke<string | null>('project_settings', { root: this.root })) ?? undefined;
  }

  async writeProjectSettings(previous: string | undefined, text: string) {
    if (this.synced) throw new Error(t('This action requires a local project folder.'));
    await invoke('project_settings', { root: this.root, write: { previous, text } });
    this.wrote();
  }

  private directory(path: string) {
    if (this.synced) throw new Error(t('This action requires a local project folder.'));
    return path ? this.absolute(path) : Promise.resolve(this.root);
  }

  private async hasTrashMarker(directory: string) {
    const entries = await readDir(directory).catch(() => []);
    return entries.some((entry) => entry.name === trashMarker && entry.isFile && !entry.isSymlink);
  }

  private async checkedNote(path: string) {
    if (!isMarkdown(path)) throw new Error('Select a Markdown note.');
    return this.checkedEntry(path, 'file');
  }

  private async checkedEntry(path: string, kind: 'file' | 'folder') {
    const absolute = await this.absolute(path);
    const siblings = await readDir(await this.directory(parentPath(path)));
    const entry = siblings.find(({ name }) => name === fileName(path));
    if (!entry || entry.isSymlink || !(kind === 'file' ? entry.isFile : entry.isDirectory)) {
      throw new Error(`“${path}” is no longer available.`);
    }
    return absolute;
  }

  private async checkNoteContents(path: string, previous: string) {
    if (markdownDecoder.decode(await readFile(path)) !== previous) throw new Error('This note changed on disk. Refresh the project and try again.');
  }

  private async renameToNewPath(source: string, destination: string, verify?: () => void | Promise<void>) {
    await verify?.();
    await invoke<void>('move_project_file', { root: this.root, source, destination });
  }

  async moveNote(path: string, destination: string, previous: string) {
    if (path === destination) return;
    const source = await this.checkedNote(path);
    const target = await this.absolute(destination);
    if (!isMarkdown(destination)) throw new Error('Notes need an .md extension.');
    // A save may have changed the note's identity since Sync last saw it.
    syncAvailable ??= invoke<boolean>('lode_sync_beta_available').catch(() => false);
    if (await syncAvailable) {
      await invoke('lode_sync_project', {
        action: { type: 'track_note_move', root: this.root, from: path, to: destination },
      }).catch(() => undefined);
    }
    await this.renameToNewPath(source, target, () => this.checkNoteContents(source, previous));
    this.wrote();
  }

  async moveAttachment(path: string, destination: string) {
    await this.renameToNewPath(await this.checkedEntry(path, 'file'), await this.absolute(destination));
  }

  async trashSyncedAttachment(_path: string): Promise<void> {
    throw new Error('This operation requires a synced project.');
  }

  async renameFolder(path: string, destination: string) {
    const source = await this.checkedEntry(path, 'folder');
    const target = await this.absolute(destination);
    if (await exists(target)) {
      const siblings = await readDir(await this.directory(parentPath(destination)));
      const aliases = siblings.filter(({ name }) => name.toLowerCase() === fileName(destination).toLowerCase());
      if (parentPath(path) !== parentPath(destination) || aliases.length !== 1 || aliases[0].name !== fileName(path)) {
        throw new Error('A file or folder with that name already exists.');
      }
    }
    await rename(source, target);
    this.wrote();
  }

  private async prepareTrash() {
    const trash = await this.absolute(trashFolder);
    const entries = await readDir(this.root);
    const entry = entries.find(({ name }) => name === trashFolder);
    if (!entry) {
      await mkdir(trash);
      try {
        await this.writeNew(await this.absolute(`${trashFolder}/${trashMarker}`), 'Deleted notes are stored in this folder.\n');
      } catch (error) {
        await remove(trash).catch(() => undefined);
        throw error;
      }
    } else if (!entry.isDirectory || entry.isSymlink || !(await this.hasTrashMarker(trash))) {
      throw new Error(`“${trashFolder}” is already in use. Rename that item to make room for the project trash.`);
    }
  }

  async trashNote(path: string, previous: string, verify?: () => Promise<void>) {
    const source = await this.checkedNote(path);
    await this.moveChangeArchive(path, `${trashFolder}/${crypto.randomUUID()}/${fileName(path)}`, false, async () => {
      await verify?.();
      await this.checkNoteContents(source, previous);
    });
  }

  async archiveNoteVersion(path: string, text: string) {
    const source = await this.checkedNote(path);
    await this.prepareTrash();
    const id = crypto.randomUUID();
    const folder = `${trashFolder}/${id}`;
    await mkdir(await this.absolute(folder));
    await this.writeNew(await this.absolute(trashOrigin(id)), JSON.stringify(path));
    await this.checkNoteContents(source, text);
    await this.writeNew(await this.absolute(`${folder}/${fileName(path)}`), text);
  }

  async listTrash(includeFolders = false) {
    const root = (await readDir(this.root)).find(({ name }) => name === trashFolder);
    if (!root?.isDirectory || root.isSymlink || !await this.hasTrashMarker(await this.absolute(trashFolder))) return [];
    const entries: TrashEntry[] = [];
    for (const directory of await readDir(await this.absolute(trashFolder))) {
      if (!directory.isDirectory || directory.isSymlink || !trashId.test(directory.name)) continue;
      const folder = `${trashFolder}/${directory.name}`;
      const files = await readDir(await this.absolute(folder));
      if (!files.length) continue;
      const original: unknown = await this.readChangeText(trashOrigin(directory.name)).then((text) => JSON.parse(text)).catch(() => undefined);
      for (const { name, isFile, isDirectory, isSymlink } of files) {
        const stored = `${folder}/${name}`;
        if ((!isFile && !(isDirectory && includeFolders)) || isSymlink || !safeRelative(stored)) continue;
        entries.push({ stored, name, folder: isDirectory || undefined, original: typeof original === 'string' && safeRelative(original) && fileName(original) === name &&
          original.split('/')[0].toLowerCase() !== trashFolder.toLowerCase() ? original : undefined });
      }
    }
    return entries.sort((a, b) => (a.original ?? a.name).localeCompare(b.original ?? b.name) || a.stored.localeCompare(b.stored));
  }

  async restoreTrash(stored: string, destination: string) {
    const [trash, id, name, ...rest] = stored.split('/');
    if (trash !== trashFolder || !trashId.test(id ?? '') || !name || rest.length ||
        destination.split('/')[0].toLowerCase() === trashFolder.toLowerCase()) {
      throw new Error('Choose a file from Lode Trash and a destination in the project.');
    }
    projectFileDestination(name, fileName(destination), parentPath(destination));
    if (!await this.changeFileExists(stored) || !await this.hasTrashMarker(await this.absolute(trashFolder))) {
      throw new Error('This item is no longer in Lode Trash.');
    }
    if (await this.changeFileExists(destination)) throw new Error(`“${destination}” is already in use.`);
    await this.renameToNewPath(await this.absolute(stored), await this.absolute(destination), async () => {
      if (!await this.changeFileExists(stored)) throw new Error('This item is no longer in Lode Trash.');
      await this.findFreeRestoreName(destination);
    });
    this.wrote();
  }

  private async findFreeRestoreName(destination: string) {
    const name = fileName(destination);
    const key = name.normalize('NFC').toLowerCase();
    const siblings = await readDir(await this.directory(parentPath(destination)));
    if (siblings.some((entry) => entry.name.normalize('NFC').toLowerCase() === key)) {
      throw new Error(`“${destination}” is already in use.`);
    }
  }

  async changeFileExists(path: string) {
    return this.relocationExists(path, 'attachment');
  }

  async relocationExists(path: string, kind: VaultEntry['kind']) {
    const absolute = await this.absolute(path);
    let directory = '';
    for (const part of path.split('/').slice(0, -1)) {
      directory = directory ? `${directory}/${part}` : part;
      const parent = await this.absolute(directory);
      if (!await exists(parent)) return false;
      const info = await lstat(parent);
      if (info.isSymlink || !info.isDirectory) throw new Error(`“${directory}” is no longer a regular project folder.`);
    }
    if (!await exists(absolute)) return false;
    const info = await lstat(absolute);
    if (info.isSymlink || (kind === 'folder' ? !info.isDirectory : !info.isFile)) throw new Error(`“${path}” changed type.`);
    return true;
  }

  async readChangeText(path: string) {
    if (!await this.changeFileExists(path)) throw new Error(`“${path}” is no longer available.`);
    return markdownDecoder.decode(await readFile(await this.absolute(path)));
  }

  async saveChangeText(path: string, expected: string, markdown: string) {
    if (!await this.changeFileExists(path)) throw new Error(`“${path}” is no longer available.`);
    return this.save(path, expected, markdown);
  }

  async attachmentIdentity(path: string, signal = new AbortController().signal, expectedSize?: number) {
    if (!await this.changeFileExists(path)) throw new Error(`“${path}” is no longer available.`);
    const { size, digest } = await this.digestAttachment(path, signal, fingerprintFile, expectedSize);
    return `${size}:${digest}`;
  }

  async attachmentChecksum(path: string, signal: AbortSignal) {
    if (isMarkdown(path)) throw new Error(t('Choose a project attachment.'));
    await this.fileInfo(path, signal);
    return (await this.digestAttachment(path, signal, checksumFile)).digest;
  }

  private async digestAttachment(path: string, signal: AbortSignal, calculate: typeof fingerprintFile, expectedSize?: number) {
    signal.throwIfAborted();
    const file = await this.openAttachmentReadOnly(path);
    try {
      const before = await file.stat();
      const changed = () => new Error(`“${path}” changed while reading it.`);
      if (!before.isFile || (expectedSize !== undefined && before.size !== expectedSize)) throw changed();
      const digest = await calculate(before.size, (buffer) => file.read(buffer), signal);
      const after = await file.stat();
      if (after.size !== before.size || after.mtime?.getTime() !== before.mtime?.getTime()) throw changed();
      signal.throwIfAborted();
      return { size: before.size, digest };
    } finally { await file.close(); }
  }

  async moveChangeArchive(path: string, stored: string, restore: boolean, verify: () => Promise<void>, originalPath = path) {
    return this.transferChangeArchive(path, stored, restore, false, verify, originalPath);
  }

  async moveChangeFolderArchive(path: string, stored: string, restore: boolean, verify: () => Promise<void>, originalPath = path) {
    return this.transferChangeArchive(path, stored, restore, true, verify, originalPath);
  }

  async changeFolderSnapshot(path: string) {
    if (!await this.relocationExists(path, 'folder')) throw new Error('The folder is unavailable.');
    const folders = [''];
    const entries: FolderArchiveEntry[] = [];
    for (const directory of folders) {
      const folder = directory ? `${path}/${directory}` : path;
      for (const entry of await readDir(await this.directory(folder))) {
        const relative = directory ? `${directory}/${entry.name}` : entry.name;
        if (!safeRelative(relative) || entry.name.startsWith('.') || saveTemporary.test(entry.name) || entry.isSymlink) {
          throw new Error(t('The folder contains a hidden, temporary, or unsupported entry.'));
        }
        if (entries.length >= 4096) throw new Error('Trash at most 4,096 entries at a time.');
        const info = await lstat(await this.absolute(`${path}/${relative}`));
        if (info.isSymlink || (!info.isDirectory && !info.isFile)) throw new Error('The folder contains a non-regular entry.');
        const kind = info.isDirectory ? 'folder' : isMarkdown(relative) ? 'note' : 'attachment';
        if (info.isDirectory) folders.push(relative);
        entries.push({ path: relative, kind, stamp: info.isDirectory ? '' : pluginAttachmentVersion(info) });
      }
    }
    return entries.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  }

  async moveChangeRelocation(from: string, to: string, move: VaultRelocation, text?: string, check = () => {}) {
    await this.checkPluginPath(from, move.kind, 'exists', () => { check(); return true; });
    await this.checkPluginPath(to, move.kind, 'new', () => { check(); return true; });
    if (move.kind === 'note') {
      check();
      await this.moveNote(from, to, text!);
    } else if (move.kind === 'attachment') {
      const verify = async () => {
        if (move.fingerprint !== await this.attachmentIdentity(from)) throw new Error('The attachment changed on disk.');
        check();
      };
      await this.renameToNewPath(await this.checkedEntry(from, 'file'), await this.absolute(to), verify);
      this.wrote();
    } else {
      const expected = new Set(move.paths.filter((path) => path !== move.from).map((path) => from + path.slice(move.from.length)));
      const directories = [from];
      for (const directory of directories) {
        check();
        for (const entry of await readDir(await this.absolute(directory))) {
          const path = `${directory}/${entry.name}`;
          if (entry.isSymlink || !expected.delete(path)) throw new Error('The folder contents changed or include an inaccessible entry.');
          if (entry.isDirectory) directories.push(path);
        }
      }
      if (expected.size) throw new Error('The folder contents changed on disk.');
      check();
      await this.renameFolder(from, to);
    }
  }

  private async transferChangeArchive(path: string, stored: string, restore: boolean, folder: boolean, verify: () => Promise<void>, originalPath: string) {
    const [trash, id, name, ...rest] = stored.split('/');
    if (trash !== trashFolder || !trashId.test(id ?? '') || !safeRelative(originalPath) || name !== fileName(originalPath) || rest.length ||
        path.split('/')[0].toLowerCase() === trashFolder.toLowerCase()) throw new Error('Invalid project trash path.');
    const from = restore ? stored : path;
    const to = restore ? path : stored;
    const kind = folder ? 'folder' : 'attachment';
    if (!await this.relocationExists(from, kind) || await this.relocationExists(to, kind)) throw new Error(`Could not move “${from}” to “${to}”.`);
    if (restore) {
      if (!await this.hasTrashMarker(await this.absolute(trashFolder))) throw new Error('The project trash marker is missing.');
    } else {
      await this.prepareTrash();
      const directory = await this.absolute(parentPath(stored));
      if (!await exists(directory)) await mkdir(directory);
      const info = await lstat(directory);
      if (!info.isDirectory || info.isSymlink) throw new Error('The project trash folder is unavailable.');
      const origin = trashOrigin(id);
      const text = JSON.stringify(originalPath);
      if (!await this.changeFileExists(origin)) await this.writeNew(await this.absolute(origin), text);
      else if (await this.readChangeText(origin) !== text) throw new Error('The project trash record changed.');
    }
    if (folder) {
      await verify();
      if (restore) await this.findFreeRestoreName(to);
      await this.renameFolder(from, to);
    } else {
      await this.renameToNewPath(await this.absolute(from), await this.absolute(to), verify);
      if (!restore && !isMarkdown(path) && !mobileApp) {
        syncAvailable ??= invoke<boolean>('lode_sync_beta_available').catch(() => false);
        if (await syncAvailable) await invoke('lode_sync_project', {
          action: { type: 'track_attachment_trash', root: this.root, path },
        }).catch(() => undefined);
      }
      this.wrote();
    }
  }

  async image(path: string) {
    const blob = await this.readImage(path);
    return blob ? URL.createObjectURL(blob) : '';
  }

  async media(path: string) {
    const absolute = await this.checkedEntry(path, 'file');
    if (!mobileApp && !/\bLinux\b/.test(navigator.userAgent)) return convertFileSrc(absolute, 'vault-media');

    // WebKitGTK's GStreamer loader accepts Blob URLs, but not custom URI schemes.
    const type = mediaMimeType(path);
    if (!type) throw new Error('This file type cannot be played in Lode.');
    const file = await open(absolute, { read: true });
    let blob: Blob;
    try {
      const before = await file.stat();
      if (before.size > linuxMediaLimit) throw new Error('On this device, media previews are limited to 32 MiB. Use Save a copy to play this file outside Lode.');
      const bytes = new Uint8Array(before.size);
      for (let offset = 0; offset < bytes.length;) {
        const count = await file.read(bytes.subarray(offset, offset + 1024 * 1024));
        if (!count) throw new Error('This file changed while loading its preview.');
        offset += count;
      }
      const after = await file.stat();
      if (after.size !== before.size || after.mtime?.getTime() !== before.mtime?.getTime()) {
        throw new Error('This file changed while loading its preview.');
      }
      blob = new Blob([bytes], { type });
    } finally { await file.close(); }
    return URL.createObjectURL(blob);
  }

  async createRecording(extension: 'webm' | 'm4a' | 'ogg', folder: string) {
    const destinationFolder = await this.prepareProjectFolder(folder);
    const prefix = destinationFolder ? `${destinationFolder}/` : '';
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    const name = `Recording-${stamp}-${crypto.randomUUID()}`;
    const path = `${prefix}${name}.${extension}`;
    const partial = `${prefix}.${name}.${extension}.partial`;
    const temporary = await this.absolute(partial);
    const destination = await this.absolute(path);
    const file = await open(temporary, { write: true, createNew: true });
    let hasAudio = false;
    return {
      async write(chunk: Blob) {
        const bytes = new Uint8Array(await chunk.arrayBuffer());
        hasAudio = true;
        await writeBytes(file, bytes);
      },
      finish: async (error?: string) => {
        try {
          await file.close();
          if (!hasAudio) {
            await remove(temporary);
            throw new Error(error || 'The microphone produced no audio.');
          }
          if (error) throw new Error(error);
          await this.renameToNewPath(temporary, destination);
          return path;
        } catch (failure) {
          if (!hasAudio) throw failure;
          throw new Error(`${failure instanceof Error ? failure.message : String(failure)} Partial recording in the project: ${partial}`);
        }
      },
    };
  }

  async readImage(path: string) {
    const type = imageType(path);
    if (!type) return;
    const bytes = await readFile(await this.absolute(path));
    return new Blob([bytes.slice().buffer], { type });
  }

  private async regularFile(path: string) {
    const absolute = await this.absolute(path);
    const info = await lstat(absolute);
    if (!info.isFile || info.isSymlink) throw new Error(`“${path}” is no longer a regular file.`);
    return { absolute, info };
  }

  async attachmentSize(path: string) {
    return (await this.regularFile(path)).info.size;
  }

  async fileInfo(path: string, signal: AbortSignal) {
    if (!visibleVaultPath(path)) throw new Error(t('Use a visible project file.'));
    await this.checkRegularFolders(parentPath(path), signal);
    const { info } = await this.regularFile(path);
    signal.throwIfAborted();
    return info;
  }

  async scanFolderSizes(folder: string, signal: AbortSignal) {
    if (folder && !visibleVaultPath(folder)) throw new Error(t('Use a visible project folder.'));
    await this.checkRegularFolders(folder, signal);
    const { entries, skippedFolders } = await this.listFolders([folder], signal, true);
    const files = entries.filter(({ kind }) => kind !== 'folder');
    const attachments: { path: string; size: number; modifiedAt: Date | null }[] = [];
    let size = 0;
    let skippedFiles = 0;
    for (let offset = 0; offset < files.length; offset += 16) {
      signal.throwIfAborted();
      const batch = await Promise.allSettled(files.slice(offset, offset + 16).map(async ({ path, kind }) => {
        const { size, mtime } = await this.fileInfo(path, signal);
        return { path, kind, size, modifiedAt: mtime && Number.isFinite(mtime.getTime()) ? mtime : null };
      }));
      signal.throwIfAborted();
      for (const result of batch) {
        if (result.status === 'rejected') {
          skippedFiles++;
          continue;
        }
        const file = result.value;
        size += file.size;
        if (file.kind === 'attachment') {
          attachments.push({ path: file.path, size: file.size, modifiedAt: file.modifiedAt });
        }
      }
    }
    attachments.sort((a, b) => b.size - a.size || a.path.localeCompare(b.path));
    return { size, attachments, skippedFiles, skippedFolders };
  }

  async openAttachmentReadOnly(path: string) {
    return open((await this.regularFile(path)).absolute, { read: true });
  }

  async fileStamp(path: string): Promise<PluginProjectFile> {
    const { info } = await this.regularFile(path);
    const modified = info.mtime?.getTime();
    return { path, size: info.size, modified, stamp: [info.size, modified, info.birthtime?.getTime()].join(':') };
  }

  async listRegularFiles(folder: string, signal: AbortSignal) {
    await this.checkPluginPath(folder, 'folder', 'exists', () => !signal.aborted);
    const files = (await readDir(await this.absolute(folder))).filter((entry) =>
      entry.isFile && !entry.isSymlink && !entry.name.startsWith('.') && !saveTemporary.test(entry.name));
    const listed: PluginProjectFile[] = [];
    for (let offset = 0; offset < files.length; offset += 16) {
      signal.throwIfAborted();
      const batch = await Promise.allSettled(files.slice(offset, offset + 16)
        .map(({ name }) => this.fileStamp(folder + '/' + name)));
      for (const result of batch) if (result.status === 'fulfilled') listed.push(result.value);
    }
    signal.throwIfAborted();
    return listed.sort((a, b) => a.path.localeCompare(b.path));
  }

  private async checkRegularFolders(folder: string, signal?: AbortSignal) {
    signal?.throwIfAborted();
    if (!folder) return;
    if (!safeRelative(folder)) throw new Error(t('This path is outside the project.'));
    let parent = '';
    for (const part of folder.split('/')) {
      parent = parent ? `${parent}/${part}` : part;
      const info = await lstat(await this.absolute(parent));
      signal?.throwIfAborted();
      if (!info.isDirectory || info.isSymlink) throw new Error('Use a project path without symbolic links.');
    }
  }

  async readAttachmentWithin(path: string, maxBytes: number, signal?: AbortSignal) {
    if (!safeRelative(path)) throw new Error(t('This path is outside the project.'));
    await this.checkRegularFolders(parentPath(path), signal);
    const { absolute, info } = await this.regularFile(path);
    if (info.size > maxBytes) throw new Error(`This file exceeds the ${maxBytes / (1024 * 1024)} MiB preview limit.`);
    const file = await open(absolute, { read: true });
    try {
      const before = await file.stat();
      if (!before.isFile || before.size > maxBytes) throw new Error('This file is too large or is no longer available.');
      const bytes = new Uint8Array(before.size + 1);
      let length = 0;
      while (length < bytes.length) {
        signal?.throwIfAborted();
        const count = await file.read(bytes.subarray(length, length + 512 * 1024));
        if (!count) break;
        length += count;
      }
      const after = await file.stat();
      if (length !== before.size || before.mtime?.getTime() !== after.mtime?.getTime()) throw new Error('The file changed while being read.');
      return bytes.subarray(0, length);
    } finally { await file.close(); }
  }

  async exportAttachment(path: string) {
    if (mobileApp) return saveMobileExport({ type: 'attachment', project: this.name, path });
    const source = await this.absolute(path);
    const dest = await dialogSave({ title: t('Save a copy'), defaultPath: fileName(path) });
    if (dest && dest !== source) await copyFile(source, dest);
  }

  async openPdfAttachment(path: string) {
    if (!isPdf(path)) throw new Error('Select a PDF attachment.');
    await invoke('open_pdf_attachment', { path: await this.checkedEntry(path, 'file') });
  }

  absoluteProjectPath(path: string) {
    return this.absolute(path);
  }

  async openAttachmentExternally(path: string, chooseApp = false) {
    await invoke('open_project_attachment', { root: this.root, file: await this.checkedEntry(path, 'file'), chooseApp });
  }

  async showInFileManager(path?: string, kind: 'file' | 'folder' = 'file') {
    const file = path ? await this.checkedEntry(path, kind) : null;
    await invoke('show_project_in_file_manager', { root: this.root, file, isFolder: kind === 'folder' });
  }
}

export function isPdf(path: string) {
  return /\.pdf$/i.test(path);
}

const imageTypes: Record<string, string> = {
  png: 'image/png', apng: 'image/apng', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml',
};

export function mediaMimeType(path: string) {
  switch (path.slice(path.lastIndexOf('.') + 1).toLowerCase()) {
    case 'mp3': return 'audio/mpeg';
    case 'wav': return 'audio/wav';
    case 'flac': return 'audio/flac';
    case 'm4a': return 'audio/mp4';
    case 'ogg': case 'oga': case 'opus': return 'audio/ogg';
    case 'mp4': case 'm4v': return 'video/mp4';
    case 'webm': return mediaKind(path) === 'audio' ? 'audio/webm' : 'video/webm';
    case 'ogv': return 'video/ogg';
    case 'mov': return 'video/quicktime';
  }
}

export function imageType(path: string) {
  const extension = /\.([a-z]+)$/i.exec(fileName(path))?.[1].toLowerCase() ?? '';
  return Object.prototype.hasOwnProperty.call(imageTypes, extension) ? imageTypes[extension] : undefined;
}
