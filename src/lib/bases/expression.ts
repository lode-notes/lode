import type { BaseValue } from './model';

export interface Namespace {
  kind: 'note' | 'file' | 'formula';
  get: (name: string) => Value;
  call?: (name: string, args: Value[]) => Value;
}
export type Value = BaseValue | Namespace | Date;
export type BaseLookup = ((name: string) => Value) & { file?: (target: string) => Value };
export type BaseFunction = (args: BaseValue[]) => BaseValue;
export type BaseFunctions = ReadonlyMap<string, BaseFunction>;
type Expression =
  | { kind: 'literal'; value: BaseValue }
  | { kind: 'variable'; name: string }
  | { kind: 'list'; items: Expression[] }
  | { kind: 'access'; target: Expression; key: Expression }
  | { kind: 'call'; target: Expression; args: Expression[] }
  | { kind: 'unary'; operator: string; right: Expression }
  | { kind: 'binary'; operator: string; left: Expression; right: Expression };

const binary = new Map(Object.entries({
  '||': 1, or: 1, '??': 1, '&&': 2, and: 2, '==': 3, '=': 3, '!=': 3,
  '>': 4, '>=': 4, '<': 4, '<=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6,
}));

export function compileExpression(source: string): Expression {
  if (source.length > 4096) throw new Error('Use an expression of 4,096 characters or fewer.');
  const tokenPattern = /\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|(\d+(?:\.\d+)?(?:e[+-]?\d+)?)|([\p{L}_$][\p{L}\p{N}_$]*)|(\|\||&&|\?\?|==|!=|>=|<=|[=<>!+\-*/%.,()[\]]))/iyu;
  const tokens: { text: string; value?: BaseValue; identifier?: boolean }[] = [];
  const input = source.trim();
  while (tokenPattern.lastIndex < input.length) {
    const position = tokenPattern.lastIndex;
    const token = tokenPattern.exec(input);
    if (!token) throw new Error('Invalid expression near “' + input.slice(position, position + 20) + '”.');
    const [, double, single, number, identifier, symbol] = token;
    if (double !== undefined || single !== undefined) {
      const text = (double ?? single).replace(/\\(.)/gu, (_match, char: string) =>
        ({ n: '\n', r: '\r', t: '\t' })[char] ?? char);
      tokens.push({ text: token[0].trim(), value: text });
    } else if (number !== undefined) tokens.push({ text: number, value: Number(number) });
    else tokens.push({ text: identifier ?? symbol, identifier: Boolean(identifier) });
    if (tokens.length > 320) throw new Error('This expression contains too many terms.');
  }
  let at = 0;
  let depth = 0;
  const word = () => tokens[at]?.text.toLowerCase();
  const take = (form: string) => word() === form ? Boolean(++at) : false;
  function require(form: string) {
    if (!take(form)) throw new Error('Expected “' + form + '” in the expression.');
  }
  function items(end: string) {
    const result: Expression[] = [];
    if (take(end)) return result;
    do result.push(read(0)); while (take(','));
    require(end);
    return result;
  }
  function primary(): Expression {
    if (take('(')) {
      const inner = read(0);
      require(')');
      return inner;
    }
    if (take('[')) return { kind: 'list', items: items(']') };
    const token = tokens[at++];
    if (!token) throw new Error('Expected a value in the expression.');
    if (token.value !== undefined) return { kind: 'literal', value: token.value };
    if (!token.identifier) throw new Error('Unexpected “' + token.text + '” in the expression.');
    if (token.text === 'true' || token.text === 'false' || token.text === 'null') {
      return { kind: 'literal', value: token.text === 'null' ? null : token.text === 'true' };
    }
    return { kind: 'variable', name: token.text };
  }
  function read(precedence: number): Expression {
    if (++depth > 40) throw new Error('This expression has too many nested operations.');
    const operator = word();
    if (operator && ['!', 'not', '-'].includes(operator)) {
      at++;
      const right = read(7);
      return rest({ kind: 'unary', operator, right }, precedence);
    }
    let left = primary();
    while (at < tokens.length) {
      if (take('.')) {
        const key = tokens[at++];
        if (!key?.identifier) throw new Error('Expected a property or method after the dot.');
        left = { kind: 'access', target: left, key: { kind: 'literal', value: key.text } };
      } else if (take('[')) {
        const key = read(0);
        require(']');
        left = { kind: 'access', target: left, key };
      } else if (take('(')) left = { kind: 'call', target: left, args: items(')') };
      else break;
    }
    return rest(left, precedence);
  }
  function rest(left: Expression, precedence: number): Expression {
    for (let operator = word(); operator; operator = word()) {
      const rank = binary.get(operator);
      if (rank === undefined || rank < precedence) break;
      at++;
      left = { kind: 'binary', operator, left, right: read(rank + 1) };
    }
    depth--;
    return left;
  }
  const result = read(0);
  if (at !== tokens.length) throw new Error('Unexpected “' + tokens[at].text + '” in the expression.');
  return result;
}

export const isNamespace = (value: Value): value is Namespace => Boolean(value && typeof value === 'object' && 'kind' in value);
const calendarDates = new WeakSet<Date>();
export const scalar = (value: Value): BaseValue => value instanceof Date
  ? (calendarDates.has(value) ? formatDate(value, 'YYYY-MM-DD') : value.toISOString()) : isNamespace(value) ? null : value;
export const isEmpty = (value: BaseValue) => value === null || value === '' || (Array.isArray(value) && !value.length);
export const baseText = (value: BaseValue): string => value === null ? '' : Array.isArray(value) ? value.map(baseText).join(', ') : String(value);

export function compareBase(left: BaseValue, right: BaseValue): number {
  if (left === right) return 0;
  if (left === null || right === null) return left === null ? 1 : -1;
  if (typeof left === 'number' && typeof right === 'number') return left - right;
  if (typeof left === 'boolean' && typeof right === 'boolean') return Number(left) - Number(right);
  return baseText(left).localeCompare(baseText(right), undefined, { numeric: true, sensitivity: 'base' });
}

function numeric(value: BaseValue) {
  if (value === null) return 0;
  if (typeof value === 'number' || typeof value === 'boolean' || (typeof value === 'string' && value.trim() && Number.isFinite(Number(value)))) return Number(value);
  throw new Error('Expected a number.');
}

const equal = (left: BaseValue, right: BaseValue) => Array.isArray(left) && Array.isArray(right)
  ? JSON.stringify(left) === JSON.stringify(right) : left === right;

function binaryValue(operator: string, left: BaseValue, right: BaseValue): BaseValue {
  switch (operator) {
    case '=': case '==': return equal(left, right);
    case '!=': return !equal(left, right);
    case '>': case '>=': case '<': case '<=': {
      if (left === null || right === null) return false;
      const order = compareBase(left, right);
      return operator === '>' ? order > 0 : operator === '>=' ? order >= 0 : operator === '<' ? order < 0 : order <= 0;
    }
    case '+': return typeof left === 'string' || typeof right === 'string' ? baseText(left) + baseText(right) : numeric(left) + numeric(right);
    case '-': return numeric(left) - numeric(right);
    case '*': return numeric(left) * numeric(right);
    case '/': case '%': {
      const divisor = numeric(right);
      if (!divisor) throw new Error('Cannot divide by zero.');
      return operator === '/' ? numeric(left) / divisor : numeric(left) % divisor;
    }
    default: throw new Error('Unsupported operator ' + operator);
  }
}

function contains(receiver: BaseValue, item: BaseValue) {
  return Array.isArray(receiver) ? receiver.some((value) => equal(value, item)) : baseText(receiver).includes(baseText(item));
}

export function asDate(value: BaseValue): Date | null {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}(?:$|[T ])/u.test(value)) return null;
  const day = value.slice(0, 10);
  const midnight = new Date(day);
  if (!Number.isFinite(+midnight) || midnight.toISOString().slice(0, 10) !== day) return null;
  const parsed = new Date(value.length === 10 ? value + 'T00:00:00' : value.replace(' ', 'T'));
  if (value.length === 10 && Number.isFinite(+parsed)) {
    if (formatDate(parsed, 'YYYY-MM-DD') !== value) return null;
    calendarDates.add(parsed);
  }
  return Number.isFinite(+parsed) ? parsed : null;
}

const dateFields = ['year', 'month', 'day', 'hour', 'minute', 'second', 'millisecond'];
function dateParts(date: Date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds()];
}

function dateOffset(date: Date, value: BaseValue, direction: number) {
  if (typeof value !== 'string') return null;
  const units: Record<string, string> = { y: 'y', year: 'y', years: 'y', M: 'M', month: 'M', months: 'M',
    w: 'w', week: 'w', weeks: 'w', d: 'd', day: 'd', days: 'd', h: 'h', hour: 'h', hours: 'h',
    m: 'm', minute: 'm', minutes: 'm', s: 's', second: 's', seconds: 's' };
  const pattern = /\s*([+-]?\d+(?:\.\d+)?)\s*([a-zA-Z]+)\s*/gyu;
  const next = new Date(date);
  let matched = false;
  while (pattern.lastIndex < value.length) {
    const part = pattern.exec(value);
    if (!part || !Object.hasOwn(units, part[2])) return null;
    matched = true;
    const unit = units[part[2]];
    const amount = Number(part[1]) * direction;
    if (unit === 'y' || unit === 'M') {
      const day = next.getDate();
      next.setDate(1);
      next.setMonth(next.getMonth() + Math.trunc(amount * (unit === 'y' ? 12 : 1)));
      const end = new Date(next);
      end.setMonth(end.getMonth() + 1, 0);
      next.setDate(Math.min(day, end.getDate()));
    } else if (calendarDates.has(date) && (unit === 'd' || unit === 'w') && Number.isInteger(amount)) {
      next.setDate(next.getDate() + amount * (unit === 'w' ? 7 : 1));
    } else {
      const milliseconds = { w: 604_800_000, d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 };
      next.setTime(+next + amount * milliseconds[unit as keyof typeof milliseconds]);
    }
  }
  if (!matched) return null;
  if (!Number.isFinite(+next)) throw new Error('The date is out of range.');
  if (calendarDates.has(date) && +next === +localDay(next)) calendarDates.add(next);
  return next;
}

function localDay(date: Date) {
  const day = new Date(date);
  day.setHours(0, 0, 0, 0);
  calendarDates.add(day);
  return day;
}

function formatDate(date: Date, format: string) {
  const parts = dateParts(date);
  const tokens = ['YYYY', 'MM', 'DD', 'HH', 'mm', 'ss', 'SSS'];
  return format.replace(/\[([^\]]*)\]|YYYY|MM|DD|HH|mm|ss|SSS/gu, (token, literal: string | undefined) =>
    literal ?? String(parts[tokens.indexOf(token)]).padStart(token.length, '0'));
}

function method(receiver: Value, name: string, args: Value[]): Value {
  const [first = null, second = null] = args.map(scalar);
  if (name === 'isTruthy') return Boolean(receiver);
  if (name === 'isType') return first === (receiver instanceof Date ? 'date' : isNamespace(receiver) ? receiver.kind
    : receiver === null ? 'null' : Array.isArray(receiver) ? 'list' : typeof receiver);
  if (isNamespace(receiver)) {
    if (receiver.call) return receiver.call(name, args);
    throw new Error('Unsupported ' + receiver.kind + ' method ' + name + '().');
  }
  const date = receiver instanceof Date ? receiver : asDate(receiver);
  if (date) {
    if (name === 'format') return formatDate(date, first === null ? 'YYYY-MM-DD' : baseText(first));
    if (name === 'date') return localDay(date);
    if (name === 'time') return formatDate(date, 'HH:mm:ss');
    if (name === 'relative') {
      const seconds = (+date - Date.now()) / 1000;
      const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
      for (const [unit, scale] of [['year', 31_536_000], ['month', 2_592_000], ['day', 86_400], ['hour', 3600], ['minute', 60], ['second', 1]] as const) {
        if (Math.abs(seconds) >= scale || scale === 1) return relative.format(Math.round(seconds / scale), unit);
      }
    }
  }
  receiver = scalar(receiver);
  const values = Array.isArray(receiver) ? receiver : [];
  const num = () => numeric(receiver);
  const text = () => baseText(receiver);
  const numbers = () => values.filter((value): value is number => typeof value === 'number');
  switch (name) {
    case 'isEmpty': return isEmpty(receiver);
    case 'contains': return contains(receiver, first);
    case 'containsAny': return args.map(scalar).flat().some((value) => contains(receiver, value));
    case 'containsAll': return args.map(scalar).flat().every((value) => contains(receiver, value));
    case 'startsWith': return text().startsWith(baseText(first));
    case 'endsWith': return text().endsWith(baseText(first));
    case 'trim': return text().trim();
    case 'lower': case 'lowercase': return text().toLowerCase();
    case 'upper': case 'uppercase': return text().toUpperCase();
    case 'title': return text().replace(/\p{L}[\p{L}\p{M}]*/gu, (word) => word[0].toUpperCase() + word.slice(1).toLowerCase());
    case 'replace': {
      const find = baseText(first), replacement = baseText(second), source = text();
      const count = find ? source.split(find).length - 1 : source.length + 1;
      if (source.length + count * Math.max(0, replacement.length - find.length) > 50_000) throw new Error('Formula text is too long.');
      return source.replaceAll(find, () => replacement);
    }
    case 'repeat': {
      const count = Math.max(0, Math.trunc(numeric(first)));
      if (count * text().length > 50_000) throw new Error('Formula text is too long.');
      return text().repeat(count);
    }
    case 'slice': return Array.isArray(receiver) ? receiver.slice(numeric(first), args.length > 1 ? numeric(second) : undefined)
      : text().slice(numeric(first), args.length > 1 ? numeric(second) : undefined);
    case 'split': return text().split(baseText(first), args.length > 1 ? numeric(second) : undefined);
    case 'join': return values.map(baseText).join(first === null ? ', ' : baseText(first));
    case 'unique': return [...new Map(values.map((value) => [JSON.stringify(value), value])).values()];
    case 'sort': return [...values].sort(compareBase);
    case 'reverse': return typeof receiver === 'string' ? [...receiver].reverse().join('') : [...values].reverse();
    case 'flat': return (values as unknown[]).flat(Math.min(10, Math.max(0, first === null ? 1 : numeric(first)))) as BaseValue[];
    case 'concat': return values.concat(args.map(scalar).flat());
    case 'reduce': case 'map': case 'filter': throw new Error('Call ' + name + '() on a list.');
    case 'length': return Array.isArray(receiver) ? receiver.length : text().length;
    case 'sum': return numbers().reduce((sum, value) => sum + value, 0);
    case 'mean': { const list = numbers(); return list.length ? list.reduce((sum, value) => sum + value, 0) / list.length : null; }
    case 'min': { const list = numbers(); return list.length ? Math.min(...list) : null; }
    case 'max': { const list = numbers(); return list.length ? Math.max(...list) : null; }
    case 'round': { const scale = 10 ** Math.min(12, Math.max(0, numeric(first))); return Math.round(num() * scale) / scale; }
    case 'ceil': return Math.ceil(num());
    case 'floor': return Math.floor(num());
    case 'abs': return Math.abs(num());
    case 'toFixed': return num().toFixed(Math.min(20, Math.max(0, numeric(first))));
    case 'toString': return text();
    default: throw new Error('Unsupported method ' + name + '().');
  }
}

function call(name: string, args: Value[]): Value {
  const values = args.map(scalar);
  const [first = null, second = null] = values;
  switch (name) {
    case 'number': return args[0] instanceof Date ? +args[0] : numeric(first);
    case 'string': return baseText(first);
    case 'list': return Array.isArray(first) ? first : [first];
    case 'min': return Math.min(...values.map(numeric));
    case 'max': return Math.max(...values.map(numeric));
    case 'default': return isEmpty(first) ? second : first;
    case 'contains': return contains(first, second);
    case 'startswith': return baseText(first).startsWith(baseText(second));
    case 'endswith': return baseText(first).endsWith(baseText(second));
    case 'length': return method(first, 'length', []);
    case 'sum': case 'mean': case 'average': return method(first, name === 'average' ? 'mean' : name, []);
    case 'round': case 'abs': case 'ceil': case 'floor': return method(first, name, args.slice(1));
    case 'link': case 'image': return first;
    case 'now': return new Date();
    case 'today': return localDay(new Date());
    case 'date': return args[0] instanceof Date ? args[0] : asDate(first);
    case 'escapeHTML': return baseText(first).replace(/[&<>"']/gu, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
    default: throw new Error('Unsupported function ' + name + '().');
  }
}

export function evaluate(expression: Expression, lookup: BaseLookup, functions?: BaseFunctions): Value {
  let remaining = 50_000;
  const run = (node: Expression, scope: (name: string) => Value = lookup): Value => {
    if (--remaining < 0) throw new Error('Formula exceeded its operation limit.');
    const get = (node: Expression) => run(node, scope);
    switch (node.kind) {
      case 'literal': return node.value;
      case 'variable': return scope(node.name);
      case 'list': return node.items.map((item) => scalar(get(item)));
      case 'unary': {
        const right = scalar(get(node.right));
        return node.operator === '-' ? -numeric(right) : !right;
      }
      case 'binary': {
        const left = get(node.left);
        if (node.operator === 'and' || node.operator === '&&') return Boolean(left) && Boolean(get(node.right));
        if (node.operator === 'or' || node.operator === '||') return Boolean(left) || Boolean(get(node.right));
        if (node.operator === '??') return left ?? get(node.right);
        const right = get(node.right);
        const a = scalar(left), b = scalar(right);
        if (left instanceof Date || right instanceof Date || node.operator === '+' || node.operator === '-') {
          const start = left instanceof Date ? left : asDate(a);
          const end = right instanceof Date ? right : asDate(b);
          if (start && end) {
            if (node.operator === '-') return +start - +end;
            if (['=', '==', '!=', '>', '>=', '<', '<='].includes(node.operator)) return binaryValue(node.operator, +start, +end);
          }
          if (start && (node.operator === '+' || node.operator === '-')) {
            const next = dateOffset(start, b, node.operator === '+' ? 1 : -1);
            if (next) return next;
          }
        }
        return binaryValue(node.operator, a, b);
      }
      case 'access': {
        const target = get(node.target);
        const key = scalar(get(node.key));
        if (isNamespace(target)) return target.get(baseText(key));
        const dateField = typeof key === 'string' ? dateFields.indexOf(key) : -1;
        if (dateField >= 0) {
          const date = target instanceof Date ? target : asDate(target);
          if (date) return dateParts(date)[dateField];
        }
        if (key === 'length' && (typeof target === 'string' || Array.isArray(target))) return target.length;
        return (typeof target === 'string' || Array.isArray(target)) && typeof key === 'number' ? target[key] ?? null : null;
      }
      case 'call': {
        const { target, args } = node;
        if (target.kind === 'variable') {
          if (target.name === 'if' || target.name === 'choice') {
            const selected = args[0] && get(args[0]) ? args[1] : args[2];
            return selected ? get(selected) : null;
          }
          const values = args.map(get);
          if (target.name === 'file') return fileValue(values[0] ?? null, lookup);
          if (target.name === 'link' && isNamespace(values[0]) && values[0].kind === 'file') return method(values[0], 'asLink', values.slice(1));
          return call(target.name, values);
        }
        if (target.kind === 'access') {
          const receiver = get(target.target);
          const key = baseText(scalar(get(target.key)));
          if (target.target.kind === 'variable' && target.target.name === 'plugin' && /^[a-z0-9.-]+\/[a-z0-9-]+$/.test(key)) {
            const calculate = functions?.get(key);
            if (!calculate) throw new Error('Plugin formula “' + key + '” is unavailable.');
            return calculate(args.map((arg) => scalar(get(arg))));
          }
          if (key === 'asFile') return fileValue(receiver, lookup);
          if (key === 'linksTo') return fileValue(receiver, lookup) ? method(fileValue(receiver, lookup), 'hasLink', args.map(get)) : false;
          if (key === 'map' || key === 'filter' || key === 'reduce') {
            if (receiver === null) return key === 'reduce' ? (args[1] ? get(args[1]) : null) : [];
            if (!Array.isArray(receiver) || !args[0]) throw new Error('Pass an expression to ' + key + '() on a list.');
            const mapped: BaseValue[] = [];
            let accumulator = args[1] && key === 'reduce' ? get(args[1]) : null;
            receiver.forEach((value, index) => {
              const result = run(args[0], (name) => name === 'value' ? value : name === 'index' ? index : name === 'acc' ? accumulator : scope(name));
              if (key === 'reduce') accumulator = result;
              else if (key === 'map') mapped.push(scalar(result));
              else if (result) mapped.push(value);
            });
            return key === 'reduce' ? accumulator : mapped;
          }
          return method(receiver, key, args.map(get));
        }
        throw new Error('Only named formula functions and methods can be called.');
      }
    }
  };
  const value = run(expression);
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('The result is not a finite number.');
  return value;
}

function fileValue(value: Value, lookup: BaseLookup): Value {
  if (isNamespace(value) && value.kind === 'file') return value;
  return lookup.file?.(baseText(scalar(value))) ?? null;
}
