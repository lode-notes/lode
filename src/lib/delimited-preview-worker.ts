import { read, utils } from 'xlsx/dist/xlsx.mini.min.js';

export interface DelimitedPreview {
  headings: Record<number, string>;
  rows: Record<number, Record<number, string>>;
  rowCount: number;
  columnCount: number;
}

export type DelimitedPreviewReply = DelimitedPreview | { unavailable: true };

const rowLimit = 500_000;
const columnLimit = 16_384;

globalThis.addEventListener('message', ({ data }: MessageEvent<{ text: string; separator: ',' | '\t' }>) => {
  try {
    const { text, separator } = data;
    // Force SheetJS onto its delimited-text path even if the first cell looks like XML,
    // a SYLK header, or a separator directive. Discard this extra record below.
    // A record terminator makes SheetJS count a final empty field after a delimiter.
    const records = /[\r\n]$/.test(text) ? text : `${text}\n`;
    const workbook = read(`preview\n${records}`, {
      type: 'string', FS: separator, raw: true, dense: true, cellText: false, sheetRows: rowLimit + 3,
    });
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    const { e } = utils.decode_range(sheet['!ref'] ?? 'A1');
    const rowCount = Math.max(0, e.r - 1);
    const columnCount = e.c + 1;
    if (rowCount > rowLimit || columnCount > columnLimit) throw new Error('Delimited grid exceeds preview dimensions.');

    const headings: DelimitedPreview['headings'] = {};
    const rows: DelimitedPreview['rows'] = {};
    for (const [index, row] of Object.entries(sheet['!data'] ?? [])) {
      const record = Number(index) - 1;
      if (record < 0) continue;
      const cells = record === 0 ? headings : (rows[record - 1] = {});
      for (const [column, cell] of Object.entries(row)) {
        if (typeof cell.v === 'string') cells[Number(column)] = cell.v;
      }
    }
    globalThis.postMessage({ headings, rows, rowCount, columnCount } satisfies DelimitedPreviewReply);
  } catch {
    globalThis.postMessage({ unavailable: true } satisfies DelimitedPreviewReply);
  }
});
