import { Facet, RangeSet, StateEffect, StateField } from '@codemirror/state';
import type { EditorState, Range } from '@codemirror/state';
import { Decoration, EditorView, ViewPlugin, WidgetType } from '@codemirror/view';
import type { DecorationSet, ViewUpdate } from '@codemirror/view';
import { syntaxTree } from '@codemirror/language';
import { isolateHistory } from '@codemirror/commands';
import { mediaKind } from './attachments';
import { noteFootnotes, renderMarkdown, renderMarkdownInline, wikiSyntax } from './markdown';
import { displayMathAt } from './markdown-math';
import { emptyMarkdownSerializers, emptyMarkdownSyntax, pluginInlineAt, withMarkdownSerializers, withMarkdownSyntax } from './plugin-markdown';
import type { MarkdownSerializer, MarkdownSyntaxRule } from './plugin-markdown';
import { calloutHeader, followRenderedFootnote } from './markdown-obsidian';
import { textAttributeAppearance, textAttributeSuffixAt } from './markdown-text-attributes';
import type { TextAttributes } from './markdown-text-attributes';
import { contextLink, tagPageGesture } from './context-menu';
import { dragTag } from './note-tags';
import { tableFormulaComment } from './markdown-table-formulas';
import { chartTableMarker } from '../plugins/offline-charts';
import { tableCellPosition } from './markdown-tables';
import { taskCheckboxOffset, taskMarkerChange, taskPlanningComment } from './markdown-tasks';
import { externalUrl } from './paths';
import type { VaultLink } from './paths';
import { frontmatter } from './frontmatter';
import { listGuideOffsets } from './list-subtree';
import { orderedListLabel } from './ordered-list-style';
import type { OrderedListMarker } from './ordered-list-style';
import type { SyntaxNode } from '@lezer/common';
import type { TaskCheckboxHandler } from '../plugins/tasks-planning/tasks';

export { markdownEditor } from './markdown-syntax';

export const liveHeadingColors = Facet.define<ReadonlyMap<number, string>>();
export const liveListPattern = Facet.define<readonly OrderedListMarker[]>();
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

function getFrontmatterEnd(state: EditorState) {
  return /^\uFEFF?---[ \t]*$/.test(state.doc.line(1).text) ? frontmatter(state.doc.toString())?.end ?? 0 : 0;
}

const frontmatterEnd = StateField.define({
  create: getFrontmatterEnd,
  update: (previous, transaction) => transaction.docChanged ? getFrontmatterEnd(transaction.state) : previous,
});

const hide = Decoration.replace({});
const deactivate = Decoration.mark({ class: 'cm-live-syntax' });
const highlight = Decoration.mark({ class: 'cm-live-highlight' });
const quote = Decoration.line({ class: 'cm-live-quote' });
const listGuide = Decoration.mark({ class: 'cm-live-list-guide' });
const code = Decoration.line({ class: 'cm-live-code-line' });
const setextRule = Decoration.line({ class: 'cm-live-setext-rule' });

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

export function setEditorTask(view: EditorView, offset: number, checked: boolean, planning?: TaskCheckboxHandler) {
  if (view.state.readOnly || view.compositionStarted || offset < 1 || offset + 2 > view.state.doc.length) return false;
  const marker = view.state.sliceDoc(offset - 1, offset + 2);
  const change = taskMarkerChange(marker, offset, checked);
  if (!change) return false;
  const changes = planning?.(view.state.doc.toString(), offset, checked) ?? [change];
  if (!changes.length) return false;
  view.dispatch({ changes, annotations: isolateHistory.of('full'), userEvent: 'input.task' });
  return true;
}

type SetTask = (view: EditorView, offset: number, checked: boolean) => boolean;

class TaskCheckbox extends WidgetType {
  constructor(readonly offset: number, readonly checked: boolean, readonly setTask: SetTask) { super(); }
  eq(other: TaskCheckbox) { return this.offset === other.offset && this.checked === other.checked; }
  toDOM(view: EditorView) {
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'cm-live-task';
    input.setAttribute('aria-label', 'Task complete');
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
function liveFootnotes(doc: EditorState['doc']) {
  const source = doc.toString();
  return source.includes('[^') ? noteFootnotes(source) : [];
}
const footnoteState = StateField.define<{ notes: ReturnType<typeof noteFootnotes>; origin?: FootnoteOrigin }>({
  create: (state) => ({ notes: liveFootnotes(state.doc) }),
  update(previous, transaction) {
    const origin = transaction.effects.find((effect) => effect.is(footnoteJump))?.value;
    if (!transaction.docChanged) return origin ? { ...previous, origin } : previous;
    const last = previous.origin;
    return {
      notes: liveFootnotes(transaction.newDoc),
      origin: last && {
        definition: transaction.changes.mapPos(last.definition, 1),
        reference: transaction.changes.mapPos(last.reference, 1),
      },
    };
  },
});

class FootnoteJump extends WidgetType {
  constructor(readonly number: number, readonly definition: number, readonly reference: number, readonly returning = false) { super(); }
  eq(other: FootnoteJump) {
    return this.number === other.number && this.definition === other.definition &&
      this.reference === other.reference && this.returning === other.returning;
  }
  toDOM(view: EditorView) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = this.returning ? 'cm-footnote-back' : 'cm-footnote-ref';
    button.textContent = this.returning ? '↩' : String(this.number);
    const label = this.returning ? `Back to text for footnote ${this.number}` : `Footnote ${this.number}`;
    button.setAttribute('aria-label', label);
    button.title = label;
    button.addEventListener('click', () => {
      const anchor = this.returning ? this.reference : this.definition;
      const effects = [EditorView.scrollIntoView(anchor, { y: 'nearest' })];
      view.dispatch({
        selection: { anchor },
        effects: this.returning ? effects : [...effects, footnoteJump.of({ definition: this.definition, reference: this.reference })],
      });
      view.focus();
    });
    return button;
  }
  ignoreEvent() { return true; }
}

function linkMark(target: string, wiki = false, style?: TextAttributes) {
  const attributes = {
    'data-target': target, 'data-kind': wiki ? 'wiki' : 'link', title: 'Ctrl/⌘ + click to open link',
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

function listOrdinal(state: EditorState, item: SyntaxNode, cache: Map<number, number>) {
  let offset = 0;
  let first = item;
  for (let previous = item.prevSibling; previous; previous = previous.prevSibling) {
    if (previous.name !== 'ListItem') continue;
    first = previous;
    offset++;
    const known = cache.get(previous.from);
    if (known !== undefined) return known + offset;
  }
  const mark = first.getChild('ListMark')!;
  return Number(state.sliceDoc(mark.from, mark.to - 1)) + offset;
}

function inlineDecorations(view: EditorView, setTask: SetTask, hydrate: Hydrate, navigate: (link: VaultLink) => void): DecorationSet {
  const { state, viewport } = view;
  const doc = state.doc;
  const headerEnd = state.field(frontmatterEnd);
  const colors = state.facet(liveHeadingColors)[0];
  const pattern = state.facet(liveListPattern)[0];
  const ordinals = new Map<number, number>();
  const ranges: Range<Decoration>[] = [];
  const add = (decor: Decoration, from: number, to = from) => {
    if (from < to || decor === quote || decor === code || decor === setextRule) ranges.push(decor.range(from, to));
  };
  const { notes, origin } = state.field(footnoteState);
  let number = 0;
  for (const { definition, label, references } of notes) {
    if (!references.length || (label && !definition)) continue;
    number++;
    if (!definition) continue;
    for (const { from, to } of references) {
      const line = doc.lineAt(from);
      if (from < viewport.from || from > viewport.to || (view.hasFocus && selectionTouches(state, line.from, line.to))) continue;
      add(Decoration.replace({ widget: new FootnoteJump(number, definition.from, from) }), from, to);
    }
    const end = doc.lineAt(definition.from).to;
    if (end >= viewport.from && end <= viewport.to) {
      const clicked = origin?.definition === definition.from && references.find(({ from }) => from === origin.reference);
      const widget = new FootnoteJump(number, definition.from, (clicked || references[0]).from, true);
      ranges.push(Decoration.widget({ widget, side: 1 }).range(end));
    }
  }
  syntaxTree(state).iterate({ from: viewport.from, to: viewport.to, enter(ref) {
    const { name, from, to, node } = ref;
    // The closing delimiter can look like a Setext underline to the Markdown parser.
    if (from < headerEnd) return to <= headerEnd ? false : undefined;
    const first = doc.lineAt(from);
    const last = doc.lineAt(to);
    const active = view.hasFocus && selectionTouches(state, first.from, last.to);
    const heading = /^(ATX|Setext)Heading([1-6])$/.exec(name);
    if (heading) {
      const color = colors?.get(first.from);
      const attributes: Record<string, string> = { 'data-lode-part': 'note-heading', 'data-level': heading[2] };
      if (color) attributes.style = `--heading-override: ${color}`;
      const style = Decoration.line({ class: `cm-live-heading heading-${heading[2]}`, attributes });
      const lastLine = heading[1] === 'Setext' ? last.number - 1 : last.number;
      for (let n = first.number; n <= lastLine; n++) ranges.push(style.range(doc.line(n).from));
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
      if (label) {
        const attributes = textAttributeSuffixAt(doc.sliceString(suffix.from, suffix.to), 0)?.attributes;
        if (attributes) add(textAttributeMark(attributes), label.from, label.to);
        add(active ? deactivate : hide, from, label.from);
      }
      add(active ? deactivate : hide, label?.to ?? suffix.from, to);
    } else if (name === 'PluginInline') {
      const rendering = state.facet(livePluginMarkdown);
      const source = doc.sliceString(from, to);
      const token = pluginInlineAt(source, rendering.rules);
      if (token) {
        const custom = token.markdown || rendering.serializers.some(({ kind, name }) => kind === 'inline' && name === token.name);
        if (custom && (!view.hasFocus || !selectionTouches(state, from, to))) {
          add(Decoration.replace({ widget: new RenderedInline(source, from, 'directive', hydrate, rendering, navigate) }), from, to);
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
        'data-target': doc.sliceString(from + 1, to), 'data-kind': 'tag', title: 'Ctrl/⌘ + click to browse. Alt + click to open a tag page.',
      } }), from, to);
    } else if (name === 'InlineMath' || name === 'Image' || name === 'WikiImage') {
      const parent = node.parent;
      const standaloneImage = name !== 'InlineMath' && parent?.name === 'Paragraph' && parent.parent?.name === 'Document' &&
        parent.from === from && parent.to === to;
      if (!standaloneImage && (!view.hasFocus || !selectionTouches(state, from, to))) {
        add(Decoration.replace({ widget: new RenderedInline(doc.sliceString(from, to), from, name === 'InlineMath' ? 'math' : 'asset', hydrate) }), from, to);
      }
      return false;
    } else if (name === 'WikiLink') {
      const match = wikiSyntax.exec(doc.sliceString(from, to));
      if (match) {
        const label = match[3] === undefined ? from + 2 : to - 2 - match[3].length;
        add(linkMark(match[2].trim(), true), active ? from : label, active ? to : to - 2);
        if (!active) { add(hide, from, label); add(hide, to - 2, to); }
      }
      return false;
    } else if (name === 'Link' || name === 'Autolink') {
      const url = node.getChild('URL');
      const marks = node.getChildren('LinkMark');
      if (first.number !== last.number) return;
      const suffix = node.parent?.name === 'TextAttributes' ? node.parent.getChild('TextAttributeSuffix') : null;
      const attributes = suffix ? textAttributeSuffixAt(doc.sliceString(suffix.from, suffix.to), 0)?.attributes : undefined;
      if (attributes && marks.length >= 2) {
        const target = url ? doc.sliceString(url.from, url.to).replace(/^<|>$/g, '') : undefined;
        const edge = active ? deactivate : hide;
        add(edge, from, marks[0].to);
        add(target ? linkMark(target, false, attributes) : textAttributeMark(attributes), marks[0].to, marks[1].from);
        add(edge, marks[1].from, to);
        return;
      }
      if (!url) return;
      const link = linkMark(doc.sliceString(url.from, url.to).replace(/^<|>$/g, ''));
      if (active || marks.length < 2) add(link, from, to);
      else {
        add(hide, from, marks[0].to);
        add(link, marks[0].to, marks[1].from);
        add(hide, marks[1].from, to);
      }
    } else if (name === 'ListMark') {
      for (const offset of listGuideOffsets(doc, node)) add(listGuide, first.from + offset, first.from + offset + 1);
      const item = node.parent;
      const list = item?.parent;
      const task = item?.getChild('Task')?.getChild('TaskMarker');
      if (task) {
        if (!view.hasFocus || !selectionTouches(state, from, task.to)) {
          const checked = /x/i.test(doc.sliceString(task.from, task.to));
          add(Decoration.replace({ widget: new TaskCheckbox(task.from + 1, checked, setTask) }), from, task.to);
        }
      } else if (item && list?.name === 'OrderedList' && pattern?.length) {
        const ordinal = listOrdinal(state, item, ordinals);
        ordinals.set(item.from, ordinal);
        if (view.hasFocus && selectionTouches(state, from, to)) return;
        let depth = 0;
        for (let ancestor = list.parent; ancestor; ancestor = ancestor.parent) {
          if (ancestor.name === 'OrderedList') depth++;
        }
        const label = `${orderedListLabel(pattern[depth % pattern.length], ordinal)}.`;
        if (label !== doc.sliceString(from, to)) {
          add(Decoration.replace({ widget: new Glyph(label, true) }), from, to);
        }
      } else if (!active && !/^[0-9]/.test(doc.sliceString(from, to))) {
        add(Decoration.replace({ widget: new Glyph('•') }), from, to);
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

class RenderedInline extends WidgetType {
  constructor(readonly markdown: string, readonly from: number, readonly kind: 'asset' | 'math' | 'directive',
    readonly hydrate: Hydrate, readonly rendering = defaultPluginRendering, readonly navigate?: (link: VaultLink) => void) { super(); }
  eq(other: RenderedInline) {
    return this.markdown === other.markdown && this.from === other.from && this.kind === other.kind && this.rendering === other.rendering;
  }
  toDOM(view: EditorView) {
    const span = document.createElement('span');
    span.className = `cm-live-${this.kind}`;
    const html = withMarkdownSyntax(this.rendering.rules, () => withMarkdownSerializers(this.rendering.serializers,
      () => renderMarkdownInline(this.markdown)));
    if (this.kind === 'directive') span.innerHTML = html;
    else {
      const template = document.createElement('template');
      template.innerHTML = html;
      const content = template.content.querySelector(this.kind === 'asset' ? '.inline-image, [data-plugin-renderer]' : 'math, .math-error');
      span.append(content ?? this.markdown);
    }
    queueMicrotask(() => this.hydrate(span));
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
      view.dispatch({ selection: { anchor: this.from } });
      view.focus();
    });
    return span;
  }
  destroy(dom: HTMLElement) { destroyLiveMarkdown(dom); }
  ignoreEvent() { return true; }
}

export function renderedTablePosition(view: EditorView, target: EventTarget | null) {
  const element = target instanceof Element ? target : null;
  const block = element?.closest<HTMLElement>('[data-table-from]');
  if (!block) return;
  const from = Number(block.dataset.tableFrom);
  const cell = element?.closest('td, th');
  if (cell instanceof HTMLTableCellElement && cell.parentElement instanceof HTMLTableRowElement) {
    return tableCellPosition(view.state, from, cell.parentElement.rowIndex, cell.cellIndex);
  }
  return from;
}

class RenderedBlock extends WidgetType {
  constructor(readonly markdown: string, readonly from: number, readonly tableFrom: number | undefined,
    readonly rendering: PluginMarkdownRendering, readonly tasks: boolean, readonly listPattern: readonly OrderedListMarker[] | undefined,
    readonly hydrate: Hydrate, readonly navigate: (link: VaultLink) => void, readonly setTask: SetTask) { super(); }
  eq(other: RenderedBlock) {
    return this.rendering === other.rendering && this.tasks === other.tasks && this.markdown === other.markdown && this.listPattern === other.listPattern
      && this.from === other.from && this.tableFrom === other.tableFrom;
  }

  toDOM(view: EditorView) {
    const container = document.createElement('div');
    container.className = 'markdown-body cm-live-block';
    container.innerHTML = withMarkdownSyntax(this.rendering.rules, () => withMarkdownSerializers(this.rendering.serializers,
      () => renderMarkdown(this.markdown, { interactiveTasks: this.tasks, listPattern: this.listPattern })));
    if (this.tableFrom !== undefined) container.dataset.tableFrom = String(this.tableFrom);
    if (!view.state.readOnly) {
      container.tabIndex = 0;
      container.setAttribute('aria-label', 'Formatted block. Press Enter to edit Markdown.');
      const edit = (target: EventTarget | null) => {
        view.dispatch({ selection: { anchor: renderedTablePosition(view, target) ?? this.from } });
        view.focus();
      };
      container.addEventListener('click', (event) => {
        const element = event.target as Element;
        if (element.closest('button, summary, a[href^="#"]:not([data-target]), .note-embed-content, .lode-base-embed, .lode-canvas-embed, .lode-task-query input, input[data-task-offset]') ||
          element.closest('a.note-embed-title') || event.ctrlKey || event.metaKey || (event.altKey && contextLink(element)?.tag)) return;
        event.preventDefault();
        edit(event.target);
      });
      container.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && event.target === container) { event.preventDefault(); edit(event.target); }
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
      if (!this.setTask(view, this.from + offset, input.checked)) input.checked = input.defaultChecked;
    });
    container.addEventListener('toggle', () => view.requestMeasure(), true);
    queueMicrotask(() => this.hydrate(container));
    return container;
  }

  destroy(dom: HTMLElement) { destroyLiveMarkdown(dom); }
  ignoreEvent() { return true; }
}

export function livePreview(hydrate: Hydrate, navigate: (link: VaultLink) => void, setTask: SetTask) {
  const inline = ViewPlugin.fromClass(class {
    decorations: DecorationSet;
    constructor(view: EditorView) { this.decorations = inlineDecorations(view, setTask, hydrate, navigate); }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.viewportChanged || update.focusChanged ||
        syntaxTree(update.startState) !== syntaxTree(update.state) ||
        update.startState.facet(livePluginMarkdown) !== update.state.facet(livePluginMarkdown) ||
        update.startState.facet(liveListPattern) !== update.state.facet(liveListPattern) ||
        update.startState.facet(liveHeadingColors) !== update.state.facet(liveHeadingColors)) {
        this.decorations = inlineDecorations(update.view, setTask, hydrate, navigate);
      }
    }
  }, { decorations: (plugin) => plugin.decorations });

  function renderBlocks(state: EditorState) {
    const decorations: Range<Decoration>[] = [];
    const headerEnd = state.field(frontmatterEnd);
    const rendering = state.facet(livePluginMarkdown);
    const listPattern = state.facet(liveListPattern)[0];
    for (let node = syntaxTree(state).topNode.firstChild; node; node = node.nextSibling) {
      const { from, to, name } = node;
      if (from < headerEnd) continue;
      const child = node.firstChild;
      const start = state.doc.lineAt(from).from;
      const metadata = name === 'CommentBlock' && (tableFormulaComment.test(state.sliceDoc(from, to).trim()) || chartTableMarker.test(state.sliceDoc(from, to).trim()));
      const lastLine = state.doc.lineAt(to);
      const comment = name === 'ObsidianBlockComment' && (to === lastLine.to || lastLine.from > start);
      if (metadata || comment) {
        if (!state.field(focusState, false) || !selectionTouches(state, start, to)) {
          const end = comment && to !== lastLine.to ? lastLine.from - 1 : to;
          decorations.push(Decoration.replace({ block: true }).range(start, end));
        }
        continue;
      }
      const standalone = name === 'Paragraph' && child?.from === from && child.to === to;
      const image = standalone && (child.name === 'Image' || child.name === 'WikiImage');
      const url = standalone && child.name === 'Link' ? child.getChild('URL') : undefined;
      const destination = url ? state.sliceDoc(url.from, url.to).replace(/^<|>$/g, '')
        : standalone && child.name === 'WikiLink' ? wikiSyntax.exec(state.sliceDoc(from, to))?.[2] : undefined;
      const media = destination && !externalUrl(destination) && mediaKind(destination.split('#', 1)[0]);
      const callout = name === 'Blockquote' && calloutHeader.test(state.doc.lineAt(from).text);
      const math = name === 'DisplayMath' && displayMathAt(state.sliceDoc(start, to));
      const plugin = name === 'PluginBlock';
      if (name !== 'Table' && name !== 'FencedCode' && name !== 'CodeBlock' && name !== 'HorizontalRule' && !image && !media && !callout && !math && !plugin) continue;
      if (state.field(focusState, false) && selectionTouches(state, start, to)) continue;
      const widget = new RenderedBlock(state.doc.sliceString(start, to), start, name === 'Table' ? from : undefined,
        rendering, !state.readOnly && (callout || plugin), listPattern, hydrate, navigate, setTask);
      decorations.push(Decoration.replace({ block: true, widget }).range(start, to));
    }
    return RangeSet.of(decorations);
  }

  const blocks = StateField.define({
    create: renderBlocks,
    update(previous, transaction) {
      return transaction.docChanged || transaction.selection || transaction.effects.some((effect) => effect.is(focusEffect)) ||
        syntaxTree(transaction.startState) !== syntaxTree(transaction.state) || transaction.startState.readOnly !== transaction.state.readOnly
        || transaction.startState.facet(livePluginMarkdown) !== transaction.state.facet(livePluginMarkdown)
        || transaction.startState.facet(liveListPattern) !== transaction.state.facet(liveListPattern)
        ? renderBlocks(transaction.state) : previous;
    },
    provide: (field) => EditorView.decorations.from(field),
  });

  function target(event: MouseEvent, view: EditorView) {
    const link = contextLink(event.target);
    if (link?.tag && event.altKey) return { ...link, tagPage: tagPageGesture(event) };
    if (view.state.readOnly || event.ctrlKey || event.metaKey) return link;
  }

  return [focusState, frontmatterEnd, footnoteState, EditorView.focusChangeEffect.of((_, focus) => focusEffect.of(focus)), inline, blocks, EditorView.domEventHandlers({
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
