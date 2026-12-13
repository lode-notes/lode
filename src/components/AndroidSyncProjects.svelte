<script lang="ts">
  import { onMount } from 'svelte';
  import { androidSync } from '../lib/android-sync';
  import { renderMarkdown } from '../lib/markdown';

  let { generation, issue, onsync }: { generation: number; issue: string; onsync: () => void } = $props();

  type Summary = { item: string; path: string; state: 'synced' | 'queued' | 'conflict' };
  type Note = { path: string; text: string };

  let localProjects = $state<string[]>([]);
  let cloudProjects = $state<string[]>();
  let project = $state('');
  let unlockProject = $state('');
  let secret = $state('');
  let recovery = $state(false);
  let notes = $state<Summary[]>([]);
  let openNote = $state<Note>();
  let captureOpen = $state(false);
  let draft = $state('');
  let captureInput = $state<HTMLTextAreaElement>();
  let localGeneration = $state(0);
  let busy = $state(false);
  let error = $state('');
  let listError = $state('');
  let notice = $state('');

  function message(failure: unknown) {
    return typeof failure === 'string' ? failure : 'Lode Sync could not complete the request.';
  }

  async function run(task: () => Promise<void>) {
    if (busy) return;
    busy = true;
    error = notice = '';
    try { await task(); }
    catch (failure) { error = message(failure); }
    finally { busy = false; }
  }

  onMount(() => {
    void run(async () => {
      localProjects = await androidSync<string[]>({ type: 'local_projects' });
      if (localProjects.length === 1) project = localProjects[0];
    });
  });

  $effect(() => {
    const selected = project;
    generation;
    localGeneration;
    if (!selected) return;
    let stale = false;
    void androidSync<Summary[]>({ type: 'notes', project: selected }).then((saved) => {
      if (!stale) {
        notes = saved;
        listError = '';
      }
    }).catch((failure) => {
      if (!stale) listError = message(failure);
    });
    return () => { stale = true; };
  });

  $effect(() => { captureInput?.focus(); });

  function select(id: string) {
    project = id;
    notes = [];
    openNote = undefined;
    captureOpen = false;
    error = listError = notice = '';
    if (id) onsync();
  }

  function listCloud() {
    return run(async () => { cloudProjects = await androidSync<string[]>({ type: 'cloud_projects' }); });
  }

  function unlock() {
    return run(async () => {
      const id = unlockProject;
      try {
        await androidSync({ type: 'unlock', project: id, secret, recovery });
      } finally {
        secret = '';
      }
      localProjects = await androidSync<string[]>({ type: 'local_projects' });
      unlockProject = '';
      select(id);
    });
  }

  function saveCapture() {
    return run(async () => {
      await androidSync<string>({ type: 'capture', project, text: draft });
      draft = '';
      captureOpen = false;
      localGeneration += 1;
      notice = 'Saved to Inbox on this device.';
      onsync();
    });
  }

  function read(item: string) {
    return run(async () => {
      const note = await androidSync<Note | null>({ type: 'read', project, item });
      if (!note) {
        localGeneration += 1;
        throw 'This note is no longer in the offline copy.';
      }
      openNote = note;
    });
  }

  function protectPreview(node: HTMLElement) {
    function preventNavigation(event: MouseEvent) {
      const link = (event.target as Element | null)?.closest('a');
      if (link && !link.getAttribute('href')?.startsWith('#')) event.preventDefault();
    }
    node.addEventListener('click', preventNavigation);
    return { destroy: () => node.removeEventListener('click', preventNavigation) };
  }
</script>

<section class="modal-form android-sync" aria-label="Synced projects" aria-busy={busy}>
  {#if project}
    <div class="sync-actions">
      <button class="secondary" disabled={busy || captureOpen} onclick={() => select('')}>Choose synced project</button>
      <button class="secondary" disabled={busy} onclick={onsync}>Sync now</button>
    </div>
    <p class="muted">Project ID: <code>{project}</code></p>
    {#if captureOpen}
      <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void saveCapture(); }}>
        <label>New Inbox capture
          <textarea bind:this={captureInput} bind:value={draft} rows="6" maxlength={360 * 1024} disabled={busy} required></textarea>
        </label>
        <div class="sync-actions">
          <button class="primary" type="submit" disabled={busy || !draft.trim()}>Save to Inbox</button>
          <button class="secondary" type="button" disabled={busy} onclick={() => { draft = ''; captureOpen = false; }}>
            {draft ? 'Discard draft' : 'Cancel'}
          </button>
        </div>
      </form>
    {:else if openNote}
      <button class="secondary" onclick={() => { openNote = undefined; }}>Back to synced notes</button>
      <p class="muted">{openNote.path} · Read-only</p>
      <article class="markdown-body" use:protectPreview aria-label="Read-only Markdown note">{@html renderMarkdown(openNote.text)}</article>
    {:else}
      <div class="sync-actions">
        <button class="primary" disabled={busy} onclick={() => { captureOpen = true; }}>Quick capture to Inbox</button>
      </div>
      <h3>Synced notes</h3>
      {#if notes.length}
        <ul class="sync-notes">
          {#each notes as note (note.item)}
            <li><button class="backlink" disabled={busy} onclick={() => read(note.item)}>
              {note.path}{note.state === 'queued' ? ' · Queued' : note.state === 'conflict' ? ' · Saved locally (upload conflict)' : ''}
            </button></li>
          {/each}
        </ul>
      {:else if !listError}
        <p class="muted">No notes saved for offline reading yet.</p>
      {/if}
    {/if}
  {:else}
    {#if localProjects.length}
      <h3>Available offline</h3>
      <ul class="sync-notes">
        {#each localProjects as id (id)}
          <li><button class="backlink" disabled={busy} onclick={() => select(id)}>{id}</button></li>
        {/each}
      </ul>
    {/if}
    <div class="sync-actions">
      <button class="secondary" disabled={busy} onclick={listCloud}>List cloud projects</button>
    </div>
    {#if cloudProjects}
      {@const locked = cloudProjects.filter((id) => !localProjects.includes(id))}
      {#if locked.length}
        <p class="muted">Choose the project ID shown in Lode Sync on desktop.</p>
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void unlock(); }}>
          <label>Cloud project
            <select bind:value={unlockProject} disabled={busy} required>
              <option value="">Choose a project</option>
              {#each locked as id (id)}<option value={id}>{id}</option>{/each}
            </select>
          </label>
          <label class="sync-check"><input type="checkbox" bind:checked={recovery} disabled={busy} /> Use recovery key</label>
          <label>{recovery ? 'Recovery key' : 'Sync passphrase'}
            <input bind:value={secret} type="password" autocomplete="off" maxlength="1024" disabled={busy} required />
          </label>
          <button class="primary" type="submit" disabled={busy || !unlockProject || !secret}>Unlock project</button>
        </form>
      {:else}
        <p class="muted">No additional cloud projects are available.</p>
      {/if}
    {/if}
  {/if}
  {#if error || listError}<p class="modal-error" role="alert">{error || listError}</p>{/if}
  {#if notice}<p class="muted" role="status">{notice}</p>{/if}
  {#if issue}<p class="muted" role="status">{issue}</p>{/if}
</section>

<style>
  .sync-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .sync-notes { list-style: none; padding: 0; margin: 0; }
  .sync-notes button { text-align: start; white-space: normal; overflow-wrap: anywhere; }
  .android-sync { min-width: 0; overflow-wrap: anywhere; }
  .android-sync textarea { width: 100%; resize: vertical; }
</style>
