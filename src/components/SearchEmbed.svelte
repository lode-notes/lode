<script lang="ts">
  import { tick } from 'svelte';
  import { fileName } from '../lib/paths';
  import type { SearchEmbedContext } from '../lib/search-embed';
  import type { SearchPage, VaultSearchClient } from '../lib/search-client';
  import { searchMatchLabel } from '../lib/vault-search';
  import { t } from '../lib/i18n.svelte';

  let { context, origin, query, blocks, onresize }: {
    context: SearchEmbedContext; origin: string; query: string; blocks: boolean; onresize?: () => void;
  } = $props();

  const blockPageSize = 20;
  let blockLimit = blockPageSize;
  let page = $state.raw<SearchPage>();
  let error = $state('');
  let pending = $state(false);
  let pagination: { client: VaultSearchClient; signal: AbortSignal; refresh: (limit: number) => Promise<SearchPage> } | undefined;
  const displayedBlocks = $derived(page?.results.reduce((count, result) => count + result.matches.length, 0) ?? 0);
  const totalBlocks = $derived(page?.totalBlocks ?? 0);

  $effect(() => {
    pagination = undefined;
    if (!query) return;
    if (!blocks) context.indexAttachments();
    const client = context.client;
    const documents = context.corpus();
    const options = { query, matchCase: false, offset: 0, sort: 'relevance' as const,
      mode: blocks ? 'blocks' as const : undefined, excludePath: blocks ? undefined : origin, excludedFolders: context.excludedFolders() };
    const controller = new AbortController();
    const { signal } = controller;
    const limit = blocks ? blockLimit : 12;
    const refresh = (limit: number) => client.run(documents, { ...options, limit }, signal);
    pending = true;
    const timer = setTimeout(async () => {
      try {
        const next = await refresh(limit);
        if (!signal.aborted) {
          page = next;
          error = '';
          pagination = { client, signal, refresh };
        }
      } catch (cause) {
        if (!signal.aborted) error = cause instanceof Error ? cause.message : String(cause);
      } finally {
        if (!signal.aborted) { pending = false; await tick(); onresize?.(); }
      }
    }, 160);
    return () => { clearTimeout(timer); controller.abort(); };
  });

  async function showMoreBlocks() {
    const current = page;
    const session = pagination;
    if (!current || !session || pending || session.signal.aborted) return;
    const offset = displayedBlocks;
    const limit = offset + blockPageSize;
    pending = true;
    try {
      const more = current.ranking === undefined ? undefined
        : await session.client.nextPage(current.ranking, offset, blockPageSize, session.signal);
      let next: SearchPage;
      if (more) {
        const last = current.results.at(-1);
        const first = more[0];
        // A page boundary may fall inside one note's matches.
        const results = last && first?.path === last.path
          ? [...current.results.slice(0, -1), { ...first, matches: [...last.matches, ...first.matches] }, ...more.slice(1)]
          : [...current.results, ...more];
        next = { ...current, results };
      } else next = await session.refresh(limit);
      if (!session.signal.aborted) { blockLimit = limit; page = next; error = ''; }
    } catch (cause) {
      if (!session.signal.aborted) error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (!session.signal.aborted) { pending = false; await tick(); onresize?.(); }
    }
  }
</script>

<section class="note-query" aria-label={blocks ? t('Block query') : t('Embedded project search')}>
  <div class="query-header">
    {#if blocks}
      <strong title={query}>{t('Block query')}</strong>
      {#if page && !error}<span class="muted">{totalBlocks === 1 ? t('1 block') : t('{count} blocks', { count: totalBlocks })}</span>{/if}
    {:else}
      <button class="secondary" onclick={() => context.showSearch(query)} title={query}>{t('Open in Search')}</button>
      {#if page && !error}<span class="muted">{page.paths.length === 1 ? t('1 file') : t('{count} files', { count: page.paths.length })}</span>{/if}
    {/if}
  </div>
  {#if !query}
    <p class="muted" role="status">{t('Enter a search expression in the query block.')}</p>
  {:else if error}
    <p class="muted" role="status">{error}</p>
  {:else if !page}
    <p class="muted" role="status">{t('Searching…')}</p>
  {:else if blocks}
    {#if displayedBlocks}
      <ul aria-label={t('Matching blocks')}>
        {#each page.results as { path, matches } (path)}
          {#each matches as match (match.from)}
            <li>
              <button class="query-result" onclick={() => context.open(path, match)}>
                <span class="block-excerpt">{match.text}</span>
                <small>{t('{path} · Line {line}', { path, line: match.line })}</small>
              </button>
            </li>
          {/each}
        {/each}
      </ul>
      {#if displayedBlocks < totalBlocks}
        <button class="secondary" disabled={pending} onclick={showMoreBlocks}>{t('Show more')}</button>
      {/if}
    {:else}
      <p class="muted" role="status">{t('No matching blocks.')}</p>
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
