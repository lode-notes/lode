import { EditorState } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import type { ViewUpdate } from '@codemirror/view';
import type { WritingContext } from './layout';

export function typewriterScrolling(followPointer: boolean) {
  return EditorState.transactionExtender.of((transaction) => {
    if (!transaction.selection && !(transaction.docChanged && (transaction.scrollIntoView ||
        transaction.isUserEvent('input') || transaction.isUserEvent('delete')))) return null;
    const { main } = transaction.newSelection;
    if (transaction.isUserEvent('select.pointer') && (!followPointer || !main.empty)) return null;
    return { effects: EditorView.scrollIntoView(main.head, { y: 'center' }) };
  });
}

export function limitWritingContext({ linesAbove, linesBelow }: WritingContext) {
  const measure = {
    read(view: EditorView) {
      const { doc } = view.state;
      const scroller = view.scrollDOM.getBoundingClientRect();
      const offset = view.documentTop - scroller.top;
      const center = view.lineBlockAtHeight(scroller.height / 2 - offset);
      const line = doc.lineAt(center.from).number;
      const first = doc.line(Math.max(1, line - linesAbove));
      const last = doc.line(Math.min(doc.lines, line + linesBelow));
      // Measure rendered blocks so wrapped lines keep their full height without reflowing the editor.
      const start = offset + view.lineBlockAt(first.from).top;
      const end = offset + view.lineBlockAt(last.to).bottom;
      return {
        start: Math.max(0, Math.floor(start)),
        end: Math.ceil(end),
      };
    },
    write({ start, end }: { start: number; end: number }, view: EditorView) {
      view.scrollDOM.style.setProperty('--writing-context-start', `${start}px`);
      view.scrollDOM.style.setProperty('--writing-context-end', `${end}px`);
    },
  };

  return ViewPlugin.fromClass(class {
    constructor(private view: EditorView) {
      view.requestMeasure(measure);
    }
    update({ view, docChanged, selectionSet, geometryChanged, viewportChanged }: ViewUpdate) {
      if (docChanged || selectionSet || geometryChanged || viewportChanged) view.requestMeasure(measure);
    }
    destroy() {
      this.view.scrollDOM.style.removeProperty('--writing-context-start');
      this.view.scrollDOM.style.removeProperty('--writing-context-end');
    }
  }, {
    eventObservers: {
      scroll(_event, view) { view.requestMeasure(measure); },
    },
  });
}
