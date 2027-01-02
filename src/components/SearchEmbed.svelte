<script lang="ts">
  import { tick, untrack } from 'svelte';
  import { fileName } from '../lib/paths';
  import type { SearchEmbedContext, SearchTab } from '../lib/search-embed';
  import type { SearchPage, VaultSearchClient } from '../lib/search-client';
  import { searchMatchLabel } from '../lib/vault-search';
  import { t } from '../lib/i18n.svelte';
  import { mayReferenceSavedSearch } from '../lib/search-query';
  import SearchCompletions from './SearchCompletions.svelte';

  let { context, origin, query: embeddedQuery = '', blocks, tab, onresize }: {
    context: SearchEmbedContext; origin?: string; query?: string; blocks: boolean; tab?: SearchTab; onresize?: () => void;
  } = $props();

  const pageSize = 20;
  let resultLimit = pageSize;
  let page = $state.raw<SearchPage | undefined>(untrack(() => tab?.page));
  const query = $derived((tab?.query ?? embeddedQuery).trim());
  let error = $state('');
  let pending = $state(false);
  let input = $state<HTMLTextAreaElement>();
  let pagination: { client: VaultSearchClient; signal: AbortSignal; refresh: (limit: number) => Promise<SearchPage> } | undefined;
  const displayedBlocks = $derived(page?.results.reduce((count, result) => count + result.matches.length, 0) ?? 0);
  const totalBlocks = $derived(page?.totalBlocks ?? 0);
  const displayed = $derived(blocks ? displayedBlocks : page?.results.length ?? 0);
  const total = $derived(blocks ? totalBlocks : page?.paths.length ?? 0);

  function showPage(next: SearchPage) {
    page = next;
    if (tab) tab.page = next;
  }

  $effect(() => {
    pagination = undefined;
    error = '';
    if (!query) { pending = false; return; }
    if (!blocks) context.indexAttachments();
    const client = context.client;
    const documents = context.corpus();
    const options = { query, matchCase: tab?.matchCase ?? false, offset: 0, sort: 'relevance' as const,
      mode: blocks ? 'blocks' as const : undefined, excludePath: blocks ? undefined : origin, excludedFolders: context.excludedFolders(),
      savedSearches: mayReferenceSavedSearch(query) ? context.savedSearches() : undefined };
    const controller = new AbortController();
    const { signal } = controller;
    const limit = blocks || tab ? resultLimit : 12;
    const refresh = (limit: number) => client.run(documents, { ...options, limit }, signal);
    pending = true;
    const timer = setTimeout(async () => {
      try {
        const next = await refresh(limit);
        if (!signal.aborted) {
          showPage(next);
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

  async function showMore() {
    const current = page;
    const session = pagination;
    if (!current || !session || pending || session.signal.aborted) return;
    const offset = displayed;
    const limit = offset + pageSize;
    pending = true;
    try {
      const more = current.ranking === undefined ? undefined
        : await session.client.nextPage(current.ranking, offset, pageSize, session.signal);
      let next: SearchPage;
      if (more) {
        const last = current.results.at(-1);
        const first = more[0];
        // A page boundary may fall inside one note's matches.
        const results = blocks && last && first?.path === last.path
          ? [...current.results.slice(0, -1), { ...first, matches: [...last.matches, ...first.matches] }, ...more.slice(1)]
          : [...current.results, ...more];
        next = { ...current, results };
      } else next = await session.refresh(limit);
      if (!session.signal.aborted) { resultLimit = limit; showPage(next); error = ''; }
    } catch (cause) {
      if (!session.signal.aborted) error = cause instanceof Error ? cause.message : String(cause);
    } finally {
      if (!session.signal.aborted) { pending = false; await tick(); onresize?.(); }
    }
  }
</script>

<section class="note-query" class:search-tab={tab} aria-label={tab ? t('Search tab') : blocks ? t('Block query') : t('Embedded project search')}>
  {#if tab}
    <label class="tab-query">
      {blocks ? t('Block query') : t('Search query')}
      <textarea rows="2" maxlength="2000" spellcheck="false" aria-invalid={!!error} bind:this={input} bind:value={tab.query}></textarea>
    </label>
    <SearchCompletions {input} bind:value={tab.query} savedSearches={context.savedSearches()} notes={context.notes()} />
    {#if !blocks}<label><input type="checkbox" bind:checked={tab.matchCase} /> {t('Match case')}</label>{/if}
  {/if}
  <div class="query-header">
    {#if blocks}
      {#if !tab}<strong title={query}>{t('Block query')}</strong>{/if}
      {#if page && !error}<span class="muted">{totalBlocks === 1 ? t('1 block') : t('{count} blocks', { count: totalBlocks })}</span>{/if}
    {:else}
      {#if !tab}<button class="secondary" onclick={() => context.showSearch(query)} title={query}>{t('Open in Search')}</button>{/if}
      {#if page && !error}<span class="muted">{page.paths.length === 1 ? t('1 file') : t('{count} files', { count: page.paths.length })}</span>{/if}
    {/if}
    {#if !tab && query}
      <button class="secondary" onclick={() => context.openTab(query, blocks, origin ?? '')}>{t('Open in Search Tab')}</button>
    {/if}
  </div>
  {#if !query}
    <p class="muted" role="status">{tab ? t('Enter a search expression.') : t('Enter a search expression in the query block.')}</p>
  {:else if error}
    <p class="muted" role="status">{error}</p>
  {:else if !page || (tab && pending)}
    <p class="muted" role="status">{t('Searching…')}</p>
  {/if}
  {#if tab && page && (error || !query)}
    <p class="muted" role="status">{t('Showing the last successful results.')}</p>
  {/if}
  {#if page && (tab || (query && !error))}
    {#if blocks}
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
      {:else}
        <p class="muted" role="status">{t('No matching blocks.')}</p>
      {/if}
    {:else if page.results.length}
      <ul aria-label={tab ? t('Search tab results') : undefined}>
        {#each page.results as { path, matches } (path)}
          {@const match = matches[0]}
          <li>
            <button class="query-result" title={path} onclick={() => context.open(path, match)}>
              <strong>{fileName(path)}</strong>
              {#if tab && path !== fileName(path)}<small>{path}</small>{/if}
              {#if match}<small>{#if match.location}<strong>{searchMatchLabel(match, t)}</strong> {/if}{match.before}<mark>{match.text}</mark>{match.after}</small>{/if}
            </button>
          </li>
        {/each}
      </ul>
    {:else if tab}
      <p class="muted" role="status">{t('No matching files.')}</p>
    {/if}
    {#if (blocks || tab) && displayed < total}
      <button class="secondary" disabled={pending || !!error || !query} onclick={showMore}>{t('Show more')}</button>
    {/if}
  {/if}
</section>

<style>
  .note-query { border: 1px solid var(--line); border-radius: var(--lode-control-radius); padding: .5em; margin-block: .6em; font-size: .88em; }
  .search-tab { flex: 1; min-height: 0; overflow: auto; margin: 0; border: 0; padding: 1em; }
  .tab-query { display: grid; gap: .35em; margin-bottom: .5em; }
  .tab-query textarea { width: 100%; resize: vertical; }
  .query-header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .note-query ul { list-style: none; padding: 0; margin: .3em 0 0; }
  .note-query li { margin: 0; }
  .query-result { display: grid; text-align: start; width: 100%; gap: 2px; padding: 4px; overflow-wrap: anywhere; }
  .query-result:hover { background: var(--highlight); }
  .query-result small { color: var(--muted); }
  .block-excerpt { white-space: pre-wrap; }
  mark { background: var(--highlight-mark, #e9b84e70); color: var(--text); }
</style>
