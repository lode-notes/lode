<script lang="ts">
  import { tick } from 'svelte';
  import { fileName } from '../lib/paths';
  import type { SearchEmbedContext } from '../lib/search-embed';
  import type { SearchPage } from '../lib/search-client';
  import { searchMatchLabel } from '../lib/vault-search';

  let { context, origin, query, blocks, onresize }: {
    context: SearchEmbedContext; origin: string; query: string; blocks: boolean; onresize?: () => void;
  } = $props();

  const blockPageSize = 20;
  let blockLimit = $state(blockPageSize);
  let page = $state.raw<SearchPage>();
  let error = $state('');
  const displayedBlocks = $derived(page?.results.reduce((count, result) => count + result.matches.length, 0) ?? 0);
  const totalBlocks = $derived(page?.totalBlocks ?? 0);

  $effect(() => {
    if (!query) return;
    if (!blocks) context.indexAttachments();
    const documents = context.corpus();
    const options = { query, matchCase: false, limit: blocks ? blockLimit : 12, offset: 0, sort: 'relevance' as const,
      mode: blocks ? 'blocks' as const : undefined, excludePath: blocks ? undefined : origin, excludedFolders: context.excludedFolders() };
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const next = await context.client.run(documents, options, controller.signal);
        if (!controller.signal.aborted) { page = next; error = ''; }
      } catch (cause) {
        if (!controller.signal.aborted) error = cause instanceof Error ? cause.message : String(cause);
      } finally {
        if (!controller.signal.aborted) { await tick(); onresize?.(); }
      }
    }, 160);
    return () => { clearTimeout(timer); controller.abort(); };
  });
</script>

<section class="note-query" aria-label={blocks ? 'Block query' : 'Embedded project search'}>
  <div class="query-header">
    {#if blocks}
      <strong title={query}>Block query</strong>
      {#if page && !error}<span class="muted">{totalBlocks} {totalBlocks === 1 ? 'block' : 'blocks'}</span>{/if}
    {:else}
      <button class="secondary" onclick={() => context.showSearch(query)} title={query}>Open in Search</button>
      {#if page && !error}<span class="muted">{page.paths.length} {page.paths.length === 1 ? 'file' : 'files'}</span>{/if}
    {/if}
  </div>
  {#if !query}
    <p class="muted" role="status">Enter a search expression in the query block.</p>
  {:else if error}
    <p class="muted" role="status">{error}</p>
  {:else if !page}
    <p class="muted" role="status">Searching…</p>
  {:else if blocks}
    {#if displayedBlocks}
      <ul aria-label="Matching blocks">
        {#each page.results as { path, matches } (path)}
          {#each matches as match (match.from)}
            <li>
              <button class="query-result" onclick={() => context.open(path, match)}>
                <span class="block-excerpt">{match.text}</span>
                <small>{path} · Line {match.line}</small>
              </button>
            </li>
          {/each}
        {/each}
      </ul>
      {#if displayedBlocks < totalBlocks}
        <button class="secondary" disabled={blockLimit > displayedBlocks} onclick={() => { blockLimit += blockPageSize; }}>Show more</button>
      {/if}
    {:else}
      <p class="muted" role="status">No matching blocks.</p>
    {/if}
  {:else if page.results.length}
    <ul>
      {#each page.results as { path, matches } (path)}
        {@const match = matches[0]}
        <li>
          <button class="query-result" title={path} onclick={() => context.open(path, match)}>
            <strong>{fileName(path)}</strong>
            {#if match}<small>{#if match.location}<strong>{searchMatchLabel(match)}</strong> {/if}{match.before}<mark>{match.text}</mark>{match.after}</small>{/if}
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .note-query { border: 1px solid var(--line); border-radius: var(--lode-control-radius); padding: .5em; margin-block: .6em; font-size: .88em; }
  .query-header { display: flex; align-items: center; gap: 8px; }
  .note-query ul { list-style: none; padding: 0; margin: .3em 0 0; }
  .note-query li { margin: 0; }
  .query-result { display: grid; text-align: start; width: 100%; gap: 2px; padding: 4px; overflow-wrap: anywhere; }
  .query-result:hover { background: var(--highlight); }
  .query-result small { color: var(--muted); }
  .block-excerpt { white-space: pre-wrap; }
  mark { background: var(--highlight-mark, #e9b84e70); color: var(--text); }
</style>
