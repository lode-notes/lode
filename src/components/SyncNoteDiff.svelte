<script lang="ts">
  import { diffArrays } from 'diff';
  import { t } from '../lib/i18n.svelte';

  let { before, after, beforeLabel, afterLabel }: {
    before: string | null; after: string | null; beforeLabel: string; afterLabel: string;
  } = $props();

  const lines = (text: string | null) => text === null ? [] : text.replace(/\r\n?/g, '\n').split('\n');
  let older = $derived(lines(before));
  let newer = $derived(lines(after));
  let changes = $derived(diffArrays(older, newer, { maxEditLength: 512, timeout: 150 }));
  let visible = $state(250);
  let rows = $derived.by(() => {
    const result: { left?: string; right?: string; change?: boolean; skipped?: number }[] = [];
    if (!changes) return result;
    let removed: string[] = [];
    let added: string[] = [];
    function flush() {
      for (let i = 0; i < Math.max(removed.length, added.length); i++) {
        result.push({ left: removed[i], right: added[i], change: true });
      }
      removed = [];
      added = [];
    }
    for (const part of changes) {
      if (part.removed) removed = part.value;
      else if (part.added) added = part.value;
      else {
        flush();
        if (part.value.length > 8) {
          for (const line of part.value.slice(0, 3)) result.push({ left: line, right: line });
          result.push({ skipped: part.value.length - 6 });
          for (const line of part.value.slice(-3)) result.push({ left: line, right: line });
        } else {
          for (const line of part.value) result.push({ left: line, right: line });
        }
      }
    }
    flush();
    return result;
  });
</script>

{#if before === null || after === null}
  <p>{t('{label} has no note text.', { label: before === null ? beforeLabel : afterLabel })}</p>
{/if}
{#if changes?.every((part) => !part.added && !part.removed)}
  <p>{t('The note text matches.')}</p>
{:else if !changes}
  <p>{t('This change is too large to highlight line by line.')}</p>
  <div class="recovery-compare">
    <label>{beforeLabel}<textarea readonly rows="10" value={before ?? ''}></textarea></label>
    <label>{afterLabel}<textarea readonly rows="10" value={after ?? ''}></textarea></label>
  </div>
{:else}
  <div class="labels"><strong>{beforeLabel}</strong><strong>{afterLabel}</strong></div>
  <div class="legend"><span class="removed">− {t('Removed')}</span><span class="added">+ {t('Added')}</span></div>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex (Keyboard users need to scroll the diff.) -->
  <div class="diff" role="region" aria-label={t('Changes between the two versions')} tabindex="0">
    {#each rows.slice(0, visible) as row}
      {#if row.skipped}
        <p class="skip">{t('{count} unchanged lines', { count: row.skipped })}</p>
      {:else}
        <div class="row" class:changed={row.change}>
          <pre class="left" class:removed={row.change && row.left !== undefined} class:empty={row.left === undefined}><span aria-hidden="true">{row.change && row.left !== undefined ? '−' : ' '}</span>{row.left ?? ''}</pre>
          <pre class="right" class:added={row.change && row.right !== undefined} class:empty={row.right === undefined}><span aria-hidden="true">{row.change && row.right !== undefined ? '+' : ' '}</span>{row.right ?? ''}</pre>
        </div>
      {/if}
    {/each}
  </div>
  {#if rows.length > visible}<button class="secondary" onclick={() => { visible += 250; }}>{t('Show more lines')}</button>{/if}
{/if}

<style>
  .labels, .row { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .labels strong, pre { padding: 0.2rem 0.5rem; min-width: 0; overflow-wrap: anywhere; }
  .legend { display: flex; flex-wrap: wrap; gap: 0.5rem; font-size: 0.9em; }
  .legend span { padding: 0.1rem 0.4rem; }
  .diff { max-height: 50vh; overflow: auto; border: 1px solid var(--line); border-radius: var(--lode-control-radius); }
  pre { display: flex; gap: 0.4rem; margin: 0; white-space: pre-wrap; font: 0.9em/1.45 var(--mono, monospace); }
  pre span { flex: none; width: 1ch; }
  .right { border-inline-start: 1px solid var(--line); }
  .skip { padding: 0.3rem 0.6rem; background: var(--field); }
  .removed { background: color-mix(in srgb, #c04047 17%, var(--surface)); }
  .added { background: color-mix(in srgb, #2d915c 17%, var(--surface)); }
  @media (max-width: 620px) {
    .row { display: block; }
    .right { border-inline-start: none; }
    .row:not(.changed) .right, .row .empty { display: none; }
  }
</style>
