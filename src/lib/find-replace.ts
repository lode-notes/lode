import { literalPattern } from './search-query';
import { normalizeLineEndings, trimSplitSurrogates } from './text-cleanup';
import type { SearchMatch } from './vault-search';

export type FindOptions = { text: string; matchCase: boolean; wholeWord: boolean };
export type MatchRange = { from: number; to: number };
export type ProjectFindScope = { folder: string; subfolders: boolean };

export function findPattern({ text, matchCase, wholeWord }: FindOptions, diskLineEndings = false) {
  const word = '[\\p{L}\\p{M}\\p{N}_]';
  const escaped = literalPattern(normalizeLineEndings(text));
  // Treat a CRLF pair as a single newline, even when matching several in a row.
  const literal = diskLineEndings ? escaped.replaceAll('\n', '(?:\\r\\n|\\r(?!\\n)|(?<!\\r)\\n)') : escaped;
  return new RegExp(wholeWord ? `(?<!${word})${literal}(?!${word})` : literal, matchCase ? 'gu' : 'giu');
}

export function replaceProjectText(source: string, options: FindOptions, replacement: string) {
  if (!options.text) return source;
  const bom = source.startsWith('\ufeff') ? '\ufeff' : '';
  const lineEnding = source.includes('\r\n') ? '\r\n' : !source.includes('\n') && source.includes('\r') ? '\r' : '\n';
  const normalized = normalizeLineEndings(replacement);
  const insert = normalized.replaceAll('\n', lineEnding);
  return bom + source.slice(bom.length).replace(findPattern(options, true), (match) =>
    normalizeLineEndings(match) === normalized ? match : insert);
}

export function* textMatches(source: string, options: FindOptions): Generator<MatchRange> {
  if (!options.text) return;
  for (const match of source.matchAll(findPattern(options))) {
    yield { from: match.index, to: match.index + match[0].length };
  }
}

export function textMatchContext(source: string, { from, to }: MatchRange): SearchMatch {
  const lineStart = from ? source.lastIndexOf('\n', from - 1) + 1 : 0;
  const beforeStart = Math.max(lineStart, from - 72);
  const anchorOffset = Math.min(32, from);
  const after = source.slice(to, to + 73).split('\n', 1)[0];
  return {
    from, to, line: 1 + (source.slice(0, lineStart).match(/\n/gu)?.length ?? 0),
    before: (beforeStart > lineStart ? '…' : '') + trimSplitSurrogates(source.slice(beforeStart, from)),
    text: trimSplitSurrogates(source.slice(from, Math.min(to, from + 160))) + (to - from > 160 ? '…' : ''),
    after: trimSplitSurrogates(after.slice(0, 72)) + (after.length > 72 ? '…' : ''),
    anchor: source.slice(from - anchorOffset, Math.min(to + 32, from + 192)), anchorOffset,
    endAnchor: to - from > 160 ? source.slice(to - 32, to + 32) : undefined,
  };
}
