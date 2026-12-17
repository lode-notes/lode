import { newNotePath, parentPath } from './paths';
import { portableFolder } from './watched-folder';
import type { OrphanFilter } from '../plugins/visual-workspace/graph';

export const plannerViews = ['inbox', 'calendar', 'agenda', 'board'] as const;
export const reviewPresets = ['frequent', 'balanced', 'relaxed'] as const;

export interface JournalLocation { folder: string; pattern: string; template: string }
export type JournalSettings = Record<'daily' | 'weekly', JournalLocation>;
export interface TaskSettings { inbox: string; view: typeof plannerViews[number]; weekStart: number }
export interface FlashcardSettings { newLimit: number; reviewLimit: number; preset: typeof reviewPresets[number] }
export interface PublishProfile { name: string; title: string; notes: string[]; images: boolean }
export interface GraphFilters { query: string; tags: boolean; attachments: boolean; orphans: OrphanFilter; hops: number }
export interface SavedGraphView extends GraphFilters { name: string }
export interface VisualSettings { grouping: string; filters: GraphFilters; views: SavedGraphView[] }
export type RelationshipFields = Record<'up' | 'down' | 'prev' | 'next' | 'same', string>;

export const defaultJournal: JournalSettings = {
  daily: { folder: 'Daily', pattern: '{year}-{month}-{day}', template: '' },
  weekly: { folder: 'Weekly', pattern: '{year}-W{week}', template: '' },
};
export const defaultTasks: TaskSettings = { inbox: 'Task Inbox.md', view: 'inbox', weekStart: 1 };
export const defaultFlashcards: FlashcardSettings = { newLimit: 0, reviewLimit: 0, preset: 'balanced' };
export const defaultGraphFilters: GraphFilters = { query: '', tags: false, attachments: false, orphans: 'all', hops: 1 };
export const defaultRelations: RelationshipFields = { up: 'up', down: 'down', prev: 'prev', next: 'next', same: 'same' };
const defaults = {
  journal: defaultJournal, tasks: defaultTasks, flashcards: defaultFlashcards, publish: [] as PublishProfile[],
  visual: { grouping: 'status', filters: defaultGraphFilters, views: [] } as VisualSettings,
  relationships: defaultRelations,
};
export type SettingsKind = keyof typeof defaults;
export type BuiltInSettings = typeof defaults;
export const builtInSettingsPrefix = 'lode.built-in-settings.v1.';
const storageKey = (project: string | null, kind: SettingsKind) => builtInSettingsPrefix + JSON.stringify([project, kind]);

export const journalTokens = /\{([^{}]+)\}/g;
const journalFields = { daily: ['year', 'month', 'day'], weekly: ['year', 'week'] };

export function validateJournalLocation(kind: keyof JournalSettings, location: JournalLocation): JournalLocation {
  const folder = portableFolder(location.folder);
  const pattern = location.pattern.trim();
  const fields = [...pattern.matchAll(journalTokens)].map((match) => match[1]);
  if (fields.length !== journalFields[kind].length || !journalFields[kind].every((field) => fields.includes(field)) ||
      /[{}]/.test(pattern.replace(journalTokens, '')) || /\.md$/i.test(pattern)) {
    throw new Error('Use each date placeholder once, without a .md extension.');
  }
  newNotePath(pattern.replace(journalTokens, (_, field: string) => field === 'year' ? '2026' : '01'), folder);
  return { folder, pattern, template: location.template.trim() ? settingsNotePath(location.template) : '' };
}

const record = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

function shapedLike(value: unknown, example: unknown): boolean {
  if (Array.isArray(example)) return Array.isArray(value) && value.every((item) => shapedLike(item, example[0]));
  if (record(example)) return record(value) && Object.entries(example).every(([key, field]) => shapedLike(value[key], field));
  return typeof value === typeof example;
}

const shapes = {
  ...defaults,
  publish: [{ name: '', title: '', notes: [''], images: false }],
  visual: { ...defaults.visual, views: [{ name: '', ...defaultGraphFilters }] },
};

function bounded(value: number, from: number, to: number) {
  return Number.isInteger(value) && value >= from && value <= to;
}

function validate(kind: SettingsKind, settings: BuiltInSettings[SettingsKind]) {
  if (kind === 'journal') {
    const journal = settings as JournalSettings;
    return { daily: validateJournalLocation('daily', journal.daily), weekly: validateJournalLocation('weekly', journal.weekly) };
  }
  if (kind === 'tasks') {
    const tasks = settings as TaskSettings;
    if (!plannerViews.includes(tasks.view) || !bounded(tasks.weekStart, 0, 6)) throw new Error('Choose valid task planner settings.');
    return { ...tasks, inbox: settingsNotePath(tasks.inbox) };
  }
  if (kind === 'flashcards') {
    const flashcards = settings as FlashcardSettings;
    if (!reviewPresets.includes(flashcards.preset) || !bounded(flashcards.newLimit, 0, 10000) || !bounded(flashcards.reviewLimit, 0, 10000)) {
      throw new Error('Choose a preset and limits between 0 and 10,000.');
    }
  }
  if (kind === 'visual') {
    const { filters, views } = settings as VisualSettings;
    if ([filters, ...views].some(({ orphans, hops }) => !['all', 'hide', 'only'].includes(orphans) || !bounded(hops, 1, 5))) {
      throw new Error('Choose a valid graph filter and between one and five hops.');
    }
  }
  return settings;
}

export function loadBuiltInSettings<K extends SettingsKind>(project: string | null, kind: K): BuiltInSettings[K] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(project, kind)) ?? 'null');
    if (shapedLike(saved, shapes[kind])) return validate(kind, saved as BuiltInSettings[K]) as BuiltInSettings[K];
  } catch { /* Use the built-in defaults if storage is unavailable. */ }
  return structuredClone(defaults[kind]);
}

export function saveBuiltInSettings<K extends SettingsKind>(project: string | null, kind: K, value: BuiltInSettings[K]) {
  if (!shapedLike(value, shapes[kind])) throw new Error('Complete the required settings.');
  localStorage.setItem(storageKey(project, kind), JSON.stringify(validate(kind, value)));
}

export function settingsNotePath(input: string) {
  const path = input.trim();
  const folder = portableFolder(parentPath(path));
  const name = path.slice(folder ? folder.length + 1 : 0);
  if (!/\.md$/iu.test(name) || newNotePath(name, folder) !== path.replace(/\.md$/iu, '.md')) {
    throw new Error('Enter a project-relative Markdown note path ending in .md.');
  }
  return path;
}
