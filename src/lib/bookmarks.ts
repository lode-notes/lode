import { fileName, isMarkdown, noteTitle, parentPath, safeRelative } from './paths';
import { t } from './i18n.svelte';

export type GraphBookmark = { path?: string; view?: string };

export type BookmarkTarget =
  | { kind: 'file'; path: string }
  | { kind: 'folder'; path: string }
  | { kind: 'heading'; path: string; section: string; title: string }
  | { kind: 'block'; path: string; block: string; title: string }
  | { kind: 'local-graph'; path: string }
  | ({ kind: 'graph' } & GraphBookmark)
  | { kind: 'search'; query: string; mode?: 'vault'; matchCase?: boolean; name?: string };

export type Bookmark = BookmarkTarget & { vault: string | null; group?: string };
export type SearchBookmark = Extract<Bookmark, { kind: 'search' }>;
export type BookmarkGroup = { kind: 'group'; id: string; title: string; vault: string | null; group?: string };
export type BookmarkEntry = Bookmark | BookmarkGroup;
export type BookmarkDrop = { target?: BookmarkEntry; position: 'before' | 'after' | 'inside' };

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
  if (target.kind === 'graph') return JSON.stringify(['graph', target.path, target.view]);
  return JSON.stringify([target.kind, target.path]);
}

export function bookmarkLabel(bookmark: BookmarkTarget) {
  if (bookmark.kind === 'search') return { title: bookmark.name || bookmark.query,
    detail: bookmark.name ? bookmark.query : bookmark.mode === 'vault' ? t('Project search') : t('Saved search') };
  if (bookmark.kind === 'heading' || bookmark.kind === 'block') return { title: bookmark.title, detail: bookmark.path };
  if (bookmark.kind === 'local-graph') {
    return { title: t('Local graph: {note}', { note: noteTitle(bookmark.path) }), detail: bookmark.path };
  }
  if (bookmark.kind === 'graph') {
    const graph = bookmark.path ? t('Local graph map: {note}', { note: noteTitle(bookmark.path) }) : t('Project graph');
    return { title: bookmark.view ?? graph, detail: bookmark.view ? graph : t('Visual Workspace') };
  }
  return {
    title: bookmark.kind === 'file' && isMarkdown(bookmark.path) ? noteTitle(bookmark.path) : fileName(bookmark.path),
    detail: parentPath(bookmark.path) || t('Project root'),
  };
}

function isBookmark(value: unknown): value is BookmarkEntry {
  if (!value || typeof value !== 'object') return false;
  const bookmark = value as Record<string, unknown>;
  if (bookmark.vault !== null && typeof bookmark.vault !== 'string') return false;
  if (bookmark.group !== undefined && typeof bookmark.group !== 'string') return false;
  if (bookmark.kind === 'group') return typeof bookmark.id === 'string' && Boolean(bookmark.id) &&
    typeof bookmark.title === 'string' && Boolean(bookmark.title.trim());
  if (bookmark.kind === 'search') return typeof bookmark.query === 'string' && Boolean(bookmark.query.trim()) &&
    (bookmark.mode === undefined || bookmark.mode === 'vault') && (bookmark.matchCase === undefined || typeof bookmark.matchCase === 'boolean') &&
    (bookmark.name === undefined || (bookmark.mode === 'vault' && typeof bookmark.name === 'string' && Boolean(bookmark.name.trim())));
  if (bookmark.kind === 'graph') return (bookmark.path === undefined ||
    (typeof bookmark.path === 'string' && safeRelative(bookmark.path) && isMarkdown(bookmark.path))) &&
    (bookmark.view === undefined || (typeof bookmark.view === 'string' && Boolean(bookmark.view.trim())));
  if (bookmark.kind !== 'file' && bookmark.kind !== 'folder' && bookmark.kind !== 'heading' &&
    bookmark.kind !== 'block' && bookmark.kind !== 'local-graph') return false;
  if (typeof bookmark.path !== 'string' || !safeRelative(bookmark.path)) return false;
  if (bookmark.kind === 'local-graph') return isMarkdown(bookmark.path);
  if (bookmark.kind === 'block') return typeof bookmark.title === 'string' && typeof bookmark.block === 'string' && /^[a-z\d-]+$/i.test(bookmark.block);
  return bookmark.kind === 'file' || bookmark.kind === 'folder' || (typeof bookmark.section === 'string' && typeof bookmark.title === 'string');
}

export function canGroupBookmark(entry: BookmarkEntry, group: string | undefined, groups: ReadonlyMap<string, BookmarkGroup>) {
  if (!group) return true;
  if (entry.kind !== 'group') return groups.get(group)?.vault === entry.vault;
  const visited = new Set([entry.id]);
  for (let id: string | undefined = group; id; ) {
    const parent = groups.get(id);
    if (!parent || parent.vault !== entry.vault || visited.has(id)) return false;
    visited.add(id);
    id = parent.group;
  }
  return true;
}

export function bookmarkDropGroup({ target, position }: BookmarkDrop) {
  return position === 'inside' && target?.kind === 'group' ? target.id : target?.group;
}

export function moveBookmarkEntry(entries: BookmarkEntry[], entry: BookmarkEntry, drop: BookmarkDrop) {
  const { target, position } = drop;
  if (!entries.includes(entry) || target === entry ||
    (target && (target.vault !== entry.vault || !entries.includes(target)))) return entries;
  const group = bookmarkDropGroup(drop);
  const groups = new Map(entries.flatMap((item) => item.kind === 'group' && item.vault === entry.vault ? [[item.id, item] as const] : []));
  if (!canGroupBookmark(entry, group, groups)) return entries;
  const next = entries.filter((item) => item !== entry);
  const index = target && position !== 'inside' ? next.indexOf(target) + Number(position === 'after') : next.length;
  next.splice(index, 0, { ...entry, group });
  return next;
}

export function normalizeBookmarks(value: unknown): BookmarkEntry[] {
  if (!Array.isArray(value)) return [];
  const unique = new Map<string, BookmarkEntry>();
  for (const item of value) {
    if (isBookmark(item)) unique.set(JSON.stringify([item.vault, bookmarkId(item)]), item);
  }
  const groups = new Map<string | null, Map<string, BookmarkGroup>>();
  for (const item of unique.values()) {
    if (item.kind !== 'group') continue;
    const project = groups.get(item.vault) ?? new Map();
    project.set(item.id, item);
    groups.set(item.vault, project);
  }
  return [...unique.values()].map((item) => {
    const project = groups.get(item.vault);
    return item.group !== undefined && (!item.group || !project || !canGroupBookmark(item, item.group, project))
      ? { ...item, group: undefined } : item;
  });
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
  catch { throw new Error(t('Choose a valid Obsidian bookmarks.json file.')); }
  if (!Array.isArray(file?.items)) throw new Error(t('Choose an Obsidian bookmarks.json file with a list of bookmarks.'));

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
      entry.kind === 'group' && entry.vault === vault && !entry.group && entry.title === title);
    const id = group?.id ?? crypto.randomUUID();
    const start = entries.length;
    for (const child of item.items) add(child, id);
    if (!group && entries.length > start) entries.splice(start, 0, { kind: 'group', id, title, vault });
  }
  return { entries, imported, duplicates, skipped };
}
