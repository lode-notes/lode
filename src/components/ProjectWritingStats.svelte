<script lang="ts">
  import { backgroundNoteLength } from '../lib/note-analysis-client';
  import type { Workspace } from '../lib/workspace.svelte';
  import { writingMetrics } from '../lib/writing-metrics';
  import { t } from '../lib/i18n.svelte';

  let { model }: { model: Workspace } = $props();

  const numberFormat = new Intl.NumberFormat();
  const sources = $derived(model.indexing ? undefined : model.notes.map(({ path }) => model.currentNoteSource(path)));
  let totals = $state.raw<Awaited<ReturnType<typeof measure>>>();
  let failed = $state(false);

  async function measure(notes: readonly (string | undefined)[], signal: AbortSignal) {
    const result = { notes: 0, words: 0, characters: 0, sentences: 0 };
    let budget = 0;
    for (const source of notes) {
      signal.throwIfAborted();
      if (source === undefined) continue;
      const { words, size } = source.length >= backgroundNoteLength
        ? await model.noteAnalysis.measure(source, true, signal) : writingMetrics(source, true);
      result.notes++;
      result.words += words;
      result.characters += size!.characters;
      result.sentences += size!.sentences;
      budget += source.length + 1;
      if (budget >= backgroundNoteLength) {
        budget = 0;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    }
    return result;
  }

  $effect(() => {
    const notes = sources;
    totals = undefined;
    failed = false;
    if (!notes) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      void measure(notes, signal).then((result) => {
        if (!signal.aborted) totals = result;
      }).catch(() => {
        if (!signal.aborted) failed = true;
      });
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  });
</script>

<div class="modal-form">
  {#if totals}
    <p>{t('Totals for Markdown notes, including unsaved edits.')}</p>
    <dl>
      <dt>{t('Notes')}</dt><dd>{numberFormat.format(totals.notes)}</dd>
      <dt>{t('Words')}</dt><dd>{numberFormat.format(totals.words)}</dd>
      <dt>{t('Characters')}</dt><dd>{numberFormat.format(totals.characters)}</dd>
      <dt>{t('Sentences')}</dt><dd>{numberFormat.format(totals.sentences)}</dd>
    </dl>
    {#if totals.notes < model.notes.length || model.indexMisses}
      <p class="muted" role="status">{t('Some project items could not be included. Totals may be incomplete.')}</p>
    {/if}
  {:else if failed}
    <p class="modal-error" role="alert">{t('Could not count project writing statistics.')}</p>
  {:else}
    <p class="muted" role="status">{model.indexing ? t('Waiting for project indexing…') : t('Counting project notes…')}</p>
  {/if}
</div>

<style>
  p, dl, dd { margin: 0; }
  dl { display: grid; grid-template-columns: 1fr auto; gap: 8px 24px; }
  dd { text-align: end; font-variant-numeric: tabular-nums; }
</style>
