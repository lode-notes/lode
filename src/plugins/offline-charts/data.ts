import { Lexer } from 'marked';
import type { Token, Tokens } from 'marked';
import { frontmatter } from '../../lib/frontmatter';
import { numericTableValue, tableFormulaComment } from '../../lib/markdown-table-formulas';
import { delimitedRows } from '../../lib/paste-text';
import { isProjectCsvPath } from '../../lib/paths';
import { chartLanguage, chartTableMarker } from '../offline-charts';

export const chartTypes = ['bar', 'line', 'scatter'] as const;
export type ChartType = typeof chartTypes[number];
export type Column = { name: string; occurrence: number };
export type ChartSource = { kind: 'table'; id: string } | { kind: 'csv'; path: string };
export type ChartConfig = { version: 1; source: ChartSource; type: ChartType; x: Column; y: Column };
export type ChartChoices = Pick<ChartConfig, 'type' | 'x' | 'y'>;
export type ChartEdit = { from: number; insert: string };
export type ChartSelection = { from: number; to: number };
export type Dataset = { columns: Column[]; rows: string[][] };

function column(value: unknown): value is Column {
  if (!value || typeof value !== 'object') return false;
  const { name, occurrence } = value as Partial<Column>;
  return typeof name === 'string' && Number.isSafeInteger(occurrence) && occurrence! >= 1;
}

export const sameColumn = (a: Column, b: Column) => a.name === b.name && a.occurrence === b.occurrence;

export function parseChartConfig(text: string): ChartConfig {
  const config: Partial<ChartConfig> | null = JSON.parse(text);
  const source = config?.source;
  if (config?.version !== 1 || !chartTypes.includes(config.type!) || !column(config.x) || !column(config.y)
      || !(source?.kind === 'table' && typeof source.id === 'string' && /^[a-f0-9-]{36}$/.test(source.id)
        || source?.kind === 'csv' && typeof source.path === 'string' && isProjectCsvPath(source.path))) {
    throw new Error('Invalid chart settings. Check the lode-chart block in Source view.');
  }
  return config as ChartConfig;
}

function dataset(header: string[], rows: string[][]): Dataset {
  const seen = new Map<string, number>();
  const columns = header.map((cell) => {
    const name = cell.trim();
    const occurrence = (seen.get(name) ?? 0) + 1;
    seen.set(name, occurrence);
    return { name, occurrence };
  });
  return { columns, rows };
}

export function csvDataset(text: string) {
  const rows = delimitedRows(text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), ',')
    ?.filter((row) => row.length > 1 || row[0]?.trim());
  if (!rows?.length) throw new Error('Use a UTF-8, comma-separated CSV with a header row.');
  const [header, ...body] = rows;
  return dataset(header, body);
}

function cellText(tokens: Token[]): string {
  return tokens.map((token) => 'tokens' in token && Array.isArray(token.tokens) ? cellText(token.tokens)
    : 'text' in token && typeof token.text === 'string' ? token.text : token.raw).join('');
}

function tableDataset(table: Tokens.Table) {
  const cells = (row: Tokens.TableCell[]) => row.map((cell) => cellText(cell.tokens));
  return dataset(cells(table.header), table.rows.map(cells));
}

function blocks(note: string) {
  const start = frontmatter(note)?.end ?? (note.startsWith('\uFEFF') ? 1 : 0);
  const body = note.slice(start);
  let cursor = 0;
  return Lexer.lex(body, { gfm: true }).flatMap((token) => {
    const from = body.indexOf(token.raw, cursor);
    if (from < 0) return [];
    cursor = from + token.raw.length;
    return [{ token, from: start + from, to: start + from + token.raw.trimEnd().length }];
  }).filter(({ token }) => token.type !== 'space');
}

function tableId(token?: Token) {
  return token?.type === 'html' ? chartTableMarker.exec(token.raw.trim())?.[1] : undefined;
}

export function indexedTables(note: string) {
  const result = new Map<string, Tokens.Table | null>();
  const content = blocks(note.replace(/\r\n?/g, '\n'));
  for (const [index, { token }] of content.entries()) {
    if (token.type !== 'table') continue;
    const id = tableId(content[index - 1]?.token);
    if (id) result.set(id, result.has(id) ? null : token as Tokens.Table);
  }
  return (id: string) => {
    const token = result.get(id);
    if (token === null) throw new Error('More than one table has this chart’s table marker. Give the copied table its own chart.');
    if (!token) throw new Error('The linked table is missing. Keep its chart marker immediately above the table.');
    return tableDataset(token);
  };
}

export function chartDraft(note: string, selection: ChartSelection) {
  const content = blocks(note);
  const index = content.findIndex(({ token, from, to }) => token.type === 'table' &&
    from <= selection.from && selection.from <= to && selection.to <= to + Number(note[to] === '\n'));
  const target = content[index];
  const table = target ? tableDataset(target.token as Tokens.Table) : undefined;

  function insert(choices: ChartChoices, csvPath?: string): ChartEdit[] {
    const changes: ChartEdit[] = [];
    let source: ChartSource;
    let position: number;
    if (csvPath !== undefined) {
      source = { kind: 'csv', path: csvPath };
      const block = content.find(({ from, to }) => from <= selection.to && selection.to <= to);
      // Put the fence after the current block, never inside prose, a table, or frontmatter.
      position = block?.to ?? Math.max(selection.to, frontmatter(note)?.end ?? 0);
    } else {
      if (!target) throw new Error('Place the cursor inside a top-level Markdown table or select that table first.');
      const existing = tableId(content[index - 1]?.token);
      const id = existing ?? crypto.randomUUID();
      source = { kind: 'table', id };
      if (!existing) {
        const from = target.from;
        const before = !from || note.slice(0, from).endsWith('\n\n') ? '' : note[from - 1] === '\n' ? '\n' : '\n\n';
        changes.push({ from, insert: `${before}<!-- lode-chart-table: ${id} -->\n\n` });
      }
      position = target.to;
      for (let next = index + 1; content[next]?.token.type === 'html' && tableFormulaComment.test(content[next].token.raw.trim()); next++) {
        position = content[next].to;
      }
    }
    const config: ChartConfig = { version: 1, source, ...choices };
    const json = JSON.stringify(config).replaceAll('`', '\\u0060');
    const fence = `\`\`\`${chartLanguage}\n${json}\n\`\`\``;
    const left = note.slice(0, position);
    const right = note.slice(position);
    const before = !left || left.endsWith('\n\n') ? '' : left.endsWith('\n') ? '\n' : '\n\n';
    const after = !right || right.startsWith('\n\n') ? '' : right.startsWith('\n') ? '\n' : '\n\n';
    changes.push({ from: position, insert: before + fence + after });
    let updated = note;
    for (const { from, insert } of changes.slice().reverse()) updated = updated.slice(0, from) + insert + updated.slice(from);
    const fenceStart = position + before.length + (changes.length === 2 ? changes[0].insert.length : 0);
    if (!blocks(updated).some(({ token, from }) => from === fenceStart && token.type === 'code' && token.lang === chartLanguage && token.text === json)) {
      throw new Error('Could not insert a chart here. Close any unfinished code or HTML block and try again.');
    }
    return changes;
  }

  return { table, insert };
}

export function chartPoints(config: ChartChoices, data: Dataset) {
  const xIndex = data.columns.findIndex((ref) => sameColumn(config.x, ref));
  const yIndex = data.columns.findIndex((ref) => sameColumn(config.y, ref));
  if (xIndex < 0 || yIndex < 0) throw new Error('A saved axis column is missing. Restore the header or update the chart settings in Source view.');
  const points: { label: string; x: number; y: number }[] = [];
  let valid = 0;
  for (const [index, row] of data.rows.entries()) {
    const label = row[xIndex]?.trim() ?? '';
    const x = config.type === 'scatter' ? numericTableValue(label) : index;
    const y = numericTableValue(row[yIndex]?.trim() ?? '');
    if (!label || !Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (++valid <= 1000) points.push({ label, x, y });
  }
  return { points, skipped: data.rows.length - valid, valid };
}
