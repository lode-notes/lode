import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import type { EditorState } from '@codemirror/state';
import type { SyntaxNode, Tree } from '@lezer/common';
import type { PluginCodeFence } from '@lode/plugin-sdk';

const maxFenceLength = 512 * 1024;
const cache = new WeakMap<EditorState['doc'], WeakMap<Tree, Map<number, PluginCodeFence | undefined>>>();
type Segment = { from: number; to: number; offset: number };

function segmentAt(segments: Segment[], position: number, start: (segment: Segment) => number) {
  let low = 0;
  let high = segments.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (start(segments[mid]) <= position) low = mid + 1;
    else high = mid;
  }
  return low - 1;
}

function readFence(state: EditorState, node: SyntaxNode): PluginCodeFence | undefined {
  const info = node.getChild('CodeInfo');
  const [opening, closing] = node.getChildren('CodeMark');
  if (!info || !opening || !closing) return;
  const from = state.doc.lineAt(opening.from).to + 1;
  const to = state.doc.lineAt(closing.from).from;
  if (to <= from || to - from > maxFenceLength) return;
  const language = state.sliceDoc(info.from, info.to).trim().split(/\s+/, 1)[0].toLowerCase();
  if (!language) return;

  // Lezer's CodeText omits blockquote markers and list indentation.
  const segments: Segment[] = [];
  const chunks: string[] = [];
  let offset = 0;
  for (const text of node.getChildren('CodeText')) {
    segments.push({ from: text.from, to: text.to, offset });
    chunks.push(state.sliceDoc(text.from, text.to));
    offset += text.to - text.from;
  }
  if (!segments.length) return;
  return {
    from, to, language, source: chunks.join(''),
    sourceOffset(position, side = 1) {
      const index = segmentAt(segments, position, (part) => part.from);
      const segment = segments[index];
      if (segment && (position < segment.to || (position === segment.to && (side < 0 || index === segments.length - 1)))) {
        return segment.offset + position - segment.from;
      }
    },
    documentOffset(position, side = 1) {
      const index = segmentAt(segments, position, (part) => part.offset);
      const segment = segments[index];
      if (side < 0 && index > 0 && segment.offset === position) return segments[index - 1].to;
      return segment.from + position - segment.offset;
    },
  };
}

export function codeFences(state: EditorState, from = 0, to = state.doc.length, timeout = 0) {
  const tree = (timeout ? ensureSyntaxTree(state, to, timeout) : null) ?? syntaxTree(state);
  let trees = cache.get(state.doc);
  if (!trees) cache.set(state.doc, trees = new WeakMap());
  let parsed = trees.get(tree);
  if (!parsed) trees.set(tree, parsed = new Map());
  const fences: PluginCodeFence[] = [];
  tree.iterate({ from, to, enter(node) {
    if (node.name !== 'FencedCode') return;
    if (!parsed.has(node.from)) parsed.set(node.from, readFence(state, node.node));
    const fence = parsed.get(node.from);
    if (fence && fence.from <= to && fence.to > from) fences.push(fence);
    return false;
  } });
  return fences;
}
