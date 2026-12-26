<script lang="ts">
  import BookmarkIcon from '@lucide/svelte/icons/bookmark';
  import FileText from '@lucide/svelte/icons/file-text';
  import Folder from '@lucide/svelte/icons/folder';
  import FolderPlus from '@lucide/svelte/icons/folder-plus';
  import Hash from '@lucide/svelte/icons/hash';
  import ListTree from '@lucide/svelte/icons/list-tree';
  import Pencil from '@lucide/svelte/icons/pencil';
  import Search from '@lucide/svelte/icons/search';
  import X from '@lucide/svelte/icons/x';
  import { bookmarkId, bookmarkLabel } from '../lib/bookmarks';
  import type { Bookmark, BookmarkGroup } from '../lib/bookmarks';
  import { t } from '../lib/i18n.svelte';

  let { bookmarks, groups, disabled, importDisabled, onimport, onopen, onremove, ongroup, onremovegroup, onmove, oncontextmenu }: {
    bookmarks: Bookmark[];
    groups: BookmarkGroup[];
    disabled: boolean;
    importDisabled: boolean;
    onimport: () => void;
    onopen: (bookmark: Bookmark) => void;
    onremove: (bookmark: Bookmark) => void;
    ongroup: (title: string, group?: BookmarkGroup) => void;
    onremovegroup: (group: BookmarkGroup) => void;
    onmove: (bookmark: Bookmark, group?: string) => void;
    oncontextmenu: (event: MouseEvent, bookmark: Bookmark) => void;
  } = $props();

  const icons = { file: FileText, folder: Folder, heading: ListTree, block: Hash, search: Search };
  let editing = $state.raw<BookmarkGroup | 'new'>();
  let title = $state('');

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
</script>

{#snippet rows(entries: Bookmark[], label: string)}
  <ul class="bookmark-list" aria-label={label}>
    {#each entries as bookmark (bookmarkId(bookmark))}
      {@const label = bookmarkLabel(bookmark)}
      {@const Icon = icons[bookmark.kind]}
      <li class="bookmark-row">
        <button class="bookmark-open" {disabled} title={label.detail} onclick={() => onopen(bookmark)}
          oncontextmenu={(event) => oncontextmenu(event, bookmark)}>
          <Icon size={16} /><span><strong>{label.title}</strong><small>{label.detail}</small></span>
        </button>
        {#if groups.length}
          <select class="bookmark-group-select" aria-label={t('Group for {title}', { title: label.title })} title={t('Move bookmark to group')} {disabled}
            value={bookmark.group ?? ''} onchange={(event) => onmove(bookmark, event.currentTarget.value || undefined)}>
            <option value="">{t('Ungrouped')}</option>
            {#each groups as group (group.id)}<option value={group.id}>{group.title}</option>{/each}
          </select>
        {/if}
        <button class="icon-button small bookmark-remove" aria-label={t('Remove bookmark for {title}', { title: label.title })} title={t('Remove bookmark')} {disabled}
          onclick={() => onremove(bookmark)}><X size={15} /></button>
      </li>
    {/each}
  </ul>
{/snippet}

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
{#if groups.length || bookmarks.length}
  {#each groups as group (group.id)}
    {@const entries = bookmarks.filter((bookmark) => bookmark.group === group.id)}
    <details class="bookmark-group" open>
      <summary>{group.title}</summary>
      <div class="bookmark-toolbar">
        <button class="icon-button small" aria-label={t('Rename {title}', { title: group.title })} title={t('Rename group')} {disabled} onclick={() => edit(group)}><Pencil size={14} /></button>
        <button class="icon-button small" aria-label={t('Remove {title} group', { title: group.title })} title={t('Remove group and move bookmarks to Ungrouped')} {disabled}
          onclick={() => { if (editing === group) editing = undefined; onremovegroup(group); }}><X size={15} /></button>
      </div>
      {#if entries.length}{@render rows(entries, group.title)}{:else}<p class="panel-empty">{t('No bookmarks in this group.')}</p>{/if}
    </details>
  {/each}
  {#if bookmarks.some((bookmark) => !bookmark.group)}
    {@render rows(bookmarks.filter((bookmark) => !bookmark.group), t('Project bookmarks'))}
  {/if}
{:else}
  <div class="bookmark-empty muted"><BookmarkIcon size={20} /><p>{t('Save files, folders, headings, blocks, or searches here.')}</p></div>
{/if}

<style>
  .bookmark-toolbar { display: flex; gap: 4px; padding: 4px 8px; align-items: center; }
  .bookmark-toolbar input { min-width: 0; width: 100%; }
  .bookmark-group { margin: 4px 7px; border: 1px solid var(--line); border-radius: 6px; }
  .bookmark-group summary { cursor: pointer; padding: 6px 8px; overflow-wrap: anywhere; }
  .bookmark-group-select { max-width: 5.5em; min-width: 0; font-size: .76rem; }
</style>
