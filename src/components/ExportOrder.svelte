<script lang="ts">
  import type { ExportSource } from '../lib/document-export';
  import { t } from '../lib/i18n.svelte';

  let { sources, busy, onchange }: {
    sources: ExportSource[];
    busy: boolean;
    onchange: (sources: ExportSource[]) => void;
  } = $props();
  const breaks = $derived(sources.slice(1).filter(source => !source.continuePage).length);

  function move(index: number, step: number) {
    const order = sources.slice();
    const [note] = order.splice(index, 1);
    order.splice(index + step, 0, note);
    onchange(order);
  }
</script>

<fieldset disabled={busy}>
  <legend>{t('Note order')}</legend>
  <label>
    <input type="checkbox" checked={breaks === sources.length - 1} indeterminate={breaks > 0 && breaks < sources.length - 1}
      onchange={event => onchange(sources.map(note => ({ ...note, continuePage: !event.currentTarget.checked })))} />
    {t('Start each note on a new page')}
  </label>
  <ol>
    {#each sources as source, index (source.path)}
      <li>
        <span title={source.path}>{index + 1}. {source.path}</span>
        {#if index > 0}
          <input type="checkbox" checked={!source.continuePage} title={t('Start on a new page')} aria-label={t('Start on a new page')}
            onchange={event => onchange(sources.map(note => note === source ? { ...note, continuePage: !event.currentTarget.checked } : note))} />
        {/if}
        <button type="button" class="secondary" aria-label={t('Move up')} title={t('Move up')} disabled={index === 0}
          onclick={() => move(index, -1)}>↑</button>
        <button type="button" class="secondary" aria-label={t('Move down')} title={t('Move down')} disabled={index === sources.length - 1}
          onclick={() => move(index, 1)}>↓</button>
      </li>
    {/each}
  </ol>
</fieldset>

<style>
  fieldset { min-width: 0; border: 1px solid var(--line); border-radius: 7px; padding: 8px; }
  ol { margin: 6px 0 0; padding: 0; max-height: 25dvh; overflow: auto; }
  label, li { display: flex; gap: 7px; align-items: center; }
  li { padding-block: 3px; }
  li span { flex: 1; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  button { min-width: 34px; min-height: 34px; }
  input[type="checkbox"] { width: 17px; height: 17px; flex: none; }
</style>
