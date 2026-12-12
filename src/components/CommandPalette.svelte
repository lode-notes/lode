<script lang="ts">
  import { tick } from 'svelte';
  import ArrowLeft from '@lucide/svelte/icons/corner-down-left';
  import BookmarkIcon from '@lucide/svelte/icons/bookmark';
  import Command from '@lucide/svelte/icons/command';
  import Search from '@lucide/svelte/icons/search';
  import X from '@lucide/svelte/icons/x';
  import { rankEntries } from '../lib/commands';
  import type { PaletteEntry, PaletteScope } from '../lib/commands';

  let { initialScope, initialQuery, commands, headings, bookmarks, notes, hasSearchBookmark, ontogglebookmark, onchoose, onclose }: {
    initialScope: PaletteScope;
    initialQuery: string;
    commands: PaletteEntry[];
    headings: PaletteEntry[];
    bookmarks: PaletteEntry[];
    notes: (query: string) => PaletteEntry[];
    hasSearchBookmark: (query: string) => boolean;
    ontogglebookmark: (query: string) => void;
    onchoose: (result: PaletteEntry) => void;
    onclose: () => void;
  } = $props();

  const scopes = [ ['all', 'All'], ['commands', 'Commands'], ['notes', 'Notes'], ['headings', 'Headings'], ['bookmarks', 'Bookmarks'] ] as const;
  const placeholders: Record<PaletteScope, string> = { all: 'Search commands, notes, and headings…', commands: 'Type a command…',
    notes: 'Search notes…', headings: 'Jump to a heading…', bookmarks: 'Search bookmarks…' };
  let mode = $state<PaletteScope>('all');
  let query = $state('');
  let index = $state(0);
  let input: HTMLInputElement;
  let list: HTMLDivElement;

  $effect(() => {
    mode = initialScope;
    query = initialQuery;
    index = 0;
  });

  const scope = $derived(query.startsWith('>') ? 'commands' : query.startsWith('#') ? 'headings' : mode);
  const term = $derived(query.replace(/^[>#]/, '').trim());
  const canBookmark = $derived(Boolean(term) && (scope === 'notes' || scope === 'all'));
  const searchBookmarked = $derived(canBookmark && hasSearchBookmark(term));
  const groups = $derived.by(() => {
    const matchingCommands = scope === 'all' || scope === 'commands' ? rankEntries(commands, term) : [];
    const matchingNotes = scope === 'all' || scope === 'notes' ? notes(term) : [];
    const matchingHeadings = scope === 'headings' || (scope === 'all' && term) ? rankEntries(headings, term) : [];
    const matchingBookmarks = scope === 'bookmarks' || (scope === 'all' && term) ? rankEntries(bookmarks, term) : [];
    const result = [
      { title: 'Commands', entries: matchingCommands.slice(0, scope === 'all' ? (term ? 8 : 5) : 40) },
      { title: 'Notes', entries: matchingNotes.slice(0, scope === 'all' ? (term ? 7 : 4) : 30) },
      { title: 'Headings', entries: matchingHeadings.slice(0, scope === 'all' ? 5 : 40) },
      { title: 'Bookmarks', entries: matchingBookmarks.slice(0, scope === 'all' ? 5 : 40) },
    ];
    if (scope === 'all' && term && !matchingCommands[0]?.title.toLocaleLowerCase().startsWith(term.toLocaleLowerCase())) {
      result.splice(0, 2, result[1], result[0]);
    }
    let offset = 0;
    return result.filter(({ entries }) => entries.length).map((group) => {
      const start = offset;
      offset += group.entries.length;
      return { ...group, start };
    });
  });
  const results = $derived(groups.flatMap(({ entries }) => entries));
  const active = $derived(Math.min(index, Math.max(results.length - 1, 0)));

  function selectScope(next: PaletteScope) {
    query = term;
    mode = next;
    index = 0;
    input.focus();
  }

  function keys(event: KeyboardEvent) {
    if (event.isComposing || !results.length) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      onchoose(results[active]);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      index = (active + (event.key === 'ArrowDown' ? 1 : -1) + results.length) % results.length;
      void tick().then(() => list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' }));
    }
  }
</script>

<h2 id="modal-title" class="visually-hidden">Command palette</h2>
<div class="palette-input-row">
  {#if scope === 'commands'}<Command size={20} />{:else}<Search size={20} />{/if}
  <input data-palette-input bind:this={input} bind:value={query} oninput={() => index = 0} onkeydown={keys}
    role="combobox" aria-label="Search the command palette" aria-controls="palette-results" aria-expanded="true"
    aria-autocomplete="list" aria-activedescendant={results.length ? `palette-choice-${active}` : undefined}
    placeholder={placeholders[scope]}
    autocomplete="off" spellcheck="false" />
  <button class="icon-button small" aria-label="Close command palette" onclick={onclose}><X size={17} /></button>
</div>

<div class="palette-filters" aria-label="Search scope">
  {#each scopes as [value, label] (value)}
    <button aria-pressed={scope === value} onclick={() => selectScope(value)}>{label}</button>
  {/each}
  {#if canBookmark}
    <button class="palette-bookmark" aria-pressed={searchBookmarked} aria-label="Bookmark note search"
      title={searchBookmarked ? 'Remove search bookmark' : 'Bookmark note search'} onclick={() => ontogglebookmark(term)}>
      <BookmarkIcon size={15} fill={searchBookmarked ? 'currentColor' : 'none'} />
    </button>
  {/if}
</div>

<div id="palette-results" class="palette-results" role="listbox" aria-label="Search results" bind:this={list}>
  {#each groups as group (group.title)}
    <div role="group" aria-label={group.title}>
      <div class="palette-group-title" aria-hidden="true">{group.title}</div>
      {#each group.entries as entry, i (entry.id)}
        {@const option = group.start + i}
        <button class="palette-option" id={`palette-choice-${option}`} role="option" tabindex="-1"
          aria-selected={active === option} onclick={() => onchoose(entry)}>
          <entry.icon size={17} />
          <span><strong>{entry.title}</strong><small>{entry.detail}</small></span>
          {#if entry.shortcut}<kbd>{entry.shortcut}</kbd>{:else if active === option}<ArrowLeft size={15} />{/if}
        </button>
      {/each}
    </div>
  {/each}
  {#if !results.length}<p class="palette-empty" role="status">{scope === 'headings' && !term ? 'No headings.' : 'No matches.'}</p>{/if}
</div>

<footer class="palette-footer">
  <span><kbd>↑</kbd><kbd>↓</kbd> select</span><span><kbd>Enter</kbd> open</span><span><kbd>Esc</kbd> close</span>
</footer>
