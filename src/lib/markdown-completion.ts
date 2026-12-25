import { syntaxTree } from '@codemirror/language';
import { RangeSet, RangeValue, StateEffect, StateField } from '@codemirror/state';
import type { EditorState } from '@codemirror/state';
import type { EditorView } from '@codemirror/view';

const pairs = new Map([
  ['(', ')'], ['[', ']'], ['{', '}'], ['<', '>'],
  ['"', '"'], ["'", "'"], ['`', '`'], ['*', '*'], ['_', '_'], ['~', '~'],
]);

class ClosingPair extends RangeValue {
  startSide = 1;
  endSide = -1;

  constructor(readonly key: string, readonly opening: string, readonly closing: string) {
    super();
  }
}

const addClosingPair = StateEffect.define<{ from: number; pair: ClosingPair }>();
export const markdownCompletionState = StateField.define<RangeSet<ClosingPair>>({
  create: () => RangeSet.empty,
  update(closers, transaction) {
    const mapped = closers.map(transaction.changes);
    const add = transaction.effects.filter((effect) => effect.is(addClosingPair))
      .map(({ value: { from, pair } }) => pair.range(from, from + pair.closing.length));
    return add.length ? mapped.update({ add }) : mapped;
  },
});

function closingPairAt(state: EditorState, position: number) {
  let closing: ClosingPair | undefined;
  state.field(markdownCompletionState).between(position, position, (from, to, pair) => {
    if (from === position && state.sliceDoc(from, to) === pair.closing) closing = pair;
  });
  return closing;
}

function codeAt(state: EditorState, position: number) {
  for (let node = syntaxTree(state).resolveInner(position, -1); node.parent; node = node.parent) {
    if ((node.name === 'InlineCode' && position < node.to) || node.name === 'CodeBlock') return true;
    if (node.name === 'FencedCode' && (position < node.to || node.getChildren('CodeMark').length === 1)) return true;
  }
  return false;
}

export function completeMarkdown(view: EditorView, text: string, smartQuote?: string) {
  const closing = pairs.get(text);
  const { state } = view;
  const { from, to, anchor, head, empty } = state.selection.main;
  const existing = empty ? closingPairAt(state, from) : undefined;
  if (!closing && existing?.key !== text && text !== '```') return false;

  const line = state.doc.lineAt(from);
  const before = line.text.slice(0, from - line.from);
  if (/(?:^|[^\\])(?:\\\\)*\\$/.test(before)) return false;
  const after = state.sliceDoc(to, to + 1);
  if (existing?.key === text) {
    if ((text === '*' || text === '_') && existing.opening && before.endsWith(existing.opening)) {
      const pair = new ClosingPair(text, existing.opening + text, existing.closing + text);
      view.dispatch({
        changes: { from, to: from + existing.closing.length, insert: text + pair.closing },
        selection: { anchor: from + 1 }, effects: addClosingPair.of({ from: from + 1, pair }),
        scrollIntoView: true, userEvent: 'input.type',
      });
      return true;
    }
    const end = from + 1;
    const remaining = existing.closing.slice(1);
    view.dispatch({
      changes: { from, to: end, insert: existing.closing[0] },
      effects: remaining ? addClosingPair.of({ from: end, pair: new ClosingPair(text, '', remaining) }) : undefined,
      selection: { anchor: end }, scrollIntoView: true, userEvent: 'input.type',
    });
    return true;
  }
  if (codeAt(state, from)) return false;

  const fence = empty && text.startsWith('`') && /^((?: {0,3}>[ \t]?)* {0,3})```$/.exec(before + text);
  const trailing = fence ? state.sliceDoc(from, line.to) : '';
  if (fence && !trailing.trim()) {
    const prefix = fence[1];
    const opening = text + trailing + '\n' + prefix;
    view.dispatch({
      changes: { from, to: line.to, insert: opening + '\n' + prefix + '```' },
      selection: { anchor: from + opening.length }, scrollIntoView: true, userEvent: 'input.type',
    });
    return true;
  }
  if (!closing) return false;

  const quote = text === '"' || text === "'";
  const emphasis = text === '*' || text === '_';
  const strike = text === '~';
  if (empty && (after && !/[\s)\]}>.,:;!?'"\x60*_~]/.test(after)
    || quote && (/[\p{L}\p{M}\p{N}]$/u.test(before) || smartQuote === '’' || smartQuote === '”')
    || emphasis && /^[\s>*_]*$/.test(before)
    || strike && !before.endsWith('~'))) return false;

  const open = strike && !empty ? '~~' : smartQuote ? (text === '"' ? '“' : '‘') : text;
  const close = strike ? '~~' : open === '“' ? '”' : open === '‘' ? '’' : closing;
  const pair = new ClosingPair(closing, strike ? '~~' : open, close);
  view.dispatch({
    changes: empty ? { from, insert: open + close } : [{ from, insert: open }, { from: to, insert: close }],
    selection: { anchor: anchor + open.length, head: head + open.length },
    effects: addClosingPair.of({ from: to + open.length, pair }),
    scrollIntoView: true, userEvent: 'input.type',
  });
  return true;
}

export function deleteMarkdownPair(view: EditorView) {
  const { state } = view;
  const { head, empty } = state.selection.main;
  if (!empty || state.selection.ranges.length !== 1) return false;
  const pair = closingPairAt(state, head);
  if (!pair?.opening) return false;
  const from = head - pair.opening.length;
  if (state.sliceDoc(from, head) !== pair.opening) return false;
  view.dispatch({
    changes: { from, to: head + pair.closing.length },
    selection: { anchor: from }, scrollIntoView: true, userEvent: 'delete.backward',
  });
  return true;
}

export function markdownArrowEnd(state: EditorState, position: number) {
  return closingPairAt(state, position)?.key === '>' ? position + 1 : position;
}
