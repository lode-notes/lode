<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { ComponentProps } from 'svelte';
  import Preview from './Preview.svelte';
  import { t } from '../lib/i18n.svelte';
  import { noteTitle } from '../lib/paths';

  type Entry = { path: string; source?: string };
  let { paths, newest, read, preview, onopen, onnavigate }: {
    paths: readonly string[] | ((signal: AbortSignal) => Promise<readonly string[]>);
    newest: boolean;
    read: (path: string) => string | undefined | Promise<string | undefined>;
    preview: Omit<ComponentProps<typeof Preview>, 'path' | 'onnavigate'>;
    onopen: (path: string) => void;
    onnavigate: ComponentProps<typeof Preview>['onnavigate'];
  } = $props();

  const batchSize = 6;
  let list: HTMLDivElement;
  let edge = $state<HTMLButtonElement>();
  let notes: readonly string[] = [];
  let entries = $state.raw<Entry[]>([]);
  let remaining = $state(0);
  let loading = $state(true);
  let failed = $state(false);
  const request = new AbortController();

  onMount(() => {
    void start();
    return () => request.abort();
  });

  async function start() {
    try {
      notes = typeof paths === 'function' ? await paths(request.signal) : paths;
      if (request.signal.aborted) return;
      remaining = notes.length;
      if (remaining) await load();
    } catch {
      if (!request.signal.aborted) failed = true;
    } finally {
      if (!request.signal.aborted) loading = false;
    }
  }

  async function load() {
    loading = true;
    const first = !entries.length;
    const end = newest ? remaining : entries.length + batchSize;
    const start = newest ? Math.max(0, end - batchSize) : entries.length;
    const batch = await Promise.all(notes.slice(start, end).map(async (path): Promise<Entry> => {
      try { return { path, source: await read(path) }; }
      catch { return { path }; }
    }));
    if (request.signal.aborted) return;
    const anchor = newest ? list.querySelector('section') : null;
    const top = anchor?.getBoundingClientRect().top ?? 0;
    entries = newest ? [...batch, ...entries] : [...entries, ...batch];
    remaining -= batch.length;
    await tick();
    if (request.signal.aborted) return;
    if (anchor) list.scrollTop += anchor.getBoundingClientRect().top - top;
    else if (first && newest) list.lastElementChild?.scrollIntoView({ block: 'start' });
    loading = false;
  }

  $effect(() => {
    if (loading || !edge) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !loading && remaining && !request.signal.aborted) void load();
    }, { root: list, rootMargin: '80px 0px' });
    observer.observe(edge);
    return () => observer.disconnect();
  });
</script>

{#snippet loadButton()}
  {#if remaining}
    <button class="secondary load-more" type="button" bind:this={edge} aria-disabled={loading}
      onclick={() => { if (!loading) void load(); }}>
      {newest ? t('Load older notes') : t('Load more notes')}
    </button>
  {/if}
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_tabindex (Focus allows keyboard scrolling.) -->
<div class="note-feed" role="region" aria-label={t('Note feed')} aria-busy={loading} tabindex="0" bind:this={list}>
  {#if newest}{@render loadButton()}{/if}
  {#each entries as { path, source } (path)}
    <section aria-label={noteTitle(path)}>
      <h3><button class="secondary" type="button" title={path} onclick={() => onopen(path)}>{noteTitle(path)}</button></h3>
      {#if source !== undefined}
        <Preview {...preview} {path} {source} onnavigate={(link) => onnavigate({ ...link, from: link.from ?? path })} />
      {:else}
        <p class="muted">{t('Could not read this note.')}</p>
      {/if}
    </section>
  {/each}
  {#if !newest}{@render loadButton()}{/if}
  {#if !entries.length}
    <p class="muted" role="status">
      {loading ? t('Loading notes…') : failed ? t('Could not load the note feed.') : t('No notes in this feed.')}
    </p>
  {/if}
</div>

<style>
  .note-feed { height: 70dvh; overflow: auto; overscroll-behavior: contain; padding-inline: 12px; }
  .note-feed :global(.reading-pane) { overflow: visible; }
  .note-feed :global(.reading-content) { padding-block: 12px 24px; }
  section { border-block-end: 1px solid var(--line); padding-block-start: 12px; }
  h3, p, .load-more { margin: 10px; }
  h3 button { max-width: 100%; overflow-wrap: anywhere; text-align: start; }
</style>
