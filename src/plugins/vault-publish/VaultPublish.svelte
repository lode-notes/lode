<script lang="ts">
  import { onDestroy, onMount, untrack } from 'svelte';
  import { mobileApp } from '../../lib/mobile';
  import type { DesktopVault } from '../../lib/vault';
  import { message } from '../../lib/workspace.svelte';
  import type { Workspace } from '../../lib/workspace.svelte';
  import type { PublishProfile } from '../../lib/built-in-settings';
  import { saveSite } from './export';
  import { buildSite } from './site';
  import type { PublishedSite } from './site';

  let { model, vault, initialNote, profiles = [] }: {
    model: Workspace; vault: DesktopVault; initialNote?: string; profiles?: PublishProfile[];
  } = $props();
  const maxNoteBytes = 4 * 1024 * 1024;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const controller = new AbortController();
  const { signal } = controller;
  onDestroy(() => controller.abort());

  let title = $state('');
  let query = $state('');
  let selection = $state.raw(untrack(() => new Set(initialNote ? [initialNote] : [])));
  let includeImages = $state(true);
  let busy = $state<'prepare' | 'write'>();
  let review = $state.raw<PublishedSite>();
  let output = $state('');
  let error = $state('');
  const visible = $derived(model.notes.filter(({ path }) => path.toLowerCase().includes(query.trim().toLowerCase())));
  const selected = $derived(model.notes.filter(({ path }) => selection.has(path)).map(({ path }) => path));

  function select(paths: string[], checked: boolean) {
    const next = new Set(selection);
    for (const path of paths) {
      if (checked) next.add(path);
      else next.delete(path);
    }
    selection = next;
  }

  function applyProfile(profile: PublishProfile) {
    title = profile.title;
    includeImages = profile.images;
    selection = new Set(profile.notes);
    query = '';
    error = '';
  }

  onMount(() => { if (initialNote) void prepare(); });

  async function prepare(event?: SubmitEvent) {
    event?.preventDefault();
    if (busy || !selected.length || model.vault !== vault) return;
    busy = 'prepare';
    error = '';
    output = '';
    const paths = selected;
    try {
      if (!await model.flush()) throw new Error('Resolve unsaved note changes before preparing the export.');
      signal.throwIfAborted();
      if (model.vault !== vault) throw new Error('The project changed. Open Project Publish again.');
      review = await buildSite({
        title: title.trim() || vault.name,
        paths,
        resolver: model.resolver,
        includeImages,
        signal,
        readNote: async (path) => {
          try {
            return decoder.decode(await vault.readAttachmentWithin(path, maxNoteBytes, signal));
          } catch (error) {
            throw new Error(`Could not read “${path}”. ${message(error)}`);
          }
        },
      });
    } catch (failure) {
      if (!signal.aborted) error = message(failure);
    } finally {
      busy = undefined;
    }
  }

  async function write() {
    if (!review || busy || output || model.vault !== vault) return;
    busy = 'write';
    error = '';
    try {
      output = await saveSite(review, vault, signal) ?? '';
    } catch (failure) {
      if (!signal.aborted) error = message(failure);
    } finally {
      busy = undefined;
    }
  }
</script>

{#if review}
  <div class="modal-form" aria-busy={!!busy}>
    {#if output}
      <p role="status"><strong>Website exported.</strong> {mobileApp ? 'Unzip it, then open the homepage or upload the whole site to your static host.' : 'Open index.html or upload the whole folder to your static host.'}</p>
      <p class="export-path"><code>{output}</code></p>
    {:else}
      <p>Ready to export <strong>{review.notes.length} {review.notes.length === 1 ? 'note' : 'notes'}</strong> and <strong>{review.images.size} {review.images.size === 1 ? 'image' : 'images'}</strong>.</p>
      <details>
        <summary>Notes included in the export</summary>
        <ul>{#each review.notes as path}<li>{path}</li>{/each}</ul>
      </details>
      {#if review.excluded.length}
        <details>
          <summary>{review.excluded.length} {review.excluded.length === 1 ? 'note marked' : 'notes marked'} <code>publish: false</code></summary>
          <ul>{#each review.excluded as path}<li>{path}</li>{/each}</ul>
        </details>
      {/if}
      {#if review.images.size}
        <details>
          <summary>Images included in the export</summary>
          <ul>{#each review.images.keys() as path}<li>{path}</li>{/each}</ul>
        </details>
      {/if}
      <p class="muted">{mobileApp ? 'The website will be saved as a ZIP.' : 'Choose where to create the site folder.'}</p>
    {/if}
    {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
    <div class="publish-actions">
      <button type="button" class="secondary" disabled={!!busy} onclick={() => { review = undefined; error = ''; }}>{output ? 'Change selection' : 'Back to selection'}</button>
      {#if !output}<button type="button" class="primary" disabled={!!busy} onclick={write}>{busy ? 'Exporting…' : mobileApp ? 'Export website ZIP' : 'Export website'}</button>{/if}
    </div>
  </div>
{:else}
  <form class="modal-form" aria-busy={!!busy} onsubmit={prepare}>
    {#if profiles.length}
      <label>Export profile <select value="" disabled={!!busy} onchange={(event) => {
        const profile = profiles.find(({ name }) => name === event.currentTarget.value);
        if (profile) applyProfile(profile);
        event.currentTarget.value = '';
      }}>
        <option value="" disabled>Choose export profile</option>
        {#each profiles as profile (profile.name)}<option value={profile.name}>{profile.name}</option>{/each}
      </select></label>
    {/if}
    <label for="publish-title">Website title</label>
    <input id="publish-title" type="text" placeholder={vault.name} bind:value={title} maxlength="160" disabled={!!busy} />
    <label for="publish-filter">Find notes to include</label>
    <input id="publish-filter" type="search" bind:value={query} disabled={!!busy} />
    <fieldset class="publish-selection" disabled={!!busy}>
      <legend>Notes to publish</legend>
      <div class="publish-actions">
        <button type="button" class="secondary" disabled={!visible.length} onclick={() => select(visible.map(({ path }) => path), true)}>Select shown</button>
        <button type="button" class="secondary" disabled={!selected.length} onclick={() => { selection = new Set(); }}>Clear selection</button>
        <span role="status">{selected.length} selected</span>
      </div>
      {#if visible.length}
        <ul class="publish-list">
          {#each visible as { path } (path)}
            <li><label><input type="checkbox" checked={selection.has(path)} onchange={(event) => select([path], event.currentTarget.checked)} /> <span>{path}</span></label></li>
          {/each}
        </ul>
      {:else}
        <p class="muted">No notes match.</p>
      {/if}
    </fieldset>
    <label class="publish-option"><input type="checkbox" bind:checked={includeImages} disabled={!!busy} /> Include referenced local images</label>
    <p class="muted">The export skips notes marked <code>publish: false</code>.</p>
    {#if error}<p class="modal-error" role="alert">{error}</p>{/if}
    <button class="primary" type="submit" disabled={!!busy || !selected.length}>{busy ? 'Preparing…' : 'Review export'}</button>
  </form>
{/if}

<style>
  .publish-actions { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
  .publish-actions span { color: var(--muted); font-size: .85rem; }
  .publish-selection { border: 1px solid var(--line); border-radius: 6px; min-width: 0; margin: 0; }
  .publish-list { max-height: 32vh; overflow: auto; padding: 0; list-style: none; margin: 8px 0 0; }
  .publish-list label, .publish-option { display: flex; align-items: baseline; gap: 8px; padding-block: 3px; }
  .publish-list span, .export-path { min-width: 0; overflow-wrap: anywhere; }
</style>
