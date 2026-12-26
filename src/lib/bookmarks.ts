import { fileName, isMarkdown, noteTitle, parentPath, safeRelative } from './paths';

export type BookmarkTarget =
  | { kind: 'file'; path: string }
  | { kind: 'folder'; path: string }
  | { kind: 'heading'; path: string; section: string; title: string }
  | { kind: 'block'; path: string; block: string; title: string }
  | { kind: 'search'; query: string; mode?: 'vault'; matchCase?: boolean };

export type Bookmark = BookmarkTarget & { vault: string | null; group?: string };
export type BookmarkGroup = { kind: 'group'; id: string; title: string; vault: string | null };
export type BookmarkEntry = Bookmark | BookmarkGroup;

export const bookmarksStorageKey = 'lode.bookmarks.v1';
export const obsidianBookmarksPath = '.obsidian/bookmarks.json';
export const maxObsidianBookmarksBytes = 4 * 1024 * 1024;

export function bookmarkId(target: BookmarkTarget | BookmarkGroup) {
  if (target.kind === 'group') return JSON.stringify(['group', target.id]);
  if (target.kind === 'search') return target.mode === 'vault'
    ? JSON.stringify(['vault-search', target.query.trim(), Boolean(target.matchCase)])
    : JSON.stringify(['search', target.query.trim().toLowerCase()]);
  if (target.kind === 'heading') return JSON.stringify(['heading', target.path, target.section]);
  if (target.kind === 'block') return JSON.stringify(['block', target.path, target.block]);
  return JSON.stringify([target.kind, target.path]);
}

export function bookmarkLabel(bookmark: BookmarkTarget) {
  if (bookmark.kind === 'search') return { title: bookmark.query, detail: bookmark.mode === 'vault' ? 'Project search' : 'Saved search' };
  if (bookmark.kind === 'heading' || bookmark.kind === 'block') return { title: bookmark.title, detail: bookmark.path };
  return {
    title: bookmark.kind === 'file' && isMarkdown(bookmark.path) ? noteTitle(bookmark.path) : fileName(bookmark.path),
    detail: parentPath(bookmark.path) || 'Project root',
  };
}

function isBookmark(value: unknown): value is BookmarkEntry {
  if (!value || typeof value !== 'object') return false;
  const bookmark = value as Record<string, unknown>;
  if (bookmark.vault !== null && typeof bookmark.vault !== 'string') return false;
  if (bookmark.kind === 'group') return typeof bookmark.id === 'string' && Boolean(bookmark.id) &&
    typeof bookmark.title === 'string' && Boolean(bookmark.title.trim());
  if (bookmark.group !== undefined && typeof bookmark.group !== 'string') return false;
  if (bookmark.kind === 'search') return typeof bookmark.query === 'string' && Boolean(bookmark.query.trim()) &&
    (bookmark.mode === undefined || bookmark.mode === 'vault') && (bookmark.matchCase === undefined || typeof bookmark.matchCase === 'boolean');
  if (bookmark.kind !== 'file' && bookmark.kind !== 'folder' && bookmark.kind !== 'heading' && bookmark.kind !== 'block') return false;
  if (typeof bookmark.path !== 'string' || !safeRelative(bookmark.path)) return false;
  if (bookmark.kind === 'block') return typeof bookmark.title === 'string' && typeof bookmark.block === 'string' && /^[a-z\d-]+$/i.test(bookmark.block);
  return bookmark.kind === 'file' || bookmark.kind === 'folder' || (typeof bookmark.section === 'string' && typeof bookmark.title === 'string');
}

export function normalizeBookmarks(value: unknown): BookmarkEntry[] {
  if (!Array.isArray(value)) return [];
  const unique = new Map<string, BookmarkEntry>();
  for (const item of value) {
    if (isBookmark(item)) unique.set(JSON.stringify([item.vault, bookmarkId(item)]), item);
  }
  return [...unique.values()].map((item) => item.kind !== 'group' && item.group &&
    !unique.has(JSON.stringify([item.vault, JSON.stringify(['group', item.group])])) ? { ...item, group: undefined } : item);
}

export function loadBookmarks(): BookmarkEntry[] {
  try { return normalizeBookmarks(JSON.parse(localStorage.getItem(bookmarksStorageKey) ?? '[]')); }
  catch { return []; }
}

export function saveBookmarks(bookmarks: BookmarkEntry[]) {
  try { localStorage.setItem(bookmarksStorageKey, JSON.stringify(bookmarks)); }
  catch { /* Keep bookmarks available for the current session. */ }
}

export function importObsidianBookmarks(text: string, vault: string, existing: BookmarkEntry[]) {
  let file: { items?: unknown };
  try { file = JSON.parse(text); }
  catch { throw new Error('Choose a valid Obsidian bookmarks.json file.'); }
  if (!Array.isArray(file?.items)) throw new Error('Choose an Obsidian bookmarks.json file with a list of bookmarks.');

  const entries = [...existing];
  const ids = new Set(existing.filter((entry) => entry.vault === vault).map(bookmarkId));
  let imported = 0;
  let duplicates = 0;
  let skipped = 0;

  function add(item: unknown, group?: string) {
    const bookmark = item as { type?: unknown; path?: unknown; subpath?: unknown } | null;
    if (bookmark?.type !== 'file' || typeof bookmark.path !== 'string' ||
      !safeRelative(bookmark.path) || !isMarkdown(bookmark.path) || bookmark.subpath) {
      skipped++;
      return;
    }
    const entry: Bookmark = { kind: 'file', path: bookmark.path, vault, group };
    const id = bookmarkId(entry);
    if (ids.has(id)) {
      duplicates++;
      return;
    }
    ids.add(id);
    entries.push(entry);
    imported++;
  }

  for (const item of file.items) {
    if (item?.type !== 'group' || typeof item.title !== 'string' || !item.title.trim() || !Array.isArray(item.items)) {
      add(item);
      continue;
    }
    const title = item.title.trim();
    const group = entries.find((entry): entry is BookmarkGroup =>
      entry.kind === 'group' && entry.vault === vault && entry.title === title);
    const id = group?.id ?? crypto.randomUUID();
    const start = entries.length;
    for (const child of item.items) add(child, id);
    if (!group && entries.length > start) entries.splice(start, 0, { kind: 'group', id, title, vault });
  }
  return { entries, imported, duplicates, skipped };
}
