import { autocompletion, pickedCompletion, type Completion, type CompletionSource } from '@codemirror/autocomplete';
import { isolateHistory } from '@codemirror/commands';
import type { Diagnostic } from '@codemirror/lint';
import { EditorSelection, StateEffect, StateField } from '@codemirror/state';
import type { EditorState, Extension } from '@codemirror/state';
import { Decoration, EditorView, MatchDecorator, ViewPlugin } from '@codemirror/view';
import type { KeyBinding } from '@codemirror/view';
import type { CommunityPluginManifestV5, PluginCompletion, PluginDecoration, PluginEditorAnalysisV4, PluginEditorRanges,
  PluginEditorSnapshot, PluginEditorSuggestionContext, PluginEditorSuggestionResult, PluginTextChange } from '@lode/plugin-sdk';

export interface EditorSuggestionProvider {
  id: string;
  active(): boolean;
  signal: AbortSignal;
  provide(input: PluginEditorSuggestionContext): PluginEditorSuggestionResult | null | Promise<PluginEditorSuggestionResult | null>;
  report(error: unknown): void;
}

export interface PluginEditorHooks {
  extensions?: readonly Extension[];
  keybindings?: readonly KeyBinding[];
  marks?: NonNullable<CommunityPluginManifestV5['editorMarks']>;
  suggestions?: readonly EditorSuggestionProvider[];
  analyze?: (snapshot: PluginEditorSnapshot, signal: AbortSignal) =>
    Promise<readonly { name: string; analysis: PluginEditorAnalysisV4 | null; canFix?: () => boolean }[]>;
  complete?: (snapshot: PluginEditorSnapshot & { prefix: string; cursor: number; explicit: boolean }, signal: AbortSignal) =>
    Promise<readonly (readonly PluginCompletion[] | null)[]>;
}

export function pluginEditorMarks(marks: PluginEditorHooks['marks'] = []) {
  return marks.map(({ text, style, caseSensitive }) => {
    const pattern = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const matcher = new MatchDecorator({
      regexp: new RegExp(pattern, caseSensitive ? 'gu' : 'giu'),
      decoration: Decoration.mark({ class: `plugin-mark-${style}` }),
    });
    return ViewPlugin.define((view) => ({
      decorations: matcher.createDeco(view),
      update(update) { this.decorations = matcher.updateDeco(update, this.decorations); },
    }), { decorations: (plugin) => plugin.decorations });
  });
}

export const setPluginDecorations = StateEffect.define<readonly PluginDecoration[]>();

export const pluginDecorations = StateField.define({
  create: () => Decoration.none,
  update(previous, transaction) {
    const effect = transaction.effects.find((candidate) => candidate.is(setPluginDecorations));
    if (!effect) return transaction.docChanged ? Decoration.none : previous;
    return Decoration.set(effect.value.map(({ from, to, style, title }) => Decoration.mark({
      class: `plugin-mark-${style}`,
      attributes: title ? { title } : undefined,
    }).range(from, to)), true);
  },
  provide: (field) => EditorView.decorations.from(field),
});

export function pluginTextChanges(input: unknown, length: number): PluginTextChange[] {
  if (!Array.isArray(input) || !input.length || input.length > 64) throw new Error('Provide 1–64 editor changes.');
  let end = -1;
  let start = -1;
  let bytes = 0;
  return input.map((change) => {
    const { from, to, insert } = change ?? {};
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || from < end || from === start
      || to < from || to > length || typeof insert !== 'string'
      || (bytes += new TextEncoder().encode(insert).byteLength) > 256 * 1024) {
      throw new Error('Use ordered, nonoverlapping UTF-16 ranges and at most 256 KiB of replacement text.');
    }
    start = from;
    end = to;
    return { from, to, insert };
  });
}

export function pluginEditorTransaction(state: EditorState, input: unknown, result?: PluginEditorRanges | null) {
  const changes = result != null && Array.isArray(input) && input.length === 0
    ? state.changes([])
    : state.changes(pluginTextChanges(input, state.doc.length));
  if (result == null) return { changes };
  const { ranges, mainIndex } = result;
  if (!Array.isArray(ranges) || ranges.length < 1 || ranges.length > 64
      || !Number.isInteger(mainIndex) || mainIndex < 0 || mainIndex >= ranges.length) {
    throw new Error('Provide 1–64 result selections and a valid main selection index.');
  }
  const validOffset = (offset: number) => Number.isInteger(offset) && offset >= 0 && offset <= changes.newLength;
  const selection = EditorSelection.create(ranges.map((range) => {
    if (!range || !validOffset(range.anchor) || !validOffset(range.head)) {
      throw new Error('Use UTF-16 selection offsets within the resulting editor text.');
    }
    return EditorSelection.range(range.anchor, range.head);
  }), mainIndex);
  return { changes, selection };
}

export function editorPluginResults(markdown: string, results: Awaited<ReturnType<NonNullable<PluginEditorHooks['analyze']>>>,
  canEdit: (view: EditorView) => boolean) {
  const diagnostics: Diagnostic[] = [];
  const decorations: PluginDecoration[] = [];
  const validRange = (entry: { from: number; to: number }) => Number.isInteger(entry.from) && Number.isInteger(entry.to)
    && entry.from >= 0 && entry.from <= entry.to && entry.to <= markdown.length;
  for (const { name, analysis, canFix } of results) {
    if (Array.isArray(analysis?.diagnostics)) for (const diagnostic of analysis.diagnostics.slice(0, 100)) {
      if (diagnostic && validRange(diagnostic) && ['info', 'warning', 'error'].includes(diagnostic.severity)
        && typeof diagnostic.message === 'string' && diagnostic.message.length <= 512) {
        const { from, to, severity, message } = diagnostic;
        const actions: Array<NonNullable<Diagnostic['actions']>[number]> = [];
        if (canFix?.() && Array.isArray(diagnostic.fixes)) for (const fix of diagnostic.fixes.slice(0, 4)) {
          if (!fix || typeof fix.label !== 'string' || !fix.label.trim() || fix.label.length > 100) continue;
          try {
            const changes = pluginTextChanges(fix.changes, markdown.length);
            actions.push({ name: fix.label, apply: (view) => {
              if (!canFix() || !canEdit(view) || view.state.doc.toString() !== markdown) return;
              view.dispatch({ changes, annotations: isolateHistory.of('full'), userEvent: 'input.plugin' });
            } });
          } catch { /* Invalid fixes do not hide valid lint warnings. */ }
        }
        diagnostics.push({ from, to, severity, message, source: name, actions });
      }
    }
    if (Array.isArray(analysis?.decorations)) for (const decoration of analysis.decorations.slice(0, 100)) {
      if (decoration && validRange(decoration) && decoration.from < decoration.to
        && ['highlight', 'underline', 'muted'].includes(decoration.style)) {
        const { from, to, style, title } = decoration;
        decorations.push({ from, to, style, title: typeof title === 'string' ? title.slice(0, 256) : undefined });
      }
    }
  }
  return { diagnostics, decorations };
}

function completionOptions(items: readonly PluginCompletion[]): Completion[] {
  return Array.isArray(items) ? items.slice(0, 30).flatMap((item) => {
    if (!item || typeof item.label !== 'string' || !item.label || item.label.length > 100) return [];
    if (item.insert !== undefined && (typeof item.insert !== 'string' || item.insert.length > 4096)) return [];
    return [{ label: item.label, apply: item.insert, detail: typeof item.detail === 'string' ? item.detail.slice(0, 200) : undefined }];
  }) : [];
}

const reservedCompletion = (before: string) => /\[\[[^\]]*$/u.test(before) || /^\s*\/\S*$/u.test(before);

export function editorSuggestionSource(path: string, provider: EditorSuggestionProvider): CompletionSource {
  return async (context) => {
    const { state, pos, explicit } = context;
    if (!provider.active() || context.aborted || state.readOnly || state.doc.length > 256 * 1024) return null;
    const line = state.doc.lineAt(pos);
    if (reservedCompletion(line.text.slice(0, pos - line.from))) return null;
    const markdown = state.doc.toString();
    if (new TextEncoder().encode(markdown).byteLength > 256 * 1024) return null;
    const controller = new AbortController();
    const stop = () => controller.abort();
    context.addEventListener('abort', stop, { onDocChange: true });
    provider.signal.addEventListener('abort', stop, { once: true });
    try {
      const result = await provider.provide({ path, markdown, cursor: pos, line: line.text, lineStart: line.from, explicit, signal: controller.signal });
      if (!result || controller.signal.aborted || !provider.active()) return null;
      const { from, to = pos, items } = result;
      if (!Number.isInteger(from) || !Number.isInteger(to) || from < line.from || from > pos || to < pos || to > line.to) {
        throw new Error('Editor suggestions must provide a replacement range on the cursor line.');
      }
      const options = completionOptions(items).map((option): Completion => ({
        ...option,
        apply(view, completion, start, end) {
          const current = view.state;
          if (controller.signal.aborted || !provider.active() || current.readOnly || current.doc !== state.doc
            || current.selection.main.head !== pos) return;
          const changes = current.changes({ from: start, to: end, insert: typeof option.apply === 'string' ? option.apply : option.label });
          const { ranges, mainIndex } = current.selection;
          const selection = EditorSelection.create(ranges.map((range, index) => index === mainIndex
            ? EditorSelection.cursor(changes.mapPos(end, 1)) : range.map(changes)), mainIndex);
          view.dispatch({ changes, selection, scrollIntoView: true, userEvent: 'input.complete',
            annotations: [pickedCompletion.of(completion), isolateHistory.of('full')] });
        },
      }));
      return options.length ? { from, to, options } : null;
    } catch (error) {
      if (!controller.signal.aborted && provider.active()) provider.report(error);
      return null;
    } finally { provider.signal.removeEventListener('abort', stop); }
  };
}

export function pluginCompletion(path: string, complete: PluginEditorHooks['complete'], suggestions: readonly EditorSuggestionProvider[] = []) {
  const sources = suggestions.map((provider) => editorSuggestionSource(path, provider));
  if (complete) sources.unshift(async (context) => {
    const line = context.state.doc.lineAt(context.pos);
    const before = line.text.slice(0, context.pos - line.from);
    if (reservedCompletion(before)) return null;
    const prefix = /[\p{L}\p{N}_-]+$/u.exec(before)?.[0] ?? '';
    if ((!context.explicit && prefix.length < 2) || prefix.length > 64 || context.state.doc.length > 256 * 1024) return null;
    const markdown = context.state.doc.toString();
    const controller = new AbortController();
    context.addEventListener('abort', () => controller.abort(), { onDocChange: true });
    const suggestions = await complete({ markdown, path, prefix, cursor: context.pos, explicit: context.explicit }, controller.signal);
    if (context.aborted) return null;
    const options = suggestions.flatMap((items) => items ? completionOptions(items) : []);
    return options.length ? { from: context.pos - prefix.length, options } : null;
  });
  return autocompletion({ override: sources });
}
