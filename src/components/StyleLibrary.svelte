<script lang="ts">
  import { isTauri } from '@tauri-apps/api/core';
  import { mobileApp } from '../lib/mobile';
  import { referenceThemes } from '../lib/reference-themes';
  import { browseStyleCatalog, compareStyleVersions, decodeLocalStyle, downloadStyle, libraryLimit, makeSnippet, pickStyleFile } from '../lib/style-library';
  import type { CatalogView, CssSnippet, InstalledStyle, StylePackage } from '../lib/style-library';
  import type { StyleManager } from '../lib/style-manager.svelte';
  import type { ThemeMode } from '../lib/theme';
  import SettingsBackButton from './SettingsBackButton.svelte';

  let { manager, mode, selected, onselect }: {
    manager: StyleManager; mode: ThemeMode; selected?: string; onselect: (theme: StylePackage) => void;
  } = $props();
  const desktop = isTauri();
  const repoKey = 'lode.theme-catalog';
  function savedRepo() { try { return localStorage.getItem(repoKey) ?? ''; } catch { return ''; } }
  let repository = $state(savedRepo());
  let catalog = $state.raw<CatalogView>();
  let search = $state('');
  const matches = $derived(catalog?.themes.filter((entry) => `${entry.name} ${entry.author} ${entry.description}`.toLowerCase().includes(search.trim().toLowerCase())) ?? []);
  let snippet = $state.raw<CssSnippet>();
  let editing = $state(false);
  let snippetName = $state('');
  let snippetCss = $state('');
  let snippetTrigger: HTMLButtonElement;

  function editSnippet(trigger: HTMLButtonElement, item?: CssSnippet) {
    snippetTrigger = trigger;
    snippet = item;
    snippetName = item?.name ?? '';
    snippetCss = item?.css ?? '';
    editing = true;
  }

  function backToSnippets() {
    editing = false;
    snippetTrigger.focus();
  }

  async function saveSnippet() {
    if (!snippet && manager.library.snippets.length >= libraryLimit) throw new Error('Remove a CSS snippet before adding more.');
    const item = makeSnippet(snippetName, snippetCss, snippet);
    await updateSnippets(snippet ? manager.library.snippets.map((old) => old.id === item.id ? item : old) : [...manager.library.snippets, item]);
    editing = false;
  }

  function updateSnippets(snippets: CssSnippet[]) { return manager.save({ ...manager.library, snippets }); }

  async function moveSnippet(index: number, delta: number) {
    const items = [...manager.library.snippets];
    if (index + delta < 0 || index + delta >= items.length) return;
    [items[index], items[index + delta]] = [items[index + delta], items[index]];
    await updateSnippets(items);
  }

  async function importTheme() {
    const file = await pickStyleFile('theme');
    if (file) await manager.install({ theme: decodeLocalStyle(file.name, file.text) });
  }

  async function importSnippet() {
    const file = await pickStyleFile('snippet');
    if (!file) return;
    if (manager.library.snippets.length >= libraryLimit) throw new Error('Remove a CSS snippet before adding more.');
    await updateSnippets([...manager.library.snippets, makeSnippet(file.name, file.text)]);
  }

  async function refresh() {
    const next = await browseStyleCatalog(repository);
    catalog = next;
    repository = next.repository;
    try { localStorage.setItem(repoKey, repository); } catch { /* Catalog is still available in this session. */ }
  }

  async function rollback(item: InstalledStyle) {
    const previous = item.previous;
    if (!previous) return;
    await manager.save({ ...manager.library, installed: manager.library.installed.map((old) => old === item ? { current: previous, previous: item.current } : old) });
    manager.status = `${previous.theme.name} ${previous.theme.version} restored.`;
  }
</script>

{#if !manager.ready}<p class="muted" role="status">Opening the theme library…</p>{/if}
{#if manager.safe}<p role="status">CSS themes and snippets are paused in safe mode.</p>
{:else if manager.suspended}
  <p role="status">CSS themes and snippets paused. Selections saved.</p>
  <button class="secondary" onclick={() => manager.resume()}>Resume custom styles</button>
{/if}
{#if manager.error}<p class="modal-error" role="alert">{manager.error}</p>{/if}
{#if manager.status}<p class="muted" role="status">{manager.status}</p>{/if}

<fieldset class="palette-group">
  <legend>Installed CSS themes</legend>
  <div class="style-actions">
    <button class="secondary" disabled={!manager.ready || manager.busy} onclick={() => manager.action(importTheme)}>Install from file</button>
    <button class="secondary" disabled={manager.safe || manager.suspended} onclick={() => manager.reset()}>Pause custom styles</button>
  </div>
  {#each manager.library.installed as item (item.current.theme.id)}
    {@const theme = item.current.theme}
    {@const bundled = referenceThemes.find(({ id }) => id === theme.id)}
    {@const active = selected === theme.id && theme.modes.includes(mode) && !manager.suspended && !manager.watch && !manager.safe}
    <div class="style-entry">
      <strong>{theme.name} <small class="muted">{theme.version} · {theme.author}{bundled ? ' · installed copy' : ''}</small></strong>
      <p class="muted">{theme.description} · {theme.modes.join(' / ')}</p>
      {#if theme.image}<img class="style-screenshot" src={theme.image} alt={`${theme.name} screenshot`} loading="lazy" />{/if}
      <div class="style-actions">
        {#if !bundled}
          <button class="secondary" disabled={manager.safe || manager.busy || active}
            onclick={() => onselect(theme)}>{active ? 'Selected' : 'Use theme'}</button>
        {/if}
        {#if item.previous}
          <button class="secondary" disabled={manager.busy} onclick={() => manager.action(() => rollback(item))}>Restore {item.previous.theme.version}</button>
        {/if}
        <button class="secondary" disabled={manager.busy} onclick={() => manager.action(async () => {
          await manager.save({ ...manager.library, installed: manager.library.installed.filter((old) => old !== item) });
        })}>{bundled ? 'Restore bundled version' : 'Remove'}</button>
      </div>
    </div>
  {:else}
    <p class="muted">Install a <code>.css</code> or <code>.lode-theme</code> file.</p>
  {/each}
</fieldset>

{#if desktop}
<fieldset class="palette-group">
  <legend>Browse themes</legend>
    <form class="style-catalog" onsubmit={(event) => { event.preventDefault(); void manager.action(refresh); }}>
      <label>GitHub theme catalog<input bind:value={repository} maxlength="140" placeholder="owner/repository" /></label>
      <button class="secondary" disabled={!manager.ready || manager.busy}>Refresh / check for updates</button>
    </form>
    {#if catalog}
      <label class="style-catalog-search">Search {catalog.repository}<input type="search" bind:value={search} /></label>
      {#if catalog.stale}<p class="muted" role="status">Showing the saved catalog. Refresh when GitHub is available.</p>{/if}
      {#each matches as entry (entry.id)}
        {@const installed = manager.library.installed.find(({ current }) => current.theme.id === entry.id)?.current}
        {@const review = !!installed && compareStyleVersions(entry.version, installed.theme.version) === 0 && installed.origin?.sha256 !== entry.sha256}
        {@const newer = !!installed && compareStyleVersions(entry.version, installed.theme.version) > 0}
        {@const sameSource = !!installed && installed.origin?.repository === catalog.repository && installed.origin?.source === entry.repository}
        <div class="style-entry">
          <strong>{entry.name} <small class="muted">{entry.version} · {entry.author}</small></strong>
          <p class="muted">{entry.description}</p>
          <button class="secondary" disabled={manager.busy || (!!installed && (!sameSource || (!review && !newer)))}
            onclick={() => manager.action(async () => manager.install(await downloadStyle(catalog!.repository, entry)))}>
            {installed ? !sameSource ? 'Installed from another source' : newer ? `Update to ${entry.version}` : review ? `Reinstall ${entry.version}` : 'Installed' : 'Download theme'}
          </button>
        </div>
      {:else}<p class="muted">No matching themes.</p>{/each}
    {/if}
</fieldset>
{/if}

<fieldset class="palette-group">
  <legend>CSS snippets</legend>
  <p class="muted">Snippets apply in this order, after theme and appearance settings.</p>
  <div class="style-actions">
    <button class="secondary" disabled={!manager.ready || manager.busy} onclick={(event) => editSnippet(event.currentTarget)}>New snippet</button>
    <button class="secondary" disabled={!manager.ready || manager.busy} onclick={() => manager.action(importSnippet)}>Import snippet</button>
  </div>
  {#each manager.library.snippets as item, index (item.id)}
    <div class="style-entry">
      <label class="check-label"><input type="checkbox" checked={item.enabled} disabled={manager.busy} onchange={() => manager.action(() =>
        updateSnippets(manager.library.snippets.map((old) => old.id === item.id ? { ...item, enabled: !item.enabled } : old)))} /> {item.name}</label>
      <div class="style-actions">
        <button class="secondary" disabled={manager.busy} onclick={(event) => editSnippet(event.currentTarget, item)}>Edit</button>
        <button class="secondary" disabled={manager.busy || index === 0} aria-label={`Move ${item.name} earlier`} onclick={() => manager.action(() => moveSnippet(index, -1))}>↑</button>
        <button class="secondary" disabled={manager.busy || index === manager.library.snippets.length - 1} aria-label={`Move ${item.name} later`} onclick={() => manager.action(() => moveSnippet(index, 1))}>↓</button>
        <button class="secondary" disabled={manager.busy} onclick={() => manager.action(async () => {
          await updateSnippets(manager.library.snippets.filter((old) => old.id !== item.id));
          if (snippet?.id === item.id) editing = false;
        })}>Remove</button>
      </div>
    </div>
  {/each}
  {#if editing}
    <form class="style-editor" onsubmit={(event) => { event.preventDefault(); void manager.action(saveSnippet); }}>
      <label>Snippet name<input bind:value={snippetName} maxlength="80" required /></label>
      <label>CSS<textarea spellcheck="false" bind:value={snippetCss} rows="8" placeholder={':root { --accent: #5688cc; }'}></textarea></label>
      <div class="style-actions">
        <button class="secondary" disabled={manager.busy}>Save snippet</button>
        <SettingsBackButton label="Back to snippets" disabled={manager.busy} onclick={backToSnippets} />
      </div>
    </form>
  {/if}
</fieldset>

<fieldset class="palette-group">
  <legend>Theme development</legend>
  <p class="muted">Watch a local stylesheet for live updates. Press <kbd>Ctrl</kbd> / <kbd>⌘</kbd> + <kbd>Shift</kbd> + <kbd>F12</kbd> to pause custom styles.</p>
  {#if desktop && !mobileApp}
    <div class="style-actions">
      <button class="secondary" disabled={!manager.ready || manager.busy || manager.safe} onclick={() => manager.action(() => manager.startWatch())}>Watch CSS or theme package</button>
      {#if manager.watch}
        <button class="secondary" onclick={() => manager.reloadWatch(true)}>Reload now</button>
        <button class="secondary" onclick={() => manager.stopWatch()}>Stop watching</button>
      {/if}
    </div>
    {#if manager.watch}<p role="status">Watching {manager.watch.name}{manager.watch.theme.modes.includes(mode) ? '' : ` · switch to ${manager.watch.theme.modes.join(' or ')} mode to see it.`}</p>{/if}
    {#if manager.watchError}<p class="modal-error" role="alert">{manager.watchError}</p>{/if}
  {:else}<p class="muted">Live updates need the desktop app. Here, reimport the saved file.</p>{/if}
</fieldset>

<style>
  .style-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; }
  .style-entry { display: grid; gap: .35rem; border-block-start: 1px solid var(--line); padding-block: .65rem; }
  .style-entry p { margin: 0; }
  .style-entry > button { justify-self: start; }
  .style-entry small { font-weight: 400; margin-inline-start: .3em; }
  .style-screenshot { max-width: 100%; max-height: 15rem; object-fit: contain; object-position: left; }
  .style-catalog, .style-catalog-search, .style-editor { display: grid; gap: .5rem; padding-block: .55rem; }
  .style-catalog label, .style-editor label { display: grid; gap: .25rem; }
  .style-catalog button { justify-self: start; }
  .style-catalog-search { display: grid; }
  .style-editor textarea { resize: vertical; font-family: var(--mono); }
</style>
