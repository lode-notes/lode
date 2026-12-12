import { isolateHistory } from '@codemirror/commands';
import { ensureSyntaxTree } from '@codemirror/language';
import { Prec, StateEffect, StateField } from '@codemirror/state';
import type { EditorState } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import type { EditorView } from '@codemirror/view';
import type { TypingPreferences } from './theme';

type Replacement = { from: number; insert: string; literal: string };

const protectedNodes = new Set([
  'CodeBlock', 'FencedCode', 'InlineCode', 'HTMLBlock', 'HTMLTag', 'Comment', 'CommentBlock', 'ProcessingInstruction',
  'ProcessingInstructionBlock', 'Autolink', 'URL', 'LinkTitle', 'LinkReference', 'WikiLink', 'WikiImage', 'NoteTag',
  'ObsidianInlineComment', 'ObsidianBlockComment', 'InlineMath', 'DisplayMath',
]);

function inFrontmatter(state: EditorState, lineNumber: number, before: string) {
  if (lineNumber === 1 || !/^\uFEFF?---[ \t]*$/.test(state.doc.line(1).text)) return false;
  // An opening rule can also be a slide separator. Recognize YAML keys without scanning the note body.
  let mapping = false;
  for (let number = 2; number <= lineNumber; number++) {
    const text = state.doc.line(number).text.trim();
    if (text === '---' || text === '...') return false;
    if (!text || text.startsWith('#') || mapping) continue;
    mapping = /^(?:\{|["']|[^:]+:(?:\s|$))/.test(text);
    if (!mapping) return false;
  }
  return mapping || !before.trim();
}

function unfinishedCode(before: string) {
  // CommonMark closes an inline code span only with a run of the same length.
  let open = 0;
  for (const match of before.matchAll(/\\*(`+)/g)) {
    const length = match[1].length;
    if (!open) open = length - (match[0].length - length) % 2;
    else if (open === length) open = 0;
  }
  return open !== 0;
}

function proseAt(state: EditorState, from: number, position: number, before: string) {
  const tree = ensureSyntaxTree(state, position, 10);
  if (!tree || /(?:^|[^\\])(?:\\\\)*\\$/.test(before)) return false;
  for (let node = tree.resolveInner(from, -1); node.parent; node = node.parent) {
    if (protectedNodes.has(node.name) && (position < node.to || node.to === position && !/^(?:InlineCode|InlineMath|HTMLTag|Autolink|WikiLink|WikiImage|ObsidianInlineComment)$/.test(node.name))) return false;
  }
  for (let node = tree.resolveInner(position, 1); node.parent; node = node.parent) {
    if (node.from < position && protectedNodes.has(node.name)) return false;
  }
  // The parser cannot recognize every construct while its closing marker is still being typed.
  if (unfinishedCode(before) || /(?:\[\[(?:(?!\]\]).)*|\]\([^)]*|<(?:[A-Za-z/!]|\?)[^>]*|(?:https?:\/\/|www\.)\S*)$/iu.test(before)) return false;
  if ((before.match(/%%/g)?.length ?? 0) % 2) return false;
  return !inFrontmatter(state, state.doc.lineAt(position).number, before);
}

export function smartReplacement(state: EditorState, from: number, to: number, text: string, preferences: TypingPreferences): Replacement | undefined {
  if (text.length !== 1 || !`"'.->`.includes(text)) return;
  const line = state.doc.lineAt(from);
  const before = line.text.slice(0, from - line.from);
  let insert: string;
  let length = 0;
  let literal = text;
  if ((text === '"' || text === "'") && preferences.smartQuotes !== false) {
    const previous = before.replace(/[*_~]+$/, '').at(-1) ?? '';
    const next = to <= line.to ? state.sliceDoc(to, Math.min(line.to, to + 2)) : '';
    const apostrophe = text === "'" && /[\p{L}\p{M}\p{N}]$/u.test(before) && /^[\p{L}\p{M}\p{N}]/u.test(next);
    const [open, close] = text === '"' ? ['“', '”'] : ['‘', '’'];
    const closingAfterSpace = /\s/.test(previous) && !/^[\p{L}\p{N}]/u.test(next) && before.lastIndexOf(open) > before.lastIndexOf(close);
    const opening = !apostrophe && !closingAfterSpace && (!previous || /[\s([{«–—]/u.test(previous) || (text === '"' ? previous === '‘' : previous === '“'));
    insert = opening ? open : close;
  } else if (text === '.' && preferences.smartEllipses !== false && before.endsWith('..')) {
    insert = '…'; length = 2; literal = '...';
  } else if (text === '-' && preferences.smartDashes !== false && /[-–]$/.test(before)) {
    length = 1;
    const previous = before.at(-1);
    const prefix = before.slice(0, -1);
    // Preserve rules, setext underlines, YAML delimiters and table separator rows.
    const content = prefix.replace(/^(?:[ \t]*(?:>[ \t]*|(?:[-+*]|\d+[.)])[ \t]+))+/, '');
    if (/^[\s|:+.-]*$/.test(content) || prefix.endsWith('-')) return;
    insert = previous === '–' ? '—' : '–';
    literal = previous === '–' ? '---' : '--';
  } else if (preferences.smartArrows && (text === '>' && before.endsWith('-') || text === '-' && before.endsWith('<'))) {
    length = 1; insert = text === '>' ? '→' : '←'; literal = text === '>' ? '->' : '<-';
  } else return;

  if (!proseAt(state, from - length, from, before)) return;
  return { from: from - length, insert, literal };
}

const restoreLiteral = StateEffect.define<Replacement>();
const lastReplacement = StateField.define<Replacement | undefined>({
  create: () => undefined,
  update(previous, transaction) {
    const effect = transaction.effects.find((effect) => effect.is(restoreLiteral));
    if (effect) return effect.value;
    return transaction.docChanged || transaction.selection ? undefined : previous;
  },
});

export function applySmartReplacement(view: EditorView, replacement: Replacement, to: number) {
  view.dispatch({
    changes: { from: replacement.from, to, insert: replacement.insert },
    selection: { anchor: replacement.from + replacement.insert.length },
    effects: restoreLiteral.of(replacement), annotations: isolateHistory.of('full'),
    scrollIntoView: true, userEvent: 'input.type',
  });
}

export const smartTypography = [lastReplacement, Prec.high(keymap.of([{
  key: 'Backspace',
  run(view) {
    const { state } = view;
    const change = state.field(lastReplacement);
    if (!change || state.readOnly || view.compositionStarted) return false;
    const to = change.from + change.insert.length;
    if (!state.selection.main.empty || state.selection.main.head !== to) return false;
    view.dispatch({
      changes: { from: change.from, to, insert: change.literal },
      selection: { anchor: change.from + change.literal.length },
      scrollIntoView: true, userEvent: 'input.type',
    });
    return true;
  },
}]))];
