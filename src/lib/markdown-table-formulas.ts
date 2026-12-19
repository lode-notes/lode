export const tableFormulaComment = /^(<!--\s*TBLFM:\s*)(.*?)\s*-->$/;

export function isTableMetadataComment(text: string) {
  const comment = text.trim();
  // Existing chart links use a table marker stored as a Markdown comment.
  return tableFormulaComment.test(comment) || /^<!-- lode-chart-table: [a-f0-9-]{36} -->$/.test(comment);
}

export function numericTableValue(value: string) {
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ? Number(value) : NaN;
}

export function summarizeTableValues(values: string[], kind: 'sum' | 'mean') {
  const result = aggregateValues(values, kind);
  return result === undefined ? undefined : formatResult(result);
}

type Aggregation = 'sum' | 'mean' | 'min' | 'max' | 'count';

function compensatedSum(numbers: readonly number[], scale = 1) {
  let total = 0;
  let correction = 0;
  for (const number of numbers) {
    const value = number / scale;
    const next = total + value;
    if (!Number.isFinite(next)) return next;
    // Track rounding errors so small terms survive cancellation of large terms.
    correction += Math.abs(total) >= Math.abs(value) ? (total - next) + value : (value - next) + total;
    total = next;
  }
  return total + correction;
}

function aggregateValues(values: Iterable<string>, kind: Aggregation) {
  const numbers = Array.from(values, numericTableValue).filter(Number.isFinite);
  if (kind === 'count') return numbers.length;
  if (!numbers.length) return;
  if (kind === 'min') return numbers.reduce((best, number) => Math.min(best, number));
  if (kind === 'max') return numbers.reduce((best, number) => Math.max(best, number));
  const sum = compensatedSum(numbers);
  if (Number.isFinite(sum)) return kind === 'mean' ? sum / numbers.length : sum;
  const scale = numbers.reduce((largest, number) => Math.max(largest, Math.abs(number)), 0);
  const scaled = compensatedSum(numbers, scale);
  const result = (kind === 'mean' ? scaled / numbers.length : scaled) * scale;
  return Number.isFinite(result) ? result : undefined;
}

function formatResult(result: number) {
  if (Number.isSafeInteger(result)) return String(result);
  const rounded = Number(result.toPrecision(15));
  return String(Number.isFinite(rounded) ? rounded : result);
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

interface TableCoordinates {
  // Each new row or column contains its old index, or -1 if it was inserted.
  rows: readonly number[];
  columns: readonly number[];
  height: number;
  width: number;
  transposed?: boolean;
}

function mapAxis(order: readonly number[]) {
  const positions = new Map(order.flatMap((old, index) => old < 0 ? [] : [[old, index] as const]));
  return {
    cell: (old: number) => positions.get(old),
    range(first: number, last: number) {
      const low = Math.min(first, last);
      const high = Math.max(first, last);
      const matches = order.flatMap((old, index) => old >= low && old <= high ? [index] : []);
      const start = matches[0];
      const end = matches.at(-1);
      if (start === undefined || end === undefined || order.slice(start, end + 1).some((old) => old >= 0 && (old < low || old > high))) return;
      return first <= last ? [start, end] : [end, start];
    },
  };
}

const brokenReference = '#REF!';

export function remapTableFormula(source: string, coordinates: TableCoordinates) {
  const { rows, columns, height, width, transposed } = coordinates;
  const rowAxis = mapAxis(transposed ? columns : rows);
  const columnAxis = mapAxis(transposed ? rows : columns);
  const orient = (row: number, column: number): Address => transposed ? { row: column, column: row } : { row, column };
  function mapCell({ row, column }: Address) {
    const nextRow = rowAxis.cell(row);
    const nextColumn = columnAxis.cell(column);
    if (nextRow !== undefined && nextColumn !== undefined) return orient(nextRow, nextColumn);
  }

  function assignment(formula: string) {
    const equals = formula.indexOf('=');
    if (equals < 0) return formula;
    const lhs = formula.slice(0, equals);
    const target = readReference(lhs.trim());
    if (!target?.row || !target.column || /[+-]/.test(target.row + target.column)) return formula;
    const rhs = formula.slice(equals + 1);
    const oldDestination = resolveAddress(target, { row: 0, column: 0 }, height, width);
    const mapped = mapCell(oldDestination);
    if (!mapped) return lhs.replace(lhs.trim(), brokenReference) + '=' + rhs;
    const destination: Address = mapped;

    function write(address: Address, original: CellReference, fallback = destination) {
      const reference = transposed ? { row: original.column, column: original.row } : original;
      function axis(index: number, token: string | undefined, current: number, implicit: number, size: number, row: boolean) {
        if (token ? (row || token !== 'I') && resolveIndex(token, current, size) === index : implicit === index) return token ?? '';
        if (token && /^[+-]/.test(token)) return (index >= current ? '+' : '') + String(index - current);
        return String(index + 1);
      }
      const row = axis(address.row, reference.row, destination.row, fallback.row, rows.length, true);
      const column = axis(address.column, reference.column, destination.column, fallback.column, columns.length, false);
      return (row ? '@' + row : '') + (column ? '$' + column : '') || `@${address.row + 1}$${address.column + 1}`;
    }

    const references = [...rhs.matchAll(new RegExp(cellReference.source, 'g'))];
    let result = '';
    let offset = 0;
    for (let index = 0; index < references.length; index++) {
      const first = references[index];
      const start = first.index;
      let end = start + first[0].length;
      const firstReference = readReference(first[0])!;
      const next = references[index + 1];
      const separator = next ? rhs.slice(end, next.index) : '';
      const firstCell = resolveAddress(firstReference, oldDestination, height, width);
      let replacement = brokenReference;
      if (next && /^\s*\.\.\s*$/.test(separator)) {
        const lastReference = readReference(next[0])!;
        const lastCell = resolveAddress(lastReference, oldDestination, height, width, firstCell);
        const mappedRows = rowAxis.range(firstCell.row, lastCell.row);
        const mappedColumns = columnAxis.range(firstCell.column, lastCell.column);
        if (mappedRows && mappedColumns) {
          const start = orient(mappedRows[0], mappedColumns[0]);
          const end = orient(mappedRows[1], mappedColumns[1]);
          replacement = write(start, firstReference) + separator + write(end, lastReference, start);
        }
        end = next.index + next[0].length;
        index++;
      } else {
        const cell = mapCell(firstCell);
        if (cell) replacement = write(cell, firstReference);
      }
      result += rhs.slice(offset, start) + replacement;
      offset = end;
    }
    return lhs.replace(lhs.trim(), write(destination, target)) + '=' + result + rhs.slice(offset);
  }

  return source.split('::').map((formula) => {
    try { return assignment(formula); }
    catch { return formula; } // Keep existing out-of-bounds references available for correction.
  }).join('::');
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
    if (formula.includes(brokenReference)) throw new Error('A table edit broke a formula reference (#REF!). Update the formula before recalculating.');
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
