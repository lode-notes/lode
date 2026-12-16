import { isolateHistory } from '@codemirror/commands';
import { syntaxTree } from '@codemirror/language';
import type { Text } from '@codemirror/state';
import { EditorView, GutterMarker, gutter } from '@codemirror/view';
import { listItemOnLine, listSubtreeDrop } from './list-subtree';

const itemFormat = 'application/x-lode-list-item';

const handle = new class extends GutterMarker {
  toDOM(view: EditorView) {
    const element = view.dom.ownerDocument.createElement('span');
    element.className = 'list-drag-handle';
    element.draggable = true;
    element.title = 'Drag list branch';
    element.setAttribute('aria-hidden', 'true');
    return element;
  }
}();

export function listDragging(canEdit: () => boolean) {
  let source: { view: EditorView; doc: Text; from: number } | undefined;
  let indicator: HTMLElement | undefined;

  function clearIndicator() {
    indicator?.removeAttribute('data-list-drop');
    indicator = undefined;
  }

  function finish() {
    clearIndicator();
    source = undefined;
  }

  function destination(event: DragEvent, view: EditorView) {
    if (!event.dataTransfer?.types.includes(itemFormat) || source?.view !== view || source.doc !== view.state.doc ||
        !canEdit() || view.compositionStarted || !(event.target instanceof Element)) return;
    const line = event.target.closest<HTMLElement>('.cm-line');
    if (!line || !view.contentDOM.contains(line)) return;
    const bounds = line.getBoundingClientRect();
    const after = event.clientY >= bounds.top + bounds.height / 2;
    const move = listSubtreeDrop(view.state, source.from, view.posAtDOM(line), after);
    if (move) return { line, after, move };
  }

  return [gutter({
    class: 'cm-list-drag',
    lineMarker: (view, line) => !view.state.readOnly && listItemOnLine(view.state, line.from) ? handle : null,
    lineMarkerChange: ({ startState, state }) => startState.readOnly !== state.readOnly || syntaxTree(startState) !== syntaxTree(state),
    domEventHandlers: {
      dragstart(view, line, event) {
        if (!(event instanceof DragEvent) || !(event.target instanceof HTMLElement) ||
            !event.target.matches('.list-drag-handle')) return false;
        if (!event.dataTransfer || !canEdit() || view.compositionStarted || view.state.readOnly ||
            !listItemOnLine(view.state, line.from)) return true;
        source = { view, doc: view.state.doc, from: line.from };
        event.dataTransfer.setData(itemFormat, 'list');
        event.dataTransfer.effectAllowed = 'move';
        // The native drag must continue after populating its data transfer.
        return false;
      },
      dragend() {
        finish();
        return false;
      },
    },
  }), EditorView.domEventHandlers({
    dragover(event, view) {
      if (!event.dataTransfer?.types.includes(itemFormat)) return false;
      const target = destination(event, view);
      clearIndicator();
      event.dataTransfer.dropEffect = target ? 'move' : 'none';
      if (target) {
        indicator = target.line;
        indicator.dataset.listDrop = target.after ? 'after' : 'before';
      }
      return true;
    },
    dragleave(event, view) {
      if (!(event.relatedTarget instanceof Node) || !view.contentDOM.contains(event.relatedTarget)) clearIndicator();
      return false;
    },
    drop(event, view) {
      if (!event.dataTransfer?.types.includes(itemFormat)) return false;
      const target = destination(event, view);
      finish();
      if (target) {
        view.dispatch({ ...target.move(), annotations: isolateHistory.of('full'), userEvent: 'input.list' });
        view.focus();
      }
      return true;
    },
  })];
}
