import { fileName, parentPath, isMarkdown, pathInFolder } from '../paths';
import type { VaultLink } from '../paths';
import { baseText, compareBase, compileExpression, evaluate, isEmpty, scalar } from './expression';
import type { BaseFunctions, Namespace } from './expression';
import { propertyName, record } from './model';
import type { BaseDefinition, BaseRow, BaseValue, BaseView } from './model';

type Lookup = Parameters<typeof evaluate>[1];
type Predicate = (lookup: Lookup) => boolean;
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
  resolve?: (path: string, link: VaultLink) => string | undefined;
  functions?: BaseFunctions;
}

export interface EvaluatedRow {
  row: BaseRow;
  get: (name: string) => BaseValue;
  errors: Map<string, string>;
}
export interface EvaluatedGroup {
  value: BaseValue;
  rows: EvaluatedRow[];
  summaries: Map<string, string>;
}

export const summaryNames = ['Count', 'Empty', 'Filled', 'Unique', 'Sum', 'Average', 'Min', 'Max', 'Median',
  'Stddev', 'Range', 'Earliest', 'Latest', 'Checked', 'Unchecked'] as const;

function fileNamespace(row: BaseRow, env: BaseEnvironment): Namespace {
  const { path, name, document, data } = row;
  const folder = parentPath(path);
  const filename = fileName(path);
  const dot = filename.lastIndexOf('.');
  const tags = (document.tags ?? []).map((tag) => '#' + tag);
  const links = () => (env.links?.(path) ?? []).flatMap((link) => {
    const target = env.resolve?.(path, link);
    return target ? [target] : [];
  });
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
        case 'ctime': case 'cday': return document.createdAt === undefined ? null : new Date(document.createdAt).toISOString().slice(0, key === 'cday' ? 10 : undefined);
        case 'mtime': case 'mday': return document.modifiedAt === undefined ? null : new Date(document.modifiedAt).toISOString().slice(0, key === 'mday' ? 10 : undefined);
        case 'size': return document.source === undefined ? null : new TextEncoder().encode(document.source).byteLength;
        case 'properties': return { kind: 'note', get: (property) => data.get(property) ?? null };
        default: throw new Error('Unsupported file property ' + key + '.');
      }
    },
    call(method, args) {
      const text = (arg: BaseValue) => baseText(arg).replace(/^!?\[\[|\]\]$/gu, '').split('|')[0];
      switch (method) {
        case 'inFolder': return args.some((arg) => { const name = text(arg).replace(/^\/|\/$/gu, ''); return !name || folder === name || pathInFolder(path, name); });
        case 'hasTag': return args.some((arg) => {
          const tag = '#' + text(arg).replace(/^#/u, '').toLowerCase();
          return tags.some((value) => value.toLowerCase() === tag || value.toLowerCase().startsWith(tag + '/'));
        });
        case 'hasLink': return args.some((arg) => {
          const target = env.resolve?.(path, { target: text(arg), wiki: true }) ?? text(arg);
          return links().includes(target);
        });
        case 'hasProperty': return args.some((arg) => data.has(text(arg)));
        default: throw new Error('Unsupported file method ' + method + '().');
      }
    },
  };
}

function formulaMap(object: unknown) {
  return new Map(Object.entries(record(object)).map(([name, source]): [string, Expression] => {
    if (typeof source !== 'string') throw new Error('Formula “' + name + '” must be an expression.');
    try { return [name, compileExpression(source)]; }
    catch (error) { throw new Error('Formula “' + name + '”: ' + (error instanceof Error ? error.message : String(error))); }
  }));
}

function rowValues(row: BaseRow, formulas: ReadonlyMap<string, Expression>, env: BaseEnvironment) {
  const cached = new Map<string, BaseValue>();
  const visiting = new Set<string>();
  const file = fileNamespace(row, env);
  const note: Namespace = { kind: 'note', get: (name) => row.data.get(name) ?? null };
  const formula: Namespace = { kind: 'formula', get: (name) => {
    if (cached.has(name)) return cached.get(name)!;
    if (visiting.has(name) || visiting.size >= 32) throw new Error('Circular or excessively nested formula “' + name + '”.');
    const expression = formulas.get(name);
    if (!expression) throw new Error('Unknown formula “' + name + '”.');
    visiting.add(name);
    try {
      const result = scalar(evaluate(expression, lookup, env.functions));
      if (typeof result === 'string' && result.length > 50_000) throw new Error('Formula text is too long.');
      cached.set(name, result);
      return result;
    } finally { visiting.delete(name); }
  } };
  const lookup: Lookup = (name) => name === 'file' ? file : name === 'note' ? note : name === 'formula' ? formula : note.get(name);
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
  return { lookup, item: { row, get, errors } satisfies EvaluatedRow };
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
    case 'median': return num.length ? (num[middle] + num[Math.ceil(num.length / 2) - 1]) / 2 : null;
    case 'stddev': return num.length ? Math.sqrt(num.reduce((total, value) => total + (value - sum / num.length) ** 2, 0) / num.length) : null;
    case 'range': {
      if (num.length) return num[num.length - 1] - num[0];
      const dates = filled.flatMap((value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/u.test(value) ? [Date.parse(value)] : []).filter(Number.isFinite).sort((a, b) => a - b);
      return dates.length ? (dates[dates.length - 1] - dates[0]) / 86_400_000 + ' days' : null;
    }
    case 'earliest': case 'latest': {
      const dates = filled.filter((value): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/u.test(value)).sort();
      return (name.toLowerCase() === 'earliest' ? dates[0] : dates.at(-1)) ?? null;
    }
    default: throw new Error('Unknown summary “' + name + '”.');
  }
}

export function evaluateBase(rows: Iterable<BaseRow>, base: BaseDefinition, view: BaseView, env: BaseEnvironment = {}) {
  if (!['table', 'list', 'cards'].includes(view.type)) throw new Error('Unsupported view type “' + view.type + '”. Choose a table, list, or cards view.');
  const formulas = formulaMap(base.config.formulas);
  const custom = formulaMap(base.config.summaries);
  const global = compileFilter(base.config.filters, 0, env.functions);
  const local = compileFilter(view.config.filters, 0, env.functions);
  const matches: EvaluatedRow[] = [];
  for (const row of rows) {
    if (base.config.language === 'dataview' && !isMarkdown(row.path)) continue;
    const { lookup, item } = rowValues(row, formulas, env);
    if (global(lookup) && local(lookup)) matches.push(item);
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
    return compareBase(left.row.path, right.row.path);
  });
  const grouped = sortRules([view.config.groupBy])[0];
  const groupOrder = Array.isArray(view.config.groupOrder) ? view.config.groupOrder.map((value) => JSON.stringify(value)) : undefined;
  const groups = new Map<string, EvaluatedGroup>();
  for (const item of matches) {
    const value = grouped ? item.get(grouped.property) : null;
    const key = JSON.stringify(value);
    if (grouped && groupOrder && !groupOrder.includes(key)) continue;
    const group = groups.get(key) ?? { value, rows: [], summaries: new Map<string, string>() };
    group.rows.push(item);
    groups.set(key, group);
  }
  let remaining = typeof view.config.limit === 'number' ? Math.max(0, Math.trunc(view.config.limit)) : Infinity;
  const sorted = [...groups.values()].sort((a, b) => {
    if (groupOrder) return groupOrder.indexOf(JSON.stringify(a.value)) - groupOrder.indexOf(JSON.stringify(b.value));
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
    if (remaining <= 0) return [];
    const items = group.rows.slice(0, remaining);
    remaining -= items.length;
    return [{ ...group, rows: items, summaries: grouped ? summary(items) : group.summaries }];
  });
  const items = visible.flatMap((group) => group.rows);
  return { groups: visible, count: items.length, grouped: Boolean(grouped), summary: summary(items) };
}
