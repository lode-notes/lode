import { Prec } from '@codemirror/state';
import { EditorView, ViewPlugin } from '@codemirror/view';
import { getCM, Vim, vim } from '@replit/codemirror-vim';
import { vimClipboard } from './vim-clipboard';
import { parseVimMappings } from './vim-mappings';
import { mapVimNavigation, registerVimCodeNavigation } from './vim-code-navigation';

registerVimCodeNavigation();

export type VimMode = 'Normal' | 'Insert' | 'Replace' | 'Visual' | 'Visual Line' | 'Visual Block';

export function installVimMappings(text?: string) {
  const { mappings = [] } = parseVimMappings(text);
  // The engine shares one mapping table across all editor panes.
  for (const { mode, from, to } of mappings) {
    if (!mapVimNavigation(from, to, mode)) Vim.noremap(from, to, mode);
  }
  return () => {
    for (const { mode, from } of mappings) Vim.unmap(from, mode);
  };
}

export function vimClaimsShortcut(view: EditorView, event: KeyboardEvent, mappings?: string) {
  const cm = getCM(view);
  const state = cm?.state.vim;
  if (!state || event.isComposing || view.compositionStarted || event.getModifierState('AltGraph')) return false;
  if (event.target !== view.contentDOM) {
    return event.key === 'Escape' && event.target instanceof Element && view.dom.contains(event.target) &&
      !!event.target.closest('.cm-vim-panel');
  }
  const key = Vim.vimKeyFromEvent(event, state);
  if (!key) return false;
  const { inputState, insertMode, visualMode } = state;
  if (key === '<Esc>') return insertMode || visualMode || !!inputState.operator || inputState.keyBuffer.length > 0;
  if (key === '<Ins>' || (!insertMode && /^<C-[fpy]>$/.test(key))) return true;
  if (!mappings || key.length === 1) return false;
  const mode = inputState.operator ? 'operatorPending' : insertMode ? 'insert' : visualMode ? 'visual' : 'normal';
  const sequence = inputState.keyBuffer.join('').replace(/^[1-9]\d*/, '') + key;
  return parseVimMappings(mappings).mappings?.some((entry) => entry.mode === mode && entry.from.startsWith(sequence)) ?? false;
}

export function vimKeys(onMode: (mode: VimMode) => void, clipboardEnabled: () => boolean, onError: (error: unknown) => void) {
  return Prec.highest([
    vim(),
    vimClipboard(clipboardEnabled, onError),
    EditorView.inputHandler.of((view) => getCM(view)?.state.vim?.insertMode === false),
    ViewPlugin.define((view) => {
      const cm = getCM(view);
      function modeChanged({ mode, subMode }: { mode: string; subMode?: string }) {
        if (mode === 'visual') {
          onMode(subMode === 'linewise' ? 'Visual Line' : subMode === 'blockwise' ? 'Visual Block' : 'Visual');
        } else {
          onMode(mode === 'insert' ? 'Insert' : mode === 'replace' ? 'Replace' : 'Normal');
        }
      }
      cm?.on('vim-mode-change', modeChanged);
      return {
        update(update) {
          const state = cm?.state.vim;
          // The Vim engine retains block mode for the multiple cursors produced by block edits.
          if (state?.wasInVisualBlock && !state.visualBlock && update.selectionSet && update.state.selection.ranges.length === 1) {
            state.wasInVisualBlock = false;
          }
        },
        destroy: () => cm?.off('vim-mode-change', modeChanged),
      };
    }),
  ]);
}
