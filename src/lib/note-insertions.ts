import { frontmatter } from './frontmatter';
import { headingLinkFragments, noteFootnotes, noteOutline, noteTocRange, tocMarkers } from './markdown';
import { encodePath, escapeMarkdownLabel, markdownFileLink, relativePath } from './markdown-file-link';
import type { LinkResolver } from './paths';

export const defaultDateFormats = { date: 'YYYY-MM-DD', time: 'HH:mm', timestamp: 'YYYY-MM-DD HH:mm:ss' };
export type DateInsertion = keyof typeof defaultDateFormats;
export const dateFormatsKey = 'lode.insertion-date-formats.v1';

export function loadDateFormats(): typeof defaultDateFormats {
  try {
    const saved = JSON.parse(localStorage.getItem(dateFormatsKey) ?? 'null');
    return {
      date: validFormat(saved?.date, 'date'),
      time: validFormat(saved?.time, 'time'),
      timestamp: validFormat(saved?.timestamp, 'timestamp'),
    };
  } catch { return { ...defaultDateFormats }; }
}

function validFormat(value: unknown, kind: DateInsertion) {
  return typeof value === 'string' && value.trim() ? value : defaultDateFormats[kind];
}

export function formatLocalDate(date: Date, pattern: string) {
  const pad = (value: number) => String(value).padStart(2, '0');
  const offset = -date.getTimezoneOffset();
  const minutes = Math.abs(offset);
  const values = {
    YYYY: String(date.getFullYear()).padStart(4, '0'), MM: pad(date.getMonth() + 1), DD: pad(date.getDate()),
    HH: pad(date.getHours()), mm: pad(date.getMinutes()), ss: pad(date.getSeconds()),
    Z: `${offset < 0 ? '-' : '+'}${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`,
  };
  return pattern.replace(/\[([^\[\]]*)\]|YYYY|MM|DD|HH|mm|ss|Z/g, (token, literal?: string) => literal ?? values[token as keyof typeof values]);
}

export function contentsChange(source: string) {
  const range = noteTocRange(source);
  const headings = noteOutline(source).filter(({ from }) => !range || from < range.from || from >= range.to);
  if (!headings.length && !range) return;
  const fragments = headingLinkFragments(headings);
  const lines = headings.map(({ indent, title }, index) => `${'  '.repeat(indent)}- [${escapeMarkdownLabel(title)}](#${encodeURIComponent(fragments[index])})`);
  const block = [tocMarkers[0], '', ...lines, ...(lines.length ? [''] : []), tocMarkers[1]].join('\n');
  if (range) return { ...range, insert: block, anchor: range.from };

  const from = frontmatter(source)?.end ?? 0;
  const insert = (from ? '\n' : '') + block + '\n\n';
  return { from, to: from, insert, anchor: from };
}

export function namedFootnoteEdits(source: string, at: number, label: string, body: string) {
  if (!label || /[\s\[\]\\]/.test(label)) throw new Error('Use a footnote name without spaces, brackets, or backslashes.');
  const existing = noteFootnotes(source).find((entry) => entry.label === label.toLowerCase());
  if (existing?.definition && body) throw new Error('That footnote already has a definition. Leave the definition field empty to reuse it.');
  if (!existing?.definition && !body) throw new Error('Enter a definition for this footnote.');

  const reference = `[^${label}]`;
  const inline = source.slice(0, at) + reference + source.slice(at);
  const prefix = inline.endsWith('\n\n') ? '' : inline.endsWith('\n') ? '\n' : '\n\n';
  const definition = existing?.definition ? '' : `${prefix}[^${label}]: ${body.replace(/\r\n?|\n/g, '\n    ')}\n`;
  const updated = noteFootnotes(inline + definition).find((entry) => entry.label === label.toLowerCase());
  if (!updated?.definition || !updated.references.some(({ from }) => from === at)) {
    throw new Error('Place the reference in Markdown text and close any open code fences before inserting a footnote.');
  }
  const changes = [{ from: at, to: at, insert: reference }];
  if (at === source.length) changes[0].insert += definition;
  else if (definition) changes.push({ from: source.length, to: source.length, insert: definition });
  return changes;
}

export function footnoteDestination(footnotes: ReturnType<typeof noteFootnotes>, cursor: number) {
  for (const { definition, references } of footnotes) {
    if (!definition || !references.length) continue;
    if (references.some(({ from, to }) => from <= cursor && cursor <= to)) return definition;
    if (definition.from <= cursor && cursor <= definition.to) return references[0];
  }
}

export type ProjectLinkFormat = 'markdown' | 'wiki' | 'embed';
export interface ProjectLinkChoice {
  path: string;
  fragment?: string;
  format: ProjectLinkFormat;
  label: string;
  customLabel?: boolean;
}

export function projectLinkMarkdown(from: string, choice: ProjectLinkChoice, resolver: LinkResolver) {
  const { path, fragment, format, label, customLabel } = choice;
  if (format === 'markdown') {
    if (!fragment) return markdownFileLink(from, path, label);
    const file = from === path ? '' : encodePath(relativePath(from, path));
    return `[${escapeMarkdownLabel(label)}](${file}#${encodeURIComponent(fragment).replace(/^%5E/, '^')})`;
  }
  const file = fragment && from === path ? '' : resolver.wikiTarget(from, path);
  if (file === undefined) throw new Error('This file name cannot be represented in wiki syntax. Choose Markdown link.');
  const target = file + (fragment ? `#${fragment}` : '');
  const invalidLabel = /[\]\r\n]/.test(label);
  if (customLabel && invalidLabel) throw new Error('Remove closing brackets and line breaks from the wiki display text.');
  const display = label && label !== target && !invalidLabel ? `|${label}` : '';
  return `${format === 'embed' ? '!' : ''}[[${target}${display}]]`;
}
