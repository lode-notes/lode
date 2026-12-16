import { taskDate } from './recurrence';
import { doingTaskComment } from '../../lib/markdown-tasks';

export const taskStatuses = [
  { id: 'todo', label: 'To do' }, { id: 'doing', label: 'In progress' }, { id: 'done', label: 'Done' },
] as const;
export type TaskStatus = typeof taskStatuses[number]['id'];
export const taskPriorities = [
  { id: 'highest', label: 'Highest', symbol: '🔺' }, { id: 'high', label: 'High', symbol: '⏫' },
  { id: 'medium', label: 'Medium', symbol: '🔼' }, { id: 'normal', label: 'Normal', symbol: '' },
  { id: 'low', label: 'Low', symbol: '🔽' }, { id: 'lowest', label: 'Lowest', symbol: '⏬' },
] as const;
export type TaskPriority = typeof taskPriorities[number]['id'];

const emojiFields = { '📅': 'due', '⏳': 'scheduled', '🛫': 'start', '✅': 'completion', '➕': 'created', '🔁': 'repeat', '❌': 'cancelled' } as const;
type Field = typeof emojiFields[keyof typeof emojiFields] | 'priority' | 'status' | 'spawned' | 'id' | 'dependencies' | 'extra';
export type TaskFields = Partial<Record<Field, string>>;
export interface TaskField { key: Field; value: string; from: number; to: number; raw: string; format: 'emoji' | 'inline' | 'comment' }
type Range = { from: number; to: number };
const priorityBySymbol = new Map<string, TaskPriority>(taskPriorities.filter(({ symbol }) => symbol).map(({ symbol, id }) => [symbol, id]));
const emojiByField = new Map<Field, string>(Object.entries(emojiFields).map(([mark, field]) => [field, mark]));
const tokenStart = /(?:\[(?:due|scheduled|start|completion|created|repeat|priority|cancelled)\s*::|<!--\s*lode-(?:task:|repeat)|📅|⏳|🛫|✅|➕|🔁|❌|🆔|⛔|🏁|🔺|⏫|🔼|🔽|⏬)/giu;
const blockId = /[ \t]+\^[\w-]+(?=[ \t]*$)/u;

export const validTaskId = (value: string) => /^[A-Za-z0-9_-]+$/u.test(value);

export function taskDependencyIds(value: string) {
  return value.split(',').map((id) => id.trim());
}

export function taskParts(body: string, base: number, protectedRanges: readonly Range[]) {
  const block = blockId.exec(body);
  const tailFrom = block?.index ?? body.trimEnd().length;
  const raw = body.slice(0, tailFrom);
  const positions = [...raw.matchAll(tokenStart)].filter(({ index }) =>
    (index === 0 || /[ \t]/u.test(raw[index - 1])) && !protectedRanges.some((range) => base + index >= range.from && base + index < range.to));
  const tokens: TaskField[] = [];
  for (const [position, match] of positions.entries()) {
    const from = match.index;
    const fragment = raw.slice(from, positions[position + 1]?.index).trimEnd();
    const [symbol] = match;
    const add = (key: Field, value: string, text: string, format: TaskField['format']) =>
      tokens.push({ key, value, from, to: from + text.length, raw: text, format });
    const inline = /^\[([a-z]+)\s*::\s*([^\]]*)\]/iu.exec(fragment);
    const comment = /^<!--\s*lode-(task:doing|repeat)\s*-->/u.exec(fragment);
    if (inline) {
      const key = inline[1].toLowerCase() as Field;
      const value = inline[2].trim();
      if (key === 'repeat' ? value : key === 'priority' ? taskPriorities.some(({ id }) => id === value.toLowerCase()) : taskDate(value)) {
        add(key, key === 'priority' ? value.toLowerCase() : value, inline[0], 'inline');
      }
    } else if (comment) add(comment[1] === 'repeat' ? 'spawned' : 'status', comment[1] === 'repeat' ? 'yes' : 'doing', comment[0], 'comment');
    else if (priorityBySymbol.has(symbol) && fragment === symbol) {
      add('priority', priorityBySymbol.get(symbol)!, symbol, 'emoji');
    } else if (/^(?:🆔|⛔|🏁)$/u.test(symbol)) {
      const value = fragment.slice(symbol.length).trim();
      if (value) {
        const key = symbol === '🆔' ? 'id' : symbol === '⛔' && taskDependencyIds(value).every(validTaskId) ? 'dependencies' : 'extra';
        add(key, value, fragment, 'emoji');
      }
    } else {
      const key = emojiFields[symbol as keyof typeof emojiFields];
      if (key === 'repeat') {
        const value = fragment.slice(symbol.length).trim();
        if (value) add(key, value, fragment, 'emoji');
      } else if (key) {
        const date = /^\s+(\d{4}-\d{2}-\d{2})(?=\s|$)/u.exec(fragment.slice(symbol.length));
        if (date && taskDate(date[1])) add(key, date[1], symbol + date[0], 'emoji');
      }
    }
  }
  // Keep literal content intact outside task metadata, including links and formatting.
  let title = raw;
  for (const token of [...tokens].reverse()) {
    title = title.slice(0, token.from).trimEnd() + (title.slice(token.to).trimStart() ? ' ' : '') + title.slice(token.to).trimStart();
  }
  const fields: TaskFields = Object.fromEntries(tokens.map(({ key, value }) => [key, value]));
  const dependencies = tokens.filter(({ key }) => key === 'dependencies');
  if (dependencies.length > 1) {
    fields.dependencies = [...new Set(dependencies.flatMap(({ value }) => taskDependencyIds(value)))].join(', ');
  }
  const priority = taskPriorities.find(({ id }) => id === fields.priority)?.id ?? 'normal';
  return { fields, tokens, raw, tail: body.slice(tailFrom), title: title.trim(), priority };
}

export type TaskFieldUpdates = Partial<Record<Field, string | null>>;

function writeToken(key: Field, value: string | null, format: TaskField['format']) {
  if (!value) return '';
  if (key === 'status') return doingTaskComment;
  if (key === 'spawned') return '<!-- lode-repeat -->';
  if (key === 'id') return '🆔 ' + value;
  if (key === 'dependencies') return '⛔ ' + value;
  if (key === 'priority') {
    if (value === 'normal') return '';
    return format === 'inline' ? '[priority:: ' + value + ']' : taskPriorities.find(({ id }) => id === value)?.symbol ?? '';
  }
  const mark = emojiByField.get(key);
  if (!mark) return '';
  return format === 'inline' ? '[' + key + ':: ' + value + ']' : mark + ' ' + value;
}

export function updateTaskParts(parts: ReturnType<typeof taskParts>, update: TaskFieldUpdates, title?: string, removeBlockId = false) {
  const keys = Object.keys(update) as Field[];
  const existing = new Set(parts.tokens.map(({ key }) => key));
  const style = parts.tokens.some((token) => token.format === 'inline') && !parts.tokens.some((token) => token.format === 'emoji' && emojiByField.has(token.key))
    ? 'inline' : 'emoji';
  const last = new Map(parts.tokens.map((token) => [token.key, token]));
  const tokenText = (token: TaskField) => keys.includes(token.key)
    ? last.get(token.key) === token ? writeToken(token.key, update[token.key] ?? null, token.format) : ''
    : token.raw;
  let body: string;
  if (title !== undefined) {
    body = [title, ...parts.tokens.map(tokenText)].filter(Boolean).join(' ');
  } else {
    body = parts.raw;
    for (const token of [...parts.tokens].reverse()) {
      if (!keys.includes(token.key)) continue;
      const text = tokenText(token);
      let start = token.from;
      if (!text) while (start > 0 && /[ \t]/u.test(body[start - 1])) start--;
      body = body.slice(0, start) + text + body.slice(token.to);
    }
  }
  const added = keys.filter((key) => !existing.has(key)).map((key) => writeToken(key, update[key] ?? null, style)).filter(Boolean);
  if (added.length) body = [body.trimEnd(), ...added].filter(Boolean).join(' ');
  const tail = removeBlockId ? parts.tail.replace(blockId, '') : parts.tail;
  return body + tail;
}
