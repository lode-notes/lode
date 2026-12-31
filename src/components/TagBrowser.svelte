<script lang="ts">
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronDown from '@lucide/svelte/icons/chevron-down';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import Ellipsis from '@lucide/svelte/icons/ellipsis';
  import type { ContextAction } from '../lib/context-menu';
  import { t } from '../lib/i18n.svelte';
  import { noteTitle, parentPath } from '../lib/paths';
  import { tagColors, type TagColor, type TagSort } from '../lib/tag-browser';
  import { dragTag, scopeTagBranches, tagDragType, tagInBranch, tagKey, tagName } from '../lib/note-tags';
  import type { TagBranch, TagScope } from '../lib/note-tags';

  let { projectTags, activePath, scope = $bindable(), selected, indexing, canRename, canApply, disabled,
    colors, loadDates, oncolor, onmove, onapply, onselect, onopen, onpage, onrename, onmenu }: {
    projectTags: ReadonlyMap<string, TagBranch>;
    activePath: string;
    scope: TagScope;
    selected: string;
    indexing: boolean;
    canRename: boolean;
    canApply: boolean;
    disabled: boolean;
    colors: ReadonlyMap<string, TagColor>;
    loadDates: (paths: ReadonlySet<string>, signal: AbortSignal) => Promise<ReadonlyMap<string, number>>;
    oncolor: (names: readonly string[], color?: TagColor) => void;
    onmove: (names: readonly string[]) => void;
    onapply: (names: readonly string[]) => boolean;
    onselect: (tag: string) => void;
    onopen: (path: string) => void;
    onpage: (tag: string) => void;
    onrename: (tag: string, to: string) => void;
    onmenu: (event: MouseEvent, tag: string, extra?: ContextAction[]) => void;
  } = $props();

  let query = $state('');
  let collapsed = $state(new Set<string>());
  let sort = $state<TagSort>('name');
  let colorFilter = $state<TagColor | 'none' | ''>('');
  let selecting = $state(false);
  let checked = $state.raw(new Set<string>());
  let dates = $state.raw<ReadonlyMap<string, number>>(new Map());
  const colorNames = $derived({ red: t('Red'), orange: t('Orange'), yellow: t('Yellow'), green: t('Green'),
    blue: t('Blue'), purple: t('Purple'), pink: t('Pink'), gray: t('Gray') });
  const colorOptions = Object.keys(tagColors) as TagColor[];
  const tags = $derived(scopeTagBranches(projectTags, scope, activePath));
  const selectedNames = $derived([...checked].flatMap((key) => projectTags.get(key)?.name ?? []));
  const scopeLabel = $derived(!activePath || scope === 'project' ? t('this project') : scope === 'note' ? t('this note') : t('this folder'));
  const current = $derived(tags.get(tagKey(selected)));
  const filter = $derived(tagKey(query.trim().replace(/^#/, '')));
  const filtering = $derived(Boolean(filter || colorFilter));
  const sorted = $derived.by(() => {
    const mostRecent = new Map<string, number>();
    if (sort === 'recent') for (const [key, tag] of tags) {
      let latest = 0;
      for (const path of tag.paths) latest = Math.max(latest, dates.get(path) ?? 0);
      mostRecent.set(key, latest);
    }
    return [...tags].sort(([keyA, a], [keyB, b]) => (sort === 'usage' ? b.paths.size - a.paths.size
      : sort === 'recent' ? mostRecent.get(keyB)! - mostRecent.get(keyA)! : 0) || a.name.localeCompare(b.name));
  });
  $effect(() => {
    if (sort !== 'recent') return;
    const paths = new Set<string>();
    for (const tag of tags.values()) for (const path of tag.paths) paths.add(path);
    const request = new AbortController();
    void loadDates(paths, request.signal).then((next) => {
      if (!request.signal.aborted) dates = next;
    }).catch(() => {});
    return () => request.abort();
  });
  const matches = $derived.by(() => {
    if (filtering) return sorted.filter(([key]) => key.includes(filter) && (!colorFilter || (colors.get(key) ?? 'none') === colorFilter))
      .map(([key, tag]) => ({ key, tag, depth: 0 }));
    const order = new Map(sorted.map(([key], index) => [key, index]));
    const pending = sorted.filter(([, tag]) => !tag.parent).reverse().map(([key]) => ({ key, depth: 0 }));
    const visible: { key: string; tag: TagBranch; depth: number }[] = [];
    while (pending.length) {
      const { key, depth } = pending.pop()!;
      const tag = tags.get(key)!;
      visible.push({ key, tag, depth });
      if (!collapsed.has(key)) {
        const children = tag.children.slice().sort((a, b) => order.get(b)! - order.get(a)!);
        for (const child of children) pending.push({ key: child, depth: depth + 1 });
      }
    }
    return visible;
  });

  function toggleSelection(key: string) {
    const next = new Set(checked);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    checked = next;
  }

  function rowLabel(key: string, { name, paths }: TagBranch) {
    const label = paths.size === 1 ? t('#{tag}, 1 note', { tag: name }) : t('#{tag}, {count} notes', { tag: name, count: paths.size });
    const color = colors.get(key);
    return color ? t('{label} · {color}', { label, color: colorNames[color] }) : label;
  }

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
    onmenu(event, tag.name, filtering || !siblings.length ? [] : [
      { label: t('Expand branches at this level'), disabled: siblings.every((key) => !collapsed.has(key)), run: () => setCollapsed(siblings, false) },
      { label: t('Collapse branches at this level'), disabled: siblings.every((key) => collapsed.has(key)), run: () => setCollapsed(siblings, true) },
    ]);
  }

  function dragOver(event: DragEvent) {
    if (selecting || !canRename || disabled || !event.dataTransfer?.types.includes(tagDragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }

  function drop(event: DragEvent, tag: TagBranch) {
    if (selecting || !canRename || disabled || !event.dataTransfer?.types.includes(tagDragType)) return;
    event.preventDefault();
    const source = tagName(event.dataTransfer.getData(tagDragType));
    if (!source || !projectTags.has(tagKey(source)) || tagInBranch(tagKey(tag.name), tagKey(source))) return;
    const leaf = source.slice(source.lastIndexOf('/') + 1);
    onrename(source, `${tag.name}/${leaf}`);
  }
</script>

{#snippet swatch(key: string)}
  {@const color = colors.get(key)}
  {#if color}<span class="tag-swatch" style:background={tagColors[color]} title={colorNames[color]} aria-hidden="true"></span>{/if}
{/snippet}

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
    {@render swatch(tagKey(selected))}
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
  <div class="tag-controls">
    <label>{t('Sort tags')}
      <select bind:value={sort}>
        <option value="name">{t('Name')}</option>
        <option value="usage">{t('Most used')}</option>
        <option value="recent">{t('Last used')}</option>
      </select>
    </label>
    <label>{t('Filter by color')}
      <select bind:value={colorFilter}>
        <option value="">{t('All colors')}</option>
        <option value="none">{t('No color')}</option>
        {#each colorOptions as color (color)}<option value={color}>{colorNames[color]}</option>{/each}
      </select>
    </label>
    <button type="button" class="secondary" aria-pressed={selecting} disabled={disabled || !projectTags.size}
      onclick={() => { selecting = !selecting; if (!selecting) checked = new Set(); }}>{selecting ? t('Done') : t('Select tags')}</button>
  </div>
  {#if selecting}
    <div class="tag-controls tag-selection">
      <span role="status">{t('{count} selected', { count: selectedNames.length })}</span>
      <select aria-label={t('Set tag color')} disabled={disabled || !selectedNames.length} onchange={(event) => {
        const select = event.currentTarget;
        oncolor(selectedNames, select.value === 'none' ? undefined : select.value as TagColor);
        select.value = '';
      }}>
        <option value="" disabled selected>{t('Set tag color')}</option>
        <option value="none">{t('No color')}</option>
        {#each colorOptions as color (color)}<option value={color}>{colorNames[color]}</option>{/each}
      </select>
      <button type="button" class="secondary" disabled={disabled || !canRename || !selectedNames.length} onclick={() => onmove(selectedNames)}>{t('Move tags…')}</button>
      <button type="button" class="secondary" disabled={disabled || !canApply || !selectedNames.length}
        onclick={() => { if (onapply(selectedNames)) { checked = new Set(); selecting = false; } }}>{t('Apply to current note')}</button>
    </div>
  {/if}
  {#if matches.length}
    <div class="tag-list">
      {#each matches as { key, tag, depth } (key)}
        <div class="tag-branch" style:padding-inline-start={`${Math.min(depth, 8) * 12}px`}>
          {#if !filtering && tag.children.length}
            <button class="icon-button small" aria-expanded={!collapsed.has(key)}
              aria-label={t('{action} #{tag}', { action: collapsed.has(key) ? t('Expand') : t('Collapse'), tag: tag.name })} onclick={() => setCollapsed([key], !collapsed.has(key))}>
              {#if collapsed.has(key)}<ChevronRight size={14} />{:else}<ChevronDown size={14} />{/if}
            </button>
          {/if}
          {#if selecting}
            <input type="checkbox" checked={checked.has(key)} aria-label={t('Select #{tag}', { tag: tag.name })} onchange={() => toggleSelection(key)} />
          {/if}
          <button class="tree-row tag-branch-label" title={`#${tag.name}`} aria-label={rowLabel(key, tag)}
            onclick={(event) => selecting ? toggleSelection(key) : event.altKey ? onpage(tag.name) : onselect(tag.name)} oncontextmenu={(event) => menu(event, tag)}
            draggable={!selecting} ondragstart={(event) => dragTag(event, tag.name)} ondragover={dragOver} ondrop={(event) => drop(event, tag)}>
            <span class="tag-name">{@render swatch(key)}<span>#{depth ? tag.name.slice(tag.name.lastIndexOf('/') + 1) : tag.name}</span></span><small>{tag.paths.size}</small>
          </button>
          <button class="icon-button small" aria-label={t('Actions for #{tag}', { tag: tag.name })} title={t('Actions for #{tag}', { tag: tag.name })} {disabled}
            onclick={(event) => menu(event, tag)}><Ellipsis size={15} /></button>
        </div>
      {/each}
    </div>
  {:else}
    <p class="muted tree-empty">{indexing ? t('Indexing tags…') : filtering ? t('No matching tags.') : t('No tags in {scope}.', { scope: scopeLabel })}</p>
  {/if}
{/if}

<style>
  .tag-search-scope { display: flex; align-items: center; gap: 8px; padding: 6px 8px 0; white-space: nowrap; }
  .tag-search-scope select { flex: 1; min-width: 0; padding: 5px 7px; border: 1px solid var(--line); border-radius: 5px; background: var(--field); }
  .tag-branch { display: flex; min-width: 0; align-items: center; }
  .tag-branch-label { flex: 1; min-width: 0; }
  .tag-controls { display: flex; align-items: end; flex-wrap: wrap; gap: 5px; padding: 0 8px 6px; }
  .tag-controls label { display: grid; flex: 1; gap: 3px; min-width: 0; }
  .tag-controls select { min-width: 0; padding: 4px; border: 1px solid var(--line); border-radius: 5px; background: var(--field); }
  .tag-selection { align-items: center; }
  .tag-name { display: flex; align-items: center; gap: 5px; min-width: 0; }
  .tag-name > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .tag-swatch { flex: none; width: 9px; height: 9px; border-radius: 50%; }
</style>
