import { fileName, parentPath, isMarkdown, pathInFolder } from '../paths';
import type { VaultLink } from '../paths';
import { asDate, baseText, compareBase, compileExpression, evaluate, isEmpty, scalar } from './expression';
import type { BaseFunctions, BaseLookup, Namespace, Value } from './expression';
import { baseLayouts, baseRow, propertyName, record } from './model';
import type { BaseDefinition, BaseRow, BaseValue, BaseView } from './model';
import { dataviewTasksForDocument } from './dataview';
import type { DataviewTask } from './dataview';

type Predicate = (lookup: BaseLookup) => boolean;
type Expression = ReturnType<typeof compileExpression>;

export function compileFilter(filter: unknown, depth = 0, functions?: BaseFunctions): Predicate {
  if (filter === undefined || filter === null) return () => true;
  if (depth > 24) throw new Error('The filter has too many nested groups.');
  if (typeof filter === 'string') {
    const expression = compileExpression(filter);
    return (lookup) => Boolean(scalar(evaluate(expression, lookup, functions)));
  }
  const groups = Object.entries(record(filter));
  if (groups.length !== 1 || !['and', 'or', 'not'].includes(groups[0][0])) throw new Error('Use one and, or, or not block in each filter group.');
  const [operator, children] = groups[0];
  const predicates = (Array.isArray(children) ? children : [children]).map((child) => compileFilter(child, depth + 1, functions));
  if (operator === 'and') return (lookup) => predicates.every((predicate) => predicate(lookup));
  if (operator === 'or') return (lookup) => predicates.some((predicate) => predicate(lookup));
  return (lookup) => !predicates.some((predicate) => predicate(lookup));
}

export interface BaseEnvironment {
  links?: (path: string) => readonly VaultLink[];
  embeds?: (path: string) => readonly VaultLink[];
  resolve?: (path: string, link: VaultLink) => string | undefined;
  functions?: BaseFunctions;
  origin?: string;
  search?: string;
}

export interface EvaluatedRow {
  row: BaseRow;
  get: (name: string) => BaseValue;
  errors: Map<string, string>;
  task?: DataviewTask;
  day?: string;
}
export interface EvaluatedGroup {
  value: BaseValue;
  rows: EvaluatedRow[];
  summaries: Map<string, string>;
}

export const summaryNames = ['Count', 'Empty', 'Filled', 'Unique', 'Sum', 'Average', 'Min', 'Max', 'Median',
  'Stddev', 'Range', 'Earliest', 'Latest', 'Checked', 'Unchecked'] as const;

function rowLinks(row: BaseRow, env: BaseEnvironment): readonly VaultLink[] {
  const properties = [...row.data.values()].flatMap((value) => Array.isArray(value) ? value : [value]);
  return [...(env.links?.(row.path) ?? row.document.links ?? []), ...properties.flatMap((value) =>
    typeof value === 'string' && /^!?\[\[[^\]]+\]\]$/u.test(value) ? [{ target: linkTarget(value), wiki: true }] : [])];
}

function fileNamespace(row: BaseRow, env: BaseEnvironment, backlinks: (path: string) => string[]): Namespace {
  const { path, name, document, data } = row;
  const folder = parentPath(path);
  const filename = fileName(path);
  const dot = filename.lastIndexOf('.');
  const tags = (document.tags ?? []).map((tag) => '#' + tag);
  const properties: Namespace = { kind: 'note', get: (key) => data.get(key) ?? null, call(method) {
    switch (method) {
      case 'isEmpty': return data.size === 0;
      case 'keys': return [...data.keys()];
      case 'values': return [...data.values()];
      default: throw new Error('Unsupported properties method ' + method + '().');
    }
  } };
  const links = (embedsOnly = false) => [...new Set((embedsOnly ? env.embeds?.(path) ?? [] : rowLinks(row, env)).flatMap((link) => {
    const target = env.resolve?.(path, link);
    return target ? [target] : [];
  }))];
  return {
    kind: 'file',
    get(key) {
      switch (key) {
        case 'name': return name;
        case 'basename': return dot > 0 ? filename.slice(0, dot) : filename;
        case 'path': case 'file': case 'link': return path;
        case 'folder': return folder;
        case 'ext': return dot > 0 ? filename.slice(dot + 1).toLowerCase() : '';
        case 'tags': return tags;
        case 'links': case 'outlinks': return links();
        case 'embeds': return links(true);
        case 'backlinks': return backlinks(path);
        case 'ctime': case 'cday': return document.createdAt === undefined ? null : new Date(document.createdAt).toISOString().slice(0, key === 'cday' ? 10 : undefined);
        case 'mtime': case 'mday': return document.modifiedAt === undefined ? null : new Date(document.modifiedAt).toISOString().slice(0, key === 'mday' ? 10 : undefined);
        case 'day': {
          for (const date of [name.match(/\d{4}-\d{2}-\d{2}/u)?.[0], data.get('date'), data.get('Date')]) {
            if (typeof date === 'string' && asDate(date)) return date.slice(0, 10);
          }
          return null;
        }
        case 'size': return document.source === undefined ? document.size ?? null : new TextEncoder().encode(document.source).byteLength;
        case 'properties': return properties;
        default: throw new Error('Unsupported file property ' + key + '.');
      }
    },
    call(method, args) {
      const text = (arg: Value) => baseText(scalar(arg));
      switch (method) {
        case 'asLink': return '[[' + path + (args.length && text(args[0]) ? '|' + text(args[0]) : '') + ']]';
        case 'inFolder': return args.some((arg) => { const name = text(arg).replace(/^\/|\/$/gu, ''); return !name || folder === name || pathInFolder(path, name); });
        case 'hasTag': return args.some((arg) => {
          const tag = '#' + text(arg).replace(/^#/u, '').toLowerCase();
          return tags.some((value) => value.toLowerCase() === tag || value.toLowerCase().startsWith(tag + '/'));
        });
        case 'hasLink': return args.some((arg) => {
          if (arg && typeof arg === 'object' && 'kind' in arg && arg.kind === 'file') return links().includes(baseText(scalar(arg.get('path'))));
          const target = env.resolve?.(path, { target: linkTarget(text(arg)), wiki: true }) ?? linkTarget(text(arg));
          return links().includes(target);
        });
        case 'hasProperty': return args.some((arg) => data.has(text(arg)));
        default: throw new Error('Unsupported file method ' + method + '().');
      }
    },
  };
}

const linkTarget = (value: string) => value.replace(/^!?\[\[|\]\]$/gu, '').split('|')[0];

function formulaMap(object: unknown) {
  return new Map(Object.entries(record(object)).map(([name, source]): [string, Expression] => {
    if (typeof source !== 'string') throw new Error('Formula “' + name + '” must be an expression.');
    try { return [name, compileExpression(source)]; }
    catch (error) { throw new Error('Formula “' + name + '”: ' + (error instanceof Error ? error.message : String(error))); }
  }));
}

function rowValues(row: BaseRow, formulas: ReadonlyMap<string, Expression>, env: BaseEnvironment,
  file: Namespace, origin: Namespace | null, resolveFile: (origin: string, link: string) => Namespace | null, task?: DataviewTask) {
  const cached = new Map<string, Value>();
  const visiting = new Set<string>();
  const note: Namespace = { kind: 'note', get: (name) => {
    if (task?.fields.has(name)) return task.fields.get(name)!;
    if (task && name === 'path') return row.path;
    return row.data.get(name) ?? null;
  } };
  const formula: Namespace = { kind: 'formula', get: (name) => {
    if (cached.has(name)) return cached.get(name)!;
    if (visiting.has(name) || visiting.size >= 32) throw new Error('Circular or excessively nested formula “' + name + '”.');
    const expression = formulas.get(name);
    if (!expression) throw new Error('Unknown formula “' + name + '”.');
    visiting.add(name);
    try {
      const result = evaluate(expression, lookup, env.functions);
      if (typeof result === 'string' && result.length > 50_000) throw new Error('Formula text is too long.');
      cached.set(name, result);
      return result;
    } finally { visiting.delete(name); }
  } };
  const lookup: BaseLookup = (name) => {
    switch (name) {
      case 'file': return file;
      case 'note': return note;
      case 'formula': return formula;
      case 'this': return origin;
      default: return note.get(name);
    }
  };
  lookup.file = (target) => resolveFile(row.path, target);
  const errors = new Map<string, string>();
  const get = (column: string) => {
    try {
      if (column.startsWith('file.')) return scalar(file.get(column.slice(5)));
      if (column.startsWith('formula.')) return scalar(formula.get(column.slice(8)));
      return scalar(note.get(propertyName(column) ?? column));
    } catch (error) {
      errors.set(column, error instanceof Error ? error.message : String(error));
      return null;
    }
  };
  const item: EvaluatedRow = { row, get, errors, task };
  return { lookup, item };
}

function sortRules(value: unknown) {
  return Array.isArray(value) ? value.flatMap((entry) => {
    const setting = record(entry);
    if (typeof setting.property !== 'string') return [];
    return [{ property: setting.property, direction: typeof setting.direction === 'string' && /^desc$/iu.test(setting.direction) ? -1 : 1 }];
  }) : [];
}

function aggregate(name: string, values: BaseValue[], custom: Map<string, Expression>, functions?: BaseFunctions): BaseValue {
  const formula = custom.get(name);
  if (formula) return scalar(evaluate(formula, (key) => key === 'values' ? values : null, functions));
  const filled = values.filter((value) => !isEmpty(value));
  const num = values.filter((value): value is number => typeof value === 'number').sort((a, b) => a - b);
  const sum = num.reduce((total, value) => total + value, 0);
  const middle = Math.floor(num.length / 2);
  switch (name.toLowerCase()) {
    case 'count': return values.length;
    case 'empty': return values.length - filled.length;
    case 'filled': return filled.length;
    case 'unique': return new Set(filled.map((value) => JSON.stringify(value))).size;
    case 'checked': return values.filter((value) => value === true).length;
    case 'unchecked': return values.filter((value) => value === false).length;
    case 'sum': return sum;
    case 'average': case 'mean': return num.length ? sum / num.length : null;
    case 'min': case 'lowest': return num[0] ?? null;
    case 'max': case 'highest': return num.at(-1) ?? null;
    case 'median': {
      if (!num.length) return null;
      const high = num[middle];
      if (num.length % 2) return high;
      const low = num[middle - 1];
      const total = low + high;
      return Number.isFinite(total) ? total / 2 : low / 2 + high / 2;
    }
    case 'stddev': return num.length ? Math.sqrt(num.reduce((total, value) => total + (value - sum / num.length) ** 2, 0) / num.length) : null;
    case 'range': case 'earliest': case 'latest': {
      const kind = name.toLowerCase();
      if (kind === 'range' && num.length) return num[num.length - 1] - num[0];
      const dates = filled.flatMap((value) => {
        if (typeof value !== 'string') return [];
        const date = asDate(value);
        if (!date) return [];
        // Count date-only values as full calendar days in summaries.
        return [{ value, time: value.length === 10 ? Date.parse(value) : +date }];
      }).sort((a, b) => a.time - b.time);
      if (!dates.length) return null;
      if (kind === 'range') return (dates[dates.length - 1].time - dates[0].time) / 86_400_000 + ' days';
      return (kind === 'earliest' ? dates[0] : dates[dates.length - 1]).value;
    }
    default: throw new Error('Unknown summary “' + name + '”.');
  }
}

export function evaluateBase(rows: Iterable<BaseRow>, base: BaseDefinition, view: BaseView, env: BaseEnvironment = {}) {
  const dataview = base.config.language === 'dataview';
  const tasks = dataview && view.type === 'task';
  const date = dataview && view.type === 'calendar' && typeof view.config.date === 'string' ? view.config.date : undefined;
  if (!tasks && !date && !baseLayouts.some((type) => type === view.type)) throw new Error('Unavailable layout “' + view.type + '”. Select another layout or enable the plugin that provides it.');
  const formulas = formulaMap(base.config.formulas);
  const custom = formulaMap(base.config.summaries);
  const global = compileFilter(base.config.filters, 0, env.functions);
  const local = compileFilter(view.config.filters, 0, env.functions);
  const byPath = new Map(Array.from(rows, (row) => [row.path, row]));
  let incoming: Map<string, string[]> | undefined;
  const backlinks = (path: string) => {
    if (!incoming) {
      incoming = new Map();
      for (const row of byPath.values()) {
        const links = new Set<string>();
        for (const link of rowLinks(row, env)) {
          const target = env.resolve?.(row.path, link);
          if (target) links.add(target);
        }
        for (const target of links) {
          const references = incoming.get(target) ?? [];
          references.push(row.path);
          incoming.set(target, references);
        }
      }
    }
    return incoming.get(path) ?? [];
  };
  const files = new Map<string, Namespace>();
  const fileFor = (row: BaseRow) => {
    const existing = files.get(row.path);
    if (existing) return existing;
    const file = fileNamespace(row, env, backlinks);
    files.set(row.path, file);
    return file;
  };
  const resolveFile = (origin: string, link: string) => {
    const target = linkTarget(link);
    if (!target) return null;
    const path = env.resolve?.(origin, { target, wiki: true }) ?? target;
    const row = byPath.get(path);
    return row ? fileFor(row) : null;
  };
  const originRow = env.origin ? byPath.get(env.origin) ?? baseRow({ path: env.origin }) : undefined;
  const originFile = originRow ? fileFor(originRow) : null;
  const origin: Namespace | null = originFile && { kind: 'note', get: (key) => key === 'file' ? originFile : originRow?.data.get(key) ?? null };
  const search = env.search?.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean) ?? [];
  const grouped = sortRules([view.config.groupBy])[0];
  const groupValues = new Map<string, BaseValue>();
  const manual = grouped && Array.isArray(view.config.groupOrder) ? view.config.groupOrder as BaseValue[] : undefined;
  for (const value of manual ?? []) groupValues.set(JSON.stringify(value), value);
  const matches: EvaluatedRow[] = [];
  for (const row of byPath.values()) {
    if (dataview && !isMarkdown(row.path)) continue;
    const file = fileFor(row);
    const page = rowValues(row, formulas, env, file, origin, resolveFile);
    if (!global(page.lookup)) continue;
    const entries = tasks ? dataviewTasksForDocument(row.document).map((task) =>
      rowValues(row, formulas, env, file, origin, resolveFile, task)) : [page];
    for (const { lookup, item } of entries) {
      if (!local(lookup)) continue;
      if (date) {
        const value = item.get(date);
        if (item.errors.has(date)) throw new Error(item.errors.get(date));
        if (typeof value !== 'string' || !asDate(value) || value.startsWith('0000')) continue;
        item.day = value.slice(0, 10);
      }
      if (grouped) {
        const value = item.get(grouped.property);
        groupValues.set(JSON.stringify(value), value);
      }
      if (search.length) {
        const text = view.order.map((column) => baseText(item.get(column))).join(' ').toLocaleLowerCase();
        if (!search.every((term) => text.includes(term))) continue;
      }
      matches.push(item);
    }
  }
  const rules = sortRules(view.config.sort);
  matches.sort((left, right) => {
    for (const { property, direction } of rules) {
      const a = left.get(property), b = right.get(property);
      if (a === null || b === null) { if (a !== b) return a === null ? 1 : -1; }
      else {
        const order = compareBase(a, b) * direction;
        if (order) return order;
      }
    }
    return compareBase(left.row.path, right.row.path) || (left.task?.offset ?? 0) - (right.task?.offset ?? 0);
  });
  const groupOrder = manual && new Map(manual.map((value, index) => [JSON.stringify(value), index]));
  const groups = new Map<string, EvaluatedGroup>();
  const emptyGroup = (value: BaseValue): EvaluatedGroup => ({ value, rows: [], summaries: new Map() });
  for (const value of manual ?? []) groups.set(JSON.stringify(value), emptyGroup(value));
  for (const item of matches) {
    const value = grouped ? item.get(grouped.property) : null;
    const key = JSON.stringify(value);
    if (groupOrder && !groupOrder.has(key)) continue;
    const group = groups.get(key) ?? emptyGroup(value);
    group.rows.push(item);
    groups.set(key, group);
  }
  let remaining = typeof view.config.limit === 'number' ? Math.max(0, Math.trunc(view.config.limit)) : Infinity;
  const sorted = [...groups.values()].sort((a, b) => {
    if (groupOrder) return groupOrder.get(JSON.stringify(a.value))! - groupOrder.get(JSON.stringify(b.value))!;
    return compareBase(a.value, b.value) * (grouped?.direction ?? 1);
  });
  const summary = (items: EvaluatedRow[]) => new Map(Object.entries(record(view.config.summaries)).flatMap(([column, name]) => {
    if (typeof name !== 'string') return [];
    try {
      const value = aggregate(name, items.map((item) => item.get(column)), custom, env.functions);
      return [[column, name + ': ' + (baseText(value) || '—')] as const];
    } catch (error) { return [[column, error instanceof Error ? error.message : String(error)] as const]; }
  }));
  const visible = sorted.flatMap((group) => {
    if (remaining <= 0 && group.rows.length && view.type !== 'kanban') return [];
    const items = group.rows.slice(0, remaining);
    remaining -= items.length;
    return [{ ...group, rows: items, summaries: grouped ? summary(items) : group.summaries }];
  });
  const items = visible.flatMap((group) => group.rows);
  return { groups: visible, groupValues: [...groupValues.values()], count: items.length, grouped: Boolean(grouped), summary: summary(items) };
}
