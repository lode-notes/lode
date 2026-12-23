import { ensureSyntaxTree } from '@codemirror/language';
import { Facet, findClusterBreak, type EditorState } from '@codemirror/state';
import { Vim } from '@replit/codemirror-vim';
import type { EditorView } from '@codemirror/view';
import type { PluginCodeNavigation } from '@lode/plugin-sdk';

export const vimCodeNavigation = Facet.define<PluginCodeNavigation>();
type Request = Parameters<PluginCodeNavigation>[0];

function codeFenceAt(state: EditorState, cursor: number) {
  let node = ensureSyntaxTree(state, cursor, 30)?.resolveInner(cursor) ?? null;
  while (node && node.name !== 'FencedCode') node = node.parent;
  // Quoted and list-nested fences contain Markdown container markers on code lines.
  if (!node || node.parent?.name !== 'Document') return;
  const info = node.getChild('CodeInfo');
  const [opening, closing] = node.getChildren('CodeMark');
  if (!info || !opening || !closing) return;
  const from = state.doc.lineAt(opening.from).to + 1;
  const to = state.doc.lineAt(closing.from).from;
  const language = state.sliceDoc(info.from, info.to).trim().split(/\s+/, 1)[0].toLowerCase();
  if (cursor < from || cursor >= to || !language || to - from > 64 * 1024) return;
  return { from, language, source: state.sliceDoc(from, to) };
}

function resolveNavigation(view: EditorView, cursor: number, kind: Request['kind'], count: number) {
  const providers = view.state.facet(vimCodeNavigation);
  if (!providers.length) return;
  const fence = codeFenceAt(view.state, cursor);
  if (!fence) return;
  const relativeCursor = cursor - fence.from;
  for (const resolve of providers) {
    const result = resolve({ source: fence.source, language: fence.language, cursor: relativeCursor, kind, count });
    const validOffset = (offset: number) => Number.isInteger(offset) && offset >= 0 && offset <= fence.source.length;
    if (kind === 'next-function' || kind === 'previous-function') {
      if (typeof result === 'number' && validOffset(result) && result < fence.source.length &&
          (kind === 'next-function' ? result > relativeCursor : result < relativeCursor)) return fence.from + result;
    } else if (result && typeof result === 'object' && validOffset(result.from) && validOffset(result.to) && result.from < result.to) {
      return { from: fence.from + result.from, to: fence.from + result.to };
    }
  }
}

// Register before user remaps. The facet keeps the implementation scoped to each editor.
export function registerVimCodeNavigation() {
  Vim.defineMotion('lodeCodeFunctionJump', (cm, head, { forward, repeat }) => {
    const target = resolveNavigation(cm.cm6, cm.indexFromPos(head), forward ? 'next-function' : 'previous-function', repeat);
    return typeof target === 'number' ? cm.posFromIndex(target) : null;
  });
  Vim.defineMotion('lodeCodeFunctionObject', (cm, head, { textObjectInner, repeat }, mode) => {
    if (mode.visualBlock || mode.visualLine) return null;
    const view: EditorView = cm.cm6;
    const range = resolveNavigation(view, cm.indexFromPos(head), textObjectInner ? 'inner-function' : 'around-function', repeat);
    if (!range || typeof range === 'number') return null;
    // The Vim engine expects an exclusive operator end and an inclusive Visual end.
    const line = view.state.doc.lineAt(range.to - 1);
    const end = mode.visualMode
      ? range.to > line.to ? line.to : line.from + findClusterBreak(line.text, range.to - line.from, false)
      : range.to;
    return [cm.posFromIndex(range.from), cm.posFromIndex(end)];
  });
  Vim.mapCommand(']m', 'motion', 'lodeCodeFunctionJump', { forward: true, toJumplist: true }, {});
  Vim.mapCommand('[m', 'motion', 'lodeCodeFunctionJump', { forward: false, toJumplist: true }, {});
  for (const context of ['visual', 'operatorPending']) {
    Vim.mapCommand('if', 'motion', 'lodeCodeFunctionObject', { textObjectInner: true }, { context });
    Vim.mapCommand('af', 'motion', 'lodeCodeFunctionObject', { textObjectInner: false }, { context });
  }
}
