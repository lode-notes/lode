import { parseDocument } from 'yaml';
import { isMarkdown, noteTitle } from '../paths';
import { noteProperties } from '../frontmatter';
import type { SearchDocument } from '../vault-search';
import { dataviewFields } from './dataview';

export const baseDefaults = 'filters: file.ext == "md"\nviews:\n  - type: table\n    name: Table\n    order:\n      - file.name\n';
export const baseLayouts = ['table', 'list', 'cards', 'kanban'] as const;
export type BaseLayout = typeof baseLayouts[number];
export type BaseValue = string | number | boolean | null | BaseValue[];
export type RawConfig = Record<string, unknown>;
export interface BaseView {
  type: string;
  name: string;
  order: string[];
  config: RawConfig;
}
export interface BaseDefinition {
  config: RawConfig;
  views: BaseView[];
}

export function record(value: unknown): RawConfig {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as RawConfig : {};
}

export function parseBase(source: string): BaseDefinition {
  if (source.length > 512 * 1024) throw new Error('Bases can be up to 512 KiB.');
  const yaml = parseDocument(source.replace(/^\uFEFF/u, ''), { logLevel: 'silent' });
  if (yaml.errors.length) throw new Error(yaml.errors[0].message);
  const data: unknown = yaml.toJS({ maxAliasCount: 0 });
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('A base must be a YAML mapping.');
  const config = record(data);
  if (!Array.isArray(config.views) || !config.views.length) throw new Error('A base needs at least one view.');
  const names = new Set<string>();
  const views = config.views.map((entry, index): BaseView => {
    const view = record(entry);
    if (typeof view.type !== 'string') throw new Error('View ' + (index + 1) + ' needs a type.');
    const name = typeof view.name === 'string' && view.name.trim() ? view.name : 'View ' + (index + 1);
    if (names.has(name)) throw new Error('View names must be unique: ' + name);
    names.add(name);
    const order = Array.isArray(view.order) ? view.order.filter((key): key is string => typeof key === 'string') : ['file.name'];
    return { type: view.type, name, order: [...new Set(order)], config: view };
  });
  return { config, views };
}

export function propertyName(column: string) {
  if (/^(?:file|formula)\./u.test(column)) return;
  return column.replace(/^note\./u, '');
}

export function columnTitle(base: BaseDefinition, column: string) {
  const config = record(base.config.properties);
  const display = record(config[column] ?? config[column.replace(/^note\./u, '')]).displayName;
  if (typeof display === 'string' && display.trim()) return display;
  if (column === 'file.name') return 'Name';
  return column.replace(/^(?:note|file|formula)\./u, '');
}

export interface BaseRow {
  path: string;
  name: string;
  document: SearchDocument;
  properties: ReturnType<typeof noteProperties>;
  data: ReadonlyMap<string, BaseValue>;
  dataview: boolean | 'task';
}

export function baseRow(document: SearchDocument, dataview: BaseRow['dataview'] = false): BaseRow {
  const properties = noteProperties(isMarkdown(document.path) ? document.source ?? '' : '');
  const data = dataview && isMarkdown(document.path) ? dataviewFields(document.source ?? '', dataview !== 'task') : new Map();
  for (const field of properties.fields) data.set(field.name, field.data);
  return { path: document.path, name: noteTitle(document.path), document, properties,
    data, dataview };
}

export function baseRows(documents: readonly SearchDocument[], previous: ReadonlyMap<string, BaseRow> = new Map(), dataview: BaseRow['dataview'] = false) {
  const rows = new Map<string, BaseRow>();
  for (const document of documents) {
    const old = previous.get(document.path);
    rows.set(document.path, old?.document === document && old.dataview === dataview ? old
      : old && old.document.source === document.source && old.dataview === dataview
        ? { ...old, document } : baseRow(document, dataview));
  }
  return rows;
}

export function propertyInventory(rows: Iterable<BaseRow>) {
  const entries = new Map<string, { name: string; paths: string[]; types: Set<string> }>();
  for (const row of rows) {
    for (const { name, value } of row.properties.fields) {
      const entry = entries.get(name) ?? { name, paths: [], types: new Set<string>() };
      entry.paths.push(row.path);
      entry.types.add(value?.type ?? 'complex');
      entries.set(name, entry);
    }
  }
  return [...entries.values()].sort((a, b) => a.name.localeCompare(b.name));
}

export function updateBaseView(source: string, index: number, changes: RawConfig, formula?: { name: string; expression: string }, baseChanges?: RawConfig) {
  return editBase(source, (doc) => {
    for (const [field, value] of Object.entries(changes)) {
      const path = ['views', index, field];
      if (value === undefined) doc.deleteIn(path);
      else doc.setIn(path, value);
    }
    if (formula) doc.setIn(['formulas', formula.name], formula.expression);
    for (const [field, value] of Object.entries(baseChanges ?? {})) {
      if (value === undefined) doc.deleteIn([field]);
      else if (field === 'summaries') for (const [name, expression] of Object.entries(record(value))) doc.setIn([field, name], expression);
      else doc.setIn([field], value);
    }
  });
}

export function editBase(source: string, change: (doc: ReturnType<typeof parseDocument>) => void) {
  parseBase(source);
  const newline = /\r\n/u.test(source) ? '\r\n' : '\n';
  const bom = source.startsWith('\ufeff') ? '\ufeff' : '';
  const doc = parseDocument(source.slice(bom.length));
  change(doc);
  const next = bom + doc.toString({ lineWidth: 0 }).replace(/\n/gu, newline);
  parseBase(next);
  return next;
}
