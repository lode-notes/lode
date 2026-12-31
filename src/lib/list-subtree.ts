import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { ChangeSet, countColumn, findColumn } from '@codemirror/state';
import type { EditorState, Text, TransactionSpec } from '@codemirror/state';
import type { Parser, SyntaxNode } from '@lezer/common';
import { frontmatter } from './frontmatter';
import { isOrderedListDirective, orderedListDirective, orderedListDirectiveMarker, orderedListLabel, orderedListSeparator, typedOrderedListMarker } from './ordered-list-style';
import type { OrderedListMarker } from './ordered-list-style';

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

// Blank lines can make a Markdown list loose without ending it.
export function orderedListBreak(state: EditorState, parser: Parser, doc: Text, markerAt: number) {
  const line = doc.lineAt(markerAt);
  if (line.number < 3 || doc.line(line.number - 1).text.trim()) return '';
  const start = bodyStart(state);
  if (line.from < start) return '';
  const item = listItem(parser.parse(doc.sliceString(start, line.to)).resolveInner(markerAt - start, 1));
  return item?.from === markerAt - start && item.parent?.name === 'OrderedList' && item.prevSibling?.name === 'ListItem'
    ? orderedListSeparator + '\n' + doc.sliceString(line.from, markerAt) : '';
}

export function listDirective(doc: Text, list: SyntaxNode) {
  const first = doc.lineAt(list.from);
  const comment = list.prevSibling;
  if (first.number === 1 || comment?.name !== 'CommentBlock') return;
  const line = doc.line(first.number - 1);
  if (line.from <= comment.from && comment.to === line.to && isOrderedListDirective(line.text)) {
    return { line, marker: orderedListDirectiveMarker(line.text) };
  }
}

export function preservePastedNumbers(state: EditorState, from: number, to: number, insert: Text, mixedPattern: boolean) {
  const next = state.update({ changes: { from, to, insert } }).state;
  const end = from + insert.length;
  const start = bodyStart(next);
  const changes: { from: number; insert: string }[] = [];
  ensureSyntaxTree(next, end, 100)?.iterate({ from, to: end, enter(node) {
    if (node.name !== 'ListItem' || node.from < Math.max(from, start) || node.from >= end) return;
    const list = node.node.parent;
    if (list?.name !== 'OrderedList') return;
    // Markdown can absorb pasted items into a list that began before the paste.
    if (list.from < from) {
      if ((node.node.prevSibling?.from ?? -1) >= from) return;
    } else if (!mixedPattern || node.from !== list.from || listDirective(next.doc, list)) return;
    const line = next.doc.lineAt(node.from);
    const indent = leadingSpace(line.text);
    if (line.from + indent.length !== node.from) return;
    changes.push({ from: node.from - from, insert: orderedListDirective('1') + '\n' + indent });
  } });
  return ChangeSet.of(changes, insert.length).apply(insert);
}

export function orderedListStyle(doc: Text, list: SyntaxNode, pattern?: readonly OrderedListMarker[]) {
  const explicit = listDirective(doc, list)?.marker;
  let depth = 0;
  if (!explicit && pattern?.length) {
    for (let ancestor = list.parent; ancestor; ancestor = ancestor.parent) {
      if (ancestor.name !== 'OrderedList') continue;
      depth++;
      const marker = listDirective(doc, ancestor)?.marker;
      const level = marker ? pattern.indexOf(marker) : -1;
      if (level >= 0) {
        depth += level;
        break;
      }
    }
  }
  return { explicit, style: explicit ?? pattern?.[depth % pattern.length] ?? '1' };
}

export function orderedItemLabel(doc: Text, item: SyntaxNode, pattern?: readonly OrderedListMarker[],
  cache?: Map<number, number>): { text: string; explicit: boolean } {
  const list = item.parent!;
  const mark = item.getChild('ListMark')!;
  const { explicit, style } = orderedListStyle(doc, list, pattern);
  if (!explicit && !pattern?.length) return { text: doc.sliceString(mark.from, mark.to), explicit: false };
  const first = list.getChild('ListItem')!.getChild('ListMark')!;
  if (explicit === '1' && first.from === mark.from) return { text: doc.sliceString(mark.from, mark.to), explicit: true };
  let ordinal = Number(doc.sliceString(first.from, first.to - 1));
  for (let previous = item.prevSibling, count = 1; previous; previous = previous.prevSibling) {
    if (previous.name !== 'ListItem') continue;
    const known = cache?.get(previous.from);
    if (known !== undefined) { ordinal = known + count; break; }
    ordinal++;
    count++;
  }
  cache?.set(item.from, ordinal);
  const delimiter = explicit ? doc.sliceString(mark.to - 1, mark.to) : '.';
  return { text: `${orderedListLabel(style, ordinal)}${delimiter}`, explicit: !!explicit };
}

export function startTypedOrderedList(state: EditorState, parser: Parser, from: number, to: number, text: string): TransactionSpec | undefined {
  if (!/[ \t]/.test(text)) return;
  const { doc } = state;
  const line = doc.lineAt(from);
  const start = bodyStart(state);
  if (line.from < start || to > line.to || /\S[ \t]/.test(doc.sliceString(line.from, from))) return;
  const prefix = doc.sliceString(line.from, from) + text;
  const match = /^([ \t]*)([\dA-Za-z]{1,9})([.)])([ \t]+)(.*)$/.exec(prefix);
  const typed = match && typedOrderedListMarker(match[2]);
  if (!match || !typed) return;
  const [, indent, label, delimiter, gap, content] = match;
  const marker = `${typed.marker === '1' ? label : typed.ordinal}${delimiter}`;
  const itemText = indent + marker + gap + content;
  const previous = line.number > 1 ? doc.line(line.number - 1) : undefined;
  if (previous?.text.trim()) {
    const source = doc.replace(line.from, to, state.toText(itemText)).sliceString(start);
    const at = line.from - start + indent.length;
    const item = listItem(parser.parse(source).resolveInner(at, 1));
    const list = item?.parent;
    if (item?.from === at && list?.name === 'OrderedList' && item.prevSibling?.name === 'ListItem') {
      if (typed.marker === '1') return;
      const directive = list.prevSibling;
      if (directive?.name === 'CommentBlock' && orderedListDirectiveMarker(source.slice(directive.from, directive.to)) === typed.marker) {
        return { changes: { from: line.from, to, insert: itemText }, selection: { anchor: line.from + itemText.length },
          scrollIntoView: true, userEvent: 'input.type' };
      }
    }
  }
  const directiveLine = previous && leadingSpace(previous.text) === indent && isOrderedListDirective(previous.text) ? previous : undefined;
  const replaceFrom = directiveLine?.from ?? line.from;
  const directive = indent + orderedListDirective(typed.marker) + '\n';
  const insert = directive + itemText;
  const source = doc.replace(replaceFrom, to, state.toText(insert)).sliceString(start);
  const at = replaceFrom - start + directive.length + indent.length;
  const item = listItem(parser.parse(source).resolveInner(at, 1));
  if (item?.from !== at || item.parent?.name !== 'OrderedList' || item.parent.prevSibling?.name !== 'CommentBlock') return;
  return { changes: { from: replaceFrom, to, insert }, selection: { anchor: replaceFrom + insert.length },
    scrollIntoView: true, userEvent: 'input.type' };
}

export function detachOrderedListItem(state: EditorState, pattern?: readonly OrderedListMarker[], forward = false): TransactionSpec | undefined {
  if (state.readOnly || state.selection.ranges.length !== 1 || !state.selection.main.empty) return;
  const { doc, selection: { main } } = state;
  const line = doc.lineAt(main.head);
  const item = listItemOnLine(state, line.from);
  const list = item?.parent;
  if (!item || list?.name !== 'OrderedList') return;
  const { mark } = listPrefix(doc, item);
  const gap = leadingSpace(doc.sliceString(mark.to, line.to));
  const content = mark.to + gap.length;
  const atMarker = main.head >= mark.to && main.head <= content;
  if (forward ? main.head !== mark.from && !(atMarker && content === line.to) : !atMarker) return;

  const directive = list.getChild('ListItem')?.from === item.from ? listDirective(doc, list)?.line : undefined;
  const firstLine = directive ?? line;
  const previous = firstLine.number > 1 ? doc.line(firstLine.number - 1) : undefined;
  const breakBefore = previous?.text.trim() ? '\n' : '';
  const { text } = orderedItemLabel(doc, item, pattern);
  const plain = /^\d+[.)]$/.test(text) ? `${text.slice(0, -1)}\\${text.at(-1)}` : text;
  const prefix = breakBefore + plain + gap;
  const tail = doc.sliceString(content, line.to);
  const next = line.number < doc.lines ? doc.line(line.number + 1) : undefined;
  const breakAfter = next?.text.trim() ? '\n' : '';
  const carryDirective = directive && item.nextSibling && next ? '\n' + directive.text : '';
  return { changes: { from: firstLine.from, to: line.to, insert: prefix + tail + breakAfter + carryDirective },
    selection: { anchor: firstLine.from + prefix.length }, scrollIntoView: true, userEvent: forward ? 'delete.forward' : 'delete.backward' };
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
  const gap = delta && oldEnd === first.length ? ' ' : '';
  const changes = [{ from, to: from + oldEnd, insert: newPrefix + gap }];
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

function reordered(doc: Text, item: SyntaxNode, sibling: SyntaxNode, anchor: number, head: number, offset: number): TransactionSpec {
  const { from, to } = itemSpan(doc, item, offset);
  const other = itemSpan(doc, sibling, offset);
  const first = item.parent?.name === 'OrderedList' ? item.parent.getChild('ListItem') : null;
  const incoming = first?.from === sibling.from && sibling.from < item.from ? item
    : first?.from === item.from && sibling.from > item.from ? sibling : null;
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
    start = other.from;
    insert = text + slice(other.to, from) + slice(start, other.to);
    shift = start - from;
  } else {
    end = other.to;
    const before = slice(other.from, end) + slice(to, other.from);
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

export function listNewline(state: EditorState, parser: Parser, continuation = false): TransactionSpec | undefined {
  if (state.readOnly || state.selection.ranges.length !== 1) return;
  const { doc, selection: { main } } = state;
  const item = listItemOnLine(state, doc.lineAt(main.from).from);
  if (!item) return;
  const { content, line, indent, mark } = listPrefix(doc, item);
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
  if (content !== line.to) {
    if (item.parent?.name !== 'OrderedList' || /^ {1,3}$/.test(doc.sliceString(mark.to, content))) return;
    // CodeMirror can omit the gap when the previous marker used four spaces or a tab.
    let change: TransactionSpec | undefined;
    insertNewlineContinueMarkup({ state, dispatch(transaction) {
      const { newDoc, newSelection } = transaction;
      const { head } = newSelection.main;
      const next = newDoc.lineAt(head);
      if (next.number <= line.number || head !== next.to || !/^[ \t]*\d{1,9}[.)]$/.test(next.text)) return;
      const space = ChangeSet.of({ from: head, insert: ' ' }, newDoc.length);
      change = { changes: transaction.changes.compose(space), selection: { anchor: head + 1 }, scrollIntoView: true };
    } });
    return change;
  }
  if (item.to > line.to) return;
  if (listItem(item.parent)) return listSubtreeEdit(state, parser, 'outdent');
  const directive = item.parent?.getChild('ListItem')?.from === item.from && !item.nextSibling ? listDirective(doc, item.parent) : undefined;
  const from = directive?.line.from ?? line.from;
  return { changes: { from, to: line.to }, selection: { anchor: from }, scrollIntoView: true };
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

  const { from, to, prefix, first } = span(item);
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
  const currentItem = action === 'outdent' && !item.prevSibling && !item.nextSibling ? listItemOnLine(state, from) : undefined;
  const directive = currentItem?.parent && listDirective(doc, currentItem.parent);
  const replaceFrom = directive?.line.from ?? from;
  const emptyMarkerLine = main.empty && main.head <= first.to && !doc.sliceString(start + mark.to, first.to).trim();
  function position(at: number) {
    if (emptyMarkerLine) at = first.to;
    const { to: markerEnd, insert: newPrefix } = changes[0];
    if (at > from && at < markerEnd) return replaceFrom + before.length + Math.min(at - from, newPrefix.length);
    return replaceFrom - from + before.length + moved.mapPos(at, 1);
  }

  return {
    changes: { from: replaceFrom, to: replacementTo, insert: before + insert },
    selection: { anchor: position(main.anchor), head: position(main.head) },
    scrollIntoView: true,
  };
}
