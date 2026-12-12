import { normalizeAttachmentLocation } from './attachments';
import type { AttachmentLocation } from './attachments';
import { fileName, parentPath, pathInFolder, safeRelative } from './paths';
import type { VaultEntry } from './vault';

export interface VaultMove {
  from: string;
  to: string;
  kind: VaultEntry['kind'];
}

const pathKey = (path: string) => path.normalize('NFC').toLowerCase();

export function folderContains(folder: string, path: string) {
  const root = pathKey(folder);
  const target = pathKey(path);
  return root === target || pathInFolder(target, root);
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

export const treeSorts = ['name-asc', 'name-desc', 'folders-first'] as const;
export type TreeSort = typeof treeSorts[number];
export const attachmentCheckIntervals = [0, 1, 5, 15, 30, 60] as const;
export type AttachmentCheckInterval = typeof attachmentCheckIntervals[number];

export interface TreePreferences {
  sort: TreeSort;
  hidden: string[];
  attachments: AttachmentLocation;
  attachmentCheckMinutes: AttachmentCheckInterval;
  folderNotes: boolean;
}

const treeKeyPrefix = 'lode.file-tree.v1.';
export const treeStorageKey = (vault: string | null) => treeKeyPrefix + JSON.stringify(vault);
export const recentVaultsStorageKey = 'lode.recent-vaults.v1';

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
    sort: saved?.sort && treeSorts.includes(saved.sort) ? saved.sort : 'name-asc',
    hidden: Array.isArray(saved?.hidden) ? saved.hidden.filter((path) => typeof path === 'string' && safeRelative(path)) : [],
    attachments: normalizeAttachmentLocation(saved?.attachments),
    attachmentCheckMinutes: attachmentCheckIntervals.find((minutes) => minutes === saved?.attachmentCheckMinutes) ?? 0,
    folderNotes: saved?.folderNotes !== false,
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

export function normalizeRecentVaults(value: unknown): string[] {
  return Array.isArray(value) ? [...new Set(value.filter((root): root is string => typeof root === 'string' && root.length > 0))].slice(0, 8) : [];
}

export function loadRecentVaults(): string[] {
  try { return normalizeRecentVaults(JSON.parse(localStorage.getItem(recentVaultsStorageKey) ?? '[]')); }
  catch { return []; }
}

export function rememberVault(recent: string[], root: string) {
  const updated = [root, ...recent.filter((path) => path !== root)].slice(0, 8);
  try { localStorage.setItem(recentVaultsStorageKey, JSON.stringify(updated)); }
  catch { /* The current session keeps its recent vaults. */ }
  return updated;
}
