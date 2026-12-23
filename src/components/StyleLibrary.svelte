<script lang="ts">
  import { isTauri } from '@tauri-apps/api/core';
  import { tick } from 'svelte';
  import { mobileApp } from '../lib/mobile';
  import { decodeLocalStyle, libraryLimit, makeSnippet, pickStyleFile } from '../lib/style-library';
  import type { CssSnippet, InstalledStyle, StylePackage } from '../lib/style-library';
  import type { StyleManager } from '../lib/style-manager.svelte';
  import type { ThemeMode } from '../lib/theme';
  import CommunityThemes from './CommunityThemes.svelte';
  import SettingsBackButton from './SettingsBackButton.svelte';

  let { manager, mode, selected, onselect }: {
    manager: StyleManager; mode: ThemeMode; selected?: string; onselect: (theme: StylePackage) => void;
  } = $props();
  const desktop = isTauri();
  let browsing = $state(false);
  let browseButton = $state<HTMLButtonElement>();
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

  async function backToThemes() {
    browsing = false;
    await tick();
    browseButton?.focus();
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

{#if browsing}
  <CommunityThemes {manager} onback={backToThemes} />
{:else}
<fieldset class="palette-group">
  <legend>Installed CSS themes</legend>
  <div class="style-actions">
    {#if desktop}
      <button class="secondary" bind:this={browseButton} onclick={() => browsing = true}>Browse community themes</button>
    {/if}
    <button class="secondary" disabled={!manager.ready || manager.busy} onclick={() => manager.action(importTheme)}>Install from file</button>
    <button class="secondary" disabled={manager.safe || manager.suspended} onclick={() => manager.reset()}>Pause custom styles</button>
  </div>
  {#each manager.library.installed as item (item.current.theme.id)}
    {@const theme = item.current.theme}
    {@const active = selected === theme.id && theme.modes.includes(mode) && !manager.suspended && !manager.watch && !manager.safe}
    <div class="style-entry">
      <strong>{theme.name} <small class="muted">{theme.version} · {theme.author}</small></strong>
      <p class="muted">{theme.description} · {theme.modes.join(' / ')}{item.current.origin ? item.current.origin.tier === 'sanitized' ? ' · Sanitized' : ' · Advanced' : ''}</p>
      {#if theme.image}<img class="style-screenshot" src={theme.image} alt={`${theme.name} screenshot`} loading="lazy" />{/if}
      <div class="style-actions">
        <button class="secondary" disabled={manager.safe || manager.busy || active}
          onclick={() => onselect(theme)}>{active ? 'Selected' : 'Use theme'}</button>
        {#if item.previous}
          <button class="secondary" disabled={manager.busy} onclick={() => manager.action(() => rollback(item))}>Restore {item.previous.theme.version}</button>
        {/if}
        <button class="secondary" disabled={manager.busy} onclick={() => manager.action(async () => {
          await manager.save({ ...manager.library, installed: manager.library.installed.filter((old) => old !== item) });
        })}>Remove</button>
      </div>
    </div>
  {:else}
    <p class="muted">Install a <code>.css</code> or <code>.lode-theme</code> file.</p>
  {/each}
</fieldset>

<fieldset class="palette-group">
  <legend>CSS snippets</legend>
  <p class="muted">Snippets apply in this order, before shared Style settings.</p>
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
{/if}

<style>
  .style-actions { display: flex; flex-wrap: wrap; align-items: center; gap: .4rem; }
  .style-entry { display: grid; gap: .35rem; border-block-start: 1px solid var(--line); padding-block: .65rem; }
  .style-entry p { margin: 0; }
  .style-entry small { font-weight: 400; margin-inline-start: .3em; }
  .style-screenshot { max-width: 100%; max-height: 15rem; object-fit: contain; object-position: left; }
  .style-editor { display: grid; gap: .5rem; padding-block: .55rem; }
  .style-editor label { display: grid; gap: .25rem; }
  .style-editor textarea { resize: vertical; font-family: var(--mono); }
</style>
