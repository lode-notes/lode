export const tableFormulaComment = /^<!--\s*TBLFM:\s*(.*?)\s*-->$/;

export function numericTableValue(value: string) {
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ? Number(value) : NaN;
}

export function summarizeTableValues(values: string[], kind: 'sum' | 'mean') {
  const result = aggregateValues(values, kind);
  return result === undefined ? undefined : formatResult(result);
}

type Aggregation = 'sum' | 'mean' | 'min' | 'max' | 'count';

function aggregateValues(values: Iterable<string>, kind: Aggregation) {
  const numbers = Array.from(values, numericTableValue).filter(Number.isFinite);
  if (kind === 'count') return numbers.length;
  if (!numbers.length) return;
  if (kind === 'min') return numbers.reduce((best, number) => Math.min(best, number));
  if (kind === 'max') return numbers.reduce((best, number) => Math.max(best, number));
  const sum = numbers.reduce((total, number) => total + number, 0);
  const result = kind === 'mean' ? sum / numbers.length : sum;
  return Number.isFinite(result) ? result : undefined;
}

function formatResult(result: number) {
  return String(Number(result.toPrecision(15)));
}

interface Address { row: number; column: number }
interface CellReference { row?: string; column?: string }

const cellReference = /(?:@(?<row>[<>I]|[+-]?\d+)(?:\$(?<column>[<>]|[+-]?\d+))?|\$(?<columnOnly>[<>]|[+-]?\d+))/;
const reference = new RegExp('^' + cellReference.source + '$');
const formulaToken = new RegExp('\\s*(' + cellReference.source +
  '|(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?|[a-zA-Z]+|\\.\\.|[+*/()-])', 'y');

function readReference(token: string): CellReference | undefined {
  const groups = reference.exec(token)?.groups;
  if (groups) return { row: groups.row, column: groups.column ?? groups.columnOnly };
}

function resolveIndex(token: string | undefined, current: number, count: number) {
  if (!token) return current;
  if (token === '<') return 0;
  if (token === '>') return count - 1;
  if (token === 'I') return 1;
  return /^[+-]/.test(token) ? current + Number(token) : Number(token) - 1;
}

function resolveAddress(address: CellReference, current: Address, height: number, width: number, fallback = current): Address {
  const row = address.row ? resolveIndex(address.row, current.row, height) : fallback.row;
  const column = address.column ? resolveIndex(address.column, current.column, width) : fallback.column;
  if (row < 0 || row >= height || column < 0 || column >= width) {
    throw new Error('A table formula refers to a cell outside the table.');
  }
  return { row, column };
}

function* rangeValues(rows: string[][], start: Address, end: Address, destination: Address) {
  const rowStart = Math.min(start.row, end.row);
  const rowEnd = Math.max(start.row, end.row);
  const columnStart = Math.min(start.column, end.column);
  const columnEnd = Math.max(start.column, end.column);
  if (rowStart <= destination.row && destination.row <= rowEnd &&
    columnStart <= destination.column && destination.column <= columnEnd) {
    throw new Error('A table formula cannot include its own result cell.');
  }
  for (let row = rowStart; row <= rowEnd; row++) {
    for (let column = columnStart; column <= columnEnd; column++) yield rows[row][column];
  }
}

function evaluateFormula(source: string, rows: string[][], width: number, destination: Address) {
  const tokens = new RegExp(formulaToken);
  const invalid = () => new Error('Invalid table formula. Use arithmetic, cell references, or sum, mean, min, max and count.');
  let token = '';
  let depth = 0;

  function advance() {
    if (tokens.lastIndex === source.length) {
      token = '';
      return;
    }
    const match = tokens.exec(source);
    if (!match) throw invalid();
    token = match[1];
  }

  function take(expected: string) {
    if (token !== expected) return false;
    advance();
    return true;
  }

  function aggregate(kind: Aggregation) {
    const first = readReference(token);
    if (!first) throw invalid();
    advance();
    const start = resolveAddress(first, destination, rows.length, width);
    let end = { ...start };
    if (take('..')) {
      const last = readReference(token);
      if (!last) throw invalid();
      advance();
      end = resolveAddress(last, destination, rows.length, width, start);
    } else if (!first.row) {
      start.row = 0;
      end.row = rows.length - 1;
    } else if (!first.column) {
      start.column = 0;
      end.column = width - 1;
    }
    if (!take(')')) throw invalid();
    const result = aggregateValues(rangeValues(rows, start, end, destination), kind);
    if (result === undefined) throw new Error('A table formula needs numeric cells and a finite result.');
    return result;
  }

  function atom(): number {
    if (take('(')) {
      if (++depth > 64) throw new Error('Table formula parentheses are nested too deeply.');
      const result = expression();
      if (!take(')')) throw invalid();
      depth--;
      return result;
    }
    const name = token.toLowerCase();
    if (name === 'sum' || name === 'mean' || name === 'min' || name === 'max' || name === 'count') {
      advance();
      if (!take('(')) throw invalid();
      return aggregate(name);
    }
    const cell = readReference(token);
    if (cell) {
      const { row, column } = resolveAddress(cell, destination, rows.length, width);
      if (row === destination.row && column === destination.column) {
        throw new Error('A table formula cannot include its own result cell.');
      }
      advance();
      const value = numericTableValue(rows[row][column]);
      if (!Number.isFinite(value)) throw new Error('A table formula cell reference needs a finite number.');
      return value;
    }
    const number = numericTableValue(token);
    if (!Number.isFinite(number)) throw invalid();
    advance();
    return number;
  }

  function factor() {
    let sign = 1;
    while (token === '+' || token === '-') {
      if (token === '-') sign = -sign;
      advance();
    }
    return sign * atom();
  }

  function product() {
    let result = factor();
    while (token === '*' || token === '/') {
      const operation = token;
      advance();
      const right = factor();
      if (operation === '/' && right === 0) throw new Error('A table formula cannot divide by zero.');
      result = operation === '*' ? result * right : result / right;
    }
    return result;
  }

  function expression() {
    let result = product();
    while (token === '+' || token === '-') {
      const operation = token;
      advance();
      const right = product();
      result = operation === '+' ? result + right : result - right;
    }
    if (!Number.isFinite(result)) throw new Error('A table formula needs a finite result.');
    return result;
  }

  advance();
  const result = expression();
  if (token) throw invalid();
  return result;
}

export function calculateTableFormulas(rows: string[][], width: number, formulas: string[]) {
  for (const formula of formulas.flatMap((line) => line.split('::'))) {
    const assignment = /^([^=]+)=(.+)$/.exec(formula.trim());
    const target = assignment && readReference(assignment[1].trim());
    if (!assignment || !target?.row || !target.column || /[+-]/.test(target.row + target.column)) {
      throw new Error('A table formula needs one destination cell, such as @2$3.');
    }
    const destination = resolveAddress(target, { row: 0, column: 0 }, rows.length, width);
    const result = evaluateFormula(assignment[2].trim(), rows, width, destination);
    rows[destination.row][destination.column] = formatResult(result);
  }
}
