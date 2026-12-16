import { frontmatter } from './frontmatter';
import { markdownBlockTokens } from './markdown';
import { fenceLanguagePattern, type BulletMarker, type MarkdownFormatOptions } from './markdown-format-options';
import { markdownEditor, markdownWithPluginSyntax } from './markdown-syntax';
import { isPluginBlockRule, markdownSyntax } from './plugin-markdown';

export type { MarkdownFormatOptions } from './markdown-format-options';

export type MarkdownLineChange = { line: number } & (
  { before?: string; after?: string; finalNewline?: false } | { finalNewline: true }
);
export interface MarkdownIssue { from: number; to: number; message: string }

interface Range { from: number; to: number }
interface Edit extends Range { insert: string }
interface LayoutEdit extends MarkdownIssue { kind: 'add' | 'remove' | 'final-newline' }

const headingName = /^(?:ATX|Setext)Heading([1-6])$/u;

const protectedNodes = new Set([
  'FencedCode', 'CodeBlock', 'InlineCode', 'HTMLBlock', 'HTMLTag', 'CommentBlock', 'Comment',
  'ProcessingInstructionBlock', 'Link', 'Image', 'LinkReference', 'HardBreak', 'DisplayMath', 'ObsidianBlockComment',
  'PluginBlockFence', 'PluginBlockLiteral',
]);

function inspectLayout(source: string, start: number, hasHeader: boolean, options?: MarkdownFormatOptions) {
  const layout: LayoutEdit[] = [];
  const fenceEdits: Edit[] = [];
  const { spaceFrontmatter, spaceHeadings, spaceFences, collapseBlankLines, finalNewline, fenceLanguage } = options ?? {};
  const language = fenceLanguage && fenceLanguagePattern.test(fenceLanguage) ? fenceLanguage : '';
  if (spaceFrontmatter || spaceHeadings || spaceFences || collapseBlankLines || language) {
    let previous: { kind: string; end: number } | undefined = hasHeader ? { kind: 'frontmatter', end: start - 1 } : undefined;
    let cursor = start;
    // Use Reading view's block boundaries so blank lines inside extensions such as footnotes stay intact.
    for (const token of markdownBlockTokens(source.slice(start))) {
      if (!source.startsWith(token.raw, cursor)) break;
      const from = cursor;
      cursor += token.raw.length;
      if (token.type === 'space') continue;
      const fence = token.type === 'code' ? /^ {0,3}(?:`{3,}|~{3,})/u.exec(token.raw) : undefined;
      const kind = fence ? 'fence' : token.type;
      if (language && token.type === 'code' && fence && !token.lang) {
        const at = from + fence[0].length;
        fenceEdits.push({ from: at, to: at, insert: language });
      }
      if (previous) {
        const end = previous.end;
        const gap = source.slice(end, from);
        const firstBreak = gap.indexOf('\n');
        const lastBreak = gap.lastIndexOf('\n');
        const extraBlankLine = gap.indexOf('\n', firstBreak + 1);
        if (collapseBlankLines && firstBreak >= 0 && extraBlankLine >= 0 && extraBlankLine < lastBreak) {
          layout.push({ kind: 'remove', from: end + extraBlankLine + 1, to: end + lastBreak + 1,
            message: 'Extra blank lines between Markdown blocks.' });
        } else if (firstBreak >= 0 && firstBreak === lastBreak) {
          let message: string | undefined;
          if (spaceFrontmatter && previous.kind === 'frontmatter') message = 'Add a blank line after frontmatter.';
          else if (spaceHeadings && (kind === 'heading' || previous.kind === 'heading')) message = 'Add a blank line next to this heading.';
          else if (spaceFences && (kind === 'fence' || previous.kind === 'fence')) message = 'Add a blank line next to this fenced code block.';
          if (message) {
            const at = end + lastBreak + 1;
            layout.push({ kind: 'add', from: at, to: at, message });
          }
        }
      }
      previous = { kind, end: from + token.raw.replace(/[ \t\n]+$/u, '').length };
    }
  }
  if (finalNewline && !source.endsWith('\n') && source.trim()) {
    layout.push({ kind: 'final-newline', from: source.length, to: source.length, message: 'Add a newline at the end of the note.' });
  }
  return { layout, fenceEdits };
}

function inspect(source: string, options?: MarkdownFormatOptions) {
  const header = frontmatter(source);
  const start = header?.end ?? (source.startsWith('\uFEFF') ? 1 : 0);
  const headings: MarkdownIssue[] = [];
  const bullets: (Range & { marker: BulletMarker })[] = [];
  const protectedRanges: Range[] = [];
  let previousLevel = 0;
  const rules = markdownSyntax().filter(isPluginBlockRule);
  const language = rules.length ? markdownWithPluginSyntax(rules) : markdownEditor;
  const tree = language.language.parser.parse(source.slice(start));
  tree.iterate({ enter(node) {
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
    const heading = headingName.exec(node.name);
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
  return { headings, bullets, trailing, ...inspectLayout(source, start, !!header, options) };
}

export function lintMarkdown(source: string, options?: MarkdownFormatOptions): MarkdownIssue[] {
  const { headings, bullets, trailing, layout, fenceEdits } = inspect(source, options);
  const preferred = bullets[0]?.marker;
  return [
    ...headings,
    ...bullets.filter(({ marker }) => marker !== preferred).map(({ from, to }) => ({
      from, to, message: `List marker differs from the first bullet (${preferred}).`,
    })),
    ...trailing.map(({ from, to }) => ({ from, to, message: 'Trailing whitespace.' })),
    ...layout.map(({ from, to, message }) => ({ from, to, message })),
    ...fenceEdits.map(({ from, insert }) => ({ from, to: from, message: `Add the default code fence language (${insert}).` })),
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

export function formatMarkdown(source: string, options: MarkdownFormatOptions) {
  const { bullet, trimTrailing } = options;
  const { bullets, trailing, layout, fenceEdits } = inspect(source.replace(/\r\n?/g, '\n'), options);
  const edits = fenceEdits;
  if (bullet) {
    for (const { from, to, marker } of bullets) if (marker !== bullet) edits.push({ from, to, insert: bullet });
  }
  if (trimTrailing) for (const range of trailing) edits.push({ ...range, insert: '' });
  const lines: MarkdownLineChange[] = [];
  if (!edits.length && !layout.length) return { markdown: source, lines };

  edits.sort((left, right) => left.from - right.from);
  // Keep the original line endings, including notes that mix CRLF and LF.
  const parts = source.split(/(\r\n|\r|\n)/);
  let offset = 0;
  let edit = 0;
  let layoutIndex = 0;
  for (let part = 0; part < parts.length; part += 2) {
    const before = parts[part];
    const line = part / 2 + 1;
    const end = offset + before.length;
    const first = edit;
    while (edit < edits.length && edits[edit].from <= end) edit++;
    const spacing = layout[layoutIndex];
    if (spacing?.kind === 'remove' && spacing.from <= offset) {
      lines.push({ line, before });
      parts[part] = parts[part + 1] = '';
      if (end + 1 === spacing.to) layoutIndex++;
    } else {
      const addBlank = spacing?.kind === 'add' && spacing.from === offset;
      if (addBlank) {
        lines.push({ line, after: '' });
        layoutIndex++;
      }
      const changes = edits.slice(first, edit);
      let after = changes.length ? editLine(before, offset, changes) : before;
      // Repeated dashes or asterisks can become a thematic break instead of nested lists.
      if (changes.length && createsThematicBreak(after, offset, changes)) {
        after = editLine(before, offset, changes.filter(({ insert }) => !insert));
      }
      if (before !== after) lines.push({ line, before, after });
      parts[part] = addBlank ? parts[part - 1] + after : after;
    }
    offset = end + 1;
  }
  if (layout.at(-1)?.kind === 'final-newline') {
    lines.push({ line: (parts.length + 1) / 2, finalNewline: true });
    parts.push(parts.at(-2) || '\n');
  }
  return { markdown: parts.join(''), lines };
}
