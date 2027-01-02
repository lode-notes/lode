import { t } from './i18n.svelte';
import { join } from '@tauri-apps/api/path';
import { open } from '@tauri-apps/plugin-dialog';
import { readDir, readFile, watchImmediate } from '@tauri-apps/plugin-fs';
import type { PluginCleanup, PluginExternalMount, PluginNativeFileEvent, PluginResumableTransfers } from '@lode/plugin-sdk';
import { fileName, isMarkdown, safeRelative } from './paths';
import { DesktopVault } from './vault';

const chunkLimit = 512 * 1024;
const transferLimit = 256 * 1024 * 1024;
type TransferEntry = { id: string; path: string; expected: string | null };
type ResumableStage = Awaited<ReturnType<DesktopVault['pluginResumableAttachment']>>;

export async function readPluginFile(vault: DesktopVault, path: string, active: () => boolean) {
  const info = await vault.pluginFileInfo(path, isMarkdown(path) ? 'note' : 'attachment', active);
  if (info.size > transferLimit) throw new Error('Plugin file reads are limited to 256 MiB.');
  const data = await readFile(await join(vault.root, ...path.split('/')));
  if (!active()) throw new Error('File access is no longer active.');
  if (data.byteLength > transferLimit) throw new Error('Plugin file reads are limited to 256 MiB.');
  return data;
}

export async function watchPluginFiles(root: string, listener: (event: PluginNativeFileEvent) => void,
  active: () => boolean, dispose: (cleanup: PluginCleanup) => PluginCleanup) {
  if (!active()) throw new Error('File access is no longer active.');
  const normalize = (path: string) => path.replaceAll('\\', '/').replace(/^\/\/\?\//, '');
  const base = normalize(root).replace(/\/$/, '') + '/';
  const stop = await watchImmediate(root, (event) => {
    if (!active()) return;
    const paths = event.paths.map(normalize).filter((path) => path.startsWith(base))
      .map((path) => path.slice(base.length)).filter(safeRelative);
    if (!paths.length) return;
    const type = event.type;
    if (typeof type === 'object' && 'access' in type) return;
    const kind = typeof type === 'object' && 'create' in type ? 'create'
      : typeof type === 'object' && 'modify' in type ? 'modify'
        : typeof type === 'object' && 'remove' in type ? 'remove' : 'other';
    listener({ kind, paths });
  }, { recursive: true });
  return dispose(stop);
}

export async function pickPluginMount(active: () => boolean, dispose: (cleanup: PluginCleanup) => PluginCleanup): Promise<PluginExternalMount | null> {
  if (!active()) throw new Error('File access is no longer active.');
  const root = await open({ directory: true, recursive: true, title: t('Choose an external folder for this plugin') });
  if (typeof root !== 'string' || !active()) return null;
  const mount = new DesktopVault(root);
  const watchers = new Set<PluginCleanup>();
  let openMount = true;
  const allowed = () => openMount && active();
  const check = () => { if (!allowed()) throw new Error('Mount access is no longer active.'); };
  const close = dispose(() => {
    openMount = false;
    for (const stop of watchers) stop();
    watchers.clear();
  });
  return {
    name: mount.name,
    list: async (folder = '') => {
      check();
      if (folder) await mount.checkPluginPath(folder, 'folder', 'exists', allowed);
      const entries = await readDir(folder ? await join(root, ...folder.split('/')) : root);
      check();
      return entries.filter((entry) => !entry.isSymlink && (entry.isFile || entry.isDirectory) && !entry.name.startsWith('.'))
        .map((entry) => ({ name: entry.name, kind: entry.isDirectory ? 'folder' : 'file' }));
    },
    read: (path) => readPluginFile(mount, path, allowed),
    write: async (path, data) => {
      if (data.byteLength > transferLimit) throw new Error('Mounted file writes are limited to 256 MiB.');
      await mount.writePluginMountFile(path, data, allowed);
    },
    watch: (listener) => watchPluginFiles(root, listener, allowed, (stop) => {
      if (!allowed()) { stop(); return () => {}; }
      watchers.add(stop);
      return () => { if (watchers.delete(stop)) stop(); };
    }),
    close,
  };
}

export function resumablePluginTransfers(vault: DesktopVault, owner: string, active: () => boolean,
  finish: (stage: ResumableStage) => Promise<void>): PluginResumableTransfers {
  const key = `lode.plugin-transfers.v1:${JSON.stringify([vault.root, owner])}`;
  const locked = async <T>(work: (entries: TransferEntry[]) => Promise<T>): Promise<T> => navigator.locks.request(key, async () => {
    if (!active()) throw new Error('Transfer access is no longer active.');
    return work(JSON.parse(localStorage.getItem(key) ?? '[]') as TransferEntry[]);
  });
  const save = (entries: TransferEntry[]) => localStorage.setItem(key, JSON.stringify(entries));
  const stage = (entry: TransferEntry) => vault.pluginResumableAttachment(entry.path, entry.id, entry.expected, active);
  const get = (id: string, entries: TransferEntry[]) => {
    const entry = entries.find((candidate) => candidate.id === id);
    if (!entry) throw new Error('This resumable transfer is unavailable.');
    return stage(entry);
  };
  const remaining = (entries: TransferEntry[], id: string) => entries.filter((entry) => entry.id !== id);
  return {
    begin: (path, version) => locked(async (entries) => {
      if (entries.length >= 4 || entries.some((entry) => entry.path === path)) {
        throw new Error(`Finish or cancel a pending transfer before writing ${fileName(path)}.`);
      }
      const entry = { id: crypto.randomUUID(), path, expected: version ?? null };
      const stream = await stage(entry);
      save([...entries, entry]);
      try { await stream.begin(); }
      catch (error) { save(entries); throw error; }
      return entry.id;
    }),
    list: () => locked(async (entries) => {
      const pending: { id: string; path: string; offset: number }[] = [];
      for (const entry of entries) {
        const stream = await stage(entry);
        if (await stream.exists()) pending.push({ id: entry.id, path: entry.path, offset: await stream.size() });
      }
      if (pending.length !== entries.length) save(entries.filter(({ id }) => pending.some((entry) => entry.id === id)));
      return pending;
    }),
    write: (id, offset, data) => locked(async (entries) => {
      if (!Number.isSafeInteger(offset) || offset < 0 || !data.byteLength || data.byteLength > chunkLimit
        || offset + data.byteLength > transferLimit) throw new Error('Write 1–512 KiB per chunk and at most 256 MiB per transfer.');
      return (await get(id, entries)).write(offset, new Uint8Array(data));
    }),
    finish: (id) => locked(async (entries) => {
      await finish(await get(id, entries));
      save(remaining(entries, id));
    }),
    cancel: (id) => locked(async (entries) => {
      await (await get(id, entries)).cancel();
      save(remaining(entries, id));
    }),
  };
}
