<script lang="ts">
  import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
  import { foldGutter, foldKeymap, syntaxHighlighting } from '@codemirror/language';
  import { openSearchPanel, search, searchKeymap } from '@codemirror/search';
  import { Compartment, EditorState, type Text } from '@codemirror/state';
  import { Decoration, EditorView, keymap, lineNumbers, MatchDecorator, ViewPlugin } from '@codemirror/view';
  import { t } from '../lib/i18n.svelte';
  import { textPreviewHighlight, textPreviewLanguage } from '../lib/text-preview-language';

  let { label, text, extension, editable = false, locked = false, onchange }: {
    label: string;
    text: string;
    extension: string;
    editable?: boolean;
    locked?: boolean;
    onchange?: (dirty: boolean) => void;
  } = $props();
  let host = $state<HTMLDivElement>();
  let view = $state.raw<EditorView>();
  let wrap = $state(false);
  const wrapping = new Compartment();
  const writing = new Compartment();
  let saved: Text;
  const log = $derived(extension === 'log');

  export function getText() { return view?.state.doc.toString(); }

  export function markSaved(text: string) {
    if (!view) return;
    // Reset the saved checkpoint without clearing undo history.
    const doc = view.state.toText(text);
    if (!doc.eq(view.state.doc)) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: doc } });
    }
    saved = view.state.doc;
    onchange?.(false);
  }

  // Match levels at the start of a line or after a timestamp, rather than in message text.
  const logLevels = new MatchDecorator({
    regexp: /^\s*(?:\[?(?:\d{4}-\d{2}-\d{2}[ T])?\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?\]?\s+)?\[?(ERROR|FATAL|CRITICAL|WARN(?:ING)?|INFO|DEBUG|TRACE)\b(?=\]|[\s:]|$)/g,
    decorate(add, _from, to, match) {
      const level = match[1];
      const severity = /^(?:ERROR|FATAL|CRITICAL)$/.test(level) ? 'error' : level.startsWith('WARN') ? 'warning' : 'info';
      add(to - level.length, to, Decoration.mark({ class: `text-log-${severity}` }));
    },
  });
  const logHighlight = ViewPlugin.define((editor) => ({
    decorations: logLevels.createDeco(editor),
    update(update) { this.decorations = logLevels.updateDeco(update, this.decorations); },
  }), { decorations: (plugin) => plugin.decorations });

  $effect(() => {
    if (!host) return;
    const editor = new EditorView({
      parent: host,
      doc: text,
      extensions: [
        writing.of(EditorState.readOnly.of(true)),
        EditorView.contentAttributes.of({ 'aria-label': label, tabindex: '0', spellcheck: 'false' }),
        EditorState.phrases.of({
          Find: t('Find'), next: t('Next'), previous: t('Previous'), all: t('All'),
          'match case': t('Match case'), regexp: t('Regular expression'), 'by word': t('Whole words'), close: t('Close'),
          'Fold line': t('Fold line'), 'Unfold line': t('Unfold line'), 'folded code': t('Folded section'), unfold: t('Unfold'),
          'Folded lines': t('Folded lines'), 'Unfolded lines': t('Unfolded lines'), to: t('to'),
          'current match': t('Current match'), 'on line': t('On line'),
          Replace: t('Replace'), replace: t('Replace'), 'replace all': t('Replace all'),
          'replaced match on line $': t('Replaced match on line $'), 'replaced $ matches': t('Replaced $ matches'),
        }),
        lineNumbers(),
        extension === 'json' || extension === 'yaml' || extension === 'yml' ? foldGutter() : [],
        textPreviewLanguage(extension),
        syntaxHighlighting(textPreviewHighlight),
        log ? logHighlight : [],
        wrapping.of([]),
        search({ top: true }),
        editable ? [
          history(),
          keymap.of(historyKeymap),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onchange?.(!update.state.doc.eq(saved));
          }),
        ] : [],
        keymap.of([...searchKeymap, ...foldKeymap, ...defaultKeymap]),
      ],
    });
    saved = editor.state.doc;
    view = editor;
    if (editable) editor.focus();
    return () => editor.destroy();
  });

  $effect(() => {
    view?.dispatch({ effects: wrapping.reconfigure(wrap ? EditorView.lineWrapping : []) });
  });

  $effect(() => {
    const writable = editable && !locked;
    view?.dispatch({ effects: writing.reconfigure([EditorState.readOnly.of(!writable), EditorView.editable.of(writable)]) });
  });
</script>

<div class="source-toolbar">
  <button class="secondary" onclick={() => { if (view) openSearchPanel(view); }}>{t('Find')}</button>
  {#if log}<label><input type="checkbox" bind:checked={wrap} /> {t('Wrap lines')}</label>{/if}
</div>
<div class="text-source" bind:this={host}></div>

<style>
  .source-toolbar { display: flex; align-items: center; flex-wrap: wrap; gap: .5rem; }
  .text-source { flex: 1; min-height: 0; min-width: 0; border: 1px solid var(--line); border-radius: 6px; overflow: hidden; }
  .text-source :global(.cm-editor) { height: 100%; }
  .text-source :global(.cm-scroller) { font: var(--source-size, 13px)/1.6 var(--mono); }
  .text-source :global(.cm-gutters), .text-source :global(.cm-panels) {
    background: var(--panel); color: var(--muted); border-color: var(--line);
  }
  .text-source :global(.cm-search .cm-button) { background: var(--panel); color: var(--text); border-color: var(--line); }
  .text-source :global(.cm-searchMatch) { background: var(--highlight-mark, #e9b84e70); color: var(--text); }
  .text-source :global(.cm-searchMatch-selected) { outline: 1px solid var(--accent); }
  .text-source :global(.text-log-error) { color: light-dark(#a12624, #ffa5a1); font-weight: 600; }
  .text-source :global(.text-log-warning) { color: light-dark(#805400, #edc376); font-weight: 600; }
  .text-source :global(.text-log-info) { color: var(--muted); }
</style>
