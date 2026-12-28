import { syntaxTree } from '@codemirror/language';
import { EditorState, type Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin } from '@codemirror/view';
import type { ViewUpdate } from '@codemirror/view';
import type { WritingContext, WritingFocus } from './layout';

export function typewriterScrolling(followPointer: boolean) {
  return EditorState.transactionExtender.of((transaction) => {
    if (!transaction.selection && !(transaction.docChanged && (transaction.scrollIntoView ||
        transaction.isUserEvent('input') || transaction.isUserEvent('delete')))) return null;
    const { main } = transaction.newSelection;
    if (transaction.isUserEvent('select.pointer') && (!followPointer || !main.empty)) return null;
    return { effects: EditorView.scrollIntoView(main.head, { y: 'center' }) };
  });
}

const dimLine = Decoration.line({ class: 'cm-writing-dim' });
const dimText = Decoration.mark({ class: 'cm-writing-dim' });
let sentences: Intl.Segmenter | undefined;

function focusedProse(state: EditorState, mode: Exclude<WritingFocus, 'off'>) {
  const { doc, selection: { main: { head } } } = state;
  const line = doc.lineAt(head);
  for (let node = syntaxTree(state).resolve(head, head === line.to ? -1 : 1); node.parent; node = node.parent) {
    if (node.name !== 'Paragraph') continue;
    const from = doc.lineAt(node.from).from;
    const to = doc.lineAt(node.to).to;
    if (mode === 'paragraph' || typeof Intl.Segmenter !== 'function') return { from, to };
    sentences ??= new Intl.Segmenter(undefined, { granularity: 'sentence' });
    const prose = doc.sliceString(node.from, node.to, ' ');
    const sentence = sentences.segment(prose).containing(Math.min(head - node.from, prose.length - 1));
    if (!sentence) return { from, to };
    const start = node.from + sentence.index;
    const end = start + sentence.segment.length;
    return { from: start === node.from ? from : start, to: end === node.to ? to : end };
  }
  return line;
}

export function dimOutsideWritingFocus(mode: Exclude<WritingFocus, 'off'>) {
  function decorations(view: EditorView) {
    if (!view.hasFocus) return Decoration.none;
    const { doc, selection: { main } } = view.state;
    const focus = focusedProse(view.state, mode);
    const start = Math.min(focus.from, main.from);
    const end = Math.max(focus.to, main.to);
    const ranges: Range<Decoration>[] = [];
    let lastLine = 0;
    for (const { from, to } of view.visibleRanges) {
      const endLine = doc.lineAt(to).number;
      for (let number = Math.max(lastLine + 1, doc.lineAt(from).number); number <= endLine; number++) {
        const line = doc.line(number);
        if (line.to < start || line.from > end) ranges.push(dimLine.range(line.from));
        else {
          if (line.from < start) ranges.push(dimText.range(line.from, start));
          if (line.to > end) ranges.push(dimText.range(end, line.to));
        }
      }
      lastLine = endLine;
    }
    return Decoration.set(ranges);
  }
  return ViewPlugin.fromClass(class {
    decorations;
    constructor(view: EditorView) { this.decorations = decorations(view); }
    update({ view, state, startState, focusChanged, selectionSet, docChanged, viewportChanged }: ViewUpdate) {
      if (focusChanged || selectionSet || docChanged || viewportChanged || syntaxTree(state) !== syntaxTree(startState)) {
        this.decorations = decorations(view);
      }
    }
  }, { decorations: (plugin) => plugin.decorations });
}

export function limitWritingContext({ linesAbove, linesBelow, fadeLines }: WritingContext) {
  const fadeStart = '--writing-context-fade-start';
  const fadeEnd = '--writing-context-fade-end';
  const measure = {
    read(view: EditorView) {
      const { doc } = view.state;
      const scroller = view.scrollDOM.getBoundingClientRect();
      const offset = view.documentTop - scroller.top;
      const center = view.lineBlockAtHeight(scroller.height / 2 - offset);
      const line = doc.lineAt(center.from).number;
      const first = doc.line(Math.max(1, line - linesAbove));
      const last = doc.line(Math.min(doc.lines, line + linesBelow));
      const outerFirst = doc.line(Math.max(1, first.number - fadeLines));
      const outerLast = doc.line(Math.min(doc.lines, last.number + fadeLines));
      // Measure rendered blocks so wrapped lines keep their full height without reflowing the editor.
      const start = offset + view.lineBlockAt(first.from).top;
      const end = offset + view.lineBlockAt(last.to).bottom;
      return {
        start: Math.max(0, Math.floor(start)),
        end: Math.ceil(end),
        outerStart: Math.floor(offset + view.lineBlockAt(outerFirst.from).top),
        outerEnd: Math.ceil(offset + view.lineBlockAt(outerLast.to).bottom),
      };
    },
    write({ start, end, outerStart, outerEnd }: { start: number; end: number; outerStart: number; outerEnd: number }, view: EditorView) {
      view.scrollDOM.style.setProperty('--writing-context-start', `${start}px`);
      view.scrollDOM.style.setProperty('--writing-context-end', `${end}px`);
      view.scrollDOM.style.setProperty(fadeStart, `${outerStart}px`);
      view.scrollDOM.style.setProperty(fadeEnd, `${outerEnd}px`);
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
      this.view.scrollDOM.style.removeProperty(fadeStart);
      this.view.scrollDOM.style.removeProperty(fadeEnd);
    }
  }, {
    eventObservers: {
      scroll(_event, view) { view.requestMeasure(measure); },
    },
  });
}
