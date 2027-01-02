import { invoke, isTauri } from '@tauri-apps/api/core';
import type { CommandContext, CommunityNoteOperations, NoteInfo, NoteOperations, PluginAttachmentOperations, PluginEvent, PluginFileChange, PluginFrontmatter, PluginPermission, PluginSearchOptions, PluginSearchPage } from '@lode/plugin-sdk';
import { SvelteMap } from 'svelte/reactivity';
import { Text } from '@codemirror/state';
import { markdownSnapshot, markdownText } from './editor-text';
import { t } from './i18n.svelte';
import { uiErrorMessage as message } from './ui-error-message';
import { backupDue, backupTier, charactersChanged, loadBackupSettings, saveBackupSettings, snapshotCutoff } from './backup-settings';
import type { BackupSettings } from './backup-settings';
import { attachmentBlock, attachmentFolder, attachmentName } from './attachments';
import type { AttachmentInput, AttachmentLocation } from './attachments';
import { timestampedName } from './journal';
import type { MergePlacement, MergePreview, NoteComposition, NoteRange } from './note-composition';
import { writeNoteComposition } from './note-composition-write';
import { analyzeNote, noteAttachmentReferences, noteMetadata, replaceEmbeddedBlock } from './markdown';
import { taskMarkerChange } from './markdown-tasks';
import { backgroundNoteLength, NoteAnalysisClient } from './note-analysis-client';
import { restoreSyncedNoteLineEndings, syncedNoteTooLarge, type SyncedNoteChange } from './mobile-sync';
import { MobileSyncVault } from './mobile-sync-vault';
import { frontmatter, frontmatterMetadata, migrateNoteProperties, noteProperties, readStructuredFrontmatter, removeNoteProperty, setNoteProperty, updateStructuredFrontmatter } from './frontmatter';
import type { PropertyChangeRequest, PropertyValue } from './frontmatter';
import type { MarkdownFormatOptions, MarkdownLineChange } from './markdown-quality';
import type { LinkOccurrence, NoteOccurrence, OccurrenceScan, OutgoingOccurrence } from './note-links';
import { NoteLinkIndex } from './note-link-index';
import { tagKey, tagName } from './note-tags';
import type { TagBranch } from './note-tags';
import type { TagMove } from './tag-browser';
import { collectTagSchemas } from './tag-schemas';
import { canvasByteLimit } from './json-canvas';
  import { externalUrl, fileName, isBase, isCanvas, isMarkdown, linkFragment, LinkResolver, newBasePath, newNotePath, noteTitle, numberedNotePath, parentPath, pathInFolder, portableFolder, portableProjectPath, projectLinkTarget, safeRelative } from './paths';
import type { VaultLink } from './paths';
import { resolveLinkedProjectNote } from './project-links';
import { FileRecovery } from './recovery';
import type { DraftContent, RecoveryItem, RecoveryVersion } from './recovery';
import { firstSampleNote, loadSampleNotes, loadSampleProject, saveSampleNote, saveSampleProject } from './sample';
import { DesktopVault, imageType, NoteUnavailable, OutsideEdit, trashFolder } from './vault';
import type { VaultEntry } from './vault';
import { folderNoteFilePath, missingFolderNotePaths, planRelocation, projectArchiveFolder, RelocationError } from './vault-organization';
import type { VaultMove } from './vault-organization';
import { missingWikiNote, wikiSuggestions } from './wiki-completion';
import { linkSettingsKey, loadLinkSettings } from './link-settings';
import { addNewNoteFrontmatter, loadNewNoteFrontmatter, newNoteFrontmatterKey } from './new-note-frontmatter';
import type { NewNoteFrontmatter } from './new-note-frontmatter';
import type { LinkSettings } from './link-settings';
import { attachmentSearchKey, extractSearchAttachment, searchableAttachment } from './search-attachments';
import type { AttachmentSearchProvider } from './search-attachments';
import { SearchAttachmentCache } from './search-attachment-cache';
import type { CachedAttachment } from './search-attachment-cache';
import { emptyMarkdownSyntax, withMarkdownSyntax } from './plugin-markdown';
import type { MarkdownSyntaxRule } from './plugin-markdown';
import { noteRevision } from './vault-search';
import type { SearchDocument } from './vault-search';
import { VaultSearchClient } from './search-client';
import { projectPathFilter, replaceProjectText, textMatchContext, textMatches } from './find-replace';
import type { FindOptions, ProjectFindScope } from './find-replace';
import { applyPluginProperties, pluginBatchEdits, pluginLinkDestination, pluginMetadataPositions, pluginNoteMetadata, pluginSearchOptions } from './plugin-vault';
import { quoteSearchTerm } from './search-query';
import type { PdfOcrOptions } from './ocr-settings';
import { relocationPaths, sameVaultChange, VaultChangeError, writeVaultChange } from './vault-change';
import type { RecordedVaultChange, VaultArchive, VaultChange, VaultTextChange } from './vault-change';
import type { ProjectText, RepairTarget } from './vault-change-links';

export const quickCapturePath = 'Quick Capture.md';

function appendCapture(text: string, entry: string) {
  const separator = !text || text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n';
  return text + separator + entry;
}

type NoteAnalysis = ReturnType<typeof analyzeNote>;

interface IndexedNote extends Omit<NoteAnalysis, 'outline'> {
  text: string;
  source: string;
  outline?: NoteAnalysis['outline'];
  version?: string;
}

type IndexedCanvas = Pick<IndexedNote, 'source' | 'tags' | 'aliases' | 'links' | 'version'>;
type FileMetadata = Awaited<ReturnType<DesktopVault['noteStamp']>>;

interface IndexedTag { name: string; paths: string[] }
export type NoteAudit = 'orphans' | 'no-outgoing' | 'duplicate-titles';

export interface LocalGraphSnapshot {
  neighbors: { path: string; direction: 'incoming' | 'outgoing' | 'both' }[];
  truncated: boolean;
  skipped: number;
}

interface LinkUpdate {
  path: string;
  previous: string;
  markdown: string;
}

export interface MarkdownFormatPreview {
  vault: DesktopVault;
  updates: (LinkUpdate & { lines: MarkdownLineChange[] })[];
}

export interface PropertyChange extends VaultChange {
  steps: readonly PropertyChangeRequest[];
  vault: DesktopVault;
  conflicts: { path: string; step: number }[];
  invalid: string[];
}

export type MaintenanceRequest = { kind: 'repair'; source: RepairTarget; destination: string; fragment: string }
  | { kind: 'consolidate'; keep: string; copies: string[] };

export interface MaintenanceChange extends VaultChange {
  vault: DesktopVault;
  request: MaintenanceRequest;
}

export interface SearchHit extends NoteInfo {
  detail: string;
}

interface PluginScope {
  active: () => boolean;
  signal: AbortSignal;
  trusted?: boolean;
}

export function editorText(raw: string) {
  return raw.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
}

export function diskText(text: string, original: string) {
  const bom = original.startsWith('\ufeff') ? '\ufeff' : '';
  if (original.includes('\r\n')) return bom + text.replaceAll('\n', '\r\n');
  if (!original.includes('\n') && original.includes('\r')) return bom + text.replaceAll('\n', '\r');
  return bom + text;
}

export class NoteDocument {
  active = $state('');
  draftDocument = $state.raw(Text.empty);
  readonly draft = $derived(markdownSnapshot(this.draftDocument));
  private displayedDraft = $state.raw(Text.empty);
  readonly draftSnapshot = $derived(markdownSnapshot(this.displayedDraft));
  get hasPendingSnapshot() { return this.displayedDraft !== this.draftDocument; }
  saving = $state(false);
  dirty = $state(false);
  readonly exceedsSyncLimit = $derived(this.dirty && !!this.vault?.synced && syncedNoteTooLarge(this.syncedText(this.draftSnapshot)));
  lastSavedAt = $state<number>();
  documentRevision = $state(0);
  saveError = $state('');
  recoveryError = $state('');
  fileUnavailable = $state(false);
  // Null means the original path is missing. Undefined means there is no conflict.
  outsideVersion = $state<string | null>();
  recoveredDraft = $state(false);
  private completedDraftAnalysis = $state.raw<{ source: string; syntax: readonly MarkdownSyntaxRule[]; analysis: NoteAnalysis }>();
  private smallDraftAnalysis?: { source: string; syntax: readonly MarkdownSyntaxRule[]; analysis: NoteAnalysis };
  // The draft text is the content revision. documentRevision only tracks editor resets.
  private analyzeDraft(source: string) {
    const indexed = this.workspace.indexedAnalysis(this.active, source);
    if (indexed) return indexed;
    if (source.length < backgroundNoteLength) return this.analyzeSmallDraft(source);
    const completed = this.completedDraftAnalysis;
    if (completed?.source === source && completed.syntax === this.workspace.pluginMarkdownSyntax) return completed.analysis;
  }
  readonly analysis = $derived(this.analyzeDraft(this.draft));
  readonly draftSnapshotAnalysis = $derived(this.analyzeDraft(this.draftSnapshot));
  readonly outline = $derived(this.draftSnapshotAnalysis?.outline);
  readonly outlineUpdating = $derived.by(() => this.outline === undefined && (this.dirty || this.workspace.indexing));
  private analysisTimer?: ReturnType<typeof setTimeout>;
  private draftAnalysis?: { source: string; syntax: readonly MarkdownSyntaxRule[]; result: Promise<NoteAnalysis>; running: boolean };
  private raw = $state('');
  private savedDocument = $state.raw(Text.empty);
  get saved() { return markdownSnapshot(this.savedDocument); }
  private timer?: ReturnType<typeof setTimeout>;
  private snapshotTimer?: ReturnType<typeof setTimeout>;
  private pendingSave?: Promise<void>;
  private pendingCheck?: Promise<void>;
  private diskStamp?: string;
  private backedOutside?: string;
  private checkpointTimer?: ReturnType<typeof setTimeout>;
  private checkpointed = false;
  private backupChanges = 0;
  private disposed = false;

  constructor(private readonly workspace: Workspace, path: string, raw: string, lastSavedAt?: number) {
    this.setActive(path, raw);
    this.lastSavedAt = lastSavedAt;
  }

  private get vault() { return this.workspace.vault; }

  private syncedText(text: string) {
    const bom = this.raw.startsWith('\ufeff') ? '\ufeff' : '';
    return bom + restoreSyncedNoteLineEndings(this.raw.slice(bom.length), text);
  }

  matchesDisk(raw: string) { return this.raw === raw; }

  applyFileChange(path: string, raw: string, { preserveEditor = false, savedAt = Date.now() } = {}) {
    if (raw !== this.raw) this.lastSavedAt = savedAt;
    this.setActive(path, raw);
    if (!preserveEditor) this.documentRevision++;
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.timer);
    clearTimeout(this.snapshotTimer);
    clearTimeout(this.analysisTimer);
    clearTimeout(this.checkpointTimer);
  }

  private setActive(path: string, raw: string) {
    this.active = path;
    this.raw = raw;
    this.draftDocument = this.savedDocument = markdownText(editorText(raw));
    this.publishDraftSnapshot();
    this.completedDraftAnalysis = this.draftAnalysis = undefined;
    clearTimeout(this.analysisTimer);
    this.dirty = false;
    this.saveError = '';
    this.recoveryError = '';
    this.fileUnavailable = false;
    this.outsideVersion = undefined;
    this.recoveredDraft = false;
    this.diskStamp = undefined;
    this.backedOutside = undefined;
    this.checkpointed = false;
    this.backupChanges = 0;
    clearTimeout(this.checkpointTimer);
    this.checkpointTimer = undefined;
    clearTimeout(this.timer);
  }

  replaceFromDisk(raw: string, lastSavedAt = this.lastSavedAt) {
    const changed = this.draft !== editorText(raw);
    this.setActive(this.active, raw);
    this.lastSavedAt = lastSavedAt;
    this.workspace.indexNote(this.active, raw);
    if (changed) this.documentRevision++;
  }

  private backupDraft(vault: DesktopVault, path: string, versions: RecoveryVersion[] = []) {
    this.checkpointed = true;
    return this.workspace.saveRecovery(vault, path, versions, {
      base: this.raw, text: this.draft, time: Date.now(),
    });
  }

  private scheduleCheckpoint() {
    if (this.disposed || !this.vault || this.vault.synced || !this.dirty || this.checkpointTimer !== undefined) return;
    this.checkpointTimer = setTimeout(async () => {
      this.checkpointTimer = undefined;
      const vault = this.vault;
      const path = this.active;
      if (!vault || !path || this.draft === this.saved) return;
      try {
        const outside = this.outsideVersion;
        if (typeof outside === 'string' && outside !== this.backedOutside) {
          await this.backupDraft(vault, path, [{ kind: 'outside', text: outside }]);
          if (this.vault === vault && this.active === path && this.outsideVersion === outside) {
            this.backedOutside = outside;
            this.recoveryError = '';
          }
        } else {
          await this.backupDraft(vault, path);
          if (this.vault === vault && this.active === path && this.outsideVersion === null) this.recoveryError = '';
        }
      } catch (error) {
        if (this.vault === vault && this.active === path) {
          this.recoveryError = t('Could not save a recovery copy. {reason}', { reason: message(error) });
          this.scheduleCheckpoint();
        }
      }
    }, 10000);
  }

  async restoreDraft(vault: DesktopVault) {
    if (vault.synced) return;
    const path = this.active;
    const raw = this.raw;
    try {
      const drafts = await this.workspace.recovery.drafts(vault.root, path);
      this.recoveryError = '';
      const session = this.workspace.editorSession;
      // Another session may still be editing; offer its draft in File Recovery.
      this.recoveredDraft = drafts.some((draft) => draft.session !== session && draft.text !== this.draft);
      const savedDraft = drafts.find((draft) => draft.session === session);
      if (!savedDraft) return;
      if (savedDraft.text === this.draft) {
        await this.workspace.saveRecovery(vault, path, [], null);
      } else if (savedDraft.base !== raw && this.draft !== editorText(savedDraft.base)) {
        this.raw = savedDraft.base;
        this.savedDocument = markdownText(editorText(savedDraft.base));
        this.draftDocument = markdownText(savedDraft.text);
        this.publishDraftSnapshot();
        this.dirty = true;
        this.scheduleDraftAnalysis();
        await this.receiveOutsideEdit(vault, path, raw);
      } else {
        await this.workspace.saveRecovery(vault, path, [{ kind: 'edits', text: savedDraft.text }], null);
        this.recoveredDraft = true;
      }
    } catch (error) { this.recoveryError = t("Could not read File Recovery. {reason}", { reason: message(error) }); }
  }

  async receiveOutsideEdit(vault: DesktopVault, path: string, incoming: string | null) {
    if (this.disposed || this.vault !== vault || this.active !== path) return;
    const wasUnavailable = this.fileUnavailable;
    this.fileUnavailable = false;
    if (incoming === this.raw || (!vault.synced && incoming !== null && editorText(incoming) === this.saved)) {
      if (incoming !== this.raw) {
        this.raw = incoming;
        this.diskStamp = undefined;
      }
      const hadConflict = this.outsideVersion !== undefined;
      if (hadConflict) {
        this.outsideVersion = undefined;
        this.backedOutside = undefined;
      }
      if ((wasUnavailable || hadConflict) && !this.saving) this.scheduleAutosave();
      return;
    }
    if (incoming === null) {
      if (!this.dirty || this.outsideVersion === null) return;
      this.diskStamp = undefined;
    } else {
      if (this.outsideVersion !== incoming) this.workspace.reportPluginOutsideEdit(vault, path, this.raw, incoming);
      const sameText = () => editorText(incoming) === this.draft;
      if (!this.dirty || sameText()) {
        await this.workspace.saveRecovery(vault, path, [{ kind: 'previous', text: this.raw }]);
        if (!this.dirty || sameText()) {
          const changes = charactersChanged(editorText(this.raw), editorText(incoming));
          const checkpointed = this.checkpointed;
          this.replaceFromDisk(incoming);
          if (checkpointed) await this.workspace.saveRecovery(vault, path, [], null);
          await this.workspace.trackBackupEdit(this, vault, path, incoming, changes);
          return;
        }
      }
      if (this.outsideVersion === incoming && this.backedOutside === incoming) return;
    }
    this.outsideVersion = incoming;
    this.saveError = '';
    clearTimeout(this.timer);
    clearTimeout(this.checkpointTimer);
    this.checkpointTimer = undefined;
    try {
      await this.backupDraft(vault, path, incoming === null ? [] : [{ kind: 'outside', text: incoming }]);
      this.backedOutside = incoming ?? undefined;
      this.recoveryError = '';
    } catch (error) {
      this.scheduleCheckpoint();
      throw error;
    }
  }

  private async markUnavailable(vault: DesktopVault, path: string) {
    if (this.disposed || this.vault !== vault || this.active !== path) return;
    this.fileUnavailable = true;
    this.diskStamp = undefined;
    clearTimeout(this.timer);
    if (!this.dirty || this.checkpointed) return;
    try { await this.backupDraft(vault, path); }
    catch (error) {
      this.recoveryError = t('Could not save a recovery copy. {reason}', { reason: message(error) });
      this.scheduleCheckpoint();
    }
  }

  async checkOutsideEdit(force = false) {
    const vault = this.vault;
    const path = this.active;
    if (this.disposed || !vault || !path || this.workspace.busy || this.saving || (vault.synced && this.dirty)) return;
    if (this.pendingCheck) return this.pendingCheck;
    this.pendingCheck = (async () => {
      try {
        const stamp = await vault.noteStamp(path).catch(() => undefined);
        if (!force && !this.fileUnavailable && stamp && this.diskStamp === stamp.key && this.outsideVersion !== null && (this.outsideVersion === undefined || this.dirty)) return;
        const incoming = await vault.readOutsideVersion(path).catch(async (error) => {
          if (error instanceof NoteUnavailable) await this.markUnavailable(vault, path);
          return undefined;
        });
        if (incoming === undefined || this.disposed || this.vault !== vault || this.active !== path) return;
        await this.receiveOutsideEdit(vault, path, incoming);
        this.diskStamp = stamp?.key;
        if (stamp) this.lastSavedAt = stamp.modifiedAt;
      } catch (error) {
        this.recoveryError = t('Could not save a recovery copy. {reason}', { reason: message(error) });
      } finally {
        this.pendingCheck = undefined;
      }
    })();
    return this.pendingCheck;
  }

  change(value: string, changes = charactersChanged(this.draft, value)) {
    this.changeDraft(markdownText(value), changes, false);
  }

  changeFromEditor(doc: Text, changes: number) {
    this.changeDraft(doc, changes, true);
  }

  private publishDraftSnapshot() {
    clearTimeout(this.snapshotTimer);
    this.snapshotTimer = undefined;
    this.displayedDraft = this.draftDocument;
  }

  private changeDraft(doc: Text, changes: number, fromEditor: boolean) {
    if (this.disposed) return;
    this.backupChanges += changes;
    this.draftDocument = doc;
    this.dirty = !doc.eq(this.savedDocument);
    // Keep edits available immediately for save, recovery and commands. Coalesce updates to displays that need a string.
    if (!fromEditor || !this.dirty) this.publishDraftSnapshot();
    else this.snapshotTimer ??= setTimeout(() => this.publishDraftSnapshot(), 200);
    this.scheduleDraftAnalysis();
    if (!this.dirty && !this.saving) this.backupChanges = 0;
    if (!this.vault && !this.dirty) this.saveError = '';
    this.scheduleAutosave();
    this.scheduleCheckpoint();
  }

  private scheduleAutosave() {
    clearTimeout(this.timer);
    if (!this.disposed && this.dirty && !this.saveError && !this.fileUnavailable && this.outsideVersion === undefined) {
      this.timer = setTimeout(() => void this.flush(), 550);
    }
  }

  scheduleDraftAnalysis() {
    clearTimeout(this.analysisTimer);
    const doc = this.draftDocument;
    const syntax = this.workspace.pluginMarkdownSyntax;
    if (this.disposed || !this.dirty || doc.length < backgroundNoteLength || this.draftAnalysis?.running) return;
    this.analysisTimer = setTimeout(async () => {
      if (!this.dirty || this.draftDocument !== doc) return;
      const source = markdownSnapshot(doc);
      if (this.completedDraftAnalysis?.source === source && this.completedDraftAnalysis.syntax === syntax) return;
      const job = { source, syntax, result: this.workspace.noteAnalysis.analyze(source, syntax), running: true };
      this.draftAnalysis = job;
      try {
        const analysis = await job.result;
        if (!this.disposed && this.draftAnalysis === job && this.draftDocument === doc && this.workspace.pluginMarkdownSyntax === syntax) {
          this.completedDraftAnalysis = { source, syntax, analysis };
        }
      } catch {
        if (this.draftAnalysis === job) this.draftAnalysis = undefined;
      } finally {
        job.running = false;
        if ((!this.draftAnalysis || this.draftAnalysis === job) && (this.draftDocument !== doc || this.workspace.pluginMarkdownSyntax !== syntax)) {
          this.scheduleDraftAnalysis();
        }
      }
    }, 150);
  }

  private analysisForSave(source: string) {
    if (source.length < backgroundNoteLength) return source === this.draft ? this.analyzeSmallDraft(source) : undefined;
    const syntax = this.workspace.pluginMarkdownSyntax;
    const completed = this.completedDraftAnalysis;
    if (completed?.source === source && completed.syntax === syntax) return completed.analysis;
    const pending = this.draftAnalysis;
    if (pending?.source === source && pending.syntax === syntax) return pending.result;
  }

  private analyzeSmallDraft(source: string) {
    const syntax = this.workspace.pluginMarkdownSyntax;
    if (this.smallDraftAnalysis?.source !== source || this.smallDraftAnalysis.syntax !== syntax) {
      this.smallDraftAnalysis = { source, syntax, analysis: withMarkdownSyntax(syntax, () => analyzeNote(source)) };
    }
    return this.smallDraftAnalysis.analysis;
  }

  async flush() {
    clearTimeout(this.timer);
    if (this.pendingCheck) await this.pendingCheck;
    if (!this.active) return true;
    this.publishDraftSnapshot();
    if (!this.vault) {
      if (this.draft === this.saved) return true;
      try {
        const current = loadSampleNotes().get(this.active);
        if (current !== undefined && editorText(current) !== this.saved && editorText(current) !== this.draft) {
          throw new Error(t('This sample note changed in another window. Copy your draft before reloading.'));
        }
        const modifiedAt = saveSampleNote(this.active, this.draft);
        this.workspace.sampleSaved(this.active, this.draft, modifiedAt, this.analysisForSave(this.draft));
        this.savedDocument = this.draftDocument;
        this.dirty = false;
        this.saveError = '';
        this.lastSavedAt = modifiedAt;
      } catch (error) {
        this.saveError = t("Could not save the sample note. {reason}", { reason: message(error) });
      }
      return !this.dirty;
    }
    if (this.outsideVersion !== undefined) return false;
    if (!this.pendingSave && this.draft !== this.saved) {
      if (this.exceedsSyncLimit) return false;
      const vault = this.vault;
      const path = this.active;
      this.saving = true;
      this.saveError = '';
      this.pendingSave = (async () => {
        try {
          let retrySave = true;
          while (this.draft !== this.saved) {
            const doc = this.draftDocument;
            const value = markdownSnapshot(doc);
            const changes = this.backupChanges || charactersChanged(this.saved, value);
            const previous = this.raw;
            const raw = vault.synced ? this.syncedText(value) : diskText(value, previous);
            if (vault.synced && syncedNoteTooLarge(raw)) return;
            try {
              await vault.save(path, previous, raw);
            } catch (error) {
              if (vault.synced || !(error instanceof OutsideEdit || error instanceof NoteUnavailable)) throw error;
              const incoming = error instanceof OutsideEdit ? error.text : await vault.readOutsideVersion(path).catch(() => undefined);
              if (this.disposed || this.vault !== vault || this.active !== path) return;
              if (incoming === undefined) {
                await this.markUnavailable(vault, path);
                return;
              }
              await this.receiveOutsideEdit(vault, path, incoming).catch((failure) => {
                this.recoveryError = t('Could not save a recovery copy. {reason}', { reason: message(failure) });
              });
              if (this.outsideVersion !== undefined || this.draft === this.saved) return;
              if (!retrySave) {
                if (error instanceof NoteUnavailable) throw error;
                return;
              }
              retrySave = false;
              continue;
            }
            retrySave = true;
            this.fileUnavailable = false;
            this.lastSavedAt = Date.now();
            this.backupChanges = Math.max(0, this.backupChanges - changes);
            this.raw = raw;
            this.savedDocument = doc;
            this.workspace.indexNote(path, value, this.analysisForSave(value));
            this.workspace.gitNoteSaves.forEach((listener) => listener(vault, path, raw));
            this.workspace.reportPluginNoteChange(vault, path, previous, raw);
            await this.workspace.trackBackupEdit(this, vault, path, raw, changes);
          }
          if (this.checkpointed) {
            this.checkpointed = false;
            await this.workspace.saveRecovery(vault, path, [], null).catch((error) => {
              this.recoveryError = t("Could not clear the saved draft checkpoint. {reason}", { reason: message(error) });
            });
          }
        } catch (error) {
          if (error instanceof OutsideEdit) {
            await this.receiveOutsideEdit(vault, path, error.text).catch((failure) => {
              this.recoveryError = t('Could not save a recovery copy. {reason}', { reason: message(failure) });
            });
          } else this.saveError = message(error);
        } finally {
          this.dirty = this.draft !== this.saved;
          this.saving = false;
          this.pendingSave = undefined;
          if (!this.exceedsSyncLimit) this.scheduleAutosave();
        }
      })();
    }
    await this.pendingSave;
    return !this.dirty;
  }

  async prepareToLeave() {
    if (await this.flush()) return true;
    const vault = this.vault;
    const path = this.active;
    if (!vault || vault.synced) return false;
    try {
      while (this.vault === vault && this.active === path && (this.outsideVersion !== undefined || this.fileUnavailable)) {
        const draft = this.draft;
        const outside: string | null | undefined = this.outsideVersion;
        await this.backupDraft(vault, path, typeof outside === 'string' ? [{ kind: 'outside', text: outside }] : []);
        if (draft === this.draft && outside === this.outsideVersion) {
          this.backedOutside = outside ?? undefined;
          this.recoveryError = '';
          return true;
        }
      }
      return !this.dirty;
    } catch (error) {
      this.recoveryError = t('Could not save a recovery copy. {reason}', { reason: message(error) });
      return false;
    }
  }

  async resolveOutsideEdit(use: 'mine' | 'outside') {
    const vault = this.vault;
    const path = this.active;
    if (!vault || !path || typeof this.outsideVersion !== 'string' || this.workspace.busy) return false;
    this.workspace.busy = this.workspace.managingFiles = true;
    try {
      await this.pendingCheck;
      await this.pendingSave;
      if (typeof this.outsideVersion !== 'string') return false;
      const incoming = await vault.readOutsideVersion(path);
      if (this.outsideVersion !== incoming) {
        await this.receiveOutsideEdit(vault, path, incoming);
        return false;
      }

      if (use === 'mine') {
        await this.backupDraft(vault, path, [{ kind: 'outside', text: incoming }]);
        const next = diskText(this.draft, incoming);
        await vault.save(path, incoming, next);
        const changes = this.backupChanges || charactersChanged(this.saved, this.draft);
        this.replaceFromDisk(next, Date.now());
        this.workspace.reportPluginNoteChange(vault, path, incoming, next);
        await this.workspace.saveRecovery(vault, path, [], null);
        await this.workspace.trackBackupEdit(this, vault, path, next, changes);
      } else {
        await this.workspace.saveRecovery(vault, path, [{ kind: 'outside', text: incoming }, { kind: 'edits', text: this.draft }]);
        const latest = await vault.readOutsideVersion(path);
        if (latest !== incoming) {
          await this.receiveOutsideEdit(vault, path, latest);
          return false;
        }
        const changes = charactersChanged(this.saved, editorText(incoming));
        this.replaceFromDisk(incoming);
        await this.workspace.saveRecovery(vault, path, [], null);
        await this.workspace.trackBackupEdit(this, vault, path, incoming, changes);
      }
      return true;
    } catch (error) {
      if (error instanceof OutsideEdit) {
        await this.receiveOutsideEdit(vault, path, error.text).catch((failure) => { this.recoveryError = message(failure); });
      } else if (error instanceof NoteUnavailable) {
        await this.markUnavailable(vault, path);
      } else this.recoveryError = message(error);
      return false;
    } finally {
      this.workspace.busy = this.workspace.managingFiles = false;
    }
  }

  async clearMissingDraft(vault: DesktopVault, path: string) {
    clearTimeout(this.checkpointTimer);
    this.checkpointTimer = undefined;
    try { await this.workspace.saveRecovery(vault, path, [], null); }
    catch (error) {
      this.scheduleCheckpoint();
      throw error;
    }
  }

  async reloadDraft() {
    if (this.disposed || !this.active || this.workspace.busy) return false;
    this.workspace.busy = this.workspace.managingFiles = true;
    this.workspace.error = '';
    try {
      clearTimeout(this.timer);
      await this.pendingCheck;
      await this.pendingSave;
      const vault = this.vault;
      if (!vault) {
        const note = loadSampleProject().find((entry) => entry.path === this.active);
        if (note?.kind !== 'note') throw new Error(t('This sample note is unavailable.'));
        this.workspace.sampleSaved(this.active, note.markdown, note.modifiedAt);
        this.replaceFromDisk(note.markdown, note.modifiedAt);
        return true;
      }
      const raw = await vault.readNote(this.active);
      const versions: RecoveryVersion[] = [];
      if (this.dirty) versions.push({ kind: 'edits', text: this.draft });
      if (raw !== this.raw) versions.push({ kind: 'previous', text: this.raw });
      clearTimeout(this.checkpointTimer);
      this.checkpointTimer = undefined;
      if (versions.length || this.checkpointed) await this.workspace.saveRecovery(vault, this.active, versions, null);
      this.replaceFromDisk(raw);
      return true;
    } catch (error) {
      this.workspace.error = message(error);
      this.scheduleCheckpoint();
      return false;
    } finally {
      this.workspace.busy = this.workspace.managingFiles = false;
    }
  }
}

export class Workspace {
  onPluginEvent?: (vault: DesktopVault, event: PluginEvent) => void;
  onPluginFileChange?: (vault: DesktopVault, event: Omit<PluginFileChange, 'origin'>) => void;
  onPluginProjectClose?: (vault: DesktopVault) => Promise<void>;
  observesPluginEvent?: (type: PluginEvent['type']) => boolean;
  private pluginDiskStamps = new Map<string, string>();
  private pluginDiskOffset = 0;
  private checkingPluginDisk = false;
  private pluginSearch = new VaultSearchClient();
  private samples = isTauri() ? [] : loadSampleProject();
  get sampleStartPath() { return this.samples.find(({ id }) => id === firstSampleNote)?.path; }
  vault = $state.raw<DesktopVault | null>(null);
  private listedEntries = $state.raw<VaultEntry[]>(this.sampleTreeEntries());
  get entries() { return this.listedEntries; }
  set entries(entries: VaultEntry[]) {
    const ignored = this.vault?.projectIgnore;
    this.listedEntries = ignored ? entries.filter(({ path, kind }) => !ignored(path, kind)) : entries;
  }
  busy = $state(false);
  managingFiles = $state(false);
  error = $state('');
  private scanningIndex = $state(false);
  private pendingNoteAnalysis = $state(0);
  readonly indexing = $derived(this.scanningIndex || this.pendingNoteAnalysis > 0);
  indexMisses = $state(0);
  private canvasIndexMisses = $state(0);
  private attachmentIndexMisses = $state(0);
  searchAttachmentsPending = $state(false);
  searchAttachmentsNeedOcr = $state(0);
  readonly searchIndexMisses = $derived(this.indexMisses + this.canvasIndexMisses + this.attachmentIndexMisses);
  recoveryError = $state('');
  backupSettings = $state.raw(loadBackupSettings());

  readonly notes = $derived(this.entries.filter(({ kind }) => kind === 'note'));
  pluginMarkdownSyntax = $state.raw<readonly MarkdownSyntaxRule[]>(emptyMarkdownSyntax);
  setPluginMarkdownSyntax(rules: readonly MarkdownSyntaxRule[]) {
    if (JSON.stringify(this.pluginMarkdownSyntax) === JSON.stringify(rules)) return;
    this.pluginMarkdownSyntax = rules;
    this.clearNoteIndex();
    this.canvasIndex.clear();
    if (this.vault) this.startIndex(this.vault, this.indexMisses);
    else this.indexSamples();
    for (const document of this.documents.values()) document.scheduleDraftAnalysis();
  }

  private searchRevisions = new Map<string, { readonly source: string }>();
  private searchSnapshotRevisions = new Map<string, { readonly source: string }>();
  readonly searchCorpus = $derived.by(() => [...this.searchDocuments()]);
  readonly searchCorpusSnapshot = $derived.by(() => [...this.searchDocuments(true)]);
  readonly baseRevisions = new SvelteMap<string, number>();
  readonly attachmentRevisions = new SvelteMap<string, number>();
  blockEmbedRevision = $state(0);

  readonly gitNoteSaves = new Set<(vault: DesktopVault, path: string, raw: string) => void>();
  readonly documents = new SvelteMap<string, NoteDocument>(
    this.sampleStartPath ? [[this.sampleStartPath, new NoteDocument(this, this.sampleStartPath, this.sampleText(this.sampleStartPath) ?? '')]] : [],
  );

  private readonly index = new SvelteMap<string, IndexedNote>();
  private readonly indexedAliases = new SvelteMap<string, readonly string[]>();

  constructor() {
    this.indexSamples();
  }

  currentNoteSource(path: string) {
    return this.documents.get(path)?.draft ?? this.index.get(path)?.source;
  }

  noteSourceSnapshot(path: string) {
    return this.documents.get(path)?.draftSnapshot ?? this.index.get(path)?.source;
  }
  readonly noteAnalysis = new NoteAnalysisClient();
  private readonly noteReads = new WeakMap<DesktopVault, Map<string, Promise<string>>>();
  private noteNavigation = $state.raw<Promise<void>>();
  get navigatingNotes() { return this.noteNavigation !== undefined; }
  private canvasIndex = new SvelteMap<string, IndexedCanvas>();
  canvasChange = $state(0);
  private attachmentIndexVault = $state.raw<DesktopVault>();
  private attachmentIndex = new SvelteMap<string, CachedAttachment>();
  private attachmentCache = new SearchAttachmentCache();
  private readonly fileMetadata = new Map<string, Promise<FileMetadata>>();
  fileMetadataRevision = $state(0);
  private cachedWikiFiles?: { paths: ReadonlySet<string>; resolver: LinkResolver };
  private readonly wikiFiles = $derived.by(() => {
    const paths = new Set<string>();
    for (const { path, kind } of this.entries) if (kind !== 'folder') paths.add(path);
    const cached = this.cachedWikiFiles;
    if (cached && paths.size === cached.paths.size && [...paths].every((path) => cached.paths.has(path))) return cached;
    return this.cachedWikiFiles = { paths, resolver: new LinkResolver([...paths]) };
  });
  private cachedWikiCatalog?: { files: Workspace['wikiFiles']; aliases: ReadonlyMap<string, readonly string[]>; resolver: LinkResolver };
  private readonly wikiCatalog = $derived.by(() => {
    const files = this.wikiFiles;
    const aliases = new Map(this.indexedAliases);
    const cached = this.cachedWikiCatalog;
    const resolver = (cached?.files === files ? cached.resolver : files.resolver).withAliases(aliases);
    return this.cachedWikiCatalog = { files, aliases, resolver };
  });
  readonly resolver = $derived(this.wikiCatalog.resolver);
  private readonly canvasLinkSources = $derived.by(() => [...this.canvasIndex]
    .filter(([path]) => this.wikiFiles.paths.has(path))
    .map(([path, { links }]) => ({ path, links })));
  // Keep unsaved text out of the project-wide snapshot so typing only invalidates the draft links.
  private readonly savedLinkSources = $derived.by(() => {
    const notes = this.notes.map(({ path }) => ({ path, links: this.index.get(path)?.links ?? [] }));
    return { sources: [...notes, ...this.canvasLinkSources], order: new Map(notes.map(({ path }, index) => [path, index])), resolver: this.resolver };
  });
  private savedLinkBuild?: { source: Workspace['savedLinkSources']; result: Promise<NoteLinkIndex> };
  private readonly draftLinks = $derived.by(() => {
    const links = new NoteLinkIndex(this.resolver);
    for (const [path, document] of this.documents) {
      if (document.dirty) links.add(path, document.analysis?.links ??
        withMarkdownSyntax(this.pluginMarkdownSyntax, () => noteMetadata(document.draft)).links);
    }
    return links;
  });
  linkSettings = $state.raw(loadLinkSettings());
  newNoteFrontmatter = $state.raw(loadNewNoteFrontmatter());

  updateNewNoteFrontmatter(settings: NewNoteFrontmatter, persist = true) {
    if (persist) localStorage.setItem(newNoteFrontmatterKey, JSON.stringify(settings));
    this.newNoteFrontmatter = settings;
  }

  newNoteMarkdown(markdown = '', now = new Date()) {
    return addNewNoteFrontmatter(markdown, this.newNoteFrontmatter, now);
  }

  updateLinkSettings(settings: LinkSettings, persist = true) {
    if (persist) localStorage.setItem(linkSettingsKey, JSON.stringify(settings));
    this.linkSettings = settings;
  }
  readonly tagIndex = $derived.by(() => {
    const tags = new Map<string, IndexedTag>();
    for (const { path } of this.notes) {
      for (const name of this.index.get(path)?.tags ?? []) {
        const key = tagKey(name);
        const existing = tags.get(key);
        if (existing) existing.paths.push(path);
        else tags.set(key, { name, paths: [path] });
      }
    }
    return tags;
  });
  readonly tagBranches = $derived.by(() => {
    const tags = new Map<string, TagBranch>();
    function branch(name: string): TagBranch {
      const key = tagKey(name);
      const existing = tags.get(key);
      if (existing) return existing;
      const prefix = name.slice(0, Math.max(0, name.lastIndexOf('/')));
      const parent = tagName(prefix) ? tagKey(prefix) : undefined;
      if (parent) branch(prefix).children.push(key);
      const tag = { name, paths: new Set<string>(), pages: [], parent, children: [] };
      tags.set(key, tag);
      return tag;
    }
    for (const { name, paths } of this.tagIndex.values()) {
      for (let tag: TagBranch | undefined = branch(name); tag; tag = tag.parent ? tags.get(tag.parent) : undefined) {
        for (const path of paths) tag.paths.add(path);
      }
    }
    for (const { path } of this.notes) {
      for (const name of this.index.get(path)?.tagAliases ?? []) {
        const pages = branch(name).pages;
        if (!pages.includes(path)) pages.push(path);
      }
    }
    return tags;
  });
  readonly tagSchemas = $derived(collectTagSchemas(this.tagBranches, (path) => this.noteSourceSnapshot(path)));
  private indexRun = 0;
  private recheckingIndex = false;
  private readonly grantedRoots = new Set<string>();
  private scanningTree = false;
  readonly editorSession = crypto.randomUUID();
  readonly recovery = new FileRecovery();
  private recoveryWrites = Promise.resolve();
  private backupSweep?: Promise<void>;

  private queueRecovery(task: () => Promise<void>) {
    const write = this.recoveryWrites.then(task);
    this.recoveryWrites = write.catch(() => undefined);
    return write;
  }

  saveRecovery(vault: DesktopVault, path: string, versions: RecoveryVersion[], draft?: DraftContent | null) {
    if (vault.synced) return Promise.resolve();
    const update = draft === undefined ? undefined : { session: this.editorSession, draft };
    return this.queueRecovery(() => this.recovery.write(vault.root, path, versions, update));
  }

  async trackBackupEdit(document: NoteDocument, vault: DesktopVault, path: string, raw: string, changes: number) {
    if (!changes || vault.synced) return;
    const bytes = new TextEncoder().encode(raw).byteLength;
    const time = Date.now();
    try {
      await this.queueRecovery(async () => {
        const { note, previousBytes } = await this.recovery.recordBackupEdit(vault.root, path, bytes, changes, time);
        const rule = this.backupSettings[backupTier(bytes)];
        if (backupDue(rule, note.since, note.changes, time)) {
          await this.recovery.saveBackup(note, raw, bytes, rule.copies, time, snapshotCutoff(this.backupSettings.retentionDays));
        } else if (previousBytes !== undefined && backupTier(previousBytes) !== backupTier(bytes)) {
          await this.recovery.trimBackups(vault.root, path, rule.copies);
        }
      });
    } catch (error) { document.recoveryError = t("Could not make an automatic backup. {reason}", { reason: message(error) }); }
  }

  async runScheduledBackups({ trim = false, refresh = false } = {}) {
    if (this.backupSweep && !trim && !refresh) return this.backupSweep;
    if (this.backupSweep) await this.backupSweep;
    const vault = this.vault;
    if (!vault || vault.synced) return;
    const sweep = this.queueRecovery(async () => {
      if (this.vault !== vault) return;
      await this.recovery.expireSnapshots(vault.root, snapshotCutoff(this.backupSettings.retentionDays));
      for (const note of await this.recovery.backupNotes(vault.root)) {
        if (this.vault !== vault) return;
        let rule = this.backupSettings[backupTier(note.bytes)];
        if (trim) await this.recovery.trimBackups(vault.root, note.path, rule.copies);
        if (this.managingFiles || !backupDue(rule, note.since, note.changes)) continue;
        const raw = await vault.readNote(note.path).catch(() => undefined);
        if (raw === undefined || this.vault !== vault) continue;
        const bytes = new TextEncoder().encode(raw).byteLength;
        rule = this.backupSettings[backupTier(bytes)];
        const time = Date.now();
        if (backupDue(rule, note.since, note.changes, time)) {
          await this.recovery.saveBackup(note, raw, bytes, rule.copies, time, snapshotCutoff(this.backupSettings.retentionDays));
        }
      }
    }).catch((error) => {
      if (this.vault === vault) this.recoveryError = t("Could not update automatic backups. {reason}", { reason: message(error) });
    });
    this.backupSweep = sweep;
    try { await sweep; }
    finally { if (this.backupSweep === sweep) this.backupSweep = undefined; }
  }

  updateBackupSettings(settings: BackupSettings, persist = true) {
    const trim = settings.small.copies < this.backupSettings.small.copies || settings.large.copies < this.backupSettings.large.copies;
    const refresh = settings.retentionDays !== this.backupSettings.retentionDays;
    this.backupSettings = settings;
    if (persist) saveBackupSettings(settings);
    void this.runScheduledBackups({ trim, refresh });
  }

  async recoveryItems(): Promise<RecoveryItem[]> {
    const vault = this.vault;
    await this.recoveryWrites;
    return vault ? this.recovery.list(vault.root, snapshotCutoff(this.backupSettings.retentionDays)) : [];
  }

  async restoreRecovery(item: RecoveryItem) {
    const vault = this.vault;
    if (!vault || item.vault !== vault.root) return false;
    return this.manageNote(item.path, async () => {
      const document = this.documents.get(item.path);
      const current = await vault.readNote(item.path);
      if (document && !document.matchesDisk(current)) {
        await document.receiveOutsideEdit(vault, item.path, current);
        throw new Error(t('The note changed outside Lode. Review the latest version before restoring.'));
      }
      if (current === item.text) return true;
      await this.saveRecovery(vault, item.path, [{ kind: 'previous', text: current }]);
      try { await vault.save(item.path, current, item.text); }
      catch (error) {
        if (error instanceof OutsideEdit && document) await document.receiveOutsideEdit(vault, item.path, error.text);
        throw error;
      }
      if (document) document.replaceFromDisk(item.text, Date.now());
      else this.indexNote(item.path, item.text);
      this.reportPluginNoteChange(vault, item.path, current, item.text);
      this.onPluginEvent?.(vault, { type: 'file-restore', path: item.path, kind: 'note' });
      return true;
    });
  }

  async recoverCopy(item: RecoveryItem) {
    const vault = this.vault;
    if (!vault || vault.synced || item.vault !== vault.root || this.busy) return;
    this.busy = this.managingFiles = true;
    try {
      if (!(await this.prepareToLeave())) return;
      return await this.createRecoveredCopy(vault, item.path, item.text);
    } finally {
      this.busy = this.managingFiles = false;
    }
  }

  private async createRecoveredCopy(vault: DesktopVault, original: string, text: string, updateLinks = this.linkSettings.updateLinks) {
    const parent = parentPath(original);
    const nearby = !parent || portableProjectPath(parent) ? await vault.noteDirectory(original) : undefined;
    const { folder, entries } = nearby ?? (await vault.noteDirectory(fileName(original)))!;
    const nameKey = (name: string) => name.normalize('NFC').toLowerCase();
    const taken = new Set(entries.map(({ name }) => nameKey(name)));
    const name = noteTitle(original).replace(/[<>:"/\\|?*\p{Cc}\uD800-\uDFFF]/gu, '_').trim().replace(/^\.+/, '');
    const encoder = new TextEncoder();
    for (let copy = 1; ; copy++) {
      const suffix = ` (recovered${copy > 1 ? ` ${copy}` : ''})`;
      const { read } = encoder.encodeInto(name, new Uint8Array(255 - suffix.length - '.md'.length));
      const stem = name.slice(0, read).trimEnd();
      const proposed = `${stem || 'Note'}${suffix}`;
      const safeName = portableProjectPath(`${proposed}.md`) ? proposed : `Note${suffix}`;
      const path = newNotePath(safeName, folder);
      if (!taken.has(nameKey(fileName(path)))) return this.createInVault(vault, path, text, { updateLinks });
    }
  }

  async resolveMissingNote(document: NoteDocument, action: 'copy' | 'discard') {
    const vault = this.vault;
    const path = document.active;
    if (!vault || vault.synced || this.busy || this.documents.get(path) !== document || document.outsideVersion !== null) return;
    this.busy = this.managingFiles = true;
    try {
      await document.flush();
      if (document.outsideVersion !== null) return;
      const incoming = await vault.readOutsideVersion(path);
      if (incoming !== null) {
        await document.receiveOutsideEdit(vault, path, incoming);
        return;
      }
      const copy = action === 'copy' ? await this.createRecoveredCopy(vault, path, document.draft, false) : undefined;
      try { await document.clearMissingDraft(vault, path); }
      catch (error) {
        if (!copy) throw error;
        this.recoveryError = t("Could not clear the saved draft checkpoint. {reason}", { reason: message(error) });
      }
      this.removeDocument(path);
      return { copy };
    } catch (error) {
      document.recoveryError = message(error);
    } finally {
      this.busy = this.managingFiles = false;
    }
  }

  async selectProjectFolder(recent?: string, { title, rememberedOnly }: { title?: string; rememberedOnly?: boolean } = {}) {
    if (recent && this.grantedRoots.has(recent)) return new DesktopVault(recent);
    const root = await invoke<string | null>('select_project_folder', { recent, title, rememberedOnly });
    return root ? new DesktopVault(root) : null;
  }

  async openFolder(recent?: string, requested?: string | { projectNote: string }, grantedRoot?: string | DesktopVault, preferredNote?: string) {
    if (this.busy) return;
    this.busy = this.managingFiles = true;
    this.error = '';
    try {
      if (!(await this.prepareToLeave())) return;
      // The native file scope already includes the folder selected by the originating window.
      const root = grantedRoot ?? (typeof requested === 'string' && requested ? recent : undefined);
      const vault = root instanceof DesktopVault ? root : root ? new DesktopVault(root) : await this.selectProjectFolder(recent);
      if (!vault) return;
      if (vault.root === this.vault?.root) return;
      const { entries, skippedFolders } = await vault.list();
      const requestedPath = typeof requested === 'string' ? requested
        : requested && resolveLinkedProjectNote(entries, requested.projectNote);
      if (typeof requested === 'string' && requested && !entries.some(({ path, kind }) => path === requested && kind !== 'folder')) {
        throw new Error(t('The tab’s file is no longer in the project.'));
      }
      if (!vault.synced) this.grantedRoots.add(vault.root);
      if (this.vault) await this.onPluginProjectClose?.(this.vault);
      this.clearDocuments();
      this.pluginSearch.destroy();
      this.vault = vault;
      this.pluginDiskStamps.clear();
      this.pluginDiskOffset = 0;
      this.entries = entries;
      this.noteAnalysis.stop();
      this.savedLinkBuild = undefined;
      this.clearNoteIndex();
      this.canvasIndex.clear();
      this.fileMetadata.clear();
      this.recheckingIndex = false;
      this.baseRevisions.clear();
      this.attachmentRevisions.clear();
      const document = requestedPath ? (isMarkdown(requestedPath) ? await this.readDocument(requestedPath) : undefined) : await this.openFirstNote(preferredNote);
      if (document) this.documents.set(document.active, document);
      this.startIndex(vault, skippedFolders);
      void this.runScheduledBackups({ trim: true });
    } catch (error) {
      this.error = message(error);
    } finally {
      this.busy = this.managingFiles = false;
    }
  }

  private readNoteForWorkspace(vault: DesktopVault, path: string) {
    let reads = this.noteReads.get(vault);
    if (!reads) {
      reads = new Map();
      this.noteReads.set(vault, reads);
    }
    const inFlight = reads.get(path);
    if (inFlight) return inFlight;
    // Share only pending I/O. A later open must still read the current file from disk.
    const read = vault.readNote(path).finally(() => reads.delete(path));
    reads.set(path, read);
    return read;
  }

  private async readDocument(path: string) {
    const vault = this.vault;
    const [raw, stamp] = await Promise.all([
      vault?.synced ? vault.readEditableNote(path) : vault ? this.readNoteForWorkspace(vault, path) : this.sampleText(path),
      vault && !vault.synced ? this.readFileMetadata(vault, path, true) : undefined,
    ]);
    if (raw === undefined) throw new Error(t('This note could not be found.'));
    const document = new NoteDocument(this, path, raw, stamp?.modifiedAt);
    const source = document.draft;
    if (vault) await document.restoreDraft(vault);
    this.indexSource(path, source);
    return document;
  }

  previewNote(path: string, vault: DesktopVault | null, signal?: AbortSignal) {
    if (vault !== this.vault) return;
    return this.documents.get(path)?.draft ?? (signal ? this.index.get(path)?.source : undefined)
      ?? (vault ? (signal ? vault.readNoteWithin(path, 512 * 1024, signal) : vault.readNote(path)) : this.sampleText(path));
  }

  folderPreviewSource(path: string) {
    return this.documents.get(path)?.saved ?? this.index.get(path)?.source;
  }

  folderPreviewStamp(path: string) {
    void this.fileMetadataRevision;
    if (this.vault) return this.readFileMetadata(this.vault, path);
  }

  indexedAttachmentPassages(path: string) {
    return this.attachmentIndexVault === this.vault ? this.attachmentIndex.get(path)?.passages : undefined;
  }

  async showNotes(paths: string[], onShown?: () => void) {
    if (this.busy) return false;
    const visible = new Set(paths);
    const leaving = [...this.documents.values()].filter((document) => !visible.has(document.active));
    this.busy = this.managingFiles = true;
    let finishNavigation!: () => void;
    this.noteNavigation = new Promise<void>((resolve) => { finishNavigation = resolve; });
    this.error = '';
    const opened: NoteDocument[] = [];
    try {
      if (!(await Promise.all(leaving.map((document) => document.prepareToLeave()))).every(Boolean)) return false;
      for (const path of visible) {
        if (!this.documents.has(path)) opened.push(await this.readDocument(path));
      }
      for (const document of leaving) this.removeDocument(document.active);
      for (const document of opened) this.documents.set(document.active, document);
    } catch (error) {
      for (const document of opened) document.dispose();
      this.error = message(error);
      return false;
    } finally {
      this.busy = this.managingFiles = false;
      this.noteNavigation = undefined;
      finishNavigation();
    }
    // Let the selected panes update in the same render batch as the documents.
    onShown?.();
    return true;
  }

  private removeDocument(path: string) {
    const document = this.documents.get(path);
    document?.dispose();
    this.documents.delete(path);
    if (document?.outsideVersion === null) {
      const vault = this.vault;
      if (this.entries.some((entry) => entry.path === path && entry.kind === 'note')) {
        this.entries = this.entries.filter((entry) => entry.path !== path);
        if (vault) this.onPluginEvent?.(vault, { type: 'external-edit', path, change: 'deleted' });
      }
      this.removeIndexedNote(path);
      this.forgetFileMetadata(path);
    }
  }

  private clearDocuments() {
    for (const path of this.documents.keys()) this.removeDocument(path);
  }

  async flush() {
    return (await Promise.all([...this.documents.values()].map((document) => document.flush()))).every(Boolean);
  }

  async prepareToLeave() {
    return (await Promise.all([...this.documents.values()].map((document) => document.prepareToLeave()))).every(Boolean);
  }

  async refresh(onRelocated?: (paths: ReadonlyMap<string, string>) => void) {
    if (!this.vault || this.busy) return;
    this.busy = this.managingFiles = true;
    this.error = '';
    try {
      if (!(await this.flush())) return;
      const moved = await this.reloadProjectFiles(this.vault);
      onRelocated?.(moved);
    } catch (error) {
      this.error = message(error);
    } finally {
      this.busy = this.managingFiles = false;
    }
  }

  private async reloadProjectFiles(vault: DesktopVault) {
    const previous = this.entries;
    const { entries, skippedFolders, unreadableFolders } = await vault.list();
    const moved = vault instanceof MobileSyncVault ? await this.retargetSyncedDocuments(vault, previous, entries) : new Map<string, string>();
    this.entries = this.withUnreadableEntries(entries, unreadableFolders);
    await this.refreshDocuments(vault);
    this.pruneFileCaches(new Map(this.entries.map(({ path, kind }) => [path, kind])));
    this.canvasChange++;
    for (const { path } of entries) if (isBase(path)) this.bumpBase(path);
    this.startIndex(vault, skippedFolders, true);
    return moved;
  }

  async refreshTree(watch?: { paths: ReadonlySet<string>; reconcile: boolean; signal: AbortSignal }) {
    const vault = this.vault;
    const signal = watch?.signal;
    if (!vault || this.busy || this.scanningTree || signal?.aborted) return;
    const previous = this.entries;
    const wasIgnored = vault.projectIgnore;
    this.scanningTree = true;
    try {
      const listed = !watch || watch.reconcile ? await vault.list(signal) : await vault.listChanged(previous, watch.paths, watch.signal).catch(() => {
        // A watched folder may have moved or become unreadable while we were inspecting it.
        watch.signal.throwIfAborted();
        return vault.list(signal);
      });
      if (signal?.aborted || this.vault !== vault || this.busy || this.entries !== previous) return;
      const entries = this.withUnreadableEntries(listed.entries, listed.unreadableFolders);
      const paths = new Map(entries.map(({ path, kind }) => [path, kind]));
      const missingDocuments = [...this.documents].filter(([path, document]) =>
        paths.get(path) !== 'note' && !document.dirty && !document.saving);
      const confirmedMissing = vault.synced || !missingDocuments.length ? missingDocuments : (await Promise.all(
        missingDocuments.map(async (entry) => await vault.recheckMissingNote(entry[0]).catch(() => false) ? entry : undefined),
      )).filter((entry) => entry !== undefined);
      if (signal?.aborted || this.vault !== vault || this.busy || this.entries !== previous) return;
      if (!watch || watch.reconcile) void this.checkPluginDisk(vault, entries).catch(() => {});
      const pathsChanged = previous.length !== entries.length || previous.some(({ path, kind }) => paths.get(path) !== kind);
      if (pathsChanged) {
        this.entries = entries;
        const before = new Set(previous.map(({ path }) => path));
        for (const { path, kind } of entries) if (kind !== 'folder' && !before.has(path) && !wasIgnored?.(path, kind)) {
          this.onPluginEvent?.(vault, { type: 'external-edit', path, change: 'created' });
        }
        for (const { path, kind } of previous) if (kind !== 'folder' && !paths.has(path) && !vault.projectIgnore?.(path, kind)) {
          this.onPluginEvent?.(vault, { type: 'external-edit', path, change: 'deleted' });
        }
        this.pruneFileCaches(paths);
      } else if (vault instanceof MobileSyncVault) {
        const byPath = new Map(entries.map((entry) => [entry.path, entry]));
        if (previous.some(({ path, availableOffline, syncConflict }) => {
          const latest = byPath.get(path);
          return latest?.availableOffline !== availableOffline || latest?.syncConflict !== syncConflict;
        })) this.entries = entries;
      }
      let closedNote = false;
      for (const [path, document] of confirmedMissing) {
        if (this.documents.get(path) !== document || document.dirty || document.saving) continue;
        this.removeDocument(path);
        closedNote = true;
      }
      if (pathsChanged) this.startIndex(vault, listed.skippedFolders);
      return closedNote || this.entries !== previous;
    } catch {
      // A disconnected or temporarily unreadable vault keeps its last known tree.
      return false;
    } finally {
      this.scanningTree = false;
    }
  }

  async refreshWatchedFiles(paths: ReadonlySet<string>, signal: AbortSignal) {
    const vault = this.vault;
    if (!vault) return false;
    const listed = this.entries;
    const files = listed.filter(({ path, kind }) => kind !== 'folder' && paths.has(path));
    const current = () => !signal.aborted && this.vault === vault && !this.busy && this.entries === listed;
    const canvases = files.filter(({ path }) => isCanvas(path));
    for (let offset = 0; offset < files.length; offset += 6) {
      if (!current()) return false;
      const updated = await Promise.all(files.slice(offset, offset + 6).map(async ({ path, kind }) => {
        const metadata = await this.readFileMetadata(vault, path, true);
        if (!current() || kind !== 'note' || this.documents.has(path)) return true;
        const previous = this.index.get(path)?.source;
        const text = await vault.readNote(path).catch(() => undefined);
        if (!current()) return false;
        if (text === undefined || this.documents.has(path)) return true;
        const source = editorText(text);
        const indexed = this.index.get(path);
        if (source !== indexed?.source && indexed?.source !== previous) return false;
        this.indexSource(path, source, undefined, metadata?.key);
        if (previous !== undefined && source !== previous) this.reportPluginOutsideEdit(vault, path, previous, text);
        return true;
      }));
      if (!current()) return false;
      this.fileMetadataRevision++;
      if (updated.includes(false)) return false;
    }
    if (canvases.length && current()) {
      for (const { path } of canvases) this.canvasIndex.delete(path);
      this.canvasChange++;
      this.startIndex(vault, this.indexMisses);
    }
    return true;
  }

  private async checkPluginDisk(vault: DesktopVault, entries: VaultEntry[]) {
    if (this.checkingPluginDisk || !(['external-edit', 'metadata-change', 'link-change', 'note-cache-change'] as const).some((type) => this.observesPluginEvent?.(type))) return;
    const files = entries.filter(({ path, kind }) => kind !== 'folder' && !this.documents.has(path));
    const paths = new Set(files.map(({ path }) => path));
    for (const path of this.pluginDiskStamps.keys()) if (!paths.has(path)) this.pluginDiskStamps.delete(path);
    const offset = this.pluginDiskOffset >= files.length ? 0 : this.pluginDiskOffset;
    this.pluginDiskOffset = offset + 32;
    this.checkingPluginDisk = true;
    try {
      for (const { path, kind } of files.slice(offset, offset + 32)) {
        if (this.vault !== vault || this.busy) return;
        const stamp = await vault.noteStamp(path).catch(() => undefined);
        if (!stamp || this.vault !== vault || this.busy || this.documents.has(path)) continue;
        if (kind === 'note') {
          const previous = this.index.get(path)?.source;
          if (previous === undefined) continue;
          const current = await this.readNoteForWorkspace(vault, path).catch(() => undefined);
          if (current === undefined || this.vault !== vault || this.busy || this.documents.has(path)
            || this.index.get(path)?.source !== previous || previous === editorText(current)) continue;
          this.indexNote(path, current);
          this.reportPluginOutsideEdit(vault, path, previous, current);
        } else {
          const previousStamp = this.pluginDiskStamps.get(path);
          if (previousStamp === stamp.key) continue;
          this.pluginDiskStamps.set(path, stamp.key);
          if (previousStamp !== undefined) this.onPluginEvent?.(vault, { type: 'external-edit', path, change: 'modified' });
        }
      }
    } finally { this.checkingPluginDisk = false; }
  }

  reportPluginOutsideEdit(vault: DesktopVault, path: string, previous: string, current: string) {
    this.onPluginEvent?.(vault, { type: 'external-edit', path, change: 'modified' });
    this.reportPluginMetadata(vault, path, previous, current, 'disk');
  }

  reportPluginNoteChange(vault: DesktopVault, path: string, previous: string, current: string) {
    this.forgetFileMetadata(path);
    this.onPluginEvent?.(vault, { type: 'note-save', path });
    this.reportPluginMetadata(vault, path, previous, current, 'lode');
  }

  private reportPluginMetadata(vault: DesktopVault, path: string, previous: string, current: string, origin: PluginFileChange['origin']) {
    const cache = this.observesPluginEvent?.('note-cache-change');
    const metadata = this.observesPluginEvent?.('metadata-change');
    const links = this.observesPluginEvent?.('link-change');
    if (!cache && !metadata && !links) return;
    const beforeText = editorText(previous);
    const afterText = editorText(current);
    if (beforeText === afterText) return;
    if (cache) this.onPluginEvent?.(vault, { type: 'note-cache-change', path, origin });
    if (!metadata && !links) return;
    const values = (source: string) => {
      const info = metadata ? noteMetadata(source) : undefined;
      return {
        metadata: info && JSON.stringify([info.tags, info.aliases, info.headings, noteProperties(source)]),
        links: links && JSON.stringify(noteAttachmentReferences(source).links.filter((link) => link.wiki || !externalUrl(link.target))),
      };
    };
    try {
      const before = values(beforeText);
      const after = values(afterText);
      if (metadata && before.metadata !== after.metadata) this.onPluginEvent?.(vault, { type: 'metadata-change', path });
      if (links && before.links !== after.links) this.onPluginEvent?.(vault, { type: 'link-change', path });
    } catch { /* A note that cannot be analyzed still saves and can be edited. */ }
  }

  private withUnreadableEntries(entries: VaultEntry[], folders: string[]) {
    if (!folders.length) return entries;
    const present = new Set(entries.map(({ path }) => path));
    const ignored = this.vault?.projectIgnore;
    return [...entries, ...this.entries.filter(({ path, kind }) =>
      !present.has(path) && !ignored?.(path, kind) && folders.some((folder) => pathInFolder(path, folder)))];
  }

  private async refreshDocuments(vault: DesktopVault) {
    const paths = new Set(this.notes.map(({ path }) => path));
    for (const document of this.documents.values()) {
      if (paths.has(document.active)) await document.receiveOutsideEdit(vault, document.active, await vault.readNote(document.active));
      else if (!vault.projectIgnore?.(document.active, 'note')) this.removeDocument(document.active);
    }
  }

  private sampleTreeEntries(): VaultEntry[] {
    return this.samples.map((entry) => ({ path: entry.path, kind: entry.kind, modifiedAt: entry.kind === 'note' ? entry.modifiedAt : undefined }));
  }

  private sampleText(path: string) {
    const entry = this.samples.find((entry) => entry.path === path);
    return entry?.kind === 'note' ? entry.markdown : undefined;
  }

  private indexSamples() {
    for (const entry of this.samples) if (entry.kind === 'note') this.indexNote(entry.path, entry.markdown);
  }

  sampleSaved(path: string, text: string, modifiedAt?: number, analysis?: NoteAnalysis | Promise<NoteAnalysis>) {
    this.samples = this.samples.map((entry) => entry.kind === 'note' && entry.path === path ? { ...entry, markdown: text, modifiedAt } : entry);
    this.entries = this.sampleTreeEntries();
    this.indexNote(path, text, analysis);
  }

  syncSamples(relocating = false) {
    if (this.vault || isTauri()) return new Map<string, string>();
    const previous = new Map(this.samples.map((entry) => [entry.id, entry]));
    this.samples = loadSampleProject();
    this.entries = this.sampleTreeEntries();
    const paths = new Map<string, string>();
    for (const entry of this.samples) {
      const old = previous.get(entry.id);
      if (old && old.path !== entry.path) {
        paths.set(old.path, entry.path);
        this.removeIndexedNote(old.path);
      }
    }
    for (const entry of this.samples) {
      if (entry.kind !== 'note') continue;
      const { path, markdown, modifiedAt } = entry;
      const old = previous.get(entry.id);
      const document = this.documents.get(old?.path ?? path);
      if (old?.kind === 'note' && old.path !== path) {
        const pending = document?.dirty ? document.draft : undefined;
        this.retargetDocument(old.path, path, pending === undefined ? markdown : old.markdown);
        if (pending !== undefined) document?.change(pending);
      } else if (document && !document.dirty && document.draft !== editorText(markdown)) {
        if (relocating) document.applyFileChange(path, markdown, { preserveEditor: true, savedAt: modifiedAt });
        else document.replaceFromDisk(markdown, modifiedAt);
      }
      this.indexNote(path, markdown);
    }
    return paths;
  }

  private pruneFileCaches(kinds: ReadonlyMap<string, VaultEntry['kind']>) {
    for (const path of this.index.keys()) if (kinds.get(path) !== 'note') this.removeIndexedNote(path);
    for (const path of this.canvasIndex.keys()) if (kinds.get(path) !== 'attachment') this.canvasIndex.delete(path);
    for (const path of this.fileMetadata.keys()) if (!kinds.has(path) || kinds.get(path) === 'folder') this.fileMetadata.delete(path);
  }

  private startIndex(vault: DesktopVault, skippedFolders: number, recheck = false) {
    recheck ||= this.recheckingIndex;
    this.recheckingIndex = recheck;
    const run = ++this.indexRun;
    const current = () => run === this.indexRun && this.vault === vault;
    let listed = this.entries;
    let kinds: Map<string, VaultEntry['kind']> | undefined;
    const stillListed = ({ path, kind }: VaultEntry) => {
      if (listed !== this.entries) {
        listed = this.entries;
        kinds = new Map(listed.map(({ path, kind }) => [path, kind]));
      }
      return !kinds || kinds.get(path) === kind;
    };
    const files = listed.filter(({ path, kind }) => {
      if (kind === 'note') return recheck || !this.index.has(path);
      if (kind === 'folder') return false;
      return (isCanvas(path) && (recheck || !this.canvasIndex.has(path))) || (recheck && this.fileMetadata.has(path));
    });
    const waitForNavigation = async () => { while (this.noteNavigation) await this.noteNavigation; };
    this.scanningIndex = true;
    this.indexMisses = skippedFolders;
    this.canvasIndexMisses = 0;
    void (async () => {
      // Let the workspace mount the editor before starting background file reads.
      await new Promise((resolve) => setTimeout(resolve, 0));
      for (let offset = 0; offset < files.length; offset += 6) {
        // Limit queued reads and worker jobs while leaving room for navigation.
        await waitForNavigation();
        if (!current()) return;
        await Promise.all(files.slice(offset, offset + 6).map(async (file) => {
          const { path, kind } = file;
          const note = kind === 'note';
          const indexed = () => note ? this.index.get(path) : this.canvasIndex.get(path);
          const previous = indexed();
          const previousVersion = previous?.version;
          const currentFile = () => {
            const latest = indexed();
            return current() && stillListed(file) && latest?.source === previous?.source && latest?.version === previousVersion;
          };
          if (!stillListed(file) || (!recheck && previous)) return;
          // Synced note stamps already read the entire note. Reuse its analysis by source instead.
          const metadata = vault.synced ? undefined : await this.readFileMetadata(vault, path, recheck);
          await waitForNavigation();
          if (!currentFile()) return;
          if (recheck && metadata) {
            const document = this.documents.get(path);
            if (document && !document.saving) document.lastSavedAt = metadata.modifiedAt;
          }
          if ((!note && !isCanvas(path)) || (metadata && previousVersion === metadata.key)) return;
          // A shared read may have started before the metadata lookup.
          const version = this.noteReads.get(vault)?.has(path) ? undefined : metadata?.key;
          try {
            if (!note) {
              const bytes = await vault.readAttachmentWithin(path, canvasByteLimit);
              await waitForNavigation();
              if (!currentFile()) return;
              const raw = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
              const analysis = await this.noteAnalysis.analyzeCanvas(raw, this.pluginMarkdownSyntax);
              if (currentFile()) this.canvasIndex.set(path, { ...analysis, version });
              return;
            }
            const source = editorText(await this.readNoteForWorkspace(vault, path));
            await waitForNavigation();
            if (!currentFile()) return;
            const latest = indexed();
            if (latest?.source === source) {
              latest.version = version;
              return;
            }
            const analysis = await this.noteAnalysis.analyze(source, this.pluginMarkdownSyntax);
            if (!currentFile()) return;
            this.setIndexedNote(path, { source, text: source.toLowerCase(), version, ...analysis });
          } catch {
            if (!currentFile()) return;
            if (note) {
              this.removeIndexedNote(path);
              this.indexMisses++;
            } else {
              this.canvasIndex.delete(path);
              this.canvasIndexMisses++;
            }
          }
        }));
        if (!current()) return;
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
    })().finally(() => {
      if (run !== this.indexRun) return;
      this.scanningIndex = this.recheckingIndex = false;
      if (recheck) this.fileMetadataRevision++;
    });
  }

  indexNote(path: string, text: string, analysis?: NoteAnalysis | Promise<NoteAnalysis>) {
    const source = editorText(text);
    this.indexSource(path, source, source === text ? analysis : undefined);
  }

  private setIndexedNote(path: string, entry: IndexedNote) {
    this.index.set(path, entry);
    const names = entry.aliases;
    if (!names.length) {
      this.indexedAliases.delete(path);
      return;
    }
    const previous = this.indexedAliases.get(path);
    if (previous?.length !== names.length || names.some((name, index) => name !== previous[index])) {
      this.indexedAliases.set(path, names);
    }
  }

  private removeIndexedNote(path: string) {
    this.index.delete(path);
    this.indexedAliases.delete(path);
  }

  private clearNoteIndex() {
    this.index.clear();
    this.indexedAliases.clear();
  }

  private indexSource(path: string, source: string, analysis?: NoteAnalysis | Promise<NoteAnalysis>, version?: string) {
    if (this.vault?.projectIgnore?.(path, 'note')) return;
    const previous = this.index.get(path);
    if (previous?.source === source) {
      if (version !== undefined) previous.version = version;
      return;
    }
    if (previous && version === undefined) this.forgetFileMetadata(path);
    const entry = { source, text: source.toLowerCase(), version };
    const syntax = this.pluginMarkdownSyntax;
    if (!analysis && source.length < backgroundNoteLength) analysis = withMarkdownSyntax(syntax, () => analyzeNote(source));
    if (analysis && !(analysis instanceof Promise)) {
      this.setIndexedNote(path, { ...entry, ...analysis });
      return;
    }
    // Retain known aliases while a replacement is being analyzed.
    const pending: IndexedNote = { ...entry, aliases: previous?.aliases ?? [], tags: [], tagAliases: [], headings: [], links: [], blockIds: undefined };
    this.setIndexedNote(path, pending);
    this.pendingNoteAnalysis++;
    void (analysis ?? this.noteAnalysis.analyze(source, syntax)).then((analysis) => {
      if (this.index.get(path) === pending) this.setIndexedNote(path, { ...entry, ...analysis, version: pending.version });
    }).catch(() => {
      if (this.index.get(path) !== pending) return;
      this.removeIndexedNote(path);
      this.indexMisses++;
    }).finally(() => this.pendingNoteAnalysis--);
  }

  indexedAnalysis(path: string, source: string) {
    const indexed = this.index.get(path);
    if (indexed?.source === source && indexed.outline) return indexed;
  }

  noteSections(path: string) {
    const document = this.documents.get(path);
    return document ? document.outline : this.index.get(path)?.outline;
  }

  async indexSearchAttachments(vault: DesktopVault, entries: readonly VaultEntry[], ocr: PdfOcrOptions | undefined, signal: AbortSignal,
    providers: readonly AttachmentSearchProvider[] = []) {
    if (vault.synced) return;
    if (vault !== this.attachmentIndexVault) {
      this.attachmentIndex.clear();
      this.attachmentIndexVault = vault;
    }
    const providerByExtension = new Map(providers.map((provider) => [provider.extension, provider]));
    const paths = new Map<string, AttachmentSearchProvider | undefined>();
    for (const { kind, path } of entries) {
      if (kind !== 'attachment') continue;
      if (searchableAttachment(path)) paths.set(path, undefined);
      else {
        const name = path.slice(path.lastIndexOf('/') + 1);
        const dot = name.lastIndexOf('.');
        const provider = dot < 0 ? undefined : providerByExtension.get(name.slice(dot + 1).toLowerCase());
        if (provider) paths.set(path, provider);
      }
    }
    for (const path of this.attachmentIndex.keys()) if (!paths.has(path)) this.attachmentIndex.delete(path);
    this.searchAttachmentsPending = paths.size > 0;
    this.searchAttachmentsNeedOcr = 0;
    this.attachmentIndexMisses = 0;
    try {
      for (const [path, provider] of paths) {
        try {
          const { stamp } = await vault.fileStamp(path);
          signal.throwIfAborted();
          const key = provider ? JSON.stringify([stamp, provider.cacheKey]) : attachmentSearchKey(path, stamp, ocr);
          let indexed = this.attachmentIndex.get(path);
          if (indexed?.key !== key || indexed.incomplete) {
            this.attachmentIndex.delete(path);
            indexed = await this.attachmentCache.read(vault.root, path);
            signal.throwIfAborted();
            if (indexed?.key !== key) {
              const extracted = await (provider ? provider.extract(path, signal) : extractSearchAttachment(vault, path, ocr, signal));
              if ((await vault.fileStamp(path)).stamp !== stamp) throw new Error(t('The attachment changed during indexing.'));
              signal.throwIfAborted();
              indexed = { key, ...extracted };
              if (!indexed.incomplete) await this.attachmentCache.write(vault.root, path, indexed);
            }
            signal.throwIfAborted();
            this.attachmentIndex.set(path, indexed);
          }
          if (indexed.needsOcr) this.searchAttachmentsNeedOcr++;
          if (indexed.incomplete) this.attachmentIndexMisses++;
        } catch {
          if (signal.aborted) break;
          this.attachmentIndex.delete(path);
          this.attachmentIndexMisses++;
        }
      }
      if (!signal.aborted) void this.attachmentCache.prune(vault.root, new Set(paths.keys()), signal);
    } finally {
      if (!signal.aborted) this.searchAttachmentsPending = false;
    }
  }

  private *searchDocuments(snapshot = false): Iterable<SearchDocument> {
    const previousRevisions = snapshot ? this.searchSnapshotRevisions : this.searchRevisions;
    const revisions = new Map<string, { readonly source: string }>();
    for (const { path, kind } of this.entries) {
      if (kind === 'folder') continue;
      const canvas = kind === 'attachment' && isCanvas(path);
      const document = kind === 'note' ? this.documents.get(path) : undefined;
      const indexed = kind === 'note' && !document ? this.index.get(path) : undefined;
      const indexedCanvas = canvas ? this.canvasIndex.get(path) : undefined;
      const source = (snapshot ? document?.draftSnapshot : document?.draft) ?? indexed?.source ?? indexedCanvas?.source;
      // Keep live text available without pairing a pending draft with older metadata.
      const metadata = document ? (snapshot ? document.draftSnapshotAnalysis : document.analysis) : indexed?.outline ? indexed : undefined;
      const passages = kind === 'attachment' ? this.indexedAttachmentPassages(path) : undefined;
      let revision;
      if (kind === 'note' && source !== undefined) {
        const previous = previousRevisions.get(path);
        revision = previous?.source === source ? previous : { source };
        revisions.set(path, revision);
      }
      yield { path, source, passages, markdownSyntax: kind === 'note' ? this.pluginMarkdownSyntax : undefined, tags: indexedCanvas?.tags ?? metadata?.tags, aliases: canvas ? undefined : metadata?.aliases, canvas,
        links: kind === 'note' ? metadata?.links : undefined, modifiedAt: this.vault ? document?.lastSavedAt : undefined, [noteRevision]: revision };
    }
    if (snapshot) this.searchSnapshotRevisions = revisions;
    else this.searchRevisions = revisions;
  }

  private readFileMetadata(vault: DesktopVault, path: string, refresh = false) {
    const cached = this.fileMetadata.get(path);
    if (!refresh && cached) return cached;
    const read = vault.noteStamp(path).catch(() => {
      if (this.fileMetadata.get(path) === read) this.fileMetadata.delete(path);
      return undefined;
    });
    this.fileMetadata.set(path, read);
    return read;
  }

  private forgetFileMetadata(path: string) {
    if (this.fileMetadata.delete(path)) this.fileMetadataRevision++;
  }

  async searchDatedCorpus(corpus: readonly SearchDocument[], signal: AbortSignal, useCache = true) {
    const vault = this.vault;
    if (!vault) return corpus;
    const documents: SearchDocument[] = [];
    for (let offset = 0; offset < corpus.length; offset += 16) {
      signal.throwIfAborted();
      if (vault !== this.vault) return corpus;
      const batch = await Promise.all(corpus.slice(offset, offset + 16).map(async (document) => {
        const dates = await this.readFileMetadata(vault, document.path, !useCache);
        return { ...document, modifiedAt: document.modifiedAt ?? dates?.modifiedAt, createdAt: dates?.createdAt, size: dates?.size };
      }));
      documents.push(...batch);
    }
    return documents;
  }

  async wikiSuggestions(from: string, query: string, signal: AbortSignal, liveHeadings?: () => readonly string[], allowCreate = true) {
    const entries = this.entries;
    const vault = this.vault;
    const pathStyle = this.linkSettings.wikiPathStyle;
    const { resolver, aliases } = this.wikiCatalog;
    const suggestions = await wikiSuggestions(query, {
      resolver, aliases, from, entries: allowCreate ? entries : undefined, notes: this.notes, canCreate: allowCreate && Boolean(vault) && !this.busy, pathStyle,
      headings: (path) => (path === from ? liveHeadings?.() : undefined) ?? this.index.get(path)?.headings ?? [],
    }, signal);
    return signal.aborted || entries !== this.entries || vault !== this.vault || pathStyle !== this.linkSettings.wikiPathStyle
      ? [] : suggestions;
  }

  missingWikiNote(from: string, target: string) {
    if (this.vault && !this.busy) return missingWikiNote(from, target, this.notes, this.resolver);
  }

  private async openFirstNote(preferred?: string) {
    if (preferred && this.notes.some(({ path }) => path === preferred)) {
      try { return await this.readDocument(preferred); }
      catch { /* Try the other notes. */ }
    }
    for (const { path } of this.notes) {
      if (path === preferred) continue;
      try { return await this.readDocument(path); }
      catch { /* Try the next note. */ }
    }
  }

  search(query: string, folder?: string): SearchHit[] {
    const term = query.trim().toLowerCase();
    const titles: SearchHit[] = [];
    const bodies: SearchHit[] = [];
    for (const { path } of this.notes) {
      if (folder && !pathInFolder(path, folder)) continue;
      const title = noteTitle(path);
      const detail = parentPath(path) || this.vault?.name || t('Sample project');
      if (!term || path.toLowerCase().includes(term)) {
        titles.push({ path, title, detail });
        if (titles.length === 30) break;
      } else if (bodies.length < 30) {
        const text = this.documents.get(path)?.draft.toLowerCase() ?? this.index.get(path)?.text;
        if (text?.includes(term)) bodies.push({ path, title, detail: t("Text match · {detail}", { detail }) });
      }
    }
    return [...titles, ...bodies].slice(0, 30);
  }

  matchesNoteText(path: string, lowerCaseQuery: string) {
    const text = this.documents.get(path)?.draft.toLowerCase() ?? this.index.get(path)?.text;
    return text?.includes(lowerCaseQuery) ?? false;
  }

  indexedLinks(path: string) {
    const document = this.documents.get(path);
    return (document ? document.analysis : this.index.get(path))?.links ?? [];
  }

  graphDocuments() {
    const notes = this.notes.map(({ path }) => {
      const document = this.documents.get(path);
      const metadata = document ? document.analysis : this.index.get(path);
      return { path, links: metadata?.links ?? [], tags: metadata?.tags, aliases: metadata?.aliases };
    });
    return [...notes, ...this.canvasLinkSources];
  }

  auditNotes(kind: NoteAudit) {
    const notes = this.notes;
    if (kind === 'duplicate-titles') {
      const groups = new Map<string, string[]>();
      for (const { path } of notes) {
        const key = noteTitle(path).normalize('NFC').toLowerCase();
        const group = groups.get(key);
        if (group) group.push(path);
        else groups.set(key, [path]);
      }
      return { paths: [...groups.values()].filter((group) => group.length > 1).flat(), skipped: this.indexMisses };
    }
    const outgoing = new Set<string>();
    const incoming = new Set<string>();
    const resolver = this.resolver;
    for (const { path } of notes) {
      const document = this.documents.get(path);
      const links = document?.dirty ? document.analysis?.links ??
        withMarkdownSyntax(this.pluginMarkdownSyntax, () => noteMetadata(document.draft)).links : this.indexedLinks(path);
      for (const link of links) {
        const target = resolver.resolve(path, link);
        if (!target || target === path || !isMarkdown(target)) continue;
        outgoing.add(path);
        incoming.add(target);
      }
    }
    const paths = notes.map(({ path }) => path).filter((path) =>
      (this.documents.has(path) || this.index.has(path)) && !outgoing.has(path) && (kind !== 'orphans' || !incoming.has(path)));
    return { paths, skipped: this.indexMisses };
  }

  private async buildNoteLinkIndex(source: Workspace['savedLinkSources']) {
    const links = new NoteLinkIndex(source.resolver);
    let started = performance.now();
    for (const { path, links: outgoing } of source.sources) {
      links.add(path, outgoing);
      if (performance.now() - started > 12) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        if (this.savedLinkBuild?.source !== source) break;
        started = performance.now();
      }
    }
    return links;
  }

  private async resolvedNoteLinks(signal: AbortSignal) {
    const vault = this.vault;
    while (!signal.aborted && vault === this.vault) {
      const source = this.savedLinkSources;
      if (this.savedLinkBuild?.source !== source) {
        this.savedLinkBuild = { source, result: this.buildNoteLinkIndex(source) };
      }
      const saved = await this.savedLinkBuild.result;
      if (signal.aborted || vault !== this.vault) return;
      if (this.savedLinkSources === source) {
        return { saved, drafts: this.draftLinks, order: source.order, resolver: source.resolver };
      }
    }
  }

  async localGraph(path: string, signal: AbortSignal, limit = 30): Promise<LocalGraphSnapshot> {
    const index = await this.resolvedNoteLinks(signal);
    const skipped = this.indexMisses;
    if (!index || signal.aborted) return { neighbors: [], truncated: false, skipped };
    const { saved, drafts, order } = index;
    const outgoing = drafts.outgoing.get(path) ?? saved.outgoing.get(path);
    const incoming = new Set(drafts.sources(path));
    for (const source of saved.sources(path) ?? []) if (!drafts.outgoing.has(source)) incoming.add(source);
    const paths = [...new Set([...incoming, ...(outgoing ?? [])])]
      .filter((neighbor) => neighbor !== path && order.has(neighbor))
      .sort((a, b) => order.get(a)! - order.get(b)!);
    const neighbors = paths.slice(0, limit).map((neighbor) => ({
      path: neighbor,
      direction: outgoing?.has(neighbor) ? (incoming.has(neighbor) ? 'both' as const : 'outgoing' as const) : 'incoming' as const,
    }));
    return { neighbors, truncated: paths.length > limit, skipped };
  }

  async incomingLinks(path: string, signal: AbortSignal, block?: string): Promise<OccurrenceScan<LinkOccurrence> & { canvases: string[] }> {
    const vault = this.vault;
    const { linkOccurrences } = await import('./note-links');
    if (signal.aborted || vault !== this.vault) return { results: [], canvases: [], skipped: this.indexMisses };
    const index = await this.resolvedNoteLinks(signal);
    if (!index || signal.aborted) return { results: [], canvases: [], skipped: this.indexMisses };
    const { saved, drafts, order, resolver } = index;
    const pointsHere = (source: string, link: VaultLink) => (block === undefined || linkFragment(link.target) === `^${block}`)
      && resolver.resolve(source, link) === path;
    // Inspect open drafts even when their parsed metadata omits a link that has a source range.
    const sources = saved.sources(path, block) ?? [];
    const paths = [...new Set([...sources, ...drafts.outgoing.keys()])]
      .filter((source) => (source !== path || block !== undefined) && order.has(source))
      .sort((a, b) => order.get(a)! - order.get(b)!);
    const scan = await this.scanOccurrences(paths, signal, (source, text) =>
      linkOccurrences(source, text, (link) => pointsHere(source, link), block !== undefined));
    return { ...scan, canvases: [...sources].filter(isCanvas).sort(), skipped: scan.skipped + this.canvasIndexMisses };
  }

  async outgoingLinks(path: string, signal: AbortSignal): Promise<OutgoingOccurrence[]> {
    const vault = this.vault;
    const { linkOccurrences } = await import('./note-links');
    if (signal.aborted || vault !== this.vault) return [];
    const source = await this.previewNote(path, vault);
    if (source === undefined || signal.aborted || vault !== this.vault) return [];
    const resolver = this.resolver;
    return linkOccurrences(path, source).map((entry) => ({ ...entry,
      external: !entry.link.wiki && externalUrl(entry.link.target), destination: resolver.resolve(path, entry.link),
      project: projectLinkTarget(entry.link)?.project,
    }));
  }

  noteAliases(path: string, includeTagPages = false) {
    const document = this.documents.get(path);
    const header = document?.dirty ? frontmatter(document.draft) : undefined;
    const metadata = document?.dirty ? (header ? frontmatterMetadata(header.text) : undefined) : this.index.get(path);
    const aliases = metadata?.aliases ?? [];
    return includeTagPages && metadata?.tagAliases.length ? [...aliases, ...metadata.tagAliases.map((name) => `#${name}`)] : aliases;
  }

  async unlinkedMentions(path: string, signal: AbortSignal): Promise<OccurrenceScan<NoteOccurrence>> {
    const { mentionOccurrences, mentionPattern } = await import('./note-links');
    const names = [noteTitle(path), ...this.noteAliases(path)];
    const pattern = mentionPattern(names);
    const prefilter = new RegExp(mentionPattern(names.map((name) => name.toLowerCase())).source, 'iu');
    return this.scanOccurrences(this.notes.map(({ path }) => path), signal, (source, text) => mentionOccurrences(source, text, pattern), (source) => {
      const document = this.documents.get(source);
      return source !== path && prefilter.test(document?.dirty ? document.draft.toLowerCase() : this.index.get(source)?.text ?? '');
    });
  }

  async convertMention(path: string, entry: NoteOccurrence) {
    const vault = this.vault;
    const { linkMention } = await import('./note-links');
    if (this.busy || vault !== this.vault || path === entry.path || !this.notes.some((note) => note.path === path)) {
      throw new Error(t('The target note is unavailable. Reopen Backlinks and try again.'));
    }
    await this.editStoredNote(entry.path, (raw) => {
      const source = linkMention(editorText(raw), entry, path, [noteTitle(path), ...this.noteAliases(path)]);
      if (source === undefined) throw new Error(t('This mention changed. Find unlinked mentions again.'));
      return diskText(source, raw);
    });
  }

  private async scanOccurrences<T>(notes: readonly string[], signal: AbortSignal, evaluate: (source: string, text: string) => T[],
    candidate?: (source: string) => boolean): Promise<OccurrenceScan<T>> {
    const vault = this.vault;
    const results: T[] = [];
    let skipped = this.indexMisses;
    const running = () => !signal.aborted && vault === this.vault;
    for (let offset = 0; offset < notes.length && running(); offset += 32) {
      const batchPaths = notes.slice(offset, offset + 32);
      const paths = candidate ? batchPaths.filter(candidate) : batchPaths;
      for (let start = 0; start < paths.length && running(); start += 4) {
        const batch = await Promise.allSettled(paths.slice(start, start + 4).map(async (source) => {
          const text = await this.previewNote(source, vault);
          if (text === undefined) throw new Error(t('Note unavailable'));
          return { source, text };
        }));
        if (!running()) break;
        for (const note of batch) {
          if (note.status === 'fulfilled') {
            const { source, text } = note.value;
            for (const entry of evaluate(source, text)) results.push(entry);
          } else skipped++;
        }
      }
      if (offset + 32 < notes.length && running()) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    return { results, skipped };
  }

  async createNote(path: string, markdown: string, updateLinks = this.linkSettings.updateLinks) {
    return this.manageVaultChange((vault) => this.createInVault(vault, path, markdown, { updateLinks }));
  }

  readonly namedBlocks = $derived.by(() => this.notes.flatMap(({ path }) => {
    const doc = this.documents.get(path);
    const analysis = doc ? doc.draftSnapshotAnalysis : this.index.get(path);
    return analysis?.blockIds?.map(id => ({ path, id })) ?? [];
  }));

  applyNoteCreationRule(path: string, reopen: boolean, content: (destination: string) => Promise<string | undefined>) {
    return this.manageVaultChange(async (vault) => {
      const folder = parentPath(path);
      const siblings = vault instanceof MobileSyncVault
        ? this.entries.filter((entry) => parentPath(entry.path) === folder)
          .map((entry) => ({ name: fileName(entry.path), isFile: entry.kind === 'note', isSymlink: false }))
        : (await vault.noteDirectory(path))?.entries ?? [];
      const key = (name: string) => name.normalize('NFC').toLowerCase();
      const name = fileName(path);
      const match = siblings.find((entry) => entry.name === name) ?? siblings.find((entry) => key(entry.name) === key(name));
      if (reopen && match) {
        if (!match.isFile || match.isSymlink) throw new Error(t('A file or folder with this name already exists.'));
        const existing = folder ? `${folder}/${match.name}` : match.name;
        this.addImportedFile(existing, vault);
        return { path: existing, created: false };
      }
      const taken = new Set(siblings.map(({ name }) => key(name)));
      let destination = path;
      for (let copy = 2; taken.has(key(fileName(destination))); copy++) destination = numberedNotePath(path, copy);
      const markdown = await content(destination);
      if (markdown === undefined || this.vault !== vault) return;
      await this.createInVault(vault, destination, markdown);
      return { path: destination, created: true };
    });
  }

  importLooseMarkdown(expected: DesktopVault, folder: string, name: string, text: string) {
    return this.manageVaultChange(async (vault) => {
      if (vault !== expected || this.vault !== expected) throw new Error(t('The open project changed.'));
      let path = newNotePath(name, folder);
      const directory = await vault.noteDirectory(path);
      if (!directory) throw new Error(t('The destination folder is no longer available.'));
      const key = (name: string) => name.normalize('NFC').toLowerCase();
      const taken = new Set(directory.entries.map(({ name }) => key(name)));
      const requested = path;
      for (let copy = 2; taken.has(key(fileName(path))); copy++) path = numberedNotePath(requested, copy);
      return this.createInVault(vault, path, text, { createParents: false, updateLinks: false });
    });
  }

  async createMcpDraft(expected: DesktopVault, load: () => Promise<{ path: string; markdown: string }>, active: () => boolean, createParents = false) {
    return this.manageVaultChange(async (vault) => {
      if (vault !== expected || !active()) throw new Error(t('MCP project access ended.'));
      const { path, markdown } = await load();
      await vault.checkPluginPath(path, 'note', createParents ? 'parents' : 'new', active);
      if (!active()) throw new Error(t('MCP project access ended.'));
      return this.createInVault(vault, path, markdown, { createParents, updateLinks: false });
    });
  }

  async applyMcpEdit(expected: DesktopVault, load: () => Promise<{ path: string; previous: string; markdown: string }>, active: () => boolean) {
    return this.manageVaultChange(async (vault) => {
      const available = () => vault === expected && this.vault === expected && active();
      if (!available()) throw new Error(t('MCP project access ended.'));
      const { path, previous, markdown } = await load();
      await vault.checkPluginPath(path, 'note', 'exists', available);
      const changed = t('The note changed. Read it again and submit a new edit.');
      const check = () => {
        if (!available()) throw new Error(t('MCP project access ended.'));
        const document = this.documents.get(path);
        if (document?.dirty || document?.saving) throw new Error(changed);
      };
      check();
      try {
        await this.commitStoredNote(vault, path, previous, markdown, check);
      } catch (error) {
        if (error instanceof OutsideEdit) throw new Error(changed);
        throw error;
      }
      return path;
    });
  }

  async applyMcpBatch(expected: DesktopVault, id: string, load: () => Promise<VaultTextChange[]>, active: () => boolean) {
    return this.manageVaultChange(async (vault) => {
      const available = () => vault === expected && this.vault === expected && active();
      if (!available()) throw new Error(t('MCP project access ended.'));
      const updates = await load();
      const check = () => {
        if (!available()) throw new Error(t('MCP project access ended.'));
        for (const { path } of updates) {
          const document = this.documents.get(path);
          if (document?.dirty || document?.saving) throw new Error(t("Save or discard local changes to “{path}” before applying the batch.", { path }));
        }
      };
      for (const { path } of updates) await vault.checkPluginPath(path, 'note', 'exists', available);
      check();
      await this.commitVaultChange(vault, { title: t('MCP batch proposal'), mcpBatchId: id, updates }, check);
    });
  }

  async latestMcpBatch(vault: DesktopVault) {
    if (vault !== this.vault) return;
    const history = await this.recovery.vaultChanges(vault.root);
    if (history.pendingUndo) return;
    return (history.pending ?? (history.undo ?? (history.last ? [history.last] : [])).at(-1))?.mcpBatchId;
  }

  undoMcpBatch(vault: DesktopVault, id: string, active: () => boolean) {
    return this.undoVaultChange(false, () => {
      if (vault !== this.vault || !active()) throw new Error(t('MCP project access ended.'));
    }, undefined, undefined, undefined, id);
  }

  async createMissingFolderNotes() {
    return this.manageVaultChange(async (vault) => {
      const { entries, unreadableFolders } = await vault.list();
      const skipped = unreadableFolders.map((folder) => t("“{folder}” could not be read.", { folder }));
      let created = 0;
      for (const path of missingFolderNotePaths(entries, unreadableFolders)) {
        try {
          await this.createInVault(vault, path, this.newNoteMarkdown(), { updateLinks: false, createParents: false });
          created++;
        } catch (error) { skipped.push(t("“{path}” could not be created. {reason}", { path, reason: message(error) })); }
      }
      return { created, skipped };
    });
  }

  async appendToNote(expected: DesktopVault, path: string, content: string, options: { initial?: string; heading?: { index: number; source: string } } = {}) {
    const { appendMarkdown } = await import('./note-composition');
    return this.manageFiles(async (vault) => {
      if (vault !== expected) throw new Error(t('The active project changed.'));
      const entry = editorText(content);
      if (!entry.trim()) throw new Error(t('Enter Markdown to append.'));
      const { initial, heading } = options;
      const append = (raw: string) => {
        const source = editorText(raw);
        if (heading && source !== editorText(heading.source)) {
          throw new Error(t('The destination note changed. Refresh the headings and choose one again.'));
        }
        return diskText(appendMarkdown(source, entry, heading?.index), raw);
      };
      if (initial !== undefined) await this.createInVault(vault, path, append(initial));
      else {
        if (!this.notes.some((note) => note.path === path)) throw new Error(t('The destination note is no longer available.'));
        await this.writeStoredNote(vault, path, append);
      }
    });
  }

  async preparePluginFolder(expected: DesktopVault, folder: string, active: () => boolean) {
    return this.manageFiles(async (vault) => {
      const check = () => {
        if (vault !== expected || !active()) throw new Error(t('Project access is no longer active.'));
      };
      check();
      return vault.prepareProjectFolder(folder, check);
    });
  }

  async mergePluginNote(expected: DesktopVault, path: string, update: (previous?: string) => string, signal: AbortSignal) {
    return this.manageVaultChange(async (vault) => {
      const active = () => vault === expected && this.vault === expected && !signal.aborted;
      if (!active()) throw new Error(t('Project access is no longer active.'));
      const folder = parentPath(path);
      const found = await vault.findFolderNote(fileName(path), folder);
      const target = found ?? (folder ? `${folder}/${fileName(path)}` : fileName(path));
      await vault.checkPluginNotePath(target, !found, active);
      if (!active()) throw new Error(t('Project access is no longer active.'));
      if (found) {
        await this.writeStoredNote(vault, target, update, signal);
        this.addImportedFile(target, vault);
      } else {
        const markdown = update();
        signal.throwIfAborted();
        await this.createInVault(vault, target, markdown);
      }
      return target;
    });
  }

  async importPluginFile(expected: DesktopVault, folder: string, name: string, file: File, active: () => boolean) {
    return this.manageFiles(async (vault) => {
      const check = () => {
        if (vault !== expected || !active()) throw new Error(t('Project access is no longer active.'));
      };
      check();
      if (folder) await vault.checkPluginPath(folder, 'folder', 'exists', active);
      check();
      const path = await vault.importAttachment(folder, name, file, check);
      this.addImportedFile(path, vault);
      if (isMarkdown(path) || isCanvas(path)) this.startIndex(vault, this.indexMisses);
      return path;
    });
  }

  validateCaptureDestination(destination: string) {
    const path = destination.trim();
    if (!safeRelative(path) || !isMarkdown(path)) throw new Error(t('Enter a project-relative Markdown path such as Inbox/Notes.md.'));
    const name = fileName(path);
    const folder = parentPath(path);
    if (newNotePath(name) !== `${noteTitle(name)}.md`) throw new Error(t('Enter a valid destination note name.'));
    if (portableFolder(folder) !== folder) throw new Error(t('Enter a valid destination folder.'));
    return { name, folder };
  }

  async saveQuickCapture(content: string, now: Date, destination = quickCapturePath, initial?: () => Promise<string>,
    attachments?: {
      files: { name: string; path?: string }[];
      location: AttachmentLocation;
      read: (index: number) => Promise<ArrayBuffer>;
      saved: (index: number, path: string) => void;
    }) {
    const { name, folder } = this.validateCaptureDestination(destination);
    return this.manageFiles(async (vault) => {
      const directory = await vault.prepareProjectFolder(folder);
      const existing = await vault.findFolderNote(name, directory);
      const target = existing ?? (directory ? `${directory}/${name}` : name);
      const links: string[] = [];
      if (attachments?.files.length) {
        const { markdownFileLink } = await import('./markdown-file-link');
        const folder = await vault.prepareProjectFolder(attachmentFolder(target, attachments.location));
        for (const [index, file] of attachments.files.entries()) {
          let path = file.path;
          if (!path) {
            let name = attachmentName(file.name);
            const candidate = folder ? `${folder}/${name}` : name;
            if (!existing && candidate.normalize('NFC').toLowerCase() === target.normalize('NFC').toLowerCase()) {
              name = attachmentName(`_${name}`);
            }
            path = await vault.importAttachment(folder, name, new Blob([await attachments.read(index)]));
            attachments.saved(index, path);
            this.addImportedFile(path, vault);
            if (isMarkdown(path) || isCanvas(path)) this.startIndex(vault, this.indexMisses);
          }
          const link = markdownFileLink(target, path, fileName(path));
          links.push(imageType(path) ? `!${link}` : link);
        }
      }
      const body = [editorText(content), ...links].filter(Boolean).join('\n\n');
      const entry = `## ${now.toLocaleString()}\n\n${body}\n`;
      if (!existing) {
        const markdown = initial ? appendCapture(await initial(), entry) : this.newNoteMarkdown(`# ${noteTitle(name)}\n\n${entry}`, now);
        const created = await this.createInVault(vault, target, markdown);
        return created.path;
      }

      await this.writeStoredNote(vault, existing, (raw) => {
        return diskText(appendCapture(editorText(raw), entry), raw);
      });
      this.addImportedFile(existing, vault);
      return existing;
    });
  }

  async createTimestampedNote(folder: string, now: Date, content = '') {
    return this.manageFiles(async (vault) => {
      const stem = timestampedName(now);
      const taken = new Set(this.entries.map(({ path }) => path.toLowerCase()));
      let path = newNotePath(stem, folder);
      for (let copy = 2; taken.has(path.toLowerCase()); copy++) path = newNotePath(`${stem} (${copy})`, folder);
      const markdown = this.newNoteMarkdown(content, now);
      const note = await this.createInVault(vault, path, markdown);
      return { ...note, cursor: content ? undefined : markdown.length };
    });
  }

  private async createInVault(vault: DesktopVault, path: string, markdown: string,
    { updateLinks = this.linkSettings.updateLinks, createParents = true } = {}) {
    const destination = { path, markdown };
    const updates = updateLinks ? await this.linksAffectedByNewNote(vault, destination) : [];
    if (updates.length) {
      const originals = new Map(updates.map(({ path, previous }) => [path, previous]));
      try {
        await writeNoteComposition(vault, { destinations: [destination], create: true, createParents, updates, originals }, (path, previous) =>
          this.saveRecovery(vault, path, [{ kind: 'previous', text: previous }]));
      } catch (error) {
        await this.reconcileVaultChange(vault);
        throw error;
      }
    } else await vault.create(path, markdown, { createParents });

    const folders: VaultEntry[] = [];
    for (let folder = parentPath(path); folder; folder = parentPath(folder)) {
      if (!this.entries.some((entry) => entry.path === folder)) folders.push({ path: folder, kind: 'folder' });
    }
    this.entries = [...this.entries, ...folders, { path, kind: 'note',
      syncItem: vault instanceof MobileSyncVault ? vault.itemAt(path) : undefined }];
    this.indexNote(path, markdown);
    this.publishNoteUpdates(vault, updates);
    for (const folder of folders.reverse()) this.onPluginEvent?.(vault, { type: 'file-create', ...folder, kind: 'folder' });
    this.onPluginEvent?.(vault, { type: 'file-create', path, kind: 'note' });
    return { path, title: noteTitle(path) };
  }

  private async linksAffectedByNewNote(vault: DesktopVault, destination: { path: string; markdown: string }): Promise<LinkUpdate[]> {
    const { path, markdown } = destination;
    const header = frontmatter(markdown);
    const aliases = header ? frontmatterMetadata(header.text).aliases : [];
    if (!this.resolver.hasWikiPathCollision(path, aliases)) return [];

    const entries = await this.compositionEntries(vault);
    const files = entries.filter(({ kind }) => kind !== 'folder').map(({ path }) => path);
    const notes = await this.readLinkNotes(vault, entries.filter(({ kind }) => kind === 'note'));
    const { noteLinkAliases, noteLinkRewriter } = await import('./note-relocation');
    const existingAliases = noteLinkAliases(notes);
    const before = new LinkResolver(files, existingAliases);
    const after = new LinkResolver([...files, path], [...existingAliases, [path, aliases]]);
    const rewrite = noteLinkRewriter(before, after, new Map());
    return notes.flatMap((note) => {
      const markdown = rewrite(note.previous, note.path);
      return markdown === note.previous ? [] : [{ ...note, markdown }];
    });
  }

  private async readLinkNotes(vault: DesktopVault, notes: readonly { path: string }[]): Promise<ProjectText[]> {
    const result: ProjectText[] = [];
    for (let offset = 0; offset < notes.length; offset += 8) {
      const batch = await Promise.all(notes.slice(offset, offset + 8).map(async ({ path }) =>
        ({ path, previous: await vault.readNote(path).catch((error) => { throw new Error(t("Could not check links in “{path}”. {reason}", { path, reason: message(error) })); }) })));
      result.push(...batch);
    }
    return result;
  }

  private async manageNote<T>(path: string, action: (vault: DesktopVault) => Promise<T>) {
    if (!this.notes.some((note) => note.path === path)) throw new Error(t('Select a note in an open project.'));
    return this.manageFiles(action);
  }

  private bumpBase(path: string) {
    this.baseRevisions.set(path, (this.baseRevisions.get(path) ?? 0) + 1);
  }

  async createBase(name: string, folder: string, text: string) {
    return this.manageFiles(async (vault) => {
      const path = await vault.createBase(newBasePath(name, folder), text);
      this.addImportedFile(path, vault);
      return path;
    });
  }

  async saveBase(path: string, previous: string, source: string) {
    return this.manageFiles(async (vault) => {
      if (!vault.storageCapabilities.writeBases) throw new Error(t('Editing bases requires a local project folder.'));
      if (!this.entries.some((entry) => entry.path === path && entry.kind === 'attachment')) throw new Error(t('This base is no longer available.'));
      if (new TextEncoder().encode(source).byteLength > 512 * 1024) throw new Error(t('Bases can be up to 512 KiB.'));
      if (await vault.readBase(path) !== previous) throw new Error(t('This base changed on disk. Reload it before saving.'));
      await vault.save(path, previous, source);
      this.forgetFileMetadata(path);
      this.bumpBase(path);
    });
  }

  async editBaseProperty(path: string, name: string, expected: string, next?: PropertyValue) {
    return this.editStoredNote(path, (raw) => this.basePropertyText(raw, expected, [{ name, value: next }]));
  }

  async toggleDataviewTask(path: string, expected: string, offset: number, checked: boolean) {
    return this.editStoredNote(path, (raw) => {
      if (editorText(raw) !== expected) throw new Error(t('The task’s source note changed. Refresh the view and try again.'));
      const change = taskMarkerChange(expected.slice(offset - 1, offset + 2), offset, checked, true);
      if (!change) return raw;
      // Convert the editor offset to the raw file so the line endings and BOM are preserved.
      let position = raw.startsWith('\ufeff') ? change.from + 1 : change.from;
      for (const newline of raw.matchAll(/\r\n/gu)) {
        if (newline.index >= position) break;
        position++;
      }
      return raw.slice(0, position) + change.insert + raw.slice(position + 1);
    });
  }

  async editStoredFrontmatter(path: string, expected: string, data: PluginFrontmatter) {
    return this.editStoredNote(path, (raw) => {
      if (editorText(raw) !== expected) throw new Error(t('The target note changed. Refresh it before editing the property.'));
      return updateStructuredFrontmatter(raw, data);
    });
  }

  private basePropertyText(raw: string, expected: string, cells: readonly { name: string; value?: PropertyValue }[]) {
    if (editorText(raw) !== expected) throw new Error(t('The note changed. Refresh the view and try again.'));
    let source = raw;
    for (const { name, value } of cells) {
      const properties = noteProperties(source);
      if (properties.error) throw new Error(properties.error);
      const field = properties.fields.find((property) => property.name === name);
      if (field && !field.value) throw new Error(t('Edit this property in the note’s source.'));
      source = value ? setNoteProperty(source, name, value, Boolean(field)) : removeNoteProperty(source, name);
    }
    return source;
  }

  async pasteBaseProperties(notes: readonly { path: string; source: string; cells: readonly { name: string; value?: PropertyValue }[] }[]) {
    if (notes.length === 1) {
      const [note] = notes;
      return this.editStoredNote(note.path, (raw) => this.basePropertyText(raw, note.source, note.cells));
    }
    return this.manageVaultChange(async (vault) => {
      const updates: LinkUpdate[] = [];
      for (const note of notes) {
        if (!this.notes.some(({ path }) => path === note.path)) throw new Error(t('A note is no longer available.'));
        const previous = await vault.readChangeText(note.path);
        const markdown = this.basePropertyText(previous, note.source, note.cells);
        if (markdown !== previous) updates.push({ path: note.path, previous, markdown });
      }
      if (updates.length) await this.commitVaultChange(vault, { title: t('Paste Base properties'), updates });
    });
  }

  async saveBlockEmbed(vault: DesktopVault | null, path: string, id: string, expected: string, markdown: string) {
    if (this.vault !== vault || this.busy || !this.notes.some((note) => note.path === path)) {
      throw new Error(t('The source note cannot be edited right now.'));
    }
    await this.editStoredNote(path, (raw) => withMarkdownSyntax(this.pluginMarkdownSyntax,
      () => replaceEmbeddedBlock(raw, id, expected, markdown)));
    this.blockEmbedRevision++;
  }

  async copyNoteSelection(origin: string, source: string, range: NoteRange, destination: string, placement: MergePlacement) {
    const vault = this.vault;
    const { insertNoteSelection } = await import('./note-composition');
    if (vault !== this.vault || origin === destination || !this.notes.some(({ path }) => path === origin)) {
      throw new Error(t('Choose another note in the current project.'));
    }
    const resolver = this.resolver;
    return this.editStoredNote(destination, (raw) => diskText(
      insertNoteSelection(resolver, origin, source, range, destination, editorText(raw), placement), raw));
  }

  async moveNoteSelection(origin: string, source: string, range: NoteRange, destination: string, leaveLink: boolean) {
    if (origin === destination || ![origin, destination].every((path) => this.notes.some((note) => note.path === path))) {
      throw new Error(t('Choose another note in the current project.'));
    }
    const createPlan = async (resolver: LinkResolver, sourceRaw: string, destinationRaw: string) => {
      if (editorText(sourceRaw) !== source) throw new Error(t('The source note changed. Select the text again.'));
      const { moveNoteSelection } = await import('./note-composition');
      return moveNoteSelection(resolver, origin, source, range, destination, editorText(destinationRaw), leaveLink);
    };
    if (this.vault) {
      return this.manageVaultChange(async (vault) => {
        const title = t('Move selection to another note');
        const [sourceRaw, destinationRaw] = await Promise.all([vault.readChangeText(origin), vault.readChangeText(destination)]);
        const initial = await createPlan(this.resolver, sourceRaw, destinationRaw);
        if (!initial.movesAnchors) {
          await this.commitVaultChange(vault, { title, updates: [
            { path: destination, previous: destinationRaw, markdown: diskText(initial.markdown, destinationRaw) },
            { path: origin, previous: sourceRaw, markdown: diskText(initial.rewrite(source, origin), sourceRaw) },
          ] });
          return;
        }
        const { files, notes, canvases } = await this.vaultLinkSnapshot(vault);
        const from = notes.find(({ path }) => path === origin);
        const to = notes.find(({ path }) => path === destination);
        if (!from || !to) throw new Error(t('Choose another note in the current project.'));
        const { noteLinkAliases } = await import('./note-relocation');
        const plan = await createPlan(new LinkResolver(files, noteLinkAliases(notes)), from.previous, to.previous);
        const { rewriteCanvasLinks } = await import('./vault-change-links');
        const updates = [
          { ...to, markdown: diskText(plan.markdown, to.previous) },
          ...notes.filter(({ path }) => path !== origin && path !== destination)
            .map((entry) => ({ ...entry, markdown: plan.rewrite(entry.previous, entry.path) })),
          ...canvases.map((entry) => ({ ...entry, markdown: rewriteCanvasLinks(entry.previous, entry.path, plan.rewrite, plan.retarget) })),
          { ...from, markdown: diskText(plan.rewrite(source, origin), from.previous) },
        ].filter(({ previous, markdown }) => previous !== markdown);
        await this.commitVaultChange(vault, { title, updates });
      });
    }
    if (this.busy) throw new Error(t('Wait for the current project operation to finish.'));
    this.busy = this.managingFiles = true;
    try {
      if (!(await this.flush())) throw new Error(t('Save your sample notes before moving text.'));
      const entries = loadSampleProject();
      const from = entries.find((entry) => entry.path === origin);
      const to = entries.find((entry) => entry.path === destination);
      if (from?.kind !== 'note' || to?.kind !== 'note') throw new Error(t('Choose another note in the current project.'));
      const plan = await createPlan(this.resolver, from.markdown, to.markdown);
      const modifiedAt = Date.now();
      for (const entry of entries) {
        if (entry.kind !== 'note') continue;
        const previous = entry.markdown;
        const markdown = entry === from ? diskText(plan.rewrite(source, origin), previous)
          : entry === to ? diskText(plan.markdown, previous) : plan.movesAnchors ? plan.rewrite(previous, entry.path) : previous;
        if (markdown !== previous) {
          entry.markdown = markdown;
          entry.modifiedAt = modifiedAt;
        }
      }
      saveSampleProject(entries);
      this.syncSamples();
    } finally {
      this.busy = this.managingFiles = false;
    }
  }

  private async editStoredNote(path: string, update: (raw: string) => string) {
    if (!this.vault) {
      const document = this.documents.get(path);
      if (document?.dirty && !(await document.flush())) throw new Error(t('Save the current draft before changing this sample note.'));
      const raw = loadSampleNotes().get(path);
      if (raw === undefined) throw new Error(t('The note is no longer available.'));
      const source = update(raw);
      if (source === raw) return;
      const modifiedAt = saveSampleNote(path, source);
      this.sampleSaved(path, source, modifiedAt);
      document?.replaceFromDisk(source, modifiedAt);
      return;
    }
    return this.manageNote(path, (vault) => this.writeStoredNote(vault, path, update));
  }

  private async writeStoredNote(vault: DesktopVault, path: string, update: (raw: string) => string, signal?: AbortSignal) {
    const raw = await vault.readNote(path);
    signal?.throwIfAborted();
    await this.commitStoredNote(vault, path, raw, update(raw), () => signal?.throwIfAborted());
  }

  private async commitStoredNote(vault: DesktopVault, path: string, raw: string, source: string, check?: () => void) {
    if (raw === source) return;
    await this.saveRecovery(vault, path, [{ kind: 'previous', text: raw }]);
    check?.();
    await vault.save(path, raw, source, check);
    this.documents.get(path)?.replaceFromDisk(source, Date.now());
    this.indexNote(path, source);
    this.reportPluginNoteChange(vault, path, raw, source);
  }

  async previewMarkdownFormatting(paths: readonly string[], options: MarkdownFormatOptions, signal: AbortSignal): Promise<MarkdownFormatPreview> {
    const vault = this.vault;
    if (!vault || this.busy) throw new Error(t('Open a project and wait for the current file operation to finish.'));
    const notes = new Set(this.notes.map(({ path }) => path));
    const { formatMarkdown } = await import('./markdown-quality');
    const updates: MarkdownFormatPreview['updates'] = [];
    for (const path of new Set(paths)) {
      signal.throwIfAborted();
      if (this.vault !== vault) throw new Error(t('The active project changed.'));
      if (!notes.has(path)) throw new Error(t("“{path}” is no longer a project note.", { path }));
      const raw = await vault.readNote(path).catch((error) => { throw new Error(t("Could not read “{path}”. {reason}", { path, reason: message(error) })); });
      signal.throwIfAborted();
      if (this.vault !== vault) throw new Error(t('The active project changed.'));
      const document = this.documents.get(path);
      const previous = document?.dirty ? diskText(document.draft, raw) : raw;
      const { markdown, lines } = formatMarkdown(previous, options);
      if (lines.length) updates.push({ path, previous, markdown, lines });
    }
    return { vault, updates };
  }

  private async writeExistingNoteUpdates(vault: DesktopVault, updates: LinkUpdate[]) {
    const originals = new Map(updates.map(({ path, previous }) => [path, previous]));
    try {
      await writeNoteComposition(vault, { destinations: [updates[0]], updates, originals }, (path, previous) =>
        this.saveRecovery(vault, path, [{ kind: 'previous', text: previous }]));
    } catch (error) {
      await this.refreshDocuments(vault).catch(() => undefined);
      this.clearNoteIndex();
      this.startIndex(vault, 0);
      throw error;
    }
  }

  private publishNoteUpdates(vault: DesktopVault, updates: readonly LinkUpdate[]) {
    for (const { path, previous, markdown } of updates) {
      this.documents.get(path)?.applyFileChange(path, markdown);
      this.indexNote(path, markdown);
      this.reportPluginNoteChange(vault, path, previous, markdown);
    }
  }

  async applyMarkdownFormatting({ vault: expectedVault, updates }: MarkdownFormatPreview) {
    return this.manageFiles(async (vault) => {
      if (vault !== expectedVault) throw new Error(t('The active project changed. Preview formatting again.'));
      if (!updates.length) return 0;
      const notes = new Set(this.notes.map(({ path }) => path));
      for (const { path, previous } of updates) {
        if (!notes.has(path) || await vault.readNote(path).catch(() => undefined) !== previous) {
          throw new Error(t("“{path}” changed after the preview. Preview formatting again.", { path }));
        }
      }
      await this.writeExistingNoteUpdates(vault, updates);
      this.publishNoteUpdates(vault, updates);
      return updates.length;
    });
  }

  async previewPropertyChange(steps: readonly PropertyChangeRequest[], signal?: AbortSignal): Promise<PropertyChange> {
    const vault = this.vault;
    if (!vault) throw new Error(t('Open a local project to normalize properties.'));
    if (!steps.length || steps.some(({ name }) => !name)) throw new Error(t('Choose a property for each step.'));
    if (steps.some((step) => 'to' in step && (!step.to.trim() || step.to === step.name || /[\r\n\0]/u.test(step.to)))) {
      throw new Error(t('Enter a different, single-line property name for each rename.'));
    }
    const title = steps.length > 1 ? t('Migrate frontmatter') : 'to' in steps[0] ? t('Rename property') : t('Convert property type');
    const listed = await vault.list(signal);
    if (listed.skippedFolders) throw new Error(t('Restore access to unreadable project folders before changing properties.'));
    const result: PropertyChange = { title, steps, vault, updates: [], conflicts: [], invalid: [] };
    const notes = listed.entries.filter(({ kind }) => kind === 'note');
    for (let offset = 0; offset < notes.length; offset += 8) {
      signal?.throwIfAborted();
      if (this.vault !== vault) throw new Error(t('The active project changed.'));
      const batch = await Promise.all(notes.slice(offset, offset + 8).map(async ({ path }) => {
        const previous = await this.vaultChangeNote(vault, path);
        return { path, previous, ...migrateNoteProperties(previous, steps) };
      }));
      for (const { path, previous, source, invalid, conflict } of batch) {
        if (invalid) result.invalid.push(path);
        else if (conflict !== undefined) result.conflicts.push({ path, step: conflict });
        else if (source !== previous) result.updates.push({ path, previous, markdown: source });
      }
    }
    signal?.throwIfAborted();
    if (this.vault !== vault) throw new Error(t('The active project changed.'));
    return result;
  }

  async applyPropertyChange(expected: PropertyChange) {
    return this.manageVaultChange(async (vault) => {
      if (vault !== expected.vault) throw new Error(t('The active project changed. Review the affected notes again.'));
      const current = await this.previewPropertyChange(expected.steps);
      if (current.conflicts.length) throw new Error(t('Some notes conflict with this property change. Review the affected notes again.'));
      const invalid = new Set(expected.invalid);
      if (!sameVaultChange(expected, current) ||
          current.invalid.length !== invalid.size || current.invalid.some((path) => !invalid.has(path))) {
        throw new Error(t('Project files changed after the preview. Review the affected notes again.'));
      }
      if (!current.updates.length) return 0;
      await this.commitVaultChange(vault, current);
      return current.updates.length;
    });
  }

  private async vaultChangeNote(vault: DesktopVault, path: string) {
    const raw = await vault.readChangeText(path);
    const document = this.documents.get(path);
    return document?.dirty ? diskText(document.draft, raw) : raw;
  }

  async findProjectText(options: FindOptions & { include: string; exclude: string }, scope: ProjectFindScope | undefined,
    signal: AbortSignal, replacement?: string) {
    const vault = this.vault;
    if (this.busy || !options.text) throw new Error(t('Enter text to find and wait for the current project operation to finish.'));
    if (replacement !== undefined && !vault) throw new Error(t('Open a local project to replace text across notes.'));
    const listed = vault ? await vault.list(signal) : { entries: this.entries, unreadableFolders: [] };
    if (scope && !listed.entries.some(({ path, kind }) => kind === 'folder' && path === scope.folder)) {
      throw new Error(t('Choose a folder in the current project.'));
    }
    const skipped = scope ? listed.unreadableFolders.filter((path) => !path || path === scope.folder ||
      pathInFolder(scope.folder, path) || (scope.subfolders && pathInFolder(path, scope.folder))) : listed.unreadableFolders;
    if (replacement !== undefined && skipped.length) throw new Error(t('Restore access to unreadable folders before replacing text in this scope.'));
    const sample = vault ? undefined : loadSampleNotes();
    const updates: LinkUpdate[] = [];
    const matches: { path: string; count: number; first: ReturnType<typeof textMatchContext> }[] = [];
    const matchesPath = projectPathFilter(options.include, options.exclude);
    const notes = listed.entries.filter(({ path, kind }) => kind === 'note' && matchesPath(path) &&
      (!scope || (scope.subfolders ? pathInFolder(path, scope.folder) : parentPath(path) === scope.folder)));
    for (let offset = 0; offset < notes.length; offset += 8) {
      signal.throwIfAborted();
      if (this.vault !== vault) throw new Error(t('The active project changed. Search again.'));
      const batch = await Promise.all(notes.slice(offset, offset + 8).map(async ({ path }) => ({ path, previous: vault
        ? await this.vaultChangeNote(vault, path) : this.documents.get(path)?.draft ?? sample?.get(path) ?? '' })));
      for (const { path, previous } of batch) {
        const source = editorText(previous);
        let count = 0;
        let first: ReturnType<typeof textMatchContext> | undefined;
        for (const match of textMatches(source, options)) {
          if (!first) first = textMatchContext(source, match);
          count++;
        }
        if (!first) continue;
        matches.push({ path, count, first });
        if (replacement === undefined) continue;
        const markdown = replaceProjectText(previous, options, replacement);
        if (previous !== markdown) updates.push({ path, previous, markdown });
      }
    }
    signal.throwIfAborted();
    if (this.vault !== vault) throw new Error(t('The active project changed. Search again.'));
    const change = replacement !== undefined && vault ? { vault, title: scope ? t("Replace in {folder}", { folder: scope.folder }) : t('Replace in project'), updates } : undefined;
    return { matches, skipped: skipped.length, change };
  }

  async applyProjectReplacement(change: VaultChange & { vault: DesktopVault }) {
    return this.manageVaultChange(async (vault) => {
      if (vault !== change.vault) throw new Error(t('The active project changed. Preview the replacement again.'));
      if (change.updates.length) await this.commitVaultChange(vault, change);
    });
  }

  private manageVaultChange<T>(action: (vault: DesktopVault, prepareToWrite: () => Promise<void>) => Promise<T>, deferEditingLock = false): Promise<T> {
    return this.manageFiles(async (vault, prepareToWrite) => navigator.locks
      ? await navigator.locks.request('lode-vault-change:' + vault.root.toLowerCase(), () => action(vault, prepareToWrite))
      : await action(vault, prepareToWrite), deferEditingLock);
  }

  runProjectOperation<T>(expected: DesktopVault, action: () => Promise<T>, changesFiles = false): Promise<T> {
    if (expected !== this.vault) return Promise.reject(new Error(t('The open project changed.')));
    return this.manageVaultChange(async (vault) => {
      if (expected !== vault || this.vault !== vault) throw new Error(t('The open project changed.'));
      try { return await action(); }
      finally {
        if (changesFiles) {
          try { await this.reloadProjectFiles(vault); }
          catch (error) { this.error = message(error); }
        }
      }
    });
  }

  private async commitVaultChange(vault: DesktopVault, change: VaultChange, check?: () => void, restoreFrom?: string) {
    const archives = (change.archives ?? []).map((item) => ({ ...item, stored: restoreFrom ?? `${trashFolder}/${crypto.randomUUID()}/${fileName(item.path)}` }));
    const recorded: RecordedVaultChange = { title: change.title, mcpBatchId: change.mcpBatchId, updates: change.updates, archives, relocation: change.relocation,
      restoreArchives: restoreFrom ? true : undefined };
    if (vault instanceof MobileSyncVault) {
      if (restoreFrom || archives.some((entry) => !('text' in entry)) || change.relocation?.kind && change.relocation.kind !== 'note'
        || change.updates.some(({ path }) => !isMarkdown(path))) throw new Error(t('Choose Markdown notes for this synced project operation.'));
      const relocation = change.relocation;
      const updates: SyncedNoteChange[] = change.updates.map(({ path, previous, markdown }) => ({
        path: path === relocation?.to ? relocation.from : path, previous, destination: path, markdown,
      }));
      if (relocation?.note !== undefined && !updates.some(({ path }) => path === relocation.from)) {
        updates.push({ path: relocation.from, previous: relocation.note, destination: relocation.to, markdown: relocation.note });
      }
      for (const entry of archives) {
        if ('text' in entry) updates.push({ path: entry.path, previous: entry.text, destination: null, markdown: null });
      }
      check?.();
      if (updates.length) {
        await vault.changeNotes(change.title, updates);
        await this.reloadProjectFiles(vault);
      }
      return recorded;
    }
    const history = await this.recovery.vaultChanges(vault.root);
    if (history.pending) throw new Error(t('Use Undo last project change to recover the interrupted operation first.'));
    await this.recordVaultChangeNotes(vault, recorded, false);
    check?.();
    await this.recovery.saveVaultChanges(vault.root, { ...history, pending: recorded });
    try { await writeVaultChange(vault, recorded, false, false, check); }
    catch (error) {
      if (error instanceof VaultChangeError && error.restored) await this.recovery.saveVaultChanges(vault.root, history);
      else await this.reconcileVaultChange(vault);
      throw error;
    }
    await this.syncVaultChange(vault, recorded, false);
    const undo = history.undo ?? (history.last ? [history.last] : []);
    await this.recovery.saveVaultChanges(vault.root, { undo: [...undo, recorded].slice(-10) });
    return recorded;
  }

  async undoVaultChange(redo = false, check?: () => void, checkAttachment?: () => void,
    checkFolder?: () => void, moved?: (paths: ReadonlyMap<string, string>) => void, mcpBatchId?: string) {
    return this.manageVaultChange(async (vault) => {
      if (vault instanceof MobileSyncVault) {
        check?.();
        const batch = await vault.undoChange(redo);
        if (!batch) return;
        const paths = await this.reloadProjectFiles(vault);
        moved?.(paths);
        return batch.title;
      }
      const history = await this.recovery.vaultChanges(vault.root);
      const undoStack = history.undo ?? (history.last ? [history.last] : []);
      const redoStack = history.redo ?? [];
      if (redo && history.pending) throw new Error(t('Undo the interrupted operation before redoing a change.'));
      const recorded = history.pending ?? (redo ? redoStack : undoStack).at(-1);
      if (mcpBatchId) {
        if (history.pendingUndo || recorded?.mcpBatchId !== mcpBatchId) {
          throw new Error(t('This MCP batch is no longer available to undo here.'));
        }
        const checkProject = check;
        check = () => {
          checkProject?.();
          for (const { path } of recorded.updates) {
            const document = this.documents.get(path);
            if (document?.dirty || document?.saving) throw new Error(t("Save or discard local changes to “{path}” before undoing the batch.", { path }));
          }
        };
        check();
      }
      if (!recorded) return;
      if (recorded.archives.some((archive) => 'fingerprint' in archive) || recorded.updates.some(({ path }) => !isMarkdown(path))
        || recorded.relocation?.kind === 'attachment') checkAttachment?.();
      if (recorded.archives.some((archive) => 'children' in archive) || recorded.relocation?.kind === 'folder') checkFolder?.();
      const undo = history.pending ? !history.pendingUndo : !redo;
      if (!history.pending) {
        await this.recordVaultChangeNotes(vault, recorded, undo);
        check?.();
        await this.recovery.saveVaultChanges(vault.root, { ...history, pending: recorded, pendingUndo: undo });
      }
      try { await writeVaultChange(vault, recorded, undo, Boolean(history.pending), check); }
      catch (error) {
        if (error instanceof VaultChangeError && error.restored) await this.recovery.saveVaultChanges(vault.root, history);
        else await this.reconcileVaultChange(vault);
        throw error;
      }
      await this.syncVaultChange(vault, recorded, undo);
      await this.recovery.saveVaultChanges(vault.root, history.pending ? { undo: undoStack, redo: redoStack } : redo
        ? { undo: [...undoStack, recorded], redo: redoStack.slice(0, -1) }
        : { undo: undoStack.slice(0, -1), redo: [...redoStack, recorded] });
      if (recorded.relocation) moved?.(relocationPaths(recorded.relocation, undo));
      return recorded.title;
    });
  }

  private async retargetSyncedDocuments(vault: MobileSyncVault, previous: VaultEntry[], entries: VaultEntry[]) {
    const byItem = new Map(entries.filter(({ syncItem }) => syncItem).map((entry) => [entry.syncItem, entry.path]));
    const moved = new Map<string, string>();
    const documents: { document: NoteDocument; to: string }[] = [];
    for (const { path, syncItem } of previous) {
      if (!syncItem) continue;
      const to = byItem.get(syncItem);
      if (to === path) continue;
      if (to) moved.set(path, to);
      const document = this.documents.get(path);
      if (!document) continue;
      if (to) {
        this.documents.delete(path);
        documents.push({ document, to });
      } else {
        this.removeDocument(path);
      }
    }
    for (const { document, to } of documents) {
      const text = await vault.readEditableNote(to).catch(() => undefined);
      if (text === undefined) document.dispose();
      else {
        document.applyFileChange(to, text, { preserveEditor: true });
        this.documents.set(to, document);
      }
    }
    return moved;
  }

  private async recordVaultChangeNotes(vault: DesktopVault, change: RecordedVaultChange, undo: boolean) {
    const original = change.relocation && !undo ? relocationPaths(change.relocation, true) : undefined;
    for (const item of change.updates) {
      if (isMarkdown(item.path)) await this.saveRecovery(vault, original?.get(item.path) ?? item.path, [{ kind: 'previous', text: undo ? item.markdown : item.previous }]);
    }
    if (!undo) for (const archive of change.archives) {
      if ('text' in archive) await this.saveRecovery(vault, archive.path, [{ kind: 'previous', text: archive.text }]);
    }
  }

  private async syncVaultChange(vault: DesktopVault, change: RecordedVaultChange, undo: boolean) {
    const moved = change.relocation ? relocationPaths(change.relocation, undo) : new Map<string, string>();
    const original = change.relocation && undo ? moved : undefined;
    if (change.relocation) {
      const kinds = new Map(this.entries.map((entry) => [entry.path, entry.kind]));
      const targetText = new Map(change.updates.map((item) => [undo ? original?.get(item.path) ?? item.path : item.path, undo ? item.previous : item.markdown]));
      this.entries = this.entries.map((entry) => moved.has(entry.path) ? { ...entry, path: moved.get(entry.path)! } : entry);
      for (const [path, destination] of moved) {
        this.forgetFileMetadata(path);
        this.forgetFileMetadata(destination);
        const kind = kinds.get(path) ?? kinds.get(destination);
        if (this.documents.has(path)) {
          const raw = targetText.get(destination) ?? await vault.readNote(destination).catch(() => undefined);
          if (raw === undefined) this.removeDocument(path);
          else this.retargetDocument(path, destination, raw);
        }
        if (kind === 'note') this.onPluginEvent?.(vault, { type: 'note-rename', previousPath: path, path: destination });
        else if (kind) this.onPluginFileChange?.(vault, { operation: 'move', previousPath: path, path: destination, kind });
      }
      await this.queueRecovery(async () => {
        for (const [path, destination] of moved) if (kinds.get(path) === 'note') await this.recovery.moveBackups(vault.root, path, destination);
      }).catch((error) => { this.error = t('Could not move automatic backup history. {reason}', { reason: message(error) }); });
      this.clearNoteIndex();
      this.canvasIndex.clear();
    }
    const restoring = change.restoreArchives ? !undo : undo;
    const archiveEntries: VaultEntry[] = change.archives.flatMap((archive): VaultEntry[] => 'children' in archive
      ? [{ path: archive.path, kind: 'folder' }, ...archive.children.map(({ path, kind }) => ({ path: `${archive.path}/${path}`, kind }))]
      : [{ path: archive.path, kind: 'text' in archive ? 'note' : 'attachment' }]);
    const archived = new Set(archiveEntries.map(({ path }) => path));
    if (archived.size) {
      const entries = this.entries.filter(({ path }) => !archived.has(path));
      this.entries = restoring ? [...entries, ...archiveEntries] : entries;
    }
    for (const { path, kind } of archiveEntries) {
      if (!restoring) this.removeDocument(path);
      this.removeIndexedNote(path);
      this.canvasIndex.delete(path);
      this.forgetFileMetadata(path);
      if (!restoring && kind === 'note') this.onPluginEvent?.(vault, { type: 'note-trash', path });
      else if (!restoring) this.onPluginFileChange?.(vault, { operation: 'trash', path, kind });
      if (restoring) this.onPluginEvent?.(vault, { type: 'file-restore', path, kind });
    }
    for (const { path: storedPath, previous, markdown } of change.updates) {
      const path = original?.get(storedPath) ?? storedPath;
      if (!isMarkdown(path)) { this.canvasIndex.delete(path); this.forgetFileMetadata(path); continue; }
      const raw = undo ? previous : markdown;
      this.documents.get(path)?.applyFileChange(path, raw);
      this.indexNote(path, raw);
      if (!archived.has(path)) this.reportPluginNoteChange(vault, path, undo ? markdown : previous, raw);
    }
    const canvasChanged = change.updates.some(({ path }) => isCanvas(path));
    if (canvasChanged) this.canvasChange++;
    if (moved.size || archived.size || canvasChanged) this.startIndex(vault, this.indexMisses);
  }

  private async reconcileVaultChange(vault: DesktopVault) {
    try {
      const current = await vault.list();
      this.entries = this.withUnreadableEntries(current.entries, current.unreadableFolders);
      await this.refreshDocuments(vault);
      this.clearNoteIndex();
      this.canvasIndex.clear();
      this.startIndex(vault, current.skippedFolders);
    } catch { /* The next refresh can reconcile the files. */ }
  }

  private async manageFiles<T>(action: (vault: DesktopVault, prepareToWrite: () => Promise<void>) => Promise<T>, deferEditingLock = false) {
    const vault = this.vault;
    if (!vault || this.busy) throw new Error(t('Open a project and wait for any current file operations to finish.'));
    this.busy = true;
    this.error = '';
    const prepareToWrite = async () => {
      this.managingFiles = true;
      if (!(await this.flush())) throw new Error(t('Save or copy the current draft before changing project files.'));
    };
    try {
      if (!deferEditingLock) await prepareToWrite();
      return await action(vault, prepareToWrite);
    } finally {
      this.managingFiles = false;
      this.busy = false;
    }
  }

  async createFolder(path: string, { active, createNote = false }: { active?: () => boolean; createNote?: boolean } = {}) {
    const create = async (vault: DesktopVault) => {
      if (active) await vault.checkPluginPath(path, 'folder', 'new', active);
      await vault.createFolder(path);
      this.entries = [...this.entries, { path, kind: 'folder' }];
      this.onPluginEvent?.(vault, { type: 'file-create', path, kind: 'folder' });
      if (createNote) {
        try { await this.createInVault(vault, folderNoteFilePath(path), this.newNoteMarkdown(), { createParents: false }); }
        catch (error) { return t("Could not add a folder note to “{path}”. {reason}", { path, reason: message(error) }); }
      }
    };
    return createNote ? this.manageVaultChange(create) : this.manageFiles(create);
  }

  private addImportedFile(path: string, createdIn?: DesktopVault) {
    const entries: VaultEntry[] = [];
    for (let folder = parentPath(path); folder; folder = parentPath(folder)) {
      if (!this.entries.some((entry) => entry.path === folder)) entries.unshift({ path: folder, kind: 'folder' });
    }
    if (!this.entries.some((entry) => entry.path === path)) entries.push({ path, kind: isMarkdown(path) ? 'note' : 'attachment' });
    if (entries.length) this.entries = [...this.entries, ...entries];
    if (createdIn) for (const entry of entries) this.onPluginEvent?.(createdIn, { type: 'file-create', ...entry });
  }

  async finishPluginAttachment(vault: DesktopVault, stream: { path: string; replacing: boolean; finish: () => Promise<void> }, active: () => boolean) {
    await this.manageFiles(async (current) => {
      if (current !== vault || !active()) throw new Error(t('Project access is no longer active.'));
      await stream.finish();
      this.addImportedFile(stream.path, vault);
      if (stream.replacing) {
        this.attachmentRevisions.set(stream.path, (this.attachmentRevisions.get(stream.path) ?? 0) + 1);
        this.forgetFileMetadata(stream.path);
        this.onPluginFileChange?.(vault, { operation: 'modify', path: stream.path, kind: 'attachment' });
        this.attachmentIndex.delete(stream.path);
        this.pluginDiskStamps.delete(stream.path);
        if (isBase(stream.path)) this.bumpBase(stream.path);
        this.entries = [...this.entries];
      }
      if (isCanvas(stream.path)) {
        this.canvasIndex.delete(stream.path);
        this.canvasChange++;
        this.startIndex(vault, this.indexMisses);
      }
    });
  }

  async deletePluginPath(vault: DesktopVault, path: string, kind: VaultEntry['kind'], recursive: boolean, active: () => boolean) {
    await this.manageFiles(async (current) => {
      if (current !== vault) throw new Error(t('Project access is no longer active.'));
      await vault.deletePluginPath(path, kind, recursive, active);
      const deleted = (entry: VaultEntry) => entry.path === path || (recursive && entry.path.startsWith(path + '/'));
      const previous = this.entries;
      this.entries = previous.filter((entry) => !deleted(entry));
      for (const { path, kind } of previous.filter(deleted)) this.onPluginFileChange?.(vault, { operation: 'delete', path, kind });
      await this.reloadProjectFiles(vault);
    });
  }

  async importAttachments(note: NoteDocument, folder: string, files: AttachmentInput[], insert?: (markdown: string) => boolean) {
    return this.manageNote(note.active, async (vault) => {
      const { markdownFileLink } = await import('./note-relocation');
      const links: string[] = [];
      let importedIndexableFile = false;
      let problem = '';
      const destination = await vault.prepareProjectFolder(folder);
      for (const { name, file } of files) {
        try {
          const path = await vault.importAttachment(destination, name, file);
          this.addImportedFile(path, vault);
          importedIndexableFile ||= isMarkdown(path) || isCanvas(path);
          const link = markdownFileLink(note.active, path, fileName(path));
          links.push(imageType(path) ? `!${link}` : link);
        } catch (error) {
          problem = t("Could not attach “{name}”. {reason}", { name, reason: message(error) });
          break;
        }
      }
      if (links.length) {
        const markdown = links.join('\n\n');
        if (!insert?.(markdown)) note.change(note.draft + attachmentBlock(markdown, note.draft, ''));
        if (!(await note.flush())) problem = `${problem ? problem + ' ' : ''}${t('The attachment links are in your unsaved draft.')}`;
      }
      if (importedIndexableFile) this.startIndex(vault, this.indexMisses);
      return { count: links.length, problem };
    });
  }

  async linkRecording(notePath: string, path: string) {
    this.addImportedFile(path, this.vault ?? undefined);
    await this.manageNote(notePath, async (vault) => {
      const { markdownFileLink } = await import('./note-relocation');
      const link = markdownFileLink(notePath, path, 'Audio recording');
      const append = (text: string) => {
        const separator = !text || text.endsWith('\n\n') ? '' : text.endsWith('\n') ? '\n' : '\n\n';
        return `${text}${separator}${link}\n`;
      };
      const document = this.documents.get(notePath);
      if (document) {
        document.change(append(document.draft));
        if (!(await document.flush())) throw new Error(t('The note link is in your unsaved draft.'));
      } else {
        const raw = await vault.readNote(notePath);
        const markdown = diskText(append(editorText(raw)), raw);
        await vault.save(notePath, raw, markdown);
        this.indexNote(notePath, markdown);
        this.reportPluginNoteChange(vault, notePath, raw, markdown);
      }
    });
  }

  async duplicateNote(path: string, destination: string) {
    return this.manageVaultChange(async (vault) => {
      if (!this.notes.some((note) => note.path === path)) throw new Error(t('The source note is no longer available.'));
      return this.createInVault(vault, destination, await vault.readNote(path));
    });
  }

  async extractNote(origin: string, expected: string, range: NoteRange, destination: string) {
    return this.manageNote(origin, async (vault) => {
      const entries = await this.compositionEntries(vault);
      if (!entries.some(({ path, kind }) => path === origin && kind === 'note')) throw new Error(t('The source note is no longer available.'));
      const parent = parentPath(destination);
      if (parent && !entries.some(({ path, kind }) => path === parent && kind === 'folder')) throw new Error(t('The destination folder is no longer available.'));
      const key = destination.normalize('NFC').toLowerCase();
      if (entries.some(({ path }) => path.normalize('NFC').toLowerCase() === key)) throw new Error(t('A file or folder with this name already exists.'));
      const raw = await vault.readNote(origin);
      if (editorText(raw) !== expected) throw new Error(t('The source note changed. Select the text again before extracting it.'));
      const { planExtraction } = await import('./note-composition');
      const files = entries.filter(({ kind }) => kind !== 'folder').map(({ path }) => path);
      const plan = planExtraction(files, origin, expected, range, destination);
      const create = { path: destination, markdown: diskText(this.newNoteMarkdown(plan.markdown), raw) };
      await this.commitExtraction(vault, entries, plan, new Map([[origin, raw]]), [create]);
    });
  }

  async extractListNotes(origin: string, expected: string, range: NoteRange) {
    return this.manageNote(origin, async (vault) => {
      const entries = await this.compositionEntries(vault);
      if (!entries.some(({ path, kind }) => path === origin && kind === 'note')) throw new Error(t('The source note is no longer available.'));
      const raw = await vault.readNote(origin);
      if (editorText(raw) !== expected) throw new Error(t('The source note changed. Select the text again before extracting it.'));
      const { planListExtraction } = await import('./note-composition');
      const plan = planListExtraction(entries, origin, expected, range);
      const destinations = plan.destinations.map(({ path, markdown }) => ({
        path, markdown: diskText(this.newNoteMarkdown(markdown), raw),
      }));
      await this.commitExtraction(vault, entries, plan, new Map([[origin, raw]]), destinations);
      return destinations.length;
    });
  }

  async previewMerge(source: string, destination: string, placement: MergePlacement): Promise<MergePreview> {
    const vault = this.vault;
    if (!vault || this.busy) throw new Error(t('Open a project and wait for the current file operation to finish.'));
    return this.planVaultMerge(vault, source, destination, placement);
  }

  async mergeNotes(preview: MergePreview, onRelocated?: (paths: ReadonlyMap<string, string>) => void) {
    return this.manageVaultChange(async (vault) => {
      if (vault !== preview.vault) throw new Error(t('The active project changed. Preview the merge again.'));
      const current = await this.planVaultMerge(vault, preview.source, preview.destination, preview.placement);
      if (!sameVaultChange(preview, current)) throw new Error(t('Project files changed after the preview. Preview the merge again.'));
      const previous = this.entries;
      await this.commitVaultChange(vault, current);
      const item = previous.find(({ path }) => path === preview.destination)?.syncItem;
      const destination = (item && this.entries.find(({ syncItem }) => syncItem === item)?.path) || preview.destination;
      const moved = new Map([[preview.source, destination], [preview.destination, destination]]);
      onRelocated?.(moved);
      return destination;
    });
  }

  private async planVaultMerge(vault: DesktopVault, source: string, destination: string, placement: MergePlacement): Promise<MergePreview> {
    const { files, notes, canvases } = await this.vaultLinkSnapshot(vault);
    const origin = notes.find(({ path }) => path === source);
    const retained = notes.find(({ path }) => path === destination);
    if (source === destination || !origin || !retained) throw new Error(t('Choose two different notes in this project.'));
    const [{ planMerge }, { projectLinks, rewriteCanvasLinks }] = await Promise.all([import('./note-composition'), import('./vault-change-links')]);
    const { aliases } = projectLinks(files, notes);
    const plan = planMerge(files, source, editorText(origin.previous), destination, editorText(retained.previous), placement, aliases);
    const updates = [
      ...notes.filter(({ path }) => path !== source).map((entry) => ({ ...entry,
        markdown: entry.path === destination ? diskText(plan.markdown, entry.previous) : plan.rewrite(entry.previous, entry.path),
      })),
      ...canvases.map((entry) => ({ ...entry, markdown: rewriteCanvasLinks(entry.previous, entry.path, plan.rewrite, plan.retarget) })),
    ].filter(({ previous, markdown }) => previous !== markdown);
    return { title: t('Merge notes'), vault, source, destination, placement, updates, archives: [{ path: source, text: origin.previous }] };
  }

  private async vaultLinkSnapshot(vault: DesktopVault, signal?: AbortSignal, skipped?: Set<string>, includeIgnored = false) {
    const { entries, unreadableFolders } = await vault.list(signal, { includeIgnored });
    if (!skipped && unreadableFolders.length) throw new Error(t('Some folders could not be read. Restore access to them so Lode can update links across the project.'));
    if (skipped) for (const path of unreadableFolders) skipped.add(path);
    const notes: ProjectText[] = [];
    const canvases: ProjectText[] = [];
    const text = entries.filter(({ path, kind }) => kind === 'note' || kind === 'attachment' && isCanvas(path));
    for (let offset = 0; offset < text.length; offset += 8) {
      signal?.throwIfAborted();
      const batch = await Promise.all(text.slice(offset, offset + 8).map(async ({ path }) => {
        try { return { path, previous: await this.vaultChangeNote(vault, path) }; }
        catch (error) {
          if (!skipped) throw new Error(t("Could not check links in “{path}”. {reason}", { path, reason: message(error) }));
          skipped.add(path);
        }
      }));
      for (const entry of batch) if (entry) (isCanvas(entry.path) ? canvases : notes).push(entry);
    }
    signal?.throwIfAborted();
    if (this.vault !== vault) throw new Error(t('The project changed while loading the preview.'));
    return { entries, files: entries.filter(({ kind }) => kind !== 'folder').map(({ path }) => path), notes, canvases };
  }

  async findBrokenVaultLinks(signal: AbortSignal) {
    const vault = this.vault;
    if (!vault) throw new Error(t('Open a local project to repair links.'));
    const snapshot = await this.vaultLinkSnapshot(vault, signal);
    const { brokenProjectLinks } = await import('./vault-change-links');
    signal.throwIfAborted();
    return { targets: brokenProjectLinks(snapshot), files: snapshot.files.sort((a, b) => a.localeCompare(b)) };
  }

  async findVaultAttachmentCopies(signal: AbortSignal) {
    const vault = this.vault;
    if (!vault?.storageCapabilities.fingerprintAttachments) throw new Error(t('Open a local project to consolidate attachments.'));
    const entries = await this.compositionEntries(vault, signal);
    const { findAttachmentCopies } = await import('./vault-change-attachments');
    return findAttachmentCopies(vault, entries, signal);
  }

  async checkProjectHealth(signal: AbortSignal) {
    const vault = this.vault;
    if (!vault) throw new Error(t('Open a local project to check its health.'));
    const missingLinks = new Set<string>();
    const unreadableAttachments = new Set<string>();
    const [snapshot, links, attachments] = await Promise.all([
      this.vaultLinkSnapshot(vault, signal, missingLinks, true), import('./vault-change-links'), import('./vault-change-attachments'),
    ]);
    signal.throwIfAborted();
    const { broken, referenced } = links.inspectProjectLinks(snapshot, (path) => missingLinks.add(path));
    const duplicatesChecked = vault.storageCapabilities.fingerprintAttachments;
    const copies = duplicatesChecked ? await attachments.findAttachmentCopies(vault, snapshot.entries, signal,
      { includeAll: true, onUnreadable: (path) => unreadableAttachments.add(path) }) : [];
    if (this.vault !== vault) throw new Error(t('The active project changed. Run the health check again.'));
    const eligible = new Set(attachments.consolidatableAttachments(snapshot.entries));
    const duplicates = copies.map((group) => ({ ...group, keep: attachments.duplicateConsolidationTarget(group.paths, eligible) }));
    const unused = [...eligible].filter((path) => !referenced.has(path)).sort((a, b) => a.localeCompare(b));
    return { broken, duplicates, duplicatesChecked, unused, missingLinks: [...missingLinks].sort(), unreadableAttachments: [...unreadableAttachments].sort() };
  }

  async previewMaintenance(request: MaintenanceRequest, signal?: AbortSignal) {
    const vault = this.vault;
    if (!vault || this.busy) throw new Error(t('Open a project and wait for the current file operation to finish.'));
    return this.planMaintenance(vault, request, signal);
  }

  async applyMaintenance(expected: MaintenanceChange) {
    return this.manageVaultChange(async (vault) => {
      if (vault !== expected.vault) throw new Error(t('The active project changed. Review the affected files again.'));
      const current = await this.planMaintenance(vault, expected.request);
      if (!sameVaultChange(expected, current)) throw new Error(t('Project files changed after the preview. Review the affected files again.'));
      if (current.updates.length || current.archives?.length) await this.commitVaultChange(vault, current);
    });
  }

  private async planMaintenance(vault: DesktopVault, request: MaintenanceRequest, signal?: AbortSignal): Promise<MaintenanceChange> {
    if (request.kind === 'consolidate' && !vault.storageCapabilities.fingerprintAttachments) {
      throw new Error(t('Open a local project to consolidate attachments.'));
    }
    const snapshot = await this.vaultLinkSnapshot(vault, signal, undefined, request.kind === 'consolidate');
    const { repairProjectLinks, retargetProjectAttachments } = await import('./vault-change-links');
    signal?.throwIfAborted();
    if (request.kind === 'repair') return { title: t('Repair links'), request, vault,
      updates: repairProjectLinks(snapshot, request.source, request.destination, request.fragment) };

    const { verifyAttachmentCopies } = await import('./vault-change-attachments');
    const fingerprint = await verifyAttachmentCopies(vault, snapshot.entries, request.keep, request.copies, signal);
    signal?.throwIfAborted();
    return { title: t('Consolidate attachments'), request, vault,
      updates: retargetProjectAttachments(snapshot, new Map(request.copies.map((path) => [path, request.keep]))),
      archives: request.copies.map((path) => ({ path, fingerprint, keep: request.keep })),
    };
  }

  private async compositionEntries(vault: DesktopVault, signal?: AbortSignal) {
    const { entries, skippedFolders } = await vault.list(signal);
    if (skippedFolders) throw new Error(t('Some folders could not be read. Restore access to them so Lode can update links across the project.'));
    return entries;
  }

  private async commitExtraction(vault: DesktopVault, entries: VaultEntry[], plan: Pick<NoteComposition, 'rewrite'>,
    originals: Map<string, string>, destinations: { path: string; markdown: string }[]) {
    const affected = entries.filter(({ kind }) => kind === 'note');
    const updates: LinkUpdate[] = [];
    for (let offset = 0; offset < affected.length; offset += 8) {
      const batch = await Promise.all(affected.slice(offset, offset + 8).map(async ({ path }) => {
        const original = originals.get(path);
        const previous = original ?? await vault.readNote(path).catch((error) => { throw new Error(t("Could not check links in “{path}”. {reason}", { path, reason: message(error) })); });
        const text = original === undefined ? previous : editorText(previous);
        const rewritten = plan.rewrite(text, path);
        const markdown = rewritten === text ? previous : original === undefined ? rewritten : diskText(rewritten, previous);
        return { path, previous, markdown };
      }));
      updates.push(...batch.filter(({ previous, markdown }) => previous !== markdown));
    }
    const source = updates.findIndex(({ path }) => originals.has(path));
    if (source >= 0) updates.push(...updates.splice(source, 1));
    for (const { path, previous } of updates) originals.set(path, previous);

    try {
      await writeNoteComposition(vault, { destinations, create: true, createParents: false, updates, originals }, (path, text) =>
        this.saveRecovery(vault, path, [{ kind: 'previous', text }]));
    } catch (error) {
      try {
        const current = await vault.list();
        this.entries = this.withUnreadableEntries(current.entries, current.unreadableFolders);
        await this.refreshDocuments(vault);
        this.clearNoteIndex();
        this.startIndex(vault, current.skippedFolders);
      } catch { /* The next vault refresh can reconcile the files. */ }
      throw error;
    }

    this.entries = [...entries, ...destinations.map(({ path }): VaultEntry => ({ path, kind: 'note',
      syncItem: vault instanceof MobileSyncVault ? vault.itemAt(path) : undefined }))];
    for (const { path, markdown } of destinations) {
      this.indexNote(path, markdown);
      this.onPluginEvent?.(vault, { type: 'file-create', path, kind: 'note' });
    }
    for (const { path, markdown, previous } of updates) {
      const document = this.documents.get(path);
      if (document && !document.matchesDisk(markdown)) document.applyFileChange(path, markdown);
      this.indexNote(path, markdown);
      this.reportPluginNoteChange(vault, path, previous, markdown);
    }
    const paths = new Set(this.notes.map(({ path }) => path));
    for (const path of this.index.keys()) if (!paths.has(path)) this.removeIndexedNote(path);
    this.startIndex(vault, 0);
  }

  async exclusiveAttachments(owner: string, vault: DesktopVault, saved?: ProjectText[], signal?: AbortSignal) {
    const { entries, skippedFolders } = await vault.list(signal, { includeIgnored: true });
    if (skippedFolders) throw new Error(t('Some folders could not be read. Restore access to them so Lode can update links across the project.'));
    const texts = new Map(saved?.map(({ path, previous }) => [path, previous]));
    const files = entries.filter(entry => entry.kind !== 'folder' && !vault.projectIgnore?.(entry.path, entry.kind));
    const visible = new Set(files.filter(entry => entry.kind === 'attachment').map(entry => entry.path));
    const resolver = new LinkResolver(files.map(entry => entry.path));
    const candidates = new Set<string>();
    const references = (source: string) => withMarkdownSyntax(this.pluginMarkdownSyntax, () => noteAttachmentReferences(source).links);
    const linksFor = async (path: string) => {
      const source = texts.get(path) ?? this.documents.get(path)?.draft ?? await vault.readNote(path);
      return source.includes('[') || source.includes('cover') ? references(source) : [];
    };
    for (const link of await linksFor(owner)) {
      const path = resolver.resolve(owner, link);
      if (path && visible.has(path) && !isCanvas(path) && !isBase(path)) candidates.add(path);
    }
    for (const { path, kind } of entries) {
      signal?.throwIfAborted();
      if (!candidates.size) break;
      if (path === owner || kind === 'folder') continue;
      if (kind !== 'note' && !isCanvas(path)) continue;
      const links = [];
      if (kind === 'note') links.push(...await linksFor(path));
      else {
        const raw = await vault.readAttachmentWithin(path, canvasByteLimit, signal);
        const canvas = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw));
        for (const node of canvas.nodes ?? []) {
          candidates.delete(node.file);
          candidates.delete(node.background);
          if (typeof node.text === 'string') links.push(...references(node.text));
        }
      }
      for (const link of links) {
        const target = resolver.resolve(path, link);
        if (target) candidates.delete(target);
      }
    }
    return candidates;
  }

  async relocateFiles(requested: ReadonlyMap<string, string>, createArchive = false,
    plugin?: { kind: VaultEntry['kind']; active: () => boolean; journal?: boolean; expectedSource?: string },
    onRelocated?: (paths: ReadonlyMap<string, string>) => void, backgroundPreparation = false, attachmentOwner?: string) {
    const updateLinks = Boolean(plugin || attachmentOwner) || this.linkSettings.updateLinks;
    if (!this.vault) {
      if (this.busy) throw new Error(t('Wait for the current project operation to finish.'));
      this.busy = this.managingFiles = true;
      try {
        if (backgroundPreparation) await new Promise((resolve) => setTimeout(resolve, 0));
        if (!(await this.flush())) throw new Error(t('Save your sample notes before moving files.'));
        const entries = loadSampleProject();
        const { paths } = planRelocation(entries, requested);
        if (!paths.size) return { paths, updated: 0 };
        const notes = entries.flatMap((entry) => entry.kind === 'note' ? [{ path: entry.path, previous: entry.markdown }] : []);
        const rewrite = updateLinks ? await this.relocationLinkRewriter(notes.map(({ path }) => path), notes, paths) : undefined;
        let updated = 0;
        saveSampleProject(entries.map((entry) => {
          const path = paths.get(entry.path) ?? entry.path;
          if (entry.kind === 'folder') return { ...entry, path };
          const markdown = rewrite?.(entry.markdown, entry.path) ?? entry.markdown;
          if (markdown === entry.markdown) return { ...entry, path };
          updated++;
          return { ...entry, path, markdown, modifiedAt: Date.now() };
        }));
        const relocated = this.syncSamples(true);
        onRelocated?.(relocated);
        return { paths: relocated, updated };
      } finally {
        this.busy = this.managingFiles = false;
      }
    }
    const relocate = async (vault: DesktopVault, prepareToWrite: () => Promise<void>) => {
      const check = () => {
        if (plugin && !plugin.active()) throw new Error(t('Project access is no longer active.'));
      };
      if (plugin) for (const [path, destination] of requested) {
        await vault.checkPluginPath(path, plugin.kind, 'exists', plugin.active);
        await vault.checkPluginPath(destination, plugin.kind, 'new', plugin.active);
      }
      const { entries, skippedFolders } = await vault.list();
      if (vault instanceof MobileSyncVault) {
        const current = new Map(entries.map(({ path, syncItem }) => [path, syncItem]));
        for (const { path, syncItem } of this.entries) {
          if (syncItem && requested.has(path) && current.get(path) !== syncItem) {
            throw new Error(t('A selected synced file changed paths. Refresh the project and select it again.'));
          }
        }
      }
      if (createArchive) {
        if (entries.some(({ path }) => path.toLowerCase() === projectArchiveFolder.toLowerCase())) {
          throw new Error(t('The Archive path changed. Review the destinations again.'));
        }
        entries.push({ path: projectArchiveFolder, kind: 'folder' });
      }
      const { moves, paths } = planRelocation(entries, requested);
      if (!moves.length) return { paths, updated: 0 };
      if (skippedFolders) throw new Error(t('Some folders could not be read. Restore access to them so Lode can update links across the project.'));

      const files = entries.filter(({ kind }) => kind !== 'folder').map(({ path }) => path);
      const notes = entries.filter(({ kind }) => kind === 'note');
      const directNotes = new Set(moves.filter(({ kind }) => kind === 'note').map(({ from }) => from));
      const noteTexts = await this.readLinkNotes(vault, updateLinks ? notes : notes.filter(({ path }) => paths.has(path)));
      if (attachmentOwner) {
        const exclusive = await this.exclusiveAttachments(attachmentOwner, vault, noteTexts);
        if (moves.some(move => move.from !== attachmentOwner && !exclusive.has(move.from))) {
          throw new Error(t('Attachment links changed. Reopen the move dialog to review the files.'));
        }
      }
      const planLinks = () => this.noteAnalysis.relocate(files, noteTexts, paths, this.pluginMarkdownSyntax);
      let rewritten = backgroundPreparation && updateLinks ? await planLinks() : undefined;
      if (backgroundPreparation) {
        await prepareToWrite();
        // Autosave can change open notes while the background plan is running. Recheck them before writing.
        const changed = await Promise.all(noteTexts.filter(({ path, previous }) => {
          const document = this.documents.get(path);
          return document && !document.matchesDisk(previous);
        }).map(async (note) => {
          const current = await vault.readNote(note.path);
          if (current === note.previous) return false;
          note.previous = current;
          return true;
        }));
        if (updateLinks && changed.some(Boolean)) rewritten = await planLinks();
      }
      const rewrite = updateLinks && !rewritten ? await this.relocationLinkRewriter(files, noteTexts, paths) : undefined;
      const updates: LinkUpdate[] = [];
      const movedRaw = new Map<string, string>();
      const movedSizes = new Map<string, number>();
      const encoder = new TextEncoder();
      for (const { path, previous } of noteTexts) {
        const markdown = rewritten?.get(path) ?? rewrite?.(previous, path) ?? previous;
        const destination = paths.get(path);
        if (destination) {
          movedSizes.set(path, encoder.encode(markdown).byteLength);
          if (directNotes.has(path) || this.documents.has(path)) movedRaw.set(path, previous);
        }
        if (markdown !== previous) updates.push({ path: destination ?? path, previous, markdown });
      }

      const moveEntry = (move: VaultMove, undo = false) => {
        const from = undo ? move.to : move.from;
        const to = undo ? move.from : move.to;
        switch (move.kind) {
          case 'folder': return vault.renameFolder(from, to);
          case 'attachment': return vault.moveAttachment(from, to);
          case 'note': return vault.moveNote(from, to, movedRaw.get(move.from)!);
        }
      };
      if (vault instanceof MobileSyncVault && moves.every(({ kind }) => kind === 'note')) {
        const byDestination = new Map(updates.map((update) => [update.path, update]));
        const changes: SyncedNoteChange[] = [];
        for (const { from, to } of moves) {
          const previous = movedRaw.get(from)!;
          const update = byDestination.get(to);
          changes.push({ path: from, previous, destination: to, markdown: update?.markdown ?? previous });
          byDestination.delete(to);
        }
        for (const { path, previous, markdown } of byDestination.values()) {
          changes.push({ path, previous, destination: path, markdown });
        }
        check();
        const title = moves.length === 1 ? t("Move {name}", { name: fileName(moves[0].from) }) : t("Move {count} notes", { count: moves.length });
        await vault.changeNotes(encoder.encode(title).length <= 240 ? title : t('Move note'), changes);
        const displayed = await this.reloadProjectFiles(vault);
        onRelocated?.(displayed);
        return { paths: displayed, updated: updates.length };
      }
      if (plugin?.journal) {
        if (moves.length !== 1 || createArchive) throw new Error(t('Move one project entry at a time.'));
        const [move] = moves;
        const fingerprint = move.kind === 'attachment' ? await vault.attachmentIdentity(move.from) : undefined;
        const expected = plugin.expectedSource;
        const raw = movedRaw.get(move.from);
        if (expected !== undefined && expected !== (raw === undefined ? fingerprint : editorText(raw))) {
          throw new Error(t('The file changed after the preview. Request a new proposal.'));
        }
        await this.commitVaultChange(vault, { title: t("Move {path}", { path: move.from }), updates,
          relocation: { ...move, paths: [...paths.keys()], note: raw, fingerprint } }, check);
        onRelocated?.(paths);
        return { paths, updated: updates.length };
      }
      const moved = new Set<VaultMove>();
      const applied: LinkUpdate[] = [];
      let archiveCreated = false;
      try {
        if (createArchive) {
          await vault.createFolder(projectArchiveFolder);
          archiveCreated = true;
        }
        for (const move of moves) {
          check();
          await moveEntry(move);
          moved.add(move);
        }
        for (const update of updates) {
          await vault.save(update.path, update.previous, update.markdown, check);
          applied.push(update);
        }
      } catch (error) {
        const changedFiles = moved.size > 0 || applied.length > 0;
        const restoreErrors = new Set<string>();
        for (const update of applied.reverse()) {
          try { await vault.save(update.path, update.markdown, update.previous); }
          catch { restoreErrors.add(update.path); }
        }
        for (const move of [...moved].reverse()) {
          try {
            await moveEntry(move, true);
            moved.delete(move);
          } catch { restoreErrors.add(move.to); }
        }
        if (archiveCreated && !moved.size) {
          try { await vault.removeEmptyFolder(projectArchiveFolder); }
          catch { restoreErrors.add(projectArchiveFolder); }
        }
        if (!restoreErrors.size) {
          const explanation = changedFiles ? t('The move was rolled back.') : t('Could not complete the move.');
          throw new Error(`${explanation} ${message(error)}`);
        }

        const movedRoots = new Set([...moved].map(({ from }) => from));
        const movedFolders = [...moved].filter(({ kind }) => kind === 'folder');
        const remainingPaths = new Map([...paths].filter(([path]) => movedRoots.has(path) || movedFolders.some(({ from }) => pathInFolder(path, from))));
        const current = await vault.list().catch(() => undefined);
        if (current) {
          this.entries = current.entries;
          for (const [path, destination] of remainingPaths) {
            const raw = movedRaw.get(path);
            if (raw !== undefined) this.retargetDocument(path, destination, raw);
          }
        }
        onRelocated?.(remainingPaths);
        if (current) try {
          await this.refreshDocuments(vault);
          this.clearNoteIndex();
          this.startIndex(vault, current.skippedFolders);
        } catch { /* The next refresh can reconcile the on-disk state. */ }
        throw new RelocationError(t('Could not restore these files after the move: {files}. {reason}', { files: [...restoreErrors].join(', '), reason: message(error) }), remainingPaths);
      }

      if (movedSizes.size) await this.queueRecovery(async () => {
        for (const [path, bytes] of movedSizes) {
          const destination = paths.get(path)!;
          await this.recovery.moveBackups(vault.root, path, destination);
          await this.recovery.trimBackups(vault.root, destination, this.backupSettings[backupTier(bytes)].copies);
        }
      }).catch((error) => {
        this.error = t('Could not move automatic backup history. {reason}', { reason: message(error) });
      });
      this.entries = entries.map((entry) => paths.has(entry.path) ? { ...entry, path: paths.get(entry.path)! } : entry);
      for (const [path, destination] of paths) {
        this.forgetFileMetadata(path);
        this.forgetFileMetadata(destination);
      }
      const updatedText = new Map(updates.map(({ path, markdown }) => [path, markdown]));
      for (const [path, raw] of movedRaw) {
        const destination = paths.get(path)!;
        this.retargetDocument(path, destination, updatedText.get(destination) ?? raw);
      }
      for (const { path, markdown } of updates) {
        const document = this.documents.get(path);
        if (document && document.draft !== editorText(markdown)) document.applyFileChange(path, markdown, { preserveEditor: true });
      }
      // Publish the moved documents and their open tabs in the same update.
      if (vault instanceof MobileSyncVault) {
        const projected = await this.reloadProjectFiles(vault);
        for (const [from, to] of paths) {
          paths.set(from, projected.get(to) ?? to);
          projected.delete(to);
        }
        for (const [from, to] of projected) paths.set(from, to);
      } else if (backgroundPreparation) {
        this.pruneFileCaches(new Map(this.entries.map(({ path, kind }) => [path, kind])));
        for (const { path } of updates) {
          this.removeIndexedNote(path);
          this.forgetFileMetadata(path);
        }
        this.startIndex(vault, 0, true);
      } else {
        this.clearNoteIndex();
        this.startIndex(vault, 0);
      }
      onRelocated?.(paths);
      for (const { path } of notes) {
        const destination = paths.get(path);
        if (destination) this.onPluginEvent?.(vault, { type: 'note-rename', previousPath: path, path: destination });
      }
      for (const { path, kind } of entries) {
        const destination = paths.get(path);
        if (destination && kind !== 'note') this.onPluginFileChange?.(vault, { operation: 'move', previousPath: path, path: destination, kind });
      }
      for (const { path, previous, markdown } of updates) this.reportPluginNoteChange(vault, path, previous, markdown);
      return { paths, updated: updates.length };
    };
    return this.manageVaultChange(relocate, backgroundPreparation);
  }

  private async relocationLinkRewriter(files: string[], notes: readonly ProjectText[], paths: ReadonlyMap<string, string>) {
    const { projectRelocationRewriter } = await import('./note-relocation');
    return projectRelocationRewriter(files, notes, paths);
  }

  private retargetDocument(path: string, destination: string, raw: string) {
    const document = this.documents.get(path);
    if (!document) return;
    this.documents.delete(path);
    document.applyFileChange(destination, raw, { preserveEditor: true });
    this.documents.set(destination, document);
  }

  async trashNote(path: string) {
    return this.manageNote(path, async (vault) => {
      await vault.trashNote(path, await vault.readNote(path));
      this.entries = this.entries.filter((entry) => entry.path !== path);
      this.forgetFileMetadata(path);
      this.removeIndexedNote(path);
      this.removeDocument(path);
      if (this.indexing) this.startIndex(vault, this.indexMisses);
      this.onPluginEvent?.(vault, { type: 'note-trash', path });
    });
  }

  removedAttachmentLinks(path: string, before: string, after: string) {
    if (before === after || !before.includes('[') || !this.entries.some(({ kind }) => kind === 'attachment')) return [];
    const resolver = this.resolver;
    const destinations = (source: string) => noteAttachmentReferences(source).links.flatMap((link) => {
      const destination = resolver.resolve(path, link);
      return destination && !isMarkdown(destination) ? [destination] : [];
    });
    const previous = new Set(destinations(before));
    if (previous.size) for (const destination of destinations(after)) previous.delete(destination);
    return [...previous];
  }

  async unusedAttachments(vault: DesktopVault, paths: readonly string[], signal?: AbortSignal) {
    const [snapshot, { inspectProjectLinks }] = await Promise.all([
      this.vaultLinkSnapshot(vault, signal, undefined, true), import('./vault-change-links'),
    ]);
    signal?.throwIfAborted();
    const { referenced } = inspectProjectLinks(snapshot);
    const attachments = new Set(snapshot.entries.filter(({ kind }) => kind === 'attachment').map(({ path }) => path));
    return paths.filter((path) => attachments.has(path) && !referenced.has(path));
  }

  async trashAttachments(expected: DesktopVault, paths: readonly string[], onlyUnused: boolean) {
    return this.manageVaultChange(async (vault) => {
      if (vault !== expected) throw new Error(t('The active project changed. Review the attachments again.'));
      if (vault.synced) {
        if (paths.length !== 1 || onlyUnused) throw new Error(t('Delete one synced attachment at a time from the file list.'));
        await vault.trashSyncedAttachment(paths[0]);
        this.entries = this.entries.filter(({ path }) => path !== paths[0]);
        return;
      }
      const archives: VaultArchive[] = [];
      for (const path of paths) archives.push({ path, fingerprint: await vault.attachmentIdentity(path) });
      if (onlyUnused && (await this.unusedAttachments(vault, paths)).length !== paths.length) {
        throw new Error(t('Attachment links changed. Review the attachments again before moving them to Trash.'));
      }
      await this.commitVaultChange(vault, { title: paths.length === 1 ? t("Trash {path}", { path: paths[0] }) : t('Trash unused attachments'), updates: [], archives });
    });
  }

  async restoreFromTrash(expected: DesktopVault, stored: string, destination: string, folderOrigin?: string) {
    return this.manageVaultChange(async (vault) => {
      if (vault !== expected) throw new Error(t('The active project changed. Reopen Lode Trash.'));
      if (folderOrigin) {
        const archive = { path: destination, children: await vault.changeFolderSnapshot(stored), originalPath: folderOrigin };
        await this.commitVaultChange(vault, { title: t('Restore {path}', { path: destination }), updates: [], archives: [archive] }, undefined, stored);
        return;
      }
      const history = await this.recovery.vaultChanges(vault.root);
      if (history.pending) throw new Error(t('Use Undo last project change to recover the interrupted operation first.'));
      await vault.restoreTrash(stored, destination);
      this.addImportedFile(destination);
      this.onPluginEvent?.(vault, { type: 'file-restore', path: destination, kind: isMarkdown(destination) ? 'note' : 'attachment' });
      this.startIndex(vault, this.indexMisses);
    });
  }

  private async snapshotTrashEntry(vault: DesktopVault, path: string, kind: VaultEntry['kind']): Promise<VaultArchive> {
    if (kind === 'folder') return { path, children: await vault.changeFolderSnapshot(path) };
    if (kind === 'note') return { path, text: await vault.readNote(path) };
    return { path, fingerprint: await vault.attachmentIdentity(path) };
  }

  async trashEntries(expected: DesktopVault, entries: readonly VaultEntry[]) {
    return this.manageVaultChange(async (vault) => {
      if (vault !== expected) throw new Error(t('The active project changed. Select the items again.'));
      const archives: VaultArchive[] = [];
      for (const { path, kind } of entries) archives.push(await this.snapshotTrashEntry(vault, path, kind));
      if (archives.length) await this.commitVaultChange(vault, { title: t('Trash selected items'), updates: [], archives });
    });
  }

  async trashPluginEntry(path: string, kind: VaultEntry['kind'], active: () => boolean) {
    return this.manageVaultChange(async (vault) => {
      await vault.checkPluginPath(path, kind, 'exists', active);
      const archive = await this.snapshotTrashEntry(vault, path, kind);
      const recorded = await this.commitVaultChange(vault, { title: t("Trash {path}", { path }), updates: [], archives: [archive] }, () => {
        if (!active()) throw new Error(t('Project access is no longer active.'));
      });
      return recorded.archives[0].stored.split('/')[1];
    });
  }

  async restorePluginEntry(id: string, authorize: (kind: VaultEntry['kind']) => boolean, destination?: string) {
    return this.manageVaultChange(async (vault) => {
      const item = (await vault.listTrash(true)).find(({ stored, original }) => original && stored.split('/')[1] === id);
      if (!item?.original) throw new Error(t('This project trash entry is unavailable.'));
      const path = destination ?? item.original;
      const kind = item.folder ? 'folder' : isMarkdown(item.original) ? 'note' : 'attachment';
      const active = () => authorize(kind);
      await vault.checkPluginPath(path, kind, 'new', active);
      const archive = kind === 'note' ? { path, text: await vault.readChangeText(item.stored) }
        : kind === 'folder' ? { path, children: await vault.changeFolderSnapshot(item.stored) } : { path, fingerprint: await vault.attachmentIdentity(item.stored) };
      await this.commitVaultChange(vault, { title: t("Restore {path}", { path }), updates: [], archives: [{ ...archive, originalPath: item.original }] }, () => {
        if (!active()) throw new Error(t('Project access is no longer active.'));
      }, item.stored);
      return path;
    });
  }

  async createTagPage(input: string) {
    const name = tagName(input);
    if (!name) throw new Error(t('Choose a valid tag.'));
    return this.manageFiles(async (vault) => {
      if (this.indexing) throw new Error(t('Wait for project indexing to finish before creating a tag page.'));
      const existing = this.tagBranches.get(tagKey(name))?.pages[0];
      if (existing) return existing;
      const stem = `Tag - ${[...name.replaceAll('/', ' - ')].slice(0, 58).join('').trimEnd()}`;
      const { entries } = await vault.list();
      const taken = new Set(entries.map(({ path }) => path.toLowerCase()));
      let path = newNotePath(stem);
      for (let copy = 2; taken.has(path.toLowerCase()); copy++) path = newNotePath(`${stem} (${copy})`);
      const markdown = this.newNoteMarkdown();
      const tagged = markdown
        ? setNoteProperty(markdown, 'aliases', { type: 'list', input: `#${name}` }, this.newNoteFrontmatter.fields.includes('aliases'))
        : `---\naliases:\n  - ${JSON.stringify(`#${name}`)}\n---\n\n`;
      await this.createInVault(vault, path, tagged);
      return path;
    });
  }

  async renameTags(moves: readonly TagMove[], confirmed: readonly string[] = []) {
    const normalized = moves.map(({ from, to }) => {
      const current = tagName(from), destination = tagName(to);
      if (!current || !destination) throw new Error(t('Use letters, numbers, underscores, hyphens, and slashes, with at least one letter.'));
      return { from: current, to: destination };
    });
    return this.manageFiles(async (vault) => {
      const { entries, skippedFolders } = await vault.list();
      if (skippedFolders) throw new Error(t('Some project folders could not be read. Restore access before renaming tags.'));
      const { renameTagBranches } = await import('./note-tag-rename');
      const rename = renameTagBranches(normalized);
      const notes = entries.filter(({ kind }) => kind === 'note');
      const updates: LinkUpdate[] = [];
      const stale: { path: string; source: string }[] = [];
      let skippedHeaders = 0;
      for (let offset = 0; offset < notes.length; offset += 8) {
        const batch = await Promise.all(notes.slice(offset, offset + 8).map(async ({ path }) => {
          const previous = await vault.readNote(path).catch((error) => { throw new Error(t('Could not read “{path}”. {reason}', { path, reason: message(error) })); });
          return { path, previous, ...rename.update(previous) };
        }));
        for (const { path, previous, markdown, skippedHeader } of batch) {
          if (skippedHeader) skippedHeaders++;
          if (markdown !== previous) updates.push({ path, previous, markdown });
          else {
            const entry = this.index.get(path);
            if (entry && [...entry.tags, ...entry.tagAliases].some((name) => rename.move(name) !== undefined)) {
              stale.push({ path, source: previous });
            }
          }
        }
      }

      const collisions = rename.collisions();
      if (collisions.some((name) => !confirmed.includes(name))) return { kind: 'merge' as const, collisions };

      if (updates.length) await this.writeExistingNoteUpdates(vault, updates);
      this.entries = entries;
      for (const { path, source } of stale) this.indexNote(path, source);
      this.publishNoteUpdates(vault, updates);
      const files = new Set(notes.map(({ path }) => path));
      for (const path of this.index.keys()) if (!files.has(path)) this.removeIndexedNote(path);
      this.startIndex(vault, 0);
      return { kind: 'renamed' as const, updated: updates.length, skippedHeaders };
    });
  }

  pluginContext(granted: readonly PluginPermission[], open: (path: string) => Promise<void>): CommandContext;
  pluginContext(granted: readonly PluginPermission[], open: (path: string) => Promise<void>, scope: PluginScope):
    { notes: CommunityNoteOperations; attachments: Pick<PluginAttachmentOperations, 'page' | 'read'> };
  pluginContext(granted: readonly PluginPermission[], open: (path: string) => Promise<void>, scope?: PluginScope) {
    const scopedVault = this.vault;
    const check = (permission: PluginPermission) => {
      if (!scopedVault || this.vault !== scopedVault || !granted.includes(permission) || (scope && !scope.active())) {
        throw new Error(t("This operation needs {permission} in the current project.", { permission }));
      }
      return scopedVault;
    };
    const limit = 256 * 1024;
    const notes: NoteOperations = {
      list: async () => {
        check('vault:read');
        if (scope && this.notes.length > 5000) throw new Error(t('This project contains too many notes for the plugin list limit.'));
        return this.notes.map(({ path }) => ({ path, title: noteTitle(path) }));
      },
      read: async (path) => {
        const vault = check('vault:read');
        if (scope) {
          await vault.checkPluginNotePath(path, false, scope.active);
          check('vault:read');
          const draft = this.documents.get(path)?.draft;
          const markdown = draft ?? await (scope.trusted ? vault.readNote(path) : vault.readNoteWithin(path, limit, scope.signal));
          check('vault:read');
          if (markdown === undefined || (!scope.trusted && new TextEncoder().encode(markdown).length > limit)) {
            throw new Error(t('The note exceeds the plugin read limit.'));
          }
          return markdown;
        }
        return this.documents.get(path)?.draft ?? vault.readNote(path);
      },
      create: async (path, markdown) => {
        check('vault:write');
        if (scope) return this.manageFiles(async (vault) => {
          check('vault:write');
          await vault.checkPluginNotePath(path, true, scope.active);
          check('vault:write');
          return this.createInVault(vault, path, markdown, { updateLinks: false });
        });
        return this.createNote(path, markdown);
      },
      open: async (path) => {
        const vault = check('vault:read');
        if (scope) await vault.checkPluginNotePath(path, false, scope.active);
        check('vault:read');
        await open(path);
      },
    };
    if (!scope) return { notes };
    const { active, signal } = scope;
    const communityNotes: CommunityNoteOperations = {
      ...notes,
      page: async (offset = 0, size = 100) => {
        check('vault:read');
        return this.notes.slice(offset, offset + size).map(({ path }) => ({ path, title: noteTitle(path) }));
      },
      search: async (query) => {
        check('vault:read');
        return this.search(query).map(({ path, title }) => ({ path, title }));
      },
      searchPage: async (input = {}) => {
        check('vault:read');
        const options = pluginSearchOptions(input);
        const corpus = this.searchCorpus.filter(({ path, canvas, passages }) => isMarkdown(path) && !canvas && !passages);
        const page = await this.pluginSearch.run(corpus, { ...options, sort: 'relevance', excludedFolders: [] }, signal);
        check('vault:read');
        const next = options.offset + page.results.length;
        return {
          total: page.paths.length,
          nextOffset: next < page.paths.length ? next : null,
          indexing: this.indexing,
          skipped: this.indexMisses,
          results: page.results.map(({ path, score, matches, moreMatches }) => ({
            path, title: noteTitle(path), score, moreMatches: moreMatches || matches.length > 8,
            matches: matches.slice(0, 8).map(({ from, to, line, before, text, after }) => ({ from, to, line, before, text, after })),
          })),
        };
      },
      metadata: async (path) => {
        const source = editorText(await notes.read(path));
        const positions = await pluginMetadataPositions(source, path, this.resolver);
        check('vault:read');
        return { ...pluginNoteMetadata(source), positions };
      },
      resolveLink: async (path, target, wiki = true) => {
        const vault = check('vault:read');
        if (path !== '') {
          await vault.checkPluginNotePath(path, false, active);
          check('vault:read');
        }
        return pluginLinkDestination(this.resolver, path, target, wiki);
      },
      readFrontmatter: async (path) => {
        const expected = await notes.read(path);
        return { expected, data: readStructuredFrontmatter(expected) };
      },
      updateFrontmatter: async (path, expected, data) => {
        const allowed = () => { check('vault:modify'); };
        allowed();
        await this.manageVaultChange(async (vault) => {
          allowed();
          await vault.checkPluginNotePath(path, false, active);
          const raw = await vault.readNoteWithin(path, limit, signal);
          allowed();
          if (raw === undefined) throw new Error(t('The note exceeds the plugin update limit.'));
          if (editorText(raw) !== editorText(expected)) throw new Error(t('The note changed. Read it again before updating.'));
          const markdown = updateStructuredFrontmatter(raw, data);
          if (new TextEncoder().encode(markdown).length > limit) throw new Error(t('The result exceeds the plugin update limit.'));
          if (markdown !== raw) await this.commitVaultChange(vault, {
            title: t('Plugin frontmatter edit'), updates: [{ path, previous: raw, markdown }],
          }, allowed);
        });
      },
      graph: async (path) => {
        const vault = check('vault:read');
        await vault.checkPluginNotePath(path, false, active);
        check('vault:read');
        const graph = await this.localGraph(path, signal);
        check('vault:read');
        return graph;
      },
      update: async (path, expected, markdown) => {
        check('vault:modify');
        await this.manageNote(path, async (vault) => {
          check('vault:modify');
          await vault.checkPluginNotePath(path, false, active);
          const raw = await (scope.trusted ? vault.readNote(path) : vault.readNoteWithin(path, limit, signal));
          check('vault:modify');
          if (raw === undefined) throw new Error(t('The note exceeds the plugin update limit.'));
          if (editorText(raw) !== editorText(expected)) throw new Error(t('The note changed. Read it again before updating.'));
          const source = editorText(markdown);
          if (source !== editorText(raw)) {
            await this.commitStoredNote(vault, path, raw, diskText(source, raw), () => { check('vault:modify'); });
          }
        });
      },
      updateProperties: (path, expected, properties) => communityNotes.editBatch([{ path, expected, properties }]),
      editBatch: async (edits) => {
        check('vault:modify');
        const batch = pluginBatchEdits(edits);
        const allowed = () => { check('vault:modify'); };
        await this.manageVaultChange(async (vault) => {
          const updates: VaultChange['updates'] = [];
          for (const { path, expected, markdown, changes } of batch) {
            allowed();
            await vault.checkPluginNotePath(path, false, active);
            const raw = await vault.readNoteWithin(path, limit, signal);
            allowed();
            if (raw === undefined) throw new Error(t('The note exceeds the plugin update limit.'));
            if (editorText(raw) !== editorText(expected)) throw new Error(t("“{path}” changed. Read it again before updating.", { path }));
            const next = changes ? applyPluginProperties(raw, changes) : diskText(editorText(markdown!), raw);
            if (new TextEncoder().encode(next).length > limit) throw new Error(t('The result exceeds the plugin update limit.'));
            if (editorText(next) !== editorText(raw)) updates.push({ path, previous: raw, markdown: next });
          }
          if (updates.length) await this.commitVaultChange(vault, { title: t('Plugin batch edit'), updates }, allowed);
        });
      },
    };
    const attachments: Pick<PluginAttachmentOperations, 'page' | 'read'> = {
      page: async (offset = 0, size = 100) => {
        check('attachments:read');
        return this.entries.filter(({ kind }) => kind === 'attachment').slice(offset, offset + size).map(({ path }) => ({ path }));
      },
      read: async (path) => {
        const permission = 'attachments:read';
        const vault = check(permission);
        if (!this.entries.some((entry) => entry.path === path && entry.kind === 'attachment')) {
          throw new Error(t('Choose an attachment in the current project.'));
        }
        const bytes = await vault.readAttachmentWithin(path, 512 * 1024, signal);
        check(permission);
        return pluginBase64(bytes);
      },
    };
    return { notes: communityNotes, attachments };
  }

  async searchAiAttachments(term: string, folder: string | undefined, signal: AbortSignal) {
    const corpus = this.searchCorpusSnapshot.filter(({ path, passages }) => /\.(?:pdf|srt|vtt)$/iu.test(path)
      && (!folder || pathInFolder(path, folder)) && passages?.length);
    const { results } = await this.pluginSearch.run(corpus, { query: `content:${quoteSearchTerm(term)}`,
      matchCase: false, sort: 'relevance', excludedFolders: [], limit: 5, offset: 0 }, signal);
    return results;
  }

  async pluginSearchPage(input: PluginSearchOptions, signal: AbortSignal, attachmentAccess: boolean): Promise<PluginSearchPage> {
    const options = pluginSearchOptions(input);
    const scope = input.scope ?? 'notes';
    if (!['notes', 'attachments', 'all'].includes(scope)) throw new Error(t('Unknown search scope.'));
    if (scope !== 'notes' && !attachmentAccess) throw new Error(t('Attachment search requires attachments:read.'));
    const corpus = this.searchCorpus.filter(({ path, canvas, passages }) => !canvas &&
      (isMarkdown(path) ? scope !== 'attachments' : scope !== 'notes' && Boolean(passages?.length)));
    const page = await this.pluginSearch.run(corpus, { ...options, sort: 'relevance', excludedFolders: [] }, signal);
    const next = options.offset + page.results.length;
    const includesAttachments = scope !== 'notes';
    return { total: page.paths.length, nextOffset: next < page.paths.length ? next : null,
      indexing: this.indexing || includesAttachments && this.searchAttachmentsPending,
      skipped: this.indexMisses + (includesAttachments ? this.attachmentIndexMisses : 0),
      results: page.results.map(({ path, score, matches, moreMatches }) => ({
        path, title: isMarkdown(path) ? noteTitle(path) : fileName(path), kind: isMarkdown(path) ? 'note' : 'attachment',
        score, moreMatches: moreMatches || matches.length > 8,
        matches: matches.slice(0, 8).map(({ from, to, line, before, text, after, location }) => ({ from, to, line, before, text, after, location })),
      })) };
  }
}

export function pluginBase64(bytes: Uint8Array) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 8192) binary += String.fromCharCode(...bytes.subarray(offset, offset + 8192));
  return btoa(binary);
}

export { message };
