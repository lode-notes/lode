import { Prec, StateEffect, StateField } from '@codemirror/state';
import { EditorView, keymap, showTooltip } from '@codemirror/view';
import type { TooltipView } from '@codemirror/view';
import type { ClipboardChoice } from './paste';

type PasteOptions = { from: number; to: number; anchor: number; choices: ClipboardChoice[] };

let menuNumber = 0;

export function pasteOptionsMenu(choose: (view: EditorView, range: { from: number; to: number }, choice: ClipboardChoice) => void) {
  const id = `paste-options-${++menuNumber}`;
  const setOptions = StateEffect.define<PasteOptions | undefined>();
  const field = StateField.define<PasteOptions | undefined>({
    create: () => undefined,
    update(previous, transaction) {
      const effect = transaction.effects.find((effect) => effect.is(setOptions));
      if (effect) return effect.value;
      if (!transaction.docChanged && (!transaction.selection || transaction.selection.eq(transaction.startState.selection))) return previous;
    },
    provide: (field) => showTooltip.from(field, (options) => options ? { pos: options.anchor, create } : null),
  });
  let menu: { step: (offset: number) => boolean; choose: () => boolean } | undefined;

  function dismiss(view: EditorView) {
    if (!view.state.field(field)) return false;
    view.dispatch({ effects: setOptions.of(undefined) });
    return true;
  }

  function create(view: EditorView): TooltipView {
    const document = view.dom.ownerDocument;
    const dom = document.createElement('div');
    dom.className = 'paste-options-menu';
    dom.id = id;
    dom.setAttribute('role', 'listbox');
    dom.setAttribute('aria-label', 'Paste options');
    dom.addEventListener('pointerdown', (event) => {
      if (event.target instanceof HTMLButtonElement) event.preventDefault();
    });
    const options = view.state.field(field);
    if (!options) return { dom };
    const select = (index: number) => {
      if (view.state.field(field) !== options || index < 0) return false;
      dismiss(view);
      const choice = options.choices[index - 1];
      if (choice) choose(view, options, choice);
      return true;
    };
    let selected = -1;
    const buttons = ['Keep current format', ...options.choices.map(({ label }) => label)].map((label, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = `${id}-${index}`;
      button.tabIndex = -1;
      button.textContent = label;
      button.setAttribute('role', 'option');
      button.setAttribute('aria-selected', 'false');
      button.onclick = () => select(index);
      return button;
    });
    dom.append(...buttons);
    view.contentDOM.setAttribute('aria-controls', id);

    menu = {
      step(offset) {
        if (selected < 0) selected = offset > 0 ? 0 : buttons.length - 1;
        else selected = (selected + offset + buttons.length) % buttons.length;
        buttons.forEach((button, index) => button.setAttribute('aria-selected', String(selected === index)));
        view.contentDOM.setAttribute('aria-activedescendant', buttons[selected].id);
        buttons[selected].scrollIntoView({ block: 'nearest' });
        return true;
      },
      choose: () => select(selected),
    };
    return { dom, offset: { x: 0, y: 5 }, destroy() {
      menu = undefined;
      if (view.contentDOM.getAttribute('aria-controls') === id) view.contentDOM.removeAttribute('aria-controls');
      if (view.contentDOM.getAttribute('aria-activedescendant')?.startsWith(`${id}-`)) view.contentDOM.removeAttribute('aria-activedescendant');
    } };
  }

  const extension = [
    field,
    EditorView.focusChangeEffect.of((state, focused) => !focused && state.field(field) ? setOptions.of(undefined) : null),
    Prec.highest(keymap.of([
      { key: 'ArrowDown', run: (view) => !view.composing && (menu?.step(1) ?? false) },
      { key: 'ArrowUp', run: (view) => !view.composing && (menu?.step(-1) ?? false) },
      { key: 'Enter', run: (view) => !view.compositionStarted && (menu?.choose() ?? false) },
      { key: 'Escape', run: (view) => !view.compositionStarted && dismiss(view) },
    ])),
  ];
  return { extension, setOptions, dismiss };
}
