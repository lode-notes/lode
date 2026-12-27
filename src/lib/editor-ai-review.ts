import { foldedRanges, unfoldEffect } from '@codemirror/language';
import { Prec, StateEffect, StateField, type Range } from '@codemirror/state';
import { Decoration, EditorView, WidgetType, keymap, type DecorationSet } from '@codemirror/view';
import { diffWordsWithSpace } from 'diff';
import { t } from './i18n.svelte';

const setReview = StateEffect.define<DecorationSet | null>();
export const aiReview = StateField.define<DecorationSet | null>({
  create: () => null,
  update(previous, transaction) {
    const effect = transaction.effects.find((effect) => effect.is(setReview));
    if (effect) return effect.value;
    return transaction.docChanged || !transaction.startState.selection.eq(transaction.newSelection) ? null : previous;
  },
  provide: (field) => EditorView.decorations.from(field, (review) => review ?? Decoration.none),
});

export function clearAiReview(view: EditorView) {
  if (!view.state.field(aiReview, false)) return false;
  view.dispatch({ effects: setReview.of(null) });
  return true;
}

class ReviewText extends WidgetType {
  constructor(readonly text: string, readonly removed = false) { super(); }
  get lineBreaks() { return this.text.split('\n').length - 1; }
  toDOM(view: EditorView) {
    const span = view.dom.ownerDocument.createElement('span');
    span.className = this.removed ? 'cm-ai-removed' : 'cm-ai-added';
    span.textContent = this.text;
    span.title = this.removed ? t('Proposed deletion') : t('Proposed insertion');
    return span;
  }
}

class ReviewActions extends WidgetType {
  constructor(readonly finish: (accept: boolean) => void) { super(); }
  toDOM(view: EditorView) {
    const doc = view.dom.ownerDocument;
    const group = doc.createElement('span');
    group.className = 'cm-ai-review-actions';
    group.setAttribute('role', 'group');
    group.setAttribute('aria-label', t('Review AI replacement'));
    for (const [accept, label] of [[true, t('Accept')], [false, t('Discard')]] as const) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'secondary';
      button.textContent = label;
      button.onclick = () => this.finish(accept);
      group.append(button);
    }
    group.onkeydown = (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      this.finish(false);
    };
    return group;
  }
}

const reviewTheme = EditorView.baseTheme({
  '.cm-ai-removed': { backgroundColor: 'color-mix(in srgb, var(--danger, #c84049) 23%, transparent)', textDecoration: 'line-through' },
  '.cm-ai-added': { backgroundColor: 'color-mix(in srgb, #369659 27%, transparent)', textDecoration: 'underline', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  '.cm-ai-review-actions': { display: 'inline-flex', gap: '.2rem', marginInlineEnd: '.4rem', verticalAlign: 'middle' },
  '.cm-ai-review-actions button': { fontSize: '.8em', padding: '.1em .4em' },
});

const reviewKeys = Prec.high(keymap.of([
  { key: 'Escape', run: clearAiReview },
  { key: 'Tab', run(view) {
    const button = view.contentDOM.querySelector<HTMLButtonElement>('.cm-ai-review-actions button');
    if (!button) return false;
    button.focus();
    return true;
  } },
]));

export function showAiReview(view: EditorView, from: number, to: number, proposed: string, apply: () => void) {
  const original = view.state.doc.sliceString(from, to);
  if (original === proposed) return false;
  const parts = diffWordsWithSpace(original, proposed, { maxEditLength: 512, timeout: 100 })
    ?? [{ value: original, removed: true }, { value: proposed, added: true }];
  const actions = new ReviewActions((accept) => {
    if (view.state.field(aiReview, false) !== review) return;
    clearAiReview(view);
    if (accept) apply();
    view.focus();
  });
  const ranges: Range<Decoration>[] = [Decoration.widget({ widget: actions, side: -1 }).range(from)];
  let offset = from;
  for (const part of parts) {
    if (part.added) {
      if (part.value) ranges.push(Decoration.widget({ widget: new ReviewText(part.value), side: 1 }).range(offset));
    } else {
      const end = offset + part.value.length;
      if (part.removed && end > offset) {
        ranges.push(Decoration.mark({ class: 'cm-ai-removed', attributes: { title: t('Proposed deletion') } }).range(offset, end));
        if (part.value === '\n') ranges.push(Decoration.widget({ widget: new ReviewText('↵', true), side: -1 }).range(offset));
      }
      offset = end;
    }
  }
  const review = Decoration.set(ranges, true);
  const effects: StateEffect<unknown>[] = [setReview.of(review), EditorView.scrollIntoView(from)];
  foldedRanges(view.state).between(from, to, (start, end) => {
    if (start < to && end > from) effects.push(unfoldEffect.of({ from: start, to: end }));
  });
  if (view.state.field(aiReview, false) === undefined) {
    effects.unshift(StateEffect.appendConfig.of([aiReview, reviewTheme, reviewKeys]));
  }
  view.dispatch({ selection: { anchor: from, head: to }, effects });
  return true;
}
