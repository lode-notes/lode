<script lang="ts">
  import { untrack } from 'svelte';
  import { fileName } from '../../lib/paths';
  import type { ReadingHighlightSession } from './session.svelte';

  let { session, onopen }: { session: ReadingHighlightSession; onopen?: (path: string) => void } = $props();
  let folder = $state(untrack(() => session.folder || session.suggestedFolder));
  let destination = $state(untrack(() => session.destination));
  let error = $state('');
  let configuring = $state(false);

  async function watch(event: SubmitEvent) {
    event.preventDefault();
    configuring = true;
    error = '';
    try { await session.watch(folder); folder = session.folder; }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
    finally { configuring = false; }
  }

  function stop() {
    error = '';
    try { session.unwatch(); }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }

  function saveDestination(event: SubmitEvent) {
    event.preventDefault();
    error = '';
    try { session.setPreferences(destination, session.paused); destination = session.destination; }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }

  function togglePause() {
    error = '';
    try { session.setPreferences(session.destination, !session.paused); }
    catch (failure) { error = failure instanceof Error ? failure.message : String(failure); }
  }
</script>

<div class="modal-form">
  <p>Put KOReader JSON exports in a project folder. While the project is open, highlights sync to <strong>{session.destination}</strong>.</p>
  {#if !onopen}
    <form onsubmit={saveDestination}>
      <label>Destination folder <input bind:value={destination} required maxlength="240" /></label>
      <button class="secondary" type="submit" disabled={!destination.trim()}>Save destination</button>
    </form>
  {/if}
  <form onsubmit={watch}>
    <label>Export folder <input bind:value={folder} placeholder="Project-relative path" required disabled={configuring} /></label>
    <div class="actions">
      <button class="primary" type="submit" disabled={configuring || !folder.trim()}>{session.folder ? 'Update folder' : 'Watch folder'}</button>
      {#if session.folder}
        <button class="secondary" type="button" disabled={configuring || session.scanning || session.paused} onclick={() => session.scan(true)}>Sync now</button>
        <button class="secondary" type="button" disabled={configuring} onclick={togglePause}>{session.paused ? 'Resume watching' : 'Pause watching'}</button>
        <button class="secondary" type="button" disabled={configuring} onclick={stop}>Stop watching</button>
      {/if}
    </div>
  </form>
  {#if error || session.error}<p class="modal-error" role="alert">{error || session.error}</p>{/if}
  {#if session.folder}
    <p class="muted" role="status">
      Watching <strong>{session.folder}</strong>.
      {#if session.paused}Paused.
      {:else if session.scanning}Checking exports…
      {:else if session.settling}Waiting for {session.settling} new or changed {session.settling === 1 ? 'export' : 'exports'} to settle.
      {:else if session.exports === 0}No JSON exports found.
      {:else if session.issues.length}Could not sync {session.issues.length} of {session.exports} exports.
      {:else}{session.exports} {session.exports === 1 ? 'export' : 'exports'} up to date.
      {/if}
    </p>
    {#if session.issues.length}
      <ul aria-label="Export errors" class="issues">
        {#each session.issues.slice(0, 12) as issue (issue.path)}
          <li><strong>{fileName(issue.path)}</strong>: {issue.error}</li>
        {/each}
      </ul>
    {/if}
  {/if}
  {#if onopen && session.recent.length}
    <ul aria-label="Recently updated notes">
      {#each session.recent as note (note.path)}
        <li><button class="secondary" type="button" onclick={() => onopen?.(note.path)}>{note.title}</button>
          <span class="muted">{note.added} {note.added === 1 ? 'highlight' : 'highlights'} added</span></li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  form, label { display: grid; gap: 6px; }
  .actions, li { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
  ul { display: grid; gap: 6px; padding: 0; margin: 0; list-style: none; }
  .issues li { display: block; overflow-wrap: anywhere; }
  button { overflow-wrap: anywhere; min-width: 0; }
</style>
