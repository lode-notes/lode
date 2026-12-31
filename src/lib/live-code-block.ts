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

let nextLanguagePickerId = 0;

class LiveCodeBlock extends WidgetType {
  constructor(readonly block: Block, readonly canEdit: () => boolean) { super(); }

  toDOM(view: EditorView) {
    const doc = view.dom.ownerDocument;
    const panel = doc.createElement('div');
    panel.className = 'markdown-code-block cm-live-code-panel';
    panel.dir = 'ltr';
    const toolbar = doc.createElement('div');
    toolbar.className = 'cm-live-code-toolbar';
    const picker = doc.createElement('div');
    picker.className = 'cm-live-code-language';
    const language = doc.createElement('input');
    language.type = 'text';
    language.autocomplete = 'off';
    language.spellcheck = false;
    language.setAttribute('autocapitalize', 'off');
    language.setAttribute('role', 'combobox');
    language.setAttribute('aria-label', t('Code language'));
    language.setAttribute('aria-autocomplete', 'list');
    language.setAttribute('aria-expanded', 'false');
    const options = doc.createElement('div');
    options.id = `cm-code-languages-${++nextLanguagePickerId}`;
    options.setAttribute('role', 'listbox');
    options.setAttribute('aria-label', t('Code language'));
    options.hidden = true;
    language.setAttribute('aria-controls', options.id);
    picker.append(language, options);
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
    toolbar.append(picker, copy, status);
    body.append(mirror, input);
    panel.append(toolbar, body);

    let block = this.block;
    const plainText = t('Plain text');
    const selectedLanguage = () => block.language || 'plaintext';
    const languageLabel = (name: string) => name === 'plaintext' ? plainText : name;
    let activeOption = -1;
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
      const languageChanged = next.language !== block.language;
      block = next;
      if (input.value !== block.source && (!composing || changed)) {
        const { selectionStart, selectionEnd, selectionDirection } = input;
        input.value = block.source;
        input.setSelectionRange(selectionStart, selectionEnd, selectionDirection);
      }
      if (options.hidden || languageChanged) closeLanguages();
      highlight();
    };
    const allowed = () => !view.state.readOnly && this.canEdit() && panel.isConnected;
    const closeLanguages = () => {
      options.hidden = true;
      language.setAttribute('aria-expanded', 'false');
      language.removeAttribute('aria-activedescendant');
      language.value = languageLabel(selectedLanguage());
    };
    const chooseLanguage = (selected: string) => {
      closeLanguages();
      if (!allowed() || selected === selectedLanguage()) return;
      const from = block.start + block.label;
      view.dispatch({ changes: { from, to: from + block.language.length, insert: selected },
        annotations: isolateHistory.of('full'), userEvent: 'input.code.language' });
    };
    const activateOption = (index: number) => {
      options.children[activeOption]?.classList.remove('is-active');
      activeOption = index;
      const option = options.children[index];
      if (option) {
        option.classList.add('is-active');
        language.setAttribute('aria-activedescendant', option.id);
        option.scrollIntoView({ block: 'nearest' });
      } else {
        language.removeAttribute('aria-activedescendant');
      }
    };
    const showLanguages = (query = '') => {
      if (!allowed()) return;
      query = query.trim().toLowerCase();
      const selected = selectedLanguage();
      const matches = codeLanguages.filter(({ name, aliases }) => name !== 'plaintext'
        && (name.includes(query) || aliases.some((alias) => alias.includes(query))));
      const names = ['plaintext', ...matches.map(({ name }) => name)];
      if (selected !== 'plaintext' && !codeLanguages.some(({ name }) => name === selected) && selected.toLowerCase().includes(query)) {
        names.splice(1, 0, selected);
      }
      options.replaceChildren(...names.map((name, index) => {
        const option = doc.createElement('div');
        option.id = `${options.id}-${index}`;
        option.setAttribute('role', 'option');
        option.setAttribute('aria-selected', String(name === selected));
        option.textContent = languageLabel(name);
        option.onmousedown = (event) => event.preventDefault();
        option.onclick = () => chooseLanguage(name);
        return option;
      }));
      options.hidden = false;
      language.setAttribute('aria-expanded', 'true');
      options.scrollTop = 0;
      const bounds = language.getBoundingClientRect();
      const viewport = view.scrollDOM.getBoundingClientRect();
      const above = bounds.top - Math.max(0, viewport.top);
      const below = Math.min(doc.documentElement.clientHeight, viewport.bottom) - bounds.bottom;
      const openAbove = below < 240 && above > below;
      options.classList.toggle('opens-above', openAbove);
      options.style.maxHeight = `${Math.max(40, Math.min(240, (openAbove ? above : below) - 4))}px`;
      const exact = names.findIndex((name) => name.toLowerCase() === query);
      const alias = matches.find(({ aliases }) => aliases.includes(query));
      let initial = exact;
      if (initial < 0 && alias) initial = names.indexOf(alias.name);
      if (initial < 0 && query && plainText.toLowerCase().includes(query)) initial = 0;
      if (initial < 0 && query && names.length > 1) initial = 1;
      activateOption(initial);
    };
    const openLanguages = () => {
      if (!options.hidden) return;
      showLanguages();
      language.select();
    };
    language.onfocus = openLanguages;
    language.onclick = openLanguages;
    language.onblur = closeLanguages;
    language.oninput = () => {
      if (allowed()) showLanguages(language.value);
      else closeLanguages();
    };
    language.onkeydown = (event) => {
      if (event.isComposing) return;
      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        openLanguages();
        const count = options.children.length;
        const next = event.key === 'ArrowDown' ? activeOption + 1 : activeOption < 0 ? count - 1 : activeOption - 1;
        activateOption(Math.max(0, Math.min(count - 1, next)));
      } else if (!options.hidden && (event.key === 'Enter' || event.key === 'Escape')) {
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Enter' && activeOption >= 0) (options.children[activeOption] as HTMLElement).click();
        else closeLanguages();
      }
    };
    sync(block);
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
      if (event.isComposing || !allowed() || (event.target === language && !options.hidden)) return;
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
