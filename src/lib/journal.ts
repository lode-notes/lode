import { templateDate } from './templates';

export type JournalKind = 'daily' | 'weekly';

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

export function dailyNoteDate(path: string) {
  const match = /^Daily\/(\d{4})-(\d{2})-(\d{2})\.md$/i.exec(path);
  if (!match || Number(match[1]) < 1) return;
  const [, year, month, day] = match;
  const date = calendarDate(Number(year), Number(month) - 1, Number(day));
  if (templateDate(date) === `${year}-${month}-${day}`) return date;
}

export function parseJournalDate(input: string, today = new Date()) {
  const value = input.trim().toLowerCase().replace(/\s+/g, ' ');
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return dailyNoteDate(`Daily/${value}.md`);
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

export function journalNote(kind: JournalKind, day: Date) {
  if (kind === 'daily') {
    const title = templateDate(day);
    return { path: `Daily/${title}.md`, title, date: day, markdown: `# ${title}\n\n## Notes\n\n` };
  }
  const date = weekStart(day);
  const year = shiftDay(date, 3).getFullYear();
  const firstWeek = weekStart(calendarDate(year, 0, 4));
  const week = 1 + Math.round((date.getTime() - firstWeek.getTime()) / (7 * 86_400_000));
  const title = `${String(year).padStart(4, '0')}-W${String(week).padStart(2, '0')}`;
  return { path: `Weekly/${title}.md`, title, date, markdown: `# ${title}\n\n## Priorities\n\n## Notes\n\n` };
}

export function weeklyNoteDate(path: string) {
  const match = /^Weekly\/(\d{4})-W(\d{2})\.md$/i.exec(path);
  if (!match) return;
  const year = Number(match[1]);
  const week = Number(match[2]);
  if (!year || week < 1 || week > 53) return;
  const monday = shiftDay(weekStart(calendarDate(year, 0, 4)), (week - 1) * 7);
  if (journalNote('weekly', monday).path.toLowerCase() === path.toLowerCase()) return monday;
}

export function monthWeeks(month: Date) {
  const first = calendarDate(month.getFullYear(), month.getMonth(), 1);
  const start = weekStart(first);
  const last = calendarDate(first.getFullYear(), first.getMonth() + 1, 0);
  const rows: Date[][] = [];
  for (let monday = start; monday <= last; monday = shiftDay(monday, 7)) {
    rows.push(Array.from({ length: 7 }, (_, day) => shiftDay(monday, day)));
  }
  return rows;
}
