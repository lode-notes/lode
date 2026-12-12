import { countColumn } from '@codemirror/state';
import type { EditorState, TransactionSpec } from '@codemirror/state';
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

export function listSubtreeEdit(state: EditorState, parser: Parser, action: ListSubtreeAction): TransactionSpec | undefined {
  if (state.readOnly || state.selection.ranges.length !== 1) return;
  const { doc, selection: { main } } = state;
  const source = doc.toString();
  const start = frontmatter(source)?.end ?? 0;
  if (main.from < start) return;
  const line = doc.lineAt(main.head);
  const cursor = Math.max(main.head, line.from + leadingSpace(line.text).length) - start;
  const tree = parser.parse(source.slice(start));
  const item = listItem(tree.resolveInner(cursor, 1)) ?? listItem(tree.resolveInner(cursor, -1));
  if (!item || !item.getChild('ListMark')) return;

  function span(node: SyntaxNode) {
    const first = doc.lineAt(start + node.from);
    return {
      from: first.from, to: doc.lineAt(start + node.to).to,
      prefix: first.text.slice(0, start + node.from - first.from), first,
    };
  }

  const { from, to, prefix, first } = span(item);
  if (main.from < from || main.to > to || !/^[ \t]*$/.test(prefix)) return;
  const text = source.slice(from, to);
  let replacementFrom = from;
  let replacementTo = to;
  let before = '';
  let after = '';
  let delta = 0;

  if (action === 'up' || action === 'down') {
    const sibling = action === 'up' ? item.prevSibling : item.nextSibling;
    if (sibling?.name !== 'ListItem') return;
    const other = span(sibling);
    if (action === 'up') {
      replacementFrom = other.from;
      after = source.slice(other.to, from) + source.slice(other.from, other.to);
    } else {
      replacementTo = other.to;
      before = source.slice(other.from, other.to) + source.slice(to, other.from);
    }
  } else if (action === 'indent') {
    const sibling = item.prevSibling;
    const mark = sibling?.getChild('ListMark');
    if (!sibling || !mark) return;
    const { first } = span(sibling);
    const markerEnd = start + mark.to - first.from;
    const whitespace = leadingSpace(first.text.slice(markerEnd));
    // Markdown treats more than four spaces after a marker as indented code.
    const markerColumn = column(first.text.slice(0, markerEnd));
    const contentColumn = column(first.text.slice(0, markerEnd + whitespace.length));
    delta = (contentColumn > markerColumn && contentColumn <= markerColumn + 4 ? contentColumn : markerColumn + 1) - column(prefix);
    if (delta <= 0) return;
  } else {
    const parent = listItem(item.parent);
    if (!parent) return;
    const outer = span(parent);
    if (!/^[ \t]*$/.test(outer.prefix)) return;
    delta = column(outer.prefix) - column(prefix);
    if (delta >= 0) return;
    if (to < outer.to) {
      let next = doc.line(doc.lineAt(to).number + 1);
      while (!next.text.trim() && next.to < outer.to) next = doc.line(next.number + 1);
      before = source.slice(next.from, outer.to) + source.slice(to, next.from);
      replacementTo = outer.to;
    }
  }

  const prefixChanges = new Map<number, number>();
  let netChange = 0;
  const shifted = delta ? text.split('\n').map((value, index) => {
    const indent = leadingSpace(value);
    const replacement = value.trim() ? ' '.repeat(Math.max(0, column(indent) + delta)) : indent;
    netChange += replacement.length - indent.length;
    prefixChanges.set(first.number + index, netChange);
    return replacement + value.slice(indent.length);
  }) : [];

  function position(at: number) {
    const current = doc.lineAt(at);
    const prior = prefixChanges.get(current.number - 1) ?? 0;
    const shift = (prefixChanges.get(current.number) ?? 0) - prior;
    return replacementFrom + before.length + at - from + prior + Math.max(current.from - at, shift);
  }

  return {
    changes: { from: replacementFrom, to: replacementTo, insert: before + (delta ? shifted.join('\n') : text) + after },
    selection: { anchor: position(main.anchor), head: position(main.head) },
    scrollIntoView: true,
  };
}
