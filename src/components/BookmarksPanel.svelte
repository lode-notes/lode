<script lang="ts">
  import BookmarkIcon from '@lucide/svelte/icons/bookmark';
  import FileText from '@lucide/svelte/icons/file-text';
  import Folder from '@lucide/svelte/icons/folder';
  import FolderPlus from '@lucide/svelte/icons/folder-plus';
  import GripVertical from '@lucide/svelte/icons/grip-vertical';
  import Hash from '@lucide/svelte/icons/hash';
  import ListTree from '@lucide/svelte/icons/list-tree';
  import Network from '@lucide/svelte/icons/network';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Search from '@lucide/svelte/icons/search';
  import X from '@lucide/svelte/icons/x';
  import { tick } from 'svelte';
  import { bookmarkDropGroup, bookmarkId, bookmarkLabel, canGroupBookmark } from '../lib/bookmarks';
  import type { Bookmark, BookmarkDrop, BookmarkEntry, BookmarkGroup, SearchBookmark } from '../lib/bookmarks';
  import { parseSearch, searchNameKey } from '../lib/search-query';
  import { searchErrorMessage } from '../lib/search-client';
  import type { SavedSearch } from '../lib/search-query';
  import { t } from '../lib/i18n.svelte';
  import SearchCompletions from './SearchCompletions.svelte';

  let { entries, disabled, importDisabled, onimport, onopen, onremove, ongroup, onremovegroup, onmove, oncontextmenu, onsearch, notes, savedSearches }: {
    entries: BookmarkEntry[];
    disabled: boolean;
    importDisabled: boolean;
    onimport: () => void;
    onopen: (bookmark: Bookmark) => void;
    onremove: (bookmark: Bookmark) => void;
    ongroup: (title: string, group?: BookmarkGroup) => void;
    onremovegroup: (group: BookmarkGroup) => void;
    onmove: (entry: BookmarkEntry, drop: BookmarkDrop) => void;
    oncontextmenu: (event: MouseEvent, bookmark: Bookmark) => void;
    onsearch: (previous: SearchBookmark, next: SearchBookmark) => void;
    notes: readonly { path: string }[];
    savedSearches: readonly SavedSearch[];
  } = $props();

  const icons = { file: FileText, folder: Folder, heading: ListTree, block: Hash, search: Search, graph: Network, 'local-graph': Network };
  const groups = $derived(new Map(entries.flatMap((entry) => entry.kind === 'group' ? [[entry.id, entry] as const] : [])));
  const children = $derived.by(() => {
    const lists = new Map<string | undefined, BookmarkEntry[]>();
    for (const entry of entries) {
      const list = lists.get(entry.group) ?? [];
      list.push(entry);
      lists.set(entry.group, list);
    }
    return lists;
  });
  let panel: HTMLDivElement;
  let dragged = $state.raw<BookmarkEntry>();
  let destination = $state.raw<BookmarkDrop>();
  let editing = $state.raw<BookmarkGroup | 'new'>();
  let title = $state('');
  let search = $state.raw<SearchBookmark>();
  let searchName = $state('');
  let searchQuery = $state('');
  let searchMatchCase = $state(false);
  let searchError = $state('');
  let nameInput = $state<HTMLInputElement>();
  let queryInput = $state<HTMLTextAreaElement>();

  async function editSearch(entry: SearchBookmark) {
    search = entry;
    searchName = entry.name ?? '';
    searchQuery = entry.query;
    searchMatchCase = Boolean(entry.matchCase);
    searchError = '';
    await tick();
    nameInput?.focus();
  }

  function saveSearch(event: SubmitEvent) {
    event.preventDefault();
    if (!search || !entries.includes(search) || disabled) return;
    const next = { ...search, name: searchName.trim() || undefined, query: searchQuery.trim(), matchCase: searchMatchCase };
    if (entries.some((entry) => entry !== search && entry.kind === 'search' && entry.mode === 'vault' && next.name &&
      entry.name && searchNameKey(entry.name) === searchNameKey(next.name))) {
      searchError = t('A saved search already uses this name.');
      return;
    }
    if (entries.some((entry) => entry !== search && bookmarkId(entry) === bookmarkId(next))) {
      searchError = t('This project search is already bookmarked.');
      return;
    }
    try {
      if (!parseSearch(next.query)) { searchError = t('Enter a search expression.'); return; }
    } catch (error) {
      searchError = searchErrorMessage(error);
      return;
    }
    onsearch(search, next);
    search = undefined;
  }

  function edit(group?: BookmarkGroup) {
    title = group?.title ?? '';
    editing = group ?? 'new';
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    if (!editing || !title.trim() || disabled) return;
    ongroup(title.trim(), editing === 'new' ? undefined : editing);
    editing = undefined;
  }

  function groupLabel(group: BookmarkGroup): string {
    const parent = group.group && groups.get(group.group);
    return parent ? `${groupLabel(parent)} / ${group.title}` : group.title;
  }

  async function organize(event: Event & { currentTarget: HTMLSelectElement }, entry: BookmarkEntry, previous?: BookmarkEntry, next?: BookmarkEntry) {
    const value = event.currentTarget.value;
    event.currentTarget.value = '';
    if (disabled || !value) return;
    if (value === 'up' && previous) onmove(entry, { target: previous, position: 'before' });
    if (value === 'down' && next) onmove(entry, { target: next, position: 'after' });
    if (value === 'root') onmove(entry, { position: 'inside' });
    if (value.startsWith('group:')) onmove(entry, { target: groups.get(value.slice(6)), position: 'inside' });
    await tick();
    const select = panel.querySelector<HTMLSelectElement>(`[data-bookmark-move="${CSS.escape(bookmarkId(entry))}"]`);
    for (let group = select?.closest('details'); group; group = group.parentElement?.closest('details')) group.open = true;
    select?.focus();
  }

  function startDrag(event: DragEvent, entry: BookmarkEntry) {
    if (disabled || !event.dataTransfer) { event.preventDefault(); return; }
    dragged = entry;
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('application/x-lode-bookmark', bookmarkId(entry));
  }

  function dragOver(event: DragEvent & { currentTarget: HTMLElement }, target?: BookmarkEntry) {
    if (!dragged || target === dragged || disabled) { destination = undefined; return; }
    const box = event.currentTarget.getBoundingClientRect();
    const offset = (event.clientY - box.top) / box.height;
    const position = !target || (target.kind === 'group' && offset >= .25 && offset <= .75)
      ? 'inside' : offset < .5 ? 'before' : 'after';
    const drop: BookmarkDrop = { target, position };
    if (!canGroupBookmark(dragged, bookmarkDropGroup(drop), groups)) { destination = undefined; return; }
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    destination = drop;
  }

  function clearDrag() { dragged = undefined; destination = undefined; }

  function drop(event: DragEvent & { currentTarget: HTMLElement }, target?: BookmarkEntry) {
    if (!dragged || !destination || destination.target !== target || disabled) return;
    event.preventDefault();
    if (target?.kind === 'group' && destination.position === 'inside') {
      const group = event.currentTarget.closest('details');
      if (group) group.open = true;
    }
    onmove(dragged, destination);
    clearDrag();
  }
</script>

{#snippet handle(entry: BookmarkEntry)}
  <span class="bookmark-grip" aria-hidden="true" draggable={!disabled} ondragstart={(event) => startDrag(event, entry)} ondragend={clearDrag}>
    <GripVertical size={14} />
  </span>
{/snippet}

{#snippet organizeMenu(entry: BookmarkEntry, title: string, previous?: BookmarkEntry, next?: BookmarkEntry)}
  <select class="bookmark-group-select" data-bookmark-move={bookmarkId(entry)} aria-label={t('Move {title}', { title })}
    title={t('Move bookmark or group')} {disabled} value="" onchange={(event) => organize(event, entry, previous, next)}>
    <option value="" disabled>{t('Move…')}</option>
    <option value="up" disabled={!previous}>{t('Move up')}</option>
    <option value="down" disabled={!next}>{t('Move down')}</option>
    <option value="root" disabled={!entry.group}>{t('Move to top level')}</option>
    {#each groups.values() as group (group.id)}
      {#if group.id !== entry.group && canGroupBookmark(entry, group.id, groups)}
        <option value={'group:' + group.id}>{groupLabel(group)}</option>
      {/if}
    {/each}
  </select>
{/snippet}

{#snippet rows(items: BookmarkEntry[], label: string)}
  <ul class="bookmark-list" aria-label={label}>
    {#each items as entry, index (bookmarkId(entry))}
      {@const dropPosition = destination?.target === entry ? destination?.position : undefined}
      <li>
        {#if entry.kind === 'group'}
          {@const nested = children.get(entry.id)}
          <details class="bookmark-group" open>
            <summary data-drop={dropPosition} ondragover={(event) => dragOver(event, entry)} ondrop={(event) => drop(event, entry)}>
              {@render handle(entry)} {entry.title}
            </summary>
            <div class="bookmark-toolbar">
              {@render organizeMenu(entry, entry.title, items[index - 1], items[index + 1])}
              <button class="icon-button small" aria-label={t('Rename {title}', { title: entry.title })} title={t('Rename group')} {disabled} onclick={() => edit(entry)}><Pencil size={14} /></button>
              <button class="icon-button small" aria-label={t('Remove {title} group', { title: entry.title })} title={t('Remove group and keep its contents')} {disabled}
                onclick={() => { if (editing && editing !== 'new' && editing.id === entry.id) editing = undefined; onremovegroup(entry); }}><X size={15} /></button>
            </div>
            {#if nested?.length}{@render rows(nested, entry.title)}{:else}<p class="panel-empty">{t('No bookmarks in this group.')}</p>{/if}
          </details>
        {:else}
          {@const label = bookmarkLabel(entry)}
          {@const Icon = icons[entry.kind]}
          <div class="bookmark-row" role="group" data-drop={dropPosition} ondragover={(event) => dragOver(event, entry)} ondrop={(event) => drop(event, entry)}>
            {@render handle(entry)}
            <button class="bookmark-open" {disabled} title={label.detail} onclick={() => onopen(entry)}
              oncontextmenu={(event) => oncontextmenu(event, entry)}>
              <Icon size={16} /><span><strong>{label.title}</strong><small>{label.detail}</small></span>
            </button>
            {@render organizeMenu(entry, label.title, items[index - 1], items[index + 1])}
            {#if entry.kind === 'search' && entry.mode === 'vault'}
              <button class="icon-button small" aria-label={t('Edit saved search')} title={t('Edit saved search')} {disabled}
                onclick={() => editSearch(entry)}><Pencil size={14} /></button>
            {/if}
            <button class="icon-button small bookmark-remove" aria-label={t('Remove bookmark for {title}', { title: label.title })} title={t('Remove bookmark')} {disabled}
              onclick={() => onremove(entry)}><X size={15} /></button>
          </div>
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

<div bind:this={panel} role="group" ondragleave={(event) => {
  if (!(event.relatedTarget instanceof Node) || !panel.contains(event.relatedTarget)) destination = undefined;
}}>
  <div class="bookmark-toolbar">
    <button class="secondary" {disabled} onclick={() => edit()}><FolderPlus size={15} /> {t('New group')}</button>
    <button class="secondary" disabled={disabled || importDisabled} onclick={onimport}
      title={t('Import Obsidian bookmarks')} aria-label={t('Import Obsidian bookmarks')}>{t('Import…')}</button>
  </div>
  {#if editing}
    <form class="bookmark-toolbar" onsubmit={save}>
      <input aria-label={t('Bookmark group name')} placeholder={t('Group name')} maxlength="100" bind:value={title} required />
      <button class="secondary" {disabled}>{t('Save')}</button>
      <button type="button" class="icon-button small" aria-label={t('Cancel group edit')} onclick={() => editing = undefined}><X size={15} /></button>
    </form>
  {/if}
  {#if search && entries.includes(search)}
    <form class="bookmark-search-edit" onsubmit={saveSearch}>
      <label>{t('Saved search name')} <input bind:this={nameInput} bind:value={searchName} maxlength="100" /></label>
      <label>{t('Search query')} <textarea bind:this={queryInput} bind:value={searchQuery} rows="2" maxlength="2000" spellcheck="false"></textarea></label>
      <SearchCompletions input={queryInput} bind:value={searchQuery} {notes} {savedSearches} />
      <label><input type="checkbox" bind:checked={searchMatchCase} /> {t('Match case')}</label>
      {#if searchError}<span role="alert">{searchError}</span>{/if}
      <div>
        <button class="secondary" {disabled}>{t('Save')}</button>
        <button class="secondary" type="button" onclick={() => search = undefined}>{t('Cancel')}</button>
      </div>
    </form>
  {/if}
  {#if entries.length}
    {@render rows(children.get(undefined) ?? [], t('Project bookmarks'))}
    {#if dragged}
      <div class="bookmark-root-drop" role="group" data-drop={destination && !destination.target ? destination.position : undefined}
        ondragover={(event) => dragOver(event)} ondrop={(event) => drop(event)}>{t('Drop at top level')}</div>
    {/if}
  {:else}
    <div class="bookmark-empty muted"><BookmarkIcon size={20} /><p>{t('Save files, folders, headings, blocks, searches, or graphs here.')}</p></div>
  {/if}
</div>

<style>
  .bookmark-toolbar { display: flex; gap: 4px; padding: 4px 8px; align-items: center; }
  .bookmark-toolbar input { min-width: 0; width: 100%; }
  .bookmark-search-edit { display: grid; gap: 6px; padding: 6px 8px; }
  .bookmark-search-edit input:not([type='checkbox']), .bookmark-search-edit textarea { width: 100%; }
  .bookmark-group { margin-block: 4px; border: 1px solid var(--line); border-radius: 6px; }
  .bookmark-group summary { cursor: pointer; padding: 6px 8px; overflow-wrap: anywhere; }
  .bookmark-group-select { max-width: 5.5em; min-width: 0; font-size: .76rem; }
  .bookmark-grip { display: inline-flex; vertical-align: middle; color: var(--muted); cursor: grab; }
  .bookmark-root-drop { margin: 7px; padding: 6px; border: 1px dashed var(--line); text-align: center; }
  [data-drop='before'] { box-shadow: inset 0 2px var(--accent); }
  [data-drop='after'] { box-shadow: inset 0 -2px var(--accent); }
  [data-drop='inside'] { box-shadow: inset 0 0 0 2px var(--accent); }
</style>
