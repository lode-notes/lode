import { parser, TaskList } from '@lezer/markdown';
import { frontmatter } from '../frontmatter';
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

export function dataviewFields(source: string) {
  const body = source.slice(frontmatter(source)?.end ?? 0);
  const fields = new Map<string, BaseValue>();
  const add = (key: string, value: string) => {
    const name = key.trim();
    if (/^[\p{L}\p{N}_][\p{L}\p{N}_ -]*$/u.test(name)) fields.set(name, inlineValue(value));
  };
  if (!body.includes('::')) return fields;
  markdown.parse(body).iterate({ enter(node) {
    if (node.name !== 'Paragraph' && node.name !== 'Task') return;
    const text = body.slice(node.from, node.to);
    const ignored: { from: number; to: number }[] = [];
    node.node.cursor().iterate((child) => {
      if (child.name === 'InlineCode' || child.name === 'CodeBlock' || child.name === 'HTMLTag') {
        ignored.push({ from: child.from - node.from, to: child.to - node.from });
        return false;
      }
    });
    const available = (index: number) => !ignored.some(({ from, to }) => index >= from && index < to);
    for (const match of text.matchAll(/^[ \t]*(?:>[ \t]*)?([\p{L}\p{N}_][\p{L}\p{N}_ -]*?)::[ \t]*(.*?)$/gmu)) {
      if (available(match.index)) add(match[1], match[2]);
    }
    for (const match of text.matchAll(/\[([\p{L}\p{N}_][\p{L}\p{N}_ -]*?)::((?:\[\[[^\r\n]*?\]\]|[^\]\r\n])*)\]|\(([\p{L}\p{N}_][\p{L}\p{N}_ -]*?)::([^\r\n)]*)\)/gu)) {
      if (available(match.index)) add(match[1] ?? match[3], match[2] ?? match[4]);
    }
  } });
  return fields;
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

export function parseDataview(text: string): BaseDefinition {
  const query = text.trim();
  if (query.length > 32_000) throw new Error('Dataview queries can be up to 32,000 characters.');
  const start = /^(TABLE|LIST)\b(?:\s+WITHOUT\s+ID\b)?/iu.exec(query);
  if (!start) throw new Error('This block supports Dataview TABLE and LIST queries.');
  const body = query.slice(start[0].length).trim();
  const commands = splitPoints(body, /(?:FROM|WHERE|SORT|GROUP\s+BY|LIMIT|FLATTEN)\b/iyu);
  const hideName = /\bWITHOUT\s+ID$/iu.test(start[0]);
  const order = hideName ? [] : ['file.name'];
  const formulas: RawConfig = Object.create(null);
  const properties: RawConfig = Object.create(null);
  const filters: string[] = [];
  const type = start[1].toLowerCase();
  const view: RawConfig = { type, name: 'Dataview', order, hideName };
  const sort: { property: string; direction: string }[] = [];
  let sequence = 0;
  const column = (expression: string) => {
    if (!expression.trim()) throw new Error('Enter a Dataview expression.');
    if (/^(?:(?:note|file)\.)?[\p{L}_][\p{L}\p{N}_]*$/u.test(expression) && !/^(?:true|false|null)$/u.test(expression)) return expression;
    const name = 'column_' + ++sequence;
    formulas[name] = expression;
    return 'formula.' + name;
  };
  for (const item of fields(body.slice(0, commands[0]?.from))) {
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
      case 'WHERE': filters.push(value); break;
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
  view.sort = sort;
  const config = { language: 'dataview', filters: { and: filters }, formulas, properties, views: [view] };
  return { config, views: [{ type, name: 'Dataview', order, config: view }] };
}
