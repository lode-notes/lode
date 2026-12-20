import { templateDate } from './templates';
import { defaultJournal, journalTokens } from './built-in-settings';
import type { JournalKind, JournalLocation } from './built-in-settings';
import { newNotePath } from './paths';

export type { JournalKind } from './built-in-settings';

export function timestampedName(now: Date) {
  const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map((part) => String(part).padStart(2, '0')).join('');
  return `${templateDate(now)} ${time}`;
}

export function calendarDate(year: number, month: number, day: number) {
  const date = new Date(0);
  date.setFullYear(year, month, day);
  date.setHours(12, 0, 0, 0);
  return date;
}

export function shiftDay(date: Date, days: number) {
  return calendarDate(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

const escapeRegex = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function journalFields(path: string, location: JournalLocation) {
  const parts = location.pattern.split(journalTokens).map((part, index) => index % 2
    ? `(?<${part}>\\d{${part === 'year' ? 4 : 2}})` : escapeRegex(part));
  const folder = location.folder ? escapeRegex(location.folder) + '/' : '';
  return new RegExp(`^${folder}${parts.join('')}\\.md$`, 'i').exec(path)?.groups;
}

function dateFromIso(value: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match || Number(match[1]) < 1) return;
  const [, year, month, day] = match;
  const date = calendarDate(Number(year), Number(month) - 1, Number(day));
  if (templateDate(date) === value) return date;
}

export function shiftJournalDate(kind: JournalKind, date: Date, offset: number) {
  if (kind === 'monthly') return calendarDate(date.getFullYear(), date.getMonth() + offset, 1);
  if (kind === 'yearly') return calendarDate(date.getFullYear() + offset, 0, 1);
  return shiftDay(date, offset * (kind === 'weekly' ? 7 : 1));
}

export function parseJournalDate(input: string, kind: JournalKind, today = new Date()) {
  const value = input.trim().toLowerCase().replace(/\s+/g, ' ');
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return dateFromIso(value);
  if (kind === 'monthly' && /^\d{4}-\d{2}$/.test(value)) return dateFromIso(`${value}-01`);
  if (kind === 'yearly' && /^\d{4}$/.test(value)) return dateFromIso(`${value}-01-01`);
  const offsets = new Map([
    ['yesterday', -1], ['today', 0], ['tomorrow', 1],
    ['last week', -7], ['this week', 0], ['next week', 7],
  ]);
  let days = offsets.get(value);
  if (days === undefined) {
    const signed = /^([+-]\d+)\s*(d|w|days?|weeks?)$/.exec(value);
    const past = /^(\d+) (days?|weeks?) ago$/.exec(value);
    const future = /^in (\d+) (days?|weeks?)$/.exec(value);
    const relative = signed ?? past ?? future;
    if (!relative) return;
    days = Number(relative[1]) * (relative[2].startsWith('w') ? 7 : 1) * (past ? -1 : 1);
  }
  const date = shiftDay(today, days);
  const year = date.getFullYear();
  if (year >= 1 && year <= 9999) return date;
}

function weekStart(date: Date) {
  return shiftDay(date, -((date.getDay() + 6) % 7));
}

export function journalNote(kind: JournalKind, day: Date, location = defaultJournal[kind]) {
  const format = (parts: Record<string, string>) => location.pattern.replace(journalTokens, (_, field: string) => parts[field]);
  if (kind !== 'weekly') {
    const date = kind === 'daily' ? day : shiftJournalDate(kind, day, 0);
    const [year, month, dayOfMonth] = templateDate(date).split('-');
    const title = format({ year, month, day: dayOfMonth });
    const sections = kind === 'daily' ? '## Notes\n\n' : '## Review\n\n## Plan\n\n';
    return { path: newNotePath(title, location.folder), title, date, markdown: `# ${title}\n\n${sections}` };
  }
  const date = weekStart(day);
  const year = shiftDay(date, 3).getFullYear();
  const firstWeek = weekStart(calendarDate(year, 0, 4));
  const week = 1 + Math.round((date.getTime() - firstWeek.getTime()) / (7 * 86_400_000));
  const weekNumber = String(week).padStart(2, '0');
  const title = format({ year: String(year).padStart(4, '0'), week: weekNumber });
  return { path: newNotePath(title, location.folder), title, weekNumber, date, markdown: `# ${title}\n\n## Priorities\n\n## Notes\n\n` };
}

export function journalNoteDate(kind: JournalKind, path: string, location = defaultJournal[kind]) {
  const fields = journalFields(path, location);
  if (!fields) return;
  if (kind !== 'weekly') return dateFromIso(`${fields.year}-${fields.month ?? '01'}-${fields.day ?? '01'}`);
  const year = Number(fields.year);
  const week = Number(fields.week);
  if (!year || week < 1 || week > 53) return;
  const monday = shiftDay(weekStart(calendarDate(year, 0, 4)), (week - 1) * 7);
  if (journalNote('weekly', monday, location).path.toLowerCase() === path.toLowerCase()) return monday;
}

export function monthWeeks(month: Date, firstDay = 1) {
  const first = calendarDate(month.getFullYear(), month.getMonth(), 1);
  const start = shiftDay(first, -((first.getDay() + 7 - firstDay) % 7));
  const last = calendarDate(first.getFullYear(), first.getMonth() + 1, 0);
  const rows: Date[][] = [];
  for (let monday = start; monday <= last; monday = shiftDay(monday, 7)) {
    rows.push(Array.from({ length: 7 }, (_, day) => shiftDay(monday, day)));
  }
  return rows;
}
