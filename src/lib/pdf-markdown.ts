import type { StructTreeNode, TextContent } from 'pdfjs-dist/types/src/display/api';
import { normalizeLineEndings } from './text-cleanup';

type Block = { heading?: number; list?: boolean };
type Line = { text: string; x: number; y: number; size: number; horizontal: boolean; block?: Block };
const bullet = /^[•◦▪‣●○·⁃]\s*/u;
const numbered = /^(\d{1,9}[.)])\s+/;

function markedBlocks(tree: StructTreeNode | null): Map<string, Block> {
  const result = new Map<string, Block>();
  if (!tree) return result;
  const pending: { node: StructTreeNode['children'][number]; block?: Block }[] = [{ node: tree }];
  while (pending.length) {
    let { node, block } = pending.pop()!;
    if ('role' in node) {
      const heading = /^H([1-6])?$/.exec(node.role);
      if (heading || node.role === 'Title') block = { heading: Number(heading?.[1] ?? 1) };
      else if (node.role === 'LI') block = { list: true };
      else if (node.role === 'P' && !block?.heading && !block?.list) block = {};
      for (const child of node.children) pending.push({ node: child, block });
    } else if (block && node.type === 'content') result.set(node.id, block);
  }
  return result;
}

export function pdfLines(items: TextContent['items'], tree: StructTreeNode | null) {
  const lines: Line[] = [];
  const blocks = markedBlocks(tree);
  const tags: (Block | undefined)[] = [];
  let block: Block | undefined;
  let line: Line | undefined;
  let right = 0;
  let weight = 0;
  const finish = () => {
    if (line?.text.trim()) lines.push({ ...line, text: line.text.trim() });
    line = undefined;
    weight = 0;
  };

  for (const item of items) {
    if (!('str' in item)) {
      if (item.type === 'endMarkedContent') block = tags.pop();
      else {
        tags.push(block);
        block = blocks.get(item.id) ?? block;
      }
      continue;
    }
    const text = item.str;
    if (!text.trim()) {
      if (line && text) line.text += ' ';
      if (item.hasEOL) finish();
      continue;
    }
    const [a, b, c, d, x, y] = item.transform as number[];
    const size = Math.hypot(c, d) || Math.abs(item.height) || 1;
    const horizontal = item.dir !== 'ttb' && Math.abs(b) < Math.abs(a) * 0.15;
    if (line && (line.block !== block && line.block && block ||
      (horizontal && line.horizontal && Math.abs(y - line.y) > Math.max(2, Math.max(size, line.size) * 0.32)))) finish();
    if (!line) line = { text: '', x, y, size, horizontal, block };
    if (line.text && horizontal && item.dir === 'ltr' && x - right > size * 0.18 && !/\s$/.test(line.text) && !/^\s/.test(text)) line.text += ' ';
    line.text += text;
    line.block ??= block;
    line.horizontal &&= horizontal;
    right = x + item.width;
    // Small superscripts and one-off large glyphs shouldn't determine the line's style.
    const length = text.trim().length;
    line.size = (line.size * weight + size * length) / (weight + length);
    weight += length;
    if (item.hasEOL) finish();
  }
  finish();
  return lines;
}

function escapeText(text: string) {
  return text.replace(/[\\`*_[\]<>~=$%&|^]/g, '\\$&');
}

function escapeBlockStart(text: string) {
  return text.replace(/^(#{1,6}(?=\s|$)|[-+](?=\s|$)|---+$|===+$)/, '\\$1');
}

function nearby(previous: Line, current: Line) {
  const size = Math.max(previous.size, current.size);
  const leading = previous.y - current.y;
  return previous.horizontal && current.horizontal && Math.abs(previous.x - current.x) <= size * 0.85 &&
    leading > 0 && leading <= size * 1.65 && Math.abs(previous.size - current.size) <= size * 0.18;
}

export function pdfOcrMarkdown(text: string) {
  return normalizeLineEndings(text).split('\n').map((line) => escapeText(line.trim())
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, '$1\\$2')
    .replace(/^([#+=-])/, '\\$1')).join('\n');
}

export function pdfMarkdown(pages: (Line[] | string | { markdown: string })[]) {
  const layouts = pages.filter(Array.isArray);
  const sizes = new Map<number, number>();
  const bucket = (size: number) => Math.round(size * 2) / 2;
  for (const lines of layouts) for (const line of lines) {
    if (!line.horizontal || line.block?.heading) continue;
    const size = bucket(line.size);
    sizes.set(size, (sizes.get(size) ?? 0) + line.text.length);
  }
  const body = [...sizes].sort(([a, aw], [b, bw]) => bw - aw || a - b)[0]?.[0];
  const looksLikeHeading = (line: Line) => !line.block && body !== undefined && line.horizontal &&
    line.size >= body * 1.18 && line.text.length <= 120 && /\p{L}/u.test(line.text) && !/[.;,]$/.test(line.text) && !bullet.test(line.text);
  const candidates = new Set<number>();
  for (const lines of layouts) for (const line of lines) if (looksLikeHeading(line)) candidates.add(bucket(line.size));
  const levels: number[] = [];
  for (const size of [...candidates].sort((a, b) => b - a)) {
    if (!levels.length || size < levels.at(-1)! * 0.9) levels.push(size);
  }
  const heading = (line: Line) => line.block?.heading ?? (looksLikeHeading(line)
    ? Math.min(6, levels.findIndex((size) => bucket(line.size) >= size * 0.9) + 1) : 0);

  return pages.map((lines) => {
    // OCR has no reliable layout metadata. Preserve lines and paragraphs as literal text.
    if (typeof lines === 'string') return pdfOcrMarkdown(lines);
    if (!Array.isArray(lines)) return lines.markdown;
    const output: string[] = [];
    let previous: Line | undefined;
    let previousHeading = 0;
    let inList = false;
    for (const line of lines) {
      const level = heading(line);
      const sameBlock = line.block && previous?.block === line.block;
      const marker = bullet.exec(line.text) ?? numbered.exec(line.text);
      const text = escapeText(line.text);
      if (level) {
        const title = text.replace(/(^|[ \t])(#+)$/u, '$1\\$2');
        if (sameBlock && previousHeading === level) output.push(' ' + title);
        else output.push((previous ? '\n\n' : '') + '#'.repeat(level) + ' ' + title);
        inList = false;
      } else if (marker || (line.block?.list && !sameBlock)) {
        if (previous) output.push(inList ? '\n' : '\n\n');
        output.push((marker?.[1] ?? '-') + ' ' + (marker ? escapeText(line.text.slice(marker[0].length)) : text));
        inList = true;
      } else if (previous && !previousHeading && (sameBlock || (!previous.block && !line.block && nearby(previous, line)))) {
        output.push(' ' + text);
      } else {
        output.push((previous ? '\n\n' : '') + escapeBlockStart(text));
        inList = false;
      }
      previous = line;
      previousHeading = level;
    }
    return output.join('');
  }).filter(Boolean).join('\n\n');
}
