import { Lexer } from 'marked';
import { escapeTablePipes } from './markdown-tables';

export function clipboardUrl(text: string) {
  const url = text.trim();
  if (!/^https?:\/\/[^\s<>\u0000-\u001f\u007f\\]+$/i.test(url)) return;
  try { if (new URL(url).hostname) return url; }
  catch { /* Not a standalone web URL. */ }
}

export function pasteLink(url: string, selection: string) {
  if (!selection.trim()) return url;
  const label = selection.trim().replace(/\s*[\r\n]+\s*/g, ' ')
    .replace(/[&<>|]/g, (character) => `&#${character.charCodeAt(0)};`)
    .replace(/[\\[\]`*_~=$%^]/g, '\\$&');
  const destination = url.replace(/&(?=(?:#[\da-fx]+|[a-z][a-z\d]*);)/gi, '&amp;')
    .replace(/[()]/g, '\\$&').replaceAll('|', '%7C');
  return selection.slice(0, selection.length - selection.trimStart().length) +
    `[${label}](${destination})` + selection.slice(selection.trimEnd().length);
}

export function fencedClipboardText(text: string, language = '') {
  const delimiter = '`'.repeat([...text.matchAll(/`{3,}/g)].reduce((size, [run]) => Math.max(size, run.length + 1), 3));
  return `${delimiter}${language}\n${text}${/[\r\n]$/.test(text) ? '' : '\n'}${delimiter}`;
}

export function quotedClipboardText(text: string) {
  return text.replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n').map((line) => line ? `> ${line}` : '>').join('\n');
}

// Spreadsheet exports can quote cells that contain delimiters, line breaks or doubled quotes.
export function delimitedRows(text: string, delimiter: string) {
  const rows: string[][] = [];
  const quotedCell = /"(?:[^"]|"")*"/y;
  let row: string[] = [];
  let start = 0;
  for (let index = 0; start < text.length || row.length; index = start) {
    let value: string;
    if (text[index] === '"') {
      quotedCell.lastIndex = index;
      const match = quotedCell.exec(text);
      if (!match) return;
      index = quotedCell.lastIndex;
      value = match[0].slice(1, -1).replaceAll('""', '"');
    } else {
      while (index < text.length && text[index] !== delimiter && text[index] !== '\n') index++;
      value = text.slice(start, index);
    }
    row.push(value);
    if (text[index] === delimiter) {
      start = index + 1;
      continue;
    }
    if (index < text.length && text[index] !== '\n') return;
    rows.push(row);
    row = [];
    start = index + 1;
  }
  return rows;
}

export function escapeCellText(text: string) {
  return text.replace(/[&<>\\]/g, (character) => `&#${character.charCodeAt(0)};`)
    .replace(/[|`*_~[\]=$%]/g, '\\$&').replace(/\n/g, '<br>');
}

export function markdownClipboardRows(rows: string[][]) {
  return markdownTableFromCells(rows.map((row) => row.map((cell) => escapeCellText(cell.trim()))));
}

function delimitedTableCell(text: string) {
  const cell = text.trim();
  if (!cell.includes('](')) return escapeCellText(cell);
  // Preserve explicit web links; keep the rest of the delimited cell literal.
  return Lexer.lexInline(cell).map((token) =>
    token.type === 'link' && token.raw.startsWith('[') && !token.raw.includes('\n') && clipboardUrl(token.href)
      ? escapeTablePipes(token.raw)
      : escapeCellText(token.raw)).join('');
}

export function markdownTableFromCells([header, ...body]: string[][]) {
  const line = (cells: string[]) => `| ${cells.join(' | ')} |`;
  return [line(header), line(header.map(() => '---')), ...body.map(line)].join('\n');
}

function tableWidth(rows: string[][] | undefined) {
  const width = rows?.[0]?.length ?? 0;
  return rows?.every((row) => row.length === width) ? width : 0;
}

export function selectionTable(text: string, itemLabel: string, detailLabel: string) {
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const lines = text.trimEnd().split('\n').filter(line => line.trim());
  const items = lines.map(line => /^(\s*)(?:[-+*]|\d+[.)])\s+(.+)$/.exec(line));
  if (items.length && items.every(item => item !== null)) {
    const rows: string[][] = [];
    const headers = [itemLabel];
    const indent = items[0][1].length;
    for (const [, prefix, content] of items) {
      if (prefix.length <= indent) rows.push([escapeTablePipes(content)]);
      else {
        const field = /^([^:]+):(?:\s+|$)(.*)$/.exec(content);
        const key = escapeTablePipes(field?.[1] ?? detailLabel);
        const row = rows.at(-1)!;
        let column = headers.findIndex((label, i) => i > 0 && label === key && row[i] === undefined);
        if (column < 0) column = headers.push(key) - 1;
        row[column] = escapeTablePipes(field?.[2] ?? content);
      }
    }
    return { list: true, markdown: markdownTableFromCells([headers, ...rows.map(row => headers.map((_, i) => row[i] ?? ''))]) };
  }
  for (const delimiter of ['\t', ',', ';', '|']) {
    if (!text.includes(delimiter)) continue;
    const rows = delimitedRows(text.replace(/\n+$/, ''), delimiter);
    if (rows && tableWidth(rows) > 1) {
      return { list: false, markdown: markdownTableFromCells(rows.map(row => row.map(delimitedTableCell))) };
    }
  }
}

export function clipboardTextTable(input: string, explicit = false) {
  const hasTabs = input.includes('\t');
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  if ((!text.trim() && !hasTabs) || (!explicit && !text.includes('\n'))) return;
  let rows = delimitedRows(text, hasTabs || explicit ? '\t' : ',');
  if (!explicit) {
    // Leave single lines, indented text, Markdown source, and comma-separated prose alone.
    if (!rows || rows.length < 2 || tableWidth(rows) < 2 || !rows[0][0].trim() ||
        rows.some(([first]) => /^(?:[ \t]|(?:[-*+]|\d+[.)]|#{1,6})[ \t]|>|`{3,}|~{3,})/.test(first)) ||
        (!hasTabs && rows.some((row) => row.some((cell) => /^[ \t]/.test(cell)))) ||
        !rows.some((row) => row.at(-1)?.trim())) return;
  } else if (tableWidth(rows) < 2) {
    const csv = delimitedRows(text, ',');
    if (csv?.some((row) => row.length > 1)) rows = csv;
    else if (!rows && !text.includes('\t')) rows = text.replace(/\n$/, '').split('\n').map((line) => [line]);
  }
  if (!rows || !tableWidth(rows)) return;
  return markdownTableFromCells(rows.map((row) => row.map(delimitedTableCell)));
}
