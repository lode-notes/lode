<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import Pencil from '@lucide/svelte/icons/pencil';
  import { noteTitle, parentPath } from '../lib/paths';
  import { tagKey } from '../lib/note-tags';
  import type { IndexedTag } from '../lib/workspace.svelte';

  let { tags, selected, indexing, canRename, disabled, onselect, onopen, onrename }: {
    tags: ReadonlyMap<string, IndexedTag>;
    selected: string;
    indexing: boolean;
    canRename: boolean;
    disabled: boolean;
    onselect: (tag: string) => void;
    onopen: (path: string) => void;
    onrename: (tag: string) => void;
  } = $props();

  let query = $state('');
  const current = $derived(tags.get(tagKey(selected)));
  const matches = $derived([...tags.entries()].filter(([key]) => key.includes(tagKey(query.trim().replace(/^#/, ''))))
    .sort(([, a], [, b]) => a.name.localeCompare(b.name)));
</script>

{#if selected}
  <div class="tag-browser-header">
    <button class="icon-button small" aria-label="All tags" title="All tags" onclick={() => onselect('')}><ChevronLeft size={16} /></button>
    <strong title={`#${current?.name ?? selected}`}>#{current?.name ?? selected}</strong>
    {#if canRename && current}
      {@const name = current.name}
      <button class="icon-button small" aria-label="Rename tag" title="Rename tag" {disabled} onclick={() => onrename(name)}><Pencil size={15} /></button>
    {/if}
  </div>
  {#if current?.paths.length}
    <div class="backlink-list">
      {#each current.paths as path (path)}
        <button class="backlink" {disabled} onclick={() => onopen(path)} title={path}>
          <span><strong>{noteTitle(path)}</strong><small>{parentPath(path) || 'Project root'}</small></span>
        </button>
      {/each}
    </div>
  {:else}
    <p class="muted tree-empty">{indexing ? 'Indexing tags…' : 'No notes with this tag.'}</p>
  {/if}
{:else}
  <div class="tag-browser-header"><input type="search" placeholder="Filter tags" aria-label="Filter tags" bind:value={query} /></div>
  {#if matches.length}
    <div class="tag-list">
      {#each matches as [key, tag] (key)}
        <button class="tree-row" title={`#${tag.name}`} onclick={() => onselect(tag.name)}>
          <span>#{tag.name}</span><small aria-label={`${tag.paths.length} notes`}>{tag.paths.length}</small>
        </button>
      {/each}
    </div>
  {:else}
    <p class="muted tree-empty">{indexing ? 'Indexing tags…' : query ? 'No matching tags.' : 'No tags in this project.'}</p>
  {/if}
{/if}
