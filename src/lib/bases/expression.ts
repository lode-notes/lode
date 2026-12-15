import type { BaseValue } from './model';

export interface Namespace {
  kind: 'note' | 'file' | 'formula';
  get: (name: string) => Value;
  call?: (name: string, args: BaseValue[]) => BaseValue;
}
type Value = BaseValue | Namespace;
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

export const isNamespace = (value: Value): value is Namespace => Boolean(value && typeof value === 'object' && !Array.isArray(value));
export const scalar = (value: Value): BaseValue => isNamespace(value) ? null : value;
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

function method(receiver: Value, name: string, args: BaseValue[]): BaseValue {
  if (isNamespace(receiver)) {
    if (receiver.call) return receiver.call(name, args);
    throw new Error('Unsupported ' + receiver.kind + ' method ' + name + '().');
  }
  const [first = null, second = null] = args;
  const values = Array.isArray(receiver) ? receiver : [];
  const num = () => numeric(receiver);
  const text = () => baseText(receiver);
  const numbers = () => values.filter((value): value is number => typeof value === 'number');
  switch (name) {
    case 'isEmpty': return isEmpty(receiver);
    case 'contains': return contains(receiver, first);
    case 'containsAny': return args.flatMap((value) => Array.isArray(value) ? value : [value]).some((value) => contains(receiver, value));
    case 'containsAll': return args.flatMap((value) => Array.isArray(value) ? value : [value]).every((value) => contains(receiver, value));
    case 'startsWith': return text().startsWith(baseText(first));
    case 'endsWith': return text().endsWith(baseText(first));
    case 'trim': return text().trim();
    case 'lower': case 'lowercase': return text().toLowerCase();
    case 'upper': case 'uppercase': return text().toUpperCase();
    case 'replace': return text().replaceAll(baseText(first), () => baseText(second));
    case 'slice': return Array.isArray(receiver) ? receiver.slice(numeric(first), args.length > 1 ? numeric(second) : undefined)
      : text().slice(numeric(first), args.length > 1 ? numeric(second) : undefined);
    case 'split': return text().split(baseText(first));
    case 'join': return values.map(baseText).join(first === null ? ', ' : baseText(first));
    case 'unique': return [...new Map(values.map((value) => [JSON.stringify(value), value])).values()];
    case 'sort': return [...values].sort(compareBase);
    case 'reverse': return [...values].reverse();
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

function call(name: string, args: BaseValue[]): BaseValue {
  const [first = null, second = null] = args;
  switch (name) {
    case 'number': return numeric(first);
    case 'string': return baseText(first);
    case 'list': return Array.isArray(first) ? first : [first];
    case 'min': return Math.min(...args.map(numeric));
    case 'max': return Math.max(...args.map(numeric));
    case 'default': return isEmpty(first) ? second : first;
    case 'contains': return contains(first, second);
    case 'startswith': return baseText(first).startsWith(baseText(second));
    case 'endswith': return baseText(first).endsWith(baseText(second));
    case 'length': return method(first, 'length', []);
    case 'sum': case 'mean': case 'average': return method(first, name === 'average' ? 'mean' : name, []);
    case 'round': case 'abs': case 'ceil': case 'floor': return method(first, name, args.slice(1));
    case 'link': case 'image': return first;
    case 'now': return new Date().toISOString();
    case 'today': return new Date().toLocaleDateString('sv-SE');
    case 'date': {
      const value = Date.parse(baseText(first));
      return Number.isFinite(value) ? new Date(value).toISOString().slice(0, 10) : null;
    }
    default: throw new Error('Unsupported function ' + name + '().');
  }
}

export function evaluate(expression: Expression, lookup: (name: string) => Value, functions?: BaseFunctions): Value {
  const run = (node: Expression): Value => {
    switch (node.kind) {
      case 'literal': return node.value;
      case 'variable': return lookup(node.name);
      case 'list': return node.items.map((item) => scalar(run(item)));
      case 'unary': {
        const right = scalar(run(node.right));
        return node.operator === '-' ? -numeric(right) : !right;
      }
      case 'binary': {
        const left = scalar(run(node.left));
        if (node.operator === 'and' || node.operator === '&&') return Boolean(left) && Boolean(scalar(run(node.right)));
        if (node.operator === 'or' || node.operator === '||') return Boolean(left) || Boolean(scalar(run(node.right)));
        if (node.operator === '??') return left ?? run(node.right);
        return binaryValue(node.operator, left, scalar(run(node.right)));
      }
      case 'access': {
        const target = run(node.target);
        const key = scalar(run(node.key));
        if (isNamespace(target)) return target.get(baseText(key));
        if (key === 'length' && (typeof target === 'string' || Array.isArray(target))) return target.length;
        return (typeof target === 'string' || Array.isArray(target)) && typeof key === 'number' ? target[key] ?? null : null;
      }
      case 'call': {
        const { target, args } = node;
        if (target.kind === 'variable') {
          if (target.name === 'if' || target.name === 'choice') {
            const selected = args[0] && scalar(run(args[0])) ? args[1] : args[2];
            return selected ? run(selected) : null;
          }
          return call(target.name, args.map((arg) => scalar(run(arg))));
        }
        if (target.kind === 'access') {
          const receiver = run(target.target);
          const key = baseText(scalar(run(target.key)));
          if (target.target.kind === 'variable' && target.target.name === 'plugin' && /^[a-z0-9.-]+\/[a-z0-9-]+$/.test(key)) {
            const calculate = functions?.get(key);
            if (!calculate) throw new Error('Plugin formula “' + key + '” is unavailable.');
            return calculate(args.map((arg) => scalar(run(arg))));
          }
          return method(receiver, key, args.map((arg) => scalar(run(arg))));
        }
        throw new Error('Only named formula functions and methods can be called.');
      }
    }
  };
  const value = run(expression);
  if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('The result is not a finite number.');
  return value;
}
