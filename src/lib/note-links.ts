import { frontmatter } from './frontmatter';
import { markdownEditor, markdownWithPluginSyntax } from './markdown-syntax';
import { linkTokenKey, noteLinkTokens } from './markdown';
import { calloutHeader, calloutTitle } from './markdown-obsidian';
import { markdownFileLink } from './markdown-file-link';
import type { VaultLink } from './paths';
import { markdownSyntax } from './plugin-markdown';

interface Range { from: number; to: number }

export interface OccurrenceAnchor extends Range {
  anchor: string;
  anchorOffset: number;
}

export interface NoteOccurrence extends OccurrenceAnchor {
  path: string;
  before: string;
  match: string;
  after: string;
}

export interface LinkOccurrence extends NoteOccurrence {
  link: VaultLink;
}

export interface OutgoingOccurrence extends LinkOccurrence {
  destination?: string;
  project?: string;
  external: boolean;
}

export interface OccurrenceScan<T> { results: T[]; skipped: number }

const linkNodes = new Set(['WikiLink', 'WikiImage', 'Link', 'Image', 'Autolink', 'URL']);
const nonProseNodes = new Set(['FencedCode', 'CodeBlock', 'InlineCode', 'HTMLBlock', 'HTMLTag', 'CommentBlock',
  'Comment', 'ProcessingInstructionBlock', 'LinkReference', 'ObsidianBlockComment', 'ObsidianInlineComment', 'InlineMath', 'DisplayMath', 'NoteTag', 'URL', 'TextAttributeSuffix',
  'PluginBlockFence', 'PluginBlockLiteral']);

interface SymbolRange extends Range {
  title: string;
  kind: 'Tag' | 'Callout' | 'Link' | 'Embed';
  keywords?: string;
}

function documentRanges(raw: string, nestedLinks = false, addSymbol?: (symbol: SymbolRange) => void) {
  // CodeMirror uses BOM-free, LF-normalized offsets.
  const source = raw.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
  const start = frontmatter(source)?.end ?? 0;
  const tokens = noteLinkTokens(source);
  const links: (Range & { link: VaultLink; label: string; embed: boolean })[] = [];
  const ignored: Range[] = [];
  const rules = markdownSyntax();
  const language = rules.length ? markdownWithPluginSyntax(rules) : markdownEditor;
  language.language.parser.parse(source.slice(start)).iterate({ enter(node) {
    const from = start + node.from;
    const to = start + node.to;
    if (addSymbol && node.name === 'NoteTag') addSymbol({ from, to, title: source.slice(from, to), kind: 'Tag' });
    if (addSymbol && node.name === 'Blockquote') {
      const lineEnd = source.indexOf('\n', from);
      const header = calloutHeader.exec(source.slice(from, lineEnd < 0 ? to : Math.min(lineEnd, to)));
      if (header) addSymbol({ from, to: from + header[0].length, title: header[3].trim() || calloutTitle(header[1]), kind: 'Callout', keywords: header[1] });
    }
    if (linkNodes.has(node.name)) {
      const link = tokens.get(linkTokenKey(source.slice(from, to)));
      if (link) {
        const { target, wiki, label, embed } = link;
        links.push({ from, to, link: { target, wiki }, label, embed });
        ignored.push({ from, to });
        return nestedLinks;
      }
    }
    if (nonProseNodes.has(node.name)) {
      ignored.push({ from, to });
      return false;
    }
  } });
  return { source, start, links, ignored };
}

export function noteLinkRanges(source: string) {
  return documentRanges(source, true).links;
}

export function noteInlineSymbols(raw: string) {
  const symbols: SymbolRange[] = [];
  const { source, links } = documentRanges(raw, true, (symbol) => symbols.push(symbol));
  for (const { from, to, link, label, embed } of links) {
    symbols.push({ from, to, title: label.trim() || link.target, kind: embed ? 'Embed' : 'Link', keywords: link.target });
  }
  return symbols.sort((a, b) => a.from - b.from).map((symbol) => ({ ...symbol, ...occurrenceAnchor(source, symbol) }));
}

const sentences = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'sentence' }) : undefined;

function excerpt(source: string, from: number, to: number, lineContext = false) {
  const boundary = lineContext ? /\n/ : /\n[ \t]*\n/;
  const left = source.slice(Math.max(0, from - 240), from).split(boundary).at(-1) ?? '';
  const right = source.slice(to, to + 240).split(boundary, 1)[0];
  // Mask the occurrence so punctuation in a link destination cannot split the snippet.
  const context = left + '\ufffc' + right;
  const sentence = sentences?.segment(context).containing(left.length);
  const before = (sentence ? context.slice(sentence.index, left.length) : left.split(/[.!?]\s+/).at(-1) ?? '').replace(/\s+/g, ' ').trimStart();
  const after = (sentence ? context.slice(left.length + 1, sentence.index + sentence.segment.length)
    : right.match(/^.*?[.!?](?=\s|$)/s)?.[0] ?? right).replace(/\s+/g, ' ').trimEnd();
  return { before: before.length > 110 ? '…' + before.slice(-110) : before, after: after.length > 110 ? after.slice(0, 110) + '…' : after };
}

function occurrenceAnchor(source: string, { from, to }: Range): OccurrenceAnchor {
  const anchorOffset = Math.min(from, 32);
  const anchor = source.slice(from - anchorOffset, to + 32);
  return { from, to, anchor, anchorOffset };
}

function occurrence(path: string, source: string, range: Range, label: string, lineContext = false): NoteOccurrence {
  return { path, ...occurrenceAnchor(source, range), ...excerpt(source, range.from, range.to, lineContext), match: label.replace(/\s+/g, ' ').trim() };
}

export function linkOccurrences(path: string, raw: string, include: (link: VaultLink) => boolean = () => true, lineContext = false): LinkOccurrence[] {
  const { source, links } = documentRanges(raw);
  return links.filter(({ link }) => include(link)).map(({ link, label, ...range }) =>
    ({ ...occurrence(path, source, range, label.trim() || link.target, lineContext), link }));
}

export function mentionPattern(names: readonly string[]) {
  const forms = names.filter(Boolean).flatMap((name) => [name.normalize('NFC'), name.normalize('NFD')]);
  const alternatives = [...new Set(forms)].sort((a, b) => b.length - a.length)
    .map((name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  if (!alternatives) return /(?!)/gu;
  return new RegExp(`(?<![\\p{L}\\p{M}\\p{N}_])(?:${alternatives})(?![\\p{L}\\p{M}\\p{N}_])`, 'giu');
}

export function mentionOccurrences(path: string, raw: string, pattern: RegExp) {
  const { source, start, ignored } = documentRanges(raw);
  const results: NoteOccurrence[] = [];
  let skipped = 0;
  for (const match of source.slice(start).matchAll(pattern)) {
    const from = start + match.index;
    const to = from + match[0].length;
    while (skipped < ignored.length && ignored[skipped].to <= from) skipped++;
    if (ignored[skipped]?.from < to) continue;
    results.push(occurrence(path, source, { from, to }, match[0]));
  }
  return results;
}

export function locateOccurrence(source: string, location: OccurrenceAnchor): Range | undefined {
  const { from, to, anchor, anchorOffset } = location;
  if (source.startsWith(anchor, from - anchorOffset)) return { from, to };
  const position = source.indexOf(anchor);
  if (position < 0 || source.indexOf(anchor, position + 1) !== -1) return;
  return { from: position + anchorOffset, to: position + anchorOffset + to - from };
}

export function linkMention(source: string, entry: NoteOccurrence, destination: string, names: readonly string[]) {
  const range = locateOccurrence(source, entry);
  if (!range || !mentionOccurrences(entry.path, source, mentionPattern(names))
    .some(({ from, to }) => from === range.from && to === range.to)) return;
  const label = source.slice(range.from, range.to);
  const link = markdownFileLink(entry.path, destination, label);
  return source.slice(0, range.from) + link + source.slice(range.to);
}
