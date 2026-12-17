<script lang="ts">
  import SettingsBackButton from './SettingsBackButton.svelte';
  import { onDestroy, onMount } from 'svelte';
  import { mobileSync, restoreSyncedNoteLineEndings } from '../lib/mobile-sync';
  import { renderMarkdown } from '../lib/markdown';
  import type { OrderedListMarker } from '../lib/ordered-list-style';
  import { normalizeLineEndings } from '../lib/text-cleanup';

  let { generation, issue, listPattern, onsync, onediting }: {
    generation: number; issue: string; listPattern: readonly OrderedListMarker[]; onsync: () => void; onediting: (editing: boolean) => void;
  } = $props();

  type Summary = { item: string; path: string; state: 'synced' | 'queued' | 'conflict' };
  type NoteContent = { path: string; text: string; operation: string };
  type OpenNote = NoteContent & { item: string; conflict: boolean };
  type ConflictSource = { state: 'downloaded'; note: NoteContent } | { state: 'deleted' | 'unavailable' };

  let localProjects = $state<string[]>([]);
  let cloudProjects = $state<string[]>();
  let project = $state('');
  let unlockProject = $state('');
  let secret = $state('');
  let recovery = $state(false);
  let notes = $state<Summary[]>([]);
  let openNote = $state<OpenNote>();
  let conflictSource = $state<ConflictSource>();
  let conflictSourceError = $state('');
  let edit = $state<string>();
  let editInput = $state<HTMLTextAreaElement>();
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
      localProjects = await mobileSync<string[]>({ type: 'local_projects' });
      if (localProjects.length === 1) select(localProjects[0]);
    });
  });

  $effect(() => {
    const note = openNote;
    const selected = project;
    generation;
    if (!note || note.conflict || edit !== undefined) return;
    let stale = false;
    void mobileSync<NoteContent | null>({
      type: 'read', project: selected, item: note.item, conflict: false,
    }).then((latest) => {
      if (stale || edit !== undefined || openNote !== note) return;
      if (!latest) {
        openNote = undefined;
        notice = 'This note was removed from the synced project.';
      } else if (latest.operation !== note.operation) {
        openNote = { ...latest, item: note.item, conflict: false };
      }
    }).catch((failure) => {
      if (!stale) error = message(failure);
    });
    return () => { stale = true; };
  });

  $effect(() => {
    const note = openNote;
    const selected = project;
    generation;
    if (!note?.conflict) return;
    let stale = false;
    void mobileSync<ConflictSource>({
      type: 'conflict_source', project: selected, item: note.item, operation: note.operation,
    }).then((source) => {
      if (stale || openNote !== note) return;
      conflictSource = source;
      conflictSourceError = '';
    }).catch((failure) => {
      if (stale || openNote !== note) return;
      conflictSource = undefined;
      conflictSourceError = message(failure);
    });
    return () => { stale = true; };
  });

  $effect(() => {
    const selected = project;
    generation;
    localGeneration;
    if (!selected) return;
    let stale = false;
    void mobileSync<Summary[]>({ type: 'notes', project: selected }).then((saved) => {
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
  $effect(() => { editInput?.focus(); });
  onDestroy(() => onediting(false));

  function select(id: string) {
    project = id;
    notes = [];
    openNote = undefined;
    captureOpen = false;
    error = listError = notice = '';
    if (id) onsync();
  }

  function listCloud() {
    return run(async () => { cloudProjects = await mobileSync<string[]>({ type: 'cloud_projects' }); });
  }

  function unlock() {
    return run(async () => {
      const id = unlockProject;
      try {
        await mobileSync({ type: 'unlock', project: id, secret, recovery });
      } finally {
        secret = '';
      }
      localProjects = await mobileSync<string[]>({ type: 'local_projects' });
      unlockProject = '';
      select(id);
    });
  }

  function saveCapture() {
    return run(async () => {
      await mobileSync<string>({ type: 'capture', project, text: draft });
      draft = '';
      captureOpen = false;
      localGeneration += 1;
      notice = 'Saved to Inbox on this device.';
      onsync();
    });
  }

  function read(summary: Summary) {
    return run(async () => {
      const { item } = summary;
      const conflict = summary.state === 'conflict';
      const note = await mobileSync<NoteContent | null>({ type: 'read', project, item, conflict });
      if (!note) {
        localGeneration += 1;
        throw 'This note is no longer in the offline copy.';
      }
      conflictSource = undefined;
      conflictSourceError = '';
      openNote = { ...note, item, conflict };
    });
  }

  function beginEdit(note: OpenNote) {
    edit = normalizeLineEndings(note.text);
    onediting(true);
  }

  function finishEdit() {
    edit = undefined;
    onediting(false);
  }

  function saveEdit(note: OpenNote) {
    return run(async () => {
      if (edit === undefined) return;
      const { item, operation, path } = note;
      const text = restoreSyncedNoteLineEndings(note.text, edit);
      const conflict = await mobileSync<boolean>({ type: 'save', project, item, operation, path, text });
      finishEdit();
      openNote = undefined;
      localGeneration += 1;
      notice = conflict ? 'The note changed elsewhere. Your draft is available under Saved conflict.' : 'Saved on this device.';
      onsync();
    });
  }

  function recover(note: OpenNote) {
    return run(async () => {
      await mobileSync({ type: 'recover', project, item: note.item, operation: note.operation });
      openNote = undefined;
      localGeneration += 1;
      notice = 'Saved a new Inbox note on this device.';
      onsync();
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

<section class="modal-form mobile-sync" aria-label="Synced projects" aria-busy={busy}>
  {#if project}
    <div class="sync-actions">
      <SettingsBackButton label="Back to synced projects" disabled={busy || captureOpen || edit !== undefined} onclick={() => select('')} />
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
          <SettingsBackButton label={draft ? 'Discard draft and go back' : 'Back to synced notes'} disabled={busy}
            onclick={() => { draft = ''; captureOpen = false; }} />
        </div>
      </form>
    {:else if openNote}
      {@const note = openNote}
      {#if !note.conflict}<p class="muted">{note.path}</p>{/if}
      {#if edit !== undefined}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void saveEdit(note); }}>
          <label>Markdown
            <textarea bind:this={editInput} bind:value={edit} rows="12" disabled={busy}></textarea>
          </label>
          <div class="sync-actions">
            <button class="primary" type="submit" disabled={busy || edit === normalizeLineEndings(note.text)}>Save note</button>
            <SettingsBackButton label={edit === normalizeLineEndings(note.text) ? 'Back to note' : 'Discard changes and go back'}
              disabled={busy} onclick={finishEdit} />
          </div>
        </form>
      {:else}
        <div class="sync-actions">
          <SettingsBackButton label="Back to synced notes" disabled={busy} onclick={() => { openNote = undefined; }} />
          {#if note.conflict}
            <button class="primary" disabled={busy} onclick={() => recover(note)}>Save as a new Inbox note</button>
          {:else}
            <button class="primary" disabled={busy} onclick={() => beginEdit(note)}>Edit note</button>
          {/if}
        </div>
        {#if note.conflict}
          <div class="conflict-versions">
            <article class="conflict-version" aria-label="Saved draft">
              <h3>Saved draft</h3>
              <p class="muted">{note.path}</p>
              <pre>{note.text}</pre>
            </article>
            <article class="conflict-version" aria-label="Last downloaded version">
              <h3>Last downloaded version</h3>
              {#if conflictSource?.state === 'downloaded'}
                <p class="muted">{conflictSource.note.path}</p>
                <pre>{conflictSource.note.text}</pre>
              {:else if conflictSource?.state === 'deleted'}
                <p class="muted">Sync downloaded a deletion for the original note.</p>
              {:else if conflictSource?.state === 'unavailable'}
                <p class="muted">A matching version is unavailable on this device.</p>
              {:else if conflictSourceError}
                <p class="modal-error" role="alert">{conflictSourceError}</p>
              {:else}
                <p class="muted" role="status">Loading the downloaded version…</p>
              {/if}
            </article>
          </div>
        {:else}
          <article class="markdown-body" use:protectPreview aria-label="Markdown note">{@html renderMarkdown(note.text, { listPattern })}</article>
        {/if}
      {/if}
    {:else}
      <div class="sync-actions">
        <button class="primary" disabled={busy} onclick={() => { captureOpen = true; }}>Quick capture to Inbox</button>
      </div>
      <h3>Synced notes</h3>
      {#if notes.length}
        <ul class="sync-notes">
          {#each notes as note (`${note.item}:${note.state === 'conflict'}`)}
            <li><button class="backlink" disabled={busy} onclick={() => read(note)}>
              {note.path}{note.state === 'queued' ? ' · Queued' : note.state === 'conflict' ? ' · Saved conflict' : ''}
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
  .mobile-sync { min-width: 0; overflow-wrap: anywhere; }
  .mobile-sync textarea { width: 100%; resize: vertical; }
  .conflict-versions { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); gap: 0.75rem; }
  .conflict-version { min-width: 0; border: 1px solid var(--line); border-radius: var(--lode-control-radius); padding: 0.75rem; }
  .conflict-version h3, .conflict-version p { margin: 0 0 0.5rem; }
  .conflict-version pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
