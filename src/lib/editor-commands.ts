import type { EditorState, TransactionSpec } from '@codemirror/state';
import { syntaxTree } from '@codemirror/language';
import type { Parser, SyntaxNode } from '@lezer/common';
import type { PaletteEntry } from './commands';
import { listDirective, listItemOnLine, orderedListBreak, orderedListStyle } from './list-subtree';
import { isOrderedListDirective, orderedListDirective, outlinePattern, type OrderedListMarker } from './ordered-list-style';
import { insertTable } from './markdown-tables';
import { pageBreakMarker } from './markdown';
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

const markdownLinkDestinationPrefix = '](https://';

export const inlineFootnoteAction: MarkdownAction = {
  id: 'insert-inline-footnote', title: 'Inline footnote', detail: 'Formatting',
  keywords: 'add citation endnote reference', prefix: '^[', suffix: ']',
};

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
  { id: 'insert-link', title: 'Markdown link', detail: 'Link', keywords: 'url external web hyperlink', prefix: '[', placeholder: 'Link text', suffix: `${markdownLinkDestinationPrefix})` },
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
  { id: 'insert-page-break', title: 'Page break', detail: 'Block', keywords: 'print pdf new page', prefix: pageBreakMarker, standalone: true, block: true },
  { id: 'insert-bold', title: 'Bold', detail: 'Formatting', keywords: 'strong emphasis', prefix: '**', placeholder: 'Bold text', suffix: '**' },
  { id: 'insert-italic', title: 'Italic', detail: 'Formatting', keywords: 'emphasis', prefix: '*', placeholder: 'Italic text', suffix: '*' },
  { id: 'insert-strikethrough', title: 'Strikethrough', detail: 'Formatting', keywords: 'strike crossed out', prefix: '~~', placeholder: 'Struck text', suffix: '~~' },
  { id: 'insert-highlight', title: 'Highlight', detail: 'Formatting', keywords: 'mark emphasized', prefix: '==', placeholder: 'Highlighted text', suffix: '==' },
  { id: 'insert-markdown-comment', title: 'Markdown comment', detail: 'Formatting', keywords: 'hidden obsidian comment', prefix: '%%', placeholder: 'Comment', suffix: '%%' },
  inlineFootnoteAction,
  { id: 'insert-inline-code', title: 'Inline code', detail: 'Formatting', keywords: 'monospace backtick', prefix: '`', placeholder: 'code', suffix: '`' },
];

export function insertMarkdownAction(state: EditorState, action: MarkdownAction, parser: Parser, slash?: SlashQuery): TransactionSpec | undefined {
  if (state.readOnly || state.selection.ranges.length !== 1 || (slash && !matchesSlashQuery(state, slash))) return;
  let { from, to } = slash ?? state.selection.main;
  if (!slash && from !== to && (action.id === 'insert-link' || action.id === 'insert-wiki-link')) {
    const trimmed = trimmedMarkdownSelection(state);
    if (!trimmed.text || state.doc.lineAt(trimmed.from).number !== state.doc.lineAt(trimmed.to).number) return;
    ({ from, to } = trimmed);
  }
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
  const item = action.prefix + body + (action.suffix ?? '') + after;
  const separator = action.id === 'insert-numbered-list'
    ? orderedListBreak(state, parser, state.doc.replace(from, to, state.toText(before + item)), from + before.length) : '';
  const insert = before + separator + item;
  const anchor = from + before.length + separator.length + action.prefix.length;
  const bodyEnd = anchor + body.length;
  const cursor = action.id === 'insert-link' ? bodyEnd + markdownLinkDestinationPrefix.length : bodyEnd;
  return {
    changes: { from, to, insert },
    selection: selected ? { anchor: cursor } : { anchor, head: bodyEnd },
    scrollIntoView: true,
  };
}

export function textStyleSelection(state: EditorState): {
  from: number; to: number; body: string; labelFrom: number; labelTo: number; attributes?: TextAttributes;
} | undefined {
  if (state.readOnly || state.selection.ranges.length !== 1) return;
  const selected = state.selection.main;
  if (state.doc.lineAt(selected.from).number !== state.doc.lineAt(selected.to).number) return;
  const text = state.sliceDoc(selected.from, selected.to);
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

const inlineStyles: Record<string, string> = {
  '**': 'StrongEmphasis', '*': 'Emphasis', '~~': 'Strikethrough', '==': 'ObsidianHighlight', '`': 'InlineCode',
};

function matchesInlineStyle(state: EditorState, node: SyntaxNode, marker: string) {
  if (marker !== '%%') return node.name === inlineStyles[marker];
  return node.name === 'ObsidianInlineComment' || (node.name === 'ObsidianBlockComment' &&
    node.to - node.from >= 4 && state.doc.sliceString(node.to - 2, node.to) === '%%');
}

export function trimmedMarkdownSelection(state: EditorState) {
  const { from, to } = state.selection.main;
  const selected = state.doc.sliceString(from, to);
  const text = selected.trim();
  const start = to - selected.trimStart().length;
  return { from: start, to: start + text.length, text };
}

export function inlineStyleRange(state: EditorState, marker: string, selection = trimmedMarkdownSelection(state)) {
  const { from: start, to: end, text } = selection;
  if (!text && !state.selection.main.empty) return;
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(start, 1);
  while (node && (node.to < end || !matchesInlineStyle(state, node, marker))) node = node.parent;
  if (!node) return;
  const first = node.firstChild;
  const last = node.lastChild;
  let bodyFrom = first && first.name.endsWith('Mark') ? first.to : node.from + marker.length;
  let bodyTo = last && last.name.endsWith('Mark') ? last.from : node.to - marker.length;
  if (node.name === 'InlineCode' && /^ [\s\S]*\S[\s\S]* $/u.test(state.sliceDoc(bodyFrom, bodyTo))) {
    bodyFrom++;
    bodyTo--;
  }
  return { from: node.from, to: node.to, bodyFrom, bodyTo };
}

export function inlineDelimiter(marker: string, text: string) {
  if (marker !== '`') return marker;
  const length = [...text.matchAll(/`+/g)].reduce((max, [run]) => Math.max(max, run.length + 1), 1);
  return '`'.repeat(length);
}

function selectedLineNumbers(state: EditorState) {
  const { from, to, empty } = state.selection.main;
  return { start: state.doc.lineAt(from).number, end: state.doc.lineAt(empty ? to : to - 1).number };
}

function selectedHeading(state: EditorState, number: number) {
  const line = state.doc.line(number);
  const position = line.to - line.text.trimStart().length;
  let node: SyntaxNode | null = syntaxTree(state).resolveInner(position, 1);
  while (node && !/^(?:ATX|Setext)Heading[1-6]$/u.test(node.name)) node = node.parent;
  if (!node) return;
  return { node, level: Number(node.name.at(-1)) };
}

export function headingStyle(state: EditorState) {
  const { start, end } = selectedLineNumbers(state);
  let level: number | undefined;
  for (let line = start; line <= end; line++) {
    if (!state.doc.line(line).text.trim()) continue;
    const current = selectedHeading(state, line)?.level ?? 0;
    if (level !== undefined && current !== level) return;
    level = current;
  }
  return level ?? 0;
}

export function changeHeadingStyle(state: EditorState, style: number, relative = false): TransactionSpec | undefined {
  if (state.readOnly || state.selection.ranges.length !== 1) return;
  const { start, end } = selectedLineNumbers(state);
  const changes = [];
  for (let number = start; number <= end; number++) {
    const line = state.doc.line(number);
    const heading = selectedHeading(state, number);
    const level = relative ? (heading ? heading.level + style : -1) : style;
    if (level < 0 || level > 6 || level === heading?.level || (relative && level === 0)) continue;
    const prefix = level ? '#'.repeat(level) + ' ' : '';
    if (heading?.node.name.startsWith('Setext')) {
      const { node } = heading;
      const underline = state.doc.lineAt(node.to);
      number = underline.number;
      const first = state.doc.lineAt(node.from);
      if (level > 0 && level < 3 && first.number < underline.number - 1) {
        const mark = node.getChild('HeaderMark');
        if (mark) changes.push({ from: mark.from, to: mark.to, insert: (level === 1 ? '=' : '-').repeat(mark.to - mark.from) });
      } else if (level && first.number < underline.number - 1) {
        const content = state.sliceDoc(node.from, underline.from - 1).replace(/\n[ \t]*/gu, ' ');
        changes.push({ from: node.from, to: node.to, insert: prefix + content });
      } else {
        if (prefix) changes.push({ from: node.from, insert: prefix });
        changes.push({ from: underline.from - 1, to: node.to });
      }
    } else if (heading) {
      const marks = heading.node.getChildren('HeaderMark');
      const opening = marks[0];
      if (!opening) continue;
      const content = opening.to + state.sliceDoc(opening.to, line.to).match(/^[ \t]*/u)![0].length;
      changes.push({ from: opening.from, to: content, insert: prefix });
      if (!level && marks.length > 1) {
        const closing = marks[1];
        changes.push({ from: Math.max(content, opening.from + state.sliceDoc(opening.from, closing.from).trimEnd().length), to: line.to });
      }
    } else if (level && (start === end || line.text.trim())) {
      const from = line.to - line.text.trimStart().length;
      let node: SyntaxNode | null = syntaxTree(state).resolveInner(from, 1);
      if (node.name !== 'Document') {
        while (node && node.name !== 'Paragraph') node = node.parent;
      }
      if (node) changes.push({ from, insert: prefix });
    }
  }
  if (changes.length) {
    const edits = state.changes(changes);
    return { changes: edits, selection: state.selection.map(edits, 1), scrollIntoView: true };
  }
}

export function insertCommandTable(state: EditorState, columns: number, slash?: SlashQuery, height = 3): TransactionSpec | undefined {
  if (!slash) return insertTable(state, columns, height);
  if (!matchesSlashQuery(state, slash)) return;
  const removed = state.update({ changes: { from: slash.from, to: slash.to }, selection: { anchor: slash.from } });
  const change = insertTable(removed.state, columns, height);
  if (!change) return;
  const inserted = removed.state.update(change);
  return { changes: removed.changes.compose(inserted.changes), selection: inserted.newSelection, scrollIntoView: true };
}

export function blockStyleActive(state: EditorState, id: string) {
  const { start, end } = selectedLineNumbers(state);
  let active = false;
  for (let number = start; number <= end; number++) {
    const line = state.doc.line(number);
    if (!line.text.trim()) continue;
    const text = line.text.trimStart();
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(line.to - text.length, 1);
    const name = id === 'insert-quote' ? 'Blockquote' : 'ListItem';
    while (node && node.name !== name) node = node.parent;
    if (!node || node.from !== line.to - text.length) return false;
    if (name === 'ListItem') {
      const style = node.parent?.name === 'OrderedList' ? 'insert-numbered-list'
        : /^[-+*][ \t]+\[[ xX]\](?:[ \t]|$)/u.test(text) ? 'insert-task' : 'insert-bulleted-list';
      if (id !== style) return false;
    }
    active = true;
  }
  return active;
}

// A marker belongs to the list, not to each item. Keep its start, nesting and continuations intact.
function selectedOrderedLists(state: EditorState) {
  const { start, end } = selectedLineNumbers(state);
  const lists = new Map<number, SyntaxNode>();
  for (let n = start; n <= end; n++) {
    const line = state.doc.line(n);
    if (!line.text.trim() || isOrderedListDirective(line.text)) continue;
    let node: SyntaxNode | null = syntaxTree(state).resolveInner(line.from + line.text.length - line.text.trimStart().length, 1);
    while (node && node.name !== 'OrderedList') node = node.parent;
    if (!node) return;
    lists.set(node.from, node);
  }
  if (lists.size) return [...lists.values()].map((list) => {
    let depth = 0;
    for (let parent = list.parent; parent; parent = parent.parent) {
      if (parent.name === 'OrderedList' && lists.has(parent.from)) depth++;
    }
    return { list, outline: outlinePattern[depth % outlinePattern.length] };
  });
}

export function orderedStyleActive(state: EditorState, marker: OrderedListMarker, pattern?: readonly OrderedListMarker[]) {
  return selectedOrderedLists(state)?.every(({ list, outline }) =>
    orderedListStyle(state.doc, list, pattern).style === (marker === 'I' ? outline : marker)) ?? false;
}

export function formatMarkdownLines(state: EditorState, action: MarkdownAction, parser: Parser,
  marker: OrderedListMarker = '1', pattern?: readonly OrderedListMarker[]): TransactionSpec | undefined {
  if (state.readOnly || state.selection.ranges.length !== 1) return;
  const { start, end } = selectedLineNumbers(state);
  const changes = [];
  const numbered = action.id === 'insert-numbered-list';
  const lists = numbered && selectedOrderedLists(state);
  if (lists && (!orderedStyleActive(state, marker, pattern) || !blockStyleActive(state, action.id) || lists.length > 1)) {
    for (const { list, outline } of lists) {
      const line = state.doc.lineAt(list.from);
      const indent = line.text.slice(0, list.from - line.from);
      if (indent.trim()) continue;
      const previous = listDirective(state.doc, list)?.line;
      changes.push({ from: previous?.from ?? line.from, to: line.from, insert: indent + orderedListDirective(marker === 'I' ? outline : marker) + '\n' });
    }
    const edits = state.changes(changes);
    return { changes: edits, selection: state.selection.map(edits, 1), scrollIntoView: true };
  }
  const remove = blockStyleActive(state, action.id);
  let ordinal = 1;
  for (let number = start; number <= end; number++) {
    const line = state.doc.line(number);
    if (action.detail === 'List' && isOrderedListDirective(line.text)) continue;
    if (start !== end && !line.text.trim() && action.id !== 'insert-quote') continue;
    const indent = /^[ \t]*/.exec(line.text)![0].length;
    const text = line.text.slice(indent);
    const prefix = remove ? '' : action.id === 'insert-numbered-list' ? `${ordinal++}. ` : action.prefix;
    const existing = action.detail === 'Heading' ? /^#{1,6}(?:[ \t]+|$)/.exec(text)?.[0]
      : action.detail === 'List' ? /^(?:[-+*]|\d{1,9}[.)])(?:[ \t]+(?:\[[ xX]\](?:[ \t]+|$))?|$)/.exec(text)?.[0]
      : /^>[ \t]?/.exec(text)?.[0];
    if (prefix === existing || (!remove && action.id === 'insert-task' && existing && /\[[ xX]\]/.test(existing))) continue;
    const from = line.from + indent;
    if (action.detail === 'List' && existing && /^\d/.test(existing)) {
      const list = listItemOnLine(state, line.from)?.parent;
      const previous = list?.from === from && listDirective(state.doc, list)?.line;
      if (previous) changes.push({ from: previous.from, to: line.from, insert: '' });
    }
    changes.push({ from, to: from + (existing?.length ?? 0), insert: prefix });
  }
  if (!changes.length) return;
  if (!remove && action.id === 'insert-numbered-list') {
    const first = changes[0];
    const doc = state.doc.replace(first.from, first.to, state.toText(first.insert));
    const indent = state.doc.sliceString(state.doc.lineAt(first.from).from, first.from);
    first.insert = (marker !== '1' || pattern?.[0] && pattern[0] !== '1'
      ? orderedListDirective(marker) + '\n' + indent : orderedListBreak(state, parser, doc, first.from)) + first.insert;
  }
  const edits = state.changes(changes);
  const { main } = state.selection;
  const selection = action.detail === 'List' && !remove && main.empty
    ? { anchor: edits.mapPos(Math.max(main.head, changes[0].from), 1) } : undefined;
  return { changes: edits, selection, scrollIntoView: true };
}
