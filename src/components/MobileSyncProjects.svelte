<script lang="ts">
  import { t } from '../lib/i18n.svelte';

  import SettingsBackButton from './SettingsBackButton.svelte';
  import LodeDevicePairing from './LodeDevicePairing.svelte';
  import LodeSyncProjectBackups, { type ProjectBackup } from './LodeSyncProjectBackups.svelte';
  import SyncNoteDiff from './SyncNoteDiff.svelte';
  import SyncNoteConflict from './SyncNoteConflict.svelte';
  import { mobileNoteConflict } from '../lib/sync-note-conflicts';
  import SyncStatusCard from './SyncStatusCard.svelte';
  import SyncAttachmentProgress from './SyncAttachmentProgress.svelte';
  import SyncQueuedEdits from './SyncQueuedEdits.svelte';
  import { restoreFileVersion } from '../lib/sync-recovery';
  import { syncStatus, type AttachmentTransfer, type SyncVerification } from '../lib/sync-activity';
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import { attachmentBase64, listMobileSyncProjects, mobileQueuedEdits, mobileSync, mobileSyncProjectName, restoreSyncedNoteLineEndings, setMobileAttachmentOffline, syncedNoteLimit, syncedNoteTooLarge, type MobileAttachmentList, type MobileSyncAttachment, type MobileSyncProject, type MobileSyncProgress, type DevicePairingReply } from '../lib/mobile-sync';
  import { renderMarkdown } from '../lib/markdown';
  import type { OrderedListMarker } from '../lib/ordered-list-style';
  import { normalizeLineEndings } from '../lib/text-cleanup';
  import { projectSettingsPath } from '../lib/project-settings';
  import { markdownSnapshot } from '../lib/editor-text';
  import { fileName, LinkResolver, parentPath, portableProjectPath, requirePortableProjectPath, type VaultLink } from '../lib/paths';
  import { attachmentInput, type AttachmentInput } from '../lib/attachments';
  import { markdownFileLink } from '../lib/markdown-file-link';
  import type { CaretPreferences } from '../lib/editor-caret';
  import type { KeyboardSettings } from '../lib/keyboard';
  import type { TypingPreferences } from '../lib/theme';

  let { initialProject, initialHistoryPath, initialHistoryItem, generation, recovered, issue, progress, listPattern, loadEditor, caret, typography, keyboard, showPasteOptions, previewTablePastes, namePastedImages, onpasteoptionschange, oncopy, onsync, onopen, onopenlocal, onediting, onbusy, onofflinechange, onverified, onnoteresolved }: {
    initialProject?: string; initialHistoryPath?: string; initialHistoryItem?: string;
    generation: number; recovered: number; issue: string; progress: MobileSyncProgress[]; listPattern: readonly OrderedListMarker[];
    loadEditor: () => Promise<typeof import('./Editor.svelte')>; caret: CaretPreferences; typography: TypingPreferences; keyboard: KeyboardSettings;
    showPasteOptions: boolean; previewTablePastes: boolean; namePastedImages: boolean; onpasteoptionschange: (enabled: boolean) => void;
    oncopy: (text: string) => Promise<void>; onsync: () => void; onediting: (editing: boolean) => void;
    onopen: (project: MobileSyncProject) => Promise<void>;
    onopenlocal: (root: string) => Promise<void>;
    onbusy: (busy: boolean) => void;
    onofflinechange: (project: string) => void;
    onverified: (project: string) => void;
    onnoteresolved: (project: string) => void;
  } = $props();

  type Summary = { item: string; path: string; state: 'synced' | 'queued' | 'conflict'; conflictSource?: string };
  type NoteContent = { path: string; text: string; operation: string };
  type OpenNote = NoteContent & { item: string; conflict: boolean };
  type ConflictSource = { state: 'downloaded'; note: NoteContent } | { state: 'deleted' | 'unavailable' };
  type Revision = { revision: string; recordedAt: string; path: string | null; deleted: boolean };
  type HistoryPage = { versions: Revision[]; before: string | null };
  type Comparison = { before: string | null; after: string | null; older: string; newer: string };

  let localProjects = $state<MobileSyncProject[]>([]);
  let localIds = $derived(new Set(localProjects.map(({ id }) => id)));
  let cloudProjects = $state<string[]>();
  let project = $state('');
  let unlockProject = $state('');
  let secret = $state('');
  let showUnlockSecret = $state(false);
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
  let resolvingNote = $state<string>();
  let edit = $state<string>();
  let newItem = $state<string>();
  let noteName = $state('');
  let renaming = $state(false);
  let deleting = $state(false);
  let attachmentList = $state.raw<MobileAttachmentList>();
  let attachments = $derived(attachmentList?.files);
  let upload = $derived(attachmentList?.upload);
  let attachmentTransfer = $state.raw<AttachmentTransfer | null>(null);
  let showAttachments = $state(false);
  let attachmentHeading = $state<HTMLHeadingElement>();
  let attachmentRequest = 0;
  let attachmentError = $state('');
  let attachmentPicker = $state<HTMLInputElement>();
  let discardingAttachment = $state(false);
  let attachmentView = $state<{ name: string; url: string; image: boolean }>();
  let attachmentAction = $state<{ kind: 'rename' | 'delete' | 'replace'; file: MobileSyncAttachment }>();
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
  let verifying = $state(false);
  let activityDetails = $state<HTMLDetailsElement>();
  let shownRecovery: number | undefined;
  let mounted = true;
  let resolver = $derived(new LinkResolver([...notes.filter((note) => note.state !== 'conflict'), ...(attachments ?? [])].map((item) => item.path)));
  let currentProgress = $derived(progress.find((entry) => entry.id === project));
  let projectIssue = $derived(issue || currentProgress?.issue || '');
  let lastSync = $derived(currentProgress?.lastSync ?? localProjects.find(({ id }) => id === project)?.lastSync);
  let queuedNotes = $derived(notes.filter((note) => note.state === 'queued' && portableProjectPath(note.path)));
  let notesToRename = $derived(notes.filter((note) => note.state !== 'conflict' && !portableProjectPath(note.path)));
  let noteConflicts = $derived(notes.filter((note) => note.state === 'conflict'));
  let status = $derived(syncStatus({
    issue: projectIssue, needsAttention: !!(listError || attachmentError),
    needsReview: !!(noteConflicts.length || notesToRename.length || upload?.renamePath),
    uploads: queuedNotes.length + Number(!!upload), more: currentProgress?.more, lastSync,
  }));
  let uploadStatus = $derived(upload?.renamePath ? t('Shorten the path to continue uploading.')
    : status.kind === 'offline' ? t('Waiting for internet.')
    : status.kind === 'subscription' ? t('Waiting for an active subscription.')
    : currentProgress?.attachmentIssue || t('Waiting to upload.'));

  $effect(() => {
    const selected = project;
    const queued = upload;
    attachmentTransfer = null;
    if (!selected || !queued || queued.renamePath) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      const current = await mobileSync<AttachmentTransfer | null>({
        type: 'attachment_progress', project: selected,
      }).catch(() => null);
      if (stopped) return;
      attachmentTransfer = current;
      timer = setTimeout(refresh, 1000);
    }
    void refresh();
    return () => { stopped = true; clearTimeout(timer); };
  });

  function message(failure: unknown) {
    return typeof failure === 'string' ? failure
      : failure instanceof Error ? failure.message : 'Lode Sync could not complete the request.';
  }

  async function run(task: () => Promise<void>) {
    if (busy) return;
    busy = true;
    error = notice = '';
    try { await task(); }
    catch (failure) { error = message(failure); }
    finally { busy = false; }
  }

  function verifySync() {
    const selected = project;
    return run(async () => {
      verifying = true;
      try {
        const { checked, fetched, localOnly } = await mobileSync<SyncVerification>({ type: 'verify_sync', project: selected });
        notice = t('Checked {checked} cloud records and re-fetched {fetched}. Kept {localOnly} indexed records not listed in the cloud.', { checked, fetched, localOnly });
      } catch (failure) {
        error = t('Could not verify Sync: {detail}', { detail: message(failure) });
      } finally {
        verifying = false;
        onverified(selected);
        onsync();
      }
    });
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
      notice = t('Both versions were saved. Look for the recovered copy in your notes.');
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
        notice = t('This note was removed from the synced project.');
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
        notes = saved.filter(({ path, state }) => path !== projectSettingsPath || state === 'conflict');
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
    if (selected) untrack(() => { void refreshAttachments(); });
  });
  $effect(() => { onediting(edit !== undefined || captureOpen || renaming || deleting || renameProjectOpen || (busy && !!resolvingNote)); });
  $effect(() => { onbusy(busy); });
  onDestroy(() => { mounted = false; onediting(false); onbusy(false); closeAttachment(); });

  function select(id: string) {
    project = id;
    resolvingNote = undefined;
    notes = [];
    attachmentList = undefined;
    showAttachments = discardingAttachment = false;
    attachmentAction = undefined;
    closeAttachment();
    openNote = undefined;
    closeHistory();
    captureOpen = false;
    renameProjectOpen = false;
    projectName = '';
    error = listError = attachmentError = notice = '';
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
        showUnlockSecret = false;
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
      notice = t('Saved to Inbox on this device.');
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
      notice = t('Note text restored on this device. Lode will sync it automatically.');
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
      notice = conflict ? t('Both versions were saved. Open the original note to resolve the conflict.') : t('Saved on this device.');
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
      notice = t('Deleted on this device. The deletion will sync.');
      onsync();
    });
  }

  function recover(note: OpenNote) {
    return run(async () => {
      await mobileSync({ type: 'recover', project, item: note.item, operation: note.operation });
      openNote = undefined;
      localGeneration += 1;
      notice = t('Saved a new Inbox note on this device.');
      onsync();
    });
  }

  async function listAttachments() {
    showAttachments = true;
    await tick();
    attachmentHeading?.focus();
    await refreshAttachments();
  }

  async function refreshAttachments() {
    const selected = project;
    const request = ++attachmentRequest;
    try {
      const list = await mobileSync<MobileAttachmentList>({ type: 'attachments', project: selected });
      if (!mounted || project !== selected || request !== attachmentRequest) return;
      attachmentList = list;
      attachmentError = '';
      if (!list.upload) discardingAttachment = false;
    } catch (failure) {
      if (mounted && project === selected && request === attachmentRequest) attachmentError = message(failure);
    }
  }

  function renameQueuedAttachment(form: HTMLFormElement) {
    const requested = String(new FormData(form).get('path') ?? '').trim();
    return run(async () => {
      const path = requirePortableProjectPath(requested);
      await mobileSync({ type: 'rename_attachment_draft', project, path });
      await refreshAttachments();
      onsync();
    });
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
      notice = t('Attachment change queued for sync.');
      onsync();
    });
  }

  function addAttachment(files: AttachmentInput[], origin = '', insert?: (markdown: string) => boolean, replacement?: MobileSyncAttachment) {
    if (!files.length) return;
    return run(async () => {
      if (files.length !== 1) throw 'Add one attachment at a time.';
      const [{ file, name }] = files;
      const base64 = await attachmentBase64(file);
      const path = await mobileSync<string>({ type: 'queue_attachment', project, folder: parentPath(origin), name, base64,
        replacement: replacement && { item: replacement.item, revision: replacement.revision } });
      attachmentAction = undefined;
      insert?.(markdownFileLink(origin, path, name));
      await refreshAttachments();
      notice = `${name} saved on this device and queued for upload.`;
      onsync();
    });
  }

  function openAttachment(attachment: MobileSyncAttachment) {
    return run(async () => { await downloadAttachment(attachment); });
  }

  async function downloadAttachment(attachment: MobileSyncAttachment) {
    const file = await mobileSync<{ path: string; base64: string }>({
      type: 'download_attachment', project, item: attachment.item, revision: attachment.revision, offline: !navigator.onLine,
    });
    if (!mounted) return;
    const content = atob(file.base64);
    const bytes = new Uint8Array(content.length);
    for (let at = 0; at < content.length; at++) bytes[at] = content.charCodeAt(at);
    const extension = file.path.split('.').at(-1)?.toLowerCase();
    const mime = extension && ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif' } as Record<string, string>)[extension];
    closeAttachment();
    attachmentView = { name: fileName(file.path), url: URL.createObjectURL(new Blob([bytes], { type: mime || 'application/octet-stream' })), image: Boolean(mime) };
  }

  function changeOfflineAvailability(attachment: MobileSyncAttachment) {
    return run(async () => {
      const keep = !attachment.availableOffline;
      await setMobileAttachmentOffline(project, attachment, keep);
      onofflinechange(project);
      await refreshAttachments();
      notice = keep ? t('{name} is available offline.', { name: fileName(attachment.path) }) : t('Offline copy removed from this phone.');
    });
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
    <p role="status">{t('Opening editor…')}</p>
  {:then { default: Editor }}
    <div class="synced-editor">
      <Editor value={edit ?? ''} {path} {resolver} vault={null} {listPattern} {caret} {typography} {keyboard}
        {showPasteOptions} {previewTablePastes} {onpasteoptionschange} imagePasteFolder={namePastedImages ? parentPath(path) : undefined}
        fileChangePending={busy} live={false} showLineNumbers={false} toolbar="hidden" typewriter={false}
        onchange={({ state }) => { edit = markdownSnapshot(state.doc); }} onselection={() => {}} onnavigate={navigate}
        onwikisuggestions={async () => []} oncreatelink={async () => {}} onpaste={() => {}} {oncopy}
        allowAttachments onattach={async (files, insert) => { await addAttachment(files, path, insert); }} ontoggleoverwrite={() => {}}
        oncommanderror={(failure) => { error = message(failure); }} onfindreplace={() => {}}
        oninserttemplate={() => {}} oninsertemoji={() => {}} oninsertfootnote={() => {}} />
    </div>
  {:catch}
    <label>{t("Markdown")} <textarea bind:value={edit} rows="12" disabled={busy}></textarea></label>
  {/await}
{/snippet}

{#snippet noteLimit(tooLarge: boolean)}
  <p class="muted" role="status">{syncedNoteLimit}{#if tooLarge} {t("Shorten this draft before saving.")}{/if}</p>
{/snippet}

<section class="modal-form mobile-sync" aria-label={t('Synced projects')} aria-busy={busy}>
  {#if project}
    <div class="sync-actions">
      <SettingsBackButton label={t("Back to synced projects")} disabled={busy || captureOpen || edit !== undefined || renaming || deleting || renameProjectOpen} onclick={() => select('')} />
    </div>
    {#if renameProjectOpen}
      <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void renameProject(); }}>
        <label>{t("Project name on your synced devices")} <input bind:value={projectName} maxlength="80" disabled={busy} required /></label>
        <div class="sync-actions">
          <button type="submit" class="primary" disabled={busy}>{t("Save project name")}</button>
          <SettingsBackButton label={t("Cancel rename")} disabled={busy} onclick={() => { renameProjectOpen = false; }} />
        </div>
      </form>
    {:else if attachmentView}
      <div class="sync-actions">
        <SettingsBackButton label={t("Back from attachment")} disabled={busy} onclick={closeAttachment} />
        <a href={attachmentView.url} download={attachmentView.name}>{t("Download")} {attachmentView.name}</a>
      </div>
      {#if attachmentView.image}<img class="synced-image" src={attachmentView.url} alt={attachmentView.name} />{/if}
    {:else if captureOpen}
      <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void saveCapture(); }}>
        <label>{t("New Inbox capture")}
          <textarea bind:this={captureInput} bind:value={draft} rows="6" disabled={busy} required></textarea>
        </label>
        {@render noteLimit(captureTooLarge)}
        <div class="sync-actions">
          <button class="primary" type="submit" disabled={busy || !draft.trim() || captureTooLarge}>{t("Save to Inbox")}</button>
          <SettingsBackButton label={draft ? t('Discard draft and go back') : t('Back to synced notes')} disabled={busy}
            onclick={() => { draft = ''; captureOpen = false; }} />
        </div>
      </form>
    {:else if newItem}
      <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void createNote(); }}>
        <label>{t("Note name")} <input bind:value={noteName} required disabled={busy} /></label>
        {@render noteEditor(noteName.trim() ? markdownPath(noteName) : 'Untitled.md')}
        {@render noteLimit(editTooLarge)}
        <div class="sync-actions">
          <button class="primary" type="submit" disabled={busy || !noteName.trim() || editTooLarge}>{t("Create note")}</button>
          <SettingsBackButton label={t("Discard new note")} disabled={busy} onclick={finishEdit} />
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
            <button class="primary" type="submit" disabled={busy || editTooLarge || edit === normalizeLineEndings(note.text)}>{t("Save note")}</button>
            <SettingsBackButton label={edit === normalizeLineEndings(note.text) ? t('Back to note') : t('Discard changes and go back')}
              disabled={busy} onclick={finishEdit} />
          </div>
        </form>
      {:else if renaming}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void renameNote(note); }}>
          <label>{t("Note path")} <input bind:value={noteName} required disabled={busy} /></label>
          <div class="sync-actions">
            <button class="primary" type="submit" disabled={busy || !noteName.trim()}>{t("Rename note")}</button>
            <SettingsBackButton label={t("Cancel rename")} disabled={busy} onclick={() => { renaming = false; }} />
          </div>
        </form>
      {:else if deleting}
        <p>{t('Delete this note from all synced devices?')}</p>
        <div class="sync-actions">
          <button class="secondary" disabled={busy} onclick={() => deleteNote(note)}>{t("Delete note everywhere")}</button>
          <SettingsBackButton label={t("Cancel deletion")} disabled={busy} onclick={() => { deleting = false; }} />
        </div>
      {:else if resolvingNote === note.item}
        {@const resolver = mobileNoteConflict(project, note.item)}
        <h3>{t('Resolve conflict')}</h3>
        <SettingsBackButton label={t('Back to note')} disabled={busy} onclick={() => { resolvingNote = undefined; }} />
        <SyncNoteConflict load={resolver.load} apply={resolver.apply} onbusy={(working) => { busy = working; }}
          onresolved={() => {
            resolvingNote = undefined;
            localGeneration += 1;
            onnoteresolved(project);
            onsync();
            void mobileSync<NoteContent | null>({ type: 'read', project, item: note.item, conflict: false }).then((latest) => {
              if (openNote?.item === note.item) openNote = latest ? { ...latest, item: note.item, conflict: false } : undefined;
            }).catch((failure) => { error = message(failure); });
          }} />
      {:else if history}
        <h3>{t('Version history')}</h3>
        <SettingsBackButton label={t("Back to note")} disabled={busy} onclick={closeHistory} />
        {#if history.versions.length > 1}
          <label>{t("Compare with")} <select bind:value={compareWith} disabled={busy} onchange={() => { comparison = undefined; restoreOpen = false; }}>
            {#each history.versions as version, index (version.revision)}
              <option value={version.revision}>{index === 0 ? t('Current cloud version') : new Date(version.recordedAt).toLocaleString()}</option>
            {/each}
          </select></label>
          <ul class="sync-notes">
            {#each history.versions as version, index (version.revision)}
              <li>
                <button class="backlink" disabled={busy || version.revision === compareWith} onclick={() => compareHistory(note, version.revision)}>
                  {index === 0 ? t('Current cloud version') : new Date(version.recordedAt).toLocaleString()}{version.deleted ? ' · ' + t('Deleted') : ''}{version.path && version.path !== note.path ? ` · ${version.path}` : ''}
                </button>
              </li>
            {/each}
          </ul>
        {:else}<p class="muted">{t("No earlier versions are available.")}</p>{/if}
        {#if history.before}
          <button class="secondary" disabled={busy} onclick={() => run(() => loadHistory(note.item, history?.before ?? null))}>{t("Load older versions")}</button>
        {/if}
        {#if comparison}
          {#key comparison}
            <SyncNoteDiff before={comparison.before} after={comparison.after} beforeLabel={t('Earlier version')} afterLabel={comparison.newer === history.versions[0]?.revision ? t('Current cloud version') : t('Later version')} />
          {/key}
          {#if comparison.before !== null}
            {#if restoreOpen}
              {@const earlier = history.versions.find(({ revision }) => revision === comparison?.older)}
              <section class="modal-form" aria-label={restoreFileVersion}>
                <p>{t("Use the note text from")} {earlier ? new Date(earlier.recordedAt).toLocaleString() : 'the earlier version'}.</p>
                <p>{t("Save to")} <strong>{note.path}</strong> {t("on this phone. The name and folder stay the same. The restored text waits to sync.")}</p>
                <p class="muted">{t('If this note already has a queued edit, sync that edit first.')}</p>
                <SyncQueuedEdits load={() => mobileQueuedEdits(project)}>
                  {#snippet children(checking)}
                    <div class="sync-actions">
                      <button class="primary" disabled={busy || checking} onclick={() => comparison && restoreText(note, comparison.older)}>{restoreFileVersion}</button>
                      <SettingsBackButton label={t("Cancel restore")} disabled={busy} onclick={() => { restoreOpen = false; }} />
                    </div>
                  {/snippet}
                </SyncQueuedEdits>
              </section>
            {:else}<button class="secondary" disabled={busy} onclick={() => { restoreOpen = true; }}>{restoreFileVersion}…</button>{/if}
          {/if}
        {/if}
      {:else}
        <div class="sync-actions">
          <SettingsBackButton label={t("Back to synced notes")} disabled={busy} onclick={() => { openNote = undefined; }} />
          {#if note.conflict}
            <button class="primary" disabled={busy} onclick={() => recover(note)}>{t("Save as a new Inbox note")}</button>
          {:else}
            {#if noteConflicts.some(({ conflictSource }) => conflictSource === note.item)}
              <button class="secondary" disabled={busy} onclick={() => { resolvingNote = note.item; }}>{t('Resolve conflict')}</button>
            {/if}
            <button class="primary" disabled={busy} onclick={() => beginEdit(note)}>{t("Edit note")}</button>
            <button class="secondary" disabled={busy} onclick={() => run(() => loadHistory(note.item, null))}>{t("Version history")}</button>
            <button class="secondary" disabled={busy} onclick={() => { noteName = note.path; renaming = true; }}>{t("Rename")}</button>
            <button class="secondary" disabled={busy} onclick={() => { deleting = true; }}>{t("Delete…")}</button>
          {/if}
        </div>
        {#if note.conflict}
          <div class="conflict-versions">
            <article class="conflict-version" aria-label={t('Saved draft')}>
              <h3>{t('Saved draft')}</h3>
              <p class="muted">{note.path}</p>
              <pre>{note.text}</pre>
            </article>
            <article class="conflict-version" aria-label={t('Last downloaded version')}>
              <h3>{t('Last downloaded version')}</h3>
              {#if conflictSource?.state === 'downloaded'}
                <p class="muted">{conflictSource.note.path}</p>
                <pre>{conflictSource.note.text}</pre>
              {:else if conflictSource?.state === 'deleted'}
                <p class="muted">{t('Sync downloaded a deletion for the original note.')}</p>
              {:else if conflictSource?.state === 'unavailable'}
                <p class="muted">{t('A matching version is unavailable on this device.')}</p>
              {:else if conflictSourceError}
                <p class="modal-error" role="alert">{conflictSourceError}</p>
              {:else}
                <p class="muted" role="status">{t('Loading the downloaded version…')}</p>
              {/if}
            </article>
          </div>
          {#if conflictSource?.state === 'downloaded'}
            <details>
              <summary>{t('Compare versions')}</summary>
              <SyncNoteDiff before={conflictSource.note.text} after={note.text}
                beforeLabel={t('Last downloaded version')} afterLabel={t('Saved draft')} />
            </details>
          {/if}
        {:else}
          <article class="markdown-body" use:protectPreview aria-label={t('Markdown note')}>{@html renderMarkdown(note.text, { listPattern })}</article>
        {/if}
      {/if}
    {:else}
      <SyncStatusCard label={status.label} project={mobileSyncProjectName(project, localProjects.find(({ id }) => id === project)?.name)} {lastSync}
        detail={status.kind === 'offline' ? t('Sync will try again when you’re connected.')
          : status.kind === 'subscription' ? t('Uploads need an active subscription. Manage it in Lode on desktop.')
           : status.kind === 'attention' ? projectIssue || listError || attachmentError : undefined}>
        {#if status.kind === 'review'}
          <button class="primary" disabled={busy} onclick={() => {
            if (!activityDetails) return;
            activityDetails.open = true;
            activityDetails.querySelector('summary')?.focus();
          }}>{t("Review changes")}</button>
        {:else}
          <button class="secondary" disabled={busy} onclick={onsync}>{status.kind === 'subscription' ? t('Check for downloads')
            : status.kind === 'attention' || status.kind === 'offline' ? t('Try again') : t('Sync now')}</button>
        {/if}
        <button class="secondary" disabled={busy || status.kind === 'offline'} onclick={verifySync}>
          {verifying ? t('Verifying Sync…') : t('Verify Sync')}
        </button>
      </SyncStatusCard>
      {#key project}
        <LodeDevicePairing unlocked disabled={busy}
          request={(pairing) => mobileSync<DevicePairingReply>({ type: 'pair_device', project, pairing })}
          onaccepted={() => {}} />
      {/key}
        {#if queuedNotes.length || noteConflicts.length || notesToRename.length || upload}
          <details bind:this={activityDetails} open={!!upload}>
            <summary>{t('Sync activity')}</summary>
            {#if queuedNotes.length}
              <p>{status.kind === 'subscription' ? t('Notes saved on this device') : t('Notes waiting to upload')}</p>
              <ul class="sync-notes">{#each queuedNotes as note (note.item)}<li>{note.path}</li>{/each}</ul>
            {/if}
            {#if upload}
              <p>{t('Attachment saved on this phone')}</p>
              <ul class="sync-notes">
                <li>
                  <strong>{upload.path}</strong> <span class="muted">· {uploadStatus}</span>
                  {#if attachmentTransfer}<SyncAttachmentProgress progress={attachmentTransfer} />{/if}
                </li>
              </ul>
              <button class="secondary" disabled={busy} onclick={listAttachments}>{t("Manage queued attachment")}</button>
            {/if}
            {#if notesToRename.length}
              <p>{t('Open a saved note to shorten its path.')}</p>
              <ul class="sync-notes">{#each notesToRename as note (note.item)}
                <li><button class="backlink" disabled={busy} onclick={() => read(note)}>{note.path}</button></li>
              {/each}</ul>
            {/if}
            {#if noteConflicts.length}
              <p>{t('Saved copies to review')}</p>
              <ul class="sync-notes">{#each noteConflicts as note (note.item)}
                <li><button class="backlink" disabled={busy} onclick={() => read(note)}>{note.path}</button></li>
              {/each}</ul>
            {/if}
          </details>
        {/if}
      <div class="sync-actions">
        <button class="primary" disabled={busy} onclick={() => run(async () => {
          const saved = localProjects.find(({ id }) => id === project);
          if (saved) await onopen(saved);
        })}>{t("Open in workspace")}</button>
        <button class="secondary" disabled={busy} onclick={beginNewNote}>{t("New note")}</button>
        <button class="secondary" disabled={busy} onclick={() => { captureOpen = true; }}>{t("Quick capture to Inbox")}</button>
        <button class="secondary" disabled={busy} onclick={listAttachments}>{showAttachments ? t('Refresh attachments') : t('Attachments')}</button>
      </div>
      {#key project}
        <LodeSyncProjectBackups mobile projectId={project}
          name={mobileSyncProjectName(project, localProjects.find(({ id }) => id === project)?.name)}
          disabled={busy} onbusy={(working) => { busy = working; }}
          queuedEdits={() => mobileQueuedEdits(project)}
          list={() => mobileSync<ProjectBackup[]>({ type: 'list_project_backups', project })}
          recover={async (backupId, name) => {
            const root = await mobileSync<string>({ type: 'open_project_backup', project, backupId, name });
            if (mounted) await onopenlocal(root);
          }} />
      {/key}
      {#if showAttachments}
        <h3 bind:this={attachmentHeading} tabindex="-1">{t("Attachments")}</h3>
        <p class="muted">{t('Choose Keep offline before going offline. Lode saves the current version on this phone.')}</p>
      {/if}
      {#if showAttachments && attachments}
        <button class="secondary" disabled={busy || !!upload} onclick={() => attachmentPicker?.click()}>{t("Add attachment")}</button>
        <input bind:this={attachmentPicker} type="file" hidden accept="image/*,application/pdf,audio/*,video/*" onchange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = '';
          if (file) void addAttachment([attachmentInput(file, false)]);
        }} />
        {#if upload}
          {#if discardingAttachment}
            <p>{t('Discard the queued upload? Any note link to an attachment that hasn’t uploaded will stop working.')}</p>
            <div class="sync-actions">
              <button class="secondary" disabled={busy} onclick={discardAttachment}>{t("Discard upload")}</button>
              <SettingsBackButton label={t("Keep queued upload")} disabled={busy} onclick={() => { discardingAttachment = false; }} />
            </div>
          {:else if upload.renamePath !== null}
            <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void renameQueuedAttachment(event.currentTarget); }}>
              <p>{t('This attachment was saved on this device. Shorten its path to continue uploading.')}</p>
              <label>{t("Attachment path")} <input name="path" value={upload.renamePath} required disabled={busy} /></label>
              <button class="primary" type="submit" disabled={busy}>{t("Rename queued attachment")}</button>
            </form>
          {:else}
            <p role="status">{fileName(upload.path)} · {uploadStatus}</p>
            {#if attachmentTransfer}<SyncAttachmentProgress progress={attachmentTransfer} />{/if}
            <button class="secondary" disabled={busy} onclick={() => { discardingAttachment = true; }}>{t("Discard queued upload…")}</button>
          {/if}
        {/if}
        {#if attachments.length}
          <ul class="sync-notes" aria-label={t('Synced attachments')}>
            {#each attachments as attachment (attachment.item)}
              <li>
                <button class="backlink" disabled={busy} onclick={() => openAttachment(attachment)}>{attachment.path}{attachment.pending ? ' · Queued' : ''}</button>
                <div class="sync-actions attachment-availability">
                  <span class="muted">{attachment.availableOffline ? t('Available offline') : t('Needs internet')}</span>
                  <button class="secondary" disabled={busy} onclick={() => changeOfflineAvailability(attachment)}>
                    {attachment.availableOffline ? t('Remove offline copy') : t('Keep offline')}
                  </button>
                </div>
                {#if !attachment.pending}
                  <details><summary>{t("Manage")} {fileName(attachment.path)}</summary>
                    <div class="sync-actions">
                      <button class="secondary" disabled={busy || !!upload} onclick={() => {
                        attachmentDestination = attachment.path;
                        attachmentAction = { kind: 'rename', file: attachment };
                      }}>{t("Move or rename")}</button>
                      <button class="secondary" disabled={busy || !!upload} onclick={() => { attachmentAction = { kind: 'replace', file: attachment }; }}>{t("Replace file")}</button>
                      <button class="secondary" disabled={busy || !!upload} onclick={() => { attachmentAction = { kind: 'delete', file: attachment }; }}>{t("Delete from Sync…")}</button>
                    </div>
                  </details>
                {/if}
              </li>
            {/each}
          </ul>
        {:else}<p class="muted">{t("No attachments available.")}</p>{/if}
        {#if attachmentAction}
          {@const action = attachmentAction}
          <div class="modal-form" role="group" aria-label={t('Change {name}', { name: fileName(action.file.path) })}>
            {#if action.kind === 'rename'}
              <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void changeAttachment(); }}>
                <label>{t("New attachment path")} <input bind:value={attachmentDestination} required disabled={busy} /></label>
                <button class="primary" type="submit" disabled={busy || !attachmentDestination.trim()}>{t("Queue move")}</button>
              </form>
            {:else if action.kind === 'replace'}
              <label>{t("Replace")} {fileName(action.file.path)}
                <input disabled={busy} type="file" accept="image/*,application/pdf,audio/*,video/*" onchange={(event) => {
                  const file = event.currentTarget.files?.[0];
                  event.currentTarget.value = '';
                  if (file) void addAttachment([attachmentInput(file, false)], '', undefined, action.file);
                }} />
              </label>
            {:else}
              <p>{t("Delete")} {action.file.path} {t("from Sync? Existing links may stop working.")}</p>
              <button class="secondary" disabled={busy} onclick={changeAttachment}>{t("Queue deletion")}</button>
            {/if}
            <SettingsBackButton label={t("Cancel attachment change")} disabled={busy} onclick={() => { attachmentAction = undefined; }} />
          </div>
        {/if}
      {/if}
      <h3>{t('Synced notes')}</h3>
      {#if notes.length}
        <ul class="sync-notes">
          {#each notes as note (`${note.item}:${note.state === 'conflict'}`)}
            <li><button class="backlink" disabled={busy} onclick={() => read(note)}>
              {note.path}{note.state === 'conflict' ? ' · Saved conflict' : !portableProjectPath(note.path) ? ' · Rename to sync' : note.state === 'queued' ? ' · Queued' : ''}
            </button></li>
          {/each}
        </ul>
      {:else if !listError}
        <p class="muted">{t('No notes saved for offline reading yet.')}</p>
      {/if}
      <details><summary>{t('Project sync settings')}</summary>
        <p class="muted">{t("Project ID")} <code>{project}</code></p>
        <button class="secondary" disabled={busy} onclick={() => {
          projectName = localProjects.find(({ id }) => id === project)?.name ?? '';
          renameProjectOpen = true;
        }}>{t("Name this project")}</button>
      </details>
    {/if}
  {:else}
    <SyncStatusCard label={localProjects.length ? t('Saved on this device') : t('Choose a project to sync')}
      detail={localProjects.length ? t('Open an offline project or find a project from another device.') : undefined}>
      <button class="primary" disabled={busy} onclick={listCloud}>{cloudProjects ? t('Refresh cloud projects') : t('Find cloud projects')}</button>
    </SyncStatusCard>
    {#if localProjects.length}
      <h3>{t('Available offline')}</h3>
      <ul class="sync-notes">
        {#each localProjects as { id, name } (id)}
          <li><button class="backlink" disabled={busy} onclick={() => select(id)}>{mobileSyncProjectName(id, name)}</button></li>
        {/each}
      </ul>
    {/if}
    {#if cloudProjects}
      {@const locked = cloudProjects.filter((id) => !localIds.has(id))}
      {#if locked.length}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void unlock(); }}>
          {#if locked.length > 1}
            <label>{t("Cloud project")}
              <select bind:value={unlockProject} disabled={busy} required onchange={() => {
                secret = '';
                showUnlockSecret = useAsPassphrase = false;
              }}>
                <option value="">{t('Choose the matching project')}</option>
                {#each locked as id (id)}<option value={id}>{mobileSyncProjectName(id)}</option>{/each}
              </select>
            </label>
          {/if}
          <p class="muted">{t('You’re signed in. Enter the passphrase you chose for this project or the recovery key you saved during setup. If the project is unlocked on another device, you can also use device approval below.')}</p>
          <label>{t("Sync passphrase or recovery key")}
            <input bind:value={secret} type={showUnlockSecret ? 'text' : 'password'} autocomplete="off"
              autocapitalize="off" spellcheck="false" maxlength="1024" disabled={busy} required />
          </label>
          <div class="sync-actions">
            <button type="button" class="secondary" disabled={busy} onclick={() => { showUnlockSecret = !showUnlockSecret; }}>
              {recovery && !useAsPassphrase
                ? (showUnlockSecret ? t('Hide recovery key') : t('Show recovery key'))
                : (showUnlockSecret ? t('Hide passphrase') : t('Show passphrase'))}
            </button>
          </div>
          {#if recovery}<label class="sync-check"><input type="checkbox" bind:checked={useAsPassphrase} disabled={busy} /> {t("Treat this as a passphrase")}</label>{/if}
          <label>{t("Project name on this device")} <input bind:value={projectName} maxlength="80" disabled={busy} /></label>
          <button class="primary" type="submit" disabled={busy || !unlockProject || !secret}>{t("Unlock and open project")}</button>
        </form>
        {#if unlockProject}
          {@const id = unlockProject}
          {#key id}
            <LodeDevicePairing unlocked={false} disabled={busy}
              request={(pairing) => mobileSync<DevicePairingReply>({ type: 'pair_device', project: id, pairing })}
              onaccepted={async () => {
                localProjects = await listMobileSyncProjects();
                unlockProject = secret = '';
                showUnlockSecret = useAsPassphrase = false;
                select(id);
              }} />
          {/key}
        {/if}
      {:else}
        <p class="muted">{t('No additional cloud projects are available.')}</p>
      {/if}
    {/if}
  {/if}
  {#if error || listError || attachmentError}<p class="modal-error" role="alert">{error || listError || attachmentError}</p>{/if}
  {#if notice}<p class="muted" role="status">{notice}</p>{/if}
  {#if projectIssue && !project}<p class="muted" role="status">{projectIssue}</p>{/if}
</section>

<style>
  .synced-editor { min-height: 15rem; display: grid; border: 1px solid var(--line); }
  .synced-image { max-width: 100%; max-height: 65vh; object-fit: contain; }
  .sync-actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .attachment-availability { align-items: center; margin-block: 0.25rem; }
  .sync-notes { list-style: none; padding: 0; margin: 0; }
  .sync-notes button { text-align: start; white-space: normal; overflow-wrap: anywhere; }
  .mobile-sync { min-width: 0; padding: 0; overflow-wrap: anywhere; }
  .mobile-sync summary { cursor: pointer; }
  .mobile-sync textarea { width: 100%; resize: vertical; }
  .conflict-versions { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); gap: 0.75rem; }
  .conflict-version { min-width: 0; border: 1px solid var(--line); border-radius: var(--lode-control-radius); padding: 0.75rem; }
  .conflict-version h3, .conflict-version p { margin: 0 0 0.5rem; }
  .conflict-version pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
