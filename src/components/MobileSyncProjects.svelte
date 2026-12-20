<script lang="ts">
  import SettingsBackButton from './SettingsBackButton.svelte';
  import { onDestroy, onMount } from 'svelte';
  import { mobileSync, restoreSyncedNoteLineEndings } from '../lib/mobile-sync';
  import { renderMarkdown } from '../lib/markdown';
  import type { OrderedListMarker } from '../lib/ordered-list-style';
  import { normalizeLineEndings } from '../lib/text-cleanup';
  import { fileName, LinkResolver, type VaultLink } from '../lib/paths';
  import type { CaretPreferences } from '../lib/editor-caret';
  import type { KeyboardSettings } from '../lib/keyboard';
  import type { TypingPreferences } from '../lib/theme';

  let { generation, recovered, issue, listPattern, loadEditor, caret, typography, keyboard, oncopy, onsync, onediting }: {
    generation: number; recovered: number; issue: string; listPattern: readonly OrderedListMarker[];
    loadEditor: () => Promise<typeof import('./Editor.svelte')>; caret: CaretPreferences; typography: TypingPreferences; keyboard: KeyboardSettings;
    oncopy: (text: string) => Promise<void>; onsync: () => void; onediting: (editing: boolean) => void;
  } = $props();

  type Summary = { item: string; path: string; state: 'synced' | 'queued' | 'conflict' };
  type NoteContent = { path: string; text: string; operation: string };
  type OpenNote = NoteContent & { item: string; conflict: boolean };
  type ConflictSource = { state: 'downloaded'; note: NoteContent } | { state: 'deleted' | 'unavailable' };
  type Attachment = { item: string; path: string; bytes: number; revision: string };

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
  let newItem = $state<string>();
  let noteName = $state('');
  let renaming = $state(false);
  let deleting = $state(false);
  let attachments = $state<Attachment[]>();
  let attachmentView = $state<{ name: string; url: string; image: boolean }>();
  let captureOpen = $state(false);
  let draft = $state('');
  let captureInput = $state<HTMLTextAreaElement>();
  let localGeneration = $state(0);
  let busy = $state(false);
  let error = $state('');
  let listError = $state('');
  let notice = $state('');
  let shownRecovery: number | undefined;
  let mounted = true;
  let resolver = $derived(new LinkResolver([...notes.filter((note) => note.state !== 'conflict'), ...(attachments ?? [])].map((item) => item.path)));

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
      if (!localProjects.length && navigator.onLine) await loadCloud();
    });
  });

  $effect(() => {
    const count = recovered;
    if (shownRecovery !== undefined && count > shownRecovery) {
      notice = 'Both versions were saved. Look for the recovered copy in your notes.';
    }
    shownRecovery = count;
  });

  $effect(() => {
    const note = openNote;
    const selected = project;
    generation;
    if (!note || note.conflict || edit !== undefined || renaming || deleting) return;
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
  $effect(() => { onediting(edit !== undefined || captureOpen || renaming || deleting); });
  onDestroy(() => { mounted = false; onediting(false); closeAttachment(); });

  function select(id: string) {
    project = id;
    notes = [];
    attachments = undefined;
    closeAttachment();
    openNote = undefined;
    captureOpen = false;
    error = listError = notice = '';
    if (id) onsync();
  }

  function listCloud() {
    return run(loadCloud);
  }

  async function loadCloud() {
    cloudProjects = await mobileSync<string[]>({ type: 'cloud_projects' });
    const locked = cloudProjects.filter((id) => !localProjects.includes(id));
    if (locked.length === 1) unlockProject = locked[0];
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
  }

  function beginNewNote() {
    newItem = crypto.randomUUID();
    noteName = '';
    edit = '';
  }

  function finishEdit() {
    edit = undefined;
    newItem = undefined;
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
      notice = conflict ? 'Both versions were saved. Lode will sync the recovered copy.' : 'Saved on this device.';
      onsync();
    });
  }

  function markdownPath(name: string) {
    const path = name.trim();
    return /\.md$/i.test(path) ? path : `${path}.md`;
  }

  function createNote() {
    if (!newItem || !noteName.trim() || edit === undefined) return;
    const item = newItem;
    const text = edit;
    return run(async () => {
      await mobileSync({ type: 'create_note', project, item, path: markdownPath(noteName), text });
      finishEdit();
      localGeneration += 1;
      onsync();
      const note = await mobileSync<NoteContent | null>({ type: 'read', project, item, conflict: false });
      if (note) openNote = { ...note, item, conflict: false };
    });
  }

  function renameNote(note: OpenNote) {
    if (!noteName.trim()) return;
    return run(async () => {
      await mobileSync({ type: 'rename_note', project, item: note.item, operation: note.operation, path: markdownPath(noteName) });
      renaming = false;
      localGeneration += 1;
      onsync();
      const latest = await mobileSync<NoteContent | null>({ type: 'read', project, item: note.item, conflict: false });
      openNote = latest ? { ...latest, item: note.item, conflict: false } : undefined;
    });
  }

  function deleteNote(note: OpenNote) {
    return run(async () => {
      await mobileSync({ type: 'delete_note', project, item: note.item, operation: note.operation });
      deleting = false;
      openNote = undefined;
      localGeneration += 1;
      notice = 'Deleted on this device. The deletion will sync.';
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

  function listAttachments() {
    return run(async () => { attachments = await mobileSync<Attachment[]>({ type: 'attachments', project }); });
  }

  function openAttachment(attachment: Attachment) {
    return run(async () => { await downloadAttachment(attachment); });
  }

  async function downloadAttachment(attachment: Attachment) {
    const file = await mobileSync<{ path: string; base64: string }>({ type: 'download_attachment', project, item: attachment.item, revision: attachment.revision });
    if (!mounted) return;
    const content = atob(file.base64);
    const bytes = new Uint8Array(content.length);
    for (let at = 0; at < content.length; at++) bytes[at] = content.charCodeAt(at);
    const extension = file.path.split('.').at(-1)?.toLowerCase();
    const mime = extension && ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' } as Record<string, string>)[extension];
    closeAttachment();
    attachmentView = { name: fileName(file.path), url: URL.createObjectURL(new Blob([bytes], { type: mime || 'application/octet-stream' })), image: Boolean(mime) };
  }

  function closeAttachment() {
    if (attachmentView) URL.revokeObjectURL(attachmentView.url);
    attachmentView = undefined;
  }

  async function navigate(link: VaultLink) {
    const origin = openNote?.path;
    if (!origin || busy || edit !== undefined) return;
    const path = resolver.resolve(origin, link);
    const matches = notes.filter((note) => note.path === path && note.state !== 'conflict');
    if (matches.length === 1) { await read(matches[0]); return; }
    await run(async () => {
      attachments = await mobileSync<Attachment[]>({ type: 'attachments', project });
      const target = new LinkResolver(attachments.map((file) => file.path)).resolve(origin, link);
      const candidates = attachments.filter((file) => file.path === target);
      if (candidates.length !== 1) throw 'This link does not point to a unique synced file.';
      await downloadAttachment(candidates[0]);
    });
  }

  function protectPreview(node: HTMLElement) {
    function preventNavigation(event: MouseEvent) {
      const link = (event.target as Element | null)?.closest<HTMLElement>('[data-target]');
      if (link?.dataset.target) {
        event.preventDefault();
        void navigate({ target: link.dataset.target, wiki: link.dataset.kind?.startsWith('wiki') ?? false });
      }
    }
    node.addEventListener('click', preventNavigation);
    return { destroy: () => node.removeEventListener('click', preventNavigation) };
  }
</script>

{#snippet noteEditor(path: string)}
  {#await loadEditor()}
    <p role="status">Opening editor…</p>
  {:then { default: Editor }}
    <div class="synced-editor">
      <Editor value={edit ?? ''} {path} {resolver} vault={null} {listPattern} {caret} {typography} {keyboard}
        fileChangePending={busy} live={false} showLineNumbers={false} toolbar="hidden" typewriter={false}
        onchange={(value) => { edit = value; }} onselection={() => {}} onnavigate={navigate}
        onwikisuggestions={async () => []} oncreatelink={async () => {}} onpaste={() => {}} {oncopy}
        onattach={async () => { error = 'Add attachments from desktop.'; }} ontoggleoverwrite={() => {}}
        oncommanderror={(failure) => { error = message(failure); }} onfindreplace={() => {}}
        oninserttemplate={() => {}} oninsertemoji={() => {}} oninsertfootnote={() => {}} />
    </div>
  {:catch}
    <label>Markdown <textarea bind:value={edit} rows="12" disabled={busy}></textarea></label>
  {/await}
{/snippet}

<section class="modal-form mobile-sync" aria-label="Synced projects" aria-busy={busy}>
  {#if project}
    <div class="sync-actions">
      <SettingsBackButton label="Back to synced projects" disabled={busy || captureOpen || edit !== undefined || renaming || deleting} onclick={() => select('')} />
    </div>
    {#if attachmentView}
      <div class="sync-actions">
        <SettingsBackButton label="Back from attachment" disabled={busy} onclick={closeAttachment} />
        <a href={attachmentView.url} download={attachmentView.name}>Download {attachmentView.name}</a>
      </div>
      {#if attachmentView.image}<img class="synced-image" src={attachmentView.url} alt={attachmentView.name} />{/if}
    {:else if captureOpen}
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
    {:else if newItem}
      <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void createNote(); }}>
        <label>Note name <input bind:value={noteName} required disabled={busy} /></label>
        {@render noteEditor('Untitled.md')}
        <div class="sync-actions">
          <button class="primary" type="submit" disabled={busy || !noteName.trim()}>Create note</button>
          <SettingsBackButton label="Discard new note" disabled={busy} onclick={finishEdit} />
        </div>
      </form>
    {:else if openNote}
      {@const note = openNote}
      {#if !note.conflict}<p class="muted">{note.path}</p>{/if}
      {#if edit !== undefined}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void saveEdit(note); }}>
          {@render noteEditor(note.path)}
          <div class="sync-actions">
            <button class="primary" type="submit" disabled={busy || edit === normalizeLineEndings(note.text)}>Save note</button>
            <SettingsBackButton label={edit === normalizeLineEndings(note.text) ? 'Back to note' : 'Discard changes and go back'}
              disabled={busy} onclick={finishEdit} />
          </div>
        </form>
      {:else if renaming}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void renameNote(note); }}>
          <label>Note path <input bind:value={noteName} required disabled={busy} /></label>
          <div class="sync-actions">
            <button class="primary" type="submit" disabled={busy || !noteName.trim()}>Rename note</button>
            <SettingsBackButton label="Cancel rename" disabled={busy} onclick={() => { renaming = false; }} />
          </div>
        </form>
      {:else if deleting}
        <p>Delete this note from all synced devices?</p>
        <div class="sync-actions">
          <button class="secondary" disabled={busy} onclick={() => deleteNote(note)}>Delete note everywhere</button>
          <SettingsBackButton label="Cancel deletion" disabled={busy} onclick={() => { deleting = false; }} />
        </div>
      {:else}
        <div class="sync-actions">
          <SettingsBackButton label="Back to synced notes" disabled={busy} onclick={() => { openNote = undefined; }} />
          {#if note.conflict}
            <button class="primary" disabled={busy} onclick={() => recover(note)}>Save as a new Inbox note</button>
          {:else}
            <button class="primary" disabled={busy} onclick={() => beginEdit(note)}>Edit note</button>
            <button class="secondary" disabled={busy} onclick={() => { noteName = note.path; renaming = true; }}>Rename</button>
            <button class="secondary" disabled={busy} onclick={() => { deleting = true; }}>Delete…</button>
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
        <button class="primary" disabled={busy} onclick={beginNewNote}>New note</button>
        <button class="secondary" disabled={busy} onclick={() => { captureOpen = true; }}>Quick capture to Inbox</button>
        <button class="secondary" disabled={busy} onclick={listAttachments}>{attachments ? 'Refresh attachments' : 'Attachments'}</button>
      </div>
      {#if attachments}
        {#if attachments.length}
          <ul class="sync-notes" aria-label="Synced attachments">
            {#each attachments as attachment (attachment.item)}
              <li><button class="backlink" disabled={busy} onclick={() => openAttachment(attachment)}>{attachment.path}</button></li>
            {/each}
          </ul>
        {:else}<p class="muted">No attachments available.</p>{/if}
      {/if}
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
      <details><summary>Sync details</summary>
        <p class="muted">Project ID <code>{project}</code></p>
        <button class="secondary" disabled={busy} onclick={onsync}>Sync now</button>
      </details>
    {/if}
  {:else}
    {#if localProjects.length}
      <h3>Available offline</h3>
      <ul class="sync-notes">
        {#each localProjects as id (id)}
          <li><button class="backlink" disabled={busy} onclick={() => select(id)}>{localProjects.length === 1 ? 'Open project' : id}</button></li>
        {/each}
      </ul>
    {/if}
    <div class="sync-actions">
      <button class="secondary" disabled={busy} onclick={listCloud}>{cloudProjects ? 'Refresh cloud projects' : 'Find cloud projects'}</button>
    </div>
    {#if cloudProjects}
      {@const locked = cloudProjects.filter((id) => !localProjects.includes(id))}
      {#if locked.length}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void unlock(); }}>
          {#if locked.length > 1}
            <label>Cloud project
              <select bind:value={unlockProject} disabled={busy} required>
                <option value="">Choose the matching project</option>
                {#each locked as id (id)}<option value={id}>{id}</option>{/each}
              </select>
            </label>
          {/if}
          <label class="sync-check"><input type="checkbox" bind:checked={recovery} disabled={busy} /> Use recovery key</label>
          <label>{recovery ? 'Recovery key' : 'Sync passphrase'}
            <input bind:value={secret} type="password" autocomplete="off" maxlength="1024" disabled={busy} required />
          </label>
          <button class="primary" type="submit" disabled={busy || !unlockProject || !secret}>Unlock and open project</button>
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
  .synced-editor { min-height: 15rem; display: grid; border: 1px solid var(--line); }
  .synced-image { max-width: 100%; max-height: 65vh; object-fit: contain; }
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
