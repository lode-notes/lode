import { pdfOcrMarkdown } from './pdf-markdown';

type Grid = { rows: number[]; columns: number[] };

// Find a closed, rectangular grid. Requiring full rules in both directions avoids
// interpreting paragraph alignment or underlined text as a table.
export function findOcrGrid(pixels: Uint8Array, width: number, height: number): Grid | undefined {
  const groups: { left: number; right: number; lines: number[] }[] = [];
  const minSpan = Math.max(72, Math.floor(width / 8));
  const tolerance = 7; // Allow the ends of a rule to extend into the outer vertical strokes.
  for (let y = 0; y < height; y++) {
    let start = -1;
    let end = -1;
    for (let x = 0; x <= width; x++) {
      if (x < width && pixels[y * width + x] < 132) {
        if (start < 0) start = x;
        end = x;
      } else if (start >= 0 && (x - end > 2 || x === width)) {
        if (end - start >= minSpan) {
          const left = start, right = end;
          let group = groups.find((g) => Math.abs(g.left - left) <= tolerance && Math.abs(g.right - right) <= tolerance);
          if (!group && groups.length < 96) groups.push(group = { left, right, lines: [] });
          group?.lines.push(y);
        }
        start = -1;
      }
    }
  }

  for (const { left, right, lines } of groups.sort((a, b) => b.lines.length - a.lines.length).slice(0, 8)) {
    const rows = collapseRules(lines);
    if (!validRules(rows)) continue;
    const top = rows[0], bottom = rows.at(-1)!;
    const vertical: number[] = [];
    for (let x = Math.max(0, left - tolerance); x <= Math.min(width - 1, right + tolerance); x++) {
      let hits = 0;
      for (let y = top; y <= bottom; y += 2) if (pixels[y * width + x] < 132) hits++;
      if (hits >= (bottom - top + 1) * 0.46) vertical.push(x);
    }
    const columns = collapseRules(vertical);
    if (!validRules(columns) || Math.abs(columns[0] - left) > tolerance || Math.abs(columns.at(-1)! - right) > tolerance) continue;
    if (!rows.every((y) => columns.every((x) => [-2, 0, 2].some((dy) => pixels[(y + dy) * width + x] < 132)))) continue;
    return { rows, columns };
  }
}

function collapseRules(positions: number[]) {
  const rules: number[] = [];
  for (let i = 0; i < positions.length;) {
    let end = i;
    while (end + 1 < positions.length && positions[end + 1] - positions[end] <= 2) end++;
    if (positions[end] - positions[i] <= 10) rules.push(positions[Math.floor((i + end) / 2)]);
    i = end + 1;
  }
  return rules;
}

function validRules(positions: number[]) {
  return positions.length >= 3 && positions.length <= 65 &&
    positions.every((value, i) => !i || value - positions[i - 1] >= 14);
}

export function maskOcrRules(pixels: Uint8Array, width: number, height: number, { rows, columns }: Grid) {
  // Tesseract may skip the entire interior of a boxed region. Remove the
  // rules after locating them so the recognizer sees unobstructed cell text.
  const padding = 6;
  const left = Math.max(0, columns[0] - padding);
  const right = Math.min(width, columns.at(-1)! + padding + 1);
  const top = Math.max(0, rows[0] - padding);
  const bottom = Math.min(height, rows.at(-1)! + padding + 1);
  for (const y of rows) {
    for (let line = Math.max(0, y - padding); line <= Math.min(height - 1, y + padding); line++) {
      pixels.fill(255, line * width + left, line * width + right);
    }
  }
  for (let y = top; y < bottom; y++) for (const x of columns) {
    pixels.fill(255, y * width + Math.max(0, x - padding), y * width + Math.min(width, x + padding + 1));
  }
}

export function ocrTableMarkdown(grid: Grid, tsv: string): string | undefined {
  const { rows, columns } = grid;
  const top = rows[0], bottom = rows.at(-1)!;
  const cells = Array.from({ length: rows.length - 1 }, () => Array.from({ length: columns.length - 1 }, () => new Map<string, string[]>()));
  const before = new Map<string, Map<string, string[]>>();
  const after = new Map<string, Map<string, string[]>>();
  const addWord = (lines: Map<string, string[]>, line: string, text: string) => {
    const words = lines.get(line);
    if (words) words.push(text);
    else lines.set(line, [text]);
  };
  let inside = 0, outside = 0;
  for (const line of tsv.split('\n')) {
    if (!line.startsWith('5\t')) continue;
    const fields = line.split('\t');
    const text = fields.slice(11).join(' ').trim();
    if (!text) continue;
    const x = Number(fields[6]) + Number(fields[8]) / 2;
    const y = Number(fields[7]) + Number(fields[9]) / 2;
    const row = rows.findIndex((rule) => rule > y) - 1;
    const column = columns.findIndex((rule) => rule > x) - 1;
    const paragraph = fields.slice(2, 4).join(':');
    const key = `${paragraph}:${fields[4]}`;
    if (row >= 0 && column >= 0) {
      addWord(cells[row][column], key, text);
      inside++;
    } else {
      // A two-column layout alongside the grid has ambiguous reading order.
      if (y > top && y < bottom && ++outside > 3) return;
      const side = y < (top + bottom) / 2 ? before : after;
      if (!side.has(paragraph)) side.set(paragraph, new Map());
      addWord(side.get(paragraph)!, key, text);
    }
  }
  if (inside < 4 || cells.filter((row) => row.some((cell) => cell.size)).length < 2 ||
    columns.filter((_, i) => cells.some((row) => row[i]?.size)).length < 2) return;

  const text = (part: typeof before) => pdfOcrMarkdown([...part.values()].map((lines) =>
    [...lines.values()].map((words) => words.join(' ')).join('\n')).join('\n\n'));
  const escapeCell = (text: string) => text.replace(/[\\`*_[\]<>~|]/g, '\\$&').replace(/&/g, '&amp;');
  const matrix = cells.map((row) => row.map((lines) => escapeCell([...lines.values()].flat().join(' '))));
  matrix.splice(1, 0, Array<string>(columns.length - 1).fill('---'));
  const table = matrix.map((row) => `| ${row.join(' | ')} |`).join('\n');
  return [text(before), table, text(after)].filter(Boolean).join('\n\n');
}
