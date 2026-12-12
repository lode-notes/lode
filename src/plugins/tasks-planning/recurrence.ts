import { calendarDate, shiftDay } from '../../lib/journal';
import { templateDate } from '../../lib/templates';

export const repeatPresets = ['every day', 'every weekday', 'every week', 'every 2 weeks', 'every month',
  'every month on the last day', 'every year'] as const;

const weekdays = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
type Rule = { interval: number; unit: 'day' | 'week' | 'month' | 'year'; whenDone: boolean;
  days?: number[]; monthDay?: number | 'last' };

export function taskDate(input: string | undefined | null) {
  const parsed = input && /^(\d{4})-(\d{2})-(\d{2})$/u.exec(input);
  if (!parsed || parsed[1] === '0000') return;
  const date = calendarDate(Number(parsed[1]), Number(parsed[2]) - 1, Number(parsed[3]));
  return templateDate(date) === input ? date : undefined;
}

function weekdaysOf(input: string) {
  const parts = input.trim().split(/\s*(?:,|\band\b)\s*/u).filter(Boolean);
  if (!parts.length) return;
  const days = parts.map((part) => weekdays.findIndex((day) => part === day || part === day.slice(0, 3)));
  return days.includes(-1) ? undefined : [...new Set(days)];
}

export function parseRepeat(input: string): Rule | undefined {
  const normalized = input.toLowerCase().trim().replace(/\s+/gu, ' ');
  if (!normalized) return;
  const whenDone = normalized.endsWith(' when done');
  const text = whenDone ? normalized.slice(0, -10) : normalized;
  const match = /^every (?:(\d{1,3}) )?(day|week|month|year|weekday)s?(?: on (.+))?$/u.exec(text);
  if (!match) {
    const days = text.startsWith('every ') && weekdaysOf(text.slice(6));
    if (days) return { unit: 'week', days, interval: 1, whenDone };
    return;
  }
  const [, count, unit, qualifier] = match;
  const interval = count === undefined ? 1 : Number(count);
  if (!interval || interval > 365) return;
  if (unit === 'weekday') return !qualifier && interval === 1 ? { unit: 'week', days: [1, 2, 3, 4, 5], interval, whenDone } : undefined;
  if (unit === 'week' && qualifier) {
    const days = weekdaysOf(qualifier);
    return days ? { unit, days, interval, whenDone } : undefined;
  }
  if (unit === 'month' && qualifier) {
    if (/^(?:the )?last day$/u.test(qualifier)) return { unit, interval, whenDone, monthDay: 'last' };
    const day = /^(?:the )?(\d{1,2})(?:st|nd|rd|th)?(?: day)?$/u.exec(qualifier);
    const number = day ? Number(day[1]) : 0;
    return number >= 1 && number <= 31 ? { unit, interval, whenDone, monthDay: number } : undefined;
  }
  return qualifier ? undefined : { unit: unit as Rule['unit'], interval, whenDone };
}

function monthOccurrence(date: Date, months: number, day: Rule['monthDay'] = date.getDate()) {
  const month = calendarDate(date.getFullYear(), date.getMonth() + months, 1);
  const last = calendarDate(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return calendarDate(month.getFullYear(), month.getMonth(), day === 'last' ? last : Math.min(day, last));
}

function nextDate(date: Date, rule: Rule) {
  if (rule.days) {
    const weekDay = (day: number) => (day + 6) % 7;
    const start = weekDay(date.getDay());
    const days = rule.days.map(weekDay).sort((left, right) => left - right);
    const later = days.find((day) => day > start);
    return shiftDay(date, later === undefined ? 7 * rule.interval + days[0] - start : later - start);
  }
  if (rule.unit === 'month' && rule.monthDay) {
    const current = monthOccurrence(date, 0, rule.monthDay);
    if (current > date) return current;
  }
  if (rule.unit === 'month' || rule.unit === 'year') {
    return monthOccurrence(date, rule.interval * (rule.unit === 'year' ? 12 : 1), rule.monthDay);
  }
  return shiftDay(date, rule.interval * (rule.unit === 'week' ? 7 : 1));
}

export interface TaskDates { due?: string; scheduled?: string; start?: string }

export function nextOccurrence(dates: TaskDates, repeat: string, done: string): TaskDates {
  const rule = parseRepeat(repeat);
  const completion = taskDate(done);
  if (!rule) throw new Error('This repeat rule is unsupported. Edit the recurrence before completing the task.');
  if (!completion) throw new Error('Use a valid completion date.');
  const anchor = taskDate(dates.due) ?? taskDate(dates.scheduled) ?? taskDate(dates.start) ?? completion;
  const next = nextDate(rule.whenDone ? completion : anchor, rule);
  const relative = (value: string | undefined) => {
    const old = taskDate(value);
    if (!old) return;
    const days = Math.round((old.getTime() - anchor.getTime()) / 86_400_000);
    const shifted = shiftDay(next, days);
    if (shifted.getFullYear() < 1 || shifted.getFullYear() > 9999) throw new Error('The next occurrence is outside the supported date range.');
    return templateDate(shifted);
  };
  if (next.getFullYear() > 9999) throw new Error('The next occurrence is outside the supported date range.');
  if (!dates.due && !dates.scheduled && !dates.start) return { due: templateDate(next) };
  return { due: relative(dates.due), scheduled: relative(dates.scheduled), start: relative(dates.start) };
}
