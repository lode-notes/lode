<script lang="ts">import { t } from '../../lib/i18n.svelte';

  import { onMount } from 'svelte';
  import type { LookupQuery } from '../word-lookup';
  import { findSenses, type DictionaryInfo } from './dictionary';
  import type { DictionaryLibrary } from './library.svelte';

  let { library, query, onquery, showSearch = true }: {
    library: DictionaryLibrary;
    query: LookupQuery;
    onquery: (query: LookupQuery) => void;
    showSearch?: boolean;
  } = $props();

  const modes = $derived([{ id: 'dictionary', title: t('Dictionary') }, { id: 'thesaurus', title: t('Thesaurus') }] as const);
  const parts = $derived<Record<string, string>>({ n: t('Noun'), v: t('Verb'), a: t('Adjective'), s: t('Adjective'), r: t('Adverb'), p: t('Phrase') });
  let term = $state('');
  let ready = $state(false);
  const results = $derived(query.word && ready ? lookup(query.word, library.selected) : undefined);

  $effect(() => { term = query.word; });

  onMount(() => {
    void library.initialize().catch(() => undefined).finally(() => { ready = true; });
  });

  async function lookup(word: string, dictionary: DictionaryInfo) {
    return findSenses(await library.load(dictionary), word, dictionary.language);
  }

  function submit(event: SubmitEvent) {
    event.preventDefault();
    const word = term.trim();
    if (word) onquery({ ...query, word });
  }
</script>

<div class="lookup">
  {#if showSearch}
    <form onsubmit={submit}>
      <input id="word-lookup-term" type="search" aria-label={t("Word or phrase")} placeholder={t("Word or phrase")}
        maxlength="120" bind:value={term} autocomplete="off" spellcheck="false" />
      <button type="submit" class="secondary" disabled={!term.trim()}>{t("Look up")}</button>
    </form>
  {/if}
  <div class="lookup-options">
    <div class="section-tabs" role="group" aria-label={t("Lookup type")}>
      {#each modes as { id, title } (id)}
        <button type="button" aria-pressed={query.mode === id} onclick={() => onquery({ ...query, mode: id })}>{title}</button>
      {/each}
    </div>
    {#if library.packs.length > 1}
      <select aria-label={t("Lookup dictionary")} value={library.selected.id}
        onchange={(event) => library.select(event.currentTarget.value)}>
        {#each library.packs as pack (pack.id)}
          <option value={pack.id}>{pack.label}</option>
        {/each}
      </select>
    {/if}
  </div>
  {#if query.word && !ready}
    <p class="status" role="status">{t("Looking up")} {query.word}…</p>
  {:else if query.word}
    {#await results}
      <p class="status" role="status">{t("Looking up")} {query.word}…</p>
    {:then senses}
      {#if !senses?.length}
        <p class="status" role="status">{t("No entry for “")}{query.word}{t("” in")} {library.selected.label}.</p>
      {:else}
        {@const showDictionary = query.mode === 'dictionary'}
        {@const entries = senses.filter((sense) => showDictionary ? sense.definition : sense.synonyms.length)}
        {#if entries.length}
          <ol class="lookup-senses" aria-label={showDictionary ? t('Definitions') : t('Synonyms by meaning')}>
            {#each entries as { part, definition, synonyms }}
              <li>
                {#if parts[part]}<span class="part">{parts[part]}</span>{/if}
                {#if definition}<p>{definition}</p>{/if}
                {#if !showDictionary}<p class="synonyms">{synonyms.join(' · ')}</p>{/if}
              </li>
            {/each}
          </ol>
        {:else}
          <p class="status" role="status">{showDictionary ? t('No definitions for “{word}”.', { word: query.word }) : t('No synonyms for “{word}”.', { word: query.word })}</p>
        {/if}
      {/if}
    {:catch error}
      <p class="status" role="alert">{error instanceof Error ? error.message : String(error)}</p>
    {/await}
  {/if}
</div>

<style>
  .lookup { display: grid; gap: 8px; padding: 10px; min-width: 0; overflow-wrap: anywhere; }
  form, .lookup-options { display: flex; align-items: center; gap: 6px; min-width: 0; }
  form input { flex: 1; min-width: 0; }
  .lookup-options { flex-wrap: wrap; }
  .lookup-options select { max-width: 100%; }
  .section-tabs button { padding: 4px 7px; }
  .section-tabs button[aria-pressed='true'] { color: var(--accent); background: var(--highlight); }
  .lookup-senses { margin: 0; padding-inline-start: 1.55rem; }
  .lookup-senses li { padding: 7px 4px 7px 0; }
  .lookup-senses li + li { border-top: 1px solid var(--line); }
  .lookup-senses li::marker, .part, .status { color: var(--muted); }
  .part { font-size: .83rem; }
  .lookup-senses p, .status { margin: 1px 0 0; }
  .synonyms { color: var(--accent); }
</style>
