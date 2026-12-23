import { ViewPlugin } from '@codemirror/view';
import type { EditorView } from '@codemirror/view';
import { getCM, Vim } from '@replit/codemirror-vim';
import type { ActionArgs, CodeMirrorV, vimState } from '@replit/codemirror-vim';

type PasteAction = (cm: CodeMirrorV, args: ActionArgs, mode: vimState) => void;
type VimRegister = ReturnType<ReturnType<typeof Vim.getRegisterController>['getRegister']>;
type ClipboardShape = { linewise: boolean; blockwise: boolean };
type VimPasteActions = {
  paste: PasteAction;
  continuePaste(cm: CodeMirrorV, args: ActionArgs, mode: vimState, text: string, shape: ClipboardShape): void;
};

let lastYank: (ClipboardShape & { text: string }) | undefined;
const editors = new WeakMap<EditorView, {
  enabled: () => boolean;
  paste: (actions: VimPasteActions, cm: CodeMirrorV, args: ActionArgs) => void;
}>();

// The engine calls actions as methods on its action table. Reuse its paste
// implementation for counts, cursor placement, and Visual selections.
Vim.defineAction('lodeClipboardPaste', function (this: VimPasteActions, cm, args, mode) {
  const clipboard = editors.get(cm.cm6);
  if (!clipboard?.enabled() || args.registerName) this.paste(cm, args, mode);
  else clipboard.paste(this, cm, args);
});

// Register before user mappings so a custom p or P binding still takes priority.
Vim.mapCommand('p', 'action', 'lodeClipboardPaste', { after: true, isEdit: true }, { isEdit: true });
Vim.mapCommand('P', 'action', 'lodeClipboardPaste', { after: false, isEdit: true }, { isEdit: true });

export function vimClipboard(enabled: () => boolean, onError: (error: unknown) => void) {
  return ViewPlugin.define((view) => {
    const cm = getCM(view);
    let yankBeforeKey: VimRegister | undefined;
    let request = 0;
    let virtualSelection: object | undefined;

    function beforeKey(event: { type?: string }) {
      if (event.type !== 'handleKey') return;
      // Register 0 is replaced on every unnamed yank, including an identical
      // yank after another app changed the clipboard.
      yankBeforeKey = enabled() ? Vim.getRegisterController().getRegister('0') : undefined;
      request++;
    }

    async function copyYank() {
      const previous = yankBeforeKey;
      yankBeforeKey = undefined;
      if (!previous || !enabled()) return;
      const yank = Vim.getRegisterController().getRegister('0');
      if (yank === previous) return;
      const copied = { text: yank.toString(), linewise: yank.linewise, blockwise: yank.blockwise };
      lastYank = copied;
      try {
        if (!navigator.clipboard) throw new Error('The system clipboard is unavailable.');
        await navigator.clipboard.writeText(copied.text);
      } catch (error) {
        if (lastYank === copied) lastYank = undefined;
        onError(error);
      }
    }

    async function paste(actions: VimPasteActions, cm: CodeMirrorV, args: ActionArgs) {
      // A Normal-mode command is invoked for each cursor in one virtual
      // selection. Read once and apply to all cursors when the text arrives.
      const multiple = cm.virtualSelectionMode() && !cm.state.vim.visualMode;
      if (multiple && virtualSelection === cm.virtualSelection) return;
      virtualSelection = multiple ? cm.virtualSelection : undefined;
      const current = ++request;
      const { doc, selection } = multiple
        ? { doc: view.state.doc, selection: cm.virtualSelection as typeof view.state.selection }
        : view.state;
      const { insertMode, visualMode, visualLine, visualBlock } = cm.state.vim;
      const canApply = () => {
        const mode = cm.state.vim;
        return current === request && enabled() && view.dom.isConnected && view.hasFocus
          && !view.state.readOnly && view.state.doc === doc && view.state.selection.eq(selection)
          && mode?.insertMode === insertMode && mode.visualMode === visualMode
          && mode.visualLine === visualLine && mode.visualBlock === visualBlock;
      };
      try {
        if (!navigator.clipboard) throw new Error('The system clipboard is unavailable.');
        const text = (await navigator.clipboard.readText()).replace(/\r\n?/g, '\n');
        if (!text || !canApply()) return;
        const shape = lastYank?.text === text ? lastYank : { linewise: text.endsWith('\n'), blockwise: false };
        cm.operation(() => {
          if (cm.curOp) cm.curOp.isVimOp = true;
          const put = () => actions.continuePaste(cm, args, cm.state.vim, text, shape);
          if (multiple) cm.forEachSelection(put);
          else put();
        }, true);
      } catch (error) {
        if (canApply()) onError(error);
      }
    }

    editors.set(view, { enabled, paste });
    cm?.on('inputEvent', beforeKey);
    cm?.on('vim-keypress', copyYank);
    return {
      destroy() {
        request++;
        editors.delete(view);
        cm?.off('inputEvent', beforeKey);
        cm?.off('vim-keypress', copyYank);
      },
    };
  });
}
