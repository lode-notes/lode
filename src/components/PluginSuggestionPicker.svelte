<script lang="ts">
  import { t } from '../lib/i18n.svelte';
  import { tick } from 'svelte';
  import type { PluginSuggestionOptions } from '@lode/plugin-sdk';

  let { options, onchoose }: { options: PluginSuggestionOptions; onchoose: (id: string) => void } = $props();
  let query = $state('');
  let index = $state(0);
  let list: HTMLDivElement;
  $effect(() => { query = options.initialQuery ?? ''; index = 0; });

  const searchable = $derived(options.items.map((item) => ({
    item, text: [item.label, item.detail, ...(item.keywords ?? [])].join(' ').toLocaleLowerCase(),
  })));
  const results = $derived.by(() => {
    const words = query.toLocaleLowerCase().trim().split(/\s+/);
    return searchable.filter(({ text }) => words.every((word) => text.includes(word)));
  });

  async function keys(event: KeyboardEvent) {
    if (event.isComposing || !results.length) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      onchoose(results[index].item.id);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      index = (index + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      await tick();
      list?.children[index]?.scrollIntoView({ block: 'nearest' });
    }
  }
</script>

<input class="plugin-suggestion-search" data-plugin-suggestion-search type="text" role="combobox" aria-label={t('Search suggestions')}
  aria-autocomplete="list" aria-expanded={results.length > 0} aria-controls="plugin-suggestions"
  aria-activedescendant={results.length ? `plugin-suggestion-${index}` : undefined}
  placeholder={options.placeholder ?? t('Search suggestions…')} autocomplete="off" value={query}
  oninput={(event) => { query = event.currentTarget.value; index = 0; }} onkeydown={keys} />
<div class="plugin-suggestion-results" role="listbox" aria-label={t('Suggestions')} id="plugin-suggestions" bind:this={list}>
  {#each results as { item }, row (item.id)}
    <button type="button" role="option" tabindex="-1" id={`plugin-suggestion-${row}`} aria-selected={index === row}
      onpointermove={() => index = row} onclick={() => onchoose(item.id)}>
      <span>{item.label}</span>
      {#if item.detail}<small>{item.detail}</small>{/if}
    </button>
  {/each}
</div>
{#if !results.length}<p class="muted" role="status">{t('No matching suggestions.')}</p>{/if}

<style>
  .plugin-suggestion-search { width: 100%; }
  .plugin-suggestion-results { max-height: min(50vh, 24rem); overflow: auto; margin-top: 0.5rem; }
  .plugin-suggestion-results button { display: grid; gap: 0.15rem; width: 100%; text-align: start; }
  [role="option"][aria-selected="true"] { background: var(--highlight); }
  small { color: var(--muted); }
</style>
