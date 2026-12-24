import { frontmatter, noteProperties } from './frontmatter';
import { footnotePlacement } from './footnote-placement';
import type { FootnotePlacement } from './footnote-placement';
import { headingLinkFragments, noteFootnotes, noteHeadings, noteOutline, noteTocRange, tocMarkers } from './markdown';
import type { NoteFootnote } from './markdown';
import { encodePath, escapeMarkdownLabel, markdownFileLink, relativePath } from './markdown-file-link';
import type { LinkResolver, WikiPathStyle } from './paths';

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

export function footnoteDefinitionChange(source: string, at: number, label: string, body: string, fallback: FootnotePlacement) {
  const placement = footnotePlacement(noteProperties(source).fields, fallback);
  let from = source.length;
  if (placement !== 'document') {
    const level = placement === 'heading' ? 6 : Number(placement[1]);
    const headings = noteHeadings(source).filter((heading) => heading.level <= level);
    const next = headings.findIndex((heading) => heading.from > at);
    if (next > 0 && (placement === 'heading' || headings[next - 1].level === level)) {
      from = headings[next].from;
    }
  }
  const newline = source.match(/\r\n?|\n/)?.[0] ?? '\n';
  const before = source.slice(0, from);
  const prefix = before.endsWith(newline + newline) ? '' : before.endsWith(newline) ? newline : newline + newline;
  const suffix = from === source.length ? newline : newline + newline;
  return { from, insert: `${prefix}[^${label}]: ${body.replace(/\r\n?|\n/g, newline + '    ')}${suffix}` };
}

export function namedFootnoteEdits(source: string, at: number, label: string, body: string, placement: FootnotePlacement = 'document') {
  if (!label || /[\s\[\]\\]/.test(label)) throw new Error('Use a footnote name without spaces, brackets, or backslashes.');
  const existing = noteFootnotes(source).find((entry) => entry.label === label.toLowerCase());
  if (existing?.definition && body) throw new Error('That footnote already has a definition. Leave the definition field empty to reuse it.');
  if (!existing?.definition && !body) throw new Error('Enter a definition for this footnote.');

  const reference = `[^${label}]`;
  const inline = source.slice(0, at) + reference + source.slice(at);
  const definition = existing?.definition ? undefined : footnoteDefinitionChange(inline, at, label, body, placement);
  const next = definition ? inline.slice(0, definition.from) + definition.insert + inline.slice(definition.from) : inline;
  const updated = noteFootnotes(next).find((entry) => entry.label === label.toLowerCase());
  if (!updated?.definition || !updated.references.some(({ from }) => from === at)) {
    throw new Error('Place the reference in Markdown text and close any open code fences before inserting a footnote.');
  }
  const changes = [{ from: at, to: at, insert: reference }];
  if (definition) {
    const from = definition.from - reference.length;
    if (from === at) changes[0].insert += definition.insert;
    else changes.push({ from, to: from, insert: definition.insert });
  }
  return changes;
}

export function footnoteDestination(footnotes: readonly NoteFootnote[], cursor: number) {
  let adjacent: { from: number; to: number } | undefined;
  for (const { definition, references } of footnotes) {
    if (!definition || !references.length) continue;
    if (references.some(({ from, to }) => from <= cursor && cursor < to)) return definition;
    if (definition.from <= cursor && cursor < definition.to) return references[0];
    if (references.some(({ to }) => cursor === to)) adjacent ??= definition;
    if (cursor === definition.to) adjacent ??= references[0];
  }
  return adjacent;
}

export type ProjectLinkFormat = 'markdown' | 'wiki' | 'embed';
export interface ProjectLinkChoice {
  path: string;
  fragment?: string;
  format: ProjectLinkFormat;
  label: string;
  customLabel?: boolean;
}

export function projectLinkMarkdown(from: string, choice: ProjectLinkChoice, resolver: LinkResolver, pathStyle?: WikiPathStyle) {
  const { path, fragment, format, label, customLabel } = choice;
  if (format === 'markdown') {
    if (!fragment) return markdownFileLink(from, path, label);
    const file = from === path ? '' : encodePath(relativePath(from, path));
    return `[${escapeMarkdownLabel(label)}](${file}#${encodeURIComponent(fragment).replace(/^%5E/, '^')})`;
  }
  const file = fragment && from === path ? '' : resolver.wikiTarget(from, path, pathStyle);
  if (file === undefined) throw new Error('This file name cannot be represented in wiki syntax. Choose Markdown link.');
  const target = file + (fragment ? `#${fragment}` : '');
  const invalidLabel = /[\]\r\n]/.test(label);
  if (customLabel && invalidLabel) throw new Error('Remove closing brackets and line breaks from the wiki display text.');
  const display = label && label !== target && !invalidLabel ? `|${label}` : '';
  return `${format === 'embed' ? '!' : ''}[[${target}${display}]]`;
}
