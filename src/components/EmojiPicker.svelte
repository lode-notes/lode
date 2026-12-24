<script lang="ts">
  import { onMount, tick } from 'svelte';
  import type { Emoji } from '../lib/emojis';
  import { t } from '../lib/i18n.svelte';

  let { oninsert }: { oninsert: (glyph: string) => boolean } = $props();

  const recentKey = 'lode.recent-emojis.v1';
  const popular = '😀 😂 ❤️ 👍 🎉 🔥 ✅ ✨ 😊 🙌 🤔 🚀 👀 💡 💯 🎯 ⭐ 👋 🙏 👏'.split(' ');

  function readRecents(): string[] {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(recentKey) ?? '[]');
      if (Array.isArray(stored)) return stored.slice(0, 8).filter((glyph) => typeof glyph === 'string');
    } catch { /* The picker works without stored recents. */ }
    return [];
  }

  let recent = readRecents();
  let catalog = $state.raw<typeof import('../lib/emojis')>();
  let failed = $state(false);
  let query = $state('');
  let index = $state(0);
  let list: HTMLDivElement;

  onMount(() => {
    void import('../lib/emojis').then((data) => { catalog = data; }, () => { failed = true; });
  });

  const results = $derived.by((): Emoji[] => {
    const data = catalog;
    if (!data) return [];
    if (query.trim()) return data.searchEmojis(query);
    return [...new Set([...recent, ...popular])].flatMap((glyph) => data.emojiForGlyph(glyph) ?? []);
  });

  function choose(glyph: string) {
    if (!oninsert(glyph)) return;
    recent = [glyph, ...recent.filter((item) => item !== glyph)].slice(0, 8);
    try { localStorage.setItem(recentKey, JSON.stringify(recent)); }
    catch { /* Insertion works without stored recents. */ }
  }

  function resetSelection() {
    index = 0;
    list.scrollTop = 0;
  }

  function keys(event: KeyboardEvent) {
    if (event.isComposing || !results.length) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      choose(results[index].glyph);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      index = (index + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      void tick().then(() => document.getElementById(`emoji-result-${index}`)?.scrollIntoView({ block: 'nearest' }));
    }
  }
</script>

<div class="modal-form">
  <input data-emoji-picker-focus bind:value={query} oninput={resetSelection} onkeydown={keys}
    role="combobox" aria-label={t('Search emojis')} placeholder={t('Search emojis')} aria-autocomplete="list"
    aria-controls="emoji-results" aria-expanded={!!results.length}
    aria-activedescendant={results.length ? `emoji-result-${index}` : undefined} autocomplete="off" spellcheck="false" />
  <div id="emoji-results" role="listbox" aria-label={t('Emojis')} class="emoji-results" bind:this={list} hidden={!results.length}>
    {#each results as { glyph, title }, position (glyph)}
      <button type="button" role="option" tabindex="-1" aria-selected={position === index} id={`emoji-result-${position}`}
        onclick={() => choose(glyph)}>
        <span class="glyph" aria-hidden="true">{glyph}</span><span>{title}</span>
      </button>
    {/each}
  </div>
  {#if failed}<p role="alert">{t('Could not open the emoji catalog.')}</p>
  {:else if !catalog}<p role="status">{t('Loading emojis…')}</p>
  {:else if !results.length}<p role="status">{t('No matching emojis.')}</p>{/if}
</div>

<style>
  .emoji-results { max-height: min(50vh, 340px); overflow-y: auto; }
  .emoji-results button { display: flex; gap: 10px; align-items: center; width: 100%; text-align: left; padding: 5px 8px; }
  .emoji-results button[aria-selected='true'], .emoji-results button:hover { background: var(--highlight); }
  .glyph { flex: none; min-width: 1.5em; text-align: center; font: 1.25rem/1.3 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji', sans-serif; }
</style>
