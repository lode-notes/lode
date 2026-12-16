<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import type { ContextAction } from '../lib/context-menu';
  import { noteTitle, parentPath } from '../lib/paths';
  import { dragTag, tagDragType, tagInBranch, tagKey, tagName } from '../lib/note-tags';
  import type { TagBranch } from '../lib/workspace.svelte';

  let { tags, selected, indexing, canRename, disabled, onselect, onopen, onpage, onrename, onmenu }: {
    tags: ReadonlyMap<string, TagBranch>;
    selected: string;
    indexing: boolean;
    canRename: boolean;
    disabled: boolean;
    onselect: (tag: string) => void;
    onopen: (path: string) => void;
    onpage: (tag: string) => void;
    onrename: (tag: string, to: string) => void;
    onmenu: (event: MouseEvent, tag: string, extra?: ContextAction[]) => void;
  } = $props();

  let query = $state('');
  let collapsed = $state(new Set<string>());
  const current = $derived(tags.get(tagKey(selected)));
  const filter = $derived(tagKey(query.trim().replace(/^#/, '')));
  const sorted = $derived([...tags.entries()].sort(([, a], [, b]) => a.name.localeCompare(b.name)));
  const matches = $derived.by(() => {
    if (filter) return sorted.filter(([key]) => key.includes(filter)).map(([key, tag]) => ({ key, tag, depth: 0 }));
    const pending = sorted.filter(([, tag]) => !tag.parent).reverse().map(([key]) => ({ key, depth: 0 }));
    const visible: { key: string; tag: TagBranch; depth: number }[] = [];
    while (pending.length) {
      const { key, depth } = pending.pop()!;
      const tag = tags.get(key)!;
      visible.push({ key, tag, depth });
      if (!collapsed.has(key)) {
        const children = tag.children.slice().sort((a, b) => tags.get(b)!.name.localeCompare(tags.get(a)!.name));
        for (const child of children) pending.push({ key: child, depth: depth + 1 });
      }
    }
    return visible;
  });

  function setCollapsed(keys: readonly string[], fold: boolean) {
    const next = new Set(collapsed);
    for (const key of keys) {
      if (fold) next.add(key);
      else next.delete(key);
    }
    collapsed = next;
  }

  function menu(event: MouseEvent, tag: TagBranch) {
    const siblings = (tag.parent ? tags.get(tag.parent)!.children : sorted.filter(([, item]) => !item.parent).map(([key]) => key))
      .filter((key) => tags.get(key)!.children.length);
    onmenu(event, tag.name, filter || !siblings.length ? [] : [
      { label: 'Expand branches at this level', disabled: siblings.every((key) => !collapsed.has(key)), run: () => setCollapsed(siblings, false) },
      { label: 'Collapse branches at this level', disabled: siblings.every((key) => collapsed.has(key)), run: () => setCollapsed(siblings, true) },
    ]);
  }

  function dragOver(event: DragEvent) {
    if (!canRename || disabled || !event.dataTransfer?.types.includes(tagDragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }

  function drop(event: DragEvent, tag: TagBranch) {
    if (!canRename || disabled || !event.dataTransfer?.types.includes(tagDragType)) return;
    event.preventDefault();
    const source = tagName(event.dataTransfer.getData(tagDragType));
    if (!source || !tags.has(tagKey(source)) || tagInBranch(tagKey(tag.name), tagKey(source))) return;
    const leaf = source.slice(source.lastIndexOf('/') + 1);
    onrename(source, `${tag.name}/${leaf}`);
  }
</script>

{#if selected}
  <div class="tag-browser-header">
    <button class="icon-button small" aria-label="All tags" title="All tags" onclick={() => onselect('')}><ChevronLeft size={16} /></button>
    <strong title={`#${current?.name ?? selected}`}>#{current?.name ?? selected}</strong>
    <button class="icon-button small" aria-label="Tag actions" title="Tag actions" {disabled}
      onclick={(event) => onmenu(event, current?.name ?? selected)}><Ellipsis size={16} /></button>
  </div>
  {#if current?.pages.length}
    <div class="backlink-list">
      {#each current.pages as path (path)}
        <button class="backlink" {disabled} onclick={() => onopen(path)} title={path}>
          <span><strong>{noteTitle(path)}</strong><small>Tag page · {parentPath(path) || 'Project root'}</small></span>
        </button>
      {/each}
    </div>
  {/if}
  {#if current?.paths.size}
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
      {#each matches as { key, tag, depth } (key)}
        <div class="tag-branch" style:padding-inline-start={`${Math.min(depth, 8) * 12}px`}>
          {#if !filter && tag.children.length}
            <button class="icon-button small" aria-expanded={!collapsed.has(key)}
              aria-label={`${collapsed.has(key) ? 'Expand' : 'Collapse'} #${tag.name}`} onclick={() => setCollapsed([key], !collapsed.has(key))}>
              {#if collapsed.has(key)}<ChevronRight size={14} />{:else}<ChevronDown size={14} />{/if}
            </button>
          {/if}
          <button class="tree-row tag-branch-label" title={`#${tag.name}`} aria-label={`#${tag.name}, ${tag.paths.size} ${tag.paths.size === 1 ? 'note' : 'notes'}`}
            onclick={(event) => event.altKey ? onpage(tag.name) : onselect(tag.name)} oncontextmenu={(event) => menu(event, tag)}
            draggable="true" ondragstart={(event) => dragTag(event, tag.name)} ondragover={dragOver} ondrop={(event) => drop(event, tag)}>
            <span>#{depth ? tag.name.slice(tag.name.lastIndexOf('/') + 1) : tag.name}</span><small>{tag.paths.size}</small>
          </button>
          <button class="icon-button small" aria-label={`Actions for #${tag.name}`} title={`Actions for #${tag.name}`} {disabled}
            onclick={(event) => menu(event, tag)}><Ellipsis size={15} /></button>
        </div>
      {/each}
    </div>
  {:else}
    <p class="muted tree-empty">{indexing ? 'Indexing tags…' : query ? 'No matching tags.' : 'No tags in this project.'}</p>
  {/if}
{/if}

<style>
  .tag-branch { display: flex; min-width: 0; align-items: center; }
  .tag-branch-label { flex: 1; min-width: 0; }
</style>
