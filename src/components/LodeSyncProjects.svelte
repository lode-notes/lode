<script lang="ts">
  import { projectSettingsPath } from '../lib/project-settings';
  import { t } from '../lib/i18n.svelte';

  import SettingsBackButton from './SettingsBackButton.svelte';
  import { invoke } from '@tauri-apps/api/core';
  import { onDestroy, tick, type Snippet } from 'svelte';
  import { DesktopVault } from '../lib/vault';
  import LodeDevicePairing from './LodeDevicePairing.svelte';
  import LodeSyncCloudExport from './LodeSyncCloudExport.svelte';
  import LodeSyncProjectBackups, { type ProjectBackup } from './LodeSyncProjectBackups.svelte';
  import LodeSyncUploadSelection, { type SyncEntry as Entry } from './LodeSyncUploadSelection.svelte';
  import type { DevicePairing, DevicePairingReply } from '../lib/mobile-sync';
  import { syncActivityStatus, type QueuedAttachment, type SyncAccess, type SyncActivity, type SyncRound, type SyncVerification } from '../lib/sync-activity';
  import SyncAttachmentProgress from './SyncAttachmentProgress.svelte';
  import SyncNoteDiff from './SyncNoteDiff.svelte';
  import SyncStatusCard from './SyncStatusCard.svelte';
  import SyncQueuedEdits from './SyncQueuedEdits.svelte';
  import { recoverProjectFromDate, restoreFileVersion } from '../lib/sync-recovery';

  let { vault, canEnroll, access, billingAction, disabled, inspectProject, onopen, onrename, onsync, round, issue, historyPath }: {
    vault?: DesktopVault | null; canEnroll: boolean; access?: SyncAccess; billingAction: Snippet; disabled: boolean; inspectProject?: boolean;
    onopen: (root: string) => Promise<void>;
    onrename?: (path: string, kind: 'folder' | 'note' | 'attachment') => void;
    onsync?: () => void;
    round?: SyncRound; issue: string; historyPath?: string;
  } = $props();

  type ReviewedEntry = Entry & { blockedReason: string | null };
  type Selection = { folders: string[]; excludedNotes: string[]; attachments: boolean; automaticAttachments: boolean; followAttachmentChanges: boolean };
  type LocalCatalog = { state: 'available'; entries: Entry[] };
  type Catalog = LocalCatalog
    | { state: 'pending' | 'enrolled' | 'linked'; projectId: string; paused: boolean; uploadApproved: boolean; recoveryCopy?: boolean }
    | { state: 'other_account' };
  type Draft = { draftId: string; entries: ReviewedEntry[]; recoveryKey: string };
  type UploadDraft = Omit<Draft, 'recoveryKey'>;
  type UploadCatalog = { entries: Entry[]; selection: Selection; exclusionReviewNeeded: boolean };
  const changeLabels = { added: 'Added', removed: 'No longer found at this path', modified: 'Changed', exclusion_changed: 'Exclusion changed' };
  type StaleReview<T> = { state: 'review_stale'; changes: Record<string, keyof typeof changeLabels>; catalog: T };
  type CloudProject = { projectId: string; unlocked: boolean; name?: string | null; repairable?: boolean };
  type Setup = 'choose' | 'enroll' | 'open' | 'connect';
  type LinkPreview = { previewId: string; matches: number; downloads: number; needsReview: number; attachments: number };
  type CloudAttachment = { itemId: string; revision: string; path: string; bytes: number; originalPath?: string | null };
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
  type NoteReview = {
    path: string; saved: string; otherPath: string | null; other: string | null;
    collision: boolean; resolutionBlocked: string | null;
  };
  type NoteCollisionResolution = { path: string; otherPath: string };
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
    | { type: 'preview_link'; root: string; projectId: string }
    | { type: 'link'; root: string; projectId: string; exclusive: boolean; previewId: string }
    | { type: 'open_cloud_project'; parent: string; name: string; projectId: string; recoveryCopy?: boolean }
    | { type: 'list_project_backups'; projectId: string }
    | { type: 'open_project_backup'; projectId: string; backupId: string; parent: string; name: string }
    | { type: 'locate_moved_project'; root: string; projectId: string }
    | { type: 'rebuild_sync' | 'verify_sync'; root: string };

  let catalog = $state.raw<Catalog>();
  let inspectionFailed = $state(false);
  let setup = $state<Setup>();
  let setupHeading = $state<HTMLElement>();
  let linkFolder = $state.raw<DesktopVault>();
  let linkPreview = $state.raw<LinkPreview>();
  let linkPreviewHeading = $state<HTMLElement>();
  let draft = $state.raw<Draft>();
  let uploadDraft = $state.raw<UploadDraft>();
  let uploadCatalog = $state.raw<UploadCatalog>();
  let staleChanges = $state.raw<StaleReview<unknown>['changes']>();
  let uploadSearch = $state('');
  let cloud = $state.raw<CloudProject[]>();
  let renameProjectId = $state('');
  let sharedName = $state('');
  let cloudAttachments = $state.raw<CloudAttachment[]>();
  let recoveredAttachment = $state<string>();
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
  let showSetupPassphrase = $state(false);
  let savedRecoveryKey = $state('');
  let recoveryVerified = $state(false);
  let recoveryFeedback = $state('');
  let recoveryMismatch = $state(false);
  let uploadApproved = $state(false);
  let selectedProject = $state('');
  let deleteProjectId = $state('');
  let deletionConfirmation = $state('');
  let secret = $state('');
  let recovery = $state(false);
  let showUnlockPassphrase = $state(false);
  let linkExclusive = $state(false);
  let folderName = $state('');
  let repairCopyId = $state('');
  let recoveryFolderName = $state('');
  let confirmingRebuild = $state(false);
  let verifying = $state(false);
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
  let projectName = $derived(cloud?.find((project) => project.projectId === boundProjectId)?.name ?? vault?.name);
  let binding = $derived(catalog?.state === 'enrolled' || catalog?.state === 'linked' ? catalog : undefined);
  let statusActivity = $derived(activity ?? (!catalog ? round?.activity : undefined));
  export function supportActivity() {
    return statusActivity;
  }
  let status = $derived(syncActivityStatus(statusActivity, {
    more: !!round?.more && (!catalog || !!liveActivity), issue,
    paused: binding?.paused ?? statusActivity?.paused,
    readOnly: binding ? !binding.uploadApproved : statusActivity?.downloadOnly,
    access: boundProjectId || statusActivity ? access : undefined,
  }));
  let statusDetail = $derived(
    missingProject ? t('This cloud project is unavailable. Disconnect removes the link on this device and keeps its saved notes and attachments. Set up Sync again and review uploads to sync this folder.')
    : catalog?.state === 'pending' ? t('Sync setup is incomplete.')
    : catalog?.state === 'other_account' ? t('This folder is connected to another account or sync service.')
    : status.kind === 'paused' ? (binding?.recoveryCopy
      ? t('Resume downloads on this device. Edits to this recovery copy stay here.')
      : t('Resume Sync on this device. Review what to upload before your edits can sync again.'))
    : status.kind === 'payment' ? t('You can keep editing locally.')
    : status.kind === 'subscription' ? t('Sync needs an active subscription to upload changes.')
    : status.kind === 'offline' ? t('Sync will try again when you’re connected.')
    : status.kind === 'read-only' ? (binding?.recoveryCopy ? t('This recovery copy can download files.') : t('This device can download files. New edits stay here.'))
    : !setup && catalog?.state === 'available' ? (access ? t('An active subscription lets you sync this project.') : t('Set up Sync to access this project on your other devices.'))
    : !vault ? t('Open a cloud project or choose a local project to set up Sync.')
    : undefined
  );

  let entries = $derived(uploadCatalog?.entries ?? (catalog?.state === 'available' ? catalog.entries : []));
  const filenameEncoder = new TextEncoder();
  let localRenames = $derived(entries.filter(({ path }) => {
    const parts = path.split('/');
    return filenameEncoder.encode(parts.at(-1) ?? '').length > 255
      && parts.slice(0, -1).every((part) => filenameEncoder.encode(part).length <= 255);
  }));
  let entryKinds = $derived(new Map(entries.map((entry) => [entry.path, entry.kind])));
  let missingChoices = $derived(folders.some((path) => path !== '.' && entryKinds.get(path) !== 'folder')
    || excludedNotes.some((path) => path !== projectSettingsPath && entryKinds.get(path) !== 'note'));
  async function request<T>(action: Action) {
    const result = await invoke<T>('lode_sync_project', { action });
    switch (action.type) {
      case 'retry': case 'link': case 'set_paused':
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
    showSetupPassphrase = false;
    savedRecoveryKey = recoveryFeedback = '';
    recoveryVerified = recoveryMismatch = uploadApproved = false;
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
      staleChanges = undefined;
      uploadSearch = '';
      attachments = automaticAttachments = followAttachmentChanges = exclusive = false;
    });
  }

  async function showSetup(next?: Setup) {
    if (next === 'enroll') {
      if (catalog?.state !== 'available') await inspect();
      if (catalog?.state !== 'available') return;
    }
    if (next === 'connect') linkFolder = catalog?.state === 'available' ? vault ?? undefined : undefined;
    setup = next;
    linkPreview = undefined;
    linkExclusive = false;
    passphrase = repeated = secret = error = notice = '';
    showSetupPassphrase = showUnlockPassphrase = false;
    await tick();
    setupHeading?.focus();
  }

  let projectSection = $state<HTMLElement>();
  export async function continueSetup() {
    if (setup || binding || draft || uploadDraft || uploadCatalog) {
      (setupHeading ?? projectSection)?.focus();
    } else {
      await showSetup('choose');
    }
  }

  function reveal(details: HTMLDetailsElement | undefined) {
    if (!details) return;
    details.open = true;
    details.querySelector('summary')?.focus();
  }

  async function readActivity(root: string, preserveBlocked = true) {
    const observed = round;
    const previous = observed?.activity ?? activitySnapshot;
    const snapshot = await request<SyncActivity>({ type: 'activity', root }).catch(() => undefined);
    if (!snapshot || !mounted) return;
    if (previous?.projectId === snapshot.projectId) {
      snapshot.lastSuccess = Math.max(previous.lastSuccess ?? 0, snapshot.lastSuccess ?? 0) || null;
      if (preserveBlocked && observed?.activity === previous) snapshot.blocked = previous.blocked;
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

  function reviewNote(path: string) {
    if (!vault) return;
    const { root } = vault;
    return run(async () => {
      reviewing = await request<NoteReview>({ type: 'note_review', root, path, keepBoth: false });
      await tick();
      noteReviewElement?.focus();
    });
  }

  function keepReviewedNotes() {
    if (!vault || !reviewing) return;
    const { root } = vault;
    const { path, other } = reviewing;
    return run(async () => {
      const resolution = await request<NoteCollisionResolution | null>({ type: 'note_review', root, path, keepBoth: true });
      reviewing = undefined;
      await readActivity(root, !resolution);
      if (resolution) {
        notice = t('Queued the cloud copy at “{path}”. The local note at “{otherPath}” can sync once the cloud path is clear.', { path: resolution.path, otherPath: resolution.otherPath });
      } else {
        notice = other === null ? t('The saved copy was kept.') : t('Both copies were kept.');
      }
      onsync?.();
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

  async function restoreSelection(review: StaleReview<LocalCatalog | UploadCatalog>) {
    const fresh = review.catalog;
    if ('state' in fresh) {
      catalog = fresh;
    } else {
      // Keep edits to the previous selection while picking up exclusions that Sync tracked to new paths.
      const previous = new Set(uploadCatalog?.selection.excludedNotes);
      const selected = new Set(excludedNotes);
      const retained = new Set(fresh.selection.excludedNotes.filter((path) => !previous.has(path) || selected.has(path)));
      for (const path of selected) {
        if (!previous.has(path)) retained.add(path);
      }
      excludedNotes = [...retained];
      uploadCatalog = fresh;
    }
    staleChanges = review.changes;
    await tick();
    setupHeading?.focus();
  }

  function prepare() {
    if (!vault) return;
    const root = vault.root;
    return run(async () => {
      if (passphrase !== repeated) throw 'The passphrases do not match.';
      try {
        const prepared = await request<Draft | StaleReview<LocalCatalog>>({ type: 'prepare', root, folders, excludedNotes, attachments, automaticAttachments, followAttachmentChanges, passphrase, exclusive });
        if ('state' in prepared) {
          if (mounted) await restoreSelection(prepared);
        } else if (mounted) draft = prepared;
        else void discard(prepared.draftId);
      } finally {
        passphrase = repeated = '';
        showSetupPassphrase = false;
      }
    });
  }

  async function copyRecoveryKey() {
    const current = draft;
    if (!current) return;
    let feedback = 'Recovery key copied. Save it somewhere you can reach from another device.';
    try {
      await navigator.clipboard.writeText(current.recoveryKey);
    } catch {
      feedback = 'Could not copy automatically. Select the recovery key and copy it.';
    }
    if (draft === current) recoveryFeedback = feedback;
  }

  function verifyRecoveryKey() {
    if (!draft || blocked || !savedRecoveryKey.trim()) return;
    recoveryVerified = savedRecoveryKey.trim() === draft.recoveryKey;
    recoveryMismatch = !recoveryVerified;
    if (recoveryVerified) savedRecoveryKey = '';
  }

  function enroll() {
    if (!vault || !draft || !canEnroll || !recoveryVerified || !uploadApproved) return;
    const { root } = vault;
    const { draftId } = draft;
    return run(async () => {
      try {
        const result = await request<Catalog | StaleReview<LocalCatalog>>({ type: 'confirm', root, draftId, recoverySaved: recoveryVerified });
        if (result.state === 'review_stale') {
          resetDraft();
          await restoreSelection(result);
          return;
        }
        catalog = result;
        onsync?.();
        setup = undefined;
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
      linkPreview = undefined;
      linkExclusive = false;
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
    showUnlockPassphrase = false;
    linkExclusive = false;
    linkPreview = undefined;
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
      notice = t('Cloud project deleted. Server cleanup queued. Local files kept.');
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
      notice = t('Disconnected from the missing cloud project. Local files kept.');
    });
  }

  function unlock() {
    return run(async () => {
      try {
        const project = await request<CloudProject>({ type: 'unlock', projectId: selectedProject, secret, recovery });
        cloud = cloud?.map((entry) => entry.projectId === project.projectId ? { ...entry, ...project } : entry);
        if (project.name) folderName = project.name;
        notice = t('Project key saved securely on this device.');
      } finally {
        secret = '';
        showUnlockPassphrase = false;
      }
    });
  }

  function chooseLinkFolder() {
    return run(async () => {
      const folder = await DesktopVault.pick(linkFolder?.root ?? vault?.root, 'Choose the folder that already has notes');
      if (!folder || !mounted) return;
      linkFolder = folder;
      linkPreview = undefined;
      linkExclusive = false;
    });
  }

  function previewLink() {
    if (!linkFolder || !selectedCloud?.unlocked) return;
    const { root } = linkFolder;
    const { projectId } = selectedCloud;
    return run(async () => {
      linkPreview = undefined;
      linkExclusive = false;
      linkPreview = await request<LinkPreview>({ type: 'preview_link', root, projectId });
      await tick();
      linkPreviewHeading?.focus();
    });
  }

  function link() {
    if (!linkFolder || !selectedCloud?.unlocked || !linkExclusive || !linkPreview) return;
    const { root } = linkFolder;
    const { projectId } = selectedCloud;
    const { previewId } = linkPreview;
    return run(async () => {
      let connected: Catalog;
      try {
        connected = await request<Catalog>({ type: 'link', root, projectId, exclusive: linkExclusive, previewId });
      } finally {
        linkExclusive = false;
        linkPreview = undefined;
      }
      if (!mounted) return;
      if (root !== vault?.root) {
        await onopen(root);
      } else {
        catalog = connected;
        await showSetup();
        selectCloud('');
        await readActivity(root);
      }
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
      notice = t('Lode will check the cloud again when Sync next runs. Pending edits are saved.');
    });
  }

  function verifySync() {
    if (!vault) return;
    const { root } = vault;
    return run(async () => {
      verifying = true;
      try {
        const { checked, fetched, localOnly } = await request<SyncVerification>({ type: 'verify_sync', root });
        notice = t('Checked {checked} cloud records and re-fetched {fetched}. Kept {localOnly} indexed records not listed in the cloud.', { checked, fetched, localOnly });
      } catch (failure) {
        error = t('Could not verify Sync: {detail}', { detail: String(failure) });
      } finally {
        verifying = false;
        onsync?.();
      }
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

  async function recoverBackup(projectId: string, backupId: string, name: string, parent?: string) {
    if (!parent || !mounted) return;
    const { root } = await request<{ root: string }>({ type: 'open_project_backup', parent, name, projectId, backupId });
    if (mounted) await onopen(root);
  }

  async function queuedEdits(projectId: string | null) {
    if (!vault || !projectId || projectId !== boundProjectId) return null;
    const snapshot = await request<SyncActivity>({ type: 'activity', root: vault.root });
    if (snapshot.projectId !== projectId) return null;
    return [...new Set([
      ...snapshot.uploads, ...snapshot.blocked, ...(snapshot.failedUploads ?? []).map(({ path }) => path),
    ])].sort((a, b) => a.localeCompare(b));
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
      staleChanges = undefined;
      uploadSearch = '';
      uploadCatalog = current;
    });
  }

  function previewUpload() {
    if (!vault || !uploadCatalog) return;
    const { root } = vault;
    const { selection, exclusionReviewNeeded } = uploadCatalog;
    return run(async () => {
      const review = await request<UploadDraft | StaleReview<UploadCatalog>>({ type: 'preview_upload', root, folders, excludedNotes, attachments,
        automaticAttachments, followAttachmentChanges, exclusive, previousExclusions: selection.excludedNotes,
        previousExclusionReviewNeeded: exclusionReviewNeeded });
      if ('state' in review) {
        if (mounted) await restoreSelection(review);
      } else if (mounted) uploadDraft = review;
      else void discard(review.draftId);
    });
  }

  function confirmUpload() {
    if (!vault || !uploadDraft) return;
    const { root } = vault;
    const { draftId } = uploadDraft;
    return run(async () => {
      try {
        const result = await request<Catalog | StaleReview<UploadCatalog>>({ type: 'confirm_upload', root, draftId });
        if (result.state === 'review_stale') {
          uploadDraft = undefined;
          await restoreSelection(result);
          return;
        }
        catalog = result;
        onsync?.();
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

  function downloadAttachment({ itemId, revision, originalPath }: CloudAttachment) {
    if (!vault) return;
    const { root } = vault;
    return run(async () => {
      const { path } = await request<{ path: string }>({ type: 'download_attachment', root, itemId, revision });
      recoveredAttachment = originalPath ? path : undefined;
      notice = t('Downloaded to {path}.', { path });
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
      notice = t('Project name shared with your unlocked devices.');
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
      notice = deleteCloud ? t('Cloud deletion queued.') : t('Review cleared. Files were kept.');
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
      notice = t('Attachment queued. Interrupted uploads retry automatically.');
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
      notice = t('The queued attachment is ready to upload.');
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
    if (!file) { notice = t('This note has no synced versions yet.'); return; }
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
    if (version.revision === historyPage?.currentRevision) return t('Current cloud version · {date}', { date });
    return version.deleted ? t('Deleted · {date}', { date }) : date;
  }

  function restoreRevision(revision: string) {
    if (!vault || !historyPage || !historyItemId) return;
    const { root } = vault;
    const { currentRevision } = historyPage;
    const itemId = historyItemId;
    return run(async () => {
      await request({ type: 'restore_revision', root, itemId, revision, currentRevision });
      resetHistory();
      notice = t('Restored as a new cloud revision. Available on the next sync.');
    });
  }
</script>

{#snippet filenameIssues(files: { path: string; kind: Entry['kind']; originalPath?: string | null }[])}
  <h4>{t('Names to shorten')}</h4>
  <p>{t('Use at most 255 UTF-8 bytes per name, including the extension.')}</p>
  <ul class="preview">
    {#each files as file (file.path)}
      <li>
        <strong>{file.path}</strong>
        {#if file.originalPath}<span>{t("Recovered from")} {file.originalPath}</span>{/if}
        {#if onrename}
          <button class="secondary" disabled={blocked} onclick={() => onrename?.(file.path, file.kind)}>{t("Rename")}</button>
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

{#if localRenames.length}
  {@render filenameIssues(localRenames)}
{/if}

{#snippet devicePairing(id: string, unlocked: boolean)}
  {#key `${id}:${unlocked}`}
    <LodeDevicePairing {unlocked} disabled={blocked}
      request={(pairing) => request<DevicePairingReply>({ type: 'pair_device', projectId: id, pairing })}
      onaccepted={(name) => {
        cloud = cloud?.map((entry) => entry.projectId === id ? { ...entry, unlocked: true, name } : entry);
        if (name) folderName = name;
        if (id === boundProjectId) onsync?.();
        notice = t('Project key saved securely on this device.');
      }} />
  {/key}
{/snippet}

{#snippet repairActions(projectId: string, current: boolean, canLocate: boolean, canCopy: boolean)}
  <details>
    <summary>{t('Repair Sync')}</summary>
    {#if canLocate}
      <p class="muted">{t('If you moved or renamed the project folder, reconnect it to the same cloud project and keep its pending changes.')}</p>
      {#if movedFolder?.projectId === projectId}
        <p class="muted">{t("Reconnect")} <code>{movedFolder.root}</code> {t("to this cloud project. The repair updates the connection. Sync resumes using the same folder selection.")}</p>
        <div class="actions">
          <button class="primary" disabled={blocked} onclick={locateMovedProject}>{t("Reconnect this folder")}</button>
          <SettingsBackButton label={t("Choose a different folder")} disabled={blocked} onclick={() => { movedFolder = undefined; }} />
        </div>
      {:else}
        <button class="secondary" disabled={blocked} onclick={() => chooseMovedFolder(projectId)}>{t("Locate moved folder")}</button>
      {/if}
    {/if}
    {#if current}
      <p class="muted">{t('Recheck the cloud if downloads are stuck. Lode keeps the local edit journal and its pending changes.')}</p>
      {#if confirmingRebuild}
        <p class="muted">{t('The rebuild resets where downloads resume. The next sync checks for cloud changes and applies them using the usual conflict handling.')}</p>
        <div class="actions">
          <button class="primary" disabled={blocked} onclick={rebuildSync}>{t("Rebuild download state")}</button>
          <SettingsBackButton label={t("Cancel rebuild")} disabled={blocked} onclick={() => { confirmingRebuild = false; }} />
        </div>
      {:else}
        <button class="secondary" disabled={blocked} onclick={() => { confirmingRebuild = true; }}>{t("Review rebuild")}</button>
      {/if}
    {/if}
    {#if canCopy}
      <p class="muted">{t('Download cloud notes into a separate folder and retrieve attachments as needed. Edits in the recovery copy stay on this device.')}</p>
      {#if repairCopyId === projectId}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void openRecoveryCopy(projectId); }}>
          <label>{t("Recovery folder name")} <input bind:value={recoveryFolderName} required disabled={blocked} /></label>
          <div class="actions">
            <button class="primary" type="submit" disabled={blocked || !recoveryFolderName.trim()}>{t("Choose location and open")}</button>
            <SettingsBackButton label={t("Cancel recovery copy")} disabled={blocked} onclick={() => { repairCopyId = ''; }} />
          </div>
        </form>
      {:else}
        <button class="secondary" disabled={blocked} onclick={() => nameRecoveryCopy(projectId)}>{t("Open a fresh copy")}</button>
      {/if}
    {/if}
  </details>
{/snippet}

{#snippet uploadReview(entries: ReviewedEntry[])}
  <ul class="preview" aria-label={t('Upload review')}>
    {#each entries as entry (entry.path)}
      {@const reason = entry.blockedReason ?? (entry.kind === 'attachment' && !automaticAttachments
        ? t('Queue it in Attachment uploads to sync it.') : null)}
      <li>
        {entry.path}{entry.kind === 'folder' ? '/' : ` · ${size(entry.bytes)}`}
        <strong> · {reason ? t('Stays on this device') : t('Will sync')}</strong>
        {#if reason}<span> — {reason}</span>{/if}
      </li>
    {/each}
  </ul>
{/snippet}

{#snippet cloudPicker()}
  {#if cloud?.length}
    <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void unlock(); }}>
      <label>{t("Synced project")}
        <select value={selectedProject} onchange={(event) => selectCloud(event.currentTarget.value)} required disabled={blocked}>
          <option value="">{t('Choose a project')}</option>
          {#each cloud as project (project.projectId)}
            <option value={project.projectId}>{project.name || t('Synced project {id}', { id: project.projectId.slice(0, 8) })}</option>
          {/each}
        </select>
      </label>
      {#if selectedCloud && !selectedCloud.unlocked}
        <p class="muted">{t('You’re signed in. Use the passphrase you chose for this project, the recovery key you saved, or approve this device from another device that already has the project unlocked.')}</p>
        <label class="check"><input type="checkbox" bind:checked={recovery} onchange={() => { secret = ''; showUnlockPassphrase = false; }} disabled={blocked} /> {t("Use recovery key instead")}</label>
        <label>{recovery ? t('Recovery key') : t('Sync passphrase')}
          <input type={showUnlockPassphrase ? 'text' : 'password'} bind:value={secret} maxlength="1024" autocomplete="off"
            autocapitalize="off" spellcheck="false" required disabled={blocked} />
        </label>
        <div class="actions">
          <button class="primary" type="submit" disabled={blocked}>{t("Unlock project")}</button>
          {#if !recovery}
            <button class="secondary" type="button" disabled={blocked} onclick={() => { showUnlockPassphrase = !showUnlockPassphrase; }}>
              {showUnlockPassphrase ? t('Hide passphrase') : t('Show passphrase')}
            </button>
          {/if}
        </div>
      {/if}
    </form>
  {:else if loadingCloud}
    <p role="status">{t('Looking for synced projects…')}</p>
  {:else if cloud}
    <p class="muted">{t('No synced projects in this account.')}</p>
  {/if}
  <div class="actions"><button class="secondary" disabled={blocked || loadingCloud} onclick={listCloudProjects}>{cloud ? t('Refresh cloud projects') : t('Find cloud projects')}</button></div>
{/snippet}

<section bind:this={projectSection} tabindex="-1" class="modal-form project-sync" aria-label={t('Project sync')} aria-busy={busy}>
  <SyncStatusCard label={status.label} project={projectName} detail={statusDetail} lastSync={statusActivity?.lastSuccess}>
    {#if missingProject}
      <button class="primary" disabled={blocked} onclick={disconnectMissingProject}>{t("Disconnect this project on this device")}</button>
    {:else if catalog?.state === 'pending'}
      <button class="primary" disabled={blocked} onclick={retry}>{t("Retry enrollment")}</button>
    {:else if binding && !setup && !uploadDraft && !uploadCatalog && !attachmentUploadReview}
      {#if status.kind === 'paused'}
        <button class="primary" disabled={blocked} onclick={togglePaused}>{t("Resume sync")}</button>
      {:else if status.kind === 'payment' || status.kind === 'subscription'}
        {@render billingAction()}
      {:else if status.kind === 'offline'}
        <button class="primary" disabled={blocked} onclick={onsync}>{t("Try again")}</button>
      {:else if status.kind === 'attention' || status.kind === 'review'}
        {#if activity?.noteReviews.length}
          <button class="primary" onclick={() => reveal(activityDetails)}>{t("Review saved")} {activity.noteReviews.length === 1 ? 'copy' : 'copies'} ({activity.noteReviews.length})</button>
        {:else if activity?.renamePaths?.length}
          <button class="primary" onclick={() => reveal(activityDetails)}>{t("Review filenames (")}{activity.renamePaths.length})</button>
        {:else if binding.uploadApproved && activity?.attachmentUploadReview && !attachmentUploads?.queued?.resumeApprovalId}
          {@const queued = activity.attachmentUploadReview}
          <button class="primary" disabled={blocked} onclick={() => { attachmentUploadReview = queued; }}>{t("Review and resume this upload")}</button>
        {:else if activity?.attachmentReviews}
          <button class="primary" disabled={blocked} onclick={showAttachmentReviews}>{t("Review attachments (")}{activity.attachmentReviews})</button>
        {:else}
          <button class="primary" onclick={() => reveal(activityDetails)}>{t("View sync activity")}</button>
        {/if}
      {:else if !binding.uploadApproved && !binding.recoveryCopy && canEnroll}
        <button class="primary" disabled={blocked} onclick={editUploadSelection}>{t("Review upload selection")}</button>
      {:else}
        <button class="secondary" disabled={blocked} onclick={onsync}>{status.kind === 'read-only' ? t('Check for downloads') : t('Sync now')}</button>
      {/if}
      {#if !binding.paused && (binding.state === 'linked' || binding.uploadApproved)}
        <button class="secondary" disabled={blocked || status.kind === 'offline'} onclick={verifySync}>
          {verifying ? t('Verifying Sync…') : t('Verify Sync')}
        </button>
      {/if}
    {:else if !binding && !setup}
      {#if access && catalog?.state === 'available'}
        {@render billingAction()}
        <button class="secondary" disabled={blocked} onclick={() => showSetup('choose')}>{t("Set up Sync")}</button>
      {:else}
        <button class="primary" disabled={blocked} onclick={() => showSetup('choose')}>{t("Set up Sync")}</button>
      {/if}
    {/if}
  </SyncStatusCard>

  {#if boundProjectId && !missingProject && !setup && !uploadCatalog && !uploadDraft && !attachmentUploadReview}
    {@render devicePairing(boundProjectId, cloud?.find((project) => project.projectId === boundProjectId)?.unlocked ?? true)}
  {/if}

  {#if setup === 'choose'}
    <h3 tabindex="-1" bind:this={setupHeading}>{t("What would you like to do?")}</h3>
    <div class="setup-options">
      <div>
        <button class="secondary" disabled={blocked || !vault || catalog?.state === 'other_account' || !!binding} onclick={() => showSetup('enroll')}>{t("Sync this folder")}</button>
        <p class="muted">{binding ? t('This folder is already connected to Sync.') : vault ? t('Save a cloud copy of {name} and sync it across devices.', { name: vault.name }) : t('Open a local folder to start syncing it.')}</p>
      </div>
      <div>
        <button class="secondary" disabled={blocked} onclick={() => showSetup('open')}>{t("Open my project on this device")}</button>
        <p class="muted">{t('Download a synced project into a new folder.')}</p>
      </div>
      <div>
        <button class="secondary" disabled={blocked} onclick={() => showSetup('connect')}>{t("Connect a folder that already has notes")}</button>
        <p class="muted">{t('Compare your local notes with a synced project before connecting them.')}</p>
      </div>
    </div>
    <SettingsBackButton label={t("Back to project sync")} disabled={blocked} onclick={() => showSetup()} />
  {:else if setup === 'open' || setup === 'connect'}
    <SettingsBackButton label={t("Back to setup options")} disabled={blocked} onclick={() => showSetup('choose')} />
    <h3 tabindex="-1" bind:this={setupHeading}>{setup === 'open' ? t('Open my project on this device') : t('Connect a folder that already has notes')}</h3>
    {#if setup === 'connect'}
      {#if linkFolder}<p class="setup-folder"><strong>{t("Local folder")}</strong> {linkFolder.root}</p>{/if}
      <button class="secondary" disabled={blocked} onclick={chooseLinkFolder}>{linkFolder ? t('Choose another folder') : t('Choose a folder')}</button>
    {/if}
    {@render cloudPicker()}
    {#if selectedCloud && selectedCloud.projectId === boundProjectId}
      <p class="muted">{t('This project is already open on this device. Choose another synced project to continue.')}</p>
    {:else if selectedCloud?.repairable}
      {#key selectedCloud.projectId}
        {@render repairActions(selectedCloud.projectId, false, true, selectedCloud.unlocked)}
      {/key}
    {:else if selectedCloud?.unlocked}
      {#if setup === 'open'}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void openCloudProject(); }}>
          <label>{t("New folder name")} <input bind:value={folderName} required disabled={blocked} /></label>
          <div class="actions"><button class="primary" type="submit" disabled={blocked || !folderName.trim()}>{t("Choose location and open")}</button></div>
        </form>
      {:else if linkFolder}
        {#if linkPreview}
          <section class="modal-form link-preview" aria-label={t('Connection preview')}>
            <h4 tabindex="-1" bind:this={linkPreviewHeading}>{t("Connection preview")}</h4>
            <dl>
              <div><dt>{t("Matching notes")}</dt><dd>{linkPreview.matches}</dd></div>
              <div><dt>{t("Notes to download")}</dt><dd>{linkPreview.downloads}</dd></div>
              <div><dt>{t("Notes to review")}</dt><dd>{linkPreview.needsReview}</dd></div>
            </dl>
            <p>{t('Matching notes share one file. When notes differ at the same path, Lode keeps the local note and saves the cloud version as a separate copy.')}</p>
            {#if linkPreview.attachments}
              <p class="muted">{linkPreview.attachments === 1 ? t('1 cloud attachment is available to download separately.') : t('{count} cloud attachments are available to download separately.', { count: linkPreview.attachments })}</p>
            {/if}
            <p class="muted">{t('Your other notes stay in this folder. You can choose what to upload after the first download finishes.')}</p>
            <label class="check"><input type="checkbox" bind:checked={linkExclusive} disabled={blocked} /> {t("This folder is outside Git and other sync services.")}</label>
            <div class="actions">
              <button class="primary" disabled={blocked || !linkExclusive} onclick={link}>{t("Connect folder")}</button>
              <button class="secondary" disabled={blocked} onclick={previewLink}>{t("Refresh preview")}</button>
            </div>
          </section>
        {:else}
          <button class="primary" disabled={blocked} onclick={previewLink}>{t("Preview connection")}</button>
        {/if}
      {/if}
    {:else if selectedCloud}
      {@render devicePairing(selectedCloud.projectId, false)}
    {/if}
  {:else if draft}
    <h4>{t("Enrollment preview:")} {vault?.name}</h4>
    <p class="muted">{t('Review what will sync from this selection before turning on Sync.')}</p>
    {@render uploadReview(draft.entries)}
    <section class="modal-form recovery-setup" aria-label={t('Save and verify your recovery key')}>
      <h4>{t('Save your recovery key')}</h4>
      <p class="muted">{t('This key unlocks the project if you forget its passphrase or lose access to your other devices. Lode shows it only during setup. Save it somewhere you can reach without this project, such as a password manager.')}</p>
      <label>{t("Recovery key")}
        <input readonly value={draft.recoveryKey} spellcheck="false" autocomplete="off" />
      </label>
      <div class="actions"><button class="secondary" type="button" disabled={blocked} onclick={copyRecoveryKey}>{t("Copy recovery key")}</button></div>
      {#if recoveryFeedback}<p role="status">{recoveryFeedback}</p>{/if}
      {#if recoveryVerified}
        <p role="status">{t('Recovery key verified.')}</p>
      {:else}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); verifyRecoveryKey(); }}>
          <label>{t("Paste the recovery key from where you saved it")}
            <input type="password" bind:value={savedRecoveryKey} maxlength="1024" spellcheck="false" autocomplete="off"
              autocapitalize="off" disabled={blocked} oninput={() => { recoveryMismatch = false; }} />
          </label>
          {#if recoveryMismatch}<p role="alert" class="modal-error">{t("That key doesn’t match. Check the copy you saved and try again.")}</p>{/if}
          <div class="actions"><button class="secondary" type="submit" disabled={blocked || !savedRecoveryKey.trim()}>{t("Verify recovery key")}</button></div>
        </form>
      {/if}
    </section>
    <label class="check"><input type="checkbox" bind:checked={uploadApproved} disabled={blocked || !recoveryVerified} /> {t("I approve this upload selection.")}</label>
    {#if !canEnroll}<p class="muted">{t("Enrollment requires active Sync access.")}</p>{/if}
    <div class="actions">
      <button class="primary" disabled={blocked || !canEnroll || !recoveryVerified || !uploadApproved} onclick={enroll}>{t("Turn on Sync")}</button>
      <SettingsBackButton label={t("Back to selection")} disabled={blocked} onclick={() => { resetDraft(); error = notice = ''; }} />
    </div>
  {:else if uploadDraft}
    <h4>{t("First-upload preview:")} {vault?.name}</h4>
    <p class="muted">{t('Review what will sync from this selection. Approval stays on this device.')}</p>
    {@render uploadReview(uploadDraft.entries)}
    <div class="actions">
      <button class="primary" disabled={blocked} onclick={confirmUpload}>{t("Approve this upload selection")}</button>
      <SettingsBackButton label={t("Back to selection")} disabled={blocked} onclick={() => {
        if (uploadDraft) void discard(uploadDraft.draftId);
        uploadDraft = undefined;
      }} />
    </div>
  {:else if attachmentUploadReview}
    <h4>{t('Review queued attachment')}</h4>
    <p><strong>{attachmentUploadReview.path}</strong> · {size(attachmentUploadReview.bytes)}</p>
    <p>{t('Lode checks that the local file still matches the queued version before resuming the upload.')}</p>
    <div class="actions">
      <button class="primary" disabled={blocked} onclick={resumeAttachmentUpload}>{t("Resume this upload")}</button>
      <SettingsBackButton label={t("Back to project sync")} disabled={blocked} onclick={() => { attachmentUploadReview = undefined; error = ''; }} />
    </div>
  {:else if uploadCatalog || (setup === 'enroll' && catalog?.state === 'available')}
    <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void (uploadCatalog ? previewUpload() : prepare()); }}>
      <h3 tabindex="-1" bind:this={setupHeading}>{t("Choose what to sync")}</h3>
      {#if !uploadCatalog}
        <p class="muted">{t('Sync encrypts the cloud copy. Local files stay readable on this device.')}</p>
      {/if}
      {#if uploadCatalog?.exclusionReviewNeeded}
        <p>{t('An excluded note could not be found. If it moved, search for its new name and keep it on this device before removing the old exclusion.')}</p>
      {/if}
      {#if staleChanges}
        <div class="stale-review">
          <p role="status"><strong>{t('The upload review is out of date.')}</strong> {t('Your choices are still here. Preview the upload again before approving it.')}</p>
          {#if Object.keys(staleChanges).length}
            <h4>{t('What changed')}</h4>
            <ul class="preview" aria-label={t('Changes since the upload review')}>
              {#each Object.entries(staleChanges) as [path, change] (path)}
                <li><strong>{path}</strong> · {changeLabels[change]}</li>
              {/each}
            </ul>
          {/if}
          {#if !uploadCatalog}<p>{t("Enter your passphrase again to create a new recovery key for this setup.")}</p>{/if}
        </div>
      {/if}
      {#if missingChoices}
        <p class="muted">{t('Check the paths marked “not found.” If a note you excluded moved, exclude its new path before removing the old one. Clear missing choices to continue.')}</p>
      {/if}
      <LodeSyncUploadSelection {entries} disabled={blocked} bind:query={uploadSearch} bind:folders bind:excludedNotes
        bind:attachments bind:automaticAttachments bind:followAttachmentChanges />
      <label class="check"><input type="checkbox" bind:checked={exclusive} disabled={blocked} /> {t("This project is not synced through Git, a cloud folder, or another service.")}</label>
      {#if !uploadCatalog}
        <h4>{t('Choose a project passphrase')}</h4>
        <p class="muted">{t('The email code signs you in to your Sync account. The passphrase you choose here unlocks this project. Next, Lode creates a recovery key you can save in case you forget the passphrase.')}</p>
        <label>{t("Sync passphrase")}
          <input type={showSetupPassphrase ? 'text' : 'password'} bind:value={passphrase} minlength="12" maxlength="1024"
            autocomplete="new-password" autocapitalize="off" spellcheck="false" required disabled={blocked} />
        </label>
        <label>{t("Confirm sync passphrase")}
          <input type={showSetupPassphrase ? 'text' : 'password'} bind:value={repeated} minlength="12" maxlength="1024"
            autocomplete="new-password" autocapitalize="off" spellcheck="false" required disabled={blocked} />
        </label>
        <div class="actions">
          <button class="secondary" type="button" disabled={blocked} onclick={() => { showSetupPassphrase = !showSetupPassphrase; }}>
            {showSetupPassphrase ? t('Hide passphrase') : t('Show passphrase')}
          </button>
        </div>
      {/if}
      <div class="actions">
        <button class="primary" type="submit" disabled={blocked || !folders.length || !exclusive || missingChoices}>{uploadCatalog ? t('Preview first upload') : t('Preview upload and create recovery key')}</button>
        {#if uploadCatalog}
          <SettingsBackButton label={t("Back to project sync")} disabled={blocked} onclick={() => { uploadCatalog = undefined; }} />
        {:else}
          <SettingsBackButton label={t("Back to setup options")} disabled={blocked} onclick={() => showSetup('choose')} />
        {/if}
      </div>
    </form>
  {:else if !missingProject && (catalog?.state === 'enrolled' || catalog?.state === 'linked')}
    {#if !catalog.paused && (catalog.state === 'linked' || catalog.uploadApproved)}
      <button class="secondary" disabled={blocked} onclick={listHistoryItems}>{t("Version history")}</button>
    {/if}
    <details bind:this={activityDetails} class="activity-details">
      <summary>{t('Sync activity')}</summary>
      {#if issue && !catalog.paused}<p>{issue}</p>{/if}
      {#if status.kind === 'attention'}
        <button class="secondary" disabled={blocked} onclick={onsync}>{t("Try sync again")}</button>
      {/if}
      {#if activity}
        {#if activity.renamePaths?.length}
          {@render filenameIssues(activity.renamePaths)}
        {/if}
        {#each [{ id: 'local', label: t('Stays on this device'), files: activity.localOnly }, { id: 'downloads', label: t('Downloads waiting to retry'), files: activity.failedDownloads }, { id: 'uploads', label: access || !catalog.uploadApproved || status.kind === 'subscription' ? t('Uploads that could not finish') : t('Uploads waiting to retry'), files: activity.failedUploads }] as group (group.id)}
          {#if group.files?.length}
            <h4>{group.label} ({group.files.length})</h4>
            <ul class="preview">{#each group.files as file}<li><strong>{file.path}</strong> <span>{file.reason}</span></li>{/each}</ul>
          {/if}
        {/each}
        {#each [{ id: 'uploads', label: access || !catalog.uploadApproved || status.kind === 'subscription' ? t('Saved on this device') : t('Waiting to upload'), paths: activity.uploads }, { id: 'downloads', label: t('Waiting to download'), paths: activity.downloads }, { id: 'blocked', label: t('Needs attention'), paths: activity.blocked }] as group (group.id)}
          {#if group.paths.length}
            <h4>{group.label} ({group.paths.length})</h4>
            {#if group.id === 'blocked'}<p>{t("Check that these files are accessible and included in this device’s upload selection.")}</p>{/if}
            <ul class="preview">
              {#each group.paths as path (path)}
                <li>
                  {path}
                  {#if group.paths === activity.uploads && activity.attachmentTransfer?.path === path && activity.attachmentTransfer.progress}
                    <SyncAttachmentProgress progress={activity.attachmentTransfer.progress} />
                  {/if}
                </li>
              {/each}
            </ul>
          {/if}
        {/each}
        {#if activity.noteReviews.length}
          <h4>{t('Saved copies')}</h4>
          <p>{t('Lode saved copies when edits overlapped or the original location was unavailable. Review a copy to see what was kept.')}</p>
          <ul class="preview">
            {#each activity.noteReviews as path (path)}
              <li><button class="secondary" disabled={blocked} onclick={() => reviewNote(path)}>{path}</button></li>
            {/each}
          </ul>
        {:else if !activity.uploads.length && !activity.downloads.length && !activity.blocked.length && !activity.localOnly?.length && !activity.failedUploads?.length && !activity.failedDownloads?.length && !activity.attachmentReviews && !activity.renamePaths?.length && !issue}
          <p class="muted">{t('No files are waiting or need review.')}</p>
        {/if}
      {:else}<p class="muted">{t("Activity will appear after Lode checks this project.")}</p>{/if}
      {#if reviewing}
        <div class="modal-form" aria-label={t('Review saved copy')}>
          <h4 tabindex="-1" bind:this={noteReviewElement}>{t("Review saved copy")}</h4>
          <SyncNoteDiff before={reviewing.other} after={reviewing.saved} beforeLabel={reviewing.otherPath ?? t('Original note')} afterLabel={reviewing.collision ? reviewing.path : t('Saved copy')} />
          {#if reviewing.collision}
            <p>{t("The cloud copy will sync as")} <strong>{reviewing.path}</strong>{t(". Once that rename is confirmed, any local note at")} <strong>{reviewing.otherPath}</strong> {t("can sync under its original name.")}</p>
            {#if reviewing.resolutionBlocked}<p>{reviewing.resolutionBlocked}</p>{/if}
          {/if}
          <div class="actions">
            <button class="primary" disabled={blocked || !!reviewing.resolutionBlocked} onclick={keepReviewedNotes}>{reviewing.collision ? t('Sync at separate paths') : reviewing.other === null ? t('Keep saved copy') : t('Keep both')}</button>
            <SettingsBackButton label={t("Back to saved copies")} disabled={blocked} onclick={() => { reviewing = undefined; }} />
          </div>
        </div>
      {/if}
    </details>
    <details class="activity-details">
      <summary>{t('Project sync settings')}</summary>
      <p class="muted">{catalog.paused ? t('Sync is paused on this device.') : catalog.recoveryCopy ? t('This recovery copy downloads from Sync. Edits stay on this device.') : access || status.kind === 'subscription' ? t('This device can still download cloud files while your project has read-only access.') : catalog.uploadApproved ? t('Changes sync automatically while this project is open.') : t('Downloads are on. Review the upload selection to sync edits from this device.')}</p>
      <p class="muted">{t("Cloud project ID")} <code>{catalog.projectId}</code></p>
    <div class="actions">
      {#if boundProjectId}
        <button class="secondary" disabled={blocked || !canEnroll} onclick={() => editProjectName(boundProjectId!, vault?.name)}>{t("Share project name")}</button>
      {/if}
      {#if !catalog.paused}
        {#if status.kind === 'payment' || status.kind === 'subscription'}
          <button class="secondary" disabled={blocked} onclick={onsync}>{t("Check for downloads")}</button>
        {/if}
        {#if !catalog.recoveryCopy && (catalog.uploadApproved || !canEnroll || status.kind !== 'read-only')}
          <button class="secondary" disabled={blocked} onclick={editUploadSelection}>{t("Review upload selection")}</button>
        {/if}
        {#if catalog.state === 'linked' || catalog.uploadApproved}
          <button class="secondary" disabled={blocked} onclick={listAttachments}>{cloudAttachments ? t('Refresh attachments') : t('List cloud attachments')}</button>
        {/if}
      {/if}
      {#if !catalog.recoveryCopy}
        <button class="secondary" disabled={blocked} onclick={listAttachmentUploads}>{attachmentUploads ? t('Refresh upload queue') : t('Attachment uploads')}</button>
      {/if}
      <button class="secondary" disabled={blocked} onclick={listAttachmentReviews}>{attachmentReviews ? t('Refresh attachment reviews') : t('Review attachment changes')}</button>
    </div>
    {#if !catalog.paused}
      <p class="muted">{t("Pause stops uploads and downloads for this project on this device. Your saved notes and attachments stay here. Cloud access and Sync on other devices continue.")}{#if !catalog.recoveryCopy} {t("Review uploads again when you resume.")}{/if}</p>
      <div class="actions"><button class="secondary" disabled={blocked} onclick={togglePaused}>{t("Pause sync on this device")}</button></div>
    {/if}
    {@render repairActions(catalog.projectId, true, !catalog.recoveryCopy, !catalog.recoveryCopy)}
    </details>
    {#if attachmentReviews}
      <h4 tabindex="-1" bind:this={reviewsElement}>{t("Attachment changes")}</h4>
      {#if attachmentReviews.length}
        <ul class="preview" aria-label={t('Attachment changes to review')}>
          {#each attachmentReviews as review (review.itemId)}
            <li>
              <strong>{review.path}</strong>{#if review.destination} → {review.destination}{/if}
              <p>{reviewReasons[review.reason]}</p>
              <div class="actions">
                <button class="secondary" disabled={blocked} onclick={() => resolveAttachmentReview(review, false)}>{t("Keep files")}</button>
                {#if review.reason === 'externalRemoval' || review.reason === 'outsideUploadScope'}
                  <button class="secondary" disabled={blocked || catalog.paused} onclick={() => resolveAttachmentReview(review, true)}>{t("Delete cloud copy")}</button>
                {/if}
              </div>
            </li>
          {/each}
        </ul>
      {:else}
        <p class="muted">{t('No attachment changes to review.')}</p>
      {/if}
    {/if}
    {#if !catalog.paused && cloudAttachments}
      {#if cloudAttachments.length}
        <ul class="preview" aria-label={t('Cloud attachments in the current selection')}>
          {#each cloudAttachments as attachment (attachment.itemId)}
            <li>
              <button class="secondary" disabled={blocked} onclick={() => downloadAttachment(attachment)} aria-label={t('Download {path}', { path: attachment.path })}>{t("Download")}</button>
              {#if attachment.originalPath && recoveredAttachment === attachment.path && onrename}
                <button class="secondary" disabled={blocked} onclick={() => onrename?.(attachment.path, 'attachment')}>{t("Rename recovered copy")}</button>
              {/if}
              {attachment.path} · {size(attachment.bytes)}
            </li>
          {/each}
        </ul>
      {:else}
        <p class="muted">{t('No cloud attachments yet.')}</p>
      {/if}
    {/if}
    {#if attachmentUploads}
      {#if attachmentUploads.queued}
        {@const queued = attachmentUploads.queued}
        <p class="muted">{t("Queued:")} {queued.path}{t(". Clearing the queue keeps local files and uploads the server already accepted.")}</p>
        {#if queued.progress}<SyncAttachmentProgress progress={queued.progress} />{/if}
        {#if queued.needsReview && !queued.resumeApprovalId && !catalog.paused}
          <p class="muted">{t('Approve an upload selection that includes this attachment to resume it.')}</p>
        {/if}
        <div class="actions">
          {#if queued.resumeApprovalId && catalog.uploadApproved && !catalog.paused}
            <button class="secondary" disabled={blocked} onclick={() => { attachmentUploadReview = queued; }}>{t("Review and resume this upload")}</button>
          {/if}
          <button class="secondary" disabled={blocked} onclick={() => cancelAttachmentUpload(queued.operationId)}>{t("Clear queued upload")}</button>
        </div>
      {:else if attachmentUploads.entries.length}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void queueAttachment(); }}>
          <label>{t("Local attachment")}
            <select bind:value={attachmentPath} required disabled={blocked}>
              <option value="">{t('Choose a file')}</option>
              {#each attachmentUploads.entries as entry (entry.path)}
                <option value={entry.path}>{entry.path} · {size(entry.bytes)}</option>
              {/each}
            </select>
          </label>
          <p class="muted">{t('If one cloud attachment already uses this path, this adds a new version. Local files stay unchanged.')}</p>
          <div class="actions"><button class="secondary" type="submit" disabled={blocked || !attachmentPath}>{t("Queue upload")}</button></div>
        </form>
      {:else}
        <p class="muted">{t('No local attachments approved for upload.')}</p>
      {/if}
    {/if}
    {#if !catalog.paused && historyItems}
      <h4 tabindex="-1" bind:this={historyElement}>{t("Version history")}</h4>
      {#if historyItems.length}
        <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void loadHistory(); }}>
          <label>{t("File history")}
            <select bind:value={historyItemId} onchange={resetHistory} required disabled={blocked}>
              <option value="">{t('Choose a synced file')}</option>
              {#each historyItems as file (file.itemId)}
                <option value={file.itemId}>{file.path}{file.deleted ? ' (deleted)' : ''}</option>
              {/each}
            </select>
          </label>
          <div class="actions"><button type="submit" class="secondary" disabled={blocked || !historyItemId}>{t("Show versions")}</button></div>
        </form>
        {#if historyPage}
          {#if !historyPage.versions.length}<p class="muted">{t("No versions for this selection on this page.")}</p>{/if}
          <ul class="preview" aria-label={t('Saved versions')}>
            {#each historyPage.versions as version (version.revision)}
              {@const current = historyPage.versions[0]?.revision}
              <li>
                <strong>{versionLabel(version)}</strong>{#if version.path && version.path !== historyFile?.path} · {version.path}{/if}
                {#if version.preview}<pre>{version.preview}</pre>{/if}
                {#if historyFile?.kind === 'note' && current && version.revision !== current}
                  <button type="button" class="secondary" disabled={blocked} onclick={() => compareHistory(version.revision, current)}>{t("Compare version")}</button>
                {/if}
                {#if historyFile?.kind === 'attachment' && !version.deleted && version.revision !== historyPage.currentRevision && catalog.uploadApproved && canEnroll}
                   <button type="button" class="secondary" disabled={blocked} onclick={() => { restoreChoice = version.revision; }}>{restoreFileVersion}…</button>
                {/if}
              </li>
            {/each}
          </ul>
          {#if historyPage.before}
            <button class="secondary" disabled={blocked} onclick={() => loadHistory(historyPage?.before ?? null)}>{t("Load older versions")}</button>
          {/if}
          {#if historyFile?.kind === 'note' && historyPage.versions.length > 1}
            <details class="activity-details">
              <summary>{t('Choose two versions to compare')}</summary>
              <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void compareHistory(older, newer); }}>
                <label>{t("First version")} <select bind:value={older} onchange={() => { comparison = undefined; restoreChoice = ''; }} required disabled={blocked}>
                  <option value="">{t('Choose a version')}</option>
                  {#each historyPage.versions as version (version.revision)}<option value={version.revision}>{versionLabel(version)}</option>{/each}
                </select></label>
                <label>{t("Second version")} <select bind:value={newer} onchange={() => { comparison = undefined; restoreChoice = ''; }} required disabled={blocked}>
                  {#each historyPage.versions as version (version.revision)}<option value={version.revision}>{versionLabel(version)}</option>{/each}
                </select></label>
                <button class="secondary" disabled={blocked || !older || !newer || older === newer}>{t("Compare versions")}</button>
              </form>
            </details>
          {/if}
          {#if comparison}
            <div class="modal-form" aria-label={t('Version comparison')}>
              <h4 tabindex="-1" bind:this={comparisonElement}>{t("Version comparison")}</h4>
              {#key comparison}
                <SyncNoteDiff {...comparison} beforeLabel={t('Earlier version')} afterLabel={newer === historyPage.currentRevision ? t('Current cloud version') : t('Later version')} />
              {/key}
              {#if catalog.uploadApproved && canEnroll}
                <div class="actions">
                   {#if comparison.before !== null}<button class="secondary" disabled={blocked} onclick={() => { restoreChoice = older; }}>{restoreFileVersion}…{comparison.after !== null && newer !== historyPage.currentRevision ? ' (earlier)' : ''}</button>{/if}
                   {#if comparison.after !== null && newer !== historyPage.currentRevision}<button class="secondary" disabled={blocked} onclick={() => { restoreChoice = newer; }}>{restoreFileVersion}{t("… (later)")}</button>{/if}
                </div>
              {/if}
            </div>
          {/if}
          {#if restoreChoice && catalog.uploadApproved && canEnroll}
            {@const selected = historyPage.versions.find((version) => version.revision === restoreChoice)}
            {#if selected}
               {#key selected.revision}
                 <section class="modal-form" aria-label={restoreFileVersion}>
                   <p>{historyFile?.kind === 'attachment'
                     ? t('Use the attachment contents and path from {version}.', { version: versionLabel(selected) })
                     : t('Use the note text and path from {version}.', { version: versionLabel(selected) })}</p>
                   <p>{t("This becomes the latest cloud version at")} <strong>{selected.path ?? historyFile?.path}</strong>{t(". The current cloud version stays in history.")}</p>
                   <p class="muted">{t('Restoring the file doesn’t upload your queued local edits.')}</p>
                   <SyncQueuedEdits load={() => queuedEdits(boundProjectId)}>
                     {#snippet children(checking)}
                       <div class="actions">
                         <button class="primary" disabled={blocked || checking} onclick={() => restoreRevision(selected.revision)}>{restoreFileVersion}</button>
                         <SettingsBackButton label={t("Cancel restore")} disabled={blocked} onclick={() => { restoreChoice = ''; }} />
                       </div>
                     {/snippet}
                   </SyncQueuedEdits>
                 </section>
               {/key}
            {/if}
          {/if}
        {/if}
      {:else}
        <p class="muted">{t('No version history for the selected files.')}</p>
      {/if}
    {/if}
  {/if}

  {#if !setup && !draft && !uploadCatalog && !uploadDraft}
    {#if boundProjectId && !missingProject}
      {@render projectBackups(boundProjectId, vault?.name ?? t('Lode project'))}
    {/if}
    <details class="activity-details">
    <summary>{t('Cloud projects')}</summary>
    {#if binding}
      <div class="actions"><button class="secondary" disabled={blocked} onclick={() => showSetup('choose')}>{t("Set up another project")}</button></div>
    {/if}
    {@render cloudPicker()}
    {#if cloud?.length}
      {#if selectedCloud?.unlocked && selectedCloud.projectId !== boundProjectId}
        {@render projectBackups(selectedCloud.projectId, selectedCloud.name ?? t('Lode project'), false)}
      {/if}
      {#if selectedCloud && selectedCloud.projectId !== boundProjectId}
        {@render devicePairing(selectedCloud.projectId, selectedCloud.unlocked)}
      {/if}
      {#if selectedCloud && (selectedCloud.repairable || inspectionFailed) && selectedCloud.projectId !== boundProjectId}
        {#key selectedCloud.projectId}
          {@render repairActions(selectedCloud.projectId, false, !!selectedCloud.repairable, selectedCloud.unlocked)}
        {/key}
      {:else if selectedCloud?.unlocked && selectedCloud.projectId !== boundProjectId}
        <button class="secondary" disabled={blocked || !canEnroll} onclick={() => editProjectName(selectedCloud!.projectId)}>{t("Share project name")}</button>
      {/if}
      {#if selectedCloud}
        <div class="modal-form">
          <p class="muted">{t('Download the current cloud copy before deleting this project.')}</p>
          {#if selectedCloud.unlocked}
            {#key selectedCloud.projectId}
              <LodeSyncCloudExport projectId={selectedCloud.projectId} name={selectedCloud.name ?? t('Lode project')}
                 disabled={blocked} onbusy={(working) => { backupBusy = working; }}
                 queuedEdits={() => queuedEdits(selectedCloud?.projectId ?? null)} />
            {/key}
          {:else}
            <p class="muted">{t('Unlock the project above to download the cloud copy.')}</p>
          {/if}
          <p>{t('Deleting this cloud project ends access immediately on every device. Notes and attachments already saved on each device stay there. Cloud-only files, version history, and backups become unavailable. To sync this folder again, set it up and approve a fresh upload review.')}</p>
          {#if deleteProjectId === selectedCloud.projectId}
            <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void deleteCloudProject(); }}>
              <label>{t("Type")} <code>{deleteProjectId}</code> {t("to confirm deletion")}
                <input bind:value={deletionConfirmation} spellcheck="false" autocomplete="off" required disabled={blocked} />
              </label>
              <div class="actions">
                <button class="secondary" type="submit" disabled={blocked || deletionConfirmation.trim() !== deleteProjectId}>{t("Permanently delete cloud project")}</button>
                <SettingsBackButton label={t("Back to cloud project")} disabled={blocked} onclick={cancelDeletion} />
              </div>
            </form>
          {:else}
            <div class="actions"><button class="secondary" disabled={blocked} onclick={() => { deleteProjectId = selectedProject; }}>{t("Delete cloud project…")}</button></div>
          {/if}
        </div>
      {/if}
    {/if}
    </details>
  {/if}

{#snippet projectBackups(projectId: string, name: string, showExport = true)}
  {#key projectId}
    <LodeSyncProjectBackups {projectId} {name} {showExport} disabled={blocked} onbusy={(working) => { backupBusy = working; }}
      list={() => request<ProjectBackup[]>({ type: 'list_project_backups', projectId })}
      chooseParent={async () => (await DesktopVault.pick(undefined, recoverProjectFromDate))?.root}
      queuedEdits={() => queuedEdits(projectId)}
      recover={(backupId, name, parent) => recoverBackup(projectId, backupId, name, parent)} />
  {/key}
{/snippet}

{#if renameProjectId}
    <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void shareProjectName(renameProjectId); }}>
      <label>{t("Project name on your synced devices")} <input bind:value={sharedName} maxlength="80" required disabled={blocked} /></label>
      <div class="actions">
        <button class="primary" type="submit" disabled={blocked || !sharedName.trim()}>{t("Save project name")}</button>
        <SettingsBackButton label={t("Cancel rename")} disabled={blocked} onclick={() => { renameProjectId = ''; }} />
      </div>
    </form>
  {/if}
  {#if error}<p role="alert" class="modal-error">{error}</p>{/if}
  {#if notice}<p role="status" class="muted">{notice}</p>{/if}
</section>

<style>
  .project-sync, .project-sync .modal-form { padding: 0; }
  h3, h4 { margin: 0; }
  .actions { display: flex; flex-wrap: wrap; gap: 0.5rem; }
  .setup-options { display: grid; gap: 0.5rem; }
  .setup-options > div {
    display: grid;
    gap: 0.35rem;
    padding: 0.75rem;
    border: 1px solid var(--line);
    border-radius: var(--lode-control-radius);
  }
  .setup-options button { text-align: start; white-space: normal; }
  .setup-folder { overflow-wrap: anywhere; }
  .setup-folder strong { display: block; }
  .project-sync .link-preview {
    padding: 0.85rem;
    border: 1px solid var(--line);
    border-radius: var(--lode-control-radius);
    background: var(--field);
  }
  .link-preview dl { display: flex; flex-wrap: wrap; gap: 0.5rem 1.5rem; margin: 0; }
  .link-preview dl > div { display: flex; flex-direction: column-reverse; gap: 0.2rem; }
  .link-preview dd { margin: 0; font-size: 1.35rem; font-weight: 650; font-variant-numeric: tabular-nums; }
  .preview { max-height: 11rem; overflow: auto; overflow-wrap: anywhere; margin: 0; }
  .preview pre { white-space: pre-wrap; overflow-wrap: anywhere; }
  .preview li { margin-block: 0.3rem; }
  .preview button { text-align: start; white-space: normal; }
  .activity-details { min-width: 0; overflow-wrap: anywhere; }
  .activity-details summary { cursor: pointer; padding-block: 0.3rem; }
  .activity-details[open] > :not(summary) { margin-block: 0.5rem; }
  .check { display: flex; align-items: baseline; gap: 0.5rem; }
  .check input { width: auto; min-width: 0; }
  .stale-review { padding-inline-start: 0.75rem; border-inline-start: 2px solid var(--line); }
  .stale-review p { margin: 0 0 0.35rem; }
  .recovery-setup p { margin: 0; }
</style>
