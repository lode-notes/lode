import { parser, TaskList } from '@lezer/markdown';
import type { SyntaxNode } from '@lezer/common';
import { frontmatter } from '../frontmatter';
import { noteRevision } from '../vault-search';
import type { SearchDocument } from '../vault-search';
import type { BaseDefinition, BaseValue, RawConfig } from './model';

const markdown = parser.configure([TaskList]);

function inlineValue(text: string): BaseValue {
  const value = text.trim();
  if (!value || value === 'null') return null;
  if (/^(?:true|false)$/iu.test(value)) return value.toLowerCase() === 'true';
  if (/^[+-]?\d+(?:\.\d+)?$/u.test(value) && Number.isFinite(Number(value))) return Number(value);
  const quoted = /^(['"])(.*)\1$/u.exec(value);
  return quoted ? quoted[2] : value;
}

const taskMarker = /^\[([^\s\[\]\\]| )\](?=[ \t]|$)/u;
const taskDates: Record<string, string> = { '📅': 'due', '🗓': 'due', '✅': 'completion', '➕': 'created', '🛫': 'start', '⏳': 'scheduled' };

function taskAt(node: SyntaxNode, source: string) {
  if (node.name !== 'Task' && node.name !== 'Paragraph') return;
  if (node.parent?.name !== 'ListItem') return;
  const mark = node.prevSibling;
  if (mark?.name !== 'ListMark' || !/^[ \t]+$/u.test(source.slice(mark.to, node.from))) return;
  const status = taskMarker.exec(source.slice(node.from, node.from + 4).split(/\r?\n/u, 1)[0])?.[1];
  if (status?.length === 1) return status;
}

function readInlineFields(node: SyntaxNode, body: string, fields: Map<string, BaseValue>, start = node.from, task = false) {
  const text = body.slice(start, node.to);
  const ignored: { from: number; to: number }[] = [];
  node.cursor().iterate((child) => {
    if (child.name === 'InlineCode' || child.name === 'CodeBlock' || child.name === 'HTMLTag' || child.name === 'Comment') {
      ignored.push({ from: child.from - start, to: child.to - start });
      return false;
    }
  });
  const add = (index: number, key: string, value: string) => {
    if (!ignored.some(({ from, to }) => index >= from && index < to)) fields.set(key.trim(), inlineValue(value));
  };
  for (const match of text.matchAll(/^[ \t]*(?:>[ \t]*)?([\p{L}\p{N}_][\p{L}\p{N}_ -]*?)::[ \t]*(.*?)$/gmu)) {
    add(match.index, match[1], match[2]);
  }
  if (task) {
    for (const match of text.matchAll(/([📅🗓✅➕🛫⏳])\uFE0F?\s*(\d{4}-\d{2}-\d{2})(?!\d)/gu)) add(match.index, taskDates[match[1]], match[2]);
  }
  for (const match of text.matchAll(/\[([\p{L}\p{N}_][\p{L}\p{N}_ -]*?)::((?:\[\[[^\r\n]*?\]\]|[^\]\r\n])*)\]|\(([\p{L}\p{N}_][\p{L}\p{N}_ -]*?)::([^\r\n)]*)\)/gu)) {
    add(match.index, match[1] ?? match[3], match[2] ?? match[4]);
  }
}

export function dataviewFields(source: string, includeTasks = true) {
  const body = source.slice(frontmatter(source)?.end ?? 0);
  const fields = new Map<string, BaseValue>();
  if (!body.includes('::')) return fields;
  markdown.parse(body).iterate({ enter(node) {
    if (node.name !== 'Paragraph' && node.name !== 'Task') return;
    if (includeTasks || !taskAt(node.node, body)) readInlineFields(node.node, body, fields);
  } });
  return fields;
}

export interface DataviewTask {
  readonly offset: number;
  readonly text: string;
  readonly completed: boolean;
  readonly fields: ReadonlyMap<string, BaseValue>;
}

const tasksByRevision = new WeakMap<object, { source: string; tasks: readonly DataviewTask[] }>();

export function dataviewTasksForDocument(document: SearchDocument): readonly DataviewTask[] {
  const source = document.source ?? '';
  const revision = document[noteRevision];
  const key = revision?.source === source ? revision : document;
  const cached = tasksByRevision.get(key);
  if (cached?.source === source) return cached.tasks;
  const tasks = dataviewTasks(source);
  tasksByRevision.set(key, { source, tasks });
  return tasks;
}

export function dataviewTasks(source: string): DataviewTask[] {
  const start = frontmatter(source)?.end ?? 0;
  const body = source.slice(start);
  if (!body.includes('[')) return [];
  const tasks: DataviewTask[] = [];
  const parents: { end: number; fields: Map<string, BaseValue> }[] = [];
  const newlines = source.matchAll(/\r\n?|\n/gu);
  let newline = newlines.next();
  let line = 0;
  markdown.parse(body).iterate({ enter(node) {
    const status = taskAt(node.node, body);
    if (!status) return;
    const content = node.from + 3;
    const offset = start + node.from + 1;
    const text = body.slice(content, node.to).replace(/\r?\n[\t >]*/gu, '\n').trim();
    const completed = /^[xX]$/u.test(status);
    const fields = new Map<string, BaseValue>();
    readInlineFields(node.node, body, fields, content, true);
    const annotated = fields.size > 0;
    while (!newline.done && newline.value.index < offset) {
      line++;
      newline = newlines.next();
    }
    while (parents.length && parents.at(-1)!.end <= node.from) parents.pop();
    const parent = parents.at(-1)?.fields.get('line') ?? null;
    if (!completed) for (const ancestor of parents) ancestor.fields.set('fullyCompleted', false);
    for (const [name, value] of Object.entries({
      status, checked: status !== ' ', completed, fullyCompleted: completed, text, visual: text, line, parent,
      task: true, annotated, lineCount: text.split('\n').length,
    })) fields.set(name, value);
    parents.push({ end: node.node.parent!.to, fields });
    tasks.push({ offset, text, completed, fields });
  } });
  return tasks;
}

interface Split { from: number; to: number; name: string }

function splitPoints(source: string, token: RegExp): Split[] {
  const points: Split[] = [];
  let depth = 0;
  let quote = '';
  for (let position = 0; position < source.length; position++) {
    const char = source[position];
    if (quote) {
      if (char === '\\') position++;
      else if (char === quote) quote = '';
      continue;
    }
    if (char === '"' || char === "'") quote = char;
    else if (char === '(' || char === '[') depth++;
    else if (char === ')' || char === ']') depth--;
    else if (!depth && (!position || !/[\p{L}\p{N}_.]/u.test(source[position - 1]) || char === ',')) {
      token.lastIndex = position;
      const match = token.exec(source);
      if (!match) continue;
      points.push({ from: position, to: token.lastIndex, name: match[0].toUpperCase().replace(/\s+/gu, ' ') });
      position = token.lastIndex - 1;
    }
  }
  if (quote || depth) throw new Error('Close the quoted text or group in the Dataview query.');
  return points;
}

function fields(source: string) {
  return [{ to: 0 }, ...splitPoints(source, /,/gyu)].map(({ to }, index, list) =>
    source.slice(to, index + 1 < list.length ? list[index + 1].to - 1 : undefined).trim()).filter(Boolean);
}

function sourceFilter(source: string) {
  const tokens = /\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|#([\p{L}\p{N}_/-]+)|\[\[([^\]]+)\]\]|(\band\b|\bor\b|\bnot\b|[!()-]))/iyu;
  const pieces: string[] = [];
  while (tokens.lastIndex < source.length) {
    const match = tokens.exec(source);
    if (!match) throw new Error('Dataview FROM supports quoted folders, tags, and wiki links combined with AND or OR.');
    const [, double, single, tag, link, operator] = match;
    if (tag !== undefined) pieces.push('file.hasTag(' + JSON.stringify(tag) + ')');
    else if (link !== undefined) pieces.push('file.hasLink(' + JSON.stringify(link) + ')');
    else if (operator) pieces.push(operator === '-' ? '!' : operator);
    else pieces.push('file.inFolder(' + JSON.stringify((double ?? single).replace(/\\(["'\\])/gu, '$1')) + ')');
  }
  return pieces.join(' ');
}

function dataviewExpression(expression: string) {
  const dateCall = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|(?<![\p{L}\p{N}_$.])date\s*\(\s*(today|now|yesterday|tomorrow|\d{4}-\d{2}-\d{2})\s*\)/giu;
  return expression.replace(dateCall, (match, literal: string | undefined) => {
    if (!literal) return match;
    switch (literal.toLowerCase()) {
      case 'today': return 'today()';
      case 'now': return 'now()';
      case 'yesterday': return '(today() - "1d")';
      case 'tomorrow': return '(today() + "1d")';
      default: return `date("${literal}")`;
    }
  });
}

export function parseDataview(text: string): BaseDefinition {
  const query = text.trim();
  if (query.length > 32_000) throw new Error('Dataview queries can be up to 32,000 characters.');
  const start = /^(?:(TABLE|LIST)\b(?:\s+WITHOUT\s+ID\b)?|(TASK|CALENDAR)\b)/iu.exec(query);
  if (!start) throw new Error('This block supports Dataview TABLE, LIST, TASK, and CALENDAR queries.');
  const body = query.slice(start[0].length).trim();
  const commands = splitPoints(body, /(?:FROM|WHERE|SORT|GROUP\s+BY|LIMIT|FLATTEN)\b/iyu);
  const hideName = /\bWITHOUT\s+ID$/iu.test(start[0]);
  const type = (start[1] ?? start[2]).toLowerCase();
  const order = hideName || type === 'task' || type === 'calendar' ? [] : ['file.name'];
  const formulas: RawConfig = Object.create(null);
  const properties: RawConfig = Object.create(null);
  const filters: string[] = [];
  const where: string[] = [];
  const view: RawConfig = { type, name: 'Dataview', order, hideName };
  const sort: { property: string; direction: string }[] = [];
  let sequence = 0;
  const column = (expression: string) => {
    if (!expression.trim()) throw new Error('Enter a Dataview expression.');
    if (/^(?:(?:note|file)\.)?[\p{L}_][\p{L}\p{N}_]*$/u.test(expression) && !/^(?:true|false|null)$/u.test(expression)) return expression;
    const name = 'column_' + ++sequence;
    formulas[name] = dataviewExpression(expression);
    return 'formula.' + name;
  };
  const header = body.slice(0, commands[0]?.from).trim();
  if (type === 'calendar') view.date = column(header || 'file.day');
  if (type === 'task' && header) throw new Error('Enter Dataview clauses directly after TASK.');
  for (const item of type === 'table' || type === 'list' ? fields(header) : []) {
    const alias = splitPoints(item, /AS\b/iyu).at(-1);
    const expression = item.slice(0, alias?.from).trim();
    const key = column(expression);
    const label = alias ? item.slice(alias.to).trim().replace(/^["']|["']$/gu, '') : expression;
    properties[key] = { displayName: label };
    if (!order.includes(key)) order.push(key);
  }
  for (let index = 0; index < commands.length; index++) {
    const command = commands[index];
    const value = body.slice(command.to, commands[index + 1]?.from).trim();
    if (!value) throw new Error('Enter a value for ' + command.name + '.');
    switch (command.name) {
      case 'FROM': filters.push(sourceFilter(value)); break;
      case 'WHERE': (type === 'task' ? where : filters).push(dataviewExpression(value)); break;
      case 'SORT':
        for (const entry of fields(value)) {
          const rule = /^(.*?)(?:\s+(ASC|DESC))?$/iu.exec(entry)!;
          sort.push({ property: column(rule[1]), direction: rule[2] ?? 'ASC' });
        }
        break;
      case 'GROUP BY': {
        const alias = splitPoints(value, /AS\b/iyu).at(-1);
        view.groupBy = { property: column(value.slice(0, alias?.from).trim()) };
        break;
      }
      case 'LIMIT':
        if (!/^\d+$/u.test(value)) throw new Error('Use a whole number for Dataview LIMIT.');
        view.limit = Number(value);
        break;
      default: throw new Error('Unsupported Dataview command ' + command.name + '.');
    }
  }
  if (type === 'task') view.filters = { and: where };
  view.sort = sort;
  const config = { language: 'dataview', filters: { and: filters }, formulas, properties, views: [view] };
  return { config, views: [{ type, name: 'Dataview', order, config: view }] };
}
