import { shiftDay } from '../../lib/journal';
import { tagKey, tagName } from '../../lib/note-tags';
import { templateDate } from '../../lib/templates';
import { taskPriorities, taskStatuses } from './metadata';
import { taskDate } from './recurrence';
import type { PlannedTask } from './tasks';
import { compareTasks } from './timeline';

type Filter = (task: PlannedTask, blocked: ReadonlyMap<PlannedTask, string>) => boolean;
type Value = (task: PlannedTask) => string | number | undefined;
const folder = (path: string) => path.slice(0, Math.max(0, path.lastIndexOf('/')));
const filename = (path: string) => path.slice(path.lastIndexOf('/') + 1);
const dateFields = {
  due: (task: PlannedTask) => task.due,
  scheduled: (task: PlannedTask) => task.scheduled,
  start: (task: PlannedTask) => task.start,
  done: (task: PlannedTask) => task.completed,
  created: (task: PlannedTask) => task.parts.fields.created,
};
const values: Record<string, Value> = {
  ...dateFields,
  description: (task) => task.title,
  path: (task) => task.path,
  folder: (task) => folder(task.path),
  filename: (task) => filename(task.path),
  priority: (task) => taskPriorities.findIndex(({ id }) => id === task.priority),
  status: (task) => taskStatuses.findIndex(({ id }) => id === task.status),
};
const dateNames = 'due|scheduled|start|done|created';
const dateName = (name: string) => dateFields[name as keyof typeof dateFields];
const dateFilter = new RegExp('^(' + dateNames + '|happens) (?:(on or before|on or after|before|after|on) )?(.+)$', 'iu');
const datePresence = new RegExp('^(has|no) (' + dateNames + ') date$', 'iu');

function queryDate(input: string, today: string) {
  if (taskDate(input)) return input;
  if (input === 'today') return today;
  const relative = /^(?:in (\d{1,5}) days?|(\d{1,5}) days? ago)$/u.exec(input);
  const shift = input === 'yesterday' ? -1 : input === 'tomorrow' ? 1 :
    relative ? relative[1] ? Number(relative[1]) : -Number(relative[2]) : undefined;
  const date = taskDate(today);
  if (date && shift !== undefined) {
    const shifted = templateDate(shiftDay(date, shift));
    if (taskDate(shifted)) return shifted;
  }
  throw new Error('Use a date like 2026-12-31, today, tomorrow, or in 7 days.');
}

function testDate(date: string | undefined, mode: string | undefined, boundary: string) {
  if (!date) return false;
  if (mode === 'before') return date < boundary;
  if (mode === 'after') return date > boundary;
  if (mode === 'on or before') return date <= boundary;
  if (mode === 'on or after') return date >= boundary;
  return date === boundary;
}

function filterLine(line: string, origin: string, today: string): Filter {
  const text = line.toLowerCase();
  switch (text) {
    case 'not done': return (task) => !task.checked;
    case 'done': return (task) => task.checked;
    case 'in progress': return (task) => task.status === 'doing';
    case 'is blocked': return (task, blocked) => blocked.has(task);
    case 'is not blocked': return (task, blocked) => !blocked.has(task);
    case 'is recurring': return (task) => Boolean(task.repeat);
    case 'is not recurring': return (task) => !task.repeat;
    case 'overdue': return (task) => !task.checked && Boolean(task.due && task.due < today);
    case 'path here': return (task) => task.path === origin;
    case 'folder here': return (task) => folder(task.path) === folder(origin);
  }
  const presence = datePresence.exec(text);
  if (presence) return (task) => Boolean(dateName(presence[2])(task)) === (presence[1] === 'has');
  const date = dateFilter.exec(text);
  if (date) {
    const [, field, mode, raw] = date;
    const boundary = queryDate(raw, today);
    return field === 'happens'
      ? (task) => [task.due, task.scheduled, task.start].some((value) => testDate(value, mode, boundary))
      : (task) => testDate(dateName(field)(task), mode, boundary);
  }
  const priority = /^priority is (highest|high|medium|normal|low|lowest)$/u.exec(text);
  if (priority) return (task) => task.priority === priority[1];
  const includes = /^(description|path|folder|filename|tags?) (includes?|does not include) (.+)$/u.exec(text);
  if (includes) {
    const [, field, action, needle] = includes;
    const positive = action !== 'does not include';
    if (field === 'tag' || field === 'tags') {
      const name = tagName(needle);
      if (!name) throw new Error('Enter a tag like #work or #work/review.');
      const key = tagKey(name);
      return (task) => task.tags.some((tag) => tag === key || tag.startsWith(key + '/')) === positive;
    }
    return (task) => String(values[field](task)).toLowerCase().includes(needle) === positive;
  }
  throw new Error('Unknown task query instruction: ' + line);
}

function compareValues(left: ReturnType<Value>, right: ReturnType<Value>, reverse: boolean) {
  if (left === right) return 0;
  if (left === undefined) return 1;
  if (right === undefined) return -1;
  const result = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right));
  return reverse ? -result : result;
}

function groupLabel(field: string, task: PlannedTask) {
  if (field === 'priority') return taskPriorities[values.priority(task) as number].label;
  if (field === 'status') return taskStatuses[values.status(task) as number].label;
  if (field === 'folder') return folder(task.path) || 'Project root';
  return String(values[field](task) ?? 'No date');
}

export function parseTaskQuery(source: string, origin: string, today = templateDate(new Date())) {
  const filters: Filter[] = [];
  const sorts: { value: Value; reverse: boolean }[] = [];
  let group: { field: string; reverse: boolean } | undefined;
  let limit: number | undefined;
  const lines = source.split(/\r?\n/u);
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    try {
      const sort = /^sort by (\w+)( reverse)?$/iu.exec(line);
      const grouping = /^group by (\w+)( reverse)?$/iu.exec(line);
      const cap = /^limit (?:to )?(\d+)(?: tasks?)?$/iu.exec(line);
      if (sort && Object.hasOwn(values, sort[1].toLowerCase())) {
        sorts.push({ value: values[sort[1].toLowerCase()], reverse: Boolean(sort[2]) });
      } else if (grouping && /^(?:path|folder|filename|status|priority|due|scheduled|start|done|created)$/iu.test(grouping[1])) {
        if (group) throw new Error('Use one group by instruction per query.');
        group = { field: grouping[1].toLowerCase(), reverse: Boolean(grouping[2]) };
      } else if (cap) {
        limit = Number(cap[1]);
        if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('Enter a positive whole number for the task limit.');
      } else {
        filters.push(filterLine(line, origin, today));
      }
    } catch (error) {
      throw new Error('Line ' + (index + 1) + ' · ' + (error instanceof Error ? error.message : String(error)));
    }
  }

  return (tasks: readonly PlannedTask[], blocked: ReadonlyMap<PlannedTask, string>) => {
    const matches = tasks.filter((task) => filters.every((filter) => filter(task, blocked))).sort((left, right) => {
      for (const { value, reverse } of sorts) {
        const result = compareValues(value(left), value(right), reverse);
        if (result) return result;
      }
      return compareTasks(left, right);
    }).slice(0, limit);
    if (!group) return [{ label: '', tasks: matches }];
    const { field, reverse } = group;
    const groups = new Map<ReturnType<Value>, PlannedTask[]>();
    for (const task of matches) {
      const key = values[field](task);
      const entries = groups.get(key);
      if (entries) entries.push(task);
      else groups.set(key, [task]);
    }
    return [...groups].sort(([left], [right]) => compareValues(left, right, reverse))
      .map(([key, tasks]) => ({ key, label: groupLabel(field, tasks[0]), tasks }));
  };
}
