import { normalizeAttachmentLocation } from './attachments';
import type { AttachmentLocation } from './attachments';
import { fileName, noteTitle, parentPath, pathInFolder, projectFileDestination, requirePortableProjectPath, safeRelative } from './paths';
import type { VaultEntry } from './vault';

export interface VaultMove {
  from: string;
  to: string;
  kind: VaultEntry['kind'];
}

const pathKey = (path: string) => path.normalize('NFC').toLowerCase();
export const projectArchiveFolder = 'Archive';

export function planPatternRename(paths: readonly string[], pattern: string) {
  if (!pattern.trim()) throw new Error('Enter a filename pattern.');
  return new Map(paths.map((path, index) => {
    const file = fileName(path);
    const extension = /\.[^.]+$/u.exec(file)?.[0] ?? '';
    const stem = extension ? file.slice(0, -extension.length) : file;
    const name = pattern.replace(/\{name\}|\{n\}/gu, (token) => token === '{name}' ? stem : String(index + 1));
    if (!name.trim()) throw new Error('The pattern must produce a filename.');
    return [path, projectFileDestination(path, name + extension, parentPath(path))];
  }));
}

export function folderContains(folder: string, path: string) {
  const root = pathKey(folder);
  const target = pathKey(path);
  return root === target || pathInFolder(target, root);
}

export function selectionRoots(paths: readonly string[]) {
  const selected = new Set(paths);
  return paths.filter((path) => {
    for (let parent = parentPath(path); parent; parent = parentPath(parent)) {
      if (selected.has(parent)) return false;
    }
    return true;
  });
}

export function folderNoteFilePath(folder: string) {
  return `${folder}/${fileName(folder)}.md`;
}

export function missingFolderNotePaths(entries: readonly VaultEntry[], unreadableFolders: readonly string[] = []) {
  const noteKey = (path: string) => `${parentPath(path)}/${pathKey(fileName(path))}`;
  const notes = new Set(entries.filter(({ kind }) => kind === 'note').map(({ path }) => noteKey(path)));
  const unreadable = new Set(unreadableFolders);
  return entries.flatMap(({ path, kind }) => {
    if (kind !== 'folder' || !path || unreadable.has(path)) return [];
    const note = folderNoteFilePath(path);
    return notes.has(noteKey(note)) ? [] : [note];
  });
}

export function indexFolderNotes(entries: readonly VaultEntry[]) {
  const notes = new Map<string, VaultEntry>();
  const variants = new Map<string, VaultEntry | null>();
  for (const entry of entries) {
    if (entry.kind !== 'note') continue;
    const folder = parentPath(entry.path);
    if (!folder) continue;
    const title = noteTitle(entry.path);
    const name = fileName(folder);
    if (title === name) {
      if (!notes.has(folder) || entry.path === folderNoteFilePath(folder)) notes.set(folder, entry);
    } else if (pathKey(title) === pathKey(name)) {
      variants.set(folder, variants.has(folder) ? null : entry);
    }
  }
  for (const [folder, entry] of variants) if (entry && !notes.has(folder)) notes.set(folder, entry);
  return notes;
}

export function planRelocation(entries: readonly VaultEntry[], requested: ReadonlyMap<string, string>) {
  const byPath = new Map(entries.map((entry) => [entry.path, entry]));
  const occupied = new Map<string, string[]>();
  for (const { path } of entries) {
    const normalized = pathKey(path);
    const matches = occupied.get(normalized) ?? [];
    matches.push(path);
    occupied.set(normalized, matches);
  }

  const moves: VaultMove[] = [];
  for (const [from, to] of requested) {
    const entry = byPath.get(from);
    if (!entry) throw new Error(`“${from}” is no longer available.`);
    if (from === to) continue;
    const parent = parentPath(to);
    requirePortableProjectPath(to);
    if (parent && byPath.get(parent)?.kind !== 'folder') throw new Error(`The destination folder “${parent}” is no longer available.`);
    if (entry.kind === 'folder' && folderContains(from, parent)) throw new Error('A folder cannot be moved into itself or one of its subfolders.');
    moves.push({ from, to, kind: entry.kind });
  }

  const movingFolders = moves.filter(({ kind }) => kind === 'folder');
  const paths = new Map<string, string>();
  for (const move of moves) {
    const { from, to, kind } = move;
    if (movingFolders.some((folder) => folder !== move && (folderContains(folder.from, from) || folderContains(folder.from, parentPath(to))))) {
      throw new Error('Move a folder separately from changes to files or folders inside it.');
    }
    paths.set(from, to);
    if (kind === 'folder') {
      for (const child of entries) if (pathInFolder(child.path, from)) paths.set(child.path, to + child.path.slice(from.length));
    }
  }

  const destinations = new Set<string>();
  for (const [from, to] of paths) {
    const normalized = pathKey(to);
    if (destinations.has(normalized) || occupied.get(normalized)?.some((path) => path !== from)) {
      throw new Error(`A file or folder named “${fileName(to)}” already exists in ${parentPath(to) || 'the project root'}.`);
    }
    destinations.add(normalized);
  }
  return { moves, paths };
}

export class RelocationError extends Error {
  constructor(message: string, readonly paths: ReadonlyMap<string, string>) { super(message); }
}

export const treeSortLabels = {
  'name-asc': 'Name A–Z',
  'name-desc': 'Name Z–A',
  'folders-first': 'Folders first',
  'modified-desc': 'Last edited (newest)',
  'modified-asc': 'Last edited (oldest)',
  'created-desc': 'Date created (newest)',
  'created-asc': 'Date created (oldest)',
  type: 'File type',
} as const;
export type TreeSort = keyof typeof treeSortLabels;
export const attachmentCheckIntervals = [0, 1, 5, 15, 30, 60] as const;
export type AttachmentCheckInterval = typeof attachmentCheckIntervals[number];

export interface TreePreferences {
  sort: TreeSort;
  hidden: string[];
  attachments: AttachmentLocation;
  attachmentCheckMinutes: AttachmentCheckInterval;
  folderNotes: boolean;
  createFolderNotes: boolean;
}

const treeKeyPrefix = 'lode.file-tree.v1.';
export const treeStorageKey = (vault: string | null) => treeKeyPrefix + JSON.stringify(vault);
export const recentVaultsStorageKey = 'lode.recent-vaults.v1';
export const favoriteVaultsStorageKey = 'lode.favorite-vaults.v1';

export function storedTreeVaults(): (string | null)[] {
  const vaults: (string | null)[] = [];
  for (let index = 0; index < localStorage.length; index++) {
    const key = localStorage.key(index);
    if (!key?.startsWith(treeKeyPrefix)) continue;
    try {
      const vault: unknown = JSON.parse(key.slice(treeKeyPrefix.length));
      if ((vault === null || typeof vault === 'string') && treeStorageKey(vault) === key) vaults.push(vault);
    } catch { /* Skip malformed keys. */ }
  }
  return vaults;
}

export function normalizeTreePreferences(value: unknown): TreePreferences {
  const saved = value as Partial<TreePreferences> | null;
  return {
    sort: saved?.sort && Object.hasOwn(treeSortLabels, saved.sort) ? saved.sort : 'name-asc',
    hidden: Array.isArray(saved?.hidden) ? saved.hidden.filter((path) => typeof path === 'string' && safeRelative(path)) : [],
    attachments: normalizeAttachmentLocation(saved?.attachments),
    attachmentCheckMinutes: attachmentCheckIntervals.find((minutes) => minutes === saved?.attachmentCheckMinutes) ?? 0,
    folderNotes: saved?.folderNotes !== false,
    createFolderNotes: saved?.createFolderNotes !== false,
  };
}

export function loadTreePreferences(vault: string | null): TreePreferences {
  try { return normalizeTreePreferences(JSON.parse(localStorage.getItem(treeStorageKey(vault)) ?? 'null')); }
  catch { return normalizeTreePreferences(null); }
}

export function writeTreePreferences(vault: string | null, preferences: TreePreferences) {
  try { localStorage.setItem(treeStorageKey(vault), JSON.stringify(preferences)); }
  catch { /* Preferences still apply for this session. */ }
}

function normalizeVaultPaths(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((root): root is string => typeof root === 'string' && root.length > 0))] : [];
}

export function normalizeRecentVaults(value: unknown): string[] {
  return normalizeVaultPaths(value).slice(0, 8);
}

export function loadRecentVaults(): string[] {
  try { return normalizeRecentVaults(JSON.parse(localStorage.getItem(recentVaultsStorageKey) ?? '[]')); }
  catch { return []; }
}

export function loadFavoriteVaults(): string[] {
  try { return normalizeVaultPaths(JSON.parse(localStorage.getItem(favoriteVaultsStorageKey) ?? '[]')); }
  catch { return []; }
}

export function toggleFavoriteVault(root: string) {
  const favorites = loadFavoriteVaults();
  const updated = favorites.includes(root) ? favorites.filter((path) => path !== root) : [...favorites, root];
  localStorage.setItem(favoriteVaultsStorageKey, JSON.stringify(updated));
  return updated;
}

export function forgetVault(root: string) {
  for (const [key, paths] of [
    [recentVaultsStorageKey, loadRecentVaults()],
    [favoriteVaultsStorageKey, loadFavoriteVaults()],
  ] as const) {
    if (paths.includes(root)) localStorage.setItem(key, JSON.stringify(paths.filter((path) => path !== root)));
  }
}

export function rememberVault(recent: string[], root: string) {
  try {
    const stored = localStorage.getItem(recentVaultsStorageKey);
    if (stored !== null) recent = normalizeRecentVaults(JSON.parse(stored));
  } catch { /* Fall back to the current window's recent vaults. */ }
  const updated = [root, ...recent.filter((path) => path !== root)].slice(0, 8);
  try { localStorage.setItem(recentVaultsStorageKey, JSON.stringify(updated)); }
  catch { /* The current session keeps its recent vaults. */ }
  return updated;
}
