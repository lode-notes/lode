import { t } from './i18n.svelte';
import { Prec, StateEffect, StateField } from '@codemirror/state';
import { EditorView, keymap, repositionTooltips, showTooltip } from '@codemirror/view';
import type { TooltipView } from '@codemirror/view';
import type { ClipboardChoice, ClipboardFormats } from './paste';
import { preferredPasteFormat, savePasteFormat } from './paste-formats';

export type PasteOptions = ClipboardFormats & { from: number; to: number; anchor: number; format: string };

let menuNumber = 0;

export function pasteOptionsMenu(
  choose: (view: EditorView, range: PasteOptions, choice: ClipboardChoice) => void,
  popupEnabled: () => boolean,
  setPopupEnabled: (enabled: boolean) => void,
) {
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
    dom.addEventListener('pointerdown', (event) => {
      if (event.target instanceof HTMLButtonElement) event.preventDefault();
    });
    const options = view.state.field(field);
    if (!options) return { dom };
    let remember = false;
    let selected: HTMLButtonElement | undefined;
    const buttons: HTMLButtonElement[] = [];
    const select = (choice?: ClipboardChoice) => {
      if (view.state.field(field) !== options) return;
      dismiss(view);
      if (!choice) return;
      if (remember && 'markdown' in choice && choice.id !== 'normal') savePasteFormat(options.kind, choice.id);
      choose(view, options, choice);
    };

    function button(label: string, run: () => void, option = false) {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = `${id}-${buttons.length}`;
      button.tabIndex = -1;
      button.textContent = label;
      if (option) {
        button.setAttribute('role', 'option');
        button.setAttribute('aria-selected', 'false');
      }
      button.onclick = run;
      buttons.push(button);
      return button;
    }

    function list(label: string) {
      const list = document.createElement('div');
      list.setAttribute('role', 'listbox');
      list.setAttribute('aria-label', label);
      return list;
    }

    function highlight(next: HTMLButtonElement) {
      selected = next;
      for (const button of buttons) {
        button.toggleAttribute('data-paste-selected', button === next);
        if (button.hasAttribute('aria-selected')) button.setAttribute('aria-selected', String(button === next));
      }
      view.contentDOM.setAttribute('aria-activedescendant', next.id);
      next.scrollIntoView({ block: 'nearest' });
    }

    const kind = { URL: 'URL', JSON: 'JSON', PDFs: t('PDFs'), text: t('text'), 'rich text': t('rich text'),
      tables: t('tables'), attachments: t('attachments') }[options.kind];
    const primary = list(t('Paste options'));
    primary.append(button(t('Keep current format'), () => select(), true));
    for (const choice of options.choices.filter((choice) => !choice.advanced && (choice.id !== 'normal' || options.format !== 'normal'))) {
      primary.append(button(choice.label, () => select(choice), true));
    }
    const advanced = document.createElement('div');
    advanced.className = 'paste-options-advanced';
    advanced.id = `${id}-advanced`;
    advanced.hidden = true;
    const disclosure = button(t('Advanced'), () => {
      advanced.hidden = !advanced.hidden;
      disclosure.setAttribute('aria-expanded', String(!advanced.hidden));
      if (advanced.hidden && selected && advanced.contains(selected)) highlight(disclosure);
      repositionTooltips(view);
    });
    disclosure.className = 'paste-options-disclosure';
    disclosure.setAttribute('aria-expanded', 'false');
    disclosure.setAttribute('aria-controls', advanced.id);
    const arrow = document.createElement('span');
    arrow.textContent = '▸';
    arrow.setAttribute('aria-hidden', 'true');
    disclosure.prepend(arrow);
    const alternatives = list(t('Advanced paste formats'));
    for (const choice of options.choices.filter((choice) => choice.advanced)) {
      alternatives.append(button(choice.label, () => select(choice), true));
    }
    if (alternatives.childElementCount) advanced.append(alternatives);
    const footer = document.createElement('div');
    footer.className = 'paste-options-footer';
    if (options.choices.some((choice) => 'markdown' in choice && choice.id !== 'normal')) {
      const rememberChoice = button(t('Remember next format for {kind}', { kind }), () => {
        remember = !remember;
        rememberChoice.setAttribute('aria-pressed', String(remember));
      });
      rememberChoice.setAttribute('aria-pressed', 'false');
      rememberChoice.title = t('Applies to text formats only');
      footer.append(rememberChoice);
    }
    if (preferredPasteFormat(options.kind)) footer.append(button(t('Reset default for {kind}', { kind }), () => {
      savePasteFormat(options.kind);
      dismiss(view);
    }));
    const note = document.createElement('p');
    const enabled = popupEnabled();
    note.textContent = enabled ? t('This popup opens after normal paste.') : t('Automatic paste options are off.');
    footer.append(note, button(enabled ? t('Turn off paste popup') : t('Turn on paste popup'), () => {
      dismiss(view);
      setPopupEnabled(!enabled);
    }));
    advanced.append(footer);
    dom.append(primary, disclosure, advanced);
    view.contentDOM.setAttribute('aria-controls', id);

    menu = {
      step(offset) {
        const visible = buttons.filter((button) => !button.closest('[hidden]'));
        const index = selected ? visible.indexOf(selected) : -1;
        highlight(visible[index < 0 ? (offset > 0 ? 0 : visible.length - 1) : (index + offset + visible.length) % visible.length]);
        return true;
      },
      choose() {
        if (!selected) return false;
        selected.click();
        return true;
      },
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
  return { extension, setOptions, dismiss, isOpen: (view: EditorView) => Boolean(view.state.field(field)) };
}
