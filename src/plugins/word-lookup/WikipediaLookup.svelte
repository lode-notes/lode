<script lang="ts">
  import { onMount } from 'svelte';
  import { searchWikipedia } from './wikipedia';

  let { term }: { term: string } = $props();
  let request: AbortController | undefined;
  let articles = $state.raw<ReturnType<typeof searchWikipedia>>();
  let selected = $state(0);

  function load() {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    selected = 0;
    const timer = window.setTimeout(() => controller.abort(new Error('Wikipedia took too long to respond.')), 10_000);
    articles = searchWikipedia(term, controller.signal).finally(() => window.clearTimeout(timer));
  }

  onMount(() => {
    load();
    return () => request?.abort();
  });
</script>

<div class="wikipedia-result">
  {#await articles}
    <p role="status">Looking up “{term}” on Wikipedia…</p>
  {:then matches}
    {#if !articles}
      <p role="status">Looking up “{term}” on Wikipedia…</p>
    {:else if matches?.length}
      {@const article = matches[selected]}
      {#if matches.length > 1}
        <select aria-label="Wikipedia article" bind:value={selected}>
          {#each matches as match, index (match.id)}
            <option value={index}>{match.title}</option>
          {/each}
        </select>
      {:else}
        <h3>{article.title}</h3>
      {/if}
      <p class="extract">{article.extract}</p>
      <footer>
        <span class="source">{article.source}</span>
        <span title="https://creativecommons.org/licenses/by-sa/4.0/">Shortened excerpt · CC BY-SA 4.0</span>
      </footer>
    {:else}
      <p role="status">No Wikipedia preview found for “{term}”.</p>
    {/if}
  {:catch error}
    <p role="alert">{error instanceof Error ? error.message : 'Could not load the Wikipedia preview.'}</p>
    <button class="secondary" type="button" onclick={load}>Try again</button>
  {/await}
</div>

<style>
  .wikipedia-result { display: grid; gap: 9px; padding: 10px 13px 13px; }
  select { width: 100%; }
  h3, p { margin: 0; }
  h3 { font-size: 1rem; }
  .extract { white-space: pre-line; line-height: 1.55; }
  footer { display: grid; gap: 2px; color: var(--muted); font-size: .8rem; }
  .source { user-select: text; }
  .secondary { justify-self: start; }
</style>
