import { newNotePath, parentPath, portableFolder } from './paths';


export interface JournalLocation { folder: string; pattern: string; template: string }
export const journalKinds = ['daily', 'weekly', 'monthly', 'yearly'] as const;
export type JournalKind = typeof journalKinds[number];
export type JournalSettings = Record<JournalKind, JournalLocation> & { firstDay: number };
export type RelationshipFields = Record<'up' | 'down' | 'prev' | 'next' | 'same', string>;

export const journalLabels: Record<JournalKind, string> = { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' };
export const defaultJournal: JournalSettings = {
  daily: { folder: 'Daily', pattern: '{year}-{month}-{day}', template: '' },
  weekly: { folder: 'Weekly', pattern: '{year}-W{week}', template: '' },
  monthly: { folder: 'Monthly', pattern: '{year}-{month}', template: '' },
  yearly: { folder: 'Yearly', pattern: '{year}', template: '' },
  firstDay: 1,
};
export const defaultRelations: RelationshipFields = { up: 'up', down: 'down', prev: 'prev', next: 'next', same: 'same' };
const defaults = {
  journal: defaultJournal,
  relationships: defaultRelations,
};
export type SettingsKind = keyof typeof defaults;
export type BuiltInSettings = typeof defaults;
export const builtInSettingsPrefix = 'lode.built-in-settings.v1.';
const storageKey = (project: string | null, kind: SettingsKind) => builtInSettingsPrefix + JSON.stringify([project, kind]);

export const journalTokens = /\{([^{}]+)\}/g;
export const journalFields: Record<JournalKind, readonly string[]> = {
  daily: ['year', 'month', 'day'],
  weekly: ['year', 'week'],
  monthly: ['year', 'month'],
  yearly: ['year'],
};

export function validateJournalLocation(kind: JournalKind, location: JournalLocation): JournalLocation {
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

function validate(kind: SettingsKind, settings: BuiltInSettings[SettingsKind]) {
  if (kind === 'journal') {
    const journal = settings as JournalSettings;
    const locations = Object.fromEntries(journalKinds.map((period) => [period, validateJournalLocation(period, journal[period])]));
    const { firstDay } = journal;
    return { ...locations, firstDay: Number.isInteger(firstDay) && firstDay >= 0 && firstDay <= 6 ? firstDay : defaultJournal.firstDay } as JournalSettings;
  }
  return settings;
}

export function loadBuiltInSettings<K extends SettingsKind>(project: string | null, kind: K): BuiltInSettings[K] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(project, kind)) ?? 'null');
    const value = kind === 'journal' && record(saved) ? { ...defaultJournal, ...saved } : saved;
    if (shapedLike(value, defaults[kind])) return validate(kind, value as BuiltInSettings[K]) as BuiltInSettings[K];
  } catch { /* Use the built-in defaults if storage is unavailable. */ }
  return structuredClone(defaults[kind]);
}

export function saveBuiltInSettings<K extends SettingsKind>(project: string | null, kind: K, value: BuiltInSettings[K]) {
  if (!shapedLike(value, defaults[kind])) throw new Error('Complete the required settings.');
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
