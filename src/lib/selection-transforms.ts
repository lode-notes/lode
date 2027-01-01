import type { EditorState } from '@codemirror/state';
import { stripMarkdownFormatting } from './markdown';

const lineOrder = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export function normalizePunctuation(text: string) {
  return text.replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/–/g, '--').replace(/—/g, '---').replace(/…/g, '...');
}

function titleCase(text: string) {
  return text.toLocaleLowerCase().replace(/\p{L}[\p{L}\p{M}\p{N}]*(?:['’][\p{L}\p{M}\p{N}]+)*/gu,
    (word) => word.replace(/^\p{L}/u, (letter) => letter.toLocaleUpperCase()));
}

export const selectionTransforms = [
  { id: 'selection-uppercase', title: 'Uppercase selection', keywords: 'transform case upper caps', transform: (text: string) => text.toLocaleUpperCase() },
  { id: 'selection-lowercase', title: 'Lowercase selection', keywords: 'transform case lower', transform: (text: string) => text.toLocaleLowerCase() },
  { id: 'selection-title-case', title: 'Title case selection', keywords: 'transform case capitalize words', transform: titleCase },
  { id: 'selection-slugify', title: 'Slugify selection', keywords: 'transform case kebab hyphen url slug',
    transform: (text: string) => text.normalize('NFC').toLocaleLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-|-$/g, '') },
  { id: 'selection-strip-markdown', title: 'Strip Markdown formatting', keywords: 'transform selection remove syntax plain text', transform: stripMarkdownFormatting },
  { id: 'selection-normalize-punctuation', title: 'Normalize punctuation', keywords: 'transform selection straighten ascii quotes apostrophes dashes ellipses',
    transform: normalizePunctuation },
];

const lineTransforms = [
  { id: 'lines-sort-ascending', title: 'Sort selected lines A–Z', keywords: 'alphabetical ascending sort lines a-z',
    transform: (lines: string[]) => lines.sort(lineOrder.compare) },
  { id: 'lines-sort-descending', title: 'Sort selected lines Z–A', keywords: 'alphabetical descending reverse sort lines z-a',
    transform: (lines: string[]) => lines.sort((a, b) => lineOrder.compare(b, a)) },
  { id: 'lines-deduplicate', title: 'Deduplicate selected lines', keywords: 'remove duplicate unique lines',
    transform: (lines: string[]) => [...new Set(lines)] },
  { id: 'lines-join', title: 'Join selected lines', keywords: 'unwrap combine merge lines',
    transform: (lines: string[]) => [lines.map((line) => line.trim()).filter(Boolean).join(' ')] },
  { id: 'lines-remove-blank', title: 'Remove blank lines', keywords: 'selection delete whitespace empty lines',
    transform: (lines: string[]) => lines.filter((line) => line.trim()) },
];

function selectionTransformEdit(state: EditorState, transform: (text: string) => string) {
  const { from, to, anchor, head } = state.selection.main;
  if (state.selection.ranges.length !== 1 || from === to) return;
  const source = state.sliceDoc(from, to);
  return replaceSelection(from, to, source, transform(source), anchor > head);
}

function lineTransformEdit(state: EditorState, transform: (lines: string[]) => string[]) {
  const { main } = state.selection;
  if (state.selection.ranges.length !== 1 || main.empty) return;
  const { doc } = state;
  let { from } = doc.lineAt(main.from);
  let { to } = doc.lineAt(main.to - 1);
  const source = state.sliceDoc(from, to);
  const lines = transform(source.split('\n'));
  if (!lines.length) {
    if (to < doc.length) to++;
    else if (from > 0) from--;
  }
  return replaceSelection(from, to, state.sliceDoc(from, to), lines.join('\n'), main.anchor > main.head);
}

function replaceSelection(from: number, to: number, source: string, insert: string, backwards: boolean) {
  if (source === insert) return;
  const end = from + insert.length;
  return { changes: { from, to, insert }, selection: { anchor: backwards ? end : from, head: backwards ? from : end } };
}

export const selectionEditCommands = [
  ...selectionTransforms.map(({ transform, ...entry }) => ({ ...entry, detail: 'Selected text',
    edit: (state: EditorState) => selectionTransformEdit(state, transform) })),
  ...lineTransforms.map(({ transform, ...entry }) => ({ ...entry, detail: 'Selected lines',
    edit: (state: EditorState) => lineTransformEdit(state, transform) })),
];
