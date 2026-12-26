export const largeNoteBytes = 1_000_000;
export const backupIntervals = [
  [10, '10 minutes'], [15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [360, '6 hours'], [720, '12 hours'],
  [1440, '1 day'], [4320, '3 days'], [10080, '1 week'], [20160, '2 weeks'], [43200, '1 month'],
] as const;

export type BackupTier = 'small' | 'large';
export interface BackupRule {
  copies: number;
  trigger: 'interval' | 'changes';
  minutes: number;
  characters: number;
}

export type BackupSettings = Record<BackupTier, BackupRule> & { retentionDays: number };

const defaults: BackupSettings = {
  retentionDays: 0,
  small: { copies: 3, trigger: 'interval', minutes: 1440, characters: 1000 },
  large: { copies: 1, trigger: 'interval', minutes: 10080, characters: 1000 },
};

export const backupStorageKey = 'lode.backups.v1';

function readRule(value: Partial<BackupRule> | undefined, fallback: BackupRule): BackupRule {
  return {
    copies: value?.copies !== undefined && Number.isSafeInteger(value.copies) && value.copies >= 0 ? value.copies : fallback.copies,
    trigger: value?.trigger === 'changes' ? 'changes' : 'interval',
    minutes: backupIntervals.find(([minutes]) => minutes === value?.minutes)?.[0] ?? fallback.minutes,
    characters: value?.characters !== undefined && Number.isSafeInteger(value.characters) && value.characters > 0 ? value.characters : fallback.characters,
  };
}

export function normalizeBackupSettings(value: unknown): BackupSettings {
  const saved = value as Partial<BackupSettings> | null;
  const retentionDays = saved?.retentionDays ?? 0;
  return {
    small: readRule(saved?.small, defaults.small), large: readRule(saved?.large, defaults.large),
    retentionDays: Number.isSafeInteger(retentionDays) && retentionDays > 0 ? retentionDays : 0,
  };
}

export function shortensSnapshotRetention(next: number, previous: number) {
  return next > 0 && (previous === 0 || next < previous);
}

export function snapshotCutoff(days: number) {
  return days ? Date.now() - days * 86_400_000 : -Infinity;
}

export function loadBackupSettings(): BackupSettings {
  try { return normalizeBackupSettings(JSON.parse(localStorage.getItem(backupStorageKey) ?? 'null')); }
  catch { return defaults; }
}

export function saveBackupSettings(settings: BackupSettings) {
  try { localStorage.setItem(backupStorageKey, JSON.stringify(settings)); }
  catch { /* Keep the settings for this session. */ }
}

export function backupTier(bytes: number): BackupTier {
  return bytes < largeNoteBytes ? 'small' : 'large';
}

export function backupDue(rule: BackupRule, since: number, changes: number, now = Date.now()) {
  return rule.copies > 0 && changes > 0 && (rule.trigger === 'interval' ? now - since >= rule.minutes * 60_000 : changes >= rule.characters);
}

export function characterCount(text: string) {
  return text.length - (text.match(/[\uD800-\uDBFF][\uDC00-\uDFFF]/g)?.length ?? 0);
}

const splitsCharacter = (text: string, offset: number) => (text.codePointAt(offset - 1) ?? 0) > 0xffff;

export function charactersChanged(before: string, after: string) {
  let start = 0;
  let oldEnd = before.length;
  let newEnd = after.length;
  while (start < oldEnd && start < newEnd && before[start] === after[start]) start++;
  if (splitsCharacter(before, start) || splitsCharacter(after, start)) start--;
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd--;
    newEnd--;
  }
  if (splitsCharacter(before, oldEnd) || splitsCharacter(after, newEnd)) {
    oldEnd++;
    newEnd++;
  }
  return characterCount(before.slice(start, oldEnd)) + characterCount(after.slice(start, newEnd));
}
