import { literalPattern } from './search-query';
import { normalizeLineEndings, trimSplitSurrogates } from './text-cleanup';
import type { SearchMatch } from './vault-search';

export type FindOptions = { text: string; matchCase: boolean; wholeWord: boolean; regex?: boolean };
type MatchRange = { from: number; to: number };
export type TextReplacement = MatchRange & { insert: string };
export type ProjectFindScope = { folder: string; subfolders: boolean };

export function findPattern({ text, matchCase, wholeWord, regex }: FindOptions) {
  const word = '[\\p{L}\\p{M}\\p{N}_]';
  const flags = `gu${regex ? 'm' : ''}${matchCase ? '' : 'i'}`;
  const pattern = new RegExp(regex ? text : literalPattern(normalizeLineEndings(text)), flags);
  return wholeWord ? new RegExp(`(?<!${word})(?:${pattern.source})(?!${word})`, flags) : pattern;
}

export function projectPathFilter(include: string, exclude: string) {
  const compile = (list: string) => list.split(',').map((glob) => glob.trim()).filter(Boolean).map((glob) => {
    const parts = glob.split('/').map((part, index, segments) => {
      const last = index === segments.length - 1;
      if (part === '**') return last ? '.*' : '(?:[^/]+/)*';
      const segment = literalPattern(part).replace(/(?:\\\*)+/gu, '[^/]*').replaceAll('\\?', '[^/]');
      return segment + (last ? '' : '/');
    });
    return new RegExp(`^${parts.join('')}$`, 'su');
  });
  const included = compile(include);
  const excluded = compile(exclude);
  return (path: string) => (!included.length || included.some((glob) => glob.test(path))) &&
    !excluded.some((glob) => glob.test(path));
}

function expandReplacement(template: string, match: RegExpMatchArray) {
  return template.replace(/\$(?:\$|&|([1-9]\d*)|<([^>]+)>|\{([^}]+)\})/gu, (token, number, angleName, braceName) => {
    if (token === '$$') return '$';
    if (token === '$&') return match[0];
    const group = number ?? braceName;
    if (group && /^[1-9]\d*$/u.test(group)) return Number(group) < match.length ? match[Number(group)] ?? '' : token;
    const name = angleName ?? braceName;
    return match.groups && Object.hasOwn(match.groups, name) ? match.groups[name] ?? '' : token;
  });
}

export function replaceProjectText(source: string, options: FindOptions, replacement: string) {
  if (!options.text) return source;
  const lineEnding = source.includes('\r\n') ? '\r\n' : !source.includes('\n') && source.includes('\r') ? '\r' : '\n';
  let shift = Number(source.startsWith('\ufeff'));
  const normalized = normalizeLineEndings(source.slice(shift));
  const crlfs = source.matchAll(/\r\n/gu);
  let crlf = crlfs.next();
  // Translate increasing editor offsets back to disk offsets without touching unmatched line endings.
  const diskOffset = (offset: number) => {
    while (!crlf.done && crlf.value.index < offset + shift) {
      shift++;
      crlf = crlfs.next();
    }
    return offset + shift;
  };
  let previous = 0;
  let output = '';
  for (const { from, to, insert } of textMatches(normalized, options, replacement)) {
    if (normalized.slice(from, to) === insert) continue;
    output += source.slice(previous, diskOffset(from)) + insert.replaceAll('\n', lineEnding);
    previous = diskOffset(to);
  }
  return output + source.slice(previous);
}

export function* textMatches(source: string, options: FindOptions, replacement = ''): Generator<TextReplacement> {
  if (!options.text) return;
  const template = normalizeLineEndings(replacement);
  for (const match of source.matchAll(findPattern(options))) {
    yield { from: match.index, to: match.index + match[0].length, insert: options.regex ? expandReplacement(template, match) : template };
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
