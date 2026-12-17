import { frontmatter } from './frontmatter';
import { headingId, noteHeadings } from './markdown';
import { markdownNoteLink, markdownReferences, preserveReferenceLinks, resolvedLinkRewriter } from './note-relocation';
import { LinkResolver, linkFragment } from './paths';
import type { DesktopVault } from './vault';
import type { VaultChange } from './vault-change';

export interface NoteRange { from: number; to: number }
export type MergePlacement = 'append' | 'prepend';
export interface MergePreview extends VaultChange {
  vault: DesktopVault;
  source: string;
  destination: string;
  placement: MergePlacement;
}

export interface NoteComposition {
  destination: string;
  markdown: string;
  rewrite: (text: string, path: string) => string;
}

export function appendMarkdown(source: string, content: string, heading?: number) {
  let to = source.length;
  if (heading !== undefined) {
    const headings = noteHeadings(source);
    if (!headings[heading]) throw new Error('The selected heading is no longer available.');
    to = headings[heading + 1]?.from ?? to;
  }
  const before = source.slice(0, to);
  const after = source.slice(to);
  const separator = !before || before.endsWith('\n\n') ? '' : before.endsWith('\n') ? '\n' : '\n\n';
  const entry = content.replace(/^\n+|\n+$/g, '');
  return before + separator + entry + (after ? '\n\n' + after : '\n');
}

function replacementLink(source: string, range: NoteRange, link: string) {
  const { from, to } = range;
  const before = source.slice(0, from);
  const after = source.slice(to);
  const selected = source.slice(from, to);
  if ((!before || before.endsWith('\n')) && (!after || after.startsWith('\n') || selected.endsWith('\n'))) {
    const leading = before && !before.endsWith('\n\n') ? '\n' : '';
    const trailing = after ? '\n'.repeat(after.startsWith('\n\n') ? 0 : after.startsWith('\n') ? 1 : 2) : selected.match(/\n+$/)?.[0] ?? '';
    return leading + link + trailing;
  }
  return link + (selected.match(/\n+$/)?.[0] ?? '');
}

export function planExtraction(files: readonly string[], origin: string, source: string, range: NoteRange, destination: string): NoteComposition {
  const { from, to } = range;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > source.length || from >= to || !source.slice(from, to).trim()) {
    throw new Error('Select Markdown text or a heading section to extract.');
  }
  const headings = noteHeadings(source);
  if (headings.some((heading) => heading.from < to && heading.end > from && (heading.from < from || heading.end > to))) {
    throw new Error('Include the entire heading line or extract its section to preserve links to it.');
  }

  const moved = new Set<string>();
  const seen = new Set<string>();
  for (const heading of headings) {
    const key = headingId(heading.title);
    if (seen.has(key)) continue;
    seen.add(key);
    if (heading.from >= from && heading.end <= to) moved.add(key);
  }

  const rewrite = resolvedLinkRewriter(new LinkResolver(files), new LinkResolver([...files, destination]), (path, fragment) => {
    if (path === origin && fragment && moved.has(headingId(linkFragment(fragment)))) return { path: destination, fragment };
  });
  const selected = source.slice(from, to);
  const link = replacementLink(source, range, markdownNoteLink(origin, destination));
  const references = markdownReferences(source);
  const remaining = preserveReferenceLinks(source.slice(0, from) + link + source.slice(to), references);
  return {
    destination,
    markdown: rewrite(preserveReferenceLinks(selected, references), origin, destination),
    rewrite: (text, path) => rewrite(path === origin ? remaining : text, path),
  };
}

function headingSuffix(markdown: string, suffix: string) {
  if (/^ {0,3}#{1,6}$/.test(markdown)) return markdown + ' Untitled heading' + suffix;
  const setext = /\n {0,3}(?:=+|-+)$/.exec(markdown);
  const closingMarks = !setext && /[ \t]+#+$/.exec(markdown);
  const end = setext?.index ?? (closingMarks ? closingMarks.index : markdown.length);
  const offset = markdown.slice(0, end).trimEnd().length;
  return markdown.slice(0, offset) + suffix + markdown.slice(offset);
}

function disambiguateHeadings(source: string, destination: string) {
  const sourceHeadings = noteHeadings(source);
  const occupied = new Set(noteHeadings(destination).map(({ title }) => headingId(title)));
  const reserved = new Set(sourceHeadings.map(({ title }) => headingId(title)));
  const fragments = new Map<string, string>();
  let markdown = '';
  let offset = 0;
  sourceHeadings.forEach((heading) => {
    const original = headingId(heading.title);
    let next = original;
    let number = 1;
    while (occupied.has(next) || (number > 1 && reserved.has(next))) {
      next = headingId(`${heading.title} (${++number})`);
    }
    occupied.add(next);
    if (!fragments.has(original)) fragments.set(original, next);
    if (number > 1) {
      const suffix = ` (${number})`;
      markdown += source.slice(offset, heading.from) + headingSuffix(heading.markdown, suffix);
      offset = heading.end;
    }
  });
  return { markdown: markdown + source.slice(offset), fragments };
}

function joinNotes(first: string, second: string) {
  if (!first || !second) return first + second;
  const newlines = (first.match(/\n+$/)?.[0].length ?? 0) + (second.match(/^\n+/)?.[0].length ?? 0);
  return first + '\n'.repeat(Math.max(0, 2 - newlines)) + second;
}

export function insertNoteSelection(resolver: LinkResolver, origin: string, source: string, range: NoteRange,
  destination: string, destinationText: string, placement: MergePlacement) {
  const selected = source.slice(range.from, range.to);
  if (!selected.trim()) throw new Error('Select Markdown text to copy.');
  const rewrite = resolvedLinkRewriter(resolver, resolver, () => undefined);
  const references = markdownReferences(source);
  const retainedReferences = markdownReferences(destinationText);
  const withDefinitions = preserveReferenceLinks(selected, references);
  const incoming = rewrite(preserveReferenceLinks(withDefinitions, references, retainedReferences, true), origin, destination);
  const end = frontmatter(destinationText)?.end ?? 0;
  const body = destinationText.slice(end);
  const next = placement === 'prepend' ? joinNotes(incoming, body) : joinNotes(body, incoming);
  const header = destinationText.slice(0, end);
  return header + (header && !header.endsWith('\n') ? '\n' : '') + next;
}

export function moveNoteSelection(resolver: LinkResolver, origin: string, source: string, range: NoteRange,
  destination: string, destinationText: string, leaveLink: boolean) {
  const { from, to } = range;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > source.length || from >= to || !source.slice(from, to).trim()) {
    throw new Error('Select Markdown text to move.');
  }
  const target = insertNoteSelection(resolver, origin, source, range, destination, destinationText, 'append');
  const replacement = leaveLink ? replacementLink(source, range, markdownNoteLink(origin, destination)) : '';
  const remaining = preserveReferenceLinks(source.slice(0, from) + replacement + source.slice(to), markdownReferences(source));
  return { remaining, target };
}

export function planMerge(files: readonly string[], source: string, sourceText: string, destination: string, destinationText: string,
  placement: MergePlacement, aliases: readonly (readonly [string, readonly string[]])[] = []) {
  const before = new LinkResolver(files, aliases);
  const after = new LinkResolver(files.filter((path) => path !== source), aliases);
  if (sourceText === destinationText) {
    const retarget = (path: string, fragment: string) => path === source ? { path: destination, fragment } : undefined;
    const rewrite = resolvedLinkRewriter(before, after, retarget);
    const markdown = rewrite(destinationText, destination);
    if (rewrite(sourceText, source, destination) === markdown) {
      return { destination, markdown, retarget, rewrite: (text: string, path: string) => path === destination ? markdown : rewrite(text, path) };
    }
  }
  const sourceReferences = markdownReferences(sourceText);
  const destinationReferences = markdownReferences(destinationText);
  const moved = disambiguateHeadings(sourceText, destinationText);
  const retarget = (path: string, fragment: string) => {
    if (path !== source) return;
    const original = headingId(linkFragment(fragment));
    const next = moved.fragments.get(original);
    return { path: destination, fragment: fragment && next !== undefined && next !== original ? `#${encodeURIComponent(next)}` : fragment };
  };
  const rewrite = resolvedLinkRewriter(before, after, retarget);
  const incoming = rewrite(preserveReferenceLinks(moved.markdown, sourceReferences, destinationReferences), source, destination);
  const retained = rewrite(preserveReferenceLinks(destinationText, destinationReferences, sourceReferences), destination);
  const markdown = placement === 'prepend' ? joinNotes(incoming, retained) : joinNotes(retained, incoming);
  return {
    destination, markdown, retarget,
    rewrite: (text: string, path: string) => path === destination ? markdown : rewrite(text, path),
  };
}
