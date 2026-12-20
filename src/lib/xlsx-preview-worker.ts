import { read } from 'xlsx/dist/xlsx.mini.min.js';

export type WorkbookPreview = {
  sheetNames: string[];
  rowCount: number;
  columnCount: number;
  rows: Record<number, Record<number, string>>;
};
export type WorkbookPreviewReply = WorkbookPreview | { error: string };

let source: Uint8Array | undefined;

globalThis.addEventListener('message', ({ data }: MessageEvent<Uint8Array | number>) => {
  try {
    const index = typeof data === 'number' ? data : 0;
    if (typeof data !== 'number') source = data;
    if (!source || source[0] !== 0x50 || source[1] !== 0x4b) {
      throw new Error('This preview requires an unencrypted .xlsx workbook.');
    }
    const workbook = read(source, { sheets: index, dense: true, cellFormula: false, cellHTML: false });
    const sheet = workbook.Sheets?.[workbook.SheetNames[index]];
    if (!sheet) throw new Error('Could not read the worksheet.');
    const rows: WorkbookPreview['rows'] = {};
    let rowCount = 0;
    let columnCount = 0;
    // Enumerate only cells that exist so distant cells never fill the gaps with empty rows or columns.
    for (const [rowIndex, row] of Object.entries(sheet['!data'] ?? [])) {
      const cells: Record<number, string> = {};
      let hasValues = false;
      for (const [columnIndex, cell] of Object.entries(row)) {
        const text = cell.w ?? String(cell.v ?? '');
        if (!text) continue;
        cells[Number(columnIndex)] = text;
        columnCount = Math.max(columnCount, Number(columnIndex) + 1);
        hasValues = true;
      }
      if (!hasValues) continue;
      rows[Number(rowIndex)] = cells;
      rowCount = Math.max(rowCount, Number(rowIndex) + 1);
    }
    globalThis.postMessage({ sheetNames: workbook.SheetNames, rowCount, columnCount, rows } satisfies WorkbookPreviewReply);
  } catch (error) {
    globalThis.postMessage({ error: error instanceof Error ? error.message : String(error) } satisfies WorkbookPreviewReply);
  }
});
