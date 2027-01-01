import type Search from '@lucide/svelte/icons/search';
import type { OccurrenceAnchor } from './note-links';
import { formatLocalDate } from './local-date';
import { newNotePath, portableFolder } from './paths';

export const paletteScopes = [
  ['all', 'All'], ['commands', 'Commands'], ['notes', 'Notes'], ['headings', 'Headings'], ['project-headings', 'Project headings'], ['bookmarks', 'Bookmarks'],
  ['project-blocks', 'Project blocks'], ['open-tabs', 'Open tabs'], ['closed-tabs', 'Recently closed tabs'], ['recent-files', 'Recent files'], ['recent-edits', 'Recently edited'], ['folders', 'Folders'], ['attachments', 'Attachments'],
  ['tags', 'Tags'], ['linked-notes', 'Linked notes'], ['saved-searches', 'Saved searches'], ['projects', 'Projects'], ['all-projects', 'All projects'],
] as const;
export type PaletteScope = (typeof paletteScopes)[number][0] | 'new-tab' | 'rename-tag' | 'note-results' | 'symbols';
export type ProjectPaletteScope = Exclude<PaletteScope, 'all' | 'commands' | 'notes' | 'headings' | 'project-headings' | 'bookmarks' | 'rename-tag' | 'note-results' | 'symbols' | 'all-projects'>;

export interface PaletteSearch {
  scope: PaletteScope;
  query: string;
}

export const resultDestinations = [
  ['current', 'Current tab'], ['new-tab', 'New tab'], ['background', 'Background tab'],
  ['other-pane', 'Other pane'], ['new-window', 'New window'],
] as const;
export type ResultDestination = (typeof resultDestinations)[number][0];
export type ResultLocation = { kind: 'heading' | 'block'; id: string }
  | ({ kind: 'symbol'; id: string } & OccurrenceAnchor);
export interface ResultFile {
  path: string;
  location?: ResultLocation;
  pane?: number;
}

export type ResultPreview = { kind: 'text'; text: string } | { kind: 'image' | 'audio' | 'video'; url: string };

export interface PaletteEntry {
  id: string;
  title: string;
  detail: string;
  icon: typeof Search;
  run: () => void | boolean | Promise<void | boolean>;
  shortcut?: string;
  keywords?: string;
  category?: string;
  unavailable?: string;
  editorOnly?: boolean;
  shortcutEligible?: boolean;
  nameable?: 'project' | 'profile';
  file?: ResultFile;
  folder?: string;
  searchPath?: string;
  aliases?: readonly string[];
  recency?: number;
}

export interface PaletteNoteResults {
  title: string;
  entries: PaletteEntry[];
  empty: string;
  notice?: string;
}

export type CommandReference = Pick<PaletteEntry, 'id' | 'title'>;
export interface NoteCreationRule {
  pattern: string;
  folder: string;
  reopen: boolean;
}

export const canSetNoteCreationRule = (id: string) => id === 'new' || id.startsWith('create-from-template:');

export function noteCreationRulePath(rule: NoteCreationRule, now: Date) {
  const name = rule.pattern.replace(/{{\s*(date|time)(?:\s*:\s*([^{}\r\n]+))?\s*}}/g,
    (_, token: string, format?: string) => formatLocalDate(now, format?.trim() || (token === 'date' ? 'YYYY-MM-DD' : 'HH-mm')));
  return newNotePath(name, portableFolder(rule.folder));
}

export interface NamedCommand extends CommandReference {
  source: CommandReference;
  project?: string | null;
  noteRule?: NoteCreationRule;
}

export const namedCommandsStorageKey = 'lode.named-commands.v1';

export function loadNamedCommands(): NamedCommand[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(namedCommandsStorageKey) ?? '[]');
    if (!Array.isArray(stored)) return [];
    const commands = new Map<string, NamedCommand>();
    for (const item of stored) {
      if (!item || typeof item.id !== 'string' || !/^named-[\da-f-]{36}$/.test(item.id) ||
        typeof item.title !== 'string' || !item.title.trim() || typeof item.source?.id !== 'string' ||
        typeof item.source.title !== 'string' || item.project != null && typeof item.project !== 'string') continue;
      const rule = item.noteRule;
      if (rule != null && (!canSetNoteCreationRule(item.source.id) || item.project === undefined ||
        typeof rule.pattern !== 'string' || !rule.pattern.trim() || typeof rule.folder !== 'string' ||
        typeof rule.reopen !== 'boolean')) continue;
      commands.set(item.id, item);
    }
    return [...commands.values()];
  } catch { return []; }
}

export function saveNamedCommands(commands: NamedCommand[]) {
  localStorage.setItem(namedCommandsStorageKey, JSON.stringify(commands));
}

export interface CommandActivity {
  pinned: CommandReference[];
  recent: CommandReference[];
}

export const commandActivityStorageKey = 'lode.command-activity.v1';
const recentLimit = 8;

function readReferences(value: unknown, limit = Infinity): CommandReference[] {
  if (!Array.isArray(value)) return [];
  const entries = new Map<string, CommandReference>();
  for (const item of value) {
    if (!item || typeof item.id !== 'string' || typeof item.title !== 'string' || entries.has(item.id)) continue;
    entries.set(item.id, { id: item.id, title: item.title });
    if (entries.size >= limit) break;
  }
  return [...entries.values()];
}

export function loadCommandActivity(): CommandActivity {
  try {
    const stored = JSON.parse(localStorage.getItem(commandActivityStorageKey) ?? 'null');
    return { pinned: readReferences(stored?.pinned), recent: readReferences(stored?.recent, recentLimit) };
  } catch { return { pinned: [], recent: [] }; }
}

export function saveCommandActivity(activity: CommandActivity) {
  try { localStorage.setItem(commandActivityStorageKey, JSON.stringify(activity)); }
  catch { /* Keep command activity available for the current session. */ }
}

export function recordCommand(recent: CommandReference[], { id, title }: CommandReference) {
  return [{ id, title }, ...recent.filter((entry) => entry.id !== id)].slice(0, recentLimit);
}

function matchWord(text: string, word: string) {
  const start = text.indexOf(word);
  if (start >= 0) return start === 0 ? 60 : 45 - Math.min(start, 16);

  let position = 0;
  let gaps = 0;
  for (const letter of word) {
    const next = text.indexOf(letter, position);
    if (next === -1) return -1;
    gaps += next - position;
    position = next + 1;
  }
  return Math.max(1, 18 - gaps);
}

export function rankEntries<Entry extends Pick<PaletteEntry, 'title' | 'detail' | 'keywords'>>(entries: readonly Entry[], term: string) {
  const words = term.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [...entries];
  return entries.flatMap((entry) => {
    const title = entry.title.toLocaleLowerCase();
    const context = `${entry.detail} ${entry.keywords ?? ''}`.toLocaleLowerCase();
    let score = 0;
    for (const word of words) {
      const match = matchWord(title, word);
      if (match < 0 && !context.includes(word)) return [];
      score += match < 0 ? 1 : match;
    }
    return [{ entry, score }];
  }).sort((a, b) => b.score - a.score).map(({ entry }) => entry);
}

const searchText = (value: string) => value.toLocaleLowerCase().normalize('NFC');

export function paletteMatchScore(entry: PaletteEntry, term: string) {
  const query = searchText(term.trim());
  if (!query) return 0;
  const title = searchText(entry.title);
  const path = searchText(entry.file?.path ?? entry.folder ?? entry.searchPath ?? '');
  const aliases = (entry.aliases ?? []).map(searchText);
  if (title === query) return 1200;
  if (path === query || path.replace(/\.md$/, '') === query) return 1100;
  if (aliases.includes(query)) return 1000;

  const segments = path.split('/').filter(Boolean);
  const context = searchText(`${entry.detail} ${entry.keywords ?? ''}`);
  const words = query.split(/[\s/]+/).filter(Boolean);
  if (!words.length) return 0;
  let total = 0;
  for (const word of words) {
    let score = Math.max(0, matchWord(title, word)) * 4;
    for (const alias of aliases) score = Math.max(score, matchWord(alias, word) * 3);
    for (const segment of segments) score = Math.max(score, segment === word ? 195 : matchWord(segment, word) * 2);
    if (!score && context.includes(word)) score = 12;
    if (!score) return 0;
    total += score;
  }
  return total / words.length + (title.startsWith(query) ? 400 : path.includes(query) ? 280 : 0);
}

export function rankPaletteEntries(entries: readonly PaletteEntry[], term: string, matchesText?: (entry: PaletteEntry) => boolean) {
  const query = term.trim();
  return entries.flatMap((entry) => {
    const score = paletteMatchScore(entry, query);
    return !query || score ? [{ entry, score }]
      : matchesText?.(entry) ? [{ entry: { ...entry, detail: `Text match · ${entry.detail}` }, score: 1 }] : [];
  }).sort((a, b) => b.score - a.score || (b.entry.recency ?? 0) - (a.entry.recency ?? 0)).map(({ entry }) => entry);
}
