<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import type { ContextAction } from '../lib/context-menu';
  import { t } from '../lib/i18n.svelte';
  import { noteTitle, parentPath } from '../lib/paths';
  import { dragTag, scopeTagBranches, tagDragType, tagInBranch, tagKey, tagName } from '../lib/note-tags';
  import type { TagBranch, TagScope } from '../lib/note-tags';

  let { projectTags, activePath, scope = $bindable(), selected, indexing, canRename, disabled, onselect, onopen, onpage, onrename, onmenu }: {
    projectTags: ReadonlyMap<string, TagBranch>;
    activePath: string;
    scope: TagScope;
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
  const tags = $derived(scopeTagBranches(projectTags, scope, activePath));
  const scopeLabel = $derived(!activePath || scope === 'project' ? t('this project') : scope === 'note' ? t('this note') : t('this folder'));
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
      { label: t('Expand branches at this level'), disabled: siblings.every((key) => !collapsed.has(key)), run: () => setCollapsed(siblings, false) },
      { label: t('Collapse branches at this level'), disabled: siblings.every((key) => collapsed.has(key)), run: () => setCollapsed(siblings, true) },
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
    if (!source || !projectTags.has(tagKey(source)) || tagInBranch(tagKey(tag.name), tagKey(source))) return;
    const leaf = source.slice(source.lastIndexOf('/') + 1);
    onrename(source, `${tag.name}/${leaf}`);
  }
</script>

<label class="tag-search-scope">
  {t('Search in')}
  <select bind:value={() => activePath ? scope : 'project', (value) => scope = value}>
    <option value="project">{t('Project')}</option>
    <option value="note" disabled={!activePath}>{t('Current note')}</option>
    <option value="folder" disabled={!activePath}>{t('Note folder and subfolders')}</option>
  </select>
</label>

{#if selected}
  <div class="tag-browser-header">
    <button class="icon-button small" aria-label={t('All tags')} title={t('All tags')} onclick={() => onselect('')}><ChevronLeft size={16} /></button>
    <strong title={`#${current?.name ?? selected}`}>#{current?.name ?? selected}</strong>
    <button class="icon-button small" aria-label={t('Tag actions')} title={t('Tag actions')} {disabled}
      onclick={(event) => onmenu(event, current?.name ?? selected)}><Ellipsis size={16} /></button>
  </div>
  {#if current?.pages.length}
    <div class="backlink-list">
      {#each current.pages as path (path)}
        <button class="backlink" {disabled} onclick={() => onopen(path)} title={path}>
          <span><strong>{noteTitle(path)}</strong><small>{t('Tag page')} · {parentPath(path) || t('Project root')}</small></span>
        </button>
      {/each}
    </div>
  {/if}
  {#if current?.paths.size}
    <div class="backlink-list">
      {#each current.paths as path (path)}
        <button class="backlink" {disabled} onclick={() => onopen(path)} title={path}>
          <span><strong>{noteTitle(path)}</strong><small>{parentPath(path) || t('Project root')}</small></span>
        </button>
      {/each}
    </div>
  {:else}
    <p class="muted tree-empty">{indexing ? t('Indexing tags…') : t('No notes with this tag in {scope}.', { scope: scopeLabel })}</p>
  {/if}
{:else}
  <div class="tag-browser-header"><input type="search" placeholder={t('Filter tags')} aria-label={t('Filter tags')} bind:value={query} /></div>
  {#if matches.length}
    <div class="tag-list">
      {#each matches as { key, tag, depth } (key)}
        <div class="tag-branch" style:padding-inline-start={`${Math.min(depth, 8) * 12}px`}>
          {#if !filter && tag.children.length}
            <button class="icon-button small" aria-expanded={!collapsed.has(key)}
              aria-label={t('{action} #{tag}', { action: collapsed.has(key) ? t('Expand') : t('Collapse'), tag: tag.name })} onclick={() => setCollapsed([key], !collapsed.has(key))}>
              {#if collapsed.has(key)}<ChevronRight size={14} />{:else}<ChevronDown size={14} />{/if}
            </button>
          {/if}
          <button class="tree-row tag-branch-label" title={`#${tag.name}`} aria-label={tag.paths.size === 1 ? t('#{tag}, 1 note', { tag: tag.name }) : t('#{tag}, {count} notes', { tag: tag.name, count: tag.paths.size })}
            onclick={(event) => event.altKey ? onpage(tag.name) : onselect(tag.name)} oncontextmenu={(event) => menu(event, tag)}
            draggable="true" ondragstart={(event) => dragTag(event, tag.name)} ondragover={dragOver} ondrop={(event) => drop(event, tag)}>
            <span>#{depth ? tag.name.slice(tag.name.lastIndexOf('/') + 1) : tag.name}</span><small>{tag.paths.size}</small>
          </button>
          <button class="icon-button small" aria-label={t('Actions for #{tag}', { tag: tag.name })} title={t('Actions for #{tag}', { tag: tag.name })} {disabled}
            onclick={(event) => menu(event, tag)}><Ellipsis size={15} /></button>
        </div>
      {/each}
    </div>
  {:else}
    <p class="muted tree-empty">{indexing ? t('Indexing tags…') : query ? t('No matching tags.') : t('No tags in {scope}.', { scope: scopeLabel })}</p>
  {/if}
{/if}

<style>
  .tag-search-scope { display: flex; align-items: center; gap: 8px; padding: 6px 8px 0; white-space: nowrap; }
  .tag-search-scope select { flex: 1; min-width: 0; padding: 5px 7px; border: 1px solid var(--line); border-radius: 5px; background: var(--field); }
  .tag-branch { display: flex; min-width: 0; align-items: center; }
  .tag-branch-label { flex: 1; min-width: 0; }
</style>
