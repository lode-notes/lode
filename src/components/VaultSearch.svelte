<script lang="ts">
  import { tick } from 'svelte';
  import Bookmark from '@lucide/svelte/icons/bookmark';
  import Check from '@lucide/svelte/icons/check';
  import Copy from '@lucide/svelte/icons/copy';
  import { bookmarkId } from '../lib/bookmarks';
  import type { BookmarkTarget } from '../lib/bookmarks';
  import { message } from '../lib/workspace.svelte';
  import type { Workspace } from '../lib/workspace.svelte';
  import type { SearchMatch } from '../lib/vault-search';
  import { searchMatchLabel, searchResultLinks } from '../lib/vault-search';
  import { explainSearch, parseSearch } from '../lib/search-query';
  import { dateSearchSort } from '../lib/search-client';
  import type { SearchPage, SearchSort, VaultSearchClient } from '../lib/search-client';
  import { fileName, parentPath } from '../lib/paths';
  import DocsLink from './DocsLink.svelte';
  import { mobileApp } from '../lib/mobile';
  import { t } from '../lib/i18n.svelte';

  let { model, client, vaultKey, hiddenFolders, bookmarkIds, query = $bindable(), matchCase = $bindable(), onopen, oncontextmenu, onbookmark, oncopy, onrefresh, onocrsetup }: {
    model: Workspace;
    client: VaultSearchClient;
    vaultKey: string | null;
    hiddenFolders: readonly string[];
    bookmarkIds: ReadonlySet<string>;
    query: string;
    matchCase: boolean;
    onopen: (path: string, match?: SearchMatch) => void;
    oncontextmenu: (event: MouseEvent, path: string, openResult: () => void, match?: SearchMatch) => void;
    onbookmark: (target: BookmarkTarget) => void;
    oncopy: (text: string) => void;
    onrefresh: () => void;
    onocrsetup: () => void;
  } = $props();

  const historyPrefix = 'lode.vault-search.v1.';
  const pageSize = 40;
  const empty: SearchPage = { paths: [], results: [] };
  let input: HTMLInputElement;
  let resultsNode = $state<HTMLUListElement>();
  let history = $state.raw<string[]>([]);
  let page = $state.raw(empty);
  let sort = $state<SearchSort>('relevance');
  let limit = pageSize;
  let pagination: { signal: AbortSignal; next: (current: SearchPage) => Promise<SearchPage> } | undefined;
  let pending = $state(false);
  let workerError = $state('');
  let collapsed = $state(false);
  let includeHidden = $state(false);
  let expanded = $state.raw(new Set<string>());
  let embeddingModel = $state('nomic-embed-text');
  let meaningRequest = $state.raw<{ query: string; model: string }>();
  let meaningProgress = $state.raw<{ completed: number; total: number }>();
  const meaningSearch = $derived(meaningRequest?.query === query.trim() ? meaningRequest : undefined);
  let displayedQuery = '';
  const search = $derived.by(() => {
    if (meaningSearch) return { explanation: '', error: '' };
    try {
      const parsed = parseSearch(query.trim());
      return { explanation: parsed ? explainSearch(parsed) : '', error: '' };
    } catch (error) { return { explanation: '', error: message(error) }; }
  });
  const target = $derived({ kind: 'search', mode: 'vault', query: query.trim(), matchCase } satisfies BookmarkTarget);
  const bookmarked = $derived(bookmarkIds.has(bookmarkId(target)));
  const historyKey = $derived(historyPrefix + JSON.stringify(vaultKey));
  const loadingIndex = $derived(model.indexing || model.searchAttachmentsPending);

  export function focusQuery(edit?: [number, number]) {
    if (edit) meaningRequest = undefined;
    input?.focus();
    if (edit) input?.setSelectionRange(...edit);
  }

  $effect(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(historyKey) ?? '[]');
      history = Array.isArray(saved) ? saved.filter((item): item is string => typeof item === 'string').slice(0, 12) : [];
    } catch { history = []; }
  });

  $effect(() => {
    if (meaningRequest && meaningRequest.query !== query.trim()) meaningRequest = undefined;
  });

  $effect(() => {
    const text = query.trim();
    const project = vaultKey;
    const meaning = meaningSearch;
    const excludedFolders = includeHidden ? [] : hiddenFolders;
    const displayKey = JSON.stringify([project, text, matchCase, sort, excludedFolders, meaning?.model]);
    if (displayedQuery !== displayKey) {
      displayedQuery = displayKey;
      limit = pageSize;
      expanded = new Set();
      page = empty;
    }
    pagination = undefined;
    meaningProgress = undefined;
    workerError = '';
    if (!text || search.error) { pending = false; return; }
    if (meaning && loadingIndex) { pending = true; return; }
    const options = { query: text, matchCase, sort, limit, offset: 0, excludedFolders };
    const documents = model.searchCorpus;
    const controller = new AbortController();
    const { signal } = controller;
    pending = true;
    const timer = setTimeout(async () => {
      try {
        if (meaning) {
          const ranked = await client.runSemantic(documents, meaning.model, text, excludedFolders, signal,
            (completed, total) => { meaningProgress = { completed, total }; });
          if (signal.aborted) return;
          page = { ...ranked, results: ranked.results.slice(0, options.limit) };
          pagination = { signal, next: async (current) => ({ ...ranked, results: ranked.results.slice(0, current.results.length + pageSize) }) };
        } else {
          const field = options.sort.startsWith('modified-') ? 'modifiedAt' : 'createdAt';
          const dates = dateSearchSort(options.sort)
            ? (await model.searchDatedCorpus(documents, signal)).flatMap((document) => {
              const date = document[field];
              return date === undefined ? [] : [[document.path, date] as const];
            })
            : undefined;
          const request = { ...options, dates };
          const first = await client.run(documents, request, signal);
          if (signal.aborted) return;
          page = first;
          pagination = { signal, next: async (current) => {
            const offset = current.results.length;
            if (current.ranking !== undefined) {
              const results = await client.nextPage(current.ranking, offset, pageSize, signal);
              if (results) return { ...current, results: [...current.results, ...results] };
            }
            return client.run(documents, { ...request, limit: offset + pageSize }, signal);
          } };
        }
      } catch (error) {
        if (!controller.signal.aborted) workerError = message(error);
      } finally {
        if (!controller.signal.aborted) pending = false;
      }
    }, 140);
    return () => { clearTimeout(timer); controller.abort(); };
  });

  async function showMoreFiles() {
    const session = pagination;
    if (!session || pending || session.signal.aborted) return;
    const current = page;
    pending = true;
    try {
      const next = await session.next(current);
      if (session.signal.aborted) return;
      limit = current.results.length + pageSize;
      page = next;
    } catch (error) {
      if (!session.signal.aborted) workerError = message(error);
    } finally {
      if (!session.signal.aborted) pending = false;
    }
  }

  function remember() {
    const text = query.trim();
    if (!text || meaningSearch || search.error || workerError) return;
    history = [text, ...history.filter((item) => item !== text)].slice(0, 12);
    try { localStorage.setItem(historyKey, JSON.stringify(history)); }
    catch { /* Recent searches remain available for this session. */ }
  }

  function searchByMeaning() {
    const text = query.trim();
    const model = embeddingModel.trim();
    if (!text || !model) return;
    meaningRequest = { query: text, model };
  }

  function open(path: string, match?: SearchMatch) {
    remember();
    onopen(path, match);
  }

  function resultContextMenu(event: MouseEvent, path: string, match?: SearchMatch) {
    oncontextmenu(event, path, () => open(path, match), match);
  }

  function inputKeys(event: KeyboardEvent) {
    if (event.isComposing) return;
    if (event.key === 'ArrowDown') {
      const first = resultsNode?.querySelector<HTMLButtonElement>('button');
      if (!first) return;
      event.preventDefault();
      first.focus();
    } else if (event.key === 'Enter') {
      event.preventDefault();
      remember();
      const result = !pending && !search.error && !workerError && page.results[0];
      if (result) onopen(result.path, result.matches[0]);
    } else if (event.key === 'Escape' && query) {
      event.preventDefault();
      event.stopPropagation();
      query = '';
    }
  }

  function resultKeys(event: KeyboardEvent) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = Array.from(resultsNode?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? []);
    const position = buttons.indexOf(event.currentTarget as HTMLButtonElement);
    if (position < 0) return;
    event.preventDefault();
    const next = buttons[position + (event.key === 'ArrowDown' ? 1 : -1)];
    if (!next && event.key === 'ArrowUp') input.focus();
    else next?.focus();
  }

  async function addFilter(prefix: string) {
    if (!prefix) return;
    const position = input.selectionStart ?? query.length;
    const before = query.slice(0, position);
    const chosen = query.slice(position, input.selectionEnd ?? position);
    const after = query.slice(position + chosen.length);
    const leading = before && !/\s$/u.test(before) ? before + ' ' : before;
    const field = chosen ? prefix.replace('""', JSON.stringify(chosen)) : prefix;
    query = leading + field + (after && !/^\s/u.test(after) ? ' ' : '') + after;
    await tick();
    input.focus();
    const caret = leading.length + (chosen ? field.length : field.indexOf('"') + 1);
    input.setSelectionRange(caret, caret);
  }

  function toggleMatches(path: string) {
    const next = new Set(expanded);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    expanded = next;
  }

  function copyResults() {
    remember();
    oncopy(searchResultLinks(page.paths, model.resolver));
  }
</script>

<div class="vault-search">
  <div class="search-input">
    <input id="vault-search-query" type="text" inputmode="search" placeholder={t('Search project')} aria-label={t('Search project')}
      maxlength="2000" spellcheck="false" autocomplete="off" bind:this={input} bind:value={query}
      aria-invalid={Boolean(search.error)} aria-describedby={search.error ? 'vault-search-error' : undefined} onkeydown={inputKeys} />
    <button class="icon-button small" type="button" aria-label={t('Match case')} title={t('Match case')} aria-pressed={matchCase}
      disabled={Boolean(meaningSearch)} onclick={() => matchCase = !matchCase}>{t("Aa")}</button>
    <button class="icon-button small" type="button" aria-label={bookmarked ? t('Remove search bookmark') : t('Bookmark search')}
      title={bookmarked ? t('Remove search bookmark') : t('Bookmark search')} aria-pressed={bookmarked}
      disabled={!target.query || Boolean(meaningSearch) || Boolean(search.error)} onclick={() => { remember(); onbookmark(target); }}>
      {#if bookmarked}<Check size={15} />{:else}<Bookmark size={15} />{/if}
    </button>
  </div>
  <div class="search-options">
    <select aria-label={t('Insert search filter')} value="" disabled={Boolean(meaningSearch)} onchange={(event) => {
      void addFilter(event.currentTarget.value);
      event.currentTarget.value = '';
    }}>
      <option value="">{t('Add filter')}</option>
      <option value={'path:""'}>{t('Folder or path')}</option>
      <option value={'folder:""'}>{t('Exact folder')}</option>
      <option value={'file:""'}>{t('File name')}</option>
      <option value={'tag:""'}>{t('Tag')}</option>
      <option value={'linksfrom:""'}>{t('Linked from note')}</option>
      <option value={'heading:""'}>{t('Heading')}</option>
      <option value={'[property:""]'}>{t('Property')}</option>
      <option value={'task-todo:""'}>{t('Open task')}</option>
      <option value={'ext:""'}>{t('File type')}</option>
    </select>
    <select aria-label={t('Sort search results')} bind:value={sort} disabled={Boolean(meaningSearch)}>
      <option value="relevance">{t('Relevance')}</option>
      <option value="name">{t('Name A–Z')}</option>
      <option value="name-desc">{t('Name Z–A')}</option>
      <option value="path">{t('Path')}</option>
      <option value="matches">{t('Most matches')}</option>
      {#if vaultKey}
        <option value="modified-new">{t('Updated newest')}</option>
        <option value="modified-old">{t('Updated oldest')}</option>
        <option value="created-new">{t('Created newest')}</option>
        <option value="created-old">{t('Created oldest')}</option>
      {/if}
    </select>
  </div>
  <details class="search-help">
    <summary>{t('Search syntax and options')}</summary>
    <ul>
      <li><code>"exact phrase"</code>, <code>one OR two</code>, <code>-(draft OR old)</code></li>
      <li><code>path:Projects/ tag:#work</code>, <code>section:(due review)</code></li>
      <li><code>linksto:"Projects/Roadmap.md"</code> {t('finds notes that link to that file.')}</li>
      <li><code>linksfrom:"Projects/Roadmap.md"</code> {t('finds files that note links to directly.')}</li>
      <li><code>folder:Projects</code> {t('finds files directly in Projects. Use')} <code>folder:.</code> {t('for the project root.')}</li>
      <li><code>line:(/2026-\d+/)</code>, <code>task-todo:call</code>, <code>task-done:review</code></li>
      <li><code>[status:Active OR Draft]</code>, <code>[due:&gt;=2026-01-01]</code></li>
      <li><code>match-case:NASA</code>, <code>ignore-case:nasa</code></li>
    </ul>
    <p>{t('See')} <DocsLink path="/notes/search/#search-syntax-by-example">{t('more search examples')}</DocsLink>.</p>
    {#if search.explanation}<p class="explanation"><strong>{t('Interpreted as')}</strong> {search.explanation}</p>{/if}
    <label><input type="checkbox" bind:checked={collapsed} /> {t('Hide match excerpts')}</label>
    <label><input type="checkbox" bind:checked={includeHidden} /> {t('Search hidden folders')}</label>
    {#if vaultKey}<button class="secondary" disabled={model.busy} onclick={onrefresh}>{t('Refresh search index')}</button>{/if}
  </details>
   {#if vaultKey && !mobileApp}
     <details class="search-help">
       <summary>{t('Local semantic search')}</summary>
      <label class="embedding-model">{t('Ollama model')} <input bind:value={embeddingModel} maxlength="120" spellcheck="false" /></label>
      <div class="semantic-actions">
        <button class="secondary" disabled={!query.trim() || !embeddingModel.trim() || Boolean(meaningSearch && pending)}
          onclick={searchByMeaning}>{t('Search by meaning')}</button>
        {#if meaningSearch}<button class="secondary" onclick={() => meaningRequest = undefined}>{t('Return to keywords')}</button>{/if}
      </div>
    </details>
  {/if}

  {#if search.error}
    <p id="vault-search-error" role="status" class="summary">{search.error}</p>
  {:else if workerError}
    <p role="status" class="summary">{workerError}</p>
  {:else if query.trim()}
    <div class="search-summary">
      <p class="muted summary" role="status">
        {#if pending && meaningProgress}{t('Embedding {completed} of {total} passages…', meaningProgress)}
        {:else if pending && !page.paths.length}{meaningSearch ? t('Searching by meaning…') : t('Searching…')}
        {:else}{t('{count} {unit}', { count: page.paths.length, unit: page.paths.length === 1 ? t('file') : t('files') })}{#if meaningSearch} {t('by similarity')}{/if}{/if}
        {#if loadingIndex} · {t('Indexing…')}{/if}
      </p>
      {#if page.paths.length}
        <button class="icon-button small" aria-label={t('Copy matching file links')} title={t('Copy matching file links')}
          disabled={pending} onclick={copyResults}><Copy size={15} /></button>
      {/if}
    </div>
    {#if model.searchIndexMisses}<p class="muted summary">{t('Index skipped {count} {unit}.', { count: model.searchIndexMisses, unit: model.searchIndexMisses === 1 ? t('path') : t('paths') })}</p>{/if}
    {#if model.searchAttachmentsNeedOcr}
      <p class="muted summary">{t('Scanned pages and screenshots need OCR.')}</p>
      <button class="secondary search-ocr" onclick={onocrsetup}>{t('Set up OCR')}</button>
    {/if}
    <ul class="results" aria-label={t('Search results')} bind:this={resultsNode}>
      {#each page.results as { path, matches, moreMatches } (path)}
        {@const fileMatch = matches[0]?.location ? matches[0] : undefined}
        <li>
          <button class="file" onclick={() => open(path, fileMatch)} onkeydown={resultKeys} disabled={model.busy} title={path}
            oncontextmenu={(event) => resultContextMenu(event, path, fileMatch)}>
            <strong>{fileName(path)}</strong>
            {#if parentPath(path)}<small class="muted">{parentPath(path)}</small>{/if}
          </button>
          {#if !collapsed}
            {#each matches.slice(0, expanded.has(path) ? matches.length : 4) as match (match.from + ':' + match.to)}
              <button class="hit" onclick={() => open(path, match)} onkeydown={resultKeys} disabled={model.busy}
                oncontextmenu={(event) => resultContextMenu(event, path, match)}>
                <small class="muted">{searchMatchLabel(match)}</small><span>{match.before}<mark>{match.text}</mark>{match.after}</span>
              </button>
            {/each}
            {#if matches.length > 4}
              <button class="more" onclick={() => toggleMatches(path)} onkeydown={resultKeys}>
                {expanded.has(path) ? t('Show fewer matches') : moreMatches ? t('Show first {count} matches', { count: matches.length }) : t('Show {count} more', { count: matches.length - 4 })}
              </button>
            {/if}
          {/if}
        </li>
      {/each}
    </ul>
    {#if page.results.length < page.paths.length}
      <button class="secondary show-more" disabled={pending} onclick={showMoreFiles}>{t('Show more files')}</button>
    {/if}
  {:else if history.length}
    <p class="muted summary">{t('Recent searches')}</p>
    <ul class="results" aria-label={t('Recent project searches')} bind:this={resultsNode}>
      {#each history as text (text)}
        <li><button class="file" onkeydown={resultKeys} onclick={() => { query = text; input.focus(); }}>{text}</button></li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .vault-search { padding: 6px; }
  .search-input, .search-options, .search-summary { display: flex; align-items: center; gap: 4px; }
  .search-input > input { flex: 1; min-width: 0; width: 100%; }
  .search-input > button[aria-pressed='true'] { color: var(--accent); background: var(--highlight); }
  .search-options { margin-top: 5px; }
  select { width: 50%; min-width: 0; font-size: .75rem; }
  .search-summary { justify-content: space-between; }
  .summary { font-size: .78rem; margin: 8px 4px; }
  .search-help { font-size: .75rem; color: var(--muted); margin: 7px 4px; }
  .search-help summary { cursor: pointer; }
  .search-help ul { padding-inline-start: 16px; overflow-wrap: anywhere; }
  .search-help label { display: flex; gap: 5px; align-items: center; }
  .embedding-model, .semantic-actions { margin-top: 5px; }
  .embedding-model input { flex: 1; min-width: 0; }
  .semantic-actions { display: flex; flex-wrap: wrap; gap: 4px; }
  .explanation { overflow-wrap: anywhere; }
  .results { list-style: none; padding: 0; margin: 0; }
  .results li + li { border-top: 1px solid var(--line); margin-top: 4px; padding-top: 4px; }
  .results button { width: 100%; text-align: start; border-radius: var(--lode-control-radius); padding: 4px; overflow-wrap: anywhere; }
  .results button:hover { background: var(--highlight); }
  .file { display: grid; gap: 2px; font-size: .83rem; }
  .hit { display: grid; grid-template-columns: minmax(2ch, auto) minmax(0, 1fr); gap: 6px; font-size: .78rem; }
  .hit span { white-space: pre-wrap; }
  .more { color: var(--muted); font-size: .74rem; }
  .show-more { margin: 5px 3px; font-size: .78rem; }
  .search-ocr { margin: 0 4px 5px; font-size: .75rem; }
  mark { background: var(--highlight-mark, #e9b84e70); color: var(--text); }
</style>
