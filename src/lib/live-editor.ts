import { ChangeSet, EditorState, Facet, RangeSet, StateEffect, StateField } from '@codemirror/state';
import type { ChangeSpec, Range, Text } from '@codemirror/state';
import { Decoration, EditorView, GutterMarker, ViewPlugin, WidgetType, gutterLineClass, keymap, showTooltip } from '@codemirror/view';
import type { DecorationSet, Tooltip, ViewUpdate } from '@codemirror/view';
import { foldEffect, foldable, foldedRanges, syntaxTree, unfoldEffect } from '@codemirror/language';
import { isolateHistory } from '@codemirror/commands';
import { aiReview } from './editor-ai-review';
import { mediaKind } from './attachments';
import { noteFootnotes, pageBreakMarker, queryMarker, renderMarkdown, renderMarkdownInline, wikiSyntax } from './markdown';
import { imageAlignmentAt } from './image-alignment';
import type { NoteFootnote } from './markdown';
import { displayMathAt } from './markdown-math';
import { t } from './i18n.svelte';
import { emptyMarkdownSerializers, emptyMarkdownSyntax, planningBoardName, pluginInlineAt, withMarkdownSerializers, withMarkdownSyntax } from './plugin-markdown';
import type { MarkdownSerializer, MarkdownSyntaxRule } from './plugin-markdown';
import { calloutHeader, followRenderedFootnote } from './markdown-obsidian';
import { textAttributeAppearance, textAttributeSuffixAt } from './markdown-text-attributes';
import type { TextAttributes } from './markdown-text-attributes';
import { contextLink, tagPageGesture } from './context-menu';
import { dragTag } from './note-tags';
import { isTableMetadataComment } from './markdown-table-formulas';
import { readTable, tableCellPosition } from './markdown-tables';
import { focusLiveTableCell, LiveTableWidget } from './live-table';
import { liveCodeBlock } from './live-code-block';
import type { TableRendering } from './live-table';
import { taskCheckboxOffset, taskMarkerChange, taskPlanningComment } from './markdown-tasks';
import { externalUrl } from './paths';
import type { VaultLink } from './paths';
import { frontmatter, frontmatterOpening, frontmatterClosing } from './frontmatter';
import { listGuideOffsets, orderedItemLabel } from './list-subtree';
import { isOrderedListDirective } from './ordered-list-style';
import type { OrderedListMarker } from './ordered-list-style';
import type { PluginTaskEdit } from '@lode/plugin-sdk';
import { markdownSnapshot } from './editor-text';
import { footnoteDefinitionChange } from './note-insertions';
import type { FootnotePlacement } from './footnote-placement';

export { markdownEditor } from './markdown-syntax';

export const liveHeadingColors = Facet.define<ReadonlyMap<number, string>>();
export const liveListPattern = Facet.define<readonly OrderedListMarker[]>();
export const liveFoldArrows = Facet.define<boolean, boolean>({ combine: (values) => values.includes(true) });
interface PluginMarkdownRendering {
  rules: readonly MarkdownSyntaxRule[];
  serializers: readonly MarkdownSerializer[];
}
const defaultPluginRendering: PluginMarkdownRendering = { rules: emptyMarkdownSyntax, serializers: emptyMarkdownSerializers };
export const livePluginMarkdown = Facet.define<PluginMarkdownRendering, PluginMarkdownRendering>({
  combine: (inputs) => inputs[0] ?? defaultPluginRendering,
});

const focusEffect = StateEffect.define<boolean>();
const focusState = StateField.define({
  create: () => false,
  update: (previous, transaction) => transaction.effects.find((effect) => effect.is(focusEffect))?.value ?? previous,
});

function scanFrontmatter({ doc }: EditorState) {
  const first = doc.line(1);
  if (doc.lines === 1 || !frontmatterOpening.test(first.text + '\n')) {
    return { end: 0, through: first.to };
  }
  let from = first.to + 1;
  const lines = doc.iterLines(2);
  while (!lines.next().done) {
    const line = lines.value;
    const close = frontmatterClosing.exec(from + line.length < doc.length ? line + '\n' : line);
    if (close) {
      const end = from + close.index + close[0].length;
      // A close matched at end of line without consuming a newline depends on the next character or EOF.
      const through = close[0].endsWith('\n') ? end - 1 : end;
      return { end: frontmatter(doc.sliceString(0, through + 1))?.end ?? 0, through };
    }
    from += line.length + 1;
  }
  return { end: 0, through: doc.length };
}

const frontmatterBoundary = StateField.define({
  create: scanFrontmatter,
  update: (previous, transaction) => transaction.docChanged && transaction.changes.touchesRange(0, previous.through)
    ? scanFrontmatter(transaction.state) : previous,
});

const hide = Decoration.replace({});
const deactivate = Decoration.mark({ class: 'cm-live-syntax' });
const highlight = Decoration.mark({ class: 'cm-live-highlight' });
const quote = Decoration.line({ class: 'cm-live-quote' });
const listGuide = Decoration.mark({ class: 'cm-live-list-guide' });
// Keep the marker in the editable text while the caret is on the item.
const editingBullet = Decoration.mark({ class: 'cm-live-glyph cm-live-editing-bullet' });
const code = Decoration.line({ class: 'cm-live-code-line' });
const setextRule = Decoration.line({ class: 'cm-live-setext-rule' });
const headingName = /^(ATX|Setext)Heading([1-6])$/;
const headingGutter = new class extends GutterMarker {
  elementClass = 'cm-heading-gutter';
}();

class HeadingFold extends WidgetType {
  constructor(readonly range: { from: number; to: number }, readonly folded: boolean, readonly list = false) { super(); }
  eq(other: HeadingFold) {
    return this.list === other.list && this.folded === other.folded && this.range.from === other.range.from && this.range.to === other.range.to;
  }
  toDOM(view: EditorView) {
    const button = view.dom.ownerDocument.createElement('button');
    button.type = 'button';
    button.onmousedown = (event) => event.preventDefault();
    this.updateDOM(button, view);
    return button;
  }
  updateDOM(button: HTMLButtonElement, view: EditorView) {
    const label = this.list ? (this.folded ? t('Expand') : t('Collapse')) : this.folded ? t('Expand section') : t('Collapse section');
    button.className = `fold-marker ${this.list ? 'cm-list-fold' : 'cm-heading-fold'}${this.folded ? ' is-folded' : ''}`;
    button.title = label;
    button.setAttribute('aria-label', label);
    button.setAttribute('aria-expanded', String(!this.folded));
    button.onclick = () => view.dispatch({ effects: (this.folded ? unfoldEffect : foldEffect).of(this.range) });
    return true;
  }
}

class Glyph extends WidgetType {
  constructor(readonly label: string, readonly ordered = false) { super(); }
  eq(other: Glyph) { return this.label === other.label && this.ordered === other.ordered; }
  toDOM() {
    const span = document.createElement('span');
    span.textContent = this.label;
    if (!this.ordered) {
      span.className = 'cm-live-glyph';
      span.setAttribute('aria-hidden', 'true');
    }
    return span;
  }
}

export function setEditorTask(view: EditorView, offset: number, checked: boolean, taskEdit?: PluginTaskEdit) {
  if (view.state.readOnly || view.compositionStarted || offset < 1 || offset + 2 > view.state.doc.length) return false;
  const marker = view.state.sliceDoc(offset - 1, offset + 2);
  const change = taskMarkerChange(marker, offset, checked);
  if (!change) return false;
  const changes = taskEdit?.(view.state.doc.toString(), offset, checked ? 'done' : 'todo') ?? [change];
  if (!changes.length) return false;
  view.dispatch({ changes, annotations: isolateHistory.of('full'), userEvent: 'input.task' });
  return true;
}

type SetTask = (view: EditorView, offset: number, checked: boolean) => boolean;

class TaskCheckbox extends WidgetType {
  constructor(readonly offset: number, readonly checked: boolean, readonly setTask: SetTask, readonly disabled: boolean) { super(); }
  eq(other: TaskCheckbox) { return this.offset === other.offset && this.checked === other.checked && this.disabled === other.disabled; }
  toDOM(view: EditorView) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'cm-live-task';
    input.setAttribute('aria-label', t('Task complete'));
    input.dataset.taskOffset = String(this.offset);
    input.checked = input.defaultChecked = this.checked;
    input.disabled = view.state.readOnly;
    input.addEventListener('change', () => {
      if (!this.setTask(view, this.offset, input.checked)) input.checked = input.defaultChecked;
    });
    return input;
  }
  updateDOM(input: HTMLElement) {
    if (!(input instanceof HTMLInputElement) || taskCheckboxOffset(input) !== this.offset) return false;
    input.disabled = this.disabled;
    input.checked = input.defaultChecked = this.checked;
    return true;
  }
}

function selectionTouches(state: EditorState, from: number, to: number) {
  return !state.readOnly && state.selection.ranges.some((range) => range.from <= to && range.to >= from);
}

interface FootnoteOrigin {
  definition: number;
  reference: number;
}
const footnoteJump = StateEffect.define<FootnoteOrigin>();
const offerFootnoteEdit = StateEffect.define<(FootnoteOrigin & { pos: number }) | undefined>();
const setFootnotes = StateEffect.define<readonly NoteFootnote[]>();
const noFootnotes: readonly NoteFootnote[] = [];
const footnoteRules = (state: EditorState) => state.facet(livePluginMarkdown).rules;
const footnoteState = StateField.define<{ notes: readonly NoteFootnote[]; origin?: FootnoteOrigin }>({
  create: () => ({ notes: noFootnotes }),
  update(previous, transaction) {
    if (transaction.docChanged) {
      // Parsed ranges belong to the old document. Only the chosen backlink tracks edits.
      const last = previous.origin;
      return {
        notes: noFootnotes,
        origin: last && {
          definition: transaction.changes.mapPos(last.definition, 1),
          reference: transaction.changes.mapPos(last.reference, 1),
        },
      };
    }
    const notes = footnoteRules(transaction.startState) !== footnoteRules(transaction.state) ? noFootnotes
      : transaction.effects.find((effect) => effect.is(setFootnotes))?.value ?? previous.notes;
    const origin = transaction.effects.find((effect) => effect.is(footnoteJump))?.value;
    return notes === previous.notes && !origin ? previous : { notes, origin: origin ?? previous.origin };
  },
});

export function editorFootnoteNotes(state: EditorState) {
  return state.field(footnoteState, false)?.notes ?? noFootnotes;
}

function namedFootnoteMarkers(doc: Text, from: number, to: number) {
  const start = doc.lineAt(from).from;
  const lines = doc.sliceString(start, doc.lineAt(to).to);
  return Array.from(lines.matchAll(/\[\^[^\]\s]+\]/g), (match) => ({ from: start + match.index, to: start + match.index + match[0].length }));
}

export function automaticFootnotes(placement: () => FootnotePlacement, canEdit: () => boolean, showPrompt = () => false) {
  return EditorState.transactionFilter.of((transaction) => {
    const typing = transaction.isUserEvent('input.type');
    if (!transaction.docChanged || !canEdit() || transaction.startState.readOnly ||
      !(typing || transaction.isUserEvent('delete') || transaction.isUserEvent('input.paste') || transaction.isUserEvent('input.drop'))) return transaction;

    const { startState, newDoc, changes } = transaction;
    const before = startState.doc;
    const closingBrackets = new Set<number>();
    let touchesReference = false;
    changes.iterChanges((from, to, newFrom, newTo, insert) => {
      const text = insert.toString();
      if (typing && text.includes(']')) {
        for (const marker of namedFootnoteMarkers(newDoc, newFrom, newTo)) {
          if (newFrom < marker.to && marker.to <= newTo) closingBrackets.add(marker.to);
        }
      }
      if (!touchesReference) {
        touchesReference = namedFootnoteMarkers(before, from, to).some((marker) =>
          (marker.from < to && from < marker.to) || (from === marker.to && text.startsWith(':')));
      }
    });
    if (!touchesReference && !closingBrackets.size) return transaction;

    return withMarkdownSyntax(footnoteRules(startState), () => {
      const source = markdownSnapshot(newDoc);
      const after = new Map(noteFootnotes(source).map((note) => [note.id, note]));
      const removed: ChangeSpec[] = [];
      if (touchesReference) {
        for (const note of noteFootnotes(markdownSnapshot(before))) {
          if (!note.definition || !note.references.length || after.get(note.id)?.references.length) continue;
          const from = changes.mapPos(note.definition.from, 1);
          const to = changes.mapPos(note.definition.to, -1);
          if (to <= from || before.sliceString(note.definition.from, note.definition.to) !== newDoc.sliceString(from, to)) continue;
          const current = after.get(note.id)?.definition;
          // A colon can turn a standalone reference into a hand-written definition.
          if (!current || (current.from !== from && note.text?.trim())) continue;
          const line = newDoc.lineAt(from);
          if (!/^ {0,3}$/.test(newDoc.sliceString(line.from, from))) continue;
          removed.push({ from: line.from, to: source[to] === '\n' ? to + 1 : to });
        }
      }

      const additions = [];
      for (const { id, label, definition, references } of after.values()) {
        if (!label || definition) continue;
        const reference = references.find(({ to }) => closingBrackets.has(to));
        if (!reference) continue;
        const name = newDoc.sliceString(reference.from + 2, reference.to - 1);
        additions.push({ id, reference, change: footnoteDefinitionChange(source, reference.from, name, '', placement()) });
      }

      if (!additions.length && !removed.length) return transaction;
      const planned = ChangeSet.of([...removed, ...additions.map(({ change }) => change)], newDoc.length);
      if (!additions.length) return [transaction, { changes: planned, sequential: true }];
      const parsed = noteFootnotes(markdownSnapshot(planned.apply(newDoc)));
      const definitions = new Map(parsed.map(({ id, definition }) => [id, definition]));
      // An unfinished code fence can swallow a definition inserted at the end.
      const valid = additions.filter(({ id }) => definitions.get(id));
      const extra = valid.length === additions.length ? planned : ChangeSet.of([...removed, ...valid.map(({ change }) => change)], newDoc.length);
      if (extra.empty) return transaction;
      const selection = transaction.newSelection;
      const offer = selection.ranges.length === 1 && selection.main.empty && showPrompt()
        ? valid.find(({ reference }) => reference.to === selection.main.head) : undefined;
      const definition = offer && (extra === planned ? definitions.get(offer.id) :
        noteFootnotes(markdownSnapshot(extra.apply(newDoc))).find(({ id }) => id === offer.id)?.definition);
      const effects = offer && definition ? offerFootnoteEdit.of({ definition: definition.from,
        reference: extra.mapPos(offer.reference.from, 1), pos: extra.mapPos(offer.reference.to, -1) }) : undefined;
      return [transaction, { changes: extra, effects, sequential: true }];
    });
  });
}

export function editorFootnotes(analyze: (source: string, rules: readonly MarkdownSyntaxRule[]) => Promise<readonly NoteFootnote[]>) {
  return [footnoteState, ViewPlugin.fromClass(class {
    private timer?: ReturnType<typeof setTimeout>;
    private running = false;
    private destroyed = false;

    constructor(readonly view: EditorView) { this.schedule(0); }

    update({ docChanged, startState, state }: ViewUpdate) {
      if (docChanged || footnoteRules(startState) !== footnoteRules(state)) this.schedule(150);
    }

    private schedule(delay: number) {
      clearTimeout(this.timer);
      this.timer = setTimeout(() => {
        this.timer = undefined;
        if (!this.running) void this.refresh();
      }, delay);
    }

    private async refresh() {
      const { doc } = this.view.state;
      const rules = footnoteRules(this.view.state);
      const changed = () => doc !== this.view.state.doc || rules !== footnoteRules(this.view.state);
      this.running = true;
      try {
        const notes = await analyze(markdownSnapshot(doc), rules);
        if (!this.destroyed && !changed() && notes.length) this.view.dispatch({ effects: setFootnotes.of(notes) });
      } catch {
        // Leave the source syntax visible if analysis fails.
      } finally {
        this.running = false;
        // Submit only the newest version if editing continued while the worker was busy.
        if (!this.destroyed && changed() && this.timer === undefined) this.schedule(0);
      }
    }

    destroy() {
      this.destroyed = true;
      clearTimeout(this.timer);
    }
  })];
}

function jumpLiveFootnote(view: EditorView, anchor: number, origin?: FootnoteOrigin) {
  const effects: StateEffect<unknown>[] = [EditorView.scrollIntoView(anchor, { y: 'nearest' })];
  foldedRanges(view.state).between(anchor, anchor, (from, to) => {
    if (from < anchor && anchor <= to) effects.push(unfoldEffect.of({ from, to }));
  });
  if (origin) effects.push(footnoteJump.of(origin));
  view.dispatch({ selection: { anchor }, effects });
  view.focus();
}

function editLiveFootnote(view: EditorView, origin: FootnoteOrigin) {
  const line = view.state.doc.lineAt(origin.definition);
  const prefix = /^ {0,3}\[\^[^\]\s]+\]:[ \t]*/.exec(line.text)?.[0];
  jumpLiveFootnote(view, prefix ? line.from + prefix.length : origin.definition, origin);
}

export function footnoteEditPrompt(label: () => string) {
  const prompt = StateField.define<Tooltip | null>({
    create: () => null,
    update(previous, transaction) {
      const offer = transaction.effects.find((effect) => effect.is(offerFootnoteEdit));
      if (offer?.value) {
        const origin = offer.value;
        return { pos: origin.pos, above: true, create(view) {
          const dom = document.createElement('div');
          dom.className = 'cm-footnote-prompt';
          const button = document.createElement('button');
          button.type = 'button';
          button.textContent = label();
          button.setAttribute('aria-keyshortcuts', 'Alt+Enter');
          button.addEventListener('mousedown', (event) => event.preventDefault());
          button.addEventListener('click', () => editLiveFootnote(view, origin));
          dom.append(button);
          return { dom };
        } };
      }
      return offer || transaction.docChanged || transaction.selection ? null : previous;
    },
    provide: (field) => showTooltip.from(field),
  });
  const dismiss = (view: EditorView) => {
    if (!view.state.field(prompt)) return false;
    view.dispatch({ effects: offerFootnoteEdit.of(undefined) });
    return true;
  };
  return [prompt, keymap.of([
    { key: 'Escape', run: dismiss },
    { key: 'Alt-Enter', run(view) {
      const button = view.dom.querySelector<HTMLButtonElement>('.cm-footnote-prompt > button');
      if (!button) return false;
      button.click();
      return true;
    } },
  ]), EditorView.domEventHandlers({
    blur: (_event, view) => { dismiss(view); },
    mousedown(event, view) {
      if (!(event.target instanceof Element && event.target.closest('.cm-footnote-prompt'))) dismiss(view);
    },
  })];
}

class FootnoteJump extends WidgetType {
  constructor(readonly number: number, readonly label: string, readonly definition: number | undefined, readonly reference: number,
    readonly returning = false, readonly text?: string) { super(); }
  eq(other: FootnoteJump) {
    return this.number === other.number && this.label === other.label && this.definition === other.definition &&
      this.reference === other.reference && this.returning === other.returning && this.text === other.text;
  }
  toDOM(view: EditorView) {
    const { definition, reference } = this;
    const marker = definition === undefined && view.state.readOnly ? document.createElement('span') : document.createElement('button');
    marker.className = this.returning ? 'cm-footnote-back' : 'cm-footnote-ref';
    marker.textContent = this.returning ? '↩' : String(this.number);
    marker.setAttribute('aria-label', this.label);
    marker.title = this.text?.trim() || this.label;
    if (marker instanceof HTMLButtonElement) {
      marker.type = 'button';
      marker.addEventListener('click', () => {
        if (this.returning) jumpLiveFootnote(view, reference);
        else if (definition === undefined) jumpLiveFootnote(view, reference + 2);
        else editLiveFootnote(view, { definition, reference });
      });
    }
    return marker;
  }
  ignoreEvent() { return true; }
}

function linkMark(target: string, wiki = false, style?: TextAttributes) {
  const attributes = {
    'data-target': target, 'data-kind': wiki ? 'wiki' : 'link', title: t('Ctrl/⌘ + click to open link'),
  };
  return style ? textAttributeMark(style, attributes) : Decoration.mark({ class: 'cm-live-link', attributes });
}

function textAttributeMark(attributes: TextAttributes, link?: Record<string, string>) {
  const { style } = textAttributeAppearance(attributes);
  const css = [style];
  if (attributes.color) css.push(`--lode-inline-link-color: ${attributes.color}`);
  if (attributes.underline) css.push('text-decoration-line: underline');
  if (attributes.bold) css.push('font-weight: bold');
  if (attributes.italic) css.push('font-style: italic');
  if (attributes.smallCaps) css.push('font-variant: small-caps');
  const className = link ? 'cm-live-link cm-live-text-attributes' : 'cm-live-text-attributes';
  return Decoration.mark({ tagName: attributes.script, class: className, attributes: { ...link, style: css.filter(Boolean).join('; ') } });
}

function inlineDecorations(view: EditorView, setTask: SetTask, hydrate: Hydrate, navigate: (link: VaultLink) => void,
  footnoteLabel: FootnoteLabel, editEquation: EditEquation): DecorationSet {
  const { state, viewport } = view;
  const focused = view.hasFocus || Boolean(state.field(aiReview, false));
  const doc = state.doc;
  const { end: headerEnd } = state.field(frontmatterBoundary);
  const colors = state.facet(liveHeadingColors)[0];
  const pattern = state.facet(liveListPattern)[0];
  const showFoldArrows = state.facet(liveFoldArrows);
  const ordinals = new Map<number, number>();
  const ranges: Range<Decoration>[] = [];
  const add = (decor: Decoration, from: number, to = from) => {
    if (from < to || decor === quote || decor === code || decor === setextRule) ranges.push(decor.range(from, to));
  };
  const { notes, origin } = state.field(footnoteState, false) ?? { notes: noFootnotes };
  let number = 0;
  for (const { definition, label, references, text } of notes) {
    if (!references.length || (label && !definition)) continue;
    number++;
    for (const { from, to } of references) {
      if (to < viewport.from || from > viewport.to || (focused && selectionTouches(state, from, to))) continue;
      const first = doc.lineAt(from);
      const widget = new FootnoteJump(number, footnoteLabel(number), definition?.from, from, false, text);
      add(Decoration.replace({ widget }), from, Math.min(to, first.to));
      // View decorations can only replace text within a single line.
      const last = doc.lineAt(to);
      for (let number = Math.max(first.number + 1, doc.lineAt(viewport.from).number); number <= last.number; number++) {
        const line = doc.line(number);
        if (line.from > viewport.to) break;
        add(hide, line.from, Math.min(to, line.to));
      }
    }
    if (!definition) continue;
    const end = doc.lineAt(definition.from).to;
    if (end >= viewport.from && end <= viewport.to) {
      const clicked = origin?.definition === definition.from && references.find(({ from }) => from === origin.reference);
      const widget = new FootnoteJump(number, footnoteLabel(number, true), definition.from, (clicked || references[0]).from, true);
      ranges.push(Decoration.widget({ widget, side: 1 }).range(end));
    }
  }
  syntaxTree(state).iterate({ from: viewport.from, to: viewport.to, enter(ref) {
    const { name, from, to, node } = ref;
    // The closing delimiter can look like a Setext underline to the Markdown parser.
    if (from < headerEnd) return to <= headerEnd ? false : undefined;
    if (name === 'Table') return false;
    const first = doc.lineAt(from);
    const last = doc.lineAt(to);
    const active = focused && selectionTouches(state, first.from, last.to);
    const heading = headingName.exec(name);
    if (heading) {
      const color = colors?.get(first.from);
      const attributes: Record<string, string> = { 'data-lode-part': 'note-heading', 'data-level': heading[2] };
      if (color) attributes.style = `--heading-override: ${color}`;
      const style = Decoration.line({ class: `cm-live-heading heading-${heading[2]}`, attributes });
      const lastLine = heading[1] === 'Setext' ? last.number - 1 : last.number;
      for (let n = first.number; n <= lastLine; n++) ranges.push(style.range(doc.line(n).from));
      if (showFoldArrows && !active) {
        let folded: { from: number; to: number } | undefined;
        foldedRanges(state).between(first.to, last.to, (from, to) => {
          if (from >= first.to) { folded = { from, to }; return false; }
        });
        const range = folded ?? foldable(state, first.from, last.to);
        if (range) ranges.push(Decoration.widget({ widget: new HeadingFold(range, Boolean(folded)), side: -1 }).range(first.from));
      }
    } else if (name === 'HeaderMark') {
      if (active) add(deactivate, from, to);
      else if (node.parent?.name.startsWith('Setext')) {
        add(setextRule, first.from);
        add(hide, from, to);
      } else {
        const closing = from > (node.parent?.from ?? from);
        const start = closing ? from - (doc.sliceString(first.from, from).match(/[ \t]+$/)?.[0].length ?? 0) : from;
        const end = closing ? to : to + (doc.sliceString(to, first.to).match(/^[ \t]+/)?.[0].length ?? 0);
        add(hide, start, end);
      }
    } else if (name === 'EmphasisMark' || name === 'StrikethroughMark' || (name === 'CodeMark' && node.parent?.name === 'InlineCode')) {
      add(active ? deactivate : hide, from, to);
    } else if (name === 'TextAttributes') {
      const suffix = node.getChild('TextAttributeSuffix')!;
      const label = node.getChild('TextAttributeLabel');
      const attributesActive = label ? active : focused && selectionTouches(state, from, to);
      if (label) {
        const attributes = textAttributeSuffixAt(doc.sliceString(suffix.from, suffix.to), 0)?.attributes;
        if (attributes) add(textAttributeMark(attributes), label.from, label.to);
        add(active ? deactivate : hide, from, label.from);
      }
      add(attributesActive ? deactivate : hide, label?.to ?? suffix.from, to);
    } else if (name === 'PluginInline') {
      const rendering = state.facet(livePluginMarkdown);
      const source = doc.sliceString(from, to);
      const token = pluginInlineAt(source, rendering.rules);
      if (token) {
        const custom = token.markdown || rendering.serializers.some(({ kind, name }) => kind === 'inline' && name === token.name);
        if (custom && (!focused || !selectionTouches(state, from, to))) {
          add(Decoration.replace({ widget: new RenderedInline(source, 'directive', hydrate, rendering, navigate) }), from, to);
        } else {
          const content = from + token.start;
          add(Decoration.mark({ tagName: token.style === 'highlight' ? 'mark' : token.style === 'underline' ? 'u' : 'small',
            class: token.style === 'highlight' ? 'cm-live-highlight' : '' }), content, to - 1);
          add(active ? deactivate : hide, from, content);
          add(active ? deactivate : hide, to - 1, to);
        }
      }
      return false;
    } else if (name === 'ObsidianHighlight') {
      add(highlight, from + 2, to - 2);
      add(active ? deactivate : hide, from, from + 2);
      add(active ? deactivate : hide, to - 2, to);
    } else if (name === 'ObsidianInlineComment' || name === 'ObsidianBlockComment') {
      if (name === 'ObsidianInlineComment' || to !== last.to) add(active ? deactivate : hide, Math.max(from, last.from), to);
      return false;
    } else if (name === 'Comment' && taskPlanningComment.test(doc.sliceString(from, to))) {
      add(active ? deactivate : hide, from, to);
      return false;
    } else if (name === 'NoteTag') {
      add(Decoration.mark({ class: 'note-tag', attributes: {
        'data-target': doc.sliceString(from + 1, to), 'data-kind': 'tag', title: t('Ctrl/⌘ + click to browse. Alt + click to open a tag page.'),
      } }), from, to);
    } else if (name === 'DateMention') {
      if (!focused || !selectionTouches(state, from, to)) {
        add(Decoration.replace({ widget: new RenderedInline(doc.sliceString(from, to), 'directive', hydrate) }), from, to);
      }
    } else if (name === 'Ruby') {
      if (!focused || !selectionTouches(state, from, to)) {
        add(Decoration.replace({ widget: new RenderedInline(doc.sliceString(from, to), 'ruby', hydrate) }), from, to);
      }
    } else if (name === 'InlineMath' || name === 'Image' || name === 'WikiImage') {
      const parent = node.parent;
      const standaloneImage = name !== 'InlineMath' && parent?.name === 'Paragraph' && parent.parent?.name === 'Document' &&
        parent.from === from && standaloneImageEnd(doc.sliceString(to, parent.to));
      if (!standaloneImage && (!focused || !selectionTouches(state, from, to))) {
        add(Decoration.replace({ widget: new RenderedInline(doc.sliceString(from, to), name === 'InlineMath' ? 'math' : 'asset', hydrate,
          defaultPluginRendering, undefined, name === 'InlineMath' && !state.readOnly ? editEquation : undefined) }), from, to);
      }
      return false;
    } else if (name === 'WikiLink') {
      const match = wikiSyntax.exec(doc.sliceString(from, to));
      if (match) {
        const linkActive = focused && selectionTouches(state, from, to);
        const label = match[3] === undefined ? from + 2 : to - 2 - match[3].length;
        add(linkMark(match[2].trim(), true), linkActive ? from : label, linkActive ? to : to - 2);
        if (!linkActive) { add(hide, from, label); add(hide, to - 2, to); }
      }
      return false;
    } else if (name === 'Link' || name === 'Autolink') {
      const url = node.getChild('URL');
      const marks = node.getChildren('LinkMark');
      if (first.number !== last.number) return;
      const suffix = node.parent?.name === 'TextAttributes' ? node.parent.getChild('TextAttributeSuffix') : null;
      const linkActive = focused && selectionTouches(state, from, suffix?.to ?? to);
      const attributes = suffix ? textAttributeSuffixAt(doc.sliceString(suffix.from, suffix.to), 0)?.attributes : undefined;
      if (attributes && marks.length >= 2) {
        const target = url ? doc.sliceString(url.from, url.to).replace(/^<|>$/g, '') : undefined;
        const edge = linkActive ? deactivate : hide;
        add(edge, from, marks[0].to);
        add(target ? linkMark(target, false, attributes) : textAttributeMark(attributes), marks[0].to, marks[1].from);
        add(edge, marks[1].from, to);
        return;
      }
      if (!url) return;
      const link = linkMark(doc.sliceString(url.from, url.to).replace(/^<|>$/g, ''));
      if (linkActive || marks.length < 2) add(link, from, to);
      else {
        add(hide, from, marks[0].to);
        add(link, marks[0].to, marks[1].from);
        add(hide, marks[1].from, to);
      }
    } else if (name === 'Escape' && /^\d{1,9}$/.test(doc.sliceString(first.from, from)) && /^\\[.)]$/.test(doc.sliceString(from, to))) {
      add(hide, from, from + 1);
    } else if (name === 'ListMark') {
      for (const offset of listGuideOffsets(doc, node)) add(listGuide, first.from + offset, first.from + offset + 1);
      const item = node.parent;
      const list = item?.parent;
      const task = item?.getChild('Task')?.getChild('TaskMarker');
      if (item && item.to > first.to && (item.getChild('BulletList') || item.getChild('OrderedList') || item.getChildren('Paragraph').length > 1)) {
        let folded: { from: number; to: number } | undefined;
        foldedRanges(state).between(first.to, first.to, (start, end) => {
          if (start === first.to) folded = { from: start, to: end };
        });
        const widget = new HeadingFold(folded ?? { from: first.to, to: item.to }, !!folded, true);
        ranges.push(Decoration.widget({ widget, side: -1 }).range(from));
      }
      if (task) {
        if (!focused || !selectionTouches(state, from, task.to)) {
          const checked = /x/i.test(doc.sliceString(task.from, task.to));
          add(Decoration.replace({ widget: new TaskCheckbox(task.from + 1, checked, setTask, state.readOnly) }), from, task.to);
        }
      } else if (item && list?.name === 'OrderedList') {
        const label = orderedItemLabel(doc, item, pattern, ordinals);
        if (!label.explicit && focused && selectionTouches(state, from, to)) return;
        if (label.text !== doc.sliceString(from, to)) {
          add(Decoration.replace({ widget: new Glyph(label.text, true) }), from, to);
        }
      } else if (list?.name === 'BulletList' && (!focused || !selectionTouches(state, from, to))) {
        add(active ? editingBullet : Decoration.replace({ widget: new Glyph('•') }), from, to);
      }
    } else if (name === 'QuoteMark') {
      add(quote, first.from);
      if (!active) add(hide, from, to + (doc.sliceString(to, to + 1) === ' ' ? 1 : 0));
    } else if (name === 'FencedCode' || name === 'CodeBlock') {
      for (let n = Math.max(first.number, doc.lineAt(viewport.from).number); n <= last.number; n++) {
        const line = doc.line(n);
        if (line.from > viewport.to) break;
        add(code, line.from);
      }
      return false;
    }
  } });
  return Decoration.set(ranges, true);
}

type Hydrate = (element: HTMLElement) => void;
const liveMarkdownCleanup = new WeakMap<HTMLElement, () => void>();

export function registerLiveMarkdownCleanup(element: HTMLElement, mount: () => () => void) {
  destroyLiveMarkdown(element);
  liveMarkdownCleanup.set(element, mount());
}

function destroyLiveMarkdown(element: HTMLElement) {
  liveMarkdownCleanup.get(element)?.();
  liveMarkdownCleanup.delete(element);
}

type EditEquation = (view: EditorView, from: number, markdown: string, display: boolean) => void;

function equationButton(view: EditorView, widget: HTMLElement, markdown: string, display: boolean, edit: EditEquation) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'secondary equation-edit-button';
  button.textContent = t('Edit equation');
  button.setAttribute('aria-haspopup', 'dialog');
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', (event) => {
    event.stopPropagation();
    edit(view, view.posAtDOM(widget), markdown, display);
  });
  widget.append(button);
}

class RenderedInline extends WidgetType {
  constructor(readonly markdown: string, readonly kind: 'asset' | 'math' | 'directive' | 'ruby',
    readonly hydrate: Hydrate, readonly rendering = defaultPluginRendering, readonly navigate?: (link: VaultLink) => void,
    readonly editEquation?: EditEquation) { super(); }
  eq(other: RenderedInline) {
    return this.markdown === other.markdown && this.kind === other.kind && this.rendering === other.rendering && this.editEquation === other.editEquation;
  }
  toDOM(view: EditorView) {
    const span = document.createElement('span');
    span.className = `cm-live-${this.kind}`;
    const html = withMarkdownSyntax(this.rendering.rules, () => withMarkdownSerializers(this.rendering.serializers,
      () => renderMarkdownInline(this.markdown)));
    if (this.kind === 'directive' || this.kind === 'ruby') span.innerHTML = html;
    else {
      const template = document.createElement('template');
      template.innerHTML = html;
      const content = template.content.querySelector(this.kind === 'asset' ? '.inline-image, [data-plugin-renderer]' : 'math, .math-error');
      span.append(content ?? this.markdown);
    }
    if (this.kind === 'math' && !view.state.readOnly && this.editEquation) equationButton(view, span, this.markdown, false, this.editEquation);
    if (this.kind !== 'ruby') queueMicrotask(() => this.hydrate(span));
    span.addEventListener('click', (event) => {
      if (this.kind === 'directive' && event.target instanceof Element) {
        const link = contextLink(event.target);
        const tagPage = link?.tag ? tagPageGesture(event) : undefined;
        if (link && (tagPage || view.state.readOnly || event.ctrlKey || event.metaKey || event.target.closest('.note-embed'))) {
          event.preventDefault();
          this.navigate?.(tagPage ? { ...link, tagPage } : link);
          return;
        }
        if (event.target.closest('button, input, summary, .note-embed-content')) return;
        if (link) event.preventDefault();
      }
      if (view.state.readOnly || (event.target instanceof Element && event.target.closest('.lode-base-embed, .lode-canvas-embed'))) return;
      view.dispatch({ selection: { anchor: view.posAtDOM(span) } });
      view.focus();
    });
    return span;
  }
  destroy(dom: HTMLElement) { destroyLiveMarkdown(dom); }
  ignoreEvent() { return true; }
}

export function renderedTablePosition(view: EditorView, target: EventTarget | null) {
  const element = target instanceof Element ? target : null;
  const block = element?.closest<HTMLElement>('[data-table-from], [data-table-offset]');
  if (!block) return;
  const from = block.dataset.tableOffset === undefined ? Number(block.dataset.tableFrom)
    : view.posAtDOM(block) + Number(block.dataset.tableOffset);
  const cell = element?.closest('td, th');
  if (cell instanceof HTMLTableCellElement && cell.parentElement instanceof HTMLTableRowElement) {
    return tableCellPosition(view.state, from, cell.parentElement.rowIndex, cell.cellIndex);
  }
  return from;
}

function standaloneImageEnd(suffix: string) {
  const attribute = imageAlignmentAt(suffix);
  return !suffix.slice(attribute?.length ?? 0).trim();
}

class RenderedBlock extends WidgetType {
  constructor(readonly markdown: string,
    readonly rendering: PluginMarkdownRendering, readonly tasks: boolean, readonly listPattern: readonly OrderedListMarker[] | undefined,
    readonly hydrate: Hydrate, readonly navigate: (link: VaultLink) => void, readonly setTask: SetTask,
    readonly tableOffsets: readonly number[], readonly editEquation?: EditEquation) { super(); }
  eq(other: RenderedBlock) {
    return this.rendering === other.rendering && this.tasks === other.tasks && this.markdown === other.markdown && this.listPattern === other.listPattern &&
      this.editEquation === other.editEquation &&
      this.tableOffsets.length === other.tableOffsets.length && this.tableOffsets.every((offset, index) => offset === other.tableOffsets[index]);
  }

  toDOM(view: EditorView) {
    const container = document.createElement('div');
    container.className = 'markdown-body cm-live-block';
    container.innerHTML = withMarkdownSyntax(this.rendering.rules, () => withMarkdownSerializers(this.rendering.serializers,
      () => renderMarkdown(this.markdown, { interactiveTasks: this.tasks, listPattern: this.listPattern, imageOffsets: !view.state.readOnly })));
    if (this.tableOffsets.length) {
      const tables = container.querySelectorAll('table');
      if (tables.length === this.tableOffsets.length) tables.forEach((table, index) => { table.dataset.tableOffset = String(this.tableOffsets[index]); });
    }
    if (!view.state.readOnly) {
      if (this.editEquation) equationButton(view, container, this.markdown, true, this.editEquation);
      container.tabIndex = 0;
      container.setAttribute('aria-label', t('Formatted block. Press Enter to edit Markdown.'));
      const edit = (target?: EventTarget | null) => {
        const cell = renderedTablePosition(view, target ?? null);
        view.dispatch({ selection: { anchor: cell ?? view.posAtDOM(container) } });
        view.focus();
        if (cell !== undefined) focusLiveTableCell(view);
      };
      container.addEventListener('click', (event) => {
        const element = event.target as Element;
        if (element.closest('button, summary, a[href^="#"]:not([data-target]), .note-embed-content, .lode-base-embed, .lode-canvas-embed, input, select, textarea') ||
          element.closest('a.note-embed-title') || event.ctrlKey || event.metaKey || (event.altKey && contextLink(element)?.tag)) return;
        event.preventDefault();
        edit(event.target);
      });
      container.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && event.target === container) { event.preventDefault(); edit(); }
      });
    }
    container.addEventListener('click', (event) => {
      if (followRenderedFootnote(event, container)) return;
      const link = contextLink(event.target);
      if (!link) return;
      event.preventDefault();
      const tagPage = link.tag ? tagPageGesture(event) : undefined;
      if (tagPage || view.state.readOnly || event.ctrlKey || event.metaKey || (event.target as Element).closest('.note-embed')) {
        this.navigate(tagPage ? { ...link, tagPage } : link);
      }
    });
    container.addEventListener('dragstart', (event) => {
      const link = contextLink(event.target);
      if (link?.tag) dragTag(event, link.target);
    });
    container.addEventListener('change', (event) => {
      const input = event.target;
      const offset = taskCheckboxOffset(input);
      if (offset === undefined || !(input instanceof HTMLInputElement)) return;
      if (!this.setTask(view, view.posAtDOM(container) + offset, input.checked)) input.checked = input.defaultChecked;
    });
    container.addEventListener('toggle', () => view.requestMeasure(), true);
    queueMicrotask(() => this.hydrate(container));
    return container;
  }

  destroy(dom: HTMLElement) { destroyLiveMarkdown(dom); }
  ignoreEvent() { return true; }
}

type FootnoteLabel = (number: number, returning?: boolean) => string;

export function livePreview(hydrate: Hydrate, navigate: (link: VaultLink) => void, setTask: SetTask, canEdit: () => boolean,
  pasteCells: TableRendering['pasteCells'], footnoteLabel: FootnoteLabel, editEquation: EditEquation,
  tableKey: (index: number) => string) {
  const tableRenderings = new WeakMap<PluginMarkdownRendering, TableRendering>();
  const tableRendering = (rendering: PluginMarkdownRendering) => {
    let options = tableRenderings.get(rendering);
    if (!options) {
      options = { hydrate, cleanup: destroyLiveMarkdown, navigate, canEdit, pasteCells,
        renderCell: (source) => withMarkdownSyntax(rendering.rules, () => withMarkdownSerializers(rendering.serializers,
          () => renderMarkdownInline(source))) };
      tableRenderings.set(rendering, options);
    }
    return options;
  };
  const inline = ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = inlineDecorations(view, setTask, hydrate, navigate, footnoteLabel, editEquation); }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.viewportChanged || update.focusChanged ||
        update.startState.field(footnoteState, false) !== update.state.field(footnoteState, false) ||
        update.startState.field(aiReview, false) !== update.state.field(aiReview, false) ||
        syntaxTree(update.startState) !== syntaxTree(update.state) ||
        foldedRanges(update.startState) !== foldedRanges(update.state) || update.startState.readOnly !== update.state.readOnly ||
        update.startState.facet(livePluginMarkdown) !== update.state.facet(livePluginMarkdown) ||
        update.startState.facet(liveListPattern) !== update.state.facet(liveListPattern) ||
        update.startState.facet(liveFoldArrows) !== update.state.facet(liveFoldArrows) ||
        update.startState.facet(liveHeadingColors) !== update.state.facet(liveHeadingColors)) {
        this.decorations = inlineDecorations(update.view, setTask, hydrate, navigate, footnoteLabel, editEquation);
      }
    }
  }, { decorations: (plugin) => plugin.decorations });

  function renderBlocks(state: EditorState) {
    const decorations: Range<Decoration>[] = [];
    const tables: Range<Decoration>[] = [];
    const headings: Range<GutterMarker>[] = [];
    const { end: headerEnd } = state.field(frontmatterBoundary);
    const rendering = state.facet(livePluginMarkdown);
    const rendersTaskQueries = rendering.serializers.some(({ kind, name }) => kind === 'block' && name === planningBoardName);
    const listPattern = state.facet(liveListPattern)[0];
    const tree = syntaxTree(state);
    const selection = state.selection.main.head;
    let selectedTable = tree.resolveInner(selection, -1);
    while (selectedTable.parent && selectedTable.name !== 'Table') selectedTable = selectedTable.parent;
    const focused = state.field(focusState, false) || Boolean(state.field(aiReview, false));
    const editingBlock = (from: number, to: number) =>
      (focused && selectionTouches(state, from, to)) ||
      (!state.readOnly && selectedTable.name === 'Table' && from <= selectedTable.from && selectedTable.to <= to);
    tree.iterate({ enter({ name, from, to, node }) {
      if (name === 'Document' || name === 'BulletList' || name === 'OrderedList' || name === 'ListItem') return;
      if (from >= headerEnd && headingName.test(name)) {
        const last = state.doc.lineAt(to).number;
        for (let n = state.doc.lineAt(from).number; n <= last; n++) headings.push(headingGutter.range(state.doc.line(n).from));
      }
      if (name === 'Blockquote') {
        const start = state.doc.lineAt(from).from;
        if (node.parent?.name !== 'Document' || !calloutHeader.test(state.doc.lineAt(from).text) || editingBlock(start, to)) return;
      }
      if (name === 'Table' && from >= headerEnd) {
        const table = readTable(state, node);
        if (table) {
          const widget = new LiveTableWidget(table, state.sliceDoc(table.from, table.end), state.readOnly, tableRendering(rendering), tableKey(tables.length));
          const range = Decoration.replace({ block: true, widget }).range(table.from, to);
          decorations.push(range);
          tables.push(range);
        }
      }
      if (name === 'CommentBlock' && from >= headerEnd && isOrderedListDirective(state.sliceDoc(from, to))) {
        const line = state.doc.lineAt(from);
        decorations.push(Decoration.replace({ block: true }).range(line.from, line.to));
      }
      return false;
    } });
    for (let node = tree.topNode.firstChild; node; node = node.nextSibling) {
      const { from, to, name } = node;
      if (from < headerEnd) continue;
      const child = node.firstChild;
      const start = state.doc.lineAt(from).from;
      const metadata = name === 'CommentBlock' && (isTableMetadataComment(state.sliceDoc(from, to)) || queryMarker.test(state.sliceDoc(from, to).trim()));
      const lastLine = state.doc.lineAt(to);
      const comment = name === 'ObsidianBlockComment' && (to === lastLine.to || lastLine.from > start);
      if (metadata || comment) {
        if (!focused || !selectionTouches(state, start, to)) {
          const end = comment && to !== lastLine.to ? lastLine.from - 1 : to;
          decorations.push(Decoration.replace({ block: true }).range(start, end));
        }
        continue;
      }
      const standalone = name === 'Paragraph' && child?.from === from && child.to === to;
      const image = name === 'Paragraph' && child?.from === from &&
        (child.name === 'Image' || child.name === 'WikiImage') && standaloneImageEnd(state.sliceDoc(child.to, to));
      const url = standalone && child.name === 'Link' ? child.getChild('URL') : undefined;
      const destination = url ? state.sliceDoc(url.from, url.to).replace(/^<|>$/g, '')
        : standalone && child.name === 'WikiLink' ? wikiSyntax.exec(state.sliceDoc(from, to))?.[2] : undefined;
      const media = destination && !externalUrl(destination) && mediaKind(destination.split('#', 1)[0]);
      const callout = name === 'Blockquote' && calloutHeader.test(state.doc.lineAt(from).text);
      const math = name === 'DisplayMath' && displayMathAt(state.sliceDoc(start, to));
      const plugin = name === 'PluginBlock';
      const pageBreak = name === 'CommentBlock' && state.sliceDoc(from, to).trim() === pageBreakMarker;
      if (name !== 'FencedCode' && name !== 'CodeBlock' && name !== 'HorizontalRule' && !pageBreak && !image && !media && !callout && !math && !plugin) continue;
      if (editingBlock(start, to)) continue;
      if (name === 'FencedCode' && !state.readOnly) {
        // Let Markdown hydration mount query results instead of a generic code panel.
        const info = node.getChild('CodeInfo');
        const language = info && state.sliceDoc(info.from, info.to).trim().split(/\s/u, 1)[0];
        const queryFence = language === 'query' || language === 'query-blocks' || (language === 'tasks' && rendersTaskQueries);
        const widget = queryFence ? undefined : liveCodeBlock(state, node, canEdit);
        if (widget) {
          decorations.push(Decoration.replace({ block: true, widget }).range(start, to));
          continue;
        }
      }
      const tableOffsets: number[] = [];
      if (callout) node.cursor().iterate((child) => {
        if (child.name === 'Table') { tableOffsets.push(child.from - start); return false; }
      });
      const widget = new RenderedBlock(state.doc.sliceString(start, to),
        rendering, !state.readOnly && (callout || plugin), listPattern, hydrate, navigate, setTask, tableOffsets,
        math && !state.readOnly ? editEquation : undefined);
      decorations.push(Decoration.replace({ block: true, widget }).range(start, to));
    }
    return { decorations: RangeSet.of(decorations, true), tables: RangeSet.of(tables, true), headings: RangeSet.of(headings, true) };
  }

  const blocks = StateField.define({
    create: renderBlocks,
    update(previous, transaction) {
      return transaction.docChanged || transaction.selection || transaction.effects.some((effect) => effect.is(focusEffect)) ||
        transaction.startState.field(aiReview, false) !== transaction.state.field(aiReview, false) ||
        syntaxTree(transaction.startState) !== syntaxTree(transaction.state) || transaction.startState.readOnly !== transaction.state.readOnly
        || transaction.startState.facet(livePluginMarkdown) !== transaction.state.facet(livePluginMarkdown)
        || transaction.startState.facet(liveListPattern) !== transaction.state.facet(liveListPattern)
        ? renderBlocks(transaction.state) : previous;
    },
    provide: (field) => [EditorView.decorations.from(field, (blocks) => blocks.decorations),
      gutterLineClass.from(field, (blocks) => blocks.headings),
      EditorView.atomicRanges.of((view) => view.state.field(field).tables)],
  });

  function target(event: MouseEvent, view: EditorView) {
    const link = contextLink(event.target);
    if (link?.tag && event.altKey) return { ...link, tagPage: tagPageGesture(event) };
    if (view.state.readOnly || event.ctrlKey || event.metaKey) return link;
  }

  return [focusState, frontmatterBoundary, EditorView.focusChangeEffect.of((_, focus) => focusEffect.of(focus)), inline, blocks, EditorView.domEventHandlers({
    mousedown: (event, view) => Boolean(target(event, view)),
    click(event, view) {
      const link = target(event, view);
      if (!link) return false;
      event.preventDefault();
      navigate(link);
      return true;
    },
    auxclick(event, view) {
      if (event.button !== 1 || !event.altKey) return false;
      const link = target(event, view);
      if (!link?.tagPage) return false;
      event.preventDefault();
      navigate(link);
      return true;
    },
  })];
}
