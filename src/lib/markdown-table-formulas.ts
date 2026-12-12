export const tableFormulaComment = /^<!--\s*TBLFM:\s*(.*?)\s*-->$/;

export function numericTableValue(value: string) {
  return /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value) ? Number(value) : NaN;
}

export function summarizeTableValues(values: string[], kind: 'sum' | 'mean') {
  const numbers = values.map(numericTableValue).filter(Number.isFinite);
  if (!numbers.length) return;
  const sum = numbers.reduce((total, number) => total + number, 0);
  const result = kind === 'mean' ? sum / numbers.length : sum;
  return Number.isFinite(result) ? String(Number(result.toPrecision(15))) : undefined;
}

interface Address { row: number; column: number }

const reference = /^(?:@([<>I]|[+-]?\d+))?(?:\$([<>]|[+-]?\d+))?$/;

function resolveIndex(token: string | undefined, current: number, count: number) {
  if (!token) return current;
  if (token === '<') return 0;
  if (token === '>') return count - 1;
  if (token === 'I') return 1;
  return /^[+-]/.test(token) ? current + Number(token) : Number(token) - 1;
}

function resolveAddress(match: RegExpExecArray, current: Address, height: number, width: number, fallback = current): Address {
  const row = match[1] ? resolveIndex(match[1], current.row, height) : fallback.row;
  const column = match[2] ? resolveIndex(match[2], current.column, width) : fallback.column;
  if (row < 0 || row >= height || column < 0 || column >= width) {
    throw new Error('A table formula refers to a cell outside the table.');
  }
  return { row, column };
}

export function calculateTableFormulas(rows: string[][], width: number, formulas: string[]) {
  for (const formula of formulas.flatMap((line) => line.split('::'))) {
    const expression = /^([^=]+?)\s*=\s*(sum|mean)\(\s*([^()]+?)\s*\)$/i.exec(formula.trim());
    const target = expression && reference.exec(expression[1].trim());
    const endpoints = expression?.[3].split('..').map((part) => reference.exec(part.trim())) ?? [];
    const [first, last = first] = endpoints;
    if (!expression || !target?.[1] || !target[2] || /[+-]/.test(target[1] + target[2]) ||
      !first || !last || !(first[1] || first[2]) || !(last[1] || last[2]) || endpoints.length > 2) {
      throw new Error('Table formulas support sum and mean with a single destination cell and a cell range.');
    }

    const destination = resolveAddress(target, { row: 0, column: 0 }, rows.length, width);
    const start = resolveAddress(first, destination, rows.length, width);
    const end = resolveAddress(last, destination, rows.length, width, start);
    if (endpoints.length === 1 && !first[1]) {
      start.row = 0;
      end.row = rows.length - 1;
    }
    if (endpoints.length === 1 && !first[2]) {
      start.column = 0;
      end.column = width - 1;
    }
    const rowStart = Math.min(start.row, end.row);
    const rowEnd = Math.max(start.row, end.row);
    const columnStart = Math.min(start.column, end.column);
    const columnEnd = Math.max(start.column, end.column);
    if (rowStart <= destination.row && destination.row <= rowEnd &&
      columnStart <= destination.column && destination.column <= columnEnd) {
      throw new Error('A table formula cannot include its own result cell.');
    }
    const values: string[] = [];
    for (let row = rowStart; row <= rowEnd; row++) {
      values.push(...rows[row].slice(columnStart, columnEnd + 1));
    }
    const result = summarizeTableValues(values, expression[2].toLowerCase() === 'sum' ? 'sum' : 'mean');
    if (result === undefined) throw new Error('A table formula needs numeric cells and a finite result.');
    rows[destination.row][destination.column] = result;
  }
}
