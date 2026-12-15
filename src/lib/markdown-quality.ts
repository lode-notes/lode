import { frontmatter } from './frontmatter';
import { markdownEditor, markdownWithPluginSyntax } from './markdown-syntax';
import { isPluginBlockRule, markdownSyntax } from './plugin-markdown';

export type BulletMarker = '-' | '*' | '+';
export interface MarkdownFormatOptions {
  bullet: BulletMarker | '';
  trimTrailing: boolean;
}

export interface MarkdownLineChange { line: number; before: string; after: string }
export interface MarkdownIssue { from: number; to: number; message: string }

interface Range { from: number; to: number }
interface Edit extends Range { insert: string }

const protectedNodes = new Set([
  'FencedCode', 'CodeBlock', 'InlineCode', 'HTMLBlock', 'HTMLTag', 'CommentBlock', 'Comment',
  'ProcessingInstructionBlock', 'Link', 'Image', 'LinkReference', 'HardBreak', 'DisplayMath', 'ObsidianBlockComment',
  'PluginBlockFence', 'PluginBlockLiteral',
]);

function inspect(source: string) {
  const start = frontmatter(source)?.end ?? (source.startsWith('\uFEFF') ? 1 : 0);
  const headings: MarkdownIssue[] = [];
  const bullets: (Range & { marker: BulletMarker })[] = [];
  const protectedRanges: Range[] = [];
  let previousLevel = 0;
  const rules = markdownSyntax().filter(isPluginBlockRule);
  const language = rules.length ? markdownWithPluginSyntax(rules) : markdownEditor;
  language.language.parser.parse(source.slice(start)).iterate({ enter(node) {
    const from = start + node.from;
    const to = start + node.to;
    if (protectedNodes.has(node.name)) {
      protectedRanges.push({ from, to });
      return false;
    }
    if (node.name === 'ListMark' && node.node.parent?.parent?.name === 'BulletList') {
      const marker = source[from];
      if (marker === '-' || marker === '*' || marker === '+') bullets.push({ from, to, marker });
    }
    const heading = /^(?:ATX|Setext)Heading([1-6])$/.exec(node.name);
    const parent = node.node.parent;
    if (!heading || parent?.name !== 'Document' || parent.parent) return;
    const level = Number(heading[1]);
    const mark = node.node.getChild('HeaderMark');
    if (previousLevel && level > previousLevel + 1 && mark) {
      headings.push({ from: start + mark.from, to: start + mark.to,
        message: `Heading skips from H${previousLevel} to H${level}.` });
    }
    previousLevel = level;
  } });

  const trailing: Range[] = [];
  let protectedIndex = 0;
  for (let line = start; line < source.length;) {
    const newline = source.indexOf('\n', line);
    const to = newline === -1 ? source.length : newline;
    let from = to;
    while (from > line && (source[from - 1] === ' ' || source[from - 1] === '\t')) from--;
    if (from < to) {
      let range = protectedRanges[protectedIndex];
      while (range && range.to <= from) range = protectedRanges[++protectedIndex];
      if (!range || range.from >= to) trailing.push({ from, to });
    }
    line = to + 1;
  }
  return { headings, bullets, trailing };
}

export function lintMarkdown(source: string): MarkdownIssue[] {
  const { headings, bullets, trailing } = inspect(source);
  const preferred = bullets[0]?.marker;
  return [
    ...headings,
    ...bullets.filter(({ marker }) => marker !== preferred).map(({ from, to }) => ({
      from, to, message: `List marker differs from the first bullet (${preferred}).`,
    })),
    ...trailing.map(({ from, to }) => ({ from, to, message: 'Trailing whitespace.' })),
  ].sort((left, right) => left.from - right.from);
}

function editLine(source: string, offset: number, edits: readonly Edit[]) {
  let result = '';
  let cursor = 0;
  for (const { from, to, insert } of edits) {
    result += source.slice(cursor, from - offset) + insert;
    cursor = to - offset;
  }
  return result + source.slice(cursor);
}

function createsThematicBreak(line: string, offset: number, edits: readonly Edit[]) {
  const tail = line.trimEnd();
  const marker = tail.at(-1);
  if (marker !== '-' && marker !== '*') return false;
  let start = tail.length;
  let count = 0;
  while (start > 0) {
    const character = tail[start - 1];
    if (character === marker) count++;
    else if (character !== ' ' && character !== '\t') break;
    start--;
  }
  return count >= 3 && edits.some(({ from, insert }) => insert === marker && from >= offset + start);
}

export function formatMarkdown(source: string, { bullet, trimTrailing }: MarkdownFormatOptions) {
  const { bullets, trailing } = inspect(source.replace(/\r\n?/g, '\n'));
  const edits: Edit[] = [];
  if (bullet) {
    for (const { from, to, marker } of bullets) if (marker !== bullet) edits.push({ from, to, insert: bullet });
  }
  if (trimTrailing) for (const range of trailing) edits.push({ ...range, insert: '' });
  const lines: MarkdownLineChange[] = [];
  if (!edits.length) return { markdown: source, lines };

  edits.sort((left, right) => left.from - right.from);
  // Keep the original line endings, including notes that mix CRLF and LF.
  const parts = source.split(/(\r\n|\r|\n)/);
  let offset = 0;
  let edit = 0;
  for (let part = 0; part < parts.length && edit < edits.length; part += 2) {
    const before = parts[part];
    const end = offset + before.length;
    const first = edit;
    while (edit < edits.length && edits[edit].from < end) edit++;
    if (first !== edit) {
      const changes = edits.slice(first, edit);
      let after = editLine(before, offset, changes);
      // Repeated dashes or asterisks can become a thematic break instead of nested lists.
      if (createsThematicBreak(after, offset, changes)) {
        after = editLine(before, offset, changes.filter(({ insert }) => !insert));
      }
      if (before !== after) {
        lines.push({ line: part / 2 + 1, before, after });
        parts[part] = after;
      }
    }
    offset = end + 1;
  }
  return { markdown: parts.join(''), lines };
}
