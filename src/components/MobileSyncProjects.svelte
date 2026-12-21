<script lang="ts">
  import SettingsBackButton from './SettingsBackButton.svelte';
  import LodeDevicePairing from './LodeDevicePairing.svelte';
  import LodeSyncProjectBackups, { type ProjectBackup } from './LodeSyncProjectBackups.svelte';
  import SyncNoteDiff from './SyncNoteDiff.svelte';
  import { onDestroy, onMount, untrack } from 'svelte';
  import { attachmentBase64, listMobileSyncProjects, mobileSync, mobileSyncProjectName, restoreSyncedNoteLineEndings, syncedNoteLimit, syncedNoteTooLarge, type MobileSyncProject, type MobileSyncProgress, type DevicePairingReply } from '../lib/mobile-sync';
  import { renderMarkdown } from '../lib/markdown';
  import type { OrderedListMarker } from '../lib/ordered-list-style';
  import { normalizeLineEndings } from '../lib/text-cleanup';
  import { fileName, LinkResolver, parentPath, type VaultLink } from '../lib/paths';
  import { attachmentInput, type AttachmentInput } from '../lib/attachments';
  import { markdownFileLink } from '../lib/markdown-file-link';
  import type { CaretPreferences } from '../lib/editor-caret';
  import type { KeyboardSettings } from '../lib/keyboard';
  import type { TypingPreferences } from '../lib/theme';

  let { initialProject, initialHistoryPath, initialHistoryItem, generation, recovered, issue, progress, listPattern, loadEditor, caret, typography, keyboard, oncopy, onsync, onopen, onopenlocal, onediting }: {
    initialProject?: string; initialHistoryPath?: string; initialHistoryItem?: string;
    generation: number; recovered: number; issue: string; progress: MobileSyncProgress[]; listPattern: readonly OrderedListMarker[];
    loadEditor: () => Promise<typeof import('./Editor.svelte')>; caret: CaretPreferences; typography: TypingPreferences; keyboard: KeyboardSettings;
    oncopy: (text: string) => Promise<void>; onsync: () => void; onediting: (editing: boolean) => void;
    onopen: (project: MobileSyncProject) => Promise<void>;
    onopenlocal: (root: string) => Promise<void>;
  } = $props();

  type Summary = { item: string; path: string; state: 'synced' | 'queued' | 'conflict' };
  type NoteContent = { path: string; text: string; operation: string };
  type OpenNote = NoteContent & { item: string; conflict: boolean };
  type ConflictSource = { state: 'downloaded'; note: NoteContent } | { state: 'deleted' | 'unavailable' };
  type Attachment = { item: string; path: string; bytes: number; revision: string; pending?: boolean };
  type AttachmentList = { files: Attachment[]; pending: boolean };
  type Revision = { revision: string; recordedAt: string; path: string | null; deleted: boolean };
  type HistoryPage = { versions: Revision[]; before: string | null };
  type Comparison = { before: string | null; after: string | null; older: string; newer: string };

  let localProjects = $state<MobileSyncProject[]>([]);
  let localIds = $derived(new Set(localProjects.map(({ id }) => id)));
  let cloudProjects = $state<string[]>();
  let project = $state('');
  let unlockProject = $state('');
  let secret = $state('');
  let recovery = $derived(/^lode1-[A-Za-z0-9_-]{43}$/.test(secret.trim()));
  let useAsPassphrase = $state(false);
  let projectName = $state('');
  let renameProjectOpen = $state(false);
  let notes = $state<Summary[]>([]);
  let openNote = $state<OpenNote>();
  let history = $state.raw<HistoryPage>();
  let comparison = $state.raw<Comparison>();
  let compareWith = $state('');
  let restoreOpen = $state(false);
  let openedInitialHistory = false;
  let conflictSource = $state<ConflictSource>();
  let conflictSourceError = $state('');
  let edit = $state<string>();
  let newItem = $state<string>();
  let noteName = $state('');
  let renaming = $state(false);
  let deleting = $state(false);
  let attachments = $state<Attachment[]>();
  let attachmentPicker = $state<HTMLInputElement>();
  let attachmentPending = $state(false);
  let discardingAttachment = $state(false);
  let attachmentView = $state<{ name: string; url: string; image: boolean }>();
  let attachmentAction = $state<{ kind: 'rename' | 'delete' | 'replace'; file: Attachment }>();
  let attachmentDestination = $state('');
  let captureOpen = $state(false);
  let draft = $state('');
  let captureTooLarge = $derived(syncedNoteTooLarge(draft));
  let editText = $derived(edit === undefined ? undefined
    : !newItem && openNote ? restoreSyncedNoteLineEndings(openNote.text, edit) : edit);
  let editTooLarge = $derived(editText !== undefined && syncedNoteTooLarge(editText));
  let captureInput = $state<HTMLTextAreaElement>();
  let localGeneration = $state(0);
  let busy = $state(false);
  let error = $state('');
  let listError = $state('');
  let notice = $state('');
  let shownRecovery: number | undefined;
  let mounted = true;
  let resolver = $derived(new LinkResolver([...notes.filter((note) => note.state !== 'conflict'), ...(attachments ?? [])].map((item) => item.path)));
  let currentProgress = $derived(progress.find((entry) => entry.id === project));
  let projectIssue = $derived(issue || currentProgress?.issue || '');
  let lastSync = $derived(currentProgress?.lastSync ?? localProjects.find(({ id }) => id === project)?.lastSync);
  let queuedNotes = $derived(notes.filter((note) => note.state === 'queued'));
  let noteConflicts = $derived(notes.filter((note) => note.state === 'conflict'));
  let status = $derived(projectIssue ? (projectIssue.startsWith('Offline') || projectIssue.startsWith('Could not reach')
    ? 'Waiting for a connection · changes stay on this device' : 'Sync needs attention') : listError ? 'Could not read sync activity'
    : noteConflicts.length ? 'Changes to review' : (queuedNotes.length || attachmentPending || currentProgress?.more) ? 'Syncing changes…'
    : lastSync ? 'Up to date on this device' : 'Waiting for the first sync');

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
      localProjects = await listMobileSyncProjects();
      if (initialProject && localProjects.some(({ id }) => id === initialProject)) select(initialProject);
      else if (localProjects.length === 1) select(localProjects[0].id);
      if (navigator.onLine) {
        if (localProjects.length) await loadCloud().catch(() => {});
        else await loadCloud();
      }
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
    if (!initialHistoryPath || !initialProject || project !== initialProject || busy || openedInitialHistory) return;
    const match = notes.find((note) => note.state !== 'conflict'
      && (initialHistoryItem ? note.item === initialHistoryItem : note.path === initialHistoryPath));
    if (match) {
      openedInitialHistory = true;
      untrack(() => { void read(match, true); });
    }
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
  $effect(() => {
    const selected = project;
    generation;
    if (!selected || !untrack(() => attachments)) return;
    let stale = false;
    void mobileSync<AttachmentList>({ type: 'attachments', project: selected }).then(({ files, pending }) => {
      if (!stale && project === selected) {
        attachments = files;
        attachmentPending = pending;
        if (!pending) discardingAttachment = false;
      }
    }).catch(() => {});
    return () => { stale = true; };
  });
  $effect(() => { onediting(edit !== undefined || captureOpen || renaming || deleting || renameProjectOpen); });
  onDestroy(() => { mounted = false; onediting(false); closeAttachment(); });

  function select(id: string) {
    project = id;
    notes = [];
    attachments = undefined;
    attachmentPending = discardingAttachment = false;
    attachmentAction = undefined;
    closeAttachment();
    openNote = undefined;
    closeHistory();
    captureOpen = false;
    renameProjectOpen = false;
    projectName = '';
    error = listError = notice = '';
    if (id) onsync();
  }

  function listCloud() {
    return run(loadCloud);
  }

  async function loadCloud() {
    cloudProjects = await mobileSync<string[]>({ type: 'cloud_projects' });
    localProjects = await listMobileSyncProjects();
    const locked = cloudProjects.filter((id) => !localIds.has(id));
    if (locked.length === 1) unlockProject = locked[0];
    else if (!locked.includes(unlockProject)) unlockProject = '';
  }

  function unlock() {
    return run(async () => {
      const id = unlockProject;
      try {
        const useRecovery = recovery && !useAsPassphrase;
        await mobileSync({ type: 'unlock', project: id, secret: useRecovery ? secret.trim() : secret, recovery: useRecovery, name: projectName });
      } finally {
        secret = '';
        useAsPassphrase = false;
      }
      localProjects = await listMobileSyncProjects();
      unlockProject = '';
      select(id);
    });
  }

  function renameProject() {
    return run(async () => {
      await mobileSync({ type: 'name_project', project, name: projectName });
      localProjects = await listMobileSyncProjects();
      renameProjectOpen = false;
    });
  }

  function saveCapture() {
    if (captureTooLarge) return;
    return run(async () => {
      await mobileSync<string>({ type: 'capture', project, text: draft });
      draft = '';
      captureOpen = false;
      localGeneration += 1;
      notice = 'Saved to Inbox on this device.';
      onsync();
    });
  }

  function read(summary: Summary, showHistory = false) {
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
      if (showHistory) await loadHistory(item, null);
    });
  }

  function closeHistory() {
    history = comparison = undefined;
    compareWith = '';
    restoreOpen = false;
  }

  async function loadHistory(item: string, before: string | null) {
    const next = await mobileSync<HistoryPage>({ type: 'note_history', project, item, before });
    if (!before) closeHistory();
    history = { ...next, versions: [...(before ? history?.versions ?? [] : []), ...next.versions] };
    if (!before) compareWith = next.versions[0]?.revision ?? '';
  }

  function compareHistory(note: OpenNote, revision: string) {
    const versions = history?.versions;
    if (!versions || revision === compareWith) return;
    const [older, newer] = versions.findIndex((version) => version.revision === revision) > versions.findIndex((version) => version.revision === compareWith)
      ? [revision, compareWith] : [compareWith, revision];
    comparison = undefined;
    restoreOpen = false;
    return run(async () => {
      const result = await mobileSync<{ before: string | null; after: string | null }>({ type: 'compare_note_history', project, item: note.item, before: older, after: newer });
      comparison = { ...result, older, newer };
    });
  }

  function restoreText(note: OpenNote, revision: string) {
    const currentRevision = history?.versions[0]?.revision;
    if (!currentRevision) return;
    return run(async () => {
      await mobileSync({ type: 'restore_note_text', project, item: note.item, revision, currentRevision });
      closeHistory();
      localGeneration += 1;
      const latest = await mobileSync<NoteContent | null>({ type: 'read', project, item: note.item, conflict: false });
      openNote = latest ? { ...latest, item: note.item, conflict: false } : undefined;
      notice = 'Note text restored on this device. Lode will sync it automatically.';
      onsync();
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
    const text = editText;
    if (text === undefined || editTooLarge) return;
    return run(async () => {
      const { item, operation, path } = note;
      const conflict = await mobileSync<boolean>({ type: 'save', project, item, operation, path, text, original: note.text });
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
    if (!newItem || !noteName.trim() || edit === undefined || editTooLarge) return;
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
    return run(refreshAttachments);
  }

  async function refreshAttachments() {
    const { files, pending } = await mobileSync<AttachmentList>({ type: 'attachments', project });
    attachments = files;
    attachmentPending = pending;
  }

  function discardAttachment() {
    return run(async () => {
      await mobileSync({ type: 'cancel_attachment', project });
      discardingAttachment = false;
      await refreshAttachments();
      onsync();
    });
  }

  function changeAttachment() {
    const action = attachmentAction;
    if (!action || action.kind === 'replace') return;
    return run(async () => {
      const { item, revision } = action.file;
      const path = action.kind === 'delete' ? null : attachmentDestination.trim();
      if (path === '') return;
      await mobileSync({ type: 'edit_attachment', project, item, revision, path });
      attachmentAction = undefined;
      await refreshAttachments();
      notice = 'Attachment change queued for sync.';
      onsync();
    });
  }

  function addAttachment(files: AttachmentInput[], origin = '', insert?: (markdown: string) => boolean, replacement?: Attachment) {
    if (!files.length) return;
    return run(async () => {
      if (files.length !== 1) throw 'Add one attachment at a time.';
      const [{ file, name }] = files;
      const base64 = await attachmentBase64(file);
      const path = await mobileSync<string>({ type: 'queue_attachment', project, folder: parentPath(origin), name, base64,
        replacement: replacement && { item: replacement.item, revision: replacement.revision } });
      attachmentAction = undefined;
      insert?.(markdownFileLink(origin, path, name));
      attachmentPending = true;
      notice = `${name} saved on this device and queued for upload.`;
      onsync();
    });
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
      await refreshAttachments();
      const files = attachments ?? [];
      const target = new LinkResolver(files.map((file) => file.path)).resolve(origin, link);
      const candidates = files.filter((file) => file.path === target);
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
        allowAttachments onattach={async (files, insert) => { await addAttachment(files, path, insert); }} ontoggleoverwrite={() => {}}
        oncommanderror={(failure) => { error = message(failure); }} onfindreplace={() => {}}
        oninserttemplate={() => {}} oninsertemoji={() => {}} oninsertfootnote={() => {}} />
    </div>
  {:catch}
    <label>Markdown <textarea bind:value={edit} rows="12" disabled={busy}></textarea></label>
  {/await}
{/snippet}

{#snippet noteLimit(tooLarge: boolean)}
  <p class="muted" role="status">{syncedNoteLimit}{#if tooLarge} Shorten this draft before saving.{/if}</p>
{/snippet}

<section class="modal-form mobile-sync" aria-label="Synced projects" aria-busy={busy}>
  {#if project}
    <div class="sync-actions">
      <SettingsBackButton label="Back to synced projects" disabled={busy || captureOpen || edit !== undefined || renaming || deleting || renameProjectOpen} onclick={() => select('')} />
    </div>
    <h3>{mobileSyncProjectName(project, localProjects.find(({ id }) => id === project)?.name)}</h3>
    {#if renameProjectOpen}
      <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void renameProject(); }}>
        <label>Project name on your synced devices <input bind:value={projectName} maxlength="80" disabled={busy} required /></label>
        <div class="sync-actions">
          <button type="submit" class="primary" disabled={busy}>Save project name</button>
          <SettingsBackButton label="Cancel rename" disabled={busy} onclick={() => { renameProjectOpen = false; }} />
        </div>
      </form>
    {:else if attachmentView}
      <div class="sync-actions">
        <SettingsBackButton label="Back from attachment" disabled={busy} onclick={closeAttachment} />
        <a href={attachmentView.url} download={attachmentView.name}>Download {attachmentView.name}</a>
      </div>
      {#if attachmentView.image}<img class="synced-image" src={attachmentView.url} alt={attachmentView.name} />{/if}
    {:else if captureOpen}
      <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void saveCapture(); }}>
        <label>New Inbox capture
          <textarea bind:this={captureInput} bind:value={draft} rows="6" disabled={busy} required></textarea>
        </label>
        {@render noteLimit(captureTooLarge)}
        <div class="sync-actions">
          <button class="primary" type="submit" disabled={busy || !draft.trim() || captureTooLarge}>Save to Inbox</button>
          <SettingsBackButton label={draft ? 'Discard draft and go back' : 'Back to synced notes'} disabled={busy}
            onclick={() => { draft = ''; captureOpen = false; }} />
        </div>
      </form>
    {:else if newItem}
      <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void createNote(); }}>
        <label>Note name <input bind:value={noteName} required disabled={busy} /></label>
        {@render noteEditor(noteName.trim() ? markdownPath(noteName) : 'Untitled.md')}
        {@render noteLimit(editTooLarge)}
        <div class="sync-actions">
          <button class="primary" type="submit" disabled={busy || !noteName.trim() || editTooLarge}>Create note</button>
          <SettingsBackButton label="Discard new note" disabled={busy} onclick={finishEdit} />
        </div>
      </form>
    {:else if openNote}
      {@const note = openNote}
      {#if !note.conflict}<p class="muted">{note.path}</p>{/if}
      {#if edit !== undefined}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void saveEdit(note); }}>
          {@render noteEditor(note.path)}
          {@render noteLimit(editTooLarge)}
          <div class="sync-actions">
            <button class="primary" type="submit" disabled={busy || editTooLarge || edit === normalizeLineEndings(note.text)}>Save note</button>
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
      {:else if history}
        <h3>Version history</h3>
        <SettingsBackButton label="Back to note" disabled={busy} onclick={closeHistory} />
        {#if history.versions.length > 1}
          <label>Compare with <select bind:value={compareWith} disabled={busy} onchange={() => { comparison = undefined; restoreOpen = false; }}>
            {#each history.versions as version, index (version.revision)}
              <option value={version.revision}>{index === 0 ? 'Current cloud version' : new Date(version.recordedAt).toLocaleString()}</option>
            {/each}
          </select></label>
          <ul class="sync-notes">
            {#each history.versions as version, index (version.revision)}
              <li>
                <button class="backlink" disabled={busy || version.revision === compareWith} onclick={() => compareHistory(note, version.revision)}>
                  {index === 0 ? 'Current cloud version' : new Date(version.recordedAt).toLocaleString()}{version.deleted ? ' · Deleted' : ''}{version.path && version.path !== note.path ? ` · ${version.path}` : ''}
                </button>
              </li>
            {/each}
          </ul>
        {:else}<p class="muted">No earlier versions are available.</p>{/if}
        {#if history.before}
          <button class="secondary" disabled={busy} onclick={() => run(() => loadHistory(note.item, history?.before ?? null))}>Load older versions</button>
        {/if}
        {#if comparison}
          {#key comparison}
            <SyncNoteDiff before={comparison.before} after={comparison.after} beforeLabel="Earlier version" afterLabel={comparison.newer === history.versions[0]?.revision ? 'Current cloud version' : 'Later version'} />
          {/key}
          {#if comparison.before !== null}
            {#if restoreOpen}
              <p>Restore the earlier text to this note? Its current name and folder stay the same.</p>
              <div class="sync-actions">
                <button class="primary" disabled={busy} onclick={() => comparison && restoreText(note, comparison.older)}>Restore note text</button>
                <SettingsBackButton label="Cancel restore" disabled={busy} onclick={() => { restoreOpen = false; }} />
              </div>
            {:else}<button class="secondary" disabled={busy} onclick={() => { restoreOpen = true; }}>Restore earlier text…</button>{/if}
          {/if}
        {/if}
      {:else}
        <div class="sync-actions">
          <SettingsBackButton label="Back to synced notes" disabled={busy} onclick={() => { openNote = undefined; }} />
          {#if note.conflict}
            <button class="primary" disabled={busy} onclick={() => recover(note)}>Save as a new Inbox note</button>
          {:else}
            <button class="primary" disabled={busy} onclick={() => beginEdit(note)}>Edit note</button>
            <button class="secondary" disabled={busy} onclick={() => run(() => loadHistory(note.item, null))}>Version history</button>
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
      <div class="mobile-sync-summary">
        <strong role="status">{status}</strong>
        {#if lastSync}
          <p class="muted">Last successful sync <time datetime={new Date(lastSync).toISOString()}>{new Date(lastSync).toLocaleString()}</time></p>
        {/if}
        <button class="secondary" disabled={busy} onclick={onsync}>Sync now</button>
        {#if queuedNotes.length || noteConflicts.length || attachmentPending}
          <details>
            <summary>Sync activity</summary>
            {#if queuedNotes.length}
              <p>Notes waiting to upload</p>
              <ul class="sync-notes">{#each queuedNotes as note (note.item)}<li>{note.path}</li>{/each}</ul>
            {/if}
            {#if attachmentPending}<p>An attachment is waiting to sync.</p>{/if}
            {#if noteConflicts.length}
              <p>Saved copies to review</p>
              <ul class="sync-notes">{#each noteConflicts as note (note.item)}
                <li><button class="backlink" disabled={busy} onclick={() => read(note)}>{note.path}</button></li>
              {/each}</ul>
            {/if}
          </details>
        {/if}
      </div>
      <div class="sync-actions">
        <button class="primary" disabled={busy} onclick={() => run(async () => {
          const saved = localProjects.find(({ id }) => id === project);
          if (saved) await onopen(saved);
        })}>Open in workspace</button>
        <button class="secondary" disabled={busy} onclick={beginNewNote}>New note</button>
        <button class="secondary" disabled={busy} onclick={() => { captureOpen = true; }}>Quick capture to Inbox</button>
        <button class="secondary" disabled={busy} onclick={listAttachments}>{attachments ? 'Refresh attachments' : 'Attachments'}</button>
      </div>
      {#key project}
        <LodeSyncProjectBackups disabled={busy} onbusy={(working) => { busy = working; }}
          list={() => mobileSync<ProjectBackup[]>({ type: 'list_project_backups', project })}
          download={() => mobileSync<string | null>({
            type: 'export_cloud_project', project, name: mobileSyncProjectName(project, localProjects.find(({ id }) => id === project)?.name),
          })}
          recover={async (backupId, name) => {
            const root = await mobileSync<string>({ type: 'open_project_backup', project, backupId, name });
            if (mounted) await onopenlocal(root);
          }} />
      {/key}
      {#if attachments}
        <button class="secondary" disabled={busy || attachmentPending} onclick={() => attachmentPicker?.click()}>Add attachment</button>
        <input bind:this={attachmentPicker} type="file" hidden accept="image/*,application/pdf,audio/*,video/*" onchange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void addAttachment([attachmentInput(file, false)]);
        }} />
        {#if attachmentPending}
          {#if discardingAttachment}
            <p>Discard the queued upload? Any note link to an attachment that hasn’t uploaded will stop working.</p>
            <div class="sync-actions">
              <button class="secondary" disabled={busy} onclick={discardAttachment}>Discard upload</button>
              <SettingsBackButton label="Keep queued upload" disabled={busy} onclick={() => { discardingAttachment = false; }} />
            </div>
          {:else}
            <p role="status">One attachment is waiting to upload.</p>
            <button class="secondary" disabled={busy} onclick={() => { discardingAttachment = true; }}>Discard queued upload…</button>
          {/if}
        {/if}
        {#if attachments.length}
          <ul class="sync-notes" aria-label="Synced attachments">
            {#each attachments as attachment (attachment.item)}
              <li>
                <button class="backlink" disabled={busy} onclick={() => openAttachment(attachment)}>{attachment.path}{attachment.pending ? ' · Queued' : ''}</button>
                {#if !attachment.pending}
                  <details><summary>Manage {fileName(attachment.path)}</summary>
                    <div class="sync-actions">
                      <button class="secondary" disabled={busy || attachmentPending} onclick={() => {
                        attachmentDestination = attachment.path;
                        attachmentAction = { kind: 'rename', file: attachment };
                      }}>Move or rename</button>
                      <button class="secondary" disabled={busy || attachmentPending} onclick={() => { attachmentAction = { kind: 'replace', file: attachment }; }}>Replace file</button>
                      <button class="secondary" disabled={busy || attachmentPending} onclick={() => { attachmentAction = { kind: 'delete', file: attachment }; }}>Delete from Sync…</button>
                    </div>
                  </details>
                {/if}
              </li>
            {/each}
          </ul>
        {:else}<p class="muted">No attachments available.</p>{/if}
        {#if attachmentAction}
          {@const action = attachmentAction}
          <div class="modal-form" role="group" aria-label={`Change ${fileName(action.file.path)}`}>
            {#if action.kind === 'rename'}
              <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void changeAttachment(); }}>
                <label>New attachment path <input bind:value={attachmentDestination} required disabled={busy} /></label>
                <button class="primary" type="submit" disabled={busy || !attachmentDestination.trim()}>Queue move</button>
              </form>
            {:else if action.kind === 'replace'}
              <label>Replace {fileName(action.file.path)}
                <input disabled={busy} type="file" accept="image/*,application/pdf,audio/*,video/*" onchange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (file) void addAttachment([attachmentInput(file, false)], '', undefined, action.file);
                }} />
              </label>
            {:else}
              <p>Delete {action.file.path} from Sync? Existing links may stop working.</p>
              <button class="secondary" disabled={busy} onclick={changeAttachment}>Queue deletion</button>
            {/if}
            <SettingsBackButton label="Cancel attachment change" disabled={busy} onclick={() => { attachmentAction = undefined; }} />
          </div>
        {/if}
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
      <details><summary>Project sync settings</summary>
        <p class="muted">Project ID <code>{project}</code></p>
        <button class="secondary" disabled={busy} onclick={() => {
          projectName = localProjects.find(({ id }) => id === project)?.name ?? '';
          renameProjectOpen = true;
        }}>Name this project</button>
      </details>
      {#key project}
        <LodeDevicePairing unlocked disabled={busy} {oncopy}
          request={(pairing) => mobileSync<DevicePairingReply>({ type: 'pair_device', project, pairing })}
          onaccepted={() => {}} />
      {/key}
    {/if}
  {:else}
    {#if localProjects.length}
      <h3>Available offline</h3>
      <ul class="sync-notes">
        {#each localProjects as { id, name } (id)}
          <li><button class="backlink" disabled={busy} onclick={() => select(id)}>{mobileSyncProjectName(id, name)}</button></li>
        {/each}
      </ul>
    {/if}
    <div class="sync-actions">
      <button class="secondary" disabled={busy} onclick={listCloud}>{cloudProjects ? 'Refresh cloud projects' : 'Find cloud projects'}</button>
    </div>
    {#if cloudProjects}
      {@const locked = cloudProjects.filter((id) => !localIds.has(id))}
      {#if locked.length}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void unlock(); }}>
          {#if locked.length > 1}
            <label>Cloud project
              <select bind:value={unlockProject} disabled={busy} required>
                <option value="">Choose the matching project</option>
                {#each locked as id (id)}<option value={id}>{mobileSyncProjectName(id)}</option>{/each}
              </select>
            </label>
          {/if}
          <label>Sync passphrase or recovery key
            <input bind:value={secret} type="password" autocomplete="off" maxlength="1024" disabled={busy} required />
          </label>
          {#if recovery}<label class="sync-check"><input type="checkbox" bind:checked={useAsPassphrase} disabled={busy} /> Treat this as a passphrase</label>{/if}
          <label>Project name on this device <input bind:value={projectName} maxlength="80" disabled={busy} /></label>
          <button class="primary" type="submit" disabled={busy || !unlockProject || !secret}>Unlock and open project</button>
        </form>
        {#if unlockProject}
          {@const id = unlockProject}
          {#key id}
            <LodeDevicePairing unlocked={false} disabled={busy} {oncopy}
              request={(pairing) => mobileSync<DevicePairingReply>({ type: 'pair_device', project: id, pairing })}
              onaccepted={async () => {
                localProjects = await listMobileSyncProjects();
                unlockProject = '';
                select(id);
              }} />
          {/key}
        {/if}
      {:else}
        <p class="muted">No additional cloud projects are available.</p>
      {/if}
    {/if}
  {/if}
  {#if error || listError}<p class="modal-error" role="alert">{error || listError}</p>{/if}
  {#if notice}<p class="muted" role="status">{notice}</p>{/if}
  {#if projectIssue}<p class="muted" role="status">{projectIssue}</p>{/if}
</section>

<style>
  .synced-editor { min-height: 15rem; display: grid; border: 1px solid var(--line); }
  .synced-image { max-width: 100%; max-height: 65vh; object-fit: contain; }
  .sync-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .sync-notes { list-style: none; padding: 0; margin: 0; }
  .sync-notes button { text-align: start; white-space: normal; overflow-wrap: anywhere; }
  .mobile-sync { min-width: 0; overflow-wrap: anywhere; }
  .mobile-sync-summary { display: grid; gap: 0.5rem; padding: 0.75rem; background: var(--field); border-radius: var(--lode-control-radius); }
  .mobile-sync-summary summary { cursor: pointer; }
  .mobile-sync textarea { width: 100%; resize: vertical; }
  .conflict-versions { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); gap: 0.75rem; }
  .conflict-version { min-width: 0; border: 1px solid var(--line); border-radius: var(--lode-control-radius); padding: 0.75rem; }
  .conflict-version h3, .conflict-version p { margin: 0 0 0.5rem; }
  .conflict-version pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
