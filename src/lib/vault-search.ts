import { parser, Table, TaskList } from '@lezer/markdown';
import { frontmatter, searchProperties } from './frontmatter';
import type { SearchProperty } from './frontmatter';
import { encodePath, escapeMarkdownLabel } from './markdown-file-link';
import { fileName, isMarkdown, noteTitle, parentPath } from './paths';
import type { LinkResolver, VaultLink } from './paths';
import { noteTagSyntax, tagInBranch, tagKey, tagName } from './note-tags';
import { literalPattern } from './search-query';
import type { SearchExpression, SearchScope, SearchTerm } from './search-query';
import { clippedCaptionAt } from './search-transcripts';
import { mediaTimeLabel } from './media-time';
import { pluginMarkdownConfig } from './plugin-markdown';
import type { MarkdownSyntaxRule } from './plugin-markdown';
import { trimSplitSurrogates } from './text-cleanup';

// Keep revision identity through local document copies without sending it to the search worker.
export const noteRevision = Symbol('noteRevision');

export interface SearchDocument {
  path: string;
  source?: string;
  [noteRevision]?: { readonly source: string };
  passages?: readonly SearchPassage[];
  tags?: string[];
  aliases?: string[];
  links?: readonly VaultLink[];
  canvas?: boolean;
  modifiedAt?: number;
  createdAt?: number;
  size?: number;
  markdownSyntax?: readonly MarkdownSyntaxRule[];
}

interface Range { from: number; to: number }
export interface ScoredMatch { score: number; ranges: Range[]; limited?: boolean }

export type SearchLocation = { kind: 'pdf'; page: number } | { kind: 'image' }
  | { kind: 'plugin'; owner: string; label: string; locator: string; from?: number; to?: number }
  | { kind: 'transcript'; seconds: number; web?: true };
export type SearchPassage = { text: string; location: SearchLocation };

export interface SearchMatch extends Range {
  line: number;
  before: string;
  text: string;
  after: string;
  anchor: string;
  anchorOffset: number;
  endAnchor?: string;
  location?: SearchLocation;
}

export function searchMatchLabel({ location, line }: SearchMatch, t?: typeof import('./i18n.svelte').t) {
  if (!location) return String(line);
  if (location.kind === 'pdf') return t ? t('Page {page}', { page: location.page }) : `Page ${location.page}`;
  if (location.kind === 'image') return 'OCR';
  if (location.kind === 'plugin') return location.label;
  return mediaTimeLabel(location.seconds);
}

export function searchResultLinks(paths: readonly string[], resolver: LinkResolver) {
  return paths.map((path) => {
    const target = resolver.wikiTarget('', path, 'project');
    if (target) return `- [[${target.startsWith('/') ? target : `/${target}`}]]`;
    const label = escapeMarkdownLabel(fileName(path).replace(/[\r\n]+/g, ' '));
    return `- [${label}](</${encodePath(path)}>)`;
  }).join('\n');
}

export interface VaultSearchResult {
  path: string;
  score: number;
  matches: SearchMatch[];
  moreMatches: boolean;
}

type Region = Extract<SearchScope, 'line' | 'block' | 'section' | 'heading' | 'task' | 'task-todo' | 'task-done' | 'syntax'>;
type IndexedRegion = Region | 'result-block' | 'inline-tag';
type Field = Exclude<SearchScope, Region | 'match-case' | 'ignore-case' | 'lexical'>;
interface SearchLinks {
  resolve(from: string, link: VaultLink): string | undefined;
  from(term: SearchTerm, matchCase: boolean): ReadonlySet<string>;
}
type Context = { range?: Range; field?: Field; values?: SearchProperty[]; matchCase: boolean; lexical?: boolean; links?: SearchLinks; blockQuery?: boolean };
type Found = ScoredMatch;

const matchLimit = 100;
const frequencyCap = 8;
const filterMatch: Found = { score: 0, ranges: [] };
const regionTypes = new Set<string>(['line', 'block', 'section', 'heading', 'task', 'task-todo', 'task-done', 'syntax']);
const blockTypes = new Set(['Paragraph', 'FencedCode', 'CodeBlock', 'HTMLBlock', 'Table', 'LinkReference', 'Task']);
const patterns = new WeakMap<SearchTerm, Map<string, RegExp>>();
const markdownParser = parser.configure([Table, TaskList, noteTagSyntax]);
const eastAsianScript = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
let wordSegmenter: Intl.Segmenter | undefined;

function spansWholeWords(segmenter: Intl.Segmenter, text: string, start: number, length: number) {
  // Segment only nearby context so ranking doesn't tokenize entire notes.
  const offset = Math.max(0, start - 32);
  const end = start - offset + length;
  const words = segmenter.segment(text.slice(offset, start + length + 32));
  const first = words.containing(start - offset);
  const last = words.containing(end - 1);
  return first?.isWordLike && first.index === start - offset && last?.isWordLike && last.index + last.segment.length === end;
}

const arabicVariants = ['اأإآٱ', 'يىی', 'كک', 'ؤو', 'ئء', 'ةه'];
const arabicMarks = /[ـ\u064b-\u065f\u0670]/gu;

// Expand only the query so match offsets still refer to the original Markdown.
function lexicalPattern(word: string) {
  let body: string;
  if (/^[a-z]{3,}$/i.test(word)) {
    const upper = word === word.toUpperCase();
    const suffix = (text: string) => upper ? text.toUpperCase() : text;
    const base = word.replace(/([^aeiou])ies$/i, '$1' + suffix('y'))
      .replace(/(ch|sh|ss|bus|x|z)es$/i, '$1')
      .replace(/(?<![siu])s$/i, '');
    const plural = /[^aeiou]y$/i.test(base) ? base.slice(0, -1) + suffix('ies')
      : base + suffix(/(?:ch|sh|s|x|z)$/i.test(base) ? 'es' : 's');
    body = `(?:${[...new Set([word, base, plural])].join('|')})`;
  } else {
    const letters = word.replace(arabicMarks, '');
    if (!/^[ء-غف-يٱیک]+$/u.test(letters)) return literalPattern(word);
    body = Array.from(letters, letter => {
      const group = arabicVariants.find(chars => chars.includes(letter));
      return (group ? `[${group}]` : letter) + arabicMarks.source + '*';
    }).join('');
  }
  return `(?<![\\p{L}\\p{M}\\p{N}_])${body}(?![\\p{L}\\p{M}\\p{N}_])`;
}

function getPattern(term: SearchTerm, matchCase: boolean, glob: boolean, lexical = false) {
  const key = String(matchCase) + String(glob) + String(lexical);
  const cached = patterns.get(term) ?? new Map<string, RegExp>();
  const existing = cached.get(key);
  if (existing) return existing;
  const flags = term.kind === 'regex' ? term.flags : '';
  let source = term.kind === 'regex' ? term.value
    : lexical && term.kind === 'word' ? lexicalPattern(term.value) : literalPattern(term.value);
  if (glob && term.kind === 'word' && /[*?]/u.test(term.value)) {
    source = '^' + source.replace(/\\\*/g, '.*').replace(/\\\?/g, '.') + '$';
  }
  // Explicit regex flags retain JavaScript semantics. Unflagged expressions follow Match case.
  const pattern = new RegExp(source, 'g' + flags + (!matchCase && !flags ? 'i' : '') + (term.kind !== 'regex' ? 'u' : ''));
  cached.set(key, pattern);
  patterns.set(term, cached);
  return pattern;
}

function test(pattern: RegExp, text: string) {
  pattern.lastIndex = 0;
  return pattern.test(text);
}

function mergeMatches(items: Found[]) {
  const ranges = items.flatMap((item) => item.ranges).sort((left, right) => left.from - right.from || right.to - left.to);
  const distinct: Range[] = [];
  for (const range of ranges) {
    const last = distinct.at(-1);
    if (last && last.from === range.from && last.to === range.to) continue;
    if (last && last.to > range.from) last.to = Math.max(last.to, range.to);
    else distinct.push({ ...range });
    if (distinct.length > matchLimit) break;
  }
  return {
    score: items.reduce((score, item) => score + item.score, 0),
    ranges: distinct.slice(0, matchLimit),
    limited: distinct.length > matchLimit || items.some((item) => item.limited),
  };
}

function comparable(value: SearchProperty) {
  if (typeof value === 'number') return { value, kind: 'number' };
  if (typeof value !== 'string') return;
  if (/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/iu.test(value)) {
    const number = Number(value);
    if (Number.isFinite(number)) return { value: number, kind: 'number' };
  }
  if (/^\d{4}-\d{2}-\d{2}(?:[T ][\d:.+-]+Z?)?$/iu.test(value)) {
    const day = value.slice(0, 10);
    const midnight = new Date(day);
    if (!Number.isFinite(midnight.getTime()) || midnight.toISOString().slice(0, 10) !== day) return;
    const date = Date.parse(value);
    if (Number.isFinite(date)) return { value: date, kind: 'date' };
  }
}

function matchesValue(value: SearchProperty, term: SearchTerm, matchCase: boolean) {
  if (term.kind === 'word' && term.value.toLowerCase() === 'null') return value === null;
  if (value === null) return false;
  if (term.kind === 'regex') return test(getPattern(term, matchCase, false), String(value));
  return sameText(String(value), term.value, matchCase);
}

function sameText(left: string, right: string, matchCase: boolean) {
  return matchCase ? left === right : left.toLowerCase() === right.toLowerCase();
}

export function matchesSearchPath(path: string, term: SearchTerm, matchCase: boolean) {
  return term.kind === 'regex' ? test(getPattern(term, matchCase, false), path)
    : sameText(path.normalize('NFC'), term.value.normalize('NFC'), matchCase);
}

export class IndexedSearchDocument {
  private properties?: ReturnType<typeof searchProperties>;
  private structure?: Map<IndexedRegion, Range[]>;
  private lines?: Range[];
  private lineStarts?: number[];
  private readonly source?: string;
  private readonly passages?: readonly (Range & { location: SearchLocation })[];

  constructor(readonly document: SearchDocument) {
    this.source = document.source;
    if (document.passages?.length) {
      let from = 0;
      this.passages = document.passages.map(({ text, location }) => {
        const range = { from, to: from + text.length, location };
        from = range.to + 1;
        return range;
      });
      this.source = document.passages.map(({ text }) => text).join('\n');
    }
  }

  private regions(type: IndexedRegion) {
    const source = this.source;
    if (source === undefined) return [];
    if (type === 'line') {
      if (!this.lines) {
        this.lines = this.starts().map((from, index, starts) => {
          const next = starts[index + 1];
          if (next === undefined) return { from, to: source.length };
          const breakLength = source[next - 2] === '\r' && source[next - 1] === '\n' ? 2 : 1;
          return { from, to: next - breakLength };
        });
      }
      return this.lines;
    }
    if (this.passages) return [];
    if (!this.structure) {
      const start = this.document.canvas ? 0 : (frontmatter(source)?.end ?? 0);
      const rules = this.document.markdownSyntax;
      const tree = (rules?.length ? markdownParser.configure(pluginMarkdownConfig(rules)) : markdownParser).parse(source.slice(start));
      const headings: Range[] = [];
      const sections: Range[] = [];
      const blocks: Range[] = [];
      const resultBlocks: Range[] = [];
      const tags: Range[] = [];
      const todo: Range[] = [];
      const done: Range[] = [];
      const syntax: Range[] = [];
      tree.iterate({ enter: (node) => {
        const from = start + node.from;
        const to = start + node.to;
        const range = { from, to };
        if (/^(ATX|Setext)Heading\d$/u.test(node.name)) {
          headings.push(range);
          blocks.push(range);
          resultBlocks.push(range);
          if (node.node.parent?.name === 'Document') sections.push(range);
        } else if (blockTypes.has(node.name)) {
          blocks.push(range);
          const info = node.name === 'FencedCode' ? node.node.getChild('CodeInfo') : null;
          const language = info && source.slice(start + info.from, start + info.to).trim().split(/\s/u, 1)[0];
          if (language !== 'query' && language !== 'query-blocks' && node.name !== 'LinkReference') resultBlocks.push(range);
        }
        if (node.name === 'NoteTag') tags.push(range);
        if (node.name === 'Task') {
          const marker = node.node.getChild('TaskMarker');
          if (!marker) return;
          (source[start + marker.from + 1] === ' ' ? todo : done).push({ from: start + marker.to, to });
        }
        if (node.name === 'PluginInlineText' || node.name === 'PluginBlockBody' || node.name === 'PluginBlockLiteral') syntax.push(range);
      } });
      const sectionStarts = [start, ...sections.map(({ from }) => from)].filter((from, index, all) => !index || all[index - 1] !== from);
      this.structure = new Map([
        ['heading', headings], ['block', blocks], ['task-todo', todo], ['task-done', done], ['syntax', syntax],
        ['result-block', resultBlocks], ['inline-tag', tags],
        ['task', [...todo, ...done].sort((left, right) => left.from - right.from)],
        ['section', sectionStarts.map((from, index) => ({ from, to: sectionStarts[index + 1] ?? source.length }))],
      ]);
    }
    return this.structure.get(type) ?? [];
  }

  private *containedRegions(type: IndexedRegion, within?: Range) {
    const regions = this.regions(type);
    if (!within) { yield* regions; return; }
    if (type === 'line') {
      const first = floorIndex(regions, within.from, ({ from }) => from);
      for (let index = first; index < regions.length && regions[index].from < within.to; index++) {
        const { from, to } = regions[index];
        yield { from: Math.max(from, within.from), to: Math.min(to, within.to) };
      }
      return;
    }
    const first = floorIndex(regions, within.from - 1, ({ from }) => from);
    for (let index = first; index < regions.length; index++) {
      const range = regions[index];
      if (range.from > within.to) break;
      if (range.from >= within.from && range.to <= within.to) yield range;
    }
  }

  private starts() {
    if (!this.lineStarts) {
      this.lineStarts = [0];
      const source = this.source ?? '';
      for (const lineBreak of source.matchAll(/\r\n?|\n/gu)) {
        this.lineStarts.push(lineBreak.index + lineBreak[0].length);
      }
    }
    return this.lineStarts;
  }

  private snippet({ from, to }: Range): SearchMatch {
    const source = this.source!;
    const location = this.passages?.[floorIndex(this.passages, from, (passage) => passage.from)];
    const starts = this.starts();
    const low = floorIndex(starts, from, (start) => start);
    const caption = !this.passages && !this.document.canvas
      ? clippedCaptionAt(source, starts[low], from, to) : undefined;
    const anchorOffset = Math.min(32, from);
    const lineStart = caption?.textStart ?? starts[low];
    const start = Math.max(lineStart, from - 96);
    const tail = source.slice(to, Math.min(to + 97, location?.to ?? source.length)).split(/[\r\n]/u, 1)[0];
    const text = source.slice(from, Math.min(to, from + 160));
    const endAnchor = to - from > 160 ? source.slice(to - 32, to + 32) : undefined;
    return {
      from, to, line: low + 1, before: (start > lineStart ? '…' : '') + trimSplitSurrogates(source.slice(start, from)),
      text: trimSplitSurrogates(text) + (text.length < to - from ? '…' : ''),
      after: trimSplitSurrogates(tail.slice(0, 96)) + (tail.length > 96 ? '…' : ''),
      anchor: source.slice(from - anchorOffset, Math.min(to + 32, from + 192)), anchorOffset, endAnchor,
      ...(caption ? { location: { kind: 'transcript', seconds: caption.seconds, web: true } as const }
        : location && { location: location.location.kind === 'plugin'
        ? { ...location.location, from: from - location.from, to: Math.min(to, location.to) - location.from }
        : location.location }),
    };
  }

  private term(term: SearchTerm, { range, field, values, matchCase, lexical, links, blockQuery }: Context): Found | undefined {
    if (values) return values.some((value) => matchesValue(value, term, matchCase)) ? filterMatch : undefined;
    const { path, aliases, tags } = this.document;
    if (field === 'linksfrom') return links?.from(term, matchCase).has(path) ? filterMatch : undefined;
    if (field === 'linksto') {
      const found = links && this.document.links?.some((link) => {
        const target = links.resolve(path, link);
        return target && target !== path && matchesSearchPath(target, term, matchCase);
      });
      return found ? filterMatch : undefined;
    }
    if (field === 'folder') return matchesSearchPath(parentPath(path) || '.', term, matchCase) ? filterMatch : undefined;
    const source = this.source;
    const name = fileName(path);
    const pattern = getPattern(term, matchCase, field === 'file' || field === 'path',
      lexical && (!field || field === 'content' || field === 'file' || field === 'alias'));
    if (field === 'tag' || (blockQuery && !field && term.kind === 'word' && term.value.startsWith('#') && tagName(term.value))) {
      const normalize = matchCase ? (tag: string) => tag.normalize('NFC') : tagKey;
      const needle = normalize(term.value.replace(/^#/u, ''));
      const matchesTag = (tag: string) => {
        if (term.kind === 'regex') return test(pattern, '#' + tag);
        const key = normalize(tag);
        return term.kind === 'word' ? tagInBranch(key, needle) : key === needle;
      };
      if (blockQuery && range) {
        for (const tag of this.containedRegions('inline-tag', range)) {
          if (matchesTag(source!.slice(tag.from + 1, tag.to).normalize('NFC'))) return filterMatch;
        }
        return;
      }
      return tags?.some(matchesTag) ? filterMatch : undefined;
    }
    if (field === 'ext') {
      const dot = name.lastIndexOf('.');
      return dot > 0 && (term.kind === 'regex' ? test(pattern, name.slice(dot + 1))
        : sameText(name.slice(dot + 1), term.value.replace(/^\./u, ''), matchCase)) ? filterMatch : undefined;
    }
    if (field === 'file') return test(pattern, name) ? { score: 16, ranges: [] } : undefined;
    if (field === 'path') return test(pattern, path) ? { score: 5, ranges: [] } : undefined;
    if (field === 'alias') return aliases?.some((alias) => test(pattern, alias)) ? { score: 12, ranges: [] } : undefined;
    let score = 0;
    if (!field && !range) {
      score = term.kind !== 'regex' && sameText(noteTitle(path), term.value, matchCase) ? 30
        : test(pattern, name) ? 16 : aliases?.some((alias) => test(pattern, alias)) ? 12 : test(pattern, path) ? 5 : 0;
    }
    const ranges: Range[] = [];
    let limited = false;
    let wordBoost = 0;
    const segmenter = !blockQuery && term.kind !== 'regex' && eastAsianScript.test(term.value) && typeof Intl.Segmenter === 'function'
      ? wordSegmenter ??= new Intl.Segmenter(undefined, { granularity: 'word' }) : undefined;
    if (source !== undefined) {
      for (const { from, to } of range ? [range] : this.passages ?? [{ from: 0, to: source.length }]) {
        const input = from === 0 && to === source.length ? source : source.slice(from, to);
        pattern.lastIndex = 0;
        for (const match of input.matchAll(pattern)) {
          if (ranges.length === matchLimit) { limited = true; break; }
          if (segmenter && !wordBoost && ranges.length < frequencyCap &&
              spansWholeWords(segmenter, input, match.index, match[0].length)) wordBoost = frequencyCap;
          ranges.push({ from: from + match.index, to: from + match.index + match[0].length });
        }
        if (limited) break;
      }
    }
    if (score || ranges.length) return { score: score + wordBoost + Math.min(frequencyCap, ranges.length), ranges, limited };
  }

  private evaluate(expression: SearchExpression, context: Context): Found | undefined {
    switch (expression.kind) {
      case 'term': return this.term(expression.term, context);
      case 'subquery': return expression.paths?.has(this.document.path) ? filterMatch : undefined;
      case 'not': return this.evaluate(expression.child, context) ? undefined : filterMatch;
      case 'and': case 'or': {
        const matches: Found[] = [];
        for (const item of expression.items) {
          const found = this.evaluate(item, context);
          if (found) matches.push(found);
          else if (expression.kind === 'and') return;
        }
        if (matches.length) return mergeMatches(matches);
        return;
      }
      case 'scope': {
        const { scope, child } = expression;
        if (scope === 'lexical') return this.evaluate(child, { ...context, lexical: true });
        if (scope === 'match-case' || scope === 'ignore-case') return this.evaluate(child, { ...context, matchCase: scope === 'match-case' });
        if (!regionTypes.has(scope)) return this.evaluate(child, { ...context, field: scope as Field });
        const matches: Found[] = [];
        let filterMatched = false;
        let rangeCount = 0;
        for (const range of this.containedRegions(scope as Region, context.range)) {
          const result = this.evaluate(child, { matchCase: context.matchCase, links: context.links, blockQuery: context.blockQuery, range });
          if (!result) continue;
          if (!result.ranges.length && !result.score) {
            filterMatched = true;
            continue;
          }
          matches.push(result);
          rangeCount += result.ranges.length;
          if (rangeCount > matchLimit) break;
        }
        if (matches.length) return mergeMatches(matches);
        if (filterMatched) return filterMatch;
        return;
      }
      case 'property': {
        this.properties ??= searchProperties(this.document.canvas ? '' : (this.document.source ?? ''));
        const fields = [...this.properties].filter(([name]) => sameText(name, expression.name, context.matchCase));
        if (!fields.length) return;
        return expression.child ? this.evaluate(expression.child, { ...context, values: fields.flatMap(([, values]) => values) }) : filterMatch;
      }
      case 'comparison': {
        if (!context.values?.length) return;
        const { operator, value, quoted } = expression;
        if (operator === '=' || operator === '!=') {
          const equals = context.values.some((item) => matchesValue(item, { kind: quoted ? 'phrase' : 'word', value }, context.matchCase));
          return equals === (operator === '=') ? filterMatch : undefined;
        }
        const target = comparable(value);
        if (target === undefined) return;
        return context.values.some((item) => {
          const actual = comparable(item);
          if (!actual || actual.kind !== target.kind) return false;
          if (operator === '<') return actual.value < target.value;
          if (operator === '<=') return actual.value <= target.value;
          if (operator === '>') return actual.value > target.value;
          return actual.value >= target.value;
        }) ? filterMatch : undefined;
      }
    }
  }

  search(expression: SearchExpression, matchCase: boolean, links?: SearchLinks) {
    return this.evaluate(expression, { matchCase, links });
  }

  searchBlocks(expression: SearchExpression, matchCase: boolean, links?: SearchLinks) {
    const matches: Range[] = [];
    if (isMarkdown(this.document.path) && !this.document.canvas && !this.passages) {
      for (const range of this.regions('result-block')) {
        if (this.evaluate(expression, { range, matchCase, links, blockQuery: true })) matches.push(range);
      }
    }
    return matches;
  }

  private *semanticPassages() {
    if (this.passages) {
      yield* this.passages;
      return;
    }
    const source = this.source;
    if (!source) return;
    let from = 0;
    if (isMarkdown(this.document.path)) {
      // Restart at blank lines so edits don't shift chunks in later paragraphs.
      for (const gap of source.matchAll(/(?:\r\n|\r(?!\n)|\n)[ \t]*(?:\r\n|\r(?!\n)|\n)/gu)) {
        yield { from, to: gap.index };
        from = gap.index + gap[0].length;
      }
    }
    yield { from, to: source.length };
  }

  *semanticChunks() {
    const source = this.source;
    if (!source) return;
    for (const passage of this.semanticPassages()) {
      for (let from = passage.from; from < passage.to;) {
        let to = Math.min(from + 640, passage.to);
        if (to < passage.to) {
          const candidate = source.slice(from, to);
          const paragraph = candidate.lastIndexOf('\n\n');
          const space = Math.max(candidate.lastIndexOf(' '), candidate.lastIndexOf('\n'));
          if (paragraph >= 160) to = from + paragraph + 2;
          else if (space >= 480) to = from + space + 1;
          else if (/[\uD800-\uDBFF]/u.test(source[to - 1])) to--;
        }
        const chunk = source.slice(from, to);
        const text = chunk.trim();
        if (text) {
          const start = from + chunk.length - chunk.trimStart().length;
          yield { text, from: start, to: start + text.length };
        }
        from = to;
      }
    }
  }

  result(hit: ScoredMatch): VaultSearchResult {
    return {
      path: this.document.path, score: hit.score, matches: hit.ranges.map((range) => this.snippet(range)),
      moreMatches: Boolean(hit.limited),
    };
  }
}

function floorIndex<T>(items: readonly T[], position: number, start: (item: T) => number) {
  let low = 0;
  let high = items.length;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if (start(items[mid]) <= position) low = mid;
    else high = mid;
  }
  return low;
}

export function locateSearchMatch(source: string, match: SearchMatch) {
  const { from, to, anchor, anchorOffset, endAnchor } = match;
  const valid = (start: number) => start >= 0 && start + to - from <= source.length &&
    (!endAnchor || source.startsWith(endAnchor, start + to - from - 32));
  if (source.startsWith(anchor, from - anchorOffset) && valid(from)) return { from, to };
  if (!anchor) return;
  let found: Range | undefined;
  for (let position = source.indexOf(anchor); position !== -1; position = source.indexOf(anchor, position + 1)) {
    const start = position + anchorOffset;
    if (!valid(start)) continue;
    if (found) return;
    found = { from: start, to: start + to - from };
  }
  return found;
}
