import { EditorState } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import type { ViewUpdate } from '@codemirror/view';
import type { WritingContext } from './layout';

export const typewriterScrolling = EditorState.transactionExtender.of((transaction) => {
  if (!transaction.selection && !(transaction.docChanged && (transaction.scrollIntoView ||
      transaction.isUserEvent('input') || transaction.isUserEvent('delete')))) return null;
  const { main } = transaction.newSelection;
  if (!main.empty && transaction.isUserEvent('select.pointer')) return null;
  return { effects: EditorView.scrollIntoView(main.head, { y: 'center' }) };
});

export function limitWritingContext({ linesAbove, linesBelow }: WritingContext) {
  const measure = {
    read(view: EditorView) {
      const { doc, selection } = view.state;
      const line = doc.lineAt(selection.main.head).number;
      const first = doc.line(Math.max(1, line - linesAbove));
      const last = doc.line(Math.min(doc.lines, line + linesBelow));
      // Measure rendered blocks so wrapped lines keep their full height without reflowing the editor.
      const scroller = view.scrollDOM.getBoundingClientRect();
      const offset = view.documentTop - scroller.top;
      const start = offset + view.lineBlockAt(first.from).top;
      const end = offset + view.lineBlockAt(last.to).bottom;
      // Keep the note visible when scrolling takes the entire writing context offscreen.
      if (end <= 0 || start >= scroller.height) return;
      return {
        start: Math.max(0, Math.floor(start)),
        end: Math.ceil(end),
      };
    },
    write(context: { start: number; end: number } | undefined, view: EditorView) {
      view.scrollDOM.style.setProperty('--writing-context-start', context ? `${context.start}px` : '0px');
      view.scrollDOM.style.setProperty('--writing-context-end', context ? `${context.end}px` : '100%');
    },
  };

  return ViewPlugin.fromClass(class {
    constructor(view: EditorView) {
      view.requestMeasure(measure);
    }
    update({ view, docChanged, selectionSet, geometryChanged, viewportChanged }: ViewUpdate) {
      if (docChanged || selectionSet || geometryChanged || viewportChanged) view.requestMeasure(measure);
    }
  }, {
    eventObservers: {
      scroll(_event, view) { view.requestMeasure(measure); },
    },
  });
}
