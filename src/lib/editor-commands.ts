import type { EditorState, TransactionSpec } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { PaletteEntry } from './commands';
import { insertTable } from './markdown-tables';
import { matchesSlashQuery } from './slash-menu';
import type { SlashQuery } from './slash-menu';
import { textAttributeLabelEnd, textAttributeSuffixAt } from './markdown-text-attributes';
import type { TextAttributes } from './markdown-text-attributes';

export interface MarkdownAction extends Pick<PaletteEntry, 'id' | 'title' | 'keywords'> {
  detail: 'Heading' | 'Callout' | 'List' | 'Link' | 'Block' | 'Formatting';
  prefix: string;
  placeholder?: string;
  suffix?: string;
  continuation?: string;
  block?: boolean;
  standalone?: boolean;
}

const headings = Array.from({ length: 6 }, (_, index): MarkdownAction => {
  const level = index + 1;
  return { id: `insert-heading-${level}`, title: `Heading ${level}`, detail: 'Heading',
    keywords: `h${level} header title`, prefix: '#'.repeat(level) + ' ', block: true };
});

const callouts = ['Note', 'Tip', 'Info', 'Important', 'Warning', 'Caution', 'Success', 'Question', 'Example', 'Bug', 'Todo', 'Danger']
  .map((type): MarkdownAction => ({
    id: `insert-callout-${type.toLowerCase()}`, title: `${type} callout`, detail: 'Callout',
    keywords: 'admonition blockquote', prefix: `> [!${type.toUpperCase()}]\n> `, placeholder: 'Callout text', continuation: '> ', block: true,
  }));

export const markdownActions: readonly MarkdownAction[] = [
  ...headings.slice(0, 2),
  { id: 'insert-task', title: 'Task', detail: 'List', keywords: 'checkbox todo check task list', prefix: '- [ ] ', continuation: '- [ ] ', block: true },
  { id: 'insert-wiki-link', title: 'Wiki link', detail: 'Link', keywords: 'internal note backlink wikilink', prefix: '[[', placeholder: 'Note name', suffix: ']]' },
  ...callouts.slice(0, 1),
  ...headings.slice(2),
  ...callouts.slice(1),
  { id: 'insert-completed-task', title: 'Completed task', detail: 'List', keywords: 'checked checkbox done', prefix: '- [x] ', continuation: '- [x] ', block: true },
  { id: 'insert-checklist', title: 'Checklist', detail: 'List', keywords: 'task list todo checkboxes', prefix: '- [ ] ', suffix: '\n- [ ] \n- [ ] ', continuation: '- [ ] ', block: true },
  { id: 'insert-bulleted-list', title: 'Bulleted list', detail: 'List', keywords: 'unordered item bullet', prefix: '- ', continuation: '- ', block: true },
  { id: 'insert-numbered-list', title: 'Numbered list', detail: 'List', keywords: 'ordered item numbered steps', prefix: '1. ', continuation: '1. ', block: true },
  { id: 'insert-quote', title: 'Blockquote', detail: 'Block', keywords: 'quotation quote', prefix: '> ', continuation: '> ', block: true },
  { id: 'insert-link', title: 'Markdown link', detail: 'Link', keywords: 'url external web hyperlink', prefix: '[', placeholder: 'Link text', suffix: '](https://)' },
  { id: 'insert-alias-link', title: 'Wiki link with alias', detail: 'Link', keywords: 'internal note label display text', prefix: '[[', placeholder: 'Note name', suffix: '|Label]]' },
  { id: 'insert-heading-link', title: 'Link to heading', detail: 'Link', keywords: 'wiki section anchor internal', prefix: '[[', placeholder: 'Note name', suffix: '#Heading]]' },
  { id: 'insert-block-link', title: 'Link to block', detail: 'Link', keywords: 'wiki block id anchor reference', prefix: '[[', placeholder: 'Note name', suffix: '#^block-id]]' },
  { id: 'insert-note-embed', title: 'Embed note', detail: 'Link', keywords: 'wiki embed section block transclude', prefix: '![[', placeholder: 'Note name', suffix: ']]' },
  { id: 'insert-image-link', title: 'Image link', detail: 'Link', keywords: 'photo picture attachment', prefix: '![', placeholder: 'Image description', suffix: '](image.png)' },
  { id: 'insert-image-embed', title: 'Embed project image', detail: 'Link', keywords: 'wiki photo picture attachment', prefix: '![[', placeholder: 'image.png', suffix: ']]' },
  { id: 'insert-code-block', title: 'Code block', detail: 'Block', keywords: 'fence snippet preformatted', prefix: '```\n', suffix: '\n```', block: true },
  { id: 'insert-mermaid-block', title: 'Insert Mermaid block', detail: 'Block', keywords: 'diagram flowchart fence', prefix: '```mermaid\n', suffix: '\n```', block: true },
  { id: 'insert-math-block', title: 'Insert math block', detail: 'Block', keywords: 'equation display latex tex', prefix: '$$\n', suffix: '\n$$', block: true },
  { id: 'insert-divider', title: 'Horizontal divider', detail: 'Block', keywords: 'line horizontal rule separator', prefix: '---', standalone: true, block: true },
  { id: 'insert-bold', title: 'Bold', detail: 'Formatting', keywords: 'strong emphasis', prefix: '**', placeholder: 'Bold text', suffix: '**' },
  { id: 'insert-italic', title: 'Italic', detail: 'Formatting', keywords: 'emphasis', prefix: '*', placeholder: 'Italic text', suffix: '*' },
  { id: 'insert-strikethrough', title: 'Strikethrough', detail: 'Formatting', keywords: 'strike crossed out', prefix: '~~', placeholder: 'Struck text', suffix: '~~' },
  { id: 'insert-highlight', title: 'Highlight', detail: 'Formatting', keywords: 'mark emphasized', prefix: '==', placeholder: 'Highlighted text', suffix: '==' },
  { id: 'insert-markdown-comment', title: 'Markdown comment', detail: 'Formatting', keywords: 'hidden obsidian comment', prefix: '%%', placeholder: 'Comment', suffix: '%%' },
  { id: 'insert-inline-footnote', title: 'Inline footnote', detail: 'Formatting', keywords: 'reference citation endnote', prefix: '^[', placeholder: 'Footnote text', suffix: ']' },
  { id: 'insert-inline-code', title: 'Inline code', detail: 'Formatting', keywords: 'monospace backtick', prefix: '`', placeholder: 'code', suffix: '`' },
];

export function insertMarkdownAction(state: EditorState, action: MarkdownAction, slash?: SlashQuery): TransactionSpec | undefined {
  if (state.readOnly || state.selection.ranges.length !== 1 || (slash && !matchesSlashQuery(state, slash))) return;
  let { from, to } = slash ?? state.selection.main;
  const selected = slash || action.standalone ? '' : state.sliceDoc(from, to);
  if (action.block && !slash && !selected) {
    const line = state.doc.lineAt(to);
    from = line.text.trim() ? line.to : line.from;
    to = line.to;
  }
  const start = state.doc.lineAt(from);
  const end = state.doc.lineAt(to);
  const before = !action.block ? '' : from > start.from ? '\n\n'
    : start.number > 1 && state.doc.line(start.number - 1).text.trim() ? '\n' : '';
  const after = !action.block ? '' : to < end.to ? '\n\n'
    : end.number < state.doc.lines && state.doc.line(end.number + 1).text.trim() ? '\n' : '';
  const content = selected || action.placeholder || '';
  const body = action.continuation ? content.replace(/\n/g, `\n${action.continuation}`) : content;
  const insert = before + action.prefix + body + (action.suffix ?? '') + after;
  const anchor = from + before.length + action.prefix.length;
  return {
    changes: { from, to, insert },
    selection: selected ? { anchor: anchor + body.length } : { anchor, head: anchor + body.length },
    scrollIntoView: true,
  };
}

export function textStyleSelection(state: EditorState): {
  from: number; to: number; body: string; labelFrom: number; labelTo: number; attributes?: TextAttributes;
} | undefined {
  if (state.readOnly || state.selection.ranges.length !== 1) return;
  const selected = state.selection.main;
  const text = state.sliceDoc(selected.from, selected.to);
  if (text.includes('\n')) return;
  const from = selected.from + text.length - text.trimStart().length;
  const to = Math.max(from, selected.from + text.trimEnd().length);
  const node = syntaxTree(state).resolveInner(from, 1);
  for (let current: typeof node | null = node; current && current.to >= to; current = current.parent) {
    if (current.name !== 'TextAttributes' && current.name !== 'Link') continue;
    if (current.name === 'Link' && current.parent?.name === 'TextAttributes') continue;
    const suffix = current.getChild('TextAttributeSuffix');
    const label = current.getChild('TextAttributeLabel');
    const link = !suffix ? current : current.getChild('Link');
    const marks = link?.getChildren('LinkMark');
    const labelFrom = label?.from ?? marks?.[0]?.to;
    const labelTo = label?.to ?? marks?.[1]?.from;
    const end = suffix?.from ?? current.to;
    if (labelFrom === undefined || labelTo === undefined || (!label && (marks?.length ?? 0) < 4)) continue;
    const whole = from === current.from && (to === current.to || to === end);
    if (!whole && (from !== labelFrom || to !== labelTo) && !(selected.empty && suffix)) continue;
    const attributes = suffix ? textAttributeSuffixAt(state.sliceDoc(suffix.from, suffix.to), 0)?.attributes : undefined;
    return { from: current.from, to: current.to, body: state.sliceDoc(current.from, end),
      labelFrom: labelFrom - current.from, labelTo: labelTo - current.from, attributes };
  }
  const body = (state.sliceDoc(from, to) || 'Text').replace(/^\^(?=\S+$)/u, '\\^');
  if (textAttributeLabelEnd(`[${body}]`) !== body.length + 1) return;
  return { from, to, body: `[${body}]`, labelFrom: 1, labelTo: body.length + 1 };
}

export function insertCommandTable(state: EditorState, columns: number, slash?: SlashQuery): TransactionSpec | undefined {
  if (!slash) return insertTable(state, columns);
  if (!matchesSlashQuery(state, slash)) return;
  const removed = state.update({ changes: { from: slash.from, to: slash.to }, selection: { anchor: slash.from } });
  const change = insertTable(removed.state, columns);
  if (!change) return;
  const inserted = removed.state.update(change);
  return { changes: removed.changes.compose(inserted.changes), selection: inserted.newSelection, scrollIntoView: true };
}

export function formatMarkdownLines(state: EditorState, action: MarkdownAction): TransactionSpec | undefined {
  if (state.readOnly || state.selection.ranges.length !== 1) return;
  const range = state.selection.main;
  const end = state.doc.lineAt(range.empty ? range.to : range.to - 1).number;
  const start = state.doc.lineAt(range.from).number;
  const changes = [];
  let ordinal = 1;
  for (let number = start; number <= end; number++) {
    const line = state.doc.line(number);
    if (start !== end && !line.text.trim() && action.id !== 'insert-quote') continue;
    const indent = /^[ \t]*/.exec(line.text)![0].length;
    const text = line.text.slice(indent);
    const prefix = action.id === 'insert-numbered-list' ? `${ordinal++}. ` : action.prefix;
    const existing = action.detail === 'Heading' ? /^#{1,6}(?:[ \t]+|$)/.exec(text)?.[0]
      : action.detail === 'List' ? /^(?:[-+*]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?/.exec(text)?.[0]
      : /^>[ \t]?/.exec(text)?.[0];
    if (prefix === existing || (action.id === 'insert-task' && existing && /\[[ xX]\]/.test(existing))) continue;
    const from = line.from + indent;
    changes.push({ from, to: from + (existing?.length ?? 0), insert: prefix });
  }
  if (changes.length) return { changes, scrollIntoView: true };
}
