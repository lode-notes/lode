import { syntaxTree } from '@codemirror/language';
import { ChangeSet, countColumn, findColumn } from '@codemirror/state';
import type { EditorState, Text, TransactionSpec } from '@codemirror/state';
import type { Parser, SyntaxNode } from '@lezer/common';
import { frontmatter } from './frontmatter';

export const listSubtreeActions = [
  ['up', 'Move list subtree up'], ['down', 'Move list subtree down'],
  ['indent', 'Indent list subtree'], ['outdent', 'Outdent list subtree'],
] as const;
export type ListSubtreeAction = typeof listSubtreeActions[number][0];

function listItem(node: SyntaxNode | null) {
  while (node && node.name !== 'ListItem') node = node.parent;
  return node;
}

const leadingSpace = (line: string) => /^[ \t]*/.exec(line)![0];
const column = (text: string) => countColumn(text, 4);
const listTypes = ['BulletList', 'OrderedList'];
const frontmatterEnds = new WeakMap<Text, number>();

function itemSpan(doc: Text, item: SyntaxNode, offset = 0) {
  const first = doc.lineAt(offset + item.from);
  return { from: first.from, to: doc.lineAt(offset + item.to).to,
    prefix: first.text.slice(0, offset + (item.getChild('ListMark')?.from ?? item.from) - first.from), first };
}

function bodyStart(state: EditorState) {
  if (!/^\uFEFF?---[ \t]*$/.test(state.doc.line(1).text)) return 0;
  const cached = frontmatterEnds.get(state.doc);
  if (cached !== undefined) return cached;
  const end = frontmatter(state.doc.toString())?.end ?? 0;
  frontmatterEnds.set(state.doc, end);
  return end;
}

export function listItemOnLine(state: EditorState, lineFrom: number) {
  const line = state.doc.lineAt(lineFrom);
  const marker = line.from + leadingSpace(line.text).length;
  const item = listItem(syntaxTree(state).resolveInner(marker, 1));
  if (item?.getChild('ListMark')?.from === marker && marker >= bodyStart(state)) return item;
}

function indentAfterMarker(line: string, end: number) {
  const markerColumn = column(line.slice(0, end));
  const contentColumn = column(line.slice(0, end + leadingSpace(line.slice(end)).length));
  // Markdown treats more than four spaces after a marker as indented code.
  return contentColumn > markerColumn && contentColumn <= markerColumn + 4 ? contentColumn : markerColumn + 1;
}

function markerAfter(doc: Text, item: SyntaxNode, offset: number) {
  let first = item;
  let count = 1;
  for (let previous = item.prevSibling; previous; previous = previous.prevSibling) {
    if (previous.name !== 'ListItem') continue;
    first = previous;
    count++;
  }
  const mark = first.getChild('ListMark')!;
  const number = Number(doc.sliceString(offset + mark.from, offset + mark.to - 1));
  return String(Math.min(number + count, 999999999)) + doc.sliceString(offset + mark.to - 1, offset + mark.to);
}

function markerText(doc: Text, item: SyntaxNode, offset: number) {
  const mark = item.getChild('ListMark')!;
  return doc.sliceString(offset + mark.from, offset + mark.to);
}

function listMarkupChanges(doc: Text, item: SyntaxNode, offset: number, marker: string, delta: number) {
  const { from, to, prefix, first } = itemSpan(doc, item, offset);
  const oldEnd = offset + item.getChild('ListMark')!.to - first.from;
  const oldContent = indentAfterMarker(first.text, oldEnd);
  const newPrefix = (delta ? ' '.repeat(Math.max(0, column(prefix) + delta)) : prefix) + marker;
  const newContent = indentAfterMarker(newPrefix + first.text.slice(oldEnd), newPrefix.length);
  const changes = [{ from, to: from + oldEnd, insert: newPrefix }];
  const last = doc.lineAt(to).number;
  for (let number = first.number + 1; number <= last; number++) {
    const line = doc.line(number);
    if (!line.text.trim()) continue;
    const indent = leadingSpace(line.text);
    const width = column(indent);
    // Continuation text and children follow the content column as the number changes width.
    const shift = item.parent?.name === 'OrderedList' && width >= oldContent ? newContent - oldContent : delta;
    if (shift) changes.push({ from: line.from, to: line.from + indent.length, insert: ' '.repeat(Math.max(0, width + shift)) });
  }
  return changes;
}

function listPrefix(doc: Text, item: SyntaxNode) {
  const line = doc.lineAt(item.from);
  const mark = item.getChild('ListMark')!;
  const end = mark.to - line.from;
  const indent = indentAfterMarker(line.text, end);
  const task = item.getChild('Task')?.getChild('TaskMarker');
  const emptyTask = /^[ \t]+\[[ xX]\][ \t]*$/.test(line.text.slice(end));
  const text = emptyTask ? line.to : task?.to ?? mark.to;
  return { line, mark, indent, task: !!task || emptyTask, content: text + leadingSpace(line.text.slice(text - line.from)).length };
}

function reordered(doc: Text, item: SyntaxNode, sibling: SyntaxNode, anchor: number, head: number, offset = 0): TransactionSpec {
  const { from, to } = itemSpan(doc, item, offset);
  const other = itemSpan(doc, sibling, offset);
  const first = item.parent?.name === 'OrderedList' ? item.parent.getChild('ListItem') : null;
  const incoming = first?.from === sibling.from && sibling.from < item.from ? item
    : first?.from === item.from && sibling.from > item.from ? item.nextSibling : null;
  let edits = ChangeSet.empty(doc.length);
  if (first && incoming) {
    const firstMarker = markerText(doc, first, offset);
    const incomingMarker = markerText(doc, incoming, offset);
    if (firstMarker !== incomingMarker) {
      edits = ChangeSet.of([
        ...listMarkupChanges(doc, first, offset, incomingMarker, 0),
        ...listMarkupChanges(doc, incoming, offset, firstMarker, 0),
      ], doc.length);
    }
  }
  const marked = edits.apply(doc);
  const slice = (from: number, to: number) => marked.sliceString(edits.mapPos(from), edits.mapPos(to));
  const text = slice(from, to);
  let start = from, end = to, insert: string, shift: number;
  if (sibling.from < item.from) {
    const previous = itemSpan(doc, item.prevSibling!, offset);
    start = other.from;
    insert = text + slice(previous.to, from) + slice(start, previous.to);
    shift = start - from;
  } else {
    const next = itemSpan(doc, item.nextSibling!, offset);
    end = other.to;
    const before = slice(next.from, end) + slice(to, next.from);
    insert = before + text;
    shift = before.length;
  }
  const position = (at: number) => from + shift + edits.mapPos(at, 1) - edits.mapPos(from);
  return { changes: { from: start, to: end, insert },
    selection: { anchor: position(anchor), head: position(head) }, scrollIntoView: true };
}

function childList(item: SyntaxNode) {
  for (let child = item.firstChild; child; child = child.nextSibling) {
    if (listTypes.includes(child.name)) return child;
  }
}

export function listSubtreeDrop(state: EditorState, sourceFrom: number, targetFrom: number, after: boolean) {
  if (state.readOnly || sourceFrom === targetFrom) return;
  const item = listItemOnLine(state, sourceFrom);
  const target = listItemOnLine(state, targetFrom);
  if (!item || !target || target.parent?.from !== item.parent?.from || target.parent?.to !== item.parent?.to) return;
  const sibling = target.from < item.from ? (after ? target.nextSibling : target)
    : (after ? target : target.prevSibling);
  if (sibling?.name !== 'ListItem' || sibling.from === item.from) return;
  return () => {
    const { content } = listPrefix(state.doc, item);
    return reordered(state.doc, item, sibling, content, content);
  };
}

export function listNewline(state: EditorState, parser: Parser, continuation = false): TransactionSpec | undefined {
  if (state.readOnly || state.selection.ranges.length !== 1) return;
  const { doc, selection: { main } } = state;
  const item = listItemOnLine(state, doc.lineAt(main.from).from);
  if (!item) return;
  const { content, line, indent } = listPrefix(doc, item);
  if (main.from < content || main.to > line.to) return;

  if (continuation) {
    const insert = '\n' + ' '.repeat(indent);
    return { changes: { from: main.from, to: main.to, insert }, selection: { anchor: main.from + insert.length }, scrollIntoView: true };
  }
  if (!main.empty || main.head !== line.to) return;

  const child = childList(item)?.getChild('ListItem');
  if (child) {
    const next = listPrefix(doc, child);
    if (next.line.number <= line.number || !/^[ \t]*$/.test(doc.sliceString(next.line.from, child.from))) return;
    const marker = doc.sliceString(next.line.from, next.mark.to) + (next.task ? ' [ ] ' : ' ');
    return { changes: { from: next.line.from, insert: marker + '\n' },
      selection: { anchor: next.line.from + marker.length }, scrollIntoView: true };
  }
  if (content !== line.to || item.to > line.to) return;
  if (listItem(item.parent)) return listSubtreeEdit(state, parser, 'outdent');
  return { changes: { from: line.from, to: line.to }, selection: { anchor: line.from }, scrollIntoView: true };
}

export function listSelection(state: EditorState): TransactionSpec | undefined {
  if (state.selection.ranges.length !== 1) return;
  const { doc, selection: { main } } = state;
  const item = listItemOnLine(state, doc.lineAt(main.from).from);
  if (!item?.parent) return;
  const first = doc.lineAt(item.parent.from).from, last = doc.lineAt(item.parent.to).to;
  if (main.to > last || (main.from === first && main.to === last)) return;
  const { content, line } = listPrefix(doc, item);
  const child = childList(item);
  const end = child && child.from > line.to ? doc.lineAt(child.from).number - 1 : doc.lineAt(item.to).number;
  const textEnd = Math.max(content, doc.line(end).to);
  if (content < textEnd && main.to <= textEnd && (content !== main.from || textEnd !== main.to)) {
    return { selection: { anchor: content, head: textEnd }, scrollIntoView: true };
  }
  return { selection: { anchor: first, head: last }, scrollIntoView: true };
}

export function listContentHome(state: EditorState, extend: boolean): TransactionSpec | undefined {
  if (state.selection.ranges.length !== 1) return;
  const { doc, selection: { main } } = state;
  const item = listItemOnLine(state, doc.lineAt(main.head).from);
  if (!item) return;
  const { content } = listPrefix(doc, item);
  if (main.head > content) return { selection: { anchor: extend ? main.anchor : content, head: content }, scrollIntoView: true };
}

export function listGuideOffsets(doc: Text, marker: SyntaxNode) {
  const line = doc.lineAt(marker.from);
  const prefix = line.text.slice(0, marker.from - line.from);
  const offsets: number[] = [];
  if (!prefix || !/^[ \t]+$/.test(prefix)) return offsets;
  let inner = column(prefix);
  for (let parent = listItem(marker.parent?.parent ?? null); parent; parent = listItem(parent.parent)) {
    const ancestorIndent = doc.sliceString(doc.lineAt(parent.from).from, parent.from);
    if (!/^[ \t]*$/.test(ancestorIndent)) break;
    const outer = column(ancestorIndent);
    if (outer < inner) {
      let offset = findColumn(prefix, outer, 4);
      if (column(prefix.slice(0, offset)) > outer) offset--;
      if (offsets.at(-1) !== offset) offsets.push(offset);
      inner = outer;
    }
  }
  return offsets;
}

export function listSubtreeEdit(state: EditorState, parser: Parser, action: ListSubtreeAction): TransactionSpec | undefined {
  if (state.readOnly || state.selection.ranges.length !== 1) return;
  const { doc, selection: { main } } = state;
  const source = doc.toString();
  const start = bodyStart(state);
  if (main.from < start) return;
  const line = doc.lineAt(main.head);
  const cursor = Math.max(main.head, line.from + leadingSpace(line.text).length) - start;
  const tree = parser.parse(source.slice(start));
  // At a child item's end, resolving to the right may find only its parent.
  const side = main.head === line.to ? -1 : 1;
  const item = listItem(tree.resolveInner(cursor, side)) ?? listItem(tree.resolveInner(cursor, side === 1 ? -1 : 1));
  const mark = item?.getChild('ListMark');
  if (!item || !mark) return;

  const span = (node: SyntaxNode) => itemSpan(doc, node, start);

  const { from, to, prefix } = span(item);
  if (main.from < from || main.to > to || !/^[ \t]*$/.test(prefix)) return;
  if (action === 'up' || action === 'down') {
    const sibling = action === 'up' ? item.prevSibling : item.nextSibling;
    return sibling?.name === 'ListItem' ? reordered(doc, item, sibling, main.anchor, main.head, start) : undefined;
  }
  let replacementTo = to;
  let before = '';
  let delta = 0;
  const originalMarker = doc.sliceString(start + mark.from, start + mark.to);
  const ordered = item.parent?.name === 'OrderedList';
  let marker = originalMarker;

  if (action === 'indent') {
    const sibling = item.prevSibling;
    const siblingMark = sibling?.getChild('ListMark');
    if (!sibling || !siblingMark) return;
    const { first } = span(sibling);
    const markerEnd = start + siblingMark.to - first.from;
    delta = indentAfterMarker(first.text, markerEnd) - column(prefix);
    if (ordered) {
      const nested = sibling.lastChild;
      const last = nested?.name === 'OrderedList' ? nested.lastChild : null;
      const nestedPrefix = last?.name === 'ListItem' ? span(last).prefix : undefined;
      if (last && nestedPrefix !== undefined && /^[ \t]*$/.test(nestedPrefix)) {
        delta = column(nestedPrefix) - column(prefix);
        marker = markerAfter(doc, last, start);
      } else marker = '1' + originalMarker.at(-1);
    }
    if (delta <= 0) return;
  } else {
    const parent = listItem(item.parent);
    if (!parent) return;
    const outer = span(parent);
    if (!/^[ \t]*$/.test(outer.prefix)) return;
    delta = column(outer.prefix) - column(prefix);
    if (delta >= 0) return;
    if (ordered) marker = parent.parent?.name === 'OrderedList' ? markerAfter(doc, parent, start) : '1' + originalMarker.at(-1);
    if (to < outer.to) {
      let next = doc.line(doc.lineAt(to).number + 1);
      while (!next.text.trim() && next.to < outer.to) next = doc.line(next.number + 1);
      before = source.slice(next.from, outer.to) + source.slice(to, next.from);
      replacementTo = outer.to;
    }
  }

  const changes = listMarkupChanges(doc, item, start, marker, delta);
  const moved = state.changes(changes);
  const insert = moved.apply(doc).sliceString(from, moved.mapPos(to, 1));
  function position(at: number) {
    const { to: markerEnd, insert: newPrefix } = changes[0];
    if (at > from && at < markerEnd) return from + before.length + Math.min(at - from, newPrefix.length);
    return before.length + moved.mapPos(at, 1);
  }

  return {
    changes: { from, to: replacementTo, insert: before + insert },
    selection: { anchor: position(main.anchor), head: position(main.head) },
    scrollIntoView: true,
  };
}
