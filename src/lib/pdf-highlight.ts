import { encodePath, escapeMarkdownLabel } from './markdown-file-link';
import { fileName } from './paths';

// Edges are stored in ten-thousandths of the displayed page, including its rotation.
export type PdfRectangle = readonly [left: number, top: number, right: number, bottom: number];
export type PdfDestination = { page: number; rectangles?: readonly PdfRectangle[] };

const pageUnits = 10_000;
export const pdfHighlightLimit = 256;

export function pdfDestination(fragment: string): PdfDestination | undefined {
  const match = /^page=([1-9][0-9]{0,8})(?:&highlight=(.*))?$/u.exec(fragment);
  if (!match) return;
  const page = Number(match[1]);
  const geometry = match[2];
  if (!geometry || geometry.length > pdfHighlightLimit * 24) return { page };
  const parts = geometry.split(';', pdfHighlightLimit + 1);
  if (parts.length > pdfHighlightLimit) return { page };
  const rectangles: PdfRectangle[] = [];
  for (const part of parts) {
    if (!/^\d{1,5}(,\d{1,5}){3}$/u.test(part)) return { page };
    const [left, top, right, bottom] = part.split(',').map(Number);
    if (left >= right || top >= bottom || right > pageUnits || bottom > pageUnits) return { page };
    rectangles.push([left, top, right, bottom]);
  }
  return { page, rectangles };
}

export function pdfRectangle(page: DOMRect, left: number, top: number, right: number, bottom: number): PdfRectangle | undefined {
  if (!page.width || !page.height) return;
  const edge = (point: number, start: number, size: number) =>
    Math.round(Math.min(1, Math.max(0, (point - start) / size)) * pageUnits);
  const x1 = edge(left, page.left, page.width);
  const y1 = edge(top, page.top, page.height);
  const x2 = edge(right, page.left, page.width);
  const y2 = edge(bottom, page.top, page.height);
  if (x1 < x2 && y1 < y2) return [x1, y1, x2, y2];
}

export function pdfHighlightMarkdown(path: string, page: number, rectangles: readonly PdfRectangle[], quote = '') {
  const fragment = `page=${page}&highlight=${rectangles.map((rect) => rect.join(',')).join(';')}`;
  const label = escapeMarkdownLabel(`${fileName(path)} · Page ${page}`);
  const link = `[${label}](</${encodePath(path)}#${encodeURIComponent(fragment)}>)`;
  if (!quote) return link;
  const escaped = escapeMarkdownLabel(quote).replace(/[~$=&#|+]/g, '\\$&')
    .replace(/^(?:-\s|\d+[.)]\s)/u, (prefix) => prefix.replace(/[-.)]/u, '\\$&'));
  return `> ${escaped}\n\n${link}`;
}
