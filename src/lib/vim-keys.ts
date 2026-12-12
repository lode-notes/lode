import { Prec, findClusterBreak } from '@codemirror/state';
import {
  cursorCharBackward, cursorDocStart, cursorGroupBackward, cursorGroupForwardWin,
  cursorLineDown, cursorLineUp, deleteCharForward, deleteLine, redo, undo,
} from '@codemirror/commands';
import { EditorView } from '@codemirror/view';

export type VimMode = 'Normal' | 'Insert';

export function vimKeys(onMode: (mode: VimMode) => void) {
  let mode: VimMode = 'Normal';
  let pending: 'g' | 'd' | undefined;

  function setMode(next: VimMode) {
    if (mode === next) return;
    mode = next;
    onMode(next);
  }

  function place(view: EditorView, anchor: number) {
    view.dispatch({ selection: { anchor }, scrollIntoView: true });
  }

  return Prec.high([
    EditorView.inputHandler.of(() => mode === 'Normal'),
    EditorView.domEventHandlers({
      blur() { pending = undefined; },
      keydown(event, view) {
        if (event.isComposing || view.compositionStarted || view.state.readOnly ||
            !(event.target instanceof Element) || event.target !== view.contentDOM) return false;
        const { key } = event;
        const { state } = view;
        const { head } = state.selection.main;
        const line = state.doc.lineAt(head);
        const plain = !event.ctrlKey && !event.metaKey && !event.altKey;
        if (mode === 'Insert') {
          if (!plain || key !== 'Escape') return false;
          setMode('Normal');
          const offset = head - line.from;
          place(view, offset ? line.from + findClusterBreak(line.text, offset, false) : head);
          return true;
        }
        if (!plain) {
          pending = undefined;
          if (key === 'r' && event.ctrlKey && !event.metaKey && !event.altKey && !event.shiftKey) {
            redo(view);
            return true;
          }
          return false;
        }

        const previous = pending;
        pending = undefined;
        switch (key) {
          case 'g':
            if (previous === 'g') cursorDocStart(view);
            else pending = 'g';
            return true;
          case 'G':
            place(view, state.doc.line(state.doc.lines).from);
            return true;
          case 'd':
            if (previous === 'd') deleteLine(view);
            else pending = 'd';
            return true;
          case 'h':
          case 'Backspace':
            if (head > line.from) cursorCharBackward(view);
            return true;
          case 'l': {
            const next = line.from + findClusterBreak(line.text, head - line.from);
            if (next < line.to) place(view, next);
            return true;
          }
          case 'j':
          case 'Enter': cursorLineDown(view); return true;
          case 'k': cursorLineUp(view); return true;
          case 'w': cursorGroupForwardWin(view); return true;
          case 'b': cursorGroupBackward(view); return true;
          case '0': place(view, line.from); return true;
          case '^': place(view, line.from + Math.max(0, line.text.search(/\S/))); return true;
          case '$': place(view, line.from + findClusterBreak(line.text, line.length, false)); return true;
          case 'x':
          case 'Delete':
            if (!state.selection.main.empty || head < line.to) deleteCharForward(view);
            return true;
          case 'u': undo(view); return true;
          case 'i':
          case 'a':
          case 'I':
          case 'A': {
            const next = key === 'a' ? line.from + findClusterBreak(line.text, head - line.from)
              : key === 'A' ? line.to : key === 'I' ? line.from + (/^[ \t]*/.exec(line.text)?.[0].length ?? 0) : head;
            place(view, next);
            setMode('Insert');
            return true;
          }
          case 'o':
          case 'O': {
            const indent = /^[ \t]*/.exec(line.text)![0];
            const from = key === 'o' ? line.to : line.from;
            const insert = key === 'o' ? '\n' + indent : indent + '\n';
            view.dispatch({ changes: { from, insert }, selection: { anchor: from + indent.length + (key === 'o' ? 1 : 0) },
              scrollIntoView: true, userEvent: 'input' });
            setMode('Insert');
            return true;
          }
          default: return key === 'Escape' || Array.from(key).length === 1;
        }
      },
    }),
  ]);
}
