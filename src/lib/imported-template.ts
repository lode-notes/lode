import { formatLocalDate } from './local-date';

type Command =
  | { kind: 'title' | 'cursor' | 'selection' }
  | { kind: 'date'; format: string; offset: number }
  | { kind: 'prompt'; label: string; defaultValue?: string }
  | { kind: 'include'; path: string };

const literal = /"(?:[^"\\\r\n]|\\["'\\])*"|'(?:[^'\\\r\n]|\\["'\\])*'|[+-]?\d+/;
const argumentList = new RegExp(`^(?:${literal.source})(?:\\s*,\\s*(?:${literal.source}))*\\s*,?$`);
const argumentsPattern = new RegExp(literal.source, 'g');
// Reject unknown format tokens so imported dates never silently render the wrong pattern.
const dateToken = /\[[^\[\]]*\]|(?:YYYY|YY)(?!Y)|M{1,4}(?!M)|(?:Do|DD|D)(?![Do])|d{3,4}(?!d)|H{1,2}(?!H)|h{1,2}(?!h)|m{1,2}(?!m)|s{1,2}(?!s)|[Aa](?![Aa])|Z{1,2}(?!Z)|[^A-Za-z\[\]]/g;

export function readImportedCommand(block: string): Command | undefined {
  if (!block.endsWith('%>')) return;
  const expression = block.slice(2, -2).trim();
  if (expression === 'tp.file.title') return { kind: 'title' };
  const call = /^(await\s+)?tp\.(file|date|system)\.(\w+)\s*\(([\s\S]*)\)$/.exec(expression);
  if (!call) return;
  const [, awaited, module, name, source] = call;
  const method = `${module}.${name}`;
  if (awaited && method !== 'system.prompt' && method !== 'file.include') return;
  const raw = source.trim();
  if (raw && !argumentList.test(raw)) return;
  const args = [...raw.matchAll(argumentsPattern)].map(([token]) => /^['"]/.test(token)
    ? token.slice(1, -1).replace(/\\(["'\\])/g, '$1') : Number(token));
  const [first, second] = args;
  switch (method) {
    case 'file.cursor':
      if (!args.length || (args.length === 1 && typeof first === 'number' && Number.isSafeInteger(first) && first > 0)) return { kind: 'cursor' };
      return;
    case 'file.selection':
      if (!args.length) return { kind: 'selection' };
      return;
    case 'file.include':
      if (args.length === 1 && typeof first === 'string' && first.trim()) return { kind: 'include', path: first.trim() };
      return;
    case 'system.prompt':
      if (typeof first === 'string' && first.trim() && args.length <= 2 && (second === undefined || typeof second === 'string')) {
        return { kind: 'prompt', label: first.trim(), defaultValue: second };
      }
      return;
    case 'date.now': case 'date.tomorrow': case 'date.yesterday': {
      const maxArgs = method === 'date.now' ? 2 : 1;
      const format = first ?? 'YYYY-MM-DD';
      const offset = second ?? (method === 'date.tomorrow' ? 1 : method === 'date.yesterday' ? -1 : 0);
      if (args.length <= maxArgs && typeof format === 'string' && format.replace(dateToken, '') === '' &&
        typeof offset === 'number' && Number.isSafeInteger(offset) && Math.abs(offset) <= 999999) return { kind: 'date', format, offset };
    }
  }
}

export function importedDate(now: Date, format: string, offset: number) {
  const date = new Date(now);
  if (offset) date.setDate(date.getDate() + offset);
  if (date.getFullYear() < 1 || date.getFullYear() > 9999) return;
  const day = date.getDate();
  const hours = date.getHours();
  const values: Record<string, string | number> = {
    YY: String(date.getFullYear()).padStart(4, '0').slice(-2), M: date.getMonth() + 1, D: day,
    Do: `${day}${day >= 11 && day <= 13 ? 'th' : ['', 'st', 'nd', 'rd'][day % 10] || 'th'}`,
    H: hours, h: hours % 12 || 12, hh: String(hours % 12 || 12).padStart(2, '0'),
    m: date.getMinutes(), s: date.getSeconds(), A: hours < 12 ? 'AM' : 'PM', a: hours < 12 ? 'am' : 'pm',
  };
  return format.replace(dateToken, (token) => {
    switch (token) {
      case 'MMMM': case 'MMM': return date.toLocaleString('en', { month: token === 'MMM' ? 'short' : 'long' });
      case 'dddd': case 'ddd': return date.toLocaleString('en', { weekday: token === 'ddd' ? 'short' : 'long' });
      case 'ZZ': return formatLocalDate(date, 'Z').replace(':', '');
      default: return String(values[token] ?? formatLocalDate(date, token));
    }
  });
}
