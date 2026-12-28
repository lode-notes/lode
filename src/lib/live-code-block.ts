import { isolateHistory, redo, undo } from '@codemirror/commands';
import type { ChangeSpec, EditorState } from '@codemirror/state';
import { WidgetType, type EditorView } from '@codemirror/view';
import type { SyntaxNode } from '@lezer/common';
import { t } from './i18n.svelte';
import { codeLanguages, highlightCode } from './markdown';
import { pluginRendererReference } from './plugin-render';

export function liveCodeBlock(state: EditorState, node: SyntaxNode, canEdit: () => boolean) {
  const [open, close] = node.getChildren('CodeMark');
  if (!open || !close || node.to - node.from > 128 * 1024) return;
  const opening = state.doc.lineAt(open.from);
  if (opening.from !== open.from) return;
  const closing = state.doc.lineAt(close.from);
  const info = state.sliceDoc(open.to, opening.to);
  if (info.trim().toLowerCase() === 'mermaid' || pluginRendererReference(info.trim())) return;
  const label = /^\s*/.exec(info)![0].length;
  const language = info.slice(label).split(/\s/, 1)[0];
  const body = opening.to + 1 - opening.from;
  const end = closing.from - opening.from;
  return new LiveCodeBlock({
    start: opening.from, body, end, source: state.sliceDoc(opening.from + body, opening.from + Math.max(body, end - 1)),
    language, label: open.to - opening.from + label, fence: state.sliceDoc(open.from, open.to),
    close: close.from - opening.from, closeLength: close.to - close.from,
  }, canEdit);
}

type Block = {
  start: number; body: number; end: number; source: string; language: string; label: number;
  fence: string; close: number; closeLength: number;
};

function codeChange(block: Block, text: string): ChangeSpec[] {
  // Send only the changed span so caret mapping and history grouping work like note typing.
  const old = block.source;
  let from = 0;
  let to = old.length;
  let end = text.length;
  while (from < to && from < end && old[from] === text[from]) from++;
  while (from < to && from < end && old[to - 1] === text[end - 1]) { to--; end--; }
  const body = block.start + block.body;
  const insert = text.slice(from, end) + (block.body === block.end && text ? '\n' : '');
  const changes: ChangeSpec[] = [{ from: body + from, to: body + to, insert }];

  // A pasted delimiter belongs to the code. Lengthen the surrounding fence if needed.
  const candidates = block.fence[0] === '`' ? /^ {0,3}(`{3,})[ \t]*$/gm : /^ {0,3}(~{3,})[ \t]*$/gm;
  let length = block.fence.length;
  for (const match of text.matchAll(candidates)) length = Math.max(length, match[1].length + 1);
  if (length > block.fence.length) {
    const fence = block.fence[0].repeat(length);
    changes.unshift({ from: block.start, to: block.start + block.fence.length, insert: fence });
    if (length > block.closeLength) {
      changes.push({ from: block.start + block.close, to: block.start + block.close + block.closeLength, insert: fence });
    }
  }
  return changes;
}

type Panel = HTMLElement & { sync(block: Block): void };

class LiveCodeBlock extends WidgetType {
  constructor(readonly block: Block, readonly canEdit: () => boolean) { super(); }

  toDOM(view: EditorView) {
    const doc = view.dom.ownerDocument;
    const panel = doc.createElement('div');
    panel.className = 'markdown-code-block cm-live-code-panel';
    panel.dir = 'ltr';
    const toolbar = doc.createElement('div');
    toolbar.className = 'cm-live-code-toolbar';
    const language = doc.createElement('select');
    language.setAttribute('aria-label', t('Code language'));
    for (const name of codeLanguages) language.add(new Option(name === 'plaintext' ? t('Plain text') : name, name));
    const copy = doc.createElement('button');
    copy.type = 'button';
    copy.textContent = t('Copy code');
    const status = doc.createElement('span');
    status.setAttribute('role', 'status');
    const body = doc.createElement('div');
    body.className = 'cm-live-code-body';
    const mirror = doc.createElement('pre');
    mirror.setAttribute('aria-hidden', 'true');
    const input = doc.createElement('textarea');
    input.wrap = 'off';
    input.spellcheck = false;
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('aria-label', t('Code block'));
    input.rows = Math.min(12, Math.max(2, this.block.source.split('\n', 12).length));
    toolbar.append(language, copy, status);
    body.append(mirror, input);
    panel.append(toolbar, body);

    let block = this.block;
    let extra: HTMLOptionElement | undefined;
    let composing = false;
    let paintedText: string | undefined;
    let paintedLanguage: string | undefined;
    const scroll = () => { mirror.style.transform = `translate(${-input.scrollLeft}px, ${-input.scrollTop}px)`; };
    const highlight = () => {
      if (paintedText !== input.value || paintedLanguage !== block.language) {
        paintedText = input.value;
        paintedLanguage = block.language;
        mirror.innerHTML = highlightCode(paintedText, paintedLanguage);
      }
      scroll();
    };
    const sync = (next: Block) => {
      const changed = next.source !== block.source || next.language !== block.language;
      block = next;
      if (input.value !== block.source && (!composing || changed)) {
        const { selectionStart, selectionEnd, selectionDirection } = input;
        input.value = block.source;
        input.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
      }
      const selected = block.language || 'plaintext';
      if (language.value !== selected) {
        extra?.remove();
        extra = codeLanguages.includes(selected) ? undefined : new Option(selected, selected);
        if (extra) language.add(extra, 0);
        language.value = selected;
      }
      highlight();
    };
    sync(block);
    const allowed = () => !view.state.readOnly && this.canEdit() && panel.isConnected;
    const save = () => {
      if (allowed() && block.source !== input.value) {
        view.dispatch({ changes: codeChange(block, input.value), userEvent: 'input.code' });
      }
      if (panel.isConnected) sync(block);
    };
    input.onscroll = scroll;
    input.addEventListener('compositionstart', () => { composing = true; });
    input.addEventListener('compositionend', () => { composing = false; save(); });
    input.oninput = () => { if (composing) highlight(); else save(); };
    language.onchange = () => {
      const selected = language.value;
      if (allowed() && selected !== block.language) {
        const from = block.start + block.label;
        view.dispatch({ changes: { from, to: from + block.language.length, insert: selected },
          annotations: isolateHistory.of('full'), userEvent: 'input.code.language' });
      }
      if (panel.isConnected) sync(block);
    };
    copy.onclick = async () => {
      try {
        await navigator.clipboard.writeText(block.source);
        status.textContent = t('Copied');
      } catch { status.textContent = t('Copy failed'); }
    };
    input.onbeforeinput = (event) => {
      const { inputType } = event as InputEvent;
      if (inputType !== 'historyUndo' && inputType !== 'historyRedo') return;
      event.preventDefault();
      if (allowed()) (inputType === 'historyUndo' ? undo : redo)(view);
    };
    panel.onkeydown = (event) => {
      if (event.isComposing || !allowed()) return;
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === 'z' || key === 'y')) {
        event.preventDefault();
        event.stopPropagation();
        (key === 'y' || event.shiftKey ? redo : undo)(view);
      } else if (key === 'escape') {
        event.preventDefault();
        event.stopPropagation();
        view.dispatch({ selection: { anchor: block.start + block.body + input.selectionStart } });
        view.focus();
      }
    };
    return Object.assign(panel, { sync });
  }

  updateDOM(dom: HTMLElement) {
    (dom as Panel).sync(this.block);
    return true;
  }
}
