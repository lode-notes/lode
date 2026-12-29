import { frontmatter } from './frontmatter';
import { t } from './i18n.svelte';
import { findHeading, headingId, headingLinkFragments, noteBlockAnchors, noteHeadings, selectedNoteListItems, stripMarkdownFormatting } from './markdown';
import { markdownNoteLink, markdownReferences, preserveReferenceLinks, resolvedLinkRewriter } from './note-relocation';
import type { LinkDestination } from './note-relocation';
import { isReservedFileName, LinkResolver, linkFragment, newNotePath, noteTitle, parentPath } from './paths';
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
  retarget: (path: string, fragment: string) => LinkDestination | undefined;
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

function headingTargets(path: string, text: string) {
  const headings = noteHeadings(text);
  const byOffset = new Map(headings.map(({ from }, index) => [from, index]));
  const fragments = headingLinkFragments(headings);
  return (from: number, fragment: string): LinkDestination | undefined => {
    const index = byOffset.get(from);
    if (index === undefined) return;
    return { path, fragment: findHeading(headings, linkFragment(fragment)) === index ? fragment : `#${encodeURIComponent(fragments[index])}` };
  };
}

function renameBlocks(incoming: string, retained: string) {
  const anchors = noteBlockAnchors(incoming);
  const conflicts = new Set(noteBlockAnchors(retained).map(({ id }) => id));
  const occupied = new Set(conflicts);
  const reserved = new Set(anchors.map(({ id }) => id));
  const ids = new Map<string, string>();
  let markdown = '';
  let offset = 0;
  for (const { id, idFrom } of anchors.sort((a, b) => a.idFrom - b.idFrom)) {
    let next = id;
    if (conflicts.has(id)) {
      for (let number = 2; occupied.has(next) || reserved.has(next); number++) next = `${id}-${number}`;
    }
    occupied.add(next);
    if (!ids.has(id)) ids.set(id, next);
    if (id === next) continue;
    markdown += incoming.slice(offset, idFrom) + next;
    offset = idFrom + id.length;
  }
  return { ids, markdown: markdown + incoming.slice(offset) };
}

function blockDestination(path: string, fragment: string, id: string, next: string) {
  return { path, fragment: id === next ? fragment : `#^${next}` };
}

function planSelection(before: LinkResolver, after: LinkResolver, origin: string, source: string, range: NoteRange,
  destination: string, destinationText: string, leaveLink: boolean): NoteComposition & { movesAnchors: boolean } {
  const { from, to } = range;
  const headings = noteHeadings(source);
  if (headings.some((heading) => heading.from < to && heading.end > from && (heading.from < from || heading.end > to))) {
    throw new Error('Include the entire heading line to preserve links to it.');
  }

  const selected = source.slice(from, to);
  const replacement = leaveLink ? replacementLink(source, range, markdownNoteLink(origin, destination)) : '';
  const remaining = source.slice(0, from) + replacement + source.slice(to);
  const remainingHeading = headingTargets(origin, remaining);
  const selectedBlocks = new Map(noteBlockAnchors(selected).map(({ id, from, idFrom }) => [idFrom, { id, from }]));
  const movedBlocks = new Set<string>();
  const seenBlocks = new Set<string>();
  for (const anchor of noteBlockAnchors(source)) {
    if (seenBlocks.has(anchor.id)) continue;
    seenBlocks.add(anchor.id);
    const moved = selectedBlocks.get(anchor.idFrom - from);
    if (moved?.id === anchor.id && moved.from === anchor.from - from) movedBlocks.add(anchor.id);
  }
  const incoming = renameBlocks(selected, destinationText);
  const movedHeadings = noteHeadings(incoming.markdown);
  const selectedHeadings = new Map(noteHeadings(selected).map(({ from }, index) => [from, index]));
  const joined = joinNotes(destinationText, incoming.markdown);
  const start = joined.length - incoming.markdown.length;
  const destinationHeadings = noteHeadings(destinationText);
  const combinedHeading = headingTargets(destination, joined);
  const movesAnchors = movedBlocks.size > 0 || headings.some((heading) => selectedHeadings.has(heading.from - from));
  const retarget = (path: string, fragment: string) => {
    if (!fragment || path !== origin && path !== destination) return;
    const anchor = linkFragment(fragment);
    if (anchor.startsWith('^')) {
      const id = anchor.slice(1);
      if (path === origin && movedBlocks.has(id)) return blockDestination(destination, fragment, id, incoming.ids.get(id)!);
      return;
    }
    if (path === destination) {
      const heading = destinationHeadings[findHeading(destinationHeadings, anchor)];
      if (heading) return combinedHeading(heading.from, fragment);
      return;
    }
    const heading = headings[findHeading(headings, anchor)];
    if (!heading) return;
    const moved = movedHeadings[selectedHeadings.get(heading.from - from) ?? -1];
    if (moved) return combinedHeading(start + moved.from, fragment);
    return remainingHeading(heading.from < from ? heading.from : heading.from + replacement.length - (to - from), fragment);
  };

  const rewrite = resolvedLinkRewriter(before, after, retarget);
  const references = markdownReferences(source);
  const retainedReferences = markdownReferences(destinationText);
  const selectedText = preserveReferenceLinks(preserveReferenceLinks(incoming.markdown, references), references, retainedReferences, true);
  const target = rewrite(selectedText, origin, destination);
  const markdown = joinNotes(rewrite(destinationText, destination), target);
  return {
    destination, markdown, retarget, movesAnchors,
    rewrite: (text, path) => path === destination ? markdown : rewrite(path === origin ? preserveReferenceLinks(remaining, references) : text, path),
  };
}

export function planExtraction(files: readonly string[], origin: string, source: string, range: NoteRange, destination: string,
  aliases: readonly (readonly [string, readonly string[]])[] = []): NoteComposition {
  const { from, to } = range;
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > source.length || from >= to || !source.slice(from, to).trim()) {
    throw new Error('Select Markdown text or a heading section to extract.');
  }
  return planSelection(new LinkResolver(files, aliases), new LinkResolver([...files, destination], aliases), origin, source, range, destination, '', true);
}

export function planListExtraction(entries: readonly { path: string; kind: string }[], origin: string, source: string, range: NoteRange) {
  const items = selectedNoteListItems(source, range);
  if (!items) throw new Error(t('Select complete items from one Markdown list.'));
  const key = (path: string) => path.normalize('NFC').toLowerCase();
  const taken = new Set(entries.map(({ path }) => key(path)));
  const folder = parentPath(origin);
  const drafts = items.map((item) => {
    const firstLine = item.body.split('\n', 1)[0].replace(/[ \t]+\^[a-z\d-]+[ \t]*$/i, '');
    const plain = stripMarkdownFormatting(firstLine).replace(/[<>:"/\\|?*#[\]\p{Cc}]/gu, ' ').trim();
    let title = [...plain].slice(0, 60).join('').replace(/\.md$/i, '').replace(/^[. ]+|[. ]+$/g, '');
    if (!title || isReservedFileName(title) || title.toLowerCase() === 'lode trash') title = 'List item';
    let path = newNotePath(title, folder);
    for (let copy = 2; taken.has(key(path)); copy++) path = newNotePath(`${title} (${copy})`, folder);
    taken.add(key(path));
    return { ...item, path };
  });

  const files = entries.filter(({ kind }) => kind !== 'folder').map(({ path }) => path);
  const before = new LinkResolver(files);
  const after = new LinkResolver([...files, ...drafts.map(({ path }) => path)]);
  const references = markdownReferences(source);
  const moved = new Map<string, string>();
  const anchors = noteBlockAnchors(source);
  const firstAnchors = new Map(anchors.slice().reverse().map((anchor) => [anchor.id, anchor.idFrom]));
  let remaining = '';
  let offset = 0;
  for (const { path, from, to, prefix, body } of drafts) {
    const target = after.wikiTarget(origin, path);
    // A new link must not resolve to an older note when passed through the link rewriter.
    const link = target && !before.resolve(origin, { target, wiki: true }) ? `[[${target}]]`
      : /[\[\]#|]/.test(path) ? markdownNoteLink(origin, path) : `[[/${path}|${noteTitle(path)}]]`;
    remaining += source.slice(offset, from) + prefix + link;
    offset = to;
    const ids = new Set(noteBlockAnchors(body).map(({ id }) => id));
    for (const { id, idFrom } of anchors) {
      if (idFrom >= from && idFrom < to && firstAnchors.get(id) === idFrom && ids.has(id)) moved.set(id, path);
    }
  }
  remaining += source.slice(offset);

  const rewrite = resolvedLinkRewriter(before, after, (path, fragment) => {
    const anchor = linkFragment(fragment);
    const destination = path === origin && anchor.startsWith('^') && moved.get(anchor.slice(1));
    return destination ? { path: destination, fragment } : undefined;
  });
  return {
    destinations: drafts.map(({ path, body }) => ({
      path, markdown: rewrite(preserveReferenceLinks(body, references), origin, path),
    })),
    rewrite: (text: string, path: string) => rewrite(path === origin ? preserveReferenceLinks(remaining, references) : text, path),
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
    if (number > 1) {
      const suffix = ` (${number})`;
      markdown += source.slice(offset, heading.from) + headingSuffix(heading.markdown, suffix);
      offset = heading.end;
    }
  });
  return markdown + source.slice(offset);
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
  return planSelection(resolver, resolver, origin, source, range, destination, destinationText, leaveLink);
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
  const sourceHeadings = noteHeadings(sourceText);
  const destinationHeadings = noteHeadings(destinationText);
  const moved = renameBlocks(disambiguateHeadings(sourceText, destinationText), destinationText);
  const movedHeadings = noteHeadings(moved.markdown);
  const prepended = placement === 'prepend';
  function combine(incoming: string, retained: string) {
    if (!prepended) {
      const markdown = joinNotes(retained, incoming);
      return { markdown, incomingStart: markdown.length - incoming.length };
    }
    const headerEnd = frontmatter(retained)?.end ?? 0;
    const first = joinNotes(retained.slice(0, headerEnd), incoming);
    return { markdown: joinNotes(first, retained.slice(headerEnd)), incomingStart: first.length - incoming.length };
  }
  const joined = combine(moved.markdown, destinationText);
  const combinedHeading = headingTargets(destination, joined.markdown);
  const retarget = (path: string, fragment: string) => {
    if (path !== source && path !== destination) return;
    const anchor = linkFragment(fragment);
    if (path === source && anchor.startsWith('^')) {
      const id = anchor.slice(1);
      return blockDestination(destination, fragment, id, moved.ids.get(id) ?? id);
    }
    const original = path === source ? sourceHeadings : destinationHeadings;
    const heading = (path === source ? movedHeadings : destinationHeadings)[findHeading(original, anchor)];
    const offset = path === source ? joined.incomingStart : (prepended ? joined.markdown.length - destinationText.length : 0);
    if (heading) return combinedHeading(offset + heading.from, fragment);
    if (path === source) return { path: destination, fragment };
  };
  const rewrite = resolvedLinkRewriter(before, after, retarget);
  const incoming = rewrite(preserveReferenceLinks(moved.markdown, sourceReferences, destinationReferences), source, destination);
  const retained = rewrite(preserveReferenceLinks(destinationText, destinationReferences, sourceReferences), destination);
  const { markdown } = combine(incoming, retained);
  return {
    destination, markdown, retarget,
    rewrite: (text: string, path: string) => path === destination ? markdown : rewrite(text, path),
  };
}
