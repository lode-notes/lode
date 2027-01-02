import { t } from './i18n.svelte';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { EditorState, type TransactionSpec } from '@codemirror/state';
import type { FormulaSheet } from './markdown-table-formulas';
import type { SyntaxNode } from '@lezer/common';
import { parser, Table as MarkdownTable } from '@lezer/markdown';
import { frontmatter } from './frontmatter';
import { calculateTableFormulas, numericTableValue, remapTableFormula, summarizeTableValues, tableFormulaComment } from './markdown-table-formulas';

type Alignment = '' | 'left' | 'center' | 'right';

interface Cell {
  value: string;
  start: number;
  from: number;
  to: number;
}

interface Row {
  from: number;
  to: number;
  cells: Cell[];
}

export interface Table {
  rows: Row[];
  alignments: Alignment[];
  headerPrefix: string;
  continuation: string;
  from: number;
  to: number;
  row: number;
  column: number;
  formulas: { from: number; source: string }[];
  end: number;
}

export interface TableCellRange {
  /** Row-major indices when the selection has gaps. */
  selected?: ReadonlySet<number>;
  top: number;
  bottom: number;
  left: number;
  right: number;
}

function readRow(text: string, from: number, includeOpenCell = false): Row {
  const cells: Cell[] = [];
  let start = 0;
  function addCell(end: number) {
    const raw = text.slice(start, end);
    const value = raw.replace(/^[ \t]+|[ \t]+$/g, '');
    const offset = value ? raw.match(/^[ \t]*/)?.[0].length ?? 0 : Math.min(1, raw.length);
    cells.push({ value, start: from + start, from: from + start + offset, to: from + start + offset + value.length });
  }
  for (let index = 0; index < text.length; index++) {
    if (text[index] === '\\') {
      index++;
    } else if (text[index] === '|') {
      if (index !== 0) addCell(index);
      start = index + 1;
    }
  }
  if (includeOpenCell || /[^ \t]/.test(text.slice(start)) || !cells.length) addCell(text.length);
  return { from, to: from + text.length, cells };
}

function columnAt(cells: Cell[], position: number) {
  const next = cells.findIndex(({ start }) => position < start);
  return next < 0 ? cells.length - 1 : Math.max(0, next - 1);
}

function cellAlignment({ value }: Cell): Alignment {
  if (value.startsWith(':')) return value.endsWith(':') ? 'center' : 'left';
  return value.endsWith(':') ? 'right' : '';
}

function isTableDivider(cells: Cell[]) {
  return cells.every(({ value }) => /^:?-+:?$/.test(value));
}

const clipboardTableParser = parser.configure(MarkdownTable);

export function readClipboardGrid(markdown: string) {
  if (!markdown.includes('|')) return;
  const source = markdown.trim().replace(/\r\n?/g, '\n');
  const table = clipboardTableParser.parse(source).topNode.firstChild;
  if (table?.name !== 'Table' || table.nextSibling) return;
  const header = table.getChild('TableHeader')!;
  const divider = table.getChild('TableDelimiter')!;
  const readCells = ({ from, to }: SyntaxNode) => readRow(source.slice(from, to), from).cells;
  const width = readCells(divider).length;
  const rows = [header, ...table.getChildren('TableRow')].map(readCells);
  if (rows[0].length !== width || rows.some((cells) => cells.length > width)) return;
  return rows.map((cells) => Array.from({ length: width }, (_, column) => cells[column]?.value ?? ''));
}

export function readClipboardTableRow(text: string) {
  const source = text.trim();
  // Only treat a standalone pipe-delimited row as a grid if it has both outer pipes.
  if (!/^\|[^\r\n]*?(?<!\\)(?:\\\\)*\|$/.test(source)) return;
  const cells = readRow(source, 0).cells;
  if (cells.length > 1) return [cells.map(({ value }) => value)];
}

function tableNodeAt(state: EditorState, position: number) {
  const tree = ensureSyntaxTree(state, state.doc.lineAt(position).to, 15) ?? syntaxTree(state);
  for (const side of [1, -1] as const) {
    for (let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(position, side); node; node = node.parent) {
      if (node.name === 'Table') return node;
    }
  }
}

function formulasAfter(state: EditorState, to: number, continuation: string) {
  const formulas: Table['formulas'] = [];
  let end = to;
  let number = state.doc.lineAt(to).number + 1;
  if (number <= state.doc.lines) {
    const { text } = state.doc.line(number);
    if (!text.trim() || text.startsWith(continuation) && !text.slice(continuation.length).trim()) number++;
  }
  for (; number <= state.doc.lines; number++) {
    const line = state.doc.line(number);
    if (!line.text.startsWith(continuation)) break;
    const text = line.text.slice(continuation.length);
    const trimmed = text.trimStart();
    const match = tableFormulaComment.exec(trimmed.trimEnd());
    if (!match) break;
    const from = line.from + continuation.length + text.length - trimmed.length + match[1].length;
    formulas.push({ from, source: match[2] });
    end = line.to;
  }
  return { formulas, end };
}

export function tableAt(state: EditorState, position = state.selection.main.head): Table | undefined {
  const line = state.doc.lineAt(position);
  const node = tableNodeAt(state, line.to);
  if (!node) return;
  return readTable(state, node, position);
}

export function readTable(state: EditorState, node: SyntaxNode, position = node.from): Table | undefined {
  const header = node.getChild('TableHeader');
  const separator = node.getChild('TableDelimiter');
  if (!header || !separator) return;
  const rows = [header, ...node.getChildren('TableRow')].map(({ from, to }) => readRow(state.sliceDoc(from, to), from));
  const separatorCells = readRow(state.sliceDoc(separator.from, separator.to), separator.from).cells;
  const alignments = separatorCells.map(cellAlignment);
  if (alignments.length !== rows[0].cells.length) return;
  const row = rows.findIndex(({ from, to }) => from <= position && position <= to);
  if (row < 0 && (position < separator.from || position > separator.to)) return;
  const cells = row < 0 ? separatorCells : rows[row].cells;
  const continuation = state.sliceDoc(state.doc.lineAt(separator.from).from, separator.from);
  return {
    rows, alignments, row, column: columnAt(cells, position),
    from: state.doc.lineAt(header.from).from, to: node.to,
    headerPrefix: state.sliceDoc(state.doc.lineAt(header.from).from, header.from),
    continuation, ...formulasAfter(state, node.to, continuation),
  };
}

export function tableCellPosition(state: EditorState, position: number, row: number, column: number) {
  const table = tableAt(state, position);
  const line = table?.rows[row];
  return line?.cells[column]?.to ?? line?.cells.at(-1)?.to ?? position;
}

export function tableValues(table: Table) {
  return table.rows.map(({ cells }) => {
    const values = cells.map(({ value }) => value);
    while (values.length < table.alignments.length) values.push('');
    return values;
  });
}

const emptyRow = (columns: number): string[] => Array.from({ length: columns }, () => '');

function renderTable(rows: string[][], alignments: Alignment[], headerPrefix = '', continuation = '') {
  const widths = alignments.map((alignment) => 3 + Number(alignment !== '') + Number(alignment === 'center'));
  for (const row of rows) {
    row.forEach((value, index) => { widths[index] = Math.max(widths[index] ?? 3, value.length); });
  }
  const lines = rows.map((row, index) => (index ? continuation : headerPrefix) + '| ' + row.map((value, column) => {
    const padding = widths[column] - value.length;
    const left = alignments[column] === 'right' ? padding : alignments[column] === 'center' ? Math.floor(padding / 2) : 0;
    return ' '.repeat(left) + value + ' '.repeat(padding - left);
  }).join(' | ') + ' |');
  const separators = alignments.map((alignment, index) => {
    const left = alignment === 'left' || alignment === 'center' ? ':' : '';
    const right = alignment === 'right' || alignment === 'center' ? ':' : '';
    return left + '-'.repeat(widths[index] - left.length - right.length) + right;
  });
  const divider = continuation + '| ' + separators.join(' | ') + ' |';
  const text = [lines[0], divider, ...lines.slice(1)].join('\n');
  return {
    text,
    position(row: number, column: number, offset?: number) {
      const prefix = row ? continuation : headerPrefix;
      const start = prefix.length + (row ? divider.length + 1 +
        lines.slice(0, row).reduce((length, line) => length + line.length + 1, 0) : 0);
      const cell = readRow(lines[row].slice(prefix.length), 0).cells[column];
      return start + (offset === undefined ? cell.to : Math.min(cell.from + offset, cell.to));
    },
  };
}

function tableTextChange(original: string, replacement: string, from: number) {
  if (original === replacement) return;
  let start = 0;
  while (start < original.length && original[start] === replacement[start]) start++;
  let end = 0;
  while (end < Math.min(original.length, replacement.length) - start &&
    original[original.length - end - 1] === replacement[replacement.length - end - 1]) end++;
  return { from: from + start, to: from + original.length - end, insert: replacement.slice(start, replacement.length - end) };
}

function replaceTable(state: EditorState, table: Table, rows: string[][], alignments: Alignment[], row: number, column: number, offset?: number): TransactionSpec {
  const rendered = renderTable(rows, alignments, table.headerPrefix, table.continuation);
  return {
    changes: tableTextChange(state.sliceDoc(table.from, table.to), rendered.text, table.from),
    selection: { anchor: table.from + rendered.position(row, column, offset) },
    scrollIntoView: true,
  };
}

function replaceTableStructure(state: EditorState, table: Table, rows: string[][], alignments: Alignment[], row: number, column: number,
  oldRows: string[][], oldColumns: number[], transposed = false,
  transaction = replaceTable(state, table, rows, alignments, row, column)): TransactionSpec {
  const height = oldRows.length;
  const width = table.alignments.length;
  if (!table.formulas.length || (!transposed && rows.length === height && oldColumns.length === width &&
      rows.every((cells, index) => cells === oldRows[index]) && oldColumns.every((column, index) => column === index))) return transaction;
  const oldPositions = new Map(oldRows.map((cells, index) => [cells, index]));
  const rowOrder = transposed ? rows.map((_, index) => oldColumns[index] ?? -1) : rows.map((cells) => oldPositions.get(cells) ?? -1);
  const columnOrder = transposed ? oldRows.map((_, index) => index) : oldColumns;
  const changes = table.formulas.flatMap(({ from, source }) => {
    const rewritten = remapTableFormula(source, { rows: rowOrder, columns: columnOrder, height, width, transposed });
    const change = tableTextChange(source, rewritten, from);
    return change ? [change] : [];
  });
  return changes.length ? { ...transaction, changes: [transaction.changes ?? [], ...changes] } : transaction;
}

export const defaultTableColumns = 3;

function inFrontmatter(state: EditorState, position: number) {
  return /^\uFEFF?---[ \t]*$/.test(state.doc.line(1).text) && position < (frontmatter(state.doc.toString())?.end ?? 0);
}

export function insertTable(state: EditorState, columns = defaultTableColumns, height = 3): TransactionSpec | undefined {
  if (state.readOnly || state.selection.ranges.length !== 1) return;
  const line = state.doc.lineAt(state.selection.main.to);
  if (inFrontmatter(state, line.from)) return;
  const tree = ensureSyntaxTree(state, line.to, 15) ?? syntaxTree(state);
  for (let node: ReturnType<typeof tree.resolveInner> | null = tree.resolveInner(line.to, -1); node; node = node.parent) {
    if (['Table', 'FencedCode', 'CodeBlock', 'HTMLBlock'].includes(node.name)) return;
  }
  const blank = !line.text.trim();
  const from = blank ? line.from : line.to;
  const before = blank ? (line.number > 1 && state.doc.line(line.number - 1).text.trim() ? '\n' : '') : '\n\n';
  const after = line.number === state.doc.lines ? '\n\n' : state.doc.line(line.number + 1).text.trim() ? '\n' : '';
  const rendered = renderTable(Array.from({ length: height }, () => emptyRow(columns)), Array<Alignment>(columns).fill(''));
  return {
    changes: { from, to: line.to, insert: before + rendered.text + after },
    selection: { anchor: from + before.length + rendered.position(0, 0) },
    scrollIntoView: true,
  };
}

type TableDirection = 'next' | 'previous' | 'row';

function navigateTableDraft(state: EditorState, direction: TableDirection): TransactionSpec | undefined {
  const selection = state.selection.main;
  if (!selection.empty) return;
  const line = state.doc.lineAt(selection.head);
  const prefix = /^ {0,3}(?=\|)/.exec(line.text)?.[0];
  if (prefix === undefined) return;
  const tree = ensureSyntaxTree(state, line.to, 15) ?? syntaxTree(state);
  let block = tree.resolveInner(line.to, -1);
  while (block.parent && block.parent.name !== 'Document') block = block.parent;
  const from = line.from + prefix.length;
  if (block.name !== 'Paragraph' || block.from !== from || block.to !== line.to) return;
  if (inFrontmatter(state, line.from)) return;

  const { cells } = readRow(line.text.slice(prefix.length), from, true);
  if (!cells.some(({ value }) => value)) return;
  const column = columnAt(cells, selection.head);
  if (direction === 'previous') {
    if (column > 0) return { selection: { anchor: cells[column - 1].to }, scrollIntoView: true };
    return;
  }
  if (direction === 'next') {
    const next = cells[column + 1];
    if (next) return { selection: { anchor: next.to }, scrollIntoView: true };
    if (!cells[column].value) return { selection: { anchor: line.to }, scrollIntoView: true };
    const insert = ' | ';
    return { changes: { from: line.to, insert }, selection: { anchor: line.to + insert.length }, scrollIntoView: true };
  }

  const headers = cells.map(({ value }) => value);
  if (!headers.at(-1)) headers.pop();
  const rendered = renderTable([headers, emptyRow(headers.length)], Array<Alignment>(headers.length).fill(''), prefix, prefix);
  const after = line.number < state.doc.lines && state.doc.line(line.number + 1).text.trim() ? '\n' : '';
  return {
    changes: { from: line.from, to: line.to, insert: rendered.text + after },
    selection: { anchor: line.from + rendered.position(1, 0) },
    scrollIntoView: true,
  };
}

export function navigateTable(state: EditorState, direction: TableDirection): TransactionSpec | undefined {
  if (state.readOnly || state.selection.ranges.length !== 1) return;
  const selection = state.selection.main;
  if (state.doc.lineAt(selection.from).number !== state.doc.lineAt(selection.to).number) return;
  const table = tableAt(state);
  if (!table) return navigateTableDraft(state, direction);
  let { row, column } = table;
  const rows = tableValues(table);
  if (direction === 'previous') {
    if (row < 0) row = 0;
    else if (column > 0) column--;
    else if (row > 0) column = rows[--row].length - 1;
    else return;
  } else if (row >= 0 && direction === 'next' && column < rows[row].length - 1) {
    column++;
  } else {
    row = row < 0 ? 1 : row + 1;
    column = 0;
  }
  if (row === rows.length) {
    const next = [...rows, emptyRow(table.alignments.length)];
    return replaceTableStructure(state, table, next, table.alignments, row, column, rows, table.alignments.map((_, index) => index));
  }
  return replaceTable(state, table, rows, table.alignments, row, column);
}

export function leaveTable(state: EditorState): TransactionSpec | undefined {
  if (state.readOnly || state.selection.ranges.length !== 1) return;
  const table = tableAt(state);
  if (!table || state.doc.lineAt(state.selection.main.from).number !== state.doc.lineAt(state.selection.main.to).number) return;
  const last = state.doc.lineAt(table.end);
  const next = last.number < state.doc.lines ? state.doc.line(last.number + 1) : undefined;
  if (next && !next.text.trim()) {
    const following = next.number < state.doc.lines ? state.doc.line(next.number + 1) : undefined;
    if (following && !following.text.trim()) return { selection: { anchor: following.from }, scrollIntoView: true };
    return { changes: { from: next.from, insert: '\n' }, selection: { anchor: next.from + 1 }, scrollIntoView: true };
  }
  return {
    changes: { from: last.to, insert: '\n\n' },
    selection: { anchor: last.to + 2 },
    scrollIntoView: true,
  };
}

export function enterTable(state: EditorState): TransactionSpec | undefined {
  const table = tableAt(state);
  if (table && table.row === table.rows.length - 1) return leaveTable(state);
  return navigateTable(state, 'row');
}

export function escapeTablePipes(value: string) {
  return value.replace(/(\\*)\|/g, (match, slashes: string) => slashes.length % 2 ? match : '\\' + match);
}

export function editTableCell(state: EditorState, table: Table, row: number, column: number, value: string): TransactionSpec | undefined {
  const line = table.rows[row];
  const cell = line.cells[column];
  const escaped = escapeTablePipes(value.trim());
  if (escaped === (cell?.value ?? '')) return;
  const original = state.sliceDoc(line.from, line.to);
  if (cell && original.startsWith('| ') && original.endsWith(' |')) {
    const before = state.sliceDoc(cell.from - 1, cell.from);
    const after = state.sliceDoc(cell.to, cell.to + 1);
    if (before === ' ' && after === ' ') {
      return { changes: tableTextChange(cell.value, escaped, cell.from), selection: { anchor: cell.from + escaped.length } };
    }
  }
  // A compact or short row may need explicit separators to keep an empty cell in place.
  const cells = line.cells.map((item) => item.value);
  while (cells.length < table.alignments.length) cells.push('');
  cells[column] = escaped;
  const insert = '| ' + cells.join(' | ') + ' |';
  return {
    changes: tableTextChange(original, insert, line.from),
    selection: { anchor: readRow(insert, line.from).cells[column].to },
  };
}

export function fillTableCells(state: EditorState, table: Table, { top, bottom, left, right, selected }: TableCellRange, grid = [['']]) {
  if (selected) {
    const edits = [];
    for (const id of selected) {
      const row = Math.floor(id / table.alignments.length), column = id % table.alignments.length;
      const value = grid.length === 1 && grid[0].length === 1 ? grid[0][0] : grid[row - top]?.[column - left];
      if (value !== undefined) edits.push({ row, column, value });
    }
    return editTableCells(state, table, edits) ?? {};
  }
  const rows = tableValues(table);
  const single = grid.length === 1 && grid[0].length === 1;
  for (let row = top; row <= bottom; row++) {
    for (let column = left; column <= right; column++) {
      const value = single ? grid[0][0] : grid[row - top]?.[column - left];
      if (value !== undefined) rows[row][column] = escapeTablePipes(value.trim());
    }
  }
  return replaceTable(state, table, rows, table.alignments, top, left);
}

export function replaceTableGrid(state: EditorState, table: Table, grid: readonly (readonly string[])[]) {
  const width = grid[0]?.length;
  if (!width || table.formulas.length || grid.some(row => row.length !== width ||
      row.some(value => typeof value !== 'string'))) return;
  const rows = grid.map(row => row.map(value => escapeTablePipes(value.trim().replace(/\r\n?|\n/g, '<br>'))));
  const alignments = Array.from({length: width}, (_, i) => table.alignments[i] ?? '');
  return replaceTable(state, table, rows, alignments, 0, 0);
}

export function editTableCells(state: EditorState, table: Table, edits: readonly { row: number; column: number; value: string }[]) {
  const rows = new Map<number, string[]>();
  for (const { row, column, value } of edits) {
    if (!Number.isInteger(row) || !Number.isInteger(column) || !table.rows[row] ||
        column < 0 || column >= table.alignments.length || typeof value !== 'string') return;
    const cells = rows.get(row) ?? table.rows[row].cells.map(cell => cell.value);
    while (cells.length < table.alignments.length) cells.push('');
    cells[column] = escapeTablePipes(value.trim().replace(/\r\n?|\n/g, '<br>'));
    rows.set(row, cells);
  }
  const changes = [];
  for (const [index, cells] of rows) {
    const line = table.rows[index];
    if (cells.every((value, column) => value === (line.cells[column]?.value ?? ''))) continue;
    const change = tableTextChange(state.sliceDoc(line.from, line.to), `| ${cells.join(' | ')} |`, line.from);
    if (change) changes.push(change);
  }
  return changes.length ? { changes } : undefined;
}

export const clearTableCells = fillTableCells;

function calculate(state: EditorState, table: Table, rows: string[][], formulas: string[], notes: Record<string,string>) {
  const books = new Map<string,FormulaSheet[]>();
  const paths = new Map<FormulaSheet,string>();
  calculateTableFormulas(rows,table.alignments.length,formulas,(path,index,parent) => {
    const key = path || paths.get(parent) || '';
    if (!books.has(key)) {
      if (key && !Object.hasOwn(notes,key)) throw Error('#REF!');
      const doc = key ? EditorState.create({doc:notes[key]}) : state;
      const sheets: FormulaSheet[] = [];
      clipboardTableParser.parse(doc.doc.toString()).iterate({enter(node) {
        if (node.name !== 'Table') return;
        const source = readTable(doc,node.node);
        if (!source) return;
        const sheet = !key && source.from === table.from ? {rows, formulas} :
          {rows:tableValues(source), formulas:source.formulas.map(f => f.source)};
        sheets.push(sheet);
        paths.set(sheet,key);
        return false;
      }});
      books.set(key,sheets);
    }
    return books.get(key)![index-1];
  });
}

export function formulaChange(state: EditorState, table: Table, formulas: string[], notes: Record<string,string> = {}) {
  if (formulas.some(s => !s.trim() || /[\r\n]|-->|<!--/.test(s))) throw Error('#VALUE!');
  const rows = tableValues(table);
  calculate(state,table,rows,formulas,notes);
  const edits = rows.flatMap((cells,row) => cells.flatMap((value,column) =>
    value === (table.rows[row].cells[column]?.value ?? '') ? [] : [{row,column,value}]));
  const changes = editTableCells(state,table,edits)?.changes ?? [];
  const original = table.formulas;
  if (original.map(f => f.source).join(' :: ') !== formulas.join(' :: ')) {
    const prefix = table.continuation;
    const from = original.length ? state.doc.lineAt(original[0].from).from : table.to;
    const insert = (original.length ? '' : `\n${prefix}\n`) +
      formulas.map(s => `${prefix}<!-- TBLFM: ${s} -->`).join('\n');
    changes.push({from,to:table.end,insert});
  }
  return changes.length ? {changes} : undefined;
}

export type TableResize = 'add-row' | 'add-column' | 'remove-row' | 'remove-column';

export type AxisEdit = 'before' | 'after' | 'duplicate' | 'delete' | 'clean' | 'move' | 'up' | 'down';

export function editTableAxis(state: EditorState, table: Table, axis: 'row' | 'column', action: AxisEdit,
  indices: number[], amount = 1) {
  if (state.readOnly || !Number.isInteger(amount)) return;
  const rows = tableValues(table);
  const width = table.alignments.length;
  const vertical = axis === 'row';
  const order = Array.from({ length: vertical ? rows.length : width }, (_, i) => i);
  const requested = new Set(indices);
  const selected = order.filter(i => action !== 'clean' ? requested.has(i)
    : vertical ? i > 0 && rows[i].every(value => !value.trim()) : rows.every(row => !row[i].trim()));
  if (action === 'clean' && selected.length === order.length) selected.shift();
  if (!selected.length || (vertical && !selected[0])) return;
  const chosen = new Set(selected);
  const rest = order.filter(i => !chosen.has(i));
  const first = selected[0], last = selected[selected.length - 1];
  let at = first;
  let next = order.slice();
  let copies: number[] = [];
  if (action === 'delete' || action === 'clean') {
    if (!rest.length) return;
    next = rest;
    at = Math.min(first, rest.length - 1);
  } else if (action === 'move') {
    if (amount < Number(vertical) || amount > order.length) return;
    at = rest.filter(i => i < amount).length;
    next = rest;
    next.splice(at, 0, ...selected);
  } else if (action === 'up' || action === 'down') {
    const step = action === 'up' ? -1 : 1;
    if (first + step < Number(vertical) || last + step >= order.length) return;
    for (const i of step < 0 ? selected : selected.slice().reverse()) swap(next, i, i + step);
    at += step;
  } else {
    if (amount < 1 || amount > 1000) return;
    if (action !== 'before') at = last + 1;
    if (action === 'duplicate') copies = selected;
    next.splice(at, 0, ...Array(copies.length || amount).fill(-1));
  }
  if (next.length === order.length && next.every((v, i) => v === i)) return;
  // Copies carry values and alignment, but only originals own formula coordinates.
  const source = next.map((v, i) => v < 0 ? copies[i - at] ?? -1 : v);
  const values = vertical ? next.map((v, i) => v >= 0 ? rows[v] : rows[source[i]]?.slice() ?? emptyRow(width)) : rows;
  if (!vertical) for (const row of rows) row.splice(0, width, ...source.map(i => row[i] ?? ''));
  const alignments = vertical ? table.alignments : source.map(i => table.alignments[i] ?? '');
  const change = replaceTableStructure(state, table, values, alignments, vertical ? at : 0, vertical ? 0 : at,
    rows, vertical ? table.alignments.map((_, i) => i) : next);
  return { change, positions: next.flatMap((v, i) => chosen.has(v) ? [i] : []) };
}

export function resizeTable(state: EditorState, table: Table, action: TableResize, count: number): TransactionSpec | undefined {
  const rows = tableValues(table);
  const oldRows = [...rows];
  const alignments = [...table.alignments];
  const columns = alignments.map((_, index) => index);
  let row = 0;
  let column = 0;
  if (!Number.isInteger(count) || count < 1) return;
  switch (action) {
    case 'add-row':
      rows.push(emptyRow(alignments.length));
      row = rows.length - 1;
      break;
    case 'add-column':
      for (const row of rows) row.splice(alignments.length, 0, '');
      alignments.push('');
      columns.push(-1);
      column = alignments.length - 1;
      break;
    case 'remove-row':
      if (count >= rows.length) return;
      rows.splice(-count);
      break;
    case 'remove-column':
      if (count >= alignments.length) return;
      for (const row of rows) row.splice(alignments.length - count, count);
      alignments.splice(-count);
      columns.splice(-count);
      break;
  }
  return replaceTableStructure(state, table, rows, alignments, row, column, oldRows, columns);
}

function formatTable(state: EditorState, table: Table) {
  const row = Math.max(0, table.row);
  const cell = table.rows[row].cells[table.column];
  const offset = table.row >= 0 && cell ? Math.max(0, state.selection.main.head - cell.from) : undefined;
  return replaceTable(state, table, tableValues(table), table.alignments, row, table.column, offset);
}

export function tablePasteTarget(state: EditorState, table = tableAt(state)) {
  if (state.selection.ranges.length !== 1 || !table || table.row < 0) return;
  const { from, to } = state.selection.main;
  const row = table.rows[table.row];
  if (row.from <= from && to <= row.to && columnAt(row.cells, from) === columnAt(row.cells, to)) return table;
}

export type ClipboardGrid = (string | null)[][];

export function planTablePaste(state: EditorState, table: Table, grid: ClipboardGrid, row = table.row, column = table.column, range?: TableCellRange) {
  if (range && grid.length === 1 && grid[0].length === 1) {
    const value = grid[0][0];
    grid = Array.from({ length: range.bottom - row + 1 }, () => Array(range.right - column + 1).fill(value));
  } else if (range?.selected) {
    grid = grid.slice(0, range.bottom - row + 1).map(values => values.slice(0, range.right - column + 1));
  }
  const rows = tableValues(table);
  const oldRows = [...rows];
  const columns = Math.max(rowWidth(rows), column + grid[0].length);
  const alignments = Array.from({ length: columns }, (_, index) => table.alignments[index] ?? '');
  const addedRows = Math.max(0, row + grid.length - rows.length);
  for (let index = 0; index < addedRows; index++) rows.push(emptyRow(columns));
  for (const cells of rows) while (cells.length < columns) cells.push('');
  let overwritten = 0;
  const cells = grid.flatMap((values, y) => values.flatMap((value, x) => {
    if (value === null || (range?.selected && !range.selected.has((row + y) * table.alignments.length + column + x))) return [];
    const after = escapeTablePipes(value.trim());
    const existing = table.rows[y + row];
    const before = existing?.cells[x + column]?.value ?? (existing && x + column < table.alignments.length ? '' : undefined);
    if (before && before !== after) overwritten++;
    rows[y + row][x + column] = after;
    return { row: y + row, column: x + column, before, after };
  }));
  const columnOrder = alignments.map((_, index) => index < table.alignments.length ? index : -1);
  const change = replaceTableStructure(state, table, rows, alignments, row, column, oldRows, columnOrder);
  return { change, cells, overwritten, addedRows, addedColumns: columns - table.alignments.length };
}

function tableForRepair(state: EditorState, table: Table | undefined) {
  const position = state.selection.main.head;
  if (!table) {
    const line = state.doc.lineAt(position);
    const tree = ensureSyntaxTree(state, line.to, 15) ?? syntaxTree(state);
    let block = tree.resolveInner(line.to, -1);
    while (block.parent && block.parent.name !== 'Document') block = block.parent;
    if (block.name !== 'Paragraph') return;
    const first = state.doc.lineAt(block.from);
    const last = state.doc.lineAt(block.to);
    if (first.number === last.number) return;
    const rows: Row[] = [];
    for (let number = first.number; number <= last.number; number++) {
      const { text, from } = state.doc.line(number);
      const prefix = /^ {0,3}(?=\|)/.exec(text)?.[0];
      if (prefix === undefined) return;
      rows.push(readRow(text.slice(prefix.length), from + prefix.length));
    }
    const separator = isTableDivider(rows[1].cells) ? rows.splice(1, 1)[0] : undefined;
    const row = rows.findIndex(({ from, to }) => from <= position && position <= to);
    const prefix = state.sliceDoc(first.from, rows[0].from);
    table = { rows, alignments: separator?.cells.map(cellAlignment) ?? [], row,
      column: columnAt((rows[row] ?? separator ?? rows[0]).cells, position), headerPrefix: prefix, continuation: prefix,
      from: first.from, to: last.to, end: last.to, formulas: [] };
  } else {
    const width = table.alignments.length;
    if (table.rows.every(({ cells }) => cells.length === width)) return;
  }
  if (inFrontmatter(state, position)) return;
  return table;
}

function repairTable(state: EditorState, table: Table) {
  const rows = tableValues(table);
  const width = rowWidth(rows);
  const alignments = Array.from({ length: width }, (_, index) => table.alignments[index] ?? '');
  for (const cells of rows) while (cells.length < width) cells.push('');
  return replaceTable(state, table, rows, alignments, Math.max(0, table.row), Math.min(table.column, width - 1));
}

export const tableCommandLabels = {
  insert: 'Insert table',
  format: 'Format table',
  paste: 'Paste into table…',
  repair: 'Repair table',
  'add-row-above': 'Insert row above',
  'add-row-below': 'Insert row below',
  'move-row-up': 'Move row up',
  'move-row-down': 'Move row down',
  'delete-row': 'Delete row',
  'add-column-left': 'Insert column to the left',
  'add-column-right': 'Insert column to the right',
  'move-column-left': 'Move column left',
  'move-column-right': 'Move column right',
  'delete-column': 'Delete column',
  'align-left': 'Align column left',
  'align-center': 'Align column center',
  'align-right': 'Align column right',
  'align-default': 'Reset column alignment',
  'sort-ascending': 'Sort by column (ascending)',
  'sort-descending': 'Sort by column (descending)',
  transpose: 'Transpose table',
  copy: 'Copy entire table',
  delete: 'Delete entire table',
  outline: 'Convert table to list',
  split: 'Split table at row',
  csv: 'Copy table as CSV',
  'column-sum': 'Fill cell with sum from above',
  'column-average': 'Fill cell with average from above',
  'calculate-formulas': 'Recalculate table formulas',
  'next-cell': 'Go to next table cell',
  'previous-cell': 'Go to previous table cell',
  'next-row': 'Go to next table row',
  'leave-table': 'Leave table',
} as const;

export type TableCommand = keyof typeof tableCommandLabels;

function commandsForTable(table: Table): TableCommand[] {
  const { row, column, rows, alignments } = table;
  const commands: TableCommand[] = ['format'];
  if (row >= 0) {
    if (row > 0) commands.push('add-row-above');
    commands.push('add-row-below');
    if (row > 1) commands.push('move-row-up');
    if (row > 0 && row < rows.length - 1) commands.push('move-row-down');
    if (row > 0) commands.push('delete-row');
  }
  if (column < alignments.length) {
    commands.push('add-column-left', 'add-column-right');
    if (column > 0) commands.push('move-column-left');
    if (column < alignments.length - 1) commands.push('move-column-right');
    if (alignments.length > 1) commands.push('delete-column');
    commands.push('align-left', 'align-center', 'align-right');
    if (alignments[column]) commands.push('align-default');
    if (rows.length > 2) commands.push('sort-ascending', 'sort-descending');
    if (row > 1 && !rows[row].cells[column]?.value && rows.slice(1, row).some(({ cells }) =>
      Number.isFinite(numericTableValue(cells[column]?.value ?? '')))) {
      commands.push('column-sum', 'column-average');
    }
  }
  commands.push('transpose', 'csv', 'copy', 'delete');
  if (!table.formulas.length) commands.push('outline');
  if (row > 1 && !table.formulas.length) commands.push('split');
  if (table.formulas.length) commands.push('calculate-formulas');
  commands.push('next-cell', 'next-row', 'leave-table');
  if (row !== 0 || column > 0) commands.push('previous-cell');
  return commands;
}

export function tableCommands(state: EditorState) {
  if (state.readOnly || state.selection.ranges.length !== 1) return [];
  const table = tableAt(state);
  const commands: TableCommand[] = table ? commandsForTable(table) : insertTable(state) ? ['insert'] : [];
  if (table && tablePasteTarget(state, table)) commands.unshift('paste');
  if (tableForRepair(state, table)) commands.unshift('repair');
  return commands.map((id) => ({ id, label: tableCommandLabels[id] }));
}

function swap<T>(items: T[], first: number, second: number) {
  [items[first], items[second]] = [items[second], items[first]];
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function sortRows(rows: string[][], column: number, direction: number) {
  const other = rows.slice(1);
  const numeric = other.every((row) => !row[column] || Number.isFinite(numericTableValue(row[column])));
  other.sort((a, b) => {
    const first = a[column];
    const second = b[column];
    if (!first || !second) return Number(!first) - Number(!second);
    return direction * (numeric ? numericTableValue(first) - numericTableValue(second) : collator.compare(first, second));
  });
  return [rows[0], ...other];
}

export function editVisibleRows(state: EditorState, table: Table, hidden: ReadonlySet<number>,
  command: TableCommand, indices: number[], column: number) {
  if (state.readOnly || !indices.length || indices.some(i => hidden.has(i) || !table.rows[i])) return;
  const original = tableValues(table);
  let rows = original.slice();
  let at = indices[0];
  if (command === 'sort-ascending' || command === 'sort-descending') {
    const visible = sortRows(rows.filter((_, i) => !hidden.has(i)), column, command === 'sort-ascending' ? 1 : -1);
    let next = 0;
    rows = rows.map((cells, i) => hidden.has(i) ? cells : visible[next++]);
  } else if (command === 'delete-row' && at > 0) {
    const remove = new Set(indices);
    rows = rows.filter((_, i) => !remove.has(i));
    at = 0;
  } else if (command === 'add-row-below' || (command === 'add-row-above' && at > 0)) {
    if (command === 'add-row-below') at = indices.at(-1)! + 1;
    rows.splice(at, 0, emptyRow(table.alignments.length));
  } else return;

  // Reuse complete source lines, including compact Markdown and container prefixes.
  const lines = new Map(original.map((cells, i) => [cells, state.doc.lineAt(table.rows[i].from).text]));
  const body = rows.slice(1).map(cells => lines.get(cells) ?? `${table.continuation}| ${cells.join(' | ')} |`);
  const from = state.doc.lineAt(table.rows[0].from).number + 1;
  const start = state.doc.line(from).to;
  const insert = body.length ? '\n' + body.join('\n') : '';
  const anchor = at ? start + at + body.slice(0, at - 1).join('').length + table.continuation.length : table.rows[0].from;
  return replaceTableStructure(state, table, rows, table.alignments, at, column, original,
    table.alignments.map((_, i) => i), false, { changes: { from: start, to: table.to, insert }, selection: { anchor } });
}

function rowWidth(rows: string[][]) {
  return rows.reduce((width, row) => Math.max(width, row.length), 0);
}

function csv(rows: string[][]) {
  const width = rowWidth(rows);
  return rows.map((row) => Array.from({ length: width }, (_, column) => {
    const value = (row[column] ?? '').replace(/(\\*)\\\|/g, '$1|');
    return /[",\r\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;
  }).join(',')).join('\r\n');
}

export function runTableCommand(state: EditorState, command: TableCommand, target?: Table, alignmentColumns?: number[]): TransactionSpec | string | undefined {
  if (state.readOnly || (!target && state.selection.ranges.length !== 1)) return;
  if (command === 'insert') return insertTable(state);
  const table = target ?? tableAt(state);
  if (command === 'repair') {
    const target = tableForRepair(state, table);
    return target && repairTable(state, target);
  }
  if (!table || (!commandsForTable(table).includes(command) && !(alignmentColumns && command === 'align-default'))) return;
  if (command === 'format') return formatTable(state, table);
  if (command === 'next-cell') return navigateTable(state, 'next');
  if (command === 'previous-cell') return navigateTable(state, 'previous');
  if (command === 'next-row') return navigateTable(state, 'row');
  if (command === 'leave-table') return leaveTable(state);
  let rows = tableValues(table);
  const { from, end, continuation, headerPrefix } = table;
  if (command === 'copy') return state.sliceDoc(from, end);
  if (command === 'delete') {
    let start = from;
    let to = end;
    if (to < state.doc.length) {
      to++;
      const next = state.doc.lineAt(to);
      if (!next.text.trim() && (!from || !state.doc.lineAt(from - 1).text.trim())) {
        to = Math.min(next.to + 1, state.doc.length);
      }
    } else if (start) {
      start--;
      const previous = state.doc.lineAt(start);
      if (!previous.text.trim()) start = Math.max(0, previous.from - 1);
    }
    return { changes: { from: start, to, insert: '' }, selection: { anchor: start }, scrollIntoView: true };
  }
  if (command === 'split') {
    const line = state.doc.lineAt(table.rows[table.row].from);
    const header = state.sliceDoc(table.rows[0].from, state.doc.lineAt(table.rows[1].from).from);
    const insert = continuation.trimEnd() + '\n' + continuation + header;
    return { changes: { from: line.from, insert },
      selection: { anchor: table.rows[table.row].from + insert.length }, scrollIntoView: true };
  }
  if (command === 'outline') {
    const [labels, ...body] = rows;
    const lines = (body.length ? body : [labels]).flatMap(([title, ...values]) => [
      `- ${title}`,
      ...values.map((value, i) => `  - ${body.length && labels[i + 1] ? labels[i + 1] + ': ' : ''}${value}`),
    ]);
    const insert = headerPrefix + lines.join('\n' + continuation);
    return { changes: { from, to: end, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true };
  }
  if (command === 'csv') return csv(rows);
  const oldRows = [...rows];
  let alignments = [...table.alignments];
  const columns = alignments.map((_, index) => index);
  let row = Math.max(0, table.row);
  let column = table.column;

  switch (command) {
    case 'add-row-above':
    case 'add-row-below':
      row += Number(command === 'add-row-below');
      rows.splice(row, 0, emptyRow(alignments.length));
      break;
    case 'delete-row':
      rows.splice(row, 1);
      row = Math.min(row, rows.length - 1);
      break;
    case 'move-row-up':
    case 'move-row-down': {
      const destination = row + (command === 'move-row-up' ? -1 : 1);
      swap(rows, row, destination);
      row = destination;
      break;
    }
    case 'add-column-left':
    case 'add-column-right':
      column += Number(command === 'add-column-right');
      for (const cells of rows) cells.splice(column, 0, '');
      alignments.splice(column, 0, '');
      columns.splice(column, 0, -1);
      break;
    case 'delete-column':
      for (const cells of rows) cells.splice(column, 1);
      alignments.splice(column, 1);
      columns.splice(column, 1);
      column = Math.min(column, alignments.length - 1);
      break;
    case 'move-column-left':
    case 'move-column-right': {
      const destination = column + (command === 'move-column-left' ? -1 : 1);
      for (const cells of rows) swap(cells, column, destination);
      swap(alignments, column, destination);
      swap(columns, column, destination);
      column = destination;
      break;
    }
    case 'align-left':
    case 'align-center':
    case 'align-right':
    case 'align-default':
      for (const index of alignmentColumns ?? [column]) {
        alignments[index] = command === 'align-left' ? 'left' : command === 'align-center' ? 'center' : command === 'align-right' ? 'right' : '';
      }
      break;
    case 'column-sum':
    case 'column-average': {
      const result = summarizeTableValues(rows.slice(1, row).map((cells) => cells[column]), command === 'column-sum' ? 'sum' : 'mean');
      if (result === undefined) throw new Error(t('The selected column does not have a finite result.'));
      rows[row][column] = result;
      break;
    }
    case 'calculate-formulas':
      calculate(state,table,rows,table.formulas.map(({ source }) => source),{});
      for (const cells of rows) cells.forEach((value,i) => cells[i] = escapeTablePipes(value));
      return replaceTable(state, table, rows, alignments, row, Math.min(column, rows[row].length - 1));
    case 'sort-ascending':
    case 'sort-descending': {
      const selected = rows[row];
      rows = sortRows(rows, column, command === 'sort-ascending' ? 1 : -1);
      row = rows.indexOf(selected);
      break;
    }
    case 'transpose': {
      const original = rows;
      rows = Array.from({ length: rowWidth(original) }, (_, index) => original.map((cells) => cells[index] ?? ''));
      alignments = Array.from({ length: original.length }, () => '');
      [row, column] = [column, row];
      break;
    }
  }
  return replaceTableStructure(state, table, rows, alignments, row, Math.min(column, rows[row].length - 1), oldRows, columns, command === 'transpose');
}
