<script lang="ts">
  import { onMount } from 'svelte';
  import { parentPath, projectFileDestination } from '../lib/paths';
  import type { DesktopVault, TrashEntry } from '../lib/vault';
  import { message } from '../lib/workspace.svelte';
  import type { Workspace } from '../lib/workspace.svelte';

  let { model, vault }: { model: Workspace; vault: DesktopVault } = $props();
  let entries = $state.raw<TrashEntry[]>();
  let selected = $state<TrashEntry>();
  let filter = $state('');
  let folder = $state('');
  let name = $state('');
  let error = $state('');
  let status = $state('');
  const folders = $derived(model.entries.filter(({ kind }) => kind === 'folder').map(({ path }) => path).sort((a, b) => a.localeCompare(b)));
  const visible = $derived(entries?.filter((item) => item.stored === selected?.stored ||
    (item.original ?? item.name).toLowerCase().includes(filter.trim().toLowerCase())));
  const preview = $derived.by(() => {
    if (!selected || !name) return;
    try {
      const path = projectFileDestination(selected.name, name, folder);
      const key = path.normalize('NFC').toLowerCase();
      const reason = folder && !folders.includes(folder) ? 'Choose an existing destination folder.'
        : model.entries.some(({ path }) => path.normalize('NFC').toLowerCase() === key) ? 'That path is already in use.' : '';
      return { path, reason };
    } catch (failure) { return { path: '', reason: message(failure) }; }
  });

  onMount(async () => {
    try { entries = await vault.listTrash(); }
    catch (failure) { error = message(failure); }
  });

  function choose(entry: TrashEntry | undefined) {
    selected = entry;
    folder = entry?.original ? parentPath(entry.original) : '';
    name = entry?.name ?? '';
    error = status = '';
  }

  async function restore(event: SubmitEvent) {
    event.preventDefault();
    if (!selected || !preview?.path || preview.reason || model.busy) return;
    const { stored } = selected;
    const destination = preview.path;
    try {
      await model.restoreFromTrash(vault, stored, destination);
      entries = entries?.filter((item) => item.stored !== stored);
      choose(undefined);
      status = `Restored to ${destination}.`;
    } catch (failure) { error = message(failure); }
  }
</script>

<div class="modal-form">
  {#if !entries && !error}<p role="status">Reading Lode Trash…</p>{/if}
  {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
  {#if status}<p role="status">{status}</p>{/if}
  {#if entries?.length}
    <label>Filter Trash<input bind:value={filter} disabled={model.busy} /></label>
    <label>Trashed file<select value={selected?.stored ?? ''} disabled={model.busy} onchange={(event) => choose(entries?.find(({ stored }) => stored === event.currentTarget.value))}>
      <option value="">Choose a file</option>
      {#each visible ?? [] as item (item.stored)}
        <option value={item.stored}>{item.original ?? `${item.name} · original folder unavailable`} · {item.stored.split('/')[1].slice(0, 8)}</option>
      {/each}
    </select></label>
    {#if selected}
      <form onsubmit={restore}>
        <label>Restore to folder<select bind:value={folder} disabled={model.busy}>
          {#if folder && !folders.includes(folder)}<option value={folder}>{folder} (missing)</option>{/if}
          <option value="">Project root</option>
          {#each folders as path (path)}<option value={path}>{path}</option>{/each}
        </select></label>
        <label>Restore as<input bind:value={name} required disabled={model.busy} /></label>
        {#if preview?.path}<p>Destination <strong>{preview.path}</strong></p>{/if}
        {#if preview?.reason}<p class="muted" role="status">{preview.reason}</p>{/if}
        <button class="primary" disabled={!preview?.path || !!preview.reason || model.busy}>Restore file</button>
      </form>
    {/if}
  {:else if entries}<p>Lode Trash is empty.</p>{/if}
</div>

<style>
  form, label { display: grid; gap: 6px; min-width: 0; }
  strong { overflow-wrap: anywhere; }
</style>
