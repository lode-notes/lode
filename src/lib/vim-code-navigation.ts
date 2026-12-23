import { Facet, findClusterBreak, type EditorState } from '@codemirror/state';
import { Vim } from '@replit/codemirror-vim';
import type { PluginCodeNavigation, PluginCodeObject, PluginSourceRange } from '@lode/plugin-sdk';
import { codeFences } from './code-fences';
import { noteHeadings } from './markdown';
import { arrangeSections } from './outline';

export const vimCodeNavigation = Facet.define<{
  resolve: PluginCodeNavigation;
  extendedMotions?: boolean;
  markdownMotions?: boolean;
}>();
type Kind = Parameters<PluginCodeNavigation>[0]['kind'];
type Direction = 'next' | 'previous';
type Motion = { name: string; args: { forward?: boolean; inclusive?: boolean; toJumplist?: boolean }; object?: boolean };

const motions = new Map<string, Motion>();
const markdownCache = new WeakMap<EditorState['doc'], ReturnType<typeof markdownStructure>>();

function markdownStructure(state: EditorState) {
  const headings = noteHeadings(state.doc.toString());
  const sections = arrangeSections(headings, state.doc.length).map((section, index) =>
    ({ ...section, headingEnd: headings[index].end }));
  return { headings, sections };
}

function markdownAt(state: EditorState) {
  if (!state.facet(vimCodeNavigation).some((provider) => provider.markdownMotions)) return;
  const cached = markdownCache.get(state.doc);
  if (cached) return cached;
  const parsed = markdownStructure(state);
  markdownCache.set(state.doc, parsed);
  return parsed;
}

// CodeMirror Vim's built-in [m and ]m search for opening braces.
function braceMotion(state: EditorState, cursor: number, count: number, direction: Direction) {
  const doc = state.doc;
  const forward = direction === 'next';
  let line = doc.lineAt(cursor);
  let column = cursor - line.from + (forward ? 1 : -1);
  let target: number | undefined;
  for (;;) {
    const index = column < 0 ? -1 : forward ? line.text.indexOf('{', column) : line.text.lastIndexOf('{', column);
    if (index >= 0) {
      target = line.from + index;
      if (--count === 0) return target;
      column = index + (forward ? 1 : -1);
    } else {
      const next = line.number + (forward ? 1 : -1);
      if (next < 1 || next > doc.lines) return target;
      line = doc.line(next);
      column = forward ? 0 : line.length - 1;
    }
  }
}

function resolveCode(state: EditorState, cursor: number, kind: Kind, count: number, direction?: Direction) {
  const providers = state.facet(vimCodeNavigation);
  const fence = providers.length ? codeFences(state, cursor, cursor, 30)[0] : undefined;
  const relativeCursor = fence?.sourceOffset(cursor);
  const original = kind.endsWith('-function');
  if (original && direction && relativeCursor === undefined) return braceMotion(state, cursor, count, direction);
  if (!fence || relativeCursor === undefined) return;

  const validOffset = (offset: number) => Number.isInteger(offset) && offset >= 0 && offset <= fence.source.length;
  for (const provider of providers) {
    if (!original && !provider.extendedMotions) continue;
    const result = provider.resolve({ source: fence.source, language: fence.language, cursor: relativeCursor, kind, count });
    if (direction) {
      if (typeof result === 'number' && validOffset(result) && result < fence.source.length &&
          (direction === 'next' ? result > relativeCursor : result < relativeCursor)) return fence.documentOffset(result);
    } else if (result && typeof result === 'object' && validOffset(result.from) && validOffset(result.to) && result.from < result.to) {
      // An edit that removes a newline must also remove the Markdown prefix it joins onto that line.
      return { from: fence.documentOffset(result.from), to: fence.documentOffset(result.to) };
    }
  }
}

function markdownJump(state: EditorState, cursor: number, direction: Direction, end: boolean, repeat: number) {
  const parsed = markdownAt(state);
  if (!parsed) return;
  const targets = end
    ? [...new Set(parsed.sections.map(({ from, to }) => {
      const last = from + state.sliceDoc(from, to).trimEnd().length;
      const line = state.doc.lineAt(last - 1);
      return line.from + findClusterBreak(line.text, last - line.from, false);
    }))].sort((a, b) => a - b)
    : parsed.headings.map(({ from }) => from);
  if (direction === 'previous') targets.reverse();
  return targets.filter((target) => direction === 'next' ? target > cursor : target < cursor)[repeat - 1];
}

function sectionObject(state: EditorState, cursor: number, inner: boolean, count: number) {
  const section = markdownAt(state)?.sections.filter(({ from, to }) => from <= cursor && cursor < to).at(-count);
  if (!section) return;
  const from = inner ? state.doc.lineAt(section.headingEnd).to + 1 : section.from;
  if (from < section.to) return { from, to: section.to };
}

function jump(keys: string, direction: Direction, end: boolean,
  resolve: (state: EditorState, cursor: number, count: number) => number | PluginSourceRange | undefined) {
  const args = { forward: direction === 'next', toJumplist: true, inclusive: end };
  const name = 'lodeJump' + keys;
  Vim.defineMotion(name, (cm, head, { repeat }) => {
    const target = resolve(cm.cm6.state, cm.indexFromPos(head), repeat);
    return typeof target === 'number' ? cm.posFromIndex(target) : null;
  });
  Vim.mapCommand(keys, 'motion', name, args, {});
  motions.set(keys, { name, args });
}

function object(keys: string, resolve: (state: EditorState, cursor: number, count: number) => number | PluginSourceRange | undefined) {
  const name = 'lodeObject' + keys;
  Vim.defineMotion(name, (cm, head, { repeat }, mode) => {
    // A syntax range has no rectangular representation in Visual Block.
    if (mode.visualBlock) return null;
    const state: EditorState = cm.cm6.state;
    const range = resolve(state, cm.indexFromPos(head), repeat);
    if (!range || typeof range === 'number') return null;
    const line = state.doc.lineAt(range.to - 1);
    const end = mode.visualMode
      ? range.to > line.to ? line.to : line.from + findClusterBreak(line.text, range.to - line.from, false)
      : range.to;
    return [cm.posFromIndex(range.from), cm.posFromIndex(end)];
  });
  for (const context of ['visual', 'operatorPending']) Vim.mapCommand(keys, 'motion', name, {}, { context });
  motions.set(keys, { name, args: {}, object: true });
}

// Register before user mappings. Providers and Markdown motion availability are editor-local.
export function registerVimCodeNavigation() {
  for (const [prefix, direction] of [[']', 'next'], ['[', 'previous']] as const) {
    jump(prefix + 'm', direction, false, (state, cursor, count) => resolveCode(state, cursor, `${direction}-function`, count, direction));
    jump(prefix + 'F', direction, true, (state, cursor, count) => resolveCode(state, cursor, `${direction}-function-end`, count, direction));
    jump(prefix + 'h', direction, false, (state, cursor, count) => markdownJump(state, cursor, direction, false, count));
    jump(prefix + 'H', direction, true, (state, cursor, count) => markdownJump(state, cursor, direction, true, count));
  }
  const objects: [string, PluginCodeObject][] = [['f', 'function'], ['a', 'argument'], ['c', 'comment'], ['C', 'class'], ['K', 'block']];
  for (const [prefix, side] of [['i', 'inner'], ['a', 'around']] as const) {
    for (const [key, type] of objects) {
      object(prefix + key, (state, cursor, count) => resolveCode(state, cursor, `${side}-${type}`, count));
    }
    object(prefix + 'S', (state, cursor, count) => sectionObject(state, cursor, side === 'inner', count));
  }
}

export function mapVimNavigation(from: string, to: string, context: string) {
  const motion = motions.get(to);
  if (!motion || context === 'insert' || (motion.object && context === 'normal')) return false;
  // Bind the motion directly so noremap bypasses the user's key mappings as usual.
  Vim.mapCommand(from, 'motion', motion.name, { ...motion.args }, { context });
  return true;
}
