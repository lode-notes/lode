<script lang="ts">
  import { onMount, tick, untrack } from 'svelte';
  import { invoke, isTauri } from '@tauri-apps/api/core';
  import { listen } from '@tauri-apps/api/event';
  import { join } from '@tauri-apps/api/path';
  import { getCurrentWindow } from '@tauri-apps/api/window';
  import { confirm } from '@tauri-apps/plugin-dialog';
  import { openUrl } from '@tauri-apps/plugin-opener';
  import ArrowRight from '@lucide/svelte/icons/arrow-right';
  import ArrowLeftRight from '@lucide/svelte/icons/arrow-left-right';
  import BookOpen from '@lucide/svelte/icons/book-open';
  import Mic from '@lucide/svelte/icons/mic';
  import BookmarkIcon from '@lucide/svelte/icons/bookmark';
  import CalendarDays from '@lucide/svelte/icons/calendar-days';
  import ChevronLeft from '@lucide/svelte/icons/chevron-left';
  import ChevronRight from '@lucide/svelte/icons/chevron-right';
  import CircleCheck from '@lucide/svelte/icons/circle-check';
  import ClipboardPaste from '@lucide/svelte/icons/clipboard-paste';
  import CodeXml from '@lucide/svelte/icons/code-xml';
  import Command from '@lucide/svelte/icons/command';
  import Compass from '@lucide/svelte/icons/compass';
  import Paperclip from '@lucide/svelte/icons/paperclip';
  import FileText from '@lucide/svelte/icons/file-text';
  import FolderOpen from '@lucide/svelte/icons/folder-open';
  import FolderPlus from '@lucide/svelte/icons/folder-plus';
  import Globe from '@lucide/svelte/icons/globe';
  import Copy from '@lucide/svelte/icons/copy';
  import ChartColumn from '@lucide/svelte/icons/chart-column';
  import Presentation from '@lucide/svelte/icons/presentation';
  import Printer from '@lucide/svelte/icons/printer';
  import EyeOff from '@lucide/svelte/icons/eye-off';
  import ExternalLink from '@lucide/svelte/icons/external-link';
  import History from '@lucide/svelte/icons/history';
  import Inbox from '@lucide/svelte/icons/inbox';
  import Layers from '@lucide/svelte/icons/layers';
  import Link2 from '@lucide/svelte/icons/link-2';
  import Maximize from '@lucide/svelte/icons/maximize';
  import Network from '@lucide/svelte/icons/network';
  import Merge from '@lucide/svelte/icons/merge';
  import Palette from '@lucide/svelte/icons/palette';
  import PanelLeft from '@lucide/svelte/icons/panel-left';
  import PanelRight from '@lucide/svelte/icons/panel-right';
  import PanelsTopLeft from '@lucide/svelte/icons/panels-top-left';
  import Pencil from '@lucide/svelte/icons/pencil';
  import ListTree from '@lucide/svelte/icons/list-tree';
  import List from '@lucide/svelte/icons/list';
  import Tag from '@lucide/svelte/icons/tag';
  import ListChecks from '@lucide/svelte/icons/list-checks';
  import Type from '@lucide/svelte/icons/type';
  import Save from '@lucide/svelte/icons/save';
  import Scissors from '@lucide/svelte/icons/scissors';
  import Settings from '@lucide/svelte/icons/settings';
  import GitBranch from '@lucide/svelte/icons/git-branch';
  import Columns2 from '@lucide/svelte/icons/columns-2';
  import Plus from '@lucide/svelte/icons/plus';
  import RefreshCw from '@lucide/svelte/icons/refresh-cw';
  import Search from '@lucide/svelte/icons/search';
  import SquareSplitHorizontal from '@lucide/svelte/icons/square-split-horizontal';
  import Trash2 from '@lucide/svelte/icons/trash-2';
  import X from '@lucide/svelte/icons/x';
  import PenLine from '@lucide/svelte/icons/pen-line';
  import type { AiScope, PasteContext, PluginModule } from '@lode/plugin-sdk';
  import { resolveAiScope, utf8Size } from './lib/ai-context';
  import Preview from './components/Preview.svelte';
  import SlidePresentation from './components/SlidePresentation.svelte';
  import GuidedTour from './components/GuidedTour.svelte';
  import Outline from './components/Outline.svelte';
  import ThemeSettings from './components/ThemeSettings.svelte';
  import CommandPalette from './components/CommandPalette.svelte';
  import ContextMenu from './components/ContextMenu.svelte';
  import BookmarksPanel from './components/BookmarksPanel.svelte';
  import FootnotesPanel from './components/FootnotesPanel.svelte';
  import VaultSearch from './components/VaultSearch.svelte';
  import VaultChangeReview from './components/VaultChangeReview.svelte';
  import BackupSettings from './components/BackupSettings.svelte';
  import LodeSyncSettings from './components/LodeSyncSettings.svelte';
  import LayoutSettings from './components/LayoutSettings.svelte';
  import KeyboardSettingsPanel from './components/KeyboardSettings.svelte';
  import SettingsWindow, { isSettingsPage } from './components/SettingsWindow.svelte';
  import CommunityPluginsPanel from './components/CommunityPlugins.svelte';
  import CommunityPanel from './components/CommunityPanel.svelte';
  import TemplateForm from './components/TemplateForm.svelte';
  import JournalCalendar from './components/JournalCalendar.svelte';
  import NoteTabs from './components/NoteTabs.svelte';
  import NoteAttachment from './components/NoteAttachment.svelte';
  import NoteProperties from './components/NoteProperties.svelte';
  import PdfImport from './components/PdfImport.svelte';
  import PdfProgressIndicator from './components/PdfProgress.svelte';
  import TagBrowser from './components/TagBrowser.svelte';
  import ResizeHandle from './components/ResizeHandle.svelte';
  import type { PaletteEntry, PaletteScope } from './lib/commands';
  import type { SlashQuery } from './lib/slash-menu';
  import { contextLink, loadContextMenuMode, pointerContext, saveContextMenuMode } from './lib/context-menu';
  import { dismissOnBackdrop } from './lib/dialog-backdrop';
  import { loadPerformanceSettings, normalizePerformanceSettings, savePerformanceSetting } from './lib/performance-settings';
  import type { PerformanceSetting } from './lib/performance-settings';
  import type { ContextAction, ContextMenuMode, ContextMenuRequest } from './lib/context-menu';
  import type { ExportLayout, ExportSource, PandocFormat, PandocInfo } from './lib/document-export';
  import { loadCaretPreferences, saveCaretPreferences } from './lib/editor-caret';
  import type { CaretPreferences } from './lib/editor-caret';
  import { bookmarkId, bookmarkLabel, bookmarksStorageKey, loadBookmarks, saveBookmarks } from './lib/bookmarks';
  import type { Bookmark, BookmarkGroup, BookmarkTarget } from './lib/bookmarks';
  import { detachedNoteToken, launchDetachedNote, readDetachedNote, reportDetachedNote } from './lib/detached-note';
  import { detailsTabs, dockOrder, dockWidths, explorerTabs, layoutPresets, loadLayout, readingWidths, saveLayout, sideLimits, splitLimits } from './lib/layout';
  import type { Layout, NoteView, Panel } from './lib/layout';
  import { eventChord, keyboardPlatform, loadKeyboard, saveKeyboard, shortcutLabel, shortcutMap } from './lib/keyboard';
  import type { KeyboardSettings } from './lib/keyboard';
  import { closeTab, cycleTab, notePane, openTab, openTabInPanes, openTabLimit, pinTab, pruneTabs, retargetTabList, retargetTabs, stepTab, toggleRecentTab } from './lib/note-tabs';
  import type { NotePane } from './lib/note-tabs';
  import { loadSavedWorkspaces, restoreWorkspace, writeSavedWorkspaces } from './lib/saved-workspaces';
  import type { SavedWorkspace } from './lib/saved-workspaces';
  import { decodeSettings, decodeTheme, encodeSettings, encodeTheme, exportSettingsFile, importSettingsFile, storeImportedTheme, storeSettings } from './lib/settings-transfer';
  import type { SettingsFileKind, SettingsSnapshot } from './lib/settings-transfer';
  import VaultTree from './components/VaultTree.svelte';
  import { Workspace, message, quickCapturePath } from './lib/workspace.svelte';
  import { attachmentFolder, transferAttachments } from './lib/attachments';
  import type { AttachmentInput, AttachmentLocation } from './lib/attachments';
  import type { AttachmentReport } from './lib/attachment-inspector';
  import { importPdfFile, isPdfFile, noPdfText, pdfImportDetails } from './lib/pdf-file';
  import type { PdfImportDetails } from './lib/pdf-file';
  import { installOcr, ocrCore, ocrModel, removeLegacyFastOcr, removeOcrDownloads } from './lib/ocr-assets';
  import { loadPdfOcr, ocrLanguages, savePdfOcr } from './lib/ocr-settings';
  import type { ManagedOcr, OcrLanguage, PdfOcrOptions } from './lib/ocr-settings';
  import type { PdfProgress } from './lib/pdf-file';
  import { recordAudio } from './lib/audio-recording';
  import type { AudioRecording } from './lib/audio-recording';
  import type { MaintenanceChange, NoteDocument } from './lib/workspace.svelte';
  import type { MergePlacement, MergePreview, NoteRange } from './lib/note-composition';
  import type { RecoveryItem } from './lib/recovery';
  import { externalUrl, fileName, isBase, isMarkdown, isProjectCsvPath, linkFragment, newFolderPath, newNotePath, noteTitle, parentPath, pathInFolder } from './lib/paths';
  import type { VaultLink } from './lib/paths';
  import type { VaultEntry } from './lib/vault';
  import type { SearchMatch } from './lib/vault-search';
  import { VaultSearchClient } from './lib/search-client';
  import type { SearchEmbedContext } from './lib/search-embed';
  import type { BaseEmbedContext } from './lib/base-embed';
  import { isPdf, trashFolder } from './lib/vault';
  import { folderContains, loadRecentVaults, loadTreePreferences, RelocationError, rememberVault, storedTreeVaults, writeTreePreferences } from './lib/vault-organization';
  import type { AttachmentCheckInterval, TreePreferences, TreeSort } from './lib/vault-organization';
  import { renderTemplate, templateFields, templateFolderPath, templatePaths } from './lib/templates';
  import { dailyNoteDate, shiftDay } from './lib/journal';
  import type { JournalKind } from './lib/journal';
  import { cleanPaste, dailyNote } from './plugins';
  import { CommunityPlugins } from './plugins/community.svelte';
  import type { InstalledPlugin } from './plugins/community.svelte';
  import { offlineChartsInstalled, setOfflineChartsInstalled } from './plugins/offline-charts';
  import type { ChartEdit } from './plugins/offline-charts/data';
  import { isCanvas, loadCanvasEditor, loadCanvasPreview, loadGraphExplorer, loadPropertyBoard, setVisualWorkspaceInstalled, visualWorkspaceInstalled } from './plugins/visual-workspace';
  import type { CanvasEmbedContext } from './plugins/visual-workspace/canvas-embeds';
  import { loadTaskActions, loadTaskPlanner, setTaskPlannerInstalled, taskPlannerInstalled } from './plugins/tasks-planning';
  import type { PlannedTask, TaskCheckboxHandler } from './plugins/tasks-planning/tasks';
  import { flashcardsInstalled, loadFlashcardForm, loadFlashcardReview, loadFlashcardTools, setFlashcardsInstalled } from './plugins/flashcards';
  import type { Flashcard, FlashcardDraft, flashcardEdit } from './plugins/flashcards/cards';
  import { importInboxInstalled, loadImportInbox, loadImportInboxSession, setImportInboxInstalled } from './plugins/import-inbox';
  import { loadReadingHighlightSession, loadReadingHighlightSync, readingHighlightSyncInstalled, setReadingHighlightSyncInstalled } from './plugins/reading-highlight-sync';
  import { loadVaultPublish, setVaultPublishInstalled, vaultPublishInstalled } from './plugins/vault-publish';
  import { loadVaultGit, setVaultGitInstalled, vaultGitInstalled } from './plugins/vault-git';
  import type { InboxSession } from './plugins/import-inbox/session.svelte';
  import type { ReadingHighlightSession } from './plugins/reading-highlight-sync/session.svelte';
  import { headingId, noteBlockAt, noteFootnotes, noteFragment, noteOutline } from './lib/markdown';
  import { taskMarkerChange } from './lib/markdown-tasks';
  import { moveSection } from './lib/outline';
  import type { HeadingJump, Section } from './lib/outline';
  import type { NoteOccurrence, OutgoingOccurrence } from './lib/note-links';
  import { applyTheme, colorValue, headingColorKey, isHexColor, loadTheme, saveTheme, switchThemeMode } from './lib/theme';
  import type { ThemeDefaults, ThemePreferences } from './lib/theme';
  import { StyleManager } from './lib/style-manager.svelte';
  import { countWords, readingWordsPerMinute, selectionCounts } from './lib/writing-metrics';
  import { tagName } from './lib/note-tags';
  import { hasSavedSampleNotes, sampleNoteStoragePrefix } from './lib/sample';

  const desktop = isTauri();
  const detachedToken = detachedNoteToken(location.hash);
  const windowsDesktop = desktop && /Win/.test(navigator.platform);
  let syncBeta = $state(false);
  let syncIssue = $state('');
  const modKey = keyboardPlatform === 'mac' ? '⌘' : 'Ctrl+';
  const defaultShortcuts = shortcutMap();
  const noteScrollActions = [
    { id: 'note-page-down', title: 'Scroll note down a page' }, { id: 'note-page-up', title: 'Scroll note up a page' },
    { id: 'note-top', title: 'Scroll to top of note' }, { id: 'note-bottom', title: 'Scroll to bottom of note' },
  ] as const;
  type NoteScrollAction = (typeof noteScrollActions)[number]['id'];
  const countFormat = new Intl.NumberFormat();
  const shortSaveTime = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const fullSaveTime = new Intl.DateTimeFormat(undefined, { dateStyle: 'long', timeStyle: 'short' });
  const guidedTourKey = 'lode.guided-tour.v1';
  const markdownLintKey = 'lode.markdown-lint.v1';
  let markdownLint = $state(loadMarkdownLint());
  const model = new Workspace();
  const searchClient = new VaultSearchClient();
  let attachmentSearchProject = $state.raw<typeof model.vault>();
  const searchEmbeds: SearchEmbedContext[] = [0, 1].map((pane) => ({
    client: searchClient,
    corpus: () => model.searchCorpus,
    indexAttachments: () => { attachmentSearchProject = model.vault; },
    excludedFolders: () => treePreferences.hidden,
    open: (path, match) => openSearchResult(path, match, pane),
    showSearch: (query) => { vaultSearchMatchCase = false; void showVaultSearch(query); },
  }));
  const baseEmbeds: BaseEmbedContext[] = [0, 1].map((pane) => ({
    model, open: (path, view) => openFileAtFragment(path, view ?? '', pane),
  }));
  const canvasEmbeds: CanvasEmbedContext[] = [0, 1].map((pane) => ({
    model, open: (path, fragment) => openFileAtFragment(path, fragment ?? '', pane),
    navigate: (link) => navigate(link, pane),
  }));
  const community = new CommunityPlugins();
  const readPreviewNote = $derived.by(() => {
    const vault = model.vault;
    const drafts = new Map([...model.documents].map(([path, document]) => [path, document.draft]));
    return (path: string) => drafts.get(path) ?? model.previewNote(path, vault);
  });
  const loadEditor = () => import('./components/Editor.svelte');
  const loadMarkdownFormatting = () => import('./components/MarkdownFormatting.svelte');
  const loadBaseFile = () => import('./components/BaseFile.svelte');
  const loadNoteLinks = () => import('./components/NoteLinks.svelte');
  const loadLocalGraph = () => import('./components/LocalGraph.svelte');
  const loadLinkHoverPreview = () => import('./components/LinkHoverPreview.svelte');
  type Editor = ReturnType<typeof import('./components/Editor.svelte').default>;
  class PaneUI {
    readonly id: string;
    heading = $state<HeadingJump>();
    attachmentMatch = $state.raw<SearchMatch>();
    baseView = $state('');
    cursor = $state(0);
    editorSelection = $state.raw<ReturnType<typeof selectionCounts>>();
    previewSelection = $state.raw<ReturnType<typeof selectionCounts>>();
    editor = $state.raw<Editor>();
    constructor(id: string) { this.id = id; }
    reset() {
      this.heading = undefined;
      this.attachmentMatch = undefined;
      this.baseView = '';
      this.cursor = 0;
      this.editorSelection = this.previewSelection = undefined;
    }
  }
  let paneUI = $state.raw([new PaneUI('note-pane-0'), new PaneUI('note-pane-1')]);
  const loadPaste = () => import('./lib/paste');
  const views = [
    { id: 'live', title: 'Live Preview', icon: PenLine },
    { id: 'source', title: 'Source', icon: CodeXml },
    { id: 'split', title: 'Split', icon: SquareSplitHorizontal },
    { id: 'read', title: 'Read', icon: BookOpen },
  ] as const;
  const performanceOptions = [
    ['animations', 'Interface animations', 'Animate dialogs, menus, and compact sidebars. Respects system reduced motion.'],
    ['popupBlur', 'Popup blur', 'Blur the workspace behind popups. Turn off to reduce graphics load.'],
    ['hoverPreviews', 'Hover previews', 'Preview linked notes on hover.'],
  ] as const;

  const modalTitles = { new: 'New note', 'linked-note': 'Create linked note', rename: 'Rename note', move: 'Move files', 'format-markdown': 'Format Markdown', 'new-folder': 'New folder', 'rename-folder': 'Rename folder', duplicate: 'Duplicate note', 'recent-vaults': 'Recent projects', paste: 'Paste Lab', 'import-pdf': 'Import PDF', appearance: 'Appearance', 'heading-color': 'Heading color', layout: 'Layout', settings: 'Settings', advanced: 'Advanced settings', recovery: 'File Recovery', compare: 'Compare versions', workspaces: 'Workspaces', export: 'Print and export', properties: 'Note properties', 'rename-tag': 'Rename tag', 'insert-template': 'Insert template', 'new-template': 'Create template', 'note-from-template': 'New note from template', 'daily-template': 'Create today’s note', 'extract-note': 'Extract to a new note', 'merge-notes': 'Merge notes' };
  const explorerLabels: Record<Layout['explorerTab'], string> = { files: 'Files', search: 'Search', bookmarks: 'Bookmarks', tags: 'Tags' };
  const detailsLabels: Record<Layout['detailsTab'], string> = { outline: 'Outline', backlinks: 'Backlinks', outgoing: 'Outgoing', footnotes: 'Footnotes' };
  const linkTabs = ['backlinks', 'outgoing'] as const;
  type Modal = 'palette' | 'keyboard' | 'capture' | 'journal-calendar' | 'plugins' | 'community-plugins' | 'community-panel' | 'plugin-ai' | 'offline-chart' | 'attachment-inspector' | 'visual-workspace' | 'new-base' | 'new-canvas' | 'edit-canvas' | 'vault-properties' | 'tasks-planning' | 'create-flashcard' | 'flashcard-review' | 'import-inbox' | 'reading-highlight-sync' | 'vault-publish' | 'vault-git' | 'lode-sync' | 'repair-vault-links' | 'consolidate-attachments' | keyof typeof modalTitles;
  let layout = $state.raw(loadLayout());
  let panes = $state.raw([notePane([{ path: 'Start here.md', pinned: false }])]);
  let focusedPane = $state(0);
  let savedWorkspaces = $state.raw(loadSavedWorkspaces());
  let workspaceName = $state('');
  let exportSource = $state.raw<ExportSource>();
  let presentation = $state.raw<ExportSource>();
  let fullscreenPending = false;
  let exportLayout = $state<ExportLayout>('note');
  let exportBusy = $state(false);
  let exportStatus = $state('');
  let pandoc = $state.raw<PandocInfo | null>(null);
  let pandocChecking = $state(false);
  let pandocError = $state('');
  let pandocWarning = $state('');
  let pandocWriter = $state('docx');
  let pandocReference = $state(false);
  const pandocFormat = $derived(pandoc?.formats.find((format) => format.writer === pandocWriter));
  const canUseReference = $derived(['docx', 'odt', 'pptx'].includes(pandocWriter));
  let settingsTransferBusy = $state(false);
  let settingsTransferStatus = $state('');
  let printable = $state.raw<{ markup: string; dispose: () => void }>();
  let printSurface = $state<HTMLDivElement>();
  let viewportWidth = $state(window.innerWidth);
  let drawer = $state<Panel>();
  let localGraphOpen = $state(false);
  let closeGraphButton = $state<HTMLButtonElement>();
  let bookmarks = $state.raw(loadBookmarks());
  let vaultQuery = $state('');
  let vaultSearchMatchCase = $state(false);
  let currentModal = $state<Modal | null>(null);
  let offlineCharts = $state(offlineChartsInstalled());
  let installingCharts = $state(false);
  let visualWorkspace = $state(visualWorkspaceInstalled());
  let canvasFolder = $state('');
  let canvasTarget = $state.raw<{ path: string; vault: NonNullable<typeof model.vault> }>();
  let canvasDraftDirty = $state(false);
  let canvasConfirming = false;
  let taskPlanner = $state(taskPlannerInstalled());
  let flashcards = $state(flashcardsInstalled());
  let importInbox = $state(importInboxInstalled());
  let readingHighlightSync = $state(readingHighlightSyncInstalled());
  let vaultPublish = $state(vaultPublishInstalled());
  let vaultGit = $state(vaultGitInstalled());
  let inboxSession = $state.raw<InboxSession>();
  let inboxLoadError = $state('');
  $effect(() => {
    const vault = model.vault;
    inboxSession = undefined;
    inboxLoadError = '';
    if (!desktop || !importInbox || !vault) return;
    let session: InboxSession | undefined;
    let active = true;
    void loadImportInboxSession().then(({ InboxSession }) => {
      if (!active) return;
      session = new InboxSession(model, vault);
      inboxSession = session;
      session.start();
    }).catch(() => { if (active) inboxLoadError = 'Could not load the inbox. Try restarting Lode.'; });
    return () => { active = false; session?.stop(); };
  });
  let readingHighlightSession = $state.raw<ReadingHighlightSession>();
  let readingHighlightLoadError = $state('');
  $effect(() => {
    const vault = model.vault;
    readingHighlightSession = undefined;
    readingHighlightLoadError = '';
    if (!desktop || !readingHighlightSync || !vault) return;
    let session: ReadingHighlightSession | undefined;
    let active = true;
    void loadReadingHighlightSession().then(({ ReadingHighlightSession }) => {
      if (!active) return;
      session = new ReadingHighlightSession(model, vault);
      readingHighlightSession = session;
      session.start();
    }).catch(() => { if (active) readingHighlightLoadError = 'Could not load Reading Highlight Sync. Try restarting Lode.'; });
    return () => { active = false; session?.stop(); };
  });
  let planningCheckbox = $state.raw<TaskCheckboxHandler>();
  $effect(() => {
    if (!taskPlanner) { planningCheckbox = undefined; return; }
    let active = true;
    void loadTaskActions().then(({ planCheckbox }) => {
      if (active) planningCheckbox = planCheckbox;
    }).catch(() => { /* The planner reports plugin load errors when opened. */ });
    return () => { active = false; };
  });
  let visualMode = $state<'graph' | 'local' | 'board'>('graph');
  let chartTarget = $state.raw<NonNullable<ReturnType<Editor['sourceSelection']>> & { editor: Editor; vault: typeof model.vault }>();
  let flashcardTarget = $state.raw<{ editor: Editor; vault: typeof model.vault; path: string; source: string; draft: FlashcardDraft }>();
  let aiDialog = $state.raw<import('svelte').ComponentProps<typeof import('./components/PluginAi.svelte').default>>();
  let communityPanel = $state.raw<{
    title: string;
    active: () => boolean;
    run: import('svelte').ComponentProps<typeof CommunityPanel>['run'];
  }>();
  $effect(() => {
    if (currentModal === 'plugin-ai' && aiDialog && !aiDialog.active()) closeModal();
    if (currentModal === 'community-panel' && communityPanel && !communityPanel.active()) closeModal();
  });
  let guidedTourOpen = $state(false);
  let paletteButton: HTMLButtonElement;
  let recentVaultTrigger: HTMLButtonElement | undefined;
  let recentVaultAnchor = $state.raw<{ rect: DOMRect; above: boolean }>();
  let menuRequest = $state.raw<ContextMenuRequest & { surface?: Panel | 'status'; row?: string }>();
  let contextMenuMode = $state(loadContextMenuMode());
  let performanceSettings = $state.raw(loadPerformanceSettings());
  $effect(() => {
    const root = document.documentElement;
    root.toggleAttribute('data-no-animations', !performanceSettings.animations);
    root.toggleAttribute('data-no-popup-blur', !performanceSettings.popupBlur);
  });
  let notePanes = $state<HTMLDivElement>();
  let caretPreferences = $state.raw(loadCaretPreferences());
  let keyboard = $state.raw(loadKeyboard());
  const shortcutsByKey = $derived(shortcutMap(keyboard));
  let paletteScope = $state<PaletteScope>('all');
  let paletteQuery = $state('');
  let appearanceSection = $state<'colors' | 'typography' | 'themes'>('colors');
  let newTitle = $state('');
  let linkedNotePath = $state('');
  let extraction = $state.raw<{ path: string; text: string; range: NoteRange }>();
  let extractionFolder = $state('');
  let mergeSource = $state('');
  let mergeDestination = $state('');
  let mergePlacement = $state<MergePlacement>('append');
  let mergePreview = $state.raw<MergePreview>();
  let mergeLoading = $state(false);
  let mergeRequest = 0;
  let templateTarget: { editor: Editor; path: string; slash?: SlashQuery } | undefined;
  let templateNoteFolder = $state('');
  let templateNoteName = $state('');
  type TemplateAnswers = ReadonlyMap<string, string>;
  let journalTemplate = $state.raw<{ kind: JournalKind; markdown: string; resolve: (answers?: TemplateAnswers) => void }>();
  const currentModalTitle = $derived(currentModal === 'new-base' ? 'Create base'
    : currentModal === 'new-canvas' ? 'Create canvas'
    : currentModal === 'edit-canvas' ? 'Edit ' + fileName(canvasTarget?.path ?? 'canvas')
    : currentModal === 'tasks-planning' ? 'Tasks and Planning'
    : currentModal === 'create-flashcard' ? flashcardTarget?.draft.id ? 'Edit flashcard' : 'Create flashcard'
    : currentModal === 'flashcard-review' ? 'Flashcard Review'
    : currentModal === 'import-inbox' ? 'Import Inbox'
    : currentModal === 'reading-highlight-sync' ? 'Reading Highlight Sync'
    : currentModal === 'vault-publish' ? 'Vault Publish'
    : currentModal === 'vault-git' ? 'Vault Git'
    : currentModal === 'lode-sync' ? 'Lode Sync (beta)'
    : currentModal === 'vault-properties' ? 'Vault properties' : currentModal === 'keyboard' ? 'Keyboard shortcuts'
    : currentModal === 'plugins' ? 'Plugins'
    : currentModal === 'community-plugins' ? 'Community plugins'
    : currentModal === 'community-panel' ? communityPanel?.title ?? 'Plugin panel'
    : currentModal === 'offline-chart' ? 'Create offline chart'
    : currentModal === 'visual-workspace' ? visualMode === 'board' ? 'Note property board' : 'Note graph'
    : currentModal === 'plugin-ai' ? 'Ask AI'
    : currentModal === 'attachment-inspector' ? 'Attachment inspector'
    : currentModal === 'repair-vault-links' ? 'Repair broken links'
    : currentModal === 'consolidate-attachments' ? 'Consolidate duplicate attachments'
    : currentModal === 'capture' ? 'Quick capture'
    : currentModal === 'journal-calendar' ? 'Journal calendar'
    : currentModal === 'daily-template' ? `Create ${journalTemplate?.kind ?? 'daily'} note`
    : currentModal && currentModal !== 'palette' ? modalTitles[currentModal] : '');
  let journalRunning = $state(false);
  let journalMonth = $state.raw(new Date());
  let plannerCalendarDate = $state.raw<Date>();
  let managedPath = $state('');
  let newNoteFolder = $state('');
  let moveFolder = $state('');
  let movePaths = $state.raw<string[]>([]);
  let selectedFiles = $state.raw<ReadonlySet<string>>();
  const selectedMarkdownPaths = $derived([...selectedFiles ?? []].filter(isMarkdown));
  let formatTarget = $state.raw<{ vault: NonNullable<typeof model.vault>; paths: string[] }>();
  let recentVaults = $state.raw(loadRecentVaults());
  let treePreferences = $state.raw(loadTreePreferences(null));
  const attachmentCheckMinutes = $derived(treePreferences.attachmentCheckMinutes);
  let attachmentJob = $state.raw<AbortController>();
  let attachmentReport = $state.raw<AttachmentReport>();
  let attachmentScanError = $state('');
  $effect(() => {
    const vault = model.vault;
    const minutes = attachmentCheckMinutes;
    if (!vault || !minutes) return;
    const timer = setInterval(() => { if (model.vault === vault) void checkAttachments(); }, minutes * 60_000);
    return () => clearInterval(timer);
  });
  let selectedTag = $state('');
  let renameTagFrom = $state('');
  let showHiddenFolders = $state(false);
  let revealFolder = $state({ path: '' });
  let pasteResult = $state('');
  let pasteRequest = 0;
  let pdfPicker = $state<HTMLInputElement>();
  let pdfJob: AbortController | undefined;
  let pdfProgress = $state.raw<PdfProgress>();
  let pdfStatus = $state('');
  let captureText = $state('');
  let captureRequested = $state(false);
  let pastePlain = $state(false);
  const rememberedOcr = desktop ? loadPdfOcr() : undefined;
  let pdfOcr = $state<PdfOcrOptions | undefined>(rememberedOcr);
  $effect(() => {
    if (layout.explorerTab === 'search') attachmentSearchProject = model.vault;
  });
  $effect(() => {
    const vault = model.vault;
    if (!vault || attachmentSearchProject !== vault) return;
    const entries = model.entries;
    const ocr = pdfOcr;
    const controller = new AbortController();
    untrack(() => { void model.indexSearchAttachments(vault, entries, ocr, controller.signal); });
    return () => controller.abort();
  });
  let ocrLanguage = $state<OcrLanguage>(rememberedOcr?.language ?? 'eng');
  const ocrSize = $derived(Math.round((ocrCore.bytes + ocrModel(ocrLanguage).bytes) / 1024 ** 2));
  let nativeOcrLanguage = $state('eng');
  let ocrSetupBusy = $state(false);
  let ocrSetupStatus = $state('');
  let transform = $state<PluginModule['paste']>();
  let modalError = $state('');
  let uiError = $state('');
  let importingAttachments = $state(false);
  let attachmentWrite: ReturnType<typeof model.importAttachments> | undefined;
  let recordingPhase = $state<'permission' | 'recording' | 'saving'>();
  let recordingNote = $state('');
  let recording: AudioRecording | undefined;
  let feedback = $state('');
  let feedbackTimer: ReturnType<typeof setTimeout>;
  let lastGrant: typeof model.vault;
  let colorHeading = $state.raw<Section>();
  let theme = $state.raw(loadTheme());
  const styleManager = new StyleManager();
  const activeStyle = $derived(styleManager.active(theme));
  const enabledSnippets = $derived(styleManager.snippets());
  let themeDefaults = $state.raw<ThemeDefaults>();
  $effect(() => {
    const next = theme;
    const custom = activeStyle;
    themeDefaults = applyTheme(next, custom, enabledSnippets, custom ? viewportWidth : undefined);
    untrack(() => { for (const ui of paneUI) ui.editor?.remeasure(); });
  });
  let recoveryItems = $state.raw<RecoveryItem[]>([]);
  let selectedRecovery = $state.raw<RecoveryItem>();
  let loadingRecovery = $state(false);
  const recoveryLabels = { previous: 'Previous version', outside: 'Other version', edits: 'Your edits', draft: 'Unsaved draft', backup: 'Automatic backup' };

  let dialog: HTMLDialogElement;
  let field = $state<HTMLInputElement | HTMLTextAreaElement>();
  const compact = $derived(viewportWidth <= 900);
  const autoExplorer = $derived(layout.panels.explorer.visible && layout.panels.explorer.autoHide);
  const autoDetails = $derived(layout.panels.details.visible && layout.panels.details.autoHide);
  const sharedAutoEdge = $derived(autoExplorer && autoDetails && layout.panels.explorer.side === layout.panels.details.side);
  const explorer = $derived(compact || autoExplorer ? drawer === 'explorer' : layout.panels.explorer.visible);
  const docks = $derived(localGraphOpen && !layout.panels.details.visible
    ? { ...layout.panels, details: { ...layout.panels.details, visible: true } } : layout.panels);
  const linksPanel = $derived(compact || autoDetails ? drawer === 'details' : docks.details.visible);
  $effect(() => { if ((compact || autoDetails) && drawer !== 'details') localGraphOpen = false; });
  const pane = $derived(panes[focusedPane]);
  const currentUI = $derived(paneUI[focusedPane]);
  const activeEditor = $derived(currentUI.editor);
  const view = $derived(pane.view ?? layout.view);
  const sidebarTab = $derived(layout.detailsTab);
  const stacked = $derived(layout.splitDirection === 'rows' || viewportWidth < 620);
  const order = $derived(compact ? ['document'] as const : dockOrder(docks));
  const railWidth = $derived(compact ? 46 : 56);
  const railSpace = $derived(layout.toolRail === 'shown' ? railWidth : 0);
  const widths = $derived(dockWidths(docks, viewportWidth, railSpace));
  const columns = $derived(`${railSpace}px ${order.map((id) => id === 'document' ? 'minmax(0, 1fr)' : `${widths[id]}px`).join(' ')}`);
  const activeItem = $derived(pane.active);
  const displayPath = $derived(activeItem || model.vault?.name || 'Lode');
  const windowTitle = (path: string) => path ? `${path} — Lode` : 'Lode';
  $effect(() => {
    if (!desktop) return;
    const item = activeItem;
    const root = model.vault?.root;
    const fallback = item || model.vault?.name || '';
    let stale = false;
    const path = item && root ? join(root, ...item.split('/')).catch(() => fallback) : Promise.resolve(fallback);
    void path.then((value) => {
      if (!stale) return getCurrentWindow().setTitle(windowTitle(value));
    }).catch(() => undefined);
    return () => { stale = true; };
  });
  const note = $derived(model.documents.get(activeItem));
  const activePath = $derived(note?.active ?? '');
  const defaultSharedFolder = $derived(model.entries.find(({ path, kind }) => kind === 'folder' && path.toLowerCase() === 'attachments')?.path ?? 'Attachments');
  const attachmentFolders = $derived([...new Set([defaultSharedFolder, ...model.entries.filter(({ kind }) => kind === 'folder').map(({ path }) => path),
    ...(treePreferences.attachments.mode === 'shared' ? [treePreferences.attachments.folder] : [])])].sort((a, b) => a.localeCompare(b)));
  const currentDailyDate = $derived(dailyNoteDate(activePath));
  const activeTitle = $derived(activePath ? noteTitle(activePath) : '');
  const draft = $derived(note?.draft ?? '');
  const attachment = $derived(activeItem && !isMarkdown(activeItem) ? activeItem : '');
  const vaultKey = $derived(model.vault?.root ?? null);
  const pasteTransform = $derived(transform || community.forProject(vaultKey).some((plugin) => plugin.manifest.pasteTransform)
    ? applyPasteTransforms : undefined);
  const templateFolder = $derived(templateFolderPath(model.entries));
  const availableTemplates = $derived(templatePaths(model.entries, templateFolder));
  const hiddenFolders = $derived(new Set(treePreferences.hidden));
  const visibleTree = $derived(showHiddenFolders || !hiddenFolders.size ? model.entries : model.entries.filter(({ path }) => !hiddenInTree(path)));
  const moveDestinations = $derived.by(() => {
    const folders = model.entries.filter(({ kind }) => kind === 'folder').map(({ path }) => path);
    const folderSources = folders.filter((path) => movePaths.includes(path));
    return folders.filter((path) => !folderSources.some((source) => folderContains(source, path))).sort((a, b) => a.localeCompare(b));
  });
  const vaultWorkspaces = $derived(savedWorkspaces.filter(({ vault }) => vault === vaultKey));
  const existingWorkspace = $derived(vaultWorkspaces.find(({ name }) => name.toLowerCase() === workspaceName.trim().toLowerCase()));
  const currentBookmarks = $derived(bookmarks.filter((bookmark): bookmark is Bookmark => bookmark.vault === vaultKey && bookmark.kind !== 'group'));
  const bookmarkGroups = $derived(bookmarks.filter((bookmark): bookmark is BookmarkGroup => bookmark.vault === vaultKey && bookmark.kind === 'group'));
  const bookmarkIds = $derived(new Set(currentBookmarks.map(bookmarkId)));
  const bookmarkedSections = $derived(new Set(currentBookmarks.flatMap((bookmark) =>
    bookmark.kind === 'heading' && bookmark.path === activePath ? [bookmark.section] : [])));
  const activeBookmarked = $derived(Boolean(activeItem) && bookmarkIds.has(bookmarkId({ kind: 'file', path: activeItem })));
  const wordCount = $derived(countWords(draft));
  const selectionSize = $derived((view === 'read' || view === 'split' ? currentUI.previewSelection : undefined)
    ?? (view !== 'read' && activeEditor ? currentUI.editorSelection : undefined));
  const readingTime = $derived(wordCount < readingWordsPerMinute ? '<1' : countFormat.format(Math.ceil(wordCount / readingWordsPerMinute)));
  const noteSize = $derived.by(() => {
    let characters = 0;
    let lines = 1;
    for (const character of draft) {
      characters++;
      if (character === '\n') lines++;
    }
    return { characters, lines };
  });
  const saveStatus = $derived(note?.outsideVersion !== undefined ? 'Review changes' : note?.saveError ? 'Save failed'
    : note?.saving ? 'Saving…' : note?.dirty ? 'Unsaved changes' : 'Saved');
  const vaultStatus = $derived(model.indexing ? 'Indexing project…' : model.indexMisses ? `${model.indexMisses} items could not be indexed`
    : model.vault?.name ?? 'Sample project');
  const sections = $derived(noteOutline(draft));
  const currentHeading = $derived.by(() => {
    const next = sections.findIndex((section) => section.from > currentUI.cursor);
    return (next === -1 ? sections.length : next) - 1;
  });
  const themeNoteKey = $derived(JSON.stringify([theme.mode, vaultKey, activePath]));
  const noteColors = $derived(theme.headings[themeNoteKey]);
  const previewColors = $derived.by(() => {
    if (!noteColors) return;
    return new Map(sections.flatMap((section, index) => noteColors[section.id] ? [[index, noteColors[section.id]] as const] : []));
  });

  function applyLayout(next: Layout) {
    layout = next;
    saveLayout(next);
  }

  function applyPreset(next: Layout) {
    localGraphOpen = false;
    drawer = undefined;
    applyLayout({ ...next, statusBar: layout.statusBar, statusBarAutoHide: layout.statusBarAutoHide,
      lineNumbers: layout.lineNumbers, toolRail: layout.toolRail, formattingToolbar: layout.formattingToolbar });
    setPane(focusedPane, { ...pane, view: next.view });
  }

  function setView(view: NoteView) {
    applyLayout({ ...layout, view });
    setPane(focusedPane, { ...pane, view });
  }

  function updateLayoutSettings(next: Layout) {
    if (next.view !== view) setPane(focusedPane, { ...pane, view: next.view });
    if (drawer && (!next.panels[drawer].visible || next.panels[drawer].autoHide !== layout.panels[drawer].autoHide)) drawer = undefined;
    applyLayout(next);
  }

  function updateCaret(next: Partial<CaretPreferences>) {
    caretPreferences = { ...caretPreferences, ...next };
    saveCaretPreferences(caretPreferences);
  }

  function updateKeyboard(next: KeyboardSettings) {
    keyboard = next;
    saveKeyboard(next);
  }

  function togglePanel(id: Panel) {
    if (id === 'details' && localGraphOpen) {
      localGraphOpen = false;
      if (!compact && !layout.panels.details.visible) return;
    }
    const dock = layout.panels[id];
    if (compact || (dock.visible && dock.autoHide)) drawer = drawer === id ? undefined : id;
    else applyLayout({ ...layout, panels: { ...layout.panels, [id]: { ...dock, visible: !dock.visible, autoHide: false } } });
  }

  function showPanel(id: Panel, next: Layout) {
    const dock = next.panels[id];
    if (compact || (dock.visible && dock.autoHide)) drawer = id;
    else next = { ...next, panels: { ...next.panels, [id]: { ...dock, visible: true, autoHide: false } } };
    applyLayout(next);
  }

  function updateDock(panel: Panel, changes: Partial<Layout['panels'][Panel]>) {
    const current = layout.panels[panel];
    const dock = { ...current, ...changes };
    if (drawer === panel && (changes.visible === false || dock.autoHide !== current.autoHide)) drawer = undefined;
    if (panel === 'details' && changes.visible === false) localGraphOpen = false;
    if (compact && changes.visible && !dock.autoHide) drawer = panel;
    applyLayout({ ...layout, panels: { ...layout.panels, [panel]: dock } });
  }

  function dismissAutoSidebar(event: PointerEvent) {
    if (compact || !drawer || !layout.panels[drawer].autoHide || currentModal || guidedTourOpen) return;
    const toggle = drawer === 'explorer' ? 'toggle-project-sidebar' : 'toggle-note-sidebar';
    if (event.target instanceof Element && !event.target.closest(`#dock-${drawer}, #${toggle}, .context-menu`)) drawer = undefined;
  }

  function dismissDrawer(event: KeyboardEvent) {
    if (event.key !== 'Escape' || !drawer || currentModal || guidedTourOpen) return;
    const panel = drawer;
    if (!compact && !layout.panels[panel].autoHide) return;
    if (document.activeElement?.closest(`#dock-${panel}`)) {
      document.getElementById(panel === 'explorer' ? 'toggle-project-sidebar' : 'toggle-note-sidebar')?.focus();
    }
    drawer = undefined;
  }

  function resizePanel(id: Panel, width: number) {
    layout = { ...layout, panels: { ...layout.panels, [id]: { ...layout.panels[id], width } } };
  }

  function toggleBookmark(target: BookmarkTarget) {
    const id = bookmarkId(target);
    const key = vaultKey;
    const exists = bookmarkIds.has(id);
    bookmarks = exists ? bookmarks.filter((bookmark) => bookmark.vault !== key || bookmarkId(bookmark) !== id)
      : [{ ...target, vault: key }, ...bookmarks];
    saveBookmarks(bookmarks);
    notify(exists ? 'Bookmark removed' : 'Bookmark added');
  }

  function toggleActiveBookmark() {
    if (activeItem) toggleBookmark({ kind: 'file', path: activeItem });
  }

  function updateBookmarkGroup(title: string, group?: BookmarkGroup) {
    if (group && group.vault !== vaultKey) return;
    bookmarks = group ? bookmarks.map((entry) => entry === group ? { ...group, title } : entry)
      : [...bookmarks, { kind: 'group', title, vault: vaultKey, id: crypto.randomUUID() }];
    saveBookmarks(bookmarks);
  }

  function removeBookmarkGroup(group: BookmarkGroup) {
    if (group.vault !== vaultKey) return;
    bookmarks = bookmarks.filter((entry) => entry !== group).map((entry) =>
      entry.kind !== 'group' && entry.vault === group.vault && entry.group === group.id ? { ...entry, group: undefined } : entry);
    saveBookmarks(bookmarks);
  }

  function moveBookmark(bookmark: Bookmark, group?: string) {
    if (bookmark.vault !== vaultKey || group && !bookmarkGroups.some(({ id }) => id === group)) return;
    bookmarks = bookmarks.map((entry) => entry === bookmark ? { ...bookmark, group } : entry);
    saveBookmarks(bookmarks);
  }

  function bookmarkCurrentBlock(cursor = currentUI.cursor) {
    if (!note || !activeEditor || model.busy || view === 'read') return;
    const source = note.draft;
    const block = noteBlockAt(source, cursor, () => `lode-${crypto.randomUUID()}`);
    if (!block) { notify('Place the cursor in a Markdown block to bookmark it'); return; }
    if (block.change && !activeEditor.applySourceChange(block.change, source)) return;
    const target: BookmarkTarget = { kind: 'block', path: activePath, block: block.block, title: block.title };
    if (!bookmarkIds.has(bookmarkId(target))) toggleBookmark(target);
    else notify('Block is already bookmarked');
  }

  async function openBookmark(bookmark: Bookmark) {
    if (bookmark.vault !== vaultKey || model.busy) return;
    if (bookmark.kind === 'search') {
      if (bookmark.mode === 'vault') {
        vaultSearchMatchCase = Boolean(bookmark.matchCase);
        await showVaultSearch(bookmark.query);
      } else await openPalette('notes', bookmark.query);
      return;
    }
    const entry = model.entries.find(({ path, kind }) => path === bookmark.path && kind !== 'folder');
    if (!entry) { notify('Bookmarked file is missing. Refresh the project if it was restored.'); return; }
    await select(entry);
    const selected = activeItem === entry.path;
    if (!selected || vaultKey !== bookmark.vault) return;
    if (compact) drawer = undefined;
    if (bookmark.kind === 'heading') {
      const index = sections.findIndex(({ id }) => id === bookmark.section);
      if (index >= 0) jumpTo(sections[index], index);
      else notify('Bookmarked heading is missing');
    } else if (bookmark.kind === 'block') {
      const jump = noteFragment(draft, `^${bookmark.block}`);
      if (!jump) { notify('Bookmarked block is missing'); return; }
      currentUI.heading = jump;
      currentUI.cursor = jump.from;
    }
  }

  function displayTheme(next: ThemePreferences) {
    theme = next;
  }

  function updateTheme(next: ThemePreferences) {
    displayTheme(next);
    saveTheme(next);
  }

  function updatePerformance(setting: PerformanceSetting, enabled: boolean) {
    performanceSettings = { ...performanceSettings, [setting]: enabled };
    savePerformanceSetting(setting, enabled);
  }

  function settingsSnapshot(): SettingsSnapshot {
    const vaults = new Set([...storedTreeVaults(), vaultKey]);
    return {
      appearance: theme, layout, caret: caretPreferences, keyboard, contextMenu: contextMenuMode, ...performanceSettings, backups: model.backupSettings,
      fileTrees: [...vaults].map((vault) => ({ vault, preferences: vault === vaultKey ? treePreferences : loadTreePreferences(vault) })),
      bookmarks, workspaces: savedWorkspaces, recentVaults,
    };
  }

  function applyImportedSettings(settings: SettingsSnapshot) {
    storeSettings(settings);
    displayTheme(settings.appearance);
    drawer = undefined;
    layout = settings.layout;
    setPane(focusedPane, { ...pane, view: layout.view });
    caretPreferences = settings.caret;
    keyboard = settings.keyboard;
    contextMenuMode = settings.contextMenu;
    performanceSettings = normalizePerformanceSettings(settings);
    model.updateBackupSettings(settings.backups, false);
    bookmarks = settings.bookmarks;
    savedWorkspaces = settings.workspaces;
    recentVaults = settings.recentVaults;
    treePreferences = loadTreePreferences(vaultKey);
    pruneSelection(visibleTree);
  }

  async function confirmSettingsImport(settings: SettingsSnapshot) {
    const lowerRetention = settings.backups.small.copies < model.backupSettings.small.copies ||
      settings.backups.large.copies < model.backupSettings.large.copies;
    const warning = 'Replace settings, bookmarks, saved workspaces, and recent projects?' +
      (model.vault && lowerRetention ? ' Lower copy limits delete older automatic backups in this project.' : '');
    return desktop ? confirm(warning, { title: 'Import settings', kind: 'warning', okLabel: 'Import' }) : window.confirm(warning);
  }

  async function transferSettings(kind: SettingsFileKind, action: 'import' | 'export') {
    if (settingsTransferBusy) return;
    settingsTransferBusy = true;
    settingsTransferStatus = '';
    modalError = '';
    const label = kind === 'theme' ? 'Theme' : 'Settings';
    try {
      if (action === 'export') {
        const text = kind === 'theme' ? encodeTheme(theme, activeStyle?.id === theme.styles[theme.mode] ? themeDefaults : undefined) : encodeSettings(settingsSnapshot());
        if (await exportSettingsFile(kind, text)) settingsTransferStatus = `${label} exported`;
        return;
      }
      const text = await importSettingsFile(kind);
      if (text === undefined) return;
      if (kind === 'theme') {
        styleManager.stopWatch();
        displayTheme(storeImportedTheme(theme, decodeTheme(text)));
      } else {
        const settings = decodeSettings(text);
        if (!(await confirmSettingsImport(settings))) return;
        applyImportedSettings(settings);
      }
      settingsTransferStatus = `${label} imported`;
    } catch (error) {
      modalError = `Could not ${action} ${kind === 'theme' ? 'theme' : 'settings'}. ${message(error)}`;
    } finally {
      settingsTransferBusy = false;
    }
  }

  $effect(() => {
    const mode = theme.mode;
    if (desktop) void getCurrentWindow().setTheme(mode).catch(() => undefined);
  });

  $effect(() => {
    const vault = model.vault;
    syncIssue = '';
    if (!syncBeta || !vault) return;
    let stopped = false;
    let running = false;
    let changed = false;
    let retry = 1200;
    let timer: ReturnType<typeof setTimeout>;
    const sync = async () => {
      if (stopped) return;
      running = true;
      changed = false;
      if (!model.busy && !model.managingFiles) {
        try {
          await invoke('lode_sync_project', { action: { type: 'tick', root: vault.root } });
          retry = 1200;
          if (!stopped) syncIssue = '';
        } catch (error) {
          retry = Math.min(15_000, retry * 2);
          if (!stopped) syncIssue = message(error);
        }
      }
      running = false;
      if (!stopped) timer = setTimeout(sync, changed && retry === 1200 ? 0 : retry);
    };
    const unsubscribe = vault.onLocalWrite(() => {
      changed = true;
      if (!running && retry === 1200) {
        clearTimeout(timer);
        timer = setTimeout(sync, 0);
      }
    });
    timer = setTimeout(sync, 0);
    return () => { stopped = true; unsubscribe(); clearTimeout(timer); };
  });

  function updateHeadingColor(value?: string) {
    if (!colorHeading) return;
    const colors = { ...noteColors };
    if (isHexColor(value)) colors[colorHeading.id] = value;
    else delete colors[colorHeading.id];
    const notes = { ...theme.headings };
    if (Object.keys(colors).length) notes[themeNoteKey] = colors;
    else delete notes[themeNoteKey];
    updateTheme({ ...theme, headings: notes });
  }

  onMount(() => {
    void styleManager.load();
    if (detachedToken) void openDetachedTab(detachedToken);
    let disposed = false;
    if (windowsDesktop && !detachedToken) {
      void invoke<boolean>('lode_sync_beta_available').then((available) => {
        if (!disposed) syncBeta = available;
      }).catch(() => {});
    }
    let unlisten: (() => void) | undefined;
    let unlistenCapture: (() => void) | undefined;
    const offerTour = () => {
      if (detachedToken || disposed || captureRequested || model.busy || recentVaults.length) return;
      try { if (localStorage.getItem(guidedTourKey) || hasSavedSampleNotes()) return; }
      catch { /* The tour can still be dismissed for this session. */ }
      openGuidedTour();
    };
    const outsideEdits = setInterval(() => { if (!document.hidden) void checkEditorFile(); }, 2500);
    const outsideFiles = setInterval(() => { if (!document.hidden) void checkVaultTree(); }, 5000);
    const scheduledBackups = setInterval(() => void model.runScheduledBackups(), 60_000);
    if (desktop) {
      void removeLegacyFastOcr().catch(() => {});
      void community.initialize().catch(() => { /* The Plugins dialog can retry and show the error. */ });
      const checkCaptureRequest = async () => {
        try {
          if (await invoke<boolean>('take_capture_request') && !disposed) captureRequested = true;
        } catch (error) { if (!disposed) uiError = message(error); }
      };
      if (!detachedToken) void listen('quick-capture-requested', () => { void checkCaptureRequest(); }).then((stop) => {
        if (disposed) stop();
        else unlistenCapture = stop;
        return checkCaptureRequest();
      }).catch((error) => { if (!disposed) uiError = message(error); }).finally(offerTour);
      void getCurrentWindow().onCloseRequested(async (event) => {
        if (recordingPhase) {
          event.preventDefault();
          notify('Finish the audio recording before closing Lode.');
          return;
        }
        if (model.busy || exportBusy || settingsTransferBusy) {
          event.preventDefault();
          notify(settingsTransferBusy ? 'Finishing settings transfer…' : exportBusy ? 'Finishing export…' : 'Finishing project changes…');
          return;
        }
        if (canvasDraftDirty) {
          event.preventDefault();
          notify('Save or discard your canvas edits before closing Lode.');
          return;
        }
        if (![...model.documents.values()].some((document) => document.dirty || document.saving)) return;
        event.preventDefault();
        model.busy = model.managingFiles = true;
        try { if (await model.prepareToLeave()) await getCurrentWindow().destroy(); }
        finally { model.busy = model.managingFiles = false; }
      }).then((stop) => {
        if (disposed) stop();
        else unlisten = stop;
      }).catch((error) => { uiError = message(error); });
    } else offerTour();
    return () => {
      styleManager.destroy();
      searchClient.destroy();
      disposed = true;
      unlisten?.();
      unlistenCapture?.();
      clearInterval(outsideEdits);
      clearInterval(outsideFiles);
      clearInterval(scheduledBackups);
      clearTimeout(feedbackTimer);
      attachmentJob?.abort();
    };
  });

  $effect(() => {
    if (!captureRequested || guidedTourOpen || model.busy || model.managingFiles || exportBusy || settingsTransferBusy || presentation || journalRunning ||
        (currentModal && currentModal !== 'capture')) return;
    captureRequested = false;
    untrack(() => { void openCapture(); });
  });

  async function checkEditorFile(force = false) {
    const documents = [...model.documents.values()].map((document) => ({ document, revision: document.documentRevision }));
    const focused = document.activeElement?.matches('.cm-content');
    await Promise.all(documents.map(({ document }) => document.checkOutsideEdit(force)));
    const changed = documents.filter(({ document, revision }) => document.documentRevision !== revision);
    if (!changed.length) return;
    for (const { document } of changed) {
      panes.forEach(({ active }, index) => { if (active === document.active) paneUI[index].reset(); });
    }
    notify('Note updated from disk');
    if (focused && !currentModal && changed.some(({ document }) => document === note)) { await tick(); activeEditor?.focus(); }
  }

  function notify(text: string) {
    feedback = text;
    clearTimeout(feedbackTimer);
    feedbackTimer = setTimeout(() => { feedback = ''; }, 2600);
  }

  function positionRecentVaults() {
    const rect = recentVaultTrigger?.getBoundingClientRect();
    recentVaultAnchor = rect?.width ? { rect, above: rect.top > window.innerHeight - rect.bottom } : undefined;
  }

  async function showModal(kind: Modal, trigger?: HTMLButtonElement) {
    if (settingsTransferBusy || model.managingFiles || canvasDraftDirty && kind !== 'edit-canvas') return;
    if (kind !== 'plugin-ai') aiDialog = undefined;
    if (kind !== 'community-panel') communityPanel = undefined;
    if (kind !== 'format-markdown') formatTarget = undefined;
    if (kind !== 'offline-chart') chartTarget = undefined;
    if (kind !== 'create-flashcard') flashcardTarget = undefined;
    if (currentModal === 'paste' && kind !== 'paste') resetPasteJob();
    if (kind !== 'insert-template') templateTarget = undefined;
    if (kind !== 'extract-note') extraction = undefined;
    if (kind !== 'merge-notes') mergePreview = undefined;
    if (kind !== 'daily-template') finishJournalTemplate();
    menuRequest = undefined;
    recentVaultTrigger = kind === 'recent-vaults' ? trigger : undefined;
    positionRecentVaults();
    currentModal = kind;
    modalError = '';
    settingsTransferStatus = '';
    newTitle = '';
    if (kind === 'paste') {
      void loadPaste().catch((error) => { modalError = message(error); });
    }
    await tick();
    if (!dialog.open) dialog.showModal();
    if (kind === 'palette') dialog.querySelector<HTMLInputElement>('[data-palette-input]')?.focus();
    else if (kind === 'keyboard') dialog.querySelector<HTMLInputElement>('[data-shortcut-search]')?.focus();
    else if (isSettingsPage(kind)) dialog.querySelector<HTMLElement>('#modal-title')?.focus();
    else if (kind === 'journal-calendar') dialog.querySelector<HTMLInputElement>('[data-journal-focus]')?.focus();
    else if (kind === 'import-pdf') dialog.querySelector<HTMLButtonElement>('[data-pdf-focus]')?.focus();
    else if (kind === 'insert-template' || kind === 'note-from-template' || kind === 'daily-template') dialog.querySelector<HTMLElement>('[data-template-focus]')?.focus();
    else if (kind === 'move' || kind === 'merge-notes') dialog.querySelector('select')?.focus();
    else {
      field?.focus();
      if (kind === 'rename' || kind === 'rename-folder' || kind === 'duplicate') field?.select();
    }
  }

  function openPalette(scope: PaletteScope = 'all', query = '') {
    paletteScope = scope;
    paletteQuery = query;
    return showModal('palette');
  }

  function openGuidedTour() {
    if (guidedTourOpen || currentModal || presentation || model.managingFiles) return;
    menuRequest = undefined;
    guidedTourOpen = true;
  }

  function closeGuidedTour() {
    guidedTourOpen = false;
    try { localStorage.setItem(guidedTourKey, 'seen'); }
    catch { /* The tour is dismissed for this session. */ }
    if (document.activeElement === document.body) paletteButton.focus({ preventScroll: true });
  }

  function openAppearance(section: 'colors' | 'typography' | 'themes' = 'themes') {
    appearanceSection = section;
    return showModal('appearance');
  }

  function closeModal() {
    if (currentModal === 'edit-canvas' && canvasDraftDirty) {
      void confirmCloseCanvas();
      return;
    }
    if (currentModal === 'paste') resetPasteJob();
    dialog.close();
    currentModal = null;
    aiDialog = undefined;
    communityPanel = undefined;
    formatTarget = undefined;
    chartTarget = undefined;
    flashcardTarget = undefined;
    templateTarget = undefined;
    extraction = undefined;
    mergePreview = undefined;
    canvasTarget = undefined;
    finishJournalTemplate();
  }

  function openExport() {
    if (!note || settingsTransferBusy || model.managingFiles) return;
    exportSource = { title: activeTitle, path: activePath, markdown: note.draft, vault: model.vault, resolver: model.resolver, readNote: readPreviewNote };
    exportLayout = 'note';
    exportStatus = '';
    pandocWarning = '';
    const opened = showModal('export');
    if (desktop) void checkPandoc();
    return opened;
  }

  async function checkPandoc(locate = false) {
    if (pandocChecking || exportBusy) return;
    pandocChecking = true;
    pandocError = '';
    try {
      const found = await invoke<PandocInfo | null>(locate ? 'locate_pandoc' : 'pandoc_status');
      if (locate && !found) return;
      pandoc = found;
      if (found && !found.formats.some((format) => format.writer === pandocWriter)) {
        pandocWriter = found.formats[0]?.writer ?? '';
        pandocReference = false;
      }
    } catch (error) {
      if (!locate) pandoc = null;
      pandocError = message(error);
    } finally {
      pandocChecking = false;
    }
  }

  async function openPandocInstall() {
    try { await openUrl('https://pandoc.org/installing.html'); }
    catch (error) { pandocError = message(error); }
  }

  async function toggleFullscreen() {
    if (fullscreenPending) return;
    if (!desktop && !document.fullscreenEnabled) {
      notify('Fullscreen is unavailable in this browser.');
      return;
    }
    fullscreenPending = true;
    try {
      if (desktop) {
        const appWindow = getCurrentWindow();
        await appWindow.setFullscreen(!(await appWindow.isFullscreen()));
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } finally {
      fullscreenPending = false;
    }
  }

  function presentSlides() {
    if (!note || attachment || presentation || model.busy) return;
    menuRequest = undefined;
    presentation = { title: activeTitle, path: activePath, markdown: note.draft, vault: model.vault, resolver: model.resolver, readNote: readPreviewNote };
  }

  function releasePrintSurface() {
    printable?.dispose();
    printable = undefined;
  }

  function dialogClosed() {
    if (dialog.open) return;
    if (currentModal === 'paste') resetPasteJob();
    currentModal = null;
    aiDialog = undefined;
    communityPanel = undefined;
    formatTarget = undefined;
    chartTarget = undefined;
    flashcardTarget = undefined;
    recentVaultTrigger = undefined;
    recentVaultAnchor = undefined;
    templateTarget = undefined;
    extraction = undefined;
    mergePreview = undefined;
    canvasTarget = undefined;
    finishJournalTemplate();
    exportSource = undefined;
    releasePrintSurface();
  }

  async function exportDocument(action: 'print' | 'pdf' | 'html' | PandocFormat) {
    const source = exportSource;
    if (!source || exportBusy) return;
    exportBusy = true;
    modalError = '';
    exportStatus = '';
    pandocWarning = '';
    releasePrintSurface();
    const layout = exportLayout;
    try {
      const { prepareExport, preparePandocHtml, saveStandaloneHtml, exportFileName } = await import('./lib/document-export');
      if (typeof action !== 'string') {
        const useReference = pandocReference && canUseReference;
        const html = await preparePandocHtml(source, action.writer);
        const result = await invoke<{ warning: string } | null>('export_with_pandoc', {
          writer: action.writer, html, name: exportFileName(source.title), useReference,
        });
        if (result) {
          exportStatus = `${action.label} exported`;
          pandocWarning = result.warning;
        }
        return;
      }
      if (action === 'html') {
        if (await saveStandaloneHtml(source, layout, desktop)) exportStatus = 'HTML exported';
        return;
      }
      printable = await prepareExport(source, layout, false);
      await tick();
      await Promise.all([...printSurface?.querySelectorAll('img') ?? []].map((image) => image.decode().catch(() => undefined)));
      if (action === 'pdf' && windowsDesktop) {
        if (await invoke<boolean>('save_print_pdf', { name: exportFileName(source.title), slides: layout === 'slides' })) exportStatus = 'PDF saved';
      } else {
        window.print();
      }
    } catch (error) {
      releasePrintSurface();
      modalError = message(error);
    } finally {
      if (action === 'pdf' && windowsDesktop) releasePrintSurface();
      exportBusy = false;
    }
  }

  function openContextMenu(event: MouseEvent, groups: ContextAction[][], { restoreFocus, caret, surface, row }: {
    restoreFocus?: () => void;
    caret?: Pick<DOMRect, 'left' | 'bottom'> | null;
    surface?: Panel | 'status';
    row?: string;
  } = {}) {
    event.preventDefault();
    const origin = event.currentTarget as HTMLElement;
    const focused = document.activeElement;
    const anchor = focused instanceof HTMLElement && origin.contains(focused) ? focused : origin;
    const bounds = caret ?? anchor.getBoundingClientRect();
    const pointer = pointerContext(event);
    menuRequest = {
      x: pointer ? event.clientX : bounds.left + 4,
      y: pointer ? event.clientY : bounds.bottom,
      groups: groups.filter((group) => group.length),
      restoreFocus: restoreFocus ?? (() => anchor.focus({ preventScroll: true })),
      surface, row,
    };
  }

  function statusContextMenu(event: MouseEvent) {
    openContextMenu(event, [[
      { label: layout.statusBar === 'detailed' ? 'Show simple status' : 'Show detailed status',
        run: () => applyLayout({ ...layout, statusBar: layout.statusBar === 'detailed' ? 'simple' : 'detailed' }) },
      { label: layout.statusBarAutoHide ? 'Pin status bar' : 'Auto-hide status bar',
        run: () => applyLayout({ ...layout, statusBarAutoHide: !layout.statusBarAutoHide }) },
      { label: 'Hide status bar', run: () => applyLayout({ ...layout, statusBar: 'off' }) },
    ]], { surface: 'status' });
  }

  function sidebarContextMenu(event: MouseEvent, panel: Panel, groups: ContextAction[][] = [], row?: string) {
    if (event.defaultPrevented || (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable="true"]'))) return;
    const dock = layout.panels[panel];
    const visible = panel === 'explorer' ? explorer || autoExplorer : linksPanel || autoDetails;
    const autoHide = dock.visible && dock.autoHide;
    const oppositeSide = dock.side === 'left' ? 'right' : 'left';
    const visibility: ContextAction[] = visible ? [
      { label: 'Hide sidebar', run: () => updateDock(panel, { visible: false, autoHide: false }) },
    ] : [{ label: 'Show sidebar', run: () => updateDock(panel, { visible: true, autoHide: false }) }];
    openContextMenu(event, [...groups, [
      { label: autoHide ? 'Pin sidebar' : 'Auto-hide sidebar', run: () => updateDock(panel, { visible: true, autoHide: !autoHide }) },
      ...visibility,
      { label: `Dock sidebar on the ${oppositeSide}`, run: () => updateDock(panel, { side: oppositeSide }) },
    ]], { surface: panel, row });
  }

  function linkContextActions(link?: VaultLink): ContextAction[] {
    if (!link) return [];
    if (link.tag) return [{ label: 'Browse tag', run: () => showTag(link.target) }];
    const missing = link.wiki && model.missingWikiNote(link.from ?? activeItem, link.target);
    const actions: ContextAction[] = [{ label: missing ? 'Create linked note…' : 'Open link', run: () => navigate(link) }];
    if (contextMenuMode === 'advanced') actions.push({ label: 'Copy link target', run: () => copy(link.target) });
    return actions;
  }

  function copyNoteLink(path: string, fragment = '', title = noteTitle(path)) {
    const label = title.replace(/[\\[\]]/g, '\\$&');
    const target = path.split('/').map(encodeURIComponent).join('/');
    const anchor = fragment ? `#${encodeURIComponent(fragment)}` : '';
    return copy(`[${label}](</${target}${anchor}>)`);
  }

  function headingBookmark(section: Section): BookmarkTarget {
    return { kind: 'heading', path: activePath, section: section.id, title: section.title };
  }

  function outlineContextMenu(event: MouseEvent, section: Section, index: number) {
    const path = activePath;
    const markdown = draft;
    let fragment = headingId(section.title);
    if (fragment && noteFragment(markdown, fragment)?.from !== section.from) {
      const chain = [fragment];
      for (let parent = section.parent; parent !== null;) {
        const ancestor = sections.find(({ from }) => from === parent);
        if (!ancestor) break;
        chain.unshift(headingId(ancestor.title));
        parent = ancestor.parent;
      }
      fragment = chain.filter(Boolean).join('#');
    }
    const target = headingBookmark(section);
    sidebarContextMenu(event, 'details', [[
      { label: 'Jump to heading', run: () => jumpFromOutline(section, index) },
      { label: 'Copy heading link', disabled: noteFragment(markdown, fragment)?.from !== section.from,
        run: () => copyNoteLink(path, fragment, section.title) },
      { label: 'Copy section Markdown', run: () => copy(markdown.slice(section.from, section.to).trimEnd()) },
      { label: bookmarkIds.has(bookmarkId(target)) ? 'Remove heading bookmark' : 'Bookmark heading', run: () => toggleBookmark(target) },
    ]], section.id);
  }

  function noteLinksContextMenu(event: MouseEvent, panelActions: ContextAction[], entry?: NoteOccurrence | OutgoingOccurrence) {
    const actions: ContextAction[] = [];
    if (entry) {
      actions.push({ label: 'Jump to occurrence', disabled: model.busy, run: () => jumpToOccurrence(entry) });
      if ('external' in entry) {
        const link = { ...entry.link, from: entry.path };
        const canCreate = link.wiki && model.missingWikiNote(entry.path, link.target);
        if (entry.destination || entry.external || canCreate) {
          actions.push({ label: entry.destination ? 'Open link target' : entry.external ? 'Open in browser' : 'Create linked note…',
            disabled: model.busy, run: () => navigate(link) });
        }
        actions.push({ label: 'Copy link target', run: () => copy(link.target) });
      } else {
        actions.push({ label: 'Open source in other pane', disabled: model.busy, run: () => openInOtherPane(entry.path) },
          { label: 'Copy source note link', run: () => copyNoteLink(entry.path) });
      }
      actions.push({ label: 'Copy excerpt', run: () => copy(`${entry.before}${entry.match}${entry.after}`.trim()) });
    }
    sidebarContextMenu(event, 'details', [actions, panelActions], entry && JSON.stringify([entry.path, entry.from]));
  }

  function fileBookmarkAction(path: string): ContextAction {
    const target: BookmarkTarget = { kind: 'file', path };
    return {
      label: bookmarkIds.has(bookmarkId(target)) ? 'Remove bookmark' : 'Bookmark file',
      run: () => toggleBookmark(target),
    };
  }

  function openRenameDialog(kind: 'rename' | 'rename-folder', path: string) {
    managedPath = path;
    const shown = showModal(kind);
    newTitle = kind === 'rename' ? noteTitle(path) : fileName(path);
    return shown;
  }

  function openMoveDialog(paths: string[]) {
    movePaths = paths;
    const parent = parentPath(paths[0] ?? '');
    moveFolder = paths.every((path) => parentPath(path) === parent) ? parent : '';
    return showModal('move');
  }

  function fileCommands(path: string): PaletteEntry[] {
    return [
      { id: 'rename-note', title: 'Rename note', detail: 'Project', icon: Pencil, run: () => openRenameDialog('rename', path) },
      { id: 'move-note', title: 'Move note', detail: 'Project', icon: FolderOpen, run: () => openMoveDialog([path]) },
      { id: 'duplicate-note', title: 'Duplicate note', detail: 'Project', icon: Copy, run: () => openDuplicateDialog(path) },
      { id: 'merge-note', title: 'Merge note into another note', detail: 'Note composer', icon: Merge, keywords: 'combine append prepend', run: () => openMerge(path) },
      { id: 'delete-note', title: 'Delete note', detail: 'Project', icon: Trash2, run: () => deleteNote(path) },
    ];
  }

  function noteContextActions(): ContextAction[] {
    if (contextMenuMode === 'simple') return [];
    const path = activePath;
    return [
      { label: 'Save note', shortcut: shortcutLabel(keyboard, 'save'), run: () => note?.flush() },
      { label: 'Copy note link', run: () => copyNoteLink(path) },
      fileBookmarkAction(path),
      { label: 'Show backlinks', run: () => showSidebar('backlinks') },
    ];
  }

  function aiNoteActions(path: string, useSelection = false): ContextAction[] {
    if (!path) return [];
    return community.forProject(vaultKey).flatMap((plugin) => (plugin.manifest.commands ?? [])
      .filter((command) => command.noteMenu && plugin.manifest.permissions.includes('ai:ask'))
      .map(({ id, title }) => ({ label: title, run: () => runCommunityCommand(plugin, id, { path, useSelection }) })));
  }

  function editorContextMenu(event: MouseEvent, index: number) {
    if (model.busy || (event.target as Element).closest('input, textarea, select')) return;
    focusedPane = index;
    const context = activeEditor?.contextActions(event, modKey, contextMenuMode);
    if (!context) return;
    const table: ContextAction[] = context.table ? [{ label: 'Table actions…', run: () => openPalette('commands', 'table') }] : [];
    const selection = activeEditor?.selectedRange();
    const extract: ContextAction[] = model.vault && selection ? [{ label: 'Extract selection to a new note', run: () => openExtraction(selection) }] : [];
    openContextMenu(event, [linkContextActions(context.link), table, ...context.groups, [
      { label: 'Bookmark block', run: () => bookmarkCurrentBlock(context.position) }, ...extract,
      ...(flashcards ? [{ label: 'Turn line into flashcard', run: openFlashcard }] : []),
    ], aiNoteActions(activePath, true), noteContextActions()], context);
  }

  function previewContextMenu(event: MouseEvent, index: number) {
    if (model.busy) return;
    focusedPane = index;
    const pane = event.currentTarget as HTMLElement;
    const selection = window.getSelection();
    const text = selection && pane.contains(selection.anchorNode) && pane.contains(selection.focusNode) ? selection.toString() : '';
    openContextMenu(event, [linkContextActions(contextLink(event.target)), [
      { label: 'Copy', shortcut: `${modKey}C`, disabled: !text, run: () => copy(text) },
      { label: view === 'read' ? 'Edit note' : 'Focus editor', run: async () => {
        if (view === 'read') setView('live');
        await tick();
        activeEditor?.focus();
      } },
    ], aiNoteActions(activePath), noteContextActions()]);
  }

  function togglePreviewTask(document: NoteDocument, index: number, source: string, offset: number, checked: boolean) {
    if (model.busy || model.documents.get(document.active) !== document || document.draft !== source) return false;
    const editor = paneUI[index].editor ?? paneUI.find((ui, position) => ui.editor && panes[position]?.active === document.active)?.editor;
    if (editor) return editor.setTask(source, offset, checked);
    const change = taskMarkerChange(source.slice(offset - 1, offset + 2), offset, checked);
    if (!change) return false;
    try {
      const changes = planningCheckbox?.(source, offset, checked) ?? [change];
      if (!changes.length) return false;
      let next = source;
      for (const { from, to, insert } of [...changes].reverse()) next = next.slice(0, from) + insert + next.slice(to);
      document.change(next);
      return true;
    } catch (error) { uiError = message(error); return false; }
  }

  function treeCreationActions(parent: string): ContextAction[] {
    return model.vault && !model.busy ? [
      { label: 'New note', run: () => openNewNoteDialog(parent) },
      { label: 'New folder', run: () => openNewFolderDialog(parent) },
    ] : [];
  }

  function treeRootContextMenu(event: MouseEvent) {
    sidebarContextMenu(event, 'explorer', [treeCreationActions('')], '');
  }

  function treeContextMenu(event: MouseEvent, entry: VaultEntry, folder?: { open: boolean; toggle: () => void }) {
    if (model.busy) return;
    const { path, kind } = entry;
    const primary = folder ? [{ label: folder.open ? 'Collapse folder' : 'Expand folder', run: folder.toggle }]
      : [{ label: 'Open', run: () => selectFromTree(entry) },
        { label: 'Open in other pane', run: () => openInOtherPane(path) }, fileBookmarkAction(path)];
    const extra: ContextAction[] = [];
    if (contextMenuMode === 'advanced') {
      if (kind === 'note') extra.push({ label: 'Copy note link', run: () => copyNoteLink(path) });
      extra.push({ label: 'Copy project path', run: () => copy(path) });
      const vault = model.vault;
      if (kind === 'attachment' && vault) extra.push({ label: 'Save a copy', run: () => vault.exportAttachment(path) });
    }
    const management: ContextAction[] = [];
    if (model.vault) {
      const vault = model.vault;
      if (kind === 'note') management.push(...fileCommands(path).map(({ title, run }) => ({ label: title, run })));
      if (kind === 'attachment' && isPdf(path)) management.push({ label: 'Open in system viewer', run: () => vault.openPdfAttachment(path) });
      if (visualWorkspace && kind === 'attachment' && isCanvas(path)) management.push({ label: 'Edit canvas', run: () => openCanvasEditor(path) });
      if (kind === 'attachment') management.push({ label: 'Move file', run: () => openMoveDialog([path]) });
      if (folder) management.push({ label: 'Rename folder', run: () => openRenameDialog('rename-folder', path) },
        { label: 'Move folder', run: () => openMoveDialog([path]) });
      if (visualWorkspace && folder) management.push({ label: 'New canvas here', run: () => openNewCanvas(path) });
    }
    if (folder) management.push({ label: hiddenFolders.has(path) ? 'Unhide folder' : 'Hide folder', run: () => toggleHiddenFolder(path) });
    sidebarContextMenu(event, 'explorer', [treeCreationActions(folder ? path : parentPath(path)), primary,
      kind === 'note' ? aiNoteActions(path) : [], extra, management], path);
  }

  function blockBrowserContextMenu(event: MouseEvent) {
    if (desktop && !event.defaultPrevented && event.target instanceof Element && event.target.closest('.workspace') &&
      !event.target.closest('input, textarea, select, [contenteditable="true"]')) event.preventDefault();
  }

  async function chooseContextAction(action: ContextAction) {
    const request = menuRequest;
    menuRequest = undefined;
    request?.restoreFocus();
    try { await action.run(); }
    catch (error) { uiError = message(error); }
  }

  function shortcuts(event: KeyboardEvent) {
    if (event.code === 'F12' && (event.ctrlKey || event.metaKey) && event.shiftKey && !event.altKey) {
      event.preventDefault();
      if (!event.repeat) {
        styleManager.reset();
        notify('Community themes and CSS snippets paused. Resume in Appearance.');
      }
      return;
    }
    if (event.defaultPrevented || guidedTourOpen || presentation || exportBusy || settingsTransferBusy || currentModal === 'keyboard' || currentModal === 'edit-canvas') return;
    const key = eventChord(event);
    if (!key) return;
    const shortcut = shortcutsByKey.get(key);
    if (!shortcut) {
      const previous = defaultShortcuts.get(key);
      if (previous?.group === 'App' || (previous?.group === 'Editor' && event.target instanceof Element &&
          activeEditor?.shortcutTarget(previous.id, event.target))) event.preventDefault();
      return;
    }
    const { id, group } = shortcut;
    if (group === 'Editor') {
      if (currentModal || model.busy) return;
      const target = event.target;
      if (!(target instanceof Element)) return;
      const outlineUndo = (id === 'undo' || id === 'redo') && target.closest('.outline') && activeEditor?.restoreOrder(id === 'redo');
      if (outlineUndo || activeEditor?.runShortcut(id, target, event.repeat)) event.preventDefault();
      return;
    }
    if (currentModal && id !== 'palette' && id !== 'commands' && id !== 'save' && id !== 'fullscreen') return;
    if (model.managingFiles) return;
    if (id === 'note-page-down' || id === 'note-page-up' || id === 'note-top' || id === 'note-bottom') {
      if (scrollNote(id)) event.preventDefault();
      return;
    }
    if (event.repeat) {
      event.preventDefault();
      return;
    }
    const run = id === 'palette' ? () => openPalette()
      : id === 'commands' ? () => openPalette('commands')
      : id === 'search-notes' ? () => openPalette('notes')
      : id === 'vault-search' ? () => showVaultSearch(selectedSearchText(event.target))
      : id === 'save' ? () => note?.flush()
      : id === 'reopen-tab' ? () => reopenTab()
      : id === 'close-tab' && activeItem ? () => activateTabs(closeTab(pane, activeItem))
       : id === 'switch-tab' ? () => switchNoteTab()
       : id === 'next-tab' || id === 'previous-tab' ? () => switchNoteTab(id === 'next-tab' ? 1 : -1)
       : id === 'focus-other-pane' ? focusOtherPane
       : paletteCommands.find((entry) => entry.id === id)?.run;
    if (!run) return;
    event.preventDefault();
    void Promise.resolve().then(async () => { await run(); }).catch((error) => uiError = message(error));
  }

  function openFolder() {
    return switchVault();
  }

  async function switchVault(recent?: string, detachedPath?: string) {
    if (recordingPhase) {
      notify('Finish the audio recording before switching projects.');
      return;
    }
    if (!desktop) {
      uiError = 'Open the Lode desktop app to select a local folder.';
      return;
    }
    const previous = model.vault;
    uiError = '';
    modalError = '';
    await model.openFolder(recent, detachedPath);
    if (previous !== model.vault) {
      searchClient.destroy();
      vaultQuery = '';
      vaultSearchMatchCase = false;
      const path = model.documents.keys().next().value;
      panes = [path ? openTab(notePane(), path) : notePane()];
      focusedPane = 0;
      selectedFiles = undefined;
      selectedTag = '';
      treePreferences = loadTreePreferences(vaultKey);
      attachmentJob?.abort();
      attachmentJob = attachmentReport = undefined;
      attachmentScanError = '';
      if (treePreferences.attachmentCheckMinutes) void checkAttachments();
      showHiddenFolders = false;
      revealFolder = { path: '' };
      if (model.vault) recentVaults = rememberVault(recentVaults, model.vault.root);
      paneUI.forEach((ui) => ui.reset());
      lastGrant = null;
      if (currentModal === 'recent-vaults') closeModal();
    } else if ((currentModal === 'recent-vaults' || currentModal === 'capture') && model.error) {
      modalError = model.error;
    }
  }

  async function startRecording() {
    const vault = model.vault;
    if (!desktop || !vault || !activePath || model.busy || recordingPhase) return;
    recordingNote = activePath;
    recordingPhase = 'permission';
    uiError = '';
    let path = '';
    try {
      const folder = attachmentFolder(recordingNote, treePreferences.attachments);
      recording = await recordAudio(vault, folder, () => { recordingPhase = 'saving'; });
      recordingPhase = 'recording';
      path = await recording.result;
      await attachmentWrite?.catch(() => undefined);
      await model.linkRecording(recordingNote, path);
      notify('Audio recording saved');
    } catch (error) {
      uiError = path ? `Saved ${path}. Could not save the note link. ${message(error)}` : message(error);
    } finally {
      recording = undefined;
      recordingPhase = undefined;
      recordingNote = '';
    }
  }

  async function select(entry: VaultEntry) {
    if (entry.kind === 'folder') return;
    await openFileTab(entry.path);
  }

  function toggleFileSelection(path: string) {
    const next = new Set(selectedFiles);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    selectedFiles = next;
  }

  function hiddenInTree(path: string) {
    for (let item = path; item; item = parentPath(item)) if (hiddenFolders.has(item)) return true;
    return false;
  }

  function setTreePreferences(next: TreePreferences) {
    treePreferences = next;
    writeTreePreferences(vaultKey, next);
  }

  function setAttachmentLocation(location: AttachmentLocation) {
    setTreePreferences({ ...treePreferences, attachments: location });
  }

  async function openAttachmentSettings() {
    await showModal('settings');
    dialog.querySelector<HTMLSelectElement>('#attachment-location')?.focus();
  }

  function changeAttachmentCheckInterval(minutes: AttachmentCheckInterval) {
    setTreePreferences({ ...treePreferences, attachmentCheckMinutes: minutes });
    if (minutes) void checkAttachments();
  }

  async function checkAttachments() {
    const vault = model.vault;
    if (!vault || model.busy || attachmentJob) return;
    const job = attachmentJob = new AbortController();
    const drafts = new Map([...model.documents].filter(([, doc]) => doc.dirty).map(([path, doc]) => [path, doc.draft]));
    attachmentScanError = '';
    try {
      const { scanAttachments } = await import('./lib/attachment-inspector');
      const report = await scanAttachments(vault, drafts, job.signal);
      if (!job.signal.aborted && model.vault === vault) attachmentReport = report;
    } catch (error) {
      if (!job.signal.aborted && model.vault === vault) attachmentScanError = `Could not check attachments. ${message(error)}`;
    } finally {
      if (attachmentJob === job) attachmentJob = undefined;
    }
  }

  async function openInspectionFile(path: string) {
    modalError = '';
    if (await openFileTab(path)) closeModal();
    else modalError = model.error || 'Could not open the file. Close a tab or refresh the project and try again.';
  }

  async function importAttachments(document: NoteDocument, files: AttachmentInput[], insert?: (markdown: string) => boolean) {
    if (!model.vault || model.busy || !files.length) return;
    importingAttachments = true;
    uiError = '';
    try {
      const folder = attachmentFolder(document.active, treePreferences.attachments);
      attachmentWrite = model.importAttachments(document, folder, files, insert);
      const { count, problem } = await attachmentWrite;
      if (problem) uiError = problem;
      if (count) notify(count === 1 ? 'Attachment saved' : `Saved ${count} attachments`);
    } catch (error) { uiError = message(error); }
    finally { attachmentWrite = undefined; importingAttachments = false; }
  }

  function preventFileNavigation(event: DragEvent) {
    if (event.dataTransfer?.types.includes('Files')) event.preventDefault();
  }

  function dragAttachmentOver(event: DragEvent) {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = model.vault && !model.busy ? 'copy' : 'none';
  }

  function dropAttachments(event: DragEvent, document: NoteDocument, index: number) {
    if (!event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    if (!model.vault || model.busy) return;
    const files = transferAttachments(event.dataTransfer);
    if (!files.length) { notify('Drop files to attach them to this note.'); return; }
    focusedPane = index;
    const editor = paneUI[index].editor;
    if (event.target instanceof Element && event.target.closest('.cm-editor') && editor?.attachFiles(files, { x: event.clientX, y: event.clientY })) return;
    void importAttachments(document, files);
  }

  function toggleHiddenFolder(path: string) {
    const wasHidden = hiddenFolders.has(path);
    const hidden = wasHidden ? treePreferences.hidden.filter((folder) => folder !== path) : [...treePreferences.hidden, path];
    setTreePreferences({ ...treePreferences, hidden });
    if (!showHiddenFolders) pruneSelection(visibleTree);
    notify(wasHidden ? 'Folder shown' : 'Folder hidden');
  }

  function toggleShowHidden() {
    showHiddenFolders = !showHiddenFolders;
    if (!showHiddenFolders) pruneSelection(visibleTree);
  }

  function pruneSelection(entries: readonly VaultEntry[]) {
    if (!selectedFiles?.size) return;
    const available = new Set(entries.filter(({ kind }) => kind !== 'folder').map(({ path }) => path));
    selectedFiles = new Set([...selectedFiles].filter((path) => available.has(path)));
  }

  function setPane(index: number, next: NotePane) {
    panes = panes.map((current, position) => index === position ? next : current);
  }

  async function changePanes(next: NotePane[], focus = focusedPane) {
    if (model.busy) return false;
    uiError = '';
    const previous = panes;
    const visible = next.map(({ active }) => active).filter((path) => path && isMarkdown(path));
    if (!(await model.showNotes(visible))) return false;
    paneUI.forEach((ui, index) => { if (previous[index]?.active !== next[index]?.active) ui.reset(); });
    panes = next;
    focusedPane = focus;
    return true;
  }

  async function activateTabs(next: NotePane, index = focusedPane) {
    if (model.busy) return false;
    if (next.active === panes[index].active) {
      setPane(index, next);
      focusedPane = index;
      return true;
    }
    return changePanes(panes.map((current, position) => position === index ? next : current), index);
  }

  async function openFileTab(path: string, index = focusedPane, next = panes) {
    if (model.busy) return false;
    const opened = openTabInPanes(next, index, path);
    if (!opened) {
      notify(`Close a tab before opening another file. Up to ${openTabLimit} tabs can be open.`);
      return false;
    }
    if (opened.length === panes.length && opened.every((current, position) => position === index || current === panes[position])) {
      return activateTabs(opened[index], index);
    }
    return changePanes(opened, index);
  }

  async function reopenTab(index = focusedPane) {
    const current = panes[index];
    if (current.closed[0]) await openFileTab(current.closed[0].path, index);
  }

  async function openDetachedTab(token: string) {
    try {
      const request = readDetachedNote(token);
      if (!request) throw new Error('The tab transfer expired.');
      const { vault, tab, view } = request;
      if (vault !== null) {
        await switchVault(vault, tab.path);
        if (model.vault?.root !== vault || model.error) throw new Error(model.error || 'Could not open the project in the new window.');
      }
      if (!model.entries.some(({ path, kind }) => path === tab.path && kind !== 'folder') ||
        !(await changePanes([notePane([tab], tab.path, view)], 0))) {
        throw new Error(model.error || 'Could not open the tab in the new window.');
      }
      await tick();
      if (!reportDetachedNote(token, true)) throw new Error('The tab transfer expired.');
      const url = new URL(location.href);
      url.hash = '';
      history.replaceState(null, '', url);
    } catch (error) {
      uiError = message(error);
      reportDetachedNote(token, uiError);
      if (desktop) await getCurrentWindow().destroy();
      else window.close();
    }
  }

  async function detachNoteTab(path: string, index = focusedPane) {
    const current = panes[index];
    const tab = current?.tabs.find((tab) => tab.path === path);
    if (!tab || model.busy || recordingPhase) return;
    model.busy = model.managingFiles = true;
    try {
      if (!(await model.flush())) return;
      await launchDetachedNote({ tab, vault: vaultKey, view: current.view ?? layout.view }, desktop);
    } catch (error) {
      uiError = `Could not move the tab. ${message(error)}`;
      return;
    } finally { model.busy = model.managingFiles = false; }
    await activateTabs(closeTab(panes[index], path), index);
  }

  function notePaneElement(index = focusedPane) {
    return notePanes?.children[index] as HTMLElement | undefined;
  }

  function readingFocused() {
    return Boolean(notePaneElement()?.querySelector('.reading-pane')?.contains(document.activeElement));
  }

  function focusNotePane(index: number, reading = false) {
    const element = notePaneElement(index);
    const preview = element?.querySelector<HTMLElement>('.reading-pane');
    if (reading && preview) preview.focus({ preventScroll: true });
    else if (paneUI[index].editor) paneUI[index].editor?.focus();
    else {
      const tabs = document.getElementById(paneUI[index].id + '-tabs');
      (preview ?? (panes[index].stacked ? element : tabs)?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
        ?? element?.querySelector<HTMLElement>('.empty-state button'))?.focus({ preventScroll: true });
    }
  }

  async function focusOtherPane() {
    if (model.busy) return;
    if (panes.length > 1) focusedPane = (focusedPane + 1) % panes.length;
    else if (view !== 'split' || !note) return;
    const index = focusedPane;
    const reading = panes.length === 1 && !readingFocused();
    if (compact) drawer = undefined;
    await tick();
    if (!currentModal && focusedPane === index) focusNotePane(index, reading);
  }

  async function switchNoteTab(direction?: -1 | 1) {
    if (model.busy) return;
    const index = focusedPane;
    const reading = readingFocused();
    const next = !direction && keyboard.tabSwitch === 'recent' ? toggleRecentTab(pane) : cycleTab(pane, direction ?? 1);
    if (next === pane || !(await activateTabs(next, index))) return;
    if (compact) drawer = undefined;
    await tick();
    if (!currentModal && focusedPane === index && panes[index].active === next.active) focusNotePane(index, reading);
  }

  function scrollNote(action: NoteScrollAction) {
    if (model.busy || !note) return false;
    const scrollers = notePaneElement();
    const preview = scrollers?.querySelector<HTMLElement>('.reading-pane');
    const target = preview && (view === 'read' || readingFocused()) ? preview : scrollers?.querySelector<HTMLElement>('.cm-scroller');
    if (!target) return false;
    if (action === 'note-top') target.scrollTop = 0;
    else if (action === 'note-bottom') target.scrollTop = target.scrollHeight;
    else target.scrollTop += Math.max(1, target.clientHeight - 32) * (action === 'note-page-down' ? 1 : -1);
    return true;
  }

  async function toggleNoteSplit() {
    if (panes.length === 2) {
      const combined = new Map(panes[0].tabs.map((tab) => [tab.path, tab]));
      for (const tab of panes[1].tabs) if (!combined.has(tab.path) || tab.pinned) combined.set(tab.path, tab);
      const closed = new Map([...pane.closed, ...panes[1 - focusedPane].closed].map((tab) => [tab.path, tab]));
      const tabs = [...combined.values()];
      const primary = { ...panes[0], view, stacked: pane.stacked, tabs: [...tabs.filter((tab) => tab.pinned), ...tabs.filter((tab) => !tab.pinned)],
        recent: [...new Set([...pane.recent, ...panes[1 - focusedPane].recent])],
        closed: [...closed.values()].filter((tab) => !combined.has(tab.path)) };
      const active = pane.active || primary.active || primary.tabs[0]?.path;
      await changePanes([active ? openTab(primary, active) : primary], 0);
    } else {
      await changePanes([{ ...pane, view }, notePane([], '', view)], 1);
    }
  }

  async function openInOtherPane(path: string) {
    const index = focusedPane === 0 ? 1 : 0;
    const next = panes.map((current, position) => position === index ? current : { ...current, view: current.view ?? layout.view });
    if (next.length === 1) next.push(notePane([], '', view));
    if (await openFileTab(path, index, next) && compact) drawer = undefined;
  }

  function swapNotePanes() {
    if (model.busy || panes.length !== 2) return;
    panes = [panes[1], panes[0]];
    paneUI = [paneUI[1], paneUI[0]];
    focusedPane = 1 - focusedPane;
  }

  function showWorkspaces() {
    workspaceName = '';
    return showModal('workspaces');
  }

  function saveWorkspace(event: SubmitEvent) {
    event.preventDefault();
    const name = workspaceName.trim();
    if (!name || model.busy) return;
    const existing = existingWorkspace;
    const workspace: SavedWorkspace = {
      name, vault: vaultKey, focused: focusedPane,
      panes: panes.map(({ tabs, active, view, stacked }) => ({ tabs, active, view: view ?? layout.view, stacked })),
      layout: {
        ...layout,
        panels: {
          explorer: { ...layout.panels.explorer, visible: compact && !autoExplorer ? explorer : layout.panels.explorer.visible },
          details: { ...layout.panels.details, visible: compact && !autoDetails ? linksPanel : layout.panels.details.visible },
        },
      },
    };
    const updated = existing ? savedWorkspaces.map((saved) => saved === existing ? workspace : saved) : [...savedWorkspaces, workspace];
    try {
      writeSavedWorkspaces(updated);
      savedWorkspaces = updated;
      closeModal();
      notify(existing ? 'Workspace updated' : 'Workspace saved');
    } catch (error) { modalError = `Could not save the workspace. ${message(error)}`; }
  }

  async function loadWorkspace(workspace: SavedWorkspace) {
    if (workspace.vault !== vaultKey || model.busy) return;
    const available = new Set(model.entries.filter(({ kind }) => kind !== 'folder').map(({ path }) => path));
    const { panes, missing } = restoreWorkspace(workspace, available);
    if (!(await changePanes(panes, workspace.focused))) {
      modalError = model.error || 'Save or recover your edits before opening a workspace.';
      return;
    }
    const { layout: savedLayout } = workspace;
    if (savedLayout) {
      localGraphOpen = false;
      const visible = (['explorer', 'details'] as const).filter((id) => savedLayout.panels[id].visible && !savedLayout.panels[id].autoHide);
      drawer = compact && visible.length === 1 ? visible[0] : undefined;
      applyLayout(savedLayout);
    }
    closeModal();
    notify(missing ? `Workspace opened · ${missing} ${missing === 1 ? 'file unavailable' : 'files unavailable'}` : 'Workspace opened');
  }

  async function selectFromTree(entry: VaultEntry) {
    await select(entry);
    if (compact && !model.error && !note?.saveError) drawer = undefined;
  }

  async function navigate(link: VaultLink, index = focusedPane) {
    if (link.tag) { showTag(link.target); return; }
    if (!link.wiki && externalUrl(link.target)) {
      try {
        if (desktop) await openUrl(link.target);
        else window.open(link.target, '_blank', 'noopener,noreferrer');
      } catch (error) { uiError = message(error); }
      return;
    }
    const from = link.from ?? panes[index].active;
    const path = model.resolver.resolve(from, link);
    if (!path) {
      const missing = link.wiki && model.missingWikiNote(from, link.target);
      if (missing) {
        linkedNotePath = missing;
        focusedPane = index;
        await showModal('linked-note');
      } else notify(`File not found: ${link.target}`);
      return;
    }
    await openFileAtFragment(path, linkFragment(link.target), index);
  }

  async function openFileAtFragment(path: string, fragment: string, index = focusedPane) {
    if (!(await openFileTab(path, index))) return;
    if (isBase(path)) {
      paneUI[index].baseView = fragment;
      return;
    }
    if (activePath === path && fragment && note) {
      const jump = noteFragment(note.draft, fragment);
      if (jump) {
        currentUI.heading = jump;
        currentUI.cursor = jump.from;
      } else if (!fragment.startsWith('^')) currentUI.heading = { text: fragment, from: 0 };
      else notify(`Block not found: ${fragment.slice(1)}`);
    }
  }

  function jumpTo(section: Section, index: number) {
    currentUI.heading = { from: section.from, index };
    currentUI.cursor = section.from;
  }

  function jumpFromOutline(section: Section, index: number) {
    jumpTo(section, index);
    if (compact) drawer = undefined;
  }

  function jumpToFootnote(range: { from: number; to: number }) {
    if (model.busy || !note) return;
    if (view === 'read') setView('source');
    currentUI.heading = range;
    currentUI.cursor = range.from;
    if (compact) drawer = undefined;
  }

  async function jumpToOccurrence(entry: NoteOccurrence) {
    const index = focusedPane;
    const vault = model.vault;
    const { locateOccurrence } = await import('./lib/note-links');
    if (vault !== model.vault || !(await openFileTab(entry.path, index)) || panes[index]?.active !== entry.path) return;
    const document = model.documents.get(entry.path);
    const jump = document && locateOccurrence(document.draft, entry);
    if (!jump) { notify('Link changed. Refresh links to find it again.'); return; }
    const target = panes[index];
    if ((target.view ?? layout.view) === 'read') setPane(index, { ...target, view: 'source' });
    paneUI[index].heading = jump;
    paneUI[index].cursor = jump.from;
    if (compact) drawer = undefined;
  }

  async function openSearchResult(path: string, match?: SearchMatch, index = focusedPane) {
    const vault = model.vault;
    if (!model.entries.some((entry) => entry.path === path && entry.kind !== 'folder')) return;
    if (match?.location?.kind === 'transcript') {
      const { transcriptMedia } = await import('./lib/search-transcripts');
      if (vault !== model.vault) return;
      path = transcriptMedia(path, model.entries.filter(({ kind }) => kind === 'attachment').map(({ path }) => path)) ?? path;
    }
    if (!(await openFileTab(path, index)) || vault !== model.vault || panes[index]?.active !== path) return;
    if (compact) drawer = undefined;
    const note = model.documents.get(path);
    if (!note) {
      paneUI[index].attachmentMatch = match?.location ? { ...match } : undefined;
      return;
    }
    if (!match) return;
    const { locateSearchMatch } = await import('./lib/vault-search');
    if (model.vault !== vault || panes[index]?.active !== path) return;
    const jump = locateSearchMatch(note.draft, match);
    if (!jump) { notify('Match changed. Search again.'); return; }
    const target = panes[index];
    if ((target.view ?? layout.view) === 'read') setPane(index, { ...target, view: 'source' });
    paneUI[index].heading = jump;
    paneUI[index].cursor = jump.from;
  }

  function reorderSection(source: Section, target: Section, side: 'before' | 'after') {
    if (model.busy || attachment) return;
    const change = moveSection(draft, sections, source, target, side);
    if (!change) return;
    const reordered = noteOutline(draft.slice(0, change.from) + change.insert + draft.slice(change.to));
    const index = reordered.findIndex((section) => section.from === change.anchor);
    if (reordered.length !== sections.length || reordered[index]?.title !== source.title) {
      notify('That move would change the note’s heading structure');
      return;
    }
    if (!activeEditor?.applySourceChange(change, draft)) return;
    jumpTo(reordered[index], index);
    notify('Section moved');
  }

  function openExtraction(range?: NoteRange, title = '') {
    if (!model.vault || model.busy || !activePath) return;
    if (!range || !draft.slice(range.from, range.to).trim()) {
      notify('Select some Markdown to extract');
      return;
    }
    extraction = { path: activePath, text: draft, range };
    extractionFolder = parentPath(activePath);
    const shown = showModal('extract-note');
    newTitle = title.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 170).trim();
    return shown;
  }

  function extractSection(section?: Section) {
    const current = section && sections.find(({ id }) => id === section.id);
    if (current) return openExtraction(current, current.title);
  }

  async function createExtractedNote(event: SubmitEvent) {
    event.preventDefault();
    const input = extraction;
    if (!input || model.busy) return;
    modalError = '';
    const revisions = panes.map(({ active }) => model.documents.get(active)?.documentRevision);
    try {
      const path = newNotePath(newTitle, extractionFolder);
      await model.extractNote(input.path, input.text, input.range, path);
      closeModal();
      await select({ path, kind: 'note' });
      notify('Extracted text to a new note');
    } catch (error) { modalError = message(error); }
    finally {
      panes.forEach(({ active }, index) => {
        if (revisions[index] !== model.documents.get(active)?.documentRevision) paneUI[index].reset();
      });
    }
  }

  function openMerge(source: string) {
    if (!model.vault || model.busy) return;
    mergeRequest++;
    mergeSource = source;
    mergeDestination = '';
    mergePlacement = 'append';
    mergePreview = undefined;
    mergeLoading = false;
    return showModal('merge-notes');
  }

  async function loadMergePreview() {
    const request = ++mergeRequest;
    mergePreview = undefined;
    modalError = '';
    mergeLoading = Boolean(mergeDestination);
    if (!mergeDestination) return;
    try {
      const preview = await model.previewMerge(mergeSource, mergeDestination, mergePlacement);
      if (currentModal === 'merge-notes' && request === mergeRequest) mergePreview = preview;
    } catch (error) {
      if (currentModal === 'merge-notes' && request === mergeRequest) modalError = message(error);
    } finally {
      if (request === mergeRequest) mergeLoading = false;
    }
  }

  async function submitMerge(event: SubmitEvent) {
    event.preventDefault();
    const preview = mergePreview;
    if (!preview || model.busy) return;
    modalError = '';
    const revisions = panes.map(({ active }) => model.documents.get(active)?.documentRevision);
    try {
      await model.mergeNotes(preview);
      const paths = new Map([[preview.source, preview.destination]]);
      panes = panes.map((current) => retargetTabs(current, paths));
      pruneSelection(visibleTree);
      closeModal();
      await select({ path: preview.destination, kind: 'note' });
      notify('Notes merged. Use Undo last vault change to revert.');
    } catch (error) {
      mergePreview = undefined;
      modalError = message(error);
    } finally {
      panes.forEach(({ active }, index) => {
        if (revisions[index] !== model.documents.get(active)?.documentRevision) paneUI[index].reset();
      });
    }
  }

  async function undoVaultChange() {
    uiError = '';
    const revisions = panes.map(({ active }) => model.documents.get(active)?.documentRevision);
    try {
      const title = await model.undoVaultChange();
      await reconcileTabs();
      notify(title ? `Vault change undone · ${title}` : 'No vault change to undo');
    } catch (error) {
      await reconcileTabs();
      uiError = message(error);
    } finally {
      panes.forEach(({ active }, index) => {
        if (revisions[index] !== model.documents.get(active)?.documentRevision) paneUI[index].reset();
      });
    }
  }

  async function maintenanceApplied(change: MaintenanceChange) {
    const edited = new Set(change.updates.map(({ path }) => path));
    panes.forEach(({ active }, index) => { if (edited.has(active)) paneUI[index].reset(); });
    closeModal();
    await reconcileTabs();
    notify('Changes applied. Use Undo last vault change to revert.');
  }

  function openNewNoteDialog(folder = parentPath(activePath)) {
    newNoteFolder = folder;
    return showModal('new');
  }

  async function createNote(event: SubmitEvent) {
    event.preventDefault();
    if (currentModal === 'new-template') return createNamedNote(newTitle, templateFolder, () => '# {{title}}\n\n');
    return createNamedNote(newTitle, newNoteFolder, (path) => `# ${noteTitle(path)}\n\n`);
  }

  function openCapture() {
    if (currentModal === 'capture') { field?.focus(); return; }
    return showModal('capture');
  }

  async function saveCaptureShortcut() {
    if (await invoke<boolean>('save_capture_shortcut')) notify('Quick Capture shortcut saved');
  }

  async function saveCapture(event: SubmitEvent) {
    event.preventDefault();
    if (!model.vault || !captureText.trim() || model.busy) return;
    modalError = '';
    try {
      await model.saveQuickCapture(captureText, new Date());
      captureText = '';
      closeModal();
      notify(`Saved to ${quickCapturePath}`);
    } catch (error) { modalError = message(error); }
  }

  async function createTimestampedNote() {
    if (!model.vault || model.busy) return;
    const created = await model.createTimestampedNote(parentPath(activePath), new Date());
    await select({ path: created.path, kind: 'note' });
    if (view === 'read') setView('live');
  }

  async function createNamedNote(title: string, folder: string, markdown: (path: string) => string) {
    if (model.busy) return;
    let path: string;
    modalError = '';
    try {
      path = newNotePath(title, folder);
      await model.createNote(path, markdown(path));
    } catch (error) {
      modalError = message(error);
      return;
    }
    closeModal();
    await select({ path, kind: 'note' });
    if (view === 'read') setView('live');
  }

  async function createLinkedNote(path: string, index: number) {
    if (model.busy || !model.vault) return;
    try { await model.createNote(path, `# ${noteTitle(path)}\n\n`); }
    catch (error) {
      if (currentModal === 'linked-note') modalError = message(error);
      else uiError = message(error);
      return;
    }
    if (currentModal === 'linked-note') closeModal();
    if (await openFileTab(path, index) && view === 'read') setView('live');
  }

  function openInsertTemplate(slash?: SlashQuery) {
    if (!model.vault || !activeEditor || !activePath || model.busy || view === 'read') return;
    templateTarget = { editor: activeEditor, path: activePath, slash };
    return showModal('insert-template');
  }

  async function readTemplate(path: string) {
    const vault = model.vault;
    if (!vault || !availableTemplates.includes(path)) throw new Error('This template is no longer available.');
    return model.documents.get(path)?.draft ?? vault.readNote(path);
  }

  async function insertTemplate(markdown: string, answers: TemplateAnswers) {
    const target = templateTarget;
    if (!target || model.busy || target.editor !== activeEditor || target.path !== activePath ||
      !target.editor.insertTemplate(renderTemplate(markdown, noteTitle(target.path), new Date(), answers), target.slash)) {
      modalError = 'Note changed. Reopen the template picker to insert here.';
      return;
    }
    closeModal();
    await tick();
    if (!currentModal && activeEditor === target.editor) target.editor.focus();
  }

  function openNoteFromTemplate() {
    if (!model.vault || model.busy) return;
    templateNoteFolder = currentModal === 'new' ? newNoteFolder : pathInFolder(activePath, templateFolder) ? '' : parentPath(activePath);
    templateNoteName = currentModal === 'new' ? newTitle : '';
    return showModal('note-from-template');
  }

  function createNoteFromTemplate(markdown: string, answers: TemplateAnswers, title: string) {
    return createNamedNote(title, templateNoteFolder, (path) => renderTemplate(markdown, noteTitle(path), new Date(), answers));
  }

  function openNewFolderDialog(parent = '') {
    managedPath = parent;
    return showModal('new-folder');
  }

  function openDuplicateDialog(path: string) {
    managedPath = path;
    const shown = showModal('duplicate');
    const names = new Set(model.entries.map(({ path }) => path.toLowerCase()));
    const base = noteTitle(path).slice(0, 210);
    newTitle = `${base} copy`;
    for (let number = 2; names.has(`${parentPath(path) ? `${parentPath(path)}/` : ''}${newTitle}.md`.toLowerCase()); number++) {
      newTitle = `${base} copy ${number}`;
    }
    return shown;
  }

  async function createVaultItem(event: SubmitEvent) {
    event.preventDefault();
    if (model.busy) return;
    modalError = '';
    try {
      if (currentModal === 'new-folder') {
        const path = newFolderPath(newTitle, managedPath);
        await model.createFolder(path);
        revealFolder = { path };
        closeModal();
        notify('Folder created');
      } else {
        const path = newNotePath(newTitle, parentPath(managedPath));
        await model.duplicateNote(managedPath, path);
        closeModal();
        await select({ path, kind: 'note' });
        notify('Note duplicated');
      }
    } catch (error) { modalError = message(error); }
  }

  async function changeVaultPaths(event: SubmitEvent) {
    event.preventDefault();
    if (model.busy) return;
    modalError = '';
    const kind = currentModal;
    try {
      const requested = kind === 'move'
        ? new Map(movePaths.map((path) => [path, moveFolder ? `${moveFolder}/${fileName(path)}` : fileName(path)]))
        : new Map([[managedPath, kind === 'rename-folder' ? newFolderPath(newTitle, parentPath(managedPath)) : newNotePath(newTitle, parentPath(managedPath))]]);
      const { paths, updated } = await relocateVaultPaths(requested);
      const moved = [...requested.keys()].filter((path) => paths.has(path)).length;
      if (moved) {
        if (kind === 'rename-folder') revealFolder = { path: paths.get(managedPath) ?? '' };
        if (kind === 'move') revealFolder = { path: moveFolder };
        const action = kind === 'rename-folder' ? 'Folder renamed' : kind === 'rename' ? 'Note renamed'
          : moved === 1 && model.entries.some(({ kind, path }) => kind === 'folder' && path === paths.get(movePaths[0])) ? 'Folder moved'
          : `${moved} ${moved === 1 ? 'file' : 'files'} moved`;
        notifyRelocation(action, updated);
      }
      closeModal();
      if (kind === 'move') selectedFiles = undefined;
    } catch (error) {
      if (error instanceof RelocationError) {
        managedPath = error.paths.get(managedPath) ?? managedPath;
        movePaths = movePaths.map((path) => error.paths.get(path) ?? path);
      }
      modalError = message(error);
    }
  }

  async function moveTreeEntry(entry: VaultEntry, folder: string) {
    if (!model.vault || model.busy) return;
    uiError = '';
    try {
      const to = folder ? `${folder}/${fileName(entry.path)}` : fileName(entry.path);
      const { paths, updated } = await relocateVaultPaths(new Map([[entry.path, to]]));
      if (!paths.size) return;
      revealFolder = { path: folder };
      notifyRelocation(entry.kind === 'folder' ? 'Folder moved' : entry.kind === 'note' ? 'Note moved' : 'File moved', updated);
    } catch (error) { uiError = message(error); }
  }

  function notifyRelocation(action: string, updated: number) {
    notify(updated ? `${action} · Links updated in ${updated} ${updated === 1 ? 'note' : 'notes'}` : action);
  }

  async function relocateVaultPaths(requested: ReadonlyMap<string, string>) {
    const revisions = panes.map(({ active }) => model.documents.get(active)?.documentRevision);
    try {
      const result = await model.relocateFiles(requested);
      retargetVaultPaths(result.paths);
      return result;
    } catch (error) {
      if (error instanceof RelocationError) retargetVaultPaths(error.paths);
      throw error;
    } finally {
      panes.forEach(({ active }, index) => {
        if (revisions[index] !== model.documents.get(active)?.documentRevision) paneUI[index].reset();
      });
    }
  }

  function retargetVaultPaths(paths: ReadonlyMap<string, string>) {
    if (!paths.size) return;
    const root = vaultKey;
    const target = (path: string) => paths.get(path) ?? path;
    if (recordingNote) recordingNote = target(recordingNote);
    panes = panes.map((current) => retargetTabs(current, paths));
    if (selectedFiles) selectedFiles = new Set([...selectedFiles].map(target));
    const location = treePreferences.attachments;
    const folderMoved = location.mode === 'shared' && paths.has(location.folder);
    if (folderMoved || treePreferences.hidden.some((path) => paths.has(path))) {
      setTreePreferences({ ...treePreferences, hidden: [...new Set(treePreferences.hidden.map(target))],
        attachments: folderMoved ? { ...location, folder: target(location.folder) } : location });
    }
    const updated = bookmarks.map((bookmark) => {
      if (bookmark.vault !== root || bookmark.kind === 'group' || bookmark.kind === 'search' || !paths.has(bookmark.path)) return bookmark;
      return { ...bookmark, path: target(bookmark.path) };
    });
    bookmarks = [...new Map(updated.map((bookmark) => [JSON.stringify([bookmark.vault, bookmarkId(bookmark)]), bookmark])).values()];
    saveBookmarks(bookmarks);

    let retargeted = false;
    const updatedWorkspaces = savedWorkspaces.map((workspace) => {
      if (workspace.vault !== root || !workspace.panes.some(({ tabs }) => tabs.some((tab) => paths.has(tab.path)))) return workspace;
      retargeted = true;
      return { ...workspace, panes: workspace.panes.map(({ tabs, active, view }) => ({
        tabs: retargetTabList(tabs, paths),
        active: target(active), view,
      })) };
    });
    if (retargeted) {
      savedWorkspaces = updatedWorkspaces;
      try { writeSavedWorkspaces(updatedWorkspaces); }
      catch (error) { uiError = `Could not update saved workspace paths. ${message(error)}`; }
    }

    const headings = { ...theme.headings };
    for (const [path, destination] of paths) {
      for (const mode of ['light', 'dark']) {
        const oldKey = JSON.stringify([mode, root, path]);
        if (!headings[oldKey]) continue;
        const newKey = JSON.stringify([mode, root, destination]);
        headings[newKey] = { ...headings[newKey], ...headings[oldKey] };
        delete headings[oldKey];
      }
    }
    updateTheme({ ...theme, headings });
  }

  async function deleteNote(path: string) {
    const vault = model.vault;
    if (!vault || model.busy) return;
    const accepted = await confirm(`Move “${noteTitle(path)}” to ${trashFolder} in this project?`, {
      title: 'Delete note', kind: 'warning', okLabel: 'Move to Trash', cancelLabel: 'Cancel',
    });
    if (!accepted || model.vault !== vault) return;
    await model.trashNote(path);
    await reconcileTabs();
    notify(`Note moved to ${trashFolder}`);
  }

  async function refresh() {
    uiError = '';
    await model.refresh();
    await reconcileTabs();
  }

  async function checkVaultTree() {
    if (await model.refreshTree()) await reconcileTabs();
  }

  async function reconcileTabs() {
    const available = new Set([...model.entries.filter(({ kind }) => kind !== 'folder').map(({ path }) => path), ...model.documents.keys()]);
    pruneSelection(visibleTree);
    const next = panes.map((current) => pruneTabs(current, available));
    if (next.some((current, index) => current !== panes[index])) await changePanes(next);
  }

  async function reload(document: NoteDocument) {
    if (!(await confirm('Replace the unsaved draft with the version on disk?', { title: 'Reload note', kind: 'warning' }))) return;
    await document.reloadDraft();
  }

  async function openRecovery() {
    const vault = model.vault;
    if (!vault) return;
    loadingRecovery = true;
    selectedRecovery = undefined;
    recoveryItems = [];
    await showModal('recovery');
    try {
      const versions = await model.recoveryItems();
      if (currentModal !== 'recovery' || model.vault !== vault) return;
      recoveryItems = versions;
      selectedRecovery = versions.find((item) => item.path === activePath) ?? versions[0];
    } catch (error) {
      if (currentModal === 'recovery') modalError = message(error);
    } finally {
      loadingRecovery = false;
    }
  }

  async function recover(item: RecoveryItem, replace: boolean) {
    modalError = '';
    try {
      if (replace) {
        if (!(await confirm(`Restore this version of “${noteTitle(item.path)}”? File Recovery keeps the current version.`, {
          title: 'Restore note', kind: 'warning', okLabel: 'Restore', cancelLabel: 'Cancel',
        }))) return;
        if (!(await model.restoreRecovery(item))) return;
        closeModal();
        await select({ path: item.path, kind: 'note' });
        notify('Note restored');
      } else {
        const copy = await model.recoverCopy(item);
        if (!copy) return;
        closeModal();
        await select({ path: copy.path, kind: 'note' });
        notify('Recovered as a new note');
      }
      currentUI.reset();
    } catch (error) { modalError = message(error); }
  }

  async function resolveConflict(use: 'mine' | 'outside', document = note) {
    if (!document) return;
    const resolved = await document.resolveOutsideEdit(use);
    if (!resolved && document.outsideVersion !== undefined) return;
    if (currentModal === 'compare') closeModal();
    panes.forEach(({ active }, index) => { if (active === document.active) paneUI[index].reset(); });
    if (resolved) notify(use === 'mine' ? 'Your edits were saved' : 'Other version opened');
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify('Copied to clipboard');
    } catch (error) { uiError = message(error); }
  }

  function resetPasteJob() {
    pasteRequest++;
    pdfJob?.abort();
    pdfJob = undefined;
    pdfProgress = undefined;
    pdfStatus = '';
  }

  function cancelPdfImport() {
    resetPasteJob();
    pdfStatus = 'PDF import cancelled.';
    field?.focus();
  }

  function setPdfOcr(options?: PdfOcrOptions) {
    pdfOcr = options;
    savePdfOcr(options?.mode === 'native' ? undefined : options);
  }

  async function enableOcr() {
    if (ocrSetupBusy) return;
    const options: ManagedOcr = { mode: 'best', language: ocrLanguage };
    ocrSetupBusy = true;
    ocrSetupStatus = 'Preparing OCR…';
    try {
      await installOcr(options.language);
      setPdfOcr(options);
      ocrSetupStatus = 'OCR is ready to use offline.';
    } catch (error) {
      ocrSetupStatus = `Could not download or save OCR. Check your connection and try again. ${message(error)}`;
    } finally { ocrSetupBusy = false; }
  }

  async function clearOcr() {
    if (ocrSetupBusy) return;
    ocrSetupBusy = true;
    try {
      await removeOcrDownloads();
      if (pdfOcr?.mode !== 'native') setPdfOcr();
      ocrSetupStatus = 'OCR downloads removed.';
    } catch (error) {
      ocrSetupStatus = `Could not remove OCR downloads. ${message(error)}`;
    } finally { ocrSetupBusy = false; }
  }

  function pdfFiles(transfer: DataTransfer) {
    return transferAttachments(transfer).map(({ file }) => file).filter(isPdfFile);
  }

  async function saveImportedPdf(path: string, markdown: string, details: PdfImportDetails) {
    if (currentModal !== 'import-pdf' || !dialog.open) return;
    await model.createNote(path, markdown);
    closeModal();
    await select({ path, kind: 'note' });
    if (view === 'read') setView('live');
    notify(`PDF imported as Markdown.${pdfImportDetails(details)}`);
  }

  async function importPdf(files: File[]) {
    resetPasteJob();
    modalError = '';
    if (files.length !== 1 || !isPdfFile(files[0])) {
      modalError = files.length > 1 ? 'Import one PDF at a time.' : 'Choose a PDF.';
      return;
    }
    const [file] = files;
    const job = new AbortController();
    pdfJob = job;
    pdfProgress = { phase: 'open' };
    pdfStatus = `Importing ${file.name || 'PDF'}…`;
    const ocr = pdfOcr;
    try {
      const result = await importPdfFile(file, job.signal, (progress) => {
        if (pdfJob === job) pdfProgress = progress;
      }, { plain: pastePlain, ocr });
      if (pdfJob !== job || !dialog.open) return;
      if (result.text) pasteResult = result.text;
      pdfStatus = result.text ? `PDF text imported.${pdfImportDetails(result)}` : noPdfText(ocr);
    } catch (error) {
      if (pdfJob !== job || !dialog.open) return;
      pdfStatus = '';
      modalError = `Could not import PDF. ${message(error)}`;
    } finally {
      if (pdfJob === job) {
        pdfJob = undefined;
        pdfProgress = undefined;
      }
    }
  }

  function dragPdfOver(event: DragEvent) {
    if (currentModal !== 'paste' || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  }

  function dropPdf(event: DragEvent) {
    if (currentModal !== 'paste' || !event.dataTransfer?.types.includes('Files')) return;
    event.preventDefault();
    void importPdf(pdfFiles(event.dataTransfer));
  }

  async function convertPaste(event: ClipboardEvent) {
    if (currentModal !== 'paste' || !event.clipboardData) return;
    const files = pdfFiles(event.clipboardData);
    if (files.length) {
      event.preventDefault();
      void importPdf(files);
      return;
    }
    if (event.target !== field) return;
    event.preventDefault();
    resetPasteJob();
    const request = pasteRequest;
    modalError = '';
    const html = pastePlain ? '' : event.clipboardData.getData('text/html');
    const text = event.clipboardData.getData('text/plain');
    try {
      const { convertClipboard } = await loadPaste();
      const input = convertClipboard(html, text);
      const result = await pasteTransform?.(input) ?? input.markdown;
      if (request === pasteRequest && dialog.open) pasteResult = result;
    } catch (error) {
      if (request === pasteRequest && dialog.open) modalError = message(error);
    }
  }

  function pasted(source: PasteContext['source'] | 'pdf', details?: PdfImportDetails) {
    if (source === 'pdf') notify(`PDF pasted as Markdown.${details ? pdfImportDetails(details) : ''}`);
    if (source === 'html') notify('Pasted as Markdown');
  }

  function finishJournalTemplate(answers?: TemplateAnswers) {
    const pending = journalTemplate;
    journalTemplate = undefined;
    pending?.resolve(answers);
  }

  function openTaskPlanner(calendarDate?: Date) {
    plannerCalendarDate = calendarDate;
    return showModal('tasks-planning');
  }

  function openJournalCalendar() {
    if (!model.vault || model.busy || journalRunning) return;
    const date = currentDailyDate ?? new Date();
    if (taskPlanner) return openTaskPlanner(date);
    journalMonth = date;
    return showModal('journal-calendar');
  }

  function openCalendarNote(kind: JournalKind, date: Date) {
    if (!model.vault || model.busy || journalRunning) return;
    closeModal();
    return runJournalNote(kind, date);
  }

  function stepDailyNote(direction: -1 | 1) {
    if (currentDailyDate) return runJournalNote('daily', shiftDay(currentDailyDate, direction));
  }

  async function runJournalNote(kind: JournalKind, day = new Date()) {
    const vault = model.vault;
    if (!vault || model.busy || journalRunning) return;
    journalRunning = true;
    try {
      if (lastGrant !== vault) {
        const accepted = await confirm(`Let Daily Notes open and create daily and weekly notes in “${vault.name}” until you switch projects or quit?`, {
          title: 'Grant project access', kind: 'info', okLabel: 'Allow', cancelLabel: 'Deny',
        });
        if (!accepted || model.vault !== vault) return;
        lastGrant = vault;
      }
      const { openJournalNote } = await dailyNote.load();
      if (model.vault !== vault || model.busy || currentModal || settingsTransferBusy) return;
      const expected = `${templateFolder}/${kind === 'daily' ? 'Daily' : 'Weekly'}.md`;
      const path = availableTemplates.includes(expected) ? expected : availableTemplates.find((path) => path.toLowerCase() === expected.toLowerCase());
      const opened = await openJournalNote(model.pluginContext(dailyNote.manifest.permissions, (path) => select({ path, kind: 'note' })), kind, day,
        path ? async (read, title, date) => {
          const markdown = await read(path);
          if (model.vault !== vault || model.busy || currentModal || settingsTransferBusy) return;
          const answers = templateFields(markdown).length ? await new Promise<TemplateAnswers | undefined>((resolve) => {
            journalTemplate = { kind, markdown, resolve };
            void showModal('daily-template');
          }) : new Map<string, string>();
          if (answers) return renderTemplate(markdown, title, new Date(), answers, date);
        } : undefined,
      );
      if (opened && !model.error) {
        currentUI.reset();
        if (view === 'read') setView('live');
      }
    } catch (error) { uiError = message(error); }
    finally { journalRunning = false; }
  }

  async function toggleCleanPaste() {
    if (transform) transform = undefined;
    else transform = (await cleanPaste.load()).default.paste;
    notify(transform ? 'Clean Paste enabled' : 'Clean Paste disabled');
  }

  function loadMarkdownLint() {
    try { return localStorage.getItem(markdownLintKey) === 'true'; }
    catch { return false; }
  }

  function toggleMarkdownLint() {
    markdownLint = !markdownLint;
    try { localStorage.setItem(markdownLintKey, String(markdownLint)); }
    catch { /* Keep the setting for this session. */ }
    notify(markdownLint ? 'Markdown linting enabled' : 'Markdown linting disabled');
  }

  function openMarkdownFormatting() {
    const vault = model.vault;
    const paths = selectedFiles?.size ? selectedMarkdownPaths : activePath ? [activePath] : [];
    if (!vault || !paths.length || model.busy || settingsTransferBusy) return;
    formatTarget = { vault, paths };
    return showModal('format-markdown');
  }

  async function applyPasteTransforms(input: PasteContext) {
    const project = vaultKey;
    const vault = model.vault;
    const markdown = await transform?.(input) ?? input.markdown;
    return project && vault === model.vault ? community.paste({ ...input, markdown }, project, () => vault === model.vault) : markdown;
  }

  async function runCommunityCommand(plugin: InstalledPlugin, command: string, target?: { path: string; useSelection: boolean }) {
    const vault = model.vault;
    const project = vaultKey;
    if (!vault || !project || model.busy) return;
    const abort = new AbortController();
    const inProject = () => model.vault === vault && community.canRun(plugin, project);
    const active = () => !abort.signal.aborted && inProject();
    const timer = setTimeout(() => abort.abort(), 5000);
    const context = model.pluginContext(plugin.manifest.permissions, (path) => select({ path, kind: 'note' }), { active, signal: abort.signal });
    const path = target?.path ?? (attachment ? '' : activePath);
    const editor = path === activePath && view !== 'read' ? activeEditor : undefined;
    const cursor = editor?.aiTarget();
    const selection = (target?.useSelection ?? true) ? cursor?.selection ?? '' : '';
    let openedAI = false;
    const openAI = (scope: AiScope) => {
      if (!active() || openedAI || model.busy || settingsTransferBusy || currentModal || !plugin.manifest.permissions.includes('ai:ask')) return;
      openedAI = true;
      const initialScope = resolveAiScope(scope, path, selection);
      if (initialScope === 'selection' && !selection.trim()) throw new Error('Select Markdown text in the editor first.');
      if (initialScope === 'note' && !path) throw new Error('Open or choose a project note first.');
      const paths = new Set(model.notes.map((entry) => entry.path));
      const check = () => { if (!inProject()) throw new Error('Project access is no longer active.'); };
      aiDialog = {
        id: plugin.manifest.id, sha256: plugin.sha256, initialScope, path, selection, notes: [...paths], active: inProject,
        checkNote: async (candidate, signal) => {
          const current = () => inProject() && !signal.aborted;
          if (!current() || !paths.has(candidate)) throw new Error('Choose a note from the active project.');
          await vault.checkPluginNotePath(candidate, false, current);
        },
        read: async (candidate, signal) => {
          const current = () => inProject() && !signal.aborted;
          if (!current() || !paths.has(candidate)) throw new Error('Choose a note from the active project.');
          await vault.checkPluginNotePath(candidate, false, current);
          if (!current()) throw new Error('Project access is no longer active.');
          const limit = 256 * 1024;
          const markdown = model.documents.get(candidate)?.draft ?? await vault.readNoteWithin(candidate, limit, signal);
          if (!current()) throw new Error('Project access is no longer active.');
          if (markdown === undefined || utf8Size(markdown) > limit) throw new Error('That note is too large. Highlight a smaller selection in the editor.');
          return markdown;
        },
        search: (term) => { check(); return model.search(term).map((hit) => hit.path).filter((candidate) => paths.has(candidate)); },
        copy: async (text) => { check(); await navigator.clipboard.writeText(text); notify('Copied to clipboard'); },
        insert: editor && cursor ? (text) => {
          if (!inProject() || model.busy || activePath !== path || activeEditor !== editor || !editor.insertAiResult(cursor, text)) return false;
          closeModal();
          editor.focus();
          return true;
        } : undefined,
        save: async (title, text) => {
          check();
          const destination = newNotePath(title, parentPath(path));
          await model.createNote(destination, text);
          if (!inProject()) return false;
          closeModal();
          await select({ path: destination, kind: 'note' });
          return true;
        },
        openNote: async (candidate) => {
          if (!inProject() || !paths.has(candidate)) return;
          closeModal();
          await select({ path: candidate, kind: 'note' });
        },
      };
      void showModal('plugin-ai');
    };
    try {
      await community.run(plugin, { kind: 'command', command }, active, {
        ...context, notice: async (text) => { if (active()) notify(text); }, ai: { open: async (scope) => openAI(scope) },
      });
    } finally { clearTimeout(timer); abort.abort(); }
  }

  function openCommunityPanel(plugin: InstalledPlugin, panel: { id: string; title: string }) {
    const vault = model.vault;
    const project = vaultKey;
    if (!vault || !project || model.busy || settingsTransferBusy || !community.canRun(plugin, project)) return;
    const session: NonNullable<typeof communityPanel> = {
      title: panel.title,
      active: () => model.vault === vault && community.canRun(plugin, project),
      run: async (action, state, request) => {
        const { signal } = request;
        const active = () => !signal.aborted && currentModal === 'community-panel' && communityPanel === session && session.active();
        const timer = setTimeout(() => request.abort(), 5000);
        const context = model.pluginContext(plugin.manifest.permissions, async (path) => {
          if (!(await openFileTab(path))) throw new Error('Could not open the project note.');
        }, { active, signal });
        try { return await community.run(plugin, { kind: 'panel', panel: panel.id, action, state }, active, context); }
        finally { clearTimeout(timer); }
      },
    };
    communityPanel = session;
    return showModal('community-panel');
  }

  function showSidebar(tab: typeof sidebarTab) {
    localGraphOpen = false;
    showPanel('details', { ...layout, detailsTab: tab });
  }

  async function showLocalGraph() {
    if (!activePath) return;
    if (visualWorkspace) return openVisualWorkspace('local');
    if (compact || autoDetails) drawer = 'details';
    localGraphOpen = true;
    await tick();
    closeGraphButton?.focus();
  }

  async function closeLocalGraph() {
    localGraphOpen = false;
    await tick();
    document.getElementById(linksPanel ? `tab-${sidebarTab}` : 'toggle-note-sidebar')?.focus();
  }

  async function openGraphNeighbor(path: string) {
    if (!(await openFileTab(path))) return;
    if (compact) drawer = undefined;
    else closeGraphButton?.focus();
  }

  function showExplorer(tab: Layout['explorerTab']) {
    showPanel('explorer', { ...layout, explorerTab: tab });
  }

  async function showVaultSearch(query?: string) {
    if (query !== undefined) vaultQuery = query;
    showExplorer('search');
    await tick();
    document.getElementById('vault-search-query')?.focus();
  }

  function selectedSearchText(target: EventTarget | null) {
    if (!(target instanceof Element)) return;
    const range = target.closest('.cm-editor') ? activeEditor?.selectedRange() : undefined;
    const selection = target.closest('.reading-pane') ? window.getSelection()?.toString() : undefined;
    const text = (range ? draft.slice(range.from, range.to) : selection)?.trim().slice(0, 950);
    if (text) return '"' + text.replace(/\r\n?|\n/gu, ' ').replace(/["\\]/gu, '\\$&') + '"';
  }

  function showTag(name: string) {
    selectedTag = tagName(name) ?? '';
    showExplorer('tags');
  }

  async function openTagRename(name: string) {
    renameTagFrom = name;
    await showModal('rename-tag');
    newTitle = name;
    await tick();
    dialog.querySelector('input')?.select();
  }

  async function submitTagRename(event: SubmitEvent) {
    event.preventDefault();
    if (model.busy) return;
    modalError = '';
    try {
      const { updated, skippedHeaders, name } = await model.renameTag(renameTagFrom, newTitle);
      closeModal();
      showTag(name);
      notify(`Renamed tag in ${updated} ${updated === 1 ? 'note' : 'notes'}`);
      if (skippedHeaders) uiError = `${skippedHeaders} ${skippedHeaders === 1 ? 'note has' : 'notes have'} invalid YAML. Those headers were skipped.`;
    } catch (error) { modalError = message(error); }
  }

  function sidebarKeys<T extends string>(event: KeyboardEvent, tabs: readonly T[], active: T, selectTab: (tab: T) => void) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const offset = event.key === 'ArrowLeft' ? -1 : 1;
    const tab = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[tabs.length - 1]
      : tabs[(tabs.indexOf(active) + offset + tabs.length) % tabs.length];
    selectTab(tab);
    void tick().then(() => document.getElementById(`tab-${tab}`)?.focus());
  }

  function stackedTabKeys(event: KeyboardEvent, paneIndex: number, tabIndex: number) {
    const count = panes[paneIndex].tabs.length;
    const positions: Record<string, number> = { ArrowLeft: (tabIndex + count - 1) % count, ArrowRight: (tabIndex + 1) % count, Home: 0, End: count - 1 };
    const next = positions[event.key];
    if (next === undefined) return;
    event.preventDefault();
    document.getElementById(`${paneUI[paneIndex].id}-tab-${next}`)?.focus();
  }

  const tablePaletteCommands = $derived(activePath && !attachment && view !== 'read' && !model.busy
    ? activeEditor?.tableActions() ?? [] : []);

  async function toggleOfflineCharts() {
    if (installingCharts) return;
    installingCharts = true;
    modalError = '';
    try {
      await setOfflineChartsInstalled(!offlineCharts);
      offlineCharts = !offlineCharts;
      notify(offlineCharts ? 'Offline Charts installed' : 'Offline Charts uninstalled');
    } catch (error) { modalError = message(error); }
    finally { installingCharts = false; }
  }

  function toggleVisualWorkspace() {
    modalError = '';
    try {
      setVisualWorkspaceInstalled(!visualWorkspace);
      visualWorkspace = !visualWorkspace;
      notify(visualWorkspace ? 'Visual Workspace installed' : 'Visual Workspace uninstalled');
    } catch (error) { modalError = message(error); }
  }

  function toggleTaskPlanner() {
    modalError = '';
    try {
      setTaskPlannerInstalled(!taskPlanner);
      taskPlanner = !taskPlanner;
      notify(taskPlanner ? 'Tasks and Planning installed' : 'Tasks and Planning uninstalled');
    } catch (error) { modalError = message(error); }
  }

  function toggleFlashcards() {
    modalError = '';
    try {
      setFlashcardsInstalled(!flashcards);
      flashcards = !flashcards;
      notify(flashcards ? 'Flashcard Review installed' : 'Flashcard Review uninstalled');
    } catch (error) { modalError = message(error); }
  }

  async function openFlashcard() {
    if (!flashcards || model.busy || view === 'read' || !activePath) return;
    const editor = activeEditor;
    const context = editor?.sourceSelection();
    if (!editor || !context) { notify('Choose one line to make a flashcard'); return; }
    const path = activePath;
    const vault = model.vault;
    try {
      const { prepareFlashcard } = await loadFlashcardTools();
      if (!flashcards || model.busy || activeEditor !== editor || activePath !== path || model.vault !== vault) return;
      flashcardTarget = { editor, path, vault, source: context.note, draft: prepareFlashcard(context.note, context.selection) };
      await showModal('create-flashcard');
    } catch (error) { uiError = message(error); }
  }

  function applyFlashcard(edit: ReturnType<typeof flashcardEdit>) {
    const target = flashcardTarget;
    if (!target || !flashcards || model.busy || target.vault !== model.vault || target.path !== activePath ||
        target.editor !== activeEditor || !target.editor.applySourceChange(edit, target.source)) return false;
    closeModal();
    target.editor.focus();
    notify(target.draft.id ? 'Flashcard updated' : 'Flashcard created');
    return true;
  }

  async function openFlashcardSource(card: Flashcard) {
    await openSearchResult(card.path, { from: card.from, to: card.from + card.line.length, line: 0, before: '', text: card.line,
      after: '', anchor: card.line, anchorOffset: 0 });
    if (currentModal === 'flashcard-review' && activePath === card.path) { closeModal(); await tick(); activeEditor?.focus(); }
  }

  function toggleImportInbox() {
    modalError = '';
    try {
      setImportInboxInstalled(!importInbox);
      importInbox = !importInbox;
      notify(importInbox ? 'Import Inbox installed' : 'Import Inbox uninstalled');
    } catch (error) { modalError = message(error); }
  }

  function toggleReadingHighlightSync() {
    modalError = '';
    try {
      setReadingHighlightSyncInstalled(!readingHighlightSync);
      readingHighlightSync = !readingHighlightSync;
      notify(readingHighlightSync ? 'Reading Highlight Sync installed' : 'Reading Highlight Sync uninstalled');
    } catch (error) { modalError = message(error); }
  }

  function toggleVaultPublish() {
    modalError = '';
    try {
      setVaultPublishInstalled(!vaultPublish);
      vaultPublish = !vaultPublish;
      notify(vaultPublish ? 'Vault Publish installed' : 'Vault Publish uninstalled');
    } catch (error) { modalError = message(error); }
  }

  function toggleVaultGit() {
    modalError = '';
    try {
      setVaultGitInstalled(!vaultGit);
      vaultGit = !vaultGit;
      notify(vaultGit ? 'Vault Git installed' : 'Vault Git uninstalled');
    } catch (error) { modalError = message(error); }
  }

  async function openPlannedTask(task: PlannedTask) {
    closeModal();
    await openSearchResult(task.path, {
      from: task.marker - 1, to: task.to, line: 0, before: '', text: task.title, after: '',
      anchor: task.line, anchorOffset: task.marker - 1 - task.from,
    });
  }

  function openVisualWorkspace(mode: typeof visualMode) {
    if (!visualWorkspace || model.busy || (mode === 'local' && (!activePath || attachment))) return;
    visualMode = mode;
    return showModal('visual-workspace');
  }

  async function openVisualFile(path: string) {
    if (await openFileTab(path) && currentModal === 'visual-workspace') closeModal();
  }

  async function submitBase(event: SubmitEvent) {
    event.preventDefault();
    if (!model.vault || model.busy) return;
    try {
      const { baseDefaults } = await import('./lib/bases/model');
      const path = await model.createBase(newTitle, parentPath(activeItem), baseDefaults);
      closeModal();
      await openFileTab(path);
    } catch (error) { modalError = message(error); }
  }

  function openNewCanvas(folder = parentPath(activeItem)) {
    if (!visualWorkspace || !model.vault || model.busy) return;
    canvasFolder = folder;
    return showModal('new-canvas');
  }

  function openCanvasEditor(path: string) {
    const vault = model.vault;
    if (!visualWorkspace || !vault || model.busy || canvasDraftDirty || !isCanvas(path)) return;
    canvasTarget = { path, vault };
    return showModal('edit-canvas');
  }

  async function submitCanvas(event: SubmitEvent) {
    event.preventDefault();
    if (!visualWorkspace || !model.vault || model.busy) return;
    try {
      const path = await model.createCanvas(newTitle, canvasFolder);
      closeModal();
      if (await openFileTab(path)) await openCanvasEditor(path);
    } catch (error) { modalError = message(error); }
  }

  async function confirmCloseCanvas() {
    if (canvasConfirming || model.managingFiles) return;
    canvasConfirming = true;
    try {
      const discard = await confirm('Discard unsaved canvas edits?', { title: 'Close canvas editor', kind: 'warning' });
      if (discard && currentModal === 'edit-canvas') {
        canvasDraftDirty = false;
        closeModal();
      }
    } catch (error) { modalError = message(error); }
    finally { canvasConfirming = false; }
  }

  function openOfflineChart() {
    const editor = activeEditor;
    const target = editor?.sourceSelection();
    if (!offlineCharts || !editor || !target || model.busy || settingsTransferBusy) return;
    chartTarget = { ...target, editor, vault: model.vault };
    return showModal('offline-chart');
  }

  function insertOfflineChart(changes: ChartEdit[]) {
    const target = chartTarget;
    if (!target || !offlineCharts || model.busy || target.vault !== model.vault || target.editor !== activeEditor ||
        !target.editor.insertChart(changes, target.note)) return false;
    closeModal();
    target.editor.focus();
    return true;
  }

  const paletteCommands = $derived.by((): PaletteEntry[] => {
    const entries: PaletteEntry[] = [
      { id: 'open-folder', title: 'Open project', detail: 'Project', icon: FolderOpen, run: openFolder, keywords: 'switch choose folder vault' },
      { id: 'recent-vaults', title: 'Recent projects', detail: 'Project', icon: History, run: () => showModal('recent-vaults'), keywords: 'switch vaults' },
      { id: 'paste-lab', title: 'Open Paste Lab', detail: 'Paste / Import PDF', icon: ClipboardPaste, run: () => showModal('paste'), keywords: 'convert HTML rich text clipboard extract PDF import file' },
      { id: 'typography', title: 'Open typography settings', detail: 'Appearance', icon: Type, run: () => openAppearance('typography'), keywords: 'fonts text size heading scale line height smart curly quotes apostrophes dashes ellipses arrows' },
      { id: 'appearance', title: 'Open appearance settings', detail: 'Appearance', icon: Palette, run: () => openAppearance(), keywords: 'theme presets nord colors palettes preferences' },
      { id: 'community-themes', title: 'Browse themes and CSS snippets', detail: 'Appearance', icon: Palette, run: () => openAppearance('themes'), keywords: 'install catalog custom stylesheet author live reload' },
      { id: 'theme', title: `Switch to ${theme.mode === 'dark' ? 'light' : 'dark'} mode`, detail: 'Appearance', icon: Palette, run: () => updateTheme(switchThemeMode(theme, theme.mode === 'dark' ? 'light' : 'dark', activeStyle)), keywords: 'toggle theme' },
      { id: 'layout', title: 'Customize layout', detail: 'Workspace', icon: PanelsTopLeft, run: () => showModal('layout'), keywords: 'preset dock resize split workspace status bar toolbar tool rail sidebar auto hide' },
      { id: 'fullscreen', title: 'Toggle fullscreen', detail: 'Workspace', icon: Maximize, run: toggleFullscreen, keywords: 'full screen window' },
      { id: 'workspaces', title: 'Open Workspaces', detail: 'Workspace', icon: Layers, run: showWorkspaces, keywords: 'save load open tabs sidebar' },
      { id: 'split-notes', title: panes.length === 2 ? 'Join note panes' : 'Split notes', detail: 'Workspace', icon: Columns2, run: toggleNoteSplit, keywords: 'compare notes side by side' },
      { id: 'settings', title: 'Open settings', detail: 'Workspace', icon: Settings, run: () => showModal('settings'), keywords: 'performance animations motion blur hover previews file tree folder notes right click context menu simple advanced complex editor caret cursor blink insert overwrite replace' },
      { id: 'keyboard', title: 'Open keyboard shortcuts', detail: 'Workspace', icon: Command, run: () => showModal('keyboard'), keywords: 'remap hotkeys keybindings vim' },
      { id: 'backup-settings', title: 'Automatic backup settings', detail: 'Advanced settings', icon: History, run: () => showModal('advanced'), keywords: 'file recovery copies snapshots retention interval threshold' },
      { id: 'explorer', title: `${explorer ? 'Hide' : 'Show'} project sidebar`, detail: 'Workspace', icon: PanelLeft, run: () => togglePanel('explorer'), keywords: 'file explorer panel' },
      { id: 'sidebar', title: `${linksPanel ? 'Hide' : 'Show'} note sidebar`, detail: 'Workspace', icon: PanelRight, run: () => togglePanel('details'), keywords: 'outline backlinks panel' },
      { id: 'files', title: 'Show files', detail: 'Project sidebar', icon: FolderOpen, run: () => showExplorer('files'), keywords: 'file tree explorer' },
      { id: 'vault-search', title: 'Search vault', detail: 'Project sidebar', icon: Search, run: () => showVaultSearch(), keywords: 'project full text search' },
      { id: 'vault-properties', title: 'Browse vault properties', detail: 'Properties', icon: List, run: () => showModal('vault-properties'), keywords: 'all YAML frontmatter metadata bulk normalize rename convert types fields' },
      { id: 'bookmarks', title: 'Show bookmarks', detail: 'Project sidebar', icon: BookmarkIcon, run: () => showExplorer('bookmarks'), keywords: 'saved favorites' },
      { id: 'tags', title: 'Browse tags', detail: 'Project sidebar', icon: Tag, run: () => showTag(''), keywords: 'frontmatter hashtag labels' },
      { id: 'outline', title: 'Show outline', detail: 'Note sidebar', icon: ListTree, run: () => showSidebar('outline'), keywords: 'table of contents headings toc' },
      { id: 'footnotes', title: 'Show footnotes', detail: 'Note sidebar', icon: List, run: () => showSidebar('footnotes'), keywords: 'references definitions' },
      { id: 'backlinks', title: 'Show backlinks', detail: 'Note sidebar', icon: Link2, run: () => showSidebar('backlinks'), keywords: 'linked mentions incoming links' },
      { id: 'outgoing-links', title: 'Show outgoing links', detail: 'Note sidebar', icon: Link2, run: () => showSidebar('outgoing'), keywords: 'outgoing unresolved missing links' },
      { id: 'clean-paste', title: `${transform ? 'Disable' : 'Enable'} Clean Paste`, detail: 'Paste transform', icon: ClipboardPaste, run: toggleCleanPaste, keywords: 'normalize clipboard whitespace' },
      { id: 'markdown-lint', title: `${markdownLint ? 'Disable' : 'Enable'} Markdown linting`, detail: 'Editor', icon: ListChecks, run: toggleMarkdownLint, keywords: 'heading levels list markers trailing whitespace diagnostics' },
      { id: 'guided-tour', title: 'Take the guided tour', detail: 'Help', icon: Compass, run: openGuidedTour, keywords: 'welcome onboarding tutorial field guide quick start' },
    ];
    if (desktop) entries.unshift({ id: 'quick-capture', title: 'Quick capture', detail: quickCapturePath, icon: Inbox, run: openCapture, keywords: 'inbox jot timestamp journal' });
    entries.push({ id: 'plugins', title: 'Manage plugins', detail: 'Settings', icon: Settings, run: () => showModal('plugins'), keywords: 'community install extensions updates marketplace offline charts canvas visual workspace graph exploration tasks planning flashcards import inbox publish website git' });
    if (desktop) entries.push({ id: 'community-plugins', title: 'Open community plugins', detail: 'Settings', icon: Compass, run: () => showModal('community-plugins'), keywords: 'browse install catalog extensions marketplace' });
    if (desktop && importInbox && model.vault) entries.push({ id: 'import-inbox', title: 'Open Import Inbox', detail: 'Watched folder and rules', icon: Inbox,
      run: () => showModal('import-inbox'), keywords: 'file import OCR PDF metadata batch duplicate retry' });
    if (desktop && readingHighlightSync && model.vault) entries.push({ id: 'reading-highlight-sync', title: 'Open Reading Highlight Sync', detail: 'Watched KOReader exports', icon: BookOpen,
      run: () => showModal('reading-highlight-sync'), keywords: 'ebook e-reader book article highlights annotations JSON folder import' });
    if (desktop && vaultPublish && model.vault) entries.push({ id: 'vault-publish', title: 'Publish vault as website', detail: 'Vault Publish', icon: Globe,
      run: () => showModal('vault-publish'), keywords: 'export static HTML notes wiki links backlinks searchable site' });
    if (desktop && vaultGit && model.vault) entries.push({ id: 'vault-git', title: 'Open Vault Git', detail: 'Project', icon: History,
      run: () => showModal('vault-git'), keywords: 'version control history changes diff commit stage sync fetch pull push' });
    if (taskPlanner) entries.push({ id: 'tasks-planning', title: 'Open task planner', detail: 'Tasks and Planning', icon: ListChecks,
      run: () => openTaskPlanner(), keywords: 'inbox due dates recurrence priority calendar agenda kanban board journal daily weekly' });
    if (flashcards) {
      entries.push({ id: 'flashcard-review', title: 'Review flashcards', detail: 'Flashcard Review', icon: ListChecks,
        run: () => showModal('flashcard-review'), keywords: 'study cards spaced repetition recall due' });
      if (activePath && activeEditor && view !== 'read' && !model.busy) entries.push({ id: 'create-flashcard', title: 'Turn line into flashcard',
        detail: 'Flashcard Review', icon: FileText, run: openFlashcard, keywords: 'create edit flashcard question answer study selection' });
    }
    if (visualWorkspace && !model.busy) {
      entries.push({ id: 'vault-graph', title: 'Open vault graph', detail: 'Visual Workspace', icon: Network,
        run: () => openVisualWorkspace('graph'), keywords: 'project-wide backlinks connections network map tags attachments orphans' });
      if (activePath && !attachment) entries.push({ id: 'local-graph-map', title: 'Open local graph map', detail: 'Visual Workspace', icon: Network,
        run: () => openVisualWorkspace('local'), keywords: 'incoming outgoing linked notes spatial canvas' });
      entries.push({ id: 'property-board', title: 'Open note property board', detail: 'Visual Workspace', icon: Columns2,
        run: () => openVisualWorkspace('board'), keywords: 'kanban yaml status frontmatter columns' });
    }
    if (visualWorkspace && model.vault && !model.busy) {
      entries.push({ id: 'new-canvas', title: 'New canvas', detail: 'Visual Workspace', icon: Layers,
        run: () => openNewCanvas(), keywords: 'create JSON Canvas file cards groups connectors' });
      if (isCanvas(activeItem)) entries.push({ id: 'edit-canvas', title: 'Edit canvas', detail: activeItem, icon: Pencil,
        run: () => openCanvasEditor(activeItem), keywords: 'edit JSON Canvas cards groups connectors' });
    }
    if (windowsDesktop) entries.push({ id: 'capture-shortcut', title: 'Save Quick Capture shortcut', detail: 'Windows', icon: Inbox,
      run: saveCaptureShortcut, keywords: 'desktop launcher inbox capture' });
    if (panes.length === 2) entries.push({ id: 'swap-note-panes', title: 'Swap note panes', detail: 'Workspace', icon: ArrowLeftRight,
      run: swapNotePanes, keywords: 'move exchange split positions' });
    if (panes.length > 1 || (view === 'split' && note)) entries.push({ id: 'focus-other-pane', title: 'Focus other note pane', detail: 'Workspace', icon: Columns2,
      run: focusOtherPane, keywords: 'switch focus split source preview tabs' });
    if (pane.tabs.length > 1) entries.push(
      { id: 'switch-tab', title: 'Switch note tab', detail: 'Tabs', icon: ArrowLeftRight, run: () => switchNoteTab(), keywords: 'recent toggle cycle' },
      { id: 'next-tab', title: 'Next note tab', detail: 'Tabs', icon: ArrowRight, run: () => switchNoteTab(1) },
      { id: 'previous-tab', title: 'Previous note tab', detail: 'Tabs', icon: ArrowLeftRight, run: () => switchNoteTab(-1) },
    );
    if (pane.closed.length) entries.push({ id: 'reopen-tab', title: 'Reopen closed tab', detail: 'Tabs', icon: History,
      run: () => reopenTab() });
    if (activeItem) entries.push({ id: 'bookmark-file', title: activeBookmarked ? 'Remove current file bookmark' : 'Bookmark current file',
      detail: 'Project', icon: BookmarkIcon, run: toggleActiveBookmark, keywords: 'pin favorite note attachment' });
    if (activeItem && !model.busy) entries.push({ id: 'detach-note-tab', title: 'Move current tab to new window',
      detail: 'Workspace', icon: ExternalLink, run: () => detachNoteTab(activeItem), keywords: 'detach pop out tab' });
    if (activeEditor && view !== 'read') entries.push({ id: 'bookmark-block', title: 'Bookmark block under cursor',
      detail: 'Note', icon: BookmarkIcon, run: () => bookmarkCurrentBlock() });
    if (activePath && !attachment) {
      entries.push(...noteScrollActions.map(({ id, title }) => ({ id, title, detail: 'Note', icon: FileText, run: () => { scrollNote(id); } })));
      if (!visualWorkspace || !model.busy) entries.push({ id: 'local-graph', title: 'Show local graph', detail: visualWorkspace ? 'Visual Workspace' : 'Note sidebar', icon: Network, run: showLocalGraph,
        keywords: 'connections neighbors incoming outgoing backlinks linked notes' });
      if (!model.busy) entries.push({ id: 'note-properties', title: 'Edit note properties', detail: 'Note', icon: List,
        run: () => showModal('properties'), keywords: 'yaml frontmatter metadata aliases tags' });
      if (!model.busy) entries.push({ id: 'present-slides', title: 'Present slides', detail: 'Note', icon: Presentation, run: presentSlides,
        keywords: 'presentation fullscreen slideshow markdown' });
      if (desktop && model.vault && !model.busy && !recordingPhase) entries.push({ id: 'record-audio', title: 'Record audio', detail: 'Note', icon: Mic,
        run: startRecording, keywords: 'microphone voice attachment' });
      entries.push({ id: 'export-note', title: 'Print and export', detail: 'Note', icon: Printer, run: openExport, keywords: 'pdf html slides' });
      for (const mode of views) {
        if (view !== mode.id) entries.push({ id: mode.id, title: `Switch to ${mode.title}`, detail: 'Note view', icon: mode.icon, run: () => setView(mode.id) });
      }
      entries.push(...tablePaletteCommands.filter(({ id }) => id !== 'table-insert'));
      if (offlineCharts && !model.busy && view !== 'read' && activeEditor) entries.push({ id: 'offline-chart', title: 'Create offline chart',
        detail: 'Offline Charts', icon: ChartColumn, run: openOfflineChart, keywords: 'table csv plot graph bar line scatter axis' });
      if (!model.busy && view !== 'read') entries.push(...(activeEditor?.insertionCommands() ?? []), ...(activeEditor?.pasteCommands() ?? []));
    }
    if (model.vault && !model.busy) {
      if (selectedFiles?.size ? selectedMarkdownPaths.length : activePath) {
        entries.push({ id: 'format-markdown', title: 'Format Markdown', detail: selectedFiles?.size ? 'Selected notes' : 'Current note',
          icon: ListChecks, run: openMarkdownFormatting, keywords: 'bulk format bullet list markers trim trailing spaces whitespace preview' });
      }
      for (const plugin of community.forProject(vaultKey)) {
        for (const command of plugin.manifest.commands ?? []) {
          entries.push({ id: `community:${plugin.manifest.id}:${command.id}`, title: command.title,
            detail: `${plugin.manifest.name} · Community plugin`, icon: Command, run: () => runCommunityCommand(plugin, command.id) });
        }
        for (const panel of plugin.manifest.panels ?? []) {
          entries.push({ id: `community-panel:${plugin.manifest.id}:${panel.id}`, title: panel.title,
            detail: `${plugin.manifest.name} · Plugin panel`, icon: PanelsTopLeft, run: () => openCommunityPanel(plugin, panel) });
        }
      }
      entries.unshift(
        { id: 'new', title: 'New note', detail: 'Project', icon: Plus, run: () => openNewNoteDialog(), keywords: 'create markdown file' },
        { id: 'new-base', title: 'Create base', detail: 'Project', icon: List, run: () => showModal('new-base'), keywords: 'database saved view table properties' },
        { id: 'undo-vault-change', title: 'Undo last vault change', detail: 'Project', icon: History, run: undoVaultChange, keywords: 'undo bulk merge normalization links attachments restore' },
        { id: 'repair-vault-links', title: 'Repair broken links', detail: 'Project', icon: Link2,
          run: () => showModal('repair-vault-links'), keywords: 'fix broken embeds Markdown Canvas replace destination' },
        { id: 'consolidate-attachments', title: 'Consolidate duplicate attachments', detail: 'Project', icon: Paperclip,
          run: () => showModal('consolidate-attachments'), keywords: 'deduplicate identical files images audio attachments' },
      );
      entries.splice(1, 0, { id: 'import-pdf', title: 'Import PDF', detail: 'Create a Markdown note', icon: FileText,
        run: () => showModal('import-pdf'), keywords: 'extract scanned document OCR re-OCR' });
      entries.push(
        { id: 'attachment-settings', title: 'Attachment settings', detail: 'Project', icon: Paperclip, run: openAttachmentSettings, keywords: 'folder location screenshots files media' },
        { id: 'attachment-inspector', title: 'Attachment inspector', detail: 'Project', icon: Paperclip,
          run: () => showModal('attachment-inspector'), keywords: 'scan check broken embeds duplicate images unused orphan files' },
        { id: 'timestamped-note', title: 'New timestamped note', detail: 'Project', icon: Plus, run: createTimestampedNote, keywords: 'create markdown timestamp scratch note' },
        { id: 'new-folder', title: 'New folder', detail: 'Project', icon: FolderPlus, run: () => openNewFolderDialog() },
        { id: 'new-template', title: 'Create template', detail: 'Templates', icon: Plus, run: () => showModal('new-template') },
        { id: 'note-from-template', title: 'New note from template', detail: 'Templates', icon: FileText, run: openNoteFromTemplate },
        { id: 'daily', title: 'Open today’s note', detail: 'Journal', icon: CalendarDays, run: () => runJournalNote('daily'), keywords: 'journal daily note today' },
        { id: 'weekly', title: 'Open this week’s note', detail: 'Journal', icon: CalendarDays, run: () => runJournalNote('weekly'), keywords: 'journal weekly note template' },
        { id: 'journal-calendar', title: 'Open journal calendar', detail: 'Journal', icon: CalendarDays, run: openJournalCalendar, keywords: 'month date picker daily weekly' },
        { id: 'refresh', title: 'Refresh project', detail: 'Project', icon: RefreshCw, run: refresh, keywords: 'rescan reload files' },
        { id: 'recovery', title: 'File Recovery', detail: 'Project', icon: History, run: openRecovery, keywords: 'restore snapshots backups outside edits unsaved drafts' },
      );
      if (currentDailyDate) entries.push(
        { id: 'previous-daily', title: 'Previous daily note', detail: 'Journal', icon: ChevronLeft, run: () => stepDailyNote(-1) },
        { id: 'next-daily', title: 'Next daily note', detail: 'Journal', icon: ChevronRight, run: () => stepDailyNote(1) },
      );
      if (activePath && !attachment) entries.push(...fileCommands(activePath));
      if (activePath && activeEditor && view !== 'read') entries.push({ id: 'extract-selection', title: 'Extract selection to a new note', detail: 'Note composer', icon: Scissors,
        keywords: 'split selected text separate', run: () => openExtraction(activeEditor?.selectedRange()) });
      if (sections[currentHeading]) entries.push({ id: 'extract-section', title: 'Extract current heading section', detail: 'Note composer', icon: Scissors,
        keywords: 'split heading outline separate', run: () => extractSection(sections[currentHeading]) });
    }
    if (activePath && !model.busy) entries.push({ id: 'save', title: 'Save note', detail: 'Project', icon: Save, run: async () => { await note?.flush(); } });
    return entries.map((entry) => ({ ...entry, shortcut: shortcutLabel(keyboard, entry.id) ?? entry.shortcut }));
  });

  const paletteHeadings = $derived((attachment ? [] : sections).map((section, index): PaletteEntry => ({
    id: section.id, title: section.title, detail: `H${section.level} · ${activeTitle}`, icon: ListTree,
    run: () => jumpTo(section, index),
  })));
  const paletteBookmarks = $derived(currentBookmarks.map((bookmark): PaletteEntry => ({
    id: bookmarkId(bookmark), ...bookmarkLabel(bookmark), icon: BookmarkIcon, run: () => openBookmark(bookmark),
  })));

  function paletteNotes(query: string): PaletteEntry[] {
    return model.search(query).map((note) => ({
      id: note.path, title: note.title, detail: note.detail, icon: FileText,
      run: () => select({ path: note.path, kind: 'note' }),
    }));
  }

  async function runPaletteEntry(entry: PaletteEntry) {
    closeModal();
    try { await entry.run(); }
    catch (error) { uiError = message(error); }
  }
</script>

<svelte:document onvisibilitychange={() => { if (!desktop && document.hidden) void model.flush(); }} />
<svelte:window bind:innerWidth={viewportWidth} onkeydowncapture={shortcuts} oncontextmenu={blockBrowserContextMenu}
  ondragover={preventFileNavigation} ondrop={preventFileNavigation}
  onresize={async () => { if (recentVaultTrigger) { await tick(); positionRecentVaults(); } }}
  onkeydown={dismissDrawer} onpointerdowncapture={dismissAutoSidebar}
  onafterprint={releasePrintSurface}
  onstorage={(event) => {
    if (event.key === bookmarksStorageKey) bookmarks = loadBookmarks();
    if (event.key?.startsWith(sampleNoteStoragePrefix)) model.syncSamples();
  }}
  onfocus={() => { void checkEditorFile(true); void checkVaultTree(); void model.runScheduledBackups(); }}
  onpagehide={() => { if (!desktop) void model.flush(); }} />

{#snippet dockHandle(panel: Panel)}
  {#if !compact}
    <div class="dock-splitter" class:dock-splitter-start={layout.panels[panel].side === 'right'}>
      <ResizeHandle label={panel === 'explorer' ? 'Resize project sidebar' : 'Resize note sidebar'} controls={`dock-${panel}`}
        value={layout.panels[panel].autoHide ? layout.panels[panel].width : widths[panel]} {...sideLimits} reverse={layout.panels[panel].side === 'right'}
        onresize={(width) => resizePanel(panel, width)} oncommit={() => saveLayout(layout)} />
    </div>
  {/if}
{/snippet}

{#snippet paletteControl()}
  <button class="icon-button" title={shortcutLabel(keyboard, 'palette') ?? 'Command palette'} aria-label="Command palette" bind:this={paletteButton} onclick={() => openPalette()}><Command size={18} /></button>
{/snippet}

<svelte:head>
  {#if !desktop}<title>{windowTitle(displayPath === 'Lode' ? '' : displayPath)}</title>{/if}
</svelte:head>

<div class="workspace" data-lode-part="workspace" data-status-bar={layout.statusBar} class:status-hidden={layout.statusBar === 'off' || layout.statusBarAutoHide} style:--workspace-columns={columns}
  style:--workspace-areas={`"topbar ${order.map(() => 'topbar').join(' ')}" "rail ${order.join(' ')}"`}
  style:--rail-width={`${railWidth}px`} style:--rail-space={`${railSpace}px`} style:--sidebar-edge={`${layout.toolRail === 'auto' ? 5 : railSpace}px`}
  style:--workspace-reading-width={readingWidths[layout.readingWidth]}>
  <header class="workspace-bar" data-lode-part="workspace-bar" aria-label="Workspace layout">
    <div class="workspace-tools">
      <span class="workspace-brand">
        <svg class="workspace-mark" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="m4 11 6-6 6 6M6.5 14l3.5-3.5 3.5 3.5" />
        </svg>
        Lode
      </span>
      <button id="toggle-project-sidebar" class="icon-button" title={explorer ? 'Hide project sidebar' : 'Show project sidebar'} aria-label="Toggle project sidebar"
        aria-pressed={explorer} onclick={() => togglePanel('explorer')} oncontextmenu={(event) => sidebarContextMenu(event, 'explorer')}><PanelLeft size={17} /></button>
      {#if layout.toolRail === 'hidden'}
        {@render paletteControl()}
        <button class="icon-button" title="Layout" aria-label="Layout" onclick={() => showModal('layout')}><PanelsTopLeft size={18} /></button>
      {/if}
    </div>
    <div class="workspace-tabs">
      {#each panes as current, index (paneUI[index])}
        <NoteTabs pane={current} id={paneUI[index].id} disabled={model.busy}
          label={panes.length === 1 ? 'Open files' : index === 0 ? 'Open files in first note pane' : 'Open files in second note pane'}
          emptyLabel={panes.length === 1 ? model.vault?.name ?? 'Workspace' : 'No open files'}
          focused={panes.length > 1 && index === focusedPane}
          onfocuspane={() => { if (!model.busy) focusedPane = index; }} onopen={(path) => openFileTab(path, index)}
          onclose={(path) => activateTabs(closeTab(current, path), index)} onpin={(path) => setPane(index, pinTab(current, path))}
          onstack={() => setPane(index, { ...current, stacked: !current.stacked })} ondetach={(path) => detachNoteTab(path, index)}
          onstep={(direction) => activateTabs(stepTab(current, direction), index)} onreopen={() => reopenTab(index)} />
      {/each}
    </div>
    <div class="workspace-tools">
      <button class="icon-button" title={panes.length === 2 ? 'Join note panes' : 'Split notes'} aria-label={panes.length === 2 ? 'Join note panes' : 'Split notes'}
        aria-pressed={panes.length === 2} disabled={model.busy} onclick={toggleNoteSplit}><Columns2 size={18} /></button>
      <button id="toggle-note-sidebar" class="icon-button" title={linksPanel ? 'Hide note sidebar' : 'Show note sidebar'} aria-label="Toggle note sidebar"
        aria-pressed={linksPanel} onclick={() => togglePanel('details')} oncontextmenu={(event) => sidebarContextMenu(event, 'details')}><PanelRight size={18} /></button>
    </div>
  </header>

  {#if layout.toolRail !== 'hidden'}
  <nav class="rail" class:auto-hide={layout.toolRail === 'auto'} data-lode-part="tool-rail" aria-label="Workspace tools">
    <button class="icon-button" title="Workspaces" aria-label="Workspaces" disabled={model.busy} onclick={showWorkspaces}><Layers size={19} /></button>
    {@render paletteControl()}
    {#if desktop}<button class="icon-button" title="Quick capture" aria-label="Quick capture" disabled={model.busy} onclick={openCapture}><Inbox size={18} /></button>{/if}
    <div class="rail-spacer"></div>
    <button class="icon-button" title="Settings" aria-label="Settings" onclick={() => showModal('settings')}><Settings size={18} /></button>
    <button class="icon-button" title="Layout" aria-label="Layout" onclick={() => showModal('layout')}><PanelsTopLeft size={18} /></button>
    <button class="icon-button" title="Appearance" aria-label="Appearance" onclick={() => openAppearance()}><Palette size={18} /></button>
    <button class="icon-button" title="Open project" aria-label="Open project" disabled={model.busy} onclick={openFolder}><FolderOpen size={19} /></button>
  </nav>
  {/if}

  {#if compact && drawer}
    <button class="drawer-scrim" aria-label="Close sidebar" onclick={() => drawer = undefined}></button>
  {/if}

  {#if explorer || autoExplorer}
    <aside id="dock-explorer" class="explorer dock-panel" data-lode-part="explorer" data-side={layout.panels.explorer.side} data-drawer={compact ? '' : undefined}
      class:dock-right={layout.panels.explorer.side === 'right'} class:drawer={compact && explorer} class:auto-hide={autoExplorer}
      class:revealed={explorer || menuRequest?.surface === 'explorer'} class:edge-top={sharedAutoEdge}
      style:--dock-width={`${compact ? 290 : layout.panels.explorer.width}px`} aria-label="Project sidebar"
      oncontextmenu={(event) => sidebarContextMenu(event, 'explorer')}>
      {@render dockHandle('explorer')}
      <div class="vault-heading">
        <span class="vault-label">Project</span>
        <div class="vault-name" title={model.vault?.root ?? 'Sample project'}>{model.vault?.name ?? 'Sample project'}</div>
      </div>
      <button class="side-search" onclick={() => openPalette('notes')}><Search size={16} /><span>Find a note</span>
        {#if shortcutLabel(keyboard, 'search-notes') ?? shortcutLabel(keyboard, 'palette')}
          <kbd>{shortcutLabel(keyboard, 'search-notes') ?? shortcutLabel(keyboard, 'palette')}</kbd>
        {/if}
      </button>
      <div class="vault-tabbar">
        <div class="section-tabs vault-tabs" role="tablist" aria-label="Project sidebar views">
          {#each explorerTabs as tab (tab)}
            <button id={`tab-${tab}`} role="tab" aria-controls={`panel-${tab}`} aria-selected={layout.explorerTab === tab} tabindex={layout.explorerTab === tab ? 0 : -1}
              aria-label={explorerLabels[tab]} title={explorerLabels[tab]} class:vault-search-tab={tab === 'search'}
              onclick={() => tab === 'search' ? showVaultSearch() : showExplorer(tab)} onkeydown={(event) => sidebarKeys(event, explorerTabs, layout.explorerTab, showExplorer)}>
              {#if tab === 'search'}<Search size={15} />{:else}{explorerLabels[tab]}{/if}
            </button>
          {/each}
        </div>
        {#if model.vault && layout.explorerTab === 'files'}
          <span class="section-actions">
            <button class="icon-button small" aria-label="Refresh project" title="Refresh project" disabled={model.busy} onclick={refresh}><RefreshCw size={15} /></button>
            <button class="icon-button small" aria-label="New note" title="New note" disabled={model.busy} onclick={() => openNewNoteDialog()}><Plus size={17} /></button>
          </span>
        {/if}
      </div>
      <div id="panel-files" class="sidebar-content files-panel" role="tabpanel" aria-labelledby="tab-files" hidden={layout.explorerTab !== 'files'}>
        <div class="file-tree-options">
          <select aria-label="Sort files and folders" value={treePreferences.sort}
            onchange={(event) => setTreePreferences({ ...treePreferences, sort: event.currentTarget.value as TreeSort })}>
            <option value="name-asc">Name A–Z</option>
            <option value="name-desc">Name Z–A</option>
            <option value="folders-first">Folders first</option>
          </select>
          <div class="section-actions">
            {#if model.vault}
              <button class="icon-button small" aria-label="New folder" title="New folder" disabled={model.busy} onclick={() => openNewFolderDialog()}><FolderPlus size={15} /></button>
              <button class="icon-button small" aria-label="Select files" title="Select files" aria-pressed={!!selectedFiles}
                disabled={model.busy} onclick={() => selectedFiles = selectedFiles ? undefined : new Set()}><ListChecks size={15} /></button>
            {/if}
            {#if hiddenFolders.size}
              <button class="icon-button small" title={showHiddenFolders ? 'Hide hidden folders' : 'Show hidden folders'} aria-label="Show hidden folders"
                aria-pressed={showHiddenFolders} onclick={toggleShowHidden}><EyeOff size={15} /></button>
            {/if}
          </div>
        </div>
        {#if selectedFiles}
          <div class="file-selection">
            <button class="secondary" disabled={!selectedFiles.size || model.busy} onclick={() => openMoveDialog([...selectedFiles ?? []])}>Move selected ({selectedFiles.size})</button>
            <button class="secondary" disabled={!selectedMarkdownPaths.length || model.busy} onclick={openMarkdownFormatting}>Format selected</button>
            <button class="icon-button small" title="Clear selection" aria-label="Clear selection" disabled={model.busy} onclick={() => selectedFiles = undefined}><X size={15} /></button>
          </div>
        {/if}
        {#key vaultKey}
          <VaultTree entries={visibleTree} active={activeItem} contextPath={menuRequest?.surface === 'explorer' ? menuRequest.row : undefined} disabled={model.busy} writable={Boolean(model.vault)} {selectedFiles} sort={treePreferences.sort}
            {hiddenFolders} folderNotes={treePreferences.folderNotes} reveal={revealFolder} ontoggleselection={toggleFileSelection}
            onselect={selectFromTree} oncontextmenu={treeContextMenu} onrootmenu={treeRootContextMenu} onmove={moveTreeEntry} />
        {/key}
      </div>
      <div id="panel-search" class="sidebar-content" role="tabpanel" aria-labelledby="tab-search" hidden={layout.explorerTab !== 'search'}>
        {#if layout.explorerTab === 'search'}
          <VaultSearch {model} client={searchClient} {vaultKey} hiddenFolders={treePreferences.hidden} {bookmarkIds}
            bind:query={vaultQuery} bind:matchCase={vaultSearchMatchCase}
            onopen={openSearchResult} onbookmark={toggleBookmark} oncopy={copy} onrefresh={refresh} onocrsetup={() => showModal('paste')} />
        {/if}
      </div>
      <div id="panel-bookmarks" class="sidebar-content" role="tabpanel" aria-labelledby="tab-bookmarks" hidden={layout.explorerTab !== 'bookmarks'}>
        {#if layout.explorerTab === 'bookmarks'}
          <BookmarksPanel bookmarks={currentBookmarks} groups={bookmarkGroups} disabled={model.busy} onopen={openBookmark}
            onremove={toggleBookmark} ongroup={updateBookmarkGroup} onremovegroup={removeBookmarkGroup} onmove={moveBookmark} />
        {/if}
      </div>
      <div id="panel-tags" class="sidebar-content" role="tabpanel" aria-labelledby="tab-tags" hidden={layout.explorerTab !== 'tags'}>
        {#if layout.explorerTab === 'tags'}
          <TagBrowser tags={model.tagIndex} selected={selectedTag} indexing={model.indexing} canRename={Boolean(model.vault)} disabled={model.busy}
            onselect={(name) => selectedTag = name} onopen={(path) => selectFromTree({ kind: 'note', path })} onrename={openTagRename} />
        {/if}
      </div>
      <footer class="vault-footer">
        {#if recentVaults.length}
          <button class="folder-button" aria-haspopup="dialog" disabled={model.busy} onclick={(event) => showModal('recent-vaults', event.currentTarget)}><History size={16} /><span>Recent projects</span><ArrowRight size={15} /></button>
        {/if}
        <button class="folder-button" disabled={model.busy} onclick={openFolder}><FolderOpen size={16} /><span>Open project</span><ArrowRight size={15} /></button>
      </footer>
    </aside>
  {/if}

  <main class="document" data-lode-part="document">
    {#if importingAttachments}<div class="notice" role="status">Saving attachments…</div>{/if}
    {#if recordingPhase}
      <div class="notice">
        <span role="status">{recordingPhase === 'permission' ? 'Requesting microphone access…' : recordingPhase === 'saving' ? 'Saving audio recording…' : `Recording audio for ${noteTitle(recordingNote)}…`}</span>
        {#if recordingPhase === 'recording'}<button onclick={() => recording?.stop()}>Stop recording</button>{/if}
      </div>
    {/if}

    {#if uiError || model.error || model.recoveryError}
      <div class="notice" role="alert">
        <span>{uiError || model.error || model.recoveryError}</span>
        <button class="icon-button small" aria-label="Dismiss message" onclick={() => { uiError = ''; model.error = ''; model.recoveryError = ''; }}><X size={16} /></button>
      </div>
    {/if}

    <div class="document-panes" bind:this={notePanes} class:multiple={panes.length > 1} class:stack-notes={viewportWidth < 750}>
      {#each panes as current, index (paneUI[index])}
        {@const ui = paneUI[index]}
        {@const id = ui.id}
        {@const document = model.documents.get(current.active)}
        {@const mode = current.view ?? layout.view}
        {@const colors = theme.headings[JSON.stringify([theme.mode, vaultKey, current.active])]}
        {@const coloredSections = colors && document ? noteOutline(document.draft) : []}
        {@const activeTab = current.tabs.findIndex((tab) => tab.path === current.active)}
        {@const stackTabs = current.stacked && activeTab >= 0}
        <section class="document-pane" data-lode-part="note-pane" data-active={index === focusedPane ? '' : undefined} aria-label={index === 0 ? 'First note pane' : 'Second note pane'}
          class:stacked-tabs={stackTabs} style:grid-template-columns={stackTabs ? current.tabs.map((_, tab) => tab === activeTab ? 'minmax(0, 1fr)' : 'var(--stacked-tab-size)').join(' ') : undefined}
          onfocusin={() => { if (!model.busy) focusedPane = index; }}
          onpointerdown={() => { if (!model.busy) focusedPane = index; }}>
          {#if stackTabs}
            <div class="stacked-tab-list" role="tablist" aria-label="Stacked note tabs">
              {#each current.tabs as tab, tabIndex (tab.path)}
                <button id={`${id}-tab-${tabIndex}`} class="stacked-note-tab" data-lode-part="note-tab" data-pinned={tab.pinned ? '' : undefined}
                  role="tab" aria-selected={tabIndex === activeTab} aria-controls={`${id}-content`} tabindex={tabIndex === activeTab ? 0 : -1}
                  style:grid-column={tabIndex + 1} title={tab.path} disabled={model.busy} onclick={() => openFileTab(tab.path, index)}
                  onkeydown={(event) => stackedTabKeys(event, index, tabIndex)}>
                  <span>{isMarkdown(tab.path) ? noteTitle(tab.path) : fileName(tab.path)}</span>
                </button>
              {/each}
            </div>
          {/if}
          <div class="pane-content" id={id + '-content'} role={current.active ? 'tabpanel' : undefined}
            style:grid-column={stackTabs ? activeTab + 1 : undefined}
            aria-labelledby={current.active ? id + '-tab-' + activeTab : undefined}>
            {#if document}
              {#if document.outsideVersion !== undefined}
                <div class="notice" role="status">
                  <span>This note also changed outside Lode.</span>
                  <button disabled={model.busy} onclick={() => resolveConflict('mine', document)}>Keep my edits</button>
                  <button disabled={model.busy} onclick={() => resolveConflict('outside', document)}>Use the other version</button>
                  <button disabled={model.busy} onclick={() => { focusedPane = index; void showModal('compare'); }}>Compare</button>
                </div>
              {:else if document.recoveredDraft && !document.recoveryError}
                <div class="notice" role="status">
                  <span>An unsaved draft is available.</span>
                  <button onclick={() => { focusedPane = index; void openRecovery(); }}>File Recovery</button>
                  <button class="icon-button small" aria-label="Dismiss draft message" onclick={() => document.recoveredDraft = false}><X size={16} /></button>
                </div>
              {/if}
              {#if document.saveError || (document.recoveryError && currentModal !== 'compare')}
                <div class="notice" role="alert">
                  <span>{document.saveError || document.recoveryError}</span>
                  {#if document.saveError}
                    <button onclick={() => document.flush()}>Retry save</button>
                    <button onclick={() => copy(document.draft)}>Copy draft</button>
                    <button onclick={() => reload(document)}>Reload</button>
                  {:else}
                    <button class="icon-button small" aria-label="Dismiss message" onclick={() => document.recoveryError = ''}><X size={16} /></button>
                  {/if}
                </div>
              {/if}

              <div class="note-panes" role="presentation" data-lode-part="note" data-note-view={mode} data-note-path={document.active} class:split={mode === 'split'} class:stacked={stacked || (panes.length > 1 && viewportWidth < 1200)}
                ondragover={dragAttachmentOver} ondrop={(event) => dropAttachments(event, document, index)}
                style:--source-share={layout.splitShare + 'fr'} style:--preview-share={100 - layout.splitShare + 'fr'}>
                {#if mode !== 'read'}
                  <div id={id + '-editor'} class="editor-pane" data-lode-part="editor-pane" role="presentation" inert={model.busy}
                    oncontextmenu={(event) => editorContextMenu(event, index)}>
                    {#await loadEditor()}
                      <p class="pane-placeholder">Opening editor…</p>
                    {:then { default: Editor }}
                      {#key JSON.stringify([vaultKey, document.active, document.documentRevision])}
                        <Editor bind:this={ui.editor} value={document.draft} live={mode === 'live'} fileChangePending={model.managingFiles}
                          showLineNumbers={layout.lineNumbers} toolbar={layout.formattingToolbar}
                          path={document.active} vault={model.vault} resolver={model.resolver} heading={ui.heading} readNote={readPreviewNote}
                           {offlineCharts} {markdownLint} searchEmbeds={searchEmbeds[index]} baseEmbeds={baseEmbeds[index]} canvasEmbeds={visualWorkspace ? canvasEmbeds[index] : undefined} {planningCheckbox} headingColors={colors && new Map(coloredSections.flatMap((section) => colors[section.id] ? [[section.from, colors[section.id]]] : []))}
                           caret={caretPreferences} typography={theme.typography} {keyboard} {pdfOcr} ontoggleoverwrite={() => updateCaret({ overwrite: !caretPreferences.overwrite })}
                          oncommanderror={(error) => uiError = message(error)}
                          onattach={(files, insert) => importAttachments(document, files, insert)}
                          oncopy={copy} oninserttemplate={(slash) => { focusedPane = index; return openInsertTemplate(slash); }}
                          onchange={(value, changes) => { ui.heading = undefined; document.change(value, changes); }}
                          onselection={(position, counts) => { ui.cursor = position; ui.editorSelection = counts; }}
                          onnavigate={(link) => navigate(link, index)}
                          onwikisuggestions={(query) => model.wikiSuggestions(document.active, query,
                            index === focusedPane ? () => sections.map(({ title }) => title) : undefined)}
                          oncreatelink={(path) => createLinkedNote(path, index)} onpaste={pasted} transform={pasteTransform} />
                      {/key}
                    {:catch error}
                      <p class="pane-placeholder">{message(error)}</p>
                    {/await}
                  </div>
                {/if}
                {#if mode === 'split'}
                  <ResizeHandle label="Resize source pane" controls={id + '-editor'}
                    orientation={stacked || (panes.length > 1 && viewportWidth < 1200) ? 'horizontal' : 'vertical'}
                    value={layout.splitShare} {...splitLimits} proportional onresize={(splitShare) => layout = { ...layout, splitShare }}
                    oncommit={() => saveLayout(layout)} />
                {/if}
                {#if mode === 'read' || mode === 'split'}
                  {#key JSON.stringify([vaultKey, document.active])}
                    <Preview source={document.draft} title={mode === 'read' ? noteTitle(document.active) : undefined} path={document.active}
                       vault={model.vault} resolver={model.resolver} heading={ui.heading} readNote={readPreviewNote} {offlineCharts} searchEmbeds={searchEmbeds[index]} baseEmbeds={baseEmbeds[index]} canvasEmbeds={visualWorkspace ? canvasEmbeds[index] : undefined}
                      tasksDisabled={model.busy} ontoggletask={(source, offset, checked) => togglePreviewTask(document, index, source, offset, checked)}
                      headingColors={colors && new Map(coloredSections.flatMap((section, index) => colors[section.id] ? [[index, colors[section.id]]] : []))}
                      onselection={(text) => ui.previewSelection = selectionCounts(text)}
                      onnavigate={(link) => navigate(link, index)} oncontextmenu={(event) => previewContextMenu(event, index)} />
                  {/key}
                {/if}
              </div>
            {:else if current.active && !isMarkdown(current.active) && model.vault}
              {#key JSON.stringify([vaultKey, current.active])}
                {#if isBase(current.active)}
                  {#await loadBaseFile()}
                    <p class="pane-placeholder" role="status">Opening base…</p>
                  {:then { default: BaseFile }}
                    <BaseFile {model} path={current.active} initialView={ui.baseView} onopen={(path) => openFileTab(path, index)} oncopy={copy} />
                  {:catch}
                    <p class="pane-placeholder" role="alert">Could not load Bases.</p>
                  {/await}
                {:else if visualWorkspace && isCanvas(current.active)}
                  {#await loadCanvasPreview()}
                    <p class="pane-placeholder">Opening Canvas preview…</p>
                  {:then { default: CanvasPreview }}
                    {#key model.canvasChange}
                      <CanvasPreview path={current.active} vault={model.vault} entries={model.entries}
                        onedit={() => openCanvasEditor(current.active)} oncopy={copy}
                        onopen={(path, subpath) => openFileAtFragment(path, linkFragment(subpath ?? ''), index)} onnavigate={(link) => navigate(link, index)} />
                    {/key}
                  {:catch}
                    <p class="pane-placeholder" role="alert">Could not load the Canvas preview.</p>
                  {/await}
                {:else}<NoteAttachment path={current.active} vault={model.vault} match={ui.attachmentMatch} />{/if}
              {/key}
            {:else}
              <div class="empty-state full"><FileText size={34} /><h1>{current.active ? 'Note unavailable' : 'Open a note'}</h1>
                {#if model.vault && !model.notes.length}
                  <p>Add a Markdown note.</p>
                  <button class="primary" disabled={model.busy} onclick={() => { focusedPane = index; void openNewNoteDialog(); }}><Plus size={16} /> New note</button>
                {:else}
                  <p>{current.active ? 'Try another tab or open a note from Files.' : 'Browse Files or search the project.'}</p>
                  <button class="primary" disabled={model.busy} onclick={() => { focusedPane = index; void openPalette('notes'); }}><Search size={16} /> Find a note</button>
                {/if}
              </div>
            {/if}
          </div>
        </section>
      {/each}
    </div>
  </main>

  {#if linksPanel || autoDetails}
    <aside id="dock-details" class="note-sidebar dock-panel" data-lode-part="note-sidebar" data-side={layout.panels.details.side} data-drawer={compact ? '' : undefined}
      class:dock-right={layout.panels.details.side === 'right'} class:drawer={compact && linksPanel} class:auto-hide={autoDetails}
      class:revealed={linksPanel || menuRequest?.surface === 'details'} class:edge-bottom={sharedAutoEdge}
      style:--dock-width={`${compact ? 290 : layout.panels.details.width}px`} aria-label="Note sidebar"
      oncontextmenu={(event) => sidebarContextMenu(event, 'details')}>
      {@render dockHandle('details')}
      {#if localGraphOpen}
        <div class="local-graph-header">
          <h2>Local graph</h2>
          <button class="icon-button small" aria-label="Close local graph" title="Close local graph" bind:this={closeGraphButton}
            onclick={closeLocalGraph}><X size={16} /></button>
        </div>
        <div class="sidebar-content backlinks">
          {#if activePath}
            {#await loadLocalGraph()}
              <p class="panel-empty" role="status">Loading local graph…</p>
            {:then { default: LocalGraph }}
              {#key JSON.stringify([vaultKey, activePath])}
                <LocalGraph {model} path={activePath} onopen={openGraphNeighbor} />
              {/key}
            {:catch error}<p class="panel-empty" role="alert">{message(error)}</p>{/await}
          {:else}<p class="panel-empty">Open a note to see its direct links.</p>{/if}
        </div>
      {:else}
        <div class="section-tabs sidebar-tabs" role="tablist" aria-label="Note sidebar views">
          {#each detailsTabs as tab (tab)}
            <button id={`tab-${tab}`} role="tab" aria-controls={`panel-${tab}`} aria-selected={sidebarTab === tab}
              tabindex={sidebarTab === tab ? 0 : -1} onclick={() => showSidebar(tab)}
              onkeydown={(event) => sidebarKeys(event, detailsTabs, sidebarTab, showSidebar)}>{detailsLabels[tab]}</button>
          {/each}
        </div>
        <div class="sidebar-content" id="panel-outline" role="tabpanel" aria-labelledby="tab-outline" hidden={sidebarTab !== 'outline'}>
          {#if sidebarTab === 'outline' && activePath && !attachment}
            {#key activePath}
              <Outline {sections} colors={previewColors} readonly={model.busy} selected={currentHeading} bookmarked={bookmarkedSections}
                contextRow={menuRequest?.surface === 'details' ? menuRequest.row : undefined}
                onjump={jumpFromOutline} onmove={reorderSection} oncontextmenu={outlineContextMenu}
                onextract={model.vault ? extractSection : undefined}
                onbookmark={(section) => toggleBookmark(headingBookmark(section))}
                oncolor={(section) => { colorHeading = section; void showModal('heading-color'); }} />
            {/key}
          {:else}<p class="panel-empty">Open a note to see its outline.</p>{/if}
        </div>
        <div class="sidebar-content" id="panel-footnotes" role="tabpanel" aria-labelledby="tab-footnotes" hidden={sidebarTab !== 'footnotes'}>
          {#if sidebarTab === 'footnotes' && note && !attachment}
            <FootnotesPanel footnotes={noteFootnotes(draft)} disabled={model.busy} onjump={jumpToFootnote} />
          {:else}<p class="panel-empty">Open a note to see its footnotes.</p>{/if}
        </div>
        {#each linkTabs as tab (tab)}
          <div class="sidebar-content backlinks" id={`panel-${tab}`} role="tabpanel" aria-labelledby={`tab-${tab}`} hidden={sidebarTab !== tab}>
            {#if sidebarTab === tab && activePath}
              {#await loadNoteLinks()}
                <p class="panel-empty" role="status">Loading links…</p>
              {:then { default: NoteLinks }}
                {#key JSON.stringify([vaultKey, activePath])}
                  <NoteLinks {model} path={activePath} mode={tab} onjump={jumpToOccurrence} onnavigate={navigate} onlocalgraph={showLocalGraph}
                    contextRow={menuRequest?.surface === 'details' ? menuRequest.row : undefined} oncontextmenu={noteLinksContextMenu} />
                {/key}
              {:catch error}<p class="panel-empty" role="alert">{message(error)}</p>{/await}
            {:else}<p class="panel-empty">Open a note to see its links.</p>{/if}
          </div>
        {/each}
      {/if}
    </aside>
  {/if}

  {#if layout.statusBar !== 'off'}
    {@const detailed = layout.statusBar === 'detailed'}
    <footer class="status-bar" class:auto-hide={layout.statusBarAutoHide} class:revealed={menuRequest?.surface === 'status'}
      data-lode-part="status-bar" aria-label="Status bar" oncontextmenu={statusContextMenu}>
      <div class="status-left">
        <span class="status-feedback" role={layout.statusBarAutoHide ? undefined : 'status'} title={feedback || undefined}>{feedback}</span>
        {#if !feedback}<span title={vaultStatus}>{vaultStatus}</span>{/if}
      </div>
      {#if note}
        <div class="status-right">
          {#if view !== 'read' && (detailed || caretPreferences.overwrite)}
            <span class="status-typing" class:status-warning={caretPreferences.overwrite}
              title={shortcutLabel(keyboard, 'overwrite') ? `Toggle overwrite (${shortcutLabel(keyboard, 'overwrite')})` : 'Typing mode'}>{caretPreferences.overwrite ? 'Overwrite' : 'Insert'}</span>
          {/if}
          <span title="Words in the Markdown source">{countFormat.format(wordCount)} {wordCount === 1 ? 'word' : 'words'}</span>
          {#if wordCount}
            <span class="status-reading" title={`Estimated reading time at ${readingWordsPerMinute} words per minute`}>{readingTime} min read</span>
          {/if}
          {#if selectionSize}
            <span class="status-selection" title="Words and characters in the selection">
              {countFormat.format(selectionSize.words)} {selectionSize.words === 1 ? 'word' : 'words'} · {countFormat.format(selectionSize.characters)} chars selected
            </span>
          {/if}
          {#if detailed}
            <span class="status-characters" title="Characters in the Markdown source, including spaces and line breaks">{countFormat.format(noteSize.characters)} {noteSize.characters === 1 ? 'character' : 'characters'}</span>
            <span class="status-lines" title="Lines in the Markdown source">{countFormat.format(noteSize.lines)} {noteSize.lines === 1 ? 'line' : 'lines'}</span>
            {#if note.lastSavedAt !== undefined}
              <time class="status-save-time" datetime={new Date(note.lastSavedAt).toISOString()} title={'Last saved ' + fullSaveTime.format(note.lastSavedAt)}>
                Last saved {shortSaveTime.format(note.lastSavedAt)}
              </time>
            {/if}
          {/if}
          <span class="status-save" class:status-warning={Boolean(note.saveError) || note.outsideVersion !== undefined}>
            {#if saveStatus === 'Saved'}<CircleCheck size={13} />{/if}{saveStatus}
          </span>
        </div>
      {/if}
    </footer>
  {/if}
  {#if layout.statusBar === 'off' || layout.statusBarAutoHide}
    <div class="status-toast" role="status">{feedback}</div>
  {/if}
</div>

{#if guidedTourOpen}
  <GuidedTour {desktop} paletteShortcut={shortcutLabel(keyboard, 'palette')} onclose={closeGuidedTour} />
{/if}

{#if performanceSettings.hoverPreviews && notePanes && !model.busy && !currentModal && !guidedTourOpen && !menuRequest && !presentation}
  {#await loadLinkHoverPreview() then { default: LinkHoverPreview }}
    {#key vaultKey}<LinkHoverPreview root={notePanes} {model} />{/key}
  {/await}
{/if}

{#if menuRequest}
  {#key menuRequest}
    <ContextMenu request={menuRequest} onclose={() => menuRequest = undefined} onchoose={chooseContextAction} />
  {/key}
{/if}

{#if printable}
  <div class="print-surface" bind:this={printSurface}>{@html printable.markup}</div>
{/if}

{#snippet settingsTransfer(kind: SettingsFileKind)}
  <fieldset class="palette-group settings-transfer" aria-busy={settingsTransferBusy}>
    <legend>{kind === 'theme' ? 'Theme sharing' : 'Settings backup'}</legend>
    <p class="muted setting-description">{kind === 'theme'
      ? 'Use JSON for colors and fonts. Use .lode-theme for CSS and assets.'
      : 'Includes app preferences and project details like paths and bookmarks. Excludes installed CSS themes and snippets.'}</p>
    <div class="recovery-actions">
      <button class="secondary" disabled={settingsTransferBusy} onclick={() => transferSettings(kind, 'export')}>Export {kind === 'theme' ? 'palette' : kind}</button>
      <button class="secondary" disabled={settingsTransferBusy} onclick={() => transferSettings(kind, 'import')}>Import {kind === 'theme' ? 'palette' : kind}</button>
    </div>
    {#if settingsTransferStatus}<p class="setting-description" role="status">{settingsTransferStatus}</p>{/if}
  </fieldset>
{/snippet}

<dialog data-lode-part="dialog" data-dialog={currentModal} class:command-dialog={currentModal === 'palette'} class:settings-dialog={isSettingsPage(currentModal)}
  class:attachment-inspector-dialog={currentModal === 'attachment-inspector' || currentModal === 'format-markdown'}
  class:visual-workspace-dialog={currentModal === 'visual-workspace' || currentModal === 'vault-properties' || currentModal === 'tasks-planning' || currentModal === 'import-inbox' || currentModal === 'vault-git' || currentModal === 'edit-canvas'}
  class:recent-vault-dialog={currentModal === 'recent-vaults'} class:anchored={currentModal === 'recent-vaults' && !!recentVaultAnchor}
  class:above={recentVaultAnchor?.above} style:--vault-trigger-left={recentVaultAnchor && `${recentVaultAnchor.rect.left}px`}
  style:--vault-trigger-top={recentVaultAnchor && `${recentVaultAnchor.rect.top}px`}
  style:--vault-trigger-bottom={recentVaultAnchor && `${recentVaultAnchor.rect.bottom}px`}
  class:recovery-dialog={currentModal === 'recovery' || currentModal === 'compare' || currentModal === 'merge-notes' || currentModal === 'repair-vault-links' || currentModal === 'consolidate-attachments'} bind:this={dialog}
  use:dismissOnBackdrop onclose={dialogClosed} oncancel={(event) => {
    if (model.managingFiles || exportBusy || settingsTransferBusy) event.preventDefault();
    else if (currentModal === 'edit-canvas' && canvasDraftDirty) { event.preventDefault(); closeModal(); }
    else if (currentModal === 'community-panel' || isSettingsPage(currentModal)) { event.preventDefault(); closeModal(); }
  }}
  onpaste={convertPaste} ondragover={dragPdfOver} ondrop={dropPdf} aria-labelledby="modal-title">
  {#if isSettingsPage(currentModal)}
    <SettingsWindow page={currentModal} {desktop} {syncBeta} disabled={model.managingFiles || exportBusy || settingsTransferBusy} onpage={showModal} onclose={closeModal}>
      {@render dialogContent()}
    </SettingsWindow>
  {:else}
    {@render dialogContent()}
  {/if}
</dialog>

{#snippet dialogContent()}
  {#if currentModal === 'palette'}
    <CommandPalette initialScope={paletteScope} initialQuery={paletteQuery} commands={paletteCommands} headings={paletteHeadings}
      bookmarks={paletteBookmarks} notes={paletteNotes} hasSearchBookmark={(query) => bookmarkIds.has(bookmarkId({ kind: 'search', query }))}
      ontogglebookmark={(query) => toggleBookmark({ kind: 'search', query })}
      onchoose={runPaletteEntry} onclose={closeModal} />
  {:else}
   {#if !isSettingsPage(currentModal)}
   <header class="modal-heading">
    <h2 id="modal-title">{currentModalTitle}</h2>
    <button class="icon-button" aria-label="Close dialog" disabled={model.managingFiles || exportBusy || settingsTransferBusy} onclick={closeModal}><X size={19} /></button>
   </header>
   {/if}
  {#if modalError}<p class="modal-error" role="alert">{modalError}</p>{/if}

  {#if currentModal === 'new-base'}
    <form class="modal-form" onsubmit={submitBase}>
      <label for="base-name">Base name</label>
      <input id="base-name" bind:this={field} bind:value={newTitle} maxlength="160" required disabled={model.busy} />
      <p class="muted">Create in {parentPath(activeItem) || 'the project root'}.</p>
      <button class="primary" type="submit" disabled={model.busy || !newTitle.trim()}>Create base</button>
    </form>
  {:else if currentModal === 'new-canvas'}
    <form class="modal-form" onsubmit={submitCanvas}>
      <label for="canvas-name">Canvas name</label>
      <input id="canvas-name" bind:this={field} bind:value={newTitle} maxlength="160" required disabled={model.busy} />
      <p class="muted">Create in {canvasFolder || 'the project root'}.</p>
      <button class="primary" type="submit" disabled={model.busy || !newTitle.trim()}>Create canvas</button>
    </form>
  {:else if currentModal === 'edit-canvas' && canvasTarget}
    {#await loadCanvasEditor()}
      <p class="modal-form muted" role="status">Opening canvas editor…</p>
    {:then { default: CanvasEditor }}
      {#key canvasTarget}
        <CanvasEditor {model} path={canvasTarget.path} vault={canvasTarget.vault} bind:dirty={canvasDraftDirty} oncopy={copy} />
      {/key}
    {:catch}
      <p class="modal-error" role="alert">Could not load the canvas editor.</p>
    {/await}
  {:else if currentModal === 'community-panel' && communityPanel}
    {#key communityPanel}<CommunityPanel run={communityPanel.run} />{/key}
  {:else if currentModal === 'format-markdown' && formatTarget}
    {#if formatTarget.vault === model.vault}
      {#await loadMarkdownFormatting()}
        <p class="modal-form muted" role="status">Opening Markdown formatting…</p>
      {:then { default: MarkdownFormatting }}
        <MarkdownFormatting {model} paths={formatTarget.paths} />
      {:catch}
        <p class="modal-error" role="alert">Could not open Markdown formatting.</p>
      {/await}
    {:else}
        <p class="modal-error" role="alert">Project changed. Reopen Markdown formatting.</p>
    {/if}
  {:else if currentModal === 'vault-git' && vaultGit && model.vault}
    {#await loadVaultGit()}
      <p class="modal-form muted" role="status">Opening Vault Git…</p>
    {:then { default: VaultGit }}
      {#key model.vault}
        <VaultGit {model} vault={model.vault} onSync={reconcileTabs} />
      {/key}
    {:catch}
      <p class="modal-error" role="alert">Could not open Vault Git.</p>
    {/await}
  {:else if currentModal === 'vault-publish' && vaultPublish && model.vault}
    {#await loadVaultPublish()}
      <p class="modal-form muted" role="status">Opening Vault Publish…</p>
    {:then { default: VaultPublish }}
      {#key model.vault}
        <VaultPublish {model} vault={model.vault} />
      {/key}
    {:catch}
      <p class="modal-error" role="alert">Could not open Vault Publish.</p>
    {/await}
  {:else if currentModal === 'import-inbox' && importInbox}
    {#if inboxLoadError}
      <p class="modal-error" role="alert">{inboxLoadError}</p>
    {:else if inboxSession}
      {#await loadImportInbox()}
        <p class="modal-form muted" role="status">Opening Import Inbox…</p>
      {:then { default: ImportInbox }}
        {#key inboxSession}
          <ImportInbox session={inboxSession} onopen={async (path) => { if (await openFileTab(path)) closeModal(); }} />
        {/key}
      {:catch}
        <p class="modal-error" role="alert">Could not open Import Inbox.</p>
      {/await}
    {:else}
      <p class="modal-form muted" role="status">{model.vault ? 'Starting the inbox…' : 'Open a local project to use Import Inbox.'}</p>
    {/if}
  {:else if currentModal === 'reading-highlight-sync' && readingHighlightSync}
    {#if readingHighlightLoadError}
      <p class="modal-error" role="alert">{readingHighlightLoadError}</p>
    {:else if readingHighlightSession}
      {#await loadReadingHighlightSync()}
        <p class="modal-form muted" role="status">Opening Reading Highlight Sync…</p>
      {:then { default: ReadingHighlightSync }}
        {#key readingHighlightSession}
          <ReadingHighlightSync session={readingHighlightSession} onopen={async (path) => { if (await openFileTab(path)) closeModal(); }} />
        {/key}
      {:catch}
        <p class="modal-error" role="alert">Could not open Reading Highlight Sync.</p>
      {/await}
    {:else}
      <p class="modal-form muted" role="status">{model.vault ? 'Starting Reading Highlight Sync…' : 'Open a local project to sync highlights.'}</p>
    {/if}
  {:else if currentModal === 'tasks-planning' && taskPlanner}
    {#await loadTaskPlanner()}
      <p class="modal-form muted" role="status">Opening task planner…</p>
    {:then { default: TaskPlanner }}
      <TaskPlanner {model} initialNote={activePath || undefined} initialCalendarDate={plannerCalendarDate}
        onopen={openPlannedTask} onrefresh={refresh} onjournal={model.vault ? openCalendarNote : undefined} />
    {:catch}
      <p class="modal-error" role="alert">Could not open the task planner.</p>
    {/await}
  {:else if currentModal === 'create-flashcard' && flashcards && flashcardTarget}
    {#await loadFlashcardForm()}
      <p class="modal-form muted" role="status">Opening flashcard editor…</p>
    {:then { default: FlashcardForm }}
      <FlashcardForm draft={flashcardTarget.draft} onapply={applyFlashcard} />
    {:catch}
      <p class="modal-error" role="alert">Could not load Flashcard Review.</p>
    {/await}
  {:else if currentModal === 'flashcard-review' && flashcards}
    {#await loadFlashcardReview()}
      <p class="modal-form muted" role="status">Opening Flashcard Review…</p>
    {:then { default: FlashcardReview }}
      {#key vaultKey}<FlashcardReview {model} project={vaultKey} onopen={openFlashcardSource} />{/key}
    {:catch}
      <p class="modal-error" role="alert">Could not load Flashcard Review.</p>
    {/await}
  {:else if currentModal === 'repair-vault-links' || currentModal === 'consolidate-attachments'}
    {#key currentModal}
      {#await import('./components/VaultMaintenance.svelte')}
        <p class="modal-form muted" role="status">Opening vault changes…</p>
      {:then { default: VaultMaintenance }}
        <VaultMaintenance {model} mode={currentModal === 'repair-vault-links' ? 'repair' : 'consolidate'} onapply={maintenanceApplied} />
      {:catch}
        <p class="modal-error" role="alert">Could not open vault changes.</p>
      {/await}
    {/key}
  {:else if currentModal === 'vault-properties'}
    {#await import('./components/VaultProperties.svelte')}
      <p class="modal-form muted" role="status">Opening properties…</p>
    {:then { default: VaultProperties }}
      <VaultProperties {model} onopen={async (path) => { if (await openFileTab(path)) closeModal(); }} />
    {:catch}
      <p class="modal-error" role="alert">Could not open vault properties.</p>
    {/await}
  {:else if currentModal === 'properties' && note}
    {#key note}
      <NoteProperties source={note.draft} disabled={model.busy} onchange={(next) => note?.change(next)}
        ontag={(tag) => { closeModal(); showTag(tag); }} />
    {/key}
  {:else if currentModal === 'visual-workspace' && visualWorkspace}
    {#if visualMode === 'board'}
      {#await loadPropertyBoard()}
        <p class="modal-form muted" role="status">Opening the property board…</p>
      {:then { default: PropertyBoard }}
        <PropertyBoard {model} onopen={openVisualFile} />
      {:catch}
        <p class="modal-error" role="alert">Could not load the property board.</p>
      {/await}
    {:else}
      {#await loadGraphExplorer()}
        <p class="modal-form muted" role="status">Opening the note graph…</p>
      {:then { default: GraphExplorer }}
        {#key vaultKey}<GraphExplorer {model} project={vaultKey} initialCenter={visualMode === 'local' ? activePath : undefined}
          onopen={openVisualFile} ontag={(tag) => { closeModal(); showTag(tag); }} onrefresh={refresh} />{/key}
      {:catch}
        <p class="modal-error" role="alert">Could not load the note graph.</p>
      {/await}
    {/if}
    {:else if currentModal === 'offline-chart' && chartTarget}
     {#await import('./plugins/offline-charts/ChartSetup.svelte')}
       <p class="muted" role="status">Opening Offline Charts…</p>
     {:then { default: ChartSetup }}
       <ChartSetup note={chartTarget.note} selection={chartTarget.selection} vault={chartTarget.vault}
         paths={model.entries.filter(({ kind, path }) => kind === 'attachment' && isProjectCsvPath(path)).map(({ path }) => path).sort()}
         oninsert={insertOfflineChart} oncancel={closeModal} />
     {:catch}
       <p class="modal-error" role="alert">Could not load the chart setup.</p>
     {/await}
   {:else if currentModal === 'plugin-ai' && aiDialog}
    {#await import('./components/PluginAi.svelte')}
      <p class="muted">Loading AI dialog…</p>
    {:then { default: PluginAi }}
      {#key aiDialog}<PluginAi {...aiDialog} />{/key}
    {:catch}
      <p class="modal-error" role="alert">Could not load the AI dialog.</p>
    {/await}
  {:else if currentModal === 'attachment-inspector' && model.vault}
    {#if attachmentScanError}<p class="modal-error" role="alert">{attachmentScanError}</p>{/if}
    {#await import('./components/AttachmentInspector.svelte')}
      <p class="modal-form muted" role="status">Loading attachment inspector…</p>
    {:then { default: AttachmentInspector }}
      <AttachmentInspector project={model.vault.name} report={attachmentReport} interval={attachmentCheckMinutes}
        scanning={!!attachmentJob} busy={model.busy} oncheck={checkAttachments} oninterval={changeAttachmentCheckInterval} onopen={openInspectionFile} />
    {:catch}
      <p class="modal-error" role="alert">Could not load the attachment inspector.</p>
    {/await}
  {:else if currentModal === 'rename-tag'}
    <form class="modal-form" onsubmit={submitTagRename}>
      <label for="tag-new-name">New name for #{renameTagFrom}</label>
      <input id="tag-new-name" bind:value={newTitle} disabled={model.busy} required />
      <p class="muted">Renames the tag in frontmatter and Markdown across the project.</p>
      <button class="primary" type="submit" disabled={model.busy || !newTitle.trim() || tagName(newTitle) === renameTagFrom}>Rename tag</button>
    </form>
  {:else if currentModal === 'export'}
    <div class="modal-form">
      <label for="export-layout">Print, PDF, and HTML layout</label>
      <select id="export-layout" bind:value={exportLayout} disabled={exportBusy}>
        <option value="note">Note</option>
        <option value="slides">Slides</option>
      </select>
       {#if exportLayout === 'slides'}<p class="muted">To start a new slide, add a blank line, then <code>---</code> on its own line.</p>{/if}
      <div class="recovery-actions" aria-busy={exportBusy}>
        <button class="primary" disabled={exportBusy} onclick={() => exportDocument('print')}><Printer size={15} /> Print</button>
        <button class="secondary" disabled={exportBusy} onclick={() => exportDocument('pdf')}>{windowsDesktop ? 'Save as PDF' : 'Print to PDF'}</button>
        <button class="secondary" disabled={exportBusy} onclick={() => exportDocument('html')}>Export HTML</button>
      </div>
      {#if desktop}
        <fieldset class="pandoc-export" disabled={exportBusy}>
          <legend>More formats with Pandoc</legend>
          <p class="muted" role="status">{pandocChecking ? 'Checking for Pandoc…' : pandoc?.version ?? 'Install Pandoc to export to Word, EPUB, PowerPoint, and more.'}</p>
          {#if pandocError}<p class="modal-error" role="alert">{pandocError}</p>{/if}
          <div class="recovery-actions">
            {#if !pandoc?.formats.length}<button class="secondary" onclick={openPandocInstall}>Get Pandoc</button>{/if}
            <button class="secondary" disabled={pandocChecking} onclick={() => checkPandoc(true)}>Locate Pandoc…</button>
            {#if !pandoc?.formats.length}<button class="secondary" disabled={pandocChecking} onclick={() => checkPandoc()}>Check again</button>{/if}
          </div>
          {#if pandoc?.formats.length}
            <label for="pandoc-format">Format</label>
            <select id="pandoc-format" bind:value={pandocWriter} disabled={pandocChecking} onchange={() => { pandocReference = false; }}>
              {#each pandoc.formats as format (format.writer)}
                <option value={format.writer}>{format.label} (.{format.extension})</option>
              {/each}
            </select>
             {#if pandocWriter === 'pptx'}<p class="muted">To start a new slide, add a blank line, then <code>---</code> on its own line.</p>{/if}
            {#if canUseReference}
              <label><input type="checkbox" bind:checked={pandocReference} /> Choose a reference document for styles and layout</label>
            {/if}
            <button class="secondary" disabled={!pandocFormat || pandocChecking} onclick={() => { if (pandocFormat) void exportDocument(pandocFormat); }}>Export with Pandoc</button>
          {:else if pandoc && !pandocChecking}
            <p class="muted">Pandoc reported no export formats.</p>
          {/if}
        </fieldset>
      {/if}
      {#if exportStatus}<p class="muted" role="status">{exportStatus}</p>{/if}
      {#if pandocWarning}<details class="pandoc-warning"><summary>Pandoc reported warnings</summary><p>{pandocWarning}</p></details>{/if}
    </div>
  {:else if currentModal === 'appearance'}
    <ThemeSettings {theme} {styleManager} {activeStyle} defaults={themeDefaults} section={appearanceSection} onsection={(section) => appearanceSection = section} onchange={updateTheme}
      onlayout={(name) => { const preset = layoutPresets.find((item) => item.name === name); if (preset) applyPreset(preset.layout); }}>
      {@render settingsTransfer('theme')}
    </ThemeSettings>
  {:else if currentModal === 'layout'}
    <LayoutSettings layout={{ ...layout, view }} onchange={updateLayoutSettings} onpreset={applyPreset} />
  {:else if currentModal === 'recent-vaults'}
    {#if recentVaults.length}
      <ul class="saved-workspaces recent-vaults" aria-label="Recent projects">
        {#each recentVaults as root (root)}
          <li><button class="backlink" disabled={model.busy || root === vaultKey} onclick={() => switchVault(root)}>
            <FolderOpen size={16} /><span><strong>{root.split(/[\\/]/).filter(Boolean).at(-1) ?? root}</strong><small title={root}>{root}</small></span>
            {#if root === vaultKey}<CircleCheck size={15} />{:else}<ArrowRight size={15} />{/if}
          </button></li>
        {/each}
      </ul>
    {:else}<p class="modal-form muted">No recent projects.</p>{/if}
    <div class="modal-form"><button class="secondary" disabled={model.busy} onclick={openFolder}><FolderOpen size={16} /> Open project</button></div>
  {:else if currentModal === 'workspaces'}
    <div class="workspace-list">
      <h3 id="saved-workspaces-label">Saved workspaces</h3>
      {#if vaultWorkspaces.length}
        <ul class="saved-workspaces" aria-labelledby="saved-workspaces-label">
          {#each vaultWorkspaces as workspace}
            {@const count = Math.min(openTabLimit, workspace.panes.reduce((total, item) => total + item.tabs.length, 0))}
            {@const panels = workspace.layout?.panels}
            {@const sidebars = panels?.explorer.visible
              ? (panels.details.visible ? 'Both sidebars' : 'Project sidebar')
              : (panels?.details.visible ? 'Note sidebar' : 'Sidebars hidden')}
            <li><button class="backlink" disabled={model.busy} onclick={() => loadWorkspace(workspace)}>
              <Layers size={16} /><span><strong>{workspace.name}</strong><small>{count} {count === 1 ? 'tab' : 'tabs'}{workspace.panes.length === 2 ? ' · 2 panes' : ''}{panels ? ' · ' + sidebars : ''}</small></span><ArrowRight size={15} />
            </button></li>
          {/each}
        </ul>
      {:else}
        <p class="muted">No saved workspaces in this project.</p>
      {/if}
    </div>
    <form class="modal-form" onsubmit={saveWorkspace}>
      <h3>Save current layout</h3>
      <p class="muted">Includes open tabs, note views, and sidebars.</p>
      <label for="workspace-name">Workspace name</label>
      <input id="workspace-name" bind:this={field} bind:value={workspaceName} maxlength="80" required autocomplete="off" disabled={model.busy} />
      <button class="primary" type="submit" disabled={model.busy || !workspaceName.trim()}><Save size={16} />{existingWorkspace ? 'Update workspace' : 'Save workspace'}</button>
    </form>
  {:else if currentModal === 'keyboard'}
    <KeyboardSettingsPanel settings={keyboard} onchange={updateKeyboard} />
  {:else if currentModal === 'settings'}
    <div class="layout-settings">
      <fieldset class="palette-group">
        <legend>Performance</legend>
        <div class="performance-options">
          {#each performanceOptions as [setting, label, description]}
            <div class="settings-row">
              <div>
                <label for={`setting-${setting}`}>{label}</label>
                <p id={`performance-${setting}`} class="muted setting-description">{description}</p>
              </div>
              <input id={`setting-${setting}`} type="checkbox" class="settings-switch" role="switch" checked={performanceSettings[setting]}
                aria-describedby={`performance-${setting}`} onchange={(event) => updatePerformance(setting, event.currentTarget.checked)} />
            </div>
          {/each}
        </div>
      </fieldset>
      {@render settingsTransfer('settings')}
      <fieldset class="palette-group">
        <legend>File tree in {model.vault?.name ?? 'Sample project'}</legend>
        <div class="settings-row settings-group-row">
          <div><label for="folder-notes">Folder notes</label>
            <p id="folder-notes-description" class="muted setting-description">Click a folder to open its matching note, e.g. Contacts/Contacts.md.</p>
          </div>
          <input id="folder-notes" type="checkbox" class="settings-switch" role="switch" checked={treePreferences.folderNotes} aria-describedby="folder-notes-description"
            onchange={(event) => setTreePreferences({ ...treePreferences, folderNotes: event.currentTarget.checked })} />
        </div>
      </fieldset>
      {#if model.vault}
        {@const location = treePreferences.attachments}
        <fieldset class="palette-group">
          <legend>Attachments in {model.vault.name}</legend>
          <div class="layout-controls">
            <label for="attachment-location">Save new attachments<select id="attachment-location" value={location.mode} onchange={(event) => {
              const mode = event.currentTarget.value;
              if (mode === 'shared') setAttachmentLocation({ mode, folder: defaultSharedFolder });
              else if (mode === 'note' || mode === 'subfolder') setAttachmentLocation({ mode });
            }}>
              <option value="note">Beside the note</option>
              <option value="subfolder">In an Attachments subfolder beside the note</option>
              <option value="shared">In one shared project folder</option>
            </select></label>
            {#if location.mode === 'shared'}
              <label>Shared folder<select value={location.folder} onchange={(event) => setAttachmentLocation({ mode: 'shared', folder: event.currentTarget.value })}>
                {#each attachmentFolders as folder (folder)}<option value={folder}>{folder}</option>{/each}
              </select></label>
            {/if}
          </div>
          {#if activePath}<p class="muted setting-description">Save new attachments to <strong>{attachmentFolder(activePath, location) || 'the project root'}</strong>.</p>{/if}
          <button class="secondary" disabled={model.busy} onclick={() => showModal('attachment-inspector')}><Paperclip size={15} /> Attachment inspector</button>
        </fieldset>
      {/if}
      <fieldset class="palette-group">
        <legend>Editor caret</legend>
        <div class="layout-controls">
          <label>Insert caret<select value={caretPreferences.shape}
            onchange={(event) => updateCaret({ shape: event.currentTarget.value as CaretPreferences['shape'] })}>
            <option value="bar">Bar</option>
            <option value="block">Block</option>
            <option value="underline">Underline</option>
          </select></label>
          <label>Typing mode<select value={caretPreferences.overwrite ? 'overwrite' : 'insert'}
            onchange={(event) => updateCaret({ overwrite: event.currentTarget.value === 'overwrite' })}>
            <option value="insert">Insert</option>
            <option value="overwrite">Overwrite</option>
          </select></label>
          <label class="check-label"><input type="checkbox" class="settings-switch" checked={caretPreferences.blink}
            onchange={(event) => updateCaret({ blink: event.currentTarget.checked })} /> Blink caret</label>
        </div>
        <p class="muted setting-description">Overwrite uses a block caret. It won’t blink with animations off or reduced motion on.</p>
      </fieldset>
      <fieldset class="palette-group">
        <legend>Menus</legend>
        <div class="layout-controls">
          <label>Right-click menu<select value={contextMenuMode} onchange={(event) => {
            const mode: ContextMenuMode = event.currentTarget.value === 'advanced' ? 'advanced' : 'simple';
            contextMenuMode = mode;
            saveContextMenuMode(mode);
          }}>
            <option value="simple">Simple</option>
            <option value="advanced">Advanced</option>
          </select></label>
        </div>
        <p class="muted setting-description">Advanced adds formatting, note search, and link and file actions.</p>
      </fieldset>
      <div class="settings-row">
        <div><strong>Guided tour</strong><p class="muted setting-description">Learn the basics in one minute.</p></div>
        <button class="secondary" onclick={() => { closeModal(); openGuidedTour(); }}><Compass size={16} /> Take the guided tour</button>
      </div>
    </div>
   {:else if currentModal === 'plugins'}
    {@const plugins = [
      ...(desktop ? [
        { name: 'Import Inbox', icon: Inbox, description: 'Review files from a watched folder before importing them as notes.', installed: !!importInbox, hint: 'Open Import Inbox', toggle: toggleImportInbox },
        { name: 'Reading Highlight Sync', icon: BookOpen, description: 'Import KOReader highlights into book or article notes offline.', installed: !!readingHighlightSync, hint: 'Open Reading Highlight Sync', toggle: toggleReadingHighlightSync },
        { name: 'Vault Publish', icon: Globe, description: 'Export notes as a searchable site with wiki links and backlinks.', installed: !!vaultPublish, hint: 'Publish vault as website', toggle: toggleVaultPublish },
        { name: 'Vault Git', icon: GitBranch, description: 'View Git history and diffs. Commit or sync changes.', installed: !!vaultGit, hint: 'Open Vault Git', toggle: toggleVaultGit },
      ] : []),
      { name: 'Tasks and Planning', icon: ListChecks, description: 'Plan Markdown tasks across the project, offline.', installed: !!taskPlanner, hint: 'Open task planner', toggle: toggleTaskPlanner },
      { name: 'Flashcard Review', icon: BookOpen, description: 'Make flashcards from notes and review them with spaced repetition.', installed: !!flashcards, hint: 'Turn line into flashcard or Review flashcards', toggle: toggleFlashcards },
      { name: 'Visual Workspace', icon: PanelsTopLeft, description: 'Explore note graphs, edit canvases, and group notes by property.', installed: !!visualWorkspace, hint: 'Open vault graph, New canvas, or Open note property board', toggle: toggleVisualWorkspace },
      { name: 'Offline Charts', icon: ChartColumn, description: 'Chart Markdown tables and local CSV files.', installed: !!offlineCharts, hint: 'Create offline chart in an editable note', toggle: toggleOfflineCharts, pending: installingCharts },
    ]}
    <div class="settings-plugin-grid">
      {#each plugins as plugin (plugin.name)}
        <article class="settings-plugin-card">
          <div class="settings-plugin-card-top">
            <span class="settings-feature-icon"><plugin.icon size={20} aria-hidden="true" /></span>
            {#if plugin.installed}<span class="settings-badge"><CircleCheck size={13} aria-hidden="true" /> Installed</span>{/if}
          </div>
          <h3>{plugin.name}</h3>
          <p class="muted">{plugin.description}</p>
          {#if plugin.installed}<p class="settings-plugin-hint"><Command size={13} aria-hidden="true" /> <span>{plugin.hint}</span></p>{/if}
          <div class="settings-plugin-card-footer">
            <button class:primary={!plugin.installed} class:secondary={plugin.installed} disabled={plugin.pending}
              aria-label={`${plugin.installed ? 'Uninstall' : 'Install'} ${plugin.name}`} onclick={plugin.toggle}>
              {plugin.pending ? 'Working…' : plugin.installed ? 'Uninstall' : 'Install'}
            </button>
          </div>
        </article>
      {/each}
    </div>
  {:else if currentModal === 'community-plugins' && desktop}
    <CommunityPluginsPanel manager={community} project={vaultKey} projectName={model.vault?.name} />
  {:else if currentModal === 'advanced'}
    <BackupSettings settings={model.backupSettings} onchange={(settings) => model.updateBackupSettings(settings)} />
  {:else if currentModal === 'lode-sync' && syncBeta}
    <LodeSyncSettings vault={model.vault} issue={syncIssue} />
  {:else if currentModal === 'heading-color' && colorHeading}
    <div class="modal-form">
      <label class="palette-color">
        <input type="color" aria-label="Heading color" value={noteColors?.[colorHeading.id] ?? colorValue(activeStyle ? theme : { ...theme, styles: {} }, headingColorKey(colorHeading.level), theme.mode, themeDefaults)}
          oninput={(event) => updateHeadingColor(event.currentTarget.value)} />
        <span>{colorHeading.title}<small>H{colorHeading.level} · {theme.mode} mode</small></span>
      </label>
      <button class="secondary" disabled={!noteColors?.[colorHeading.id]} onclick={() => updateHeadingColor()}>Use heading level color</button>
    </div>
  {:else if currentModal === 'compare'}
    {#if note?.outsideVersion !== undefined}
      {#if note.recoveryError}<p class="modal-error" role="alert">{note.recoveryError}</p>{/if}
      <div class="modal-form">
        <div class="recovery-compare">
          <label>Your edits<textarea rows="14" readonly value={draft}></textarea></label>
          <label>Other version<textarea rows="14" readonly value={note?.outsideVersion}></textarea></label>
        </div>
        <div class="recovery-actions">
          <button class="primary" disabled={model.busy} onclick={() => resolveConflict('mine')}>Keep my edits</button>
          <button class="secondary" disabled={model.busy} onclick={() => resolveConflict('outside')}>Use the other version</button>
        </div>
      </div>
     {:else}<p class="modal-form muted">No conflicting version.</p>{/if}
  {:else if currentModal === 'recovery'}
    <div class="modal-form">
      {#if loadingRecovery}
        <p class="muted">Opening File Recovery…</p>
      {:else if recoveryItems.length}
        <label>Saved version<select bind:value={selectedRecovery}>
          {#each recoveryItems as item (item.id)}
            <option value={item}>{item.path} · {recoveryLabels[item.kind]} · {new Date(item.time).toLocaleString()}</option>
          {/each}
        </select></label>
        {#if selectedRecovery}
          {@const item = selectedRecovery}
          <textarea aria-label="Saved version preview" rows="14" readonly value={selectedRecovery.text}></textarea>
          <div class="recovery-actions">
            <button class="primary" disabled={model.busy} onclick={() => recover(item, false)}>Recover as copy</button>
            {#if model.notes.some(({ path }) => path === item.path)}
              <button class="secondary" disabled={model.busy || note?.outsideVersion !== undefined} onclick={() => recover(item, true)}>Restore version</button>
            {/if}
          </div>
        {/if}
      {:else if !modalError}
        <p class="muted">No recovery copies for this project.</p>
      {/if}
    </div>
  {:else if currentModal === 'extract-note' && extraction}
    <form class="modal-form" onsubmit={createExtractedNote}>
      <label for="extract-name">New note name</label>
      <input id="extract-name" bind:this={field} bind:value={newTitle} required disabled={model.busy} autocomplete="off" />
      <label for="extract-folder">Destination folder</label>
      <select id="extract-folder" bind:value={extractionFolder} disabled={model.busy}>
        <option value="">Project root</option>
        {#each model.entries.filter(({ kind }) => kind === 'folder').map(({ path }) => path).sort((a, b) => a.localeCompare(b)) as path (path)}
          <option value={path}>{path}</option>
        {/each}
      </select>
      <p class="muted">Leaves a link in {noteTitle(extraction.path)}.</p>
      <button class="primary" type="submit" disabled={model.busy}>Extract to new note</button>
    </form>
  {:else if currentModal === 'merge-notes'}
    <form class="modal-form" onsubmit={submitMerge}>
      <p class="muted">Merge {mergeSource} into an existing note.</p>
      <label>Destination note<select value={mergeDestination} disabled={model.busy} required onchange={(event) => {
        mergeDestination = event.currentTarget.value;
        void loadMergePreview();
      }}>
        <option value="">Choose a note</option>
        {#each model.notes.map(({ path }) => path).filter((path) => path !== mergeSource).sort((a, b) => a.localeCompare(b)) as path (path)}
          <option value={path}>{path}</option>
        {/each}
      </select></label>
      <label>Placement<select value={mergePlacement} disabled={model.busy} onchange={(event) => {
        mergePlacement = event.currentTarget.value === 'prepend' ? 'prepend' : 'append';
        void loadMergePreview();
      }}>
        <option value="append">Append to destination</option>
        <option value="prepend">Prepend to destination</option>
      </select></label>
      {#if mergeLoading}<p class="muted" role="status">Loading preview…</p>{/if}
      {#if mergePreview}
        <VaultChangeReview change={mergePreview} />
      {:else if mergeDestination && !mergeLoading}
        <button type="button" class="secondary" disabled={model.busy} onclick={loadMergePreview}>Refresh preview</button>
      {/if}
      <button class="primary" type="submit" disabled={!mergePreview || model.busy || mergeLoading}>Merge notes</button>
    </form>
  {:else if currentModal === 'new-folder' || currentModal === 'duplicate'}
    <form class="modal-form" onsubmit={createVaultItem}>
      <label for="vault-item-name">{currentModal === 'new-folder' ? 'Folder name' : 'File name'}</label>
      <input id="vault-item-name" bind:this={field} bind:value={newTitle} required disabled={model.busy} autocomplete="off" />
      <p class="muted">Create in {(currentModal === 'new-folder' ? managedPath : parentPath(managedPath)) || 'the project root'}.</p>
      <button class="primary" type="submit" disabled={model.busy}>{currentModal === 'new-folder' ? 'Create folder' : 'Duplicate note'}</button>
    </form>
  {:else if currentModal === 'rename' || currentModal === 'rename-folder' || currentModal === 'move'}
    <form class="modal-form" onsubmit={changeVaultPaths}>
      {#if currentModal !== 'move'}
        <label for="rename-title">{currentModal === 'rename-folder' ? 'Folder name' : 'File name'}</label>
        <input id="rename-title" bind:this={field} bind:value={newTitle} disabled={model.busy} required autocomplete="off" />
      {:else}
        <p class="muted">{movePaths.length === 1 ? fileName(movePaths[0]) : `${movePaths.length} files selected`}</p>
        <label for="move-folder">Destination folder</label>
        <select id="move-folder" bind:value={moveFolder} disabled={model.busy}>
          <option value="">Project root</option>
          {#each moveDestinations as path (path)}
            <option value={path}>{path}</option>
          {/each}
        </select>
      {/if}
      <button class="primary" disabled={model.busy} type="submit">{currentModal === 'move' ? 'Move' : 'Rename'}</button>
    </form>
  {:else if currentModal === 'insert-template'}
    <TemplateForm paths={availableTemplates} read={readTemplate} busy={model.busy} apply={insertTemplate} />
  {:else if currentModal === 'note-from-template'}
    <TemplateForm paths={availableTemplates} read={readTemplate} busy={model.busy} folder={templateNoteFolder} name={templateNoteName} apply={createNoteFromTemplate} />
  {:else if currentModal === 'daily-template' && journalTemplate}
    <TemplateForm dailySource={journalTemplate.markdown} busy={model.busy} apply={(_, answers) => { finishJournalTemplate(answers); closeModal(); }} />
  {:else if currentModal === 'journal-calendar'}
    <JournalCalendar initial={journalMonth} paths={new Set(model.notes.map(({ path }) => path))} onopen={openCalendarNote} />
  {:else if currentModal === 'linked-note'}
    <form class="modal-form" onsubmit={(event) => { event.preventDefault(); void createLinkedNote(linkedNotePath, focusedPane); }}>
      <p>Create <strong>{linkedNotePath}</strong>?</p>
      <button class="primary" disabled={model.busy} type="submit"><Plus size={16} /> Create note</button>
    </form>
  {:else if currentModal === 'new' || currentModal === 'new-template'}
    <form class="modal-form" onsubmit={createNote}>
      <label for="new-title">File name</label>
      <input id="new-title" bind:this={field} bind:value={newTitle} required autocomplete="off" placeholder="Untitled" />
      <p class="muted">Create in {(currentModal === 'new-template' ? templateFolder : newNoteFolder) || 'the project root'}.</p>
      <button class="primary" disabled={model.busy} type="submit"><Plus size={16} /> {currentModal === 'new-template' ? 'Create template' : 'Create note'}</button>
      {#if currentModal === 'new'}
        <button class="secondary" type="button" disabled={model.busy} onclick={openNoteFromTemplate}>Use template</button>
      {/if}
    </form>
  {:else if currentModal === 'capture'}
    <form class="modal-form" onsubmit={saveCapture}>
      <label for="capture-text">Capture text</label>
      <textarea id="capture-text" bind:this={field} bind:value={captureText} rows="7" placeholder="Capture a thought…" required
        onkeydown={(event) => {
          if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.isComposing) return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}></textarea>
      {#if model.vault}
        <div class="recovery-actions">
          <button class="primary" type="submit" disabled={model.busy || !captureText.trim()}><Inbox size={16} /> Save capture</button>
          <span class="muted">{model.vault.name} / {quickCapturePath}</span>
        </div>
      {:else}
        <button class="secondary" type="button" disabled={model.busy} onclick={() => switchVault(recentVaults[0])}><FolderOpen size={16} /> Choose project</button>
      {/if}
    </form>
  {:else if currentModal === 'import-pdf' && model.vault}
    {#key model.vault}
      <PdfImport folder={parentPath(activePath)} taken={new Set(model.entries.map(({ path }) => path.toLowerCase()))} configuredOcr={pdfOcr}
        busy={model.busy} onsave={saveImportedPdf} />
    {/key}
  {:else if currentModal === 'paste'}
    <div class="modal-form">
      <p class="muted">Convert rich text or a PDF to Markdown. Files stay on this device.</p>
      <input type="file" accept=".pdf,application/pdf" hidden bind:this={pdfPicker} onchange={(event) => {
        const input = event.currentTarget;
        if (input.files?.length) void importPdf(Array.from(input.files));
        input.value = '';
      }} />
      <div class="recovery-actions">
        <button class="secondary" type="button" onclick={() => pdfPicker?.click()}><FileText size={16} /> Choose PDF</button>
        {#if pdfProgress}<button class="secondary" type="button" onclick={cancelPdfImport}>Cancel import</button>{/if}
      </div>
      <p class="muted" role="status" hidden={!pdfStatus}>{pdfStatus}</p>
      {#if pdfProgress}<PdfProgressIndicator progress={pdfProgress} />{/if}
      <label class="check-label"><input type="checkbox" bind:checked={pastePlain} /> Keep plain text</label>
      {#if desktop}
        <fieldset class="palette-group" aria-busy={ocrSetupBusy}>
          <legend>Scanned PDFs and screenshots (OCR)</legend>
          <p class="muted">Download a language once to use OCR offline in Search, Paste Lab, and PDF paste.</p>
          <label>Recognition language
            <select bind:value={ocrLanguage} disabled={ocrSetupBusy || !!pdfProgress}>
              {#each Object.entries(ocrLanguages) as [code, name] (code)}<option value={code}>{name}</option>{/each}
            </select>
          </label>
          <div class="recovery-actions">
            {#if pdfOcr?.mode !== 'best' || pdfOcr.language !== ocrLanguage}
              <button class="secondary" type="button" disabled={ocrSetupBusy || !!pdfProgress} onclick={enableOcr}>Enable OCR · up to {ocrSize} MiB</button>
            {/if}
            {#if pdfOcr}<button class="secondary" type="button" disabled={ocrSetupBusy || !!pdfProgress} onclick={() => { setPdfOcr(); ocrSetupStatus = ''; }}>Turn OCR off</button>{/if}
          </div>
          <p class="muted">{pdfOcr ? `OCR is on (${pdfOcr.mode === 'native' ? `local Tesseract: ${pdfOcr.language}` : ocrLanguages[pdfOcr.language]}).` : 'OCR is off.'}</p>
          {#if ocrSetupStatus}<p role="status">{ocrSetupStatus}</p>{/if}
          <details>
            <summary>Advanced OCR options</summary>
            <label>Local Tesseract language codes
              <input type="text" bind:value={nativeOcrLanguage} disabled={ocrSetupBusy || !!pdfProgress} maxlength="80" placeholder="eng or eng+deu" spellcheck="false" />
            </label>
            <div class="recovery-actions">
              <button class="secondary" type="button" disabled={ocrSetupBusy || !!pdfProgress || !nativeOcrLanguage.trim()} onclick={() => { setPdfOcr({ mode: 'native', language: nativeOcrLanguage.trim() }); ocrSetupStatus = ''; }}>Use installed Tesseract</button>
              <button class="secondary" type="button" disabled={ocrSetupBusy || !!pdfProgress} onclick={clearOcr}>Remove OCR downloads</button>
            </div>
          </details>
        </fieldset>
      {/if}
      <textarea bind:this={field} bind:value={pasteResult} readonly={!!pdfProgress} aria-label="Paste or edit Markdown" placeholder="Paste rich text or a PDF file here" rows="9"></textarea>
      <button class="primary" disabled={!pasteResult} onclick={() => copy(pasteResult)}><ClipboardPaste size={16} /> {feedback === 'Copied to clipboard' ? 'Copied' : 'Copy Markdown'}</button>
    </div>
  {/if}
  {/if}
{/snippet}

{#if presentation}
  <SlidePresentation source={presentation} {desktop} {offlineCharts} onclose={() => presentation = undefined} onnavigate={(link) => navigate(link)}
    onerror={(error) => uiError = `Could not restore the window. ${message(error)}`} />
{/if}
