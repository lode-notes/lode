<script lang="ts">
  import { onDestroy } from 'svelte';
  import { t } from '../lib/i18n.svelte';
  import type { AskSearchAnswer } from '../lib/plugin-ai';
  import type { SearchMatch, VaultSearchResult } from '../lib/vault-search';
  import { message } from '../lib/workspace.svelte';

  let { query, results, ask, disabled, onopen }: {
    query: string;
    results: readonly VaultSearchResult[];
    ask: AskSearchAnswer;
    disabled: boolean;
    onopen: (path: string, match: SearchMatch) => void;
  } = $props();

  const sources = $derived(results.flatMap(({ path, matches }) => {
    const match = matches[0];
    const excerpt = match && `${match.before}${match.text}${match.after}`.trim();
    return excerpt ? [{ path, match, excerpt: excerpt.slice(0, 1800) }] : [];
  }).slice(0, 5));

  let request = $state.raw<AbortController>();
  let answer = $state.raw<{ text: string; source?: (typeof sources)[number] }[]>();
  let error = $state('');

  function cancel() {
    request?.abort();
    request = undefined;
  }
  onDestroy(cancel);

  async function generate() {
    if (request || !sources.length || disabled) return;
    const controller = new AbortController();
    request = controller;
    const submitted = sources;
    error = '';
    answer = undefined;
    try {
      const text = (await ask(query, submitted.map(({ excerpt }) => excerpt), controller.signal)).trim();
      if (controller.signal.aborted) return;
      const parts = text.split(/(\[\d+\])/u).map((text, index) => ({
        text, source: index % 2 ? submitted[Number(text.slice(1, -1)) - 1] : undefined,
      }));
      if (text.length > 1200 || !parts.some(({ source }) => source)
          || parts.some(({ source }, index) => index % 2 && !source)
          || !parts.some(({ text }, index) => index % 2 === 0 && /\p{L}|\p{N}/u.test(text))) {
        error = t('The matching excerpts did not yield a short answer with citations.');
      } else {
        answer = parts;
      }
    } catch (problem) {
      if (!controller.signal.aborted) error = t('Search answer unavailable: {error}', { error: message(problem) });
    } finally {
      if (request === controller) request = undefined;
    }
  }
</script>

{#if sources.length}
  <section aria-label={t('AI search answer')}>
    {#if request}
      <button class="secondary" onclick={cancel}>{t('Cancel')}</button>
    {:else}
      <button class="secondary" {disabled} onclick={generate}>{t('Answer with AI')}</button>
    {/if}
    <p class="muted">{t('Sends the search and up to five matching excerpts to your configured AI model.')}</p>
    <div role="status">
      {#if request}<p>{t('Generating search answer…')}</p>{/if}
      {#if error}<p>{error}</p>{/if}
      {#if answer}
        <p class="answer">{#each answer as { text, source }}{#if source}<button
          class="citation" {disabled} title={source.path}
          aria-label={t('Open source {number}: {path}', { number: text, path: source.path })}
          onclick={() => onopen(source.path, source.match)}>{text}</button>{:else}{text}{/if}{/each}</p>
      {/if}
    </div>
  </section>
{/if}

<style>
  section { margin: 6px 3px; padding: 8px; border: 1px solid var(--line); border-radius: var(--lode-control-radius); font-size: .78rem; }
  p { margin: 5px 0 0; overflow-wrap: anywhere; }
  .answer { white-space: pre-wrap; }
  .citation { color: var(--accent); text-decoration: underline; padding-inline: 2px; }
</style>
