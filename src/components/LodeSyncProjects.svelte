<script lang="ts">
  import SettingsBackButton from './SettingsBackButton.svelte';
  import { invoke } from '@tauri-apps/api/core';
  import { onDestroy, tick } from 'svelte';
  import { DesktopVault } from '../lib/vault';
  import LodeDevicePairing from './LodeDevicePairing.svelte';
  import LodeSyncProjectBackups, { type ProjectBackup } from './LodeSyncProjectBackups.svelte';
  import type { DevicePairing, DevicePairingReply } from '../lib/mobile-sync';
  import { syncActivityLabel, type QueuedAttachment, type SyncActivity, type SyncRound } from '../lib/sync-activity';
  import SyncNoteDiff from './SyncNoteDiff.svelte';

  let { vault, canEnroll, subscriptionKnown, disabled, inspectProject, onopen, onsync, round, issue, historyPath }: {
    vault?: DesktopVault | null; canEnroll: boolean; subscriptionKnown: boolean; disabled: boolean; inspectProject?: boolean;
    onopen: (root: string) => Promise<void>;
    onsync?: () => void;
    round?: SyncRound; issue: string; historyPath?: string;
  } = $props();

  type Entry = { path: string; kind: 'note' | 'folder' | 'attachment'; bytes: number };
  type ReviewedEntry = Entry & { blockedReason: string | null };
  type Selection = { folders: string[]; excludedNotes: string[]; attachments: boolean; automaticAttachments: boolean; followAttachmentChanges: boolean };
  type Catalog = { state: 'available'; entries: Entry[] }
    | { state: 'pending' | 'enrolled' | 'linked'; projectId: string; paused: boolean; uploadApproved: boolean; recoveryCopy?: boolean }
    | { state: 'other_account' };
  type Draft = { draftId: string; entries: ReviewedEntry[]; recoveryKey: string };
  type UploadDraft = Omit<Draft, 'recoveryKey'>;
  type UploadCatalog = { entries: Entry[]; selection: Selection; exclusionReviewNeeded: boolean };
  type CloudProject = { projectId: string; unlocked: boolean; name?: string | null; repairable?: boolean };
  type CloudAttachment = { itemId: string; revision: string; path: string; bytes: number };
  type AttachmentUploads = { entries: Entry[]; queued: QueuedAttachment | null };
  const reviewReasons = {
    externalRemoval: 'This file is missing from the local project.',
    outsideUploadScope: 'This file moved outside the upload selection.',
    outsideSourceScope: 'This file moved into the upload selection from a folder you excluded.',
    localChange: 'The cloud version changed. The local file could not be verified and was kept.',
    occupiedDestination: 'A local file already occupies the new cloud path.',
    outsideDownloadScope: 'The cloud file moved outside the download selection.',
  };
  type AttachmentReview = Pick<CloudAttachment, 'itemId' | 'revision' | 'path'> & {
    destination: string | null; reason: keyof typeof reviewReasons;
  };
  type HistoryItem = { itemId: string; path: string; kind: 'note' | 'attachment'; deleted: boolean };
  type HistoryRevision = { revision: string; recordedAt: string; path: string | null; preview: string | null; deleted: boolean };
  type HistoryPage = { versions: HistoryRevision[]; before: string | null; currentRevision: string };
  type Comparison = { before: string | null; after: string | null };
  type NoteReview = { path: string; saved: string; otherPath: string | null; other: string | null };
  type Action =
    | { type: 'catalog' | 'retry' | 'upload_catalog' | 'list_attachments' | 'attachment_upload_catalog' | 'history_items' | 'activity'; root: string }
    | { type: 'note_review'; root: string; path: string; keepBoth: boolean }
    | { type: 'download_attachment'; root: string; itemId: string; revision: string }
    | { type: 'queue_attachment'; root: string; path: string }
    | { type: 'resume_attachment_upload'; root: string; operationId: string; approvalId: string }
    | { type: 'cancel_attachment_upload'; root: string; operationId: string }
    | { type: 'attachment_reviews'; root: string }
    | { type: 'resolve_attachment_review'; root: string; itemId: string; revision: string; deleteCloud: boolean }
    | { type: 'history_page'; root: string; itemId: string; before: string | null }
    | { type: 'compare_history'; root: string; itemId: string; before: string; after: string }
    | { type: 'restore_revision'; root: string; itemId: string; revision: string; currentRevision: string }
    | ({ type: 'prepare'; root: string; passphrase: string; exclusive: boolean } & Selection)
    | ({ type: 'preview_upload'; root: string; exclusive: boolean; previousExclusions: string[]; previousExclusionReviewNeeded: boolean } & Selection)
    | { type: 'confirm'; root: string; draftId: string; recoverySaved: boolean }
    | { type: 'confirm_upload'; root: string; draftId: string }
    | { type: 'set_paused'; root: string; paused: boolean }
    | { type: 'discard'; draftId: string }
    | { type: 'list' }
    | { type: 'name_project'; projectId: string; name: string }
    | { type: 'pair_device'; projectId: string; pairing: DevicePairing }
    | { type: 'delete_cloud_project'; projectId: string; confirmation: string }
    | { type: 'disconnect_missing_project'; root: string; projectId: string }
    | { type: 'unlock'; projectId: string; secret: string; recovery: boolean }
    | { type: 'link'; root: string; projectId: string; exclusive: boolean }
    | { type: 'open_cloud_project'; parent: string; name: string; projectId: string; recoveryCopy?: boolean }
    | { type: 'export_cloud_project'; projectId: string; name: string }
    | { type: 'list_project_backups'; projectId: string }
    | { type: 'open_project_backup'; projectId: string; backupId: string; parent: string; name: string }
    | { type: 'locate_moved_project'; root: string; projectId: string }
    | { type: 'rebuild_sync'; root: string };

  let catalog = $state.raw<Catalog>();
  let inspectionFailed = $state(false);
  let draft = $state.raw<Draft>();
  let uploadDraft = $state.raw<UploadDraft>();
  let uploadCatalog = $state.raw<UploadCatalog>();
  let cloud = $state.raw<CloudProject[]>();
  let renameProjectId = $state('');
  let sharedName = $state('');
  let cloudAttachments = $state.raw<CloudAttachment[]>();
  let attachmentUploads = $state.raw<AttachmentUploads>();
  let attachmentUploadReview = $state.raw<QueuedAttachment>();
  let attachmentReviews = $state.raw<AttachmentReview[]>();
  let attachmentPath = $state('');
  let historyItems = $state.raw<HistoryItem[]>();
  let historyItemId = $state('');
  let historyPage = $state.raw<HistoryPage>();
  let historyElement = $state<HTMLElement>();
  let comparisonElement = $state<HTMLElement>();
  let comparison = $state.raw<Comparison>();
  let older = $state('');
  let newer = $state('');
  let restoreChoice = $state('');
  let activitySnapshot = $state.raw<SyncActivity>();
  let activityRoundAtRead = $state.raw<SyncRound>();
  let activityDetails = $state<HTMLDetailsElement>();
  let reviewsElement = $state<HTMLElement>();
  let noteReviewElement = $state<HTMLElement>();
  let reviewing = $state.raw<NoteReview>();
  let folders = $state<string[]>([]);
  let excludedNotes = $state<string[]>([]);
  let attachments = $state(false);
  let automaticAttachments = $state(false);
  let followAttachmentChanges = $state(false);
  let exclusive = $state(false);
  let passphrase = $state('');
  let repeated = $state('');
  let recoverySaved = $state(false);
  let selectedProject = $state('');
  let deleteProjectId = $state('');
  let deletionConfirmation = $state('');
  let secret = $state('');
  let recovery = $state(false);
  let linkExclusive = $state(false);
  let folderName = $state('');
  let openingCloud = $state(false);
  let repairCopyId = $state('');
  let recoveryFolderName = $state('');
  let confirmingRebuild = $state(false);
  let movedFolder = $state<{ root: string; projectId: string }>();
  let loadingCloud = $state(false);
  let triedCloud = false;
  let busy = $state(false);
  let backupBusy = $state(false);
  let error = $state('');
  let notice = $state('');
  let mounted = true;
  let inspected = false;
  let blocked = $derived(disabled || busy || backupBusy);
  let selectedCloud = $derived(cloud?.find((project) => project.projectId === selectedProject));
  let boundProjectId = $derived(catalog?.state === 'enrolled' || catalog?.state === 'linked' ? catalog.projectId : null);
  let liveActivity = $derived(round?.activity?.projectId === boundProjectId ? round.activity : undefined);
  let activity = $derived(round !== activityRoundAtRead && liveActivity ? liveActivity
    : activitySnapshot?.projectId === boundProjectId ? activitySnapshot : liveActivity);
  let historyFile = $derived(historyItems?.find((item) => item.itemId === historyItemId));
  let missingProject = $derived(cloud && boundProjectId && !cloud.some((project) => project.projectId === boundProjectId) ? boundProjectId : null);

  const inScope = (path: string, choices: string[]) => choices.some((folder) => folder === '.' || path.startsWith(`${folder}/`));
  let entries = $derived(uploadCatalog?.entries ?? (catalog?.state === 'available' ? catalog.entries : []));
  let notes = $derived(entries.filter((entry) => entry.kind === 'note' && (inScope(entry.path, folders) || excludedNotes.includes(entry.path))));
  let missingFolders = $derived(folders.filter((path) => path !== '.' && !entries.some((entry) => entry.kind === 'folder' && entry.path === path)));
  let missingNotes = $derived(excludedNotes.filter((path) => !notes.some((entry) => entry.path === path)));
  async function request<T>(action: Action) {
    const result = await invoke<T>('lode_sync_project', { action });
    switch (action.type) {
      case 'confirm': case 'retry': case 'confirm_upload': case 'link': case 'set_paused':
      case 'queue_attachment': case 'resume_attachment_upload': case 'cancel_attachment_upload': case 'restore_revision':
      case 'resolve_attachment_review': case 'rebuild_sync':
        onsync?.();
    }
    return result;
  }
  const size = (bytes: number) => bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toLocaleString(undefined, { maximumFractionDigits: 1 })} KiB`;
  const discard = (draftId: string) => request({ type: 'discard', draftId }).catch(() => undefined);
  onDestroy(() => {
    mounted = false;
    if (draft) void discard(draft.draftId);
    if (uploadDraft) void discard(uploadDraft.draftId);
  });

  async function run(task: () => Promise<void>) {
    if (blocked) return;
    busy = true;
    error = notice = '';
    try { await task(); }
    catch (failure) { error = typeof failure === 'string' ? failure : 'Lode Sync could not complete this action.'; }
    finally { busy = false; }
  }

  function resetDraft() {
    if (draft) void discard(draft.draftId);
    draft = undefined;
    passphrase = repeated = '';
    recoverySaved = false;
  }

  function inspect() {
    if (!vault) return;
    const root = vault.root;
    return run(async () => {
      resetDraft();
      cloudAttachments = undefined;
      attachmentUploads = undefined;
      attachmentUploadReview = undefined;
      attachmentReviews = undefined;
      historyItems = historyPage = undefined;
      inspectionFailed = false;
      try {
        catalog = await request<Catalog>({ type: 'catalog', root });
      } catch (failure) {
        inspectionFailed = true;
        throw failure;
      }
      if (catalog.state === 'enrolled' || catalog.state === 'linked') {
        await readActivity(root);
        if (historyPath && !catalog.paused && (catalog.state === 'linked' || catalog.uploadApproved)) {
          await openHistory(root, historyPath);
        }
      }
      folders = catalog.state === 'available' ? ['.'] : [];
      excludedNotes = [];
      attachments = automaticAttachments = followAttachmentChanges = exclusive = false;
    });
  }

  async function readActivity(root: string) {
    const observed = round;
    const previous = observed?.activity ?? activitySnapshot;
    const snapshot = await request<SyncActivity>({ type: 'activity', root }).catch(() => undefined);
    if (!snapshot || !mounted) return;
    if (previous?.projectId === snapshot.projectId) {
      snapshot.lastSuccess = Math.max(previous.lastSuccess ?? 0, snapshot.lastSuccess ?? 0) || null;
      if (observed?.activity === previous) snapshot.blocked = previous.blocked;
    }
    activitySnapshot = snapshot;
    activityRoundAtRead = observed;
  }

  async function showAttachmentReviews() {
    await listAttachmentReviews();
    if (!attachmentReviews) return;
    await tick();
    reviewsElement?.focus();
  }

  function reviewNote(path: string, keepBoth = false) {
    if (!vault) return;
    const { root } = vault;
    return run(async () => {
      const result = await request<NoteReview | null>({ type: 'note_review', root, path, keepBoth });
      reviewing = result ?? undefined;
      if (keepBoth) {
        await readActivity(root);
        notice = 'Both copies were kept.';
      } else {
        await tick();
        noteReviewElement?.focus();
      }
    });
  }

  $effect(() => {
    if (inspectProject && vault && !disabled && !inspected) {
      inspected = true;
      void inspect();
    }
  });

  $effect(() => {
    if (!disabled && !triedCloud) {
      triedCloud = true;
      void loadCloudProjects().catch(() => {});
    }
  });

  function toggleFolder(path: string, enabled: boolean) {
    folders = path === '.' ? (enabled ? ['.'] : []) : enabled ? [...folders, path] : folders.filter((folder) => folder !== path);
  }

  function prepare() {
    if (!vault) return;
    const root = vault.root;
    return run(async () => {
      if (passphrase !== repeated) throw 'The passphrases do not match.';
      try {
        const prepared = await request<Draft>({ type: 'prepare', root, folders, excludedNotes, attachments, automaticAttachments, followAttachmentChanges, passphrase, exclusive });
        if (mounted) draft = prepared;
        else void discard(prepared.draftId);
      } finally {
        passphrase = repeated = '';
      }
    });
  }

  function enroll() {
    if (!vault || !draft || !canEnroll || !recoverySaved) return;
    const { root } = vault;
    const { draftId } = draft;
    return run(async () => {
      try {
        catalog = await request<Catalog>({ type: 'confirm', root, draftId, recoverySaved });
        resetDraft();
        cloud = undefined;
      } catch (failure) {
        // A lost ACK can leave a durable pending enrollment. Offer its retry rather than making a new key.
        const updated = await request<Catalog>({ type: 'catalog', root }).catch(() => undefined);
        if (updated && updated.state !== 'available') {
          catalog = updated;
          resetDraft();
        }
        throw failure;
      }
    });
  }

  function retry() {
    if (!vault) return;
    const root = vault.root;
    return run(async () => { catalog = await request<Catalog>({ type: 'retry', root }); cloud = undefined; });
  }

  function cancelDeletion() {
    deleteProjectId = deletionConfirmation = '';
  }

  function listCloudProjects() {
    return run(async () => {
      cancelDeletion();
      await loadCloudProjects();
    });
  }

  async function loadCloudProjects() {
    if (loadingCloud) return;
    loadingCloud = true;
    try {
      const projects = await request<CloudProject[]>({ type: 'list' });
      if (!mounted) return;
      cloud = projects;
      if (!projects.some((project) => project.projectId === selectedProject)) {
        selectCloud(projects.length === 1 ? projects[0].projectId : '');
      }
    } finally { loadingCloud = false; }
  }

  function selectCloud(id: string) {
    selectedProject = id;
    folderName = id ? cloud?.find((project) => project.projectId === id)?.name ?? `Lode project ${id.slice(0, 8)}` : '';
    secret = '';
    linkExclusive = openingCloud = false;
    repairCopyId = '';
    movedFolder = undefined;
    cancelDeletion();
  }

  function deleteCloudProject() {
    if (!selectedCloud || selectedCloud.projectId !== deleteProjectId || deletionConfirmation.trim() !== deleteProjectId) return;
    const { projectId } = selectedCloud;
    return run(async () => {
      await request({ type: 'delete_cloud_project', projectId, confirmation: deletionConfirmation });
      cloud = cloud?.filter((project) => project.projectId !== projectId);
      selectedProject = secret = '';
      linkExclusive = false;
      cancelDeletion();
      notice = 'Cloud project deleted. Server cleanup queued. Local files kept.';
    });
  }

  function disconnectMissingProject() {
    if (!vault || !missingProject) return;
    const { root } = vault;
    const projectId = missingProject;
    return run(async () => {
      await request({ type: 'disconnect_missing_project', root, projectId });
      catalog = undefined;
      cloudAttachments = attachmentUploads = undefined;
      historyItems = historyPage = undefined;
      notice = 'Disconnected from the missing cloud project. Local files kept.';
    });
  }

  function unlock() {
    return run(async () => {
      try {
        const project = await request<CloudProject>({ type: 'unlock', projectId: selectedProject, secret, recovery });
        cloud = cloud?.map((entry) => entry.projectId === project.projectId ? { ...entry, ...project } : entry);
        if (project.name) folderName = project.name;
        notice = 'Project key saved securely on this device.';
      } finally {
        secret = '';
      }
    });
  }

  function link() {
    if (!vault || !selectedCloud?.unlocked || !linkExclusive) return;
    const { root } = vault;
    const { projectId } = selectedCloud;
    return run(async () => {
      catalog = await request<Catalog>({ type: 'link', root, projectId, exclusive: linkExclusive });
      linkExclusive = false;
      selectedProject = '';
    });
  }

  function openCloudProject() {
    if (!selectedCloud?.unlocked || !folderName.trim()) return;
    const { projectId } = selectedCloud;
    const name = folderName.trim();
    return run(async () => {
      const destination = await DesktopVault.pick(undefined, 'Choose where to create the synced project folder');
      if (!destination || !mounted) return;
      const { root } = await request<{ root: string }>({ type: 'open_cloud_project', parent: destination.root, name, projectId });
      if (mounted) await onopen(root);
    });
  }

  function chooseMovedFolder(projectId: string) {
    return run(async () => {
      const folder = await DesktopVault.pick(undefined, 'Choose the folder you moved');
      if (!folder || !mounted) return;
      movedFolder = { root: folder.root, projectId };
    });
  }

  function locateMovedProject() {
    const folder = movedFolder;
    if (!folder) return;
    return run(async () => {
      const { root } = await request<{ root: string }>({ type: 'locate_moved_project', ...folder });
      if (mounted) await onopen(root);
    });
  }

  function rebuildSync() {
    if (!vault) return;
    const { root } = vault;
    return run(async () => {
      await request({ type: 'rebuild_sync', root });
      confirmingRebuild = false;
      notice = 'Lode will check the cloud again when Sync next runs. Pending edits are saved.';
    });
  }

  function nameRecoveryCopy(projectId: string) {
    repairCopyId = projectId;
    const name = cloud?.find((project) => project.projectId === projectId)?.name
      || (boundProjectId === projectId ? vault?.name : undefined) || 'Lode project';
    recoveryFolderName = `${name} (recovery)`;
  }

  function openRecoveryCopy(projectId: string) {
    const name = recoveryFolderName.trim();
    if (!name || repairCopyId !== projectId) return;
    return run(async () => {
      const folder = await DesktopVault.pick(undefined, 'Choose where to create the recovery folder');
      if (!folder || !mounted) return;
      const { root } = await request<{ root: string }>({ type: 'open_cloud_project', parent: folder.root, name, projectId, recoveryCopy: true });
      if (mounted) await onopen(root);
    });
  }

  async function recoverBackup(projectId: string, backupId: string, name: string) {
    const parent = await DesktopVault.pick(undefined, 'Choose where to create the recovered project');
    if (!parent || !mounted) return;
    const { root } = await request<{ root: string }>({ type: 'open_project_backup', parent: parent.root, name, projectId, backupId });
    if (mounted) await onopen(root);
  }

  function editUploadSelection() {
    if (!vault) return;
    const { root } = vault;
    return run(async () => {
      const current = await request<UploadCatalog>({ type: 'upload_catalog', root });
      folders = current.selection.folders;
      excludedNotes = current.selection.excludedNotes;
      attachments = current.selection.attachments;
      automaticAttachments = current.selection.automaticAttachments;
      followAttachmentChanges = current.selection.followAttachmentChanges;
      exclusive = false;
      uploadCatalog = current;
    });
  }

  function previewUpload() {
    if (!vault || !uploadCatalog) return;
    const { root } = vault;
    const { selection, exclusionReviewNeeded } = uploadCatalog;
    return run(async () => {
      const review = await request<UploadDraft>({ type: 'preview_upload', root, folders, excludedNotes, attachments,
        automaticAttachments, followAttachmentChanges, exclusive, previousExclusions: selection.excludedNotes,
        previousExclusionReviewNeeded: exclusionReviewNeeded });
      if (mounted) uploadDraft = review;
      else void discard(review.draftId);
    });
  }

  function confirmUpload() {
    if (!vault || !uploadDraft) return;
    const { root } = vault;
    const { draftId } = uploadDraft;
    return run(async () => {
      try {
        catalog = await request<Catalog>({ type: 'confirm_upload', root, draftId });
        cloudAttachments = undefined;
        attachmentUploads = undefined;
        historyItems = historyPage = undefined;
        uploadCatalog = undefined;
        await readActivity(root);
      } finally {
        uploadDraft = undefined;
        void discard(draftId);
      }
    });
  }

  function togglePaused() {
    if (!vault || (catalog?.state !== 'enrolled' && catalog?.state !== 'linked')) return;
    const { root } = vault;
    const paused = !catalog.paused;
    return run(async () => {
      catalog = await request<Catalog>({ type: 'set_paused', root, paused });
      cloudAttachments = undefined;
      attachmentUploads = undefined;
      historyItems = historyPage = undefined;
    });
  }

  function listAttachments() {
    if (!vault) return;
    const { root } = vault;
    return run(async () => {
      cloudAttachments = undefined;
      cloudAttachments = await request<CloudAttachment[]>({ type: 'list_attachments', root });
    });
  }

  function downloadAttachment({ itemId, revision }: CloudAttachment) {
    if (!vault) return;
    const { root } = vault;
    return run(async () => {
      const { path } = await request<{ path: string }>({ type: 'download_attachment', root, itemId, revision });
      notice = `Downloaded to ${path}.`;
    });
  }

  function listAttachmentUploads() {
    if (!vault) return;
    const { root } = vault;
    return run(async () => {
      attachmentUploads = await request<AttachmentUploads>({ type: 'attachment_upload_catalog', root });
      attachmentPath = '';
    });
  }

  function listAttachmentReviews() {
    if (!vault) return;
    const { root } = vault;
    return run(async () => {
      attachmentReviews = await request<AttachmentReview[]>({ type: 'attachment_reviews', root });
    });
  }

  function shareProjectName(projectId: string) {
    return run(async () => {
      await request({ type: 'name_project', projectId, name: sharedName });
      cloud = cloud?.map((project) => project.projectId === projectId ? { ...project, name: sharedName.trim() } : project);
      renameProjectId = '';
      notice = 'Project name shared with your unlocked devices.';
    });
  }

  function editProjectName(id: string, fallback = '') {
    renameProjectId = id;
    sharedName = cloud?.find((project) => project.projectId === id)?.name ?? fallback;
  }

  function resolveAttachmentReview({ itemId, revision }: AttachmentReview, deleteCloud: boolean) {
    if (!vault) return;
    const { root } = vault;
    return run(async () => {
      await request({ type: 'resolve_attachment_review', root, itemId, revision, deleteCloud });
      attachmentReviews = await request<AttachmentReview[]>({ type: 'attachment_reviews', root });
      notice = deleteCloud ? 'Cloud deletion queued.' : 'Review cleared. Files were kept.';
    });
  }

  function queueAttachment() {
    if (!vault || !attachmentUploads || !attachmentPath) return;
    const { root } = vault;
    const path = attachmentPath;
    const { entries } = attachmentUploads;
    return run(async () => {
      const queued = await request<QueuedAttachment>({ type: 'queue_attachment', root, path });
      attachmentUploads = { entries, queued };
      notice = 'Attachment queued. Interrupted uploads retry automatically.';
    });
  }

  function resumeAttachmentUpload() {
    if (!vault || !attachmentUploadReview?.resumeApprovalId) return;
    const { root } = vault;
    const { operationId, resumeApprovalId: approvalId } = attachmentUploadReview;
    return run(async () => {
      const queued = await request<QueuedAttachment>({ type: 'resume_attachment_upload', root, operationId, approvalId });
      if (attachmentUploads?.queued?.operationId === operationId) {
        attachmentUploads = { ...attachmentUploads, queued };
      }
      attachmentUploadReview = undefined;
      await readActivity(root);
      notice = 'The queued attachment is ready to upload.';
    });
  }

  function cancelAttachmentUpload(operationId: string) {
    if (!vault) return;
    const { root } = vault;
    return run(async () => {
      await request({ type: 'cancel_attachment_upload', root, operationId });
      attachmentUploads = await request<AttachmentUploads>({ type: 'attachment_upload_catalog', root });
      attachmentPath = '';
    });
  }

  function listHistoryItems() {
    if (!vault) return;
    const { root } = vault;
    return run(() => openHistory(root));
  }

  function resetHistory() {
    historyPage = comparison = undefined;
    older = newer = restoreChoice = '';
  }

  async function openHistory(root: string, path?: string) {
    resetHistory();
    historyItemId = '';
    historyItems = await request<HistoryItem[]>({ type: 'history_items', root });
    await tick();
    historyElement?.focus();
    if (!path) return;
    const file = historyItems.find((item) => item.kind === 'note' && item.path === path && !item.deleted);
    if (!file) { notice = 'This note has no synced versions yet.'; return; }
    historyItemId = file.itemId;
    await readHistory(root, file.itemId, null);
  }

  async function readHistory(root: string, itemId: string, before: string | null) {
    const previous = before ? historyPage : undefined;
    if (!previous) resetHistory();
    const fresh = await request<HistoryPage>({ type: 'history_page', root, itemId, before });
    if (previous && previous.currentRevision !== fresh.currentRevision) {
      resetHistory();
      throw 'The cloud file changed. Open its history again.';
    }
    historyPage = { ...fresh, versions: [...(previous?.versions ?? []), ...fresh.versions] };
    if (!previous) newer = fresh.versions.find((version) => version.revision === fresh.currentRevision)?.revision ?? fresh.versions[0]?.revision ?? '';
  }

  function loadHistory(before: string | null = null) {
    if (!vault || !historyItemId) return;
    const { root } = vault;
    return run(() => readHistory(root, historyItemId, before));
  }

  function compareHistory(first: string, second: string) {
    if (!vault || !historyPage || !first || !second || first === second) return;
    const { root } = vault;
    const versions = historyPage.versions;
    [newer, older] = versions.findIndex((version) => version.revision === first) < versions.findIndex((version) => version.revision === second)
      ? [first, second] : [second, first];
    comparison = undefined;
    restoreChoice = '';
    return run(async () => {
      comparison = await request<Comparison>({ type: 'compare_history', root, itemId: historyItemId, before: older, after: newer });
      await tick();
      comparisonElement?.focus();
    });
  }

  function versionLabel(version: HistoryRevision) {
    const date = new Date(version.recordedAt).toLocaleString();
    if (version.revision === historyPage?.currentRevision) return `Current cloud version · ${date}`;
    return version.deleted ? `Deleted · ${date}` : date;
  }

  function restoreRevision(revision: string) {
    if (!vault || !historyPage || !historyItemId) return;
    const { root } = vault;
    const { currentRevision } = historyPage;
    const itemId = historyItemId;
    return run(async () => {
      await request({ type: 'restore_revision', root, itemId, revision, currentRevision });
      resetHistory();
      notice = 'Restored as a new cloud revision. Available on the next sync.';
    });
  }
</script>

{#snippet devicePairing(id: string, unlocked: boolean)}
  {#key `${id}:${unlocked}`}
    <LodeDevicePairing {unlocked} disabled={blocked}
      request={(pairing) => request<DevicePairingReply>({ type: 'pair_device', projectId: id, pairing })}
      onaccepted={(name) => {
        cloud = cloud?.map((entry) => entry.projectId === id ? { ...entry, unlocked: true, name } : entry);
        if (name) folderName = name;
        notice = 'Project key saved securely on this device.';
      }} />
  {/key}
{/snippet}

{#snippet repairActions(projectId: string, current: boolean, canLocate: boolean, canCopy: boolean)}
  <details>
    <summary>Repair Sync</summary>
    {#if canLocate}
      <p class="muted">If you moved or renamed the project folder, reconnect it to the same cloud project and keep its pending changes.</p>
      {#if movedFolder?.projectId === projectId}
        <p class="muted">Reconnect <code>{movedFolder.root}</code> to this cloud project. The repair updates the connection. Sync resumes using the same folder selection.</p>
        <div class="actions">
          <button class="primary" disabled={blocked} onclick={locateMovedProject}>Reconnect this folder</button>
          <SettingsBackButton label="Choose a different folder" disabled={blocked} onclick={() => { movedFolder = undefined; }} />
        </div>
      {:else}
        <button class="secondary" disabled={blocked} onclick={() => chooseMovedFolder(projectId)}>Locate moved folder</button>
      {/if}
    {/if}
    {#if current}
      <p class="muted">Recheck the cloud if downloads are stuck. Lode keeps the local edit journal and its pending changes.</p>
      {#if confirmingRebuild}
        <p class="muted">The rebuild resets where downloads resume. The next sync checks for cloud changes and applies them using the usual conflict handling.</p>
        <div class="actions">
          <button class="primary" disabled={blocked} onclick={rebuildSync}>Rebuild download state</button>
          <SettingsBackButton label="Cancel rebuild" disabled={blocked} onclick={() => { confirmingRebuild = false; }} />
        </div>
      {:else}
        <button class="secondary" disabled={blocked} onclick={() => { confirmingRebuild = true; }}>Review rebuild</button>
      {/if}
    {/if}
    {#if canCopy}
      <p class="muted">Download cloud notes into a separate folder and retrieve attachments as needed. Edits in the recovery copy stay on this device.</p>
      {#if repairCopyId === projectId}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void openRecoveryCopy(projectId); }}>
          <label>Recovery folder name <input bind:value={recoveryFolderName} required disabled={blocked} /></label>
          <div class="actions">
            <button class="primary" type="submit" disabled={blocked || !recoveryFolderName.trim()}>Choose location and open</button>
            <SettingsBackButton label="Cancel recovery copy" disabled={blocked} onclick={() => { repairCopyId = ''; }} />
          </div>
        </form>
      {:else}
        <button class="secondary" disabled={blocked} onclick={() => nameRecoveryCopy(projectId)}>Open a fresh copy</button>
      {/if}
    {/if}
  </details>
{/snippet}

{#snippet uploadReview(entries: ReviewedEntry[])}
  <ul class="preview" aria-label="Upload review">
    {#each entries as entry (entry.path)}
      {@const reason = entry.blockedReason ?? (entry.kind === 'attachment' && !automaticAttachments
        ? 'Queue it in Attachment uploads to sync it.' : null)}
      <li>
        {entry.path}{entry.kind === 'folder' ? '/' : ` · ${size(entry.bytes)}`}
        <strong> · {reason ? 'Stays on this device' : 'Will sync'}</strong>
        {#if reason}<span> — {reason}</span>{/if}
      </li>
    {/each}
  </ul>
{/snippet}

<section class="modal-form project-setup" aria-label="Encrypted project setup" aria-busy={busy}>
  <h3>Encrypted project setup</h3>
  <p class="muted">Your sync passphrase is separate from sign-in. Local files aren’t encrypted by Sync. The service sees opaque IDs, item types, sizes, and sync timing. To recover cloud copies, you need an unlocked device, your sync passphrase, or your recovery key.</p>

  {#if draft}
    <h4>Enrollment preview: {vault?.name}</h4>
    <p class="muted">Review what will sync from this selection before turning on Sync.</p>
    {@render uploadReview(draft.entries)}
    <label>Recovery key (shown once)
      <input readonly value={draft.recoveryKey} spellcheck="false" autocomplete="off" />
    </label>
    <p class="muted">Save the key outside this project, ideally in a password manager. Anyone with this key and an encrypted copy can unlock it.</p>
    <label class="check"><input type="checkbox" bind:checked={recoverySaved} disabled={blocked} /> I saved the recovery key and approve this upload.</label>
    {#if !canEnroll}<p class="muted">Enrollment requires a subscription. After checkout, refresh its status above.</p>{/if}
    <div class="actions">
      <button class="primary" disabled={blocked || !canEnroll || !recoverySaved} onclick={enroll}>Turn on Sync</button>
      <SettingsBackButton label="Back to selection" disabled={blocked} onclick={() => { resetDraft(); error = notice = ''; }} />
    </div>
  {:else if uploadDraft}
    <h4>First-upload preview: {vault?.name}</h4>
    <p class="muted">Review what will sync from this selection. Approval stays on this device.</p>
    {@render uploadReview(uploadDraft.entries)}
    <div class="actions">
      <button class="primary" disabled={blocked} onclick={confirmUpload}>Approve this upload selection</button>
      <SettingsBackButton label="Back to selection" disabled={blocked} onclick={() => {
        if (uploadDraft) void discard(uploadDraft.draftId);
        uploadDraft = undefined;
      }} />
    </div>
  {:else if attachmentUploadReview}
    <h4>Review queued attachment</h4>
    <p><strong>{attachmentUploadReview.path}</strong> · {size(attachmentUploadReview.bytes)}</p>
    <p>Lode checks that the local file still matches the queued version before resuming the upload.</p>
    <div class="actions">
      <button class="primary" disabled={blocked} onclick={resumeAttachmentUpload}>Resume this upload</button>
      <SettingsBackButton label="Back to project sync" disabled={blocked} onclick={() => { attachmentUploadReview = undefined; error = ''; }} />
    </div>
  {:else if uploadCatalog || catalog?.state === 'available'}
    <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void (uploadCatalog ? previewUpload() : prepare()); }}>
      <h4>Sync selection: {vault?.name}</h4>
      {#if uploadCatalog?.exclusionReviewNeeded}
        <p>An excluded note could not be identified. Select any notes that should stay local, then remove exclusions for paths marked “not found” and preview the upload.</p>
      {/if}
      <fieldset disabled={blocked}>
        <legend>Include folders and their contents</legend>
        <div class="preview">
          <label class="check"><input type="checkbox" checked={folders.includes('.')} onchange={(event) => toggleFolder('.', event.currentTarget.checked)} /> Entire project (including root notes)</label>
          {#each entries.filter((entry) => entry.kind === 'folder') as entry (entry.path)}
            <label class="check"><input type="checkbox" checked={folders.includes('.') || folders.includes(entry.path)} disabled={folders.includes('.')} onchange={(event) => toggleFolder(entry.path, event.currentTarget.checked)} /> {entry.path}/</label>
          {/each}
          {#each missingFolders as path (path)}
            <label class="check"><input type="checkbox" checked onchange={() => toggleFolder(path, false)} /> {path}/ (not found)</label>
          {/each}
        </div>
      </fieldset>
      {#if notes.length || missingNotes.length}
        <fieldset disabled={blocked}>
          <legend>Keep specific notes off sync</legend>
          <div class="preview">
            {#each notes as entry (entry.path)}
              <label class="check"><input type="checkbox" checked={excludedNotes.includes(entry.path)} onchange={(event) => {
                excludedNotes = event.currentTarget.checked ? [...excludedNotes, entry.path] : excludedNotes.filter((note) => note !== entry.path);
              }} /> {entry.path}{inScope(entry.path, folders) ? '' : ' (outside selected folders)'}</label>
            {/each}
            {#each missingNotes as path (path)}
              <label class="check"><input type="checkbox" checked onchange={() => { excludedNotes = excludedNotes.filter((note) => note !== path); }} /> {path} (not found)</label>
            {/each}
          </div>
        </fieldset>
      {/if}
      <label class="check"><input type="checkbox" bind:checked={attachments} disabled={blocked} /> Include attachments from these folders</label>
      {#if attachments}
        <label class="check"><input type="checkbox" bind:checked={automaticAttachments} disabled={blocked} /> Automatically upload new attachments in these folders</label>
        <label class="check"><input type="checkbox" bind:checked={followAttachmentChanges} disabled={blocked} /> Sync replacements, moves, and Trash actions for known attachments</label>
      {/if}
      <label class="check"><input type="checkbox" bind:checked={exclusive} disabled={blocked} /> This project is not synced through Git, a cloud folder, or another service.</label>
      {#if !uploadCatalog}
        <label>Sync passphrase
          <input type="password" bind:value={passphrase} minlength="12" maxlength="1024" autocomplete="new-password" required disabled={blocked} />
        </label>
        <label>Confirm sync passphrase
          <input type="password" bind:value={repeated} maxlength="1024" autocomplete="new-password" required disabled={blocked} />
        </label>
      {/if}
      <div class="actions">
        <button class="primary" type="submit" disabled={blocked || !folders.length || !exclusive}>{uploadCatalog ? 'Preview first upload' : 'Preview upload and create recovery key'}</button>
        {#if uploadCatalog}
          <SettingsBackButton label="Back to project sync" disabled={blocked} onclick={() => { uploadCatalog = undefined; }} />
        {:else}
          <button class="secondary" type="button" disabled={blocked} onclick={inspect}>Refresh project list</button>
        {/if}
      </div>
    </form>
  {:else if catalog?.state === 'pending'}
    <p>Enrollment pending for {vault?.name}.</p>
    <div class="actions"><button class="secondary" disabled={blocked} onclick={retry}>Retry enrollment</button></div>
  {:else if missingProject}
    <p>Cloud project <code>{missingProject}</code> is unavailable here. Local files are still available.</p>
    <div class="actions"><button class="secondary" disabled={blocked} onclick={disconnectMissingProject}>Disconnect this project</button></div>
  {:else if catalog?.state === 'enrolled' || catalog?.state === 'linked'}
    <h3>{cloud?.find((project) => project.projectId === boundProjectId)?.name ?? vault?.name}</h3>
    <div class="sync-summary">
      <strong role="status">{syncActivityLabel(activity, !!round?.more, issue, catalog.paused, !catalog.uploadApproved || (subscriptionKnown && !canEnroll))}</strong>
      {#if activity?.lastSuccess}
        <p class="muted">Last successful sync on this device <time datetime={new Date(activity.lastSuccess).toISOString()}>{new Date(activity.lastSuccess).toLocaleString()}</time></p>
      {/if}
      <div class="actions">
        {#if catalog.paused}
          <button class="primary" disabled={blocked} onclick={togglePaused}>Resume sync</button>
        {:else}
          <button class="secondary" disabled={blocked} onclick={() => onsync?.()}>Sync now</button>
          {#if !catalog.uploadApproved && !catalog.recoveryCopy && canEnroll}
            <button class="secondary" disabled={blocked} onclick={editUploadSelection}>Review upload selection</button>
          {/if}
          {#if catalog.uploadApproved && activity?.attachmentUploadReview && !attachmentUploads?.queued?.resumeApprovalId}
            {@const queued = activity.attachmentUploadReview}
            <button class="secondary" disabled={blocked} onclick={() => { attachmentUploadReview = queued; }}>Review and resume this upload</button>
          {/if}
          {#if catalog.state === 'linked' || catalog.uploadApproved}
            <button class="secondary" disabled={blocked} onclick={listHistoryItems}>Version history</button>
          {/if}
        {/if}
        {#if activity?.noteReviews.length}
          <button class="secondary" onclick={() => { if (activityDetails) activityDetails.open = true; }}>Review saved {activity.noteReviews.length === 1 ? 'copy' : 'copies'} ({activity.noteReviews.length})</button>
        {/if}
        {#if (activity?.attachmentReviews ?? 0) > 0}
          <button class="secondary" disabled={blocked} onclick={showAttachmentReviews}>Review attachments ({activity?.attachmentReviews})</button>
        {/if}
      </div>
    </div>
    <details bind:this={activityDetails} class="activity-details">
      <summary>Sync activity</summary>
      {#if issue && !catalog.paused}<p>{issue}</p>{/if}
      {#if activity}
        {#each [{ label: 'Stays on this device', files: activity.localOnly }, { label: 'Downloads waiting to retry', files: activity.failedDownloads }, { label: 'Uploads waiting to retry', files: activity.failedUploads }] as group (group.label)}
          {#if group.files?.length}
            <h4>{group.label} ({group.files.length})</h4>
            <ul class="preview">{#each group.files as file}<li><strong>{file.path}</strong> <span>{file.reason}</span></li>{/each}</ul>
          {/if}
        {/each}
        {#each [{ label: 'Waiting to upload', paths: activity.uploads }, { label: 'Waiting to download', paths: activity.downloads }, { label: 'Needs attention', paths: activity.blocked }] as group (group.label)}
          {#if group.paths.length}
            <h4>{group.label} ({group.paths.length})</h4>
            {#if group.label === 'Needs attention'}<p>Check that these files are accessible and included in this device’s upload selection.</p>{/if}
            <ul class="preview">{#each group.paths as path (path)}<li>{path}</li>{/each}</ul>
          {/if}
        {/each}
        {#if activity.noteReviews.length}
          <h4>Saved copies</h4>
          <p>Lode saved copies when edits overlapped or the original location was unavailable. Review a copy to see what was kept.</p>
          <ul class="preview">
            {#each activity.noteReviews as path (path)}
              <li><button class="secondary" disabled={blocked} onclick={() => reviewNote(path)}>{path}</button></li>
            {/each}
          </ul>
        {:else if !activity.uploads.length && !activity.downloads.length && !activity.blocked.length && !activity.localOnly?.length && !activity.failedUploads?.length && !activity.failedDownloads?.length && !activity.attachmentReviews && !issue}
          <p class="muted">No files are waiting or need review.</p>
        {/if}
      {:else}<p class="muted">Activity will appear after Lode checks this project.</p>{/if}
      {#if reviewing}
        <div class="modal-form" aria-label="Review saved copy">
          <h4 tabindex="-1" bind:this={noteReviewElement}>Review saved copy</h4>
          <SyncNoteDiff before={reviewing.other} after={reviewing.saved} beforeLabel={reviewing.otherPath ?? 'Original note'} afterLabel="Saved copy" />
          <div class="actions">
            <button class="primary" disabled={blocked} onclick={() => reviewing && reviewNote(reviewing.path, true)}>{reviewing.other === null ? 'Keep saved copy' : 'Keep both'}</button>
            <SettingsBackButton label="Back to saved copies" disabled={blocked} onclick={() => { reviewing = undefined; }} />
          </div>
        </div>
      {/if}
    </details>
    <details class="activity-details">
      <summary>Project sync settings</summary>
      <p class="muted">{catalog.paused ? 'Sync is paused on this device.' : catalog.recoveryCopy ? 'This recovery copy downloads from Sync. Edits stay on this device.' : catalog.uploadApproved ? 'Changes sync automatically while this project is open.' : 'Downloads are on. Review the upload selection to sync edits from this device.'}</p>
      <p class="muted">Cloud project ID <code>{catalog.projectId}</code></p>
    <div class="actions">
      {#if boundProjectId}
        <button class="secondary" disabled={blocked || !canEnroll} onclick={() => editProjectName(boundProjectId!, vault?.name)}>Share project name</button>
      {/if}
      {#if !catalog.paused}
        {#if !catalog.recoveryCopy && (catalog.uploadApproved || !canEnroll)}
          <button class="secondary" disabled={blocked} onclick={editUploadSelection}>Review upload selection</button>
        {/if}
        {#if catalog.state === 'linked' || catalog.uploadApproved}
          <button class="secondary" disabled={blocked} onclick={listAttachments}>{cloudAttachments ? 'Refresh attachments' : 'List cloud attachments'}</button>
        {/if}
      {/if}
      {#if !catalog.recoveryCopy}
        <button class="secondary" disabled={blocked} onclick={listAttachmentUploads}>{attachmentUploads ? 'Refresh upload queue' : 'Attachment uploads'}</button>
      {/if}
      <button class="secondary" disabled={blocked} onclick={listAttachmentReviews}>{attachmentReviews ? 'Refresh attachment reviews' : 'Review attachment changes'}</button>
      {#if !catalog.paused}<button class="secondary" disabled={blocked} onclick={togglePaused}>Pause sync</button>{/if}
    </div>
    {@render repairActions(catalog.projectId, true, !catalog.recoveryCopy, !catalog.recoveryCopy)}
    {#if boundProjectId}{@render devicePairing(boundProjectId, true)}{/if}
    </details>
    {#if attachmentReviews}
      <h4 tabindex="-1" bind:this={reviewsElement}>Attachment changes</h4>
      {#if attachmentReviews.length}
        <ul class="preview" aria-label="Attachment changes to review">
          {#each attachmentReviews as review (review.itemId)}
            <li>
              <strong>{review.path}</strong>{#if review.destination} → {review.destination}{/if}
              <p>{reviewReasons[review.reason]}</p>
              <div class="actions">
                <button class="secondary" disabled={blocked} onclick={() => resolveAttachmentReview(review, false)}>Keep files</button>
                {#if review.reason === 'externalRemoval' || review.reason === 'outsideUploadScope'}
                  <button class="secondary" disabled={blocked || catalog.paused} onclick={() => resolveAttachmentReview(review, true)}>Delete cloud copy</button>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="muted">No attachment changes to review.</p>
      {/if}
    {/if}
    {#if !catalog.paused && cloudAttachments}
      {#if cloudAttachments.length}
        <ul class="preview" aria-label="Cloud attachments in the current selection">
          {#each cloudAttachments as attachment (attachment.itemId)}
            <li>
              <button class="secondary" disabled={blocked} onclick={() => downloadAttachment(attachment)} aria-label={`Download ${attachment.path}`}>Download</button>
              {attachment.path} · {size(attachment.bytes)}
            </li>
          {/each}
        </ul>
      {:else}
        <p class="muted">No cloud attachments yet.</p>
      {/if}
    {/if}
    {#if attachmentUploads}
      {#if attachmentUploads.queued}
        {@const queued = attachmentUploads.queued}
        <p class="muted">Queued: {queued.path}. Clearing the queue keeps local files and uploads the server already accepted.</p>
        {#if queued.needsReview && !queued.resumeApprovalId && !catalog.paused}
          <p class="muted">Approve an upload selection that includes this attachment to resume it.</p>
        {/if}
        <div class="actions">
          {#if queued.resumeApprovalId && catalog.uploadApproved && !catalog.paused}
            <button class="secondary" disabled={blocked} onclick={() => { attachmentUploadReview = queued; }}>Review and resume this upload</button>
          {/if}
          <button class="secondary" disabled={blocked} onclick={() => cancelAttachmentUpload(queued.operationId)}>Clear queued upload</button>
        </div>
      {:else if attachmentUploads.entries.length}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void queueAttachment(); }}>
          <label>Local attachment
            <select bind:value={attachmentPath} required disabled={blocked}>
              <option value="">Choose a file</option>
              {#each attachmentUploads.entries as entry (entry.path)}
                <option value={entry.path}>{entry.path} · {size(entry.bytes)}</option>
              {/each}
            </select>
          </label>
          <p class="muted">If one cloud attachment already uses this path, this adds a new version. Local files stay unchanged.</p>
          <div class="actions"><button class="secondary" type="submit" disabled={blocked || !attachmentPath}>Queue upload</button></div>
        </form>
      {:else}
        <p class="muted">No local attachments approved for upload.</p>
      {/if}
    {/if}
    {#if !catalog.paused && historyItems}
      <h4 tabindex="-1" bind:this={historyElement}>Version history</h4>
      {#if historyItems.length}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void loadHistory(); }}>
          <label>File history
            <select bind:value={historyItemId} onchange={resetHistory} required disabled={blocked}>
              <option value="">Choose a synced file</option>
              {#each historyItems as file (file.itemId)}
                <option value={file.itemId}>{file.path}{file.deleted ? ' (deleted)' : ''}</option>
              {/each}
            </select>
          </label>
          <div class="actions"><button type="submit" class="secondary" disabled={blocked || !historyItemId}>Show versions</button></div>
        </form>
        {#if historyPage}
          {#if !historyPage.versions.length}<p class="muted">No versions for this selection on this page.</p>{/if}
          <ul class="preview" aria-label="Saved versions">
            {#each historyPage.versions as version (version.revision)}
              {@const current = historyPage.versions[0]?.revision}
              <li>
                <strong>{versionLabel(version)}</strong>{#if version.path && version.path !== historyFile?.path} · {version.path}{/if}
                {#if version.preview}<pre>{version.preview}</pre>{/if}
                {#if historyFile?.kind === 'note' && current && version.revision !== current}
                  <button type="button" class="secondary" disabled={blocked} onclick={() => compareHistory(version.revision, current)}>Compare version</button>
                {/if}
                {#if historyFile?.kind === 'attachment' && !version.deleted && version.revision !== historyPage.currentRevision && catalog.uploadApproved && canEnroll}
                  <button type="button" class="secondary" disabled={blocked} onclick={() => { restoreChoice = version.revision; }}>Restore this version…</button>
                {/if}
              </li>
            {/each}
          </ul>
          {#if historyPage.before}
            <button class="secondary" disabled={blocked} onclick={() => loadHistory(historyPage?.before ?? null)}>Load older versions</button>
          {/if}
          {#if historyFile?.kind === 'note' && historyPage.versions.length > 1}
            <details class="activity-details">
              <summary>Choose two versions to compare</summary>
              <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void compareHistory(older, newer); }}>
                <label>First version <select bind:value={older} onchange={() => { comparison = undefined; restoreChoice = ''; }} required disabled={blocked}>
                  <option value="">Choose a version</option>
                  {#each historyPage.versions as version (version.revision)}<option value={version.revision}>{versionLabel(version)}</option>{/each}
                </select></label>
                <label>Second version <select bind:value={newer} onchange={() => { comparison = undefined; restoreChoice = ''; }} required disabled={blocked}>
                  {#each historyPage.versions as version (version.revision)}<option value={version.revision}>{versionLabel(version)}</option>{/each}
                </select></label>
                <button class="secondary" disabled={blocked || !older || !newer || older === newer}>Compare versions</button>
              </form>
            </details>
          {/if}
          {#if comparison}
            <div class="modal-form" aria-label="Version comparison">
              <h4 tabindex="-1" bind:this={comparisonElement}>Version comparison</h4>
              {#key comparison}
                <SyncNoteDiff {...comparison} beforeLabel="Earlier version" afterLabel={newer === historyPage.currentRevision ? 'Current cloud version' : 'Later version'} />
              {/key}
              {#if catalog.uploadApproved && canEnroll}
                <div class="actions">
                  {#if comparison.before !== null}<button class="secondary" disabled={blocked} onclick={() => { restoreChoice = older; }}>Restore earlier version…</button>{/if}
                  {#if comparison.after !== null && newer !== historyPage.currentRevision}<button class="secondary" disabled={blocked} onclick={() => { restoreChoice = newer; }}>Restore later version…</button>{/if}
                </div>
              {/if}
            </div>
          {/if}
          {#if restoreChoice && catalog.uploadApproved && canEnroll}
            {@const selected = historyPage.versions.find((version) => version.revision === restoreChoice)}
            {#if selected}
              <p>Restore the version from {versionLabel(selected)}? It will become the latest cloud version. The current version stays in history.</p>
              <div class="actions">
                <button class="primary" disabled={blocked} onclick={() => restoreRevision(selected.revision)}>Restore as new version</button>
                <SettingsBackButton label="Cancel restore" disabled={blocked} onclick={() => { restoreChoice = ''; }} />
              </div>
            {/if}
          {/if}
        {/if}
      {:else}
        <p class="muted">No version history for the selected files.</p>
      {/if}
    {/if}
  {:else if catalog?.state === 'other_account'}
    <p>This folder is enrolled with another account or service.</p>
  {:else if vault}
    <div class="actions"><button class="secondary" disabled={blocked} onclick={inspect}>Set up sync for {vault.name}</button></div>
  {:else}
    <p class="muted">Open a local project to enroll it or link a cloud project.</p>
  {/if}

  {#if !draft && !uploadCatalog && !uploadDraft}
    {#if boundProjectId && !missingProject}
      {@render projectBackups(boundProjectId, vault?.name ?? 'Lode project')}
    {/if}
    <div class="actions"><button class="secondary" disabled={blocked || loadingCloud} onclick={listCloudProjects}>{cloud ? 'Refresh cloud projects' : 'Find cloud projects'}</button></div>
    {#if cloud?.length}
      <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void unlock(); }}>
        <label>Cloud project on this device
          <select value={selectedProject} onchange={(event) => selectCloud(event.currentTarget.value)} required disabled={blocked}>
            <option value="">Choose a project ID</option>
            {#each cloud as project (project.projectId)}
              <option value={project.projectId}>{project.name || `Synced project ${project.projectId.slice(0, 8)}`}{project.unlocked ? ' (key saved)' : ''}</option>
            {/each}
          </select>
        </label>
        {#if selectedCloud && !selectedCloud.unlocked}
          <label class="check"><input type="checkbox" bind:checked={recovery} onchange={() => { secret = ''; }} disabled={blocked} /> Use recovery key</label>
          <label>{recovery ? 'Recovery key' : 'Sync passphrase'}
            <input type="password" bind:value={secret} maxlength="1024" autocomplete="off" required disabled={blocked} />
          </label>
          <div class="actions"><button class="primary" type="submit" disabled={blocked}>Unlock project</button></div>
        {/if}
      </form>
      {#if selectedCloud?.unlocked && selectedCloud.projectId !== boundProjectId}
        {@render projectBackups(selectedCloud.projectId, selectedCloud.name ?? 'Lode project')}
      {/if}
      {#if selectedCloud && selectedCloud.projectId !== boundProjectId}
        {@render devicePairing(selectedCloud.projectId, selectedCloud.unlocked)}
      {/if}
      {#if selectedCloud && (selectedCloud.repairable || inspectionFailed) && selectedCloud.projectId !== boundProjectId}
        {#key selectedCloud.projectId}
          {@render repairActions(selectedCloud.projectId, false, !!selectedCloud.repairable, selectedCloud.unlocked)}
        {/key}
      {:else if selectedCloud?.unlocked && selectedCloud.projectId !== boundProjectId}
        <button class="secondary" disabled={blocked || !canEnroll} onclick={() => editProjectName(selectedCloud!.projectId)}>Share project name</button>
        {#if openingCloud}
          <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void openCloudProject(); }}>
            <label>Folder name <input bind:value={folderName} required disabled={blocked} /></label>
            <p class="muted">Lode will create a new folder. Changes from this device will sync automatically.</p>
            <div class="actions"><button class="primary" type="submit" disabled={blocked || !folderName.trim()}>Choose location and open</button></div>
          </form>
        {:else}
          <div class="actions"><button class="primary" disabled={blocked} onclick={() => { openingCloud = true; }}>Open project</button></div>
        {/if}
        {#if vault && catalog?.state === 'available'}
          <details><summary>Link the current folder for downloads first</summary>
            <p class="muted">Matching notes share one local file. If two notes have the same path and different text, Lode keeps your local note and gives the cloud copy a different name. Review an upload selection after the download finishes.</p>
            <label class="check"><input type="checkbox" bind:checked={linkExclusive} disabled={blocked} /> This folder is outside Git and other sync services.</label>
            <div class="actions"><button class="secondary" disabled={blocked || !linkExclusive} onclick={link}>Link to {vault.name}</button></div>
          </details>
        {/if}
      {/if}
      {#if selectedCloud && deleteProjectId === selectedCloud.projectId}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void deleteCloudProject(); }}>
          <p>Permanently delete cloud notes, attachments, version history, and backups for <code>{deleteProjectId}</code> from Sync on all devices? Local files stay. Cloud-only files and versions can’t be recovered.</p>
          <label>Type the cloud project ID to confirm
            <input bind:value={deletionConfirmation} spellcheck="false" autocomplete="off" required disabled={blocked} />
          </label>
          <div class="actions">
            <button class="secondary" type="submit" disabled={blocked || deletionConfirmation.trim() !== deleteProjectId}>Permanently delete cloud project</button>
            <SettingsBackButton label="Back to cloud project" disabled={blocked} onclick={cancelDeletion} />
          </div>
        </form>
      {:else if selectedCloud}
        <div class="actions"><button class="secondary" disabled={blocked} onclick={() => { deleteProjectId = selectedProject; }}>Delete cloud project…</button></div>
      {/if}
    {:else if cloud}
      <p class="muted">No enrolled projects.</p>
    {/if}
  {/if}

{#snippet projectBackups(projectId: string, name: string)}
  {#key projectId}
    <LodeSyncProjectBackups disabled={blocked} onbusy={(working) => { backupBusy = working; }}
      list={() => request<ProjectBackup[]>({ type: 'list_project_backups', projectId })}
      download={async () => {
        const saved = await request<string | null>({ type: 'export_cloud_project', projectId, name });
        return saved ? 'Project ZIP saved.' : null;
      }}
      recover={(backupId, name) => recoverBackup(projectId, backupId, name)} />
  {/key}
{/snippet}

{#if renameProjectId}
    <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void shareProjectName(renameProjectId); }}>
      <label>Project name on your synced devices <input bind:value={sharedName} maxlength="80" required disabled={blocked} /></label>
      <div class="actions">
        <button class="primary" type="submit" disabled={blocked || !sharedName.trim()}>Save project name</button>
        <SettingsBackButton label="Cancel rename" disabled={blocked} onclick={() => { renameProjectId = ''; }} />
      </div>
    </form>
  {/if}
  {#if error}<p role="alert" class="modal-error">{error}</p>{/if}
  {#if notice}<p role="status" class="muted">{notice}</p>{/if}
</section>

<style>
  .project-setup { padding: 0.75rem 0 0; border-top: 1px solid var(--line); }
  .project-setup .modal-form { padding: 0; }
  h3, h4 { margin: 0; }
  .actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .preview { max-height: 11rem; overflow: auto; overflow-wrap: anywhere; margin: 0; }
  .preview pre { white-space: pre-wrap; overflow-wrap: anywhere; }
  .preview li { margin-block: 0.3rem; }
  .preview button { text-align: start; white-space: normal; }
  .sync-summary { display: grid; gap: 0.5rem; padding: 0.75rem; background: var(--field); border-radius: var(--lode-control-radius); }
  .activity-details { min-width: 0; overflow-wrap: anywhere; }
  .activity-details summary { cursor: pointer; padding-block: 0.3rem; }
  .activity-details[open] > :not(summary) { margin-block: 0.5rem; }
  .check { display: flex; align-items: baseline; gap: 0.5rem; }
  .check input { width: auto; min-width: 0; }
  fieldset { min-width: 0; margin: 0; }
</style>
