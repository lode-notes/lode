<script lang="ts">
  import { tick } from 'svelte';
  import Folder from '@lucide/svelte/icons/folder';
  import FileText from '@lucide/svelte/icons/file-text';
  import Pencil from '@lucide/svelte/icons/pencil';
  import { t } from '../lib/i18n.svelte';
  import { fileName, parentPath, safeRelative } from '../lib/paths';
  import type { VaultEntry } from '../lib/vault';

  let { entries, activePath, rootName, disabled, ongo }: {
    entries: readonly VaultEntry[];
    activePath: string;
    rootName: string;
    disabled: boolean;
    ongo: (entry: VaultEntry) => void;
  } = $props();

  const id = $props.id();
  const root: VaultEntry = { path: '', kind: 'folder' };
  const limit = 20;
  let location = $state<{ folder: string; active: string }>();
  let mode = $state<'path' | 'siblings'>();
  let query = $state('');
  let index = $state(-1);
  let input: HTMLInputElement | undefined = $state();
  let edit: HTMLButtonElement | undefined = $state();
  let list: HTMLDivElement | undefined = $state();

  const folder = $derived.by(() => {
    const path = location?.active === activePath ? location.folder : parentPath(activePath);
    return path && entries.some((entry) => entry.kind === 'folder' && entry.path === path) ? path : '';
  });
  const crumbs = $derived(folder ? folder.split('/').map((name, index, parts) =>
    ({ name, path: parts.slice(0, index + 1).join('/') })) : []);

  $effect(() => {
    if (location && location.active !== activePath) location = undefined;
    if (disabled) mode = undefined;
  });

  const address = $derived(query.replaceAll('\\', '/'));
  const path = $derived(address.replace(/^\//, '').replace(/\/$/, ''));
  const matches = $derived.by(() => {
    if (!mode || (address !== '' && address !== '/' && !safeRelative(path))) return [];
    const siblings = mode === 'siblings';
    const term = path.toLowerCase();
    const prefix = address.replace(/^\//, '').toLowerCase();
    const byName = !address.includes('/');
    const directory = !siblings && (!address || address.endsWith('/'));
    const parent = parentPath(folder);
    const paths: VaultEntry[] = [];
    const names: VaultEntry[] = [];
    let exact = !siblings && address === '/' ? root : undefined;

    for (const entry of entries) {
      if (siblings && (!folder || entry.kind !== 'folder' || entry.path === folder || parentPath(entry.path) !== parent)) continue;
      const value = entry.path.toLowerCase();
      if ((!directory || entry.kind === 'folder') && (entry.path === path || (!exact && value === term))) exact = entry;
      if (directory ? parentPath(value) === term : value.startsWith(prefix)) {
        if (paths.length < limit) paths.push(entry);
      } else if (byName && fileName(value).startsWith(prefix) && names.length < limit) names.push(entry);
    }
    const suggestions = [...paths, ...names];
    return (exact ? [exact, ...suggestions.filter((entry) => entry !== exact)] : suggestions).slice(0, limit);
  });
  const active = $derived(Math.min(index, matches.length - 1));

  export async function start(siblings = false) {
    if (disabled) return;
    mode = siblings ? 'siblings' : 'path';
    query = siblings ? '' : folder ? `/${folder}/` : '/';
    index = -1;
    await tick();
    input?.focus();
    input?.select();
  }

  function go(entry: VaultEntry) {
    if (disabled) return;
    mode = undefined;
    location = entry.kind === 'folder' ? { folder: entry.path, active: activePath } : undefined;
    ongo(entry);
  }

  async function onkey(event: KeyboardEvent) {
    if (event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    switch (event.key) {
      case 'Escape':
        event.preventDefault();
        event.stopPropagation();
        mode = undefined;
        await tick();
        edit?.focus();
        break;
      case 'ArrowDown':
      case 'ArrowUp':
        if (!matches.length) return;
        event.preventDefault();
        index = event.key === 'ArrowDown'
          ? (active + 1) % matches.length
          : (active <= 0 ? matches.length - 1 : active - 1);
        await tick();
        list?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
        break;
      case 'Enter':
        event.preventDefault();
        if (matches.length) go(matches[Math.max(0, active)]);
        break;
    }
  }
</script>

<div class="project-path-bar">
  {#if mode}
    <input bind:this={input} bind:value={query} oninput={() => index = -1}
      role="combobox" aria-label={mode === 'siblings' ? t('Jump to sibling folder') : t('Go to project path')}
      aria-autocomplete="list" aria-expanded={matches.length > 0} aria-controls={matches.length ? `${id}-results` : undefined}
      aria-activedescendant={active >= 0 ? `${id}-${active}` : undefined}
      dir="ltr" autocomplete="off" autocapitalize="off" enterkeyhint="go" spellcheck={false}
      placeholder={mode === 'siblings' ? t('Type a sibling folder…') : t('Type a project path…')}
      onkeydown={onkey} onblur={() => mode = undefined} />
    {#if matches.length}
      <div class="path-results" role="listbox" id={`${id}-results`} aria-label={t('Matching project paths')} bind:this={list}>
        {#each matches as entry, option (entry.path)}
          <button type="button" role="option" id={`${id}-${option}`} tabindex="-1" aria-selected={option === active}
            title={entry.path || rootName} onmousedown={(event) => event.preventDefault()} onclick={() => go(entry)}>
            {#if entry.kind === 'folder'}<Folder size={14} />{:else}<FileText size={14} />{/if}
            <span>{entry.path ? `/${entry.path}${entry.kind === 'folder' ? '/' : ''}` : rootName}</span>
          </button>
        {/each}
      </div>
    {:else}
      <div class="path-empty" role="status">{mode === 'siblings' ? t('No matching sibling folders.') : t('No matching project paths.')}</div>
    {/if}
  {:else}
    <div class="path-row">
      <nav aria-label={t('Project path')}>
        <button type="button" {disabled} title={rootName} aria-current={!folder ? 'location' : undefined} onclick={() => go(root)}>{rootName}</button>
        {#each crumbs as crumb (crumb.path)}
          <span aria-hidden="true">/</span>
          <button type="button" {disabled} title={crumb.path} aria-current={crumb.path === folder ? 'location' : undefined}
            onclick={() => go({ path: crumb.path, kind: 'folder' })}>{crumb.name}</button>
        {/each}
      </nav>
      <button type="button" class="icon-button small" bind:this={edit} {disabled} aria-label={t('Go to project path')}
        title={t('Go to project path')} onclick={() => start()}><Pencil size={14} /></button>
    </div>
  {/if}
</div>

<style>
  .project-path-bar {
    flex: none;
    padding: 4px var(--lode-tree-inset, 8px);
    font-size: .84rem;
  }
  .path-row, nav {
    display: flex;
    align-items: center;
    gap: 3px;
    min-width: 0;
  }
  nav {
    flex: 1;
    overflow-x: auto;
    white-space: nowrap;
  }
  nav button, .path-results button {
    padding: 4px;
    border-radius: var(--lode-control-radius);
  }
  nav button {
    min-width: 2em;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  nav span, .path-empty { color: var(--muted); }
  nav button[aria-current] { font-weight: 600; }
  input {
    width: 100%;
    padding: 5px 7px;
    border: 1px solid var(--line);
    border-radius: var(--lode-control-radius);
    background: var(--surface);
  }
  .path-results { max-height: 10rem; overflow: auto; }
  .path-results button {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    text-align: start;
  }
  .path-results button :global(svg) { flex: none; }
  .path-results button span {
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  button:is(:hover, [aria-selected="true"]):enabled {
    color: var(--accent);
    background: var(--highlight);
  }
  .path-empty { padding: 5px; }
</style>
