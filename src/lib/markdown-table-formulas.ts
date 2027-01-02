import { t } from './i18n.svelte';
import { call, compare, functions, list, number, type Argument, type Value } from './table-functions';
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
type CustomAggregate = (values: readonly string[]) => number;
const aggregates = new Map<string, CustomAggregate>();

export function registerTableFormula(name: string, aggregate: CustomAggregate) {
  const key = name.toLowerCase();
  if (!/^[a-z]+$/.test(key) || ['sum', 'mean', 'min', 'max', 'count'].includes(key) || Object.hasOwn(functions, key) || aggregates.has(key))
    throw new Error(t('Invalid or duplicate table formula name'));
  aggregates.set(key, aggregate);
  return () => { if (aggregates.get(key) === aggregate) aggregates.delete(key); };
}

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
  /|"(?:[^"]|"")*"|\[[^\]]+\]|(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?|[a-zA-Z]+|\.\.|<=|>=|<>|!=|[=<>+*/,()-]/.source + ')', 'y');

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
    throw new Error(t('A table formula refers to a cell outside the table.'));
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
    if ((!target?.column || /[+-]/.test(lhs)) && !/^\[[^\]]+\]$/.test(lhs.trim())) return formula;
    const rhs = formula.slice(equals + 1);
    const oldDestination = resolveAddress(target ?? {}, { row: 0, column: 0 }, height, width);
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

    const masked = rhs.replace(/"(?:[^"]|"")*"|\[[^\]]+\]/g, text => ' '.repeat(text.length));
    const references = [...masked.matchAll(new RegExp(cellReference.source, 'g'))];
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
    return (target ? lhs.replace(lhs.trim(), write(destination, target)) : lhs) + '=' + result + rhs.slice(offset);
  }

  return splitAssignments(source).map((formula) => {
    try { return assignment(formula); }
    catch { return formula; } // Keep existing out-of-bounds references available for correction.
  }).join('::');
}

export const formulaNames = () => ['sum','mean','min','max','count', ...Object.keys(functions), ...aggregates.keys()];
export interface FormulaSheet { rows: string[][]; formulas: string[] }
type ResolveSheet = (path: string, index: number, parent: FormulaSheet) => FormulaSheet | undefined;

// Compile to thunks so unused conditional branches never read dependencies.
function compile(source: string, read: (ref: string, range: boolean) => Value,
  external: Parameters<typeof call>[2]) {
  const tokens = new RegExp(formulaToken);
  const invalid = () => Error(t('Invalid table formula.'));
  let token = '', depth = 0;
  function advance() {
    const previous = token;
    if (tokens.lastIndex === source.length) token = '';
    else {
      const match = tokens.exec(source);
      if (!match) throw invalid();
      token = match[1];
    }
    return previous;
  }
  function take(value: string) {
    if (token !== value) return false;
    advance();
    return true;
  }
  function atom(range: boolean): Argument {
    if (take('(')) {
      const result = expression(false);
      if (!take(')')) throw invalid();
      return result;
    }
    let raw = advance();
    if (raw.startsWith('"')) return () => raw.slice(1,-1).replaceAll('""','"');
    if (readReference(raw) || raw.startsWith('[')) {
      if (take('..')) raw += '..' + advance();
      return () => read(raw, range);
    }
    if (Number.isFinite(numericTableValue(raw))) return () => Number(raw);
    if (!raw || !take('(')) throw invalid();
    const name = raw.toLowerCase();
    const args: Argument[] = [];
    if (!take(')')) {
      do {
        const vector = ['median','stdev','percentile','countif','sumif','index'].includes(name) && !args.length ||
          name === 'sumif' && args.length === 2 || ['match','lookup'].includes(name) && args.length > 0 ||
          !Object.hasOwn(functions,name);
        args.push(expression(vector));
      } while (take(','));
      if (!take(')')) throw invalid();
    }
    return () => {
      const custom = aggregates.get(name);
      if (custom || ['sum','mean','max','min','count'].includes(name)) {
        const values = args.flatMap(a => list(a()));
        const result = custom ? custom(values) : aggregateValues(values, name as Aggregation);
        if (result === undefined || !Number.isFinite(result)) throw Error(t('A table formula needs numeric cells and a finite result.'));
        return result;
      }
      return call(name,args,external);
    };
  }
  function expression(range: boolean, min = 1): Argument {
    if (++depth > 64) throw Error(t('Table formula parentheses are nested too deeply.'));
    let sign = 1, signed = false;
    while (token === '+' || token === '-') {
      signed = true;
      if (advance() === '-') sign *= -1;
    }
    const first = atom(range);
    let left: Argument = signed ? () => sign * number(first()) : first;
    while (true) {
      const priority = /^[*/]$/.test(token) ? 3 : /^[+-]$/.test(token) ? 2 : /^(=|<>|!=|<=?|>=?)$/.test(token) ? 1 : 0;
      if (priority < min) break;
      const op = advance(), a = left, b = expression(false,priority+1);
      left = () => {
        if (priority === 1) return compare(a(),op,b());
        const x = number(a()), y = number(b());
        if (op === '/' && !y) throw Error(t('A table formula cannot divide by zero.'));
        return op === '+' ? x+y : op === '-' ? x-y : op === '*' ? x*y : x/y;
      };
    }
    depth--;
    return left;
  }
  advance();
  const run = expression(false);
  if (token) throw invalid();
  return run;
}

function splitAssignments(source: string) {
  const lines: string[] = [];
  let start = 0;
  for (const match of source.matchAll(/"(?:[^"]|"")*"|\[[^\]]+\]|::/g)) {
    if (match[0] !== '::') continue;
    lines.push(source.slice(start, match.index));
    start = match.index + 2;
  }
  return [...lines, source.slice(start)];
}

export function calculateTableFormulas(rows: string[][], width: number, formulas: string[], resolve?: ResolveSheet) {
  const root = {rows, formulas};
  const sheets = new Map<string[][], ReturnType<typeof prepare>>();
  let depth = 0, budget = 2_000_000;
  function prepare(sheet: FormulaSheet) {
    const grid = sheet.rows, height = grid.length, size = grid === rows ? width : grid[0].length;
    const jobs = new Map<number,string>(), results = new Map<number,string>(), active = new Set<number>();
    const aliases = new Map<string,string>();
    for (const line of sheet.formulas.flatMap(splitAssignments)) {
      if (line.replace(/"(?:[^"]|"")*"|\[[^\]]+\]/g, '').includes(brokenReference)) throw Error(t('A table edit broke a formula reference (#REF!). Update the formula before recalculating.'));
      const assignment = /^([^=]+)=(.+)$/.exec(line.trim());
      if (!assignment) throw Error(t('Invalid table formula.'));
      const lhs = assignment[1].trim(), rhs = assignment[2].trim();
      if (/^\[[^\]]+\]$/.test(lhs)) {
        aliases.set(lhs,rhs);
        continue;
      }
      const target = readReference(lhs);
      if (!target?.column || /[+-]/.test(lhs)) throw Error(t('A table formula needs one destination cell, such as @2$3.'));
      const dest = resolveAddress(target,{row:0,column:0},height,size);
      for (let r = target.row ? dest.row : 1; r <= (target.row ? dest.row : height-1); r++) {
        if (--budget < 0) throw Error('#LIMIT!');
        jobs.set(r*size+dest.column,rhs);
      }
    }
    function cell(row: number, column: number): string {
      if (--budget < 0) throw Error('#LIMIT!');
      const id = row*size+column;
      if (!jobs.has(id)) return grid[row][column];
      if (results.has(id)) return results.get(id)!;
      if (active.has(id)) throw Error(t('#CYCLE! A table formula cannot include its own result cell.'));
      if (++depth > 256) throw Error('#LIMIT!');
      active.add(id);
      const dest = {row,column};
      const run = compile(jobs.get(id)!, (ref,range) => read(ref,range,dest), (path,index,ref) => {
        const other = resolve?.(path,index,sheet);
        if (!other) throw Error('#REF!');
        const data = sheets.get(other.rows) ?? prepare(other);
        return data.read(ref,false,dest);
      });
      const value = run();
      if (typeof value === 'number' && !Number.isFinite(value)) throw Error(t('A table formula needs a finite result.'));
      const text = typeof value === 'number' ? formatResult(value) : Array.isArray(value) ? value.join(', ') : value;
      if (text.length > 65536) throw Error('#LIMIT!');
      results.set(id,text);
      active.delete(id);
      depth--;
      return text;
    }
    function read(raw: string, range: boolean, dest: Address): Value {
      const ref = aliases.get(raw) ?? raw;
      if (/^\[[^\]]+\]$/.test(ref)) {
        const name = ref.slice(1,-1), col = grid[0].indexOf(name);
        if (col < 0 || grid[0].lastIndexOf(name) !== col) throw Error('#NAME?');
        if (range) return grid.slice(1).map((_,i) => cell(i+1,col));
        if (dest.row >= height) throw Error('#REF!');
        return cell(dest.row,col);
      }
      const parts = ref.split('..'), first = readReference(parts[0]), last = readReference(parts[1] ?? '');
      if (!first || parts.length > 2 || parts.length === 2 && !last) throw Error('#REF!');
      const a = resolveAddress(first,dest,height,size);
      if (!last && (!range || first.row && first.column)) return cell(a.row,a.column);
      const b = last ? resolveAddress(last,dest,height,size,a) : {...a};
      if (!last && !first.row) { a.row = 0; b.row = height-1; }
      if (!last && !first.column) { a.column = 0; b.column = size-1; }
      const values: string[] = [];
      for (let r = Math.min(a.row,b.row); r <= Math.max(a.row,b.row); r++)
        for (let c = Math.min(a.column,b.column); c <= Math.max(a.column,b.column); c++) values.push(cell(r,c));
      return values;
    }
    const data = {read,cell,jobs,results};
    sheets.set(grid,data);
    return data;
  }
  const data = prepare(root);
  for (const id of data.jobs.keys()) data.cell(Math.floor(id/width),id%width);
  for (const [id,value] of data.results) rows[Math.floor(id/width)][id%width] = value;
}
